'use strict';

(function () {
  function announce() {
    window.postMessage({ type: 'KV_EXT_READY', version: '1.0.0' }, '*');
  }

  announce();
  window.addEventListener('DOMContentLoaded', announce);

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;

    if (event.data.type === 'KV_EXT_PING') {
      announce();
      return;
    }

    if (event.data.type === 'KV_EXT_FETCH' || event.data.type === 'KV_EXT_FETCH_BIN') {
      const { reqId, url, method, headers, body } = event.data;
      const msgType = event.data.type === 'KV_EXT_FETCH_BIN' ? 'KV_FETCH_BIN' : 'KV_FETCH';
      const resType = event.data.type === 'KV_EXT_FETCH_BIN' ? 'KV_EXT_FETCH_BIN_RES' : 'KV_EXT_FETCH_RES';

      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
        window.postMessage({
          type: resType,
          reqId,
          ok: false,
          status: 0,
          error: 'Extension reloaded — please refresh this tab'
        }, '*');
        return;
      }

      try {
        chrome.runtime.sendMessage(
          { type: msgType, url, method, headers, body },
          (resp) => {
            if (chrome.runtime?.lastError) {
              window.postMessage({
                type: resType,
                reqId,
                ok: false,
                status: 0,
                error: chrome.runtime.lastError.message
              }, '*');
              return;
            }
            window.postMessage({
              type: resType,
              reqId,
              ...(resp || { ok: false, status: 0, error: 'Empty response' })
            }, '*');
          }
        );
      } catch (err) {
        window.postMessage({
          type: resType,
          reqId,
          ok: false,
          status: 0,
          error: err?.message || 'Extension context invalidated'
        }, '*');
      }
    }
  });
})();
