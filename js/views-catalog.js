/**
 * تطبيق «ص» — وحدة الواجهات والكتالوج والبحث الذكي (views-catalog.js)
 * - مكتبتي (الرفوف + الشبكة + الرفوف المخصصة + أكمل رحلتك)
 * - استكشاف (دور النشر، الأكثر رواجاً، مختارات لذائقتك، أحدث الإصدارات)
 * - صفحات دور النشر والمؤلفين والمناهج وأدوات الطالب (المذكرة، البطاقات، الجدول)
 * - صفحة الكتاب المستقلة (مع إخفاء القراءة في الويب واستبدالها بزر التثبيت الرسمي)
 * - البحث الذكي، ذاكرة القراءة (الاقتباسات والإشارات)، وصفحة حسابي
 */

import { getDownloadSourceMeta } from "./v4-modules.js";

const WEEK_DAYS_AR = ["السبت", "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];

export function createCatalogViews({
  state,
  $,
  $$,
  escapeHtml,
  normalizeArabic,
  fuzzyWordScore,
  formatDateAr,
  getPartnerById,
  getGeneralCloudBooks,
  getGeneralProviders,
  getCurriculumPartners,
  findBookById,
  getAuthorRecordByName,
  getEffectivePreviewPercent,
  canReadBook,
  getProMembershipInfo,
  isRunningInNativeApp,
  isEffectiveOffline,
  SaadDownloader,
  V4,
  PodcastCtrl,
  SaadPlayerHub,
  Community,
  Reader,
  navigateToView,
  openModal,
  askAction,
  showToast,
  persistLibraryAndShelves,
  toggleFollowPartner,
  toggleFollowAuthor,
  adoptCurriculum,
  applyOfflineModeUI,
  syncPrefsUI,
  saveRecentSearches
}) {
  /* ==========================================================================
     1. محرك الذائقة والتوصيات والبحث الذكي
     ========================================================================== */
  function computeTasteProfile() {
    const categoryWeights = {};
    const authorWeights = {};
    const partnerWeights = {};

    Object.entries(state.myLibrary || {}).forEach(([bookId, entry]) => {
      const b = findBookById(bookId);
      if (!b || b.isLocal || b.isCurriculum || getPartnerById(b.partnerId)?.type === "curriculum") return;
      const w = entry.status === "finished" ? 5 : entry.status === "reading" ? 4 : 2;
      if (b.category) categoryWeights[b.category] = (categoryWeights[b.category] || 0) + w;
      if (b.authorName) authorWeights[b.authorName] = (authorWeights[b.authorName] || 0) + w;
      if (b.partnerId) partnerWeights[b.partnerId] = (partnerWeights[b.partnerId] || 0) + 2;
    });

    state.highlights.forEach((h) => {
      const b = findBookById(h.bookId);
      if (!b || b.isCurriculum) return;
      if (b.category) categoryWeights[b.category] = (categoryWeights[b.category] || 0) + 2;
      if (b.authorName) authorWeights[b.authorName] = (authorWeights[b.authorName] || 0) + 2;
    });

    state.followedPartners.forEach((pid) => { partnerWeights[pid] = (partnerWeights[pid] || 0) + 4; });
    state.followedAuthors.forEach((an) => { authorWeights[an] = (authorWeights[an] || 0) + 5; });
    return { categoryWeights, authorWeights, partnerWeights };
  }

  function getEngagementScore(book) {
    const avg = Number(book.avgRating) || 0;
    const rCnt = Number(book.ratingCount) || 0;
    const revCnt = Number(book.reviewsCount) || 0;
    const likes = Number(book.likesCount) || 0;
    const reads = Number(book.readsCount) || 0;
    const partnerFollowers = Number(getPartnerById(book.partnerId)?.followersCount) || 0;
    return (avg * Math.log2(rCnt + 2) * 3.4) + (revCnt * 1.8) + (likes * 0.9) + (reads * 0.25) + Math.log2(partnerFollowers + 1);
  }

  function getTrendingBooks(limitCount = 10) {
    return getGeneralCloudBooks()
      .map((b) => ({ book: b, score: getEngagementScore(b) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limitCount)
      .map((x) => x.book);
  }

  function getRecommendedBooks(limitCount = 10) {
    const taste = computeTasteProfile();
    return getGeneralCloudBooks()
      .filter((b) => state.myLibrary[b.id]?.status !== "finished")
      .map((b) => {
        let score = getEngagementScore(b) * 0.45;
        if (b.category && taste.categoryWeights[b.category]) score += taste.categoryWeights[b.category] * 3.2;
        if (b.authorName && taste.authorWeights[b.authorName]) score += taste.authorWeights[b.authorName] * 4.2;
        if (b.partnerId && taste.partnerWeights[b.partnerId]) score += taste.partnerWeights[b.partnerId] * 2.5;
        if (canReadBook(b)) score += 2.5;
        return { book: b, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limitCount)
      .map((x) => x.book);
  }

  function getRisingNewBooks(limitCount = 10) {
    const now = Date.now();
    return getGeneralCloudBooks()
      .map((b) => {
        const ageDays = Math.max(1, (now - (b.createdAtMs || (now - 86400000 * 60))) / 86400000);
        return { book: b, score: Math.max(0, 45 - ageDays) * 0.6 + getEngagementScore(b) / Math.pow(ageDays + 2, 0.35) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limitCount)
      .map((x) => x.book);
  }

  function getAllUniqueAuthors() {
    const map = new Map();
    state.authorsCatalog.forEach((a) => {
      const k = normalizeArabic(a.name);
      if (k) map.set(k, { name: a.name, photoUrl: a.photoUrl || "", bio: a.bio || "", verified: Boolean(a.verified) });
    });
    getGeneralCloudBooks().forEach((b) => {
      const n = String(b.authorName || "").trim();
      const k = normalizeArabic(n);
      if (k && !map.has(k)) map.set(k, { name: n, photoUrl: "", bio: "", verified: false });
    });
    return Array.from(map.values());
  }

  function recordSearchQuery(q) {
    const clean = String(q || "").trim();
    if (clean.length < 2) return;
    state.recentSearches = [clean, ...state.recentSearches.filter((x) => x !== clean)].slice(0, 10);
    saveRecentSearches();
  }

  function openSmartSearchModal() {
    openModal("modal-smart-search");
    const inp = $("smart-search-input");
    if (inp) { inp.value = ""; inp.focus(); }
    $("btn-clear-smart-search")?.classList.add("hidden");
    renderSmartSearchSuggestions();
    $("smart-search-results")?.classList.add("hidden");
    $("smart-search-suggestions")?.classList.remove("hidden");
  }

  function renderSmartSearchSuggestions() {
    const wrap = $("smart-search-suggestions");
    if (!wrap) return;
    const off = isEffectiveOffline();
    let html = "";

    if (state.recentSearches.length) {
      html += `<div class="sug-group"><h4>عمليات بحثك الأخيرة</h4><div class="sug-chips">${state.recentSearches.slice(0, 6).map((q) => `<button type="button" class="pill-chip" data-smart-q="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join("")}</div></div>`;
    }

    const taste = computeTasteProfile();
    const topCats = Object.entries(taste.categoryWeights).sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
    const topAuthors = Object.entries(taste.authorWeights).sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
    const fallbackCats = !topCats.length && !off ? Array.from(new Set(getGeneralCloudBooks().map((b) => b.category).filter(Boolean))).slice(0, 5) : topCats;

    if (fallbackCats.length || topAuthors.length) {
      html += `<div class="sug-group"><h4>مقترحات تفهم ذائقتك</h4><div class="sug-chips">${[...topAuthors, ...fallbackCats].map((term) => `<button type="button" class="pill-chip" data-smart-q="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}</div></div>`;
    }

    const recentOpen = Object.values(state.progressMap || {})
      .filter((p) => !p.isCurriculum && findBookById(p.bookId))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 3);
    if (recentOpen.length) {
      html += `<div class="sug-group"><h4>أكمل من حيث توقفت</h4>${recentOpen.map((p) => {
        const b = findBookById(p.bookId);
        return `<button type="button" class="search-res-item" data-open-book-page="${escapeHtml(b.id)}">${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" class="search-res-thumb" alt="">` : `<div class="search-res-thumb">${escapeHtml((b.title || "ص").slice(0, 1))}</div>`}<div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.85rem;">${escapeHtml(b.title)}</strong><span class="field-hint">${p.percent || 0}% · ${escapeHtml(b.authorName || "")}</span></div></button>`;
      }).join("")}</div>`;
    }

    wrap.innerHTML = html || `<p class="field-hint" style="text-align:center;padding:18px;">ابحث عن كتاب، مؤلف، مكتبة، أو جملة من اقتباساتك.</p>`;
  }

  function runSmartSearch(rawQuery) {
    const qNorm = normalizeArabic(rawQuery);
    const resEl = $("smart-search-results");
    const sugEl = $("smart-search-suggestions");
    $("btn-clear-smart-search")?.classList.toggle("hidden", !rawQuery.trim());

    if (!qNorm) {
      resEl?.classList.add("hidden");
      sugEl?.classList.remove("hidden");
      return;
    }

    sugEl?.classList.add("hidden");
    resEl?.classList.remove("hidden");

    const qWords = qNorm.split(" ").filter(Boolean);
    const taste = computeTasteProfile();
    const off = isEffectiveOffline();
    const pool = off
      ? [...state.localBooks, ...getGeneralCloudBooks().filter((b) => state.offlineIds.has(b.id))]
      : [...state.localBooks, ...getGeneralCloudBooks()];

    const scoredBooks = pool.map((b) => {
      const titleWords = normalizeArabic(b.title).split(" ");
      const authorWords = normalizeArabic(b.authorName).split(" ");
      const catWords = normalizeArabic(b.category).split(" ");
      const sumNorm = normalizeArabic(b.summary);
      let score = 0;
      for (const qw of qWords) {
        let best = 0;
        for (const tw of titleWords) best = Math.max(best, fuzzyWordScore(qw, tw) * 4);
        for (const aw of authorWords) best = Math.max(best, fuzzyWordScore(qw, aw) * 3);
        for (const cw of catWords) best = Math.max(best, fuzzyWordScore(qw, cw) * 2.2);
        if (sumNorm.includes(qw)) best = Math.max(best, 1.4);
        score += best;
      }
      if (score > 0) {
        if (canReadBook(b)) score += 1.2;
        if (b.category && taste.categoryWeights[b.category]) score += 0.8;
        score += Math.min(2, getEngagementScore(b) * 0.08);
      }
      return { book: b, score };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 10);

    const matchedAuthors = off ? [] : getAllUniqueAuthors().filter((a) => normalizeArabic(a.name).includes(qNorm)).slice(0, 4);
    const matchedProviders = off ? [] : getGeneralProviders().filter((p) => normalizeArabic(`${p.name} ${p.bio || ""}`).includes(qNorm)).slice(0, 4);
    const matchedHighlights = state.highlights.filter((h) => normalizeArabic(`${h.text} ${h.note || ""} ${h.bookTitle || ""}`).includes(qNorm)).slice(0, 4);

    let html = "";
    matchedAuthors.forEach((a) => {
      html += `<button type="button" class="search-res-item" data-open-author="${escapeHtml(a.name)}"><div class="search-res-thumb" style="border-radius:50%;overflow:hidden;">${a.photoUrl ? `<img src="${escapeHtml(a.photoUrl)}" style="width:100%;height:100%;object-fit:cover;" alt="">` : `<span class="ms-icon">history_edu</span>`}</div><div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(a.name)}</strong><span class="field-hint">صفحة مؤلف</span></div></button>`;
    });
    matchedProviders.forEach((p) => {
      html += `<button type="button" class="search-res-item" data-open-provider="${escapeHtml(p.id)}"><div class="search-res-thumb" style="border-radius:50%;overflow:hidden;">${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" style="width:100%;height:100%;object-fit:cover;" alt="">` : escapeHtml((p.name || "ص").slice(0, 1))}</div><div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(p.name)}</strong><span class="field-hint">${p.isSaadOwned ? "كتب ص" : "مكتبة رقمية"}</span></div></button>`;
    });
    scoredBooks.forEach(({ book: b }) => {
      const partner = getPartnerById(b.partnerId);
      const badge = b.isLocal ? "جهازك" : (b.freeRead ? "مجاني" : (canReadBook(b) ? "Pro" : "Pro"));
      html += `<button type="button" class="search-res-item" data-open-book-page="${escapeHtml(b.id)}">${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" class="search-res-thumb" alt="">` : `<div class="search-res-thumb">${escapeHtml((b.title || "ص").slice(0, 1))}</div>`}<div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(b.title)}</strong><span class="field-hint">${escapeHtml(b.authorName || partner?.name || "")}${b.avgRating ? ` · ${Number(b.avgRating).toFixed(1)}` : ""}</span></div><span class="pill-tag ${badge.includes("Pro") ? "pill-pro" : "pill-neutral"}">${escapeHtml(badge)}</span></button>`;
    });
    matchedHighlights.forEach((h) => {
      html += `<button type="button" class="search-res-item" data-jump-hl="${escapeHtml(h.id)}"><span class="ms-icon" style="color:var(--accent);">format_quote</span><div style="flex:1;min-width:0;"><strong class="safe-text" style="display:block;font-size:0.81rem;">«${escapeHtml(h.text.slice(0, 88))}»</strong><span class="field-hint">${escapeHtml(h.bookTitle || "")}</span></div></button>`;
    });
    if (!off && rawQuery.trim().length >= 2) {
      html += `<button type="button" class="search-res-item" data-search-in-podcasts="${escapeHtml(rawQuery.trim())}"><span class="ms-icon" style="color:var(--brand);">podcasts</span><div style="flex:1;min-width:0;"><strong style="display:block;font-size:0.85rem;">البحث عن «${escapeHtml(rawQuery.trim())}» في البودكاست</strong><span class="field-hint">انتقال فوري إلى عالم البودكاست</span></div></button>`;
    }

    resEl.innerHTML = html || `<p class="field-hint" style="text-align:center;padding:18px;">لا توجد نتائج مطابقة لـ «${escapeHtml(rawQuery)}».</p>`;
  }

  /* ==========================================================================
     2. بناء بطاقات الكتب والرفوف والمكتبة
     ========================================================================== */
  function getMyLibraryBooks() {
    const map = new Map();
    state.localBooks.forEach((b) => map.set(b.id, b));
    Object.keys(state.myLibrary || {}).forEach((id) => {
      const b = findBookById(id);
      if (!b || b.isCurriculum || getPartnerById(b.partnerId)?.type === "curriculum") return;
      if (isEffectiveOffline() && !b.isLocal && !state.offlineIds.has(b.id)) return;
      map.set(id, b);
    });

    return Array.from(map.values()).sort((a, b) => {
      const tA = state.progressMap[a.id]?.updatedAt || state.myLibrary[a.id]?.addedAt || a.addedAt || 0;
      const tB = state.progressMap[b.id]?.updatedAt || state.myLibrary[b.id]?.addedAt || b.addedAt || 0;
      return tB - tA;
    });
  }

  function buildBookCardHtml(book) {
    const prog = state.progressMap[book.id];
    const pct = prog ? Math.min(100, Math.max(0, Number(prog.percent) || 0)) : 0;
    const accessible = canReadBook(book);
    const isOffline = book.isLocal || state.offlineIds.has(book.id);
    const dlTask = !book.isLocal ? SaadDownloader.getTask(`book_${book.id}`) : null;
    const partner = getPartnerById(book.partnerId);
    const isCurr = Boolean(book.isCurriculum || partner?.type === "curriculum");

    let topChip = "";
    if (book.isLocal) {
      topChip = `<span class="book-mini-chip">${escapeHtml(String(book.format || "pdf").toUpperCase())}</span>`;
    } else if (isCurr) {
      topChip = book.term ? `<span class="book-mini-chip chip-saad">${escapeHtml(book.term)}</span>` : "";
    } else if (book.freeRead) {
      topChip = `<span class="book-mini-chip chip-free">مجاني</span>`;
    } else if (accessible) {
      topChip = `<span class="book-mini-chip chip-pro"><span class="ms-icon">workspace_premium</span><span>Pro</span></span>`;
    } else {
      topChip = `<span class="book-mini-chip chip-pro"><span class="ms-icon">lock</span><span>Pro</span></span>`;
    }

    let rightChip = "";
    if (dlTask && (dlTask.status === "downloading" || dlTask.status === "paused")) {
      rightChip = `<span class="book-mini-chip chip-offline" dir="ltr">${dlTask.percent}%</span>`;
    } else if (isOffline && !book.isLocal) {
      rightChip = `<span class="book-mini-chip chip-offline" title="محفوظ بدون إنترنت"><span class="ms-icon">offline_pin</span></span>`;
    } else if (book.avgRating) {
      rightChip = `<span class="book-mini-chip"><span class="ms-icon" style="color:#fbbf24;">star</span><span>${Number(book.avgRating).toFixed(1)}</span></span>`;
    }

    const coverHtml = book.coverUrl
      ? `<img src="${escapeHtml(book.coverUrl)}" class="book-cover-img" alt="${escapeHtml(book.title)}" loading="lazy">`
      : `<div class="book-cover-placeholder ${book.isLocal ? "is-local" : ""}">
           <strong>${escapeHtml(book.title)}</strong>
           <span>${escapeHtml(String(book.format || "pdf").toUpperCase())}</span>
         </div>`;

    return `
      <article class="book-card" itemscope itemtype="https://schema.org/Book" data-open-book-page="${escapeHtml(book.id)}" tabindex="0" role="button">
        <div class="book-cover-wrap">
          ${coverHtml}
          <div class="book-badges-top">${topChip}${rightChip}</div>
          ${pct > 0 ? `<div class="book-progress-bar"><span style="width:${pct}%"></span></div>` : ""}
        </div>
        <div class="book-info">
          <h4 class="book-title safe-text" itemprop="name">${escapeHtml(book.title)}</h4>
          <p class="book-author safe-text" itemprop="author">${escapeHtml(book.authorName || partner?.name || "")}</p>
        </div>
      </article>`;
  }

  function getShelfColsCount() {
    const w = window.innerWidth;
    if (w <= 400) return 2;
    if (w <= 860) return 3;
    return 5;
  }

  function renderBooksIntoContainer(container, list, mode = "grid", emptyHtml = "") {
    if (!container) return;
    container.className = `books-collection mode-${mode}`;
    if (!list.length) {
      container.innerHTML = emptyHtml;
      return;
    }
    if (mode === "grid") {
      container.innerHTML = list.map(buildBookCardHtml).join("");
    } else {
      const perRow = getShelfColsCount();
      const rows = [];
      for (let i = 0; i < list.length; i += perRow) {
        const slice = list.slice(i, i + perRow);
        rows.push(`
          <div class="shelf-row">
            <div class="shelf-books-row" style="--shelf-cols:${perRow};">
              ${slice.map(buildBookCardHtml).join("")}
            </div>
            <div class="shelf-plank" aria-hidden="true"></div>
          </div>`);
      }
      container.innerHTML = rows.join("");
    }
  }

  function renderHandoffBanner() {
    const banner = $("handoff-banner");
    const cand = state.handoffCandidate;
    if (!banner) return;
    const book = cand ? findBookById(cand.bookId) : null;
    if (!book || isEffectiveOffline()) {
      banner.classList.add("hidden");
      return;
    }
    $("handoff-title").textContent = `أكمل «${book.title}»`;
    $("handoff-sub").textContent = `${cand.chapterTitle || `${cand.percent || 0}%`} — من جهاز ${cand.deviceName || "آخر"}`;
    $("btn-handoff-resume").onclick = () => {
      state.handoffCandidate = null;
      banner.classList.add("hidden");
      Reader.openBookReader(book.id);
    };
    banner.classList.remove("hidden");
  }

  function renderContinueRail() {
    const sec = $("continue-rail-section");
    const track = $("continue-rail-track");
    if (!sec || !track) return;

    const limitCount = Math.max(1, Number(state.prefs.continueCount) || 5);
    const entries = Object.values(state.progressMap || {})
      .filter((p) => {
        if (!p || p.isCurriculum) return false;
        const b = findBookById(p.bookId);
        if (!b) return false;
        if (isEffectiveOffline() && !b.isLocal && !state.offlineIds.has(b.id)) return false;
        return true;
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, limitCount);

    if (!entries.length) {
      sec.classList.add("hidden");
      return;
    }

    sec.classList.remove("hidden");
    track.innerHTML = entries.map((p) => {
      const b = findBookById(p.bookId);
      const pct = Math.min(100, Math.max(0, Number(p.percent) || 0));
      return `
        <article class="continue-card-item glass-panel" data-resume-book="${escapeHtml(b.id)}" role="button" tabindex="0">
          <div class="continue-card-cover">
            ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" alt="">` : `<span>${escapeHtml((b.title || "ص").slice(0, 1))}</span>`}
          </div>
          <div class="continue-card-meta">
            <h3 class="safe-text">${escapeHtml(b.title)}</h3>
            <p class="safe-text">${escapeHtml(b.authorName || "")}</p>
            <div class="progress-track"><span class="progress-fill" style="width:${pct}%"></span></div>
            <span class="field-hint">${pct >= 98 ? "مكتمل" : `${pct}% · ${escapeHtml(p.chapterTitle || "متابعة")}`}</span>
          </div>
        </article>`;
    }).join("");
  }

  function renderLibraryView() {
    const all = getMyLibraryBooks();
    const statusOf = (b) => state.myLibrary[b.id]?.status || (state.progressMap[b.id]?.percent >= 96 ? "finished" : (state.progressMap[b.id]?.percent > 0 ? "reading" : "want"));

    $("cnt-lib-all").textContent = all.length;
    $("cnt-lib-reading").textContent = all.filter((b) => statusOf(b) === "reading").length;
    $("cnt-lib-want").textContent = all.filter((b) => statusOf(b) === "want").length;
    $("cnt-lib-finished").textContent = all.filter((b) => statusOf(b) === "finished").length;
    $("cnt-lib-local").textContent = all.filter((b) => b.isLocal).length;
    $("cnt-lib-offline").textContent = all.filter((b) => b.isLocal || state.offlineIds.has(b.id)).length;

    const shelvesBar = $("custom-shelves-bar");
    if (shelvesBar) {
      if (state.customShelves.length) {
        shelvesBar.classList.remove("hidden");
        shelvesBar.innerHTML = `
          <button type="button" class="pill-chip ${!state.activeCustomShelfId ? "active" : ""}" data-pick-custom-shelf="">كل الرفوف</button>
          ${state.customShelves.map((sh) => `
            <button type="button" class="pill-chip ${state.activeCustomShelfId === sh.id ? "active" : ""}" data-pick-custom-shelf="${escapeHtml(sh.id)}">
              <span class="ms-icon" style="font-size:15px;">folder</span><span>${escapeHtml(sh.name)}</span>
            </button>`).join("")}`;
      } else {
        shelvesBar.classList.add("hidden");
      }
    }

    let filtered = all;
    if (state.activeCustomShelfId) filtered = filtered.filter((b) => state.myLibrary[b.id]?.shelfId === state.activeCustomShelfId);
    switch (state.libFilter) {
      case "reading": filtered = filtered.filter((b) => statusOf(b) === "reading"); break;
      case "want": filtered = filtered.filter((b) => statusOf(b) === "want"); break;
      case "finished": filtered = filtered.filter((b) => statusOf(b) === "finished"); break;
      case "local": filtered = filtered.filter((b) => b.isLocal); break;
      case "offline": filtered = filtered.filter((b) => b.isLocal || state.offlineIds.has(b.id)); break;
    }

    const mode = state.prefs.displayMode === "grid" ? "grid" : "shelf";
    $$(".display-btn").forEach((b) => b.classList.toggle("active", b.dataset.displayMode === mode));
    $$("[data-lib-filter]").forEach((b) => b.classList.toggle("active", b.dataset.libFilter === state.libFilter));

    const emptyHtml = `
      <div class="empty-state">
        <span class="ms-icon" style="font-size:42px;color:var(--brand);opacity:0.55;">shelves</span>
        <p class="empty-state-title">مكتبتك الخاصة تنتظر اختياراتك</p>
        <p class="empty-state-desc">اختر ملف PDF أو EPUB من جهازك لإضافته بخصوصية تامة، أو تصفّح «استكشاف» لضم الكتب التي تعجبك.</p>
        <div class="inline-actions" style="justify-content:center;margin-top:14px;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-empty-import-local">
            <span class="ms-icon">upload_file</span><span>إضافة ملف من جهازي</span>
          </button>
          ${!isEffectiveOffline() ? `<button type="button" class="btn btn-soft btn-sm" id="btn-empty-goto-discover"><span class="ms-icon">explore</span><span>تصفح استكشاف</span></button>` : ""}
        </div>
      </div>`;

    renderBooksIntoContainer($("library-books-container"), filtered, mode, emptyHtml);
    $("btn-empty-import-local")?.addEventListener("click", () => $("input-import-book")?.click());
    $("btn-empty-goto-discover")?.addEventListener("click", () => navigateToView("discover", true));
  }

  /* ==========================================================================
     3. قسم استكشاف، دور النشر، المؤلفين، والمناهج وأدوات الطالب
     ========================================================================== */
  function renderDiscoverView() {
    const providers = getGeneralProviders();
    const strip = $("discover-providers-strip");
    if (strip) {
      strip.innerHTML = providers.length
        ? providers.map((p) => `
            <button type="button" class="provider-circle-item" data-open-provider="${escapeHtml(p.id)}">
              <div class="provider-circle-avatar">
                ${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="${escapeHtml(p.name)}" loading="lazy">` : `<span>${escapeHtml((p.name || "ص").slice(0, 1))}</span>`}
              </div>
              <span class="provider-circle-name">${escapeHtml(p.name)}</span>
            </button>`).join("")
        : `<p class="field-hint">لم تُضف مكتبات أو دور نشر بعد.</p>`;
    }

    const trending = getTrendingBooks(10);
    if ($("discover-trending-section") && $("discover-trending-track")) {
      $("discover-trending-section").classList.toggle("hidden", trending.length === 0);
      $("discover-trending-track").innerHTML = trending.map(buildBookCardHtml).join("");
    }

    const recs = getRecommendedBooks(10);
    if ($("discover-foryou-section") && $("discover-foryou-track")) {
      $("discover-foryou-section").classList.toggle("hidden", recs.length === 0);
      $("discover-foryou-track").innerHTML = recs.map(buildBookCardHtml).join("");
    }

    const rising = getRisingNewBooks(10);
    if ($("discover-rising-section") && $("discover-rising-track")) {
      $("discover-rising-section").classList.toggle("hidden", rising.length === 0);
      $("discover-rising-track").innerHTML = rising.map(buildBookCardHtml).join("");
    }

    let list = getGeneralCloudBooks();
    $$("[data-disc-filter]").forEach((b) => b.classList.toggle("active", b.dataset.discFilter === state.discFilter));
    if (state.discFilter === "saad") list = list.filter((b) => getPartnerById(b.partnerId)?.isSaadOwned);
    else if (state.discFilter === "free") list = list.filter((b) => b.freeRead === true);
    else if (state.discFilter === "pro") list = list.filter((b) => !b.freeRead);
    else if (state.discFilter === "accessible") list = list.filter((b) => canReadBook(b));

    renderBooksIntoContainer($("discover-books-grid"), list, "grid", `
      <div class="empty-state">
        <span class="ms-icon" style="font-size:40px;color:var(--brand);opacity:0.5;">explore</span>
        <p class="empty-state-title">${V4.isKidsActive() ? "لا توجد قصص للأطفال في هذا القسم حالياً" : "لا توجد إصدارات في هذا التصنيف حالياً"}</p>
      </div>`);
  }

  function openProviderPage(partnerId) {
    const p = getPartnerById(partnerId);
    if (!p) return;
    state.activeProviderId = partnerId;
    navigateToView("provider");

    $("provider-crumb").textContent = p.isSaadOwned ? "مكتبة تابعة لـ ص" : "مكتبة رقمية";
    $("provider-hero-name").textContent = p.name;
    $("provider-hero-bio").textContent = p.bio || "";
    $("provider-saad-badge").classList.toggle("hidden", !p.isSaadOwned);

    const logo = $("provider-hero-logo");
    const fb = $("provider-hero-fallback");
    if (p.logoUrl) {
      logo.src = p.logoUrl;
      logo.classList.remove("hidden");
      fb.classList.add("hidden");
    } else {
      logo.classList.add("hidden");
      fb.textContent = (p.name || "ص").slice(0, 1);
      fb.classList.remove("hidden");
    }

    const books = getGeneralCloudBooks().filter((b) => b.partnerId === partnerId);
    $("provider-books-count").textContent = `${books.length} كتاب`;
    $("provider-followers-count").textContent = `${Number(p.followersCount) || 0} متابع`;

    const following = state.followedPartners.includes(partnerId);
    const fBtn = $("btn-provider-follow");
    fBtn.className = `btn ${following ? "btn-soft" : "btn-primary"} btn-sm`;
    fBtn.innerHTML = `<span class="ms-icon">${following ? "notifications_active" : "notifications_none"}</span><span>${following ? "متابَع" : "متابعة"}</span>`;
    fBtn.onclick = () => toggleFollowPartner(partnerId);

    const visitBtn = $("btn-provider-visit-site");
    const isDisconnecting = p.status === "disconnecting";
    const isInterrupted = p.status === "interrupted_tech" || p.status === "interrupted_legal";
    if (p.websiteUrl && !isDisconnecting && !isInterrupted) {
      try {
        const urlObj = new URL(p.websiteUrl);
        if (state.user?.email) urlObj.searchParams.set("saad_email", state.user.email);
        visitBtn.href = urlObj.toString();
        visitBtn.classList.remove("hidden");
      } catch { visitBtn.classList.add("hidden"); }
    } else {
      visitBtn.classList.add("hidden");
    }

    const notice = $("provider-status-notice");
    const noticeText = $("provider-status-notice-text");
    if (isDisconnecting) {
      noticeText.textContent = p.statusMessage || "توقّف استقبال التفعيلات الجديدة لهذه المكتبة عبر تطبيق ص؛ تبقى الإصدارات متاحة للقراءة للمشتركين الحاليين حتى نهاية مدة اشتراكهم.";
      notice.classList.remove("hidden");
    } else if (p.status === "interrupted_tech") {
      noticeText.textContent = p.statusMessage || "الخدمة متوقفة مؤقتاً لأسباب تقنية لدى مزوّد المحتوى، وجارٍ العمل على استعادتها.";
      notice.classList.remove("hidden");
    } else if (p.status === "interrupted_legal") {
      noticeText.textContent = p.statusMessage || "توقّف ربط هذه المكتبة لأسباب تنظيمية خارجة عن إرادة تطبيق ص.";
      notice.classList.remove("hidden");
    } else {
      notice.classList.add("hidden");
    }

    renderBooksIntoContainer($("provider-books-grid"), books, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد كتب منشورة هنا حالياً</p></div>`);
  }

  function openAuthorPage(rawAuthorName) {
    const name = String(rawAuthorName || "").trim();
    if (!name || name === "ملف من جهازك") return;
    state.activeAuthorName = name;
    navigateToView("author");

    const rec = getAuthorRecordByName(name);
    const displayName = rec?.name || name;
    const books = getGeneralCloudBooks().filter((b) => normalizeArabic(b.authorName) === normalizeArabic(displayName));

    $("author-hero-name").textContent = displayName;
    $("author-hero-bio").textContent = rec?.bio || "صفحة مؤلف تجمع أعماله المنشورة على منصة «ص».";
    $("author-verified-badge").classList.toggle("hidden", !rec?.verified);
    $("author-books-count").textContent = `${books.length} أعمال على ص`;

    const img = $("author-hero-photo");
    const icon = $("author-hero-icon");
    if (rec?.photoUrl) {
      img.src = rec.photoUrl;
      img.classList.remove("hidden");
      icon.classList.add("hidden");
    } else {
      img.classList.add("hidden");
      icon.classList.remove("hidden");
    }

    const socBtn = $("btn-author-social");
    if (rec?.socialUrl) { socBtn.href = rec.socialUrl; socBtn.classList.remove("hidden"); }
    else socBtn.classList.add("hidden");

    const isFollowing = state.followedAuthors.some((a) => normalizeArabic(a) === normalizeArabic(displayName));
    const fBtn = $("btn-author-follow");
    fBtn.className = `btn ${isFollowing ? "btn-soft" : "btn-primary"} btn-sm`;
    fBtn.innerHTML = `<span class="ms-icon">${isFollowing ? "notifications_active" : "notifications_none"}</span><span>${isFollowing ? "متابَع" : "متابعة المؤلف"}</span>`;
    fBtn.onclick = () => toggleFollowAuthor(displayName);

    renderBooksIntoContainer($("author-books-grid"), books, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد أعمال إضافية لهذا المؤلف حالياً</p></div>`);
  }

  function renderCurriculaView() {
    const curricula = getCurriculumPartners();
    const adopted = curricula.find((c) => c.id === state.myCurriculumId) || null;
    const mySec = $("my-curriculum-section");
    const browseSec = $("browse-curricula-section");
    const prevSec = $("preview-curriculum-section");

    if (state.previewCurriculumId) {
      const prevCurr = curricula.find((c) => c.id === state.previewCurriculumId);
      if (prevCurr) {
        mySec.classList.add("hidden");
        browseSec.classList.add("hidden");
        prevSec.classList.remove("hidden");
        $("preview-curr-title").textContent = `${prevCurr.name} (للاطلاع فقط)`;
        $("btn-adopt-preview-curr").onclick = () => adoptCurriculum(prevCurr.id);
        const pBooks = state.cloudBooks.filter((b) => b.partnerId === prevCurr.id);
        renderBooksIntoContainer($("preview-curriculum-books"), pBooks, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد كتب مضافة في هذا المنهج بعد</p></div>`);
        return;
      }
    }

    prevSec.classList.add("hidden");
    browseSec.classList.remove("hidden");

    if (adopted) {
      mySec.classList.remove("hidden");
      $("my-curr-name").textContent = adopted.name;
      $("my-curr-country").textContent = adopted.country ? `${adopted.country}${adopted.stage ? ` · ${adopted.stage}` : ""}` : "منهج دراسي معتمد";
      $("my-curr-logo").innerHTML = adopted.logoUrl ? `<img src="${escapeHtml(adopted.logoUrl)}" alt="">` : `<span>${escapeHtml((adopted.name || "م").slice(0, 1))}</span>`;
      $("browse-curricula-title").textContent = "الاطلاع على مناهج أخرى (عرض فقط)";

      const myBooksAll = state.cloudBooks.filter((b) => b.partnerId === adopted.id);
      const termSet = new Set(Array.isArray(adopted.terms) ? adopted.terms.filter(Boolean) : []);
      myBooksAll.forEach((b) => { if (b.term) termSet.add(b.term); });
      const termsArr = Array.from(termSet);

      const termsBar = $("my-curr-terms-bar");
      if (termsBar) {
        if (termsArr.length > 0) {
          if (state.activeCurriculumTerm !== "all" && !termsArr.includes(state.activeCurriculumTerm)) state.activeCurriculumTerm = "all";
          termsBar.classList.remove("hidden");
          termsBar.innerHTML = `<button type="button" class="pill-chip ${state.activeCurriculumTerm === "all" ? "active" : ""}" data-curr-term="all">كل الفصول (${myBooksAll.length})</button>` +
            termsArr.map((t) => {
              const cnt = myBooksAll.filter((b) => b.term === t).length;
              return `<button type="button" class="pill-chip ${state.activeCurriculumTerm === t ? "active" : ""}" data-curr-term="${escapeHtml(t)}">${escapeHtml(t)} (${cnt})</button>`;
            }).join("");
        } else {
          termsBar.classList.add("hidden");
          state.activeCurriculumTerm = "all";
        }
      }

      const filteredBooks = state.activeCurriculumTerm === "all" ? myBooksAll : myBooksAll.filter((b) => b.term === state.activeCurriculumTerm);
      renderBooksIntoContainer($("my-curriculum-books"), filteredBooks, "grid", `<div class="empty-state"><p class="empty-state-title">لا توجد كتب في هذا الفصل حالياً</p></div>`);

      renderCurriculumNotebook(myBooksAll);
      renderCurriculumFlashcards();
      renderCurriculumPlanner();
    } else {
      mySec.classList.add("hidden");
      $("browse-curricula-title").textContent = "اختر منهجك الدراسي (منهج واحد لكل حساب)";
    }

    const qNorm = normalizeArabic($("curricula-search-input")?.value || "");
    const list = curricula.filter((c) => !qNorm || normalizeArabic(`${c.name} ${c.country || ""} ${c.stage || ""}`).includes(qNorm));

    const grid = $("curricula-list-grid");
    if (!grid) return;
    if (!list.length) {
      grid.innerHTML = `<div class="empty-state"><p class="empty-state-title">لا توجد مناهج دراسية مطابقة حالياً</p></div>`;
      return;
    }

    grid.innerHTML = list.map((c) => {
      const isMine = c.id === state.myCurriculumId;
      return `
        <article class="curr-card glass-panel">
          <div class="curr-card-head">
            <div class="curr-card-logo">${c.logoUrl ? `<img src="${escapeHtml(c.logoUrl)}" alt="">` : escapeHtml((c.name || "م").slice(0, 1))}</div>
            <div style="flex:1;min-width:0;">
              <strong class="safe-text" style="display:block;font-size:0.92rem;">${escapeHtml(c.name)}</strong>
              <span class="field-hint">${escapeHtml(c.country || "")}${c.stage ? ` · ${escapeHtml(c.stage)}` : ""}</span>
            </div>
          </div>
          <div class="curr-card-actions">
            ${isMine
              ? `<span class="pill-tag pill-ok">منهجي الحالي</span>`
              : `<button type="button" class="btn btn-soft btn-xs" data-preview-curr="${escapeHtml(c.id)}">اطلاع فقط</button>
                 <button type="button" class="btn btn-primary btn-xs" data-adopt-curr="${escapeHtml(c.id)}">${state.myCurriculumId ? "استبدال به" : "اعتماد كمنهجي"}</button>`}
          </div>
        </article>`;
    }).join("");
  }

  function renderCurriculumNotebook(currBooks) {
    const el = $("curr-notebook-list");
    if (!el) return;
    const bookIds = new Set(currBooks.map((b) => b.id));
    const items = state.highlights.filter((h) => bookIds.has(h.bookId));
    if (!items.length) {
      el.innerHTML = `<p class="field-hint" style="text-align:center;padding:16px;">لا توجد تظليلات أو ملاحظات في كتب منهجك بعد.</p>`;
      return;
    }
    el.innerHTML = items.map((h) => `
      <div class="bookmark-row" style="align-items:flex-start;">
        <div style="flex:1;min-width:180px;">
          <span class="pill-tag pill-info" style="margin-bottom:5px;">${escapeHtml(h.bookTitle || "مادة")}</span>
          <p style="margin:2px 0;font-family:var(--font-book);font-size:0.98rem;">«${escapeHtml(h.text)}»</p>
          ${h.note ? `<p class="field-hint" style="color:var(--ink-primary);">ملاحظة: ${escapeHtml(h.note)}</p>` : ""}
        </div>
        <div class="inline-actions">
          <button type="button" class="btn btn-soft btn-xs" data-hl-to-fc="${escapeHtml(h.id)}">تحويل لبطاقة</button>
          <button type="button" class="btn btn-ghost btn-xs" data-jump-hl="${escapeHtml(h.id)}">الموضع</button>
        </div>
      </div>`).join("");
  }

  function renderCurriculumFlashcards() {
    const el = $("curr-flashcards-grid");
    if (!el) return;
    if (!state.flashcards.length) {
      el.innerHTML = `<div class="empty-state"><p class="empty-state-title">لا توجد بطاقات استذكار بعد</p><p class="empty-state-desc">اضغط «بطاقة جديدة» أو حوّل أي تظليل من مذكرة المراجعة إلى بطاقة سؤال وجواب.</p></div>`;
      return;
    }
    el.innerHTML = state.flashcards.map((fc) => `
      <article class="flashcard-item" data-flip-fc="${escapeHtml(fc.id)}">
        <div>
          <span class="pill-tag pill-accent" style="margin-bottom:6px;">${escapeHtml(fc.subject || "مراجعة")}</span>
          <div class="flashcard-body safe-text" data-fc-front="${escapeHtml(fc.front)}" data-fc-back="${escapeHtml(fc.back)}">${escapeHtml(fc.front)}</div>
        </div>
        <div class="flashcard-foot">
          <span class="fc-side-lbl">اضغط لإظهار الإجابة</span>
          <button type="button" class="btn btn-danger btn-xs" data-del-fc="${escapeHtml(fc.id)}" aria-label="حذف"><span class="ms-icon">close</span></button>
        </div>
      </article>`).join("");
  }

  function renderCurriculumPlanner() {
    const el = $("curr-planner-grid");
    if (!el) return;
    el.innerHTML = WEEK_DAYS_AR.map((day, idx) => `
      <div class="planner-day-card">
        <strong>${day}</strong>
        <textarea class="input" data-planner-day="${idx}" placeholder="اكتب المواد أو الفصول المقررة...">${escapeHtml(state.studyPlanner[idx] || "")}</textarea>
      </div>`).join("");
  }

  /* ==========================================================================
     4. صفحة الكتاب المستقلة (منع القراءة في الويب من المصدر + زر التثبيت الرسمي)
     ========================================================================== */
  function openBookPage(bookId, pushNav = true) {
    const book = findBookById(bookId);
    if (!book) return;
    state.activeBookId = bookId;
    if (pushNav) navigateToView("book");

    const partner = getPartnerById(book.partnerId);
    const isCurr = Boolean(book.isCurriculum || partner?.type === "curriculum");
    const accessible = canReadBook(book);
    const previewPct = !accessible ? getEffectivePreviewPercent(book) : 0;
    const inLib = Boolean(book.isLocal || state.myLibrary[book.id]);
    const isOffline = state.offlineIds.has(book.id);
    const dlTask = !book.isLocal ? SaadDownloader.getTask(`book_${book.id}`) : null;
    const prog = state.progressMap[book.id];
    const pct = prog ? Math.round(Number(prog.percent) || 0) : 0;
    const isWebCloudBook = !isRunningInNativeApp() && !book.isLocal && !state.isAdmin;

    $("book-page-crumb").textContent = isCurr ? (book.term || "كتاب منهجي") : (book.isLocal ? "ملف من جهازك" : "صفحة الكتاب");
    $("btn-share-book").classList.toggle("hidden", Boolean(book.isLocal));
    $("btn-book-share-local")?.classList.toggle("hidden", !book.isLocal);
    $("btn-book-edit-local").classList.toggle("hidden", !book.isLocal);
    $("btn-book-delete-local").classList.toggle("hidden", !book.isLocal);

    $("bp-cover-box").innerHTML = book.coverUrl
      ? `<img src="${escapeHtml(book.coverUrl)}" alt="${escapeHtml(book.title)}">`
      : `<span>${escapeHtml((book.title || "ص").slice(0, 1))}</span>`;

    const srcRow = $("bp-source-row");
    if (book.isLocal) {
      srcRow.innerHTML = `<span class="bp-source-chip"><span class="ms-icon" style="font-size:16px;">folder</span><span>ملف من جهازك</span></span>`;
    } else if (partner?.isSaadOwned) {
      srcRow.innerHTML = `
        <button type="button" class="bp-source-chip" data-open-provider="${escapeHtml(partner.id)}">
          ${partner.logoUrl ? `<img src="${escapeHtml(partner.logoUrl)}" alt="">` : `<span class="saad-glyph-mini" style="width:20px;height:20px;font-size:0.8rem;border-radius:50%;">ص</span>`}
          <span>كتب ص · ${escapeHtml(partner.name)}</span>
        </button>`;
    } else if (partner) {
      srcRow.innerHTML = `
        <button type="button" class="bp-source-chip" ${!isCurr ? `data-open-provider="${escapeHtml(partner.id)}"` : ""}>
          ${partner.logoUrl ? `<img src="${escapeHtml(partner.logoUrl)}" alt="">` : ""}
          <span>${escapeHtml(partner.name)}</span>
        </button>`;
    } else {
      srcRow.innerHTML = "";
    }

    $("bp-title").textContent = book.title;
    $("bp-author").textContent = book.authorName || "";
    $("bp-author-btn").disabled = Boolean(book.isLocal || !book.authorName);
    $("bp-summary").textContent = book.summary || "لا توجد نبذة مضافة لهذا الكتاب.";

    const tags = [`<span class="pill-tag pill-neutral">${escapeHtml(String(book.format || "pdf").toUpperCase())}</span>`];
    if (book.category) tags.push(`<span class="pill-tag pill-info">${escapeHtml(book.category)}</span>`);
    if (book.term) tags.push(`<span class="pill-tag pill-accent">${escapeHtml(book.term)}</span>`);
    if (book.freeRead) tags.push(`<span class="pill-tag pill-ok">مجاني</span>`);
    else if (!book.isLocal && !isCurr) tags.push(`<span class="pill-tag pill-pro">${accessible ? "ص Pro" : "اشتراك Pro"}</span>`);
    if (isOffline) tags.push(`<span class="pill-tag pill-accent">محفوظ بدون إنترنت</span>`);
    $("bp-tags").innerHTML = tags.join("");

    if (pct > 0 && !isWebCloudBook) {
      $("bp-progress-wrap").classList.remove("hidden");
      $("bp-progress-fill").style.width = `${pct}%`;
      $("bp-progress-text").textContent = `أنجزت ${pct}%${prog.chapterTitle ? ` · ${prog.chapterTitle}` : ""}`;
    } else {
      $("bp-progress-wrap").classList.add("hidden");
    }

    const acts = $("bp-primary-actions");
    acts.innerHTML = "";

    if (isWebCloudBook) {
      // في الويب للكتب السحابية: لا وجود لأي زر قراءة أو تحميل، ويظهر زر التثبيت بالأيقونة الرسمية للمصدر
      const plat = V4.getPlatform();
      const srcMeta = getDownloadSourceMeta(plat.downloadSource);
      const dlUrl = String(plat.apkUrl || state.appSettings?.appDownloadUrl || "").trim();
      const installBtn = document.createElement("a");
      installBtn.className = "btn btn-primary";
      installBtn.href = dlUrl || "#";
      installBtn.target = "_blank";
      installBtn.rel = "noopener noreferrer";
      installBtn.innerHTML = `<span class="btn-svg">${srcMeta.svg}</span><span>${srcMeta.label}</span>`;
      if (!dlUrl) {
        installBtn.onclick = (e) => {
          e.preventDefault();
          showToast("رابط التحميل غير مضبوط", "أضف رابط التطبيق في مركز إدارة ص v4.", "info");
        };
      }
      acts.appendChild(installBtn);
    } else if (accessible) {
      const readBtn = document.createElement("button");
      readBtn.type = "button";
      readBtn.className = "btn btn-primary";
      readBtn.innerHTML = `<span class="ms-icon">auto_stories</span><span>${pct > 0 ? "متابعة القراءة" : "ابدأ القراءة"}</span>`;
      readBtn.onclick = () => Reader.openBookReader(book.id);
      acts.appendChild(readBtn);

      if (!book.isLocal) {
        const offBtn = document.createElement("button");
        offBtn.type = "button";
        offBtn.id = "btn-bp-offline-action";
        if (isOffline) {
          offBtn.className = "btn btn-soft btn-sm";
          offBtn.innerHTML = `<span class="ms-icon">offline_pin</span><span>محفوظ (إزالة)</span>`;
        } else if (dlTask?.status === "downloading") {
          offBtn.className = "btn btn-primary btn-sm";
          offBtn.innerHTML = `<span class="ms-icon">pause</span><span dir="ltr">جاري الحفظ ${dlTask.percent}%</span>`;
        } else if (dlTask?.status === "paused") {
          offBtn.className = "btn btn-soft btn-sm";
          offBtn.innerHTML = `<span class="ms-icon">play_arrow</span><span>استئناف ${dlTask.percent}%</span>`;
        } else {
          offBtn.className = "btn btn-soft btn-sm";
          offBtn.innerHTML = `<span class="ms-icon">cloud_download</span><span>حفظ بدون إنترنت</span>`;
        }
        offBtn.onclick = () => Reader.toggleBookOfflineDownload(book);
        acts.appendChild(offBtn);
      }
    } else if (previewPct > 0 && !isEffectiveOffline()) {
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "btn btn-primary";
      prevBtn.innerHTML = `<span class="ms-icon">visibility</span><span>معاينة مجانية (${previewPct}%)</span>`;
      prevBtn.onclick = () => Reader.openBookReader(book.id, null, previewPct);
      acts.appendChild(prevBtn);
    }

    if (!book.isLocal && !isCurr && !isWebCloudBook) {
      const libBtn = document.createElement("button");
      libBtn.type = "button";
      libBtn.className = `btn ${inLib ? "btn-ghost" : "btn-soft"} btn-sm`;
      libBtn.innerHTML = `<span class="ms-icon">${inLib ? "library_add_check" : "library_add"}</span><span>${inLib ? "في مكتبتي" : "إضافة لمكتبتي"}</span>`;
      libBtn.onclick = async () => {
        if (inLib) {
          askAction("إزالة من مكتبتي", `هل تريد إزالة «${book.title}» من قائمة مكتبتك؟`, "إزالة", async () => {
            delete state.myLibrary[book.id];
            await persistLibraryAndShelves();
            openBookPage(book.id, false);
            showToast("أُزيل من مكتبتي", "", "info", 1800);
          }, "remove_circle_outline");
        } else {
          state.myLibrary[book.id] = { status: "want", shelfId: "", addedAt: Date.now() };
          await persistLibraryAndShelves();
          openBookPage(book.id, false);
          showToast("أُضيف إلى مكتبتي", "", "success", 2000);
        }
      };
      acts.appendChild(libBtn);
    }

    const statusBar = $("bp-status-selector");
    if (inLib && !isCurr && !isWebCloudBook) {
      statusBar.classList.remove("hidden");
      const curStatus = state.myLibrary[book.id]?.status || "want";
      $$("[data-set-read-status]", statusBar).forEach((b) => {
        b.classList.toggle("active", b.dataset.setReadStatus === curStatus);
      });
    } else {
      statusBar.classList.add("hidden");
    }

    const accBanner = $("bp-access-banner");
    const accLink = $("bp-access-link");
    if (!accessible && !book.isLocal && !isWebCloudBook) {
      const isDisc = partner?.status === "disconnecting";
      $("bp-access-title").textContent = isDisc ? "توقف استقبال الاشتراكات الجديدة" : "كتاب متاح لمشتركي ص Pro وهذه المكتبة";
      $("bp-access-desc").textContent = isDisc
        ? (partner.statusMessage || "تبقى القراءة متاحة للمشتركين الحاليين حتى نهاية مدة اشتراكهم.")
        : (state.user
            ? `للقراءة الكاملة، اشترك لدى ${partner?.name || "المزوّد"} بنفس بريدك (${state.user.email}) أو فعّل كود اشتراك في «حسابي».`
            : `سجّل الدخول بحسابك أو زر موقع ${partner?.name || "المكتبة"} للاشتراك.`);
      if (partner?.websiteUrl && !isDisc) {
        try {
          const u = new URL(partner.websiteUrl);
          if (state.user?.email) u.searchParams.set("saad_email", state.user.email);
          accLink.href = u.toString();
          accLink.classList.remove("hidden");
        } catch { accLink.classList.add("hidden"); }
      } else {
        accLink.classList.add("hidden");
      }
      accBanner.classList.remove("hidden");
    } else {
      accBanner.classList.add("hidden");
    }

    const commSec = $("bp-community-section");
    const eduSec = $("bp-edu-section");
    if (book.isLocal || isEffectiveOffline()) {
      commSec.classList.add("hidden");
      eduSec.classList.add("hidden");
    } else if (isCurr) {
      commSec.classList.add("hidden");
      eduSec.classList.remove("hidden");
      Community.loadBookEduEvaluations(book);
    } else {
      eduSec.classList.add("hidden");
      commSec.classList.remove("hidden");
      Community.loadBookCommunityData(book);
    }
  }

  /* ==========================================================================
     5. ذاكرة القراءة + صفحة حسابي + التحديث الشامل لكل الواجهات
     ========================================================================== */
  function renderQuotesView() {
    $("badge-quotes-count").textContent = state.highlights.length;
    $("badge-bookmarks-count").textContent = state.bookmarks.length;

    const bookNames = new Map();
    [...state.highlights, ...state.bookmarks].forEach((x) => { if (x.bookId && x.bookTitle) bookNames.set(x.bookId, x.bookTitle); });

    const filterWrap = $("quotes-book-filter-wrap");
    if (filterWrap) {
      if (bookNames.size) {
        let html = `<button type="button" class="pill-chip ${state.quotesBookFilter === "all" ? "active" : ""}" data-qbook="all">كل الكتب</button>`;
        bookNames.forEach((title, id) => {
          html += `<button type="button" class="pill-chip ${state.quotesBookFilter === id ? "active" : ""}" data-qbook="${escapeHtml(id)}">${escapeHtml(title)}</button>`;
        });
        filterWrap.innerHTML = html;
        filterWrap.classList.remove("hidden");
      } else filterWrap.classList.add("hidden");
    }

    const hlList = state.highlights.filter((h) => state.quotesBookFilter === "all" || h.bookId === state.quotesBookFilter);
    $("quotes-wall-list").innerHTML = hlList.length
      ? hlList.map((h) => `
          <article class="quote-wall-card hl-bar-${escapeHtml(h.color || "amber")}">
            <p class="quote-wall-text safe-text">«${escapeHtml(h.text)}»</p>
            ${h.note ? `<div class="quote-wall-note safe-text"><strong>ملاحظتك:</strong> ${escapeHtml(h.note)}</div>` : ""}
            <div class="quote-wall-footer">
              <strong>${escapeHtml(h.bookTitle || "كتاب")}</strong>
              <div class="inline-actions">
                <button type="button" class="btn btn-soft btn-xs" data-quote-card-hl="${escapeHtml(h.id)}"><span class="ms-icon" style="font-size:15px;">image</span><span>بطاقة</span></button>
                ${findBookById(h.bookId) ? `<button type="button" class="btn btn-ghost btn-xs" data-jump-hl="${escapeHtml(h.id)}">الموضع</button>` : ""}
                <button type="button" class="btn btn-danger btn-xs" data-del-hl="${escapeHtml(h.id)}" aria-label="حذف"><span class="ms-icon">close</span></button>
              </div>
            </div>
          </article>`).join("")
      : `<div class="empty-state"><span class="ms-icon" style="font-size:38px;color:var(--brand);opacity:0.5;">format_quote</span><p class="empty-state-title">لا توجد تظليلات محفوظة بعد</p><p class="empty-state-desc">حدّد أي سطر أثناء القراءة أو استخدم زر الاقتباس لحفظه هنا وتحويله إلى بطاقة فنية.</p></div>`;

    const bmList = state.bookmarks.filter((b) => state.quotesBookFilter === "all" || b.bookId === state.quotesBookFilter);
    $("bookmarks-wall-list").innerHTML = bmList.length
      ? bmList.map((b) => `
          <article class="bookmark-row">
            <div style="flex:1;min-width:160px;">
              <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(b.bookTitle || "كتاب")}</strong>
              <span class="field-hint">${escapeHtml(b.label || "")} · ${escapeHtml(formatDateAr(b.createdAtMs || b.createdAt))}</span>
            </div>
            <div class="inline-actions">
              ${findBookById(b.bookId) ? `<button type="button" class="btn btn-soft btn-xs" data-jump-bm="${escapeHtml(b.id)}">فتح</button>` : ""}
              <button type="button" class="btn btn-danger btn-xs" data-del-bm="${escapeHtml(b.id)}">حذف</button>
            </div>
          </article>`).join("")
      : `<div class="empty-state"><p class="empty-state-title">لا توجد إشارات مرجعية</p></div>`;
  }

  function renderProfileView() {
    const guestCard = $("profile-guest-card");
    const memberCard = $("profile-member-card");
    const pro = getProMembershipInfo();

    $("topbar-pro-badge")?.classList.toggle("hidden", !pro.isPro);

    if (state.user) {
      guestCard?.classList.add("hidden");
      memberCard?.classList.remove("hidden");
      const displayName = state.userDoc?.name || state.user.displayName || state.user.email.split("@")[0];
      $("prof-name").textContent = displayName;
      $("prof-email").textContent = state.user.email;
      $("prof-pro-inline-tag")?.classList.toggle("hidden", !pro.isPro);

      const schoolEl = $("prof-school-line");
      if (state.userDoc?.schoolName) {
        schoolEl.textContent = `المدرسة: ${state.userDoc.schoolName}`;
        schoolEl.classList.remove("hidden");
      } else schoolEl.classList.add("hidden");

      const av = $("prof-avatar");
      const letEl = $("prof-avatar-letter");
      const photo = state.userDoc?.photoDataUrl || state.user.photoURL || "";
      if (photo) { av.src = photo; av.classList.remove("hidden"); letEl.classList.add("hidden"); }
      else { av.classList.add("hidden"); letEl.textContent = displayName.slice(0, 1); letEl.classList.remove("hidden"); }

      const banner = $("prof-membership-card");
      if (banner) {
        banner.className = `membership-banner ${pro.isPro ? "is-pro" : "is-free"}`;
        $("membership-icon").textContent = pro.isPro ? "workspace_premium" : "person_outline";
        if (pro.isPro) {
          $("membership-title").textContent = pro.isGlobalPro ? "عضوية مشترك ص Pro الشاملة" : "عضوية مشترك ص Pro نشطة";
          $("membership-sub").textContent = pro.hasLifetime
            ? "عضوية مفتوحة بدون تاريخ انتهاء · تشمل 5 ملفات شخصية وميزات البودكاست الكاملة."
            : `سارية حتى ${formatDateAr(pro.latestExpiryMs)} · تشمل القراءة المفتوحة وحتى 5 ملفات شخصية.`;
        } else {
          $("membership-title").textContent = "عضوية القراءة المجانية";
          $("membership-sub").textContent = "تصفّح الكتب المجانية والمعاينات والبودكاست، أو فعّل اشتراكك للوصول الكامل وامتيازات Pro.";
        }
      }

      const subsWrap = $("my-active-subs-list");
      subsWrap.innerHTML = pro.unlockedPartnerIds.map((pid) => {
        const p = getPartnerById(pid);
        if (!p) return "";
        return `<button type="button" class="sub-partner-chip" data-open-provider="${escapeHtml(p.id)}">${p.logoUrl ? `<img src="${escapeHtml(p.logoUrl)}" alt="">` : ""}<span>${escapeHtml(p.name)}</span></button>`;
      }).join("");

      $("btn-profile-switch-subprof")?.classList.toggle("hidden", !state.prefs.multiProfilesEnabled);
      $("devices-count-label").textContent = `${state.devices.length} جهاز مسجّل على هذا الحساب`;
    } else {
      guestCard?.classList.remove("hidden");
      memberCard?.classList.add("hidden");
    }

    const libBooks = getMyLibraryBooks();
    const finished = libBooks.filter((b) => state.myLibrary[b.id]?.status === "finished" || (state.progressMap[b.id]?.percent || 0) >= 96).length;
    $("stat-books-opened").textContent = libBooks.length;
    $("stat-books-finished").textContent = finished;
    $("stat-reading-streak").textContent = state.streak?.count || 0;
    if ($("stat-today-mins")) $("stat-today-mins").textContent = `${state.dailyRead?.mins || 0}/${state.prefs.dailyGoalMins || 20} د`;

    V4.renderProfilesStrip();
    syncPrefsUI();
  }

  function renderAllViews() {
    applyOfflineModeUI();
    renderHandoffBanner();
    renderContinueRail();
    renderLibraryView();
    if (!isEffectiveOffline()) {
      renderDiscoverView();
      renderCurriculaView();
    }
    if (state.activeView === "podcasts") PodcastCtrl.renderView();
    if (state.activeView === "saad-player") SaadPlayerHub.render();
    renderQuotesView();
    renderProfileView();
  }

  return {
    openSmartSearchModal,
    runSmartSearch,
    recordSearchQuery,
    renderLibraryView,
    renderDiscoverView,
    openProviderPage,
    openAuthorPage,
    renderCurriculaView,
    renderCurriculumFlashcards,
    openBookPage,
    renderQuotesView,
    renderProfileView,
    renderAllViews,
    renderContinueRail
  };
}
