const { all, get, run, transaction } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const { ensureCategory, ensureUnit } = require('../services/catalogService');
const { createRouter } = require('../utils/asyncRouter');

const router = createRouter();
router.use(authenticateToken);

router.get('/', async (req, res) => {
  const lists = await all(
    `SELECT * FROM shopping_lists WHERE (family_id = $1 OR created_by = $2) ORDER BY created_at DESC`,
    [req.user.familyId || -1, req.user.id]
  );

  const enriched = await Promise.all(lists.map(async list => {
    const items = await all(
      `SELECT sli.*, fc.name AS category, units.abbreviation AS unit, u.name as assigned_to_name
       FROM shopping_list_items sli
       JOIN food_categories fc ON fc.id = sli.category_id
       JOIN units ON units.id = sli.unit_id
       LEFT JOIN users u ON sli.assigned_to = u.id
       WHERE sli.list_id = $1`,
      [list.id]
    );
    return { ...list, items };
  }));

  res.json(enriched);
});

router.post('/', async (req, res) => {
  const { title, listType = 'daily', items = [] } = req.body;
  if (!title) return res.status(400).json({ error: 'List title is required' });

  const listId = await transaction(async query => {
    const id = await query.run(
      `INSERT INTO shopping_lists (family_id, created_by, title, list_type) VALUES ($1, $2, $3, $4)`,
      [req.user.familyId || null, req.user.id, title, listType]
    );
    for (const item of items) {
      const categoryId = await ensureCategory(item.category || 'Vegetables', query);
      const unitId = await ensureUnit(item.unit || 'pcs', query);
      await query.run(
        `INSERT INTO shopping_list_items (list_id, name, category_id, quantity, unit_id, assigned_to)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, item.name, categoryId, item.quantity || 1, unitId, item.assignedTo || null]
      );
    }
    return id;
  });

  const created = await get(`SELECT * FROM shopping_lists WHERE id = $1`, [listId]);
  const createdItems = await all(
    `SELECT sli.*, fc.name AS category, u.abbreviation AS unit
     FROM shopping_list_items sli
     JOIN food_categories fc ON fc.id = sli.category_id JOIN units u ON u.id = sli.unit_id
     WHERE sli.list_id = $1`,
    [listId]
  );
  res.status(201).json({ ...created, items: createdItems });
});

router.post('/:id/items', async (req, res) => {
  const { name, category = 'Vegetables', quantity = 1, unit = 'pcs', assignedTo = null } = req.body;
  if (!name) return res.status(400).json({ error: 'Item name is required' });

  const categoryId = await ensureCategory(category);
  const unitId = await ensureUnit(unit);
  const id = await run(
    `INSERT INTO shopping_list_items (list_id, name, category_id, quantity, unit_id, assigned_to)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [Number(req.params.id), name, categoryId, Number(quantity), unitId, assignedTo]
  );
  res.status(201).json(await get(
    `SELECT sli.*, fc.name AS category, u.abbreviation AS unit FROM shopping_list_items sli
     JOIN food_categories fc ON fc.id = sli.category_id JOIN units u ON u.id = sli.unit_id WHERE sli.id = $1`,
    [id]
  ));
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const list = await get(`SELECT * FROM shopping_lists WHERE id = $1`, [id]);
  if (!list) return res.status(404).json({ error: 'Shopping list not found' });
  if ((req.user.role === 'family_member' || req.user.role === 'member') && list.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Family members cannot modify homemaker shopping lists' });
  }

  const { title, listType } = req.body;
  await run(
    `UPDATE shopping_lists SET title = $1, list_type = $2 WHERE id = $3`,
    [title ? title.trim() : list.title, listType || list.list_type, id]
  );
  res.json(await get(`SELECT * FROM shopping_lists WHERE id = $1`, [id]));
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const list = await get(`SELECT * FROM shopping_lists WHERE id = $1`, [id]);
  if (!list) return res.status(404).json({ error: 'Shopping list not found' });
  if ((req.user.role === 'family_member' || req.user.role === 'member') && list.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Family members cannot delete homemaker shopping lists' });
  }
  await run(`DELETE FROM shopping_lists WHERE id = $1`, [id]);
  res.json({ message: 'Shopping list deleted' });
});

router.put('/items/:itemId', async (req, res) => {
  const itemId = Number(req.params.itemId);
  const item = await get(
    `SELECT sli.*, fc.name AS category, u.abbreviation AS unit
     FROM shopping_list_items sli JOIN food_categories fc ON fc.id = sli.category_id
     JOIN units u ON u.id = sli.unit_id WHERE sli.id = $1`,
    [itemId]
  );
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const list = await get(`SELECT * FROM shopping_lists WHERE id = $1`, [item.list_id]);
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

  const categoryId = await ensureCategory(nextCategory);
  const unitId = await ensureUnit(nextUnit);
  await run(
    `UPDATE shopping_list_items SET name = $1, quantity = $2, unit_id = $3, category_id = $4 WHERE id = $5`,
    [nextName, nextQty, unitId, categoryId, itemId]
  );
  res.json(await get(
    `SELECT sli.*, fc.name AS category, u.abbreviation AS unit
     FROM shopping_list_items sli JOIN food_categories fc ON fc.id = sli.category_id
     JOIN units u ON u.id = sli.unit_id WHERE sli.id = $1`,
    [itemId]
  ));
});

router.delete('/items/:itemId', async (req, res) => {
  const item = await get(`SELECT * FROM shopping_list_items WHERE id = $1`, [Number(req.params.itemId)]);
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const list = await get(`SELECT * FROM shopping_lists WHERE id = $1`, [item.list_id]);
  if (list && (req.user.role === 'family_member' || req.user.role === 'member') && list.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Family members cannot delete items from homemaker shopping lists' });
  }
  await run(`DELETE FROM shopping_list_items WHERE id = $1`, [Number(req.params.itemId)]);
  res.json({ message: 'Item deleted' });
});

router.patch('/items/:itemId/toggle', async (req, res) => {
  const item = await get(`SELECT * FROM shopping_list_items WHERE id = $1`, [Number(req.params.itemId)]);
  if (!item) return res.status(404).json({ error: 'Item not found' });

  const nextState = item.is_purchased ? 0 : 1;
  await run(
    `UPDATE shopping_list_items SET is_purchased = $1, purchased_by = $2, purchased_at = CURRENT_TIMESTAMP WHERE id = $3`,
    [nextState, nextState ? req.user.id : null, item.id]
  );
  res.json(await get(
    `SELECT sli.*, fc.name AS category, u.abbreviation AS unit
     FROM shopping_list_items sli JOIN food_categories fc ON fc.id = sli.category_id
     JOIN units u ON u.id = sli.unit_id WHERE sli.id = $1`,
    [item.id]
  ));
});

/**
 * Completes a shopping list and automatically adds purchased items
 * into the refrigerator inventory.
 */
router.post('/:id/complete', async (req, res) => {
  const listId = Number(req.params.id);
  const addedToFridge = await transaction(async query => {
    const list = await query.get(`SELECT * FROM shopping_lists WHERE id = $1 FOR UPDATE`, [listId]);
    if (!list) return null;
    const purchasedItems = await query.all(
      `SELECT sli.*, fc.name AS category, fc.default_shelf_life_days, u.abbreviation AS unit
       FROM shopping_list_items sli JOIN food_categories fc ON fc.id = sli.category_id
       JOIN units u ON u.id = sli.unit_id
       WHERE sli.list_id = $1 AND sli.is_purchased = 1`,
      [listId]
    );
    const createdItems = [];
    for (const item of purchasedItems) {
      const expDate = new Date();
      expDate.setDate(expDate.getDate() + item.default_shelf_life_days);
      const createdId = await query.run(
        `INSERT INTO fridge_items
          (family_id, user_id, name, category_id, quantity, unit_id, expiration_date, storage_location)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [req.user.familyId || null, req.user.id, item.name, item.category_id, item.quantity, item.unit_id,
          expDate.toISOString().slice(0, 10),
          item.category === 'Dry Goods' || item.category === 'Spices & Sauces' ? 'Pantry' : 'Fridge']
      );
      await query.run(
        `INSERT INTO food_logs (family_id, user_id, item_name, category_id, quantity, unit_id, action_type)
         VALUES ($1, $2, $3, $4, $5, $6, 'purchased')`,
        [req.user.familyId || null, req.user.id, item.name, item.category_id, item.quantity, item.unit_id]
      );
      createdItems.push(await query.get(
        `SELECT fi.*, fc.name AS category, u.abbreviation AS unit FROM fridge_items fi
         JOIN food_categories fc ON fc.id = fi.category_id JOIN units u ON u.id = fi.unit_id WHERE fi.id = $1`,
        [createdId]
      ));
    }
    await query.run(`UPDATE shopping_lists SET status = 'completed' WHERE id = $1`, [listId]);
    return createdItems;
  });
  if (addedToFridge === null) return res.status(404).json({ error: 'Shopping list not found' });
  res.json({ message: 'Shopping list completed and refrigerator updated', addedToFridge });
});

module.exports = router;
