import { api } from './api.js';
import { createLuckyMatcher } from './lucky.js';

const ICONS = {
  play: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M4 2.6Q4 .85 5.55 1.75L22.1 11.13Q23.65 12 22.1 12.87L5.55 22.25Q4 23.15 4 21.4Z" fill="currentColor" stroke="none"/></svg>',
  plus: '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M12 1V23M1 12H23" stroke-width="2"/></svg>',
  check: '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M2 12L9 19L22 5" stroke-width="2"/></svg>',
  chevronDown: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M2 7L12 17L22 7" stroke-width="2"/></svg>',
  chevronLeft: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M17 2L7 12L17 22" stroke-width="2"/></svg>',
  chevronRight: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" aria-hidden="true"><path d="M7 2L17 12L7 22" stroke-width="2"/></svg>',
  nMark: '<img src="/img/logo.svg" class="card-n-mark" alt="">'
};

let FEATURED_ROTATION = [];

function buildDynamicFeaturedRotation(catalog) {
  const rows = (catalog?.rows || []).filter((r) => !/^continue watching/i.test(r.title || ''));
  const priorityRows = rows.filter((r) => /top 10|trending|popular|new on|only on|blockbuster/i.test(r.title || ''));
  const sourceRows = priorityRows.length ? [...priorityRows, ...rows] : rows;

  const seen = new Set();
  const pool = [];
  for (const r of sourceRows) {
    for (const item of r.items || []) {
      const id = String(item?.id || '');
      if (!id || id.startsWith('tmdb-') || seen.has(id)) continue;
      seen.add(id);
      pool.push(id);
      if (pool.length >= 28) break;
    }
    if (pool.length >= 28) break;
  }

  // Fisher-Yates shuffle so hero spotlight is genuinely fresh & dynamic every load
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 10);
}

const state = {
  catalog: null,
  filter: 'all', // 'all' | 't' | 'm' | 'new' | 'mylist'
  genre: '',
  myList: new Set(JSON.parse(localStorage.getItem('nm_mylist') || '[]')),
  miniCache: new Map(),
  featuredCache: new Map(),
  activeTitle: null,
  featuredIdx: 0,
  heroHover: false
};

const els = {
  header: document.getElementById('mainHeader'),
  profileWrap: document.getElementById('profileWrap'),
  profileChip: document.getElementById('profileChip'),
  profileMenu: document.getElementById('profileMenu'),
  openLuckyBtn: document.getElementById('openLuckyBtn'),
  profileMyListBtn: document.getElementById('profileMyListBtn'),
  profileListCount: document.getElementById('profileListCount'),
  profileLangPills: document.getElementById('profileLangPills'),
  profileStatusText: document.getElementById('profileStatusText'),
  luckyModal: document.getElementById('luckyModal'),
  luckyCloseBtn: document.getElementById('luckyCloseBtn'),
  luckyLiveCount: document.getElementById('luckyLiveCount'),
  luckyQuizView: document.getElementById('luckyQuizView'),
  luckyQuestions: document.getElementById('luckyQuestions'),
  luckyResultsView: document.getElementById('luckyResultsView'),
  luckyBackBtn: document.getElementById('luckyBackBtn'),
  luckySpinBtn: document.getElementById('luckySpinBtn'),
  luckyHeroPick: document.getElementById('luckyHeroPick'),
  luckyRunnerGrid: document.getElementById('luckyRunnerGrid'),
  luckyFooter: document.getElementById('luckyFooter'),
  luckySelectionSummary: document.getElementById('luckySelectionSummary'),
  luckyResetBtn: document.getElementById('luckyResetBtn'),
  luckyRandomizeBtn: document.getElementById('luckyRandomizeBtn'),
  luckyFindBtn: document.getElementById('luckyFindBtn'),
  navTabs: document.getElementById('navTabs'),
  searchBox: document.getElementById('searchBox'),
  searchToggle: document.getElementById('searchToggle'),
  searchInput: document.getElementById('searchInput'),
  searchClear: document.getElementById('searchClear'),
  searchDropdown: document.getElementById('searchDropdown'),
  billboard: document.getElementById('billboard'),
  heroSkeleton: document.getElementById('heroSkeleton'),
  billboardImg: document.getElementById('billboardImg'),
  billboardBadge: document.getElementById('billboardBadge'),
  billboardLogo: document.getElementById('billboardLogo'),
  billboardTitle: document.getElementById('billboardTitle'),
  billboardMeta: document.getElementById('billboardMeta'),
  billboardDesc: document.getElementById('billboardDesc'),
  billboardPlayBtn: document.getElementById('billboardPlayBtn'),
  billboardInfoBtn: document.getElementById('billboardInfoBtn'),
  billboardPrev: document.getElementById('billboardPrev'),
  billboardNext: document.getElementById('billboardNext'),
  billboardDots: document.getElementById('billboardDots'),
  billboardMaturity: document.getElementById('billboardMaturity'),
  genreBar: document.getElementById('genreBar'),
  genreBarHeading: document.getElementById('genreBarHeading'),
  genreSelect: document.getElementById('genreSelect'),
  genreClearBtn: document.getElementById('genreClearBtn'),
  rowsContainer: document.getElementById('rowsContainer'),
  exploreOverlay: document.getElementById('exploreOverlay'),
  exploreTitle: document.getElementById('exploreTitle'),
  exploreFilters: document.getElementById('exploreFilters'),
  exploreClose: document.getElementById('exploreClose'),
  exploreGrid: document.getElementById('exploreGrid'),
  searchOverlay: document.getElementById('searchOverlay'),
  searchKeypad: document.getElementById('searchKeypad'),
  searchSuggestions: document.getElementById('searchSuggestions'),
  searchOverlayInput: document.getElementById('searchOverlayInput'),
  searchLiveCount: document.getElementById('searchLiveCount'),
  searchOverlayClose: document.getElementById('searchOverlayClose'),
  searchResultsGrid: document.getElementById('searchResultsGrid'),
  detailModal: document.getElementById('detailModal'),
  modalClose: document.getElementById('modalClose'),
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalNType: document.getElementById('modalNType'),
  modalLogo: document.getElementById('modalLogo'),
  modalTitle: document.getElementById('modalTitle'),
  modalPlayBtn: document.getElementById('modalPlayBtn'),
  modalWatchlistBtn: document.getElementById('modalWatchlistBtn'),
  modalMetaRow: document.getElementById('modalMetaRow'),
  modalStreamNotice: document.getElementById('modalStreamNotice'),
  modalDesc: document.getElementById('modalDesc'),
  modalLangList: document.getElementById('modalLangList'),
  modalSideMeta: document.getElementById('modalSideMeta'),
  episodesSection: document.getElementById('episodesSection'),
  seasonSelect: document.getElementById('seasonSelect'),
  episodesList: document.getElementById('episodesList'),
  relatedSection: document.getElementById('relatedSection'),
  relatedGrid: document.getElementById('relatedGrid')
};

function saveMyList() {
  localStorage.setItem('nm_mylist', JSON.stringify([...state.myList]));
}

function toggleMyList(id, meta = {}) {
  const key = String(id);
  const adding = !state.myList.has(key);
  if (adding) state.myList.add(key);
  else state.myList.delete(key);
  saveMyList();
  document.querySelectorAll(`[data-watchlist-id="${CSS.escape(key)}"]`).forEach((btn) => {
    const saved = state.myList.has(key);
    btn.innerHTML = saved ? ICONS.check : ICONS.plus;
    btn.classList.toggle('active', saved);
    btn.title = saved ? 'Remove from My List' : 'Add to My List';
  });
  updateWatchlistButton();
  if (state.filter === 'mylist') renderRows();
  if (typeof window.__kvSyncMyList === 'function') {
    window.__kvSyncMyList({
      id: key,
      title: meta.title || (state.activeTitle?.id === key ? state.activeTitle.title : ''),
      poster: meta.poster || '',
      type: meta.type || (state.activeTitle?.id === key ? state.activeTitle.type : 'm'),
      action: adding ? 'add' : 'remove'
    });
  }
}

