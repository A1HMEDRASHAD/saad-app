/**
 * Saad Platform Core Engine v4.1
 * - Unblocked SEO Web Storefront (with Firestore REST Fallback)
 * - Unified 0ms Cached Logo & Dynamic Share Domain
 * - Dual-Synced Profiles, Built-in 4-Digit PIN Pad & Kids Mode
 * - Smart Offline Mode, Podcast Resume & Native Saad Player Bridge
 */

const FIREBASE_PROJECT_ID = "saad-app01";

const LS_KEYS = {
  PLATFORM: "saad_v4_platform",
  LOGO_DATA: "saad_v4_logo_dataurl",
  PREFS: "saad_v4_user_prefs",
  PROFILES: "saad_v4_profiles",
  ACTIVE_PROFILE: "saad_v4_active_profile",
  MAIN_PIN: "saad_v4_main_pin",
  RECENT_VIDEOS: "saad_v4_recent_videos",
  AUDIO_PLAYLISTS: "saad_v4_audio_playlists",
  PODCAST_POS: "saad_v4_podcast_positions",
  KIDS_STARS: "saad_v4_kids_stars"
};

const isNativeApp = () =>
  Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());

const DEFAULT_PLATFORM = {
  bridgeUrl: "",
  publicDomain: "https://a1hmedrashad.github.io/saad-app",
  downloadSource: "direct_apk",
  apkUrl: "",
  latestVersion: "4.0.0",
  latestVersionCode: 4,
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
  platform: loadJson(LS_KEYS.PLATFORM, DEFAULT_PLATFORM),
  prefs: loadJson(LS_KEYS.PREFS, DEFAULT_PREFS),
  profiles: loadArray(LS_KEYS.PROFILES, []),
  activeProfileId: localStorage.getItem(LS_KEYS.ACTIVE_PROFILE) || "main",
  activeTab: "explore",
  currentUser: null,
  isSubscribed: false,
  db: null,
  fsMod: null,
  playerSubTab: "video",
  mediaFolders: { video: [], audio: [], loaded: false }
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

function loadArray(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function ensureDefaultProfiles() {
  let list = loadArray(LS_KEYS.PROFILES, []);
  if (!list.length || !list.some(p => p.id === "main")) {
    list = [{
      id: "main",
      name: "الملف الرئيسي",
      type: "main",
      color: "#1e3a8a",
      pinEnabled: Boolean(localStorage.getItem(LS_KEYS.MAIN_PIN)),
      createdAt: Date.now()
    }];
    saveJson(LS_KEYS.PROFILES, list);
  }
  state.profiles = list;
  if (!list.some(p => p.id === state.activeProfileId)) {
    state.activeProfileId = "main";
    localStorage.setItem(LS_KEYS.ACTIVE_PROFILE, "main");
  }
}

function getActiveProfile() {
  return (state.profiles || []).find(p => p.id === state.activeProfileId) || state.profiles[0];
}

/* =========================================================
   0. قارئ Firestore REST الاحتياطي (يعمل بدون apiKey في الويب)
   ========================================================= */
function unwrapFirestoreValue(val) {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("arrayValue" in val) return (val.arrayValue.values || []).map(unwrapFirestoreValue);
  if ("mapValue" in val) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) out[k] = unwrapFirestoreValue(v);
    return out;
  }
  return undefined;
}

function unwrapFirestoreDoc(docObj) {
  const out = {};
  if (docObj?.name) out.id = docObj.name.split("/").pop();
  for (const [k, v] of Object.entries(docObj?.fields || {})) {
    out[k] = unwrapFirestoreValue(v);
  }
  return out;
}

async function fetchRestDoc(path) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  return unwrapFirestoreDoc(await res.json());
}

async function fetchRestCollection(colName, pageSize = 60) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${colName}?pageSize=${pageSize}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.documents) ? data.documents.map(unwrapFirestoreDoc) : [];
}

/* =========================================================
   1. وكيل فتح الكتب السحابية تلقائياً (CORS Fallback)
   ========================================================= */
(function installCloudBookFetchProxy() {
  const nativeFetch = window.fetch.bind(window);
  const BOOK_EXT = /\.(pdf|epub|mp3|m4a|ogg)(\?|$)/i;

  window.fetch = async function (input, init) {
    const urlStr = typeof input === "string" ? input : (input && input.url ? input.url : "");
    const bridge = (state.platform.bridgeUrl || "").replace(/\/+$/, "");
    try {
      return await nativeFetch(input, init);
    } catch (err) {
      const shouldProxy =
        bridge &&
        urlStr.startsWith("https://") &&
        !urlStr.startsWith(bridge) &&
        !urlStr.includes("googleapis.com") &&
        !urlStr.includes("firebase") &&
        (BOOK_EXT.test(urlStr) || urlStr.includes("r2.dev") || urlStr.includes("cloudflarestorage"));

      if (shouldProxy) {
        return nativeFetch(`${bridge}/proxy?url=${encodeURIComponent(urlStr)}`, init);
      }
      throw err;
    }
  };
})();

/* =========================================================
   2. الشعار الموحد الفوري (0ms Cache) والدومين الديناميكي
   ========================================================= */
function applyUnifiedLogo(src) {
  if (!src) return;
  document.querySelectorAll("#app-loader img, .app-logo, .brand-logo, .header-logo img, [data-saad-logo]").forEach(el => {
    if (el.tagName === "IMG") el.src = src;
  });
  const loaderLogo = document.querySelector("#app-loader .loader-logo, #app-loader .splash-logo");
  if (loaderLogo && !loaderLogo.querySelector("img")) {
    loaderLogo.innerHTML = `<img src="${src}" alt="ص" style="width:74px;height:74px;object-fit:contain;border-radius:18px;" />`;
  }
  let fav = document.querySelector('link[rel="icon"]');
  if (!fav) {
    fav = document.createElement("link");
    fav.rel = "icon";
    document.head.appendChild(fav);
  }
  fav.href = src;
}

async function cacheLogoLocally(logoUrl) {
  if (!logoUrl) return;
  try {
    const bridge = (state.platform.bridgeUrl || "").replace(/\/+$/, "");
    let res;
    try { res = await fetch(logoUrl); } catch {
      if (bridge) res = await fetch(`${bridge}/proxy?url=${encodeURIComponent(logoUrl)}`);
    }
    if (!res || !res.ok) return;
    const blob = await res.blob();
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string" && reader.result.startsWith("data:image")) {
        try { localStorage.setItem(LS_KEYS.LOGO_DATA, reader.result); } catch {}
        applyUnifiedLogo(reader.result);
      }
    };
    reader.readAsDataURL(blob);
  } catch {}
}

function getShareUrl(relativePath = "") {
  const domain = (state.platform.publicDomain || window.location.origin).replace(/\/+$/, "");
  const clean = String(relativePath || "").replace(/^\/+/, "");
  return clean ? `${domain}/${clean}` : domain;
}

/* =========================================================
   3. الموقع العام المفهرس للزوار وإزالة بوابة الحظر القديمة
   ========================================================= */
