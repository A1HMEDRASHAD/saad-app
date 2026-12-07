/**
 * منصة «ص» الجامعة (saad-app) — المنسّق الرئيسي المعياري v5.1
 * - احتكام كامل للهوية ودرجة الزجاجية (glassAlpha) والشعار المفرغ من لوحة التحكم
 * - محرك البحث الذكي الشامل (كتب، تغريدات، مؤلفون، دور نشر) مع سجل آخر البحوث
 * - جلب الكتب والتغريدات بدون orderBy الصارم لمنع اختفاء إصدارات الـ API
 */

import {
  auth,
  db,
  getRedirectResult,
  onAuthStateChanged,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit,
  APP_VERSION_CODE,
  state,
  $,
  $$,
  escapeHtml,
  smartFilterAndSort,
  toMs,
  formatRelativeTime,
  openModal,
  closeAllModals,
  openSealInfoModal,
  bindQuoteCardModalEvents,
  showToast,
  copyText
} from "./js/core.js";

import { SaadDownloader } from "./js/downloader.js";
import { createAuthProfilesModule } from "./js/auth-profiles.js";
import { createExploreBooksModule } from "./js/explore-books.js";
import { createTweetsSocialModule } from "./js/tweets-social.js";
import { createReaderEngineModule } from "./js/reader-engine.js";
import { createPodcastModule } from "./js/podcast.js";
import { createCurriculumEduModule } from "./js/curriculum-edu.js";
import { createAccountVerifyModule } from "./js/account-verify.js";

const SEARCH_HIST_KEY = "saad_search_history_v5";

/* ==========================================================================
   1. إدارة التنقل بين الشاشات ومكدّس الصفحات الفرعية
   ========================================================================== */

function switchMainNav(tabName) {
  let target = tabName;
  if (state.prefs?.offlineOnlyMode && target === "explore") target = "library";

  state.activeNav = target;
  state.navStack = [];
  state.currentDetail = null;

  $$(".bnav-btn[data-nav]").forEach((b) => b.classList.toggle("active", b.dataset.nav === target));
  $$(".view-section").forEach((s) => s.classList.toggle("active", s.id === `view-${target}`));
  window.scrollTo({ top: 0, behavior: "instant" });

  if (target === "explore") {
    if (state.exploreSub === "tweets") tweetsMod.renderFeed();
    else exploreMod.renderExplore();
  } else if (target === "library") {
    exploreMod.renderLibrary();
  } else if (target === "podcasts") {
    podcastMod.renderPodcastsTab();
  } else if (target === "curriculum") {
    curriculumMod.render();
  }
}

function switchExploreSub(subName) {
  state.exploreSub = subName;
  $$("[data-explore-sub]").forEach((b) => b.classList.toggle("active", b.dataset.exploreSub === subName));
  $("explore-pane-books")?.classList.toggle("active", subName === "books");
  $("explore-pane-tweets")?.classList.toggle("active", subName === "tweets");

  if (subName === "tweets") tweetsMod.renderFeed();
  else exploreMod.renderExplore();
}

function openDetailView({ title = "التفاصيل", actionsHtml = "", bodyHtml = "", meta = null }) {
  if (state.currentDetail) {
    state.navStack.push({
      title: $("detail-nav-title")?.textContent || "",
      actionsHtml: $("detail-nav-actions")?.innerHTML || "",
      bodyHtml: $("detail-content-root")?.innerHTML || "",
      meta: state.currentDetail
    });
    if (state.navStack.length > 10) state.navStack.shift();
  }

  state.currentDetail = meta || { type: "custom" };
  $("detail-nav-title").textContent = title;
  $("detail-nav-actions").innerHTML = actionsHtml || "";
  $("detail-content-root").innerHTML = bodyHtml || "";

  $$(".view-section").forEach((s) => s.classList.toggle("active", s.id === "view-detail"));
  window.scrollTo({ top: 0, behavior: "instant" });
}

