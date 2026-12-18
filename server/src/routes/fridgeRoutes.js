const express = require('express');
const { all } = require('../db/database');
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
  if (!name || !category || !quantity || !unit || !expirationDate) {
    return res.status(400).json({ error: 'Missing required food item fields' });
  }
  const item = foodRepo.create({
    familyId: req.user.familyId,
    userId: req.user.id,
    name,
    category,
    quantity: Number(quantity),
    unit,
    expirationDate,
    storageLocation: storageLocation || 'Fridge'
  });
  res.status(201).json(item);
});

router.patch('/:id/use', (req, res) => {
  const { usedQuantity, actionType = 'consumed' } = req.body;
  if (usedQuantity === undefined || Number(usedQuantity) <= 0) {
    return res.status(400).json({ error: 'usedQuantity must be greater than 0' });
  }
  const updated = foodRepo.adjustQuantity(
    Number(req.params.id),
    Number(usedQuantity),
    actionType === 'wasted' ? 'wasted' : 'consumed'
  );
  if (!updated) return res.status(404).json({ error: 'Food item not found' });
  res.json(updated);
});

router.delete('/:id', (req, res) => {
  foodRepo.delete(Number(req.params.id));
  res.json({ message: 'Item deleted' });
});

module.exports = router;
