/**
 * تطبيق «ص» — وحدة القارئ الاحترافي (PDF.js + EPUB.js) والتحميل المئوي للأوفلاين
 * تحفظ كافة ميزات القراءة الأصلية + وكيل CORS عبر saad-bridge + نجوم القراءة للأطفال
 */

const LOCAL_PDF_LIB_URL = "./libs/pdf.min.js";
const LOCAL_PDF_WORKER_URL = "./libs/pdf.worker.min.js";
const LOCAL_JSZIP_LIB_URL = "./libs/jszip.min.js";
const LOCAL_EPUB_LIB_URL = "./libs/epub.min.js";

const CDN_PDF_LIB_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const CDN_PDF_WORKER_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const PDF_CMAP_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/";
const PDF_STD_FONTS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/";
const CDN_JSZIP_LIB_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
const CDN_EPUB_LIB_URL = "https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js";

const READER_THEMES = {
  ivory:  { bg: "#faf6ef", fg: "#1e1915", link: "#1e3a5f" },
  sepia:  { bg: "#f1e4cd", fg: "#35271a", link: "#7a3b18" },
  sage:   { bg: "#e7efe8", fg: "#1b2b22", link: "#155e44" },
  amoled: { bg: "#070709", fg: "#e2dcd5", link: "#93c5fd" }
};

const HIGHLIGHT_FILLS = {
  amber: "rgba(245, 158, 11, 0.34)",
  rose:  "rgba(225, 29, 72, 0.28)",
  mint:  "rgba(16, 185, 129, 0.30)",
  sky:   "rgba(59, 130, 246, 0.28)"
};

