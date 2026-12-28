import { api } from './api.js';

const PLAYER_ICONS = {
  play: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M4 2.6Q4 .85 5.55 1.75L22.1 11.13Q23.65 12 22.1 12.87L5.55 22.25Q4 23.15 4 21.4Z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M5 2H10V22H5ZM14 2H19V22H14Z" fill="currentColor" stroke="none"/></svg>',
  volHigh: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M1.25 9H6L13 4V20L6 15H1.25ZM16 9Q17.6 12 16 15M18.65 6.8Q21.35 12 18.65 17.2M21 4.5Q25 12 21 19.5" stroke-width="1.8"/></svg>',
  volMed: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><g transform="translate(1.5 0)"><path d="M1.25 9H6L13 4V20L6 15H1.25ZM16 9Q17.6 12 16 15M18.65 6.8Q21.35 12 18.65 17.2" stroke-width="1.8"/></g></svg>',
  volLow: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><g transform="translate(3 0)"><path d="M1.25 9H6L13 4V20L6 15H1.25ZM16 9Q17.6 12 16 15" stroke-width="1.8"/></g></svg>',
  volMuted: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M1 9H5L11 5V19L5 15H1ZM15 8L23 16M23 8L15 16" stroke-width="1.9"/></svg>',
  fsEnter: '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M1.5 9V4H8M16 4H22.5V9M1.5 15V20H8M16 20H22.5V15" stroke-width="2"/></svg>',
  fsExit: '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M1 9H8V3M16 3V9H23M1 15H8V21M16 21V15H23" stroke-width="2"/></svg>',
  check: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="miter" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>'
};

const els = {
  shell: document.getElementById('playerShell'),
  backBtn: document.getElementById('playerBackBtn'),
  video: document.getElementById('videoElement'),
  spinner: document.getElementById('playerSpinner'),
  centerFeedback: document.getElementById('centerFeedback'),
  pauseOverlay: document.getElementById('pauseOverlay'),
  pauseLogo: document.getElementById('pauseLogo'),
  pauseTitle: document.getElementById('pauseTitle'),
  pauseEpSub: document.getElementById('pauseEpSub'),
  pauseEpTitle: document.getElementById('pauseEpTitle'),
  pauseEpDesc: document.getElementById('pauseEpDesc'),
  playerTitle: document.getElementById('playerTitle'),
  playerSubMeta: document.getElementById('playerSubMeta'),
  playerToast: document.getElementById('playerToast'),
  nextUpCard: document.getElementById('nextUpCard'),
  nextUpSec: document.getElementById('nextUpSec'),
  nextUpTitle: document.getElementById('nextUpTitle'),
  nextUpPlayBtn: document.getElementById('nextUpPlayBtn'),
  nextUpCancelBtn: document.getElementById('nextUpCancelBtn'),
  nextEpBtn: document.getElementById('nextEpBtn'),
  episodesBtn: document.getElementById('episodesBtn'),
  episodesPopover: document.getElementById('episodesPopover'),
  playerSeasonSelect: document.getElementById('playerSeasonSelect'),
  playerEpisodesList: document.getElementById('playerEpisodesList'),
  seekSlider: document.getElementById('seekSlider'),
  seekBuffered: document.getElementById('seekBuffered'),
  seekFill: document.getElementById('seekFill'),
  seekTooltip: document.getElementById('seekTooltip'),
  timeReadout: document.getElementById('timeReadout'),
  playPauseBtn: document.getElementById('playPauseBtn'),
  rewBtn: document.getElementById('rewBtn'),
  fwdBtn: document.getElementById('fwdBtn'),
  muteBtn: document.getElementById('muteBtn'),
  volumeSlider: document.getElementById('volumeSlider'),
  qualityBtn: document.getElementById('qualityBtn'),
  audioSubBtn: document.getElementById('audioSubBtn'),
  speedBtn: document.getElementById('speedBtn'),
  fitBtn: document.getElementById('fitBtn'),
  pipBtn: document.getElementById('pipBtn'),
  fsBtn: document.getElementById('fsBtn'),
  audioSubPopover: document.getElementById('audioSubPopover'),
  audioColWrap: document.getElementById('audioColWrap'),
  audioList: document.getElementById('audioList'),
  subList: document.getElementById('subList'),
  qualityPopover: document.getElementById('qualityPopover'),
  qualityList: document.getElementById('qualityList'),
  speedPopover: document.getElementById('speedPopover'),
  speedList: document.getElementById('speedList')
};

let hls = null;
let playlistSources = [];
let idleTimer = null;
let pauseOverlayTimer = null;
let toastTimer = null;
let currentVideoId = '';
let currentHistoryEntry = null;
let nextUpDismissed = false;
let nextUpId = '';
let lastSavedPosAt = 0;
let lastHistorySyncAt = 0;

function getKvCsrf() {
  const m = document.cookie.match(/(?:^|;\s*)kv_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

function syncHistoryToServer(entry, progressPct, force = false) {
  const now = Date.now();
  if (!force && now - lastHistorySyncAt < 9000) return;
  lastHistorySyncAt = now;
  const headers = {
    'Content-Type': 'application/json',
    'x-kv-token': getKvCsrf()
  };
  if (progressPct >= 94) {
    fetch('/api/user/history', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ action: 'remove', id: entry.id }),
      keepalive: true
    }).catch(() => {});
    return;
  }
  const dur = Number(els.video?.duration) || 0;
  const pos = Number(els.video?.currentTime) || 0;
  fetch('/api/user/history', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      entry: {
        id: entry.id,
        playId: entry.playId || currentVideoId || entry.id,
        title: entry.title || '',
        poster: entry.poster || '',
        backdrop: entry.backdrop || entry.poster || '',
        type: entry.type || 'm',
        position: Math.max(0, Math.floor(pos)),
        duration: Math.max(0, Math.floor(dur))
      }
    }),
    keepalive: true
  }).catch(() => {});
}

