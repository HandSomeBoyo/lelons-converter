// (3.7.0) The Audio page (side bar > Audio): a volume for every app (Mixer), OBS's sound sources (OBS), your
// mic's sound on stream (Mic), rules that change your sound for you (Smart rules) and your sound devices
// (Devices). The volume pop-up by the clock is audio-popup.js. See audiomix.py and obsctl.py.
// Uses $, api() from app.js, callToast() from callplus.js, lvVk(), lvKeyLabel(), lvSendHotkeys() from livecon.js.

const AU = { page: null, obs: null, mic: null, dev: null, tab: "", timer: 0, meter: 0, drag: "", catching: false, sig: {} };
const auIcon = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const AU_I = {
  on: auIcon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10"/>'),
  off: auIcon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  ear: auIcon('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.5"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.5"/>'),
  mic: auIcon('<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>'),
  game: auIcon('<rect x="2.5" y="7" width="19" height="10" rx="5"/><path d="M7 10.5v3M5.5 12h3"/><circle cx="15.5" cy="11" r=".9" fill="currentColor"/><circle cx="17.5" cy="13" r=".9" fill="currentColor"/>'),
  chat: auIcon('<path d="M4 5.5h16v10H9l-4 3.5v-3.5H4z"/>'),
  film: auIcon('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M8 4.5v15M16 4.5v15M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5"/>'),
  speaker: auIcon('<rect x="6" y="3.5" width="12" height="17" rx="2.5"/><circle cx="12" cy="14" r="3"/><circle cx="12" cy="7.5" r=".8" fill="currentColor"/>'),
  check: auIcon('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 2.4),
};
const auEsc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const auPct = (v) => Math.round((v || 0) * 100);
// Meters: the level Windows gives is linear; shown on a dB scale so quiet sounds still move it.
const auMeter = (lv) => (lv > 0 ? Math.max(0, Math.min(100, (1 + Math.log10(lv) / 3) * 100)) : 0);
const AU_TITLES = {
  audio: ["Audio.", "A volume for every app, without opening Windows settings."],
  auobs: ["Audio.", "What your viewers hear, straight from OBS."],
  aumic: ["Audio.", "Make your mic sound clean on stream."],
  aurules: ["Audio.", "Let VaultHub change your sound for you."],
  audev: ["Audio.", "Pick what you hear on and talk with, and swap with one key."],
};

function auFace(a, cls = "au-face") {
  if (a.icon) return `<span class="${cls}"><img src="${auEsc(a.icon)}" alt=""></span>`;
  const letter = a.key === "@master" ? AU_I.speaker : a.key === "system" ? AU_I.on : auEsc((a.name || "?").slice(0, 1).toUpperCase());
  return `<span class="${cls} letter">${letter}</span>`;
}

function auShell(tab) {
  const page = $(tab + "Tab");
  if (!page) return null;
  if (!page.querySelector(".au-body")) {
    const [h, em] = AU_TITLES[tab];
    page.insertAdjacentHTML("beforeend", `<div class="au-top"><h1 class="headline">${h}<br><em>${em}</em></h1><div class="au-side" id="${tab}Side"></div></div><div class="au-body" id="${tab}Body"></div>`);
  }
  return $(tab + "Body");
}

function audioTabChanged(tab) {
  clearInterval(AU.timer);
  clearInterval(AU.meter);
  AU.tab = ["audio", "auobs", "aumic", "aurules", "audev"].includes(tab) ? tab : "";
  if (!AU.tab) return;
  auShell(tab);
  const load = { audio: auLoadMixer, auobs: auLoadObs, aumic: auLoadMic, aurules: auLoadMixer, audev: auLoadDevices }[tab];
  load();
  AU.timer = setInterval(() => { if (!document.hidden && !AU.drag) load(); }, tab === "audev" ? 4000 : 2000);
  if (tab === "audio") AU.meter = setInterval(auMeters, 120);
}

// ---------------------------------------------------------------- Mixer

async function auLoadMixer() {
  const res = await api("/api/audio-page", {}).catch(() => null);
  if (!res || !res.ok) return;
  AU.page = res;
  if (AU.tab === "audio") auDrawMixer();
  if (AU.tab === "aurules") auDrawRules();
}

function auStrip(a) {
  const v = auPct(a.volume);
  return `<div class="au-strip${a.muted ? " muted" : ""}" data-key="${auEsc(a.key)}">
    ${auFace(a)}
    <b class="au-name" title="${auEsc(a.name)}">${auEsc(a.name)}</b>
    <small class="au-sub">${auEsc(a.sub || "")}</small>
    <div class="au-fader">
      <i class="au-lv"><i></i></i>
      <input type="range" min="0" max="100" value="${v}" aria-label="${auEsc(a.name)} volume" style="--v:${v}%">
      <i class="au-lv"><i></i></i>
    </div>
    <span class="au-val">${a.muted ? "Muted" : v + "%"}</span>
    <button type="button" class="au-mute${a.muted ? " on" : ""}" title="${a.muted ? "Unmute" : "Mute"}">${a.muted ? AU_I.off : AU_I.on}</button>
  </div>`;
}

function auDrawMixer() {
  const body = $("audioBody"), side = $("audioSide"), r = AU.page;
  if (!body || !r) return;
  const p = r.prefs;
  const sideHtml = `<div class="au-presets">${p.presets.map((x) => `<button type="button" class="au-chip${p.preset === x.id ? " on" : ""}" data-preset="${x.id}" title="${Object.keys(x.volumes).length ? "Use " + auEsc(x.name) : "Save your volumes as " + auEsc(x.name)}">${AU_I[x.icon] || ""}${auEsc(x.name)}</button>`).join("")}
    ${p.preset ? `<button type="button" class="au-chip ghost" id="auSavePreset" title="Save the volumes you have now into this preset">Save</button>` : ""}</div>`;
  if (AU.sig.side !== sideHtml) { AU.sig.side = sideHtml; side.innerHTML = sideHtml; }
  if (!r.windows) {
    body.innerHTML = `<div class="au-empty">The mixer works on Windows.</div>`;
    return;
  }
  const master = r.master ? { key: "@master", name: "Main", sub: r.device ? r.device.name : "", volume: r.master.volume, muted: r.master.muted } : null;
  const apps = r.apps.map((a) => ({ ...a, sub: a.own ? "VaultHub" : { music: "Music", browser: "Browser", call: "Calls", game: "Game", system: "Windows" }[a.kind] || "" }));
  const sig = JSON.stringify([master, apps.map((a) => [a.key, a.name, a.icon.length, a.muted, AU.drag === a.key ? 0 : auPct(a.volume)])]);
  if (AU.sig.mixer !== sig) {
    AU.sig.mixer = sig;
    body.innerHTML = `<div class="au-strips">${master ? auStrip(master) : ""}${apps.length ? apps.map(auStrip).join("") : `<div class="au-empty small">No app is playing sound right now. Apps show up here as soon as they make a sound.</div>`}</div>
      <div class="au-card au-pop">
        <div><b>Volume pop-up by the clock</b><small>Click VaultHub's icon by the clock for a slider for each app, like EarTrumpet. Closing the window keeps VaultHub running there.</small></div>
        <label class="au-sw"><input type="checkbox" id="auPopup"${p.popup ? " checked" : ""}><i></i></label>
        ${p.popup ? `<div class="au-sub-row"><span>Start with Windows</span><label class="au-sw"><input type="checkbox" id="auStartup"${p.startup ? " checked" : ""}><i></i></label></div>` : ""}
      </div>`;
  }
}

async function auMeters() {
  if (document.hidden || AU.tab !== "audio") return;
  const res = await api("/api/audio-levels", {}).catch(() => null);
  if (!res || !res.ok) return;
  document.querySelectorAll("#audioBody .au-strip").forEach((el) => {
    const lv = el.dataset.key === "@master" ? res.master : res.levels[el.dataset.key] || 0;
    const h = el.classList.contains("muted") ? 0 : auMeter(lv);
    el.querySelectorAll(".au-lv > i").forEach((m) => { m.style.height = h + "%"; });
  });
}

let auSendAt = 0, auSendTimer = 0;
function auSendVolume(key, v) {
  // (at most ~25 changes a second while you drag; the last one always goes)
  clearTimeout(auSendTimer);
  const go = () => { auSendAt = Date.now(); api(key === "@master" ? "/api/audio-master" : "/api/audio-app", key === "@master" ? { volume: v } : { key, volume: v }).catch(() => {}); };
  if (Date.now() - auSendAt > 40) go(); else auSendTimer = setTimeout(go, 40);
}

document.addEventListener("input", (e) => {
  const range = e.target.closest && e.target.closest("#audioBody .au-strip input[type=range]");
  if (!range) return;
  const strip = range.closest(".au-strip"), key = strip.dataset.key, v = +range.value;
  AU.drag = key;
  range.style.setProperty("--v", v + "%");
  strip.querySelector(".au-val").textContent = strip.classList.contains("muted") ? "Muted" : v + "%";
  auSendVolume(key, v / 100);
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.closest && t.closest("#audioBody .au-strip input[type=range]")) { setTimeout(() => { AU.drag = ""; }, 600); return; }
  if (t.id === "auPopup" || t.id === "auStartup") {
    const res = await api("/api/audio-prefs", { [t.id === "auPopup" ? "popup" : "startup"]: t.checked }).catch(() => null);
    if (res && res.ok && AU.page) { AU.page.prefs = res.prefs; AU.sig.mixer = ""; auDrawMixer(); }
    if (t.id === "auPopup" && t.checked && typeof callToast === "function") callToast("Click VaultHub's icon by the clock to change volumes");
  }
});

