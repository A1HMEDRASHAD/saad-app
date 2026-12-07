/**
 * منصة «ص» الجامعة — وحدة الاستكشاف، الرفوف، المكتبة، وصفحات الكتب والشركاء والمؤلفين (js/explore-books.js) v5.1
 * - نظام الرفوف الزجاجية (Bookshelf View) + الشبكة + القائمة التفصيلية
 * - بطاقات دور النشر والمكتبات بختم التوثيق الدائري السليم (بلا تمدد أو تداخل أزرار)
 * - بطاقتان تفاعليتان واضحتان للمؤلف والناشر داخل صفحة الكتاب + قسم «كتب مشابهة» + تغريدات الكتاب
 * - تصفية تلقائية لوضع الأطفال (Kids Mode) + البحث الذكي الموحد في مكتبتي والاقتباسات
 * - بطاقة «أكمل رحلتك» الموحّدة (الكتب + آخر حلقات البودكاست) مع شريط التقدم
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
  FIREBASE_CONFIG,
  state,
  $,
  $$,
  escapeHtml,
  normalizeNameKey,
  smartFilterAndSort,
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
  openQuoteCardModal,
  saveLocalPrefs,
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
  renderAuthorTweetsHtml,
  renderBookTweetsHtml
}) {
  let activeBookDetailId = null;
  let librarySearchQuery = "";
  const countedReadSessionIds = new Set();

  /* ==========================================================================
     1. الخوارزمية العميقة وتصفية وضع الأطفال وأوضاع العرض
     ========================================================================== */

  function getVisibleBooks() {
    const isKids = Boolean(getActiveProfile()?.isKids);
    return state.books.filter((b) => {
      if (b.trashed === true || b.published === false) return false;
      const p = getPartnerById(b.partnerId);
      if (p?.type === "curriculum" || b.isCurriculum) return false;
      if (p?.status === "suspended") return false;
      if (isKids && b.kidsFriendly !== true) return false;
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

  function applyViewModeClasses() {
    const mode = state.prefs?.viewMode || "shelf";
    const cls = `mode-${mode}`;
    ["explore-trending-grid", "explore-foryou-grid", "explore-latest-grid", "library-books-grid"].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.classList.remove("mode-shelf", "mode-grid", "mode-list");
      el.classList.add(cls);
    });
    $$(".vsw-btn[data-view-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.viewMode === mode);
    });
  }

  /* ==========================================================================
     2. بناء بطاقة الكتاب + شريط التثبيت + بطاقة أكمل رحلتك الموحدة
     ========================================================================== */

  function renderBookCardHtml(b, idx = 0) {
    const isOffline = state.offlineBookIds.has(b.id);
    const prog = state.readingProgress?.[b.id];
    const pct = prog?.percent ? Math.round(prog.percent) : 0;
    const delay = Math.min(idx * 22, 220);
    const partnerName = b.isLocal ? "ملف على جهازك" : (getPartnerById(b.partnerId)?.name || "");

    return `
      <article class="book-card glass-panel" style="animation-delay:${delay}ms;" data-open-book="${escapeHtml(b.id)}" data-is-local="${b.isLocal ? "1" : "0"}">
        <div class="book-cover-box">
          ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" alt="${escapeHtml(b.title)}" loading="lazy">` : `<span>${escapeHtml((b.title || "ص").slice(0, 1))}</span>`}
          ${b.isLocal
            ? `<span class="book-cover-badge free">${escapeHtml(String(b.format || "PDF").toUpperCase())}</span>`
            : (b.freeRead ? `<span class="book-cover-badge free">مجاني</span>` : `<span class="book-cover-badge pro">Pro</span>`)
          }
          ${pct > 0 ? `<span class="book-pct-badge">${pct}%</span>` : (isOffline ? `<span class="book-pct-badge">أوفلاين</span>` : "")}
        </div>
        <div class="book-card-info">
          <h4 class="book-card-title safe-text">${escapeHtml(b.title)}</h4>
          <span class="book-card-author safe-text">${escapeHtml(b.authorName || partnerName || "مؤلف")}</span>
          ${b.summary ? `<p class="book-card-summary safe-text">${escapeHtml(b.summary)}</p>` : ""}
          <div class="book-card-meta">
            <span>${b.avgRating ? `★ ${Number(b.avgRating).toFixed(1)}` : escapeHtml(String(b.format || "PDF").toUpperCase())}</span>
            <span>${escapeHtml(b.category || partnerName)}</span>
          </div>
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
    const limitCount = Number(state.prefs?.continueLimit) || 5;
    const cards = [];

    // 1) آخر الكتب المقروءة
    const readEntries = Object.entries(state.readingProgress || {})
      .filter(([, v]) => v && v.updatedAt)
      .sort((a, b) => toMs(b[1].updatedAt) - toMs(a[1].updatedAt))
      .slice(0, limitCount);

    readEntries.forEach(([bookId, prog]) => {
      const book = state.books.find((b) => b.id === bookId) || state.localBooks.find((b) => b.id === bookId);
      if (!book) return;
      const pct = Math.min(100, Math.max(0, Math.round(prog.percent || 0)));
      cards.push(`
        <div class="journey-card glass-panel" role="button" tabindex="0" data-open-book="${escapeHtml(book.id)}" data-is-local="${book.isLocal ? "1" : "0"}">
          <div class="journey-thumb">
            ${book.coverUrl ? `<img src="${escapeHtml(book.coverUrl)}" alt="">` : `<span>${escapeHtml((book.title || "ص").slice(0, 1))}</span>`}
          </div>
          <div style="flex:1;min-width:0;">
            <strong class="safe-text" style="display:block;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(book.title)}</strong>
            <span class="field-hint">${book.isLocal ? "ملف من جهازك" : escapeHtml(book.authorName || "")}</span>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${pct}%;"></div></div>
            <span class="field-hint" style="font-size:0.71rem;">${pct}% · صفحة ${prog.page || 1} من ${prog.totalPages || 1}</span>
          </div>
        </div>`);
    });

    // 2) آخر حلقة بودكاست مُستمع إليها
    const podEntries = Object.entries(state.podcastProgress || {})
      .filter(([, v]) => v && v.audioUrl && !v.completed)
      .sort((a, b) => toMs(b[1].updatedAt) - toMs(a[1].updatedAt))
      .slice(0, 2);

    podEntries.forEach(([epId, ep]) => {
      const pct = ep.duration > 0 ? Math.min(100, Math.round(((ep.position || 0) / ep.duration) * 100)) : 12;
      cards.push(`
        <div class="journey-card glass-panel" role="button" tabindex="0" data-resume-journey-ep="${escapeHtml(epId)}">
          <div class="journey-thumb square">
            ${ep.artwork ? `<img src="${escapeHtml(ep.artwork)}" alt="">` : `<span class="ms-icon">podcasts</span>`}
          </div>
          <div style="flex:1;min-width:0;">
            <strong class="safe-text" style="display:block;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ep.title || "حلقة بودكاست")}</strong>
            <span class="field-hint">${escapeHtml(ep.showTitle || "بودكاست")}</span>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${pct}%;"></div></div>
            <span class="field-hint" style="font-size:0.71rem;">متوقف عند ${formatDuration(ep.position || 0)}</span>
          </div>
          <span class="ms-icon" style="color:var(--brand);font-size:28px;">play_circle</span>
        </div>`);
    });

    if (!cards.length) {
      slot.classList.add("hidden");
      slot.innerHTML = "";
      return;
    }

    slot.innerHTML = `
      <div class="section-head"><h3>أكمل رحلتك</h3></div>
      <div class="journey-grid">${cards.join("")}</div>`;
    slot.classList.remove("hidden");
  }

  /* ==========================================================================
     3. عرض صفحة الاستكشاف ومكتبتي والاقتباسات
     ========================================================================== */

  function renderExplore() {
    renderWebInstallBanner();
    renderContinueJourney();
    applyViewModeClasses();

    // شريط دور النشر والمكتبات (دوائر أنيقة مع ختم التوثيق الدائري المتناسق)
    const partnersRail = $("explore-partners-rail");
    if (partnersRail) {
      const list = state.partners.filter((p) => p.type !== "curriculum" && p.status !== "suspended");
      partnersRail.innerHTML = list.length
        ? list.map((p) => `
            <div class="partner-pill-card" role="button" tabindex="0" data-open-partner="${escapeHtml(p.id)}">
              <div class="partner-logo-wrap">
                <div class="partner-pill-logo">
                  ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}" loading="lazy">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
                </div>
                ${renderSealHtml(p.badgeType || (p.type === "library" ? "emerald" : "gold"))}
              </div>
              <span class="partner-pill-name safe-text">${escapeHtml(p.name)}</span>
            </div>`).join("")
        : `<p class="field-hint">لا توجد دور نشر مضافة بعد.</p>`;
    }

    const allBooks = getVisibleBooks();

    const catBar = $("explore-categories-bar");
    if (catBar) {
      const cats = [...new Set(allBooks.map((b) => String(b.category || "").trim()).filter(Boolean))].slice(0, 14);
      catBar.innerHTML = `<button type="button" class="pill-chip ${state.selectedCategory === "all" ? "active" : ""}" data-cat="all">الكل</button>` +
        cats.map((c) => `<button type="button" class="pill-chip ${state.selectedCategory === c ? "active" : ""}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join("");
    }

    const filtered = state.selectedCategory === "all"
      ? allBooks
      : allBooks.filter((b) => String(b.category || "").trim() === state.selectedCategory);

    const trending = [...filtered].sort((a, b) => scoreTrending(b) - scoreTrending(a)).slice(0, 10);
    const tGrid = $("explore-trending-grid");
    if (tGrid) {
      tGrid.innerHTML = trending.length
        ? trending.map((b, i) => renderBookCardHtml(b, i)).join("")
        : `<div class="empty-state">لا توجد كتب منشورة في هذا التصنيف حالياً.</div>`;
    }

    const prof = getActiveProfile();
    if ($("explore-for-you-title")) {
      $("explore-for-you-title").textContent = state.user ? `مختارات لذائقة ${prof.name}` : "مختارات لذائقتك";
    }
    const forYou = [...filtered].sort((a, b) => scoreForActiveProfile(b) - scoreForActiveProfile(a)).slice(0, 10);
    const fGrid = $("explore-foryou-grid");
    if (fGrid) {
      fGrid.innerHTML = forYou.length
        ? forYou.map((b, i) => renderBookCardHtml(b, i)).join("")
        : `<div class="empty-state">ابدأ بتصفح الكتب وتخصيص اهتمامات ملفك لتقترح لك الخوارزمية ما يناسب ذائقتك.</div>`;
    }

    const latest = [...filtered].sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt)).slice(0, 12);
    const lGrid = $("explore-latest-grid");
    if (lGrid) {
      lGrid.innerHTML = latest.length
        ? latest.map((b, i) => renderBookCardHtml(b, i)).join("")
        : `<div class="empty-state">لا توجد إصدارات حديثة حالياً.</div>`;
    }
  }

  function renderLibrary() {
    applyViewModeClasses();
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

    if (librarySearchQuery.trim()) {
      list = smartFilterAndSort(list, librarySearchQuery, (b) => `${b.title} ${b.authorName || ""} ${b.category || ""}`);
    }

    grid.innerHTML = list.length
      ? list.map((b, i) => renderBookCardHtml(b, i)).join("")
      : `<div class="empty-state">لا توجد كتب في هذا القسم. اضغط زر (+) بالأعلى لفتح ملف PDF أو EPUB من جهازك.</div>`;
  }

  function renderQuotesWall() {
    const listEl = $("library-quotes-list");
    if (!listEl) return;

    let list = [...state.highlights].sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
    if (librarySearchQuery.trim()) {
      list = smartFilterAndSort(list, librarySearchQuery, (h) => `${h.text || ""} ${h.bookTitle || ""} ${h.sourceTitle || ""}`);
    }

    if (!list.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <span class="ms-icon" style="font-size:34px;opacity:0.45;margin-bottom:6px;">format_quote</span>
          <strong style="display:block;margin-bottom:4px;">لا توجد تظليلات أو اقتباسات محفوظة بعد</strong>
          <span>حدّد أي سطر أثناء القراءة أو استخدم زر الالتقاط لحفظه هنا وتحويله إلى بطاقة فنية.</span>
        </div>`;
      return;
    }

    const canPost = state.isAdmin || Boolean(state.userDoc?.canPost);
    listEl.innerHTML = list.map((h) => `
      <article class="detail-card glass-panel" style="padding:14px 16px;margin-bottom:0;">
        <div class="inline-actions" style="justify-content:space-between;margin-bottom:8px;">
          <span class="pill-tag pill-accent">${escapeHtml(h.bookTitle || h.sourceTitle || "اقتباس محفوظ")}</span>
          <span class="field-hint">${h.page ? `صفحة ${h.page}` : formatRelativeTime(h.createdAt)}</span>
        </div>
        <blockquote style="margin:0 0 10px;padding:10px 14px;border-right:3px solid var(--accent);background:var(--accent-soft);border-radius:10px;font-family:var(--font-reading);font-size:1.05rem;line-height:1.8;">
          ${escapeHtml(h.text)}
        </blockquote>
        <div class="inline-actions" style="justify-content:flex-end;gap:6px;">
          <button type="button" class="btn btn-soft btn-xs" data-card-quote-id="${escapeHtml(h.id)}">
            <span class="ms-icon">image</span><span>بطاقة فنية</span>
          </button>
          <button type="button" class="btn btn-ghost btn-xs" data-copy-quote="${escapeHtml(h.text)}">
            <span class="ms-icon">content_copy</span><span>نسخ</span>
          </button>
          ${canPost ? `
            <button type="button" class="btn btn-ghost btn-xs" data-tweet-quote="${escapeHtml(h.id)}">
              <span class="ms-icon">campaign</span><span>تغريد</span>
            </button>` : ""}
          <button type="button" class="btn btn-danger btn-xs" data-del-quote="${escapeHtml(h.id)}">حذف</button>
        </div>
      </article>`).join("");
  }

  /* ==========================================================================
     4. صفحة تفاصيل الكتاب (بطاقات تفاعلية واضحة للمؤلف والناشر + كتب مشابهة + تغريدات الكتاب)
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
        <button type="button" class="btn btn-primary" data-subscribe-partner="${escapeHtml(book.partnerId || "")}">
          <span class="ms-icon">workspace_premium</span><span>${book.singleBuyEnabled ? "شراء أو اشتراك للقراءة" : "اشترك لفتح الكتاب"}</span>
        </button>`;
    }

    // كتب مشابهة (نفس المؤلف أو نفس التصنيف)
    const similarBooks = !book.isLocal
      ? getVisibleBooks()
          .filter((x) => x.id !== book.id && (
            (book.category && x.category === book.category) ||
            (book.authorName && normalizeNameKey(x.authorName) === normalizeNameKey(book.authorName))
          ))
          .slice(0, 6)
      : [];

    const relatedTweetsHtml = (!book.isLocal && renderBookTweetsHtml) ? renderBookTweetsHtml(book.id) : "";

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

            <!-- بطاقات تفاعلية واضحة للمؤلف ودار النشر -->
            <div class="inline-actions" style="gap:8px;">
              ${book.authorName && !book.isLocal ? `
                <button type="button" class="entity-link-pill" data-open-author="${escapeHtml(book.authorName)}">
                  <span class="ms-icon">history_edu</span>
                  <span>${escapeHtml(book.authorName)}</span>
                  ${authorDoc?.verified ? renderSealHtml(authorDoc.badgeType || "blue") : ""}
                  <span class="ms-icon entity-arrow">chevron_left</span>
                </button>` : ""}
              ${partner ? `
                <button type="button" class="entity-link-pill" data-open-partner="${escapeHtml(partner.id)}">
                  <span class="ms-icon">storefront</span>
                  <span>${escapeHtml(partner.name)}</span>
                  ${renderSealHtml(partner.badgeType || (partner.type === "library" ? "emerald" : "gold"))}
                  <span class="ms-icon entity-arrow">chevron_left</span>
                </button>` : ""}
            </div>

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

        ${book.summary ? `<p style="margin:14px 0 0;line-height:1.85;font-size:0.90rem;color:var(--ink-secondary);white-space:pre-wrap;">${escapeHtml(book.summary)}</p>` : ""}
      </div>

      ${relatedTweetsHtml ? `
        <div class="section-block">
          <div class="section-head"><h3>تغريدات وتصريحات حول هذا الكتاب</h3></div>
          <div class="tweets-stack">${relatedTweetsHtml}</div>
        </div>` : ""}

      ${!book.isLocal ? `
        <div class="detail-card glass-panel">
          <div class="section-head"><h3>تقييمك للكتاب</h3><span class="field-hint">تقييم واحد قابل للتعديل</span></div>
          <div id="book-rating-stars" class="inline-actions" style="gap:7px;">
            ${[1, 2, 3, 4, 5].map((n) => `
              <button type="button" class="icon-btn glass-orb-btn" data-rate-book="${escapeHtml(book.id)}" data-stars="${n}" aria-label="${n} نجوم">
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

      ${similarBooks.length ? `
        <div class="section-block">
          <div class="section-head"><h3>كتب مشابهة قد تعجبك</h3></div>
          <div class="books-grid mode-${state.prefs?.viewMode || "shelf"}">
            ${similarBooks.map((sb, i) => renderBookCardHtml(sb, i)).join("")}
          </div>
        </div>` : ""}
    `;

    const shareAction = !book.isLocal
      ? `<button type="button" class="icon-btn icon-btn-sm glass-orb-btn" data-share-link="${escapeHtml(`${getPublicDomain()}/?openType=book&openId=${encodeURIComponent(book.id)}`)}" title="مشاركة الرابط"><span class="ms-icon">share</span></button>`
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
          <p style="margin:0 0 8px;font-size:0.88rem;line-height:1.68;white-space:pre-wrap;">${escapeHtml(c.text)}</p>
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
     5. صفحة دار النشر، صفحة المؤلف، كل الشركاء، وصفحة المطورين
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
        <div class="partner-logo-wrap" style="width:78px;height:78px;margin:0 auto 10px;">
          <div class="partner-pill-logo" style="width:78px;height:78px;font-size:2rem;">
            ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
          </div>
          ${renderSealHtml(p.badgeType || (p.type === "library" ? "emerald" : "gold"))}
        </div>
        <h2 style="margin:0 0 6px;font-size:1.25rem;">${escapeHtml(p.name)}</h2>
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
        <div class="books-grid mode-${state.prefs?.viewMode || "shelf"}">
          ${books.length ? books.map((b, i) => renderBookCardHtml(b, i)).join("") : `<div class="empty-state">لا توجد إصدارات منشورة بعد.</div>`}
        </div>
      </div>
    `;

    openDetailView({
      title: p.name,
      actionsHtml: `<button type="button" class="icon-btn icon-btn-sm glass-orb-btn" data-share-link="${escapeHtml(`${getPublicDomain()}/?openType=partner&openId=${encodeURIComponent(p.id)}`)}"><span class="ms-icon">share</span></button>`,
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
        <div class="partner-logo-wrap" style="width:78px;height:78px;margin:0 auto 10px;">
          <div class="partner-pill-logo" style="width:78px;height:78px;">
            ${authorDoc?.photoUrl ? `<img src="${escapeHtml(authorDoc.photoUrl)}" alt="${escapeHtml(clean)}">` : `<span class="ms-icon" style="font-size:34px;">history_edu</span>`}
          </div>
          ${authorDoc?.verified ? renderSealHtml(authorDoc.badgeType || "blue") : ""}
        </div>
        <h2 style="margin:0 0 6px;font-size:1.25rem;">${escapeHtml(authorDoc?.name || clean)}</h2>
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
        <div class="books-grid mode-${state.prefs?.viewMode || "shelf"}">
          ${books.length ? books.map((b, i) => renderBookCardHtml(b, i)).join("") : `<div class="empty-state">لا توجد أعمال مرتبطة حالياً.</div>`}
        </div>
      </div>
    `;

    openDetailView({
      title: authorDoc?.name || clean,
      actionsHtml: `<button type="button" class="icon-btn icon-btn-sm glass-orb-btn" data-share-link="${escapeHtml(`${getPublicDomain()}/?openType=author&openId=${encodeURIComponent(clean)}`)}"><span class="ms-icon">share</span></button>`,
      bodyHtml: html,
      meta: { type: "author", id: clean }
    });
  }

  function openAllPartnersPage() {
    const list = state.partners.filter((p) => p.type !== "curriculum" && p.status !== "suspended");
    const html = `
      <div class="podcasts-grid">
        ${list.map((p) => `
          <div class="pod-card glass-panel" role="button" tabindex="0" style="align-items:center;text-align:center;padding:16px 12px;" data-open-partner="${escapeHtml(p.id)}">
            <div class="partner-logo-wrap" style="width:68px;height:68px;">
              <div class="partner-pill-logo" style="width:68px;height:68px;">
                ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
              </div>
              ${renderSealHtml(p.badgeType || (p.type === "library" ? "emerald" : "gold"))}
            </div>
            <strong class="safe-text" style="margin-top:6px;">${escapeHtml(p.name)}</strong>
            <span class="field-hint">${p.type === "library" ? "مكتبة رقمية" : "دار نشر"}</span>
          </div>`).join("")}
      </div>`;
    openDetailView({ title: "دور النشر والمكتبات", bodyHtml: html, meta: { type: "partners_all" } });
  }

  function openDevelopersPage() {
    const codeSnippet = `// Saad Platform Partner Push API (Firestore REST Commit)
const SAAD_PROJECT = "${FIREBASE_CONFIG.projectId}";
const SAAD_API_KEY = "${FIREBASE_CONFIG.apiKey}";
const PARTNER_ID   = "OBTAIN_FROM_SAAD_ADMIN";
const PARTNER_KEY  = "OBTAIN_FROM_SAAD_ADMIN";

// POST https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents:commit?key=${FIREBASE_CONFIG.apiKey}`;

    const html = `
      <div class="detail-card glass-panel">
        <h2 style="margin-top:0;">دليل الربط البرمجي والشراكة — منصة ص</h2>
        <p class="field-hint" style="font-size:0.88rem;line-height:1.8;">
          توفر منصة «ص» مسارين رسميين لانضمام دور النشر والمكتبات الرقمية:
        </p>
        <ul style="line-height:1.9;font-size:0.88rem;color:var(--ink-secondary);padding-right:18px;">
          <li><strong>1. الربط الآلي عبر API:</strong> تنشر الدار كتبها من لوحتها فتظهر تلقائياً في «ص»، وتحتفظ بملكيتها الكاملة لملفاتها واشتراكاتها وقواعد بياناتها.</li>
          <li><strong>2. الاستضافة المُدارة على سحابة ص:</strong> تُرفع كتب الدار على سحابة ص المحمية وتظهر بصفحة مستقلة واشتراك رمزي خاص بها مع نظام محاسبة آلي شفاف.</li>
        </ul>
        <pre style="background:#0f172a;color:#e2e8f0;padding:14px;border-radius:12px;overflow-x:auto;font-size:0.78rem;direction:ltr;">${escapeHtml(codeSnippet)}</pre>
        <div class="inline-actions" style="margin-top:12px;">
          <button type="button" class="btn btn-primary btn-sm" data-copy-quote="${escapeHtml(codeSnippet)}">نسخ المواصفات البرمجية</button>
        </div>
      </div>`;
    openDetailView({ title: "بوابة المطورين والربط البرمجي", bodyHtml: html, meta: { type: "developers" } });
  }

  /* ==========================================================================
     6. استيراد الملفات المحلية + المتابعة السحابية + الأحداث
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
      authorName: "ملف من جهازك",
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

    $$(".vsw-btn[data-view-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        saveLocalPrefs({ viewMode: btn.dataset.viewMode });
        applyViewModeClasses();
      });
    });

    $$("#library-subtabs [data-lsub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.librarySub = btn.dataset.lsub;
        renderLibrary();
      });
    });

    $("input-library-search")?.addEventListener("input", (e) => {
      librarySearchQuery = e.target.value;
      renderLibrary();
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

    window.addEventListener("saad-download-progress", (e) => {
      const d = e.detail;
      if (!d || !activeBookDetailId || d.jobId !== `book_${activeBookDetailId}`) return;
      const btn = $("btn-book-download");
      const span = btn?.querySelector("span:last-child");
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
      if (!isLocal && !countedReadSessionIds.has(book.id)) {
        countedReadSessionIds.add(book.id);
        updateDoc(doc(db, "books", book.id), { readsCount: increment(1) }).catch(() => {});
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
      if (cur?.status === "downloading") SaadDownloader.pause(`book_${bookId}`);
      else SaadDownloader.downloadBook(book);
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
    if (el.dataset.cardQuoteId) {
      const h = state.highlights.find((x) => x.id === el.dataset.cardQuoteId);
      if (h) openQuoteCardModal({ text: h.text, bookTitle: h.bookTitle || h.sourceTitle || "اقتباس", authorName: "" });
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
