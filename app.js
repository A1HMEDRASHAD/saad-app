/**
 * منصة «ص» — النواة الموحدة v5.0
 * - واجهة زجاجية موحدة بدون أي إيموجي (Material Symbols + SVG فقط)
 * - موقع عام مفهرس للزوار مع منع قراءة الكتب السحابية في الويب واستبدالها بزر التثبيت الرسمي
 * - قراءة الكتب السحابية والمحلية (PDF / EPUB) مع وكيل CORS تلقائي عبر saad-bridge
 * - بودكاست مع صفحة الحلقة، شريط تحميل حي، وحفظ الموضع في الأندرويد والويب
 * - نظام ملفات شخصية (2 مجاناً، 5 للمشتركين) + لوحة PIN مدمجة + وضع الأطفال ونجوم القراءة
 * - وضع أوفلاين ذكي + شعار موحد (0ms Cache) + دومين مشاركة ديناميكي + واجهة Saad Player
 */

const PROJECT_ID = "saad-app01";
const APP_VERSION = "4.0.0";
const APP_VERSION_CODE = 4;

const LS = {
  PLATFORM: "saad_v5_platform",
  LOGO_DATA: "saad_v5_logo_b64",
  PREFS: "saad_v5_prefs",
  PROFILES: "saad_v5_profiles",
  ACTIVE_PROFILE: "saad_v5_active_profile",
  MAIN_PIN: "saad_v5_main_pin",
  PROGRESS: "saad_v5_reading_progress",
  PODCAST_POS: "saad_v5_podcast_pos",
  RECENT_VIDEOS: "saad_v5_recent_videos",
  PLAYLISTS: "saad_v5_audio_playlists",
  KIDS_STARS: "saad_v5_kids_stars",
  THEME: "saad_v5_theme"
};

const isNative = () =>
  Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());

const DEFAULT_PLATFORM = {
  bridgeUrl: "",
  publicDomain: "https://a1hmedrashad.github.io/saad-app",
  downloadSource: "direct_apk",
  apkUrl: "",
  latestVersion: APP_VERSION,
  latestVersionCode: APP_VERSION_CODE,
  logoUrl: "",
  logoUpdatedAt: 0,
  tagline: "ص — عالمك المتكامل للقراءة، البودكاست، والوسائط",
  enableCurriculum: false,
  webStorefrontEnabled: true,
  allowWebLocalReader: true
};

const DEFAULT_PREFS = {
  podcast: false,
  localFiles: false,
  curriculum: false,
  saadPlayer: false,
  offlineMode: false
};

const state = {
  platform: readJson(LS.PLATFORM, DEFAULT_PLATFORM),
  prefs: readJson(LS.PREFS, DEFAULT_PREFS),
  profiles: readArray(LS.PROFILES, []),
  activeProfileId: localStorage.getItem(LS.ACTIVE_PROFILE) || "main",
  progress: readJson(LS.PROGRESS, {}),
  podcastPos: readJson(LS.PODCAST_POS, {}),
  activeTab: "explore",
  exploreFilter: "all", // all | reading
  gridMode: true,
  searchQuery: "",
  podcastSubTab: "episodes", // episodes | downloads
  playerSubTab: "video", // video | audio
  books: [],
  quotes: [],
  episodes: [],
  curriculum: [],
  localBooks: [],
  downloadedEpisodes: [],
  activeDownloads: {}, // id -> { title, pct }
  mediaFolders: { video: [], audio: [], loaded: false },
  currentAudio: null,
  user: null,
  isPro: false,
  db: null,
  auth: null,
  fb: null
};

/* ==========================================================================
   أدوات التخزين والمساعدة
   ========================================================================== */
function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
  } catch { return { ...fallback }; }
}

function readArray(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : fallback;
  } catch { return fallback; }
}

function writeJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${p(h)}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

function toast(msg) {
  const host = document.getElementById("toast-host");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast-pill";
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2900);
}

function getShareUrl(query = "") {
  const base = (state.platform.publicDomain || window.location.origin).replace(/\/+$/, "");
  return query ? `${base}/${query.replace(/^\/+/, "")}` : base;
}

/* ==========================================================================
   قاعدة التخزين المحلية (IndexedDB للكتب والبودكاست أوفلاين)
   ========================================================================== */
const VaultDB = {
  _db: null,
  async open() {
    if (this._db) return this._db;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("SaadVaultV5", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("books")) db.createObjectStore("books", { keyPath: "id" });
        if (!db.objectStoreNames.contains("episodes")) db.createObjectStore("episodes", { keyPath: "id" });
      };
      req.onsuccess = () => { this._db = req.result; resolve(this._db); };
      req.onerror = () => reject(req.error);
    });
  },
  async put(store, record) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
  async get(store, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },
  async getAll(store) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  },
  async remove(store, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
};

/* ==========================================================================
   أيقونات مصادر التحميل الرسمية (SVG فقط — صفر إيموجي)
   ========================================================================== */
function getSourceMeta(source) {
  switch (source) {
    case "google_play":
      return {
        label: "ثبّت من Google Play",
        short: "Google Play",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5v-17c0-.8.9-1.3 1.6-.9l14.8 8.5c.7.4.7 1.4 0 1.8L4.6 21.4c-.7.4-1.6-.1-1.6-.9z"/></svg>`
      };
    case "app_gallery":
      return {
        label: "ثبّت من AppGallery",
        short: "AppGallery",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 2h12a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4zm3 7a3 3 0 0 0 6 0h-1.5a1.5 1.5 0 0 1-3 0H9z"/></svg>`
      };
    case "external":
      return {
        label: "ثبّت تطبيق ص الرسمي",
        short: "تثبيت التطبيق",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16"/></svg>`
      };
    default:
      return {
        label: "ثبّت تطبيق ص (APK مباشر)",
        short: "تحميل APK",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17.6 9.48l1.84-3.18a.5.5 0 1 0-.86-.5l-1.88 3.24a11.3 11.3 0 0 0-9.4 0L5.42 5.8a.5.5 0 1 0-.86.5L6.4 9.48A10.7 10.7 0 0 0 1 18h22a10.7 10.7 0 0 0-5.4-8.52zM7 15a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm10 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/></svg>`
      };
  }
}

/* ==========================================================================
   جلب البيانات عبر Firestore REST + SDK وتوحيد الحقول
   ========================================================================== */
function unwrapFsVal(v) {
  if (!v || typeof v !== "object") return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(unwrapFsVal);
  if ("mapValue" in v) {
    const o = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) o[k] = unwrapFsVal(val);
    return o;
  }
  return undefined;
}

function unwrapFsDoc(d) {
  const o = {};
  if (d?.name) o.id = d.name.split("/").pop();
  for (const [k, val] of Object.entries(d?.fields || {})) o[k] = unwrapFsVal(val);
  return o;
}

async function fetchRestDoc(path) {
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`);
  if (!res.ok) return null;
  return unwrapFsDoc(await res.json());
}

async function fetchRestCol(colName, limit = 80) {
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${colName}?pageSize=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.documents) ? data.documents.map(unwrapFsDoc) : [];
}

function normalizeBook(raw) {
  const isPro = Boolean(raw.isPro || raw.pro || raw.isPaid || (Number(raw.price || 0) > 0 && raw.isFree !== true));
  const cat = String(raw.category || raw.genre || (Array.isArray(raw.categories) ? raw.categories.join(" ") : ""));
  const title = raw.title || raw.name || "كتاب بدون عنوان";
  const kidsFlag = Boolean(raw.isKids || raw.forKids || /(أطفال|طفل|ناشئة|قصص|حكايات|براعم|kids)/i.test(`${cat} ${title}`));
  const fileUrl = raw.fileUrl || raw.pdfUrl || raw.epubUrl || raw.bookUrl || raw.url || "";
  const format = raw.format || (/\.epub(\?|$)/i.test(fileUrl) ? "epub" : "pdf");
  return {
    id: raw.id,
    title,
    author: raw.author || raw.authorName || "مؤلف غير محدد",
    publisher: raw.publisher || raw.publisherName || "",
    cover: raw.cover || raw.coverUrl || raw.image || "",
    description: raw.description || raw.desc || raw.summary || "",
    rating: raw.rating ? Number(raw.rating).toFixed(1) : "",
    category: cat,
    isPro,
    isKids: kidsFlag,
    isCurriculum: Boolean(raw.isCurriculum || /منهج|دراسي|مقرر/i.test(cat)),
    fileUrl,
    format,
    pages: Number(raw.pages || raw.totalPages || 0)
  };
}

function normalizeEpisode(raw) {
  return {
    id: raw.id,
    title: raw.title || raw.name || "حلقة بودكاست",
    show: raw.showTitle || raw.podcastName || raw.host || "بودكاست ص",
    description: raw.description || raw.desc || "",
    cover: raw.cover || raw.coverUrl || raw.image || "",
    audioUrl: raw.audioUrl || raw.url || raw.fileUrl || "",
    duration: Number(raw.duration || 0)
  };
}

/* ==========================================================================
   الشعار الموحد (0ms Cache) + SEO + واجهة الويب
   ========================================================================== */
function applyLogoEverywhere(src) {
  if (!src) return;
  const splashWrap = document.getElementById("splash-logo-wrap");
  if (splashWrap) splashWrap.innerHTML = `<img src="${src}" alt="ص" />`;

  const hImg = document.getElementById("header-logo-img");
  const hDef = document.getElementById("header-logo-default");
  if (hImg && hDef) {
    hImg.src = src;
    hImg.classList.remove("hidden");
    hDef.classList.add("hidden");
  }

  const wImg = document.getElementById("web-strip-logo");
  if (wImg) {
    wImg.src = src;
    wImg.classList.remove("hidden");
  }

  let fav = document.querySelector('link[rel="icon"]');
  if (!fav) {
    fav = document.createElement("link");
    fav.rel = "icon";
    document.head.appendChild(fav);
  }
  fav.href = src;
}

async function cacheLogo(url) {
  if (!url) return;
  try {
    const bridge = (state.platform.bridgeUrl || "").replace(/\/+$/, "");
    let res;
    try { res = await fetch(url); } catch {
      if (bridge) res = await fetch(`${bridge}/proxy?url=${encodeURIComponent(url)}`);
    }
    if (!res || !res.ok) return;
    const blob = await res.blob();
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string" && reader.result.startsWith("data:image")) {
        try { localStorage.setItem(LS.LOGO_DATA, reader.result); } catch {}
        applyLogoEverywhere(reader.result);
      }
    };
    reader.readAsDataURL(blob);
  } catch {}
}