function goBackFromDetail() {
  if (state.navStack.length) {
    const prev = state.navStack.pop();
    state.currentDetail = null;
    const m = prev.meta;
    if (m?.type === "book" && m.id) return exploreMod.openBookDetail(m.id);
    if (m?.type === "partner" && m.id) return exploreMod.openPartnerDetail(m.id);
    if (m?.type === "author" && m.id) return exploreMod.openAuthorDetail(m.id);
    if (m?.type === "tweet" && m.id) return tweetsMod.openTweetDetail(m.id);
    if (m?.type === "account") return accountMod.openAccountSettingsPage();

    state.currentDetail = prev.meta;
    $("detail-nav-title").textContent = prev.title;
    $("detail-nav-actions").innerHTML = prev.actionsHtml;
    $("detail-content-root").innerHTML = prev.bodyHtml;
    return;
  }
  switchMainNav(state.activeNav || "explore");
}

async function shareSmartLink(url) {
  if (!url) return;
  if (navigator.share) {
    try {
      await navigator.share({ title: state.appSettings?.appName || "منصة ص", url });
      return;
    } catch { /* fallback */ }
  }
  copyText(url, "تم نسخ رابط المشاركة");
}

/* ==========================================================================
   2. تهيئة الوحدات الثمانية وربطها
   ========================================================================== */

let exploreMod;
let tweetsMod;
let readerMod;
let podcastMod;
let curriculumMod;
let accountMod;
let authMod;

readerMod = createReaderEngineModule({
  onProgressUpdated: () => {
    exploreMod?.renderContinueJourney();
    if (state.activeNav === "library") exploreMod?.renderLibrary();
  },
  onOpenTweetWithQuote: (quote) => tweetsMod?.openTweetComposer(quote)
});

podcastMod = createPodcastModule({
  openDetailView,
  onProgressChanged: () => exploreMod?.renderContinueJourney()
});

tweetsMod = createTweetsSocialModule({
  openDetailView,
  reloadTweets: () => loadTweetsFromCloud()
});

exploreMod = createExploreBooksModule({
  openDetailView,
  openReader: (book, opts) => readerMod.openReader(book, opts),
  openPodcastEpisode: (ep) => podcastMod.openEpisodeDetail(ep),
  openTweetComposer: (q) => tweetsMod.openTweetComposer(q),
  openReportModal: (p) => tweetsMod.openReportModal(p),
  renderPartnerTweetsHtml: (pid) => tweetsMod.renderPartnerTweetsHtml(pid),
  renderAuthorTweetsHtml: (name, aid) => tweetsMod.renderAuthorTweetsHtml(name, aid),
  renderBookTweetsHtml: (bid) => tweetsMod.renderBookTweetsHtml(bid)
});

curriculumMod = createCurriculumEduModule({
  openBookDetail: (id) => exploreMod.openBookDetail(id)
});

authMod = createAuthProfilesModule({
  onUserStateChanged: () => {
    renderCurrentActiveScreen();
    podcastMod.restoreActiveBubbleIfAny();
  },
  onProfileChanged: () => {
    renderCurrentActiveScreen();
    if (state.currentDetail?.type === "account") accountMod.openAccountSettingsPage();
  }
});

accountMod = createAccountVerifyModule({
  openDetailView,
  openProfileGate: () => authMod.openProfileGate(),
  openProfileEditor: (pid) => authMod.openProfileEditor(pid),
  selectProfile: (pid) => authMod.selectProfile(pid),
  openPinPrompt: (opts) => authMod.openPinPrompt(opts),
  hasMainPin: () => authMod.hasMainPin(),
  removeRegisteredDevice: (devId) => authMod.removeRegisteredDevice(devId),
  triggerGoogleSignIn: () => authMod.triggerGoogleSignIn(),
  logoutUser: () => authMod.logoutUser(),
  syncBottomNavVisibility: () => authMod.syncBottomNavVisibility(),
  reloadUserAfterCoupon: () => authMod.syncUserData(state.user),
  openDevelopersPage: () => exploreMod.openDevelopersPage(),
  openTweetComposer: (q) => tweetsMod.openTweetComposer(q),
  shareSmartLink,
  onNavPrefsChanged: () => {
    if (state.prefs?.offlineOnlyMode && state.activeNav === "explore") {
      switchMainNav("library");
    }
  }
});

