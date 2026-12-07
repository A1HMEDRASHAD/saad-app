/**
 * منصة «ص» الجامعة — محرك التحميل التدريجي المستقر (js/downloader.js) v5.0
 * - تحميل الكتب المحمية عبر saad-bridge (/read?bookId=...) بتذكرة الدخول وبث HTTP 206
 * - تحميل حلقات البودكاست بمحاولة مباشرة ثم التراجع الآلي عبر الوكيل (/proxy) لتجاوز CORS
 * - إعادة محاولة تلقائية للدفعات المتعثرة على الشبكات الضعيفة (3 محاولات لكل دفعة)
 * - لا يعلّق أبداً على حالة «استئناف» عند 0%؛ إذا تعذّر البايت الأول يصفّر المهمة ويُظهر السبب بوضوح
 */

import {
  state,
  SaadDB,
  getBridgeUrl,
  showToast
} from "./core.js";

const CHUNK_SIZE = 384 * 1024; // 384 KB لكل دفعة لتناسب أضعف شبكات الجوال
const activeControllers = new Map();
const jobProgressMap = new Map();

function emitProgress(jobId, status, percent, loaded = 0, total = 0, error = "") {
  const payload = { jobId, status, percent, loaded, total, error };
  jobProgressMap.set(jobId, payload);
  window.dispatchEvent(new CustomEvent("saad-download-progress", { detail: payload }));
}

async function fetchWithRetry(url, options = {}, retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, options);
      if (res.ok || res.status === 206) return res;
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `رفض الخادم الطلب (رمز ${res.status})`);
      }
      lastErr = new Error(`استجابة غير متوقعة (${res.status})`);
    } catch (err) {
      if (err.name === "AbortError") throw err;
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 700 * (i + 1)));
  }
  throw lastErr || new Error("انقطع الاتصال أثناء التحميل.");
}

async function downloadStreamOrChunked({ jobId, url, headers = {}, signal }) {
  // فحص مبدئي (HEAD) لمعرفة الحجم ودعم التجزئة (Accept-Ranges)
  let totalSize = 0;
  let supportsRange = false;
  let contentType = "application/octet-stream";

  try {
    const head = await fetchWithRetry(url, { method: "HEAD", headers, signal }, 2);
    totalSize = Number(head.headers.get("Content-Length")) || 0;
    contentType = head.headers.get("Content-Type") || contentType;
    supportsRange = (head.headers.get("Accept-Ranges") || "").toLowerCase().includes("bytes") && totalSize > CHUNK_SIZE;
  } catch {
    supportsRange = false;
  }

  // استرجاع أي دفعات سابقة ناجحة فقط (لن يوجد شيء إذا فشل البايت الأول سابقاً)
  let saved = await SaadDB.get("download_chunks", jobId);
  let chunks = Array.isArray(saved?.chunks) ? saved.chunks : [];
  let loaded = Number(saved?.loaded) || 0;

  // المسار الأول: التحميل التدريجي بدفعات Range 206 (الأفضل للشبكات المتذبذبة)
  if (supportsRange && totalSize > 0) {
    if (loaded >= totalSize) {
      loaded = 0;
      chunks = [];
    }
    emitProgress(jobId, "downloading", Math.round((loaded / totalSize) * 100), loaded, totalSize);

    while (loaded < totalSize) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const end = Math.min(totalSize - 1, loaded + CHUNK_SIZE - 1);
      const res = await fetchWithRetry(url, {
        method: "GET",
        headers: { ...headers, Range: `bytes=${loaded}-${end}` },
        signal
      }, 3);

      const buf = await res.arrayBuffer();
      if (!buf.byteLength) break;

      chunks.push(new Uint8Array(buf));
      loaded += buf.byteLength;
      contentType = res.headers.get("Content-Type") || contentType;

      // حفظ التقدم للاستئناف الحقيقي فقط بعد نجاح استلام بيانات فعلية
      await SaadDB.put("download_chunks", { key: jobId, chunks, loaded, total: totalSize, contentType });
      emitProgress(jobId, "downloading", Math.min(99, Math.round((loaded / totalSize) * 100)), loaded, totalSize);

      if (res.status === 200) break; // الخادم أعاد الملف كاملاً دفعة واحدة
    }

    await SaadDB.del("download_chunks", jobId);
    return new Blob(chunks, { type: contentType });
  }

  // المسار الثاني: التحميل المتدفق المباشر (Stream Reader) إذا لم يدعم الخادم Range
  emitProgress(jobId, "downloading", 2, 0, totalSize);
  const res = await fetchWithRetry(url, { method: "GET", headers, signal }, 3);
  contentType = res.headers.get("Content-Type") || contentType;
  totalSize = Number(res.headers.get("Content-Length")) || totalSize;

  if (!res.body?.getReader) {
    const blob = await res.blob();
    return blob;
  }

  const reader = res.body.getReader();
  const streamChunks = [];
  let streamLoaded = 0;

  while (true) {
    if (signal.aborted) {
      reader.cancel().catch(() => {});
      throw new DOMException("Aborted", "AbortError");
    }
    const { done, value } = await reader.read();
    if (done) break;
    streamChunks.push(value);
    streamLoaded += value.byteLength;
    const pct = totalSize > 0 ? Math.min(99, Math.round((streamLoaded / totalSize) * 100)) : Math.min(90, Math.round(streamLoaded / 120000));
    emitProgress(jobId, "downloading", pct, streamLoaded, totalSize);
  }

  return new Blob(streamChunks, { type: contentType });
}

