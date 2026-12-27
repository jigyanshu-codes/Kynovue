// Thin fetch wrapper with optional Companion Extension bridge + universal fallback hints

const UPSTREAM_URL = 'https://net11.cc';
const PLAYER_URL = 'https://net90.cc';
const PLAYER_ORIGIN_RE = /^https:\/\/net\d+\.cc$/i;

function resolvePlayerOrigin(rawUrl) {
  if (!rawUrl) return PLAYER_URL;
  try {
    const origin = new URL(String(rawUrl)).origin;
    return PLAYER_ORIGIN_RE.test(origin) ? origin : PLAYER_URL;
  } catch {
    return PLAYER_URL;
  }
}

function isValidPlayToken(h) {
  return typeof h === 'string' && h.length > 0 && !h.includes('::ni::i::') && !h.includes('::ni::ip::');
}

let extReady = false;
let extCheckPromise = null;
const pendingExtRequests = new Map();
let extReqSeq = 0;

// Short-lived cache for playback token probes & title metadata hints across pages
const playTokenCache = new Map();
const PLAY_TOKEN_TTL_MS = 3 * 60 * 1000;

function saveTitleHint(id, meta) {
  if (!id || !meta?.title) return;
  try {
    const raw = JSON.parse(sessionStorage.getItem('kv_title_hints') || '{}');
    raw[String(id)] = {
      title: String(meta.title),
      year: String(meta.year || ''),
      type: String(meta.type || 'm'),
      tmdbId: meta.tmdbId || null
    };
    const keys = Object.keys(raw);
    if (keys.length > 60) delete raw[keys[0]];
    sessionStorage.setItem('kv_title_hints', JSON.stringify(raw));
  } catch { /* ignore storage errors */ }
}

function getTitleHint(id) {
  if (!id) return null;
  try {
    const raw = JSON.parse(sessionStorage.getItem('kv_title_hints') || '{}');
    return raw[String(id)] || null;
  } catch {
    return null;
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  if (event.data.type === 'KV_EXT_READY') {
    extReady = true;
    return;
  }
  if (event.data.type === 'KV_EXT_FETCH_RES' || event.data.type === 'KV_EXT_FETCH_BIN_RES') {
    const { reqId, ok, status, text, b64, finalUrl, error } = event.data;
    const pending = pendingExtRequests.get(reqId);
    if (!pending) return;
    pendingExtRequests.delete(reqId);
    clearTimeout(pending.tid);
    if (!ok) {
      pending.reject(new Error(error || `Upstream HTTP ${status}`));
    } else {
      pending.resolve({ status, text, b64, finalUrl });
    }
  }
});

function ensureExtension(timeoutMs = 250) {
  if (extReady) return Promise.resolve(true);
  if (extCheckPromise) return extCheckPromise;
  extCheckPromise = new Promise((resolve) => {
    const onReady = (event) => {
      if (event.source === window && event.data?.type === 'KV_EXT_READY') {
        extReady = true;
        window.removeEventListener('message', onReady);
        resolve(true);
      }
    };
    window.addEventListener('message', onReady);
    window.postMessage({ type: 'KV_EXT_PING' }, '*');
    setTimeout(() => {
      window.removeEventListener('message', onReady);
      resolve(extReady);
    }, timeoutMs);
  });
  return extCheckPromise;
}

ensureExtension();

function extFetch(url, options = {}) {
  return new Promise((resolve, reject) => {
    const reqId = `kv_${++extReqSeq}_${Date.now()}`;
    const tid = setTimeout(() => {
      pendingExtRequests.delete(reqId);
      reject(new Error('Extension request timed out'));
    }, 12000);
    pendingExtRequests.set(reqId, { resolve, reject, tid });
    window.postMessage({
      type: 'KV_EXT_FETCH',
      reqId,
      url,
      method: options.method || 'GET',
      headers: options.headers || {},
      body: options.body || undefined
    }, '*');
  });
}

function isCloudflareHtml(text) {
  return typeof text === 'string' && (
    text.includes('Just a moment') ||
    text.includes('challenges.cloudflare.com') ||
    text.includes('_cf_chl_opt')
  );
}

async function extFetchJson(url, options = {}) {
  const { text } = await extFetch(url, options);
  if (isCloudflareHtml(text)) throw new Error('Cloudflare challenge on client');
  return JSON.parse(text);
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
    ua: attrs['data-ua'] || '',
    runtime: attrs['data-runtime'] || '',
    maindesc: attrs['data-maindesc'] || '',
    eptitle: attrs['data-eptitle'] || '',
    epnum: attrs['data-epnum'] || '',
    senum: attrs['data-senum'] || '',
    epdesc: attrs['data-ep-desc'] || '',
    series_id: attrs['data-series_id'] || ''
  };
}