function updateWebStorefrontStripAndSeo() {
  if (isNative()) return;
  const strip = document.getElementById("web-install-strip");
  const meta = getSourceMeta(state.platform.downloadSource);

  if (strip && state.platform.webStorefrontEnabled !== false) {
    strip.classList.remove("hidden");
    document.getElementById("web-strip-icon").innerHTML = meta.svg;
    document.getElementById("web-strip-label").textContent = meta.short;
    const cta = document.getElementById("web-strip-cta");
    cta.href = state.platform.apkUrl || "#";
    cta.onclick = (e) => {
      if (!state.platform.apkUrl) {
        e.preventDefault();
        toast("لم يتم تعيين رابط تحميل التطبيق بعد في لوحة التحكم");
      }
    };
  }

  const setMeta = (attr, name, content) => {
    if (!content) return;
    let m = document.querySelector(`meta[${attr}="${name}"]`);
    if (!m) { m = document.createElement("meta"); m.setAttribute(attr, name); document.head.appendChild(m); }
    m.setAttribute("content", content);
  };
  const desc = state.platform.tagline || DEFAULT_PLATFORM.tagline;
  setMeta("name", "description", desc);
  setMeta("property", "og:title", "منصة ص — عالمك للقراءة والوسائط");
  setMeta("property", "og:description", desc);
  setMeta("property", "og:url", getShareUrl(""));
  if (state.platform.logoUrl) setMeta("property", "og:image", state.platform.logoUrl);

  let ld = document.getElementById("saad-seo-ld");
  if (!ld) {
    ld = document.createElement("script");
    ld.id = "saad-seo-ld";
    ld.type = "application/ld+json";
    document.head.appendChild(ld);
  }
  ld.textContent = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "منصة ص",
    description: desc,
    url: getShareUrl(""),
    inLanguage: "ar"
  });
}

/* ==========================================================================
   نظام الملفات الشخصية + لوحة PIN المدمجة + وضع الأطفال
   ========================================================================== */
function ensureProfiles() {
  if (!state.profiles.length || !state.profiles.some(p => p.id === "main")) {
    state.profiles = [{
      id: "main",
      name: "الملف الرئيسي",
      type: "main",
      color: "#1B355C",
      createdAt: Date.now()
    }];
    writeJson(LS.PROFILES, state.profiles);
  }
  if (!state.profiles.some(p => p.id === state.activeProfileId)) {
    state.activeProfileId = "main";
    localStorage.setItem(LS.ACTIVE_PROFILE, "main");
  }
}

function activeProfile() {
  return state.profiles.find(p => p.id === state.activeProfileId) || state.profiles[0];
}

function isKidsMode() {
  return activeProfile()?.type === "kids";
}

function getKidsStars() {
  return Number(localStorage.getItem(LS.KIDS_STARS) || 0);
}

function addKidsStars(n = 1) {
  const next = getKidsStars() + n;
  localStorage.setItem(LS.KIDS_STARS, String(next));
  const el = document.getElementById("kids-stars-count");
  if (el) el.textContent = String(next);
  syncUserCloud();
}

async function syncUserCloud() {
  if (!state.db || !state.fb || !state.user) return;
  try {
    await state.fb.setDoc(
      state.fb.doc(state.db, "users", state.user.uid),
      {
        profilesV4: state.profiles,
        activeProfileId: state.activeProfileId,
        mainPinHash: localStorage.getItem(LS.MAIN_PIN) || "",
        kidsStars: getKidsStars(),
        readingProgress: state.progress,
        updatedAt: state.fb.serverTimestamp()
      },
      { merge: true }
    );
  } catch {}
}

function openPinPad({ title, subtitle, mode = "verify", expectedPin = "", onSuccess }) {
  const overlay = document.getElementById("pin-overlay");
  const titleEl = document.getElementById("pin-title");
  const subEl = document.getElementById("pin-subtitle");
  const errEl = document.getElementById("pin-error");
  const dotsWrap = document.getElementById("pin-dots");
  const dots = dotsWrap.querySelectorAll(".pin-dot");
  const keypad = document.getElementById("pin-keypad");

  let code = "";
  let firstCode = "";
  titleEl.textContent = title || "أدخل الرمز السري";
  subEl.textContent = subtitle || "أدخل الأرقام الأربعة للمتابعة";
  errEl.textContent = "";

  const paint = () => dots.forEach((d, i) => d.classList.toggle("filled", i < code.length));
  const shake = (msg) => {
    errEl.textContent = msg;
    dotsWrap.classList.remove("shake");
    void dotsWrap.offsetWidth;
    dotsWrap.classList.add("shake");
    code = "";
    paint();
  };
  const close = () => {
    keypad.removeEventListener("click", onKey);
    overlay.classList.add("hidden");
  };

  const onKey = (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    errEl.textContent = "";
    if (btn.dataset.action === "cancel") return close();
    if (btn.dataset.action === "back") { code = code.slice(0, -1); return paint(); }
    if (btn.dataset.digit && code.length < 4) {
      code += btn.dataset.digit;
      paint();
      if (code.length === 4) {
        setTimeout(() => {
          if (mode === "verify") {
            if (code === expectedPin) { close(); onSuccess?.(code); }
            else shake("الرمز غير صحيح، حاول مرة أخرى");
          } else {
            if (!firstCode) {
              firstCode = code;
              code = "";
              subEl.textContent = "أعد إدخال الأرقام الأربعة للتأكيد";
              paint();
            } else if (code === firstCode) {
              close();
              onSuccess?.(code);
            } else {
              firstCode = "";
              subEl.textContent = subtitle;
              shake("الرمزان غير متطابقين، أعد المحاولة");
            }
          }
        }, 120);
      }
    }
  };

  paint();
  keypad.addEventListener("click", onKey);
  overlay.classList.remove("hidden");
}

function applyProfileUI() {
  const prof = activeProfile();
  const kids = isKidsMode();
  document.body.classList.toggle("kids-mode", kids);

  const kidsBar = document.getElementById("kids-top-bar");
  kidsBar.classList.toggle("hidden", !kids);
  if (kids) {
    document.getElementById("kids-greeting").textContent = `أهلاً ${prof.name}`;
    document.getElementById("kids-stars-count").textContent = String(getKidsStars());
  }

  const accBtn = document.getElementById("btn-account");
  if (state.user?.photoURL && prof.id === "main") {
    accBtn.innerHTML = `<img src="${esc(state.user.photoURL)}" alt="حسابي" />`;
  } else {
    accBtn.style.background = prof.color || "#1B355C";
    accBtn.innerHTML = prof.id === "main"
      ? `<span class="ms">person</span>`
      : `<span>${esc(prof.name.charAt(0))}</span>`;
  }

  renderBottomNav();
  renderCurrentView();
}

function switchProfile(profileId, bypassPin = false) {
  const target = state.profiles.find(p => p.id === profileId);
  if (!target) return;
  const mainPin = localStorage.getItem(LS.MAIN_PIN);
  if (!bypassPin && target.id === "main" && mainPin && state.activeProfileId !== "main") {
    openPinPad({
      title: "وضع ولي الأمر",
      subtitle: "أدخل رمز الملف الرئيسي (4 أرقام)",
      mode: "verify",
      expectedPin: mainPin,
      onSuccess: () => switchProfile(profileId, true)
    });
    return;
  }
  state.activeProfileId = target.id;
  localStorage.setItem(LS.ACTIVE_PROFILE, target.id);
  closeSheet();
  applyProfileUI();
  syncUserCloud();
}

/* ==========================================================================
   الشريط السفلي العائم القياسي + الوضع الذكي للأوفلاين
   ========================================================================== */
const NAV_TABS = {
  explore: { label: "الاستكشاف", icon: "explore" },
  quotes: { label: "الاقتباسات", icon: "format_quote" },
  podcast: { label: "البودكاست", icon: "podcasts" },
  localFiles: { label: "ملفاتي", icon: "folder_open" },
  curriculum: { label: "المنهج", icon: "school" },
  saadPlayer: { label: "Saad Player", icon: "smart_display" }
};

function visibleTabs() {
  if (isKidsMode()) return ["explore", "localFiles"];
  const tabs = [];
  const off = Boolean(state.prefs.offlineMode);
  if (!off) tabs.push("explore");
  tabs.push("quotes");
  if (state.prefs.podcast) tabs.push("podcast");
  if (state.prefs.localFiles && (isNative() || state.platform.allowWebLocalReader !== false)) tabs.push("localFiles");
  if (!off && state.platform.enableCurriculum && state.prefs.curriculum) tabs.push("curriculum");
  if (isNative() && state.prefs.saadPlayer) tabs.push("saadPlayer");
  return tabs;
}

function setOfflineMode(on) {
  state.prefs.offlineMode = Boolean(on);
  if (state.prefs.offlineMode) {
    const hasOffline = state.prefs.localFiles || (isNative() && state.prefs.saadPlayer);
    if (!hasOffline) state.prefs.localFiles = true;
    state.activeTab = state.prefs.localFiles ? "localFiles" : "saadPlayer";
  } else {
    state.activeTab = "explore";
  }
  writeJson(LS.PREFS, state.prefs);
  renderBottomNav();
  renderCurrentView();
}

