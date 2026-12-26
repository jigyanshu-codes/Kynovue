(function () {
  var TOTAL_STEPS = 5;
  var currentStep = 1;
  var isFirefox = /firefox/i.test(navigator.userAgent || '');
  var extPageUrl = isFirefox ? 'about:debugging#/runtime/this-firefox' : 'chrome://extensions';

  var stepCounter = document.getElementById('stepCounter');
  var statusMsg = document.getElementById('statusMsg');
  var copyBtn = document.getElementById('copyExtUrlBtn');
  var copyFeedback = document.getElementById('copyFeedback');
  var verifyBtn = document.getElementById('verifyBtn');

  if (isFirefox) {
    var dl = document.getElementById('downloadLink');
    var folderCode = document.getElementById('folderNameCode');
    var step2Title = document.getElementById('step2Title');
    var extPageCode = document.getElementById('extPageCode');
    var step3Title = document.getElementById('step3Title');
    var step3Desc = document.getElementById('step3Desc');
    var step4Title = document.getElementById('step4Title');
    var step4Desc = document.getElementById('step4Desc');

    if (dl) {
      dl.href = '/kynovue-companion-firefox.zip';
      dl.download = 'kynovue-companion-firefox.zip';
      dl.textContent = 'Download kynovue-companion-firefox.zip';
    }
    if (folderCode) folderCode.textContent = 'kynovue-companion-firefox';
    if (step2Title) step2Title.textContent = 'Step 2: Open Firefox Debugging Page';
    if (extPageCode) extPageCode.textContent = extPageUrl;
    if (copyBtn) copyBtn.textContent = 'Copy ' + extPageUrl;
    if (step3Title) step3Title.textContent = 'Step 3: Click Load Temporary Add-on';
    if (step3Desc) step3Desc.textContent = 'On the This Firefox page, click the "Load Temporary Add-on..." button.';
    if (step4Title) step4Title.textContent = 'Step 4: Select manifest.json';
    if (step4Desc) step4Desc.textContent = 'Open the unzipped kynovue-companion-firefox folder from Step 1 and select manifest.json.';
  }

  function getSafeNext() {
    var params = new URLSearchParams(window.location.search);
    var raw = params.get('next') || '/';
    if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/setup')) {
      return '/';
    }
    return raw;
  }

  function showStep(n) {
    currentStep = Math.max(1, Math.min(TOTAL_STEPS, n));
    for (var i = 1; i <= TOTAL_STEPS; i++) {
      var el = document.getElementById('step' + i);
      if (el) el.hidden = i !== currentStep;
    }
    if (stepCounter) {
      stepCounter.textContent = 'Step ' + currentStep + ' of ' + TOTAL_STEPS;
    }
    if (statusMsg) statusMsg.textContent = '';
  }

  function proceed() {
    if (statusMsg) statusMsg.textContent = 'Extension detected. Opening Kynovue...';
    window.location.replace(getSafeNext());
  }

  window.addEventListener('message', function (event) {
    if (event.source === window && event.data && event.data.type === 'KV_EXT_READY') {
      proceed();
    }
  });

  window.postMessage({ type: 'KV_EXT_PING' }, '*');

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest('button');
    if (!btn) return;
    var nextAttr = btn.getAttribute('data-next');
    var prevAttr = btn.getAttribute('data-prev');
    if (nextAttr) showStep(Number(nextAttr));
    if (prevAttr) showStep(Number(prevAttr));
  });

  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(extPageUrl).then(
          function () { if (copyFeedback) copyFeedback.textContent = 'Copied!'; },
          function () { if (copyFeedback) copyFeedback.textContent = 'Copy manually: ' + extPageUrl; }
        );
      } else if (copyFeedback) {
        copyFeedback.textContent = 'Copy manually: ' + extPageUrl;
      }
    });
  }

  if (verifyBtn) {
    verifyBtn.addEventListener('click', function () {
      if (statusMsg) statusMsg.textContent = 'Checking for Kynovue Companion...';
      window.postMessage({ type: 'KV_EXT_PING' }, '*');
      setTimeout(function () {
        if (statusMsg) {
          statusMsg.textContent = 'Extension not detected yet. Make sure it is loaded and enabled, then try again (or reload this page).';
        }
      }, 500);
    });
  }
})();