export const SaadDownloader = {
  getStatus(jobId) {
    return jobProgressMap.get(jobId) || null;
  },

  pause(jobId) {
    const ctrl = activeControllers.get(jobId);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(jobId);
    }
  },

  async refreshOfflineIndex() {
    try {
      const [books, eps, locals] = await Promise.all([
        SaadDB.getAll("offline_books"),
        SaadDB.getAll("offline_episodes"),
        SaadDB.getAll("local_books")
      ]);
      state.offlineBookIds = new Set(books.map((b) => b.id));
      state.offlineEpisodeIds = new Set(eps.map((e) => e.id));
      state.localBooks = locals.map(({ blob, ...meta }) => ({ ...meta, isLocal: true }));
    } catch { /* ignore */ }
  },

  /** تحميل كتاب محمي إلى الذاكرة الأوفلاين (IndexedDB) */
  async downloadBook(book) {
    const jobId = `book_${book.id}`;
    if (activeControllers.has(jobId)) return;

    const ctrl = new AbortController();
    activeControllers.set(jobId, ctrl);
    emitProgress(jobId, "downloading", 1);

    try {
      const headers = {};
      if (state.user) {
        const token = await state.user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const url = `${getBridgeUrl()}/read?bookId=${encodeURIComponent(book.id)}`;
      const blob = await downloadStreamOrChunked({ jobId, url, headers, signal: ctrl.signal });

      // التحقق من أن الناتج ليس رسالة خطأ نصية أو صفحة HTML
      if (blob.size < 1024 || (blob.type && blob.type.includes("text/html"))) {
        throw new Error("ملف الكتاب غير مكتمل أو غير متاح للتحميل حالياً.");
      }

      await SaadDB.put("offline_books", {
        id: book.id,
        title: book.title,
        authorName: book.authorName || "",
        coverUrl: book.coverUrl || "",
        format: book.format || "pdf",
        partnerId: book.partnerId || "",
        size: blob.size,
        savedAt: Date.now(),
        blob
      });
      state.offlineBookIds.add(book.id);
      emitProgress(jobId, "done", 100, blob.size, blob.size);
      showToast("تم حفظ الكتاب أوفلاين", `يمكنك قراءة «${book.title}» الآن بدون إنترنت.`, "success");
      return true;
    } catch (err) {
      if (err.name === "AbortError") {
        const partial = await SaadDB.get("download_chunks", jobId);
        if (partial && partial.loaded > 0) {
          emitProgress(jobId, "paused", Math.round((partial.loaded / Math.max(1, partial.total)) * 100), partial.loaded, partial.total);
        } else {
          await SaadDB.del("download_chunks", jobId).catch(() => {});
          emitProgress(jobId, "idle", 0);
        }
        return false;
      }
      // عند فشل التحميل عند 0% ننظف الحالة تماماً لمنع ظهور «استئناف» عالقة
      const partial = await SaadDB.get("download_chunks", jobId);
      if (!partial || !partial.loaded) {
        await SaadDB.del("download_chunks", jobId).catch(() => {});
        emitProgress(jobId, "idle", 0, 0, 0, err.message);
      } else {
        emitProgress(jobId, "paused", Math.round((partial.loaded / Math.max(1, partial.total)) * 100), partial.loaded, partial.total, err.message);
      }
      showToast("تعذّر تحميل الكتاب", err.message, "error", 4500);
      return false;
    } finally {
      activeControllers.delete(jobId);
    }
  },

  /** تحميل حلقة بودكاست أوفلاين (مع تمرير تلقائي عبر /proxy لتجاوز CORS) */
  async downloadEpisode(ep) {
    const jobId = `ep_${ep.id}`;
    if (activeControllers.has(jobId)) return;

    const ctrl = new AbortController();
    activeControllers.set(jobId, ctrl);
    emitProgress(jobId, "downloading", 1);

    try {
      let blob = null;
      const proxiedUrl = `${getBridgeUrl()}/proxy?url=${encodeURIComponent(ep.audioUrl)}`;

      // نمرّر التحميل مباشرة عبر وكيل الجسر المضمون ضد CORS والداعم لـ Range 206
      try {
        blob = await downloadStreamOrChunked({ jobId, url: proxiedUrl, signal: ctrl.signal });
      } catch (proxyErr) {
        if (proxyErr.name === "AbortError") throw proxyErr;
        // محاولة احتياطية مباشرة من رابط الحلقة
        blob = await downloadStreamOrChunked({ jobId, url: ep.audioUrl, signal: ctrl.signal });
      }

      if (!blob || blob.size < 2048) {
        throw new Error("ملف الحلقة الصوتي غير متاح حالياً.");
      }

      await SaadDB.put("offline_episodes", {
        id: ep.id,
        title: ep.title,
        showTitle: ep.showTitle || "",
        showId: ep.showId || "",
        feedUrl: ep.feedUrl || "",
        artwork: ep.artwork || "",
        audioUrl: ep.audioUrl,
        duration: ep.duration || 0,
        size: blob.size,
        savedAt: Date.now(),
        blob
      });
      state.offlineEpisodeIds.add(ep.id);
      emitProgress(jobId, "done", 100, blob.size, blob.size);
      showToast("تم تنزيل الحلقة", `«${ep.title}» جاهزة للاستماع بدون إنترنت.`, "success");
      return true;
    } catch (err) {
      if (err.name === "AbortError") {
        const partial = await SaadDB.get("download_chunks", jobId);
        if (partial && partial.loaded > 0) {
          emitProgress(jobId, "paused", Math.round((partial.loaded / Math.max(1, partial.total)) * 100), partial.loaded, partial.total);
        } else {
          await SaadDB.del("download_chunks", jobId).catch(() => {});
          emitProgress(jobId, "idle", 0);
        }
        return false;
      }
      const partial = await SaadDB.get("download_chunks", jobId);
      if (!partial || !partial.loaded) {
        await SaadDB.del("download_chunks", jobId).catch(() => {});
        emitProgress(jobId, "idle", 0, 0, 0, err.message);
      } else {
        emitProgress(jobId, "paused", Math.round((partial.loaded / Math.max(1, partial.total)) * 100), partial.loaded, partial.total, err.message);
      }
      showToast("تعذّر تنزيل الحلقة", err.message, "error", 4500);
      return false;
    } finally {
      activeControllers.delete(jobId);
    }
  },

  async removeOfflineBook(bookId) {
    await SaadDB.del("offline_books", bookId);
    await SaadDB.del("download_chunks", `book_${bookId}`).catch(() => {});
    state.offlineBookIds.delete(bookId);
    emitProgress(`book_${bookId}`, "idle", 0);
  },

  async removeOfflineEpisode(epId) {
    await SaadDB.del("offline_episodes", epId);
    await SaadDB.del("download_chunks", `ep_${epId}`).catch(() => {});
    state.offlineEpisodeIds.delete(epId);
    emitProgress(`ep_${epId}`, "idle", 0);
  }
};