function renderBottomNav() {
  const nav = document.getElementById("bottom-nav");
  const tabs = visibleTabs();
  if (!tabs.includes(state.activeTab)) state.activeTab = tabs[0];
  const kids = isKidsMode();

  nav.innerHTML = tabs.map(id => {
    const t = NAV_TABS[id];
    const lbl = kids && id === "explore" ? "مكتبة القصص" : (kids && id === "localFiles" ? "قصصي" : t.label);
    return `
      <button type="button" class="nav-item ${state.activeTab === id ? "active" : ""}" data-tab="${id}">
        <span class="ms">${t.icon}</span>
        <span>${lbl}</span>
      </button>
    `;
  }).join("");

  nav.querySelectorAll(".nav-item").forEach(btn => {
    btn.onclick = () => {
      state.activeTab = btn.dataset.tab;
      renderBottomNav();
      renderCurrentView();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
  });
}

/* ==========================================================================
   عرض الأقسام الرئيسية
   ========================================================================== */
function renderCurrentView() {
  const main = document.getElementById("main-content");
  if (state.activeTab === "explore") renderExplore(main);
  else if (state.activeTab === "quotes") renderQuotes(main);
  else if (state.activeTab === "podcast") renderPodcast(main);
  else if (state.activeTab === "localFiles") renderLocalFiles(main);
  else if (state.activeTab === "curriculum") renderCurriculum(main);
  else if (state.activeTab === "saadPlayer") renderSaadPlayer(main);
}

/* ---------- 1. الاستكشاف ---------- */
function renderExplore(container) {
  const kids = isKidsMode();
  const q = state.searchQuery.trim().toLowerCase();

  let list = state.books.filter(b => (kids ? b.isKids : true));
  if (q) {
    list = list.filter(b => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q) || b.category.toLowerCase().includes(q));
  }

  const readingList = list.filter(b => state.progress[b.id] && state.progress[b.id].page > 0);
  const shown = state.exploreFilter === "reading" ? readingList : list;

  let html = "";

  // قسم أكمل رحلتك
  if (readingList.length > 0 && !q) {
    html += `
      <div class="section-head">
        <h2 class="section-title">أكمل رحلتك</h2>
      </div>
      <div class="continue-strip">
        ${readingList.map(b => {
          const pr = state.progress[b.id];
          const pct = pr.total ? Math.min(100, Math.round((pr.page / pr.total) * 100)) : 0;
          return `
            <div class="continue-card" data-open-book="${esc(b.id)}">
              <img class="continue-cover" src="${esc(b.cover)}" alt="${esc(b.title)}" onerror="this.style.visibility='hidden'" />
              <div class="continue-meta">
                <div class="continue-title">${esc(b.title)}</div>
                <div class="continue-author">${esc(b.author)}</div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                <div class="continue-stat">${pct}% • صفحة ${pr.page}${pr.total ? ` من ${pr.total}` : ""}</div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  // شريط الفلاتر
  html += `
    <div class="filter-bar">
      <div class="filter-pills">
        <button type="button" class="chip-pill ${state.exploreFilter === "all" ? "active" : ""}" data-ef="all">
          <span>الكل</span><span class="chip-count">${list.length}</span>
        </button>
        <button type="button" class="chip-pill ${state.exploreFilter === "reading" ? "active" : ""}" data-ef="reading">
          <span>أقرأها حالياً</span><span class="chip-count">${readingList.length}</span>
        </button>
      </div>
      <div class="view-toggles">
        <button type="button" class="mini-square-btn ${state.gridMode ? "active" : ""}" id="btn-view-grid" aria-label="عرض شبكي">
          <span class="ms">grid_view</span>
        </button>
        <button type="button" class="mini-square-btn ${!state.gridMode ? "active" : ""}" id="btn-view-list" aria-label="عرض قائمة">
          <span class="ms">view_agenda</span>
        </button>
      </div>
    </div>
  `;

  if (!shown.length) {
    html += `
      <div class="empty-card">
        <span class="ms">menu_book</span>
        <h4>${kids ? "لا توجد قصص للأطفال مطابقة حالياً" : "لا توجد كتب مطابقة"}</h4>
        <p>${q ? "جرّب البحث بكلمة أخرى أو امسح مربع البحث." : "ستظهر الكتب المضافة من لوحة التحكم هنا فور نشرها."}</p>
      </div>
    `;
  } else {
    html += `<div class="books-grid ${state.gridMode ? "" : "list-mode"}">` + shown.map(b => `
      <article class="book-card" itemscope itemtype="https://schema.org/Book" data-open-book="${esc(b.id)}">
        <div class="book-cover-wrap">
          <img itemprop="image" src="${esc(b.cover)}" alt="${esc(b.title)}" loading="lazy" onerror="this.style.visibility='hidden'" />
          <span class="book-badge ${b.isPro ? "pro" : "free"}">
            ${b.isPro ? `<span class="ms">workspace_premium</span><span>Pro</span>` : `<span>مجاني</span>`}
          </span>
          ${b.rating ? `<span class="book-rating-pill"><span class="ms">star</span><span>${esc(b.rating)}</span></span>` : ""}
        </div>
        <div class="book-info">
          <h3 class="book-title" itemprop="name">${esc(b.title)}</h3>
          <div class="book-author" itemprop="author">${esc(b.author)}</div>
        </div>
      </article>
    `).join("") + `</div>`;
  }

  container.innerHTML = html;

  container.querySelectorAll("[data-ef]").forEach(b => {
    b.onclick = () => { state.exploreFilter = b.dataset.ef; renderExplore(container); };
  });
  container.querySelector("#btn-view-grid").onclick = () => { state.gridMode = true; renderExplore(container); };
  container.querySelector("#btn-view-list").onclick = () => { state.gridMode = false; renderExplore(container); };
  container.querySelectorAll("[data-open-book]").forEach(el => {
    el.onclick = () => {
      const book = state.books.find(x => x.id === el.dataset.openBook);
      if (book) openBookSheet(book);
    };
  });
}

/* ---------- نافذة تفاصيل الكتاب (منع القراءة في الويب من المصدر!) ---------- */
async function openBookSheet(book) {
  const cached = await VaultDB.get("books", book.id).catch(() => null);
  const srcMeta = getSourceMeta(state.platform.downloadSource);
  const shareLink = getShareUrl(`?book=${encodeURIComponent(book.id)}`);

  let actionButtons = "";
  if (!isNative()) {
    // في الويب: إخفاء تام لزر القراءة والتحميل، واستبداله بزر التثبيت الرسمي بالأيقونة
    actionButtons = `
      <a class="btn-primary" href="${esc(state.platform.apkUrl || "#")}" target="_blank" rel="noopener" id="web-book-install-btn">
        <span class="btn-svg">${srcMeta.svg}</span>
        <span>${srcMeta.label}</span>
      </a>
    `;
  } else {
    actionButtons = `
      <button type="button" class="btn-primary" id="btn-start-read">
        <span class="ms">menu_book</span>
        <span>${state.progress[book.id]?.page > 1 ? `متابعة القراءة (صفحة ${state.progress[book.id].page})` : "ابدأ القراءة"}</span>
      </button>
      <button type="button" class="btn-secondary" id="btn-dl-book" style="margin-top:8px;">
        <span class="ms">${cached ? "offline_pin" : "download"}</span>
        <span>${cached ? "محفوظ للقراءة بدون إنترنت" : "تحميل للقراءة أوفلاين"}</span>
      </button>
    `;
  }

  openSheet(`
    <div class="sheet-head">
      <h3>تفاصيل الكتاب</h3>
      <button type="button" class="icon-glass-btn" id="sheet-close"><span class="ms">close</span></button>
    </div>
    <div class="sheet-body">
      <div style="display:flex;gap:14px;margin-bottom:16px;">
        <img src="${esc(book.cover)}" alt="${esc(book.title)}" style="width:104px;height:148px;border-radius:16px;object-fit:cover;background:var(--bg-subtle);flex-shrink:0;box-shadow:var(--shadow-md);" />
        <div style="flex:1;min-width:0;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <span class="book-badge ${book.isPro ? "pro" : "free"}" style="position:static;">
              ${book.isPro ? `<span class="ms">workspace_premium</span><span>Pro</span>` : `<span>مجاني</span>`}
            </span>
            ${book.rating ? `<span class="book-rating-pill" style="position:static;"><span class="ms">star</span><span>${esc(book.rating)}</span></span>` : ""}
          </div>
          <h2 style="margin:0 0 6px;font-size:18px;font-weight:800;">${esc(book.title)}</h2>
          <div style="font-size:13px;color:var(--muted);margin-bottom:4px;">${esc(book.author)}</div>
          ${book.publisher ? `<div style="font-size:12px;color:var(--muted);">${esc(book.publisher)}</div>` : ""}
        </div>
      </div>

      ${book.description ? `<p style="font-size:13.5px;line-height:1.8;color:var(--ink);margin:0 0 18px;">${esc(book.description)}</p>` : ""}

      ${actionButtons}

      <button type="button" class="btn-secondary" id="btn-share-book" style="margin-top:8px;">
        <span class="ms">share</span>
        <span>مشاركة رابط الكتاب</span>
      </button>
    </div>
  `);

  document.getElementById("btn-share-book").onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: book.title, text: `${book.title} — ${book.author}`, url: shareLink });
      else { await navigator.clipboard.writeText(shareLink); toast("تم نسخ رابط الكتاب"); }
    } catch {}
  };

  const webInstallBtn = document.getElementById("web-book-install-btn");
  if (webInstallBtn && !state.platform.apkUrl) {
    webInstallBtn.onclick = (e) => { e.preventDefault(); toast("لم يتم وضع رابط التطبيق في لوحة التحكم بعد"); };
  }

  const readBtn = document.getElementById("btn-start-read");
  if (readBtn) {
    readBtn.onclick = async () => {
      closeSheet();
      if (cached?.blob) return openReaderFromBlob(book, cached.blob);
      if (!book.fileUrl) return toast("ملف هذا الكتاب غير مرفوع في قاعدة البيانات بعد");
      openReaderFromUrl(book);
    };
  }

  const dlBtn = document.getElementById("btn-dl-book");
  if (dlBtn) {
    dlBtn.onclick = async () => {
      if (cached) return toast("الكتاب محفوظ بالفعل في ملفاتك");
      if (!book.fileUrl) return toast("لا يوجد رابط ملف لهذا الكتاب");
      dlBtn.disabled = true;
      dlBtn.innerHTML = `<span class="ms">downloading</span><span>جاري التحميل...</span>`;
      try {
        const blob = await fetchBookBlobWithProxy(book.fileUrl);
        await VaultDB.put("books", { ...book, blob, isCloudCache: true, savedAt: Date.now() });
        state.localBooks = await VaultDB.getAll("books");
        toast("تم حفظ الكتاب للقراءة بدون إنترنت");
        openBookSheet(book);
      } catch (err) {
        toast("تعذر تحميل الكتاب: " + (err.message || "خطأ اتصال"));
        dlBtn.disabled = false;
      }
    };
  }
}

