const API = '/api';
let token = localStorage.getItem('fp_token') || null;
let currentUser = null;
let catalogs = { categories: [], units: [] };
let latestAISuggestions = [];
let availableMealRecipes = [];
let adminSelectedFamilyId = null;
let tabBeforeAccount = 'dashboard';

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function formatQuantity(value) {
  const quantity = Number(value);
  return Number.isInteger(quantity) ? String(quantity) : String(Number(quantity.toFixed(3)));
}

const customSelectControls = new WeakMap();
let openCustomSelectControl = null;
let customSelectMenuId = 0;

function refreshCustomSelect(select) {
  const control = customSelectControls.get(select);
  if (!control) return;

  const selectedOption = select.selectedOptions[0];
  control.label.textContent = selectedOption?.textContent || 'Select an option';
  control.trigger.disabled = select.disabled;
  control.menu.setAttribute('aria-label', `Choose ${select.getAttribute('aria-label') || 'an option'}`);
  control.menu.replaceChildren();

  for (const option of select.options) {
    const optionButton = document.createElement('button');
    optionButton.type = 'button';
    optionButton.className = 'custom-select-option';
    optionButton.setAttribute('role', 'menuitemradio');
    optionButton.setAttribute('aria-checked', String(option.selected));
    optionButton.disabled = option.disabled;
    optionButton.textContent = option.textContent;
    optionButton.addEventListener('click', () => {
      if (select.disabled || option.disabled) return;
      if (select.value !== option.value) {
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      refreshCustomSelect(select);
      closeCustomSelectMenu();
      if (control.trigger.isConnected) control.trigger.focus();
    });
    control.menu.appendChild(optionButton);
  }
}

function enhanceCustomSelect(select) {
  if (customSelectControls.has(select)) {
    refreshCustomSelect(select);
    return;
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'custom-select-control';
  select.classList.forEach(className => wrapper.classList.add(className));
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'custom-select-trigger';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', select.getAttribute('aria-label') || select.id.replaceAll('-', ' ') || 'Choose an option');
  const label = document.createElement('span');
  const chevron = document.createElement('span');
  chevron.className = 'custom-select-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  trigger.append(label, chevron);

  const menu = document.createElement('div');
  menu.id = `custom-select-menu-${++customSelectMenuId}`;
  menu.className = 'custom-select-menu hidden';
  menu.setAttribute('role', 'menu');
  trigger.setAttribute('aria-controls', menu.id);
  const control = { wrapper, trigger, label, menu };
  customSelectControls.set(select, control);

  select.parentNode.insertBefore(wrapper, select);
  wrapper.append(trigger, menu, select);
  select.classList.add('custom-select-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.addEventListener('change', () => refreshCustomSelect(select));
  trigger.addEventListener('click', () => {
    if (openCustomSelectControl === control) {
      closeCustomSelectMenu();
      return;
    }

    closeCustomSelectMenu();
    document.body.appendChild(menu);
    menu.classList.remove('hidden');
    menu.style.minWidth = `${Math.min(trigger.getBoundingClientRect().width, window.innerWidth - 16)}px`;
    menu.style.top = '0px';
    menu.style.left = '0px';
    const triggerRect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const belowTop = triggerRect.bottom + 4;
    const top = belowTop + menuRect.height <= window.innerHeight - 8
      ? belowTop
      : Math.max(8, triggerRect.top - menuRect.height - 4);
    const left = Math.max(8, Math.min(triggerRect.left, window.innerWidth - menuRect.width - 8));
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    trigger.setAttribute('aria-expanded', 'true');
    openCustomSelectControl = control;
    const selectedButton = menu.querySelector('[aria-checked="true"]:not(:disabled)');
    (selectedButton || menu.querySelector('button:not(:disabled)'))?.focus();
  });
  trigger.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    trigger.click();
  });
  menu.addEventListener('keydown', event => {
    const options = [...menu.querySelectorAll('button:not(:disabled)')];
    const currentIndex = options.indexOf(document.activeElement);
    let nextIndex;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
    else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = options.length - 1;
    else return;
    event.preventDefault();
    options[nextIndex]?.focus();
  });
  refreshCustomSelect(select);
}

function enhanceCustomSelects(root) {
  if (root.matches?.('select')) enhanceCustomSelect(root);
  root.querySelectorAll?.('select').forEach(enhanceCustomSelect);
}

function closeCustomSelectMenu() {
  if (!openCustomSelectControl) return;
  const control = openCustomSelectControl;
  openCustomSelectControl = null;
  control.menu.classList.add('hidden');
  control.trigger.setAttribute('aria-expanded', 'false');
  control.wrapper.appendChild(control.menu);
  control.menu.style.removeProperty('top');
  control.menu.style.removeProperty('left');
  control.menu.style.removeProperty('min-width');
}

enhanceCustomSelects(document);
const customSelectObserver = new MutationObserver(records => {
  for (const record of records) {
    if (record.target instanceof HTMLSelectElement) refreshCustomSelect(record.target);
    record.addedNodes.forEach(enhanceCustomSelects);
  }
});
customSelectObserver.observe(document.body, { childList: true, subtree: true });

document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest('.custom-select-control, .custom-select-menu')) closeCustomSelectMenu();
});
document.addEventListener('focusin', event => {
  const target = event.target instanceof Element ? event.target : null;
  if (
    openCustomSelectControl
    && !target?.closest('.custom-select-control, .custom-select-menu')
  ) closeCustomSelectMenu();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !openCustomSelectControl) return;
  const trigger = openCustomSelectControl.trigger;
  closeCustomSelectMenu();
  trigger.focus();
});
window.addEventListener('scroll', event => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest('.custom-select-menu')) closeCustomSelectMenu();
}, true);
window.addEventListener('resize', closeCustomSelectMenu);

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

function signOut() {
  closeMobileDrawer();
  token = null;
  currentUser = null;
  localStorage.removeItem('fp_token');
  document.getElementById('app-view').classList.add('hidden');
  document.getElementById('auth-view').classList.remove('hidden');
}

document.getElementById('logout-btn').addEventListener('click', signOut);
document.getElementById('account-logout-btn').addEventListener('click', signOut);

