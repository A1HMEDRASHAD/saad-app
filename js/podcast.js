/**
 * منصة «ص» الجامعة — محرك عالم البودكاست الذكي (js/podcast.js) v5.0
 * - استكشاف وبحث عالمي وعربي + إضافة روابط RSS المباشرة
 * - صفحة البودكاست الكاملة (بحث داخل الحلقات، فرز الأحدث/الأقدم، تمييز الحلقات المكتملة)
 * - صفحة الحلقة المستقلة (تشغيل/استئناف، تحميل أوفلاين بنسبة مئوية، سرعة 0.5x–2.5x، مؤقت نوم، مشاركة)
 * - مزامنة سحابية فورية لمتابعات البودكاست وموضع الاستماع بالثانية عبر الأجهزة
 * - فقاعة مشغل مصغر قابلة للسحب في أي مكان وتستعيد الجلسة تلقائياً عند العودة للتطبيق
 * - استيراد وتصدير اشتراكات البودكاست بملفات OPML بضغطة زر + تنبيهات الحلقات الجديدة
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
  toMs,
  formatDuration,
  formatBytes,
  getBridgeUrl,
  getPublicDomain,
  showToast,
  requireAuth,
  withLock,
  SaadDB
} from "./core.js";
import { SaadDownloader } from "./downloader.js";

const LAST_SESSION_KEY = "saad_pod_last_session_v5";
const BUBBLE_POS_KEY = "saad_pod_bubble_pos_v5";

export function createPodcastModule({ openDetailView, onProgressChanged }) {
  const audio = $("saad-global-audio");
  let discoverShows = [];
  let currentShow = null;
  let currentShowEpisodes = [];
  let currentEpisode = null;
  let activeBlobUrl = null;
  let playbackSpeed = 1.0;
  let sleepTimerId = null;
  let sleepEndsAt = 0;
  let cloudSyncTimer = null;
  let showSortOrder = "newest";
  let showEpisodeQuery = "";

  /* ==========================================================================
     1. جلب البودكاست (iTunes Search API + محلل RSS عبر وكيل الجسر /proxy)
     ========================================================================== */

  async function searchPodcasts(term = "ثقافة بودكاست عربي") {
    const grid = $("podcast-discover-grid");
    if (grid) grid.innerHTML = Array(4).fill(`<div class="skeleton-card"></div>`).join("");

    // إذا أدخل المستخدم رابط RSS مباشر
    if (/^https?:\/\//i.test(term.trim())) {
      try {
        const show = await fetchRssFeedInfo(term.trim());
        openShowDetail(show);
        return;
      } catch (err) {
        showToast("تعذّر قراءة رابط RSS", err.message, "error");
      }
    }

    try {
      const apiUrl = `https://itunes.apple.com/search?media=podcast&entity=podcast&limit=18&term=${encodeURIComponent(term)}`;
      const res = await fetch(apiUrl);
      const data = await res.json();
      discoverShows = (data.results || []).filter((r) => r.feedUrl).map((r) => ({
        id: String(r.collectionId || r.trackId),
        title: r.collectionName || r.trackName || "بودكاست",
        author: r.artistName || "",
        artwork: r.artworkUrl600 || r.artworkUrl100 || "",
        feedUrl: r.feedUrl,
        genre: r.primaryGenreName || ""
      }));
      renderDiscoverGrid();
    } catch {
      if (grid) grid.innerHTML = `<div class="empty-state">تعذّر الاتصال بدليل البودكاست الآن. تحقق من الشبكة أو ابحث مجدداً.</div>`;
    }
  }

  async function fetchRssFeedInfo(feedUrl, fallbackMeta = {}) {
    const proxied = `${getBridgeUrl()}/proxy?url=${encodeURIComponent(feedUrl)}`;
    const res = await fetch(proxied);
    if (!res.ok) throw new Error(`تعذّر جلب التغذية (${res.status})`);
    const xmlText = await res.text();
    const xml = new DOMParser().parseFromString(xmlText, "text/xml");

    const channel = xml.querySelector("channel");
    if (!channel) throw new Error("ملف التغذية غير صالح.");

    const title = channel.querySelector("title")?.textContent?.trim() || fallbackMeta.title || "بودكاست";
    const desc = (channel.querySelector("description")?.textContent || "").replace(/<[^>]+>/g, "").trim();
    const itunesImg = channel.getElementsByTagName("itunes:image")?.[0]?.getAttribute("href");
    const imgUrl = itunesImg || channel.querySelector("image > url")?.textContent?.trim() || fallbackMeta.artwork || "";
    const author = channel.getElementsByTagName("itunes:author")?.[0]?.textContent?.trim() || fallbackMeta.author || "";

    const items = Array.from(channel.querySelectorAll("item")).slice(0, 60);
    const episodes = items.map((item, idx) => {
      const enc = item.querySelector("enclosure");
      const audioUrl = enc?.getAttribute("url") || "";
      if (!audioUrl) return null;
      const epTitle = item.querySelector("title")?.textContent?.trim() || `الحلقة ${idx + 1}`;
      const epDesc = (item.querySelector("description")?.textContent || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const pubDate = item.querySelector("pubDate")?.textContent?.trim() || "";
      const rawDur = item.getElementsByTagName("itunes:duration")?.[0]?.textContent?.trim() || "";
      const epArt = item.getElementsByTagName("itunes:image")?.[0]?.getAttribute("href") || imgUrl;
      const guid = item.querySelector("guid")?.textContent?.trim() || audioUrl;
      return {
        id: hashEpisodeId(guid),
        title: epTitle,
        description: epDesc,
        pubDateMs: Date.parse(pubDate) || 0,
        duration: parseDurationSeconds(rawDur),
        audioUrl,
        artwork: epArt,
        showId: fallbackMeta.id || hashEpisodeId(feedUrl),
        showTitle: title,
        feedUrl
      };
    }).filter(Boolean);

    return {
      id: fallbackMeta.id || hashEpisodeId(feedUrl),
      title,
      author,
      description: desc,
      artwork: imgUrl,
      feedUrl,
      episodes
    };
  }

  function hashEpisodeId(raw) {
    let h = 2166136261;
    const s = String(raw || "");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `ep_${(h >>> 0).toString(36)}`;
  }

  function parseDurationSeconds(raw) {
    if (!raw) return 0;
    if (/^\d+$/.test(raw)) return Number(raw);
    const parts = raw.split(":").map(Number);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return 0;
  }

  /* ==========================================================================
     2. عرض شاشات البودكاست الرئيسية (استكشاف / متابعاتي / التنزيلات)
     ========================================================================== */

  function renderPodcastsTab() {
    $$("#podcast-subtabs [data-podsub]").forEach((b) => b.classList.toggle("active", b.dataset.podsub === state.podcastSub));
    ["discover", "following", "downloads"].forEach((k) => {
      $(`podcast-pane-${k}`)?.classList.toggle("active", state.podcastSub === k);
    });

    if (state.podcastSub === "discover") {
      if (!discoverShows.length) searchPodcasts("بودكاست عربي");
      else renderDiscoverGrid();
    } else if (state.podcastSub === "following") {
      renderFollowingGrid();
      checkNewEpisodesInFollowedShows();
    } else if (state.podcastSub === "downloads") {
      renderDownloadsList();
    }
  }

  function renderDiscoverGrid() {
    const grid = $("podcast-discover-grid");
    if (!grid) return;
    grid.innerHTML = discoverShows.length
      ? discoverShows.map((s) => `
          <article class="pod-card glass-panel" data-open-pod-feed="${escapeHtml(s.feedUrl)}" data-pod-id="${escapeHtml(s.id)}" data-pod-title="${escapeHtml(s.title)}" data-pod-art="${escapeHtml(s.artwork)}" data-pod-author="${escapeHtml(s.author)}">
            <div class="pod-cover">${s.artwork ? `<img src="${escapeHtml(s.artwork)}" alt="${escapeHtml(s.title)}" loading="lazy">` : ""}</div>
            <strong class="safe-text">${escapeHtml(s.title)}</strong>
            <span class="safe-text">${escapeHtml(s.author || s.genre || "بودكاست")}</span>
          </article>`).join("")
      : `<div class="empty-state">ابحث عن أي بودكاست عربي أو عالمي بالاسم أو الصق رابط RSS.</div>`;
  }

  function renderFollowingGrid() {
    const grid = $("podcast-following-grid");
    if (!grid) return;
    const list = state.followingPodcasts || [];
    if (!list.length) {
      grid.innerHTML = `<div class="empty-state">لم تتابع أي بودكاست بعد. يمكنك المتابعة من الاستكشاف أو استيراد اشتراكاتك بملف OPML بضغطة زر.</div>`;
      return;
    }
    grid.innerHTML = list.map((s) => `
      <article class="pod-card glass-panel" data-open-pod-feed="${escapeHtml(s.feedUrl)}" data-pod-id="${escapeHtml(s.id)}" data-pod-title="${escapeHtml(s.title)}" data-pod-art="${escapeHtml(s.artwork || "")}" data-pod-author="${escapeHtml(s.author || "")}">
        <div class="pod-cover">${s.artwork ? `<img src="${escapeHtml(s.artwork)}" alt="${escapeHtml(s.title)}" loading="lazy">` : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;"><span class="ms-icon" style="font-size:36px;color:var(--brand);">podcasts</span></div>`}</div>
        <strong class="safe-text">${escapeHtml(s.title)}</strong>
        <span class="safe-text">${escapeHtml(s.author || "متابَع")}</span>
      </article>`).join("");
  }

  async function renderDownloadsList() {
    const listEl = $("podcast-downloads-list");
    if (!listEl) return;
    const eps = await SaadDB.getAll("offline_episodes");
    if (!eps.length) {
      listEl.innerHTML = `<div class="empty-state">لا توجد حلقات محمّلة أوفلاين حالياً.</div>`;
      return;
    }
    listEl.innerHTML = eps.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).map((ep) => `
      <article class="episode-row glass-panel">
        <img src="${escapeHtml(ep.artwork || "")}" class="episode-art" alt="" onerror="this.style.visibility='hidden'">
        <div class="episode-meta" data-open-offline-ep="${escapeHtml(ep.id)}">
          <strong class="safe-text">${escapeHtml(ep.title)}</strong>
          <span>${escapeHtml(ep.showTitle || "")} · ${formatBytes(ep.size || 0)}</span>
        </div>
        <button type="button" class="icon-btn icon-btn-sm" data-play-offline-ep="${escapeHtml(ep.id)}" title="تشغيل"><span class="ms-icon">play_arrow</span></button>
        <button type="button" class="icon-btn icon-btn-sm" data-del-offline-ep="${escapeHtml(ep.id)}" title="حذف"><span class="ms-icon">delete</span></button>
      </article>`).join("");
  }

  /* ==========================================================================
     3. صفحة البودكاست (البرنامج) وصفحة الحلقة المستقلة
     ========================================================================== */

  async function openShowDetail(showMeta) {
    openDetailView({
      title: showMeta.title || "بودكاست",
      bodyHtml: `<div class="empty-state">جاري تحميل حلقات «${escapeHtml(showMeta.title || "")}»...</div>`,
      meta: { type: "podcast_show", feedUrl: showMeta.feedUrl }
    });

    try {
      const full = await fetchRssFeedInfo(showMeta.feedUrl, showMeta);
      currentShow = full;
      currentShowEpisodes = full.episodes || [];
      showSortOrder = "newest";
      showEpisodeQuery = "";
      renderShowDetailPage();
    } catch (err) {
      $("detail-content-root").innerHTML = `<div class="empty-state">تعذّر تحميل حلقات البودكاست: ${escapeHtml(err.message)}</div>`;
    }
  }

  function isFollowingShow(feedUrl) {
    return (state.followingPodcasts || []).some((s) => s.feedUrl === feedUrl);
  }

  function renderShowDetailPage() {
    if (!currentShow) return;
    const followed = isFollowingShow(currentShow.feedUrl);
    const q = showEpisodeQuery.trim().toLowerCase();

    let eps = currentShowEpisodes.filter((e) => !q || `${e.title} ${e.description}`.toLowerCase().includes(q));
    if (showSortOrder === "oldest") eps = [...eps].reverse();

    const html = `
      <div class="detail-card glass-panel" style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;">
        <img src="${escapeHtml(currentShow.artwork || "")}" style="width:104px;height:104px;border-radius:18px;object-fit:cover;flex-shrink:0;" alt="">
        <div style="flex:1 1 220px;min-width:0;">
          <h2 style="margin:0 0 4px;font-size:1.2rem;">${escapeHtml(currentShow.title)}</h2>
          <span class="field-hint" style="display:block;margin-bottom:8px;">${escapeHtml(currentShow.author || "")} · ${currentShowEpisodes.length} حلقة</span>
          <div class="inline-actions">
            <button type="button" class="btn ${followed ? "btn-ghost" : "btn-primary"} btn-sm" id="btn-toggle-follow-show">
              <span class="ms-icon">${followed ? "notifications_active" : "add"}</span>
              <span>${followed ? "متابَع (تصلك الحلقات الجديدة)" : "متابعة البودكاست"}</span>
            </button>
          </div>
        </div>
        ${currentShow.description ? `<p class="field-hint" style="width:100%;line-height:1.7;">${escapeHtml(currentShow.description.slice(0, 380))}</p>` : ""}
      </div>

      <div class="toolbar-row" style="margin-bottom:12px;">
        <input type="search" id="input-show-ep-search" class="input" style="max-width:280px;" value="${escapeHtml(showEpisodeQuery)}" placeholder="ابحث داخل حلقات البرنامج...">
        <button type="button" id="btn-show-sort" class="btn btn-soft btn-xs">
          <span class="ms-icon">sort</span>
          <span>${showSortOrder === "newest" ? "الأحدث أولاً" : "الأقدم أولاً"}</span>
        </button>
      </div>

      <div id="show-episodes-list" class="episodes-stack">
        ${eps.length ? eps.map((ep) => {
          const prog = state.podcastProgress?.[ep.id];
          const done = Boolean(prog?.completed);
          const isOff = state.offlineEpisodeIds.has(ep.id);
          return `
            <article class="episode-row glass-panel ${done ? "completed" : ""}">
              <img src="${escapeHtml(ep.artwork || currentShow.artwork || "")}" class="episode-art" alt="">
              <div class="episode-meta" data-open-episode-id="${escapeHtml(ep.id)}">
                <strong class="safe-text">${escapeHtml(ep.title)}</strong>
                <span>
                  ${ep.duration ? formatDuration(ep.duration) : ""}
                  ${prog?.position > 5 && !done ? ` · متوقف عند ${formatDuration(prog.position)}` : ""}
                  ${done ? " · مكتملة الاستماع" : ""}
                  ${isOff ? " · أوفلاين" : ""}
                </span>
              </div>
              <button type="button" class="icon-btn icon-btn-sm" data-play-episode-id="${escapeHtml(ep.id)}" title="تشغيل">
                <span class="ms-icon">${currentEpisode?.id === ep.id && !audio.paused ? "pause" : "play_arrow"}</span>
              </button>
            </article>`;
        }).join("") : `<div class="empty-state">لا توجد حلقات مطابقة للبحث.</div>`}
      </div>`;

    $("detail-content-root").innerHTML = html;

    $("btn-toggle-follow-show")?.addEventListener("click", (e) => toggleFollowShow(currentShow, e.currentTarget));
    $("input-show-ep-search")?.addEventListener("input", (e) => {
      showEpisodeQuery = e.target.value;
      renderShowDetailPage();
    });
    $("btn-show-sort")?.addEventListener("click", () => {
      showSortOrder = showSortOrder === "newest" ? "oldest" : "newest";
      renderShowDetailPage();
    });
  }

  function openEpisodeDetail(ep) {
    if (!ep) return;
    const isPlayingThis = currentEpisode?.id === ep.id && !audio.paused;
    const prog = state.podcastProgress?.[ep.id];
    const pos = currentEpisode?.id === ep.id ? Math.floor(audio.currentTime || 0) : Math.floor(prog?.position || 0);
    const dur = (currentEpisode?.id === ep.id ? Math.floor(audio.duration || 0) : 0) || ep.duration || 0;
    const isOff = state.offlineEpisodeIds.has(ep.id);
    const dl = SaadDownloader.getStatus(`ep_${ep.id}`);
    const dlLabel = isOff
      ? "محمّلة أوفلاين (حذف)"
      : (dl?.status === "downloading" ? `جاري التنزيل ${dl.percent}%` : (dl?.status === "paused" ? `استئناف ${dl.percent}%` : "تحميل أوفلاين"));

    const html = `
      <div class="detail-card glass-panel" style="text-align:center;">
        <img src="${escapeHtml(ep.artwork || "")}" style="width:154px;height:154px;border-radius:22px;object-fit:cover;margin:0 auto 14px;box-shadow:var(--shadow-hover);" alt="">
        <h2 class="safe-text" style="margin:0 0 6px;font-size:1.2rem;">${escapeHtml(ep.title)}</h2>
        ${ep.feedUrl ? `
          <button type="button" class="text-link" style="margin-bottom:14px;" data-open-pod-feed="${escapeHtml(ep.feedUrl)}" data-pod-id="${escapeHtml(ep.showId || "")}" data-pod-title="${escapeHtml(ep.showTitle || "")}" data-pod-art="${escapeHtml(ep.artwork || "")}">
            ${escapeHtml(ep.showTitle || "صفحة البرنامج")}
          </button>` : `<span class="field-hint" style="display:block;margin-bottom:14px;">${escapeHtml(ep.showTitle || "")}</span>`}

        <!-- شريط التقدم الزمني للحلقة -->
        <div style="display:flex;align-items:center;gap:10px;direction:ltr;margin:8px 0 14px;">
          <span id="ep-page-cur" style="font-size:0.78rem;min-width:44px;">${formatDuration(pos)}</span>
          <input type="range" id="ep-page-seek" class="range-input" min="0" max="${Math.max(1, dur)}" value="${Math.min(pos, Math.max(1, dur))}">
          <span id="ep-page-dur" style="font-size:0.78rem;min-width:44px;">${formatDuration(dur)}</span>
        </div>

        <!-- أدوات التحكم الكاملة -->
        <div class="inline-actions" style="justify-content:center;gap:12px;margin-bottom:16px;">
          <button type="button" id="btn-ep-back15" class="icon-btn" title="ترجيع 15 ثانية"><span class="ms-icon">replay_10</span></button>
          <button type="button" id="btn-ep-play-main" class="btn btn-primary" style="min-width:130px;border-radius:999px;">
            <span class="ms-icon">${isPlayingThis ? "pause" : "play_arrow"}</span>
            <span>${isPlayingThis ? "إيقاف مؤقت" : (pos > 5 ? "استئناف" : "تشغيل")}</span>
          </button>
          <button type="button" id="btn-ep-fwd30" class="icon-btn" title="تقديم 30 ثانية"><span class="ms-icon">forward_30</span></button>
        </div>

        <!-- السرعة، مؤقت النوم، التحميل أوفلاين، والمشاركة -->
        <div class="inline-actions" style="justify-content:center;gap:8px;">
          <button type="button" id="btn-ep-speed" class="btn btn-soft btn-xs">السرعة ${playbackSpeed}x</button>
          <button type="button" id="btn-ep-sleep" class="btn btn-ghost btn-xs">
            <span class="ms-icon">bedtime</span>
            <span>${sleepEndsAt > Date.now() ? `النوم بعد ${Math.ceil((sleepEndsAt - Date.now()) / 60000)} د` : "مؤقت النوم"}</span>
          </button>
          <button type="button" id="btn-ep-download" class="btn ${isOff ? "btn-ghost" : "btn-soft"} btn-xs">
            <span class="ms-icon">${isOff ? "offline_pin" : "download"}</span>
            <span>${dlLabel}</span>
          </button>
        </div>
      </div>

      ${ep.description ? `
        <div class="detail-card glass-panel">
          <h3 style="margin:0 0 8px;font-size:0.95rem;">عن هذه الحلقة</h3>
          <p class="field-hint safe-text" style="line-height:1.8;">${escapeHtml(ep.description)}</p>
        </div>` : ""}
    `;

    const shareUrl = `${getPublicDomain()}/?openType=podcast&openId=${encodeURIComponent(ep.feedUrl || ep.audioUrl)}`;
    openDetailView({
      title: ep.showTitle || "حلقة بودكاست",
      actionsHtml: `<button type="button" class="icon-btn icon-btn-sm" data-share-link="${escapeHtml(shareUrl)}"><span class="ms-icon">share</span></button>`,
      bodyHtml: html,
      meta: { type: "podcast_episode", id: ep.id, ep }
    });

    $("btn-ep-play-main")?.addEventListener("click", () => {
      if (currentEpisode?.id === ep.id) togglePlayPause();
      else playEpisode(ep);
    });
    $("btn-ep-back15")?.addEventListener("click", () => seekRelative(-15));
    $("btn-ep-fwd30")?.addEventListener("click", () => seekRelative(30));
    $("ep-page-seek")?.addEventListener("change", (e) => {
      if (currentEpisode?.id !== ep.id) playEpisode(ep, Number(e.target.value));
      else audio.currentTime = Number(e.target.value);
    });
    $("btn-ep-speed")?.addEventListener("click", () => {
      const speeds = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5];
      playbackSpeed = speeds[(speeds.indexOf(playbackSpeed) + 1) % speeds.length] || 1.0;
      audio.playbackRate = playbackSpeed;
      $("btn-ep-speed").textContent = `السرعة ${playbackSpeed}x`;
    });
    $("btn-ep-sleep")?.addEventListener("click", () => cycleSleepTimer());
    $("btn-ep-download")?.addEventListener("click", async () => {
      if (state.offlineEpisodeIds.has(ep.id)) {
        await SaadDownloader.removeOfflineEpisode(ep.id);
        showToast("أُزيلت الحلقة من التنزيلات", "", "info");
        openEpisodeDetail(ep);
        return;
      }
      const cur = SaadDownloader.getStatus(`ep_${ep.id}`);
      if (cur?.status === "downloading") SaadDownloader.pause(`ep_${ep.id}`);
      else SaadDownloader.downloadEpisode(ep);
    });
  }

  /* ==========================================================================
     4. محرك التشغيل الصوتي، المزامنة السحابية عبر الأجهزة، والفقاعة القابلة للسحب
     ========================================================================== */

  async function playEpisode(ep, startAtSec = null) {
    if (!ep?.audioUrl) return;
    currentEpisode = ep;

    if (activeBlobUrl) {
      URL.revokeObjectURL(activeBlobUrl);
      activeBlobUrl = null;
    }

    // أولوية التشغيل من الذاكرة الأوفلاين إن كانت الحلقة محمّلة
    let srcUrl = ep.audioUrl;
    const offline = await SaadDB.get("offline_episodes", ep.id);
    if (offline?.blob) {
      activeBlobUrl = URL.createObjectURL(offline.blob);
      srcUrl = activeBlobUrl;
    }

    const savedPos = startAtSec !== null
      ? startAtSec
      : Number(state.podcastProgress?.[ep.id]?.position || 0);

    audio.src = srcUrl;
    audio.playbackRate = playbackSpeed;

    audio.onloadedmetadata = () => {
      if (savedPos > 3 && savedPos < (audio.duration || Infinity) - 8) {
        audio.currentTime = savedPos;
      }
      updatePlaybackUi();
    };

    try {
      await audio.play();
    } catch {
      // تراجع عبر وكيل الجسر إن منع الخادم التشغيل المباشر
      if (!offline?.blob && !srcUrl.includes("/proxy?url=")) {
        audio.src = `${getBridgeUrl()}/proxy?url=${encodeURIComponent(ep.audioUrl)}`;
        await audio.play().catch(() => {});
      }
    }

    // تكامل MediaSession لإظهار أزرار التحكم في شاشة القفل
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: ep.title,
          artist: ep.showTitle || "بودكاست ص",
          artwork: ep.artwork ? [{ src: ep.artwork, sizes: "512x512", type: "image/jpeg" }] : []
        });
        navigator.mediaSession.setActionHandler("play", () => audio.play());
        navigator.mediaSession.setActionHandler("pause", () => audio.pause());
        navigator.mediaSession.setActionHandler("seekbackward", () => seekRelative(-15));
        navigator.mediaSession.setActionHandler("seekforward", () => seekRelative(30));
      } catch { /* ignore */ }
    }

    showMiniBubble(ep);
    saveLastSession(ep, savedPos);
    updatePlaybackUi();
    prebufferNextEpisodeIfWifi(ep);
  }

  function prebufferNextEpisodeIfWifi(ep) {
    const conn = navigator.connection;
    if (conn && conn.type && conn.type !== "wifi") return;
    const idx = currentShowEpisodes.findIndex((x) => x.id === ep.id);
    const nextEp = idx >= 0 ? currentShowEpisodes[idx + 1] : null;
    if (!nextEp?.audioUrl) return;
    // تجهيز أول 256 كيلوبايت من الحلقة التالية بصمت على Wi-Fi
    fetch(`${getBridgeUrl()}/proxy?url=${encodeURIComponent(nextEp.audioUrl)}`, {
      headers: { Range: "bytes=0-262143" }
    }).catch(() => {});
  }

  function togglePlayPause() {
    if (!currentEpisode) return;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
    updatePlaybackUi();
  }

  function seekRelative(deltaSec) {
    if (!audio.src) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration || 0, (audio.currentTime || 0) + deltaSec));
    updatePlaybackUi();
  }

  function cycleSleepTimer() {
    clearTimeout(sleepTimerId);
    if (sleepEndsAt > Date.now()) {
      sleepEndsAt = 0;
      showToast("أُلغي مؤقت النوم", "", "info", 1800);
    } else {
      sleepEndsAt = Date.now() + 30 * 60000;
      sleepTimerId = setTimeout(() => {
        audio.pause();
        sleepEndsAt = 0;
        updatePlaybackUi();
      }, 30 * 60000);
      showToast("مؤقت النوم: 30 دقيقة", "سيتوقف الصوت تلقائياً بعد نصف ساعة.", "info", 2400);
    }
    if (state.currentDetail?.type === "podcast_episode") openEpisodeDetail(currentEpisode || state.currentDetail.ep);
  }

  function showMiniBubble(ep) {
    const bubble = $("podcast-mini-bubble");
    if (!bubble || !ep) return;
    $("pod-bubble-art").src = ep.artwork || "";
    $("pod-bubble-title").textContent = ep.title || "بودكاست";
    bubble.classList.remove("hidden");
    restoreBubblePosition();
  }

  function updatePlaybackUi() {
    const bubble = $("podcast-mini-bubble");
    const playing = !audio.paused && Boolean(audio.src);
    bubble?.classList.toggle("playing", playing);
    const bIcon = $("pod-bubble-play")?.querySelector(".ms-icon");
    if (bIcon) bIcon.textContent = playing ? "pause" : "play_arrow";
    if ($("pod-bubble-time")) $("pod-bubble-time").textContent = formatDuration(audio.currentTime || 0);

    // تحديث صفحة الحلقة المفتوحة إن طابقت الحلقة الحالية
    if (state.currentDetail?.type === "podcast_episode" && currentEpisode && state.currentDetail.id === currentEpisode.id) {
      const cur = Math.floor(audio.currentTime || 0);
      const dur = Math.floor(audio.duration || currentEpisode.duration || 0);
      if ($("ep-page-cur")) $("ep-page-cur").textContent = formatDuration(cur);
      if ($("ep-page-dur")) $("ep-page-dur").textContent = formatDuration(dur);
      const seek = $("ep-page-seek");
      if (seek) {
        seek.max = String(Math.max(1, dur));
        seek.value = String(Math.min(cur, Math.max(1, dur)));
      }
      const mainBtn = $("btn-ep-play-main");
      if (mainBtn) {
        mainBtn.innerHTML = `<span class="ms-icon">${playing ? "pause" : "play_arrow"}</span><span>${playing ? "إيقاف مؤقت" : "استئناف"}</span>`;
      }
    }
  }

  function saveLastSession(ep, posSec = 0) {
    if (!ep) return;
    localStorage.setItem(LAST_SESSION_KEY, JSON.stringify({
      ...ep,
      position: Math.floor(posSec || 0),
      updatedAt: Date.now()
    }));
  }

  function syncEpisodeProgressToCloud(completed = false) {
    if (!currentEpisode) return;
    const pos = Math.floor(audio.currentTime || 0);
    const dur = Math.floor(audio.duration || currentEpisode.duration || 0);
    const record = {
      id: currentEpisode.id,
      title: currentEpisode.title,
      showTitle: currentEpisode.showTitle || "",
      showId: currentEpisode.showId || "",
      feedUrl: currentEpisode.feedUrl || "",
      artwork: currentEpisode.artwork || "",
      audioUrl: currentEpisode.audioUrl,
      duration: dur,
      position: completed ? 0 : pos,
      completed: Boolean(completed),
      updatedAt: Date.now()
    };
    state.podcastProgress[currentEpisode.id] = record;
    saveLastSession(currentEpisode, record.position);

    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(async () => {
      if (state.user) {
        await setDoc(doc(db, "users", state.user.uid), {
          podcastProgress: { [currentEpisode.id]: record },
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }
      onProgressChanged?.();
    }, completed ? 100 : 3500);
  }

  /** استعادة المشغل المصغر العائم تلقائياً عند العودة للموقع أو التطبيق */
  function restoreActiveBubbleIfAny() {
    let ep = null;
    // نُفضّل أحدث تقدم سحابي من نفس الحساب على الأجهزة الأخرى إن كان أحدث
    const cloudLatest = Object.values(state.podcastProgress || {})
      .filter((v) => v && v.audioUrl && !v.completed)
      .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt))[0];

    let localLast = null;
    try { localLast = JSON.parse(localStorage.getItem(LAST_SESSION_KEY) || "null"); } catch { localLast = null; }

    if (cloudLatest && (!localLast || toMs(cloudLatest.updatedAt) >= toMs(localLast.updatedAt))) {
      ep = cloudLatest;
    } else if (localLast?.audioUrl) {
      ep = localLast;
    }

    if (ep && !currentEpisode) {
      currentEpisode = ep;
      showMiniBubble(ep);
      if ($("pod-bubble-time")) $("pod-bubble-time").textContent = formatDuration(ep.position || 0);
    }
  }

  /* ==========================================================================
     5. سحب وتحريك الفقاعة العائمة وحفظ موقعها
     ========================================================================== */

  function restoreBubblePosition() {
    const bubble = $("podcast-mini-bubble");
    if (!bubble) return;
    try {
      const pos = JSON.parse(localStorage.getItem(BUBBLE_POS_KEY) || "null");
      if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
        bubble.style.left = `${Math.max(8, Math.min(window.innerWidth - 180, pos.x))}px`;
        bubble.style.top = `${Math.max(66, Math.min(window.innerHeight - 130, pos.y))}px`;
        bubble.style.bottom = "auto";
      }
    } catch { /* ignore */ }
  }

  function setupDraggableBubble() {
    const bubble = $("podcast-mini-bubble");
    const handle = $("pod-bubble-drag");
    if (!bubble || !handle) return;

    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    const onStart = (clientX, clientY) => {
      dragging = true;
      const rect = bubble.getBoundingClientRect();
      offsetX = clientX - rect.left;
      offsetY = clientY - rect.top;
      bubble.style.bottom = "auto";
      bubble.style.transition = "none";
    };

    const onMove = (clientX, clientY) => {
      if (!dragging) return;
      const x = Math.max(8, Math.min(window.innerWidth - bubble.offsetWidth - 8, clientX - offsetX));
      const y = Math.max(64, Math.min(window.innerHeight - bubble.offsetHeight - 76, clientY - offsetY));
      bubble.style.left = `${x}px`;
      bubble.style.top = `${y}px`;
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      const rect = bubble.getBoundingClientRect();
      localStorage.setItem(BUBBLE_POS_KEY, JSON.stringify({ x: rect.left, y: rect.top }));
    };

    handle.addEventListener("pointerdown", (e) => {
      handle.setPointerCapture(e.pointerId);
      onStart(e.clientX, e.clientY);
    });
    handle.addEventListener("pointermove", (e) => onMove(e.clientX, e.clientY));
    handle.addEventListener("pointerup", onEnd);
    handle.addEventListener("pointercancel", onEnd);
  }

  /* ==========================================================================
     6. المتابعة السحابية، تنبيهات الحلقات الجديدة، واستيراد/تصدير OPML
     ========================================================================== */

  async function toggleFollowShow(show, btnEl) {
    if (!requireAuth("سجّل دخولك لمتابعة البودكاست ومزامنته عبر أجهزتك وتلقي تنبيهات الحلقات الجديدة.")) return;
    await withLock(`follow_pod_${show.id}`, btnEl, async () => {
      const list = [...(state.followingPodcasts || [])];
      const idx = list.findIndex((x) => x.feedUrl === show.feedUrl);
      if (idx >= 0) {
        list.splice(idx, 1);
        showToast("أُلغيت متابعة البودكاست", "", "info", 2000);
      } else {
        const latestPubMs = currentShowEpisodes[0]?.pubDateMs || Date.now();
        list.unshift({
          id: show.id,
          title: show.title,
          author: show.author || "",
          artwork: show.artwork || "",
          feedUrl: show.feedUrl,
          lastSeenEpMs: latestPubMs,
          followedAt: Date.now()
        });
        showToast("تمت المتابعة والمزامنة السحابية", "ستصلك تنبيهات عند صدور حلقات جديدة.", "success");
      }

      state.followingPodcasts = list;
      await setDoc(doc(db, "users", state.user.uid), {
        followingPodcasts: list,
        updatedAt: serverTimestamp()
      }, { merge: true });
      renderShowDetailPage();
    });
  }

  async function checkNewEpisodesInFollowedShows() {
    const list = state.followingPodcasts || [];
    const banner = $("podcast-new-episodes-banner");
    if (!list.length || !banner) return;

    const newEps = [];
    // نفحص أحدث 5 برامج متابعة بخفة دون إثقال الشبكة
    await Promise.all(list.slice(0, 5).map(async (show) => {
      try {
        const full = await fetchRssFeedInfo(show.feedUrl, show);
        const latest = full.episodes?.[0];
        if (latest && latest.pubDateMs > (show.lastSeenEpMs || 0)) {
          newEps.push(latest);
          show.lastSeenEpMs = latest.pubDateMs;
        }
      } catch { /* ignore */ }
    }));

    if (newEps.length) {
      banner.className = "detail-card glass-panel";
      banner.style.marginBottom = "14px";
      banner.innerHTML = `
        <div class="section-head">
          <h3>حلقات جديدة من متابعاتك (${newEps.length})</h3>
        </div>
        <div class="episodes-stack">
          ${newEps.map((ep) => `
            <div class="episode-row glass-inset">
              <img src="${escapeHtml(ep.artwork || "")}" class="episode-art" alt="">
              <div class="episode-meta" data-open-new-ep="${escapeHtml(ep.id)}">
                <strong class="safe-text">${escapeHtml(ep.title)}</strong>
                <span>${escapeHtml(ep.showTitle)}</span>
              </div>
              <button type="button" class="btn btn-primary btn-xs" data-play-new-ep="${escapeHtml(ep.id)}">تشغيل</button>
            </div>`).join("")}
        </div>`;
      banner.classList.remove("hidden");
      banner._newEps = newEps;

      // تحديث وقت المشاهدة وإضاءة نقطة الإشعارات
      $("notif-dot")?.classList.remove("hidden");
      if (state.user) {
        setDoc(doc(db, "users", state.user.uid), { followingPodcasts: list, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
      }
    }
  }

  async function importOpmlFile(file) {
    if (!requireAuth("سجّل دخولك لاستيراد اشتراكات البودكاست وحفظها في حسابك.")) return;
    try {
      const xmlText = await file.text();
      const xml = new DOMParser().parseFromString(xmlText, "text/xml");
      const outlines = Array.from(xml.querySelectorAll("outline[xmlUrl], outline[xmlurl]"));
      if (!outlines.length) {
        return showToast("ملف OPML فارغ", "لم يُعثر على روابط بودكاست (xmlUrl) داخل الملف.", "warning");
      }

      const existing = new Set((state.followingPodcasts || []).map((s) => s.feedUrl));
      let added = 0;
      const next = [...(state.followingPodcasts || [])];

      outlines.forEach((node) => {
        const feedUrl = (node.getAttribute("xmlUrl") || node.getAttribute("xmlurl") || "").trim();
        if (!feedUrl || existing.has(feedUrl)) return;
        const title = (node.getAttribute("title") || node.getAttribute("text") || "بودكاست مستورد").trim();
        existing.add(feedUrl);
        next.push({
          id: hashEpisodeId(feedUrl),
          title,
          author: "مستورد عبر OPML",
          artwork: "",
          feedUrl,
          lastSeenEpMs: Date.now(),
          followedAt: Date.now()
        });
        added++;
      });

      state.followingPodcasts = next;
      await setDoc(doc(db, "users", state.user.uid), {
        followingPodcasts: next,
        updatedAt: serverTimestamp()
      }, { merge: true });

      state.podcastSub = "following";
      renderPodcastsTab();
      showToast("تم الاستيراد بنجاح", `أُضيف ${added} بودكاست جديد وزُومنت في حسابك.`, "success");
    } catch (err) {
      showToast("تعذّرت قراءة ملف OPML", err.message, "error");
    }
  }

  function exportOpmlFile() {
    const list = state.followingPodcasts || [];
    if (!list.length) return showToast("لا توجد متابعات لتصديرها", "", "info");
    const itemsXml = list.map((s) =>
      `    <outline type="rss" text="${escapeHtml(s.title)}" title="${escapeHtml(s.title)}" xmlUrl="${escapeHtml(s.feedUrl)}" />`
    ).join("\n");
    const opml = `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>Saad Platform Podcasts</title></head>\n  <body>\n${itemsXml}\n  </body>\n</opml>`;
    const blob = new Blob([opml], { type: "text/x-opml;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "saad-podcasts.opml";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast("تم تصدير ملف OPML", "", "success", 2200);
  }

  /* ==========================================================================
     7. ربط الأحداث
     ========================================================================== */

  function bind() {
    setupDraggableBubble();

    $$("#podcast-subtabs [data-podsub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.podcastSub = btn.dataset.podsub;
        renderPodcastsTab();
      });
    });

    $("form-podcast-search")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = $("input-podcast-search")?.value.trim();
      if (q) {
        state.podcastSub = "discover";
        renderPodcastsTab();
        searchPodcasts(q);
      }
    });

    $("btn-pod-import-opml")?.addEventListener("click", () => {
      if (!requireAuth("سجّل دخولك لاستيراد اشتراكاتك من منصة أخرى.")) return;
      $("input-opml-file")?.click();
    });
    $("input-opml-file")?.addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (f) await importOpmlFile(f);
      e.target.value = "";
    });
    $("btn-pod-export-opml")?.addEventListener("click", exportOpmlFile);

    $("pod-bubble-play")?.addEventListener("click", () => {
      if (currentEpisode && !audio.src) playEpisode(currentEpisode);
      else togglePlayPause();
    });
    $("pod-bubble-open")?.addEventListener("click", () => {
      if (currentEpisode) openEpisodeDetail(currentEpisode);
    });
    $("pod-bubble-close")?.addEventListener("click", () => {
      audio.pause();
      $("podcast-mini-bubble")?.classList.add("hidden");
      localStorage.removeItem(LAST_SESSION_KEY);
      currentEpisode = null;
    });

    audio.addEventListener("timeupdate", () => {
      updatePlaybackUi();
      if (!audio.paused) syncEpisodeProgressToCloud(false);
    });
    audio.addEventListener("play", updatePlaybackUi);
    audio.addEventListener("pause", () => { updatePlaybackUi(); syncEpisodeProgressToCloud(false); });
    audio.addEventListener("ended", () => {
      syncEpisodeProgressToCloud(true);
      updatePlaybackUi();
    });

    window.addEventListener("saad-download-progress", (e) => {
      const d = e.detail;
      if (!d || state.currentDetail?.type !== "podcast_episode" || d.jobId !== `ep_${state.currentDetail.id}`) return;
      const btn = $("btn-ep-download");
      const span = btn?.querySelector("span:last-child");
      if (!span) return;
      if (d.status === "downloading") span.textContent = `جاري التنزيل ${d.percent}%`;
      else if (d.status === "paused") span.textContent = `استئناف ${d.percent}%`;
      else if (d.status === "done") span.textContent = "محمّلة أوفلاين (حذف)";
      else span.textContent = "تحميل أوفلاين";
    });
  }

  async function handleDelegatedClick(el) {
    if (el.dataset.openPodFeed) {
      await openShowDetail({
        id: el.dataset.podId || "",
        title: el.dataset.podTitle || "بودكاست",
        artwork: el.dataset.podArt || "",
        author: el.dataset.podAuthor || "",
        feedUrl: el.dataset.openPodFeed
      });
      return true;
    }
    if (el.dataset.openEpisodeId) {
      const ep = currentShowEpisodes.find((x) => x.id === el.dataset.openEpisodeId);
      if (ep) openEpisodeDetail(ep);
      return true;
    }
    if (el.dataset.playEpisodeId) {
      const ep = currentShowEpisodes.find((x) => x.id === el.dataset.playEpisodeId);
      if (ep) {
        if (currentEpisode?.id === ep.id) togglePlayPause();
        else await playEpisode(ep);
        renderShowDetailPage();
      }
      return true;
    }
    if (el.dataset.openNewEp || el.dataset.playNewEp) {
      const id = el.dataset.openNewEp || el.dataset.playNewEp;
      const ep = ($("podcast-new-episodes-banner")?._newEps || []).find((x) => x.id === id);
      if (ep) {
        if (el.dataset.playNewEp) await playEpisode(ep);
        openEpisodeDetail(ep);
      }
      return true;
    }
    if (el.dataset.openOfflineEp || el.dataset.playOfflineEp) {
      const id = el.dataset.openOfflineEp || el.dataset.playOfflineEp;
      const rec = await SaadDB.get("offline_episodes", id);
      if (rec) {
        if (el.dataset.playOfflineEp) await playEpisode(rec);
        openEpisodeDetail(rec);
      }
      return true;
    }
    if (el.dataset.delOfflineEp) {
      await SaadDownloader.removeOfflineEpisode(el.dataset.delOfflineEp);
      renderDownloadsList();
      showToast("تم حذف الحلقة من التنزيلات", "", "info");
      return true;
    }
    return false;
  }

  return {
    bind,
    renderPodcastsTab,
    openShowDetail,
    openEpisodeDetail,
    playEpisode,
    restoreActiveBubbleIfAny,
    handleDelegatedClick
  };
}