function getSourceBadgeMeta(source) {
  switch (source) {
    case "google_play":
      return {
        label: "احصل عليه من Google Play",
        short: "Google Play",
        icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5v-17c0-.8.9-1.3 1.6-.9l14.8 8.5c.7.4.7 1.4 0 1.8L4.6 21.4c-.7.4-1.6-.1-1.6-.9z"/></svg>`
      };
    case "app_gallery":
      return {
        label: "تحميل من AppGallery",
        short: "AppGallery",
        icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 2h12a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4zm3 7a3 3 0 0 0 6 0h-1.5a1.5 1.5 0 0 1-3 0H9z"/></svg>`
      };
    case "external":
      return {
        label: "ثبّت تطبيق ص الرسمي",
        short: "تثبيت التطبيق",
        icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16"/></svg>`
      };
    default:
      return {
        label: "ثبّت تطبيق ص (APK مباشر)",
        short: "تحميل APK",
        icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17.6 9.48l1.84-3.18a.5.5 0 1 0-.86-.5l-1.88 3.24a11.3 11.3 0 0 0-9.4 0L5.42 5.8a.5.5 0 1 0-.86.5L6.4 9.48A10.7 10.7 0 0 0 1 18h22a10.7 10.7 0 0 0-5.4-8.52zM7 15a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm10 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/></svg>`
      };
  }
}

function purgeLegacyWebGate() {
  if (isNativeApp() || state.platform.webStorefrontEnabled === false) return;

  const gatePhrases = [
    "القراءة متاحة حصراً عبر تطبيق",
    "يعمل «ص» حصراً عبر تطبيق الأندرويد",
    "دخول المطور"
  ];

  // إخفاء شاشة البداية إن علقت بسبب بوابة الحظر
  const loader = document.getElementById("app-loader");
  if (loader) loader.classList.add("hidden");

  document.querySelectorAll("div, section, aside").forEach(el => {
    if (
      el === document.body ||
      el === document.documentElement ||
      el.id === "saad-v4-web-banner" ||
      el.id === "saad-v4-seo-catalog" ||
      el.closest("#saad-v4-settings-overlay")
    ) return;

    const txt = (el.textContent || "").trim();
    if (txt.length > 15 && txt.length < 700 && gatePhrases.some(p => txt.includes(p))) {
      // إزالة البطاقة أو الغلاف الكامل لها إن كان فارغاً سواها
      let target = el;
      while (
        target.parentElement &&
        target.parentElement !== document.body &&
        (target.parentElement.textContent || "").trim().length === txt.length
      ) {
        target = target.parentElement;
      }
      target.remove();
    }
  });

  ["#app", "#main-app", "#app-shell", "main"].forEach(sel => {
    const el = document.querySelector(sel);
    if (el) {
      el.style.removeProperty("display");
      el.classList.remove("hidden");
    }
  });
}

function applySeoTags() {
  if (isNativeApp()) return;
  const title = state.platform.tagline || DEFAULT_PLATFORM.tagline;
  const logo = state.platform.logoUrl || "";
  const url = getShareUrl(window.location.search || "");

  const setMeta = (attr, name, content) => {
    if (!content) return;
    let m = document.querySelector(`meta[${attr}="${name}"]`);
    if (!m) {
      m = document.createElement("meta");
      m.setAttribute(attr, name);
      document.head.appendChild(m);
    }
    m.setAttribute("content", content);
  };

  setMeta("name", "description", title);
  setMeta("property", "og:title", title);
  setMeta("property", "og:description", "تصفح أحدث الكتب والروايات العربية والبودكاست على منصة ص.");
  setMeta("property", "og:type", "website");
  setMeta("property", "og:url", url);
  if (logo) setMeta("property", "og:image", logo);

  let ld = document.getElementById("saad-v4-schema");
  if (!ld) {
    ld = document.createElement("script");
    ld.id = "saad-v4-schema";
    ld.type = "application/ld+json";
    document.head.appendChild(ld);
  }
  ld.textContent = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "منصة ص",
    description: title,
    url: getShareUrl(""),
    inLanguage: "ar"
  });
}

function initWebStorefront() {
  if (isNativeApp() || state.platform.webStorefrontEnabled === false) return;

  purgeLegacyWebGate();
  applySeoTags();

  const badge = getSourceBadgeMeta(state.platform.downloadSource);
  const href = state.platform.apkUrl || "#";

  let banner = document.getElementById("saad-v4-web-banner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "saad-v4-web-banner";
    document.body.prepend(banner);
  }
  banner.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;min-width:0;">
      <img data-saad-logo src="${localStorage.getItem(LS_KEYS.LOGO_DATA) || state.platform.logoUrl || ""}"
           onerror="this.style.display='none'"
           style="width:32px;height:32px;border-radius:8px;object-fit:contain;background:rgba(255,255,255,0.12);padding:2px;" />
      <div style="min-width:0;">
        <div style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">منصة «ص» للقراءة والوسائط</div>
        <div style="font-size:11px;opacity:0.85;">اقرأ الكتب واستمتع بـ Saad Player من التطبيق</div>
      </div>
    </div>
    <a class="sv4-install-cta" href="${href}" target="_blank" rel="noopener">
      ${badge.icon}<span>${badge.short}</span>
    </a>
  `;

  const replaceReadButtons = () => {
    purgeLegacyWebGate();
    const readRegex = /^(ابدأ القراءة|اقرأ الآن|قراءة الكتاب|اقرأ الكتاب|قراءة)$/i;
    document.querySelectorAll("button, a").forEach(el => {
      if (el.dataset.sv4Converted || el.closest("#saad-v4-settings-overlay") || el.closest(".local-reader-container")) return;
      const txt = (el.textContent || "").trim();
      if (readRegex.test(txt) || el.matches("[data-action='read-book'], .btn-read-book")) {
        el.dataset.sv4Converted = "1";
        el.innerHTML = `${badge.icon}<span>${badge.label}</span>`;
        el.classList.add("sv4-install-cta", "primary");
        el.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (state.platform.apkUrl) window.open(state.platform.apkUrl, "_blank", "noopener");
          else alert("لم يتم ضبط رابط تحميل التطبيق بعد في لوحة التحكم.");
        };
      }
    });
  };

  replaceReadButtons();
  const obs = new MutationObserver(replaceReadButtons);
  obs.observe(document.body, { childList: true, subtree: true });
}

async function renderFallbackWebCatalogIfEmpty() {
  if (isNativeApp() || state.platform.webStorefrontEnabled === false) return;
  if (document.querySelectorAll(".book-card, [data-book-id], .catalog-card").length > 0) return;

  try {
    const books = await fetchRestCollection("books", 60);
    if (!books.length) return;

    const badge = getSourceBadgeMeta(state.platform.downloadSource);
    let container = document.getElementById("saad-v4-seo-catalog");
    if (!container) {
      container = document.createElement("section");
      container.id = "saad-v4-seo-catalog";
      container.style.cssText = "max-width:980px;margin:18px auto 96px;padding:0 14px;direction:rtl;";
      document.body.appendChild(container);
    }

    container.innerHTML = `
      <div style="margin-bottom:14px;">
        <h1 style="font-size:20px;font-weight:800;margin:0 0 4px;">مكتبة منصة «ص»</h1>
        <p style="font-size:13px;color:var(--sv4-muted);margin:0;">تصفح الكتب والروايات المتاحة، وثبّت التطبيق للقراءة الكاملة والاستماع للبودكاست.</p>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px;">
        ${books.map(b => `
          <article itemscope itemtype="https://schema.org/Book" style="background:var(--sv4-surface);border:1px solid var(--sv4-border);border-radius:16px;overflow:hidden;display:flex;flex-direction:column;">
            <img itemprop="image" src="${b.cover || b.coverUrl || b.image || ""}" alt="${b.title || ""}"
                 onerror="this.style.background='#e2e8f0'"
                 style="width:100%;height:215px;object-fit:cover;background:#e2e8f0;" />
            <div style="padding:10px;flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:8px;">
              <div>
                <h2 itemprop="name" style="font-size:13.5px;font-weight:800;margin:0 0 4px;line-height:1.4;">${b.title || b.name || "كتاب"}</h2>
                <div itemprop="author" style="font-size:11.5px;color:var(--sv4-muted);">${b.author || b.authorName || ""}</div>
              </div>
              <a href="${state.platform.apkUrl || "#"}" target="_blank" rel="noopener" class="sv4-install-cta primary" style="font-size:11.5px;padding:8px 10px;">
                ${badge.icon}<span>ثبّت للقراءة</span>
              </a>
            </div>
          </article>
        `).join("")}
      </div>
    `;
  } catch {}
}

/* =========================================================
   4. لوحة الأرقام المدمجة (4-Digit PIN Pad)
   ========================================================= */
function openPinPad({ title = "أدخل الرمز السري", subtitle = "أدخل الرمز المكون من 4 أرقام", mode = "verify", expectedPin = "", onSuccess }) {
  let overlay = document.getElementById("saad-v4-pin-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "saad-v4-pin-overlay";
    overlay.innerHTML = `
      <div class="sv4-pin-box">
        <h3 class="sv4-pin-title" id="sv4-pin-title"></h3>
        <p class="sv4-pin-sub" id="sv4-pin-sub"></p>
        <div class="sv4-pin-dots" id="sv4-pin-dots">
          <span class="sv4-pin-dot"></span>
          <span class="sv4-pin-dot"></span>
          <span class="sv4-pin-dot"></span>
          <span class="sv4-pin-dot"></span>
        </div>
        <div class="sv4-pin-err" id="sv4-pin-err"></div>
        <div class="sv4-keypad" id="sv4-keypad">
          ${[1,2,3,4,5,6,7,8,9].map(n => `<button type="button" class="sv4-key" data-digit="${n}">${n}</button>`).join("")}
          <button type="button" class="sv4-key fn" data-action="cancel">إلغاء</button>
          <button type="button" class="sv4-key" data-digit="0">0</button>
          <button type="button" class="sv4-key fn" data-action="back">⌫</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  let entered = "";
  let firstPass = "";
  const titleEl = overlay.querySelector("#sv4-pin-title");
  const subEl = overlay.querySelector("#sv4-pin-sub");
  const errEl = overlay.querySelector("#sv4-pin-err");
  const dotsWrap = overlay.querySelector("#sv4-pin-dots");
  const dots = overlay.querySelectorAll(".sv4-pin-dot");

  titleEl.textContent = title;
  subEl.textContent = subtitle;
  errEl.textContent = "";

  const refreshDots = () => dots.forEach((d, idx) => d.classList.toggle("filled", idx < entered.length));
  const failShake = (msg) => {
    errEl.textContent = msg;
    dotsWrap.classList.remove("shake");
    void dotsWrap.offsetWidth;
    dotsWrap.classList.add("shake");
    entered = "";
    refreshDots();
  };

  refreshDots();
  overlay.classList.add("open");

  const keypad = overlay.querySelector("#sv4-keypad");
  const cleanup = () => {
    keypad.removeEventListener("click", handler);
    overlay.classList.remove("open");
  };

  const handler = (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    errEl.textContent = "";

    if (btn.dataset.action === "cancel") return cleanup();
    if (btn.dataset.action === "back") {
      entered = entered.slice(0, -1);
      return refreshDots();
    }
    if (btn.dataset.digit && entered.length < 4) {
      entered += btn.dataset.digit;
      refreshDots();
      if (entered.length === 4) {
        setTimeout(() => {
          if (mode === "verify") {
            if (entered === expectedPin) { cleanup(); onSuccess?.(entered); }
            else failShake("الرمز غير صحيح، حاول مرة أخرى");
          } else if (mode === "setup") {
            if (!firstPass) {
              firstPass = entered;
              entered = "";
              subEl.textContent = "أعد إدخال الأرقام الأربعة للتأكيد";
              refreshDots();
            } else if (entered === firstPass) {
              cleanup();
              onSuccess?.(entered);
            } else {
              firstPass = "";
              subEl.textContent = subtitle;
              failShake("الرمزان غير متطابقين، أعد المحاولة");
            }
          }
        }, 120);
      }
    }
  };

  keypad.addEventListener("click", handler);
}

/* =========================================================
   5. الملفات الشخصية + وضع الأطفال الاستثنائي + نجوم القراءة
   ========================================================= */
async function syncProfilesToCloud() {
  if (!state.db || !state.fsMod || !state.currentUser) return;
  try {
    const { doc, setDoc, serverTimestamp } = state.fsMod;
    await setDoc(
      doc(state.db, "users", state.currentUser.uid),
      {
        profilesV4: state.profiles,
        activeProfileId: state.activeProfileId,
        mainPinHash: localStorage.getItem(LS_KEYS.MAIN_PIN) || "",
        kidsStars: Number(localStorage.getItem(LS_KEYS.KIDS_STARS) || 0),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch {}
}

function getKidsStars() {
  return Number(localStorage.getItem(LS_KEYS.KIDS_STARS) || 0);
}

function awardKidsStar(amount = 1) {
  const next = getKidsStars() + amount;
  localStorage.setItem(LS_KEYS.KIDS_STARS, String(next));
  const pill = document.getElementById("sv4-kids-stars-val");
  if (pill) pill.textContent = String(next);
  syncProfilesToCloud();
}

function applyKidsModeUI() {
  const active = getActiveProfile();
  const isKids = active && active.type === "kids";
  document.body.classList.toggle("saad-kids-mode", Boolean(isKids));

  let bar = document.getElementById("saad-v4-kids-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "saad-v4-kids-bar";
    bar.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="font-size:18px;">🌟</span>
        <div>
          <div id="sv4-kids-name" style="font-size:13.5px;font-weight:800;"></div>
          <div style="font-size:11px;opacity:0.9;">عالم القصص الآمن</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <span class="sv4-stars-pill">★ <span id="sv4-kids-stars-val">0</span> نجمة</span>
        <button type="button" class="sv4-parent-btn" id="sv4-exit-kids">وضع ولي الأمر 🔒</button>
      </div>
    `;
    document.body.prepend(bar);

    bar.querySelector("#sv4-exit-kids").addEventListener("click", () => {
      const mainPin = localStorage.getItem(LS_KEYS.MAIN_PIN);
      if (mainPin) {
        openPinPad({
          title: "وضع ولي الأمر",
          subtitle: "أدخل رمز الملف الرئيسي للخروج من وضع الأطفال",
          mode: "verify",
          expectedPin: mainPin,
          onSuccess: () => switchProfile("main", true)
        });
      } else {
        switchProfile("main", true);
      }
    });
  }

  if (isKids) {
    bar.querySelector("#sv4-kids-name").textContent = `أهلاً ${active.name}`;
    bar.querySelector("#sv4-kids-stars-val").textContent = String(getKidsStars());
    filterCatalogForKids(true);
  } else {
    filterCatalogForKids(false);
  }
  renderBottomNav();
  updateHeaderAccountAvatar();
}

function filterCatalogForKids(enable) {
  const kidsWords = /(أطفال|طفل|ناشئة|قصص|حكايات|براعم|kids|children)/i;
  document.querySelectorAll(".book-card, [data-book-id]").forEach(card => {
    if (!enable) {
      card.style.removeProperty("display");
      return;
    }
    const text = (card.textContent || "") + " " + (card.dataset.category || "");
    const allowed = card.dataset.kids === "true" || kidsWords.test(text);
    card.style.display = allowed ? "" : "none";
  });
}

function switchProfile(profileId, skipPin = false) {
  const target = state.profiles.find(p => p.id === profileId);
  if (!target) return;

  const mainPin = localStorage.getItem(LS_KEYS.MAIN_PIN);
  const needMainPin = !skipPin && target.id === "main" && mainPin && state.activeProfileId !== "main";

  if (needMainPin) {
    openPinPad({
      title: "فتح الملف الرئيسي",
      subtitle: "أدخل رمز الملف الرئيسي (4 أرقام)",
      mode: "verify",
      expectedPin: mainPin,
      onSuccess: () => switchProfile(profileId, true)
    });
    return;
  }

  state.activeProfileId = target.id;
  localStorage.setItem(LS_KEYS.ACTIVE_PROFILE, target.id);
  closeSettingsSheet();
  applyKidsModeUI();
  syncProfilesToCloud();
}

/* =========================================================
   6. الشريط السفلي القياسي كامل العرض + الوضع الذكي للأوفلاين
   ========================================================= */
const TAB_DEFS = {
  explore: {
    label: "الاستكشاف",
    icon: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`
  },
  quotes: {
    label: "الاقتباسات",
    icon: `<svg viewBox="0 0 24 24"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>`
  },
  podcast: {
    label: "البودكاست",
    icon: `<svg viewBox="0 0 24 24"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg>`
  },
  localFiles: {
    label: "ملفاتي",
    icon: `<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`
  },
  curriculum: {
    label: "المنهج",
    icon: `<svg viewBox="0 0 24 24"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`
  },
  saadPlayer: {
    label: "Saad Player",
    icon: `<svg viewBox="0 0 24 24"><polygon points="5 3 19 12 5 21 5 3"/></svg>`
  }
};

function computeVisibleTabs() {
  const active = getActiveProfile();
  if (active && active.type === "kids") return ["explore", "localFiles"];

  const tabs = [];
  const offline = Boolean(state.prefs.offlineMode);

  if (!offline) tabs.push("explore");
  tabs.push("quotes");

  if (state.prefs.podcast) tabs.push("podcast");
  if (state.prefs.localFiles && (isNativeApp() || state.platform.allowWebLocalReader !== false)) {
    tabs.push("localFiles");
  }
  if (!offline && state.platform.enableCurriculum && state.prefs.curriculum) {
    tabs.push("curriculum");
  }
  if (isNativeApp() && state.prefs.saadPlayer) {
    tabs.push("saadPlayer");
  }
  return tabs;
}

function setOfflineMode(enabled) {
  state.prefs.offlineMode = Boolean(enabled);
  if (state.prefs.offlineMode) {
    const hasOfflineTool = state.prefs.localFiles || (isNativeApp() && state.prefs.saadPlayer);
    if (!hasOfflineTool) state.prefs.localFiles = true;
    saveJson(LS_KEYS.PREFS, state.prefs);
    renderBottomNav();
    activateTab(state.prefs.localFiles ? "localFiles" : "saadPlayer");
  } else {
    saveJson(LS_KEYS.PREFS, state.prefs);
    renderBottomNav();
    activateTab("explore");
  }
}

function activateTab(tabId) {
  state.activeTab = tabId;
  const playerView = document.getElementById("saad-v4-player-view");

  if (tabId === "saadPlayer") {
    if (playerView) {
      playerView.classList.add("open");
      renderSaadPlayerHub();
    }
  } else {
    if (playerView) playerView.classList.remove("open");
    const tabMap = {
      explore: ["explore", "home", "library", "discover"],
      quotes: ["quotes", "moments"],
      podcast: ["podcast", "podcasts", "audio"],
      localFiles: ["local", "files", "my-books", "downloads", "vault"],
      curriculum: ["curriculum", "study", "courses"]
    };
    const candidates = tabMap[tabId] || [tabId];
    if (typeof window.switchTab === "function") {
      window.switchTab(candidates[0]);
    } else {
      for (const key of candidates) {
        const legacyBtn = document.querySelector(`[data-tab="${key}"], [data-view="${key}"], #nav-${key}, #tab-${key}`);
        if (legacyBtn) { legacyBtn.click(); break; }
      }
    }
  }

  document.querySelectorAll("#saad-v4-bottom-nav .sv4-nav-item").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });
}

