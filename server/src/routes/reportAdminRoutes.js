const express = require('express');
const bcrypt = require('bcryptjs');
const { all, get, run } = require('../db/database');
const { authenticateToken, requireRole, getMetrics } = require('../middleware/auth');
const { approveJoinRequest, deleteFamilyGroup } = require('../utils/familyMembership');

const router = express.Router();
router.use(authenticateToken);

function isValidReportDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value;
}

// Reports & Statistics (accessible to all authenticated users for their family)
router.get('/reports/summary', (req, res) => {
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
    daily: `AND date(fl.logged_at, 'localtime') = date('now', 'localtime')`,
    weekly: `AND date(fl.logged_at, 'localtime') >= date('now', 'localtime', '-6 days', 'weekday 1')
      AND date(fl.logged_at, 'localtime') < date('now', 'localtime', '-6 days', 'weekday 1', '+7 days')`,
    monthly: `AND date(fl.logged_at, 'localtime') >= date('now', 'localtime', 'start of month')
      AND date(fl.logged_at, 'localtime') < date('now', 'localtime', 'start of month', '+1 month')`,
    yearly: `AND date(fl.logged_at, 'localtime') >= date('now', 'localtime', 'start of year')
      AND date(fl.logged_at, 'localtime') < date('now', 'localtime', 'start of year', '+1 year')`
  };
  const dateFilter = from
    ? `AND date(fl.logged_at, 'localtime') BETWEEN date(?) AND date(?)`
    : periodDateFilter[period] || '';
  const queryParams = from ? [familyId, userId, from, to] : [familyId, userId];
  if (from) period = 'custom';

  const byAction = all(
    `SELECT fl.action_type, COUNT(*) as count, SUM(fl.quantity) as total_qty
     FROM food_logs fl
     WHERE (fl.family_id = ? OR fl.user_id = ?) ${dateFilter}
     GROUP BY fl.action_type`,
    queryParams
  );

  const byCategory = all(
    `SELECT fl.category, fl.action_type, COUNT(*) as count, SUM(fl.quantity) as total_qty
     FROM food_logs fl
     WHERE (fl.family_id = ? OR fl.user_id = ?) ${dateFilter}
     GROUP BY fl.category, fl.action_type`,
    queryParams
  );

  const activityLogs = all(
    `SELECT fl.*, u.name as performed_by
     FROM food_logs fl
     LEFT JOIN users u ON u.id = fl.user_id
     WHERE (fl.family_id = ? OR fl.user_id = ?) ${dateFilter}
     ORDER BY fl.logged_at DESC`,
    queryParams
  );

  res.json({ period, from, to, byAction, byCategory, activityLogs });
});

// Admin-only routes
router.get('/admin/families', requireRole('admin'), (req, res) => {
  const groups = all(
    `SELECT fg.id, fg.name, fg.invite_code, fg.created_at,
            COUNT(u.id) as member_count,
            GROUP_CONCAT(u.name, ', ') as members
     FROM family_groups fg
     LEFT JOIN family_members fm ON fg.id = fm.family_id
     LEFT JOIN users u ON fm.user_id = u.id AND u.role != 'admin'
     GROUP BY fg.id
     ORDER BY fg.id ASC`
  );
  res.json(groups);
});

