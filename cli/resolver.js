'use strict';

const store = require('./store');

// Ensure TMDB module sees API key from ~/.kynovue/config.json or project .env
const initialCfg = store.loadConfig();
if (initialCfg.tmdbApiKey && !process.env.TMDB_API_KEY) {
  process.env.TMDB_API_KEY = initialCfg.tmdbApiKey;
}

const catalog = require('../data/realCatalog');
const tmdb = require('../lib/tmdb');
const fallbackStreams = require('../lib/fallbackStreams');

const PLAYER_ORIGIN_RE = /^https:\/\/net\d+\.cc$/i;

function resolvePlayerOrigin(rawUrl, fallbackUrl) {
  if (!rawUrl) return fallbackUrl;
  try {
    const origin = new URL(String(rawUrl)).origin;
    return PLAYER_ORIGIN_RE.test(origin) ? origin : fallbackUrl;
  } catch {
    return fallbackUrl;
  }
}

function isValidPlayToken(h) {
  return typeof h === 'string' && h.length > 0 && !h.includes('::ni::i::') && !h.includes('::ni::ip::');
}

function isCloudflareHtml(status, text) {
  if (status === 403 || status === 503) {
    return text.includes('Just a moment') || text.includes('challenges.cloudflare.com') || text.includes('_cf_chl_opt');
  }
  return false;
}