function removeFromContinueWatching(id) {
  const key = String(id);
  try {
    const raw = JSON.parse(localStorage.getItem('kv_history') || '[]');
    const next = Array.isArray(raw) ? raw.filter((x) => x && String(x.id) !== key) : [];
    localStorage.setItem('kv_history', JSON.stringify(next));
  } catch { /* ignore */ }
  if (typeof window.__kvRemoveHistory === 'function') {
    window.__kvRemoveHistory(key);
  }
  renderRows();
}

window.__kvCardActions = {
  hasInMyList: (id) => state.myList.has(String(id)),
  toggleMyList: (id, meta) => toggleMyList(id, meta),
  playById: (id) => openPlayer(id),
  openInfo: (id, el) => openTitleModal(id, el),
  removeFromContinue: (id) => removeFromContinueWatching(id),
  applyUserData: (user) => {
    if (user && Array.isArray(user.myList)) {
      state.myList = new Set(user.myList.map((x) => String(typeof x === 'string' ? x : x.id)));
      saveMyList();
    } else if (user === null) {
      state.myList = new Set();
      saveMyList();
    }
    updateWatchlistButton();
    if (state.catalog) renderRows();
  }
};

window.addEventListener('pageshow', () => {
  document.body.classList.remove('page-leaving');
});

function openPlayer(videoId) {
  try {
    const returnState = {
      filter: state.filter,
      genre: state.genre || '',
      scrollY: window.scrollY || 0,
      modalId: !els.detailModal.classList.contains('hide') ? (state.activeTitle?.id || null) : null
    };
    sessionStorage.setItem('kv_return_state', JSON.stringify(returnState));
    sessionStorage.setItem('kv_active_play_id', String(videoId));
  } catch { /* ignore storage errors */ }
  document.body.classList.add('page-leaving');
  setTimeout(() => {
    window.location.href = '/player';
  }, 190);
}

function updateGenreBar() {
  if (!els.genreBar) return;
  const show = state.filter === 't' || state.filter === 'm';
  els.genreBar.classList.toggle('hide', !show);
  if (show) {
    if (els.genreBarHeading) els.genreBarHeading.textContent = state.filter === 't' ? 'Shows' : 'Movies';
    if (els.genreSelect) els.genreSelect.value = state.genre || '';
    if (els.genreClearBtn) els.genreClearBtn.classList.toggle('hide', !state.genre);
  }
}

async function renderGenreResults(genre, type) {
  const reqSeq = (state.genreReqSeq = (state.genreReqSeq || 0) + 1);
  els.rowsContainer.innerHTML = `
    <div class="genre-grid-wrap">
      <div class="genre-grid-head"><h3>${genre} ${type === 't' ? 'Shows' : 'Movies'}</h3><span class="genre-grid-count">Loading…</span></div>
      <div class="explore-grid">${Array.from({ length: 8 }, () => '<div class="search-sk-card"><div class="search-sk-media sk-bar"></div><div class="sk-bar sk-w-65" style="margin-top:8px"></div></div>').join('')}</div>
    </div>
  `;
  try {
    const data = await api.getGenre(genre, type);
    if (reqSeq !== state.genreReqSeq) return;
    const items = data.items || [];
    const wrap = document.createElement('div');
    wrap.className = 'genre-grid-wrap';
    wrap.innerHTML = `<div class="genre-grid-head"><h3>${genre} ${type === 't' ? 'Shows' : 'Movies'}</h3><span class="genre-grid-count">${items.length} titles</span></div>`;
    if (!items.length) {
      wrap.innerHTML += `<div class="search-tv-empty">No ${genre} ${type === 't' ? 'shows' : 'movies'} found yet.</div>`;
    } else {
      const grid = document.createElement('div');
      grid.className = 'explore-grid';
      for (const item of items) {
        grid.appendChild(createCard(item));
      }
      wrap.appendChild(grid);
    }
    els.rowsContainer.innerHTML = '';
    els.rowsContainer.appendChild(wrap);
  } catch {
    if (reqSeq !== state.genreReqSeq) return;
    els.rowsContainer.innerHTML = `<div class="search-tv-empty">Could not load ${genre} right now. Try again.</div>`;
  }
}

async function playItemDirectly(item) {
  if (item.id === '81040344') {
    openPlayer('81262746');
    return;
  }
  if (item.type === 't') {
    try {
      const details = await api.getTitle(item.id);
      if (details?.episodes?.[0]?.id) {
        openPlayer(details.episodes[0].id);
        return;
      }
    } catch {
      // fall through
    }
  }
  openPlayer(item.id);
}

function renderBillboardDots() {
  if (!els.billboardDots) return;
  els.billboardDots.innerHTML = '';
  FEATURED_ROTATION.forEach((fid, idx) => {
    const dot = document.createElement('button');
    dot.className = `billboard-dot${idx === state.featuredIdx ? ' active' : ''}`;
    dot.ariaLabel = `Spotlight ${idx + 1}`;
    dot.onclick = () => selectBillboardIndex(idx);
    els.billboardDots.appendChild(dot);
  });
}

function applyTitleLogo(imgEl, textEl, logoUrl, titleText) {
  const safeTitle = titleText || '';
  if (textEl) textEl.textContent = safeTitle;
  if (!imgEl) {
    textEl?.classList.toggle('hide', !safeTitle);
    return;
  }
  if (!logoUrl) {
    imgEl.onload = null;
    imgEl.onerror = null;
    imgEl.classList.add('hide');
    imgEl.removeAttribute('src');
    textEl?.classList.toggle('hide', !safeTitle);
    return;
  }
  // Keep text visible only until logo fails or immediately swap once logo finishes loading
  textEl?.classList.toggle('hide', !safeTitle);
  imgEl.classList.add('hide');
  imgEl.alt = safeTitle;
  imgEl.onload = () => {
    imgEl.classList.remove('hide');
    textEl?.classList.add('hide');
  };
  imgEl.onerror = () => {
    imgEl.onload = null;
    imgEl.onerror = null;
    imgEl.classList.add('hide');
    textEl?.classList.toggle('hide', !safeTitle);
  };
  imgEl.src = logoUrl;
}

function renderBillboard(featured) {
  if (!featured) return;
  const heroBg = featured.cleanBackdrop || featured.backdrop || featured.poster;
  els.billboardImg.classList.add('fading');
  els.billboardImg.onload = () => els.billboardImg.classList.remove('fading');
  els.billboardImg.onerror = () => {
    els.billboardImg.onerror = null;
    els.billboardImg.classList.remove('fading');
    els.billboardImg.src = featured.backdrop || `/api/backdrop/${encodeURIComponent(featured.id)}.svg`;
  };
  els.billboardImg.src = heroBg;
  els.billboardBadge.textContent = featured.type === 't' ? 'SERIES' : 'FILM';
  applyTitleLogo(els.billboardLogo, els.billboardTitle, featured.logo, featured.title || 'Featured');
  els.billboardMeta.textContent = [featured.year, featured.runtime, featured.genre]
    .filter(Boolean)
    .join('  •  ');
  els.billboardDesc.textContent = featured.desc || '';
  els.billboardMaturity.textContent = featured.ua || 'U/A 16+';
  const rankEl = document.getElementById('billboardRankText');
  if (rankEl) rankEl.textContent = featured.type === 't' ? 'Series Spotlight' : 'Movie Spotlight';
  const contentBox = els.billboard?.querySelector('.billboard-content');
  if (contentBox) {
    contentBox.classList.remove('is-revealing');
    void contentBox.offsetWidth;
    contentBox.classList.add('is-revealing');
  }
  els.billboardPlayBtn.onclick = () => openPlayer(featured.playId || featured.id);
  els.billboardInfoBtn.onclick = () => openTitleModal(featured.id, els.billboardInfoBtn);
  renderBillboardDots();
}