router.post('/admin/families', requireRole('admin'), (req, res) => {
  const { name, inviteCode } = req.body;
  if (!name) return res.status(400).json({ error: 'Group name is required' });
  const code = (inviteCode && inviteCode.trim()) || `FAM-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const existing = get(`SELECT id FROM family_groups WHERE invite_code = ?`, [code]);
  if (existing) return res.status(409).json({ error: 'Invite code already exists' });

  const id = run(`INSERT INTO family_groups (name, invite_code, created_by) VALUES (?, ?, ?)`, [name.trim(), code, req.user.id]);
  res.status(201).json(get(`SELECT * FROM family_groups WHERE id = ?`, [id]));
});

router.put('/admin/families/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { name, inviteCode } = req.body;
  const group = get(`SELECT * FROM family_groups WHERE id = ?`, [id]);
  if (!group) return res.status(404).json({ error: 'Family group not found' });

  const nextName = name ? name.trim() : group.name;
  const nextCode = inviteCode ? inviteCode.trim() : group.invite_code;
  run(`UPDATE family_groups SET name = ?, invite_code = ? WHERE id = ?`, [nextName, nextCode, id]);
  res.json(get(`SELECT * FROM family_groups WHERE id = ?`, [id]));
});

router.delete('/admin/families/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const family = get(`SELECT id FROM family_groups WHERE id = ?`, [id]);
  if (!family) return res.status(404).json({ error: 'Family group not found' });
  deleteFamilyGroup(id);
  res.json({ message: 'Family group deleted' });
});

router.get('/admin/families/:id/members', requireRole('admin'), (req, res) => {
  const familyId = Number(req.params.id);
  const family = get(`SELECT id, name FROM family_groups WHERE id = ?`, [familyId]);
  if (!family) return res.status(404).json({ error: 'Family group not found' });
  const members = all(
    `SELECT u.id, u.name, u.email, u.role, fm.joined_at
     FROM family_members fm JOIN users u ON u.id = fm.user_id
     WHERE fm.family_id = ? AND u.role != 'admin'
     ORDER BY fm.joined_at ASC, u.name COLLATE NOCASE ASC`,
    [familyId]
  );
  res.json({ family, members });
});

router.post('/admin/families/:id/members', requireRole('admin'), (req, res) => {
  const familyId = Number(req.params.id);
  const family = get(`SELECT id FROM family_groups WHERE id = ?`, [familyId]);
  if (!family) return res.status(404).json({ error: 'Family group not found' });

  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  const role = req.body.role;
  if (!email || !['homemaker', 'family_member'].includes(role)) {
    return res.status(400).json({ error: 'Email and a valid family role are required' });
  }
  const user = get(`SELECT id, role FROM users WHERE LOWER(email) = LOWER(?)`, [email]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.role === 'admin') {
    return res.status(409).json({ error: 'Administrators oversee all families and are not family members' });
  }
  const membership = get(`SELECT family_id FROM family_members WHERE user_id = ?`, [user.id]);
  if (membership) {
    return res.status(409).json({
      error: membership.family_id === familyId
        ? 'User is already a member of this family'
        : 'User must leave their current family before joining another'
    });
  }

  run(`INSERT INTO family_members (family_id, user_id) VALUES (?, ?)`, [familyId, user.id]);
  if (user.role !== 'admin') run(`UPDATE users SET role = ? WHERE id = ?`, [role, user.id]);
  run(
    `UPDATE family_join_requests
     SET requested_role = ?, status = 'approved', approved_by = ?, updated_at = CURRENT_TIMESTAMP
     WHERE family_id = ? AND user_id = ? AND status IN ('invited', 'pending')`,
    [role, req.user.id, familyId, user.id]
  );
  res.status(201).json({ message: 'Family member added' });
});

router.delete('/admin/families/:familyId/members/:userId', requireRole('admin'), (req, res) => {
  const familyId = Number(req.params.familyId);
  const userId = Number(req.params.userId);
  const membership = get(
    `SELECT id FROM family_members WHERE family_id = ? AND user_id = ?`,
    [familyId, userId]
  );
  if (!membership) return res.status(404).json({ error: 'Family member not found' });
  run(`DELETE FROM family_members WHERE id = ?`, [membership.id]);
  res.json({ message: 'Family member removed' });
});

router.get('/admin/family-join-requests', requireRole('admin'), (req, res) => {
  res.json(all(
    `SELECT r.id, r.family_id, r.user_id, r.requested_role, r.status, r.created_at,
            u.name, u.email, fg.name AS family_name
     FROM family_join_requests r
     JOIN users u ON u.id = r.user_id
     JOIN family_groups fg ON fg.id = r.family_id
     WHERE r.status IN ('invited', 'pending') AND u.role != 'admin'
     ORDER BY r.created_at ASC`
  ));
});

router.post('/admin/family-join-requests/:id/approve', requireRole('admin'), (req, res) => {
  const request = get(
    `SELECT * FROM family_join_requests WHERE id = ? AND status IN ('invited', 'pending')`,
    [Number(req.params.id)]
  );
  if (!request) return res.status(404).json({ error: 'Open family request not found' });
  const requestedUser = get(`SELECT role FROM users WHERE id = ?`, [request.user_id]);
  if (!requestedUser || requestedUser.role === 'admin') {
    return res.status(409).json({ error: 'Administrators do not join family groups' });
  }
  if (!request.requested_role) {
    const role = req.body.role;
    if (!['homemaker', 'family_member'].includes(role)) {
      return res.status(400).json({ error: 'Choose a role before approving this invitation' });
    }
    request.requested_role = role;
    run(`UPDATE family_join_requests SET requested_role = ? WHERE id = ?`, [role, request.id]);
  }
  const membership = get(`SELECT family_id FROM family_members WHERE user_id = ?`, [request.user_id]);
  if (membership && membership.family_id !== request.family_id) {
    return res.status(409).json({ error: 'User must leave their current family before joining another' });
  }
  approveJoinRequest(request, req.user.id);
  res.json({ message: 'Family request approved' });
});

router.post('/admin/family-join-requests/:id/reject', requireRole('admin'), (req, res) => {
  const request = get(
    `SELECT id FROM family_join_requests WHERE id = ? AND status IN ('invited', 'pending')`,
    [Number(req.params.id)]
  );
  if (!request) return res.status(404).json({ error: 'Open family request not found' });
  run(
    `UPDATE family_join_requests SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [request.id]
  );
  res.json({ message: 'Family request rejected' });
});

