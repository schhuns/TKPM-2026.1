const API = '/api';
let token = localStorage.getItem('fp_token') || null;
let currentUser = null;
let catalogs = { categories: [], units: [] };

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Auth
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  await performLogin(email, password);
});

window.quickLogin = async (email) => {
  document.getElementById('login-email').value = email;
  document.getElementById('login-password').value = 'password123';
  await performLogin(email, 'password123');
};

async function performLogin(email, password) {
  const errEl = document.getElementById('auth-error');
  errEl.classList.add('hidden');
  try {
    const data = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    token = data.token;
    localStorage.setItem('fp_token', token);
    await initApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

document.getElementById('logout-btn').addEventListener('click', () => {
  token = null;
  localStorage.removeItem('fp_token');
  document.getElementById('app-view').classList.add('hidden');
  document.getElementById('auth-view').classList.remove('hidden');
});

// Navigation
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    loadTab(btn.dataset.tab);
  });
});

async function initApp() {
  if (!token) return;
  try {
    currentUser = await api('/auth/me');
    catalogs = await api('/fridge/catalogs');
    document.getElementById('auth-view').classList.add('hidden');
    document.getElementById('app-view').classList.remove('hidden');
    document.getElementById('user-badge').textContent = `${currentUser.name} (${currentUser.role})`;

    const famBox = document.getElementById('family-info');
    famBox.innerHTML = currentUser.family
      ? `<strong>Family:</strong> ${currentUser.family.name}<br/><strong>Invite Code:</strong> <code>${currentUser.family.invite_code}</code>`
      : 'No family group joined';

    document.querySelectorAll('.admin-only').forEach(el => {
      el.classList.toggle('hidden', currentUser.role !== 'admin');
    });

    // Always reset to dashboard tab on login
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'dashboard'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-dashboard'));

    populateCatalogSelects();
    syncPreferencesUI();
    loadTab('dashboard');
  } catch {
    token = null;
    localStorage.removeItem('fp_token');
  }
}

function populateCatalogSelects() {
  const catFilter = document.getElementById('fridge-category-filter');
  const fCat = document.getElementById('f-category');
  const fUnit = document.getElementById('f-unit');
  catFilter.innerHTML = '<option value="">All Categories</option>' + catalogs.categories.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
  fCat.innerHTML = catalogs.categories.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
  fUnit.innerHTML = catalogs.units.map(u => `<option value="${u.abbreviation}">${u.name} (${u.abbreviation})</option>`).join('');
}

async function loadTab(tab) {
  if (tab === 'dashboard') await loadDashboard();
  if (tab === 'shopping') await loadShoppingLists();
  if (tab === 'fridge') await loadFridge();
  if (tab === 'meals') await loadMealsAndRecipes();
  if (tab === 'ai') await loadAISuggestions();
  if (tab === 'reports') await loadReports();
  if (tab === 'admin') await loadAdmin();
}

function syncPreferencesUI() {
  const p = currentUser.preferences || {};
  document.getElementById('pref-diet').value = p.diet || 'balanced';
  document.getElementById('pref-calories').value = p.maxCalories || '';
  document.getElementById('pref-allergies').value = (p.allergies || []).join(', ');
  document.getElementById('ai-diet').value = p.diet || 'balanced';
  document.getElementById('ai-calories').value = p.maxCalories || '';
  document.getElementById('ai-allergies').value = (p.allergies || []).join(', ');
}

document.getElementById('user-preferences-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await api('/auth/preferences', {
    method: 'PUT',
    body: JSON.stringify({
      diet: document.getElementById('pref-diet').value,
      maxCalories: document.getElementById('pref-calories').value || null,
      allergies: document.getElementById('pref-allergies').value
    })
  });
  currentUser.preferences = res.preferences;
  syncPreferencesUI();
  showToast('Dietary preferences saved!');
});

function showToast(message) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