document.addEventListener("click", async (e) => {
  const t = e.target.closest && e.target.closest("button");
  if (!t) return;
  if (t.closest("#audioBody") && t.classList.contains("au-mute")) {
    const strip = t.closest(".au-strip"), key = strip.dataset.key, muted = !strip.classList.contains("muted");
    await api(key === "@master" ? "/api/audio-master" : "/api/audio-app", key === "@master" ? { muted } : { key, muted }).catch(() => {});
    AU.sig.mixer = "";
    return auLoadMixer();
  }
  if (t.dataset.preset && t.closest("#audioSide")) {
    const x = AU.page.prefs.presets.find((p) => p.id === t.dataset.preset);
    const empty = x && !Object.keys(x.volumes).length;
    const res = await api(empty ? "/api/audio-preset-save" : "/api/audio-preset-use", { id: t.dataset.preset }).catch(() => null);
    if (res && !res.ok && typeof callToast === "function") callToast(res.error);
    if (res && res.ok && typeof callToast === "function") callToast(empty ? `Saved your volumes as ${x.name}` : `${x.name} is on`);
    AU.sig = {};
    return auLoadMixer();
  }
  if (t.id === "auSavePreset") {
    const id = AU.page.prefs.preset, x = AU.page.prefs.presets.find((p) => p.id === id);
    const res = await api("/api/audio-preset-save", { id }).catch(() => null);
    if (res && res.ok && typeof callToast === "function") callToast(`Saved into ${x ? x.name : "the preset"}`);
    AU.sig = {};
    return auLoadMixer();
  }
});

