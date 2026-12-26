(function () {
  window.__kvHasExtension = false;
  window.__kvGatePromise = new Promise(function (resolve) {
    var done = false;

    function finish(found) {
      if (done) return;
      done = true;
      window.__kvHasExtension = Boolean(found);
      window.removeEventListener('message', onMsg);
      resolve(true);
    }

    function onMsg(event) {
      if (event.source === window && event.data && event.data.type === 'KV_EXT_READY') {
        finish(true);
      }
    }

    window.addEventListener('message', onMsg);
    window.postMessage({ type: 'KV_EXT_PING' }, '*');
    setTimeout(function () { finish(false); }, 180);
  });
})();