/* ---------- 2. الاقتباسات ---------- */
function renderQuotes(container) {
  const q = state.searchQuery.trim().toLowerCase();
  const list = q
    ? state.quotes.filter(x => (x.text || "").toLowerCase().includes(q) || (x.book || "").toLowerCase().includes(q))
    : state.quotes;

  if (!list.length) {
    container.innerHTML = `
      <div class="empty-card">
        <span class="ms">format_quote</span>
        <h4>لا توجد اقتباسات بعد</h4>
        <p>ستظهر أجمل الاقتباسات المختارة من كتب منصة «ص» هنا.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="section-head"><h2 class="section-title">الاقتباسات</h2></div>
    ${list.map((it, idx) => `
      <article class="quote-card">
        <span class="ms quote-mark">format_quote</span>
        <p class="quote-text">${esc(it.text || it.quote || "")}</p>
        <div class="quote-foot">
          <span class="quote-source">${esc(it.book || it.bookTitle || it.author || "منصة ص")}</span>
          <div class="quote-actions">
            <button type="button" class="mini-square-btn" data-copy-q="${idx}" aria-label="نسخ"><span class="ms">content_copy</span></button>
            <button type="button" class="mini-square-btn" data-share-q="${idx}" aria-label="مشاركة"><span class="ms">share</span></button>
          </div>
        </div>
      </article>
    `).join("")}
  `;

  container.querySelectorAll("[data-copy-q]").forEach(btn => {
    btn.onclick = async () => {
      const it = list[Number(btn.dataset.copyQ)];
      await navigator.clipboard.writeText(`«${it.text || it.quote}» — ${it.book || "منصة ص"}`).catch(() => {});
      toast("تم نسخ الاقتباس");
    };
  });
  container.querySelectorAll("[data-share-q]").forEach(btn => {
    btn.onclick = async () => {
      const it = list[Number(btn.dataset.shareQ)];
      const txt = `«${it.text || it.quote}»\n— ${it.book || "منصة ص"}\n${getShareUrl("")}`;
      if (navigator.share) navigator.share({ text: txt }).catch(() => {});
      else { await navigator.clipboard.writeText(txt).catch(() => {}); toast("تم نسخ الاقتباس للمشاركة"); }
    };
  });
}

/* ---------- 3. البودكاست (بطاقة تفتح الصفحة + تنزيل حي + حفظ الموضع) ---------- */
function renderPodcast(container) {
  const activeDlIds = Object.keys(state.activeDownloads);
  const dlCount = state.downloadedEpisodes.length + activeDlIds.length;

  let html = `
    <div class="section-head"><h2 class="section-title">البودكاست</h2></div>
    <div class="seg-tabs">
      <button type="button" class="seg-btn ${state.podcastSubTab === "episodes" ? "active" : ""}" data-ps="episodes">
        <span class="ms">podcasts</span><span>الحلقات</span>
      </button>
      <button type="button" class="seg-btn ${state.podcastSubTab === "downloads" ? "active" : ""}" data-ps="downloads">
        <span class="ms">download_done</span><span>التنزيلات (${dlCount})</span>
      </button>
    </div>
  `;

  if (state.podcastSubTab === "episodes") {
    if (!state.episodes.length) {
      html += `<div class="empty-card"><span class="ms">podcasts</span><h4>لا توجد حلقات بودكاست حالياً</h4><p>أضف حلقات البودكاست من لوحة التحكم لتظهر هنا.</p></div>`;
    } else {
      html += state.episodes.map(ep => {
        const savedPos = state.podcastPos[ep.id] || 0;
        const isDl = state.downloadedEpisodes.some(d => d.id === ep.id);
        const activeDl = state.activeDownloads[ep.id];
        return `
          <div class="episode-card" data-open-ep="${esc(ep.id)}">
            <img class="episode-art" src="${esc(ep.cover)}" alt="" onerror="this.style.visibility='hidden'" />
            <div class="episode-body">
              <div class="episode-title">${esc(ep.title)}</div>
              <div class="episode-sub">${esc(ep.show)}${savedPos > 5 ? ` • توقفت عند ${fmtTime(savedPos)}` : ""}</div>
              ${activeDl ? `<div class="progress-track"><div class="progress-fill" style="width:${activeDl.pct}%"></div></div>` : ""}
            </div>
            <div class="episode-actions">
              <button type="button" class="mini-square-btn" data-dl-ep="${esc(ep.id)}" aria-label="تحميل">
                <span class="ms">${isDl ? "offline_pin" : (activeDl ? "downloading" : "download")}</span>
              </button>
              <button type="button" class="mini-square-btn active" data-play-ep="${esc(ep.id)}" aria-label="تشغيل">
                <span class="ms">play_arrow</span>
              </button>
            </div>
          </div>
        `;
      }).join("");
    }
  } else {
    // تبويب التنزيلات الحي
    if (!dlCount) {
      html += `<div class="empty-card"><span class="ms">download_for_offline</span><h4>لا توجد حلقات محمّلة</h4><p>اضغط على زر التحميل بجانب أي حلقة لتسمعها بدون إنترنت.</p></div>`;
    } else {
      activeDlIds.forEach(id => {
        const d = state.activeDownloads[id];
        html += `
          <div class="episode-card">
            <div class="media-icon-box"><span class="ms">downloading</span></div>
            <div class="episode-body">
              <div class="episode-title">${esc(d.title)}</div>
              <div class="episode-sub">جاري التحميل ${d.pct}%</div>
              <div class="progress-track"><div class="progress-fill" style="width:${d.pct}%"></div></div>
            </div>
          </div>
        `;
      });
      state.downloadedEpisodes.forEach(ep => {
        const savedPos = state.podcastPos[ep.id] || 0;
        html += `
          <div class="episode-card" data-open-ep="${esc(ep.id)}">
            <img class="episode-art" src="${esc(ep.cover)}" alt="" onerror="this.style.visibility='hidden'" />
            <div class="episode-body">
              <div class="episode-title">${esc(ep.title)}</div>
              <div class="episode-sub">محمّل أوفلاين${savedPos > 5 ? ` • ${fmtTime(savedPos)}` : ""}</div>
            </div>
            <div class="episode-actions">
              <button type="button" class="mini-square-btn" data-del-ep="${esc(ep.id)}" aria-label="حذف"><span class="ms">delete</span></button>
              <button type="button" class="mini-square-btn active" data-play-ep="${esc(ep.id)}" aria-label="تشغيل"><span class="ms">play_arrow</span></button>
            </div>
          </div>
        `;
      });
    }
  }

  container.innerHTML = html;

  container.querySelectorAll("[data-ps]").forEach(b => {
    b.onclick = () => { state.podcastSubTab = b.dataset.ps; renderPodcast(container); };
  });
  container.querySelectorAll("[data-play-ep]").forEach(b => {
    b.onclick = (e) => {
      e.stopPropagation();
      const ep = state.episodes.find(x => x.id === b.dataset.playEp) || state.downloadedEpisodes.find(x => x.id === b.dataset.playEp);
      if (ep) playPodcastEpisode(ep);
    };
  });
  container.querySelectorAll("[data-dl-ep]").forEach(b => {
    b.onclick = (e) => {
      e.stopPropagation();
      const ep = state.episodes.find(x => x.id === b.dataset.dlEp);
      if (ep) downloadEpisode(ep);
    };
  });
  container.querySelectorAll("[data-del-ep]").forEach(b => {
    b.onclick = async (e) => {
      e.stopPropagation();
      await VaultDB.remove("episodes", b.dataset.delEp);
      state.downloadedEpisodes = await VaultDB.getAll("episodes");
      renderPodcast(container);
      toast("تم حذف الحلقة من التنزيلات");
    };
  });
  container.querySelectorAll("[data-open-ep]").forEach(card => {
    card.onclick = () => {
      const ep = state.episodes.find(x => x.id === card.dataset.openEp) || state.downloadedEpisodes.find(x => x.id === card.dataset.openEp);
      if (ep) openEpisodeSheet(ep);
    };
  });
}

function openEpisodeSheet(ep) {
  const isDl = state.downloadedEpisodes.some(d => d.id === ep.id);
  const pos = state.podcastPos[ep.id] || 0;
  openSheet(`
    <div class="sheet-head">
      <h3>صفحة الحلقة</h3>
      <button type="button" class="icon-glass-btn" id="sheet-close"><span class="ms">close</span></button>
    </div>
    <div class="sheet-body" style="text-align:center;">
      <img src="${esc(ep.cover)}" alt="" style="width:148px;height:148px;border-radius:22px;object-fit:cover;background:var(--bg-subtle);margin-bottom:14px;box-shadow:var(--shadow-md);" onerror="this.style.visibility='hidden'" />
      <h2 style="margin:0 0 6px;font-size:18px;font-weight:800;">${esc(ep.title)}</h2>
      <div style="font-size:13px;color:var(--muted);margin-bottom:14px;">${esc(ep.show)}${pos > 5 ? ` • توقفت عند ${fmtTime(pos)}` : ""}</div>
      <p style="font-size:13.5px;line-height:1.8;color:var(--ink);text-align:right;margin:0 0 20px;">${esc(ep.description || "استمع للحلقة مع حفظ تلقائي لموضع التوقف.")}</p>
      <button type="button" class="btn-primary" id="ep-sheet-play">
        <span class="ms">play_arrow</span>
        <span>${pos > 5 ? `استئناف من ${fmtTime(pos)}` : "تشغيل الحلقة"}</span>
      </button>
      <button type="button" class="btn-secondary" id="ep-sheet-dl" style="margin-top:8px;">
        <span class="ms">${isDl ? "offline_pin" : "download"}</span>
        <span>${isDl ? "محمّلة للاستماع أوفلاين" : "تحميل الحلقة"}</span>
      </button>
    </div>
  `);
  document.getElementById("ep-sheet-play").onclick = () => { closeSheet(); playPodcastEpisode(ep); };
  document.getElementById("ep-sheet-dl").onclick = () => { closeSheet(); downloadEpisode(ep); };
}

async function downloadEpisode(ep) {
  if (state.downloadedEpisodes.some(d => d.id === ep.id)) return toast("الحلقة محمّلة بالفعل");
  if (!ep.audioUrl) return toast("لا يوجد رابط صوتي لهذه الحلقة");

  state.activeDownloads[ep.id] = { title: ep.title, pct: 1 };
  state.podcastSubTab = "downloads";
  if (state.activeTab === "podcast") renderCurrentView();

  try {
    const bridge = (state.platform.bridgeUrl || "").replace(/\/+$/, "");
    let res;
    try { res = await fetch(ep.audioUrl); } catch {
      if (bridge) res = await fetch(`${bridge}/proxy?url=${encodeURIComponent(ep.audioUrl)}`);
    }
    if (!res || !res.ok) throw new Error("فشل الاتصال بالملف الصوتي");

    const total = Number(res.headers.get("content-length") || 0);
    const reader = res.body?.getReader();
    const chunks = [];
    let loaded = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        state.activeDownloads[ep.id].pct = total ? Math.min(99, Math.round((loaded / total) * 100)) : 55;
        if (state.activeTab === "podcast" && state.podcastSubTab === "downloads") renderCurrentView();
      }
    }
    const blob = reader ? new Blob(chunks, { type: "audio/mpeg" }) : await res.blob();
    await VaultDB.put("episodes", { ...ep, blob, savedAt: Date.now() });
    delete state.activeDownloads[ep.id];
    state.downloadedEpisodes = await VaultDB.getAll("episodes");
    toast("اكتمل تحميل الحلقة بنجاح");
    if (state.activeTab === "podcast") renderCurrentView();
  } catch (err) {
    delete state.activeDownloads[ep.id];
    toast("فشل التحميل: " + (err.message || "خطأ"));
    if (state.activeTab === "podcast") renderCurrentView();
  }
}

