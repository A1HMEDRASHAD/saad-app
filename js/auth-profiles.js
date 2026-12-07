/**
 * منصة «ص» الجامعة — وحدة المصادقة، اشتراكات Pro، الأمان، والملفات الشخصية (js/auth-profiles.js) v5.1
 * - مصادقة Google (الويب + Android Native)
 * - الترقية البصرية الملكية لمشتركي Pro وعدّاد الاشتراكات
 * - استقلالية الملفات الشخصية + وضع الأطفال (Kids Mode) + قفل الملف الرئيسي برمز PIN من 4 أرقام
 * - تسجيل الأجهزة المتصلة وإدارتها للالتزام بالحد الأقصى للأجهزة + قفل بصمة الجهاز على أندرويد
 */

import {
  auth,
  db,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  where,
  serverTimestamp,
  PRIMARY_FOUNDER,
  AVATAR_LIBRARY,
  state,
  $,
  $$,
  escapeHtml,
  normalizeEmail,
  toMs,
  renderAvatarSvg,
  getActiveProfile,
  showToast,
  openModal,
  closeAllModals,
  withLock
} from "./core.js";

const DEVICE_ID_KEY = "saad_device_uid_v5";

function getCurrentDeviceId() {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

function getCurrentDeviceLabel() {
  const ua = navigator.userAgent || "";
  if (state.isNative) return "تطبيق ص (أندرويد)";
  if (/Android/i.test(ua)) return "متصفح أندرويد";
  if (/iPhone|iPad/i.test(ua)) return "متصفح iPhone / iPad";
  if (/CrOS/i.test(ua)) return "كمبيوتر ChromeOS";
  if (/Windows/i.test(ua)) return "كمبيوتر Windows";
  if (/Mac/i.test(ua)) return "كمبيوتر Mac";
  return "متصفح ويب";
}

function hashPinSimple(pin) {
  const s = `saad_pin_v5:${String(pin || "").trim()}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function createAuthProfilesModule({ onUserStateChanged, onProfileChanged }) {
  let activeAvatarCat = "male";
  let pinMode = "verify"; // verify | set
  let pendingPinCallback = null;

  async function triggerGoogleSignIn() {
    const btn = $("btn-google-signin");
    await withLock("google_signin", btn, async () => {
      try {
        if (state.isNative && window.Capacitor?.Plugins?.SaadNative?.googleSignIn) {
          const res = await window.Capacitor.Plugins.SaadNative.googleSignIn();
          if (res?.idToken) {
            const cred = GoogleAuthProvider.credential(res.idToken);
            await signInWithCredential(auth, cred);
            closeAllModals();
            showToast("أهلاً بك في منصة ص", "", "success");
            return;
          }
        }
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        await signInWithPopup(auth, provider);
        closeAllModals();
        showToast("تم تسجيل الدخول بنجاح", "", "success");
      } catch (err) {
        if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
          const provider = new GoogleAuthProvider();
          await signInWithRedirect(auth, provider);
        } else if (err.code !== "auth/popup-closed-by-user") {
          showToast("تعذّر تسجيل الدخول", err.message, "error");
        }
      }
    });
  }

  async function logoutUser() {
    await signOut(auth);
    state.user = null;
    state.userDoc = null;
    state.isAdmin = false;
    state.subscriptions = [];
    state.activeSubCount = 0;
    state.isPro = false;
    state.profiles = [];
    state.activeProfileId = "main";
    updateHeaderIdentity();
    updateProUiState();
    syncBottomNavVisibility();
    showToast("تم تسجيل الخروج", "", "info");
    onUserStateChanged?.();
  }

  /* ==========================================================================
     تسجيل الأجهزة المتصلة + قفل PIN + قفل بصمة الجهاز للأندرويد
     ========================================================================== */

  async function registerCurrentDevice(user, uData) {
    const devId = getCurrentDeviceId();
    const list = Array.isArray(uData?.devices) ? [...uData.devices] : [];
    const maxDev = Number(state.appSettings?.defaultMaxDevices) || 5;
    const idx = list.findIndex((d) => d.id === devId);
    const entry = {
      id: devId,
      label: getCurrentDeviceLabel(),
      lastActiveAt: Date.now()
    };
    if (idx >= 0) list[idx] = entry;
    else {
      list.unshift(entry);
      if (list.length > maxDev) list.splice(maxDev);
    }
    uData.devices = list;
    await setDoc(doc(db, "users", user.uid), { devices: list }, { merge: true }).catch(() => {});
  }

  async function removeRegisteredDevice(devId) {
    if (!state.user) return;
    const next = (state.userDoc?.devices || []).filter((d) => d.id !== devId);
    state.userDoc.devices = next;
    await setDoc(doc(db, "users", state.user.uid), { devices: next, updatedAt: serverTimestamp() }, { merge: true });
    showToast("تمت إزالة الجهاز من حسابك", "", "info", 2200);
  }

  function hasMainPin() {
    return Boolean(state.userDoc?.pinHash || localStorage.getItem(`saad_pin_${state.user?.uid || "guest"}`));
  }

  function verifyPinValue(pin) {
    const saved = state.userDoc?.pinHash || localStorage.getItem(`saad_pin_${state.user?.uid || "guest"}`) || "";
    return saved === hashPinSimple(pin);
  }

  function openPinPrompt({ mode = "verify", title = "أدخل رمز الحماية (PIN)", desc = "أدخل رمز الأرقام الأربعة للمتابعة.", onSuccess }) {
    pinMode = mode;
    pendingPinCallback = onSuccess || null;
    $("pin-modal-title").textContent = title;
    $("pin-modal-desc").textContent = desc;
    $("input-pin-code").value = "";
    openModal("modal-pin");
    setTimeout(() => $("input-pin-code")?.focus(), 80);
  }

  async function checkNativeBiometricGate() {
    if (!state.isNative || !state.prefs?.biometricLock) return;
    if (sessionStorage.getItem("saad_bio_unlocked") === "1") return;
    try {
      const bio = window.Capacitor?.Plugins?.SaadNative?.authenticateBiometric;
      if (typeof bio === "function") {
        const res = await bio({ title: "فتح منصة ص", subtitle: "تحقق ببصمة أو رمز الجهاز" });
        if (res?.verified) sessionStorage.setItem("saad_bio_unlocked", "1");
      }
    } catch { /* ignore if unsupported */ }
  }

  /* ==========================================================================
     مزامنة بيانات المستخدم والاشتراكات
     ========================================================================== */

  async function syncUserData(user) {
    state.user = user;
    if (!user) {
      state.userDoc = null;
      state.isAdmin = false;
      state.subscriptions = [];
      state.activeSubCount = 0;
      state.isPro = false;
      state.profiles = [];
      state.activeProfileId = "main";
      updateHeaderIdentity();
      updateProUiState();
      renderUserNoticeBanner();
      syncBottomNavVisibility();
      onUserStateChanged?.();
      return;
    }

    await checkNativeBiometricGate();
    const email = normalizeEmail(user.email);

    let isAdmin = email === PRIMARY_FOUNDER;
    if (!isAdmin) {
      try {
        const accSnap = await getDoc(doc(db, "settings", "access"));
        const backups = Array.isArray(accSnap.data()?.backupAdmins)
          ? accSnap.data().backupAdmins.map(normalizeEmail)
          : [];
        if (backups.includes(email)) isAdmin = true;
      } catch { /* ignore */ }
    }
    state.isAdmin = isAdmin;

    const uRef = doc(db, "users", user.uid);
    let uData = {};
    try {
      const uSnap = await getDoc(uRef);
      if (uSnap.exists()) {
        uData = uSnap.data();
        if (uData.email !== email) {
          await setDoc(uRef, { email, name: user.displayName || uData.name || "", updatedAt: serverTimestamp() }, { merge: true });
        }
      } else {
        const initialProfiles = [{
          id: "main",
          name: user.displayName || "الملف الرئيسي",
          avatarId: "male_1",
          useGooglePhoto: Boolean(user.photoURL),
          interests: [],
          isMain: true,
          isKids: false
        }];
        uData = {
          email,
          name: user.displayName || "قارئ ص",
          photoURL: user.photoURL || "",
          profiles: initialProfiles,
          followingPartners: [],
          followingAuthors: [],
          followingPodcasts: [],
          podcastProgress: {},
          readingProgress: {},
          curriculumEnabledByUser: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };
        await setDoc(uRef, uData, { merge: true });
      }
    } catch { /* offline */ }

    state.userDoc = uData;
    await registerCurrentDevice(user, uData);

    state.profiles = Array.isArray(uData.profiles) && uData.profiles.length
      ? uData.profiles
      : [{ id: "main", name: user.displayName || "الملف الرئيسي", avatarId: "male_1", useGooglePhoto: Boolean(user.photoURL), interests: [], isMain: true, isKids: false }];

    const savedPid = localStorage.getItem(`saad_active_profile_${user.uid}`) || "main";
    state.activeProfileId = state.profiles.some((p) => p.id === savedPid) ? savedPid : state.profiles[0].id;

    state.followingPartners = new Set(Array.isArray(uData.followingPartners) ? uData.followingPartners : []);
    state.followingAuthors = new Set(Array.isArray(uData.followingAuthors) ? uData.followingAuthors : []);
    state.followingPodcasts = Array.isArray(uData.followingPodcasts) ? uData.followingPodcasts : [];
    state.podcastProgress = uData.podcastProgress && typeof uData.podcastProgress === "object" ? uData.podcastProgress : {};
    state.readingProgress = uData.readingProgress && typeof uData.readingProgress === "object" ? uData.readingProgress : {};

    try {
      const subSnap = await getDocs(query(collection(db, "subscriptions"), where("email", "==", email)));
      state.subscriptions = subSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      state.subscriptions = [];
    }

    const now = Date.now();
    const activeSubs = state.subscriptions.filter((s) => s.active !== false && (s.lifetime || toMs(s.expiresAt) > now));
    state.activeSubCount = activeSubs.length;
    state.isPro = activeSubs.length > 0;

    await loadProfileHighlights();
    updateHeaderIdentity();
    updateProUiState();
    renderUserNoticeBanner();
    syncBottomNavVisibility();

    if (
      state.profiles.length > 1 &&
      state.prefs?.showProfileGateOnStart !== false &&
      !sessionStorage.getItem(`saad_gate_picked_${user.uid}`)
    ) {
      openProfileGate();
    }

    onUserStateChanged?.();
  }

  async function loadProfileHighlights() {
    if (!state.user) { state.highlights = []; return; }
    try {
      const snap = await getDocs(collection(db, "users", state.user.uid, "highlights"));
      const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      state.highlights = all.filter((h) => (h.profileId || "main") === state.activeProfileId);
    } catch {
      state.highlights = [];
    }
  }

  function updateHeaderIdentity() {
    const slot = $("header-avatar-slot");
    const trigger = $("btn-open-account");
    if (!slot) return;
    if (!state.user) {
      slot.innerHTML = `<span class="ms-icon">person</span>`;
      if (trigger) trigger.title = "تسجيل الدخول والحساب";
      return;
    }
    const prof = getActiveProfile();
    if (prof.isMain && prof.useGooglePhoto && state.user.photoURL) {
      slot.innerHTML = `<img src="${escapeHtml(state.user.photoURL)}" alt="${escapeHtml(prof.name)}">`;
    } else {
      slot.innerHTML = renderAvatarSvg(prof.avatarId || "male_1");
    }
    if (trigger) trigger.title = prof.name || "الحساب";
  }

  function updateProUiState() {
    document.body.classList.toggle("pro-member", state.isPro);
    const badge = $("pro-header-badge");
    const countEl = $("pro-subs-count");
    if (badge) badge.classList.toggle("hidden", !state.isPro);
    if (countEl) countEl.textContent = state.activeSubCount > 1 ? `Pro · ${state.activeSubCount}` : "Pro";
    $("btn-rtheme-royal")?.classList.toggle("hidden", !state.isPro && !state.isAdmin);
  }

  function renderUserNoticeBanner() {
    const banner = $("user-notice-banner");
    if (!banner) return;
    const prof = getActiveProfile();
    const parts = [];
    if (prof?.isKids) parts.push(`وضع الأطفال نشط (${prof.name}) — تُعرض الكتب المناسبة للأطفال فقط.`);
    const notice = state.userDoc?.adminNotice;
    const restrictedUntilMs = toMs(state.userDoc?.restrictedUntil);
    if (notice?.reason) parts.push(`تنبيه الإدارة: ${notice.reason}`);
    if (restrictedUntilMs > Date.now()) {
      parts.push(`النشر مقيّد حتى ${new Date(restrictedUntilMs).toLocaleDateString("ar-SA")}`);
    }
    if (!parts.length) {
      banner.classList.add("hidden");
      return;
    }
    banner.textContent = parts.join(" · ");
    banner.classList.remove("hidden");
  }

  /** تطبيق الإظهار التدريجي وتخصيص الشريط السفلي (وضع الأوفلاين + المنهج + البودكاست + المكتبة) */
  function syncBottomNavVisibility() {
    const offlineOnly = Boolean(state.prefs?.offlineOnlyMode);
    const showPod = state.prefs?.showPodcastsNav !== false;
    const showLib = state.prefs?.showLibraryNav !== false;
    const adminCurrEnabled = state.appSettings?.curriculaEnabled === true || state.appSettings?.enableCurriculum === true;
    const userCurrOn = Boolean(state.userDoc?.curriculumEnabledByUser) || localStorage.getItem("saad_user_curr_on") === "1";

    $("bnav-explore-btn")?.classList.toggle("hidden", offlineOnly);
    $("bnav-library-btn")?.classList.toggle("hidden", !showLib && !offlineOnly);
    $("bnav-podcasts-btn")?.classList.toggle("hidden", !showPod);
    $("bnav-curriculum-btn")?.classList.toggle("hidden", !(adminCurrEnabled && userCurrOn && !offlineOnly));
  }

  /* ==========================================================================
     بوابة الملفات الشخصية ومنتقي الرسومات المتجهة
     ========================================================================== */

  function openProfileGate() {
    const overlay = $("profile-gate-overlay");
    const grid = $("profile-gate-grid");
    if (!overlay || !grid) return;

    grid.innerHTML = state.profiles.map((p) => {
      const isCur = p.id === state.activeProfileId;
      const art = (p.isMain && p.useGooglePhoto && state.user?.photoURL)
        ? `<img src="${escapeHtml(state.user.photoURL)}" alt="${escapeHtml(p.name)}" style="width:100%;height:100%;object-fit:cover;">`
        : renderAvatarSvg(p.avatarId || "male_1");
      const tag = p.isKids ? "أطفال" : (p.isMain ? (hasMainPin() ? "رئيسي · محمي" : "الرئيسي") : "ملف مستقل");
      return `
        <button type="button" class="profile-gate-card ${isCur ? "active" : ""}" data-pick-profile="${escapeHtml(p.id)}">
          <div class="profile-gate-avatar">${art}</div>
          <strong class="safe-text">${escapeHtml(p.name)}</strong>
          <span class="pill-tag ${p.isKids ? "pill-accent" : (isCur ? "pill-ok" : "pill-neutral")}">${tag}</span>
        </button>`;
    }).join("");

    overlay.classList.remove("hidden");
    overlay.setAttribute("aria-hidden", "false");
  }

  function closeProfileGate() {
    const overlay = $("profile-gate-overlay");
    if (!overlay) return;
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
    if (state.user) sessionStorage.setItem(`saad_gate_picked_${state.user.uid}`, "1");
  }

  async function selectProfile(profileId) {
    const target = state.profiles.find((p) => p.id === profileId);
    if (!target) return;
    const current = getActiveProfile();

    // حماية الملف الرئيسي وولي الأمر برمز PIN عند الخروج من وضع الأطفال أو الدخول للملف الرئيسي
    const needsPin = hasMainPin() && (
      (current.isKids && !target.isKids) ||
      (target.isMain && !current.isMain)
    );
    if (needsPin) {
      closeProfileGate();
      openPinPrompt({
        mode: "verify",
        title: "التحقق من رمز PIN",
        desc: `أدخل الرمز المكوّن من 4 أرقام للانتقال إلى «${target.name}».`,
        onSuccess: () => finalizeProfileSwitch(profileId)
      });
      return;
    }
    await finalizeProfileSwitch(profileId);
  }

  async function finalizeProfileSwitch(profileId) {
    state.activeProfileId = profileId;
    if (state.user) {
      localStorage.setItem(`saad_active_profile_${state.user.uid}`, profileId);
      sessionStorage.setItem(`saad_gate_picked_${state.user.uid}`, "1");
    }
    await loadProfileHighlights();
    updateHeaderIdentity();
    renderUserNoticeBanner();
    closeProfileGate();
    showToast(`مرحباً ${getActiveProfile().name}`, "تم التبديل بهوية واهتمامات هذا الملف.", "info", 2000);
    onProfileChanged?.();
  }

  function renderAvatarPicker(selectedId = "male_1") {
    const grid = $("avatar-picker-grid");
    if (!grid) return;
    $$("#avatar-cat-tabs [data-acat]").forEach((b) => b.classList.toggle("active", b.dataset.acat === activeAvatarCat));
    const list = AVATAR_LIBRARY.filter((a) => a.cat === activeAvatarCat);
    grid.innerHTML = list.map((a) => `
      <button type="button" class="avatar-opt ${a.id === selectedId ? "selected" : ""}" data-select-avatar="${escapeHtml(a.id)}">
        ${renderAvatarSvg(a.id)}
      </button>`).join("");
  }

  function openProfileEditor(profileId = "") {
    if (!state.user) return openModal("modal-auth");
    const existing = profileId ? state.profiles.find((p) => p.id === profileId) : null;
    $("modal-profile-edit-title").textContent = existing ? `تعديل الملف: ${existing.name}` : "إضافة ملف شخصي جديد";
    $("pe-id").value = existing?.id || "";
    $("pe-name").value = existing?.name || "";
    $("pe-interests").value = Array.isArray(existing?.interests) ? existing.interests.join("، ") : "";
    $("pe-is-kids").checked = Boolean(existing?.isKids);
    $("pe-kids-row")?.classList.toggle("hidden", Boolean(existing?.isMain));
    const curAvatar = existing?.avatarId || "male_1";
    $("pe-avatar-id").value = curAvatar;
    activeAvatarCat = AVATAR_LIBRARY.find((a) => a.id === curAvatar)?.cat || "male";
    renderAvatarPicker(curAvatar);
    $("btn-pe-delete")?.classList.toggle("hidden", !existing || Boolean(existing.isMain));
    closeProfileGate();
    openModal("modal-profile-edit");
  }

  async function saveProfileEditForm(e) {
    e.preventDefault();
    if (!state.user) return;
    const btn = e.submitter || $("form-profile-edit")?.querySelector('[type="submit"]');
    await withLock("save_profile", btn, async () => {
      const id = $("pe-id").value.trim() || `prof_${Date.now().toString(36)}`;
      const name = $("pe-name").value.trim();
      if (!name) return;
      const avatarId = $("pe-avatar-id").value || "male_1";
      const interests = ($("pe-interests").value || "").split(/[،,]/).map((s) => s.trim()).filter(Boolean);
      const isKids = Boolean($("pe-is-kids").checked);

      const next = [...state.profiles];
      const idx = next.findIndex((p) => p.id === id);
      if (idx >= 0) {
        next[idx] = { ...next[idx], name, avatarId, useGooglePhoto: false, interests, isKids: next[idx].isMain ? false : isKids };
      } else {
        if (next.length >= 6) return showToast("الحد الأقصى 6 ملفات شخصية", "", "warning");
        next.push({ id, name, avatarId, useGooglePhoto: false, interests, isMain: false, isKids });
      }

      await setDoc(doc(db, "users", state.user.uid), { profiles: next, updatedAt: serverTimestamp() }, { merge: true });
      state.profiles = next;
      state.activeProfileId = id;
      localStorage.setItem(`saad_active_profile_${state.user.uid}`, id);
      updateHeaderIdentity();
      renderUserNoticeBanner();
      closeAllModals();
      showToast("تم حفظ الملف الشخصي", "", "success");
      onProfileChanged?.();
    });
  }

  async function deleteProfile() {
    const id = $("pe-id").value.trim();
    if (!state.user || !id || id === "main") return;
    const next = state.profiles.filter((p) => p.id !== id);
    await setDoc(doc(db, "users", state.user.uid), { profiles: next, updatedAt: serverTimestamp() }, { merge: true });
    state.profiles = next;
    state.activeProfileId = next[0]?.id || "main";
    updateHeaderIdentity();
    renderUserNoticeBanner();
    closeAllModals();
    showToast("تم حذف الملف", "", "info");
    onProfileChanged?.();
  }

  function bind() {
    $("btn-google-signin")?.addEventListener("click", triggerGoogleSignIn);
    $("btn-gate-close")?.addEventListener("click", closeProfileGate);
    $("btn-gate-add-profile")?.addEventListener("click", () => openProfileEditor(""));
    $("profile-gate-grid")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pick-profile]");
      if (btn) selectProfile(btn.dataset.pickProfile);
    });

    $$("#avatar-cat-tabs [data-acat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeAvatarCat = btn.dataset.acat;
        renderAvatarPicker($("pe-avatar-id").value);
      });
    });
    $("avatar-picker-grid")?.addEventListener("click", (e) => {
      const opt = e.target.closest("[data-select-avatar]");
      if (!opt) return;
      $("pe-avatar-id").value = opt.dataset.selectAvatar;
      renderAvatarPicker(opt.dataset.selectAvatar);
    });
    $("form-profile-edit")?.addEventListener("submit", saveProfileEditForm);
    $("btn-pe-delete")?.addEventListener("click", deleteProfile);

    $("form-pin-code")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const pin = ($("input-pin-code")?.value || "").trim();
      if (!/^\d{4}$/.test(pin)) return showToast("أدخل 4 أرقام صحيحة", "", "warning");

      if (pinMode === "set") {
        const hash = hashPinSimple(pin);
        localStorage.setItem(`saad_pin_${state.user?.uid || "guest"}`, hash);
        if (state.user) {
          if (!state.userDoc) state.userDoc = {};
          state.userDoc.pinHash = hash;
          await setDoc(doc(db, "users", state.user.uid), { pinHash: hash, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
        }
        closeAllModals();
        showToast("تم حفظ رمز الحماية PIN", "الملف الرئيسي ووضع ولي الأمر محميان الآن.", "success");
        pendingPinCallback?.();
        pendingPinCallback = null;
      } else {
        if (!verifyPinValue(pin)) return showToast("رمز PIN غير صحيح", "", "error");
        closeAllModals();
        const cb = pendingPinCallback;
        pendingPinCallback = null;
        cb?.();
      }
    });
  }

  return {
    bind,
    syncUserData,
    triggerGoogleSignIn,
    logoutUser,
    openProfileGate,
    openProfileEditor,
    selectProfile,
    openPinPrompt,
    hasMainPin,
    removeRegisteredDevice,
    updateHeaderIdentity,
    syncBottomNavVisibility,
    loadProfileHighlights
  };
}
