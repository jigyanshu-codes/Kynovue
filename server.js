require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const catalog = require('./data/realCatalog');
const tmdb = require('./lib/tmdb');
const cfRefresh = require('./lib/cfRefresh');
const fallbackStreams = require('./lib/fallbackStreams');
const redisCache = require('./lib/redisCache');
const userStore = require('./lib/userStore');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const IS_PROD = process.env.NODE_ENV === 'production';
const DIST_DIR = path.join(__dirname, 'dist');
const STATIC_DIR = IS_PROD && fs.existsSync(DIST_DIR) ? DIST_DIR : path.join(__dirname, 'public');
const UPSTREAM_URL = (process.env.UPSTREAM_URL || 'https://net11.cc').replace(/\/+$/, '');
const PLAYER_URL   = (process.env.PLAYER_URL   || 'https://net90.cc').replace(/\/+$/, '');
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
// 'auto' / 'real' = serve NetMirror catalog + live net52.cc streams + open-source demo fallback
// 'upstream' = require live net11.cc upstream
// 'demo' = open-source demo catalog only
const UPSTREAM_MODE = (process.env.UPSTREAM_MODE || 'auto').toLowerCase();
const UPSTREAM_COOKIE = process.env.UPSTREAM_COOKIE || '';
const UPSTREAM_PROXY = process.env.UPSTREAM_PROXY || '';
let proxyDispatcher = null;
let proxyFetch = null;
if (UPSTREAM_PROXY) {
  try {
    const undici = require('undici');
    proxyDispatcher = new undici.ProxyAgent(UPSTREAM_PROXY);
    proxyFetch = undici.fetch;
  } catch { /* undici optional */ }
}
const UPSTREAM_UA =
  process.env.UPSTREAM_USER_AGENT ||
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: true, limit: '64kb' }));

// ─── Security Headers, CSP & Anti-Embedding ───────────────────────────────
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.secure || req.get('x-forwarded-proto') === 'https' || req.hostname === 'localhost' || req.hostname === '127.0.0.1') {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  }
  if (req.secure || req.get('x-forwarded-proto') === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self' blob: https:; connect-src 'self' https:; font-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
  );
  next();
});

// ─── Signed Ephemeral Session & Anti-Scraper Guard ────────────────────────
function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function signToken(payload) {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 32);
  return `${payload}.${sig}`;
}

function verifyToken(token, maxAgeMs = 12 * 60 * 60 * 1000) {
  if (!token || typeof token !== 'string') return false;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 32);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const ts = Number(payload.split(':')[0]);
  return Number.isFinite(ts) && Date.now() - ts <= maxAgeMs;
}

function issueSessionCookies(req, res) {
  const nonce = crypto.randomBytes(8).toString('hex');
  const raw = `${Date.now()}:${nonce}`;
  const signed = signToken(raw);
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  const baseOpts = `Path=/; SameSite=Strict; Max-Age=43200${isHttps ? '; Secure' : ''}`;
  res.append('Set-Cookie', `kv_session=${encodeURIComponent(signed)}; HttpOnly; ${baseOpts}`);
  res.append('Set-Cookie', `kv_csrf=${encodeURIComponent(signed)}; ${baseOpts}`);
}

const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 60 * 1000).unref();

function rateLimit(maxPerMin) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const p = req.originalUrl || req.path || '';
    const bucketType = p.startsWith('/api/hls')
      ? 'hls'
      : (p.startsWith('/api/img') || p.startsWith('/api/poster/') || p.startsWith('/api/backdrop/'))
        ? 'img'
        : 'api';
    const key = `${ip}:${bucketType}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + 60 * 1000 };
      rateBuckets.set(key, bucket);
    }
    bucket.count++;
    if (bucket.count > maxPerMin) {
      return res.status(429).json({ error: 'Rate limit exceeded. Slow down.' });
    }
    next();
  };
}

const SCRAPER_UA_RE = /\b(curl|wget|python-requests|python-urllib|scrapy|httrack|go-http-client|libwww-perl|httpclient)\b/i;

function apiGuard(req, res, next) {
  const fetchSite = req.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return res.status(403).json({ error: 'Cross-site requests blocked' });
  }
  const ua = req.get('user-agent') || '';
  if (SCRAPER_UA_RE.test(ua)) {
    return res.status(403).json({ error: 'Automated clients are not permitted' });
  }
  const cookies = parseCookies(req.headers.cookie);
  if (!verifyToken(cookies.kv_session)) {
    return res.status(403).json({ error: 'Valid browser session required' });
  }
  const p = req.originalUrl.split('?')[0];
  const isMedia =
    p.startsWith('/api/img') ||
    p.startsWith('/api/poster/') ||
    p.startsWith('/api/backdrop/') ||
    p.startsWith('/api/hls') ||
    p.startsWith('/api/sub');
  if (!isMedia) {
    const csrfHdr = req.get('x-kv-token') || '';
    if (!verifyToken(csrfHdr)) {
      return res.status(403).json({ error: 'Missing or invalid request token' });
    }
  }
  next();
}

const SEND_FILE_OPTS = { dotfiles: 'allow' };
app.use('/vendor/hls.min.js', express.static(path.join(__dirname, 'node_modules/hls.js/dist/hls.min.js'), {
  dotfiles: 'allow',
  maxAge: '30d',
  immutable: true
}));
app.use(express.static(STATIC_DIR, {
  index: false,
  dotfiles: 'allow',
  etag: true,
  setHeaders(res, filePath) {
    if (/\.(woff2?|ttf|otf|png|jpg|jpeg|webp|svg|ico)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (/\.(css|js)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    } else {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// Cache titles discovered via live search so modals & player show real names
const knownTitles = new Map();

// In-memory LRU/TTL caches for Oracle VM efficiency
const titleCache = new Map();
const episodesCache = new Map();
const imgCache = new Map();
let homePayloadCache = null;

function getTtlCache(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.exp) {
    map.delete(key);
    return null;
  }
  return entry.val;
}

function setTtlCache(map, key, val, ttlMs = 10 * 60 * 1000, maxEntries = 400) {
  if (map.size >= maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, { val, exp: Date.now() + ttlMs });
}

function getReqBinding(req) {
  const cookies = parseCookies(req.headers.cookie);
  const sid = String(cookies.kv_session || '').slice(0, 20);
  const ip = String(req.get('cf-connecting-ip') || req.get('x-real-ip') || req.ip || req.socket?.remoteAddress || '');
  return { sid, ip };
}

function signMediaQuery(kind, target, req, ttlSec = 4 * 3600) {
  const { sid } = getReqBinding(req);
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${kind}|${target}|${sid}|${exp}`)
    .digest('hex')
    .slice(0, 24);
  return { exp, sig };
}

function verifyMediaQuery(kind, target, req) {
  const exp = Number(req.query.exp || 0);
  const sig = String(req.query.sig || '');
  if (!exp || !sig || Math.floor(Date.now() / 1000) > exp) return false;
  const { sid } = getReqBinding(req);
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${kind}|${target}|${sid}|${exp}`)
    .digest('hex')
    .slice(0, 24);
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function proxyImgUrl(url, fallbackId) {
  if (!url) return fallbackId ? `/api/poster/${encodeURIComponent(fallbackId)}.svg` : '';
  const abs = url.startsWith('//') ? `https:${url}` : url;
  // Direct CDN delivery (57ms vs ~800ms through VM proxy) — prevents half-loaded images & VM saturation.
  return abs;
}

// ─── Upstream proxy state ──────────────────────────────────────────────────
let upstreamState = {
  cloudflareChallenge: false,
  reachable: null,
  checkedAt: null
};

function buildHeaders(extra = {}) {
  const h = {
    'User-Agent': UPSTREAM_UA,
    'Accept': 'text/html,application/json,*/*;q=0.9',
    'Accept-Language': 'en-US,en;q=0.9,hi;q=0.8',
    'DNT': '1',
    ...extra
  };
  const liveCookie = cfRefresh.getLiveCookie();
  if (liveCookie) h['Cookie'] = liveCookie;
  return h;
}

function isCloudflarePage(status, body) {
  if (status === 403 || status === 503) {
    if (body.includes('Just a moment') || body.includes('challenges.cloudflare.com') || body.includes('_cf_chl_opt')) return true;
  }
  return body.includes('_cf_chl_opt') && body.includes('Just a moment');
}

async function fetchUpstream(url, options = {}) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 10000);
  try {
    const doFetch = proxyDispatcher && proxyFetch ? proxyFetch : fetch;
    const res = await doFetch(url, {
      ...options,
      redirect: 'follow',
      signal: ctrl.signal,
      headers: buildHeaders(options.headers || {}),
      ...(proxyDispatcher ? { dispatcher: proxyDispatcher } : {})
    });
    const text = await res.text();
    const blocked = isCloudflarePage(res.status, text);
    const isCatalogHost = url.startsWith(UPSTREAM_URL);
    if (isCatalogHost) {
      upstreamState = { cloudflareChallenge: blocked, reachable: !blocked && res.ok, checkedAt: new Date().toISOString() };
    }
    if (blocked) {
      const e = new Error('Cloudflare challenge — cf_clearance may be expired');
      e.blocked = true;
      e.status = res.status;
      throw e;
    }
    if (!res.ok) {
      const e = new Error(`Upstream HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return { text, status: res.status, headers: Object.fromEntries(res.headers.entries()) };
  } finally {
    clearTimeout(tid);
  }
}

