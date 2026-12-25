// (3.7.0) The Audio page (side bar > Audio). (3.8.0) Mixer: one board like Voicemeeter, with your mics
// (inputs), your apps, and your speakers/headphones (outputs), each with a volume, mute and a shortcut; hide any
// of them and add them back; move an app to another output (A, B...); your own presets. OBS: only OBS's sound
// sources (see obsctl.py). Devices: pick what you hear on and talk with. The volume pop-up by the clock is audio-popup.js. See audiomix.py.
// Uses $, api() from app.js, callToast() from callplus.js, lvVk(), lvKeyLabel(), lvSendHotkeys() from livecon.js.

const AU = { page: null, obs: null, dev: null, tab: "", timer: 0, meter: 0, drag: "", catching: false, sig: {} };
const auIcon = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const AU_I = {
  on: auIcon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10"/>'),
  off: auIcon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  ear: auIcon('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.5"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.5"/>'),
  mic: auIcon('<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>'),
  micoff: auIcon('<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5M4 4l16 16"/>'),
  game: auIcon('<rect x="2.5" y="7" width="19" height="10" rx="5"/><path d="M7 10.5v3M5.5 12h3"/><circle cx="15.5" cy="11" r=".9" fill="currentColor"/><circle cx="17.5" cy="13" r=".9" fill="currentColor"/>'),
  chat: auIcon('<path d="M4 5.5h16v10H9l-4 3.5v-3.5H4z"/>'),
  film: auIcon('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M8 4.5v15M16 4.5v15M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5"/>'),
  music: auIcon('<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>'),
  moon: auIcon('<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>'),
  star: auIcon('<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>'),
  speaker: auIcon('<rect x="6" y="3.5" width="12" height="17" rx="2.5"/><circle cx="12" cy="14" r="3"/><circle cx="12" cy="7.5" r=".8" fill="currentColor"/>'),
  prev: auIcon('<path d="M18 6v12l-8.5-6zM6.5 6v12" fill="currentColor"/>', 1.6),
  play: auIcon('<path d="M7 5.5v13l10.5-6.5z" fill="currentColor"/>', 1.6),
  next: auIcon('<path d="M6 6v12l8.5-6zM17.5 6v12" fill="currentColor"/>', 1.6),
  key: auIcon('<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h1M10.5 10h1M14.5 10h1M8 14h8"/>', 2.2),
  check: auIcon('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 2.4),
};
AU_I.ear2 = AU_I.ear;
const AU_PRESET_ICONS = ["game", "chat", "film", "mic", "ear", "music", "moon", "star"];
const auEsc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const auPct = (v) => Math.round((v || 0) * 100);
// Meters: the level Windows gives is linear; shown on a dB scale so quiet sounds still move it.
const auMeter = (lv) => (lv > 0 ? Math.max(0, Math.min(100, (1 + Math.log10(lv) / 3) * 100)) : 0);
const AU_TITLES = {
  audio: ["Audio.", "Your mics, your apps and your speakers, all in one place."],
  auobs: ["Audio.", "What your viewers hear, straight from OBS."],
  audev: ["Audio.", "Pick what you hear on and talk with, and swap with one key."],
};
const AU_KIND = { music: "Music", browser: "Browser", call: "Calls", game: "Game", system: "Windows" };

function auFace(a, cls = "au-face") {
  if (a.icon && a.icon.startsWith("data:")) return `<span class="${cls}"><img src="${auEsc(a.icon)}" alt=""></span>`;
  const inner = a.svg ? AU_I[a.svg] : a.key === "system" ? AU_I.on : auEsc((a.name || "?").slice(0, 1).toUpperCase());
  return `<span class="${cls} letter">${inner}</span>`;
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
  const was = AU.tab;
  AU.tab = ["audio", "auobs", "audev"].includes(tab) ? tab : "";
  auClosePop();
  if (was === "audio" && AU.tab !== "audio") api("/api/audio-levels-stop", {}).catch(() => {});  // (lets the mics go)
  if (!AU.tab) return;
  auShell(tab);
  const load = { audio: auLoadMixer, auobs: auLoadObs, audev: auLoadDevices }[tab];
  load();
  AU.timer = setInterval(() => { if (!document.hidden && !AU.drag && !$("auPop")) load(); }, tab === "audev" ? 4000 : 2000);
  if (tab === "audio") AU.meter = setInterval(auMeters, 120);
}

// ---------------------------------------------------------------- shortcuts (any strip, any preset)
// Saved as {target: {vk, mods}}: an app key, "dev:" + a device id (mute / unmute), or "preset:" + an id (use it).
// They're window hotkeys 401 and up (livecon.js sends them with the others), so they work in a game too.

function auKeys() { const k = loadPref("auKeys"); return k && typeof k === "object" ? k : {}; }
function auKeyList() { return Object.entries(auKeys()).filter(([, k]) => k && k.vk).slice(0, 30); }
function auSetKey(target, key) {
  const all = auKeys();
  if (key) all[target] = key; else delete all[target];
  savePref("auKeys", all);
  if (typeof lvSendHotkeys === "function") lvSendHotkeys();
}
async function auHotkey(id) {
  const hit = auKeyList()[id - 401];
  if (!hit) return;
  const [target] = hit;
  if (target.startsWith("preset:")) {
    const res = await api("/api/audio-preset-use", { id: target.slice(7) }).catch(() => null);
    const x = res && res.ok && res.prefs.presets.find((p) => p.id === target.slice(7));
    if (typeof callToast === "function") callToast(x ? `${x.name} is on` : (res && res.error) || "That preset is gone");
  } else {
    const res = await api("/api/audio-toggle", { target }).catch(() => null);
    if (typeof callToast === "function") callToast(res && res.ok ? `${res.name} ${res.muted ? "muted" : "is on"}` : (res && res.error) || "Couldn't do that");
  }
  if (AU.tab === "audio") { AU.sig = {}; auLoadMixer(); }
}

function auCatchKey(btn, done) {
  AU.catching = true;
  const was = btn.textContent;
  btn.textContent = "Press a key...";
  btn.classList.add("catching");
  const end = (key) => { AU.catching = false; document.removeEventListener("keydown", grab, true); btn.classList.remove("catching"); if (key === undefined) btn.textContent = was; done(key); };
  const grab = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return end(undefined);
    if (e.key === "Backspace" || e.key === "Delete") return end(null);
    const vk = lvVk(e);
    if (!vk || ["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0);
    if (!mods && !(vk >= 0x70 && vk <= 0x7B) && !(vk >= 0x60 && vk <= 0x69)) { btn.textContent = "Add Ctrl, Alt or Shift"; return; }
    end({ vk, mods });
  };
  document.addEventListener("keydown", grab, true);
}

// ---------------------------------------------------------------- the little menus

function auClosePop() { const el = $("auPop"); if (el) el.remove(); }
function auOpenPop(anchor, html, align = "left") {
  auClosePop();
  const el = document.createElement("div");
  el.id = "auPop";
  el.className = "au-pop-menu";
  el.innerHTML = html;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  let x = align === "right" ? r.right - w : r.left, y = r.bottom + 8;
  if (y + h > innerHeight - 10) y = Math.max(10, r.top - h - 8);
  el.style.left = Math.max(10, Math.min(innerWidth - w - 10, x)) + "px";
  el.style.top = y + "px";
  return el;
}
document.addEventListener("mousedown", (e) => {
  const el = $("auPop");
  if (el && !el.contains(e.target) && !AU.catching) auClosePop();
}, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("auPop") && !AU.catching) auClosePop(); });

