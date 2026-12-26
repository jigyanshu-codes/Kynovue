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

  document.addEventListener('contextmenu', (e) => {
    if (!isEditable(e.target)) e.preventDefault();
  });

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