function srtToVtt(srt) {
  const s = srt.replace(/\r+/g, '').trim();
  const v = s.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2 --> $3.$4');
  return v.startsWith('WEBVTT') ? v : `WEBVTT\n\n${v}\n`;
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

function rewritePlaylistEntry(id, entry, req) {
  const clone = JSON.parse(JSON.stringify(entry));
  if (Array.isArray(clone.sources)) {
    clone.sources = clone.sources.map((src) => {
      if (!src.file.startsWith('/hls/')) return src;
      const { exp, sig } = signMediaQuery('hls', src.file, req);
      return {
        ...src,
        file: `/api/hls/${encodeURIComponent(id)}?path=${encodeURIComponent(src.file)}&exp=${exp}&sig=${sig}`
      };
    });
  }
  if (Array.isArray(clone.tracks)) {
    clone.tracks = clone.tracks.map((tr) => {
      const abs = tr.file.startsWith('//') ? `https:${tr.file}` : tr.file;
      if (abs.startsWith('/api/')) return tr;
      const { exp, sig } = signMediaQuery('sub', abs, req);
      return { ...tr, file: `/api/sub?url=${encodeURIComponent(abs)}&exp=${exp}&sig=${sig}` };
    });
  }
  return clone;
}

// ─── Automatic Upstream Health Guard (Safe Maintenance Mode) ──────────────
const MAINTENANCE_HTML_PATH = path.join(__dirname, 'public', 'maintenance.html');
const upstreamGuard = {
  maintenance: false,
  consecutiveFails: 0,
  lastCheckAt: 0,
  lastOkAt: 0,
  timer: null,
  playerOrigin: PLAYER_URL,
  inFlight: false
};

function getGuardBackoffMs() {
  if (!upstreamGuard.maintenance) {
    // Quick 15s confirmation on first miss so maintenance engages promptly without spamming
    if (upstreamGuard.consecutiveFails === 1) return 15000;
    // Healthy: light check every 5 minutes (+ up to 30s jitter) to avoid rate limits
    return 5 * 60 * 1000 + Math.floor(Math.random() * 30000);
  }
  // Down: gentle backoff 60s -> 90s -> 120s -> 180s max
  const steps = [60000, 90000, 120000, 180000];
  const idx = Math.min(Math.max(0, upstreamGuard.consecutiveFails - 1), steps.length - 1);
  return steps[idx] + Math.floor(Math.random() * 10000);
}

async function probeUpstreamAlive() {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 8000);
  try {
    const fn = proxyFetch || fetch;
    const opts = {
      method: 'HEAD',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': UPSTREAM_UA }
    };
    if (proxyDispatcher) opts.dispatcher = proxyDispatcher;
    const r = await fn(upstreamGuard.playerOrigin + '/', opts);
    clearTimeout(tid);
    // Any non-5xx HTTP response (200/301/302/403/404) proves the origin responded
    return r.status > 0 && r.status < 500;
  } catch {
    clearTimeout(tid);
    return false;
  }
}

async function runHealthGuardCheck() {
  if (upstreamGuard.inFlight) return;
  upstreamGuard.inFlight = true;
  upstreamGuard.lastCheckAt = Date.now();
  try {
    const alive = await probeUpstreamAlive();
    if (alive) {
      if (upstreamGuard.maintenance) {
        console.log('[guard] Upstream recovered — exiting maintenance safe mode.');
      }
      upstreamGuard.maintenance = false;
      upstreamGuard.consecutiveFails = 0;
      upstreamGuard.lastOkAt = Date.now();
      await redisCache.setJson('kv:guard:state', { maintenance: false, updatedAt: Date.now() }, 300);
    } else {
      upstreamGuard.consecutiveFails += 1;
      if (!upstreamGuard.maintenance && upstreamGuard.consecutiveFails >= 2) {
        upstreamGuard.maintenance = true;
        console.warn('[guard] Upstream unreachable — entering maintenance safe mode.');
        await redisCache.setJson('kv:guard:state', { maintenance: true, updatedAt: Date.now() }, 300);
      }
    }
  } finally {
    upstreamGuard.inFlight = false;
    scheduleNextGuardCheck();
  }
}

function scheduleNextGuardCheck() {
  if (upstreamGuard.timer) clearTimeout(upstreamGuard.timer);
  upstreamGuard.timer = setTimeout(runHealthGuardCheck, getGuardBackoffMs());
  if (upstreamGuard.timer.unref) upstreamGuard.timer.unref();
}

function startHealthGuard() {
  // Initial check 3s after boot so the site switches to maintenance right away if origin is down
  upstreamGuard.timer = setTimeout(runHealthGuardCheck, 3000);
  if (upstreamGuard.timer.unref) upstreamGuard.timer.unref();
  // Sync shared maintenance flag from Redis across load-balanced workers every 10s
  const syncTimer = setInterval(async () => {
    const shared = await redisCache.getJson('kv:guard:state');
    if (shared && typeof shared.maintenance === 'boolean' && shared.maintenance !== upstreamGuard.maintenance) {
      upstreamGuard.maintenance = shared.maintenance;
    }
  }, 10000);
  if (syncTimer.unref) syncTimer.unref();
}

// Intercept all routes when in Maintenance Safe Mode (zero APIs or internals exposed)
app.use((req, res, next) => {
  if (!upstreamGuard.maintenance) return next();
  const p = (req.path || '/').toLowerCase();
  if (p === '/favicon.ico') return res.status(204).end();
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Retry-After', '60');
  if (p.startsWith('/api/')) {
    return res.status(503).json({ status: 'maintenance' });
  }
  return res.status(503).sendFile(MAINTENANCE_HTML_PATH, SEND_FILE_OPTS);
});

// ─── Page routes (issue signed HttpOnly session + CSRF cookie) ────────────
app.get('/', (req, res) => {
  issueSessionCookies(req, res);
  res.sendFile(path.join(STATIC_DIR, 'index.html'), SEND_FILE_OPTS);
});
app.get('/player', (req, res) => {
  issueSessionCookies(req, res);
  res.sendFile(path.join(STATIC_DIR, 'player.html'), SEND_FILE_OPTS);
});
app.get('/setup', (_req, res) => {
  res.sendFile(path.join(STATIC_DIR, 'setup.html'), SEND_FILE_OPTS);
});
app.get('/blocked', (_req, res) => {
  res.sendFile(path.join(STATIC_DIR, 'blocked.html'), SEND_FILE_OPTS);
});
app.get('/privacy', (_req, res) => {
  res.sendFile(path.join(STATIC_DIR, 'privacy.html'), SEND_FILE_OPTS);
});
app.get('/terms', (_req, res) => {
  res.sendFile(path.join(STATIC_DIR, 'terms.html'), SEND_FILE_OPTS);
});
app.get('/contact', (_req, res) => {
  res.sendFile(path.join(STATIC_DIR, 'contact.html'), SEND_FILE_OPTS);
});
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').sendFile(path.join(STATIC_DIR, 'robots.txt'), SEND_FILE_OPTS);
});
app.get('/sitemap.xml', (_req, res) => {
  res.type('application/xml').sendFile(path.join(STATIC_DIR, 'sitemap.xml'), SEND_FILE_OPTS);
});
app.get('/favicon.ico', (_req, res) => res.sendFile(path.join(STATIC_DIR, 'img', 'logo.svg'), SEND_FILE_OPTS));

// ─── Localhost-only CLI player tracker & remote control ───────────────────
const cliSessions = new Map();
const CLI_SID_RE = /^[a-zA-Z0-9_-]{12,64}$/;
setInterval(() => {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [sid, s] of cliSessions) {
    if (s.updatedAt < cutoff) cliSessions.delete(sid);
  }
}, 2 * 60 * 1000).unref();

app.use('/api/cli', express.text({ type: 'text/plain', limit: '8kb' }), (req, res, next) => {
  const realIp = req.ip || req.socket?.remoteAddress || '';
  const hasForwarded = Boolean(req.get('x-forwarded-for'));
  if (hasForwarded || (realIp !== '127.0.0.1' && realIp !== '::1' && realIp !== '::ffff:127.0.0.1')) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});

app.post('/api/cli/heartbeat', (req, res) => {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const sid = String(body?.sid || '').trim();
  if (!CLI_SID_RE.test(sid)) return res.status(400).json({ ok: false });
  if (!cliSessions.has(sid) && cliSessions.size >= 500) {
    return res.status(503).json({ ok: false });
  }
  const prev = cliSessions.get(sid) || { queue: [] };
  const cmd = prev.queue.length > 0 ? prev.queue.shift() : null;
  cliSessions.set(sid, {
    sid,
    id: String(body?.id || prev.id || ''),
    title: String(body?.title || prev.title || ''),
    currentTime: Number(body?.currentTime) || 0,
    duration: Number(body?.duration) || 0,
    paused: Boolean(body?.paused),
    ended: Boolean(body?.ended),
    speed: Number(body?.speed) || 1,
    volume: Number.isFinite(Number(body?.volume)) ? Number(body.volume) : 1,
    closed: false,
    updatedAt: Date.now(),
    queue: prev.queue
  });
  res.json({ ok: true, cmd });
});

