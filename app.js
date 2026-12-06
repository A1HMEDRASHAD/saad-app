/* ==========================================================================
   تطبيق «ص» (saad-app) — المحرك البرمجي الرسمي v3.0.0 (الجزء 1 من 2)
   - فتح فوري ومحلي 100% (Firebase + الأيقونات + الخطوط + PDF/EPUB محلياً)
   - تحميل ذكي قابل للاستئناف بنسبة مئوية رقمية (للكتب والبودكاست وتحديث APK)
   - تجربة بودكاست كاملة (خلفية أصلية + فقاعة دائرية + صفحة الحلقة + تحميل استباقي)
   - حدود واضحة للزائر + نوافذ تأكيد لكل إجراء + مشاركة الملفات المحلية باسمها
   - تحديث ذاتي من داخل التطبيق + إشعارات FCM الفورية للمتابعات ولوحة التحكم
   ========================================================================== */

import {
  initializeApp,
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
  increment,
  arrayUnion,
  arrayRemove
} from "./js/firebase-local.js";

import { Vault, getNativePlugin, isNativeApp, warmImageCache } from "./js/vault.js";
import { SaadDownloader } from "./js/downloader.js";
import { createPodcastController } from "./js/podcast.js";
import { mountV3Interface, setInitLoaderStatus } from "./js/ui-v3.js";

/* ==========================================================================
   1. الثوابت، رقم الإصدار الرسمي، وإعدادات Firebase
   ========================================================================== */

const APP_VERSION_DEFAULT = { name: "3.0.0", code: 3 };

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDb6xRfUCCyU5fsV-_uKrZF6Xnxsaw7dSg",
  authDomain: "saad-app01.firebaseapp.com",
  projectId: "saad-app01",
  storageBucket: "saad-app01.firebasestorage.app",
  messagingSenderId: "645662863980",
  appId: "1:645662863980:web:ff7e2e4672eb726f3ede49",
  measurementId: "G-QGXBE05R19"
};

const DEFAULT_SAAD_BRIDGE_URL = "https://saad-bridge.a1hmedrashad.workers.dev";

const LOCAL_PDF_LIB_URL = "./libs/pdf.min.js";
const LOCAL_PDF_WORKER_URL = "./libs/pdf.worker.min.js";
const LOCAL_JSZIP_LIB_URL = "./libs/jszip.min.js";
const LOCAL_EPUB_LIB_URL = "./libs/epub.min.js";

const CDN_PDF_LIB_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const CDN_PDF_WORKER_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const PDF_CMAP_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/";
const PDF_STD_FONTS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/";
const CDN_JSZIP_LIB_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
const CDN_EPUB_LIB_URL = "https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js";

const DEFAULT_THEME = {
  brand: "#1e3a5f",
  accent: "#c58b3a",
  ink: "#161b22",
  inkSec: "#525f70",
  bg: "#f5f2ed",
  bgAlt: "#eae4dc",
  orb1: "#5b86b8",
  orb2: "#c58b3a",
  orb3: "#8fa9c4",
  glassAlpha: 72,
  animatedBg: true
};

const READER_THEMES = {
  ivory:  { bg: "#faf6ef", fg: "#1e1915", link: "#1e3a5f" },
  sepia:  { bg: "#f1e4cd", fg: "#35271a", link: "#7a3b18" },
  sage:   { bg: "#e7efe8", fg: "#1b2b22", link: "#155e44" },
  amoled: { bg: "#070709", fg: "#e2dcd5", link: "#93c5fd" }
};

const HIGHLIGHT_FILLS = {
  amber: "rgba(245, 158, 11, 0.34)",
  rose:  "rgba(225, 29, 72, 0.28)",
  mint:  "rgba(16, 185, 129, 0.30)",
  sky:   "rgba(59, 130, 246, 0.28)"
};

const WEEK_DAYS_AR = ["السبت", "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];

const LS_KEYS = {
  deviceId: "saad_device_id_v1",
  termsAccepted: "saad_terms_accepted_v1",
  appSettingsCache: "saad_app_settings_cache_v1",
  partnersCache: "saad_partners_cache_v1",
  booksCache: "saad_books_cache_v1",
  authorsCache: "saad_authors_cache_v1",
  biometricCred: "saad_biometric_cred_v1",
  offlineMode: "saad_offline_mode_v1",
  recentSearches: "saad_recent_searches_v1",
  podcastProgress: "saad_podcast_progress_v1",
  followedPodcasts: "saad_followed_podcasts_v1",
  notifsCache: "saad_admin_notifs_cache_v3",
  seenNotifId: "saad_seen_notif_id_v3"
};

const DEFAULT_PREFS = {
  displayMode: "shelf",
  appDark: false,
  autoNightPaper: false,
  dailyGoalMins: 20,
  continueCount: 5,
  hudTimeoutSec: 8,
  readerMode: "scroll",
  readerTheme: "ivory",
  warmth: 0,
  fontFamily: "Amiri",
  fontSize: 110,
  lineHeight: 1.8,
  multiProfilesEnabled: false,
  biometricLockEnabled: false
};

const DEFAULT_PARTNERS_POLICY = `توفّر منصة «ص» بنية قراءة رقمية آمنة ومتكاملة لدور النشر والمكتبات الرقمية مع مزامنة فورية بمفتاح API وسياسة فك ارتباط عادل تحفظ حقوق القراء حتى نهاية مدة اشتراكهم.`;

const fbApp = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);

/* ==========================================================================
   2. الحالة المركزية (State)
   ========================================================================== */

const state = {
  appVersion: { ...APP_VERSION_DEFAULT },
  user: null,
  userDoc: null,
  isAdmin: false,
  appSettings: loadJsonLS(LS_KEYS.appSettingsCache, {}),
  partners: loadJsonLS(LS_KEYS.partnersCache, []),
  cloudBooks: loadJsonLS(LS_KEYS.booksCache, []),
  authorsCatalog: loadJsonLS(LS_KEYS.authorsCache, []),
  adminNotifications: loadJsonLS(LS_KEYS.notifsCache, []),
  localBooks: [],
  offlineIds: new Set(),
  offlinePodcastIds: new Set(),
  offlineMode: localStorage.getItem(LS_KEYS.offlineMode) === "1",

  prefs: structuredClone(DEFAULT_PREFS),
  subProfiles: [{ id: "main", name: "الملف الرئيسي", kids: false, pin: "" }],
  activeSubProfileId: "main",
  pendingPinProfileId: null,

  myLibrary: {},
  customShelves: [],
  progressMap: {},
  highlights: [],
  bookmarks: [],
  followedPartners: [],
  followedAuthors: [],
  myCurriculumId: "",
  activeCurriculumTerm: "all",
  activeCurriculumTool: "books",
  flashcards: [],
  studyPlanner: {},
  subscriptions: [],
  partnerAccessMap: {},
  devices: [],
  streak: { count: 0, lastDay: "" },
  dailyRead: { day: "", mins: 0 },
  recentSearches: loadJsonLS(LS_KEYS.recentSearches, []),
  myTickets: [],

  podcasts: {
    activeTab: "arabic",
    arabicList: [],
    globalList: [],
    searchList: [],
    followed: loadJsonLS(LS_KEYS.followedPodcasts, []),
    progress: loadJsonLS(LS_KEYS.podcastProgress, {}),
    activeShow: null,
    activeEpisodes: [],
    currentEpisode: null,
    speed: 1
  },

  navStack: ["library"],
  activeView: "library",
  activeProviderId: null,
  activeAuthorName: "",
  activeBookId: null,
  previewCurriculumId: null,
  libFilter: "all",
  activeCustomShelfId: "",
  discFilter: "all",
  quotesBookFilter: "all",
  editingLocalBookId: null,
  pendingLocalCoverDataUrl: "",
  assigningShelfBookId: null,
  handoffCandidate: null,
  newReleases: [],
  deferredPrompt: null,
  actionConfirmCb: null,
  sessionUnlocked: false,
  lastBackTapMs: 0,
  quoteCardPayload: null,
  quoteCardStyle: "royal",
  updateInfo: null,
  updateAutoPrompted: false,

  reader: {
    open: false,
    hudVisible: false,
    hudTimer: null,
    readMinuteTimer: null,
    selectionDebounce: null,
    focusMode: false,
    previewPercent: 0,
    previewLocked: false,
    book: null,
    format: null,
    epubBook: null,
    rendition: null,
    toc: [],
    currentCfi: "",
    currentSpineIndex: 0,
    currentChapterTitle: "",
    percent: 0,
    locationsReady: false,
    pdfDoc: null,
    pdfPage: 1,
    pdfTotal: 1,
    pdfScale: 1.0,
    pdfObserver: null,
    pdfScrollRaf: null,
    pdfRenderedPages: new Set(),
    pdfRenderingSet: new Set(),
    pendingSelection: null,
    manualQuoteMode: false,
    sessionPagesTurned: 0,
    sessionStartMs: 0,
    completionShownForId: null
  }
};

/* ==========================================================================
   3. أدوات مساعدة + فحص صلاحية الحساب (الزائر مقابل المستخدم المسجّل)
   ========================================================================== */

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function getNativePlugins() {
  return window.Capacitor?.Plugins || {};
}

function isRunningInNativeApp() {
  return isNativeApp();
}

function loadJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : structuredClone(fallback);
    if (typeof fallback === "object" && fallback !== null) return { ...fallback, ...(parsed || {}) };
    return parsed;
  } catch {
    return structuredClone(fallback);
  }
}

function saveJsonLS(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

function scopeKey(base) {
  const uid = state.user?.uid || "guest";
  const prof = state.prefs.multiProfilesEnabled ? (state.activeSubProfileId || "main") : "main";
  return `saad_${uid}_${prof}_${base}`;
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

function normalizeArabic(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function safeTopicSlug(prefix, raw) {
  let hash = 0;
  const str = String(raw || "").trim().toLowerCase();
  for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  return `${prefix}_${Math.abs(hash).toString(36)}`;
}

function fuzzyWordScore(queryWord, targetWord) {
  if (!queryWord || !targetWord) return 0;
  const q = queryWord.replace(/^ال/, "");
  const t = targetWord.replace(/^ال/, "");
  if (t === q) return 1;
  if (t.startsWith(q)) return 0.85;
  if (t.includes(q)) return 0.7;
  if (q.length < 3 || Math.abs(q.length - t.length) > 2) return 0;
  let mismatches = 0;
  const minLen = Math.min(q.length, t.length);
  for (let i = 0; i < minLen; i++) {
    if (q[i] !== t[i]) mismatches++;
    if (mismatches > 2) return 0;
  }
  return mismatches <= 1 ? 0.55 : 0.35;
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
  return `${(n / 1048576).toFixed(2)} MB`;
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function getSaadBridgeUrl() {
  const raw = String(state.appSettings?.saadBridgeUrl || DEFAULT_SAAD_BRIDGE_URL).trim();
  return (raw || DEFAULT_SAAD_BRIDGE_URL).replace(/\/+$/, "");
}

function buildSmartLink(type, id = "", extraParams = {}) {
  const base = `${getSaadBridgeUrl()}/go/${encodeURIComponent(type)}${id ? `/${encodeURIComponent(id)}` : ""}`;
  const qs = new URLSearchParams(extraParams).toString();
  return qs ? `${base}?${qs}` : base;
}

async function shareSmartLink({ title, text, url }) {
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return;
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast("تم نسخ الرابط الذكي", "يفتح داخل تطبيق ص مباشرة أو صفحة تحميله.", "success", 2600);
  } catch {
    showToast("رابط المشاركة", url, "info", 4200);
  }
}

async function openExternalUrl(url) {
  if (!url) return;
  const Browser = getNativePlugins().Browser;
  if (isRunningInNativeApp() && Browser?.open) {
    try { await Browser.open({ url }); return; } catch { /* fallback */ }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function getDeviceId() {
  let id = localStorage.getItem(LS_KEYS.deviceId);
  if (!id) {
    id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(LS_KEYS.deviceId, id);
  }
  return id;
}

function getDeviceName() {
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) {
    const m = ua.match(/Android[^;]+;\s*([^)]+)\)/i);
    return m ? m[1].split("Build")[0].trim().slice(0, 26) : "هاتف Android";
  }
  if (/CrOS/i.test(ua)) return "ChromeOS";
  if (/Mac/i.test(ua)) return "Mac";
  if (/Windows/i.test(ua)) return "Windows";
  return "متصفح ويب";
}

function showToast(title, msg = "", type = "info", duration = 3500) {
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

// بوابة حث الزائر على تسجيل الدخول بحساب مجاني للميزات التفاعلية والسحابية
function requireSignedIn(featureLabel = "هذه الميزة") {
  if (state.user) return true;
  askAction(
    "ميزة لأعضاء «ص»",
    `سجّل الدخول مجاناً بحساب Google على جهازك للاستفادة من ${featureLabel} وحفظ بياناتك بأمان.`,
    "تسجيل الدخول الآن",
    () => triggerGoogleLogin(),
    "account_circle"
  );
  return false;
}

function compressImageFile(file, maxW = 160, maxH = 160, squareCrop = true, quality = 0.74) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (squareCrop) {
          const size = Math.min(img.width, img.height);
          canvas.width = maxW;
          canvas.height = maxH;
          ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, maxW, maxH);
        } else {
          const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
          canvas.width = Math.round(img.width * ratio);
          canvas.height = Math.round(img.height * ratio);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        URL.revokeObjectURL(url);
        let dataUrl = canvas.toDataURL("image/webp", quality);
        if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("تعذّر قراءة ملف الصورة."));
    };
    img.src = url;
  });
}

async function httpGetJsonDirect(url) {
  const CapHttp = getNativePlugins().CapacitorHttp;
  if (isRunningInNativeApp() && CapHttp?.get) {
    const res = await CapHttp.get({
      url,
      headers: { "Accept": "application/json", "User-Agent": "SaadReaderApp/3.0" }
    });
    if (res.status >= 200 && res.status < 300) {
      return typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    }
    throw new Error(`HTTP ${res.status}`);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function httpGetTextDirect(url) {
  const CapHttp = getNativePlugins().CapacitorHttp;
  if (isRunningInNativeApp() && CapHttp?.get) {
    const res = await CapHttp.get({
      url,
      headers: { "Accept": "application/rss+xml, application/xml, text/xml, */*", "User-Agent": "SaadReaderApp/3.0" }
    });
    if (res.status >= 200 && res.status < 300) {
      return typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    }
    throw new Error(`HTTP ${res.status}`);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

/* ==========================================================================
   4. محركات القراءة المحلية (PDF/EPUB) + فهرسة الخزنة + تحديث APK + FCM
   ========================================================================== */

const scriptPromises = {};
let usingLocalPdf = false;

function loadScriptOnce(src) {
  if (scriptPromises[src]) return scriptPromises[src];
  scriptPromises[src] = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      s.remove();
      delete scriptPromises[src];
      reject(new Error(`تعذّر تحميل ${src}`));
    };
    document.head.appendChild(s);
  });
  return scriptPromises[src];
}

async function ensurePdfEngine() {
  if (!window.pdfjsLib) {
    try {
      await loadScriptOnce(LOCAL_PDF_LIB_URL);
      usingLocalPdf = true;
    } catch {
      await loadScriptOnce(CDN_PDF_LIB_URL);
      usingLocalPdf = false;
    }
  }
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = usingLocalPdf ? LOCAL_PDF_WORKER_URL : CDN_PDF_WORKER_URL;
  }
  return window.pdfjsLib;
}

async function ensureEpubEngine() {
  if (!window.JSZip) {
    try { await loadScriptOnce(LOCAL_JSZIP_LIB_URL); }
    catch { await loadScriptOnce(CDN_JSZIP_LIB_URL); }
  }
  if (typeof window.ePub !== "function") {
    try { await loadScriptOnce(LOCAL_EPUB_LIB_URL); }
    catch { await loadScriptOnce(CDN_EPUB_LIB_URL); }
  }
  return window.ePub;
}

