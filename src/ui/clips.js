// (3.4.0) The Clips page (Recording > Clips): press your key, even in a game, and OBS's Replay Buffer saves
// the last moments as a clip. A little "Clipped!" pop-up says so (clip-popup.js). Every clip is a file on
// your PC, in your clips folder, and they all show here. See replays.py.
// Uses $, api(), clock(), setDrag(), callToast() from app.js/callplus.js, recSure() from games.js,
// lvVk(), lvKeyLabel(), lvSendHotkeys(), lvPads(), lvoKeyList() from the Live console.

const CL = { clips: [], prefs: { key: {} }, st: null, obs: null, sig: "", game: "", open: null, timer: 0, catching: false, loaded: false, setupOpen: false };
const CL_KEY_ID = 300; // (the window's hotkey id: 1-99 soundboard, 100 Twitch clip, 200+ OBS scenes)

const clIcon = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const CL_I = {
  clip: clIcon('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>'),
  folder: clIcon('<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  more: clIcon('<circle cx="5.5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="18.5" cy="12" r="1" fill="currentColor"/>'),
  play: clIcon('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>'),
  star: clIcon('<path d="m12 4 2.4 5 5.4.7-4 3.7 1 5.4L12 16.2 7.2 18.8l1-5.4-4-3.7 5.4-.7z"/>'),
  x: clIcon('<path d="M6 6l12 12M18 6 6 18"/>'),
  left: clIcon('<path d="m14.5 6-6 6 6 6"/>'),
  right: clIcon('<path d="m9.5 6 6 6-6 6"/>'),
  check: clIcon('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 2.4),
};
const clEsc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clKeyLabel = (k) => (k && k.vk && typeof lvKeyLabel === "function" ? lvKeyLabel(k) : "");

function clWhen(at) {
  const d = new Date(at * 1000), now = new Date();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (d.getTime() >= day) return "Today " + time;
  if (d.getTime() >= day - 86400000) return "Yesterday " + time;
  return d.toLocaleDateString([], { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) }) + " " + time;
}
const clLength = (s) => (s ? (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `0:${String(Math.round(s)).padStart(2, "0")}`) : "");

// ---------------------------------------------------------------- loading

async function clLoad() {
  const res = await api("/api/clips-list", {}).catch(() => null);
  if (!res || !res.ok) return;
  const sig = JSON.stringify(res.clips.map((c) => [c.id, c.name, c.fav, c.size])) + JSON.stringify(res.prefs);
  const keyChanged = JSON.stringify(CL.prefs.key || {}) !== JSON.stringify(res.prefs.key || {});
  CL.clips = res.clips;
  CL.prefs = res.prefs;
  CL.loaded = true;
  if (keyChanged) lvSendHotkeys();
  if (sig !== CL.sig) { CL.sig = sig; clDraw(); }
}

async function clCheckObs() {
  const st = await api("/api/clips-status", {}).catch(() => null);
  if (st && st.ok) { CL.st = st; CL.obs = st.obs; }
  clDrawTop();
}

function clipsTabChanged(tab) {
  clearInterval(CL.timer);
  if (tab !== "clips") return;
  clDraw();
  clLoad();
  clCheckObs();
  CL.timer = setInterval(() => { if (!$("clipsTab").hidden && !document.hidden) { clLoad(); if (!clObs() || !clReady()) clCheckObs(); } }, 4000);
}

const clObs = () => !!(CL.st && CL.st.source === "obs");
const clRecording = () => (clObs() ? !!(CL.obs && CL.obs.replay) : !!(CL.st && CL.st.rec && CL.st.rec.running));
const clReady = () => !!(clRecording() && CL.prefs.key && CL.prefs.key.vk);

// ---------------------------------------------------------------- drawing

function clDraw() {
  const page = $("clipsTab");
  if (!page || page.hidden) return;
  if (!$("clMain")) {
    page.insertAdjacentHTML("beforeend", `
      <div class="cl-top"><h1 class="headline">Clips.<br><em>Press your key and the last moments are saved, even in a game.</em></h1></div>
      <div id="clBar"></div><div id="clSetup"></div><div id="clGames"></div><div class="cl-grid" id="clMain"></div>`);
  }
  clDrawTop();
  clDrawGrid();
}

// (3.5.0) VaultHub records by itself: the only step is picking a key. With OBS: its three steps.
function clSteps() {
  const o = CL.obs, key = CL.prefs.key || {}, rec = (CL.st && CL.st.rec) || {};
  const keyStep = { done: !!key.vk, title: "Pick your clip key", text: key.vk ? `Your key is ${clKeyLabel(key)}.` : "Like F8 or Alt+C. It works in any game.", btn: key.vk ? null : ["clKey2", "Pick a key"] };
  if (!clObs()) {
    if (key.vk && !rec.running && rec.error) {
      return [keyStep, { done: false, title: "The recorder couldn't start", text: rec.error, btn: ["clRestart", "Try again"], alt: ["clUseObs", "Use OBS instead"] }];
    }
    if (key.vk && !rec.running && CL.prefs.keepOn === false) {
      return [keyStep, { done: false, title: "The recorder is off", text: "Turn it on to start clipping.", btn: ["clRecOn", "Turn it on"] }];
    }
    return [keyStep];
  }
  return [
    { done: !!(o && o.obs), title: "Open OBS", text: o && o.error && !o.obs ? o.error.replace("Live console's Set up", "Live > Console > Set up") : "VaultHub talks to OBS to save your clips.", btn: o && !o.obs ? ["clRetry", "Check again"] : null, alt: ["clUseVh", "Let VaultHub record"] },
    { done: !!(o && o.replay), title: "Turn on the clip recorder", text: "OBS's Replay Buffer keeps the last moments ready to save.", btn: o && o.obs && !o.replay ? ["clTurnOn", "Turn it on"] : null },
    keyStep,
  ];
}

// The bar at the top: your key, a Clip now button, the folder. Before it all works: a short setup.
// (buttons changed by hand, like "Press a key...": drawn fresh next time)
function clForget() { for (const id of ["clBar", "clSetup"]) if ($(id)) $(id)._html = null; }

function clDrawTop() {
  const bar = $("clBar"), setup = $("clSetup");
  if (!bar || CL.catching) return;
  const key = CL.prefs.key || {}, rec = (CL.st && CL.st.rec) || {};
  const steps = clSteps();
  const show = CL.st && (!clReady() || CL.setupOpen) && !(steps.length === 1 && steps[0].done && !CL.setupOpen);
  const head = clReady() ? "All set" : steps.length === 1 ? "Pick a key to start clipping" : clObs() ? "Get clipping in three steps" : "Almost there";
  const setupHtml = show ? `
    <div class="cl-setup">
      <div class="cl-setup-head"><b>${head}</b>${clReady() ? `<button type="button" class="link" id="clSetupClose">Done</button>` : ""}</div>
      <ol>${steps.map((s, i) => `
        <li class="${s.done ? "done" : ""}"><span class="cl-num">${s.done ? CL_I.check : i + 1}</span>
          <div><b>${s.title}</b><small id="clStep${i}">${clEsc(s.text)}</small></div>
          ${s.alt ? `<button type="button" class="link cl-alt" id="${s.alt[0]}">${s.alt[1]}</button>` : ""}
          ${s.btn ? `<button type="button" class="small-button" id="${s.btn[0]}">${s.btn[1]}</button>` : ""}</li>`).join("")}</ol>
    </div>` : "";
  // (3.12.3) Only when it changed: the 4-second check drew it again every time, so the card faded in again and again.
  if (setup._html !== setupHtml) RecMo.shift($("clipsTab"), () => { setup._html = setupHtml; setup.innerHTML = setupHtml; }, setupHtml ? null : setup);
  const secs = clObs() ? (CL.obs && CL.obs.seconds) : CL.prefs.seconds;
  const len = secs ? `the last ${secs} seconds` : "the last moments";
  const live = clRecording() && key.vk;
  // (3.22.0) The clip key is the star: a big key cap, what it does, and whether the recorder is listening.
  const barHtml = `
    <div class="cl-bar${live ? " live" : ""}">
      <span class="cl-cap${key.vk ? "" : " none"}" aria-hidden="true">${key.vk ? clEsc(clKeyLabel(key)) : CL_I.clip}</span>
      <div class="cl-key"><small class="cl-key-label">Clip key</small>
        <span>${key.vk ? `Saves ${len}, even in a game` : "No clip key yet"}</span>
        <button type="button" class="link" id="clKey">${key.vk ? "Change" : "Pick a key"}</button></div>
      <span class="sp"></span>
      ${live ? `<span class="cl-rec" title="${clObs() ? "OBS is keeping the last moments ready" : `VaultHub is keeping the last moments ready (on your ${clEsc(rec.how || "PC")})`}"><i></i>${clObs() ? "OBS is ready" : "Ready"}</span>` : clRecording() ? `<span class="cl-rec"><i></i>Recording</span>` : `<span class="cl-rec off"><i></i>Not recording</span>`}
      <button type="button" class="cl-icon-btn" id="clFolder" title="Open your clips folder">${CL_I.folder}</button>
      <button type="button" class="cl-icon-btn" id="clMore" title="Settings">${CL_I.more}</button>
      <button type="button" class="cl-now" id="clNow" ${clRecording() ? "" : "disabled"}>${CL_I.clip}<span>Clip now</span></button>
    </div>`;
  if (bar._html !== barHtml) {
    const redraw = bar._html;
    bar._html = barHtml;
    bar.innerHTML = barHtml;
    if (redraw && window.VHM) VHM.stagger(bar.querySelectorAll(".cl-cap, .cl-key > span, .cl-rec"), { y: 0, scale: .94, step: 40, dur: 380 });
  }
  $("clNow").onclick = clNow;
  $("clKey").onclick = () => clPickKey($("clKey"));
  $("clFolder").onclick = () => api("/api/clips-open-folder", {});
  $("clMore").onclick = clMenu;
  const on = (id, fn) => { if ($(id)) $(id).onclick = fn; };
  on("clKey2", () => clPickKey($("clKey2")));
  on("clRetry", clCheckObs);
  on("clTurnOn", clTurnOn);
  on("clRestart", async () => { $("clRestart").disabled = true; clForget(); await clSetPrefs({ keepOn: true }); setTimeout(clCheckObs, 2500); });
  on("clRecOn", async () => { await clSetPrefs({ keepOn: true }); setTimeout(clCheckObs, 2500); });
  on("clUseObs", async () => { await clSetPrefs({ source: "obs" }); clCheckObs(); });
  on("clUseVh", async () => { await clSetPrefs({ source: "vaulthub" }); setTimeout(clCheckObs, 1500); });
  on("clSetupClose", () => { CL.setupOpen = false; clDrawTop(); });
}

function clDrawGrid() {
  const grid = $("clMain"), chips = $("clGames");
  if (!grid) return;
  const games = [...new Set(CL.clips.map((c) => c.game).filter(Boolean))];
  if (CL.game && CL.game !== "★" && !games.includes(CL.game)) CL.game = "";
  const favs = CL.clips.some((c) => c.fav);
  const chipsHtml = games.length > 1 || favs ? `<div class="cl-chips">${[["", "All"], ...(favs ? [["★", "Starred"]] : []), ...games.map((g) => [g, g])]
    .map(([v, t]) => `<button type="button" data-g="${clEsc(v)}">${clEsc(t)}</button>`).join("")}</div>` : "";
  // (3.25) The same buttons stay, so the color fades over to the one you pick.
  if (chips._html !== chipsHtml) {
    RecMo.shift($("clipsTab"), () => { chips._html = chipsHtml; chips.innerHTML = chipsHtml; }, chipsHtml ? null : chips);
    chips.querySelectorAll("[data-g]").forEach((b) => { b.onclick = () => { CL.game = b.dataset.g; clDrawGrid(); }; });
  }
  chips.querySelectorAll("[data-g]").forEach((b) => b.classList.toggle("on", b.dataset.g === CL.game));
  const list = CL.clips.filter((c) => !CL.game || (CL.game === "★" ? c.fav : c.game === CL.game));
  if (!CL.loaded) return;
  if (!list.length) {
    const key = CL.prefs.key || {};
    const html = `<div class="nothing"><span class="nothing-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg></span><h2>No clips yet</h2><p>${key.vk ? `Play something and press <kbd>${clEsc(clKeyLabel(key))}</kbd> when it gets good.` : "Pick a clip key above, then press it when something good happens."}</p></div>`;
    return RecMo.list(grid, [{ key: "", sig: html, make: () => clHtml(html) }]);
  }
  // (3.22.0) Cards that stay glide to their new spot, a clip that just arrived pops in at the front,
  // and a new list (first look, another game) deals in one after another. (3.25) A deleted one fades out.
  RecMo.list(grid, list.map((c) => ({ key: c.id, sig: JSON.stringify([c, clWhen(c.at)]), make: () => clCardEl(c) })), {
    first: (cards) => VHM.stagger(cards, { y: 12, step: 30, max: 12, dur: 460 }),
    fresh: (card) => { card.classList.add("cl-new"); setTimeout(() => card.classList.remove("cl-new"), 2400); VHM.pop(card, { from: .82, dur: 560 }); },
  });
}

function clHtml(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function clCardEl(c) {
  const card = clHtml(`
    <div class="cl-card" data-id="${c.id}">
      <div class="cl-thumb"><img src="/clip-thumb/${c.id}?${c.size}" alt="" loading="lazy"><span class="cl-play">${CL_I.play}</span>
        ${clBroken(c) ? `<i class="cl-len">Empty</i>` : c.seconds ? `<i class="cl-len">${clLength(c.seconds)}</i>` : ""}${c.fav ? `<i class="cl-fav">${CL_I.star}</i>` : ""}</div>
      <div class="cl-info"><div><b title="${clEsc(c.name)}">${clEsc(clTitle(c))}</b><small>${clWhen(c.at)}</small></div>
        <button type="button" class="cl-icon-btn" data-more="${c.id}" title="More">${CL_I.more}</button></div>
    </div>`);
  const img = card.querySelector("img");
  img.onerror = () => img.remove();
  card.querySelector(".cl-thumb").onclick = (e) => clView(c.id, e.currentTarget);
  card.querySelector("[data-more]").onclick = (e) => { e.stopPropagation(); clClipMenu(c, e.currentTarget); };
  setDrag(card, { kind: "replay", id: c.id, name: c.name + "." + c.file.split(".").pop() });
  return card;
}

// ---------------------------------------------------------------- doing things

async function clNow() {
  const res = await api("/api/clips-now", {}).catch(() => null);
  if (!res || !res.ok) return callToast((res && res.error) || "Couldn't reach VaultHub.");
  if (typeof VHDunes !== "undefined") VHDunes.gust(); // (3.25) a little wind when a clip is saved
  if (!(window.chrome && window.chrome.webview)) clWatchLast(); // (no pop-up window of our own here)
  setTimeout(clLoad, 1500);
  setTimeout(clLoad, 4000);
}

// Without the app's own window there's no pop-up: say it on the page instead.
async function clWatchLast(tries = 0) {
  const res = await api("/api/clips-last", {}).catch(() => null);
  const l = res && res.last;
  if (!l || (l.ok === null && tries < 60)) return setTimeout(() => clWatchLast(tries + 1), 250);
  callToast(l.ok ? `Clipped! ${l.text}` : l.text || "No clip this time.");
  clLoad();
}

async function clTurnOn() {
  const btn = $("clTurnOn");
  if (btn) { btn.disabled = true; btn.textContent = "Turning on..."; clForget(); }
  const res = await api("/api/clips-turn-on", {}).catch(() => null);
  if (!res || !res.ok) { callToast((res && res.error) || "Couldn't reach OBS."); return clCheckObs(); }
  CL.obs = res;
  clDrawTop();
  if (res.restart) {
    const t = $("clStep1");
    if (t) t.innerHTML = "Close OBS and open it again once, then it's on. (Or in OBS: <b>Settings &gt; Output &gt; Replay Buffer</b>, tick <b>Enable</b>.)";
  }
}

function clTaken(vk, mods) {
  const same = (k) => k && k.vk === vk && (k.mods || 0) === mods;
  if (same(loadPref("lvClipKey"))) return "the Twitch clip button";
  if (typeof lvPads === "function" && lvPads().some(same)) return "a soundboard sound";
  if (typeof lvoKeyList === "function" && lvoKeyList().some(([, k]) => same(k))) return "an OBS scene";
  return "";
}

function clPickKey(btn) {
  CL.catching = true;
  const was = btn.textContent;
  btn.textContent = "Press a key... (Esc to cancel)";
  const done = () => { CL.catching = false; clForget(); document.removeEventListener("keydown", grab, true); clDrawTop(); clDrawGrid(); };
  const grab = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") { btn.textContent = was; return done(); }
    if (e.key === "Backspace" || e.key === "Delete") return save({ vk: 0, mods: 0 });
    const vk = lvVk(e);
    if (!vk || ["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0);
    // (a plain letter would fire while you type in a game's chat: it needs Ctrl/Alt/Shift, unless it's an F-key or Numpad key)
    if (!mods && !(vk >= 0x70 && vk <= 0x7B) && !(vk >= 0x60 && vk <= 0x69)) { btn.textContent = "Hold Ctrl, Alt or Shift with it (or use an F-key)"; return; }
    const taken = clTaken(vk, mods);
    if (taken) { btn.textContent = `That key is already ${taken}. Try another.`; return; }
    save({ vk, mods });
  };
  const save = async (key) => {
    document.removeEventListener("keydown", grab, true);
    const res = await api("/api/clips-prefs", { key }).catch(() => null);
    if (res && res.ok) CL.prefs = res.prefs;
    lvSendHotkeys();
    done();
    setTimeout(clCheckObs, 1500);
    setTimeout(() => { if (key.vk && LV.taken && LV.taken.has(CL_KEY_ID)) callToast(`Another program already uses ${clKeyLabel(key)}. Pick another key.`); }, 700);
  };
  document.addEventListener("keydown", grab, true);
}

function clPopShut(menu) { // (3.25) it fades out
  if (!window.VHM || VHM.calm()) return menu.remove();
  menu.classList.remove("on");
  menu.style.pointerEvents = "none";
  setTimeout(() => menu.remove(), 200);
}

// A small menu under a button: [[label, fn, danger?], ...]
function clPop(anchor, items) {
  document.querySelectorAll(".cl-pop").forEach(clPopShut);
  const menu = document.createElement("div");
  menu.className = "cl-pop";
  items.forEach(([label, fn, danger]) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: label });
    if (danger) b.className = "danger";
    b.onclick = (e) => { e.stopPropagation(); if (danger) return recSure(b, "Sure? Click again", () => { clPopShut(menu); fn(); }); clPopShut(menu); fn(); };
    menu.append(b);
  });
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = Math.min(innerHeight - menu.offsetHeight - 8, r.bottom + 6) + "px";
  menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, r.right - menu.offsetWidth)) + "px";
  requestAnimationFrame(() => menu.classList.add("on"));
  setTimeout(() => document.addEventListener("click", function off(e) { if (!menu.contains(e.target)) { clPopShut(menu); document.removeEventListener("click", off); } }), 0);
}