// Mobile Drawer Helpers
const mobileSidebar = document.getElementById('mobile-sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const sidebarCloseBtn = document.getElementById('sidebar-close-btn');

function setMobileDrawer(open) {
  if (!mobileSidebar || !sidebarBackdrop) return;
  mobileSidebar.classList.toggle('open', open);
  sidebarBackdrop.classList.toggle('hidden', !open);
  document.body.classList.toggle('drawer-open', open);
  mobileMenuBtn?.setAttribute('aria-expanded', String(open));
}

function closeMobileDrawer() {
  setMobileDrawer(false);
}

mobileMenuBtn?.addEventListener('click', () => setMobileDrawer(!mobileSidebar.classList.contains('open')));
sidebarCloseBtn?.addEventListener('click', closeMobileDrawer);
sidebarBackdrop?.addEventListener('click', closeMobileDrawer);

function getActiveTab() {
  const activePanel = document.querySelector('.tab-panel.active');
  return activePanel?.id.startsWith('tab-') ? activePanel.id.slice(4) : 'dashboard';
}

function activateTab(tab) {
  const currentTab = getActiveTab();
  if (tab === 'account' && currentTab !== 'account') tabBeforeAccount = currentTab;
  if (tab === 'account') {
    const familyCard = document.querySelector('.family-management-card');
    if (familyCard) {
      familyCard.open = false;
      const membersDropdown = familyCard.querySelector('.family-members-dropdown');
      if (membersDropdown) membersDropdown.open = false;
    }
  }
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.bottom-nav-btn[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));
  closeMobileDrawer();
  loadTab(tab);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
window.activateTab = activateTab;
window.toggleAccountTab = () => {
  activateTab(getActiveTab() === 'account' ? tabBeforeAccount : 'account');
};

// Navigation
document.querySelectorAll('.nav-btn, .bottom-nav-btn[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});

function getInitials(name = '') {
  const cleaned = String(name).replace(/\(.*?\)/g, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (!parts.length) return 'FP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function renderAvatar(el, user) {
  if (!el || !user) return;
  if (user.avatar_url) {
    el.innerHTML = `<img src="${escapeHtml(user.avatar_url)}" alt="${escapeHtml(user.name || 'User')} profile picture" />`;
    el.classList.add('has-image');
  } else {
    el.textContent = getInitials(user.name);
    el.classList.remove('has-image');
  }
}

function renderFamilySidebarInfo() {
  const famBox = document.getElementById('family-info');
  if (!famBox || !currentUser) return;
  famBox.innerHTML = currentUser.family
    ? `<strong>Family:</strong> ${escapeHtml(currentUser.family.name)}<br/><strong>Invite Code:</strong> <code>${escapeHtml(currentUser.family.invite_code)}</code>`
    : 'No family group joined';
}

function syncUserIdentityUI() {
  if (!currentUser) return;
  const userBadge = document.getElementById('user-badge');
  const roleBadge = document.getElementById('user-role-badge');
  if (userBadge) userBadge.textContent = currentUser.name || '';
  if (roleBadge) roleBadge.textContent = String(currentUser.role || '').replace('_', ' ');
  renderAvatar(document.getElementById('sidebar-avatar'), currentUser);
  renderAvatar(document.getElementById('mobile-avatar'), currentUser);
  renderAvatar(document.getElementById('profile-avatar-preview'), currentUser);
  const removeAvatarBtn = document.getElementById('remove-avatar-btn');
  if (removeAvatarBtn) removeAvatarBtn.classList.toggle('hidden', !currentUser.avatar_url);
}

function resizeAvatarImage(file, size = 256) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function initApp() {
  if (!token) return;
  try {
    currentUser = await api('/auth/me');
    catalogs = await api('/fridge/catalogs');
    document.getElementById('auth-view').classList.add('hidden');
    document.getElementById('app-view').classList.remove('hidden');
    syncUserIdentityUI();

    renderFamilySidebarInfo();

    document.querySelectorAll('.admin-only').forEach(el => {
      el.classList.toggle('hidden', currentUser.role !== 'admin');
    });

    // Always reset to dashboard tab on login
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'dashboard'));
    document.querySelectorAll('.bottom-nav-btn[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === 'dashboard'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-dashboard'));
    closeMobileDrawer();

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
  if (fCat) fCat.innerHTML = catalogs.categories.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
  if (fUnit) fUnit.innerHTML = catalogs.units.map(u => `<option value="${u.abbreviation}">${u.name} (${u.abbreviation})</option>`).join('');
}

async function loadTab(tab) {
  if (tab === 'dashboard') await loadDashboard();
  if (tab === 'shopping') await loadShoppingLists();
  if (tab === 'fridge') await loadFridge();
  if (tab === 'meals') await loadMealsAndRecipes();
  if (tab === 'reports') await loadReports();
  if (tab === 'account') {
    try {
      currentUser = await api('/auth/me');
      syncUserIdentityUI();
      renderFamilySidebarInfo();
      renderAccountTab();
    } catch (error) {
      showToast(error.message);
    }
  }
  if (tab === 'admin') await loadAdmin();
}

function renderAccountTab() {
  if (!currentUser) return;
  const heroName = document.getElementById('account-hero-name');
  const heroEmail = document.getElementById('account-hero-email');
  if (heroName) heroName.textContent = currentUser.name || '';
  if (heroEmail) heroEmail.textContent = currentUser.email || '';
  syncUserIdentityUI();

  const summaryEl = document.getElementById('account-summary');
  if (summaryEl) {
    const roleLabel = String(currentUser.role || '').replace('_', ' ');
    const familyName = currentUser.family ? `${escapeHtml(currentUser.family.name)} (<code>${escapeHtml(currentUser.family.invite_code)}</code>)` : 'None';
    summaryEl.innerHTML = `
      <div class="account-summary-grid">
        <div class="account-summary-item"><strong>Role</strong><span class="pill pill-green">${escapeHtml(roleLabel)}</span></div>
        <div class="account-summary-item"><strong>Family Group</strong>${familyName}</div>
      </div>
    `;
  }
  const profileName = document.getElementById('profile-name');
  const profileEmail = document.getElementById('profile-email');
  if (profileName) profileName.value = currentUser.name || '';
  if (profileEmail) profileEmail.value = currentUser.email || '';
  renderFamilyManagement();
}

function renderFamilyManagement() {
  const container = document.getElementById('family-management');
  if (!container || !currentUser) return;
  const family = currentUser.family;
  const members = currentUser.familyMembers || [];
  const canManage = currentUser.role === 'homemaker';
  const canDeleteGroup = family && members.length === 1;
  const previousCard = container.querySelector('.family-management-card');
  const familyCardOpen = previousCard ? previousCard.open : false;
  const membersDropdownOpen = previousCard?.querySelector('.family-members-dropdown')?.open || false;
  const orderedMembers = [...members].sort((a, b) => {
    const priority = member => Number(member.id) === Number(currentUser.id)
      ? -1
      : member.role === 'homemaker' ? 0 : 1;
    return priority(a) - priority(b) || a.name.localeCompare(b.name);
  });
  const memberList = family
    ? `<div class="family-member-list">${orderedMembers.map(member => `
        <div class="family-member-row">
          <div>
            <div class="family-member-identity">
              <strong>${escapeHtml(member.name)}</strong>
              <span class="pill">${escapeHtml(String(member.role).replace('_', ' '))}</span>
              ${Number(member.id) === Number(currentUser.id) ? '<span class="pill pill-green">You</span>' : ''}
            </div>
            <div class="muted">${escapeHtml(member.email)}</div>
          </div>
          ${canManage && member.id !== currentUser.id
            ? `<button type="button" class="btn btn-danger btn-sm" onclick="removeFamilyMember(${member.id})">Remove</button>`
            : ''}
        </div>
      `).join('')}</div>`
    : '<p class="muted">You are not in a family group. Join with an invite code or create a group from the dashboard.</p>';

  const joinForm = !family ? `
    <form id="family-join-form" class="family-action-form">
      <label class="form-field">
        <span>Invite Code</span>
        <input type="text" name="inviteCode" placeholder="Enter a family invite code" required />
      </label>
      <label class="form-field">
        <span>Your role in this family</span>
        <select name="role">
          <option value="" selected disabled>Choose your role</option>
          <option value="homemaker">Homemaker</option>
          <option value="family_member">Family Member</option>
        </select>
      </label>
      <button type="submit" class="btn btn-primary">Request to Join</button>
    </form>
  ` : '';

  const invitations = (currentUser.familyInvitations || []).map(invitation => `
    <div class="family-request-row">
      <div><strong>${escapeHtml(invitation.family_name)}</strong><div class="muted">You were invited to join this family.</div></div>
      <label class="family-role-choice">
        <span class="visually-hidden">Choose your role</span>
        <select id="family-invitation-role-${invitation.id}" aria-label="Choose your role in ${escapeHtml(invitation.family_name)}">
          <option value="" selected disabled>Choose role</option>
          <option value="homemaker">Homemaker</option>
          <option value="family_member">Family Member</option>
        </select>
      </label>
      <button type="button" class="btn btn-primary btn-sm" ${family ? 'disabled title="Leave your current family first"' : ''} onclick="acceptFamilyInvitation(${invitation.id})">Accept</button>
      <button type="button" class="btn btn-outline btn-sm" onclick="cancelFamilyRequest(${invitation.id})">Decline</button>
    </div>
  `).join('');
  const joinRequests = (currentUser.familyJoinRequests || []).map(request => `
    <div class="family-request-row">
      <div>
        <strong>${escapeHtml(request.family_name)}</strong>
        <div class="muted">Waiting for approval as ${escapeHtml(String(request.requested_role || '').replace('_', ' '))}.</div>
      </div>
      <button type="button" class="btn btn-outline btn-sm" onclick="cancelFamilyRequest(${request.id})">Cancel Request</button>
    </div>
  `).join('');
  const approvals = (currentUser.familyApprovals || []).map(request => `
    <div class="family-request-row">
      <div>
        <strong>${escapeHtml(request.name)}</strong>
        <div class="muted">${escapeHtml(request.email)} · Requested ${escapeHtml(String(request.requested_role).replace('_', ' '))}</div>
      </div>
      <div class="btn-group">
        <button type="button" class="btn btn-primary btn-sm" onclick="approveFamilyJoin(${request.id})">Approve</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="rejectFamilyJoin(${request.id})">Reject</button>
      </div>
    </div>
  `).join('');

  container.innerHTML = `
    <details class="card family-management-card" ${familyCardOpen ? 'open' : ''}>
      <summary class="family-management-toggle">
        <div>
          <h3>Family & Members</h3>
          <p class="muted">${family
            ? `${escapeHtml(family.name)} · Invite code: ${escapeHtml(family.invite_code)}`
            : 'Manage or join a shared family group.'}</p>
        </div>
      </summary>
      <div class="family-management-content">
        ${family && (members.length > 1 || canDeleteGroup) ? `
          <div class="family-management-actions">
            ${members.length > 1 ? '<button type="button" class="btn btn-outline btn-sm" onclick="leaveFamily()">Leave Family</button>' : ''}
            ${canDeleteGroup ? '<button type="button" class="btn btn-danger btn-sm" onclick="deleteOwnFamily()">Delete Family</button>' : ''}
          </div>
        ` : ''}
        ${family ? `
          <details class="family-members-dropdown" ${membersDropdownOpen ? 'open' : ''}>
            <summary class="family-members-toggle">Current Members (${members.length})</summary>
            ${memberList}
          </details>
        ` : memberList}
        ${canManage && family ? `
          <form id="family-invite-form" class="family-action-form">
            <label class="form-field">
              <span>Invite a registered user by email</span>
              <input type="email" name="email" placeholder="person@example.com" required />
            </label>
            <button type="submit" class="btn btn-primary">Send Invitation</button>
            <p class="muted">They choose their role when accepting. A homemaker must approve their request.</p>
          </form>
        ` : ''}
        ${joinForm}
        ${invitations ? `<div class="family-request-section"><h4>Family Invitations</h4>${invitations}</div>` : ''}
        ${joinRequests ? `<div class="family-request-section"><h4>Your Join Requests</h4>${joinRequests}</div>` : ''}
        ${approvals ? `<div class="family-request-section"><h4>Requests Awaiting Your Approval</h4>${approvals}</div>` : ''}
      </div>
    </details>
  `;

  document.getElementById('family-join-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.elements.role.value) {
      showToast('Choose a role before requesting to join');
      return;
    }
    await submitFamilyAction('/family/join', {
      inviteCode: form.elements.inviteCode.value,
      role: form.elements.role.value
    }, 'POST');
  });
  document.getElementById('family-invite-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    await submitFamilyAction('/family/invitations', { email: form.elements.email.value }, 'POST');
  });
}

async function refreshFamilyUI() {
  currentUser = await api('/auth/me');
  syncUserIdentityUI();
  renderFamilySidebarInfo();
  renderAccountTab();
}

async function submitFamilyAction(path, body, method) {
  try {
    const result = await api(path, { method, body: JSON.stringify(body) });
    showToast(result.message);
    await refreshFamilyUI();
  } catch (error) {
    showToast(error.message);
  }
}

document.getElementById('profile-avatar-input')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const avatarUrl = await resizeAvatarImage(file, 256);
    const res = await api('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ avatarUrl })
    });
    if (res.token) {
      token = res.token;
      localStorage.setItem('fp_token', token);
    }
    currentUser = { ...currentUser, ...res.user };
    syncUserIdentityUI();
    showToast('Profile picture updated!');
  } catch (error) {
    showToast(error.message);
  } finally {
    e.target.value = '';
  }
});

document.getElementById('remove-avatar-btn')?.addEventListener('click', async () => {
  try {
    const res = await api('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ avatarUrl: '' })
    });
    if (res.token) {
      token = res.token;
      localStorage.setItem('fp_token', token);
    }
    currentUser = { ...currentUser, ...res.user };
    syncUserIdentityUI();
    showToast('Profile picture removed');
  } catch (error) {
    showToast(error.message);
  }
});

