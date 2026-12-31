// Poke Lab service worker: app files work offline; prices and card images always come from the network.
const CACHE = "poke-lab-v33";
const SHELL = ["./", "index.html", "cards.json", "arthash.bin", "manifest.webmanifest", "icon-192.png", "icon-512.png", "con/", "con/index.html", "con/app.js", "con/calc.js", "con/manifest.webmanifest", "collect.json", "collect/", "collect/index.html", "collect/app.js", "collect/calc.js", "collect/manifest.webmanifest", "art/", "art/index.html", "art/app.js", "art/calc.js", "art/manifest.webmanifest", "art.json", "art-prices.json", "cover/", "cover/index.html", "cover/app.js", "cover/calc.js", "cover/pokemon.json", "cover/manifest.webmanifest"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("poke-lab-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // network first, so a new version shows up on the next open; cache as the offline fallback
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