async function playPodcastEpisode(ep) {
  const audio = document.getElementById("saad-audio-el");
  const savedRecord = await VaultDB.get("episodes", ep.id).catch(() => null);
  const src = savedRecord?.blob ? URL.createObjectURL(savedRecord.blob) : ep.audioUrl;
  if (!src) return toast("ملف الحلقة غير متاح");

  // استرجاع آخر ثانية من الأندرويد ثم من localStorage
  let resumeSec = state.podcastPos[ep.id] || 0;
  if (window.Capacitor?.Plugins?.SaadPlayer?.getPlaybackPosition) {
    try {
      const r = await window.Capacitor.Plugins.SaadPlayer.getPlaybackPosition({ key: "pod_" + ep.id });
      if (r?.position > resumeSec) resumeSec = r.position;
    } catch {}
  }

  state.currentAudio = ep;
  audio.src = src;
  audio.onloadedmetadata = () => {
    if (resumeSec > 3 && resumeSec < (audio.duration || Infinity) - 4) {
      audio.currentTime = resumeSec;
    }
  };
  audio.play().catch(() => toast("اضغط تشغيل لبدء الصوت"));

  const bar = document.getElementById("mini-audio-bar");
  bar.classList.remove("hidden");
  document.getElementById("mini-audio-cover").src = ep.cover || "";
  document.getElementById("mini-audio-title").textContent = ep.title;
  document.getElementById("mini-audio-icon").textContent = "pause";
}

function initAudioListeners() {
  const audio = document.getElementById("saad-audio-el");
  const icon = document.getElementById("mini-audio-icon");
  const timeEl = document.getElementById("mini-audio-time");
  const fill = document.getElementById("mini-audio-progress-fill");

  const persistPos = () => {
    if (!state.currentAudio || !audio.currentTime || audio.currentTime < 2) return;
    const sec = Math.floor(audio.currentTime);
    state.podcastPos[state.currentAudio.id] = sec;
    writeJson(LS.PODCAST_POS, state.podcastPos);
    if (window.Capacitor?.Plugins?.SaadPlayer?.savePlaybackPosition) {
      window.Capacitor.Plugins.SaadPlayer.savePlaybackPosition({ key: "pod_" + state.currentAudio.id, position: sec }).catch(() => {});
    }
  };

  setInterval(() => { if (!audio.paused) persistPos(); }, 3000);
  audio.addEventListener("pause", persistPos);
  window.addEventListener("pagehide", persistPos);

  audio.addEventListener("timeupdate", () => {
    const dur = audio.duration || 0;
    timeEl.textContent = `${fmtTime(audio.currentTime)}${dur ? ` / ${fmtTime(dur)}` : ""}`;
    fill.style.width = dur ? `${Math.min(100, (audio.currentTime / dur) * 100)}%` : "0%";
  });
  audio.addEventListener("play", () => { icon.textContent = "pause"; });
  audio.addEventListener("pause", () => { icon.textContent = "play_arrow"; });

  document.getElementById("mini-audio-toggle").onclick = () => audio.paused ? audio.play() : audio.pause();
  document.getElementById("mini-audio-back15").onclick = () => { audio.currentTime = Math.max(0, audio.currentTime - 15); };
  document.getElementById("mini-audio-close").onclick = () => {
    persistPos();
    audio.pause();
    document.getElementById("mini-audio-bar").classList.add("hidden");
  };
  document.getElementById("mini-audio-expand").onclick = () => {
    if (state.currentAudio) openEpisodeSheet(state.currentAudio);
  };
}

/* ---------- 4. ملفاتي (الرف الأوفلاين الموحد: كتب محمّلة + ملفات الجهاز PDF/EPUB) ---------- */
function renderLocalFiles(container) {
  const kids = isKidsMode();
  container.innerHTML = `
    <div class="section-head">
      <h2 class="section-title">${kids ? "قصصي المحفوظة" : "ملفاتي ومكتبتي الأوفلاين"}</h2>
      ${!kids ? `<button type="button" class="chip-pill active" id="btn-import-local"><span class="ms">upload_file</span><span>استيراد ملف</span></button>` : ""}
    </div>
    ${!state.localBooks.length ? `
      <div class="empty-card">
        <span class="ms">folder_open</span>
        <h4>لا توجد ملفات محفوظة بعد</h4>
        <p>${kids ? "ستظهر القصص المحمّلة للقراءة بدون إنترنت هنا." : "استورد ملفات PDF أو EPUB من جهازك، أو حمّل كتباً من المنصة لتقرأها بدون إنترنت."}</p>
      </div>
    ` : `<div class="books-grid">` + state.localBooks.map(b => `
      <article class="book-card" data-open-local="${esc(b.id)}">
        <div class="book-cover-wrap" style="display:flex;align-items:center;justify-content:center;background:var(--navy-soft);color:var(--navy);">
          ${b.cover ? `<img src="${esc(b.cover)}" alt="" />` : `<span class="ms" style="font-size:42px;">description</span>`}
          <span class="book-badge free">${esc((b.format || "PDF").toUpperCase())}</span>
        </div>
        <div class="book-info">
          <h3 class="book-title">${esc(b.title)}</h3>
          <div class="book-author">${b.isCloudCache ? "محمّل من ص" : "ملف من جهازك"}</div>
        </div>
      </article>
    `).join("") + `</div>`}
  `;

  const imp = container.querySelector("#btn-import-local");
  if (imp) imp.onclick = () => document.getElementById("local-book-input").click();

  container.querySelectorAll("[data-open-local]").forEach(el => {
    el.onclick = async () => {
      const rec = await VaultDB.get("books", el.dataset.openLocal);
      if (rec?.blob) openReaderFromBlob(rec, rec.blob);
      else toast("تعذر فتح الملف المحلي");
    };
  });
}

/* ---------- 5. المنهج الدراسي ---------- */
function renderCurriculum(container) {
  const list = state.curriculum.length ? state.curriculum : state.books.filter(b => b.isCurriculum);
  container.innerHTML = `
    <div class="section-head"><h2 class="section-title">المنهج الدراسي</h2></div>
    ${!list.length ? `<div class="empty-card"><span class="ms">school</span><h4>لا توجد مقررات مضافة بعد</h4><p>ستظهر الكتب والمناهج الدراسية المفعّلة من لوحة التحكم هنا.</p></div>`
      : `<div class="books-grid">` + list.map(b => `
        <article class="book-card" data-open-book="${esc(b.id)}">
          <div class="book-cover-wrap"><img src="${esc(b.cover)}" alt="" /></div>
          <div class="book-info"><h3 class="book-title">${esc(b.title)}</h3><div class="book-author">${esc(b.author)}</div></div>
        </article>
      `).join("") + `</div>`}
  `;
  container.querySelectorAll("[data-open-book]").forEach(el => {
    el.onclick = () => {
      const b = list.find(x => x.id === el.dataset.openBook);
      if (b) openBookSheet(b);
    };
  });
}

/* ---------- 6. Saad Player (أندرويد فقط — آخر 5 فيديوهات + مجلدات + صوتيات وقوائم) ---------- */
async function renderSaadPlayer(container) {
  const plugin = window.Capacitor?.Plugins?.SaadPlayer;
  if (plugin?.listMedia && !state.mediaFolders.loaded) {
    try {
      const res = await plugin.listMedia();
      state.mediaFolders = { video: res.videoFolders || [], audio: res.audioFolders || [], loaded: true };
    } catch {}
  }

  const recents = readArray(LS.RECENT_VIDEOS, []).slice(0, 5);
  const playlists = readArray(LS.PLAYLISTS, []);

  let html = `
    <div class="section-head">
      <h2 class="section-title">Saad Player</h2>
      <button type="button" class="mini-square-btn" id="btn-player-refresh" aria-label="تحديث"><span class="ms">refresh</span></button>
    </div>
    <div class="seg-tabs">
      <button type="button" class="seg-btn ${state.playerSubTab === "video" ? "active" : ""}" data-psub="video">
        <span class="ms">movie</span><span>فيديو</span>
      </button>
      <button type="button" class="seg-btn ${state.playerSubTab === "audio" ? "active" : ""}" data-psub="audio">
        <span class="ms">library_music</span><span>أصوات وقوائم</span>
      </button>
    </div>
  `;

  if (state.playerSubTab === "video") {
    if (recents.length > 0) {
      const hero = recents[0];
      const pct = hero.duration ? Math.min(100, Math.round((hero.position / hero.duration) * 100)) : 0;
      html += `
        <div class="section-head"><h3 class="section-title" style="font-size:15px;">متابعة المشاهدة</h3></div>
        <div class="player-hero-card" data-play-rec="0">
          <div class="player-hero-thumb"><span class="ms" style="font-size:32px;">play_circle</span></div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(hero.title)}</div>
            <div style="font-size:11.5px;opacity:0.82;margin:4px 0 8px;">${fmtTime(hero.position)} / ${fmtTime(hero.duration)}</div>
            <div class="progress-track" style="background:rgba(255,255,255,0.2);"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>
        </div>
      `;
      if (recents.length > 1) {
        html += `<div class="recent-videos-strip">` + recents.slice(1).map((v, i) => {
          const p = v.duration ? Math.min(100, Math.round((v.position / v.duration) * 100)) : 0;
          return `
            <div class="recent-vid-card" data-play-rec="${i + 1}">
              <div class="recent-vid-thumb"><span class="ms" style="font-size:28px;">smart_display</span></div>
              <div class="progress-track" style="border-radius:0;margin:0;"><div class="progress-fill" style="width:${p}%"></div></div>
              <div class="recent-vid-body">
                <div class="recent-vid-title">${esc(v.title)}</div>
                <div class="recent-vid-time">${fmtTime(v.position)}</div>
              </div>
            </div>
          `;
        }).join("") + `</div>`;
      }
    }

    html += `<div class="section-head"><h3 class="section-title" style="font-size:15px;">مجلدات الفيديو</h3></div>`;
    if (!state.mediaFolders.video.length) {
      html += `
        <div class="empty-card">
          <span class="ms">video_library</span>
          <h4>منح صلاحية الوصول للوسائط</h4>
          <p>اسمح لتطبيق ص بقراءة مجلدات الفيديو على جهازك لتشغيلها بأدوات كاملة بدون إعلانات.</p>
          <button type="button" class="btn-primary" id="btn-grant-media"><span class="ms">folder_open</span><span>منح الصلاحية الآن</span></button>
        </div>
      `;
    } else {
      html += state.mediaFolders.video.map((f, idx) => `
        <div class="media-row-card" data-vfolder="${idx}">
          <div class="media-icon-box"><span class="ms">folder</span></div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:14px;font-weight:800;">${esc(f.name)}</div>
            <div style="font-size:12px;color:var(--muted);">${(f.items || []).length} فيديو</div>
          </div>
          <span class="ms" style="color:var(--muted);">chevron_left</span>
        </div>
      `).join("");
    }
  } else {
    html += `
      <div class="section-head">
        <h3 class="section-title" style="font-size:15px;">قوائم التشغيل المخصصة</h3>
        <button type="button" class="chip-pill active" id="btn-new-playlist"><span class="ms">playlist_add</span><span>قائمة جديدة</span></button>
      </div>
      ${playlists.length ? playlists.map((pl, idx) => `
        <div class="media-row-card" data-pl="${idx}">
          <div class="media-icon-box"><span class="ms">queue_music</span></div>
          <div style="flex:1;"><div style="font-size:14px;font-weight:800;">${esc(pl.name)}</div><div style="font-size:12px;color:var(--muted);">${(pl.items || []).length} مقطع صوتي</div></div>
        </div>
      `).join("") : `<div class="empty-card" style="padding:18px;margin-bottom:14px;"><p style="margin:0;">أنشئ قوائمك الخاصة (قرآن كريم، محاضرات، صوتيات).</p></div>`}

      <div class="section-head"><h3 class="section-title" style="font-size:15px;">مجلدات الصوتيات</h3></div>
      ${state.mediaFolders.audio.length ? state.mediaFolders.audio.map((f, idx) => `
        <div class="media-row-card" data-afolder="${idx}">
          <div class="media-icon-box"><span class="ms">audio_file</span></div>
          <div style="flex:1;"><div style="font-size:14px;font-weight:800;">${esc(f.name)}</div><div style="font-size:12px;color:var(--muted);">${(f.items || []).length} ملف صوتي</div></div>
          <span class="ms" style="color:var(--muted);">chevron_left</span>
        </div>
      `).join("") : `<div class="empty-card" style="padding:18px;"><p style="margin:0;">اضغط تحديث بعد منح صلاحية الوسائط لعرض الصوتيات.</p></div>`}
    `;
  }

  container.innerHTML = html;

  container.querySelectorAll("[data-psub]").forEach(b => {
    b.onclick = () => { state.playerSubTab = b.dataset.psub; renderSaadPlayer(container); };
  });
  container.querySelector("#btn-player-refresh").onclick = () => { state.mediaFolders.loaded = false; renderSaadPlayer(container); };
  const grant = container.querySelector("#btn-grant-media");
  if (grant) grant.onclick = async () => {
    if (plugin?.requestPermissions) {
      await plugin.requestPermissions();
      state.mediaFolders.loaded = false;
      renderSaadPlayer(container);
    }
  };
  const newPl = container.querySelector("#btn-new-playlist");
  if (newPl) newPl.onclick = () => {
    const name = prompt("اسم قائمة التشغيل الجديدة:");
    if (!name || !name.trim()) return;
    playlists.push({ id: "pl_" + Date.now(), name: name.trim(), items: [] });
    writeJson(LS.PLAYLISTS, playlists);
    renderSaadPlayer(container);
  };
  container.querySelectorAll("[data-play-rec]").forEach(el => {
    el.onclick = () => {
      const item = recents[Number(el.dataset.playRec)];
      if (!item) return;
      const folder = state.mediaFolders.video.find(f => f.name === item.folder);
      launchNativeVideo(item, folder?.items || [item]);
    };
  });
  container.querySelectorAll("[data-vfolder]").forEach(el => {
    el.onclick = () => renderMediaFolderItems(container, state.mediaFolders.video[Number(el.dataset.vfolder)], "video");
  });
  container.querySelectorAll("[data-afolder]").forEach(el => {
    el.onclick = () => renderMediaFolderItems(container, state.mediaFolders.audio[Number(el.dataset.afolder)], "audio");
  });
}