export function createReaderEngine({
  state,
  $,
  $$,
  escapeHtml,
  normalizeArabic,
  findBookById,
  getPartnerById,
  canReadBook,
  checkDeviceLimitForBook,
  isRunningInNativeApp,
  isEffectiveOffline,
  getSaadBridgeUrl,
  fetchWithBridgeFallback,
  Vault,
  SaadDownloader,
  loadVaultIndex,
  requireSignedIn,
  askAction,
  showToast,
  openModal,
  closeAllModals,
  persistBookProgress,
  saveScopedLocalState,
  incrementTodayReadingMinutes,
  isKidsMode,
  awardKidsStars,
  renderAllViews,
  renderLibraryView,
  openBookPage,
  paintStarPicker,
  submitBookRating,
  db,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  increment
}) {
  const scriptPromises = {};
  let usingLocalPdf = false;

  function loadScriptOnce(src) {
    if (scriptPromises[src]) return scriptPromises[src];
    scriptPromises[src] = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) return resolve();
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        s.remove();
        delete scriptPromises[src];
        reject(new Error(`تعذّر تحميل ${src}`));
      };
      document.head.appendChild(s);
    });
    return scriptPromises[src];
  }

  async function ensurePdfEngine() {
    if (!window.pdfjsLib) {
      try {
        await loadScriptOnce(LOCAL_PDF_LIB_URL);
        usingLocalPdf = true;
      } catch {
        await loadScriptOnce(CDN_PDF_LIB_URL);
        usingLocalPdf = false;
      }
    }
    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = usingLocalPdf ? LOCAL_PDF_WORKER_URL : CDN_PDF_WORKER_URL;
    }
    return window.pdfjsLib;
  }

  async function ensureEpubEngine() {
    if (!window.JSZip) {
      try { await loadScriptOnce(LOCAL_JSZIP_LIB_URL); }
      catch { await loadScriptOnce(CDN_JSZIP_LIB_URL); }
    }
    if (typeof window.ePub !== "function") {
      try { await loadScriptOnce(LOCAL_EPUB_LIB_URL); }
      catch { await loadScriptOnce(CDN_EPUB_LIB_URL); }
    }
    return window.ePub;
  }

  function scheduleBackgroundEngineWarmup() {
    const run = () => {
      ensurePdfEngine().catch(() => {});
      ensureEpubEngine().catch(() => {});
    };
    if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 2500 });
    else setTimeout(run, 1200);
  }

  /* ---------- جلب ملف الكتاب (مع وكيل CORS تلقائي عبر saad-bridge) ---------- */
  async function resolveBookEndpointAndHeaders(book, previewPct = 0) {
    const partner = getPartnerById(book.partnerId);
    const headers = {};
    if (state.user) {
      const token = await state.user.getIdToken();
      headers["Authorization"] = `Bearer ${token}`;
    }
    const bridgeBase = (partner?.bridgeUrl || getSaadBridgeUrl()).replace(/\/+$/, "");
    let endpoint = String(book.fileUrl || "").trim();
    if (!endpoint && bridgeBase) {
      endpoint = `${bridgeBase}/read?bookId=${encodeURIComponent(book.externalId || book.id)}${previewPct > 0 ? "&preview=1" : ""}`;
    }
    return { endpoint, headers: endpoint.startsWith(bridgeBase) ? headers : {} };
  }

  async function fetchBookBuffer(book, previewPct = 0) {
    if (book.isLocal) {
      const rec = await Vault.getLocal(book.id);
      const buf = await Vault.readFileBuffer(rec);
      if (!buf) throw new Error("تعذّر قراءة ملف الكتاب من ذاكرة الجهاز.");
      return { buffer: buf, format: rec.format || book.format || "pdf", previewPercent: 0 };
    }

    if (!previewPct) {
      const cached = await Vault.getOffline(book.id).catch(() => null);
      if (cached) {
        const buf = await Vault.readFileBuffer(cached);
        if (buf) return { buffer: buf, format: cached.format || book.format || "pdf", previewPercent: 0 };
      }
    }

    if (isEffectiveOffline()) {
      throw new Error("أنت في وضع الأوفلاين وهذا الكتاب غير محفوظ في خزنتك المحلية.");
    }

    const { endpoint, headers } = await resolveBookEndpointAndHeaders(book, previewPct);
    if (!endpoint) throw new Error("لم يُربط ملف رقمي لهذا الكتاب بعد.");

    const res = await fetchWithBridgeFallback(endpoint, headers);
    const ct = (res.headers.get("Content-Type") || "").toLowerCase();
    const fmtHeader = (res.headers.get("X-Book-Format") || "").toLowerCase();
    const serverPrev = Number(res.headers.get("X-Preview-Percent") || 0);
    const format = fmtHeader === "epub" || ct.includes("epub") || endpoint.toLowerCase().includes(".epub") ? "epub" : "pdf";
    const buffer = await res.arrayBuffer();
    return { buffer, format, previewPercent: serverPrev || previewPct };
  }

  async function toggleBookOfflineDownload(book) {
    if (!book || book.isLocal) return;
    if (!isRunningInNativeApp() && !state.isAdmin) {
      return showToast("متاح عبر تطبيق الأندرويد", "ثبّت تطبيق ص لحفظ الكتب وقراءتها بدون إنترنت.", "info");
    }
    if (!requireSignedIn("حفظ الكتب للقراءة بدون إنترنت")) return;

    const taskId = `book_${book.id}`;
    const existing = SaadDownloader.getTask(taskId);

    if (state.offlineIds.has(book.id)) {
      return askAction("إزالة النسخة الأوفلاين", `هل تريد حذف النسخة المحفوظة بدون إنترنت من كتاب «${book.title}»؟`, "إزالة", async () => {
        await Vault.deleteOffline(book.id);
        await loadVaultIndex();
        renderLibraryView();
        if (state.activeView === "book" && state.activeBookId === book.id) openBookPage(book.id, false);
        showToast("أُزيلت النسخة الأوفلاين", "", "info", 2000);
      }, "delete_outline");
    }

    if (existing?.status === "downloading") {
      await SaadDownloader.pause(taskId);
      showToast(`توقف حفظ الكتاب عند ${existing.percent}%`, "يمكنك الاستئناف من نفس النقطة لاحقاً.", "info", 2400);
      return;
    }

    if (isEffectiveOffline()) {
      return showToast("لا يوجد اتصال بالإنترنت", "اتصل بالشبكة لحفظ الكتاب.", "warning");
    }

    try {
      const { endpoint, headers } = await resolveBookEndpointAndHeaders(book, 0);
      if (!endpoint) throw new Error("لم يُربط ملف رقمي لهذا الكتاب بعد.");
      const ext = book.format === "epub" ? "epub" : "pdf";
      await SaadDownloader.startOrResume({
        id: taskId,
        url: endpoint,
        kind: "book",
        relativePath: `offline_books/${book.id}.${ext}`,
        headers,
        meta: { id: book.id, title: book.title, format: ext }
      });
    } catch (err) {
      showToast("تعذّر بدء الحفظ", err.message, "error");
    }
  }

  /* ---------- أشرطة القارئ والسمات ---------- */
  function clearHudTimer() {
    if (state.reader.hudTimer) {
      clearTimeout(state.reader.hudTimer);
      state.reader.hudTimer = null;
    }
  }

  function setReaderHudVisible(visible, scheduleAutoHide = true) {
    state.reader.hudVisible = Boolean(visible);
    $("view-reader")?.classList.toggle("hud-hidden", !state.reader.hudVisible);
    clearHudTimer();

    if (state.reader.hudVisible && scheduleAutoHide) {
      const secs = Number(state.prefs.hudTimeoutSec ?? 8);
      if (secs > 0) {
        state.reader.hudTimer = setTimeout(() => {
          if ($("modal-backdrop")?.classList.contains("hidden")) setReaderHudVisible(false, false);
        }, secs * 1000);
      }
    }
  }

  function getEffectiveReaderTheme() {
    if (state.prefs.autoNightPaper) {
      const hr = new Date().getHours();
      if (hr >= 19 || hr < 6) return "amoled";
    }
    return state.prefs.readerTheme || "ivory";
  }

  function applyReaderTypographyAndTheme() {
    const shell = $("view-reader");
    const rTheme = getEffectiveReaderTheme();
    const tColors = READER_THEMES[rTheme] || READER_THEMES.ivory;
    const warmth = Math.min(60, Math.max(0, Number(state.prefs.warmth) || 0));

    if (shell) shell.dataset.readerTheme = rTheme;
    if ($("reader-warmth-overlay")) {
      $("reader-warmth-overlay").style.backgroundColor = `rgba(255, 166, 62, ${(warmth / 100) * 0.40})`;
    }

    const rend = state.reader.rendition;
    if (rend) {
      rend.themes.default({
        "html, body": {
          direction: "rtl",
          "background-color": `${tColors.bg} !important`,
          color: `${tColors.fg} !important`,
          "font-family": `"${state.prefs.fontFamily || "Amiri"}", "Tajawal", serif !important`,
          "font-size": `${state.prefs.fontSize || 110}% !important`,
          "line-height": `${state.prefs.lineHeight || 1.8} !important`,
          "text-align": "justify",
          padding: "0 10px !important"
        },
        "p, div, span, li, h1, h2, h3, h4": {
          color: `${tColors.fg} !important`,
          "font-family": `"${state.prefs.fontFamily || "Amiri"}", "Tajawal", serif !important`,
          "line-height": `${state.prefs.lineHeight || 1.8} !important`
        },
        "a": { color: `${tColors.link} !important` },
        "img": { "max-width": "100% !important", height: "auto !important" }
      });
    }
  }

  function showPreviewLockOverlay() {
    const r = state.reader;
    if (r.previewLocked) return;
    r.previewLocked = true;
    const partner = getPartnerById(r.book?.partnerId);
    $("reader-preview-lock-msg").textContent = `وصلت إلى حد المعاينة المجانية (${r.previewPercent}%). اشترك لدى ${partner?.name || "المكتبة"} أو فعّل عضوية ص Pro لإكمال الكتاب بالكامل.`;
    const siteBtn = $("btn-preview-lock-site");
    if (partner?.websiteUrl) { siteBtn.href = partner.websiteUrl; siteBtn.classList.remove("hidden"); }
    else siteBtn.classList.add("hidden");
    $("reader-preview-lock")?.classList.remove("hidden");
  }

  /* ---------- فتح وإغلاق القارئ ---------- */
  async function openBookReader(bookId, jumpTarget = null, previewPct = 0) {
    const book = findBookById(bookId);
    if (!book) return;

    // حظر قراءة الكتب السحابية في الويب من المصدر (يُسمح فقط بملفات الجهاز المستوردة محلياً)
    if (!isRunningInNativeApp() && !book.isLocal && !state.isAdmin) {
      openBookPage(book.id);
      showToast("القراءة متاحة عبر تطبيق «ص»", "ثبّت تطبيق الأندرويد الرسمي لقراءة الكتب السحابية.", "info", 3200);
      return;
    }

    const accessible = canReadBook(book);
    if (!accessible && !previewPct) return openBookPage(book.id);
    if (accessible && !checkDeviceLimitForBook(book)) return;

    destroyActiveReaderEngine();

    state.reader.open = true;
    state.reader.book = book;
    state.reader.toc = [];
    state.reader.previewPercent = accessible ? 0 : previewPct;
    state.reader.previewLocked = false;
    state.reader.sessionPagesTurned = 0;
    state.reader.sessionStartMs = Date.now();
    state.reader.focusMode = false;

    $("app-shell").classList.add("hidden");
    $("floating-dock").classList.add("hidden");
    $("view-reader").classList.remove("hidden");
    $("reader-preview-lock")?.classList.add("hidden");
    $("reader-focus-overlay")?.classList.add("hidden");
    $("btn-tool-focus")?.classList.remove("active");
    setReaderHudVisible(true, true);

    $("reader-book-title").textContent = book.title;
    $("reader-chapter-label").textContent = book.authorName || "";
    $("reader-loading").classList.remove("hidden");
    $("epub-viewer").classList.add("hidden");
    $("pdf-viewer").classList.add("hidden");
    hideSelectionBar();

    const prevPill = $("reader-preview-pill");
    if (prevPill) {
      prevPill.textContent = `معاينة ${state.reader.previewPercent}%`;
      prevPill.classList.toggle("hidden", !state.reader.previewPercent);
    }

    const offBtn = $("btn-reader-offline-save");
    if (offBtn) {
      offBtn.classList.toggle("hidden", Boolean(book.isLocal || state.reader.previewPercent > 0));
      const already = state.offlineIds.has(book.id);
      offBtn.classList.toggle("is-active", already);
      offBtn.querySelector(".ms-icon").textContent = already ? "offline_pin" : "cloud_download";
    }

    applyReaderTypographyAndTheme();

    try {
      const { buffer, format, previewPercent: effectivePrev } = await fetchBookBuffer(book, state.reader.previewPercent);
      state.reader.format = format;
      state.reader.previewPercent = accessible ? 0 : effectivePrev;
      $("pdf-zoom-controls")?.classList.toggle("hidden", format !== "pdf");
      $("epub-typo-controls")?.classList.toggle("hidden", format === "pdf");

      const fmtHint = $("reader-format-hint");
      if (fmtHint) {
        fmtHint.textContent = format === "pdf"
          ? "ملف PDF: اضغط مطوّلاً لتحديد جملة وتظليلها، وللكتب المصوّرة استخدم زر الاقتباس لحفظ ملاحظة للصفحة."
          : "ملف EPUB: حدّد أي سطر للتظليل، الترجمة الفورية، أو صناعة بطاقة اقتباس فنية.";
      }

      if (format === "pdf") await initPdfReader(book, buffer, jumpTarget);
      else await initEpubReader(book, buffer, jumpTarget);

      $("reader-loading").classList.add("hidden");
      updateReaderBookmarkIcon();

      state.reader.readMinuteTimer = setInterval(() => {
        if (state.reader.open && !document.hidden) {
          incrementTodayReadingMinutes(1);
          updateReaderProgressUI();
        }
      }, 60000);

      if (!book.isLocal && !isEffectiveOffline()) {
        updateDoc(doc(db, "books", book.id), { readsCount: increment(1) }).catch(() => {});
      }
    } catch (err) {
      $("reader-loading").classList.add("hidden");
      closeBookReader();
      showToast("تعذّر فتح الكتاب", err.message, "error", 4800);
    }
  }

  function destroyActiveReaderEngine() {
    clearHudTimer();
    if (state.reader.readMinuteTimer) { clearInterval(state.reader.readMinuteTimer); state.reader.readMinuteTimer = null; }
    if (state.reader.selectionDebounce) { clearTimeout(state.reader.selectionDebounce); state.reader.selectionDebounce = null; }
    if (state.reader.pdfScrollRaf) { cancelAnimationFrame(state.reader.pdfScrollRaf); state.reader.pdfScrollRaf = null; }
    try { state.reader.pdfObserver?.disconnect(); } catch { /* ignore */ }
    try { state.reader.rendition?.destroy(); state.reader.epubBook?.destroy(); } catch { /* ignore */ }
    try { state.reader.pdfDoc?.destroy(); } catch { /* ignore */ }

    state.reader.pdfObserver = null;
    state.reader.pdfRenderedPages = new Set();
    state.reader.pdfRenderingSet = new Set();
    state.reader.rendition = null;
    state.reader.epubBook = null;
    state.reader.pdfDoc = null;
    state.reader.locationsReady = false;
    if ($("epub-viewer")) $("epub-viewer").innerHTML = "";
    if ($("pdf-pages-container")) $("pdf-pages-container").innerHTML = "";
  }

  function closeBookReader() {
    destroyActiveReaderEngine();
    state.reader.open = false;
    state.reader.book = null;
    state.reader.previewPercent = 0;
    state.reader.previewLocked = false;
    hideSelectionBar();

    $("view-reader").classList.add("hidden");
    $("app-shell").classList.remove("hidden");
    $("floating-dock").classList.remove("hidden");
    renderAllViews();
    if (state.activeView === "book" && state.activeBookId) openBookPage(state.activeBookId, false);
  }

  /* ---------- محرك PDF (تمرير متصل / صفحة / صفحتان + طبقة النص الرسمية) ---------- */
  async function initPdfReader(book, buffer, jumpTarget) {
    const pdfjs = await ensurePdfEngine();
    const viewer = $("pdf-viewer");
    viewer.classList.remove("hidden");

    const docOpts = { data: buffer.slice(0), useSystemFonts: true };
    if (!isEffectiveOffline()) {
      docOpts.cMapUrl = PDF_CMAP_URL;
      docOpts.cMapPacked = true;
      docOpts.standardFontDataUrl = PDF_STD_FONTS_URL;
    }

    const pdfDoc = await pdfjs.getDocument(docOpts).promise;
    state.reader.pdfDoc = pdfDoc;
    state.reader.pdfTotal = pdfDoc.numPages || 1;
    state.reader.pdfScale = 1.0;

    const outline = await pdfDoc.getOutline().catch(() => null);
    state.reader.toc = Array.isArray(outline) && outline.length
      ? outline.map((o, idx) => ({ label: o.title || `فصل ${idx + 1}`, dest: o.dest, pageNum: idx + 1 }))
      : [];

    const savedPage = state.reader.previewPercent > 0 ? 1 : Number(jumpTarget?.page || state.progressMap[book.id]?.page || 1);
    state.reader.pdfPage = Math.min(state.reader.pdfTotal, Math.max(1, savedPage));

    await buildPdfLayout();
  }

  function detectCenterPdfPage() {
    const viewer = $("pdf-viewer");
    const container = $("pdf-pages-container");
    if (!viewer || !container || state.prefs.readerMode !== "scroll") return;

    const vRect = viewer.getBoundingClientRect();
    const centerY = vRect.top + vRect.height * 0.45;
    const slots = container.children;
    let closestPage = state.reader.pdfPage;
    let minDist = Infinity;

    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const r = s.getBoundingClientRect();
      if (r.bottom < vRect.top - 200 || r.top > vRect.bottom + 200) continue;
      const dist = Math.abs(((r.top + r.bottom) / 2) - centerY);
      if (dist < minDist) {
        minDist = dist;
        closestPage = Number(s.dataset.pdfPageNum) || closestPage;
      }
    }

    if (closestPage !== state.reader.pdfPage) {
      state.reader.pdfPage = closestPage;
      state.reader.sessionPagesTurned += 1;
      syncPdfProgressState();
    }
  }

  async function buildPdfLayout() {
    const r = state.reader;
    if (!r.pdfDoc) return;

    try { r.pdfObserver?.disconnect(); } catch { /* ignore */ }
    r.pdfRenderedPages.clear();
    r.pdfRenderingSet.clear();

    const viewer = $("pdf-viewer");
    const container = $("pdf-pages-container");
    const mode = state.prefs.readerMode || "scroll";
    viewer.className = `pdf-viewer mode-${mode}`;
    container.innerHTML = "";

    const showArrows = mode !== "scroll";
    $("btn-page-prev")?.classList.toggle("hidden", !showArrows);
    $("btn-page-next")?.classList.toggle("hidden", !showArrows);
    $("pdf-zoom-label").textContent = `${Math.round(r.pdfScale * 100)}%`;

    if (mode === "scroll") {
      const p1 = await r.pdfDoc.getPage(1);
      const vp1 = p1.getViewport({ scale: 1 });
      const targetW = Math.min(window.innerWidth, 940) * r.pdfScale;
      const estH = Math.round((vp1.height / vp1.width) * targetW);

      const frag = document.createDocumentFragment();
      for (let i = 1; i <= r.pdfTotal; i++) {
        const slot = document.createElement("div");
        slot.className = "pdf-page-slot";
        slot.dataset.pdfPageNum = String(i);
        slot.style.width = `${Math.round(targetW)}px`;
        slot.style.minHeight = `${estH}px`;
        frag.appendChild(slot);
      }
      container.appendChild(frag);

      r.pdfObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const pNum = Number(entry.target.dataset.pdfPageNum);
            renderPdfPageIntoSlot(pNum, entry.target);
          }
        });
      }, { root: viewer, rootMargin: "550px 0px", threshold: 0.01 });

      $$(".pdf-page-slot", container).forEach((s) => r.pdfObserver.observe(s));

      const targetSlot = container.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`);
      if (targetSlot) {
        await renderPdfPageIntoSlot(r.pdfPage, targetSlot);
        targetSlot.scrollIntoView({ behavior: "instant", block: "start" });
      }
      syncPdfProgressState();
    } else {
      await renderPdfPaginatedView();
    }
  }

  async function renderPdfPageIntoSlot(pageNum, slot, maxWidthOverride = null) {
    const r = state.reader;
    if (!r.pdfDoc || r.pdfRenderedPages.has(pageNum) || r.pdfRenderingSet.has(pageNum)) return;
    r.pdfRenderingSet.add(pageNum);

    try {
      const page = await r.pdfDoc.getPage(pageNum);
      const baseVp = page.getViewport({ scale: 1 });
      const availW = maxWidthOverride || Math.min(window.innerWidth, 940);
      const fitScale = (availW / baseVp.width) * r.pdfScale;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const vp = page.getViewport({ scale: fitScale * dpr });
      const cssVp = page.getViewport({ scale: fitScale });

      const canvas = document.createElement("canvas");
      canvas.className = "pdf-page-canvas";
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      canvas.style.width = `${Math.floor(cssVp.width)}px`;
      canvas.style.height = `${Math.floor(cssVp.height)}px`;

      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      const textLayer = document.createElement("div");
      textLayer.className = "pdf-text-layer";
      textLayer.style.width = canvas.style.width;
      textLayer.style.height = canvas.style.height;
      textLayer.style.setProperty("--scale-factor", String(cssVp.scale));

      slot.innerHTML = "";
      slot.style.width = canvas.style.width;
      slot.style.minHeight = canvas.style.height;
      slot.appendChild(canvas);
      slot.appendChild(textLayer);

      try {
        const textContent = await page.getTextContent({ includeMarkedContent: false });
        if (textContent?.items?.length && typeof window.pdfjsLib?.renderTextLayer === "function") {
          await window.pdfjsLib.renderTextLayer({
            textContentSource: textContent,
            container: textLayer,
            viewport: cssVp,
            textDivs: []
          }).promise;
          const endDiv = document.createElement("div");
          endDiv.className = "endOfContent";
          textLayer.appendChild(endDiv);
        }
      } catch { /* scanned pdf */ }

      r.pdfRenderedPages.add(pageNum);
    } finally {
      r.pdfRenderingSet.delete(pageNum);
    }
  }

  async function renderPdfPaginatedView() {
    const r = state.reader;
    if (!r.pdfDoc) return;
    const container = $("pdf-pages-container");
    const isSpread = state.prefs.readerMode === "spread" && window.innerWidth >= 760;
    container.innerHTML = "";
    r.pdfRenderedPages.clear();

    const pagesToShow = isSpread && r.pdfPage < r.pdfTotal ? [r.pdfPage, r.pdfPage + 1] : [r.pdfPage];
    const eachMaxW = isSpread ? Math.floor((window.innerWidth - 24) / 2) : Math.min(window.innerWidth, 940);

    for (const pNum of pagesToShow) {
      const slot = document.createElement("div");
      slot.className = "pdf-page-slot";
      container.appendChild(slot);
      await renderPdfPageIntoSlot(pNum, slot, eachMaxW);
    }
    syncPdfProgressState();
  }

  function syncPdfProgressState() {
    const r = state.reader;
    r.percent = Math.round((r.pdfPage / r.pdfTotal) * 100);
    r.currentChapterTitle = `صفحة ${r.pdfPage} من ${r.pdfTotal}`;
    $("reader-chapter-label").textContent = r.currentChapterTitle;

    if (r.previewPercent > 0) {
      const maxAllowed = Math.max(1, Math.ceil((r.previewPercent / 100) * r.pdfTotal));
      if (r.pdfPage > maxAllowed) { showPreviewLockOverlay(); return; }
    }

    updateReaderProgressUI();
    updateReaderBookmarkIcon();
    persistBookProgress(r.book, { page: r.pdfPage, totalPages: r.pdfTotal, percent: r.percent, chapterTitle: r.currentChapterTitle });

    if (isKidsMode() && r.sessionPagesTurned > 0 && r.sessionPagesTurned % 3 === 0) {
      awardKidsStars(1);
    }

    if (r.pdfPage === r.pdfTotal && r.pdfTotal > 2 && r.completionShownForId !== r.book.id && r.sessionPagesTurned > 0 && !r.previewPercent) {
      r.completionShownForId = r.book.id;
      if (isKidsMode()) awardKidsStars(3);
      openCompletionModal(r.book);
    }
  }

  /* ---------- محرك EPUB ---------- */
  async function initEpubReader(book, buffer, jumpTarget) {
    await ensureEpubEngine();
    const viewer = $("epub-viewer");
    viewer.innerHTML = "";
    viewer.classList.remove("hidden");

    const epubBook = window.ePub(buffer.slice(0));
    state.reader.epubBook = epubBook;
    await epubBook.ready;

    const nav = await epubBook.loaded.navigation.catch(() => null);
    state.reader.toc = flattenToc(nav?.toc || []);

    const mode = state.prefs.readerMode || "scroll";
    const flow = mode === "scroll" ? "scrolled-doc" : "paginated";
    const spread = mode === "spread" ? "auto" : "none";

    $("btn-page-prev")?.classList.toggle("hidden", mode === "scroll");
    $("btn-page-next")?.classList.toggle("hidden", mode === "scroll");

    const rendition = epubBook.renderTo(viewer, { width: "100%", height: "100%", spread, flow, allowScriptedContent: false });
    state.reader.rendition = rendition;
    applyReaderTypographyAndTheme();

    rendition.hooks.content.register((contents) => {
      const docEl = contents.document;
      const head = docEl.head;
      if (head && !docEl.getElementById("saad-reader-fonts")) {
        const link = docEl.createElement("link");
        link.id = "saad-reader-fonts";
        link.rel = "stylesheet";
        link.href = `${window.location.origin}/fonts/local-fonts.css`;
        head.appendChild(link);
      }

      let tsX = 0, tsY = 0;
      docEl.addEventListener("touchstart", (e) => {
        if (e.touches.length === 1) { tsX = e.touches[0].clientX; tsY = e.touches[0].clientY; }
      }, { passive: true });
      docEl.addEventListener("touchend", (e) => {
        if (e.changedTouches.length !== 1 || state.prefs.readerMode === "scroll") return;
        const dx = e.changedTouches[0].clientX - tsX;
        const dy = e.changedTouches[0].clientY - tsY;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          if (dx > 0) readerNextPage(); else readerPrevPage();
        }
      }, { passive: true });

      docEl.addEventListener("click", (e) => {
        const sel = contents.window.getSelection();
        if (sel && sel.toString().trim().length > 0) return;
        if (e.target.closest("a, button")) return;
        handleReaderTapZone(e.clientX, contents.window.innerWidth);
      });
    });

    rendition.on("selected", (cfiRange, contents) => {
      const text = contents.window.getSelection()?.toString().trim() || "";
      if (text.length < 2) return;
      state.reader.pendingSelection = { text, cfiRange, contents };
      $("reader-selection-bar")?.classList.remove("hidden");
    });

    rendition.on("relocated", (location) => {
      const start = location?.start;
      if (!start) return;
      state.reader.currentCfi = start.cfi || "";
      state.reader.currentSpineIndex = Number(start.index) || 0;
      state.reader.sessionPagesTurned += 1;

      const chap = state.reader.toc.find((t) => start.href && t.href && start.href.includes(t.href.split("#")[0]));
      state.reader.currentChapterTitle = chap?.label || book.authorName || "";
      $("reader-chapter-label").textContent = state.reader.currentChapterTitle;

      let pct = 0;
      if (state.reader.locationsReady && epubBook.locations?.length()) {
        pct = Math.round((epubBook.locations.percentageFromCfi(start.cfi) || 0) * 100);
      } else if (typeof start.percentage === "number") {
        pct = Math.round(start.percentage * 100);
      } else if (epubBook.spine?.items?.length) {
        pct = Math.round(((state.reader.currentSpineIndex + 1) / epubBook.spine.items.length) * 100);
      }

      state.reader.percent = Math.min(100, Math.max(0, pct));
      if (state.reader.previewPercent > 0 && state.reader.percent > state.reader.previewPercent) { showPreviewLockOverlay(); return; }

      updateReaderProgressUI();
      updateReaderBookmarkIcon();
      persistBookProgress(book, { cfi: state.reader.currentCfi, percent: state.reader.percent, chapterTitle: state.reader.currentChapterTitle });

      if (isKidsMode() && state.reader.sessionPagesTurned % 3 === 0) awardKidsStars(1);

      if (state.reader.percent >= 97 && state.reader.completionShownForId !== book.id && state.reader.sessionPagesTurned > 1 && !state.reader.previewPercent) {
        state.reader.completionShownForId = book.id;
        if (isKidsMode()) awardKidsStars(3);
        openCompletionModal(book);
      }
    });

    const savedCfi = state.reader.previewPercent > 0 ? undefined : (jumpTarget?.cfi || state.progressMap[book.id]?.cfi || undefined);
    await rendition.display(savedCfi);
    applySavedEpubHighlights(book.id);
    epubBook.locations.generate(1200).then(() => { state.reader.locationsReady = true; }).catch(() => {});
  }

  function handleReaderTapZone(clientX, width) {
    const mode = state.prefs.readerMode || "scroll";
    if (mode === "scroll") { setReaderHudVisible(!state.reader.hudVisible, true); return; }
    const ratio = clientX / Math.max(1, width);
    if (ratio < 0.24) readerNextPage();
    else if (ratio > 0.76) readerPrevPage();
    else setReaderHudVisible(!state.reader.hudVisible, true);
  }

  function flattenToc(items, out = [], depth = 0) {
    for (const item of items || []) {
      out.push({ label: String(item.label || "").trim(), href: item.href || "", depth });
      if (Array.isArray(item.subitems) && item.subitems.length) flattenToc(item.subitems, out, depth + 1);
    }
    return out;
  }

  function applySavedEpubHighlights(bookId) {
    const rend = state.reader.rendition;
    if (!rend) return;
    state.highlights.filter((h) => h.bookId === bookId && h.cfiRange).forEach((h) => {
      try {
        rend.annotations.highlight(h.cfiRange, { id: h.id }, null, "sq-hl", {
          fill: HIGHLIGHT_FILLS[h.color] || HIGHLIGHT_FILLS.amber, "fill-opacity": "0.55"
        });
      } catch { /* ignore */ }
    });
  }

  function readerNextPage() {
    const r = state.reader;
    if (!r.open || r.previewLocked) return;
    if (r.format === "pdf") {
      const step = (state.prefs.readerMode === "spread" && window.innerWidth >= 760) ? 2 : 1;
      if (r.pdfPage + step <= r.pdfTotal) {
        r.pdfPage += step;
        r.sessionPagesTurned += 1;
        if (state.prefs.readerMode === "scroll") {
          $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`)?.scrollIntoView({ behavior: "smooth" });
          syncPdfProgressState();
        } else renderPdfPaginatedView();
      }
    } else r.rendition?.next();
  }

  function readerPrevPage() {
    const r = state.reader;
    if (!r.open) return;
    if (r.format === "pdf") {
      const step = (state.prefs.readerMode === "spread" && window.innerWidth >= 760) ? 2 : 1;
      if (r.pdfPage > 1) {
        r.pdfPage = Math.max(1, r.pdfPage - step);
        r.sessionPagesTurned += 1;
        if (state.prefs.readerMode === "scroll") {
          $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${r.pdfPage}"]`)?.scrollIntoView({ behavior: "smooth" });
          syncPdfProgressState();
        } else renderPdfPaginatedView();
      }
    } else r.rendition?.prev();
  }

  function updateReaderProgressUI() {
    const r = state.reader;
    const pct = Math.min(100, Math.max(0, Number(r.percent) || 0));
    $("reader-scrubber").value = pct;
    $("reader-achievement-text").textContent = r.format === "pdf" ? `${pct}% · صفحة ${r.pdfPage} من ${r.pdfTotal}` : `${pct}%`;

    const timerEl = $("reader-timer-label");
    if (timerEl) {
      if (r.format === "pdf" && r.pdfTotal > 1) {
        const remPages = Math.max(0, r.pdfTotal - r.pdfPage);
        const estMins = Math.max(1, Math.round(remPages * 1.4));
        timerEl.textContent = remPages === 0 ? "الصفحة الأخيرة" : `متبقي ~${estMins >= 60 ? `${Math.floor(estMins / 60)}س ${estMins % 60}د` : `${estMins} د`}`;
      } else {
        timerEl.textContent = `اليوم: ${state.dailyRead?.mins || 0}/${state.prefs.dailyGoalMins || 20} د`;
      }
    }
  }

  function hideSelectionBar() {
    $("reader-selection-bar")?.classList.add("hidden");
    state.reader.pendingSelection = null;
  }

  async function saveHighlight(color = "amber", note = "", manualText = "") {
    const sel = state.reader.pendingSelection;
    const book = state.reader.book;
    const text = (manualText || sel?.text || "").replace(/\s+/g, " ").trim();
    if (!text || !book) return;

    const id = `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const item = {
      id,
      bookId: book.id,
      bookTitle: book.title,
      text: text.slice(0, 600),
      color,
      note: note.trim(),
      cfiRange: sel?.cfiRange || "",
      page: state.reader.format === "pdf" ? state.reader.pdfPage : null,
      createdAtMs: Date.now()
    };

    state.highlights.unshift(item);
    saveScopedLocalState("highlights");

    if (state.reader.rendition && item.cfiRange) {
      try {
        state.reader.rendition.annotations.highlight(item.cfiRange, { id }, null, "sq-hl", {
          fill: HIGHLIGHT_FILLS[color] || HIGHLIGHT_FILLS.amber, "fill-opacity": "0.55"
        });
      } catch { /* ignore */ }
    }

    sel?.contents?.window?.getSelection()?.removeAllRanges();
    window.getSelection?.()?.removeAllRanges?.();
    hideSelectionBar();

    if (state.user && !isEffectiveOffline()) {
      setDoc(doc(db, "users", state.user.uid, "highlights", id), { ...item, createdAt: serverTimestamp() }).catch(() => {});
    }
    showToast("تم حفظ التظليل", "", "success", 2000);
  }

  async function toggleCurrentBookmark() {
    const r = state.reader;
    if (!r.book) return;
    const idx = state.bookmarks.findIndex((b) =>
      b.bookId === r.book.id && (r.format === "pdf" ? b.page === r.pdfPage : b.cfi === r.currentCfi)
    );
    if (idx >= 0) {
      const removed = state.bookmarks.splice(idx, 1)[0];
      saveScopedLocalState("bookmarks");
      if (state.user && !isEffectiveOffline()) deleteDoc(doc(db, "users", state.user.uid, "bookmarks", removed.id)).catch(() => {});
      updateReaderBookmarkIcon();
      return showToast("أُزيلت الإشارة المرجعية", "", "info", 1800);
    }
    const id = `bm_${Date.now().toString(36)}`;
    const bm = {
      id,
      bookId: r.book.id,
      bookTitle: r.book.title,
      format: r.format,
      cfi: r.currentCfi || "",
      page: r.format === "pdf" ? r.pdfPage : null,
      percent: r.percent,
      label: r.currentChapterTitle || `موضع ${r.percent}%`,
      createdAtMs: Date.now()
    };
    state.bookmarks.unshift(bm);
    saveScopedLocalState("bookmarks");
    if (state.user && !isEffectiveOffline()) {
      setDoc(doc(db, "users", state.user.uid, "bookmarks", id), { ...bm, createdAt: serverTimestamp() }).catch(() => {});
    }
    updateReaderBookmarkIcon();
    showToast("حُفظت الإشارة المرجعية", bm.label, "success", 2000);
  }

  function updateReaderBookmarkIcon() {
    const btn = $("btn-reader-bookmark-top");
    const r = state.reader;
    if (!btn || !r.book) return;
    const saved = state.bookmarks.some((b) =>
      b.bookId === r.book.id && (r.format === "pdf" ? b.page === r.pdfPage : b.cfi && b.cfi === r.currentCfi)
    );
    btn.classList.toggle("is-active", saved);
    btn.querySelector(".ms-icon").textContent = saved ? "bookmark" : "bookmark_border";
  }

  async function runAntiSpoilerSearch(queryText) {
    const q = String(queryText || "").trim();
    const resEl = $("reader-search-results");
    const statusEl = $("reader-search-status");
    if (!q || !state.reader.book) return;

    const antiSpoiler = $("toggle-anti-spoiler")?.checked !== false;
    statusEl.textContent = "جاري البحث...";
    resEl.innerHTML = "";
    const matches = [];
    const r = state.reader;
    const qNorm = normalizeArabic(q);

    try {
      if (r.format === "epub" && r.epubBook) {
        const items = r.epubBook.spine?.spineItems || [];
        const limitIdx = antiSpoiler ? Math.min(items.length - 1, r.currentSpineIndex) : items.length - 1;
        for (let i = 0; i <= limitIdx; i++) {
          const item = items[i];
          await item.load(r.epubBook.load.bind(r.epubBook));
          const found = await item.find(q);
          found.forEach((f) => matches.push({ excerpt: f.excerpt || q, cfi: f.cfi, label: `الفصل ${i + 1}` }));
          item.unload();
          if (matches.length >= 35) break;
        }
      } else if (r.format === "pdf" && r.pdfDoc) {
        const limitPage = antiSpoiler ? r.pdfPage : r.pdfTotal;
        for (let p = 1; p <= limitPage; p++) {
          const page = await r.pdfDoc.getPage(p);
          const content = await page.getTextContent();
          const raw = content.items.map((it) => it.str).join(" ");
          if (normalizeArabic(raw).includes(qNorm)) matches.push({ excerpt: raw.slice(0, 140), page: p, label: `صفحة ${p}` });
          if (matches.length >= 35) break;
        }
      }
    } catch (err) {
      statusEl.textContent = `تعذّر البحث: ${err.message}`;
      return;
    }

    statusEl.textContent = matches.length ? `تم العثور على ${matches.length} نتيجة${antiSpoiler ? " (ضمن ما قرأته فقط)" : ""}.` : "لا توجد نتائج مطابقة.";
    resEl.innerHTML = matches.map((m, idx) => `<button type="button" class="toc-item" data-search-jump="${idx}"><strong>${escapeHtml(m.label)}</strong><span class="toc-item-sub">${escapeHtml(m.excerpt)}</span></button>`).join("");

    $$("[data-search-jump]", resEl).forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = matches[Number(btn.dataset.searchJump)];
        if (!target) return;
        closeAllModals();
        if (target.cfi) r.rendition?.display(target.cfi);
        else if (target.page) {
          r.pdfPage = target.page;
          if (state.prefs.readerMode === "scroll") {
            $("pdf-pages-container")?.querySelector(`[data-pdf-page-num="${target.page}"]`)?.scrollIntoView({ behavior: "smooth" });
            syncPdfProgressState();
          } else renderPdfPaginatedView();
        }
      });
    });
  }

  function openTocModal() {
    const r = state.reader;
    if (!r.book) return;
    const chapEl = $("toc-chapters-list");
    if (r.toc.length) {
      chapEl.innerHTML = r.toc.map((t, idx) => `<button type="button" class="toc-item" data-toc-idx="${idx}" style="padding-right:${12 + (t.depth || 0) * 14}px;"><strong class="safe-text">${escapeHtml(t.label || `فصل ${idx + 1}`)}</strong></button>`).join("");
    } else if (r.format === "pdf") {
      let html = "";
      for (let p = 1; p <= Math.min(r.pdfTotal, 400); p++) html += `<button type="button" class="toc-item" data-toc-pdf-page="${p}"><strong>صفحة ${p}</strong></button>`;
      chapEl.innerHTML = html;
    } else chapEl.innerHTML = `<p class="field-hint" style="text-align:center;padding:16px;">لا يوجد فهرس فصول مدمج.</p>`;

    const bms = state.bookmarks.filter((b) => b.bookId === r.book.id);
    $("toc-bookmarks-list").innerHTML = bms.length
      ? bms.map((b) => `<button type="button" class="toc-item" data-jump-bm="${escapeHtml(b.id)}"><strong>${escapeHtml(b.label)}</strong></button>`).join("")
      : `<p class="field-hint" style="text-align:center;padding:16px;">لا توجد إشارات محفوظة.</p>`;

    const hls = state.highlights.filter((h) => h.bookId === r.book.id);
    $("toc-highlights-list").innerHTML = hls.length
      ? hls.map((h) => `<button type="button" class="toc-item" data-jump-hl="${escapeHtml(h.id)}"><strong class="safe-text">«${escapeHtml(h.text.slice(0, 110))}»</strong></button>`).join("")
      : `<p class="field-hint" style="text-align:center;padding:16px;">لا توجد تظليلات محفوظة.</p>`;

    openModal("modal-toc");
  }

  function openCompletionModal(book) {
    const isCurr = Boolean(book.isCurriculum || getPartnerById(book.partnerId)?.type === "curriculum");
    $("comp-book-title").textContent = `أتممت قراءة «${book.title}»`;
    $("comp-rate-box").classList.toggle("hidden", Boolean(book.isLocal) || isCurr || isEffectiveOffline());
    paintStarPicker($("comp-star-picker"), 5);
    let chosenStars = 5;
    $$("[data-cstar]").forEach((b) => {
      b.onclick = () => { chosenStars = Number(b.dataset.cstar) || 5; paintStarPicker($("comp-star-picker"), chosenStars); };
    });
    $("btn-comp-open-review").onclick = async () => {
      closeAllModals();
      await submitBookRating(book, chosenStars, "");
      closeBookReader();
      openBookPage(book.id);
    };
    openModal("modal-completion");
  }

  return {
    ensurePdfEngine,
    ensureEpubEngine,
    scheduleBackgroundEngineWarmup,
    resolveBookEndpointAndHeaders,
    fetchBookBuffer,
    toggleBookOfflineDownload,
    clearHudTimer,
    setReaderHudVisible,
    applyReaderTypographyAndTheme,
    openBookReader,
    closeBookReader,
    buildPdfLayout,
    renderPdfPaginatedView,
    detectCenterPdfPage,
    syncPdfProgressState,
    readerNextPage,
    readerPrevPage,
    handleReaderTapZone,
    hideSelectionBar,
    saveHighlight,
    toggleCurrentBookmark,
    updateReaderBookmarkIcon,
    runAntiSpoilerSearch,
    openTocModal
  };
}
