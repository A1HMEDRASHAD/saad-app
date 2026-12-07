/**
 * منصة «ص» الجامعة (saad-app) — المنسّق الرئيسي المعياري v5.0
 * يربط الوحدات المستقلة داخل مجلد js/، ويطبّق الهوية الزجاجية من السحابة،
 * ويدير التنقل، البحث الشامل، الإشعارات، الروابط العميقة، وتفويض الأحداث.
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
  normalizeNameKey,
  toMs,
  formatRelativeTime,
  getPartnerById,
  openModal,
  closeAllModals,
  openSealInfoModal,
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

/* ==========================================================================
   1. إدارة التنقل بين الشاشات ومكدّس الصفحات الفرعية
   ========================================================================== */

function switchMainNav(tabName) {
  state.activeNav = tabName;
  state.navStack = [];
  state.currentDetail = null;

  $$(".bnav-btn[data-nav]").forEach((b) => b.classList.toggle("active", b.dataset.nav === tabName));
  $$(".view-section").forEach((s) => s.classList.toggle("active", s.id === `view-${tabName}`));
  window.scrollTo({ top: 0, behavior: "instant" });

  if (tabName === "explore") {
    if (state.exploreSub === "tweets") tweetsMod.renderFeed();
    else exploreMod.renderExplore();
  } else if (tabName === "library") {
    exploreMod.renderLibrary();
  } else if (tabName === "podcasts") {
    podcastMod.renderPodcastsTab();
  } else if (tabName === "curriculum") {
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
    // إعادة فتح الصفحة السابقة بديناميكيتها الكاملة إن أمكن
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

/* ==========================================================================
   2. تهيئة الوحدات الثمانية وربطها ببعضها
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
  openBookDetail: (id) => exploreMod?.openBookDetail(id),
  openPartnerDetail: (id) => exploreMod?.openPartnerDetail(id),
  openAuthorDetail: (name) => exploreMod?.openAuthorDetail(name),
  reloadTweets: () => loadTweetsFromCloud()
});

exploreMod = createExploreBooksModule({
  openDetailView,
  openReader: (book, opts) => readerMod.openReader(book, opts),
  openPodcastEpisode: (ep) => podcastMod.openEpisodeDetail(ep),
  openTweetComposer: (q) => tweetsMod.openTweetComposer(q),
  openReportModal: (p) => tweetsMod.openReportModal(p),
  renderPartnerTweetsHtml: (pid) => tweetsMod.renderPartnerTweetsHtml(pid),
  renderAuthorTweetsHtml: (name, aid) => tweetsMod.renderAuthorTweetsHtml(name, aid)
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
  triggerGoogleSignIn: () => authMod.triggerGoogleSignIn(),
  logoutUser: () => authMod.logoutUser(),
  syncCurriculumNavVisibility: () => authMod.syncCurriculumNavVisibility(),
  reloadUserAfterCoupon: () => authMod.syncUserData(state.user),
  openDevelopersPage: () => exploreMod.openDevelopersPage()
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
   3. تطبيق الهوية الزجاجية والألوان والشعار من إعدادات المنصة
   ========================================================================== */

function applyDynamicBranding(s = {}) {
  const appName = s.appName || "ص";
  if ($("brand-title-text")) $("brand-title-text").textContent = appName;
  if (s.tagline) document.title = `${appName} | ${s.tagline}`;

  const logoSlot = $("brand-logo-slot");
  if (logoSlot && s.logoUrl) {
    logoSlot.innerHTML = `<img src="${escapeHtml(s.logoUrl)}" alt="${escapeHtml(appName)}">`;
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
    document.body.classList.toggle("no-ambient-anim", t.animatedBg === false);
  }

  // إشعار التحديث الذاتي داخل تطبيق الأندرويد إذا توفر إصدار أحدث
  const remoteCode = Number(s.latestVersionCode) || 0;
  if (state.isNative && remoteCode > APP_VERSION_CODE && (s.appDownloadUrl || s.apkUrl)) {
    showToast(
      `يتوفر تحديث جديد (${s.latestVersionName || remoteCode})`,
      s.releaseNotes || "افتح صفحة الحساب أو الإشعارات لتحميل أحدث إصدار.",
      "info",
      6000
    );
  }
}

/* ==========================================================================
   4. تحميل بيانات الكتالوج العام والتغريدات والإشعارات بالتوازي
   ========================================================================== */

async function loadTweetsFromCloud() {
  try {
    const snap = await getDocs(query(collection(db, "tweets"), orderBy("createdAt", "desc"), limit(80)));
    state.tweets = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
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
    ? booksSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((b) => b.trashed !== true)
    : [];
  state.authors = authorsSnap
    ? authorsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    : [];
  state.notifications = notifsSnap
    ? notifsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    : [];

  applyDynamicBranding(state.appSettings);
  authMod.syncCurriculumNavVisibility();
  renderCurrentActiveScreen();
  podcastMod.restoreActiveBubbleIfAny();

  // إضاءة نقطة الجرس إن وُجد إشعار أحدث من آخر زيارة
  const lastSeenNotif = Number(localStorage.getItem("saad_last_seen_notif_ms") || 0);
  const newestNotifMs = toMs(state.notifications[0]?.createdAt);
  if (newestNotifMs > lastSeenNotif) $("notif-dot")?.classList.remove("hidden");

  handleDeepLinksFromUrl();
}

/* ==========================================================================
   5. البحث الشامل، نافذة الإشعارات، والروابط العميقة (Deep Links)
   ========================================================================== */

function runGlobalSearch(rawQuery) {
  const box = $("global-search-results");
  if (!box) return;
  const q = normalizeNameKey(rawQuery);
  if (!q || q.length < 2) {
    box.innerHTML = `<p class="field-hint" style="text-align:center;padding:12px;">اكتب حرفين على الأقل للبحث في الكتب والمؤلفين ودور النشر والتغريدات.</p>`;
    return;
  }

  const books = state.books
    .filter((b) => b.published !== false && !b.isCurriculum && normalizeNameKey(`${b.title} ${b.authorName} ${b.category}`).includes(q))
    .slice(0, 6);
  const partners = state.partners
    .filter((p) => p.type !== "curriculum" && p.status !== "suspended" && normalizeNameKey(`${p.name} ${p.bio}`).includes(q))
    .slice(0, 4);
  const authors = state.authors
    .filter((a) => normalizeNameKey(`${a.name} ${a.bio}`).includes(q))
    .slice(0, 4);
  const tweets = state.tweets
    .filter((t) => !t.hidden && !t.hiddenByAutoMod && normalizeNameKey(`${t.text} ${t.authorName}`).includes(q))
    .slice(0, 4);

  const items = [];
  books.forEach((b) => items.push(`
    <button type="button" class="episode-row glass-inset" style="width:100%;text-align:right;" data-search-pick="book" data-pick-id="${escapeHtml(b.id)}">
      <span class="ms-icon" style="color:var(--brand);">menu_book</span>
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

  box.innerHTML = items.length ? items.join("") : `<div class="empty-state">لا توجد نتائج مطابقة لبحثك.</div>`;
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
  if (openType) {
    openTargetByType(openType, openId);
    return;
  }
  if (/\/developers\/?$/i.test(window.location.pathname) || window.location.hash === "#developers") {
    exploreMod.openDevelopersPage();
  }
}

async function shareSmartLink(url) {
  if (!url) return;
  if (navigator.share) {
    try {
      await navigator.share({ title: state.appSettings?.appName || "منصة ص", url });
      return;
    } catch { /* fallback to clipboard */ }
  }
  copyText(url, "تم نسخ رابط المشاركة");
}

/* ==========================================================================
   6. ربط جميع الأحداث والمفوّض العام وتشغيل المنصة
   ========================================================================== */

function bindGlobalEvents() {
  // استعادة الوضع الليلي
  if (localStorage.getItem("saad_dark_v5") === "1") {
    document.body.classList.add("app-dark");
  }

  // الترويسة والشريط السفلي
  $("btn-brand-home")?.addEventListener("click", () => switchMainNav("explore"));
  $("btn-open-account")?.addEventListener("click", () => accountMod.openAccountSettingsPage());
  $("btn-detail-back")?.addEventListener("click", goBackFromDetail);

  $$(".bnav-btn[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => switchMainNav(btn.dataset.nav));
  });

  $$("[data-explore-sub]").forEach((btn) => {
    btn.addEventListener("click", () => switchExploreSub(btn.dataset.exploreSub));
  });

  // البحث والإشعارات والنوافذ
  $("btn-open-search")?.addEventListener("click", () => {
    openModal("modal-search");
    setTimeout(() => $("global-search-input")?.focus(), 80);
  });
  $("global-search-input")?.addEventListener("input", (e) => runGlobalSearch(e.target.value));
  $("global-search-results")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-search-pick]");
    if (!btn) return;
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

  // ربط أحداث الوحدات الثمانية
  authMod.bind();
  exploreMod.bind();
  tweetsMod.bind();
  readerMod.bind();
  podcastMod.bind();
  curriculumMod.bind();
  accountMod.bind();

  // تفويض النقرات الموحّد لكل العناصر الديناميكية
  document.addEventListener("click", async (e) => {
    const el = e.target.closest(
      "[data-seal-type],[data-share-link],[data-open-book],[data-open-partner],[data-open-author],[data-open-developers],[data-resume-journey-ep],[data-read-now],[data-download-book],[data-del-local-book],[data-rate-book],[data-toggle-follow-partner],[data-toggle-follow-author],[data-subscribe-partner],[data-copy-quote],[data-tweet-quote],[data-del-quote],[data-repost-comment-text],[data-report-target],[data-like-tweet],[data-open-tweet],[data-quote-tweet],[data-repost-reply-text],[data-save-tweet-quote],[data-del-my-tweet],[data-open-pod-feed],[data-open-episode-id],[data-play-episode-id],[data-open-new-ep],[data-play-new-ep],[data-open-offline-ep],[data-play-offline-ep],[data-del-offline-ep]"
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

  // استقبال فتح الإشعارات العميقة من تطبيق أندرويد الأصلي
  window.addEventListener("saad-open-target", (e) => {
    const d = e.detail || {};
    if (d.openType) openTargetByType(d.openType, d.openId || "");
  });
}

// تسجيل Service Worker لتحديث الذاكرة المؤقتة ومسح مخلفات الإصدارات السابقة
if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

bindGlobalEvents();
loadPublicCatalog();
getRedirectResult(auth).catch(() => {});
onAuthStateChanged(auth, (user) => authMod.syncUserData(user));