async function loadDashboard() {
  const [alerts, forecasts, fridge, lists, plans] = await Promise.all([
    api('/fridge/alerts'),
    api('/ai/forecast'),
    api('/fridge'),
    api('/shopping-lists'),
    api('/meal-plans')
  ]);

  const activeLists = lists.filter(l => l.status === 'active').length;
  document.getElementById('dashboard-kpis').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Fridge Items</div><div class="kpi-value">${fridge.length}</div></div>
    <div class="kpi-card"><div class="kpi-label">Expiring (3d)</div><div class="kpi-value" style="color:${alerts.length ? 'var(--danger)' : 'var(--primary)'}">${alerts.length}</div></div>
    <div class="kpi-card"><div class="kpi-label">Active Lists</div><div class="kpi-value">${activeLists}</div></div>
    <div class="kpi-card"><div class="kpi-label">Planned Meals</div><div class="kpi-value">${plans.length}</div></div>
  `;

  const alertsEl = document.getElementById('alerts-container');
  alertsEl.innerHTML = alerts.length
    ? alerts.map(a => `
      <div class="card ${a.urgency === 'critical' || a.urgency === 'expired' ? 'alert-critical' : 'alert-warning'}">
        <strong>${a.urgency.toUpperCase()}</strong>: ${a.message}
      </div>`).join('')
    : '<div class="card">✅ No items expiring within the next 3 days.</div>';

  const forecastEl = document.getElementById('forecast-container');
  forecastEl.innerHTML = forecasts.length
    ? forecasts.map(f => `
      <div class="card">
        <strong>${f.itemName}</strong> (${f.currentQuantity} ${f.unit} left)<br/>
        <span class="muted">Est. ${f.daysUntilDepleted} days remaining</span>
        <p style="margin-top:0.5rem">${f.recommendation}</p>
      </div>`).join('')
    : '<div class="card">All stock levels are healthy.</div>';
}

// Shopping Lists
async function loadShoppingLists() {
  const statusEl = document.getElementById('family-group-status');
  if (currentUser.family) {
    const memberNames = (currentUser.familyMembers || []).map(m => m.name).join(', ');
    statusEl.innerHTML = `Group: <strong>${currentUser.family.name}</strong> • Invite Code: <code>${currentUser.family.invite_code}</code> • Members: ${memberNames}`;
  } else {
    statusEl.textContent = 'You are not in a family group yet. Create one or join with an invite code to share lists.';
  }

  const lists = await api('/shopping-lists');
  const container = document.getElementById('shopping-lists-container');
  container.innerHTML = lists.map(l => `
    <div class="card">
      <div class="section-header">
        <div>
          <strong>${l.title}</strong> <span class="pill">${l.list_type}</span>
          <span class="pill ${l.status === 'completed' ? 'pill-green' : 'pill-orange'}">${l.status}</span>
        </div>
        <div class="btn-group" style="margin-top:0">
          ${l.status === 'active' ? `<button class="btn btn-primary btn-sm" onclick="completeList(${l.id})">Complete & Add to Fridge</button>` : ''}
          <button class="btn btn-outline btn-sm" onclick="editShoppingList(${l.id}, '${l.title.replace(/'/g, "\\'")}', '${l.list_type}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteShoppingList(${l.id})">Delete</button>
        </div>
      </div>
      <div class="stack">
        ${l.items.map(i => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem">
            <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer">
              <input type="checkbox" ${i.is_purchased ? 'checked' : ''} onchange="toggleShopItem(${i.id})" />
              <span style="${i.is_purchased ? 'text-decoration:line-through;color:var(--muted)' : ''}">
                ${i.name} — ${i.quantity} ${i.unit} <span class="pill">${i.category}</span>
              </span>
            </label>
            <button class="btn btn-outline btn-sm" onclick="deleteShopItem(${i.id})" title="Remove item">✕</button>
          </div>
        `).join('')}
      </div>
      ${l.status === 'active' ? `
      <form onsubmit="addShopItem(event, ${l.id})" class="inline-form" style="margin-top:0.75rem">
        <input type="text" id="si-name-${l.id}" placeholder="Item name" required />
        <input type="number" id="si-qty-${l.id}" value="1" step="0.1" style="width:70px" />
        <input type="text" id="si-unit-${l.id}" value="pcs" style="width:70px" />
        <button type="submit" class="btn btn-outline">+ Add Item</button>
      </form>` : ''}
    </div>
  `).join('');
}

document.getElementById('create-family-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('new-family-name').value;
  const res = await api('/auth/family/create', { method: 'POST', body: JSON.stringify({ name }) });
  document.getElementById('new-family-name').value = '';
  showToast(`Created group "${res.name}"! Invite code: ${res.inviteCode}`);
  await initApp();
  loadShoppingLists();
});

document.getElementById('join-family-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const inviteCode = document.getElementById('join-family-code').value.trim();
  const res = await api('/auth/family/join', { method: 'POST', body: JSON.stringify({ inviteCode }) });
  document.getElementById('join-family-code').value = '';
  showToast(res.message);
  await initApp();
  loadShoppingLists();
});

