const { all, get, transaction } = require('../db/database');
const { ensureCategory, ensureUnit } = require('../services/catalogService');

function inventorySelect(where) {
  return `SELECT fi.*, fc.name AS category, u.abbreviation AS unit
          FROM fridge_items fi
          JOIN food_categories fc ON fc.id = fi.category_id
          JOIN units u ON u.id = fi.unit_id
          ${where}`;
}

class FoodInventoryRepository {
  async findByScope({ familyId, userId, search = '', category = '' }) {
    let sql = inventorySelect(`WHERE fi.status = 'available' AND (`);
    const params = [];
    if (familyId) {
      params.push(familyId, userId);
      sql += `fi.family_id = $1 OR fi.user_id = $2`;
    } else {
      params.push(userId);
      sql += `fi.user_id = $1`;
    }
    sql += `)`;

    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      sql += ` AND LOWER(fi.name) LIKE $${params.length}`;
    }
    if (category) {
      params.push(category);
      sql += ` AND fc.name = $${params.length}`;
    }

    sql += ` ORDER BY fi.expiration_date ASC`;
    return all(sql, params);
  }

  async findExpiringSoon({ familyId, userId, days = 3 }) {
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + days);
    const cutoff = targetDate.toISOString().slice(0, 10);
    const params = [cutoff];
    let sql = inventorySelect(`WHERE fi.status = 'available' AND fi.expiration_date <= $1 AND (`);
    if (familyId) {
      params.push(familyId, userId);
      sql += `fi.family_id = $2 OR fi.user_id = $3`;
    } else {
      params.push(userId);
      sql += `fi.user_id = $2`;
    }
    sql += `) ORDER BY fi.expiration_date ASC`;
    return all(sql, params);
  }

  async findById(id, query = { get }) {
    return query.get(inventorySelect('WHERE fi.id = $1'), [id]);
  }

  async create({ familyId, userId, name, note = '', category, quantity, unit, expirationDate, storageLocation = 'Fridge' }) {
    const id = await transaction(async query => {
      const categoryId = await ensureCategory(category, query);
      const unitId = await ensureUnit(unit, query);
      const itemId = await query.run(
        `INSERT INTO fridge_items (family_id, user_id, name, note, category_id, quantity, unit_id, expiration_date, storage_location)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [familyId || null, userId, name, note, categoryId, quantity, unitId, expirationDate, storageLocation]
      );
      await query.run(
        `INSERT INTO food_logs (family_id, user_id, item_name, category_id, quantity, unit_id, action_type)
         VALUES ($1, $2, $3, $4, $5, $6, 'purchased')`,
        [familyId || null, userId, name, categoryId, quantity, unitId]
      );
      return itemId;
    });
    return this.findById(id);
  }

  async adjustQuantity(id, usedQuantity, actionType = 'consumed', performedByUserId) {
    const updated = await transaction(async query => {
      const item = await query.get(
        `SELECT fi.*, fc.name AS category, u.abbreviation AS unit
         FROM fridge_items fi
         JOIN food_categories fc ON fc.id = fi.category_id
         JOIN units u ON u.id = fi.unit_id
         WHERE fi.id = $1 FOR UPDATE OF fi`,
        [id]
      );
      if (!item) return null;

      const remaining = Math.max(0, Number(item.quantity) - Number(usedQuantity));
      const newStatus = remaining === 0 ? actionType : 'available';
      await query.run(
        `UPDATE fridge_items SET quantity = $1, status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
        [remaining, newStatus, id]
      );
      await query.run(
        `INSERT INTO food_logs (family_id, user_id, item_name, category_id, quantity, unit_id, action_type)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [item.family_id, performedByUserId ?? item.user_id, item.name, item.category_id,
          Math.min(Number(item.quantity), usedQuantity), item.unit_id, actionType]
      );
      return this.findById(id, query);
    });
    return updated;
  }

  async delete(id) {
    return transaction(async query => {
      await query.run(`DELETE FROM fridge_items WHERE id = $1`, [id]);
    });
  }
}

module.exports = new FoodInventoryRepository();