function renderMediaFolderItems(container, folder, kind) {
  const items = folder?.items || [];
  container.innerHTML = `
    <div class="section-head">
      <div style="display:flex;align-items:center;gap:8px;">
        <button type="button" class="mini-square-btn" id="btn-back-media"><span class="ms">arrow_forward</span></button>
        <h2 class="section-title">${esc(folder.name)}</h2>
      </div>
      <span class="section-sub">${items.length} ملف</span>
    </div>
    ${items.map((it, idx) => `
      <div class="media-row-card" data-mitem="${idx}">
        <div class="media-icon-box"><span class="ms">${kind === "video" ? "smart_display" : "music_note"}</span></div>
        <div style="flex:1;min-width:0;">
          <div style="font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(it.title)}</div>
          <div style="font-size:11.5px;color:var(--muted);">${it.position > 2 ? `${fmtTime(it.position)} / ` : ""}${fmtTime(it.duration)}</div>
        </div>
      </div>
    `).join("")}
  `;
  container.querySelector("#btn-back-media").onclick = () => renderSaadPlayer(container);
  container.querySelectorAll("[data-mitem]").forEach(el => {
    el.onclick = () => {
      const item = items[Number(el.dataset.mitem)];
      if (kind === "video") launchNativeVideo(item, items);
      else window.Capacitor?.Plugins?.SaadPlayer?.playAudio({ uri: item.uri, title: item.title, playlist: items });
    };
  });
}

async function launchNativeVideo(item, playlist) {
  const plugin = window.Capacitor?.Plugins?.SaadPlayer;
  if (!plugin?.playVideo) return toast("المشغل الأصلي متاح في تطبيق أندرويد");
  const res = await plugin.playVideo({ uri: item.uri, title: item.title, folder: item.folder || "", playlist });
  if (res && typeof res.position === "number") {
    let list = readArray(LS.RECENT_VIDEOS, []).filter(v => v.uri !== (res.uri || item.uri));
    list.unshift({
      uri: res.uri || item.uri,
      title: res.title || item.title,
      folder: res.folder || item.folder || "",
      position: res.position,
      duration: res.duration || item.duration || 0,
      updatedAt: Date.now()
    });
    writeJson(LS.RECENT_VIDEOS, list.slice(0, 5));
    state.mediaFolders.loaded = false;
    renderCurrentView();
  }
}

/* ==========================================================================
   قارئ الكتب الاحترافي (PDF.js عبر CORS Proxy + حفظ التقدم تلقائياً)
   ========================================================================== */
async function fetchBookBlobWithProxy(url) {
  const bridge = (state.platform.bridgeUrl || "").replace(/\/+$/, "");
  try {
    const r = await fetch(url);
    if (r.ok) return await r.blob();
  } catch {}
  if (bridge) {
    const r2 = await fetch(`${bridge}/proxy?url=${encodeURIComponent(url)}`);
    if (r2.ok) return await r2.blob();
  }
  throw new Error("تعذر الوصول لملف الكتاب من الخادم");
}

let pdfJsLoaded = null;
async function ensurePdfJs() {
  if (pdfJsLoaded) return pdfJsLoaded;
  const mod = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs");
  mod.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs";
  pdfJsLoaded = mod;
  return mod;
}

const readerState = { book: null, pdf: null, page: 1, total: 1, scale: 1.35, themeIdx: 0 };

async function openReaderFromUrl(book) {
  const overlay = document.getElementById("reader-overlay");
  overlay.classList.remove("hidden");
  document.getElementById("reader-book-title").textContent = book.title;
  document.getElementById("reader-page-info").textContent = "جاري تجهيز الكتاب...";
  document.getElementById("reader-stage").innerHTML = `<div style="margin:auto;color:var(--muted);">جاري تحميل الصفحات...</div>`;

  try {
    const blob = await fetchBookBlobWithProxy(book.fileUrl);
    openReaderFromBlob(book, blob);
  } catch (err) {
    toast(err.message || "تعذر فتح الكتاب");
    overlay.classList.add("hidden");
  }
}

async function openReaderFromBlob(book, blob) {
  const overlay = document.getElementById("reader-overlay");
  overlay.classList.remove("hidden");
  document.getElementById("reader-book-title").textContent = book.title;
  readerState.book = book;

  try {
    const pdfjs = await ensurePdfJs();
    const buf = await blob.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    readerState.pdf = pdf;
    readerState.total = pdf.numPages;
    readerState.page = Math.max(1, Math.min(pdf.numPages, state.progress[book.id]?.page || 1));

    const slider = document.getElementById("reader-slider");
    slider.min = 1;
    slider.max = pdf.numPages;
    slider.value = readerState.page;
    await renderReaderPage(readerState.page);
  } catch (err) {
    document.getElementById("reader-stage").innerHTML = `<div class="empty-card" style="margin:auto;"><span class="ms">error</span><h4>تعذر عرض الملف</h4><p>${esc(err.message || "تأكد من سلامة ملف PDF")}</p></div>`;
  }
}

async function renderReaderPage(num) {
  if (!readerState.pdf) return;
  readerState.page = Math.max(1, Math.min(readerState.total, num));
  const page = await readerState.pdf.getPage(readerState.page);
  const viewport = page.getViewport({ scale: readerState.scale });
  const stage = document.getElementById("reader-stage");
  stage.innerHTML = "";
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  stage.appendChild(canvas);
  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;

  document.getElementById("reader-page-info").textContent = `صفحة ${readerState.page} من ${readerState.total}`;
  document.getElementById("reader-slider").value = readerState.page;

  state.progress[readerState.book.id] = { page: readerState.page, total: readerState.total, updatedAt: Date.now() };
  writeJson(LS.PROGRESS, state.progress);
  if (isKidsMode() && readerState.page % 3 === 0) addKidsStars(1);
}

function initReaderControls() {
  const overlay = document.getElementById("reader-overlay");
  document.getElementById("reader-close-btn").onclick = () => {
    overlay.classList.add("hidden");
    readerState.pdf = null;
    syncUserCloud();
    renderCurrentView();
  };
  document.getElementById("reader-prev-btn").onclick = () => renderReaderPage(readerState.page - 1);
  document.getElementById("reader-next-btn").onclick = () => renderReaderPage(readerState.page + 1);
  document.getElementById("reader-slider").onchange = (e) => renderReaderPage(Number(e.target.value));
  document.getElementById("reader-zoom-in").onclick = () => { readerState.scale = Math.min(2.6, readerState.scale + 0.2); renderReaderPage(readerState.page); };
  document.getElementById("reader-zoom-out").onclick = () => { readerState.scale = Math.max(0.8, readerState.scale - 0.2); renderReaderPage(readerState.page); };
  document.getElementById("reader-theme-btn").onclick = () => {
    readerState.themeIdx = (readerState.themeIdx + 1) % 3;
    overlay.classList.remove("r-dark", "r-white");
    if (readerState.themeIdx === 1) overlay.classList.add("r-dark");
    if (readerState.themeIdx === 2) overlay.classList.add("r-white");
  };
}

/* ==========================================================================
   صفحة الحساب والإعدادات العالمية (نظيفة، زجاجية، صفر إيموجي)
   ========================================================================== */
