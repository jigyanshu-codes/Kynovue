// Kynovue Accounts, Sign In / Sign Up & Cloud Sync
(() => {
  const modal = document.getElementById('authModal');
  if (!modal) return;

  const openBtn = document.getElementById('openAuthBtn');
  const closeBtn = document.getElementById('authCloseBtn');
  const signOutBtn = document.getElementById('pmSignOutBtn');
  const pmTitle = document.getElementById('pmAuthTitle');
  const pmSub = document.getElementById('pmAuthSub');
  const pmEmail = document.getElementById('pmUserEmail');
  const avatarEl = document.getElementById('profileAvatar');
  const avatarSection = document.getElementById('pmAvatarSection');
  const avatarOpts = document.querySelectorAll('#pmAvatarGrid .pm-avatar-opt');
  const AVATAR_OPTIONS = ['red', 'blue', 'yellow', 'teal', 'purple', 'pink'];
  const form = document.getElementById('authForm');
  const nameWrap = document.getElementById('authNameWrap');
  const nameInput = document.getElementById('authName');
  const emailInput = document.getElementById('authEmail');
  const passInput = document.getElementById('authPassword');
  const errEl = document.getElementById('authError');
  const submitBtn = document.getElementById('authSubmitBtn');
  const tabs = modal.querySelectorAll('[data-auth-tab]');

  let mode = 'login';
  let currentUser = null;
  const origAvatarHtml = avatarEl ? avatarEl.innerHTML : '';

  function getCsrf() {
    const m = document.cookie.match(/(?:^|;\s*)kv_csrf=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  async function api(path, body) {
    const opts = {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers: { 'x-kv-token': getCsrf() }
    };
    if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(path, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  }

  function setHeaderAvatar(avatarKey, label) {
    if (!avatarEl) return;
    const key = AVATAR_OPTIONS.includes(avatarKey) ? avatarKey : 'red';
    const img = document.createElement('img');
    img.className = 'kv-avatar-img';
    img.src = `/img/avatars/${key}.png`;
    img.alt = label || 'Profile';
    img.width = 32;
    img.height = 32;
    avatarEl.innerHTML = '';
    avatarEl.appendChild(img);
    avatarOpts.forEach((btn) => btn.classList.toggle('active', btn.dataset.avatar === key));
  }

  function applyUser(u) {
    currentUser = u || null;
    window.__kvUser = currentUser;
    if (currentUser) {
      const avatarKey = AVATAR_OPTIONS.includes(currentUser.avatar) ? currentUser.avatar : 'red';
      setHeaderAvatar(avatarKey, currentUser.name || currentUser.email || 'Profile');
      if (avatarSection) avatarSection.classList.remove('hide');
      if (pmTitle) pmTitle.textContent = currentUser.name || 'My Profile';
      if (pmSub) pmSub.textContent = `${(currentUser.myList || []).length} saved • ${(currentUser.watchHistory || []).length} watched`;
      if (pmEmail) pmEmail.textContent = currentUser.email || '';
      if (signOutBtn) signOutBtn.classList.remove('hide');
      const statusEl = document.getElementById('profileStatusText');
      if (statusEl) statusEl.textContent = 'Account synced';
      // Hydrate localStorage per account so every user sees ONLY their own data
      try {
        const listIds = Array.isArray(currentUser.myList)
          ? currentUser.myList.map((x) => String(typeof x === 'string' ? x : x.id)).filter(Boolean)
          : [];
        localStorage.setItem('nm_mylist', JSON.stringify(listIds));
        localStorage.setItem('kv_mylist', JSON.stringify(currentUser.myList || []));
        const hist = Array.isArray(currentUser.watchHistory)
          ? currentUser.watchHistory.map((h) => ({
              ...h,
              poster: h.poster || h.backdrop || `/api/poster/${encodeURIComponent(h.id)}.svg`,
              progressPct: h.duration > 0 ? Math.min(98, Math.max(4, Math.round((h.position / h.duration) * 100))) : 10
            }))
          : [];
        localStorage.setItem('kv_history', JSON.stringify(hist));
        const pref = currentUser.audioPref || '';
        localStorage.setItem('kv_audio_pref', pref);
        localStorage.setItem('lang', pref);
      } catch { /* ignore */ }
      if (window.__kvCardActions?.applyUserData) window.__kvCardActions.applyUserData(currentUser);
    } else {
      if (avatarEl) avatarEl.innerHTML = origAvatarHtml;
      if (avatarSection) avatarSection.classList.add('hide');
      avatarOpts.forEach((btn) => btn.classList.remove('active'));
      if (pmTitle) pmTitle.textContent = 'Sign In / Sign Up';
      if (pmSub) pmSub.textContent = 'Sync Watch History, My List & Searches';
      if (signOutBtn) signOutBtn.classList.add('hide');
      const statusEl = document.getElementById('profileStatusText');
      if (statusEl) statusEl.textContent = 'Online';
    }
  }

  function setMode(next) {
    mode = next;
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.authTab === mode));
    nameWrap.classList.toggle('hide', mode !== 'register');
    passInput.autocomplete = mode === 'register' ? 'new-password' : 'current-password';
    submitBtn.textContent = mode === 'register' ? 'Create Account' : 'Sign In';
    errEl.classList.add('hide');
  }

  function openModal() {
    document.getElementById('profileMenu')?.classList.add('hide');
    setMode('login');
    modal.classList.remove('hide');
    setTimeout(() => emailInput.focus(), 60);
  }

  function closeModal() {
    modal.classList.add('hide');
  }

  openBtn?.addEventListener('click', () => {
    if (!currentUser) openModal();
  });
  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  tabs.forEach((t) => t.addEventListener('click', () => setMode(t.dataset.authTab)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.classList.add('hide');
    submitBtn.disabled = true;
    const prevText = submitBtn.textContent;
    submitBtn.textContent = 'Please wait…';
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = mode === 'register'
        ? { name: nameInput.value.trim(), email: emailInput.value.trim(), password: passInput.value }
        : { email: emailInput.value.trim(), password: passInput.value };
      const res = await api(endpoint, payload);
      applyUser(res.user);
      closeModal();
      form.reset();
    } catch (err) {
      errEl.textContent = err.message || 'Authentication failed.';
      errEl.classList.remove('hide');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = prevText;
    }
  });

  signOutBtn?.addEventListener('click', async () => {
    await api('/api/auth/logout', {}).catch(() => {});
    try {
      localStorage.removeItem('nm_mylist');
      localStorage.removeItem('kv_mylist');
      localStorage.removeItem('kv_history');
    } catch { /* ignore */ }
    applyUser(null);
    if (window.__kvCardActions?.applyUserData) window.__kvCardActions.applyUserData(null);
    document.getElementById('profileMenu')?.classList.add('hide');
  });

  avatarOpts.forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!currentUser) return;
      const next = btn.dataset.avatar;
      if (!AVATAR_OPTIONS.includes(next)) return;
      const prev = currentUser.avatar || 'red';
      currentUser.avatar = next;
      setHeaderAvatar(next, currentUser.name || currentUser.email || 'Profile');
      try {
        const res = await api('/api/user/profile', { avatar: next });
        if (res.user) applyUser(res.user);
      } catch {
        currentUser.avatar = prev;
        setHeaderAvatar(prev, currentUser.name || currentUser.email || 'Profile');
      }
    });
  });

  // Expose lightweight sync helpers for app.js & player.js
  window.__kvSyncSearch = (q) => {
    if (currentUser && q) api('/api/user/search-history', { query: q }).catch(() => {});
  };
  window.__kvSyncMyList = (item) => {
    if (currentUser && item?.id) api('/api/user/mylist', { item, action: item.action }).catch(() => {});
  };
  window.__kvRemoveHistory = (id) => {
    if (currentUser && id) api('/api/user/history', { action: 'remove', id }).catch(() => {});
  };
  window.__kvSyncAudio = (audioPref) => {
    if (currentUser) api('/api/user/profile', { audioPref }).catch(() => {});
  };

  // Load current session silently
  api('/api/auth/me')
    .then((res) => applyUser(res.user))
    .catch(() => applyUser(null));
})();
