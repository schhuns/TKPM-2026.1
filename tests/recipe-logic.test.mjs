import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPurchasedItem, computeMissingIngredients, isRecipe, normalizeAllergens, recipeHasAllergen } from '../src/lib/recipe-logic.mjs';

const validRecipe = {
  title: 'Tomato rice',
  description: 'A quick meal',
  ingredients: [{ name: 'Rice', quantity: 200, unit: 'g' }],
  steps: ['Cook the rice.'],
};

test('AI recipe validation rejects missing or malformed fields', () => {
  assert.equal(isRecipe(validRecipe), true);
  assert.equal(isRecipe({ ...validRecipe, ingredients: [{ name: 'Rice', quantity: 0, unit: 'g' }] }), false);
  assert.equal(isRecipe({ ...validRecipe, steps: [] }), false);
  assert.equal(isRecipe(null), false);
});

test('allergy terms expand common aliases and detect recipe matches', () => {
  const allergens = normalizeAllergens('peanut, milk');
  assert.ok(allergens.includes('groundnut'));
  assert.ok(allergens.includes('cheese'));
  assert.equal(recipeHasAllergen({ ...validRecipe, ingredients: [{ name: 'Peanut butter', quantity: 1, unit: 'tbsp' }] }, allergens), true);
  assert.equal(recipeHasAllergen(validRecipe, allergens), false);
});

test('AI suggestion pipeline validates, filters, and annotates candidates before display', () => {
  const candidates = [
    validRecipe,
    { ...validRecipe, title: 'Peanut rice', ingredients: [{ name: 'Peanuts', quantity: 1, unit: 'cup' }] },
    { ...validRecipe, title: 'Broken recipe', steps: [] },
  ];
  const allergens = normalizeAllergens('peanut');
  const suggestions = candidates
    .filter((recipe) => isRecipe(recipe) && !recipeHasAllergen(recipe, allergens))
    .map((recipe) => ({ ...recipe, missingIngredients: computeMissingIngredients(recipe.ingredients, []) }));
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].missingIngredients[0].name, 'Rice');
  assert.equal(suggestions[0].missingIngredients[0].missing, 200);
});

test('missing ingredient math subtracts compatible stock and flags uncertain units', () => {
  const missing = computeMissingIngredients([
    { name: 'Eggs', quantity: 3, unit: 'pcs' },
    { name: 'Rice', quantity: 200, unit: 'g' },
    { name: 'Milk', quantity: 100, unit: 'ml' },
  ], [
    { name: 'Eggs', quantity: 1, unit: 'pcs' },
    { name: 'Rice', quantity: 300, unit: 'g' },
    { name: 'Milk', quantity: 1, unit: 'cup' },
  ]);
  assert.deepEqual(missing, [
    { name: 'Eggs', needed: 3, available: 1, missing: 2, unit: 'pcs' },
    { name: 'Milk', needed: 100, available: 1, missing: 100, unit: 'ml', uncertainUnit: true },
  ]);
});

test('purchase workflow adds shopping quantity to matching pantry stock only once', async () => {
  const state = { inventory: [{ id: 'pantry-1', name: 'Milk', quantity: 1, unit: 'L' }], marker: null };
  const transaction = {
    inventoryItem: {
      findMany: async () => state.inventory,
      update: async ({ where, data }) => {
        const row = state.inventory.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      },
      create: async ({ data }) => { const row = { id: 'pantry-new', ...data }; state.inventory.push(row); return row; },
    },
    shoppingItem: {
      update: async ({ data }) => { state.marker = data.inventoryAddedAt; return { id: 'shopping-1', ...data }; },
    },
  };
  const item = { id: 'shopping-1', name: ' milk ', quantity: 2, unit: 'l', category: 'Dairy', inventoryAddedAt: null };
  assert.equal(await applyPurchasedItem(transaction, item, 'household-1'), true);
  assert.equal(state.inventory.length, 1);
  assert.equal(state.inventory[0].quantity, 3);
  assert.ok(state.marker instanceof Date);
  assert.equal(await applyPurchasedItem(transaction, { ...item, inventoryAddedAt: state.marker }, 'household-1'), false);
  assert.equal(state.inventory[0].quantity, 3);
});

test('purchase workflow creates a pantry entry when stock is not present', async () => {
  const created = [];
  const transaction = {
    inventoryItem: {
      findMany: async () => [],
      update: async () => { throw new Error('Should not update when there is no matching stock'); },
      create: async ({ data }) => { created.push(data); return data; },
    },
    shoppingItem: { update: async () => ({}) },
  };
  await applyPurchasedItem(transaction, { id: 'shopping-2', name: 'Rice', quantity: 2, unit: 'kg', category: 'Dry goods', inventoryAddedAt: null }, 'household-1');
  assert.deepEqual(created, [{ name: 'Rice', quantity: 2, unit: 'kg', category: 'Dry goods', location: 'Pantry', householdId: 'household-1' }]);
});
