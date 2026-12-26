/**
 * cfRefresh.js — Chromium-based Cloudflare clearance refresher
 *
 * Launches real headless Chromium, navigates to net11.cc (and net52.cc),
 * waits for the CF challenge to auto-pass, extracts cf_clearance + __cf_bm,
 * and exports them so server.js can use them in every upstream fetch.
 *
 * Requirements on the server:
 *   apt install -y chromium-browser   (Ubuntu 22.04 ARM64)
 *   npm install puppeteer-core
 */

'use strict';

const path = require('path');

// ── Config ──────────────────────────────────────────────────────────────────
const CF_TARGETS = [
  'https://net11.cc',
  'https://net52.cc',
];

// All known ARM64 / x86 Chromium paths tried in order
const CHROMIUM_PATHS = [
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/snap/bin/chromium',
  process.env.CHROMIUM_PATH,         // allow override via env
].filter(Boolean);

const REFRESH_INTERVAL_MS = 90 * 60 * 1000; // 90 minutes (CF clearance lasts ~2h)
const CHALLENGE_TIMEOUT_MS = 30 * 1000;      // max 30s to pass the challenge
const NAV_TIMEOUT_MS = 20 * 1000;

// ── State ────────────────────────────────────────────────────────────────────
/** @type {{ cookie: string, updatedAt: number, ok: boolean }} */
let _state = { cookie: process.env.UPSTREAM_COOKIE || '', updatedAt: 0, ok: false };
let _refreshPromise = null;
let _intervalHandle = null;
let _puppeteer = null;

// ── Helpers ──────────────────────────────────────────────────────────────────
function findChromium() {
  const fs = require('fs');
  for (const p of CHROMIUM_PATHS) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

async function loadPuppeteer() {
  if (_puppeteer) return _puppeteer;
  try {
    _puppeteer = require('puppeteer-core');
    return _puppeteer;
  } catch {
    throw new Error('[cfRefresh] puppeteer-core not installed. Run: npm install puppeteer-core');
  }
}

/**
 * Extract CF cookies from a Puppeteer page for a given origin.
 * @param {import('puppeteer-core').Page} page
 * @param {string} origin  e.g. 'https://net11.cc'
 * @returns {Promise<{ cf_clearance: string, __cf_bm: string }>}
 */
async function extractCFCookies(page, origin) {
  const url = new URL(origin);
  const allCookies = await page.cookies(origin);
  const get = (name) => allCookies.find(c => c.name === name && c.domain.includes(url.hostname))?.value || '';
  return { cf_clearance: get('cf_clearance'), __cf_bm: get('__cf_bm') };
}

/**
 * Wait until the Cloudflare challenge page is gone (or timeout).
 * CF normally auto-redirects within 3–8 seconds with JS enabled.
 */
async function waitForCFPass(page, timeout = CHALLENGE_TIMEOUT_MS) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const title = await page.title().catch(() => '');
    const url   = page.url();
    // CF challenge pages have "Just a moment" in title or /__cf_chl in URL
    const isChallenge = title.includes('Just a moment') || url.includes('__cf_chl') || url.includes('challenges.cloudflare.com');
    if (!isChallenge) return true;
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

// ── Core refresh ─────────────────────────────────────────────────────────────
async function doRefresh() {
  const chromiumPath = findChromium();
  if (!chromiumPath) {
    console.warn('[cfRefresh] No Chromium binary found — skipping CF refresh. Install: apt install chromium-browser');
    return false;
  }

  const puppeteer = await loadPuppeteer();

  console.log(`[cfRefresh] Launching Chromium at ${chromiumPath} ...`);

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chromiumPath,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-extensions',
        '--no-first-run',
        '--no-zygote',
        '--single-process',          // needed on constrained Oracle VMs
        '--disable-background-networking',
        '--disable-default-apps',
        '--disable-sync',
        '--metrics-recording-only',
        '--mute-audio',
        '--disable-blink-features=AutomationControlled',  // stealth
      ],
      ignoreHTTPSErrors: false,
      timeout: 30000,
    });

    const cookieParts = [];

    for (const target of CF_TARGETS) {
      let page;
      try {
        page = await browser.newPage();

        // Stealth: set a realistic viewport + UA
        await page.setViewport({ width: 1280, height: 800 });
        await page.setUserAgent(
          'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        );

        // Extra stealth: remove webdriver property
        await page.evaluateOnNewDocument(() => {
          Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        });

        console.log(`[cfRefresh] Navigating to ${target} ...`);
        await page.goto(target, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT_MS }).catch(() => {});

        const passed = await waitForCFPass(page, CHALLENGE_TIMEOUT_MS);
        if (!passed) {
          console.warn(`[cfRefresh] CF challenge did not auto-pass for ${target} within ${CHALLENGE_TIMEOUT_MS / 1000}s`);
          await page.close();
          continue;
        }

        const { cf_clearance, __cf_bm } = await extractCFCookies(page, target);
        console.log(`[cfRefresh] ${target}: cf_clearance=${cf_clearance ? '✓ ' + cf_clearance.slice(0, 20) + '…' : '✗ MISSING'}`);

        if (cf_clearance) {
          // Build cookie string for this domain — net11 and net52 share clearance format
          cookieParts.push(`cf_clearance=${cf_clearance}`);
          if (__cf_bm) cookieParts.push(`__cf_bm=${__cf_bm}`);
        }

        await page.close();
      } catch (err) {
        console.error(`[cfRefresh] Error on ${target}:`, err.message);
        if (page) await page.close().catch(() => {});
      }
    }

    await browser.close();

    if (cookieParts.length > 0) {
      // Deduplicate keys, keeping last value
      const cookieMap = {};
      for (const part of cookieParts) {
        const [k, ...rest] = part.split('=');
        cookieMap[k.trim()] = rest.join('=');
      }
      // Merge with any extra static cookies from env (session_id, etc.)
      const envStatic = (process.env.UPSTREAM_COOKIE_STATIC || '').trim();
      const envParts = envStatic ? envStatic.split(';').map(s => s.trim()).filter(Boolean) : [];
      for (const part of envParts) {
        const [k, ...rest] = part.split('=');
        const key = k.trim();
        // Don't overwrite freshly fetched CF cookies
        if (!cookieMap[key]) cookieMap[key] = rest.join('=');
      }
      const merged = Object.entries(cookieMap).map(([k, v]) => `${k}=${v}`).join('; ');
      _state = { cookie: merged, updatedAt: Date.now(), ok: true };
      console.log(`[cfRefresh] ✓ Cookie refreshed (${Object.keys(cookieMap).length} keys). Next refresh in ${REFRESH_INTERVAL_MS / 60000} min.`);
      return true;
    } else {
      console.warn('[cfRefresh] ✗ No cf_clearance obtained. Cloudflare may require interactive CAPTCHA from datacenter IP.');
      _state = { ..._state, ok: false, updatedAt: Date.now() };
      return false;
    }
  } catch (err) {
    console.error('[cfRefresh] Browser launch error:', err.message);
    if (browser) await browser.close().catch(() => {});
    return false;
  }
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Get the current live upstream cookie string.
 * Falls back to UPSTREAM_COOKIE env var if refresh hasn't run yet.
 */
