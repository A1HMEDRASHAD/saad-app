/**
 * منصة «ص» الجامعة (saad-app) — النواة المشتركة v5.1 (js/core.js)
 * - تحميل Firebase بمرونة (الحزمة المحلية للأندرويد أوفلاين + CDN للويب)
 * - محرك البحث الذكي العربي الموحّد (Smart Fuzzy Search)
 * - شارات التوثيق الدائرية السليمة (span بلا تداخل أزرار) + مولّد بطاقة الاقتباس PNG
 * - تتبع سلسلة أيام القراءة وهدف القراءة اليومي + IndexedDB
 */

let fb;
try {
  const localFb = await import("./firebase-local.js");
  if (!localFb?.initializeApp || !localFb?.getFirestore || !localFb?.getAuth) {
    throw new Error("Incomplete local firebase bundle");
  }
  fb = localFb;
} catch {
  const [appMod, authMod, fsMod] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js")
  ]);
  fb = { ...appMod, ...authMod, ...fsMod };
}

export const {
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
} = fb;

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDb6xRfUCCyU5fsV-_uKrZF6Xnxsaw7dSg",
  authDomain: "saad-app01.firebaseapp.com",
  projectId: "saad-app01",
  storageBucket: "saad-app01.firebasestorage.app",
  messagingSenderId: "645662863980",
  appId: "1:645662863980:web:ff7e2e4672eb726f3ede49",
  measurementId: "G-QGXBE05R19"
};

export const PRIMARY_FOUNDER = "rawialshamal@gmail.com";
export const DEFAULT_BRIDGE_URL = "https://saad-bridge.a1hmedrashad.workers.dev";
export const DEFAULT_PUBLIC_DOMAIN = "https://a1hmedrashad.github.io/saad-app";
export const APP_VERSION_NAME = "5.1.0";
export const APP_VERSION_CODE = 6;

const fbApp = initializeApp(FIREBASE_CONFIG);
export const auth = getAuth(fbApp);
export const db = getFirestore(fbApp);

export const BADGE_INFO = {
  gold: {
    label: "دار نشر / مؤسسة موثّقة",
    cls: "seal-gold",
    color: "#c98a1c",
    desc: "حساب رسمي موثّق لدار نشر أو مؤسسة ثقافية أو تعليمية معتمدة لدى منصة ص."
  },
  blue: {
    label: "مؤلف موثّق",
    cls: "seal-blue",
    color: "#1d7bf2",
    desc: "تم التحقق من هوية الكاتب وربط أعماله المنشورة رسمياً لدى منصة ص."
  },
  emerald: {
    label: "مكتبة رقمية موثّقة",
    cls: "seal-emerald",
    color: "#0d9488",
    desc: "مكتبة رقمية أو منصة توزيع معتمدة وموثّقة رسمياً لدى منصة ص."
  },
  purple: {
    label: "نخبة النقاد والمشتركين",
    cls: "seal-purple",
    color: "#7c3aed",
    desc: "حساب معتمد من نخبة النقاد والمشتركين المصرّح لهم بالنشر في منصة ص."
  }
};

/* ==========================================================================
   1. الحالة المركزية وتفضيلات المستخدم
   ========================================================================== */

export function loadLocalPrefs() {
  const defaults = {
    viewMode: "shelf", // shelf | grid | list
    offlineOnlyMode: false,
    showPodcastsNav: true,
    showLibraryNav: true,
    showProfileGateOnStart: true,
    biometricLock: false,
    dailyGoalMinutes: 20,
    continueLimit: 5,
    readerAutoHideSec: 8
  };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem("saad_user_prefs_v5") || "{}") };
  } catch {
    return defaults;
  }
}

export function saveLocalPrefs(patch = {}) {
  state.prefs = { ...state.prefs, ...patch };
  localStorage.setItem("saad_user_prefs_v5", JSON.stringify(state.prefs));
}

export const state = {
  user: null,
  userDoc: null,
  isAdmin: false,
  isNative: false,
  appSettings: {},
  prefs: loadLocalPrefs(),
  partners: [],
  books: [],
  authors: [],
  tweets: [],
  notifications: [],
  subscriptions: [],
  activeSubCount: 0,
  isPro: false,
  profiles: [],
  activeProfileId: "main",
  followingPartners: new Set(),
  followingAuthors: new Set(),
  followingPodcasts: [],
  podcastProgress: {},
  readingProgress: {},
  highlights: [],
  localBooks: [],
  offlineBookIds: new Set(),
  offlineEpisodeIds: new Set(),
  activeNav: "explore",
  exploreSub: "books",
  librarySub: "all",
  podcastSub: "discover",
  tweetFilter: "for_you",
  selectedCategory: "all",
  navStack: [],
  currentDetail: null
};

