'use strict';

// Only rebuild.html and its Table Display are in this worker's scope.
const cacheName = 'extracomputer:' + self.registration.scope;
const page = new URL('rebuild.html', self.location).href;

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;
    event.respondWith(fetch(request).catch(async error => {
        const cache = await caches.open(cacheName);
        // Both views use the same HTML. The query selects the view at runtime.
        const saved = await cache.match(url.origin + url.pathname === page ? page : request);
        if (!saved) throw error;
        return saved;
    }));
});