function getLiveCookie() {
  return _state.cookie || process.env.UPSTREAM_COOKIE || '';
}

/**
 * Get refresh state (for /api/status).
 */
function getState() {
  return {
    ok: _state.ok,
    updatedAt: _state.updatedAt ? new Date(_state.updatedAt).toISOString() : null,
    nextRefreshIn: _intervalHandle
      ? Math.max(0, Math.round(((_state.updatedAt + REFRESH_INTERVAL_MS) - Date.now()) / 1000))
      : null,
    chromium: findChromium(),
  };
}

/**
 * Start background CF refresh loop.
 * Call once from server.js startup.
 */
function startRefreshLoop() {
  if (_intervalHandle) return; // already running

  // Initial refresh (non-blocking — don't hold up server startup)
  _refreshPromise = doRefresh().catch(err => console.error('[cfRefresh] initial refresh error:', err.message));

  // Schedule periodic refresh
  _intervalHandle = setInterval(async () => {
    if (_refreshPromise) return; // already running
    _refreshPromise = doRefresh()
      .catch(err => console.error('[cfRefresh] periodic refresh error:', err.message))
      .finally(() => { _refreshPromise = null; });
  }, REFRESH_INTERVAL_MS);

  if (_intervalHandle.unref) _intervalHandle.unref(); // don't hold event loop
  console.log(`[cfRefresh] Refresh loop started. Interval: ${REFRESH_INTERVAL_MS / 60000} min.`);
}

/**
 * Force an immediate refresh (called from /api/admin/cf-refresh).
 */
async function forceRefresh() {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = doRefresh()
    .catch(err => { console.error('[cfRefresh] force refresh error:', err.message); return false; })
    .finally(() => { _refreshPromise = null; });
  return _refreshPromise;
}

module.exports = { getLiveCookie, getState, startRefreshLoop, forceRefresh };