async function selectBillboardIndex(idx) {
  const len = FEATURED_ROTATION.length;
  state.featuredIdx = ((idx % len) + len) % len;
  const nextId = FEATURED_ROTATION[state.featuredIdx];
  try {
    let d = state.featuredCache.get(nextId);
    if (!d) {
      d = await api.getTitle(nextId);
      state.featuredCache.set(nextId, d);
    }
    renderBillboard({
      id: nextId,
      playId: d.type === 't' && d.episodes?.[0]?.id ? d.episodes[0].id : nextId,
      title: d.title,
      year: d.year,
      ua: d.ua,
      runtime: d.runtime,
      genre: d.genre,
      desc: d.desc,
      type: d.type,
      poster: d.poster,
      backdrop: d.backdrop,
      cleanBackdrop: d.cleanBackdrop,
      logo: d.logo
    });
  } catch {
    // ignore spotlight fetch errors
  }
}

function cycleBillboard(delta = 1) {
  return selectBillboardIndex(state.featuredIdx + delta);
}

function getContinueWatchingItems() {
  try {
    const raw = JSON.parse(localStorage.getItem('kv_history') || '[]');
    return Array.isArray(raw) ? raw.filter((x) => x && x.id) : [];
  } catch {
    return [];
  }
}

function getFilteredRows() {
  const baseRows = (state.catalog?.rows || []).filter((r) => !/^continue watching/i.test(r.title || ''));
  const cwItems = getContinueWatchingItems();
  const cwRow = cwItems.length > 0 ? [{ title: 'Continue Watching for You', items: cwItems }] : [];
  const rows = [...cwRow, ...baseRows];
  if (state.filter === 'all') return rows;
  if (state.filter === 'new') {
    return rows.filter((r) => /new|top 10|continue/i.test(r.title));
  }

  if (state.filter === 'mylist') {
    const allItemsMap = new Map();
    for (const row of rows) {
      for (const item of row.items) {
        if (!allItemsMap.has(item.id)) allItemsMap.set(item.id, item);
      }
    }
    const saved = [...allItemsMap.values()].filter((item) => state.myList.has(String(item.id)));
    return [{ title: 'My List', items: saved }];
  }

  // Keep multiple horizontal scrolling sections on Shows (t) and Movies (m) tabs
  return rows
    .map((row) => ({
      title: row.title,
      items: row.items.filter((item) => !item.type || item.type === state.filter)
    }))
    .filter((row) => row.items.length > 0);
}

function createRankSvg(rank) {
  return `<svg class="top10-rank-svg" viewBox="0 0 110 150" aria-hidden="true">
    <text x="52" y="136" text-anchor="middle" font-family="'Helvetica Neue', system-ui, sans-serif" font-size="136" font-weight="900" letter-spacing="-8" fill="#0d0d0d" stroke="#595959" stroke-width="4.5">${rank}</text>
  </svg>`;
}

function formatQualityNumber(raw) {
  if (!raw) return '';
  const u = String(raw).trim().toUpperCase();
  if (u === 'FHD' || u === 'FULL HD' || u.includes('1080')) return '1080';
  if (u === 'HD' || u === 'MID HD' || u.includes('720')) return '720';
  if (u === 'SD' || u === 'LOW HD' || u.includes('480')) return '480';
  const m = u.match(/\d{3,4}/);
  return m ? m[0] : raw;
}

function renderCardMeta(el, info) {
  if (!info) return;
  const resNum = formatQualityNumber(info.hdsd);
  const ratingBadge = info.rating
    ? `<span class="meta-rating">★ ${info.rating}</span>`
    : (info.match ? `<span class="meta-match">${info.match}</span>` : '');
  el.innerHTML = [
    ratingBadge,
    info.year ? `<span>${info.year}</span>` : '',
    info.runtime ? `<span>${info.runtime}</span>` : '',
    info.ua ? `<span class="tag-pill">${info.ua}</span>` : '',
    resNum && !info.ua ? `<span class="tag-pill">${resNum}</span>` : ''
  ].filter(Boolean).join('');
}

function createCard(item, opts = {}) {
  const card = document.createElement('div');
  card.className = 'title-card';
  card.dataset.post = item.id;
  if (item.title) card.dataset.title = item.title;
  if (item.type) card.dataset.type = item.type;
  if (item.poster) card.dataset.poster = item.poster;
  if (opts.isContinueRow) card.dataset.continue = '1';

  const media = document.createElement('div');
  media.className = 'card-media';

  const img = document.createElement('img');
  img.src = item.poster;
  img.alt = item.title || '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.onerror = () => {
    img.onerror = null;
    img.src = `/api/poster/${encodeURIComponent(item.id)}.svg`;
  };
  media.appendChild(img);

  if (opts.showNMark) {
    media.insertAdjacentHTML('beforeend', ICONS.nMark);
  }
  if (opts.isTop10) {
    media.insertAdjacentHTML('beforeend', '<div class="card-top10-badge">TOP<br>10</div>');
  }
  if (opts.progressPct) {
    media.insertAdjacentHTML(
      'beforeend',
      `<div class="card-progress-track"><div class="card-progress-fill" style="width:${opts.progressPct}%"></div></div>`
    );
  }

  const caption = document.createElement('div');
  caption.className = 'title-card-caption';

  const actions = document.createElement('div');
  actions.className = 'card-actions-bar';

  const playBtn = document.createElement('button');
  playBtn.className = 'circle-icon-btn circle-play';
  playBtn.innerHTML = ICONS.play;
  playBtn.title = 'Play';
  playBtn.ariaLabel = `Play ${item.title || 'title'}`;
  playBtn.onclick = (e) => {
    e.stopPropagation();
    if (item.playId) openPlayer(item.playId);
    else playItemDirectly(item);
  };

  const listBtn = document.createElement('button');
  const saved = state.myList.has(String(item.id));
  listBtn.className = `circle-icon-btn${saved ? ' active' : ''}`;
  listBtn.dataset.watchlistId = String(item.id);
  listBtn.innerHTML = saved ? ICONS.check : ICONS.plus;
  listBtn.title = saved ? 'Remove from My List' : 'Add to My List';
  listBtn.ariaLabel = listBtn.title;
  listBtn.onclick = (e) => {
    e.stopPropagation();
    toggleMyList(item.id);
  };

  const infoBtn = document.createElement('button');
  infoBtn.className = 'circle-icon-btn circle-info';
  infoBtn.innerHTML = ICONS.chevronDown;
  infoBtn.title = 'Episodes & Info';
  infoBtn.ariaLabel = 'More Info';
  infoBtn.onclick = (e) => {
    e.stopPropagation();
    openTitleModal(item.id, card);
  };

  actions.append(playBtn, listBtn, infoBtn);

  media.appendChild(actions);

  const name = document.createElement('div');
  name.className = 'title-card-name';
  name.textContent = item.title && !item.title.startsWith('Title #') ? item.title : '';

  const mini = document.createElement('div');
  mini.className = 'title-card-mini';
  renderCardMeta(mini, item);

  caption.append(name, mini);
  card.append(media, caption);

  if (!item.runtime && !item.ua) {
    card.addEventListener('mouseenter', async () => {
      if (state.miniCache.has(item.id)) {
        renderCardMeta(mini, { ...item, ...state.miniCache.get(item.id) });
        return;
      }
      try {
        const info = await api.getMiniInfo(item.id);
        state.miniCache.set(item.id, info);
        renderCardMeta(mini, { ...item, ...info });
      } catch {
        // ignore hover errors
      }
    });
  }

  card.addEventListener('click', () => openTitleModal(item.id, card));
  return card;
}