// ---------------------------------------------------------------- Mixer

async function auLoadMixer() {
  const res = await api("/api/audio-page", {}).catch(() => null);
  if (!res || !res.ok) return;
  AU.page = res;
  if (AU.tab === "audio") auDrawMixer();
}

// Everything on the board, as strips: {id (what the page calls it), kind "in" | "app" | "out", ...}
function auStrips() {
  const r = AU.page, hidden = new Set(r.prefs.hidden);
  const dev = (d, kind) => {
    const name = kind === "in" ? d.detail || d.name || d.full : d.name || d.full;
    const sub = kind === "in" ? (d.detail ? d.name : "") : d.detail;
    const svg = kind === "in" ? "mic" : /head(phone|set)|ørepl|hodetelef/i.test(d.name + d.full) ? "ear" : "speaker";
    return { id: "dev:" + d.id, dev: d.id, kind, name, sub, svg, volume: d.volume, muted: d.muted, isDefault: d.default };
  };
  const all = {
    in: r.inputs.map((d) => dev(d, "in")),
    app: r.apps.map((a) => ({ id: a.key, kind: "app", key: a.key, name: a.name, icon: a.icon, music: a.kind === "music", sub: a.own ? "VaultHub" : AU_KIND[a.kind] || "App", volume: a.volume, muted: a.muted, on: a.dev })),
    out: r.outputs.map((d) => dev(d, "out")),
  };
  // (your own names, and your own order: drag a strip by its icon)
  const names = r.prefs.names || {}, order = r.prefs.order || [];
  const rank = (x) => { const i = order.indexOf(x.id); return i < 0 ? 1e6 : i; };
  const shown = {}, gone = {};
  for (const k of ["in", "app", "out"]) {
    all[k].forEach((x, i) => { x.real = x.name; x.name = names[x.id] || x.name; x.n = i; });
    all[k].sort((a, b) => rank(a) - rank(b) || a.n - b.n);
    shown[k] = all[k].filter((x) => !hidden.has(x.id));
    gone[k] = all[k].filter((x) => hidden.has(x.id));
  }
  return { shown, gone };
}