function openSheet(html) {
  const overlay = document.getElementById("sheet-overlay");
  const card = document.getElementById("sheet-card");
  card.innerHTML = html;
  overlay.classList.remove("hidden");
  const closeBtn = card.querySelector("#sheet-close");
  if (closeBtn) closeBtn.onclick = closeSheet;
}

function closeSheet() {
  document.getElementById("sheet-overlay").classList.add("hidden");
}

function openSettingsSheet() {
  const maxProfiles = state.isPro ? 5 : 2;
  const canAdd = state.profiles.length < maxProfiles;
  const pinSet = Boolean(localStorage.getItem(LS.MAIN_PIN));
  const darkOn = document.body.classList.contains("theme-dark");
  const logoSrc = localStorage.getItem(LS.LOGO_DATA) || state.platform.logoUrl || "";

  openSheet(`
    <div class="sheet-head">
      <h3>الحساب والإعدادات</h3>
      <button type="button" class="icon-glass-btn" id="sheet-close"><span class="ms">close</span></button>
    </div>
    <div class="sheet-body">
      <!-- بطاقة الحساب -->
      <div class="settings-group" style="margin-bottom:14px;">
        <div class="settings-row clickable" id="btn-auth-row">
          <div class="settings-row-lead"><span class="ms">${state.user ? "verified_user" : "login"}</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">${state.user ? esc(state.user.displayName || state.user.email) : "تسجيل الدخول بحساب Google"}</div>
            <div class="settings-row-sub">${state.user ? (state.isPro ? "عضوية Pro مفعّلة" : "حساب قياسي • اضغط لتسجيل الخروج") : "لمزامنة تقدم القراءة والملفات الشخصية عبر أجهزتك"}</div>
          </div>
          <span class="ms" style="color:var(--muted);">chevron_left</span>
        </div>
      </div>

      <!-- الملفات الشخصية -->
      <div class="settings-group-label">الملفات الشخصية (${state.profiles.length} / ${maxProfiles})</div>
      <div class="profiles-strip">
        ${state.profiles.map(p => `
          <div class="profile-tile ${p.id === state.activeProfileId ? "active" : ""}" data-sw-prof="${esc(p.id)}">
            <div class="profile-avatar" style="background:${esc(p.color || "#1B355C")};">
              ${p.type === "kids" ? `<span class="ms">child_care</span>` : esc(p.name.charAt(0))}
            </div>
            <div class="profile-name">${esc(p.name)}</div>
            <div class="profile-tag">
              ${p.id === "main" ? (pinSet ? `<span class="ms">lock</span><span>محمي</span>` : "رئيسي") : (p.type === "kids" ? "أطفال" : "إضافي")}
            </div>
          </div>
        `).join("")}
        <div class="profile-tile add-tile" id="btn-add-prof">
          <div class="profile-avatar" style="background:var(--navy-soft);color:var(--navy);"><span class="ms">add</span></div>
          <div class="profile-name">${canAdd ? "ملف جديد" : "ترقية Pro"}</div>
          <div class="profile-tag">${canAdd ? "مجاني" : "حتى 5 ملفات"}</div>
        </div>
      </div>

      <!-- تخصيص الشريط السفلي والوحدات -->
      <div class="settings-group-label">تخصيص الشريط السفلي والأدوات</div>
      <div class="settings-group">
        <div class="settings-row">
          <div class="settings-row-lead"><span class="ms">wifi_off</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">وضع عدم الاتصال (الأوفلاين)</div>
            <div class="settings-row-sub">يُخفي الاستكشاف ويُظهر ملفاتك وأدواتك المحلية تلقائياً</div>
          </div>
          <label class="switch"><input type="checkbox" id="t-offline" ${state.prefs.offlineMode ? "checked" : ""}><span class="switch-track"></span></label>
        </div>

        <div class="settings-row">
          <div class="settings-row-lead"><span class="ms">podcasts</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">قسم البودكاست</div>
            <div class="settings-row-sub">الحلقات الصوتية والتحميل للاستماع بدون إنترنت</div>
          </div>
          <label class="switch"><input type="checkbox" id="t-podcast" ${state.prefs.podcast ? "checked" : ""}><span class="switch-track"></span></label>
        </div>

        ${(isNative() || state.platform.allowWebLocalReader !== false) ? `
        <div class="settings-row">
          <div class="settings-row-lead"><span class="ms">folder_open</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">قراءة ملفات الجهاز (PDF / EPUB)</div>
            <div class="settings-row-sub">استيراد ملفاتك الخاصة وقراءتها داخل قارئ «ص»</div>
          </div>
          <label class="switch"><input type="checkbox" id="t-local" ${state.prefs.localFiles ? "checked" : ""}><span class="switch-track"></span></label>
        </div>` : ""}

        ${isNative() ? `
        <div class="settings-row">
          <div class="settings-row-lead"><span class="ms">smart_display</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">مشغل الوسائط (Saad Player)</div>
            <div class="settings-row-sub">مشغل فيديو وصوتيات احترافي لملفات جهازك بدون إعلانات</div>
          </div>
          <label class="switch"><input type="checkbox" id="t-player" ${state.prefs.saadPlayer ? "checked" : ""}><span class="switch-track"></span></label>
        </div>` : ""}

        ${state.platform.enableCurriculum ? `
        <div class="settings-row">
          <div class="settings-row-lead"><span class="ms">school</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">المنهج الدراسي</div>
            <div class="settings-row-sub">إظهار تبويب الكتب والمقررات الدراسية</div>
          </div>
          <label class="switch"><input type="checkbox" id="t-curriculum" ${state.prefs.curriculum ? "checked" : ""}><span class="switch-track"></span></label>
        </div>` : ""}
      </div>

      <!-- المظهر والأمان -->
      <div class="settings-group-label">المظهر والأمان</div>
      <div class="settings-group">
        <div class="settings-row">
          <div class="settings-row-lead"><span class="ms">dark_mode</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">الوضع الداكن</div>
            <div class="settings-row-sub">مريح للعين في الإضاءة المنخفضة</div>
          </div>
          <label class="switch"><input type="checkbox" id="t-dark" ${darkOn ? "checked" : ""}><span class="switch-track"></span></label>
        </div>

        <div class="settings-row clickable" id="btn-pin-manage">
          <div class="settings-row-lead"><span class="ms">lock</span></div>
          <div class="settings-row-text">
            <div class="settings-row-title">${pinSet ? "تغيير أو إزالة رمز الملف الرئيسي" : "قفل الملف الرئيسي برمز PIN (4 أرقام)"}</div>
            <div class="settings-row-sub">${pinSet ? "الملف الرئيسي ووضع ولي الأمر محميان برمز سري" : "يحمي كتبك وإعداداتك ويقفل الخروج من وضع الأطفال"}</div>
          </div>
          <span class="ms" style="color:var(--muted);">chevron_left</span>
        </div>
      </div>

      <!-- عن منصة ص -->
      <div class="settings-group-label">عن منصة «ص»</div>
      <div class="settings-group">
        <div class="settings-row">
          ${logoSrc ? `<img src="${esc(logoSrc)}" style="width:38px;height:38px;border-radius:10px;object-fit:contain;" />` : `<div class="settings-row-lead"><span class="ms">auto_stories</span></div>`}
          <div class="settings-row-text">
            <div class="settings-row-title">${esc(state.platform.tagline)}</div>
            <div class="settings-row-sub">الإصدار ${esc(APP_VERSION)} • ${isNative() ? "تطبيق Android الرسمي" : "بوابة الويب"}</div>
          </div>
        </div>
      </div>
    </div>
  `);

  document.getElementById("btn-auth-row").onclick = handleAuthAction;
  document.querySelectorAll("[data-sw-prof]").forEach(el => {
    el.onclick = () => switchProfile(el.dataset.swProf);
  });
  document.getElementById("btn-add-prof").onclick = () => {
    if (!canAdd) return toast("الملف الإضافي الأول مجاني. باقة Pro تتيح حتى 5 ملفات مع مزامنة سحابية.");
    openCreateProfileSheet();
  };

  document.getElementById("t-offline").onchange = (e) => { setOfflineMode(e.target.checked); closeSheet(); };
  document.getElementById("t-podcast").onchange = (e) => { state.prefs.podcast = e.target.checked; writeJson(LS.PREFS, state.prefs); renderBottomNav(); };
  const tl = document.getElementById("t-local");
  if (tl) tl.onchange = (e) => { state.prefs.localFiles = e.target.checked; writeJson(LS.PREFS, state.prefs); renderBottomNav(); };
  const tp = document.getElementById("t-player");
  if (tp) tp.onchange = async (e) => {
    state.prefs.saadPlayer = e.target.checked;
    writeJson(LS.PREFS, state.prefs);
    renderBottomNav();
    if (e.target.checked && window.Capacitor?.Plugins?.SaadPlayer?.requestPermissions) {
      await window.Capacitor.Plugins.SaadPlayer.requestPermissions().catch(() => {});
    }
  };
  const tc = document.getElementById("t-curriculum");
  if (tc) tc.onchange = (e) => { state.prefs.curriculum = e.target.checked; writeJson(LS.PREFS, state.prefs); renderBottomNav(); };

  document.getElementById("t-dark").onchange = (e) => {
    document.body.classList.toggle("theme-dark", e.target.checked);
    localStorage.setItem(LS.THEME, e.target.checked ? "dark" : "light");
  };

  document.getElementById("btn-pin-manage").onclick = () => {
    if (pinSet) {
      openPinPad({
        title: "التحقق من الرمز الحالي",
        subtitle: "أدخل الرمز الحالي لتغييره أو إلغائه",
        mode: "verify",
        expectedPin: localStorage.getItem(LS.MAIN_PIN),
        onSuccess: () => {
          if (confirm("اضغط (موافق) لتعيين رمز جديد، أو (إلغاء) لإزالة القفل نهائياً.")) {
            openPinPad({
              title: "تعيين رمز جديد",
              subtitle: "اختر 4 أرقام جديدة",
              mode: "setup",
              onSuccess: (p) => { localStorage.setItem(LS.MAIN_PIN, p); syncUserCloud(); openSettingsSheet(); }
            });
          } else {
            localStorage.removeItem(LS.MAIN_PIN);
            syncUserCloud();
            openSettingsSheet();
          }
        }
      });
    } else {
      openPinPad({
        title: "قفل الملف الرئيسي",
        subtitle: "اختر 4 أرقام لحماية ملفك ووضع الأطفال",
        mode: "setup",
        onSuccess: (p) => { localStorage.setItem(LS.MAIN_PIN, p); syncUserCloud(); openSettingsSheet(); }
      });
    }
  };
}