function getCookie(name) {
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

async function requestJson(url, options = {}) {
  const token = getCookie('kv_csrf');
  const headers = {
    'X-Requested-With': 'Kynovue',
    ...(token ? { 'X-KV-Token': token } : {}),
    ...(options.headers || {})
  };
  const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body && body.error) msg = body.error;
    } catch {
      // ignore non-JSON errors
    }
    throw new Error(msg);
  }
  return res.json();
}

function base64ToArrayBuffer(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function resolvePlayToken(id) {
  const sid = String(id || '');
  const cached = playTokenCache.get(sid);
  if (cached && Date.now() < cached.exp) return cached.val;

  if (!sid.startsWith('tmdb-') && (await ensureExtension())) {
    try {
      let parsed = await extFetchJson(`${UPSTREAM_URL}/play.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: new URLSearchParams({ id: sid }).toString()
      });
      if (parsed && parsed.h && (parsed.h.includes('::ni::i::') || parsed.h.includes('::ni::ip::'))) {
        await extFetch(`${UPSTREAM_URL}/home`).catch(() => {});
        parsed = await extFetchJson(`${UPSTREAM_URL}/play.php`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest'
          },
          body: new URLSearchParams({ id: sid }).toString()
        });
      }
      if (parsed && isValidPlayToken(parsed.h)) {
        const val = { ...parsed, playerBase: resolvePlayerOrigin(parsed.u), mode: 'cinema' };
        playTokenCache.set(sid, { val, exp: Date.now() + PLAY_TOKEN_TTL_MS });
        return val;
      }
    } catch { /* fall through to server */ }
  }

  const serverRes = await requestJson('/api/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: sid })
  });
  const mode = serverRes.mode || (serverRes.h && !serverRes.h.startsWith('in=fallback::') ? 'cinema' : 'fallback');
  const val = { ...serverRes, mode };
  playTokenCache.set(sid, { val, exp: Date.now() + PLAY_TOKEN_TTL_MS });
  return val;
}

export const api = {
  isExtensionActive: () => extReady,
  fetchBuffer: (url, responseType = 'arraybuffer', headers = {}) => new Promise((resolve, reject) => {
    const reqId = `kvb_${++extReqSeq}_${Date.now()}`;
    const tid = setTimeout(() => {
      pendingExtRequests.delete(reqId);
      reject(new Error('Extension binary fetch timed out'));
    }, 20000);
    pendingExtRequests.set(reqId, {
      resolve: ({ status, b64, finalUrl }) => {
        const buf = base64ToArrayBuffer(b64 || '');
        if (responseType === 'text') {
          resolve({ status, data: new TextDecoder().decode(buf), url: finalUrl || url, byteLength: buf.byteLength });
        } else {
          resolve({ status, data: buf, url: finalUrl || url, byteLength: buf.byteLength });
        }
      },
      reject,
      tid
    });
    window.postMessage({ type: 'KV_EXT_FETCH_BIN', reqId, url, method: 'GET', headers }, '*');
  }),
  getStatus: () => requestJson('/api/status'),
  getHome: () => requestJson('/api/home'),

  checkPlaybackMode: async (id) => {
    try {
      const res = await resolvePlayToken(id);
      return res.mode === 'cinema' ? 'cinema' : 'fallback';
    } catch {
      return 'fallback';
    }
  },

  search: async (q) => {
    const query = String(q || '').trim();
    if (!query) return { head: 'Search', searchResult: [] };
    if (await ensureExtension()) {
      try {
        const ts = Math.floor(Date.now() / 1000);
        const parsed = await extFetchJson(
          `${UPSTREAM_URL}/search.php?s=${encodeURIComponent(query)}&t=${ts}`,
          { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
        );
        if (parsed && Array.isArray(parsed.searchResult) && parsed.searchResult.length > 0) {
          parsed.searchResult = parsed.searchResult.map((item) => {
            saveTitleHint(item.id, { title: item.t, year: item.y || item.year || '', type: item.tp || 'm' });
            const rawPoster = item.poster || `https://imgcdn.kim/poster/341/${item.id}.jpg`;
            return {
              ...item,
              poster: `/api/img?url=${encodeURIComponent(rawPoster)}&id=${encodeURIComponent(item.id)}&v=2`
            };
          });
          return parsed;
        }
      } catch { /* fall through to server + TMDB */ }
    }
    const res = await requestJson(`/api/search?q=${encodeURIComponent(query)}`);
    for (const item of res.searchResult || []) {
      saveTitleHint(item.id, { title: item.t || item.title, year: item.y || '', type: item.tp || 'm', tmdbId: item.tmdbId });
    }
    return res;
  },

  getMiniInfo: async (id) => {
    if (!String(id).startsWith('tmdb-') && (await ensureExtension())) {
      try {
        const ts = Math.floor(Date.now() / 1000);
        const info = await extFetchJson(
          `${UPSTREAM_URL}/mini-modal-info.php?id=${encodeURIComponent(id)}&t=${ts}`,
          { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
        );
        if (info && !info.error) return info;
      } catch { /* fall through to server */ }
    }
    return requestJson(`/api/info?id=${encodeURIComponent(id)}`);
  },

  getTitle: async (id) => {
    if (!String(id).startsWith('tmdb-') && (await ensureExtension())) {
      try {
        const ts = Math.floor(Date.now() / 1000);
        const parsed = await extFetchJson(
          `${UPSTREAM_URL}/post.php?id=${encodeURIComponent(id)}&t=${ts}`,
          { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
        );
        if (parsed && parsed.status !== 'n' && !parsed.error) {
          saveTitleHint(id, { title: parsed.title, year: parsed.year || '', type: parsed.type || 'm' });
          if (parsed.type === 't' && Array.isArray(parsed.season) && parsed.season.length > 0) {
            parsed.season = [...parsed.season].sort((a, b) => (Number(a.s) || 0) - (Number(b.s) || 0));
            const seasonOne = parsed.season.find((x) => String(x.s) === '1') || parsed.season[0];
            parsed.season = parsed.season.map((x) => ({
              ...x,
              sele: x.id === seasonOne.id ? ' selected' : ''
            }));
            if (parsed.season.length > 1 && seasonOne?.id) {
              try {
                const epJson = await extFetchJson(
                  `${UPSTREAM_URL}/episodes.php?s=${encodeURIComponent(seasonOne.id)}&series=${encodeURIComponent(id)}&t=${Math.floor(Date.now() / 1000)}`,
                  { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
                );
                if (epJson && Array.isArray(epJson.episodes) && epJson.episodes.length > 0) {
                  parsed.episodes = epJson.episodes;
                }
              } catch { /* keep default episodes */ }
            }
          }
          for (const ep of parsed.episodes || []) {
            saveTitleHint(ep.id, { title: parsed.title, year: parsed.year || '', type: 't' });
          }
          const rawPoster = parsed.poster || `https://imgcdn.kim/poster/341/${id}.jpg`;
          const rawBackdrop = parsed.backdrop || `https://imgcdn.kim/poster/h/${id}.jpg`;
          parsed.poster = `/api/img?url=${encodeURIComponent(rawPoster)}&id=${encodeURIComponent(id)}&v=2`;
          parsed.backdrop = `/api/img?url=${encodeURIComponent(rawBackdrop)}&id=${encodeURIComponent(id)}&v=2`;
          try {
            const art = await requestJson(
              `/api/artwork?id=${encodeURIComponent(id)}&title=${encodeURIComponent(parsed.title || '')}&year=${encodeURIComponent(parsed.year || '')}&type=${encodeURIComponent(parsed.type || 'm')}`
            );
            parsed.logo = art?.logo || '';
            parsed.cleanBackdrop = art?.backdrop || '';
          } catch {
            parsed.logo = '';
            parsed.cleanBackdrop = '';
          }
          return parsed;
        }
      } catch { /* fall through to server */ }
    }
    const res = await requestJson(`/api/title?id=${encodeURIComponent(id)}`);
    if (res?.title) saveTitleHint(id, { title: res.title, year: res.year || '', type: res.type || 'm', tmdbId: res.tmdbId });
    return res;
  },

  getEpisodes: async (seasonId, seriesId) => {
    if (!String(seasonId).startsWith('tmdb-') && (await ensureExtension())) {
      try {
        const ts = Math.floor(Date.now() / 1000);
        const epJson = await extFetchJson(
          `${UPSTREAM_URL}/episodes.php?s=${encodeURIComponent(seasonId)}&series=${encodeURIComponent(seriesId)}&t=${ts}`,
          { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
        );
        if (epJson && Array.isArray(epJson.episodes)) return epJson;
      } catch { /* fall through to server */ }
    }
    return requestJson(`/api/episodes?s=${encodeURIComponent(seasonId)}&series=${encodeURIComponent(seriesId)}`);
  },

  getGenre: (genre, type) =>
    requestJson(`/api/genre?genre=${encodeURIComponent(genre)}&type=${encodeURIComponent(type || 'm')}`),

  setLanguage: async (lang) => {
    if (await ensureExtension()) {
      try {
        await extFetch(`${UPSTREAM_URL}/language.php`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest'
          },
          body: new URLSearchParams({ lang }).toString()
        });
      } catch { /* also sync server */ }
    }
    return requestJson('/api/language', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang })
    });
  },

  playToken: (id) => resolvePlayToken(id),

  getPlayerMeta: async (id, token, playerBaseHint = '') => {
    const isFallback = !token || token.startsWith('in=fallback::');
    const activePlayerBase = resolvePlayerOrigin(playerBaseHint || playTokenCache.get(String(id))?.val?.playerBase || '');
    if (!isFallback && !token.startsWith('in=cached::') && !String(id).startsWith('tmdb-') && (await ensureExtension())) {
      try {
        const cleanIn = token.startsWith('in=') ? token.slice(3) : token;
        const { text } = await extFetch(
          `${activePlayerBase}/play.php?id=${encodeURIComponent(id)}&in=${encodeURIComponent(cleanIn)}`
        );
        if (!text.includes('err: 1003') && !text.includes('Page Not Found') && !isCloudflareHtml(text)) {
          const attrs = parseBodyAttrs(text);
          if (attrs.h || attrs.title) {
            let logo = '';
            try {
              const artId = attrs.series_id || id;
              const art = await requestJson(
                `/api/artwork?id=${encodeURIComponent(artId)}&title=${encodeURIComponent(attrs.title || '')}&year=${encodeURIComponent(attrs.year || '')}&type=${encodeURIComponent(attrs.type || 'm')}`
              );
              logo = art?.logo || '';
            } catch { /* optional */ }
            return { id, source: 'extension', mode: 'cinema', playerBase: activePlayerBase, logo, ...attrs };
          }
        }
      } catch { /* fall through to server */ }
    }
    const hint = getTitleHint(id);
    const qs = new URLSearchParams({
      id: String(id),
      in: String(token || ''),
      ...(activePlayerBase ? { u: activePlayerBase } : {}),
      ...(hint?.title ? { title: hint.title } : {}),
      ...(hint?.year ? { year: hint.year } : {}),
      ...(hint?.type ? { type: hint.type } : {})
    });
    return requestJson(`/api/player?${qs.toString()}`);
  },

  getPlaylist: async (id, title, tm, h, hints = {}) => {
    const isFallback = h === 'fallback' || hints.mode === 'fallback';
    const activePlayerBase = resolvePlayerOrigin(hints.playerBase || playTokenCache.get(String(id))?.val?.playerBase || '');
    if (!isFallback && h && !String(id).startsWith('tmdb-') && (await ensureExtension())) {
      try {
        const parsed = await extFetchJson(
          `${activePlayerBase}/playlist.php?id=${encodeURIComponent(id)}&t=${encodeURIComponent(title)}&tm=${encodeURIComponent(tm)}&h=${encodeURIComponent(h)}`
        );
        if (Array.isArray(parsed) && parsed[0]) {
          const entry = parsed[0];
          if (Array.isArray(entry.sources)) {
            entry.sources = entry.sources.map((src) => ({
              ...src,
              file: src.file.startsWith('//')
                ? `https:${src.file}`
                : src.file.startsWith('/')
                  ? `${activePlayerBase}${src.file}`
                  : src.file
            }));
          }
          if (Array.isArray(entry.tracks)) {
            entry.tracks = entry.tracks.map((tr) => ({
              ...tr,
              file: tr.file.startsWith('//') ? `https:${tr.file}` : tr.file
            }));
          }
          return [entry];
        }
      } catch { /* fall through to server */ }
    }
    const qs = new URLSearchParams({
      id: String(id),
      t: String(title || ''),
      tm: String(tm || ''),
      h: String(h || ''),
      ...(isFallback ? { mode: 'fallback' } : {}),
      ...(activePlayerBase ? { playerBase: activePlayerBase } : {}),
      ...(hints.tmdbId ? { tmdbId: String(hints.tmdbId) } : {}),
      ...(hints.imdbId ? { imdbId: String(hints.imdbId) } : {}),
      ...(hints.year ? { year: String(hints.year) } : {}),
      ...(hints.type ? { type: String(hints.type) } : {}),
      ...(hints.senum ? { s: String(hints.senum) } : {}),
      ...(hints.epnum ? { e: String(hints.epnum) } : {})
    });
    return requestJson(`/api/playlist?${qs.toString()}`);
  }
};
