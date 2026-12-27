const assert = require('assert');
const express = require('express');
const jwt = require('jsonwebtoken');
const { initDatabase, all, get, run } = require('../src/db/database');
const foodRepo = require('../src/repositories/FoodInventoryRepository');
const aiFacade = require('../src/services/AISuggestionFacade');
const reminderService = require('../src/services/ExpirationReminderService');
const mealPlanShoppingService = require('../src/services/MealPlanShoppingService');
const mealRecipeRoutes = require('../src/routes/mealRecipeRoutes');
const fridgeRoutes = require('../src/routes/fridgeRoutes');
const authRoutes = require('../src/routes/authRoutes');
const familyRoutes = require('../src/routes/familyRoutes');
const reportAdminRoutes = require('../src/routes/reportAdminRoutes');
const { JWT_SECRET } = require('../src/middleware/auth');
const { deleteFamilyGroup } = require('../src/utils/familyMembership');

function recipe(title, ingredients, overrides = {}) {
  return {
    title,
    description: 'A practical test recipe.',
    prepTimeMins: 20,
    calories: 400,
    protein_g: 20,
    carbs_g: 30,
    fat_g: 15,
    dietaryTags: ['balanced'],
    ingredients,
    instructions: ['Prepare the ingredients.', 'Cook them until ready.'],
    ...overrides
  };
}

