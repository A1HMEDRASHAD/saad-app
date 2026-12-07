/**
 * منصة «ص» الجامعة — القارئ الاحترافي المتكامل (js/reader-engine.js) v5.2
 * - دعم PDF (مع خرائط الحروف العربية cMapUrl والخطوط القياسية + تتبع حي للصفحات أثناء التمرير) و EPUB
 * - منع تداخل العمليات عبر رمز جلسة وإلغاء المهام السابقة (AbortController + renderTask.cancel)
 * - حلقة التقدم الدائرية (%) + التكبير الدقيق (- 100% +) + الإخفاء التلقائي للأشرطة
 * - عدسة التركيز الذكية (Focus Lens) القابلة للتحريك وتغيير الارتفاع
 * - زر إخفاء/إظهار التظليلات + التقاط الاقتباس للكتب المصوّرة + البحث الذكي القابل للإلغاء داخل الصفحات
 * - المعجم الفوري للكلمات + مولّد بطاقة الاقتباس PNG + تصدير وحذف تظليلات الكتاب
 * - أجواء القراءة المحيطية المولّدة محلياً بدون إنترنت بتدرّج صوتي ناعم (Web Audio API)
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
  normalizeNameKey,
  smartMatchScore,
  openQuoteCardModal,
  recordReadingActivity,
  saveLocalPrefs,
  showToast,
  copyText,
  SaadDB
} from "./core.js";

const PDFJS_BASE = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174";
const PDFJS_URL = `${PDFJS_BASE}/pdf.min.js`;
const PDFJS_WORKER = `${PDFJS_BASE}/pdf.worker.min.js`;
const PDFJS_CMAPS = `${PDFJS_BASE}/cmaps/`;
const PDFJS_STDFONTS = `${PDFJS_BASE}/standard_fonts/`;
const JSZIP_URL = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
const EPUBJS_URL = "https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js";

const RING_CIRCUMFERENCE = 97.4;
const ALLOWED_HL_COLORS = new Set(["yellow", "green", "blue", "rose", "bookmark"]);
const ALLOWED_THEMES = new Set(["ivory", "sepia", "dark", "royal"]);

const loadedScripts = new Map();
function loadExternalScript(src) {
  if (loadedScripts.has(src)) return loadedScripts.get(src);
  const promise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.crossOrigin = "anonymous";
    s.onload = () => resolve();
    s.onerror = () => {
      loadedScripts.delete(src);
      reject(new Error(`تعذّر تحميل المكتبة: ${src}`));
    };
    document.head.appendChild(s);
  });
  loadedScripts.set(src, promise);
  return promise;
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function sanitizeHlColor(color) {
  const c = String(color || "yellow").trim();
  return ALLOWED_HL_COLORS.has(c) ? c : "yellow";
}

/* ==========================================================================
   معالج إصلاح تقطّع الحروف العربية في طبقات نص PDF عند النسخ والتظليل
   ========================================================================== */

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;
const ARABIC_SINGLE_SEPARATED_RE = /([\u0621-\u064A])\s+(?=[\u0621-\u064A](?:\s+[\u0621-\u064A]){1,})/g;

export function normalizeExtractedArabicText(raw) {
  if (!raw) return "";
  const text = String(raw)
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\r?\n[ \t]*/g, "\n")
    .trim();

  const lines = text.split("\n").map((line) => {
    const tokens = line.split(" ").filter(Boolean);
    if (!tokens.length) return "";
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

/* ==========================================================================
   مولّد الأجواء الصوتية المحيطية أوفلاين (Web Audio API — بدون ملفات خارجية)
   ========================================================================== */

class OfflineAmbientEngine {
  constructor() {
    this.ctx = null;
    this.gain = null;
    this.nodes = [];
    this.mode = "off";
  }

  stop() {
    const ctxRef = this.ctx;
    const gainRef = this.gain;
    const nodesRef = this.nodes;
    this.ctx = null;
    this.gain = null;
    this.nodes = [];
    this.mode = "off";

    if (ctxRef && gainRef) {
      try {
        const now = ctxRef.currentTime;
        gainRef.gain.cancelScheduledValues(now);
        gainRef.gain.setValueAtTime(gainRef.gain.value, now);
        gainRef.gain.linearRampToValueAtTime(0.0001, now + 0.18);
      } catch { /* ignore */ }
    }

    setTimeout(() => {
      nodesRef.forEach((n) => {
        try { n.stop?.(); } catch { /* ignore */ }
        try { n.disconnect?.(); } catch { /* ignore */ }
      });
      try { gainRef?.disconnect(); } catch { /* ignore */ }
      try { ctxRef?.close(); } catch { /* ignore */ }
    }, 200);
  }

  start(mode = "off") {
    this.stop();
    if (!mode || mode === "off") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.mode = mode;
    const ctx = new AudioCtx();
    this.ctx = ctx;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});

    const targetGain = mode === "night" ? 0.045 : 0.065;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + 0.45);
    master.connect(ctx.destination);
    this.gain = master;

    const bufferSize = ctx.sampleRate * 3;
    const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const out = noiseBuf.getChannelData(0);

    if (mode === "brown" || mode === "night") {
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        out[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = out[i];
        out[i] *= 3.2;
      }
    } else {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
        b6 = white * 0.115926;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = mode === "rain" ? "bandpass" : "lowpass";
    filter.frequency.value = mode === "rain" ? 1150 : (mode === "night" ? 320 : 480);
    filter.Q.value = mode === "rain" ? 0.65 : 0.9;

    src.connect(filter);
    filter.connect(master);
    src.start();
    this.nodes.push(src, filter);

    if (mode === "night") {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 174;
      oscGain.gain.value = 0.012;
      osc.connect(oscGain);
      oscGain.connect(master);
      osc.start();
      this.nodes.push(osc, oscGain);
    }
  }
}

