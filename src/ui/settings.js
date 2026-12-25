// The Settings window: hardware acceleration, theme and color.
// Uses $, api() from app.js and applyTheme(), ACCENT_COLORS from theme.js.

const ACCENT_NAMES = { white: "White", yellow: "Yellow", orange: "Orange", red: "Red", pink: "Pink", purple: "Purple", blue: "Blue",
  teal: "Teal", green: "Green" };
let appSettings = { hardware: true, theme: "dark", accent: "white", zoom: 1, saveMode: "ask", folder: "", folderName: "" };
const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8];

function drawSettings() {
  $("setAsk").checked = appSettings.saveMode !== "folder";
  $("setAlways").checked = appSettings.saveMode === "folder";
  $("setFolderName").textContent = appSettings.folderName;
  $("setFolderName").title = appSettings.folder;
  $("setHardware").checked = appSettings.hardware;
  drawSize();
  $("setChatSound").checked = loadPref("chatSound") !== false;
  $("setCallSounds").checked = loadPref("callSounds") !== false;
  document.querySelectorAll("#themePicks button").forEach((b) => b.classList.toggle("active", b.dataset.theme === appSettings.theme));
  const light = document.documentElement.dataset.theme === "light";  // (what shows now: a sunrise changes it partway)
  setChildren($("accentPicks"), Object.keys(ACCENT_COLORS).map((name) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = ACCENT_NAMES[name];
    b.style.setProperty("--swatch", ACCENT_COLORS[name][light ? 1 : 0]);
    b.classList.toggle("active", name === appSettings.accent);
    b.addEventListener("click", () => changeSettings({ accent: name }));
    return b;
  }).concat(customAccentPick(light)));
  drawPageBg();
  $("setDunesMove").checked = loadPref("dunesStill") !== true;
  drawLookUndo();
}

// (3.25) Moving sand: off keeps the dunes as a still picture (dunes.js looks for html.dunes-still).
function applyDunesStill() { document.documentElement.classList.toggle("dunes-still", loadPref("dunesStill") === true); }
applyDunesStill();
$("setDunesMove").addEventListener("change", () => {
  savePref("dunesStill", !$("setDunesMove").checked);
  applyDunesStill();
  drawLookUndo();
});

// (3.25) Appearance shows its changes right away; Undo puts back how it looked when Settings opened.
let lookWas = null;
function lookNow() {
  return { theme: appSettings.theme, accent: appSettings.accent, zoom: appSettings.zoom,
    pageBg: loadPref("pageBg") || "", still: loadPref("dunesStill") === true };
}
function lookChanged() {
  if (!lookWas) return false;
  const now = lookNow();
  return Object.keys(lookWas).some((k) => lookWas[k] !== now[k]);
}
function drawLookUndo() { $("setUndo").disabled = !lookChanged(); }
$("setUndo").addEventListener("click", () => {
  if (!lookWas) return;
  const was = lookWas;
  if ((loadPref("pageBg") || "") !== was.pageBg) setPageBg(was.pageBg);
  savePref("dunesStill", was.still);
  applyDunesStill();
  changeSettings({ theme: was.theme, accent: was.accent, zoom: was.zoom });
});

// The last round pick: your own color. Shows a rainbow until you pick one, then your color.
function customAccentPick(light) {
  const custom = isCustomAccent(appSettings.accent);
  const b = document.createElement("label");
  b.className = "accent-custom" + (custom ? " active picked" : "");
  b.title = "Your own color";
  if (custom) b.style.setProperty("--swatch", customAccent(appSettings.accent)[light ? 1 : 0]);
  const input = document.createElement("input");
  input.type = "color";
  input.value = custom ? appSettings.accent : "#ffcf3f";
  // While the color window is open: show it straight away. When it's picked: save it.
  input.addEventListener("input", () => applyTheme(appSettings.theme, input.value));
  input.addEventListener("change", () => changeSettings({ accent: input.value.toLowerCase() }));
  b.append(input);
  return b;
}

// ---- your own background picture
function drawPageBg() {
  const url = loadPref("pageBg");
  const on = typeof url === "string" && url !== "";
  const fade = $("setMini") && !$("settingsModal").hidden && setMotionOk() ? [fadeOld($("setMini").firstElementChild), fadeOld($("pageBgSample"))] : [];
  $("pageBgTitle").textContent = on ? "Your picture" : "The normal background";
  $("pageBgPick").textContent = on ? "Change" : "Choose picture";
  $("pageBgClear").hidden = !on;
  $("pageBgSample").style.backgroundImage = on ? `url("${url}")` : "";
  $("pageBgSample").classList.toggle("empty", !on);
  if ($("setMini")) $("setMini").firstElementChild.style.backgroundImage = on ? `url("${url}")` : "";  // the preview shows your picture
  fade.forEach((f) => f());
  if ($("setUndo")) drawLookUndo();
}
function setPageBg(url) {
  savePref("pageBg", url);
  applyPageBg(url);
  drawPageBg();
}
$("pageBgPick").addEventListener("click", () => $("pageBgFile").click());
$("pageBgClear").addEventListener("click", () => setPageBg(""));
$("pageBgFile").addEventListener("change", async () => {
  const file = $("pageBgFile").files[0];
  $("pageBgFile").value = "";
  if (!file) return;
  $("pageBgError").hidden = true;
  $("pageBgPick").disabled = true;
  const res = await fetch("/api/boards-background", { method: "POST", body: file, headers: { "X-Team": "0" } })
    .then((r) => r.json()).catch(() => ({ ok: false, error: "That didn't work. Try again." }));
  $("pageBgPick").disabled = false;
  if (res.ok && res.bg && res.bg.startsWith("pic:/board-bg/")) setPageBg(res.bg.slice(4));
  else { $("pageBgError").textContent = res.error || "That didn't work. Try again."; $("pageBgError").hidden = false; }
});

