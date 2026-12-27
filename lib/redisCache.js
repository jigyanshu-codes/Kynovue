'use strict';

/**
 * Optional Redis cache & shared-state client for multi-worker deployments.
 * Falls back cleanly to local no-ops when REDIS_URL is unset or Redis is unavailable.
 */

let client = null;
let ready = false;

const REDIS_URL = process.env.REDIS_URL || '';

if (REDIS_URL) {
  try {
    const Redis = require('ioredis');
    client = new Redis(REDIS_URL, {
      lazyConnect: false,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 10000)
    });
    client.on('ready', () => {
      ready = true;
      console.log('[redis] Connected.');
    });
    client.on('error', () => {
      ready = false;
    });
    client.on('close', () => {
      ready = false;
    });
  } catch {
    client = null;
  }
}

function isReady() {
  return Boolean(client && ready);
}

async function getJson(key) {
  if (!isReady()) return null;
  try {
    const raw = await client.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function setJson(key, value, ttlSec = 300) {
  if (!isReady()) return false;
  try {
    await client.set(key, JSON.stringify(value), 'EX', Math.max(1, Math.floor(ttlSec)));
    return true;
  } catch {
    return false;
  }
}

async function del(key) {
  if (!isReady()) return;
  try {
    await client.del(key);
  } catch { /* ignore */ }
}

module.exports = { isReady, getJson, setJson, del };