function renderBottomNav() {
  document.querySelectorAll("nav.bottom-nav, .bottom-nav, #bottom-nav, .mobile-nav").forEach(el => {
    if (el.id !== "saad-v4-bottom-nav") el.classList.add("saad-legacy-nav-hidden");
  });

  let nav = document.getElementById("saad-v4-bottom-nav");
  if (!nav) {
    nav = document.createElement("nav");
    nav.id = "saad-v4-bottom-nav";
    document.body.appendChild(nav);
    document.body.classList.add("saad-has-v4-nav");
  }

  const tabs = computeVisibleTabs();
  if (!tabs.includes(state.activeTab)) state.activeTab = tabs[0];

  const isKids = getActiveProfile()?.type === "kids";
  nav.innerHTML = tabs.map(id => {
    const def = TAB_DEFS[id];
    const label = isKids && id === "explore" ? "مكتبة القصص" : (isKids && id === "localFiles" ? "قصصي" : def.label);
    return `
      <button type="button" class="sv4-nav-item ${state.activeTab === id ? "active" : ""}" data-tab="${id}">
        ${def.icon}
        <span>${label}</span>
      </button>
    `;
  }).join("");

  nav.querySelectorAll(".sv4-nav-item").forEach(btn => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });
}

/* =========================================================
   7. زر الحساب العلوي + صفحة الإعدادات الأنيقة
   ========================================================= */