app.post('/api/cli/close', (req, res) => {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const sid = String(body?.sid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (sid && cliSessions.has(sid)) {
    const s = cliSessions.get(sid);
    s.closed = true;
    s.updatedAt = Date.now();
  }
  res.json({ ok: true });
});

app.get('/api/cli/session/:sid', (req, res) => {
  const sid = String(req.params.sid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const s = cliSessions.get(sid);
  if (!s) return res.json({ connected: false, closed: false, state: null });
  const stale = Date.now() - s.updatedAt > 4500;
  res.json({
    connected: true,
    closed: Boolean(s.closed || stale),
    state: {
      id: s.id,
      title: s.title,
      currentTime: s.currentTime,
      duration: s.duration,
      paused: s.paused,
      ended: s.ended,
      speed: s.speed,
      volume: s.volume
    }
  });
});

app.post('/api/cli/session/:sid/cmd', (req, res) => {
  const sid = String(req.params.sid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const cmd = String(req.body?.cmd || '');
  if (!['toggle', 'seek_back', 'seek_fwd', 'close'].includes(cmd)) {
    return res.status(400).json({ ok: false });
  }
  let s = cliSessions.get(sid);
  if (!CLI_SID_RE.test(sid)) return res.status(400).json({ ok: false });
  if (!s) {
    if (cliSessions.size >= 500) return res.status(503).json({ ok: false });
    s = { sid, closed: false, updatedAt: Date.now(), queue: [] };
    cliSessions.set(sid, s);
  }
  if (s.queue.length < 20) s.queue.push(cmd);
  res.json({ ok: true });
});

app.use('/api/hls', (req, res, next) => apiGuard(req, res, () => rateLimit(600)(req, res, next)));
app.use('/api', (req, res, next) => {
  const url = req.originalUrl || '';
  if (url.startsWith('/api/hls') || url.startsWith('/api/cli')) return next();
  const isImageAsset = url.startsWith('/api/img') || url.startsWith('/api/poster/') || url.startsWith('/api/backdrop/');
  if (isImageAsset) return apiGuard(req, res, () => rateLimit(1200)(req, res, next));
  return apiGuard(req, res, () => rateLimit(240)(req, res, next));
});

// ─── Status (no upstream URLs or secrets exposed) ─────────────────────────
app.get('/api/status', (_req, res) => {
  res.json({
    ok: true,
    catalogRows: catalog.HOME_ROWS.length,
    catalogItems: catalog.HOME_ROWS.reduce((n, r) => n + r.items.length, 0),
    ready: !upstreamState.cloudflareChallenge,
    cfRefresh: cfRefresh.getState(),
  });
});

// ─── Live Dynamic Home Catalog (auto-refreshes every 30 min via Redis) ────
const LIVE_HOME_CACHE_KEY = 'kv:home:live';
let liveHomeRefreshing = false;

async function resolveMetaForLiveId(sid) {
  const local = catalog.getTitleDetails(sid);
  if (local?.title && !/^(NetMirror )?Title #\d+$/.test(local.title)) {
    return {
      title: local.title,
      year: local.year || '',
      type: local.type || 'm',
      ua: local.ua || '',
      runtime: local.runtime || '',
      hdsd: local.hdsd || 'HD',
      desc: local.desc || ''
    };
  }
  const known = knownTitles.get(sid);
  if (known?.title) {
    return {
      title: known.title,
      year: known.year || '',
      type: known.type || 'm',
      ua: '',
      runtime: '',
      hdsd: 'HD',
      desc: ''
    };
  }
  const cached = await redisCache.getJson(`kv:title:${sid}`);
  if (cached?.title) {
    knownTitles.set(sid, cached);
    return {
      title: cached.title,
      year: cached.year || '',
      type: cached.type || 'm',
      ua: cached.ua || '',
      runtime: cached.runtime || '',
      hdsd: cached.hdsd || 'HD',
      desc: cached.desc || ''
    };
  }
  return null;
}

async function fetchLiveHomeCatalog() {
  if (UPSTREAM_MODE === 'demo' || upstreamState.cloudflareChallenge) return null;
  try {
    const { text: html } = await fetchUpstream(`${UPSTREAM_URL}/home`, {
      headers: { Referer: `${UPSTREAM_URL}/` }
    });
    if (!html || !html.includes('lolomoRow')) return null;

    const blocks = html.split(/class="lolomoRow\b/);
    const rows = [];
    const unknownIds = new Set();

    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i];
      const tm = b.match(/class="row-header-title"[^>]*>([\s\S]*?)<\/div>/);
      const rawTitle = tm ? tm[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim() : '';
      if (!rawTitle || /^continue watching/i.test(rawTitle)) continue;

      const ids = [...new Set([...b.matchAll(/data-post="(\d+)"/g)].map((m) => m[1]))];
      if (!ids.length) continue;

      const items = [];
      for (const sid of ids) {
        const meta = await resolveMetaForLiveId(sid);
        if (!meta) unknownIds.add(sid);
        const art = tmdb.getCachedArtwork(sid);
        items.push({
          id: sid,
          title: meta?.title || '',
          year: meta?.year || '',
          type: meta?.type || 'm',
          ua: meta?.ua || '',
          runtime: meta?.runtime || '',
          hdsd: meta?.hdsd || 'HD',
          desc: meta?.desc || '',
          poster: proxyImgUrl(`https://imgcdn.kim/poster/341/${sid}.jpg`, sid),
          backdrop: proxyImgUrl(`https://imgcdn.kim/poster/h/${sid}.jpg`, sid),
          cleanBackdrop: art?.backdrop || '',
          logo: art?.logo || ''
        });
      }
      rows.push({
        title: rawTitle.replace(/Netflix/gi, 'Kynovue').replace(/\.$/, ''),
        items
      });
    }

    if (rows.length < 4) return null;

    // Gently backfill up to 25 brand-new live titles per refresh (cached 7 days in Redis)
    const missingList = [...unknownIds].slice(0, 25);
    const ts = Math.floor(Date.now() / 1000);
    for (let i = 0; i < missingList.length; i += 5) {
      const batch = missingList.slice(i, i + 5);
      await Promise.all(
        batch.map(async (sid) => {
          try {
            const { text } = await fetchUpstream(
              `${UPSTREAM_URL}/post.php?id=${encodeURIComponent(sid)}&t=${ts}`,
              { headers: { Referer: `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
            );
            const p = JSON.parse(text);
            if (p?.title && !/^(NetMirror )?Title #\d+$/.test(p.title)) {
              const meta = {
                title: p.title,
                year: p.year || '',
                type: p.type || 'm',
                ua: p.ua || '',
                runtime: p.runtime || '',
                hdsd: p.hdsd || 'HD',
                desc: p.desc || ''
              };
              knownTitles.set(sid, meta);
              await redisCache.setJson(`kv:title:${sid}`, meta, 7 * 24 * 60 * 60);
              for (const r of rows) {
                for (const it of r.items) {
                  if (it.id === sid) Object.assign(it, meta);
                }
              }
            }
          } catch { /* skip cleanly */ }
        })
      );
    }

    // Use live #1 Top 10 / New item with a real title as featured hero (fallback to catalog featured)
    let featured = catalog.getHomeCatalog().featured;
    const top10Row = rows.find((r) => /top 10/i.test(r.title));
    const heroCandidate = top10Row?.items?.find((it) => it.title) || rows[0]?.items?.find((it) => it.title);
    if (heroCandidate) {
      const featArt = await tmdb.resolveArtwork(heroCandidate.id, heroCandidate);
      featured = {
        ...heroCandidate,
        cleanBackdrop: featArt?.backdrop || heroCandidate.cleanBackdrop || '',
        logo: featArt?.logo || heroCandidate.logo || ''
      };
    }

    const livePayload = {
      source: 'live',
      updatedAt: Date.now(),
      featured,
      rows
    };
    await redisCache.setJson(LIVE_HOME_CACHE_KEY, livePayload, 30 * 60);
    homePayloadCache = { val: livePayload, exp: Date.now() + 10 * 60 * 1000 };
    console.log(`[home] Refreshed live catalog: ${rows.length} rows (${missingList.length} new titles resolved).`);
    return livePayload;
  } catch (err) {
    console.warn('[home] Live refresh skipped:', err.message);
    return null;
  }
}

function scheduleLiveHomeRefresh() {
  const run = async () => {
    if (liveHomeRefreshing || upstreamGuard.maintenance) return;
    liveHomeRefreshing = true;
    try { await fetchLiveHomeCatalog(); } finally { liveHomeRefreshing = false; }
  };
  setTimeout(run, 6000).unref?.();
  setInterval(run, 30 * 60 * 1000).unref?.();
}

// ─── Home catalog ─────────────────────────────────────────────────────────
app.get('/api/home', async (_req, res) => {
  // 1. Check in-memory cache first
  if (homePayloadCache && Date.now() <= homePayloadCache.exp) {
    return res.json({ ...homePayloadCache.val, upstreamBlocked: upstreamState.cloudflareChallenge });
  }
  // 2. Check shared Redis live catalog across both workers
  const liveCached = await redisCache.getJson(LIVE_HOME_CACHE_KEY);
  if (liveCached && Array.isArray(liveCached.rows) && liveCached.rows.length > 0) {
    homePayloadCache = { val: liveCached, exp: Date.now() + 5 * 60 * 1000 };
    return res.json({ ...liveCached, upstreamBlocked: upstreamState.cloudflareChallenge });
  }
  // 3. Try live fetch right away if Redis cold
  const freshLive = await fetchLiveHomeCatalog();
  if (freshLive) {
    return res.json({ ...freshLive, upstreamBlocked: upstreamState.cloudflareChallenge });
  }
  // 4. Safe fallback to local catalog
  const data = catalog.getHomeCatalog();
  data.rows = (data.rows || [])
    .filter((row) => !/^continue watching/i.test(row.title || ''))
    .map((row) => ({
      ...row,
      title: String(row.title || '').replace(/Netflix/gi, 'Kynovue').replace(/\.$/, ''),
      items: (row.items || []).map((item) => {
        const art = tmdb.getCachedArtwork(item.id);
        return {
          ...item,
          poster: proxyImgUrl(item.poster, item.id),
          backdrop: proxyImgUrl(item.backdrop, item.id),
          cleanBackdrop: art?.backdrop || '',
          logo: art?.logo || ''
        };
      })
    }));
  if (data.featured) {
    const featArt = await tmdb.resolveArtwork(data.featured.id, data.featured);
    data.featured = {
      ...data.featured,
      poster: proxyImgUrl(data.featured.poster, data.featured.id),
      backdrop: proxyImgUrl(data.featured.backdrop, data.featured.id),
      cleanBackdrop: featArt?.backdrop || '',
      logo: featArt?.logo || ''
    };
  }
  homePayloadCache = { val: data, exp: Date.now() + 2 * 60 * 1000 };
  res.json({ ...data, upstreamBlocked: upstreamState.cloudflareChallenge });
});

function normalizeSearchText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreSearchResult(title, qNorm, qTokens) {
  const raw = String(title || '');
  const tNorm = normalizeSearchText(raw);
  if (!tNorm || !qNorm) return 0;
  let score = 0;
  const wordBoundaryRe = new RegExp(`(?:^|\\s)${escapeRegExp(qNorm)}(?:\\s|$)`);
  if (tNorm === qNorm) {
    score = 1000;
  } else if (tNorm.startsWith(`${qNorm} `)) {
    score = 860;
  } else if (wordBoundaryRe.test(tNorm)) {
    score = 680;
  } else if (tNorm.startsWith(qNorm)) {
    // Penalize short prefix collisions like "it" -> "itihaas" below whole-word matches
    score = qNorm.length <= 2 ? 220 : 620;
  } else {
    const tTokens = tNorm.split(' ');
    const allWhole = qTokens.every((qt) => tTokens.includes(qt));
    if (allWhole) {
      score = 520;
    } else if (qNorm.length > 2 && qTokens.every((qt) => tTokens.some((tt) => tt.startsWith(qt)))) {
      score = 360;
    } else if (tNorm.includes(qNorm)) {
      // Mid-word substring (e.g. "it" in "titipo" or "little") — very low priority
      score = qNorm.length <= 3 ? 10 : 120;
    } else {
      return 0;
    }
  }

  // Global flagship boost: shorter base title beats spin-offs, making-of docs, specials & subtitles
  const brevityBonus = Math.max(0, 60 - tNorm.length);
  const isSpinoffOrExtra = /\b(making|in conversation|conversation|fireplace|behind the scenes|afterparty|unfiltered|explained|the challenge|challenge|recap|unleashed|making of|cast)\b/i.test(raw);
  const hasSubtitleColon = raw.includes(':');
  return score + brevityBonus - (isSpinoffOrExtra ? 120 : 0) - (hasSubtitleColon ? 35 : 0);
}

function rankAndFilterSearch(items, q) {
  const qNorm = normalizeSearchText(q);
  const qTokens = qNorm.split(' ').filter(Boolean);
  if (!qNorm) return [];

  const seenIds = new Set();
  const seenTitleYear = new Set();
  const scored = [];

  for (const item of items) {
    if (!item || !item.id) continue;
    const sid = String(item.id);
    if (seenIds.has(sid)) continue;
    seenIds.add(sid);

    const title = item.t || item.title || '';
    const yr = String(item.y || item.year || '').slice(0, 4);
    const tyKey = `${normalizeSearchText(title)}:${yr}`;
    if (normalizeSearchText(title) && seenTitleYear.has(tyKey)) continue;
    seenTitleYear.add(tyKey);

    const score = scoreSearchResult(title, qNorm, qTokens);
    const isUpstream = !sid.startsWith('tmdb-');
    scored.push({
      item,
      score,
      bonus: isUpstream ? 15 : 0
    });
  }

  const hasStrong = scored.some((x) => x.score >= 500);
  const filtered = scored.filter((x) => {
    if (hasStrong && qNorm.length <= 3) return x.score >= 220;
    if (hasStrong) return x.score >= 120;
    return x.score > 0;
  });

  filtered.sort((a, b) => (b.score + b.bonus) - (a.score + a.bonus));
  return filtered.map((x) => x.item);
}

// ─── Genre browser (Movies / Shows) ───────────────────────────────────────
const GENRE_KEYWORDS = {
  action: ['action'],
  comedy: ['comedy', 'comedies', 'sitcom', 'stand-up'],
  crime: ['crime'],
  drama: ['drama', 'dramas'],
  fantasy: ['fantasy'],
  horror: ['horror'],
  mystery: ['mystery', 'mysteries'],
  romance: ['romance', 'romantic'],
  'sci-fi': ['sci-fi', 'scifi', 'science fiction'],
  thriller: ['thriller', 'thrillers'],
  animation: ['animation', 'animated', 'anime'],
  documentary: ['documentary', 'docuseries']
};

app.get('/api/genre', async (req, res) => {
  const genreRaw = String(req.query.genre || '').trim();
  const type = req.query.type === 't' ? 't' : 'm';
  if (!genreRaw) return res.json({ genre: '', type, items: [] });

  const gKey = genreRaw.toLowerCase();
  const cacheKey = `kv:genre:v2:${type}:${gKey}`;
  const cached = await redisCache.getJson(cacheKey);
  if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
    return res.json(cached);
  }

  const terms = GENRE_KEYWORDS[gKey] || [gKey];
  const seenIds = new Set();
  const seenTitles = new Set();
  const items = [];

  const addItem = (raw) => {
    if (!raw || !raw.id) return;
    const sid = String(raw.id);
    if (seenIds.has(sid)) return;
    const itemType = raw.type || raw.tp || '';
    if (itemType && itemType !== type) return;
    const tName = String(raw.title || raw.t || '').trim();
    if (!tName) return;
    const tKey = tName.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (tKey && seenTitles.has(tKey)) return;
    seenIds.add(sid);
    if (tKey) seenTitles.add(tKey);
    items.push({
      id: sid,
      title: tName,
      year: raw.year || raw.y || '',
      rating: raw.rating || '',
      type: itemType || type,
      ua: raw.ua || '',
      runtime: raw.runtime || '',
      hdsd: raw.hdsd || 'HD',
      poster: raw.poster?.startsWith('/api/') ? raw.poster : proxyImgUrl(raw.poster || `https://imgcdn.kim/poster/341/${sid}.jpg`, sid)
    });
  };

  // 1. Live home catalog rows whose heading explicitly matches the genre
  const live = await redisCache.getJson(LIVE_HOME_CACHE_KEY);
  if (live && Array.isArray(live.rows)) {
    for (const row of live.rows) {
      const rTitle = String(row.title || '').toLowerCase();
      if (terms.some((t) => rTitle.includes(t))) {
        for (const it of (row.items || [])) addItem(it);
      }
    }
  }

  // 2. Local catalog titles whose actual GENRE metadata field matches (never title substrings)
  for (const row of (catalog.HOME_ROWS || [])) {
    const rTitle = String(row.title || '').toLowerCase();
    const rowMatch = terms.some((t) => rTitle.includes(t));
    for (const it of (row.items || [])) {
      const det = catalog.getTitleDetails(it.id);
      const genreField = String(det?.genre || '').toLowerCase();
      if (rowMatch || terms.some((t) => genreField.includes(t))) {
        addItem({ ...it, title: det?.title || it.title, year: det?.year || it.year, type: det?.type || it.type });
      }
    }
  }

  // 3. Always enrich with REAL popular TMDB Discover results for this genre ID
  try {
    const tmdbHits = await tmdb.discoverByGenre(genreRaw, type);
    for (const ti of (tmdbHits || [])) {
      knownTitles.set(ti.id, { title: ti.t, year: ti.y || '', type: ti.tp || type, tmdbId: ti.tmdbId });
      addItem(ti);
    }
  } catch { /* keep items */ }

  const payload = { genre: genreRaw, type, items: items.slice(0, 36) };
  if (payload.items.length > 0) {
    await redisCache.setJson(cacheKey, payload, 30 * 60);
  }
  res.json(payload);
});

// ─── Search ───────────────────────────────────────────────────────────────
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ head: 'Search', searchResult: [] });

  const qKey = `kv:search:${normalizeSearchText(q)}`;
  const cached = await redisCache.getJson(qKey);
  if (cached && Array.isArray(cached.searchResult) && cached.searchResult.length > 0) {
    return res.json(cached);
  }

  const pool = [];
  if (UPSTREAM_MODE !== 'demo' && !upstreamState.cloudflareChallenge) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const { text } = await fetchUpstream(
        `${UPSTREAM_URL}/search.php?s=${encodeURIComponent(q)}&t=${ts}`,
        { headers: { 'Referer': `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      const parsed = JSON.parse(text);
      if (parsed && Array.isArray(parsed.searchResult)) {
        for (const item of parsed.searchResult) {
          const sid = String(item.id);
          if (item.t) {
            knownTitles.set(sid, { title: item.t, year: item.y || item.year || '', type: item.tp || 'm' });
          }
          const rawPoster = item.poster || `https://imgcdn.kim/poster/341/${sid}.jpg`;
          pool.push({ ...item, poster: proxyImgUrl(rawPoster, sid) });
        }
      }
    } catch { /* fall through */ }
  }

  const realMatches = catalog.searchTitles(q);
  for (const item of realMatches) {
    pool.push({ ...item, poster: proxyImgUrl(item.poster, item.id) });
  }

  // Keep search results strictly from real upstream titles & posters (zero TMDB duplicates).
  const finalResults = rankAndFilterSearch(pool, q).slice(0, 32);
  const payload = { head: `Results for "${q}"`, searchResult: finalResults };
  if (finalResults.length > 0) {
    await redisCache.setJson(qKey, payload, 10 * 60);
  }
  res.json(payload);
});

// ─── Mini-modal info ───────────────────────────────────────────────────────
app.get('/api/info', async (req, res) => {
  const id = String(req.query.id || '');
  if (!id) return res.status(400).json({ error: 'Missing id' });

  const tmdbRef = tmdb.parseTmdbId(id);
  if (tmdbRef) {
    try {
      const d = await tmdb.getTmdbTitleDetails(tmdbRef.mediaType, tmdbRef.tmdbId);
      if (d) {
        return res.json({
          title: d.title,
          year: d.year,
          ua: d.ua,
          runtime: d.runtime,
          hdsd: d.hdsd,
          genre: d.genre,
          desc: d.desc
        });
      }
    } catch { /* fall through */ }
  }

  if (!upstreamState.cloudflareChallenge && !catalog.MINI_MODALS[id]) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const { text } = await fetchUpstream(
        `${UPSTREAM_URL}/mini-modal-info.php?id=${encodeURIComponent(id)}&t=${ts}`,
        { headers: { 'Referer': `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      return res.json(JSON.parse(text));
    } catch { /* fall through */ }
  }

  res.json(catalog.getMiniInfo(id));
});

// Normalize multi-season series so Season 1 is pre-selected and its episodes are loaded
async function normalizeSeriesSeasonOne(parsed, id) {
  if (!parsed || parsed.type !== 't' || !Array.isArray(parsed.season) || parsed.season.length === 0) {
    return parsed;
  }
  parsed.season = [...parsed.season].sort((a, b) => (Number(a.s) || 0) - (Number(b.s) || 0));
  const seasonOne = parsed.season.find((x) => String(x.s) === '1') || parsed.season[0];
  parsed.season = parsed.season.map((x) => ({
    ...x,
    sele: x.id === seasonOne.id ? ' selected' : ''
  }));

  // post.php defaults episodes[] to the newest season; fetch Season 1 episodes when multiple seasons exist
  if (parsed.season.length > 1 && seasonOne?.id && !upstreamState.cloudflareChallenge) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const { text } = await fetchUpstream(
        `${UPSTREAM_URL}/episodes.php?s=${encodeURIComponent(seasonOne.id)}&series=${encodeURIComponent(id)}&t=${ts}`,
        { headers: { 'Referer': `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      const epJson = JSON.parse(text);
      if (epJson && Array.isArray(epJson.episodes) && epJson.episodes.length > 0) {
        parsed.episodes = epJson.episodes;
      }
    } catch { /* keep existing episodes if season fetch fails */ }
  }
  return parsed;
}

async function enrichSuggestTitles(obj) {
  if (!obj || !Array.isArray(obj.suggest)) return obj;
  const missing = [];
  for (const rel of obj.suggest) {
    if (!rel || !rel.id || rel.title) continue;
    const rid = String(rel.id);
    const known = knownTitles.get(rid);
    if (known?.title) {
      rel.title = known.title;
      continue;
    }
    const local = catalog.getTitleDetails(rid);
    if (local?.title && !/^(NetMirror )?Title #\d+$/.test(local.title)) {
      rel.title = local.title;
      knownTitles.set(rid, { title: local.title, year: local.year || '', type: local.type || 'm' });
      continue;
    }
    const cached = await redisCache.getJson(`kv:title:${rid}`);
    if (cached?.title) {
      rel.title = cached.title;
      knownTitles.set(rid, cached);
      continue;
    }
    missing.push(rel);
  }

  // Fetch missing suggest titles in parallel (capped at 9, cached 7 days in Redis)
  if (missing.length > 0 && !upstreamState.cloudflareChallenge) {
    const ts = Math.floor(Date.now() / 1000);
    await Promise.all(
      missing.slice(0, 9).map(async (rel) => {
        const rid = String(rel.id);
        try {
          const { text } = await fetchUpstream(
            `${UPSTREAM_URL}/post.php?id=${encodeURIComponent(rid)}&t=${ts}`,
            { headers: { Referer: `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
          );
          const p = JSON.parse(text);
          if (p?.title && !/^(NetMirror )?Title #\d+$/.test(p.title)) {
            rel.title = p.title;
            const meta = { title: p.title, year: p.year || rel.y || '', type: p.type || 'm' };
            knownTitles.set(rid, meta);
            await redisCache.setJson(`kv:title:${rid}`, meta, 7 * 24 * 60 * 60);
          }
        } catch { /* leave empty cleanly */ }
      })
    );
  }
  return obj;
}

// ─── Title details ────────────────────────────────────────────────────────
app.get('/api/title', async (req, res) => {
  const id = String(req.query.id || '');
  if (!id) return res.status(400).json({ error: 'Missing id' });

  const tmdbRef = tmdb.parseTmdbId(id);
  if (tmdbRef) {
    try {
      const tmdbDetails = await tmdb.getTmdbTitleDetails(tmdbRef.mediaType, tmdbRef.tmdbId);
      if (tmdbDetails) {
        knownTitles.set(id, {
          title: tmdbDetails.title,
          year: tmdbDetails.year,
          type: tmdbDetails.type,
          tmdbId: tmdbRef.tmdbId,
          imdbId: tmdbDetails.imdbId || ''
        });
        return res.json(tmdbDetails);
      }
    } catch { /* fall through */ }
  }

  if (!upstreamState.cloudflareChallenge && !catalog.TITLE_DETAILS[id]) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const { text } = await fetchUpstream(
        `${UPSTREAM_URL}/post.php?id=${encodeURIComponent(id)}&t=${ts}`,
        { headers: { 'Referer': `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      const parsed = JSON.parse(text);
      if (parsed && parsed.status !== 'n' && !parsed.error) {
        if (parsed.title) {
          knownTitles.set(id, { title: parsed.title, year: parsed.year || '', type: parsed.type || 'm' });
        }
        await normalizeSeriesSeasonOne(parsed, id);
        await enrichSuggestTitles(parsed);
        parsed.poster = proxyImgUrl(parsed.poster || `https://imgcdn.kim/poster/341/${id}.jpg`, id);
        parsed.backdrop = proxyImgUrl(parsed.backdrop || `https://imgcdn.kim/poster/h/${id}.jpg`, id);
        const art = await tmdb.resolveArtwork(id, parsed);
        parsed.logo = art?.logo || '';
        parsed.cleanBackdrop = art?.backdrop || '';
        return res.json(parsed);
      }
    } catch { /* fall through */ }
  }

  let data = catalog.getTitleDetails(id);
  const known = knownTitles.get(id);
  if (!data) {
    data = {
      status: 'y',
      title: known?.title || '',
      year: known?.year || '',
      ua: 'U/A',
      hdsd: 'HD',
      type: known?.type || 'm',
      desc: '',
      genre: 'Kynovue',
      poster: proxyImgUrl(`https://imgcdn.kim/poster/341/${id}.jpg`, id),
      backdrop: proxyImgUrl(`https://imgcdn.kim/poster/h/${id}.jpg`, id),
      playable: catalog.PLAYABLE_IDS.has(id)
    };
  } else {
    if (known?.title && (!data.title || data.title.startsWith('Title #'))) {
      data.title = known.title;
    }
    await enrichSuggestTitles(data);
    data.poster = proxyImgUrl(data.poster || `https://imgcdn.kim/poster/341/${id}.jpg`, id);
    data.backdrop = proxyImgUrl(data.backdrop || `https://imgcdn.kim/poster/h/${id}.jpg`, id);
  }
  if (!upstreamState.cloudflareChallenge && !catalog.TITLE_DETAILS[id]) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const { text } = await fetchUpstream(
        `${UPSTREAM_URL}/mini-modal-info.php?id=${encodeURIComponent(id)}&t=${ts}`,
        { headers: { 'Referer': `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      const mini = JSON.parse(text);
      if (mini && !mini.error) {
        data.runtime = mini.runtime || data.runtime;
        data.hdsd = mini.hdsd || data.hdsd;
        data.ua = mini.ua || data.ua;
        data.match = mini.match || data.match;
        data.genre = mini.genre || data.genre;
      }
    } catch { /* ignore */ }
  }
  const art = await tmdb.resolveArtwork(id, data);
  data.logo = art?.logo || '';
  data.cleanBackdrop = art?.backdrop || '';
  res.json(data);
});

// ─── Episodes ────────────────────────────────────────────────────────────
// ─── TMDB artwork lookup (logo + cleanBackdrop) ──────────────────────────
app.get('/api/artwork', async (req, res) => {
  const id = String(req.query.id || '').trim();
  const title = String(req.query.title || '').trim();
  const year = String(req.query.year || '').trim();
  const type = String(req.query.type || 'm').trim();
  if (!id) return res.json({ logo: '', backdrop: '' });
  try {
    const art = await tmdb.resolveArtwork(id, { title, year, type });
    return res.json({ logo: art?.logo || '', backdrop: art?.backdrop || '' });
  } catch {
    return res.json({ logo: '', backdrop: '' });
  }
});

app.get('/api/episodes', async (req, res) => {
  const s = String(req.query.s || '');
  const series = String(req.query.series || '');

  const sm = s.match(/^tmdb-s-(\d+)-(\d+)$/i);
  if (sm) {
    try {
      const episodes = await tmdb.getTmdbSeasonEpisodes(Number(sm[1]), Number(sm[2]));
      return res.json({ episodes });
    } catch {
      return res.json({ episodes: [] });
    }
  }

  if (!upstreamState.cloudflareChallenge && !catalog.EPISODES[series]) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const { text } = await fetchUpstream(
        `${UPSTREAM_URL}/episodes.php?s=${encodeURIComponent(s)}&series=${encodeURIComponent(series)}&t=${ts}`,
        { headers: { 'Referer': `${UPSTREAM_URL}/home`, 'X-Requested-With': 'XMLHttpRequest' } }
      );
      return res.json(JSON.parse(text));
    } catch { /* fall through */ }
  }

  res.json(catalog.getEpisodes(series, s));
});

// ─── Language ─────────────────────────────────────────────────────────────
app.post('/api/language', async (req, res) => {
  const lang = String(req.body.lang || 'eng');
  if (!upstreamState.cloudflareChallenge) {
    try {
      const { text } = await fetchUpstream(`${UPSTREAM_URL}/language.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Referer': `${UPSTREAM_URL}/home`,
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: new URLSearchParams({ lang }).toString()
      });
      return res.json(JSON.parse(text));
    } catch { /* fall through */ }
  }
  res.json({ lang: 1, selected: lang });
});

// ─── Play token (POST /play.php → { h: "in=..." }) ────────────────────────
app.post('/api/play', async (req, res) => {
  const id = String(req.body.id || '');
  if (!id) return res.status(400).json({ error: 'Missing id' });

  if (!upstreamState.cloudflareChallenge) {
    try {
      const { text } = await fetchUpstream(`${UPSTREAM_URL}/play.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Referer': `${UPSTREAM_URL}/home`,
          'X-Requested-With': 'XMLHttpRequest',
          'Origin': UPSTREAM_URL
        },
        body: new URLSearchParams({ id }).toString()
      });
      const parsed = JSON.parse(text);
      if (parsed && isValidPlayToken(parsed.h)) {
        const dynamicBase = resolvePlayerOrigin(parsed.u);
        upstreamGuard.playerOrigin = dynamicBase;
        return res.json({ ...parsed, playerBase: dynamicBase, mode: 'cinema' });
      }
    } catch { /* fall through */ }
  }

  if (catalog.PLAYABLE_IDS.has(id)) {
    return res.json({ h: `in=cached::${id}`, mode: 'cinema' });
  }
  return res.json({ h: `in=fallback::${id}`, mode: 'fallback' });
});

// ─── Player attrs (net52.cc/play.php + TMDB/fallback resolver) ────────────
app.get('/api/player', async (req, res) => {
  const id = String(req.query.id || '');
  const token = String(req.query.in || '');
  const hintTitle = String(req.query.title || '').trim();
  const hintYear = String(req.query.year || '').trim();
  const hintType = String(req.query.type || '').trim();
  if (!id) return res.status(400).json({ error: 'Missing id' });

  const isFallbackToken = token.startsWith('in=fallback::');
  const activePlayerBase = resolvePlayerOrigin(req.query.u || '');
  if (token && !token.startsWith('in=cached::') && !isFallbackToken) {
    try {
      const cleanIn = token.startsWith('in=') ? token.slice(3) : token;
      const { text } = await fetchUpstream(
        `${activePlayerBase}/play.php?id=${encodeURIComponent(id)}&in=${encodeURIComponent(cleanIn)}`,
        { headers: { 'Referer': `${UPSTREAM_URL}/`, 'Origin': UPSTREAM_URL } }
      );
      if (!text.includes('err: 1003') && !text.includes('Page Not Found')) {
        const attrs = parseBodyAttrs(text);
        if (attrs.h || attrs.title) {
          const artId = attrs.series_id || id;
          const art = await tmdb.resolveArtwork(artId, {
            title: attrs.title,
            year: attrs.year,
            type: attrs.type || 'm'
          });
          return res.json({ id, source: 'upstream', mode: 'cinema', playerBase: activePlayerBase, logo: art?.logo || '', ...attrs });
        }
      }
    } catch { /* fall through */ }
  }

  const tmdbRef = tmdb.parseTmdbId(id);
  if (tmdbRef) {
    try {
      const d = await tmdb.getTmdbTitleDetails(tmdbRef.mediaType, tmdbRef.tmdbId);
      if (d) {
        if (tmdbRef.kind === 'e') {
          const eps = await tmdb.getTmdbSeasonEpisodes(tmdbRef.tmdbId, tmdbRef.season);
          const epObj = eps.find((x) => Number(x.ep) === tmdbRef.episode) || {};
          const nextObj = eps.find((x) => Number(x.ep) === tmdbRef.episode + 1);
          return res.json({
            id,
            source: 'fallback',
            mode: 'fallback',
            h: 'fallback',
            tmdbId: tmdbRef.tmdbId,
            imdbId: d.imdbId || '',
            title: d.title,
            logo: d.logo || '',
            poster: d.poster || '',
            type: 't',
            year: d.year || '',
            ua: d.ua || 'U/A',
            runtime: epObj.time || d.runtime || '',
            eptitle: epObj.t || `Episode ${tmdbRef.episode}`,
            epnum: String(tmdbRef.episode),
            senum: String(tmdbRef.season),
            epdesc: epObj.ep_desc || d.desc || '',
            series_id: `tmdb-t-${tmdbRef.tmdbId}`,
            nextep: nextObj ? nextObj.id : ''
          });
        }
        const firstEp = d.type === 't' && d.episodes?.[0] ? d.episodes[0] : null;
        return res.json({
          id,
          source: 'fallback',
          mode: 'fallback',
          h: 'fallback',
          tmdbId: tmdbRef.tmdbId,
          imdbId: d.imdbId || '',
          title: d.title,
          logo: d.logo || '',
          poster: d.poster || '',
          type: d.type,
          year: d.year || '',
          ua: d.ua || 'U/A',
          runtime: d.runtime || '',
          maindesc: d.desc || '',
          ...(firstEp ? {
            eptitle: firstEp.t,
            epnum: firstEp.ep,
            senum: firstEp.s || '1',
            epdesc: firstEp.ep_desc || '',
            series_id: d.id,
            nextep: d.episodes?.[1]?.id || ''
          } : {})
        });
      }
    } catch { /* fall through */ }
  }

  const epInfo = catalog.findEpisode(id);
  if (epInfo) {
    const epSeriesMeta = catalog.TITLE_DETAILS[epInfo.seriesId] || {};
    const art = await tmdb.resolveArtwork(epInfo.seriesId, {
      title: epInfo.seriesTitle,
      year: epSeriesMeta.year || '',
      type: 't'
    });
    const mode = epInfo.playable && !isFallbackToken ? 'cinema' : 'fallback';
    return res.json({
      id,
      source: epInfo.playable ? 'cinema-live' : 'fallback',
      mode,
      h: mode === 'fallback' ? 'fallback' : '',
      tmdbId: art?.tmdbId || null,
      title: epInfo.seriesTitle,
      logo: art?.logo || '',
      type: 't',
      year: epSeriesMeta.year || '2021',
      ua: epSeriesMeta.ua || 'U/A 18+',
      runtime: epInfo.ep.time || '',
      eptitle: epInfo.ep.t || '',
      epnum: epInfo.ep.ep || '',
      senum: epInfo.seasonNum || '1',
      epdesc: epInfo.ep.ep_desc || '',
      series_id: epInfo.seriesId,
      nextep: epInfo.nextep || ''
    });
  }

  const details = catalog.getTitleDetails(id);
  const known = knownTitles.get(id);
  if (details) {
    const titleStr = hintTitle || known?.title || details.title;
    const yearStr = hintYear || details.year || known?.year || '';
    const typeStr = hintType || details.type || 'm';
    const art = await tmdb.resolveArtwork(id, {
      title: titleStr,
      year: yearStr,
      type: typeStr
    });
    const mode = catalog.PLAYABLE_IDS.has(id) && !isFallbackToken ? 'cinema' : 'fallback';
    return res.json({
      id,
      source: catalog.PLAYABLE_IDS.has(id) ? 'cinema-live' : 'fallback',
      mode,
      h: mode === 'fallback' ? 'fallback' : '',
      tmdbId: art?.tmdbId || null,
      title: titleStr || `Title #${id}`,
      logo: art?.logo || '',
      type: typeStr,
      year: yearStr,
      ua: details.ua || '',
      runtime: details.runtime || '',
      desc: details.desc || '',
      season: catalog.getSeasons(id)
    });
  }

  const fallbackTitle = hintTitle || known?.title || `Title #${id}`;
  const fallbackArt = (hintTitle || known?.title)
    ? await tmdb.resolveArtwork(id, { title: fallbackTitle, year: hintYear || known?.year || '', type: hintType || known?.type || 'm' })
    : tmdb.getCachedArtwork(id);
  res.json({
    id,
    source: 'fallback',
    mode: 'fallback',
    h: 'fallback',
    tmdbId: fallbackArt?.tmdbId || known?.tmdbId || null,
    title: fallbackTitle,
    logo: fallbackArt?.logo || '',
    type: hintType || known?.type || 'm',
    year: hintYear || known?.year || '',
    ua: 'HD',
    runtime: ''
  });
});

const ALLOWED_HLS_HOST_RE = /^https:\/\/([^/]+\.)?(freecdn\d*\.top|nfmirrorcdn\.top|net\d+\.cc|nm-cdn\d*\.top)\//i;

function isSafeExternalHttps(target) {
  try {
    const u = new URL(target);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h === '::1' ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      /^169\.254\./.test(h) ||
      h.endsWith('.local') ||
      h.endsWith('.internal')
    ) return false;
    return true;
  } catch {
    return false;
  }
}

function upstreamHeadersForUrl(target) {
  if (/net\d+\.cc|freecdn\d*\.top|nfmirrorcdn\.top|nm-cdn\d*\.top|makhi\d*\.top|\/files\/\d+\//i.test(target)) {
    const ck = cfRefresh.getLiveCookie();
    if (/net11\.cc|imgcdn\.kim/i.test(target)) {
      return { Referer: `${UPSTREAM_URL}/`, ...(ck ? { Cookie: ck } : {}) };
    }
    return { Referer: 'https://net90.cc/', Origin: 'https://net90.cc', ...(ck ? { Cookie: ck } : {}) };
  }
  return { Referer: 'https://vidrock.net/', Origin: 'https://vidrock.net' };
}

function resolveAndProxyLine(rawLine, baseUrl, req, forcePlaylist = false) {
  const clean = rawLine.trim();
  if (!clean) return rawLine;
  let abs;
  try {
    abs = new URL(clean, baseUrl).toString();
  } catch {
    return rawLine;
  }
  if (!isSafeExternalHttps(abs)) return abs;
  const isPlaylist = forcePlaylist || /\.m3u8(\?|$)/i.test(abs);
  const kind = isPlaylist ? 'hls-proxy' : 'hls-seg';
  const { exp, sig } = signMediaQuery(kind, abs, req);
  return `/api/${kind}?url=${encodeURIComponent(abs)}&exp=${exp}&sig=${sig}`;
}

function rewriteM3u8Manifest(text, baseUrl, req) {
  const lines = text.split(/\r?\n/);
  let expectStreamInf = false;
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        expectStreamInf = /^#EXT-X-(STREAM-INF|I-FRAME-STREAM-INF)\b/i.test(trimmed);
        return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${resolveAndProxyLine(uri, baseUrl, req, true)}"`);
      }
      const forcePl = expectStreamInf;
      expectStreamInf = false;
      return resolveAndProxyLine(trimmed, baseUrl, req, forcePl);
    })
    .join('\n');
}

async function fetchWithOptionalWarp(url, opts = {}, useWarp = false) {
  if (useWarp && proxyDispatcher && proxyFetch) {
    return proxyFetch(url, { ...opts, dispatcher: proxyDispatcher });
  }
  return fetch(url, opts);
}

async function isCinemaStreamPlayable(id, entry, activePlayerBase) {
  const firstSrc = Array.isArray(entry?.sources) ? entry.sources[0]?.file : '';
  if (!firstSrc || !firstSrc.startsWith('/hls/')) return true;
  try {
    const masterUrl = `${activePlayerBase}${firstSrc}`;
    const { text: master } = await fetchUpstream(masterUrl, {
      headers: { Referer: `${activePlayerBase}/play.php?id=${encodeURIComponent(id)}` }
    });
    const vidLine = master
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#'));
    if (!vidLine) return false;
    const vidUrl = new URL(vidLine, masterUrl).toString();
    const probeOpts = {
      method: 'GET',
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': UPSTREAM_UA, Referer: `${activePlayerBase}/`, Origin: activePlayerBase }
    };
    let probe = await fetchWithOptionalWarp(vidUrl, probeOpts, false);
    if ((probe.status === 404 || probe.status === 403 || probe.status === 410) && proxyDispatcher) {
      probe = await fetchWithOptionalWarp(vidUrl, probeOpts, true);
    }
    if (probe.status === 404 || probe.status === 410 || probe.status === 403) {
      return false;
    }
    return probe.ok;
  } catch {
    return true;
  }
}

// ─── Playlist (primary net52.cc + universal fallback engine) ───────────────
app.get('/api/playlist', async (req, res) => {
  const id = String(req.query.id || '');
  const t = String(req.query.t || '');
  const tm = String(req.query.tm || '');
  const h = String(req.query.h || '');
  const mode = String(req.query.mode || '');
  const hintYear = String(req.query.year || '');
  const hintType = String(req.query.type || '');
  const hintSeason = Number(req.query.s) || 1;
  const hintEp = Number(req.query.e) || 1;
  if (!id) return res.status(400).json({ error: 'Missing id' });

  let cinemaVariantDead = false;
  if (h && h !== 'fallback' && mode !== 'fallback') {
    const activePlayerBase = resolvePlayerOrigin(req.query.playerBase || '');
    try {
      const { text } = await fetchUpstream(
        `${activePlayerBase}/playlist.php?id=${encodeURIComponent(id)}&t=${encodeURIComponent(t)}&tm=${encodeURIComponent(tm)}&h=${encodeURIComponent(h)}`,
        { headers: { 'Referer': `${activePlayerBase}/play.php?id=${encodeURIComponent(id)}` } }
      );
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed[0]) {
        const playable = await isCinemaStreamPlayable(id, parsed[0], activePlayerBase);
        if (playable) {
          return res.json([rewritePlaylistEntry(id, parsed[0], req)]);
        }
        cinemaVariantDead = true;
        console.log(`[playlist] Cinema CDN returned dead variant for ${id} (${t}) — switching to fallback.`);
      }
    } catch { /* fall through */ }
  }

  if (mode !== 'fallback' && !cinemaVariantDead) {
    const cached = catalog.getPlaylist(id);
    if (cached && cached[0] && Array.isArray(cached[0].sources) && cached[0].sources.length > 0) {
      const playable = await isCinemaStreamPlayable(id, cached[0], PLAYER_URL);
      if (playable) {
        return res.json([rewritePlaylistEntry(id, cached[0], req)]);
      }
    }
  }

  // Universal fallback engine (TMDB ID -> VidRock HLS + multi-subtitles)
  try {
    let tmdbId = Number(req.query.tmdbId) || 0;
    let imdbId = String(req.query.imdbId || '');
    let mediaType = hintType === 't' || hintType === 'tv' ? 'tv' : 'movie';
    let season = hintSeason;
    let episode = hintEp;

    const parsedTmdb = tmdb.parseTmdbId(id);
    if (parsedTmdb) {
      tmdbId = parsedTmdb.tmdbId;
      mediaType = parsedTmdb.mediaType;
      if (parsedTmdb.kind === 'e') {
        season = parsedTmdb.season;
        episode = parsedTmdb.episode;
      }
    } else {
      const epInfo = catalog.findEpisode(id);
      if (epInfo) {
        mediaType = 'tv';
        season = Number(epInfo.seasonNum) || 1;
        episode = Number(epInfo.ep?.ep) || 1;
        const epSeriesMeta = catalog.TITLE_DETAILS[epInfo.seriesId] || {};
        const art = await tmdb.resolveArtwork(epInfo.seriesId, {
          title: epInfo.seriesTitle,
          year: epSeriesMeta.year || '',
          type: 't'
        });
        tmdbId = art?.tmdbId || tmdbId;
      } else {
        const known = knownTitles.get(id);
        const details = catalog.getTitleDetails(id);
        const titleStr = t || known?.title || details?.title || '';
        const yearStr = hintYear || known?.year || details?.year || '';
        const tStr = hintType || known?.type || details?.type || 'm';
        mediaType = tStr === 't' || tStr === 'tv' ? 'tv' : 'movie';
        if (!tmdbId && titleStr) {
          const art = await tmdb.resolveArtwork(id, { title: titleStr, year: yearStr, type: tStr });
          tmdbId = art?.tmdbId || 0;
          if (art?.mediaType) mediaType = art.mediaType;
        }
      }
    }

    if (tmdbId) {
      const fb = await fallbackStreams.resolveFallbackStreams({ tmdbId, imdbId, type: mediaType, season, episode });
      if (fb && Array.isArray(fb.sources) && fb.sources.length > 0) {
        const signedSources = fb.sources.map((src) => {
          const { exp, sig } = signMediaQuery('hls-proxy', src.file, req);
          return {
            ...src,
            file: `/api/hls-proxy?url=${encodeURIComponent(src.file)}&exp=${exp}&sig=${sig}`
          };
        });
        const signedTracks = (fb.tracks || []).map((tr) => {
          const { exp, sig } = signMediaQuery('sub', tr.file, req);
          return { ...tr, file: `/api/sub?url=${encodeURIComponent(tr.file)}&exp=${exp}&sig=${sig}` };
        });
        return res.json([{ mode: 'fallback', sources: signedSources, tracks: signedTracks }]);
      }
    }
  } catch { /* fall through */ }

  res.status(404).json({
    error: 'No playable stream is currently available for this title.'
  });
});

// ─── HLS proxy (IP + Session bound signed URLs) ────────────────────────────
app.get('/api/hls/:id', async (req, res) => {
  const id = String(req.params.id || '');
  const targetPath = req.query.path ? String(req.query.path) : `/hls/${id}.m3u8`;
  if (!verifyMediaQuery('hls', targetPath, req)) {
    return res.status(403).send('#EXTM3U\n# Unauthorized or expired stream token\n');
  }
  try {
    const m3u8Url = targetPath.startsWith('http') ? targetPath : `${PLAYER_URL}${targetPath}`;
    const { text } = await fetchUpstream(m3u8Url, {
      headers: { 'Referer': `${PLAYER_URL}/play.php?id=${encodeURIComponent(id)}` }
    });
    return res.type('application/vnd.apple.mpegurl').send(rewriteM3u8Manifest(text, m3u8Url, req));
  } catch { /* fall through */ }
  res.status(503).send('#EXTM3U\n#EXT-X-VERSION:3\n# HLS unavailable\n');
});

app.get('/api/hls-proxy', async (req, res) => {
  const target = String(req.query.url || '');
  if (!isSafeExternalHttps(target) || !verifyMediaQuery('hls-proxy', target, req)) {
    return res.status(403).send('#EXTM3U\n');
  }
  try {
    const primaryHeaders = { 'User-Agent': UPSTREAM_UA, ...upstreamHeadersForUrl(target) };
    let r = await fetchWithOptionalWarp(target, { signal: AbortSignal.timeout(12000), headers: primaryHeaders }, false);
    if ((r.status === 403 || r.status === 404) && !/net90\.cc/i.test(primaryHeaders.Referer || '')) {
      r = await fetchWithOptionalWarp(
        target,
        {
          signal: AbortSignal.timeout(12000),
          headers: { 'User-Agent': UPSTREAM_UA, Referer: 'https://net90.cc/', Origin: 'https://net90.cc' }
        },
        false
      );
    }
    // Many makhi*.top playlists bind ?in= to the WARP egress IP that requested /playlist.php
    if ((r.status === 403 || r.status === 404) && proxyDispatcher) {
      r = await fetchWithOptionalWarp(
        target,
        {
          signal: AbortSignal.timeout(12000),
          headers: { 'User-Agent': UPSTREAM_UA, Referer: 'https://net90.cc/', Origin: 'https://net90.cc' }
        },
        true
      );
    }
    if (!r.ok) return res.status(r.status).send('#EXTM3U\n');
    const text = await r.text();
    res.type('application/vnd.apple.mpegurl').send(rewriteM3u8Manifest(text, target, req));
  } catch {
    res.status(502).send('#EXTM3U\n');
  }
});

app.get('/api/hls-seg', async (req, res) => {
  const target = String(req.query.url || '');
  if (!isSafeExternalHttps(target) || !verifyMediaQuery('hls-seg', target, req)) {
    return res.status(403).end();
  }
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 20000);
  try {
    const primaryHeaders = { 'User-Agent': UPSTREAM_UA, ...upstreamHeadersForUrl(target) };
    let r = await fetch(target, { signal: ctrl.signal, headers: primaryHeaders });
    if ((r.status === 403 || r.status === 404) && !/net90\.cc/i.test(primaryHeaders.Referer || '')) {
      r = await fetch(target, {
        signal: ctrl.signal,
        headers: { 'User-Agent': UPSTREAM_UA, Referer: 'https://net90.cc/', Origin: 'https://net90.cc' }
      });
    }
    clearTimeout(tid);
    if (!r.ok || !r.body) return res.status(r.status || 502).end();
    const rawBuf = Buffer.from(await r.arrayBuffer());
    let outBuf = rawBuf;
    let contentType = r.headers.get('content-type') || 'application/octet-stream';

    // Unwrap fake image headers (PNG, WebP/RIFF, GIF, JPEG) wrapped around MPEG-TS packets
    if (
      rawBuf.length > 512 &&
      rawBuf[0] !== 0x47
    ) {
      let tsIdx = -1;
      const limit = Math.min(rawBuf.length - 376, 8192);
      for (let i = 1; i < limit; i++) {
        if (rawBuf[i] === 0x47 && rawBuf[i + 188] === 0x47 && rawBuf[i + 376] === 0x47) {
          tsIdx = i;
          break;
        }
      }
      if (tsIdx > 0) {
        const tsLen = Math.floor((rawBuf.length - tsIdx) / 188) * 188;
        outBuf = rawBuf.subarray(tsIdx, tsIdx + tsLen);
        contentType = 'video/mp2t';
      }
    } else if (
      rawBuf.length > 376 &&
      rawBuf[0] === 0x47 && rawBuf[188] === 0x47
    ) {
      // Fix disguised Content-Type (e.g. image/jpeg on raw MPEG-TS)
      contentType = 'video/mp2t';
    }

    res.set('Content-Type', contentType);
    res.set('Cache-Control', 'private, max-age=3600');
    res.send(outBuf);
  } catch {
    clearTimeout(tid);
    if (!res.headersSent) res.status(502).end();
    else res.end();
  }
});

// ─── Subtitle proxy ───────────────────────────────────────────────────────
app.get('/api/sub', async (req, res) => {
  const target = String(req.query.url || '');
  if (!target) return res.status(400).type('text/vtt').send('WEBVTT\n');
  if (!isSafeExternalHttps(target) || !verifyMediaQuery('sub', target, req)) {
    return res.status(403).type('text/vtt').send('WEBVTT\n');
  }
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(target, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UPSTREAM_UA, ...upstreamHeadersForUrl(target) }
    });
    clearTimeout(tid);
    if (!r.ok) return res.type('text/vtt; charset=utf-8').send('WEBVTT\n');
    const text = await r.text();
    res.type('text/vtt; charset=utf-8').send(srtToVtt(text));
  } catch {
    res.type('text/vtt; charset=utf-8').send('WEBVTT\n');
  }
});