function saveContinueWatching(progressPct, forceSync = false) {
  if (!currentHistoryEntry || !currentHistoryEntry.id) return;
  try {
    const list = JSON.parse(localStorage.getItem('kv_history') || '[]');
    const filtered = (Array.isArray(list) ? list : []).filter(
      (x) => String(x.id) !== String(currentHistoryEntry.id)
    );
    if (progressPct >= 94) {
      localStorage.setItem('kv_history', JSON.stringify(filtered.slice(0, 12)));
      syncHistoryToServer(currentHistoryEntry, progressPct, true);
      return;
    }
    const entry = {
      ...currentHistoryEntry,
      progressPct: Math.max(4, Math.min(93, Math.round(progressPct))),
      updatedAt: Date.now()
    };
    localStorage.setItem('kv_history', JSON.stringify([entry, ...filtered].slice(0, 12)));
    syncHistoryToServer(entry, progressPct, forceSync);
  } catch { /* ignore storage errors */ }
}
let activeAudioId = -1;
let activeSubIdx = -1;
let activeQualityIdx = 0;

function showToast(msg) {
  if (!els.playerToast) return;
  els.playerToast.textContent = msg;
  els.playerToast.classList.remove('hide');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.playerToast.classList.add('hide'), 1700);
}

els.playPauseBtn.innerHTML = PLAYER_ICONS.play;
els.muteBtn.innerHTML = PLAYER_ICONS.volHigh;
els.fsBtn.innerHTML = PLAYER_ICONS.fsEnter;

function showCenterPulse(svg) {
  els.centerFeedback.classList.add('hide');
  void els.centerFeedback.offsetWidth;
  els.centerFeedback.innerHTML = svg;
  els.centerFeedback.classList.remove('hide');
}

function closeAllPopovers(except = null) {
  for (const pop of [els.audioSubPopover, els.qualityPopover, els.speedPopover, els.episodesPopover]) {
    if (pop && pop !== except) pop.classList.add('hide');
  }
}