function scheduleBackgroundEngineWarmup() {
  const run = () => {
    ensurePdfEngine().catch(() => {});
    ensureEpubEngine().catch(() => {});
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
}

async function loadVaultIndex() {
  try {
    const [locals, offlines, podOff] = await Promise.all([
      Vault.getAllLocal(),
      Vault.getAllOffline(),
      Vault.getAllPodcast()
    ]);

    state.localBooks = (locals || []).map((rec) => ({
      id: rec.id,
      title: rec.title,
      authorName: rec.authorName || "ملف من جهازك",
      summary: rec.summary || `ملف شخصي (${String(rec.format || "pdf").toUpperCase()}) محفوظ محلياً بحجم ${formatBytes(rec.size)}.`,
      format: rec.format || "pdf",
      coverUrl: rec.coverUrl || "",
      size: rec.size || 0,
      addedAt: rec.addedAt || Date.now(),
      isLocal: true,
      isCurriculum: false
    }));

    state.offlineIds = new Set((offlines || []).map((o) => o.id));
    state.offlinePodcastIds = new Set((podOff || []).map((p) => p.id));

    const el = $("vault-storage-info");
    if (el) {
      const totalBytes = [...(locals || []), ...(offlines || []), ...(podOff || [])].reduce((s, x) => s + (Number(x.size) || 0), 0);
      el.textContent = `المحفوظ محلياً: ${(locals || []).length} ملف · ${(offlines || []).length} كتاب أوفلاين · ${(podOff || []).length} حلقة بودكاست (${formatBytes(totalBytes)}).`;
    }
  } catch (err) {
    console.warn("Vault warning:", err);
  }
}

// مزامنة قنوات الإشعارات الفورية (FCM Topics) لوصول الإشعارات حتى والتطبيق مغلق
function syncPushTopics() {
  const push = getNativePlugin("SaadPush");
  if (!isRunningInNativeApp() || !push?.syncTopics) return;
  const topics = ["saad_all"];
  if (getProMembershipInfo().isPro) topics.push("saad_pro");
  state.followedPartners.forEach((pid) => { if (pid) topics.push(`partner_${pid}`); });
  state.followedAuthors.forEach((an) => { if (an) topics.push(safeTopicSlug("author", an)); });
  if (state.myCurriculumId) topics.push(`curr_${state.myCurriculumId}`);
  push.syncTopics({ topics: Array.from(new Set(topics)) }).catch(() => {});
}

// فحص التحديث الذاتي للتطبيق (In-App Self-Update) بنسبة مئوية رقمية
function checkAppUpdateAvailable(manualTrigger = false) {
  const s = state.appSettings || {};
  const remoteCode = Number(s.latestVersionCode || 0);
  const remoteName = String(s.latestVersionName || "").trim();
  const apkUrl = String(s.appDownloadUrl || "").trim();
  const hasUpdate = Boolean(apkUrl && remoteCode > state.appVersion.code);

  state.updateInfo = hasUpdate
    ? {
        versionCode: remoteCode,
        versionName: remoteName || `${remoteCode}.0.0`,
        apkUrl,
        notes: String(s.releaseNotes || "تحسينات في السرعة والأداء وتجربة القراءة والبودكاست.").trim(),
        force: Boolean(s.forceUpdate)
      }
    : null;

  $("update-badge-dot")?.classList.toggle("hidden", !hasUpdate);
  if ($("app-version-label")) {
    $("app-version-label").textContent = hasUpdate
      ? `الإصدار الحالي ${state.appVersion.name} · متوفر تحديث ${state.updateInfo.versionName}`
      : `الإصدار الرسمي ${state.appVersion.name} (محدّث)`;
  }

  if (hasUpdate && (manualTrigger || !state.updateAutoPrompted)) {
    state.updateAutoPrompted = true;
    openAppUpdateModal();
  } else if (manualTrigger && !hasUpdate) {
    showToast("تطبيق ص محدّث ✓", `أنت تستخدم أحدث إصدار رسمي (${state.appVersion.name}).`, "success", 2800);
  }
}

function openAppUpdateModal() {
  const info = state.updateInfo;
  if (!info) return;
  $("upd-ver-title").textContent = `يتوفر تحديث جديد (${info.versionName})`;
  $("upd-release-notes").textContent = info.notes;
  $("btn-upd-later")?.classList.toggle("hidden", info.force);
  $("btn-upd-close-x")?.classList.toggle("hidden", info.force);

  const task = SaadDownloader.getTask("app_update_apk");
  syncUpdateModalProgress(task);
  openModal("modal-app-update");
}

function syncUpdateModalProgress(task) {
  const progBox = $("upd-progress-box");
  const pctEl = $("upd-percent-num");
  const stEl = $("upd-status-text");
  const startBtn = $("btn-upd-start");
  if (!progBox || !startBtn) return;

  if (!task || task.status === "cancelled") {
    progBox.classList.add("hidden");
    startBtn.innerHTML = `<span class="ms-icon">system_update</span><span>تحديث الآن</span>`;
    return;
  }

  progBox.classList.remove("hidden");
  pctEl.textContent = `${task.percent || 0}%`;

  if (task.status === "downloading") {
    stEl.textContent = "جاري تحميل حزمة التحديث بأمان...";
    startBtn.innerHTML = `<span class="ms-icon">pause</span><span>إيقاف مؤقت (${task.percent}%)</span>`;
  } else if (task.status === "paused") {
    stEl.textContent = task.error ? `متوقف عند ${task.percent}% — ${task.error}` : `متوقف مؤقتاً عند ${task.percent}%`;
    startBtn.innerHTML = `<span class="ms-icon">play_arrow</span><span>استئناف (${task.percent}%)</span>`;
  } else if (task.status === "done") {
    pctEl.textContent = "100%";
    stEl.textContent = "اكتمل التحميل ✓ جاهز للتثبيت الآن";
    startBtn.innerHTML = `<span class="ms-icon">install_mobile</span><span>تثبيت التحديث الآن</span>`;
  }
}

async function handleAppUpdateAction() {
  const info = state.updateInfo;
  if (!info?.apkUrl) return;

  if (!isRunningInNativeApp()) {
    openExternalUrl(info.apkUrl);
    return;
  }

  const taskId = "app_update_apk";
  const task = SaadDownloader.getTask(taskId);
  const relPath = `updates/saad-v${info.versionCode}.apk`;

  if (task?.status === "downloading") {
    await SaadDownloader.pause(taskId);
    return;
  }

  if (task?.status === "done") {
    await triggerNativeApkInstall(relPath);
    return;
  }

  await SaadDownloader.startOrResume({
    id: taskId,
    url: info.apkUrl,
    kind: "apk",
    relativePath: relPath,
    meta: info
  });
}

async function triggerNativeApkInstall(relativePath) {
  const native = getNativePlugin("SaadNative");
  if (!native?.installApk) return;
  try {
    await native.installApk({ relativePath });
  } catch (err) {
    showToast("إذن التثبيت مطلوب", err.message || "اسمح لتطبيق ص بتثبيت التحديثات من إعدادات الجهاز ثم اضغط تثبيت مجدداً.", "warning", 4600);
  }
}

/* ==========================================================================
   5. الهوية، بوابة الويب، وحالة عضوية «ص Pro»
   ========================================================================== */

function getProMembershipInfo() {
  const now = Date.now();
  const activeSubs = state.subscriptions.filter((s) => s.active !== false && (s.lifetime || toMs(s.expiresAt) > now));
  const unlockedPartnerIds = new Set();
  let isGlobalPro = state.isAdmin;
  let hasLifetime = state.isAdmin;
  let latestExpiryMs = 0;

  activeSubs.forEach((s) => {
    if (s.scope === "all") isGlobalPro = true;
    if (s.lifetime) hasLifetime = true;
    const ms = toMs(s.expiresAt);
    if (ms > latestExpiryMs) latestExpiryMs = ms;
    if (s.scope === "all") getGeneralProviders().forEach((p) => unlockedPartnerIds.add(p.id));
    else if (s.partnerId) unlockedPartnerIds.add(s.partnerId);
  });

  Object.entries(state.partnerAccessMap || {}).forEach(([pid, info]) => {
    if (info?.active && (!info.expiresAt || toMs(info.expiresAt) > now)) {
      unlockedPartnerIds.add(pid);
      const ms = toMs(info.expiresAt);
      if (ms > latestExpiryMs) latestExpiryMs = ms;
    }
  });

  return {
    isPro: isGlobalPro || unlockedPartnerIds.size > 0,
    isGlobalPro,
    hasLifetime,
    latestExpiryMs,
    unlockedPartnerIds: Array.from(unlockedPartnerIds)
  };
}

function checkAppOnlyGate() {
  const overlay = $("app-only-gate-overlay");
  if (!overlay) return false;

  const locked = !isRunningInNativeApp() && !state.isAdmin;
  if (!locked) {
    overlay.classList.add("hidden");
    return false;
  }

  const dl = String(state.appSettings?.appDownloadUrl || "").trim();
  const tg = String(state.appSettings?.telegramUrl || state.appSettings?.socialLinks?.telegram || "").trim();
  const dlBtn = $("btn-app-only-download");
  const tgBtn = $("btn-app-only-telegram");
  if (dlBtn) { if (dl) { dlBtn.href = dl; dlBtn.classList.remove("hidden"); } else dlBtn.classList.add("hidden"); }
  if (tgBtn) { if (tg) { tgBtn.href = tg; tgBtn.classList.remove("hidden"); } else tgBtn.classList.add("hidden"); }

  const card = overlay.querySelector(".app-only-card");
  if (card && !$("btn-app-only-dev-login")) {
    const devBtn = document.createElement("button");
    devBtn.type = "button";
    devBtn.id = "btn-app-only-dev-login";
    devBtn.className = "app-only-dev-btn";
    devBtn.textContent = "دخول المطور";
    devBtn.addEventListener("click", () => triggerGoogleLogin());
    card.appendChild(devBtn);
  }

  overlay.classList.remove("hidden");
  $("app-shell")?.classList.add("hidden");
  $("floating-dock")?.classList.add("hidden");
  return true;
}

function applyAppBranding() {
  const s = state.appSettings || {};
  const t = { ...DEFAULT_THEME, ...(s.theme || {}) };
  const root = document.documentElement;
  const alphaNum = Math.min(90, Math.max(38, Number(t.glassAlpha) || 72));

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

  const appName = s.appName || "ص";
  document.title = `${appName} | مساحة القراءة`;
  if ($("about-app-name")) $("about-app-name").textContent = `تطبيق ${appName}`;

  const customLogo = String(s.logoUrl || "").trim();
  const logoImg = $("app-custom-logo");
  const defaultMark = $("app-default-logo");
  if (logoImg && defaultMark) {
    if (customLogo) {
      logoImg.src = customLogo;
      logoImg.classList.remove("hidden");
      defaultMark.classList.add("hidden");
    } else {
      logoImg.classList.add("hidden");
      defaultMark.classList.remove("hidden");
      defaultMark.textContent = appName.slice(0, 2);
    }
  }

  const iconUrl = String(s.iconUrl || customLogo || "").trim();
  if (iconUrl) {
    $("app-favicon")?.setAttribute("href", iconUrl);
    $("app-apple-icon")?.setAttribute("href", iconUrl);
  }

  $("dock-btn-curricula")?.classList.toggle("hidden", s.curriculaEnabled === false);
  const showPartnersPortal = s.partnersPortalEnabled !== false;
  $("btn-open-partners-portal")?.classList.toggle("hidden", !showPartnersPortal);
  $("partners-portal-sep")?.classList.toggle("hidden", !showPartnersPortal);

  const pro = getProMembershipInfo();
  $("topbar-pro-badge")?.classList.toggle("hidden", !pro.isPro);

  const socialRow = $("saad-social-links");
  if (socialRow) {
    const socials = s.socialLinks || {};
    const labels = [
      ["x", "X"], ["instagram", "Instagram"], ["facebook", "Facebook"],
      ["tiktok", "TikTok"], ["telegram", "Telegram"], ["youtube", "YouTube"]
    ];
    const items = labels
      .filter(([k]) => String(socials[k] || (k === "telegram" ? s.telegramUrl : "") || "").trim())
      .map(([k, lbl]) => {
        const href = socials[k] || (k === "telegram" ? s.telegramUrl : "");
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="social-icon-link">${escapeHtml(lbl)}</a>`;
      });
    socialRow.innerHTML = items.join("");
    socialRow.classList.toggle("hidden", !items.length);
  }

  checkAppOnlyGate();
}

function isEffectiveOffline() {
  return state.offlineMode || !navigator.onLine;
}

function applyOfflineModeUI() {
  const off = isEffectiveOffline();
  document.body.classList.toggle("offline-mode", off);
  $("btn-topbar-offline-toggle")?.classList.toggle("hidden", !off);
  if ($("toggle-offline-mode")) $("toggle-offline-mode").checked = state.offlineMode;

  if (off && ["discover", "provider", "author", "curricula"].includes(state.activeView)) {
    navigateToView("library", true);
  }
}

/* ==========================================================================
   6. البوابات (الشروط + البصمة الأصلية للهاتف + ملفات Netflix مع PIN)
   ========================================================================== */

function openLegalModal(kind = "terms") {
  const appName = state.appSettings?.appName || "ص";
  if (kind === "partners") {
    const policyText = String(state.appSettings?.partnersPolicy || "").trim() || DEFAULT_PARTNERS_POLICY;
    const policyLink = buildSmartLink("partners-policy");
    $("legal-modal-title").textContent = `الاستضافة والشراكة مع منصة «${appName}»`;
    $("legal-modal-body").innerHTML = `
      <div class="glass-inset" style="padding:13px 15px;white-space:pre-wrap;margin-bottom:12px;">${escapeHtml(policyText)}</div>
      <div class="inline-actions" style="justify-content:space-between;">
        <button type="button" class="btn btn-soft btn-xs" id="btn-modal-copy-policy-url">
          <span class="ms-icon">link</span><span>نسخ رابط سياسة الشركاء</span>
        </button>
        <button type="button" class="btn btn-primary btn-xs" id="btn-modal-apply-partner">
          <span class="ms-icon">handshake</span><span>تقديم طلب شراكة</span>
        </button>
      </div>`;
    $("btn-modal-copy-policy-url")?.addEventListener("click", () => {
      shareSmartLink({ title: `سياسة الشركاء — ${appName}`, text: "وثيقة الشراكة والاستضافة مع منصة ص", url: policyLink });
    });
    $("btn-modal-apply-partner")?.addEventListener("click", () => {
      closeAllModals();
      openSupportModal("partner_inquiry");
    });
    return openModal("modal-legal");
  }

  if (kind === "privacy") {
    $("legal-modal-title").textContent = `سياسة الخصوصية في تطبيق «${appName}»`;
    $("legal-modal-body").innerHTML = `
      <h4>1. خصوصية ملفات جهازك</h4>
      <p>لا يتصفح تطبيق «ص» ملفات هاتفك ولا يصل إليها؛ يقتصر الأمر على الكتب التي تختار استيرادها بنفسك فتُحفظ محلياً داخل خزنة التطبيق المعزولة لقراءتها وتنظيمها بدون إنترنت.</p>
      <h4>2. بيانات الحساب</h4>
      <p>نحفظ بيانات حسابك الأساسية عند الدخول بـ Google مع تقدم القراءة والتظليلات والإشارات وتذاكر الدعم لضبط المزامنة وحد الأجهزة.</p>
      <h4>3. قفل البصمة ورمز PIN</h4>
      <p>قفل البصمة يعمل مباشرة عبر نظام الحماية الأصلي في هاتفك ولا يُرسل أي بيانات حيوية لأي خادم خارجي.</p>`;
    return openModal("modal-legal");
  }

  $("legal-modal-title").textContent = `شروط الاستخدام وحقوق القراء في «${appName}»`;
  $("legal-modal-body").innerHTML = `
    <h4>1. طبيعة منصة «ص»</h4>
    <p>منصة قراءة رقمية محمية وعالم بودكاست عربي وعالمي تجمع ملفاتك الشخصية وإصدارات دور النشر والمكتبات الرقمية والمناهج الدراسية.</p>
    <h4>2. حماية حقوق النشر والمحتوى</h4>
    <p>يُمنع نسخ أو تصوير أو إعادة توزيع الكتب المحمية؛ وتُفعّل حماية الشاشة على مستوى النظام داخل تطبيق الأندرويد صوناً لحقوق المؤلفين ودور النشر.</p>
    <h4>3. سياسة فك الارتباط العادل</h4>
    <p>في حال انتهاء استضافة أي شريك، يتوقف استقبال الاشتراكات الجديدة له، ويحتفظ المشتركون الحاليون بالوصول لكتبهم حتى نهاية اشتراكهم الساري.</p>`;
  openModal("modal-legal");
}

function checkTermsGate() {
  const accepted = localStorage.getItem(LS_KEYS.termsAccepted) === "1" || state.userDoc?.termsAccepted === true;
  $("terms-gate-overlay")?.classList.toggle("hidden", accepted);
  return accepted;
}

async function registerDeviceBiometric() {
  const nativeBio = getNativePlugins().SaadBiometric;
  if (isRunningInNativeApp() && nativeBio) {
    const avail = await nativeBio.isAvailable();
    if (!avail?.available) throw new Error("فعّل البصمة أو قفل الشاشة في إعدادات هاتفك أولاً.");
    const res = await nativeBio.authenticate({
      title: "تفعيل قفل تطبيق ص",
      subtitle: "تحقق ببصمتك أو قفل الشاشة لحماية مكتبتك"
    });
    if (!res?.verified) throw new Error("لم يتم التحقق من هوية الجهاز.");
    localStorage.setItem(LS_KEYS.biometricCred, "native_android");
    return true;
  }

  if (!window.PublicKeyCredential || !navigator.credentials) {
    throw new Error("قفل البصمة متاح داخل تطبيق الأندرويد الرسمي.");
  }
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "تطبيق ص", id: window.location.hostname },
      user: {
        id: new TextEncoder().encode(state.user?.uid || getDeviceId()),
        name: state.user?.email || "saad-reader",
        displayName: state.user?.displayName || "قارئ ص"
      },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
      timeout: 60000
    }
  });
  if (!cred?.rawId) throw new Error("لم يتم تأكيد البصمة.");
  saveJsonLS(LS_KEYS.biometricCred, Array.from(new Uint8Array(cred.rawId)));
  return true;
}

async function verifyDeviceBiometric() {
  const nativeBio = getNativePlugins().SaadBiometric;
  if (isRunningInNativeApp() && nativeBio) {
    const res = await nativeBio.authenticate({
      title: "فتح تطبيق ص",
      subtitle: "تحقق ببصمتك أو قفل الشاشة للمتابعة"
    });
    if (!res?.verified) throw new Error("أُلغي التحقق الأمني.");
    return true;
  }

  const rawArr = loadJsonLS(LS_KEYS.biometricCred, []);
  if (!Array.isArray(rawArr) || !rawArr.length || !window.PublicKeyCredential) return true;
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [{ type: "public-key", id: new Uint8Array(rawArr) }],
      userVerification: "required",
      timeout: 60000
    }
  });
  return true;
}

function checkBiometricLockGate() {
  const hasCred = Boolean(localStorage.getItem(LS_KEYS.biometricCred));
  const shouldLock = Boolean(state.prefs.biometricLockEnabled && !state.sessionUnlocked && hasCred);
  $("lock-screen-overlay")?.classList.toggle("hidden", !shouldLock);

  if (shouldLock && isRunningInNativeApp() && getNativePlugins().SaadBiometric) {
    setTimeout(() => {
      verifyDeviceBiometric()
        .then(() => {
          state.sessionUnlocked = true;
          $("lock-screen-overlay")?.classList.add("hidden");
          checkMultiProfileGate();
        })
        .catch(() => {});
    }, 200);
  }
  return !shouldLock;
}

function checkMultiProfileGate(forceOpen = false) {
  if (!state.prefs.multiProfilesEnabled) {
    $("profile-gate-overlay")?.classList.add("hidden");
    return;
  }
  if (!forceOpen && sessionStorage.getItem("saad_prof_selected") === "1") {
    $("profile-gate-overlay")?.classList.add("hidden");
    return;
  }
  const grid = $("profile-gate-grid");
  if (!grid) return;
  grid.innerHTML = state.subProfiles.map((p) => `
    <button type="button" class="gate-profile-card" data-pick-subprofile="${escapeHtml(p.id)}">
      <div class="gate-avatar ${p.kids ? "is-kids" : ""}">
        <span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>
        ${p.kids ? `<span class="gate-kids-badge">أطفال</span>` : ""}
        ${p.pin ? `<span class="gate-pin-badge"><span class="ms-icon">lock</span></span>` : ""}
      </div>
      <strong class="safe-text">${escapeHtml(p.name)}</strong>
    </button>`).join("");
  $("profile-gate-overlay")?.classList.remove("hidden");
}

function activateSubProfile(profId) {
  state.activeSubProfileId = profId;
  sessionStorage.setItem("saad_prof_selected", "1");
  $("profile-gate-overlay")?.classList.add("hidden");
  closeAllModals();
  loadScopedLocalState();
  applyAppBranding();
  renderAllViews();
  const prof = getActiveSubProfile();
  showToast("تم التبديل الفوري", `أنت الآن في ملف: ${prof?.name || "الرئيسي"}`, "success", 1800);
}

/* ==========================================================================
   7. السحابة، الاشتراكات، الصلاحيات، الإشعارات، وحد الأجهزة
   ========================================================================== */

function getPartnerById(partnerId) {
  return state.partners.find((p) => p.id === partnerId) || null;
}

function getActiveSubProfile() {
  return state.subProfiles.find((p) => p.id === state.activeSubProfileId) || state.subProfiles[0];
}

function isKidsProfileActive() {
  return Boolean(state.prefs.multiProfilesEnabled && getActiveSubProfile()?.kids);
}

function getGeneralCloudBooks() {
  const kids = isKidsProfileActive();
  return state.cloudBooks.filter((b) => {
    const partner = getPartnerById(b.partnerId);
    if (b.isCurriculum || partner?.type === "curriculum") return false;
    if (partner?.status === "suspended") return false;
    if (kids && b.kidsFriendly !== true) return false;
    return true;
  });
}

function getCurriculumPartners() {
  return state.partners.filter((p) => p.type === "curriculum" && p.status !== "suspended");
}

function getGeneralProviders() {
  return state.partners.filter((p) => p.type !== "curriculum" && p.status !== "suspended");
}

function findBookById(bookId) {
  return state.cloudBooks.find((b) => b.id === bookId) || state.localBooks.find((b) => b.id === bookId) || null;
}

function getAuthorRecordByName(name) {
  const key = normalizeArabic(name);
  if (!key) return null;
  return state.authorsCatalog.find((a) => normalizeArabic(a.name) === key) || null;
}

function getEffectivePreviewPercent(book) {
  if (!book || book.isLocal || book.freeRead || book.isCurriculum) return 0;
  if (book.previewEnabled === false) return 0;
  const bookPct = Number(book.previewPercent);
  if (Number.isFinite(bookPct) && bookPct > 0) return Math.min(35, Math.round(bookPct));
  const globalPct = Number(state.appSettings?.defaultPreviewPercent ?? 10);
  return Number.isFinite(globalPct) && globalPct > 0 ? Math.min(35, Math.round(globalPct)) : 0;
}

function canReadBook(book) {
  if (!book) return false;
  if (book.isLocal || book.freeRead === true || state.isAdmin) return true;

  const partner = getPartnerById(book.partnerId);
  if (partner?.type === "curriculum" || book.isCurriculum) return true;

  const now = Date.now();
  const globalSub = state.subscriptions.find((s) => s.active !== false && s.scope === "all" && (s.lifetime || toMs(s.expiresAt) > now));
  if (globalSub) return true;

  const pSub = state.subscriptions.find((s) => s.active !== false && s.partnerId === book.partnerId && (s.lifetime || toMs(s.expiresAt) > now));
  if (pSub) return true;

  if (state.subscriptions.some((s) => s.active !== false && Array.isArray(s.ownedBookIds) && s.ownedBookIds.includes(book.id))) return true;

  const pAcc = state.partnerAccessMap[book.partnerId];
  if (pAcc) {
    if (pAcc.active && (!pAcc.expiresAt || toMs(pAcc.expiresAt) > now)) return true;
    if (Array.isArray(pAcc.ownedBookIds) && pAcc.ownedBookIds.includes(book.id)) return true;
  }
  return false;
}

function getPartnerMaxDevices(partnerId) {
  const p = getPartnerById(partnerId);
  const partnerLimit = Number(p?.maxDevices);
  if (partnerLimit > 0) return partnerLimit;
  return Math.max(1, Number(state.appSettings?.defaultMaxDevices) || 5);
}

async function loadAppSettingsAndCatalog() {
  applyAppBranding();
  if (isEffectiveOffline()) return;

  try {
    const appSnap = await getDoc(doc(db, "settings", "app")).catch(() => null);
    if (appSnap?.exists()) {
      state.appSettings = appSnap.data();
      saveJsonLS(LS_KEYS.appSettingsCache, state.appSettings);
      checkAppUpdateAvailable(false);
    }

    if (!isRunningInNativeApp() && !state.isAdmin) {
      applyAppBranding();
      return;
    }

    const [partnersSnap, booksSnap, authorsSnap, notifsSnap] = await Promise.all([
      getDocs(collection(db, "partners")).catch(() => null),
      getDocs(collection(db, "books")).catch(() => null),
      getDocs(collection(db, "authors")).catch(() => null),
      getDocs(query(collection(db, "notifications"), orderBy("createdAt", "desc"), limit(15))).catch(() => null)
    ]);

    if (partnersSnap) {
      state.partners = partnersSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((p) => p.trashed !== true);
      saveJsonLS(LS_KEYS.partnersCache, state.partners);
    }

    if (booksSnap) {
      state.cloudBooks = booksSnap.docs
        .map((d) => {
          const data = d.data();
          const ref = String(data.externalId || data.fileUrl || "");
          return {
            id: d.id,
            ...data,
            createdAtMs: toMs(data.createdAt),
            format: data.format || (ref.toLowerCase().includes(".epub") ? "epub" : "pdf"),
            isLocal: false
          };
        })
        .filter((b) => b.trashed !== true && b.published !== false);
      saveJsonLS(LS_KEYS.booksCache, state.cloudBooks);
    }

    if (authorsSnap) {
      state.authorsCatalog = authorsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      saveJsonLS(LS_KEYS.authorsCache, state.authorsCatalog);
    }

    if (notifsSnap) {
      state.adminNotifications = notifsSnap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        createdAtMs: toMs(d.data().createdAt)
      }));
      saveJsonLS(LS_KEYS.notifsCache, state.adminNotifications);
    }

    // تسخين ذاكرة كاش الأغلفة بالخلفية للفتح الفوري على الشبكة الضعيفة
    warmImageCache([
      ...state.partners.map((p) => p.logoUrl),
      ...state.cloudBooks.slice(0, 30).map((b) => b.coverUrl)
    ]);

    computeFollowedNewReleases();
    applyAppBranding();
  } catch (err) {
    console.warn("Catalog sync warning:", err.message);
  }
}

function loadScopedLocalState() {
  const today = new Date().toISOString().slice(0, 10);
  state.prefs = loadJsonLS(scopeKey("prefs"), DEFAULT_PREFS);
  state.myLibrary = loadJsonLS(scopeKey("library"), {});
  state.customShelves = loadJsonLS(scopeKey("shelves"), []);
  state.progressMap = loadJsonLS(scopeKey("progress"), {});
  state.highlights = loadJsonLS(scopeKey("highlights"), []);
  state.bookmarks = loadJsonLS(scopeKey("bookmarks"), []);
  state.followedPartners = loadJsonLS(scopeKey("followed"), []);
  state.followedAuthors = loadJsonLS(scopeKey("followed_authors"), []);
  state.myCurriculumId = localStorage.getItem(scopeKey("curriculum")) || "";
  state.flashcards = loadJsonLS(scopeKey("flashcards"), []);
  state.studyPlanner = loadJsonLS(scopeKey("planner"), {});
  state.streak = loadJsonLS(scopeKey("streak"), { count: 0, lastDay: "" });
  const savedDaily = loadJsonLS(scopeKey("daily_read"), { day: today, mins: 0 });
  state.dailyRead = savedDaily.day === today ? savedDaily : { day: today, mins: 0 };
  state.subProfiles = loadJsonLS(`saad_${state.user?.uid || "guest"}_subprofiles`, [
    { id: "main", name: state.user?.displayName || "الملف الرئيسي", kids: false, pin: "" }
  ]);
}

function saveScopedLocalState(part) {
  const map = {
    prefs: () => saveJsonLS(scopeKey("prefs"), state.prefs),
    library: () => saveJsonLS(scopeKey("library"), state.myLibrary),
    shelves: () => saveJsonLS(scopeKey("shelves"), state.customShelves),
    progress: () => saveJsonLS(scopeKey("progress"), state.progressMap),
    highlights: () => saveJsonLS(scopeKey("highlights"), state.highlights),
    bookmarks: () => saveJsonLS(scopeKey("bookmarks"), state.bookmarks),
    followed: () => saveJsonLS(scopeKey("followed"), state.followedPartners),
    followedAuthors: () => saveJsonLS(scopeKey("followed_authors"), state.followedAuthors),
    curriculum: () => localStorage.setItem(scopeKey("curriculum"), state.myCurriculumId || ""),
    flashcards: () => saveJsonLS(scopeKey("flashcards"), state.flashcards),
    planner: () => saveJsonLS(scopeKey("planner"), state.studyPlanner),
    streak: () => saveJsonLS(scopeKey("streak"), state.streak),
    dailyRead: () => saveJsonLS(scopeKey("daily_read"), state.dailyRead),
    subprofiles: () => saveJsonLS(`saad_${state.user?.uid || "guest"}_subprofiles`, state.subProfiles)
  };
  map[part]?.();
}

async function syncUserCloudData(user) {
  loadScopedLocalState();
  if (!user || isEffectiveOffline()) return;

  const email = normalizeEmail(user.email);
  try {
    const userRef = doc(db, "users", user.uid);
    const [userSnap, accessSnap, subsSnap, progSnap, hlSnap, bmSnap, tkSnap] = await Promise.all([
      getDoc(userRef).catch(() => null),
      getDoc(doc(db, "settings", "access")).catch(() => null),
      getDocs(query(collection(db, "subscriptions"), where("email", "==", email))).catch(() => null),
      getDocs(collection(db, "users", user.uid, "readingProgress")).catch(() => null),
      getDocs(collection(db, "users", user.uid, "highlights")).catch(() => null),
      getDocs(collection(db, "users", user.uid, "bookmarks")).catch(() => null),
      getDocs(query(collection(db, "supportTickets"), where("uid", "==", user.uid))).catch(() => null)
    ]);

    const backupList = Array.isArray(accessSnap?.data()?.backupAdmins) ? accessSnap.data().backupAdmins.map(normalizeEmail) : [];
    state.isAdmin = email === "rawialshamal@gmail.com" || backupList.includes(email);

    if (!isRunningInNativeApp() && !state.isAdmin) {
      await signOut(auth).catch(() => {});
      showToast("الدخول من التطبيق فقط", "حمّل تطبيق ص للأندرويد للوصول إلى حسابك ومكتبتك.", "warning", 4200);
      return;
    }

    const existingDoc = userSnap?.exists() ? userSnap.data() : {};
    state.userDoc = {
      name: existingDoc.name || user.displayName || email.split("@")[0],
      email,
      photoDataUrl: existingDoc.photoDataUrl || user.photoURL || "",
      schoolName: existingDoc.schoolName || "",
      termsAccepted: existingDoc.termsAccepted || localStorage.getItem(LS_KEYS.termsAccepted) === "1",
      myCurriculumId: existingDoc.myCurriculumId || state.myCurriculumId || "",
      followedPartners: Array.isArray(existingDoc.followedPartners) ? existingDoc.followedPartners : state.followedPartners,
      followedAuthors: Array.isArray(existingDoc.followedAuthors) ? existingDoc.followedAuthors : state.followedAuthors,
      customShelves: Array.isArray(existingDoc.customShelves) ? existingDoc.customShelves : state.customShelves,
      myLibrary: existingDoc.myLibrary || state.myLibrary || {},
      flashcards: Array.isArray(existingDoc.flashcards) ? existingDoc.flashcards : state.flashcards,
      studyPlanner: existingDoc.studyPlanner || state.studyPlanner || {},
      subProfiles: Array.isArray(existingDoc.subProfiles) && existingDoc.subProfiles.length ? existingDoc.subProfiles : state.subProfiles,
      devices: Array.isArray(existingDoc.devices) ? existingDoc.devices : [],
      streak: existingDoc.streak || state.streak,
      prefs: { ...DEFAULT_PREFS, ...(existingDoc.prefs || {}) }
    };

    state.prefs = { ...DEFAULT_PREFS, ...(existingDoc.prefs || {}) };
    state.myLibrary = { ...(existingDoc.myLibrary || {}), ...state.myLibrary };
    state.customShelves = state.userDoc.customShelves;
    state.followedPartners = Array.from(new Set([...(existingDoc.followedPartners || []), ...state.followedPartners]));
    state.followedAuthors = Array.from(new Set([...(existingDoc.followedAuthors || []), ...state.followedAuthors]));
    state.myCurriculumId = existingDoc.myCurriculumId || state.myCurriculumId || "";
    state.flashcards = state.userDoc.flashcards;
    state.studyPlanner = state.userDoc.studyPlanner;
    state.subProfiles = state.userDoc.subProfiles;
    state.devices = state.userDoc.devices;
    state.streak = state.userDoc.streak || { count: 0, lastDay: "" };

    ["prefs", "library", "shelves", "followed", "followedAuthors", "curriculum", "flashcards", "planner", "subprofiles", "streak"].forEach(saveScopedLocalState);

    await registerCurrentDevice(userRef);

    state.subscriptions = subsSnap ? subsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
    state.myTickets = tkSnap
      ? tkSnap.docs.map((d) => ({ id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) })).sort((a, b) => b.createdAtMs - a.createdAtMs)
      : [];

    const myDevId = getDeviceId();
    let newestRemote = null;
    if (progSnap) {
      progSnap.docs.forEach((d) => {
        const remote = d.data();
        const remoteMs = toMs(remote.updatedAt);
        const local = state.progressMap[d.id];
        if (!local || remoteMs > (local.updatedAt || 0)) {
          state.progressMap[d.id] = { ...remote, updatedAt: remoteMs || Date.now() };
          if (remote.deviceId && remote.deviceId !== myDevId && remoteMs > Date.now() - 86400000 * 3) {
            if (!newestRemote || remoteMs > newestRemote.updatedAt) {
              newestRemote = { bookId: d.id, ...remote, updatedAt: remoteMs };
            }
          }
        }
      });
      saveScopedLocalState("progress");
    }
    state.handoffCandidate = newestRemote;

    if (hlSnap) {
      const map = new Map(state.highlights.map((h) => [h.id, h]));
      hlSnap.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) }));
      state.highlights = Array.from(map.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      saveScopedLocalState("highlights");
    }
    if (bmSnap) {
      const map = new Map(state.bookmarks.map((b) => [b.id, b]));
      bmSnap.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) }));
      state.bookmarks = Array.from(map.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      saveScopedLocalState("bookmarks");
    }

    await setDoc(userRef, {
      name: state.userDoc.name,
      email,
      photoDataUrl: state.userDoc.photoDataUrl,
      schoolName: state.userDoc.schoolName,
      termsAccepted: state.userDoc.termsAccepted,
      devices: state.devices,
      lastSeenAt: serverTimestamp()
    }, { merge: true }).catch(() => {});

    if (state.isAdmin && !isRunningInNativeApp()) {
      await loadAppSettingsAndCatalog();
    }

    verifyExternalPartnerBridges(email);
    computeFollowedNewReleases();
    syncPushTopics();
    applyAppBranding();
  } catch (err) {
    console.warn("User sync warning:", err.message);
  }
}

async function registerCurrentDevice(userRef) {
  const devId = getDeviceId();
  const devName = getDeviceName();
  const now = Date.now();
  const list = Array.isArray(state.devices) ? [...state.devices] : [];
  const idx = list.findIndex((d) => d.id === devId);
  if (idx >= 0) list[idx] = { ...list[idx], name: devName, lastActiveAt: now };
  else list.push({ id: devId, name: devName, addedAt: now, lastActiveAt: now });
  state.devices = list;
  if (userRef && !isEffectiveOffline()) updateDoc(userRef, { devices: list }).catch(() => {});
}

function checkDeviceLimitForBook(book) {
  if (!state.user || book.isLocal || book.freeRead || state.isAdmin) return true;
  const maxDev = getPartnerMaxDevices(book.partnerId);
  const myDevId = getDeviceId();
  const list = state.devices || [];
  if (list.length <= maxDev && list.some((d) => d.id === myDevId)) return true;
  if (list.length > maxDev) {
    openDevicesModal(maxDev, `وصل حسابك إلى الحد الأقصى المسموح به لهذا المزوّد (${maxDev} أجهزة). احذف جهازاً قديماً للمتابعة.`);
    return false;
  }
  return true;
}

async function verifyExternalPartnerBridges(email) {
  if (isEffectiveOffline() || !email) return;
  const partnersWithVerify = state.partners.filter((p) => p.verifyUrl && p.status !== "suspended");
  await Promise.all(partnersWithVerify.map(async (p) => {
    try {
      const url = `${p.verifyUrl.replace(/\/+$/, "")}?email=${encodeURIComponent(email)}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      state.partnerAccessMap[p.id] = {
        active: Boolean(data.active || data.subscribed),
        expiresAt: data.expiresAt || null,
        ownedBookIds: Array.isArray(data.ownedBookIds) ? data.ownedBookIds : []
      };
    } catch { /* ignore */ }
  }));
}

function getRelevantAdminNotifications() {
  const myTopics = new Set(["saad_all"]);
  if (getProMembershipInfo().isPro) myTopics.add("saad_pro");
  state.followedPartners.forEach((pid) => myTopics.add(`partner_${pid}`));
  state.followedAuthors.forEach((an) => myTopics.add(safeTopicSlug("author", an)));
  if (state.myCurriculumId) myTopics.add(`curr_${state.myCurriculumId}`);
  return (state.adminNotifications || []).filter((n) => !n.topic || myTopics.has(n.topic));
}

function computeFollowedNewReleases() {
  const cutoff = Date.now() - 86400000 * 30;
  const authKeys = new Set(state.followedAuthors.map(normalizeArabic));
  state.newReleases = getGeneralCloudBooks()
    .filter((b) =>
      (b.createdAtMs || 0) >= cutoff &&
      (state.followedPartners.includes(b.partnerId) || authKeys.has(normalizeArabic(b.authorName)))
    )
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, 15);

  const adminNotifs = getRelevantAdminNotifications();
  const hasAny = state.newReleases.length > 0 || adminNotifs.length > 0;
  $("btn-topbar-notifs")?.classList.toggle("hidden", !hasAny);

  const latestId = adminNotifs[0]?.id || state.newReleases[0]?.id || "";
  const seenId = localStorage.getItem(LS_KEYS.seenNotifId) || "";
  $("notifs-dot")?.classList.toggle("hidden", !latestId || latestId === seenId);
}

async function persistPrefs() {
  saveScopedLocalState("prefs");
  if (state.user && !isEffectiveOffline()) {
    setDoc(doc(db, "users", state.user.uid), { prefs: state.prefs }, { merge: true }).catch(() => {});
  }
}

async function persistLibraryAndShelves() {
  saveScopedLocalState("library");
  saveScopedLocalState("shelves");
  if (state.user && !isEffectiveOffline()) {
    setDoc(doc(db, "users", state.user.uid), { myLibrary: state.myLibrary, customShelves: state.customShelves }, { merge: true }).catch(() => {});
  }
}

async function persistStudentTools() {
  saveScopedLocalState("flashcards");
  saveScopedLocalState("planner");
  if (state.user && !isEffectiveOffline()) {
    setDoc(doc(db, "users", state.user.uid), { flashcards: state.flashcards, studyPlanner: state.studyPlanner }, { merge: true }).catch(() => {});
  }
}

function touchReadingStreak() {
  const today = new Date().toISOString().slice(0, 10);
  if (state.streak.lastDay === today) return;
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  state.streak = {
    count: state.streak.lastDay === yesterday ? (state.streak.count || 0) + 1 : 1,
    lastDay: today
  };
  saveScopedLocalState("streak");
  if (state.user && !isEffectiveOffline()) {
    setDoc(doc(db, "users", state.user.uid), { streak: state.streak }, { merge: true }).catch(() => {});
  }
}

function incrementTodayReadingMinutes(addMins = 1) {
  const today = new Date().toISOString().slice(0, 10);
  if (state.dailyRead.day !== today) state.dailyRead = { day: today, mins: 0 };
  state.dailyRead.mins += addMins;
  saveScopedLocalState("dailyRead");
}

async function persistBookProgress(book, data) {
  if (!book || state.reader.previewPercent > 0) return;
  touchReadingStreak();

  const pct = Math.min(100, Math.max(0, Math.round(Number(data.percent) || 0)));
  const payload = {
    bookId: book.id,
    bookTitle: book.title,
    authorName: book.authorName || "",
    isLocal: Boolean(book.isLocal),
    isCurriculum: Boolean(book.isCurriculum || getPartnerById(book.partnerId)?.type === "curriculum"),
    format: book.format || "pdf",
    cfi: data.cfi || "",
    page: data.page || 1,
    totalPages: data.totalPages || 1,
    percent: pct,
    chapterTitle: data.chapterTitle || "",
    deviceId: getDeviceId(),
    deviceName: getDeviceName(),
    updatedAt: Date.now()
  };

  state.progressMap[book.id] = payload;
  saveScopedLocalState("progress");

  if (book.isLocal || state.myLibrary[book.id]) {
    const prev = state.myLibrary[book.id] || { shelfId: "", addedAt: Date.now() };
    const nextStatus = pct >= 96 ? "finished" : (prev.status === "finished" ? "finished" : "reading");
    state.myLibrary[book.id] = { ...prev, status: nextStatus };
    persistLibraryAndShelves();
  }

  if (state.user && !isEffectiveOffline() && !book.isLocal) {
    setDoc(doc(db, "users", state.user.uid, "readingProgress", book.id), {
      ...payload,
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});
  }
}

/* ==========================================================================
   8. تهيئة وحدة البودكاست + البحث الذكي والتوصيات
   ========================================================================== */

const PodcastCtrl = createPodcastController({
  state,
  $,
  $$,
  escapeHtml,
  formatClock,
  formatDateAr,
  formatBytes,
  getSaadBridgeUrl,
  isEffectiveOffline,
  getProMembershipInfo,
  showToast,
  askAction,
  requireSignedIn,
  shareSmartLink,
  buildSmartLink,
  openAudioSleepModal: () => openModal("modal-audio-studio"),
  httpGetJsonDirect,
  httpGetTextDirect,
  loadVaultIndex,
  saveFollowedPodcasts: () => saveJsonLS(LS_KEYS.followedPodcasts, state.podcasts.followed),
  savePodcastProgress: () => saveJsonLS(LS_KEYS.podcastProgress, state.podcasts.progress)
});

function computeTasteProfile() {
  const categoryWeights = {};
  const authorWeights = {};
  const partnerWeights = {};

  Object.entries(state.myLibrary || {}).forEach(([bookId, entry]) => {
    const b = findBookById(bookId);
    if (!b || b.isLocal || b.isCurriculum || getPartnerById(b.partnerId)?.type === "curriculum") return;
    const w = entry.status === "finished" ? 5 : entry.status === "reading" ? 4 : 2;
    if (b.category) categoryWeights[b.category] = (categoryWeights[b.category] || 0) + w;
    if (b.authorName) authorWeights[b.authorName] = (authorWeights[b.authorName] || 0) + w;
    if (b.partnerId) partnerWeights[b.partnerId] = (partnerWeights[b.partnerId] || 0) + 2;
  });

  state.highlights.forEach((h) => {
    const b = findBookById(h.bookId);
    if (!b || b.isCurriculum) return;
    if (b.category) categoryWeights[b.category] = (categoryWeights[b.category] || 0) + 2;
    if (b.authorName) authorWeights[b.authorName] = (authorWeights[b.authorName] || 0) + 2;
  });

  state.followedPartners.forEach((pid) => { partnerWeights[pid] = (partnerWeights[pid] || 0) + 4; });
  state.followedAuthors.forEach((an) => { authorWeights[an] = (authorWeights[an] || 0) + 5; });
  return { categoryWeights, authorWeights, partnerWeights };
}

function getEngagementScore(book) {
  const avg = Number(book.avgRating) || 0;
  const rCnt = Number(book.ratingCount) || 0;
  const revCnt = Number(book.reviewsCount) || 0;
  const likes = Number(book.likesCount) || 0;
  const reads = Number(book.readsCount) || 0;
  const partnerFollowers = Number(getPartnerById(book.partnerId)?.followersCount) || 0;
  return (avg * Math.log2(rCnt + 2) * 3.4) + (revCnt * 1.8) + (likes * 0.9) + (reads * 0.25) + Math.log2(partnerFollowers + 1);
}

function getTrendingBooks(limitCount = 10) {
  return getGeneralCloudBooks().map((b) => ({ book: b, score: getEngagementScore(b) })).sort((a, b) => b.score - a.score).slice(0, limitCount).map((x) => x.book);
}

