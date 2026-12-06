/**
 * تطبيق «ص» — وحدة المجتمع والأدوات التفاعلية
 * تقييمات Google Play، شجرة التعليقات والردود، التقييم التربوي، بطاقات الاقتباس، المعجم الفوري، ومركز الدعم
 */

export function createCommunityTools({
  state,
  $,
  $$,
  escapeHtml,
  toMs,
  formatDateAr,
  normalizeEmail,
  findBookById,
  isEffectiveOffline,
  requireSignedIn,
  askAction,
  showToast,
  openModal,
  closeAllModals,
  httpGetJsonDirect,
  syncUserCloudData,
  db,
  doc,
  collection,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove
}) {
  let activeBookRatingSelected = 0;

  function getActiveBookRating() { return activeBookRatingSelected; }
  function setActiveBookRating(val) { activeBookRatingSelected = Number(val) || 0; }

  function paintStarPicker(container, val) {
    if (!container) return;
    $$(".star-btn", container).forEach((b) => {
      const n = Number(b.dataset.star || b.dataset.cstar) || 0;
      b.classList.toggle("active", n <= val);
    });
  }

  function renderGooglePlayOverview(reviews) {
    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    reviews.forEach((r) => {
      const val = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 0)));
      counts[val] += 1;
      sum += val;
    });
    const total = reviews.length;
    const avg = total ? (sum / total) : 0;

    $("bp-avg-score").textContent = avg.toFixed(1);
    $("bp-reviews-total-label").textContent = `${total} تقييم`;
    $("bp-rating-count-sub").textContent = `${total}`;
    const fullStars = Math.round(avg);
    $("bp-avg-stars").innerHTML = Array.from({ length: 5 }, (_, i) =>
      `<span class="ms-icon ${i < fullStars ? "is-active" : ""}" style="font-size:17px;color:${i < fullStars ? "#e29d2a" : "rgba(100,116,139,0.35)"};">star</span>`
    ).join("");

    $("bp-rating-bars").innerHTML = [5, 4, 3, 2, 1].map((n) => {
      const pct = total ? Math.round((counts[n] / total) * 100) : 0;
      return `<div class="gplay-bar-row"><span>${n}</span><div class="gplay-bar-track"><span class="gplay-bar-fill" style="width:${pct}%"></span></div></div>`;
    }).join("");
  }

  async function loadBookCommunityData(book) {
    if (!book || isEffectiveOffline()) return;
    try {
      const [revSnap, comSnap] = await Promise.all([
        getDocs(collection(db, "books", book.id, "reviews")).catch(() => null),
        getDocs(collection(db, "books", book.id, "comments")).catch(() => null)
      ]);

      const reviews = revSnap ? revSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
      renderGooglePlayOverview(reviews);

      const myRev = state.user ? reviews.find((r) => r.id === state.user.uid) : null;
      activeBookRatingSelected = myRev?.rating || 0;
      paintStarPicker($("bp-star-picker"), activeBookRatingSelected);
      $("bp-review-input").value = myRev?.comment || "";
      $("form-book-review").classList.toggle("hidden", activeBookRatingSelected === 0);
      $("quick-rate-prompt").textContent = myRev ? "تقييمك لهذا الكتاب (يمكنك تعديله)" : "قيّم هذا الكتاب بلمسة واحدة";

      const comments = comSnap ? comSnap.docs.map((d) => ({ id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) })) : [];
      await renderCommentsTree(book, comments);
    } catch (err) {
      console.warn("Community load warning:", err.message);
    }
  }

  async function submitBookRating(book, stars, text = "") {
    if (!requireSignedIn("تقييم الكتب ومشاركة انطباعاتك")) return;
    const rating = Math.min(5, Math.max(1, Number(stars) || 5));
    const finished = state.myLibrary[book.id]?.status === "finished" || (state.progressMap[book.id]?.percent || 0) >= 95;

    await setDoc(doc(db, "books", book.id, "reviews", state.user.uid), {
      uid: state.user.uid,
      userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
      userPhoto: state.userDoc?.photoDataUrl || "",
      rating,
      comment: text.trim(),
      verifiedFinish: finished,
      likesCount: 0,
      likedBy: [],
      updatedAt: serverTimestamp()
    }, { merge: true });

    const revSnap = await getDocs(collection(db, "books", book.id, "reviews"));
    const all = revSnap.docs.map((d) => d.data());
    const avg = all.length ? all.reduce((s, x) => s + (Number(x.rating) || 0), 0) / all.length : rating;
    book.avgRating = Number(avg.toFixed(2));
    book.ratingCount = all.length;

    await updateDoc(doc(db, "books", book.id), { avgRating: book.avgRating, ratingCount: book.ratingCount }).catch(() => {});

    if (text.trim().length >= 3) {
      await addDoc(collection(db, "books", book.id, "comments"), {
        uid: state.user.uid,
        userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
        userPhoto: state.userDoc?.photoDataUrl || "",
        text: text.trim(),
        ratingBadge: rating,
        verifiedFinish: finished,
        likesCount: 0,
        likedBy: [],
        repliesCount: 0,
        createdAt: serverTimestamp()
      });
      await updateDoc(doc(db, "books", book.id), { reviewsCount: increment(1) }).catch(() => {});
    }

    showToast("شكراً لتقييمك", "تم حفظ تقييمك وتحديث ترتيب الكتاب.", "success", 2400);
    loadBookCommunityData(book);
  }

  async function renderCommentsTree(book, comments) {
    const wrap = $("bp-comments-tree");
    if (!wrap) return;
    const sortBy = $("comments-sort-select")?.value || "helpful";

    const sorted = [...comments].sort((a, b) => {
      if (sortBy === "helpful") {
        const scoreA = (Number(a.likesCount) || 0) * 2 + (Number(a.repliesCount) || 0);
        const scoreB = (Number(b.likesCount) || 0) * 2 + (Number(b.repliesCount) || 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
      }
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
    });

    if (!sorted.length) {
      wrap.innerHTML = `<p class="field-hint" style="text-align:center;padding:14px;">لا توجد تعليقات بعد — كن أول من يشارك انطباعه.</p>`;
      return;
    }

    const repliesMap = {};
    await Promise.all(sorted.slice(0, 25).map(async (c) => {
      if ((Number(c.repliesCount) || 0) === 0) return;
      const rSnap = await getDocs(collection(db, "books", book.id, "comments", c.id, "replies")).catch(() => null);
      if (rSnap) {
        repliesMap[c.id] = rSnap.docs
          .map((d) => ({ id: d.id, ...d.data(), createdAtMs: toMs(d.data().createdAt) }))
          .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
      }
    }));

    const myUid = state.user?.uid || "";
    wrap.innerHTML = sorted.slice(0, 25).map((c) => {
      const liked = Array.isArray(c.likedBy) && myUid && c.likedBy.includes(myUid);
      const replies = repliesMap[c.id] || [];
      return `
        <article class="comment-card" data-comment-id="${escapeHtml(c.id)}">
          <div class="comment-head">
            <div class="comment-avatar">${c.userPhoto ? `<img src="${escapeHtml(c.userPhoto)}" alt="">` : escapeHtml((c.userName || "ق").slice(0, 1))}</div>
            <div class="comment-author-meta">
              <strong>${escapeHtml(c.userName || "قارئ ص")} ${c.verifiedFinish ? `<span class="pill-tag pill-ok" style="margin-right:4px;">أتمّ القراءة</span>` : ""} ${c.ratingBadge ? `<span class="pill-tag pill-accent" style="margin-right:4px;"><span class="ms-icon" style="font-size:13px;">star</span>${c.ratingBadge}</span>` : ""}</strong>
              <span>${escapeHtml(formatDateAr(c.createdAtMs || c.createdAt))}</span>
            </div>
            ${(myUid && (c.uid === myUid || state.isAdmin)) ? `<button type="button" class="minimal-icon-btn icon-xs" data-del-comment="${escapeHtml(c.id)}" aria-label="حذف"><span class="ms-icon">delete</span></button>` : ""}
          </div>
          <p class="comment-body safe-text">${escapeHtml(c.text)}</p>
          <div class="comment-actions">
            <button type="button" class="comment-act-btn ${liked ? "liked" : ""}" data-like-comment="${escapeHtml(c.id)}"><span class="ms-icon">thumb_up</span><span>${Number(c.likesCount) || 0}</span></button>
            <button type="button" class="comment-act-btn" data-toggle-reply-box="${escapeHtml(c.id)}"><span class="ms-icon">reply</span><span>رد (${replies.length})</span></button>
          </div>
          <div class="reply-compose hidden" id="reply-box-${escapeHtml(c.id)}">
            <input type="text" class="input input-compact" style="flex:1;" id="reply-input-${escapeHtml(c.id)}" placeholder="اكتب ردك...">
            <button type="button" class="btn btn-primary btn-xs" data-send-reply="${escapeHtml(c.id)}">إرسال</button>
          </div>
          ${replies.length ? `<div class="comment-replies">${replies.map((r) => {
            const rLiked = Array.isArray(r.likedBy) && myUid && r.likedBy.includes(myUid);
            return `<div class="reply-card"><div class="comment-head"><div class="comment-avatar" style="width:26px;height:26px;font-size:0.72rem;">${r.userPhoto ? `<img src="${escapeHtml(r.userPhoto)}" alt="">` : escapeHtml((r.userName || "ق").slice(0, 1))}</div><div class="comment-author-meta"><strong style="font-size:0.79rem;">${escapeHtml(r.userName || "قارئ ص")}</strong><span>${escapeHtml(formatDateAr(r.createdAtMs || r.createdAt))}</span></div><button type="button" class="comment-act-btn ${rLiked ? "liked" : ""}" data-like-reply="${escapeHtml(c.id)}|${escapeHtml(r.id)}"><span class="ms-icon">thumb_up</span><span>${Number(r.likesCount) || 0}</span></button></div><p class="comment-body safe-text" style="font-size:0.81rem;">${escapeHtml(r.text)}</p></div>`;
          }).join("")}</div>` : ""}
        </article>`;
    }).join("");
  }

  async function handleCommentClick(el) {
    const activeBook = findBookById(state.activeBookId);
    if (!activeBook) return false;

    if (el.dataset.toggleReplyBox) {
      $(`reply-box-${el.dataset.toggleReplyBox}`)?.classList.toggle("hidden");
      $(`reply-input-${el.dataset.toggleReplyBox}`)?.focus();
      return true;
    }
    if (el.dataset.sendReply) {
      if (!requireSignedIn("الرد على التعليقات")) return true;
      const cid = el.dataset.sendReply;
      const text = $(`reply-input-${cid}`)?.value.trim() || "";
      if (!text) return true;
      await addDoc(collection(db, "books", activeBook.id, "comments", cid, "replies"), {
        uid: state.user.uid,
        userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
        userPhoto: state.userDoc?.photoDataUrl || "",
        text,
        likesCount: 0,
        likedBy: [],
        createdAt: serverTimestamp()
      });
      await updateDoc(doc(db, "books", activeBook.id, "comments", cid), { repliesCount: increment(1) }).catch(() => {});
      await loadBookCommunityData(activeBook);
      return true;
    }
    if (el.dataset.likeComment) {
      if (!requireSignedIn("التفاعل مع التعليقات")) return true;
      const cid = el.dataset.likeComment;
      const liked = el.classList.contains("liked");
      await updateDoc(doc(db, "books", activeBook.id, "comments", cid), {
        likesCount: increment(liked ? -1 : 1),
        likedBy: liked ? arrayRemove(state.user.uid) : arrayUnion(state.user.uid)
      }).catch(() => {});
      await updateDoc(doc(db, "books", activeBook.id), { likesCount: increment(liked ? -1 : 1) }).catch(() => {});
      await loadBookCommunityData(activeBook);
      return true;
    }
    if (el.dataset.likeReply) {
      if (!requireSignedIn("التفاعل مع الردود")) return true;
      const [cid, rid] = el.dataset.likeReply.split("|");
      const liked = el.classList.contains("liked");
      await updateDoc(doc(db, "books", activeBook.id, "comments", cid, "replies", rid), {
        likesCount: increment(liked ? -1 : 1),
        likedBy: liked ? arrayRemove(state.user.uid) : arrayUnion(state.user.uid)
      }).catch(() => {});
      await loadBookCommunityData(activeBook);
      return true;
    }
    if (el.dataset.delComment) {
      const cid = el.dataset.delComment;
      askAction("حذف التعليق", "هل تريد حذف هذا التعليق نهائياً؟", "حذف", async () => {
        await deleteDoc(doc(db, "books", activeBook.id, "comments", cid)).catch(() => {});
        loadBookCommunityData(activeBook);
      }, "delete");
      return true;
    }
    return false;
  }

  /* ---------- التقييم التربوي للمناهج ---------- */
  async function loadBookEduEvaluations(book) {
    const name = state.userDoc?.name || state.user?.displayName || "";
    const school = state.userDoc?.schoolName || "";
    $("edu-identity-summary").textContent = school
      ? `سيظهر تقييمك باسم: ${name} — مدرسة: ${school}`
      : "ننصح بإضافة اسمك الحقيقي واسم مدرستك من «حسابي» ليظهر تقييمك التربوي بشكل موثوق.";

    try {
      const snap = await getDocs(collection(db, "books", book.id, "eduEvaluations"));
      const evals = snap.docs
        .map((d) => ({ id: d.id, ...d.data(), updatedAtMs: toMs(d.data().updatedAt) }))
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
      $("edu-eval-count").textContent = `${evals.length} تقييم تربوي`;
      $("edu-evals-list").innerHTML = evals.length
        ? evals.map((ev) => `
            <article class="comment-card">
              <div class="comment-head">
                <div class="comment-avatar">${escapeHtml((ev.studentName || "ط").slice(0, 1))}</div>
                <div class="comment-author-meta">
                  <strong>${escapeHtml(ev.studentName || "طالب")} ${ev.schoolName ? `<span class="pill-tag pill-info">${escapeHtml(ev.schoolName)}</span>` : ""}</strong>
                  <span>${escapeHtml(formatDateAr(ev.updatedAtMs || ev.updatedAt))}</span>
                </div>
              </div>
              <div class="edu-score-pills">
                <span class="pill-tag pill-neutral">وضوح الشرح: ${ev.clarity}/5</span>
                <span class="pill-tag pill-neutral">التمارين: ${ev.exercises}/5</span>
                <span class="pill-tag pill-neutral">الملاءمة: ${ev.level}/5</span>
              </div>
              ${ev.note ? `<p class="comment-body safe-text">${escapeHtml(ev.note)}</p>` : ""}
            </article>`).join("")
        : `<p class="field-hint" style="text-align:center;padding:12px;">لا توجد تقييمات تربوية لهذا الكتاب بعد.</p>`;
    } catch (err) {
      console.warn("Edu eval warning:", err.message);
    }
  }

  async function submitEduEvaluation(e) {
    e.preventDefault();
    const book = findBookById(state.activeBookId);
    if (!book || !requireSignedIn("إرسال التقييم التربوي")) return;

    await setDoc(doc(db, "books", book.id, "eduEvaluations", state.user.uid), {
      uid: state.user.uid,
      studentName: state.userDoc?.name || state.user.displayName || "طالب",
      schoolName: state.userDoc?.schoolName || "",
      clarity: Number($("edu-clarity").value) || 5,
      exercises: Number($("edu-exercises").value) || 5,
      level: Number($("edu-level").value) || 5,
      note: $("edu-note-input").value.trim(),
      updatedAt: serverTimestamp()
    }, { merge: true });

    $("edu-note-input").value = "";
    showToast("تم حفظ التقييم التربوي", "شكراً لمساهمتك.", "success");
    loadBookEduEvaluations(book);
  }

  /* ---------- استوديو بطاقات الاقتباس ---------- */
  function openQuoteCardStudio(text, bookTitle, authorName) {
    if (!requireSignedIn("تصميم ومشاركة بطاقات الاقتباس المصورة")) return;
    state.quoteCardPayload = { text: String(text || "").trim(), bookTitle: bookTitle || "كتاب", authorName: authorName || "" };
    renderQuoteCardCanvas();
    openModal("modal-quote-card");
  }

  function renderQuoteCardCanvas() {
    const canvas = $("quote-card-canvas");
    const data = state.quoteCardPayload;
    if (!canvas || !data) return;

    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    const styles = {
      royal: { bg1: "#1b365d", bg2: "#0e1d36", fg: "#f8fafc", accent: "#e5b869", sub: "#cbd5e1" },
      ivory: { bg1: "#fbf7f0", bg2: "#ede3d3", fg: "#1c1917", accent: "#8b5a2b", sub: "#57534e" },
      night: { bg1: "#141418", bg2: "#070709", fg: "#f5efe6", accent: "#d4a038", sub: "#a8a29e" }
    };
    const st = styles[state.quoteCardStyle] || styles.royal;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, st.bg1);
    grad.addColorStop(1, st.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = st.accent;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 42, W - 84, H - 84);
    ctx.globalAlpha = 1;

    ctx.fillStyle = st.accent;
    ctx.font = "bold 96px Amiri, serif";
    ctx.textAlign = "right";
    ctx.direction = "rtl";
    ctx.fillText("«", W - 78, 155);

    ctx.fillStyle = st.fg;
    const quoteStr = data.text.slice(0, 320);
    const fontSize = quoteStr.length > 200 ? 34 : quoteStr.length > 110 ? 40 : 48;
    ctx.font = `600 ${fontSize}px Amiri, Tajawal, serif`;
    ctx.textAlign = "center";

    const words = quoteStr.split(/\s+/);
    const lines = [];
    let current = "";
    const maxW = W - 160;
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxW && current) { lines.push(current); current = w; }
      else current = test;
    }
    if (current) lines.push(current);

    const lineH = fontSize * 1.65;
    const startY = Math.max(210, (H - lines.length * lineH) / 2);
    lines.slice(0, 8).forEach((line, idx) => ctx.fillText(line, W / 2, startY + idx * lineH));

    ctx.fillStyle = st.accent;
    ctx.font = "700 28px Tajawal, sans-serif";
    ctx.fillText(data.bookTitle.slice(0, 50), W / 2, H - 140);

    if (data.authorName) {
      ctx.fillStyle = st.sub;
      ctx.font = "500 22px Readex Pro, sans-serif";
      ctx.fillText(data.authorName.slice(0, 48), W / 2, H - 102);
    }

    ctx.fillStyle = st.accent;
    ctx.globalAlpha = 0.8;
    ctx.font = "700 20px Readex Pro, sans-serif";
    ctx.fillText("منصة ص للقراءة", W / 2, H - 62);
    ctx.globalAlpha = 1;
  }

  /* ---------- المعجم والترجمة الفورية ---------- */
  async function openDictionaryModal(rawText) {
    if (!requireSignedIn("المعجم والترجمة الفورية أثناء القراءة")) return;
    const text = String(rawText || "").trim().slice(0, 260);
    if (!text) return;

    $("dict-source-text").textContent = text;
    $("dict-result-box").textContent = "جاري البحث والترجمة الفورية...";
    const isArabic = /[\u0600-\u06FF]/.test(text);
    const targetLang = isArabic ? "en" : "ar";
    const langPair = isArabic ? "ar|en" : "en|ar";

    $("btn-dict-gtranslate").href = `https://translate.google.com/?sl=auto&tl=${targetLang}&text=${encodeURIComponent(text)}&op=translate`;
    openModal("modal-dictionary");

    if (isEffectiveOffline()) {
      $("dict-result-box").textContent = "المعجم الفوري يحتاج اتصالاً بالإنترنت.";
      return;
    }

    try {
      const data = await httpGetJsonDirect(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(langPair)}`);
      const translated = data?.responseData?.translatedText || "";
      const extraMatches = (data?.matches || []).map((m) => m.translation).filter((t) => t && t !== translated).slice(0, 3);
      if (translated) {
        $("dict-result-box").innerHTML = `
          <strong style="display:block;font-size:0.96rem;color:var(--brand);margin-bottom:6px;">${escapeHtml(translated)}</strong>
          ${extraMatches.length ? `<div class="field-hint">معانٍ قريبة: ${extraMatches.map(escapeHtml).join(" · ")}</div>` : ""}`;
      } else {
        $("dict-result-box").textContent = "لم تتوفر ترجمة مباشرة؛ اضغط «فتح في ترجمة Google» أدناه.";
      }
    } catch {
      $("dict-result-box").textContent = "تعذّر الاتصال بخدمة الترجمة؛ اضغط «فتح في ترجمة Google» أدناه.";
    }
  }

  /* ---------- مركز الدعم وتحديث بيانات المؤلفين ---------- */
  function openSupportModal(defaultType = "support", prefillAuthorName = "") {
    $("form-support-ticket").reset();
    $("sup-type").value = defaultType;
    $("sup-photo-data").value = "";
    $("sup-photo-status").textContent = "اختياري";
    if (prefillAuthorName) {
      $("sup-author-name").value = prefillAuthorName;
      $("sup-subject").value = `طلب تحديث بيانات المؤلف: ${prefillAuthorName}`;
    } else if (defaultType === "partner_inquiry") {
      $("sup-subject").value = "طلب شراكة واستضافة على منصة ص";
    }

    $("sup-author-fields")?.classList.toggle("hidden", defaultType !== "author_update");

    const directBox = $("support-direct-links");
    const wa = String(state.appSettings?.supportWhatsapp || "").replace(/[^\d]/g, "");
    const em = String(state.appSettings?.supportEmail || "").trim();
    if (directBox) {
      const btns = [];
      if (wa) btns.push(`<a href="https://wa.me/${wa}" target="_blank" rel="noopener" class="btn btn-soft btn-xs"><span class="ms-icon">chat</span><span>واتساب الدعم</span></a>`);
      if (em) btns.push(`<a href="mailto:${encodeURIComponent(em)}" class="btn btn-ghost btn-xs"><span class="ms-icon">mail</span><span>البريد المباشر</span></a>`);
      directBox.innerHTML = btns.join("");
      directBox.classList.toggle("hidden", btns.length === 0);
    }

    renderMySupportTickets();
    openModal("modal-support");
  }

  function renderMySupportTickets() {
    const listEl = $("my-support-tickets-list");
    if (!listEl) return;
    if (!state.user) {
      listEl.innerHTML = `<p class="field-hint">سجّل الدخول لمتابعة ردود الإدارة على طلباتك هنا.</p>`;
      return;
    }
    if (!state.myTickets.length) {
      listEl.innerHTML = `<p class="field-hint">لا توجد طلبات مرسلة سابقاً.</p>`;
      return;
    }
    listEl.innerHTML = state.myTickets.slice(0, 8).map((t) => `
      <div class="bookmark-row" style="flex-direction:column;align-items:stretch;gap:5px;">
        <div class="inline-actions" style="justify-content:space-between;">
          <strong style="font-size:0.84rem;">${escapeHtml(t.subject || "طلب دعم")}</strong>
          <span class="pill-tag ${t.status === "resolved" ? "pill-ok" : t.status === "rejected" ? "pill-danger" : "pill-warn"}">
            ${t.status === "resolved" ? "تمت المعالجة" : t.status === "rejected" ? "مغلق" : "قيد المراجعة"}
          </span>
        </div>
        ${t.adminReply ? `<p class="field-hint" style="color:var(--brand);font-weight:600;">رد الإدارة: ${escapeHtml(t.adminReply)}</p>` : ""}
      </div>`).join("");
  }

  async function handleSubmitSupportTicket(e) {
    e.preventDefault();
    if (!requireSignedIn("إرسال طلب دعم ومتابعة رد الإدارة")) return;
    if (isEffectiveOffline()) return showToast("لا يوجد اتصال بالإنترنت", "", "warning");

    const type = $("sup-type").value;
    try {
      await addDoc(collection(db, "supportTickets"), {
        uid: state.user.uid,
        userName: state.userDoc?.name || state.user.displayName || "قارئ ص",
        userEmail: normalizeEmail(state.user.email),
        type,
        subject: $("sup-subject").value.trim(),
        message: $("sup-message").value.trim(),
        contact: $("sup-contact").value.trim(),
        authorName: type === "author_update" ? $("sup-author-name").value.trim() : "",
        bio: type === "author_update" ? $("sup-author-bio").value.trim() : "",
        socialUrl: type === "author_update" ? $("sup-author-social").value.trim() : "",
        photoUrl: type === "author_update" ? $("sup-photo-data").value.trim() : "",
        status: "open",
        adminReply: "",
        createdAt: serverTimestamp()
      });
      closeAllModals();
      await syncUserCloudData(state.user);
      showToast("تم إرسال طلبك بنجاح", "ستصلك الإجابة في مركز الدعم فور مراجعة الإدارة.", "success", 4000);
    } catch (err) {
      showToast("تعذّر الإرسال", err.message, "error");
    }
  }

  return {
    getActiveBookRating,
    setActiveBookRating,
    paintStarPicker,
    loadBookCommunityData,
    submitBookRating,
    handleCommentClick,
    loadBookEduEvaluations,
    submitEduEvaluation,
    openQuoteCardStudio,
    renderQuoteCardCanvas,
    openDictionaryModal,
    openSupportModal,
    renderMySupportTickets,
    handleSubmitSupportTicket
  };
}
