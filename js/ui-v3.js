/* ==========================================================================
   مركّب واجهات الإصدار الرسمي v3.0.0 (saad-app/js/ui-v3.js)
   - شاشة التهيئة الأولى المطمئنة
   - الفقاعة الدائرية العائمة للبودكاست بحلقة التقدم SVG
   - صفحة الحلقة المستقلة الكاملة
   - أيقونة مشاركة الملف المحلي باسمه المعدّل في ص
   - قسم ونافذة التحديث الذاتي للتطبيق بنسبة مئوية رقمية
   ========================================================================== */

export function mountV3Interface(currentVersionName = "3.0.0") {
  // 1. تعزيز شاشة الإقلاع برسالة تهيئة مطمئنة
  const loader = document.getElementById("app-loader");
  if (loader && !document.getElementById("app-loader-status")) {
    const status = document.createElement("p");
    status.id = "app-loader-status";
    status.className = "app-loader-status";
    status.textContent = "جاري تهيئة مكتبتك وتجهيز القارئ...";
    loader.appendChild(status);
  }

  // 2. إضافة أيقونة مشاركة الملف المحلي (للملفات المحلية فقط) بجانب زر التعديل
  const editLocalBtn = document.getElementById("btn-book-edit-local");
  if (editLocalBtn && !document.getElementById("btn-book-share-local")) {
    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.id = "btn-book-share-local";
    shareBtn.className = "minimal-icon-btn hidden";
    shareBtn.title = "مشاركة الملف باسمه المعدّل";
    shareBtn.setAttribute("aria-label", "مشاركة الملف");
    shareBtn.innerHTML = `<span class="ms-icon">ios_share</span>`;
    editLocalBtn.parentNode.insertBefore(shareBtn, editLocalBtn);
  }

  // 3. الفقاعة الدائرية العائمة للبودكاست
  if (!document.getElementById("podcast-floating-bubble")) {
    const bubble = document.createElement("div");
    bubble.id = "podcast-floating-bubble";
    bubble.className = "pod-floating-bubble hidden";
    bubble.innerHTML = `
      <button type="button" id="pod-bubble-main-btn" class="pod-bubble-main" aria-label="فتح صفحة الحلقة">
        <svg class="pod-bubble-ring" viewBox="0 0 64 64" aria-hidden="true">
          <circle class="pod-ring-track" cx="32" cy="32" r="28"></circle>
          <circle id="pod-bubble-ring-progress" class="pod-ring-fill" cx="32" cy="32" r="28"></circle>
        </svg>
        <img id="pod-bubble-art" class="pod-bubble-art" src="" alt="">
      </button>
      <button type="button" id="pod-bubble-toggle-btn" class="pod-bubble-toggle" aria-label="تشغيل أو إيقاف">
        <span id="pod-bubble-play-icon" class="ms-icon">play_arrow</span>
      </button>
    `;
    document.body.appendChild(bubble);
  }

  // 4. صفحة الحلقة المستقلة الكاملة
  if (!document.getElementById("podcast-episode-sheet")) {
    const sheet = document.createElement("section");
    sheet.id = "podcast-episode-sheet";
    sheet.className = "pod-ep-sheet hidden";
    sheet.setAttribute("aria-label", "مشغل الحلقة");
    sheet.innerHTML = `
      <div class="pod-ep-sheet-inner">
        <header class="pod-ep-sheet-head">
          <button type="button" id="btn-ep-sheet-close" class="minimal-icon-btn" aria-label="تصغير">
            <span class="ms-icon">keyboard_arrow_down</span>
          </button>
          <span class="pod-ep-sheet-crumb">يُشغّل الآن</span>
          <button type="button" id="btn-ep-sheet-stop" class="minimal-icon-btn" aria-label="إغلاق المشغل">
            <span class="ms-icon">close</span>
          </button>
        </header>

        <div class="pod-ep-art-box">
          <img id="ep-sheet-art" src="" alt="">
        </div>

        <div class="pod-ep-meta">
          <h2 id="ep-sheet-title" class="safe-text">عنوان الحلقة</h2>
          <button type="button" id="ep-sheet-show-btn" class="pod-ep-show-link">
            <span id="ep-sheet-show-name">اسم البودكاست</span>
            <span class="ms-icon" style="font-size:16px;">chevron_left</span>
          </button>
          <span id="ep-sheet-buffer-hint" class="pill-tag pill-neutral">بث مباشر ذكي</span>
        </div>

        <div class="pod-ep-seek-wrap">
          <input type="range" id="ep-sheet-seek" class="pod-ep-seek" min="0" max="100" value="0" dir="ltr">
          <div class="pod-ep-times" dir="ltr">
            <span id="ep-sheet-cur-time">00:00</span>
            <span id="ep-sheet-dur-time">--:--</span>
          </div>
        </div>

        <div class="pod-ep-controls">
          <button type="button" id="btn-ep-sheet-back15" class="pod-ctrl-sub" aria-label="رجوع 15 ثانية">
            <span class="ms-icon">replay_10</span>
            <small>15-</small>
          </button>
          <button type="button" id="btn-ep-sheet-play" class="pod-ctrl-main" aria-label="تشغيل وإيقاف">
            <span id="ep-sheet-play-icon" class="ms-icon">play_arrow</span>
          </button>
          <button type="button" id="btn-ep-sheet-fwd30" class="pod-ctrl-sub" aria-label="تقديم 30 ثانية">
            <span class="ms-icon">forward_30</span>
            <small>30+</small>
          </button>
        </div>

        <div class="pod-ep-actions-row">
          <button type="button" id="btn-ep-sheet-speed" class="btn btn-soft btn-xs" dir="ltr">1x</button>
          <button type="button" id="btn-ep-sheet-sleep" class="btn btn-ghost btn-xs">
            <span class="ms-icon">bedtime</span><span>مؤقت النوم</span>
          </button>
          <button type="button" id="btn-ep-sheet-download" class="btn btn-ghost btn-xs">
            <span class="ms-icon">download</span><span>تنزيل</span>
          </button>
          <button type="button" id="btn-ep-sheet-share" class="btn btn-ghost btn-xs">
            <span class="ms-icon">share</span><span>مشاركة</span>
          </button>
        </div>

        <div class="pod-ep-desc-card glass-panel">
          <h4>عن هذه الحلقة</h4>
          <p id="ep-sheet-desc" class="safe-text"></p>
        </div>
      </div>
    `;
    document.body.appendChild(sheet);
  }

  // 5. نافذة التحديث الذاتي للتطبيق داخل modal-backdrop (نسبة مئوية رقمية بدون شريط تقليدي)
  const backdrop = document.getElementById("modal-backdrop");
  if (backdrop && !document.getElementById("modal-app-update")) {
    const dlg = document.createElement("div");
    dlg.id = "modal-app-update";
    dlg.className = "modal-dialog hidden";
    dlg.innerHTML = `
      <div class="modal-header">
        <h3 id="upd-ver-title">تحديث جديد لتطبيق ص</h3>
        <button type="button" id="btn-upd-close-x" class="minimal-icon-btn modal-close" aria-label="إغلاق">
          <span class="ms-icon">close</span>
        </button>
      </div>
      <div class="modal-body">
        <p id="upd-release-notes" class="upd-notes-box safe-text"></p>
        <div id="upd-progress-box" class="upd-progress-box hidden">
          <div id="upd-percent-num" class="upd-percent-num" dir="ltr">0%</div>
          <p id="upd-status-text" class="field-hint">جاري تحميل التحديث...</p>
        </div>
        <div class="inline-actions" style="justify-content:flex-end;margin-top:16px;">
          <button type="button" id="btn-upd-later" class="btn btn-ghost btn-sm">لاحقاً</button>
          <button type="button" id="btn-upd-start" class="btn btn-primary btn-sm">
            <span class="ms-icon">system_update</span><span>تحديث الآن</span>
          </button>
        </div>
      </div>
    `;
    backdrop.appendChild(dlg);
  }

  // 6. بطاقة «تحديث التطبيق واكتشاف آخر إصدار» داخل صفحة حسابي والإعدادات
  const profileView = document.getElementById("view-profile");
  if (profileView && !document.getElementById("saad-v3-update-card")) {
    const card = document.createElement("section");
    card.id = "saad-v3-update-card";
    card.className = "glass-panel upd-settings-card";
    card.innerHTML = `
      <div class="upd-settings-row">
        <div>
          <strong style="display:flex;align-items:center;gap:6px;font-size:0.92rem;">
            <span class="ms-icon" style="color:var(--brand);font-size:20px;">verified</span>
            <span>تحديث تطبيق ص</span>
            <span id="update-badge-dot" class="upd-dot hidden"></span>
          </strong>
          <span id="app-version-label" class="field-hint">الإصدار الرسمي ${currentVersionName}</span>
        </div>
        <button type="button" id="btn-check-app-update" class="btn btn-soft btn-xs">
          <span class="ms-icon">refresh</span><span>اكتشاف آخر إصدار</span>
        </button>
      </div>
    `;
    const clearBtn = document.getElementById("btn-clear-offline-cache");
    const targetParent = clearBtn?.closest("section, .glass-panel, .settings-card");
    if (targetParent?.parentNode) {
      targetParent.parentNode.insertBefore(card, targetParent.nextSibling);
    } else {
      profileView.appendChild(card);
    }
  }
}

export function setInitLoaderStatus(text) {
  const el = document.getElementById("app-loader-status");
  if (el) el.textContent = text;
}
