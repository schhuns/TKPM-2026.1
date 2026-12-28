const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDatabase } = require('./db/database');
const { metricsMiddleware } = require('./middleware/auth');
const reminderService = require('./services/ExpirationReminderService');

const authRoutes = require('./routes/authRoutes');
const familyRoutes = require('./routes/familyRoutes');
const fridgeRoutes = require('./routes/fridgeRoutes');
const shoppingRoutes = require('./routes/shoppingRoutes');
const mealRecipeRoutes = require('./routes/mealRecipeRoutes');
const aiRoutes = require('./routes/aiRoutes');
const reportAdminRoutes = require('./routes/reportAdminRoutes');

const PORT = process.env.PORT || 3000;

async function startServer() {
  await initDatabase();
  await reminderService.runReminderSweep();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(metricsMiddleware);

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/family', familyRoutes);
  app.use('/api/fridge', fridgeRoutes);
  app.use('/api/shopping-lists', shoppingRoutes);
  app.use('/api', mealRecipeRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api', reportAdminRoutes);

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Serve Frontend
  app.use(express.static(path.join(__dirname, '../../public')));
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../../public/index.html'));
  });
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error('Request failed:', error);
    return res.status(500).json({ error: 'Internal server error' });
  });

  const server = app.listen(PORT, () => {
    console.log(`Convenience Grocery System running at http://localhost:${PORT}`);
  });

  // Periodic expiration reminder sweep every 60 seconds
  setInterval(() => {
    try {
      reminderService.runReminderSweep().catch(err => {
        console.error('Reminder sweep error:', err);
      });
    } catch (err) {
      console.error('Reminder sweep error:', err);
    }
  }, 60000);

  return server;
}

if (require.main === module) {
  startServer().catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = { startServer };