function updateHeaderAccountAvatar() {
  const btn = document.getElementById("saad-v4-account-btn");
  if (!btn) return;
  const active = getActiveProfile();
  if (state.currentUser?.photoURL && active?.id === "main") {
    btn.innerHTML = `<img src="${state.currentUser.photoURL}" alt="حسابي" />`;
  } else {
    btn.textContent = (active?.name || "أ").trim().charAt(0) || "أ";
    btn.style.background = active?.color || "#1e3a8a";
    btn.style.color = "#fff";
  }
}

function mountHeaderAccountButton() {
  if (document.getElementById("saad-v4-account-btn")) return;
  const btn = document.createElement("button");
  btn.id = "saad-v4-account-btn";
  btn.type = "button";
  btn.title = "حسابي والإعدادات";
  btn.addEventListener("click", openSettingsSheet);

  const searchBtn = document.querySelector("#search-btn, .search-btn, [data-action='search'], header .header-actions");
  if (searchBtn && searchBtn.parentElement) {
    searchBtn.parentElement.appendChild(btn);
  } else {
    btn.classList.add("floating-fallback");
    document.body.appendChild(btn);
  }
  updateHeaderAccountAvatar();
}

function closeSettingsSheet() {
  document.getElementById("saad-v4-settings-overlay")?.classList.remove("open");
}