function getRecommendedBooks(limitCount = 10) {
  const taste = computeTasteProfile();
  return getGeneralCloudBooks()
    .filter((b) => state.myLibrary[b.id]?.status !== "finished")
    .map((b) => {
      let score = getEngagementScore(b) * 0.45;
      if (b.category && taste.categoryWeights[b.category]) score += taste.categoryWeights[b.category] * 3.2;
      if (b.authorName && taste.authorWeights[b.authorName]) score += taste.authorWeights[b.authorName] * 4.2;
      if (b.partnerId && taste.partnerWeights[b.partnerId]) score += taste.partnerWeights[b.partnerId] * 2.5;
      if (canReadBook(b)) score += 2.5;
      return { book: b, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limitCount)
    .map((x) => x.book);
}

function getRisingNewBooks(limitCount = 10) {
  const now = Date.now();
  return getGeneralCloudBooks()
    .map((b) => {
      const ageDays = Math.max(1, (now - (b.createdAtMs || (now - 86400000 * 60))) / 86400000);
      return { book: b, score: Math.max(0, 45 - ageDays) * 0.6 + getEngagementScore(b) / Math.pow(ageDays + 2, 0.35) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limitCount)
    .map((x) => x.book);
}

function getAllUniqueAuthors() {
  const map = new Map();
  state.authorsCatalog.forEach((a) => {
    const k = normalizeArabic(a.name);
    if (k) map.set(k, { name: a.name, photoUrl: a.photoUrl || "", bio: a.bio || "", verified: Boolean(a.verified) });
  });
  getGeneralCloudBooks().forEach((b) => {
    const n = String(b.authorName || "").trim();
    const k = normalizeArabic(n);
    if (k && !map.has(k)) map.set(k, { name: n, photoUrl: "", bio: "", verified: false });
  });
  return Array.from(map.values());
}

function openSmartSearchModal() {
  openModal("modal-smart-search");
  const inp = $("smart-search-input");
  if (inp) { inp.value = ""; inp.focus(); }
  $("btn-clear-smart-search")?.classList.add("hidden");
  renderSmartSearchSuggestions();
  $("smart-search-results")?.classList.add("hidden");
  $("smart-search-suggestions")?.classList.remove("hidden");
}

function renderSmartSearchSuggestions() {
  const wrap = $("smart-search-suggestions");
  if (!wrap) return;
  const off = isEffectiveOffline();
  let html = "";

  if (state.recentSearches.length) {
    html += `<div class="sug-group"><h4>عمليات بحثك الأخيرة</h4><div class="sug-chips">${state.recentSearches.slice(0, 6).map((q) => `<button type="button" class="pill-chip" data-smart-q="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join("")}</div></div>`;
  }

  const taste = computeTasteProfile();
  const topCats = Object.entries(taste.categoryWeights).sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
  const topAuthors = Object.entries(taste.authorWeights).sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
  const fallbackCats = !topCats.length && !off ? Array.from(new Set(getGeneralCloudBooks().map((b) => b.category).filter(Boolean))).slice(0, 5) : topCats;

  if (fallbackCats.length || topAuthors.length) {
    html += `<div class="sug-group"><h4>مقترحات تفهم ذائقتك</h4><div class="sug-chips">${[...topAuthors, ...fallbackCats].map((term) => `<button type="button" class="pill-chip" data-smart-q="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}</div></div>`;
  }

  const recentOpen = Object.values(state.progressMap || {}).filter((p) => !p.isCurriculum && findBookById(p.bookId)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 3);
  if (recentOpen.length) {
    html += `<div class="sug-group"><h4>أكمل من حيث توقفت</h4>${recentOpen.map((p) => {
      const b = findBookById(p.bookId);
      return `<button type="button" class="search-res-item" data-open-book-page="${escapeHtml(b.id)}">${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" class="search-res-thumb" alt="">` : `<div class="search-res-thumb">${escapeHtml((b.title || "ص").slice(0, 1))}</div>`}<div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.85rem;">${escapeHtml(b.title)}</strong><span class="field-hint">${p.percent || 0}% · ${escapeHtml(b.authorName || "")}</span></div></button>`;
    }).join("")}</div>`;
  }

  wrap.innerHTML = html || `<p class="field-hint" style="text-align:center;padding:18px;">ابحث عن كتاب، مؤلف، مكتبة، أو جملة من اقتباساتك.</p>`;
}

function runSmartSearch(rawQuery) {
  const qNorm = normalizeArabic(rawQuery);
  const resEl = $("smart-search-results");
  const sugEl = $("smart-search-suggestions");
  $("btn-clear-smart-search")?.classList.toggle("hidden", !rawQuery.trim());

  if (!qNorm) {
    resEl?.classList.add("hidden");
    sugEl?.classList.remove("hidden");
    return;
  }

  sugEl?.classList.add("hidden");
  resEl?.classList.remove("hidden");

  const qWords = qNorm.split(" ").filter(Boolean);
  const taste = computeTasteProfile();
  const off = isEffectiveOffline();
  const pool = off
    ? [...state.localBooks, ...getGeneralCloudBooks().filter((b) => state.offlineIds.has(b.id))]
    : [...state.localBooks, ...getGeneralCloudBooks()];

  const scoredBooks = pool.map((b) => {
    const titleWords = normalizeArabic(b.title).split(" ");
    const authorWords = normalizeArabic(b.authorName).split(" ");
    const catWords = normalizeArabic(b.category).split(" ");
    const sumNorm = normalizeArabic(b.summary);
    let score = 0;
    for (const qw of qWords) {
      let best = 0;
      for (const tw of titleWords) best = Math.max(best, fuzzyWordScore(qw, tw) * 4);
      for (const aw of authorWords) best = Math.max(best, fuzzyWordScore(qw, aw) * 3);
      for (const cw of catWords) best = Math.max(best, fuzzyWordScore(qw, cw) * 2.2);
      if (sumNorm.includes(qw)) best = Math.max(best, 1.4);
      score += best;
    }
    if (score > 0) {
      if (canReadBook(b)) score += 1.2;
      if (b.category && taste.categoryWeights[b.category]) score += 0.8;
      score += Math.min(2, getEngagementScore(b) * 0.08);
    }
    return { book: b, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 10);

  const matchedAuthors = off ? [] : getAllUniqueAuthors().filter((a) => normalizeArabic(a.name).includes(qNorm)).slice(0, 4);
  const matchedProviders = off ? [] : getGeneralProviders().filter((p) => normalizeArabic(`${p.name} ${p.bio || ""}`).includes(qNorm)).slice(0, 4);
  const matchedHighlights = state.highlights.filter((h) => normalizeArabic(`${h.text} ${h.note || ""} ${h.bookTitle || ""}`).includes(qNorm)).slice(0, 4);

  let html = "";
  matchedAuthors.forEach((a) => {
    html += `<button type="button" class="search-res-item" data-open-author="${escapeHtml(a.name)}"><div class="search-res-thumb" style="border-radius:50%;overflow:hidden;">${a.photoUrl ? `<img src="${escapeHtml(a.photoUrl)}" style="width:100%;height:100%;object-fit:cover;" alt="">` : `<span class="ms-icon">history_edu</span>`}</div><div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(a.name)}</strong><span class="field-hint">صفحة مؤلف</span></div></button>`;
  });
  matchedProviders.forEach((p) => {
    html += `<button type="button" class="search-res-item" data-open-provider="${escapeHtml(p.id)}"><div class="search-res-thumb" style="border-radius:50%;overflow:hidden;">${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" style="width:100%;height:100%;object-fit:cover;" alt="">` : escapeHtml((p.name || "ص").slice(0, 1))}</div><div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(p.name)}</strong><span class="field-hint">${p.isSaadOwned ? "كتب ص" : "مكتبة رقمية"}</span></div></button>`;
  });
  scoredBooks.forEach(({ book: b }) => {
    const partner = getPartnerById(b.partnerId);
    const badge = b.isLocal ? "جهازك" : (b.freeRead ? "مجاني" : (canReadBook(b) ? "Pro ✓" : "Pro"));
    html += `<button type="button" class="search-res-item" data-open-book-page="${escapeHtml(b.id)}">${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" class="search-res-thumb" alt="">` : `<div class="search-res-thumb">${escapeHtml((b.title || "ص").slice(0, 1))}</div>`}<div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(b.title)}</strong><span class="field-hint">${escapeHtml(b.authorName || partner?.name || "")}${b.avgRating ? ` · ★ ${Number(b.avgRating).toFixed(1)}` : ""}</span></div><span class="pill-tag ${badge.includes("Pro") ? "pill-pro" : "pill-neutral"}">${escapeHtml(badge)}</span></button>`;
  });
  matchedHighlights.forEach((h) => {
    html += `<button type="button" class="search-res-item" data-jump-hl="${escapeHtml(h.id)}"><span class="ms-icon" style="color:var(--accent);">format_quote</span><div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.81rem;">«${escapeHtml(h.text.slice(0, 88))}»</strong><span class="field-hint">${escapeHtml(h.bookTitle || "")}</span></div></button>`;
  });
  if (!off && rawQuery.trim().length >= 2) {
    html += `<button type="button" class="search-res-item" data-search-in-podcasts="${escapeHtml(rawQuery.trim())}"><span class="ms-icon" style="color:var(--brand);">podcasts</span><div style="flex:1;min-width:0;"><strong style="display:block;font-size:0.85rem;">البحث عن «${escapeHtml(rawQuery.trim())}» في البودكاست</strong><span class="field-hint">انتقال فوري إلى عالم البودكاست</span></div></button>`;
  }

  resEl.innerHTML = html || `<p class="field-hint" style="text-align:center;padding:18px;">لا توجد نتائج مطابقة لـ «${escapeHtml(rawQuery)}».</p>`;
}

function recordSearchQuery(q) {
  const clean = String(q || "").trim();
  if (clean.length < 2) return;
  state.recentSearches = [clean, ...state.recentSearches.filter((x) => x !== clean)].slice(0, 10);
  saveJsonLS(LS_KEYS.recentSearches, state.recentSearches);
}

/* ==========================================================================
   9. استيراد الكتب المحلية بخصوصية كاملة وحفظها على القرص + الرفوف المخصصة
   ========================================================================== */

async function extractLocalBookMeta(file, buffer) {
  const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
  const cleanTitle = file.name.replace(/\.(epub|pdf)$/i, "").replace(/[_-]+/g, " ").trim() || "كتاب بدون عنوان";
  const meta = { title: cleanTitle, authorName: "ملف من جهازك", coverUrl: "", format: isPdf ? "pdf" : "epub" };

  if (!isPdf) {
    try {
      await ensureEpubEngine();
      const book = window.ePub(buffer.slice(0));
      await book.ready;
      const md = await book.loaded.metadata;
      if (md?.title) meta.title = md.title.trim();
      if (md?.creator) meta.authorName = md.creator.trim();
      const coverHref = await book.coverUrl().catch(() => null);
      if (coverHref) {
        const resp = await fetch(coverHref);
        meta.coverUrl = await compressImageFile(await resp.blob(), 300, 440, false, 0.72);
      }
      book.destroy();
    } catch { /* fallback */ }
  } else {
    try {
      const pdfjs = await ensurePdfEngine();
      const opts = { data: buffer.slice(0), useSystemFonts: true };
      if (!isEffectiveOffline()) { opts.cMapUrl = PDF_CMAP_URL; opts.cMapPacked = true; opts.standardFontDataUrl = PDF_STD_FONTS_URL; }
      const pdf = await pdfjs.getDocument(opts).promise;
      const page = await pdf.getPage(1);
      const vp = page.getViewport({ scale: 0.45 });
      const canvas = document.createElement("canvas");
      canvas.width = vp.width;
      canvas.height = vp.height;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
      meta.coverUrl = canvas.toDataURL("image/jpeg", 0.72);
      pdf.destroy();
    } catch { /* fallback */ }
  }
  return meta;
}

async function handleImportLocalFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => /\.(epub|pdf)$/i.test(f.name));
  if (!files.length) return showToast("صيغة غير مدعومة", "يرجى اختيار ملفات EPUB أو PDF فقط.", "warning");

  let added = 0;
  let lastBookId = null;
  for (const file of files) {
    try {
      const buffer = await file.arrayBuffer();
      const meta = await extractLocalBookMeta(file, buffer);
      const id = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await Vault.putLocal({
        id,
        title: meta.title,
        authorName: meta.authorName,
        summary: `ملف محلي (${meta.format.toUpperCase()}) بحجم ${formatBytes(file.size)}.`,
        format: meta.format,
        coverUrl: meta.coverUrl,
        size: file.size,
        addedAt: Date.now(),
        buffer
      });
      state.myLibrary[id] = { status: "want", shelfId: "", addedAt: Date.now() };
      lastBookId = id;
      added += 1;
    } catch (err) {
      showToast("تعذّر استيراد الملف", `${file.name}: ${err.message}`, "error");
    }
  }

  if (added > 0) {
    await persistLibraryAndShelves();
    await loadVaultIndex();
    renderAllViews();
    showToast("أُضيف إلى مكتبتك", `تم حفظ ${added} ملف محلياً بخصوصية كاملة.`, "success");
    if (added === 1 && lastBookId) openBookPage(lastBookId);
  }
}

function openEditLocalBookModal(bookId) {
  const book = state.localBooks.find((b) => b.id === bookId);
  if (!book) return;
  state.editingLocalBookId = bookId;
  state.pendingLocalCoverDataUrl = book.coverUrl || "";
  $("edit-local-title").value = book.title || "";
  $("edit-local-author").value = book.authorName || "";
  $("edit-local-summary").value = book.summary || "";
  $("edit-local-cover-preview").innerHTML = book.coverUrl ? `<img src="${escapeHtml(book.coverUrl)}" alt="">` : `<span class="ms-icon">book</span>`;
  openModal("modal-edit-local-book");
}

async function saveEditedLocalBook(e) {
  e.preventDefault();
  const id = state.editingLocalBookId;
  if (!id) return;
  const rec = await Vault.getLocal(id);
  if (!rec) return;

  rec.title = $("edit-local-title").value.trim() || rec.title;
  rec.authorName = $("edit-local-author").value.trim() || "ملف من جهازك";
  rec.summary = $("edit-local-summary").value.trim();
  if (state.pendingLocalCoverDataUrl) rec.coverUrl = state.pendingLocalCoverDataUrl;

  await Vault.putLocal(rec);
  await loadVaultIndex();
  closeAllModals();
  renderAllViews();
  if (state.activeView === "book" && state.activeBookId === id) openBookPage(id, false);
  showToast("تم حفظ التعديلات", "", "success", 2200);
}

function openCustomShelvesModal(assignForBookId = null) {
  state.assigningShelfBookId = assignForBookId;
  $("custom-shelves-modal-title").textContent = assignForBookId ? "ضمّ الكتاب إلى رف مخصص" : "رفوفي ومجموعاتي المخصصة";
  renderCustomShelvesModalList();
  openModal("modal-custom-shelves");
}

function renderCustomShelvesModalList() {
  const listEl = $("custom-shelves-modal-list");
  if (!listEl) return;
  const currentBookShelf = state.assigningShelfBookId ? (state.myLibrary[state.assigningShelfBookId]?.shelfId || "") : "";
  if (!state.customShelves.length) {
    listEl.innerHTML = `<p class="field-hint" style="text-align:center;padding:10px;">لم تنشئ أي رف مخصص بعد.</p>`;
    return;
  }
  listEl.innerHTML = state.customShelves.map((sh) => `
    <div class="bookmark-row" style="padding:9px 12px;">
      <strong class="safe-text" style="font-size:0.86rem;">${escapeHtml(sh.name)}</strong>
      <div class="inline-actions">
        ${state.assigningShelfBookId
          ? `<button type="button" class="btn ${currentBookShelf === sh.id ? "btn-primary" : "btn-soft"} btn-xs" data-assign-shelf-id="${escapeHtml(sh.id)}">${currentBookShelf === sh.id ? "مختار ✓" : "اختيار"}</button>`
          : `<button type="button" class="btn btn-danger btn-xs" data-del-shelf-id="${escapeHtml(sh.id)}">حذف</button>`
        }
      </div>
    </div>`).join("");
}

/* ==================== نهاية الجزء 1 من 2 (الصق الجزء 2 أسفل هذا السطر مباشرة) ==================== */
/* ==========================================================================
   تطبيق «ص» (saad-app) — المحرك البرمجي الرسمي v3.0.0 (الجزء 2 من 2)
   - عرض العوالم الستة + حدود الزائر + نوافذ التأكيد لكل إجراء مهم
   - مشاركة الملفات المحلية باسمها المعدّل + تحميل الكتب القابل للاستئناف (%)
   - القارئ المحسّن (PDF طبقة النص الرسمية + EPUB + القراءة من القرص المحلي)
   - إشعارات الإدارة + التحديث الذاتي + إضافات الأندرويد الأصلية + الإقلاع الفوري
   ========================================================================== */

/* ==========================================================================
   10. التنقل وبناء واجهات مكتبتي، استكشاف، الشركاء، المؤلفين، والمناهج
   ========================================================================== */

function navigateToView(viewName, resetStack = false) {
  if (isEffectiveOffline() && ["discover", "provider", "author", "curricula"].includes(viewName)) {
    viewName = "library";
  }
  state.activeView = viewName;
  if (resetStack) {
    state.navStack = [viewName];
  } else if (state.navStack[state.navStack.length - 1] !== viewName) {
    state.navStack.push(viewName);
    if (state.navStack.length > 12) state.navStack.shift();
  }

  $$(".view-section").forEach((s) => s.classList.toggle("active", s.id === `view-${viewName}`));
  const dockView = ["provider", "author", "book"].includes(viewName) ? (state.navStack[0] || "library") : viewName;
  $$(".dock-btn[data-dock-view]").forEach((b) => b.classList.toggle("active", b.dataset.dockView === dockView));

  if (viewName === "podcasts") {
    $("podcast-detail-panel")?.classList.add("hidden");
    $("podcasts-home-panel")?.classList.remove("hidden");
    if (!isEffectiveOffline()) PodcastCtrl.loadCatalog(state.podcasts.activeTab === "global" ? "global" : "arabic");
    else PodcastCtrl.renderView();
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function navigateBack() {
  if (state.navStack.length > 1) {
    state.navStack.pop();
    const prev = state.navStack[state.navStack.length - 1] || "library";
    navigateToView(prev, false);
  } else {
    navigateToView("library", true);
  }
}

function renderAllViews() {
  applyOfflineModeUI();
  renderHandoffBanner();
  renderContinueRail();
  renderLibraryView();
  if (!isEffectiveOffline()) {
    renderDiscoverView();
    renderCurriculaView();
  }
  if (state.activeView === "podcasts") PodcastCtrl.renderView();
  renderQuotesView();
  renderProfileView();
}

function renderHandoffBanner() {
  const banner = $("handoff-banner");
  const cand = state.handoffCandidate;
  if (!banner) return;
  const book = cand ? findBookById(cand.bookId) : null;
  if (!book || isEffectiveOffline()) {
    banner.classList.add("hidden");
    return;
  }
  $("handoff-title").textContent = `أكمل «${book.title}»`;
  $("handoff-sub").textContent = `${cand.chapterTitle || `${cand.percent || 0}%`} — من جهاز ${cand.deviceName || "آخر"}`;
  $("btn-handoff-resume").onclick = () => {
    state.handoffCandidate = null;
    banner.classList.add("hidden");
    openBookReader(book.id);
  };
  banner.classList.remove("hidden");
}

function renderContinueRail() {
  const sec = $("continue-rail-section");
  const track = $("continue-rail-track");
  if (!sec || !track) return;

  const limitCount = Math.max(1, Number(state.prefs.continueCount) || 5);
  const entries = Object.values(state.progressMap || {})
    .filter((p) => {
      if (!p || p.isCurriculum) return false;
      const b = findBookById(p.bookId);
      if (!b) return false;
      if (isEffectiveOffline() && !b.isLocal && !state.offlineIds.has(b.id)) return false;
      return true;
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, limitCount);

  if (!entries.length) {
    sec.classList.add("hidden");
    return;
  }

  sec.classList.remove("hidden");
  track.innerHTML = entries.map((p) => {
    const b = findBookById(p.bookId);
    const pct = Math.min(100, Math.max(0, Number(p.percent) || 0));
    return `
      <article class="continue-card-item glass-panel" data-resume-book="${escapeHtml(b.id)}" role="button" tabindex="0">
        <div class="continue-card-cover">
          ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" alt="">` : `<span>${escapeHtml((b.title || "ص").slice(0, 1))}</span>`}
        </div>
        <div class="continue-card-meta">
          <h3 class="safe-text">${escapeHtml(b.title)}</h3>
          <p class="safe-text">${escapeHtml(b.authorName || "")}</p>
          <div class="progress-track"><span class="progress-fill" style="width:${pct}%"></span></div>
          <span class="field-hint">${pct >= 98 ? "مكتمل ✓" : `${pct}% · ${escapeHtml(p.chapterTitle || "متابعة")}`}</span>
        </div>
      </article>`;
  }).join("");
}

function getMyLibraryBooks() {
  const map = new Map();
  state.localBooks.forEach((b) => map.set(b.id, b));
  Object.keys(state.myLibrary || {}).forEach((id) => {
    const b = findBookById(id);
    if (!b || b.isCurriculum || getPartnerById(b.partnerId)?.type === "curriculum") return;
    if (isEffectiveOffline() && !b.isLocal && !state.offlineIds.has(b.id)) return;
    map.set(id, b);
  });

  return Array.from(map.values()).sort((a, b) => {
    const tA = state.progressMap[a.id]?.updatedAt || state.myLibrary[a.id]?.addedAt || a.addedAt || 0;
    const tB = state.progressMap[b.id]?.updatedAt || state.myLibrary[b.id]?.addedAt || b.addedAt || 0;
    return tB - tA;
  });
}

function buildBookCardHtml(book) {
  const prog = state.progressMap[book.id];
  const pct = prog ? Math.min(100, Math.max(0, Number(prog.percent) || 0)) : 0;
  const accessible = canReadBook(book);
  const isOffline = book.isLocal || state.offlineIds.has(book.id);
  const dlTask = !book.isLocal ? SaadDownloader.getTask(`book_${book.id}`) : null;
  const partner = getPartnerById(book.partnerId);
  const isCurr = Boolean(book.isCurriculum || partner?.type === "curriculum");

  let topChip = "";
  if (book.isLocal) {
    topChip = `<span class="book-mini-chip">${escapeHtml(String(book.format || "pdf").toUpperCase())}</span>`;
  } else if (isCurr) {
    topChip = book.term ? `<span class="book-mini-chip chip-saad">${escapeHtml(book.term)}</span>` : "";
  } else if (book.freeRead) {
    topChip = `<span class="book-mini-chip chip-free">مجاني</span>`;
  } else if (accessible) {
    topChip = `<span class="book-mini-chip chip-pro"><span class="ms-icon">workspace_premium</span><span>Pro ✓</span></span>`;
  } else {
    topChip = `<span class="book-mini-chip chip-pro"><span class="ms-icon">lock</span><span>Pro</span></span>`;
  }

  let rightChip = "";
  if (dlTask && (dlTask.status === "downloading" || dlTask.status === "paused")) {
    rightChip = `<span class="book-mini-chip chip-offline" dir="ltr">${dlTask.percent}%</span>`;
  } else if (isOffline && !book.isLocal) {
    rightChip = `<span class="book-mini-chip chip-offline" title="محفوظ بدون إنترنت"><span class="ms-icon">offline_pin</span></span>`;
  } else if (book.avgRating) {
    rightChip = `<span class="book-mini-chip">★ ${Number(book.avgRating).toFixed(1)}</span>`;
  }

  const coverHtml = book.coverUrl
    ? `<img src="${escapeHtml(book.coverUrl)}" class="book-cover-img" alt="${escapeHtml(book.title)}" loading="lazy">`
    : `<div class="book-cover-placeholder ${book.isLocal ? "is-local" : ""}">
         <strong>${escapeHtml(book.title)}</strong>
         <span>${escapeHtml(String(book.format || "pdf").toUpperCase())}</span>
       </div>`;

  return `
    <article class="book-card" data-open-book-page="${escapeHtml(book.id)}" tabindex="0" role="button">
      <div class="book-cover-wrap">
        ${coverHtml}
        <div class="book-badges-top">${topChip}${rightChip}</div>
        ${pct > 0 ? `<div class="book-progress-bar"><span style="width:${pct}%"></span></div>` : ""}
      </div>
      <div class="book-info">
        <h4 class="book-title safe-text">${escapeHtml(book.title)}</h4>
        <p class="book-author safe-text">${escapeHtml(book.authorName || partner?.name || "")}</p>
      </div>
    </article>`;
}

function getShelfColsCount() {
  const w = window.innerWidth;
  if (w <= 400) return 2;
  if (w <= 860) return 3;
  return 5;
}

function renderBooksIntoContainer(container, list, mode = "grid", emptyHtml = "") {
  if (!container) return;
  container.className = `books-collection mode-${mode}`;
  if (!list.length) {
    container.innerHTML = emptyHtml;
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

function renderLibraryView() {
  const all = getMyLibraryBooks();
  const statusOf = (b) => state.myLibrary[b.id]?.status || (state.progressMap[b.id]?.percent >= 96 ? "finished" : (state.progressMap[b.id]?.percent > 0 ? "reading" : "want"));

  $("cnt-lib-all").textContent = all.length;
  $("cnt-lib-reading").textContent = all.filter((b) => statusOf(b) === "reading").length;
  $("cnt-lib-want").textContent = all.filter((b) => statusOf(b) === "want").length;
  $("cnt-lib-finished").textContent = all.filter((b) => statusOf(b) === "finished").length;
  $("cnt-lib-local").textContent = all.filter((b) => b.isLocal).length;
  $("cnt-lib-offline").textContent = all.filter((b) => b.isLocal || state.offlineIds.has(b.id)).length;

  const shelvesBar = $("custom-shelves-bar");
  if (shelvesBar) {
    if (state.customShelves.length) {
      shelvesBar.classList.remove("hidden");
      shelvesBar.innerHTML = `
        <button type="button" class="pill-chip ${!state.activeCustomShelfId ? "active" : ""}" data-pick-custom-shelf="">كل الرفوف</button>
        ${state.customShelves.map((sh) => `
          <button type="button" class="pill-chip ${state.activeCustomShelfId === sh.id ? "active" : ""}" data-pick-custom-shelf="${escapeHtml(sh.id)}">
            <span class="ms-icon" style="font-size:15px;">folder</span><span>${escapeHtml(sh.name)}</span>
          </button>`).join("")}`;
    } else {
      shelvesBar.classList.add("hidden");
    }
  }

  let filtered = all;
  if (state.activeCustomShelfId) filtered = filtered.filter((b) => state.myLibrary[b.id]?.shelfId === state.activeCustomShelfId);
  switch (state.libFilter) {
    case "reading": filtered = filtered.filter((b) => statusOf(b) === "reading"); break;
    case "want": filtered = filtered.filter((b) => statusOf(b) === "want"); break;
    case "finished": filtered = filtered.filter((b) => statusOf(b) === "finished"); break;
    case "local": filtered = filtered.filter((b) => b.isLocal); break;
    case "offline": filtered = filtered.filter((b) => b.isLocal || state.offlineIds.has(b.id)); break;
  }

  const mode = state.prefs.displayMode === "grid" ? "grid" : "shelf";
  $$(".display-btn").forEach((b) => b.classList.toggle("active", b.dataset.displayMode === mode));
  $$("[data-lib-filter]").forEach((b) => b.classList.toggle("active", b.dataset.libFilter === state.libFilter));

  const emptyHtml = `
    <div class="empty-state">
      <span class="ms-icon" style="font-size:42px;color:var(--brand);opacity:0.55;">shelves</span>
      <p class="empty-state-title">مكتبتك الخاصة تنتظر اختياراتك</p>
      <p class="empty-state-desc">اختر ملف PDF أو EPUB من جهازك لإضافته بخصوصية تامة، أو تصفّح «استكشاف» لضم الكتب التي تعجبك.</p>
      <div class="inline-actions" style="justify-content:center;margin-top:14px;">
        <button type="button" class="btn btn-primary btn-sm" id="btn-empty-import-local">
          <span class="ms-icon">upload_file</span><span>إضافة ملف من جهازي</span>
        </button>
        ${!isEffectiveOffline() ? `<button type="button" class="btn btn-soft btn-sm" id="btn-empty-goto-discover"><span class="ms-icon">explore</span><span>تصفح استكشاف</span></button>` : ""}
      </div>
    </div>`;

  renderBooksIntoContainer($("library-books-container"), filtered, mode, emptyHtml);
  $("btn-empty-import-local")?.addEventListener("click", () => $("input-import-book")?.click());
  $("btn-empty-goto-discover")?.addEventListener("click", () => navigateToView("discover", true));
}

function renderDiscoverView() {
  const providers = getGeneralProviders();
  const strip = $("discover-providers-strip");
  if (strip) {
    strip.innerHTML = providers.length
      ? providers.map((p) => `
          <button type="button" class="provider-circle-item" data-open-provider="${escapeHtml(p.id)}">
            <div class="provider-circle-avatar">
              ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}" loading="lazy">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
            </div>
            <span class="provider-circle-name">${escapeHtml(p.name)}</span>
          </button>`).join("")
      : `<p class="field-hint">لم تُضف مكتبات أو دور نشر بعد.</p>`;
  }

  const trending = getTrendingBooks(10);
  if ($("discover-trending-section") && $("discover-trending-track")) {
    $("discover-trending-section").classList.toggle("hidden", trending.length === 0);
    $("discover-trending-track").innerHTML = trending.map(buildBookCardHtml).join("");
  }

  const recs = getRecommendedBooks(10);
  if ($("discover-foryou-section") && $("discover-foryou-track")) {
    $("discover-foryou-section").classList.toggle("hidden", recs.length === 0);
    $("discover-foryou-track").innerHTML = recs.map(buildBookCardHtml).join("");
  }

  const rising = getRisingNewBooks(10);
  if ($("discover-rising-section") && $("discover-rising-track")) {
    $("discover-rising-section").classList.toggle("hidden", rising.length === 0);
    $("discover-rising-track").innerHTML = rising.map(buildBookCardHtml).join("");
  }

  let list = getGeneralCloudBooks();
  $$("[data-disc-filter]").forEach((b) => b.classList.toggle("active", b.dataset.discFilter === state.discFilter));
  if (state.discFilter === "saad") list = list.filter((b) => getPartnerById(b.partnerId)?.isSaadOwned);
  else if (state.discFilter === "free") list = list.filter((b) => b.freeRead === true);
  else if (state.discFilter === "pro") list = list.filter((b) => !b.freeRead);
  else if (state.discFilter === "accessible") list = list.filter((b) => canReadBook(b));

  renderBooksIntoContainer($("discover-books-grid"), list, "grid", `
    <div class="empty-state">
      <span class="ms-icon" style="font-size:40px;color:var(--brand);opacity:0.5;">explore</span>
      <p class="empty-state-title">لا توجد إصدارات في هذا التصنيف حالياً</p>
    </div>`);
}

function openProviderPage(partnerId) {
  const p = getPartnerById(partnerId);
  if (!p) return;
  state.activeProviderId = partnerId;
  navigateToView("provider");

  $("provider-crumb").textContent = p.isSaadOwned ? "مكتبة تابعة لـ ص" : "مكتبة رقمية";
  $("provider-hero-name").textContent = p.name;
  $("provider-hero-bio").textContent = p.bio || "";
  $("provider-saad-badge").classList.toggle("hidden", !p.isSaadOwned);

  const logo = $("provider-hero-logo");
  const fb = $("provider-hero-fallback");
  if (p.logoUrl) {
    logo.src = p.logoUrl;
    logo.classList.remove("hidden");
    fb.classList.add("hidden");
  } else {
    logo.classList.add("hidden");
    fb.textContent = (p.name || "ص").slice(0, 1);
    fb.classList.remove("hidden");
  }

  const books = getGeneralCloudBooks().filter((b) => b.partnerId === partnerId);
  $("provider-books-count").textContent = `${books.length} كتاب`;
  $("provider-followers-count").textContent = `${Number(p.followersCount) || 0} متابع`;

  const following = state.followedPartners.includes(partnerId);
  const fBtn = $("btn-provider-follow");
  fBtn.className = `btn ${following ? "btn-soft" : "btn-primary"} btn-sm`;
  fBtn.innerHTML = `<span class="ms-icon">${following ? "notifications_active" : "notifications_none"}</span><span>${following ? "متابَع ✓" : "متابعة"}</span>`;
  fBtn.onclick = () => toggleFollowPartner(partnerId);

  const visitBtn = $("btn-provider-visit-site");
  const isDisconnecting = p.status === "disconnecting";
  const isInterrupted = p.status === "interrupted_tech" || p.status === "interrupted_legal";
  if (p.websiteUrl && !isDisconnecting && !isInterrupted) {
    try {
      const urlObj = new URL(p.websiteUrl);
      if (state.user?.email) urlObj.searchParams.set("saad_email", state.user.email);
      visitBtn.href = urlObj.toString();
      visitBtn.classList.remove("hidden");
    } catch { visitBtn.classList.add("hidden"); }
  } else {
    visitBtn.classList.add("hidden");
  }

  const notice = $("provider-status-notice");
  const noticeText = $("provider-status-notice-text");
  if (isDisconnecting) {
    noticeText.textContent = p.statusMessage || "توقّف استقبال التفعيلات الجديدة لهذه المكتبة عبر تطبيق ص؛ تبقى الإصدارات متاحة للقراءة للمشتركين الحاليين حتى نهاية مدة اشتراكهم.";
    notice.classList.remove("hidden");
  } else if (p.status === "interrupted_tech") {
    noticeText.textContent = p.statusMessage || "الخدمة متوقفة مؤقتاً لأسباب تقنية لدى مزوّد المحتوى، وجارٍ العمل على استعادتها.";
    notice.classList.remove("hidden");
  } else if (p.status === "interrupted_legal") {
    noticeText.textContent = p.statusMessage || "توقّف ربط هذه المكتبة لأسباب تنظيمية خارجة عن إرادة تطبيق ص.";
    notice.classList.remove("hidden");
  } else {
    notice.classList.add("hidden");
  }

  renderBooksIntoContainer($("provider-books-grid"), books, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد كتب منشورة هنا حالياً</p></div>`);
}

async function toggleFollowPartner(partnerId) {
  if (!requireSignedIn("متابعة المكتبات وتلقي إشعارات الإصدارات الجديدة")) return;
  const partner = getPartnerById(partnerId);
  const exists = state.followedPartners.includes(partnerId);

  const apply = () => {
    if (exists) state.followedPartners = state.followedPartners.filter((id) => id !== partnerId);
    else state.followedPartners.push(partnerId);
    saveScopedLocalState("followed");

    if (partner) partner.followersCount = Math.max(0, (Number(partner.followersCount) || 0) + (exists ? -1 : 1));
    if (!isEffectiveOffline()) {
      updateDoc(doc(db, "users", state.user.uid), {
        followedPartners: exists ? arrayRemove(partnerId) : arrayUnion(partnerId)
      }).catch(() => {});
      updateDoc(doc(db, "partners", partnerId), { followersCount: increment(exists ? -1 : 1) }).catch(() => {});
      const fRef = doc(db, "partners", partnerId, "followers", state.user.uid);
      if (exists) deleteDoc(fRef).catch(() => {});
      else setDoc(fRef, { uid: state.user.uid, createdAt: serverTimestamp() }).catch(() => {});
    }

    computeFollowedNewReleases();
    syncPushTopics();
    if (state.activeView === "provider" && state.activeProviderId === partnerId) openProviderPage(partnerId);
    showToast(exists ? "تم إلغاء المتابعة" : "تمت المتابعة ✓", exists ? "" : "سيصلك إشعار فوري عند صدور أي كتاب جديد حتى والتطبيق مغلق.", "success", 2600);
  };

  if (exists) {
    askAction("إلغاء متابعة المكتبة", `هل تريد إلغاء متابعة «${partner?.name || "هذه المكتبة"}» وإيقاف إشعارات إصداراتها؟`, "إلغاء المتابعة", apply, "notifications_off");
  } else {
    apply();
  }
}

function openAuthorPage(rawAuthorName) {
  const name = String(rawAuthorName || "").trim();
  if (!name || name === "ملف من جهازك") return;
  state.activeAuthorName = name;
  navigateToView("author");

  const rec = getAuthorRecordByName(name);
  const displayName = rec?.name || name;
  const books = getGeneralCloudBooks().filter((b) => normalizeArabic(b.authorName) === normalizeArabic(displayName));

  $("author-hero-name").textContent = displayName;
  $("author-hero-bio").textContent = rec?.bio || "صفحة مؤلف تجمع أعماله المنشورة على منصة «ص».";
  $("author-verified-badge").classList.toggle("hidden", !rec?.verified);
  $("author-books-count").textContent = `${books.length} أعمال على ص`;

  const img = $("author-hero-photo");
  const icon = $("author-hero-icon");
  if (rec?.photoUrl) {
    img.src = rec.photoUrl;
    img.classList.remove("hidden");
    icon.classList.add("hidden");
  } else {
    img.classList.add("hidden");
    icon.classList.remove("hidden");
  }

  const socBtn = $("btn-author-social");
  if (rec?.socialUrl) { socBtn.href = rec.socialUrl; socBtn.classList.remove("hidden"); }
  else socBtn.classList.add("hidden");

  const isFollowing = state.followedAuthors.some((a) => normalizeArabic(a) === normalizeArabic(displayName));
  const fBtn = $("btn-author-follow");
  fBtn.className = `btn ${isFollowing ? "btn-soft" : "btn-primary"} btn-sm`;
  fBtn.innerHTML = `<span class="ms-icon">${isFollowing ? "notifications_active" : "notifications_none"}</span><span>${isFollowing ? "متابَع ✓" : "متابعة المؤلف"}</span>`;
  fBtn.onclick = () => toggleFollowAuthor(displayName);

  renderBooksIntoContainer($("author-books-grid"), books, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد أعمال إضافية لهذا المؤلف حالياً</p></div>`);
}

async function toggleFollowAuthor(authorName) {
  if (!requireSignedIn("متابعة المؤلفين وتلقي إشعارات إصداراتهم")) return;
  const norm = normalizeArabic(authorName);
  const exists = state.followedAuthors.some((a) => normalizeArabic(a) === norm);

  const apply = () => {
    if (exists) state.followedAuthors = state.followedAuthors.filter((a) => normalizeArabic(a) !== norm);
    else state.followedAuthors.push(authorName);
    saveScopedLocalState("followedAuthors");

    if (!isEffectiveOffline()) {
      setDoc(doc(db, "users", state.user.uid), { followedAuthors: state.followedAuthors }, { merge: true }).catch(() => {});
    }
    computeFollowedNewReleases();
    syncPushTopics();
    if (state.activeView === "author") openAuthorPage(authorName);
    showToast(exists ? "أُلغيت المتابعة" : "تمت متابعة المؤلف ✓", exists ? "" : "سيصلك إشعار فوري عند أي إصدار جديد للمؤلف.", "success", 2400);
  };

  if (exists) {
    askAction("إلغاء متابعة المؤلف", `هل تريد إلغاء متابعة «${authorName}»؟`, "إلغاء المتابعة", apply, "notifications_off");
  } else {
    apply();
  }
}

function renderCurriculaView() {
  const curricula = getCurriculumPartners();
  const adopted = curricula.find((c) => c.id === state.myCurriculumId) || null;
  const mySec = $("my-curriculum-section");
  const browseSec = $("browse-curricula-section");
  const prevSec = $("preview-curriculum-section");

  if (state.previewCurriculumId) {
    const prevCurr = curricula.find((c) => c.id === state.previewCurriculumId);
    if (prevCurr) {
      mySec.classList.add("hidden");
      browseSec.classList.add("hidden");
      prevSec.classList.remove("hidden");
      $("preview-curr-title").textContent = `${prevCurr.name} (للاطلاع فقط)`;
      $("btn-adopt-preview-curr").onclick = () => adoptCurriculum(prevCurr.id);
      const pBooks = state.cloudBooks.filter((b) => b.partnerId === prevCurr.id);
      renderBooksIntoContainer($("preview-curriculum-books"), pBooks, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد كتب مضافة في هذا المنهج بعد</p></div>`);
      return;
    }
  }

  prevSec.classList.add("hidden");
  browseSec.classList.remove("hidden");

  if (adopted) {
    mySec.classList.remove("hidden");
    $("my-curr-name").textContent = adopted.name;
    $("my-curr-country").textContent = adopted.country ? `${adopted.country}${adopted.stage ? ` · ${adopted.stage}` : ""}` : "منهج دراسي معتمد";
    $("my-curr-logo").innerHTML = adopted.logoUrl ? `<img src="${escapeHtml(adopted.logoUrl)}" alt="">` : `<span>${escapeHtml((adopted.name || "م").slice(0, 1))}</span>`;
    $("browse-curricula-title").textContent = "الاطلاع على مناهج أخرى (عرض فقط)";

    const myBooksAll = state.cloudBooks.filter((b) => b.partnerId === adopted.id);
    const termSet = new Set(Array.isArray(adopted.terms) ? adopted.terms.filter(Boolean) : []);
    myBooksAll.forEach((b) => { if (b.term) termSet.add(b.term); });
    const termsArr = Array.from(termSet);

    const termsBar = $("my-curr-terms-bar");
    if (termsBar) {
      if (termsArr.length > 0) {
        if (state.activeCurriculumTerm !== "all" && !termsArr.includes(state.activeCurriculumTerm)) state.activeCurriculumTerm = "all";
        termsBar.classList.remove("hidden");
        termsBar.innerHTML = `<button type="button" class="pill-chip ${state.activeCurriculumTerm === "all" ? "active" : ""}" data-curr-term="all">كل الفصول (${myBooksAll.length})</button>` +
          termsArr.map((t) => {
            const cnt = myBooksAll.filter((b) => b.term === t).length;
            return `<button type="button" class="pill-chip ${state.activeCurriculumTerm === t ? "active" : ""}" data-curr-term="${escapeHtml(t)}">${escapeHtml(t)} (${cnt})</button>`;
          }).join("");
      } else {
        termsBar.classList.add("hidden");
        state.activeCurriculumTerm = "all";
      }
    }

    const filteredBooks = state.activeCurriculumTerm === "all" ? myBooksAll : myBooksAll.filter((b) => b.term === state.activeCurriculumTerm);
    renderBooksIntoContainer($("my-curriculum-books"), filteredBooks, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد كتب في هذا الفصل حالياً</p></div>`);

    renderCurriculumNotebook(myBooksAll);
    renderCurriculumFlashcards();
    renderCurriculumPlanner();
  } else {
    mySec.classList.add("hidden");
    $("browse-curricula-title").textContent = "اختر منهجك الدراسي (منهج واحد لكل حساب)";
  }

  const qNorm = normalizeArabic($("curricula-search-input")?.value || "");
  const list = curricula.filter((c) => !qNorm || normalizeArabic(`${c.name} ${c.country || ""} ${c.stage || ""}`).includes(qNorm));

  const grid = $("curricula-list-grid");
  if (!grid) return;
  if (!list.length) {
    grid.innerHTML = `<div class="empty-state"><p class="empty-state-title">لا توجد مناهج دراسية مطابقة حالياً</p></div>`;
    return;
  }

  grid.innerHTML = list.map((c) => {
    const isMine = c.id === state.myCurriculumId;
    return `
      <article class="curr-card glass-panel">
        <div class="curr-card-head">
          <div class="curr-card-logo">${c.logoUrl ? `<img src="${escapeHtml(c.logoUrl)}" alt="">` : escapeHtml((c.name || "م").slice(0, 1))}</div>
          <div style="flex:1;min-width:0;">
            <strong class="safe-text" style="display:block;font-size:0.92rem;">${escapeHtml(c.name)}</strong>
            <span class="field-hint">${escapeHtml(c.country || "")}${c.stage ? ` · ${escapeHtml(c.stage)}` : ""}</span>
          </div>
        </div>
        <div class="curr-card-actions">
          ${isMine
            ? `<span class="pill-tag pill-ok">منهجي الحالي ✓</span>`
            : `<button type="button" class="btn btn-soft btn-xs" data-preview-curr="${escapeHtml(c.id)}">اطلاع فقط</button>
               <button type="button" class="btn btn-primary btn-xs" data-adopt-curr="${escapeHtml(c.id)}">${state.myCurriculumId ? "استبدال به" : "اعتماد كمنهجي"}</button>`}
        </div>
      </article>`;
  }).join("");
}

function renderCurriculumNotebook(currBooks) {
  const el = $("curr-notebook-list");
  if (!el) return;
  const bookIds = new Set(currBooks.map((b) => b.id));
  const items = state.highlights.filter((h) => bookIds.has(h.bookId));
  if (!items.length) {
    el.innerHTML = `<p class="field-hint" style="text-align:center;padding:16px;">لا توجد تظليلات أو ملاحظات في كتب منهجك بعد.</p>`;
    return;
  }
  el.innerHTML = items.map((h) => `
    <div class="bookmark-row" style="align-items:flex-start;">
      <div style="flex:1;min-width:180px;">
        <span class="pill-tag pill-info" style="margin-bottom:5px;">${escapeHtml(h.bookTitle || "مادة")}</span>
        <p style="margin:2px 0;font-family:var(--font-book);font-size:0.98rem;">«${escapeHtml(h.text)}»</p>
        ${h.note ? `<p class="field-hint" style="color:var(--ink-primary);">ملاحظة: ${escapeHtml(h.note)}</p>` : ""}
      </div>
      <div class="inline-actions">
        <button type="button" class="btn btn-soft btn-xs" data-hl-to-fc="${escapeHtml(h.id)}">تحويل لبطاقة</button>
        <button type="button" class="btn btn-ghost btn-xs" data-jump-hl="${escapeHtml(h.id)}">الموضع</button>
      </div>
    </div>`).join("");
}

function renderCurriculumFlashcards() {
  const el = $("curr-flashcards-grid");
  if (!el) return;
  if (!state.flashcards.length) {
    el.innerHTML = `<div class="empty-state"><p class="empty-state-title">لا توجد بطاقات استذكار بعد</p><p class="empty-state-desc">اضغط «بطاقة جديدة» أو حوّل أي تظليل من مذكرة المراجعة إلى بطاقة سؤال وجواب.</p></div>`;
    return;
  }
  el.innerHTML = state.flashcards.map((fc) => `
    <article class="flashcard-item" data-flip-fc="${escapeHtml(fc.id)}">
      <div>
        <span class="pill-tag pill-accent" style="margin-bottom:6px;">${escapeHtml(fc.subject || "مراجعة")}</span>
        <div class="flashcard-body safe-text" data-fc-front="${escapeHtml(fc.front)}" data-fc-back="${escapeHtml(fc.back)}">${escapeHtml(fc.front)}</div>
      </div>
      <div class="flashcard-foot">
        <span class="fc-side-lbl">اضغط لإظهار الإجابة</span>
        <button type="button" class="btn btn-danger btn-xs" data-del-fc="${escapeHtml(fc.id)}">✕</button>
      </div>
    </article>`).join("");
}

function renderCurriculumPlanner() {
  const el = $("curr-planner-grid");
  if (!el) return;
  el.innerHTML = WEEK_DAYS_AR.map((day, idx) => `
    <div class="planner-day-card">
      <strong>${day}</strong>
      <textarea class="input" data-planner-day="${idx}" placeholder="اكتب المواد أو الفصول المقررة...">${escapeHtml(state.studyPlanner[idx] || "")}</textarea>
    </div>`).join("");
}

async function adoptCurriculum(currId) {
  if (!requireSignedIn("اعتماد منهجك الدراسي وأدوات المذاكرة")) return;
  const target = getPartnerById(currId);
  const execute = () => {
    state.myCurriculumId = currId;
    state.previewCurriculumId = null;
    state.activeCurriculumTerm = "all";
    saveScopedLocalState("curriculum");
    if (state.user && !isEffectiveOffline()) {
      setDoc(doc(db, "users", state.user.uid), { myCurriculumId: currId }, { merge: true }).catch(() => {});
    }
    syncPushTopics();
    renderCurriculaView();
    showToast("تم اعتماد منهجك الدراسي ✓", "أصبحت فصوله وكتبه وأدوات المذاكرة جاهزة لك.", "success");
  };

  if (state.myCurriculumId && state.myCurriculumId !== currId) {
    askAction("تغيير المنهج الدراسي", `هل تريد استبدال منهجك الحالي بمنهج «${target?.name || "المنهج الجديد"}»؟`, "استبدال", execute, "school");
  } else {
    execute();
  }
}

/* ==========================================================================
   11. صفحة الكتاب المستقلة + مشاركة الملف المحلي + التحميل المئوي للأوفلاين
   ========================================================================== */

function openBookPage(bookId, pushNav = true) {
  const book = findBookById(bookId);
  if (!book) return;
  state.activeBookId = bookId;
  if (pushNav) navigateToView("book");

  const partner = getPartnerById(book.partnerId);
  const isCurr = Boolean(book.isCurriculum || partner?.type === "curriculum");
  const accessible = canReadBook(book);
  const previewPct = !accessible ? getEffectivePreviewPercent(book) : 0;
  const inLib = Boolean(book.isLocal || state.myLibrary[book.id]);
  const isOffline = state.offlineIds.has(book.id);
  const dlTask = !book.isLocal ? SaadDownloader.getTask(`book_${book.id}`) : null;
  const prog = state.progressMap[book.id];
  const pct = prog ? Math.round(Number(prog.percent) || 0) : 0;

  $("book-page-crumb").textContent = isCurr ? (book.term || "كتاب منهجي") : (book.isLocal ? "ملف من جهازك" : "صفحة الكتاب");
  $("btn-share-book").classList.toggle("hidden", Boolean(book.isLocal));
  $("btn-book-share-local")?.classList.toggle("hidden", !book.isLocal);
  $("btn-book-edit-local").classList.toggle("hidden", !book.isLocal);
  $("btn-book-delete-local").classList.toggle("hidden", !book.isLocal);

  $("bp-cover-box").innerHTML = book.coverUrl
    ? `<img src="${escapeHtml(book.coverUrl)}" alt="${escapeHtml(book.title)}">`
    : `<span>${escapeHtml((book.title || "ص").slice(0, 1))}</span>`;

  const srcRow = $("bp-source-row");
  if (book.isLocal) {
    srcRow.innerHTML = `<span class="bp-source-chip"><span class="ms-icon" style="font-size:16px;">folder</span><span>ملف من جهازك</span></span>`;
  } else if (partner?.isSaadOwned) {
    srcRow.innerHTML = `
      <button type="button" class="bp-source-chip" data-open-provider="${escapeHtml(partner.id)}">
        ${partner.logoUrl ? `<img src="${escapeHtml(partner.logoUrl)}" alt="">` : `<span class="saad-glyph-mini" style="width:20px;height:20px;font-size:0.8rem;border-radius:50%;">ص</span>`}
        <span>كتب ص · ${escapeHtml(partner.name)}</span>
      </button>`;
  } else if (partner) {
    srcRow.innerHTML = `
      <button type="button" class="bp-source-chip" ${!isCurr ? `data-open-provider="${escapeHtml(partner.id)}"` : ""}>
        ${partner.logoUrl ? `<img src="${escapeHtml(partner.logoUrl)}" alt="">` : ""}
        <span>${escapeHtml(partner.name)}</span>
      </button>`;
  } else {
    srcRow.innerHTML = "";
  }

  $("bp-title").textContent = book.title;
  $("bp-author").textContent = book.authorName || "";
  $("bp-author-btn").disabled = Boolean(book.isLocal || !book.authorName);
  $("bp-summary").textContent = book.summary || "لا توجد نبذة مضافة لهذا الكتاب.";

  const tags = [`<span class="pill-tag pill-neutral">${escapeHtml(String(book.format || "pdf").toUpperCase())}</span>`];
  if (book.category) tags.push(`<span class="pill-tag pill-info">${escapeHtml(book.category)}</span>`);
  if (book.term) tags.push(`<span class="pill-tag pill-accent">${escapeHtml(book.term)}</span>`);
  if (book.freeRead) tags.push(`<span class="pill-tag pill-ok">مجاني</span>`);
  else if (!book.isLocal && !isCurr) tags.push(`<span class="pill-tag pill-pro">${accessible ? "ص Pro ✓" : "اشتراك Pro"}</span>`);
  if (isOffline) tags.push(`<span class="pill-tag pill-accent">محفوظ بدون إنترنت</span>`);
  $("bp-tags").innerHTML = tags.join("");

  if (pct > 0) {
    $("bp-progress-wrap").classList.remove("hidden");
    $("bp-progress-fill").style.width = `${pct}%`;
    $("bp-progress-text").textContent = `أنجزت ${pct}%${prog.chapterTitle ? ` · ${prog.chapterTitle}` : ""}`;
  } else {
    $("bp-progress-wrap").classList.add("hidden");
  }

  const acts = $("bp-primary-actions");
  acts.innerHTML = "";

  if (accessible) {
    const readBtn = document.createElement("button");
    readBtn.type = "button";
    readBtn.className = "btn btn-primary";
    readBtn.innerHTML = `<span class="ms-icon">auto_stories</span><span>${pct > 0 ? "متابعة القراءة" : "ابدأ القراءة"}</span>`;
    readBtn.onclick = () => openBookReader(book.id);
    acts.appendChild(readBtn);

    if (!book.isLocal) {
      const offBtn = document.createElement("button");
      offBtn.type = "button";
      offBtn.id = "btn-bp-offline-action";
      if (isOffline) {
        offBtn.className = "btn btn-soft btn-sm";
        offBtn.innerHTML = `<span class="ms-icon">offline_pin</span><span>محفوظ ✓ (إزالة)</span>`;
      } else if (dlTask?.status === "downloading") {
        offBtn.className = "btn btn-primary btn-sm";
        offBtn.innerHTML = `<span class="ms-icon">pause</span><span dir="ltr">جاري الحفظ ${dlTask.percent}%</span>`;
      } else if (dlTask?.status === "paused") {
        offBtn.className = "btn btn-soft btn-sm";
        offBtn.innerHTML = `<span class="ms-icon">play_arrow</span><span>استئناف ${dlTask.percent}%</span>`;
      } else {
        offBtn.className = "btn btn-soft btn-sm";
        offBtn.innerHTML = `<span class="ms-icon">cloud_download</span><span>حفظ بدون إنترنت</span>`;
      }
      offBtn.onclick = () => toggleBookOfflineDownload(book);
      acts.appendChild(offBtn);
    }
  } else if (previewPct > 0 && !isEffectiveOffline()) {
    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "btn btn-primary";
    prevBtn.innerHTML = `<span class="ms-icon">visibility</span><span>معاينة مجانية (${previewPct}%)</span>`;
    prevBtn.onclick = () => {
      if (!requireSignedIn("قراءة المعاينات المجانية للكتب المحمية")) return;
      openBookReader(book.id, null, previewPct);
    };
    acts.appendChild(prevBtn);
  }

  if (!book.isLocal && !isCurr) {
    const libBtn = document.createElement("button");
    libBtn.type = "button";
    libBtn.className = `btn ${inLib ? "btn-ghost" : "btn-soft"} btn-sm`;
    libBtn.innerHTML = `<span class="ms-icon">${inLib ? "library_add_check" : "library_add"}</span><span>${inLib ? "في مكتبتي" : "إضافة لمكتبتي"}</span>`;
    libBtn.onclick = async () => {
      if (inLib) {
        askAction("إزالة من مكتبتي", `هل تريد إزالة «${book.title}» من قائمة مكتبتك؟`, "إزالة", async () => {
          delete state.myLibrary[book.id];
          await persistLibraryAndShelves();
          openBookPage(book.id, false);
          showToast("أُزيل من مكتبتي", "", "info", 1800);
        }, "remove_circle_outline");
      } else {
        state.myLibrary[book.id] = { status: "want", shelfId: "", addedAt: Date.now() };
        await persistLibraryAndShelves();
        openBookPage(book.id, false);
        showToast("أُضيف إلى مكتبتي ✓", "", "success", 2000);
      }
    };
    acts.appendChild(libBtn);
  }

  const statusBar = $("bp-status-selector");
  if (inLib && !isCurr) {
    statusBar.classList.remove("hidden");
    const curStatus = state.myLibrary[book.id]?.status || "want";
    $$("[data-set-read-status]", statusBar).forEach((b) => {
      b.classList.toggle("active", b.dataset.setReadStatus === curStatus);
    });
  } else {
    statusBar.classList.add("hidden");
  }

  const accBanner = $("bp-access-banner");
  const accLink = $("bp-access-link");
  if (!accessible && !book.isLocal) {
    const isDisc = partner?.status === "disconnecting";
    $("bp-access-title").textContent = isDisc ? "توقف استقبال الاشتراكات الجديدة" : "كتاب متاح لمشتركي ص Pro وهذه المكتبة";
    $("bp-access-desc").textContent = isDisc
      ? (partner.statusMessage || "تبقى القراءة متاحة للمشتركين الحاليين حتى نهاية مدة اشتراكهم.")
      : (state.user
          ? `للقراءة الكاملة، اشترك لدى ${partner?.name || "المزوّد"} بنفس بريدك (${state.user.email}) أو فعّل كود اشتراك في «حسابي».`
          : `سجّل الدخول بحسابك أو زر موقع ${partner?.name || "المكتبة"} للاشتراك.`);
    if (partner?.websiteUrl && !isDisc) {
      try {
        const u = new URL(partner.websiteUrl);
        if (state.user?.email) u.searchParams.set("saad_email", state.user.email);
        accLink.href = u.toString();
        accLink.classList.remove("hidden");
      } catch { accLink.classList.add("hidden"); }
    } else {
      accLink.classList.add("hidden");
    }
    accBanner.classList.remove("hidden");
  } else {
    accBanner.classList.add("hidden");
  }

  const commSec = $("bp-community-section");
  const eduSec = $("bp-edu-section");
  if (book.isLocal || isEffectiveOffline()) {
    commSec.classList.add("hidden");
    eduSec.classList.add("hidden");
  } else if (isCurr) {
    commSec.classList.add("hidden");
    eduSec.classList.remove("hidden");
    loadBookEduEvaluations(book);
  } else {
    eduSec.classList.add("hidden");
    commSec.classList.remove("hidden");
    loadBookCommunityData(book);
  }
}

let activeBookRatingSelected = 0;

async function loadBookCommunityData(book) {
  if (!book || isEffectiveOffline()) return;
  try {
    const [revSnap, comSnap] = await Promise.all([
      getDocs(collection(db, "books", book.id, "reviews")).catch(() => null),
      getDocs(collection(db, "books", book.id, "comments")).catch(() => null)
    ]);

    const reviews = revSnap ? revSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
    renderGooglePlayOverview(reviews);

    const myRev = state.user ? reviews.find((r) => r.id === state.user.uid) : null;
    activeBookRatingSelected = myRev?.rating || 0;
    paintStarPicker($("bp-star-picker"), activeBookRatingSelected);
    $("bp-review-input").value = myRev?.comment || "";
    $("form-book-review").classList.toggle("hidden", activeBookRatingSelected === 0);
    $("quick-rate-prompt").textContent = myRev ? "تقييمك لهذا الكتاب (يمكنك تعديله)" : "قيّم هذا الكتاب بلمسة واحدة";

    const comments = comSnap ? comSnap.docs.map((d) => ({ id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) })) : [];
    renderCommentsTree(book, comments);
  } catch (err) {
    console.warn("Community load warning:", err.message);
  }
}

function renderGooglePlayOverview(reviews) {
  const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  reviews.forEach((r) => {
    const val = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 0)));
    counts[val] += 1;
    sum += val;
  });
  const total = reviews.length;
  const avg = total ? (sum / total) : 0;

  $("bp-avg-score").textContent = avg.toFixed(1);
  $("bp-reviews-total-label").textContent = `${total} تقييم`;
  $("bp-rating-count-sub").textContent = `${total}`;
  const fullStars = Math.round(avg);
  $("bp-avg-stars").textContent = "★".repeat(fullStars) + "☆".repeat(5 - fullStars);

  $("bp-rating-bars").innerHTML = [5, 4, 3, 2, 1].map((n) => {
    const pct = total ? Math.round((counts[n] / total) * 100) : 0;
    return `<div class="gplay-bar-row"><span>${n}</span><div class="gplay-bar-track"><span class="gplay-bar-fill" style="width:${pct}%"></span></div></div>`;
  }).join("");
}

function paintStarPicker(container, val) {
  if (!container) return;
  $$(".star-btn", container).forEach((b) => {
    const n = Number(b.dataset.star || b.dataset.cstar) || 0;
    b.classList.toggle("active", n <= val);
  });
}

async function submitBookRating(book, stars, text = "") {
  if (!requireSignedIn("تقييم الكتب ومشاركة انطباعاتك")) return;
  const rating = Math.min(5, Math.max(1, Number(stars) || 5));
  const finished = state.myLibrary[book.id]?.status === "finished" || (state.progressMap[book.id]?.percent || 0) >= 95;

  await setDoc(doc(db, "books", book.id, "reviews", state.user.uid), {
    uid: state.user.uid,
    userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
    userPhoto: state.userDoc?.photoDataUrl || "",
    rating,
    comment: text.trim(),
    verifiedFinish: finished,
    likesCount: 0,
    likedBy: [],
    updatedAt: serverTimestamp()
  }, { merge: true });

  const revSnap = await getDocs(collection(db, "books", book.id, "reviews"));
  const all = revSnap.docs.map((d) => d.data());
  const avg = all.length ? all.reduce((s, x) => s + (Number(x.rating) || 0), 0) / all.length : rating;
  book.avgRating = Number(avg.toFixed(2));
  book.ratingCount = all.length;

  await updateDoc(doc(db, "books", book.id), { avgRating: book.avgRating, ratingCount: book.ratingCount }).catch(() => {});

  if (text.trim().length >= 3) {
    await addDoc(collection(db, "books", book.id, "comments"), {
      uid: state.user.uid,
      userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
      userPhoto: state.userDoc?.photoDataUrl || "",
      text: text.trim(),
      ratingBadge: rating,
      verifiedFinish: finished,
      likesCount: 0,
      likedBy: [],
      repliesCount: 0,
      createdAt: serverTimestamp()
    });
    await updateDoc(doc(db, "books", book.id), { reviewsCount: increment(1) }).catch(() => {});
  }

  showToast("شكراً لتقييمك!", "تم حفظ تقييمك وتحديث ترتيب الكتاب.", "success", 2400);
  loadBookCommunityData(book);
}

async function renderCommentsTree(book, comments) {
  const wrap = $("bp-comments-tree");
  if (!wrap) return;
  const sortBy = $("comments-sort-select")?.value || "helpful";

  const sorted = [...comments].sort((a, b) => {
    if (sortBy === "helpful") {
      const scoreA = (Number(a.likesCount) || 0) * 2 + (Number(a.repliesCount) || 0);
      const scoreB = (Number(b.likesCount) || 0) * 2 + (Number(b.repliesCount) || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
    }
    return (b.createdAtMs || 0) - (a.createdAtMs || 0);
  });

  if (!sorted.length) {
    wrap.innerHTML = `<p class="field-hint" style="text-align:center;padding:14px;">لا توجد تعليقات بعد — كن أول من يشارك انطباعه.</p>`;
    return;
  }

  const repliesMap = {};
  await Promise.all(sorted.slice(0, 25).map(async (c) => {
    if ((Number(c.repliesCount) || 0) === 0) return;
    const rSnap = await getDocs(collection(db, "books", book.id, "comments", c.id, "replies")).catch(() => null);
    if (rSnap) {
      repliesMap[c.id] = rSnap.docs
        .map((d) => ({ id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) }))
        .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
    }
  }));

  const myUid = state.user?.uid || "";
  wrap.innerHTML = sorted.slice(0, 25).map((c) => {
    const liked = Array.isArray(c.likedBy) && myUid && c.likedBy.includes(myUid);
    const replies = repliesMap[c.id] || [];
    return `
      <article class="comment-card" data-comment-id="${escapeHtml(c.id)}">
        <div class="comment-head">
          <div class="comment-avatar">${c.userPhoto ? `<img src="${escapeHtml(c.userPhoto)}" alt="">` : escapeHtml((c.userName || "ق").slice(0, 1))}</div>
          <div class="comment-author-meta">
            <strong>${escapeHtml(c.userName || "قارئ ص")} ${c.verifiedFinish ? `<span class="pill-tag pill-ok" style="margin-right:4px;">أتمّ القراءة</span>` : ""} ${c.ratingBadge ? `<span style="color:#e29d2a;font-size:0.78rem;">★ ${c.ratingBadge}</span>` : ""}</strong>
            <span>${escapeHtml(formatDateAr(c.createdAtMs || c.createdAt))}</span>
          </div>
          ${(myUid && (c.uid === myUid || state.isAdmin)) ? `<button type="button" class="minimal-icon-btn icon-xs" data-del-comment="${escapeHtml(c.id)}" aria-label="حذف"><span class="ms-icon">delete</span></button>` : ""}
        </div>
        <p class="comment-body safe-text">${escapeHtml(c.text)}</p>
        <div class="comment-actions">
          <button type="button" class="comment-act-btn ${liked ? "liked" : ""}" data-like-comment="${escapeHtml(c.id)}"><span class="ms-icon">thumb_up</span><span>${Number(c.likesCount) || 0}</span></button>
          <button type="button" class="comment-act-btn" data-toggle-reply-box="${escapeHtml(c.id)}"><span class="ms-icon">reply</span><span>رد (${replies.length})</span></button>
        </div>
        <div class="reply-compose hidden" id="reply-box-${escapeHtml(c.id)}">
          <input type="text" class="input input-compact" style="flex:1;" id="reply-input-${escapeHtml(c.id)}" placeholder="اكتب ردك...">
          <button type="button" class="btn btn-primary btn-xs" data-send-reply="${escapeHtml(c.id)}">إرسال</button>
        </div>
        ${replies.length ? `<div class="comment-replies">${replies.map((r) => {
          const rLiked = Array.isArray(r.likedBy) && myUid && r.likedBy.includes(myUid);
          return `<div class="reply-card"><div class="comment-head"><div class="comment-avatar" style="width:26px;height:26px;font-size:0.72rem;">${r.userPhoto ? `<img src="${escapeHtml(r.userPhoto)}" alt="">` : escapeHtml((r.userName || "ق").slice(0, 1))}</div><div class="comment-author-meta"><strong style="font-size:0.79rem;">${escapeHtml(r.userName || "قارئ ص")}</strong><span>${escapeHtml(formatDateAr(r.createdAtMs || r.createdAt))}</span></div><button type="button" class="comment-act-btn ${rLiked ? "liked" : ""}" data-like-reply="${escapeHtml(c.id)}|${escapeHtml(r.id)}"><span class="ms-icon">thumb_up</span><span>${Number(r.likesCount) || 0}</span></button></div><p class="comment-body safe-text" style="font-size:0.81rem;">${escapeHtml(r.text)}</p></div>`;
        }).join("")}</div>` : ""}
      </article>`;
  }).join("");
}

async function loadBookEduEvaluations(book) {
  const name = state.userDoc?.name || state.user?.displayName || "";
  const school = state.userDoc?.schoolName || "";
  $("edu-identity-summary").textContent = school
    ? `سيظهر تقييمك باسم: ${name} — مدرسة: ${school}`
    : "ننصح بإضافة اسمك الحقيقي واسم مدرستك من «حسابي» ليظهر تقييمك التربوي بشكل موثوق.";

  try {
    const snap = await getDocs(collection(db, "books", book.id, "eduEvaluations"));
    const evals = snap.docs.map((d) => ({ id: d.id, ...d.data(), updatedAtMs: toMs(d.data().updatedAt) })).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    $("edu-eval-count").textContent = `${evals.length} تقييم تربوي`;
    $("edu-evals-list").innerHTML = evals.length
      ? evals.map((ev) => `
          <article class="comment-card">
            <div class="comment-head">
              <div class="comment-avatar">${escapeHtml((ev.studentName || "ط").slice(0, 1))}</div>
              <div class="comment-author-meta">
                <strong>${escapeHtml(ev.studentName || "طالب")} ${ev.schoolName ? `<span class="pill-tag pill-info">${escapeHtml(ev.schoolName)}</span>` : ""}</strong>
                <span>${escapeHtml(formatDateAr(ev.updatedAtMs || ev.updatedAt))}</span>
              </div>
            </div>
            <div class="edu-score-pills">
              <span class="pill-tag pill-neutral">وضوح الشرح: ${ev.clarity}/5</span>
              <span class="pill-tag pill-neutral">التمارين: ${ev.exercises}/5</span>
              <span class="pill-tag pill-neutral">الملاءمة: ${ev.level}/5</span>
            </div>
            ${ev.note ? `<p class="comment-body safe-text">${escapeHtml(ev.note)}</p>` : ""}
          </article>`).join("")
      : `<p class="field-hint" style="text-align:center;padding:12px;">لا توجد تقييمات تربوية لهذا الكتاب بعد.</p>`;
  } catch (err) {
    console.warn("Edu eval warning:", err.message);
  }
}

async function submitEduEvaluation(e) {
  e.preventDefault();
  const book = findBookById(state.activeBookId);
  if (!book || !requireSignedIn("إرسال التقييم التربوي")) return;

  await setDoc(doc(db, "books", book.id, "eduEvaluations", state.user.uid), {
    uid: state.user.uid,
    studentName: state.userDoc?.name || state.user.displayName || "طالب",
    schoolName: state.userDoc?.schoolName || "",
    clarity: Number($("edu-clarity").value) || 5,
    exercises: Number($("edu-exercises").value) || 5,
    level: Number($("edu-level").value) || 5,
    note: $("edu-note-input").value.trim(),
    updatedAt: serverTimestamp()
  }, { merge: true });

  $("edu-note-input").value = "";
  showToast("تم حفظ التقييم التربوي ✓", "شكراً لمساهمتك.", "success");
  loadBookEduEvaluations(book);
}

/* ==========================================================================
   12. ذاكرة القراءة + صفحة حسابي وعضوية «ص Pro»
   ========================================================================== */

function renderQuotesView() {
  $("badge-quotes-count").textContent = state.highlights.length;
  $("badge-bookmarks-count").textContent = state.bookmarks.length;

  const bookNames = new Map();
  [...state.highlights, ...state.bookmarks].forEach((x) => { if (x.bookId && x.bookTitle) bookNames.set(x.bookId, x.bookTitle); });

  const filterWrap = $("quotes-book-filter-wrap");
  if (filterWrap) {
    if (bookNames.size) {
      let html = `<button type="button" class="pill-chip ${state.quotesBookFilter === "all" ? "active" : ""}" data-qbook="all">كل الكتب</button>`;
      bookNames.forEach((title, id) => {
        html += `<button type="button" class="pill-chip ${state.quotesBookFilter === id ? "active" : ""}" data-qbook="${escapeHtml(id)}">${escapeHtml(title)}</button>`;
      });
      filterWrap.innerHTML = html;
      filterWrap.classList.remove("hidden");
    } else filterWrap.classList.add("hidden");
  }

  const hlList = state.highlights.filter((h) => state.quotesBookFilter === "all" || h.bookId === state.quotesBookFilter);
  $("quotes-wall-list").innerHTML = hlList.length
    ? hlList.map((h) => `
        <article class="quote-wall-card hl-bar-${escapeHtml(h.color || "amber")}">
          <p class="quote-wall-text safe-text">«${escapeHtml(h.text)}»</p>
          ${h.note ? `<div class="quote-wall-note safe-text"><strong>ملاحظتك:</strong> ${escapeHtml(h.note)}</div>` : ""}
          <div class="quote-wall-footer">
            <strong>${escapeHtml(h.bookTitle || "كتاب")}</strong>
            <div class="inline-actions">
              <button type="button" class="btn btn-soft btn-xs" data-quote-card-hl="${escapeHtml(h.id)}"><span class="ms-icon" style="font-size:15px;">image</span><span>بطاقة</span></button>
              ${findBookById(h.bookId) ? `<button type="button" class="btn btn-ghost btn-xs" data-jump-hl="${escapeHtml(h.id)}">الموضع</button>` : ""}
              <button type="button" class="btn btn-danger btn-xs" data-del-hl="${escapeHtml(h.id)}">✕</button>
            </div>
          </div>
        </article>`).join("")
    : `<div class="empty-state"><p class="empty-state-title">لا توجد تظليلات محفوظة بعد</p><p class="empty-state-desc">حدّد أي سطر أثناء القراءة أو استخدم زر الاقتباس لحفظه هنا وتحويله إلى بطاقة فنية.</p></div>`;

  const bmList = state.bookmarks.filter((b) => state.quotesBookFilter === "all" || b.bookId === state.quotesBookFilter);
  $("bookmarks-wall-list").innerHTML = bmList.length
    ? bmList.map((b) => `
        <article class="bookmark-row">
          <div style="flex:1;min-width:160px;">
            <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(b.bookTitle || "كتاب")}</strong>
            <span class="field-hint">${escapeHtml(b.label || "")} · ${escapeHtml(formatDateAr(b.createdAtMs || b.createdAt))}</span>
          </div>
          <div class="inline-actions">
            ${findBookById(b.bookId) ? `<button type="button" class="btn btn-soft btn-xs" data-jump-bm="${escapeHtml(b.id)}">فتح</button>` : ""}
            <button type="button" class="btn btn-danger btn-xs" data-del-bm="${escapeHtml(b.id)}">حذف</button>
          </div>
        </article>`).join("")
    : `<div class="empty-state"><p class="empty-state-title">لا توجد إشارات مرجعية</p></div>`;
}

function renderProfileView() {
  const guestCard = $("profile-guest-card");
  const memberCard = $("profile-member-card");
  const pro = getProMembershipInfo();

  $("topbar-pro-badge")?.classList.toggle("hidden", !pro.isPro);

  if (state.user) {
    guestCard?.classList.add("hidden");
    memberCard?.classList.remove("hidden");
    const displayName = state.userDoc?.name || state.user.displayName || state.user.email.split("@")[0];
    $("prof-name").textContent = displayName;
    $("prof-email").textContent = state.user.email;
    $("prof-pro-inline-tag")?.classList.toggle("hidden", !pro.isPro);

    const schoolEl = $("prof-school-line");
    if (state.userDoc?.schoolName) {
      schoolEl.textContent = `المدرسة: ${state.userDoc.schoolName}`;
      schoolEl.classList.remove("hidden");
    } else schoolEl.classList.add("hidden");

    const av = $("prof-avatar");
    const letEl = $("prof-avatar-letter");
    const photo = state.userDoc?.photoDataUrl || state.user.photoURL || "";
    if (photo) { av.src = photo; av.classList.remove("hidden"); letEl.classList.add("hidden"); }
    else { av.classList.add("hidden"); letEl.textContent = displayName.slice(0, 1); letEl.classList.remove("hidden"); }

    const banner = $("prof-membership-card");
    if (banner) {
      banner.className = `membership-banner ${pro.isPro ? "is-pro" : "is-free"}`;
      $("membership-icon").textContent = pro.isPro ? "workspace_premium" : "person_outline";
      if (pro.isPro) {
        $("membership-title").textContent = pro.isGlobalPro ? "عضوية مشترك ص Pro الشاملة ✓" : "عضوية مشترك ص Pro نشطة ✓";
        $("membership-sub").textContent = pro.hasLifetime
          ? "عضوية مفتوحة بدون تاريخ انتهاء · تشمل تنزيل البودكاست غير المحدود وسرعات الاستماع الكاملة."
          : `سارية حتى ${formatDateAr(pro.latestExpiryMs)} · تشمل القراءة المفتوحة وامتيازات البودكاست الكاملة.`;
      } else {
        $("membership-title").textContent = "عضوية القراءة المجانية";
        $("membership-sub").textContent = "تصفّح الكتب المجانية والمعاينات والبودكاست، أو فعّل اشتراكك للوصول الكامل وامتيازات Pro.";
      }
    }

    const subsWrap = $("my-active-subs-list");
    subsWrap.innerHTML = pro.unlockedPartnerIds.map((pid) => {
      const p = getPartnerById(pid);
      if (!p) return "";
      return `<button type="button" class="sub-partner-chip" data-open-provider="${escapeHtml(p.id)}">${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="">` : ""}<span>${escapeHtml(p.name)}</span></button>`;
    }).join("");

    $("btn-profile-switch-subprof")?.classList.toggle("hidden", !state.prefs.multiProfilesEnabled);
    $("devices-count-label").textContent = `${state.devices.length} جهاز مسجّل على هذا الحساب`;
  } else {
    guestCard?.classList.remove("hidden");
    memberCard?.classList.add("hidden");
  }

  const libBooks = getMyLibraryBooks();
  const finished = libBooks.filter((b) => state.myLibrary[b.id]?.status === "finished" || (state.progressMap[b.id]?.percent || 0) >= 96).length;
  $("stat-books-opened").textContent = libBooks.length;
  $("stat-books-finished").textContent = finished;
  $("stat-reading-streak").textContent = state.streak?.count || 0;
  if ($("stat-today-mins")) $("stat-today-mins").textContent = `${state.dailyRead?.mins || 0}/${state.prefs.dailyGoalMins || 20} د`;

  syncPrefsUI();
}

function syncPrefsUI() {
  if ($("toggle-offline-mode")) $("toggle-offline-mode").checked = state.offlineMode;
  if ($("toggle-biometric-lock")) $("toggle-biometric-lock").checked = Boolean(state.prefs.biometricLockEnabled);
  if ($("toggle-multi-profiles")) $("toggle-multi-profiles").checked = Boolean(state.prefs.multiProfilesEnabled);
  $("profiles-manage-row")?.classList.toggle("hidden", !state.prefs.multiProfilesEnabled);
  if ($("active-profile-label")) $("active-profile-label").textContent = `الملف النشط: ${getActiveSubProfile()?.name || "الرئيسي"}`;

  if ($("toggle-app-dark")) $("toggle-app-dark").checked = Boolean(state.prefs.appDark);
  if ($("toggle-auto-night-paper")) $("toggle-auto-night-paper").checked = Boolean(state.prefs.autoNightPaper);
  if ($("select-daily-goal")) $("select-daily-goal").value = String(state.prefs.dailyGoalMins || 20);
  if ($("select-continue-count")) $("select-continue-count").value = String(state.prefs.continueCount || 5);
  if ($("select-hud-timeout")) $("select-hud-timeout").value = String(state.prefs.hudTimeoutSec ?? 8);

  $$("[data-rmode]").forEach((b) => b.classList.toggle("active", b.dataset.rmode === (state.prefs.readerMode || "scroll")));
  $$("[data-rtheme]").forEach((b) => b.classList.toggle("active", b.dataset.rtheme === (state.prefs.readerTheme || "ivory")));
  $$("[data-rfont]").forEach((b) => b.classList.toggle("active", b.dataset.rfont === (state.prefs.fontFamily || "Amiri")));
  if ($("slider-warmth")) $("slider-warmth").value = state.prefs.warmth || 0;
  if ($("val-warmth")) $("val-warmth").textContent = `${state.prefs.warmth || 0}%`;
  if ($("slider-font-size")) $("slider-font-size").value = state.prefs.fontSize || 110;
  if ($("val-font-size")) $("val-font-size").textContent = `${state.prefs.fontSize || 110}%`;
  if ($("slider-line-height")) $("slider-line-height").value = state.prefs.lineHeight || 1.8;
  if ($("val-line-height")) $("val-line-height").textContent = String(state.prefs.lineHeight || 1.8);
}

/* ==========================================================================
   13. استوديو بطاقات الاقتباس + المعجم الفوري + مركز الدعم
   ========================================================================== */

function openQuoteCardStudio(text, bookTitle, authorName) {
  if (!requireSignedIn("تصميم ومشاركة بطاقات الاقتباس المصورة")) return;
  state.quoteCardPayload = { text: String(text || "").trim(), bookTitle: bookTitle || "كتاب", authorName: authorName || "" };
  renderQuoteCardCanvas();
  openModal("modal-quote-card");
}

function renderQuoteCardCanvas() {
  const canvas = $("quote-card-canvas");
  const data = state.quoteCardPayload;
  if (!canvas || !data) return;

  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  const styles = {
    royal: { bg1: "#1b365d", bg2: "#0e1d36", fg: "#f8fafc", accent: "#e5b869", sub: "#cbd5e1" },
    ivory: { bg1: "#fbf7f0", bg2: "#ede3d3", fg: "#1c1917", accent: "#8b5a2b", sub: "#57534e" },
    night: { bg1: "#141418", bg2: "#070709", fg: "#f5efe6", accent: "#d4a038", sub: "#a8a29e" }
  };
  const st = styles[state.quoteCardStyle] || styles.royal;

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, st.bg1);
  grad.addColorStop(1, st.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = st.accent;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, W - 84, H - 84);
  ctx.globalAlpha = 1;

  ctx.fillStyle = st.accent;
  ctx.font = "bold 96px Amiri, serif";
  ctx.textAlign = "right";
  ctx.direction = "rtl";
  ctx.fillText("«", W - 78, 155);

  ctx.fillStyle = st.fg;
  const quoteStr = data.text.slice(0, 320);
  const fontSize = quoteStr.length > 200 ? 34 : quoteStr.length > 110 ? 40 : 48;
  ctx.font = `600 ${fontSize}px Amiri, Tajawal, serif`;
  ctx.textAlign = "center";

  const words = quoteStr.split(/\s+/);
  const lines = [];
  let current = "";
  const maxW = W - 160;
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxW && current) { lines.push(current); current = w; }
    else current = test;
  }
  if (current) lines.push(current);

  const lineH = fontSize * 1.65;
  const startY = Math.max(210, (H - lines.length * lineH) / 2);
  lines.slice(0, 8).forEach((line, idx) => ctx.fillText(line, W / 2, startY + idx * lineH));

  ctx.fillStyle = st.accent;
  ctx.font = "700 28px Tajawal, sans-serif";
  ctx.fillText(data.bookTitle.slice(0, 50), W / 2, H - 140);

  if (data.authorName) {
    ctx.fillStyle = st.sub;
    ctx.font = "500 22px Readex Pro, sans-serif";
    ctx.fillText(data.authorName.slice(0, 48), W / 2, H - 102);
  }

  ctx.fillStyle = st.accent;
  ctx.globalAlpha = 0.8;
  ctx.font = "700 20px Readex Pro, sans-serif";
  ctx.fillText("منصة ص للقراءة", W / 2, H - 62);
  ctx.globalAlpha = 1;
}

