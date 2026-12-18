const express = require('express');
const bcrypt = require('bcryptjs');
const { all, get, run } = require('../db/database');
const { authenticateToken, requireRole, getMetrics } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// Reports & Statistics (accessible to all authenticated users for their family)
router.get('/reports/summary', (req, res) => {
  const familyId = req.user.familyId || -1;
  const userId = req.user.id;

  const byAction = all(
    `SELECT action_type, COUNT(*) as count, SUM(quantity) as total_qty
     FROM food_logs
     WHERE (family_id = ? OR user_id = ?)
     GROUP BY action_type`,
    [familyId, userId]
  );

  const byCategory = all(
    `SELECT category, action_type, COUNT(*) as count, SUM(quantity) as total_qty
     FROM food_logs
     WHERE (family_id = ? OR user_id = ?)
     GROUP BY category, action_type`,
    [familyId, userId]
  );

  const recentLogs = all(
    `SELECT * FROM food_logs WHERE (family_id = ? OR user_id = ?) ORDER BY logged_at DESC LIMIT 20`,
    [familyId, userId]
  );

  res.json({ byAction, byCategory, recentLogs });
});

// Admin-only routes
router.get('/admin/families', requireRole('admin'), (req, res) => {
  const groups = all(
    `SELECT fg.id, fg.name, fg.invite_code, fg.created_at,
            COUNT(fm.user_id) as member_count,
            GROUP_CONCAT(u.name, ', ') as members
     FROM family_groups fg
     LEFT JOIN family_members fm ON fg.id = fm.family_id
     LEFT JOIN users u ON fm.user_id = u.id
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
  run(`DELETE FROM family_groups WHERE id = ?`, [Number(req.params.id)]);
  res.json({ message: 'Family group deleted' });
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
