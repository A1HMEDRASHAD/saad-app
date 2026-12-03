/* ==========================================================================
   دار صفقات كتابية — المحرك الكامل لتطبيق القراءة السحابية (safaqat-app)
   - مزامنة حية للهوية والأيقونة والألوان من لوحة التحكم (settings/store)
   - قراءة EPUB و PDF من السحابة (بوابة R2 المحمية) ومن ذاكرة الجهاز (IndexedDB)
   - الخزنة المحلية للعمل بدون إنترنت (Offline Vault)
   - التظليل، الملاحظات، جدار الاقتباسات، ومولد بطاقات الاقتباس (Canvas 1080×1080)
   - البحث الخالي من الحرق («من هذه الشخصية؟»)
   - استوديو الصوتيات: أصوات طبيعة حية بلا موسيقى وبلا انقطاع + مشغل صوتيات الجهاز + مؤقت نوم
   - شهادة إتمام الرواية + التقييم الفوري المباشر إلى المتجر العام
   ========================================================================== */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp,
  increment,
  arrayUnion
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

/* ==========================================================================
   1. الإعدادات التأسيسية والهوية الافتراضية الموحدة
   ========================================================================== */

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAI6_5EC1Z5dRZ0TKAhOv038KrvmjQyogI",
  authDomain: "safaqat-kitabiya.firebaseapp.com",
  projectId: "safaqat-kitabiya",
  storageBucket: "safaqat-kitabiya.firebasestorage.app"
};

const DEFAULT_BRIDGE_URL = "https://safaqat-bridge.a1hmedrashad.workers.dev";
const DEFAULT_STORE_URL = "https://safaqatkitabiya.com";
const PDF_WORKER_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const DEFAULT_THEME = {
  brand: "#8b1a2b",
  accent: "#b88435",
  ink: "#1c1617",
  inkSec: "#5c4f51",
  bg: "#f7f2ee",
  bgAlt: "#ece2dc",
  orb1: "#c98f46",
  orb2: "#8b1a2b",
  orb3: "#e3be9c",
  glassAlpha: 68,
  animatedBg: true
};

const READER_THEMES = {
  ivory:  { bg: "#faf6ef", fg: "#1e1915", link: "#8b1a2b" },
  sepia:  { bg: "#f1e4cd", fg: "#35271a", link: "#7a3b18" },
  sage:   { bg: "#e7efe8", fg: "#1b2b22", link: "#155e44" },
  amoled: { bg: "#070709", fg: "#e2dcd5", link: "#e5a07a" }
};

const HIGHLIGHT_FILLS = {
  amber: "rgba(245, 158, 11, 0.34)",
  rose:  "rgba(225, 29, 72, 0.28)",
  mint:  "rgba(16, 185, 129, 0.30)",
  sky:   "rgba(59, 130, 246, 0.28)"
};

const LS_KEYS = {
  prefs: "sq_app_prefs_v1",
  progress: "sq_app_progress_v1",
  highlights: "sq_app_highlights_v1",
  bookmarks: "sq_app_bookmarks_v1",
  storeCache: "sq_app_store_cache_v1",
  booksCache: "sq_app_books_cache_v1"
};

const DEFAULT_PREFS = {
  displayMode: "shelf",
  showLocalBooks: true,
  appDark: false,
  showTimeEst: false,
  readerTheme: "ivory",
  warmth: 0,
  fontFamily: "Amiri",
  fontSize: 110,
  lineHeight: 1.8
};

const fbApp = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

/* ==========================================================================
   2. الحالة المركزية للتطبيق (State)
   ========================================================================== */

const state = {
  user: null,
  subscription: null,
  isAdminOrStaff: false,
  store: {},
  bridgeUrl: DEFAULT_BRIDGE_URL,
  prefs: loadJsonLS(LS_KEYS.prefs, DEFAULT_PREFS),

  cloudBooks: [],
  localBooks: [],
  offlineIds: new Set(),

  progressMap: loadJsonLS(LS_KEYS.progress, {}),
  highlights: loadJsonLS(LS_KEYS.highlights, []),
  bookmarks: loadJsonLS(LS_KEYS.bookmarks, []),

  activeView: "shelf",
  shelfFilter: "all",
  quotesBookFilter: "all",
  deferredPrompt: null,
  actionConfirmCb: null,
  dynamicManifestBlobUrl: null,

  // حالة القارئ التفاعلي
  reader: {
    open: false,
    focusMode: false,
    book: null,
    format: null, // 'epub' | 'pdf'
    epubBook: null,
    rendition: null,
    toc: [],
    currentCfi: "",
    currentHref: "",
    currentSpineIndex: 0,
    currentChapterTitle: "",
    percent: 0,
    locationsReady: false,

    pdfDoc: null,
    pdfPage: 1,
    pdfTotal: 1,
    pdfScale: 1.15,
    pdfRendering: false,

    pendingSelection: null, // { text, cfiRange }
    pendingNoteHighlight: null,
    sessionStartTime: 0,
    sessionPagesTurned: 0,
    completionShownForId: null
  },

  // حالة بطاقة الاقتباس
  quoteCard: {
    text: "",
    bookTitle: "",
    authorName: "",
    style: "crimson"
  }
};

/* ==========================================================================
   3. أدوات مساعدة عامة
   ========================================================================== */

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function loadJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : structuredClone(fallback);
    return { ...fallback, ...(parsed || {}) };
  } catch {
    return structuredClone(fallback);
  }
}

function saveJsonLS(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // تجاهل امتلاء التخزين المؤقت
  }
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function toMs(val) {
  if (!val) return 0;
  if (typeof val === "number") return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val.toDate === "function") return val.toDate().getTime();
  if (typeof val.seconds === "number") return val.seconds * 1000;
  const parsed = Date.parse(val);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatDateAr(val) {
  const ms = toMs(val);
  if (!ms) return "—";
  try {
    return new Intl.DateTimeFormat("ar-SA", { year: "numeric", month: "short", day: "numeric" }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().split("T")[0];
  }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function showToast(title, msg = "", type = "info", duration = 3800) {
  const container = $("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.innerHTML = `
    <div>
      <div class="toast-title">${escapeHtml(title)}</div>
      ${msg ? `<div class="toast-msg">${escapeHtml(msg)}</div>` : ""}
    </div>
    <button type="button" class="toast-close" aria-label="إغلاق">✕</button>
  `;
  const dismiss = () => {
    el.style.opacity = "0";
    el.style.transform = "translateY(-10px) scale(0.95)";
    el.style.transition = "all 0.2s ease";
    setTimeout(() => el.remove(), 200);
  };
  el.querySelector(".toast-close").addEventListener("click", dismiss);
  container.appendChild(el);
  if (duration > 0) setTimeout(dismiss, duration);
}

function isSubscriptionActive(sub = state.subscription) {
  if (!sub || sub.active !== true) return false;
  if (sub.lifetime === true) return true;
  const expMs = toMs(sub.expiresAt);
  return expMs > Date.now();
}

function canReadBook(book) {
  if (!book) return false;
  if (book.isLocal) return true;
  if (book.freeRead === true) return true;
  if (state.isAdminOrStaff) return true;
  if (state.user && book.authorFree !== false && book.authorEmail) {
    if (normalizeEmail(book.authorEmail) === normalizeEmail(state.user.email)) return true;
  }
  if (isSubscriptionActive()) return true;
  return false;
}

function getAllCombinedBooks() {
  const list = [...state.cloudBooks];
  if (state.prefs.showLocalBooks !== false) {
    list.push(...state.localBooks);
  }
  return list.sort((a, b) => {
    const pA = state.progressMap[a.id]?.updatedAt || 0;
    const pB = state.progressMap[b.id]?.updatedAt || 0;
    if (pA !== pB) return pB - pA;
    return (b.addedAt || b.createdAtMs || 0) - (a.addedAt || a.createdAtMs || 0);
  });
}

function findBookById(bookId) {
  return state.cloudBooks.find((b) => b.id === bookId) || state.localBooks.find((b) => b.id === bookId) || null;
}

/* ==========================================================================
   4. الخزنة المحلية الآمنة (IndexedDB — كتب الجهاز + الخزنة بدون إنترنت)
   ========================================================================== */

const VaultDB = (() => {
  const DB_NAME = "safaqat_reader_vault_v1";
  const DB_VER = 1;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("localBooks")) {
          d.createObjectStore("localBooks", { keyPath: "id" });
        }
        if (!d.objectStoreNames.contains("offlineCache")) {
          d.createObjectStore("offlineCache", { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function run(storeName, mode, fn) {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  return {
    putLocal: (rec) => run("localBooks", "readwrite", (s) => s.put(rec)),
    getLocal: (id) => run("localBooks", "readonly", (s) => s.get(id)),
    getAllLocal: () => run("localBooks", "readonly", (s) => s.getAll()),
    deleteLocal: (id) => run("localBooks", "readwrite", (s) => s.delete(id)),

    putOffline: (rec) => run("offlineCache", "readwrite", (s) => s.put(rec)),
    getOffline: (id) => run("offlineCache", "readonly", (s) => s.get(id)),
    getAllOffline: () => run("offlineCache", "readonly", (s) => s.getAll()),
    deleteOffline: (id) => run("offlineCache", "readwrite", (s) => s.delete(id)),
    clearOffline: () => run("offlineCache", "readwrite", (s) => s.clear())
  };
})();

async function loadVaultIndex() {
  try {
    const [locals, offlines] = await Promise.all([
      VaultDB.getAllLocal(),
      VaultDB.getAllOffline()
    ]);

    state.localBooks = (locals || []).map((rec) => ({
      id: rec.id,
      title: rec.title,
      authorName: rec.authorName || "ملف من جهازك",
      format: rec.format || "epub",
      coverUrl: rec.coverUrl || "",
      size: rec.size || 0,
      addedAt: rec.addedAt || Date.now(),
      summary: `ملف شخصي (${String(rec.format || "epub").toUpperCase()}) محفوظ في خزنة تطبيقك بحجم ${formatBytes(rec.size)}.`,
      isLocal: true
    }));

    state.offlineIds = new Set((offlines || []).map((o) => o.id));
    updateVaultStatsUI(locals || [], offlines || []);
  } catch (err) {
    console.warn("IndexedDB unavailable:", err);
  }
}

function updateVaultStatsUI(locals = [], offlines = []) {
  const el = $("vault-storage-info");
  if (!el) return;
  const totalBytes = [...locals, ...offlines].reduce((sum, x) => sum + (Number(x.size) || 0), 0);
  el.textContent = `المحفوظ على جهازك: ${locals.length} كتاب شخصي · ${offlines.length} كتاب سحابي بدون إنترنت (${formatBytes(totalBytes)}).`;
}

/* ==========================================================================
   5. تطبيق الهوية الموحدة والأيقونة المربعة والـ Dynamic Manifest
   ========================================================================== */

function applyUnifiedBranding() {
  const s = state.store || {};
  const t = { ...DEFAULT_THEME, ...(s.theme || {}) };
  const root = document.documentElement;
  const alphaNum = Math.min(88, Math.max(40, Number(t.glassAlpha) || 68));

  root.style.setProperty("--brand", t.brand);
  root.style.setProperty("--accent", t.accent);
  root.style.setProperty("--orb-1", t.orb1);
  root.style.setProperty("--orb-2", t.orb2);
  root.style.setProperty("--orb-3", t.orb3);
  root.style.setProperty("--glass-alpha", (alphaNum / 100).toFixed(2));
  if (!state.prefs.appDark) {
    root.style.setProperty("--ink-primary", t.ink);
    root.style.setProperty("--ink-secondary", t.inkSec);
    root.style.setProperty("--bg-ivory", t.bg);
    root.style.setProperty("--bg-parchment", t.bgAlt);
  }

  document.body.classList.toggle("app-dark", Boolean(state.prefs.appDark));
  document.body.classList.toggle("no-animated-bg", t.animatedBg === false);

  const logoHeight = Math.min(54, Math.max(32, Number(s.layout?.logoHeight) || 40));
  root.style.setProperty("--logo-height", `${logoHeight}px`);

  const storeName = s.storeName || "دار صفقات كتابية";
  document.title = `${storeName} | تطبيق القراءة السحابية`;
  if ($("topbar-store-name")) $("topbar-store-name").textContent = storeName;
  if ($("loader-brand-name")) $("loader-brand-name").textContent = storeName;

  const logoUrl = String(s.logoUrl || "").trim();
  const logoImg = $("app-logo-img");
  const brandText = $("app-brand-text");
  if (logoImg && brandText) {
    if (logoUrl) {
      logoImg.src = logoUrl;
      logoImg.classList.remove("hidden");
      brandText.classList.add("hidden");
    } else {
      logoImg.classList.add("hidden");
      brandText.classList.remove("hidden");
    }
  }

  // اعتماد الأيقونة المربعة (faviconUrl) من لوحة التحكم كأيقونة للتطبيق والمتصفح وManifest
  const squareIcon = String(s.faviconUrl || s.siteIconUrl || logoUrl).trim();
  if (squareIcon) {
    $("app-favicon")?.setAttribute("href", squareIcon);
    $("app-apple-icon")?.setAttribute("href", squareIcon);
    injectDynamicManifest(storeName, squareIcon, t.brand, t.bg);
  }

  // روابط المتجر العام (للانتقال للاشتراكات أو تصفح الدار)
  const storeUrl = String(s.storeUrl || s.siteUrl || DEFAULT_STORE_URL).replace(/\/+$/, "");
  const subsLink = $("link-goto-store-subs");
  const homeLink = $("link-goto-store-home");
  if (subsLink) {
    subsLink.href = `${storeUrl}/#digital`;
    subsLink.classList.remove("hidden");
  }
  if (homeLink) {
    homeLink.href = storeUrl;
    homeLink.classList.remove("hidden");
  }
}

function injectDynamicManifest(name, iconUrl, themeColor, bgColor) {
  try {
    const startUrl = new URL("./", window.location.href).href;
    const manifestObj = {
      name: `${name} — تطبيق القراءة`,
      short_name: name.slice(0, 16),
      description: "تطبيق القراءة السحابية والمحلية لدار صفقات كتابية",
      start_url: startUrl,
      scope: startUrl,
      display: "standalone",
      orientation: "portrait",
      dir: "rtl",
      lang: "ar",
      theme_color: themeColor || "#8b1a2b",
      background_color: bgColor || "#f7f2ee",
      icons: [
        { src: iconUrl, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: iconUrl, sizes: "512x512", type: "image/png", purpose: "any maskable" }
      ]
    };

    const blob = new Blob([JSON.stringify(manifestObj)], { type: "application/manifest+json" });
    if (state.dynamicManifestBlobUrl) URL.revokeObjectURL(state.dynamicManifestBlobUrl);
    state.dynamicManifestBlobUrl = URL.createObjectURL(blob);
    $("app-manifest-link")?.setAttribute("href", state.dynamicManifestBlobUrl);
  } catch {
    // الاحتفاظ بـ ./manifest.json الثابت
  }
}

/* ==========================================================================
   6. جلب بيانات المتجر والكتب السحابية ومزامنة حساب القارئ
   ========================================================================== */

async function loadCloudCatalog() {
  // تحميل مبدئي فوري من الكاش المحلي في حالة عدم الاتصال
  const cachedStore = loadJsonLS(LS_KEYS.storeCache, null);
  const cachedBooks = loadJsonLS(LS_KEYS.booksCache, []);
  if (cachedStore) {
    state.store = cachedStore;
    applyUnifiedBranding();
  }
  if (cachedBooks.length) {
    state.cloudBooks = cachedBooks;
  }

  if (!navigator.onLine) return;

  try {
    const [storeSnap, internalSnap, productsSnap] = await Promise.all([
      getDoc(doc(db, "settings", "store")).catch(() => null),
      getDoc(doc(db, "settings", "internal")).catch(() => null),
      getDocs(collection(db, "products")).catch(() => null)
    ]);

    if (storeSnap?.exists()) {
      state.store = storeSnap.data();
      saveJsonLS(LS_KEYS.storeCache, state.store);
    }

    if (internalSnap?.exists() && internalSnap.data().bridgeUrl) {
      state.bridgeUrl = String(internalSnap.data().bridgeUrl).trim().replace(/\/+$/, "");
    }

    if (productsSnap) {
      state.cloudBooks = productsSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ...data,
            createdAtMs: toMs(data.createdAt),
            format: String(data.epubKey || "").toLowerCase().endsWith(".pdf") ? "pdf" : "epub",
            isLocal: false
          };
        })
        .filter((p) => p.trashed !== true && p.published !== false && (p.digitalAvailable === true || Boolean(p.epubKey)));

      saveJsonLS(LS_KEYS.booksCache, state.cloudBooks);
    }

    applyUnifiedBranding();
  } catch (err) {
    console.warn("Cloud catalog fetch warning:", err.message);
  }
}