function clMenu() {
  const p = CL.prefs, obs = p.source === "obs";
  const tick = (on, label) => (on ? "✓ " : "") + label;
  clPop($("clMore"), [
    ...(obs ? [] : [[`Clip length: ${p.seconds} seconds`, () => clPop($("clMore"), [15, 30, 60, 120].map((n) => [tick(p.seconds === n, `${n} seconds`), () => clSetPrefs({ seconds: n }).then(() => setTimeout(clCheckObs, 1500))]))],
      [p.mic ? "Your mic: on" : "Your mic: off", clMicMenu]]),
    [tick(p.keepOn, obs ? "Keep OBS's clip recorder on" : "Clip recorder on"), () => clSetPrefs({ keepOn: !p.keepOn }).then(() => setTimeout(clCheckObs, 1200))],
    [obs ? "Record with VaultHub instead" : "Record with OBS instead", () => clSetPrefs({ source: obs ? "vaulthub" : "obs" }).then(() => setTimeout(clCheckObs, 1200))],
    ["Change clips folder...", async () => { const res = await api("/api/clips-pick-folder", {}).catch(() => null); if (res && res.ok) { CL.prefs = res.prefs; CL.sig = ""; clLoad(); } }],
  ]);
}

// Your voice in the clips too: pick the mic (or none).
async function clMicMenu() {
  const res = await api("/api/clips-mics", {}).catch(() => null);
  const mics = (res && res.mics) || [];
  const p = CL.prefs;
  clPop($("clMore"), [
    [(p.mic ? "" : "✓ ") + "No mic, just the game", () => clSetPrefs({ mic: "" })],
    ...mics.map((m) => [(p.mic === m ? "✓ " : "") + m, () => clSetPrefs({ mic: m })]),
    ...(mics.length ? [] : [["No mics found", () => {}]]),
  ]);
}