// From the app's state, every refresh. Only redraws when something changed.
let settingsSeen = "";
function syncSettings(s) {
  const sig = [s.hardware, s.theme, s.accent, s.zoom, s.nativeZoom, s.saveMode, s.folder].join(" ");
  if (sig === settingsSeen) return;
  settingsSeen = sig;
  appSettings = { hardware: s.hardware !== false, theme: shownTheme(s.theme), accent: s.accent, zoom: s.zoom || 1,
    saveMode: s.saveMode || "ask", folder: s.folder, folderName: s.folderName };
  // At the top: where things go.
  const asks = appSettings.saveMode !== "folder";
  setChildren($("whereText"), (asks ? [document.createTextNode("Asks where to save")]
    : [document.createTextNode("Saving to "), Object.assign(document.createElement("strong"), { textContent: s.folderName, title: s.folder })]));
  applyTheme(s.theme, s.accent);
  applyZoom(appSettings.zoom, !!s.nativeZoom);
  if (!$("settingsModal").hidden) drawSettings();
  if (typeof drawWave === "function" && !$("trimModal").hidden) drawWave();  // the waveform's colors
}

async function changeSettings(changes) {
  appSettings = { ...appSettings, ...changes };
  const fade = lookFade(changes);
  applyTheme(appSettings.theme, appSettings.accent);  // straight away; the app saves it
  fade();
  if (!nativeZoom) applyZoom(appSettings.zoom, false);
  drawSettings();
  const s = await api("/api/settings", changes).catch(() => null);
  if (s) syncSettings(s);
}

// (3.22) One soft pill slides to the picked page in the list on the left.
const setxPill = Object.assign(document.createElement("i"), { className: "set-pill", ariaHidden: "true" });
$("setNav").prepend(setxPill);
function setxMovePill(slide) {
  const on = $("setNav").querySelector("button.active");
  setxPill.hidden = !on;
  if (!on || !on.offsetHeight) return; // (the window is closed: placed when it opens)
  setxPill.classList.toggle("slide", !!slide);
  setxPill.style.transform = `translateY(${on.offsetTop}px)`;
  setxPill.style.height = on.offsetHeight + "px";
}
new ResizeObserver(() => setxMovePill(false)).observe($("setNav"));

// The pages on the left of the Settings window.
function showSettingsPage(page) {
  // (3.0) Notifications and Performance are part of General now; old saved pages land there.
  if (page === "notes" || page === "speed") page = "general";
  if (!document.querySelector(`#setNav button[data-set="${page}"]`)) page = "general";
  // (3.22) The new page comes in from the side of the list you moved to, and starts at its top.
  const navs = [...document.querySelectorAll("#setNav button")];
  const was = navs.findIndex((b) => b.classList.contains("active"));
  const now = navs.findIndex((b) => b.dataset.set === page);
  const main = document.querySelector("#settingsModal .set-main");
  if (was !== now) { main.dataset.dir = now < was ? "up" : "down"; main.scrollTop = 0; }
  navs.forEach((b) => b.classList.toggle("active", b.dataset.set === page));
  const before = $("settingsModal").hidden ? null : $("settingsDialog").getBoundingClientRect();
  $("settingsDialog").dataset.page = page;
  setMorph(before);  // (3.25) the preview on the right only shows for Appearance
  document.querySelectorAll(".set-page").forEach((p) => { p.hidden = p.dataset.set !== page; });
  setxMovePill(true);
  if (page === "general") drawNoteSettings();
  if (page === "trash" && typeof loadTrash === "function") loadTrash();
  if (page === "sound" || page === "voice") listSoundDevices();
  if (page === "voice") { if (!micMon) micMonStart(); }
  else { stopMicTest(); micMonStop(); }
}
document.querySelectorAll("#setNav button").forEach((b) => b.addEventListener("click", () => {
  showSettingsPage(b.dataset.set);
  savePref("settingsPage", b.dataset.set);
}));

// Settings > Notifications: desktop notifications on or off (the only choice, for now).
function drawNoteSettings() {
  if (typeof noteOn === "function") $("setNoteWindows").checked = noteOn("windows");
}
$("setNoteWindows").addEventListener("change", () => noteSetOn("windows", $("setNoteWindows").checked));

