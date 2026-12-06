/* ==========================================================================
   محرك التحميل الذكي القابل للاستئناف (saad-app/js/downloader.js) v3.0
   - يدعم الاستئناف الجزئي عبر HTTP Range ويحفظ النسبة عند انقطاع الشبكة
   - يعمل عبر إضافة أندرويد الأصلية (SaadDownloader) دون استنزاف RAM
   - يكمل التحميل المتوقف تلقائياً عند عودة الاتصال بالإنترنت
   ========================================================================== */

import { Vault, getNativePlugin, isNativeApp } from "./vault.js";

const TASKS_LS_KEY = "saad_resumable_tasks_v3";

function loadTasksMap() {
  try {
    return JSON.parse(localStorage.getItem(TASKS_LS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveTasksMap(map) {
  try { localStorage.setItem(TASKS_LS_KEY, JSON.stringify(map)); } catch { /* ignore */ }
}

const listeners = new Set();
const activeControllers = new Map();
let tasks = loadTasksMap();
let nativeListenerAttached = false;

// تحويل أي مهمة كانت قيد التحميل قبل إغلاق التطبيق إلى متوقفة مؤقتاً للحفاظ على نسبتها
Object.values(tasks).forEach((t) => {
  if (t.status === "downloading") t.status = "paused";
});
saveTasksMap(tasks);

function notify(task) {
  saveTasksMap(tasks);
  listeners.forEach((fn) => {
    try { fn(task, tasks); } catch { /* ignore */ }
  });
}

function attachNativeListener() {
  if (nativeListenerAttached) return;
  const plugin = getNativePlugin("SaadDownloader");
  if (!isNativeApp() || !plugin?.addListener) return;
  nativeListenerAttached = true;

  plugin.addListener("downloadProgress", (ev) => {
    const t = tasks[ev.id];
    if (!t) return;
    t.receivedBytes = Number(ev.receivedBytes) || t.receivedBytes || 0;
    t.totalBytes = Number(ev.totalBytes) || t.totalBytes || 0;
    t.percent = Number.isFinite(Number(ev.percent))
      ? Math.min(100, Math.max(0, Math.round(Number(ev.percent))))
      : (t.totalBytes > 0 ? Math.min(100, Math.round((t.receivedBytes / t.totalBytes) * 100)) : t.percent);
    if (ev.status) t.status = ev.status;
    if (ev.error) t.error = ev.error;
    if (ev.status === "done") {
      t.percent = 100;
      t.completedAt = Date.now();
      finalizeCompletedTask(t).catch(() => {});
    }
    notify(t);
  });
}

async function finalizeCompletedTask(t) {
  if (t.kind === "book") {
    await Vault.putOffline({
      id: t.meta.id,
      format: t.meta.format || "pdf",
      size: t.receivedBytes || t.totalBytes || 0,
      relativePath: t.relativePath,
      cachedAt: Date.now()
    });
  } else if (t.kind === "podcast") {
    await Vault.putPodcast({
      id: t.meta.id,
      title: t.meta.title || "",
      podcastTitle: t.meta.podcastTitle || "",
      image: t.meta.image || "",
      audioUrl: t.meta.audioUrl || t.url,
      duration: t.meta.duration || "",
      description: t.meta.description || "",
      size: t.receivedBytes || t.totalBytes || 0,
      relativePath: t.relativePath,
      downloadedAt: Date.now()
    });
  }
}

async function runWebFallbackDownload(t) {
  const controller = new AbortController();
  activeControllers.set(t.id, controller);

  try {
    const existingChunks = (await Vault.getAllChunks().catch(() => []))
      .filter((c) => c.taskId === t.id)
      .sort((a, b) => a.idx - b.idx);

    let received = existingChunks.reduce((sum, c) => sum + (c.bytes?.byteLength || 0), 0);
    let nextIdx = existingChunks.length;

    const headers = { ...(t.headers || {}) };
    if (received > 0) headers["Range"] = `bytes=${received}-`;

    const res = await fetch(t.url, { headers, signal: controller.signal });
    if (!res.ok && res.status !== 206) {
      throw new Error(`تعذّر التحميل (رمز ${res.status})`);
    }

    // إذا رفض الخادم الاستئناف وأعاد الملف كاملاً (200)، نبدأ من الصفر بأمان
    if (res.status === 200 && received > 0) {
      for (const c of existingChunks) await Vault.deleteChunk(c.key);
      received = 0;
      nextIdx = 0;
    }

    const contentLen = Number(res.headers.get("Content-Length") || 0);
    const total = res.status === 206 ? received + contentLen : contentLen;
    t.totalBytes = total || t.totalBytes || 0;
    t.status = "downloading";
    t.error = "";
    notify(t);

    if (!res.body?.getReader) {
      const buf = await res.arrayBuffer();
      await commitWebCompletedBuffer(t, buf);
      return;
    }

    const reader = res.body.getReader();
    let pending = [];
    let pendingLen = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending.push(value);
      pendingLen += value.byteLength;
      received += value.byteLength;

      // تفريغ كل 256 كيلوبايت إلى IndexedDB لحفظ التقدم وتقليل استهلاك RAM
      if (pendingLen >= 262144) {
        const merged = mergeUint8Arrays(pending, pendingLen);
        await Vault.putChunk({ key: `${t.id}_${nextIdx}`, taskId: t.id, idx: nextIdx++, bytes: merged });
        pending = [];
        pendingLen = 0;
      }

      t.receivedBytes = received;
      if (t.totalBytes > 0) {
        t.percent = Math.min(99, Math.round((received / t.totalBytes) * 100));
      }
      notify(t);
    }

    if (pendingLen > 0) {
      const merged = mergeUint8Arrays(pending, pendingLen);
      await Vault.putChunk({ key: `${t.id}_${nextIdx}`, taskId: t.id, idx: nextIdx++, bytes: merged });
    }

    const allParts = (await Vault.getAllChunks())
      .filter((c) => c.taskId === t.id)
      .sort((a, b) => a.idx - b.idx);
    const fullBytes = mergeUint8Arrays(allParts.map((c) => c.bytes), received);
    for (const c of allParts) await Vault.deleteChunk(c.key);

    await commitWebCompletedBuffer(t, fullBytes.buffer);
  } catch (err) {
    if (err.name === "AbortError") {
      t.status = "paused";
    } else {
      t.status = "paused";
      t.error = navigator.onLine ? err.message : "بانتظار عودة الشبكة";
    }
    notify(t);
  } finally {
    activeControllers.delete(t.id);
  }
}

async function commitWebCompletedBuffer(t, buffer) {
  if (t.kind === "book") {
    await Vault.putOffline({
      id: t.meta.id,
      format: t.meta.format || "pdf",
      size: buffer.byteLength,
      cachedAt: Date.now(),
      buffer
    });
  } else if (t.kind === "podcast") {
    await Vault.putPodcast({
      id: t.meta.id,
      title: t.meta.title || "",
      podcastTitle: t.meta.podcastTitle || "",
      image: t.meta.image || "",
      audioUrl: t.meta.audioUrl || t.url,
      duration: t.meta.duration || "",
      description: t.meta.description || "",
      size: buffer.byteLength,
      downloadedAt: Date.now(),
      blob: new Blob([buffer], { type: "audio/mpeg" })
    });
  }
  t.receivedBytes = buffer.byteLength;
  t.totalBytes = buffer.byteLength;
  t.percent = 100;
  t.status = "done";
  t.completedAt = Date.now();
  notify(t);
}

function mergeUint8Arrays(arrays, totalLen) {
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.byteLength;
  }
  return out;
}

// استئناف المهام المتوقفة بسبب انقطاع الشبكة فور عودة الإنترنت
window.addEventListener("online", () => {
  Object.values(tasks).forEach((t) => {
    if (t.status === "paused" && t.autoResume !== false && t.percent < 100) {
      SaadDownloader.startOrResume(t);
    }
  });
});

export const SaadDownloader = {
  init() {
    attachNativeListener();
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  getTask(id) {
    return tasks[id] || null;
  },

  getAllTasks() {
    return { ...tasks };
  },

  async startOrResume({ id, url, kind, relativePath, headers = {}, meta = {} }) {
    attachNativeListener();
    const existing = tasks[id];
    const t = existing ? { ...existing, url, headers, meta: { ...existing.meta, ...meta } } : {
      id,
      url,
      kind,
      relativePath,
      headers,
      meta,
      receivedBytes: 0,
      totalBytes: 0,
      percent: 0,
      status: "downloading",
      autoResume: true,
      error: ""
    };

    t.status = "downloading";
    t.autoResume = true;
    t.error = "";
    tasks[id] = t;
    notify(t);

    const nativePlugin = getNativePlugin("SaadDownloader");
    if (isNativeApp() && nativePlugin?.start) {
      try {
        await nativePlugin.start({
          id: t.id,
          url: t.url,
          relativePath: t.relativePath,
          headers: t.headers || {}
        });
      } catch (err) {
        t.status = "paused";
        t.error = err.message || "تعذّر بدء التحميل";
        notify(t);
      }
    } else {
      runWebFallbackDownload(t);
    }
    return t;
  },

  async pause(id) {
    const t = tasks[id];
    if (!t) return;
    t.autoResume = false;
    t.status = "paused";
    const nativePlugin = getNativePlugin("SaadDownloader");
    if (isNativeApp() && nativePlugin?.pause) {
      await nativePlugin.pause({ id }).catch(() => {});
    } else {
      activeControllers.get(id)?.abort();
    }
    notify(t);
  },

  async cancel(id) {
    const t = tasks[id];
    if (!t) return;
    const nativePlugin = getNativePlugin("SaadDownloader");
    if (isNativeApp() && nativePlugin?.cancel) {
      await nativePlugin.cancel({ id, relativePath: t.relativePath }).catch(() => {});
    } else {
      activeControllers.get(id)?.abort();
      const chunks = (await Vault.getAllChunks().catch(() => [])).filter((c) => c.taskId === id);
      for (const c of chunks) await Vault.deleteChunk(c.key);
    }
    delete tasks[id];
    saveTasksMap(tasks);
    listeners.forEach((fn) => { try { fn({ id, status: "cancelled" }, tasks); } catch { /* ignore */ } });
  },

  clearDoneTask(id) {
    if (tasks[id]?.status === "done") {
      delete tasks[id];
      saveTasksMap(tasks);
    }
  }
};
