/* ==========================================================================
   تطبيق «ص» (saad-app) — Service Worker
   - إقلاع فوري للهيكل الأساسي (App Shell)
   - تخزين صامت لمحركات القراءة (PDF.js + Arabic CMaps + EPUB.js) والخطوط
   - عمل سلس في وضع الأوفلاين دون اعتراض طلبات Firebase الحية
   ========================================================================== */

const SHELL_CACHE = "saad-shell-v1";
const RUNTIME_CACHE = "saad-runtime-v1";

const APP_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json"
];

// النطاقات الثابتة لمحركات القراءة والخطوط (تُخزَّن تلقائياً للفتح الفوري والأوفلاين)
const IMMUTABLE_CDN_HOSTS = [
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

// النطاقات الحية التي لا يجوز تخزينها مؤقتاً
const BYPASS_HOSTS = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebaseinstallations.googleapis.com",
  "www.google-analytics.com"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // تجاوز طلبات قاعدة البيانات والمصادقة الحية وروابط البث المحمي
  if (BYPASS_HOSTS.some((h) => url.hostname.includes(h))) return;
  if (url.pathname.includes("/read")) return;

  // 1. ملفات محركات القراءة والخطوط ومكتبات Firebase الثابتة: Cache-First
  const isImmutableCdn =
    IMMUTABLE_CDN_HOSTS.includes(url.hostname) ||
    (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/"));

  if (isImmutableCdn) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const fresh = await fetch(req);
          if (fresh && (fresh.ok || fresh.type === "opaque")) {
            cache.put(req, fresh.clone());
          }
          return fresh;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // 2. ملفات الهيكل الأساسي للتطبيق: Stale-While-Revalidate (إقلاع فوري + تحديث خلفي)
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((fresh) => {
            if (fresh && fresh.ok) {
              cache.put(req, fresh.clone());
            }
            return fresh;
          })
          .catch(() => null);

        if (cached) return cached;
        const netRes = await networkPromise;
        if (netRes) return netRes;
        if (req.mode === "navigate") {
          return (await cache.match("./index.html")) || Response.error();
        }
        return Response.error();
      })
    );
  }
});
