const express = require('express');
const { all, get, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const foodRepo = require('../repositories/FoodInventoryRepository');

const router = express.Router();
router.use(authenticateToken);

router.get('/', (req, res) => {
  const lists = all(
    `SELECT * FROM shopping_lists WHERE (family_id = ? OR created_by = ?) ORDER BY created_at DESC`,
    [req.user.familyId || -1, req.user.id]
  );

  const enriched = lists.map(list => {
    const items = all(
      `SELECT sli.*, u.name as assigned_to_name
       FROM shopping_list_items sli
       LEFT JOIN users u ON sli.assigned_to = u.id
       WHERE sli.list_id = ?`,
      [list.id]
    );
    return { ...list, items };
  });

  res.json(enriched);
});

router.post('/', (req, res) => {
  const { title, listType = 'daily', items = [] } = req.body;
  if (!title) return res.status(400).json({ error: 'List title is required' });

  const listId = run(
    `INSERT INTO shopping_lists (family_id, created_by, title, list_type) VALUES (?, ?, ?, ?)`,
    [req.user.familyId || null, req.user.id, title, listType]
  );

  for (const item of items) {
    run(
      `INSERT INTO shopping_list_items (list_id, name, category, quantity, unit, assigned_to) VALUES (?, ?, ?, ?, ?, ?)`,
      [listId, item.name, item.category || 'Vegetables', item.quantity || 1, item.unit || 'pcs', item.assignedTo || null]
    );
  }

  const created = get(`SELECT * FROM shopping_lists WHERE id = ?`, [listId]);
  res.status(201).json({ ...created, items: all(`SELECT * FROM shopping_list_items WHERE list_id = ?`, [listId]) });
});

router.post('/:id/items', (req, res) => {
  const { name, category = 'Vegetables', quantity = 1, unit = 'pcs', assignedTo = null } = req.body;
  if (!name) return res.status(400).json({ error: 'Item name is required' });

  const id = run(
    `INSERT INTO shopping_list_items (list_id, name, category, quantity, unit, assigned_to) VALUES (?, ?, ?, ?, ?, ?)`,
    [Number(req.params.id), name, category, Number(quantity), unit, assignedTo]
  );
  res.status(201).json(get(`SELECT * FROM shopping_list_items WHERE id = ?`, [id]));
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const list = get(`SELECT * FROM shopping_lists WHERE id = ?`, [id]);
  if (!list) return res.status(404).json({ error: 'Shopping list not found' });
  if ((req.user.role === 'family_member' || req.user.role === 'member') && list.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Family members cannot modify homemaker shopping lists' });
  }

  const { title, listType } = req.body;
  run(
    `UPDATE shopping_lists SET title = ?, list_type = ? WHERE id = ?`,
    [title ? title.trim() : list.title, listType || list.list_type, id]
  );
  res.json(get(`SELECT * FROM shopping_lists WHERE id = ?`, [id]));
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const list = get(`SELECT * FROM shopping_lists WHERE id = ?`, [id]);
  if (!list) return res.status(404).json({ error: 'Shopping list not found' });
  if ((req.user.role === 'family_member' || req.user.role === 'member') && list.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Family members cannot delete homemaker shopping lists' });
  }
  run(`DELETE FROM shopping_lists WHERE id = ?`, [id]);
  res.json({ message: 'Shopping list deleted' });
});

router.put('/items/:itemId', (req, res) => {
  const itemId = Number(req.params.itemId);
  const item = get(`SELECT * FROM shopping_list_items WHERE id = ?`, [itemId]);
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const list = get(`SELECT * FROM shopping_lists WHERE id = ?`, [item.list_id]);
  if (list && (req.user.role === 'family_member' || req.user.role === 'member') && list.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Family members cannot modify items in homemaker shopping lists' });
  }

  const { name, quantity, unit, category } = req.body || {};
  const nextName = typeof name === 'string' && name.trim() ? name.trim() : item.name;
  const nextQty = quantity !== undefined ? Number(quantity) : Number(item.quantity);
  const nextUnit = typeof unit === 'string' && unit.trim() ? unit.trim() : item.unit;
  const nextCategory = typeof category === 'string' && category.trim() ? category.trim() : item.category;

  if (!Number.isFinite(nextQty) || nextQty <= 0) {
    return res.status(400).json({ error: 'Quantity must be a positive number' });
  }

  run(
    `UPDATE shopping_list_items SET name = ?, quantity = ?, unit = ?, category = ? WHERE id = ?`,
    [nextName, nextQty, nextUnit, nextCategory, itemId]
  );
  res.json(get(`SELECT * FROM shopping_list_items WHERE id = ?`, [itemId]));
});

router.delete('/items/:itemId', (req, res) => {
  const item = get(`SELECT * FROM shopping_list_items WHERE id = ?`, [Number(req.params.itemId)]);
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const list = get(`SELECT * FROM shopping_lists WHERE id = ?`, [item.list_id]);
  if (list && (req.user.role === 'family_member' || req.user.role === 'member') && list.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Family members cannot delete items from homemaker shopping lists' });
  }
  run(`DELETE FROM shopping_list_items WHERE id = ?`, [Number(req.params.itemId)]);
  res.json({ message: 'Item deleted' });
});

router.patch('/items/:itemId/toggle', (req, res) => {
  const item = get(`SELECT * FROM shopping_list_items WHERE id = ?`, [Number(req.params.itemId)]);
  if (!item) return res.status(404).json({ error: 'Item not found' });

  const nextState = item.is_purchased ? 0 : 1;
  run(
    `UPDATE shopping_list_items SET is_purchased = ?, purchased_by = ?, purchased_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [nextState, nextState ? req.user.id : null, item.id]
  );
  res.json(get(`SELECT * FROM shopping_list_items WHERE id = ?`, [item.id]));
});

/**
 * Completes a shopping list and automatically adds purchased items
 * into the refrigerator inventory.
 */
router.post('/:id/complete', (req, res) => {
  const listId = Number(req.params.id);
  const list = get(`SELECT * FROM shopping_lists WHERE id = ?`, [listId]);
  if (!list) return res.status(404).json({ error: 'Shopping list not found' });

  const purchasedItems = all(
    `SELECT * FROM shopping_list_items WHERE list_id = ? AND is_purchased = 1`,
    [listId]
  );

  const addedToFridge = [];
  for (const item of purchasedItems) {
    const cat = get(`SELECT default_shelf_life_days FROM food_categories WHERE name = ?`, [item.category]);
    const days = cat ? cat.default_shelf_life_days : 7;
    const expDate = new Date();
    expDate.setDate(expDate.getDate() + days);

    const created = foodRepo.create({
      familyId: req.user.familyId,
      userId: req.user.id,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      expirationDate: expDate.toISOString().split('T')[0],
      storageLocation: item.category === 'Dry Goods' || item.category === 'Spices & Sauces' ? 'Pantry' : 'Fridge'
    });
    addedToFridge.push(created);
  }

  run(`UPDATE shopping_lists SET status = 'completed' WHERE id = ?`, [listId]);
  res.json({ message: 'Shopping list completed and refrigerator updated', addedToFridge });
});

module.exports = router;
