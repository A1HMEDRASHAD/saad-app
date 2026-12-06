/**
 * تطبيق «ص» (saad-app) — المنسّق الرئيسي المعياري v4.1.0
 * يربط كامل وحدات المشروع المستقلة داخل مجلد js/ دون حذف أي ميزة من المحرك الأصلي
 */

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
import { createAudioStudio } from "./js/audio-studio.js";
import { createSaadPlayerHub } from "./js/saad-player-hub.js";
import { createV4Controller } from "./js/v4-modules.js";
import { createReaderEngine } from "./js/reader-engine.js";
import { createCommunityTools } from "./js/community-tools.js";
import { createCatalogViews } from "./js/views-catalog.js";

/* ==========================================================================
   1. الثوابت، رقم الإصدار، وإعدادات Firebase
   ========================================================================== */

const APP_VERSION_DEFAULT = { name: "4.0.0", code: 4 };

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
const PDF_CMAP_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/";
const PDF_STD_FONTS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/";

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

  navStack: ["discover"],
  activeView: "discover",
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
   3. أدوات مساعدة عامة
   ========================================================================== */

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function getNativePlugins() { return window.Capacitor?.Plugins || {}; }
function isRunningInNativeApp() { return isNativeApp(); }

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
  const prof = state.activeSubProfileId || "main";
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

function normalizeEmail(email) { return String(email || "").trim().toLowerCase(); }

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
  const fromV4 = String(V4?.getPlatform()?.bridgeUrl || "").trim();
  const raw = fromV4 || String(state.appSettings?.saadBridgeUrl || DEFAULT_SAAD_BRIDGE_URL).trim();
  return (raw || DEFAULT_SAAD_BRIDGE_URL).replace(/\/+$/, "");
}

function buildSmartLink(type, id = "", extraParams = {}) {
  const base = V4 ? V4.buildFlexibleShareUrl(type, id) : `${getSaadBridgeUrl()}/go/${encodeURIComponent(type)}`;
  const qs = new URLSearchParams(extraParams).toString();
  if (!qs) return base;
  return base.includes("?") ? `${base}&${qs}` : `${base}?${qs}`;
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
    showToast("تم نسخ الرابط الذكي", "يفتح مباشرة داخل المنصة أو التطبيق.", "success", 2600);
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
    <button type="button" class="toast-close" aria-label="إغلاق"><span class="ms-icon" style="font-size:17px;">close</span></button>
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

function requireSignedIn(featureLabel = "هذه الميزة") {
  if (state.user) return true;
  askAction(
    "ميزة لأعضاء «ص»",
    `سجّل الدخول مجاناً بحساب Google للاستفادة من ${featureLabel} وحفظ بياناتك بأمان.`,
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
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("تعذّر قراءة ملف الصورة.")); };
    img.src = url;
  });
}

