const bcrypt = require('bcryptjs');
const { all, get, run, transaction } = require('../db/database');
const { authenticateToken, requireRole, getMetrics } = require('../middleware/auth');
const { approveJoinRequest, deleteFamilyGroup } = require('../utils/familyMembership');
const { createRouter } = require('../utils/asyncRouter');

const router = createRouter();
router.use(authenticateToken);

function isValidReportDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value;
}

// Reports & Statistics (accessible to all authenticated users for their family)
router.get('/reports/summary', async (req, res) => {
  const familyId = req.user.familyId || -1;
  const userId = req.user.id;
  const hasDateRange = req.query.from !== undefined || req.query.to !== undefined;
  let from = null;
  let to = null;

  if (hasDateRange) {
    if (
      typeof req.query.from !== 'string'
      || typeof req.query.to !== 'string'
      || !isValidReportDate(req.query.from)
      || !isValidReportDate(req.query.to)
    ) {
      return res.status(400).json({ error: 'Provide valid start and end dates in YYYY-MM-DD format.' });
    }
    if (req.query.from > req.query.to) {
      return res.status(400).json({ error: 'The start date must be on or before the end date.' });
    }
    from = req.query.from;
    to = req.query.to;
  }

  const requestedPeriod = req.query.period;
  let period = ['daily', 'weekly', 'monthly', 'yearly'].includes(requestedPeriod)
    ? requestedPeriod
    : 'all_time';
  const periodDateFilter = {
    daily: `AND fl.logged_at::date = CURRENT_DATE`,
    weekly: `AND fl.logged_at::date >= date_trunc('week', CURRENT_DATE)::date
      AND fl.logged_at::date < (date_trunc('week', CURRENT_DATE) + INTERVAL '1 week')::date`,
    monthly: `AND fl.logged_at::date >= date_trunc('month', CURRENT_DATE)::date
      AND fl.logged_at::date < (date_trunc('month', CURRENT_DATE) + INTERVAL '1 month')::date`,
    yearly: `AND fl.logged_at::date >= date_trunc('year', CURRENT_DATE)::date
      AND fl.logged_at::date < (date_trunc('year', CURRENT_DATE) + INTERVAL '1 year')::date`
  };
  const dateFilter = from
    ? `AND fl.logged_at::date BETWEEN $3::date AND $4::date`
    : periodDateFilter[period] || '';
  const queryParams = from ? [familyId, userId, from, to] : [familyId, userId];
  if (from) period = 'custom';

  const byAction = await all(
    `SELECT fl.action_type, COUNT(*)::INTEGER as count, SUM(fl.quantity)::DOUBLE PRECISION as total_qty
     FROM food_logs fl
     WHERE (fl.family_id = $1 OR fl.user_id = $2) ${dateFilter}
     GROUP BY fl.action_type`,
    queryParams
  );

  const byCategory = await all(
    `SELECT fc.name AS category, fl.action_type, COUNT(*)::INTEGER as count,
            SUM(fl.quantity)::DOUBLE PRECISION as total_qty
     FROM food_logs fl
     JOIN food_categories fc ON fc.id = fl.category_id
     WHERE (fl.family_id = $1 OR fl.user_id = $2) ${dateFilter}
     GROUP BY fc.name, fl.action_type`,
    queryParams
  );

  const activityLogs = await all(
    `SELECT fl.id, fl.family_id, fl.user_id, fl.item_name, fc.name AS category,
            fl.quantity::DOUBLE PRECISION AS quantity, units.abbreviation AS unit,
            fl.action_type, fl.logged_at, u.name as performed_by
     FROM food_logs fl
     JOIN food_categories fc ON fc.id = fl.category_id
     JOIN units ON units.id = fl.unit_id
     LEFT JOIN users u ON u.id = fl.user_id
     WHERE (fl.family_id = $1 OR fl.user_id = $2) ${dateFilter}
     ORDER BY fl.logged_at DESC`,
    queryParams
  );

  res.json({ period, from, to, byAction, byCategory, activityLogs });
});