// ─── Image proxy & SVG fallbacks (with local disk + in-memory LRU cache) ───
const LOCAL_POSTERS_DIR = path.join(__dirname, 'data', 'posters');

app.get('/api/img', async (req, res) => {
  const target = String(req.query.url || '');
  const fallbackId = String(req.query.id || '').replace(/[^0-9]/g, '');
  if (!/^https:\/\/(imgcdn\.kim|image\.tmdb\.org)\//i.test(target)) {
    return res.redirect(`/api/poster/${fallbackId || '81040344'}.svg`);
  }
  // Serve exact pre-fetched imgcdn.kim poster from local disk for /poster/341/
  if (fallbackId && target.includes('/poster/341/')) {
    const localFile = path.join(LOCAL_POSTERS_DIR, `${fallbackId}.jpg`);
    if (fs.existsSync(localFile)) {
      res.set('Content-Type', 'image/jpeg');
      res.set('Cache-Control', 'public, max-age=86400');
      return res.sendFile(localFile, SEND_FILE_OPTS);
    }
  }
  const cached = getTtlCache(imgCache, target);
  if (cached) {
    res.set('Content-Type', cached.type);
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(cached.buf);
  }
  const tryUrls = [
    target,
    target.replace(/^https:\/\/imgcdn\.kim\//i, 'https://img.nfmirrorcdn.top/')
  ];
  if (fallbackId && target.includes('/poster/h/')) {
    tryUrls.push(`https://img.nfmirrorcdn.top/poster/341/${fallbackId}.jpg`);
    tryUrls.push(`https://imgcdn.kim/poster/341/${fallbackId}.jpg`);
  }
  for (const url of tryUrls) {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'Referer': 'https://net11.cc/', 'User-Agent': UPSTREAM_UA }
      });
      clearTimeout(tid);
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      const contentType = r.headers.get('content-type') || 'image/jpeg';
      setTtlCache(imgCache, target, { buf, type: contentType }, 30 * 60 * 1000, 350);
      res.set('Content-Type', contentType);
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(buf);
    } catch { /* try next */ }
  }
  // Fallback to cached TMDB backdrop (w780) if imgcdn.kim blocks datacenter IP
  const tmdbArt = fallbackId ? tmdb.getCachedArtwork(fallbackId) : null;
  if (tmdbArt?.backdrop) {
    const tmdbUrl = tmdbArt.backdrop.replace('/w1280/', '/w780/');
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch(tmdbUrl, { signal: ctrl.signal });
      clearTimeout(tid);
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        const contentType = r.headers.get('content-type') || 'image/jpeg';
        setTtlCache(imgCache, target, { buf, type: contentType }, 60 * 60 * 1000, 350);
        res.set('Content-Type', contentType);
        res.set('Cache-Control', 'public, max-age=86400');
        return res.send(buf);
      }
    } catch { /* fall through */ }
  }
  res.redirect(`/api/poster/${fallbackId || '81040344'}.svg`);
});

