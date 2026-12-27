const express = require('express');
const { all, get, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const foodRepo = require('../repositories/FoodInventoryRepository');
const reminderService = require('../services/ExpirationReminderService');

const router = express.Router();

router.use(authenticateToken);

router.get('/', (req, res) => {
  const { search = '', category = '' } = req.query;
  const items = foodRepo.findByScope({
    familyId: req.user.familyId,
    userId: req.user.id,
    search,
    category
  });
  res.json(items);
});

router.get('/alerts', (req, res) => {
  const alerts = reminderService.getExpirationAlerts({
    familyId: req.user.familyId,
    userId: req.user.id
  });
  res.json(alerts);
});

router.get('/catalogs', (req, res) => {
  const categories = all(`SELECT * FROM food_categories ORDER BY name ASC`);
  const units = all(`SELECT * FROM units ORDER BY name ASC`);
  res.json({ categories, units });
});

router.post('/', (req, res) => {
  const { name, category, quantity, unit, expirationDate, storageLocation } = req.body;
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (!name || !category || !quantity || !unit || !expirationDate) {
    return res.status(400).json({ error: 'Missing required food item fields' });
  }
  if (note.length > 255) {
    return res.status(400).json({ error: 'Food item note must be 255 characters or fewer' });
  }
  const item = foodRepo.create({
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

router.put('/:id', (req, res) => {
  if (req.user.role === 'family_member' || req.user.role === 'member') {
    return res.status(403).json({ error: 'Family members cannot edit fridge items' });
  }
  const id = Number(req.params.id);
  const existing = get(`SELECT * FROM fridge_items WHERE id = ?`, [id]);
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

  run(
    `UPDATE fridge_items
     SET name = ?, note = ?, category = ?, quantity = ?, unit = ?, expiration_date = ?, storage_location = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [name, note, category, quantity, unit, expirationDate, storageLocation, id]
  );
  res.json(get(`SELECT * FROM fridge_items WHERE id = ?`, [id]));
});

router.patch('/:id/location', (req, res) => {
  if (req.user.role === 'family_member' || req.user.role === 'member') {
    return res.status(403).json({ error: 'Family members cannot change storage location' });
  }
  const { storage_location } = req.body;
  if (!storage_location) return res.status(400).json({ error: 'storage_location is required' });
  run(`UPDATE fridge_items SET storage_location = ? WHERE id = ?`, [storage_location, Number(req.params.id)]);
  res.json(get(`SELECT * FROM fridge_items WHERE id = ?`, [Number(req.params.id)]));
});

router.patch('/:id/expiry', (req, res) => {
  if (req.user.role === 'family_member' || req.user.role === 'member') {
    return res.status(403).json({ error: 'Family members cannot change expiration date' });
  }
  const { expiration_date } = req.body;
  if (!expiration_date) return res.status(400).json({ error: 'expiration_date is required' });
  run(`UPDATE fridge_items SET expiration_date = ? WHERE id = ?`, [expiration_date, Number(req.params.id)]);
  res.json(get(`SELECT * FROM fridge_items WHERE id = ?`, [Number(req.params.id)]));
});

router.patch('/:id/use', (req, res) => {
  const { usedQuantity, actionType = 'consumed' } = req.body;
  if (usedQuantity === undefined || Number(usedQuantity) <= 0) {
    return res.status(400).json({ error: 'usedQuantity must be greater than 0' });
  }
  const updated = foodRepo.adjustQuantity(
    Number(req.params.id),
    Number(usedQuantity),
    actionType === 'wasted' ? 'wasted' : 'consumed',
    req.user.id
  );
  if (!updated) return res.status(404).json({ error: 'Food item not found' });
  res.json(updated);
});

router.delete('/:id', (req, res) => {
  foodRepo.delete(Number(req.params.id));
  res.json({ message: 'Item deleted' });
});

module.exports = router;