async function clSetPrefs(changes) {
  const res = await api("/api/clips-prefs", changes).catch(() => null);
  if (res && res.ok) CL.prefs = res.prefs;
  clDrawTop();
}

function clClipMenu(c, anchor) {
  clPop(anchor, [
    [c.fav ? "Unstar" : "Star", () => clFav(c)],
    ["Rename", () => clRename(c)],
    ["Show in folder", () => api("/api/clips-show", { id: c.id })],
    ["Delete", () => clDelete(c), true],
  ]);
}

async function clFav(c) {
  await api("/api/clips-fav", { id: c.id, on: !c.fav }).catch(() => null);
  CL.sig = "";
  await clLoad();
  if (CL.open !== c.id) return;
  const now = CL.clips.find((x) => x.id === c.id), star = $("clViewFav");
  if (!now || !star || CL.game === "★") return clView(CL.open);
  // (3.25) Only the star changes: the video plays on.
  star.classList.toggle("on", !!now.fav);
  star.title = now.fav ? "Unstar" : "Star";
  star.onclick = () => clFav(now);
  if (window.VHM) VHM.pop(star.firstElementChild, { from: .5, dur: 420 });
}

async function clDelete(c) {
  const res = await api("/api/clips-delete", { id: c.id }).catch(() => null);
  if (res && !res.ok) return callToast(res.error);
  if (CL.open === c.id) clCloseView();
  callToast(`Moved to the ${clBin}.`);
  CL.sig = "";
  clLoad();
}