export const $ = (id) => document.getElementById(id);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function isNativeApp() {
  return Boolean(
    window.Capacitor?.isNativePlatform?.() ||
    window.location.protocol === "capacitor:" ||
    (window.Capacitor && /Android/i.test(navigator.userAgent))
  );
}
state.isNative = isNativeApp();

export function canReadCloudBooksHere() {
  return state.isNative || state.isAdmin;
}

export function getBridgeUrl() {
  const raw = String(state.appSettings?.saadBridgeUrl || state.appSettings?.bridgeUrl || DEFAULT_BRIDGE_URL).trim();
  return (raw || DEFAULT_BRIDGE_URL).replace(/\/+$/, "");
}

export function getPublicDomain() {
  const raw = String(state.appSettings?.publicDomain || state.appSettings?.webAppUrl || DEFAULT_PUBLIC_DOMAIN).trim();
  return (raw || DEFAULT_PUBLIC_DOMAIN).replace(/\/+$/, "");
}

export function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function normalizeNameKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* ==========================================================================
   2. محرك البحث الذكي الموحد (Smart Fuzzy Arabic Search)
   ========================================================================== */

function isSubsequence(needle, haystack) {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (needle[i] === haystack[j]) i++;
  }
  return i === needle.length;
}

export function smartMatchScore(targetText, rawQuery) {
  const q = normalizeNameKey(rawQuery);
  if (!q) return 1;
  const hay = normalizeNameKey(targetText);
  if (!hay) return 0;

  if (hay === q) return 120;
  if (hay.startsWith(q)) return 95;
  if (hay.includes(q)) return 75;

  const qTokens = q.split(" ").filter(Boolean);
  const hayTokens = hay.split(" ").filter(Boolean);
  let score = 0;
  let matchedCount = 0;

  for (const qt of qTokens) {
    if (hayTokens.some((ht) => ht === qt)) {
      score += 34;
      matchedCount++;
    } else if (hayTokens.some((ht) => ht.startsWith(qt))) {
      score += 24;
      matchedCount++;
    } else if (hay.includes(qt)) {
      score += 18;
      matchedCount++;
    } else if (qt.length >= 3 && hayTokens.some((ht) => isSubsequence(qt, ht))) {
      score += 10;
      matchedCount++;
    }
  }

  if (matchedCount === 0) return 0;
  if (matchedCount === qTokens.length) score += 20;
  return score;
}