async function fetchUpstream(url, options = {}) {
  const cfg = store.loadConfig();
  const headers = {
    'User-Agent': cfg.userAgent,
    'Accept': 'text/html,application/json,*/*;q=0.9',
    'Accept-Language': 'en-US,en;q=0.9,hi;q=0.8',
    ...(cfg.cookie ? { Cookie: cfg.cookie } : {}),
    ...(options.headers || {})
  };
  const res = await fetch(url, {
    ...options,
    headers,
    signal: AbortSignal.timeout(10000)
  });
  const text = await res.text();
  if (isCloudflareHtml(res.status, text)) {
    const err = new Error('Cloudflare verification required');
    err.blocked = true;
    throw err;
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return text;
}

function parseBodyAttrs(html) {
  const bm = html.match(/<body([^>]*)>/i);
  if (!bm) return {};
  const attrs = {};
  let m;
  const re = /([a-zA-Z0-9_-]+)=["']([^"']*)["']/g;
  while ((m = re.exec(bm[1])) !== null) attrs[m[1]] = m[2];
  return {
    time: attrs['data-time'] || '',
    h: attrs['data-h'] || '',
    title: attrs['data-title'] || '',
    nextep: attrs['data-nextep'] || '',
    type: attrs['data-type'] || 'm',
    year: attrs['data-year'] || '',
    runtime: attrs['data-runtime'] || '',
    maindesc: attrs['data-maindesc'] || '',
    eptitle: attrs['data-eptitle'] || '',
    epnum: attrs['data-epnum'] || '',
    senum: attrs['data-senum'] || '',
    epdesc: attrs['data-ep-desc'] || '',
    series_id: attrs['data-series_id'] || ''
  };
}

function getHomeRows() {
  const home = catalog.getHomeCatalog();
  const rows = [];

  const history = store.getHistory();
  if (history.length > 0) {
    rows.push({
      title: 'Continue Watching',
      items: history.map((h) => ({
        id: h.id,
        playId: h.playId || h.id,
        title: h.title,
        year: h.year || '',
        type: h.type || 'm',
        epLabel: h.epLabel || ''
      }))
    });
  }

  const myList = store.getMyList();
  if (myList.length > 0) {
    rows.push({
      title: 'My List',
      items: myList.map((x) => ({
        id: x.id,
        title: x.title,
        year: x.year || '',
        type: x.type || 'm'
      }))
    });
  }

  for (const row of home.rows || []) {
    if (/^continue watching/i.test(row.title || '')) continue;
    rows.push({
      title: row.title,
      items: (row.items || []).map((item) => ({
        id: String(item.id),
        title: item.title || item.t || `Title #${item.id}`,
        year: String(item.year || item.y || ''),
        runtime: String(item.runtime || ''),
        ua: String(item.ua || ''),
        type: String(item.type || item.tp || 'm')
      }))
    });
  }
  return rows;
}

async function search(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const cfg = store.loadConfig();

  const items = [];
  const seen = new Set();
  const seenTitles = new Set();
  const pushUnique = (item) => {
    const normTitle = String(item.title || '').toLowerCase().trim();
    if (!item.id || seen.has(item.id)) return;
    // Skip TMDB STANDARD duplicate when a CINEMA entry with the same title already exists
    if (String(item.id).startsWith('tmdb-') && seenTitles.has(normTitle)) return;
    seen.add(item.id);
    if (normTitle) seenTitles.add(normTitle);
    items.push(item);
  };

  try {
    const ts = Math.floor(Date.now() / 1000);
    const text = await fetchUpstream(
      `${cfg.upstreamUrl}/search.php?s=${encodeURIComponent(q)}&t=${ts}`,
      { headers: { Referer: `${cfg.upstreamUrl}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
    );
    const parsed = JSON.parse(text);
    for (const r of parsed?.searchResult || []) {
      pushUnique({
        id: String(r.id),
        title: r.t || r.title || `Title #${r.id}`,
        year: String(r.y || r.year || ''),
        type: String(r.tp || r.type || 'm')
      });
    }
  } catch { /* fall through to catalog + TMDB */ }

  for (const r of catalog.searchTitles(q)) {
    pushUnique({
      id: String(r.id),
      title: r.title || r.t || `Title #${r.id}`,
      year: String(r.year || r.y || ''),
      type: String(r.type || r.tp || 'm')
    });
  }

  try {
    const tmdbItems = await tmdb.searchMulti(q);
    for (const t of tmdbItems) {
      pushUnique({
        id: String(t.id),
        title: t.t,
        year: String(t.y || ''),
        type: String(t.tp || 'm'),
        tmdbId: t.tmdbId
      });
    }
  } catch { /* optional */ }

  return items.slice(0, 30);
}

async function getTitleDetails(id) {
  const sid = String(id || '');
  const cfg = store.loadConfig();
  const tmdbRef = tmdb.parseTmdbId(sid);

  if (tmdbRef) {
    const d = await tmdb.getTmdbTitleDetails(tmdbRef.mediaType, tmdbRef.tmdbId);
    if (d) return d;
  }

  if (store.hasSessionCookie(cfg)) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const text = await fetchUpstream(
        `${cfg.upstreamUrl}/post.php?id=${encodeURIComponent(sid)}&t=${ts}`,
        { headers: { Referer: `${cfg.upstreamUrl}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      const parsed = JSON.parse(text);
      if (parsed && parsed.status !== 'n' && !parsed.error) {
        if (parsed.type === 't' && Array.isArray(parsed.season) && parsed.season.length > 0) {
          parsed.season = [...parsed.season].sort((a, b) => (Number(a.s) || 0) - (Number(b.s) || 0));
          const seasonOne = parsed.season.find((x) => String(x.s) === '1') || parsed.season[0];
          if (parsed.season.length > 1 && seasonOne?.id) {
            try {
              const epText = await fetchUpstream(
                `${cfg.upstreamUrl}/episodes.php?s=${encodeURIComponent(seasonOne.id)}&series=${encodeURIComponent(sid)}&t=${ts}`,
                { headers: { Referer: `${cfg.upstreamUrl}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
              );
              const epJson = JSON.parse(epText);
              if (Array.isArray(epJson?.episodes) && epJson.episodes.length > 0) {
                parsed.episodes = epJson.episodes;
              }
            } catch { /* keep default episodes */ }
          }
        }
        return { ...parsed, id: sid };
      }
    } catch { /* fall through */ }
  }

  const local = catalog.getTitleDetails(sid);
  if (local) return { ...local, id: sid };

  return { id: sid, title: `Title #${sid}`, type: 'm', year: '', desc: '', lang: [] };
}