function renderCurrentActiveScreen() {
  if (state.currentDetail) {
    const m = state.currentDetail;
    state.currentDetail = null;
    if (m.type === "book" && m.id) return exploreMod.openBookDetail(m.id);
    if (m.type === "partner" && m.id) return exploreMod.openPartnerDetail(m.id);
    if (m.type === "author" && m.id) return exploreMod.openAuthorDetail(m.id);
    if (m.type === "account") return accountMod.openAccountSettingsPage();
    state.currentDetail = m;
    return;
  }

  if (state.activeNav === "explore") {
    exploreMod.renderExplore();
    tweetsMod.renderFeed();
  } else if (state.activeNav === "library") {
    exploreMod.renderLibrary();
  } else if (state.activeNav === "podcasts") {
    podcastMod.renderPodcastsTab();
  } else if (state.activeNav === "curriculum") {
    curriculumMod.render();
  }
}

/* ==========================================================================
   3. الاحتكام الكامل لهوية ودرجة شفافية لوحة التحكم (glassAlpha + الشعار المفرغ)
   ========================================================================== */

function applyDynamicBranding(s = {}) {
  const appName = s.appName || "ص";
  if (s.tagline) document.title = `${appName} | ${s.tagline}`;

  const logoSlot = $("brand-logo-slot");
  const titleEl = $("brand-title-text");
  if (logoSlot && s.logoUrl) {
    // عرض الشعار المرفوع بأبعاده الطبيعية وشفافيته كما هو دون قصّه داخل دائرة
    logoSlot.innerHTML = `<img src="${escapeHtml(s.logoUrl)}" alt="${escapeHtml(appName)}">`;
    if (titleEl) titleEl.classList.add("hidden");
  } else if (titleEl) {
    titleEl.textContent = appName;
    titleEl.classList.remove("hidden");
  }

  if (s.iconUrl && $("dynamic-favicon")) {
    $("dynamic-favicon").href = s.iconUrl;
  }

  const t = s.theme;
  if (t && typeof t === "object") {
    const root = document.documentElement.style;
    if (t.brand) root.setProperty("--brand", t.brand);
    if (t.accent) root.setProperty("--accent", t.accent);
    if (t.ink && !document.body.classList.contains("app-dark")) root.setProperty("--ink-primary", t.ink);
    if (t.inkSec && !document.body.classList.contains("app-dark")) root.setProperty("--ink-secondary", t.inkSec);
    if (t.bg && !document.body.classList.contains("app-dark")) root.setProperty("--bg-ivory", t.bg);
    if (t.bgAlt && !document.body.classList.contains("app-dark")) root.setProperty("--bg-parchment", t.bgAlt);
    if (t.orb1) root.setProperty("--orb-1", t.orb1);
    if (t.orb2) root.setProperty("--orb-2", t.orb2);
    if (t.orb3) root.setProperty("--orb-3", t.orb3);

    // ربط درجة الزجاجية والشفافية مباشرة بحقل لوحة التحكم (40% - 90%)
    if (t.glassAlpha !== undefined && t.glassAlpha !== null) {
      const alpha = Math.min(0.92, Math.max(0.36, Number(t.glassAlpha) / 100));
      root.setProperty("--glass-alpha", String(alpha.toFixed(2)));
      root.setProperty("--glass-strong-alpha", String(Math.min(0.95, alpha + 0.18).toFixed(2)));
      root.setProperty("--glass-inset-alpha", String(Math.max(0.28, alpha - 0.14).toFixed(2)));
    }
    document.body.classList.toggle("no-ambient-anim", t.animatedBg === false);
  }

  const remoteCode = Number(s.latestVersionCode) || 0;
  if (state.isNative && remoteCode > APP_VERSION_CODE && (s.appDownloadUrl || s.apkUrl)) {
    showToast(
      `يتوفر تحديث جديد (${s.latestVersionName || remoteCode})`,
      s.releaseNotes || "افتح صفحة الحساب لتحميل أحدث إصدار.",
      "info",
      6000
    );
  }
}

/* ==========================================================================
   4. تحميل بيانات الكتالوج والتغريدات (بدون orderBy الصارم لمنع إخفاء كتب API)
   ========================================================================== */

async function loadTweetsFromCloud() {
  try {
    const snap = await getDocs(collection(db, "tweets"));
    state.tweets = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
      .slice(0, 120);
  } catch {
    state.tweets = [];
  }
}