async function syncUserCloudData(user) {
  if (!user || !navigator.onLine) return;
  const email = normalizeEmail(user.email);

  try {
    // التأكد من إنشاء ملف القارئ في users/{uid}
    await setDoc(doc(db, "users", user.uid), {
      name: user.displayName || email.split("@")[0],
      email,
      photoUrl: user.photoURL || "",
      lastAppVisit: serverTimestamp()
    }, { merge: true }).catch(() => {});

    // فحص الاشتراك + فحص هل المستخدم إداري/موظف
    const [subSnap, accessSnap, staffSnap, progSnap, hlSnap, bmSnap, prefSnap] = await Promise.all([
      getDoc(doc(db, "subscriptions", email)).catch(() => null),
      getDoc(doc(db, "settings", "access")).catch(() => null),
      getDoc(doc(db, "staff", email)).catch(() => null),
      getDocs(collection(db, "users", user.uid, "readingProgress")).catch(() => null),
      getDocs(collection(db, "users", user.uid, "highlights")).catch(() => null),
      getDocs(collection(db, "users", user.uid, "bookmarks")).catch(() => null),
      getDoc(doc(db, "users", user.uid, "prefs", "reader")).catch(() => null)
    ]);

    state.subscription = subSnap?.exists() ? subSnap.data() : null;

    const access = accessSnap?.exists() ? accessSnap.data() : {};
    const sysList = [
      "a1hmedrashad@gmail.com",
      "rawialshamal@gmail.com",
      ...(Array.isArray(access.sysadminEmails) ? access.sysadminEmails : []),
      ...(Array.isArray(access.sysadmins) ? access.sysadmins : [])
    ].map(normalizeEmail);
    const ownerEmail = normalizeEmail(access.ownerEmail || "safaqatkitabiya@gmail.com");
    const isStaff = staffSnap?.exists() && staffSnap.data()?.active !== false;
    state.isAdminOrStaff = sysList.includes(email) || email === ownerEmail || Boolean(isStaff);

    // دمج تقدم القراءة السحابي مع المحلي (الأحدث يغلب)
    if (progSnap) {
      progSnap.docs.forEach((d) => {
        const remote = d.data();
        const remoteMs = toMs(remote.updatedAt);
        const local = state.progressMap[d.id];
        if (!local || remoteMs > (local.updatedAt || 0)) {
          state.progressMap[d.id] = {
            ...remote,
            updatedAt: remoteMs || Date.now()
          };
        }
      });
      saveJsonLS(LS_KEYS.progress, state.progressMap);
    }

    // دمج التظليلات والاقتباسات
    if (hlSnap) {
      const map = new Map(state.highlights.map((h) => [h.id, h]));
      hlSnap.docs.forEach((d) => {
        const data = { id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) };
        map.set(d.id, data);
      });
      state.highlights = Array.from(map.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      saveJsonLS(LS_KEYS.highlights, state.highlights);
    }

    // دمج الإشارات المرجعية
    if (bmSnap) {
      const map = new Map(state.bookmarks.map((b) => [b.id, b]));
      bmSnap.docs.forEach((d) => {
        const data = { id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) };
        map.set(d.id, data);
      });
      state.bookmarks = Array.from(map.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      saveJsonLS(LS_KEYS.bookmarks, state.bookmarks);
    }

    // استعادة تفضيلات القراءة السحابية
    if (prefSnap?.exists()) {
      state.prefs = { ...state.prefs, ...prefSnap.data() };
      saveJsonLS(LS_KEYS.prefs, state.prefs);
      applyUnifiedBranding();
      syncPrefsUI();
    }
  } catch (err) {
    console.warn("Cloud sync warning:", err.message);
  }
}

async function persistPrefs() {
  saveJsonLS(LS_KEYS.prefs, state.prefs);
  if (state.user && navigator.onLine) {
    setDoc(doc(db, "users", state.user.uid, "prefs", "reader"), {
      ...state.prefs,
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});
  }
}

async function persistBookProgress(book, data) {
  if (!book) return;
  const payload = {
    bookId: book.id,
    bookTitle: book.title,
    authorName: book.authorName || "",
    isLocal: Boolean(book.isLocal),
    format: book.format || "epub",
    cfi: data.cfi || "",
    page: data.page || 1,
    totalPages: data.totalPages || 1,
    percent: Math.min(100, Math.max(0, Math.round(Number(data.percent) || 0))),
    chapterTitle: data.chapterTitle || "",
    updatedAt: Date.now()
  };

  state.progressMap[book.id] = payload;
  saveJsonLS(LS_KEYS.progress, state.progressMap);

  if (state.user && navigator.onLine && !book.isLocal) {
    setDoc(doc(db, "users", state.user.uid, "readingProgress", book.id), {
      ...payload,
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});
  }
}

/* ==========================================================================
   7. استيراد الكتب من ذاكرة جهاز القارئ (EPUB و PDF)
   ========================================================================== */

async function extractLocalBookMeta(file, buffer) {
  const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
  const cleanTitle = file.name.replace(/\.(epub|pdf)$/i, "").replace(/[_-]+/g, " ").trim() || "كتاب بدون عنوان";
  const meta = { title: cleanTitle, authorName: "ملف من جهازك", coverUrl: "", format: isPdf ? "pdf" : "epub" };

  if (!isPdf && typeof window.ePub === "function") {
    try {
      const book = window.ePub(buffer.slice(0));
      await book.ready;
      const md = await book.loaded.metadata;
      if (md?.title) meta.title = md.title.trim();
      if (md?.creator) meta.authorName = md.creator.trim();

      const coverHref = await book.coverUrl().catch(() => null);
      if (coverHref) {
        const resp = await fetch(coverHref);
        const blob = await resp.blob();
        meta.coverUrl = await blobToDataUrl(blob);
      }
      book.destroy();
    } catch {
      // الاعتماد على اسم الملف
    }
  } else if (isPdf && window.pdfjsLib) {
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
      const pdf = await window.pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;
      const page = await pdf.getPage(1);
      const vp = page.getViewport({ scale: 0.45 });
      const canvas = document.createElement("canvas");
      canvas.width = vp.width;
      canvas.height = vp.height;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
      meta.coverUrl = canvas.toDataURL("image/jpeg", 0.72);
      pdf.destroy();
    } catch {
      // استخدام الغلاف الافتراضي
    }
  }
  return meta;
}

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve(typeof fr.result === "string" ? fr.result : "");
    fr.onerror = () => resolve("");
    fr.readAsDataURL(blob);
  });
}

async function handleImportLocalFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => /\.(epub|pdf)$/i.test(f.name));
  if (!files.length) {
    return showToast("صيغة غير مدعومة", "يرجى اختيار ملفات بصيغة EPUB أو PDF فقط.", "warning");
  }

  let added = 0;
  let lastBook = null;
  for (const file of files) {
    try {
      const buffer = await file.arrayBuffer();
      const meta = await extractLocalBookMeta(file, buffer);
      const id = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const record = {
        id,
        title: meta.title,
        authorName: meta.authorName,
        format: meta.format,
        coverUrl: meta.coverUrl,
        size: file.size,
        addedAt: Date.now(),
        buffer
      };
      await VaultDB.putLocal(record);
      lastBook = { ...record, isLocal: true };
      added += 1;
    } catch (err) {
      showToast("تعذّر استيراد ملف", `${file.name}: ${err.message}`, "error");
    }
  }

  if (added > 0) {
    state.prefs.showLocalBooks = true;
    await persistPrefs();
    syncPrefsUI();
    await loadVaultIndex();
    renderAllViews();
    showToast("تمت الإضافة إلى رفّك", `أُضيف ${added} كتاب إلى خزنة جهازك بنجاح.`, "success");
    if (added === 1 && lastBook) {
      openBookReader(lastBook.id);
    }
  }
}

/* ==========================================================================
   8. العرض الشامل للواجهات (الرفوف/الشبكة، استكمال القراءة، الاقتباسات، الحساب)
   ========================================================================== */

function renderAllViews() {
  renderContinueReading();
  renderShelfView();
  renderQuotesView();
  renderProfileView();
}

function renderContinueReading() {
  const card = $("continue-reading-card");
  const welcome = $("welcome-strip");
  if (!card) return;

  const books = getAllCombinedBooks();
  const entries = Object.values(state.progressMap || {})
    .filter((p) => p && findBookById(p.bookId))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  const latest = entries[0];
  const book = latest ? findBookById(latest.bookId) : null;

  if (book && latest) {
    card.classList.remove("hidden");
    $("continue-title").textContent = book.title;
    $("continue-author").textContent = book.authorName || (book.isLocal ? "ملف من جهازك" : "دار صفقات كتابية");

    const pct = Math.min(100, Math.max(0, Number(latest.percent) || 0));
    $("continue-progress-fill").style.width = `${pct}%`;
    $("continue-progress-label").textContent = pct >= 99
      ? "أتممت قراءة هذا الكتاب بالكامل — مبارك لك!"
      : `قطعت ${pct}% من الرحلة${latest.chapterTitle ? ` · ${latest.chapterTitle}` : ""}`;

    const coverBox = $("continue-cover-box");
    coverBox.innerHTML = book.coverUrl
      ? `<img src="${escapeHtml(book.coverUrl)}" alt="">`
      : `<span>${escapeHtml((book.title || "ص").slice(0, 1))}</span>`;

    $("btn-resume-book").onclick = () => openBookReader(book.id);
    $("btn-continue-info").onclick = () => openBookInfoModal(book.id);
  } else {
    card.classList.add("hidden");
  }

  if (welcome) {
    const hideWelcome = Boolean(state.user) && Boolean(book);
    welcome.classList.toggle("hidden", hideWelcome);
    if ($("btn-welcome-login")) {
      $("btn-welcome-login").classList.toggle("hidden", Boolean(state.user));
    }
    if (state.user) {
      $("welcome-title").textContent = `أهلاً بك، ${state.user.displayName || "قارئنا العزيز"}`;
      $("welcome-sub").textContent = books.length
        ? "اختر كتاباً من الرف بالأسفل أو أضف ملفاتك الشخصية لتبدأ رحلة قراءة هادئة."
        : "ابدأ بإضافة أول كتاب EPUB أو PDF من جهازك أو تصفح إصدارات الدار.";
    }
  }
}

function getFilteredShelfBooks() {
  const all = getAllCombinedBooks();
  const counts = {
    all: all.length,
    dar: state.cloudBooks.length,
    local: state.localBooks.length,
    offline: all.filter((b) => b.isLocal || state.offlineIds.has(b.id)).length,
    free: state.cloudBooks.filter((b) => b.freeRead === true).length
  };

  $("cnt-filter-all").textContent = counts.all;
  $("cnt-filter-dar").textContent = counts.dar;
  $("cnt-filter-local").textContent = counts.local;
  $("cnt-filter-offline").textContent = counts.offline;
  $("cnt-filter-free").textContent = counts.free;
  $("pill-filter-local")?.classList.toggle("hidden", state.prefs.showLocalBooks === false);

  switch (state.shelfFilter) {
    case "dar": return state.cloudBooks;
    case "local": return state.prefs.showLocalBooks === false ? [] : state.localBooks;
    case "offline": return all.filter((b) => b.isLocal || state.offlineIds.has(b.id));
    case "free": return state.cloudBooks.filter((b) => b.freeRead === true);
    default: return all;
  }
}

function buildBookCardHtml(book) {
  const prog = state.progressMap[book.id];
  const pct = prog ? Math.min(100, Math.max(0, Number(prog.percent) || 0)) : 0;
  const accessible = canReadBook(book);
  const isOffline = book.isLocal || state.offlineIds.has(book.id);

  let topChip = "";
  if (book.isLocal) {
    topChip = `<span class="book-mini-chip chip-local">${escapeHtml(String(book.format || "epub").toUpperCase())}</span>`;
  } else if (book.freeRead) {
    topChip = `<span class="book-mini-chip chip-free">مجاني</span>`;
  } else if (!accessible) {
    topChip = `<span class="book-mini-chip chip-lock"><span class="ms-icon">lock</span>للمشتركين</span>`;
  } else {
    topChip = `<span class="book-mini-chip">مفتوح</span>`;
  }

  const offlineChip = isOffline && !book.isLocal
    ? `<span class="book-mini-chip chip-offline" title="محفوظ بدون إنترنت"><span class="ms-icon">offline_pin</span></span>`
    : "";

  const coverHtml = book.coverUrl
    ? `<img src="${escapeHtml(book.coverUrl)}" class="book-cover-img" alt="${escapeHtml(book.title)}" loading="lazy">`
    : `<div class="book-cover-placeholder ${book.isLocal ? "is-local" : ""}">
         <strong>${escapeHtml(book.title)}</strong>
         <span>${escapeHtml(String(book.format || "epub").toUpperCase())}</span>
       </div>`;

  return `
    <article class="book-card" data-open-book-info="${escapeHtml(book.id)}" tabindex="0" role="button">
      <div class="book-cover-wrap">
        ${coverHtml}
        <div class="book-badges-top">${topChip}${offlineChip}</div>
        ${pct > 0 ? `<div class="book-progress-bar"><span style="width:${pct}%"></span></div>` : ""}
      </div>
      <div class="book-info">
        <h4 class="book-title safe-text">${escapeHtml(book.title)}</h4>
        <p class="book-author safe-text">${escapeHtml(book.authorName || (book.isLocal ? "ملف محلي" : "دار صفقات كتابية"))}</p>
      </div>
    </article>`;
}

