const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, '../../data');
const DB_PATH = path.join(DATA_DIR, 'grocery.sqlite');

const BUNDLED_RECIPE_TITLES = [
  'Garlic Stir-Fried Chicken & Spinach',
  'Tomato Egg Drop Soup',
  'Chicken Fried Rice',
  'Pan-Seared Salmon with Broccoli'
];

let db = null;
let SQL = null;

function saveDatabase() {
  if (!db) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

async function initDatabase() {
  if (db) return db;
  SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  createSchema();
  seedIfEmpty();
  saveDatabase();
  return db;
}

function getDb() {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

function run(sql, params = []) {
  const database = getDb();
  database.run(sql, params);
  saveDatabase();
  const res = database.exec('SELECT last_insert_rowid() as id');
  return res[0]?.values[0]?.[0] ?? null;
}

function all(sql, params = []) {
  const database = getDb();
  const stmt = database.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function get(sql, params = []) {
  const rows = all(sql, params);
  return rows[0] || null;
}

function createSchema() {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('homemaker', 'family_member', 'admin')),
      preferences TEXT DEFAULT '{}',
      avatar_url TEXT DEFAULT '',
      is_locked INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS family_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      invite_code TEXT UNIQUE NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS family_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id INTEGER NOT NULL REFERENCES family_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(family_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS family_join_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id INTEGER NOT NULL REFERENCES family_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      requested_role TEXT CHECK(requested_role IS NULL OR requested_role IN ('homemaker', 'family_member')),
      requested_by INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK(status IN ('invited', 'pending', 'approved', 'rejected', 'cancelled')),
      approved_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS food_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      storage_advice TEXT NOT NULL,
      default_shelf_life_days INTEGER DEFAULT 7
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      abbreviation TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fridge_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id INTEGER REFERENCES family_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      expiration_date TEXT NOT NULL,
      storage_location TEXT NOT NULL DEFAULT 'Fridge',
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'consumed', 'wasted')),
      flagged_invalid INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS shopping_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id INTEGER REFERENCES family_groups(id) ON DELETE CASCADE,
      created_by INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      list_type TEXT NOT NULL DEFAULT 'daily' CHECK(list_type IN ('daily', 'weekly')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed')),
      source_meal_plan_id INTEGER,
      source_recipe_id INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS shopping_list_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'pcs',
      assigned_to INTEGER REFERENCES users(id),
      is_purchased INTEGER NOT NULL DEFAULT 0,
      purchased_by INTEGER REFERENCES users(id),
      purchased_at TEXT
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      ingredients_json TEXT NOT NULL,
      instructions TEXT NOT NULL,
      prep_time_mins INTEGER DEFAULT 20,
      calories INTEGER DEFAULT 350,
      protein_g INTEGER DEFAULT 20,
      carbs_g INTEGER DEFAULT 35,
      fat_g INTEGER DEFAULT 12,
      dietary_tags TEXT DEFAULT '[]',
      is_popular INTEGER DEFAULT 0,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS favorite_recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      UNIQUE(user_id, recipe_id)
    );

    CREATE TABLE IF NOT EXISTS meal_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id INTEGER REFERENCES family_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      plan_date TEXT NOT NULL,
      meal_type TEXT NOT NULL CHECK(meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
      recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
      custom_title TEXT,
      status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'cooked'))
    );

    CREATE TABLE IF NOT EXISTS food_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family_id INTEGER REFERENCES family_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      item_name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK(action_type IN ('purchased', 'consumed', 'wasted')),
      logged_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      family_id INTEGER REFERENCES family_groups(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const fridgeItemColumns = all(`PRAGMA table_info(fridge_items)`);
  if (!fridgeItemColumns.some(column => column.name === 'note')) {
    db.run(`ALTER TABLE fridge_items ADD COLUMN note TEXT NOT NULL DEFAULT ''`);
  }

  const shoppingListColumns = all(`PRAGMA table_info(shopping_lists)`);
  if (!shoppingListColumns.some(column => column.name === 'source_meal_plan_id')) {
    db.run(`ALTER TABLE shopping_lists ADD COLUMN source_meal_plan_id INTEGER`);
  }
  if (!shoppingListColumns.some(column => column.name === 'source_recipe_id')) {
    db.run(`ALTER TABLE shopping_lists ADD COLUMN source_recipe_id INTEGER`);
  }
  db.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_shopping_lists_meal_plan_recipe
    ON shopping_lists(source_meal_plan_id, source_recipe_id)
    WHERE source_meal_plan_id IS NOT NULL AND source_recipe_id IS NOT NULL`);

  // Ensure is_locked column exists on existing databases
  try {
    db.run(`ALTER TABLE users ADD COLUMN is_locked INTEGER DEFAULT 0`);
  } catch (_) {
    // Column already exists
  }

  // Ensure avatar_url column exists on existing databases
  const userColumns = all(`PRAGMA table_info(users)`);
  if (!userColumns.some(column => column.name === 'avatar_url')) {
    db.run(`ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT ''`);
  }

  db.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_family_join_requests_open
    ON family_join_requests(family_id, user_id) WHERE status IN ('invited', 'pending')`);

  db.run(
    `UPDATE family_join_requests
     SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
     WHERE user_id IN (SELECT id FROM users WHERE role = 'admin')
       AND status IN ('invited', 'pending')`
  );
  db.run(`DELETE FROM family_members WHERE user_id IN (SELECT id FROM users WHERE role = 'admin')`);

  removeBundledRecipes();
}

