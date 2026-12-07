/**
 * منصة «ص» الجامعة — وحدة الحساب والإعدادات والأمان والتوثيق (js/account-verify.js) v5.1
 * - بطاقة الهوية + بطاقة عضوية Pro الذهبية مع تفعيل الكود المباشر
 * - شبكة الإحصائيات الرباعية (مكتبتي، أتممتها، سلسلة الأيام، هدف اليوم) + إحصائيات الكاتب/الدار
 * - إدارة الملفات الشخصية ووضع الأطفال + تخصيص الشريط السفلي والأدوات (الإظهار التدريجي)
 * - الأمان والخصوصية: رمز PIN (4 أرقام)، قفل بصمة الجهاز (أندرويد)، شاشة اختيار الملف، والأجهزة المسجلة
 * - تفضيلات القراءة، مساحة التخزين المحلية مع زر التنظيف، مركز الدعم وتحديث بيانات المؤلفين، والتحديث الذاتي
 */

import {
  db,
  collection,
  doc,
  setDoc,
  addDoc,
  serverTimestamp,
  APP_VERSION_NAME,
  APP_VERSION_CODE,
  state,
  $,
  $$,
  escapeHtml,
  normalizeNameKey,
  formatRelativeTime,
  formatBytes,
  getBridgeUrl,
  getPublicDomain,
  getActiveProfile,
  getReadingStats,
  hasBookAccess,
  saveLocalPrefs,
  renderAvatarSvg,
  renderSealHtml,
  showToast,
  openModal,
  closeAllModals,
  requireAuth,
  withLock,
  compressImage,
  SaadDB
} from "./core.js";
import { SaadDownloader } from "./downloader.js";