function togglePopover(pop) {
  const willOpen = pop.classList.contains('hide');
  closeAllPopovers(willOpen ? pop : null);
  pop.classList.toggle('hide', !willOpen);
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function resetIdleTimer() {
  els.shell.classList.remove('idle');
  els.pauseOverlay.classList.add('hide');
  clearTimeout(idleTimer);
  clearTimeout(pauseOverlayTimer);
  if (!els.video.paused) {
    idleTimer = setTimeout(() => {
      closeAllPopovers();
      els.shell.classList.add('idle');
    }, 3000);
  } else {
    pauseOverlayTimer = setTimeout(() => {
      if (els.video.paused && !els.video.ended && els.audioSubPopover.classList.contains('hide')) {
        els.pauseOverlay.classList.remove('hide');
      }
    }, 2800);
  }
}

function updateMuteUi() {
  if (els.video.muted || els.video.volume === 0) {
    els.muteBtn.innerHTML = PLAYER_ICONS.volMuted;
  } else if (els.video.volume < 0.35) {
    els.muteBtn.innerHTML = PLAYER_ICONS.volLow;
  } else if (els.video.volume < 0.7) {
    els.muteBtn.innerHTML = PLAYER_ICONS.volMed;
  } else {
    els.muteBtn.innerHTML = PLAYER_ICONS.volHigh;
  }
}

function renderSpeedMenu() {
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  els.speedList.innerHTML = '';
  for (const rate of speeds) {
    const btn = document.createElement('button');
    btn.className = `nf-popover-item${els.video.playbackRate === rate ? ' active' : ''}`;
    btn.innerHTML = `<span class="nf-check-slot">${els.video.playbackRate === rate ? PLAYER_ICONS.check : ''}</span><span>${rate === 1 ? '1x (Normal)' : `${rate}x`}</span>`;
    btn.onclick = () => {
      els.video.playbackRate = rate;
      renderSpeedMenu();
      closeAllPopovers();
    };
    els.speedList.appendChild(btn);
  }
}

function getQualityTag(label) {
  const s = String(label || '').toLowerCase();
  if (s.includes('auto')) return { text: 'Recommended', isBadge: false };
  if (s.includes('2160') || s.includes('4k')) return { text: '4K', isBadge: true };
  if (s.includes('1080')) return { text: 'Full HD', isBadge: true };
  if (s.includes('720')) return { text: 'HD', isBadge: true };
  if (s.includes('480') || s.includes('360') || s.includes('sd')) return { text: 'SD', isBadge: true };
  return null;
}

function renderQualityMenu(items, selectedVal, onSelect) {
  els.qualityList.innerHTML = '';
  for (const q of items) {
    const btn = document.createElement('button');
    const isSelected = q.value === selectedVal;
    const tag = getQualityTag(q.label);
    const rightHtml = tag
      ? (tag.isBadge
          ? `<span class="nf-quality-badge">${tag.text}</span>`
          : `<span class="nf-quality-rec">${tag.text}</span>`)
      : '';
    btn.className = `nf-popover-item nf-quality-item${isSelected ? ' active' : ''}`;
    btn.innerHTML = `<span class="nf-quality-left"><span class="nf-check-slot">${isSelected ? PLAYER_ICONS.check : ''}</span><span>${q.label}</span></span>${rightHtml}`;
    btn.onclick = () => {
      onSelect(q.value);
      closeAllPopovers();
    };
    els.qualityList.appendChild(btn);
  }
}

function renderAudioMenu(tracks) {
  if (!tracks || tracks.length <= 1) {
    els.audioColWrap.classList.add('hide');
    return;
  }
  els.audioColWrap.classList.remove('hide');
  els.audioList.innerHTML = '';
  tracks.forEach((tr, i) => {
    const id = typeof tr.id === 'number' ? tr.id : i;
    const active = id === activeAudioId;
    const btn = document.createElement('button');
    btn.className = `nf-popover-item${active ? ' active' : ''}`;
    btn.innerHTML = `<span class="nf-check-slot">${active ? PLAYER_ICONS.check : ''}</span><span>${tr.name || tr.lang || `Audio ${i + 1}`}</span>`;
    btn.onclick = () => {
      if (hls) {
        hls.audioTrack = id;
        activeAudioId = id;
        if (tr.lang) localStorage.setItem('lang', tr.lang);
        renderAudioMenu(tracks);
      }
    };
    els.audioList.appendChild(btn);
  });
}

function renderSubtitleMenu(tracks) {
  els.subList.innerHTML = '';
  const all = [{ label: 'Off', idx: -1 }, ...(tracks || []).map((t, idx) => ({ label: t.label || t.language || `Sub ${idx + 1}`, idx }))];
  for (const item of all) {
    const active = item.idx === activeSubIdx;
    const btn = document.createElement('button');
    btn.className = `nf-popover-item${active ? ' active' : ''}`;
    btn.innerHTML = `<span class="nf-check-slot">${active ? PLAYER_ICONS.check : ''}</span><span>${item.label}</span>`;
    btn.onclick = () => {
      activeSubIdx = item.idx;
      Array.from(els.video.textTracks).forEach((tt, i) => {
        tt.mode = i === activeSubIdx ? 'showing' : 'disabled';
      });
      renderSubtitleMenu(tracks);
    };
    els.subList.appendChild(btn);
  }
}

function formatNumericResolution(label, height) {
  if (height && Number.isFinite(height)) return String(height);
  const s = String(label || '').trim().toLowerCase();
  if (s.includes('full') || s.includes('1080') || s === 'fhd') return '1080';
  if (s.includes('mid') || s.includes('720')) return '720';
  if (s.includes('low') || s.includes('480')) return '480';
  if (s.includes('360')) return '360';
  const m = s.match(/\d{3,4}/);
  return m ? m[0] : (label || 'Auto');
}

function loadStream(streamUrl, resumeTime = 0) {
  els.spinner.classList.remove('hide');
  if (hls) {
    hls.destroy();
    hls = null;
  }

  if (window.Hls && window.Hls.isSupported()) {
    const useExtLoader = api.isExtensionActive() && String(streamUrl).startsWith('https://');
    const BaseLoader = window.Hls.DefaultConfig.loader;
    class ExtensionHlsLoader extends BaseLoader {
      abort() {
        if (this.stats) this.stats.aborted = true;
      }
      destroy() {
        this.abort();
        this.context = null;
      }
      load(context, config, callbacks) {
        if (!context.url || !context.url.startsWith('https://')) {
          return super.load(context, config, callbacks);
        }
        const t0 = performance.now();
        const stats = {
          aborted: false,
          loaded: 0,
          total: 0,
          chunkCount: 0,
          bwEstimate: 0,
          retry: 0,
          loading: { start: t0, first: 0, end: 0 },
          parsing: { start: 0, end: 0 },
          buffering: { start: 0, first: 0, end: 0 }
        };
        this.context = context;
        this.stats = stats;
        const headers = {};
        if (Number.isFinite(context.rangeStart) && Number.isFinite(context.rangeEnd)) {
          headers.Range = `bytes=${context.rangeStart}-${context.rangeEnd - 1}`;
        }
        api.fetchBuffer(context.url, context.responseType || 'arraybuffer', headers).then(
          (res) => {
            if (stats.aborted) return;
            const now = performance.now();
            stats.loading.first = now;
            stats.loading.end = now;
            stats.loaded = res.byteLength || 0;
            stats.total = res.byteLength || 0;
            callbacks.onSuccess({ url: res.url || context.url, data: res.data }, stats, context, null);
          },
          (err) => {
            if (stats.aborted) return;
            callbacks.onError({ code: 0, text: err?.message || 'Extension load failed' }, context, null, stats);
          }
        );
      }
    }

    hls = new window.Hls({
      enableWorker: !useExtLoader,
      ...(useExtLoader ? { loader: ExtensionHlsLoader } : {})
    });
    hls.loadSource(streamUrl);
    hls.attachMedia(els.video);

    hls.on(window.Hls.Events.MANIFEST_PARSED, (_, data) => {
      const levels = data.levels || [];
      if (levels.length > 1) {
        const seenHeights = new Set();
        const levelItems = levels
          .map((l, idx) => ({ value: idx, height: l.height || 0, label: formatNumericResolution(l.name, l.height) }))
          .sort((a, b) => b.height - a.height)
          .filter((item) => {
            if (seenHeights.has(item.label)) return false;
            seenHeights.add(item.label);
            return true;
          });
        const items = [{ value: -1, label: 'Auto' }, ...levelItems];
        activeQualityIdx = -1;
        const onPickLevel = (val) => {
          activeQualityIdx = val;
          if (hls) hls.currentLevel = val;
          renderQualityMenu(items, val, onPickLevel);
        };
        renderQualityMenu(items, activeQualityIdx, onPickLevel);
      }
      if (resumeTime > 0) els.video.currentTime = resumeTime;
      els.video.play().catch(() => {
        els.playPauseBtn.innerHTML = PLAYER_ICONS.play;
      });
    });

    hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, (_, data) => {
      const tracks = data.audioTracks || [];
      const pref = (localStorage.getItem('lang') || localStorage.getItem('kv_audio_pref') || '').toLowerCase();
      const matchLang = (t, p) => {
        const c = String(t.lang || '').toLowerCase();
        const n = String(t.name || '').toLowerCase();
        if (p === 'hin' || p === 'hi' || p === 'hindi') {
          return c === 'hin' || c === 'hi' || c.startsWith('hi-') || n.includes('hindi');
        }
        if (p === 'eng' || p === 'en' || p === 'english') {
          return c === 'eng' || c === 'en' || c.startsWith('en-') || n.includes('english');
        }
        return (c && c.includes(p)) || (n && n.includes(p));
      };
      if (hls && tracks.length) {
        let targetTrack = pref ? tracks.find((t) => matchLang(t, pref)) : null;
        if (!targetTrack) {
          // Fallback to original/default audio track when preferred language isn't available
          targetTrack = tracks.find((t) => t.default || /original/i.test(t.name || '')) || tracks[0];
        }
        if (targetTrack) {
          const matchId = typeof targetTrack.id === 'number' ? targetTrack.id : tracks.indexOf(targetTrack);
          if (matchId >= 0 && hls.audioTrack !== matchId) hls.audioTrack = matchId;
        }
      }
      activeAudioId = typeof hls.audioTrack === 'number' ? hls.audioTrack : 0;
      renderAudioMenu(tracks);
    });

    hls.on(window.Hls.Events.AUDIO_TRACK_SWITCHED, (_, data) => {
      if (typeof data?.id === 'number') {
        activeAudioId = data.id;
        renderAudioMenu(hls?.audioTracks || []);
      }
    });

    hls.on(window.Hls.Events.ERROR, (_, data) => {
      if (data.fatal) {
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      }
    });
  } else if (els.video.canPlayType('application/vnd.apple.mpegurl')) {
    els.video.src = streamUrl;
    els.video.addEventListener(
      'loadedmetadata',
      () => {
        if (resumeTime > 0) els.video.currentTime = resumeTime;
        els.video.play().catch(() => {});
      },
      { once: true }
    );
  } else {
    els.spinner.classList.add('hide');
    els.playerSubMeta.textContent = 'HLS is not supported in this browser.';
  }
}