export function smartFilterAndSort(items, rawQuery, textExtractor) {
  const q = normalizeNameKey(rawQuery);
  if (!q) return items;
  return items
    .map((item) => ({ item, score: smartMatchScore(textExtractor(item), q) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

/* ==========================================================================
   3. التواريخ، الوصول، وإحصائيات القراءة اليومية وسلسلة الأيام
   ========================================================================== */

export function toMs(val) {
  if (!val) return 0;
  if (typeof val === "number") return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val.toDate === "function") return val.toDate().getTime();
  if (typeof val.seconds === "number") return val.seconds * 1000;
  const parsed = Date.parse(val);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatRelativeTime(val) {
  const ms = toMs(val);
  if (!ms) return "الآن";
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 60) return "الآن";
  if (diff < 3600) return `منذ ${Math.floor(diff / 60)} د`;
  if (diff < 86400) return `منذ ${Math.floor(diff / 3600)} س`;
  if (diff < 604800) return `منذ ${Math.floor(diff / 86400)} ي`;
  try {
    return new Intl.DateTimeFormat("ar-SA", { month: "short", day: "numeric" }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString("ar-SA");
  }
}

export function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

export function getPartnerById(id) {
  return state.partners.find((p) => p.id === id) || null;
}

export function getAuthorByName(name) {
  const k = normalizeNameKey(name);
  if (!k) return null;
  return state.authors.find((a) => normalizeNameKey(a.name) === k) || null;
}

export function getActiveProfile() {
  const found = state.profiles.find((p) => p.id === state.activeProfileId);
  return found || state.profiles[0] || {
    id: "main",
    name: state.user?.displayName || "قارئ ص",
    avatarId: "male_1",
    interests: [],
    isMain: true,
    isKids: false
  };
}

export function hasBookAccess(book) {
  if (!book) return false;
  if (state.isAdmin) return true;
  if (book.isLocal || book.freeRead || book.isCurriculum) return true;
  const partner = getPartnerById(book.partnerId);
  if (partner?.type === "curriculum") return true;
  const now = Date.now();
  return state.subscriptions.some((s) => {
    if (s.active === false) return false;
    const validTime = s.lifetime || toMs(s.expiresAt) > now;
    if (s.scope === "all" && validTime) return true;
    if (s.scope === "saad" && partner?.isSaadOwned && validTime) return true;
    if (s.partnerId && s.partnerId === book.partnerId) {
      if (validTime) return true;
      if (Array.isArray(s.ownedBookIds) && s.ownedBookIds.includes(book.id)) return true;
    }
    return false;
  });
}

function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function getReadingStats() {
  const key = `saad_rstats_${state.activeProfileId}`;
  const today = getTodayKey();
  let data = { streak: 0, lastDate: "", todayMinutes: 0, lastDayKey: today };
  try {
    data = { ...data, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch { /* ignore */ }
  if (data.lastDayKey !== today) {
    data.todayMinutes = 0;
    data.lastDayKey = today;
  }
  return data;
}

export function recordReadingActivity(addMinutes = 1) {
  const key = `saad_rstats_${state.activeProfileId}`;
  const today = getTodayKey();
  const data = getReadingStats();
  data.todayMinutes = Math.round((data.todayMinutes + addMinutes) * 10) / 10;
  if (data.lastDate !== today) {
    const yesterday = new Date(Date.now() - 86400000);
    const yKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;
    data.streak = data.lastDate === yKey ? (data.streak || 0) + 1 : 1;
    data.lastDate = today;
  }
  data.lastDayKey = today;
  localStorage.setItem(key, JSON.stringify(data));
  return data;
}

/* ==========================================================================
   4. شارات التوثيق السليمة (span بلا تداخل أزرار) + معالج التغريدات
   ========================================================================== */

export function renderSealHtml(badgeType, verifiedAt = "") {
  const meta = BADGE_INFO[badgeType];
  if (!meta) return "";
  return `<span class="seal-badge ${meta.cls}" role="button" tabindex="0" data-seal-type="${escapeHtml(badgeType)}" data-seal-date="${escapeHtml(verifiedAt)}" title="${escapeHtml(meta.label)}"><span class="ms-icon">verified</span></span>`;
}

export function openSealInfoModal(badgeType, verifiedAt = "") {
  const meta = BADGE_INFO[badgeType];
  if (!meta) return;
  $("seal-info-icon").innerHTML = `<span class="ms-icon" style="font-size:42px;color:${meta.color};font-variation-settings:'FILL' 1;">verified</span>`;
  $("seal-info-title").textContent = meta.label;
  $("seal-info-desc").textContent = `${meta.desc}${verifiedAt ? ` (${verifiedAt})` : ""}`;
  openModal("modal-seal-info");
}

export function formatSafeTweetHtml(rawText) {
  const lines = String(rawText || "").split(/\r?\n/);
  const out = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed === "---") {
      out.push("<hr>");
      continue;
    }
    const line = escapeHtml(rawLine)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/_([^_]+)_/g, "<em>$1</em>");

    if (trimmed.startsWith("## ")) out.push(`<h4>${line.replace(/^##\s*/, "")}</h4>`);
    else if (trimmed.startsWith("> ")) out.push(`<blockquote>${line.replace(/^&gt;\s*/, "")}</blockquote>`);
    else if (trimmed === "") out.push("<br>");
    else out.push(`<p style="margin:0 0 6px;">${line}</p>`);
  }
  return out.join("");
}

/* ==========================================================================
   5. مولّد بطاقة الاقتباس الفنية (PNG للمشاركة)
   ========================================================================== */

let quoteCardState = { text: "", bookTitle: "", authorName: "", style: "royal" };

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 9);
}

export function drawQuoteCardCanvas() {
  const canvas = $("quote-card-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  const themes = {
    royal: { bg1: "#162c49", bg2: "#244774", text: "#ffffff", accent: "#e5ae53", sub: "#cbd5e1" },
    ivory: { bg1: "#f7f2e8", bg2: "#e8dcc8", text: "#1c2430", accent: "#b67b26", sub: "#525f70" },
    obsidian: { bg1: "#0d1118", bg2: "#1b2434", text: "#f8fafc", accent: "#dfa343", sub: "#94a3b8" }
  };
  const t = themes[quoteCardState.style] || themes.royal;

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, t.bg1);
  grad.addColorStop(1, t.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // إطار داخلي فاخر
  ctx.strokeStyle = t.accent;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, W - 96, H - 96);
  ctx.globalAlpha = 1;

  // علامة اقتباس علوية
  ctx.fillStyle = t.accent;
  ctx.font = "bold 96px Georgia, serif";
  ctx.textAlign = "right";
  ctx.fillText("«", W - 95, 170);

  // نص الاقتباس
  ctx.direction = "rtl";
  ctx.fillStyle = t.text;
  ctx.textAlign = "center";
  ctx.font = "600 42px 'Amiri', 'Tajawal', serif";
  const lines = wrapCanvasText(ctx, quoteCardState.text, W - 190);
  const startY = Math.max(250, (H - lines.length * 64) / 2);
  lines.forEach((line, i) => ctx.fillText(line, W / 2, startY + i * 64));

  // فاصل ذهبي + المصدر وتوقيع منصة ص
  ctx.fillStyle = t.accent;
  ctx.fillRect(W / 2 - 50, H - 205, 100, 4);

  ctx.fillStyle = t.text;
  ctx.font = "700 30px 'Tajawal', sans-serif";
  ctx.fillText(quoteCardState.bookTitle || "اقتباس من منصة ص", W / 2, H - 148);

  ctx.fillStyle = t.sub;
  ctx.font = "500 24px 'Tajawal', sans-serif";
  ctx.fillText(quoteCardState.authorName ? `${quoteCardState.authorName}  ·  منصة ص` : "منصة ص للقراءة الرقمية", W / 2, H - 102);
}

