const express = require('express');
const { authenticateToken } = require('../middleware/auth');
const aiFacade = require('../services/AISuggestionFacade');

const router = express.Router();
router.use(authenticateToken);

router.post('/suggestions', async (req, res) => {
  const { allergies = [], diet = 'balanced', maxCalories = null } = req.body || {};
  const suggestions = await aiFacade.suggestDishes({
    familyId: req.user.familyId,
    userId: req.user.id,
    constraints: { allergies, diet, maxCalories }
  });
  res.json(suggestions);
});

router.get('/evaluate', async (req, res) => {
  const report = await aiFacade.evaluateSuggestions({
    familyId: req.user.familyId,
    userId: req.user.id
  });
  res.json(report);
});

router.post('/parse-receipt', (req, res) => {
  const { rawText } = req.body;
  if (!rawText) return res.status(400).json({ error: 'rawText is required' });
  const items = aiFacade.parseReceiptText(rawText);
  res.json({ items });
});

router.get('/forecast', (req, res) => {
  const forecasts = aiFacade.forecastConsumption({
    familyId: req.user.familyId,
    userId: req.user.id
  });
  res.json(forecasts);
});

module.exports = router;
