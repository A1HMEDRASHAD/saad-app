/**
 * منصة «ص» الجامعة — وحدة الاستكشاف، المكتبة، تفاصيل الكتب والشركاء والمؤلفين (js/explore-books.js) v5.0
 * - خوارزمية عميقة لترتيب الكتب حسب التفاعل ومواءمة اهتمامات كل ملف شخصي
 * - إخفاء زر القراءة السحابية في الويب لجميع الزوار والمستخدمين وإبقائها للتطبيق أو الحساب الإداري فقط
 * - بطاقة «أكمل رحلتك» الموحدة (آخر كتاب + آخر حلقة بودكاست)
 * - تقييم واحد لكل قارئ (بدون تكرار)، تعليقات متسلسلة، وصفحة المطورين API المفهرسة
 */

import {
  db,
  collection,
  doc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  FIREBASE_CONFIG,
  state,
  $,
  $$,
  escapeHtml,
  normalizeNameKey,
  toMs,
  formatRelativeTime,
  formatDuration,
  formatBytes,
  getPartnerById,
  getAuthorByName,
  getActiveProfile,
  hasBookAccess,
  canReadCloudBooksHere,
  getPublicDomain,
  renderSealHtml,
  renderAvatarSvg,
  showToast,
  openModal,
  requireAuth,
  withLock,
  copyText,
  SaadDB
} from "./core.js";
import { SaadDownloader } from "./downloader.js";

