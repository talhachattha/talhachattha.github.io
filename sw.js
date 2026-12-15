// App files: newest from the network, falling back to the saved copy when offline or slow.
// Flags are kept once fetched. Maps and addresses are never stored.
const APP = "app-v1", FLAGS = "flags-v1";
const FILES = ["./", "style.css", "app.js", "overlay.js", "lookup.js", "exif.js", "pluscode.js", "inter.woff2",
  "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== APP && k !== FLAGS) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function appFile(request) {
  const cache = await caches.open(APP);
  try {
    const r = await fetch(request, { signal: AbortSignal.timeout(4000) });
    if (r.ok) await cache.put(request, r.clone());
    return r;
  } catch {
    return (await cache.match(request, { ignoreSearch: true })) || (request.mode === "navigate" && (await cache.match("./"))) || Response.error();
  }
}
async function flag(request) {
  const cache = await caches.open(FLAGS), hit = await cache.match(request);
  if (hit) return hit;
  const r = await fetch(request);
  if (r.ok) await cache.put(request, r.clone());
  return r;
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const { origin, hostname } = new URL(e.request.url);
  if (origin === self.location.origin) e.respondWith(appFile(e.request));
  else if (hostname === "raw.githubusercontent.com") e.respondWith(flag(e.request));
});