// Admin-only routes
router.get('/admin/families', requireRole('admin'), async (req, res) => {
  const groups = await all(
    `SELECT fg.id, fg.name, fg.invite_code, fg.created_at,
            COUNT(u.id)::INTEGER as member_count,
            string_agg(u.name, ', ' ORDER BY u.name) as members
     FROM family_groups fg
     LEFT JOIN family_members fm ON fg.id = fm.family_id
     LEFT JOIN users u ON fm.user_id = u.id AND u.role != 'admin'
     GROUP BY fg.id
     ORDER BY fg.id ASC`
  );
  res.json(groups);
});

router.post('/admin/families', requireRole('admin'), async (req, res) => {
  const { name, inviteCode } = req.body;
  if (!name) return res.status(400).json({ error: 'Group name is required' });
  const code = (inviteCode && inviteCode.trim()) || `FAM-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const existing = await get(`SELECT id FROM family_groups WHERE invite_code = $1`, [code]);
  if (existing) return res.status(409).json({ error: 'Invite code already exists' });

  const id = await run(`INSERT INTO family_groups (name, invite_code, created_by) VALUES ($1, $2, $3)`, [name.trim(), code, req.user.id]);
  res.status(201).json(await get(`SELECT * FROM family_groups WHERE id = $1`, [id]));
});

router.put('/admin/families/:id', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const { name, inviteCode } = req.body;
  const group = await get(`SELECT * FROM family_groups WHERE id = $1`, [id]);
  if (!group) return res.status(404).json({ error: 'Family group not found' });

  const nextName = name ? name.trim() : group.name;
  const nextCode = inviteCode ? inviteCode.trim() : group.invite_code;
  await run(`UPDATE family_groups SET name = $1, invite_code = $2 WHERE id = $3`, [nextName, nextCode, id]);
  res.json(await get(`SELECT * FROM family_groups WHERE id = $1`, [id]));
});

router.delete('/admin/families/:id', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const family = await get(`SELECT id FROM family_groups WHERE id = $1`, [id]);
  if (!family) return res.status(404).json({ error: 'Family group not found' });
  await deleteFamilyGroup(id);
  res.json({ message: 'Family group deleted' });
});

router.get('/admin/families/:id/members', requireRole('admin'), async (req, res) => {
  const familyId = Number(req.params.id);
  const family = await get(`SELECT id, name FROM family_groups WHERE id = $1`, [familyId]);
  if (!family) return res.status(404).json({ error: 'Family group not found' });
  const members = await all(
    `SELECT u.id, u.name, u.email, u.role, fm.joined_at
     FROM family_members fm JOIN users u ON u.id = fm.user_id
     WHERE fm.family_id = $1 AND u.role != 'admin'
     ORDER BY fm.joined_at ASC, LOWER(u.name) ASC`,
    [familyId]
  );
  res.json({ family, members });
});

router.post('/admin/families/:id/members', requireRole('admin'), async (req, res) => {
  const familyId = Number(req.params.id);
  const family = await get(`SELECT id FROM family_groups WHERE id = $1`, [familyId]);
  if (!family) return res.status(404).json({ error: 'Family group not found' });

  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  const role = req.body.role;
  if (!email || !['homemaker', 'family_member'].includes(role)) {
    return res.status(400).json({ error: 'Email and a valid family role are required' });
  }
  const user = await get(`SELECT id, role FROM users WHERE LOWER(email) = LOWER($1)`, [email]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.role === 'admin') {
    return res.status(409).json({ error: 'Administrators oversee all families and are not family members' });
  }
  const membership = await get(`SELECT family_id FROM family_members WHERE user_id = $1`, [user.id]);
  if (membership) {
    return res.status(409).json({
      error: membership.family_id === familyId
        ? 'User is already a member of this family'
        : 'User must leave their current family before joining another'
    });
  }

  await transaction(async query => {
    await query.run(`INSERT INTO family_members (family_id, user_id) VALUES ($1, $2)`, [familyId, user.id]);
    if (user.role !== 'admin') await query.run(`UPDATE users SET role = $1 WHERE id = $2`, [role, user.id]);
    await query.run(
      `UPDATE family_join_requests
       SET requested_role = $1, status = 'approved', approved_by = $2, updated_at = CURRENT_TIMESTAMP
       WHERE family_id = $3 AND user_id = $4 AND status IN ('invited', 'pending')`,
      [role, req.user.id, familyId, user.id]
    );
  });
  res.status(201).json({ message: 'Family member added' });
});

router.delete('/admin/families/:familyId/members/:userId', requireRole('admin'), async (req, res) => {
  const familyId = Number(req.params.familyId);
  const userId = Number(req.params.userId);
  const membership = await get(
    `SELECT id FROM family_members WHERE family_id = $1 AND user_id = $2`,
    [familyId, userId]
  );
  if (!membership) return res.status(404).json({ error: 'Family member not found' });
  await transaction(async ({ run: execute }) => {
    await execute(`DELETE FROM family_members WHERE id = $1`, [membership.id]);
  });
  res.json({ message: 'Family member removed' });
});

router.get('/admin/family-join-requests', requireRole('admin'), async (req, res) => {
  res.json(await all(
    `SELECT r.id, r.family_id, r.user_id, r.requested_role, r.status, r.created_at,
            u.name, u.email, fg.name AS family_name
     FROM family_join_requests r
     JOIN users u ON u.id = r.user_id
     JOIN family_groups fg ON fg.id = r.family_id
     WHERE r.status IN ('invited', 'pending') AND u.role != 'admin'
     ORDER BY r.created_at ASC`
  ));
});

router.post('/admin/family-join-requests/:id/approve', requireRole('admin'), async (req, res) => {
  const request = await get(
    `SELECT * FROM family_join_requests WHERE id = $1 AND status IN ('invited', 'pending')`,
    [Number(req.params.id)]
  );
  if (!request) return res.status(404).json({ error: 'Open family request not found' });
  const requestedUser = await get(`SELECT role FROM users WHERE id = $1`, [request.user_id]);
  if (!requestedUser || requestedUser.role === 'admin') {
    return res.status(409).json({ error: 'Administrators do not join family groups' });
  }
  if (!request.requested_role) {
    const role = req.body.role;
    if (!['homemaker', 'family_member'].includes(role)) {
      return res.status(400).json({ error: 'Choose a role before approving this invitation' });
    }
    request.requested_role = role;
    await run(`UPDATE family_join_requests SET requested_role = $1 WHERE id = $2`, [role, request.id]);
  }
  const membership = await get(`SELECT family_id FROM family_members WHERE user_id = $1`, [request.user_id]);
  if (membership && membership.family_id !== request.family_id) {
    return res.status(409).json({ error: 'User must leave their current family before joining another' });
  }
  await approveJoinRequest(request, req.user.id);
  res.json({ message: 'Family request approved' });
});

router.post('/admin/family-join-requests/:id/reject', requireRole('admin'), async (req, res) => {
  const request = await get(
    `SELECT id FROM family_join_requests WHERE id = $1 AND status IN ('invited', 'pending')`,
    [Number(req.params.id)]
  );
  if (!request) return res.status(404).json({ error: 'Open family request not found' });
  await run(
    `UPDATE family_join_requests SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [request.id]
  );
  res.json({ message: 'Family request rejected' });
});

