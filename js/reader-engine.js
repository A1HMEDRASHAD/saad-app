/**
 * منصة «ص» الجامعة — محرك القراءة الذكي (js/reader-engine.js) v5.0
 * - دعم PDF (عبر PDF.js) و EPUB (عبر ePub.js) من الخزنة الأوفلاين أو الملفات المحلية أو الجسر السحابي (/read)
 * - معالج متقدم لإصلاح تقطّع الحروف العربية (Presentation Forms + دمج الحروف المتفرقة + اتجاه RTL) عند النسخ والتظليل
 * - تظليل مرئي ثابت فوق الكلمات في موضعها (إحداثيات نسبية لـ PDF + تعليقات CFI لـ EPUB)
 * - ذاكرة قارئ ذكية لكل كتاب (وضع التمرير لـ PDF وتقليب الصفحات لـ EPUB، المظهر، وحجم الخط)
 * - مزامنة موضع القراءة والتظليلات سحابياً عبر الأجهزة
 */

import {
  db,
  collection,
  doc,
  setDoc,
  addDoc,
  deleteDoc,
  serverTimestamp,
  state,
  $,
  $$,
  escapeHtml,
  getBridgeUrl,
  showToast,
  copyText,
  SaadDB
} from "./core.js";

const PDFJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const JSZIP_URL = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
const EPUBJS_URL = "https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js";

const loadedScripts = new Set();
function loadExternalScript(src) {
  if (loadedScripts.has(src)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => { loadedScripts.add(src); resolve(); };
    s.onerror = () => reject(new Error(`تعذّر تحميل المكتبة: ${src}`));
    document.head.appendChild(s);
  });
}

/* ==========================================================================
   معالج إصلاح تقطّع الحروف العربية في طبقات نص PDF عند النسخ والتظليل
   ========================================================================== */

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;
const ARABIC_SINGLE_SEPARATED_RE = /([\u0621-\u064A])\s+(?=[\u0621-\u064A](?:\s+[\u0621-\u064A]){1,})/g;

