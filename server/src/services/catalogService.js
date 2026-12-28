const { run } = require('../db/database');

async function ensureCategory(name, query = { run }) {
  const id = await query.run(
    `INSERT INTO food_categories (name) VALUES ($1)
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [name]
  );
  return id;
}

async function ensureUnit(abbreviation, query = { run }) {
  const knownNames = {
    g: 'grams',
    kg: 'kilograms',
    ml: 'milliliters',
    L: 'liters',
    pcs: 'pieces',
    pack: 'pack',
    tbsp: 'tablespoon'
  };
  const name = knownNames[abbreviation] || abbreviation;
  return query.run(
    `INSERT INTO units (name, abbreviation) VALUES ($1, $2)
     ON CONFLICT (abbreviation) DO UPDATE SET abbreviation = EXCLUDED.abbreviation
     RETURNING id`,
    [name, abbreviation]
  );
}

module.exports = { ensureCategory, ensureUnit };
