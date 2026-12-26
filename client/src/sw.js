// scripts/build-sw.mjs supplies shell.files and a content-based version.
// Let the browser activate updates after the previous tabs close.
const prefix = "krikbuzz-shell-";
const cacheName = prefix + shell.version;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.files.map(path => new Request(path, { cache: "reload" })))));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      request.headers.has("Authorization")) return;
  const path = url.pathname === "/index.html" ? "/" : url.pathname;
  if (!shell.files.includes(path)) return;
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(path)) ?? fetch(request)));
});
