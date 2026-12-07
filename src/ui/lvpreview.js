// (2.34.0) Preview in the Live console: your own stream, the way viewers see it, with sound.
// The backend finds the stream with yt-dlp and passes it through the app (streampreview.py); hls.js plays it.
// It only plays while the Console is open and the preview is on, so it doesn't use your internet otherwise.
// Uses $, api(), loadPref/savePref from app.js and LV, LV_ICONS, lvEsc from livecon.js / liveui.js.

const LVP = { hls: null, key: "", loading: false, waitUntil: 0, msg: "", tries: 0, watch: 0, pic: 0, lowered: false };
const LVP_ICONS = {
  on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
  off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9zm12.6 3 2.7-2.7-1.3-1.3-2.7 2.7-2.7-2.7-1.3 1.3 2.7 2.7-2.7 2.7 1.3 1.3 2.7-2.7 2.7 2.7 1.3-1.3z"/></svg>',
  big: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z"/></svg>',
};

function lvpPrefs() { return { on: false, p: "tw", vol: 0.6, muted: true, ...(loadPref("lvPreview") || {}) }; }
function lvpSave(change) { savePref("lvPreview", { ...lvpPrefs(), ...change }); }

function lvpSites() {
  const c = LV.cfg || {};
  return [c.twitch ? "tw" : "", c.youtube ? "yt" : ""].filter(Boolean);
}

// What to play right now: {p, name, live} for the picked site.
function lvpTarget() {
  const sites = lvpSites(), pref = lvpPrefs();
  const p = sites.includes(pref.p) ? pref.p : sites[0];
  const s = LV.state || {}, c = LV.cfg || {};
  // (3.5.1) OBS streaming counts too: Twitch's own "you're live" can lag a minute (or not come at all).
  if (p === "tw") return { p, name: c.twitch || "", live: !!((s.twitch && s.twitch.live) || (s.obs && s.obs.streaming)) };
  return { p, name: (s.youtube && s.youtube.video) || "", live: !!(s.youtube && s.youtube.live && s.youtube.video) };
}

function lvDrawPreview() {
  const card = $("lvPrevCard");
  if (!card) return;
  const sites = lvpSites(), pref = lvpPrefs();
  card.hidden = !sites.length;
  if (!sites.length) return lvStopPreview();
  const t = lvpTarget();
  const shape = [pref.on, sites.join(), t.p].join("|");
  if (card.dataset.shape !== shape) {
    card.dataset.shape = shape;
    lvpBuild(card, pref, sites, t.p);
  }
  if (!pref.on) return;
  if (!t.live) {
    lvStopPreview();
    LVP.tries = 0;
    return lvpMessage("Not live yet. Your stream shows up here by itself when you go live.");
  }
  if (LVP.key === t.p + ":" + t.name || LVP.loading || Date.now() < LVP.waitUntil) return;
  lvpStart(t);
}