document.getElementById('new-list-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/shopping-lists', {
    method: 'POST',
    body: JSON.stringify({
      title: document.getElementById('new-list-title').value,
      listType: document.getElementById('new-list-type').value
    })
  });
  document.getElementById('new-list-title').value = '';
  loadShoppingLists();
});

window.addShopItem = async (e, listId) => {
  e.preventDefault();
  await api(`/shopping-lists/${listId}/items`, {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById(`si-name-${listId}`).value,
      quantity: document.getElementById(`si-qty-${listId}`).value,
      unit: document.getElementById(`si-unit-${listId}`).value
    })
  });
  loadShoppingLists();
};

window.toggleShopItem = async (itemId) => {
  await api(`/shopping-lists/items/${itemId}/toggle`, { method: 'PATCH' });
  loadShoppingLists();
};

window.completeList = async (listId) => {
  const res = await api(`/shopping-lists/${listId}/complete`, { method: 'POST' });
  showToast(`${res.message} (${res.addedToFridge.length} items added)`);
  loadShoppingLists();
};

window.editShoppingList = async (listId, currentTitle, currentType) => {
  const title = prompt('List Title:', currentTitle);
  if (!title) return;
  const listType = prompt('List Type (daily or weekly):', currentType);
  if (!listType) return;
  await api(`/shopping-lists/${listId}`, { method: 'PUT', body: JSON.stringify({ title, listType }) });
  showToast('Shopping list updated');
  loadShoppingLists();
};

window.deleteShoppingList = async (listId) => {
  if (!confirm('Delete this shopping list?')) return;
  await api(`/shopping-lists/${listId}`, { method: 'DELETE' });
  showToast('Shopping list deleted');
  loadShoppingLists();
};

window.deleteShopItem = async (itemId) => {
  await api(`/shopping-lists/items/${itemId}`, { method: 'DELETE' });
  showToast('Item removed');
  loadShoppingLists();
};

// Refrigerator
async function loadFridge() {
  const search = document.getElementById('fridge-search').value;
  const category = document.getElementById('fridge-category-filter').value;
  const items = await api(`/fridge?search=${encodeURIComponent(search)}&category=${encodeURIComponent(category)}`);
  const catAdvice = new Map(catalogs.categories.map(c => [c.name, c.storage_advice]));

  document.getElementById('fridge-items-container').innerHTML = items.map(i => `
    <div class="card">
      <strong>${i.name}</strong> <span class="pill">${i.category}</span>
      <p style="margin:0.4rem 0">${i.quantity} ${i.unit} • <strong>${i.storage_location}</strong></p>
      <p class="muted">Expires: ${i.expiration_date}</p>
      <p class="muted" style="margin:0.4rem 0;font-size:0.78rem">💡 ${catAdvice.get(i.category) || ''}</p>
      <div class="btn-group">
        <button class="btn btn-outline" onclick="useFridgeItem(${i.id}, ${i.quantity}, 'consumed')">Use</button>
        <button class="btn btn-danger" onclick="useFridgeItem(${i.id}, ${i.quantity}, 'wasted')">Wasted</button>
      </div>
    </div>
  `).join('');
}

document.getElementById('fridge-search').addEventListener('input', loadFridge);
document.getElementById('fridge-category-filter').addEventListener('change', loadFridge);

document.getElementById('add-fridge-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/fridge', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('f-name').value,
      category: document.getElementById('f-category').value,
      quantity: document.getElementById('f-qty').value,
      unit: document.getElementById('f-unit').value,
      expirationDate: document.getElementById('f-exp').value,
      storageLocation: document.getElementById('f-loc').value
    })
  });
  e.target.reset();
  loadFridge();
});

window.useFridgeItem = async (id, maxQty, actionType) => {
  const amt = prompt(`Enter quantity ${actionType} (max ${maxQty}):`, maxQty);
  if (!amt || Number(amt) <= 0) return;
  await api(`/fridge/${id}/use`, { method: 'PATCH', body: JSON.stringify({ usedQuantity: Number(amt), actionType }) });
  loadFridge();
};

