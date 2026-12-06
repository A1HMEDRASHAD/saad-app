/**
 * تطبيق «ص» — وحدة استوديو الصوتيات الهادئة ومؤقت النوم
 * أصوات طبيعة مُولَّدة محلياً بدون إنترنت + مشغل صوتيات الجهاز + مؤقت النوم
 */

export function createAudioStudio({ $, $$, escapeHtml, formatClock, showToast, onSleepPausePodcast }) {
  let ctx = null;
  const natureNodes = { rain: null, wind: null, fire: null };
  const natureVols = { rain: 0.45, wind: 0.40, fire: 0.50 };
  const noiseBuffers = {};
  const player = new Audio();
  player.volume = 0.75;

  let playlist = [];
  let trackIdx = -1;
  let loopTrack = false;
  let sleepEndTime = 0;
  let sleepInterval = null;

  function ensureContext() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function getNoiseBuffer(ac, type = "pink") {
    if (noiseBuffers[type]) return noiseBuffers[type];
    const length = ac.sampleRate * 4;
    const buf = ac.createBuffer(1, length, ac.sampleRate);
    const out = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lastOut = 0;
    for (let i = 0; i < length; i++) {
      const w = Math.random() * 2 - 1;
      if (type === "brown") {
        out[i] = ((lastOut + 0.02 * w) / 1.02) * 2.8;
        lastOut = out[i] / 2.8;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
        b6 = w * 0.115926;
      }
    }
    noiseBuffers[type] = buf;
    return buf;
  }

  function startNature(kind) {
    const ac = ensureContext();
    const src = ac.createBufferSource();
    src.buffer = getNoiseBuffer(ac, kind === "rain" ? "pink" : "brown");
    src.loop = true;

    const filter = ac.createBiquadFilter();
    if (kind === "rain") { filter.type = "lowpass"; filter.frequency.value = 1350; }
    else if (kind === "wind") { filter.type = "bandpass"; filter.frequency.value = 420; filter.Q.value = 2.0; }
    else { filter.type = "lowpass"; filter.frequency.value = 200; }

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.001, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, natureVols[kind] * 0.62), ac.currentTime + 0.6);

    src.connect(filter).connect(gain).connect(ac.destination);
    src.start();
    natureNodes[kind] = { src, gain };
    syncIndicators();
  }

  function stopNature(kind) {
    const entry = natureNodes[kind];
    if (!entry) return;
    try {
      if (ctx) entry.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      setTimeout(() => {
        try { entry.src.stop(); entry.src.disconnect(); entry.gain.disconnect(); } catch { /* ignore */ }
      }, 240);
    } catch { /* ignore */ }
    natureNodes[kind] = null;
    syncIndicators();
  }

  function syncIndicators() {
    ["rain", "wind", "fire"].forEach((k) => {
      const on = Boolean(natureNodes[k]);
      document.querySelector(`[data-nature-card="${k}"]`)?.classList.toggle("is-playing", on);
      const st = $(`status-nature-${k}`);
      if (st) {
        st.textContent = on ? "يعمل" : "متوقف";
        st.className = `pill-tag ${on ? "pill-ok" : "pill-neutral"}`;
      }
    });
    const playingDev = !player.paused && playlist.length > 0;
    if ($("dp-play-icon")) $("dp-play-icon").textContent = playingDev ? "pause" : "play_arrow";
    $("dp-disc-icon")?.classList.toggle("spinning", playingDev);
    const any = Boolean(natureNodes.rain || natureNodes.wind || natureNodes.fire || !player.paused);
    $("btn-topbar-audio-active")?.classList.toggle("hidden", !any);
    $("btn-reader-audio-top")?.classList.toggle("is-active", any);
    $("btn-tool-audio")?.classList.toggle("active", any);
  }

  function playTrack(idx) {
    if (!playlist.length) return;
    trackIdx = ((idx % playlist.length) + playlist.length) % playlist.length;
    player.src = playlist[trackIdx].url;
    player.loop = loopTrack;
    player.play().catch(() => {});
    if ($("dp-track-title")) $("dp-track-title").textContent = playlist[trackIdx].name;
    if ($("dp-track-sub")) $("dp-track-sub").textContent = `مقطع ${trackIdx + 1} من ${playlist.length}`;
    renderPlaylist();
    syncIndicators();
  }

  function renderPlaylist() {
    const el = $("dp-playlist");
    if (!el) return;
    el.innerHTML = playlist.map((t, i) => `
      <button type="button" class="dp-track-item ${i === trackIdx ? "active" : ""}" data-dp-idx="${i}">
        <span class="safe-text">${escapeHtml(t.name)}</span>
        <span class="ms-icon" style="font-size:18px;">${i === trackIdx && !player.paused ? "graphic_eq" : "play_arrow"}</span>
      </button>`).join("");
    $$("[data-dp-idx]", el).forEach((b) => b.addEventListener("click", () => playTrack(Number(b.dataset.dpIdx))));
  }

  player.addEventListener("timeupdate", () => {
    if (!Number.isFinite(player.duration) || player.duration <= 0) return;
    if ($("dp-cur-time")) $("dp-cur-time").textContent = formatClock(player.currentTime);
    if ($("dp-dur-time")) $("dp-dur-time").textContent = formatClock(player.duration);
    if ($("dp-seek-bar")) $("dp-seek-bar").value = Math.round((player.currentTime / player.duration) * 100);
  });
  player.addEventListener("play", syncIndicators);
  player.addEventListener("pause", syncIndicators);
  player.addEventListener("ended", () => {
    if (!loopTrack && playlist.length > 1) playTrack(trackIdx + 1);
    else syncIndicators();
  });

  return {
    toggleNature: (k) => (natureNodes[k] ? stopNature(k) : startNature(k)),
    setNatureVol: (k, v) => {
      natureVols[k] = Math.min(1, Math.max(0, Number(v) / 100));
      if (natureNodes[k] && ctx) {
        natureNodes[k].gain.gain.setTargetAtTime(Math.max(0.001, natureVols[k] * 0.62), ctx.currentTime, 0.05);
      }
    },
    stopAllNature: () => ["rain", "wind", "fire"].forEach(stopNature),
    addTracks: (files) => {
      const valid = Array.from(files || []).filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg|aac)$/i.test(f.name));
      if (!valid.length) return;
      valid.forEach((f) => playlist.push({ name: f.name.replace(/\.[^.]+$/, ""), url: URL.createObjectURL(f) }));
      renderPlaylist();
      if (trackIdx < 0) playTrack(0);
    },
    togglePlay: () => {
      if (!playlist.length) return $("input-import-audio")?.click();
      if (trackIdx < 0) return playTrack(0);
      if (player.paused) player.play().catch(() => {}); else player.pause();
    },
    next: () => playTrack(trackIdx + 1),
    prev: () => playTrack(trackIdx - 1),
    seek: (pct) => { if (Number.isFinite(player.duration)) player.currentTime = (Number(pct) / 100) * player.duration; },
    toggleLoop: () => {
      loopTrack = !loopTrack;
      player.loop = loopTrack;
      $("btn-dp-loop")?.classList.toggle("audio-pulse-btn", loopTrack);
    },
    setSleepTimer: (mins) => {
      clearInterval(sleepInterval);
      sleepInterval = null;
      $$(".sleep-pill").forEach((b) => b.classList.toggle("active", Number(b.dataset.sleepMin) === mins));
      const badge = $("sleep-timer-countdown");
      if (!mins || mins <= 0) {
        sleepEndTime = 0;
        badge?.classList.add("hidden");
        return;
      }
      sleepEndTime = Date.now() + mins * 60000;
      badge?.classList.remove("hidden");
      const tick = () => {
        const rem = Math.max(0, Math.floor((sleepEndTime - Date.now()) / 1000));
        if (badge) badge.textContent = formatClock(rem);
        if (rem <= 0) {
          clearInterval(sleepInterval);
          sleepInterval = null;
          ["rain", "wind", "fire"].forEach(stopNature);
          player.pause();
          onSleepPausePodcast?.();
          badge?.classList.add("hidden");
          showToast("انتهى مؤقت النوم", "أُوقفت الصوتيات والبودكاست بهدوء.", "info");
        }
      };
      tick();
      sleepInterval = setInterval(tick, 1000);
    }
  };
}