function renderRows() {
  const rows = getFilteredRows();
  els.rowsContainer.innerHTML = '';

  if (rows.length === 0 || rows.every((r) => r.items.length === 0)) {
    const empty = document.createElement('div');
    empty.className = 'lolomo-row';
    empty.innerHTML = '<div class="row-header-row"><h2 class="row-header-title">Nothing here yet: click + on any title to add it to My List.</h2></div>';
    els.rowsContainer.appendChild(empty);
    return;
  }

  for (const row of rows) {
    if (row.items.length === 0) continue;
    const section = document.createElement('div');
    section.className = 'lolomo-row';

    const headerRow = document.createElement('div');
    headerRow.className = 'row-header-row';
    const titleEl = document.createElement('h2');
    titleEl.className = 'row-header-title';
    titleEl.textContent = String(row.title || '').replace(/Netflix/gi, 'Kynovue').replace(/\.$/, '');
    const exploreEl = document.createElement('span');
    exploreEl.className = 'row-explore';
    exploreEl.textContent = 'Explore All ›';
    headerRow.append(titleEl, exploreEl);
    headerRow.onclick = () => openExploreOverlay(row);

    const slider = document.createElement('div');
    slider.className = 'slider';

    const prevBtn = document.createElement('button');
    prevBtn.className = 'slider-handle handle-prev';
    prevBtn.innerHTML = ICONS.chevronLeft;
    prevBtn.ariaLabel = 'Previous';

    const nextBtn = document.createElement('button');
    nextBtn.className = 'slider-handle handle-next';
    nextBtn.innerHTML = ICONS.chevronRight;
    nextBtn.ariaLabel = 'Next';

    const track = document.createElement('div');
    track.className = 'slider-content';

    const isTop10Row = /top 10/i.test(row.title);
    const isContinueRow = /continue watching/i.test(row.title);
    const isOriginalRow = /only on netflix|new on netflix/i.test(row.title);

    row.items.forEach((item, idx) => {
      const progressPct = isContinueRow ? (item.progressPct || 10) : 0;
      const card = createCard(item, {
        isTop10: isTop10Row,
        showNMark: isOriginalRow && idx % 2 === 0,
        progressPct,
        isContinueRow
      });
      if (isTop10Row && idx < 10) {
        const wrapper = document.createElement('div');
        wrapper.className = 'top10-item';
        wrapper.insertAdjacentHTML('beforeend', createRankSvg(idx + 1));
        wrapper.appendChild(card);
        track.appendChild(wrapper);
      } else {
        track.appendChild(card);
      }
    });

    prevBtn.onclick = () => track.scrollBy({ left: -track.clientWidth * 0.85, behavior: 'smooth' });
    nextBtn.onclick = () => track.scrollBy({ left: track.clientWidth * 0.85, behavior: 'smooth' });

    slider.append(prevBtn, track, nextBtn);
    section.append(headerRow, slider);
    els.rowsContainer.appendChild(section);
  }
}

function setModalOriginVars(sourceEl) {
  const modalCard = els.detailModal?.querySelector('.modal-card');
  if (!modalCard) return;
  const el = sourceEl && typeof sourceEl.getBoundingClientRect === 'function' ? sourceEl : null;
  if (!el) {
    modalCard.style.setProperty('--mx', '0px');
    modalCard.style.setProperty('--my', '24px');
    modalCard.style.setProperty('--ms', '0.92');
    return;
  }
  const rect = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dx = Math.max(-280, Math.min(280, (rect.left + rect.width / 2) - vw / 2));
  const dy = Math.max(-220, Math.min(260, (rect.top + rect.height / 2) - Math.min(vh * 0.44, 340)));
  const scale = Math.max(0.42, Math.min(0.84, rect.width / Math.min(880, vw - 32)));
  modalCard.style.setProperty('--mx', `${Math.round(dx)}px`);
  modalCard.style.setProperty('--my', `${Math.round(dy)}px`);
  modalCard.style.setProperty('--ms', scale.toFixed(3));
}

async function openTitleModal(id, sourceEl = null) {
  const reqId = (state.modalReqSeq = (state.modalReqSeq || 0) + 1);
  setModalOriginVars(sourceEl);
  els.modalStreamNotice?.classList.add('hide');
  els.episodesSection?.classList.add('hide');
  els.relatedSection?.classList.add('hide');

  // Instant-open modal with pure skeleton hero & bars (zero image jump/swap!)
  els.modalBackdrop.onload = null;
  els.modalBackdrop.onerror = null;
  els.modalBackdrop.classList.add('is-loading');
  els.modalBackdrop.removeAttribute('src');
  els.modalLogo.classList.add('hide');
  els.modalTitle.textContent = '';
  els.modalTitle.classList.add('hide');
  els.modalNType.textContent = 'LOADING';
  els.modalMetaRow.innerHTML = '<div class="sk-bar sk-w-45"></div>';
  els.modalDesc.classList.remove('hide');
  els.modalDesc.innerHTML = '<div class="sk-bar sk-w-95"></div><div class="sk-bar sk-w-88"></div><div class="sk-bar sk-w-60"></div>';
  els.modalLangList.innerHTML = '<div class="sk-chip"></div><div class="sk-chip"></div><div class="sk-chip"></div>';
  els.modalSideMeta.innerHTML = '<div class="sk-bar sk-w-80"></div><div class="sk-bar sk-w-65"></div><div class="sk-bar sk-w-75"></div>';

  els.detailModal.classList.remove('hide');
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    els.detailModal.classList.add('is-open');
  });

  try {
    const data = await api.getTitle(id);
    if (reqId !== state.modalReqSeq) return; // stale response guard
    state.activeTitle = { id: String(id), data };

    const targetBackdrop = data.cleanBackdrop || data.backdrop || data.poster || `/api/backdrop/${id}.svg`;
    els.modalBackdrop.onload = () => {
      if (reqId !== state.modalReqSeq) return;
      els.modalBackdrop.classList.remove('is-loading');
    };
    els.modalBackdrop.onerror = () => {
      els.modalBackdrop.onerror = null;
      els.modalBackdrop.src = data.backdrop || `/api/backdrop/${encodeURIComponent(id)}.svg`;
    };
    els.modalBackdrop.src = targetBackdrop;
    if (els.modalBackdrop.complete && els.modalBackdrop.naturalWidth > 0) {
      els.modalBackdrop.classList.remove('is-loading');
    }
    els.modalNType.textContent = data.type === 't' ? 'SERIES' : 'FILM';

    const cleanTitle = data.title && !/^(NetMirror )?Title #\d+$/.test(data.title) ? data.title : '';
    applyTitleLogo(els.modalLogo, els.modalTitle, data.logo, cleanTitle);

    const cleanDesc = data.desc || data.m_desc || '';
    els.modalDesc.textContent = cleanDesc;
    els.modalDesc.classList.toggle('hide', !cleanDesc);

    const modalRes = formatQualityNumber(data.hdsd);
    els.modalMetaRow.innerHTML = `
      ${data.match ? `<span class="match-badge">${data.match}</span>` : ''}
      ${data.year ? `<span>${data.year}</span>` : ''}
      ${data.ua ? `<span class="tag-pill">${data.ua}</span>` : ''}
      ${data.runtime ? `<span>${data.runtime}</span>` : ''}
      ${modalRes ? `<span class="tag-pill">${modalRes}</span>` : ''}
    `;

    const sideLines = [];
    if (data.cast) sideLines.push(`<div><strong>Cast:</strong> ${data.cast}</div>`);
    if (data.genre) sideLines.push(`<div><strong>Genres:</strong> ${data.genre}</div>`);
    if (data.thismovieis) sideLines.push(`<div><strong>This title is:</strong> ${data.thismovieis}</div>`);
    if (data.creator) sideLines.push(`<div><strong>Creator:</strong> ${data.creator}</div>`);
    if (data.director) sideLines.push(`<div><strong>Director:</strong> ${data.director}</div>`);
    els.modalSideMeta.innerHTML = sideLines.join('');

    renderLanguageChips(data.lang || [], data.d_lang);
    updateWatchlistButton();

    const firstPlayId =
      data.type === 't' && data.episodes && data.episodes[0] ? data.episodes[0].id : String(id);
    els.modalPlayBtn.onclick = () => openPlayer(firstPlayId);

    api.checkPlaybackMode(firstPlayId).then((mode) => {
      if (state.activeTitle?.id === String(id)) {
        els.modalStreamNotice?.classList.toggle('hide', mode === 'cinema');
      }
    });

    if (data.type === 't' && Array.isArray(data.season) && data.season.length > 0) {
      const sortedSeasons = [...data.season].sort((a, b) => (Number(a.s) || 0) - (Number(b.s) || 0));
      const seasonOne = sortedSeasons.find((s) => String(s.s) === '1') || sortedSeasons[0];
      els.episodesSection.classList.remove('hide');
      els.seasonSelect.innerHTML = sortedSeasons
        .map(
          (s) =>
            `<option value="${s.id}" ${s.id === seasonOne.id ? 'selected' : ''}>Season ${s.s} (${s.ep} EP)</option>`
        )
        .join('');
      els.seasonSelect.value = seasonOne.id;
      renderEpisodes(data.episodes || []);
    } else {
      els.episodesSection.classList.add('hide');
      els.episodesList.innerHTML = '';
    }

    if (Array.isArray(data.suggest) && data.suggest.length > 0) {
      els.relatedSection.classList.remove('hide');
      els.relatedGrid.innerHTML = '';
      for (const rel of data.suggest) {
        const card = document.createElement('div');
        card.className = 'more-like-card';
        const rawRelPoster = rel.poster || `https://imgcdn.kim/poster/341/${rel.id}.jpg`;
        const relPoster = rawRelPoster.startsWith('https://imgcdn.kim/')
          ? `/api/img?url=${encodeURIComponent(rawRelPoster)}&id=${encodeURIComponent(rel.id)}`
          : rawRelPoster;
        const relTitle = (rel.title && !/^(NetMirror )?Title #\d+$/.test(rel.title)) ? rel.title : '';
        const relMeta = [rel.y, rel.ua].filter(Boolean).join(' • ');
        const relDesc = rel.desc || rel.d || '';
        card.innerHTML = `
          <div class="more-like-media">
            <img src="${relPoster}" alt="${relTitle || relMeta}" onerror="this.onerror=null;this.src='/api/poster/${rel.id}.svg'">
            ${rel.t ? `<span class="more-like-runtime">${rel.t}</span>` : ''}
          </div>
          <div class="more-like-body">
            ${relTitle ? `<h4 class="more-like-title">${relTitle}</h4>` : ''}
            ${relMeta ? `<div class="more-like-meta">${relMeta}</div>` : ''}
            <p>${relDesc}</p>
          </div>
        `;
        card.onclick = () => openTitleModal(rel.id, card);
        els.relatedGrid.appendChild(card);
      }
    } else {
      els.relatedSection.classList.add('hide');
    }

    if (els.detailModal.classList.contains('hide')) {
      els.detailModal.classList.remove('hide');
      document.body.style.overflow = 'hidden';
      requestAnimationFrame(() => {
        els.detailModal.classList.add('is-open');
      });
    }
  } catch (err) {
    if (reqId !== state.modalReqSeq) return;
    els.modalNType.textContent = 'OFFLINE';
    els.modalMetaRow.innerHTML = '';
    els.modalLangList.innerHTML = '';
    els.modalSideMeta.innerHTML = '';
    els.modalDesc.classList.remove('hide');
    els.modalDesc.innerHTML = `
      <div class="modal-inline-error" role="alert">
        <p>Could not load details right now (${err?.message || 'connection interrupted'}).</p>
        <button type="button" class="btn btn-secondary modal-retry-btn" id="modalRetryBtn">Try Again</button>
      </div>
    `;
    document.getElementById('modalRetryBtn')?.addEventListener('click', () => openTitleModal(id, sourceEl));
  }
}