function auStrip(x, letters) {
  const v = auPct(x.volume), key = auKeys()[x.id];
  const letter = x.kind === "out" ? letters[x.dev] : "";
  const ab = x.kind === "app" && Object.keys(letters).length > 1 && x.key !== "system"
    ? `<div class="au-ab">${Object.entries(letters).map(([id, l]) => `<button type="button" class="${x.on === id ? "on" : ""}" data-route="${auEsc(id)}" title="Play ${auEsc(x.name)} on ${l}">${l}</button>`).join("")}</div>` : "";
  const muteIcon = x.kind === "in" ? (x.muted ? AU_I.micoff : AU_I.mic) : x.muted ? AU_I.off : AU_I.on;
  return `<div class="au-strip${x.kind === "in" ? " mic" : ""}${x.muted ? " muted" : ""}" data-id="${auEsc(x.id)}">
    <button type="button" class="au-kb${key ? "" : " none"}" data-keyfor="${auEsc(x.id)}" title="${key ? "Shortcut: " + auEsc(lvKeyLabel(key)) : "Add a shortcut to mute it"}">${AU_I.key}</button>
    <button type="button" class="au-x" data-hide="${auEsc(x.id)}" title="Hide ${auEsc(x.name)}">×</button>
    <span class="au-grip" draggable="true" title="Drag to move">${auFace(x)}</span>
    <b class="au-name" title="${auEsc(x.name)}${x.name !== x.real ? " (" + auEsc(x.real) + ")" : ""}. Double-click to rename">${auEsc(x.name)}</b>
    <small class="au-sub" title="${auEsc(x.sub || "")}">${letter ? `<span class="au-dot">${letter}</span>` : ""}${auEsc(x.sub || (x.isDefault ? "In use" : ""))}</small>
    <div class="au-fader">
      <i class="au-lv"><i></i></i>
      <input type="range" min="0" max="100" value="${v}" aria-label="${auEsc(x.name)} volume" style="--v:${v}%">
      <i class="au-lv"><i></i></i>
    </div>
    <span class="au-val">${x.muted ? "Muted" : v + "%"}</span>
    ${x.music ? `<div class="au-media">${["prev", "play", "next"].map((k) => `<button type="button" data-media="${k}" title="${{ prev: "Previous", play: "Play / pause", next: "Next" }[k]}">${AU_I[k]}</button>`).join("")}</div>` : ""}
    ${x.kind === "in" ? `<button type="button" class="au-test" data-test="${auEsc(x.dev)}" title="Record 10 seconds and hear how you sound">Mic test</button>` : ""}
    ${ab}
    <button type="button" class="au-mute${x.muted ? " on" : ""}" title="${x.muted ? "Unmute" : "Mute"}">${muteIcon}</button>
  </div>`;
}