async function httpGetJsonDirect(url) {
  const CapHttp = getNativePlugins().CapacitorHttp;
  if (isRunningInNativeApp() && CapHttp?.get) {
    const res = await CapHttp.get({ url, headers: { Accept: "application/json", "User-Agent": "SaadReaderApp/4.0" } });
    if (res.status >= 200 && res.status < 300) return typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    throw new Error(`HTTP ${res.status}`);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function httpGetTextDirect(url) {
  const CapHttp = getNativePlugins().CapacitorHttp;
  if (isRunningInNativeApp() && CapHttp?.get) {
    const res = await CapHttp.get({ url, headers: { Accept: "application/rss+xml, application/xml, text/xml, */*", "User-Agent": "SaadReaderApp/4.0" } });
    if (res.status >= 200 && res.status < 300) return typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    throw new Error(`HTTP ${res.status}`);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

/* ==========================================================================
   4. دوال الكتالوج والصلاحيات والعضوية
   ========================================================================== */

function isEffectiveOffline() { return state.offlineMode || !navigator.onLine; }
function getPartnerById(partnerId) { return state.partners.find((p) => p.id === partnerId) || null; }
function getActiveSubProfile() { return state.subProfiles.find((p) => p.id === state.activeSubProfileId) || state.subProfiles[0]; }
function isKidsProfileActive() { return Boolean(V4?.isKidsActive() || getActiveSubProfile()?.kids); }
function getCurriculumPartners() { return state.partners.filter((p) => p.type === "curriculum" && p.status !== "suspended"); }
function getGeneralProviders() { return state.partners.filter((p) => p.type !== "curriculum" && p.status !== "suspended"); }

function getGeneralCloudBooks() {
  const kids = isKidsProfileActive();
  return state.cloudBooks.filter((b) => {
    const partner = getPartnerById(b.partnerId);
    if (b.isCurriculum || partner?.type === "curriculum") return false;
    if (partner?.status === "suspended") return false;
    if (kids) {
      const catText = `${b.category || ""} ${b.title || ""}`;
      if (b.kidsFriendly !== true && !/(أطفال|طفل|ناشئة|قصص|حكايات|براعم|kids)/i.test(catText)) return false;
    }
    return true;
  });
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

function canReadBook(book) {
  if (!book) return false;
  if (book.isLocal || book.freeRead === true || state.isAdmin) return true;
  const partner = getPartnerById(book.partnerId);
  if (partner?.type === "curriculum" || book.isCurriculum) return true;

  const now = Date.now();
  if (state.subscriptions.some((s) => s.active !== false && s.scope === "all" && (s.lifetime || toMs(s.expiresAt) > now))) return true;
  if (state.subscriptions.some((s) => s.active !== false && s.partnerId === book.partnerId && (s.lifetime || toMs(s.expiresAt) > now))) return true;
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

/* ==========================================================================
   5. تهيئة الوحدات المعيارية المستقلة داخل مجلد js/
   ========================================================================== */

const AudioStudio = createAudioStudio({
  $,
  $$,
  escapeHtml,
  formatClock,
  showToast,
  onSleepPausePodcast: () => PodcastCtrl?.pause?.()
});

const SaadPlayerHub = createSaadPlayerHub({
  $,
  escapeHtml,
  formatClock,
  showToast,
  askAction,
  getNativePlugin,
  isRunningInNativeApp
});

const V4 = createV4Controller({
  state,
  $,
  escapeHtml,
  isRunningInNativeApp,
  isEffectiveOffline,
  getProMembershipInfo,
  getSaadBridgeUrl,
  showToast,
  navigateToView: (v, r) => navigateToView(v, r),
  onProfileSwitched: () => {
    loadScopedLocalState();
    applyAppBranding();
    Views.renderAllViews();
  },
  onModulesChanged: () => {
    Views.renderAllViews();
  },
  onRequestSaadPlayerPerm: () => SaadPlayerHub.requestMediaPermissions(),
  syncProfilesCloud: () => syncProfilesOnlyToCloud()
});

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
  savePodcastProgress: () => {
    saveJsonLS(LS_KEYS.podcastProgress, state.podcasts.progress);
    const cur = state.podcasts.currentEpisode;
    const pos = cur ? state.podcasts.progress[cur.id || cur.audioUrl] : null;
    if (cur && pos && getNativePlugin("SaadPlayer")?.savePlaybackPosition) {
      getNativePlugin("SaadPlayer").savePlaybackPosition({
        key: `pod_${cur.id || cur.audioUrl}`,
        position: Math.floor(Number(pos.time || pos) || 0)
      }).catch(() => {});
    }
  }
});

const Community = createCommunityTools({
  state,
  $,
  $$,
  escapeHtml,
  toMs,
  formatDateAr,
  normalizeEmail,
  findBookById,
  isEffectiveOffline,
  requireSignedIn,
  askAction,
  showToast,
  openModal,
  closeAllModals,
  httpGetJsonDirect,
  syncUserCloudData: (u) => syncUserCloudData(u),
  db,
  doc,
  collection,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove
});

const Reader = createReaderEngine({
  state,
  $,
  $$,
  escapeHtml,
  normalizeArabic,
  findBookById,
  getPartnerById,
  canReadBook,
  checkDeviceLimitForBook,
  isRunningInNativeApp,
  isEffectiveOffline,
  getSaadBridgeUrl,
  fetchWithBridgeFallback: (url, headers) => V4.fetchWithBridgeFallback(url, headers),
  Vault,
  SaadDownloader,
  loadVaultIndex,
  requireSignedIn,
  askAction,
  showToast,
  openModal,
  closeAllModals,
  persistBookProgress,
  saveScopedLocalState,
  incrementTodayReadingMinutes,
  isKidsMode: () => isKidsProfileActive(),
  awardKidsStars: (n) => V4.awardKidsStars(n),
  renderAllViews: () => Views.renderAllViews(),
  renderLibraryView: () => Views.renderLibraryView(),
  openBookPage: (id, push) => Views.openBookPage(id, push),
  paintStarPicker: (c, v) => Community.paintStarPicker(c, v),
  submitBookRating: (b, s, t) => Community.submitBookRating(b, s, t),
  db,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  increment
});

const Views = createCatalogViews({
  state,
  $,
  $$,
  escapeHtml,
  normalizeArabic,
  fuzzyWordScore,
  formatDateAr,
  getPartnerById,
  getGeneralCloudBooks,
  getGeneralProviders,
  getCurriculumPartners,
  findBookById,
  getAuthorRecordByName,
  getEffectivePreviewPercent,
  canReadBook,
  getProMembershipInfo,
  isRunningInNativeApp,
  isEffectiveOffline,
  SaadDownloader,
  V4,
  PodcastCtrl,
  SaadPlayerHub,
  Community,
  Reader,
  navigateToView: (v, r) => navigateToView(v, r),
  openModal,
  askAction,
  showToast,
  persistLibraryAndShelves,
  toggleFollowPartner,
  toggleFollowAuthor,
  adoptCurriculum,
  applyOfflineModeUI,
  syncPrefsUI,
  saveRecentSearches: () => saveJsonLS(LS_KEYS.recentSearches, state.recentSearches)
});

/* ==========================================================================
   6. فهرسة الخزنة، التحديث الذاتي للـ APK، وإشعارات FCM
   ========================================================================== */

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
    showToast("تطبيق ص محدّث", `أنت تستخدم أحدث إصدار رسمي (${state.appVersion.name}).`, "success", 2800);
  }
}

function openAppUpdateModal() {
  const info = state.updateInfo;
  if (!info || !$("modal-app-update")) return;
  $("upd-ver-title").textContent = `يتوفر تحديث جديد (${info.versionName})`;
  $("upd-release-notes").textContent = info.notes;
  $("btn-upd-later")?.classList.toggle("hidden", info.force);
  $("btn-upd-close-x")?.classList.toggle("hidden", info.force);
  syncUpdateModalProgress(SaadDownloader.getTask("app_update_apk"));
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
    stEl.textContent = "اكتمل التحميل — جاهز للتثبيت الآن";
    startBtn.innerHTML = `<span class="ms-icon">install_mobile</span><span>تثبيت التحديث الآن</span>`;
  }
}

async function handleAppUpdateAction() {
  const info = state.updateInfo;
  if (!info?.apkUrl) return;
  if (!isRunningInNativeApp()) return openExternalUrl(info.apkUrl);

  const taskId = "app_update_apk";
  const task = SaadDownloader.getTask(taskId);
  const relPath = `updates/saad-v${info.versionCode}.apk`;

  if (task?.status === "downloading") return SaadDownloader.pause(taskId);
  if (task?.status === "done") return triggerNativeApkInstall(relPath);

  await SaadDownloader.startOrResume({ id: taskId, url: info.apkUrl, kind: "apk", relativePath: relPath, meta: info });
}

async function triggerNativeApkInstall(relativePath) {
  const native = getNativePlugin("SaadNative");
  if (!native?.installApk) return;
  try { await native.installApk({ relativePath }); }
  catch (err) { showToast("إذن التثبيت مطلوب", err.message || "اسمح لتطبيق ص بتثبيت التحديثات من إعدادات الجهاز.", "warning", 4600); }
}

/* ==========================================================================
   7. الهوية الزجاجية، بوابة الويب المفتوحة، الشروط، البصمة، والوضع الذكي للأوفلاين
   ========================================================================== */

function checkAppOnlyGate() {
  const overlay = $("app-only-gate-overlay");
  if (!overlay) return false;

  // الموقع مفتوح للزوار والفهرسة طالما خيار واجهة الويب مفعّل في لوحة التحكم
  const locked = !isRunningInNativeApp() && !state.isAdmin && !V4.isWebStorefrontMode();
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

  V4.applyCachedLogoImmediately();
  V4.applySeoAndWebStrip();
  V4.applyKidsAndAvatarUI();

  const showPartnersPortal = s.partnersPortalEnabled !== false;
  $("btn-open-partners-portal")?.classList.toggle("hidden", !showPartnersPortal);
  $("partners-portal-sep")?.classList.toggle("hidden", !showPartnersPortal);

  $("topbar-pro-badge")?.classList.toggle("hidden", !getProMembershipInfo().isPro);

  const socialRow = $("saad-social-links");
  if (socialRow) {
    const socials = s.socialLinks || {};
    const labels = [["x", "X"], ["instagram", "Instagram"], ["facebook", "Facebook"], ["tiktok", "TikTok"], ["telegram", "Telegram"], ["youtube", "YouTube"]];
    const items = labels
      .filter(([k]) => String(socials[k] || (k === "telegram" ? s.telegramUrl : "") || "").trim())
      .map(([k, lbl]) => `<a href="${escapeHtml(socials[k] || s.telegramUrl)}" target="_blank" rel="noopener noreferrer" class="social-icon-link">${escapeHtml(lbl)}</a>`);
    socialRow.innerHTML = items.join("");
    socialRow.classList.toggle("hidden", !items.length);
  }

  checkAppOnlyGate();
}

function applyOfflineModeUI() {
  const off = isEffectiveOffline();
  document.body.classList.toggle("offline-mode", off);
  $("btn-topbar-offline-toggle")?.classList.toggle("hidden", !off);
  if ($("toggle-offline-mode")) $("toggle-offline-mode").checked = state.offlineMode;

  V4.applyDockAndModuleVisibility();

  if (off && ["discover", "provider", "author", "curricula"].includes(state.activeView)) {
    const fallbackView = V4.getModules().localFiles ? "library" : (isRunningInNativeApp() && V4.getModules().saadPlayer ? "saad-player" : "quotes");
    navigateToView(fallbackView, true);
  }
}

function openLegalModal(kind = "terms") {
  const appName = state.appSettings?.appName || "ص";
  if (kind === "partners") {
    const policyText = String(state.appSettings?.partnersPolicy || "").trim() || DEFAULT_PARTNERS_POLICY;
    const policyLink = buildSmartLink("partners-policy");
    $("legal-modal-title").textContent = `الاستضافة والشراكة مع منصة «${appName}»`;
    $("legal-modal-body").innerHTML = `
      <div class="glass-inset" style="padding:13px 15px;white-space:pre-wrap;margin-bottom:12px;">${escapeHtml(policyText)}</div>
      <div class="inline-actions" style="justify-content:space-between;">
        <button type="button" class="btn btn-soft btn-xs" id="btn-modal-copy-policy-url"><span class="ms-icon">link</span><span>نسخ رابط سياسة الشركاء</span></button>
        <button type="button" class="btn btn-primary btn-xs" id="btn-modal-apply-partner"><span class="ms-icon">handshake</span><span>تقديم طلب شراكة</span></button>
      </div>`;
    $("btn-modal-copy-policy-url")?.addEventListener("click", () => shareSmartLink({ title: `سياسة الشركاء — ${appName}`, text: "وثيقة الشراكة والاستضافة مع منصة ص", url: policyLink }));
    $("btn-modal-apply-partner")?.addEventListener("click", () => { closeAllModals(); Community.openSupportModal("partner_inquiry"); });
    return openModal("modal-legal");
  }

  if (kind === "privacy") {
    $("legal-modal-title").textContent = `سياسة الخصوصية في تطبيق «${appName}»`;
    $("legal-modal-body").innerHTML = `
      <h4>1. خصوصية ملفات جهازك</h4><p>لا يرفع تطبيق «ص» ملفات جهازك؛ تُحفظ الكتب المستوردة محلياً داخل خزنة جهازك المعزولة.</p>
      <h4>2. بيانات الحساب</h4><p>نحفظ بيانات حسابك عند الدخول بـ Google لمزامنة تقدم القراءة والتظليلات والملفات الشخصية وحد الأجهزة.</p>
      <h4>3. قفل البصمة ورمز PIN</h4><p>يعمل قفل البصمة ورمز PIN محلياً على جهازك لحماية مكتبتك ووضع الأطفال.</p>`;
    return openModal("modal-legal");
  }

  $("legal-modal-title").textContent = `شروط الاستخدام وحقوق القراء في «${appName}»`;
  $("legal-modal-body").innerHTML = `
    <h4>1. طبيعة منصة «ص»</h4><p>منصة قراءة رقمية محمية وعالم بودكاست عربي وعالمي ومشغل وسائط نظيف بدون إعلانات.</p>
    <h4>2. حماية حقوق النشر</h4><p>يُمنع نسخ أو تصوير أو إعادة توزيع الكتب المحمية؛ وتُفعّل حماية الشاشة داخل تطبيق الأندرويد.</p>
    <h4>3. سياسة فك الارتباط العادل</h4><p>في حال انتهاء استضافة أي شريك، يحتفظ المشتركون الحاليون بالوصول لكتبهم حتى نهاية مدة اشتراكهم.</p>`;
  openModal("modal-legal");
}

function checkTermsGate() {
  if (!isRunningInNativeApp()) {
    $("terms-gate-overlay")?.classList.add("hidden");
    return true;
  }
  const accepted = localStorage.getItem(LS_KEYS.termsAccepted) === "1" || state.userDoc?.termsAccepted === true;
  $("terms-gate-overlay")?.classList.toggle("hidden", accepted);
  return accepted;
}

async function registerDeviceBiometric() {
  const nativeBio = getNativePlugins().SaadBiometric;
  if (isRunningInNativeApp() && nativeBio) {
    const avail = await nativeBio.isAvailable();
    if (!avail?.available) throw new Error("فعّل البصمة أو قفل الشاشة في إعدادات هاتفك أولاً.");
    const res = await nativeBio.authenticate({ title: "تفعيل قفل تطبيق ص", subtitle: "تحقق ببصمتك أو قفل الشاشة لحماية مكتبتك" });
    if (!res?.verified) throw new Error("لم يتم التحقق من هوية الجهاز.");
    localStorage.setItem(LS_KEYS.biometricCred, "native_android");
    return true;
  }
  if (!window.PublicKeyCredential || !navigator.credentials) throw new Error("قفل البصمة متاح داخل تطبيق الأندرويد الرسمي.");
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "تطبيق ص", id: window.location.hostname },
      user: { id: new TextEncoder().encode(state.user?.uid || getDeviceId()), name: state.user?.email || "saad-reader", displayName: state.user?.displayName || "قارئ ص" },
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
    const res = await nativeBio.authenticate({ title: "فتح تطبيق ص", subtitle: "تحقق ببصمتك أو قفل الشاشة للمتابعة" });
    if (!res?.verified) throw new Error("أُلغي التحقق الأمني.");
    return true;
  }
  const rawArr = loadJsonLS(LS_KEYS.biometricCred, []);
  if (!Array.isArray(rawArr) || !rawArr.length || !window.PublicKeyCredential) return true;
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  await navigator.credentials.get({ publicKey: { challenge, allowCredentials: [{ type: "public-key", id: new Uint8Array(rawArr) }], userVerification: "required", timeout: 60000 } });
  return true;
}