function syncPreferencesUI() {
  const p = currentUser.preferences || {};
  document.getElementById('pref-diet').value = p.diet || 'balanced';
  refreshCustomSelect(document.getElementById('pref-diet'));
  document.getElementById('pref-calories').value = p.maxCalories || '';
  document.getElementById('pref-allergies').value = (p.allergies || []).join(', ');
  document.getElementById('ai-diet').value = p.diet || 'balanced';
  refreshCustomSelect(document.getElementById('ai-diet'));
  document.getElementById('ai-calories').value = p.maxCalories || '';
  document.getElementById('ai-allergies').value = (p.allergies || []).join(', ');
  const profileName = document.getElementById('profile-name');
  const profileEmail = document.getElementById('profile-email');
  if (profileName) profileName.value = currentUser.name || '';
  if (profileEmail) profileEmail.value = currentUser.email || '';
}

document.getElementById('user-profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitButton = e.target.querySelector('button[type="submit"]');
  const currentPasswordEl = document.getElementById('profile-current-password');
  const newPasswordEl = document.getElementById('profile-new-password');
  submitButton.disabled = true;

  try {
    const res = await api('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name: document.getElementById('profile-name').value.trim(),
        email: document.getElementById('profile-email').value.trim(),
        currentPassword: currentPasswordEl.value,
        newPassword: newPasswordEl.value
      })
    });
    if (res.token) {
      token = res.token;
      localStorage.setItem('fp_token', token);
    }
    currentUser = { ...currentUser, ...res.user };
    syncUserIdentityUI();
    currentPasswordEl.value = '';
    newPasswordEl.value = '';
    syncPreferencesUI();
    renderAccountTab();
    showToast(res.message || 'Account updated!');
  } catch (error) {
    showToast(error.message);
  } finally {
    submitButton.disabled = false;
  }
});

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

// In-App Modal / Mobile Bottom Sheet Helpers
let activeModalResolver = null;

function closeAppModal(result = null) {
  const overlay = document.getElementById('app-modal');
  if (!overlay) return;
  overlay.classList.add('hidden');
  document.body.classList.remove('modal-open');
  if (activeModalResolver) {
    const resolve = activeModalResolver;
    activeModalResolver = null;
    resolve(result);
  }
}

document.getElementById('app-modal-close')?.addEventListener('click', () => closeAppModal(null));
document.getElementById('app-modal-cancel')?.addEventListener('click', () => closeAppModal(null));
document.getElementById('app-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'app-modal') closeAppModal(null);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('app-modal')?.classList.contains('hidden')) {
    closeAppModal(null);
  }
});

function openAppModal({ title, message = '', fields = [], submitText = 'Save', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('app-modal');
    const titleEl = document.getElementById('app-modal-title');
    const msgEl = document.getElementById('app-modal-message');
    const fieldsEl = document.getElementById('app-modal-fields');
    const formEl = document.getElementById('app-modal-form');
    const submitBtn = document.getElementById('app-modal-submit');
    const cancelBtn = document.getElementById('app-modal-cancel');

    if (activeModalResolver) activeModalResolver(null);
    activeModalResolver = resolve;

    titleEl.textContent = title;
    if (message) {
      msgEl.textContent = message;
      msgEl.classList.remove('hidden');
    } else {
      msgEl.textContent = '';
      msgEl.classList.add('hidden');
    }

    fieldsEl.innerHTML = '';
    for (const field of fields) {
      const fieldWrapper = document.createElement(field.type === 'select' ? 'div' : 'label');
      fieldWrapper.className = 'modal-field';
      const span = document.createElement('span');
      span.textContent = field.label;
      fieldWrapper.appendChild(span);

      let input;
      if (field.type === 'select') {
        input = document.createElement('select');
        input.setAttribute('aria-label', field.label);
        for (const opt of field.options || []) {
          const option = document.createElement('option');
          option.value = opt.value;
          option.textContent = opt.label;
          if (String(opt.value) === String(field.value ?? '')) option.selected = true;
          input.appendChild(option);
        }
      } else {
        input = document.createElement('input');
        input.type = field.type || 'text';
        input.value = field.value ?? '';
        if (field.placeholder) input.placeholder = field.placeholder;
        if (field.min !== undefined) input.min = String(field.min);
        if (field.max !== undefined) input.max = String(field.max);
        if (field.step !== undefined) input.step = String(field.step);
      }
      input.name = field.name;
      if (field.required) input.required = true;
      fieldWrapper.appendChild(input);
      fieldsEl.appendChild(fieldWrapper);
    }
    enhanceCustomSelects(fieldsEl);

    cancelBtn.textContent = cancelText;
    submitBtn.textContent = submitText;
    submitBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

    formEl.onsubmit = (e) => {
      e.preventDefault();
      if (!fields.length) {
        closeAppModal(true);
        return;
      }
      const values = {};
      for (const field of fields) {
        const el = formEl.elements[field.name];
        values[field.name] = el ? el.value : '';
      }
      closeAppModal(values);
    };

    overlay.classList.remove('hidden');
    document.body.classList.add('modal-open');

    const firstInput = fieldsEl.querySelector('input, .custom-select-trigger');
    if (firstInput) {
      setTimeout(() => {
        firstInput.focus();
        if (firstInput.select) firstInput.select();
      }, 40);
    } else {
      setTimeout(() => submitBtn.focus(), 40);
    }
  });
}

function showConfirmModal({ title, message, confirmText = 'Delete', danger = true }) {
  return openAppModal({ title, message, submitText: confirmText, danger }).then(Boolean);
}

function showFormModal({ title, message = '', fields, submitText = 'Save', danger = false }) {
  return openAppModal({ title, message, fields, submitText, danger });
}

window.acceptFamilyInvitation = async (id) => {
  const role = document.getElementById(`family-invitation-role-${id}`)?.value;
  if (!role) {
    showToast('Choose a role before accepting the invitation');
    return;
  }
  await submitFamilyAction(`/family/invitations/${id}/accept`, { role }, 'POST');
};

window.cancelFamilyRequest = async (id) => {
  try {
    const result = await api(`/family/requests/${id}`, { method: 'DELETE' });
    showToast(result.message);
    await refreshFamilyUI();
  } catch (error) {
    showToast(error.message);
  }
};

window.approveFamilyJoin = async (id) => {
  await submitFamilyAction(`/family/join-requests/${id}/approve`, {}, 'POST');
};

window.rejectFamilyJoin = async (id) => {
  await submitFamilyAction(`/family/join-requests/${id}/reject`, {}, 'POST');
};

window.removeFamilyMember = async (id) => {
  const confirmed = await showConfirmModal({
    title: 'Remove Family Member',
    message: 'Remove this person from the family group?',
    confirmText: 'Remove Member'
  });
  if (!confirmed) return;
  try {
    const result = await api(`/family/members/${id}`, { method: 'DELETE' });
    showToast(result.message);
    await refreshFamilyUI();
  } catch (error) {
    showToast(error.message);
  }
};

window.leaveFamily = async () => {
  const confirmed = await showConfirmModal({
    title: 'Leave Family',
    message: 'You will lose access to this family’s shared lists and inventory. You can join another family afterward.',
    confirmText: 'Leave Family'
  });
  if (!confirmed) return;
  try {
    const result = await api('/family/membership', { method: 'DELETE' });
    showToast(result.message);
    await refreshFamilyUI();
  } catch (error) {
    showToast(error.message);
  }
};

window.deleteOwnFamily = async () => {
  const confirmed = await showConfirmModal({
    title: 'Delete Family Group',
    message: 'You are the only member. Deleting the group also deletes its shared inventory, lists, meal plans, and family activity.',
    confirmText: 'Delete Family',
    danger: true
  });
  if (!confirmed) return;
  try {
    const result = await api('/family', { method: 'DELETE' });
    showToast(result.message);
    await refreshFamilyUI();
  } catch (error) {
    showToast(error.message);
  }
};

window.openFamilyGroupModal = async () => {
  const memberNames = (currentUser?.familyMembers || []).map(m => m.name).join(', ');
  const summary = currentUser?.family
    ? `Current group: ${currentUser.family.name} • Invite code: ${currentUser.family.invite_code}${memberNames ? ` • Members: ${memberNames}` : ''}. Leave this group from My Account before creating or joining another.`
    : 'You are not in a family group yet. Create one or join with an invite code to share lists.';

  const values = await showFormModal({
    title: 'Family Group & Sharing',
    message: summary,
    fields: [
      {
        name: 'action',
        label: 'Action',
        type: 'select',
        value: 'create',
        options: [
          { value: 'create', label: 'Create New Group' },
          { value: 'join', label: 'Join with Invite Code' }
        ]
      },
      {
        name: 'value',
        label: 'Group Name or Invite Code',
        type: 'text',
        value: '',
        placeholder: 'Enter group name or invite code',
        required: true
      },
      {
        name: 'role',
        label: 'Role (required when joining)',
        type: 'select',
        value: '',
        options: [
          { value: '', label: 'Choose a role' },
          { value: 'homemaker', label: 'Homemaker' },
          { value: 'family_member', label: 'Family Member' }
        ]
      }
    ],
    submitText: 'Continue'
  });
  if (!values) return;
  const input = values.value.trim();
  if (!input) return;

  try {
    if (values.action === 'join') {
      if (!values.role) {
        showToast('Choose a role before requesting to join');
        return;
      }
      const res = await api('/family/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: input, role: values.role })
      });
      showToast(res.message);
    } else {
      if (currentUser?.family) {
        showToast('Leave your current family from My Account before creating another group.');
        return;
      }
      const res = await api('/auth/family/create', { method: 'POST', body: JSON.stringify({ name: input }) });
      showToast(`Created group "${res.name}"! Invite code: ${res.inviteCode}`);
    }
    await refreshFamilyUI();
  } catch (error) {
    showToast(error.message);
  }
};

