/**
 * منصة «ص» الجامعة — وحدة الحساب والإعدادات والتوثيق وتطبيقات ص (js/account-verify.js) v5.0
 * - صفحة الحساب الموحدة (تفتح مباشرة من أيقونة الملف الشخصي بالأعلى)
 * - بطاقة هوية الملف النشط + التبديل بين الملفات + تعديل الاسم والصورة الرمزية المتجهة
 * - تفعيل المنهج الدراسي الاختياري في الشريط السفلي، الوضع الليلي، وتفعيل الأكواد عبر الجسر السحابي
 * - بوابة التوثيق الصارم (المسار السريع عبر دار النشر + المسار البديل بالهوية والسيلفي)
 * - قسم «تطبيقات منصة ص» المستقلة (صاد بودكاست، صاد بلاير، قارئ صاد...) المُدار من لوحة التحكم
 */

import {
  db,
  collection,
  doc,
  setDoc,
  addDoc,
  serverTimestamp,
  state,
  $,
  escapeHtml,
  getBridgeUrl,
  getActiveProfile,
  renderAvatarSvg,
  renderSealHtml,
  showToast,
  openModal,
  closeAllModals,
  requireAuth,
  withLock,
  compressImage
} from "./core.js";

export function createAccountVerifyModule({
  openDetailView,
  openProfileGate,
  openProfileEditor,
  triggerGoogleSignIn,
  logoutUser,
  syncCurriculumNavVisibility,
  reloadUserAfterCoupon,
  openDevelopersPage
}) {
  let idImgDataUrl = "";
  let selfieImgDataUrl = "";

  function openAccountSettingsPage() {
    const prof = getActiveProfile();
    const isDark = document.body.classList.contains("app-dark");
    const adminCurrEnabled = state.appSettings?.curriculaEnabled === true || state.appSettings?.enableCurriculum === true;
    const userCurrOn = Boolean(state.userDoc?.curriculumEnabledByUser) || localStorage.getItem("saad_user_curr_on") === "1";
    const saadApps = Array.isArray(state.appSettings?.saadApps) ? state.appSettings.saadApps : [];
    const soc = state.appSettings?.socialLinks || {};

    const avatarHtml = state.user
      ? (prof.isMain && prof.useGooglePhoto && state.user.photoURL
          ? `<img src="${escapeHtml(state.user.photoURL)}" alt="" style="width:100%;height:100%;object-fit:cover;">`
          : renderAvatarSvg(prof.avatarId || "male_1"))
      : `<span class="ms-icon" style="font-size:34px;">person</span>`;

    const badgeHtml = state.userDoc?.verified ? renderSealHtml(state.userDoc.badgeType || "blue") : "";

    const html = `
      <!-- بطاقة هوية الملف النشط -->
      <div class="detail-card glass-panel" style="text-align:center;">
        <div class="partner-pill-logo" style="width:78px;height:78px;margin:0 auto 10px;">
          ${avatarHtml}
        </div>
        ${state.user ? `
          <div class="inline-actions" style="justify-content:center;gap:6px;margin-bottom:4px;">
            <h2 style="margin:0;font-size:1.2rem;">${escapeHtml(prof.name)}</h2>
            ${badgeHtml}
          </div>
          <span class="field-hint" style="display:block;margin-bottom:10px;">
            ${prof.isMain ? escapeHtml(state.user.email || "") : "ملف شخصي مستقل"}
          </span>
          <div class="inline-actions" style="justify-content:center;gap:8px;margin-bottom:10px;">
            ${state.isPro
              ? `<span class="pill-tag pill-accent">عضو Pro · اشتراكات نشطة: ${state.activeSubCount}</span>`
              : `<span class="pill-tag pill-neutral">حساب مجاني</span>`}
            ${state.isAdmin ? `<span class="pill-tag pill-ok">حساب الإدارة</span>` : ""}
          </div>
          <div class="inline-actions" style="justify-content:center;">
            <button type="button" class="btn btn-soft btn-xs" id="btn-acc-edit-profile">
              <span class="ms-icon">edit</span><span>تعديل الملف والصورة</span>
            </button>
            <button type="button" class="btn btn-ghost btn-xs" id="btn-acc-switch-profile">
              <span class="ms-icon">switch_account</span><span>تبديل / إضافة ملف</span>
            </button>
          </div>
        ` : `
          <h2 style="margin:0 0 6px;font-size:1.2rem;">مرحباً بك في منصة ص</h2>
          <p class="field-hint" style="margin-bottom:12px;">سجّل دخولك مجاناً لحفظ تقدم القراءة، مزامنة البودكاست بين أجهزتك، واستخدام القارئ المحلي.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-acc-login">
            <span class="ms-icon">login</span><span>تسجيل الدخول بحساب Google</span>
          </button>
        `}
      </div>

      <!-- الاشتراكات والتوثيق -->
      ${state.user ? `
        <div class="detail-card glass-panel">
          <div class="section-head"><h3>الاشتراكات والهوية الموثّقة</h3></div>
          <div class="inline-actions">
            <button type="button" class="btn btn-primary btn-sm" id="btn-acc-redeem">
              <span class="ms-icon">confirmation_number</span><span>تفعيل كود اشتراك / هدية</span>
            </button>
            ${!state.userDoc?.verified ? `
              <button type="button" class="btn btn-soft btn-sm" id="btn-acc-verify">
                <span class="ms-icon">verified</span><span>توثيق حساب مؤلف / جهة</span>
              </button>` : ""}
          </div>
          ${!state.isPro ? `
            <p class="field-hint" style="margin-top:10px;">
              الاشتراك في أي دار نشر أو مكتبة «ص» يمنحك شارة Pro، واجهة مميزة، وحداً أعلى للتغريدات (2000 حرف) وميزات القراءة الكاملة.
            </p>` : ""}
        </div>` : ""}

      <!-- إعدادات التجربة والمنهج -->
      <div class="detail-card glass-panel">
        <div class="section-head"><h3>تخصيص التجربة</h3></div>
        <label class="setting-row">
          <div>
            <strong>المظهر الليلي الهادئ</strong>
            <span>مريح للعين أثناء التصفح والقراءة المسائية</span>
          </div>
          <input type="checkbox" id="toggle-user-dark" class="switch-input" ${isDark ? "checked" : ""}>
        </label>
        ${adminCurrEnabled ? `
          <label class="setting-row">
            <div>
              <strong>إظهار قسم «المنهج الدراسي» في الشريط السفلي</strong>
              <span>مخصّص للطلاب مع أدوات المراجعة وبطاقات الاستذكار والتقييم التربوي</span>
            </div>
            <input type="checkbox" id="toggle-user-curr" class="switch-input" ${userCurrOn ? "checked" : ""}>
          </label>` : ""}
      </div>

      <!-- قسم تطبيقات منصة ص المستقلة -->
      ${saadApps.length ? `
        <div class="detail-card glass-panel">
          <div class="section-head">
            <h3>تطبيقات منصة ص</h3>
            <span class="field-hint">تطبيقاتنا المستقلة</span>
          </div>
          <div class="stack-list">
            ${saadApps.map((a) => {
              const isImg = String(a.icon || "").startsWith("http") || String(a.icon || "").startsWith("data:");
              return `
                <div class="episode-row glass-inset">
                  <div class="partner-pill-logo" style="width:46px;height:46px;flex-shrink:0;">
                    ${isImg ? `<img src="${escapeHtml(a.icon)}" alt="">` : `<span class="ms-icon">${escapeHtml(a.icon || "apps")}</span>`}
                  </div>
                  <div style="flex:1;min-width:0;">
                    <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(a.name)}</strong>
                    <span class="field-hint safe-text">${escapeHtml(a.desc || "")}</span>
                  </div>
                  ${a.status === "coming_soon" || !a.url
                    ? `<span class="pill-tag pill-warn">قريباً</span>`
                    : `<a href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">تحميل</a>`}
                </div>`;
            }).join("")}
          </div>
        </div>` : ""}

      <!-- الشراكة، بوابة المطورين، والحسابات الرسمية -->
      <div class="detail-card glass-panel">
        <div class="section-head"><h3>الشراكة والمطورون</h3></div>
        <div class="inline-actions" style="margin-bottom:12px;">
          <button type="button" class="btn btn-soft btn-xs" id="btn-acc-developers">
            <span class="ms-icon">integration_instructions</span><span>بوابة المطورين والربط البرمجي (API)</span>
          </button>
          <button type="button" class="btn btn-ghost btn-xs" id="btn-acc-policy">
            <span class="ms-icon">policy</span><span>سياسة الشركاء والاستضافة</span>
          </button>
        </div>

        <div class="inline-actions" style="gap:6px;">
          ${Object.entries(soc).filter(([, u]) => Boolean(u)).map(([k, u]) => `
            <a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" class="pill-tag pill-neutral" style="text-transform:uppercase;">${escapeHtml(k)}</a>
          `).join("")}
        </div>
      </div>

      ${state.user ? `
        <button type="button" id="btn-acc-logout" class="btn btn-danger btn-block" style="margin-bottom:16px;">
          <span class="ms-icon">logout</span><span>تسجيل الخروج</span>
        </button>` : ""}
    `;

    openDetailView({ title: "الحساب والإعدادات", bodyHtml: html, meta: { type: "account" } });

    $("btn-acc-login")?.addEventListener("click", triggerGoogleSignIn);
    $("btn-acc-logout")?.addEventListener("click", async () => {
      await logoutUser();
      $("btn-detail-back")?.click();
    });
    $("btn-acc-edit-profile")?.addEventListener("click", () => openProfileEditor(state.activeProfileId));
    $("btn-acc-switch-profile")?.addEventListener("click", openProfileGate);
    $("btn-acc-redeem")?.addEventListener("click", () => openModal("modal-redeem-coupon"));
    $("btn-acc-verify")?.addEventListener("click", openVerificationModal);
    $("btn-acc-developers")?.addEventListener("click", openDevelopersPage);
    $("btn-acc-policy")?.addEventListener("click", openPartnersPolicyView);

    $("toggle-user-dark")?.addEventListener("change", (e) => {
      document.body.classList.toggle("app-dark", e.target.checked);
      localStorage.setItem("saad_dark_v5", e.target.checked ? "1" : "0");
    });

    $("toggle-user-curr")?.addEventListener("change", async (e) => {
      const enabled = e.target.checked;
      localStorage.setItem("saad_user_curr_on", enabled ? "1" : "0");
      if (state.user) {
        if (!state.userDoc) state.userDoc = {};
        state.userDoc.curriculumEnabledByUser = enabled;
        await setDoc(doc(db, "users", state.user.uid), {
          curriculumEnabledByUser: enabled,
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }
      syncCurriculumNavVisibility();
      showToast(enabled ? "ظهر تبويب المنهج الدراسي في الشريط السفلي" : "أُخفي تبويب المنهج الدراسي", "", "info", 2200);
    });
  }

  function openPartnersPolicyView() {
    const policy = String(state.appSettings?.partnersPolicy || "سياسة الشركاء قيد التحديث من الإدارة.").trim();
    openDetailView({
      title: "سياسة الشركاء والاستضافة",
      bodyHtml: `<div class="detail-card glass-panel"><p style="white-space:pre-wrap;line-height:1.9;font-size:0.90rem;margin:0;">${escapeHtml(policy)}</p></div>`,
      meta: { type: "policy" }
    });
  }

  /* ==========================================================================
     بوابة التوثيق الصارم (دار النشر السريع + الهوية الشخصية الاختيارية)
     ========================================================================== */

  function openVerificationModal() {
    if (!requireAuth("سجّل دخولك أولاً لتقديم طلب التوثيق.")) return;
    idImgDataUrl = "";
    selfieImgDataUrl = "";
    if ($("lbl-pick-id-img")) $("lbl-pick-id-img").textContent = "إرفاق صورة الوثيقة";
    if ($("lbl-pick-selfie-img")) $("lbl-pick-selfie-img").textContent = "إرفاق سيلفي مع الوثيقة";

    const s = state.appSettings || {};
    const contacts = [];
    if (s.supportWhatsapp) {
      const digits = String(s.supportWhatsapp).replace(/\D/g, "");
      contacts.push(`<a href="https://wa.me/${digits}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs"><span class="ms-icon">chat</span><span>واتساب التوثيق السريع</span></a>`);
    }
    if (s.supportEmail) {
      contacts.push(`<a href="mailto:${escapeHtml(s.supportEmail)}" class="btn btn-soft btn-xs"><span class="ms-icon">mail</span><span>بريد الإدارة</span></a>`);
    }
    if (s.socialLinks?.facebook) {
      contacts.push(`<a href="${escapeHtml(s.socialLinks.facebook)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs">صفحة فيسبوك</a>`);
    }
    if ($("verify-fast-contacts")) {
      $("verify-fast-contacts").innerHTML = contacts.join("") || `<span class="field-hint">تواصل مع دار النشر الخاصة بك لمراسلة إدارة ص.</span>`;
    }

    const idAllowed = s.idVerificationEnabled !== false;
    $("verify-id-section")?.classList.toggle("hidden", !idAllowed);
    openModal("modal-verification");
  }

  async function submitVerifyIdForm(e) {
    e.preventDefault();
    if (!state.user) return;
    if (!idImgDataUrl || !selfieImgDataUrl) {
      return showToast("ارفق الصورتين المطلوبتين", "صورة الوثيقة الرسمية + صورة سيلفي مع الوثيقة مطلوبتان لإتمام التحقق.", "warning", 4000);
    }

    const btn = $("btn-submit-verify-id");
    await withLock("submit_verify_id", btn, async () => {
      await addDoc(collection(db, "verificationRequests"), {
        uid: state.user.uid,
        email: String(state.user.email || "").toLowerCase(),
        channel: "id_card",
        authorName: $("vid-author-name").value.trim(),
        fullName: $("vid-full-name").value.trim(),
        docType: $("vid-doc-type").value,
        docNumber: $("vid-doc-num").value.trim(),
        booksList: $("vid-books").value.trim(),
        idPhotoDataUrl: idImgDataUrl,
        selfiePhotoDataUrl: selfieImgDataUrl,
        requestedBadge: "blue",
        status: "pending",
        createdAt: serverTimestamp()
      });

      $("form-verify-id").reset();
      idImgDataUrl = "";
      selfieImgDataUrl = "";
      closeAllModals();
      showToast("تم إرسال طلب التوثيق بنجاح", "ستراجعه الإدارة وتُحذف صور الهوية تلقائياً فور البت في الطلب.", "success", 4500);
    });
  }

  /* ==========================================================================
     تفعيل أكواد الاشتراك على الخادم (عبر saad-bridge /redeem-coupon)
     ========================================================================== */

  async function handleRedeemCouponForm(e) {
    e.preventDefault();
    if (!requireAuth("سجّل دخولك أولاً لتفعيل الكود على حسابك.")) return;
    const btn = $("btn-redeem-submit");
    const code = $("input-coupon-code").value.trim().toUpperCase();
    if (!code) return;

    await withLock("redeem_coupon", btn, async () => {
      try {
        const token = await state.user.getIdToken();
        const res = await fetch(`${getBridgeUrl()}/redeem-coupon`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ code })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "تعذّر تفعيل الكود.");
        }
        $("input-coupon-code").value = "";
        closeAllModals();
        await reloadUserAfterCoupon?.();
        showToast("تم تفعيل اشتراكك بنجاح", `مدة الصلاحية: ${data.days} يوماً.`, "success", 4000);
      } catch (err) {
        showToast("تعذّر التفعيل", err.message, "error", 4200);
      }
    });
  }

  function bind() {
    $("btn-pick-id-img")?.addEventListener("click", () => $("input-verify-id-img")?.click());
    $("input-verify-id-img")?.addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        idImgDataUrl = await compressImage(f, 820, 820, 0.76);
        if ($("lbl-pick-id-img")) $("lbl-pick-id-img").textContent = "تم إرفاق صورة الوثيقة";
        showToast("تم إرفاق صورة الوثيقة", "", "success", 1800);
      } catch (err) {
        showToast("تعذّرت معالجة الصورة", err.message, "error");
      }
      e.target.value = "";
    });

    $("btn-pick-selfie-img")?.addEventListener("click", () => $("input-verify-selfie-img")?.click());
    $("input-verify-selfie-img")?.addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        selfieImgDataUrl = await compressImage(f, 820, 820, 0.76);
        if ($("lbl-pick-selfie-img")) $("lbl-pick-selfie-img").textContent = "تم إرفاق صورة السيلفي";
        showToast("تم إرفاق صورة السيلفي", "", "success", 1800);
      } catch (err) {
        showToast("تعذّرت معالجة الصورة", err.message, "error");
      }
      e.target.value = "";
    });

    $("form-verify-id")?.addEventListener("submit", submitVerifyIdForm);
    $("form-redeem-coupon")?.addEventListener("submit", handleRedeemCouponForm);
  }

  return {
    bind,
    openAccountSettingsPage,
    openVerificationModal,
    openPartnersPolicyView
  };
}