app.get('/api/img/poster/:id', async (req, res) => {
  const id = req.params.id.replace(/[^0-9]/g, '');
  const pathKind = req.query.size === 'h' || req.query.size === '1920' ? 'h' : '341';
  const url = `https://imgcdn.kim/poster/${pathKind}/${id}.jpg`;
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'Referer': 'https://net11.cc/', 'User-Agent': UPSTREAM_UA }
    });
    clearTimeout(tid);
    if (!r.ok) throw new Error(`${r.status}`);
    const buf = await r.arrayBuffer();
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(buf));
  } catch {
    res.redirect(`/api/poster/${id}.svg`);
  }
});

function escapeXml(str) {
  return String(str || '').replace(/[<>&'"]/g, (c) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    "'": '&apos;',
    '"': '&quot;'
  }[c]));
}

app.get('/api/poster/:id.svg', (req, res) => {
  const id = String(req.params.id || '');
  const foundReal = catalog.findTitle(id);
  const known = knownTitles.get(id);
  const item = foundReal
    ? {
        title: known?.title || foundReal.item.title,
        year: foundReal.item.year || known?.year || '',
        hdsd: foundReal.item.hdsd || 'HD',
        ua: foundReal.item.ua || 'U/A',
        genre: foundReal.rowTitle
      }
    : {
        title: known?.title || `Title #${id}`,
        year: known?.year || '',
        hdsd: 'HD',
        ua: 'U/A',
        genre: 'Kynovue'
      };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 225">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e50914" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="#181818" stop-opacity="1"/>
    </linearGradient>
    <radialGradient id="glow" cx="75%" cy="25%" r="60%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="400" height="225" fill="url(#g)"/>
  <rect width="400" height="225" fill="url(#glow)"/>
  <rect x="20" y="18" width="94" height="22" rx="4" fill="rgba(0,0,0,0.55)"/>
  <text x="67" y="33" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="800" fill="#ffffff" text-anchor="middle" letter-spacing="1">KYNOVUE</text>
  <text x="24" y="155" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="800" fill="#ffffff">${escapeXml(item.title)}</text>
  <text x="24" y="182" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="rgba(255,255,255,0.82)">${escapeXml([item.year, item.hdsd, item.ua].filter(Boolean).join('  •  '))}</text>
  <text x="24" y="203" font-family="system-ui, -apple-system, sans-serif" font-size="11" fill="rgba(255,255,255,0.65)">${escapeXml(item.genre)}</text>
</svg>`;
  res.type('image/svg+xml').send(svg);
});

app.get('/api/backdrop/:id.svg', (_req, res) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#181818"/>
      <stop offset="60%" stop-color="#e50914" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#141414"/>
    </linearGradient>
    <radialGradient id="spot" cx="72%" cy="35%" r="55%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1280" height="720" fill="#141414"/>
  <rect width="1280" height="720" fill="url(#bg)"/>
  <rect width="1280" height="720" fill="url(#spot)"/>
</svg>`;
  res.type('image/svg+xml').send(svg);
});

// ─── User Auth, Profiles & Synced Watch/MyList/Search History ─────────────
const AUTH_COOKIE = 'kv_auth';
const AUTH_TTL_SEC = 30 * 24 * 3600;

function signAuthCookie(email) {
  const exp = Math.floor(Date.now() / 1000) + AUTH_TTL_SEC;
  const payload = Buffer.from(`${email}|${exp}`).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 32);
  return `${payload}.${sig}`;
}