function attachSubtitles(tracks) {
  els.video.querySelectorAll('track').forEach((t) => t.remove());
  (tracks || []).forEach((tr, idx) => {
    const trackEl = document.createElement('track');
    trackEl.kind = 'subtitles';
    trackEl.label = tr.label || tr.language || `Sub ${idx + 1}`;
    trackEl.srclang = tr.language || 'en';
    if (api.isExtensionActive() && String(tr.file || '').startsWith('https://')) {
      api.fetchBuffer(tr.file, 'text')
        .then((res) => {
          trackEl.src = URL.createObjectURL(new Blob([res.data], { type: 'text/vtt' }));
        })
        .catch(() => {
          trackEl.src = tr.file;
        });
    } else {
      trackEl.src = tr.file;
    }
    els.video.appendChild(trackEl);
  });
  activeSubIdx = -1;
  renderSubtitleMenu(tracks);
}

// ── Control bindings ──────────────────────────────────────────────────────
els.playPauseBtn.onclick = () => {
  if (els.video.paused) {
    els.video.play();
    showCenterPulse(PLAYER_ICONS.play);
  } else {
    els.video.pause();
    showCenterPulse(PLAYER_ICONS.pause);
  }
};

els.video.addEventListener('play', () => {
  els.playPauseBtn.innerHTML = PLAYER_ICONS.pause;
  els.spinner.classList.add('hide');
  els.pauseOverlay.classList.add('hide');
  resetIdleTimer();
});
els.video.addEventListener('pause', () => {
  els.playPauseBtn.innerHTML = PLAYER_ICONS.play;
  els.shell.classList.remove('idle');
  const dur = els.video.duration || 0;
  if (dur > 0) saveContinueWatching((els.video.currentTime / dur) * 100, true);
  resetIdleTimer();
});
els.video.addEventListener('waiting', () => els.spinner.classList.remove('hide'));
els.video.addEventListener('playing', () => els.spinner.classList.add('hide'));
els.video.addEventListener('canplay', () => els.spinner.classList.add('hide'));
els.video.addEventListener('click', () => {
  closeAllPopovers();
  els.playPauseBtn.click();
});