function openSettings(part) {
  lookWas = lookNow();
  drawSettings();
  showSettingsPage(part === "save" || part === "notes" ? "general" : part === "trash" ? "trash" : loadPref("settingsPage") || "general");
  $("settingsModal").hidden = false;
  setxMovePill(false);
  $("setSaveBlock").classList.toggle("glow", part === "save");
  if (part === "save") setTimeout(() => $("setSaveBlock").classList.remove("glow"), 1600);
  if (part === "notes") {  // (from the bell) Notifications sit at the bottom of General now: show them
    const group = $("setNoteWindows").closest(".set-group");
    requestAnimationFrame(() => group.scrollIntoView({ block: "center" }));
    group.classList.add("glow");
    setTimeout(() => group.classList.remove("glow"), 1600);
  }
}
// Closing: the mic lets go at once. (motion.js plays the closing animation when .hidden is set.)
function closeSettings() {
  if ($("settingsModal").hidden) return;
  stopMicTest(); micMonStop(); setFindClear();
  $("settingsModal").hidden = true;
}

$("settingsOpen").addEventListener("click", () => openSettings());
document.querySelectorAll('input[name="saveMode"]').forEach((r) => r.addEventListener("change", () => {
  if (r.checked) changeSettings({ saveMode: r.value });
}));
$("setFolderChange").addEventListener("click", async () => {
  const s = await api("/api/pick-folder", {}).catch(() => null);
  if (!s || !s.picked) return;
  await changeSettings({ saveMode: "folder" });
});
$("settingsClose").addEventListener("click", closeSettings);
$("settingsModal").addEventListener("click", (e) => { if (e.target === $("settingsModal")) closeSettings(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("settingsModal").hidden) closeSettings(); });
$("setChatSound").addEventListener("change", () => {
  savePref("chatSound", $("setChatSound").checked);
  if ($("setChatSound").checked && typeof chatDing === "function") chatDing();  // what it sounds like
});
$("setCallSounds").addEventListener("change", () => {
  savePref("callSounds", $("setCallSounds").checked);
  if ($("setCallSounds").checked) callSound("join");  // what they sound like
});
$("setMicHear").addEventListener("change", () => callSetHearSelf($("setMicHear").checked));
$("setHardware").addEventListener("change", () => changeSettings({ hardware: $("setHardware").checked }));
document.querySelectorAll("#themePicks button").forEach((b) => b.addEventListener("click", () => changeSettings({ theme: b.dataset.theme })));

// ---- Size: the buttons in Settings, Ctrl and scroll, Ctrl and + / - / 0

function drawSize() {
  const zoom = appSettings.zoom;
  const size = Math.round(zoom * 100) + "%";
  if ($("sizeValue").textContent !== size && $("sizeValue").textContent && setMotionOk()) {
    $("sizeValue").animate([{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
  $("sizeValue").textContent = size;
  setChildren($("sizeTrack"), ZOOMS.map((z) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "size-dot" + (Math.abs(z - zoom) < 0.01 ? " active" : "") + (z === 1 ? " normal" : "");
    b.title = Math.round(z * 100) + "%" + (z === 1 ? " (normal)" : "");
    b.addEventListener("click", () => changeSettings({ zoom: z }));
    return b;
  }));
  $("sizeDown").disabled = zoom <= ZOOMS[0];
  $("sizeUp").disabled = zoom >= ZOOMS[ZOOMS.length - 1];
}

function stepZoom(direction) {
  const now = appSettings.zoom;
  const next = direction > 0 ? ZOOMS.find((z) => z > now + 0.01) : [...ZOOMS].reverse().find((z) => z < now - 0.01);
  if (next) changeSettings({ zoom: next });
}

$("sizeDown").addEventListener("click", () => stepZoom(-1));
$("sizeUp").addEventListener("click", () => stepZoom(1));
let wheelZoomAt = 0;
window.addEventListener("wheel", (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  if (Date.now() - wheelZoomAt < 120) return; // one step per flick of the wheel
  wheelZoomAt = Date.now();
  stepZoom(e.deltaY < 0 ? 1 : -1);
}, { passive: false });
window.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey) return;
  if (e.key === "+" || e.key === "=") { e.preventDefault(); stepZoom(1); }
  else if (e.key === "-" || e.key === "_") { e.preventDefault(); stepZoom(-1); }
  else if (e.key === "0") { e.preventDefault(); changeSettings({ zoom: 1 }); }
});

// ---- the refresh button at the top (and F5): loads the page you're on again