export function openQuoteCardModal({ text, bookTitle = "", authorName = "" }) {
  quoteCardState = { text, bookTitle, authorName, style: "royal" };
  $$("#quote-card-style-pills [data-qc-style]").forEach((b) => b.classList.toggle("active", b.dataset.qcStyle === "royal"));
  drawQuoteCardCanvas();
  openModal("modal-quote-card");
}

/* ==========================================================================
   6. مكتبة الرسومات المتجهة (SVG Avatars)
   ========================================================================== */

export const AVATAR_LIBRARY = [
  { id: "male_1", cat: "male", bg: "#dbeafe", skin: "#f3c9a6", hair: "#1f2937", shirt: "#1e3a5f", style: "classic" },
  { id: "male_2", cat: "male", bg: "#fef3c7", skin: "#e0ac82", hair: "#27272a", shirt: "#9a3412", style: "ghutra" },
  { id: "male_3", cat: "male", bg: "#dcfce7", skin: "#f6d5b8", hair: "#3f2e21", shirt: "#15803d", style: "glasses" },
  { id: "male_4", cat: "male", bg: "#e0e7ff", skin: "#c9926b", hair: "#111827", shirt: "#4338ca", style: "beard" },
  { id: "male_5", cat: "male", bg: "#f1f5f9", skin: "#f0c4a0", hair: "#64748b", shirt: "#334155", style: "elder" },
  { id: "female_1", cat: "female", bg: "#fce7f3", skin: "#f7d5bc", scarf: "#be185d", shirt: "#9d174d", style: "hijab" },
  { id: "female_2", cat: "female", bg: "#ede9fe", skin: "#ecc3a1", scarf: "#7c3aed", shirt: "#5b21b6", style: "hijab" },
  { id: "female_3", cat: "female", bg: "#ffedd5", skin: "#f6d1b3", hair: "#3b2216", shirt: "#ea580c", style: "hair" },
  { id: "female_4", cat: "female", bg: "#ccfbf1", skin: "#e2b28b", scarf: "#0d9488", shirt: "#115e59", style: "hijab_glasses" },
  { id: "female_5", cat: "female", bg: "#fef9c3", skin: "#f8dac0", hair: "#4a2e1b", shirt: "#ca8a04", style: "hair" },
  { id: "animal_falcon", cat: "animal", bg: "#fef3c7", kind: "falcon" },
  { id: "animal_owl", cat: "animal", bg: "#e0e7ff", kind: "owl" },
  { id: "animal_cat", cat: "animal", bg: "#ffedd5", kind: "cat" },
  { id: "animal_deer", cat: "animal", bg: "#dcfce7", kind: "deer" },
  { id: "animal_horse", cat: "animal", bg: "#f3e8ff", kind: "horse" },
  { id: "nature_palm", cat: "nature", bg: "#fef3c7", kind: "palm" },
  { id: "nature_mountain", cat: "nature", bg: "#dbeafe", kind: "mountain" },
  { id: "nature_moon", cat: "nature", bg: "#1e293b", kind: "moon" },
  { id: "nature_tree", cat: "nature", bg: "#dcfce7", kind: "tree" },
  { id: "nature_book", cat: "nature", bg: "#f5f2ed", kind: "book" }
];