router.get('/admin/users', requireRole('admin'), (req, res) => {
  const users = all(`SELECT id, name, email, role, preferences, is_locked, created_at FROM users ORDER BY id ASC`).map(u => ({
    ...u,
    preferences: JSON.parse(u.preferences || '{}')
  }));
  res.json(users);
});

router.post('/admin/users', requireRole('admin'), (req, res) => {
  const { name, email, password = 'password123', role = 'homemaker', preferences = {} } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'Name and email are required' });
  const existing = get(`SELECT id FROM users WHERE email = ?`, [email]);
  if (existing) return res.status(409).json({ error: 'Email already exists' });

  const hash = bcrypt.hashSync(password, 8);
  const id = run(
    `INSERT INTO users (name, email, password_hash, role, preferences) VALUES (?, ?, ?, ?, ?)`,
    [name, email, hash, role, JSON.stringify(preferences)]
  );
  res.status(201).json(get(`SELECT id, name, email, role, preferences, created_at FROM users WHERE id = ?`, [id]));
});

router.put('/admin/users/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { name, email, role, preferences } = req.body;
  const user = get(`SELECT * FROM users WHERE id = ?`, [id]);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const nextName = name ? name.trim() : user.name;
  const nextEmail = email ? email.trim() : user.email;
  const nextRole = ['homemaker', 'family_member', 'admin'].includes(role) ? role : user.role;
  const nextPrefs = preferences !== undefined ? JSON.stringify(preferences) : user.preferences;

  run(`UPDATE users SET name = ?, email = ?, role = ?, preferences = ? WHERE id = ?`, [nextName, nextEmail, nextRole, nextPrefs, id]);
  if (nextRole === 'admin') {
    run(`DELETE FROM family_members WHERE user_id = ?`, [id]);
    run(
      `UPDATE family_join_requests
       SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND status IN ('invited', 'pending')`,
      [id]
    );
  }
  res.json(get(`SELECT id, name, email, role, preferences, created_at FROM users WHERE id = ?`, [id]));
});

router.patch('/admin/users/:id/lock', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Cannot lock your own admin account' });
  const user = get(`SELECT id, is_locked FROM users WHERE id = ?`, [id]);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const nextLocked = user.is_locked ? 0 : 1;
  run(`UPDATE users SET is_locked = ? WHERE id = ?`, [nextLocked, id]);
  res.json({ id, is_locked: nextLocked, message: nextLocked ? 'User account locked' : 'User account unlocked' });
});

router.delete('/admin/users/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Cannot delete your own admin account' });
  run(`DELETE FROM family_members WHERE user_id = ?`, [id]);
  run(
    `UPDATE family_join_requests
     SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ? AND status IN ('invited', 'pending')`,
    [id]
  );
  run(`DELETE FROM users WHERE id = ?`, [id]);
  res.json({ message: 'User deleted' });
});

router.post('/admin/catalogs/categories', requireRole('admin'), (req, res) => {
  const { name, storageAdvice, defaultShelfLifeDays = 7 } = req.body;
  if (!name || !storageAdvice) return res.status(400).json({ error: 'name and storageAdvice required' });
  const id = run(
    `INSERT INTO food_categories (name, storage_advice, default_shelf_life_days) VALUES (?, ?, ?)`,
    [name, storageAdvice, Number(defaultShelfLifeDays)]
  );
  res.status(201).json(get(`SELECT * FROM food_categories WHERE id = ?`, [id]));
});

router.post('/admin/catalogs/units', requireRole('admin'), (req, res) => {
  const { name, abbreviation } = req.body;
  if (!name || !abbreviation) return res.status(400).json({ error: 'name and abbreviation required' });
  const id = run(`INSERT INTO units (name, abbreviation) VALUES (?, ?)`, [name, abbreviation]);
  res.status(201).json(get(`SELECT * FROM units WHERE id = ?`, [id]));
});

router.get('/admin/moderation', requireRole('admin'), (req, res) => {
  const suspiciousItems = all(
    `SELECT fi.*, u.name as owner_name FROM fridge_items fi
     JOIN users u ON fi.user_id = u.id
     WHERE fi.quantity <= 0 OR LENGTH(fi.name) < 2 OR fi.flagged_invalid = 1
     ORDER BY fi.created_at DESC`
  );
  res.json({ suspiciousItems });
});

router.get('/admin/metrics', requireRole('admin'), (req, res) => {
  res.json(getMetrics());
});

module.exports = router;
