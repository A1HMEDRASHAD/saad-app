/* ==========================================================================
   تطبيق «ص» (saad-app) — Service Worker v3.0
   - استراتيجية Network-First لملفات التطبيق لضمان التحديث الفوري عن بُعد
   - استراتيجية Cache-First لمحركات القراءة والخطوط لتشغيل سريع بدون إنترنت
   ========================================================================== */

const SHELL_CACHE = "saad-app-shell-v3";
const RUNTIME_CACHE = "saad-runtime-libs-v3";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json"
];

const CACHEABLE_CDN_HOSTS = [
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // استثناء طلبات Firebase، المصادقة، والجسور السحابية وبث البودكاست
  if (
    url.hostname.includes("googleapis.com") && !url.hostname.includes("fonts.googleapis.com") ||
    url.hostname.includes("firebase") ||
    url.hostname.includes("workers.dev") ||
    url.pathname.includes("/read") ||
    url.pathname.includes("/podcast/")
  ) {
    return;
  }

  // 1. ملفات التطبيق الأساسية: الشبكة أولاً للتحديث الفوري ثم الكاش عند انقطاع الإنترنت
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html")))
    );
    return;
  }

  // 2. الخطوط ومكتبات PDF/EPUB: الكاش أولاً مع تحديث بالخلفية
  if (CACHEABLE_CDN_HOSTS.some((h) => url.hostname.includes(h))) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const netPromise = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === "opaque")) {
              const copy = res.clone();
              caches.open(RUNTIME_CACHE).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || netPromise;
      })
    );
  }
});