async function refreshPage() {
  const button = $("refreshButton");
  button.classList.remove("spin");
  void button.offsetWidth; // so the spin plays again
  button.classList.add("spin");
  const tab = (document.querySelector("#tabs button.active") || {}).dataset?.tab;  // (a place's button carries the page that's open)
  const work = [refresh(), loadAccount()];
  if (!$("homeTab").hidden) work.push(loadHome());
  if (!$("statsTab").hidden) work.push(loadStats());
  if (tab === "sfx" && sfxUser()) { sfxLastLoad = 0; work.push(loadSfx()); }
  if (tab === "history") work.push(loadHistory());
  if (!$("accountTab").hidden && typeof openAccount === "function") openAccount();
  if (typeof loadChat === "function") work.push(loadChat());
  // (3.12.3) The other pages load again too (F5 used to do nothing on most of them): the same thing
  // that happens when you open the page.
  const page = loadPref("tab");
  if (page && $(page + "Tab") && !$(page + "Tab").hidden) {
    const hooks = { docs: "docsTabChanged", boards: "boardsTabChanged", projects: "pjTabChanged", games: "gamesTabChanged", povs: "povsTabChanged",
      clips: "clipsTabChanged", channel: "channelTabChanged", comments: "commentsTabChanged", copyright: "openCopyright", remote: "remoteTabChanged",
      live: "liveTabChanged", lvboard: "liveTabChanged", lvalerts: "liveTabChanged", lvinput: "liveTabChanged", lvstats: "liveTabChanged", lvtwitch: "liveTabChanged",
      audio: "audioTabChanged", auobs: "audioTabChanged", audev: "audioTabChanged", servers: "serversTabChanged", storage: "stRefreshNow" };
    const fn = hooks[page] && window[hooks[page]];
    if (typeof fn === "function") { try { work.push(Promise.resolve(fn(page))); } catch (e) { /* the page draws again next time */ } }
  }
  await Promise.allSettled(work);
}
$("refreshButton").addEventListener("click", refreshPage);
window.addEventListener("keydown", (e) => {
  if (e.key === "F5" || (e.ctrlKey && !e.altKey && (e.key === "r" || e.key === "R"))) {
    e.preventDefault();  // not the whole window: that would lose what you were doing
    refreshPage();
  }
});

// The question mark at the top: the tour and What's new.
const helpPop = $("helpPop");
smoothHidden(helpPop);
$("helpButton").addEventListener("click", (e) => { e.stopPropagation(); helpPop.hidden = !helpPop.hidden; });
helpPop.addEventListener("click", () => { helpPop.hidden = true; });
document.addEventListener("click", (e) => { if (!helpPop.hidden && !helpPop.contains(e.target)) helpPop.hidden = true; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !helpPop.hidden) helpPop.hidden = true; });

// ---- Settings > Sound: speakers, microphone, call sound quality and noise suppression. The same choices calls use
// (saved as callSpeaker, callMic, callBitrate, callMusic and callNoise), so picking one here changes it in calls too.
// (NOISE_NAMES and NOISE_NOTES live in call.js)
let soundDevices = [];
let soundAsked = false;

async function listSoundDevices() {
  try { soundDevices = await navigator.mediaDevices.enumerateDevices(); } catch { soundDevices = []; }
  // Windows only tells the names once the app may use the microphone (it always may, in VaultHub's own window).
  if (!soundAsked && soundDevices.length && soundDevices.every((d) => !d.label)) {
    soundAsked = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      soundDevices = await navigator.mediaDevices.enumerateDevices();
    } catch { /* no microphone, or not allowed: the lists just say "Microphone 1" */ }
  }
  if (typeof callMatchDevices === "function") callMatchDevices(soundDevices);  // (3.0) your saved picks, found again
  drawSoundSettings();
}

function fillDeviceSelect(sel, kind, pref, label) {
  const list = soundDevices.filter((d) => d.kind === kind && d.deviceId !== "default" && d.deviceId !== "communications");
  const opts = [new Option("Windows default", "")];
  list.forEach((d, i) => opts.push(new Option(d.label || `${label} ${i + 1}`, d.deviceId)));
  const key = opts.map((o) => o.value + o.text).join("|");
  if (sel.dataset.key !== key) { sel.replaceChildren(...opts); sel.dataset.key = key; }
  const want = loadPref(pref) || "";
  sel.value = want;
  if (sel.value !== want) sel.value = ""; // that device is unplugged: Windows default for now
}

function drawSoundSettings() {
  if (!$("setSpeaker")) return;
  fillDeviceSelect($("setSpeaker"), "audiooutput", "callSpeaker", "Speakers");
  fillDeviceSelect($("setMic"), "audioinput", "callMic", "Microphone");
  $("setMicHear").checked = callHearSelfOn();
  const kbps = callBitrate(), music = callMusicOn();
  setChildren($("setAudio"), AUDIO_RATES.map((v) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: String(v), title: v + " kbps" });
    b.classList.toggle("active", v === kbps);
    b.addEventListener("click", () => callSetBitrate(v));
    return b;
  }));
  $("setAudioNote").textContent = callBitrateNote(kbps);
  setChildren($("setMusic"), ["off", "on"].map((v) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: v === "on" ? "On" : "Off" });
    b.classList.toggle("active", (v === "on") === music);
    b.addEventListener("click", async () => { await callSetMusic(v === "on"); micRestart(); });
    return b;
  }));
  $("setMusicNote").textContent = AUDIO_MUSIC_NOTES[music ? "on" : "off"];
  const noise = callNoiseUsed();
  // (3.25) Three choices here; Max and DeepFilter sit under More call options (one of them joins these while it's picked).
  const noiseButton = (level) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: NOISE_NAMES[level] });
    b.classList.toggle("active", level === noise);
    b.disabled = music;
    b.addEventListener("click", () => { callSetNoise(level); micRestart(); });
    return b;
  };
  const extra = NOISE_LEVELS.slice(3);
  const noiseCount = $("setNoise").children.length;
  setChildren($("setNoise"), NOISE_LEVELS.filter((l) => !extra.includes(l) || l === noise).map(noiseButton));
  if (noiseCount === 3 && $("setNoise").children.length === 4 && setMotionOk())
    $("setNoise").lastElementChild.animate([{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: SET_EASE });
  setChildren($("setNoiseMore"), extra.map(noiseButton));
  // (3.0) Sound quality and Music mode sit behind "More call options"; open when one isn't the normal choice.
  if (!setMoreTouched) setMoreOpen(music || kbps !== 128);
  // (3.25) Push to talk: a switch like everything else, and the key next to it.
  const ptt = callPtt();
  $("setPttOn").checked = !!ptt.on;
  const key = Object.assign(document.createElement("button"), { type: "button", className: "ghost-button set-button ptt-key",
    textContent: callPttPicking ? "Press a key..." : ptt.name, title: "Click, then press the key you want" });
  key.classList.toggle("picking", !!callPttPicking);
  key.addEventListener("click", (e) => { e.stopPropagation(); callPttPick((k) => callPttSet({ ...k, on: true })); });
  $("setPtt").replaceChildren(key);
  $("setPttNote").textContent = "Works in games and with mouse side buttons.";
  $("setNoiseNote").textContent = music ? AUDIO_MUSIC_NOISE : noise === "strong" ? "Best for most people. Takes away keyboard clicks, fans and background noise." : NOISE_NOTES[noise];
}

