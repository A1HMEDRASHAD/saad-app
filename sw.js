/**
 * Service Worker لمنصة «ص» الجامعة — v5.1
 * يمسح تلقائياً كاش الإصدارات السابقة ويعتمد Network-First لتحديث الواجهة لحظياً مع دعم الأوفلاين.
 */

const CACHE_NAME = "saad-app-v5-1";

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json",
  "./js/core.js",
  "./js/auth-profiles.js",
  "./js/downloader.js",
  "./js/explore-books.js",
  "./js/tweets-social.js",
  "./js/reader-engine.js",
  "./js/podcast.js",
  "./js/curriculum-edu.js",
  "./js/account-verify.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.headers.has("Range")) return;

  const url = new URL(req.url);
  if (
    url.hostname.includes("workers.dev") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("firebase") ||
    url.hostname.includes("itunes.apple.com") ||
    url.hostname.includes("wiktionary.org") ||
    url.hostname.includes("wikipedia.org")
  ) {
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html")))
    );
  }
});
