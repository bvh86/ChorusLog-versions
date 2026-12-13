/* Hors réseau : tous les fichiers sont gardés à l'installation. VERSION = empreinte des fichiers, vérifiée par
   essais/test_telephone.py (une page modifiée sans changer VERSION ne serait jamais reçue par les téléphones). */
const VERSION = "terrain-6be9f547bc6e";
const FICHIERS = ["./", "index.html", "app.css", "app.js", "jsQR.js", "qrcode.js", "leaflet/leaflet.js", "leaflet/leaflet.css", "manifest.webmanifest", "icone-180.png"];

self.addEventListener("install", (e) => e.waitUntil(
  caches.open(VERSION).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((noms) => Promise.all(noms.filter((n) => n.startsWith("terrain-") && n !== VERSION).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
