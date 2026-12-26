// Kynovue Title Picker — Strict Multi-Facet Filter & Mood Matcher
import { api } from './api.js';

const SVG_ICONS = {
  film: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg>',
  tv: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="13" rx="2"/><path d="M8 21h8M12 19v2"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M6 4l14 8-14 8V4z"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>'
};

const ALL_PACE_OPTIONS = [
  { id: 'any', icon: SVG_ICONS.clock, label: 'Any Length', formats: ['any', 'm', 't'] },
  { id: 'quick', label: 'Under 2 Hours', formats: ['any', 'm'] },
  { id: 'feature', label: '2+ Hour Feature', formats: ['any', 'm'] },
  { id: 'mini', label: '1–2 Seasons', formats: ['any', 't'] },
  { id: 'marathon', label: '3+ Seasons', formats: ['any', 't'] }
];

const QUESTIONS = [
  {
    id: 'format',
    title: 'Format',
    multi: false,
    options: [
      { id: 'any', icon: SVG_ICONS.shuffle, label: 'Any' },
      { id: 'm', icon: SVG_ICONS.film, label: 'Movies' },
      { id: 't', icon: SVG_ICONS.tv, label: 'Series' }
    ]
  },
  {
    id: 'vibe',
    title: 'Genre & Mood',
    multi: true,
    options: [
      { id: 'thrill', label: 'Thrillers & Suspense' },
      { id: 'action', label: 'Action & Adventure' },
      { id: 'comedy', label: 'Comedy & Sitcoms' },
      { id: 'scifi', label: 'Sci-Fi' },
      { id: 'fantasy', label: 'Fantasy & Myth' },
      { id: 'crime', label: 'Crime & Mystery' },
      { id: 'horror', label: 'Horror' },
      { id: 'romance', label: 'Romance' },
      { id: 'drama', label: 'Drama' },
      { id: 'anime', label: 'Anime & Animation' }
    ]
  },
  {
    id: 'region',
    title: 'Region',
    multi: true,
    options: [
      { id: 'india', label: 'Indian & Bollywood' },
      { id: 'korea', label: 'Korean' },
      { id: 'us', label: 'Hollywood & US' },
      { id: 'japan', label: 'Japanese Anime' },
      { id: 'world', label: 'British & International' }
    ]
  },
  {
    id: 'pace',
    title: 'Length',
    multi: false,
    getOptions: (format) => ALL_PACE_OPTIONS.filter((o) => o.formats.includes(format))
  },
  {
    id: 'era',
    title: 'Release Era',
    multi: false,
    options: [
      { id: 'any', label: 'Any Year' },
      { id: 'fresh', label: '2024 – 2026' },
      { id: 'modern', label: '2018 – 2023' },
      { id: 'classic', label: 'Pre-2018' }
    ]
  },
  {
    id: 'audience',
    title: 'Maturity Rating',
    multi: false,
    options: [
      { id: 'any', label: 'All Ratings' },
      { id: 'family', label: 'U & U/A 7+' },
      { id: 'teen', label: 'Up to U/A 13+' },
      { id: 'mature', label: 'U/A 16+ & 18+' }
    ]
  },
  {
    id: 'extras',
    title: 'Highlights',
    multi: true,
    options: [
      { id: 'top10', label: 'Top 10 Today' },
      { id: 'highmatch', label: '65%+ Match' },
      { id: 'newrow', label: 'New on Netflix' },
      { id: 'instant', label: 'Instant Stream' }
    ]
  }
];

const VIBE_MATCHERS = {
  thrill: { re: /thriller|mystery|suspense|survival|deadly/i, label: 'Thrillers' },
  action: { re: /action|adventure|superhero|war|martial/i, label: 'Action' },
  comedy: { re: /comedy|comedies|sitcom|humor|parody/i, label: 'Comedy' },
  scifi: { re: /sci-fi|science fiction|cyber|space|alien/i, label: 'Sci-Fi' },
  fantasy: { re: /fantasy|magic|myth|supernatural|dragon/i, label: 'Fantasy' },
  crime: { re: /crime|heist|detective|courtroom|gangster|cartel/i, label: 'Crime' },
  horror: { re: /horror|zombie|ghost|vampire|haunted|scary/i, label: 'Horror' },
  romance: { re: /romantic|romance|love/i, label: 'Romance' },
  drama: { re: /drama|biographical|period|real life|emotional/i, label: 'Drama' },
  anime: { re: /anime|animation|cartoon|family features/i, label: 'Animation' }
};