export function renderAvatarSvg(avatarId = "male_1") {
  const item = AVATAR_LIBRARY.find((a) => a.id === avatarId) || AVATAR_LIBRARY[0];
  let inner = "";
  if (item.cat === "male") {
    const glasses = item.style === "glasses"
      ? `<rect x="21" y="27" width="9" height="6" rx="2" fill="none" stroke="#1e293b" stroke-width="1.8"/><rect x="34" y="27" width="9" height="6" rx="2" fill="none" stroke="#1e293b" stroke-width="1.8"/><line x1="30" y1="30" x2="34" y2="30" stroke="#1e293b" stroke-width="1.8"/>`
      : "";
    const beard = item.style === "beard" || item.style === "elder"
      ? `<path d="M21 34c1 7 5 10 11 10s10-3 11-10v2c-2 6-6 9-11 9s-9-3-11-9z" fill="${item.hair}" opacity="0.88"/>`
      : "";
    const headTop = item.style === "ghutra"
      ? `<path d="M16 26c0-10 7-15 16-15s16 5 16 15l3 21H13z" fill="#ffffff"/><rect x="19" y="16" width="26" height="3.5" rx="1.8" fill="#18181b"/><circle cx="32" cy="30" r="11" fill="${item.skin}"/>`
      : `<circle cx="32" cy="29" r="12" fill="${item.skin}"/><path d="M20 27c0-9 5-13 12-13s12 4 12 13c-3-4-8-5-12-5s-9 1-12 5z" fill="${item.hair}"/>`;
    inner = `<path d="M12 62c2-12 10-18 20-18s18 6 20 18z" fill="${item.shirt}"/>${headTop}${beard}<circle cx="27.5" cy="30" r="1.5" fill="#1e293b"/><circle cx="36.5" cy="30" r="1.5" fill="#1e293b"/><path d="M28.5 35.5c2 1.8 5 1.8 7 0" fill="none" stroke="#7c4a32" stroke-width="1.6" stroke-linecap="round"/>${glasses}`;
  } else if (item.cat === "female") {
    const glasses = item.style === "hijab_glasses"
      ? `<rect x="21" y="27" width="9" height="6" rx="2" fill="none" stroke="#1e293b" stroke-width="1.7"/><rect x="34" y="27" width="9" height="6" rx="2" fill="none" stroke="#1e293b" stroke-width="1.7"/><line x1="30" y1="30" x2="34" y2="30" stroke="#1e293b" stroke-width="1.7"/>`
      : "";
    const head = item.style.startsWith("hijab")
      ? `<path d="M15 31c0-11 7-18 17-18s17 7 17 18c0 10-3 18-6 23H21c-3-5-6-13-6-23z" fill="${item.scarf}"/><circle cx="32" cy="30" r="11" fill="${item.skin}"/>`
      : `<path d="M16 32c0-11 7-18 16-18s16 7 16 18v15H16z" fill="${item.hair}"/><circle cx="32" cy="30" r="11.5" fill="${item.skin}"/><path d="M20.5 26c3-5 19-6 23 0-3-8-20-8-23 0z" fill="${item.hair}"/>`;
    inner = `<path d="M12 62c2-12 10-18 20-18s18 6 20 18z" fill="${item.shirt}"/>${head}<circle cx="27.5" cy="30" r="1.5" fill="#1e293b"/><circle cx="36.5" cy="30" r="1.5" fill="#1e293b"/><path d="M29 35.5c1.8 1.6 4.2 1.6 6 0" fill="none" stroke="#9f4d4d" stroke-width="1.6" stroke-linecap="round"/>${glasses}`;
  } else if (item.cat === "animal") {
    if (item.kind === "falcon") inner = `<path d="M14 54c4-14 10-28 18-32 8 4 14 18 18 32z" fill="#78350f"/><circle cx="32" cy="27" r="11" fill="#fef3c7"/><path d="M30 30l2 7 2-7z" fill="#d97706"/><circle cx="27.5" cy="26" r="2" fill="#1e293b"/><circle cx="36.5" cy="26" r="2" fill="#1e293b"/>`;
    else if (item.kind === "owl") inner = `<ellipse cx="32" cy="38" rx="17" ry="18" fill="#4338ca"/><circle cx="25.5" cy="31" r="6" fill="#fff"/><circle cx="38.5" cy="31" r="6" fill="#fff"/><circle cx="25.5" cy="31" r="2.6" fill="#1e1b4b"/><circle cx="38.5" cy="31" r="2.6" fill="#1e1b4b"/><path d="M29 36l3 4 3-4z" fill="#f59e0b"/>`;
    else if (item.kind === "cat") inner = `<path d="M18 22l7 6-5 9zM46 22l-7 6 5 9z" fill="#ea580c"/><circle cx="32" cy="36" r="14" fill="#fb923c"/><circle cx="27" cy="34" r="2" fill="#1e293b"/><circle cx="37" cy="34" r="2" fill="#1e293b"/><path d="M30 38l2 2 2-2z" fill="#9a3412"/>`;
    else if (item.kind === "deer") inner = `<path d="M24 22l-5-10m3 6l-5 1M40 22l5-10m-3 6l5 1" stroke="#78350f" stroke-width="2.5" stroke-linecap="round"/><ellipse cx="32" cy="37" rx="13" ry="15" fill="#b45309"/><circle cx="27" cy="34" r="2" fill="#1e293b"/><circle cx="37" cy="34" r="2" fill="#1e293b"/><ellipse cx="32" cy="42" rx="4" ry="3" fill="#fef3c7"/>`;
    else inner = `<path d="M22 52c2-14 4-28 12-34 8 2 14 10 14 20 0 6-4 10-8 14z" fill="#581c87"/><circle cx="36" cy="28" r="2" fill="#fff"/><path d="M24 18c-3 6-4 14-3 22" stroke="#c084fc" stroke-width="3.5" stroke-linecap="round"/>`;
  } else {
    if (item.kind === "palm") inner = `<rect x="29.5" y="30" width="5" height="24" rx="2" fill="#92400e"/><path d="M32 30c-8-10-18-8-21-2 8-1 14 2 21 2zm0 0c8-10 18-8 21-2-8-1-14 2-21 2zm0 0c-5-13-11-16-14-14 6 4 10 9 14 14zm0 0c5-13 11-16 14-14-6 4-10 9-14 14z" fill="#15803d"/>`;
    else if (item.kind === "mountain") inner = `<path d="M6 52l18-26 12 16 8-11 14 21z" fill="#1e3a5f"/><path d="M24 26l6 8-4 2-4-3-4 2z" fill="#ffffff"/><circle cx="46" cy="18" r="5" fill="#f59e0b"/>`;
    else if (item.kind === "moon") inner = `<path d="M38 18a14 14 0 1 0 10 24 11 11 0 1 1-10-24z" fill="#fbbf24"/><circle cx="45" cy="22" r="2" fill="#fde68a"/><circle cx="20" cy="22" r="1.5" fill="#fde68a"/>`;
    else if (item.kind === "tree") inner = `<rect x="29" y="38" width="6" height="16" rx="2" fill="#78350f"/><circle cx="32" cy="27" r="14" fill="#16a34a"/><circle cx="23" cy="31" r="9" fill="#15803d"/><circle cx="41" cy="31" r="9" fill="#22c55e"/>`;
    else inner = `<path d="M14 22c6 0 14 2 18 6 4-4 12-6 18-6v24c-6 0-14 2-18 6-4-4-12-6-18-6z" fill="#1e3a5f"/><path d="M17 25c5 0 11 2 15 5v18c-4-3-10-5-15-5zm30 0c-5 0-11 2-15 5v18c4-3 10-5 15-5z" fill="#ffffff"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="${item.bg}"/>${inner}</svg>`;
}

/* ==========================================================================
   7. التنبيهات، النوافذ، قفل منع التكرار، ضغط الصور، و IndexedDB
   ========================================================================== */

export function showToast(title, msg = "", type = "info", duration = 3400) {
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
    el.style.transform = "translateY(-8px)";
    el.style.transition = "all 0.18s ease";
    setTimeout(() => el.remove(), 190);
  };
  el.querySelector(".toast-close").addEventListener("click", dismiss);
  container.appendChild(el);
  if (duration > 0) setTimeout(dismiss, duration);
}