function getShelfColsCount() {
  const w = window.innerWidth;
  if (w <= 400) return 2;
  if (w <= 820) return 3;
  return 5;
}

function renderShelfView() {
  const container = $("shelf-books-container");
  if (!container) return;

  const list = getFilteredShelfBooks();
  const mode = state.prefs.displayMode === "grid" ? "grid" : "shelf";
  container.className = `books-collection mode-${mode}`;

  $$(".display-btn").forEach((b) => b.classList.toggle("active", b.dataset.displayMode === mode));
  $$(".filter-chip[data-shelf-filter]").forEach((b) => b.classList.toggle("active", b.dataset.shelfFilter === state.shelfFilter));

  if (!list.length) {
    const emptyMsg = state.shelfFilter === "local"
      ? "لم تستورد أي كتاب من جهازك بعد — اضغط زر «استيراد» لإضافة ملفات EPUB أو PDF."
      : state.shelfFilter === "offline"
        ? "لم تحفظ أي كتاب سحابي للقراءة بدون إنترنت بعد."
        : "لا توجد كتب رقمية ظاهرة في هذا القسم حالياً؛ يمكنك إضافة ملفاتك الشخصية من جهازك والبدء بالقراءة فوراً.";
    container.innerHTML = `
      <div class="empty-state">
        <span class="ms-icon" style="font-size:44px;color:var(--brand);opacity:0.55;">menu_book</span>
        <p class="empty-state-title">الرف ينتظر كتابك القادم</p>
        <p class="empty-state-desc">${escapeHtml(emptyMsg)}</p>
        <div class="inline-actions" style="justify-content:center;margin-top:14px;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-empty-import">
            <span class="ms-icon">upload_file</span>
            <span>إضافة كتاب من جهازي</span>
          </button>
        </div>
      </div>`;
    $("btn-empty-import")?.addEventListener("click", () => $("input-import-book")?.click());
    return;
  }

  if (mode === "grid") {
    container.innerHTML = list.map(buildBookCardHtml).join("");
  } else {
    const perRow = getShelfColsCount();
    const rows = [];
    for (let i = 0; i < list.length; i += perRow) {
      const slice = list.slice(i, i + perRow);
      rows.push(`
        <div class="shelf-row">
          <div class="shelf-books-row" style="--shelf-cols:${perRow};">
            ${slice.map(buildBookCardHtml).join("")}
          </div>
          <div class="shelf-plank" aria-hidden="true"></div>
        </div>`);
    }
    container.innerHTML = rows.join("");
  }
}

/* --- جدار الاقتباسات والإشارات المرجعية (My Quote Wall) --- */
function renderQuotesView() {
  $("badge-quotes-count").textContent = state.highlights.length;
  $("badge-bookmarks-count").textContent = state.bookmarks.length;

  // فلاتر أسماء الكتب
  const bookNames = new Map();
  [...state.highlights, ...state.bookmarks].forEach((x) => {
    if (x.bookId && x.bookTitle) bookNames.set(x.bookId, x.bookTitle);
  });

  const filterWrap = $("quotes-book-filter-wrap");
  if (filterWrap) {
    if (bookNames.size > 0) {
      let html = `<button type="button" class="filter-chip ${state.quotesBookFilter === "all" ? "active" : ""}" data-qbook="all">كل الكتب</button>`;
      bookNames.forEach((title, id) => {
        html += `<button type="button" class="filter-chip ${state.quotesBookFilter === id ? "active" : ""}" data-qbook="${escapeHtml(id)}">${escapeHtml(title)}</button>`;
      });
      filterWrap.innerHTML = html;
      filterWrap.classList.remove("hidden");
    } else {
      filterWrap.classList.add("hidden");
    }
  }

  const hlList = state.highlights.filter((h) => state.quotesBookFilter === "all" || h.bookId === state.quotesBookFilter);
  const hlContainer = $("quotes-wall-list");
  if (hlContainer) {
    hlContainer.innerHTML = hlList.length
      ? hlList.map((h) => `
          <article class="quote-wall-card hl-bar-${escapeHtml(h.color || "amber")}">
            <p class="quote-wall-text safe-text">«${escapeHtml(h.text)}»</p>
            ${h.note ? `<div class="quote-wall-note safe-text"><strong>ملاحظتك:</strong> ${escapeHtml(h.note)}</div>` : ""}
            <div class="quote-wall-footer">
              <div>
                <strong>${escapeHtml(h.bookTitle || "كتاب")}</strong>
                <span> · ${escapeHtml(formatDateAr(h.createdAtMs || h.createdAt))}</span>
              </div>
              <div class="inline-actions">
                <button type="button" class="btn btn-soft btn-xs" data-make-quote-card="${escapeHtml(h.id)}">
                  <span class="ms-icon">palette</span>
                  <span>بطاقة</span>
                </button>
                ${findBookById(h.bookId) ? `<button type="button" class="btn btn-ghost btn-xs" data-jump-hl="${escapeHtml(h.id)}">الذهاب للموضع</button>` : ""}
                <button type="button" class="btn btn-danger btn-xs" data-del-hl="${escapeHtml(h.id)}" aria-label="حذف">✕</button>
              </div>
            </div>
          </article>`).join("")
      : `<div class="empty-state">
           <span class="ms-icon" style="font-size:42px;color:var(--brand);opacity:0.5;">format_quote</span>
           <p class="empty-state-title">جدار اقتباساتك فارغ بعد</p>
           <p class="empty-state-desc">أثناء قراءة أي رواية، حدّد بإصبعك أي جملة تعجبك لتظليلها وحفظها هنا وتحويلها إلى بطاقة فنية للمشاركة.</p>
         </div>`;
  }

  const bmList = state.bookmarks.filter((b) => state.quotesBookFilter === "all" || b.bookId === state.quotesBookFilter);
  const bmContainer = $("bookmarks-wall-list");
  if (bmContainer) {
    bmContainer.innerHTML = bmList.length
      ? bmList.map((b) => `
          <article class="bookmark-row">
            <div style="flex:1;min-width:180px;">
              <strong class="safe-text" style="display:block;font-size:0.9rem;">${escapeHtml(b.bookTitle || "كتاب")}</strong>
              <span class="field-hint">${escapeHtml(b.label || `موضع ${b.percent || 0}%`)} · ${escapeHtml(formatDateAr(b.createdAtMs || b.createdAt))}</span>
            </div>
            <div class="inline-actions">
              ${findBookById(b.bookId) ? `<button type="button" class="btn btn-soft btn-xs" data-jump-bm="${escapeHtml(b.id)}">فتح الموضع</button>` : ""}
              <button type="button" class="btn btn-danger btn-xs" data-del-bm="${escapeHtml(b.id)}">حذف</button>
            </div>
          </article>`).join("")
      : `<div class="empty-state">
           <span class="ms-icon" style="font-size:42px;color:var(--brand);opacity:0.5;">bookmark</span>
           <p class="empty-state-title">لا توجد إشارات مرجعية</p>
           <p class="empty-state-desc">اضغط أيقونة الإشارة المرجعية في أعلى شاشة القراءة للعودة لأي صفحة في أي وقت.</p>
         </div>`;
  }
}

/* --- حسابي والإعدادات --- */
function renderProfileView() {
  const guestCard = $("profile-guest-card");
  const memberCard = $("profile-member-card");

  if (state.user) {
    guestCard?.classList.add("hidden");
    memberCard?.classList.remove("hidden");
    $("prof-name").textContent = state.user.displayName || state.user.email.split("@")[0];
    $("prof-email").textContent = state.user.email;

    const av = $("prof-avatar");
    if (state.user.photoURL) {
      av.src = state.user.photoURL;
      av.classList.remove("hidden");
    } else {
      av.classList.add("hidden");
    }

    const badges = [];
    if (state.isAdminOrStaff) badges.push(`<span class="pill-tag pill-accent">فريق الدار</span>`);
    const isAuthor = state.cloudBooks.some((b) => normalizeEmail(b.authorEmail) === normalizeEmail(state.user.email));
    if (isAuthor) badges.push(`<span class="pill-tag pill-info">مؤلف معتمد</span>`);
    if (isSubscriptionActive()) badges.push(`<span class="pill-tag pill-ok">مشترك نشط</span>`);
    $("prof-badges").innerHTML = badges.join("");
  } else {
    guestCard?.classList.remove("hidden");
    memberCard?.classList.add("hidden");
  }

  // الإحصائيات الإيجابية
  const openedCount = Object.keys(state.progressMap || {}).length;
  const finishedCount = Object.values(state.progressMap || {}).filter((p) => (Number(p.percent) || 0) >= 98).length;
  $("stat-books-opened").textContent = openedCount;
  $("stat-books-finished").textContent = finishedCount;
  $("stat-quotes-saved").textContent = state.highlights.length;

  // حالة الاشتراك
  const subPill = $("prof-sub-pill");
  const subDesc = $("prof-sub-desc");
  if (isSubscriptionActive()) {
    subPill.className = "pill-tag pill-ok";
    subPill.textContent = "نشط ✓";
    subDesc.textContent = state.subscription.lifetime
      ? "اشتراكك مفتوح مدى الحياة لجميع إصدارات المكتبة الرقمية."
      : `اشتراكك ساري المفعول حتى ${formatDateAr(state.subscription.expiresAt)}.`;
  } else if (state.isAdminOrStaff) {
    subPill.className = "pill-tag pill-accent";
    subPill.textContent = "صلاحية إدارية";
    subDesc.textContent = "تملك وصولاً مفتوحاً لجميع كتب الدار الرقمية.";
  } else {
    subPill.className = "pill-tag pill-neutral";
    subPill.textContent = "مجاني / محلي";
    subDesc.textContent = "يمكنك قراءة الكتب المجانية وملفات جهازك، أو تفعيل كوبون هدية للاشتراك الكامل.";
  }

  syncPrefsUI();
}

function syncPrefsUI() {
  if ($("toggle-show-local")) $("toggle-show-local").checked = state.prefs.showLocalBooks !== false;
  if ($("toggle-app-dark")) $("toggle-app-dark").checked = Boolean(state.prefs.appDark);
  if ($("toggle-show-time-est")) $("toggle-show-time-est").checked = Boolean(state.prefs.showTimeEst);

  // تفضيلات القارئ داخل لوحة التنسيق
  $$("[data-rtheme]").forEach((b) => b.classList.toggle("active", b.dataset.rtheme === state.prefs.readerTheme));
  $$("[data-rfont]").forEach((b) => b.classList.toggle("active", b.dataset.rfont === state.prefs.fontFamily));
  if ($("slider-warmth")) $("slider-warmth").value = state.prefs.warmth || 0;
  if ($("val-warmth")) $("val-warmth").textContent = `${state.prefs.warmth || 0}%`;
  if ($("slider-font-size")) $("slider-font-size").value = state.prefs.fontSize || 110;
  if ($("val-font-size")) $("val-font-size").textContent = `${state.prefs.fontSize || 110}%`;
  if ($("slider-line-height")) $("slider-line-height").value = state.prefs.lineHeight || 1.8;
  if ($("val-line-height")) $("val-line-height").textContent = String(state.prefs.lineHeight || 1.8);
}

/* ==========================================================================
   9. نافذة تفاصيل الكتاب وبوابة الفتح والتنزيل بدون إنترنت
   ========================================================================== */

function openBookInfoModal(bookId) {
  const book = findBookById(bookId);
  if (!book) return;

  const accessible = canReadBook(book);
  const prog = state.progressMap[book.id];
  const pct = prog ? Math.round(Number(prog.percent) || 0) : 0;
  const isOffline = state.offlineIds.has(book.id);

  $("mbi-header-title").textContent = book.isLocal ? "كتاب من جهازك" : "إصدار رقمي من الدار";
  $("mbi-title").textContent = book.title;
  $("mbi-author").textContent = book.authorName || "دار صفقات كتابية";
  $("mbi-summary").textContent = book.summary || "لا توجد نبذة مضافة لهذا العمل.";

  $("mbi-cover-box").innerHTML = book.coverUrl
    ? `<img src="${escapeHtml(book.coverUrl)}" alt="">`
    : `<span>${escapeHtml((book.title || "ص").slice(0, 1))}</span>`;

  const badges = [];
  badges.push(`<span class="pill-tag pill-neutral">${escapeHtml(String(book.format || "epub").toUpperCase())}</span>`);
  if (book.isLocal) badges.push(`<span class="pill-tag pill-info">ملف محلي</span>`);
  else if (book.freeRead) badges.push(`<span class="pill-tag pill-ok">قراءة مجانية</span>`);
  else if (accessible) badges.push(`<span class="pill-tag pill-ok">متاح لحسابك</span>`);
  else badges.push(`<span class="pill-tag pill-warn">للمشتركين</span>`);
  if (isOffline) badges.push(`<span class="pill-tag pill-accent">محفوظ بدون إنترنت</span>`);
  $("mbi-badges").innerHTML = badges.join("");

  const progEl = $("mbi-progress");
  if (pct > 0) {
    progEl.textContent = `قطعت ${pct}% من قراءة هذا الكتاب`;
    progEl.classList.remove("hidden");
  } else {
    progEl.classList.add("hidden");
  }

  $("mbi-lock-notice").classList.toggle("hidden", accessible);

  const actions = $("mbi-actions");
  actions.innerHTML = "";

  if (accessible) {
    const readBtn = document.createElement("button");
    readBtn.type = "button";
    readBtn.className = "btn btn-primary btn-block";
    readBtn.innerHTML = `<span class="ms-icon">auto_stories</span><span>${pct > 0 ? "استكمال القراءة الآن" : "ابدأ القراءة الآن"}</span>`;
    readBtn.addEventListener("click", () => {
      closeAllModals();
      openBookReader(book.id);
    });
    actions.appendChild(readBtn);

    if (!book.isLocal) {
      const offBtn = document.createElement("button");
      offBtn.type = "button";
      offBtn.className = "btn btn-soft btn-sm";
      offBtn.innerHTML = `<span class="ms-icon">${isOffline ? "offline_pin" : "cloud_download"}</span><span>${isOffline ? "إزالة النسخة المحلية" : "حفظ للقراءة بدون إنترنت"}</span>`;
      offBtn.addEventListener("click", async () => {
        if (isOffline) {
          await VaultDB.deleteOffline(book.id);
          await loadVaultIndex();
          renderShelfView();
          openBookInfoModal(book.id);
          showToast("تمت الإزالة", "أُزيلت النسخة المحفوظة دون إنترنت من جهازك.", "info");
        } else {
          offBtn.disabled = true;
          offBtn.textContent = "جاري التنزيل الآمن...";
          try {
            await downloadBookToOfflineVault(book);
            openBookInfoModal(book.id);
          } catch (err) {
            showToast("تعذّر الحفظ", err.message, "error");
            openBookInfoModal(book.id);
          }
        }
      });
      actions.appendChild(offBtn);
    } else {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.innerHTML = `<span class="ms-icon">delete</span><span>حذف من جهازي</span>`;
      delBtn.addEventListener("click", () => {
        askAction("حذف الكتاب من الرف", `سيُزال «${book.title}» من خزنة التطبيق على جهازك.`, "حذف الآن", async () => {
          await VaultDB.deleteLocal(book.id);
          delete state.progressMap[book.id];
          saveJsonLS(LS_KEYS.progress, state.progressMap);
          await loadVaultIndex();
          renderAllViews();
          showToast("تم الحذف", "", "info");
        }, "delete");
      });
      actions.appendChild(delBtn);
    }
  } else {
    if (!state.user) {
      const loginBtn = document.createElement("button");
      loginBtn.type = "button";
      loginBtn.className = "btn btn-primary btn-block";
      loginBtn.innerHTML = `<span class="ms-icon">login</span><span>سجّل الدخول للتحقق من اشتراكك</span>`;
      loginBtn.addEventListener("click", () => {
        closeAllModals();
        triggerGoogleLogin();
      });
      actions.appendChild(loginBtn);
    }

    const storeUrl = String(state.store?.storeUrl || state.store?.siteUrl || DEFAULT_STORE_URL).replace(/\/+$/, "");
    const subLink = document.createElement("a");
    subLink.href = `${storeUrl}/#digital`;
    subLink.target = "_blank";
    subLink.rel = "noopener noreferrer";
    subLink.className = "btn btn-primary btn-block";
    subLink.innerHTML = `<span class="ms-icon">workspace_premium</span><span>اشترك في المكتبة الرقمية</span>`;
    actions.appendChild(subLink);

    if (book.previewUrl) {
      const prevLink = document.createElement("a");
      prevLink.href = book.previewUrl;
      prevLink.target = "_blank";
      prevLink.rel = "noopener noreferrer";
      prevLink.className = "btn btn-soft btn-sm";
      prevLink.innerHTML = `<span class="ms-icon">visibility</span><span>قراءة العينة المجانية</span>`;
      actions.appendChild(prevLink);
    }
  }

  openModal("modal-book-info");
}