router.get('/admin/users', requireRole('admin'), async (req, res) => {
  const users = (await all(`SELECT id, name, email, role, preferences, is_locked, created_at FROM users ORDER BY id ASC`)).map(u => ({
    ...u,
    preferences: JSON.parse(u.preferences || '{}')
  }));
  res.json(users);
});

router.post('/admin/users', requireRole('admin'), async (req, res) => {
  const { name, email, password = 'password123', role = 'homemaker', preferences = {} } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'Name and email are required' });
  const existing = await get(`SELECT id FROM users WHERE email = $1`, [email]);
  if (existing) return res.status(409).json({ error: 'Email already exists' });

  const hash = bcrypt.hashSync(password, 8);
  const id = await run(
    `INSERT INTO users (name, email, password_hash, role, preferences) VALUES ($1, $2, $3, $4, $5)`,
    [name, email, hash, role, JSON.stringify(preferences)]
  );
  res.status(201).json(await get(`SELECT id, name, email, role, preferences, created_at FROM users WHERE id = $1`, [id]));
});

router.put('/admin/users/:id', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const { name, email, role, preferences } = req.body;
  const user = await get(`SELECT * FROM users WHERE id = $1`, [id]);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const nextName = name ? name.trim() : user.name;
  const nextEmail = email ? email.trim() : user.email;
  const nextRole = ['homemaker', 'family_member', 'admin'].includes(role) ? role : user.role;
  const nextPrefs = preferences !== undefined ? JSON.stringify(preferences) : user.preferences;

  await transaction(async query => {
    await query.run(`UPDATE users SET name = $1, email = $2, role = $3, preferences = $4 WHERE id = $5`, [nextName, nextEmail, nextRole, nextPrefs, id]);
    if (nextRole === 'admin') {
      await query.run(`DELETE FROM family_members WHERE user_id = $1`, [id]);
      await query.run(
      `UPDATE family_join_requests
       SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
       WHERE user_id = $1 AND status IN ('invited', 'pending')`,
      [id]);
    }
  });
  res.json(await get(`SELECT id, name, email, role, preferences, created_at FROM users WHERE id = $1`, [id]));
});