document.getElementById('parse-receipt-btn').addEventListener('click', async () => {
  const rawText = document.getElementById('receipt-input').value;
  if (!rawText.trim()) return;
  const { items } = await api('/ai/parse-receipt', { method: 'POST', body: JSON.stringify({ rawText }) });
  for (const item of items) {
    await api('/fridge', { method: 'POST', body: JSON.stringify(item) });
  }
  document.getElementById('receipt-input').value = '';
  showToast(`Parsed and added ${items.length} item(s) to your refrigerator!`);
  loadFridge();
});

// Meals & Recipes
async function loadMealsAndRecipes() {
  const [plans, recipes] = await Promise.all([api('/meal-plans'), api('/recipes')]);
  document.getElementById('m-recipe').innerHTML = recipes.map(r => `<option value="${r.id}">${r.title}</option>`).join('');
  document.getElementById('meal-plans-container').innerHTML = plans.map(p => `
    <div class="card">
      <div class="section-header" style="margin-bottom:0.4rem">
        <div>
          <strong>${p.plan_date}</strong> <span class="pill">${p.meal_type}</span>
          <span class="pill ${p.status === 'cooked' ? 'pill-green' : 'pill-orange'}">${p.status}</span>
        </div>
      </div>
      <p style="margin-top:0.4rem">${p.recipe_title || p.custom_title}</p>
      <p class="muted">${p.calories || 0} kcal • ${p.prep_time_mins || 20} mins</p>
      <div class="btn-group">
        <button class="btn btn-outline btn-sm" onclick="toggleMealStatus(${p.id}, '${p.status}')">${p.status === 'cooked' ? 'Mark Planned' : 'Mark Cooked'}</button>
        <button class="btn btn-outline btn-sm" onclick="editMealPlan(${p.id}, '${p.plan_date}', '${p.meal_type}')">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="deleteMealPlan(${p.id})">Delete</button>
      </div>
    </div>
  `).join('');

  document.getElementById('recipes-container').innerHTML = recipes.map(r => `
    <div class="card">
      <div class="section-header" style="margin-bottom:0.5rem">
        <strong>${r.title}</strong>
        <button class="btn btn-outline" onclick="toggleFavorite(${r.id})">${r.is_favorite ? '❤️' : '🤍'}</button>
      </div>
      <p class="muted">${r.description || ''}</p>
      <p style="margin:0.4rem 0;font-size:0.85rem">🔥 ${r.calories} kcal | ⏱️ ${r.prep_time_mins}m</p>
      <details>
        <summary style="cursor:pointer;font-size:0.85rem;color:var(--primary)">View Ingredients & Instructions</summary>
        <ul style="margin:0.5rem 0 0.5rem 1.2rem;font-size:0.85rem">
          ${r.ingredients.map(i => `<li>${i.name}: ${i.quantity} ${i.unit}</li>`).join('')}
        </ul>
        <p style="white-space:pre-line;font-size:0.82rem">${r.instructions}</p>
      </details>
    </div>
  `).join('');
}

document.getElementById('add-meal-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/meal-plans', {
    method: 'POST',
    body: JSON.stringify({
      planDate: document.getElementById('m-date').value,
      mealType: document.getElementById('m-type').value,
      recipeId: Number(document.getElementById('m-recipe').value)
    })
  });
  loadMealsAndRecipes();
});

window.toggleFavorite = async (id) => {
  await api(`/recipes/${id}/favorite`, { method: 'POST' });
  loadMealsAndRecipes();
};

window.toggleMealStatus = async (id, currentStatus) => {
  const nextStatus = currentStatus === 'cooked' ? 'planned' : 'cooked';
  await api(`/meal-plans/${id}`, { method: 'PUT', body: JSON.stringify({ status: nextStatus }) });
  showToast(`Meal marked as ${nextStatus}`);
  loadMealsAndRecipes();
};

window.editMealPlan = async (id, currentDate, currentType) => {
  const planDate = prompt('Date (YYYY-MM-DD):', currentDate);
  if (!planDate) return;
  const mealType = prompt('Meal type (breakfast, lunch, dinner, snack):', currentType);
  if (!mealType) return;
  await api(`/meal-plans/${id}`, { method: 'PUT', body: JSON.stringify({ planDate, mealType }) });
  showToast('Meal plan updated');
  loadMealsAndRecipes();
};

window.deleteMealPlan = async (id) => {
  if (!confirm('Delete this meal plan?')) return;
  await api(`/meal-plans/${id}`, { method: 'DELETE' });
  showToast('Meal plan deleted');
  loadMealsAndRecipes();
};

document.getElementById('auto-shop-btn').addEventListener('click', async () => {
  const res = await api('/meal-plans/auto-shopping-list', { method: 'POST' });
  showToast(res.message);
});

