const { convertQuantity, roundQuantity } = require('../utils/quantity');

function getMissingIngredients(plans, inventory) {
  const requirements = new Map();

  for (const plan of plans) {
    const ingredients = JSON.parse(plan.ingredients_json || '[]');
    if (!Array.isArray(ingredients)) {
      throw new Error(`Recipe "${plan.recipe_title}" has invalid ingredient data.`);
    }

    for (const ingredient of ingredients) {
      const name = typeof ingredient.name === 'string' ? ingredient.name.trim() : '';
      const unit = typeof ingredient.unit === 'string' ? ingredient.unit.trim() : '';
      const quantity = Number(ingredient.quantity);
      if (!name || !unit || !Number.isFinite(quantity) || quantity <= 0) {
        throw new Error(`Recipe "${plan.recipe_title}" has an invalid ingredient.`);
      }

      const normalizedName = name.toLowerCase();
      let requirement = Array.from(requirements.values()).find((entry) =>
        entry.normalizedName === normalizedName
        && convertQuantity(quantity, unit, entry.unit) !== null
      );

      if (!requirement) {
        const key = `${normalizedName}:${unit.toLowerCase()}`;
        requirement = {
          name,
          normalizedName,
          quantity: 0,
          unit
        };
        requirements.set(key, requirement);
      }
      requirement.quantity += convertQuantity(quantity, unit, requirement.unit);
    }
  }

  const missing = [];
  for (const requirement of requirements.values()) {
    const inStock = inventory.reduce((total, item) => {
      if (item.name.trim().toLowerCase() !== requirement.normalizedName) return total;
      const quantity = Number(item.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) return total;
      return total + (convertQuantity(quantity, item.unit, requirement.unit) || 0);
    }, 0);
    const shortfall = requirement.quantity - inStock;

    if (shortfall > 0.000001) {
      missing.push({
        name: requirement.name,
        quantity: roundQuantity(shortfall),
        unit: requirement.unit
      });
    }
  }

  return missing;
}

module.exports = {
  getMissingIngredients
};