function verifyAuthCookie(raw) {
  if (!raw || typeof raw !== 'string' || !raw.includes('.')) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 32);
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const decoded = Buffer.from(payload, 'base64url').toString('utf8');
  const [email, expStr] = decoded.split('|');
  if (!email || Math.floor(Date.now() / 1000) > Number(expStr || 0)) return null;
  return email;
}

function setAuthCookie(req, res, email) {
  const secure = Boolean(req.secure || req.get('x-forwarded-proto') === 'https');
  const token = signAuthCookie(email);
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${AUTH_TTL_SEC}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
  );
}

function clearAuthCookie(req, res) {
  const secure = Boolean(req.secure || req.get('x-forwarded-proto') === 'https');
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
  );
}

async function getAuthedUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const email = verifyAuthCookie(cookies[AUTH_COOKIE]);
  if (!email) return null;
  return userStore.getUser(email);
}

app.get('/api/auth/me', async (req, res) => {
  const u = await getAuthedUser(req);
  if (!u) return res.json({ user: null });
  res.json({ user: userStore.publicUser(u) });
});

app.post('/api/auth/register', async (req, res) => {
  const result = await userStore.register({
    email: req.body?.email,
    password: req.body?.password,
    name: req.body?.name
  });
  if (result.error) return res.status(400).json({ error: result.error });
  setAuthCookie(req, res, result.user.email);
  res.json({ user: result.user });
});