async function getEpisodes(seasonId, seriesId) {
  const sm = String(seasonId || '').match(/^tmdb-s-(\d+)-(\d+)$/i);
  if (sm) {
    return tmdb.getTmdbSeasonEpisodes(Number(sm[1]), Number(sm[2]));
  }
  const cfg = store.loadConfig();
  if (store.hasSessionCookie(cfg)) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const text = await fetchUpstream(
        `${cfg.upstreamUrl}/episodes.php?s=${encodeURIComponent(seasonId)}&series=${encodeURIComponent(seriesId)}&t=${ts}`,
        { headers: { Referer: `${cfg.upstreamUrl}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed?.episodes)) return parsed.episodes;
    } catch { /* fall through */ }
  }
  const local = catalog.getEpisodes(seriesId, seasonId);
  return local?.episodes || [];
}

async function resolveStream(playId, metaHint = {}) {
  const sid = String(playId || '');
  const cfg = store.loadConfig();
  const isTmdbOnly = sid.startsWith('tmdb-');

  // 1. Primary Cinema Mode (NetMirror: 1080p + Hindi + multi-dub + synced VTT subs)
  if (!isTmdbOnly && store.hasSessionCookie(cfg)) {
    try {
      const playText = await fetchUpstream(`${cfg.upstreamUrl}/play.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Referer: `${cfg.upstreamUrl}/home`,
          Origin: cfg.upstreamUrl,
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: new URLSearchParams({ id: sid }).toString()
      });
      const playJson = JSON.parse(playText);
      if (playJson && isValidPlayToken(playJson.h)) {
        const playerBase = resolvePlayerOrigin(playJson.u, cfg.playerUrl);
        const cleanIn = playJson.h.startsWith('in=') ? playJson.h.slice(3) : playJson.h;
        const playerHtml = await fetchUpstream(
          `${playerBase}/play.php?id=${encodeURIComponent(sid)}&in=${encodeURIComponent(cleanIn)}`,
          { headers: { Referer: `${cfg.upstreamUrl}/`, Origin: cfg.upstreamUrl } }
        );
        if (!playerHtml.includes('err: 1003') && !playerHtml.includes('Page Not Found')) {
          const attrs = parseBodyAttrs(playerHtml);
          if (attrs.h) {
            const plText = await fetchUpstream(
              `${playerBase}/playlist.php?id=${encodeURIComponent(sid)}&t=${encodeURIComponent(attrs.title || '')}&tm=${encodeURIComponent(attrs.time || '')}&h=${encodeURIComponent(attrs.h)}`,
              { headers: { Referer: `${playerBase}/play.php?id=${encodeURIComponent(sid)}` } }
            );
            const pl = JSON.parse(plText);
            const entry = Array.isArray(pl) ? pl[0] : null;
            if (entry && Array.isArray(entry.sources) && entry.sources.length > 0) {
              const sources = entry.sources.map((s) => ({
                ...s,
                url: s.file.startsWith('//')
                  ? `https:${s.file}`
                  : s.file.startsWith('/')
                    ? `${playerBase}${s.file}`
                    : s.file
              }));
              const tracks = (entry.tracks || []).map((t) => ({
                ...t,
                url: t.file.startsWith('//') ? `https:${t.file}` : t.file
              }));
              const chosen = sources.find((s) => /full/i.test(s.label || '')) || sources.find((s) => s.default) || sources[0];
              return {
                mode: 'cinema',
                title: attrs.title || metaHint.title || `Title #${sid}`,
                year: attrs.year || metaHint.year || '',
                type: attrs.type || metaHint.type || 'm',
                url: chosen.url,
                sources,
                tracks,
                referer: `${playerBase}/`,
                origin: playerBase,
                cookie: cfg.cookie
              };
            }
          }
        }
      }
    } catch { /* fall through to Standard Mode */ }
  }

  // 2. Fallback Standard Mode (TMDB -> Hindi-first HLS + multi-subtitles)
  let tmdbId = Number(metaHint.tmdbId) || 0;
  let imdbId = String(metaHint.imdbId || '');
  let mediaType = metaHint.type === 't' || metaHint.type === 'tv' ? 'tv' : 'movie';
  let season = Number(metaHint.season) || 1;
  let episode = Number(metaHint.episode) || 1;

  const parsedTmdb = tmdb.parseTmdbId(sid);
  if (parsedTmdb) {
    tmdbId = parsedTmdb.tmdbId;
    mediaType = parsedTmdb.mediaType;
    if (parsedTmdb.kind === 'e') {
      season = parsedTmdb.season;
      episode = parsedTmdb.episode;
    }
  } else if (!tmdbId && metaHint.title) {
    const art = await tmdb.resolveArtwork(metaHint.seriesId || sid, {
      title: metaHint.title,
      year: metaHint.year || '',
      type: metaHint.type || 'm'
    });
    tmdbId = art?.tmdbId || 0;
    if (art?.mediaType) mediaType = art.mediaType;
  }

  if (tmdbId) {
    const fb = await fallbackStreams.resolveFallbackStreams({ tmdbId, imdbId, type: mediaType, season, episode });
    if (fb && Array.isArray(fb.sources) && fb.sources.length > 0) {
      const chosen = fb.sources.find((s) => s.default) || fb.sources[0];
      return {
        mode: 'fallback',
        title: metaHint.title || `Title #${sid}`,
        year: metaHint.year || '',
        type: mediaType === 'tv' ? 't' : 'm',
        url: chosen.file,
        sources: fb.sources.map((s) => ({ ...s, url: s.file })),
        tracks: (fb.tracks || []).map((t) => ({ ...t, url: t.file })),
        referer: 'https://vidrock.net/',
        origin: 'https://vidrock.net',
        cookie: ''
      };
    }
  }

  throw new Error('No playable stream found for this title. Try running `kynovue login` for Cinema Mode.');
}

module.exports = {
  getHomeRows,
  search,
  getTitleDetails,
  getEpisodes,
  resolveStream
};