els.rewBtn.onclick = () => { els.video.currentTime = Math.max(0, els.video.currentTime - 10); };
els.fwdBtn.onclick = () => { els.video.currentTime = Math.min(els.video.duration || 0, els.video.currentTime + 10); };

els.muteBtn.onclick = () => {
  els.video.muted = !els.video.muted;
  updateMuteUi();
};
els.volumeSlider.oninput = () => {
  els.video.volume = Number(els.volumeSlider.value);
  els.video.muted = els.video.volume === 0;
  updateMuteUi();
};

els.audioSubBtn.onclick = (e) => {
  e.stopPropagation();
  togglePopover(els.audioSubPopover);
};
els.qualityBtn.onclick = (e) => {
  e.stopPropagation();
  togglePopover(els.qualityPopover);
};
els.speedBtn.onclick = (e) => {
  e.stopPropagation();
  renderSpeedMenu();
  togglePopover(els.speedPopover);
};

if (els.episodesBtn) {
  els.episodesBtn.onclick = (e) => {
    e.stopPropagation();
    togglePopover(els.episodesPopover);
  };
}

if (els.fitBtn) {
  els.fitBtn.onclick = () => {
    const isCover = els.video.classList.toggle('fit-cover');
    showToast(isCover ? 'Aspect: Fill Screen' : 'Aspect: Original');
  };
}

if (els.pipBtn) {
  if (!document.pictureInPictureEnabled) {
    els.pipBtn.classList.add('hide');
  } else {
    els.pipBtn.onclick = async () => {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await els.video.requestPictureInPicture();
      } catch {
        showToast('Picture-in-Picture unavailable');
      }
    };
  }
}

els.video.addEventListener('dblclick', (e) => {
  const rect = els.video.getBoundingClientRect();
  if (e.clientX < rect.left + rect.width / 2) {
    els.video.currentTime = Math.max(0, els.video.currentTime - 10);
    showToast('-10s');
  } else {
    els.video.currentTime = Math.min(els.video.duration || 0, els.video.currentTime + 10);
    showToast('+10s');
  }
});

function updateBufferedBar() {
  if (!els.seekBuffered || !els.video.duration || !els.video.buffered?.length) return;
  const dur = els.video.duration;
  const end = els.video.buffered.end(els.video.buffered.length - 1);
  els.seekBuffered.style.width = `${Math.min(100, (end / dur) * 100)}%`;
}

els.video.addEventListener('progress', updateBufferedBar);

document.addEventListener('click', (e) => {
  if (!e.target.closest('.nf-popover') && !e.target.closest('.controls-right')) {
    closeAllPopovers();
  }
});

els.video.addEventListener('timeupdate', () => {
  const dur = els.video.duration || 0;
  const cur = els.video.currentTime || 0;
  if (dur > 0) {
    const pct = (cur / dur) * 100;
    els.seekSlider.value = String(pct);
    els.seekFill.style.width = `${pct}%`;
    updateBufferedBar();

    if (currentVideoId && Math.abs(cur - lastSavedPosAt) >= 4) {
      lastSavedPosAt = cur;
      if (pct >= 94) localStorage.removeItem(`kv_pos_${currentVideoId}`);
      else if (cur > 10) localStorage.setItem(`kv_pos_${currentVideoId}`, String(Math.floor(cur)));
      saveContinueWatching(pct);
    }

    if (nextUpId && !nextUpDismissed && dur > 30) {
      const remaining = Math.max(0, dur - cur);
      const windowSec = 12;
      if (remaining <= windowSec) {
        const pctFill = Math.min(100, Math.max(0, ((windowSec - remaining) / windowSec) * 100));
        const fillEl = document.getElementById('nextUpFill');
        if (fillEl) fillEl.style.width = `${pctFill.toFixed(1)}%`;
        if (els.nextUpSec) els.nextUpSec.textContent = String(Math.ceil(remaining));
        els.nextUpCard?.classList.remove('hide');
        if (remaining <= 0.25) {
          try { sessionStorage.setItem('kv_active_play_id', String(nextUpId)); } catch { /* ignore */ }
          window.location.href = '/player';
        }
      } else {
        els.nextUpCard?.classList.add('hide');
      }
    }
  }
  els.timeReadout.textContent = dur > 0 ? `-${formatTime(Math.max(0, dur - cur))}` : formatTime(cur);
});

els.seekSlider.addEventListener('input', () => {
  const dur = els.video.duration || 0;
  const pct = Number(els.seekSlider.value);
  els.seekFill.style.width = `${pct}%`;
  if (dur > 0) {
    els.video.currentTime = (pct / 100) * dur;
  }
});

els.seekSlider.addEventListener('mousemove', (e) => {
  const dur = els.video.duration || 0;
  if (!dur) return;
  const rect = els.seekSlider.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  els.seekTooltip.textContent = formatTime(ratio * dur);
  els.seekTooltip.style.left = `${ratio * rect.width}px`;
  els.seekTooltip.classList.remove('hide');
});
els.seekSlider.addEventListener('mouseleave', () => els.seekTooltip.classList.add('hide'));

els.fsBtn.onclick = () => {
  if (!document.fullscreenElement) els.shell.requestFullscreen?.();
  else document.exitFullscreen?.();
};
document.addEventListener('fullscreenchange', () => {
  els.fsBtn.innerHTML = document.fullscreenElement ? PLAYER_ICONS.fsExit : PLAYER_ICONS.fsEnter;
});

