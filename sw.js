/**
 * Saad Service Worker v4.0
 * Network-First للملفات البرمجية لضمان عدم تعليق التحديثات، مع مسح الكاش القديم تلقائياً
 */
const CACHE_NAME = "saad-app-v4.0.0";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./css/v4-ui.css",
  "./js/v4-core.js",
  "./fonts/local-fonts.css",
  "./manifest.json"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // لا نُخزّن استدعاءات Firebase أو Cloudflare Bridge أو الكتب الثقيلة في كاش الـ SW
  if (
    url.hostname.includes("firestore.googleapis.com") ||
    url.hostname.includes("identitytoolkit") ||
    url.hostname.includes("workers.dev") ||
    url.pathname.endsWith(".pdf") ||
    url.pathname.endsWith(".epub") ||
    url.pathname.endsWith(".mp3") ||
    url.pathname.endsWith(".mp4")
  ) {
    return;
  }

  // Network-First لملفات HTML و JS و CSS حتى تصل التحديثات فوراً
  const isCode =
    req.mode === "navigate" ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".css");

  if (isCode) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
    );
    return;
  }

  // Cache-First للخطوط والأيقونات
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