function openSettingsSheet() {
  let overlay = document.getElementById("saad-v4-settings-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "saad-v4-settings-overlay";
    overlay.className = "sv4-sheet-overlay";
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeSettingsSheet(); });
    document.body.appendChild(overlay);
  }

  const mainPinSet = Boolean(localStorage.getItem(LS_KEYS.MAIN_PIN));
  const maxProfiles = state.isSubscribed ? 5 : 2;
  const canAddMore = state.profiles.length < maxProfiles;
  const logoSrc = localStorage.getItem(LS_KEYS.LOGO_DATA) || state.platform.logoUrl || "";

  overlay.innerHTML = `
    <div class="sv4-sheet">
      <div class="sv4-sheet-head">
        <h3>الحساب والإعدادات</h3>
        <button type="button" class="sv4-icon-btn" id="sv4-settings-close">×</button>
      </div>
      <div class="sv4-sheet-body">
        <div class="sv4-section-title">الملفات الشخصية (${state.profiles.length}/${maxProfiles})</div>
        <div class="sv4-profiles-grid">
          ${state.profiles.map(p => `
            <div class="sv4-profile-card ${p.id === state.activeProfileId ? "active" : ""}" data-switch="${p.id}">
              <div class="sv4-avatar" style="background:${p.color || "#1e3a8a"};">${p.type === "kids" ? "🌟" : (p.name || "أ").charAt(0)}</div>
              <div class="sv4-profile-name">${p.name}</div>
              <div class="sv4-badge-mini">${p.id === "main" ? (mainPinSet ? "محمي 🔒" : "رئيسي") : (p.type === "kids" ? "أطفال" : "إضافي")}</div>
            </div>
          `).join("")}
          <div class="sv4-profile-card" id="sv4-add-profile-btn" style="border-style:dashed;">
            <div class="sv4-avatar" style="background:#e2e8f0;color:#0f172a;">+</div>
            <div class="sv4-profile-name">${canAddMore ? "ملف جديد" : "ترقية (5)"}</div>
            <div class="sv4-badge-mini">${canAddMore ? "مجاني" : "للمشتركين"}</div>
          </div>
        </div>

        <div class="sv4-section-title">تخصيص الشريط السفلي والأدوات</div>
        <div class="sv4-group">
          <div class="sv4-row-item">
            <div class="sv4-row-meta">
              <div class="sv4-row-title">وضع عدم الاتصال (الأوفلاين)</div>
              <div class="sv4-row-sub">يُخفي الاستكشاف ويُظهر أدواتك المحلية تلقائياً</div>
            </div>
            <label class="sv4-switch"><input type="checkbox" id="sv4-t-offline" ${state.prefs.offlineMode ? "checked" : ""}><span class="sv4-slider"></span></label>
          </div>

          <div class="sv4-row-item">
            <div class="sv4-row-meta">
              <div class="sv4-row-title">قسم البودكاست</div>
              <div class="sv4-row-sub">الحلقات الصوتية والتنزيل للاستماع بدون إنترنت</div>
            </div>
            <label class="sv4-switch"><input type="checkbox" id="sv4-t-podcast" ${state.prefs.podcast ? "checked" : ""}><span class="sv4-slider"></span></label>
          </div>

          ${(isNativeApp() || state.platform.allowWebLocalReader !== false) ? `
          <div class="sv4-row-item">
            <div class="sv4-row-meta">
              <div class="sv4-row-title">قراءة ملفات الجهاز (PDF / EPUB)</div>
              <div class="sv4-row-sub">استيراد ملفاتك الخاصة وقراءتها داخل قارئ «ص»</div>
            </div>
            <label class="sv4-switch"><input type="checkbox" id="sv4-t-local" ${state.prefs.localFiles ? "checked" : ""}><span class="sv4-slider"></span></label>
          </div>` : ""}

          ${isNativeApp() ? `
          <div class="sv4-row-item">
            <div class="sv4-row-meta">
              <div class="sv4-row-title">مشغل الوسائط (Saad Player)</div>
              <div class="sv4-row-sub">مشغل فيديو وصوتيات احترافي لملفات جهازك بدون إعلانات</div>
            </div>
            <label class="sv4-switch"><input type="checkbox" id="sv4-t-player" ${state.prefs.saadPlayer ? "checked" : ""}><span class="sv4-slider"></span></label>
          </div>` : ""}

          ${state.platform.enableCurriculum ? `
          <div class="sv4-row-item">
            <div class="sv4-row-meta">
              <div class="sv4-row-title">المنهج الدراسي</div>
              <div class="sv4-row-sub">إظهار تبويب الكتب والمقررات الدراسية</div>
            </div>
            <label class="sv4-switch"><input type="checkbox" id="sv4-t-curriculum" ${state.prefs.curriculum ? "checked" : ""}><span class="sv4-slider"></span></label>
          </div>` : ""}
        </div>

        <div class="sv4-section-title">الأمان والخصوصية</div>
        <div class="sv4-group">
          <div class="sv4-row-item clickable" id="sv4-pin-setting">
            <div class="sv4-row-meta">
              <div class="sv4-row-title">${mainPinSet ? "تغيير أو إزالة رمز الملف الرئيسي" : "قفل الملف الرئيسي برمز PIN (4 أرقام)"}</div>
              <div class="sv4-row-sub">${mainPinSet ? "الملف الرئيسي ووضع ولي الأمر محميان برمز سري" : "يحمي كتبك وإعداداتك ويقفل الخروج من وضع الأطفال"}</div>
            </div>
            <span style="font-size:18px;color:var(--sv4-muted);">‹</span>
          </div>
        </div>

        <div class="sv4-section-title">عن منصة «ص»</div>
        <div class="sv4-group">
          <div class="sv4-row-item">
            <div style="display:flex;align-items:center;gap:10px;">
              ${logoSrc ? `<img data-saad-logo src="${logoSrc}" style="width:36px;height:36px;border-radius:10px;object-fit:contain;" />` : ""}
              <div class="sv4-row-meta">
                <div class="sv4-row-title">${state.platform.tagline}</div>
                <div class="sv4-row-sub">الإصدار ${state.platform.latestVersion || "4.0.0"} • ${isNativeApp() ? "تطبيق Android الرسمي" : "بوابة الويب"}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  overlay.classList.add("open");
  overlay.querySelector("#sv4-settings-close").onclick = closeSettingsSheet;
  overlay.querySelectorAll("[data-switch]").forEach(card => {
    card.onclick = () => switchProfile(card.dataset.switch);
  });

  overlay.querySelector("#sv4-add-profile-btn").onclick = () => {
    if (!canAddMore) {
      alert("الملف الإضافي الأول مجاني للجميع. للحصول على 5 ملفات ومزامنة سحابية عبر أجهزتك، فعّل باقة الاشتراك.");
      return;
    }
    openCreateProfileDialog();
  };

  overlay.querySelector("#sv4-t-offline").onchange = (e) => setOfflineMode(e.target.checked);
  overlay.querySelector("#sv4-t-podcast").onchange = (e) => {
    state.prefs.podcast = e.target.checked;
    saveJson(LS_KEYS.PREFS, state.prefs);
    renderBottomNav();
  };
  const localT = overlay.querySelector("#sv4-t-local");
  if (localT) localT.onchange = (e) => {
    state.prefs.localFiles = e.target.checked;
    saveJson(LS_KEYS.PREFS, state.prefs);
    renderBottomNav();
  };
  const playerT = overlay.querySelector("#sv4-t-player");
  if (playerT) playerT.onchange = async (e) => {
    state.prefs.saadPlayer = e.target.checked;
    saveJson(LS_KEYS.PREFS, state.prefs);
    renderBottomNav();
    if (e.target.checked && window.Capacitor?.Plugins?.SaadPlayer?.requestPermissions) {
      try { await window.Capacitor.Plugins.SaadPlayer.requestPermissions(); } catch {}
    }
  };
  const currT = overlay.querySelector("#sv4-t-curriculum");
  if (currT) currT.onchange = (e) => {
    state.prefs.curriculum = e.target.checked;
    saveJson(LS_KEYS.PREFS, state.prefs);
    renderBottomNav();
  };

  overlay.querySelector("#sv4-pin-setting").onclick = () => {
    if (mainPinSet) {
      openPinPad({
        title: "التحقق من الرمز الحالي",
        subtitle: "أدخل الرمز الحالي لتغييره أو إلغائه",
        mode: "verify",
        expectedPin: localStorage.getItem(LS_KEYS.MAIN_PIN),
        onSuccess: () => {
          if (confirm("اضغط (موافق) لتعيين رمز جديد، أو (إلغاء) لإزالة القفل نهائياً.")) {
            openPinPad({
              title: "تعيين رمز جديد",
              subtitle: "اختر 4 أرقام للملف الرئيسي",
              mode: "setup",
              onSuccess: (newPin) => {
                localStorage.setItem(LS_KEYS.MAIN_PIN, newPin);
                syncProfilesToCloud();
                openSettingsSheet();
              }
            });
          } else {
            localStorage.removeItem(LS_KEYS.MAIN_PIN);
            syncProfilesToCloud();
            openSettingsSheet();
          }
        }
      });
    } else {
      openPinPad({
        title: "قفل الملف الرئيسي",
        subtitle: "اختر 4 أرقام لحماية ملفك الرئيسي ووضع الأطفال",
        mode: "setup",
        onSuccess: (pin) => {
          localStorage.setItem(LS_KEYS.MAIN_PIN, pin);
          syncProfilesToCloud();
          openSettingsSheet();
        }
      });
    }
  };
}

function openCreateProfileDialog() {
  const modal = document.createElement("div");
  modal.className = "sv4-sheet-overlay open";
  modal.style.zIndex = "9950";
  modal.innerHTML = `
    <div class="sv4-sheet" style="max-width:420px;">
      <div class="sv4-sheet-head">
        <h3>إنشاء ملف شخصي جديد</h3>
        <button type="button" class="sv4-icon-btn" id="sv4-cp-close">×</button>
      </div>
      <div class="sv4-sheet-body">
        <label style="display:block;font-size:12.5px;font-weight:700;margin-bottom:6px;">اسم صاحب الملف</label>
        <input id="sv4-cp-name" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:12px;border:1px solid var(--sv4-border);background:var(--sv4-surface);color:var(--sv4-text);font-family:inherit;margin-bottom:12px;" placeholder="مثال: سارة أو أحمد الصغير" />
        <label style="display:block;font-size:12.5px;font-weight:700;margin-bottom:6px;">نوع الملف</label>
        <div class="sv4-seg-tabs">
          <button type="button" class="sv4-seg-btn active" data-ptype="kids">🌟 ملف أطفال (آمن ومقفول)</button>
          <button type="button" class="sv4-seg-btn" data-ptype="adult">👤 ملف عادي</button>
        </div>
        <button type="button" id="sv4-cp-save" class="sv4-install-cta primary" style="margin-top:8px;">حفظ الملف الشخصي</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  let chosenType = "kids";
  modal.querySelectorAll("[data-ptype]").forEach(b => {
    b.onclick = () => {
      chosenType = b.dataset.ptype;
      modal.querySelectorAll("[data-ptype]").forEach(x => x.classList.toggle("active", x === b));
    };
  });

  const close = () => modal.remove();
  modal.querySelector("#sv4-cp-close").onclick = close;
  modal.onclick = (e) => { if (e.target === modal) close(); };

  modal.querySelector("#sv4-cp-save").onclick = () => {
    const name = (modal.querySelector("#sv4-cp-name").value || "").trim();
    if (!name) return alert("اكتب اسماً للملف أولاً.");

    const finalize = () => {
      const colors = ["#ea580c", "#0d9488", "#7c3aed", "#2563eb", "#db2777"];
      state.profiles.push({
        id: "prof_" + Date.now(),
        name,
        type: chosenType,
        color: colors[state.profiles.length % colors.length],
        createdAt: Date.now()
      });
      saveJson(LS_KEYS.PROFILES, state.profiles);
      syncProfilesToCloud();
      close();
      openSettingsSheet();
    };

    if (chosenType === "kids" && !localStorage.getItem(LS_KEYS.MAIN_PIN)) {
      close();
      openPinPad({
        title: "تعيين رمز ولي الأمر",
        subtitle: "اختر 4 أرقام لقفل الخروج من وضع الأطفال",
        mode: "setup",
        onSuccess: (pin) => {
          localStorage.setItem(LS_KEYS.MAIN_PIN, pin);
          finalize();
        }
      });
    } else {
      finalize();
    }
  };
}

