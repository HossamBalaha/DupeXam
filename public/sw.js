// Offline service worker: network-first navigations, cache-first static assets (successful responses only).
// The precache list: the build's real shell paths only.
const CACHE_NAME = "dupexam-v0.1.0";
const PRECACHE_URLS = ["./", "./ide/", "./download/", "./logo.svg", "./favicon.ico", "./favicon-32x32.png", "./favicon-16x16.png", "./apple-touch-icon.png", "./android-chrome-192x192.png", "./android-chrome-512x512.png", "./og-image.png", "./site.webmanifest", "./support/qr-code.png"];

// Install: pre-cache the application shell (failed adds are skipped per-asset, not fatal).
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => {
              // A missing optional asset is skipped — install proceeds (offline works for what exists).
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

// Activate: drop caches from older versions.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Fetch: Navigations are network-first (users get the fresh shell; the cache is the offline
// fallback only) and static hashed assets stay cache-first (immutable by build). The old
// blanket cache-first cached same-origin 404/500 responses permanently — a transient deploy
// hiccup became a stuck error page until the next service-worker update.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.location.origin)) {
    return;
  }
  const isNavigation = event.request.mode === "navigate";
  const isHashedAsset = event.request.url.includes("/_next/static/");
  if (isNavigation) {
    // Network-first: the fresh document when online, the cached shell when not.
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((cached) => cached || caches.match("./")))
    );
    return;
  }
  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ||
        fetch(event.request)
          .then((response) => {
            // Only successful responses are cached (a cached 404/500 outlived the deploy that caused it).
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() =>
            // The offline fallback for hashed assets: nothing to serve — a transparent failure.
            isHashedAsset ? Response.error() : caches.match("./")
          )
    )
  );
});
