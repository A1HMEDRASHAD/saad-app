/* ==========================================================================
   دار صفقات كتابية — Service Worker لتطبيق القراءة السحابية (safaqat-app)
   - تخزين هيكل التطبيق + محركات EPUB/PDF + الخطوط العربية للعمل بدون إنترنت
   - استثناء طلبات Firebase والجسر السحابي لضمان حداثة الصلاحيات والمزامنة
   ========================================================================== */

const CACHE_NAME = "safaqat-app-shell-v1";
const RUNTIME_CACHE = "safaqat-app-runtime-v1";

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json"
];

const CACHEABLE_CDNS = [
  "cdn.jsdelivr.net",
  "cdnjs.cloudflare.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

const BYPASS_HOSTS = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebaseinstallations.googleapis.com",
  "accounts.google.com",
  "workers.dev"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // عدم اعتراض طلبات قواعد البيانات والمصادقة وبوابة البث المحمي
  if (BYPASS_HOSTS.some((h) => url.hostname.includes(h))) return;
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // 1. طلبات التنقل (فتح الصفحة): الشبكة أولاً مع رجوع فوري للكاش عند انقطاع النت
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put("./index.html", copy));
          }
          return resp;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  // 2. ملفات التطبيق الأساسية (نفس النطاق): استجابة فورية مع تحديث صامت بالخلفية
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const netFetch = fetch(request)
          .then((resp) => {
            if (resp && resp.ok) {
              const copy = resp.clone();
              caches.open(CACHE_NAME).then((c) => c.put(request, copy));
            }
            return resp;
          })
          .catch(() => cached);
        return cached || netFetch;
      })
    );
    return;
  }

  // 3. مكتبات EPUB/PDF والخطوط العربية من CDN: الكاش أولاً ليعمل القارئ بدون إنترنت
  if (CACHEABLE_CDNS.some((host) => url.hostname.includes(host))) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((resp) => {
          if (resp && (resp.ok || resp.type === "opaque")) {
            const copy = resp.clone();
            caches.open(RUNTIME_CACHE).then((c) => c.put(request, copy));
          }
          return resp;
        });
      })
    );
  }
});