async function loadPublicCatalog() {
  const [appSnap, partnersSnap, booksSnap, authorsSnap, notifsSnap] = await Promise.all([
    getDoc(doc(db, "settings", "app")).catch(() => null),
    getDocs(collection(db, "partners")).catch(() => null),
    getDocs(collection(db, "books")).catch(() => null),
    getDocs(collection(db, "authors")).catch(() => null),
    getDocs(query(collection(db, "notifications"), orderBy("createdAt", "desc"), limit(20))).catch(() => null),
    loadTweetsFromCloud(),
    SaadDownloader.refreshOfflineIndex()
  ]);

  state.appSettings = appSnap?.exists() ? appSnap.data() : {};
  state.partners = partnersSnap
    ? partnersSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.trashed !== true)
    : [];
  state.books = booksSnap
    ? booksSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((b) => b.trashed !== true)
        .sort((a, b) => toMs(b.createdAt || b.updatedAt) - toMs(a.createdAt || a.updatedAt))
    : [];
  state.authors = authorsSnap
    ? authorsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    : [];
  state.notifications = notifsSnap
    ? notifsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    : [];

  applyDynamicBranding(state.appSettings);
  authMod.syncBottomNavVisibility();
  if (state.prefs?.offlineOnlyMode) switchMainNav("library");
  else renderCurrentActiveScreen();
  podcastMod.restoreActiveBubbleIfAny();

  const lastSeenNotif = Number(localStorage.getItem("saad_last_seen_notif_ms") || 0);
  const newestNotifMs = toMs(state.notifications[0]?.createdAt);
  if (newestNotifMs > lastSeenNotif) $("notif-dot")?.classList.remove("hidden");

  handleDeepLinksFromUrl();
}

/* ==========================================================================
   5. البحث الذكي الشامل مع سجل آخر البحوث + الإشعارات والروابط العميقة
   ========================================================================== */

function getSearchHistory() {
  try { return JSON.parse(localStorage.getItem(SEARCH_HIST_KEY) || "[]"); } catch { return []; }
}

function pushSearchHistory(term) {
  const clean = String(term || "").trim();
  if (clean.length < 2) return;
  const next = [clean, ...getSearchHistory().filter((x) => x !== clean)].slice(0, 6);
  localStorage.setItem(SEARCH_HIST_KEY, JSON.stringify(next));
}

function renderSearchHistoryChips() {
  const bar = $("global-search-history");
  if (!bar) return;
  const hist = getSearchHistory();
  if (!hist.length) {
    bar.classList.add("hidden");
    return;
  }
  bar.innerHTML = hist.map((h) => `<button type="button" class="pill-chip" data-fill-search="${escapeHtml(h)}">${escapeHtml(h)}</button>`).join("");
  bar.classList.remove("hidden");
}