$("setPttOn").addEventListener("change", () => callPttSet({ on: $("setPttOn").checked }));
$("setSpeaker").addEventListener("change", () => callUseSpeaker($("setSpeaker").value));
$("setMic").addEventListener("change", () => { callUseMic($("setMic").value); micRestart(); });
navigator.mediaDevices && navigator.mediaDevices.addEventListener("devicechange", () => {
  if (!$("settingsModal").hidden) listSoundDevices();
});

// A short two-note sound from the picked speakers.
let speakerTestCtx = null;
$("setSpeakerTest").addEventListener("click", () => {
  try {
    speakerTestCtx = speakerTestCtx || appSinkCtx(new AudioContext());
    const ctx = speakerTestCtx, now = ctx.currentTime;
    [[523, 0], [659, 0.16], [784, 0.32]].forEach(([freq, at]) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.25 * volumeLevel() / 0.36), now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.4);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.45);
    });
  } catch { /* no sound card */ }
});

// (3.25) Voice & calls listens to your microphone the whole time the page is open: the panel on the right shows
// it moving (no sound). "Test it" turns on hearing yourself (after noise suppression, like friends hear you
// in a call) on the same microphone. Leaving the page or closing Settings lets go of the microphone.
const MIC_BARS = 32;
let micMon = null;     // {test, hear}: the microphone while Voice & calls is open
let micTest = false;   // hearing yourself
let micPeaks = [], micPeakAt = 0, micLoud = [];
function micLevel(v) {
  $("setMicLevel").style.transform = `scaleX(${v})`;
  const now = performance.now();
  if (now - micPeakAt < 50) { micPeaks[micPeaks.length - 1] = Math.max(micPeaks[micPeaks.length - 1] || 0, v); }
  else { micPeakAt = now; micPeaks.push(v); if (micPeaks.length > MIC_BARS) micPeaks.shift(); drawMicBars(); }
  micLoud.push([now, v]);
  while (micLoud.length && now - micLoud[0][0] > 1500) micLoud.shift();
}
function drawMicBars() {
  const bars = $("setMeter").children;
  for (let i = 0; i < MIC_BARS; i++) {
    const v = micPeaks[i - (MIC_BARS - micPeaks.length)] || 0;
    bars[i].style.transform = `scaleY(${Math.max(0.06, Math.round(v * 100) / 100)})`;
    bars[i].classList.toggle("on", v > 0.06);
    bars[i].classList.toggle("hot", v > 0.92);
  }
  const top = micLoud.reduce((m, x) => Math.max(m, x[1]), 0);
  $("setMeterNote").textContent = !micMon || !micMon.test ? $("setMeterNote").textContent
    : top > 0.95 ? "A bit loud. Move back from the mic or turn it down."
    : top > 0.12 ? "Sounds good. This is how loud friends hear you."
    : "Say something. The bars move when your mic hears you.";
}
async function micMonStart(keep) {
  micMonStop(keep);
  const mine = micMon = { hear: micTest };
  if (!keep) { micPeaks = []; micLoud = []; $("setMeterNote").textContent = "Starting your microphone..."; }
  try {
    const test = await micMonitorStart({ hear: false, onLevel: micLevel });
    if (micMon !== mine) return test.stop();
    mine.test = test;
    if (micTest) test.setHear(true);
    drawMicBars();
  } catch {
    if (micMon !== mine) return;
    micMon = null;
    $("setMeterNote").textContent = "Couldn't use that microphone. Is it plugged in?";
    if (micTest) { $("setMicNote").hidden = false; $("setMicNote").textContent = "Couldn't use that microphone. Is it plugged in?"; }
  }
}
function micMonStop(keep) {
  if (micMon && micMon.test) micMon.test.stop();
  micMon = null;
  if (keep) return;  // (a quick restart: the bars stay put instead of dropping to nothing)
  micPeaks = []; micLoud = [];
  if ($("setMeter").children.length) drawMicBars();
  $("setMicLevel").style.transform = "scaleX(0)";
}
// A new microphone or noise setting: listen again, the same way.
function micRestart() { if (micMon) micMonStart(true); }
function startMicTest() {
  micTest = true;
  $("setMicTest").textContent = "Stop";
  $("setHearBtn").textContent = "Stop hearing myself";
  $("setMicMeter").hidden = false;
  $("setMicNote").hidden = false;
  $("setMicNote").textContent = "Say something. You'll hear yourself the way friends hear you. Use headphones, or it may echo.";
  if (micMon && micMon.test) micMon.test.setHear(true);
  else micMonStart();
}
function stopMicTest() {
  micTest = false;
  $("setMicTest").textContent = "Test it";
  $("setHearBtn").textContent = "Hear myself";
  $("setMicMeter").hidden = true;
  $("setMicNote").hidden = true;
  if (micMon && micMon.test) micMon.test.setHear(false);
}
$("setMeter").replaceChildren(...Array.from({ length: MIC_BARS }, () => document.createElement("i")));
$("setMicTest").addEventListener("click", () => (micTest ? stopMicTest() : startMicTest()));
$("setHearBtn").addEventListener("click", () => (micTest ? stopMicTest() : startMicTest()));