// ---------------------------------------------------------------- OBS

async function auLoadObs() {
  const res = await api("/api/audio-obs", {}).catch(() => null);
  if (!res || !res.ok) return;
  AU.obs = res.obs;
  auDrawObs();
}

const auDb = (db) => (db == null ? "" : db <= -99 ? "-inf" : (db > 0 ? "+" : "") + db.toFixed(1) + " dB");
// The slider goes from -60 dB to +10 dB (like OBS's own, but with room to make a quiet source louder).
const auDbToSlider = (db) => Math.round(((Math.max(-60, Math.min(10, db == null ? 0 : db)) + 60) / 70) * 1000);
const auSliderToDb = (v) => (v <= 0 ? -100 : (v / 1000) * 70 - 60);

function auNotConnected(o) {
  return `<div class="au-empty"><b>VaultHub isn't talking to OBS.</b><br>${auEsc((o && o.error) || "Open OBS. VaultHub connects by itself.")}<br><small>OBS: Tools > WebSocket Server Settings > Enable. The port and password are in Live > Console > Set up.</small></div>`;
}

function auDrawObs() {
  const body = $("auobsBody"), o = AU.obs;
  if (!body) return;
  if (!o || !o.connected) {
    const html = auNotConnected(o);
    if (AU.sig.obs !== html) { AU.sig.obs = html; body.innerHTML = html; }
    return;
  }
  const clip = o.inputs.some((i) => i.level >= 0.99);
  const sig = JSON.stringify(o.inputs.map((i) => [i.name, i.muted, i.tracks, i.monitor, AU.drag === "obs:" + i.name ? 0 : i.db]));
  if (AU.sig.obs !== sig) {
    AU.sig.obs = sig;
    body.innerHTML = `<div class="au-card au-obs">${o.inputs.length ? o.inputs.map((i) => `<div class="au-row${i.muted ? " muted" : ""}" data-input="${auEsc(i.name)}">
        <div class="au-row-name"><b>${auEsc(i.name)}</b><small>${i.tracks && i.tracks.length ? "Tracks " + i.tracks.join(" ") : "No tracks"}</small></div>
        <div class="au-row-fader"><input type="range" min="0" max="1000" value="${auDbToSlider(i.db)}" style="--v:${auDbToSlider(i.db) / 10}%" aria-label="${auEsc(i.name)} volume"><i class="au-hlv"><i></i></i></div>
        <span class="au-val">${i.muted ? "Muted" : auDb(i.db)}</span>
        <div class="au-tracks" title="Which tracks it's on (your stream usually uses track 1)">${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="${(i.tracks || []).includes(n) ? "on" : ""}" data-track="${n}">${n}</button>`).join("")}</div>
        <button type="button" class="au-mute ear${i.monitor ? " on" : ""}" data-monitor="1" title="${i.monitor ? "You hear it too (monitoring is on)" : "Hear it in your headphones too"}">${AU_I.ear}</button>
        <button type="button" class="au-mute${i.muted ? " on" : ""}" data-obsmute="1" title="${i.muted ? "Unmute in OBS" : "Mute in OBS"}">${i.muted ? AU_I.off : AU_I.on}</button>
      </div>`).join("") : `<div class="au-empty small">OBS has no sound sources yet.</div>`}</div>
      <div class="au-note" id="auObsNote"></div>`;
  }
  o.inputs.forEach((i) => {
    const row = body.querySelector(`.au-row[data-input="${CSS.escape(i.name)}"] .au-hlv > i`);
    if (row) row.style.width = (i.muted ? 0 : auMeter(i.level)) + "%";
  });
  const note = $("auObsNote");
  if (note) note.textContent = clip ? "Something is clipping (too loud): turn it down a little." : "";
}

document.addEventListener("input", (e) => {
  const range = e.target.closest && e.target.closest("#auobsBody .au-row input[type=range]");
  if (!range) return;
  const row = range.closest(".au-row"), name = row.dataset.input, db = auSliderToDb(+range.value);
  AU.drag = "obs:" + name;
  range.style.setProperty("--v", +range.value / 10 + "%");
  row.querySelector(".au-val").textContent = row.classList.contains("muted") ? "Muted" : auDb(db);
  clearTimeout(auSendTimer);
  auSendTimer = setTimeout(() => api("/api/audio-obs-set", { input: name, db }).catch(() => {}), 50);
});
document.addEventListener("change", (e) => {
  if (e.target.closest && e.target.closest("#auobsBody .au-row input[type=range]")) setTimeout(() => { AU.drag = ""; }, 800);
});
document.addEventListener("click", async (e) => {
  const t = e.target.closest && e.target.closest("#auobsBody .au-row button");
  if (!t) return;
  const row = t.closest(".au-row"), name = row.dataset.input, i = AU.obs.inputs.find((x) => x.name === name);
  if (!i) return;
  const body = t.dataset.track ? { input: name, track: +t.dataset.track, on: !t.classList.contains("on") }
    : t.dataset.monitor ? { input: name, monitor: !i.monitor } : { input: name, muted: !i.muted };
  const res = await api("/api/audio-obs-set", body).catch(() => null);
  if (res && !res.ok && typeof callToast === "function") callToast(res.error);
  if (res && res.ok) { AU.obs = res.obs; AU.sig.obs = ""; auDrawObs(); }
});

// ---------------------------------------------------------------- Mic

const AU_FILTERS = [["VaultHub noise", "Noise suppression", "Takes out fans, keyboard and room noise"],
  ["VaultHub gate", "Noise gate", "Silent when you're not talking"],
  ["VaultHub compressor", "Compressor", "Evens out quiet and loud"],
  ["VaultHub limiter", "Limiter", "No more clipping when you shout"]];
const AU_EQ = [["natural", "Natural"], ["warm", "Radio warm"], ["bright", "Bright"], ["deep", "Deep"]];
const AU_EQ_VALUES = { natural: [0, 0, 0], warm: [3, -1, 2], bright: [-2, 0, 4], deep: [4, 0, -1] };

async function auLoadMic() {
  const res = await api("/api/audio-mic", {}).catch(() => null);
  const obs = await api("/api/audio-obs", {}).catch(() => null);
  if (obs && obs.ok) AU.obs = obs.obs;
  if (res && res.ok) AU.mic = res.mic;
  auDrawMic();
}

function auEqPreset(eq) {
  if (!eq) return "";
  const hit = Object.entries(AU_EQ_VALUES).find(([, v]) => v[0] === eq.low && v[1] === eq.mid && v[2] === eq.high);
  return hit ? hit[0] : "";
}

function auDrawMic() {
  const body = $("aumicBody"), m = AU.mic, o = AU.obs;
  if (!body) return;
  if (!o || !o.connected) {
    const html = auNotConnected(o);
    if (AU.sig.mic !== html) { AU.sig.mic = html; body.innerHTML = html; }
    return;
  }
  if (!m) return;
  const eq = m.eq || { on: false, low: 0, mid: 0, high: 0 }, preset = auEqPreset(m.eq);
  const sig = JSON.stringify([m.mic, m.sources, m.filters, m.eq, m.monitor, m.room, m.voice, AU.drag]);
  if (AU.sig.mic !== sig) {
    AU.sig.mic = sig;
    const band = (k, label) => `<div class="au-band"><b>${eq[k] > 0 ? "+" : ""}${eq[k].toFixed(0)} dB</b><input type="range" min="-10" max="10" step="1" value="${eq[k]}" data-band="${k}" style="--v:${(eq[k] + 10) * 5}%" aria-label="${label}"><small>${label}</small></div>`;
    body.innerHTML = `<div class="au-grid2">
      <div class="au-card">
        <div class="au-card-top"><div><b>Your mic in OBS</b><small>The source the filters go on</small></div>
          <select id="auMicPick">${(m.mic ? [] : ['<option value="">Pick your mic</option>']).concat(m.sources.map((n) => `<option${n === m.mic ? " selected" : ""}>${auEsc(n)}</option>`)).join("")}</select></div>
        <div class="au-hz"><span>Level</span><i class="au-hlv big" id="auMicLevel"><i></i></i></div>
        <div class="au-hz"><div><span>Hear myself</span><small>Your mic in your headphones, with the filters (like viewers hear it)</small></div><label class="au-sw"><input type="checkbox" id="auMonitor"${m.monitor ? " checked" : ""}${m.mic ? "" : " disabled"}><i></i></label></div>
        <div class="au-card-top" style="margin-top:14px"><div><b>EQ</b><small>Bass, middle and clarity</small></div><label class="au-sw"><input type="checkbox" id="auEqOn"${eq.on ? " checked" : ""}${m.mic ? "" : " disabled"}><i></i></label></div>
        <div class="au-bands${eq.on ? "" : " off"}">${band("low", "Bass")}${band("mid", "Middle")}${band("high", "Clarity")}</div>
        <div class="au-presets left">${AU_EQ.map(([id, name]) => `<button type="button" class="au-chip${preset === id && eq.on ? " on" : ""}" data-eq="${id}">${name}</button>`).join("")}</div>
      </div>
      <div class="au-card">
        <div class="au-card-top"><div><b>Clean up</b><small>OBS's own filters, named "VaultHub ..."</small></div></div>
        ${AU_FILTERS.map(([id, name, text]) => `<div class="au-hz"><div><span>${name}</span><small>${text}</small></div><label class="au-sw"><input type="checkbox" data-filter="${id}"${m.filters[id] ? " checked" : ""}${m.mic ? "" : " disabled"}><i></i></label></div>`).join("")}
        <div class="au-hz"><div><span>Your room</span></div><select id="auRoom">${[["quiet", "Quiet"], ["some", "Some noise"], ["noisy", "Noisy"]].map(([v, n]) => `<option value="${v}"${m.room === v ? " selected" : ""}>${n}</option>`).join("")}</select></div>
        <div class="au-hz"><div><span>Your voice</span></div><select id="auVoice">${[["quiet", "Quiet: louder please"], ["normal", "Normal"], ["loud", "Loud"]].map(([v, n]) => `<option value="${v}"${m.voice === v ? " selected" : ""}>${n}</option>`).join("")}</select></div>
      </div></div>`;
  }
  const lv = $("auMicLevel");
  if (lv) lv.firstElementChild.style.width = auMeter(m.level) + "%";
}

async function auMicSet(body) {
  const res = await api("/api/audio-mic-set", body).catch(() => null);
  if (res && !res.ok && typeof callToast === "function") callToast(res.error);
  if (res && res.ok) AU.mic = res.mic;
  AU.sig.mic = "";
  auDrawMic();
}

document.addEventListener("change", (e) => {
  const t = e.target;
  if (!t.closest || !t.closest("#aumicBody")) return;
  if (t.id === "auMicPick") return auMicSet({ mic: t.value });
  if (t.id === "auRoom") return auMicSet({ room: t.value });
  if (t.id === "auVoice") return auMicSet({ voice: t.value });
  if (t.id === "auMonitor") return auMicSet({ monitor: t.checked });
  if (t.id === "auEqOn") return auMicSet({ eq: { on: t.checked } });
  if (t.dataset.filter) return auMicSet({ filter: t.dataset.filter, on: t.checked });
  if (t.dataset.band) { setTimeout(() => { AU.drag = ""; }, 600); return auMicSet({ eq: { [t.dataset.band]: +t.value } }); }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (!t.closest || !t.closest("#aumicBody") || !t.dataset.band) return;
  AU.drag = "eq";
  t.style.setProperty("--v", (+t.value + 10) * 5 + "%");
  t.parentElement.querySelector("b").textContent = (+t.value > 0 ? "+" : "") + t.value + " dB";
});
document.addEventListener("click", (e) => {
  const t = e.target.closest && e.target.closest("#aumicBody button[data-eq]");
  if (t) auMicSet({ eq: { preset: t.dataset.eq, on: true } });
});

// ---------------------------------------------------------------- Smart rules

const AU_RULES = [
  ["duck", "When I talk", (p) => `Lower music and the browser to ${p.duckTo}% while you speak. (Windows shows VaultHub using your mic.)`, "duckTo", "Lower to"],
  ["call", "When someone talks in Discord", (p) => `Lower your game by ${p.callBy}% so you hear your friends`, "callBy", "Lower by"],
  ["game", "When a game opens", () => "Switch to your Gaming preset (save it on the Mixer first)"],
  ["live", "When I go live", () => "Mute Discord and the browser in OBS, so viewers never hear them"],
  ["unplug", "When headphones unplug", () => "Mute the speakers instead of blasting the room"],
  ["night", "Late at night", (p) => `After ${String(p.nightFrom).padStart(2, "0")}:00, the main volume is at most ${p.nightMax}%`, "nightMax", "At most"],
  ["safety", "When something is too loud", () => "Turn that app down for a moment (screamers, jumpscares)"],
];

function auDrawRules() {
  const body = $("aurulesBody"), r = AU.page;
  if (!body || !r) return;
  const p = r.prefs, today = r.today || { log: [], ducked: 0 };
  const sig = JSON.stringify([p.rules, p.duckTo, p.callBy, p.nightMax, today]);
  if (AU.sig.rules === sig) return;
  AU.sig.rules = sig;
  body.innerHTML = `<div class="au-grid2 wide">
    <div class="au-card">${AU_RULES.map(([id, name, text, k, label]) => `<div class="au-hz rule"><div><span>${name}</span><small>${auEsc(text(p))}</small>
        ${k && p.rules[id] ? `<div class="au-amount">${label} <select data-amount="${k}">${[5, 10, 15, 20, 30, 40, 50, 60, 70, 80].map((n) => `<option${p[k] === n ? " selected" : ""} value="${n}">${n}%</option>`).join("")}</select></div>` : ""}</div>
      <label class="au-sw"><input type="checkbox" data-rule="${id}"${p.rules[id] ? " checked" : ""}><i></i></label></div>`).join("")}</div>
    <div class="au-card"><b>Today</b>
      ${today.ducked ? `<div class="au-log"><span>Music lowered while you talked</span><small>${today.ducked} times</small></div>` : ""}
      ${today.log.length ? today.log.map((l) => `<div class="au-log"><span>${auEsc(l.text)}</span><small>${new Date(l.at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></div>`).join("") : today.ducked ? "" : `<small class="au-quiet">Nothing yet. What the rules do shows up here.</small>`}
    </div></div>`;
}

document.addEventListener("change", async (e) => {
  const t = e.target;
  if (!t.closest || !t.closest("#aurulesBody")) return;
  const body = t.dataset.rule ? { rules: { [t.dataset.rule]: t.checked } } : t.dataset.amount ? { [t.dataset.amount]: +t.value } : null;
  if (!body) return;
  const res = await api("/api/audio-prefs", body).catch(() => null);
  if (res && res.ok && AU.page) { AU.page.prefs = res.prefs; auDrawRules(); }
});

// ---------------------------------------------------------------- Devices

async function auLoadDevices() {
  const res = await api("/api/audio-devices", {}).catch(() => null);
  if (!res || !res.ok) return;
  AU.dev = res;
  auDrawDevices();
}

function auDrawDevices() {
  const body = $("audevBody"), d = AU.dev;
  if (!body || !d || AU.catching) return;
  const p = d.prefs, key = loadPref("auSwapKey") || {};
  const outs = d.devices.out, ins = d.devices.in;
  const pair = [p.swapA, p.swapB].filter((id) => outs.some((o) => o.id === id));
  const row = (x, mic) => `<div class="au-hz dev${x.default ? " on" : ""}"><div><span>${auEsc(x.name || x.full)}</span><small>${auEsc(x.detail || "")}</small></div>
      ${mic ? "" : `<label class="au-check" title="One of the two the swap key switches between"><input type="checkbox" data-swap="${auEsc(x.id)}"${pair.includes(x.id) ? " checked" : ""}><i>${AU_I.check}</i>Swap</label>`}
      ${x.default ? `<span class="au-tag">In use</span>` : `<button type="button" class="au-use" data-use="${auEsc(x.id)}"${mic ? ' data-mic="1"' : ""}>Use</button>`}</div>`;
  const sig = JSON.stringify([d, key]);
  if (AU.sig.dev === sig) return;
  AU.sig.dev = sig;
  body.innerHTML = !outs.length && !ins.length ? `<div class="au-empty">No sound devices found${AU.page && AU.page.windows === false ? " (this works on Windows)" : ""}.</div>` : `<div class="au-grid2">
    <div class="au-card"><div class="au-card-top"><div><b>Listen on</b><small>Speakers and headphones</small></div>
      <button type="button" class="au-key" id="auSwapKey" title="A key that switches between the two you ticked, even in a game">${key.vk ? "Swap: " + auEsc(lvKeyLabel(key)) : "Pick a swap key"}</button></div>
      ${outs.map((x) => row(x, false)).join("")}</div>
    <div class="au-card"><div class="au-card-top"><div><b>Talk with</b><small>Microphones</small></div></div>
      ${ins.map((x) => row(x, true)).join("")}
      <div class="au-hz"><div><span>Keep my mic picked</span><small>Stops Windows and games from switching your mic</small></div><label class="au-sw"><input type="checkbox" data-rule="keepmic"${p.rules.keepmic ? " checked" : ""}><i></i></label></div>
      <div class="au-hz"><div><span>Warn me if my mic goes quiet</span><small>When your mic sends no sound for 30 seconds while you're live</small></div><label class="au-sw"><input type="checkbox" data-rule="quietmic"${p.rules.quietmic ? " checked" : ""}><i></i></label></div>
    </div></div>`;
}

async function auSwapKey() {
  const res = await api("/api/audio-swap", {}).catch(() => null);
  if (res && !res.ok && typeof callToast === "function") callToast(res.error);
  if (res && res.ok && typeof callToast === "function" && !document.hidden) callToast(`Now on ${res.device.name || "the other device"}`);
  if (AU.tab === "audev") { AU.sig.dev = ""; auLoadDevices(); }
}

function auPickKey(btn) {
  AU.catching = true;
  btn.textContent = "Press a key... (Esc to cancel)";
  const done = () => { AU.catching = false; document.removeEventListener("keydown", grab, true); AU.sig.dev = ""; auDrawDevices(); };
  const grab = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return done();
    if (e.key === "Backspace" || e.key === "Delete") { savePref("auSwapKey", null); lvSendHotkeys(); return done(); }
    const vk = lvVk(e);
    if (!vk || ["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0);
    if (!mods && !(vk >= 0x70 && vk <= 0x7B) && !(vk >= 0x60 && vk <= 0x69)) { btn.textContent = "Hold Ctrl, Alt or Shift with it (or use an F-key)"; return; }
    savePref("auSwapKey", { vk, mods });
    lvSendHotkeys();
    done();
  };
  document.addEventListener("keydown", grab, true);
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest && e.target.closest("#audevBody button");
  if (!t) return;
  if (t.id === "auSwapKey") return auPickKey(t);
  if (t.dataset.use) {
    const res = await api("/api/audio-use-device", { id: t.dataset.use, mic: !!t.dataset.mic }).catch(() => null);
    if (res && !res.ok && typeof callToast === "function") callToast(res.error);
    AU.sig.dev = "";
    auLoadDevices();
  }
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (!t.closest || !t.closest("#audevBody")) return;
  let body = null;
  if (t.dataset.rule) body = { rules: { [t.dataset.rule]: t.checked } };
  if (t.dataset.swap) {
    const p = AU.dev.prefs;
    let pair = [p.swapA, p.swapB].filter((id) => id && id !== t.dataset.swap && AU.dev.devices.out.some((o) => o.id === id));
    if (t.checked) pair = [...pair.slice(-1), t.dataset.swap];
    body = { swapA: pair[0] || "", swapB: pair[1] || "" };
  }
  if (!body) return;
  if (t.dataset.rule === "keepmic" && t.checked) {
    const mic = AU.dev.devices.in.find((x) => x.default);
    if (mic) body.mic = mic.id;
  }
  const res = await api("/api/audio-prefs", body).catch(() => null);
  if (res && res.ok) { AU.dev.prefs = res.prefs; AU.sig.dev = ""; auDrawDevices(); }
});

if ((loadPref("auSwapKey") || {}).vk) setTimeout(() => { if (typeof lvSendHotkeys === "function") lvSendHotkeys(); }, 1500);
{
  const t = loadPref("tab");
  if (["audio", "auobs", "aumic", "aurules", "audev"].includes(t) && $(t + "Tab") && !$(t + "Tab").hidden) audioTabChanged(t);
}
