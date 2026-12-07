/**
 * منصة «ص» الجامعة — وحدة المنهج الدراسي وأدوات المذاكرة (js/curriculum-edu.js) v5.0
 * - إلزام الطالب باستكمال بطاقته التعليمية (الدولة، المنطقة، المدينة، الصف، المدرسة) قبل فتح المنهج
 * - تصفية الكتب حسب المنهج والفصول الدراسية المرنة
 * - مولّد ورقة المراجعة للطباعة (يجمع تظليلات الطالب من كتب المنهج تلقائياً)
 * - بطاقات الاستذكار (Flashcards) مع وضع الاختبار الذاتي + المخطط الأسبوعي للمذاكرة
 * - التقييم التربوي الممنهج للكتب الدراسية (مرتبط باسم المدرسة والمدينة للجهات الرسمية)
 */

import {
  db,
  doc,
  setDoc,
  serverTimestamp,
  state,
  $,
  $$,
  escapeHtml,
  getPartnerById,
  showToast,
  openModal,
  closeAllModals,
  requireAuth,
  withLock
} from "./core.js";

const DAYS_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const FLASH_KEY = "saad_edu_flashcards_v5";
const PLAN_KEY = "saad_edu_weekplan_v5";

export function createCurriculumEduModule({ openBookDetail }) {
  let selectedCurrId = "";
  let selectedTerm = "all";
  let activeSubTab = "books"; // books | review_sheet | flashcards | planner | evaluate
  let flashIndex = 0;
  let flashFlipped = false;

  function getCurriculaList() {
    return state.partners.filter((p) => p.type === "curriculum" && p.status !== "suspended");
  }

  function getEduCard() {
    if (state.userDoc?.eduCard?.schoolName) return state.userDoc.eduCard;
    try {
      return JSON.parse(localStorage.getItem(`saad_edu_card_${state.user?.uid || "guest"}`) || "null");
    } catch {
      return null;
    }
  }

  function getFlashcards() {
    try {
      return JSON.parse(localStorage.getItem(`${FLASH_KEY}_${state.activeProfileId}`) || "[]");
    } catch {
      return [];
    }
  }

  function saveFlashcards(list) {
    localStorage.setItem(`${FLASH_KEY}_${state.activeProfileId}`, JSON.stringify(list));
  }

  function getWeekPlan() {
    try {
      return JSON.parse(localStorage.getItem(`${PLAN_KEY}_${state.activeProfileId}`) || "{}");
    } catch {
      return {};
    }
  }

  function saveWeekPlan(plan) {
    localStorage.setItem(`${PLAN_KEY}_${state.activeProfileId}`, JSON.stringify(plan));
  }

  function openEduCardModal() {
    if (!requireAuth("سجّل دخولك أولاً لتسجيل بطاقتك التعليمية وفتح المنهج الدراسي.")) return;
    const card = getEduCard() || {};
    $("edu-country").value = card.country || "";
    $("edu-region").value = card.region || "";
    $("edu-city").value = card.city || "";
    $("edu-grade").value = card.grade || "";
    $("edu-school").value = card.schoolName || "";
    openModal("modal-edu-card");
  }

  async function saveEduCardForm(e) {
    e.preventDefault();
    if (!state.user) return;
    const btn = $("btn-save-edu-card");
    await withLock("save_edu_card", btn, async () => {
      const eduCard = {
        country: $("edu-country").value.trim(),
        region: $("edu-region").value.trim(),
        city: $("edu-city").value.trim(),
        grade: $("edu-grade").value.trim(),
        schoolName: $("edu-school").value.trim(),
        updatedAt: Date.now()
      };
      if (!eduCard.country || !eduCard.region || !eduCard.city || !eduCard.schoolName) {
        return showToast("أكمل جميع حقول البطاقة التعليمية", "", "warning");
      }

      localStorage.setItem(`saad_edu_card_${state.user.uid}`, JSON.stringify(eduCard));
      if (!state.userDoc) state.userDoc = {};
      state.userDoc.eduCard = eduCard;

      await setDoc(doc(db, "users", state.user.uid), {
        eduCard,
        updatedAt: serverTimestamp()
      }, { merge: true }).catch(() => {});

      closeAllModals();
      render();
      showToast("تم اعتماد بطاقتك التعليمية", "أصبح المنهج الدراسي وأدوات المذاكرة مفتوحة لك.", "success");
    });
  }

  function render() {
    const root = $("curriculum-root");
    if (!root) return;

    const curricula = getCurriculaList();
    if (!curricula.length) {
      root.innerHTML = `<div class="empty-state">لم تُضف مناهج دراسية بعد من لوحة التحكم.</div>`;
      return;
    }

    if (!state.user) {
      root.innerHTML = `
        <div class="detail-card glass-panel" style="text-align:center;padding:28px 18px;">
          <span class="ms-icon" style="font-size:44px;color:var(--brand);margin-bottom:8px;">school</span>
          <h3 style="margin:0 0 6px;">بيئة المنهج الدراسي</h3>
          <p class="field-hint" style="max-width:420px;margin:0 auto 14px;">سجّل دخولك واستكمل بطاقتك التعليمية لفتح الكتب المنهجية وأدوات المذاكرة والتقييم التربوي.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-edu-login-trigger">تسجيل الدخول للمتابعة</button>
        </div>`;
      $("btn-edu-login-trigger")?.addEventListener("click", () => requireAuth("سجّل دخولك لفتح المنهج الدراسي."));
      return;
    }

    const eduCard = getEduCard();
    if (!eduCard?.schoolName || !eduCard?.city || !eduCard?.region) {
      root.innerHTML = `
        <div class="detail-card glass-panel" style="text-align:center;padding:28px 18px;">
          <span class="ms-icon" style="font-size:44px;color:var(--accent);margin-bottom:8px;">badge</span>
          <h3 style="margin:0 0 6px;">استكمال البطاقة التعليمية مطلوب</h3>
          <p class="field-hint" style="max-width:440px;margin:0 auto 16px;">قبل فتح المنهج الدراسي، حدّد دولتك ومنطقتك ومدينتك ومدرستك لتنظيم تجربتك الدراسية وتوثيق تقييماتك التربوية بدقة.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-edu-card-setup">إدخال بيانات البطاقة التعليمية</button>
        </div>`;
      $("btn-open-edu-card-setup")?.addEventListener("click", openEduCardModal);
      return;
    }

    if (!selectedCurrId || !curricula.some((c) => c.id === selectedCurrId)) {
      selectedCurrId = curricula[0].id;
    }
    const activeCurr = curricula.find((c) => c.id === selectedCurrId);
    const currBooks = state.books.filter((b) => b.partnerId === activeCurr.id && b.trashed !== true && b.published !== false);

    root.innerHTML = `
      <div class="detail-card glass-panel" style="margin-bottom:14px;">
        <div class="inline-actions" style="justify-content:space-between;margin-bottom:10px;">
          <div>
            <strong style="font-size:0.96rem;display:block;">${escapeHtml(eduCard.schoolName)}</strong>
            <span class="field-hint">${escapeHtml(eduCard.country)} · ${escapeHtml(eduCard.region)} · ${escapeHtml(eduCard.city)} · ${escapeHtml(eduCard.grade || "")}</span>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" id="btn-edit-edu-card">
            <span class="ms-icon">edit</span><span>تعديل البطاقة</span>
          </button>
        </div>

        <div class="chips-rail" id="curr-select-rail">
          ${curricula.map((c) => `
            <button type="button" class="pill-chip ${c.id === activeCurr.id ? "active" : ""}" data-select-curr="${escapeHtml(c.id)}">
              ${escapeHtml(c.name)}${c.country ? ` (${escapeHtml(c.country)})` : ""}
            </button>`).join("")}
        </div>
      </div>

      <div class="chips-rail" id="curr-tools-tabs" style="margin-bottom:14px;">
        <button type="button" class="pill-chip ${activeSubTab === "books" ? "active" : ""}" data-curr-sub="books">كتب المنهج (${currBooks.length})</button>
        <button type="button" class="pill-chip ${activeSubTab === "review_sheet" ? "active" : ""}" data-curr-sub="review_sheet">ورقة المراجعة</button>
        <button type="button" class="pill-chip ${activeSubTab === "flashcards" ? "active" : ""}" data-curr-sub="flashcards">بطاقات الاستذكار</button>
        <button type="button" class="pill-chip ${activeSubTab === "planner" ? "active" : ""}" data-curr-sub="planner">المخطط الأسبوعي</button>
        <button type="button" class="pill-chip ${activeSubTab === "evaluate" ? "active" : ""}" data-curr-sub="evaluate">التقييم التربوي</button>
      </div>

      <div id="curr-sub-body"></div>
    `;

    $("btn-edit-edu-card")?.addEventListener("click", openEduCardModal);
    $$("#curr-select-rail [data-select-curr]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCurrId = btn.dataset.selectCurr;
        selectedTerm = "all";
        render();
      });
    });
    $$("#curr-tools-tabs [data-curr-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSubTab = btn.dataset.currSub;
        render();
      });
    });

    if (activeSubTab === "books") renderCurrBooksPane(activeCurr, currBooks);
    else if (activeSubTab === "review_sheet") renderReviewSheetPane(activeCurr, currBooks);
    else if (activeSubTab === "flashcards") renderFlashcardsPane();
    else if (activeSubTab === "planner") renderPlannerPane();
    else if (activeSubTab === "evaluate") renderEvaluatePane(currBooks, eduCard);
  }

  function renderCurrBooksPane(curr, currBooks) {
    const body = $("curr-sub-body");
    const terms = Array.isArray(curr.terms) && curr.terms.length
      ? curr.terms
      : [...new Set(currBooks.map((b) => String(b.term || "").trim()).filter(Boolean))];

    const filtered = selectedTerm === "all"
      ? currBooks
      : currBooks.filter((b) => String(b.term || "").trim() === selectedTerm);

    body.innerHTML = `
      ${terms.length ? `
        <div class="chips-rail" id="curr-terms-rail" style="margin-bottom:12px;">
          <button type="button" class="pill-chip ${selectedTerm === "all" ? "active" : ""}" data-curr-term="all">جميع الفصول</button>
          ${terms.map((t) => `<button type="button" class="pill-chip ${selectedTerm === t ? "active" : ""}" data-curr-term="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join("")}
        </div>` : ""}
      <div class="books-grid">
        ${filtered.length ? filtered.map((b) => `
          <article class="book-card glass-panel" data-open-book="${escapeHtml(b.id)}">
            <div class="book-cover-box">
              ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" alt="${escapeHtml(b.title)}" loading="lazy">` : `<span>${escapeHtml((b.title || "م").slice(0, 1))}</span>`}
              <span class="book-cover-badge free">${escapeHtml(b.term || "منهج")}</span>
            </div>
            <h4 class="book-card-title safe-text">${escapeHtml(b.title)}</h4>
            <span class="book-card-author safe-text">${escapeHtml(b.category || curr.stage || "")}</span>
          </article>`).join("") : `<div class="empty-state">لا توجد كتب مضافة في هذا الفصل الدراسي بعد.</div>`}
      </div>`;

    $$("#curr-terms-rail [data-curr-term]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedTerm = btn.dataset.currTerm;
        renderCurrBooksPane(curr, currBooks);
      });
    });
  }

  function renderReviewSheetPane(curr, currBooks) {
    const body = $("curr-sub-body");
    const bookIds = new Set(currBooks.map((b) => b.id));
    const currHighlights = state.highlights.filter((h) => h.bookId && bookIds.has(h.bookId));

    const grouped = new Map();
    currHighlights.forEach((h) => {
      const k = h.bookTitle || "مادة دراسية";
      if (!grouped.has(k)) grouped.set(k, []);
      grouped.get(k).push(h);
    });

    body.innerHTML = `
      <div class="detail-card glass-panel">
        <div class="section-head">
          <h3>مولّد ورقة المراجعة (${currHighlights.length} تظليل)</h3>
          ${currHighlights.length ? `
            <button type="button" id="btn-print-review-sheet" class="btn btn-primary btn-xs">
              <span class="ms-icon">print</span><span>طباعة / حفظ PDF</span>
            </button>` : ""}
        </div>
        ${currHighlights.length ? Array.from(grouped.entries()).map(([title, items]) => `
          <div class="glass-inset" style="padding:12px 14px;margin-bottom:10px;">
            <strong style="display:block;color:var(--brand);margin-bottom:8px;">${escapeHtml(title)}</strong>
            <ul style="margin:0;padding-right:18px;line-height:1.8;font-size:0.86rem;">
              ${items.map((it) => `<li>${escapeHtml(it.text)} ${it.page ? `<span class="field-hint">(ص ${it.page})</span>` : ""}</li>`).join("")}
            </ul>
          </div>`).join("") : `<div class="empty-state">ظلّل أهم التعاريف والقوانين داخل كتب المنهج، وستتجمع هنا تلقائياً كورقة مراجعة مرتبة جاهزة للطباعة.</div>`}
      </div>`;

    $("btn-print-review-sheet")?.addEventListener("click", () => {
      const win = window.open("", "_blank");
      if (!win) return showToast("اسمح بالنوافذ المنبثقة للطباعة", "", "warning");
      const content = Array.from(grouped.entries()).map(([title, items]) =>
        `<h3>${escapeHtml(title)}</h3><ul>${items.map((it) => `<li>${escapeHtml(it.text)} ${it.page ? `(صفحة ${it.page})` : ""}</li>`).join("")}</ul>`
      ).join("");
      win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>ورقة مراجعة - ${escapeHtml(curr.name)}</title><style>body{font-family:Tajawal,sans-serif;padding:24px;line-height:1.9;color:#111}h2{border-bottom:2px solid #1e3a5f;padding-bottom:8px}h3{color:#1e3a5f;margin-top:20px}li{margin-bottom:6px}</style></head><body><h2>ورقة المراجعة — ${escapeHtml(curr.name)}</h2>${content}</body></html>`);
      win.document.close();
      win.print();
    });
  }

  function renderFlashcardsPane() {
    const body = $("curr-sub-body");
    const cards = getFlashcards();
    if (flashIndex >= cards.length) flashIndex = 0;
    const cur = cards[flashIndex] || null;

    body.innerHTML = `
      <div class="detail-card glass-panel">
        <div class="section-head"><h3>بطاقات الاستذكار والاختبار الذاتي (${cards.length})</h3></div>
        ${cur ? `
          <div id="flashcard-stage" class="glass-inset" style="padding:26px 18px;text-align:center;cursor:pointer;min-height:130px;display:flex;flex-direction:column;justify-content:center;margin-bottom:12px;">
            <span class="pill-tag ${flashFlipped ? "pill-ok" : "pill-accent"}" style="margin:0 auto 10px;">${flashFlipped ? "الإجابة" : "السؤال (اضغط لقلب البطاقة)"}</span>
            <strong class="safe-text" style="font-size:1.05rem;line-height:1.7;">${escapeHtml(flashFlipped ? cur.answer : cur.question)}</strong>
          </div>
          <div class="inline-actions" style="justify-content:space-between;margin-bottom:16px;">
            <button type="button" id="btn-fc-prev" class="btn btn-ghost btn-xs">السابقة</button>
            <span class="field-hint">${flashIndex + 1} / ${cards.length}</span>
            <div class="inline-actions">
              <button type="button" id="btn-fc-del" class="btn btn-danger btn-xs">حذف</button>
              <button type="button" id="btn-fc-next" class="btn btn-soft btn-xs">التالية</button>
            </div>
          </div>` : `<div class="empty-state" style="margin-bottom:14px;">أضف أول بطاقة استذكار (سؤال وجواب) لاختبار حفظك بسرعة.</div>`}

        <form id="form-add-flashcard" class="form-stack">
          <div class="form-grid-2">
            <input type="text" id="fc-q" class="input" required placeholder="السؤال أو المصطلح...">
            <input type="text" id="fc-a" class="input" required placeholder="الإجابة المختصرة...">
          </div>
          <button type="submit" class="btn btn-primary btn-sm">إضافة بطاقة استذكار</button>
        </form>
      </div>`;

    $("flashcard-stage")?.addEventListener("click", () => { flashFlipped = !flashFlipped; renderFlashcardsPane(); });
    $("btn-fc-prev")?.addEventListener("click", () => { flashIndex = (flashIndex - 1 + cards.length) % cards.length; flashFlipped = false; renderFlashcardsPane(); });
    $("btn-fc-next")?.addEventListener("click", () => { flashIndex = (flashIndex + 1) % cards.length; flashFlipped = false; renderFlashcardsPane(); });
    $("btn-fc-del")?.addEventListener("click", () => {
      const next = cards.filter((_, i) => i !== flashIndex);
      saveFlashcards(next);
      flashIndex = 0;
      flashFlipped = false;
      renderFlashcardsPane();
    });
    $("form-add-flashcard")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = $("fc-q").value.trim();
      const a = $("fc-a").value.trim();
      if (!q || !a) return;
      const next = [...cards, { id: Date.now().toString(36), question: q, answer: a }];
      saveFlashcards(next);
      flashIndex = next.length - 1;
      flashFlipped = false;
      renderFlashcardsPane();
      showToast("أُضيفت البطاقة", "", "success", 1600);
    });
  }

  function renderPlannerPane() {
    const body = $("curr-sub-body");
    const plan = getWeekPlan();

    body.innerHTML = `
      <div class="detail-card glass-panel">
        <div class="section-head">
          <h3>المخطط الأسبوعي للمذاكرة</h3>
          <button type="button" id="btn-save-weekplan" class="btn btn-primary btn-xs">حفظ الجدول</button>
        </div>
        <div class="form-stack">
          ${DAYS_AR.map((day, idx) => `
            <div class="field">
              <label for="plan-day-${idx}">${day}</label>
              <input type="text" id="plan-day-${idx}" class="input" value="${escapeHtml(plan[idx] || "")}" placeholder="المواد والمهام المخطط لمذاكرتها يوم ${day}...">
            </div>`).join("")}
        </div>
      </div>`;

    $("btn-save-weekplan")?.addEventListener("click", () => {
      const next = {};
      DAYS_AR.forEach((_, idx) => { next[idx] = ($(`plan-day-${idx}`)?.value || "").trim(); });
      saveWeekPlan(next);
      showToast("تم حفظ مخططك الأسبوعي", "", "success", 2000);
    });
  }

  function renderEvaluatePane(currBooks, eduCard) {
    const body = $("curr-sub-body");
    if (!currBooks.length) {
      body.innerHTML = `<div class="empty-state">لا توجد كتب في هذا المنهج لتقييمها حالياً.</div>`;
      return;
    }

    body.innerHTML = `
      <div class="detail-card glass-panel">
        <div class="section-head"><h3>التقييم التربوي للكتاب الدراسي</h3></div>
        <p class="field-hint" style="margin-bottom:12px;">
          يُوثَّق تقييمك تلقائياً ببيانات بطاقتك التعليمية (<strong>${escapeHtml(eduCard.schoolName)} — ${escapeHtml(eduCard.city)}</strong>) لمساعدة الجهات التعليمية على تطوير المناهج.
        </p>
        <form id="form-edu-eval" class="form-stack">
          <div class="field">
            <label for="eval-book-id">اختر الكتاب الدراسي</label>
            <select id="eval-book-id" class="input">
              ${currBooks.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)}</option>`).join("")}
            </select>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="eval-clarity">وضوح الشرح والأمثلة (1–5)</label>
              <input type="number" id="eval-clarity" class="input" min="1" max="5" value="5" required>
            </div>
            <div class="field">
              <label for="eval-exercises">جودة التمارين والأنشطة (1–5)</label>
              <input type="number" id="eval-exercises" class="input" min="1" max="5" value="4" required>
            </div>
          </div>
          <div class="field">
            <label for="eval-level">ملاءمة الكتاب لمستوى الصف (1–5)</label>
            <input type="number" id="eval-level" class="input" min="1" max="5" value="5" required>
          </div>
          <div class="field">
            <label for="eval-note">ملاحظات تربوية أو مقترحات تطوير (اختياري)</label>
            <textarea id="eval-note" class="input textarea" rows="3" placeholder="اكتب ملاحظاتك بموضوعية..."></textarea>
          </div>
          <button type="submit" id="btn-submit-edu-eval" class="btn btn-primary">إرسال التقييم التربوي</button>
        </form>
      </div>`;

    $("form-edu-eval")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.user) return;
      const btn = $("btn-submit-edu-eval");
      await withLock("edu_eval", btn, async () => {
        const bookId = $("eval-book-id").value;
        await setDoc(doc(db, "books", bookId, "eduEvaluations", state.user.uid), {
          uid: state.user.uid,
          country: eduCard.country,
          region: eduCard.region,
          city: eduCard.city,
          grade: eduCard.grade || "",
          schoolName: eduCard.schoolName,
          clarity: Math.min(5, Math.max(1, Number($("eval-clarity").value) || 5)),
          exercises: Math.min(5, Math.max(1, Number($("eval-exercises").value) || 4)),
          level: Math.min(5, Math.max(1, Number($("eval-level").value) || 5)),
          note: $("eval-note").value.trim(),
          updatedAt: serverTimestamp()
        }, { merge: true });
        $("eval-note").value = "";
        showToast("تم توثيق تقييمك التربوي بنجاح", "يُدرج تلقائياً في تقارير الجهات التعليمية دون تكرار.", "success");
      });
    });
  }

  function bind() {
    $("form-edu-card")?.addEventListener("submit", saveEduCardForm);
  }

  return { bind, render, openEduCardModal };
}