// AI Suggestions
async function loadAISuggestions() {
  const diet = document.getElementById('ai-diet').value;
  const maxCalories = document.getElementById('ai-calories').value || null;
  const allergies = document.getElementById('ai-allergies').value.split(',').map(s => s.trim()).filter(Boolean);

  const suggestions = await api('/ai/suggestions', {
    method: 'POST',
    body: JSON.stringify({ diet, maxCalories, allergies })
  });

  document.getElementById('ai-suggestions-container').innerHTML = suggestions.map(s => `
    <div class="card">
      <div class="section-header" style="margin-bottom:0.5rem">
        <div>
          <strong>${s.title}</strong>
          <span class="pill pill-green">Overall: ${s.scores.overall}%</span>
          <span class="pill">Feasibility: ${s.scores.feasibility}%</span>
          <span class="pill pill-orange">Waste Reduction: ${s.scores.wasteReduction}%</span>
        </div>
        <span class="muted">${s.nutrition.calories} kcal (${s.nutrition.source})</span>
      </div>
      <p>${s.description}</p>
      <p style="margin-top:0.5rem;font-size:0.85rem">
        <strong>✅ Available in Fridge:</strong> ${s.availableIngredients.map(i => `${i.name}${i.expiringSoon ? ' (Expiring Soon!)' : ''}`).join(', ') || 'None'}
      </p>
      <p style="margin-top:0.25rem;font-size:0.85rem">
        <strong>🛒 Missing Ingredients:</strong> ${s.missingIngredients.map(i => `${i.name} (${i.quantity} ${i.unit})`).join(', ') || 'None — Ready to cook!'}
      </p>
    </div>
  `).join('');
}

document.getElementById('ai-filter-form').addEventListener('submit', (e) => {
  e.preventDefault();
  loadAISuggestions();
});

document.getElementById('run-eval-btn').addEventListener('click', async () => {
  const report = await api('/ai/evaluate');
  const el = document.getElementById('ai-eval-container');
  el.classList.remove('hidden');
  el.innerHTML = `
    <h3>📊 Qualitative AI Evaluation Report</h3>
    <p class="muted">Nutrition Source: ${report.nutritionDataSource}</p>
    <table class="data-table">
      <thead><tr><th>Scenario</th><th>Top Dish</th><th>Feasibility</th><th>Waste Reduction</th><th>Hallucination Check</th></tr></thead>
      <tbody>
        ${report.scenarios.map(s => `
          <tr>
            <td>${s.scenario}</td>
            <td>${s.topDish}</td>
            <td>${s.metrics?.feasibility || '-'}</td>
            <td>${s.metrics?.wasteReduction || '-'}</td>
            <td>${s.metrics?.hallucinationCheck || '-'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
});

// Reports
async function loadReports() {
  const data = await api('/reports/summary');
  document.getElementById('reports-summary').innerHTML = data.byAction.map(a => `
    <div class="card">
      <strong style="text-transform:uppercase">${a.action_type}</strong>
      <h2 style="margin:0.5rem 0">${a.count} events</h2>
      <p class="muted">Total Quantity: ${a.total_qty}</p>
    </div>
  `).join('');

  document.getElementById('reports-logs-body').innerHTML = data.recentLogs.map(l => `
    <tr>
      <td>${l.logged_at.split('T')[0]}</td>
      <td>${l.item_name}</td>
      <td>${l.category}</td>
      <td>${l.quantity} ${l.unit}</td>
      <td><span class="pill">${l.action_type}</span></td>
    </tr>
  `).join('');
}

// Admin
async function loadAdmin() {
  const [users, metrics, families] = await Promise.all([
    api('/admin/users'),
    api('/admin/metrics'),
    api('/admin/families')
  ]);
  document.getElementById('admin-metrics').innerHTML = `
    <div class="card"><strong>Total Requests</strong><h2>${metrics.totalRequests}</h2></div>
    <div class="card"><strong>Avg Response Time</strong><h2>${metrics.avgResponseTimeMs} ms</h2></div>
    <div class="card"><strong>Server Errors (5xx)</strong><h2>${metrics.errors}</h2></div>
  `;
  document.getElementById('admin-users-body').innerHTML = users.map(u => {
    const prefs = u.preferences || {};
    const prefText = `${prefs.diet || 'balanced'}${prefs.maxCalories ? `, ≤${prefs.maxCalories}kcal` : ''}${prefs.allergies?.length ? `, no ${prefs.allergies.join('/')}` : ''}`;
    return `
    <tr>
      <td>${u.id}</td><td>${u.name}</td><td>${u.email}</td><td><span class="pill">${u.role}</span></td>
      <td><span class="pill ${u.is_locked ? 'pill-red' : 'pill-green'}">${u.is_locked ? 'Locked' : 'Active'}</span></td>
      <td><span class="muted">${prefText}</span></td>
      <td>
        <div class="btn-group" style="margin-top:0">
          <button class="btn btn-outline btn-sm" onclick='editUser(${u.id}, ${JSON.stringify(u.name)}, ${JSON.stringify(u.email)}, ${JSON.stringify(u.role)}, ${JSON.stringify(prefs)})'>Edit</button>
          ${u.id !== currentUser.id ? `<button class="btn btn-outline btn-sm" onclick="toggleLockUser(${u.id})">${u.is_locked ? 'Unlock' : 'Lock'}</button>` : ''}
          ${u.id !== currentUser.id ? `<button class="btn btn-danger btn-sm" onclick="deleteUser(${u.id})">Delete</button>` : ''}
        </div>
      </td>
    </tr>`;
  }).join('');
  document.getElementById('admin-families-body').innerHTML = families.map(f => `
    <tr>
      <td>${f.id}</td>
      <td><strong>${f.name}</strong></td>
      <td><code>${f.invite_code}</code></td>
      <td>${f.members || 'No members'} (${f.member_count})</td>
      <td>
        <div class="btn-group" style="margin-top:0">
          <button class="btn btn-outline btn-sm" onclick="editFamily(${f.id}, '${f.name.replace(/'/g, "\\'")}', '${f.invite_code}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteFamily(${f.id})">Delete</button>
        </div>
      </td>
    </tr>
  `).join('');
}

document.getElementById('admin-add-family-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/admin/families', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('af-name').value,
      inviteCode: document.getElementById('af-code').value
    })
  });
  e.target.reset();
  showToast('Family group created');
  loadAdmin();
});