/* ==========================================================================
   10. محرك جلب الكتب المحمية من الجسر السحابي + التخزين في الخزنة المحلية
   ========================================================================== */

async function fetchProtectedBookBuffer(book) {
  // 1. من الكتب المحلية مباشرة
  if (book.isLocal) {
    const rec = await VaultDB.getLocal(book.id);
    if (!rec?.buffer) throw new Error("تعذّر قراءة ملف الكتاب من ذاكرة الجهاز.");
    return { buffer: rec.buffer, format: rec.format || book.format || "epub" };
  }

  // 2. من خزنة القراءة بدون إنترنت أولاً (سرعة فورية وعمل بلا نت)
  const cached = await VaultDB.getOffline(book.id).catch(() => null);
  if (cached?.buffer) {
    return { buffer: cached.buffer, format: cached.format || book.format || "epub" };
  }

  if (!navigator.onLine) {
    throw new Error("أنت غير متصل بالإنترنت، وهذا الكتاب غير محفوظ في خزنة جهازك.");
  }

  // 3. البث الآمن من بوابة /read في الجسر السحابي
  const headers = {};
  if (state.user) {
    const token = await state.user.getIdToken();
    headers["Authorization"] = `Bearer ${token}`;
  }

  const endpoint = `${state.bridgeUrl.replace(/\/+$/, "")}/read?bookId=${encodeURIComponent(book.id)}`;
  const res = await fetch(endpoint, { headers });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `تعذّر فتح الكتاب (رمز ${res.status})`);
  }

  const formatHeader = (res.headers.get("X-Book-Format") || "").toLowerCase();
  const ct = (res.headers.get("Content-Type") || "").toLowerCase();
  const format = formatHeader === "pdf" || ct.includes("pdf") ? "pdf" : "epub";
  const buffer = await res.arrayBuffer();
  return { buffer, format };
}

async function downloadBookToOfflineVault(book) {
  const { buffer, format } = await fetchProtectedBookBuffer(book);
  await VaultDB.putOffline({
    id: book.id,
    format,
    size: buffer.byteLength,
    cachedAt: Date.now(),
    buffer
  });
  await loadVaultIndex();
  renderShelfView();
  showToast("تم الحفظ بدون إنترنت", `يمكنك الآن قراءة «${book.title}» في أي مكان بلا اتصال.`, "success");
}

/* ==========================================================================
   11. محرك القارئ التفاعلي الفاخر (EPUB + PDF + التظليل + البحث بلا حرق)
   ========================================================================== */

function morphDockToReader(isReader) {
  const dock = $("floating-dock");
  const navMode = $("dock-nav-mode");
  const readerMode = $("dock-reader-mode");
  if (!dock || !navMode || !readerMode) return;

  navMode.classList.toggle("hidden", isReader);
  readerMode.classList.toggle("hidden", !isReader);
  dock.classList.remove("is-hidden-focus");
}

function setReaderFocusMode(on) {
  state.reader.focusMode = Boolean(on);
  $("view-reader")?.classList.toggle("focus-mode", state.reader.focusMode);
  $("floating-dock")?.classList.toggle("is-hidden-focus", state.reader.focusMode);
  if (state.reader.focusMode) hideSelectionBar();
}

function applyReaderTypographyAndTheme() {
  const shell = $("view-reader");
  const rTheme = state.prefs.readerTheme || "ivory";
  const tColors = READER_THEMES[rTheme] || READER_THEMES.ivory;
  const warmth = Math.min(60, Math.max(0, Number(state.prefs.warmth) || 0));

  if (shell) shell.dataset.readerTheme = rTheme;
  if ($("reader-warmth-overlay")) {
    $("reader-warmth-overlay").style.backgroundColor = `rgba(255, 166, 62, ${(warmth / 100) * 0.42})`;
  }

  const rend = state.reader.rendition;
  if (rend) {
    rend.themes.default({
      "html, body": {
        direction: "rtl",
        "background-color": `${tColors.bg} !important`,
        color: `${tColors.fg} !important`,
        "font-family": `"${state.prefs.fontFamily || "Amiri"}", "Tajawal", serif !important`,
        "font-size": `${state.prefs.fontSize || 110}% !important`,
        "line-height": `${state.prefs.lineHeight || 1.8} !important`,
        "text-align": "justify",
        padding: "0 6px !important"
      },
      "p, div, span, li, h1, h2, h3, h4": {
        color: `${tColors.fg} !important`,
        "font-family": `"${state.prefs.fontFamily || "Amiri"}", "Tajawal", serif !important`,
        "line-height": `${state.prefs.lineHeight || 1.8} !important`
      },
      "a": { color: `${tColors.link} !important` },
      "img": { "max-width": "100% !important", height: "auto !important" }
    });
  }
}

async function openBookReader(bookId, jumpTarget = null) {
  const book = findBookById(bookId);
  if (!book) return;
  if (!canReadBook(book)) {
    return openBookInfoModal(book.id);
  }

  // تنظيف أي جلسة قراءة سابقة
  destroyActiveReaderEngine();

  state.reader.open = true;
  state.reader.book = book;
  state.reader.focusMode = false;
  state.reader.toc = [];
  state.reader.sessionStartTime = Date.now();
  state.reader.sessionPagesTurned = 0;

  $("app-shell").classList.add("hidden");
  $("view-reader").classList.remove("hidden");
  $("view-reader").classList.remove("focus-mode");
  morphDockToReader(true);

  $("reader-book-title").textContent = book.title;
  $("reader-chapter-label").textContent = book.authorName || "جاري فتح الصفحات...";
  $("reader-loading").classList.remove("hidden");
  $("reader-loading-msg").textContent = "جاري تجهيز صفحات الكتاب...";
  $("epub-viewer").classList.add("hidden");
  $("pdf-viewer").classList.add("hidden");
  hideSelectionBar();

  // زر الحفظ بدون إنترنت يظهر لكتب الدار السحابية فقط
  const offBtn = $("btn-reader-offline-save");
  if (offBtn) {
    offBtn.classList.toggle("hidden", Boolean(book.isLocal));
    const already = state.offlineIds.has(book.id);
    offBtn.classList.toggle("is-active", already);
    offBtn.querySelector(".ms-icon").textContent = already ? "offline_pin" : "cloud_download";
  }

  applyReaderTypographyAndTheme();

  try {
    const { buffer, format } = await fetchProtectedBookBuffer(book);
    state.reader.format = format;

    if (format === "pdf") {
      await initPdfReader(book, buffer, jumpTarget);
    } else {
      await initEpubReader(book, buffer, jumpTarget);
    }

    $("reader-loading").classList.add("hidden");
    updateReaderBookmarkIcon();
  } catch (err) {
    $("reader-loading").classList.add("hidden");
    closeBookReader();
    showToast("تعذّر فتح الكتاب", err.message, "error", 5000);
  }
}

function destroyActiveReaderEngine() {
  try {
    state.reader.rendition?.destroy();
    state.reader.epubBook?.destroy();
  } catch { /* ignore */ }
  try {
    state.reader.pdfDoc?.destroy();
  } catch { /* ignore */ }

  state.reader.rendition = null;
  state.reader.epubBook = null;
  state.reader.pdfDoc = null;
  state.reader.locationsReady = false;
  if ($("epub-viewer")) $("epub-viewer").innerHTML = "";
}

function closeBookReader() {
  destroyActiveReaderEngine();
  state.reader.open = false;
  state.reader.book = null;
  hideSelectionBar();

  $("view-reader").classList.add("hidden");
  $("app-shell").classList.remove("hidden");
  morphDockToReader(false);
  renderAllViews();
}

/* --- 11.1 محرك EPUB المتكامل --- */
async function initEpubReader(book, buffer, jumpTarget) {
  if (typeof window.ePub !== "function") {
    throw new Error("مكتبة قراءة EPUB لم تُحمّل بعد، تأكّد من اتصالك بالإنترنت ثم أعد المحاولة.");
  }

  const viewer = $("epub-viewer");
  viewer.innerHTML = "";
  viewer.classList.remove("hidden");

  const epubBook = window.ePub(buffer.slice(0));
  state.reader.epubBook = epubBook;
  await epubBook.ready;

  const nav = await epubBook.loaded.navigation.catch(() => null);
  state.reader.toc = flattenToc(nav?.toc || []);

  const rendition = epubBook.renderTo(viewer, {
    width: "100%",
    height: "100%",
    spread: "none",
    flow: "paginated",
    allowScriptedContent: false
  });
  state.reader.rendition = rendition;

  applyReaderTypographyAndTheme();

  // حقن خطوط Google Fonts داخل iframe القارئ + السحب اللمسي + النقر في المنتصف لوضع التركيز
  rendition.hooks.content.register((contents) => {
    const docEl = contents.document;
    const head = docEl.head;
    if (head && !docEl.getElementById("sq-reader-fonts")) {
      const link = docEl.createElement("link");
      link.id = "sq-reader-fonts";
      link.rel = "stylesheet";
      link.href = "https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Readex+Pro:wght@400;600&family=Tajawal:wght@400;700&display=swap";
      head.appendChild(link);
    }

    let touchStartX = 0;
    let touchStartY = 0;

    docEl.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }, { passive: true });

    docEl.addEventListener("touchend", (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        // في العربية RTL: السحب لليمين يفتح الصفحة التالية، ولليسار السابقة
        if (dx > 0) readerNextPage();
        else readerPrevPage();
      }
    }, { passive: true });

    docEl.addEventListener("click", (e) => {
      const sel = contents.window.getSelection();
      if (sel && sel.toString().trim().length > 0) return;
      if (e.target.closest("a, button")) return;
      setReaderFocusMode(!state.reader.focusMode);
    });
  });

  // التظليل وتحديد النص داخل الكتاب
  rendition.on("selected", (cfiRange, contents) => {
    const text = contents.window.getSelection()?.toString().trim() || "";
    if (text.length < 2) return;
    state.reader.pendingSelection = { text, cfiRange, contents };
    showSelectionBar();
  });

  // تتبع الانتقال وحفظ التقدم لحظياً
  rendition.on("relocated", (location) => {
    const start = location?.start;
    if (!start) return;

    state.reader.currentCfi = start.cfi || "";
    state.reader.currentHref = start.href || "";
    state.reader.currentSpineIndex = Number(start.index) || 0;
    state.reader.sessionPagesTurned += 1;

    // تحديد عنوان الفصل الحالي
    const chap = state.reader.toc.find((t) => start.href && t.href && start.href.includes(t.href.split("#")[0]));
    state.reader.currentChapterTitle = chap?.label || book.authorName || "";
    $("reader-chapter-label").textContent = state.reader.currentChapterTitle || book.title;

    let pct = 0;
    if (state.reader.locationsReady && epubBook.locations?.length()) {
      pct = Math.round((epubBook.locations.percentageFromCfi(start.cfi) || 0) * 100);
    } else if (typeof start.percentage === "number") {
      pct = Math.round(start.percentage * 100);
    } else if (epubBook.spine?.items?.length) {
      pct = Math.round(((state.reader.currentSpineIndex + 1) / epubBook.spine.items.length) * 100);
    }

    state.reader.percent = Math.min(100, Math.max(0, pct));
    updateReaderProgressUI();
    updateReaderBookmarkIcon();

    persistBookProgress(book, {
      cfi: state.reader.currentCfi,
      percent: state.reader.percent,
      chapterTitle: state.reader.currentChapterTitle
    });

    if (state.reader.percent >= 98 && state.reader.completionShownForId !== book.id && state.reader.sessionPagesTurned > 1) {
      state.reader.completionShownForId = book.id;
      openCompletionModal(book);
    }
  });

  // فتح آخر موضع محفوظ أو الموضع المطلوب
  const savedCfi = jumpTarget?.cfi || state.progressMap[book.id]?.cfi || undefined;
  await rendition.display(savedCfi);

  // إعادة رسم التظليلات المحفوظة لهذا الكتاب
  applySavedEpubHighlights(book.id);

  // توليد فهرس المواقع في الخلفية لحساب النسبة المئوية وشريط التمرير بدقة
  epubBook.locations.generate(1200).then(() => {
    state.reader.locationsReady = true;
    if (state.reader.currentCfi) {
      const p = Math.round((epubBook.locations.percentageFromCfi(state.reader.currentCfi) || 0) * 100);
      state.reader.percent = Math.min(100, Math.max(0, p));
      updateReaderProgressUI();
    }
  }).catch(() => {});
}