async function runTests() {
  console.log('Running Convenience Grocery System tests...');
  await initDatabase();

  const originalFetch = global.fetch;
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;
  let generatedRecipes = [];
  let failedRequestStatus = null;
  let failedRequestMessage = 'Mock provider error';
  let failNextRequestStatus = null;
  let geminiRequests = 0;
  process.env.GEMINI_API_KEY = 'mock-gemini-key-for-tests';
  process.env.GEMINI_MODEL = 'gemini-test';
  global.fetch = async (url, options) => {
    geminiRequests += 1;
    assert(url.endsWith('/models/gemini-test:generateContent'));
    assert.strictEqual(options.headers['x-goog-api-key'], 'mock-gemini-key-for-tests');
    const requestBody = JSON.parse(options.body);
    assert.strictEqual(requestBody.generationConfig.responseMimeType, 'application/json');
    const prompt = requestBody.contents[0].parts[0].text;
    assert(prompt.includes('expiringWithinThreeDays'));
    assert(!prompt.includes('Do not send this note'));
    if (failNextRequestStatus) {
      const status = failNextRequestStatus;
      failNextRequestStatus = null;
      return {
        ok: false,
        status,
        json: async () => ({ error: { message: failedRequestMessage } })
      };
    }
    if (failedRequestStatus) {
      return {
        ok: false,
        status: failedRequestStatus,
        json: async () => ({ error: { message: failedRequestMessage } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{ text: JSON.stringify({ recipes: generatedRecipes }) }]
          }
        }]
      })
    };
  };

  try {
  const bundledRecipeTitles = [
    'Garlic Stir-Fried Chicken & Spinach',
    'Tomato Egg Drop Soup',
    'Chicken Fried Rice',
    'Pan-Seared Salmon with Broccoli'
  ];
  const remainingBundledRecipes = all(
    `SELECT id FROM recipes WHERE created_by = 1 AND title IN (?, ?, ?, ?)`,
    bundledRecipeTitles
  );
  assert.strictEqual(remainingBundledRecipes.length, 0, 'Bundled demo recipes should be removed');
  console.log('✓ Bundled demo recipes are removed while initializing the database');

  // 1. Test that optional fridge item notes are saved independently of the name.
  const notedItem = foodRepo.create({
    familyId: 1,
    userId: 1,
    name: 'Test Note Item',
    note: 'Keep chilled',
    category: 'Vegetables',
    quantity: 1,
    unit: 'pcs',
    expirationDate: '2099-01-01'
  });
  try {
    assert.strictEqual(notedItem.name, 'Test Note Item');
    assert.strictEqual(notedItem.note, 'Keep chilled');
  } finally {
    foodRepo.delete(notedItem.id);
  }
  console.log('✓ Fridge item notes persist separately from food names');

  // 2. Test quantity-aware recipe matching, unit conversions, and shortages.
  const suffix = Date.now();
  const riceName = `Quantity Test Rice ${suffix}`;
  const milkName = `Quantity Test Milk ${suffix}`;
  const tomatoName = `Quantity Test Tomato ${suffix}`;
  const recipeTitle = `Quantity Test Recipe ${suffix}`;
  const testItems = [];

  try {
    generatedRecipes = [recipe(recipeTitle, [
      { name: riceName, quantity: 500, unit: 'g' },
      { name: milkName, quantity: 1, unit: 'L' },
      { name: tomatoName, quantity: 2, unit: 'pcs' }
    ])];

    for (const stock of [
      { name: riceName, quantity: 0.25, unit: 'kg' },
      { name: riceName, quantity: 250, unit: 'g' },
      { name: milkName, quantity: 250, unit: 'ml' },
      { name: tomatoName, quantity: 500, unit: 'g' }
    ]) {
      testItems.push(foodRepo.create({
        familyId: 1,
        userId: 1,
        ...stock,
        note: stock.name === riceName ? 'Do not send this note' : '',
        category: 'Test',
        expirationDate: '2099-01-01'
      }));
    }

    const quantitySuggestion = (await aiFacade.suggestDishes({
      familyId: 1,
      userId: 1,
      constraints: { diet: 'balanced', allergies: [] }
    })).find(suggestion => suggestion.title === recipeTitle);

    assert(quantitySuggestion, 'Expected the Gemini-generated test recipe to be suggested');
    assert.strictEqual(quantitySuggestion.scores.feasibility, 42);
    assert.strictEqual(quantitySuggestion.nutrition.source, 'Gemini estimate');
    assert.deepStrictEqual(quantitySuggestion.instructions, [
      'Prepare the ingredients.',
      'Cook them until ready.'
    ]);
    assert.deepStrictEqual(quantitySuggestion.ingredients, [
      { name: riceName, quantity: 500, unit: 'g' },
      { name: milkName, quantity: 1, unit: 'L' },
      { name: tomatoName, quantity: 2, unit: 'pcs' }
    ]);
    const riceStock = quantitySuggestion.availableIngredients.find(i => i.name === riceName);
    assert.strictEqual(riceStock.inFridgeQty, 500);
    assert.strictEqual(riceStock.sufficient, true);
    const milkStock = quantitySuggestion.availableIngredients.find(i => i.name === milkName);
    assert.strictEqual(milkStock.inFridgeQty, 0.25);
    assert.strictEqual(milkStock.sufficient, false);
    assert.strictEqual(quantitySuggestion.missingIngredients.find(i => i.name === milkName).quantity, 0.75);
    const tomatoShortfall = quantitySuggestion.missingIngredients.find(i => i.name === tomatoName);
    assert.strictEqual(tomatoShortfall.quantity, 2);
    assert.strictEqual(tomatoShortfall.unitMismatch, true);
    assert.deepStrictEqual(tomatoShortfall.incompatibleStock, [{ unit: 'g', quantity: 500 }]);
  } finally {
    for (const item of testItems) {
      foodRepo.delete(item.id);
    }
    run(`DELETE FROM food_logs WHERE item_name IN (?, ?, ?)`, [riceName, milkName, tomatoName]);
  }
  console.log('✓ Gemini recipes are reconciled against stock quantities and compatible units');

  const missingForPlannedMeals = mealPlanShoppingService.getMissingIngredients([
    {
      recipe_title: 'Rice and Milk Test',
      ingredients_json: JSON.stringify([
        { name: 'Rice', quantity: 500, unit: 'g' },
        { name: 'Milk', quantity: 1, unit: 'L' },
        { name: 'Eggs', quantity: 2, unit: 'pcs' }
      ])
    },
    {
      recipe_title: 'Second Rice Test',
      ingredients_json: JSON.stringify([{ name: 'rice', quantity: 100, unit: 'g' }])
    }
  ], [
    { name: 'Rice', quantity: 0.25, unit: 'kg' },
    { name: 'Rice', quantity: 250, unit: 'g' },
    { name: 'Milk', quantity: 250, unit: 'ml' },
    { name: 'Eggs', quantity: 3, unit: 'pcs' }
  ]);
  assert.deepStrictEqual(missingForPlannedMeals, [
    { name: 'Rice', quantity: 100, unit: 'g' },
    { name: 'Milk', quantity: 0.75, unit: 'L' }
  ]);
  console.log('✓ Meal-plan shopping list calculates aggregated quantity shortfalls');

  const routeApp = express();
  routeApp.use(express.json());
  routeApp.use('/api/auth', authRoutes);
  routeApp.use('/api/family', familyRoutes);
  routeApp.use('/api/fridge', fridgeRoutes);
  routeApp.use('/api', mealRecipeRoutes);
  routeApp.use('/api', reportAdminRoutes);
  const routeServer = await new Promise(resolve => {
    const server = routeApp.listen(0, '127.0.0.1', () => resolve(server));
  });
  let routeToken = jwt.sign({ id: 1, role: 'homemaker' }, JWT_SECRET);
  const routeApi = (path, method, body) => originalFetch(
    `http://127.0.0.1:${routeServer.address().port}/api${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${routeToken}`,
        'Content-Type': 'application/json'
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    }
  );
  const routeSuffix = Date.now();
  const routeIngredientName = `Meal List Test Flour ${routeSuffix}`;
  const addedRecipeIngredientName = `Meal List Test Onion ${routeSuffix}`;
  const secondRecipeIngredientName = `Meal List Test Tomato ${routeSuffix}`;
  const plannedDishTitle = `Meal List Test Recipe ${routeSuffix}`;
  const secondPlannedDishTitle = `Meal List Test Second Recipe ${routeSuffix}`;
  const familyTestUsers = [];
  const familyTestGroups = [];
  let savedRecipeId;
  let secondSavedRecipeId;
  let savedPlanId;
  let secondSavedPlanId;
  const savedListIds = [];
  let routeStock;
  let reportTestUserId;
  let reportTestUserName;
  let reportFamilyId;
  let reportActorId;
  let reportActorName;
  let reportActorStock;
  let oldReportItemName;
  const familyApi = (userId, path, method = 'GET', body) => originalFetch(
    `http://127.0.0.1:${routeServer.address().port}/api${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${jwt.sign({ id: userId }, JWT_SECRET)}`,
        'Content-Type': 'application/json'
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    }
  );
  const createTestUser = (name, role) => {
    const id = run(
      `INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)`,
      [name, `${name.toLowerCase().replace(/[^a-z0-9]/g, '')}@family-test.local`, 'test-hash', role]
    );
    familyTestUsers.push(id);
    return id;
  };
  const createTestFamily = (name, code, ownerId) => {
    const id = run(
      `INSERT INTO family_groups (name, invite_code, created_by) VALUES (?, ?, ?)`,
      [name, code, ownerId]
    );
    familyTestGroups.push(id);
    run(`INSERT INTO family_members (family_id, user_id) VALUES (?, ?)`, [id, ownerId]);
    return id;
  };

  try {
    reportTestUserName = `MealListUser${routeSuffix}`;
    reportTestUserId = createTestUser(reportTestUserName, 'homemaker');
    reportFamilyId = createTestFamily(
      `Report Test Family ${routeSuffix}`,
      `REPORT${routeSuffix}`,
      reportTestUserId
    );
    reportActorName = `ReportActor${routeSuffix}`;
    reportActorId = createTestUser(reportActorName, 'family_member');
    run(`INSERT INTO family_members (family_id, user_id) VALUES (?, ?)`, [reportFamilyId, reportActorId]);
    routeToken = jwt.sign({ id: reportTestUserId, role: 'homemaker' }, JWT_SECRET);
    routeStock = foodRepo.create({
      familyId: reportFamilyId,
      userId: reportTestUserId,
      name: routeIngredientName,
      category: 'Test',
      quantity: 250,
      unit: 'g',
      expirationDate: '2099-01-01'
    });
    reportActorStock = foodRepo.create({
      familyId: reportFamilyId,
      userId: reportTestUserId,
      name: `Shared Family Item ${routeSuffix}`,
      category: 'Test',
      quantity: 5,
      unit: 'pcs',
      expirationDate: '2099-01-01'
    });
    routeToken = jwt.sign({ id: reportActorId, role: 'family_member' }, JWT_SECRET);
    const useResponse = await routeApi(`/fridge/${reportActorStock.id}/use`, 'PATCH', {
      usedQuantity: 1,
      actionType: 'consumed'
    });
    assert.strictEqual(useResponse.status, 200);
    routeToken = jwt.sign({ id: reportTestUserId, role: 'homemaker' }, JWT_SECRET);
    oldReportItemName = `Old Activity ${routeSuffix}`;
    run(
      `INSERT INTO food_logs (family_id, user_id, item_name, category, quantity, unit, action_type, logged_at)
       VALUES (NULL, ?, ?, 'Test', 1, 'pcs', 'wasted', '2000-01-01 12:00:00')`,
      [reportTestUserId, oldReportItemName]
    );
    for (let index = 0; index < 25; index += 1) {
      run(
        `INSERT INTO food_logs (family_id, user_id, item_name, category, quantity, unit, action_type)
         VALUES (NULL, ?, ?, 'Test', 1, 'pcs', 'consumed')`,
        [reportTestUserId, `Period Activity ${index} ${routeSuffix}`]
      );
    }

    for (const period of ['daily', 'weekly', 'monthly', 'yearly']) {
      const reportResponse = await routeApi(`/reports/summary?period=${period}`, 'GET');
      assert.strictEqual(reportResponse.status, 200);
      const report = await reportResponse.json();
      assert.strictEqual(report.period, period);
      const currentActivity = report.activityLogs.find(log => log.item_name === routeIngredientName);
      assert(currentActivity);
      assert.strictEqual(currentActivity.performed_by, reportTestUserName);
      const familyActivity = report.activityLogs.find(log =>
        log.item_name === reportActorStock.name && log.action_type === 'consumed'
      );
      assert(familyActivity);
      assert.strictEqual(familyActivity.performed_by, reportActorName);
      assert(!report.activityLogs.some(log => log.item_name === oldReportItemName));
      assert.strictEqual(report.activityLogs.length, 28);
    }

    const allTimeReportResponse = await routeApi('/reports/summary?period=all_time', 'GET');
    assert.strictEqual(allTimeReportResponse.status, 200);
    const allTimeReport = await allTimeReportResponse.json();
    assert(allTimeReport.activityLogs.some(log =>
      log.item_name === oldReportItemName && log.performed_by === reportTestUserName
    ));

    const dateRangeResponse = await routeApi(
      '/reports/summary?from=2000-01-01&to=2000-01-01',
      'GET'
    );
    assert.strictEqual(dateRangeResponse.status, 200);
    const dateRangeReport = await dateRangeResponse.json();
    assert.strictEqual(dateRangeReport.period, 'custom');
    assert.strictEqual(dateRangeReport.activityLogs.length, 1);
    assert.strictEqual(dateRangeReport.activityLogs[0].item_name, oldReportItemName);

    const incompleteDateRangeResponse = await routeApi('/reports/summary?from=2000-01-01', 'GET');
    assert.strictEqual(incompleteDateRangeResponse.status, 400);
    const reversedDateRangeResponse = await routeApi(
      '/reports/summary?from=2001-01-01&to=2000-01-01',
      'GET'
    );
    assert.strictEqual(reversedDateRangeResponse.status, 400);

    const saveResponse = await routeApi('/recipes', 'POST', {
      title: plannedDishTitle,
      description: 'Route integration test.',
      ingredients: [{ name: routeIngredientName, quantity: 500, unit: 'g' }],
      instructions: ['Measure the flour.', 'Prepare the dish.'],
      prepTimeMins: 15,
      calories: 300,
      dietaryTags: ['balanced']
    });
    assert.strictEqual(saveResponse.status, 201);
    const savedRecipe = await saveResponse.json();
    savedRecipeId = savedRecipe.id;

    const editResponse = await routeApi(`/recipes/${savedRecipeId}`, 'PUT', {
      ingredients: [
        { name: routeIngredientName, quantity: 500, unit: 'g' },
        { name: addedRecipeIngredientName, quantity: 2, unit: 'pcs' }
      ]
    });
    assert.strictEqual(editResponse.status, 200);

    const catalogResponse = await routeApi('/recipes', 'GET');
    const catalog = await catalogResponse.json();
    const catalogRecipe = catalog.find(item => item.id === savedRecipeId);
    assert.deepStrictEqual(catalogRecipe.instructions, ['Measure the flour.', 'Prepare the dish.']);
    assert(catalogRecipe.ingredients.some(item => item.name === addedRecipeIngredientName));

    const planResponse = await routeApi('/meal-plans', 'POST', {
      planDate: '2027-01-02',
      mealType: 'dinner',
      recipeId: savedRecipeId
    });
    assert.strictEqual(planResponse.status, 201);
    savedPlanId = (await planResponse.json()).id;

    const secondRecipeResponse = await routeApi('/recipes', 'POST', {
      title: secondPlannedDishTitle,
      description: 'Second route integration recipe.',
      ingredients: [{ name: secondRecipeIngredientName, quantity: 3, unit: 'pcs' }],
      instructions: ['Prepare the ingredients.', 'Cook them until ready.'],
      prepTimeMins: 15,
      calories: 300,
      dietaryTags: ['balanced']
    });
    assert.strictEqual(secondRecipeResponse.status, 201);
    secondSavedRecipeId = (await secondRecipeResponse.json()).id;

    const secondPlanResponse = await routeApi('/meal-plans', 'POST', {
      planDate: '2027-01-03',
      mealType: 'lunch',
      recipeId: secondSavedRecipeId
    });
    assert.strictEqual(secondPlanResponse.status, 201);
    secondSavedPlanId = (await secondPlanResponse.json()).id;

    const shoppingResponse = await routeApi('/meal-plans/auto-shopping-list', 'POST', {});
    assert.strictEqual(shoppingResponse.status, 201);
    const shoppingResult = await shoppingResponse.json();
    const createdLists = shoppingResult.createdLists || [];
    savedListIds.push(...createdLists.map(list => list.id));
    assert.strictEqual(createdLists.length, 2);
    const firstCreatedList = createdLists.find(list => list.planId === savedPlanId);
    const secondCreatedList = createdLists.find(list => list.planId === secondSavedPlanId);
    assert(firstCreatedList);
    assert(secondCreatedList);
    assert.strictEqual(firstCreatedList.title, `Ingredients for ${plannedDishTitle}`);
    assert.strictEqual(secondCreatedList.title, `Ingredients for ${secondPlannedDishTitle}`);
    assert.notStrictEqual(firstCreatedList.id, secondCreatedList.id);
    assert(shoppingResult.missingIngredients.some(item =>
      item.name === routeIngredientName && item.quantity === 250 && item.unit === 'g'
    ));
    assert(shoppingResult.missingIngredients.some(item =>
      item.name === addedRecipeIngredientName && item.quantity === 2 && item.unit === 'pcs'
    ));
    assert(all(
      `SELECT id FROM shopping_list_items WHERE list_id = ? AND name = ? AND quantity = ? AND unit = ?`,
      [firstCreatedList.id, routeIngredientName, 250, 'g']
    ).length > 0);
    assert(all(
      `SELECT id FROM shopping_list_items WHERE list_id = ? AND name = ?`,
      [firstCreatedList.id, addedRecipeIngredientName]
    ).length > 0);
    assert(all(
      `SELECT id FROM shopping_list_items WHERE list_id = ? AND name = ?`,
      [secondCreatedList.id, secondRecipeIngredientName]
    ).length > 0);
    assert.strictEqual(all(
      `SELECT id FROM shopping_list_items WHERE list_id = ? AND name = ?`,
      [firstCreatedList.id, secondRecipeIngredientName]
    ).length, 0);
    const listItemCounts = new Map(savedListIds.map(listId => [
      listId,
      all(`SELECT id FROM shopping_list_items WHERE list_id = ?`, [listId]).length
    ]));
    const duplicateResponse = await routeApi('/meal-plans/auto-shopping-list', 'POST', {});
    assert.strictEqual(duplicateResponse.status, 200);
    const duplicateResult = await duplicateResponse.json();
    assert.strictEqual(duplicateResult.alreadyExists, true);
    assert.strictEqual(duplicateResult.createdLists.length, 0);
    for (const listId of savedListIds) {
      assert.strictEqual(all(
        `SELECT id FROM shopping_lists WHERE id = ?`,
        [listId]
      ).length, 1);
      assert.strictEqual(all(
        `SELECT id FROM shopping_list_items WHERE list_id = ?`,
        [listId]
      ).length, listItemCounts.get(listId));
    }
    console.log('✓ Auto-created shopping lists stay separate and do not duplicate');

    const familySuffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const homemakerId = createTestUser(`Homemaker${familySuffix}`, 'homemaker');
    const secondHomemakerId = createTestUser(`SecondHomemaker${familySuffix}`, 'homemaker');
    const familyMemberId = createTestUser(`FamilyMember${familySuffix}`, 'family_member');
    const invitedUserId = createTestUser(`InvitedUser${familySuffix}`, 'family_member');
    const rejectedUserId = createTestUser(`RejectedUser${familySuffix}`, 'family_member');
    const adminAddedUserId = createTestUser(`AdminAdded${familySuffix}`, 'family_member');
    const familyCode = `FAMTEST${familySuffix}`;
    const familyId = createTestFamily(`Family Test ${familySuffix}`, familyCode, homemakerId);
    run(`INSERT INTO family_members (family_id, user_id) VALUES (?, ?)`, [familyId, secondHomemakerId]);
    const otherFamilyId = createTestFamily(
      `Other Family Test ${familySuffix}`,
      `OTHERTEST${familySuffix}`,
      createTestUser(`OtherHomemaker${familySuffix}`, 'homemaker')
    );

    let response = await familyApi(familyMemberId, '/family/join', 'POST', {
      inviteCode: familyCode.toLowerCase(),
      role: 'homemaker'
    });
    assert.strictEqual(response.status, 202, 'Joining by invite code must create a pending request');
    const joinRequestId = (await response.json()).requestId;
    assert.strictEqual(all(`SELECT id FROM family_members WHERE family_id = ? AND user_id = ?`, [familyId, familyMemberId]).length, 0);

    response = await familyApi(secondHomemakerId, `/family/join-requests/${joinRequestId}/approve`, 'POST', {});
    assert.strictEqual(response.status, 200, 'Any homemaker in the requested family may approve');
    assert.strictEqual(get(`SELECT role FROM users WHERE id = ?`, [familyMemberId]).role, 'homemaker');
    response = await familyApi(familyMemberId, '/auth/me');
    assert.strictEqual((await response.json()).role, 'homemaker', 'Current role and membership must refresh from the database');

    response = await familyApi(familyMemberId, '/family/membership', 'DELETE');
    assert.strictEqual(response.status, 200, 'A member may leave a family with other members');
    response = await familyApi(familyMemberId, '/family/join', 'POST', {
      inviteCode: `OTHERTEST${familySuffix}`,
      role: 'family_member'
    });
    assert.strictEqual(response.status, 202, 'A member may request to join another family after leaving');
    const otherJoinRequestId = (await response.json()).requestId;
    response = await familyApi(secondHomemakerId, `/family/join-requests/${otherJoinRequestId}/approve`, 'POST', {});
    assert.strictEqual(response.status, 403, 'A homemaker from another family cannot approve the request');
    const otherHomemakerId = all(
      `SELECT user_id FROM family_members WHERE family_id = ? AND user_id != ?`,
      [otherFamilyId, familyMemberId]
    )[0].user_id;
    response = await familyApi(otherHomemakerId, `/family/join-requests/${otherJoinRequestId}/approve`, 'POST', {});
    assert.strictEqual(response.status, 200);

    response = await familyApi(homemakerId, '/family/invitations', 'POST', {
      email: `inviteduser${familySuffix}@family-test.local`
    });
    assert.strictEqual(response.status, 201, 'Homemakers may invite registered users by email');
    const invitationId = (await response.json()).invitationId;
    response = await familyApi(invitedUserId, '/auth/me');
    const invitedProfile = await response.json();
    assert.strictEqual(invitedProfile.familyInvitations[0].id, invitationId);
    response = await familyApi(invitedUserId, `/family/invitations/${invitationId}/accept`, 'POST', {
      role: 'family_member'
    });
    assert.strictEqual(response.status, 202, 'An invited user must choose a role and await approval');
    response = await familyApi(homemakerId, '/auth/me');
    const homemakerProfile = await response.json();
    assert(homemakerProfile.familyApprovals.some(request => request.id === invitationId));
    assert.strictEqual(homemakerProfile.familyMembers.length, 2, 'Homemakers can view their current family members');
    response = await familyApi(familyMemberId, `/family/join-requests/${invitationId}/approve`, 'POST', {});
    assert.strictEqual(response.status, 403, 'A family member cannot approve join requests');
    response = await familyApi(homemakerId, `/family/join-requests/${invitationId}/approve`, 'POST', {});
    assert.strictEqual(response.status, 200);
    response = await familyApi(homemakerId, `/family/members/${invitedUserId}`, 'DELETE');
    assert.strictEqual(response.status, 200, 'Homemakers may remove family members');

    response = await familyApi(rejectedUserId, '/family/join', 'POST', {
      inviteCode: familyCode,
      role: 'family_member'
    });
    assert.strictEqual(response.status, 202);
    const rejectedRequestId = (await response.json()).requestId;
    response = await familyApi(homemakerId, `/family/join-requests/${rejectedRequestId}/reject`, 'POST', {});
    assert.strictEqual(response.status, 200);
    assert.strictEqual(all(`SELECT id FROM family_members WHERE user_id = ? AND family_id = ?`, [rejectedUserId, familyId]).length, 0);

    response = await familyApi(homemakerId, '/family', 'DELETE');
    assert.strictEqual(response.status, 403, 'A family with multiple members cannot be deleted by a homemaker');

    response = await familyApi(3, `/admin/families/${otherFamilyId}/members`, 'POST', {
      email: `adminadded${familySuffix}@family-test.local`,
      role: 'homemaker'
    });
    assert.strictEqual(response.status, 201, 'Admins may add members directly to any family');
    assert.strictEqual(get(`SELECT role FROM users WHERE id = ?`, [adminAddedUserId]).role, 'homemaker');
    response = await familyApi(3, `/admin/families/${otherFamilyId}/members/${adminAddedUserId}`, 'DELETE');
    assert.strictEqual(response.status, 200, 'Admins may remove members from any family');
    const adminApprovalUserId = createTestUser(`AdminApproval${familySuffix}`, 'family_member');
    response = await familyApi(adminApprovalUserId, '/family/join', 'POST', {
      inviteCode: `OTHERTEST${familySuffix}`,
      role: 'family_member'
    });
    assert.strictEqual(response.status, 202);
    const adminRequestId = (await response.json()).requestId;
    response = await familyApi(3, `/admin/family-join-requests/${adminRequestId}/approve`, 'POST', {});
    assert.strictEqual(response.status, 200, 'Admins may approve join requests for any family');
    assert.strictEqual(
      all(`SELECT id FROM family_members WHERE family_id = ? AND user_id = ?`, [otherFamilyId, adminApprovalUserId]).length,
      1
    );
    response = await familyApi(3, `/admin/families/${otherFamilyId}`, 'DELETE');
    assert.strictEqual(response.status, 200, 'Admins may delete a family regardless of member count');

    const adminFamilyOwnerId = createTestUser(`AdminFamilyOwner${familySuffix}`, 'homemaker');
    const adminFamilyId = createTestFamily(
      `Admin Separation Test ${familySuffix}`,
      `ADMINFAM${familySuffix}`,
      adminFamilyOwnerId
    );
    run(`INSERT INTO family_members (family_id, user_id) VALUES (?, 3)`, [adminFamilyId]);
    response = await familyApi(3, '/auth/me');
    const adminProfile = await response.json();
    assert.strictEqual(adminProfile.family, null, 'Admin accounts do not have a family membership');
    response = await familyApi(adminFamilyOwnerId, '/auth/me');
    assert.strictEqual((await response.json()).familyMembers.length, 1, 'Homemakers do not see admin accounts in member lists');
    response = await familyApi(3, `/admin/families/${adminFamilyId}/members`);
    assert.strictEqual((await response.json()).members.length, 1, 'Admin member management excludes administrator accounts');
    response = await familyApi(3, `/admin/families/${adminFamilyId}/members`, 'POST', {
      email: 'admin@family.local',
      role: 'family_member'
    });
    assert.strictEqual(response.status, 409, 'Admins cannot be added as family members');
    response = await familyApi(3, '/family/join', 'POST', {
      inviteCode: `ADMINFAM${familySuffix}`,
      role: 'family_member'
    });
    assert.strictEqual(response.status, 403, 'Admins oversee families rather than joining them');
    const promotedAdminId = createTestUser(`PromotedAdmin${familySuffix}`, 'family_member');
    run(`INSERT INTO family_members (family_id, user_id) VALUES (?, ?)`, [adminFamilyId, promotedAdminId]);
    const promotedAdmin = get(`SELECT name, email FROM users WHERE id = ?`, [promotedAdminId]);
    response = await familyApi(3, `/admin/users/${promotedAdminId}`, 'PUT', {
      ...promotedAdmin,
      role: 'admin'
    });
    assert.strictEqual(response.status, 200);
    assert.strictEqual(
      all(`SELECT id FROM family_members WHERE user_id = ?`, [promotedAdminId]).length,
      0,
      'Promoting an account to administrator removes its family membership'
    );

    const singletonId = createTestUser(`Singleton${familySuffix}`, 'family_member');
    const singletonFamilyId = createTestFamily(
      `Singleton Family ${familySuffix}`,
      `SINGLE${familySuffix}`,
      singletonId
    );
    const singletonFridgeId = run(
      `INSERT INTO fridge_items (family_id, user_id, name, category, quantity, unit, expiration_date)
       VALUES (?, ?, ?, 'Test', 1, 'pcs', '2099-01-01')`,
      [singletonFamilyId, singletonId, `Singleton item ${familySuffix}`]
    );
    const singletonListId = run(
      `INSERT INTO shopping_lists (family_id, created_by, title) VALUES (?, ?, ?)`,
      [singletonFamilyId, singletonId, `Singleton list ${familySuffix}`]
    );
    run(
      `INSERT INTO shopping_list_items (list_id, name, category) VALUES (?, ?, 'Test')`,
      [singletonListId, `Singleton list item ${familySuffix}`]
    );
    const singletonPlanId = run(
      `INSERT INTO meal_plans (family_id, user_id, plan_date, meal_type) VALUES (?, ?, '2027-01-01', 'dinner')`,
      [singletonFamilyId, singletonId]
    );
    response = await familyApi(singletonId, '/family', 'DELETE');
    assert.strictEqual(response.status, 200, 'A family’s sole member may delete the family group');
    assert.strictEqual(get(`SELECT id FROM family_groups WHERE id = ?`, [singletonFamilyId]), null);
    assert.strictEqual(get(`SELECT id FROM fridge_items WHERE id = ?`, [singletonFridgeId]), null);
    assert.strictEqual(get(`SELECT id FROM shopping_lists WHERE id = ?`, [singletonListId]), null);
    assert.strictEqual(get(`SELECT id FROM shopping_list_items WHERE list_id = ?`, [singletonListId]), null);
    assert.strictEqual(get(`SELECT id FROM meal_plans WHERE id = ?`, [singletonPlanId]), null);
    const singletonHomemakerId = createTestUser(`SingletonHomemaker${familySuffix}`, 'homemaker');
    const singletonHomemakerFamilyId = createTestFamily(
      `Singleton Homemaker Family ${familySuffix}`,
      `SINGLEHOME${familySuffix}`,
      singletonHomemakerId
    );
    response = await familyApi(singletonHomemakerId, '/family', 'DELETE');
    assert.strictEqual(response.status, 200, 'A sole homemaker may delete the family group');
    assert.strictEqual(get(`SELECT id FROM family_groups WHERE id = ?`, [singletonHomemakerFamilyId]), null);
    console.log('✓ Family join approval, invitations, member changes, and admin controls');
  } finally {
    if (routeStock) {
      foodRepo.delete(routeStock.id);
    }
    if (reportActorStock) foodRepo.delete(reportActorStock.id);
    if (reportFamilyId) run(`DELETE FROM food_logs WHERE family_id = ?`, [reportFamilyId]);
    if (reportTestUserId) run(`DELETE FROM food_logs WHERE user_id = ?`, [reportTestUserId]);
    if (reportActorId) run(`DELETE FROM food_logs WHERE user_id = ?`, [reportActorId]);
    if (savedPlanId) run(`DELETE FROM meal_plans WHERE id = ?`, [savedPlanId]);
    if (secondSavedPlanId) run(`DELETE FROM meal_plans WHERE id = ?`, [secondSavedPlanId]);
    for (const listId of savedListIds) {
      run(`DELETE FROM shopping_list_items WHERE list_id = ?`, [listId]);
      run(`DELETE FROM shopping_lists WHERE id = ?`, [listId]);
    }
    if (savedRecipeId) run(`DELETE FROM recipes WHERE id = ?`, [savedRecipeId]);
    if (secondSavedRecipeId) run(`DELETE FROM recipes WHERE id = ?`, [secondSavedRecipeId]);
    for (const familyId of familyTestGroups) {
      deleteFamilyGroup(familyId);
    }
    if (familyTestUsers.length) {
      run(
        `DELETE FROM users WHERE id IN (${familyTestUsers.map(() => '?').join(', ')})`,
        familyTestUsers
      );
    }
    await new Promise((resolve, reject) => {
      routeServer.close(error => error ? reject(error) : resolve());
    });
  }

  // 3. Test FoodInventoryRepository & 3-day expiration alerts with controlled data.
  const expiringDate = new Date();
  expiringDate.setDate(expiringDate.getDate() + 2);
  const expiringItem = foodRepo.create({
    familyId: 1,
    userId: 1,
    name: `Expiry Test ${suffix}`,
    category: 'Test',
    quantity: 1,
    unit: 'pcs',
    expirationDate: expiringDate.toISOString().split('T')[0]
  });
  try {
    const alerts = reminderService.getExpirationAlerts({ familyId: 1, userId: 1 });
    assert(alerts.some(alert => alert.id === expiringItem.id), 'Expected the controlled test item to trigger an expiry alert');
    console.log('✓ Expiration alerts include items expiring within 3 days');
  } finally {
    foodRepo.delete(expiringItem.id);
    run(`DELETE FROM food_logs WHERE item_name = ?`, [expiringItem.name]);
  }

  // 4. Test server-side Gemini configuration and provider error handling.
  const requestsBeforeMissingKey = geminiRequests;
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(
    aiFacade.suggestDishes({ familyId: 1, userId: 1 }),
    /GEMINI_API_KEY/
  );
  assert.strictEqual(geminiRequests, requestsBeforeMissingKey, 'Missing keys must fail before making an API request');
  process.env.GEMINI_API_KEY = 'mock-gemini-key-for-tests';
  failedRequestStatus = 429;
  await assert.rejects(
    aiFacade.suggestDishes({ familyId: 1, userId: 1 }),
    error => /quota or rate limit/.test(error.message) && error.statusCode === 429
  );
  failedRequestStatus = null;
  failedRequestStatus = 503;
  failedRequestMessage = 'The model is temporarily overloaded.';
  await assert.rejects(
    aiFacade.suggestDishes({ familyId: 1, userId: 1 }),
    error => error.message.includes(failedRequestMessage) && error.statusCode === 503
  );
  failedRequestStatus = null;
  generatedRecipes = [recipe('Recovered After Retry', [
    { name: 'Test Ingredient', quantity: 1, unit: 'pcs' }
  ])];
  const requestsBeforeRetry = geminiRequests;
  failNextRequestStatus = 503;
  const recoveredSuggestions = await aiFacade.suggestDishes({ familyId: 1, userId: 1 });
  assert.strictEqual(recoveredSuggestions[0].title, 'Recovered After Retry');
  assert.strictEqual(geminiRequests, requestsBeforeRetry + 2, 'A temporary 503 should be retried once');
  generatedRecipes = [{ title: 'Incomplete response' }];
  await assert.rejects(
    aiFacade.suggestDishes({ familyId: 1, userId: 1 }),
    /invalid format/
  );
  console.log('✓ Gemini configuration and provider errors are surfaced without live requests');

  // 5. Test generated-recipe allergy filtering.
  generatedRecipes = [recipe('Chicken Test Dish', [
    { name: 'Chicken', quantity: 200, unit: 'g' }
  ])];
  const suggestions = await aiFacade.suggestDishes({
    familyId: 1,
    userId: 1,
    constraints: { diet: 'balanced', allergies: ['chicken'] }
  });
  assert(suggestions.every(s => !s.title.toLowerCase().includes('chicken')), 'Allergy filter must exclude chicken dishes');
  console.log('✓ AI Dish Suggestions allergy filtering & grounding passed');

  // 6. Test Qualitative Evaluation.
  generatedRecipes = [recipe('Balanced Test Dish', [
    { name: 'Test Ingredient', quantity: 1, unit: 'pcs' }
  ])];
  const evalReport = await aiFacade.evaluateSuggestions({ familyId: 1, userId: 1 });
  assert(evalReport.scenarios.length === 3, 'Expected 3 evaluation scenarios');
  console.log('✓ AI Qualitative Evaluation passed');

  // 7. Test Bonus Receipt OCR Parser.
  const parsed = aiFacade.parseReceiptText('Chicken Breast 500g\n2 pcs Broccoli');
  assert(parsed.length === 2, 'Expected 2 parsed receipt items');
  assert(parsed[0].name === 'Chicken Breast' && parsed[0].quantity === 500, 'Receipt parser quantity/name mismatch');
  console.log('✓ Bonus Receipt OCR Parser passed');

  // 8. Test Bonus Consumption Forecasting.
  const forecasts = aiFacade.forecastConsumption({ familyId: 1, userId: 1 });
  assert(Array.isArray(forecasts), 'Forecasts should return an array');
  console.log(`✓ Bonus Consumption Forecasting passed (${forecasts.length} restock alerts)`);

  console.log('\nAll tests passed successfully!');
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;
  }
}

runTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
