// Minimal pass-through service worker enabling PWA Install on Android & TV browsers
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {
  // Always let network handle live streams, APIs, and pages (no stale HLS caching)
});