function runGlobalSearch(rawQuery) {
  const box = $("global-search-results");
  if (!box) return;
  const clean = String(rawQuery || "").trim();
  if (clean.length < 2) {
    renderSearchHistoryChips();
    box.innerHTML = `<p class="field-hint" style="text-align:center;padding:12px;">اكتب حرفين على الأقل للبحث الذكي في الكتب والمؤلفين ودور النشر والتغريدات.</p>`;
    return;
  }

  const books = smartFilterAndSort(
    state.books.filter((b) => b.published !== false && !b.isCurriculum),
    clean,
    (b) => `${b.title} ${b.authorName || ""} ${b.category || ""} ${b.summary || ""}`
  ).slice(0, 7);

  const partners = smartFilterAndSort(
    state.partners.filter((p) => p.type !== "curriculum" && p.status !== "suspended"),
    clean,
    (p) => `${p.name} ${p.bio || ""}`
  ).slice(0, 4);

  const authors = smartFilterAndSort(
    state.authors,
    clean,
    (a) => `${a.name} ${a.bio || ""}`
  ).slice(0, 4);

  const tweets = smartFilterAndSort(
    state.tweets.filter((t) => !t.hidden && !t.hiddenByAutoMod),
    clean,
    (t) => `${t.text || ""} ${t.authorName || ""}`
  ).slice(0, 4);

  const items = [];
  books.forEach((b) => items.push(`
    <button type="button" class="episode-row glass-inset" style="width:100%;text-align:right;" data-search-pick="book" data-pick-id="${escapeHtml(b.id)}">
      ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" style="width:36px;height:52px;border-radius:6px;object-fit:cover;flex-shrink:0;" alt="">` : `<span class="ms-icon" style="color:var(--brand);">menu_book</span>`}
      <div style="flex:1;min-width:0;">
        <strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(b.title)}</strong>
        <span class="field-hint">${escapeHtml(b.authorName || "")}</span>
      </div>
      <span class="pill-tag pill-neutral">كتاب</span>
    </button>`));

  partners.forEach((p) => items.push(`
    <button type="button" class="episode-row glass-inset" style="width:100%;text-align:right;" data-search-pick="partner" data-pick-id="${escapeHtml(p.id)}">
      <span class="ms-icon" style="color:var(--accent);">storefront</span>
      <div style="flex:1;min-width:0;">
        <strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(p.name)}</strong>
        <span class="field-hint">دار نشر / مكتبة</span>
      </div>
      <span class="pill-tag pill-accent">شريك</span>
    </button>`));

  authors.forEach((a) => items.push(`
    <button type="button" class="episode-row glass-inset" style="width:100%;text-align:right;" data-search-pick="author" data-pick-id="${escapeHtml(a.name)}">
      <span class="ms-icon" style="color:var(--info);">history_edu</span>
      <div style="flex:1;min-width:0;">
        <strong class="safe-text" style="display:block;font-size:0.86rem;">${escapeHtml(a.name)}</strong>
        <span class="field-hint">مؤلف</span>
      </div>
      <span class="pill-tag pill-info">مؤلف</span>
    </button>`));

  tweets.forEach((t) => items.push(`
    <button type="button" class="episode-row glass-inset" style="width:100%;text-align:right;" data-search-pick="tweet" data-pick-id="${escapeHtml(t.id)}">
      <span class="ms-icon" style="color:var(--brand);">forum</span>
      <div style="flex:1;min-width:0;">
        <strong class="safe-text" style="display:block;font-size:0.84rem;">${escapeHtml(t.authorName || "")}</strong>
        <span class="field-hint safe-text">${escapeHtml(String(t.text || "").slice(0, 90))}</span>
      </div>
      <span class="pill-tag pill-neutral">تغريدة</span>
    </button>`));

  box.innerHTML = items.length
    ? items.join("")
    : `<div class="empty-state">لا توجد نتائج مطابقة لـ «${escapeHtml(clean)}».</div>`;
}

function openNotificationsModal() {
  localStorage.setItem("saad_last_seen_notif_ms", String(Date.now()));
  $("notif-dot")?.classList.add("hidden");

  const listEl = $("notifs-modal-list");
  if (!listEl) return;
  if (!state.notifications.length) {
    listEl.innerHTML = `<div class="empty-state">لا توجد إشعارات جديدة حالياً.</div>`;
  } else {
    listEl.innerHTML = state.notifications.map((n) => `
      <div class="glass-inset" style="padding:11px 13px;cursor:pointer;" data-notif-open-type="${escapeHtml(n.openType || "app")}" data-notif-open-id="${escapeHtml(n.openId || "")}">
        <div class="inline-actions" style="justify-content:space-between;margin-bottom:3px;">
          <strong style="font-size:0.86rem;">${escapeHtml(n.title || "تنبيه")}</strong>
          <span class="field-hint">${formatRelativeTime(n.createdAt)}</span>
        </div>
        <p class="field-hint safe-text">${escapeHtml(n.body || "")}</p>
      </div>`).join("");
  }
  openModal("modal-notifs");
}

function openTargetByType(type, id) {
  if (!type || type === "app") return switchMainNav("explore");
  if (type === "book" && id) return exploreMod.openBookDetail(id);
  if (type === "partner" && id) return exploreMod.openPartnerDetail(id);
  if (type === "author" && id) return exploreMod.openAuthorDetail(id);
  if (type === "tweet" && id) return tweetsMod.openTweetDetail(id);
  if (type === "podcasts" || type === "podcast") {
    if (id && id.startsWith("http")) return podcastMod.openShowDetail({ feedUrl: id, title: "بودكاست" });
    return switchMainNav("podcasts");
  }
  if (type === "partners-policy") return accountMod.openPartnersPolicyView();
  if (type === "developers") return exploreMod.openDevelopersPage();
  if (type === "update" && (state.appSettings?.appDownloadUrl || state.appSettings?.apkUrl)) {
    window.open(state.appSettings.appDownloadUrl || state.appSettings.apkUrl, "_blank", "noopener");
  }
}

function handleDeepLinksFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const openType = params.get("openType") || params.get("type") || "";
  const openId = params.get("openId") || params.get("id") || "";
  if (openType) return openTargetByType(openType, openId);
  if (/\/developers\/?$/i.test(window.location.pathname) || window.location.hash === "#developers") {
    exploreMod.openDevelopersPage();
  }
}

/* ==========================================================================
   6. ربط الأحداث العامة والمفوّض الموحّد
   ========================================================================== */

function bindGlobalEvents() {
  if (localStorage.getItem("saad_dark_v5") === "1") {
    document.body.classList.add("app-dark");
  }

  $("btn-brand-home")?.addEventListener("click", () => switchMainNav("explore"));
  $("btn-open-account")?.addEventListener("click", () => accountMod.openAccountSettingsPage());
  $("btn-detail-back")?.addEventListener("click", goBackFromDetail);

  $$(".bnav-btn[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => switchMainNav(btn.dataset.nav));
  });

  $$("[data-explore-sub]").forEach((btn) => {
    btn.addEventListener("click", () => switchExploreSub(btn.dataset.exploreSub));
  });

  $("btn-open-search")?.addEventListener("click", () => {
    openModal("modal-search");
    renderSearchHistoryChips();
    setTimeout(() => $("global-search-input")?.focus(), 80);
  });
  $("global-search-input")?.addEventListener("input", (e) => runGlobalSearch(e.target.value));
  $("global-search-history")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-fill-search]");
    if (!chip) return;
    $("global-search-input").value = chip.dataset.fillSearch;
    runGlobalSearch(chip.dataset.fillSearch);
  });
  $("global-search-results")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-search-pick]");
    if (!btn) return;
    pushSearchHistory($("global-search-input")?.value || "");
    closeAllModals();
    openTargetByType(btn.dataset.searchPick, btn.dataset.pickId);
  });

  $("btn-open-notifs")?.addEventListener("click", openNotificationsModal);
  $("notifs-modal-list")?.addEventListener("click", (e) => {
    const row = e.target.closest("[data-notif-open-type]");
    if (!row) return;
    closeAllModals();
    openTargetByType(row.dataset.notifOpenType, row.dataset.notifOpenId);
  });

  $$(".modal-close").forEach((b) => b.addEventListener("click", closeAllModals));
  $("modal-backdrop")?.addEventListener("click", (e) => { if (e.target === $("modal-backdrop")) closeAllModals(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAllModals(); });

  bindQuoteCardModalEvents();
  authMod.bind();
  exploreMod.bind();
  tweetsMod.bind();
  readerMod.bind();
  podcastMod.bind();
  curriculumMod.bind();
  accountMod.bind();

  document.addEventListener("click", async (e) => {
    const el = e.target.closest(
      "[data-seal-type],[data-share-link],[data-open-book],[data-open-partner],[data-open-author],[data-open-developers],[data-resume-journey-ep],[data-read-now],[data-download-book],[data-del-local-book],[data-rate-book],[data-toggle-follow-partner],[data-toggle-follow-author],[data-subscribe-partner],[data-copy-quote],[data-card-quote-id],[data-tweet-quote],[data-del-quote],[data-repost-comment-text],[data-report-target],[data-like-tweet],[data-open-tweet],[data-quote-tweet],[data-repost-reply-text],[data-card-tweet-id],[data-save-tweet-quote],[data-del-my-tweet],[data-open-pod-feed],[data-open-episode-id],[data-play-episode-id],[data-open-recent-ep],[data-play-recent-ep],[data-open-new-ep],[data-play-new-ep],[data-open-offline-ep],[data-play-offline-ep],[data-del-offline-ep]"
    );
    if (!el) return;

    if (el.dataset.sealType) {
      e.stopPropagation();
      openSealInfoModal(el.dataset.sealType, el.dataset.sealDate || "");
      return;
    }
    if (el.dataset.shareLink) {
      e.stopPropagation();
      await shareSmartLink(el.dataset.shareLink);
      return;
    }

    if (await exploreMod.handleDelegatedClick(el)) return;
    if (await tweetsMod.handleDelegatedClick(el)) return;
    if (await podcastMod.handleDelegatedClick(el)) return;
  });

  window.addEventListener("saad-open-target", (e) => {
    const d = e.detail || {};
    if (d.openType) openTargetByType(d.openType, d.openId || "");
  });
}

if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

bindGlobalEvents();
loadPublicCatalog();
getRedirectResult(auth).catch(() => {});
onAuthStateChanged(auth, (user) => authMod.syncUserData(user));
