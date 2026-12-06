/**
 * تطبيق «ص» — وحدة الترقيات المعيارية v4 (v4-modules.js)
 * - الشعار الموحد (0ms Cache) + الدومين الديناميكي + الموقع العام للزوار (SEO)
 * - الشريط السفلي القياسي + الوحدات المغلقة افتراضياً + الوضع الذكي للأوفلاين
 * - لوحة أرقام PIN المدمجة + الملفات الشخصية المحفوظة دائماً + وضع الأطفال ونجوم القراءة
 * - وكيل CORS التلقائي لفتح الكتب السحابية عبر saad-bridge
 */

const LS_V4 = {
  PLATFORM: "saad_v4_platform_cfg",
  LOGO_B64: "saad_v4_logo_b64",
  MODULES: "saad_v4_modules_prefs",
  PROFILES: "saad_v4_persistent_profiles",
  ACTIVE_PROFILE: "saad_v4_active_profile_id",
  MAIN_PIN: "saad_v4_main_pin",
  KIDS_STARS: "saad_v4_kids_stars"
};

const DEFAULT_MODULES = {
  podcast: false,
  localFiles: false,
  curriculum: false,
  saadPlayer: false
};

const DEFAULT_PLATFORM_V4 = {
  bridgeUrl: "",
  publicDomain: "https://a1hmedrashad.github.io/saad-app",
  downloadSource: "direct_apk",
  apkUrl: "",
  latestVersion: "4.0.0",
  latestVersionCode: 4,
  releaseNotes: "",
  forceUpdate: false,
  logoUrl: "",
  logoUpdatedAt: 0,
  tagline: "ص — عالمك المتكامل للقراءة، البودكاست، والوسائط",
  enableCurriculum: false,
  webStorefrontEnabled: true,
  allowWebLocalReader: true
};

function readLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    const parsed = JSON.parse(raw);
    return Array.isArray(fallback)
      ? (Array.isArray(parsed) ? parsed : structuredClone(fallback))
      : { ...fallback, ...(parsed || {}) };
  } catch {
    return structuredClone(fallback);
  }
}

function writeLS(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
}

