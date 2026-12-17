// Switches an Angular service worker off for good. Served in place of
// ngsw-worker.js, browsers pick it up at their next update check: it takes
// over, deletes the old worker's caches and unregisters itself, so the app
// loads from the network again. The same as Angular's safety worker
// (@angular/service-worker/safety-worker.js), kept here under the name the
// browsers ask for, so a build or `docker compose cp` can put it in place.
//
// - playground: was a PWA until 2026-12; its build ships this file so old
//   installations remove themselves.
// - learn: emergency only, when its worker misbehaves for many visitors
//   (DEPLOYMENT.md, "A service worker hangs").
//
// Caches are per origin, not per app: every app's worker on the site sees
// the same cache storage. Angular names its caches after the worker's scope
// (ngsw:/learn/:…), so only this scope's caches go, never another app's.
const ownCaches = `ngsw:${new URL(self.registration.scope).pathname}:`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      self.registration.unregister(),
      caches.keys().then(names => Promise.all(names.filter(name => name.startsWith(ownCaches)).map(name => caches.delete(name)))),
    ]),
  );
});
