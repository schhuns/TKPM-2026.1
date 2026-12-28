const fs = require('fs/promises');
const path = require('path');
const { Pool, types } = require('pg');
const bcrypt = require('bcryptjs');

types.setTypeParser(1082, value => value);
types.setTypeParser(1700, value => Number(value));

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const BUNDLED_RECIPE_TITLES = [
  'Garlic Stir-Fried Chicken & Spinach',
  'Tomato Egg Drop Soup',
  'Chicken Fried Rice',
  'Pan-Seared Salmon with Broccoli'
];

let pool;

function getConnectionString() {
  const connectionString = process.env.NODE_ENV === 'test'
    ? process.env.TEST_DATABASE_URL
    : process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(process.env.NODE_ENV === 'test'
      ? 'TEST_DATABASE_URL must point to a dedicated PostgreSQL test database.'
      : 'DATABASE_URL must be set in .env.');
  }
  if (process.env.NODE_ENV === 'test' && connectionString === process.env.DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL must not point to the application database.');
  }
  return connectionString;
}

function createPool() {
  if (!pool) {
    pool = new Pool({ connectionString: getConnectionString() });
    pool.on('error', error => console.error('Unexpected PostgreSQL pool error:', error));
  }
  return pool;
}

function postgresPlaceholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function splitStatements(sql) {
  const statements = [];
  let start = 0;
  let inString = false;
  for (let index = 0; index < sql.length; index += 1) {
    if (sql[index] === "'" && sql[index + 1] === "'" && inString) {
      index += 1;
    } else if (sql[index] === "'") {
      inString = !inString;
    } else if (sql[index] === ';' && !inString) {
      const statement = sql.slice(start, index).trim();
      if (statement) statements.push(statement);
      start = index + 1;
    }
  }
  const lastStatement = sql.slice(start).trim();
  if (lastStatement) statements.push(lastStatement);
  return statements;
}

function queryHelpers(client) {
  async function query(sql, params = []) {
    let statement = postgresPlaceholders(sql);
    if (/^\s*INSERT\b/i.test(statement) && !/\bRETURNING\b/i.test(statement)) {
      statement += ' RETURNING id';
    }
    return client.query(statement, params);
  }

  return {
    exec(sql, params = []) {
      return params.length ? client.query(sql, params) : client.query(sql);
    },
    async run(sql, params = []) {
      const result = await query(sql, params);
      return result.rows[0]?.id ?? null;
    },
    async all(sql, params = []) {
      const result = await query(sql, params);
      return result.rows;
    },
    async get(sql, params = []) {
      const result = await query(sql, params);
      return result.rows[0] || null;
    }
  };
}

async function transaction(callback) {
  const client = await createPool().connect();
  const helpers = queryHelpers(client);
  try {
    await client.query('BEGIN');
    const result = await callback(helpers);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function run(sql, params = []) {
  return queryHelpers(createPool()).run(sql, params);
}

async function all(sql, params = []) {
  return queryHelpers(createPool()).all(sql, params);
}

async function get(sql, params = []) {
  return queryHelpers(createPool()).get(sql, params);
}

async function migrate() {
  const db = createPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  const filenames = (await fs.readdir(MIGRATIONS_DIR))
    .filter(filename => filename.endsWith('.sql') && !filename.startsWith('._'))
    .sort();

  for (const filename of filenames) {
    const applied = await db.query('SELECT 1 FROM schema_migrations WHERE name = $1', [filename]);
    if (applied.rowCount) continue;

    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, filename), 'utf8');
    await transaction(async ({ run: execute, exec }) => {
      for (const statement of splitStatements(sql)) {
        try {
          await exec(statement);
        } catch (error) {
          error.message = `Migration ${filename} failed: ${error.message}`;
          throw error;
        }
      }
      await exec('INSERT INTO schema_migrations (name) VALUES ($1)', [filename]);
    });
  }
}

