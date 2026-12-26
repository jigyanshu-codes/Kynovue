'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = path.join(os.homedir(), '.kynovue');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const HISTORY_PATH = path.join(DATA_DIR, 'history.json');
const MYLIST_PATH = path.join(DATA_DIR, 'mylist.json');
const WATCH_LATER_DIR = path.join(DATA_DIR, 'watch-later');
const PROJECT_ENV_PATH = path.join(__dirname, '..', '.env');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  ensureDir(DATA_DIR);
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function readProjectEnv() {
  const out = {};
  try {
    if (!fs.existsSync(PROJECT_ENV_PATH)) return out;
    for (const line of fs.readFileSync(PROJECT_ENV_PATH, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx > 0) out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
    }
  } catch { /* ignore */ }
  return out;
}

function loadConfig() {
  const saved = readJson(CONFIG_PATH, {});
  const env = readProjectEnv();
  return {
    upstreamUrl: (saved.upstreamUrl || process.env.UPSTREAM_URL || env.UPSTREAM_URL || 'https://net11.cc').replace(/\/+$/, ''),
    playerUrl: (saved.playerUrl || process.env.PLAYER_URL || env.PLAYER_URL || 'https://net90.cc').replace(/\/+$/, ''),
    cookie: saved.cookie || process.env.UPSTREAM_COOKIE || env.UPSTREAM_COOKIE || '',
    userAgent:
      saved.userAgent ||
      process.env.UPSTREAM_USER_AGENT ||
      env.UPSTREAM_USER_AGENT ||
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    tmdbApiKey: saved.tmdbApiKey || process.env.TMDB_API_KEY || env.TMDB_API_KEY || '',
    preferredLang: saved.preferredLang || 'hin'
  };
}

function saveConfig(patch) {
  const current = readJson(CONFIG_PATH, {});
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  writeJson(CONFIG_PATH, next);
  return next;
}

function getHistory() {
  const list = readJson(HISTORY_PATH, []);
  return Array.isArray(list) ? list : [];
}

function recordHistory(entry) {
  if (!entry || !entry.id) return;
  const list = getHistory().filter((item) => String(item.id) !== String(entry.id));
  list.unshift({
    id: String(entry.id),
    playId: String(entry.playId || entry.id),
    title: String(entry.title || `Title #${entry.id}`),
    year: String(entry.year || ''),
    type: String(entry.type || 'm'),
    epLabel: String(entry.epLabel || ''),
    mode: String(entry.mode || ''),
    updatedAt: Date.now()
  });
  writeJson(HISTORY_PATH, list.slice(0, 40));
}

function getMyList() {
  const list = readJson(MYLIST_PATH, []);
  return Array.isArray(list) ? list : [];
}

function isInMyList(id) {
  return getMyList().some((item) => String(item.id) === String(id));
}

function toggleMyList(item) {
  if (!item || !item.id) return false;
  const list = getMyList();
  const idx = list.findIndex((x) => String(x.id) === String(item.id));
  if (idx >= 0) {
    list.splice(idx, 1);
    writeJson(MYLIST_PATH, list);
    return false;
  }
  list.unshift({
    id: String(item.id),
    title: String(item.title || item.t || `Title #${item.id}`),
    year: String(item.year || item.y || ''),
    type: String(item.type || item.tp || 'm'),
    addedAt: Date.now()
  });
  writeJson(MYLIST_PATH, list.slice(0, 100));
  return true;
}

function hasSessionCookie(cfg = loadConfig()) {
  return /t_hash_p=/.test(cfg.cookie || '') && /user_token=/.test(cfg.cookie || '');
}

module.exports = {
  DATA_DIR,
  CONFIG_PATH,
  WATCH_LATER_DIR,
  ensureDir,
  loadConfig,
  saveConfig,
  getHistory,
  recordHistory,
  getMyList,
  isInMyList,
  toggleMyList,
  hasSessionCookie
};