function flattenToc(items, out = [], depth = 0) {
  for (const item of items || []) {
    out.push({ label: String(item.label || "").trim(), href: item.href || "", depth });
    if (Array.isArray(item.subitems) && item.subitems.length) {
      flattenToc(item.subitems, out, depth + 1);
    }
  }
  return out;
}

function applySavedEpubHighlights(bookId) {
  const rend = state.reader.rendition;
  if (!rend) return;
  state.highlights
    .filter((h) => h.bookId === bookId && h.cfiRange)
    .forEach((h) => {
      try {
        rend.annotations.highlight(
          h.cfiRange,
          { id: h.id },
          () => openQuoteCardModal(h.text, state.reader.book),
          "sq-hl",
          { fill: HIGHLIGHT_FILLS[h.color] || HIGHLIGHT_FILLS.amber, "fill-opacity": "0.55" }
        );
      } catch { /* ignore */ }
    });
}

/* --- 11.2 محرك PDF التفاعلي --- */
async function initPdfReader(book, buffer, jumpTarget) {
  if (!window.pdfjsLib) {
    throw new Error("مكتبة قراءة PDF لم تُحمّل بعد، تأكّد من اتصالك بالإنترنت ثم أعد المحاولة.");
  }

  window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
  $("pdf-viewer").classList.remove("hidden");

  const pdfDoc = await window.pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;
  state.reader.pdfDoc = pdfDoc;
  state.reader.pdfTotal = pdfDoc.numPages || 1;
  state.reader.pdfScale = window.innerWidth < 600 ? 0.95 : 1.25;

  // فهرس فصول PDF (إن وُجد) أو صفحات مرقّمة
  const outline = await pdfDoc.getOutline().catch(() => null);
  if (Array.isArray(outline) && outline.length) {
    state.reader.toc = outline.map((o, idx) => ({ label: o.title || `فصل ${idx + 1}`, dest: o.dest, pageNum: idx + 1 }));
  } else {
    state.reader.toc = [];
  }

  const savedPage = Number(jumpTarget?.page || state.progressMap[book.id]?.page || 1);
  state.reader.pdfPage = Math.min(state.reader.pdfTotal, Math.max(1, savedPage));

  await renderCurrentPdfPage();
}

async function renderCurrentPdfPage() {
  const r = state.reader;
  if (!r.pdfDoc || r.pdfRendering) return;
  r.pdfRendering = true;

  try {
    const page = await r.pdfDoc.getPage(r.pdfPage);
    const canvas = $("pdf-canvas");
    const ctx = canvas.getContext("2d");

    const baseVp = page.getViewport({ scale: 1 });
    const availW = Math.min(window.innerWidth - 28, 860);
    const fitScale = (availW / baseVp.width) * r.pdfScale;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale: fitScale * dpr });

    canvas.width = vp.width;
    canvas.height = vp.height;
    canvas.style.width = `${vp.width / dpr}px`;
    canvas.style.height = `${vp.height / dpr}px`;

    await page.render({ canvasContext: ctx, viewport: vp }).promise;

    r.percent = Math.round((r.pdfPage / r.pdfTotal) * 100);
    r.currentChapterTitle = `صفحة ${r.pdfPage} من ${r.pdfTotal}`;
    $("reader-chapter-label").textContent = r.currentChapterTitle;
    $("pdf-zoom-label").textContent = `${Math.round(r.pdfScale * 100)}%`;

    updateReaderProgressUI();
    updateReaderBookmarkIcon();

    persistBookProgress(r.book, {
      page: r.pdfPage,
      totalPages: r.pdfTotal,
      percent: r.percent,
      chapterTitle: r.currentChapterTitle
    });

    if (r.pdfPage === r.pdfTotal && r.pdfTotal > 2 && r.completionShownForId !== r.book.id && r.sessionPagesTurned > 0) {
      r.completionShownForId = r.book.id;
      openCompletionModal(r.book);
    }
  } finally {
    r.pdfRendering = false;
  }
}

function readerNextPage() {
  const r = state.reader;
  if (!r.open) return;
  if (r.format === "pdf") {
    if (r.pdfPage < r.pdfTotal) {
      r.pdfPage += 1;
      r.sessionPagesTurned += 1;
      renderCurrentPdfPage();
    }
  } else {
    r.rendition?.next();
  }
}

function readerPrevPage() {
  const r = state.reader;
  if (!r.open) return;
  if (r.format === "pdf") {
    if (r.pdfPage > 1) {
      r.pdfPage -= 1;
      r.sessionPagesTurned += 1;
      renderCurrentPdfPage();
    }
  } else {
    r.rendition?.prev();
  }
}

function updateReaderProgressUI() {
  const r = state.reader;
  const pct = Math.min(100, Math.max(0, Number(r.percent) || 0));
  $("reader-scrubber").value = pct;

  if (r.format === "pdf") {
    $("reader-achievement-text").textContent = `أنجزت ${pct}% من الرحلة · صفحة ${r.pdfPage} من ${r.pdfTotal}`;
  } else {
    $("reader-achievement-text").textContent = pct >= 99
      ? "وصلت إلى ختام الرحلة — 100%"
      : `قطعت ${pct}% من الرحلة`;
  }

  // تقدير الوقت الهادئ (مخفي افتراضياً — يظهر فقط إذا فعّله القارئ بنفسه من الإعدادات)
  const timeEl = $("reader-time-estimate");
  if (timeEl) {
    if (state.prefs.showTimeEst && pct < 99) {
      const elapsedMin = Math.max(0.5, (Date.now() - r.sessionStartTime) / 60000);
      const pagesPerMin = Math.max(0.35, Math.min(2.5, (r.sessionPagesTurned || 1) / elapsedMin));
      const remainingUnits = r.format === "pdf" ? (r.pdfTotal - r.pdfPage) : Math.max(1, Math.round((100 - pct) * 1.4));
      const estMins = Math.max(1, Math.round(remainingUnits / pagesPerMin));
      timeEl.textContent = `~${estMins} د متبقية (وفق سرعتك الهادئة)`;
      timeEl.classList.remove("hidden");
    } else {
      timeEl.classList.add("hidden");
    }
  }
}

/* ==========================================================================
   12. التظليل، الملاحظات، الإشارات المرجعية، والبحث الخالي من الحرق
   ========================================================================== */

function showSelectionBar() {
  $("reader-selection-bar")?.classList.remove("hidden");
}

function hideSelectionBar() {
  $("reader-selection-bar")?.classList.add("hidden");
  state.reader.pendingSelection = null;
}

