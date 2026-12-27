const { all, get, run } = require('../db/database');

function approveJoinRequest(request, approverId) {
  run(
    `INSERT OR IGNORE INTO family_members (family_id, user_id) VALUES (?, ?)`,
    [request.family_id, request.user_id]
  );
  const user = get(`SELECT role FROM users WHERE id = ?`, [request.user_id]);
  if (user && user.role !== 'admin') {
    run(`UPDATE users SET role = ? WHERE id = ?`, [request.requested_role, request.user_id]);
  }
  run(
    `UPDATE family_join_requests
     SET status = 'approved', approved_by = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [approverId, request.id]
  );
}

function deleteFamilyGroup(familyId) {
  const lists = all(`SELECT id FROM shopping_lists WHERE family_id = ?`, [familyId]);
  for (const list of lists) {
    run(`DELETE FROM shopping_list_items WHERE list_id = ?`, [list.id]);
  }
  run(`DELETE FROM shopping_lists WHERE family_id = ?`, [familyId]);
  run(`DELETE FROM fridge_items WHERE family_id = ?`, [familyId]);
  run(`DELETE FROM meal_plans WHERE family_id = ?`, [familyId]);
  run(`DELETE FROM food_logs WHERE family_id = ?`, [familyId]);
  run(`DELETE FROM notifications WHERE family_id = ?`, [familyId]);
  run(`DELETE FROM family_join_requests WHERE family_id = ?`, [familyId]);
  run(`DELETE FROM family_members WHERE family_id = ?`, [familyId]);
  run(`DELETE FROM family_groups WHERE id = ?`, [familyId]);
}

module.exports = {
  approveJoinRequest,
  deleteFamilyGroup
};
