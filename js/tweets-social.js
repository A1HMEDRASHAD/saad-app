/**
 * منصة «ص» الجامعة — وحدة التغريدات النصية، إعادة النشر، والبلاغات (js/tweets-social.js) v5.0
 * - تجربة نصية نقية بدون صور للمؤلفين ودور النشر والمكتبات والمؤسسات (ونخبة النقاد عند تفعيلها)
 * - محرر نصوص أدبي آمن (عنوان فرعي، خط عريض، مائل، اقتباس، فاصل زخرفي، ربط كتاب، حفظ مسودة تلقائي)
 * - حد أحرف أعلى للمشتركين (Pro: 2000 حرف مقابل 360 حرفاً)
 * - إعادة نشر تغريدة مع تعليق، إعادة نشر تعليق قارئ بأسلوب Threads، ونشر اقتباسات الكتب
 * - بلاغ واحد فريد لكل حساب مع إخفاء تلقائي عند تجاوز حد البلاغات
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
  state,
  $,
  $$,
  escapeHtml,
  normalizeNameKey,
  toMs,
  formatRelativeTime,
  getPartnerById,
  getActiveProfile,
  renderSealHtml,
  formatSafeTweetHtml,
  getPublicDomain,
  showToast,
  openModal,
  closeAllModals,
  requireAuth,
  withLock
} from "./core.js";

const DRAFT_KEY = "saad_tweet_draft_v5";

export function createTweetsSocialModule({
  openDetailView,
  openBookDetail,
  openPartnerDetail,
  openAuthorDetail,
  reloadTweets
}) {
  let activeQuotePayload = null;

  function canCurrentUserPost() {
    if (!state.user) return false;
    if (state.isAdmin) return true;
    if (toMs(state.userDoc?.restrictedUntil) > Date.now()) return false;
    if (state.userDoc?.canPost !== true) return false;
    // إذا كان من نخبة النقاد (شارة بنفسجية) ولم يكن مؤلفاً أو جهة، نحترم مفتاح الإدارة
    if (state.userDoc?.badgeType === "purple" && !state.userDoc?.linkedAuthorId && !state.userDoc?.linkedPartnerId) {
      return state.appSettings?.elitePostingEnabled === true;
    }
    return true;
  }

  function getMaxChars() {
    return (state.isPro || state.isAdmin) ? 2000 : 360;
  }

  function scoreTweet(t) {
    const ageHours = Math.max(1, (Date.now() - toMs(t.createdAt)) / 3600000);
    const isFollowed = (t.partnerId && state.followingPartners.has(t.partnerId))
      || (t.authorName && state.followingAuthors.has(normalizeNameKey(t.authorName)));
    const raw =
      (Number(t.likesCount) || 0) * 2 +
      (Number(t.repliesCount) || 0) * 3.5 +
      (Number(t.repostsCount) || 0) * 4 +
      (t.pinnedGlobal ? 600 : 0) +
      (isFollowed ? 30 : 0) + 10;
    return raw / Math.pow((ageHours + 6) / 6, 0.55);
  }

  function buildTweetCardHtml(t, compact = false) {
    const uid = state.user?.uid || "";
    const isLiked = uid && Array.isArray(t.likedBy) && t.likedBy.includes(uid);
    const canPost = canCurrentUserPost();
    const attachedBook = t.bookId ? state.books.find((b) => b.id === t.bookId) : null;
    const isOwner = uid && (t.uid === uid || state.isAdmin);
    const authorClickAttr = t.partnerId
      ? `data-open-partner="${escapeHtml(t.partnerId)}"`
      : `data-open-author="${escapeHtml(t.authorName || "")}"`;

    return `
      <article class="tweet-card glass-panel">
        <div class="tweet-head">
          <div class="tweet-avatar" ${authorClickAttr} style="cursor:pointer;">
            ${t.authorAvatarUrl
              ? `<img src="${escapeHtml(t.authorAvatarUrl)}" alt="">`
              : `<span>${escapeHtml((t.authorName || "ص").slice(0, 1))}</span>`}
          </div>
          <div class="tweet-author-col">
            <div class="tweet-author-line">
              <strong class="safe-text" ${authorClickAttr}>${escapeHtml(t.authorName || "كاتب")}</strong>
              ${renderSealHtml(t.badgeType || "blue")}
              ${t.pinnedGlobal ? `<span class="pill-tag pill-accent">مثبّت</span>` : ""}
            </div>
            <span class="tweet-time">${formatRelativeTime(t.createdAt)}</span>
          </div>
          ${isOwner ? `
            <button type="button" class="icon-btn icon-btn-sm" data-del-my-tweet="${escapeHtml(t.id)}" title="حذف التغريدة">
              <span class="ms-icon">delete</span>
            </button>` : ""}
        </div>

        <div class="tweet-body safe-text" data-open-tweet="${escapeHtml(t.id)}" style="cursor:pointer;">
          ${formatSafeTweetHtml(t.text)}
        </div>

        ${t.quoteText ? `
          <div class="quote-embed">
            <div class="inline-actions" style="gap:5px;margin-bottom:4px;">
              <span class="pill-tag pill-neutral">${t.quoteType === "comment" ? "إعادة نشر تعليق" : (t.quoteType === "highlight" ? "اقتباس من كتاب" : "إعادة نشر تغريدة")}</span>
              <strong>${escapeHtml(t.quoteAuthor || "")}</strong>
            </div>
            <div class="safe-text">${escapeHtml(t.quoteText)}</div>
          </div>` : ""}

        ${attachedBook ? `
          <div class="tweet-book-chip" data-open-book="${escapeHtml(attachedBook.id)}">
            ${attachedBook.coverUrl ? `<img src="${escapeHtml(attachedBook.coverUrl)}" alt="">` : ""}
            <div style="flex:1;min-width:0;">
              <strong class="safe-text" style="display:block;font-size:0.84rem;">${escapeHtml(attachedBook.title)}</strong>
              <span class="field-hint">${escapeHtml(attachedBook.authorName || "")}</span>
            </div>
            <span class="ms-icon" style="color:var(--brand);">arrow_back_ios</span>
          </div>` : ""}

        ${!compact ? `
          <div class="tweet-actions">
            <button type="button" class="tweet-act-btn ${isLiked ? "liked" : ""}" data-like-tweet="${escapeHtml(t.id)}">
              <span class="ms-icon">favorite</span>
              <span>${Number(t.likesCount) || 0}</span>
            </button>
            <button type="button" class="tweet-act-btn" data-open-tweet="${escapeHtml(t.id)}">
              <span class="ms-icon">chat_bubble_outline</span>
              <span>${Number(t.repliesCount) || 0}</span>
            </button>
            ${canPost ? `
              <button type="button" class="tweet-act-btn" data-quote-tweet="${escapeHtml(t.id)}">
                <span class="ms-icon">repeat</span>
                <span>${Number(t.repostsCount) || 0}</span>
              </button>` : `
              <span class="tweet-act-btn" style="pointer-events:none;opacity:0.65;">
                <span class="ms-icon">repeat</span>
                <span>${Number(t.repostsCount) || 0}</span>
              </span>`}
            <button type="button" class="tweet-act-btn" data-save-tweet-quote="${escapeHtml(t.id)}" title="حفظ في اقتباساتي">
              <span class="ms-icon">bookmark_add</span>
            </button>
            <button type="button" class="tweet-act-btn" data-share-link="${escapeHtml(`${getPublicDomain()}/?openType=tweet&openId=${encodeURIComponent(t.id)}`)}" title="مشاركة">
              <span class="ms-icon">share</span>
            </button>
            <button type="button" class="tweet-act-btn" data-report-target="tweet" data-report-id="${escapeHtml(t.id)}" data-report-uid="${escapeHtml(t.uid || "")}" data-report-author="${escapeHtml(t.authorName || "")}" data-report-excerpt="${escapeHtml(String(t.text || "").slice(0, 120))}" title="إبلاغ">
              <span class="ms-icon">flag</span>
            </button>
          </div>` : ""}
      </article>`;
  }

  function renderFeed() {
    const composerBtn = $("btn-open-tweet-composer");
    if (composerBtn) composerBtn.classList.toggle("hidden", !canCurrentUserPost());

    $$("#tweets-filter-chips [data-tfilter]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tfilter === state.tweetFilter);
    });

    const listEl = $("tweets-feed-list");
    if (!listEl) return;

    let visible = state.tweets.filter((t) => !t.hidden && !t.hiddenByAutoMod);
    if (state.tweetFilter === "following") {
      visible = visible.filter((t) =>
        (t.partnerId && state.followingPartners.has(t.partnerId)) ||
        (t.authorName && state.followingAuthors.has(normalizeNameKey(t.authorName)))
      );
    }

    if (state.tweetFilter === "latest") {
      visible.sort((a, b) => (b.pinnedGlobal ? 1 : 0) - (a.pinnedGlobal ? 1 : 0) || (toMs(b.createdAt) - toMs(a.createdAt)));
    } else {
      visible.sort((a, b) => scoreTweet(b) - scoreTweet(a));
    }

    listEl.innerHTML = visible.length
      ? visible.map((t) => buildTweetCardHtml(t, false)).join("")
      : `<div class="empty-state">${state.tweetFilter === "following" ? "تابع مؤلفين ودور نشر لتظهر تغريداتهم وتصريحاتهم هنا." : "لا توجد تغريدات منشورة بعد."}</div>`;
  }

  function renderPartnerTweetsHtml(partnerId) {
    const list = state.tweets.filter((t) => !t.hidden && !t.hiddenByAutoMod && t.partnerId === partnerId).slice(0, 6);
    return list.map((t) => buildTweetCardHtml(t, false)).join("");
  }

  function renderAuthorTweetsHtml(authorName, authorId = "") {
    const key = normalizeNameKey(authorName);
    const list = state.tweets.filter((t) =>
      !t.hidden && !t.hiddenByAutoMod && ((authorId && t.authorId === authorId) || normalizeNameKey(t.authorName) === key)
    ).slice(0, 6);
    return list.map((t) => buildTweetCardHtml(t, false)).join("");
  }

  /* ==========================================================================
     محرر التغريدات الأدبي + حفظ المسودة التلقائي
     ========================================================================== */

  function updateCharCounter() {
    const ta = $("tc-textarea");
    const counter = $("tc-char-counter");
    if (!ta || !counter) return;
    const max = getMaxChars();
    const len = ta.value.length;
    counter.textContent = `${len} / ${max}`;
    counter.classList.toggle("over", len > max);
    localStorage.setItem(DRAFT_KEY, ta.value);
  }

  function openTweetComposer(quotePayload = null) {
    if (!requireAuth("سجّل دخولك أولاً.")) return;
    if (!canCurrentUserPost()) {
      return showToast("النشر مخصص للمؤلفين والجهات الموثّقة", "يمكنك التفاعل بالتعليق وحفظ الاقتباسات، أو طلب التوثيق من صفحة حسابك.", "info", 4200);
    }

    activeQuotePayload = quotePayload;
    $("tweet-composer-title").textContent = quotePayload ? "إعادة نشر مع تعليق" : "تغريدة جديدة";
    $("tc-quote-type").value = quotePayload?.quoteType || "";
    $("tc-quote-id").value = quotePayload?.quoteId || "";

    const preview = $("tc-quote-preview");
    if (quotePayload?.quoteText) {
      preview.innerHTML = `<strong>${escapeHtml(quotePayload.quoteAuthor || "")}</strong><div style="margin-top:4px;">${escapeHtml(quotePayload.quoteText)}</div>`;
      preview.classList.remove("hidden");
    } else {
      preview.innerHTML = "";
      preview.classList.add("hidden");
    }

    // تعبئة قائمة الكتب للربط الاختياري
    const sel = $("tc-book-select");
    if (sel) {
      const myPartnerId = state.userDoc?.linkedPartnerId || "";
      const myAuthorKey = normalizeNameKey(state.userDoc?.linkedAuthorName || "");
      const relevant = state.books.filter((b) =>
        b.published !== false && (!myPartnerId && !myAuthorKey ? true : (b.partnerId === myPartnerId || normalizeNameKey(b.authorName) === myAuthorKey || state.isAdmin))
      );
      const list = relevant.length ? relevant : state.books.filter((b) => b.published !== false).slice(0, 40);
      sel.innerHTML = `<option value="">بدون كتاب مرفق</option>` +
        list.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)} — ${escapeHtml(b.authorName || "")}</option>`).join("");
      sel.value = quotePayload?.bookId || "";
    }

    const ta = $("tc-textarea");
    if (ta) {
      ta.value = quotePayload ? "" : (localStorage.getItem(DRAFT_KEY) || "");
      updateCharCounter();
    }
    openModal("modal-tweet-composer");
  }

  function insertFormatting(fmt) {
    const ta = $("tc-textarea");
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const sel = ta.value.slice(start, end) || "نص";
    let rep = sel;
    if (fmt === "heading") rep = `\n## ${sel}\n`;
    else if (fmt === "bold") rep = `**${sel}**`;
    else if (fmt === "italic") rep = `_${sel}_`;
    else if (fmt === "quote") rep = `\n> ${sel}\n`;
    else if (fmt === "divider") rep = `\n---\n`;

    ta.setRangeText(rep, start, end, "end");
    ta.focus();
    updateCharCounter();
  }

  async function submitTweetForm(e) {
    e.preventDefault();
    const btn = $("btn-submit-tweet");
    const ta = $("tc-textarea");
    const text = ta.value.trim();
    const max = getMaxChars();

    if (!text) return showToast("اكتب نص التغريدة أولاً", "", "warning");
    if (text.length > max) {
      return showToast(`تجاوزت الحد المسموح (${max} حرف)`, state.isPro ? "" : "الاشتراك يرفع الحد إلى 2000 حرف.", "warning");
    }

    await withLock("submit_tweet", btn, async () => {
      const partnerId = state.userDoc?.linkedPartnerId || "";
      const partner = partnerId ? getPartnerById(partnerId) : null;
      const authorId = state.userDoc?.linkedAuthorId || "";
      const authorName = partner?.name || state.userDoc?.linkedAuthorName || getActiveProfile().name || state.user.displayName || "ناشر";
      const badgeType = partner?.badgeType || state.userDoc?.badgeType || (state.isAdmin ? "gold" : "blue");

      await addDoc(collection(db, "tweets"), {
        uid: state.user.uid,
        authorName,
        authorId,
        partnerId,
        authorAvatarUrl: partner?.logoUrl || "",
        badgeType,
        text,
        bookId: $("tc-book-select")?.value || "",
        quoteType: activeQuotePayload?.quoteType || "",
        quoteId: activeQuotePayload?.quoteId || "",
        quoteText: activeQuotePayload?.quoteText || "",
        quoteAuthor: activeQuotePayload?.quoteAuthor || "",
        likesCount: 0,
        likedBy: [],
        repliesCount: 0,
        repostsCount: 0,
        reportsCount: 0,
        pinnedGlobal: false,
        hidden: false,
        hiddenByAutoMod: false,
        createdAt: serverTimestamp()
      });

      if (activeQuotePayload?.quoteType === "tweet" && activeQuotePayload.quoteId) {
        await updateDoc(doc(db, "tweets", activeQuotePayload.quoteId), { repostsCount: increment(1) }).catch(() => {});
      }

      ta.value = "";
      localStorage.removeItem(DRAFT_KEY);
      activeQuotePayload = null;
      closeAllModals();
      await reloadTweets?.();
      renderFeed();
      showToast("تم نشر التغريدة بنجاح", "", "success");
    });
  }

  /* ==========================================================================
     تفاصيل التغريدة والردود + نظام الإبلاغ الفريد
     ========================================================================== */

  async function openTweetDetail(tweetId) {
    const t = state.tweets.find((x) => x.id === tweetId);
    if (!t) return;

    const html = `
      ${buildTweetCardHtml(t, false)}
      <div class="detail-card glass-panel" style="margin-top:12px;">
        <div class="section-head"><h3>الردود والمناقشة</h3></div>
        <form id="form-tweet-reply" class="form-stack" style="margin-bottom:14px;">
          <textarea id="input-tweet-reply" class="input textarea" rows="2" placeholder="أضف ردك بأدب ووضوح..." required></textarea>
          <div class="inline-actions" style="justify-content:flex-end;">
            <button type="submit" id="btn-submit-tweet-reply" class="btn btn-primary btn-sm">نشر الرد</button>
          </div>
        </form>
        <div id="tweet-replies-list" class="stack-list"><p class="field-hint">جاري تحميل الردود...</p></div>
      </div>`;

    openDetailView({ title: `تغريدة ${t.authorName || ""}`, bodyHtml: html, meta: { type: "tweet", id: t.id } });
    loadTweetReplies(t);

    $("form-tweet-reply")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireAuth("سجّل دخولك للرد على التغريدات.")) return;
      if (toMs(state.userDoc?.restrictedUntil) > Date.now()) {
        return showToast("التعليق مقيّد مؤقتاً على حسابك", "", "warning");
      }
      const btn = $("btn-submit-tweet-reply");
      const input = $("input-tweet-reply");
      const text = input.value.trim();
      if (!text) return;

      await withLock(`reply_${t.id}`, btn, async () => {
        input.value = "";
        await addDoc(collection(db, "tweets", t.id, "replies"), {
          uid: state.user.uid,
          userName: getActiveProfile().name || state.user.displayName || "قارئ",
          badgeType: state.userDoc?.verified ? (state.userDoc.badgeType || "") : "",
          text,
          createdAt: serverTimestamp()
        });
        await updateDoc(doc(db, "tweets", t.id), { repliesCount: increment(1) }).catch(() => {});
        t.repliesCount = (Number(t.repliesCount) || 0) + 1;
        await loadTweetReplies(t);
      });
    });
  }

  async function loadTweetReplies(t) {
    const listEl = $("tweet-replies-list");
    if (!listEl) return;
    try {
      const snap = await getDocs(query(collection(db, "tweets", t.id, "replies"), orderBy("createdAt", "desc"), limit(50)));
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!list.length) {
        listEl.innerHTML = `<div class="empty-state">لا توجد ردود بعد.</div>`;
        return;
      }
      const canRepostReply = canCurrentUserPost() && (state.isPro || state.isAdmin);
      listEl.innerHTML = list.map((r) => `
        <article class="glass-inset" style="padding:11px 13px;">
          <div class="inline-actions" style="justify-content:space-between;margin-bottom:4px;">
            <div class="inline-actions" style="gap:5px;">
              <strong style="font-size:0.85rem;">${escapeHtml(r.userName || "قارئ")}</strong>
              ${r.badgeType ? renderSealHtml(r.badgeType) : ""}
            </div>
            <span class="field-hint">${formatRelativeTime(r.createdAt)}</span>
          </div>
          <p style="margin:0 0 6px;font-size:0.87rem;line-height:1.65;white-space:pre-wrap;">${escapeHtml(r.text)}</p>
          ${canRepostReply ? `
            <div class="inline-actions" style="justify-content:flex-end;">
              <button type="button" class="btn btn-ghost btn-xs" data-repost-reply-text="${escapeHtml(r.text)}" data-repost-reply-author="${escapeHtml(r.userName || "قارئ")}">
                <span class="ms-icon">repeat</span><span>إعادة نشر هذا الرد</span>
              </button>
            </div>` : ""}
        </article>`).join("");
    } catch {
      listEl.innerHTML = `<p class="field-hint">تعذّر تحميل الردود.</p>`;
    }
  }

  function openReportModal({ type, id, uid = "", author = "", excerpt = "" }) {
    if (!requireAuth("سجّل دخولك لتقديم بلاغ رقابي.")) return;
    $("rep-type").value = type || "tweet";
    $("rep-id").value = id || "";
    $("rep-uid").value = uid || "";
    $("rep-author").value = author || "";
    $("rep-excerpt").value = excerpt || "";
    openModal("modal-report");
  }

  async function submitReportForm(e) {
    e.preventDefault();
    if (!state.user) return;
    const btn = $("btn-submit-report");
    await withLock("submit_report", btn, async () => {
      const targetType = $("rep-type").value;
      const targetId = $("rep-id").value;
      const docId = `${state.user.uid}_${targetType}_${targetId}`;

      await setDoc(doc(db, "reports", docId), {
        reporterUid: state.user.uid,
        reporterEmail: state.user.email || "",
        targetType,
        targetId,
        targetUid: $("rep-uid").value || "",
        targetAuthor: $("rep-author").value || "",
        excerpt: $("rep-excerpt").value || "",
        reason: $("rep-reason").value || "محتوى مخالف",
        status: "open",
        createdAt: serverTimestamp()
      });

      // زيادة عداد البلاغات وإخفاء التغريدة تلقائياً إذا بلغت الحد المحدد في لوحة التحكم
      if (targetType === "tweet" && targetId) {
        const t = state.tweets.find((x) => x.id === targetId);
        const threshold = Number(state.appSettings?.autoModThreshold) || 5;
        const nextCount = (Number(t?.reportsCount) || 0) + 1;
        await updateDoc(doc(db, "tweets", targetId), {
          reportsCount: increment(1),
          ...(nextCount >= threshold ? { hiddenByAutoMod: true } : {})
        }).catch(() => {});
      }

      closeAllModals();
      showToast("تم استلام بلاغك", "شكراً لحرصك على نقاء منصة ص.", "success");
    });
  }

  function bind() {
    $$("#tweets-filter-chips [data-tfilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tweetFilter = btn.dataset.tfilter;
        renderFeed();
      });
    });

    $("btn-open-tweet-composer")?.addEventListener("click", () => openTweetComposer(null));
    $$(".editor-toolbar [data-fmt]").forEach((btn) => {
      btn.addEventListener("click", () => insertFormatting(btn.dataset.fmt));
    });
    $("tc-textarea")?.addEventListener("input", updateCharCounter);
    $("form-tweet-composer")?.addEventListener("submit", submitTweetForm);
    $("form-report")?.addEventListener("submit", submitReportForm);
  }

  async function handleDelegatedClick(el) {
    if (el.dataset.likeTweet) {
      if (!requireAuth("سجّل دخولك للإعجاب بالتغريدات.")) return true;
      const id = el.dataset.likeTweet;
      const t = state.tweets.find((x) => x.id === id);
      if (!t) return true;
      await withLock(`like_${id}`, el, async () => {
        const likedBy = Array.isArray(t.likedBy) ? t.likedBy : [];
        const has = likedBy.includes(state.user.uid);
        await updateDoc(doc(db, "tweets", id), {
          likesCount: increment(has ? -1 : 1),
          likedBy: has ? arrayRemove(state.user.uid) : arrayUnion(state.user.uid)
        });
        t.likesCount = Math.max(0, (Number(t.likesCount) || 0) + (has ? -1 : 1));
        t.likedBy = has ? likedBy.filter((u) => u !== state.user.uid) : [...likedBy, state.user.uid];
        renderFeed();
      });
      return true;
    }

    if (el.dataset.openTweet) {
      await openTweetDetail(el.dataset.openTweet);
      return true;
    }

    if (el.dataset.quoteTweet) {
      const t = state.tweets.find((x) => x.id === el.dataset.quoteTweet);
      if (t) {
        openTweetComposer({
          quoteType: "tweet",
          quoteId: t.id,
          quoteText: t.text,
          quoteAuthor: t.authorName
        });
      }
      return true;
    }

    if (el.dataset.repostReplyText) {
      openTweetComposer({
        quoteType: "comment",
        quoteText: el.dataset.repostReplyText,
        quoteAuthor: el.dataset.repostReplyAuthor || "قارئ"
      });
      return true;
    }

    if (el.dataset.saveTweetQuote) {
      if (!requireAuth("سجّل دخولك لحفظ الاقتباسات في مكتبتك.")) return true;
      const t = state.tweets.find((x) => x.id === el.dataset.saveTweetQuote);
      if (!t) return true;
      await withLock(`save_tq_${t.id}`, el, async () => {
        const ref = await addDoc(collection(db, "users", state.user.uid, "highlights"), {
          profileId: state.activeProfileId,
          sourceTitle: `تغريدة — ${t.authorName || "كاتب"}`,
          text: t.text,
          color: "yellow",
          createdAt: serverTimestamp()
        });
        state.highlights.unshift({ id: ref.id, profileId: state.activeProfileId, sourceTitle: `تغريدة — ${t.authorName}`, text: t.text, createdAt: Date.now() });
        showToast("تم الحفظ في «اقتباساتي وإشاراتي»", "", "success", 2200);
      });
      return true;
    }

    if (el.dataset.delMyTweet) {
      const id = el.dataset.delMyTweet;
      await deleteDoc(doc(db, "tweets", id));
      state.tweets = state.tweets.filter((x) => x.id !== id);
      renderFeed();
      showToast("تم حذف التغريدة", "", "info");
      return true;
    }
    return false;
  }

  return {
    bind,
    renderFeed,
    renderPartnerTweetsHtml,
    renderAuthorTweetsHtml,
    openTweetComposer,
    openTweetDetail,
    openReportModal,
    handleDelegatedClick
  };
}
