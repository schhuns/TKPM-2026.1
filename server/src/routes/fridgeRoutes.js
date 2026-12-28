const { all, get, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const foodRepo = require('../repositories/FoodInventoryRepository');
const reminderService = require('../services/ExpirationReminderService');
const { ensureCategory, ensureUnit } = require('../services/catalogService');
const { createRouter } = require('../utils/asyncRouter');

const router = createRouter();

router.use(authenticateToken);

router.get('/', async (req, res) => {
  const { search = '', category = '' } = req.query;
  const items = await foodRepo.findByScope({
    familyId: req.user.familyId,
    userId: req.user.id,
    search,
    category
  });
  res.json(items);
});

router.get('/alerts', async (req, res) => {
  const alerts = await reminderService.getExpirationAlerts({
    familyId: req.user.familyId,
    userId: req.user.id
  });
  res.json(alerts);
});

router.get('/catalogs', async (req, res) => {
  const categories = await all(`SELECT * FROM food_categories ORDER BY name ASC`);
  const units = await all(`SELECT * FROM units ORDER BY name ASC`);
  res.json({ categories, units });
});

router.post('/', async (req, res) => {
  const { name, category, quantity, unit, expirationDate, storageLocation } = req.body;
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (!name || !category || !quantity || !unit || !expirationDate) {
    return res.status(400).json({ error: 'Missing required food item fields' });
  }
  if (note.length > 255) {
    return res.status(400).json({ error: 'Food item note must be 255 characters or fewer' });
  }
  const item = await foodRepo.create({
    familyId: req.user.familyId,
    userId: req.user.id,
    name,
    note,
    category,
    quantity: Number(quantity),
    unit,
    expirationDate,
    storageLocation: storageLocation || 'Fridge'
  });
  res.status(201).json(item);
});

router.put('/:id', async (req, res) => {
  if (req.user.role === 'family_member' || req.user.role === 'member') {
    return res.status(403).json({ error: 'Family members cannot edit fridge items' });
  }
  const id = Number(req.params.id);
  const existing = await foodRepo.findById(id);
  if (!existing) return res.status(404).json({ error: 'Food item not found' });

  const name = typeof req.body.name === 'string' && req.body.name.trim() ? req.body.name.trim() : existing.name;
  const note = req.body.note !== undefined ? String(req.body.note || '').trim() : (existing.note || '');
  const category = typeof req.body.category === 'string' && req.body.category.trim() ? req.body.category.trim() : existing.category;
  const quantity = req.body.quantity !== undefined ? Number(req.body.quantity) : Number(existing.quantity);
  const unit = typeof req.body.unit === 'string' && req.body.unit.trim() ? req.body.unit.trim() : existing.unit;
  const expirationDate = typeof req.body.expirationDate === 'string' && req.body.expirationDate.trim() ? req.body.expirationDate.trim() : existing.expiration_date;
  const storageLocation = typeof req.body.storageLocation === 'string' && req.body.storageLocation.trim() ? req.body.storageLocation.trim() : existing.storage_location;

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return res.status(400).json({ error: 'Quantity must be a positive number' });
  }
  if (note.length > 255) {
    return res.status(400).json({ error: 'Food item note must be 255 characters or fewer' });
  }

  const categoryId = await ensureCategory(category);
  const unitId = await ensureUnit(unit);
  await run(
    `UPDATE fridge_items
     SET name = $1, note = $2, category_id = $3, quantity = $4, unit_id = $5, expiration_date = $6,
         storage_location = $7, updated_at = CURRENT_TIMESTAMP
     WHERE id = $8`,
    [name, note, categoryId, quantity, unitId, expirationDate, storageLocation, id]
  );
  res.json(await foodRepo.findById(id));
});

router.patch('/:id/location', async (req, res) => {
  if (req.user.role === 'family_member' || req.user.role === 'member') {
    return res.status(403).json({ error: 'Family members cannot change storage location' });
  }
  const { storage_location } = req.body;
  if (!storage_location) return res.status(400).json({ error: 'storage_location is required' });
  await run(`UPDATE fridge_items SET storage_location = $1 WHERE id = $2`, [storage_location, Number(req.params.id)]);
  res.json(await foodRepo.findById(Number(req.params.id)));
});

router.patch('/:id/expiry', async (req, res) => {
  if (req.user.role === 'family_member' || req.user.role === 'member') {
    return res.status(403).json({ error: 'Family members cannot change expiration date' });
  }
  const { expiration_date } = req.body;
  if (!expiration_date) return res.status(400).json({ error: 'expiration_date is required' });
  await run(`UPDATE fridge_items SET expiration_date = $1 WHERE id = $2`, [expiration_date, Number(req.params.id)]);
  res.json(await foodRepo.findById(Number(req.params.id)));
});

router.patch('/:id/use', async (req, res) => {
  const { usedQuantity, actionType = 'consumed' } = req.body;
  if (usedQuantity === undefined || Number(usedQuantity) <= 0) {
    return res.status(400).json({ error: 'usedQuantity must be greater than 0' });
  }
  const updated = await foodRepo.adjustQuantity(
    Number(req.params.id),
    Number(usedQuantity),
    actionType === 'wasted' ? 'wasted' : 'consumed',
    req.user.id
  );
  if (!updated) return res.status(404).json({ error: 'Food item not found' });
  res.json(updated);
});

router.delete('/:id', async (req, res) => {
  await foodRepo.delete(Number(req.params.id));
  res.json({ message: 'Item deleted' });
});

module.exports = router;