// "More call options": the call sound quality and Music mode, folded away unless you open them.
let setMoreTouched = false;
function setMoreOpen(open) {
  const box = $("setMoreBox");
  if (!open && !box.hidden && setMotionOk()) {  // (3.25) folds away instead of vanishing
    box.classList.add("closing");
    setTimeout(() => { if (box.classList.contains("closing")) { box.hidden = true; box.classList.remove("closing"); } }, 180);
  } else { box.classList.remove("closing"); box.hidden = !open; }
  $("setMore").setAttribute("aria-expanded", String(open));
  $("setMore").firstElementChild.textContent = open ? "Fewer call options" : "More call options";
}
$("setMore").addEventListener("click", () => { setMoreTouched = true; setMoreOpen($("setMoreBox").hidden); });


// ---- (3.25) Find a setting: type a few letters, pick a row, and Settings jumps there and makes it glow.
const SET_FIND_WORDS = {  // other words people use for a row (by its title)
  "Theme": "dark light mode look", "Color": "accent colour", "Text and buttons": "size zoom bigger smaller scale",
  "Moving sand": "dunes animation background still motion", "Microphone": "mic input", "Push to talk": "ptt key hold",
  "Noise suppression": "noise background fan keyboard", "Speakers or headphones": "output audio device",
  "Volume": "loud quiet sound", "Use my graphics card": "gpu hardware performance speed glitch",
  "Desktop notifications": "notify pop-up popup alerts", "Update automatically": "update version",
  "Check for updates": "version new about", "What's new": "changes news version notes",
  "Get the phone app": "iphone mobile qr", "Take the tour again": "help guide tutorial",
  "Screenshot key": "snip hotkey shortcut", "Hear myself during calls": "hear my own microphone monitor echo",
  "Extra noise suppression": "max deepfilter ai", "Ask me every time": "folder download save", "New messages": "ding chat sound",
};
let setFindHits = [], setFindAt = 0;
function setFindRows() {
  const rows = [];
  document.querySelectorAll("#settingsModal .set-page").forEach((page) => {
    const pageName = page.querySelector(".set-title").textContent;
    const navBtn = document.querySelector(`#setNav button[data-set="${page.dataset.set}"]`);
    let label = "";
    for (const el of page.querySelectorAll(".set-label, .set-row")) {
      if (el.classList.contains("set-label")) { label = el.textContent; continue; }
      const b = el.querySelector(".set-text b");
      if (!b || el.hidden) continue;
      const title = b.textContent.trim();
      const small = (el.querySelector(".set-text small") || {}).textContent || "";
      rows.push({ el, page: page.dataset.set, pageName, title, where: label && label !== title ? pageName + " · " + label : pageName,
        icon: navBtn ? navBtn.querySelector("svg").outerHTML : "", words: [title, small, label, pageName, SET_FIND_WORDS[title] || ""].join(" ").toLowerCase() });
    }
  });
  return rows;
}
function setFindDraw() {
  const q = $("setFind").value.trim().toLowerCase();
  if (!q && $("setNav").classList.contains("finding") && setMotionOk()) {  // (3.25) the menu comes back in
    $("setNav").querySelectorAll(":scope > button").forEach((b, i) => b.animate(
      [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
      { duration: 320, delay: i * 22, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }));
  }
  $("setNav").classList.toggle("finding", !!q);
  $("setFindList").hidden = !q;
  if (!q) { setFindHits = []; setxMovePill(false); return; }
  const parts = q.split(/\s+/);
  setFindHits = setFindRows().map((r) => {
    const t = r.title.toLowerCase();
    if (!parts.every((p) => r.words.includes(p))) return null;
    return { ...r, score: (t.startsWith(q) ? 3 : t.includes(q) ? 2 : 1) };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 8);
  setFindAt = Math.min(setFindAt, Math.max(0, setFindHits.length - 1));
  if (!setFindHits.length) {
    $("setFindList").innerHTML = `<p class="set-find-none">Nothing called that. Try another word.</p>`;
    return;
  }
  $("setFindList").replaceChildren(...setFindHits.map((h, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "option");
    b.classList.toggle("active", i === setFindAt);
    b.innerHTML = h.icon + `<span><b></b><small></small></span>`;
    b.querySelector("b").textContent = h.title;
    b.querySelector("small").textContent = h.where;
    b.addEventListener("mousemove", () => { if (setFindAt !== i) { setFindAt = i; setFindDraw(); } });
    b.addEventListener("click", () => setFindGo(h));
    return b;
  }));
}
function setFindGo(h) {
  if (!h) return;
  setFindClear();
  if (h.el.closest(".set-more-box") && $("setMoreBox").hidden) { setMoreTouched = true; setMoreOpen(true); }
  showSettingsPage(h.page);
  savePref("settingsPage", h.page);
  requestAnimationFrame(() => {
    h.el.scrollIntoView({ block: "center", behavior: "smooth" });
    h.el.classList.remove("found");
    void h.el.offsetWidth;
    h.el.classList.add("found");
    setTimeout(() => h.el.classList.remove("found"), 1800);
  });
}
function setFindClear() {
  if (!$("setFind").value) return;
  $("setFind").value = "";
  setFindAt = 0;
  setFindDraw();
}
$("setFind").addEventListener("input", () => { setFindAt = 0; setFindDraw(); });
$("setFind").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!setFindHits.length) return;
    setFindAt = (setFindAt + (e.key === "ArrowDown" ? 1 : -1) + setFindHits.length) % setFindHits.length;
    setFindDraw();
  } else if (e.key === "Enter") { e.preventDefault(); setFindGo(setFindHits[setFindAt]); }
  else if (e.key === "Escape" && $("setFind").value) { e.stopPropagation(); setFindClear(); }
});
// Ctrl+F while Settings is open: straight to the box.
document.addEventListener("keydown", (e) => {
  if (!$("settingsModal").hidden && e.ctrlKey && !e.altKey && (e.key === "f" || e.key === "F")) {
    e.preventDefault();
    $("setFind").focus();
    $("setFind").select();
  }
}, true);


