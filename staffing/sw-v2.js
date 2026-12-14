// Fresh service-worker URL to replace previously stuck cached workers.
// Do not intercept requests: authenticated pages and API calls must use network.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
