const { transaction } = require('../db/database');

async function approveJoinRequest(request, approverId) {
  return transaction(async ({ run, get }) => {
    await run(
      `INSERT INTO family_members (family_id, user_id) VALUES ($1, $2) ON CONFLICT (family_id, user_id) DO NOTHING`,
      [request.family_id, request.user_id]
    );
    const user = await get(`SELECT role FROM users WHERE id = $1`, [request.user_id]);
    if (user && user.role !== 'admin') {
      await run(`UPDATE users SET role = $1 WHERE id = $2`, [request.requested_role, request.user_id]);
    }
    await run(
      `UPDATE family_join_requests
       SET status = 'approved', approved_by = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [approverId, request.id]
    );
  });
}

async function deleteFamilyGroup(familyId) {
  return transaction(async ({ run }) => {
    await run(`DELETE FROM family_groups WHERE id = $1`, [familyId]);
  });
}

module.exports = {
  approveJoinRequest,
  deleteFamilyGroup
};
