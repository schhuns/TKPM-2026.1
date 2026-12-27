const { all, get, run } = require('../db/database');

class FoodInventoryRepository {
  findByScope({ familyId, userId, search = '', category = '' }) {
    let sql = `SELECT * FROM fridge_items WHERE status = 'available' AND (`;
    const params = [];

    if (familyId) {
      sql += `family_id = ? OR user_id = ?`;
      params.push(familyId, userId);
    } else {
      sql += `user_id = ?`;
      params.push(userId);
    }
    sql += `)`;

    if (search) {
      sql += ` AND LOWER(name) LIKE ?`;
      params.push(`%${search.toLowerCase()}%`);
    }
    if (category) {
      sql += ` AND category = ?`;
      params.push(category);
    }

    sql += ` ORDER BY expiration_date ASC`;
    return all(sql, params);
  }

  findExpiringSoon({ familyId, userId, days = 3 }) {
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + days);
    const cutoff = targetDate.toISOString().split('T')[0];

    let sql = `SELECT * FROM fridge_items WHERE status = 'available' AND expiration_date <= ? AND (`;
    const params = [cutoff];
    if (familyId) {
      sql += `family_id = ? OR user_id = ?`;
      params.push(familyId, userId);
    } else {
      sql += `user_id = ?`;
      params.push(userId);
    }
    sql += `) ORDER BY expiration_date ASC`;
    return all(sql, params);
  }

  findById(id) {
    return get(`SELECT * FROM fridge_items WHERE id = ?`, [id]);
  }

  create({ familyId, userId, name, note = '', category, quantity, unit, expirationDate, storageLocation = 'Fridge' }) {
    const id = run(
      `INSERT INTO fridge_items (family_id, user_id, name, note, category, quantity, unit, expiration_date, storage_location)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [familyId || null, userId, name, note, category, quantity, unit, expirationDate, storageLocation]
    );
    run(
      `INSERT INTO food_logs (family_id, user_id, item_name, category, quantity, unit, action_type)
       VALUES (?, ?, ?, ?, ?, ?, 'purchased')`,
      [familyId || null, userId, name, category, quantity, unit]
    );
    return this.findById(id);
  }

  adjustQuantity(id, usedQuantity, actionType = 'consumed', performedByUserId) {
    const item = this.findById(id);
    if (!item) return null;

    const remaining = Math.max(0, Number(item.quantity) - Number(usedQuantity));
    const newStatus = remaining === 0 ? actionType : 'available';

    run(
      `UPDATE fridge_items SET quantity = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [remaining, newStatus, id]
    );

    run(
      `INSERT INTO food_logs (family_id, user_id, item_name, category, quantity, unit, action_type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [item.family_id, performedByUserId ?? item.user_id, item.name, item.category, Math.min(item.quantity, usedQuantity), item.unit, actionType]
    );

    return this.findById(id);
  }

  delete(id) {
    run(`DELETE FROM fridge_items WHERE id = ?`, [id]);
  }
}

module.exports = new FoodInventoryRepository();
