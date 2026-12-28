const jwt = require('jsonwebtoken');
const { get } = require('../db/database');

const JWT_SECRET = process.env.JWT_SECRET || 'convenience-grocery-dev-secret-2026';

// In-memory performance metrics for Admin monitoring
const metrics = {
  totalRequests: 0,
  totalResponseTimeMs: 0,
  errors: 0,
  startedAt: new Date().toISOString()
};

function metricsMiddleware(req, res, next) {
  const start = Date.now();
  metrics.totalRequests += 1;
  res.on('finish', () => {
    metrics.totalResponseTimeMs += Date.now() - start;
    if (res.statusCode >= 500) metrics.errors += 1;
  });
  next();
}

function getMetrics() {
  return {
    ...metrics,
    avgResponseTimeMs: metrics.totalRequests > 0
      ? Math.round((metrics.totalResponseTimeMs / metrics.totalRequests) * 100) / 100
      : 0
  };
}

async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Authentication token required' });

  jwt.verify(token, JWT_SECRET, async (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    try {
      const account = await get(
      `SELECT id, name, email, role, is_locked FROM users WHERE id = $1`,
      [user.id]
      );
      if (!account) return res.status(401).json({ error: 'User account no longer exists' });
      if (account.is_locked) return res.status(403).json({ error: 'Your account has been locked by an administrator.' });
      const membership = account.role === 'admin'
        ? null
        : await get(`SELECT family_id FROM family_members WHERE user_id = $1`, [user.id]);
      req.user = { ...user, ...account, familyId: membership ? membership.family_id : null };
      next();
    } catch (error) {
      next(error);
    }
  });
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
    }
    next();
  };
}

module.exports = {
  JWT_SECRET,
  authenticateToken,
  requireRole,
  metricsMiddleware,
  getMetrics
};