export function createReaderEngineModule({ onProgressUpdated, onOpenTweetWithQuote }) {
  const ambient = new OfflineAmbientEngine();

  let activeBook = null;
  let activeOpts = { isLocal: false, previewPercent: 0 };
  let activeFormat = "pdf";
  let pdfDoc = null;
  let epubBook = null;
  let epubRendition = null;
  let epubLocationsReady = false;
  let pdfPageTextCache = new Map();

  let openSessionToken = 0;
  let renderToken = 0;
  let searchToken = 0;
  let activeFetchController = null;
  let activePdfRenderTasks = new Set();
  let pageObserver = null;

  let currentPage = 1;
  let totalPages = 1;
  let maxAllowedPage = 1;
  let highestRenderedPage = 0;
  let currentCfi = "";
  let sessionStartPage = 1;
  let sessionStartTime = 0;
  let readingMinuteTicker = null;
  let autoHideTimer = null;

  let readerMode = "scroll"; // scroll | page
  let readerTheme = "ivory"; // ivory | sepia | dark | royal
  let readerZoom = 100; // 70 - 200%
  let highlightsHidden = false;
  let focusLensActive = false;
  let focusLensHeight = 170;
  let focusLensTopRatio = 0.36;

  let pendingSelection = null;
  let progressSyncTimer = null;
  let resizeTimer = null;

  /* ==========================================================================
     1. ذاكرة القارئ الذكية لكل كتاب + تخزين وحذف التظليلات
     ========================================================================== */

  function getBookPrefsKey(bookId) {
    return `saad_rprefs_${bookId}`;
  }

  function getAutoDayNightTheme() {
    if (document.body.classList.contains("app-dark")) return "dark";
    const h = new Date().getHours();
    return (h >= 21 || h < 6) ? "dark" : "ivory";
  }

  function loadBookReaderPrefs(bookId, fmt) {
    const saved = safeJsonParse(localStorage.getItem(getBookPrefsKey(bookId)), null);
    if (saved) {
      readerMode = saved.mode === "page" || saved.mode === "scroll" ? saved.mode : (fmt === "epub" ? "page" : "scroll");
      const savedTheme = ALLOWED_THEMES.has(saved.theme) ? saved.theme : getAutoDayNightTheme();
      readerTheme = (savedTheme === "royal" && !state.isPro && !state.isAdmin) ? "ivory" : savedTheme;
      readerZoom = Math.min(200, Math.max(70, Number(saved.zoom || saved.fontSize) || 100));
      return;
    }
    readerMode = fmt === "epub" ? "page" : "scroll";
    readerTheme = getAutoDayNightTheme();
    readerZoom = 100;
  }

  function saveBookReaderPrefs() {
    if (!activeBook) return;
    localStorage.setItem(getBookPrefsKey(activeBook.id), JSON.stringify({
      mode: readerMode,
      theme: readerTheme,
      zoom: readerZoom
    }));
  }

  function getLocalHighlightsKey(bookId) {
    return `saad_hl_local_${state.activeProfileId}_${bookId}`;
  }

  function getBookHighlights(bookId) {
    const cloud = (state.highlights || []).filter((h) => h.bookId === bookId);
    const local = safeJsonParse(localStorage.getItem(getLocalHighlightsKey(bookId)), []);
    const map = new Map();
    [...(Array.isArray(local) ? local : []), ...cloud].forEach((h) => {
      if (!h) return;
      const key = h.id || `${h.page}_${String(h.text || "").slice(0, 30)}`;
      map.set(key, h);
    });
    return Array.from(map.values()).sort((a, b) => (Number(a.page) || 0) - (Number(b.page) || 0));
  }

  async function saveHighlightRecord(record) {
    const cleanRec = { ...record, color: sanitizeHlColor(record.color) };
    const localKey = getLocalHighlightsKey(cleanRec.bookId);
    const local = safeJsonParse(localStorage.getItem(localKey), []);
    const list = Array.isArray(local) ? local : [];
    const tempId = `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const entry = { id: tempId, ...cleanRec, createdAt: Date.now() };
    list.unshift(entry);
    localStorage.setItem(localKey, JSON.stringify(list.slice(0, 250)));

    if (state.user) {
      try {
        const ref = await addDoc(collection(db, "users", state.user.uid, "highlights"), {
          ...cleanRec,
          profileId: state.activeProfileId,
          createdAt: serverTimestamp()
        });
        entry.id = ref.id;
        // تحديث المعرف في النسخة المحلية لمنع التكرار
        const updatedLocal = list.map((x) => (x.id === tempId ? { ...x, id: ref.id } : x));
        localStorage.setItem(localKey, JSON.stringify(updatedLocal.slice(0, 250)));
        state.highlights.unshift(entry);
      } catch {
        state.highlights.unshift(entry);
      }
    } else {
      state.highlights.unshift(entry);
    }
    return entry;
  }

  async function deleteHighlightRecord(hlId) {
    if (!activeBook || !hlId) return;
    const target = getBookHighlights(activeBook.id).find((h) => h.id === hlId);
    const localKey = getLocalHighlightsKey(activeBook.id);
    const local = safeJsonParse(localStorage.getItem(localKey), []);
    if (Array.isArray(local)) {
      localStorage.setItem(localKey, JSON.stringify(local.filter((h) => h.id !== hlId)));
    }
    state.highlights = (state.highlights || []).filter((h) => h.id !== hlId);

    if (state.user && !hlId.startsWith("hl_")) {
      await deleteDoc(doc(db, "users", state.user.uid, "highlights", hlId)).catch(() => {});
    }

    if (activeFormat === "pdf" && target?.page) {
      const wrap = document.querySelector(`.pdf-page-wrap[data-page="${target.page}"]`);
      if (wrap) paintPdfPageHighlights(wrap, target.page);
    } else if (activeFormat === "epub" && target?.cfiRange && epubRendition) {
      try { epubRendition.annotations.remove(target.cfiRange, "highlight"); } catch { /* ignore */ }
    }

    renderTocDrawer();
    updateBookmarkButtonUi();
    showToast("تم حذف التظليل / الإشارة", "", "info", 1800);
  }

  /* ==========================================================================
     2. جلب ملف الكتاب بأمان وإلغاء الطلبات السابقة
     ========================================================================== */

  async function resolveBookArrayBuffer(book, opts, signal) {
    if (opts.isLocal || book.isLocal) {
      if (book.blob) return await book.blob.arrayBuffer();
      const rec = await SaadDB.get("local_books", book.id);
      if (rec?.blob) return await rec.blob.arrayBuffer();
      throw new Error("لم يُعثر على الملف المحلي في ذاكرة الجهاز.");
    }

    const offline = await SaadDB.get("offline_books", book.id);
    if (offline?.blob) return await offline.blob.arrayBuffer();

    const headers = {};
    if (state.user) {
      const token = await state.user.getIdToken();
      headers.Authorization = `Bearer ${token}`;
    }
    const prevQuery = opts.previewPercent > 0 ? "&preview=1" : "";
    const url = `${getBridgeUrl()}/read?bookId=${encodeURIComponent(book.id)}${prevQuery}`;
    const res = await fetch(url, { headers, signal });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `تعذّر جلب ملف الكتاب (رمز ${res.status}).`);
    }
    const ct = (res.headers.get("Content-Type") || "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) {
      const txt = await res.text().catch(() => "");
      let msg = "ملف الكتاب غير مرفوع في الخزنة السحابية أو غير متاح حالياً.";
      try { msg = JSON.parse(txt).error || msg; } catch { /* ignore */ }
      throw new Error(msg);
    }
    const fmtHeader = res.headers.get("X-Book-Format");
    if (fmtHeader === "epub" || fmtHeader === "pdf") activeFormat = fmtHeader;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength < 64) {
      throw new Error("الملف المستلم فارغ أو تالف.");
    }
    return buf;
  }

  function closeAllReaderSheets() {
    [
      "reader-settings-sheet",
      "reader-toc-sheet",
      "reader-search-sheet",
      "reader-scan-quote-sheet",
      "reader-dict-sheet"
    ].forEach((id) => $(id)?.classList.add("hidden"));
  }

  function anyReaderSheetOpen() {
    return [
      "reader-settings-sheet",
      "reader-toc-sheet",
      "reader-search-sheet",
      "reader-scan-quote-sheet",
      "reader-dict-sheet"
    ].some((id) => !$(id)?.classList.contains("hidden"));
  }

  function resetAutoHideTimer() {
    clearTimeout(autoHideTimer);
    const sec = Number(state.prefs?.readerAutoHideSec) || 0;
    if (!activeBook || sec <= 0) return;
    autoHideTimer = setTimeout(() => {
      if (!activeBook) return;
      if (!anyReaderSheetOpen() && !window.getSelection()?.toString()?.trim()) {
        $("reader-overlay")?.classList.add("immersive");
      }
    }, sec * 1000);
  }

  function cancelActivePdfRenderTasks() {
    activePdfRenderTasks.forEach((task) => {
      try { task.cancel(); } catch { /* ignore */ }
    });
    activePdfRenderTasks.clear();
  }

  function disconnectPageObserver() {
    if (pageObserver) {
      try { pageObserver.disconnect(); } catch { /* ignore */ }
      pageObserver = null;
    }
  }

  async function openReader(book, opts = { isLocal: false, previewPercent: 0 }) {
    if (!book) return;
    cleanupReaderState();

    const mySession = ++openSessionToken;
    activeFetchController = new AbortController();

    activeBook = book;
    activeOpts = {
      isLocal: Boolean(opts.isLocal || book.isLocal),
      previewPercent: Math.min(100, Math.max(0, Number(opts.previewPercent) || 0))
    };
    activeFormat = String(book.format || "pdf").toLowerCase() === "epub" ? "epub" : "pdf";
    loadBookReaderPrefs(book.id, activeFormat);

    sessionStartTime = Date.now();
    pdfPageTextCache.clear();
    highlightsHidden = false;
    focusLensActive = false;
    epubLocationsReady = false;

    const overlay = $("reader-overlay");
    overlay.classList.remove("hidden", "immersive", "hide-highlights");
    overlay.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    $("reader-book-title").textContent = book.title || "كتاب";
    $("reader-page-meta").textContent = "جاري تجهيز الكتاب...";
    updateProgressRing(0);
    updateZoomDisplay();
    applyReaderThemeUi();
    applyReaderModeButtons();
    updateFocusLensUi();
    updateHighlightsToggleUi();
    updateBookmarkButtonUi();

    if ($("reader-ambient-select")) $("reader-ambient-select").value = "off";
    if ($("reader-autohide-select")) $("reader-autohide-select").value = String(state.prefs?.readerAutoHideSec ?? 8);
    $("btn-rtheme-royal")?.classList.toggle("hidden", !state.isPro && !state.isAdmin);

    const prevBar = $("reader-preview-banner");
    if (activeOpts.previewPercent > 0) {
      prevBar.textContent = `وضع المعاينة المجانية (حتى ${activeOpts.previewPercent}% من الكتاب) — اشترك لفتح الكتاب كاملاً.`;
      prevBar.classList.remove("hidden");
    } else {
      prevBar.classList.add("hidden");
    }

    $("pdf-viewport").innerHTML = `<div class="empty-state" style="margin-top:40px;">جاري تحميل وتجهيز الصفحات...</div>`;
    $("pdf-viewport").classList.remove("hidden");
    $("epub-viewport").classList.add("hidden");

    readingMinuteTicker = setInterval(() => {
      if (!document.hidden && activeBook) recordReadingActivity(1);
    }, 60000);

    try {
      const buffer = await resolveBookArrayBuffer(book, activeOpts, activeFetchController.signal);
      if (mySession !== openSessionToken || !activeBook) return;

      const savedProg = state.readingProgress?.[book.id] || safeJsonParse(localStorage.getItem(`saad_prog_${book.id}`), null);

      if (activeFormat === "epub") {
        await mountEpubReader(buffer, savedProg, mySession);
      } else {
        await mountPdfReader(buffer, savedProg, mySession);
      }
      if (mySession !== openSessionToken || !activeBook) return;

      sessionStartPage = currentPage;
      renderTocDrawer();
      updateBookmarkButtonUi();
      resetAutoHideTimer();
    } catch (err) {
      if (err?.name === "AbortError" || mySession !== openSessionToken) return;
      $("pdf-viewport").innerHTML = `
        <div class="empty-state" style="margin-top:40px;max-width:440px;">
          <strong style="display:block;margin-bottom:6px;color:var(--danger);">تعذّر فتح الكتاب</strong>
          <span>${escapeHtml(err?.message || "حدث خطأ غير متوقع أثناء فتح الملف.")}</span>
        </div>`;
      showToast("تعذّر فتح الكتاب", err?.message || "", "error", 4500);
    }
  }

  /* ==========================================================================
     3. محرك PDF (خرائط عربية + تتبع حي للصفحات + تحميل متسلسل بلا وميض)
     ========================================================================== */

  function setupPdfScrollObserver() {
    disconnectPageObserver();
    if (readerMode !== "scroll" || !("IntersectionObserver" in window)) return;
    const stage = $("reader-stage");
    if (!stage) return;

    pageObserver = new IntersectionObserver((entries) => {
      if (!activeBook || activeFormat !== "pdf" || readerMode !== "scroll") return;
      let bestPage = null;
      let bestRatio = 0;
      entries.forEach((entry) => {
        if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
          bestRatio = entry.intersectionRatio;
          bestPage = Number(entry.target.dataset.page) || null;
        }
      });
      if (bestPage && bestPage !== currentPage && bestPage <= maxAllowedPage) {
        currentPage = bestPage;
        updatePageMetaUi();
        updateBookmarkButtonUi();
        updateSmartHintForPdfPage(bestPage);
      }
    }, { root: stage, threshold: [0.35, 0.6, 0.85] });
  }

  function updateSmartHintForPdfPage(pageNum) {
    const hint = $("reader-smart-hint");
    if (!hint) return;
    const cached = pdfPageTextCache.get(pageNum);
    if (cached === undefined) return;
    hint.textContent = cached.length < 15
      ? "هذه الصفحة مصوّرة — استخدم زر الالتقاط لحفظ اقتباس أو ملاحظة مرتبطة بالصفحة."
      : "اضغط مطولاً لتحديد جملة وتظليلها أو استخراج بطاقة اقتباس فنية.";
  }

  async function mountPdfReader(arrayBuffer, savedProg, mySession) {
    if (!window.pdfjsLib) await loadExternalScript(PDFJS_URL);
    if (mySession !== openSessionToken) return;
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;

    const loadingTask = window.pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      cMapUrl: PDFJS_CMAPS,
      cMapPacked: true,
      standardFontDataUrl: PDFJS_STDFONTS,
      useSystemFonts: true
    });

    const loadedDoc = await loadingTask.promise;
    if (mySession !== openSessionToken) {
      loadedDoc.destroy().catch(() => {});
      return;
    }

    pdfDoc = loadedDoc;
    totalPages = pdfDoc.numPages || 1;
    maxAllowedPage = activeOpts.previewPercent > 0
      ? Math.max(1, Math.ceil((totalPages * activeOpts.previewPercent) / 100))
      : totalPages;

    currentPage = Math.min(maxAllowedPage, Math.max(1, Number(savedProg?.page) || 1));

    $("epub-viewport").classList.add("hidden");
    $("pdf-viewport").classList.remove("hidden");
    $("reader-progress-range").min = "1";
    $("reader-progress-range").max = String(maxAllowedPage);
    $("reader-progress-range").value = String(currentPage);

    await renderPdfView();
    updatePageMetaUi();
  }

  async function renderPdfView() {
    if (!pdfDoc) return;
    const myRender = ++renderToken;
    cancelActivePdfRenderTasks();
    disconnectPageObserver();

    const viewportEl = $("pdf-viewport");
    viewportEl.innerHTML = "";
    highestRenderedPage = 0;

    if (readerMode === "page") {
      await appendPdfPage(currentPage, viewportEl, myRender);
      if (myRender === renderToken) $("reader-stage").scrollTop = 0;
      return;
    }

    setupPdfScrollObserver();
    const start = Math.max(1, currentPage);
    const initialEnd = Math.min(maxAllowedPage, start + 4);
    for (let p = start; p <= initialEnd; p++) {
      if (myRender !== renderToken) return;
      await appendPdfPage(p, viewportEl, myRender);
      highestRenderedPage = p;
    }

    if (myRender === renderToken) {
      $("reader-stage").scrollTop = 0;
      appendLoadMorePdfButton(viewportEl, myRender);
    }
  }

  function appendLoadMorePdfButton(viewportEl, myRender) {
    if (highestRenderedPage >= maxAllowedPage || myRender !== renderToken) return;
    const nextStart = highestRenderedPage + 1;
    const nextEnd = Math.min(maxAllowedPage, highestRenderedPage + 6);
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "btn btn-soft btn-sm";
    moreBtn.style.margin = "8px auto 24px";
    moreBtn.textContent = `تحميل الصفحات التالية (${nextStart} – ${nextEnd})`;
    moreBtn.addEventListener("click", async () => {
      moreBtn.disabled = true;
      moreBtn.textContent = "جاري تجهيز الصفحات...";
      try {
        for (let p = nextStart; p <= nextEnd; p++) {
          if (myRender !== renderToken || !pdfDoc) return;
          await appendPdfPage(p, viewportEl, myRender);
          highestRenderedPage = p;
        }
        moreBtn.remove();
        appendLoadMorePdfButton(viewportEl, myRender);
      } catch {
        moreBtn.disabled = false;
        moreBtn.textContent = `إعادة المحاولة (${nextStart} – ${nextEnd})`;
      }
    });
    viewportEl.appendChild(moreBtn);
  }

  async function appendPdfPage(pageNum, container, myRender) {
    if (!pdfDoc || myRender !== renderToken) return;
    const page = await pdfDoc.getPage(pageNum);
    if (myRender !== renderToken) return;

    const stageW = Math.min(window.innerWidth - 20, 780);
    const unscaled = page.getViewport({ scale: 1 });
    const baseScale = (stageW / unscaled.width) * (readerZoom / 100);
    const viewport = page.getViewport({ scale: Math.max(0.65, Math.min(2.8, baseScale)) });

    const wrap = document.createElement("div");
    wrap.className = "pdf-page-wrap";
    wrap.dataset.page = String(pageNum);
    wrap.style.width = `${viewport.width}px`;
    wrap.style.height = `${viewport.height}px`;

    const canvas = document.createElement("canvas");
    const dpr = Math.min(window.devicePixelRatio || 1, 2.25);
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.scale(dpr, dpr);
    wrap.appendChild(canvas);

    const hlLayer = document.createElement("div");
    hlLayer.className = "pdf-highlights-layer";
    wrap.appendChild(hlLayer);

    const textLayer = document.createElement("div");
    textLayer.className = "pdf-text-layer";
    textLayer.setAttribute("dir", "auto");
    wrap.appendChild(textLayer);
    container.appendChild(wrap);

    if (pageObserver) pageObserver.observe(wrap);

    const task = page.render({ canvasContext: ctx, viewport });
    activePdfRenderTasks.add(task);
    try {
      await task.promise;
    } catch (err) {
      if (err?.name === "RenderingCancelledException") return;
      throw err;
    } finally {
      activePdfRenderTasks.delete(task);
    }

    if (myRender !== renderToken) return;

    try {
      const textContent = await page.getTextContent();
      if (myRender !== renderToken) return;

      const rawJoined = textContent.items.map((it) => it.str || "").join(" ").trim();
      pdfPageTextCache.set(pageNum, normalizeExtractedArabicText(rawJoined));

      if (pageNum === currentPage) updateSmartHintForPdfPage(pageNum);

      const frag = document.createDocumentFragment();
      textContent.items.forEach((item) => {
        if (!item.str) return;
        const tx = window.pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
        const span = document.createElement("span");
        span.textContent = item.str;
        span.setAttribute("dir", "auto");
        span.style.left = `${tx[4]}px`;
        span.style.top = `${tx[5] - fontHeight}px`;
        span.style.fontSize = `${fontHeight}px`;
        span.style.fontFamily = "sans-serif";
        if (item.width > 0) {
          span.style.width = `${item.width * viewport.scale}px`;
        }
        frag.appendChild(span);
      });
      textLayer.appendChild(frag);
    } catch { /* ignore scanned pages */ }

    paintPdfPageHighlights(wrap, pageNum);
  }

  function paintPdfPageHighlights(pageWrap, pageNum) {
    if (!activeBook) return;
    const layer = pageWrap.querySelector(".pdf-highlights-layer");
    if (!layer) return;
    layer.innerHTML = "";
    const list = getBookHighlights(activeBook.id).filter(
      (h) => Number(h.page) === Number(pageNum) && Array.isArray(h.rects) && h.rects.length
    );
    list.forEach((h) => {
      const safeColor = sanitizeHlColor(h.color);
      h.rects.forEach((r) => {
        const div = document.createElement("div");
        div.className = `pdf-hl-rect hl-${safeColor}`;
        div.style.left = `${Math.max(0, Math.min(100, Number(r.x) || 0))}%`;
        div.style.top = `${Math.max(0, Math.min(100, Number(r.y) || 0))}%`;
        div.style.width = `${Math.max(0, Math.min(100, Number(r.w) || 0))}%`;
        div.style.height = `${Math.max(0, Math.min(100, Number(r.h) || 0))}%`;
        layer.appendChild(div);
      });
    });
  }

  /* ==========================================================================
     4. محرك EPUB (دعم القفز السريع + وضع التمرير/الصفحات + وضع الانغماس)
     ========================================================================== */

  async function mountEpubReader(arrayBuffer, savedProg, mySession) {
    if (!window.JSZip) await loadExternalScript(JSZIP_URL);
    if (!window.ePub) await loadExternalScript(EPUBJS_URL);
    if (mySession !== openSessionToken) return;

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
    await epubRendition.display(savedProg?.cfi || undefined);
    if (mySession !== openSessionToken) return;

    getBookHighlights(activeBook.id).forEach((h) => {
      if (h.cfiRange) applyEpubAnnotation(h.cfiRange, h.color || "yellow");
    });

    epubRendition.on("click", (e) => {
      if (e?.target?.closest?.("a, button")) return;
      const iframeWin = e?.view || window;
      if (iframeWin.getSelection?.()?.toString()?.trim()) return;
      const overlay = $("reader-overlay");
      overlay?.classList.toggle("immersive");
      closeAllReaderSheets();
      hideHighlightBar();
      if (!overlay?.classList.contains("immersive")) resetAutoHideTimer();
    });

    epubRendition.on("selected", (cfiRange, contents) => {
      const selText = normalizeExtractedArabicText(contents.window.getSelection()?.toString() || "");
      if (!selText) return;
      pendingSelection = { text: selText, page: currentPage, cfiRange, rects: [] };
      showHighlightBar();
    });

    epubRendition.on("relocated", (location) => {
      if (!activeBook) return;
      currentCfi = location?.start?.cfi || "";
      const pct = epubLocationsReady && epubBook?.locations?.percentageFromCfi
        ? Math.round((epubBook.locations.percentageFromCfi(currentCfi) || 0) * 100)
        : Math.round((location?.start?.percentage || 0) * 100);

      maxAllowedPage = activeOpts.previewPercent > 0 ? activeOpts.previewPercent : 100;
      if (activeOpts.previewPercent > 0 && pct > maxAllowedPage) {
        showToast("انتهت المعاينة المجانية", "اشترك لمتابعة قراءة الكتاب كاملاً.", "info");
        epubRendition.prev();
        return;
      }

      currentPage = Math.max(1, pct);
      totalPages = 100;
      $("reader-progress-range").min = "0";
      $("reader-progress-range").max = String(maxAllowedPage);
      $("reader-progress-range").value = String(Math.min(maxAllowedPage, pct));
      $("reader-page-meta").textContent = `القراءة التفاعلية · ${pct}%`;
      updateProgressRing(pct);
      updateBookmarkButtonUi();
      scheduleProgressSave(pct, currentCfi);
    });

    if ($("reader-smart-hint")) {
      $("reader-smart-hint").textContent = "كتاب EPUB تفاعلي: حدّد أي كلمة أو جملة للتظليل أو المعجم الفوري أو بطاقة الاقتباس.";
    }

    epubBook.ready
      .then(() => epubBook.locations.generate(1200))
      .then(() => {
        if (mySession === openSessionToken) epubLocationsReady = true;
      })
      .catch(() => {});
  }

  function applyEpubStyle() {
    if (!epubRendition) return;
    const palettes = {
      ivory: { bg: "#f8f5ef", color: "#1b1f24" },
      sepia: { bg: "#f2e7d3", color: "#3d2e1e" },
      dark: { bg: "#0d121a", color: "#e5ecf4" },
      royal: { bg: "#f8f0df", color: "#241c12" }
    };
    const p = palettes[readerTheme] || palettes.ivory;
    epubRendition.themes.default({
      body: {
        background: `${p.bg} !important`,
        color: `${p.color} !important`,
        "font-family": "'Amiri', 'Tajawal', serif !important",
        "font-size": `${readerZoom}% !important`,
        "line-height": "1.95 !important",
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
      epubRendition.annotations.highlight(cfiRange, {}, () => {}, "", { fill: fillMap[sanitizeHlColor(color)] || fillMap.yellow });
    } catch { /* ignore */ }
  }

  /* ==========================================================================
     5. حلقة التقدم، الإشارة المرجعية، عدسة التركيز، التظليل، البحث، والمعجم الفوري
     ========================================================================== */

  function updateProgressRing(pct) {
    const clamped = Math.min(100, Math.max(0, Math.round(Number(pct) || 0)));
    const fg = $("reader-ring-fg");
    const txt = $("reader-ring-pct");
    if (fg) {
      const offset = RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * clamped) / 100;
      fg.style.strokeDashoffset = String(offset.toFixed(1));
    }
    if (txt) txt.textContent = `${clamped}%`;
  }

  function updateZoomDisplay() {
    if ($("reader-zoom-val")) $("reader-zoom-val").textContent = `${readerZoom}%`;
  }

  function updateBookmarkButtonUi() {
    const btn = $("btn-reader-bookmark");
    const icon = btn?.querySelector(".ms-icon");
    if (!icon || !activeBook) return;
    const hasBm = getBookHighlights(activeBook.id).some(
      (h) => h.color === "bookmark" && (activeFormat === "epub" ? h.cfiRange === currentCfi : Number(h.page) === Number(currentPage))
    );
    icon.textContent = hasBm ? "bookmark" : "bookmark_border";
    btn.classList.toggle("active", hasBm);
  }

  function updateFocusLensUi() {
    const lens = $("reader-focus-lens");
    const btn = $("btn-reader-focus-lens");
    if (!lens) return;
    lens.classList.toggle("hidden", !focusLensActive);
    lens.setAttribute("aria-hidden", focusLensActive ? "false" : "true");
    btn?.classList.toggle("active", focusLensActive);
    if (focusLensActive) {
      const topEl = $("focus-lens-top");
      const botEl = $("focus-lens-bottom");
      const winEl = $("focus-lens-window");
      if (winEl) winEl.style.height = `${focusLensHeight}px`;
      if (topEl) topEl.style.flex = String(focusLensTopRatio);
      if (botEl) botEl.style.flex = String(Math.max(0.08, 1 - focusLensTopRatio));
    }
  }

  function setupFocusLensDrag() {
    const winEl = $("focus-lens-window");
    if (!winEl) return;
    let dragging = false;
    winEl.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      dragging = true;
      winEl.setPointerCapture(e.pointerId);
    });
    winEl.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const avail = Math.max(120, window.innerHeight - focusLensHeight);
      const y = Math.max(60, Math.min(window.innerHeight - focusLensHeight - 60, e.clientY - focusLensHeight / 2));
      focusLensTopRatio = Math.max(0.08, Math.min(0.88, y / avail));
      updateFocusLensUi();
    });
    winEl.addEventListener("pointerup", () => { dragging = false; });
    winEl.addEventListener("pointercancel", () => { dragging = false; });
  }

  function updateHighlightsToggleUi() {
    const overlay = $("reader-overlay");
    const btn = $("btn-reader-toggle-hl");
    overlay?.classList.toggle("hide-highlights", highlightsHidden);
    btn?.classList.toggle("active", highlightsHidden);
    const icon = btn?.querySelector(".ms-icon");
    if (icon) icon.textContent = highlightsHidden ? "visibility_off" : "visibility";
  }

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
    if (pageRect.width <= 0 || pageRect.height <= 0) return;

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
    const safeColor = sanitizeHlColor(color);
    const rec = {
      bookId: activeBook.id,
      bookTitle: activeBook.title || "كتاب",
      page: pendingSelection.page,
      text: pendingSelection.text,
      color: safeColor,
      rects: pendingSelection.rects || [],
      cfiRange: pendingSelection.cfiRange || ""
    };
    await saveHighlightRecord(rec);

    if (activeFormat === "pdf") {
      const wrap = document.querySelector(`.pdf-page-wrap[data-page="${rec.page}"]`);
      if (wrap) paintPdfPageHighlights(wrap, rec.page);
    } else if (rec.cfiRange) {
      applyEpubAnnotation(rec.cfiRange, safeColor);
    }

    window.getSelection()?.removeAllRanges();
    hideHighlightBar();
    renderTocDrawer();
    showToast("تم تثبيت التظليل في مكانه", "حُفظ أيضاً في «الاقتباسات والإشارات».", "success", 2200);
  }

  /** البحث الذكي القابل للإلغاء داخل جميع صفحات الكتاب */
  async function runInBookSearch(rawQuery) {
    const box = $("reader-search-results");
    if (!box || !activeBook) return;
    const q = normalizeNameKey(rawQuery);
    if (!q || q.length < 2) {
      box.innerHTML = `<p class="field-hint" style="text-align:center;">اكتب حرفين على الأقل للبحث داخل صفحات الكتاب.</p>`;
      return;
    }

    const mySearch = ++searchToken;
    box.innerHTML = `<p class="field-hint" style="text-align:center;">جاري البحث الذكي في الصفحات...</p>`;
    const hits = [];

    if (activeFormat === "pdf" && pdfDoc) {
      for (let p = 1; p <= maxAllowedPage; p++) {
        if (mySearch !== searchToken || !activeBook) return;
        let txt = pdfPageTextCache.get(p);
        if (txt === undefined) {
          try {
            const page = await pdfDoc.getPage(p);
            const tc = await page.getTextContent();
            txt = normalizeExtractedArabicText(tc.items.map((it) => it.str || "").join(" "));
            pdfPageTextCache.set(p, txt);
          } catch {
            txt = "";
          }
        }
        const score = smartMatchScore(txt, q);
        if (score > 0) {
          const firstTok = q.split(" ")[0] || "";
          const normTxt = normalizeNameKey(txt);
          const idx = Math.max(0, normTxt.indexOf(firstTok));
          const snippet = txt.slice(Math.max(0, idx - 35), Math.max(120, idx + 115)).trim();
          hits.push({ page: p, snippet, score });
          if (hits.length >= 25) break;
        }
        if (p % 10 === 0) await new Promise((r) => setTimeout(r, 0));
      }
    } else if (activeFormat === "epub" && epubBook?.spine?.spineItems) {
      const spineItems = epubBook.spine.spineItems;
      const limitSpine = activeOpts.previewPercent > 0
        ? Math.max(1, Math.ceil((spineItems.length * activeOpts.previewPercent) / 100))
        : spineItems.length;

      for (let i = 0; i < limitSpine; i++) {
        if (mySearch !== searchToken || !activeBook) return;
        const item = spineItems[i];
        try {
          await item.load(epubBook.load.bind(epubBook));
          const txt = normalizeExtractedArabicText(item.document?.body?.innerText || "");
          const score = smartMatchScore(txt, q);
          if (score > 0) {
            hits.push({ cfi: item.href, snippet: txt.slice(0, 140), score });
          }
          item.unload();
          if (hits.length >= 20) break;
        } catch { /* ignore */ }
      }
    }

    if (mySearch !== searchToken) return;

    if (!hits.length) {
      box.innerHTML = `<div class="empty-state">لم يُعثر على «${escapeHtml(rawQuery)}» داخل النص القابل للقراءة في هذا الكتاب.</div>`;
      return;
    }

    hits.sort((a, b) => b.score - a.score);
    box.innerHTML = `<p class="field-hint" style="margin-bottom:6px;">عُثر على ${hits.length} نتيجة مطابقة:</p>` +
      hits.map((h) => `
        <div class="glass-inset" style="padding:10px 12px;cursor:pointer;" data-jump-search-page="${escapeHtml(h.page || "")}" data-jump-search-cfi="${escapeHtml(h.cfi || "")}">
          <span class="pill-tag pill-accent" style="margin-bottom:4px;">${h.page ? `صفحة ${h.page}` : "موضع مطابق"}</span>
          <div class="safe-text" style="font-size:0.83rem;line-height:1.6;">…${escapeHtml(h.snippet)}…</div>
        </div>`).join("");
  }

  /** المعجم الفوري للكلمات العربية دون مغادرة القارئ */
  async function lookupInstantWord(rawSelection) {
    const cleanWord = String(rawSelection || "").trim().split(/\s+/).slice(0, 2).join(" ");
    if (!cleanWord) return;

    closeAllReaderSheets();
    $("reader-dict-word").textContent = `المعجم الفوري: «${cleanWord}»`;
    $("reader-dict-body").innerHTML = "جاري البحث عن المعنى اللغوي...";
    $("reader-dict-sheet")?.classList.remove("hidden");

    try {
      const api = `https://ar.wiktionary.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&titles=${encodeURIComponent(cleanWord)}&format=json&origin=*`;
      const res = await fetch(api);
      const data = await res.json();
      const pages = data?.query?.pages || {};
      const first = Object.values(pages)[0];
      if (first?.extract && first.extract.trim().length > 10) {
        $("reader-dict-body").innerHTML = `<div style="white-space:pre-wrap;color:var(--ink-primary);">${escapeHtml(first.extract.slice(0, 700))}</div>`;
        return;
      }

      const wikiRes = await fetch(`https://ar.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanWord)}`);
      if (wikiRes.ok) {
        const wData = await wikiRes.json();
        if (wData?.extract) {
          $("reader-dict-body").innerHTML = `<div style="color:var(--ink-primary);">${escapeHtml(wData.extract)}</div>`;
          return;
        }
      }
      throw new Error("not_found");
    } catch {
      $("reader-dict-body").innerHTML = `
        <p style="margin:0 0 10px;">لم يتوفر شرح مباشر لهذه الكلمة حالياً (أو لا يوجد اتصال بالإنترنت).</p>
        <a href="https://www.almaany.com/ar/dict/ar-ar/${encodeURIComponent(cleanWord)}/" target="_blank" rel="noopener noreferrer" class="btn btn-soft btn-xs">البحث في معجم المعاني</a>`;
    }
  }

  /* ==========================================================================
     6. التقدم والمزامنة والتنقل الدقيق وإغلاق الجلسة
     ========================================================================== */

  function updatePageMetaUi() {
    const pct = totalPages > 0 ? Math.round((currentPage / totalPages) * 100) : 0;
    $("reader-page-meta").textContent = `صفحة ${currentPage} من ${totalPages}`;
    $("reader-progress-range").value = String(Math.min(maxAllowedPage, currentPage));
    updateProgressRing(pct);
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
      if (state.user && !activeOpts.isLocal && activeBook) {
        await setDoc(doc(db, "users", state.user.uid), {
          readingProgress: { [activeBook.id]: payload },
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }
      onProgressUpdated?.();
    }, 1200);
  }

  async function stepPage(delta) {
    resetAutoHideTimer();
    if (activeFormat === "epub" && epubRendition) {
      if (delta > 0) await epubRendition.next();
      else await epubRendition.prev();
      return;
    }
    await jumpToPage(currentPage + delta);
  }

  async function jumpToPage(targetVal) {
    resetAutoHideTimer();
    const numeric = Number(targetVal);
    if (Number.isNaN(numeric)) return;

    if (activeFormat === "epub" && epubRendition) {
      const clampedPct = Math.min(maxAllowedPage, Math.max(0, numeric));
      if (epubLocationsReady && epubBook?.locations?.cfiFromPercentage) {
        const cfi = epubBook.locations.cfiFromPercentage(clampedPct / 100);
        if (cfi) {
          await epubRendition.display(cfi);
          return;
        }
      }
      if (clampedPct > currentPage) await epubRendition.next();
      else await epubRendition.prev();
      return;
    }

    const clamped = Math.min(maxAllowedPage, Math.max(1, Math.round(numeric)));
    if (numeric > maxAllowedPage && activeOpts.previewPercent > 0) {
      showToast("انتهت صفحات المعاينة المجانية", "اشترك لمتابعة الكتاب كاملاً.", "info");
    }

    // إذا كانت الصفحة معروضة بالفعل في وضع التمرير، انتقل إليها بسلاسة دون إعادة رسم
    if (readerMode === "scroll") {
      const existing = document.querySelector(`.pdf-page-wrap[data-page="${clamped}"]`);
      if (existing) {
        currentPage = clamped;
        existing.scrollIntoView({ behavior: "smooth", block: "start" });
        updatePageMetaUi();
        updateBookmarkButtonUi();
        return;
      }
    }

    currentPage = clamped;
    await renderPdfView();
    updatePageMetaUi();
    updateBookmarkButtonUi();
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
      <div class="glass-inset" style="padding:10px 12px;display:flex;align-items:flex-start;gap:8px;">
        <div style="flex:1;min-width:0;cursor:pointer;" data-jump-hl-page="${escapeHtml(h.page || 1)}" data-jump-hl-cfi="${escapeHtml(h.cfiRange || "")}">
          <div class="inline-actions" style="justify-content:space-between;margin-bottom:4px;">
            <span class="pill-tag pill-accent">${h.page ? `صفحة ${h.page}` : "إشارة"}</span>
            <span class="field-hint">${h.color === "bookmark" ? "إشارة مرجعية" : "تظليل"}</span>
          </div>
          <div class="safe-text" style="font-size:0.84rem;line-height:1.58;">${escapeHtml(h.text || "")}</div>
        </div>
        <button type="button" class="icon-btn icon-btn-sm" data-del-reader-hl="${escapeHtml(h.id || "")}" title="حذف">
          <span class="ms-icon">delete</span>
        </button>
      </div>`).join("");
  }

  function cleanupReaderState() {
    openSessionToken++;
    renderToken++;
    searchToken++;
    clearTimeout(progressSyncTimer);
    clearTimeout(autoHideTimer);
    clearTimeout(resizeTimer);
    clearInterval(readingMinuteTicker);

    if (activeFetchController) {
      try { activeFetchController.abort(); } catch { /* ignore */ }
      activeFetchController = null;
    }
    cancelActivePdfRenderTasks();
    disconnectPageObserver();
    ambient.stop();
    hideHighlightBar();
    closeAllReaderSheets();
    focusLensActive = false;
    updateFocusLensUi();

    if (epubRendition) { try { epubRendition.destroy(); } catch { /* ignore */ } epubRendition = null; }
    if (epubBook) { try { epubBook.destroy(); } catch { /* ignore */ } epubBook = null; }
    if (pdfDoc) { try { pdfDoc.destroy(); } catch { /* ignore */ } pdfDoc = null; }
    activeBook = null;
  }

  function closeReader() {
    if (!activeBook) return;
    const minutesRead = Math.floor((Date.now() - sessionStartTime) / 60000);
    const pagesDelta = Math.max(0, currentPage - sessionStartPage);
    const pct = totalPages > 0 ? Math.round((currentPage / totalPages) * 100) : 0;
    const finishedTitle = activeBook?.title || "";

    cleanupReaderState();
    const overlay = $("reader-overlay");
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    onProgressUpdated?.();

    if (finishedTitle && (pagesDelta >= 1 || minutesRead >= 1)) {
      const parts = [];
      if (pagesDelta >= 1) parts.push(`أنجزت ${pagesDelta} صفحة`);
      if (minutesRead >= 1) parts.push(`خلال ${minutesRead} دقيقة`);
      parts.push(`التقدم الآن ${pct}%`);
      showToast(`جلسة قراءة مثمرة — ${finishedTitle}`, parts.join(" · "), "success", 3800);
    }
  }

  /* ==========================================================================
     7. ربط كافة أدوات القارئ والاختصارات وإعادة التكيّف مع الشاشة
     ========================================================================== */

  function bind() {
    setupFocusLensDrag();

    $("btn-reader-close")?.addEventListener("click", closeReader);
    $("btn-reader-prev")?.addEventListener("click", () => stepPage(-1));
    $("btn-reader-next")?.addEventListener("click", () => stepPage(1));

    $("reader-progress-range")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      if (activeFormat === "epub") {
        $("reader-page-meta").textContent = `القراءة التفاعلية · ${val}%`;
        updateProgressRing(val);
      } else {
        $("reader-page-meta").textContent = `صفحة ${val} من ${totalPages}`;
        updateProgressRing(totalPages > 0 ? Math.round((val / totalPages) * 100) : 0);
      }
    });
    $("reader-progress-range")?.addEventListener("change", (e) => jumpToPage(Number(e.target.value)));

    // التكبير والتصغير الدقيق
    $("btn-reader-zoom-in")?.addEventListener("click", () => {
      readerZoom = Math.min(200, readerZoom + 10);
      updateZoomDisplay();
      saveBookReaderPrefs();
      if (activeFormat === "epub") applyEpubStyle();
      else renderPdfView();
      resetAutoHideTimer();
    });
    $("btn-reader-zoom-out")?.addEventListener("click", () => {
      readerZoom = Math.max(70, readerZoom - 10);
      updateZoomDisplay();
      saveBookReaderPrefs();
      if (activeFormat === "epub") applyEpubStyle();
      else renderPdfView();
      resetAutoHideTimer();
    });

    // وضع الانغماس عند النقر وسط الصفحة
    $("reader-stage")?.addEventListener("click", (e) => {
      if (window.getSelection()?.toString()?.trim()) return;
      if (e.target.closest("button, a, input, select, textarea")) return;
      const overlay = $("reader-overlay");
      overlay?.classList.toggle("immersive");
      closeAllReaderSheets();
      hideHighlightBar();
      if (!overlay?.classList.contains("immersive")) resetAutoHideTimer();
    });

    // اختصارات لوحة المفاتيح للقارئ (مع احترام اتجاه العربية RTL)
    document.addEventListener("keydown", (e) => {
      if (!activeBook) return;
      if (e.target.closest("input, textarea, select")) return;
      if (e.key === "Escape") {
        if (anyReaderSheetOpen()) closeAllReaderSheets();
        else closeReader();
      } else if (e.key === "ArrowLeft") {
        stepPage(1);
      } else if (e.key === "ArrowRight") {
        stepPage(-1);
      }
    });

    // إعادة ملاءمة عرض PDF عند تدوير الشاشة
    window.addEventListener("resize", () => {
      if (!activeBook || activeFormat !== "pdf") return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (activeBook && activeFormat === "pdf") renderPdfView();
      }, 280);
    });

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

    $("btn-hl-define")?.addEventListener("click", () => {
      if (!pendingSelection?.text) return;
      const word = pendingSelection.text;
      hideHighlightBar();
      lookupInstantWord(word);
    });

    $("btn-hl-card")?.addEventListener("click", () => {
      if (!pendingSelection?.text || !activeBook) return;
      const data = { text: pendingSelection.text, bookTitle: activeBook.title, authorName: activeBook.authorName || "" };
      hideHighlightBar();
      openQuoteCardModal(data);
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
      const existing = getBookHighlights(activeBook.id).find(
        (h) => h.color === "bookmark" && (activeFormat === "epub" ? h.cfiRange === currentCfi : Number(h.page) === Number(currentPage))
      );
      if (existing) {
        await deleteHighlightRecord(existing.id);
        return;
      }
      await saveHighlightRecord({
        bookId: activeBook.id,
        bookTitle: activeBook.title,
        page: currentPage,
        text: activeFormat === "epub" ? `إشارة مرجعية عند ${currentPage}%` : `إشارة مرجعية عند الصفحة ${currentPage}`,
        color: "bookmark",
        rects: [],
        cfiRange: currentCfi
      });
      renderTocDrawer();
      updateBookmarkButtonUi();
      showToast("تمت إضافة إشارة مرجعية", "", "success", 1800);
    });

    // أزرار الشريط السفلي السبع
    $("btn-reader-settings")?.addEventListener("click", () => {
      const wasHidden = $("reader-settings-sheet")?.classList.contains("hidden");
      closeAllReaderSheets();
      if (wasHidden) $("reader-settings-sheet")?.classList.remove("hidden");
    });
    $("btn-close-reader-settings")?.addEventListener("click", () => $("reader-settings-sheet")?.classList.add("hidden"));

    const openToc = () => {
      const wasHidden = $("reader-toc-sheet")?.classList.contains("hidden");
      closeAllReaderSheets();
      if (wasHidden) {
        renderTocDrawer();
        $("reader-toc-sheet")?.classList.remove("hidden");
      }
    };
    $("btn-reader-toc")?.addEventListener("click", openToc);
    $("btn-reader-quotes-list")?.addEventListener("click", openToc);
    $("btn-close-reader-toc")?.addEventListener("click", () => $("reader-toc-sheet")?.classList.add("hidden"));

    $("btn-export-book-notes")?.addEventListener("click", () => {
      if (!activeBook) return;
      const hls = getBookHighlights(activeBook.id);
      if (!hls.length) return showToast("لا توجد ملاحظات لنسخها", "", "info");
      const out = [
        `اقتباسات وملاحظات من كتاب «${activeBook.title}» — منصة ص`,
        "----------------------------------------",
        ...hls.map((h) => `• ${h.page ? `[ص ${h.page}] ` : ""}${h.text}`)
      ].join("\n");
      copyText(out, "تم نسخ جميع تظليلات الكتاب مرتبة");
    });

    $("btn-reader-search")?.addEventListener("click", () => {
      const wasHidden = $("reader-search-sheet")?.classList.contains("hidden");
      closeAllReaderSheets();
      if (wasHidden) {
        $("reader-search-sheet")?.classList.remove("hidden");
        setTimeout(() => $("input-reader-search")?.focus(), 60);
      }
    });
    $("btn-close-reader-search")?.addEventListener("click", () => {
      searchToken++;
      $("reader-search-sheet")?.classList.add("hidden");
    });
    $("form-reader-search")?.addEventListener("submit", (e) => {
      e.preventDefault();
      runInBookSearch($("input-reader-search")?.value || "");
    });
    $("reader-search-results")?.addEventListener("click", (e) => {
      const row = e.target.closest("[data-jump-search-page]");
      if (!row) return;
      closeAllReaderSheets();
      if (activeFormat === "epub" && row.dataset.jumpSearchCfi && epubRendition) {
        epubRendition.display(row.dataset.jumpSearchCfi);
      } else if (row.dataset.jumpSearchPage) {
        jumpToPage(Number(row.dataset.jumpSearchPage));
      }
    });

    // زر التقاط الاقتباس للكتب المصوّرة
    $("btn-reader-scan-quote")?.addEventListener("click", () => {
      const wasHidden = $("reader-scan-quote-sheet")?.classList.contains("hidden");
      closeAllReaderSheets();
      if (wasHidden) {
        $("reader-scan-quote-sheet")?.classList.remove("hidden");
        setTimeout(() => $("input-scan-quote-text")?.focus(), 60);
      }
    });
    $("btn-close-scan-quote")?.addEventListener("click", () => $("reader-scan-quote-sheet")?.classList.add("hidden"));
    $("form-scan-quote")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!activeBook) return;
      const text = $("input-scan-quote-text").value.trim();
      if (!text) return;
      await saveHighlightRecord({
        bookId: activeBook.id,
        bookTitle: activeBook.title,
        page: currentPage,
        text,
        color: sanitizeHlColor($("scan-quote-color")?.value),
        rects: [],
        cfiRange: currentCfi
      });
      $("input-scan-quote-text").value = "";
      closeAllReaderSheets();
      renderTocDrawer();
      showToast("تم حفظ اقتباس الصفحة", `مرتبط بالصفحة ${currentPage} وفي «الاقتباسات والإشارات».`, "success");
    });

    // عدسة التركيز + إخفاء التظليلات + إغلاق المعجم
    $("btn-reader-focus-lens")?.addEventListener("click", () => {
      focusLensActive = !focusLensActive;
      updateFocusLensUi();
      if (focusLensActive) showToast("عدسة التركيز مفعّلة", "اسحب نافذة العدسة للأعلى والأسفل مع سطور القراءة.", "info", 2400);
    });
    $("btn-lens-smaller")?.addEventListener("click", () => {
      focusLensHeight = Math.max(78, focusLensHeight - 28);
      updateFocusLensUi();
    });
    $("btn-lens-larger")?.addEventListener("click", () => {
      focusLensHeight = Math.min(340, focusLensHeight + 28);
      updateFocusLensUi();
    });
    $("btn-lens-close")?.addEventListener("click", () => {
      focusLensActive = false;
      updateFocusLensUi();
    });

    $("btn-reader-toggle-hl")?.addEventListener("click", () => {
      highlightsHidden = !highlightsHidden;
      updateHighlightsToggleUi();
      showToast(highlightsHidden ? "أُخفيت التظليلات مؤقتاً" : "أُعيد إظهار التظليلات", "", "info", 1600);
    });

    $("btn-close-reader-dict")?.addEventListener("click", () => $("reader-dict-sheet")?.classList.add("hidden"));

    $("reader-toc-list")?.addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-reader-hl]");
      if (delBtn) {
        deleteHighlightRecord(delBtn.dataset.delReaderHl);
        return;
      }
      const row = e.target.closest("[data-jump-hl-page]");
      if (!row) return;
      closeAllReaderSheets();
      if (activeFormat === "epub" && row.dataset.jumpHlCfi && epubRendition) {
        epubRendition.display(row.dataset.jumpHlCfi);
      } else {
        jumpToPage(Number(row.dataset.jumpHlPage) || 1);
      }
    });

    $$(".rtheme-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTheme = btn.dataset.rtheme;
        if (!ALLOWED_THEMES.has(nextTheme)) return;
        readerTheme = nextTheme;
        applyReaderThemeUi();
        saveBookReaderPrefs();
      });
    });

    $("btn-reader-mode-page")?.addEventListener("click", () => {
      readerMode = "page";
      applyReaderModeButtons();
      saveBookReaderPrefs();
      if (activeFormat === "pdf") renderPdfView();
      else if (epubRendition) epubRendition.flow("paginated");
    });
    $("btn-reader-mode-scroll")?.addEventListener("click", () => {
      readerMode = "scroll";
      applyReaderModeButtons();
      saveBookReaderPrefs();
      if (activeFormat === "pdf") renderPdfView();
      else if (epubRendition) epubRendition.flow("scrolled-doc");
    });

    $("reader-ambient-select")?.addEventListener("change", (e) => {
      ambient.start(e.target.value);
    });
    $("reader-autohide-select")?.addEventListener("change", (e) => {
      saveLocalPrefs({ readerAutoHideSec: Number(e.target.value) || 0 });
      resetAutoHideTimer();
    });
  }

  return { bind, openReader, closeReader };
}