async function loadDashboard() {
  const [alerts, fridge, lists, plans] = await Promise.all([
    api('/fridge/alerts'),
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
}

// Shopping Lists
function getShoppingListOpenState() {
  try {
    return JSON.parse(localStorage.getItem('fp_shop_list_open') || '{}');
  } catch {
    return {};
  }
}

function isShoppingListOpen(list) {
  const state = getShoppingListOpenState();
  if (Object.prototype.hasOwnProperty.call(state, list.id)) {
    return Boolean(state[list.id]);
  }
  return list.status === 'active';
}

window.toggleShoppingListCollapse = (listId) => {
  const card = document.querySelector(`[data-shopping-list-id="${listId}"]`);
  if (!card) return;
  const nextOpen = card.classList.contains('is-collapsed');
  card.classList.toggle('is-collapsed', !nextOpen);
  const toggleBtn = card.querySelector('.shop-list-toggle');
  toggleBtn?.setAttribute('aria-expanded', String(nextOpen));
  const body = card.querySelector('.shop-list-body');
  if (body) body.hidden = !nextOpen;

  const state = getShoppingListOpenState();
  state[listId] = nextOpen;
  localStorage.setItem('fp_shop_list_open', JSON.stringify(state));
};

async function loadShoppingLists() {
  const lists = await api('/shopping-lists');
  const container = document.getElementById('shopping-lists-container');
  container.innerHTML = lists.map(l => {
    const isOpen = isShoppingListOpen(l);
    const totalCount = l.items.length;
    const purchasedCount = l.items.filter(item => item.is_purchased).length;
    const countText = totalCount ? `${purchasedCount}/${totalCount} done` : '0 items';
    return `
    <div class="card shop-list-card ${isOpen ? '' : 'is-collapsed'}" data-shopping-list-id="${l.id}">
      <div class="section-header shop-list-header">
        <button type="button" class="shop-list-toggle" aria-expanded="${isOpen}" onclick="toggleShoppingListCollapse(${l.id})">
          <span class="shop-list-chevron" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </span>
          <span class="shop-list-heading">
            <strong>${escapeHtml(l.title)}</strong>
            <span class="shop-list-meta">
              <span class="pill">${escapeHtml(l.list_type)}</span>
              <span class="pill ${l.status === 'completed' ? 'pill-green' : 'pill-orange'}">${escapeHtml(l.status)}</span>
              <span class="muted shop-list-count">${countText}</span>
            </span>
          </span>
        </button>
        <div class="btn-group shop-list-actions" style="margin-top:0">
          ${l.status === 'active' ? `<button class="btn btn-primary btn-sm" onclick="completeList(${l.id})">Complete & Add to Fridge</button>` : ''}
          ${(currentUser?.role !== 'family_member' && currentUser?.role !== 'member') || l.created_by === currentUser?.id ? `
          <button class="btn btn-outline btn-sm" onclick="editShoppingList(${l.id}, '${l.title.replace(/'/g, "\\'")}', '${l.list_type}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteShoppingList(${l.id})">Delete</button>` : ''}
        </div>
      </div>
      <div class="shop-list-body" ${isOpen ? '' : 'hidden'}>
        <div class="stack">
          ${l.items.map(i => `
            <div class="shop-item-row">
              <label class="shop-item-label">
                <input type="checkbox" ${i.is_purchased ? 'checked' : ''} onchange="toggleShopItem(${i.id})" />
                <span class="shop-item-text" style="${i.is_purchased ? 'text-decoration:line-through;color:var(--muted)' : ''}">
                  ${escapeHtml(i.name)} — ${i.quantity} ${escapeHtml(i.unit)} <span class="pill">${escapeHtml(i.category)}</span>
                </span>
              </label>
              ${(currentUser?.role !== 'family_member' && currentUser?.role !== 'member') || l.created_by === currentUser?.id ? `
              <div class="shop-item-actions">
                <button type="button" class="btn btn-outline btn-sm" onclick='editShopItem(${i.id}, ${JSON.stringify(i.name)}, ${Number(i.quantity)}, ${JSON.stringify(i.unit)}, ${JSON.stringify(i.category)})' title="Edit item" aria-label="Edit item">Edit</button>
                <button type="button" class="btn btn-outline btn-sm" onclick="deleteShopItem(${i.id})" title="Remove item" aria-label="Remove item">✕</button>
              </div>` : ''}
            </div>
          `).join('')}
        </div>
        ${l.status === 'active' ? `
        <form onsubmit="addShopItem(event, ${l.id})" class="shop-item-form">
          <input type="text" id="si-name-${l.id}" class="shop-item-name" placeholder="Item name" required />
          <input type="text" id="si-note-${l.id}" class="shop-item-note" placeholder="Note (optional)" />
          <input type="number" id="si-qty-${l.id}" class="shop-item-qty" value="1" step="0.1" />
          <select id="si-unit-${l.id}" class="shop-item-unit">
            <option value="g">grams (g)</option>
            <option value="kg">kilograms (kg)</option>
            <option value="L">liters (L)</option>
            <option value="ml">milliliters (ml)</option>
            <option value="pack">pack (pack)</option>
            <option value="pcs" selected>pieces (pcs)</option>
            <option value="tbsp">tablespoon (tbsp)</option>
          </select>
          <select id="si-cat-${l.id}" class="shop-item-cat">
            <option value="Beverages">Beverages</option>
            <option value="Dairy & Eggs">Dairy & Eggs</option>
            <option value="Dry Goods">Dry Goods</option>
            <option value="Fruits">Fruits</option>
            <option value="Meat & Fish">Meat & Fish</option>
            <option value="Spices & Sauces">Spices & Sauces</option>
            <option value="Vegetables" selected>Vegetables</option>
          </select>
          <button type="submit" class="btn btn-outline">+ Add Item</button>
        </form>` : ''}
      </div>
    </div>
  `;
  }).join('');
}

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
  const rawName = document.getElementById(`si-name-${listId}`).value.trim();
  const note = document.getElementById(`si-note-${listId}`).value.trim();
  const name = note ? `${rawName} (${note})` : rawName;
  await api(`/shopping-lists/${listId}/items`, {
    method: 'POST',
    body: JSON.stringify({
      name,
      quantity: document.getElementById(`si-qty-${listId}`).value,
      unit: document.getElementById(`si-unit-${listId}`).value,
      category: document.getElementById(`si-cat-${listId}`).value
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
  const values = await showFormModal({
    title: 'Edit Shopping List',
    fields: [
      { name: 'title', label: 'List Title', type: 'text', value: currentTitle, required: true, placeholder: 'e.g. Weekend BBQ' },
      {
        name: 'listType',
        label: 'List Type',
        type: 'select',
        value: currentType,
        options: [
          { value: 'daily', label: 'Daily' },
          { value: 'weekly', label: 'Weekly' }
        ]
      }
    ],
    submitText: 'Save Changes'
  });
  if (!values) return;
  const title = values.title.trim();
  if (!title) return;
  await api(`/shopping-lists/${listId}`, { method: 'PUT', body: JSON.stringify({ title, listType: values.listType }) });
  showToast('Shopping list updated');
  loadShoppingLists();
};

window.deleteShoppingList = async (listId) => {
  const confirmed = await showConfirmModal({
    title: 'Delete Shopping List',
    message: 'Are you sure you want to delete this shopping list? This action cannot be undone.',
    confirmText: 'Delete List',
    danger: true
  });
  if (!confirmed) return;
  await api(`/shopping-lists/${listId}`, { method: 'DELETE' });
  showToast('Shopping list deleted');
  loadShoppingLists();
};

window.editShopItem = async (itemId, currentName, currentQty, currentUnit, currentCategory) => {
  const unitOptions = catalogs.units?.length
    ? catalogs.units.map(u => ({ value: u.abbreviation, label: `${u.name} (${u.abbreviation})` }))
    : [
      { value: 'g', label: 'grams (g)' },
      { value: 'kg', label: 'kilograms (kg)' },
      { value: 'L', label: 'liters (L)' },
      { value: 'ml', label: 'milliliters (ml)' },
      { value: 'pack', label: 'pack (pack)' },
      { value: 'pcs', label: 'pieces (pcs)' },
      { value: 'tbsp', label: 'tablespoon (tbsp)' }
    ];
  const categoryOptions = catalogs.categories?.length
    ? catalogs.categories.map(c => ({ value: c.name, label: c.name }))
    : [
      { value: 'Beverages', label: 'Beverages' },
      { value: 'Dairy & Eggs', label: 'Dairy & Eggs' },
      { value: 'Dry Goods', label: 'Dry Goods' },
      { value: 'Fruits', label: 'Fruits' },
      { value: 'Meat & Fish', label: 'Meat & Fish' },
      { value: 'Spices & Sauces', label: 'Spices & Sauces' },
      { value: 'Vegetables', label: 'Vegetables' }
    ];

  const values = await showFormModal({
    title: 'Edit Item',
    fields: [
      { name: 'name', label: 'Item Name', type: 'text', value: currentName, required: true },
      { name: 'quantity', label: 'Quantity', type: 'number', value: currentQty, min: 0.1, step: 'any', required: true },
      { name: 'unit', label: 'Unit', type: 'select', value: currentUnit, options: unitOptions },
      { name: 'category', label: 'Category', type: 'select', value: currentCategory, options: categoryOptions }
    ],
    submitText: 'Save Item'
  });
  if (!values) return;
  const name = values.name.trim();
  const quantity = Number(values.quantity);
  if (!name || !Number.isFinite(quantity) || quantity <= 0) return;

  try {
    await api(`/shopping-lists/items/${itemId}`, {
      method: 'PUT',
      body: JSON.stringify({ name, quantity, unit: values.unit, category: values.category })
    });
    showToast('Item updated');
    loadShoppingLists();
  } catch (error) {
    showToast(error.message);
  }
};

window.deleteShopItem = async (itemId) => {
  await api(`/shopping-lists/items/${itemId}`, { method: 'DELETE' });
  showToast('Item removed');
  loadShoppingLists();
};

// Refrigerator
function formatFridgeDate(dateValue) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (!match) return dateValue;

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (!monthNames[monthIndex] || day < 1 || day > 31) return dateValue;
  return `${day} ${monthNames[monthIndex]} ${match[1]}`;
}

async function loadFridge() {
  const search = document.getElementById('fridge-search').value;
  const category = document.getElementById('fridge-category-filter').value;
  const items = await api(`/fridge?search=${encodeURIComponent(search)}&category=${encodeURIComponent(category)}`);
  const catAdvice = new Map(catalogs.categories.map(c => [c.name, c.storage_advice]));
  const storageLocations = ['Fridge', 'Freezer', 'Pantry'];

  document.getElementById('fridge-items-container').innerHTML = items.map(i => {
    const canManage = currentUser?.role !== 'family_member' && currentUser?.role !== 'member';
    const advice = catAdvice.get(i.category);

    return `
      <div class="card fridge-item-card">
        <div class="fridge-item-header">
          <div class="fridge-item-title-row">
            <strong class="fridge-item-name">${escapeHtml(i.name)}</strong>
            <span class="pill fridge-item-category">${escapeHtml(i.category)}</span>
          </div>
          ${i.note ? `<p class="muted item-note">${escapeHtml(i.note)}</p>` : ''}
        </div>
        <div class="fridge-item-stock">
          <p class="fridge-item-quantity">
            <span>${escapeHtml(i.quantity)} ${escapeHtml(i.unit)}</span>
            <span class="fridge-item-divider" aria-hidden="true">·</span>
            ${canManage ? `
              <span class="fridge-location-picker">
                <button type="button" class="fridge-location-trigger" aria-label="Storage location: ${escapeHtml(i.storage_location)}"
                  aria-expanded="false" aria-controls="fridge-location-menu-${i.id}" onclick="toggleFridgeLocationMenu(event, ${i.id})">
                  ${escapeHtml(i.storage_location)} <span class="fridge-location-chevron" aria-hidden="true">⌄</span>
                </button>
                <span id="fridge-location-menu-${i.id}" class="fridge-location-menu hidden" role="group" aria-label="Choose storage location">
                  ${storageLocations.map(location => `
                    <button type="button" class="fridge-location-option" aria-pressed="${i.storage_location === location}"
                      onclick="updateFridgeLocation(${i.id}, '${location}')">${location}</button>
                  `).join('')}
                </span>
              </span>` : `<strong class="fridge-item-location">${escapeHtml(i.storage_location)}</strong>`}
          </p>
        </div>
        <div class="fridge-item-expiry">
          <span class="fridge-item-label">Expires</span>
          ${canManage ? `
            <div class="fridge-date-field">
              <span class="fridge-date-display" aria-hidden="true">${escapeHtml(formatFridgeDate(i.expiration_date))}</span>
              <input class="fridge-inline-date" aria-label="Expiration date for ${escapeHtml(i.name)}" type="date"
                value="${escapeHtml(i.expiration_date)}" onchange="updateFridgeExpiry(${i.id}, this.value)" />
            </div>` : `
            <span class="fridge-item-expiry-value">${escapeHtml(i.expiration_date)}</span>`}
        </div>
        ${advice ? `
          <div class="fridge-item-advice">
            <span class="fridge-item-advice-label">Storage tip</span>
            <p>${escapeHtml(advice)}</p>
          </div>` : ''}
        <div class="btn-group fridge-item-actions">
          ${canManage ? `<button type="button" class="btn btn-outline" onclick='editFridgeItem(${i.id}, ${JSON.stringify(i.name)}, ${JSON.stringify(i.note || '')}, ${JSON.stringify(i.category)}, ${Number(i.quantity)}, ${JSON.stringify(i.unit)}, ${JSON.stringify(i.expiration_date)}, ${JSON.stringify(i.storage_location)})'>Edit</button>` : ''}
          <button class="btn btn-primary" onclick="useFridgeItem(${i.id}, ${i.quantity}, 'consumed')">Use</button>
          <button class="btn btn-danger" onclick="useFridgeItem(${i.id}, ${i.quantity}, 'wasted')">Wasted</button>
        </div>
      </div>
    `;
  }).join('');
}

document.getElementById('fridge-search').addEventListener('input', loadFridge);

window.editFridgeItem = async (id, currentName, currentNote, currentCategory, currentQty, currentUnit, currentExp, currentLoc) => {
  const categoryOptions = catalogs.categories?.length
    ? catalogs.categories.map(c => ({ value: c.name, label: c.name }))
    : [{ value: currentCategory, label: currentCategory }];
  const unitOptions = catalogs.units?.length
    ? catalogs.units.map(u => ({ value: u.abbreviation, label: `${u.name} (${u.abbreviation})` }))
    : [{ value: currentUnit, label: currentUnit }];

  const values = await showFormModal({
    title: 'Edit Fridge Item',
    fields: [
      { name: 'name', label: 'Food Name', type: 'text', value: currentName, required: true },
      { name: 'note', label: 'Extra Details (optional)', type: 'text', value: currentNote, placeholder: 'Optional note' },
      { name: 'category', label: 'Category', type: 'select', value: currentCategory, options: categoryOptions },
      { name: 'quantity', label: 'Quantity', type: 'number', value: currentQty, min: 0.1, step: 'any', required: true },
      { name: 'unit', label: 'Unit', type: 'select', value: currentUnit, options: unitOptions },
      {
        name: 'storageLocation',
        label: 'Storage Location',
        type: 'select',
        value: currentLoc,
        options: [
          { value: 'Fridge', label: 'Fridge' },
          { value: 'Freezer', label: 'Freezer' },
          { value: 'Pantry', label: 'Pantry' }
        ]
      },
      { name: 'expirationDate', label: 'Expiration Date', type: 'date', value: currentExp, required: true }
    ],
    submitText: 'Save Changes'
  });
  if (!values) return;
  const name = values.name.trim();
  const quantity = Number(values.quantity);
  if (!name || !Number.isFinite(quantity) || quantity <= 0) return;

  try {
    await api(`/fridge/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        name,
        note: values.note.trim(),
        category: values.category,
        quantity,
        unit: values.unit,
        storageLocation: values.storageLocation,
        expirationDate: values.expirationDate
      })
    });
    showToast('Fridge item updated');
    loadFridge();
  } catch (error) {
    showToast(error.message);
  }
};