export function openModal(id) {
  const backdrop = $("modal-backdrop");
  if (!backdrop) return;
  $$(".modal-dialog", backdrop).forEach((d) => d.classList.add("hidden"));
  const dialog = $(id);
  if (!dialog) return;
  backdrop.classList.remove("hidden");
  backdrop.setAttribute("aria-hidden", "false");
  dialog.classList.remove("hidden");
}

export function closeAllModals() {
  const backdrop = $("modal-backdrop");
  if (!backdrop) return;
  $$(".modal-dialog", backdrop).forEach((d) => d.classList.add("hidden"));
  backdrop.classList.add("hidden");
  backdrop.setAttribute("aria-hidden", "true");
}

export function requireAuth(reasonMsg = "") {
  if (state.user) return true;
  if ($("auth-modal-reason") && reasonMsg) $("auth-modal-reason").textContent = reasonMsg;
  openModal("modal-auth");
  return false;
}

const activeLocks = new Set();
export async function withLock(lockKey, btnEl, fn) {
  if (activeLocks.has(lockKey)) return;
  activeLocks.add(lockKey);
  if (btnEl) btnEl.disabled = true;
  try {
    return await fn();
  } finally {
    activeLocks.delete(lockKey);
    if (btnEl) btnEl.disabled = false;
  }
}

