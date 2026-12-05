'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  ShoppingCart,
  Refrigerator,
  Sparkles,
  CalendarDays,
  AlertTriangle,
  LogOut,
  Plus,
  Trash2,
  CheckCircle2,
  Circle,
  Utensils,
  RefreshCw,
  UserRound,
  Pencil,
} from 'lucide-react';

interface User {
  id: string;
  email: string;
  name: string;
  allergies: string;
  diet: string;
  role: string;
  household?: { id: string; name: string; inviteCode?: string } | null;
}

interface ShoppingItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  category: string;
  isPurchased: boolean;
}

interface ShoppingList {
  id: string;
  name: string;
  items: ShoppingItem[];
}

interface InventoryItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  category: string;
  location: string;
  expiryDate: string | null;
}

interface MissingIngredient {
  name: string;
  needed: number;
  available: number;
  missing: number;
  unit: string;
  uncertainUnit?: boolean;
}

interface AiRecipe {
  title: string;
  description: string;
  ingredients: { name: string; quantity: number; unit: string }[];
  steps: string[];
  source: 'gemini' | 'mock';
  allergyWarning?: string;
  missingIngredients: MissingIngredient[];
}

interface MealPlan {
  id: string;
  date: string;
  mealType: string;
  recipeTitle: string;
}

type Tab = 'overview' | 'shopping' | 'inventory' | 'ai' | 'planner' | 'profile';