const INDIA_RE = /\bhindi\b|hindi-language|bollywood|made in india|once upon a time in india|telugu-language|tamil-language|malayalam|kannada|punjabi|marathi|\b100 crore\b|\(hindi\)/i;

const REGION_MATCHERS = {
  india: {
    label: 'Indian',
    test: (corpus) => INDIA_RE.test(corpus)
  },
  korea: {
    label: 'Korean',
    test: (corpus) => /korean|k-drama/i.test(corpus)
  },
  us: {
    label: 'US',
    test: (corpus) => !INDIA_RE.test(corpus) && (/\bUS\b|US Movies|US TV Shows|Hollywood/i.test(corpus))
  },
  japan: {
    label: 'Japanese',
    test: (corpus) => /japanese|anime|manga|shounen/i.test(corpus)
  },
  world: {
    label: 'International',
    test: (corpus) =>
      !INDIA_RE.test(corpus) &&
      /\b(british|canadian|spanish|french|german|russian|singaporean|italian|nordic|thai|turkish)\b/i.test(corpus)
  }
};

function parseMinutes(runtime) {
  const s = String(runtime || '').toLowerCase();
  const h = s.match(/(\d+)\s*h/);
  const m = s.match(/(\d+)\s*m/);
  if (!h && !m) return null;
  return (h ? parseInt(h[1], 10) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
}

function parseSeasons(runtime) {
  const m = String(runtime || '').match(/(\d+)\s*season/i);
  return m ? parseInt(m[1], 10) : null;
}

function parseMatchPct(matchStr) {
  const m = String(matchStr || '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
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

export function createLuckyMatcher({
  els,
  getCatalogRows,
  getFeaturedId,
  onPlay,
  onOpenModal,
  onToggleList,
  isInList
}) {
  const answers = {
    format: 'any',
    vibe: new Set(),
    region: new Set(),
    pace: 'any',
    era: 'any',
    audience: 'any',
    extras: new Set()
  };

  let closeTimer = null;

  function buildPool() {
    const map = new Map();
    const rows = getCatalogRows() || [];
    for (const row of rows) {
      const rowTitle = row.title || '';
      const isTop10 = /top 10/i.test(rowTitle);
      const isNewRow = /new on|recent/i.test(rowTitle);
      for (const item of row.items || []) {
        const key = String(item.id);
        if (!map.has(key)) {
          map.set(key, {
            ...item,
            rowTags: [rowTitle],
            isTop10,
            isNewRow
          });
        } else {
          const prev = map.get(key);
          prev.rowTags.push(rowTitle);
          if (isTop10) prev.isTop10 = true;
          if (isNewRow) prev.isNewRow = true;
        }
      }
    }
    return [...map.values()];
  }

  function evaluateItem(item, jitter = 0) {
    const corpus = `${item.title || ''} ${item.genre || ''} ${(item.rowTags || []).join(' ')}`;
    const year = parseInt(item.year, 10) || 0;
    const mins = parseMinutes(item.runtime);
    const seasons = parseSeasons(item.runtime);
    const ua = String(item.ua || '');
    const pct = parseMatchPct(item.match);

    // 1. Hard check: Format
    if (answers.format !== 'any' && item.type && item.type !== answers.format) {
      return null;
    }

    // 2. Hard check: Region (never leak Hindi titles into Hollywood/US, etc.)
    const reasons = [];
    if (answers.region.size > 0) {
      let matchedRegion = false;
      for (const r of answers.region) {
        const matcher = REGION_MATCHERS[r];
        if (matcher && matcher.test(corpus)) {
          matchedRegion = true;
          reasons.push(matcher.label);
        }
      }
      if (!matchedRegion) return null;
    }

    // 3. Hard check: Maturity Rating
    if (answers.audience !== 'any') {
      const okFamily = /^(U|U\/A 7\+)$/i.test(ua) || /animation|family/i.test(corpus);
      const okTeen = /7\+|13\+|^U$/i.test(ua);
      const okMature = /16\+|18\+/i.test(ua);
      if (answers.audience === 'family' && !okFamily) return null;
      if (answers.audience === 'teen' && !okTeen) return null;
      if (answers.audience === 'mature' && !okMature) return null;
      reasons.push(answers.audience === 'family' ? 'Family' : ua || 'Match');
    }

    // Check secondary filters inside the valid Format+Region+Rating pool
    let vibeHits = 0;
    if (answers.vibe.size > 0) {
      for (const v of answers.vibe) {
        const matcher = VIBE_MATCHERS[v];
        if (matcher && matcher.re.test(corpus)) {
          vibeHits++;
          reasons.push(matcher.label);
        }
      }
    }

    let paceOk = answers.pace === 'any';
    if (answers.pace === 'quick') paceOk = Boolean((mins && mins <= 118) || (seasons && seasons === 1));
    else if (answers.pace === 'feature') paceOk = Boolean(mins && mins >= 120);
    else if (answers.pace === 'mini') paceOk = Boolean(seasons && seasons <= 2);
    else if (answers.pace === 'marathon') paceOk = Boolean(seasons && seasons >= 3);
    if (paceOk && answers.pace !== 'any') {
      reasons.push(ALL_PACE_OPTIONS.find((o) => o.id === answers.pace)?.label || 'Length');
    }

    let eraOk = answers.era === 'any';
    if (year) {
      if (answers.era === 'fresh') eraOk = year >= 2024;
      else if (answers.era === 'modern') eraOk = year >= 2018 && year <= 2023;
      else if (answers.era === 'classic') eraOk = year < 2018;
      if (eraOk && answers.era !== 'any') reasons.push(String(year));
    }

    let extrasHits = 0;
    if (answers.extras.has('top10') && (item.isTop10 || String(item.id) === getFeaturedId?.())) {
      extrasHits++;
      reasons.push('Top 10');
    }
    if (answers.extras.has('highmatch') && pct >= 65) {
      extrasHits++;
      reasons.push(`${pct}% Match`);
    }
    if (answers.extras.has('newrow') && (item.isNewRow || year >= 2025)) {
      extrasHits++;
      reasons.push('New on Netflix');
    }
    if (answers.extras.has('instant') && item.playable) {
      extrasHits++;
      reasons.push('Instant Stream');
    }

    const vibeOk = answers.vibe.size === 0 || vibeHits > 0;
    const extrasOk = answers.extras.size === 0 || extrasHits === answers.extras.size;
    const exactMatch = vibeOk && paceOk && eraOk && extrasOk;

    // Strict tier priority ensures exact matches always outrank relaxed matches
    let score = 0;
    if (exactMatch) score += 1000;
    else if (vibeOk) score += 500; // Same Format + Region + Genre even if length/era relaxed

    score += vibeHits * 80;
    if (paceOk && answers.pace !== 'any') score += 45;
    if (eraOk && answers.era !== 'any') score += 35;
    score += extrasHits * 40;
    if (item.logo) score += 8;
    if (pct) score += pct * 0.12;
    if (jitter) score += Math.random() * jitter;

    if (item.type) reasons.unshift(item.type === 't' ? 'Series' : 'Movie');

    return {
      item,
      exactMatch,
      vibeOk,
      score,
      reasons: [...new Set(reasons)].slice(0, 4)
    };
  }

  function rankMatches(jitter = 0) {
    const valid = buildPool()
      .map((item) => evaluateItem(item, jitter))
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
    const exactCount = valid.filter((r) => r.exactMatch).length;
    const genreCount = valid.filter((r) => r.vibeOk).length;
    return { valid, exactCount, genreCount };
  }

  function countSelectedFilters() {
    let n = 0;
    if (answers.format !== 'any') n++;
    n += answers.vibe.size;
    n += answers.region.size;
    if (answers.pace !== 'any') n++;
    if (answers.era !== 'any') n++;
    if (answers.audience !== 'any') n++;
    n += answers.extras.size;
    return n;
  }

  function updateSummary() {
    const selectedCount = countSelectedFilters();
    const { valid, exactCount } = rankMatches(0);
    const shownCount = selectedCount === 0 ? valid.length : exactCount;

    if (els.luckyLiveCount) {
      els.luckyLiveCount.textContent =
        exactCount > 0 || selectedCount === 0
          ? `${shownCount} ${shownCount === 1 ? 'match' : 'matches'}`
          : `${valid.length} closest in ${answers.region.size > 0 ? 'region' : 'catalog'}`;
    }
    if (els.luckySelectionSummary) {
      if (selectedCount === 0) {
        els.luckySelectionSummary.textContent = `${valid.length} titles available`;
      } else if (exactCount > 0) {
        els.luckySelectionSummary.textContent = `${selectedCount} filter${selectedCount > 1 ? 's' : ''} active · ${exactCount} exact ${exactCount === 1 ? 'match' : 'matches'}`;
      } else {
        els.luckySelectionSummary.textContent = `0 exact matches — ${valid.length} close ${answers.format === 'm' ? 'movies' : answers.format === 't' ? 'series' : 'titles'} available`;
      }
    }
  }

  function renderQuestions() {
    if (!els.luckyQuestions) return;
    els.luckyQuestions.innerHTML = '';

    for (const q of QUESTIONS) {
      const opts = q.getOptions ? q.getOptions(answers.format) : q.options;
      const block = document.createElement('section');
      block.className = 'lucky-q-block';

      const head = document.createElement('div');
      head.className = 'lucky-q-head';
      head.innerHTML = `
        <h3 class="lucky-q-title">${q.title}</h3>
        <span class="lucky-q-hint">${q.multi ? 'Multi-select' : 'Single'}</span>
      `;

      const grid = document.createElement('div');
      grid.className = 'lucky-opt-grid';

      for (const opt of opts) {
        const isActive = q.multi ? answers[q.id].has(opt.id) : answers[q.id] === opt.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lucky-chip${isActive ? ' active' : ''}`;
        btn.innerHTML = `${opt.icon ? `<span class="lucky-chip-icon">${opt.icon}</span>` : ''}<span>${opt.label}</span>`;
        btn.onclick = () => {
          if (q.multi) {
            if (answers[q.id].has(opt.id)) answers[q.id].delete(opt.id);
            else answers[q.id].add(opt.id);
          } else {
            answers[q.id] = opt.id;
            // Prune incompatible Length selection when switching between Movies and Series
            if (q.id === 'format') {
              const validPace = ALL_PACE_OPTIONS.filter((p) => p.formats.includes(opt.id)).map((p) => p.id);
              if (!validPace.includes(answers.pace)) answers.pace = 'any';
            }
          }
          renderQuestions();
          updateSummary();
        };
        grid.appendChild(btn);
      }

      block.append(head, grid);
      els.luckyQuestions.appendChild(block);
    }

    updateSummary();
  }

  function resetAnswers() {
    answers.format = 'any';
    answers.vibe.clear();
    answers.region.clear();
    answers.pace = 'any';
    answers.era = 'any';
    answers.audience = 'any';
    answers.extras.clear();
    renderQuestions();
  }

  function randomizeAnswers() {
    resetAnswers();
    const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
    answers.format = pickOne(['any', 'm', 't']);
    const vibes = QUESTIONS.find((q) => q.id === 'vibe').options;
    answers.vibe.add(pickOne(vibes).id);
    const regions = QUESTIONS.find((q) => q.id === 'region').options;
    if (Math.random() > 0.35) answers.region.add(pickOne(regions).id);
    answers.era = pickOne(['any', 'fresh', 'modern', 'classic']);
    answers.audience = pickOne(['any', 'family', 'teen', 'mature']);
    renderQuestions();
  }

  function showQuizView(animated = false) {
    els.luckyResultsView?.classList.add('hide');
    els.luckyQuizView?.classList.remove('hide');
    els.luckyFooter?.classList.remove('hide');
    if (els.luckyQuizView) {
      els.luckyQuizView.classList.remove('is-returning');
      if (animated) {
        void els.luckyQuizView.offsetWidth;
        els.luckyQuizView.classList.add('is-returning');
      }
    }
  }

  function renderResults(jitter = 6) {
    const { valid, exactCount } = rankMatches(jitter);

    els.luckyQuizView?.classList.add('hide');
    els.luckyFooter?.classList.add('hide');
    els.luckyResultsView?.classList.remove('hide');
    if (els.luckyResultsView) els.luckyResultsView.scrollTop = 0;

    if (valid.length === 0) {
      els.luckyHeroPick.innerHTML = `
        <div class="lucky-hero-content" style="padding: 24px 0;">
          <div class="lucky-hero-kicker">No Matching Titles</div>
          <h3 class="lucky-hero-title">Nothing matches this exact combination</h3>
          <p class="lucky-hero-desc">Try removing a strict region or maturity rating filter to broaden results.</p>
          <div class="lucky-hero-actions">
            <button class="btn btn-primary btn-pill" id="luckyEmptyReset">Reset Filters</button>
          </div>
        </div>
      `;
      document.getElementById('luckyEmptyReset').onclick = () => {
        resetAnswers();
        showQuizView();
      };
      els.luckyRunnerGrid.innerHTML = '';
      return;
    }

    const top = valid[0];
    const runners = valid.slice(1, 7);
    const item = top.item;
    const saved = isInList(item.id);
    const resNum = formatQualityNumber(item.hdsd);

    const kickerText = top.exactMatch
      ? 'Top Exact Match'
      : top.vibeOk
        ? 'Best Genre Match (Length / Era Relaxed)'
        : 'Closest Match in Selected Region';

    els.luckyHeroPick.innerHTML = `
      <div class="lucky-hero-bg-wrap">
        <img class="lucky-hero-bg" src="${item.cleanBackdrop || item.backdrop || item.poster}" alt="${item.title || ''}" onerror="this.onerror=null;this.src='/api/backdrop/${item.id}.svg'">
        <div class="lucky-hero-scrim"></div>
      </div>
      <div class="lucky-hero-content">
        <div class="lucky-hero-kicker">${kickerText}</div>
        ${item.logo ? `<img class="lucky-hero-logo" src="${item.logo}" alt="${item.title || ''}" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hide')">` : ''}
        <h3 class="lucky-hero-title${item.logo ? ' hide' : ''}">${item.title || `Title #${item.id}`}</h3>
        <div class="lucky-reasons">
          ${top.reasons.map((r) => `<span class="lucky-reason-pill">${r}</span>`).join('')}
        </div>
        <div class="lucky-hero-meta">
          ${item.match ? `<span class="match-badge">${item.match}</span>` : ''}
          ${item.year ? `<span>${item.year}</span>` : ''}
          ${item.runtime ? `<span>${item.runtime}</span>` : ''}
          ${resNum ? `<span class="tag-pill">${resNum}</span>` : ''}
          ${item.ua ? `<span class="tag-pill">${item.ua}</span>` : ''}
        </div>
        <p class="lucky-hero-desc" id="luckyTopDesc">${item.genre || ''}</p>
        <div class="lucky-hero-actions">
          <button class="btn btn-primary btn-pill" id="luckyTopPlay">${SVG_ICONS.play}<span>Play</span></button>
          <button class="btn btn-secondary btn-pill" id="luckyTopInfo">${SVG_ICONS.info}<span>More Info</span></button>
          <button class="circle-icon-btn circle-icon-lg${saved ? ' active' : ''}" id="luckyTopList" title="${saved ? 'Remove from My List' : 'Add to My List'}">${saved ? SVG_ICONS.check : SVG_ICONS.plus}</button>
        </div>
      </div>
    `;

    document.getElementById('luckyTopPlay').onclick = () => onPlay(item);
    document.getElementById('luckyTopInfo').onclick = () => {
      close();
      onOpenModal(item.id);
    };
    document.getElementById('luckyTopList').onclick = (e) => {
      onToggleList(item.id);
      const nowSaved = isInList(item.id);
      e.currentTarget.classList.toggle('active', nowSaved);
      e.currentTarget.innerHTML = nowSaved ? SVG_ICONS.check : SVG_ICONS.plus;
    };

    api.getTitle(item.id)
      .then((full) => {
        if (!full) return;
        const descEl = document.getElementById('luckyTopDesc');
        if (descEl && full.desc) descEl.textContent = full.desc;
      })
      .catch(() => {});

    const runnerHeadEl = els.luckyResultsView?.querySelector('.lucky-runner-head');
    if (runnerHeadEl) {
      runnerHeadEl.textContent =
        exactCount > 1
          ? `More Matching Picks (${exactCount - 1})`
          : 'More Picks Matching Your Format & Region';
    }

    els.luckyRunnerGrid.innerHTML = '';
    runners.forEach(({ item: rItem, reasons }, idx) => {
      const card = document.createElement('div');
      card.className = 'lucky-runner-card';
      card.style.animationDelay = `${Math.min(idx * 35, 180)}ms`;
      const qNum = formatQualityNumber(rItem.hdsd);
      card.innerHTML = `
        <div class="lucky-runner-media">
          <img src="${rItem.poster}" alt="${rItem.title || ''}" loading="lazy" onerror="this.onerror=null;this.src='/api/poster/${rItem.id}.svg'">
          <span class="lucky-runner-rank">#${idx + 2}</span>
        </div>
        <div class="lucky-runner-body">
          <div class="lucky-runner-title">${rItem.title || `Title #${rItem.id}`}</div>
          <div class="lucky-runner-meta">${[rItem.year, rItem.runtime, qNum].filter(Boolean).join(' · ')}</div>
          <div class="lucky-runner-reasons">${reasons.slice(0, 2).join(' · ') || rItem.genre || ''}</div>
        </div>
      `;
      card.onclick = () => {
        close();
        onOpenModal(rItem.id);
      };
      els.luckyRunnerGrid.appendChild(card);
    });
  }

  function open() {
    if (!els.luckyModal) return;
    clearTimeout(closeTimer);
    showQuizView();
    renderQuestions();
    els.luckyModal.classList.remove('hide');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      els.luckyModal.classList.add('is-open');
    });
  }

  function close() {
    if (!els.luckyModal) return;
    els.luckyModal.classList.remove('is-open');
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      els.luckyModal.classList.add('hide');
      if (
        els.detailModal?.classList.contains('hide') &&
        els.searchOverlay?.classList.contains('hide') &&
        els.exploreOverlay?.classList.contains('hide')
      ) {
        document.body.style.overflow = '';
      }
    }, 240);
  }

  if (els.luckyCloseBtn) els.luckyCloseBtn.onclick = close;
  if (els.luckyModal) {
    els.luckyModal.addEventListener('click', (e) => {
      if (e.target === els.luckyModal) close();
    });
  }
  if (els.luckyResetBtn) els.luckyResetBtn.onclick = resetAnswers;
  if (els.luckyRandomizeBtn) els.luckyRandomizeBtn.onclick = randomizeAnswers;
  if (els.luckyFindBtn) els.luckyFindBtn.onclick = () => renderResults(6);
  if (els.luckyBackBtn) els.luckyBackBtn.onclick = () => showQuizView(true);
  if (els.luckySpinBtn) els.luckySpinBtn.onclick = () => renderResults(20);

  return { open, close, isOpen: () => !els.luckyModal?.classList.contains('hide') };
}