window.updateFridgeLocation = async (id, storage_location) => {
  closeFridgeLocationMenus();
  try {
    await api(`/fridge/${id}/location`, {
      method: 'PATCH',
      body: JSON.stringify({ storage_location })
    });
    await loadFridge();
  } catch (error) {
    showToast(error.message);
  }
};

function closeFridgeLocationMenus() {
  document.querySelectorAll('.fridge-location-menu').forEach(menu => menu.classList.add('hidden'));
  document.querySelectorAll('.fridge-location-trigger[aria-expanded="true"]').forEach(trigger => {
    trigger.setAttribute('aria-expanded', 'false');
  });
  document.querySelectorAll('.fridge-item-card.location-menu-open').forEach(card => {
    card.classList.remove('location-menu-open');
  });
}

window.toggleFridgeLocationMenu = (event, id) => {
  const trigger = event.currentTarget;
  const shouldOpen = trigger.getAttribute('aria-expanded') !== 'true';
  closeFridgeLocationMenus();
  if (!shouldOpen) return;

  document.getElementById(`fridge-location-menu-${id}`).classList.remove('hidden');
  trigger.setAttribute('aria-expanded', 'true');
  trigger.closest('.fridge-item-card').classList.add('location-menu-open');
};

document.addEventListener('click', event => {
  if (!event.target.closest('.fridge-location-picker')) closeFridgeLocationMenus();
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const trigger = document.querySelector('.fridge-location-trigger[aria-expanded="true"]');
  if (!trigger) return;
  closeFridgeLocationMenus();
  trigger.focus();
});

window.updateFridgeExpiry = async (id, expiration_date) => {
  await api(`/fridge/${id}/expiry`, {
    method: 'PATCH',
    body: JSON.stringify({ expiration_date })
  });
  loadFridge();
};
document.getElementById('fridge-category-filter').addEventListener('change', loadFridge);

window.openAddFridgeModal = async () => {
  const categoryOptions = catalogs.categories?.length
    ? catalogs.categories.map(c => ({ value: c.name, label: c.name }))
    : [{ value: 'Vegetables', label: 'Vegetables' }];
  const unitOptions = catalogs.units?.length
    ? catalogs.units.map(u => ({ value: u.abbreviation, label: `${u.name} (${u.abbreviation})` }))
    : [{ value: 'pcs', label: 'pieces (pcs)' }];
  const defaultExp = new Date();
  defaultExp.setDate(defaultExp.getDate() + 7);
  const expStr = defaultExp.toISOString().split('T')[0];

  const values = await showFormModal({
    title: 'Add Food Item',
    fields: [
      { name: 'name', label: 'Food Name', type: 'text', value: '', placeholder: 'e.g. Chicken Breast', required: true },
      { name: 'note', label: 'Extra Details (optional)', type: 'text', value: '', placeholder: 'Optional note' },
      { name: 'category', label: 'Category', type: 'select', value: categoryOptions[0].value, options: categoryOptions },
      { name: 'quantity', label: 'Quantity', type: 'number', value: 1, min: 0.1, step: 'any', required: true },
      { name: 'unit', label: 'Unit', type: 'select', value: unitOptions[0].value, options: unitOptions },
      { name: 'expirationDate', label: 'Expiration Date', type: 'date', value: expStr, required: true },
      {
        name: 'storageLocation',
        label: 'Storage Location',
        type: 'select',
        value: 'Fridge',
        options: [
          { value: 'Fridge', label: 'Fridge' },
          { value: 'Freezer', label: 'Freezer' },
          { value: 'Pantry', label: 'Pantry' }
        ]
      }
    ],
    submitText: 'Add to Fridge'
  });
  if (!values) return;
  const name = values.name.trim();
  const quantity = Number(values.quantity);
  if (!name || !Number.isFinite(quantity) || quantity <= 0) return;

  try {
    await api('/fridge', {
      method: 'POST',
      body: JSON.stringify({
        name,
        note: values.note.trim(),
        category: values.category,
        quantity,
        unit: values.unit,
        expirationDate: values.expirationDate,
        storageLocation: values.storageLocation
      })
    });
    showToast(`Added ${name} to refrigerator!`);
    loadFridge();
  } catch (error) {
    showToast(error.message);
  }
};

window.useFridgeItem = async (id, maxQty, actionType) => {
  const label = actionType === 'wasted' ? 'Mark as Wasted' : 'Use Food Item';
  const values = await showFormModal({
    title: label,
    message: `Enter the quantity ${actionType} (up to ${maxQty}).`,
    fields: [
      { name: 'amount', label: `Quantity (max ${maxQty})`, type: 'number', value: maxQty, min: 0.1, max: maxQty, step: 'any', required: true }
    ],
    submitText: actionType === 'wasted' ? 'Mark Wasted' : 'Confirm Used',
    danger: actionType === 'wasted'
  });
  if (!values) return;
  const amt = Number(values.amount);
  if (!amt || amt <= 0) return;
  await api(`/fridge/${id}/use`, { method: 'PATCH', body: JSON.stringify({ usedQuantity: amt, actionType }) });
  loadFridge();
};