export default function HomePage() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('overview');

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [allergies, setAllergies] = useState('');
  const [diet, setDiet] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [authError, setAuthError] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileAllergies, setProfileAllergies] = useState('');
  const [profileDiet, setProfileDiet] = useState('');
  const [profileError, setProfileError] = useState('');

  // App data
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [activeListId, setActiveListId] = useState('');
  const [newListName, setNewListName] = useState('');
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [expiringSoon, setExpiringSoon] = useState<InventoryItem[]>([]);
  const [mealPlans, setMealPlans] = useState<MealPlan[]>([]);

  // Shopping form
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemUnit, setNewItemUnit] = useState('pcs');
  const [newItemCategory, setNewItemCategory] = useState('General');

  // Inventory form
  const [invName, setInvName] = useState('');
  const [invQty, setInvQty] = useState('1');
  const [invUnit, setInvUnit] = useState('pcs');
  const [invCategory, setInvCategory] = useState('General');
  const [invLocation, setInvLocation] = useState('Fridge');
  const [invExpiry, setInvExpiry] = useState('');
  const [invSearch, setInvSearch] = useState('');
  const [invLocationFilter, setInvLocationFilter] = useState('');
  const [invCategoryFilter, setInvCategoryFilter] = useState('');
  const [invExpiryFilter, setInvExpiryFilter] = useState('');

  // AI Recipes
  const [aiRecipes, setAiRecipes] = useState<AiRecipe[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [toast, setToast] = useState('');

  // Meal Plan form
  const [planDate, setPlanDate] = useState('');
  const [planMealType, setPlanMealType] = useState('Dinner');
  const [planRecipe, setPlanRecipe] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const loadData = useCallback(async () => {
    const [shopRes, invRes, planRes] = await Promise.all([
      fetch('/api/shopping'),
      fetch('/api/inventory'),
      fetch('/api/meal-plans'),
    ]);
    if (shopRes.ok) {
      const d = await shopRes.json();
      setLists(d.lists || []);
      setActiveListId((current) => d.lists?.some((list: ShoppingList) => list.id === current) ? current : (d.lists?.[0]?.id || ''));
    }
    if (invRes.ok) {
      const d = await invRes.json();
      setInventory(d.items || []);
      setExpiringSoon(d.expiringSoon || []);
    }
    if (planRes.ok) {
      const d = await planRes.json();
      setMealPlans(d.plans || []);
    }
  }, []);

  useEffect(() => {
    fetch('/api/auth')
      .then((r) => r.json())
      .then((d) => {
        setPlanDate(new Date().toISOString().split('T')[0]);
        setUser(d.user);
        if (d.user) {
          setProfileName(d.user.name);
          setProfileAllergies(d.user.allergies);
          setProfileDiet(d.user.diet);
        }
        if (d.user) loadData();
      })
      .finally(() => setLoading(false));
  }, [loadData]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: authMode,
        email,
        password,
        name,
        allergies,
        diet,
        householdName,
        inviteCode: inviteCode || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || 'Authentication failed');
      return;
    }
    const me = await fetch('/api/auth').then((r) => r.json());
    setUser(me.user);
    setProfileName(me.user.name);
    setProfileAllergies(me.user.allergies);
    setProfileDiet(me.user.diet);
    loadData();
  };

  const handleLogout = async () => {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    setUser(null);
  };

  const handleAddShoppingItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeList = lists.find((list) => list.id === activeListId) || lists[0];
    if (!activeList || !newItemName.trim()) return;
    const res = await fetch('/api/shopping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        listId: activeList.id,
        name: newItemName,
        quantity: Number(newItemQty),
        unit: newItemUnit,
        category: newItemCategory,
      }),
    });
    if (res.ok) {
      setNewItemName('');
      setNewItemQty('1');
      loadData();
      showToast('Added to shopping list');
    }
  };

  const handleCreateShoppingList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    const res = await fetch('/api/shopping', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'list', name: newListName }),
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Could not create list'); return; }
    setNewListName('');
    setActiveListId(data.list.id);
    await loadData();
    showToast('Shopping list created');
  };

  const handleEditShoppingItem = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const res = await fetch('/api/shopping', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: form.get('itemId'), name: form.get('name'), quantity: Number(form.get('quantity')), unit: form.get('unit'), category: form.get('category') }),
    });
    if (res.ok) { await loadData(); showToast('Shopping item updated'); }
    else { const data = await res.json(); showToast(data.error || 'Could not update item'); }
  };

  const togglePurchased = async (item: ShoppingItem) => {
    const res = await fetch('/api/shopping', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: item.id, isPurchased: !item.isPurchased }),
    });
    if (res.ok) {
      const data = await res.json();
      await loadData();
      if (data.inventoryUpdated) showToast(`${item.name} added to pantry`);
    }
  };

  const deleteShoppingItem = async (itemId: string) => {
    await fetch(`/api/shopping?itemId=${itemId}`, { method: 'DELETE' });
    loadData();
  };

  const handleAddInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invName.trim()) return;
    const res = await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: invName,
        quantity: Number(invQty),
        unit: invUnit,
        category: invCategory,
        location: invLocation,
        expiryDate: invExpiry || null,
      }),
    });
    if (res.ok) {
      setInvName('');
      setInvQty('1');
      setInvExpiry('');
      loadData();
      showToast('Added to inventory');
    }
  };

  const handleEditInventoryItem = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const res = await fetch('/api/inventory', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: form.get('id'), name: form.get('name'), quantity: Number(form.get('quantity')), unit: form.get('unit'), category: form.get('category'), location: form.get('location'), expiryDate: form.get('expiryDate') || null }),
    });
    if (res.ok) { await loadData(); showToast('Inventory item updated'); }
    else { const data = await res.json(); showToast(data.error || 'Could not update item'); }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    const res = await fetch('/api/auth', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_profile', name: profileName, allergies: profileAllergies, diet: profileDiet }),
    });
    const data = await res.json();
    if (!res.ok) { setProfileError(data.error || 'Could not save your profile.'); return; }
    const me = await fetch('/api/auth').then((response) => response.json());
    setUser(me.user);
    showToast('Profile saved');
  };

  const handleUseInventoryItem = async (item: InventoryItem) => {
    const used = Math.min(1, item.quantity);
    if (used <= 0) return;
    const res = await fetch('/api/inventory', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id, usedQuantity: used }),
    });
    if (res.ok) {
      loadData();
      showToast(`Used ${used} ${item.unit} of ${item.name}`);
    }
  };

  const deleteInventoryItem = async (id: string) => {
    await fetch(`/api/inventory?id=${id}`, { method: 'DELETE' });
    loadData();
  };

  const fetchAiRecipes = async (simulateError = false) => {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai-recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ simulateError }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError(data.error || 'AI service unavailable');
      } else {
        setAiRecipes(data.recipes || []);
        setAiError(data.message || '');
      }
    } catch {
      setAiError('Network error while contacting AI service.');
    } finally {
      setAiLoading(false);
    }
  };

  const addMissingToShopping = async (missing: MissingIngredient[]) => {
    const activeList = lists.find((list) => list.id === activeListId) || lists[0];
    if (!activeList || missing.length === 0) return;
    const review = missing.map((item) => `${item.name}: ${item.missing} ${item.unit}${item.uncertainUnit ? ' (unit needs checking)' : ''}`).join('\n');
    if (!window.confirm(`Review these missing ingredients before adding them to ${activeList.name}:\n\n${review}\n\nAdd them to the list?`)) return;
    const res = await fetch('/api/shopping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        listId: activeList.id,
        items: missing.map((m) => ({
          name: m.name,
          quantity: m.missing,
          unit: m.unit,
          category: 'Recipe Missing',
        })),
      }),
    });
    if (res.ok) {
      loadData();
      showToast(`Added ${missing.length} missing ingredient(s) to ${activeList.name}`);
    }
  };

  const handleAddMealPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planRecipe.trim()) return;
    const res = await fetch('/api/meal-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: planDate,
        mealType: planMealType,
        recipeTitle: planRecipe,
      }),
    });
    if (res.ok) {
      setPlanRecipe('');
      loadData();
      showToast('Meal plan saved');
    }
  };

  const deleteMealPlan = async (id: string) => {
    await fetch(`/api/meal-plans?id=${id}`, { method: 'DELETE' });
    loadData();
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        Loading Smart Grocery & Meal Planner...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-start justify-center overflow-y-auto bg-gradient-to-br from-emerald-50 to-slate-100 p-4 py-8 md:items-center">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-8">
          <div className="flex items-center gap-2 text-emerald-600 font-bold text-xl mb-2">
            <ShoppingCart className="w-6 h-6" />
            Smart Grocery & Meal Planner
          </div>
          <p className="text-sm text-slate-500 mb-6">
            IT4490 Demo — Shared lists, expiry tracking & AI recipe suggestions
          </p>

          <div className="flex gap-2 mb-6 bg-slate-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition ${
                authMode === 'login' ? 'bg-white shadow text-slate-900' : 'text-slate-500'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition ${
                authMode === 'register' ? 'bg-white shadow text-slate-900' : 'text-slate-500'
              }`}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            {authMode === 'register' && (
              <>
                <input
                  type="text"
                  placeholder="Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Household Name (or leave blank)"
                  value={householdName}
                  onChange={(e) => setHouseholdName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Invite Code (optional, e.g. FAM-18CHARCODE)"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
                <label htmlFor="allergies" className="block text-xs font-medium text-slate-700">
                  Allergies (optional; separate multiple items with commas)
                </label>
                <input
                  id="allergies"
                  type="text"
                  placeholder="e.g. peanuts, milk"
                  value={allergies}
                  onChange={(e) => setAllergies(e.target.value)}
                  maxLength={300}
                  aria-describedby="allergies-help"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
                <p id="allergies-help" className="-mt-3 text-xs text-slate-500">
                  Recipe filtering checks ingredient text; always verify product labels.
                </p>
                <label htmlFor="diet" className="block text-xs font-medium text-slate-700">
                  Dietary preference (optional)
                </label>
                <input
                  id="diet"
                  type="text"
                  placeholder="e.g. vegetarian, vegan, or none"
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  maxLength={80}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </>
            )}
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            {authError && <p className="text-xs text-red-600">{authError}</p>}
            <button
              type="submit"
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg text-sm transition"
            >
              {authMode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

        </div>
      </div>
    );
  }

  const expiringItemIds = new Set(expiringSoon.map((item) => item.id));
  const filteredInventory = inventory.filter((item) => {
    const matchesSearch = item.name.toLowerCase().includes(invSearch.toLowerCase());
    const matchesLocation = !invLocationFilter || item.location === invLocationFilter;
    const matchesCategory = !invCategoryFilter || item.category === invCategoryFilter;
    const matchesExpiry = !invExpiryFilter || (invExpiryFilter === 'soon' ? expiringItemIds.has(item.id) : item.expiryDate === null);
    return matchesSearch && matchesLocation && matchesCategory && matchesExpiry;
  });
  const activeShoppingList = lists.find((list) => list.id === activeListId) || lists[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-lg shadow-lg text-sm">
          {toast}
        </div>
      )}

      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 font-bold text-emerald-700 text-lg">
              <ShoppingCart className="w-5 h-5" />
              Smart Grocery
            </div>
            <div className="text-xs text-slate-500">
              {user.household?.name}
              {user.role === 'OWNER' && user.household?.inviteCode && (
                <> • Invite: <span className="font-mono">{user.household.inviteCode}</span></>
              )}
              {user.role === 'MEMBER' && <> • Household member</>}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-slate-600 hidden sm:inline">
              Hi, <strong>{user.name}</strong>
              {user.allergies ? ` (Allergy: ${user.allergies})` : ''}
            </span>
            <button
              onClick={handleLogout}
              className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100"
            >
              <LogOut className="w-3.5 h-3.5" /> Logout
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-5xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview', icon: AlertTriangle },
            { id: 'shopping', label: 'Shopping List', icon: ShoppingCart },
            { id: 'inventory', label: 'Inventory', icon: Refrigerator },
            { id: 'ai', label: 'AI Recipes', icon: Sparkles },
            { id: 'planner', label: 'Meal Planner', icon: CalendarDays },
            { id: 'profile', label: 'Profile', icon: UserRound },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as Tab)}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition ${
                  tab === t.id
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6">
        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white p-4 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">Shopping Items</div>
                <div className="text-2xl font-bold mt-1">
                  {activeShoppingList?.items.filter((i) => !i.isPurchased).length || 0} pending
                </div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">Inventory Items</div>
                <div className="text-2xl font-bold mt-1">{inventory.length} in stock</div>
              </div>
              <div className="bg-amber-50 p-4 rounded-xl border border-amber-200">
                <div className="text-xs text-amber-700 font-medium">Expiring in ≤ 3 Days</div>
                <div className="text-2xl font-bold text-amber-900 mt-1">{expiringSoon.length} items</div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="font-semibold text-base flex items-center gap-2 mb-3">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Expiration Reminders (FR-12)
              </h2>
              {expiringSoon.length === 0 ? (
                <p className="text-sm text-slate-500">No items expiring within the next 3 days.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {expiringSoon.map((item) => (
                    <li key={item.id} className="py-2.5 flex items-center justify-between text-sm">
                      <div>
                        <span className="font-medium">{item.name}</span>{' '}
                        <span className="text-slate-500">
                          ({item.quantity} {item.unit} • {item.location})
                        </span>
                      </div>
                      <span className="text-xs px-2 py-1 rounded-full bg-amber-100 text-amber-800 font-medium">
                        Expires {new Date(item.expiryDate!).toLocaleDateString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* SHOPPING LIST TAB */}
        {tab === 'shopping' && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold text-lg">Shopping Lists</h2>
              {lists.length > 0 && (
                <label className="text-sm text-slate-600">Current list
                  <select value={activeShoppingList?.id || ''} onChange={(e) => setActiveListId(e.target.value)} className="ml-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900">
                    {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            <form onSubmit={handleCreateShoppingList} className="flex flex-wrap gap-2">
              <input value={newListName} onChange={(e) => setNewListName(e.target.value)} required maxLength={80} placeholder="New list name" className="min-w-[180px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <button className="flex items-center gap-1 rounded-lg border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50"><Plus className="h-4 w-4" />Create list</button>
            </form>
            <form onSubmit={handleAddShoppingItem} className="flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Item name (e.g. Milk)"
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                className="flex-1 min-w-[160px] px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={newItemQty}
                onChange={(e) => setNewItemQty(e.target.value)}
                className="w-20 px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Unit"
                value={newItemUnit}
                onChange={(e) => setNewItemUnit(e.target.value)}
                className="w-24 px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Category"
                value={newItemCategory}
                onChange={(e) => setNewItemCategory(e.target.value)}
                className="w-28 px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <button
                type="submit"
                className="flex items-center gap-1 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </form>

            <ul className="divide-y divide-slate-100">
              {activeShoppingList?.items.map((item) => (
                <li key={item.id} className="py-3 flex items-center justify-between">
                  <button
                    onClick={() => togglePurchased(item)}
                    className="flex items-center gap-3 text-left"
                  >
                    {item.isPurchased ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    ) : (
                      <Circle className="w-5 h-5 text-slate-300" />
                    )}
                    <span className={item.isPurchased ? 'line-through text-slate-400' : 'font-medium'}>
                      {item.name}
                    </span>
                    <span className="text-xs text-slate-500">
                      {item.quantity} {item.unit}
                    </span>
                  </button>
                  <button
                    onClick={() => deleteShoppingItem(item.id)}
                    className="text-slate-400 hover:text-red-600 p-1"
                    aria-label={`Delete ${item.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <details className="relative">
                    <summary className="list-none cursor-pointer text-slate-500 hover:text-emerald-700 p-1" aria-label={`Edit ${item.name}`}>
                      <Pencil className="w-4 h-4" />
                    </summary>
                    <form onSubmit={handleEditShoppingItem} className="absolute right-0 z-20 mt-2 grid w-64 gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                      <input type="hidden" name="itemId" value={item.id} />
                      <label className="text-xs text-slate-600">Name<input name="name" defaultValue={item.name} required maxLength={120} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-xs text-slate-600">Quantity<input name="quantity" type="number" min="0.01" step="0.1" defaultValue={item.quantity} required className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                        <label className="text-xs text-slate-600">Unit<input name="unit" defaultValue={item.unit} required maxLength={24} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                      </div>
                      <label className="text-xs text-slate-600">Category<input name="category" defaultValue={item.category} required maxLength={40} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                      <button className="rounded bg-emerald-600 px-3 py-2 text-xs font-medium text-white">Save changes</button>
                    </form>
                  </details>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500">Marking an item purchased adds its quantity to pantry inventory once.</p>
          </div>
        )}

        {/* INVENTORY TAB */}
        {tab === 'inventory' && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-lg">Food Inventory</h2>
              <input
                type="text"
                placeholder="Search inventory..."
                value={invSearch}
                onChange={(e) => setInvSearch(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select value={invCategoryFilter} onChange={(e) => setInvCategoryFilter(e.target.value)} aria-label="Filter by category" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="">All categories</option>
                {[...new Set(inventory.map((item) => item.category))].sort().map((category) => <option key={category}>{category}</option>)}
              </select>
              <select value={invLocationFilter} onChange={(e) => setInvLocationFilter(e.target.value)} aria-label="Filter by storage location" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="">All locations</option>
                {[...new Set(inventory.map((item) => item.location))].sort().map((location) => <option key={location}>{location}</option>)}
              </select>
              <select value={invExpiryFilter} onChange={(e) => setInvExpiryFilter(e.target.value)} aria-label="Filter by expiry date" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="">All expiry dates</option><option value="soon">Expiring within 3 days</option><option value="none">No expiry date</option>
              </select>
            </div>

            <form onSubmit={handleAddInventory} className="grid grid-cols-2 sm:grid-cols-7 gap-2">
              <input
                type="text"
                placeholder="Food name"
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                className="col-span-2 px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="number"
                step="0.1"
                min="0"
                value={invQty}
                onChange={(e) => setInvQty(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Unit"
                value={invUnit}
                onChange={(e) => setInvUnit(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Category"
                value={invCategory}
                onChange={(e) => setInvCategory(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <select
                value={invLocation}
                onChange={(e) => setInvLocation(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                <option>Fridge</option>
                <option>Freezer</option>
                <option>Pantry</option>
              </select>
              <input
                type="date"
                value={invExpiry}
                onChange={(e) => setInvExpiry(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <button
                type="submit"
                className="col-span-2 sm:col-span-7 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700"
              >
                + Add to Inventory
              </button>
            </form>

            <ul className="divide-y divide-slate-100">
              {filteredInventory.map((item) => (
                <li key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">
                      {item.name}{' '}
                      <span className="text-sm text-slate-500">
                        — {item.quantity} {item.unit}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {item.category} · {item.location}
                      {item.expiryDate
                        ? ` • Expires ${new Date(item.expiryDate).toLocaleDateString()}`
                        : ' • No expiry date'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleUseInventoryItem(item)}
                      disabled={item.quantity <= 0}
                      className="text-xs px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 disabled:opacity-40"
                    >
                      Use 1
                    </button>
                    <button
                      onClick={() => deleteInventoryItem(item.id)}
                      className="text-slate-400 hover:text-red-600 p-1"
                      aria-label={`Delete ${item.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <details className="relative">
                      <summary className="list-none cursor-pointer text-slate-500 hover:text-emerald-700 p-1" aria-label={`Edit ${item.name}`}>
                        <Pencil className="w-4 h-4" />
                      </summary>
                      <form onSubmit={handleEditInventoryItem} className="absolute right-0 z-20 mt-2 grid w-64 gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                        <input type="hidden" name="id" value={item.id} />
                        <label className="text-xs text-slate-600">Name<input name="name" defaultValue={item.name} required maxLength={120} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="text-xs text-slate-600">Quantity<input name="quantity" type="number" min="0" step="0.1" defaultValue={item.quantity} required className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                          <label className="text-xs text-slate-600">Unit<input name="unit" defaultValue={item.unit} required maxLength={24} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                        </div>
                        <label className="text-xs text-slate-600">Category<input name="category" defaultValue={item.category} required maxLength={40} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                        <label className="text-xs text-slate-600">Location<input name="location" defaultValue={item.location} required maxLength={40} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                        <label className="text-xs text-slate-600">Expiry date<input name="expiryDate" type="date" defaultValue={item.expiryDate ? item.expiryDate.slice(0, 10) : ''} className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" /></label>
                        <button className="rounded bg-emerald-600 px-3 py-2 text-xs font-medium text-white">Save changes</button>
                      </form>
                    </details>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* AI RECIPES TAB */}
        {tab === 'ai' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-lg flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-emerald-600" />
                  AI Recipe Suggestions (FR-15 to FR-18)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Uses your current inventory & allergies ({user.allergies || 'none'}). Missing
                  ingredients are verified deterministically.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => fetchAiRecipes(false)}
                  disabled={aiLoading}
                  className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${aiLoading ? 'animate-spin' : ''}`} />
                  {aiLoading ? 'Generating...' : 'Suggest Recipes'}
                </button>
                <button
                  onClick={() => fetchAiRecipes(true)}
                  disabled={aiLoading}
                  className="px-3 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs hover:bg-slate-100"
                >
                  Test AI Timeout
                </button>
              </div>
            </div>

            {aiError && (
              <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-xl text-sm flex items-center justify-between">
                <span>{aiError}</span>
                <button
                  onClick={() => fetchAiRecipes(false)}
                  className="px-3 py-1 bg-red-600 text-white rounded-lg text-xs"
                >
                  Retry
                </button>
              </div>
            )}

            {aiRecipes.length === 0 && !aiLoading && !aiError && (
              <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-xl p-4">No recipe suggestions yet. Choose Suggest Recipes to get started.</p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {aiRecipes.map((r, idx) => (
                <div key={idx} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-base flex items-center gap-1.5">
                      <Utensils className="w-4 h-4 text-emerald-600" />
                      {r.title}
                    </h3>
                    <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                      {r.source}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{r.description}</p>
                  {r.allergyWarning && (
                    <div className="text-xs bg-red-50 text-red-700 p-2 rounded border border-red-200">
                      {r.allergyWarning}
                    </div>
                  )}

                  <div>
                    <div className="text-xs font-semibold text-slate-700 mb-1">Ingredients:</div>
                    <ul className="text-xs text-slate-600 space-y-0.5">
                      {r.ingredients.map((ing, i) => (
                        <li key={i}>
                          • {ing.name}: {ing.quantity} {ing.unit}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {r.missingIngredients.length > 0 ? (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                      <div className="text-xs font-semibold text-amber-900">
                        Missing Ingredients ({r.missingIngredients.length}):
                      </div>
                      <ul className="text-xs text-amber-800 space-y-0.5">
                        {r.missingIngredients.map((m, i) => (
                          <li key={i}>
                            • {m.name}: need {m.missing} {m.unit} (in stock: {m.available})
                          </li>
                        ))}
                      </ul>
                      <button
                        onClick={() => addMissingToShopping(r.missingIngredients)}
                        className="w-full py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-medium"
                      >
                        + Add Missing to Shopping List
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs text-emerald-700 bg-emerald-50 p-2 rounded">
                      All ingredients available in inventory!
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MEAL PLANNER TAB */}
        {tab === 'planner' && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-semibold text-lg">Meal Planner (FR-19)</h2>
            <form onSubmit={handleAddMealPlan} className="flex flex-wrap gap-2">
              <input
                type="date"
                value={planDate}
                onChange={(e) => setPlanDate(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <select
                value={planMealType}
                onChange={(e) => setPlanMealType(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                <option>Breakfast</option>
                <option>Lunch</option>
                <option>Dinner</option>
              </select>
              <input
                type="text"
                placeholder="Recipe or meal name"
                value={planRecipe}
                onChange={(e) => setPlanRecipe(e.target.value)}
                className="flex-1 min-w-[180px] px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700"
              >
                + Add Meal
              </button>
            </form>

            <ul className="divide-y divide-slate-100">
              {mealPlans.map((p) => (
                <li key={p.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-medium">{p.recipeTitle}</span>
                    <span className="text-xs text-slate-500 ml-2">
                      {new Date(p.date).toLocaleDateString()} • {p.mealType}
                    </span>
                  </div>
                  <button
                    onClick={() => deleteMealPlan(p.id)}
                    className="text-slate-400 hover:text-red-600 p-1"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {tab === 'profile' && (
          <section className="max-w-2xl rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><UserRound className="h-5 w-5 text-emerald-600" />Profile and food preferences</h2>
            <p className="mb-5 text-sm text-slate-500">Your allergy and diet preferences are used when requesting recipe suggestions.</p>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <label className="block text-sm font-medium">Name<input value={profileName} onChange={(e) => setProfileName(e.target.value)} required maxLength={80} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label>
              <label className="block text-sm font-medium">Allergies<input value={profileAllergies} onChange={(e) => setProfileAllergies(e.target.value)} maxLength={300} placeholder="Separate multiple items with commas" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label>
              <label className="block text-sm font-medium">Diet preference<input value={profileDiet} onChange={(e) => setProfileDiet(e.target.value)} maxLength={80} placeholder="For example, vegetarian" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label>
              {profileError && <p role="alert" className="text-sm text-red-700">{profileError}</p>}
              <button className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700">Save profile</button>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}
