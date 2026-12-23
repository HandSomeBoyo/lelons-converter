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
  const light = appSettings.theme === "light";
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
  $("pageBgTitle").textContent = on ? "Your picture" : "The normal background";
  $("pageBgPick").textContent = on ? "Change" : "Choose picture";
  $("pageBgClear").hidden = !on;
  $("pageBgSample").style.backgroundImage = on ? `url("${url}")` : "";
  $("pageBgSample").classList.toggle("empty", !on);
  if ($("setMini")) $("setMini").firstElementChild.style.backgroundImage = on ? `url("${url}")` : "";  // the preview shows your picture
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
  appSettings = { hardware: s.hardware !== false, theme: s.theme, accent: s.accent, zoom: s.zoom || 1,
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
  applyTheme(appSettings.theme, appSettings.accent);  // straight away; the app saves it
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
  $("settingsDialog").dataset.page = page;  // (3.25) the preview on the right only shows for Appearance
  document.querySelectorAll(".set-page").forEach((p) => { p.hidden = p.dataset.set !== page; });
  setxMovePill(true);
  if (page === "general") drawNoteSettings();
  if (page === "trash" && typeof loadTrash === "function") loadTrash();
  if (page === "sound" || page === "voice") listSoundDevices();
  if (page !== "voice" && typeof stopMicTest === "function") stopMicTest();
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
function closeSettings() { $("settingsModal").hidden = true; stopMicTest(); }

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
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSettings(); });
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
  $("sizeValue").textContent = Math.round(zoom * 100) + "%";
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
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: v + " kbps" });
    b.classList.toggle("active", v === kbps);
    b.addEventListener("click", () => callSetBitrate(v));
    return b;
  }));
  $("setAudioNote").textContent = callBitrateNote(kbps);
  setChildren($("setMusic"), ["off", "on"].map((v) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: v === "on" ? "On" : "Off" });
    b.classList.toggle("active", (v === "on") === music);
    b.addEventListener("click", async () => { await callSetMusic(v === "on"); if (micTest) startMicTest(); });
    return b;
  }));
  $("setMusicNote").textContent = AUDIO_MUSIC_NOTES[music ? "on" : "off"];
  const noise = callNoiseUsed();
  setChildren($("setNoise"), NOISE_LEVELS.map((level) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: NOISE_NAMES[level] });
    b.classList.toggle("active", level === noise);
    b.disabled = music;
    b.addEventListener("click", () => { callSetNoise(level); if (micTest) startMicTest(); });
    return b;
  }));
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
  $("setPttNote").textContent = "Your mic is only on while you hold the key. Works in games and with mouse side buttons.";
  $("setNoiseNote").textContent = music ? AUDIO_MUSIC_NOISE : (noise === "strong" ? "Best for most people. " : "") + NOISE_NOTES[noise];
}

$("setPttOn").addEventListener("change", () => callPttSet({ on: $("setPttOn").checked }));
$("setSpeaker").addEventListener("change", () => callUseSpeaker($("setSpeaker").value));
$("setMic").addEventListener("change", () => { callUseMic($("setMic").value); if (micTest) startMicTest(); });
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

// The microphone test: you hear yourself (after noise suppression, like friends hear you in a call), and a
// bar moves with your voice. (micmonitor.js; it used to show only the bar, so it seemed like nothing happened.)
let micTest = null; // {test}
async function startMicTest() {
  stopMicTest();
  const mine = micTest = {};
  $("setMicTest").textContent = "Stop";
  $("setMicMeter").hidden = false;
  $("setMicNote").hidden = false;
  $("setMicNote").textContent = "Say something. You'll hear yourself the way friends hear you. Use headphones, or it may echo.";
  try {
    const test = await micMonitorStart({ hear: true, onLevel: (v) => { $("setMicLevel").style.width = v * 100 + "%"; } });
    if (micTest !== mine) return test.stop();
    mine.test = test;
  } catch {
    if (micTest !== mine) return;
    stopMicTest();
    $("setMicMeter").hidden = false;
    $("setMicNote").hidden = false;
    $("setMicNote").textContent = "Couldn't use that microphone. Is it plugged in?";
  }
}
function stopMicTest() {
  if (!micTest) return;
  if (micTest.test) micTest.test.stop();
  micTest = null;
  $("setMicTest").textContent = "Test it";
  $("setMicMeter").hidden = true;
  $("setMicNote").hidden = true;
  $("setMicLevel").style.width = "0";
}
$("setMicTest").addEventListener("click", () => (micTest ? stopMicTest() : startMicTest()));

// "More call options": the call sound quality and Music mode, folded away unless you open them.
let setMoreTouched = false;
function setMoreOpen(open) {
  $("setMoreBox").hidden = !open;
  $("setMore").setAttribute("aria-expanded", String(open));
  $("setMore").firstElementChild.textContent = open ? "Fewer call options" : "More call options";
}
$("setMore").addEventListener("click", () => { setMoreTouched = true; setMoreOpen($("setMoreBox").hidden); });