// Meals & Recipes
function getRecipeUnitOptions(selectedUnit = '') {
  const options = catalogs.units?.length
    ? catalogs.units.map(unit => ({ name: unit.name, abbreviation: unit.abbreviation }))
    : [
      { name: 'grams', abbreviation: 'g' },
      { name: 'kilograms', abbreviation: 'kg' },
      { name: 'milliliters', abbreviation: 'ml' },
      { name: 'liters', abbreviation: 'L' },
      { name: 'pieces', abbreviation: 'pcs' },
      { name: 'pack', abbreviation: 'pack' },
      { name: 'tablespoon', abbreviation: 'tbsp' }
    ];

  if (selectedUnit && !options.some(unit => unit.abbreviation === selectedUnit)) {
    options.unshift({ name: selectedUnit, abbreviation: selectedUnit });
  }
  return options;
}

function renderRecipeUnitOptions(selectedUnit = '') {
  return getRecipeUnitOptions(selectedUnit).map(unit => `
    <option value="${escapeHtml(unit.abbreviation)}" ${unit.abbreviation === selectedUnit ? 'selected' : ''}>
      ${escapeHtml(unit.name)} (${escapeHtml(unit.abbreviation)})
    </option>
  `).join('');
}

async function loadMealsAndRecipes() {
  const [plans, recipes] = await Promise.all([api('/meal-plans'), api('/recipes')]);
  availableMealRecipes = recipes;
  document.getElementById('open-add-meal-btn').disabled = recipes.length === 0;
  document.getElementById('meal-plans-container').innerHTML = plans.map(p => `
    <div class="card">
      <div class="section-header" style="margin-bottom:0.4rem">
        <div>
          <strong>${p.plan_date}</strong> <span class="pill">${p.meal_type}</span>
          <span class="pill ${p.status === 'cooked' ? 'pill-green' : 'pill-orange'}">${p.status}</span>
        </div>
      </div>
      <p style="margin-top:0.4rem">${escapeHtml(p.recipe_title || p.custom_title || 'Meal')}</p>
      <p class="muted">${p.calories || 0} kcal • ${p.prep_time_mins || 20} mins</p>
      <div class="btn-group">
        <button class="btn btn-outline btn-sm" onclick="toggleMealStatus(${p.id}, '${p.status}')">${p.status === 'cooked' ? 'Mark Planned' : 'Mark Cooked'}</button>
        <button class="btn btn-outline btn-sm" onclick="editMealPlan(${p.id}, '${p.plan_date}', '${p.meal_type}')">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="deleteMealPlan(${p.id})">Delete</button>
      </div>
    </div>
  `).join('');

  const canDeleteRecipes = currentUser?.role === 'homemaker' || currentUser?.role === 'admin';
  document.getElementById('recipes-container').innerHTML = recipes.length ? recipes.map(r => `
    <div class="card recipe-card">
      <div class="section-header recipe-card-header">
        <strong>${escapeHtml(r.title)}</strong>
        <div class="recipe-card-actions">
          <button class="btn btn-outline favorite-btn" aria-label="${r.is_favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${Boolean(r.is_favorite)}" title="${r.is_favorite ? 'Remove from favorites' : 'Add to favorites'}" onclick="toggleFavorite(${Number(r.id)})">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z" />
            </svg>
          </button>
          ${canDeleteRecipes ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteRecipe(${Number(r.id)})" title="Delete recipe">Delete</button>` : ''}
        </div>
      </div>
      <p class="muted">${escapeHtml(r.description || '')}</p>
      <p style="margin:0.4rem 0;font-size:0.85rem">🔥 ${r.calories} kcal | ⏱️ ${r.prep_time_mins}m</p>
      <details class="recipe-disclosure">
        <summary>View Ingredients & Instructions</summary>
        <ul style="margin:0.5rem 0 0.5rem 1.2rem;font-size:0.85rem">
          ${r.ingredients.map(i => `<li>${escapeHtml(i.name)}: ${formatQuantity(i.quantity)} ${escapeHtml(i.unit)}</li>`).join('')}
        </ul>
        <ol style="font-size:0.82rem">${r.instructions.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
      </details>
      <details class="recipe-edit-details recipe-disclosure">
        <summary>Edit Ingredients</summary>
        <form class="recipe-edit-form" data-recipe-id="${Number(r.id)}">
          <div class="recipe-ingredient-header" aria-hidden="true">
            <span>Ingredient</span>
            <span>Quantity</span>
            <span>Unit</span>
            <span></span>
          </div>
          <div class="recipe-ingredient-rows">
            ${r.ingredients.map(ingredient => `
              <div class="recipe-ingredient-row">
                <label class="recipe-ingredient-field"><span>Ingredient</span><input data-ingredient-name aria-label="Ingredient name" placeholder="Ingredient" value="${escapeHtml(ingredient.name)}" required /></label>
                <label class="recipe-ingredient-field"><span>Quantity</span><input data-ingredient-quantity aria-label="Quantity" type="number" min="0.001" step="any" value="${formatQuantity(ingredient.quantity)}" required /></label>
                <label class="recipe-ingredient-field"><span>Unit</span><select data-ingredient-unit aria-label="Unit" required>${renderRecipeUnitOptions(ingredient.unit)}</select></label>
                <button type="button" class="btn btn-danger btn-sm remove-ingredient-btn" data-remove-recipe-ingredient>Remove</button>
              </div>
            `).join('')}
          </div>
          <div class="recipe-edit-actions">
            <button type="button" class="btn btn-outline btn-sm" data-add-recipe-ingredient>Add Ingredient</button>
            <button type="submit" class="btn btn-primary btn-sm">Save Changes</button>
          </div>
        </form>
      </details>
    </div>
  `).join('') : '<div class="card muted">The Recipe Catalog is empty. Save a Gemini dish suggestion to enable meal planning.</div>';
  recipesContainer.querySelectorAll('.recipe-disclosure').forEach(details => {
    details.addEventListener('toggle', () => {
      if (!details.open) return;
      details.closest('.recipe-card').querySelectorAll('.recipe-disclosure').forEach(other => {
        if (other !== details) other.open = false;
      });
    });
  });
}

function addRecipeIngredientRow(container) {
  const row = document.createElement('div');
  row.className = 'recipe-ingredient-row';
  const field = (labelText, input) => {
    const wrapper = document.createElement('label');
    wrapper.className = 'recipe-ingredient-field';
    const label = document.createElement('span');
    label.textContent = labelText;
    wrapper.append(label, input);
    return wrapper;
  };

  const name = document.createElement('input');
  name.dataset.ingredientName = '';
  name.setAttribute('aria-label', 'Ingredient name');
  name.placeholder = 'Ingredient';
  name.required = true;

  const quantity = document.createElement('input');
  quantity.dataset.ingredientQuantity = '';
  quantity.setAttribute('aria-label', 'Quantity');
  quantity.type = 'number';
  quantity.min = '0.001';
  quantity.step = 'any';
  quantity.required = true;

  const unit = document.createElement('select');
  unit.dataset.ingredientUnit = '';
  unit.setAttribute('aria-label', 'Unit');
  unit.required = true;
  const unitOptions = getRecipeUnitOptions();
  for (const option of unitOptions) {
    const optionElement = document.createElement('option');
    optionElement.value = option.abbreviation;
    optionElement.textContent = `${option.name} (${option.abbreviation})`;
    unit.appendChild(optionElement);
  }
  unit.value = unitOptions.find(option => option.abbreviation === 'pcs')?.abbreviation
    || unitOptions[0]?.abbreviation
    || '';

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn btn-danger btn-sm remove-ingredient-btn';
  remove.dataset.removeRecipeIngredient = '';
  remove.textContent = 'Remove';

  row.append(field('Ingredient', name), field('Quantity', quantity), field('Unit', unit), remove);
  container.append(row);
  name.focus();
}

const recipesContainer = document.getElementById('recipes-container');
recipesContainer.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  if (button.matches('[data-add-recipe-ingredient]')) {
    addRecipeIngredientRow(button.closest('form').querySelector('.recipe-ingredient-rows'));
  } else if (button.matches('[data-remove-recipe-ingredient]')) {
    const rows = button.closest('.recipe-ingredient-rows');
    if (rows.children.length === 1) {
      showToast('A recipe must have at least one ingredient.');
      return;
    }
    button.closest('.recipe-ingredient-row').remove();
  }
});

recipesContainer.addEventListener('submit', async (event) => {
  if (!event.target.matches('.recipe-edit-form')) return;
  event.preventDefault();

  const form = event.target;
  const saveButton = form.querySelector('button[type="submit"]');
  const ingredients = [...form.querySelectorAll('.recipe-ingredient-row')].map(row => ({
    name: row.querySelector('[data-ingredient-name]').value.trim(),
    quantity: Number(row.querySelector('[data-ingredient-quantity]').value),
    unit: row.querySelector('[data-ingredient-unit]').value.trim()
  }));
  saveButton.disabled = true;

  try {
    await api(`/recipes/${Number(form.dataset.recipeId)}`, {
      method: 'PUT',
      body: JSON.stringify({ ingredients })
    });
    showToast('Recipe ingredients updated. Shopping lists will use the new amounts.');
    await loadMealsAndRecipes();
  } catch (error) {
    showToast(error.message);
    saveButton.disabled = false;
  }
});

window.openAddMealModal = async () => {
  if (!availableMealRecipes.length) return;
  const values = await showFormModal({
    title: 'Plan a Meal',
    fields: [
      { name: 'planDate', label: 'Date', type: 'date', required: true },
      {
        name: 'mealType',
        label: 'Meal',
        type: 'select',
        value: 'breakfast',
        options: [
          { value: 'breakfast', label: 'Breakfast' },
          { value: 'lunch', label: 'Lunch' },
          { value: 'dinner', label: 'Dinner' }
        ]
      },
      {
        name: 'recipeId',
        label: 'Dish',
        type: 'select',
        value: availableMealRecipes[0].id,
        options: availableMealRecipes.map(recipe => ({
          value: recipe.id,
          label: recipe.title
        }))
      }
    ],
    submitText: 'Add to Plan'
  });
  if (!values) return;

  try {
    await api('/meal-plans', {
      method: 'POST',
      body: JSON.stringify({
        planDate: values.planDate,
        mealType: values.mealType,
        recipeId: Number(values.recipeId)
      })
    });
    showToast('Meal added to plan');
    await loadMealsAndRecipes();
  } catch (error) {
    showToast(error.message);
  }
};

window.toggleFavorite = async (id) => {
  await api(`/recipes/${id}/favorite`, { method: 'POST' });
  loadMealsAndRecipes();
};

window.deleteRecipe = async (id) => {
  const confirmed = await showConfirmModal({
    title: 'Delete Recipe',
    message: 'Remove this recipe from the Recipe Catalog? Planned meals using it will keep their title.',
    confirmText: 'Delete Recipe',
    danger: true
  });
  if (!confirmed) return;
  try {
    await api(`/recipes/${id}`, { method: 'DELETE' });
    showToast('Recipe deleted from catalog');
    await loadMealsAndRecipes();
  } catch (error) {
    showToast(error.message);
  }
};

window.toggleMealStatus = async (id, currentStatus) => {
  const nextStatus = currentStatus === 'cooked' ? 'planned' : 'cooked';
  await api(`/meal-plans/${id}`, { method: 'PUT', body: JSON.stringify({ status: nextStatus }) });
  showToast(`Meal marked as ${nextStatus}`);
  loadMealsAndRecipes();
};

window.editMealPlan = async (id, currentDate, currentType) => {
  const values = await showFormModal({
    title: 'Edit Planned Meal',
    fields: [
      { name: 'planDate', label: 'Date', type: 'date', value: currentDate, required: true },
      {
        name: 'mealType',
        label: 'Meal Type',
        type: 'select',
        value: currentType,
        options: [
          { value: 'breakfast', label: 'Breakfast' },
          { value: 'lunch', label: 'Lunch' },
          { value: 'dinner', label: 'Dinner' },
          { value: 'snack', label: 'Snack' }
        ]
      }
    ],
    submitText: 'Save Changes'
  });
  if (!values) return;
  await api(`/meal-plans/${id}`, { method: 'PUT', body: JSON.stringify({ planDate: values.planDate, mealType: values.mealType }) });
  showToast('Meal plan updated');
  loadMealsAndRecipes();
};

window.deleteMealPlan = async (id) => {
  const confirmed = await showConfirmModal({
    title: 'Delete Meal Plan',
    message: 'Remove this meal from your schedule?',
    confirmText: 'Delete Meal',
    danger: true
  });
  if (!confirmed) return;
  await api(`/meal-plans/${id}`, { method: 'DELETE' });
  showToast('Meal plan deleted');
  loadMealsAndRecipes();
};

document.getElementById('auto-shop-btn').addEventListener('click', async () => {
  const button = document.getElementById('auto-shop-btn');
  button.disabled = true;
  try {
    const res = await api('/meal-plans/auto-shopping-list', { method: 'POST' });
    showToast(res.message);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

// AI Suggestions
async function loadAISuggestions() {
  const diet = document.getElementById('ai-diet').value;
  const maxCalories = document.getElementById('ai-calories').value || null;
  const allergies = document.getElementById('ai-allergies').value.split(',').map(s => s.trim()).filter(Boolean);
  const container = document.getElementById('ai-suggestions-container');
  const submitButton = document.querySelector('#ai-filter-form button[type="submit"]');
  submitButton.disabled = true;
  container.innerHTML = '<div class="card muted" role="status">Generating dish suggestions with Gemini…</div>';

  try {
    const suggestions = await api('/ai/suggestions', {
      method: 'POST',
      body: JSON.stringify({ diet, maxCalories, allergies })
    });
    latestAISuggestions = suggestions;

    container.innerHTML = suggestions.length ? suggestions.map((s, index) => `
    <div class="card">
      <div class="section-header" style="margin-bottom:0.5rem">
        <div>
          <strong>${escapeHtml(s.title)}</strong>
          <span class="pill pill-green">Overall: ${s.scores.overall}%</span>
          <span class="pill">Feasibility: ${s.scores.feasibility}%</span>
          <span class="pill pill-orange">Waste Reduction: ${s.scores.wasteReduction}%</span>
        </div>
        <span class="muted">${s.nutrition.calories} kcal (${escapeHtml(s.nutrition.source)})</span>
      </div>
      <p>${escapeHtml(s.description)}</p>
      <p class="muted">${s.prepTimeMins} min prep</p>
      <p style="margin-top:0.5rem;font-size:0.85rem">
        <strong>✅ Available in Fridge:</strong> ${s.availableIngredients.map(i => `${escapeHtml(i.name)} (${formatQuantity(i.inFridgeQty)} ${escapeHtml(i.inFridgeUnit)} in fridge; ${formatQuantity(i.quantity)} ${escapeHtml(i.unit)} required${i.sufficient ? '' : ' — insufficient'}${i.expiringSoon ? '; expiring soon' : ''})`).join(', ') || 'None'}
      </p>
      <p style="margin-top:0.25rem;font-size:0.85rem">
        <strong>🛒 Missing Ingredients:</strong> ${s.missingIngredients.map(i => {
      const unitMismatch = i.unitMismatch
        ? `; on hand in other unit: ${i.incompatibleStock.map(stock => `${formatQuantity(stock.quantity)} ${escapeHtml(stock.unit)}`).join(', ')}`
        : '';
      return `${escapeHtml(i.name)} (${formatQuantity(i.quantity)} ${escapeHtml(i.unit)} more needed${unitMismatch})`;
    }).join(', ') || 'None — Ready to cook!'}
      </p>
      <details>
        <summary>Cooking instructions (${s.instructions.length} steps)</summary>
        <ol>${s.instructions.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
      </details>
      <button class="btn btn-outline btn-sm save-ai-recipe-btn" data-suggestion-index="${index}">Save to Recipe Catalog</button>
    </div>
    `).join('') : '<div class="card muted">No dishes matched these filters. Try changing the diet or allergy settings.</div>';
    container.querySelectorAll('.save-ai-recipe-btn').forEach(button => {
      button.addEventListener('click', () => saveAISuggestion(Number(button.dataset.suggestionIndex), button));
    });
  } catch (error) {
    latestAISuggestions = [];
    container.innerHTML = `<div class="card error-msg" role="alert">${escapeHtml(error.message)}</div>`;
  } finally {
    submitButton.disabled = false;
  }
}

async function saveAISuggestion(index, button) {
  const suggestion = latestAISuggestions[index];
  if (!suggestion) return;

  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    const savedRecipe = await api('/recipes', {
      method: 'POST',
      body: JSON.stringify({
        title: suggestion.title,
        description: suggestion.description,
        ingredients: suggestion.ingredients,
        instructions: suggestion.instructions,
        prepTimeMins: suggestion.prepTimeMins,
        calories: suggestion.nutrition.calories,
        dietaryTags: suggestion.dietaryTags
      })
    });
    button.textContent = 'Saved to Recipe Catalog';
    showToast(savedRecipe.alreadyExists
      ? 'This dish is already in the Recipe Catalog.'
      : 'Dish saved to Recipe Catalog and ready to plan.');
    await loadMealsAndRecipes();
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Save to Recipe Catalog';
    showToast(error.message);
  }
}

document.getElementById('ai-filter-form').addEventListener('submit', (e) => {
  e.preventDefault();
  loadAISuggestions();
});

// Reports
function formatReportDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function syncReportDateDisplay(input) {
  const display = input.closest('.reports-date-control')?.querySelector('.reports-date-display');
  if (display) display.textContent = input.value ? formatFridgeDate(input.value) : '';
}

function updateReportDateRange(period) {
  const fromInput = document.getElementById('reports-date-from');
  const toInput = document.getElementById('reports-date-to');
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let end = new Date(start);

  if (period === 'weekly') {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    end = new Date(start);
    end.setDate(end.getDate() + 6);
  } else if (period === 'monthly') {
    start.setDate(1);
    end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  } else if (period === 'yearly') {
    start.setMonth(0, 1);
    end = new Date(start.getFullYear(), 11, 31);
  } else if (period !== 'daily') {
    fromInput.value = '';
    toInput.value = '';
    syncReportDateDisplay(fromInput);
    syncReportDateDisplay(toInput);
    return;
  }

  fromInput.value = formatReportDateInput(start);
  toInput.value = formatReportDateInput(end);
  syncReportDateDisplay(fromInput);
  syncReportDateDisplay(toInput);
}

async function loadReports() {
  const periodSelect = document.getElementById('reports-period');
  const from = document.getElementById('reports-date-from').value;
  const to = document.getElementById('reports-date-to').value;
  const period = periodSelect.value;
  const query = new URLSearchParams();
  if (period === 'all_time' && from && to) {
    query.set('from', from);
    query.set('to', to);
  } else {
    query.set('period', period);
  }
  const data = await api(`/reports/summary?${query}`);
  document.getElementById('reports-summary').innerHTML = data.byAction.map(a => `
    <div class="card">
      <strong style="text-transform:uppercase">${escapeHtml(a.action_type)}</strong>
      <h2 style="margin:0.5rem 0">${escapeHtml(a.count)} events</h2>
      <p class="muted">Total Quantity: ${escapeHtml(a.total_qty)}</p>
    </div>
  `).join('');

  document.getElementById('reports-logs-body').innerHTML = data.activityLogs.length ? data.activityLogs.map(l => `
    <tr>
      <td>${escapeHtml(l.logged_at)}</td>
      <td>${escapeHtml(l.item_name)}</td>
      <td>${escapeHtml(l.category)}</td>
      <td>${escapeHtml(l.quantity)} ${escapeHtml(l.unit)}</td>
      <td><span class="pill">${escapeHtml(l.action_type)}</span></td>
      <td>${escapeHtml(l.performed_by || 'Unknown user')}</td>
    </tr>
  `).join('') : '<tr><td colspan="6" class="muted">No activity for this period.</td></tr>';
}

document.getElementById('reports-period').addEventListener('change', () => {
  updateReportDateRange(document.getElementById('reports-period').value);
  loadReports().catch(error => showToast(error.message));
});

for (const input of [
  document.getElementById('reports-date-from'),
  document.getElementById('reports-date-to')
]) {
  input.addEventListener('input', () => syncReportDateDisplay(input));
  input.addEventListener('change', () => syncReportDateDisplay(input));
}

document.getElementById('reports-date-form').addEventListener('submit', event => {
  event.preventDefault();
  const from = document.getElementById('reports-date-from').value;
  const to = document.getElementById('reports-date-to').value;
  if (!from || !to) {
    showToast('Choose both a start and end date.');
    return;
  }
  if (from > to) {
    showToast('The start date must be on or before the end date.');
    return;
  }

  const periodSelect = document.getElementById('reports-period');
  periodSelect.value = 'all_time';
  refreshCustomSelect(periodSelect);
  loadReports().catch(error => showToast(error.message));
});

document.getElementById('reports-date-clear-btn').addEventListener('click', () => {
  updateReportDateRange(document.getElementById('reports-period').value);
  loadReports().catch(error => showToast(error.message));
});

document.getElementById('reports-clear-btn').addEventListener('click', () => {
  const periodSelect = document.getElementById('reports-period');
  periodSelect.value = 'all_time';
  document.getElementById('reports-date-from').value = '';
  document.getElementById('reports-date-to').value = '';
  syncReportDateDisplay(document.getElementById('reports-date-from'));
  syncReportDateDisplay(document.getElementById('reports-date-to'));
  refreshCustomSelect(periodSelect);
  loadReports().catch(error => showToast(error.message));
});

// Admin
async function loadAdmin() {
  const [users, metrics, families, familyRequests] = await Promise.all([
    api('/admin/users'),
    api('/admin/metrics'),
    api('/admin/families'),
    api('/admin/family-join-requests')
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
      <td><strong>${escapeHtml(f.name)}</strong></td>
      <td><code>${escapeHtml(f.invite_code)}</code></td>
      <td>${escapeHtml(f.members || 'No members')} (${f.member_count})</td>
      <td>
        <div class="btn-group" style="margin-top:0">
          <button class="btn btn-outline btn-sm" onclick="manageFamilyMembers(${f.id})">Members</button>
          <button class="btn btn-outline btn-sm" onclick="editFamily(${f.id})">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteFamily(${f.id})">Delete</button>
        </div>
      </td>
    </tr>
  `).join('');
  document.getElementById('admin-family-requests').innerHTML = familyRequests.length ? `
    <h4>Open Family Invitations & Join Requests</h4>
    <div class="table-responsive">
      <table class="data-table">
        <thead><tr><th>Family</th><th>User</th><th>Role</th><th>State</th><th>Actions</th></tr></thead>
        <tbody>
          ${familyRequests.map(request => `
            <tr>
              <td>${escapeHtml(request.family_name)}</td>
              <td>${escapeHtml(request.name)}<br/><span class="muted">${escapeHtml(request.email)}</span></td>
              <td>${request.requested_role
                ? escapeHtml(String(request.requested_role).replace('_', ' '))
                : `<select id="admin-family-request-role-${request.id}" aria-label="Choose role for ${escapeHtml(request.name)}">
                    <option value="" selected disabled>Choose role</option>
                    <option value="homemaker">Homemaker</option>
                    <option value="family_member">Family Member</option>
                  </select>`}</td>
              <td>${request.status === 'invited' ? 'Invited' : 'Awaiting approval'}</td>
              <td><div class="btn-group" style="margin-top:0">
                <button class="btn btn-primary btn-sm" onclick="adminFamilyRequestAction(${request.id}, 'approve')">Approve</button>
                <button class="btn btn-outline btn-sm" onclick="adminFamilyRequestAction(${request.id}, 'reject')">Reject</button>
              </div></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  ` : '<p class="muted">No open invitations or join requests.</p>';
  if (adminSelectedFamilyId) await loadAdminFamilyMembers(adminSelectedFamilyId);
}

window.adminFamilyRequestAction = async (id, action) => {
  const body = {};
  if (action === 'approve') {
    const roleSelect = document.getElementById(`admin-family-request-role-${id}`);
    if (roleSelect && !roleSelect.value) {
      showToast('Choose a role before approving this invitation');
      return;
    }
    if (roleSelect) body.role = roleSelect.value;
  }
  try {
    const result = await api(`/admin/family-join-requests/${id}/${action}`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
    showToast(result.message);
    await loadAdmin();
  } catch (error) {
    showToast(error.message);
  }
};

window.manageFamilyMembers = async (familyId) => {
  adminSelectedFamilyId = familyId;
  await loadAdminFamilyMembers(familyId);
};

async function loadAdminFamilyMembers(familyId) {
  try {
    const data = await api(`/admin/families/${familyId}/members`);
    const card = document.getElementById('admin-family-members-card');
    document.getElementById('admin-family-members-title').textContent = `${data.family.name} Members`;
    document.getElementById('admin-family-members-list').innerHTML = data.members.length
      ? data.members.map(member => `
        <div class="family-member-row">
          <div>
            <strong>${escapeHtml(member.name)}</strong>
            <span class="pill">${escapeHtml(String(member.role).replace('_', ' '))}</span>
            <div class="muted">${escapeHtml(member.email)}</div>
          </div>
          <button type="button" class="btn btn-danger btn-sm" onclick="adminRemoveFamilyMember(${familyId}, ${member.id})">Remove</button>
        </div>
      `).join('')
      : '<p class="muted">This family has no members.</p>';
    card.classList.remove('hidden');
  } catch (error) {
    showToast(error.message);
  }
}

window.closeAdminFamilyMembers = () => {
  adminSelectedFamilyId = null;
  document.getElementById('admin-family-members-card').classList.add('hidden');
};

window.adminRemoveFamilyMember = async (familyId, userId) => {
  const confirmed = await showConfirmModal({
    title: 'Remove Family Member',
    message: 'Remove this person from the selected family?',
    confirmText: 'Remove Member'
  });
  if (!confirmed) return;
  try {
    const result = await api(`/admin/families/${familyId}/members/${userId}`, { method: 'DELETE' });
    showToast(result.message);
    await loadAdmin();
  } catch (error) {
    showToast(error.message);
  }
};

document.getElementById('admin-family-add-member-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!adminSelectedFamilyId) return;
  const form = event.currentTarget;
  const role = document.getElementById('admin-family-member-role').value;
  if (!role) {
    showToast('Choose a role for this family member');
    return;
  }
  try {
    const result = await api(`/admin/families/${adminSelectedFamilyId}/members`, {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('admin-family-member-email').value,
        role
      })
    });
    showToast(result.message);
    form.reset();
    await loadAdmin();
  } catch (error) {
    showToast(error.message);
  }
});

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
  if (!currentName || !currentCode) {
    const family = (await api('/admin/families')).find(item => item.id === id);
    if (!family) {
      showToast('Family group not found');
      return;
    }
    currentName = family.name;
    currentCode = family.invite_code;
  }
  const values = await showFormModal({
    title: 'Edit Family Group',
    fields: [
      { name: 'name', label: 'Group Name', type: 'text', value: currentName, required: true },
      { name: 'inviteCode', label: 'Invite Code', type: 'text', value: currentCode, required: true }
    ],
    submitText: 'Save Changes'
  });
  if (!values) return;
  const name = values.name.trim();
  const inviteCode = values.inviteCode.trim();
  if (!name || !inviteCode) return;
  await api(`/admin/families/${id}`, { method: 'PUT', body: JSON.stringify({ name, inviteCode }) });
  showToast('Family group updated');
  loadAdmin();
};

window.deleteFamily = async (id) => {
  const confirmed = await showConfirmModal({
    title: 'Delete Family Group',
    message: 'Delete this family group and its shared inventory, lists, meal plans, and family activity?',
    confirmText: 'Delete Group',
    danger: true
  });
  if (!confirmed) return;
  try {
    const result = await api(`/admin/families/${id}`, { method: 'DELETE' });
    if (adminSelectedFamilyId === id) window.closeAdminFamilyMembers();
    showToast(result.message);
    await loadAdmin();
  } catch (error) {
    showToast(error.message);
  }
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
  const values = await showFormModal({
    title: 'Edit User',
    fields: [
      { name: 'name', label: 'Full Name', type: 'text', value: currentName, required: true },
      { name: 'email', label: 'Email', type: 'email', value: currentEmail, required: true },
      {
        name: 'role',
        label: 'Role',
        type: 'select',
        value: currentRole,
        options: [
          { value: 'homemaker', label: 'Homemaker' },
          { value: 'family_member', label: 'Family Member' },
          { value: 'admin', label: 'Admin' }
        ]
      },
      {
        name: 'diet',
        label: 'Diet',
        type: 'select',
        value: currentPrefs.diet || 'balanced',
        options: [
          { value: 'balanced', label: 'Balanced' },
          { value: 'high-protein', label: 'High-Protein' },
          { value: 'low-carb', label: 'Low-Carb' },
          { value: 'vegetarian', label: 'Vegetarian' }
        ]
      },
      { name: 'maxCalories', label: 'Max Calories (optional)', type: 'number', value: currentPrefs.maxCalories || '', placeholder: 'Leave blank for none' },
      { name: 'allergies', label: 'Allergies (comma-separated)', type: 'text', value: (currentPrefs.allergies || []).join(', '), placeholder: 'e.g. peanuts, dairy' }
    ],
    submitText: 'Save User'
  });
  if (!values) return;
  const preferences = {
    diet: values.diet || 'balanced',
    maxCalories: values.maxCalories ? Number(values.maxCalories) : null,
    allergies: (values.allergies || '').split(',').map(s => s.trim()).filter(Boolean)
  };
  await api(`/admin/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: values.name.trim(),
      email: values.email.trim(),
      role: values.role,
      preferences
    })
  });
  showToast('User & preferences updated');
  loadAdmin();
};

window.toggleLockUser = async (id) => {
  const res = await api(`/admin/users/${id}/lock`, { method: 'PATCH' });
  showToast(res.message);
  loadAdmin();
};

window.deleteUser = async (id) => {
  const confirmed = await showConfirmModal({
    title: 'Delete User',
    message: 'Are you sure you want to permanently delete this user account?',
    confirmText: 'Delete User',
    danger: true
  });
  if (!confirmed) return;
  await api(`/admin/users/${id}`, { method: 'DELETE' });
  showToast('User deleted');
  loadAdmin();
};

initApp();
