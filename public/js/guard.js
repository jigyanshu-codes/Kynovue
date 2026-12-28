// Client anti-copy, source-protection & DevTools guard
(() => {
  if (window.location.pathname === '/blocked' || window.location.pathname === '/setup') return;

  let triggered = false;
  function trip() {
    if (triggered) return;
    triggered = true;
    try {
      const vid = document.getElementById('videoElement');
      if (vid && typeof vid.pause === 'function') vid.pause();
    } catch { /* ignore */ }
    window.location.replace('/blocked');
  }

  const isEditable = (el) => el && /INPUT|TEXTAREA|SELECT/.test(el.tagName);

  // Custom Kynovue right-click context menu (replaces native browser menu)
  let ctxMenu = null;

  function closeCtxMenu() {
    if (!ctxMenu) return;
    ctxMenu.classList.remove('is-open');
    ctxMenu.style.display = 'none';
  }

  function ensureCtxMenu() {
    if (ctxMenu) return ctxMenu;
    ctxMenu = document.createElement('div');
    ctxMenu.id = 'kvContextMenu';
    ctxMenu.className = 'kv-ctx-menu';
    ctxMenu.setAttribute('role', 'menu');
    ctxMenu.style.display = 'none';
    document.body.appendChild(ctxMenu);
    return ctxMenu;
  }

  function addItem(menu, label, shortcut, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kv-ctx-item';
    btn.setAttribute('role', 'menuitem');
    const text = document.createElement('span');
    text.textContent = label;
    btn.appendChild(text);
    if (shortcut) {
      const kbd = document.createElement('span');
      kbd.className = 'kv-ctx-kbd';
      kbd.textContent = shortcut;
      btn.appendChild(kbd);
    }
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeCtxMenu();
      onClick();
    });
    menu.appendChild(btn);
  }

  function addSep(menu) {
    const sep = document.createElement('div');
    sep.className = 'kv-ctx-sep';
    menu.appendChild(sep);
  }

  function openCtxMenu(e) {
    const menu = ensureCtxMenu();
    menu.innerHTML = '';

    const brand = document.createElement('div');
    brand.className = 'kv-ctx-header';
    brand.innerHTML = '<img src="/img/logo.svg" alt="" width="15" height="18" class="kv-ctx-logo"><span>Kynovue</span>';
    menu.appendChild(brand);
    addSep(menu);

    const video = document.getElementById('videoElement');
    if (video) {
      addItem(menu, video.paused ? 'Play' : 'Pause', 'Space', () => {
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      });
      addItem(menu, video.muted ? 'Unmute' : 'Mute', 'M', () => {
        video.muted = !video.muted;
      });
      addItem(menu, document.fullscreenElement ? 'Exit Fullscreen' : 'Fullscreen', 'F', () => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else (document.getElementById('playerShell') || document.documentElement).requestFullscreen?.().catch(() => {});
      });
      if (document.pictureInPictureEnabled) {
        addItem(menu, document.pictureInPictureElement ? 'Exit PiP' : 'Picture in Picture', 'P', () => {
          if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
          else video.requestPictureInPicture?.().catch(() => {});
        });
      }
      addSep(menu);
      addItem(menu, 'Back to Browse', 'Esc', () => {
        const back = document.getElementById('playerBackBtn');
        if (back) back.click();
        else window.location.href = '/';
      });
      addItem(menu, 'Reload Stream', '⌘R', () => window.location.reload());
    } else {
      const card = e.target && e.target.closest ? e.target.closest('.title-card, .rank-card, .related-card') : null;
      if (card) {
        const cardId = card.dataset?.post || '';
        const titleEl = card.querySelector('.title-card-name, .card-title, .rank-title, h4');
        const rawTitle = (card.dataset?.title || (titleEl && titleEl.textContent) || '').trim();
        const shortTitle = rawTitle ? rawTitle.slice(0, 26) : '';
        const isContinue = card.dataset?.continue === '1';
        const actions = window.__kvCardActions;

        if (cardId && actions) {
          addItem(menu, shortTitle ? `Play "${shortTitle}"` : 'Play Title', '', () => actions.playById(cardId));
          addItem(menu, 'More Info', '', () => actions.openInfo(cardId, card));
          const inList = actions.hasInMyList(cardId);
          addItem(menu, inList ? 'Remove from My List' : 'Add to My List', '', () => {
            actions.toggleMyList(cardId, {
              title: rawTitle,
              poster: card.dataset?.poster || '',
              type: card.dataset?.type || 'm'
            });
          });
          if (isContinue) {
            addItem(menu, 'Remove from Continue Watching', '', () => actions.removeFromContinue(cardId));
          }
        } else {
          addItem(menu, shortTitle ? `Open "${shortTitle}"` : 'Open Title', '', () => card.click());
        }
        addSep(menu);
      }

      addItem(menu, 'Home', '', () => {
        const tab = document.querySelector('.navigation-tab[data-filter="all"]');
        if (tab) tab.click();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      addItem(menu, 'Search', '/', () => {
        const toggle = document.getElementById('searchToggle');
        const input = document.getElementById('searchInput');
        if (toggle && input && document.activeElement !== input) toggle.click();
        setTimeout(() => input && input.focus(), 40);
      });
      addItem(menu, 'My Kynovue', '', () => {
        const tab = document.querySelector('.navigation-tab[data-filter="mylist"]');
        if (tab) tab.click();
      });
      addItem(menu, 'Play Something', '', () => {
        const btn = document.getElementById('openLuckyBtn');
        if (btn) btn.click();
      });
      addSep(menu);
      addItem(menu, 'Copy Site Link', '', () => {
        navigator.clipboard?.writeText(window.location.origin).catch(() => {});
      });
      addItem(menu, 'Reload', '⌘R', () => window.location.reload());
    }

    menu.style.display = 'block';
    menu.style.left = '0px';
    menu.style.top = '0px';
    const rect = menu.getBoundingClientRect();
    const pad = 10;
    const x = Math.min(Math.max(pad, e.clientX), window.innerWidth - rect.width - pad);
    const y = Math.min(Math.max(pad, e.clientY), window.innerHeight - rect.height - pad);
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.classList.add('is-open');
  }

  document.addEventListener('contextmenu', (e) => {
    if (isEditable(e.target)) {
      closeCtxMenu();
      return;
    }
    e.preventDefault();
    openCtxMenu(e);
  });

  document.addEventListener('click', (e) => {
    if (ctxMenu && !ctxMenu.contains(e.target)) closeCtxMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeCtxMenu();
  });
  window.addEventListener('scroll', closeCtxMenu, { passive: true });
  window.addEventListener('resize', closeCtxMenu, { passive: true });
  window.addEventListener('blur', closeCtxMenu);

  document.addEventListener('dragstart', (e) => {
    if (e.target && (e.target.tagName === 'IMG' || e.target.tagName === 'VIDEO')) {
      e.preventDefault();
    }
  });

  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = (e.key || '').toLowerCase();
    if (
      e.key === 'F12' ||
      (mod && (key === 'u' || key === 's')) ||
      (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
      (e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'c' || key === 'u'))
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 's' && !(mod && key === 's')) trip();
    }
  }, true);

  // Docked DevTools size-delta check + undocked debugger timing trap
  function checkDevTools() {
    if (triggered) return;
    const wDiff = window.outerWidth - window.innerWidth;
    const hDiff = window.outerHeight - window.innerHeight;
    if (wDiff > 220 || hDiff > 240) {
      trip();
      return;
    }
    const t0 = performance.now();
    // eslint-disable-next-line no-debugger
    debugger;
    if (performance.now() - t0 > 120) {
      trip();
    }
  }

  setInterval(checkDevTools, 900);
})();
