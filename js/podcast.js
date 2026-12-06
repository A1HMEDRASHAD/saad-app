/* ==========================================================================
   محرك البودكاست الاحترافي (saad-app/js/podcast.js) v3.0
   - تشغيل أصلي في الخلفية عبر SaadAudioService (شاشة القفل + تحميل استباقي 3-5 د)
   - فقاعة دائرية عائمة بحلقة تقدم SVG + صفحة مستقلة لكل حلقة
   - كاش محلي لقوائم البودكاست والحلقات للفتح الفوري تحت أضعف شبكة
   ========================================================================== */

import { Vault, getNativePlugin, isNativeApp, warmImageCache } from "./vault.js";
import { SaadDownloader } from "./downloader.js";

const POD_CACHE_KEY = "saad_podcasts_catalog_cache_v3";
const SHOW_CACHE_PREFIX = "saad_pod_show_v3_";

function readCache(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeCache(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
}

export function createPodcastController(ctx) {
  const {
    state,
    $,
    $$,
    escapeHtml,
    formatClock,
    formatDateAr,
    formatBytes,
    getSaadBridgeUrl,
    isEffectiveOffline,
    getProMembershipInfo,
    showToast,
    askAction,
    requireSignedIn,
    shareSmartLink,
    buildSmartLink,
    openAudioSleepModal,
    httpGetJsonDirect,
    httpGetTextDirect,
    loadVaultIndex,
    saveFollowedPodcasts,
    savePodcastProgress
  } = ctx;

  // تهيئة الكاش المحلي لقوائم البودكاست لفتحها فوراً بدون انتظار الشبكة
  const cachedCatalog = readCache(POD_CACHE_KEY, { arabicList: [], globalList: [] });
  if (!state.podcasts.arabicList.length && cachedCatalog.arabicList?.length) {
    state.podcasts.arabicList = cachedCatalog.arabicList;
  }
  if (!state.podcasts.globalList.length && cachedCatalog.globalList?.length) {
    state.podcasts.globalList = cachedCatalog.globalList;
  }

  const webAudio = new Audio();
  webAudio.preload = "auto";
  let nativeAudioBound = false;
  let lastSavedSec = 0;

  const playback = {
    playing: false,
    buffering: false,
    currentSec: 0,
    durationSec: 0,
    bufferedSec: 0
  };

  function stripHtml(html) {
    return String(html || "")
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  }

  function mapItunes(items) {
    const seen = new Set();
    const out = [];
    for (const item of items || []) {
      if (!item?.feedUrl) continue;
      const id = String(item.collectionId || item.trackId || item.feedUrl);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        title: item.collectionName || item.trackName || "بودكاست",
        author: item.artistName || "",
        artwork: item.artworkUrl600 || item.artworkUrl100 || "",
        feedUrl: item.feedUrl,
        genre: item.primaryGenreName || ""
      });
    }
    return out;
  }

  function parseRssXml(xmlStr, fallbackShow) {
    const docXml = new DOMParser().parseFromString(xmlStr, "text/xml");
    const channel = docXml.querySelector("channel");
    if (!channel) throw new Error("تنسيق خلاصة RSS غير مدعوم.");

    const chTitle = channel.querySelector("title")?.textContent?.trim() || fallbackShow?.title || "بودكاست";
    const chDesc = stripHtml(channel.querySelector("description")?.textContent || "");
    const itunesImg = channel.getElementsByTagName("itunes:image")[0]?.getAttribute("href");
    const chImage = itunesImg || channel.querySelector("image > url")?.textContent?.trim() || fallbackShow?.artwork || "";

    const items = Array.from(channel.querySelectorAll("item")).slice(0, 60);
    const episodes = [];

    items.forEach((item, idx) => {
      const audioUrl = item.querySelector("enclosure")?.getAttribute("url") || "";
      if (!audioUrl) return;
      const title = item.querySelector("title")?.textContent?.trim() || `الحلقة ${idx + 1}`;
      const rawDesc = item.getElementsByTagName("content:encoded")[0]?.textContent
        || item.querySelector("description")?.textContent
        || item.getElementsByTagName("itunes:summary")[0]?.textContent || "";
      const pubDate = item.querySelector("pubDate")?.textContent?.trim() || "";
      const durRaw = item.getElementsByTagName("itunes:duration")[0]?.textContent?.trim() || "";
      const epImg = item.getElementsByTagName("itunes:image")[0]?.getAttribute("href") || chImage;
      const guid = item.querySelector("guid")?.textContent?.trim() || audioUrl;

      let duration = durRaw;
      if (/^\d+$/.test(durRaw)) duration = formatClock(Number(durRaw));

      let hash = 0;
      for (let i = 0; i < guid.length; i++) hash = ((hash << 5) - hash + guid.charCodeAt(i)) | 0;

      episodes.push({
        id: `ep_${Math.abs(hash).toString(36)}_${idx}`,
        title,
        description: stripHtml(rawDesc).slice(0, 1400),
        audioUrl,
        pubDate,
        duration,
        podcastId: fallbackShow?.id || "",
        podcastTitle: chTitle,
        podcastShow: fallbackShow || null,
        image: epImg || chImage
      });
    });

    return { podcast: { title: chTitle, description: chDesc, image: chImage }, episodes };
  }

  function bindNativeAudioEvents() {
    if (nativeAudioBound) return;
    const svc = getNativePlugin("SaadAudioService");
    if (!isNativeApp() || !svc?.addListener) return;
    nativeAudioBound = true;

    svc.addListener("audioState", (ev) => {
      playback.playing = Boolean(ev.playing);
      playback.buffering = Boolean(ev.buffering);
      playback.currentSec = Number(ev.currentSec) || 0;
      playback.durationSec = Number(ev.durationSec) || playback.durationSec || 0;
      playback.bufferedSec = Number(ev.bufferedSec) || playback.currentSec;
      persistProgressTick();
      syncPlayerUI();
    });
  }

  function persistProgressTick() {
    const ep = state.podcasts.currentEpisode;
    if (!ep || playback.durationSec <= 0) return;
    const cur = Math.floor(playback.currentSec);
    if (Math.abs(cur - lastSavedSec) >= 5) {
      lastSavedSec = cur;
      state.podcasts.progress[ep.id] = {
        sec: cur,
        dur: Math.floor(playback.durationSec),
        updatedAt: Date.now()
      };
      savePodcastProgress();
    }
  }

  function syncPlayerUI() {
    const ep = state.podcasts.currentEpisode;
    const bubble = $("podcast-floating-bubble");
    const epOverlay = $("podcast-episode-sheet");

    if (!ep) {
      bubble?.classList.add("hidden");
      epOverlay?.classList.add("hidden");
      return;
    }

    // 1. الفقاعة الدائرية العائمة وحلقة التقدم SVG
    if (bubble) {
      bubble.classList.remove("hidden");
      bubble.classList.toggle("is-playing", playback.playing);
      bubble.classList.toggle("is-buffering", playback.buffering);
      const artEl = $("pod-bubble-art");
      if (artEl && ep.image) artEl.src = ep.image;
      const playIcon = $("pod-bubble-play-icon");
      if (playIcon) {
        playIcon.textContent = playback.buffering ? "hourglass_top" : (playback.playing ? "pause" : "play_arrow");
      }
      const ring = $("pod-bubble-ring-progress");
      if (ring) {
        const radius = 28;
        const circumference = 2 * Math.PI * radius;
        const pct = playback.durationSec > 0 ? Math.min(1, playback.currentSec / playback.durationSec) : 0;
        ring.style.strokeDasharray = `${circumference}`;
        ring.style.strokeDashoffset = `${circumference * (1 - pct)}`;
      }
    }

    // 2. صفحة الحلقة الكاملة
    if (epOverlay && !epOverlay.classList.contains("hidden")) {
      $("ep-sheet-title").textContent = ep.title || "حلقة بودكاست";
      $("ep-sheet-show-name").textContent = ep.podcastTitle || "برنامج بودكاست";
      $("ep-sheet-desc").textContent = ep.description || "لا يوجد وصف تفصيلي لهذه الحلقة.";
      if ($("ep-sheet-art") && ep.image) $("ep-sheet-art").src = ep.image;

      $("ep-sheet-cur-time").textContent = formatClock(playback.currentSec);
      $("ep-sheet-dur-time").textContent = playback.durationSec > 0 ? formatClock(playback.durationSec) : (ep.duration || "--:--");

      const pct = playback.durationSec > 0 ? Math.round((playback.currentSec / playback.durationSec) * 100) : 0;
      const seekEl = $("ep-sheet-seek");
      if (seekEl && document.activeElement !== seekEl) seekEl.value = pct;

      // مؤشر التحميل الاستباقي أثناء الاستماع الحي
      const bufBadge = $("ep-sheet-buffer-hint");
      if (bufBadge) {
        const aheadSec = Math.max(0, Math.floor(playback.bufferedSec - playback.currentSec));
        const isOff = state.offlinePodcastIds.has(ep.id);
        if (isOff) {
          bufBadge.textContent = "تشغيل محلي بدون إنترنت ✓";
        } else if (playback.buffering) {
          bufBadge.textContent = "جاري تجهيز البث الذكي...";
        } else if (aheadSec > 15) {
          const minsAhead = (aheadSec / 60).toFixed(1);
          bufBadge.textContent = `محمّل مسبقاً +${minsAhead} د لتفادي التقطيع`;
        } else {
          bufBadge.textContent = "بث مباشر ذكي";
        }
      }

      const playBtnIcon = $("ep-sheet-play-icon");
      if (playBtnIcon) playBtnIcon.textContent = playback.buffering ? "hourglass_top" : (playback.playing ? "pause" : "play_arrow");

      const spdBtn = $("btn-ep-sheet-speed");
      if (spdBtn) spdBtn.textContent = `${state.podcasts.speed}x`;

      syncEpisodeDownloadButton(ep);
    }
  }

  function syncEpisodeDownloadButton(ep) {
    const btn = $("btn-ep-sheet-download");
    if (!btn || !ep) return;
    const isOff = state.offlinePodcastIds.has(ep.id);
    const task = SaadDownloader.getTask(`pod_${ep.id}`);

    if (isOff) {
      btn.innerHTML = `<span class="ms-icon">offline_pin</span><span>منزّلة ✓</span>`;
      btn.className = "btn btn-soft btn-xs";
    } else if (task && task.status === "downloading") {
      btn.innerHTML = `<span class="ms-icon">pause</span><span>${task.percent}%</span>`;
      btn.className = "btn btn-primary btn-xs";
    } else if (task && task.status === "paused") {
      btn.innerHTML = `<span class="ms-icon">play_arrow</span><span>استئناف ${task.percent}%</span>`;
      btn.className = "btn btn-soft btn-xs";
    } else {
      btn.innerHTML = `<span class="ms-icon">download</span><span>تنزيل</span>`;
      btn.className = "btn btn-ghost btn-xs";
    }
  }

  async function playEpisode(ep, openSheet = false) {
    if (!ep) return;
    bindNativeAudioEvents();
    state.podcasts.currentEpisode = ep;

    const cached = await Vault.getPodcast(ep.id).catch(() => null);
    const savedSec = Number(state.podcasts.progress[ep.id]?.sec || 0);
    const svc = getNativePlugin("SaadAudioService");

    if (isNativeApp() && svc?.play) {
      let localPath = "";
      if (cached?.relativePath) {
        const uriInfo = await getNativePlugin("SaadNative")?.getFileUri?.({ relativePath: cached.relativePath }).catch(() => null);
        localPath = uriInfo?.nativePath || "";
      }
      playback.buffering = !localPath;
      playback.playing = true;
      syncPlayerUI();
      if (openSheet) openEpisodeSheet();

      try {
        await svc.play({
          url: ep.audioUrl,
          localPath,
          title: ep.title || "بودكاست ص",
          artist: ep.podcastTitle || "منصة ص",
          artwork: ep.image || "",
          positionSec: savedSec > 5 ? savedSec : 0,
          speed: state.podcasts.speed || 1
        });
      } catch (err) {
        showToast("تعذّر تشغيل الحلقة", err.message, "error");
      }
      return;
    }

    // بديل المتصفح
    let srcUrl = ep.audioUrl;
    if (cached?.blob) srcUrl = URL.createObjectURL(cached.blob);
    webAudio.src = srcUrl;
    webAudio.playbackRate = state.podcasts.speed || 1;
    webAudio.onloadedmetadata = () => {
      playback.durationSec = webAudio.duration || 0;
      if (savedSec > 5 && savedSec < playback.durationSec - 15) webAudio.currentTime = savedSec;
      syncPlayerUI();
    };
    webAudio.onerror = () => {
      if (!webAudio.src.includes("/podcast/audio") && ep.audioUrl) {
        webAudio.src = `${getSaadBridgeUrl()}/podcast/audio?url=${encodeURIComponent(ep.audioUrl)}`;
        webAudio.play().catch(() => {});
      }
    };
    await webAudio.play().catch(() => {});
    if (openSheet) openEpisodeSheet();
    syncPlayerUI();
  }

  webAudio.addEventListener("timeupdate", () => {
    if (isNativeApp() && getNativePlugin("SaadAudioService")) return;
    playback.currentSec = webAudio.currentTime || 0;
    playback.durationSec = Number.isFinite(webAudio.duration) ? webAudio.duration : 0;
    if (webAudio.buffered.length) {
      playback.bufferedSec = webAudio.buffered.end(webAudio.buffered.length - 1);
    }
    persistProgressTick();
    syncPlayerUI();
  });
  webAudio.addEventListener("play", () => { playback.playing = true; playback.buffering = false; syncPlayerUI(); });
  webAudio.addEventListener("pause", () => { playback.playing = false; syncPlayerUI(); });
  webAudio.addEventListener("waiting", () => { playback.buffering = true; syncPlayerUI(); });
  webAudio.addEventListener("playing", () => { playback.buffering = false; syncPlayerUI(); });

  function togglePlay() {
    const svc = getNativePlugin("SaadAudioService");
    if (isNativeApp() && svc) {
      if (playback.playing) svc.pause().catch(() => {});
      else svc.resume().catch(() => {});
      return;
    }
    if (webAudio.paused) webAudio.play().catch(() => {});
    else webAudio.pause();
  }

  function pause() {
    const svc = getNativePlugin("SaadAudioService");
    if (isNativeApp() && svc) svc.pause().catch(() => {});
    else webAudio.pause();
  }

  function seekBy(deltaSec) {
    const next = Math.max(0, Math.min(playback.durationSec || playback.currentSec + deltaSec, playback.currentSec + deltaSec));
    const svc = getNativePlugin("SaadAudioService");
    if (isNativeApp() && svc) svc.seekTo({ sec: next }).catch(() => {});
    else if (Number.isFinite(webAudio.currentTime)) webAudio.currentTime = next;
  }

  function seekPct(pct) {
    if (!playback.durationSec) return;
    const sec = (Number(pct) / 100) * playback.durationSec;
    const svc = getNativePlugin("SaadAudioService");
    if (isNativeApp() && svc) svc.seekTo({ sec }).catch(() => {});
    else webAudio.currentTime = sec;
  }

  function cycleSpeed() {
    const isPro = getProMembershipInfo().isPro;
    const speeds = isPro ? [1, 1.25, 1.5, 1.75, 2] : [1, 1.25, 1.5];
    const idx = speeds.indexOf(state.podcasts.speed);
    state.podcasts.speed = speeds[(idx + 1) % speeds.length];
    const svc = getNativePlugin("SaadAudioService");
    if (isNativeApp() && svc) svc.setSpeed({ speed: state.podcasts.speed }).catch(() => {});
    else webAudio.playbackRate = state.podcasts.speed;
    syncPlayerUI();
    if (!isPro && state.podcasts.speed === 1.5) {
      showToast("سرعات 1.75x و 2x متاحة لمشتركي ص Pro", "", "info", 2200);
    }
  }

  function closePlayer() {
    const svc = getNativePlugin("SaadAudioService");
    if (isNativeApp() && svc) svc.stop().catch(() => {});
    webAudio.pause();
    webAudio.removeAttribute("src");
    state.podcasts.currentEpisode = null;
    playback.playing = false;
    playback.currentSec = 0;
    playback.durationSec = 0;
    syncPlayerUI();
  }

  function openEpisodeSheet() {
    if (!state.podcasts.currentEpisode) return;
    $("podcast-episode-sheet")?.classList.remove("hidden");
    syncPlayerUI();
  }

  function closeEpisodeSheet() {
    $("podcast-episode-sheet")?.classList.add("hidden");
  }

  // التحميل الذكي القابل للاستئناف لحلقات البودكاست بنسبة مئوية رقمية
  async function handleDownloadToggle(ep) {
    if (!ep) return;
    if (!requireSignedIn("تنزيل حلقات البودكاست بدون إنترنت")) return;

    const taskId = `pod_${ep.id}`;
    const existing = SaadDownloader.getTask(taskId);

    if (state.offlinePodcastIds.has(ep.id)) {
      return askAction("حذف الحلقة المنزّلة", `هل تريد إزالة «${ep.title}» من ذاكرة الأوفلاين؟`, "حذف", async () => {
        await Vault.deletePodcast(ep.id);
        await loadVaultIndex();
        renderEpisodes();
        renderDownloads();
        syncPlayerUI();
        showToast("أُزيلت الحلقة من الأوفلاين", "", "info", 2000);
      }, "delete");
    }

    if (existing?.status === "downloading") {
      await SaadDownloader.pause(taskId);
      showToast(`توقف التحميل عند ${existing.percent}%`, "يمكنك الاستئناف من نفس النقطة لاحقاً.", "info", 2400);
      return;
    }

    const isPro = getProMembershipInfo().isPro;
    if (!isPro && state.offlinePodcastIds.size >= 1 && !existing) {
      return showToast("ميزة ص Pro", "الحساب المجاني يتيح تنزيل حلقة واحدة أوفلاين — فعّل اشتراك Pro للتنزيل غير المحدود.", "warning", 4200);
    }

    // نستخدم رابط الجسر الذي يضمن ترويسات Range + CORS بسلاسة
    const dlUrl = `${getSaadBridgeUrl()}/podcast/audio?url=${encodeURIComponent(ep.audioUrl)}`;
    await SaadDownloader.startOrResume({
      id: taskId,
      url: dlUrl,
      kind: "podcast",
      relativePath: `podcasts/${ep.id}.mp3`,
      meta: ep
    });
  }

  // التحديث اللحظي لنسبة التحميل الرقمية في كل الأزرار
  SaadDownloader.subscribe((task) => {
    if (!task?.id?.startsWith("pod_")) return;
    if (task.status === "done") {
      loadVaultIndex().then(() => {
        renderEpisodes();
        renderDownloads();
        syncPlayerUI();
        showToast("اكتمل تنزيل الحلقة 100% ✓", task.meta?.title || "", "success", 2500);
      });
    } else {
      renderEpisodes();
      syncPlayerUI();
    }
  });

  async function loadCatalog(category = "arabic", forceRefresh = false) {
    const key = category === "global" ? "globalList" : "arabicList";
    if (state.podcasts[key].length > 0) renderView();
    if (isEffectiveOffline()) return renderView();
    if (!forceRefresh && state.podcasts[key].length > 0) {
      // تحديث صامت في الخلفية بدون إزعاج المستخدم
      fetchCatalogRemote(category, key, false);
      return;
    }
    await fetchCatalogRemote(category, key, true);
  }

  async function fetchCatalogRemote(category, key, showSpinner) {
    if (showSpinner) {
      $("podcasts-loading")?.classList.remove("hidden");
      $("podcasts-grid")?.classList.add("hidden");
    }
    try {
      const itunesUrl = category === "global"
        ? "https://itunes.apple.com/search?media=podcast&term=podcast&country=US&limit=30"
        : "https://itunes.apple.com/search?media=podcast&term=%D8%A8%D9%88%D8%AF%D9%83%D8%A7%D8%B3%D8%AA&country=SA&limit=32";

      let list = [];
      try {
        const data = await httpGetJsonDirect(itunesUrl);
        list = mapItunes(data?.results || []);
      } catch {
        const res = await fetch(`${getSaadBridgeUrl()}/podcast/top?category=${encodeURIComponent(category)}`);
        const data = await res.json();
        if (data?.ok && Array.isArray(data.results)) list = data.results;
      }

      if (list.length) {
        state.podcasts[key] = list;
        writeCache(POD_CACHE_KEY, {
          arabicList: state.podcasts.arabicList,
          globalList: state.podcasts.globalList
        });
        warmImageCache(list.map((p) => p.artwork));
      }
    } catch {
      if (showSpinner && !state.podcasts[key].length) {
        showToast("الشبكة ضعيفة حالياً", "حاول التحديث بعد قليل أو استمع لحلقاتك المنزّلة.", "warning");
      }
    } finally {
      $("podcasts-loading")?.classList.add("hidden");
      $("podcasts-grid")?.classList.remove("hidden");
      renderView();
    }
  }

  async function search(term) {
    const q = String(term || "").trim();
    if (!q) return;
    if (isEffectiveOffline()) return showToast("أنت في وضع الأوفلاين", "يمكنك الاستماع للحلقات المنزّلة.", "info");

    state.podcasts.activeTab = "search";
    $("pod-tab-search-pill")?.classList.remove("hidden");
    $("podcasts-loading")?.classList.remove("hidden");
    $("podcasts-grid")?.classList.add("hidden");
    $("podcast-detail-panel")?.classList.add("hidden");
    $("podcasts-home-panel")?.classList.remove("hidden");

    try {
      const itunesUrl = `https://itunes.apple.com/search?media=podcast&term=${encodeURIComponent(q)}&limit=30`;
      let list = [];
      try {
        const data = await httpGetJsonDirect(itunesUrl);
        list = mapItunes(data?.results || []);
      } catch {
        const res = await fetch(`${getSaadBridgeUrl()}/podcast/search?q=${encodeURIComponent(q)}&limit=28`);
        const data = await res.json();
        if (data?.ok && Array.isArray(data.results)) list = data.results;
      }
      state.podcasts.searchList = list;
      warmImageCache(list.map((p) => p.artwork));
    } catch (err) {
      showToast("تعذّر البحث في البودكاست", err.message, "error");
    } finally {
      $("podcasts-loading")?.classList.add("hidden");
      $("podcasts-grid")?.classList.remove("hidden");
      renderView();
    }
  }

  async function openShow(showObj) {
    if (!showObj?.feedUrl) return;
    state.podcasts.activeShow = showObj;

    $("podcasts-home-panel")?.classList.add("hidden");
    $("podcast-detail-panel")?.classList.remove("hidden");
    $("pod-detail-title").textContent = showObj.title || "بودكاست";
    $("pod-detail-author").textContent = showObj.author || "";
    $("pod-detail-art").innerHTML = showObj.artwork ? `<img src="${escapeHtml(showObj.artwork)}" alt="">` : "";
    syncFollowBtn();

    // عرض الحلقات المخزنة مؤقتاً فوراً تحت الشبكة الضعيفة ثم التحديث في الخلفية
    const cachedShow = readCache(`${SHOW_CACHE_PREFIX}${showObj.id}`, null);
    if (cachedShow?.episodes?.length) {
      $("pod-detail-desc").textContent = cachedShow.description || "";
      state.podcasts.activeEpisodes = cachedShow.episodes;
      renderEpisodes();
    } else {
      $("pod-detail-desc").textContent = "جاري جلب أحدث الحلقات...";
      $("pod-episodes-list").innerHTML = `<div class="empty-state"><div class="loader-ring" style="margin:0 auto;"></div></div>`;
    }

    if (isEffectiveOffline()) return;

    try {
      let parsed = null;
      try {
        const xmlText = await httpGetTextDirect(showObj.feedUrl);
        parsed = parseRssXml(xmlText, showObj);
      } catch {
        const res = await fetch(`${getSaadBridgeUrl()}/podcast/feed?url=${encodeURIComponent(showObj.feedUrl)}`);
        const data = await res.json();
        if (!data?.ok) throw new Error(data?.error || "تعذّر قراءة الخلاصة.");
        parsed = {
          podcast: data.podcast || {},
          episodes: (data.episodes || []).map((ep) => ({
            ...ep,
            podcastId: showObj.id,
            podcastTitle: showObj.title || data.podcast?.title || "",
            podcastShow: showObj,
            image: ep.image || showObj.artwork || data.podcast?.image || ""
          }))
        };
      }

      const desc = parsed.podcast?.description || "لا يوجد وصف مضاف لهذا البرنامج.";
      $("pod-detail-desc").textContent = desc;
      state.podcasts.activeEpisodes = parsed.episodes || [];
      writeCache(`${SHOW_CACHE_PREFIX}${showObj.id}`, { description: desc, episodes: state.podcasts.activeEpisodes.slice(0, 40) });
      renderEpisodes();
    } catch (err) {
      if (!cachedShow?.episodes?.length) {
        $("pod-episodes-list").innerHTML = `<div class="empty-state"><p class="empty-state-title">تعذّر تحميل الحلقات</p><p class="empty-state-desc">${escapeHtml(err.message)}</p></div>`;
      }
    }
  }

  function syncFollowBtn() {
    const show = state.podcasts.activeShow;
    const btn = $("btn-pod-follow");
    if (!show || !btn) return;
    const isF = state.podcasts.followed.some((p) => p.id === show.id);
    btn.className = `btn ${isF ? "btn-soft" : "btn-primary"} btn-sm`;
    btn.innerHTML = `<span class="ms-icon">${isF ? "notifications_active" : "notifications_none"}</span><span>${isF ? "متابَع ✓" : "متابعة البرنامج"}</span>`;
  }

  function toggleFollow(show) {
    if (!show?.id) return;
    if (!requireSignedIn("متابعة برامج البودكاست")) return;
    const exists = state.podcasts.followed.some((p) => p.id === show.id);
    const apply = () => {
      if (exists) state.podcasts.followed = state.podcasts.followed.filter((p) => p.id !== show.id);
      else state.podcasts.followed.unshift({ id: show.id, title: show.title, author: show.author, artwork: show.artwork, feedUrl: show.feedUrl });
      saveFollowedPodcasts();
      syncFollowBtn();
      showToast(exists ? "أُلغيت متابعة البرنامج" : "تمت المتابعة ✓", "", "success", 2000);
    };
    if (exists) {
      askAction("إلغاء متابعة البودكاست", `هل تريد إلغاء متابعة «${show.title}»؟`, "إلغاء المتابعة", apply, "notifications_off");
    } else {
      apply();
    }
  }

  function renderEpisodes() {
    const listEl = $("pod-episodes-list");
    if (!listEl) return;
    const eps = state.podcasts.activeEpisodes || [];
    if (!eps.length) {
      listEl.innerHTML = `<div class="empty-state"><p class="empty-state-title">لا توجد حلقات متاحة حالياً</p></div>`;
      return;
    }

    listEl.innerHTML = eps.map((ep, idx) => {
      const downloaded = state.offlinePodcastIds.has(ep.id);
      const task = SaadDownloader.getTask(`pod_${ep.id}`);
      const prog = state.podcasts.progress[ep.id];
      const progText = prog?.sec > 10 ? `استمعت حتى ${formatClock(prog.sec)}` : "";

      let dlBtnHtml = `<span class="ms-icon">download</span><span>تنزيل</span>`;
      let dlCls = "btn-ghost";
      if (downloaded) {
        dlBtnHtml = `<span class="ms-icon">offline_pin</span><span>منزّلة ✓</span>`;
        dlCls = "btn-soft";
      } else if (task?.status === "downloading") {
        dlBtnHtml = `<span class="ms-icon">pause</span><span dir="ltr">${task.percent}%</span>`;
        dlCls = "btn-primary";
      } else if (task?.status === "paused") {
        dlBtnHtml = `<span class="ms-icon">play_arrow</span><span>متوقف ${task.percent}%</span>`;
        dlCls = "btn-soft";
      }

      return `
        <article class="episode-card glass-panel">
          <div class="episode-head">
            <h4 class="safe-text">${escapeHtml(ep.title)}</h4>
            ${ep.duration ? `<span class="pill-tag pill-neutral" dir="ltr">${escapeHtml(ep.duration)}</span>` : ""}
          </div>
          ${ep.description ? `<p class="episode-desc safe-text">${escapeHtml(ep.description.slice(0, 180))}</p>` : ""}
          <div class="episode-foot">
            <span class="field-hint">${escapeHtml(progText || (ep.pubDate ? formatDateAr(ep.pubDate) : ""))}</span>
            <div class="inline-actions">
              <button type="button" class="btn btn-primary btn-xs" data-play-pod-idx="${idx}">
                <span class="ms-icon">play_arrow</span><span>استماع</span>
              </button>
              <button type="button" class="btn ${dlCls} btn-xs" data-dl-pod-idx="${idx}">
                ${dlBtnHtml}
              </button>
            </div>
          </div>
        </article>`;
    }).join("");
  }

  async function renderDownloads() {
    const listEl = $("podcasts-downloads-list");
    if (!listEl) return;
    const items = await Vault.getAllPodcast().catch(() => []);
    if (!items.length) {
      listEl.innerHTML = `<div class="empty-state"><p class="empty-state-title">لا توجد حلقات منزّلة بدون إنترنت</p><p class="empty-state-desc">نزّل أي حلقة للاستماع إليها لاحقاً بدون اتصال.</p></div>`;
      return;
    }

    listEl.innerHTML = items.sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0)).map((ep) => `
      <article class="episode-card glass-panel">
        <div class="episode-head">
          <h4 class="safe-text">${escapeHtml(ep.title)}</h4>
          <span class="pill-tag pill-accent">${escapeHtml(formatBytes(ep.size))}</span>
        </div>
        <div class="episode-foot">
          <span class="field-hint">${escapeHtml(ep.podcastTitle || "")}</span>
          <div class="inline-actions">
            <button type="button" class="btn btn-primary btn-xs" data-play-offline-pod="${escapeHtml(ep.id)}">
              <span class="ms-icon">play_arrow</span><span>تشغيل</span>
            </button>
            <button type="button" class="btn btn-danger btn-xs" data-del-offline-pod="${escapeHtml(ep.id)}">حذف</button>
          </div>
        </div>
      </article>`).join("");
  }

  function renderView() {
    const tab = isEffectiveOffline() ? "downloads" : state.podcasts.activeTab;
    $$("[data-pod-tab]").forEach((b) => b.classList.toggle("active", b.dataset.podTab === tab));

    const grid = $("podcasts-grid");
    const dlList = $("podcasts-downloads-list");
    if (tab === "downloads") {
      grid?.classList.add("hidden");
      dlList?.classList.remove("hidden");
      return renderDownloads();
    }

    dlList?.classList.add("hidden");
    grid?.classList.remove("hidden");

    let list = [];
    if (tab === "arabic") list = state.podcasts.arabicList;
    else if (tab === "global") list = state.podcasts.globalList;
    else if (tab === "following") list = state.podcasts.followed;
    else if (tab === "search") list = state.podcasts.searchList;

    if (!list.length) {
      grid.innerHTML = `<div class="empty-state"><p class="empty-state-title">${tab === "following" ? "لم تتابع أي بودكاست بعد" : "لا توجد برامج معروضة حالياً"}</p></div>`;
      return;
    }

    grid.innerHTML = list.map((pod, idx) => `
      <article class="podcast-card glass-panel" data-open-pod-tab="${escapeHtml(tab)}" data-open-pod-idx="${idx}">
        <div class="podcast-art-wrap">
          ${pod.artwork ? `<img src="${escapeHtml(pod.artwork)}" alt="${escapeHtml(pod.title)}" loading="lazy">` : `<span class="ms-icon" style="font-size:38px;">podcasts</span>`}
        </div>
        <h4 class="safe-text">${escapeHtml(pod.title)}</h4>
        <p class="safe-text">${escapeHtml(pod.author || "")}</p>
      </article>`).join("");
  }

  function bindUI() {
    $("pod-bubble-main-btn")?.addEventListener("click", () => openEpisodeSheet());
    $("pod-bubble-toggle-btn")?.addEventListener("click", (e) => { e.stopPropagation(); togglePlay(); });
    $("btn-ep-sheet-close")?.addEventListener("click", closeEpisodeSheet);
    $("btn-ep-sheet-stop")?.addEventListener("click", () => {
      askAction("إيقاف مشغل البودكاست", "هل تريد إغلاق مشغل البودكاست الحالي؟", "إغلاق", closePlayer, "stop_circle");
    });
    $("btn-ep-sheet-play")?.addEventListener("click", togglePlay);
    $("btn-ep-sheet-back15")?.addEventListener("click", () => seekBy(-15));
    $("btn-ep-sheet-fwd30")?.addEventListener("click", () => seekBy(30));
    $("btn-ep-sheet-speed")?.addEventListener("click", cycleSpeed);
    $("ep-sheet-seek")?.addEventListener("input", (e) => seekPct(e.target.value));
    $("btn-ep-sheet-sleep")?.addEventListener("click", () => openAudioSleepModal());
    $("btn-ep-sheet-download")?.addEventListener("click", () => handleDownloadToggle(state.podcasts.currentEpisode));
    $("btn-ep-sheet-share")?.addEventListener("click", () => {
      const ep = state.podcasts.currentEpisode;
      if (!ep) return;
      shareSmartLink({
        title: ep.title,
        text: `استمع لحلقة «${ep.title}» من بودكاست ${ep.podcastTitle} على تطبيق ص`,
        url: buildSmartLink("podcast", ep.podcastId || ep.podcastTitle, { title: ep.title, img: ep.image || "" })
      });
    });
    $("ep-sheet-show-btn")?.addEventListener("click", () => {
      const ep = state.podcasts.currentEpisode;
      closeEpisodeSheet();
      if (ep?.podcastShow) openShow(ep.podcastShow);
    });
  }

  return {
    bindUI,
    playEpisode,
    togglePlay,
    pause,
    seekBy,
    seekPct,
    cycleSpeed,
    closePlayer,
    openEpisodeSheet,
    closeEpisodeSheet,
    handleDownloadToggle,
    loadCatalog,
    search,
    openShow,
    toggleFollow,
    renderEpisodes,
    renderDownloads,
    renderView
  };
}