function checkBiometricLockGate() {
  const hasCred = Boolean(localStorage.getItem(LS_KEYS.biometricCred));
  const shouldLock = Boolean(state.prefs.biometricLockEnabled && !state.sessionUnlocked && hasCred);
  $("lock-screen-overlay")?.classList.toggle("hidden", !shouldLock);
  if (shouldLock && isRunningInNativeApp() && getNativePlugins().SaadBiometric) {
    setTimeout(() => {
      verifyDeviceBiometric().then(() => {
        state.sessionUnlocked = true;
        $("lock-screen-overlay")?.classList.add("hidden");
        checkMultiProfileGate();
      }).catch(() => {});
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
        ${(p.pin || (p.id === "main" && V4.getMainPin())) ? `<span class="gate-pin-badge"><span class="ms-icon">lock</span></span>` : ""}
      </div>
      <strong class="safe-text">${escapeHtml(p.name)}</strong>
    </button>`).join("");
  $("profile-gate-overlay")?.classList.remove("hidden");
}

/* ==========================================================================
   8. المزامنة مع Firestore (الإعدادات، الكتالوج، الحساب، والمتابعات)
   ========================================================================== */

async function loadAppSettingsAndCatalog() {
  applyAppBranding();
  if (isEffectiveOffline()) return;

  try {
    const [appSnap, platV4Snap] = await Promise.all([
      getDoc(doc(db, "settings", "app")).catch(() => null),
      getDoc(doc(db, "settings", "platform_v4")).catch(() => null)
    ]);

    if (appSnap?.exists()) {
      state.appSettings = appSnap.data();
      saveJsonLS(LS_KEYS.appSettingsCache, state.appSettings);
    }
    if (platV4Snap?.exists()) {
      V4.ingestRemotePlatformV4(platV4Snap.data());
      saveJsonLS(LS_KEYS.appSettingsCache, state.appSettings);
    }
    checkAppUpdateAvailable(false);

    const [partnersSnap, booksSnap, authorsSnap, notifsSnap] = await Promise.all([
      getDocs(collection(db, "partners")).catch(() => null),
      getDocs(collection(db, "books")).catch(() => null),
      getDocs(collection(db, "authors")).catch(() => null),
      getDocs(query(collection(db, "notifications"), orderBy("createdAt", "desc"), limit(15))).catch(() => null)
    ]);

    if (partnersSnap) {
      state.partners = partnersSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.trashed !== true);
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
      state.adminNotifications = notifsSnap.docs.map((d) => ({ id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) }));
      saveJsonLS(LS_KEYS.notifsCache, state.adminNotifications);
    }

    warmImageCache([...state.partners.map((p) => p.logoUrl), ...state.cloudBooks.slice(0, 30).map((b) => b.coverUrl)]);
    computeFollowedNewReleases();
    applyAppBranding();
  } catch (err) {
    console.warn("Catalog sync warning:", err.message);
  }
}

function loadScopedLocalState() {
  const today = new Date().toISOString().slice(0, 10);
  V4.ensurePersistentProfiles();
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
    subprofiles: () => V4.persistProfiles(state.subProfiles)
  };
  map[part]?.();
}

function syncProfilesOnlyToCloud() {
  if (!state.user || isEffectiveOffline()) return;
  setDoc(doc(db, "users", state.user.uid), {
    subProfiles: state.subProfiles,
    profilesV4: state.subProfiles,
    activeProfileId: state.activeSubProfileId,
    mainPinHash: V4.getMainPin(),
    kidsStars: V4.getKidsStars(),
    updatedAt: serverTimestamp()
  }, { merge: true }).catch(() => {});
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

    const existingDoc = userSnap?.exists() ? userSnap.data() : {};

    // دمج ذكي للملفات الشخصية (لا يحذف أبداً ملف الأطفال أو أي ملف أُنشئ محلياً)
    const remoteProfs = Array.isArray(existingDoc.profilesV4) && existingDoc.profilesV4.length
      ? existingDoc.profilesV4
      : (Array.isArray(existingDoc.subProfiles) ? existingDoc.subProfiles : []);
    const profMap = new Map();
    remoteProfs.forEach((p) => { if (p?.id) profMap.set(p.id, p); });
    state.subProfiles.forEach((p) => { if (p?.id) profMap.set(p.id, p); });
    state.subProfiles = Array.from(profMap.values());
    if (existingDoc.mainPinHash && !V4.getMainPin()) V4.setMainPin(existingDoc.mainPinHash);
    V4.persistProfiles(state.subProfiles);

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
      subProfiles: state.subProfiles,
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
    state.devices = state.userDoc.devices;
    state.streak = state.userDoc.streak || { count: 0, lastDay: "" };

    ["prefs", "library", "shelves", "followed", "followedAuthors", "curriculum", "flashcards", "planner", "streak"].forEach(saveScopedLocalState);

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
            if (!newestRemote || remoteMs > newestRemote.updatedAt) newestRemote = { bookId: d.id, ...remote, updatedAt: remoteMs };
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
      subProfiles: state.subProfiles,
      profilesV4: state.subProfiles,
      devices: state.devices,
      lastSeenAt: serverTimestamp()
    }, { merge: true }).catch(() => {});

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

async function verifyExternalPartnerBridges(email) {
  if (isEffectiveOffline() || !email) return;
  const partnersWithVerify = state.partners.filter((p) => p.verifyUrl && p.status !== "suspended");
  await Promise.all(partnersWithVerify.map(async (p) => {
    try {
      const res = await fetch(`${p.verifyUrl.replace(/\/+$/, "")}?email=${encodeURIComponent(email)}`);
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
    .filter((b) => (b.createdAtMs || 0) >= cutoff && (state.followedPartners.includes(b.partnerId) || authKeys.has(normalizeArabic(b.authorName))))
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
  if (state.user && !isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { prefs: state.prefs }, { merge: true }).catch(() => {});
}

async function persistLibraryAndShelves() {
  saveScopedLocalState("library");
  saveScopedLocalState("shelves");
  if (state.user && !isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { myLibrary: state.myLibrary, customShelves: state.customShelves }, { merge: true }).catch(() => {});
}

async function persistStudentTools() {
  saveScopedLocalState("flashcards");
  saveScopedLocalState("planner");
  if (state.user && !isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { flashcards: state.flashcards, studyPlanner: state.studyPlanner }, { merge: true }).catch(() => {});
}

function touchReadingStreak() {
  const today = new Date().toISOString().slice(0, 10);
  if (state.streak.lastDay === today) return;
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  state.streak = { count: state.streak.lastDay === yesterday ? (state.streak.count || 0) + 1 : 1, lastDay: today };
  saveScopedLocalState("streak");
  if (state.user && !isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { streak: state.streak }, { merge: true }).catch(() => {});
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
    setDoc(doc(db, "users", state.user.uid, "readingProgress", book.id), { ...payload, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
  }
}

/* ==========================================================================
   9. استيراد الملفات المحلية، الرفوف المخصصة، المتابعات، والمناهج
   ========================================================================== */

async function extractLocalBookMeta(file, buffer) {
  const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
  const cleanTitle = file.name.replace(/\.(epub|pdf)$/i, "").replace(/[_-]+/g, " ").trim() || "كتاب بدون عنوان";
  const meta = { title: cleanTitle, authorName: "ملف من جهازك", coverUrl: "", format: isPdf ? "pdf" : "epub" };

  if (!isPdf) {
    try {
      await Reader.ensureEpubEngine();
      const book = window.ePub(buffer.slice(0));
      await book.ready;
      const md = await book.loaded.metadata;
      if (md?.title) meta.title = md.title.trim();
      if (md?.creator) meta.authorName = md.creator.trim();
      const coverHref = await book.coverUrl().catch(() => null);
      if (coverHref) meta.coverUrl = await compressImageFile(await (await fetch(coverHref)).blob(), 300, 440, false, 0.72);
      book.destroy();
    } catch { /* fallback */ }
  } else {
    try {
      const pdfjs = await Reader.ensurePdfEngine();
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
    Views.renderAllViews();
    showToast("أُضيف إلى مكتبتك", `تم حفظ ${added} ملف محلياً بخصوصية كاملة.`, "success");
    if (added === 1 && lastBookId) Views.openBookPage(lastBookId);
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
  Views.renderAllViews();
  if (state.activeView === "book" && state.activeBookId === id) Views.openBookPage(id, false);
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
          ? `<button type="button" class="btn ${currentBookShelf === sh.id ? "btn-primary" : "btn-soft"} btn-xs" data-assign-shelf-id="${escapeHtml(sh.id)}">${currentBookShelf === sh.id ? "مختار" : "اختيار"}</button>`
          : `<button type="button" class="btn btn-danger btn-xs" data-del-shelf-id="${escapeHtml(sh.id)}">حذف</button>`
        }
      </div>
    </div>`).join("");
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
      updateDoc(doc(db, "users", state.user.uid), { followedPartners: exists ? arrayRemove(partnerId) : arrayUnion(partnerId) }).catch(() => {});
      updateDoc(doc(db, "partners", partnerId), { followersCount: increment(exists ? -1 : 1) }).catch(() => {});
      const fRef = doc(db, "partners", partnerId, "followers", state.user.uid);
      if (exists) deleteDoc(fRef).catch(() => {});
      else setDoc(fRef, { uid: state.user.uid, createdAt: serverTimestamp() }).catch(() => {});
    }

    computeFollowedNewReleases();
    syncPushTopics();
    if (state.activeView === "provider" && state.activeProviderId === partnerId) Views.openProviderPage(partnerId);
    showToast(exists ? "تم إلغاء المتابعة" : "تمت المتابعة", exists ? "" : "سيصلك إشعار فوري عند صدور أي كتاب جديد.", "success", 2600);
  };

  if (exists) askAction("إلغاء متابعة المكتبة", `هل تريد إلغاء متابعة «${partner?.name || "هذه المكتبة"}»؟`, "إلغاء المتابعة", apply, "notifications_off");
  else apply();
}