window.addEventListener('pageshow', () => {
  document.body.classList.remove('page-leaving');
});

if (els.backBtn) {
  els.backBtn.addEventListener('click', (e) => {
    e.preventDefault();
    document.body.classList.add('page-leaving');
    setTimeout(() => {
      window.location.href = els.backBtn.getAttribute('href') || '/';
    }, 180);
  });
}

els.shell.addEventListener('mousemove', resetIdleTimer);
document.addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  const k = e.key.toLowerCase();
  if (e.code === 'Space' || k === 'k') {
    e.preventDefault();
    els.playPauseBtn.click();
  } else if (e.code === 'ArrowLeft' || k === 'j') {
    els.rewBtn.click();
    showToast('-10s');
  } else if (e.code === 'ArrowRight' || k === 'l') {
    els.fwdBtn.click();
    showToast('+10s');
  } else if (e.code === 'ArrowUp') {
    e.preventDefault();
    els.video.volume = Math.min(1, els.video.volume + 0.05);
    els.video.muted = false;
    els.volumeSlider.value = String(els.video.volume);
    updateMuteUi();
    showToast(`Volume ${Math.round(els.video.volume * 100)}%`);
  } else if (e.code === 'ArrowDown') {
    e.preventDefault();
    els.video.volume = Math.max(0, els.video.volume - 0.05);
    els.video.muted = els.video.volume === 0;
    els.volumeSlider.value = String(els.video.volume);
    updateMuteUi();
    showToast(`Volume ${Math.round(els.video.volume * 100)}%`);
  } else if (k === 'f') {
    els.fsBtn.click();
  } else if (k === 'm') {
    els.muteBtn.click();
    showToast(els.video.muted ? 'Muted' : 'Unmuted');
  } else if (k === 'p') {
    els.pipBtn?.click();
  } else if (k === 'c') {
    if (els.video.textTracks.length > 0) {
      activeSubIdx = activeSubIdx === -1 ? 0 : -1;
      Array.from(els.video.textTracks).forEach((tt, i) => {
        tt.mode = i === activeSubIdx ? 'showing' : 'disabled';
      });
      showToast(activeSubIdx >= 0 ? 'Subtitles: On' : 'Subtitles: Off');
    }
  } else if (k === 'n' && nextUpId) {
    try { sessionStorage.setItem('kv_active_play_id', String(nextUpId)); } catch { /* ignore */ }
    window.location.href = '/player';
  } else if (/^[0-9]$/.test(e.key) && els.video.duration) {
    els.video.currentTime = (Number(e.key) / 10) * els.video.duration;
    showToast(`${Number(e.key) * 10}%`);
  } else if (e.key === 'Escape') {
    closeAllPopovers();
  }
});

