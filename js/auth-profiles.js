/**
 * منصة «ص» الجامعة — وحدة المصادقة، اشتراكات Pro، والملفات الشخصية المستقلة (js/auth-profiles.js)
 * - مصادقة Google (الويب + Android Native عبر Capacitor إن توفر)
 * - حساب الاشتراكات النشطة وعدّاد Pro وتفعيل المظهر الملكي (body.pro-member)
 * - استقلالية تامة لكل ملف شخصي: إخفاء اسم وصورة المالك عند التبديل وعرض صورة واسم الملف النشط
 * - بوابة اختيار الملفات ببطاقات زجاجية واضحة ومنتقي رسومات SVG المتجهة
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

export function createAuthProfilesModule({ onUserStateChanged, onProfileChanged }) {
  let activeAvatarCat = "male";

  async function triggerGoogleSignIn() {
    const btn = $("btn-google-signin");
    await withLock("google_signin", btn, async () => {
      try {
        // 1) تسجيل الدخول الأصلي على أندرويد إن وُجد الجسر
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
        // 2) الويب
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
    showToast("تم تسجيل الخروج", "", "info");
    onUserStateChanged?.();
  }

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
      onUserStateChanged?.();
      return;
    }

    const email = normalizeEmail(user.email);

    // 1) التحقق من صلاحية الإدارة (لتشغيل قراءة الويب الإدارية فقط، ومؤمّنة على الخادم)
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

    // 2) جلب أو إنشاء وثيقة المستخدم ومزامنتها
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
          isMain: true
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
    } catch { /* offline fallback */ }

    state.userDoc = uData;
    state.profiles = Array.isArray(uData.profiles) && uData.profiles.length
      ? uData.profiles
      : [{ id: "main", name: user.displayName || "الملف الرئيسي", avatarId: "male_1", useGooglePhoto: Boolean(user.photoURL), interests: [], isMain: true }];

    const savedPid = localStorage.getItem(`saad_active_profile_${user.uid}`) || "main";
    state.activeProfileId = state.profiles.some((p) => p.id === savedPid) ? savedPid : state.profiles[0].id;

    // 3) تحميل المتابعات ومواضع البودكاست والقراءة المتزامنة سحابياً
    state.followingPartners = new Set(Array.isArray(uData.followingPartners) ? uData.followingPartners : []);
    state.followingAuthors = new Set(Array.isArray(uData.followingAuthors) ? uData.followingAuthors : []);
    state.followingPodcasts = Array.isArray(uData.followingPodcasts) ? uData.followingPodcasts : [];
    state.podcastProgress = uData.podcastProgress && typeof uData.podcastProgress === "object" ? uData.podcastProgress : {};
    state.readingProgress = uData.readingProgress && typeof uData.readingProgress === "object" ? uData.readingProgress : {};

    // 4) تحميل الاشتراكات النشطة وحساب عدّاد Pro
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

    // 5) جلب تظليلات الملف النشط من السحابة
    await loadProfileHighlights();

    updateHeaderIdentity();
    updateProUiState();
    renderUserNoticeBanner();
    syncCurriculumNavVisibility();

    // عرض بوابة الملفات الشخصية فقط إذا كان لدى المستخدم أكثر من ملف ولم يختر بعد في هذه الجلسة
    if (state.profiles.length > 1 && !sessionStorage.getItem(`saad_gate_picked_${user.uid}`)) {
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
    // استقلالية تامة: في الملف الفرعي يظهر رمز واسم الملف الفرعي فقط ولا تظهر صورة صاحب الحساب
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
    if (countEl) {
      countEl.textContent = state.activeSubCount > 1 ? `Pro · ${state.activeSubCount}` : "Pro";
    }
  }

  function renderUserNoticeBanner() {
    const banner = $("user-notice-banner");
    if (!banner) return;
    const notice = state.userDoc?.adminNotice;
    const restrictedUntilMs = toMs(state.userDoc?.restrictedUntil);
    if (!notice && !(restrictedUntilMs > Date.now())) {
      banner.classList.add("hidden");
      return;
    }
    const parts = [];
    if (notice?.reason) parts.push(`تنبيه من الإدارة: ${notice.reason}`);
    if (restrictedUntilMs > Date.now()) {
      parts.push(`النشر والتعليق مقيّد مؤقتاً حتى ${new Date(restrictedUntilMs).toLocaleDateString("ar-SA")}`);
    }
    banner.textContent = parts.join(" — ");
    banner.classList.remove("hidden");
  }

  function syncCurriculumNavVisibility() {
    const btn = $("bnav-curriculum-btn");
    if (!btn) return;
    const enabledByAdmin = state.appSettings?.curriculaEnabled === true || state.appSettings?.enableCurriculum === true;
    const enabledByUser = Boolean(state.userDoc?.curriculumEnabledByUser) || localStorage.getItem("saad_user_curr_on") === "1";
    btn.classList.toggle("hidden", !(enabledByAdmin && enabledByUser));
  }

  /* ==========================================================================
     بوابة الملفات الشخصية الزجاجية الواضحة + منتقي الرسومات المتجهة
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
      return `
        <button type="button" class="profile-gate-card ${isCur ? "active" : ""}" data-pick-profile="${escapeHtml(p.id)}">
          <div class="profile-gate-avatar">${art}</div>
          <strong class="safe-text">${escapeHtml(p.name)}</strong>
          <span class="pill-tag ${isCur ? "pill-accent" : "pill-neutral"}">${p.isMain ? "الرئيسي" : "ملف مستقل"}</span>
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
    if (!state.profiles.some((p) => p.id === profileId)) return;
    state.activeProfileId = profileId;
    if (state.user) {
      localStorage.setItem(`saad_active_profile_${state.user.uid}`, profileId);
      sessionStorage.setItem(`saad_gate_picked_${state.user.uid}`, "1");
    }
    await loadProfileHighlights();
    updateHeaderIdentity();
    closeProfileGate();
    showToast(`مرحباً ${getActiveProfile().name}`, "تم التبديل بهوية واهتمامات هذا الملف.", "info", 2200);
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

      const next = [...state.profiles];
      const idx = next.findIndex((p) => p.id === id);
      if (idx >= 0) {
        next[idx] = { ...next[idx], name, avatarId, useGooglePhoto: false, interests };
      } else {
        if (next.length >= 6) return showToast("الحد الأقصى 6 ملفات شخصية", "", "warning");
        next.push({ id, name, avatarId, useGooglePhoto: false, interests, isMain: false });
      }

      await setDoc(doc(db, "users", state.user.uid), { profiles: next, updatedAt: serverTimestamp() }, { merge: true });
      state.profiles = next;
      state.activeProfileId = id;
      localStorage.setItem(`saad_active_profile_${state.user.uid}`, id);
      updateHeaderIdentity();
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
  }

  return {
    bind,
    syncUserData,
    triggerGoogleSignIn,
    logoutUser,
    openProfileGate,
    openProfileEditor,
    selectProfile,
    updateHeaderIdentity,
    syncCurriculumNavVisibility,
    loadProfileHighlights
  };
}