async function toggleFollowAuthor(authorName) {
  if (!requireSignedIn("متابعة المؤلفين وتلقي إشعارات إصداراتهم")) return;
  const norm = normalizeArabic(authorName);
  const exists = state.followedAuthors.some((a) => normalizeArabic(a) === norm);

  const apply = () => {
    if (exists) state.followedAuthors = state.followedAuthors.filter((a) => normalizeArabic(a) !== norm);
    else state.followedAuthors.push(authorName);
    saveScopedLocalState("followedAuthors");
    if (!isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { followedAuthors: state.followedAuthors }, { merge: true }).catch(() => {});
    computeFollowedNewReleases();
    syncPushTopics();
    if (state.activeView === "author") Views.openAuthorPage(authorName);
    showToast(exists ? "أُلغيت المتابعة" : "تمت متابعة المؤلف", exists ? "" : "سيصلك إشعار فوري عند أي إصدار جديد للمؤلف.", "success", 2400);
  };

  if (exists) askAction("إلغاء متابعة المؤلف", `هل تريد إلغاء متابعة «${authorName}»؟`, "إلغاء المتابعة", apply, "notifications_off");
  else apply();
}

async function adoptCurriculum(currId) {
  if (!requireSignedIn("اعتماد منهجك الدراسي وأدوات المذاكرة")) return;
  const target = getPartnerById(currId);
  const execute = () => {
    state.myCurriculumId = currId;
    state.previewCurriculumId = null;
    state.activeCurriculumTerm = "all";
    saveScopedLocalState("curriculum");
    if (state.user && !isEffectiveOffline()) setDoc(doc(db, "users", state.user.uid), { myCurriculumId: currId }, { merge: true }).catch(() => {});
    syncPushTopics();
    Views.renderCurriculaView();
    showToast("تم اعتماد منهجك الدراسي", "أصبحت فصوله وكتبه وأدوات المذاكرة جاهزة لك.", "success");
  };

  if (state.myCurriculumId && state.myCurriculumId !== currId) {
    askAction("تغيير المنهج الدراسي", `هل تريد استبدال منهجك الحالي بمنهج «${target?.name || "المنهج الجديد"}»؟`, "استبدال", execute, "school");
  } else execute();
}

/* ==========================================================================
   10. التنقل، النوافذ، الدخول بـ Google، وزر الرجوع في أندرويد
   ========================================================================== */

function navigateToView(viewName, resetStack = false) {
  if (isEffectiveOffline() && ["discover", "provider", "author", "curricula"].includes(viewName)) {
    viewName = V4.getModules().localFiles ? "library" : (isRunningInNativeApp() && V4.getModules().saadPlayer ? "saad-player" : "quotes");
  }
  state.activeView = viewName;
  if (resetStack) {
    state.navStack = [viewName];
  } else if (state.navStack[state.navStack.length - 1] !== viewName) {
    state.navStack.push(viewName);
    if (state.navStack.length > 12) state.navStack.shift();
  }

  $$(".view-section").forEach((s) => s.classList.toggle("active", s.id === `view-${viewName}`));
  const dockView = ["provider", "author", "book", "profile"].includes(viewName) ? (state.navStack[0] || "discover") : viewName;
  $$(".dock-btn[data-dock-view]").forEach((b) => b.classList.toggle("active", b.dataset.dockView === dockView));

  if (viewName === "podcasts") {
    $("podcast-detail-panel")?.classList.add("hidden");
    $("podcasts-home-panel")?.classList.remove("hidden");
    if (!isEffectiveOffline()) PodcastCtrl.loadCatalog(state.podcasts.activeTab === "global" ? "global" : "arabic");
    else PodcastCtrl.renderView();
  } else if (viewName === "saad-player") {
    SaadPlayerHub.render();
  } else if (viewName === "profile") {
    Views.renderProfileView();
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function navigateBack() {
  if (state.navStack.length > 1) {
    state.navStack.pop();
    navigateToView(state.navStack[state.navStack.length - 1] || "discover", false);
  } else {
    navigateToView(isEffectiveOffline() ? "library" : "discover", true);
  }
}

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
  if (!force && state.updateInfo?.force && !$("modal-app-update")?.classList.contains("hidden")) return;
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
        ${(p.pin || (p.id === "main" && V4.getMainPin())) ? `<span class="pill-tag pill-neutral" style="margin-right:4px;">محمي بـ PIN</span>` : ""}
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
    Views.renderAllViews();
    showToast("مبارك، فُعّلت عضوية ص Pro", `أصبح اشتراكك نشطاً لمدة ${days} يوماً.`, "success", 4200);
  } catch (err) {
    showToast("تعذّر التفعيل", err.message, "error");
  }
}