async function seedIfEmpty() {
  if ((await get('SELECT COUNT(*) AS count FROM users')).count > 0) return;

  await transaction(async ({ run: execute, get: select }) => {
    const passwordHash = bcrypt.hashSync('password123', 8);
    const users = [
      ['Lan Nguyen (Homemaker)', 'homemaker@family.local', 'homemaker', JSON.stringify({ allergies: ['peanuts'], diet: 'balanced', maxCalories: 700 })],
      ['Minh Nguyen (Family)', 'member@family.local', 'family_member', JSON.stringify({ allergies: [], diet: 'high-protein' })],
      ['System Admin', 'admin@family.local', 'admin', JSON.stringify({})]
    ];
    for (const [name, email, role, preferences] of users) {
      await execute(
        'INSERT INTO users (name, email, password_hash, role, preferences) VALUES ($1, $2, $3, $4, $5)',
        [name, email, passwordHash, role, preferences]
      );
    }

    const familyId = await execute(
      'INSERT INTO family_groups (name, invite_code, created_by) VALUES ($1, $2, $3)',
      ['Nguyen Family', 'NGUYEN2026', 1]
    );
    await execute(
      'INSERT INTO family_members (family_id, user_id) VALUES ($1, 1), ($1, 2)',
      [familyId]
    );

    const categories = [
      ['Vegetables', 'Store in crisper drawer at 1-4°C; keep leafy greens wrapped in paper towel.', 5],
      ['Meat & Fish', 'Keep on bottom shelf at 0-2°C or freeze at -18°C if not used within 2 days.', 3],
      ['Dairy & Eggs', 'Store on middle/upper fridge shelves (not the door) at 2-4°C.', 10],
      ['Dry Goods', 'Store in airtight containers in a cool, dark pantry.', 90],
      ['Spices & Sauces', 'Keep tightly sealed away from direct heat and sunlight.', 180],
      ['Fruits', 'Store berries in fridge; keep bananas and tomatoes at room temperature.', 6],
      ['Beverages', 'Keep refrigerated after opening.', 14]
    ];
    for (const [name, advice, days] of categories) {
      await execute(
        'INSERT INTO food_categories (name, storage_advice, default_shelf_life_days) VALUES ($1, $2, $3)',
        [name, advice, days]
      );
    }

    const units = [
      ['grams', 'g'], ['kilograms', 'kg'], ['milliliters', 'ml'], ['liters', 'L'],
      ['pieces', 'pcs'], ['pack', 'pack'], ['tablespoon', 'tbsp']
    ];
    for (const [name, abbreviation] of units) {
      await execute('INSERT INTO units (name, abbreviation) VALUES ($1, $2)', [name, abbreviation]);
    }

    const categoryId = async name => (await select('SELECT id FROM food_categories WHERE name = $1', [name])).id;
    const unitId = async abbreviation => (await select('SELECT id FROM units WHERE abbreviation = $1', [abbreviation])).id;
    const addDays = days => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      return date.toISOString().slice(0, 10);
    };
    const fridgeItems = [
      ['Chicken Breast', 'Meat & Fish', 500, 'g', 1, 'Fridge'],
      ['Spinach', 'Vegetables', 250, 'g', 2, 'Fridge'],
      ['Eggs', 'Dairy & Eggs', 8, 'pcs', 10, 'Fridge'],
      ['Tomatoes', 'Vegetables', 4, 'pcs', 3, 'Fridge'],
      ['Garlic', 'Spices & Sauces', 100, 'g', 20, 'Pantry'],
      ['Soy Sauce', 'Spices & Sauces', 250, 'ml', 120, 'Pantry'],
      ['Rice', 'Dry Goods', 2000, 'g', 180, 'Pantry'],
      ['Milk', 'Dairy & Eggs', 1, 'L', 2, 'Fridge']
    ];
    for (const [name, category, quantity, unit, days, location] of fridgeItems) {
      await execute(
        `INSERT INTO fridge_items
          (family_id, user_id, name, category_id, quantity, unit_id, expiration_date, storage_location)
         VALUES ($1, 1, $2, $3, $4, $5, $6, $7)`,
        [familyId, name, await categoryId(category), quantity, await unitId(unit), addDays(days), location]
      );
    }

    const listId = await execute(
      `INSERT INTO shopping_lists (family_id, created_by, title, list_type, status)
       VALUES ($1, 1, 'Weekly Family Groceries', 'weekly', 'active')`,
      [familyId]
    );
    const listItems = [
      ['Salmon Fillet', 'Meat & Fish', 400, 'g', 2, 0],
      ['Broccoli', 'Vegetables', 2, 'pcs', 1, 0],
      ['Olive Oil', 'Spices & Sauces', 500, 'ml', 2, 1]
    ];
    for (const [name, category, quantity, unit, assignedTo, purchased] of listItems) {
      await execute(
        `INSERT INTO shopping_list_items (list_id, name, category_id, quantity, unit_id, assigned_to, is_purchased)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [listId, name, await categoryId(category), quantity, await unitId(unit), assignedTo, purchased]
      );
    }

    const logs = [
      ['Chicken Breast', 'Meat & Fish', 1000, 'g', 'purchased', -10],
      ['Chicken Breast', 'Meat & Fish', 500, 'g', 'consumed', -6],
      ['Spinach', 'Vegetables', 500, 'g', 'purchased', -8],
      ['Spinach', 'Vegetables', 250, 'g', 'consumed', -5],
      ['Milk', 'Dairy & Eggs', 2, 'L', 'purchased', -7],
      ['Milk', 'Dairy & Eggs', 1, 'L', 'consumed', -3],
      ['Lettuce', 'Vegetables', 200, 'g', 'wasted', -2]
    ];
    for (const [name, category, quantity, unit, action, days] of logs) {
      await execute(
        `INSERT INTO food_logs (family_id, user_id, item_name, category_id, quantity, unit_id, action_type, logged_at)
         VALUES ($1, 1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + ($7 * INTERVAL '1 day'))`,
        [familyId, name, await categoryId(category), quantity, await unitId(unit), action, days]
      );
    }
  });
}

async function removeBundledRecipes() {
  await transaction(async ({ all: select, run: execute }) => {
    const recipes = await select(
      'SELECT id, title FROM recipes WHERE title = ANY($1) AND created_by = 1',
      [BUNDLED_RECIPE_TITLES]
    );
    for (const recipe of recipes) {
      await execute(
        `UPDATE meal_plans SET custom_title = $1, recipe_id = NULL
         WHERE recipe_id = $2 AND (custom_title IS NULL OR BTRIM(custom_title) = '')`,
        [recipe.title, recipe.id]
      );
      await execute('DELETE FROM recipes WHERE id = $1', [recipe.id]);
    }
  });
}

async function initDatabase({ seed = true, cleanup = true } = {}) {
  await migrate();
  if (seed) await seedIfEmpty();
  if (cleanup) {
    await removeBundledRecipes();
    const admins = await all("SELECT id FROM users WHERE role = 'admin'");
    if (admins.length) {
      await transaction(async ({ run: execute }) => {
        await execute(
          `UPDATE family_join_requests SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ANY($1) AND status IN ('invited', 'pending')`,
          [admins.map(admin => admin.id)]
        );
        await execute('DELETE FROM family_members WHERE user_id = ANY($1)', [admins.map(admin => admin.id)]);
      });
    }
  }
  return createPool();
}

async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  initDatabase,
  run,
  all,
  get,
  transaction,
  migrate,
  closeDatabase
};