function matchesLangPref(code, label, pref) {
  if (!pref) return false;
  const p = pref.toLowerCase();
  const c = String(code || '').toLowerCase();
  const l = String(label || '').toLowerCase();
  if (p === 'hin' || p === 'hi' || p === 'hindi') {
    return c === 'hin' || c === 'hi' || c.startsWith('hi-') || l.includes('hindi');
  }
  if (p === 'eng' || p === 'en' || p === 'english') {
    return c === 'eng' || c === 'en' || c.startsWith('en-') || l.includes('english');
  }
  return c === p || c.includes(p) || l.includes(p);
}

function renderLanguageChips(langs, defaultLang) {
  els.modalLangList.innerHTML = '';
  const pref = (localStorage.getItem('lang') || localStorage.getItem('kv_audio_pref') || '').toLowerCase();
  let selectedLang = defaultLang;
  if (pref) {
    const matched = langs.find((item) => matchesLangPref(item.s, item.l, pref));
    if (matched) selectedLang = matched.s;
  }
  for (const item of langs) {
    const chip = document.createElement('button');
    chip.className = `lang-chip${item.s === selectedLang ? ' active' : ''}`;
    chip.textContent = item.l;
    chip.onclick = async () => {
      await api.setLanguage(item.s);
      localStorage.setItem('lang', item.s);
      localStorage.setItem('kv_audio_pref', item.s);
      if (typeof window.__kvSyncAudio === 'function') window.__kvSyncAudio(item.s);
      [...els.modalLangList.children].forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
    };
    els.modalLangList.appendChild(chip);
  }
}

function renderEpisodes(episodes) {
  els.episodesList.innerHTML = '';
  for (const ep of episodes) {
    const row = document.createElement('div');
    row.className = 'episode-item';
    const progress =
      ep.complate && ep.complate !== '0'
        ? `<progress max="100" class="ep-bar" value="${ep.complate}"></progress>`
        : '';
    row.innerHTML = `
      <div class="episode-index">${ep.ep}</div>
      <div class="episode-thumb">
        <img src="${ep.img || `/api/img?url=${encodeURIComponent(`https://imgcdn.kim/epimg/150/${ep.id}.jpg`)}&id=${encodeURIComponent(state.activeTitle.id)}`}" alt="${ep.t}" onerror="this.onerror=null;this.src='/api/poster/${state.activeTitle.id}.svg'">
        <div class="episode-play-overlay"><div class="episode-play-circle">${ICONS.play}</div></div>
        ${progress}
      </div>
      <div>
        <div class="episode-meta-top">
          <span>${ep.t}</span>
          <span>${ep.time || ''}</span>
        </div>
        <p class="episode-desc">${ep.ep_desc || ''}</p>
      </div>
    `;
    row.onclick = () => openPlayer(ep.id);
    els.episodesList.appendChild(row);
  }
}

function updateWatchlistButton() {
  if (!state.activeTitle) return;
  const saved = state.myList.has(state.activeTitle.id);
  els.modalWatchlistBtn.innerHTML = saved ? ICONS.check : ICONS.plus;
  els.modalWatchlistBtn.classList.toggle('active', saved);
  els.modalWatchlistBtn.title = saved ? 'Remove from My List' : 'Add to My List';
}

let exploreTimer = null;
let activeExploreRow = null;
let activeExploreType = 'all';

function renderExploreGrid() {
  if (!activeExploreRow || !els.exploreGrid) return;
  const isTop10Row = /top 10/i.test(activeExploreRow.title);
  const filtered = activeExploreRow.items.filter(
    (item) => activeExploreType === 'all' || !item.type || item.type === activeExploreType
  );
  els.exploreGrid.innerHTML = '';

  if (filtered.length === 0) {
    els.exploreGrid.innerHTML = '<div class="search-tv-empty">No matching titles in this filter.</div>';
    return;
  }

  filtered.forEach((item, idx) => {
    const card = createCard(item, { isTop10: isTop10Row && activeExploreType === 'all' });
    card.style.flex = 'initial';
    card.style.width = '100%';
    card.style.animation = `searchCardIn 0.25s cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(idx * 15, 180)}ms both`;
    els.exploreGrid.appendChild(card);
  });
}

function openExploreOverlay(row) {
  if (!row) return;
  activeExploreRow = row;
  activeExploreType = 'all';
  els.exploreTitle.textContent = row.title;
  els.exploreFilters.querySelectorAll('.explore-filter-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.type === 'all');
  });
  renderExploreGrid();
  clearTimeout(exploreTimer);
  els.exploreOverlay.classList.remove('hide');
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    els.exploreOverlay.classList.add('is-open');
  });
}

