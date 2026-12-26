'use strict';

const crypto = require('crypto');

const VR_BASE = 'https://vidrock.net';
const VR_SUB_BASE = 'https://sub.vdrk.site';
const VR_KEY = Buffer.from('7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f', 'hex');
const VR_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Referer': `${VR_BASE}/`,
  'Origin': VR_BASE
};

const STREAM_CACHE = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

function decryptVidrockUrl(enc) {
  let b64 = String(enc || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 28) throw new Error('Invalid ciphertext');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const ct = buf.subarray(12, buf.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', VR_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

const SERVER_META = {
  Nova: { quality: '1080p', priority: 10 },
  Astra: { quality: '1080p', priority: 9 },
  Atlas: { quality: '1080p', priority: 8 },
  Lyra: { quality: '720p', priority: 7 },
  Vega: { quality: '720p', priority: 6 },
  Elara: { quality: '480p', priority: 4 },
  Aether: { quality: '480p', priority: 3 }
};

async function probeHlsUrl(url, refererUrl) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': VR_HEADERS['User-Agent'],
        'Referer': refererUrl || `${VR_BASE}/`,
        'Origin': VR_BASE
      }
    });
    if (!res.ok) return false;
    const text = await res.text();
    return text.includes('#EXTM3U');
  } catch {
    return false;
  } finally {
    clearTimeout(tid);
  }
}

async function fetchVidrockSubtitles(tmdbId, type, season = 1, episode = 1) {
  const url = type === 'tv'
    ? `${VR_SUB_BASE}/v2/tv/${tmdbId}/${season}/${episode}`
    : `${VR_SUB_BASE}/v2/movie/${tmdbId}`;
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: VR_HEADERS });
    if (!res.ok) return [];
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    return list
      .filter((s) => s && s.file)
      .map((s) => ({
        file: s.file.startsWith('//') ? `https:${s.file}` : s.file,
        label: s.label || 'Subtitle',
        language: (s.label || 'en').slice(0, 3).toLowerCase(),
        kind: 'captions'
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(tid);
  }
}

async function fetchOpenSubtitles(imdbId, type, season = 1, episode = 1) {
  if (!imdbId) return [];
  const url = type === 'tv'
    ? `https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(imdbId)}:${season}:${episode}.json`
    : `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdbId)}.json`;
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.subtitles) ? data.subtitles : [];
    const seen = new Set();
    const out = [];
    for (const s of list) {
      if (!s?.url) continue;
      const lang = String(s.lang || 'en').toLowerCase();
      if (seen.has(lang)) continue;
      seen.add(lang);
      out.push({
        file: s.url,
        label: s.lang || 'Subtitle',
        language: lang.slice(0, 3),
        kind: 'captions'
      });
      if (out.length >= 16) break;
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(tid);
  }
}

async function resolveFallbackStreams({ tmdbId, imdbId = '', type = 'movie', season = 1, episode = 1 }) {
  if (!tmdbId) return null;
  const mediaType = type === 't' || type === 'tv' ? 'tv' : 'movie';
  const cacheKey = `${mediaType}:${tmdbId}:${season}:${episode}`;
  const cached = STREAM_CACHE.get(cacheKey);
  if (cached && Date.now() < cached.exp) return cached.data;

  const apiUrl = mediaType === 'tv'
    ? `${VR_BASE}/api/tv/${tmdbId}/${season}/${episode}`
    : `${VR_BASE}/api/movie/${tmdbId}`;

  const [rawStreams, vrSubs] = await Promise.all([
    (async () => {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 7000);
      try {
        const res = await fetch(apiUrl, { signal: ctrl.signal, headers: VR_HEADERS });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(tid);
      }
    })(),
    fetchVidrockSubtitles(tmdbId, mediaType, season, episode)
  ]);

  let tracks = vrSubs;
  if (tracks.length === 0 && imdbId) {
    tracks = await fetchOpenSubtitles(imdbId, mediaType, season, episode);
  }

  const candidates = [];
  if (rawStreams && typeof rawStreams === 'object') {
    for (const [serverName, info] of Object.entries(rawStreams)) {
      if (!info || !info.url || info.type !== 'hls') continue;
      try {
        const decrypted = decryptVidrockUrl(info.url);
        if (!decrypted.startsWith('https://')) continue;
        const meta = SERVER_META[serverName] || { quality: 'HD', priority: 1 };
        const lang = info.language || 'English';
        const langBonus = /hindi/i.test(lang) ? 20 : /english/i.test(lang) ? 5 : 0;
        candidates.push({
          serverName,
          url: decrypted,
          language: lang,
          quality: meta.quality,
          score: meta.priority + langBonus
        });
      } catch { /* ignore invalid entry */ }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  // Probe candidates in parallel so dead/502 mirrors are filtered out
  const probed = await Promise.all(
    candidates.map(async (c) => ({ ...c, alive: await probeHlsUrl(c.url) }))
  );
  const live = probed.filter((c) => c.alive);
  if (live.length === 0 && tracks.length === 0) return null;

  const sources = live.map((c, idx) => ({
    file: c.url,
    label: `${c.language} · ${c.quality}`,
    language: c.language,
    quality: c.quality,
    type: 'application/vnd.apple.mpegurl',
    default: idx === 0
  }));

  const data = { sources, tracks };
  if (sources.length > 0) {
    STREAM_CACHE.set(cacheKey, { data, exp: Date.now() + CACHE_TTL_MS });
  }
  return data;
}

module.exports = {
  resolveFallbackStreams
};
