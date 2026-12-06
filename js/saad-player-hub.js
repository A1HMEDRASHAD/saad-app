/**
 * تطبيق «ص» — واجهة Saad Player المعيارية (فيديو + أصوات وقوائم + آخر 5 فيديوهات)
 * تصميم زجاجي متناسق مع style.css وبأيقونات Material Symbols فقط (صفر إيموجي)
 */

const LS_RECENT_VIDEOS = "saad_player_recent_videos_v4";
const LS_AUDIO_PLAYLISTS = "saad_player_audio_playlists_v4";

function loadArr(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveArr(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
}

export function createSaadPlayerHub({ $, escapeHtml, formatClock, showToast, askAction, getNativePlugin, isRunningInNativeApp }) {
  const hubState = {
    subTab: "video", // video | audio
    loaded: false,
    videoFolders: [],
    audioFolders: [],
    openFolder: null,
    openPlaylistId: null,
    activeAudioTrack: null,
    audioPlaying: false
  };

  function getRecentVideos() {
    return loadArr(LS_RECENT_VIDEOS).slice(0, 5);
  }

  function recordWatchedVideo(item) {
    if (!item?.uri) return;
    const list = loadArr(LS_RECENT_VIDEOS).filter((v) => v.uri !== item.uri);
    list.unshift({
      uri: item.uri,
      title: item.title || "فيديو",
      folder: item.folder || "",
      position: Math.max(0, Math.floor(Number(item.position) || 0)),
      duration: Math.max(0, Math.floor(Number(item.duration) || 0)),
      updatedAt: Date.now()
    });
    saveArr(LS_RECENT_VIDEOS, list.slice(0, 5));
  }

  function removeRecentVideo(uri) {
    const next = loadArr(LS_RECENT_VIDEOS).filter((v) => v.uri !== uri);
    saveArr(LS_RECENT_VIDEOS, next);
    render();
  }

  async function scanMedia(force = false) {
    const plugin = getNativePlugin("SaadPlayer");
    if (!isRunningInNativeApp() || !plugin?.listMedia) return;
    if (hubState.loaded && !force) return;
    try {
      const res = await plugin.listMedia();
      hubState.videoFolders = Array.isArray(res?.videoFolders) ? res.videoFolders : [];
      hubState.audioFolders = Array.isArray(res?.audioFolders) ? res.audioFolders : [];
      hubState.loaded = true;
    } catch {
      hubState.loaded = false;
    }
  }

  async function requestMediaPermissions() {
    const plugin = getNativePlugin("SaadPlayer");
    if (!plugin?.requestPermissions) {
      showToast("ميزة حصرية لتطبيق أندرويد", "تعمل بعد تثبيت حزمة APK الرسمية على هاتفك.", "info");
      return;
    }
    try {
      const res = await plugin.requestPermissions();
      if (res?.granted) {
        hubState.loaded = false;
        await scanMedia(true);
        render();
        showToast("تم تفعيل الوصول للوسائط", "", "success", 2000);
      } else {
        showToast("لم تُمنح الصلاحية", "اسمح بالوصول للوسائط من إعدادات التطبيق لعرض مجلداتك.", "warning");
      }
    } catch (err) {
      showToast("تعذّر طلب الصلاحية", err.message || "", "error");
    }
  }

  async function playVideo(item, folderItems = null) {
    const plugin = getNativePlugin("SaadPlayer");
    if (!plugin?.playVideo) {
      return showToast("مشغل الفيديو الأصلي", "يتفعل تلقائياً داخل تطبيق ص على أندرويد.", "info");
    }
    const list = Array.isArray(folderItems) && folderItems.length
      ? folderItems
      : (hubState.videoFolders.find((f) => f.name === item.folder)?.items || [item]);

    try {
      const res = await plugin.playVideo({
        uri: item.uri,
        title: item.title || "فيديو",
        folder: item.folder || "",
        playlist: list
      });
      if (res && typeof res.position === "number") {
        recordWatchedVideo({
          uri: res.uri || item.uri,
          title: res.title || item.title,
          folder: res.folder || item.folder || "",
          position: res.position,
          duration: res.duration || item.duration || 0
        });
        hubState.loaded = false;
        await scanMedia(true);
        render();
      }
    } catch (err) {
      showToast("تعذّر تشغيل الفيديو", err.message || "", "error");
    }
  }

  async function playAudio(item, playlistItems = null) {
    const plugin = getNativePlugin("SaadPlayer");
    if (!plugin?.playAudio) {
      return showToast("مشغل الصوتيات الأصلي", "يتفعل داخل تطبيق ص على أندرويد.", "info");
    }
    try {
      await plugin.playAudio({
        uri: item.uri,
        title: item.title || "ملف صوتي",
        playlist: playlistItems || [item]
      });
      hubState.activeAudioTrack = item;
      hubState.audioPlaying = true;
      render();
    } catch (err) {
      showToast("تعذّر تشغيل الصوت", err.message || "", "error");
    }
  }

  async function toggleBgAudio() {
    const plugin = getNativePlugin("SaadPlayer");
    if (!plugin || !hubState.activeAudioTrack) return;
    if (hubState.audioPlaying) {
      await plugin.pauseAudio?.().catch(() => {});
      hubState.audioPlaying = false;
    } else {
      await playAudio(hubState.activeAudioTrack);
    }
    render();
  }

  async function stopBgAudio() {
    const plugin = getNativePlugin("SaadPlayer");
    await plugin?.stopAudio?.().catch(() => {});
    hubState.activeAudioTrack = null;
    hubState.audioPlaying = false;
    render();
  }

  function addTrackToPlaylist(track) {
    const playlists = loadArr(LS_AUDIO_PLAYLISTS);
    if (!playlists.length) {
      const name = prompt("أنشئ أول قائمة تشغيل (مثال: قرآن كريم):");
      if (!name || !name.trim()) return;
      playlists.push({ id: `pl_${Date.now().toString(36)}`, name: name.trim(), items: [track] });
      saveArr(LS_AUDIO_PLAYLISTS, playlists);
      showToast("أُضيف إلى القائمة الجديدة", name.trim(), "success", 2200);
      return;
    }
    const labels = playlists.map((p, i) => `${i + 1}. ${p.name}`).join("\n");
    const pick = prompt(`أدخل رقم القائمة لإضافة المقطع إليها:\n${labels}`, "1");
    const idx = Number(pick) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= playlists.length) return;
    if (!playlists[idx].items.some((x) => x.uri === track.uri)) {
      playlists[idx].items.push(track);
      saveArr(LS_AUDIO_PLAYLISTS, playlists);
      showToast("أُضيف المقطع إلى القائمة", playlists[idx].name, "success", 2000);
    } else {
      showToast("المقطع موجود بالفعل في هذه القائمة", "", "info", 1800);
    }
  }

  function renderActiveAudioMiniBar() {
    if (!hubState.activeAudioTrack) return "";
    return `
      <div class="sp-media-row glass-panel" style="border-right:3px solid var(--brand);margin-bottom:14px;">
        <div class="sp-icon-box"><span class="ms-icon">graphic_eq</span></div>
        <div style="flex:1;min-width:0;">
          <strong class="safe-text" style="display:block;font-size:0.84rem;">${escapeHtml(hubState.activeAudioTrack.title)}</strong>
          <span class="field-hint">${hubState.audioPlaying ? "يعمل في الخلفية" : "متوقف مؤقتاً"}</span>
        </div>
        <div class="inline-actions">
          <button type="button" class="icon-btn icon-btn-sm" id="sp-bg-toggle" aria-label="تشغيل أو إيقاف">
            <span class="ms-icon">${hubState.audioPlaying ? "pause" : "play_arrow"}</span>
          </button>
          <button type="button" class="icon-btn icon-btn-sm" id="sp-bg-stop" aria-label="إيقاف">
            <span class="ms-icon">close</span>
          </button>
        </div>
      </div>`;
  }

  function renderFolderItemsView(root, folder, kind) {
    const items = folder?.items || [];
    root.innerHTML = `
      <div class="subview-top-bar">
        <button type="button" class="icon-btn icon-btn-sm" id="sp-back-root" aria-label="رجوع"><span class="ms-icon">arrow_forward</span></button>
        <span class="subview-crumb">${escapeHtml(folder.name)} (${items.length})</span>
      </div>
      ${renderActiveAudioMiniBar()}
      ${items.length ? items.map((it, idx) => {
        const pct = it.duration ? Math.min(100, Math.round(((it.position || 0) / it.duration) * 100)) : 0;
        return `
          <div class="sp-media-row glass-panel" data-sp-item="${idx}">
            <div class="sp-icon-box"><span class="ms-icon">${kind === "video" ? "smart_display" : "music_note"}</span></div>
            <div style="flex:1;min-width:0;">
              <strong class="safe-text" style="display:block;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(it.title)}</strong>
              <span class="field-hint">${it.position > 2 ? `${formatClock(it.position)} / ` : ""}${formatClock(it.duration)}</span>
              ${pct > 0 ? `<div class="progress-track" style="margin-top:5px;"><span class="progress-fill" style="width:${pct}%"></span></div>` : ""}
            </div>
            ${kind === "audio" ? `<button type="button" class="icon-btn icon-btn-sm" data-sp-addpl="${idx}" aria-label="إضافة لقائمة"><span class="ms-icon">playlist_add</span></button>` : ""}
          </div>`;
      }).join("") : `<div class="empty-state"><p class="empty-state-title">المجلد فارغ</p></div>`}
    `;

    root.querySelector("#sp-back-root")?.addEventListener("click", () => {
      hubState.openFolder = null;
      hubState.openPlaylistId = null;
      render();
    });
    root.querySelector("#sp-bg-toggle")?.addEventListener("click", toggleBgAudio);
    root.querySelector("#sp-bg-stop")?.addEventListener("click", stopBgAudio);

    root.querySelectorAll("[data-sp-addpl]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        addTrackToPlaylist(items[Number(btn.dataset.spAddpl)]);
      });
    });

    root.querySelectorAll("[data-sp-item]").forEach((row) => {
      row.addEventListener("click", () => {
        const item = items[Number(row.dataset.spItem)];
        if (kind === "video") playVideo(item, items);
        else playAudio(item, items);
      });
    });
  }

  async function render() {
    const root = $("saad-player-root");
    if (!root) return;

    await scanMedia(false);

    if (hubState.openFolder) {
      return renderFolderItemsView(root, hubState.openFolder, hubState.subTab);
    }

    if (hubState.openPlaylistId) {
      const playlists = loadArr(LS_AUDIO_PLAYLISTS);
      const pl = playlists.find((p) => p.id === hubState.openPlaylistId);
      if (pl) return renderFolderItemsView(root, pl, "audio");
      hubState.openPlaylistId = null;
    }

    const recents = getRecentVideos();
    const playlists = loadArr(LS_AUDIO_PLAYLISTS);

    let html = `
      <div class="rail-head">
        <h2 class="rail-title">Saad Player</h2>
        <button type="button" class="icon-btn icon-btn-sm" id="sp-rescan-btn" aria-label="تحديث المجلدات">
          <span class="ms-icon">refresh</span>
        </button>
      </div>

      <div class="segmented-bar glass-panel">
        <button type="button" class="seg-btn ${hubState.subTab === "video" ? "active" : ""}" data-sp-tab="video">
          <span class="ms-icon">movie</span><span>فيديو</span>
        </button>
        <button type="button" class="seg-btn ${hubState.subTab === "audio" ? "active" : ""}" data-sp-tab="audio">
          <span class="ms-icon">library_music</span><span>أصوات وقوائم</span>
        </button>
      </div>
      ${renderActiveAudioMiniBar()}
    `;

    if (hubState.subTab === "video") {
      if (recents.length > 0) {
        const hero = recents[0];
        const heroPct = hero.duration ? Math.min(100, Math.round((hero.position / hero.duration) * 100)) : 0;
        html += `
          <div class="rail-head" style="margin-bottom:8px;">
            <h3 class="rail-title" style="font-size:0.96rem;">متابعة المشاهدة</h3>
            <span class="field-hint">آخر ${recents.length} فيديوهات</span>
          </div>
          <div class="sp-hero-resume" data-sp-recent="0">
            <div class="sp-hero-thumb"><span class="ms-icon">play_circle</span></div>
            <div style="flex:1;min-width:0;">
              <strong class="safe-text" style="display:block;font-size:0.90rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(hero.title)}</strong>
              <span style="display:block;font-size:0.74rem;opacity:0.86;margin:3px 0 7px;">${formatClock(hero.position)}${hero.duration ? ` / ${formatClock(hero.duration)}` : ""}</span>
              <div class="progress-track" style="background:rgba(255,255,255,0.22);"><span class="progress-fill" style="width:${heroPct}%;background:#f3c46b;"></span></div>
            </div>
            <button type="button" class="minimal-icon-btn icon-xs" style="color:#fff;" data-sp-delrec="${escapeHtml(hero.uri)}" aria-label="إزالة من السجل">
              <span class="ms-icon">close</span>
            </button>
          </div>
        `;

        if (recents.length > 1) {
          html += `<div class="sp-recent-strip">` + recents.slice(1).map((v, i) => {
            const pct = v.duration ? Math.min(100, Math.round((v.position / v.duration) * 100)) : 0;
            return `
              <div class="sp-recent-card glass-panel" data-sp-recent="${i + 1}">
                <div class="sp-recent-thumb" style="position:relative;">
                  <span class="ms-icon" style="font-size:28px;">smart_display</span>
                  <button type="button" class="minimal-icon-btn icon-xs" style="position:absolute;top:4px;left:4px;color:#fff;background:rgba(0,0,0,0.35);" data-sp-delrec="${escapeHtml(v.uri)}" aria-label="إزالة">
                    <span class="ms-icon">close</span>
                  </button>
                </div>
                <div class="progress-track" style="border-radius:0;"><span class="progress-fill" style="width:${pct}%"></span></div>
                <div class="sp-recent-meta">
                  <div class="sp-recent-title">${escapeHtml(v.title)}</div>
                  <div class="sp-recent-time">${formatClock(v.position)}</div>
                </div>
              </div>`;
          }).join("") + `</div>`;
        }
      }

      html += `<div class="rail-head" style="margin-top:6px;"><h3 class="rail-title" style="font-size:0.96rem;">مجلدات الفيديو على جهازك</h3></div>`;
      if (!hubState.videoFolders.length) {
        html += `
          <div class="empty-state">
            <span class="ms-icon" style="font-size:42px;color:var(--brand);opacity:0.6;">video_library</span>
            <p class="empty-state-title">عرض مجلدات الفيديو</p>
            <p class="empty-state-desc">امنح تطبيق «ص» إذن الوصول للوسائط ليعرض مجلدات جهازك مع حفظ موضع المشاهدة بدقة الثانية.</p>
            <button type="button" id="sp-grant-btn" class="btn btn-primary btn-sm" style="margin-top:12px;">
              <span class="ms-icon">folder_open</span><span>منح صلاحية الوصول للوسائط</span>
            </button>
          </div>`;
      } else {
        html += hubState.videoFolders.map((f, idx) => `
          <div class="sp-media-row glass-panel" data-sp-vfolder="${idx}">
            <div class="sp-icon-box"><span class="ms-icon">folder</span></div>
            <div style="flex:1;min-width:0;">
              <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(f.name)}</strong>
              <span class="field-hint">${(f.items || []).length} فيديو</span>
            </div>
            <span class="ms-icon" style="color:var(--ink-muted);">chevron_left</span>
          </div>`).join("");
      }
    } else {
      html += `
        <div class="rail-head">
          <h3 class="rail-title" style="font-size:0.96rem;">قوائم التشغيل المخصصة</h3>
          <button type="button" id="sp-new-pl" class="btn btn-primary btn-xs">
            <span class="ms-icon">playlist_add</span><span>قائمة جديدة</span>
          </button>
        </div>`;

      if (playlists.length) {
        html += playlists.map((pl) => `
          <div class="sp-media-row glass-panel" data-sp-openpl="${escapeHtml(pl.id)}">
            <div class="sp-icon-box"><span class="ms-icon">queue_music</span></div>
            <div style="flex:1;min-width:0;">
              <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(pl.name)}</strong>
              <span class="field-hint">${(pl.items || []).length} مقطع صوتي</span>
            </div>
            <button type="button" class="icon-btn icon-btn-sm" data-sp-delpl="${escapeHtml(pl.id)}" aria-label="حذف القائمة">
              <span class="ms-icon">delete</span>
            </button>
          </div>`).join("");
      } else {
        html += `<div class="empty-state" style="padding:18px;margin-bottom:14px;"><p class="empty-state-desc">أنشئ قوائمك الخاصة (قرآن كريم، محاضرات، صوتيات) وأضف إليها من مجلداتك.</p></div>`;
      }

      html += `<div class="rail-head" style="margin-top:10px;"><h3 class="rail-title" style="font-size:0.96rem;">مجلدات الصوتيات</h3></div>`;
      if (!hubState.audioFolders.length) {
        html += `
          <div class="empty-state" style="padding:20px;">
            <p class="empty-state-desc">اضغط تحديث بعد منح صلاحية الوسائط لعرض مجلدات الصوتيات.</p>
            <button type="button" id="sp-grant-btn" class="btn btn-soft btn-xs" style="margin-top:10px;">منح الصلاحية</button>
          </div>`;
      } else {
        html += hubState.audioFolders.map((f, idx) => `
          <div class="sp-media-row glass-panel" data-sp-afolder="${idx}">
            <div class="sp-icon-box"><span class="ms-icon">audio_file</span></div>
            <div style="flex:1;min-width:0;">
              <strong class="safe-text" style="display:block;font-size:0.88rem;">${escapeHtml(f.name)}</strong>
              <span class="field-hint">${(f.items || []).length} ملف صوتي</span>
            </div>
            <span class="ms-icon" style="color:var(--ink-muted);">chevron_left</span>
          </div>`).join("");
      }
    }

    root.innerHTML = html;

    root.querySelector("#sp-rescan-btn")?.addEventListener("click", async () => {
      hubState.loaded = false;
      await scanMedia(true);
      render();
    });
    root.querySelector("#sp-bg-toggle")?.addEventListener("click", toggleBgAudio);
    root.querySelector("#sp-bg-stop")?.addEventListener("click", stopBgAudio);
    root.querySelector("#sp-grant-btn")?.addEventListener("click", requestMediaPermissions);

    root.querySelectorAll("[data-sp-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        hubState.subTab = btn.dataset.spTab;
        render();
      });
    });

    root.querySelectorAll("[data-sp-delrec]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeRecentVideo(btn.dataset.spDelrec);
      });
    });

    root.querySelectorAll("[data-sp-recent]").forEach((el) => {
      el.addEventListener("click", () => {
        const item = recents[Number(el.dataset.spRecent)];
        if (item) playVideo(item);
      });
    });

    root.querySelectorAll("[data-sp-vfolder]").forEach((el) => {
      el.addEventListener("click", () => {
        hubState.openFolder = hubState.videoFolders[Number(el.dataset.spVfolder)];
        render();
      });
    });

    root.querySelectorAll("[data-sp-afolder]").forEach((el) => {
      el.addEventListener("click", () => {
        hubState.openFolder = hubState.audioFolders[Number(el.dataset.spAfFolder || el.dataset.spAfolder)];
        render();
      });
    });

    root.querySelector("#sp-new-pl")?.addEventListener("click", () => {
      const name = prompt("اسم قائمة التشغيل الجديدة (مثال: قرآن كريم):");
      if (!name || !name.trim()) return;
      const list = loadArr(LS_AUDIO_PLAYLISTS);
      list.push({ id: `pl_${Date.now().toString(36)}`, name: name.trim(), items: [] });
      saveArr(LS_AUDIO_PLAYLISTS, list);
      render();
    });

    root.querySelectorAll("[data-sp-openpl]").forEach((el) => {
      el.addEventListener("click", () => {
        hubState.openPlaylistId = el.dataset.spOpenpl;
        render();
      });
    });

    root.querySelectorAll("[data-sp-delpl]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const plId = btn.dataset.spDelpl;
        askAction("حذف قائمة التشغيل", "هل تريد حذف هذه القائمة؟ لن تُحذف الملفات الصوتية من جهازك.", "حذف", () => {
          saveArr(LS_AUDIO_PLAYLISTS, loadArr(LS_AUDIO_PLAYLISTS).filter((p) => p.id !== plId));
          render();
        }, "delete");
      });
    });
  }

  return { render, requestMediaPermissions, recordWatchedVideo };
}
