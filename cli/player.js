'use strict';

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const SERVER_SCRIPT = path.join(__dirname, '..', 'server.js');
const REMOTE_SERVER = (process.env.KYNOVUE_SERVER || 'https://kynovue.bond').replace(/\/+$/, '');
const FORCE_LOCAL = process.env.KYNOVUE_LOCAL === '1';
const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const BASE_URL = `http://127.0.0.1:${DEFAULT_PORT}`;

let spawnedServer = null;
let activeBaseUrl = FORCE_LOCAL ? BASE_URL : REMOTE_SERVER;
let lastServerErr = '';

async function isServerUp(url = activeBaseUrl) {
  try {
    const r = await fetch(`${url}/`, { signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch {
    return false;
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function ensureLocalServer() {
  if (!FORCE_LOCAL) {
    if (await isServerUp(REMOTE_SERVER)) {
      activeBaseUrl = REMOTE_SERVER;
      return activeBaseUrl;
    }
  }
  if (await isServerUp(activeBaseUrl)) return activeBaseUrl;
  if (activeBaseUrl !== BASE_URL && (await isServerUp(BASE_URL))) {
    activeBaseUrl = BASE_URL;
    return activeBaseUrl;
  }

  let port = DEFAULT_PORT;
  // If port 3000 is occupied by something not returning HTTP 200, pick a fresh free port
  const defaultBusy = await new Promise((resolve) => {
    const sock = net.connect(DEFAULT_PORT, '127.0.0.1');
    sock.setTimeout(300);
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('timeout', () => { sock.destroy(); resolve(false); });
    sock.once('error', () => resolve(false));
  });
  if (defaultBusy) {
    port = await getFreePort();
  }
  const targetUrl = `http://127.0.0.1:${port}`;

  if (!spawnedServer) {
    lastServerErr = '';
    spawnedServer = spawn(process.execPath, [SERVER_SCRIPT], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: true
    });
    if (spawnedServer.stderr) {
      spawnedServer.stderr.on('data', (chunk) => {
        lastServerErr = (lastServerErr + chunk.toString()).slice(-400);
      });
    }
    spawnedServer.on('error', (err) => {
      lastServerErr = err.message || String(err);
      spawnedServer = null;
    });
    spawnedServer.on('exit', () => { spawnedServer = null; });
    spawnedServer.unref();
  }

  // Wait up to 8 seconds for local server to bind
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await isServerUp(targetUrl)) {
      activeBaseUrl = targetUrl;
      return activeBaseUrl;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  const detail = lastServerErr.replace(/\s+/g, ' ').trim();
  throw new Error(
    `Could not start local playback server on port ${port}` +
    (detail ? ` (${detail.slice(0, 140)})` : '')
  );
}

function findAppBrowser() {
  if (process.platform === 'darwin') {
    const list = [
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    ];
    return list.find((p) => fs.existsSync(p)) || null;
  }
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const la = process.env.LOCALAPPDATA || '';
    const list = [
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe')
    ];
    return list.find((p) => fs.existsSync(p)) || null;
  }
  const linuxList = [
    '/usr/bin/brave-browser',
    '/usr/bin/brave',
    '/opt/brave.com/brave/brave-browser',
    '/snap/bin/brave',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/opt/google/chrome/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge-stable',
    '/usr/bin/microsoft-edge',
    '/usr/bin/vivaldi'
  ];
  const foundPath = linuxList.find((p) => fs.existsSync(p));
  if (foundPath) return foundPath;
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const names = ['brave-browser', 'brave', 'google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge-stable', 'microsoft-edge', 'vivaldi'];
  for (const name of names) {
    for (const dir of pathDirs) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

function openUrl(url) {
  const appBrowser = findAppBrowser();
  if (appBrowser) {
    const child = spawn(appBrowser, [`--app=${url}`, '--window-size=1280,760'], {
      stdio: 'ignore',
      detached: true
    });
    child.on('error', () => { /* ignore */ });
    child.unref();
    return { appWindow: true, browser: path.basename(appBrowser) };
  }

  // Fallback to OS default browser
  const opener = process.platform === 'darwin'
    ? { cmd: 'open', args: [url] }
    : process.platform === 'win32'
      ? { cmd: 'cmd', args: ['/c', 'start', '', url] }
      : { cmd: 'xdg-open', args: [url] };

  const child = spawn(opener.cmd, opener.args, {
    stdio: 'ignore',
    detached: true
  });
  child.on('error', () => { /* ignore */ });
  child.unref();
  return { appWindow: false, browser: opener.cmd };
}

async function openPlayerInBrowser(playId) {
  const baseUrl = await ensureLocalServer();
  const sessionId = crypto.randomBytes(16).toString('hex');
  const url = `${baseUrl}/player?id=${encodeURIComponent(String(playId))}&cli=${sessionId}`;
  const opened = openUrl(url);
  return { sessionId, baseUrl, url, ...opened };
}

async function pollSession(sessionId, baseUrl = activeBaseUrl) {
  try {
    const r = await fetch(`${baseUrl}/api/cli/session/${encodeURIComponent(sessionId)}`, {
      signal: AbortSignal.timeout(1500)
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

async function sendCommand(sessionId, cmd, baseUrl = activeBaseUrl) {
  try {
    await fetch(`${baseUrl}/api/cli/session/${encodeURIComponent(sessionId)}/cmd`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd }),
      signal: AbortSignal.timeout(1500)
    });
  } catch { /* ignore */ }
}

module.exports = {
  ensureLocalServer,
  findAppBrowser,
  openPlayerInBrowser,
  pollSession,
  sendCommand
};