export function createAccountVerifyModule({
  openDetailView,
  openProfileGate,
  openProfileEditor,
  selectProfile,
  openPinPrompt,
  hasMainPin,
  removeRegisteredDevice,
  triggerGoogleSignIn,
  logoutUser,
  syncBottomNavVisibility,
  reloadUserAfterCoupon,
  openDevelopersPage,
  openTweetComposer,
  shareSmartLink,
  onNavPrefsChanged
}) {
  let idImgDataUrl = "";
  let selfieImgDataUrl = "";

  function computeCreatorStatsHtml() {
    if (!state.user) return "";
    const partnerId = state.userDoc?.linkedPartnerId || "";
    const authorName = state.userDoc?.linkedAuthorName || "";
    const canPost = state.isAdmin || Boolean(state.userDoc?.canPost);
    if (!partnerId && !authorName && !canPost) return "";

    const authorKey = normalizeNameKey(authorName);
    const myBooks = state.books.filter((b) =>
      b.trashed !== true && (
        (partnerId && b.partnerId === partnerId) ||
        (authorKey && normalizeNameKey(b.authorName) === authorKey)
      )
    );
    const totalReads = myBooks.reduce((sum, b) => sum + (Number(b.readsCount) || 0), 0);
    const myTweets = state.tweets.filter((t) => t.uid === state.user.uid);
    const totalInteractions = myTweets.reduce(
      (sum, t) => sum + (Number(t.likesCount) || 0) + (Number(t.repliesCount) || 0) + (Number(t.repostsCount) || 0),
      0
    );

    return `
      <div class="detail-card glass-panel">
        <div class="section-head">
          <h3>لوحة الكاتب / الناشر</h3>
          <button type="button" id="btn-acc-new-tweet" class="btn btn-primary btn-xs">
            <span class="ms-icon">edit_square</span><span>تغريدة جديدة</span>
          </button>
        </div>
        <div class="account-stats-grid" style="margin-bottom:0;">
          <div class="acc-stat-box glass-inset"><strong>${myBooks.length}</strong><span>أعمالي المنشورة</span></div>
          <div class="acc-stat-box glass-inset"><strong>${totalReads}</strong><span>إجمالي القراءات</span></div>
          <div class="acc-stat-box glass-inset"><strong>${myTweets.length}</strong><span>تغريداتي</span></div>
          <div class="acc-stat-box glass-inset"><strong>${totalInteractions}</strong><span>إجمالي التفاعل</span></div>
        </div>
      </div>`;
  }

  async function refreshStorageSummaryText() {
    const el = $("acc-storage-meta");
    if (!el) return;
    try {
      const [locals, offBooks, offEps] = await Promise.all([
        SaadDB.getAll("local_books"),
        SaadDB.getAll("offline_books"),
        SaadDB.getAll("offline_episodes")
      ]);
      const totalBytes = [...locals, ...offBooks, ...offEps].reduce((s, x) => s + (Number(x.size) || x.blob?.size || 0), 0);
      el.textContent = `المحفوظ محلياً: ${locals.length} ملف · ${offBooks.length} كتاب أوفلاين · ${offEps.length} حلقة بودكاست (${formatBytes(totalBytes)})`;
    } catch {
      el.textContent = "جاهز لحساب مساحة التخزين المحلية.";
    }
  }

  function openAccountSettingsPage() {
    const prof = getActiveProfile();
    const prefs = state.prefs || {};
    const stats = getReadingStats();
    const isDark = document.body.classList.contains("app-dark");
    const adminCurrEnabled = state.appSettings?.curriculaEnabled === true || state.appSettings?.enableCurriculum === true;
    const userCurrOn = Boolean(state.userDoc?.curriculumEnabledByUser) || localStorage.getItem("saad_user_curr_on") === "1";
    const saadApps = Array.isArray(state.appSettings?.saadApps) ? state.appSettings.saadApps : [];
    const soc = state.appSettings?.socialLinks || {};
    const eduCard = state.userDoc?.eduCard;
    const devices = Array.isArray(state.userDoc?.devices) ? state.userDoc.devices : [];
    const pinActive = hasMainPin();

    // إحصائيات القراءة
    const accessibleCount = state.books.filter((b) => b.trashed !== true && b.published !== false && hasBookAccess(b)).length + state.localBooks.length;
    const completedCount = Object.values(state.readingProgress || {}).filter((p) => Number(p?.percent) >= 95).length;

    const remoteCode = Number(state.appSettings?.latestVersionCode) || APP_VERSION_CODE;
    const remoteVerName = state.appSettings?.latestVersionName || state.appSettings?.latestVersion || APP_VERSION_NAME;
    const hasNewUpdate = remoteCode > APP_VERSION_CODE;

    const avatarHtml = state.user
      ? (prof.isMain && prof.useGooglePhoto && state.user.photoURL
          ? `<img src="${escapeHtml(state.user.photoURL)}" alt="" style="width:100%;height:100%;object-fit:cover;">`
          : renderAvatarSvg(prof.avatarId || "male_1"))
      : `<span class="ms-icon" style="font-size:32px;">person</span>`;

    const badgeHtml = state.userDoc?.verified ? renderSealHtml(state.userDoc.badgeType || "blue") : "";

    const html = `
      <!-- 1. بطاقة الهوية وعضوية Pro وتفعيل الكود -->
      <div class="detail-card glass-panel">
        ${state.user ? `
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
            <div class="partner-pill-logo" style="width:58px;height:58px;flex-shrink:0;">
              ${avatarHtml}
            </div>
            <div style="flex:1;min-width:0;">
              <div class="inline-actions" style="gap:6px;">
                <strong class="safe-text" style="font-size:1.02rem;">${escapeHtml(prof.name)}</strong>
                ${badgeHtml}
                ${state.isPro ? `<span class="pro-pill" style="padding:2px 8px;font-size:0.68rem;">Pro</span>` : ""}
              </div>
              <span class="field-hint safe-text" dir="ltr" style="display:block;text-align:right;">
                ${prof.isMain ? escapeHtml(state.user.email || "") : (prof.isKids ? "ملف أطفال محمي" : "ملف شخصي مستقل")}
              </span>
              ${eduCard?.schoolName ? `<span class="field-hint safe-text" style="display:block;">المدرسة: ${escapeHtml(eduCard.schoolName)}</span>` : ""}
            </div>
            <div class="inline-actions" style="gap:6px;">
              <button type="button" id="btn-acc-edit-profile" class="icon-btn icon-btn-sm glass-orb-btn" title="تعديل الملف"><span class="ms-icon">edit</span></button>
              <button type="button" id="btn-acc-logout-top" class="icon-btn icon-btn-sm glass-orb-btn" title="تسجيل الخروج"><span class="ms-icon">logout</span></button>
            </div>
          </div>

          <div class="pro-banner-card" style="margin-bottom:12px;">
            <div class="pro-banner-icon"><span class="ms-icon">workspace_premium</span></div>
            <div style="flex:1;min-width:0;">
              <strong style="display:block;font-size:0.88rem;">
                ${state.isPro ? `عضوية مشترك ص Pro النشطة (${state.activeSubCount})` : "ارتقِ إلى تجربة ص Pro الملكية"}
              </strong>
              <span class="field-hint" style="display:block;">
                ${state.isPro
                  ? "تشمل قراءة كتب اشتراكك أوفلاين، واجهة ملكية، مظهر القارئ الملكي، وحد 2000 حرف للتغريدات."
                  : "الاشتراك في أي دار نشر أو مكتبة ص يمنحك شارة Pro والواجهة الذهبية وكامل الميزات."}
              </span>
            </div>
          </div>

          <form id="form-inline-coupon" style="display:flex;gap:8px;align-items:center;">
            <input type="text" id="input-inline-coupon" class="input" dir="ltr" placeholder="أدخل كود الاشتراك أو الهدية..." style="flex:1;">
            <button type="submit" id="btn-inline-coupon" class="btn btn-primary btn-sm">تفعيل الكود</button>
          </form>
        ` : `
          <div style="text-align:center;padding:8px 0;">
            <div class="auth-mini-mark" style="margin-bottom:10px;">ص</div>
            <h2 style="margin:0 0 6px;font-size:1.18rem;">مرحباً بك في منصة ص</h2>
            <p class="field-hint" style="margin-bottom:14px;">سجّل دخولك مجاناً لحفظ تقدم القراءة، مزامنة البودكاست عبر أجهزتك، واستخدام القارئ المحلي.</p>
            <button type="button" class="btn btn-primary btn-sm" id="btn-acc-login">
              <span class="ms-icon">login</span><span>تسجيل الدخول بحساب Google</span>
            </button>
          </div>
        `}
      </div>

      <!-- 2. شبكة الإحصائيات الرباعية -->
      ${state.user ? `
        <div class="account-stats-grid">
          <div class="acc-stat-box glass-panel"><strong>${accessibleCount}</strong><span>مكتبتي</span></div>
          <div class="acc-stat-box glass-panel"><strong>${completedCount}</strong><span>أتممتها</span></div>
          <div class="acc-stat-box glass-panel"><strong>${stats.streak || 0}</strong><span>سلسلة الأيام</span></div>
          <div class="acc-stat-box glass-panel"><strong>${Math.round(stats.todayMinutes || 0)}/${prefs.dailyGoalMinutes || 20} د</strong><span>هدف اليوم</span></div>
        </div>` : ""}

      <!-- 3. لوحة إحصائيات الكاتب / الدار (تظهر فقط للحسابات الموثقة أو المصرّح لها بالنشر) -->
      ${computeCreatorStatsHtml()}

      <!-- 4. الملفات الشخصية ووضع الأطفال -->
      ${state.user ? `
        <div class="detail-card glass-panel">
          <div class="section-head">
            <h3>الملفات الشخصية ووضع الأطفال</h3>
            <span class="field-hint">${state.profiles.length}/6</span>
          </div>
          <div class="profiles-row-grid">
            ${state.profiles.map((p) => {
              const active = p.id === state.activeProfileId;
              const art = (p.isMain && p.useGooglePhoto && state.user?.photoURL)
                ? `<img src="${escapeHtml(state.user.photoURL)}" alt="" style="width:100%;height:100%;object-fit:cover;">`
                : renderAvatarSvg(p.avatarId || "male_1");
              return `
                <button type="button" class="profile-mini-tile ${active ? "active" : ""}" data-acc-switch-prof="${escapeHtml(p.id)}">
                  <div class="partner-pill-logo" style="width:46px;height:46px;">${art}</div>
                  <strong class="safe-text" style="font-size:0.80rem;">${escapeHtml(p.name)}</strong>
                  <span class="field-hint" style="font-size:0.68rem;">${p.isKids ? "أطفال" : (p.isMain && pinActive ? "محمي" : (p.isMain ? "رئيسي" : "مستقل"))}</span>
                </button>`;
            }).join("")}
            ${state.profiles.length < 6 ? `
              <button type="button" class="profile-mini-tile" id="btn-acc-add-profile">
                <div class="partner-pill-logo" style="width:46px;height:46px;"><span class="ms-icon">add</span></div>
                <strong style="font-size:0.80rem;">ملف جديد</strong>
                <span class="field-hint" style="font-size:0.68rem;">${state.profiles.length}/6</span>
              </button>` : ""}
          </div>
        </div>` : ""}

      <!-- 5. تخصيص الشريط السفلي والأدوات (الإظهار التدريجي) -->
      <div class="detail-card glass-panel">
        <div class="section-head"><h3>تخصيص الشريط السفلي والأدوات</h3></div>
        <label class="setting-row">
          <div>
            <strong>المظهر الليلي الهادئ</strong>
            <span>تبديل سلس للوضع الداكن الزجاجي</span>
          </div>
          <input type="checkbox" id="toggle-user-dark" class="switch-input" ${isDark ? "checked" : ""}>
        </label>
        <label class="setting-row">
          <div>
            <strong>وضع عدم الاتصال (الأوفلاين)</strong>
            <span>يُخفي الاستكشاف ويُبقي أدواتك المحلية والمحفوظة فقط</span>
          </div>
          <input type="checkbox" id="toggle-pref-offline" class="switch-input" ${prefs.offlineOnlyMode ? "checked" : ""}>
        </label>
        <label class="setting-row">
          <div>
            <strong>قسم البودكاست</strong>
            <span>الحلقات العربية والعالمية والتنزيل أوفلاين</span>
          </div>
          <input type="checkbox" id="toggle-pref-podcasts" class="switch-input" ${prefs.showPodcastsNav !== false ? "checked" : ""}>
        </label>
        <label class="setting-row">
          <div>
            <strong>مكتبتي وقراءة ملفات الجهاز (PDF / EPUB)</strong>
            <span>استيراد ملفاتك الخاصة وكتبك المحفوظة بدون إنترنت</span>
          </div>
          <input type="checkbox" id="toggle-pref-library" class="switch-input" ${prefs.showLibraryNav !== false ? "checked" : ""}>
        </label>
        ${adminCurrEnabled ? `
          <label class="setting-row">
            <div>
              <strong>قسم المنهج الدراسي</strong>
              <span>مخصّص للطلاب مع أدوات المراجعة وبطاقات الاستذكار والتقييم التربوي</span>
            </div>
            <input type="checkbox" id="toggle-user-curr" class="switch-input" ${userCurrOn ? "checked" : ""}>
          </label>` : ""}
      </div>

      <!-- 6. الأمان والخصوصية والأجهزة المسجلة -->
      ${state.user ? `
        <div class="detail-card glass-panel">
          <div class="section-head"><h3>الأمان والخصوصية</h3></div>
          <div class="setting-row" style="cursor:pointer;" id="row-acc-pin">
            <div>
              <strong>قفل الملف الرئيسي برمز PIN (4 أرقام)</strong>
              <span>${pinActive ? "مفعّل — الملف الرئيسي ووضع ولي الأمر محميان برمز" : "غير مفعّل — اضغط لتعيين رمز من 4 أرقام"}</span>
            </div>
            <span class="ms-icon" style="opacity:0.65;">chevron_left</span>
          </div>
          <label class="setting-row">
            <div>
              <strong>قفل التطبيق ببصمة أو رمز الجهاز</strong>
              <span>${state.isNative ? "حماية إضافية عند فتح التطبيق" : "متاح تلقائياً عند التثبيت في تطبيق ص للأندرويد"}</span>
            </div>
            <input type="checkbox" id="toggle-pref-biometric" class="switch-input" ${prefs.biometricLock ? "checked" : ""} ${state.isNative ? "" : "disabled"}>
          </label>
          <label class="setting-row">
            <div>
              <strong>شاشة اختيار الملف عند الفتح</strong>
              <span>عرض شاشة «من يقرأ الآن؟» عند تشغيل المنصة</span>
            </div>
            <input type="checkbox" id="toggle-pref-gate" class="switch-input" ${prefs.showProfileGateOnStart !== false ? "checked" : ""}>
          </label>

          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-subtle);">
            <div class="inline-actions" style="justify-content:space-between;margin-bottom:8px;">
              <strong style="font-size:0.86rem;">الأجهزة المسجلة (${devices.length}/${Number(state.appSettings?.defaultMaxDevices) || 5})</strong>
              ${!state.userDoc?.verified ? `
                <button type="button" id="btn-acc-verify" class="btn btn-soft btn-xs">
                  <span class="ms-icon">verified</span><span>توثيق مؤلف / جهة</span>
                </button>` : ""}
            </div>
            <div class="stack-list" style="gap:7px;">
              ${devices.length ? devices.map((d) => `
                <div class="glass-inset" style="padding:8px 11px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <div>
                    <strong style="display:block;font-size:0.81rem;">${escapeHtml(d.label || "جهاز")}</strong>
                    <span class="field-hint" style="font-size:0.71rem;">آخر نشاط: ${formatRelativeTime(d.lastActiveAt)}</span>
                  </div>
                  <button type="button" class="btn btn-ghost btn-xs" data-remove-device="${escapeHtml(d.id)}">إزالة</button>
                </div>`).join("") : `<span class="field-hint">لا توجد أجهزة مسجلة أخرى.</span>`}
            </div>
          </div>
        </div>` : ""}

      <!-- 7. تفضيلات القراءة -->
      <div class="detail-card glass-panel">
        <div class="section-head"><h3>تفضيلات القراءة</h3></div>
        <div class="setting-row">
          <div><strong>هدف القراءة اليومي</strong></div>
          <select id="sel-pref-goal" class="input" style="width:auto;min-width:118px;">
            ${[10, 20, 30, 45, 60].map((m) => `<option value="${m}" ${Number(prefs.dailyGoalMinutes || 20) === m ? "selected" : ""}>${m} دقيقة</option>`).join("")}
          </select>
        </div>
        <div class="setting-row">
          <div><strong>عدد كتب «أكمل رحلتك»</strong></div>
          <select id="sel-pref-continue" class="input" style="width:auto;min-width:118px;">
            ${[3, 5, 8].map((n) => `<option value="${n}" ${Number(prefs.continueLimit || 5) === n ? "selected" : ""}>${n} كتب</option>`).join("")}
          </select>
        </div>
        <div class="setting-row">
          <div><strong>إخفاء أشرطة القارئ تلقائياً</strong></div>
          <select id="sel-pref-autohide" class="input" style="width:auto;min-width:118px;">
            <option value="0" ${Number(prefs.readerAutoHideSec) === 0 ? "selected" : ""}>يدوي</option>
            <option value="8" ${Number(prefs.readerAutoHideSec ?? 8) === 8 ? "selected" : ""}>بعد 8 ثوانٍ</option>
            <option value="15" ${Number(prefs.readerAutoHideSec) === 15 ? "selected" : ""}>بعد 15 ثانية</option>
          </select>
        </div>
      </div>

      <!-- 8. التخزين والدعم الفني -->
      <div class="detail-card glass-panel">
        <div class="section-head"><h3>التخزين والدعم الفني</h3></div>
        <div class="setting-row">
          <div>
            <strong>مساحة التخزين المحلية</strong>
            <span id="acc-storage-meta">جاري الحساب...</span>
          </div>
          <button type="button" id="btn-acc-clean-storage" class="btn btn-ghost btn-xs">تنظيف</button>
        </div>
        <div class="setting-row">
          <div>
            <strong>مركز الدعم وتحديث بيانات المؤلفين</strong>
            <span>دعم فني، تحديث نبذة كاتب، أو طلب شراكة لدار نشر</span>
          </div>
          <button type="button" id="btn-acc-open-support" class="btn btn-soft btn-xs">فتح المركز</button>
        </div>
        <div class="setting-row">
          <div><strong>مشاركة منصة «ص»</strong></div>
          <button type="button" id="btn-acc-share-app" class="btn btn-ghost btn-xs">
            <span class="ms-icon">share</span><span>مشاركة</span>
          </button>
        </div>
      </div>

      <!-- 9. تحديث تطبيق ص -->
      <div class="detail-card glass-panel">
        <div class="setting-row" style="padding:2px 0;">
          <div>
            <strong>تحديث تطبيق ص</strong>
            <span>الإصدار الحالي ${APP_VERSION_NAME} ${hasNewUpdate ? `— يتوفر تحديث (${escapeHtml(remoteVerName)})` : "(محدّث)"}</span>
          </div>
          <button type="button" id="btn-acc-check-update" class="btn ${hasNewUpdate ? "btn-primary" : "btn-ghost"} btn-xs">
            <span class="ms-icon">${hasNewUpdate ? "download" : "refresh"}</span>
            <span>${hasNewUpdate ? "تحميل التحديث" : "اكتشاف آخر إصدار"}</span>
          </button>
        </div>
      </div>

      <!-- 10. تطبيقات منصة ص المستقلة -->
      ${saadApps.length ? `
        <div class="detail-card glass-panel">
          <div class="section-head"><h3>تطبيقات منصة ص</h3><span class="field-hint">تطبيقاتنا المستقلة</span></div>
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

      <!-- 11. تذييل الشراكة والمطورين -->
      <div class="detail-card glass-panel" style="text-align:center;">
        <strong style="display:block;font-size:0.92rem;margin-bottom:3px;">منصة ص</strong>
        <p class="field-hint" style="margin-bottom:12px;">مساحتك الهادئة للقراءة الرقمية والبودكاست وتغريدات الكُتّاب</p>
        <div class="inline-actions" style="justify-content:center;gap:12px;margin-bottom:10px;">
          <button type="button" class="text-link" id="btn-acc-policy">الشراكة مع ص</button>
          <button type="button" class="text-link" id="btn-acc-developers">بوابة المطورين (API)</button>
        </div>
        <div class="inline-actions" style="justify-content:center;gap:6px;">
          ${Object.entries(soc).filter(([, u]) => Boolean(u)).map(([k, u]) => `
            <a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" class="pill-tag pill-neutral" style="text-transform:uppercase;">${escapeHtml(k)}</a>
          `).join("")}
        </div>
      </div>
    `;

    openDetailView({ title: "الحساب والإعدادات", bodyHtml: html, meta: { type: "account" } });
    refreshStorageSummaryText();

    // ربط الأحداث داخل صفحة الحساب
    $("btn-acc-login")?.addEventListener("click", triggerGoogleSignIn);
    $("btn-acc-logout-top")?.addEventListener("click", async () => {
      await logoutUser();
      $("btn-detail-back")?.click();
    });
    $("btn-acc-edit-profile")?.addEventListener("click", () => openProfileEditor(state.activeProfileId));
    $("btn-acc-add-profile")?.addEventListener("click", () => openProfileEditor(""));
    $("btn-acc-new-tweet")?.addEventListener("click", () => openTweetComposer?.(null));
    $("btn-acc-verify")?.addEventListener("click", openVerificationModal);
    $("btn-acc-developers")?.addEventListener("click", openDevelopersPage);
    $("btn-acc-policy")?.addEventListener("click", openPartnersPolicyView);
    $("btn-acc-open-support")?.addEventListener("click", () => {
      if (!requireAuth("سجّل دخولك أولاً لتصلك إجابة الإدارة على طلبك.")) return;
      openModal("modal-support");
    });
    $("btn-acc-share-app")?.addEventListener("click", () => shareSmartLink?.(getPublicDomain()));

    // تفعيل الكود مباشرة من داخل بطاقة الحساب
    $("form-inline-coupon")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = ($("input-inline-coupon")?.value || "").trim().toUpperCase();
      if (!code) return;
      await redeemCouponCode(code, $("btn-inline-coupon"));
      if ($("input-inline-coupon")) $("input-inline-coupon").value = "";
    });

    // تبديل الملفات الشخصية مباشرة
    $$("[data-acc-switch-prof]").forEach((btn) => {
      btn.addEventListener("click", () => selectProfile(btn.dataset.accSwitchProf));
    });

    // تعيين / تغيير رمز PIN
    $("row-acc-pin")?.addEventListener("click", () => {
      if (hasMainPin()) {
        openPinPrompt({
          mode: "verify",
          title: "أدخل رمز PIN الحالي",
          desc: "تحقق من رمزك الحالي لتغييره.",
          onSuccess: () => {
            openPinPrompt({
              mode: "set",
              title: "تعيين رمز PIN جديد",
              desc: "اختر 4 أرقام جديدة لحماية الملف الرئيسي.",
              onSuccess: () => openAccountSettingsPage()
            });
          }
        });
      } else {
        openPinPrompt({
          mode: "set",
          title: "تعيين رمز PIN (4 أرقام)",
          desc: "يحمي هذا الرمز الملف الرئيسي ويمنع الخروج من وضع الأطفال بدون إذن.",
          onSuccess: () => openAccountSettingsPage()
        });
      }
    });

    // إزالة جهاز مسجل
    $$("[data-remove-device]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await removeRegisteredDevice(btn.dataset.removeDevice);
        openAccountSettingsPage();
      });
    });

    // مفاتيح التخصيص والأمان
    $("toggle-user-dark")?.addEventListener("change", (e) => {
      document.body.classList.toggle("app-dark", e.target.checked);
      localStorage.setItem("saad_dark_v5", e.target.checked ? "1" : "0");
    });
    $("toggle-pref-offline")?.addEventListener("change", (e) => {
      saveLocalPrefs({ offlineOnlyMode: e.target.checked });
      syncBottomNavVisibility();
      onNavPrefsChanged?.();
    });
    $("toggle-pref-podcasts")?.addEventListener("change", (e) => {
      saveLocalPrefs({ showPodcastsNav: e.target.checked });
      syncBottomNavVisibility();
    });
    $("toggle-pref-library")?.addEventListener("change", (e) => {
      saveLocalPrefs({ showLibraryNav: e.target.checked });
      syncBottomNavVisibility();
    });
    $("toggle-pref-biometric")?.addEventListener("change", (e) => {
      saveLocalPrefs({ biometricLock: e.target.checked });
      showToast(e.target.checked ? "تم تفعيل قفل بصمة الجهاز" : "تم إيقاف قفل البصمة", "", "info", 2000);
    });
    $("toggle-pref-gate")?.addEventListener("change", (e) => {
      saveLocalPrefs({ showProfileGateOnStart: e.target.checked });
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
      syncBottomNavVisibility();
      showToast(enabled ? "ظهر تبويب المنهج الدراسي في الشريط السفلي" : "أُخفي تبويب المنهج الدراسي", "", "info", 2200);
    });

    // تفضيلات القراءة
    $("sel-pref-goal")?.addEventListener("change", (e) => {
      saveLocalPrefs({ dailyGoalMinutes: Number(e.target.value) || 20 });
      openAccountSettingsPage();
    });
    $("sel-pref-continue")?.addEventListener("change", (e) => {
      saveLocalPrefs({ continueLimit: Number(e.target.value) || 5 });
    });
    $("sel-pref-autohide")?.addEventListener("change", (e) => {
      saveLocalPrefs({ readerAutoHideSec: Number(e.target.value) || 0 });
    });

    // تنظيف التخزين المؤقت والملفات المحمّلة
    $("btn-acc-clean-storage")?.addEventListener("click", async () => {
      await Promise.all([
        SaadDB.clear("offline_books"),
        SaadDB.clear("offline_episodes"),
        SaadDB.clear("download_chunks")
      ]);
      await SaadDownloader.refreshOfflineIndex();
      await refreshStorageSummaryText();
      showToast("تم تنظيف الملفات المحمّلة", "أُبقيت ملفاتك المحلية المضافة يدوياً دون مساس.", "success");
    });

    // اكتشاف آخر إصدار
    $("btn-acc-check-update")?.addEventListener("click", () => {
      const dlUrl = state.appSettings?.appDownloadUrl || state.appSettings?.apkUrl || "";
      if (hasNewUpdate && dlUrl) {
        window.open(dlUrl, "_blank", "noopener");
      } else {
        showToast(`أنت على أحدث إصدار (${APP_VERSION_NAME})`, "سيصلك إشعار فوري عند صدور أي نسخة جديدة.", "success", 2800);
      }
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
     التوثيق، تفعيل الأكواد، ومركز الدعم الفني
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
    if ($("verify-fast-contacts")) {
      $("verify-fast-contacts").innerHTML = contacts.join("") || `<span class="field-hint">تواصل مع دار النشر الخاصة بك لمراسلة إدارة ص.</span>`;
    }

    $("verify-id-section")?.classList.toggle("hidden", s.idVerificationEnabled === false);
    openModal("modal-verification");
  }

  async function submitVerifyIdForm(e) {
    e.preventDefault();
    if (!state.user) return;
    if (!idImgDataUrl || !selfieImgDataUrl) {
      return showToast("ارفق الصورتين المطلوبتين", "صورة الوثيقة الرسمية + صورة سيلفي مع الوثيقة مطلوبتان.", "warning", 4000);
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
      showToast("تم إرسال طلب التوثيق بنجاح", "تُحذف صور الهوية تلقائياً فور إنهاء المراجعة.", "success", 4200);
    });
  }

  async function redeemCouponCode(code, btnEl) {
    if (!requireAuth("سجّل دخولك أولاً لتفعيل الكود على حسابك.")) return;
    await withLock("redeem_coupon", btnEl, async () => {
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
        if (!res.ok || !data.ok) throw new Error(data.error || "تعذّر تفعيل الكود.");
        closeAllModals();
        await reloadUserAfterCoupon?.();
        showToast("تم تفعيل اشتراكك بنجاح", `مدة الصلاحية: ${data.days} يوماً.`, "success", 4000);
      } catch (err) {
        showToast("تعذّر التفعيل", err.message, "error", 4200);
      }
    });
  }

  async function submitSupportTicketForm(e) {
    e.preventDefault();
    if (!requireAuth("سجّل دخولك أولاً لإرسال طلبك.")) return;
    const btn = $("btn-submit-support");
    await withLock("submit_support", btn, async () => {
      const type = $("sup-type").value || "support";
      const subject = $("sup-subject").value.trim();
      const authorName = $("sup-author-name").value.trim();
      const contact = $("sup-contact").value.trim();
      const message = $("sup-message").value.trim();
      if (!subject || !message) return;

      await addDoc(collection(db, "supportTickets"), {
        uid: state.user.uid,
        userName: getActiveProfile().name || state.user.displayName || "مستخدم",
        userEmail: state.user.email || "",
        type,
        subject,
        authorName,
        contact,
        message,
        bio: type === "author_update" ? message : "",
        status: "open",
        createdAt: serverTimestamp()
      });

      $("form-support-ticket").reset();
      closeAllModals();
      showToast("تم استلام طلبك بنجاح", "ستراجعه الإدارة وترد عليك في أقرب وقت.", "success", 4000);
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
      } catch (err) { showToast("تعذّرت معالجة الصورة", err.message, "error"); }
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
      } catch (err) { showToast("تعذّرت معالجة الصورة", err.message, "error"); }
      e.target.value = "";
    });

    $("form-verify-id")?.addEventListener("submit", submitVerifyIdForm);
    $("form-support-ticket")?.addEventListener("submit", submitSupportTicketForm);
    $("form-redeem-coupon")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = ($("input-coupon-code")?.value || "").trim().toUpperCase();
      if (!code) return;
      await redeemCouponCode(code, $("btn-redeem-submit"));
      if ($("input-coupon-code")) $("input-coupon-code").value = "";
    });
  }

  return {
    bind,
    openAccountSettingsPage,
    openVerificationModal,
    openPartnersPolicyView
  };
}