function auDrawSide() {
  const side = $("audioSide"), p = AU.page.prefs;
  const html = `<div class="au-presets">${p.presets.map((x) => `<button type="button" class="au-chip${p.preset === x.id ? " on" : ""}" data-preset="${auEsc(x.id)}" title="Use ${auEsc(x.name)}${auKeys()["preset:" + x.id] ? " (" + auEsc(lvKeyLabel(auKeys()["preset:" + x.id])) + ")" : ""}">${AU_I[x.icon] || AU_I.star}${auEsc(x.name)}</button>`).join("")}
    ${p.preset && p.presets.some((x) => x.id === p.preset) ? `<button type="button" class="au-chip ghost" id="auEditPreset" title="Rename, update or delete this preset">Edit</button>` : ""}
    <button type="button" class="au-chip ghost" id="auNewPreset" title="Save how everything sounds right now as a preset">+ New preset</button></div>`;
  if (AU.sig.side !== html) { AU.sig.side = html; side.innerHTML = html; }
}

function auDrawMixer() {
  const body = $("audioBody"), r = AU.page;
  if (!body || !r) return;
  auDrawSide();
  if (!r.windows) {
    if (AU.sig.mixer !== "x") { AU.sig.mixer = "x"; body.innerHTML = `<div class="au-empty">The mixer works on Windows.</div>`; }
    return;
  }
  const p = r.prefs, { shown, gone } = auStrips();
  const letters = {};
  shown.out.slice(0, 6).forEach((x, i) => { letters[x.dev] = "ABCDEF"[i]; });
  const sig = JSON.stringify([shown, gone, letters, p.popup, p.startup, auKeys()]);
  if (AU.sig.mixer === sig || AU.drag || AU.testing || AU.moving) return;
  const first = AU.sig.mixer === "" && !body.querySelector(".au-strip");
  AU.sig.mixer = sig;
  const add = (k, what) => (gone[k].length ? `<button type="button" class="au-add" data-add="${k}" title="Add ${what} back">+</button>` : "");
  const grp = (k, title, note, empty) => `<div class="au-grp"><h4>${title}${note ? `<small>${note}</small>` : ""}</h4><div class="au-strips">${shown[k].length ? shown[k].map((x) => auStrip(x, letters)).join("") : empty}${add(k, title.toLowerCase())}</div></div>`;
  body.innerHTML = `<div class="au-board">
      ${grp("in", "Inputs", "", shown.in.length || gone.in.length ? "" : `<div class="au-empty small">No mic is plugged in.</div>`)}
      <div class="au-sep"></div>
      ${grp("app", "Apps", Object.keys(letters).length > 1 ? "A, B...: where you hear it" : "", `<div class="au-empty small">No app is playing sound right now. Apps show up here as soon as they make a sound.</div>`)}
      <div class="au-sep"></div>
      ${grp("out", "Outputs", "", shown.out.length || gone.out.length ? "" : `<div class="au-empty small">No speakers or headphones are on.</div>`)}
    </div>
    <div class="au-card au-pop">
      <div><b>Volume pop-up</b><small>Click VaultHub's icon by the clock for a slider for each app. Closing the window keeps VaultHub running there.</small></div>
      <label class="au-sw"><input type="checkbox" id="auPopup"${p.popup ? " checked" : ""}><i></i></label>
      ${p.popup ? `<div class="au-sub-row"><span>Start with Windows</span><label class="au-sw"><input type="checkbox" id="auStartup"${p.startup ? " checked" : ""}><i></i></label></div>` : ""}
    </div>`;
  if (first && window.VHM) VHM.stagger(body.querySelectorAll(".au-strip, .au-add"), { y: 8, step: 22, dur: 460 });
}

async function auMeters() {
  if (document.hidden || AU.tab !== "audio" || !AU.page || !AU.page.windows) return;
  if (!document.querySelector("#audioBody .au-strip")) return; // (3.12.1) nothing to show levels on
  const mics = [...document.querySelectorAll('#audioBody .au-strip.mic[data-id^="dev:"]')].map((el) => el.dataset.id.slice(4));
  const res = await api("/api/audio-levels", { mics }).catch(() => null);
  if (!res || !res.ok) return;
  document.querySelectorAll("#audioBody .au-strip").forEach((el) => {
    const id = el.dataset.id;
    const lv = id.startsWith("dev:") ? res.devs[id.slice(4)] : res.apps[id];
    const h = el.classList.contains("muted") ? 0 : auMeter(lv || 0);
    el.querySelectorAll(".au-lv > i").forEach((m) => { m.style.transform = `scaleY(${(1 - h / 100).toFixed(3)})`; });  // (3.22.0) only transform: no layout
  });
}