export function createExploreBooksModule({
  openDetailView,
  openReader,
  openPodcastEpisode,
  openTweetComposer,
  openReportModal,
  renderPartnerTweetsHtml,
  renderAuthorTweetsHtml
}) {
  let activeBookDetailId = null;

  /* ==========================================================================
     1. الخوارزمية العميقة لترتيب الكتب واقتراحاتها
     ========================================================================== */

  function getVisibleBooks() {
    return state.books.filter((b) => {
      if (b.trashed === true || b.published === false) return false;
      const p = getPartnerById(b.partnerId);
      if (p?.type === "curriculum" || b.isCurriculum) return false;
      if (p?.status === "suspended") return false;
      return true;
    });
  }

  function scoreTrending(b) {
    const ageHours = Math.max(1, (Date.now() - toMs(b.createdAt)) / 3600000);
    const engagement =
      (Number(b.readsCount) || 0) * 2.2 +
      (Number(b.likesCount) || 0) * 3.0 +
      (Number(b.reviewsCount) || 0) * 4.5 +
      (Number(b.avgRating) || 0) * (Number(b.ratingCount) ? 8 : 0);
    return (engagement + 12) / Math.pow((ageHours + 24) / 24, 0.35);
  }

  function scoreForActiveProfile(b) {
    const prof = getActiveProfile();
    const interests = (Array.isArray(prof.interests) ? prof.interests : []).map(normalizeNameKey).filter(Boolean);
    const hay = normalizeNameKey(`${b.category || ""} ${b.title || ""} ${b.authorName || ""}`);

    let score = scoreTrending(b) * 0.4;
    if (interests.some((tag) => hay.includes(tag))) score += 45;
    if (state.followingPartners.has(b.partnerId)) score += 30;
    if (b.authorName && state.followingAuthors.has(normalizeNameKey(b.authorName))) score += 35;

    // تعزيز التصنيفات المشابهة لما قرأه هذا الملف سابقاً
    const readIds = Object.keys(state.readingProgress || {});
    if (readIds.length) {
      const readCats = new Set(
        readIds
          .map((id) => state.books.find((x) => x.id === id)?.category)
          .filter(Boolean)
          .map(normalizeNameKey)
      );
      if (b.category && readCats.has(normalizeNameKey(b.category))) score += 24;
    }
    return score;
  }

  /* ==========================================================================
     2. بناء بطاقة الكتاب + شريط تثبيت التطبيق + بطاقة أكمل رحلتك
     ========================================================================== */

  function renderBookCardHtml(b, idx = 0) {
    const isOffline = state.offlineBookIds.has(b.id);
    const prog = state.readingProgress?.[b.id];
    const pct = prog?.percent ? Math.round(prog.percent) : 0;
    const delay = Math.min(idx * 25, 240);
    return `
      <article class="book-card glass-panel" style="animation-delay:${delay}ms;" data-open-book="${escapeHtml(b.id)}" data-is-local="${b.isLocal ? "1" : "0"}">
        <div class="book-cover-box">
          ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" alt="${escapeHtml(b.title)}" loading="lazy">` : `<span>${escapeHtml((b.title || "ص").slice(0, 1))}</span>`}
          ${b.isLocal
            ? `<span class="book-cover-badge free">محلي</span>`
            : (b.freeRead ? `<span class="book-cover-badge free">مجاني</span>` : `<span class="book-cover-badge">Pro</span>`)
          }
          ${isOffline ? `<span class="book-cover-badge offline">أوفلاين</span>` : ""}
        </div>
        <h4 class="book-card-title safe-text">${escapeHtml(b.title)}</h4>
        <span class="book-card-author safe-text">${escapeHtml(b.authorName || (b.isLocal ? "ملف على جهازك" : "مؤلف"))}</span>
        <div class="book-card-meta">
          <span>${b.avgRating ? `★ ${Number(b.avgRating).toFixed(1)}` : escapeHtml(String(b.format || "PDF").toUpperCase())}</span>
          <span>${pct > 0 ? `${pct}%` : escapeHtml(b.category || "")}</span>
        </div>
      </article>`;
  }

  function renderWebInstallBanner() {
    const banner = $("web-install-banner");
    if (!banner) return;
    if (state.isNative) {
      banner.classList.add("hidden");
      return;
    }

    const s = state.appSettings || {};
    const dlUrl = s.appDownloadUrl || s.apkUrl || "#";
    const src = s.downloadSource || "direct_apk";
    const srcMap = {
      google_play: { icon: "shop", label: "احصل عليه من Google Play" },
      app_gallery: { icon: "shopping_bag", label: "تحميل من AppGallery" },
      direct_apk: { icon: "android", label: "تثبيت تطبيق ص (APK)" },
      external: { icon: "download", label: "تثبيت تطبيق ص" }
    };
    const meta = srcMap[src] || srcMap.direct_apk;

    $("install-source-icon").textContent = meta.icon;
    $("install-source-label").textContent = meta.label;
    const cta = $("btn-web-install-cta");
    if (cta) {
      cta.href = dlUrl;
      cta.classList.toggle("hidden", dlUrl === "#");
    }
    banner.classList.remove("hidden");
  }

  function renderContinueJourney() {
    const slot = $("continue-journey-slot");
    if (!slot) return;
    const cards = [];

    // 1) آخر كتاب مقروء
    const readEntries = Object.entries(state.readingProgress || {})
      .filter(([, v]) => v && v.updatedAt)
      .sort((a, b) => toMs(b[1].updatedAt) - toMs(a[1].updatedAt));

    if (readEntries.length) {
      const [bookId, prog] = readEntries[0];
      const book = state.books.find((b) => b.id === bookId) || state.localBooks.find((b) => b.id === bookId);
      if (book) {
        cards.push(`
          <button type="button" class="journey-card glass-panel" data-open-book="${escapeHtml(book.id)}" data-is-local="${book.isLocal ? "1" : "0"}">
            <div class="journey-thumb">
              ${book.coverUrl ? `<img src="${escapeHtml(book.coverUrl)}" alt="">` : `<span>${escapeHtml((book.title || "ص").slice(0, 1))}</span>`}
            </div>
            <div style="flex:1;min-width:0;">
              <span class="pill-tag pill-accent" style="margin-bottom:4px;">أكمل القراءة · ${Math.round(prog.percent || 0)}%</span>
              <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(book.title)}</strong>
              <span class="field-hint">${escapeHtml(book.authorName || "")}</span>
            </div>
            <span class="ms-icon" style="color:var(--brand);">arrow_back_ios</span>
          </button>`);
      }
    }

    // 2) آخر حلقة بودكاست مسموعة (متزامنة سحابياً عبر الأجهزة)
    const podEntries = Object.entries(state.podcastProgress || {})
      .filter(([, v]) => v && v.audioUrl && !v.completed)
      .sort((a, b) => toMs(b[1].updatedAt) - toMs(a[1].updatedAt));

    if (podEntries.length) {
      const [epId, ep] = podEntries[0];
      cards.push(`
        <button type="button" class="journey-card glass-panel" data-resume-journey-ep="${escapeHtml(epId)}">
          <div class="journey-thumb square">
            ${ep.artwork ? `<img src="${escapeHtml(ep.artwork)}" alt="">` : `<span class="ms-icon">podcasts</span>`}
          </div>
          <div style="flex:1;min-width:0;">
            <span class="pill-tag pill-info" style="margin-bottom:4px;">أكمل الاستماع · ${formatDuration(ep.position || 0)}</span>
            <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(ep.title || "حلقة بودكاست")}</strong>
            <span class="field-hint">${escapeHtml(ep.showTitle || "")}</span>
          </div>
          <span class="ms-icon" style="color:var(--brand);">play_circle</span>
        </button>`);
    }

    if (!cards.length) {
      slot.classList.add("hidden");
      slot.innerHTML = "";
      return;
    }
    slot.innerHTML = `<div class="journey-grid">${cards.join("")}</div>`;
    slot.classList.remove("hidden");
  }

  /* ==========================================================================
     3. عرض صفحة الاستكشاف (الكتب) وصفحة مكتبتي
     ========================================================================== */

  function renderExplore() {
    renderWebInstallBanner();
    renderContinueJourney();

    // شريط دور النشر والمكتبات
    const partnersRail = $("explore-partners-rail");
    if (partnersRail) {
      const list = state.partners.filter((p) => p.type !== "curriculum" && p.status !== "suspended");
      partnersRail.innerHTML = list.length
        ? list.map((p) => `
            <button type="button" class="partner-pill-card glass-panel" data-open-partner="${escapeHtml(p.id)}">
              <div class="partner-pill-logo">
                ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}" loading="lazy">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
              </div>
              <span class="partner-pill-name safe-text">${escapeHtml(p.name)}</span>
              ${renderSealHtml(p.badgeType || (p.type === "library" ? "emerald" : "gold"))}
            </button>`).join("")
        : `<p class="field-hint">لا توجد دور نشر مضافة بعد.</p>`;
    }

    const allBooks = getVisibleBooks();

    // شريط التصنيفات
    const catBar = $("explore-categories-bar");
    if (catBar) {
      const cats = [...new Set(allBooks.map((b) => String(b.category || "").trim()).filter(Boolean))].slice(0, 14);
      catBar.innerHTML = `<button type="button" class="pill-chip ${state.selectedCategory === "all" ? "active" : ""}" data-cat="all">الكل</button>` +
        cats.map((c) => `<button type="button" class="pill-chip ${state.selectedCategory === c ? "active" : ""}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join("");
    }

    const filtered = state.selectedCategory === "all"
      ? allBooks
      : allBooks.filter((b) => String(b.category || "").trim() === state.selectedCategory);

    // الأكثر رواجاً
    const trending = [...filtered].sort((a, b) => scoreTrending(b) - scoreTrending(a)).slice(0, 10);
    const tGrid = $("explore-trending-grid");
    if (tGrid) {
      tGrid.innerHTML = trending.length
        ? trending.map((b, i) => renderBookCardHtml(b, i)).join("")
        : `<div class="empty-state">لا توجد كتب منشورة في هذا التصنيف حالياً.</div>`;
    }

    // مختارات للملف النشط
    const prof = getActiveProfile();
    if ($("explore-for-you-title")) {
      $("explore-for-you-title").textContent = state.user ? `مختارات لـ ${prof.name}` : "مختارات لك";
    }
    const forYou = [...filtered].sort((a, b) => scoreForActiveProfile(b) - scoreForActiveProfile(a)).slice(0, 10);
    const fGrid = $("explore-foryou-grid");
    if (fGrid) {
      fGrid.innerHTML = forYou.length
        ? forYou.map((b, i) => renderBookCardHtml(b, i)).join("")
        : `<div class="empty-state">ابدأ بتصفح الكتب وتخصيص اهتمامات ملفك لتقترح لك الخوارزمية ما يناسب ذائقتك.</div>`;
    }

    // أحدث الإصدارات
    const latest = [...filtered].sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt)).slice(0, 12);
    const lGrid = $("explore-latest-grid");
    if (lGrid) {
      lGrid.innerHTML = latest.length
        ? latest.map((b, i) => renderBookCardHtml(b, i)).join("")
        : `<div class="empty-state">لا توجد إصدارات حديثة حالياً.</div>`;
    }
  }

  function renderLibrary() {
    $$("#library-subtabs [data-lsub]").forEach((b) => b.classList.toggle("active", b.dataset.lsub === state.librarySub));
    const isQuotes = state.librarySub === "quotes";
    $("library-books-pane")?.classList.toggle("active", !isQuotes);
    $("library-quotes-pane")?.classList.toggle("active", isQuotes);

    if (isQuotes) {
      renderQuotesWall();
      return;
    }

    const grid = $("library-books-grid");
    if (!grid) return;

    const allCloud = getVisibleBooks();
    const readingIds = new Set(Object.keys(state.readingProgress || {}));
    let list = [];

    if (state.librarySub === "local") {
      list = [...state.localBooks];
    } else if (state.librarySub === "offline") {
      list = allCloud.filter((b) => state.offlineBookIds.has(b.id));
    } else if (state.librarySub === "reading") {
      list = [...allCloud, ...state.localBooks].filter((b) => readingIds.has(b.id));
    } else {
      const accessible = allCloud.filter((b) => readingIds.has(b.id) || state.offlineBookIds.has(b.id) || hasBookAccess(b));
      list = [...state.localBooks, ...accessible];
    }

    grid.innerHTML = list.length
      ? list.map((b, i) => renderBookCardHtml(b, i)).join("")
      : `<div class="empty-state">مكتبتك فارغة في هذا القسم. يمكنك فتح ملف PDF أو EPUB من جهازك أو حفظ كتبك المفضلة هنا.</div>`;
  }

  function renderQuotesWall() {
    const listEl = $("library-quotes-list");
    if (!listEl) return;

    if (!state.highlights.length) {
      listEl.innerHTML = `<div class="empty-state">لم تحفظ أي اقتباسات أو تظليلات بعد. ظلل أي عبارة أثناء القراءة أو احفظها من تغريدات الكتّاب لتظهر هنا.</div>`;
      return;
    }

    const canPost = state.isAdmin || Boolean(state.userDoc?.canPost);
    listEl.innerHTML = [...state.highlights]
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
      .map((h) => `
        <article class="tweet-card glass-panel">
          <div class="inline-actions" style="justify-content:space-between;">
            <span class="pill-tag pill-accent">${escapeHtml(h.bookTitle || h.sourceTitle || "اقتباس محفوظ")}</span>
            <span class="field-hint">${h.page ? `صفحة ${h.page}` : formatRelativeTime(h.createdAt)}</span>
          </div>
          <blockquote style="margin:4px 0;padding:10px 14px;border-right:3px solid var(--accent);background:var(--accent-soft);border-radius:10px;font-family:var(--font-reading);font-size:1.05rem;line-height:1.8;">
            ${escapeHtml(h.text)}
          </blockquote>
          <div class="inline-actions" style="justify-content:flex-end;">
            <button type="button" class="btn btn-ghost btn-xs" data-copy-quote="${escapeHtml(h.text)}">
              <span class="ms-icon">content_copy</span><span>نسخ</span>
            </button>
            ${canPost ? `
              <button type="button" class="btn btn-soft btn-xs" data-tweet-quote="${escapeHtml(h.id)}">
                <span class="ms-icon">campaign</span><span>نشر في التغريدات</span>
              </button>` : ""}
            <button type="button" class="btn btn-danger btn-xs" data-del-quote="${escapeHtml(h.id)}">حذف</button>
          </div>
        </article>`).join("");
  }

  /* ==========================================================================
     4. صفحة تفاصيل الكتاب (حجب القراءة على الويب للجميع عدا الإدارة + التقييم والتعليقات)
     ========================================================================== */

  async function openBookDetail(bookId, isLocal = false) {
    const book = isLocal
      ? state.localBooks.find((b) => b.id === bookId)
      : state.books.find((b) => b.id === bookId);
    if (!book) return showToast("لم يُعثر على الكتاب", "", "warning");

    activeBookDetailId = book.id;
    const partner = getPartnerById(book.partnerId);
    const authorDoc = getAuthorByName(book.authorName);
    const canReadHere = book.isLocal ? true : canReadCloudBooksHere();
    const hasAccess = hasBookAccess(book);
    const isOffline = state.offlineBookIds.has(book.id);
    const dlStatus = SaadDownloader.getStatus(`book_${book.id}`);
    const installUrl = state.appSettings?.appDownloadUrl || state.appSettings?.apkUrl || getPublicDomain();

    // أزرار الإجراء الأساسية حسب البيئة (ويب ضد تطبيق أندرويد)
    let actionButtonsHtml = "";
    if (book.isLocal) {
      actionButtonsHtml = `
        <button type="button" class="btn btn-primary" data-read-now="${escapeHtml(book.id)}" data-read-local="1">
          <span class="ms-icon">menu_book</span><span>قراءة الملف</span>
        </button>
        <button type="button" class="btn btn-danger btn-sm" data-del-local-book="${escapeHtml(book.id)}">
          <span class="ms-icon">delete</span><span>إزالة من الجهاز</span>
        </button>`;
    } else if (!canReadHere) {
      // في الموقع العام لجميع الزوار والمستخدمين العاديين: إخفاء زر القراءة تماماً وتوجيه للتطبيق
      actionButtonsHtml = `
        <a href="${escapeHtml(installUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
          <span class="ms-icon">download</span><span>ثبّت تطبيق ص لقراءة هذا الكتاب</span>
        </a>`;
    } else if (hasAccess) {
      const dlLabel = isOffline
        ? "محفوظ أوفلاين (حذف)"
        : (dlStatus?.status === "downloading" ? `جاري التحميل ${dlStatus.percent}%` : (dlStatus?.status === "paused" ? `استئناف التحميل ${dlStatus.percent}%` : "تحميل أوفلاين"));
      actionButtonsHtml = `
        <button type="button" class="btn btn-primary" data-read-now="${escapeHtml(book.id)}" data-read-preview="0">
          <span class="ms-icon">menu_book</span><span>${state.isAdmin && !state.isNative ? "قراءة (وضع الإدارة)" : "قراءة الآن"}</span>
        </button>
        <button type="button" id="btn-book-download" class="btn ${isOffline ? "btn-ghost" : "btn-soft"}" data-download-book="${escapeHtml(book.id)}">
          <span class="ms-icon">${isOffline ? "offline_pin" : "download"}</span>
          <span>${dlLabel}</span>
        </button>`;
    } else {
      const prevEnabled = book.previewEnabled !== false;
      actionButtonsHtml = `
        ${prevEnabled ? `
          <button type="button" class="btn btn-soft" data-read-now="${escapeHtml(book.id)}" data-read-preview="1">
            <span class="ms-icon">visibility</span><span>معاينة مجانية</span>
          </button>` : ""}
        <button type="button" class="btn btn-primary" data-subscribe-partner="${escapeHtml(book.partnerId || "")}" data-single-buy="${book.singleBuyEnabled ? escapeHtml(book.playProductId || book.id) : ""}">
          <span class="ms-icon">workspace_premium</span><span>${book.singleBuyEnabled ? "شراء أو اشتراك للقراءة" : "اشترك لفتح الكتاب"}</span>
        </button>`;
    }

    const html = `
      <div class="detail-card glass-panel">
        <div class="book-hero">
          <div class="book-hero-cover">
            ${book.coverUrl ? `<img src="${escapeHtml(book.coverUrl)}" alt="${escapeHtml(book.title)}">` : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#fff;font-family:var(--font-brand-mark);font-size:3rem;">${escapeHtml((book.title || "ص").slice(0, 1))}</div>`}
          </div>
          <div class="book-hero-info">
            <div class="inline-actions" style="gap:6px;">
              ${book.category ? `<span class="pill-tag pill-info">${escapeHtml(book.category)}</span>` : ""}
              <span class="pill-tag pill-neutral">${escapeHtml(String(book.format || "PDF").toUpperCase())}</span>
              ${book.avgRating ? `<span class="pill-tag pill-accent">★ ${Number(book.avgRating).toFixed(1)} (${book.ratingCount || 0})</span>` : ""}
            </div>
            <h1 class="safe-text">${escapeHtml(book.title)}</h1>
            ${book.authorName ? `
              <div class="inline-actions" style="gap:6px;">
                <button type="button" class="text-link" style="padding:0;font-size:0.90rem;" data-open-author="${escapeHtml(book.authorName)}">${escapeHtml(book.authorName)}</button>
                ${authorDoc?.verified ? renderSealHtml(authorDoc.badgeType || "blue") : ""}
              </div>` : ""}
            ${partner ? `
              <div class="inline-actions" style="gap:6px;">
                <span class="field-hint">الناشر:</span>
                <button type="button" class="text-link" style="padding:0;" data-open-partner="${escapeHtml(partner.id)}">${escapeHtml(partner.name)}</button>
                ${renderSealHtml(partner.badgeType || (partner.type === "library" ? "emerald" : "gold"))}
              </div>` : ""}
            <div class="inline-actions" style="margin-top:6px;">
              ${actionButtonsHtml}
              ${book.paperbackUrl ? `
                <a href="${escapeHtml(book.paperbackUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">
                  <span class="ms-icon">shopping_bag</span><span>اطلب النسخة الورقية</span>
                </a>` : ""}
            </div>
          </div>
        </div>

        ${book.audioSampleUrl ? `
          <div class="glass-inset" style="padding:11px 14px;margin-top:14px;">
            <strong style="display:block;font-size:0.82rem;margin-bottom:6px;">عينة صوتية تعريفية بالكتاب</strong>
            <audio controls preload="none" src="${escapeHtml(book.audioSampleUrl)}" style="width:100%;height:36px;"></audio>
          </div>` : ""}

        ${book.summary ? `<p style="margin:14px 0 0;line-height:1.8;font-size:0.90rem;color:var(--ink-secondary);white-space:pre-wrap;">${escapeHtml(book.summary)}</p>` : ""}
      </div>

      ${!book.isLocal ? `
        <div class="detail-card glass-panel">
          <div class="section-head"><h3>تقييمك للكتاب</h3><span class="field-hint">تقييم واحد لكل حساب (قابل للتعديل)</span></div>
          <div id="book-rating-stars" class="inline-actions" style="gap:6px;">
            ${[1, 2, 3, 4, 5].map((n) => `
              <button type="button" class="icon-btn" data-rate-book="${escapeHtml(book.id)}" data-stars="${n}" aria-label="${n} نجوم">
                <span class="ms-icon" style="color:var(--accent);">star</span>
              </button>`).join("")}
          </div>
        </div>

        <div class="detail-card glass-panel">
          <div class="section-head"><h3>آراء وتعليقات القراء</h3></div>
          <form id="form-book-comment" class="form-stack" data-book-id="${escapeHtml(book.id)}" style="margin-bottom:14px;">
            <textarea id="input-book-comment" class="input textarea" rows="2" placeholder="شارك قراءك انطباعك حول هذا العمل..." required></textarea>
            <div class="inline-actions" style="justify-content:flex-end;">
              <button type="submit" id="btn-submit-book-comment" class="btn btn-primary btn-sm">إرسال التعليق</button>
            </div>
          </form>
          <div id="book-comments-list" class="stack-list"><p class="field-hint">جاري تحميل التعليقات...</p></div>
        </div>` : ""}
    `;

    const shareAction = !book.isLocal
      ? `<button type="button" class="icon-btn icon-btn-sm" data-share-link="${escapeHtml(`${getPublicDomain()}/?openType=book&openId=${encodeURIComponent(book.id)}`)}" title="مشاركة الرابط"><span class="ms-icon">share</span></button>`
      : "";

    openDetailView({ title: book.title, actionsHtml: shareAction, bodyHtml: html, meta: { type: "book", id: book.id } });

    if (!book.isLocal) {
      loadBookComments(book);
      bindBookCommentForm(book);
    }
  }

  async function loadBookComments(book) {
    const listEl = $("book-comments-list");
    if (!listEl) return;
    try {
      const snap = await getDocs(query(collection(db, "books", book.id, "comments"), orderBy("createdAt", "desc"), limit(40)));
      const comments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!comments.length) {
        listEl.innerHTML = `<div class="empty-state">لا توجد تعليقات بعد. كن أول من يشارك رأيه في هذا الكتاب.</div>`;
        return;
      }

      const canRepostComment = state.isAdmin || Boolean(state.userDoc?.canPost && state.isPro);
      listEl.innerHTML = comments.map((c) => `
        <article class="glass-inset" style="padding:12px 14px;">
          <div class="inline-actions" style="justify-content:space-between;margin-bottom:5px;">
            <div class="inline-actions" style="gap:5px;">
              <strong style="font-size:0.86rem;">${escapeHtml(c.userName || "قارئ")}</strong>
              ${c.badgeType ? renderSealHtml(c.badgeType) : ""}
              ${c.isAuthor ? `<span class="pill-tag pill-info">مؤلف</span>` : ""}
              ${c.eduTag ? `<span class="pill-tag pill-neutral">${escapeHtml(c.eduTag)}</span>` : ""}
            </div>
            <span class="field-hint">${formatRelativeTime(c.createdAt)}</span>
          </div>
          <p style="margin:0 0 8px;font-size:0.88rem;line-height:1.65;white-space:pre-wrap;">${escapeHtml(c.text)}</p>
          <div class="inline-actions" style="justify-content:flex-end;gap:6px;">
            ${canRepostComment ? `
              <button type="button" class="btn btn-ghost btn-xs" data-repost-comment-text="${escapeHtml(c.text)}" data-repost-comment-author="${escapeHtml(c.userName || "قارئ")}" data-repost-book-id="${escapeHtml(book.id)}">
                <span class="ms-icon">repeat</span><span>إعادة نشر كتغريدة</span>
              </button>` : ""}
            <button type="button" class="btn btn-ghost btn-xs" data-report-target="comment" data-report-id="${escapeHtml(c.id)}" data-report-uid="${escapeHtml(c.uid || "")}" data-report-author="${escapeHtml(c.userName || "")}" data-report-excerpt="${escapeHtml(String(c.text || "").slice(0, 120))}">
              <span class="ms-icon">flag</span>
            </button>
          </div>
        </article>`).join("");
    } catch {
      listEl.innerHTML = `<p class="field-hint">تعذّر تحميل التعليقات حالياً.</p>`;
    }
  }

  function bindBookCommentForm(book) {
    const form = $("form-book-comment");
    if (!form) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireAuth("سجّل دخولك لمشاركة تعليقك مع القراء.")) return;
      if (toMs(state.userDoc?.restrictedUntil) > Date.now()) {
        return showToast("التعليق مقيّد مؤقتاً على حسابك", "", "warning");
      }
      const btn = $("btn-submit-book-comment");
      const input = $("input-book-comment");
      const text = input.value.trim();
      if (!text) return;

      await withLock(`comment_${book.id}`, btn, async () => {
        input.value = "";
        const prof = getActiveProfile();
        const edu = state.userDoc?.eduCard;
        const eduTag = (book.isCurriculum && edu?.schoolName) ? `${edu.schoolName} · ${edu.city || ""}` : "";
        await addDoc(collection(db, "books", book.id, "comments"), {
          uid: state.user.uid,
          userName: prof.name || state.user.displayName || "قارئ",
          badgeType: state.userDoc?.verified ? (state.userDoc.badgeType || "") : "",
          isAuthor: Boolean(state.userDoc?.linkedAuthorId),
          eduTag,
          text,
          likesCount: 0,
          createdAt: serverTimestamp()
        });
        await updateDoc(doc(db, "books", book.id), { reviewsCount: increment(1) }).catch(() => {});
        showToast("تم نشر تعليقك", "", "success", 2000);
        await loadBookComments(book);
      });
    });
  }

  async function rateBookSingleFlight(bookId, stars, btnEl) {
    if (!requireAuth("سجّل دخولك لتقييم الكتاب.")) return;
    await withLock(`rate_${bookId}`, btnEl, async () => {
      const reviewRef = doc(db, "books", bookId, "reviews", state.user.uid);
      await setDoc(reviewRef, {
        uid: state.user.uid,
        stars: Number(stars),
        updatedAt: serverTimestamp()
      }, { merge: true });

      // إعادة احتساب المتوسط بدقة لمنع أي تضخيم عند التعديل
      const snap = await getDocs(collection(db, "books", bookId, "reviews"));
      let sum = 0;
      snap.docs.forEach((d) => { sum += Number(d.data().stars) || 0; });
      const count = snap.docs.length;
      const avg = count ? Number((sum / count).toFixed(2)) : 0;

      await updateDoc(doc(db, "books", bookId), { avgRating: avg, ratingCount: count }).catch(() => {});
      const local = state.books.find((b) => b.id === bookId);
      if (local) { local.avgRating = avg; local.ratingCount = count; }
      showToast(`تم حفظ تقييمك (${stars} من 5)`, "يمكنك تعديل تقييمك في أي وقت دون تكرار.", "success", 2400);
    });
  }

  /* ==========================================================================
     5. صفحة دار النشر / المكتبة، صفحة المؤلف، وصفحة المطورين المفهرسة
     ========================================================================== */

  function openPartnerDetail(partnerId) {
    const p = getPartnerById(partnerId);
    if (!p) return;

    const books = getVisibleBooks().filter((b) => b.partnerId === p.id);
    const isFollowing = state.followingPartners.has(p.id);
    const isHosted = p.hostingMode === "managed_hosted";
    const tweetsHtml = renderPartnerTweetsHtml ? renderPartnerTweetsHtml(p.id) : "";

    const html = `
      <div class="detail-card glass-panel" style="text-align:center;">
        <div class="partner-pill-logo" style="width:76px;height:76px;margin:0 auto 10px;font-size:2rem;">
          ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
        </div>
        <div class="inline-actions" style="justify-content:center;gap:6px;margin-bottom:6px;">
          <h2 style="margin:0;font-size:1.25rem;">${escapeHtml(p.name)}</h2>
          ${renderSealHtml(p.badgeType || (p.type === "library" ? "emerald" : "gold"))}
        </div>
        ${p.bio ? `<p class="field-hint" style="max-width:520px;margin:0 auto 12px;">${escapeHtml(p.bio)}</p>` : ""}
        ${p.status === "disconnecting" ? `<div class="notice-banner" style="width:100%;margin-bottom:12px;">${escapeHtml(p.statusMessage || "هذه الجهة في فترة فك ارتباط تدريجي عادل — تبقى الكتب متاحة للمشتركين الحاليين حتى نهاية اشتراكهم.")}</div>` : ""}

        <div class="inline-actions" style="justify-content:center;">
          <button type="button" class="btn ${isFollowing ? "btn-ghost" : "btn-primary"} btn-sm" data-toggle-follow-partner="${escapeHtml(p.id)}">
            <span class="ms-icon">${isFollowing ? "check" : "add"}</span>
            <span>${isFollowing ? "متابَع" : "متابعة"} (${Number(p.followersCount) || 0})</span>
          </button>
          ${isHosted && p.status !== "disconnecting" ? `
            <button type="button" class="btn btn-soft btn-sm" data-subscribe-partner="${escapeHtml(p.id)}">
              <span class="ms-icon">workspace_premium</span>
              <span>اشترك في إصدارات الدار (${Number(p.subPrice || 0).toFixed(2)} $)</span>
            </button>` : ""}
          ${p.websiteUrl ? `
            <a href="${escapeHtml(p.websiteUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">
              <span class="ms-icon">language</span><span>الصفحة الرسمية</span>
            </a>` : ""}
        </div>
      </div>

      ${tweetsHtml ? `
        <div class="section-block">
          <div class="section-head"><h3>تغريدات ${escapeHtml(p.name)}</h3></div>
          <div class="tweets-stack">${tweetsHtml}</div>
        </div>` : ""}

      <div class="section-block">
        <div class="section-head"><h3>الإصدارات (${books.length})</h3></div>
        <div class="books-grid">
          ${books.length ? books.map((b, i) => renderBookCardHtml(b, i)).join("") : `<div class="empty-state">لا توجد إصدارات منشورة بعد.</div>`}
        </div>
      </div>
    `;

    openDetailView({
      title: p.name,
      actionsHtml: `<button type="button" class="icon-btn icon-btn-sm" data-share-link="${escapeHtml(`${getPublicDomain()}/?openType=partner&openId=${encodeURIComponent(p.id)}`)}"><span class="ms-icon">share</span></button>`,
      bodyHtml: html,
      meta: { type: "partner", id: p.id }
    });
  }

  function openAuthorDetail(authorName) {
    const clean = String(authorName || "").trim();
    if (!clean) return;
    const key = normalizeNameKey(clean);
    const authorDoc = getAuthorByName(clean);
    const books = getVisibleBooks().filter((b) => normalizeNameKey(b.authorName) === key);
    const isFollowing = state.followingAuthors.has(key);
    const tweetsHtml = renderAuthorTweetsHtml ? renderAuthorTweetsHtml(clean, authorDoc?.id) : "";

    const html = `
      <div class="detail-card glass-panel" style="text-align:center;">
        <div class="partner-pill-logo" style="width:78px;height:78px;margin:0 auto 10px;">
          ${authorDoc?.photoUrl ? `<img src="${escapeHtml(authorDoc.photoUrl)}" alt="${escapeHtml(clean)}">` : `<span class="ms-icon" style="font-size:34px;">history_edu</span>`}
        </div>
        <div class="inline-actions" style="justify-content:center;gap:6px;margin-bottom:6px;">
          <h2 style="margin:0;font-size:1.25rem;">${escapeHtml(authorDoc?.name || clean)}</h2>
          ${authorDoc?.verified ? renderSealHtml(authorDoc.badgeType || "blue") : ""}
        </div>
        <p class="field-hint" style="max-width:520px;margin:0 auto 12px;">${escapeHtml(authorDoc?.bio || "كاتب ومؤلف في منصة ص.")}</p>
        <div class="inline-actions" style="justify-content:center;">
          <button type="button" class="btn ${isFollowing ? "btn-ghost" : "btn-primary"} btn-sm" data-toggle-follow-author="${escapeHtml(clean)}">
            <span class="ms-icon">${isFollowing ? "check" : "person_add"}</span>
            <span>${isFollowing ? "متابَع" : "متابعة المؤلف"}</span>
          </button>
          ${authorDoc?.socialUrl ? `<a href="${escapeHtml(authorDoc.socialUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm"><span class="ms-icon">open_in_new</span><span>الحساب الرسمي</span></a>` : ""}
        </div>
      </div>

      ${tweetsHtml ? `
        <div class="section-block">
          <div class="section-head"><h3>تغريدات وتصريحات المؤلف</h3></div>
          <div class="tweets-stack">${tweetsHtml}</div>
        </div>` : ""}

      <div class="section-block">
        <div class="section-head"><h3>مؤلفاته في منصة ص (${books.length})</h3></div>
        <div class="books-grid">
          ${books.length ? books.map((b, i) => renderBookCardHtml(b, i)).join("") : `<div class="empty-state">لا توجد أعمال مرتبطة حالياً.</div>`}
        </div>
      </div>
    `;

    openDetailView({
      title: authorDoc?.name || clean,
      actionsHtml: `<button type="button" class="icon-btn icon-btn-sm" data-share-link="${escapeHtml(`${getPublicDomain()}/?openType=author&openId=${encodeURIComponent(clean)}`)}"><span class="ms-icon">share</span></button>`,
      bodyHtml: html,
      meta: { type: "author", id: clean }
    });
  }

  function openAllPartnersPage() {
    const list = state.partners.filter((p) => p.type !== "curriculum" && p.status !== "suspended");
    const html = `
      <div class="podcasts-grid">
        ${list.map((p) => `
          <button type="button" class="pod-card glass-panel" style="align-items:center;text-align:center;" data-open-partner="${escapeHtml(p.id)}">
            <div class="partner-pill-logo" style="width:66px;height:66px;">
              ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
            </div>
            <strong class="safe-text">${escapeHtml(p.name)}</strong>
            ${renderSealHtml(p.badgeType || (p.type === "library" ? "emerald" : "gold"))}
          </button>`).join("")}
      </div>`;
    openDetailView({ title: "دور النشر والمكتبات", bodyHtml: html, meta: { type: "partners_all" } });
  }

  function openDevelopersPage() {
    const codeSnippet = `// Saad Platform Partner Push API (Firestore REST Commit)
