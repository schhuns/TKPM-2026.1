const express = require('express');
const { all, get, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const foodRepo = require('../repositories/FoodInventoryRepository');

const router = express.Router();
router.use(authenticateToken);

router.get('/recipes', (req, res) => {
  const { search = '' } = req.query;
  let sql = `SELECT r.*, CASE WHEN fr.id IS NOT NULL THEN 1 ELSE 0 END as is_favorite
             FROM recipes r
             LEFT JOIN favorite_recipes fr ON r.id = fr.recipe_id AND fr.user_id = ?`;
  const params = [req.user.id];

  if (search) {
    sql += ` WHERE LOWER(r.title) LIKE ? OR LOWER(r.ingredients_json) LIKE ?`;
    params.push(`%${search.toLowerCase()}%`, `%${search.toLowerCase()}%`);
  }
  sql += ` ORDER BY r.is_popular DESC, r.id ASC`;

  const rows = all(sql, params).map(r => ({
    ...r,
    ingredients: JSON.parse(r.ingredients_json || '[]'),
    dietary_tags: JSON.parse(r.dietary_tags || '[]')
  }));
  res.json(rows);
});

router.post('/recipes', (req, res) => {
  const { title, description, ingredients, instructions, prepTimeMins = 20, calories = 350, dietaryTags = [] } = req.body;
  if (!title || !ingredients || !instructions) {
    return res.status(400).json({ error: 'Title, ingredients, and instructions are required' });
  }
  const id = run(
    `INSERT INTO recipes (title, description, ingredients_json, instructions, prep_time_mins, calories, dietary_tags, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [title, description || '', JSON.stringify(ingredients), instructions, prepTimeMins, calories, JSON.stringify(dietaryTags), req.user.id]
  );
  res.status(201).json(get(`SELECT * FROM recipes WHERE id = ?`, [id]));
});

router.post('/recipes/:id/favorite', (req, res) => {
  const recipeId = Number(req.params.id);
  const existing = get(`SELECT id FROM favorite_recipes WHERE user_id = ? AND recipe_id = ?`, [req.user.id, recipeId]);
  if (existing) {
    run(`DELETE FROM favorite_recipes WHERE id = ?`, [existing.id]);
    return res.json({ isFavorite: false });
  }
  run(`INSERT INTO favorite_recipes (user_id, recipe_id) VALUES (?, ?)`, [req.user.id, recipeId]);
  res.json({ isFavorite: true });
});

router.get('/meal-plans', (req, res) => {
  const plans = all(
    `SELECT mp.*, r.title as recipe_title, r.calories, r.prep_time_mins
     FROM meal_plans mp
     LEFT JOIN recipes r ON mp.recipe_id = r.id
     WHERE (mp.family_id = ? OR mp.user_id = ?)
     ORDER BY mp.plan_date ASC`,
    [req.user.familyId || -1, req.user.id]
  );
  res.json(plans);
});

router.post('/meal-plans', (req, res) => {
  const { planDate, mealType, recipeId, customTitle } = req.body;
  if (!planDate || !mealType) {
    return res.status(400).json({ error: 'planDate and mealType are required' });
  }
  const id = run(
    `INSERT INTO meal_plans (family_id, user_id, plan_date, meal_type, recipe_id, custom_title)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [req.user.familyId || null, req.user.id, planDate, mealType, recipeId || null, customTitle || null]
  );
  res.status(201).json(get(`SELECT * FROM meal_plans WHERE id = ?`, [id]));
});

router.put('/meal-plans/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = get(`SELECT * FROM meal_plans WHERE id = ?`, [id]);
  if (!existing) return res.status(404).json({ error: 'Meal plan not found' });

  const { planDate, mealType, recipeId, customTitle, status } = req.body;
  run(
    `UPDATE meal_plans SET plan_date = ?, meal_type = ?, recipe_id = ?, custom_title = ?, status = ? WHERE id = ?`,
    [
      planDate || existing.plan_date,
      mealType || existing.meal_type,
      recipeId !== undefined ? (recipeId ? Number(recipeId) : null) : existing.recipe_id,
      customTitle !== undefined ? customTitle : existing.custom_title,
      status || existing.status,
      id
    ]
  );
  res.json(get(`SELECT * FROM meal_plans WHERE id = ?`, [id]));
});

router.delete('/meal-plans/:id', (req, res) => {
  run(`DELETE FROM meal_plans WHERE id = ?`, [Number(req.params.id)]);
  res.json({ message: 'Meal plan deleted' });
});

/**
 * Checks planned meals against refrigerator inventory and auto-creates
 * a shopping list for any missing ingredients.
 */
router.post('/meal-plans/auto-shopping-list', (req, res) => {
  const plans = all(
    `SELECT mp.*, r.ingredients_json, r.title as recipe_title
     FROM meal_plans mp
     JOIN recipes r ON mp.recipe_id = r.id
     WHERE mp.status = 'planned' AND (mp.family_id = ? OR mp.user_id = ?)`,
    [req.user.familyId || -1, req.user.id]
  );

  const inventory = foodRepo.findByScope({ familyId: req.user.familyId, userId: req.user.id });
  const invNames = new Set(inventory.map(i => i.name.toLowerCase()));

  const missingMap = new Map();
  for (const plan of plans) {
    const ingredients = JSON.parse(plan.ingredients_json || '[]');
    for (const ing of ingredients) {
      const key = ing.name.toLowerCase();
      if (!invNames.has(key) && !missingMap.has(key)) {
        missingMap.set(key, ing);
      }
    }
  }

  const missing = Array.from(missingMap.values());
  if (missing.length === 0) {
    return res.json({ message: 'All ingredients for planned meals are already in your refrigerator!', createdList: null });
  }

  const listId = run(
    `INSERT INTO shopping_lists (family_id, created_by, title, list_type) VALUES (?, ?, ?, 'weekly')`,
    [req.user.familyId || null, req.user.id, `Meal Plan Missing Ingredients (${new Date().toISOString().split('T')[0]})`]
  );

  for (const item of missing) {
    run(
      `INSERT INTO shopping_list_items (list_id, name, category, quantity, unit) VALUES (?, ?, 'Vegetables', ?, ?)`,
      [listId, item.name, item.quantity || 1, item.unit || 'pcs']
    );
  }

  res.status(201).json({
    message: `Created shopping list with ${missing.length} missing ingredient(s).`,
    createdListId: listId,
    missingIngredients: missing
  });
});

module.exports = router;