function closeExploreOverlay() {
  els.exploreOverlay.classList.remove('is-open');
  clearTimeout(exploreTimer);
  exploreTimer = setTimeout(() => {
    els.exploreOverlay.classList.add('hide');
    if (
      els.detailModal.classList.contains('hide') &&
      els.searchOverlay.classList.contains('hide') &&
      els.luckyModal?.classList.contains('hide')
    ) {
      document.body.style.overflow = '';
    }
  }, 260);
}

let modalCloseTimer = null;
function closeModal() {
  els.detailModal.classList.remove('is-open');
  clearTimeout(modalCloseTimer);
  modalCloseTimer = setTimeout(() => {
    els.detailModal.classList.add('hide');
    if (
      els.searchOverlay.classList.contains('hide') &&
      els.exploreOverlay.classList.contains('hide') &&
      els.luckyModal?.classList.contains('hide')
    ) {
      document.body.style.overflow = '';
    }
  }, 240);
}

// ── Netflix TV-Style Interactive Keyboard Search ──────────────────────────
const VK_KEYS = 'abcdefghijklmnopqrstuvwxyz1234567890'.split('');
const CURATED_SUGGESTIONS = [
  'Squid Game',
  'Stranger Things',
  'Breaking Bad',
  'Interstellar',
  'Mahavatar Narsimha',
  'Spider-Man',
  'Wednesday',
  'Godzilla',
  'Animal',
  'The Nun'
];

let overlaySearchTimer = null;
let lastGridSignature = '';
const keyFlashTimers = new WeakMap();

function initVirtualKeyboard() {
  if (!els.searchKeypad || els.searchKeypad.children.length > 0) return;
  for (const ch of VK_KEYS) {
    const btn = document.createElement('button');
    btn.className = 'vk-key';
    btn.dataset.key = ch;
    btn.textContent = ch;
    els.searchKeypad.appendChild(btn);
  }
  els.searchOverlay.querySelectorAll('.vk-key').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.key;
      flashVirtualKey(k);
      applyVirtualKeyInput(k);
    });
  });
}

function flashVirtualKey(rawKey) {
  if (!els.searchOverlay) return;
  const k = rawKey === ' ' ? ' ' : rawKey === 'Backspace' || rawKey === 'Clear' ? rawKey : String(rawKey || '').toLowerCase();
  const btn = els.searchOverlay.querySelector(`.vk-key[data-key="${CSS.escape(k)}"]`);
  if (!btn) return;
  btn.classList.remove('is-pressed');
  void btn.offsetWidth;
  btn.classList.add('is-pressed');
  clearTimeout(keyFlashTimers.get(btn));
  keyFlashTimers.set(btn, setTimeout(() => btn.classList.remove('is-pressed'), 170));
}

function applyVirtualKeyInput(key) {
  const input = els.searchOverlayInput;
  if (!input) return;
  if (key === 'Clear') {
    input.value = '';
  } else if (key === 'Backspace') {
    input.value = input.value.slice(0, -1);
  } else {
    input.value += key;
  }
  input.focus();
  handleOverlayQueryChange();
}

function getAllUniqueCatalogItems() {
  const map = new Map();
  for (const row of state.catalog?.rows || []) {
    for (const item of row.items) {
      if (!map.has(item.id)) map.set(item.id, item);
    }
  }
  return [...map.values()];
}

function localCatalogSearch(q) {
  const all = getAllUniqueCatalogItems();
  if (!q) return all.slice(0, 15);
  const ql = q.toLowerCase();
  const starts = [];
  const contains = [];
  for (const item of all) {
    const title = (item.title || '').toLowerCase();
    const genre = (item.genre || '').toLowerCase();
    if (title.startsWith(ql)) starts.push(item);
    else if (title.includes(ql) || genre.includes(ql)) contains.push(item);
  }
  return [...starts, ...contains].slice(0, 18);
}

function renderSearchSuggestions(items, query) {
  if (!els.searchSuggestions) return;
  els.searchSuggestions.innerHTML = '';
  const labels = query
    ? [...new Set(items.map((i) => i.title || i.t).filter(Boolean))].slice(0, 8)
    : CURATED_SUGGESTIONS;

  for (const label of labels) {
    const btn = document.createElement('button');
    btn.className = 'search-suggestion-btn';
    btn.textContent = label;
    btn.onclick = () => {
      els.searchOverlayInput.value = label;
      els.searchOverlayInput.focus();
      handleOverlayQueryChange(true);
    };
    els.searchSuggestions.appendChild(btn);
  }
}

function renderSearchGrid(items, query, isLoading = false) {
  if (!els.searchResultsGrid) return;
  if (items.length === 0 && isLoading) {
    lastGridSignature = '__loading__';
    els.searchLiveCount.textContent = 'Searching…';
    els.searchResultsGrid.innerHTML = Array.from({ length: 6 }, () =>
      '<div class="search-sk-card"><div class="search-sk-media sk-bar"></div><div class="sk-bar sk-w-65" style="margin-top:8px"></div></div>'
    ).join('');
    return;
  }
  const sig = items.map((i) => i.id).join(',');
  if (sig === lastGridSignature && items.length > 0) {
    els.searchLiveCount.textContent = query ? `${items.length} results` : 'Popular Searches';
    return;
  }
  lastGridSignature = sig;
  els.searchResultsGrid.innerHTML = '';
  els.searchLiveCount.textContent = query ? `${items.length} results` : 'Popular Searches';

  if (items.length === 0) {
    els.searchResultsGrid.innerHTML = `<div class="search-tv-empty">No titles matching “${query}”: try another spelling or movie name.</div>`;
    return;
  }

  items.slice(0, 18).forEach((raw) => {
    const item = {
      id: String(raw.id),
      title: raw.title || raw.t || `Title #${raw.id}`,
      poster: raw.poster || `/api/img?url=${encodeURIComponent(`https://imgcdn.kim/poster/341/${raw.id}.jpg`)}&id=${encodeURIComponent(raw.id)}`,
      year: raw.year || raw.y || '',
      runtime: raw.runtime || '',
      hdsd: raw.hdsd || 'HD',
      ua: raw.ua || '',
      type: raw.type || raw.tp || 'm'
    };

    const card = document.createElement('div');
    card.className = 'search-tv-card';

    const media = document.createElement('div');
    media.className = 'card-media';
    const img = document.createElement('img');
    img.src = item.poster;
    img.alt = item.title;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = () => {
      img.onerror = null;
      img.src = `/api/poster/${encodeURIComponent(item.id)}.svg`;
    };
    media.appendChild(img);

    const actions = document.createElement('div');
    actions.className = 'card-actions-bar';
    const playBtn = document.createElement('button');
    playBtn.className = 'circle-icon-btn circle-play';
    playBtn.innerHTML = ICONS.play;
    playBtn.title = 'Play';
    playBtn.onclick = (e) => { e.stopPropagation(); playItemDirectly(item); };

    const listBtn = document.createElement('button');
    const saved = state.myList.has(item.id);
    listBtn.className = `circle-icon-btn${saved ? ' active' : ''}`;
    listBtn.dataset.watchlistId = item.id;
    listBtn.innerHTML = saved ? ICONS.check : ICONS.plus;
    listBtn.title = saved ? 'Remove from My List' : 'Add to My List';
    listBtn.onclick = (e) => { e.stopPropagation(); toggleMyList(item.id); };

    const infoBtn = document.createElement('button');
    infoBtn.className = 'circle-icon-btn circle-info';
    infoBtn.innerHTML = ICONS.chevronDown;
    infoBtn.title = 'More Info';
    infoBtn.onclick = (e) => { e.stopPropagation(); openTitleModal(item.id); };

    actions.append(playBtn, listBtn, infoBtn);
    media.appendChild(actions);

    const metaWrap = document.createElement('div');
    metaWrap.className = 'search-tv-card-meta';
    const name = document.createElement('div');
    name.className = 'title-card-name';
    name.textContent = item.title;
    const mini = document.createElement('div');
    mini.className = 'title-card-mini';
    renderCardMeta(mini, item);
    metaWrap.append(name, mini);

    card.append(media, metaWrap);
    card.onclick = () => openTitleModal(item.id, card);
    els.searchResultsGrid.appendChild(card);
  });
}