app.post('/api/auth/login', async (req, res) => {
  const result = await userStore.login({
    email: req.body?.email,
    password: req.body?.password
  });
  if (result.error) return res.status(401).json({ error: result.error });
  setAuthCookie(req, res, result.user.email);
  res.json({ user: result.user });
});

app.post('/api/auth/logout', (req, res) => {
  clearAuthCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/user/profile', async (req, res) => {
  const u = await getAuthedUser(req);
  if (!u) return res.status(401).json({ error: 'Sign in required' });
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    u.name = req.body.name.trim().slice(0, 40);
  }
  if (typeof req.body?.avatar === 'string' && userStore.AVATAR_OPTIONS.includes(req.body.avatar)) {
    u.avatar = req.body.avatar;
  }
  if (typeof req.body?.avatarColor === 'string' && userStore.AVATAR_COLORS.includes(req.body.avatarColor)) {
    u.avatarColor = req.body.avatarColor;
  }
  if (typeof req.body?.audioPref === 'string' && ['', 'hin', 'eng'].includes(req.body.audioPref)) {
    u.audioPref = req.body.audioPref;
  }
  await userStore.saveUser(u);
  res.json({ user: userStore.publicUser(u) });
});

app.post('/api/user/mylist', async (req, res) => {
  const u = await getAuthedUser(req);
  if (!u) return res.status(401).json({ error: 'Sign in required' });
  const item = req.body?.item;
  if (!item || !item.id) return res.status(400).json({ error: 'Missing item' });
  const id = String(item.id);
  u.myList = Array.isArray(u.myList) ? u.myList : [];
  const exists = u.myList.some((x) => String(x.id) === id);
  if (exists && req.body?.action !== 'add') {
    u.myList = u.myList.filter((x) => String(x.id) !== id);
  } else if (!exists) {
    u.myList.unshift({
      id,
      title: String(item.title || '').slice(0, 120),
      poster: String(item.poster || ''),
      backdrop: String(item.backdrop || ''),
      year: String(item.year || ''),
      type: String(item.type || 'm'),
      addedAt: Date.now()
    });
    u.myList = u.myList.slice(0, 100);
  }
  await userStore.saveUser(u);
  res.json({ myList: u.myList });
});

