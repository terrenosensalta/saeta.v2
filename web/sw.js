// Guarda la app para que abra al instante. Los datos en vivo nunca se guardan.
const CACHE = "saeta-v2-7";
const BASE = ["./", "./index.html", "./app.js", "./logo.png", "./icon-192.png", "./manifest.webmanifest", "./barrios.json",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.hostname.endsWith("supabase.co") || u.hostname.includes("openstreetmap")) return;
  if (e.request.mode === "navigate" || u.origin === location.origin) {
    // Primero la red (para tener siempre la última versión); si no hay internet, lo guardado.
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request.mode === "navigate" ? "./" : e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true })));
    return;
  }
  if (u.hostname === "unpkg.com" || u.hostname.startsWith("fonts.")) {
    e.respondWith(caches.match(e.request).then((h) => h || fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
      return r;
    })));
  }
});
// Al tocar la notificación, volver a la app.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => "focus" in x);
    return c ? c.focus() : self.clients.openWindow("./");
  }));
});
