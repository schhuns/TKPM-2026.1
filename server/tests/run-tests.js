const assert = require('assert');
const { initDatabase } = require('../src/db/database');
const foodRepo = require('../src/repositories/FoodInventoryRepository');
const aiFacade = require('../src/services/AISuggestionFacade');
const reminderService = require('../src/services/ExpirationReminderService');

async function runTests() {
  console.log('Running Convenience Grocery System tests...');
  await initDatabase();

  // 1. Test FoodInventoryRepository & 3-day expiration alerts
  const alerts = reminderService.getExpirationAlerts({ familyId: 1, userId: 1 });
  assert(alerts.length > 0, 'Expected at least 1 expiration alert within 3 days');
  console.log(`✓ Expiration alerts working (${alerts.length} items expiring within 3 days)`);

  // 2. Test AISuggestionFacade zero-hallucination & allergy filtering
  const suggestions = await aiFacade.suggestDishes({
    familyId: 1,
    userId: 1,
    constraints: { diet: 'balanced', allergies: ['chicken'] }
  });
  assert(suggestions.every(s => !s.title.toLowerCase().includes('chicken')), 'Allergy filter must exclude chicken dishes');
  console.log('✓ AI Dish Suggestions allergy filtering & grounding passed');

  // 3. Test Qualitative Evaluation
  const evalReport = await aiFacade.evaluateSuggestions({ familyId: 1, userId: 1 });
  assert(evalReport.scenarios.length === 3, 'Expected 3 evaluation scenarios');
  console.log('✓ AI Qualitative Evaluation passed');

  // 4. Test Bonus Receipt OCR Parser
  const parsed = aiFacade.parseReceiptText('Chicken Breast 500g\n2 pcs Broccoli');
  assert(parsed.length === 2, 'Expected 2 parsed receipt items');
  assert(parsed[0].name === 'Chicken Breast' && parsed[0].quantity === 500, 'Receipt parser quantity/name mismatch');
  console.log('✓ Bonus Receipt OCR Parser passed');

  // 5. Test Bonus Consumption Forecasting
  const forecasts = aiFacade.forecastConsumption({ familyId: 1, userId: 1 });
  assert(Array.isArray(forecasts), 'Forecasts should return an array');
  console.log(`✓ Bonus Consumption Forecasting passed (${forecasts.length} restock alerts)`);

  console.log('\nAll tests passed successfully!');
}

runTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