// ---- (3.25) Smooth motion in Settings. Everything moves with transform and opacity only, so the
// window never has to be laid out again while something moves. Off in flat mode and with reduced motion.
function setMotionOk() {
  return !document.documentElement.classList.contains("no-gpu") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}
const SET_EASE = "cubic-bezier(.32,.72,0,1)";

// The window is wider on the pages with a panel on the right. It takes its new size at once, then glides
// there from the old one: the card behind stretches, the menu and the page slide along with its edge.
function setMorph(before) {
  const d = $("settingsDialog");
  if (!before || !setMotionOk()) return;
  const after = d.getBoundingClientRect();
  if (!after.width || Math.abs(after.width - before.width) < 2) return;
  const dx = before.left - after.left;
  const opts = { duration: 480, easing: SET_EASE };
  d.classList.add("morph");
  const card = d.animate([{ transform: `scaleX(${before.width / after.width})` }, { transform: "none" }], { ...opts, pseudoElement: "::before" });
  d.querySelectorAll(":scope > .set-nav, :scope > .set-main").forEach((el) =>
    el.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], opts));
  if (before.width > after.width) {  // getting smaller: the close button rides the right edge back in
    const x = $("settingsClose"); if (x) x.animate([{ transform: `translateX(${before.right - after.right}px)` }, { transform: "none" }], opts);
  }
  card.finished.then(() => d.classList.remove("morph"), () => d.classList.remove("morph"));
}

// Segmented pickers: one pill slides to the picked part instead of the color jumping.
function segPlace(seg, glide) {
  const on = seg.querySelector(":scope > .active");
  if (!on) { seg.style.setProperty("--po", "0"); return; }
  if (!on.offsetWidth) return;  // (its page is closed: placed when it opens)
  seg.classList.toggle("glide", !!glide && seg.dataset.placed === "1" && setMotionOk());
  seg.style.setProperty("--px", on.offsetLeft + "px");
  seg.style.setProperty("--py", on.offsetTop + "px");
  seg.style.setProperty("--pw", on.offsetWidth + "px");
  seg.style.setProperty("--ph", on.offsetHeight + "px");
  seg.style.setProperty("--po", "1");
  seg.dataset.placed = "1";
}
{
  const segRo = new ResizeObserver((all) => all.forEach((e) => segPlace(e.target, false)));
  document.querySelectorAll("#settingsModal .set-seg:not(.size-seg)").forEach((seg) => {
    seg.classList.add("pilled");
    new MutationObserver((ms) => { if (ms.some((m) => m.type === "childList" || m.target !== seg)) requestAnimationFrame(() => segPlace(seg, true)); })
      .observe(seg, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    segRo.observe(seg);
    segPlace(seg, false);
  });
}

// ---- (3.25) Settings > About: the version, updates and what's new
let aboutDrawn = "";
function drawAbout(s) {
  $("setAboutVersion").textContent = "Version " + s.version;
  $("setAboutState").hidden = !s.appUpdate;
  $("setAboutState").textContent = s.appUpdate ? `Version ${s.appUpdate.version} is ready to install.` : "";
  if (aboutDrawn === s.version || typeof CHANGES === "undefined") return;
  aboutDrawn = s.version;
  const entry = CHANGES.find((c) => c.version === s.version);
  $("setNewsLabel").textContent = entry ? "New in this version" : "What's new";
  $("setNews").hidden = !entry;
  $("setNews").replaceChildren(...(entry ? entry.items.slice(0, 3) : []).map((text) => Object.assign(document.createElement("li"), { textContent: text })));
}
$("setNewsAll").addEventListener("click", () => showWhatsNew(CHANGES.slice(0, 3), ""));
$("setPhoneApp").addEventListener("click", () => openPhoneApp());
$("setTourAgain").addEventListener("click", () => { closeSettings(); openTour(); });
// What's new and the phone app open on top of Settings: Escape closes only them.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || $("settingsModal").hidden) return;
  const top = ["whatsNewModal", "phoneAppModal"].map($).find((m) => !m.hidden);
  if (top) { e.stopPropagation(); top.hidden = true; }
}, true);