async function triggerGoogleLogin() {
  if (isEffectiveOffline()) return showToast("لا يوجد اتصال بالإنترنت", "اتصل بالإنترنت لتسجيل الدخول ومزامنة مكتبتك.", "warning");

  const nativeGoogle = getNativePlugins().SaadGoogleAuth;
  if (isRunningInNativeApp() && nativeGoogle?.signIn) {
    try {
      const res = await nativeGoogle.signIn({ webClientId: String(state.appSettings?.googleWebClientId || "").trim() });
      if (res?.idToken) {
        await signInWithCredential(auth, GoogleAuthProvider.credential(res.idToken));
        showToast("أهلاً بك في ص", "تم تسجيل الدخول بحساب Google في جهازك.", "success", 2400);
        return;
      }
    } catch (err) {
      const msg = String(err?.message || "");
      if (/CANCELLED|cancel/i.test(msg)) return;
      if (/10/.test(msg)) return showToast("يتطلب ضبط Web Client ID في Firebase", "تأكد من إضافة بصمة SHA-1 و Web Client ID الصحيح.", "warning", 5000);
      if (!/NOT_CONFIGURED/i.test(msg)) return showToast("تعذّر تسجيل الدخول السريع", msg || "حاول مجدداً.", "warning", 3500);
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
  if (!$("saad-pin-pad-overlay")?.classList.contains("hidden")) { $("saad-pin-pad-overlay")?.classList.add("hidden"); return; }
  if (!$("podcast-episode-sheet")?.classList.contains("hidden")) { PodcastCtrl.closeEpisodeSheet(); return; }
  if (!$("modal-backdrop")?.classList.contains("hidden")) { closeAllModals(); return; }
  if (state.reader.open) {
    if (!$("reader-selection-bar")?.classList.contains("hidden")) { Reader.hideSelectionBar(); return; }
    Reader.closeBookReader();
    return;
  }
  if (state.activeView === "podcasts" && !$("podcast-detail-panel")?.classList.contains("hidden")) {
    $("podcast-detail-panel")?.classList.add("hidden");
    $("podcasts-home-panel")?.classList.remove("hidden");
    return;
  }
  if (state.navStack.length > 1) { navigateBack(); return; }
  const home = isEffectiveOffline() ? "library" : "discover";
  if (state.activeView !== home) { navigateToView(home, true); return; }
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
    AppPlugin.addListener("appUrlOpen", (ev) => { if (ev?.url) handleIncomingDeepLink(ev.url); });
  }
  const PushPlugin = getNativePlugin("SaadPush");
  if (PushPlugin?.addListener) {
    PushPlugin.addListener("pushAction", (ev) => { if (ev?.openType) navigateByActionTarget(ev.openType, ev.openId || ""); });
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
  if (t === "book" && id) return Views.openBookPage(id);
  if (t === "partner" && id) return Views.openProviderPage(id);
  if (t === "author" && id) return Views.openAuthorPage(id);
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
    if (!type && u.searchParams.get("book")) { type = "book"; id = u.searchParams.get("book"); }
    if (!type && u.pathname.startsWith("/go/")) {
      const parts = u.pathname.split("/").filter(Boolean);
      type = (parts[1] || "").toLowerCase();
      id = decodeURIComponent(parts.slice(2).join("/"));
    }
    navigateByActionTarget(type, id);
  } catch { /* ignore */ }
}

/* ==========================================================================
   11. ربط الأحداث الشامل
   ========================================================================== */

function bindEvents() {
  PodcastCtrl.bindUI();
  V4.bindV4UI();

  SaadDownloader.subscribe((task) => {
    if (!task) return;
    if (task.id === "app_update_apk") {
      syncUpdateModalProgress(task);
      if (task.status === "done") {
        showToast("اكتمل تحميل التحديث 100%", "جاري فتح نافذة التثبيت...", "success", 3200);
        triggerNativeApkInstall(task.relativePath);
      }
      return;
    }
    if (task.id?.startsWith("book_")) {
      const bid = task.id.slice(5);
      if (task.status === "done") {
        loadVaultIndex().then(() => {
          Views.renderLibraryView();
          if (state.activeView === "book" && state.activeBookId === bid) Views.openBookPage(bid, false);
          showToast("اكتمل حفظ الكتاب أوفلاين 100%", task.meta?.title || "", "success", 2800);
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

  $("btn-book-share-local")?.addEventListener("click", async () => {
    const b = findBookById(state.activeBookId);
    if (!b?.isLocal) return;
    try { await Vault.shareLocalBook(b); }
    catch (err) { if (err?.name !== "AbortError") showToast("تعذّرت مشاركة الملف", err.message, "error"); }
  });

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

  $("btn-brand-home")?.addEventListener("click", () => navigateToView(isEffectiveOffline() ? "library" : "discover", true));
  $("topbar-pro-badge")?.addEventListener("click", () => navigateToView("profile"));
  $("btn-open-smart-search")?.addEventListener("click", Views.openSmartSearchModal);
  $("btn-topbar-notifs")?.addEventListener("click", openNotificationsModal);
  $("btn-topbar-audio-active")?.addEventListener("click", () => openModal("modal-audio-studio"));
  $("btn-topbar-offline-toggle")?.addEventListener("click", () => {
    if (!navigator.onLine) return showToast("لا يوجد اتصال بالإنترنت", "", "warning");
    state.offlineMode = false;
    localStorage.setItem(LS_KEYS.offlineMode, "0");
    applyOfflineModeUI();
    navigateToView("discover", true);
    loadAppSettingsAndCatalog().then(() => Views.renderAllViews());
    showToast("تمت العودة للوضع المتصل", "", "success", 2000);
  });

  $$(".dock-btn[data-dock-view]").forEach((btn) => btn.addEventListener("click", () => navigateToView(btn.dataset.dockView, true)));

  $("btn-lib-import")?.addEventListener("click", () => $("input-import-book")?.click());
  $("input-import-book")?.addEventListener("change", (e) => { handleImportLocalFiles(e.target.files); e.target.value = ""; });
  $("btn-manage-custom-shelves")?.addEventListener("click", () => openCustomShelvesModal(null));
  $("btn-rail-count-hint")?.addEventListener("click", () => navigateToView("profile"));
  $("btn-handoff-dismiss")?.addEventListener("click", () => { state.handoffCandidate = null; $("handoff-banner")?.classList.add("hidden"); });

  $$("[data-lib-filter]").forEach((btn) => btn.addEventListener("click", () => { state.libFilter = btn.dataset.libFilter; Views.renderLibraryView(); }));
  $$(".display-btn[data-display-mode]").forEach((btn) => btn.addEventListener("click", () => { state.prefs.displayMode = btn.dataset.displayMode; persistPrefs(); Views.renderLibraryView(); }));
  $$("[data-disc-filter]").forEach((btn) => btn.addEventListener("click", () => { state.discFilter = btn.dataset.discFilter; Views.renderDiscoverView(); }));

  $("btn-podcast-search-go")?.addEventListener("click", () => PodcastCtrl.search($("podcast-search-input")?.value));
  $("podcast-search-input")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); PodcastCtrl.search(e.target.value); } });
  $$("[data-pod-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.podcasts.activeTab = btn.dataset.podTab;
      if (state.podcasts.activeTab === "arabic" || state.podcasts.activeTab === "global") PodcastCtrl.loadCatalog(state.podcasts.activeTab);
      else PodcastCtrl.renderView();
    });
  });
  $("btn-podcast-back")?.addEventListener("click", () => { $("podcast-detail-panel")?.classList.add("hidden"); $("podcasts-home-panel")?.classList.remove("hidden"); });
  $("btn-pod-follow")?.addEventListener("click", () => PodcastCtrl.toggleFollow(state.podcasts.activeShow));
  $("btn-share-podcast")?.addEventListener("click", () => {
    const show = state.podcasts.activeShow;
    if (!show) return;
    shareSmartLink({ title: show.title, text: `استمع لبودكاست «${show.title}» على تطبيق ص`, url: buildSmartLink("podcast", show.id || show.title) });
  });

  $("btn-share-app")?.addEventListener("click", () => {
    const appName = state.appSettings?.appName || "ص";
    shareSmartLink({ title: `منصة ${appName}`, text: `تصفّح وثبّت تطبيق «${appName}» للقراءة والبودكاست`, url: buildSmartLink("app") });
  });
  $("btn-share-book")?.addEventListener("click", () => {
    const b = findBookById(state.activeBookId);
    if (!b || b.isLocal) return;
    shareSmartLink({ title: b.title, text: `اقرأ «${b.title}» على منصة ص`, url: buildSmartLink("book", b.id) });
  });
  $("btn-share-provider")?.addEventListener("click", () => {
    const p = getPartnerById(state.activeProviderId);
    if (!p) return;
    shareSmartLink({ title: p.name, text: `تصفّح مكتبة «${p.name}» على منصة ص`, url: buildSmartLink("partner", p.id) });
  });
  $("btn-share-author")?.addEventListener("click", () => {
    if (!state.activeAuthorName) return;
    shareSmartLink({ title: state.activeAuthorName, text: `أعمال المؤلف ${state.activeAuthorName} على منصة ص`, url: buildSmartLink("author", state.activeAuthorName) });
  });

  $("bp-author-btn")?.addEventListener("click", () => {
    const b = findBookById(state.activeBookId);
    if (b && !b.isLocal && b.authorName) Views.openAuthorPage(b.authorName);
  });
  $("btn-author-request-update")?.addEventListener("click", () => Community.openSupportModal("author_update", state.activeAuthorName));

  $("curricula-search-input")?.addEventListener("input", Views.renderCurriculaView);
  $("btn-change-curriculum")?.addEventListener("click", () => $("browse-curricula-section")?.scrollIntoView({ behavior: "smooth" }));
  $("btn-close-curr-preview")?.addEventListener("click", () => { state.previewCurriculumId = null; Views.renderCurriculaView(); });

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
    Views.renderCurriculumFlashcards();
    showToast("أُضيفت البطاقة", "", "success", 2000);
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
      Views.renderAllViews();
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
    Views.renderLibraryView();
  });

  $$("#bp-star-picker .star-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const book = findBookById(state.activeBookId);
      if (!book) return;
      const val = Number(btn.dataset.star) || 5;
      Community.setActiveBookRating(val);
      Community.paintStarPicker($("bp-star-picker"), val);
      $("form-book-review")?.classList.remove("hidden");
      await Community.submitBookRating(book, val, "");
    });
  });

  $("form-book-review")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const book = findBookById(state.activeBookId);
    const val = Community.getActiveBookRating();
    if (!book || !val) return;
    await Community.submitBookRating(book, val, $("bp-review-input").value);
  });

  $("comments-sort-select")?.addEventListener("change", () => {
    const b = findBookById(state.activeBookId);
    if (b) Community.loadBookCommunityData(b);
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
    Community.loadBookCommunityData(book);
  });

  ["clarity", "exercises", "level"].forEach((k) => {
    $(`edu-${k}`)?.addEventListener("input", (e) => { $(`val-edu-${k}`).textContent = e.target.value; });
  });
  $("form-edu-eval")?.addEventListener("submit", Community.submitEduEvaluation);
  $("btn-edu-goto-profile")?.addEventListener("click", () => {
    navigateToView("profile");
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
      Community.renderQuoteCardCanvas();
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
  $("btn-qc-share")?.addEventListener("click", () => {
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
  $("btn-open-support-center")?.addEventListener("click", () => Community.openSupportModal("support"));

  $("sup-type")?.addEventListener("change", (e) => $("sup-author-fields")?.classList.toggle("hidden", e.target.value !== "author_update"));
  $("btn-sup-pick-photo")?.addEventListener("click", () => $("input-support-photo-file")?.click());
  $("input-support-photo-file")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      $("sup-photo-data").value = await compressImageFile(f, 220, 220, true, 0.78);
      $("sup-photo-status").textContent = "تم إرفاق الصورة";
    } catch (err) { showToast("تعذّر معالجة الصورة", err.message, "error"); }
    e.target.value = "";
  });
  $("form-support-ticket")?.addEventListener("submit", Community.handleSubmitSupportTicket);

  $("btn-change-avatar")?.addEventListener("click", () => $("input-avatar-file")?.click());
  $("input-avatar-file")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file || !state.user) return;
    try {
      const compressed = await compressImageFile(file, 128, 128, true, 0.72);
      state.userDoc = { ...(state.userDoc || {}), photoDataUrl: compressed };
      await setDoc(doc(db, "users", state.user.uid), { photoDataUrl: compressed }, { merge: true });
      Views.renderProfileView();
      V4.applyKidsAndAvatarUI();
      showToast("تم تحديث صورتك", "", "success", 2000);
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
    Views.renderProfileView();
    showToast("تم حفظ بياناتك", "", "success", 2000);
  });

  $("form-redeem-code")?.addEventListener("submit", handleRedeemCode);

  $("toggle-offline-mode")?.addEventListener("change", (e) => {
    state.offlineMode = e.target.checked;
    localStorage.setItem(LS_KEYS.offlineMode, state.offlineMode ? "1" : "0");
    applyOfflineModeUI();
    Views.renderAllViews();
    if (!state.offlineMode && navigator.onLine) {
      navigateToView("discover", true);
      loadAppSettingsAndCatalog().then(() => Views.renderAllViews());
    }
  });

  $("toggle-biometric-lock")?.addEventListener("change", async (e) => {
    if (e.target.checked) {
      try {
        await registerDeviceBiometric();
        state.prefs.biometricLockEnabled = true;
        state.sessionUnlocked = true;
        await persistPrefs();
        showToast("تم تفعيل قفل أمان الجهاز", "", "success");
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
    Views.renderProfileView();
    if (e.target.checked) openManageProfilesModal();
  });
  $("btn-switch-profile-now")?.addEventListener("click", () => checkMultiProfileGate(true));
  $("btn-open-profiles-modal")?.addEventListener("click", openManageProfilesModal);

  $("form-add-subprofile")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const maxCount = V4.getMaxAllowedProfiles();
    if (state.subProfiles.length >= maxCount) {
      return showToast(`الحد الأقصى حالياً ${maxCount} ملفات`, "باقة ص Pro تتيح حتى 5 ملفات مع مزامنة سحابية.", "warning");
    }
    const name = $("subprof-name").value.trim();
    const kids = $("subprof-kids").checked;
    if (!name) return;

    const finalizeCreate = () => {
      state.subProfiles.push({ id: `prof_${Date.now().toString(36)}`, name, kids, pin: "" });
      $("subprof-name").value = "";
      $("subprof-kids").checked = true;
      V4.persistProfiles(state.subProfiles);
      V4.renderProfilesStrip();
      openManageProfilesModal();
      showToast("تم حفظ الملف الشخصي بنجاح", "", "success", 2200);
    };

    // إذا كان ملف أطفال ولم يُعيّن رمز ولي الأمر بعد، تفتح لوحة الأرقام المدمجة فوراً
    if (kids && !V4.getMainPin()) {
      closeAllModals();
      V4.openPinPad({
        title: "تعيين رمز ولي الأمر",
        subtitle: "اختر 4 أرقام لقفل الخروج من وضع الأطفال",
        mode: "setup",
        onSuccess: (pin) => {
          V4.setMainPin(pin);
          finalizeCreate();
        }
      });
    } else {
      finalizeCreate();
    }
  });

  $("btn-open-devices-modal")?.addEventListener("click", () => openDevicesModal());
  $("toggle-app-dark")?.addEventListener("change", (e) => { state.prefs.appDark = e.target.checked; persistPrefs(); applyAppBranding(); });
  $("toggle-auto-night-paper")?.addEventListener("change", (e) => { state.prefs.autoNightPaper = e.target.checked; persistPrefs(); });
  $("select-daily-goal")?.addEventListener("change", (e) => { state.prefs.dailyGoalMins = Number(e.target.value) || 20; persistPrefs(); Views.renderProfileView(); });
  $("select-continue-count")?.addEventListener("change", (e) => { state.prefs.continueCount = Number(e.target.value) || 5; persistPrefs(); Views.renderContinueRail(); });
  $("select-hud-timeout")?.addEventListener("change", (e) => { state.prefs.hudTimeoutSec = Number(e.target.value); persistPrefs(); });

  $("btn-clear-offline-cache")?.addEventListener("click", () => {
    askAction("تنظيف المنزّلات الأوفلاين", "سيتم حذف النسخ المخزنة بدون إنترنت من الكتب وحلقات البودكاست دون المساس بملفات جهازك.", "تنظيف الآن", async () => {
      await Promise.all([Vault.clearOffline(), Vault.clearPodcast()]);
      await loadVaultIndex();
      Views.renderAllViews();
      showToast("تم التنظيف", "", "success");
    }, "cleaning_services");
  });

  $("smart-search-input")?.addEventListener("input", (e) => Views.runSmartSearch(e.target.value));
  $("smart-search-input")?.addEventListener("keydown", (e) => { if (e.key === "Enter") Views.recordSearchQuery(e.target.value); });
  $("btn-clear-smart-search")?.addEventListener("click", () => { $("smart-search-input").value = ""; Views.runSmartSearch(""); $("smart-search-input").focus(); });

  // أحداث القارئ
  $("btn-reader-close")?.addEventListener("click", Reader.closeBookReader);
  $("btn-preview-lock-close")?.addEventListener("click", Reader.closeBookReader);
  $("btn-page-next")?.addEventListener("click", Reader.readerNextPage);
  $("btn-page-prev")?.addEventListener("click", Reader.readerPrevPage);
  $("btn-reader-bookmark-top")?.addEventListener("click", Reader.toggleCurrentBookmark);
  $("btn-tool-hide-hud")?.addEventListener("click", () => Reader.setReaderHudVisible(false, false));
  $("btn-tool-focus")?.addEventListener("click", () => {
    state.reader.focusMode = !state.reader.focusMode;
    $("reader-focus-overlay")?.classList.toggle("hidden", !state.reader.focusMode);
    $("btn-tool-focus")?.classList.toggle("active", state.reader.focusMode);
  });

  $("btn-tool-quote-page")?.addEventListener("click", () => {
    Reader.clearHudTimer();
    state.reader.manualQuoteMode = true;
    $("note-modal-title").textContent = "اقتباس / ملاحظة للصفحة الحالية";
    $("note-quote-preview").textContent = `${state.reader.book?.title || ""} · ${state.reader.currentChapterTitle || ""}`;
    $("note-manual-quote-wrap")?.classList.remove("hidden");
    $("note-manual-quote-input").value = "";
    $("note-text-input").value = "";
    openModal("modal-note");
  });
  $("btn-reader-offline-save")?.addEventListener("click", () => Reader.toggleBookOfflineDownload(state.reader.book));

  const pdfViewer = $("pdf-viewer");
  pdfViewer?.addEventListener("scroll", () => {
    if (state.prefs.readerMode !== "scroll" || state.reader.pdfScrollRaf) return;
    state.reader.pdfScrollRaf = requestAnimationFrame(() => { state.reader.pdfScrollRaf = null; Reader.detectCenterPdfPage(); });
  }, { passive: true });

  document.addEventListener("selectionchange", () => {
    if (!state.reader.open || state.reader.format !== "pdf") return;
    if (state.reader.selectionDebounce) clearTimeout(state.reader.selectionDebounce);
    state.reader.selectionDebounce = setTimeout(() => {
      const txt = (window.getSelection?.()?.toString() || "").replace(/\s+/g, " ").trim();
      if (txt.length >= 2) {
        state.reader.pendingSelection = { text: txt, cfiRange: "", contents: null };
        $("reader-selection-bar")?.classList.remove("hidden");
      } else if (!state.reader.pendingSelection?.cfiRange) {
        $("reader-selection-bar")?.classList.add("hidden");
      }
    }, 180);
  });

  let pdfTsX = 0, pdfTsY = 0;
  pdfViewer?.addEventListener("touchstart", (e) => { if (e.touches.length === 1) { pdfTsX = e.touches[0].clientX; pdfTsY = e.touches[0].clientY; } }, { passive: true });
  pdfViewer?.addEventListener("touchend", (e) => {
    if (e.changedTouches.length !== 1 || state.prefs.readerMode === "scroll") return;
    const dx = e.changedTouches[0].clientX - pdfTsX;
    const dy = e.changedTouches[0].clientY - pdfTsY;
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.25) { if (dx > 0) Reader.readerNextPage(); else Reader.readerPrevPage(); }
  }, { passive: true });
  pdfViewer?.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    if ((window.getSelection?.()?.toString()?.trim() || "").length >= 2) return;
    Reader.handleReaderTapZone(e.clientX, window.innerWidth);
  });

  $("btn-pdf-zoom-in")?.addEventListener("click", () => { state.reader.pdfScale = Math.min(2.2, +(state.reader.pdfScale + 0.15).toFixed(2)); Reader.setReaderHudVisible(true, true); Reader.buildPdfLayout(); });
  $("btn-pdf-zoom-out")?.addEventListener("click", () => { state.reader.pdfScale = Math.max(0.65, +(state.reader.pdfScale - 0.15).toFixed(2)); Reader.setReaderHudVisible(true, true); Reader.buildPdfLayout(); });

  $("reader-scrubber")?.addEventListener("change", (e) => {
    const pct = Number(e.target.value) || 0;
    const r = state.reader;
    Reader.setReaderHudVisible(true, true);
    if (r.format === "pdf") {
      r.pdfPage = Math.max(1, Math.min(r.pdfTotal, Math.round((pct / 100) * r.pdfTotal) || 1));
      if (state.prefs.readerMode === "scroll") {
        $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`)?.scrollIntoView({ behavior: "instant" });
        Reader.syncPdfProgressState();
      } else Reader.renderPdfPaginatedView();
    } else if (r.epubBook && r.locationsReady) {
      const cfi = r.epubBook.locations.cfiFromPercentage(pct / 100);
      if (cfi) r.rendition?.display(cfi);
    }
  });

  $("btn-tool-toc")?.addEventListener("click", () => { Reader.clearHudTimer(); Reader.openTocModal(); });
  $("btn-tool-theme")?.addEventListener("click", () => { Reader.clearHudTimer(); openModal("modal-reader-theme"); });
  $("btn-tool-search")?.addEventListener("click", () => { Reader.clearHudTimer(); openModal("modal-reader-search"); $("reader-search-input")?.focus(); });
  $("btn-tool-audio")?.addEventListener("click", () => { Reader.clearHudTimer(); openModal("modal-audio-studio"); });
  $("btn-reader-audio-top")?.addEventListener("click", () => { Reader.clearHudTimer(); openModal("modal-audio-studio"); });

  $$("[data-hl-color]").forEach((btn) => btn.addEventListener("click", () => Reader.saveHighlight(btn.dataset.hlColor)));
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
    Reader.hideSelectionBar();
    Community.openQuoteCardStudio(text, state.reader.book?.title, state.reader.book?.authorName);
  });
  $("btn-sel-dict")?.addEventListener("click", () => {
    const sel = state.reader.pendingSelection;
    if (!sel) return;
    const text = sel.text;
    Reader.hideSelectionBar();
    Community.openDictionaryModal(text);
  });
  $("form-note")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.reader.manualQuoteMode) {
      const manualTxt = $("note-manual-quote-input").value.trim() || $("note-text-input").value.trim();
      await Reader.saveHighlight("amber", $("note-text-input").value, manualTxt);
    } else await Reader.saveHighlight("amber", $("note-text-input").value);
    closeAllModals();
  });
  $("btn-sel-who")?.addEventListener("click", () => {
    const sel = state.reader.pendingSelection;
    if (!sel) return;
    const term = sel.text.split(/\s+/).slice(0, 4).join(" ");
    Reader.hideSelectionBar();
    $("reader-search-input").value = term;
    $("toggle-anti-spoiler").checked = true;
    openModal("modal-reader-search");
    Reader.runAntiSpoilerSearch(term);
  });
  $("btn-sel-close")?.addEventListener("click", Reader.hideSelectionBar);

  $$("[data-rmode]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.prefs.readerMode = btn.dataset.rmode;
      syncPrefsUI();
      persistPrefs();
      if (!state.reader.open) return;
      if (state.reader.format === "pdf") await Reader.buildPdfLayout();
      else if (state.reader.book) {
        const curCfi = state.reader.currentCfi;
        const bId = state.reader.book.id;
        closeAllModals();
        Reader.openBookReader(bId, { cfi: curCfi }, state.reader.previewPercent);
      }
    });
  });

  $$("[data-rtheme]").forEach((btn) => btn.addEventListener("click", () => { state.prefs.readerTheme = btn.dataset.rtheme; syncPrefsUI(); Reader.applyReaderTypographyAndTheme(); persistPrefs(); }));
  $$("[data-rfont]").forEach((btn) => btn.addEventListener("click", () => { state.prefs.fontFamily = btn.dataset.rfont; syncPrefsUI(); Reader.applyReaderTypographyAndTheme(); persistPrefs(); }));
  $("slider-warmth")?.addEventListener("input", (e) => { state.prefs.warmth = Number(e.target.value) || 0; $("val-warmth").textContent = `${state.prefs.warmth}%`; Reader.applyReaderTypographyAndTheme(); });
  $("slider-warmth")?.addEventListener("change", persistPrefs);
  $("slider-font-size")?.addEventListener("input", (e) => { state.prefs.fontSize = Number(e.target.value) || 110; $("val-font-size").textContent = `${state.prefs.fontSize}%`; Reader.applyReaderTypographyAndTheme(); });
  $("slider-font-size")?.addEventListener("change", persistPrefs);
  $("slider-line-height")?.addEventListener("input", (e) => { state.prefs.lineHeight = Number(e.target.value) || 1.8; $("val-line-height").textContent = String(state.prefs.lineHeight); Reader.applyReaderTypographyAndTheme(); });
  $("slider-line-height")?.addEventListener("change", persistPrefs);

  $$("[data-toc-tab]").forEach((btn) => btn.addEventListener("click", () => {
    const t = btn.dataset.tocTab;
    $$("[data-toc-tab]").forEach((b) => b.classList.toggle("active", b === btn));
    $("toc-panel-chapters").classList.toggle("active", t === "chapters");
    $("toc-panel-bookmarks").classList.toggle("active", t === "bookmarks");
    $("toc-panel-highlights").classList.toggle("active", t === "highlights");
  }));
  $("form-reader-search")?.addEventListener("submit", (e) => { e.preventDefault(); Reader.runAntiSpoilerSearch($("reader-search-input").value); });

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
    if (e.key === "ArrowLeft") Reader.readerNextPage();
    else if (e.key === "ArrowRight") Reader.readerPrevPage();
  });

  // المفوّض الموحّد للأحداث
  document.addEventListener("click", async (e) => {
    const el = e.target.closest(
      "[data-back-nav],[data-open-legal],[data-open-notif-type],[data-open-book-page],[data-resume-book],[data-open-provider],[data-open-author],[data-smart-q],[data-search-in-podcasts],[data-open-pod-idx],[data-play-pod-idx],[data-dl-pod-idx],[data-play-offline-pod],[data-del-offline-pod],[data-curr-term],[data-hl-to-fc],[data-flip-fc],[data-del-fc],[data-quote-card-hl],[data-pick-custom-shelf],[data-set-read-status],[data-assign-shelf-id],[data-del-shelf-id],[data-adopt-curr],[data-preview-curr],[data-pick-subprofile],[data-del-subprof],[data-remove-device],[data-qbook],[data-jump-hl],[data-del-hl],[data-jump-bm],[data-del-bm],[data-toc-idx],[data-toc-pdf-page],[data-like-comment],[data-toggle-reply-box],[data-send-reply],[data-del-comment],[data-like-reply]"
    );
    if (!el) return;

    if (el.hasAttribute("data-back-nav")) return navigateBack();
    if (el.dataset.openLegal) return openLegalModal(el.dataset.openLegal);
    if (el.dataset.openNotifType) { closeAllModals(); return navigateByActionTarget(el.dataset.openNotifType, el.dataset.openNotifId || ""); }
    if (el.dataset.openBookPage) { closeAllModals(); return Views.openBookPage(el.dataset.openBookPage); }
    if (el.dataset.resumeBook) return Reader.openBookReader(el.dataset.resumeBook);
    if (el.dataset.openProvider) { closeAllModals(); return Views.openProviderPage(el.dataset.openProvider); }
    if (el.dataset.openAuthor) { closeAllModals(); return Views.openAuthorPage(el.dataset.openAuthor); }

    if (el.dataset.smartQ) {
      $("smart-search-input").value = el.dataset.smartQ;
      Views.recordSearchQuery(el.dataset.smartQ);
      return Views.runSmartSearch(el.dataset.smartQ);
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

    if (el.dataset.currTerm !== undefined) { state.activeCurriculumTerm = el.dataset.currTerm; return Views.renderCurriculaView(); }

    if (el.dataset.hlToFc) {
      if (!requireSignedIn("إنشاء بطاقات الاستذكار")) return;
      const hl = state.highlights.find((h) => h.id === el.dataset.hlToFc);
      if (!hl) return;
      state.flashcards.unshift({ id: `fc_${Date.now().toString(36)}`, subject: hl.bookTitle || "مراجعة", front: hl.note || "اشرح / أكمل المعلومة التالية:", back: hl.text });
      await persistStudentTools();
      Views.renderCurriculumFlashcards();
      return showToast("تم تحويلها لبطاقة استذكار", "", "success", 2200);
    }

    if (el.dataset.delFc) {
      e.stopPropagation();
      const fcId = el.dataset.delFc;
      return askAction("حذف بطاقة الاستذكار", "هل تريد حذف هذه البطاقة نهائياً؟", "حذف", async () => {
        state.flashcards = state.flashcards.filter((f) => f.id !== fcId);
        await persistStudentTools();
        Views.renderCurriculumFlashcards();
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
      return Community.openQuoteCardStudio(hl.text, hl.bookTitle || b?.title, b?.authorName || "");
    }

    if (el.dataset.pickCustomShelf !== undefined) { state.activeCustomShelfId = el.dataset.pickCustomShelf; return Views.renderLibraryView(); }

    if (el.dataset.setReadStatus && state.activeBookId) {
      const prev = state.myLibrary[state.activeBookId] || { shelfId: "", addedAt: Date.now() };
      state.myLibrary[state.activeBookId] = { ...prev, status: el.dataset.setReadStatus };
      await persistLibraryAndShelves();
      return Views.openBookPage(state.activeBookId, false);
    }

    if (el.dataset.assignShelfId && state.assigningShelfBookId) {
      const bid = state.assigningShelfBookId;
      const prev = state.myLibrary[bid] || { status: "want", addedAt: Date.now() };
      state.myLibrary[bid] = { ...prev, shelfId: prev.shelfId === el.dataset.assignShelfId ? "" : el.dataset.assignShelfId };
      await persistLibraryAndShelves();
      renderCustomShelvesModalList();
      return Views.renderLibraryView();
    }

    if (el.dataset.delShelfId) {
      const shId = el.dataset.delShelfId;
      return askAction("حذف الرف المخصص", "سيُزال الرف فقط وتبقى الكتب في مكتبتك.", "حذف الرف", async () => {
        state.customShelves = state.customShelves.filter((s) => s.id !== shId);
        if (state.activeCustomShelfId === shId) state.activeCustomShelfId = "";
        await persistLibraryAndShelves();
        renderCustomShelvesModalList();
        Views.renderLibraryView();
      }, "folder_delete");
    }

    if (el.dataset.adoptCurr) return adoptCurriculum(el.dataset.adoptCurr);
    if (el.dataset.previewCurr) { state.previewCurriculumId = el.dataset.previewCurr; return Views.renderCurriculaView(); }

    if (el.dataset.pickSubprofile) {
      sessionStorage.setItem("saad_prof_selected", "1");
      $("profile-gate-overlay")?.classList.add("hidden");
      return V4.switchToProfile(el.dataset.pickSubprofile);
    }

    if (el.dataset.delSubprof) {
      const pid = el.dataset.delSubprof;
      return askAction("حذف الملف الشخصي", "هل تريد حذف هذا الملف الفرعي؟", "حذف", () => {
        state.subProfiles = state.subProfiles.filter((p) => p.id !== pid);
        if (state.activeSubProfileId === pid) state.activeSubProfileId = "main";
        V4.persistProfiles(state.subProfiles);
        V4.renderProfilesStrip();
        openManageProfilesModal();
      }, "person_remove");
    }

    if (el.dataset.removeDevice) {
      const devId = el.dataset.removeDevice;
      return askAction("إلغاء تفعيل الجهاز", "هل تريد إزالة هذا الجهاز من حسابك؟", "إزالة الجهاز", async () => {
        state.devices = state.devices.filter((d) => d.id !== devId);
        if (state.user && !isEffectiveOffline()) updateDoc(doc(db, "users", state.user.uid), { devices: state.devices }).catch(() => {});
        openDevicesModal();
        Views.renderProfileView();
        showToast("تم إلغاء تفعيل الجهاز", "", "success", 2000);
      }, "devices");
    }

    if (el.dataset.qbook) { state.quotesBookFilter = el.dataset.qbook; return Views.renderQuotesView(); }

    if (el.dataset.jumpHl) {
      const hl = state.highlights.find((h) => h.id === el.dataset.jumpHl);
      if (!hl) return;
      closeAllModals();
      if (state.reader.open && state.reader.book?.id === hl.bookId) {
        if (hl.cfiRange) state.reader.rendition?.display(hl.cfiRange);
        else if (hl.page) { state.reader.pdfPage = hl.page; Reader.buildPdfLayout(); }
      } else Reader.openBookReader(hl.bookId, { cfi: hl.cfiRange, page: hl.page });
      return;
    }

    if (el.dataset.delHl) {
      const hlId = el.dataset.delHl;
      return askAction("حذف التظليل", "هل تريد حذف هذا الاقتباس وملاحظته نهائياً؟", "حذف", async () => {
        state.highlights = state.highlights.filter((h) => h.id !== hlId);
        saveScopedLocalState("highlights");
        if (state.user && !isEffectiveOffline()) deleteDoc(doc(db, "users", state.user.uid, "highlights", hlId)).catch(() => {});
        Views.renderQuotesView();
      }, "delete");
    }

    if (el.dataset.jumpBm) {
      const bm = state.bookmarks.find((b) => b.id === el.dataset.jumpBm);
      if (!bm) return;
      closeAllModals();
      if (state.reader.open && state.reader.book?.id === bm.bookId) {
        if (bm.cfi) state.reader.rendition?.display(bm.cfi);
        else if (bm.page) { state.reader.pdfPage = bm.page; Reader.buildPdfLayout(); }
      } else Reader.openBookReader(bm.bookId, { cfi: bm.cfi, page: bm.page });
      return;
    }

    if (el.dataset.delBm) {
      const bmId = el.dataset.delBm;
      return askAction("حذف الإشارة المرجعية", "هل تريد إزالة هذه الإشارة؟", "حذف", async () => {
        state.bookmarks = state.bookmarks.filter((b) => b.id !== bmId);
        saveScopedLocalState("bookmarks");
        if (state.user && !isEffectiveOffline()) deleteDoc(doc(db, "users", state.user.uid, "bookmarks", bmId)).catch(() => {});
        Views.renderQuotesView();
      }, "bookmark_remove");
    }

    if (el.dataset.tocIdx !== undefined) {
      const item = state.reader.toc[Number(el.dataset.tocIdx)];
      closeAllModals();
      if (item?.href) state.reader.rendition?.display(item.href);
      else if (item?.pageNum) { state.reader.pdfPage = item.pageNum; Reader.buildPdfLayout(); }
      return;
    }

    if (el.dataset.tocPdfPage) {
      closeAllModals();
      state.reader.pdfPage = Number(el.dataset.tocPdfPage);
      if (state.prefs.readerMode === "scroll") {
        $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${state.reader.pdfPage}"]`)?.scrollIntoView({ behavior: "instant" });
        Reader.syncPdfProgressState();
      } else Reader.renderPdfPaginatedView();
      return;
    }

    await Community.handleCommentClick(el);
  });

  window.addEventListener("online", () => {
    applyOfflineModeUI();
    if (!state.offlineMode) loadAppSettingsAndCatalog().then(() => Views.renderAllViews());
  });
  window.addEventListener("offline", applyOfflineModeUI);
  window.addEventListener("resize", () => {
    if (state.activeView === "library" && state.prefs.displayMode === "shelf" && !state.reader.open) Views.renderLibraryView();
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
   12. الإقلاع الفوري (Bootstrap)
   ========================================================================== */

async function bootstrap() {
  try {
    mountV3Interface(state.appVersion.name);
    setInitLoaderStatus("جاري تهيئة مساحة القراءة...");
  } catch { /* ignore */ }

  V4.applyCachedLogoImmediately();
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

  await loadVaultIndex();
  navigateToView(isEffectiveOffline() ? "library" : "discover", true);
  Views.renderAllViews();

  if (!checkAppOnlyGate()) {
    $("app-shell").classList.remove("hidden");
    $("floating-dock").classList.remove("hidden");
  }
  $("app-loader")?.classList.add("fade-out");
  setTimeout(() => $("app-loader")?.classList.add("hidden"), 220);

  if (!checkAppOnlyGate() && checkTermsGate()) {
    if (checkBiometricLockGate()) checkMultiProfileGate();
  }

  Reader.scheduleBackgroundEngineWarmup();
  syncPushTopics();

  loadAppSettingsAndCatalog().then(() => {
    if (!checkAppOnlyGate()) {
      $("app-shell").classList.remove("hidden");
      $("floating-dock").classList.remove("hidden");
      Views.renderAllViews();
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
      Views.renderAllViews();
      if (checkTermsGate() && checkBiometricLockGate()) checkMultiProfileGate();
    }
  });
}

bootstrap();