let auSendAt = 0, auSendTimer = 0;
function auSet(id, body) {
  return id.startsWith("dev:") ? api("/api/audio-dev", { id: id.slice(4), ...body }) : api("/api/audio-app", { key: id, ...body });
}
function auSendVolume(id, v) {
  // (at most ~25 changes a second while you drag; the last one always goes)
  clearTimeout(auSendTimer);
  const go = () => { auSendAt = Date.now(); auSet(id, { volume: v }).catch(() => {}); };
  if (Date.now() - auSendAt > 40) go(); else auSendTimer = setTimeout(go, 40);
}

async function auSavePrefs(body) {
  const res = await api("/api/audio-prefs", body).catch(() => null);
  if (res && res.ok && AU.page) { AU.page.prefs = res.prefs; AU.sig = {}; auDrawMixer(); }
  return res;
}

function auAddMenu(btn) {
  const { gone } = auStrips(), k = btn.dataset.add;
  const title = { in: "Add an input", app: "Add an app", out: "Add an output" }[k];
  auOpenPop(btn, `<b>${title}</b>${gone[k].map((x) => `<button type="button" class="au-it" data-unhide="${auEsc(x.id)}">${auFace(x)}<span>${auEsc(x.name)}<small>${auEsc(x.sub || "")}</small></span><em>+</em></button>`).join("")}`);
}

function auKeyMenu(btn) {
  const id = btn.dataset.keyfor, x = Object.values(auStrips().shown).flat().find((s) => s.id === id);
  if (!x) return;
  const key = auKeys()[id];
  const pop = auOpenPop(btn, `<b>${auEsc(x.name)}</b>
    <div class="au-keyrow"><span>Mute / unmute</span><button type="button" class="au-key" id="auKeyPick">${key ? auEsc(lvKeyLabel(key)) : "Pick a key"}</button></div>
    ${key ? `<button type="button" class="au-it danger" id="auKeyClear">Remove the shortcut</button>` : ""}
    <div class="au-form" style="padding:2px 8px 6px"><div class="au-hint">Works everywhere, even in a game. Hold Ctrl, Alt or Shift with the key, or use an F-key.</div></div>`);
  pop.querySelector("#auKeyPick").onclick = (e) => auCatchKey(e.currentTarget, (k) => { if (k !== undefined) auSetKey(id, k); auClosePop(); AU.sig = {}; auDrawMixer(); });
  const clear = pop.querySelector("#auKeyClear");
  if (clear) clear.onclick = () => { auSetKey(id, null); auClosePop(); AU.sig = {}; auDrawMixer(); };
}

