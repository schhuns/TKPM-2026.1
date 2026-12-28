const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const { initDatabase, all, transaction, closeDatabase } = require('../src/db/database');

const sourcePath = path.resolve(process.argv[2] || path.join(__dirname, '../data/grocery.sqlite'));

function readTable(database, table) {
  const statement = database.prepare(`SELECT * FROM ${table}`);
  const rows = [];
  while (statement.step()) rows.push(statement.getAsObject());
  statement.free();
  return rows;
}

async function main() {
  if (!fs.existsSync(sourcePath)) throw new Error(`SQLite database not found: ${sourcePath}`);
  await initDatabase({ seed: false, cleanup: false });
  const targetCount = Number((await all('SELECT COUNT(*) AS count FROM users'))[0].count);
  if (targetCount > 0) {
    throw new Error('The PostgreSQL target is not empty. Refusing to copy SQLite data into it.');
  }

  const SQL = await initSqlJs();
  const source = new SQL.Database(fs.readFileSync(sourcePath));
  const rows = Object.fromEntries([
    'users', 'family_groups', 'family_members', 'family_join_requests',
    'food_categories', 'units', 'fridge_items', 'shopping_lists',
    'shopping_list_items', 'recipes', 'favorite_recipes', 'meal_plans',
    'food_logs', 'notifications'
  ].map(table => [table, readTable(source, table)]));
  source.close();

  await transaction(async query => {
    const categoryIds = new Map();
    const unitIds = new Map();

    async function addCategory(name, advice = '', shelfLifeDays = 7) {
      if (!name) throw new Error('Cannot migrate a row with an empty food category.');
      if (categoryIds.has(name)) return categoryIds.get(name);
      await query.run(
        `INSERT INTO food_categories (name, storage_advice, default_shelf_life_days)
         VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING`,
        [name, advice || '', shelfLifeDays || 7]
      );
      const category = await query.get('SELECT id FROM food_categories WHERE name = $1', [name]);
      categoryIds.set(name, category.id);
      return category.id;
    }

    async function addUnit(abbreviation, name = abbreviation) {
      if (!abbreviation) throw new Error('Cannot migrate a row with an empty unit.');
      if (unitIds.has(abbreviation)) return unitIds.get(abbreviation);
      await query.run(
        `INSERT INTO units (name, abbreviation) VALUES ($1, $2)
         ON CONFLICT (abbreviation) DO NOTHING`,
        [name || abbreviation, abbreviation]
      );
      const unit = await query.get('SELECT id FROM units WHERE abbreviation = $1', [abbreviation]);
      unitIds.set(abbreviation, unit.id);
      return unit.id;
    }

    async function copy(table, columns, values) {
      const placeholders = values.map((_, index) => `$${index + 1}`).join(', ');
      await query.run(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
        values
      );
    }

    for (const user of rows.users) {
      await copy('users',
        ['id', 'name', 'email', 'password_hash', 'role', 'preferences', 'avatar_url', 'is_locked', 'created_at'],
        [user.id, user.name, user.email, user.password_hash, user.role, user.preferences || '{}',
          user.avatar_url || '', user.is_locked || 0, user.created_at || new Date().toISOString()]);
    }
    for (const family of rows.family_groups) {
      await copy('family_groups', ['id', 'name', 'invite_code', 'created_by', 'created_at'],
        [family.id, family.name, family.invite_code, family.created_by, family.created_at || new Date().toISOString()]);
    }
    for (const category of rows.food_categories) {
      await addCategory(category.name, category.storage_advice, category.default_shelf_life_days);
    }
    for (const unit of rows.units) await addUnit(unit.abbreviation, unit.name);
    for (const item of rows.fridge_items) await addCategory(item.category);
    for (const item of rows.fridge_items) await addUnit(item.unit);
    for (const item of rows.shopping_list_items) await addCategory(item.category);
    for (const item of rows.shopping_list_items) await addUnit(item.unit);
    for (const log of rows.food_logs) await addCategory(log.category);
    for (const log of rows.food_logs) await addUnit(log.unit);

    for (const member of rows.family_members) {
      await copy('family_members', ['id', 'family_id', 'user_id', 'joined_at'],
        [member.id, member.family_id, member.user_id, member.joined_at || new Date().toISOString()]);
    }
    for (const request of rows.family_join_requests) {
      await copy('family_join_requests',
        ['id', 'family_id', 'user_id', 'requested_role', 'requested_by', 'status', 'approved_by', 'created_at', 'updated_at'],
        [request.id, request.family_id, request.user_id, request.requested_role, request.requested_by,
          request.status, request.approved_by, request.created_at || new Date().toISOString(),
          request.updated_at || request.created_at || new Date().toISOString()]);
    }
    for (const recipe of rows.recipes) {
      await copy('recipes',
        ['id', 'title', 'description', 'instructions', 'prep_time_mins', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'dietary_tags', 'is_popular', 'created_by', 'created_at'],
        [recipe.id, recipe.title, recipe.description, recipe.instructions, recipe.prep_time_mins,
          recipe.calories, recipe.protein_g, recipe.carbs_g, recipe.fat_g, recipe.dietary_tags || '[]',
          recipe.is_popular || 0, recipe.created_by, recipe.created_at || new Date().toISOString()]);
      const ingredients = JSON.parse(recipe.ingredients_json || '[]');
      if (!Array.isArray(ingredients)) throw new Error(`Recipe ${recipe.id} has invalid ingredients_json.`);
      for (const ingredient of ingredients) {
        await copy('recipe_ingredients', ['recipe_id', 'name', 'quantity', 'unit_id'],
          [recipe.id, ingredient.name, ingredient.quantity, await addUnit(ingredient.unit)]);
      }
    }
    for (const plan of rows.meal_plans) {
      await copy('meal_plans',
        ['id', 'family_id', 'user_id', 'plan_date', 'meal_type', 'recipe_id', 'custom_title', 'status'],
        [plan.id, plan.family_id, plan.user_id, plan.plan_date, plan.meal_type, plan.recipe_id,
          plan.custom_title, plan.status || 'planned']);
    }
    for (const list of rows.shopping_lists) {
      await copy('shopping_lists',
        ['id', 'family_id', 'created_by', 'title', 'list_type', 'status', 'source_meal_plan_id', 'source_recipe_id', 'created_at'],
        [list.id, list.family_id, list.created_by, list.title, list.list_type || 'daily',
          list.status || 'active', list.source_meal_plan_id, list.source_recipe_id,
          list.created_at || new Date().toISOString()]);
    }
    for (const item of rows.fridge_items) {
      await copy('fridge_items',
        ['id', 'family_id', 'user_id', 'name', 'note', 'category_id', 'quantity', 'unit_id', 'expiration_date', 'storage_location', 'status', 'flagged_invalid', 'created_at', 'updated_at'],
        [item.id, item.family_id, item.user_id, item.name, item.note || '', await addCategory(item.category),
          item.quantity, await addUnit(item.unit), item.expiration_date, item.storage_location || 'Fridge',
          item.status || 'available', item.flagged_invalid || 0, item.created_at || new Date().toISOString(),
          item.updated_at || item.created_at || new Date().toISOString()]);
    }
    for (const item of rows.shopping_list_items) {
      await copy('shopping_list_items',
        ['id', 'list_id', 'name', 'category_id', 'quantity', 'unit_id', 'assigned_to', 'is_purchased', 'purchased_by', 'purchased_at'],
        [item.id, item.list_id, item.name, await addCategory(item.category), item.quantity || 1,
          await addUnit(item.unit), item.assigned_to, item.is_purchased || 0, item.purchased_by, item.purchased_at]);
    }
    for (const favorite of rows.favorite_recipes) {
      await copy('favorite_recipes', ['id', 'user_id', 'recipe_id'],
        [favorite.id, favorite.user_id, favorite.recipe_id]);
    }
    for (const log of rows.food_logs) {
      await copy('food_logs',
        ['id', 'family_id', 'user_id', 'item_name', 'category_id', 'quantity', 'unit_id', 'action_type', 'logged_at'],
        [log.id, log.family_id, log.user_id, log.item_name, await addCategory(log.category),
          log.quantity, await addUnit(log.unit), log.action_type, log.logged_at || new Date().toISOString()]);
    }
    for (const notification of rows.notifications) {
      await copy('notifications',
        ['id', 'user_id', 'family_id', 'type', 'message', 'is_read', 'created_at'],
        [notification.id, notification.user_id, notification.family_id, notification.type,
          notification.message, notification.is_read || 0, notification.created_at || new Date().toISOString()]);
    }

    for (const table of [
      'users', 'family_groups', 'family_members', 'family_join_requests', 'food_categories',
      'units', 'fridge_items', 'shopping_lists', 'shopping_list_items', 'recipes',
      'recipe_ingredients', 'favorite_recipes', 'meal_plans', 'food_logs', 'notifications'
    ]) {
      await query.run(
        `SELECT setval(pg_get_serial_sequence($1, 'id'),
          GREATEST(COALESCE((SELECT MAX(id) FROM ${table}), 1)),
          EXISTS (SELECT 1 FROM ${table}))`,
        [table]
      );
    }
  });

  console.log(`Copied SQLite data from ${sourcePath} to PostgreSQL.`);
}

main()
  .catch(error => {
    console.error('SQLite migration failed:', error);
    process.exitCode = 1;
  })
  .finally(closeDatabase);