export function normalizeExtractedArabicText(raw) {
  if (!raw) return "";
  let text = String(raw)
    // تحويل أشكال العرض العربية المنفصلة (Presentation Forms A/B) إلى حروف عربية قياسية متصلة
    .normalize("NFKC")
    // إزالة رموز الاتجاه الخفية وعلامات الربط الشاذة
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    // توحيد المسافات والأسطر المكسورة
    .replace(/[ \t]+/g, " ")
    .replace(/\r?\n[ \t]*/g, "\n")
    .trim();

  // دمج الحروف العربية المفصولة بمسافات شاذة داخل الكلمة الواحدة (مثل: ا ل ك ت ا ب)
  const lines = text.split("\n").map((line) => {
    const tokens = line.split(" ").filter(Boolean);
    if (!tokens.length) return "";
    // إذا كانت غالبية المقاطع عبارة عن حرف عربي واحد فقط، ندمج الحروف المتتابعة بذكاء
    const singleArCount = tokens.filter((t) => t.length === 1 && ARABIC_CHAR_RE.test(t)).length;
    if (singleArCount >= 3 && singleArCount / tokens.length > 0.45) {
      let merged = "";
      for (let i = 0; i < tokens.length; i++) {
        const cur = tokens[i];
        const prev = tokens[i - 1] || "";
        const isSingleAr = cur.length === 1 && ARABIC_CHAR_RE.test(cur);
        const prevSingleAr = prev.length === 1 && ARABIC_CHAR_RE.test(prev);
        if (i > 0 && !(isSingleAr && prevSingleAr)) merged += " ";
        merged += cur;
      }
      return merged.trim();
    }
    return line.replace(ARABIC_SINGLE_SEPARATED_RE, "$1");
  });

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function createReaderEngineModule({ onProgressUpdated, onOpenTweetWithQuote }) {
  let activeBook = null;
  let activeOpts = { isLocal: false, previewPercent: 0 };
  let activeFormat = "pdf";
  let pdfDoc = null;
  let epubBook = null;
  let epubRendition = null;

  let currentPage = 1;
  let totalPages = 1;
  let maxAllowedPage = 1;
  let currentCfi = "";

  let readerMode = "scroll"; // scroll | page
  let readerTheme = "ivory"; // ivory | sepia | dark
  let readerFontSize = 105; // % لملفات EPUB أو مقياس تكبير لـ PDF

  let pendingSelection = null; // { text, page, rects, cfiRange }
  let progressSyncTimer = null;

  /* ==========================================================================
     ذاكرة القارئ الذكية لكل كتاب + تخزين التظليلات محلياً وسحابياً
     ========================================================================== */

  function getBookPrefsKey(bookId) {
    return `saad_rprefs_${bookId}`;
  }

  function loadBookReaderPrefs(bookId, fmt) {
    try {
      const saved = JSON.parse(localStorage.getItem(getBookPrefsKey(bookId)) || "null");
      if (saved) {
        readerMode = saved.mode || (fmt === "epub" ? "page" : "scroll");
        readerTheme = saved.theme || getAutoDayNightTheme();
        readerFontSize = Number(saved.fontSize) || 105;
        return;
      }
    } catch { /* ignore */ }
    readerMode = fmt === "epub" ? "page" : "scroll";
    readerTheme = getAutoDayNightTheme();
    readerFontSize = 105;
  }

  function getAutoDayNightTheme() {
    if (document.body.classList.contains("app-dark")) return "dark";
    const h = new Date().getHours();
    return (h >= 21 || h < 6) ? "dark" : "ivory";
  }

  function saveBookReaderPrefs() {
    if (!activeBook) return;
    localStorage.setItem(getBookPrefsKey(activeBook.id), JSON.stringify({
      mode: readerMode,
      theme: readerTheme,
      fontSize: readerFontSize
    }));
  }

  function getLocalHighlightsKey(bookId) {
    return `saad_hl_local_${state.activeProfileId}_${bookId}`;
  }

  function getBookHighlights(bookId) {
    const cloud = state.highlights.filter((h) => h.bookId === bookId);
    let local = [];
    try { local = JSON.parse(localStorage.getItem(getLocalHighlightsKey(bookId)) || "[]"); } catch { local = []; }
    const map = new Map();
    [...local, ...cloud].forEach((h) => {
      const key = h.id || `${h.page}_${h.text?.slice(0, 30)}`;
      map.set(key, h);
    });
    return Array.from(map.values());
  }

  async function saveHighlightRecord(record) {
    const localKey = getLocalHighlightsKey(record.bookId);
    let local = [];
    try { local = JSON.parse(localStorage.getItem(localKey) || "[]"); } catch { local = []; }
    const tempId = `hl_${Date.now().toString(36)}`;
    const entry = { id: tempId, ...record, createdAt: Date.now() };
    local.unshift(entry);
    localStorage.setItem(localKey, JSON.stringify(local.slice(0, 200)));

    if (state.user) {
      try {
        const ref = await addDoc(collection(db, "users", state.user.uid, "highlights"), {
          ...record,
          profileId: state.activeProfileId,
          createdAt: serverTimestamp()
        });
        entry.id = ref.id;
        state.highlights.unshift(entry);
      } catch {
        state.highlights.unshift(entry);
      }
    } else {
      state.highlights.unshift(entry);
    }
    return entry;
  }

  /* ==========================================================================
     فتح الكتاب (أوفلاين أولاً ← محلي ← الجسر السحابي /read بالتوكن)
     ========================================================================== */

  async function resolveBookArrayBuffer(book, opts) {
    // 1. ملف محلي من جهاز المستخدم
    if (opts.isLocal || book.isLocal) {
      if (book.blob) return await book.blob.arrayBuffer();
      const rec = await SaadDB.get("local_books", book.id);
      if (rec?.blob) return await rec.blob.arrayBuffer();
      throw new Error("لم يُعثر على الملف المحلي في ذاكرة الجهاز.");
    }

    // 2. نسخة محفوظة أوفلاين
    const offline = await SaadDB.get("offline_books", book.id);
    if (offline?.blob) {
      return await offline.blob.arrayBuffer();
    }

    // 3. البث المحمي من الجسر السحابي (/read?bookId=...)
    const headers = {};
    if (state.user) {
      const token = await state.user.getIdToken();
      headers.Authorization = `Bearer ${token}`;
    }
    const prevQuery = opts.previewPercent > 0 ? "&preview=1" : "";
    const url = `${getBridgeUrl()}/read?bookId=${encodeURIComponent(book.id)}${prevQuery}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `تعذّر جلب ملف الكتاب (رمز ${res.status}).`);
    }
    const ct = (res.headers.get("Content-Type") || "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) {
      const txt = await res.text().catch(() => "");
      let msg = "استجاب الخادم بمحتوى غير صالح للعرض.";
      try { msg = JSON.parse(txt).error || msg; } catch { /* ignore */ }
      throw new Error(msg);
    }
    const fmtHeader = res.headers.get("X-Book-Format");
    if (fmtHeader === "epub" || fmtHeader === "pdf") activeFormat = fmtHeader;
    return await res.arrayBuffer();
  }

  async function openReader(book, opts = { isLocal: false, previewPercent: 0 }) {
    if (!book) return;
    cleanupReaderState();

    activeBook = book;
    activeOpts = { isLocal: Boolean(opts.isLocal || book.isLocal), previewPercent: Number(opts.previewPercent) || 0 };
    activeFormat = String(book.format || "pdf").toLowerCase() === "epub" ? "epub" : "pdf";
    loadBookReaderPrefs(book.id, activeFormat);

    const overlay = $("reader-overlay");
    overlay.classList.remove("hidden");
    overlay.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    $("reader-book-title").textContent = book.title || "كتاب";
    $("reader-page-meta").textContent = "جاري التحميل...";
    applyReaderThemeUi();
    applyReaderModeButtons();

    const prevBar = $("reader-preview-banner");
    if (activeOpts.previewPercent > 0) {
      prevBar.textContent = `وضع المعاينة المجانية (حتى ${activeOpts.previewPercent}% من الكتاب) — اشترك لفتح الكتاب كاملاً.`;
      prevBar.classList.remove("hidden");
    } else {
      prevBar.classList.add("hidden");
    }

    $("pdf-viewport").innerHTML = `<div class="empty-state" style="margin-top:40px;">جاري تجهيز صفحات الكتاب...</div>`;
    $("pdf-viewport").classList.remove("hidden");
    $("epub-viewport").classList.add("hidden");

    try {
      const buffer = await resolveBookArrayBuffer(book, activeOpts);
      const savedProg = state.readingProgress?.[book.id] || JSON.parse(localStorage.getItem(`saad_prog_${book.id}`) || "null");

      if (activeFormat === "epub") {
        await mountEpubReader(buffer, savedProg);
      } else {
        await mountPdfReader(buffer, savedProg);
      }
      renderTocDrawer();
    } catch (err) {
      $("pdf-viewport").innerHTML = `
        <div class="empty-state" style="margin-top:40px;max-width:440px;">
          <strong style="display:block;margin-bottom:6px;color:var(--danger);">تعذّر فتح الكتاب</strong>
          <span>${escapeHtml(err.message)}</span>
        </div>`;
      showToast("تعذّر فتح الكتاب", err.message, "error", 4500);
    }
  }

  /* ==========================================================================
     محرك PDF (تمرير متصل أو صفحة بصفحة + تظليل مرئي ثابت + طبقة نص عربية سليمة)
     ========================================================================== */

  async function mountPdfReader(arrayBuffer, savedProg) {
    if (!window.pdfjsLib) await loadExternalScript(PDFJS_URL);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;

    const loadingTask = window.pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    pdfDoc = await loadingTask.promise;
    totalPages = pdfDoc.numPages || 1;
    maxAllowedPage = activeOpts.previewPercent > 0
      ? Math.max(1, Math.ceil((totalPages * activeOpts.previewPercent) / 100))
      : totalPages;

    currentPage = Math.min(maxAllowedPage, Math.max(1, Number(savedProg?.page) || 1));

    $("epub-viewport").classList.add("hidden");
    $("pdf-viewport").classList.remove("hidden");
    $("reader-progress-range").max = String(maxAllowedPage);
    $("reader-progress-range").value = String(currentPage);

    await renderPdfView();
    updatePageMetaUi();
  }

  async function renderPdfView() {
    if (!pdfDoc) return;
    const viewportEl = $("pdf-viewport");
    viewportEl.innerHTML = "";

    if (readerMode === "page") {
      await appendPdfPage(currentPage, viewportEl);
      $("reader-stage").scrollTop = 0;
    } else {
      // في التمرير المتصل نعرض نافذة ذكية حول الصفحة الحالية مع زر تحميل الصفحات التالية لحفظ الذاكرة
      const start = Math.max(1, currentPage - 1);
      const end = Math.min(maxAllowedPage, start + 6);
      for (let p = start; p <= end; p++) {
        await appendPdfPage(p, viewportEl);
      }
      if (end < maxAllowedPage) {
        const moreBtn = document.createElement("button");
        moreBtn.type = "button";
        moreBtn.className = "btn btn-soft btn-sm";
        moreBtn.textContent = `تحميل الصفحات التالية (${end + 1} – ${Math.min(maxAllowedPage, end + 8)})`;
        moreBtn.addEventListener("click", async () => {
          moreBtn.remove();
          const nextEnd = Math.min(maxAllowedPage, end + 8);
          for (let p = end + 1; p <= nextEnd; p++) await appendPdfPage(p, viewportEl);
          if (nextEnd < maxAllowedPage) {
            currentPage = nextEnd;
            renderPdfView();
          }
        });
        viewportEl.appendChild(moreBtn);
      }
    }
  }

  async function appendPdfPage(pageNum, container) {
    const page = await pdfDoc.getPage(pageNum);
    const stageW = Math.min(window.innerWidth - 24, 780);
    const unscaled = page.getViewport({ scale: 1 });
    const baseScale = (stageW / unscaled.width) * (readerFontSize / 100);
    const viewport = page.getViewport({ scale: Math.max(0.8, Math.min(2.6, baseScale)) });

    const wrap = document.createElement("div");
    wrap.className = "pdf-page-wrap";
    wrap.dataset.page = String(pageNum);
    wrap.style.width = `${viewport.width}px`;
    wrap.style.height = `${viewport.height}px`;

    const canvas = document.createElement("canvas");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    wrap.appendChild(canvas);

    // طبقة التظليل المرئي الثابت فوق الكلمات
    const hlLayer = document.createElement("div");
    hlLayer.className = "pdf-highlights-layer";
    wrap.appendChild(hlLayer);

    // طبقة النص للتحديد والنسخ السليم
    const textLayer = document.createElement("div");
    textLayer.className = "pdf-text-layer";
    wrap.appendChild(textLayer);
    container.appendChild(wrap);

    await page.render({ canvasContext: ctx, viewport }).promise;

    try {
      const textContent = await page.getTextContent();
      textContent.items.forEach((item) => {
        if (!item.str) return;
        const tx = window.pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
        const span = document.createElement("span");
        span.textContent = item.str;
        span.style.left = `${tx[4]}px`;
        span.style.top = `${tx[5] - fontHeight}px`;
        span.style.fontSize = `${fontHeight}px`;
        span.style.fontFamily = "sans-serif";
        textLayer.appendChild(span);
      });
    } catch { /* ignore scanned pages */ }

    paintPdfPageHighlights(wrap, pageNum);
  }

  function paintPdfPageHighlights(pageWrap, pageNum) {
    if (!activeBook) return;
    const layer = pageWrap.querySelector(".pdf-highlights-layer");
    if (!layer) return;
    layer.innerHTML = "";
    const list = getBookHighlights(activeBook.id).filter((h) => Number(h.page) === Number(pageNum) && Array.isArray(h.rects));
    list.forEach((h) => {
      h.rects.forEach((r) => {
        const div = document.createElement("div");
        div.className = `pdf-hl-rect hl-${h.color || "yellow"}`;
        div.style.left = `${r.x}%`;
        div.style.top = `${r.y}%`;
        div.style.width = `${r.w}%`;
        div.style.height = `${r.h}%`;
        layer.appendChild(div);
      });
    });
  }

  /* ==========================================================================
     محرك EPUB (الخطوط العربية، المظهر، التظليل الثابت بـ CFI)
     ========================================================================== */

  async function mountEpubReader(arrayBuffer, savedProg) {
    if (!window.JSZip) await loadExternalScript(JSZIP_URL);
    if (!window.ePub) await loadExternalScript(EPUBJS_URL);

    $("pdf-viewport").classList.add("hidden");
    const epubEl = $("epub-viewport");
    epubEl.innerHTML = "";
    epubEl.classList.remove("hidden");

    epubBook = window.ePub(arrayBuffer);
    epubRendition = epubBook.renderTo(epubEl, {
      width: "100%",
      height: "100%",
      spread: "none",
      flow: readerMode === "scroll" ? "scrolled-doc" : "paginated"
    });

    applyEpubStyle();

    const startLoc = savedProg?.cfi || undefined;
    await epubRendition.display(startLoc);

    // إعادة رسم التظليلات المحفوظة فوق نصوص EPUB
    getBookHighlights(activeBook.id).forEach((h) => {
      if (h.cfiRange) applyEpubAnnotation(h.cfiRange, h.color || "yellow");
    });

    epubRendition.on("selected", (cfiRange, contents) => {
      const selText = normalizeExtractedArabicText(contents.window.getSelection()?.toString() || "");
      if (!selText) return;
      pendingSelection = { text: selText, page: currentPage, cfiRange, rects: [] };
      showHighlightBar();
    });

    epubRendition.on("relocated", (location) => {
      currentCfi = location?.start?.cfi || "";
      const pct = epubBook.locations?.percentageFromCfi
        ? Math.round((epubBook.locations.percentageFromCfi(currentCfi) || 0) * 100)
        : 0;
      currentPage = Math.max(1, pct);
      totalPages = 100;
      maxAllowedPage = activeOpts.previewPercent > 0 ? activeOpts.previewPercent : 100;
      if (activeOpts.previewPercent > 0 && pct > maxAllowedPage) {
        showToast("انتهت المعاينة المجانية", "اشترك لمتابعة قراءة الكتاب كاملاً.", "info");
        epubRendition.prev();
        return;
      }
      $("reader-progress-range").max = "100";
      $("reader-progress-range").value = String(pct);
      $("reader-page-meta").textContent = `${pct}%`;
      scheduleProgressSave(pct, currentCfi);
    });

    epubBook.ready.then(() => epubBook.locations.generate(1200)).catch(() => {});
  }

  function applyEpubStyle() {
    if (!epubRendition) return;
    const palette = readerTheme === "dark"
      ? { bg: "#0f141c", color: "#e5ecf4" }
      : (readerTheme === "sepia" ? { bg: "#f2e7d3", color: "#3d2e1e" } : { bg: "#f8f5ef", color: "#1b1f24" });

    epubRendition.themes.default({
      body: {
        background: `${palette.bg} !important`,
        color: `${palette.color} !important`,
        "font-family": "'Amiri', 'Tajawal', serif !important",
        "font-size": `${readerFontSize}% !important`,
        "line-height": "1.9 !important",
        direction: "rtl !important"
      }
    });
  }

  function applyEpubAnnotation(cfiRange, color) {
    if (!epubRendition) return;
    const fillMap = {
      yellow: "rgba(250, 204, 21, 0.45)",
      green: "rgba(74, 222, 128, 0.40)",
      blue: "rgba(96, 165, 250, 0.40)",
      rose: "rgba(251, 113, 133, 0.40)"
    };
    try {
      epubRendition.annotations.highlight(cfiRange, {}, () => {}, "", { fill: fillMap[color] || fillMap.yellow });
    } catch { /* ignore */ }
  }

  /* ==========================================================================
     التقاط التحديد في PDF + شريط التظليل العائم والنسخ السليم
     ========================================================================== */

  function handlePdfSelectionChange() {
    if (!activeBook || activeFormat !== "pdf") return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;

    const range = sel.getRangeAt(0);
    const pageWrap = range.commonAncestorContainer?.nodeType === 1
      ? range.commonAncestorContainer.closest(".pdf-page-wrap")
      : range.commonAncestorContainer?.parentElement?.closest(".pdf-page-wrap");
    if (!pageWrap) return;

    const cleaned = normalizeExtractedArabicText(sel.toString());
    if (!cleaned || cleaned.length < 2) return;

    const pageRect = pageWrap.getBoundingClientRect();
    const clientRects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
    const normRects = clientRects.map((r) => ({
      x: Number((((r.left - pageRect.left) / pageRect.width) * 100).toFixed(2)),
      y: Number((((r.top - pageRect.top) / pageRect.height) * 100).toFixed(2)),
      w: Number(((r.width / pageRect.width) * 100).toFixed(2)),
      h: Number(((r.height / pageRect.height) * 100).toFixed(2))
    }));

    pendingSelection = {
      text: cleaned,
      page: Number(pageWrap.dataset.page) || currentPage,
      rects: normRects,
      cfiRange: ""
    };
    showHighlightBar();
  }

  function showHighlightBar() {
    const bar = $("reader-highlight-bar");
    if (!bar) return;
    const canTweet = state.isAdmin || Boolean(state.userDoc?.canPost);
    $("btn-hl-tweet")?.classList.toggle("hidden", !canTweet);
    bar.classList.remove("hidden");
  }

  function hideHighlightBar() {
    $("reader-highlight-bar")?.classList.add("hidden");
    pendingSelection = null;
  }

  async function applyHighlightColor(color) {
    if (!pendingSelection || !activeBook) return;
    const rec = {
      bookId: activeBook.id,
      bookTitle: activeBook.title || "كتاب",
      page: pendingSelection.page,
      text: pendingSelection.text,
      color,
      rects: pendingSelection.rects || [],
      cfiRange: pendingSelection.cfiRange || ""
    };
    await saveHighlightRecord(rec);

    if (activeFormat === "pdf") {
      const wrap = document.querySelector(`.pdf-page-wrap[data-page="${rec.page}"]`);
      if (wrap) paintPdfPageHighlights(wrap, rec.page);
    } else if (rec.cfiRange) {
      applyEpubAnnotation(rec.cfiRange, color);
    }

    window.getSelection()?.removeAllRanges();
    hideHighlightBar();
    renderTocDrawer();
    showToast("تم تثبيت التظليل في مكانه", "حُفظ أيضاً في «اقتباساتي وإشاراتي».", "success", 2200);
  }

  /* ==========================================================================
     حفظ التقدم والمزامنة السحابية + التنقل والإعدادات
     ========================================================================== */

  function updatePageMetaUi() {
    const pct = totalPages > 0 ? Math.round((currentPage / totalPages) * 100) : 0;
    $("reader-page-meta").textContent = `${currentPage} / ${totalPages} (${pct}%)`;
    $("reader-progress-range").value = String(currentPage);
    scheduleProgressSave(pct, currentCfi);
  }

  function scheduleProgressSave(percent, cfi = "") {
    if (!activeBook) return;
    const payload = {
      bookId: activeBook.id,
      page: currentPage,
      totalPages,
      percent: Math.min(100, Math.max(0, Number(percent) || 0)),
      cfi,
      updatedAt: Date.now()
    };
    localStorage.setItem(`saad_prog_${activeBook.id}`, JSON.stringify(payload));
    state.readingProgress[activeBook.id] = payload;

    clearTimeout(progressSyncTimer);
    progressSyncTimer = setTimeout(async () => {
      if (state.user && !activeOpts.isLocal) {
        await setDoc(doc(db, "users", state.user.uid), {
          readingProgress: { [activeBook.id]: payload },
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }
      onProgressUpdated?.();
    }, 1200);
  }

  async function goToPage(targetPage) {
    if (activeFormat === "epub" && epubRendition) {
      if (targetPage > currentPage) await epubRendition.next();
      else await epubRendition.prev();
      return;
    }
    const clamped = Math.min(maxAllowedPage, Math.max(1, Number(targetPage) || 1));
    if (targetPage > maxAllowedPage && activeOpts.previewPercent > 0) {
      showToast("انتهت صفحات المعاينة المجانية", "اشترك لمتابعة الكتاب كاملاً.", "info");
    }
    currentPage = clamped;
    await renderPdfView();
    updatePageMetaUi();
  }

  function applyReaderThemeUi() {
    $("reader-overlay")?.setAttribute("data-theme", readerTheme);
    $$(".rtheme-btn").forEach((b) => b.classList.toggle("active", b.dataset.rtheme === readerTheme));
    applyEpubStyle();
  }

  function applyReaderModeButtons() {
    $("btn-reader-mode-page")?.classList.toggle("btn-soft", readerMode === "page");
    $("btn-reader-mode-page")?.classList.toggle("btn-ghost", readerMode !== "page");
    $("btn-reader-mode-scroll")?.classList.toggle("btn-soft", readerMode === "scroll");
    $("btn-reader-mode-scroll")?.classList.toggle("btn-ghost", readerMode !== "scroll");
  }

  function renderTocDrawer() {
    const listEl = $("reader-toc-list");
    if (!listEl || !activeBook) return;
    const hls = getBookHighlights(activeBook.id);
    if (!hls.length) {
      listEl.innerHTML = `<div class="empty-state">لا توجد تظليلات أو إشارات مرجعية لهذا الكتاب بعد.</div>`;
      return;
    }
    listEl.innerHTML = hls.map((h) => `
      <div class="glass-inset" style="padding:10px 12px;cursor:pointer;" data-jump-hl-page="${escapeHtml(h.page || 1)}" data-jump-hl-cfi="${escapeHtml(h.cfiRange || "")}">
        <div class="inline-actions" style="justify-content:space-between;margin-bottom:4px;">
          <span class="pill-tag pill-accent">${h.page ? `صفحة ${h.page}` : "إشارة"}</span>
          <span class="field-hint">${h.color === "bookmark" ? "إشارة مرجعية" : "تظليل"}</span>
        </div>
        <div class="safe-text" style="font-size:0.84rem;line-height:1.55;">${escapeHtml(h.text || "")}</div>
      </div>`).join("");
  }

  function cleanupReaderState() {
    clearTimeout(progressSyncTimer);
    hideHighlightBar();
    $("reader-settings-sheet")?.classList.add("hidden");
    $("reader-toc-sheet")?.classList.add("hidden");
    if (epubRendition) { try { epubRendition.destroy(); } catch { /* ignore */ } epubRendition = null; }
    if (epubBook) { try { epubBook.destroy(); } catch { /* ignore */ } epubBook = null; }
    if (pdfDoc) { try { pdfDoc.destroy(); } catch { /* ignore */ } pdfDoc = null; }
    activeBook = null;
  }

  function closeReader() {
    cleanupReaderState();
    const overlay = $("reader-overlay");
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    onProgressUpdated?.();
  }

  function bind() {
    $("btn-reader-close")?.addEventListener("click", closeReader);
    $("btn-reader-prev")?.addEventListener("click", () => goToPage(currentPage - 1));
    $("btn-reader-next")?.addEventListener("click", () => goToPage(currentPage + 1));
    $("reader-progress-range")?.addEventListener("change", (e) => goToPage(Number(e.target.value)));

    // النقر في وسط الصفحة يُخفي/يُظهر أشرطة القارئ بهدوء (وضع الانغماس)
    $("reader-stage")?.addEventListener("click", (e) => {
      if (window.getSelection()?.toString()?.trim()) return;
      if (e.target.closest("button, a, input")) return;
      $("reader-overlay")?.classList.toggle("immersive");
      $("reader-settings-sheet")?.classList.add("hidden");
      $("reader-toc-sheet")?.classList.add("hidden");
    });

    // مراقبة التحديد في PDF
    document.addEventListener("mouseup", handlePdfSelectionChange);
    document.addEventListener("touchend", () => setTimeout(handlePdfSelectionChange, 120));

    $$(".hl-swatch[data-hl-color]").forEach((btn) => {
      btn.addEventListener("click", () => applyHighlightColor(btn.dataset.hlColor));
    });

    $("btn-hl-copy")?.addEventListener("click", () => {
      if (!pendingSelection?.text) return;
      copyText(pendingSelection.text, "تم نسخ النص العربي بشكل سليم");
      window.getSelection()?.removeAllRanges();
      hideHighlightBar();
    });

    $("btn-hl-tweet")?.addEventListener("click", () => {
      if (!pendingSelection?.text || !activeBook) return;
      const quote = {
        quoteType: "highlight",
        quoteText: pendingSelection.text,
        quoteAuthor: activeBook.title,
        bookId: activeBook.isLocal ? "" : activeBook.id
      };
      hideHighlightBar();
      closeReader();
      onOpenTweetWithQuote?.(quote);
    });

    $("btn-reader-bookmark")?.addEventListener("click", async () => {
      if (!activeBook) return;
      await saveHighlightRecord({
        bookId: activeBook.id,
        bookTitle: activeBook.title,
        page: currentPage,
        text: `إشارة مرجعية عند الصفحة ${currentPage}`,
        color: "bookmark",
        rects: [],
        cfiRange: currentCfi
      });
      renderTocDrawer();
      showToast("تمت إضافة إشارة مرجعية", "", "success", 1800);
    });

    $("btn-reader-settings")?.addEventListener("click", () => {
      $("reader-toc-sheet")?.classList.add("hidden");
      $("reader-settings-sheet")?.classList.toggle("hidden");
    });
    $("btn-close-reader-settings")?.addEventListener("click", () => $("reader-settings-sheet")?.classList.add("hidden"));

    $("btn-reader-toc")?.addEventListener("click", () => {
      $("reader-settings-sheet")?.classList.add("hidden");
      renderTocDrawer();
      $("reader-toc-sheet")?.classList.toggle("hidden");
    });
    $("btn-close-reader-toc")?.addEventListener("click", () => $("reader-toc-sheet")?.classList.add("hidden"));

    $("reader-toc-list")?.addEventListener("click", (e) => {
      const row = e.target.closest("[data-jump-hl-page]");
      if (!row) return;
      $("reader-toc-sheet")?.classList.add("hidden");
      if (activeFormat === "epub" && row.dataset.jumpHlCfi && epubRendition) {
        epubRendition.display(row.dataset.jumpHlCfi);
      } else {
        goToPage(Number(row.dataset.jumpHlPage) || 1);
      }
    });

    $$(".rtheme-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        readerTheme = btn.dataset.rtheme;
        applyReaderThemeUi();
        saveBookReaderPrefs();
      });
    });

    $("btn-reader-font-inc")?.addEventListener("click", () => {
      readerFontSize = Math.min(180, readerFontSize + 10);
      saveBookReaderPrefs();
      if (activeFormat === "epub") applyEpubStyle();
      else renderPdfView();
    });
    $("btn-reader-font-dec")?.addEventListener("click", () => {
      readerFontSize = Math.max(75, readerFontSize - 10);
      saveBookReaderPrefs();
      if (activeFormat === "epub") applyEpubStyle();
      else renderPdfView();
    });

    $("btn-reader-mode-page")?.addEventListener("click", () => {
      readerMode = "page";
      applyReaderModeButtons();
      saveBookReaderPrefs();
      if (activeFormat === "pdf") renderPdfView();
    });
    $("btn-reader-mode-scroll")?.addEventListener("click", () => {
      readerMode = "scroll";
      applyReaderModeButtons();
      saveBookReaderPrefs();
      if (activeFormat === "pdf") renderPdfView();
    });
  }

  return { bind, openReader, closeReader };
}
