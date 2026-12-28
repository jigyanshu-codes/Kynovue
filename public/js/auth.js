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

  function applyUser(u) {
    currentUser = u || null;
    window.__kvUser = currentUser;
    if (currentUser) {
      const initial = (currentUser.name || currentUser.email || 'U').trim().charAt(0).toUpperCase();
      if (avatarEl) {
        avatarEl.innerHTML = `<span class="kv-avatar-initial" style="background:${currentUser.avatarColor || '#e50914'}">${initial}</span>`;
      }
      if (pmTitle) pmTitle.textContent = currentUser.name || 'My Profile';
      if (pmSub) pmSub.textContent = `${(currentUser.myList || []).length} saved • ${(currentUser.watchHistory || []).length} watched`;
      if (pmEmail) pmEmail.textContent = currentUser.email || '';
      if (signOutBtn) signOutBtn.classList.remove('hide');
      // Hydrate localStorage so existing app UI stays synced seamlessly
      try {
        if (Array.isArray(currentUser.myList) && currentUser.myList.length) {
          localStorage.setItem('kv_mylist', JSON.stringify(currentUser.myList));
        }
        if (currentUser.audioPref !== undefined) {
          localStorage.setItem('kv_audio_pref', currentUser.audioPref);
        }
      } catch { /* ignore */ }
    } else {
      if (avatarEl) avatarEl.innerHTML = origAvatarHtml;
      if (pmTitle) pmTitle.textContent = 'Sign In / Sign Up';
      if (pmSub) pmSub.textContent = 'Sync Watch History, My List & Searches';
      if (signOutBtn) signOutBtn.classList.add('hide');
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
    applyUser(null);
    document.getElementById('profileMenu')?.classList.add('hide');
  });

  // Expose lightweight sync helpers for app.js & player.js
  window.__kvSyncSearch = (q) => {
    if (currentUser && q) api('/api/user/search-history', { query: q }).catch(() => {});
  };
  window.__kvSyncMyList = (item) => {
    if (currentUser && item?.id) api('/api/user/mylist', { item }).catch(() => {});
  };
  window.__kvSyncAudio = (audioPref) => {
    if (currentUser) api('/api/user/profile', { audioPref }).catch(() => {});
  };

  // Load current session silently
  api('/api/auth/me')
    .then((res) => applyUser(res.user))
    .catch(() => applyUser(null));
})();