function renderPlayerEpisodes(episodes) {
  if (!els.playerEpisodesList) return;
  els.playerEpisodesList.innerHTML = '';
  for (const ep of episodes || []) {
    const isActive = String(ep.id) === String(currentVideoId);
    const savedPos = Number(localStorage.getItem(`kv_pos_${ep.id}`)) || 0;
    const progPct = isActive ? 35 : (savedPos > 10 ? 60 : 0);
    const thumbSrc = ep.img || ep.thumb || `https://imgcdn.kim/poster/341/${encodeURIComponent(ep.id)}.jpg`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nf-ep-row${isActive ? ' active' : ''}`;
    btn.innerHTML = `
      <div class="nf-ep-top">
        <span class="nf-ep-num">${ep.ep || '•'}</span>
        <span class="nf-ep-name">${ep.t || `Episode ${ep.ep}`}</span>
        <span class="nf-ep-prog-track"><span class="nf-ep-prog-fill" style="width:${progPct}%"></span></span>
      </div>
      <div class="nf-ep-detail">
        <img class="nf-ep-thumb" src="${thumbSrc}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
        <div class="nf-ep-copy">
          <div class="nf-ep-desc">${ep.desc || ep.ep_desc || ep.summary || 'Watch this episode now.'}</div>
          <div class="nf-ep-dur">${ep.time || ''}</div>
        </div>
      </div>
    `;
    btn.onclick = () => {
      try { sessionStorage.setItem('kv_active_play_id', String(ep.id)); } catch { /* ignore */ }
      window.location.href = '/player';
    };
    els.playerEpisodesList.appendChild(btn);
  }
}

async function initEpisodesDrawer(seriesId, currentSeasonNum) {
  if (!seriesId || !els.episodesBtn) return;
  try {
    const series = await api.getTitle(seriesId);
    if (!series || !Array.isArray(series.season) || series.season.length === 0) return;
    els.episodesBtn.classList.remove('hide');
    const targetSeason =
      series.season.find((s) => String(s.s) === String(currentSeasonNum)) || series.season[0];
    els.playerSeasonSelect.innerHTML = series.season
      .map(
        (s) =>
          `<option value="${s.id}" ${s.id === targetSeason.id ? 'selected' : ''}>Season ${s.s} (${s.ep} EP)</option>`
      )
      .join('');
    if (String(targetSeason.s) === '1' && Array.isArray(series.episodes)) {
      renderPlayerEpisodes(series.episodes);
    } else {
      const epRes = await api.getEpisodes(targetSeason.id, seriesId);
      renderPlayerEpisodes(epRes.episodes || []);
    }
    els.playerSeasonSelect.onchange = async () => {
      const epRes = await api.getEpisodes(els.playerSeasonSelect.value, seriesId);
      renderPlayerEpisodes(epRes.episodes || []);
    };
  } catch { /* ignore */ }
}

async function init() {
  if (window.__kvGatePromise) {
    const allowed = await window.__kvGatePromise;
    if (!allowed) return;
  }
  const params = new URLSearchParams(window.location.search);
  const storedId = (() => { try { return sessionStorage.getItem('kv_active_play_id') || ''; } catch { return ''; } })();
  const videoId = params.get('id') || storedId || '81262746';
  try {
    if (window.location.pathname !== '/' || window.location.search) {
      history.replaceState(null, '', '/');
    }
  } catch { /* ignore */ }
  currentVideoId = videoId;

  if (els.nextUpCancelBtn) {
    els.nextUpCancelBtn.onclick = () => {
      nextUpDismissed = true;
      els.nextUpCard?.classList.add('hide');
    };
  }

  try {
    const tokenRes = await api.playToken(videoId);
    const meta = await api.getPlayerMeta(videoId, tokenRes.h || '', tokenRes.playerBase || '');

    const titleText = meta.title || `Title #${videoId}`;
    const parentId = meta.type === 't' && meta.series_id ? String(meta.series_id) : String(videoId);
    currentHistoryEntry = {
      id: parentId,
      playId: String(videoId),
      title: titleText,
      type: meta.type || 'm',
      year: meta.year || '',
      runtime: meta.runtime || '',
      ua: meta.ua || '',
      hdsd: 'HD',
      poster: meta.poster || (/^tmdb-/.test(parentId)
        ? `/api/poster/${encodeURIComponent(parentId)}.svg`
        : `https://imgcdn.kim/poster/341/${encodeURIComponent(parentId)}.jpg`)
    };
    saveContinueWatching(6, true);
    els.playerTitle.textContent = titleText;
    els.pauseTitle.textContent = titleText;
    els.pauseTitle.classList.remove('hide');
    if (els.pauseLogo && meta.logo) {
      els.pauseLogo.alt = titleText;
      els.pauseLogo.onload = () => {
        els.pauseLogo.classList.remove('hide');
        els.pauseTitle.classList.add('hide');
      };
      els.pauseLogo.onerror = () => {
        els.pauseLogo.classList.add('hide');
        els.pauseTitle.classList.remove('hide');
      };
      els.pauseLogo.src = meta.logo;
    }
    document.title = `${titleText} - Kynovue`;

    if (meta.type === 't' && meta.eptitle) {
      els.playerSubMeta.textContent = `S${meta.senum || 1}:E${meta.epnum || 1}  ${meta.eptitle}`;
      els.pauseEpSub.textContent = `Season ${meta.senum || 1}: Ep. ${meta.epnum || 1}`;
      els.pauseEpTitle.textContent = meta.eptitle;
      els.pauseEpDesc.textContent = meta.epdesc || meta.maindesc || '';
    } else {
      els.playerSubMeta.textContent = [meta.year, meta.ua, meta.runtime].filter(Boolean).join(' • ');
      els.pauseEpSub.textContent = [meta.year, meta.ua, meta.runtime].filter(Boolean).join(' • ');
      els.pauseEpTitle.textContent = '';
      els.pauseEpDesc.textContent = meta.maindesc || meta.desc || '';
    }

    if (meta.nextep) {
      nextUpId = String(meta.nextep);
      els.nextEpBtn.classList.remove('hide');
      els.nextEpBtn.onclick = () => {
        try { sessionStorage.setItem('kv_active_play_id', String(meta.nextep)); } catch { /* ignore */ }
        window.location.href = '/player';
      };
      if (els.nextUpTitle) els.nextUpTitle.textContent = `${titleText} • Next Episode`;
      if (els.nextUpPlayBtn) els.nextUpPlayBtn.onclick = els.nextEpBtn.onclick;
    }

    if (meta.type === 't' && meta.series_id) {
      localStorage.setItem(`SE${meta.series_id}`, videoId);
      initEpisodesDrawer(meta.series_id, meta.senum || '1');
    }

    const pl = await api.getPlaylist(videoId, meta.title || '', meta.time || '', meta.h || '', {
      mode: tokenRes.mode || meta.mode || '',
      playerBase: meta.playerBase || tokenRes.playerBase || '',
      tmdbId: meta.tmdbId || '',
      imdbId: meta.imdbId || '',
      year: meta.year || '',
      type: meta.type || '',
      senum: meta.senum || '',
      epnum: meta.epnum || ''
    });
    const entry = Array.isArray(pl) ? pl[0] : null;
    playlistSources = entry?.sources || [];

    if (playlistSources.length === 0) {
      throw new Error('No playable HLS sources returned.');
    }

    const isFallbackStream = entry?.mode === 'fallback' || meta.mode === 'fallback';
    const hasLangSources = playlistSources.some((s) => s.language);

    if (hasLangSources) {
      const langs = [];
      for (const s of playlistSources) {
        if (s.language && !langs.includes(s.language)) langs.push(s.language);
      }
      if (langs.length > 0 && els.audioColWrap && els.audioList) {
        const pref = (localStorage.getItem('lang') || localStorage.getItem('kv_audio_pref') || '').toLowerCase();
        const matchPref = (l) => {
          const s = String(l || '').toLowerCase();
          if (pref === 'hin' || pref === 'hi' || pref === 'hindi') return s === 'hin' || s === 'hi' || s.includes('hindi');
          if (pref === 'eng' || pref === 'en' || pref === 'english') return s === 'eng' || s === 'en' || s.includes('english');
          return pref && s.includes(pref);
        };
        let activeLang = (pref && langs.find(matchPref))
          || (playlistSources.find((s) => s.default) || playlistSources[0])?.language
          || langs[0];
        const renderFallbackAudioMenu = () => {
          if (langs.length <= 1) {
            els.audioColWrap.classList.add('hide');
            return;
          }
          els.audioColWrap.classList.remove('hide');
          els.audioList.innerHTML = '';
          for (const lang of langs) {
            const active = lang === activeLang;
            const btn = document.createElement('button');
            btn.className = `nf-popover-item${active ? ' active' : ''}`;
            btn.innerHTML = `<span class="nf-check-slot">${active ? PLAYER_ICONS.check : ''}</span><span>${lang}</span>`;
            btn.onclick = () => {
              activeLang = lang;
              const matchIdx = playlistSources.findIndex((s) => s.language === lang);
              if (matchIdx >= 0) {
                activeQualityIdx = matchIdx;
                loadStream(playlistSources[matchIdx].file, els.video.currentTime);
              }
              renderFallbackAudioMenu();
            };
            els.audioList.appendChild(btn);
          }
        };
        renderFallbackAudioMenu();
      }
    }

    if (playlistSources.length > 1) {
      const defIdx = Math.max(0, playlistSources.findIndex((s) => s.default));
      activeQualityIdx = defIdx;
      const items = playlistSources.map((s, idx) => ({
        value: idx,
        label: s.language ? s.label : formatNumericResolution(s.label, null)
      }));
      const selectQuality = (val) => {
        activeQualityIdx = val;
        const chosen = playlistSources[val];
        if (chosen) loadStream(chosen.file, els.video.currentTime);
        renderQualityMenu(items, val, selectQuality);
      };
      renderQualityMenu(items, activeQualityIdx, selectQuality);
    }

    attachSubtitles(entry?.tracks || []);
    renderSpeedMenu();

    const defaultSource = playlistSources.find((s) => s.default) || playlistSources[0];
    const savedPos = Number(localStorage.getItem(`kv_pos_${videoId}`) || 0);
    if (savedPos > 10) {
      showToast(`Resumed at ${formatTime(savedPos)}`);
    } else if (isFallbackStream) {
      showToast('Standard stream mode');
    }
    loadStream(defaultSource.file, savedPos > 10 ? savedPos : 0);
  } catch (err) {
    els.spinner.classList.add('hide');
    els.playerTitle.textContent = 'Playback Error';
    els.playerSubMeta.textContent = err.message;
  }
}