function auPresetForm(btn, x) {
  let icon = x ? x.icon : "star";
  const key = x ? auKeys()["preset:" + x.id] : null;
  const pop = auOpenPop(btn, `<div class="au-form">
      <label for="auPresetName">Name</label><input type="text" id="auPresetName" maxlength="30" value="${auEsc(x ? x.name : "")}" placeholder="Like Fortnite, or Late night">
      <div class="au-icons">${AU_PRESET_ICONS.map((i) => `<button type="button" data-icon="${i}" class="${i === icon ? "on" : ""}" title="${i}">${AU_I[i]}</button>`).join("")}</div>
      ${x ? `<div class="au-keyrow" style="padding:8px 0"><span>Shortcut</span><button type="button" class="au-key" id="auPresetKey">${key ? auEsc(lvKeyLabel(key)) : "Pick a key"}</button></div>` : ""}
      <div class="au-hint">${x ? "Update saves how everything sounds right now into it." : "Saves how everything sounds right now: volumes, mutes, and where each app plays."}</div>
      <div class="au-btns">${x ? `<button type="button" class="danger" id="auPresetDel">Delete</button><button type="button" id="auPresetUpd">Update</button>` : `<button type="button" id="auPresetCancel">Cancel</button>`}<button type="button" class="go" id="auPresetOk">${x ? "Save" : "Save preset"}</button></div>
    </div>`, "right");
  const name = pop.querySelector("#auPresetName");
  name.focus();
  pop.querySelectorAll("[data-icon]").forEach((b) => { b.onclick = () => { icon = b.dataset.icon; pop.querySelectorAll("[data-icon]").forEach((o) => o.classList.toggle("on", o === b)); }; });
  const done = async (body, path, msg) => {
    const res = await api(path, body).catch(() => null);
    if (res && !res.ok && typeof callToast === "function") return callToast(res.error);
    if (res && res.ok) { AU.page.prefs = res.prefs; AU.sig = {}; auClosePop(); auDrawMixer(); if (msg && typeof callToast === "function") callToast(msg); }
  };
  const ok = () => (x ? done({ id: x.id, name: name.value, icon }, "/api/audio-preset-edit") : done({ name: name.value || "My preset", icon }, "/api/audio-preset-new", `Saved as ${name.value || "My preset"}`));
  pop.querySelector("#auPresetOk").onclick = ok;
  name.onkeydown = (e) => { if (e.key === "Enter") ok(); };
  const cancel = pop.querySelector("#auPresetCancel");
  if (cancel) cancel.onclick = auClosePop;
  if (x) {
    pop.querySelector("#auPresetUpd").onclick = () => done({ id: x.id, save: true }, "/api/audio-preset-edit", `Updated ${x.name}`);
    pop.querySelector("#auPresetDel").onclick = () => { auSetKey("preset:" + x.id, null); done({ id: x.id, delete: true }, "/api/audio-preset-edit", `Deleted ${x.name}`); };
    pop.querySelector("#auPresetKey").onclick = (e) => auCatchKey(e.currentTarget, (k) => { if (k !== undefined) { auSetKey("preset:" + x.id, k); e.target.textContent = k ? lvKeyLabel(k) : "Pick a key"; } });
  }
}


// ---- rename (double-click a name), reorder (drag a strip by its icon), music buttons, mic test

document.addEventListener("dblclick", (e) => {
  const name = e.target.closest && e.target.closest("#audioBody .au-strip .au-name");
  if (!name) return;
  const id = name.closest(".au-strip").dataset.id, x = Object.values(auStrips().shown).flat().find((s) => s.id === id);
  if (!x) return;
  const input = document.createElement("input");
  input.className = "au-rename";
  input.value = x.name;
  input.maxLength = 30;
  name.replaceWith(input);
  input.focus();
  input.select();
  AU.drag = "rename";
  let done = false;
  const save = (keep) => {
    if (done) return;
    done = true;
    AU.drag = "";
    const v = input.value.trim();
    if (keep && v !== x.name) auSavePrefs({ names: { [id]: v === x.real ? "" : v } });
    else { AU.sig.mixer = ""; auDrawMixer(); }
  };
  input.onkeydown = (ev) => { if (ev.key === "Enter") save(true); if (ev.key === "Escape") save(false); };
  input.onblur = () => save(true);
});

document.addEventListener("dragstart", (e) => {
  const grip = e.target.closest && e.target.closest("#audioBody .au-grip");
  if (!grip) return;
  const strip = grip.closest(".au-strip");
  AU.moving = strip.dataset.id;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", AU.moving);
  e.dataTransfer.setDragImage(strip, 40, 30);
  setTimeout(() => strip.classList.add("moving"), 0);
});
document.addEventListener("dragover", (e) => {
  const over = AU.moving && e.target.closest && e.target.closest("#audioBody .au-strip");
  document.querySelectorAll("#audioBody .au-strip.drop-before, #audioBody .au-strip.drop-after").forEach((el) => el.classList.remove("drop-before", "drop-after"));
  if (!over || over.dataset.id === AU.moving) return;
  const from = document.querySelector(`#audioBody .au-strip[data-id="${CSS.escape(AU.moving)}"]`);
  if (!from || from.parentElement !== over.parentElement) return;  // (only inside its own row)
  e.preventDefault();
  const r = over.getBoundingClientRect();
  over.classList.add(e.clientX < r.left + r.width / 2 ? "drop-before" : "drop-after");
});
document.addEventListener("drop", (e) => {
  const over = AU.moving && e.target.closest && e.target.closest("#audioBody .au-strip");
  if (!over || !(over.classList.contains("drop-before") || over.classList.contains("drop-after"))) return;
  e.preventDefault();
  const ids = Object.values(auStrips().shown).flat().map((x) => x.id).filter((id) => id !== AU.moving);
  const at = ids.indexOf(over.dataset.id) + (over.classList.contains("drop-after") ? 1 : 0);
  ids.splice(at, 0, AU.moving);
  auSavePrefs({ order: ids });
});
document.addEventListener("dragend", () => {
  AU.moving = "";
  document.querySelectorAll("#audioBody .au-strip.moving, #audioBody .au-strip.drop-before, #audioBody .au-strip.drop-after").forEach((el) => el.classList.remove("moving", "drop-before", "drop-after"));
});