async function openDictionaryModal(rawText) {
  if (!requireSignedIn("المعجم والترجمة الفورية أثناء القراءة")) return;
  const text = String(rawText || "").trim().slice(0, 260);
  if (!text) return;

  $("dict-source-text").textContent = text;
  $("dict-result-box").textContent = "جاري البحث والترجمة الفورية...";
  const isArabic = /[\u0600-\u06FF]/.test(text);
  const targetLang = isArabic ? "en" : "ar";
  const langPair = isArabic ? "ar|en" : "en|ar";

  $("btn-dict-gtranslate").href = `https://translate.google.com/?sl=auto&tl=${targetLang}&text=${encodeURIComponent(text)}&op=translate`;
  openModal("modal-dictionary");

  if (isEffectiveOffline()) {
    $("dict-result-box").textContent = "المعجم الفوري يحتاج اتصالاً بالإنترنت.";
    return;
  }

  try {
    const data = await httpGetJsonDirect(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(langPair)}`);
    const translated = data?.responseData?.translatedText || "";
    const extraMatches = (data?.matches || []).map((m) => m.translation).filter((t) => t && t !== translated).slice(0, 3);
    if (translated) {
      $("dict-result-box").innerHTML = `
        <strong style="display:block;font-size:0.96rem;color:var(--brand);margin-bottom:6px;">${escapeHtml(translated)}</strong>
        ${extraMatches.length ? `<div class="field-hint">معانٍ قريبة: ${extraMatches.map(escapeHtml).join(" · ")}</div>` : ""}`;
    } else {
      $("dict-result-box").textContent = "لم تتوفر ترجمة مباشرة؛ اضغط «فتح في ترجمة جوجل» أدناه.";
    }
  } catch {
    $("dict-result-box").textContent = "تعذّر الاتصال بخدمة الترجمة؛ اضغط «فتح في ترجمة جوجل» أدناه.";
  }
}

function openSupportModal(defaultType = "support", prefillAuthorName = "") {
  $("form-support-ticket").reset();
  $("sup-type").value = defaultType;
  $("sup-photo-data").value = "";
  $("sup-photo-status").textContent = "اختياري";
  if (prefillAuthorName) {
    $("sup-author-name").value = prefillAuthorName;
    $("sup-subject").value = `طلب تحديث بيانات المؤلف: ${prefillAuthorName}`;
  } else if (defaultType === "partner_inquiry") {
    $("sup-subject").value = "طلب شراكة واستضافة على منصة ص";
  }

  $("sup-author-fields")?.classList.toggle("hidden", defaultType !== "author_update");

  const directBox = $("support-direct-links");
  const wa = String(state.appSettings?.supportWhatsapp || "").replace(/[^\d]/g, "");
  const em = String(state.appSettings?.supportEmail || "").trim();
  if (directBox) {
    const btns = [];
    if (wa) btns.push(`<a href="https://wa.me/${wa}" target="_blank" rel="noopener" class="btn btn-soft btn-xs"><span class="ms-icon">chat</span><span>واتساب الدعم</span></a>`);
    if (em) btns.push(`<a href="mailto:${encodeURIComponent(em)}" class="btn btn-ghost btn-xs"><span class="ms-icon">mail</span><span>البريد المباشر</span></a>`);
    directBox.innerHTML = btns.join("");
    directBox.classList.toggle("hidden", btns.length === 0);
  }

  renderMySupportTickets();
  openModal("modal-support");
}

function renderMySupportTickets() {
  const listEl = $("my-support-tickets-list");
  if (!listEl) return;
  if (!state.user) {
    listEl.innerHTML = `<p class="field-hint">سجّل الدخول لمتابعة ردود الإدارة على طلباتك هنا.</p>`;
    return;
  }
  if (!state.myTickets.length) {
    listEl.innerHTML = `<p class="field-hint">لا توجد طلبات مرسلة سابقاً.</p>`;
    return;
  }
  listEl.innerHTML = state.myTickets.slice(0, 8).map((t) => `
    <div class="bookmark-row" style="flex-direction:column;align-items:stretch;gap:5px;">
      <div class="inline-actions" style="justify-content:space-between;">
        <strong style="font-size:0.84rem;">${escapeHtml(t.subject || "طلب دعم")}</strong>
        <span class="pill-tag ${t.status === "resolved" ? "pill-ok" : t.status === "rejected" ? "pill-danger" : "pill-warn"}">
          ${t.status === "resolved" ? "تمت المعالجة" : t.status === "rejected" ? "مغلق" : "قيد المراجعة"}
        </span>
      </div>
      ${t.adminReply ? `<p class="field-hint" style="color:var(--brand);font-weight:600;">رد الإدارة: ${escapeHtml(t.adminReply)}</p>` : ""}
    </div>`).join("");
}

async function handleSubmitSupportTicket(e) {
  e.preventDefault();
  if (!requireSignedIn("إرسال طلب دعم ومتابعة رد الإدارة")) return;
  if (isEffectiveOffline()) return showToast("لا يوجد اتصال بالإنترنت", "", "warning");

  const type = $("sup-type").value;
  try {
    await addDoc(collection(db, "supportTickets"), {
      uid: state.user.uid,
      userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
      userEmail: normalizeEmail(state.user.email),
      type,
      subject: $("sup-subject").value.trim(),
      message: $("sup-message").value.trim(),
      contact: $("sup-contact").value.trim(),
      authorName: type === "author_update" ? $("sup-author-name").value.trim() : "",
      bio: type === "author_update" ? $("sup-author-bio").value.trim() : "",
      socialUrl: type === "author_update" ? $("sup-author-social").value.trim() : "",
      photoUrl: type === "author_update" ? $("sup-photo-data").value.trim() : "",
      status: "open",
      adminReply: "",
      createdAt: serverTimestamp()
    });
    closeAllModals();
    await syncUserCloudData(state.user);
    showToast("تم إرسال طلبك بنجاح ✓", "ستصلك الإجابة في مركز الدعم فور مراجعة الإدارة.", "success", 4000);
  } catch (err) {
    showToast("تعذّر الإرسال", err.message, "error");
  }
}

/* ==========================================================================
   14. جلب ملفات الكتب + التحميل الذكي القابل للاستئناف (%) لحفظ الكتب أوفلاين
   ========================================================================== */

async function resolveBookEndpointAndHeaders(book, previewPct = 0) {
  const partner = getPartnerById(book.partnerId);
  const headers = {};
  if (state.user) {
    const token = await state.user.getIdToken();
    headers["Authorization"] = `Bearer ${token}`;
  }
  const bridgeBase = (partner?.bridgeUrl || getSaadBridgeUrl()).replace(/\/+$/, "");
  let endpoint = String(book.fileUrl || "").trim();
  if (!endpoint && bridgeBase) {
    endpoint = `${bridgeBase}/read?bookId=${encodeURIComponent(book.externalId || book.id)}${previewPct > 0 ? "&preview=1" : ""}`;
  }
  return { endpoint, headers: endpoint.startsWith(bridgeBase) ? headers : {} };
}

async function fetchBookBuffer(book, previewPct = 0) {
  if (book.isLocal) {
    const rec = await Vault.getLocal(book.id);
    const buf = await Vault.readFileBuffer(rec);
    if (!buf) throw new Error("تعذّر قراءة ملف الكتاب من ذاكرة الجهاز.");
    return { buffer: buf, format: rec.format || book.format || "pdf", previewPercent: 0 };
  }

  if (!previewPct) {
    const cached = await Vault.getOffline(book.id).catch(() => null);
    if (cached) {
      const buf = await Vault.readFileBuffer(cached);
      if (buf) return { buffer: buf, format: cached.format || book.format || "pdf", previewPercent: 0 };
    }
  }

  if (isEffectiveOffline()) {
    throw new Error("أنت في وضع الأوفلاين وهذا الكتاب غير محفوظ في خزنتك المحلية.");
  }

  const { endpoint, headers } = await resolveBookEndpointAndHeaders(book, previewPct);
  if (!endpoint) throw new Error("لم يُربط ملف رقمي لهذا الكتاب بعد.");

  const res = await fetch(endpoint, { headers });
  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    throw new Error(errJson?.error || `تعذّر تحميل الكتاب (رمز ${res.status})`);
  }

  const ct = (res.headers.get("Content-Type") || "").toLowerCase();
  const fmtHeader = (res.headers.get("X-Book-Format") || "").toLowerCase();
  const serverPrev = Number(res.headers.get("X-Preview-Percent") || 0);
  const format = fmtHeader === "epub" || ct.includes("epub") || endpoint.toLowerCase().includes(".epub") ? "epub" : "pdf";
  const buffer = await res.arrayBuffer();
  return { buffer, format, previewPercent: serverPrev || previewPct };
}

async function toggleBookOfflineDownload(book) {
  if (!book || book.isLocal) return;
  if (!requireSignedIn("حفظ الكتب للقراءة بدون إنترنت")) return;

  const taskId = `book_${book.id}`;
  const existing = SaadDownloader.getTask(taskId);

  if (state.offlineIds.has(book.id)) {
    return askAction("إزالة النسخة الأوفلاين", `هل تريد حذف النسخة المحفوظة بدون إنترنت من كتاب «${book.title}»؟`, "إزالة", async () => {
      await Vault.deleteOffline(book.id);
      await loadVaultIndex();
      renderLibraryView();
      if (state.activeView === "book" && state.activeBookId === book.id) openBookPage(book.id, false);
      showToast("أُزيلت النسخة الأوفلاين", "", "info", 2000);
    }, "delete_outline");
  }

  if (existing?.status === "downloading") {
    await SaadDownloader.pause(taskId);
    showToast(`توقف حفظ الكتاب عند ${existing.percent}%`, "يمكنك الاستئناف من نفس النقطة لاحقاً.", "info", 2400);
    return;
  }

  if (isEffectiveOffline()) {
    return showToast("لا يوجد اتصال بالإنترنت", "اتصل بالشبكة لحفظ الكتاب.", "warning");
  }

  try {
    const { endpoint, headers } = await resolveBookEndpointAndHeaders(book, 0);
    if (!endpoint) throw new Error("لم يُربط ملف رقمي لهذا الكتاب بعد.");
    const ext = book.format === "epub" ? "epub" : "pdf";
    await SaadDownloader.startOrResume({
      id: taskId,
      url: endpoint,
      kind: "book",
      relativePath: `offline_books/${book.id}.${ext}`,
      headers,
      meta: { id: book.id, title: book.title, format: ext }
    });
  } catch (err) {
    showToast("تعذّر بدء الحفظ", err.message, "error");
  }
}

/* ==========================================================================
   15. القارئ الاحترافي (PDF بطبقة النص الرسمية + EPUB)
   ========================================================================== */

function clearHudTimer() {
  if (state.reader.hudTimer) { clearTimeout(state.reader.hudTimer); state.reader.hudTimer = null; }
}

function setReaderHudVisible(visible, scheduleAutoHide = true) {
  state.reader.hudVisible = Boolean(visible);
  $("view-reader")?.classList.toggle("hud-hidden", !state.reader.hudVisible);
  clearHudTimer();

  if (state.reader.hudVisible && scheduleAutoHide) {
    const secs = Number(state.prefs.hudTimeoutSec ?? 8);
    if (secs > 0) {
      state.reader.hudTimer = setTimeout(() => {
        if ($("modal-backdrop")?.classList.contains("hidden")) setReaderHudVisible(false, false);
      }, secs * 1000);
    }
  }
}

function getEffectiveReaderTheme() {
  if (state.prefs.autoNightPaper) {
    const hr = new Date().getHours();
    if (hr >= 19 || hr < 6) return "amoled";
  }
  return state.prefs.readerTheme || "ivory";
}

function applyReaderTypographyAndTheme() {
  const shell = $("view-reader");
  const rTheme = getEffectiveReaderTheme();
  const tColors = READER_THEMES[rTheme] || READER_THEMES.ivory;
  const warmth = Math.min(60, Math.max(0, Number(state.prefs.warmth) || 0));

  if (shell) shell.dataset.readerTheme = rTheme;
  if ($("reader-warmth-overlay")) {
    $("reader-warmth-overlay").style.backgroundColor = `rgba(255, 166, 62, ${(warmth / 100) * 0.40})`;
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
        padding: "0 10px !important"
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

function showPreviewLockOverlay() {
  const r = state.reader;
  if (r.previewLocked) return;
  r.previewLocked = true;
  const partner = getPartnerById(r.book?.partnerId);
  $("reader-preview-lock-msg").textContent = `وصلت إلى حد المعاينة المجانية (${r.previewPercent}%). اشترك لدى ${partner?.name || "المكتبة"} أو فعّل عضوية ص Pro لإكمال الكتاب بالكامل.`;
  const siteBtn = $("btn-preview-lock-site");
  if (partner?.websiteUrl) { siteBtn.href = partner.websiteUrl; siteBtn.classList.remove("hidden"); }
  else siteBtn.classList.add("hidden");
  $("reader-preview-lock")?.classList.remove("hidden");
}

async function openBookReader(bookId, jumpTarget = null, previewPct = 0) {
  const book = findBookById(bookId);
  if (!book) return;
  const accessible = canReadBook(book);
  if (!accessible && !previewPct) return openBookPage(book.id);
  if (accessible && !checkDeviceLimitForBook(book)) return;

  destroyActiveReaderEngine();

  state.reader.open = true;
  state.reader.book = book;
  state.reader.toc = [];
  state.reader.previewPercent = accessible ? 0 : previewPct;
  state.reader.previewLocked = false;
  state.reader.sessionPagesTurned = 0;
  state.reader.sessionStartMs = Date.now();
  state.reader.focusMode = false;

  $("app-shell").classList.add("hidden");
  $("floating-dock").classList.add("hidden");
  $("view-reader").classList.remove("hidden");
  $("reader-preview-lock")?.classList.add("hidden");
  $("reader-focus-overlay")?.classList.add("hidden");
  $("btn-tool-focus")?.classList.remove("active");
  setReaderHudVisible(true, true);

  $("reader-book-title").textContent = book.title;
  $("reader-chapter-label").textContent = book.authorName || "";
  $("reader-loading").classList.remove("hidden");
  $("epub-viewer").classList.add("hidden");
  $("pdf-viewer").classList.add("hidden");
  hideSelectionBar();

  const prevPill = $("reader-preview-pill");
  if (prevPill) {
    prevPill.textContent = `معاينة ${state.reader.previewPercent}%`;
    prevPill.classList.toggle("hidden", !state.reader.previewPercent);
  }

  const offBtn = $("btn-reader-offline-save");
  if (offBtn) {
    offBtn.classList.toggle("hidden", Boolean(book.isLocal || state.reader.previewPercent > 0));
    const already = state.offlineIds.has(book.id);
    offBtn.classList.toggle("is-active", already);
    offBtn.querySelector(".ms-icon").textContent = already ? "offline_pin" : "cloud_download";
  }

  applyReaderTypographyAndTheme();

  try {
    const { buffer, format, previewPercent: effectivePrev } = await fetchBookBuffer(book, state.reader.previewPercent);
    state.reader.format = format;
    state.reader.previewPercent = accessible ? 0 : effectivePrev;
    $("pdf-zoom-controls")?.classList.toggle("hidden", format !== "pdf");
    $("epub-typo-controls")?.classList.toggle("hidden", format === "pdf");

    const fmtHint = $("reader-format-hint");
    if (fmtHint) {
      fmtHint.textContent = format === "pdf"
        ? "ملف PDF: اضغط مطوّلاً لتحديد جملة وتظليلها (وللكتب المصوّرة استخدم زر الاقتباس ❝ لحفظ ملاحظة للصفحة)."
        : "ملف EPUB: حدّد أي سطر للتظليل، الترجمة الفورية، أو صناعة بطاقة اقتباس فنية.";
    }

    if (format === "pdf") await initPdfReader(book, buffer, jumpTarget);
    else await initEpubReader(book, buffer, jumpTarget);

    $("reader-loading").classList.add("hidden");
    updateReaderBookmarkIcon();

    state.reader.readMinuteTimer = setInterval(() => {
      if (state.reader.open && !document.hidden) {
        incrementTodayReadingMinutes(1);
        updateReaderProgressUI();
      }
    }, 60000);

    if (!book.isLocal && !isEffectiveOffline()) {
      updateDoc(doc(db, "books", book.id), { readsCount: increment(1) }).catch(() => {});
    }
  } catch (err) {
    $("reader-loading").classList.add("hidden");
    closeBookReader();
    showToast("تعذّر فتح الكتاب", err.message, "error", 4800);
  }
}

function destroyActiveReaderEngine() {
  clearHudTimer();
  if (state.reader.readMinuteTimer) { clearInterval(state.reader.readMinuteTimer); state.reader.readMinuteTimer = null; }
  if (state.reader.selectionDebounce) { clearTimeout(state.reader.selectionDebounce); state.reader.selectionDebounce = null; }
  if (state.reader.pdfScrollRaf) { cancelAnimationFrame(state.reader.pdfScrollRaf); state.reader.pdfScrollRaf = null; }
  try { state.reader.pdfObserver?.disconnect(); } catch { /* ignore */ }
  try { state.reader.rendition?.destroy(); state.reader.epubBook?.destroy(); } catch { /* ignore */ }
  try { state.reader.pdfDoc?.destroy(); } catch { /* ignore */ }

  state.reader.pdfObserver = null;
  state.reader.pdfRenderedPages = new Set();
  state.reader.pdfRenderingSet = new Set();
  state.reader.rendition = null;
  state.reader.epubBook = null;
  state.reader.pdfDoc = null;
  state.reader.locationsReady = false;
  if ($("epub-viewer")) $("epub-viewer").innerHTML = "";
  if ($("pdf-pages-container")) $("pdf-pages-container").innerHTML = "";
}

function closeBookReader() {
  destroyActiveReaderEngine();
  state.reader.open = false;
  state.reader.book = null;
  state.reader.previewPercent = 0;
  state.reader.previewLocked = false;
  hideSelectionBar();

  $("view-reader").classList.add("hidden");
  $("app-shell").classList.remove("hidden");
  $("floating-dock").classList.remove("hidden");
  renderAllViews();
  if (state.activeView === "book" && state.activeBookId) openBookPage(state.activeBookId, false);
}

async function initPdfReader(book, buffer, jumpTarget) {
  const pdfjs = await ensurePdfEngine();
  const viewer = $("pdf-viewer");
  viewer.classList.remove("hidden");

  const docOpts = { data: buffer.slice(0), useSystemFonts: true };
  if (!isEffectiveOffline()) {
    docOpts.cMapUrl = PDF_CMAP_URL;
    docOpts.cMapPacked = true;
    docOpts.standardFontDataUrl = PDF_STD_FONTS_URL;
  }

  const pdfDoc = await pdfjs.getDocument(docOpts).promise;
  state.reader.pdfDoc = pdfDoc;
  state.reader.pdfTotal = pdfDoc.numPages || 1;
  state.reader.pdfScale = 1.0;

  const outline = await pdfDoc.getOutline().catch(() => null);
  state.reader.toc = Array.isArray(outline) && outline.length
    ? outline.map((o, idx) => ({ label: o.title || `فصل ${idx + 1}`, dest: o.dest, pageNum: idx + 1 }))
    : [];

  const savedPage = state.reader.previewPercent > 0 ? 1 : Number(jumpTarget?.page || state.progressMap[book.id]?.page || 1);
  state.reader.pdfPage = Math.min(state.reader.pdfTotal, Math.max(1, savedPage));

  await buildPdfLayout();
}

function detectCenterPdfPage() {
  const viewer = $("pdf-viewer");
  const container = $("pdf-pages-container");
  if (!viewer || !container || state.prefs.readerMode !== "scroll") return;

  const vRect = viewer.getBoundingClientRect();
  const centerY = vRect.top + vRect.height * 0.45;
  const slots = container.children;
  let closestPage = state.reader.pdfPage;
  let minDist = Infinity;

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const r = s.getBoundingClientRect();
    if (r.bottom < vRect.top - 200 || r.top > vRect.bottom + 200) continue;
    const dist = Math.abs(((r.top + r.bottom) / 2) - centerY);
    if (dist < minDist) {
      minDist = dist;
      closestPage = Number(s.dataset.pdfPageNum) || closestPage;
    }
  }

  if (closestPage !== state.reader.pdfPage) {
    state.reader.pdfPage = closestPage;
    state.reader.sessionPagesTurned += 1;
    syncPdfProgressState();
  }
}

async function buildPdfLayout() {
  const r = state.reader;
  if (!r.pdfDoc) return;

  try { r.pdfObserver?.disconnect(); } catch { /* ignore */ }
  r.pdfRenderedPages.clear();
  r.pdfRenderingSet.clear();

  const viewer = $("pdf-viewer");
  const container = $("pdf-pages-container");
  const mode = state.prefs.readerMode || "scroll";
  viewer.className = `pdf-viewer mode-${mode}`;
  container.innerHTML = "";

  const showArrows = mode !== "scroll";
  $("btn-page-prev")?.classList.toggle("hidden", !showArrows);
  $("btn-page-next")?.classList.toggle("hidden", !showArrows);
  $("pdf-zoom-label").textContent = `${Math.round(r.pdfScale * 100)}%`;

  if (mode === "scroll") {
    const p1 = await r.pdfDoc.getPage(1);
    const vp1 = p1.getViewport({ scale: 1 });
    const targetW = Math.min(window.innerWidth, 940) * r.pdfScale;
    const estH = Math.round((vp1.height / vp1.width) * targetW);

    const frag = document.createDocumentFragment();
    for (let i = 1; i <= r.pdfTotal; i++) {
      const slot = document.createElement("div");
      slot.className = "pdf-page-slot";
      slot.dataset.pdfPageNum = String(i);
      slot.style.width = `${Math.round(targetW)}px`;
      slot.style.minHeight = `${estH}px`;
      frag.appendChild(slot);
    }
    container.appendChild(frag);

    r.pdfObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const pNum = Number(entry.target.dataset.pdfPageNum);
          renderPdfPageIntoSlot(pNum, entry.target);
        }
      });
    }, { root: viewer, rootMargin: "550px 0px", threshold: 0.01 });

    $$(".pdf-page-slot", container).forEach((s) => r.pdfObserver.observe(s));

    const targetSlot = container.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`);
    if (targetSlot) {
      await renderPdfPageIntoSlot(r.pdfPage, targetSlot);
      targetSlot.scrollIntoView({ behavior: "instant", block: "start" });
    }
    syncPdfProgressState();
  } else {
    await renderPdfPaginatedView();
  }
}