function lvpBuild(card, pref, sites, p) {
  lvStopPreview();
  const seg = sites.length > 1
    ? `<span class="lv-seg" id="lvpSite">${sites.map((x) => `<button type="button" data-f="${x}" class="${x === p ? "on" : ""}">${LV_ICONS[x]}${x === "tw" ? "Twitch" : "YouTube"}</button>`).join("")}</span>`
    : "";
  card.classList.toggle("off", !pref.on);
  card.innerHTML = `
    <h3>Preview<small class="lvp-sub">what viewers see</small><span class="sp"></span>${pref.on ? seg : ""}
      <button type="button" class="link" id="lvpToggle">${pref.on ? "Hide" : "Show"}</button></h3>
    ${pref.on ? `
    <div class="lvp-box" id="lvpBox">
      <video id="lvpVideo" playsinline autoplay></video>
      <div class="lvp-msg" id="lvpMsg">Loading your stream...</div>
      <div class="lvp-bar">
        <button type="button" class="lvp-btn" id="lvpMute" title="Sound on/off"></button>
        <input type="range" id="lvpVol" min="0" max="1" step="0.05" title="Volume">
        <span class="sp"></span>
        <span class="lvp-late">A few seconds behind you</span>
        <button type="button" class="lvp-btn" id="lvpBig" title="Full screen">${LVP_ICONS.big}</button>
      </div>
    </div>
    <p class="lvp-note" id="lvpNote" hidden>Wear headphones. OBS hears your PC's sound too, so this would echo on your stream.</p>`
    : `<p class="lvp-off">See and hear your stream the way viewers do, right here. It only plays while this is open.</p>`}`;
  $("lvpToggle").onclick = () => { lvpSave({ on: !pref.on }); LVP.waitUntil = 0; lvDrawPreview(); };
  if (!pref.on) return;
  if ($("lvpSite")) $("lvpSite").onclick = (e) => {
    const b = e.target.closest("button");
    if (b) { lvpSave({ p: b.dataset.f }); LVP.waitUntil = 0; lvDrawPreview(); }
  };
  const v = $("lvpVideo");
  v.volume = pref.vol;
  v.muted = pref.muted;
  $("lvpVol").value = pref.vol;
  $("lvpVol").oninput = () => {
    v.volume = +$("lvpVol").value;
    if (v.muted && v.volume > 0) v.muted = false;
    lvpSave({ vol: v.volume, muted: v.muted });
    lvpDrawSound();
  };
  $("lvpMute").onclick = () => { v.muted = !v.muted; lvpSave({ muted: v.muted }); lvpDrawSound(); v.play().catch(() => {}); };
  $("lvpBig").onclick = () => ($("lvpBox").requestFullscreen ? $("lvpBox").requestFullscreen() : null);
  v.addEventListener("playing", () => { LVP.tries = 0; lvpMessage(""); lvpCheckPicture(); });
  v.addEventListener("waiting", () => lvpMessage("Loading..."));
  lvpDrawSound();
}

function lvpDrawSound() {
  const v = $("lvpVideo");
  if (!v) return;
  $("lvpMute").innerHTML = v.muted ? LVP_ICONS.off : LVP_ICONS.on;
  $("lvpMute").classList.toggle("on", !v.muted);
  $("lvpNote").hidden = v.muted;
}

// (3.5.1) withOpen: also a button that opens the stream on Twitch / YouTube, so it's never a dead end.
function lvpMessage(text, withOpen) {
  LVP.msg = text;
  const m = $("lvpMsg");
  if (!m) return;
  m.hidden = !text;
  const t = withOpen && lvpTarget();
  const url = t && t.name ? (t.p === "tw" ? "https://www.twitch.tv/" + t.name : "https://www.youtube.com/watch?v=" + t.name) : "";
  m.innerHTML = `<div><span>${lvEsc(text)}</span>${url ? `<br><button type="button" class="link lvp-open">Watch it on ${t.p === "tw" ? "Twitch" : "YouTube"} instead</button>` : ""}</div>`;
  m.querySelector(".lvp-open")?.addEventListener("click", () => api("/api/live-open", { url }));
}

async function lvpStart(t) {
  LVP.loading = true;
  lvpMessage("Loading your stream...");
  const key = t.p + ":" + t.name;
  const res = await api("/api/live-preview", { p: t.p, name: t.name, fresh: LVP.tries > 0 }).catch(() => null);
  LVP.loading = false;
  const v = $("lvpVideo");
  if (!v || lvpTarget().p !== t.p || !lvpPrefs().on) return;
  if (!res || !res.ok) {
    LVP.waitUntil = Date.now() + 20000;  // (try again in a bit: a stream that just started can take a moment)
    LVP.tries++;
    return lvpMessage((res && res.error) || "Couldn't load the stream just now.", LVP.tries >= 2);
  }
  lvStopPreview(true);
  LVP.key = key;
  if (typeof Hls !== "undefined" && Hls.isSupported()) {
    // (3.11.1) capLevelToPlayerSize: the small box gets a smaller version of the stream. Those are
    // always plain H.264, which every PC shows, while the full "source" can be a newer format
    // (from OBS Enhanced Broadcasting or an HEVC/AV1 encoder) that plays as a black box.
    const hls = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 2, maxBufferLength: 10, backBufferLength: 10, capLevelToPlayerSize: true });
    LVP.hls = hls;
    hls.on(Hls.Events.MANIFEST_PARSED, (_, d) => {
      const lv = (d && d.levels) || [];
      api("/api/live-preview-log", { what: "versions: " + lv.map((l) => `${l.height || "?"}p ${l.videoCodec || "?"}`).join(", ") }).catch(() => {});
    });
    hls.on(Hls.Events.ERROR, (_, d) => {
      if (!d.fatal || LVP.hls !== hls) return;
      // (3.11.1) Kept in preview.log, so a broken preview can be looked at afterwards.
      api("/api/live-preview-log", { what: [d.type, d.details, d.response && d.response.code, d.reason || (d.error && d.error.message) || ""].join(" ") }).catch(() => {});
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR) return hls.recoverMediaError();
      lvStopPreview(true);
      LVP.waitUntil = Date.now() + 8000;
      LVP.tries++;
      lvpMessage("The preview stopped. Trying again...", LVP.tries >= 2);
    });
    hls.loadSource(res.url);
    hls.attachMedia(v);
  } else {
    v.src = res.url;  // (a browser that plays these by itself)
  }
  // (3.5.1) Nothing playing after 25 seconds: start over with a fresh link instead of "Loading" forever.
  clearTimeout(LVP.watch);
  LVP.watch = setTimeout(() => {
    const vid = $("lvpVideo");
    if (LVP.key !== key || !vid || vid.readyState >= 3) return;
    api("/api/live-preview-log", { what: `nothing playing after 25 s (readyState ${vid.readyState}, ${vid.error ? "video error " + vid.error.code : "no video error"})` }).catch(() => {});
    lvStopPreview(true);
    LVP.tries++;
    LVP.waitUntil = Date.now() + (LVP.tries >= 2 ? 30000 : 0);
    lvpMessage(LVP.tries >= 2 ? "Your stream won't load here right now. VaultHub keeps trying." : "Still loading. Trying again...", LVP.tries >= 2);
    lvDrawPreview();
  }, 25000);
  v.play().catch(() => {
    // Sound can only start after a click: start muted instead.
    v.muted = true;
    lvpSave({ muted: true });
    lvpDrawSound();
    v.play().catch(() => {});
  });
}

// (3.11.1) "Playing" but a black box: the sound plays but no picture comes through. Looks at the
// picture a few seconds in, writes what it found to preview.log, and if there's really nothing,
// tries a smaller version of the stream, then says so (with a Twitch button) instead of a silent black box.
function lvpCheckPicture() {
  clearTimeout(LVP.pic);
  const key = LVP.key;
  LVP.pic = setTimeout(() => {
    const v = $("lvpVideo");
    if (!v || LVP.key !== key || v.paused) return;
    const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : {};
    let light = -1;  // how bright the picture is, 0-255 (-1: couldn't look)
    try {
      const c = document.createElement("canvas");
      c.width = 32; c.height = 18;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(v, 0, 0, 32, 18);
      const d = g.getImageData(0, 0, 32, 18).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
      light = Math.round(sum / (d.length / 4) / 3);
    } catch (e) { /* keep -1 */ }
    const h = LVP.hls, lv = h && h.levels && h.levels[h.currentLevel];
    const noPicture = !v.videoWidth || q.totalVideoFrames === 0;
    api("/api/live-preview-log", { what: `playing: ${v.videoWidth}x${v.videoHeight}, frames ${q.totalVideoFrames ?? "?"} (dropped ${q.droppedVideoFrames ?? "?"}), brightness ${light}, level ${h ? h.currentLevel : "-"}/${h && h.levels ? h.levels.length : 0} ${lv ? (lv.videoCodec || "?") + " " + (lv.height || "?") + "p" : ""}, gpu ${document.documentElement.classList.contains("no-gpu") ? "off" : "on"}` }).catch(() => {});
    if (!noPicture) return;
    if (h && h.levels && h.levels.length > 1 && !LVP.lowered) {
      LVP.lowered = true;
      // The best plain H.264 version that isn't the one playing now, else just a smaller one.
      const avc = h.levels.map((l, i) => [l, i]).filter(([l, i]) => i !== h.currentLevel && /^avc/i.test(l.videoCodec || ""));
      h.autoLevelCapping = -1;
      h.nextLevel = avc.length ? avc[avc.length - 1][1] : Math.max(0, (h.currentLevel > 0 ? h.currentLevel : h.levels.length) - 1);
      return lvpCheckPicture();
    }
    lvpMessage("The stream is playing, but the picture doesn't show here.", true);
  }, 5000);
}

// Stops the video (keepBox: leave the player on the page, ready for the next start).
function lvStopPreview(keepBox) {
  clearTimeout(LVP.watch);
  clearTimeout(LVP.pic);
  LVP.lowered = false;
  if (LVP.hls) { LVP.hls.destroy(); LVP.hls = null; }
  LVP.key = "";
  const v = $("lvpVideo");
  if (v) { v.removeAttribute("src"); v.load(); }
  if (!keepBox) LVP.loading = false;
}
