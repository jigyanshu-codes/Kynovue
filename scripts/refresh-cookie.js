'use strict';

/**
 * Local helper script: opens a visible browser window so YOU can complete
 * login/verification on net11.cc yourself, then reads the resulting session
 * cookies and updates UPSTREAM_COOKIE in .env (zero bypass, zero automation
 * of challenges — purely reads your own completed session).
 *
 * Usage:
 *   npm run refresh-cookie
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ENV_PATH = path.join(__dirname, '..', '.env');
const DEBUG_PORT = 9222;
const PROFILE_DIR = '/tmp/kynovue-auth-profile';
const TARGET_URL = process.env.UPSTREAM_URL || 'https://net11.cc/';

const BROWSER_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome'
];

function findBrowser() {
  return BROWSER_CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

async function getWsUrl() {
  try {
    const r = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
    if (!r.ok) return null;
    const list = await r.json();
    const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    return page ? page.webSocketDebuggerUrl : null;
  } catch {
    return null;
  }
}

function getCookiesViaCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const tid = setTimeout(() => {
      try { ws.close(); } catch { /* ignore */ }
      reject(new Error('CDP timeout'));
    }, 5000);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: 1, method: 'Network.getAllCookies' }));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id === 1) {
          clearTimeout(tid);
          ws.close();
          resolve(msg.result?.cookies || []);
        }
      } catch (err) {
        clearTimeout(tid);
        ws.close();
        reject(err);
      }
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(tid);
      reject(err);
    });
  });
}

function updateEnv(cookieStr, ua) {
  let content = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
  const lines = content.split(/\r?\n/).filter((l) => !l.startsWith('UPSTREAM_COOKIE=') && !l.startsWith('UPSTREAM_USER_AGENT='));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  lines.push(`UPSTREAM_COOKIE=${cookieStr}`);
  if (ua) lines.push(`UPSTREAM_USER_AGENT=${ua}`);
  fs.writeFileSync(ENV_PATH, lines.join('\n') + '\n', 'utf8');
}

function getUaViaCdp() {
  return fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)
    .then((r) => r.json())
    .then((v) => v['User-Agent'] || '')
    .catch(() => '');
}

async function main() {
  const browserPath = findBrowser();
  if (!browserPath) {
    console.error('No Chrome/Brave/Chromium binary found.');
    process.exit(1);
  }

  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  console.log(`Opening ${path.basename(browserPath)} -> ${TARGET_URL}`);
  console.log('Complete the verification / sign-in in the browser window. Waiting for cookies...');

  const chromeArgs = [
    `--user-data-dir=${PROFILE_DIR}`,
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--no-first-run',
    '--no-default-browser-check'
  ];
  if (process.env.CHROME_PROXY) {
    chromeArgs.push(`--proxy-server=${process.env.CHROME_PROXY}`);
    console.log(`Using proxy: ${process.env.CHROME_PROXY}`);
  }
  chromeArgs.push(TARGET_URL);

  const proc = spawn(browserPath, chromeArgs, { stdio: 'ignore' });

  let closed = false;
  proc.on('exit', () => { closed = true; });

  const host = new URL(TARGET_URL).hostname;
  const deadline = Date.now() + 5 * 60 * 1000;

  while (!closed && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const wsUrl = await getWsUrl();
    if (!wsUrl) continue;

    try {
      const all = await getCookiesViaCdp(wsUrl);
      const relevant = all.filter((c) => c.domain && c.domain.replace(/^\./, '').endsWith(host));
      const names = new Set(relevant.map((c) => c.name));

      if (names.has('t_hash_p') && names.has('user_token')) {
        const cookieStr = relevant.map((c) => `${c.name}=${c.value}`).join('; ');
        const ua = await getUaViaCdp();
        updateEnv(cookieStr, ua);
        console.log(`\nSaved ${relevant.length} cookies (${[...names].join(', ')}) to .env!`);
        console.log('Restart your local server (or run npm start) to use Cinema Mode.');
        proc.kill('SIGTERM');
        process.exit(0);
      }
    } catch { /* retry on next tick */ }
  }

  if (!closed) proc.kill('SIGTERM');
  console.error('Timed out or browser closed before session cookies were detected.');
  process.exit(1);
}

main();
