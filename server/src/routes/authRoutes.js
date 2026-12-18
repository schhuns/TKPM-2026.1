const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { get, all, run } = require('../db/database');
const { JWT_SECRET, authenticateToken } = require('../middleware/auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const { email, password } = req.body;
  const user = get(`SELECT * FROM users WHERE email = ?`, [email]);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (user.is_locked) {
    return res.status(403).json({ error: 'Your account has been locked by an administrator.' });
  }

  const membership = get(`SELECT family_id FROM family_members WHERE user_id = ?`, [user.id]);
  const familyId = membership ? membership.family_id : null;

  const token = jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role, familyId },
    JWT_SECRET,
    { expiresIn: '24h' }
  );

  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      familyId,
      preferences: JSON.parse(user.preferences || '{}')
    }
  });
});

router.post('/register', (req, res) => {
  const { name, email, password, role = 'homemaker' } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }
  const existing = get(`SELECT id FROM users WHERE email = ?`, [email]);
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }
  const allowedRole = ['homemaker', 'family_member'].includes(role) ? role : 'homemaker';
  const hash = bcrypt.hashSync(password, 8);
  const id = run(
    `INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)`,
    [name, email, hash, allowedRole]
  );
  res.status(201).json({ id, name, email, role: allowedRole });
});

router.get('/me', authenticateToken, (req, res) => {
  const user = get(`SELECT id, name, email, role, preferences, created_at FROM users WHERE id = ?`, [req.user.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const membership = get(
    `SELECT fg.id, fg.name, fg.invite_code FROM family_groups fg
     JOIN family_members fm ON fg.id = fm.family_id
     WHERE fm.user_id = ?`,
    [user.id]
  );
  const members = membership
    ? all(`SELECT u.id, u.name, u.email, u.role FROM users u JOIN family_members fm ON u.id = fm.user_id WHERE fm.family_id = ?`, [membership.id])
    : [];

  res.json({
    ...user,
    preferences: JSON.parse(user.preferences || '{}'),
    family: membership || null,
    familyMembers: members
  });
});

router.post('/family/create', authenticateToken, (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Family name is required' });
  const inviteCode = `FAM-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const familyId = run(`INSERT INTO family_groups (name, invite_code, created_by) VALUES (?, ?, ?)`, [name, inviteCode, req.user.id]);
  run(`INSERT OR IGNORE INTO family_members (family_id, user_id) VALUES (?, ?)`, [familyId, req.user.id]);
  res.status(201).json({ id: familyId, name, inviteCode });
});

router.post('/family/join', authenticateToken, (req, res) => {
  const { inviteCode } = req.body;
  const group = get(`SELECT * FROM family_groups WHERE invite_code = ?`, [inviteCode]);
  if (!group) return res.status(404).json({ error: 'Invalid invite code' });
  run(`INSERT OR IGNORE INTO family_members (family_id, user_id) VALUES (?, ?)`, [group.id, req.user.id]);
  res.json({ message: `Joined ${group.name}`, family: group });
});

router.put('/preferences', authenticateToken, (req, res) => {
  const { diet = 'balanced', maxCalories = null, allergies = [] } = req.body;
  const prefs = {
    diet,
    maxCalories: maxCalories ? Number(maxCalories) : null,
    allergies: Array.isArray(allergies) ? allergies : String(allergies).split(',').map(s => s.trim()).filter(Boolean)
  };
  run(`UPDATE users SET preferences = ? WHERE id = ?`, [JSON.stringify(prefs), req.user.id]);
  res.json({ message: 'Preferences updated', preferences: prefs });
});

module.exports = router;