function clRename(c, where) {
  const card = where || document.querySelector(`.cl-card[data-id="${c.id}"] .cl-info b`);
  if (!card) return;
  const input = Object.assign(document.createElement("input"), { className: "cl-rename", value: c.name, maxLength: 60 });
  card.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    if (input.isConnected) { if (save && input.value.trim()) card.textContent = input.value.trim(); input.replaceWith(card); }
    if (save && input.value.trim() && input.value.trim() !== c.name) {
      const res = await api("/api/clips-rename", { id: c.id, name: input.value.trim() }).catch(() => null);
      if (res && !res.ok) callToast(res.error);
    }
    CL.sig = "";
    await clLoad();
    if (CL.open) { const now = CL.clips.find((x) => x.name === input.value.trim()) || CL.clips.find((x) => x.id === CL.open); if (now) clView(now.id); }
  };
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); };
  input.onblur = () => finish(true);
}

// ---------------------------------------------------------------- watching a clip

function clView(id, from, dir) {
  const list = CL.clips.filter((c) => !CL.game || (CL.game === "★" ? c.fav : c.game === CL.game));
  const i = list.findIndex((c) => c.id === id);
  const c = list[i];
  if (!c) return clCloseView();
  CL.open = id;
  let box = $("clView");
  const fresh = !box;
  if (fresh) {
    box = Object.assign(document.createElement("div"), { id: "clView", className: "cl-view" });
    document.body.append(box);
    box.addEventListener("click", (e) => { if (e.target === box) clCloseView(); });
  }
  // (3.25) The video gets its real shape and its picture right away, so the window doesn't change size when it loads.
  const shape = c.w && c.h ? ` style="aspect-ratio: ${c.w} / ${c.h}"` : "";
  box.innerHTML = `
    <div class="cl-view-card">
      <div class="cl-view-head"><div><b id="clViewName" title="${clEsc(c.name)}">${clEsc(clTitle(c))}</b><small>${clEsc([c.game, clWhen(c.at), clBroken(c) ? "" : clLength(c.seconds)].filter(Boolean).join(" · "))}</small></div>
        <span class="sp"></span>
        ${clBroken(c) ? "" : `<button type="button" class="cl-trim-btn" id="clViewTrim" title="Keep only the good part">${CL_I.clip}<span>Trim</span></button>`}
        <button type="button" class="cl-icon-btn ${c.fav ? "on" : ""}" id="clViewFav" title="${c.fav ? "Unstar" : "Star"}">${CL_I.star}</button>
        <button type="button" class="cl-icon-btn" id="clViewMore" title="More">${CL_I.more}</button>
        <button type="button" class="cl-icon-btn" id="clViewX" title="Close (Esc)">${CL_I.x}</button></div>
      <div class="cl-view-video">
        ${clBroken(c) ? `<div class="cl-view-empty"><b>This clip has no picture</b><small>The recorder got stuck while you played. That's fixed now, so new clips save properly. You can delete this one.</small></div>` : `<video id="clVideo" src="/clip-video/${c.id}?${c.size}" poster="/clip-thumb/${c.id}?${c.size}"${shape} controls autoplay></video>`}
        ${i > 0 ? `<button type="button" class="cl-nav prev" id="clPrev" title="Newer">${CL_I.left}</button>` : ""}
        ${i < list.length - 1 ? `<button type="button" class="cl-nav next" id="clNext" title="Older">${CL_I.right}</button>` : ""}
      </div>
      <div class="cl-trim" id="clTrim" hidden></div>
      <div class="cl-view-foot" id="clViewFoot"><span class="cl-drag can-drag" id="clViewDrag">${CL_I.clip}Drag me into Resolve, Discord or a folder</span></div>
    </div>`;
  if (fresh) requestAnimationFrame(() => box.classList.add("on"));
  if (fresh) recOpenFrom(box.querySelector(".cl-view-card"), from);
  else if (dir && window.VHM) {
    VHM.swap(box.querySelector(".cl-view-video"), () => {}, { dir, dist: 24 });
    VHM.swap(box.querySelector(".cl-view-head > div"), () => {}, { dir, dist: 10 });
  }
  $("clViewX").onclick = clCloseView;
  $("clViewFav").onclick = () => clFav(c);
  if ($("clViewTrim")) $("clViewTrim").onclick = () => clTrimOpen(c);
  $("clViewMore").onclick = (e) => clPop(e.currentTarget, [["Rename", () => clRename(c, $("clViewName"))], ["Show in folder", () => api("/api/clips-show", { id: c.id })], ["Delete", () => clDelete(c), true]]);
  if ($("clPrev")) $("clPrev").onclick = () => clView(list[i - 1].id, null, -1);
  if ($("clNext")) $("clNext").onclick = () => clView(list[i + 1].id, null, 1);
  setDrag($("clViewDrag"), { kind: "replay", id: c.id, name: c.name + "." + c.file.split(".").pop() });
}

function clCloseView() {
  const box = $("clView"), card = CL.open && document.querySelector(`.cl-card[data-id="${CSS.escape(CL.open)}"] .cl-thumb`);
  CL.open = null;
  CL.trim = null;
  if (!box) return;
  const v = $("clVideo");
  if (v) v.pause();
  // (3.25) Back into its card. (Its names go, so a clip opened right after gets a window of its own.)
  const ms = RecMo.closeInto(box.querySelector(".cl-view-card"), card);
  [box, ...box.querySelectorAll("[id]")].forEach((x) => x.removeAttribute("id"));
  box.inert = true;
  box.classList.remove("on");
  setTimeout(() => box.remove(), Math.max(220, ms));
}

document.addEventListener("keydown", (e) => {
  if (!CL.open || (e.target.closest && e.target.closest("input"))) return;
  if (e.key === "Escape" && CL.trim) { e.preventDefault(); clTrimClose(); return; }
  if (e.key === "Escape") { e.preventDefault(); clCloseView(); }
  if (CL.trim && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return; // (the arrows move the video while trimming)
  if (e.key === "ArrowLeft" && $("clPrev")) $("clPrev").click();
  if (e.key === "ArrowRight" && $("clNext")) $("clNext").click();
});

// ---------------------------------------------------------------- the key

// The key arrives from Windows through the app's window (it works even when a game is in front), see livecon.js.
function clHotkey() { clNow(); }

// Load your key once at the start, so it works from any page.
api("/api/clips-list", {}).then((res) => {
  if (!res || !res.ok) return;
  CL.prefs = res.prefs;
  if (CL.prefs.key && CL.prefs.key.vk) lvSendHotkeys();
}).catch(() => {});
if (!$("clipsTab").hidden) clipsTabChanged("clips");

// (3.25) The name on a clip's card: the game, until you give it a name of your own.
function clTitle(c) {
  const m = c.game && c.name.match(/\d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2}( \(\d+\))?( \((trimmed|vertical)( \d+)?\))?$/);
  return m ? c.game + (m[3] ? ` (${m[3]})` : "") : c.name;
}

// (3.5.1) A clip from when the recorder got stuck: a tiny file with no picture.
function clBroken(c) { return !c.w && c.size < 50000; }

// ---------------------------------------------------------------- (3.25) trimming a clip

// Under the video: a strip of pictures from the clip with two handles. The part between them plays on a loop;
// "Save as new clip" keeps the original, "Cut the original" puts the old one in the Recycle Bin.
const clBin = /Mac/.test(navigator.platform) ? "Trash" : "Recycle Bin";
const clTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${Math.floor((s % 1) * 10)}`;

function clTrimOpen(c) {
  const v = $("clVideo"), box = $("clTrim");
  if (!v || !box) return;
  const ready = () => {
    const len = v.duration && isFinite(v.duration) ? v.duration : c.seconds;
    if (!len) return;
    CL.trim = { id: c.id, len, start: 0, end: len, vertical: "", vx: .5 };
    $("clViewTrim").classList.add("on");
    box.innerHTML = `
      <div class="cl-trim-track" id="clTrimTrack">
        <div class="cl-trim-pics" id="clTrimPics"></div>
        <div class="cl-trim-dims"><i class="l"></i><i class="r"></i></div>
        <div class="cl-trim-sel" id="clTrimSel"></div>
        <div class="cl-trim-at l"><i class="cl-trim-h l" data-h="start"></i></div><div class="cl-trim-at r"><i class="cl-trim-h r" data-h="end"></i></div>
        <div class="cl-trim-at" id="clTrimHead"><i class="cl-trim-head"></i></div>
      </div>
      <div class="cl-trim-row">
        <div class="cl-seg" id="clShape" title="Vertical: 9:16 for Shorts, TikTok and Reels"><button type="button" data-v="" class="on">Normal</button><button type="button" data-v="crop">Vertical</button></div>
        <div class="cl-seg small" id="clFitPick" hidden><button type="button" data-f="crop" class="on">Crop</button><button type="button" data-f="fit">Fit</button></div>
        <span class="cl-trim-times" id="clTrimTimes"></span><span class="sp"></span>
        <button type="button" class="link" id="clTrimCancel">Cancel</button>
        <button type="button" class="small-button ghost-button" id="clTrimCut" title="The old one goes to the ${clBin}">Cut the original</button>
        <button type="button" class="small-button convert" id="clTrimSave">Save as new clip</button>
      </div>`;
    RecMo.grow(box.closest(".cl-view-card"), () => { $("clViewFoot").hidden = true; box.hidden = false; });
    if (window.VHM) VHM.stagger(box.children, { y: 10, step: 50, dur: 420 });
    RecMo.pill($("clShape"));
    clTrimDraw();
    clTrimPics(c, len);
    const track = $("clTrimTrack");
    track.addEventListener("pointerdown", (e) => {
      const t = CL.trim;
      if (!t) return;
      const r = track.getBoundingClientRect(), at = () => Math.max(0, Math.min(1, (e2x - r.left) / r.width)) * t.len;
      let e2x = e.clientX;
      const px = (s) => Math.abs(r.left + (s / t.len) * r.width - e2x);
      const h = e.target.dataset.h || (px(t.start) < px(t.end) ? "start" : "end");
      // a click on the strip inside the part, away from both ends: just jump there
      if (!e.target.dataset.h && Math.min(px(t.start), px(t.end)) > 16 && at() > t.start && at() < t.end) { v.currentTime = at(); return; }
      track.setPointerCapture(e.pointerId);
      track.classList.add("dragging");
      v.pause();
      const move = (ev) => {
        if (ev) e2x = ev.clientX;
        const x = at();
        if (h === "start") t.start = Math.min(x, t.end - .5); else t.end = Math.max(x, t.start + .5);
        t.start = Math.max(0, t.start); t.end = Math.min(t.len, t.end);
        v.currentTime = h === "start" ? t.start : Math.max(t.start, t.end - .05);
        clTrimDraw();
      };
      move();
      const up = () => { track.classList.remove("dragging"); track.removeEventListener("pointermove", move); v.currentTime = t.start; v.play().catch(() => {}); };
      track.addEventListener("pointermove", move);
      track.addEventListener("pointerup", up, { once: true });
      track.addEventListener("pointercancel", up, { once: true });
    });
    $("clShape").onclick = (e) => { const b = e.target.closest("button"); if (b) clTrimShape(b.dataset.v ? ($("clFitPick").querySelector(".on").dataset.f) : ""); };
    $("clFitPick").onclick = (e) => { const b = e.target.closest("button"); if (b) clTrimShape(b.dataset.f); };
    $("clTrimCancel").onclick = clTrimClose;
    $("clTrimSave").onclick = () => clTrimSave(c, false);
    $("clTrimCut").onclick = (e) => recSure(e.currentTarget, "Click again to cut it", () => clTrimSave(c, true));
    v.loop = false;
    // (3.25) Every frame while the trimmer is open: the line glides along with the video (it took four steps a second).
    const mine = CL.trim;
    const run = () => {
      const t = CL.trim, head = $("clTrimHead");
      if (t !== mine || !head) return;
      if (!v.paused && !v.seeking && (v.currentTime >= t.end || v.currentTime < t.start - .2)) v.currentTime = t.start; // the part plays on a loop
      const x = `translateX(${((v.currentTime / t.len) * 100).toFixed(3)}%)`;
      if (head._x !== x) head.style.transform = head._x = x;
      requestAnimationFrame(run);
    };
    run();
    v.onended = () => { if (CL.trim) { v.currentTime = CL.trim.start; v.play().catch(() => {}); } };
  };
  if (v.readyState >= 1) ready(); else v.addEventListener("loadedmetadata", ready, { once: true });
}

function clTrimDraw() {
  const t = CL.trim;
  if (!t || !$("clTrimSel")) return;
  const a = (t.start / t.len) * 100, b = (t.end / t.len) * 100;
  const at = (sel, x) => { $("clTrimTrack").querySelector(sel).style.transform = `translateX(${x}%)`; }; // (moved, never made wider)
  $("clTrimSel").style.clipPath = `inset(0 ${100 - b}% 0 ${a}%)`;
  at(".cl-trim-dims .l", a - 100);
  at(".cl-trim-dims .r", b);
  at(".cl-trim-at.l", a);
  at(".cl-trim-at.r", b);
  const keep = t.end - t.start;
  $("clTrimTimes").innerHTML = `<b>${clTime(t.start)} – ${clTime(t.end)}</b> · keeps ${keep < 60 ? keep.toFixed(1) + " s" : clLength(keep)}`;
  const whole = t.start < .05 && t.end > t.len - .05;
  $("clTrimSave").disabled = $("clTrimCut").disabled = whole && !t.vertical;
}

// Little pictures along the strip, taken from the clip by a second (hidden) player.
async function clTrimPics(c, len) {
  const strip = $("clTrimPics");
  if (!strip) return;
  const n = Math.max(6, Math.min(12, Math.round(strip.clientWidth / 90)));
  const v = Object.assign(document.createElement("video"), { muted: true, preload: "auto", src: `/clip-video/${c.id}?${c.size}` });
  const seek = (t) => new Promise((ok) => { const done = () => { v.removeEventListener("seeked", done); ok(); }; v.addEventListener("seeked", done); v.currentTime = t; setTimeout(done, 3000); });
  await new Promise((ok) => { v.addEventListener("loadeddata", ok, { once: true }); v.addEventListener("error", ok, { once: true }); setTimeout(ok, 4000); });
  for (let i = 0; i < n; i++) {
    if (!CL.trim || CL.trim.id !== c.id || !strip.isConnected) break;
    await seek(((i + .5) / n) * len);
    const cv = document.createElement("canvas");
    cv.width = 160; cv.height = 90;
    try { cv.getContext("2d").drawImage(v, 0, 0, 160, 90); } catch (e) { break; }
    strip.append(cv);
  }
  v.removeAttribute("src");
  v.load();
}

function clTrimClose() {
  CL.trim = null;
  const v = $("clVideo");
  if (v) v.onended = null;
  clTrimFrame();
  const box = $("clTrim"), card = box && box.closest(".cl-view-card");
  if (box && !box.hidden) {
    RecMo.ghost(box, card);
    RecMo.grow(card, () => { box.hidden = true; box.innerHTML = ""; $("clViewFoot").hidden = false; });
    if (window.VHM) VHM.stagger([$("clViewFoot")], { y: 6, dur: 360 });
  }
  if ($("clViewTrim")) $("clViewTrim").classList.remove("on");
}

async function clTrimSave(c, replace) {
  const t = CL.trim;
  if (!t) return;
  const btns = [$("clTrimSave"), $("clTrimCut")];
  btns.forEach((b) => { b.disabled = true; });
  const mine = replace ? $("clTrimCut") : $("clTrimSave"), was = mine.textContent;
  mine.textContent = "Trimming...";
  $("clVideo").pause();
  const vertical = t.vertical ? { mode: t.vertical, x: t.vx } : null;
  const res = await api("/api/clips-trim", { id: c.id, start: t.start, end: t.end, replace: replace && !vertical, vertical }).catch(() => null);
  if (!res || !res.ok) {
    mine.textContent = was;
    btns.forEach((b) => { b.disabled = false; });
    return callToast((res && res.error) || "Couldn't trim it.");
  }
  if (typeof VHDunes !== "undefined") VHDunes.gust();
  callToast(vertical ? "Saved as a vertical clip, ready for Shorts and TikTok." : replace ? `Trimmed. The old one is in the ${clBin}.` : "Saved as a new clip.");
  CL.sig = "";
  await clLoad();
  clTrimClose();
  clView(res.id);
}

// (3.25) Vertical (9:16): "crop" keeps a tall part of the picture, shown as a frame on the video that you drag
// left or right; "fit" keeps the whole picture in the middle over a blurred copy of it.
function clTrimShape(mode) {
  const t = CL.trim;
  if (!t) return;
  t.vertical = mode;
  // (3.25) The pills slide, Crop | Fit comes in, and the rest of the row glides over.
  RecMo.shift($("clShape").parentElement, () => clTrimRow(mode), mode && !$("clTrimCut").hidden ? $("clTrimCut") : !mode && !$("clFitPick").hidden ? $("clFitPick") : null);
  RecMo.pill($("clShape"));
  if (mode) RecMo.pill($("clFitPick"));
  clTrimFrame();
  clTrimDraw();
}

function clTrimRow(mode) {
  $("clShape").querySelectorAll("button").forEach((b) => b.classList.toggle("on", !!b.dataset.v === !!mode));
  $("clFitPick").hidden = !mode;
  $("clFitPick").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.f === (mode || "crop")));
  $("clTrimCut").hidden = !!mode;
  $("clTrimSave").textContent = mode ? "Save vertical clip" : "Save as new clip";
}