async function renderPdfPageIntoSlot(pageNum, slot, maxWidthOverride = null) {
  const r = state.reader;
  if (!r.pdfDoc || r.pdfRenderedPages.has(pageNum) || r.pdfRenderingSet.has(pageNum)) return;
  r.pdfRenderingSet.add(pageNum);

  try {
    const page = await r.pdfDoc.getPage(pageNum);
    const baseVp = page.getViewport({ scale: 1 });
    const availW = maxWidthOverride || Math.min(window.innerWidth, 940);
    const fitScale = (availW / baseVp.width) * r.pdfScale;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const vp = page.getViewport({ scale: fitScale * dpr });
    const cssVp = page.getViewport({ scale: fitScale });

    const canvas = document.createElement("canvas");
    canvas.className = "pdf-page-canvas";
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    canvas.style.width = `${Math.floor(cssVp.width)}px`;
    canvas.style.height = `${Math.floor(cssVp.height)}px`;

    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: vp }).promise;

    const textLayer = document.createElement("div");
    textLayer.className = "pdf-text-layer";
    textLayer.style.width = canvas.style.width;
    textLayer.style.height = canvas.style.height;
    textLayer.style.setProperty("--scale-factor", String(cssVp.scale));

    slot.innerHTML = "";
    slot.style.width = canvas.style.width;
    slot.style.minHeight = canvas.style.height;
    slot.appendChild(canvas);
    slot.appendChild(textLayer);

    try {
      const textContent = await page.getTextContent({ includeMarkedContent: false });
      if (textContent?.items?.length && typeof window.pdfjsLib?.renderTextLayer === "function") {
        await window.pdfjsLib.renderTextLayer({
          textContentSource: textContent,
          container: textLayer,
          viewport: cssVp,
          textDivs: []
        }).promise;
        const endDiv = document.createElement("div");
        endDiv.className = "endOfContent";
        textLayer.appendChild(endDiv);
      }
    } catch { /* scanned pdf */ }

    r.pdfRenderedPages.add(pageNum);
  } finally {
    r.pdfRenderingSet.delete(pageNum);
  }
}

