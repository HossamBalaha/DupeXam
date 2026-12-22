// Offline service worker: network-first navigations, cache-first static assets (successful responses only).
// The precache list: the build's real shell paths only — the hashed build chunks join the SAME cache at RUNTIME (every successful /_next/static/ response is stored on first sight, so a visitor who browsed the workbench once gets a working offline shell; the precache alone could never name the hashed names). The three worker lane assets precache EXPLICITLY (they live under /workers/, not /_next/static/ — a shell that cached itself but dropped its lanes would boot the workbench in the degraded main-thread mode offline).
const CACHE_NAME = "dupexam-v0.3.0";
const PRECACHE_URLS = ["./", "./ide/", "./download/", "./logo.svg", "./favicon.ico", "./favicon-32x32.png", "./favicon-16x16.png", "./apple-touch-icon.png", "./android-chrome-192x192.png", "./android-chrome-512x512.png", "./og-image.png", "./site.webmanifest", "./support/qr-code.png", "./workers/hash.worker.js", "./workers/gpu.worker.js", "./workers/organizer.worker.js"];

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

// Activate: drop caches from older versions (the version-stamped name is what makes each release's cache a FRESH one — a stale stamp once kept the previous release's assets alive forever).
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
  // Ranged requests bypass the service worker entirely (a 206 partial body cached under the full URL poisoned every later full request — response.ok is true for ANY 2xx, and a video seek or resumable download could store its truncated body; caches.match also ignores the Range header, so a hit serves a full 200 to a ranged ask. The network handles ranges correctly on its own).
  if (event.request.headers.has("range")) {
    return;
  }
  const isNavigation = event.request.mode === "navigate";
  // The cache-first asset class: the hashed build chunks AND the version-stamped worker lane assets (both immutable per release — the workers under /workers/ must cache exactly like the chunks or an offline workbench boots mute lanes).
  const isHashedAsset = event.request.url.includes("/_next/static/") || event.request.url.includes("/workers/");
  if (isNavigation) {
    // Network-first: the fresh document when online, the cached shell when not.
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            // The put rides waitUntil (a floating put died with the worker the moment the response resolved — the "browsed once, offline works" promise silently failed).
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {}));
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
            // Only complete 200 responses are cached (a cached 404/500 outlived the deploy that caused it; a 206 partial body poisoned the URL for every later full request).
            if (response.status === 200) {
              const copy = response.clone();
              event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {}));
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
