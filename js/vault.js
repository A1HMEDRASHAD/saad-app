/* ==========================================================================
   وحدة الخزنة المحلية وكاش الصور ومشاركة الملفات (saad-app/js/vault.js) v3.0
   ========================================================================== */

const DB_NAME = "saad_reader_vault_v3";
const DB_VER = 3;
const COVER_CACHE_NAME = "saad-covers-cache-v3";

let dbPromise = null;

export function getNativePlugin(name) {
  return window.Capacitor?.Plugins?.[name] || null;
}

export function isNativeApp() {
  if (window.Capacitor?.isNativePlatform?.()) return true;
  return /SaadNativeApp/i.test(navigator.userAgent || "");
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains("localBooks")) d.createObjectStore("localBooks", { keyPath: "id" });
      if (!d.objectStoreNames.contains("offlineCache")) d.createObjectStore("offlineCache", { keyPath: "id" });
      if (!d.objectStoreNames.contains("podcastCache")) d.createObjectStore("podcastCache", { keyPath: "id" });
      if (!d.objectStoreNames.contains("dlChunks")) d.createObjectStore("dlChunks", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function runStore(storeName, mode, fn) {
  const d = await openDb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(storeName, mode);
    const req = fn(tx.objectStore(storeName));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function sanitizeFileName(name, ext) {
  const clean = String(name || "كتاب")
    .replace(/[\\/:*?"<>|\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72) || "كتاب_ص";
  const cleanExt = String(ext || "pdf").replace(/[^a-z0-9]/gi, "").toLowerCase() || "pdf";
  return clean.toLowerCase().endsWith(`.${cleanExt}`) ? clean : `${clean}.${cleanExt}`;
}

export const Vault = {
  // حفظ كتاب محلي (على قرص الهاتف في الأندرويد، أو IndexedDB كبديل)
  async putLocal(rec) {
    const native = getNativePlugin("SaadNative");
    if (isNativeApp() && native?.saveBase64File && rec.buffer) {
      const ext = rec.format === "epub" ? "epub" : "pdf";
      const relativePath = `local_books/${rec.id}.${ext}`;
      await native.saveBase64File({
        relativePath,
        base64: arrayBufferToBase64(rec.buffer)
      });
      const metaOnly = { ...rec, relativePath };
      delete metaOnly.buffer;
      return runStore("localBooks", "readwrite", (s) => s.put(metaOnly));
    }
    return runStore("localBooks", "readwrite", (s) => s.put(rec));
  },

  getLocal: (id) => runStore("localBooks", "readonly", (s) => s.get(id)),
  getAllLocal: () => runStore("localBooks", "readonly", (s) => s.getAll()),

  async deleteLocal(id) {
    const rec = await this.getLocal(id).catch(() => null);
    if (rec?.relativePath) {
      await getNativePlugin("SaadNative")?.deleteFile?.({ relativePath: rec.relativePath }).catch(() => {});
    }
    return runStore("localBooks", "readwrite", (s) => s.delete(id));
  },

  // قراءة محتوى كتاب (محلي أو أوفلاين) كـ ArrayBuffer بسرعة القرص دون استنزاف الذاكرة
  async readFileBuffer(rec) {
    if (!rec) return null;
    if (rec.buffer) return rec.buffer;
    if (rec.relativePath && isNativeApp()) {
      const native = getNativePlugin("SaadNative");
      const info = await native?.getFileUri?.({ relativePath: rec.relativePath }).catch(() => null);
      if (info?.nativeUri && window.Capacitor?.convertFileSrc) {
        const webUrl = window.Capacitor.convertFileSrc(info.nativeUri);
        const res = await fetch(webUrl);
        if (res.ok) return await res.arrayBuffer();
      }
    }
    return null;
  },

  // حفظ سجل كتاب أوفلاين (بعد اكتمال التحميل القابل للاستئناف)
  async putOffline(rec) {
    const native = getNativePlugin("SaadNative");
    if (isNativeApp() && native?.saveBase64File && rec.buffer && !rec.relativePath) {
      const ext = rec.format === "epub" ? "epub" : "pdf";
      const relativePath = `offline_books/${rec.id}.${ext}`;
      await native.saveBase64File({ relativePath, base64: arrayBufferToBase64(rec.buffer) });
      const metaOnly = { ...rec, relativePath };
      delete metaOnly.buffer;
      return runStore("offlineCache", "readwrite", (s) => s.put(metaOnly));
    }
    return runStore("offlineCache", "readwrite", (s) => s.put(rec));
  },

  getOffline: (id) => runStore("offlineCache", "readonly", (s) => s.get(id)),
  getAllOffline: () => runStore("offlineCache", "readonly", (s) => s.getAll()),

  async deleteOffline(id) {
    const rec = await this.getOffline(id).catch(() => null);
    if (rec?.relativePath) {
      await getNativePlugin("SaadNative")?.deleteFile?.({ relativePath: rec.relativePath }).catch(() => {});
    }
    return runStore("offlineCache", "readwrite", (s) => s.delete(id));
  },

  async clearOffline() {
    const all = await this.getAllOffline().catch(() => []);
    const native = getNativePlugin("SaadNative");
    for (const r of all || []) {
      if (r?.relativePath) await native?.deleteFile?.({ relativePath: r.relativePath }).catch(() => {});
    }
    return runStore("offlineCache", "readwrite", (s) => s.clear());
  },

  // خزنة حلقات البودكاست المنزّلة
  putPodcast: (rec) => runStore("podcastCache", "readwrite", (s) => s.put(rec)),
  getPodcast: (id) => runStore("podcastCache", "readonly", (s) => s.get(id)),
  getAllPodcast: () => runStore("podcastCache", "readonly", (s) => s.getAll()),

  async deletePodcast(id) {
    const rec = await this.getPodcast(id).catch(() => null);
    if (rec?.relativePath) {
      await getNativePlugin("SaadNative")?.deleteFile?.({ relativePath: rec.relativePath }).catch(() => {});
    }
    return runStore("podcastCache", "readwrite", (s) => s.delete(id));
  },

  async clearPodcast() {
    const all = await this.getAllPodcast().catch(() => []);
    const native = getNativePlugin("SaadNative");
    for (const r of all || []) {
      if (r?.relativePath) await native?.deleteFile?.({ relativePath: r.relativePath }).catch(() => {});
    }
    return runStore("podcastCache", "readwrite", (s) => s.clear());
  },

  // تخزين أجزاء التحميل للبديل المتصفحي
  putChunk: (rec) => runStore("dlChunks", "readwrite", (s) => s.put(rec)),
  getAllChunks: () => runStore("dlChunks", "readonly", (s) => s.getAll()),
  deleteChunk: (key) => runStore("dlChunks", "readwrite", (s) => s.delete(key)),

  // مشاركة ملف محلي باسمه المعدّل في «ص» (ممنوع تماماً للكتب السحابية)
  async shareLocalBook(book) {
    if (!book?.isLocal) {
      throw new Error("مشاركة الملف متاحة لملفات جهازك الشخصية فقط.");
    }
    const rec = await this.getLocal(book.id);
    if (!rec) throw new Error("تعذّر العثور على الملف المحلي.");

    const ext = rec.format === "epub" ? "epub" : "pdf";
    const displayName = sanitizeFileName(book.title || rec.title, ext);
    const mimeType = ext === "epub" ? "application/epub+zip" : "application/pdf";
    const native = getNativePlugin("SaadNative");

    if (isNativeApp() && native?.shareFile) {
      let relativePath = rec.relativePath;
      // ترحيل تلقائي إذا كان الملف محفوظاً في النسخة القديمة داخل IndexedDB
      if (!relativePath && rec.buffer) {
        relativePath = `local_books/${rec.id}.${ext}`;
        await native.saveBase64File({
          relativePath,
          base64: arrayBufferToBase64(rec.buffer)
        });
        const upgraded = { ...rec, relativePath };
        delete upgraded.buffer;
        await runStore("localBooks", "readwrite", (s) => s.put(upgraded));
      }
      await native.shareFile({ relativePath, displayName, mimeType });
      return true;
    }

    // بديل للمتصفح عند الاختبار
    const buffer = await this.readFileBuffer(rec);
    if (!buffer) throw new Error("تعذّر تجهيز الملف للمشاركة.");
    const file = new File([buffer], displayName, { type: mimeType });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: book.title });
      return true;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = displayName;
    a.click();
    return true;
  }
};

// ذاكرة كاش قرصية سريعة لأغلفة الكتب وصور البودكاست
export async function warmImageCache(urls = []) {
  if (!("caches" in window) || !navigator.onLine) return;
  try {
    const cache = await caches.open(COVER_CACHE_NAME);
    const unique = Array.from(new Set(urls.filter((u) => typeof u === "string" && u.startsWith("http")))).slice(0, 40);
    for (const url of unique) {
      const hit = await cache.match(url);
      if (!hit) {
        fetch(url, { mode: "no-cors" }).then((r) => cache.put(url, r)).catch(() => {});
      }
    }
  } catch { /* ignore */ }
}