// ─── CLI Live Telemetry & Remote Control (when launched with ?cli=<sid>) ──
(function initCliBridge() {
  const params = new URLSearchParams(window.location.search);
  const cliSid = params.get('cli');
  if (!cliSid) return;
  const videoId = params.get('id') || '';

  let closedSent = false;
  function sendClose() {
    if (closedSent) return;
    closedSent = true;
    try {
      const payload = JSON.stringify({ sid: cliSid });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/cli/close', new Blob([payload], { type: 'text/plain' }));
      } else {
        fetch('/api/cli/close', { method: 'POST', body: payload, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
      }
    } catch { /* ignore */ }
  }

  window.addEventListener('pagehide', sendClose);
  window.addEventListener('beforeunload', sendClose);

  function handleRemoteCmd(cmd) {
    if (!cmd || !els.video) return;
    if (cmd === 'toggle') {
      if (els.video.paused) els.video.play().catch(() => {});
      else els.video.pause();
    } else if (cmd === 'seek_back') {
      els.video.currentTime = Math.max(0, (els.video.currentTime || 0) - 10);
      showToast('-10s');
    } else if (cmd === 'seek_fwd') {
      const dur = Number.isFinite(els.video.duration) ? els.video.duration : Infinity;
      els.video.currentTime = Math.min(dur, (els.video.currentTime || 0) + 10);
      showToast('+10s');
    } else if (cmd === 'close') {
      sendClose();
      window.close();
    }
  }

  const sendBeat = () => {
    if (closedSent) return;
    const payload = {
      sid: cliSid,
      id: videoId,
      title: els.playerTitle?.textContent || document.title.replace(/\s*-\s*Kynovue$/, ''),
      currentTime: Number(els.video?.currentTime) || 0,
      duration: Number.isFinite(els.video?.duration) ? els.video.duration : 0,
      paused: Boolean(els.video?.paused),
      ended: Boolean(els.video?.ended),
      speed: Number(els.video?.playbackRate) || 1,
      volume: els.video?.muted ? 0 : (Number(els.video?.volume) || 0)
    };
    fetch('/api/cli/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then((r) => r.json())
      .then((data) => {
        if (data && data.cmd) handleRemoteCmd(data.cmd);
      })
      .catch(() => {});
  };

  sendBeat();
  setInterval(sendBeat, 1000);
})();

window.addEventListener('pagehide', () => {
  const dur = els.video?.duration || 0;
  if (dur > 0) saveContinueWatching((els.video.currentTime / dur) * 100, true);
});
window.addEventListener('beforeunload', () => {
  const dur = els.video?.duration || 0;
  if (dur > 0) saveContinueWatching((els.video.currentTime / dur) * 100, true);
});

init();
