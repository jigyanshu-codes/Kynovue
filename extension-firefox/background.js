'use strict';

// Register session rules scoped strictly to this extension's own background fetches
// so every upstream CDN host receives the expected Referer without affecting normal browser tabs.
async function ensureSessionRules() {
  if (!chrome.declarativeNetRequest?.updateSessionRules) return;
  const extDomain = chrome.runtime.id;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [101, 102],
      addRules: [
        {
          id: 101,
          priority: 2,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [
              { header: 'Referer', operation: 'set', value: 'https://net11.cc/home' },
              { header: 'Origin', operation: 'set', value: 'https://net11.cc' }
            ]
          },
          condition: {
            initiatorDomains: [extDomain],
            requestDomains: ['net11.cc'],
            resourceTypes: ['xmlhttprequest', 'other']
          }
        },
        {
          id: 102,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [
              { header: 'Referer', operation: 'set', value: 'https://net90.cc/' },
              { header: 'Origin', operation: 'set', value: 'https://net90.cc' }
            ]
          },
          condition: {
            initiatorDomains: [extDomain],
            excludedRequestDomains: ['net11.cc'],
            resourceTypes: ['xmlhttprequest', 'other']
          }
        }
      ]
    });
  } catch { /* ignore */ }
}

ensureSessionRules();
chrome.runtime.onStartup?.addListener(ensureSessionRules);
chrome.runtime.onInstalled?.addListener(ensureSessionRules);

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || (msg.type !== 'KV_FETCH' && msg.type !== 'KV_FETCH_BIN')) return false;

  const url = String(msg.url || '');
  if (!url.startsWith('https://')) {
    sendResponse({ ok: false, status: 403, error: 'Disallowed URL scheme' });
    return false;
  }

  (async () => {
    try {
      await ensureSessionRules();
      const res = await fetch(url, {
        method: msg.method || 'GET',
        headers: msg.headers || {},
        body: msg.body || undefined,
        credentials: 'include'
      });
      if (msg.type === 'KV_FETCH_BIN') {
        const buf = await res.arrayBuffer();
        sendResponse({
          ok: res.ok,
          status: res.status,
          finalUrl: res.url || url,
          b64: arrayBufferToBase64(buf)
        });
      } else {
        const text = await res.text();
        sendResponse({ ok: res.ok, status: res.status, text });
      }
    } catch (err) {
      sendResponse({ ok: false, status: 0, error: err?.message || 'Network error' });
    }
  })();

  return true;
});