/* =========================================================
   8. واجهة Saad Player (فيديو + أصوات + آخر 5 فيديوهات + القوائم)
   ========================================================= */
function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = n => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

function recordWatchedVideo(item) {
  let list = loadArray(LS_KEYS.RECENT_VIDEOS, []);
  list = list.filter(v => v.uri !== item.uri);
  list.unshift({
    uri: item.uri,
    title: item.title || "فيديو",
    folder: item.folder || "",
    thumb: item.thumb || "",
    position: Number(item.position || 0),
    duration: Number(item.duration || 0),
    updatedAt: Date.now()
  });
  saveJson(LS_KEYS.RECENT_VIDEOS, list.slice(0, 5));
}

function mountSaadPlayerView() {
  if (document.getElementById("saad-v4-player-view")) return;
  const view = document.createElement("section");
  view.id = "saad-v4-player-view";
  document.body.appendChild(view);
}

async function renderSaadPlayerHub() {
  mountSaadPlayerView();
  const view = document.getElementById("saad-v4-player-view");
  const plugin = window.Capacitor?.Plugins?.SaadPlayer;

  if (plugin && typeof plugin.listMedia === "function" && !state.mediaFolders.loaded) {
    try {
      const res = await plugin.listMedia();
      state.mediaFolders = {
        video: res.videoFolders || [],
        audio: res.audioFolders || [],
        loaded: true
      };
    } catch {}
  }

  const recents = loadArray(LS_KEYS.RECENT_VIDEOS, []).slice(0, 5);
  const playlists = loadArray(LS_KEYS.AUDIO_PLAYLISTS, []);

  view.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
      <h2 style="margin:0;font-size:19px;font-weight:800;">Saad Player</h2>
      <button type="button" id="sv4-rescan-media" class="sv4-icon-btn" title="تحديث الملفات">↻</button>
    </div>

    <div class="sv4-seg-tabs">
      <button type="button" class="sv4-seg-btn ${state.playerSubTab === "video" ? "active" : ""}" data-psub="video">🎬 فيديو</button>
      <button type="button" class="sv4-seg-btn ${state.playerSubTab === "audio" ? "active" : ""}" data-psub="audio">🎧 أصوات وقوائم</button>
    </div>

    <div id="sv4-player-content"></div>
  `;

  view.querySelectorAll("[data-psub]").forEach(btn => {
    btn.onclick = () => {
      state.playerSubTab = btn.dataset.psub;
      renderSaadPlayerHub();
    };
  });
  view.querySelector("#sv4-rescan-media").onclick = () => {
    state.mediaFolders.loaded = false;
    renderSaadPlayerHub();
  };

  const content = view.querySelector("#sv4-player-content");

  if (state.playerSubTab === "video") {
    let html = "";
    if (recents.length > 0) {
      const hero = recents[0];
      const pct = hero.duration ? Math.min(100, Math.round((hero.position / hero.duration) * 100)) : 0;
      html += `
        <div class="sv4-section-title" style="margin-top:4px;">متابعة المشاهدة</div>
        <div class="sv4-hero-resume" data-play-recent="0">
          <img class="sv4-hero-thumb" src="${hero.thumb || ""}" onerror="this.style.visibility='hidden'" />
          <div style="flex:1;min-width:0;">
            <div style="font-size:13.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${hero.title}</div>
            <div style="font-size:11.5px;opacity:0.85;margin:4px 0 6px;">${formatClock(hero.position)} / ${formatClock(hero.duration)}</div>
            <div class="sv4-progress-bar"><div class="sv4-progress-fill" style="width:${pct}%;background:#38bdf8;"></div></div>
          </div>
          <span style="font-size:20px;">▶</span>
        </div>
      `;

      if (recents.length > 1) {
        html += `<div class="sv4-recent-strip">` + recents.slice(1).map((v, i) => {
          const p = v.duration ? Math.min(100, Math.round((v.position / v.duration) * 100)) : 0;
          return `
            <div class="sv4-recent-card" data-play-recent="${i + 1}">
              <img src="${v.thumb || ""}" onerror="this.style.visibility='hidden'" />
              <div class="sv4-progress-bar"><div class="sv4-progress-fill" style="width:${p}%;"></div></div>
              <div style="padding:7px 8px;">
                <div style="font-size:11.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${v.title}</div>
                <div style="font-size:10px;color:var(--sv4-muted);">${formatClock(v.position)}</div>
              </div>
            </div>
          `;
        }).join("") + `</div>`;
      }
    }

    html += `<div class="sv4-section-title">مجلدات الفيديو على جهازك</div>`;
    if (state.mediaFolders.video.length === 0) {
      html += `
        <div class="sv4-group" style="padding:20px;text-align:center;">
          <div style="font-size:13.5px;font-weight:700;margin-bottom:6px;">لم تُحمَّل مجلدات الفيديو بعد</div>
          <div style="font-size:12px;color:var(--sv4-muted);margin-bottom:12px;">امنح إذن الوصول للوسائط ليعرض Saad Player مجلداتك ويحفظ موضع المشاهدة تلقائياً.</div>
          <button type="button" id="sv4-grant-media" class="sv4-install-cta primary">منح صلاحية الوصول للوسائط</button>
        </div>
      `;
    } else {
      html += state.mediaFolders.video.map((f, idx) => `
        <div class="sv4-media-row" data-vfolder="${idx}">
          <span style="font-size:24px;">📁</span>
          <div style="flex:1;min-width:0;">
            <div style="font-size:14px;font-weight:800;">${f.name}</div>
            <div style="font-size:11.5px;color:var(--sv4-muted);">${(f.items || []).length} فيديو</div>
          </div>
          <span style="color:var(--sv4-muted);">‹</span>
        </div>
      `).join("");
    }
    content.innerHTML = html;

    content.querySelectorAll("[data-play-recent]").forEach(el => {
      el.onclick = () => {
        const item = recents[Number(el.dataset.playRecent)];
        if (item) {
          const folderObj = state.mediaFolders.video.find(f => f.name === item.folder);
          launchNativeVideo(item, folderObj?.items || [item]);
        }
      };
    });
    const grantBtn = content.querySelector("#sv4-grant-media");
    if (grantBtn) grantBtn.onclick = async () => {
      if (plugin?.requestPermissions) {
        await plugin.requestPermissions();
        state.mediaFolders.loaded = false;
        renderSaadPlayerHub();
      }
    };
    content.querySelectorAll("[data-vfolder]").forEach(row => {
      row.onclick = () => openFolderItems(state.mediaFolders.video[Number(row.dataset.vfolder)], "video");
    });
  } else {
    let html = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin:6px 4px 8px;">
        <span class="sv4-section-title" style="margin:0;">قوائم التشغيل المخصصة</span>
        <button type="button" id="sv4-new-pl" style="border:none;background:var(--sv4-primary-soft);color:var(--sv4-primary);padding:5px 11px;border-radius:999px;font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;">+ قائمة جديدة</button>
      </div>
    `;
    if (playlists.length === 0) {
      html += `<div class="sv4-group" style="padding:14px;font-size:12.5px;color:var(--sv4-muted);text-align:center;margin-bottom:14px;">أنشئ قوائمك الخاصة (قرآن كريم، محاضرات، صوتيات...)</div>`;
    } else {
      html += playlists.map((pl, idx) => `
        <div class="sv4-media-row" data-pl="${idx}">
          <span style="font-size:22px;">🎵</span>
          <div style="flex:1;">
            <div style="font-size:13.5px;font-weight:800;">${pl.name}</div>
            <div style="font-size:11.5px;color:var(--sv4-muted);">${(pl.items || []).length} ملف صوتي</div>
          </div>
        </div>
      `).join("");
    }

    html += `<div class="sv4-section-title">مجلدات الصوتيات على جهازك</div>`;
    html += state.mediaFolders.audio.length
      ? state.mediaFolders.audio.map((f, idx) => `
          <div class="sv4-media-row" data-afolder="${idx}">
            <span style="font-size:22px;">📂</span>
            <div style="flex:1;">
              <div style="font-size:13.5px;font-weight:800;">${f.name}</div>
              <div style="font-size:11.5px;color:var(--sv4-muted);">${(f.items || []).length} ملف صوتي</div>
            </div>
          </div>
        `).join("")
      : `<div class="sv4-group" style="padding:14px;font-size:12.5px;color:var(--sv4-muted);text-align:center;">اضغط تحديث بعد منح صلاحية الوسائط لعرض الصوتيات.</div>`;

    content.innerHTML = html;

    content.querySelector("#sv4-new-pl").onclick = () => {
      const name = prompt("اسم قائمة التشغيل الجديدة (مثال: قرآن كريم):");
      if (!name || !name.trim()) return;
      playlists.push({ id: "pl_" + Date.now(), name: name.trim(), items: [] });
      saveJson(LS_KEYS.AUDIO_PLAYLISTS, playlists);
      renderSaadPlayerHub();
    };
    content.querySelectorAll("[data-afolder]").forEach(row => {
      row.onclick = () => openFolderItems(state.mediaFolders.audio[Number(row.dataset.afolder)], "audio");
    });
  }
}