router.patch('/admin/users/:id/lock', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Cannot lock your own admin account' });
  const user = await get(`SELECT id, is_locked FROM users WHERE id = $1`, [id]);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const nextLocked = user.is_locked ? 0 : 1;
  await run(`UPDATE users SET is_locked = $1 WHERE id = $2`, [nextLocked, id]);
  res.json({ id, is_locked: nextLocked, message: nextLocked ? 'User account locked' : 'User account unlocked' });
});

router.delete('/admin/users/:id', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Cannot delete your own admin account' });
  await run(`DELETE FROM users WHERE id = $1`, [id]);
  res.json({ message: 'User deleted' });
});

router.post('/admin/catalogs/categories', requireRole('admin'), async (req, res) => {
  const { name, storageAdvice, defaultShelfLifeDays = 7 } = req.body;
  if (!name || !storageAdvice) return res.status(400).json({ error: 'name and storageAdvice required' });
  const id = await run(
    `INSERT INTO food_categories (name, storage_advice, default_shelf_life_days) VALUES ($1, $2, $3)`,
    [name, storageAdvice, Number(defaultShelfLifeDays)]
  );
  res.status(201).json(await get(`SELECT * FROM food_categories WHERE id = $1`, [id]));
});

router.post('/admin/catalogs/units', requireRole('admin'), async (req, res) => {
  const { name, abbreviation } = req.body;
  if (!name || !abbreviation) return res.status(400).json({ error: 'name and abbreviation required' });
  const id = await run(`INSERT INTO units (name, abbreviation) VALUES ($1, $2)`, [name, abbreviation]);
  res.status(201).json(await get(`SELECT * FROM units WHERE id = $1`, [id]));
});

router.get('/admin/moderation', requireRole('admin'), async (req, res) => {
  const suspiciousItems = await all(
    `SELECT fi.*, fc.name AS category, units.abbreviation AS unit, u.name as owner_name FROM fridge_items fi
     JOIN food_categories fc ON fc.id = fi.category_id JOIN units ON units.id = fi.unit_id
     JOIN users u ON fi.user_id = u.id
     WHERE fi.quantity <= 0 OR LENGTH(fi.name) < 2 OR fi.flagged_invalid = 1
     ORDER BY fi.created_at DESC`
  );
  res.json({ suspiciousItems });
});

router.get('/admin/metrics', requireRole('admin'), async (req, res) => {
  res.json(getMetrics());
});

module.exports = router;