async function renderPdfPaginatedView() {
  const r = state.reader;
  if (!r.pdfDoc) return;
  const container = $("pdf-pages-container");
  const isSpread = state.prefs.readerMode === "spread" && window.innerWidth >= 760;
  container.innerHTML = "";
  r.pdfRenderedPages.clear();

  const pagesToShow = isSpread && r.pdfPage < r.pdfTotal ? [r.pdfPage, r.pdfPage + 1] : [r.pdfPage];
  const eachMaxW = isSpread ? Math.floor((window.innerWidth - 24) / 2) : Math.min(window.innerWidth, 940);

  for (const pNum of pagesToShow) {
    const slot = document.createElement("div");
    slot.className = "pdf-page-slot";
    container.appendChild(slot);
    await renderPdfPageIntoSlot(pNum, slot, eachMaxW);
  }
  syncPdfProgressState();
}

function syncPdfProgressState() {
  const r = state.reader;
  r.percent = Math.round((r.pdfPage / r.pdfTotal) * 100);
  r.currentChapterTitle = `صفحة ${r.pdfPage} من ${r.pdfTotal}`;
  $("reader-chapter-label").textContent = r.currentChapterTitle;

  if (r.previewPercent > 0) {
    const maxAllowed = Math.max(1, Math.ceil((r.previewPercent / 100) * r.pdfTotal));
    if (r.pdfPage > maxAllowed) { showPreviewLockOverlay(); return; }
  }

  updateReaderProgressUI();
  updateReaderBookmarkIcon();
  persistBookProgress(r.book, { page: r.pdfPage, totalPages: r.pdfTotal, percent: r.percent, chapterTitle: r.currentChapterTitle });

  if (r.pdfPage === r.pdfTotal && r.pdfTotal > 2 && r.completionShownForId !== r.book.id && r.sessionPagesTurned > 0 && !r.previewPercent) {
    r.completionShownForId = r.book.id;
    openCompletionModal(r.book);
  }
}

async function initEpubReader(book, buffer, jumpTarget) {
  await ensureEpubEngine();
  const viewer = $("epub-viewer");
  viewer.innerHTML = "";
  viewer.classList.remove("hidden");

  const epubBook = window.ePub(buffer.slice(0));
  state.reader.epubBook = epubBook;
  await epubBook.ready;

  const nav = await epubBook.loaded.navigation.catch(() => null);
  state.reader.toc = flattenToc(nav?.toc || []);

  const mode = state.prefs.readerMode || "scroll";
  const flow = mode === "scroll" ? "scrolled-doc" : "paginated";
  const spread = mode === "spread" ? "auto" : "none";

  $("btn-page-prev")?.classList.toggle("hidden", mode === "scroll");
  $("btn-page-next")?.classList.toggle("hidden", mode === "scroll");

  const rendition = epubBook.renderTo(viewer, { width: "100%", height: "100%", spread, flow, allowScriptedContent: false });
  state.reader.rendition = rendition;
  applyReaderTypographyAndTheme();

  rendition.hooks.content.register((contents) => {
    const docEl = contents.document;
    const head = docEl.head;
    if (head && !docEl.getElementById("saad-reader-fonts")) {
      const link = docEl.createElement("link");
      link.id = "saad-reader-fonts";
      link.rel = "stylesheet";
      link.href = `${window.location.origin}/fonts/local-fonts.css`;
      head.appendChild(link);
    }

    let tsX = 0, tsY = 0;
    docEl.addEventListener("touchstart", (e) => {
      if (e.touches.length === 1) { tsX = e.touches[0].clientX; tsY = e.touches[0].clientY; }
    }, { passive: true });
    docEl.addEventListener("touchend", (e) => {
      if (e.changedTouches.length !== 1 || state.prefs.readerMode === "scroll") return;
      const dx = e.changedTouches[0].clientX - tsX;
      const dy = e.changedTouches[0].clientY - tsY;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx > 0) readerNextPage(); else readerPrevPage();
      }
    }, { passive: true });

    docEl.addEventListener("click", (e) => {
      const sel = contents.window.getSelection();
      if (sel && sel.toString().trim().length > 0) return;
      if (e.target.closest("a, button")) return;
      handleReaderTapZone(e.clientX, contents.window.innerWidth);
    });
  });

  rendition.on("selected", (cfiRange, contents) => {
    const text = contents.window.getSelection()?.toString().trim() || "";
    if (text.length < 2) return;
    state.reader.pendingSelection = { text, cfiRange, contents };
    $("reader-selection-bar")?.classList.remove("hidden");
  });

  rendition.on("relocated", (location) => {
    const start = location?.start;
    if (!start) return;
    state.reader.currentCfi = start.cfi || "";
    state.reader.currentSpineIndex = Number(start.index) || 0;
    state.reader.sessionPagesTurned += 1;

    const chap = state.reader.toc.find((t) => start.href && t.href && start.href.includes(t.href.split("#")[0]));
    state.reader.currentChapterTitle = chap?.label || book.authorName || "";
    $("reader-chapter-label").textContent = state.reader.currentChapterTitle;

    let pct = 0;
    if (state.reader.locationsReady && epubBook.locations?.length()) {
      pct = Math.round((epubBook.locations.percentageFromCfi(start.cfi) || 0) * 100);
    } else if (typeof start.percentage === "number") {
      pct = Math.round(start.percentage * 100);
    } else if (epubBook.spine?.items?.length) {
      pct = Math.round(((state.reader.currentSpineIndex + 1) / epubBook.spine.items.length) * 100);
    }

    state.reader.percent = Math.min(100, Math.max(0, pct));
    if (state.reader.previewPercent > 0 && state.reader.percent > state.reader.previewPercent) { showPreviewLockOverlay(); return; }

    updateReaderProgressUI();
    updateReaderBookmarkIcon();
    persistBookProgress(book, { cfi: state.reader.currentCfi, percent: state.reader.percent, chapterTitle: state.reader.currentChapterTitle });

    if (state.reader.percent >= 97 && state.reader.completionShownForId !== book.id && state.reader.sessionPagesTurned > 1 && !state.reader.previewPercent) {
      state.reader.completionShownForId = book.id;
      openCompletionModal(book);
    }
  });

  const savedCfi = state.reader.previewPercent > 0 ? undefined : (jumpTarget?.cfi || state.progressMap[book.id]?.cfi || undefined);
  await rendition.display(savedCfi);
  applySavedEpubHighlights(book.id);
  epubBook.locations.generate(1200).then(() => { state.reader.locationsReady = true; }).catch(() => {});
}

function handleReaderTapZone(clientX, width) {
  const mode = state.prefs.readerMode || "scroll";
  if (mode === "scroll") { setReaderHudVisible(!state.reader.hudVisible, true); return; }
  const ratio = clientX / Math.max(1, width);
  if (ratio < 0.24) readerNextPage();
  else if (ratio > 0.76) readerPrevPage();
  else setReaderHudVisible(!state.reader.hudVisible, true);
}

function flattenToc(items, out = [], depth = 0) {
  for (const item of items || []) {
    out.push({ label: String(item.label || "").trim(), href: item.href || "", depth });
    if (Array.isArray(item.subitems) && item.subitems.length) flattenToc(item.subitems, out, depth + 1);
  }
  return out;
}

function applySavedEpubHighlights(bookId) {
  const rend = state.reader.rendition;
  if (!rend) return;
  state.highlights.filter((h) => h.bookId === bookId && h.cfiRange).forEach((h) => {
    try {
      rend.annotations.highlight(h.cfiRange, { id: h.id }, null, "sq-hl", {
        fill: HIGHLIGHT_FILLS[h.color] || HIGHLIGHT_FILLS.amber, "fill-opacity": "0.55"
      });
    } catch { /* ignore */ }
  });
}

function readerNextPage() {
  const r = state.reader;
  if (!r.open || r.previewLocked) return;
  if (r.format === "pdf") {
    const step = (state.prefs.readerMode === "spread" && window.innerWidth >= 760) ? 2 : 1;
    if (r.pdfPage + step <= r.pdfTotal) {
      r.pdfPage += step;
      r.sessionPagesTurned += 1;
      if (state.prefs.readerMode === "scroll") {
        $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`)?.scrollIntoView({ behavior: "smooth" });
        syncPdfProgressState();
      } else renderPdfPaginatedView();
    }
  } else r.rendition?.next();
}

function readerPrevPage() {
  const r = state.reader;
  if (!r.open) return;
  if (r.format === "pdf") {
    const step = (state.prefs.readerMode === "spread" && window.innerWidth >= 760) ? 2 : 1;
    if (r.pdfPage > 1) {
      r.pdfPage = Math.max(1, r.pdfPage - step);
      r.sessionPagesTurned += 1;
      if (state.prefs.readerMode === "scroll") {
        $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`)?.scrollIntoView({ behavior: "smooth" });
        syncPdfProgressState();
      } else renderPdfPaginatedView();
    }
  } else r.rendition?.prev();
}

function updateReaderProgressUI() {
  const r = state.reader;
  const pct = Math.min(100, Math.max(0, Number(r.percent) || 0));
  $("reader-scrubber").value = pct;
  $("reader-achievement-text").textContent = r.format === "pdf" ? `${pct}% · صفحة ${r.pdfPage} من ${r.pdfTotal}` : `${pct}%`;

  const timerEl = $("reader-timer-label");
  if (timerEl) {
    if (r.format === "pdf" && r.pdfTotal > 1) {
      const remPages = Math.max(0, r.pdfTotal - r.pdfPage);
      const estMins = Math.max(1, Math.round(remPages * 1.4));
      timerEl.textContent = remPages === 0 ? "الصفحة الأخيرة" : `متبقي ~${estMins >= 60 ? `${Math.floor(estMins / 60)}س ${estMins % 60}د` : `${estMins} د`}`;
    } else {
      timerEl.textContent = `اليوم: ${state.dailyRead?.mins || 0}/${state.prefs.dailyGoalMins || 20} د`;
    }
  }
}

function hideSelectionBar() {
  $("reader-selection-bar")?.classList.add("hidden");
  state.reader.pendingSelection = null;
}

async function saveHighlight(color = "amber", note = "", manualText = "") {
  const sel = state.reader.pendingSelection;
  const book = state.reader.book;
  const text = (manualText || sel?.text || "").replace(/\s+/g, " ").trim();
  if (!text || !book) return;

  const id = `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const item = {
    id,
    bookId: book.id,
    bookTitle: book.title,
    text: text.slice(0, 600),
    color,
    note: note.trim(),
    cfiRange: sel?.cfiRange || "",
    page: state.reader.format === "pdf" ? state.reader.pdfPage : null,
    createdAtMs: Date.now()
  };

  state.highlights.unshift(item);
  saveScopedLocalState("highlights");

  if (state.reader.rendition && item.cfiRange) {
    try {
      state.reader.rendition.annotations.highlight(item.cfiRange, { id }, null, "sq-hl", {
        fill: HIGHLIGHT_FILLS[color] || HIGHLIGHT_FILLS.amber, "fill-opacity": "0.55"
      });
    } catch { /* ignore */ }
  }

  sel?.contents?.window?.getSelection()?.removeAllRanges();
  window.getSelection?.()?.removeAllRanges?.();
  hideSelectionBar();

  if (state.user && !isEffectiveOffline()) {
    setDoc(doc(db, "users", state.user.uid, "highlights", id), { ...item, createdAt: serverTimestamp() }).catch(() => {});
  }
  showToast("تم حفظ التظليل ✓", "", "success", 2000);
}

async function toggleCurrentBookmark() {
  const r = state.reader;
  if (!r.book) return;
  const idx = state.bookmarks.findIndex((b) =>
    b.bookId === r.book.id && (r.format === "pdf" ? b.page === r.pdfPage : b.cfi === r.currentCfi)
  );
  if (idx >= 0) {
    const removed = state.bookmarks.splice(idx, 1)[0];
    saveScopedLocalState("bookmarks");
    if (state.user && !isEffectiveOffline()) deleteDoc(doc(db, "users", state.user.uid, "bookmarks", removed.id)).catch(() => {});
    updateReaderBookmarkIcon();
    return showToast("أُزيلت الإشارة المرجعية", "", "info", 1800);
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
  saveScopedLocalState("bookmarks");
  if (state.user && !isEffectiveOffline()) {
    setDoc(doc(db, "users", state.user.uid, "bookmarks", id), { ...bm, createdAt: serverTimestamp() }).catch(() => {});
  }
  updateReaderBookmarkIcon();
  showToast("حُفظت الإشارة المرجعية ✓", bm.label, "success", 2000);
}

function updateReaderBookmarkIcon() {
  const btn = $("btn-reader-bookmark-top");
  const r = state.reader;
  if (!btn || !r.book) return;
  const saved = state.bookmarks.some((b) =>
    b.bookId === r.book.id && (r.format === "pdf" ? b.page === r.pdfPage : b.cfi && b.cfi === r.currentCfi)
  );
  btn.classList.toggle("is-active", saved);
  btn.querySelector(".ms-icon").textContent = saved ? "bookmark" : "bookmark_border";
}

async function runAntiSpoilerSearch(queryText) {
  const q = String(queryText || "").trim();
  const resEl = $("reader-search-results");
  const statusEl = $("reader-search-status");
  if (!q || !state.reader.book) return;

  const antiSpoiler = $("toggle-anti-spoiler")?.checked !== false;
  statusEl.textContent = "جاري البحث...";
  resEl.innerHTML = "";
  const matches = [];
  const r = state.reader;
  const qNorm = normalizeArabic(q);

  try {
    if (r.format === "epub" && r.epubBook) {
      const items = r.epubBook.spine?.spineItems || [];
      const limitIdx = antiSpoiler ? Math.min(items.length - 1, r.currentSpineIndex) : items.length - 1;
      for (let i = 0; i <= limitIdx; i++) {
        const item = items[i];
        await item.load(r.epubBook.load.bind(r.epubBook));
        const found = await item.find(q);
        found.forEach((f) => matches.push({ excerpt: f.excerpt || q, cfi: f.cfi, label: `الفصل ${i + 1}` }));
        item.unload();
        if (matches.length >= 35) break;
      }
    } else if (r.format === "pdf" && r.pdfDoc) {
      const limitPage = antiSpoiler ? r.pdfPage : r.pdfTotal;
      for (let p = 1; p <= limitPage; p++) {
        const page = await r.pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const raw = content.items.map((it) => it.str).join(" ");
        if (normalizeArabic(raw).includes(qNorm)) matches.push({ excerpt: raw.slice(0, 140), page: p, label: `صفحة ${p}` });
        if (matches.length >= 35) break;
      }
    }
  } catch (err) {
    statusEl.textContent = `تعذّر البحث: ${err.message}`;
    return;
  }

  statusEl.textContent = matches.length ? `تم العثور على ${matches.length} نتيجة${antiSpoiler ? " (ضمن ما قرأته فقط)" : ""}.` : "لا توجد نتائج مطابقة.";
  resEl.innerHTML = matches.map((m, idx) => `<button type="button" class="toc-item" data-search-jump="${idx}"><strong>${escapeHtml(m.label)}</strong><span class="toc-item-sub">${escapeHtml(m.excerpt)}</span></button>`).join("");

  $$("[data-search-jump]", resEl).forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = matches[Number(btn.dataset.searchJump)];
      if (!target) return;
      closeAllModals();
      if (target.cfi) r.rendition?.display(target.cfi);
      else if (target.page) {
        r.pdfPage = target.page;
        if (state.prefs.readerMode === "scroll") {
          $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${target.page}"]`)?.scrollIntoView({ behavior: "smooth" });
          syncPdfProgressState();
        } else renderPdfPaginatedView();
      }
    });
  });
}

function openTocModal() {
  const r = state.reader;
  if (!r.book) return;
  const chapEl = $("toc-chapters-list");
  if (r.toc.length) {
    chapEl.innerHTML = r.toc.map((t, idx) => `<button type="button" class="toc-item" data-toc-idx="${idx}" style="padding-right:${12 + (t.depth || 0) * 14}px;"><strong class="safe-text">${escapeHtml(t.label || `فصل ${idx + 1}`)}</strong></button>`).join("");
  } else if (r.format === "pdf") {
    let html = "";
    for (let p = 1; p <= Math.min(r.pdfTotal, 400); p++) html += `<button type="button" class="toc-item" data-toc-pdf-page="${p}"><strong>صفحة ${p}</strong></button>`;
    chapEl.innerHTML = html;
  } else chapEl.innerHTML = `<p class="field-hint" style="text-align:center;padding:16px;">لا يوجد فهرس فصول مدمج.</p>`;

  const bms = state.bookmarks.filter((b) => b.bookId === r.book.id);
  $("toc-bookmarks-list").innerHTML = bms.length
    ? bms.map((b) => `<button type="button" class="toc-item" data-jump-bm="${escapeHtml(b.id)}"><strong>${escapeHtml(b.label)}</strong></button>`).join("")
    : `<p class="field-hint" style="text-align:center;padding:16px;">لا توجد إشارات محفوظة.</p>`;

  const hls = state.highlights.filter((h) => h.bookId === r.book.id);
  $("toc-highlights-list").innerHTML = hls.length
    ? hls.map((h) => `<button type="button" class="toc-item" data-jump-hl="${escapeHtml(h.id)}"><strong class="safe-text">«${escapeHtml(h.text.slice(0, 110))}»</strong></button>`).join("")
    : `<p class="field-hint" style="text-align:center;padding:16px;">لا توجد تظليلات محفوظة.</p>`;

  openModal("modal-toc");
}

function openCompletionModal(book) {
  const isCurr = Boolean(book.isCurriculum || getPartnerById(book.partnerId)?.type === "curriculum");
  $("comp-book-title").textContent = `أتممت قراءة «${book.title}»`;
  $("comp-rate-box").classList.toggle("hidden", Boolean(book.isLocal) || isCurr || isEffectiveOffline());
  paintStarPicker($("comp-star-picker"), 5);
  let chosenStars = 5;
  $$("[data-cstar]").forEach((b) => { b.onclick = () => { chosenStars = Number(b.dataset.cstar) || 5; paintStarPicker($("comp-star-picker"), chosenStars); }; });
  $("btn-comp-open-review").onclick = async () => {
    closeAllModals();
    await submitBookRating(book, chosenStars, "");
    closeBookReader();
    openBookPage(book.id);
  };
  openModal("modal-completion");
}

/* ==========================================================================
   16. استوديو الصوتيات الهادئة ومؤقت النوم
   ========================================================================== */

const AudioStudio = (() => {
  let ctx = null;
  const natureNodes = { rain: null, wind: null, fire: null };
  const natureVols = { rain: 0.45, wind: 0.40, fire: 0.50 };
  const noiseBuffers = {};
  const player = new Audio();
  player.volume = 0.75;
  let playlist = [];
  let trackIdx = -1;
  let loopTrack = false;
  let sleepEndTime = 0;
  let sleepInterval = null;

  function ensureContext() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function getNoiseBuffer(ac, type = "pink") {
    if (noiseBuffers[type]) return noiseBuffers[type];
    const length = ac.sampleRate * 4;
    const buf = ac.createBuffer(1, length, ac.sampleRate);
    const out = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lastOut = 0;
    for (let i = 0; i < length; i++) {
      const w = Math.random() * 2 - 1;
      if (type === "brown") {
        out[i] = ((lastOut + 0.02 * w) / 1.02) * 2.8;
        lastOut = out[i] / 2.8;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
        b6 = w * 0.115926;
      }
    }
    noiseBuffers[type] = buf;
    return buf;
  }

  function startNature(kind) {
    const ac = ensureContext();
    const src = ac.createBufferSource();
    src.buffer = getNoiseBuffer(ac, kind === "rain" ? "pink" : "brown");
    src.loop = true;

    const filter = ac.createBiquadFilter();
    if (kind === "rain") { filter.type = "lowpass"; filter.frequency.value = 1350; }
    else if (kind === "wind") { filter.type = "bandpass"; filter.frequency.value = 420; filter.Q.value = 2.0; }
    else { filter.type = "lowpass"; filter.frequency.value = 200; }

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.001, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, natureVols[kind] * 0.62), ac.currentTime + 0.6);

    src.connect(filter).connect(gain).connect(ac.destination);
    src.start();
    natureNodes[kind] = { src, gain };
    syncIndicators();
  }

  function stopNature(kind) {
    const entry = natureNodes[kind];
    if (!entry) return;
    try {
      if (ctx) entry.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      setTimeout(() => { try { entry.src.stop(); entry.src.disconnect(); entry.gain.disconnect(); } catch { /* ignore */ } }, 240);
    } catch { /* ignore */ }
    natureNodes[kind] = null;
    syncIndicators();
  }

  function syncIndicators() {
    ["rain", "wind", "fire"].forEach((k) => {
      const on = Boolean(natureNodes[k]);
      document.querySelector(`[data-nature-card="${k}"]`)?.classList.toggle("is-playing", on);
      const st = $(`status-nature-${k}`);
      if (st) { st.textContent = on ? "يعمل" : "متوقف"; st.className = `pill-tag ${on ? "pill-ok" : "pill-neutral"}`; }
    });
    const playingDev = !player.paused && playlist.length > 0;
    if ($("dp-play-icon")) $("dp-play-icon").textContent = playingDev ? "pause" : "play_arrow";
    $("dp-disc-icon")?.classList.toggle("spinning", playingDev);
    const any = Boolean(natureNodes.rain || natureNodes.wind || natureNodes.fire || !player.paused);
    $("btn-topbar-audio-active")?.classList.toggle("hidden", !any);
    $("btn-reader-audio-top")?.classList.toggle("is-active", any);
    $("btn-tool-audio")?.classList.toggle("active", any);
  }

  function playTrack(idx) {
    if (!playlist.length) return;
    trackIdx = ((idx % playlist.length) + playlist.length) % playlist.length;
    player.src = playlist[trackIdx].url;
    player.loop = loopTrack;
    player.play().catch(() => {});
    $("dp-track-title").textContent = playlist[trackIdx].name;
    $("dp-track-sub").textContent = `مقطع ${trackIdx + 1} من ${playlist.length}`;
    renderPlaylist();
    syncIndicators();
  }

  function renderPlaylist() {
    const el = $("dp-playlist");
    if (!el) return;
    el.innerHTML = playlist.map((t, i) => `
      <button type="button" class="dp-track-item ${i === trackIdx ? "active" : ""}" data-dp-idx="${i}">
        <span class="safe-text">${escapeHtml(t.name)}</span>
        <span class="ms-icon" style="font-size:18px;">${i === trackIdx && !player.paused ? "graphic_eq" : "play_arrow"}</span>
      </button>`).join("");
    $$("[data-dp-idx]", el).forEach((b) => b.addEventListener("click", () => playTrack(Number(b.dataset.dpIdx))));
  }

  player.addEventListener("timeupdate", () => {
    if (!Number.isFinite(player.duration) || player.duration <= 0) return;
    $("dp-cur-time").textContent = formatClock(player.currentTime);
    $("dp-dur-time").textContent = formatClock(player.duration);
    $("dp-seek-bar").value = Math.round((player.currentTime / player.duration) * 100);
  });
  player.addEventListener("play", syncIndicators);
  player.addEventListener("pause", syncIndicators);
  player.addEventListener("ended", () => { if (!loopTrack && playlist.length > 1) playTrack(trackIdx + 1); else syncIndicators(); });

  return {
    toggleNature: (k) => (natureNodes[k] ? stopNature(k) : startNature(k)),
    setNatureVol: (k, v) => {
      natureVols[k] = Math.min(1, Math.max(0, Number(v) / 100));
      if (natureNodes[k] && ctx) natureNodes[k].gain.gain.setTargetAtTime(Math.max(0.001, natureVols[k] * 0.62), ctx.currentTime, 0.05);
    },
    stopAllNature: () => ["rain", "wind", "fire"].forEach(stopNature),
    addTracks: (files) => {
      const valid = Array.from(files || []).filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg|aac)$/i.test(f.name));
      if (!valid.length) return;
      valid.forEach((f) => playlist.push({ name: f.name.replace(/\.[^.]+$/, ""), url: URL.createObjectURL(f) }));
      renderPlaylist();
      if (trackIdx < 0) playTrack(0);
    },
    togglePlay: () => {
      if (!playlist.length) return $("input-import-audio")?.click();
      if (trackIdx < 0) return playTrack(0);
      if (player.paused) player.play().catch(() => {}); else player.pause();
    },
    next: () => playTrack(trackIdx + 1),
    prev: () => playTrack(trackIdx - 1),
    seek: (pct) => { if (Number.isFinite(player.duration)) player.currentTime = (Number(pct) / 100) * player.duration; },
    toggleLoop: () => { loopTrack = !loopTrack; player.loop = loopTrack; $("btn-dp-loop")?.classList.toggle("audio-pulse-btn", loopTrack); },
    setSleepTimer: (mins) => {
      clearInterval(sleepInterval); sleepInterval = null;
      $$(".sleep-pill").forEach((b) => b.classList.toggle("active", Number(b.dataset.sleepMin) === mins));
      const badge = $("sleep-timer-countdown");
      if (!mins || mins <= 0) { sleepEndTime = 0; badge?.classList.add("hidden"); return; }
      sleepEndTime = Date.now() + mins * 60000;
      badge?.classList.remove("hidden");
      const tick = () => {
        const rem = Math.max(0, Math.floor((sleepEndTime - Date.now()) / 1000));
        if (badge) badge.textContent = formatClock(rem);
        if (rem <= 0) {
          clearInterval(sleepInterval); sleepInterval = null;
          ["rain", "wind", "fire"].forEach(stopNature);
          player.pause();
          PodcastCtrl.pause();
          badge?.classList.add("hidden");
          showToast("انتهى مؤقت النوم", "أُوقفت الصوتيات والبودكاست بهدوء.", "info");
        }
      };
      tick();
      sleepInterval = setInterval(tick, 1000);
    }
  };
})();

