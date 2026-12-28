const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { get, all, run, transaction } = require('../db/database');
const { JWT_SECRET, authenticateToken } = require('../middleware/auth');
const { createRouter } = require('../utils/asyncRouter');

const router = createRouter();

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const user = await get(`SELECT * FROM users WHERE email = $1`, [email]);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (user.is_locked) {
    return res.status(403).json({ error: 'Your account has been locked by an administrator.' });
  }

  const membership = user.role === 'admin'
    ? null
    : await get(`SELECT family_id FROM family_members WHERE user_id = $1`, [user.id]);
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
      avatar_url: user.avatar_url || '',
      preferences: JSON.parse(user.preferences || '{}')
    }
  });
});

router.post('/register', async (req, res) => {
  const { name, email, password, role = 'homemaker' } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }
  const existing = await get(`SELECT id FROM users WHERE email = $1`, [email]);
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }
  const allowedRole = ['homemaker', 'family_member'].includes(role) ? role : 'homemaker';
  const hash = bcrypt.hashSync(password, 8);
  const id = await run(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)`,
    [name, email, hash, allowedRole]
  );
  res.status(201).json({ id, name, email, role: allowedRole });
});

router.get('/me', authenticateToken, async (req, res) => {
  const user = await get(`SELECT id, name, email, role, preferences, avatar_url, created_at FROM users WHERE id = $1`, [req.user.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const membership = await get(
    `SELECT fg.id, fg.name, fg.invite_code FROM family_groups fg
     JOIN family_members fm ON fg.id = fm.family_id
     JOIN users member_account ON member_account.id = fm.user_id
     WHERE fm.user_id = $1 AND member_account.role != 'admin'
     ORDER BY fm.joined_at ASC
     LIMIT 1`,
    [user.id]
  );
  const members = membership
    ? await all(`SELECT u.id, u.name, u.email, u.role, fm.joined_at
           FROM users u JOIN family_members fm ON u.id = fm.user_id
           WHERE fm.family_id = $1 AND u.role != 'admin'
           ORDER BY fm.joined_at ASC, LOWER(u.name) ASC`, [membership.id])
    : [];
  const familyInvitations = user.role === 'admin' ? [] : await all(
    `SELECT r.id, r.family_id, r.created_at, fg.name AS family_name
     FROM family_join_requests r
     JOIN family_groups fg ON fg.id = r.family_id
     WHERE r.user_id = $1 AND r.status = 'invited'
     ORDER BY r.created_at ASC`,
    [user.id]
  );
  const familyJoinRequests = user.role === 'admin' ? [] : await all(
    `SELECT r.id, r.family_id, r.requested_role, r.status, r.created_at, fg.name AS family_name
     FROM family_join_requests r
     JOIN family_groups fg ON fg.id = r.family_id
     WHERE r.user_id = $1 AND r.status = 'pending'
     ORDER BY r.created_at ASC`,
    [user.id]
  );
  const familyApprovals = membership && user.role === 'homemaker'
    ? await all(
      `SELECT r.id, r.user_id, r.requested_role, r.created_at, u.name, u.email
       FROM family_join_requests r
       JOIN users u ON u.id = r.user_id
       WHERE r.family_id = $1 AND r.status = 'pending'
       ORDER BY r.created_at ASC`,
      [membership.id]
    )
    : [];

  res.json({
    ...user,
    preferences: JSON.parse(user.preferences || '{}'),
    family: membership || null,
    familyMembers: members,
    familyInvitations,
    familyJoinRequests,
    familyApprovals
  });
});

router.post('/family/create', authenticateToken, async (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'Administrators manage family groups from the Admin Panel' });
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Family name is required' });
  const membership = await get(`SELECT family_id FROM family_members WHERE user_id = $1`, [req.user.id]);
  if (membership) return res.status(409).json({ error: 'Leave your current family before creating another' });
  const inviteCode = `FAM-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const familyId = await transaction(async query => {
    const id = await query.run(
      `INSERT INTO family_groups (name, invite_code, created_by) VALUES ($1, $2, $3)`,
      [name, inviteCode, req.user.id]
    );
    await query.run(
      `INSERT INTO family_members (family_id, user_id) VALUES ($1, $2) ON CONFLICT (family_id, user_id) DO NOTHING`,
      [id, req.user.id]
    );
    return id;
  });
  res.status(201).json({ id: familyId, name, inviteCode });
});

router.put('/preferences', authenticateToken, async (req, res) => {
  const { diet = 'balanced', maxCalories = null, allergies = [] } = req.body;
  const prefs = {
    diet,
    maxCalories: maxCalories ? Number(maxCalories) : null,
    allergies: Array.isArray(allergies) ? allergies : String(allergies).split(',').map(s => s.trim()).filter(Boolean)
  };
  await run(`UPDATE users SET preferences = $1 WHERE id = $2`, [JSON.stringify(prefs), req.user.id]);
  res.json({ message: 'Preferences updated', preferences: prefs });
});

router.put('/profile', authenticateToken, async (req, res) => {
  const { name, email, currentPassword = '', newPassword = '', avatarUrl } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim() : '';
  const cleanNewPassword = typeof newPassword === 'string' ? newPassword : '';

  const user = await get(`SELECT * FROM users WHERE id = $1`, [req.user.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const finalName = cleanName || user.name;
  const finalEmail = cleanEmail || user.email;

  if (!finalName || !finalEmail) {
    return res.status(400).json({ error: 'Name and email are required' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  const duplicate = await get(
    `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id != $2`,
    [finalEmail, req.user.id]
  );
  if (duplicate) {
    return res.status(409).json({ error: 'Email is already in use by another account' });
  }

  let nextAvatarUrl = user.avatar_url || '';
  if (avatarUrl !== undefined) {
    if (avatarUrl === '' || avatarUrl === null) {
      nextAvatarUrl = '';
    } else if (
      typeof avatarUrl === 'string'
      && (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatarUrl) || /^https?:\/\/.+/.test(avatarUrl))
      && avatarUrl.length <= 600000
    ) {
      nextAvatarUrl = avatarUrl;
    } else {
      return res.status(400).json({ error: 'Invalid profile picture format or size' });
    }
  }

  let passwordHash = user.password_hash;
  if (cleanNewPassword) {
    if (!currentPassword) {
      return res.status(400).json({ error: 'Current password is required to set a new password' });
    }
    if (!bcrypt.compareSync(currentPassword, user.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    if (cleanNewPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long' });
    }
    passwordHash = bcrypt.hashSync(cleanNewPassword, 8);
  }

  await run(
    `UPDATE users SET name = $1, email = $2, password_hash = $3, avatar_url = $4 WHERE id = $5`,
    [finalName, finalEmail, passwordHash, nextAvatarUrl, req.user.id]
  );

  const membership = user.role === 'admin'
    ? null
    : await get(`SELECT family_id FROM family_members WHERE user_id = $1`, [user.id]);
  const familyId = membership ? membership.family_id : null;
  const token = jwt.sign(
    { id: user.id, email: finalEmail, name: finalName, role: user.role, familyId },
    JWT_SECRET,
    { expiresIn: '24h' }
  );

  res.json({
    message: cleanNewPassword ? 'Account and password updated' : 'Account updated',
    token,
    user: {
      id: user.id,
      name: finalName,
      email: finalEmail,
      role: user.role,
      familyId,
      avatar_url: nextAvatarUrl,
      preferences: JSON.parse(user.preferences || '{}')
    }
  });
});

module.exports = router;