function normalizeSearchText(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function rankClientSearch(items, q) {
  const qNorm = normalizeSearchText(q);
  if (!qNorm) return items;
  const qTokens = qNorm.split(' ').filter(Boolean);
  const esc = qNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wbRe = new RegExp(`(?:^|\\s)${esc}(?:\\s|$)`);

  const scoreOf = (title) => {
    const tNorm = normalizeSearchText(title);
    if (!tNorm) return 0;
    if (tNorm === qNorm) return 1000;
    if (tNorm.startsWith(`${qNorm} `)) return 860;
    if (wbRe.test(tNorm)) return 680;
    if (tNorm.startsWith(qNorm)) return qNorm.length <= 2 ? 220 : 620;
    const tTokens = tNorm.split(' ');
    if (qTokens.every((qt) => tTokens.includes(qt))) return 520;
    if (qNorm.length > 2 && qTokens.every((qt) => tTokens.some((tt) => tt.startsWith(qt)))) return 360;
    if (tNorm.includes(qNorm)) return qNorm.length <= 3 ? 10 : 120;
    return 0;
  };

  const seen = new Set();
  const scored = [];
  for (const it of items) {
    const sid = String(it?.id || '');
    if (!sid || seen.has(sid)) continue;
    seen.add(sid);
    scored.push({ it, score: scoreOf(it.t || it.title || '') });
  }
  const hasStrong = scored.some((x) => x.score >= 500);
  const kept = scored.filter((x) => (hasStrong && qNorm.length <= 3 ? x.score >= 220 : hasStrong ? x.score >= 120 : x.score > 0));
  kept.sort((a, b) => b.score - a.score);
  return kept.map((x) => x.it);
}

function handleOverlayQueryChange(immediate = false) {
  const q = els.searchOverlayInput.value.trim();
  clearTimeout(overlaySearchTimer);

  if (!q) {
    const popular = localCatalogSearch('');
    renderSearchSuggestions(popular, '');
    renderSearchGrid(popular, '', false);
    return;
  }

  // Never flash stale local-catalog hits that jump when real results arrive
  renderSearchSuggestions([], q);
  renderSearchGrid([], q, true);

  overlaySearchTimer = setTimeout(async () => {
    try {
      const data = await api.search(q);
      if (els.searchOverlayInput.value.trim() !== q) return;
      const remote = data.searchResult || [];
      renderSearchSuggestions(remote, q);
      renderSearchGrid(remote, q, false);
    } catch {
      if (els.searchOverlayInput.value.trim() === q) {
        renderSearchGrid([], q, false);
      }
    }
  }, immediate ? 20 : 180);
}

let searchOverlayTimer = null;
function openSearchOverlay(initialQuery = '') {
  initVirtualKeyboard();
  clearTimeout(searchOverlayTimer);
  els.searchOverlay.classList.remove('hide');
  document.body.style.overflow = 'hidden';
  if (initialQuery) els.searchOverlayInput.value = initialQuery;
  lastGridSignature = '';
  handleOverlayQueryChange(true);
  requestAnimationFrame(() => {
    els.searchOverlay.classList.add('is-open');
    els.searchOverlayInput.focus();
  });
}

function closeSearchOverlay() {
  els.searchOverlay.classList.remove('is-open');
  clearTimeout(searchOverlayTimer);
  searchOverlayTimer = setTimeout(() => {
    els.searchOverlay.classList.add('hide');
    if (
      els.detailModal.classList.contains('hide') &&
      els.exploreOverlay.classList.contains('hide') &&
      els.luckyModal?.classList.contains('hide')
    ) {
      document.body.style.overflow = '';
    }
  }, 260);
}

// ── Event bindings ────────────────────────────────────────────────────────
let lastScrolled = false;
let scrollTicking = false;
window.addEventListener('scroll', () => {
  if (scrollTicking) return;
  scrollTicking = true;
  requestAnimationFrame(() => {
    const isScrolled = window.scrollY > 24;
    if (isScrolled !== lastScrolled) {
      lastScrolled = isScrolled;
      els.header.classList.toggle('scrolled', isScrolled);
    }
    scrollTicking = false;
  });
}, { passive: true });

let activeTabIdx = 0;
els.navTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-filter]');
  if (!btn) return;
  const allTabs = [...els.navTabs.querySelectorAll('.navigation-tab')];
  const nextIdx = Math.max(0, allTabs.indexOf(btn));
  const dir = nextIdx >= activeTabIdx ? 1 : -1;
  activeTabIdx = nextIdx;
  els.rowsContainer.style.setProperty('--tab-dir', String(dir));
  state.filter = btn.dataset.filter;
  if (state.filter !== 't' && state.filter !== 'm') state.genre = '';
  allTabs.forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  updateGenreBar();
  els.rowsContainer.classList.remove('rows-switching');
  void els.rowsContainer.offsetWidth;
  els.rowsContainer.classList.add('rows-switching');
  if ((state.filter === 't' || state.filter === 'm') && state.genre) {
    renderGenreResults(state.genre, state.filter);
  } else {
    renderRows();
  }
});

if (els.genreSelect) {
  els.genreSelect.addEventListener('change', () => {
    state.genre = els.genreSelect.value;
    updateGenreBar();
    if (state.genre) {
      renderGenreResults(state.genre, state.filter === 't' ? 't' : 'm');
    } else {
      renderRows();
    }
  });
}

if (els.genreClearBtn) {
  els.genreClearBtn.addEventListener('click', () => {
    state.genre = '';
    updateGenreBar();
    renderRows();
  });
}

if (els.billboardPrev) els.billboardPrev.onclick = () => cycleBillboard(-1);
if (els.billboardNext) els.billboardNext.onclick = () => cycleBillboard(1);
if (els.billboard) {
  els.billboard.addEventListener('mouseenter', () => { state.heroHover = true; });
  els.billboard.addEventListener('mouseleave', () => { state.heroHover = false; });
}

setInterval(() => {
  if (
    !state.heroHover &&
    els.detailModal.classList.contains('hide') &&
    els.searchOverlay.classList.contains('hide') &&
    els.luckyModal?.classList.contains('hide')
  ) {
    cycleBillboard(1);
  }
}, 7500);

// ── Profile Dropdown & Lucky Mood Matcher ────────────────────────────────
const luckyMatcher = createLuckyMatcher({
  els,
  getCatalogRows: () => state.catalog?.rows || [],
  getFeaturedId: () => state.catalog?.featured?.id || '',
  onPlay: (item) => playItemDirectly(item),
  onOpenModal: (id) => openTitleModal(id),
  onToggleList: (id) => toggleMyList(id),
  isInList: (id) => state.myList.has(String(id))
});

let profileMenuTimer = null;
function renderProfileMenu() {
  if (els.profileListCount) {
    const n = state.myList.size;
    els.profileListCount.textContent = n === 1 ? '1 saved title' : `${n} saved titles`;
  }
  if (els.profileLangPills) {
    const curLang = localStorage.getItem('lang') || '';
    els.profileLangPills.querySelectorAll('.pm-lang-pill').forEach((pill) => {
      pill.classList.toggle('active', pill.dataset.lang === curLang);
    });
  }
}

function openProfileMenu() {
  if (!els.profileMenu || !els.profileChip) return;
  clearTimeout(profileMenuTimer);
  renderProfileMenu();
  els.profileMenu.classList.remove('hide');
  els.profileChip.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => els.profileMenu.classList.add('is-open'));
}

function closeProfileMenu() {
  if (!els.profileMenu || !els.profileChip) return;
  els.profileMenu.classList.remove('is-open');
  els.profileChip.setAttribute('aria-expanded', 'false');
  clearTimeout(profileMenuTimer);
  profileMenuTimer = setTimeout(() => els.profileMenu.classList.add('hide'), 200);
}

if (els.profileChip) {
  els.profileChip.onclick = (e) => {
    e.stopPropagation();
    if (els.profileMenu?.classList.contains('hide')) openProfileMenu();
    else closeProfileMenu();
  };
}