async function saveHighlight(color = "amber", note = "") {
  const sel = state.reader.pendingSelection;
  const book = state.reader.book;
  if (!sel || !book) return;

  const id = `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const item = {
    id,
    bookId: book.id,
    bookTitle: book.title,
    authorName: book.authorName || "",
    text: sel.text.slice(0, 600),
    color,
    note: note.trim(),
    cfiRange: sel.cfiRange || "",
    page: state.reader.format === "pdf" ? state.reader.pdfPage : null,
    createdAtMs: Date.now()
  };

  state.highlights.unshift(item);
  saveJsonLS(LS_KEYS.highlights, state.highlights);

  if (state.reader.rendition && item.cfiRange) {
    try {
      state.reader.rendition.annotations.highlight(
        item.cfiRange,
        { id: item.id },
        () => openQuoteCardModal(item.text, book),
        "sq-hl",
        { fill: HIGHLIGHT_FILLS[color] || HIGHLIGHT_FILLS.amber, "fill-opacity": "0.55" }
      );
    } catch { /* ignore */ }
  }

  sel.contents?.window?.getSelection()?.removeAllRanges();
  hideSelectionBar();

  if (state.user && navigator.onLine) {
    setDoc(doc(db, "users", state.user.uid, "highlights", id), {
      ...item,
      createdAt: serverTimestamp()
    }).catch(() => {});
  }

  showToast("تم حفظ الاقتباس", "أُضيف إلى جدار اقتباساتك في التطبيق.", "success", 2400);
}

async function toggleCurrentBookmark() {
  const r = state.reader;
  if (!r.book) return;

  const existingIdx = state.bookmarks.findIndex((b) =>
    b.bookId === r.book.id &&
    (r.format === "pdf" ? b.page === r.pdfPage : b.cfi === r.currentCfi)
  );

  if (existingIdx >= 0) {
    const removed = state.bookmarks.splice(existingIdx, 1)[0];
    saveJsonLS(LS_KEYS.bookmarks, state.bookmarks);
    if (state.user && navigator.onLine) {
      deleteDoc(doc(db, "users", state.user.uid, "bookmarks", removed.id)).catch(() => {});
    }
    updateReaderBookmarkIcon();
    showToast("أُزيلت الإشارة المرجعية", "", "info", 2000);
    return;
  }

  const id = `bm_${Date.now().toString(36)}`;
  const bm = {
    id,
    bookId: r.book.id,
    bookTitle: r.book.title,
    format: r.format,
    cfi: r.currentCfi || "",
    page: r.format === "pdf" ? r.pdfPage : null,
    percent: r.percent,
    label: r.currentChapterTitle || `موضع ${r.percent}%`,
    createdAtMs: Date.now()
  };

  state.bookmarks.unshift(bm);
  saveJsonLS(LS_KEYS.bookmarks, state.bookmarks);

  if (state.user && navigator.onLine) {
    setDoc(doc(db, "users", state.user.uid, "bookmarks", id), {
      ...bm,
      createdAt: serverTimestamp()
    }).catch(() => {});
  }

  updateReaderBookmarkIcon();
  showToast("حُفظت الإشارة المرجعية", bm.label, "success", 2200);
}

function updateReaderBookmarkIcon() {
  const btn = $("btn-reader-bookmark-top");
  const r = state.reader;
  if (!btn || !r.book) return;
  const saved = state.bookmarks.some((b) =>
    b.bookId === r.book.id &&
    (r.format === "pdf" ? b.page === r.pdfPage : b.cfi && b.cfi === r.currentCfi)
  );
  btn.classList.toggle("is-active", saved);
  btn.querySelector(".ms-icon").textContent = saved ? "bookmark" : "bookmark_border";
}

/* --- البحث الخالي من الحرق («من هذه الشخصية؟») --- */
async function runAntiSpoilerSearch(queryText) {
  const q = String(queryText || "").trim();
  const resContainer = $("reader-search-results");
  const statusEl = $("reader-search-status");
  if (!q || !state.reader.book) return;

  const antiSpoiler = $("toggle-anti-spoiler")?.checked !== false;
  statusEl.textContent = "جاري البحث داخل الصفحات...";
  resContainer.innerHTML = "";

  const matches = [];
  const r = state.reader;

  try {
    if (r.format === "epub" && r.epubBook) {
      const items = r.epubBook.spine?.spineItems || [];
      const limitIdx = antiSpoiler ? Math.min(items.length - 1, r.currentSpineIndex) : items.length - 1;

      for (let i = 0; i <= limitIdx; i++) {
        const item = items[i];
        await item.load(r.epubBook.load.bind(r.epubBook));
        const found = await item.find(q);
        found.forEach((f) => {
          matches.push({
            excerpt: f.excerpt || q,
            cfi: f.cfi,
            label: `الفصل ${i + 1}`
          });
        });
        item.unload();
        if (matches.length >= 40) break;
      }
    } else if (r.format === "pdf" && r.pdfDoc) {
      const limitPage = antiSpoiler ? r.pdfPage : r.pdfTotal;
      const lowerQ = q.toLowerCase();
      for (let p = 1; p <= limitPage; p++) {
        const page = await r.pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const fullText = content.items.map((it) => it.str).join(" ");
        const idx = fullText.toLowerCase().indexOf(lowerQ);
        if (idx >= 0) {
          const start = Math.max(0, idx - 45);
          const end = Math.min(fullText.length, idx + q.length + 65);
          matches.push({
            excerpt: `...${fullText.slice(start, end)}...`,
            page: p,
            label: `صفحة ${p}`
          });
        }
        if (matches.length >= 40) break;
      }
    }
  } catch (err) {
    statusEl.textContent = `تعذّر إتمام البحث: ${err.message}`;
    return;
  }

  statusEl.textContent = matches.length
    ? `تم العثور على ${matches.length} نتيجة${antiSpoiler ? " (ضمن الفصول التي قرأتها فقط — بلا حرق للأحداث)" : " في كامل الكتاب"}.`
    : `لم يُعثر على «${q}»${antiSpoiler ? " في الفصول التي قرأتها حتى الآن." : " في هذا الكتاب."}`;

  const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  resContainer.innerHTML = matches.map((m, idx) => `
    <button type="button" class="toc-item" data-search-jump="${idx}">
      <strong>${escapeHtml(m.label)}</strong>
      <span class="toc-item-sub">${escapeHtml(m.excerpt).replace(re, "<mark>$1</mark>")}</span>
    </button>`).join("");

  $$("[data-search-jump]", resContainer).forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = matches[Number(btn.dataset.searchJump)];
      if (!target) return;
      closeAllModals();
      if (target.cfi) r.rendition?.display(target.cfi);
      else if (target.page) {
        r.pdfPage = target.page;
        renderCurrentPdfPage();
      }
    });
  });
}

/* ==========================================================================
   13. استوديو الصوتيات الهادئة (أصوات طبيعة بلا موسيقى + صوتيات الجهاز + مؤقت نوم)
   ========================================================================== */

const AudioStudio = (() => {
  let ctx = null;
  const natureNodes = { rain: null, wind: null, fire: null };
  const natureVols = { rain: 0.45, wind: 0.40, fire: 0.50 };

  const player = new Audio();
  player.volume = 0.75;
  let playlist = []; // { name, url }
  let trackIdx = -1;
  let loopTrack = false;

  let sleepEndTime = 0;
  let sleepInterval = null;

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  // توليد ضوضاء وردية/بنية متدفقة لا نهائياً (بدون أي نقطة قطع أو تكرار مسموع)
  function createSeamlessNoiseNode(audioCtx, type = "pink") {
    const bufferSize = 4096;
    const node = audioCtx.createScriptProcessor(bufferSize, 1, 1);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lastOut = 0;

    node.onaudioprocess = (e) => {
      const out = e.outputBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        if (type === "brown") {
          out[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = out[i];
          out[i] *= 3.2;
        } else {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
          b6 = white * 0.115926;
        }
      }
    };
    return node;
  }

  function startNature(kind) {
    const ac = ensureContext();
    const masterGain = ac.createGain();
    masterGain.gain.setValueAtTime(0.0001, ac.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(Math.max(0.01, natureVols[kind] * 0.65), ac.currentTime + 0.8);
    masterGain.connect(ac.destination);

    const disposers = [];

    if (kind === "rain") {
      // مطر هادئ متواصل: ضوضاء وردية مرشّحة بترددات دافئة + تموج لطيف
      const noise = createSeamlessNoiseNode(ac, "pink");
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1450;
      const hp = ac.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 260;

      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.12;
      const lfoGain = ac.createGain();
      lfoGain.gain.value = 280;
      lfo.connect(lfoGain).connect(lp.frequency);
      lfo.start();

      noise.connect(hp).connect(lp).connect(masterGain);
      disposers.push(() => { noise.disconnect(); lfo.stop(); });
    } else if (kind === "wind") {
      // حفيف ريح انسيابي: مرشح تمرير نطاقي يعلو ويهبط بنعومة طبيعية
      const noise = createSeamlessNoiseNode(ac, "brown");
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 420;
      bp.Q.value = 2.4;

      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.09;
      const lfoGain = ac.createGain();
      lfoGain.gain.value = 210;
      lfo.connect(lfoGain).connect(bp.frequency);
      lfo.start();

      noise.connect(bp).connect(masterGain);
      disposers.push(() => { noise.disconnect(); lfo.stop(); });
    } else if (kind === "fire") {
      // موقد نار دافئ: همهمة لهب منخفضة + طقطقات عشوائية حقيقية غير متكررة
      const rumble = createSeamlessNoiseNode(ac, "brown");
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 190;
      rumble.connect(lp).connect(masterGain);

      const crackleNode = ac.createScriptProcessor(4096, 1, 1);
      crackleNode.onaudioprocess = (e) => {
        const out = e.outputBuffer.getChannelData(0);
        for (let i = 0; i < out.length; i++) {
          out[i] = Math.random() < 0.00045 ? (Math.random() * 2 - 1) * 0.9 : 0;
        }
      };
      const crackleFilter = ac.createBiquadFilter();
      crackleFilter.type = "bandpass";
      crackleFilter.frequency.value = 1800;
      crackleFilter.Q.value = 1.6;
      crackleNode.connect(crackleFilter).connect(masterGain);

      disposers.push(() => { rumble.disconnect(); crackleNode.disconnect(); });
    }

    natureNodes[kind] = { masterGain, disposers };
    syncAudioIndicators();
  }

  function stopNature(kind) {
    const entry = natureNodes[kind];
    if (!entry) return;
    try {
      if (ctx) {
        entry.masterGain.gain.cancelScheduledValues(ctx.currentTime);
        entry.masterGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      }
      setTimeout(() => {
        entry.disposers.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
        try { entry.masterGain.disconnect(); } catch { /* ignore */ }
      }, 360);
    } catch { /* ignore */ }
    natureNodes[kind] = null;
    syncAudioIndicators();
  }

  function toggleNature(kind) {
    if (natureNodes[kind]) stopNature(kind);
    else startNature(kind);
  }

  function setNatureVolume(kind, val0to100) {
    natureVols[kind] = Math.min(1, Math.max(0, Number(val0to100) / 100));
    const entry = natureNodes[kind];
    if (entry && ctx) {
      entry.masterGain.gain.setTargetAtTime(Math.max(0.001, natureVols[kind] * 0.65), ctx.currentTime, 0.06);
    }
  }

  function stopAllNature() {
    ["rain", "wind", "fire"].forEach(stopNature);
  }

  /* --- مشغّل صوتيات جهاز القارئ --- */
  function addLocalTracks(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg|aac)$/i.test(f.name));
    if (!files.length) return showToast("لم تُضف ملفات صوتية", "اختر ملفات MP3 أو M4A أو WAV من جهازك.", "warning");
    files.forEach((f) => {
      playlist.push({ name: f.name.replace(/\.[^.]+$/, ""), url: URL.createObjectURL(f) });
    });
    renderPlaylistUI();
    if (trackIdx < 0) playTrackAt(0);
    showToast("تمت إضافة الصوتيات", `أُضيف ${files.length} مقطع إلى المشغّل.`, "success", 2200);
  }

  function playTrackAt(idx) {
    if (!playlist.length) return;
    trackIdx = ((idx % playlist.length) + playlist.length) % playlist.length;
    const item = playlist[trackIdx];
    player.src = item.url;
    player.loop = loopTrack;
    player.play().catch(() => {});
    $("dp-track-title").textContent = item.name;
    $("dp-track-sub").textContent = `مقطع ${trackIdx + 1} من ${playlist.length}`;
    renderPlaylistUI();
    syncAudioIndicators();
  }

  function togglePlayPause() {
    if (!playlist.length) return $("input-import-audio")?.click();
    if (trackIdx < 0) return playTrackAt(0);
    if (player.paused) player.play().catch(() => {});
    else player.pause();
    syncAudioIndicators();
  }

  function renderPlaylistUI() {
    const el = $("dp-playlist");
    if (!el) return;
    el.innerHTML = playlist.map((t, i) => `
      <button type="button" class="dp-track-item ${i === trackIdx ? "active" : ""}" data-dp-idx="${i}">
        <span class="safe-text">${escapeHtml(t.name)}</span>
        <span class="ms-icon" style="font-size:18px;">${i === trackIdx && !player.paused ? "graphic_eq" : "play_arrow"}</span>
      </button>`).join("");
    $$("[data-dp-idx]", el).forEach((b) => {
      b.addEventListener("click", () => playTrackAt(Number(b.dataset.dpIdx)));
    });
  }

  function setSleepTimer(minutes) {
    clearInterval(sleepInterval);
    sleepInterval = null;
    const badge = $("sleep-timer-countdown");
    $$(".sleep-pill").forEach((b) => b.classList.toggle("active", Number(b.dataset.sleepMin) === minutes));

    if (!minutes || minutes <= 0) {
      sleepEndTime = 0;
      badge?.classList.add("hidden");
      return;
    }

    sleepEndTime = Date.now() + minutes * 60000;
    badge?.classList.remove("hidden");
    const tick = () => {
      const rem = Math.max(0, Math.floor((sleepEndTime - Date.now()) / 1000));
      if (badge) badge.textContent = formatClock(rem);
      if (rem <= 0) {
        clearInterval(sleepInterval);
        sleepInterval = null;
        stopAllNature();
        player.pause();
        badge?.classList.add("hidden");
        $$(".sleep-pill").forEach((b) => b.classList.toggle("active", Number(b.dataset.sleepMin) === 0));
        syncAudioIndicators();
        showToast("انتهى مؤقت النوم", "أُوقفت الصوتيات بهدوء — ليلة سعيدة.", "info");
      }
    };
    tick();
    sleepInterval = setInterval(tick, 1000);
  }

  function isAnythingPlaying() {
    return Boolean(natureNodes.rain || natureNodes.wind || natureNodes.fire || !player.paused);
  }

  function syncAudioIndicators() {
    ["rain", "wind", "fire"].forEach((k) => {
      const on = Boolean(natureNodes[k]);
      document.querySelector(`[data-nature-card="${k}"]`)?.classList.toggle("is-playing", on);
      const st = $(`status-nature-${k}`);
      if (st) {
        st.textContent = on ? "يعمل الآن" : "متوقف";
        st.className = `pill-tag ${on ? "pill-ok" : "pill-neutral"}`;
      }
    });

    const playingDevice = !player.paused && playlist.length > 0;
    if ($("dp-play-icon")) $("dp-play-icon").textContent = playingDevice ? "pause" : "play_arrow";
    $("dp-disc-icon")?.classList.toggle("spinning", playingDevice);

    const any = isAnythingPlaying();
    $("btn-topbar-audio-active")?.classList.toggle("hidden", !any);
    $("btn-reader-audio-top")?.classList.toggle("is-active", any);
    $("btn-tool-audio")?.classList.toggle("active", any);
  }

  player.addEventListener("timeupdate", () => {
    if (!Number.isFinite(player.duration) || player.duration <= 0) return;
    $("dp-cur-time").textContent = formatClock(player.currentTime);
    $("dp-dur-time").textContent = formatClock(player.duration);
    $("dp-seek-bar").value = Math.round((player.currentTime / player.duration) * 100);
  });
  player.addEventListener("play", () => { syncAudioIndicators(); renderPlaylistUI(); });
  player.addEventListener("pause", () => { syncAudioIndicators(); renderPlaylistUI(); });
  player.addEventListener("ended", () => {
    if (!loopTrack && playlist.length > 1) playTrackAt(trackIdx + 1);
    else syncAudioIndicators();
  });

  return {
    toggleNature,
    setNatureVolume,
    stopAllNature,
    addLocalTracks,
    togglePlayPause,
    next: () => playTrackAt(trackIdx + 1),
    prev: () => playTrackAt(trackIdx - 1),
    seekPercent: (pct) => {
      if (Number.isFinite(player.duration) && player.duration > 0) {
        player.currentTime = (Number(pct) / 100) * player.duration;
      }
    },
    setDeviceVolume: (v) => { player.volume = Math.min(1, Math.max(0, Number(v) / 100)); },
    toggleLoop: () => {
      loopTrack = !loopTrack;
      player.loop = loopTrack;
      $("btn-dp-loop")?.classList.toggle("audio-pulse-btn", loopTrack);
      showToast(loopTrack ? "تم تفعيل تكرار المقطع" : "تم إيقاف التكرار", "", "info", 1600);
    },
    setSleepTimer
  };
})();

/* ==========================================================================
   14. مولّد بطاقة الاقتباس الفنية (Canvas 1080×1080) وشهادة الإتمام
   ========================================================================== */

const QUOTE_STYLES = {
  crimson: { bg1: "#701322", bg2: "#3b0a12", fg: "#fffaf2", accent: "#e2b262", sub: "rgba(255,250,242,0.78)" },
  ivory:   { bg1: "#faf4ea", bg2: "#ebdfd0", fg: "#231a16", accent: "#8b1a2b", sub: "#66554b" },
  sage:    { bg1: "#1c3d32", bg2: "#0f241d", fg: "#f4f8f5", accent: "#d8b46c", sub: "rgba(244,248,245,0.76)" },
  night:   { bg1: "#141218", bg2: "#08070a", fg: "#f4ede4", accent: "#d9a54c", sub: "rgba(244,237,228,0.72)" }
};

function drawQuoteCardCanvas() {
  const canvas = $("quote-card-canvas");
  if (!canvas) return;
  const c = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  const st = QUOTE_STYLES[state.quoteCard.style] || QUOTE_STYLES.crimson;

  // خلفية متدرجة فخمة
  const grad = c.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, st.bg1);
  grad.addColorStop(1, st.bg2);
  c.fillStyle = grad;
  c.fillRect(0, 0, W, H);

  // إطار داخلي أنيق
  c.strokeStyle = st.accent;
  c.globalAlpha = 0.45;
  c.lineWidth = 3;
  c.strokeRect(52, 52, W - 104, H - 104);
  c.globalAlpha = 1;

  // علامة اقتباس كبيرة
  c.fillStyle = st.accent;
  c.font = '700 130px "Amiri", serif';
  c.textAlign = "center";
  c.fillText("“", W / 2, 220);

  // نص الاقتباس مع التفاف ذكي
  const rawText = String($("quote-card-text")?.value || state.quoteCard.text || "").trim();
  const fontSize = rawText.length > 220 ? 38 : rawText.length > 120 ? 46 : 54;
  c.fillStyle = st.fg;
  c.font = `700 ${fontSize}px "Amiri", "Tajawal", serif`;
  c.direction = "rtl";

  const words = rawText.split(/\s+/);
  const lines = [];
  let current = "";
  const maxW = W - 190;
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (c.measureText(test).width > maxW && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);

  const lineH = fontSize * 1.65;
  const visibleLines = lines.slice(0, 8);
  const startY = Math.max(290, (H - visibleLines.length * lineH) / 2 + 20);
  visibleLines.forEach((ln, idx) => {
    c.fillText(ln, W / 2, startY + idx * lineH);
  });

  // خط فاصل ذهبي
  c.fillStyle = st.accent;
  c.fillRect(W / 2 - 70, H - 220, 140, 3);

  // اسم الكتاب والمؤلف + توقيع الدار
  c.fillStyle = st.fg;
  c.font = '700 34px "Tajawal", sans-serif';
  c.fillText(state.quoteCard.bookTitle || "دار صفقات كتابية", W / 2, H - 165);

  c.fillStyle = st.sub;
  c.font = '500 26px "Readex Pro", "Tajawal", sans-serif';
  const footerLine = [state.quoteCard.authorName, state.store?.storeName || "دار صفقات كتابية"].filter(Boolean).join("  ·  ");
  c.fillText(footerLine, W / 2, H - 116);
}

function openQuoteCardModal(text, book) {
  state.quoteCard.text = String(text || "").trim();
  state.quoteCard.bookTitle = book?.title || "";
  state.quoteCard.authorName = book?.authorName || "";
  $("quote-card-text").value = state.quoteCard.text;
  openModal("modal-quote-card");
  setTimeout(drawQuoteCardCanvas, 40);
}

/* --- شهادة الإتمام + التقييم الفوري للمتجر العام --- */
function openCompletionModal(book) {
  $("comp-book-title").textContent = `أتممتَ قراءة «${book.title}»`;
  $("comp-book-author").textContent = book.authorName ? `تأليف: ${book.authorName}` : "إنجاز قرائي رائع!";
  $("comp-rating-val").value = "5";
  $("comp-comment-input").value = "";
  $$("[data-cstar]").forEach((b) => b.classList.add("active"));

  // إظهار نموذج التقييم المباشر لكتب الدار فقط للمسجلين
  const reviewForm = $("form-completion-review");
  if (reviewForm) {
    reviewForm.classList.toggle("hidden", Boolean(book.isLocal) || !state.user);
  }

  $("btn-share-certificate").onclick = () => {
    closeAllModals();
    openQuoteCardModal(`أتممتُ بحمد الله قراءة «${book.title}» عبر تطبيق ${state.store?.storeName || "دار صفقات كتابية"}`, book);
  };

  openModal("modal-completion");
}

/* ==========================================================================
   15. النوافذ المنبثقة، التنقل، البحث المنسدل، والمصادقة
   ========================================================================== */

function openModal(id) {
  const backdrop = $("modal-backdrop");
  if (!backdrop) return;
  $$(".modal-dialog", backdrop).forEach((d) => d.classList.add("hidden"));
  const dialog = $(id);
  if (!dialog) return;
  backdrop.classList.remove("hidden");
  backdrop.setAttribute("aria-hidden", "false");
  dialog.classList.remove("hidden");
}

function closeAllModals() {
  const backdrop = $("modal-backdrop");
  if (!backdrop) return;
  $$(".modal-dialog", backdrop).forEach((d) => d.classList.add("hidden"));
  backdrop.classList.add("hidden");
  backdrop.setAttribute("aria-hidden", "true");
  state.actionConfirmCb = null;
}

function askAction(title, msg, primaryLabel, onConfirm, icon = "help") {
  $("action-title").textContent = title;
  $("action-msg").textContent = msg;
  $("action-icon-name").textContent = icon;
  $("btn-action-primary").textContent = primaryLabel;
  state.actionConfirmCb = onConfirm;
  openModal("modal-action");
}

function switchMainView(viewName) {
  state.activeView = viewName;
  $$(".view-section").forEach((s) => s.classList.toggle("active", s.id === `view-${viewName}`));

  const dockBtns = $$(".dock-btn");
  let activeIdx = 0;
  dockBtns.forEach((b, idx) => {
    const isAct = b.dataset.dockView === viewName;
    b.classList.toggle("active", isAct);
    if (isAct) activeIdx = idx;
  });

  const indicator = $("dock-indicator");
  if (indicator) {
    indicator.style.transform = `translateX(${-activeIdx * 100}%)`;
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openInlineSearch() {
  const drawer = $("inline-search-drawer");
  if (!drawer) return;
  const willOpen = drawer.classList.contains("hidden");
  drawer.classList.toggle("hidden", !willOpen);
  $("btn-toggle-search")?.setAttribute("aria-expanded", String(willOpen));
  if (willOpen) {
    $("inline-search-input")?.focus();
  }
}

function renderInlineSearchResults(queryText) {
  const q = String(queryText || "").trim().toLowerCase();
  const resEl = $("inline-search-results");
  $("inline-search-clear")?.classList.toggle("hidden", !q);
  if (!q) {
    resEl.classList.add("hidden");
    resEl.innerHTML = "";
    return;
  }

  const bookMatches = getAllCombinedBooks().filter((b) =>
    `${b.title || ""} ${b.authorName || ""} ${b.summary || ""}`.toLowerCase().includes(q)
  ).slice(0, 6);

  const hlMatches = state.highlights.filter((h) =>
    `${h.text || ""} ${h.note || ""} ${h.bookTitle || ""}`.toLowerCase().includes(q)
  ).slice(0, 4);

  let html = "";
  bookMatches.forEach((b) => {
    html += `
      <button type="button" class="search-res-item" data-sres-book="${escapeHtml(b.id)}">
        ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" class="search-res-thumb" alt="">` : `<div class="search-res-thumb" style="display:flex;align-items:center;justify-content:center;color:var(--brand);font-weight:800;">${escapeHtml((b.title || "ص").slice(0, 1))}</div>`}
        <div style="flex:1;min-width:0;">
          <strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(b.title)}</strong>
          <span class="field-hint">${escapeHtml(b.authorName || (b.isLocal ? "ملف محلي" : "دار صفقات كتابية"))}</span>
        </div>
        <span class="pill-tag pill-neutral">${b.isLocal ? "محلي" : "الدار"}</span>
      </button>`;
  });

  hlMatches.forEach((h) => {
    html += `
      <button type="button" class="search-res-item" data-sres-hl="${escapeHtml(h.id)}">
        <span class="ms-icon" style="color:var(--accent);">format_quote</span>
        <div style="flex:1;min-width:0;">
          <strong class="safe-text" style="display:block;font-size:0.82rem;">«${escapeHtml(h.text.slice(0, 85))}»</strong>
          <span class="field-hint">${escapeHtml(h.bookTitle || "")}</span>
        </div>
      </button>`;
  });

  resEl.innerHTML = html || `<p class="field-hint" style="padding:8px;text-align:center;">لا توجد نتائج مطابقة لـ «${escapeHtml(queryText)}».</p>`;
  resEl.classList.remove("hidden");
}

function openTocModal() {
  const r = state.reader;
  if (!r.book) return;

  // 1. الفصول
  const chapEl = $("toc-chapters-list");
  if (r.toc.length) {
    chapEl.innerHTML = r.toc.map((t, idx) => `
      <button type="button" class="toc-item" data-toc-idx="${idx}" style="padding-right:${13 + (t.depth || 0) * 14}px;">
        <strong class="safe-text">${escapeHtml(t.label || `فصل ${idx + 1}`)}</strong>
      </button>`).join("");
  } else if (r.format === "pdf") {
    let html = "";
    for (let p = 1; p <= Math.min(r.pdfTotal, 300); p++) {
      html += `<button type="button" class="toc-item" data-toc-pdf-page="${p}"><strong>صفحة ${p}</strong></button>`;
    }
    chapEl.innerHTML = html;
  } else {
    chapEl.innerHTML = `<p class="field-hint" style="text-align:center;padding:18px;">لا يحتوي هذا الكتاب على فهرس فصول مدمج.</p>`;
  }

  // 2. إشارات هذا الكتاب
  const bms = state.bookmarks.filter((b) => b.bookId === r.book.id);
  $("toc-bookmarks-list").innerHTML = bms.length
    ? bms.map((b) => `
        <button type="button" class="toc-item" data-jump-bm="${escapeHtml(b.id)}">
          <strong>${escapeHtml(b.label)}</strong>
          <span class="toc-item-sub">${escapeHtml(formatDateAr(b.createdAtMs || b.createdAt))}</span>
        </button>`).join("")
    : `<p class="field-hint" style="text-align:center;padding:18px;">لا توجد إشارات مرجعية محفوظة لهذا الكتاب بعد.</p>`;

  // 3. تظليلات هذا الكتاب
  const hls = state.highlights.filter((h) => h.bookId === r.book.id);
  $("toc-highlights-list").innerHTML = hls.length
    ? hls.map((h) => `
        <button type="button" class="toc-item" data-jump-hl="${escapeHtml(h.id)}">
          <strong class="safe-text">«${escapeHtml(h.text.slice(0, 120))}»</strong>
          ${h.note ? `<span class="toc-item-sub safe-text">${escapeHtml(h.note)}</span>` : ""}
        </button>`).join("")
    : `<p class="field-hint" style="text-align:center;padding:18px;">لا توجد تظليلات محفوظة لهذا الكتاب بعد.</p>`;

  openModal("modal-toc");
}

async function triggerGoogleLogin() {
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, googleProvider);
    } else if (err.code !== "auth/popup-closed-by-user") {
      showToast("تعذّر تسجيل الدخول", err.message, "error");
    }
  }
}

/* --- تفعيل كوبون الهدية من داخل التطبيق --- */
async function handleRedeemGiftCoupon(e) {
  e.preventDefault();
  if (!state.user) {
    showToast("سجّل الدخول أولاً", "يرجى تسجيل الدخول بحساب Google لتفعيل كوبون الهدية على حسابك.", "warning");
    return triggerGoogleLogin();
  }

  const code = $("app-coupon-input").value.trim().toUpperCase();
  if (!code) return;

  try {
    const cSnap = await getDoc(doc(db, "coupons", code));
    if (!cSnap.exists()) return showToast("الكوبون غير صحيح", "تأكد من كتابة الرمز بشكل سليم.", "error");
    const c = cSnap.data();

    if (c.active === false) return showToast("الكوبون متوقف", "هذا الكوبون لم يعد فعّالاً.", "error");
    if (c.expiresAt && toMs(c.expiresAt) < Date.now()) return showToast("انتهت الصلاحية", "انتهت صلاحية هذا الكوبون.", "error");
    if ((c.usedCount || 0) >= (c.maxUses || 1)) return showToast("اكتمل الحد الأقصى", "تم استنفاد عدد استخدامات هذا الكوبون.", "error");
    if (c.type !== "free_sub") return showToast("كوبون خصم متجر", "هذا الكوبون مخصص للخصم عند الشراء من المتجر العام.", "info");

    const email = normalizeEmail(state.user.email);
    const days = Math.min(365, Math.max(1, Number(c.subDays) || 30));
    const currentExp = isSubscriptionActive() ? toMs(state.subscription.expiresAt) : Date.now();
    const newExp = new Date(Math.max(Date.now(), currentExp) + days * 86400000);

    await setDoc(doc(db, "subscriptions", email), {
      email,
      active: true,
      lifetime: false,
      expiresAt: Timestamp.fromDate(newExp),
      note: `تفعيل فوري بكوبون الهدية: ${code}`,
      updatedAt: serverTimestamp()
    });

    await updateDoc(doc(db, "coupons", code), {
      usedCount: increment(1),
      usedBy: arrayUnion(email)
    });

    $("app-coupon-input").value = "";
    await syncUserCloudData(state.user);
    renderAllViews();
    showToast("مبارك لك!", `تم تفعيل اشتراكك في المكتبة الرقمية لمدة ${days} يوماً بنجاح.`, "success", 5000);
  } catch (err) {
    showToast("تعذّر التفعيل", err.message, "error");
  }
}

/* ==========================================================================
   16. ربط جميع الأحداث والتفاعلات
   ========================================================================== */

function bindEvents() {
  // الدخول والخروج
  $("btn-welcome-login")?.addEventListener("click", triggerGoogleLogin);
  $("btn-profile-google-login")?.addEventListener("click", triggerGoogleLogin);
  $("btn-profile-logout")?.addEventListener("click", async () => {
    await signOut(auth);
    showToast("تم تسجيل الخروج", "تبقى ملفات جهازك متاحة لك دائماً.", "info");
  });

  // استيراد الكتب من الجهاز
  const triggerBookImport = () => $("input-import-book")?.click();
  $("btn-topbar-import")?.addEventListener("click", triggerBookImport);
  $("btn-welcome-import")?.addEventListener("click", triggerBookImport);
  $("btn-banner-import")?.addEventListener("click", triggerBookImport);
  $("btn-dock-import")?.addEventListener("click", triggerBookImport);
  $("input-import-book")?.addEventListener("change", (e) => {
    handleImportLocalFiles(e.target.files);
    e.target.value = "";
  });

  // التنقل بالشريط السفلي العائم الذكي
  $$("[data-dock-view]").forEach((btn) => {
    btn.addEventListener("click", () => switchMainView(btn.dataset.dockView));
  });
  $$("[data-nav-view]").forEach((btn) => {
    btn.addEventListener("click", () => switchMainView(btn.dataset.navView));
  });

  // البحث المنسدل
  $("btn-toggle-search")?.addEventListener("click", openInlineSearch);
  $("inline-search-close")?.addEventListener("click", () => {
    $("inline-search-drawer").classList.add("hidden");
    $("btn-toggle-search")?.setAttribute("aria-expanded", "false");
  });
  $("inline-search-input")?.addEventListener("input", (e) => renderInlineSearchResults(e.target.value));
  $("inline-search-clear")?.addEventListener("click", () => {
    $("inline-search-input").value = "";
    renderInlineSearchResults("");
    $("inline-search-input").focus();
  });

  // فلاتر الرف وتبديل الرفوف / الشبكة
  $$("[data-shelf-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.shelfFilter = btn.dataset.shelfFilter;
      renderShelfView();
    });
  });

  $$("[data-display-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.prefs.displayMode = btn.dataset.displayMode;
      persistPrefs();
      renderShelfView();
    });
  });

  window.addEventListener("resize", () => {
    if (state.activeView === "shelf" && state.prefs.displayMode === "shelf" && !state.reader.open) {
      renderShelfView();
    }
  });

  // تبويبات جدار الاقتباسات
  $$("[data-quotes-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.quotesTab;
      $$("[data-quotes-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      $("quotes-panel-highlights").classList.toggle("active", tab === "highlights");
      $("quotes-panel-bookmarks").classList.toggle("active", tab === "bookmarks");
    });
  });

  // إعدادات التطبيق من صفحة حسابي
  $("toggle-show-local")?.addEventListener("change", (e) => {
    state.prefs.showLocalBooks = e.target.checked;
    if (!e.target.checked && state.shelfFilter === "local") state.shelfFilter = "all";
    persistPrefs();
    renderShelfView();
  });

  $("toggle-app-dark")?.addEventListener("change", (e) => {
    state.prefs.appDark = e.target.checked;
    persistPrefs();
    applyUnifiedBranding();
  });

  $("toggle-show-time-est")?.addEventListener("change", (e) => {
    state.prefs.showTimeEst = e.target.checked;
    persistPrefs();
    if (state.reader.open) updateReaderProgressUI();
  });

  $("form-app-redeem-coupon")?.addEventListener("submit", handleRedeemGiftCoupon);

  $("btn-clear-offline-cache")?.addEventListener("click", () => {
    askAction("تنظيف الكتب المنزّلة", "سيتم حذف النسخ المخزنة بدون إنترنت من كتب الدار فقط (ولن تُحذف ملفات جهازك الشخصية).", "تنظيف الآن", async () => {
      await VaultDB.clearOffline();
      await loadVaultIndex();
      renderShelfView();
      showToast("تم التنظيف", "أصبحت مساحة الخزنة السحابية فارغة.", "success");
    }, "cleaning_services");
  });

  /* === أحداث واجهة القارئ === */
  $("btn-reader-close")?.addEventListener("click", closeBookReader);
  $("btn-page-next")?.addEventListener("click", readerNextPage);
  $("btn-page-prev")?.addEventListener("click", readerPrevPage);
  $("btn-reader-bookmark-top")?.addEventListener("click", toggleCurrentBookmark);

  $("btn-reader-offline-save")?.addEventListener("click", async () => {
    const b = state.reader.book;
    if (!b || b.isLocal) return;
    if (state.offlineIds.has(b.id)) {
      return showToast("محفوظ بالفعل", "هذا الكتاب جاهز للقراءة بدون إنترنت في خزنتك.", "info");
    }
    try {
      await downloadBookToOfflineVault(b);
      $("btn-reader-offline-save").classList.add("is-active");
      $("btn-reader-offline-save").querySelector(".ms-icon").textContent = "offline_pin";
    } catch (err) {
      showToast("تعذّر الحفظ", err.message, "error");
    }
  });

  // النقر على منتصف PDF لتبديل وضع التركيز
  $("pdf-viewer")?.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    setReaderFocusMode(!state.reader.focusMode);
  });

  $("btn-pdf-zoom-in")?.addEventListener("click", () => {
    state.reader.pdfScale = Math.min(2.4, +(state.reader.pdfScale + 0.15).toFixed(2));
    renderCurrentPdfPage();
  });
  $("btn-pdf-zoom-out")?.addEventListener("click", () => {
    state.reader.pdfScale = Math.max(0.6, +(state.reader.pdfScale - 0.15).toFixed(2));
    renderCurrentPdfPage();
  });

  // شريط التمرير السفلي للقارئ
  $("reader-scrubber")?.addEventListener("change", (e) => {
    const pct = Number(e.target.value) || 0;
    const r = state.reader;
    if (r.format === "pdf") {
      r.pdfPage = Math.max(1, Math.min(r.pdfTotal, Math.round((pct / 100) * r.pdfTotal) || 1));
      renderCurrentPdfPage();
    } else if (r.epubBook && r.locationsReady) {
      const cfi = r.epubBook.locations.cfiFromPercentage(pct / 100);
      if (cfi) r.rendition?.display(cfi);
    }
  });

  // أدوات الشريط السفلي الذكي داخل القارئ
  $("btn-tool-toc")?.addEventListener("click", openTocModal);
  $("btn-tool-theme")?.addEventListener("click", () => openModal("modal-reader-theme"));
  $("btn-tool-search")?.addEventListener("click", () => {
    openModal("modal-reader-search");
    $("reader-search-input")?.focus();
  });
  $("btn-tool-audio")?.addEventListener("click", () => openModal("modal-audio-studio"));
  $("btn-reader-audio-top")?.addEventListener("click", () => openModal("modal-audio-studio"));
  $("btn-topbar-audio-active")?.addEventListener("click", () => openModal("modal-audio-studio"));
  $("btn-tool-focus")?.addEventListener("click", () => setReaderFocusMode(true));

  // شريط التحديد العائم (التظليل، الملاحظة، بطاقة الاقتباس، من هذه الشخصية؟)
  $$("[data-hl-color]").forEach((btn) => {
    btn.addEventListener("click", () => saveHighlight(btn.dataset.hlColor));
  });

  $("btn-sel-note")?.addEventListener("click", () => {
    const sel = state.reader.pendingSelection;
    if (!sel) return;
    $("note-quote-preview").textContent = `«${sel.text}»`;
    $("note-text-input").value = "";
    openModal("modal-note");
    $("note-text-input").focus();
  });

  $("form-note")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const note = $("note-text-input").value.trim();
    await saveHighlight("amber", note);
    closeAllModals();
  });

  $("btn-sel-quote-card")?.addEventListener("click", () => {
    const sel = state.reader.pendingSelection;
    if (!sel) return;
    const text = sel.text;
    const book = state.reader.book;
    hideSelectionBar();
    openQuoteCardModal(text, book);
  });

  $("btn-sel-who")?.addEventListener("click", () => {
    const sel = state.reader.pendingSelection;
    if (!sel) return;
    const term = sel.text.split(/\s+/).slice(0, 4).join(" ");
    hideSelectionBar();
    $("reader-search-input").value = term;
    $("toggle-anti-spoiler").checked = true;
    openModal("modal-reader-search");
    runAntiSpoilerSearch(term);
  });

  $("btn-sel-close")?.addEventListener("click", hideSelectionBar);

  // لوحة تنسيق القراءة (4 بيئات ورقية + دفء الورق + الخطوط)
  $$("[data-rtheme]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.prefs.readerTheme = btn.dataset.rtheme;
      syncPrefsUI();
      applyReaderTypographyAndTheme();
      persistPrefs();
    });
  });

  $$("[data-rfont]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.prefs.fontFamily = btn.dataset.rfont;
      syncPrefsUI();
      applyReaderTypographyAndTheme();
      persistPrefs();
    });
  });

  $("slider-warmth")?.addEventListener("input", (e) => {
    state.prefs.warmth = Number(e.target.value) || 0;
    $("val-warmth").textContent = `${state.prefs.warmth}%`;
    applyReaderTypographyAndTheme();
  });
  $("slider-warmth")?.addEventListener("change", persistPrefs);

  $("slider-font-size")?.addEventListener("input", (e) => {
    state.prefs.fontSize = Number(e.target.value) || 110;
    $("val-font-size").textContent = `${state.prefs.fontSize}%`;
    applyReaderTypographyAndTheme();
  });
  $("slider-font-size")?.addEventListener("change", persistPrefs);

  $("slider-line-height")?.addEventListener("input", (e) => {
    state.prefs.lineHeight = Number(e.target.value) || 1.8;
    $("val-line-height").textContent = String(state.prefs.lineHeight);
    applyReaderTypographyAndTheme();
  });
  $("slider-line-height")?.addEventListener("change", persistPrefs);

  // تبويبات نافذة الفهرس
  $$("[data-toc-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.tocTab;
      $$("[data-toc-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      $("toc-panel-chapters").classList.toggle("active", t === "chapters");
      $("toc-panel-bookmarks").classList.toggle("active", t === "bookmarks");
      $("toc-panel-highlights").classList.toggle("active", t === "highlights");
    });
  });

  // البحث الخالي من الحرق
  $("form-reader-search")?.addEventListener("submit", (e) => {
    e.preventDefault();
    runAntiSpoilerSearch($("reader-search-input").value);
  });

  /* === استوديو الصوتيات === */
  $$("[data-audio-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.audioTab;
      $$("[data-audio-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      $("audio-panel-nature").classList.toggle("active", tab === "nature");
      $("audio-panel-device").classList.toggle("active", tab === "device");
    });
  });

  $$("[data-nature-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => AudioStudio.toggleNature(btn.dataset.natureToggle));
  });
  $$("[data-nature-vol]").forEach((inp) => {
    inp.addEventListener("input", (e) => AudioStudio.setNatureVolume(inp.dataset.natureVol, e.target.value));
  });
  $("btn-stop-all-nature")?.addEventListener("click", () => AudioStudio.stopAllNature());

  $("btn-pick-audio-files")?.addEventListener("click", () => $("input-import-audio")?.click());
  $("input-import-audio")?.addEventListener("change", (e) => {
    AudioStudio.addLocalTracks(e.target.files);
    e.target.value = "";
  });
  $("btn-dp-play")?.addEventListener("click", () => AudioStudio.togglePlayPause());
  $("btn-dp-next")?.addEventListener("click", () => AudioStudio.next());
  $("btn-dp-prev")?.addEventListener("click", () => AudioStudio.prev());
  $("btn-dp-loop")?.addEventListener("click", () => AudioStudio.toggleLoop());
  $("dp-seek-bar")?.addEventListener("input", (e) => AudioStudio.seekPercent(e.target.value));
  $("dp-vol-bar")?.addEventListener("input", (e) => AudioStudio.setDeviceVolume(e.target.value));

  $$("[data-sleep-min]").forEach((btn) => {
    btn.addEventListener("click", () => AudioStudio.setSleepTimer(Number(btn.dataset.sleepMin)));
  });

  /* === مولّد بطاقة الاقتباس === */
  $("quote-card-text")?.addEventListener("input", drawQuoteCardCanvas);
  $$("[data-qstyle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.quoteCard.style = btn.dataset.qstyle;
      $$("[data-qstyle]").forEach((b) => b.classList.toggle("active", b === btn));
      drawQuoteCardCanvas();
    });
  });

  $("btn-download-quote")?.addEventListener("click", () => {
    const canvas = $("quote-card-canvas");
    const link = document.createElement("a");
    link.download = `safaqat-quote-${Date.now()}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("تم حفظ البطاقة", "أصبحت بطاقة الاقتباس محفوظة في معرض صورك.", "success");
  });

  $("btn-share-quote")?.addEventListener("click", () => {
    const canvas = $("quote-card-canvas");
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], "safaqat-quote.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: state.quoteCard.bookTitle }).catch(() => {});
      } else {
        $("btn-download-quote")?.click();
      }
    }, "image/png");
  });

  /* === التقييم الفوري عند إتمام الرواية === */
  $$("[data-cstar]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = Number(btn.dataset.cstar) || 5;
      $("comp-rating-val").value = String(val);
      $$("[data-cstar]").forEach((b) => b.classList.toggle("active", Number(b.dataset.cstar) <= val));
    });
  });

  $("form-completion-review")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const book = state.reader.book;
    if (!book || book.isLocal || !state.user) return;
    const comment = $("comp-comment-input").value.trim();
    if (comment.length < 3) return showToast("اكتب انطباعك", "أضف جملة قصيرة حول رأيك في الكتاب.", "warning");

    const rating = Number($("comp-rating-val").value) || 5;
    const reviewId = `${book.id}_${state.user.uid}`;
    try {
      await setDoc(doc(db, "reviews", reviewId), {
        productId: book.id,
        productTitle: book.title,
        userId: state.user.uid,
        userName: state.user.displayName || state.user.email.split("@")[0],
        userEmail: normalizeEmail(state.user.email),
        rating,
        comment,
        quote: "",
        hidden: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      closeAllModals();
      showToast("شكراً لتقييمك!", "تم نشر رأيك مباشرة في صفحة الكتاب بمتجر الدار.", "success");
    } catch (err) {
      showToast("تعذّر الإرسال", err.message, "error");
    }
  });

  // أزرار التأكيد والإغلاق
  $("btn-action-primary")?.addEventListener("click", async () => {
    const cb = state.actionConfirmCb;
    closeAllModals();
    if (cb) await cb();
  });
  $("btn-action-secondary")?.addEventListener("click", closeAllModals);
  $$(".modal-close").forEach((b) => b.addEventListener("click", closeAllModals));
  $("modal-backdrop")?.addEventListener("click", (e) => {
    if (e.target === $("modal-backdrop")) closeAllModals();
  });

  // اختصارات لوحة المفاتيح داخل القارئ
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return closeAllModals();
    if (!state.reader.open) return;
    if (!$("modal-backdrop").classList.contains("hidden")) return;
    if (e.key === "ArrowLeft") readerNextPage();
    else if (e.key === "ArrowRight") readerPrevPage();
  });

  // تفويض النقرات للعناصر الديناميكية
  document.addEventListener("click", async (e) => {
    const el = e.target.closest(
      "[data-open-book-info],[data-sres-book],[data-sres-hl],[data-qbook],[data-make-quote-card],[data-jump-hl],[data-del-hl],[data-jump-bm],[data-del-bm],[data-toc-idx],[data-toc-pdf-page]"
    );
    if (!el) return;

    if (el.dataset.openBookInfo) return openBookInfoModal(el.dataset.openBookInfo);

    if (el.dataset.sresBook) {
      $("inline-search-drawer").classList.add("hidden");
      return openBookInfoModal(el.dataset.sresBook);
    }

    if (el.dataset.sresHl) {
      $("inline-search-drawer").classList.add("hidden");
      const hl = state.highlights.find((h) => h.id === el.dataset.sresHl);
      if (hl) return openQuoteCardModal(hl.text, findBookById(hl.bookId) || { title: hl.bookTitle, authorName: hl.authorName });
    }

    if (el.dataset.qbook) {
      state.quotesBookFilter = el.dataset.qbook;
      return renderQuotesView();
    }

    if (el.dataset.makeQuoteCard) {
      const hl = state.highlights.find((h) => h.id === el.dataset.makeQuoteCard);
      if (hl) openQuoteCardModal(hl.text, findBookById(hl.bookId) || { title: hl.bookTitle, authorName: hl.authorName });
      return;
    }

    if (el.dataset.jumpHl) {
      const hl = state.highlights.find((h) => h.id === el.dataset.jumpHl);
      if (!hl) return;
      closeAllModals();
      if (state.reader.open && state.reader.book?.id === hl.bookId) {
        if (hl.cfiRange) state.reader.rendition?.display(hl.cfiRange);
        else if (hl.page) { state.reader.pdfPage = hl.page; renderCurrentPdfPage(); }
      } else {
        openBookReader(hl.bookId, { cfi: hl.cfiRange, page: hl.page });
      }
      return;
    }

    if (el.dataset.delHl) {
      const id = el.dataset.delHl;
      state.highlights = state.highlights.filter((h) => h.id !== id);
      saveJsonLS(LS_KEYS.highlights, state.highlights);
      if (state.user && navigator.onLine) {
        deleteDoc(doc(db, "users", state.user.uid, "highlights", id)).catch(() => {});
      }
      renderQuotesView();
      renderProfileView();
      return showToast("تم حذف الاقتباس", "", "info", 1800);
    }

    if (el.dataset.jumpBm) {
      const bm = state.bookmarks.find((b) => b.id === el.dataset.jumpBm);
      if (!bm) return;
      closeAllModals();
      if (state.reader.open && state.reader.book?.id === bm.bookId) {
        if (bm.cfi) state.reader.rendition?.display(bm.cfi);
        else if (bm.page) { state.reader.pdfPage = bm.page; renderCurrentPdfPage(); }
      } else {
        openBookReader(bm.bookId, { cfi: bm.cfi, page: bm.page });
      }
      return;
    }

    if (el.dataset.delBm) {
      const id = el.dataset.delBm;
      state.bookmarks = state.bookmarks.filter((b) => b.id !== id);
      saveJsonLS(LS_KEYS.bookmarks, state.bookmarks);
      if (state.user && navigator.onLine) {
        deleteDoc(doc(db, "users", state.user.uid, "bookmarks", id)).catch(() => {});
      }
      renderQuotesView();
      return showToast("أُزيلت الإشارة المرجعية", "", "info", 1800);
    }

    if (el.dataset.tocIdx !== undefined) {
      const item = state.reader.toc[Number(el.dataset.tocIdx)];
      closeAllModals();
      if (item?.href) state.reader.rendition?.display(item.href);
      else if (item?.pageNum) { state.reader.pdfPage = item.pageNum; renderCurrentPdfPage(); }
      return;
    }

    if (el.dataset.tocPdfPage) {
      closeAllModals();
      state.reader.pdfPage = Number(el.dataset.tocPdfPage);
      renderCurrentPdfPage();
    }
  });

  // مراقبة الاتصال بالإنترنت وتثبيت التطبيق (PWA)
  const syncOnline = () => $("offline-indicator")?.classList.toggle("hidden", navigator.onLine);
  window.addEventListener("online", () => { syncOnline(); loadCloudCatalog().then(renderAllViews); });
  window.addEventListener("offline", syncOnline);
  syncOnline();

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    $("btn-install-pwa-top")?.classList.remove("hidden");
    $("pwa-install-box")?.classList.remove("hidden");
  });

  const triggerInstall = async () => {
    if (!state.deferredPrompt) return;
    state.deferredPrompt.prompt();
    await state.deferredPrompt.userChoice.catch(() => {});
    state.deferredPrompt = null;
    $("btn-install-pwa-top")?.classList.add("hidden");
    $("pwa-install-box")?.classList.add("hidden");
  };
  $("btn-install-pwa-top")?.addEventListener("click", triggerInstall);
  $("btn-install-pwa-profile")?.addEventListener("click", triggerInstall);
}

/* ==========================================================================
   17. تشغيل التطبيق وتسجيل Service Worker
   ========================================================================== */

async function bootstrap() {
  bindEvents();
  applyUnifiedBranding();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  await Promise.all([loadVaultIndex(), loadCloudCatalog()]);

  getRedirectResult(auth).catch(() => {});

  let firstBootDone = false;
  onAuthStateChanged(auth, async (user) => {
    state.user = user || null;
    if (user) {
      await syncUserCloudData(user);
    } else {
      state.subscription = null;
      state.isAdminOrStaff = false;
    }

    renderAllViews();

    if (!firstBootDone) {
      firstBootDone = true;
      $("app-shell").classList.remove("hidden");
      $("floating-dock").classList.remove("hidden");
      $("app-loader")?.classList.add("fade-out");
      setTimeout(() => $("app-loader")?.classList.add("hidden"), 380);

      // فتح كتاب مباشر عبر الرابط إن وُجد (?read=BOOK_ID)
      const params = new URLSearchParams(window.location.search);
      const readId = params.get("read");
      if (readId && findBookById(readId)) {
        openBookReader(readId);
      }
    }
  });
}

bootstrap();