function removeBundledRecipes() {
  for (const title of BUNDLED_RECIPE_TITLES) {
    const recipes = all(
      `SELECT id FROM recipes WHERE title = ? AND created_by = 1`,
      [title]
    );

    for (const recipe of recipes) {
      db.run(
        `UPDATE meal_plans SET custom_title = ?, recipe_id = NULL
         WHERE recipe_id = ? AND (custom_title IS NULL OR TRIM(custom_title) = '')`,
        [title, recipe.id]
      );
      db.run(`DELETE FROM favorite_recipes WHERE recipe_id = ?`, [recipe.id]);
      db.run(`DELETE FROM recipes WHERE id = ?`, [recipe.id]);
    }
  }
}

function addDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

function seedIfEmpty() {
  const userCount = get('SELECT COUNT(*) as count FROM users')?.count || 0;
  if (userCount > 0) return;

  const pwHash = bcrypt.hashSync('password123', 8);

  // Users
  db.run(
    `INSERT INTO users (name, email, password_hash, role, preferences) VALUES (?, ?, ?, ?, ?)`,
    ['Lan Nguyen (Homemaker)', 'homemaker@family.local', pwHash, 'homemaker', JSON.stringify({ allergies: ['peanuts'], diet: 'balanced', maxCalories: 700 })]
  );
  db.run(
    `INSERT INTO users (name, email, password_hash, role, preferences) VALUES (?, ?, ?, ?, ?)`,
    ['Minh Nguyen (Family)', 'member@family.local', pwHash, 'family_member', JSON.stringify({ allergies: [], diet: 'high-protein' })]
  );
  db.run(
    `INSERT INTO users (name, email, password_hash, role, preferences) VALUES (?, ?, ?, ?, ?)`,
    ['System Admin', 'admin@family.local', pwHash, 'admin', JSON.stringify({})]
  );

  // Family Group
  db.run(`INSERT INTO family_groups (name, invite_code, created_by) VALUES (?, ?, ?)`, ['Nguyen Family', 'NGUYEN2026', 1]);
  db.run(`INSERT INTO family_members (family_id, user_id) VALUES (1, 1), (1, 2)`);

  // Categories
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
    db.run(`INSERT INTO food_categories (name, storage_advice, default_shelf_life_days) VALUES (?, ?, ?)`, [name, advice, days]);
  }

  // Units
  const units = [
    ['grams', 'g'],
    ['kilograms', 'kg'],
    ['milliliters', 'ml'],
    ['liters', 'L'],
    ['pieces', 'pcs'],
    ['pack', 'pack'],
    ['tablespoon', 'tbsp']
  ];
  for (const [name, abbr] of units) {
    db.run(`INSERT INTO units (name, abbreviation) VALUES (?, ?)`, [name, abbr]);
  }

  // Fridge Items (some expiring soon for 3-day alert!)
  const fridgeItems = [
    [1, 1, 'Chicken Breast', 'Meat & Fish', 500, 'g', addDays(1), 'Fridge'],
    [1, 1, 'Spinach', 'Vegetables', 250, 'g', addDays(2), 'Fridge'],
    [1, 1, 'Eggs', 'Dairy & Eggs', 8, 'pcs', addDays(10), 'Fridge'],
    [1, 1, 'Tomatoes', 'Vegetables', 4, 'pcs', addDays(3), 'Fridge'],
    [1, 1, 'Garlic', 'Spices & Sauces', 100, 'g', addDays(20), 'Pantry'],
    [1, 1, 'Soy Sauce', 'Spices & Sauces', 250, 'ml', addDays(120), 'Pantry'],
    [1, 1, 'Rice', 'Dry Goods', 2000, 'g', addDays(180), 'Pantry'],
    [1, 1, 'Milk', 'Dairy & Eggs', 1, 'L', addDays(2), 'Fridge']
  ];
  for (const item of fridgeItems) {
    db.run(
      `INSERT INTO fridge_items (family_id, user_id, name, category, quantity, unit, expiration_date, storage_location) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      item
    );
  }

  // Shopping Lists
  db.run(`INSERT INTO shopping_lists (family_id, created_by, title, list_type, status) VALUES (1, 1, 'Weekly Family Groceries', 'weekly', 'active')`);
  db.run(`INSERT INTO shopping_list_items (list_id, name, category, quantity, unit, assigned_to, is_purchased) VALUES (1, 'Salmon Fillet', 'Meat & Fish', 400, 'g', 2, 0)`);
  db.run(`INSERT INTO shopping_list_items (list_id, name, category, quantity, unit, assigned_to, is_purchased) VALUES (1, 'Broccoli', 'Vegetables', 2, 'pcs', 1, 0)`);
  db.run(`INSERT INTO shopping_list_items (list_id, name, category, quantity, unit, assigned_to, is_purchased) VALUES (1, 'Olive Oil', 'Spices & Sauces', 500, 'ml', 2, 1)`);

  // Food Logs for Reports & Forecasting
  const logs = [
    [1, 1, 'Chicken Breast', 'Meat & Fish', 1000, 'g', 'purchased', addDays(-10)],
    [1, 1, 'Chicken Breast', 'Meat & Fish', 500, 'g', 'consumed', addDays(-6)],
    [1, 1, 'Spinach', 'Vegetables', 500, 'g', 'purchased', addDays(-8)],
    [1, 1, 'Spinach', 'Vegetables', 250, 'g', 'consumed', addDays(-5)],
    [1, 1, 'Milk', 'Dairy & Eggs', 2, 'L', 'purchased', addDays(-7)],
    [1, 1, 'Milk', 'Dairy & Eggs', 1, 'L', 'consumed', addDays(-3)],
    [1, 1, 'Lettuce', 'Vegetables', 200, 'g', 'wasted', addDays(-2)]
  ];
  for (const l of logs) {
    db.run(`INSERT INTO food_logs (family_id, user_id, item_name, category, quantity, unit, action_type, logged_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, l);
  }
}

module.exports = {
  initDatabase,
  getDb,
  run,
  all,
  get,
  saveDatabase
};