function openFolderItems(folder, kind) {
  const content = document.getElementById("sv4-player-content");
  if (!content || !folder) return;
  const items = folder.items || [];
  content.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
      <button type="button" id="sv4-back-folders" class="sv4-icon-btn">→</button>
      <div style="font-size:15px;font-weight:800;">${folder.name} (${items.length})</div>
    </div>
    ${items.map((it, idx) => `
      <div class="sv4-media-row" data-mitem="${idx}">
        <span style="font-size:20px;">${kind === "video" ? "🎬" : "🎧"}</span>
        <div style="flex:1;min-width:0;">
          <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${it.title}</div>
          <div style="font-size:11px;color:var(--sv4-muted);">${it.position > 2 ? formatClock(it.position) + " / " : ""}${formatClock(it.duration)}</div>
        </div>
      </div>
    `).join("")}
  `;
  content.querySelector("#sv4-back-folders").onclick = renderSaadPlayerHub;
  content.querySelectorAll("[data-mitem]").forEach(row => {
    row.onclick = () => {
      const item = items[Number(row.dataset.mitem)];
      if (kind === "video") launchNativeVideo(item, items);
      else launchNativeAudio(item, items);
    };
  });
}

async function launchNativeVideo(item, folderPlaylist) {
  const plugin = window.Capacitor?.Plugins?.SaadPlayer;
  if (plugin?.playVideo) {
    const res = await plugin.playVideo({
      uri: item.uri,
      title: item.title,
      folder: item.folder || "",
      playlist: folderPlaylist
    });
    if (res && typeof res.position === "number") {
      recordWatchedVideo({
        uri: res.uri || item.uri,
        title: res.title || item.title,
        folder: res.folder || item.folder || "",
        thumb: item.thumb || "",
        position: res.position,
        duration: res.duration || item.duration
      });
      state.mediaFolders.loaded = false;
      renderSaadPlayerHub();
    }
  }
}

async function launchNativeAudio(item, playlist) {
  const plugin = window.Capacitor?.Plugins?.SaadPlayer;
  if (plugin?.playAudio) {
    await plugin.playAudio({ uri: item.uri, title: item.title, playlist });
  }
}

/* =========================================================
   9. تحسين بطاقات البودكاست + حفظ الموضع في الأندرويد
   ========================================================= */
function enhancePodcastUX() {
  document.addEventListener("click", (e) => {
    const card = e.target.closest(".podcast-card, .episode-card, [data-episode-id]");
    if (!card || e.target.closest("button, a, .download-btn")) return;
    const epId = card.dataset.episodeId || card.getAttribute("data-id");
    if (epId && typeof window.openEpisodeDetails === "function") {
      window.openEpisodeDetails(epId);
    } else {
      const title = card.querySelector("h3, h4, .episode-title, .title")?.textContent?.trim() || "تفاصيل الحلقة";
      const desc = card.querySelector("p, .episode-desc, .desc")?.textContent?.trim() || "";
      const img = card.querySelector("img")?.src || "";
      const playBtn = card.querySelector(".play-btn, [data-action='play'], button");
      openEpisodeModal({ title, desc, img, onPlay: () => playBtn?.click() });
    }
  });

  setInterval(() => {
    const audio = document.querySelector("audio");
    if (audio && !audio.paused && audio.src && audio.currentTime > 2) {
      const sec = Math.floor(audio.currentTime);
      const positions = loadJson(LS_KEYS.PODCAST_POS, {});
      positions[audio.src] = sec;
      saveJson(LS_KEYS.PODCAST_POS, positions);
      if (window.Capacitor?.Plugins?.SaadPlayer?.savePlaybackPosition) {
        window.Capacitor.Plugins.SaadPlayer.savePlaybackPosition({ key: audio.src, position: sec }).catch(() => {});
      }
    }
  }, 3000);

  document.addEventListener("loadedmetadata", async (e) => {
    if (e.target && e.target.tagName === "AUDIO" && e.target.src) {
      const positions = loadJson(LS_KEYS.PODCAST_POS, {});
      let saved = positions[e.target.src] || 0;
      if (!saved && window.Capacitor?.Plugins?.SaadPlayer?.getPlaybackPosition) {
        try {
          const r = await window.Capacitor.Plugins.SaadPlayer.getPlaybackPosition({ key: e.target.src });
          if (r?.position) saved = r.position;
        } catch {}
      }
      if (saved > 3 && saved < (e.target.duration || Infinity) - 5) {
        e.target.currentTime = saved;
      }
    }
  }, true);
}

function openEpisodeModal({ title, desc, img, onPlay }) {
  const modal = document.createElement("div");
  modal.className = "sv4-sheet-overlay open";
  modal.innerHTML = `
    <div class="sv4-sheet">
      <div class="sv4-sheet-head">
        <h3>تفاصيل الحلقة</h3>
        <button type="button" class="sv4-icon-btn" id="sv4-ep-close">×</button>
      </div>
      <div class="sv4-sheet-body" style="text-align:center;">
        ${img ? `<img src="${img}" style="width:140px;height:140px;border-radius:18px;object-fit:cover;margin-bottom:12px;" />` : ""}
        <h3 style="margin:0 0 8px;font-size:17px;">${title}</h3>
        <p style="font-size:13px;color:var(--sv4-muted);line-height:1.7;margin:0 0 18px;">${desc || "اضغط تشغيل للاستماع مع حفظ تلقائي لموضع التوقف."}</p>
        <button type="button" id="sv4-ep-play" class="sv4-install-cta primary">▶ تشغيل / استئناف الحلقة</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  modal.querySelector("#sv4-ep-close").onclick = () => modal.remove();
  modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
  modal.querySelector("#sv4-ep-play").onclick = () => { modal.remove(); onPlay?.(); };
}

