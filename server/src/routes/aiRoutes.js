const express = require('express');
const { authenticateToken } = require('../middleware/auth');
const aiFacade = require('../services/AISuggestionFacade');

const router = express.Router();
router.use(authenticateToken);

function sendGeminiError(res, error) {
  const status = [429, 502, 503].includes(error.statusCode) ? error.statusCode : 502;
  const message = error.statusCode
    ? error.message
    : 'Gemini request could not be completed. Check the server network and configuration.';
  return res.status(status).json({ error: message });
}

router.post('/suggestions', async (req, res) => {
  const { allergies = [], diet = 'balanced', maxCalories = null } = req.body || {};
  try {
    const suggestions = await aiFacade.suggestDishes({
      familyId: req.user.familyId,
      userId: req.user.id,
      constraints: { allergies, diet, maxCalories }
    });
    return res.json(suggestions);
  } catch (error) {
    return sendGeminiError(res, error);
  }
});

router.get('/evaluate', async (req, res) => {
  try {
    const report = await aiFacade.evaluateSuggestions({
      familyId: req.user.familyId,
      userId: req.user.id
    });
    return res.json(report);
  } catch (error) {
    return sendGeminiError(res, error);
  }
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
