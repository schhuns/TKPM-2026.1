const express = require('express');
const { all, get, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const foodRepo = require('../repositories/FoodInventoryRepository');
const mealPlanShoppingService = require('../services/MealPlanShoppingService');

const router = express.Router();
router.use(authenticateToken);

function parseInstructions(value) {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every(step => typeof step === 'string')) {
      return parsed;
    }
  } catch {
    // Older catalog entries store instructions as plain text.
  }
  return String(value || '').split(/\r?\n/).map(step => step.trim()).filter(Boolean);
}

function isValidIngredients(ingredients) {
  return Array.isArray(ingredients)
    && ingredients.length > 0
    && ingredients.every(ingredient =>
      ingredient
      && typeof ingredient.name === 'string'
      && ingredient.name.trim()
      && typeof ingredient.unit === 'string'
      && ingredient.unit.trim()
      && Number.isFinite(Number(ingredient.quantity))
      && Number(ingredient.quantity) > 0
    );
}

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
    instructions: parseInstructions(r.instructions),
    dietary_tags: JSON.parse(r.dietary_tags || '[]')
  }));
  res.json(rows);
});

router.post('/recipes', (req, res) => {
  const { title, description, ingredients, instructions, prepTimeMins = 20, calories = 350, dietaryTags = [] } = req.body || {};
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const steps = Array.isArray(instructions) ? instructions : [instructions];
  if (
    !cleanTitle
    || !isValidIngredients(ingredients)
    || !steps.length
    || steps.some(step => typeof step !== 'string' || !step.trim())
  ) {
    return res.status(400).json({ error: 'Title, ingredients, and instructions are required' });
  }

  const existing = get(
    `SELECT id, title FROM recipes WHERE created_by = ? AND LOWER(title) = LOWER(?)`,
    [req.user.id, cleanTitle]
  );
  if (existing) return res.json({ ...existing, alreadyExists: true });

  const normalizedInstructions = Array.isArray(instructions)
    ? JSON.stringify(instructions.map(step => step.trim()))
    : instructions.trim();
  const id = run(
    `INSERT INTO recipes (title, description, ingredients_json, instructions, prep_time_mins, calories, dietary_tags, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [cleanTitle, description || '', JSON.stringify(ingredients), normalizedInstructions, prepTimeMins, calories, JSON.stringify(dietaryTags), req.user.id]
  );
  res.status(201).json(get(`SELECT * FROM recipes WHERE id = ?`, [id]));
});

router.put('/recipes/:id', (req, res) => {
  const recipe = get(`SELECT id, created_by FROM recipes WHERE id = ?`, [Number(req.params.id)]);
  if (!recipe) return res.status(404).json({ error: 'Recipe not found' });
  if (recipe.created_by !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the recipe creator or an administrator can edit its ingredients' });
  }

  const { ingredients } = req.body || {};
  if (!isValidIngredients(ingredients)) {
    return res.status(400).json({ error: 'Add at least one valid ingredient with a name, quantity, and unit' });
  }

  const normalizedIngredients = ingredients.map(ingredient => ({
    name: ingredient.name.trim(),
    quantity: Number(ingredient.quantity),
    unit: ingredient.unit.trim()
  }));
  run(`UPDATE recipes SET ingredients_json = ? WHERE id = ?`, [
    JSON.stringify(normalizedIngredients),
    recipe.id
  ]);
  return res.json({ id: recipe.id, ingredients: normalizedIngredients });
});

router.delete('/recipes/:id', (req, res) => {
  if (req.user.role !== 'homemaker' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only a homemaker or administrator can delete recipes' });
  }

  const recipe = get(`SELECT id, title FROM recipes WHERE id = ?`, [Number(req.params.id)]);
  if (!recipe) return res.status(404).json({ error: 'Recipe not found' });

  run(
    `UPDATE meal_plans SET custom_title = ?, recipe_id = NULL
     WHERE recipe_id = ? AND (custom_title IS NULL OR TRIM(custom_title) = '')`,
    [recipe.title, recipe.id]
  );
  run(`UPDATE meal_plans SET recipe_id = NULL WHERE recipe_id = ?`, [recipe.id]);
  run(`DELETE FROM favorite_recipes WHERE recipe_id = ?`, [recipe.id]);
  run(`DELETE FROM recipes WHERE id = ?`, [recipe.id]);

  return res.json({ message: 'Recipe deleted from catalog', id: recipe.id });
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
 * Checks each planned meal against refrigerator inventory and creates
 * a separate shopping list for each meal that needs ingredients.
 */
router.post('/meal-plans/auto-shopping-list', (req, res) => {
  const plans = all(
    `SELECT mp.*, r.ingredients_json, r.title as recipe_title
     FROM meal_plans mp
     LEFT JOIN recipes r ON mp.recipe_id = r.id
     WHERE mp.status = 'planned' AND (mp.family_id = ? OR mp.user_id = ?)`,
    [req.user.familyId || -1, req.user.id]
  );
  if (plans.length === 0) {
    return res.status(400).json({ error: 'Add a planned meal before creating a shopping list.' });
  }

  const recipePlans = plans.filter(plan => plan.ingredients_json);
  if (recipePlans.length === 0) {
    return res.status(400).json({
      error: 'These planned meals do not have saved recipes. Save a Gemini suggestion to the Recipe Catalog, then add it to your meal plan first.'
    });
  }

  const inventory = foodRepo.findByScope({ familyId: req.user.familyId, userId: req.user.id });
  const familyId = req.user.familyId || null;
  const recipeTitleCounts = new Map();
  for (const plan of recipePlans) {
    recipeTitleCounts.set(plan.recipe_title, (recipeTitleCounts.get(plan.recipe_title) || 0) + 1);
  }

  const createdLists = [];
  let existingListCount = 0;
  for (const plan of recipePlans) {
    const existingList = get(
      `SELECT id FROM shopping_lists
       WHERE source_meal_plan_id = ? AND source_recipe_id = ?`,
      [plan.id, plan.recipe_id]
    );
    if (existingList) {
      existingListCount += 1;
      continue;
    }

    const missing = mealPlanShoppingService.getMissingIngredients([plan], inventory);
    if (missing.length === 0) continue;

    const repeatedRecipe = recipeTitleCounts.get(plan.recipe_title) > 1;
    const planSuffix = repeatedRecipe ? ` (${plan.plan_date}, ${plan.meal_type})` : '';
    const listTitle = `Ingredients for ${plan.recipe_title}${planSuffix}`;
    const listId = run(
      `INSERT INTO shopping_lists
         (family_id, created_by, title, list_type, source_meal_plan_id, source_recipe_id)
       VALUES (?, ?, ?, 'weekly', ?, ?)`,
      [familyId, req.user.id, listTitle, plan.id, plan.recipe_id]
    );

    for (const item of missing) {
      run(
        `INSERT INTO shopping_list_items (list_id, name, category, quantity, unit) VALUES (?, ?, 'Vegetables', ?, ?)`,
        [listId, item.name, item.quantity, item.unit]
      );
    }

    createdLists.push({
      id: listId,
      planId: plan.id,
      title: listTitle,
      recipeTitle: plan.recipe_title,
      missingIngredients: missing
    });
  }

  const message = createdLists.length
    ? `Created ${createdLists.length} separate shopping list${createdLists.length === 1 ? '' : 's'} for planned meals.${existingListCount ? ` ${existingListCount} meal${existingListCount === 1 ? ' already has' : 's already have'} a list.` : ''}`
    : existingListCount
      ? 'Shopping lists already exist for these planned meals.'
      : 'All ingredients for planned meals are already in your refrigerator!';

  return res.status(createdLists.length ? 201 : 200).json({
    message,
    createdListId: createdLists.length === 1 ? createdLists[0].id : null,
    createdLists,
    alreadyExists: existingListCount > 0,
    missingIngredients: createdLists.flatMap(list => list.missingIngredients)
  });
});

module.exports = router;