if (els.openLuckyBtn) {
  els.openLuckyBtn.onclick = () => {
    closeProfileMenu();
    luckyMatcher.open();
  };
}

if (els.profileMyListBtn) {
  els.profileMyListBtn.onclick = () => {
    closeProfileMenu();
    const myListTab = els.navTabs?.querySelector('[data-filter="mylist"]');
    myListTab?.click();
  };
}

if (els.profileLangPills) {
  els.profileLangPills.addEventListener('click', async (e) => {
    const pill = e.target.closest('[data-lang]');
    if (!pill) return;
    const lang = pill.dataset.lang || '';
    localStorage.setItem('lang', lang);
    localStorage.setItem('kv_audio_pref', lang);
    if (typeof window.__kvSyncAudio === 'function') window.__kvSyncAudio(lang);
    if (lang) {
      try { await api.setLanguage(lang); } catch { /* ignore */ }
    }
    renderProfileMenu();
  });
}

document.addEventListener('click', (e) => {
  if (els.profileMenu && !els.profileMenu.classList.contains('hide') && !els.profileWrap?.contains(e.target)) {
    closeProfileMenu();
  }
});

if (els.exploreClose) els.exploreClose.onclick = closeExploreOverlay;
if (els.exploreFilters) {
  els.exploreFilters.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-type]');
    if (!btn) return;
    activeExploreType = btn.dataset.type;
    els.exploreFilters.querySelectorAll('.explore-filter-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderExploreGrid();
  });
}

els.searchToggle.onclick = () => openSearchOverlay();
if (els.searchBox) els.searchBox.onclick = () => openSearchOverlay();
if (els.searchOverlayClose) els.searchOverlayClose.onclick = closeSearchOverlay;
if (els.searchOverlayInput) {
  els.searchOverlayInput.addEventListener('input', () => handleOverlayQueryChange(false));
  els.searchOverlayInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const topCard = els.searchResultsGrid?.querySelector('.search-tv-card');
      topCard?.click();
    }
  });
}

els.modalClose.onclick = closeModal;
els.detailModal.addEventListener('click', (e) => {
  if (e.target === els.detailModal) closeModal();
});

document.addEventListener('keydown', (e) => {
  const modalOpen = !els.detailModal.classList.contains('hide');
  const exploreOpen = !els.exploreOverlay.classList.contains('hide');
  const searchOpen = !els.searchOverlay.classList.contains('hide');
  const luckyOpen = luckyMatcher.isOpen();
  const profileOpen = els.profileMenu && !els.profileMenu.classList.contains('hide');

  if (e.key === 'Escape') {
    if (modalOpen) closeModal();
    else if (luckyOpen) luckyMatcher.close();
    else if (exploreOpen) closeExploreOverlay();
    else if (searchOpen) closeSearchOverlay();
    else if (profileOpen) closeProfileMenu();
    return;
  }

  // Press '/' anywhere on Home (outside inputs) to open interactive keyboard search
  if (!searchOpen && !exploreOpen && !modalOpen && !luckyOpen && e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
    e.preventDefault();
    openSearchOverlay();
    return;
  }

  // Real-time physical keyboard sync with on-screen keypad when search overlay is active
  if (searchOpen && !modalOpen && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (/^[a-z0-9]$/i.test(e.key) || e.key === ' ' || e.key === 'Backspace') {
      flashVirtualKey(e.key);
      if (document.activeElement !== els.searchOverlayInput) {
        e.preventDefault();
        applyVirtualKeyInput(e.key);
      }
    }
  }
});

els.modalWatchlistBtn.onclick = () => {
  if (!state.activeTitle) return;
  toggleMyList(state.activeTitle.id);
};

els.seasonSelect.addEventListener('change', async () => {
  if (!state.activeTitle) return;
  const res = await api.getEpisodes(els.seasonSelect.value, state.activeTitle.id);
  renderEpisodes(res.episodes || []);
  renderLanguageChips(res.lang || [], res.d_lang);
});

function preloadImg(url, timeoutMs = 2800) {
  return new Promise((resolve) => {
    if (!url) return resolve();
    const img = new Image();
    const tid = setTimeout(() => { img.onload = img.onerror = null; resolve(); }, timeoutMs);
    img.onload = img.onerror = () => {
      clearTimeout(tid);
      resolve();
    };
    img.src = url;
  });
}

async function init() {
  if (window.__kvGatePromise) {
    const allowed = await window.__kvGatePromise;
    if (!allowed) return;
  }
  renderProfileMenu();
  try {
    const catalog = await api.getHome();
    state.catalog = catalog;
    if (els.profileStatusText) {
      els.profileStatusText.textContent = window.__kvUser ? 'Account synced' : 'Online';
    }

    // Build real dynamic hero rotation directly from live catalog rows (no hardcoded list!)
    FEATURED_ROTATION = buildDynamicFeaturedRotation(catalog);
    if (!FEATURED_ROTATION.length && catalog.featured?.id) {
      FEATURED_ROTATION = [String(catalog.featured.id)];
    }

    // Render rows + opening hero IMMEDIATELY (zero blocking image/detail wait!)
    state.featuredIdx = 0;
    renderBillboard(catalog.featured);
    updateGenreBar();
    renderRows();
    els.heroSkeleton?.classList.add('hide');
    els.billboard?.classList.remove('hide');

    // Enrich slide 0 with full live metadata & prefetch neighbor slides in background
    const firstId = FEATURED_ROTATION[0];
    if (firstId) {
      api.getTitle(firstId)
        .then((d) => {
          state.featuredCache.set(firstId, d);
          if (state.featuredIdx === 0) {
            renderBillboard({
              id: firstId,
              playId: d.type === 't' && d.episodes?.[0]?.id ? d.episodes[0].id : firstId,
              title: d.title,
              year: d.year,
              runtime: d.runtime || (d.season?.length ? `${d.season.length} Season${d.season.length > 1 ? 's' : ''}` : ''),
              genre: d.genre,
              desc: d.desc,
              ua: d.ua,
              type: d.type,
              cleanBackdrop: d.cleanBackdrop,
              backdrop: d.backdrop,
              poster: d.poster,
              logo: d.logo
            });
          }
          // Silently prefetch next & prev spotlight metadata for instant arrow swaps
          const nextId = FEATURED_ROTATION[1];
          const prevId = FEATURED_ROTATION[FEATURED_ROTATION.length - 1];
          for (const nid of [nextId, prevId]) {
            if (nid && nid !== firstId && !state.featuredCache.has(nid)) {
              api.getTitle(nid).then((nd) => state.featuredCache.set(nid, nd)).catch(() => {});
            }
          }
        })
        .catch(() => {});
    }

    // Seamless return from player back to exact tab, genre, scroll, and modal
    try {
      const rawReturn = sessionStorage.getItem('kv_return_state');
      if (rawReturn) {
        sessionStorage.removeItem('kv_return_state');
        const ret = JSON.parse(rawReturn);
        if (ret.filter && ret.filter !== 'all') {
          state.filter = ret.filter;
          state.genre = ret.genre || '';
          const allTabs = [...els.navTabs.querySelectorAll('.navigation-tab')];
          allTabs.forEach((b) => b.classList.toggle('active', b.dataset.filter === state.filter));
          updateGenreBar();
          if ((state.filter === 't' || state.filter === 'm') && state.genre) {
            await renderGenreResults(state.genre, state.filter);
          } else {
            renderRows();
          }
        }
        if (Number.isFinite(ret.scrollY) && ret.scrollY > 0) {
          requestAnimationFrame(() => window.scrollTo(0, ret.scrollY));
        }
        if (ret.modalId) {
          openTitleModal(ret.modalId, null);
        }
      }
    } catch { /* ignore restore errors */ }
  } catch (err) {
    els.heroSkeleton?.classList.add('hide');
    els.billboard?.classList.remove('hide');
    els.rowsContainer.innerHTML = `<div class="lolomo-row"><div class="row-header-row"><h2 class="row-header-title">Error loading catalog: ${err.message}</h2></div></div>`;
  }
}

init();
