// Keeps a copy of the app itself so it opens without a connection (and so it can
// be installed). Translations are never cached: /api/ requests are left alone.
const CACHE = "translator-shell-v13";
const SHELL = ["/", "/styles.css", "/app.js", "/prefs.js", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // Network first, so a new version shows up as soon as it is published; the saved
  // copy is used when the network fails or takes longer than four seconds.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(request, { ignoreSearch: request.mode === "navigate" });
      const fresh = fetch(request).then((response) => {
        if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
        return response;
      });
      if (!saved) return fresh;
      fresh.catch(() => {}); // the saved copy answers if this fails
      const slow = new Promise((resolve) => setTimeout(() => resolve(null), 4000));
      try {
        return (await Promise.race([fresh, slow])) || saved;
      } catch {
        return saved;
      }
    })()
  );
});