/* ==========================================================================
   17. النوافذ، الإشعارات، الدخول السريع بـ Google، وزر الرجوع في أندرويد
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

function closeAllModals(force = false) {
  if (!force && state.updateInfo?.force && !$("modal-app-update")?.classList.contains("hidden")) {
    return;
  }
  const backdrop = $("modal-backdrop");
  if (!backdrop) return;
  $$(".modal-dialog", backdrop).forEach((d) => d.classList.add("hidden"));
  backdrop.classList.add("hidden");
  backdrop.setAttribute("aria-hidden", "true");
  state.actionConfirmCb = null;
  state.pendingPinProfileId = null;
}

function askAction(title, msg, primaryLabel, onConfirm, icon = "help") {
  $("action-title").textContent = title;
  $("action-msg").textContent = msg;
  $("action-icon-name").textContent = icon;
  $("btn-action-primary").textContent = primaryLabel;
  state.actionConfirmCb = onConfirm;
  openModal("modal-action");
}

function openManageProfilesModal() {
  $("manage-profiles-list").innerHTML = state.subProfiles.map((p) => `
    <div class="bookmark-row" style="padding:9px 12px;">
      <div>
        <strong>${escapeHtml(p.name)}</strong>
        ${p.kids ? `<span class="pill-tag pill-ok" style="margin-right:4px;">أطفال</span>` : ""}
        ${p.pin ? `<span class="pill-tag pill-neutral" style="margin-right:4px;">PIN محمي</span>` : ""}
        ${p.id === state.activeSubProfileId ? `<span class="pill-tag pill-accent" style="margin-right:4px;">نشط</span>` : ""}
      </div>
      ${p.id !== "main" ? `<button type="button" class="btn btn-danger btn-xs" data-del-subprof="${escapeHtml(p.id)}">حذف</button>` : ""}
    </div>`).join("");
  openModal("modal-manage-profiles");
}

function openDevicesModal(maxLimit = null, customMsg = "") {
  const myId = getDeviceId();
  $("devices-modal-title").textContent = maxLimit ? `حد الأجهزة (${maxLimit} أجهزة)` : "الأجهزة المسجّلة";
  $("devices-modal-desc").textContent = customMsg || "يمكنك إلغاء تفعيل أي جهاز قديم لإتاحة مكان لجهاز جديد.";
  $("devices-list").innerHTML = (state.devices || []).map((d) => `
    <div class="bookmark-row" style="padding:10px 12px;">
      <div>
        <strong>${escapeHtml(d.name || "جهاز")} ${d.id === myId ? `<span class="pill-tag pill-ok">هذا الجهاز</span>` : ""}</strong>
        <span class="field-hint" style="display:block;">آخر نشاط: ${escapeHtml(formatDateAr(d.lastActiveAt))}</span>
      </div>
      ${d.id !== myId ? `<button type="button" class="btn btn-danger btn-xs" data-remove-device="${escapeHtml(d.id)}">إلغاء التفعيل</button>` : ""}
    </div>`).join("") || `<p class="field-hint">لا توجد أجهزة مسجّلة.</p>`;
  openModal("modal-devices");
}

function openNotificationsModal() {
  const adminNotifs = getRelevantAdminNotifications();
  const latestId = adminNotifs[0]?.id || state.newReleases[0]?.id || "";
  if (latestId) localStorage.setItem(LS_KEYS.seenNotifId, latestId);
  $("notifs-dot")?.classList.add("hidden");

  let html = "";
  adminNotifs.forEach((n) => {
    html += `
      <button type="button" class="search-res-item" data-open-notif-type="${escapeHtml(n.openType || "app")}" data-open-notif-id="${escapeHtml(n.openId || "")}">
        <span class="ms-icon" style="color:var(--brand);">campaign</span>
        <div style="flex:1;min-width:0;">
          <strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(n.title || "إشعار من ص")}</strong>
          <span class="field-hint" style="display:block;">${escapeHtml(n.body || "")}</span>
          <span class="field-hint">${escapeHtml(formatDateAr(n.createdAtMs))}</span>
        </div>
      </button>`;
  });

  state.newReleases.forEach((b) => {
    html += `
      <button type="button" class="search-res-item" data-open-book-page="${escapeHtml(b.id)}">
        ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" class="search-res-thumb" alt="">` : `<div class="search-res-thumb">${escapeHtml((b.title || "ص").slice(0, 1))}</div>`}
        <div style="flex:1;min-width:0;">
          <strong class="safe-text" style="display:block;font-size:0.86rem;">إصدار جديد: ${escapeHtml(b.title)}</strong>
          <span class="field-hint">${escapeHtml(b.authorName || getPartnerById(b.partnerId)?.name || "")} · ${escapeHtml(formatDateAr(b.createdAtMs))}</span>
        </div>
      </button>`;
  });

  $("notifications-list").innerHTML = html || `<p class="field-hint" style="text-align:center;padding:18px;">لا توجد إشعارات أو إصدارات جديدة حالياً.</p>`;
  openModal("modal-notifications");
}

async function handleRedeemCode(e) {
  e.preventDefault();
  if (!requireSignedIn("تفعيل أكواد الهدايا والاشتراك")) return;
  const code = $("input-redeem-code").value.trim().toUpperCase();
  if (!code) return;

  try {
    const cSnap = await getDoc(doc(db, "coupons", code));
    if (!cSnap.exists()) return showToast("رمز غير صحيح", "تأكد من كتابة الرمز بشكل سليم.", "error");
    const c = cSnap.data();
    if (c.active === false) return showToast("الرمز متوقف", "", "error");
    if (c.expiresAt && toMs(c.expiresAt) < Date.now()) return showToast("انتهت صلاحية الرمز", "", "error");
    if ((c.usedCount || 0) >= (c.maxUses || 1)) return showToast("استُنفد عدد استخدامات الرمز", "", "error");

    const email = normalizeEmail(state.user.email);
    const days = Math.min(365, Math.max(1, Number(c.days) || 30));
    const newExp = new Date(Date.now() + days * 86400000);
    const subDocId = `${email}_${c.scope === "all" ? "all" : (c.partnerId || "all")}`;

    await setDoc(doc(db, "subscriptions", subDocId), {
      email,
      active: true,
      scope: c.scope || "all",
      partnerId: c.partnerId || "",
      lifetime: false,
      couponCode: code,
      expiresAt: Timestamp.fromDate(newExp),
      note: `تفعيل عبر رمز: ${code}`,
      updatedAt: serverTimestamp()
    }, { merge: true });

    await updateDoc(doc(db, "coupons", code), { usedCount: increment(1), usedBy: arrayUnion(email) });

    $("input-redeem-code").value = "";
    await syncUserCloudData(state.user);
    renderAllViews();
    showToast("مبارك! فُعّلت عضوية ص Pro ✓", `أصبح اشتراكك نشطاً لمدة ${days} يوماً.`, "success", 4200);
  } catch (err) {
    showToast("تعذّر التفعيل", err.message, "error");
  }
}

// تسجيل الدخول بحساب Google (يقرأ Web Client ID من التطبيق ومن السحابة، مع معالجة واضحة لرمز 10)
async function triggerGoogleLogin() {
  if (isEffectiveOffline()) {
    return showToast("لا يوجد اتصال بالإنترنت", "اتصل بالإنترنت لتسجيل الدخول ومزامنة مكتبتك.", "warning");
  }

  const nativeGoogle = getNativePlugins().SaadGoogleAuth;
  if (isRunningInNativeApp() && nativeGoogle?.signIn) {
    try {
      const res = await nativeGoogle.signIn({
        webClientId: String(state.appSettings?.googleWebClientId || "").trim()
      });
      if (res?.idToken) {
        const credential = GoogleAuthProvider.credential(res.idToken);
        await signInWithCredential(auth, credential);
        showToast("أهلاً بك في ص ✓", "تم تسجيل الدخول بحساب Google في جهازك.", "success", 2400);
        return;
      }
    } catch (err) {
      const msg = String(err?.message || "");
      if (/CANCELLED|cancel/i.test(msg)) return;
      if (/10/.test(msg)) {
        showToast(
          "يتطلب ضبط Web Client ID في Firebase",
          "تأكد من إضافة بصمة SHA-1 و Web Client ID الصحيح (من قسم Web SDK) في إعدادات المشروع ثم أعد المحاولة.",
          "warning",
          5200
        );
        return;
      }
      if (!/NOT_CONFIGURED/i.test(msg)) {
        showToast("تعذّر تسجيل الدخول السريع", msg || "حاول مجدداً.", "warning", 3500);
        return;
      }
    }
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, provider);
    } else if (err.code !== "auth/popup-closed-by-user") {
      showToast("تعذّر تسجيل الدخول", err.message, "error");
    }
  }
}

function handleHardwareBackButton() {
  if (!$("podcast-episode-sheet")?.classList.contains("hidden")) {
    PodcastCtrl.closeEpisodeSheet();
    return;
  }
  if (!$("modal-backdrop")?.classList.contains("hidden")) {
    closeAllModals();
    return;
  }
  if (state.reader.open) {
    if (!$("reader-selection-bar")?.classList.contains("hidden")) { hideSelectionBar(); return; }
    closeBookReader();
    return;
  }
  if (state.activeView === "podcasts" && !$("podcast-detail-panel")?.classList.contains("hidden")) {
    $("podcast-detail-panel")?.classList.add("hidden");
    $("podcasts-home-panel")?.classList.remove("hidden");
    return;
  }
  if (state.navStack.length > 1) { navigateBack(); return; }
  if (state.activeView !== "library") { navigateToView("library", true); return; }
  const now = Date.now();
  if (now - state.lastBackTapMs < 2000) getNativePlugins().App?.exitApp?.();
  else {
    state.lastBackTapMs = now;
    showToast("اضغط زر الرجوع مرة أخرى للخروج", "", "info", 1800);
  }
}

function setupNativeAndroidBridge() {
  window.handleAndroidBackButton = handleHardwareBackButton;
  if (!isRunningInNativeApp()) return;

  const AppPlugin = getNativePlugins().App;
  if (AppPlugin?.addListener) {
    AppPlugin.addListener("backButton", () => handleHardwareBackButton());
    AppPlugin.addListener("appUrlOpen", (event) => {
      if (event?.url) handleIncomingDeepLink(event.url);
    });
  }

  const PushPlugin = getNativePlugin("SaadPush");
  if (PushPlugin?.addListener) {
    PushPlugin.addListener("pushAction", (ev) => {
      if (ev?.openType) navigateByActionTarget(ev.openType, ev.openId || "");
    });
  }

  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[target="_blank"]');
    if (!a || !a.href || a.href.startsWith("mailto:") || a.href.startsWith("tel:")) return;
    e.preventDefault();
    openExternalUrl(a.href);
  });
}

function navigateByActionTarget(type, id = "") {
  const t = String(type || "").toLowerCase();
  if (!t || t === "app") return;
  if (t === "update") return checkAppUpdateAvailable(true);
  if (t === "partners-policy" || t === "policy") return openLegalModal("partners");
  if (t === "book" && id) return openBookPage(id);
  if (t === "partner" && id) return openProviderPage(id);
  if (t === "author" && id) return openAuthorPage(id);
  if (t === "podcasts" || t === "podcast") {
    navigateToView("podcasts", true);
    if (id) PodcastCtrl.search(id);
  }
}

function handleIncomingDeepLink(urlStr = window.location.href) {
  try {
    const u = new URL(urlStr);
    let type = (u.searchParams.get("openType") || u.searchParams.get("type") || "").toLowerCase();
    let id = u.searchParams.get("openId") || u.searchParams.get("id") || "";
    if (!type && u.pathname.startsWith("/go/")) {
      const parts = u.pathname.split("/").filter(Boolean);
      type = (parts[1] || "").toLowerCase();
      id = decodeURIComponent(parts.slice(2).join("/"));
    }
    navigateByActionTarget(type, id);
  } catch { /* ignore */ }
}

/* ==========================================================================
   18. ربط كافة الأحداث والتفاعلات ومستمعي التحميل المئوي
   ========================================================================== */

