'use strict';

const readline = require('readline');
const { spawn } = require('child_process');
const path = require('path');
const store = require('./store');
const resolver = require('./resolver');
const player = require('./player');
const posters = require('./posters');

const ESC = '\x1b[';
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED_BG = '\x1b[48;2;229;9;20m';
const RED_FG = '\x1b[38;2;229;9;20m';
const WHITE = '\x1b[38;2;245;245;245m';
const GRAY = '\x1b[38;2;150;150;160m';
const DARK_BORDER = '\x1b[38;2;58;58;68m';
const GREEN = '\x1b[38;2;74;222;128m';
const AMBER = '\x1b[38;2;251;191;36m';
const SEL_BG = '\x1b[48;2;36;22;24m';
const PANEL_BG = '\x1b[48;2;18;18;22m';
const APP_BG = '\x1b[48;2;12;12;14m';

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*m/g, '');
}

function clip(str, max) {
  const s = String(str || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (max <= 0) return '';
  if (s.length <= max) return s;
  return max > 1 ? s.slice(0, max - 1) + '…' : s.slice(0, max);
}

function pad(str, width) {
  const plainLen = stripAnsi(str).length;
  if (plainLen >= width) return str;
  return str + ' '.repeat(width - plainLen);
}

function wrapText(text, width, maxLines = 4) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if (!line) line = w;
    else if (line.length + 1 + w.length <= width) line += ' ' + w;
    else {
      lines.push(line);
      if (lines.length >= maxLines) return lines;
      line = w;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function runTui() {
  let proto = posters.detectProtocol();
  let isHdProto = proto === 'kitty' || proto === 'iterm2';
  const modeCycle = ['ascii', 'card', 'halfblock'];
  let repaintTimer = null;
  let spinnerTimer = null;
  let spinnerIdx = 0;
  let playTimer = null;
  let pollTimer = null;
  let catTick = 0;
  let catX = 6;
  let catDir = 1;
  let hitBoxes = [];
  const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

  function formatClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function stopPlayTracking() {
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function startPlayTracking() {
    stopPlayTracking();
    playTimer = setInterval(() => {
      catTick++;
      const paused = Boolean(state.nowPlaying?.paused);
      if (!paused) {
        catX += catDir;
        if (catX >= 42) catDir = -1;
        if (catX <= 2) catDir = 1;
      }
      if (state.view === 'playing') render();
    }, 180);

    pollTimer = setInterval(async () => {
      const np = state.nowPlaying;
      if (!np || !np.sessionId || state.view !== 'playing') return;
      const snap = await player.pollSession(np.sessionId, np.baseUrl);
      if (!snap) return;

      if (snap.connected) {
        np.connected = true;
        if (snap.state) {
          np.currentTime = snap.state.currentTime;
          np.duration = snap.state.duration;
          np.paused = snap.state.paused;
          np.ended = snap.state.ended;
          np.speed = snap.state.speed;
          np.volume = snap.state.volume;
        }
        if (snap.closed) {
          const summary = `${np.displayTitle} (${formatClock(np.currentTime)} / ${formatClock(np.duration)})`;
          stopPlayTracking();
          state.nowPlaying = null;
          state.view = state.detail ? 'detail' : 'home';
          state.status = `Closed player — ${summary}`;
          render();
          return;
        }
      } else if (Date.now() - np.startedAt > 25000) {
        stopPlayTracking();
        state.nowPlaying = null;
        state.view = state.detail ? 'detail' : 'home';
        state.status = 'Player window did not connect. Returned to Episodes.';
        render();
      }
    }, 850);
  }

  function startSpinner() {
    if (spinnerTimer) return;
    spinnerTimer = setInterval(() => {
      spinnerIdx = (spinnerIdx + 1) % SPINNER_FRAMES.length;
      render();
    }, 90);
  }

  function stopSpinner() {
    if (spinnerTimer) {
      clearInterval(spinnerTimer);
      spinnerTimer = null;
    }
  }

  function cyclePosterMode() {
    process.stdout.write(posters.clearKittyGraphics(proto));
    const idx = modeCycle.indexOf(proto);
    proto = modeCycle[(idx + 1) % modeCycle.length];
    isHdProto = false;
    setStatus(`Poster mode: ${proto.toUpperCase()} (press v to switch)`);
  }

  function renderPosterLines(item, w, h) {
    if (isHdProto) return Array.from({ length: h }, () => `${PANEL_BG}${' '.repeat(w)}${RESET}`);
    if (proto === 'ascii') return posters.getAsciiPosterLines(item, w, h, scheduleRepaint);
    if (proto === 'halfblock') return posters.getHalfBlockLines(item, w, h, scheduleRepaint);
    return posters.getStyledCardLines(item, w, h, scheduleRepaint);
  }

  function addHitBox(x1, y1, x2, y2, action) {
    hitBoxes.push({ x1, y1, x2, y2, action });
  }

  const state = {
    view: 'home', // 'home' | 'search' | 'detail'
    rows: resolver.getHomeRows(),
    rowIdx: 0,
    itemIdx: 0,
    searchQuery: '',
    searchResults: [],
    searchIdx: 0,
    searchTyping: true,
    detail: null,
    detailEpisodes: [],
    detailSeasonIdx: 0,
    detailEpIdx: 0,
    loading: false,
    loadingLabel: '',
    loadingSub: '',
    nowPlaying: null,
    status: '',
    busy: false,
    prevView: 'home'
  };

  function scheduleRepaint() {
    if (repaintTimer) return;
    repaintTimer = setTimeout(() => {
      repaintTimer = null;
      render();
    }, 60);
  }

  function setStatus(msg) {
    state.status = String(msg || '');
    render();
  }

  function enterAltScreen() {
    process.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h');
  }

  function exitAltScreen() {
    process.stdout.write(posters.clearKittyGraphics(proto) + '\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l');
  }

  function cleanup() {
    stopSpinner();
    stopPlayTracking();
    if (repaintTimer) clearTimeout(repaintTimer);
    if (process.stdin.isTTY) {
      try { process.stdin.setRawMode(false); } catch { /* ignore */ }
    }
    exitAltScreen();
  }

  function renderHeader(cols) {
    const hasCookie = store.hasSessionCookie() || process.env.KYNOVUE_LOCAL !== '1';
    const modeBadge = hasCookie
      ? `${GREEN}${BOLD} CINEMA ${RESET}`
      : `${AMBER}${BOLD} STANDARD ${RESET}`;
    const posterTag = `${GRAY}${isHdProto ? `HD:${proto}` : proto.toUpperCase()}${RESET}`;
    const browserOk = Boolean(player.findAppBrowser());
    const playerBadge = browserOk ? `${GRAY}player:app${RESET}` : `${GRAY}player:web${RESET}`;
    const brand = `${RED_BG}${WHITE}${BOLD} K ${RESET} ${BOLD}${WHITE}KYNOVUE${RESET}`;
    const left = `${brand}  ${modeBadge}`;
    const right = `${posterTag}  ${playerBadge}  ${GRAY}${state.view.toUpperCase()}${RESET}`;
    const gap = Math.max(1, cols - stripAnsi(left).length - stripAnsi(right).length);
    return `${APP_BG}${left}${' '.repeat(gap)}${right}${RESET}`;
  }

  function renderFooter(cols) {
    const hints = state.view === 'playing'
      ? 'Space Play/Pause   ←→ Seek ±10s   x Close Player Window   Esc Back to Episodes   q Quit'
      : state.view === 'detail'
        ? 'Enter/p Play in Player Window   ↑↓ Episode   s Season   v Style   m My List   r Login   Esc Back   q Quit'
        : state.view === 'search'
          ? (state.searchTyping
              ? 'Type title   Enter Search   ↓ Browse cards   Esc Back'
              : '←→↑↓ Cards   Enter Info   p Play   v Style   / Search   Esc Back')
          : '←→/Wheel Cards   ↑↓ Category   Enter/Click Info   p Play   v Style   / Search   m List   r Login   q Quit';
    const text = state.status ? `${AMBER}${clip(state.status, cols - 2)}${RESET}` : `${GRAY}${clip(hints, cols - 2)}${RESET}`;
    return `${PANEL_BG} ${pad(text, cols - 1)}${RESET}`;
  }

  // Builds a horizontal row of rounded poster cards. Returns { lines, overlays }.
  function buildCardRow(items, selectedIdx, cols, cardW, posterH, startY, scrollOverride = null, onCardClick = null) {
    const totalCardW = cardW + 2; // borders
    const gap = 1;
    const perScreen = Math.max(1, Math.floor((cols + gap) / (totalCardW + gap)));
    const startIdx = scrollOverride !== null
      ? scrollOverride
      : Math.max(0, Math.min(items.length - perScreen, selectedIdx - Math.floor(perScreen / 2)));
    const visible = items.slice(startIdx, startIdx + perScreen);

    const rowCount = posterH + 4; // top border + poster + title + meta + bottom border
    const out = Array.from({ length: rowCount }, () => '');
    const overlays = [];

    visible.forEach((item, vi) => {
      const realIdx = startIdx + vi;
      const isSel = realIdx === selectedIdx;
      const borderCol = isSel ? RED_FG : DARK_BORDER;
      const innerBg = isSel ? SEL_BG : APP_BG;
      const sep = vi > 0 ? ' '.repeat(gap) : '';
      const xPos = 1 + vi * (totalCardW + gap);

      if (typeof onCardClick === 'function') {
        addHitBox(xPos, startY, xPos + totalCardW - 1, startY + rowCount - 1, () => onCardClick(realIdx, item));
      }

      const isStd = String(item.id).startsWith('tmdb-');
      const badge = isStd ? `${AMBER}STD${RESET}` : `${GREEN}HD${RESET}`;
      const saved = store.isInMyList(item.id) ? `${RED_FG}*${RESET}` : '';
      const metaRaw = [item.type === 't' ? 'TV' : 'FILM', item.year].filter(Boolean).join('·');
      const metaLeft = `${saved}${metaRaw}`;

      const posterLines = renderPosterLines(item, cardW, posterH);

      if (isHdProto) {
        const buf = posters.getPosterBuffer(item.id);
        if (buf) {
          overlays.push(posters.buildGraphicsOverlay(proto, buf, xPos + 1, startY + 1, cardW, posterH));
        } else {
          posters.ensurePosterFetched(item, scheduleRepaint);
        }
      }

      out[0] += `${sep}${borderCol}╭${'─'.repeat(cardW)}╮${RESET}`;
      for (let py = 0; py < posterH; py++) {
        out[1 + py] += `${sep}${borderCol}│${RESET}${posterLines[py]}${borderCol}│${RESET}`;
      }
      const titleLine = clip(item.title, cardW - 2);
      out[1 + posterH] += `${sep}${borderCol}│${RESET}${innerBg} ${BOLD}${WHITE}${pad(titleLine, cardW - 1)}${RESET}${borderCol}│${RESET}`;
      const metaPad = Math.max(0, cardW - 2 - stripAnsi(metaLeft).length - stripAnsi(badge).length);
      out[2 + posterH] += `${sep}${borderCol}│${RESET}${innerBg} ${GRAY}${metaLeft}${RESET}${' '.repeat(metaPad)}${badge} ${borderCol}│${RESET}`;
      out[3 + posterH] += `${sep}${borderCol}╰${'─'.repeat(cardW)}╯${RESET}`;
    });

    return { lines: out, overlays, perScreen, startIdx };
  }

  function renderHome(cols, bodyHeight) {
    const overlays = [];
    const lines = [];
    const activeRow = state.rows[state.rowIdx] || { title: 'Catalog', items: [] };
    const items = activeRow.items || [];
    const focused = items[state.itemIdx] || null;

    // 1. Hero spotlight for focused title
    const heroPosterW = Math.min(20, Math.max(12, Math.floor(cols * 0.16)));
    const heroPosterH = Math.max(5, Math.min(9, Math.floor(bodyHeight * 0.34)));
    const heroTextW = Math.max(20, cols - heroPosterW - 7);

    if (focused) {
      const pLines = renderPosterLines(focused, heroPosterW, heroPosterH);
      if (isHdProto) {
        const buf = posters.getPosterBuffer(focused.id);
        if (buf) overlays.push(posters.buildGraphicsOverlay(proto, buf, 3, 4, heroPosterW, heroPosterH));
        else posters.ensurePosterFetched(focused, scheduleRepaint);
      }

      const isStd = String(focused.id).startsWith('tmdb-');
      const modePill = isStd
        ? `${AMBER}${BOLD} STANDARD ${RESET}`
        : `${GREEN}${BOLD} CINEMA ${RESET}`;
      const savedPill = store.isInMyList(focused.id) ? `  ${GREEN}✓ My List${RESET}` : '';
      const meta = [focused.type === 't' ? 'SERIES' : 'FILM', focused.year, focused.runtime, focused.ua].filter(Boolean).join('  •  ');
      const heroInfo = [
        `${BOLD}${WHITE}${clip(focused.title, heroTextW)}${RESET}`,
        `${GRAY}${clip(meta, heroTextW)}${RESET}`,
        `${modePill}${savedPill}`,
        '',
        `${DIM}Press ${WHITE}Enter${DIM} for full info, languages & episodes${RESET}`,
        `${DIM}Press ${WHITE}p${DIM} to launch player window  •  ${WHITE}m${DIM} for My List${RESET}`
      ];

      lines.push(`${DARK_BORDER}╭${'─'.repeat(Math.max(1, cols - 2))}╮${RESET}`);
      for (let y = 0; y < heroPosterH; y++) {
        const rightText = pad(heroInfo[y] || '', heroTextW);
        lines.push(`${DARK_BORDER}│${RESET} ${pLines[y]}   ${rightText} ${DARK_BORDER}│${RESET}`);
      }
      lines.push(`${DARK_BORDER}╰${'─'.repeat(Math.max(1, cols - 2))}╯${RESET}`);
      addHitBox(1, 3, cols, 3 + heroPosterH + 1, () => openDetail(focused));
    }

    // 2. Category pills strip (switch with ↑↓ or click)
    const tabY = 3 + lines.length;
    const tabScroll = Math.max(0, state.rowIdx - 2);
    let tabLine = '';
    let tabX = 1;
    for (let i = tabScroll; i < state.rows.length; i++) {
      const label = clip(state.rows[i].title, 22);
      const pill = i === state.rowIdx
        ? `${RED_BG}${WHITE}${BOLD} ${label} ${RESET}`
        : `${PANEL_BG}${GRAY} ${label} ${RESET}`;
      const pillW = stripAnsi(pill).length;
      if (tabX - 1 + pillW + 1 > cols - 2) break;
      const rowTarget = i;
      addHitBox(tabX, tabY, tabX + pillW - 1, tabY, () => {
        state.rowIdx = rowTarget;
        state.itemIdx = 0;
        render();
      });
      tabLine += (tabLine ? ' ' : '') + pill;
      tabX += pillW + 1;
    }
    lines.push(tabLine);
    lines.push(`${DIM}${clip(activeRow.title, cols - 12)}  (${items.length} titles)${RESET}`);

    // 3. Poster card carousel
    const availH = bodyHeight - lines.length;
    const cardW = Math.min(20, Math.max(13, Math.floor((cols - 8) / 5) - 2));
    const posterH = Math.max(4, Math.min(9, availH - 4));
    const startY = 3 + lines.length;

    if (items.length > 0 && posterH >= 3) {
      const row = buildCardRow(items, state.itemIdx, cols, cardW, posterH, startY, null, (idx, item) => {
        if (state.itemIdx === idx) openDetail(item);
        else { state.itemIdx = idx; render(); }
      });
      lines.push(...row.lines);
      overlays.push(...row.overlays);
    }

    while (lines.length < bodyHeight) lines.push('');
    return { lines: lines.slice(0, bodyHeight), overlays };
  }

  function renderSearch(cols, bodyHeight) {
    const overlays = [];
    const lines = [];
    const cursor = state.searchTyping ? `${RED_FG}_${RESET}` : '';
    lines.push(`${BOLD}${RED_FG}SEARCH${RESET}  ${PANEL_BG} ${WHITE}${state.searchQuery}${cursor}${pad('', Math.max(0, cols - 12 - state.searchQuery.length))}${RESET}`);
    addHitBox(1, 3, cols, 3, () => { state.searchTyping = true; render(); });
    lines.push(`${DARK_BORDER}${'─'.repeat(cols)}${RESET}`);

    if (state.searchResults.length === 0) {
      lines.push('');
      lines.push(`${GRAY}  Type a movie or show name (e.g. Interstellar, Young Royals) and press Enter.${RESET}`);
      while (lines.length < bodyHeight) lines.push('');
      return { lines, overlays };
    }

    const cardW = Math.min(20, Math.max(14, Math.floor((cols - 8) / 5) - 2));
    const posterH = Math.max(4, Math.min(8, bodyHeight - 7));
    const totalCardW = cardW + 2;
    const perRow = Math.max(1, Math.floor((cols + 1) / (totalCardW + 1)));
    const rowBlockH = posterH + 4;
    const maxVisibleRows = Math.max(1, Math.floor((bodyHeight - 2) / rowBlockH));
    const selRow = Math.floor(state.searchIdx / perRow);
    const firstRow = Math.max(0, selRow - maxVisibleRows + 1);

    for (let r = firstRow; r < Math.min(firstRow + maxVisibleRows, Math.ceil(state.searchResults.length / perRow)); r++) {
      const chunk = state.searchResults.slice(r * perRow, r * perRow + perRow);
      const localSel = selRow === r && !state.searchTyping ? state.searchIdx % perRow : -1;
      const startY = 3 + lines.length;
      const rowOffset = r * perRow;
      const built = buildCardRow(chunk, localSel, cols, cardW, posterH, startY, 0, (localIdx, item) => {
        state.searchTyping = false;
        state.searchIdx = rowOffset + localIdx;
        openDetail(item);
      });
      lines.push(...built.lines);
      overlays.push(...built.overlays);
    }

    while (lines.length < bodyHeight) lines.push('');
    return { lines: lines.slice(0, bodyHeight), overlays };
  }

  function renderDetail(cols, bodyHeight) {
    const overlays = [];
    const lines = [];
    const d = state.detail || {};

    const posterW = Math.min(26, Math.max(14, Math.floor(cols * 0.24)));
    const posterH = Math.max(7, Math.min(13, Math.floor(bodyHeight * 0.56)));
    const infoW = Math.max(20, cols - posterW - 5);

    const pLines = renderPosterLines(d, posterW, posterH);
    if (isHdProto) {
      const buf = posters.getPosterBuffer(d.id);
      if (buf) overlays.push(posters.buildGraphicsOverlay(proto, buf, 2, 3, posterW, posterH));
      else posters.ensurePosterFetched(d, scheduleRepaint);
    }

    const isStd = String(d.id || '').startsWith('tmdb-') || (process.env.KYNOVUE_LOCAL === '1' && !store.hasSessionCookie());
    const modePill = isStd ? `${AMBER}${BOLD} STANDARD ${RESET}` : `${GREEN}${BOLD} CINEMA ${RESET}`;
    const langs = Array.isArray(d.lang) ? d.lang.map((l) => l.l || l).filter(Boolean) : [];
    const sortedLangs = [...langs].sort((a, b) => (/hindi/i.test(a) ? -1 : /hindi/i.test(b) ? 1 : 0));
    const langStr = sortedLangs.length
      ? sortedLangs.slice(0, 8).map((l) => (/hindi/i.test(l) ? `${GREEN}${BOLD}${l}${RESET}` : `${WHITE}${l}${RESET}`)).join(`${GRAY}, ${RESET}`)
      : `${AMBER}Auto (Hindi prioritized when available)${RESET}`;

    const info = [
      `${RED_FG}${BOLD}${d.type === 't' ? 'SERIES' : 'FILM'}${RESET}  ${modePill}  ${store.isInMyList(d.id) ? `${GREEN}✓ My List${RESET}` : `${GRAY}+ My List (m)${RESET}`}`,
      `${BOLD}${WHITE}${clip(d.title || 'Loading…', infoW)}${RESET}`,
      `${GRAY}${clip([d.year, d.ua, d.runtime, d.genre].filter(Boolean).join('  •  '), infoW)}${RESET}`,
      `${DIM}Audio:${RESET} ${langStr}`,
      ''
    ];
    for (const dl of wrapText(d.desc || d.m_desc || '', infoW, 4)) info.push(`${WHITE}${dl}${RESET}`);
    if (d.cast) info.push(`${DIM}Cast:${RESET} ${GRAY}${clip(d.cast, infoW - 6)}${RESET}`);
    info.push('');
    const actionRowIdx = info.length;
    info.push(`${RED_BG}${WHITE}${BOLD}  ▶ PLAY (Enter)  ${RESET}   ${PANEL_BG}${WHITE}  + My List (m)  ${RESET}   ${PANEL_BG}${GRAY}  Esc Back  ${RESET}`);
    const btnX = 1 + posterW + 4;
    const btnY = 3 + actionRowIdx;
    addHitBox(btnX, btnY, btnX + 17, btnY, () => playCurrentDetail());
    addHitBox(btnX + 21, btnY, btnX + 35, btnY, () => {
      if (!state.detail) return;
      const added = store.toggleMyList(state.detail);
      state.rows = resolver.getHomeRows();
      setStatus(added ? 'Added to My List' : 'Removed from My List');
    });
    addHitBox(btnX + 39, btnY, btnX + 50, btnY, () => {
      state.view = state.prevView || 'home';
      state.status = '';
      render();
    });

    const topRows = Math.max(posterH, info.length);
    for (let y = 0; y < topRows; y++) {
      const p = pLines[y] || ' '.repeat(posterW);
      lines.push(` ${p}   ${pad(info[y] || '', infoW)}`);
    }

    if (d.type === 't' && state.detailEpisodes.length > 0) {
      lines.push('');
      const seasons = Array.isArray(d.season) ? d.season : [];
      const curSeason = seasons[state.detailSeasonIdx] || { s: '1' };
      const seasonHeaderY = 3 + lines.length;
      addHitBox(1, seasonHeaderY, cols, seasonHeaderY, () => switchSeason());
      lines.push(`${RED_FG}▌${RESET} ${BOLD}${WHITE}Season ${curSeason.s}${RESET} ${GRAY}(${state.detailEpisodes.length} episodes — press s or click to switch season)${RESET}`);
      const avail = Math.max(2, bodyHeight - lines.length);
      const scroll = Math.max(0, state.detailEpIdx - Math.floor(avail / 2));
      for (let i = 0; i < avail; i++) {
        const idx = scroll + i;
        if (idx >= state.detailEpisodes.length) break;
        const ep = state.detailEpisodes[idx];
        const epY = 3 + lines.length;
        addHitBox(1, epY, cols, epY, () => {
          if (state.detailEpIdx === idx) playCurrentDetail();
          else { state.detailEpIdx = idx; render(); }
        });
        const row = `  E${String(ep.ep || idx + 1).padStart(2, '0')}  ${pad(clip(ep.t || `Episode ${idx + 1}`, Math.max(12, cols - 24)), Math.max(12, cols - 24))}  ${GRAY}${ep.time || ''}${RESET}`;
        lines.push(idx === state.detailEpIdx ? `${SEL_BG}${WHITE}${BOLD}${pad(row, cols)}${RESET}` : row);
      }
    }

    while (lines.length < bodyHeight) lines.push('');
    return { lines: lines.slice(0, bodyHeight), overlays };
  }

  function renderLoading(cols, bodyHeight) {
    const lines = [];
    const spin = `${RED_FG}${BOLD}${SPINNER_FRAMES[spinnerIdx]}${RESET}`;
    const pulseBar = (w) => `${PANEL_BG}${' '.repeat(Math.max(4, Math.floor(w)))}${RESET}`;
    const mid = Math.floor(bodyHeight / 2) - 4;

    // Subtle skeleton card row in background + centered status panel
    for (let y = 0; y < bodyHeight; y++) {
      if (y === mid) {
        const boxW = Math.min(54, cols - 4);
        const padL = Math.max(0, Math.floor((cols - boxW) / 2));
        lines.push(`${' '.repeat(padL)}${RED_FG}╭${'─'.repeat(boxW - 2)}╮${RESET}`);
      } else if (y === mid + 1) {
        const boxW = Math.min(54, cols - 4);
        const padL = Math.max(0, Math.floor((cols - boxW) / 2));
        const txt = `${spin}  ${BOLD}${WHITE}${clip(state.loadingLabel || 'Loading…', boxW - 8)}${RESET}`;
        lines.push(`${' '.repeat(padL)}${RED_FG}│${RESET}  ${pad(txt, boxW - 4)}${RED_FG}│${RESET}`);
      } else if (y === mid + 2) {
        const boxW = Math.min(54, cols - 4);
        const padL = Math.max(0, Math.floor((cols - boxW) / 2));
        const sub = `${GRAY}${clip(state.loadingSub || 'Fetching stream & audio tracks…', boxW - 6)}${RESET}`;
        lines.push(`${' '.repeat(padL)}${RED_FG}│${RESET}  ${pad(sub, boxW - 4)}${RED_FG}│${RESET}`);
      } else if (y === mid + 3) {
        const boxW = Math.min(54, cols - 4);
        const padL = Math.max(0, Math.floor((cols - boxW) / 2));
        const inner = boxW - 6;
        const pos = (spinnerIdx * 3) % Math.max(1, inner - 6);
        const bar = `${DARK_BORDER}${'─'.repeat(pos)}${RED_FG}${'━'.repeat(Math.min(6, inner))}${DARK_BORDER}${'─'.repeat(Math.max(0, inner - pos - 6))}${RESET}`;
        lines.push(`${' '.repeat(padL)}${RED_FG}│${RESET}  ${bar}  ${RED_FG}│${RESET}`);
      } else if (y === mid + 4) {
        const boxW = Math.min(54, cols - 4);
        const padL = Math.max(0, Math.floor((cols - boxW) / 2));
        lines.push(`${' '.repeat(padL)}${RED_FG}╰${'─'.repeat(boxW - 2)}╯${RESET}`);
      } else if (y === 1 || y === 3) {
        lines.push(`   ${pulseBar(Math.min(40, cols - 8))}`);
      } else {
        lines.push('');
      }
    }
    return { lines, overlays: [] };
  }

  function renderNowPlaying(cols, bodyHeight) {
    const np = state.nowPlaying || {};
    const boxW = Math.min(78, Math.max(54, cols - 6));
    const innerW = boxW - 4;
    const padL = Math.max(0, Math.floor((cols - boxW) / 2));
    const lead = ' '.repeat(padL);

    const statusBadge = !np.connected
      ? `${GRAY}${BOLD}${SPINNER_FRAMES[catTick % SPINNER_FRAMES.length]} CONNECTING${RESET}`
      : np.ended
        ? `${GREEN}${BOLD}✓ FINISHED${RESET}`
        : np.paused
          ? `${AMBER}${BOLD}❚❚ PAUSED${RESET}`
          : `${GREEN}${BOLD}▶ PLAYING${RESET}`;
    const modePill = np.mode === 'cinema'
      ? `${GREEN}${BOLD} CINEMA ${RESET}`
      : `${AMBER}${BOLD} STANDARD ${RESET}`;

    // Cute animated ASCII cat inside the playground
    const arenaW = Math.max(24, innerW - 2);
    const maxCatX = Math.max(2, arenaW - 18);
    const cx = Math.min(maxCatX, Math.max(1, Math.round((catX / 42) * maxCatX)));
    const blink = catTick % 14 === 0;
    const step = Math.floor(catTick / 2) % 2 === 0;
    const ballOff = catDir === 1 ? cx + 12 : Math.max(0, cx - 4);
    const ballBob = Math.floor(catTick / 2) % 2 === 0 ? '●' : '◦';
    const zzz = catTick % 6 < 3 ? 'zZz' : ' Zz';

    let catRows = [];
    if (np.paused) {
      const sp = ' '.repeat(Math.max(2, Math.floor((arenaW - 30) / 2)));
      catRows = [
        `${sp}${DIM}${GRAY}     |\\      _,,,---,,_      ${AMBER}${zzz}${RESET}`,
        `${sp}${WHITE}ZZz /, \`.-'\`'    -.  ;-;;,_  ${RESET}`,
        `${sp}${WHITE}   |,4-  ) )-,_. ,\\ (  \`'-'  ${RESET}`,
        `${sp}${GRAY}  '---''(_/--'  \`-'\\_)       ${RESET}`,
        `${sp}${DIM}  nap mode while paused...   ${RESET}`
      ];
    } else if (!np.connected) {
      const sp = ' '.repeat(Math.max(2, Math.floor((arenaW - 26) / 2)));
      const tail = step ? '~' : '≈';
      catRows = [
        `${sp}${WHITE}  /\\_/\\   ${GRAY}waiting for player...${RESET}`,
        `${sp}${WHITE} ( ${blink ? '-' : 'o'}.${blink ? '-' : 'o'} )  ${RED_FG}${SPINNER_FRAMES[catTick % SPINNER_FRAMES.length]}${RESET}`,
        `${sp}${WHITE}  > ^ <   ${GRAY}${tail}${RESET}`,
        '',
        ''
      ];
    } else {
      const padCat = ' '.repeat(cx);
      const eyes = blink ? '-.-' : step ? '^.^' : 'o.o';
      const paws = step ? '_/   \\_' : '/>   <\\';
      const tail = step ? '~' : '≈';
      const yarnRow = Array(arenaW).fill(' ');
      if (ballOff >= 0 && ballOff < arenaW) yarnRow[ballOff] = `\x1b[38;2;229;9;20m${ballBob}\x1b[0m`;
      const floor = `${DARK_BORDER}${'·'.repeat(arenaW)}${RESET}`;
      catRows = [
        `${padCat}${WHITE} /\\_/\\${RESET}`,
        `${padCat}${WHITE}( ${eyes} )${RESET} ${GRAY}${catDir === 1 ? tail : ' '}${RESET}`,
        `${padCat}${WHITE}${paws}${RESET}  ${catDir === 1 ? `${RED_FG}${ballBob}${RESET}` : ''}`,
        yarnRow.join('').trimEnd(),
        floor
      ];
    }

    // Live progress bar
    const cur = Number(np.currentTime) || 0;
    const dur = Number(np.duration) || 0;
    const pct = dur > 0 ? Math.min(1, Math.max(0, cur / dur)) : 0;
    const timeL = formatClock(cur);
    const timeR = dur > 0 ? formatClock(dur) : '--:--';
    const barW = Math.max(16, innerW - timeL.length - timeR.length - 4);
    const fillW = Math.round(pct * barW);
    const bar = `${RED_FG}${'━'.repeat(fillW)}${WHITE}●${DARK_BORDER}${'─'.repeat(Math.max(0, barW - fillW))}${RESET}`;
    const stats = `${GRAY}Speed ${WHITE}${Number(np.speed || 1).toFixed(1)}x${GRAY}   •   Vol ${WHITE}${Math.round((Number.isFinite(np.volume) ? np.volume : 1) * 100)}%${GRAY}   •   ${RED_FG}●${GRAY} Live Sync${RESET}`;

    const lines = [];
    const topPad = Math.max(1, Math.floor((bodyHeight - 17) / 2));
    for (let i = 0; i < topPad; i++) lines.push('');

    lines.push(`${lead}${RED_FG}╭${'─'.repeat(boxW - 2)}╮${RESET}`);
    lines.push(`${lead}${RED_FG}│${RESET}  ${pad(`${statusBadge}  ${modePill}  ${GRAY}NOW PLAYING${RESET}`, innerW)}  ${RED_FG}│${RESET}`);
    lines.push(`${lead}${RED_FG}│${RESET}  ${pad(`${BOLD}${WHITE}${clip(np.displayTitle || 'Kynovue', innerW)}${RESET}`, innerW)}  ${RED_FG}│${RESET}`);
    lines.push(`${lead}${DARK_BORDER}├${'─'.repeat(boxW - 2)}┤${RESET}`);
    for (let i = 0; i < 5; i++) {
      lines.push(`${lead}${RED_FG}│${RESET}  ${pad(catRows[i] || '', innerW)}  ${RED_FG}│${RESET}`);
    }
    lines.push(`${lead}${DARK_BORDER}├${'─'.repeat(boxW - 2)}┤${RESET}`);
    lines.push(`${lead}${RED_FG}│${RESET}  ${pad(`${WHITE}${timeL}${RESET}  ${bar}  ${GRAY}${timeR}${RESET}`, innerW)}  ${RED_FG}│${RESET}`);
    lines.push(`${lead}${RED_FG}│${RESET}  ${pad(stats, innerW)}  ${RED_FG}│${RESET}`);
    lines.push(`${lead}${RED_FG}│${RESET}  ${' '.repeat(innerW)}  ${RED_FG}│${RESET}`);

    const ctrlY = 3 + lines.length;
    const ctrlLine = `${RED_BG}${WHITE}${BOLD} ❚❚/▶ Space ${RESET}  ${PANEL_BG}${WHITE} ◄◄ -10s ${RESET}  ${PANEL_BG}${WHITE} +10s ►► ${RESET}  ${PANEL_BG}${AMBER} ✕ Close (x) ${RESET}  ${PANEL_BG}${GRAY} Esc Back ${RESET}`;
    lines.push(`${lead}${RED_FG}│${RESET}  ${pad(ctrlLine, innerW)}  ${RED_FG}│${RESET}`);
    const bx = padL + 4;
    addHitBox(bx, ctrlY, bx + 11, ctrlY, () => { if (np.sessionId) player.sendCommand(np.sessionId, 'toggle', np.baseUrl); });
    addHitBox(bx + 14, ctrlY, bx + 22, ctrlY, () => { if (np.sessionId) player.sendCommand(np.sessionId, 'seek_back', np.baseUrl); });
    addHitBox(bx + 25, ctrlY, bx + 34, ctrlY, () => { if (np.sessionId) player.sendCommand(np.sessionId, 'seek_fwd', np.baseUrl); });
    addHitBox(bx + 37, ctrlY, bx + 49, ctrlY, () => {
      if (np.sessionId) player.sendCommand(np.sessionId, 'close', np.baseUrl);
      stopPlayTracking();
      state.nowPlaying = null;
      state.view = state.detail ? 'detail' : 'home';
      state.status = 'Closed player window';
      render();
    });
    addHitBox(bx + 52, ctrlY, bx + 61, ctrlY, () => {
      stopPlayTracking();
      state.nowPlaying = null;
      state.view = state.detail ? 'detail' : 'home';
      state.status = '';
      render();
    });

    lines.push(`${lead}${RED_FG}╰${'─'.repeat(boxW - 2)}╯${RESET}`);
    while (lines.length < bodyHeight) lines.push('');
    return { lines: lines.slice(0, bodyHeight), overlays: [] };
  }

  function render() {
    hitBoxes = [];
    const cols = Math.max(48, process.stdout.columns || 100);
    const rows = Math.max(18, process.stdout.rows || 30);
    const bodyHeight = rows - 4;

    const result = state.loading
      ? renderLoading(cols, bodyHeight)
      : state.view === 'playing'
        ? renderNowPlaying(cols, bodyHeight)
        : state.view === 'search'
          ? renderSearch(cols, bodyHeight)
          : state.view === 'detail'
            ? renderDetail(cols, bodyHeight)
            : renderHome(cols, bodyHeight);

    const out = [
      renderHeader(cols),
      `${RED_FG}${'━'.repeat(cols)}${RESET}`,
      ...result.lines,
      renderFooter(cols)
    ];

    const clearGfx = posters.clearKittyGraphics(proto);
    process.stdout.write(`${clearGfx}${ESC}H${ESC}2J` + out.join('\n') + result.overlays.join(''));
  }

  async function openDetail(item) {
    if (!item || state.busy) return;
    state.busy = true;
    state.prevView = state.view;
    state.loading = true;
    state.loadingLabel = `Loading ${item.title || item.id}`;
    state.loadingSub = 'Fetching info, audio tracks & episodes…';
    startSpinner();
    render();
    try {
      const details = await resolver.getTitleDetails(item.id);
      state.detail = { ...item, ...details, id: String(item.id) };
      state.detailSeasonIdx = 0;
      state.detailEpIdx = 0;
      state.detailEpisodes = details.type === 't' && Array.isArray(details.episodes) ? details.episodes : [];
      state.view = 'detail';
      state.status = '';
    } catch (err) {
      state.status = `Failed to load title: ${err.message}`;
    } finally {
      state.loading = false;
      stopSpinner();
      state.busy = false;
      render();
    }
  }

  async function quickPlay(item) {
    if (!item || state.busy) return;
    await openDetail(item);
    if (state.view === 'detail') await playCurrentDetail();
  }

  async function runSearch() {
    const q = state.searchQuery.trim();
    if (!q || state.busy) return;
    state.busy = true;
    setStatus(`Searching "${q}"...`);
    try {
      state.searchResults = await resolver.search(q);
      state.searchIdx = 0;
      state.searchTyping = state.searchResults.length === 0;
      state.status = state.searchResults.length ? `${state.searchResults.length} results — press Enter on any card` : 'No results found';
    } catch (err) {
      setStatus(`Search error: ${err.message}`);
    } finally {
      state.busy = false;
      render();
    }
  }

  async function playCurrentDetail() {
    if (!state.detail || state.busy) return;
    const d = state.detail;
    const ep = d.type === 't' && state.detailEpisodes[state.detailEpIdx] ? state.detailEpisodes[state.detailEpIdx] : null;
    const playId = ep ? String(ep.id) : String(d.playId || d.id);
    const rawSeason = String(ep?.s || d.season?.[state.detailSeasonIdx]?.s || '1').replace(/^S/i, '');
    const rawEp = String(ep?.ep || state.detailEpIdx + 1).replace(/^E/i, '');
    const epCode = ep ? `S${rawSeason}E${rawEp}` : '';
    const displayTitle = ep ? `${d.title} — ${epCode} ${ep.t || ''}`.trim() : d.title;
    const mode = String(playId).startsWith('tmdb-') ? 'fallback' : 'cinema';

    state.busy = true;
    state.loading = true;
    state.loadingLabel = `Launching Player — ${displayTitle}`;
    state.loadingSub = 'Starting local playback server & opening app window…';
    startSpinner();
    render();
    try {
      const result = await player.openPlayerInBrowser(playId);
      store.recordHistory({
        id: d.id,
        playId,
        title: d.title,
        year: d.year,
        type: d.type,
        epLabel: epCode,
        mode
      });
      state.rows = resolver.getHomeRows();
      state.nowPlaying = {
        sessionId: result.sessionId,
        baseUrl: result.baseUrl,
        playId,
        displayTitle,
        mode,
        connected: false,
        paused: false,
        ended: false,
        currentTime: 0,
        duration: 0,
        speed: 1,
        volume: 1,
        startedAt: Date.now()
      };
      catX = 4;
      catDir = 1;
      catTick = 0;
      state.view = 'playing';
      state.status = '';
      startPlayTracking();
    } catch (err) {
      state.status = `Launch error: ${err.message}`;
    } finally {
      state.loading = false;
      stopSpinner();
      state.busy = false;
      render();
    }
  }

  async function runLogin() {
    if (state.busy) return;
    state.busy = true;
    exitAltScreen();
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    await new Promise((resolve) => {
      const script = path.join(__dirname, '..', 'scripts', 'refresh-cookie.js');
      const child = spawn(process.execPath, [script], { stdio: 'inherit' });
      child.on('exit', resolve);
      child.on('error', resolve);
    });
    enterAltScreen();
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    state.status = store.hasSessionCookie() ? 'Session refreshed — CINEMA mode active!' : 'Session not updated.';
    state.busy = false;
    render();
  }

  async function switchSeason() {
    const d = state.detail;
    if (!d || !Array.isArray(d.season) || d.season.length <= 1 || state.busy) return;
    state.detailSeasonIdx = (state.detailSeasonIdx + 1) % d.season.length;
    const season = d.season[state.detailSeasonIdx];
    state.busy = true;
    setStatus(`Loading Season ${season.s}...`);
    try {
      state.detailEpisodes = await resolver.getEpisodes(season.id, d.id);
      state.detailEpIdx = 0;
      state.status = `Season ${season.s} loaded`;
    } catch (err) {
      setStatus(`Failed to load season: ${err.message}`);
    } finally {
      state.busy = false;
      render();
    }
  }

  async function onKey(str, key = {}) {
    if (key.ctrl && key.name === 'c') {
      cleanup();
      process.exit(0);
    }

    if (state.view === 'search') {
      if (state.searchTyping) {
        if (key.name === 'escape') {
          state.view = 'home';
          state.status = '';
          return render();
        }
        if (key.name === 'return') return runSearch();
        if (key.name === 'down' && state.searchResults.length > 0) {
          state.searchTyping = false;
          return render();
        }
        if (key.name === 'backspace') {
          state.searchQuery = state.searchQuery.slice(0, -1);
          return render();
        }
        if (str && !key.ctrl && !key.meta && str.length === 1 && str >= ' ') {
          state.searchQuery += str;
          return render();
        }
        return;
      }

      const cols = Math.max(48, process.stdout.columns || 100);
      const cardW = Math.min(20, Math.max(14, Math.floor((cols - 8) / 5) - 2));
      const perRow = Math.max(1, Math.floor((cols + 1) / (cardW + 3)));

      if (key.name === 'escape' || key.name === 'backspace') {
        state.view = 'home';
        state.status = '';
        return render();
      }
      if (str === '/') {
        state.searchTyping = true;
        return render();
      }
      if (key.name === 'left' || key.name === 'h') {
        if (state.searchIdx > 0) state.searchIdx--;
        return render();
      }
      if (key.name === 'right' || key.name === 'l') {
        if (state.searchIdx < state.searchResults.length - 1) state.searchIdx++;
        return render();
      }
      if (key.name === 'up' || key.name === 'k') {
        if (state.searchIdx - perRow >= 0) state.searchIdx -= perRow;
        else state.searchTyping = true;
        return render();
      }
      if (key.name === 'down' || key.name === 'j') {
        if (state.searchIdx + perRow < state.searchResults.length) state.searchIdx += perRow;
        return render();
      }
      if (key.name === 'return') return openDetail(state.searchResults[state.searchIdx]);
      if (key.name === 'p') return quickPlay(state.searchResults[state.searchIdx]);
      if (key.name === 'q') { cleanup(); process.exit(0); }
      return;
    }

    if (key.name === 'q') {
      cleanup();
      process.exit(0);
    }
    if (state.view !== 'playing' && key.name === 'r') return runLogin();
    if (state.view !== 'playing' && key.name === 'v') return cyclePosterMode();
    if (state.view !== 'playing' && str === '/') {
      state.view = 'search';
      state.searchTyping = true;
      state.status = '';
      return render();
    }

    if (state.view === 'playing') {
      const np = state.nowPlaying;
      if (key.name === 'escape' || key.name === 'backspace') {
        stopPlayTracking();
        state.nowPlaying = null;
        state.view = state.detail ? 'detail' : 'home';
        state.status = '';
        return render();
      }
      if (str === ' ') {
        if (np?.sessionId) player.sendCommand(np.sessionId, 'toggle', np.baseUrl);
        return;
      }
      if (key.name === 'left' || key.name === 'h') {
        if (np?.sessionId) player.sendCommand(np.sessionId, 'seek_back', np.baseUrl);
        return;
      }
      if (key.name === 'right' || key.name === 'l') {
        if (np?.sessionId) player.sendCommand(np.sessionId, 'seek_fwd', np.baseUrl);
        return;
      }
      if (key.name === 'x') {
        if (np?.sessionId) player.sendCommand(np.sessionId, 'close', np.baseUrl);
        stopPlayTracking();
        state.nowPlaying = null;
        state.view = state.detail ? 'detail' : 'home';
        state.status = 'Closed player window';
        return render();
      }
      return;
    }

    if (state.view === 'detail') {
      if (key.name === 'escape' || key.name === 'backspace') {
        state.view = state.prevView || 'home';
        state.status = '';
        return render();
      }
      if (key.name === 'm' && state.detail) {
        const added = store.toggleMyList(state.detail);
        state.rows = resolver.getHomeRows();
        return setStatus(added ? 'Added to My List' : 'Removed from My List');
      }
      if (key.name === 's') return switchSeason();
      if (key.name === 'up' || key.name === 'k') {
        if (state.detailEpIdx > 0) state.detailEpIdx--;
        return render();
      }
      if (key.name === 'down' || key.name === 'j') {
        if (state.detailEpIdx < state.detailEpisodes.length - 1) state.detailEpIdx++;
        return render();
      }
      if (key.name === 'return' || key.name === 'p') return playCurrentDetail();
      return;
    }

    // Home view — horizontal poster carousel
    const activeRow = state.rows[state.rowIdx] || { items: [] };
    if (key.name === 'left' || key.name === 'h') {
      if (state.itemIdx > 0) state.itemIdx--;
      return render();
    }
    if (key.name === 'right' || key.name === 'l') {
      if (state.itemIdx < (activeRow.items || []).length - 1) state.itemIdx++;
      return render();
    }
    if (key.name === 'up' || key.name === 'k') {
      if (state.rowIdx > 0) { state.rowIdx--; state.itemIdx = 0; }
      return render();
    }
    if (key.name === 'down' || key.name === 'j') {
      if (state.rowIdx < state.rows.length - 1) { state.rowIdx++; state.itemIdx = 0; }
      return render();
    }
    if (key.name === 'm') {
      const it = activeRow.items?.[state.itemIdx];
      if (it) {
        const added = store.toggleMyList(it);
        state.rows = resolver.getHomeRows();
        setStatus(added ? `Added "${it.title}" to My List` : `Removed "${it.title}" from My List`);
      }
      return;
    }
    if (key.name === 'p') return quickPlay(activeRow.items?.[state.itemIdx]);
    if (key.name === 'return') return openDetail(activeRow.items?.[state.itemIdx]);
  }

  function handleStdinData(buf) {
    let raw = String(buf || '');

    // 1. Extract and consume ALL SGR mouse sequences so they NEVER leak into keypresses
    const mouseRe = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
    let m;
    while ((m = mouseRe.exec(raw)) !== null) {
      const btn = Number(m[1]);
      const col = Number(m[2]);
      const row = Number(m[3]);
      const type = m[4]; // 'M' press / wheel, 'm' release
      if (type !== 'M') continue;

      if (btn === 64 || btn === 65) {
        const dir = btn === 64 ? -1 : 1;
        if (state.view === 'home') {
          const activeRow = state.rows[state.rowIdx] || { items: [] };
          const next = state.itemIdx + dir;
          if (next >= 0 && next < (activeRow.items || []).length) {
            state.itemIdx = next;
            render();
          }
        } else if (state.view === 'detail') {
          const next = state.detailEpIdx + dir;
          if (next >= 0 && next < state.detailEpisodes.length) {
            state.detailEpIdx = next;
            render();
          }
        } else if (state.view === 'search') {
          const next = state.searchIdx + dir;
          if (next >= 0 && next < state.searchResults.length) {
            state.searchTyping = false;
            state.searchIdx = next;
            render();
          }
        }
        continue;
      }

      if (btn === 0) {
        for (let i = hitBoxes.length - 1; i >= 0; i--) {
          const hb = hitBoxes[i];
          if (col >= hb.x1 && col <= hb.x2 && row >= hb.y1 && row <= hb.y2) {
            hb.action();
            break;
          }
        }
      }
    }

    // 2. Strip mouse sequences + legacy X10 mouse packets, then parse real keys only
    raw = raw.replace(/\x1b\[<\d+;\d+;\d+[Mm]/g, '').replace(/\x1b\[M[\s\S]{3}/g, '');
    if (!raw) return;

    // Parse remaining raw input into key events cleanly
    let i = 0;
    while (i < raw.length) {
      if (raw[i] === '\x1b') {
        const seq3 = raw.slice(i, i + 3);
        if (seq3 === '\x1b[A') { onKey('', { name: 'up' }); i += 3; continue; }
        if (seq3 === '\x1b[B') { onKey('', { name: 'down' }); i += 3; continue; }
        if (seq3 === '\x1b[C') { onKey('', { name: 'right' }); i += 3; continue; }
        if (seq3 === '\x1b[D') { onKey('', { name: 'left' }); i += 3; continue; }
        if (seq3 === '\x1bOA') { onKey('', { name: 'up' }); i += 3; continue; }
        if (seq3 === '\x1bOB') { onKey('', { name: 'down' }); i += 3; continue; }
        if (seq3 === '\x1bOC') { onKey('', { name: 'right' }); i += 3; continue; }
        if (seq3 === '\x1bOD') { onKey('', { name: 'left' }); i += 3; continue; }
        // Ignore any other unknown escape sequence completely
        if (raw[i + 1] === '[') {
          let j = i + 2;
          while (j < raw.length && !/[A-Za-z~]/.test(raw[j])) j++;
          i = j + 1;
          continue;
        }
        onKey('', { name: 'escape' });
        i += 1;
        continue;
      }
      const ch = raw[i];
      if (ch === '\x03') { onKey(ch, { ctrl: true, name: 'c' }); i++; continue; }
      if (ch === '\r' || ch === '\n') { onKey(ch, { name: 'return' }); i++; continue; }
      if (ch === '\x7f' || ch === '\b') { onKey(ch, { name: 'backspace' }); i++; continue; }
      onKey(ch, { name: ch.toLowerCase() });
      i++;
    }
  }

  enterAltScreen();
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.resume();
  process.stdin.on('data', handleStdinData);
  process.stdout.on('resize', render);
  process.on('exit', cleanup);
  process.on('SIGINT', () => { cleanup(); process.exit(0); });
  process.on('uncaughtException', (err) => {
    state.loading = false;
    stopSpinner();
    state.busy = false;
    state.status = `Recovered error: ${err?.message || 'unknown'}`;
    try { render(); } catch { /* ignore */ }
  });
  process.on('unhandledRejection', (err) => {
    state.loading = false;
    stopSpinner();
    state.busy = false;
    state.status = `Recovered error: ${err?.message || 'unknown'}`;
    try { render(); } catch { /* ignore */ }
  });
  render();
}

module.exports = { runTui };
