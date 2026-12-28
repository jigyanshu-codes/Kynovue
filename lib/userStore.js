'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const redisCache = require('./redisCache');

const USERS_FILE = path.join(__dirname, '..', 'data', 'users.json');
const memUsers = new Map();

const AVATAR_COLORS = ['#e50914', '#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#db2777'];
const AVATAR_OPTIONS = ['red', 'blue', 'yellow', 'teal', 'purple', 'pink'];

function getEncKey() {
  const secret = process.env.DATA_ENCRYPTION_KEY || process.env.SESSION_SECRET || 'kynovue-local-dev-key';
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function userRedisKey(email) {
  const digest = crypto.createHmac('sha256', getEncKey()).update(email).digest('hex').slice(0, 32);
  return `kv:user:enc:${digest}`;
}

function encryptObject(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncKey(), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}

function decryptObject(token) {
  if (typeof token !== 'string' || !token.startsWith('v1:')) return null;
  const parts = token.split(':');
  if (parts.length !== 4) return null;
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ct = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncKey(), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}

function loadDiskUsers() {
  try {
    if (!fs.existsSync(USERS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    if (raw && typeof raw._enc === 'string') {
      const dec = decryptObject(raw._enc);
      if (dec && typeof dec === 'object') {
        for (const [email, user] of Object.entries(dec)) {
          memUsers.set(email.toLowerCase(), user);
        }
      }
      return;
    }
    // Migrate legacy plaintext users.json to AES-256-GCM at rest
    if (raw && typeof raw === 'object') {
      for (const [email, user] of Object.entries(raw)) {
        memUsers.set(email.toLowerCase(), user);
      }
      if (memUsers.size > 0) saveDiskUsers();
    }
  } catch { /* start clean */ }
}

function saveDiskUsers() {
  try {
    fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
    const obj = {};
    for (const [k, v] of memUsers.entries()) obj[k] = v;
    const payload = JSON.stringify({ _enc: encryptObject(obj) });
    const tmp = `${USERS_FILE}.tmp`;
    fs.writeFileSync(tmp, payload, { mode: 0o600 });
    fs.renameSync(tmp, USERS_FILE);
  } catch { /* ignore */ }
}

loadDiskUsers();

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const expected = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, 64);
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    avatar: AVATAR_OPTIONS.includes(u.avatar) ? u.avatar : 'red',
    avatarColor: u.avatarColor || '#e50914',
    audioPref: u.audioPref || '',
    myList: Array.isArray(u.myList) ? u.myList : [],
    watchHistory: Array.isArray(u.watchHistory) ? u.watchHistory : [],
    searchHistory: Array.isArray(u.searchHistory) ? u.searchHistory : [],
    createdAt: u.createdAt,
    updatedAt: u.updatedAt
  };
}

async function getUser(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const encKey = userRedisKey(email);
  const r = await redisCache.getJson(encKey);
  if (r && typeof r._enc === 'string') {
    const dec = decryptObject(r._enc);
    if (dec && dec.email) {
      memUsers.set(email, dec);
      return dec;
    }
  }
  // Seamless migration from legacy plaintext Redis key
  const legacy = await redisCache.getJson(`kv:user:${email}`);
  if (legacy && legacy.email) {
    memUsers.set(email, legacy);
    await saveUser(legacy);
    return legacy;
  }
  return memUsers.get(email) || null;
}

async function saveUser(user) {
  const email = normalizeEmail(user.email);
  user.email = email;
  user.updatedAt = Date.now();
  memUsers.set(email, user);
  await redisCache.setJson(userRedisKey(email), { _enc: encryptObject(user) }, 365 * 24 * 3600);
  saveDiskUsers();
  return user;
}

async function register({ email: rawEmail, password, name }) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) return { error: 'Enter a valid email address.' };
  const pwd = String(password || '');
  if (pwd.length < 6) return { error: 'Password must be at least 6 characters.' };
  const cleanName = String(name || email.split('@')[0]).trim().slice(0, 40) || 'Viewer';

  const existing = await getUser(email);
  if (existing) return { error: 'An account with this email already exists.' };

  const user = {
    id: crypto.randomBytes(12).toString('hex'),
    email,
    name: cleanName,
    avatar: AVATAR_OPTIONS[Math.floor(Math.random() * AVATAR_OPTIONS.length)],
    avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    passwordHash: hashPassword(pwd),
    audioPref: '',
    myList: [],
    watchHistory: [],
    searchHistory: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  await saveUser(user);
  return { user: publicUser(user) };
}

async function login({ email: rawEmail, password }) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) return { error: 'Enter a valid email address.' };
  const user = await getUser(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return { error: 'Invalid email or password.' };
  }
  return { user: publicUser(user) };
}

module.exports = {
  getUser,
  saveUser,
  publicUser,
  register,
  login,
  AVATAR_COLORS,
  AVATAR_OPTIONS
};