function showDownloadProgress(title, percent) {
  let toast = document.getElementById("saad-v4-dl-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "saad-v4-dl-toast";
    document.body.appendChild(toast);
  }
  toast.classList.add("show");
  toast.innerHTML = `
    <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;margin-bottom:6px;">
      <span>جاري التحميل: ${title}</span>
      <span>${percent}%</span>
    </div>
    <div class="sv4-progress-bar"><div class="sv4-progress-fill" style="width:${percent}%;background:#38bdf8;"></div></div>
  `;
  if (percent >= 100) setTimeout(() => toast.classList.remove("show"), 2000);
}

/* =========================================================
   10. المزامنة الخلفية مع Firestore (SDK + REST Fallback)
   ========================================================= */
async function applyRemotePlatform(remote) {
  if (!remote) return;
  const logoChanged = remote.logoUrl && (remote.logoUrl !== state.platform.logoUrl || remote.logoUpdatedAt !== state.platform.logoUpdatedAt);
  state.platform = { ...DEFAULT_PLATFORM, ...state.platform, ...remote };
  saveJson(LS_KEYS.PLATFORM, state.platform);

  if (logoChanged || (remote.logoUrl && !localStorage.getItem(LS_KEYS.LOGO_DATA))) {
    cacheLogoLocally(remote.logoUrl);
  }
  renderBottomNav();
  if (!isNativeApp()) initWebStorefront();
}

async function backgroundCloudSync() {
  // 1) جلب فوري عبر REST لضمان عمل الويب حتى لو توقف app.js
  try {
    const restSettings = await fetchRestDoc("settings/platform_v4");
    if (restSettings) await applyRemotePlatform(restSettings);
  } catch {}

  if (!isNativeApp()) {
    setTimeout(renderFallbackWebCatalogIfEmpty, 700);
  }

  // 2) مزامنة الحساب والملفات الشخصية عبر Firebase SDK إن كان مفعّلاً
  try {
    const fbLocal = await import("./firebase-local.js");
    const appMod = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js").catch(() => null);
    const app = appMod?.getApps ? appMod.getApps()[0] : null;
    if (!app) return;

    const db = fbLocal.getFirestore(app);
    const auth = fbLocal.getAuth(app);
    state.db = db;
    state.fsMod = fbLocal;

    fbLocal.onAuthStateChanged(auth, async (user) => {
      state.currentUser = user || null;
      updateHeaderAccountAvatar();
      if (!user) return;
      try {
        const uSnap = await fbLocal.getDoc(fbLocal.doc(db, "users", user.uid));
        if (uSnap.exists()) {
          const d = uSnap.data();
          state.isSubscribed = Boolean(d.isSubscribed || d.subscriptionActive || d.plan === "pro");
          if (Array.isArray(d.profilesV4) && d.profilesV4.length > 0) {
            const map = new Map();
            d.profilesV4.forEach(p => map.set(p.id, p));
            state.profiles.forEach(p => map.set(p.id, p));
            state.profiles = Array.from(map.values());
            saveJson(LS_KEYS.PROFILES, state.profiles);
          }
          if (d.mainPinHash && !localStorage.getItem(LS_KEYS.MAIN_PIN)) {
            localStorage.setItem(LS_KEYS.MAIN_PIN, d.mainPinHash);
          }
          if (typeof d.kidsStars === "number" && d.kidsStars > getKidsStars()) {
            localStorage.setItem(LS_KEYS.KIDS_STARS, String(d.kidsStars));
          }
          applyKidsModeUI();
        }
        syncProfilesToCloud();
      } catch {}
    });
  } catch {}
}

/* =========================================================
   11. التشغيل الفوري (Non-Blocking Boot)
   ========================================================= */
function bootV4() {
  ensureDefaultProfiles();

  const cachedLogo = localStorage.getItem(LS_KEYS.LOGO_DATA) || state.platform.logoUrl;
  if (cachedLogo) applyUnifiedLogo(cachedLogo);

  mountHeaderAccountButton();
  mountSaadPlayerView();
  applyKidsModeUI();
  renderBottomNav();
  enhancePodcastUX();

  if (!isNativeApp()) {
    initWebStorefront();
    setTimeout(purgeLegacyWebGate, 300);
    setTimeout(purgeLegacyWebGate, 1000);
  }

  const mainPin = localStorage.getItem(LS_KEYS.MAIN_PIN);
  if (mainPin && state.activeProfileId === "main" && !sessionStorage.getItem("saad_v4_unlocked")) {
    openPinPad({
      title: "الملف الرئيسي محمي",
      subtitle: "أدخل الرمز المكون من 4 أرقام للمتابعة",
      mode: "verify",
      expectedPin: mainPin,
      onSuccess: () => sessionStorage.setItem("saad_v4_unlocked", "1")
    });
  }

  setInterval(() => {
    if (getActiveProfile()?.type === "kids" && document.visibilityState === "visible") {
      awardKidsStar(1);
    }
  }, 300000);

  setTimeout(backgroundCloudSync, 400);
}

window.SaadV4 = {
  getShareUrl,
  openSettings: openSettingsSheet,
  openPinPad,
  recordWatchedVideo,
  showDownloadProgress,
  awardKidsStar,
  setOfflineMode,
  getPlatform: () => state.platform
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootV4);
} else {
  bootV4();
}