function bindEvents() {
  PodcastCtrl.bindUI();

  // تحديث واجهة تحميل الكتب وتحديث الـ APK لحظياً بالنسبة المئوية
  SaadDownloader.subscribe((task) => {
    if (!task) return;
    if (task.id === "app_update_apk") {
      syncUpdateModalProgress(task);
      if (task.status === "done") {
        showToast("اكتمل تحميل التحديث 100% ✓", "جاري فتح نافذة التثبيت...", "success", 3200);
        triggerNativeApkInstall(task.relativePath);
      }
      return;
    }
    if (task.id?.startsWith("book_")) {
      const bid = task.id.slice(5);
      if (task.status === "done") {
        loadVaultIndex().then(() => {
          renderLibraryView();
          if (state.activeView === "book" && state.activeBookId === bid) openBookPage(bid, false);
          showToast("اكتمل حفظ الكتاب أوفلاين 100% ✓", task.meta?.title || "", "success", 2800);
        });
      } else if (state.activeView === "book" && state.activeBookId === bid) {
        const btn = $("btn-bp-offline-action");
        if (btn) {
          if (task.status === "downloading") {
            btn.className = "btn btn-primary btn-sm";
            btn.innerHTML = `<span class="ms-icon">pause</span><span dir="ltr">جاري الحفظ ${task.percent}%</span>`;
          } else if (task.status === "paused") {
            btn.className = "btn btn-soft btn-sm";
            btn.innerHTML = `<span class="ms-icon">play_arrow</span><span>استئناف ${task.percent}%</span>`;
          }
        }
      }
    }
  });

  // مشاركة الملف المحلي باسمه المعدّل في «ص» (أيقونة فقط)
  $("btn-book-share-local")?.addEventListener("click", async () => {
    const b = findBookById(state.activeBookId);
    if (!b?.isLocal) return;
    try {
      await Vault.shareLocalBook(b);
    } catch (err) {
      if (err?.name !== "AbortError") showToast("تعذّرت مشاركة الملف", err.message, "error");
    }
  });

  // التحديث الذاتي للتطبيق
  $("btn-check-app-update")?.addEventListener("click", async () => {
    if (isEffectiveOffline()) return showToast("لا يوجد اتصال بالإنترنت", "اتصل بالشبكة للتحقق من وجود تحديثات.", "warning");
    showToast("جاري التحقق من آخر إصدار...", "", "info", 1500);
    await loadAppSettingsAndCatalog();
    checkAppUpdateAvailable(true);
  });
  $("btn-upd-start")?.addEventListener("click", handleAppUpdateAction);
  $("btn-upd-later")?.addEventListener("click", () => closeAllModals());

  $("btn-accept-terms")?.addEventListener("click", () => {
    localStorage.setItem(LS_KEYS.termsAccepted, "1");
    $("terms-gate-overlay")?.classList.add("hidden");
    if (state.user && !isEffectiveOffline()) {
      setDoc(doc(db, "users", state.user.uid), { termsAccepted: true, termsAcceptedAt: serverTimestamp() }, { merge: true }).catch(() => {});
    }
    checkMultiProfileGate();
  });

  $("btn-unlock-biometric")?.addEventListener("click", async () => {
    try {
      await verifyDeviceBiometric();
      state.sessionUnlocked = true;
      $("lock-screen-overlay")?.classList.add("hidden");
      checkMultiProfileGate();
    } catch (err) {
      showToast("لم يتم التحقق", err.message, "warning");
    }
  });

  $("btn-gate-manage-profiles")?.addEventListener("click", () => {
    $("profile-gate-overlay")?.classList.add("hidden");
    navigateToView("profile", true);
    openManageProfilesModal();
  });

  $("btn-brand-home")?.addEventListener("click", () => navigateToView("library", true));
  $("topbar-pro-badge")?.addEventListener("click", () => navigateToView("profile", true));
  $("btn-open-smart-search")?.addEventListener("click", openSmartSearchModal);
  $("btn-topbar-notifs")?.addEventListener("click", openNotificationsModal);
  $("btn-topbar-audio-active")?.addEventListener("click", () => openModal("modal-audio-studio"));
  $("btn-topbar-offline-toggle")?.addEventListener("click", () => {
    if (!navigator.onLine) return showToast("لا يوجد اتصال بالإنترنت", "", "warning");
    state.offlineMode = false;
    localStorage.setItem(LS_KEYS.offlineMode, "0");
    applyOfflineModeUI();
    loadAppSettingsAndCatalog().then(() => renderAllViews());
    showToast("تمت العودة للوضع المتصل", "", "success", 2000);
  });

  $$(".dock-btn[data-dock-view]").forEach((btn) => btn.addEventListener("click", () => navigateToView(btn.dataset.dockView, true)));

  $("btn-lib-import")?.addEventListener("click", () => $("input-import-book")?.click());
  $("input-import-book")?.addEventListener("change", (e) => { handleImportLocalFiles(e.target.files); e.target.value = ""; });
  $("btn-manage-custom-shelves")?.addEventListener("click", () => openCustomShelvesModal(null));
  $("btn-rail-count-hint")?.addEventListener("click", () => navigateToView("profile", true));
  $("btn-handoff-dismiss")?.addEventListener("click", () => { state.handoffCandidate = null; $("handoff-banner")?.classList.add("hidden"); });

  $$("[data-lib-filter]").forEach((btn) => btn.addEventListener("click", () => { state.libFilter = btn.dataset.libFilter; renderLibraryView(); }));
  $$(".display-btn[data-display-mode]").forEach((btn) => btn.addEventListener("click", () => { state.prefs.displayMode = btn.dataset.displayMode; persistPrefs(); renderLibraryView(); }));
  $$("[data-disc-filter]").forEach((btn) => btn.addEventListener("click", () => { state.discFilter = btn.dataset.discFilter; renderDiscoverView(); }));

  // أحداث البودكاست
  $("btn-podcast-search-go")?.addEventListener("click", () => PodcastCtrl.search($("podcast-search-input")?.value));
  $("podcast-search-input")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); PodcastCtrl.search(e.target.value); } });
  $$("[data-pod-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.podcasts.activeTab = btn.dataset.podTab;
      if (state.podcasts.activeTab === "arabic" || state.podcasts.activeTab === "global") PodcastCtrl.loadCatalog(state.podcasts.activeTab);
      else PodcastCtrl.renderView();
    });
  });
  $("btn-podcast-back")?.addEventListener("click", () => {
    $("podcast-detail-panel")?.classList.add("hidden");
    $("podcasts-home-panel")?.classList.remove("hidden");
  });
  $("btn-pod-follow")?.addEventListener("click", () => PodcastCtrl.toggleFollow(state.podcasts.activeShow));
  $("btn-share-podcast")?.addEventListener("click", () => {
    const show = state.podcasts.activeShow;
    if (!show) return;
    shareSmartLink({
      title: show.title,
      text: `استمع لبودكاست «${show.title}» على تطبيق ص`,
      url: buildSmartLink("podcast", show.id || show.title, { title: show.title || "", img: show.artwork || "" })
    });
  });

  $("btn-share-app")?.addEventListener("click", () => {
    const appName = state.appSettings?.appName || "ص";
    shareSmartLink({ title: `تطبيق ${appName}`, text: `حمّل تطبيق «${appName}» للقراءة والبودكاست العربي والعالمي`, url: buildSmartLink("app") });
  });
  $("btn-share-book")?.addEventListener("click", () => {
    const b = findBookById(state.activeBookId);
    if (!b || b.isLocal) return;
    shareSmartLink({ title: b.title, text: `اقرأ «${b.title}» على تطبيق ص`, url: buildSmartLink("book", b.id) });
  });
  $("btn-share-provider")?.addEventListener("click", () => {
    const p = getPartnerById(state.activeProviderId);
    if (!p) return;
    shareSmartLink({ title: p.name, text: `تصفّح مكتبة «${p.name}» على تطبيق ص`, url: buildSmartLink("partner", p.id) });
  });
  $("btn-share-author")?.addEventListener("click", () => {
    if (!state.activeAuthorName) return;
    shareSmartLink({ title: state.activeAuthorName, text: `أعمال المؤلف ${state.activeAuthorName} على تطبيق ص`, url: buildSmartLink("author", state.activeAuthorName) });
  });

  $("bp-author-btn")?.addEventListener("click", () => {
    const b = findBookById(state.activeBookId);
    if (b && !b.isLocal && b.authorName) openAuthorPage(b.authorName);
  });
  $("btn-author-request-update")?.addEventListener("click", () => openSupportModal("author_update", state.activeAuthorName));

  $("curricula-search-input")?.addEventListener("input", renderCurriculaView);
  $("btn-change-curriculum")?.addEventListener("click", () => $("browse-curricula-section")?.scrollIntoView({ behavior: "smooth" }));
  $("btn-close-curr-preview")?.addEventListener("click", () => { state.previewCurriculumId = null; renderCurriculaView(); });

  $$("[data-curr-tool]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tool = btn.dataset.currTool;
      if (tool !== "books" && !requireSignedIn("أدوات الطالب (مذكرة المراجعة والبطاقات والمخطط)")) return;
      state.activeCurriculumTool = tool;
      $$("[data-curr-tool]").forEach((b) => b.classList.toggle("active", b === btn));
      ["books", "notebook", "flashcards", "planner"].forEach((k) => $(`curr-panel-${k}`)?.classList.toggle("active", k === tool));
    });
  });

  $("btn-print-study-notebook")?.addEventListener("click", () => window.print());
  $("btn-add-flashcard")?.addEventListener("click", () => {
    if (!requireSignedIn("إنشاء بطاقات الاستذكار")) return;
    $("form-add-flashcard")?.reset();
    openModal("modal-flashcard-add");
  });
  $("form-add-flashcard")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const front = $("fc-front").value.trim();
    const back = $("fc-back").value.trim();
    if (!front || !back) return;
    state.flashcards.unshift({ id: `fc_${Date.now().toString(36)}`, subject: $("fc-subject").value.trim() || "مراجعة", front, back });
    await persistStudentTools();
    closeAllModals();
    renderCurriculumFlashcards();
    showToast("أُضيفت البطاقة ✓", "", "success", 2000);
  });

  $("curr-planner-grid")?.addEventListener("input", (e) => {
    const dayIdx = e.target.dataset.plannerDay;
    if (dayIdx === undefined) return;
    state.studyPlanner[dayIdx] = e.target.value;
    persistStudentTools();
  });

  $("btn-book-edit-local")?.addEventListener("click", () => openEditLocalBookModal(state.activeBookId));
  $("btn-book-delete-local")?.addEventListener("click", () => {
    const b = findBookById(state.activeBookId);
    if (!b?.isLocal) return;
    askAction("حذف الملف من جهازك", `سيُزال «${b.title}» نهائياً من خزنة التطبيق.`, "حذف الآن", async () => {
      await Vault.deleteLocal(b.id);
      delete state.myLibrary[b.id];
      delete state.progressMap[b.id];
      await persistLibraryAndShelves();
      saveScopedLocalState("progress");
      await loadVaultIndex();
      navigateBack();
      renderAllViews();
      showToast("تم حذف الملف", "", "info");
    }, "delete");
  });

  $("form-edit-local-book")?.addEventListener("submit", saveEditedLocalBook);
  $("btn-pick-local-cover")?.addEventListener("click", () => $("input-book-cover-file")?.click());
  $("input-book-cover-file")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const dataUrl = await compressImageFile(f, 300, 440, false, 0.75);
      state.pendingLocalCoverDataUrl = dataUrl;
      $("edit-local-cover-preview").innerHTML = `<img src="${escapeHtml(dataUrl)}" alt="">`;
    } catch (err) { showToast("تعذّر معالجة الصورة", err.message, "error"); }
    e.target.value = "";
  });

  $("btn-bp-assign-shelf")?.addEventListener("click", () => openCustomShelvesModal(state.activeBookId));
  $("form-new-shelf")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("input-new-shelf-name").value.trim();
    if (!name) return;
    state.customShelves.push({ id: `sh_${Date.now().toString(36)}`, name });
    $("input-new-shelf-name").value = "";
    await persistLibraryAndShelves();
    renderCustomShelvesModalList();
    renderLibraryView();
  });

  $$("#bp-star-picker .star-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const book = findBookById(state.activeBookId);
      if (!book) return;
      activeBookRatingSelected = Number(btn.dataset.star) || 5;
      paintStarPicker($("bp-star-picker"), activeBookRatingSelected);
      $("form-book-review")?.classList.remove("hidden");
      await submitBookRating(book, activeBookRatingSelected, "");
    });
  });

  $("form-book-review")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const book = findBookById(state.activeBookId);
    if (!book || !activeBookRatingSelected) return;
    await submitBookRating(book, activeBookRatingSelected, $("bp-review-input").value);
  });

  $("comments-sort-select")?.addEventListener("change", () => {
    const b = findBookById(state.activeBookId);
    if (b) loadBookCommunityData(b);
  });

  $("form-new-comment")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const book = findBookById(state.activeBookId);
    if (!book || !requireSignedIn("كتابة التعليقات")) return;
    const text = $("new-comment-input").value.trim();
    if (text.length < 2) return;
    const finished = state.myLibrary[book.id]?.status === "finished" || (state.progressMap[book.id]?.percent || 0) >= 95;
    await addDoc(collection(db, "books", book.id, "comments"), {
      uid: state.user.uid,
      userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
      userPhoto: state.userDoc?.photoDataUrl || "",
      text,
      verifiedFinish: finished,
      likesCount: 0,
      likedBy: [],
      repliesCount: 0,
      createdAt: serverTimestamp()
    });
    await updateDoc(doc(db, "books", book.id), { reviewsCount: increment(1) }).catch(() => {});
    $("new-comment-input").value = "";
    loadBookCommunityData(book);
  });

  ["clarity", "exercises", "level"].forEach((k) => {
    $(`edu-${k}`)?.addEventListener("input", (e) => { $(`val-edu-${k}`).textContent = e.target.value; });
  });
  $("form-edu-eval")?.addEventListener("submit", submitEduEvaluation);
  $("btn-edu-goto-profile")?.addEventListener("click", () => {
    navigateToView("profile", true);
    if (state.user) {
      $("edit-prof-name").value = state.userDoc?.name || state.user.displayName || "";
      $("edit-prof-school").value = state.userDoc?.schoolName || "";
      openModal("modal-edit-profile");
    }
  });

  $$("[data-quotes-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.quotesTab;
      $$("[data-quotes-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      $("quotes-panel-highlights").classList.toggle("active", t === "highlights");
      $("quotes-panel-bookmarks").classList.toggle("active", t === "bookmarks");
    });
  });

  $$("[data-qc-style]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.quoteCardStyle = btn.dataset.qcStyle;
      $$("[data-qc-style]").forEach((b) => b.classList.toggle("active", b === btn));
      renderQuoteCardCanvas();
    });
  });
  $("btn-qc-download")?.addEventListener("click", () => {
    const c = $("quote-card-canvas");
    if (!c) return;
    const a = document.createElement("a");
    a.download = `saad-quote-${Date.now()}.png`;
    a.href = c.toDataURL("image/png");
    a.click();
  });
  $("btn-qc-share")?.addEventListener("click", async () => {
    const c = $("quote-card-canvas");
    if (!c) return;
    c.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], "saad-quote.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "اقتباس من تطبيق ص" }).catch(() => {});
      } else {
        const a = document.createElement("a");
        a.download = "saad-quote.png";
        a.href = URL.createObjectURL(blob);
        a.click();
        showToast("تم حفظ صورة البطاقة", "", "success");
      }
    }, "image/png");
  });
  $("btn-dict-copy")?.addEventListener("click", () => {
    const txt = $("dict-result-box")?.textContent?.trim() || "";
    if (txt) navigator.clipboard.writeText(txt).then(() => showToast("تم نسخ الترجمة", "", "success", 1800)).catch(() => {});
  });

  $("btn-profile-google-login")?.addEventListener("click", () => triggerGoogleLogin());
  $("btn-profile-logout")?.addEventListener("click", () => {
    askAction("تسجيل الخروج", "هل تريد تسجيل الخروج من حسابك على هذا الجهاز؟ ستبقى ملفاتك المحلية محفوظة.", "تسجيل الخروج", async () => {
      await getNativePlugins().SaadGoogleAuth?.signOut?.().catch(() => {});
      await signOut(auth);
      showToast("تم تسجيل الخروج بنجاح", "", "info");
    }, "logout");
  });
  $("btn-profile-switch-subprof")?.addEventListener("click", () => checkMultiProfileGate(true));
  $("btn-open-support-center")?.addEventListener("click", () => openSupportModal("support"));

  $("sup-type")?.addEventListener("change", (e) => $("sup-author-fields")?.classList.toggle("hidden", e.target.value !== "author_update"));
  $("btn-sup-pick-photo")?.addEventListener("click", () => $("input-support-photo-file")?.click());
  $("input-support-photo-file")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const dataUrl = await compressImageFile(f, 220, 220, true, 0.78);
      $("sup-photo-data").value = dataUrl;
      $("sup-photo-status").textContent = "تم إرفاق الصورة ✓";
    } catch (err) { showToast("تعذّر معالجة الصورة", err.message, "error"); }
    e.target.value = "";
  });
  $("form-support-ticket")?.addEventListener("submit", handleSubmitSupportTicket);

  $("btn-change-avatar")?.addEventListener("click", () => $("input-avatar-file")?.click());
  $("input-avatar-file")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file || !state.user) return;
    try {
      const compressed = await compressImageFile(file, 128, 128, true, 0.72);
      state.userDoc = { ...(state.userDoc || {}), photoDataUrl: compressed };
      await setDoc(doc(db, "users", state.user.uid), { photoDataUrl: compressed }, { merge: true });
      renderProfileView();
      showToast("تم تحديث صورتك ✓", "", "success", 2000);
    } catch (err) { showToast("تعذّر تحديث الصورة", err.message, "error"); }
    e.target.value = "";
  });

  $("btn-edit-profile-info")?.addEventListener("click", () => {
    $("edit-prof-name").value = state.userDoc?.name || state.user?.displayName || "";
    $("edit-prof-school").value = state.userDoc?.schoolName || "";
    openModal("modal-edit-profile");
  });
  $("form-edit-profile")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    const name = $("edit-prof-name").value.trim();
    const schoolName = $("edit-prof-school").value.trim();
    if (!name) return;
    state.userDoc = { ...(state.userDoc || {}), name, schoolName };
    await setDoc(doc(db, "users", state.user.uid), { name, schoolName }, { merge: true });
    closeAllModals();
    renderProfileView();
    showToast("تم حفظ بياناتك ✓", "", "success", 2000);
  });

  $("form-redeem-code")?.addEventListener("submit", handleRedeemCode);

  $("toggle-offline-mode")?.addEventListener("change", (e) => {
    state.offlineMode = e.target.checked;
    localStorage.setItem(LS_KEYS.offlineMode, state.offlineMode ? "1" : "0");
    applyOfflineModeUI();
    renderAllViews();
    if (!state.offlineMode && navigator.onLine) loadAppSettingsAndCatalog().then(() => renderAllViews());
  });

  $("toggle-biometric-lock")?.addEventListener("change", async (e) => {
    if (e.target.checked) {
      try {
        await registerDeviceBiometric();
        state.prefs.biometricLockEnabled = true;
        state.sessionUnlocked = true;
        await persistPrefs();
        showToast("تم تفعيل قفل أمان الجهاز ✓", "", "success");
      } catch (err) {
        e.target.checked = false;
        showToast("تعذّر التفعيل", err.message, "warning");
      }
    } else {
      askAction("إيقاف قفل البصمة", "هل تريد تعطيل الحماية بالبصمة عند فتح التطبيق؟", "تعطيل", async () => {
        state.prefs.biometricLockEnabled = false;
        localStorage.removeItem(LS_KEYS.biometricCred);
        await persistPrefs();
        syncPrefsUI();
        showToast("تم إيقاف قفل البصمة", "", "info");
      }, "lock_open");
      e.target.checked = true;
    }
  });

  $("toggle-multi-profiles")?.addEventListener("change", async (e) => {
    state.prefs.multiProfilesEnabled = e.target.checked;
    await persistPrefs();
    syncPrefsUI();
    renderProfileView();
    if (e.target.checked) openManageProfilesModal();
  });
  $("btn-switch-profile-now")?.addEventListener("click", () => checkMultiProfileGate(true));
  $("btn-open-profiles-modal")?.addEventListener("click", openManageProfilesModal);
  $("form-add-subprofile")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.subProfiles.length >= 5) return showToast("الحد الأقصى 5 ملفات", "", "warning");
    const name = $("subprof-name").value.trim();
    const pin = ($("subprof-pin")?.value || "").replace(/[^\d]/g, "").slice(0, 4);
    if (pin && pin.length !== 4) return showToast("رمز PIN يجب أن يكون 4 أرقام", "", "warning");
    const kids = $("subprof-kids").checked;
    if (!name) return;
    state.subProfiles.push({ id: `prof_${Date.now().toString(36)}`, name, kids, pin });
    $("subprof-name").value = "";
    if ($("subprof-pin")) $("subprof-pin").value = "";
    $("subprof-kids").checked = false;
    saveScopedLocalState("subprofiles");
    if (state.user && !isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { subProfiles: state.subProfiles }, { merge: true }).catch(() => {});
    openManageProfilesModal();
  });

  $("form-pin-check")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const prof = state.subProfiles.find((p) => p.id === state.pendingPinProfileId);
    if (!prof) return closeAllModals();
    if ($("input-pin-verify").value.trim() === prof.pin) activateSubProfile(prof.id);
    else { $("input-pin-verify").value = ""; showToast("رمز PIN غير صحيح", "حاول مرة أخرى.", "error", 2200); }
  });

  $("btn-open-devices-modal")?.addEventListener("click", () => openDevicesModal());
  $("toggle-app-dark")?.addEventListener("change", (e) => { state.prefs.appDark = e.target.checked; persistPrefs(); applyAppBranding(); });
  $("toggle-auto-night-paper")?.addEventListener("change", (e) => { state.prefs.autoNightPaper = e.target.checked; persistPrefs(); });
  $("select-daily-goal")?.addEventListener("change", (e) => { state.prefs.dailyGoalMins = Number(e.target.value) || 20; persistPrefs(); renderProfileView(); });
  $("select-continue-count")?.addEventListener("change", (e) => { state.prefs.continueCount = Number(e.target.value) || 5; persistPrefs(); renderContinueRail(); });
  $("select-hud-timeout")?.addEventListener("change", (e) => { state.prefs.hudTimeoutSec = Number(e.target.value); persistPrefs(); });

  $("btn-clear-offline-cache")?.addEventListener("click", () => {
    askAction("تنظيف المنزّلات الأوفلاين", "سيتم حذف النسخ المخزنة بدون إنترنت من الكتب وحلقات البودكاست دون المساس بملفات جهازك.", "تنظيف الآن", async () => {
      await Promise.all([Vault.clearOffline(), Vault.clearPodcast()]);
      await loadVaultIndex();
      renderAllViews();
      showToast("تم التنظيف ✓", "", "success");
    }, "cleaning_services");
  });

  $("smart-search-input")?.addEventListener("input", (e) => runSmartSearch(e.target.value));
  $("smart-search-input")?.addEventListener("keydown", (e) => { if (e.key === "Enter") recordSearchQuery(e.target.value); });
  $("btn-clear-smart-search")?.addEventListener("click", () => { $("smart-search-input").value = ""; runSmartSearch(""); $("smart-search-input").focus(); });

  // أحداث القارئ
  $("btn-reader-close")?.addEventListener("click", closeBookReader);
  $("btn-preview-lock-close")?.addEventListener("click", closeBookReader);
  $("btn-page-next")?.addEventListener("click", readerNextPage);
  $("btn-page-prev")?.addEventListener("click", readerPrevPage);
  $("btn-reader-bookmark-top")?.addEventListener("click", toggleCurrentBookmark);
  $("btn-tool-hide-hud")?.addEventListener("click", () => setReaderHudVisible(false, false));
  $("btn-tool-focus")?.addEventListener("click", () => {
    state.reader.focusMode = !state.reader.focusMode;
    $("reader-focus-overlay")?.classList.toggle("hidden", !state.reader.focusMode);
    $("btn-tool-focus")?.classList.toggle("active", state.reader.focusMode);
  });

  $("btn-tool-quote-page")?.addEventListener("click", () => {
    clearHudTimer();
    state.reader.manualQuoteMode = true;
    $("note-modal-title").textContent = "اقتباس / ملاحظة للصفحة الحالية";
    $("note-quote-preview").textContent = `${state.reader.book?.title || ""} · ${state.reader.currentChapterTitle || ""}`;
    $("note-manual-quote-wrap")?.classList.remove("hidden");
    $("note-manual-quote-input").value = "";
    $("note-text-input").value = "";
    openModal("modal-note");
  });

  $("btn-reader-offline-save")?.addEventListener("click", () => toggleBookOfflineDownload(state.reader.book));

  const pdfViewer = $("pdf-viewer");
  pdfViewer?.addEventListener("scroll", () => {
    if (state.prefs.readerMode !== "scroll" || state.reader.pdfScrollRaf) return;
    state.reader.pdfScrollRaf = requestAnimationFrame(() => { state.reader.pdfScrollRaf = null; detectCenterPdfPage(); });
  }, { passive: true });

  const syncPdfSelectionFromDom = () => {
    if (!state.reader.open || state.reader.format !== "pdf") return;
    const txt = (window.getSelection?.()?.toString() || "").replace(/\s+/g, " ").trim();
    if (txt.length >= 2) {
      state.reader.pendingSelection = { text: txt, cfiRange: "", contents: null };
      $("reader-selection-bar")?.classList.remove("hidden");
    } else if (!state.reader.pendingSelection?.cfiRange) {
      $("reader-selection-bar")?.classList.add("hidden");
    }
  };

  document.addEventListener("selectionchange", () => {
    if (!state.reader.open || state.reader.format !== "pdf") return;
    if (state.reader.selectionDebounce) clearTimeout(state.reader.selectionDebounce);
    state.reader.selectionDebounce = setTimeout(syncPdfSelectionFromDom, 180);
  });

  let pdfTsX = 0, pdfTsY = 0;
  pdfViewer?.addEventListener("touchstart", (e) => { if (e.touches.length === 1) { pdfTsX = e.touches[0].clientX; pdfTsY = e.touches[0].clientY; } }, { passive: true });
  pdfViewer?.addEventListener("touchend", (e) => {
    if (e.changedTouches.length !== 1 || state.prefs.readerMode === "scroll") return;
    const dx = e.changedTouches[0].clientX - pdfTsX;
    const dy = e.changedTouches[0].clientY - pdfTsY;
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.25) { if (dx > 0) readerNextPage(); else readerPrevPage(); }
  }, { passive: true });
  pdfViewer?.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    if ((window.getSelection?.()?.toString()?.trim() || "").length >= 2) return;
    handleReaderTapZone(e.clientX, window.innerWidth);
  });

  $("btn-pdf-zoom-in")?.addEventListener("click", () => { state.reader.pdfScale = Math.min(2.2, +(state.reader.pdfScale + 0.15).toFixed(2)); setReaderHudVisible(true, true); buildPdfLayout(); });
  $("btn-pdf-zoom-out")?.addEventListener("click", () => { state.reader.pdfScale = Math.max(0.65, +(state.reader.pdfScale - 0.15).toFixed(2)); setReaderHudVisible(true, true); buildPdfLayout(); });

  $("reader-scrubber")?.addEventListener("change", (e) => {
    const pct = Number(e.target.value) || 0;
    const r = state.reader;
    setReaderHudVisible(true, true);
    if (r.format === "pdf") {
      r.pdfPage = Math.max(1, Math.min(r.pdfTotal, Math.round((pct / 100) * r.pdfTotal) || 1));
      if (state.prefs.readerMode === "scroll") {
        $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`)?.scrollIntoView({ behavior: "instant" });
        syncPdfProgressState();
      } else renderPdfPaginatedView();
    } else if (r.epubBook && r.locationsReady) {
      const cfi = r.epubBook.locations.cfiFromPercentage(pct / 100);
      if (cfi) r.rendition?.display(cfi);
    }
  });

  $("btn-tool-toc")?.addEventListener("click", () => { clearHudTimer(); openTocModal(); });
  $("btn-tool-theme")?.addEventListener("click", () => { clearHudTimer(); openModal("modal-reader-theme"); });
  $("btn-tool-search")?.addEventListener("click", () => { clearHudTimer(); openModal("modal-reader-search"); $("reader-search-input")?.focus(); });
  $("btn-tool-audio")?.addEventListener("click", () => { clearHudTimer(); openModal("modal-audio-studio"); });
  $("btn-reader-audio-top")?.addEventListener("click", () => { clearHudTimer(); openModal("modal-audio-studio"); });

  $$("[data-hl-color]").forEach((btn) => btn.addEventListener("click", () => saveHighlight(btn.dataset.hlColor)));
  $("btn-sel-note")?.addEventListener("click", () => {
    if (!state.reader.pendingSelection) return;
    state.reader.manualQuoteMode = false;
    $("note-modal-title").textContent = "ملاحظة شخصية";
    $("note-quote-preview").textContent = `«${state.reader.pendingSelection.text}»`;
    $("note-manual-quote-wrap")?.classList.add("hidden");
    $("note-text-input").value = "";
    openModal("modal-note");
  });
  $("btn-sel-card")?.addEventListener("click", () => {
    const sel = state.reader.pendingSelection;
    if (!sel) return;
    const text = sel.text;
    hideSelectionBar();
    openQuoteCardStudio(text, state.reader.book?.title, state.reader.book?.authorName);
  });
  $("btn-sel-dict")?.addEventListener("click", () => {
    const sel = state.reader.pendingSelection;
    if (!sel) return;
    const text = sel.text;
    hideSelectionBar();
    openDictionaryModal(text);
  });
  $("form-note")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.reader.manualQuoteMode) {
      const manualTxt = $("note-manual-quote-input").value.trim() || $("note-text-input").value.trim();
      await saveHighlight("amber", $("note-text-input").value, manualTxt);
    } else await saveHighlight("amber", $("note-text-input").value);
    closeAllModals();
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

  $$("[data-rmode]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.prefs.readerMode = btn.dataset.rmode;
      syncPrefsUI();
      persistPrefs();
      if (!state.reader.open) return;
      if (state.reader.format === "pdf") await buildPdfLayout();
      else if (state.reader.book) {
        const curCfi = state.reader.currentCfi;
        const bId = state.reader.book.id;
        closeAllModals();
        openBookReader(bId, { cfi: curCfi }, state.reader.previewPercent);
      }
    });
  });

  $$("[data-rtheme]").forEach((btn) => btn.addEventListener("click", () => { state.prefs.readerTheme = btn.dataset.rtheme; syncPrefsUI(); applyReaderTypographyAndTheme(); persistPrefs(); }));
  $$("[data-rfont]").forEach((btn) => btn.addEventListener("click", () => { state.prefs.fontFamily = btn.dataset.rfont; syncPrefsUI(); applyReaderTypographyAndTheme(); persistPrefs(); }));
  $("slider-warmth")?.addEventListener("input", (e) => { state.prefs.warmth = Number(e.target.value) || 0; $("val-warmth").textContent = `${state.prefs.warmth}%`; applyReaderTypographyAndTheme(); });
  $("slider-warmth")?.addEventListener("change", persistPrefs);
  $("slider-font-size")?.addEventListener("input", (e) => { state.prefs.fontSize = Number(e.target.value) || 110; $("val-font-size").textContent = `${state.prefs.fontSize}%`; applyReaderTypographyAndTheme(); });
  $("slider-font-size")?.addEventListener("change", persistPrefs);
  $("slider-line-height")?.addEventListener("input", (e) => { state.prefs.lineHeight = Number(e.target.value) || 1.8; $("val-line-height").textContent = String(state.prefs.lineHeight); applyReaderTypographyAndTheme(); });
  $("slider-line-height")?.addEventListener("change", persistPrefs);

  $$("[data-toc-tab]").forEach((btn) => btn.addEventListener("click", () => {
    const t = btn.dataset.tocTab;
    $$("[data-toc-tab]").forEach((b) => b.classList.toggle("active", b === btn));
    $("toc-panel-chapters").classList.toggle("active", t === "chapters");
    $("toc-panel-bookmarks").classList.toggle("active", t === "bookmarks");
    $("toc-panel-highlights").classList.toggle("active", t === "highlights");
  }));
  $("form-reader-search")?.addEventListener("submit", (e) => { e.preventDefault(); runAntiSpoilerSearch($("reader-search-input").value); });

  $$("[data-audio-tab]").forEach((btn) => btn.addEventListener("click", () => {
    const t = btn.dataset.audioTab;
    $$("[data-audio-tab]").forEach((b) => b.classList.toggle("active", b === btn));
    $("audio-panel-nature").classList.toggle("active", t === "nature");
    $("audio-panel-device").classList.toggle("active", t === "device");
  }));
  $$("[data-nature-toggle]").forEach((b) => b.addEventListener("click", () => AudioStudio.toggleNature(b.dataset.natureToggle)));
  $$("[data-nature-vol]").forEach((i) => i.addEventListener("input", (e) => AudioStudio.setNatureVol(i.dataset.natureVol, e.target.value)));
  $("btn-stop-all-nature")?.addEventListener("click", () => AudioStudio.stopAllNature());
  $("btn-pick-audio-files")?.addEventListener("click", () => $("input-import-audio")?.click());
  $("input-import-audio")?.addEventListener("change", (e) => { AudioStudio.addTracks(e.target.files); e.target.value = ""; });
  $("btn-dp-play")?.addEventListener("click", () => AudioStudio.togglePlay());
  $("btn-dp-next")?.addEventListener("click", () => AudioStudio.next());
  $("btn-dp-prev")?.addEventListener("click", () => AudioStudio.prev());
  $("btn-dp-loop")?.addEventListener("click", () => AudioStudio.toggleLoop());
  $("dp-seek-bar")?.addEventListener("input", (e) => AudioStudio.seek(e.target.value));
  $$("[data-sleep-min]").forEach((b) => b.addEventListener("click", () => AudioStudio.setSleepTimer(Number(b.dataset.sleepMin))));

  $("btn-action-primary")?.addEventListener("click", async () => { const cb = state.actionConfirmCb; closeAllModals(true); if (cb) await cb(); });
  $("btn-action-secondary")?.addEventListener("click", () => closeAllModals());
  $$(".modal-close").forEach((b) => b.addEventListener("click", () => closeAllModals()));
  $("modal-backdrop")?.addEventListener("click", (e) => { if (e.target === $("modal-backdrop")) closeAllModals(); });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return closeAllModals();
    if (!state.reader.open || !$("modal-backdrop").classList.contains("hidden")) return;
    if (e.key === "ArrowLeft") readerNextPage();
    else if (e.key === "ArrowRight") readerPrevPage();
  });

  // المفوّض الموحّد للأحداث (مع نوافذ التأكيد المنبثقة لكل حذف أو تعديل مؤثر)
  document.addEventListener("click", async (e) => {
    const el = e.target.closest(
      "[data-back-nav],[data-open-legal],[data-open-notif-type],[data-open-book-page],[data-resume-book],[data-open-provider],[data-open-author],[data-smart-q],[data-search-in-podcasts],[data-open-pod-idx],[data-play-pod-idx],[data-dl-pod-idx],[data-play-offline-pod],[data-del-offline-pod],[data-curr-term],[data-hl-to-fc],[data-flip-fc],[data-del-fc],[data-quote-card-hl],[data-pick-custom-shelf],[data-set-read-status],[data-assign-shelf-id],[data-del-shelf-id],[data-adopt-curr],[data-preview-curr],[data-pick-subprofile],[data-del-subprof],[data-remove-device],[data-qbook],[data-jump-hl],[data-del-hl],[data-jump-bm],[data-del-bm],[data-toc-idx],[data-toc-pdf-page],[data-like-comment],[data-toggle-reply-box],[data-send-reply],[data-del-comment],[data-like-reply]"
    );
    if (!el) return;

    if (el.hasAttribute("data-back-nav")) return navigateBack();
    if (el.dataset.openLegal) return openLegalModal(el.dataset.openLegal);
    if (el.dataset.openNotifType) { closeAllModals(); return navigateByActionTarget(el.dataset.openNotifType, el.dataset.openNotifId || ""); }
    if (el.dataset.openBookPage) { closeAllModals(); return openBookPage(el.dataset.openBookPage); }
    if (el.dataset.resumeBook) return openBookReader(el.dataset.resumeBook);
    if (el.dataset.openProvider) { closeAllModals(); return openProviderPage(el.dataset.openProvider); }
    if (el.dataset.openAuthor) { closeAllModals(); return openAuthorPage(el.dataset.openAuthor); }

    if (el.dataset.smartQ) {
      $("smart-search-input").value = el.dataset.smartQ;
      recordSearchQuery(el.dataset.smartQ);
      return runSmartSearch(el.dataset.smartQ);
    }

    if (el.dataset.searchInPodcasts) {
      const term = el.dataset.searchInPodcasts;
      closeAllModals();
      navigateToView("podcasts", true);
      if ($("podcast-search-input")) $("podcast-search-input").value = term;
      return PodcastCtrl.search(term);
    }

    if (el.dataset.openPodIdx !== undefined) {
      const tab = el.dataset.openPodTab;
      const list = tab === "global" ? state.podcasts.globalList : tab === "following" ? state.podcasts.followed : tab === "search" ? state.podcasts.searchList : state.podcasts.arabicList;
      const show = list[Number(el.dataset.openPodIdx)];
      if (show) return PodcastCtrl.openShow(show);
    }
    if (el.dataset.playPodIdx !== undefined) {
      const ep = state.podcasts.activeEpisodes[Number(el.dataset.playPodIdx)];
      if (ep) return PodcastCtrl.playEpisode(ep, true);
    }
    if (el.dataset.dlPodIdx !== undefined) {
      const ep = state.podcasts.activeEpisodes[Number(el.dataset.dlPodIdx)];
      if (ep) return PodcastCtrl.handleDownloadToggle(ep);
    }
    if (el.dataset.playOfflinePod) {
      const ep = await Vault.getPodcast(el.dataset.playOfflinePod).catch(() => null);
      if (ep) return PodcastCtrl.playEpisode(ep, true);
    }
    if (el.dataset.delOfflinePod) {
      const pid = el.dataset.delOfflinePod;
      return askAction("حذف الحلقة المنزّلة", "هل تريد حذف هذه الحلقة من ذاكرة جهازك؟", "حذف", async () => {
        await Vault.deletePodcast(pid);
        await loadVaultIndex();
        PodcastCtrl.renderDownloads();
        showToast("تم حذف الحلقة", "", "info", 1800);
      }, "delete");
    }

    if (el.dataset.currTerm !== undefined) { state.activeCurriculumTerm = el.dataset.currTerm; return renderCurriculaView(); }

    if (el.dataset.hlToFc) {
      if (!requireSignedIn("إنشاء بطاقات الاستذكار")) return;
      const hl = state.highlights.find((h) => h.id === el.dataset.hlToFc);
      if (!hl) return;
      state.flashcards.unshift({ id: `fc_${Date.now().toString(36)}`, subject: hl.bookTitle || "مراجعة", front: hl.note || "اشرح / أكمل المعلومة التالية:", back: hl.text });
      await persistStudentTools();
      renderCurriculumFlashcards();
      return showToast("تم تحويلها لبطاقة استذكار ✓", "", "success", 2200);
    }

    if (el.dataset.delFc) {
      e.stopPropagation();
      const fcId = el.dataset.delFc;
      return askAction("حذف بطاقة الاستذكار", "هل تريد حذف هذه البطاقة نهائياً؟", "حذف", async () => {
        state.flashcards = state.flashcards.filter((f) => f.id !== fcId);
        await persistStudentTools();
        renderCurriculumFlashcards();
      }, "delete");
    }

    if (el.dataset.flipFc) {
      const flipped = el.classList.toggle("is-flipped");
      const body = el.querySelector(".flashcard-body");
      const lbl = el.querySelector(".fc-side-lbl");
      if (body) body.textContent = flipped ? body.dataset.fcBack : body.dataset.fcFront;
      if (lbl) lbl.textContent = flipped ? "الإجابة (اضغط للرجوع للسؤال)" : "اضغط لإظهار الإجابة";
      return;
    }

    if (el.dataset.quoteCardHl) {
      const hl = state.highlights.find((h) => h.id === el.dataset.quoteCardHl);
      if (!hl) return;
      const b = findBookById(hl.bookId);
      return openQuoteCardStudio(hl.text, hl.bookTitle || b?.title, b?.authorName || "");
    }

    if (el.dataset.pickCustomShelf !== undefined) { state.activeCustomShelfId = el.dataset.pickCustomShelf; return renderLibraryView(); }

    if (el.dataset.setReadStatus && state.activeBookId) {
      const prev = state.myLibrary[state.activeBookId] || { shelfId: "", addedAt: Date.now() };
      state.myLibrary[state.activeBookId] = { ...prev, status: el.dataset.setReadStatus };
      await persistLibraryAndShelves();
      return openBookPage(state.activeBookId, false);
    }

    if (el.dataset.assignShelfId && state.assigningShelfBookId) {
      const bid = state.assigningShelfBookId;
      const prev = state.myLibrary[bid] || { status: "want", addedAt: Date.now() };
      state.myLibrary[bid] = { ...prev, shelfId: prev.shelfId === el.dataset.assignShelfId ? "" : el.dataset.assignShelfId };
      await persistLibraryAndShelves();
      renderCustomShelvesModalList();
      return renderLibraryView();
    }

    if (el.dataset.delShelfId) {
      const shId = el.dataset.delShelfId;
      return askAction("حذف الرف المخصص", "سيُزال الرف فقط وتبقى الكتب في مكتبتك.", "حذف الرف", async () => {
        state.customShelves = state.customShelves.filter((s) => s.id !== shId);
        if (state.activeCustomShelfId === shId) state.activeCustomShelfId = "";
        await persistLibraryAndShelves();
        renderCustomShelvesModalList();
        renderLibraryView();
      }, "folder_delete");
    }

    if (el.dataset.adoptCurr) return adoptCurriculum(el.dataset.adoptCurr);
    if (el.dataset.previewCurr) { state.previewCurriculumId = el.dataset.previewCurr; return renderCurriculaView(); }

    if (el.dataset.pickSubprofile) {
      const prof = state.subProfiles.find((p) => p.id === el.dataset.pickSubprofile);
      if (!prof) return;
      if (prof.pin) {
        state.pendingPinProfileId = prof.id;
        $("pin-check-title").textContent = `ملف: ${prof.name}`;
        $("input-pin-verify").value = "";
        openModal("modal-pin-check");
        $("input-pin-verify").focus();
        return;
      }
      return activateSubProfile(prof.id);
    }

    if (el.dataset.delSubprof) {
      const pid = el.dataset.delSubprof;
      return askAction("حذف الملف الشخصي", "هل تريد حذف هذا الملف الفرعي؟", "حذف", async () => {
        state.subProfiles = state.subProfiles.filter((p) => p.id !== pid);
        if (state.activeSubProfileId === pid) state.activeSubProfileId = "main";
        saveScopedLocalState("subprofiles");
        if (state.user && !isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { subProfiles: state.subProfiles }, { merge: true }).catch(() => {});
        openManageProfilesModal();
      }, "person_remove");
    }

    if (el.dataset.removeDevice) {
      const devId = el.dataset.removeDevice;
      return askAction("إلغاء تفعيل الجهاز", "هل تريد إزالة هذا الجهاز من حسابك؟", "إزالة الجهاز", async () => {
        state.devices = state.devices.filter((d) => d.id !== devId);
        if (state.user && !isEffectiveOffline()) updateDoc(doc(db, "users", state.user.uid), { devices: state.devices }).catch(() => {});
        openDevicesModal();
        renderProfileView();
        showToast("تم إلغاء تفعيل الجهاز ✓", "", "success", 2000);
      }, "devices");
    }

    if (el.dataset.qbook) { state.quotesBookFilter = el.dataset.qbook; return renderQuotesView(); }

    if (el.dataset.jumpHl) {
      const hl = state.highlights.find((h) => h.id === el.dataset.jumpHl);
      if (!hl) return;
      closeAllModals();
      if (state.reader.open && state.reader.book?.id === hl.bookId) {
        if (hl.cfiRange) state.reader.rendition?.display(hl.cfiRange);
        else if (hl.page) { state.reader.pdfPage = hl.page; buildPdfLayout(); }
      } else openBookReader(hl.bookId, { cfi: hl.cfiRange, page: hl.page });
      return;
    }

    if (el.dataset.delHl) {
      const hlId = el.dataset.delHl;
      return askAction("حذف التظليل", "هل تريد حذف هذا الاقتباس وملاحظته نهائياً؟", "حذف", async () => {
        state.highlights = state.highlights.filter((h) => h.id !== hlId);
        saveScopedLocalState("highlights");
        if (state.user && !isEffectiveOffline()) deleteDoc(doc(db, "users", state.user.uid, "highlights", hlId)).catch(() => {});
        renderQuotesView();
      }, "delete");
    }

    if (el.dataset.jumpBm) {
      const bm = state.bookmarks.find((b) => b.id === el.dataset.jumpBm);
      if (!bm) return;
      closeAllModals();
      if (state.reader.open && state.reader.book?.id === bm.bookId) {
        if (bm.cfi) state.reader.rendition?.display(bm.cfi);
        else if (bm.page) { state.reader.pdfPage = bm.page; buildPdfLayout(); }
      } else openBookReader(bm.bookId, { cfi: bm.cfi, page: bm.page });
      return;
    }

    if (el.dataset.delBm) {
      const bmId = el.dataset.delBm;
      return askAction("حذف الإشارة المرجعية", "هل تريد إزالة هذه الإشارة؟", "حذف", async () => {
        state.bookmarks = state.bookmarks.filter((b) => b.id !== bmId);
        saveScopedLocalState("bookmarks");
        if (state.user && !isEffectiveOffline()) deleteDoc(doc(db, "users", state.user.uid, "bookmarks", bmId)).catch(() => {});
        renderQuotesView();
      }, "bookmark_remove");
    }

    if (el.dataset.tocIdx !== undefined) {
      const item = state.reader.toc[Number(el.dataset.tocIdx)];
      closeAllModals();
      if (item?.href) state.reader.rendition?.display(item.href);
      else if (item?.pageNum) { state.reader.pdfPage = item.pageNum; buildPdfLayout(); }
      return;
    }

    if (el.dataset.tocPdfPage) {
      closeAllModals();
      state.reader.pdfPage = Number(el.dataset.tocPdfPage);
      if (state.prefs.readerMode === "scroll") {
        $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${state.reader.pdfPage}"]`)?.scrollIntoView({ behavior: "instant" });
        syncPdfProgressState();
      } else renderPdfPaginatedView();
      return;
    }

    const activeBook = findBookById(state.activeBookId);
    if (!activeBook) return;

    if (el.dataset.toggleReplyBox) {
      $(`reply-box-${el.dataset.toggleReplyBox}`)?.classList.toggle("hidden");
      $(`reply-input-${el.dataset.toggleReplyBox}`)?.focus();
      return;
    }
    if (el.dataset.sendReply) {
      if (!requireSignedIn("الرد على التعليقات")) return;
      const cid = el.dataset.sendReply;
      const text = $(`reply-input-${cid}`)?.value.trim() || "";
      if (!text) return;
      await addDoc(collection(db, "books", activeBook.id, "comments", cid, "replies"), {
        uid: state.user.uid,
        userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
        userPhoto: state.userDoc?.photoDataUrl || "",
        text,
        likesCount: 0,
        likedBy: [],
        createdAt: serverTimestamp()
      });
      await updateDoc(doc(db, "books", activeBook.id, "comments", cid), { repliesCount: increment(1) }).catch(() => {});
      return loadBookCommunityData(activeBook);
    }
    if (el.dataset.likeComment) {
      if (!requireSignedIn("التفاعل مع التعليقات")) return;
      const cid = el.dataset.likeComment;
      const liked = el.classList.contains("liked");
      await updateDoc(doc(db, "books", activeBook.id, "comments", cid), {
        likesCount: increment(liked ? -1 : 1),
        likedBy: liked ? arrayRemove(state.user.uid) : arrayUnion(state.user.uid)
      }).catch(() => {});
      await updateDoc(doc(db, "books", activeBook.id), { likesCount: increment(liked ? -1 : 1) }).catch(() => {});
      return loadBookCommunityData(activeBook);
    }
    if (el.dataset.likeReply) {
      if (!requireSignedIn("التفاعل مع الردود")) return;
      const [cid, rid] = el.dataset.likeReply.split("|");
      const liked = el.classList.contains("liked");
      await updateDoc(doc(db, "books", activeBook.id, "comments", cid, "replies", rid), {
        likesCount: increment(liked ? -1 : 1),
        likedBy: liked ? arrayRemove(state.user.uid) : arrayUnion(state.user.uid)
      }).catch(() => {});
      return loadBookCommunityData(activeBook);
    }
    if (el.dataset.delComment) {
      const cid = el.dataset.delComment;
      return askAction("حذف التعليق", "هل تريد حذف هذا التعليق نهائياً؟", "حذف", async () => {
        await deleteDoc(doc(db, "books", activeBook.id, "comments", cid)).catch(() => {});
        loadBookCommunityData(activeBook);
      }, "delete");
    }
  });

  window.addEventListener("online", () => { applyOfflineModeUI(); if (!state.offlineMode) loadAppSettingsAndCatalog().then(() => renderAllViews()); });
  window.addEventListener("offline", applyOfflineModeUI);
  window.addEventListener("resize", () => {
    if (state.activeView === "library" && state.prefs.displayMode === "shelf" && !state.reader.open) renderLibraryView();
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    $("pwa-install-box")?.classList.remove("hidden");
  });
  $("btn-install-pwa")?.addEventListener("click", async () => {
    if (!state.deferredPrompt) return;
    state.deferredPrompt.prompt();
    await state.deferredPrompt.userChoice.catch(() => {});
    state.deferredPrompt = null;
    $("pwa-install-box")?.classList.add("hidden");
  });
}

/* ==========================================================================
   19. الإقلاع الفوري مع شاشة التهيئة الأولى المطمئنة (Bootstrap)
   ========================================================================== */

async function bootstrap() {
  mountV3Interface(state.appVersion.name);
  setInitLoaderStatus("جاري تهيئة مكتبتك وتجهيز القارئ...");

  SaadDownloader.init();
  bindEvents();
  setupNativeAndroidBridge();
  loadScopedLocalState();
  applyAppBranding();
  applyOfflineModeUI();

  if (isRunningInNativeApp()) {
    const info = await getNativePlugin("SaadNative")?.getAppInfo?.().catch(() => null);
    if (info?.versionCode) {
      state.appVersion = { name: info.versionName || APP_VERSION_DEFAULT.name, code: Number(info.versionCode) };
      if ($("app-version-label")) $("app-version-label").textContent = `الإصدار الرسمي ${state.appVersion.name}`;
    }
  } else if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  setInitLoaderStatus("جاري فهرسة كتبك المحفوظة محلياً...");
  await loadVaultIndex();
  renderAllViews();

  // إظهار الواجهة فوراً من الكاش المحلي دون انتظار الإنترنت
  if (!checkAppOnlyGate()) {
    $("app-shell").classList.remove("hidden");
    $("floating-dock").classList.remove("hidden");
  }
  $("app-loader")?.classList.add("fade-out");
  setTimeout(() => $("app-loader")?.classList.add("hidden"), 220);

  if (!checkAppOnlyGate() && checkTermsGate()) {
    if (checkBiometricLockGate()) checkMultiProfileGate();
  }

  scheduleBackgroundEngineWarmup();
  syncPushTopics();

  // المزامنة الصامتة في الخلفية (تعمل بسلاسة تحت أضعف شبكة)
  loadAppSettingsAndCatalog().then(() => {
    if (!checkAppOnlyGate()) {
      $("app-shell").classList.remove("hidden");
      $("floating-dock").classList.remove("hidden");
      renderAllViews();
      handleIncomingDeepLink();
    }
  });

  getRedirectResult(auth).catch(() => {});

  onAuthStateChanged(auth, async (user) => {
    state.user = user || null;
    if (user) {
      await syncUserCloudData(user);
    } else {
      state.userDoc = null;
      state.isAdmin = false;
      state.subscriptions = [];
      state.partnerAccessMap = {};
      state.myTickets = [];
      loadScopedLocalState();
      syncPushTopics();
    }
    await loadVaultIndex();
    applyAppBranding();
    if (!checkAppOnlyGate()) {
      $("app-shell").classList.remove("hidden");
      $("floating-dock").classList.remove("hidden");
      renderAllViews();
      if (checkTermsGate() && checkBiometricLockGate()) checkMultiProfileGate();
    }
  });
}

bootstrap();