function clTrimFrame() {
  const t = CL.trim, v = $("clVideo"), wrap = v && v.parentElement;
  let f = $("clVFrame");
  if (!t || !t.vertical || !v || !v.videoWidth) { if (f) RecMo.ghost(f, f.parentElement, f.getBoundingClientRect()), f.remove(); return; }
  const swap = !f || f._mode !== t.vertical; // (it fades in, and over between Crop and Fit)
  if (!f) {
    f = Object.assign(document.createElement("div"), { id: "clVFrame", className: "cl-vframe" });
    f.innerHTML = `<div class="cl-vbox"><span>9:16</span></div>`;
    wrap.append(f);
    const box = f.firstElementChild;
    box.addEventListener("pointerdown", (e) => {
      if (CL.trim.vertical !== "crop") return;
      e.preventDefault();
      box.setPointerCapture(e.pointerId);
      const x0 = e.clientX, v0 = CL.trim.vx, room = f.clientWidth - box.offsetWidth;
      const move = (ev) => { CL.trim.vx = room > 0 ? Math.max(0, Math.min(1, v0 + (ev.clientX - x0) / room)) : .5; clTrimFrame(); };
      box.addEventListener("pointermove", move);
      box.addEventListener("pointerup", () => box.removeEventListener("pointermove", move), { once: true });
    });
  }
  // where the picture really is inside the player (it can have black bars)
  const W = v.clientWidth, H = v.clientHeight, k = Math.min(W / v.videoWidth, H / v.videoHeight);
  const pw = v.videoWidth * k, ph = v.videoHeight * k;
  Object.assign(f.style, { left: v.offsetLeft + (W - pw) / 2 + "px", top: v.offsetTop + (H - ph) / 2 + "px", width: pw + "px", height: ph + "px" });
  const box = f.firstElementChild, fit = t.vertical === "fit";
  f.classList.toggle("fit", fit);
  const bw = Math.min(pw, ph * 9 / 16);
  box.style.width = bw + "px";
  box.style.transform = `translateX(${(pw - bw) * t.vx}px)`;
  f._mode = t.vertical;
  if (swap && window.VHM && !VHM.calm()) f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: VHM.EASE });
  box.querySelector("span").textContent = fit ? "The whole picture fits, blurred above and below" : "Drag to pick what stays";
}
addEventListener("resize", () => { if (CL.trim) clTrimFrame(); });
