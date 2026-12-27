const UNIT_CONVERSIONS = {
  g: { dimension: 'mass', factor: 1 },
  gram: { dimension: 'mass', factor: 1 },
  grams: { dimension: 'mass', factor: 1 },
  kg: { dimension: 'mass', factor: 1000 },
  kilogram: { dimension: 'mass', factor: 1000 },
  kilograms: { dimension: 'mass', factor: 1000 },
  ml: { dimension: 'volume', factor: 1 },
  milliliter: { dimension: 'volume', factor: 1 },
  milliliters: { dimension: 'volume', factor: 1 },
  l: { dimension: 'volume', factor: 1000 },
  liter: { dimension: 'volume', factor: 1000 },
  liters: { dimension: 'volume', factor: 1000 },
  pcs: { dimension: 'count', factor: 1 },
  piece: { dimension: 'count', factor: 1 },
  pieces: { dimension: 'count', factor: 1 }
};

function convertQuantity(quantity, fromUnit, toUnit) {
  const amount = Number(quantity);
  const normalizedFrom = String(fromUnit || '').trim().toLowerCase();
  const normalizedTo = String(toUnit || '').trim().toLowerCase();
  if (!Number.isFinite(amount) || !normalizedFrom || !normalizedTo) return null;

  const from = UNIT_CONVERSIONS[normalizedFrom] || { dimension: normalizedFrom, factor: 1 };
  const to = UNIT_CONVERSIONS[normalizedTo] || { dimension: normalizedTo, factor: 1 };
  if (from.dimension !== to.dimension) return null;

  return amount * from.factor / to.factor;
}

function roundQuantity(quantity) {
  return Math.round(quantity * 1000) / 1000;
}

module.exports = {
  convertQuantity,
  roundQuantity
};