export async function copyText(text, successTitle = "تم النسخ") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successTitle, "", "success", 2000);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast(successTitle, "", "success", 2000);
  }
}

export function compressImage(file, maxW = 900, maxH = 900, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", quality));
      } catch (err) { URL.revokeObjectURL(url); reject(err); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("تعذّر قراءة الصورة.")); };
    img.src = url;
  });
}

// ربط أحداث مولّد بطاقة الاقتباس
export function bindQuoteCardModalEvents() {
  $$("#quote-card-style-pills [data-qc-style]").forEach((btn) => {
    btn.addEventListener("click", () => {
      quoteCardState.style = btn.dataset.qcStyle;
      $$("#quote-card-style-pills [data-qc-style]").forEach((b) => b.classList.toggle("active", b === btn));
      drawQuoteCardCanvas();
    });
  });

  $("btn-download-quote-card")?.addEventListener("click", () => {
    const canvas = $("quote-card-canvas");
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `saad-quote-${Date.now().toString(36)}.png`;
    a.click();
    showToast("تم حفظ بطاقة الاقتباس", "", "success", 2000);
  });

  $("btn-share-quote-card")?.addEventListener("click", async () => {
    const canvas = $("quote-card-canvas");
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], "saad-quote.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: quoteCardState.bookTitle || "اقتباس من منصة ص" });
          return;
        } catch { /* fallback */ }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "saad-quote.png";
      a.click();
    }, "image/png");
  });
}

const IDB_NAME = "saad_vault_v5";
const IDB_VERSION = 1;
let idbPromise = null;

function openSaadDb() {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains("offline_books")) d.createObjectStore("offline_books", { keyPath: "id" });
      if (!d.objectStoreNames.contains("local_books")) d.createObjectStore("local_books", { keyPath: "id" });
      if (!d.objectStoreNames.contains("offline_episodes")) d.createObjectStore("offline_episodes", { keyPath: "id" });
      if (!d.objectStoreNames.contains("download_chunks")) d.createObjectStore("download_chunks", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return idbPromise;
}

export const SaadDB = {
  async put(storeName, value) {
    const d = await openSaadDb();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  },
  async get(storeName, key) {
    const d = await openSaadDb();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },
  async getAll(storeName) {
    const d = await openSaadDb();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  },
  async del(storeName, key) {
    const d = await openSaadDb();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  },
  async clear(storeName) {
    const d = await openSaadDb();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, "readwrite");
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
};