window.editFamily = async (id, currentName, currentCode) => {
  const name = prompt('Group Name:', currentName);
  if (!name) return;
  const inviteCode = prompt('Invite Code:', currentCode);
  if (!inviteCode) return;
  await api(`/admin/families/${id}`, { method: 'PUT', body: JSON.stringify({ name, inviteCode }) });
  showToast('Family group updated');
  loadAdmin();
};

window.deleteFamily = async (id) => {
  if (!confirm('Delete this family group?')) return;
  await api(`/admin/families/${id}`, { method: 'DELETE' });
  showToast('Family group deleted');
  loadAdmin();
};

document.getElementById('admin-add-user-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('au-name').value,
      email: document.getElementById('au-email').value,
      role: document.getElementById('au-role').value
    })
  });
  e.target.reset();
  loadAdmin();
});

window.editUser = async (id, currentName, currentEmail, currentRole, currentPrefs = {}) => {
  const name = prompt('Full Name:', currentName);
  if (!name) return;
  const email = prompt('Email:', currentEmail);
  if (!email) return;
  const role = prompt('Role (homemaker, family_member, admin):', currentRole);
  if (!role) return;
  const diet = prompt('Diet (balanced, high-protein, low-carb, vegetarian):', currentPrefs.diet || 'balanced');
  const maxCalStr = prompt('Max Calories (leave blank for none):', currentPrefs.maxCalories || '');
  const allergiesStr = prompt('Allergies (comma-separated):', (currentPrefs.allergies || []).join(', '));
  const preferences = {
    diet: diet || 'balanced',
    maxCalories: maxCalStr ? Number(maxCalStr) : null,
    allergies: (allergiesStr || '').split(',').map(s => s.trim()).filter(Boolean)
  };
  await api(`/admin/users/${id}`, { method: 'PUT', body: JSON.stringify({ name, email, role, preferences }) });
  showToast('User & preferences updated');
  loadAdmin();
};

window.toggleLockUser = async (id) => {
  const res = await api(`/admin/users/${id}/lock`, { method: 'PATCH' });
  showToast(res.message);
  loadAdmin();
};

window.deleteUser = async (id) => {
  if (!confirm('Delete this user?')) return;
  await api(`/admin/users/${id}`, { method: 'DELETE' });
  showToast('User deleted');
  loadAdmin();
};

initApp();