// ---- (3.25) A new theme or color fades in. The old picture lies on top and fades away (opacity only), and the
// window's own colors ease over while it does.
function fadeOld(el, ms = 420) {
  const now = getComputedStyle(el), old = document.createElement("div");
  const was = now.backgroundImage;
  old.className = "set-old";
  Object.assign(old.style, { backgroundImage: was, backgroundColor: now.backgroundColor, backgroundSize: now.backgroundSize, backgroundPosition: now.backgroundPosition, backgroundRepeat: now.backgroundRepeat });
  return () => {
    if (getComputedStyle(el).backgroundImage === was) return;
    el.append(old);
    old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease", fill: "forwards" }).finished.finally(() => old.remove());
  };
}
let lookFadeTimer = 0;
function lookEase(ms) {
  const d = $("settingsDialog");
  d.style.setProperty("--theme-ease", ms + "ms");
  d.classList.add("theming");
  void d.offsetWidth;  // (the easing has to be on before the colors change)
  clearTimeout(lookFadeTimer);
  lookFadeTimer = setTimeout(() => d.classList.remove("theming"), ms + 60);
}
// The sun is rising or setting (dunes.js): the window takes on the new theme slowly. False when Settings isn't open.
function themeEase(apply) {
  if ($("settingsModal").hidden || !setMotionOk()) return false;
  const ms = 1100, dots = () => [...$("accentPicks").children], look = (el) => { const c = getComputedStyle(el); return { backgroundColor: c.backgroundColor, boxShadow: c.boxShadow }; };
  const olds = [$("setMini").firstElementChild, $("pageBgSample")].map((el) => fadeOld(el, ms)), was = dots().map(look);
  lookEase(ms);
  apply();
  drawSettings();
  olds.forEach((f) => f());
  dots().forEach((el, i) => { if (was[i]) el.animate([was[i], look(el)], { duration: ms, easing: "ease" }); });
  return true;
}
function lookFade(changes) {
  if (!("theme" in changes || "accent" in changes) || $("settingsModal").hidden || !setMotionOk()) return () => {};
  const view = document.querySelector(".vh-dunes-view");
  const olds = [view, $("setMini").firstElementChild, $("pageBgSample")].filter(Boolean).map(fadeOld);
  const newTheme = document.documentElement.dataset.theme !== appSettings.theme, sand = newTheme && view && view.querySelector("canvas");
  lookEase(400);
  return () => {
    // (dunes.js) The sun is coming up or going down behind the window: it changes the colors itself, partway.
    if (newTheme && document.documentElement.dataset.theme !== appSettings.theme) { $("settingsDialog").classList.remove("theming"); return; }
    olds.forEach((f) => f());
    // the moving sand needs a moment to load the new picture: the still one shows until then
    if (sand) sand.animate([{ opacity: 0 }, { opacity: 0, offset: .7 }, { opacity: 1 }], { duration: 1500 });
  };
}

// Words that change by themselves (what a choice does, the mic's hint, the update check) fade over.
["setMeterNote", "setMicNote", "setNoiseNote", "setAudioNote", "setMusicNote", "setVersionLine", "setAboutState", "setHearBtn", "pageBgTitle", "snipKeyNote", "snipFolder"].forEach((id) => {
  const el = $(id);
  let was = el.textContent;
  new MutationObserver(() => {
    if (el.textContent === was) return;
    was = el.textContent;
    if (was && el.offsetWidth && setMotionOk()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: "ease-out" });
  }).observe(el, { childList: true, characterData: true, subtree: true });
});

// The page behind keeps its dunes while the shared scene is up here with Settings, so nothing pops when it closes.
document.body.prepend(Object.assign(document.createElement("div"), { className: "vh-dunes-back", ariaHidden: "true" }));

// The sunrise changes the theme a moment after you pick it: the color dots follow then.
new MutationObserver(() => { if (!$("settingsModal").hidden) drawSettings(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