// Mic test: 10 seconds from that mic (found by its Windows name), then it plays back.
async function auMicTest(btn) {
  if (AU.testing) return;
  const d = AU.page.inputs.find((x) => x.id === btn.dataset.test);
  if (!d) return;
  AU.testing = true;
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((m) => m.kind === "audioinput");
    const hit = devs.find((m) => m.label && (m.label.includes(d.full) || (d.detail && m.label.includes(d.detail))));
    if (hit && stream.getAudioTracks()[0].getSettings().deviceId !== hit.deviceId) {
      stream.getTracks().forEach((t) => t.stop());
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: hit.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    }
    const rec = new MediaRecorder(stream), parts = [];
    rec.ondataavailable = (ev) => parts.push(ev.data);
    const stopped = new Promise((ok) => { rec.onstop = ok; });
    rec.start();
    for (let left = 10; left > 0; left--) {
      const b = document.querySelector(`#audioBody [data-test="${CSS.escape(d.id)}"]`);
      if (b) { b.textContent = `Talking... ${left}`; b.classList.add("on"); }
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    rec.stop();
    await stopped;
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
    const url = URL.createObjectURL(new Blob(parts, { type: rec.mimeType }));
    const b = document.querySelector(`#audioBody [data-test="${CSS.escape(d.id)}"]`);
    if (b) b.textContent = "Playing...";
    const audio = new Audio(url);
    await audio.play();
    await new Promise((ok) => { audio.onended = ok; audio.onerror = ok; });
    URL.revokeObjectURL(url);
  } catch (err) {
    if (typeof callToast === "function") callToast("VaultHub couldn't use that mic. Is another app using it?");
  } finally {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    AU.testing = false;
    const b = document.querySelector(`#audioBody [data-test="${CSS.escape(d.id)}"]`);
    if (b) { b.textContent = "Mic test"; b.classList.remove("on"); }
  }
}

document.addEventListener("input", (e) => {
  const range = e.target.closest && e.target.closest("#audioBody .au-strip input[type=range]");
  if (!range) return;
  const strip = range.closest(".au-strip"), id = strip.dataset.id, v = +range.value;
  AU.drag = id;
  range.style.setProperty("--v", v + "%");
  strip.querySelector(".au-val").textContent = strip.classList.contains("muted") ? "Muted" : v + "%";
  auSendVolume(id, v / 100);
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.closest && t.closest("#audioBody .au-strip input[type=range]")) { setTimeout(() => { AU.drag = ""; }, 600); return; }
  if (t.id === "auPopup" || t.id === "auStartup") {
    await auSavePrefs({ [t.id === "auPopup" ? "popup" : "startup"]: t.checked });
    if (t.id === "auPopup" && t.checked && typeof callToast === "function") callToast("Click VaultHub's icon by the clock to change volumes");
  }
});
// The mouse wheel works on a strip's slider without clicking it first.
document.addEventListener("wheel", (e) => {
  const range = e.target.closest && e.target.closest("#audioBody .au-strip input[type=range]");
  if (!range) return;
  e.preventDefault();
  range.value = Math.max(0, Math.min(100, +range.value + (e.deltaY < 0 ? 2 : -2)));
  range.dispatchEvent(new Event("input", { bubbles: true }));
  clearTimeout(AU.wheel);
  AU.wheel = setTimeout(() => { AU.drag = ""; }, 600);
}, { passive: false });

