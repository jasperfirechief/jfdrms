// The staffing app is an authenticated, data-driven application. Do not cache
// navigations or API responses: stale HTML can bypass current access-control code.
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("jfd-staffing-shell-")).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Intentionally no fetch handler. Let the browser request the current app and
// authenticated API responses from the network instead of serving stale cache.