/* أزرار مصادر التحميل بأيقونات SVG رسمية نظيفة (صفر إيموجي) */
export function getDownloadSourceMeta(source) {
  switch (source) {
    case "google_play":
      return {
        label: "احصل عليه من Google Play",
        short: "Google Play",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 20.5v-17c0-.8.9-1.3 1.6-.9l14.8 8.5c.7.4.7 1.4 0 1.8L4.6 21.4c-.7.4-1.6-.1-1.6-.9z"/></svg>`
      };
    case "app_gallery":
      return {
        label: "تحميل من AppGallery",
        short: "AppGallery",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 2h12a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4zm3 7a3 3 0 0 0 6 0h-1.5a1.5 1.5 0 0 1-3 0H9z"/></svg>`
      };
    case "external":
      return {
        label: "ثبّت تطبيق ص الرسمي",
        short: "تثبيت التطبيق",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16"/></svg>`
      };
    default:
      return {
        label: "ثبّت تطبيق ص (APK مباشر)",
        short: "تحميل APK",
        svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.6 9.48l1.84-3.18a.5.5 0 1 0-.86-.5l-1.88 3.24a11.3 11.3 0 0 0-9.4 0L5.42 5.8a.5.5 0 1 0-.86.5L6.4 9.48A10.7 10.7 0 0 0 1 18h22a10.7 10.7 0 0 0-5.4-8.52zM7 15a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm10 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/></svg>`
      };
  }
}

export function createV4Controller({
  state,
  $,
  escapeHtml,
  isRunningInNativeApp,
  isEffectiveOffline,
  getProMembershipInfo,
  getSaadBridgeUrl,
  showToast,
  navigateToView,
  onProfileSwitched,
  onModulesChanged,
  onRequestSaadPlayerPerm,
  syncProfilesCloud
}) {
  let platformV4 = readLS(LS_V4.PLATFORM, DEFAULT_PLATFORM_V4);
  let modulePrefs = readLS(LS_V4.MODULES, DEFAULT_MODULES);
  let mainPin = localStorage.getItem(LS_V4.MAIN_PIN) || "";
  let kidsStars = Number(localStorage.getItem(LS_V4.KIDS_STARS) || 0);

  function getPlatform() { return platformV4; }
  function getModules() { return modulePrefs; }
  function getMainPin() { return mainPin; }
  function getKidsStars() { return kidsStars; }

  function isWebStorefrontMode() {
    return !isRunningInNativeApp() && platformV4.webStorefrontEnabled !== false;
  }

  function isCurriculumAllowedByAdmin() {
    if (typeof platformV4.enableCurriculum === "boolean") return platformV4.enableCurriculum;
    return state.appSettings?.curriculaEnabled === true;
  }

  /* ---------- 1. الدومين المرن والموقع العام للزوار (SEO) ---------- */
  function getPublicBaseDomain() {
    const dom = String(platformV4.publicDomain || "").trim().replace(/\/+$/, "");
    return dom || window.location.origin;
  }

  function buildFlexibleShareUrl(type, id = "") {
    const base = getPublicBaseDomain();
    if (!type || type === "app") return base;
    return `${base}/?openType=${encodeURIComponent(type)}&openId=${encodeURIComponent(id)}`;
  }

  function applySeoAndWebStrip() {
    const strip = $("web-install-strip");
    if (isRunningInNativeApp() || platformV4.webStorefrontEnabled === false) {
      strip?.classList.add("hidden");
      return;
    }

    const meta = getDownloadSourceMeta(platformV4.downloadSource);
    const dlUrl = String(platformV4.apkUrl || state.appSettings?.appDownloadUrl || "").trim();

    if (strip) {
      strip.classList.remove("hidden");
      if ($("web-strip-icon")) $("web-strip-icon").innerHTML = meta.svg;
      if ($("web-strip-label")) $("web-strip-label").textContent = meta.short;
      const cta = $("web-strip-cta");
      if (cta) {
        cta.href = dlUrl || "#";
        cta.onclick = (e) => {
          if (!dlUrl) {
            e.preventDefault();
            showToast("رابط التحميل غير مضبوط", "أضف رابط APK أو المتجر من مركز إدارة ص v4.", "info");
          }
        };
      }
    }

    const desc = platformV4.tagline || DEFAULT_PLATFORM_V4.tagline;
    const setMeta = (attr, key, val) => {
      if (!val) return;
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", val);
    };
    setMeta("name", "description", desc);
    setMeta("property", "og:title", state.appSettings?.appName ? `منصة ${state.appSettings.appName}` : "منصة ص");
    setMeta("property", "og:description", desc);
    setMeta("property", "og:type", "website");
    setMeta("property", "og:url", getPublicBaseDomain());
    if (platformV4.logoUrl) setMeta("property", "og:image", platformV4.logoUrl);

    let ld = document.getElementById("saad-v4-jsonld");
    if (!ld) {
      ld = document.createElement("script");
      ld.id = "saad-v4-jsonld";
      ld.type = "application/ld+json";
      document.head.appendChild(ld);
    }
    ld.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: state.appSettings?.appName || "منصة ص",
      description: desc,
      url: getPublicBaseDomain(),
      inLanguage: "ar"
    });
  }

  /* ---------- 2. الشعار الموحد في كل زاوية (0ms Local Cache) ---------- */
  function applyLogoSrcEverywhere(src) {
    if (!src) return;
    const logoImg = $("app-custom-logo");
    const defaultMark = $("app-default-logo");
    if (logoImg && defaultMark) {
      logoImg.src = src;
      logoImg.classList.remove("hidden");
      defaultMark.classList.add("hidden");
    }

    const loaderBox = $("loader-brand-box");
    if (loaderBox) {
      loaderBox.style.background = "var(--glass-strong-bg)";
      loaderBox.innerHTML = `<img src="${escapeHtml(src)}" alt="ص" style="width:100%;height:100%;object-fit:contain;padding:6px;" />`;
    }

    const webLogo = $("web-strip-logo");
    if (webLogo) {
      webLogo.src = src;
      webLogo.classList.remove("hidden");
    }

    document.querySelectorAll(".about-saad-head .saad-glyph-mini").forEach((el) => {
      el.style.background = "transparent";
      el.innerHTML = `<img src="${escapeHtml(src)}" alt="ص" style="width:100%;height:100%;object-fit:contain;border-radius:10px;" />`;
    });

    $("app-favicon")?.setAttribute("href", src);
    $("app-apple-icon")?.setAttribute("href", src);
  }

  async function cacheLogoDataUrl(url) {
    if (!url) return;
    try {
      const bridge = getSaadBridgeUrl();
      let res;
      try { res = await fetch(url); } catch {
        if (bridge) res = await fetch(`${bridge}/proxy?url=${encodeURIComponent(url)}`);
      }
      if (!res || !res.ok) return;
      const blob = await res.blob();
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string" && reader.result.startsWith("data:image")) {
          try { localStorage.setItem(LS_V4.LOGO_B64, reader.result); } catch { /* ignore */ }
          applyLogoSrcEverywhere(reader.result);
        }
      };
      reader.readAsDataURL(blob);
    } catch { /* ignore */ }
  }

  function applyCachedLogoImmediately() {
    const cached = localStorage.getItem(LS_V4.LOGO_B64) || platformV4.logoUrl || state.appSettings?.logoUrl || "";
    if (cached) applyLogoSrcEverywhere(cached);
  }

  function ingestRemotePlatformV4(remote) {
    if (!remote || typeof remote !== "object") return;
    const prevLogo = platformV4.logoUrl;
    const prevTs = platformV4.logoUpdatedAt;
    platformV4 = { ...DEFAULT_PLATFORM_V4, ...platformV4, ...remote };
    writeLS(LS_V4.PLATFORM, platformV4);

    // مزامنة الحقول المشتركة مع appSettings لضمان توافق كل أجزاء التطبيق
    if (platformV4.bridgeUrl) state.appSettings.saadBridgeUrl = platformV4.bridgeUrl;
    if (platformV4.apkUrl) state.appSettings.appDownloadUrl = platformV4.apkUrl;
    if (platformV4.logoUrl) state.appSettings.logoUrl = platformV4.logoUrl;
    if (platformV4.latestVersion) state.appSettings.latestVersionName = platformV4.latestVersion;
    if (platformV4.latestVersionCode) state.appSettings.latestVersionCode = Number(platformV4.latestVersionCode);
    if (platformV4.releaseNotes) state.appSettings.releaseNotes = platformV4.releaseNotes;
    if (typeof platformV4.forceUpdate === "boolean") state.appSettings.forceUpdate = platformV4.forceUpdate;
    if (typeof platformV4.enableCurriculum === "boolean") state.appSettings.curriculaEnabled = platformV4.enableCurriculum;

    if (platformV4.logoUrl && (platformV4.logoUrl !== prevLogo || platformV4.logoUpdatedAt !== prevTs || !localStorage.getItem(LS_V4.LOGO_B64))) {
      cacheLogoDataUrl(platformV4.logoUrl);
    }

    applySeoAndWebStrip();
    applyDockAndModuleVisibility();
  }

  /* ---------- 3. وكيل فتح الكتب السحابية عبر saad-bridge ---------- */
  async function fetchWithBridgeFallback(url, headers = {}) {
    try {
      const res = await fetch(url, { headers });
      if (res.ok) return res;
    } catch { /* fallback to proxy */ }

    const bridge = getSaadBridgeUrl();
    if (bridge && url.startsWith("https://") && !url.startsWith(bridge)) {
      const proxied = `${bridge}/proxy?url=${encodeURIComponent(url)}`;
      const res2 = await fetch(proxied);
      if (res2.ok) return res2;
      throw new Error(`تعذّر فتح الكتاب عبر الجسر (رمز ${res2.status})`);
    }
    throw new Error("تعذّر تحميل ملف الكتاب من الخادم.");
  }

  /* ---------- 4. لوحة الأرقام المدمجة (4 أرقام PIN) ---------- */
  function openPinPad({ title = "أدخل الرمز السري", subtitle = "أدخل الأرقام الأربعة للمتابعة", mode = "verify", expectedPin = "", onSuccess }) {
    const overlay = $("saad-pin-pad-overlay");
    const titleEl = $("saad-pin-title");
    const subEl = $("saad-pin-sub");
    const errEl = $("saad-pin-error");
    const dotsWrap = $("saad-pin-dots");
    const keypad = $("saad-pin-keypad");
    if (!overlay || !keypad) return;

    const dots = dotsWrap.querySelectorAll(".saad-pin-dot");
    let entered = "";
    let firstPass = "";

    titleEl.textContent = title;
    subEl.textContent = subtitle;
    errEl.textContent = "";

    const paint = () => dots.forEach((d, idx) => d.classList.toggle("filled", idx < entered.length));
    const fail = (msg) => {
      errEl.textContent = msg;
      dotsWrap.classList.remove("shake");
      void dotsWrap.offsetWidth;
      dotsWrap.classList.add("shake");
      entered = "";
      paint();
    };
    const cleanup = () => {
      keypad.removeEventListener("click", onPress);
      overlay.classList.add("hidden");
    };

    const onPress = (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      errEl.textContent = "";

      if (btn.dataset.pinAct === "cancel") return cleanup();
      if (btn.dataset.pinAct === "back") {
        entered = entered.slice(0, -1);
        return paint();
      }
      if (btn.dataset.pinDigit && entered.length < 4) {
        entered += btn.dataset.pinDigit;
        paint();
        if (entered.length === 4) {
          setTimeout(() => {
            if (mode === "verify") {
              if (entered === expectedPin) {
                cleanup();
                onSuccess?.(entered);
              } else {
                fail("الرمز غير صحيح، حاول مرة أخرى");
              }
            } else {
              if (!firstPass) {
                firstPass = entered;
                entered = "";
                subEl.textContent = "أعد إدخال الأرقام الأربعة للتأكيد";
                paint();
              } else if (entered === firstPass) {
                cleanup();
                onSuccess?.(entered);
              } else {
                firstPass = "";
                subEl.textContent = subtitle;
                fail("الرمزان غير متطابقين، أعد المحاولة");
              }
            }
          }, 120);
        }
      }
    };

    paint();
    keypad.addEventListener("click", onPress);
    overlay.classList.remove("hidden");
  }

  function setMainPin(newPin) {
    mainPin = String(newPin || "");
    if (mainPin) localStorage.setItem(LS_V4.MAIN_PIN, mainPin);
    else localStorage.removeItem(LS_V4.MAIN_PIN);
    syncMainPinLabel();
    syncProfilesCloud?.();
  }

  function syncMainPinLabel() {
    const el = $("main-pin-status-sub");
    if (el) {
      el.textContent = mainPin
        ? "مفعّل — الملف الرئيسي ووضع ولي الأمر محميان برمز من 4 أرقام"
        : "يحمي ملفك الرئيسي ويقفل الخروج من وضع الأطفال";
    }
  }

  function handleManageMainPinClick() {
    if (mainPin) {
      openPinPad({
        title: "التحقق من الرمز الحالي",
        subtitle: "أدخل الرمز الحالي لتغييره أو إلغائه",
        mode: "verify",
        expectedPin: mainPin,
        onSuccess: () => {
          if (confirm("اضغط (موافق) لتعيين رمز جديد، أو (إلغاء) لإزالة القفل نهائياً.")) {
            openPinPad({
              title: "تعيين رمز جديد",
              subtitle: "اختر 4 أرقام للملف الرئيسي",
              mode: "setup",
              onSuccess: (p) => {
                setMainPin(p);
                renderProfilesStrip();
                showToast("تم تحديث رمز الملف الرئيسي", "", "success", 2200);
              }
            });
          } else {
            setMainPin("");
            renderProfilesStrip();
            showToast("تمت إزالة رمز الملف الرئيسي", "", "info", 2200);
          }
        }
      });
    } else {
      openPinPad({
        title: "قفل الملف الرئيسي",
        subtitle: "اختر 4 أرقام لحماية ملفك الرئيسي ووضع الأطفال",
        mode: "setup",
        onSuccess: (p) => {
          setMainPin(p);
          renderProfilesStrip();
          showToast("تم تفعيل رمز الملف الرئيسي", "", "success", 2200);
        }
      });
    }
  }

  /* ---------- 5. الملفات الشخصية الدائمة + وضع الأطفال + نجوم القراءة ---------- */
  function ensurePersistentProfiles() {
    let saved = readLS(LS_V4.PROFILES, []);
    if (!saved.length || !saved.some((p) => p.id === "main")) {
      saved = [{ id: "main", name: state.user?.displayName || "الملف الرئيسي", kids: false, pin: "" }];
      writeLS(LS_V4.PROFILES, saved);
    }
    // دمج ذكي مع state.subProfiles دون حذف الملفات المحلية أبداً
    const mergedMap = new Map();
    saved.forEach((p) => mergedMap.set(p.id, p));
    (state.subProfiles || []).forEach((p) => { if (p?.id) mergedMap.set(p.id, p); });
    state.subProfiles = Array.from(mergedMap.values());
    writeLS(LS_V4.PROFILES, state.subProfiles);

    const savedActive = localStorage.getItem(LS_V4.ACTIVE_PROFILE) || "main";
    state.activeSubProfileId = state.subProfiles.some((p) => p.id === savedActive) ? savedActive : "main";
  }

  function persistProfiles(list) {
    if (Array.isArray(list) && list.length) state.subProfiles = list;
    writeLS(LS_V4.PROFILES, state.subProfiles);
    localStorage.setItem(LS_V4.ACTIVE_PROFILE, state.activeSubProfileId || "main");
    syncProfilesCloud?.();
  }

  function isKidsActive() {
    const active = state.subProfiles.find((p) => p.id === state.activeSubProfileId);
    return Boolean(active?.kids);
  }

  function awardKidsStars(amount = 1) {
    kidsStars += amount;
    localStorage.setItem(LS_V4.KIDS_STARS, String(kidsStars));
    if ($("kids-stars-count")) $("kids-stars-count").textContent = String(kidsStars);
    syncProfilesCloud?.();
  }

  function applyKidsAndAvatarUI() {
    const active = state.subProfiles.find((p) => p.id === state.activeSubProfileId) || state.subProfiles[0];
    const kids = Boolean(active?.kids);
    document.body.classList.toggle("kids-mode-active", kids);

    const bar = $("kids-top-bar");
    bar?.classList.toggle("hidden", !kids);
    if (kids) {
      if ($("kids-greeting")) $("kids-greeting").textContent = `أهلاً ${active.name}`;
      if ($("kids-stars-count")) $("kids-stars-count").textContent = String(kidsStars);
    }

    const topBtn = $("btn-topbar-profile");
    if (topBtn) {
      const photo = state.userDoc?.photoDataUrl || state.user?.photoURL || "";
      if (photo && active?.id === "main") {
        topBtn.innerHTML = `<img src="${escapeHtml(photo)}" alt="حسابي" />`;
      } else if (active && active.id !== "main") {
        topBtn.textContent = (active.name || "ص").slice(0, 1);
      } else {
        topBtn.innerHTML = `<span class="ms-icon">person</span>`;
      }
    }

    applyDockAndModuleVisibility();
  }

  function switchToProfile(profId, bypassPin = false) {
    const target = state.subProfiles.find((p) => p.id === profId);
    if (!target) return;

    const returningToMain = target.id === "main" && state.activeSubProfileId !== "main";
    if (!bypassPin && returningToMain && mainPin) {
      openPinPad({
        title: "وضع ولي الأمر",
        subtitle: "أدخل رمز الملف الرئيسي (4 أرقام) للخروج من وضع الأطفال",
        mode: "verify",
        expectedPin: mainPin,
        onSuccess: () => switchToProfile(profId, true)
      });
      return;
    }

    if (!bypassPin && target.id !== "main" && target.pin) {
      openPinPad({
        title: `ملف ${target.name}`,
        subtitle: "أدخل رمز هذا الملف (4 أرقام)",
        mode: "verify",
        expectedPin: target.pin,
        onSuccess: () => switchToProfile(profId, true)
      });
      return;
    }

    state.activeSubProfileId = target.id;
    localStorage.setItem(LS_V4.ACTIVE_PROFILE, target.id);
    applyKidsAndAvatarUI();
    onProfileSwitched?.(target);
    if (target.kids) navigateToView("discover", true);
    showToast("تم التبديل", `الملف النشط الآن: ${target.name}`, "success", 1800);
  }

  function getMaxAllowedProfiles() {
    return getProMembershipInfo().isPro ? 5 : 2;
  }

  function renderProfilesStrip() {
    const wrap = $("profiles-strip-v4");
    if (!wrap) return;
    const maxCount = getMaxAllowedProfiles();
    const canAdd = state.subProfiles.length < maxCount;

    wrap.innerHTML = state.subProfiles.map((p) => {
      const isAct = p.id === state.activeSubProfileId;
      const isMain = p.id === "main";
      return `
        <div class="profile-tile-v4 ${isAct ? "active" : ""}" data-v4-prof="${escapeHtml(p.id)}">
          <div class="profile-tile-avatar ${p.kids ? "is-kids" : ""}">
            ${p.kids ? `<span class="ms-icon">child_care</span>` : escapeHtml((p.name || "ص").slice(0, 1))}
          </div>
          <div class="profile-tile-name">${escapeHtml(p.name)}</div>
          <div class="profile-tile-tag">
            ${isMain ? (mainPin ? `<span class="ms-icon">lock</span><span>محمي</span>` : "رئيسي") : (p.kids ? "أطفال" : "إضافي")}
          </div>
        </div>`;
    }).join("") + `
      <div class="profile-tile-v4 is-add" id="btn-v4-add-profile">
        <div class="profile-tile-avatar is-add"><span class="ms-icon">add</span></div>
        <div class="profile-tile-name">${canAdd ? "ملف جديد" : "ترقية Pro"}</div>
        <div class="profile-tile-tag">${canAdd ? `${state.subProfiles.length}/${maxCount}` : "حتى 5 ملفات"}</div>
      </div>`;

    wrap.querySelectorAll("[data-v4-prof]").forEach((tile) => {
      tile.addEventListener("click", () => switchToProfile(tile.dataset.v4Prof));
    });

    wrap.querySelector("#btn-v4-add-profile")?.addEventListener("click", () => {
      if (!canAdd) {
        return showToast("ملف إضافي واحد مجاني للجميع", "باقة ص Pro تتيح حتى 5 ملفات شخصية مع مزامنة سحابية.", "info", 3600);
      }
      $("btn-open-profiles-modal")?.click();
    });
  }

  /* ---------- 6. الشريط السفلي القياسي والوضع الذكي للأوفلاين ---------- */
  function applyDockAndModuleVisibility() {
    const kids = isKidsActive();
    const offline = isEffectiveOffline();
    const currAllowed = isCurriculumAllowedByAdmin();
    const allowWebLocal = isRunningInNativeApp() || platformV4.allowWebLocalReader !== false;

    // الوضع الذكي للأوفلاين: تفعيل "ملفاتي" تلقائياً دون نافذة منبثقة إن لم تكن هناك أداة أوفلاين مفعلة
    if (offline && !kids && !modulePrefs.localFiles && !(isRunningInNativeApp() && modulePrefs.saadPlayer)) {
      modulePrefs.localFiles = true;
      writeLS(LS_V4.MODULES, modulePrefs);
    }

    const dDiscover = $("dock-btn-discover");
    const dQuotes = $("dock-btn-quotes");
    const dPodcasts = $("dock-btn-podcasts");
    const dLibrary = $("dock-btn-library");
    const dCurricula = $("dock-btn-curricula");
    const dPlayer = $("dock-btn-saad-player");

    if (kids) {
      dDiscover?.classList.remove("hidden");
      if (dDiscover?.querySelector(".dock-btn-label")) dDiscover.querySelector(".dock-btn-label").textContent = "مكتبة القصص";
      dLibrary?.classList.remove("hidden");
      if (dLibrary?.querySelector(".dock-btn-label")) dLibrary.querySelector(".dock-btn-label").textContent = "قصصي";
      dQuotes?.classList.add("hidden");
      dPodcasts?.classList.add("hidden");
      dCurricula?.classList.add("hidden");
      dPlayer?.classList.add("hidden");
    } else {
      if (dDiscover?.querySelector(".dock-btn-label")) dDiscover.querySelector(".dock-btn-label").textContent = "الاستكشاف";
      if (dLibrary?.querySelector(".dock-btn-label")) dLibrary.querySelector(".dock-btn-label").textContent = "ملفاتي";

      dDiscover?.classList.toggle("hidden", offline);
      dQuotes?.classList.remove("hidden");
      dPodcasts?.classList.toggle("hidden", !modulePrefs.podcast);
      dLibrary?.classList.toggle("hidden", !(modulePrefs.localFiles && allowWebLocal));
      dCurricula?.classList.toggle("hidden", offline || !(currAllowed && modulePrefs.curriculum));
      dPlayer?.classList.toggle("hidden", !(isRunningInNativeApp() && modulePrefs.saadPlayer));
    }

    // مزامنة مفاتيح صفحة الإعدادات
    $("row-mod-local")?.classList.toggle("hidden", !allowWebLocal);
    $("row-mod-player")?.classList.toggle("hidden", !isRunningInNativeApp());
    $("row-mod-curriculum")?.classList.toggle("hidden", !currAllowed);

    if ($("toggle-mod-podcast")) $("toggle-mod-podcast").checked = Boolean(modulePrefs.podcast);
    if ($("toggle-mod-local")) $("toggle-mod-local").checked = Boolean(modulePrefs.localFiles);
    if ($("toggle-mod-player")) $("toggle-mod-player").checked = Boolean(modulePrefs.saadPlayer);
    if ($("toggle-mod-curriculum")) $("toggle-mod-curriculum").checked = Boolean(modulePrefs.curriculum);
    syncMainPinLabel();
  }

  function bindV4UI() {
    $("btn-topbar-profile")?.addEventListener("click", () => navigateToView("profile"));
    $("btn-parent-exit")?.addEventListener("click", () => switchToProfile("main"));
    $("btn-manage-main-pin")?.addEventListener("click", handleManageMainPinClick);

    $("toggle-mod-podcast")?.addEventListener("change", (e) => {
      modulePrefs.podcast = e.target.checked;
      writeLS(LS_V4.MODULES, modulePrefs);
      applyDockAndModuleVisibility();
      onModulesChanged?.();
    });

    $("toggle-mod-local")?.addEventListener("change", (e) => {
      modulePrefs.localFiles = e.target.checked;
      writeLS(LS_V4.MODULES, modulePrefs);
      applyDockAndModuleVisibility();
      onModulesChanged?.();
    });

    $("toggle-mod-curriculum")?.addEventListener("change", (e) => {
      modulePrefs.curriculum = e.target.checked;
      writeLS(LS_V4.MODULES, modulePrefs);
      applyDockAndModuleVisibility();
      onModulesChanged?.();
    });

    $("toggle-mod-player")?.addEventListener("change", async (e) => {
      modulePrefs.saadPlayer = e.target.checked;
      writeLS(LS_V4.MODULES, modulePrefs);
      applyDockAndModuleVisibility();
      onModulesChanged?.();
      if (e.target.checked) await onRequestSaadPlayerPerm?.();
    });

    // منع خروج القفل عند التشغيل الأول إذا كان الملف الرئيسي محمياً برمز PIN
    if (mainPin && state.activeSubProfileId === "main" && !sessionStorage.getItem("saad_v4_pin_unlocked")) {
      openPinPad({
        title: "الملف الرئيسي محمي",
        subtitle: "أدخل الرمز المكون من 4 أرقام للمتابعة",
        mode: "verify",
        expectedPin: mainPin,
        onSuccess: () => sessionStorage.setItem("saad_v4_pin_unlocked", "1")
      });
    }

    // منح نجمة قراءة تلقائية للطفل كل 5 دقائق قراءة نشطة
    setInterval(() => {
      if (isKidsActive() && document.visibilityState === "visible") awardKidsStars(1);
    }, 300000);
  }

  return {
    getPlatform,
    getModules,
    getMainPin,
    getKidsStars,
    isWebStorefrontMode,
    isCurriculumAllowedByAdmin,
    isKidsActive,
    getMaxAllowedProfiles,
    buildFlexibleShareUrl,
    applySeoAndWebStrip,
    applyCachedLogoImmediately,
    ingestRemotePlatformV4,
    fetchWithBridgeFallback,
    openPinPad,
    setMainPin,
    ensurePersistentProfiles,
    persistProfiles,
    awardKidsStars,
    applyKidsAndAvatarUI,
    switchToProfile,
    renderProfilesStrip,
    applyDockAndModuleVisibility,
    bindV4UI
  };
}