function openCreateProfileSheet() {
  openSheet(`
    <div class="sheet-head">
      <h3>إنشاء ملف شخصي جديد</h3>
      <button type="button" class="icon-glass-btn" id="sheet-close"><span class="ms">close</span></button>
    </div>
    <div class="sheet-body">
      <label style="display:block;font-size:13px;font-weight:700;margin-bottom:8px;">الاسم</label>
      <input id="cp-name" type="text" placeholder="مثال: سارة أو أحمد الصغير" style="width:100%;padding:12px 14px;border-radius:14px;border:1px solid var(--border);background:var(--surface);color:var(--ink);font-family:inherit;font-size:14px;margin-bottom:14px;outline:none;" />

      <label style="display:block;font-size:13px;font-weight:700;margin-bottom:8px;">نوع الملف</label>
      <div class="seg-tabs">
        <button type="button" class="seg-btn active" data-cpt="kids"><span class="ms">child_care</span><span>ملف أطفال آمن</span></button>
        <button type="button" class="seg-btn" data-cpt="adult"><span class="ms">person</span><span>ملف عادي</span></button>
      </div>

      <button type="button" class="btn-primary" id="cp-save"><span class="ms">check</span><span>حفظ الملف</span></button>
    </div>
  `);

  let chosen = "kids";
  document.querySelectorAll("[data-cpt]").forEach(b => {
    b.onclick = () => {
      chosen = b.dataset.cpt;
      document.querySelectorAll("[data-cpt]").forEach(x => x.classList.toggle("active", x === b));
    };
  });

  document.getElementById("cp-save").onclick = () => {
    const name = (document.getElementById("cp-name").value || "").trim();
    if (!name) return toast("أدخل اسماً للملف أولاً");

    const finish = () => {
      const palette = ["#D97706", "#0D9488", "#4F46E5", "#BE185D", "#1B355C"];
      state.profiles.push({
        id: "prof_" + Date.now(),
        name,
        type: chosen,
        color: palette[state.profiles.length % palette.length],
        createdAt: Date.now()
      });
      writeJson(LS.PROFILES, state.profiles);
      syncUserCloud();
      toast("تم إنشاء الملف وحفظه بنجاح");
      openSettingsSheet();
    };

    if (chosen === "kids" && !localStorage.getItem(LS.MAIN_PIN)) {
      closeSheet();
      openPinPad({
        title: "تعيين رمز ولي الأمر",
        subtitle: "اختر 4 أرقام لقفل الخروج من وضع الأطفال",
        mode: "setup",
        onSuccess: (pin) => { localStorage.setItem(LS.MAIN_PIN, pin); finish(); }
      });
    } else {
      finish();
    }
  };
}

async function handleAuthAction() {
  if (!state.auth || !state.fb) return toast("أضف ملف js/firebase-config.js لتفعيل تسجيل الدخول");
  try {
    if (state.user) {
      await state.fb.signOut(state.auth);
      toast("تم تسجيل الخروج");
      openSettingsSheet();
    } else {
      const provider = new state.fb.GoogleAuthProvider();
      await state.fb.signInWithPopup(state.auth, provider);
      toast("تم تسجيل الدخول بنجاح");
      openSettingsSheet();
    }
  } catch (err) {
    toast("تعذر إتمام تسجيل الدخول: " + (err.message || ""));
  }
}

/* ==========================================================================
   المزامنة مع السحابة (REST فوري + Firebase SDK آمن)
   ========================================================================== */
async function loadRemoteCatalog() {
  try {
    const [plat4, platLegacy, rawBooks, rawQuotes, rawEps] = await Promise.all([
      fetchRestDoc("settings/platform_v4").catch(() => null),
      fetchRestDoc("settings/app_config").catch(() => null),
      fetchRestCol("books", 80).catch(() => []),
      fetchRestCol("quotes", 60).catch(() => []),
      fetchRestCol("podcast_episodes", 60).catch(() => [])
    ]);

    const remotePlat = { ...(platLegacy || {}), ...(plat4 || {}) };
    if (Object.keys(remotePlat).length) {
      const logoChanged = remotePlat.logoUrl && (remotePlat.logoUrl !== state.platform.logoUrl || remotePlat.logoUpdatedAt !== state.platform.logoUpdatedAt);
      state.platform = { ...DEFAULT_PLATFORM, ...state.platform, ...remotePlat };
      writeJson(LS.PLATFORM, state.platform);
      if (logoChanged || (remotePlat.logoUrl && !localStorage.getItem(LS.LOGO_DATA))) {
        cacheLogo(remotePlat.logoUrl);
      }
    }

    if (rawBooks.length) state.books = rawBooks.map(normalizeBook);
    if (rawQuotes.length) state.quotes = rawQuotes;
    if (rawEps.length) {
      state.episodes = rawEps.map(normalizeEpisode);
    } else {
      const altEps = await fetchRestCol("episodes", 60).catch(() => []);
      if (altEps.length) state.episodes = altEps.map(normalizeEpisode);
    }

    updateWebStorefrontStripAndSeo();
    renderBottomNav();
    renderCurrentView();

    // فتح كتاب مباشر إذا جاء الزائر عبر رابط مشاركة (?book=ID)
    const params = new URLSearchParams(window.location.search);
    const sharedBookId = params.get("book");
    if (sharedBookId) {
      const found = state.books.find(b => b.id === sharedBookId);
      if (found) openBookSheet(found);
    }
  } catch {}
}

async function initFirebaseOptional() {
  try {
    const cfgMod = await import("./js/firebase-config.js").catch(() => null);
    if (!cfgMod?.firebaseConfig?.apiKey) return;
    const fb = await import("./js/firebase-local.js");
    const app = fb.initializeApp(cfgMod.firebaseConfig);
    state.fb = fb;
    state.db = fb.getFirestore(app);
    state.auth = fb.getAuth(app);

    fb.onAuthStateChanged(state.auth, async (u) => {
      state.user = u || null;
      if (u) {
        try {
          const snap = await fb.getDoc(fb.doc(state.db, "users", u.uid));
          if (snap.exists()) {
            const d = snap.data();
            state.isPro = Boolean(d.isSubscribed || d.subscriptionActive || d.plan === "pro");
            if (Array.isArray(d.profilesV4) && d.profilesV4.length) {
              const map = new Map();
              d.profilesV4.forEach(p => map.set(p.id, p));
              state.profiles.forEach(p => map.set(p.id, p));
              state.profiles = Array.from(map.values());
              writeJson(LS.PROFILES, state.profiles);
            }
            if (d.mainPinHash && !localStorage.getItem(LS.MAIN_PIN)) {
              localStorage.setItem(LS.MAIN_PIN, d.mainPinHash);
            }
            if (d.readingProgress && typeof d.readingProgress === "object") {
              state.progress = { ...d.readingProgress, ...state.progress };
              writeJson(LS.PROGRESS, state.progress);
            }
          }
          syncUserCloud();
        } catch {}
      }
      applyProfileUI();
    });
  } catch {}
}

/* ==========================================================================
   الإقلاع الفوري (Zero Hang Architecture)
   ========================================================================== */
async function boot() {
  if (localStorage.getItem(LS.THEME) === "dark") document.body.classList.add("theme-dark");
  ensureProfiles();

  const cachedLogo = localStorage.getItem(LS.LOGO_DATA) || state.platform.logoUrl;
  if (cachedLogo) applyLogoEverywhere(cachedLogo);

  // ربط أحداث الواجهة الأساسية
  document.getElementById("btn-account").onclick = openSettingsSheet;
  document.getElementById("btn-pro-badge").onclick = () => toast(state.isPro ? "عضوية Pro مفعّلة في حسابك" : "باقة Pro تمنحك وصولاً كاملاً للكتب وحتى 5 ملفات شخصية");
  document.getElementById("btn-notifications").onclick = () => toast("لا توجد إشعارات جديدة حالياً");
  document.getElementById("brand-slot").onclick = () => { state.activeTab = "explore"; renderBottomNav(); renderCurrentView(); };
  document.getElementById("sheet-overlay").onclick = (e) => { if (e.target.id === "sheet-overlay") closeSheet(); };

  document.getElementById("btn-parent-exit").onclick = () => switchProfile("main");

  const searchWrap = document.getElementById("search-bar-wrap");
  const searchInput = document.getElementById("global-search-input");
  const searchClear = document.getElementById("btn-search-clear");
  document.getElementById("btn-search-toggle").onclick = () => {
    searchWrap.classList.toggle("hidden");
    if (!searchWrap.classList.contains("hidden")) searchInput.focus();
  };
  searchInput.oninput = () => {
    state.searchQuery = searchInput.value;
    searchClear.classList.toggle("hidden", !state.searchQuery);
    renderCurrentView();
  };
  searchClear.onclick = () => {
    state.searchQuery = "";
    searchInput.value = "";
    searchClear.classList.add("hidden");
    renderCurrentView();
  };

  // استيراد كتاب محلي من الجهاز
  document.getElementById("local-book-input").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isEpub = /\.epub$/i.test(file.name);
    const rec = {
      id: "loc_" + Date.now(),
      title: file.name.replace(/\.(pdf|epub)$/i, ""),
      format: isEpub ? "epub" : "pdf",
      blob: file,
      isCloudCache: false,
      savedAt: Date.now()
    };
    await VaultDB.put("books", rec);
    state.localBooks = await VaultDB.getAll("books");
    e.target.value = "";
    toast("تمت إضافة الكتاب إلى ملفاتك");
    renderCurrentView();
  };

  initAudioListeners();
  initReaderControls();

  // تحميل المخزن المحلي أوفلاين
  state.localBooks = await VaultDB.getAll("books").catch(() => []);
  state.downloadedEpisodes = await VaultDB.getAll("episodes").catch(() => []);

  updateWebStorefrontStripAndSeo();
  applyProfileUI();

  // إخفاء شاشة البداية فوراً بسلاسة (ضمان عدم التعليق أبداً)
  setTimeout(() => {
    document.getElementById("app-loader")?.classList.add("fade-out");
  }, 350);

  // قفل الملف الرئيسي برمز PIN إذا كان مفعّلاً
  const mainPin = localStorage.getItem(LS.MAIN_PIN);
  if (mainPin && state.activeProfileId === "main" && !sessionStorage.getItem("saad_v5_unlocked")) {
    openPinPad({
      title: "الملف الرئيسي محمي",
      subtitle: "أدخل الرمز المكون من 4 أرقام للمتابعة",
      mode: "verify",
      expectedPin: mainPin,
      onSuccess: () => sessionStorage.setItem("saad_v5_unlocked", "1")
    });
  }

  // تسجيل Service Worker
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // جلب البيانات السحابية ومزامنة Firebase بالخلفية
  loadRemoteCatalog();
  initFirebaseOptional();
}

boot();
