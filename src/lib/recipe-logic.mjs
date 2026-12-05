export function isRecipe(value) {
  if (!value || typeof value !== 'object') return false;
  const recipe = value;
  return typeof recipe.title === 'string' && recipe.title.trim().length > 0 &&
    typeof recipe.description === 'string' && Array.isArray(recipe.ingredients) && recipe.ingredients.length > 0 &&
    recipe.ingredients.every((item) => {
      if (!item || typeof item !== 'object') return false;
      const ingredient = item;
      return typeof ingredient.name === 'string' && ingredient.name.trim().length > 0 &&
        typeof ingredient.quantity === 'number' && Number.isFinite(ingredient.quantity) && ingredient.quantity > 0 &&
        typeof ingredient.unit === 'string' && ingredient.unit.trim().length > 0;
    }) && Array.isArray(recipe.steps) && recipe.steps.length > 0 &&
    recipe.steps.every((step) => typeof step === 'string' && step.trim().length > 0);
}

export function normalizeAllergens(value) {
  const aliases = {
    dairy: ['milk', 'cheese', 'butter', 'cream', 'yogurt', 'whey', 'casein'],
    milk: ['dairy', 'cheese', 'butter', 'cream', 'yogurt', 'whey', 'casein'],
    egg: ['eggs', 'mayonnaise'], eggs: ['egg', 'mayonnaise'],
    peanut: ['peanuts', 'groundnut'], peanuts: ['peanut', 'groundnut'],
    tree_nut: ['almond', 'cashew', 'walnut', 'pistachio', 'hazelnut', 'pecan'],
    gluten: ['wheat', 'barley', 'rye', 'flour', 'bread', 'pasta'],
    wheat: ['gluten', 'flour', 'bread', 'pasta'],
    soy: ['soya', 'soybean', 'tofu', 'edamame'],
    shellfish: ['shrimp', 'prawn', 'crab', 'lobster', 'oyster'],
  };
  const terms = value.toLowerCase().split(/[,;\n]/).map((item) => item.trim()).filter(Boolean);
  return [...new Set(terms.flatMap((term) => [term, ...(aliases[term.replace(/\s+/g, '_')] || aliases[term] || [])]))];
}

export function recipeHasAllergen(recipe, allergens) {
  const text = `${recipe.title} ${recipe.description} ${recipe.ingredients.map((item) => item.name).join(' ')}`.toLowerCase();
  return allergens.some((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[_\s]+/g, '[\\s_-]*');
    return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(text);
  });
}

export function computeMissingIngredients(ingredients, inventory) {
  const missing = [];
  for (const required of ingredients) {
    const match = inventory.find((item) => item.name.toLowerCase().trim() === required.name.toLowerCase().trim());
    if (!match) {
      missing.push({ name: required.name, needed: required.quantity, available: 0, missing: required.quantity, unit: required.unit });
    } else if (match.unit.toLowerCase() !== required.unit.toLowerCase()) {
      missing.push({ name: required.name, needed: required.quantity, available: match.quantity, missing: required.quantity, unit: required.unit, uncertainUnit: true });
    } else if (match.quantity < required.quantity) {
      missing.push({ name: required.name, needed: required.quantity, available: match.quantity, missing: Number((required.quantity - match.quantity).toFixed(2)), unit: required.unit });
    }
  }
  return missing;
}

export async function applyPurchasedItem(transaction, item, householdId) {
  if (item.inventoryAddedAt) return false;
  const householdInventory = await transaction.inventoryItem.findMany({ where: { householdId } });
  const matchingInventory = householdInventory.find((inventoryItem) =>
    inventoryItem.name.trim().toLocaleLowerCase() === item.name.trim().toLocaleLowerCase() &&
    inventoryItem.unit.trim().toLocaleLowerCase() === item.unit.trim().toLocaleLowerCase()
  );
  if (matchingInventory) {
    await transaction.inventoryItem.update({
      where: { id: matchingInventory.id },
      data: { quantity: matchingInventory.quantity + item.quantity },
    });
  } else {
    await transaction.inventoryItem.create({
      data: {
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        category: item.category,
        location: 'Pantry',
        householdId,
      },
    });
  }
  await transaction.shoppingItem.update({
    where: { id: item.id },
    data: { inventoryAddedAt: new Date() },
  });
  return true;
}