const SAAD_PROJECT = "${FIREBASE_CONFIG.projectId}";
const SAAD_API_KEY = "${FIREBASE_CONFIG.apiKey}";
const PARTNER_ID   = "OBTAIN_FROM_SAAD_ADMIN";
const PARTNER_KEY  = "OBTAIN_FROM_SAAD_ADMIN";

// Endpoint:
// POST https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents:commit?key=${FIREBASE_CONFIG.apiKey}
// Send partnerAuth/{PARTNER_ID} + books/{PARTNER_ID}_{bookId} in a single atomic commit.`;

    const html = `
      <div class="detail-card glass-panel">
        <h2 style="margin-top:0;">دليل الربط البرمجي والشراكة — منصة ص (Developers & AI Guide)</h2>
        <p class="field-hint" style="font-size:0.88rem;line-height:1.8;">
          توفر منصة «ص» مسارين رسميين لانضمام دور النشر والمكتبات الرقمية:
        </p>
        <ul style="line-height:1.9;font-size:0.88rem;color:var(--ink-secondary);padding-right:18px;">
          <li><strong>1. الربط الآلي عبر API (للدور التي تملك مواقع ومطورين):</strong> تنشر الدار كتبها من لوحتها فتظهر تلقائياً في «ص»، وتحتفظ بملكيتها الكاملة لملفاتها واشتراكاتها وقواعد بياناتها.</li>
          <li><strong>2. الاستضافة المُدارة على سحابة ص (للدور الصغيرة بدون مطورين):</strong> تُرفع كتب الدار على سحابة ص المحمية وتظهر بصفحة مستقلة واشتراك رمزي خاص بها مع نظام محاسبة آلي شفاف.</li>
        </ul>
        <h3>حدود الصلاحيات والبيانات (Security & Data Boundaries)</h3>
        <ul style="line-height:1.9;font-size:0.86rem;color:var(--ink-secondary);padding-right:18px;">
          <li>ما تصل إليه «ص»: البيانات الوصفية للكتب (العنوان، المؤلف، الغلاف، النبذة) وحالة صلاحية اشتراك القارئ عند طلب القراءة.</li>
          <li>ما يبقى تحت سيطرة الدار بالكامل: حقوق الملكية الفكرية، الأسعار، ملفات الكتب، وإلغاء الربط في أي وقت وفق سياسة فك الارتباط العادل.</li>
          <li>الحصول على <code>PARTNER_ID</code> و<code>PARTNER_KEY</code> يتم حصراً عبر إدارة منصة ص بعد التحقق الرسمي.</li>
        </ul>
        <pre style="background:#0f172a;color:#e2e8f0;padding:14px;border-radius:12px;overflow-x:auto;font-size:0.78rem;direction:ltr;">${escapeHtml(codeSnippet)}</pre>
        <div class="inline-actions" style="margin-top:12px;">
          <button type="button" class="btn btn-primary btn-sm" data-copy-quote="${escapeHtml(codeSnippet)}">نسخ المواصفات البرمجية</button>
        </div>
      </div>`;
    openDetailView({ title: "بوابة المطورين والربط البرمجي", bodyHtml: html, meta: { type: "developers" } });
  }

  /* ==========================================================================
     6. استيراد ملفات PDF/EPUB المحلية + المتابعة السحابية + الأحداث
     ========================================================================== */

  async function importLocalBookFile(file) {
    if (!requireAuth("سجّل دخولك مجاناً لاستخدام قارئ ملفات جهازك وحفظ تقدمك.")) return;
    const lower = String(file.name || "").toLowerCase();
    const isEpub = lower.endsWith(".epub") || file.type.includes("epub");
    const isPdf = lower.endsWith(".pdf") || file.type.includes("pdf");
    if (!isEpub && !isPdf) return showToast("صيغة غير مدعومة", "اختر ملف PDF أو EPUB.", "warning");

    const id = `local_${Date.now().toString(36)}`;
    const title = file.name.replace(/\.(pdf|epub)$/i, "").replace(/[_-]+/g, " ").trim();
    const record = {
      id,
      title,
      authorName: "ملف محلي",
      format: isEpub ? "epub" : "pdf",
      size: file.size,
      isLocal: true,
      addedAt: Date.now(),
      blob: file
    };

    await SaadDB.put("local_books", record);
    await SaadDownloader.refreshOfflineIndex();
    state.librarySub = "local";
    renderLibrary();
    showToast("تمت إضافة الملف إلى مكتبتك", `«${title}» (${formatBytes(file.size)}) جاهز للقراءة.`, "success");
    openReader?.(record, { isLocal: true, previewPercent: 0 });
  }

  async function toggleFollowPartner(partnerId, btnEl) {
    if (!requireAuth("سجّل دخولك لمتابعة دور النشر وتلقي إشعارات إصداراتها.")) return;
    await withLock(`follow_p_${partnerId}`, btnEl, async () => {
      const has = state.followingPartners.has(partnerId);
      if (has) state.followingPartners.delete(partnerId);
      else state.followingPartners.add(partnerId);

      await setDoc(doc(db, "users", state.user.uid), {
        followingPartners: Array.from(state.followingPartners),
        updatedAt: serverTimestamp()
      }, { merge: true });
      await updateDoc(doc(db, "partners", partnerId), { followersCount: increment(has ? -1 : 1) }).catch(() => {});

      const p = getPartnerById(partnerId);
      if (p) p.followersCount = Math.max(0, (Number(p.followersCount) || 0) + (has ? -1 : 1));
      openPartnerDetail(partnerId);
    });
  }

  async function toggleFollowAuthor(authorName, btnEl) {
    if (!requireAuth("سجّل دخولك لمتابعة المؤلف وتلقي تغريداته وإصداراته.")) return;
    const key = normalizeNameKey(authorName);
    await withLock(`follow_a_${key}`, btnEl, async () => {
      const has = state.followingAuthors.has(key);
      if (has) state.followingAuthors.delete(key);
      else state.followingAuthors.add(key);

      await setDoc(doc(db, "users", state.user.uid), {
        followingAuthors: Array.from(state.followingAuthors),
        updatedAt: serverTimestamp()
      }, { merge: true });
      openAuthorDetail(authorName);
    });
  }

  function bind() {
    $("btn-see-all-partners")?.addEventListener("click", openAllPartnersPage);
    $("explore-categories-bar")?.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-cat]");
      if (!chip) return;
      state.selectedCategory = chip.dataset.cat;
      renderExplore();
    });

    $$("#library-subtabs [data-lsub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.librarySub = btn.dataset.lsub;
        renderLibrary();
      });
    });

    $("btn-import-local-book")?.addEventListener("click", () => {
      if (!requireAuth("سجّل دخولك مجاناً لفتح ملفات PDF و EPUB من جهازك.")) return;
      $("input-local-book")?.click();
    });
    $("input-local-book")?.addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (f) await importLocalBookFile(f);
      e.target.value = "";
    });

    // تحديث زر التحميل لحظياً داخل صفحة الكتاب أثناء التنزيل
    window.addEventListener("saad-download-progress", (e) => {
      const d = e.detail;
      if (!d || !activeBookDetailId || d.jobId !== `book_${activeBookDetailId}`) return;
      const btn = $("btn-book-download");
      if (!btn) return;
      const span = btn.querySelector("span:last-child");
      if (!span) return;
      if (d.status === "downloading") span.textContent = `جاري التحميل ${d.percent}%`;
      else if (d.status === "paused") span.textContent = `استئناف التحميل ${d.percent}%`;
      else if (d.status === "done") span.textContent = "محفوظ أوفلاين (حذف)";
      else span.textContent = "تحميل أوفلاين";
    });
  }

  async function handleDelegatedClick(el) {
    if (el.dataset.openBook) {
      await openBookDetail(el.dataset.openBook, el.dataset.isLocal === "1");
      return true;
    }
    if (el.dataset.openPartner) {
      openPartnerDetail(el.dataset.openPartner);
      return true;
    }
    if (el.dataset.openAuthor) {
      openAuthorDetail(el.dataset.openAuthor);
      return true;
    }
    if (el.dataset.openDevelopers !== undefined) {
      openDevelopersPage();
      return true;
    }
    if (el.dataset.resumeJourneyEp) {
      const ep = state.podcastProgress?.[el.dataset.resumeJourneyEp];
      if (ep) openPodcastEpisode?.({ id: el.dataset.resumeJourneyEp, ...ep });
      return true;
    }
    if (el.dataset.readNow) {
      const isLocal = el.dataset.readLocal === "1";
      const isPreview = el.dataset.readPreview === "1";
      const book = isLocal
        ? state.localBooks.find((b) => b.id === el.dataset.readNow)
        : state.books.find((b) => b.id === el.dataset.readNow);
      if (!book) return true;
      if (!isLocal && !canReadCloudBooksHere()) {
        showToast("القراءة متاحة داخل تطبيق ص الرسمي فقط", "", "info");
        return true;
      }
      const prevPct = isPreview
        ? (Number(book.previewPercent) || Number(state.appSettings?.defaultPreviewPercent ?? 10))
        : 0;
      openReader?.(book, { isLocal, previewPercent: prevPct });
      return true;
    }
    if (el.dataset.downloadBook) {
      const bookId = el.dataset.downloadBook;
      const book = state.books.find((b) => b.id === bookId);
      if (!book) return true;
      if (state.offlineBookIds.has(bookId)) {
        await SaadDownloader.removeOfflineBook(bookId);
        showToast("أُزيلت النسخة الأوفلاين من الجهاز", "", "info");
        openBookDetail(bookId);
        return true;
      }
      const cur = SaadDownloader.getStatus(`book_${bookId}`);
      if (cur?.status === "downloading") {
        SaadDownloader.pause(`book_${bookId}`);
      } else {
        SaadDownloader.downloadBook(book);
      }
      return true;
    }
    if (el.dataset.delLocalBook) {
      await SaadDB.del("local_books", el.dataset.delLocalBook);
      await SaadDownloader.refreshOfflineIndex();
      showToast("تم حذف الملف المحلي", "", "info");
      $("btn-detail-back")?.click();
      renderLibrary();
      return true;
    }
    if (el.dataset.rateBook) {
      await rateBookSingleFlight(el.dataset.rateBook, el.dataset.stars, el);
      return true;
    }
    if (el.dataset.toggleFollowPartner) {
      await toggleFollowPartner(el.dataset.toggleFollowPartner, el);
      return true;
    }
    if (el.dataset.toggleFollowAuthor) {
      await toggleFollowAuthor(el.dataset.toggleFollowAuthor, el);
      return true;
    }
    if (el.dataset.subscribePartner !== undefined) {
      if (!requireAuth("سجّل دخولك أولاً لتفعيل اشتراكك عبر كود أو Google Play.")) return true;
      openModal("modal-redeem-coupon");
      showToast("لتفعيل اشتراك هذه الجهة", "أدخل كود التفعيل أو استخدم اشتراك Google Play داخل تطبيق الأندرويد.", "info", 3800);
      return true;
    }
    if (el.dataset.copyQuote) {
      copyText(el.dataset.copyQuote, "تم نسخ النص");
      return true;
    }
    if (el.dataset.tweetQuote) {
      const h = state.highlights.find((x) => x.id === el.dataset.tweetQuote);
      if (h) {
        openTweetComposer?.({
          quoteType: "highlight",
          quoteId: h.id,
          quoteText: h.text,
          quoteAuthor: h.bookTitle || "اقتباس",
          bookId: h.bookId || ""
        });
      }
      return true;
    }
    if (el.dataset.delQuote && state.user) {
      await deleteDoc(doc(db, "users", state.user.uid, "highlights", el.dataset.delQuote)).catch(() => {});
      state.highlights = state.highlights.filter((h) => h.id !== el.dataset.delQuote);
      renderQuotesWall();
      showToast("تم حذف الاقتباس", "", "info", 1800);
      return true;
    }
    if (el.dataset.repostCommentText) {
      openTweetComposer?.({
        quoteType: "comment",
        quoteText: el.dataset.repostCommentText,
        quoteAuthor: el.dataset.repostCommentAuthor || "قارئ",
        bookId: el.dataset.repostBookId || ""
      });
      return true;
    }
    if (el.dataset.reportTarget) {
      openReportModal?.({
        type: el.dataset.reportTarget,
        id: el.dataset.reportId,
        uid: el.dataset.reportUid,
        author: el.dataset.reportAuthor,
        excerpt: el.dataset.reportExcerpt
      });
      return true;
    }
    return false;
  }

  return {
    bind,
    renderExplore,
    renderLibrary,
    renderContinueJourney,
    openBookDetail,
    openPartnerDetail,
    openAuthorDetail,
    openAllPartnersPage,
    openDevelopersPage,
    handleDelegatedClick
  };
}