document.addEventListener("click", async (e) => {
  const t = e.target.closest && e.target.closest("button");
  if (!t) return;
  if (t.closest("#auPop")) {
    if (t.dataset.unhide) { auClosePop(); return auSavePrefs({ hidden: AU.page.prefs.hidden.filter((h) => h !== t.dataset.unhide) }); }
    return;
  }
  if (t.closest("#audioBody")) {
    const strip = t.closest(".au-strip"), id = strip && strip.dataset.id;
    if (t.classList.contains("au-mute") && strip) {
      await auSet(id, { muted: !strip.classList.contains("muted") }).catch(() => {});
      AU.sig.mixer = "";
      await auLoadMixer();
      const nb = document.querySelector(`#audioBody .au-strip[data-id="${CSS.escape(id)}"] .au-mute`);
      if (nb && window.VHM) VHM.pop(nb, { from: .8, dur: 380 });
      return;
    }
    if (t.dataset.route && strip) {
      if (t.classList.contains("on")) return;
      const res = await api("/api/audio-route", { key: id, id: t.dataset.route }).catch(() => null);
      if (res && !res.ok && typeof callToast === "function") callToast(res.error);
      AU.sig.mixer = "";
      return setTimeout(auLoadMixer, 350);  // (Windows takes a moment to move it)
    }
    if (t.dataset.media) return api("/api/audio-media", { key: t.dataset.media }).then((res) => { if (res && !res.ok && typeof callToast === "function") callToast(res.error); }).catch(() => {});
    if (t.dataset.test) return auMicTest(t);
    if (t.dataset.hide) {
      if (typeof callToast === "function") callToast("Hidden. Add it back with the + at the end of its row");
      return auSavePrefs({ hidden: [...AU.page.prefs.hidden, t.dataset.hide] });
    }
    if (t.dataset.add) return auAddMenu(t);
    if (t.dataset.keyfor) return auKeyMenu(t);
  }
  if (t.closest("#audioSide")) {
    if (t.id === "auNewPreset") return auPresetForm(t, null);
    if (t.id === "auEditPreset") return auPresetForm(t, AU.page.prefs.presets.find((x) => x.id === AU.page.prefs.preset));
    if (t.dataset.preset) {
      const res = await api("/api/audio-preset-use", { id: t.dataset.preset }).catch(() => null);
      if (res && !res.ok && typeof callToast === "function") callToast(res.error);
      if (res && res.ok) {
        const x = res.prefs.presets.find((p) => p.id === t.dataset.preset);
        if (typeof callToast === "function") callToast(`${x ? x.name : "The preset"} is on`);
      }
      AU.sig = {};
      return setTimeout(auLoadMixer, 250);
    }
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
  return `<div class="au-empty au-guide"><span class="au-guide-ico">${AU_I.on}</span><b>VaultHub isn't talking to OBS.</b><span>${auEsc((o && o.error) || "Open OBS. VaultHub connects by itself.")}</span>
    <ol><li><i>1</i>In OBS: Tools > WebSocket Server Settings > Enable.</li><li><i>2</i>The port and password are in Live > Console > Set up.</li><li><i>3</i>Leave this page open. It connects by itself.</li></ol></div>`;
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
    const first = !body.querySelector(".au-row");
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
    if (first && window.VHM) VHM.stagger(body.querySelectorAll(".au-row"), { y: 8, step: 30, dur: 460 });
  }
  o.inputs.forEach((i) => {
    const row = body.querySelector(`.au-row[data-input="${CSS.escape(i.name)}"] .au-hlv > i`);
    if (row) row.style.transform = `scaleX(${(1 - (i.muted ? 0 : auMeter(i.level)) / 100).toFixed(3)})`;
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

if ((loadPref("auSwapKey") || {}).vk || auKeyList().length) setTimeout(() => { if (typeof lvSendHotkeys === "function") lvSendHotkeys(); }, 1500);
{
  const t = loadPref("tab");
  if (["audio", "auobs", "audev"].includes(t) && $(t + "Tab") && !$(t + "Tab").hidden) audioTabChanged(t);
}