app.post('/api/user/history', async (req, res) => {
  const u = await getAuthedUser(req);
  if (!u) return res.status(401).json({ error: 'Sign in required' });
  if (req.body?.action === 'clear') {
    u.watchHistory = [];
    await userStore.saveUser(u);
    return res.json({ watchHistory: [] });
  }
  if (req.body?.action === 'remove' && req.body?.id) {
    const rid = String(req.body.id);
    u.watchHistory = (Array.isArray(u.watchHistory) ? u.watchHistory : []).filter((x) => String(x.id) !== rid);
    await userStore.saveUser(u);
    return res.json({ watchHistory: u.watchHistory });
  }
  const entry = req.body?.entry;
  if (!entry || !entry.id) return res.status(400).json({ error: 'Missing entry' });
  const id = String(entry.id);
  u.watchHistory = (Array.isArray(u.watchHistory) ? u.watchHistory : []).filter((x) => String(x.id) !== id);
  u.watchHistory.unshift({
    id,
    playId: String(entry.playId || id),
    title: String(entry.title || '').slice(0, 120),
    subtitle: String(entry.subtitle || '').slice(0, 120),
    poster: String(entry.poster || ''),
    backdrop: String(entry.backdrop || ''),
    type: String(entry.type || 'm'),
    position: Math.max(0, Number(entry.position) || 0),
    duration: Math.max(0, Number(entry.duration) || 0),
    updatedAt: Date.now()
  });
  u.watchHistory = u.watchHistory.slice(0, 40);
  await userStore.saveUser(u);
  res.json({ watchHistory: u.watchHistory });
});

app.post('/api/user/search-history', async (req, res) => {
  const u = await getAuthedUser(req);
  if (!u) return res.status(401).json({ error: 'Sign in required' });
  if (req.body?.action === 'clear') {
    u.searchHistory = [];
    await userStore.saveUser(u);
    return res.json({ searchHistory: [] });
  }
  const q = String(req.body?.query || '').trim().slice(0, 60);
  if (!q) return res.json({ searchHistory: u.searchHistory || [] });
  u.searchHistory = (Array.isArray(u.searchHistory) ? u.searchHistory : []).filter(
    (x) => x.toLowerCase() !== q.toLowerCase()
  );
  u.searchHistory.unshift(q);
  u.searchHistory = u.searchHistory.slice(0, 20);
  await userStore.saveUser(u);
  res.json({ searchHistory: u.searchHistory });
});

// ─── Recent play heartbeat ────────────────────────────────────────────────
app.post('/api/recentplay', async (req, res) => {
  const id = String(req.body.id || '');
  if (id && !upstreamState.cloudflareChallenge) {
    try {
      await fetchUpstream(`${UPSTREAM_URL}/recentplay.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': `${UPSTREAM_URL}/home` },
        body: new URLSearchParams({ id }).toString()
      });
    } catch { /* silent */ }
  }
  res.json({ ok: true });
});

// ─── Admin: Force CF cookie refresh (secret key required) ────────────────
const CF_ADMIN_KEY = process.env.CF_ADMIN_KEY || '';
app.post('/api/admin/cf-refresh', express.json(), async (req, res) => {
  if (!CF_ADMIN_KEY || req.body?.key !== CF_ADMIN_KEY) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const ok = await cfRefresh.forceRefresh();
  res.json({ ok, state: cfRefresh.getState() });
});

app.listen(PORT, () => {
  console.log(`\n🎬 NetMirror recreation running at http://localhost:${PORT}`);
  console.log(`   Mode: ${UPSTREAM_MODE} | Upstream: ${UPSTREAM_URL} | Player: ${PLAYER_URL}`);
  console.log(`   Catalog: ${catalog.HOME_ROWS.length} rows, ${catalog.HOME_ROWS.reduce((n, r) => n + r.items.length, 0)} titles`);
  console.log(`   Live playable IDs: ${[...catalog.PLAYABLE_IDS].join(', ')}`);
  console.log(`   Cookie set: ${Boolean(cfRefresh.getLiveCookie() || UPSTREAM_COOKIE)}\n`);

  // Start Chromium CF clearance refresh loop (non-blocking)
  cfRefresh.startRefreshLoop();
  // Start rate-limit-safe upstream health guard (auto maintenance safe mode)
  startHealthGuard();
  // Start live dynamic home catalog refresh on primary worker (shared via Redis)
  if (!process.env.REDIS_URL || PORT === 3000) {
    scheduleLiveHomeRefresh();
  }
});
