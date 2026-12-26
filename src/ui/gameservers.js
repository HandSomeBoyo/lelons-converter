// (3.14.0) The Servers page (gameservers.js; servers.js is Chat's servers): your own Minecraft server for you and your friends, made in a few clicks.
// The server runs on this PC; friends join through a free address (playit.gg) or, on the same Wi-Fi, this
// PC's own address. Mods and plugins come from Modrinth. See gameservers.py.
// Managers: VaultHub friends you add can run your server from their own VaultHub, while your PC is on (gsshare.py).
// Uses $, api() from app.js, callToast() from callplus.js, recSure() from games.js.

const GS = { view: "list", list: [], lan: "", id: "", tab: "console", srv: null, log: [], since: 0, timer: 0, busy: false,
  form: null, versions: {}, mods: [], modQuery: "", modBusy: "", updates: null, stick: true, shared: [], sharedAt: 0, remote: false, tick: 0,
  app: {}, old: [], oldHere: false, oldPc: "", oldAt: 0, move: null,
  packs: null, packQuery: "", packBusy: "", gameQuery: "", players: null, world: null, worldSeed: "", worldType: "normal" };
// The games VaultHub can make servers for (the New server page lets you search them; more can come later).
const GS_GAMES = [{ id: "minecraft", name: "Minecraft: Java Edition", about: "Vanilla, Fabric and Forge mods, or Paper plugins", tags: "minecraft java mc mods" }];

const gsIcon = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const GS_I = {
  cube: gsIcon('<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>', 1.8),
  copy: gsIcon('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  plus: gsIcon('<path d="M12 5v14M5 12h14"/>'),
  back: gsIcon('<path d="M15 5l-7 7 7 7"/>'),
  pc: gsIcon('<rect x="3" y="4" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 16v4"/>', 1.8),
  cloud: gsIcon('<path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 9.5 4.25 4.25 0 0 0 7 18z"/>', 1.8),
  folder: gsIcon('<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  x: gsIcon('<path d="M6 6l12 12M18 6 6 18"/>'),
  gear: gsIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>', 1.7),
  map: gsIcon('<path d="M9 4 3.5 6.5v13L9 17l6 2.5 5.5-2.5v-13L15 6.5z"/><path d="M9 4v13M15 6.5v13"/>', 1.8),
  check: gsIcon('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  down: gsIcon('<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>'),
  search: gsIcon('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
};
const gsEsc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const GS_KIND = { vanilla: "Vanilla", fabric: "Fabric", forge: "Forge", paper: "Paper" };
const GS_STATE = { setup: "Setting up", stopped: "Stopped", starting: "Starting", running: "Running", stopping: "Stopping", error: "Needs a look", offline: "PC is off" };
const gsToast = (t) => (typeof callToast === "function" ? callToast(t) : null);
const gsColor = (name) => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 45% 58%)`; };
const gsFace = (name) => `<i class="gs-face" style="background:${gsColor(name)}">${gsEsc(String(name).slice(0, 1).toUpperCase())}</i>`;

function gsAgo(sec) {
  if (!sec) return "";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
}
function gsWhen(at) {
  if (!at) return "Never";
  const d = new Date(at * 1000), now = new Date();
  const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (d.getTime() >= day) return "Today " + t;
  if (d.getTime() >= day - 86400000) return "Yesterday " + t;
  return d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + t;
}
const gsMb = (b) => (b > 1073741824 ? (b / 1073741824).toFixed(1) + " GB" : Math.max(0.1, b / 1048576).toFixed(1) + " MB");
const gsNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(n));

// A server a friend shared with you: the same actions go to their PC (through the database), see gsshare.py.
const gsIsShared = (id) => !!id && GS.shared.some((x) => x.id === id);
// (3.17.0) A server on your server PC (the Storage server): the same actions go there, see storage.gs_here.
const gsIsOld = (id) => !!id && GS.old.some((x) => x.id === id);
function gsCall(action, body = {}) {
  let path = action, send = body;
  if (action !== "old-move" && action !== "old-move-status" && (gsIsOld(body.id) || body.where === "old")) {
    return api("/api/gs-old", { action, data: body }).catch(() => ({ ok: false, error: "VaultHub didn't answer. Try again." }));
  }
  if (gsIsShared(body.id) && action !== "remote-leave") {
    if (action === "get") path = "remote-get";
    else { path = "remote-do"; send = { id: body.id, action, data: body }; }
  }
  return api("/api/gs-" + path, send).catch(() => ({ ok: false, error: "VaultHub didn't answer. Try again." }));
}

function gsPill(s) {
  const st = s.state;
  const dot = st === "running" ? "" : st === "error" ? " bad" : st === "stopped" || st === "offline" ? " off" : " wait";
  const extra = st === "running" && s.uptime ? ` · ${gsAgo(s.uptime)}` : st === "setup" && s.setup && s.setup.progress ? ` · ${s.setup.progress}%` : "";
  return `<span class="gs-pill"><span class="gs-dot${dot}"></span>${GS_STATE[st] || st}${extra}</span>`;
}
const gsWhat = (s) => s.game === "ark" ? gsArkWhat(s) : !s.mc ? "" : `Minecraft ${gsEsc(s.mc)} · ${GS_KIND[s.kind] || ""}${s.mods ? ` · ${s.mods} ${s.kind === "paper" ? "plugin" : "mod"}${s.mods === 1 ? "" : "s"}` : ""}`;
const gsAddr = (a, title = "Copy") => (a ? `<span class="gs-addr"><span class="v" title="${gsEsc(a)}">${gsEsc(a)}</span><button type="button" data-copy="${gsEsc(a)}" title="${title}">${GS_I.copy}</button></span>` : "");

// ---------------------------------------------------------------- (3.22.0) motion between this page's views
// A new view (list, a server, Mods) rises in; a new tab slides in from its side while the tab pill glides over;
// a server that starts or stops pops its status; new console lines slide in; numbers count up when a server opens.
// The page's own opening is pagemotion.js's rise. Polls that redraw the same view don't animate anything.
const GSM = { key: "", sub: "", state: "", logT: 0, from: null, swFrom: null, cards: 0 };
function gsmRect(sel) { const el = document.querySelector("#serversTab " + sel); return el ? el.getBoundingClientRect() : null; }
function gsmGlide(el, from) {
  if (!el || !from) return;
  const to = el.getBoundingClientRect();
  if (!to.width || !from.width) return;
  el.animate([{ transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` }, { transform: "none" }], { duration: 380, easing: VHM.SHEET, pseudoElement: "::before" });
}
// Call right after the page is redrawn. key: which view, sub: which tab in it, order: the tabs (for the slide's side).
function gsmAfter(key, sub, order = []) {
  const page = $("serversTab"), was = GSM.key, wasSub = GSM.sub, from = GSM.from, sw = GSM.swFrom;
  GSM.key = key; GSM.sub = sub; GSM.from = null; GSM.swFrom = null;
  if (!window.VHM || VHM.calm() || page.hidden) return "";
  if (sw) gsmGlide(page.querySelector(".mp-switch button.on"), sw);
  if (!was) return "open";
  if (was !== key) {
    const parts = [...page.children].map((el) => (el.classList.contains("mp-top") ? el.querySelector(".headline") : el)).filter(Boolean);
    VHM.stagger(parts, { y: 12, step: 36, dur: 480 });
    return "view";
  }
  if (wasSub !== sub) {
    gsmGlide(page.querySelector(".gs-tabs button.on"), from);
    const dir = Math.sign(order.indexOf(sub) - order.indexOf(wasSub)) || 0;
    let el = page.querySelector(".gs-tabs");
    while (el && (el = el.nextElementSibling)) el.animate([{ opacity: 0, transform: `translateX(${dir * 16}px)` }, { opacity: 1, transform: "none" }], { duration: 320, easing: VHM.EASE });
    return "tab";
  }
  return "";
}
// The big numbers in "How it's doing" count up (only the plain ones: 18.4, 34%, 2.8 GB...)
function gsmCount(page) {
  page.querySelectorAll(".gs-stat b").forEach((b) => {
    const tn = b.firstChild, m = tn && tn.nodeType === 3 && /^(\d+(?:\.\d+)?)(%| GB| MB)?$/.exec(tn.textContent);
    if (!m) return;
    const dec = (m[1].split(".")[1] || "").length, suf = m[2] || "", span = document.createElement("span");
    b.replaceChild(span, tn);
    VHM.countUp(span, +m[1], { from: 0, dur: 700, fmt: (n) => n.toFixed(dec) + suf });
  });
}

// ---------------------------------------------------------------- the list

async function gsLoadList() {
  if (GS.listing) return;
  GS.listing = true;
  const res = await gsCall("list").finally(() => { GS.listing = false; });
  if (!res.ok) return;
  GS.list = res.servers; GS.lan = res.lan; GS.app = res.app || {}; GS.listed = true;
  if (GS.view === "list") gsDrawList();
  if (Date.now() - GS.sharedAt > 6000) gsLoadShared();
  if (Date.now() - GS.oldAt > 6000) gsLoadOld();
}

async function gsLoadOld() {
  GS.oldAt = Date.now();
  const res = await gsCall("old-list");
  if (!res.ok) return;
  const was = JSON.stringify([GS.oldHere, GS.old]);
  GS.oldHere = !!res.here; GS.old = res.servers || []; GS.oldPc = res.pc || "";
  if (GS.view === "list" && was !== JSON.stringify([GS.oldHere, GS.old])) gsDrawList();
}

async function gsLoadShared() {
  GS.sharedAt = Date.now();
  const res = await gsCall("remote-list");
  if (!res.ok) return;
  GS.shared = res.servers.map((x) => ({ ...(x.online ? x.status : {}), id: x.id, name: x.name, owner: x.owner, state: x.online ? (x.status.state || "stopped") : "offline" }));
  if (GS.view === "list") gsDrawList();
}

// Why the server stopped by itself, in plain words, with what to do about it
function gsCrashCard(s) {
  const c = s.crash;
  if (!c || !c.why) return s.error ? `<div class="gs-note bad">${gsEsc(s.error)}</div>` : "";
  return `<div class="gs-card gs-crash"><div class="t"><b>${gsEsc(c.why)}</b><span>${gsEsc(c.fix)}</span></div>
    <div class="gs-crash-btns">${c.mod ? `<button type="button" class="gs-btn" data-crash-off="${gsEsc(c.mod.project)}">Turn off ${gsEsc(c.mod.title)}</button>` : ""}
      <button type="button" class="gs-btn go" data-start="${s.id}">${GS_I.play}Start again</button></div></div>`;
}

// The server's own picture (if it has one), else the cube
function gsSrvIcon(s) {
  return s.icon && s.icon.startsWith("data:image/png;base64,") ? `<div class="gs-ico pic"><img src="${s.icon}" alt=""></div>` : `<div class="gs-ico">${s.game === "ark" ? GS_I.ark : GS_I.cube}</div>`;
}

// Any picture -> a 64x64 PNG (cropped to a square from the middle), which is what Minecraft wants
function gsPickIcon() {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = "image/png,image/jpeg,image/gif,image/webp,image/bmp";
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = async () => {
      URL.revokeObjectURL(url);
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const x = c.getContext("2d"), side = Math.min(img.width, img.height);
      x.imageSmoothingEnabled = side > 64;
      x.imageSmoothingQuality = "high";
      x.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 64, 64);
      const res = await gsDo("icon-set", { png: c.toDataURL("image/png") });
      if (res) gsToast(GS.srv && GS.srv.state === "running" ? "Saved. Friends see it after the next restart." : "Saved. Friends see it in their server list.");
    };
    img.onerror = () => { URL.revokeObjectURL(url); gsToast("That picture didn't work. Try another one."); };
    img.src = url;
  };
  inp.click();
}

// First time on the page: how it works, in 3 steps
function gsFirstSteps() {
  const steps = [
    ...(gsCanMake() ? [["Make a server", "Press New server above and pick a game: Minecraft or ARK. Add mods if you like. Everything it needs is downloaded for you."]]
      : [["Get VaultServer", "It's in Apps, and turns a PC into a server. Use the PC that can stay on."], ["Make a server", "Press New server above and pick a game: Minecraft or ARK. Add mods if you like."]]),
    ["Get a free address", "Start the server and press Get a free address. Sign in to playit.gg (guest is fine, no card). You only do this once."],
    ["Send it to your friends", "They paste it in the game (Minecraft: Multiplayer > Add Server). The PC that runs it needs to be on while they play."],
  ];
  return `<div class="gs-card gs-first"><span class="gs-first-ico">${GS_I.cube}</span><b>No servers yet</b><small class="gs-muted">Your own server for you and your friends takes a few minutes. Here's how it works.</small>
    <ol>${steps.map(([h, p], i) => `<li><i>${i + 1}</i><div><b>${h}</b><span>${p}</span></div></li>`).join("")}</ol></div>`;
}

function gsDrawList() {
  const page = $("serversTab");
  // (3.25.0) what a stopped server's card says: how many can play, and its last backup
  const idle = (s) => s.state === "stopped" ? `<span>Up to ${s.maxPlayers || 10} players${s.lastBackup ? ` · Backed up ${gsWhen(s.lastBackup).replace(/,?\s*\d{1,2}[:.]\d{2}.*$/, "").replace(/^(Today|Yesterday)/, (m) => m.toLowerCase())}` : ""}</span>` : "";
  const row = (s) => `
    <div class="gs-card gs-srv vh-lift st-${gsEsc(s.state)}" data-open="${s.id}">
      ${gsSrvIcon(s)}
      <div class="t"><b>${gsEsc(s.name)}</b><small>${gsPill(s)}<span>${gsWhat(s)}</span>${s.state === "running" ? `<span>${s.players.length} of ${s.maxPlayers} playing</span>` : idle(s)}</small></div>
      ${s.state === "running" ? gsAddr(s.address) : ""}
      ${s.state === "stopped" ? `<button type="button" class="gs-btn go" data-start="${s.id}">${GS_I.play}Start</button>` : `<button type="button" class="gs-btn" data-open="${s.id}">Open</button>`}
    </div>`;
  const rows = GS.list.map(row).join("");
  const old = GS.old.map(row).join("");
  const shared = GS.shared.map((s) => `
    <div class="gs-card gs-srv vh-lift st-${gsEsc(s.state)}" data-open="${s.id}">
      <div class="gs-ico">${gsFace(s.owner)}</div>
      <div class="t"><b>${gsEsc(s.name)}</b><small>${gsPill(s)}<span>${gsEsc(s.owner)}'s server</span>${s.state === "running" ? `<span>${(s.players || []).length} of ${s.maxPlayers} playing</span>` : ""}</small></div>
      ${s.state === "running" ? gsAddr(s.address) : ""}
      <button type="button" class="gs-btn" data-open="${s.id}">Open</button>
    </div>`).join("");
  const none = !rows && !shared && !old && GS.listed;
  const keep = document.activeElement && document.activeElement.id, caret = keep && $(keep) && $(keep).selectionStart;
  const html = `<div class="mp-top"><h1 class="headline">Servers/Mods. <i class="beta-tag" title="Still being worked on">Beta</i><br><em>Your own game servers, and mods for your games.</em></h1></div>
    <div class="gsx-sec"><div><h3>Your servers</h3><small>Run a Minecraft or ARK server on your PC for you and your friends.</small></div>
      <button type="button" class="gs-btn ${none ? "go" : ""} vh-press" id="gsNew">${GS_I.plus}New server</button></div>
    ${gsAppNote()}
    <div class="gs-list">${old ? `<p class="gs-sub">On your server PC <span class="gs-muted">${gsEsc(GS.oldPc || "Storage server")}</span></p>${old}${rows ? `<p class="gs-sub">On this PC</p>` : ""}` : ""}${rows || (none ? gsFirstSteps() : "")}
    ${shared ? `<p class="gs-sub">Shared with you <span class="gs-muted">You're a manager</span></p>${shared}` : ""}</div>
    ${typeof mpGamesHtml === "function" ? mpGamesHtml() : ""}`;
  // (3.25.0) the list asks every 1.5 s: only redraw when something changed (keeps pictures, hover and typing)
  if (GSM.key === "list" && GSM.listHtml === html && page.querySelector(".gs-list")) return;
  GSM.listHtml = html;
  page.innerHTML = html;
  if (keep && $(keep)) { const el = $(keep); el.focus(); try { el.setSelectionRange(caret, caret); } catch (e) { /* (not a text box) */ } }
  // (3.22.0) the cards rise in when the list first fills (the page itself is already open)
  const cards = page.querySelectorAll(".gsx-sec, .gs-srv, .gs-first, .mp-game");
  const how = gsmAfter("list", "");
  if (!how && !GSM.cards && cards.length && window.VHM) VHM.stagger(cards, { y: 10, step: 40, dur: 480 });
  GSM.cards = cards.length;
}

// ---------------------------------------------------------------- VaultServer (the app that runs them, see apps.js)

// New servers only run in VaultServer: the one on this PC, or on your server PC.
const gsCanMake = () => !!(GS.app.ready || GS.oldHere);

function gsAppNote() {
  const a = GS.app, note = (b, t, btn) => `<div class="vs-note"><div><b>${b}</b><small>${t}</small></div>${btn}</div>`;
  if (!a.windows) return "";
  if (a.installed && !a.ready) return note("VaultServer isn't running on this PC", "Your game servers live in there. Open it to see them here.", `<button type="button" class="gs-btn go" data-vs-open>Open VaultServer</button>`);
  if (!a.left) return "";
  return note(a.left === 1 ? "This server still runs in VaultHub" : `${a.left} servers still run in VaultHub`, "Move to VaultServer, and they keep running with VaultHub closed. Worlds and mods come along.",
    a.ready ? `<button type="button" class="gs-btn go" data-vs-open>Move them in VaultServer</button>` : `<button type="button" class="gs-btn go" data-go-apps>Get VaultServer</button>`);
}

function gsDrawNeed() {
  const a = GS.app, mac = GS.listed && !a.windows;
  $("serversTab").innerHTML = `
    <div class="gs-crumb"><button type="button" class="gs-btn icon" data-back title="Back">${GS_I.back}</button></div>
    <h1 class="headline">New server.<br><em>First, a PC that runs it.</em></h1>
    <div class="gs-wiz"><div class="gs-card gs-first"><span class="gs-first-ico">${GS_I.cube}</span><b>${a.installed ? "Open VaultServer first" : "Get VaultServer first"}</b>
      <small class="gs-muted">${mac ? "Game servers run in VaultServer, on a Windows PC. Install VaultHub there, get VaultServer from its Apps page, and make servers from here."
    : a.installed ? "It's on this PC, but it isn't running or its setup isn't finished." : "It's the app that turns a PC into a server. Your game servers run in there, also with VaultHub closed. You still make and run them from this page."}</small>
      ${mac ? "" : `<div class="gs-foot"><button type="button" class="gs-btn go" ${a.installed ? "data-vs-open>Open VaultServer" : "data-go-apps>Get VaultServer"}</button></div>`}</div></div>`;
  gsmAfter("new:need", "");
}

// ---------------------------------------------------------------- making a server

async function gsVersions(kind) {
  if (GS.versions[kind]) return GS.versions[kind];
  const res = await gsCall("versions", { kind });
  if (!res.ok) { gsToast(res.error); return []; }
  return (GS.versions[kind] = res.versions);
}

async function gsOpenNew() {
  GS.view = "new";
  if (!GS.listed) await gsLoadList();
  if (!gsCanMake()) await gsLoadOld(); // (the server PC may not have answered yet)
  if (GS.view !== "new") return;
  if (!gsCanMake()) return gsDrawNeed();
  GS.form = GS.form || { game: "", name: "", kind: "vanilla", mc: "", me: loadPref("gsMe") || "", eula: false, where: GS.oldHere ? "old" : "here" };
  gsDrawNew();
  if (GS.form.game !== "minecraft") return;
  const v = await gsVersions(GS.form.kind);
  if (!GS.form.mc || !v.includes(GS.form.mc)) GS.form.mc = v[0] || "";
  if (GS.view === "new") gsDrawNew();
}

// Step 1: which game. Only Minecraft for now.
function gsDrawGames() {
  const q = GS.gameQuery.trim().toLowerCase(), typing = document.activeElement && document.activeElement.id === "gsGameSearch";
  const games = GS_GAMES.filter((g) => !q || (g.name + " " + g.tags).toLowerCase().includes(q));
  $("serversTab").innerHTML = `
    <div class="gs-crumb"><button type="button" class="gs-btn icon" data-back title="Back">${GS_I.back}</button></div>
    <h1 class="headline">New server.<br><em>Which game is it for?</em></h1>
    <div class="gs-wiz gs-games">
      <div class="gs-searchbox">${GS_I.search}<input id="gsGameSearch" placeholder="Search games" value="${gsEsc(GS.gameQuery)}" autocomplete="off"></div>
      <div class="gs-gamegrid">${games.map((g) => `<button type="button" class="gs-game" data-game="${g.id}"><span class="gs-ico">${GS_I[g.id] || GS_I.cube}</span>
          <span class="t"><b>${gsEsc(g.name)}</b><small>${gsEsc(g.about)}</small></span></button>`).join("")
        || `<div class="gs-empty"><b>Not yet</b><span>VaultHub makes Minecraft and ARK servers for now. More games can come later.</span></div>`}</div>
      <small class="gs-muted">More games are coming later.</small>
    </div>`;
  const i = $("gsGameSearch");
  if (typing) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  gsmAfter("new:games", "");
}

function gsDrawNew() {
  if (!GS.form.game) return gsDrawGames();
  const f = GS.form, v = GS.versions[f.kind];
  const seg = (key, opts) => `<span class="gs-seg" data-seg="${key}">${opts.map(([val, label]) => `<button type="button" data-v="${val}" class="${f[key] === val ? "on" : ""}">${label}</button>`).join("")}</span>`;
  $("serversTab").innerHTML = `
    <div class="gs-crumb"><button type="button" class="gs-btn icon" data-back title="Back">${GS_I.back}</button></div>
    <h1 class="headline">New server.<br><em>A few picks and you're playing.</em></h1>
    <div class="gs-wiz">
      <div class="gs-picked"><span class="gs-ico">${GS_I[f.game] || GS_I.cube}</span><b>${gsEsc((GS_GAMES.find((g) => g.id === f.game) || {}).name || "")}</b><button type="button" class="gs-link" data-game-change>Change</button></div>
      ${GS.oldHere ? `<div class="gs-step">Where it runs</div>
      ${GS.app.ready ? seg("where", [["old", "Server PC"], ["here", "This PC"]]) : ""}
      <small class="gs-muted">${f.where === "old" ? `Runs on ${gsEsc(GS.oldPc || "your server PC")}, so this PC stays free for games. You run it from here.` : "Runs on this PC while it's on."}</small>` : ""}
      ${f.game === "ark" ? gsArkNewForm(f, seg) : `<div class="gs-step">Name</div>
      <input class="gs-input" id="gsName" maxlength="40" placeholder="Like: Lelon SMP" value="${gsEsc(f.name)}">
      <div class="gs-step">Type</div>
      ${seg("kind", [["vanilla", "Vanilla"], ["fabric", "Fabric (mods)"], ["forge", "Forge (mods)"], ["paper", "Paper (plugins)"]])}
      <div class="gs-step">Minecraft version</div>
      <select class="gs-select" id="gsVer">${v ? v.map((x, i) => `<option value="${x}"${x === f.mc ? " selected" : ""}>${x}${i === 0 ? " (newest)" : ""}</option>`).join("") : "<option>Loading...</option>"}</select>
      <div class="gs-step">Your Minecraft name</div>
      <input class="gs-input" id="gsMe" maxlength="16" placeholder="So you can always join and use commands" value="${gsEsc(f.me)}">
      <label class="gs-check"><input type="checkbox" id="gsEula"${f.eula ? " checked" : ""}><span>I agree to <a href="https://aka.ms/MinecraftEULA" target="_blank" rel="noopener">Minecraft's EULA</a> (everyone who runs a server has to).</span></label>`}
      <div class="gs-foot"><span class="gs-muted">${f.game === "ark" ? "You can leave this page while it downloads." : "The first time takes a few minutes: VaultHub gets Java and the server."}</span>
        <button type="button" class="gs-btn" data-back>Cancel</button><button type="button" class="gs-btn go" id="gsMake">Make server</button></div>
    </div>`;
  gsmAfter("new:" + f.game, "");
}

function gsKeepForm() {
  const f = GS.form;
  if (!f || !$("gsName")) return;
  if (f.game === "ark") { f.name = $("gsName").value; return gsArkKeepForm(f); }
  f.name = $("gsName").value; f.me = $("gsMe").value; f.eula = $("gsEula").checked; if ($("gsVer").value) f.mc = $("gsVer").value;
}

async function gsMake(btn) {
  const f = GS.form;
  if (f.game === "ark") {
    f.name = $("gsName").value.trim(); gsArkKeepForm(f);
    btn.disabled = true;
    const onOld = GS.oldHere && f.where === "old";
    const res = await gsCall("create", { game: "ark", name: f.name, map: f.map, password: f.password || "", where: onOld ? "old" : "" });
    btn.disabled = false;
    if (!res.ok) return gsToast(res.error);
    if (onOld) GS.old.push(res.server);
    GS.form = null;
    return gsOpenServer(res.server.id);
  }
  f.name = $("gsName").value.trim(); f.me = $("gsMe").value.trim(); f.eula = $("gsEula").checked; f.mc = $("gsVer").value;
  if (!f.eula) return gsToast("Tick the box to agree to Minecraft's EULA first.");
  if (f.me && !/^[A-Za-z0-9_]{2,16}$/.test(f.me)) return gsToast("That isn't a Minecraft name (2 to 16 letters, numbers or _).");
  btn.disabled = true;
  const onOld = GS.oldHere && f.where === "old";
  const res = await gsCall("create", { name: f.name, kind: f.kind, mc: f.mc, me: f.me, eula: true, where: onOld ? "old" : "" });
  btn.disabled = false;
  if (!res.ok) return gsToast(res.error);
  if (onOld) GS.old.push(res.server);
  if (f.me) savePref("gsMe", f.me);
  GS.form = null;
  gsOpenServer(res.server.id);
}

// ---------------------------------------------------------------- one server

function gsOpenServer(id, tab) {
  if (GS.id !== id) { GS.players = null; GS.world = null; GS.log = []; GS.since = 0; GS.srv = null; GS.mods = []; GS.updates = null; GS.modQuery = ""; GS.packs = null; GS.packQuery = ""; GS.arkFound = null; GS.arkQuery = ""; }
  GS.view = "server"; GS.id = id; GS.tab = tab || GS.tab || "overview"; GS.stick = true; GS.remote = gsIsShared(id);
  gsLoadServer(true);
}

async function gsLoadServer(draw) {
  const id = GS.id;
  // (3.19.0) a slow answer (a server on the server PC, through Tailscale's relay) no longer piles up more asks
  if (!draw && GS.asking === id) return;
  GS.asking = id;
  const res = await gsCall("get", { id, since: GS.since }).finally(() => { if (GS.asking === id) GS.asking = ""; });
  if (GS.view !== "server" || GS.id !== id) return;
  if (!res.ok) { GS.view = "list"; gsDrawList(); return gsToast(res.error); }
  const s = res.server, old = GS.srv;
  s.onOld = gsIsOld(id);
  GS.log.push(...s.log); GS.log = GS.log.slice(-600);
  if (s.log.length) GS.since = s.log[s.log.length - 1][0];
  GS.srv = s;
  const sig = (x) => x && JSON.stringify([x.map, x.pack, x.remote, x.managers, x.canShare, x.waiting, x.state, x.players, x.address, x.tunnelNote, x.playit, x.settings, x.allowed, x.ops, x.modList, x.backups, x.backingUp, x.knocked, x.setup, x.error, x.crash, x.icon, x.name, x.arkMods, x.arkMap, x.joinIp, x.lag, Math.floor(x.uptime / 60), Math.round(x.memMb / 100)]);
  if (draw || sig(old) !== sig(s)) gsDrawServer();
  else if (s.log.length) gsDrawLog();
}

function gsDrawServer() {
  const s = GS.srv;
  if (!s) return;
  const page = $("serversTab");
  const keepSearch = document.activeElement && document.activeElement.id;
  if (GSM.key === "server:" + s.id) GSM.from = gsmRect(".gs-tabs button.on");
  // (3.25.0) 5 tabs: Players and the lag finder are in Overview, the map and backups in World
  const tabs = gsIsArk(s) ? gsArkTabs() : [["overview", "Overview"], ["console", "Console"], ...(s.kind !== "vanilla" ? [["mods", s.kind === "paper" ? "Plugins" : "Mods"]] : []),
    ["world", "World"], ["settings", "Settings"]];
  GS.tab = { players: "overview", map: "world", backups: "world" }[GS.tab] || GS.tab;
  if (GS.tab === "lag" && gsIsArk(s)) GS.tab = "overview";
  if (!tabs.some((t) => t[0] === GS.tab) && GS.tab !== "lag") GS.tab = "overview";
  const tabOn = GS.tab === "lag" ? "overview" : GS.tab;
  const running = s.state === "running", busy = ["starting", "stopping", "setup"].includes(s.state);
  const rm = s.remote;
  const sub = `${gsPill(s)}${rm ? `<span>${gsEsc(rm.owner)}'s server</span>` : ""}<span>${gsWhat(s)}</span>`;
  const btn = running || s.state === "starting" ? `<button type="button" class="gs-btn" data-stop>${GS_I.stop}Stop</button>`
    : s.state === "error" && !s.setup.step && (s.needsSetup || s.error.startsWith("Setting up")) ? `<button type="button" class="gs-btn go" data-retry>Try again</button>`
    : busy ? `<button type="button" class="gs-btn" disabled>${GS_STATE[s.state]}...</button>`
    : s.state === "offline" || s.waiting || (s.state === "error" && s.crash) ? ""
    : `<button type="button" class="gs-btn go" data-start="${s.id}">${GS_I.play}Start</button>`;
  let body = "";
  if (s.state === "offline") {
    body = `<div class="gs-card gs-setup"><b>${gsEsc(rm.owner)}'s PC or VaultHub is off</b><small>You can manage this server while their PC is on and VaultHub is open. This page updates by itself.</small></div>`;
  } else if (s.waiting) {
    body = `<div class="gs-card gs-setup"><b>Getting the server from ${gsEsc(rm.owner)}'s PC...</b><div class="gs-bar"><i class="wait" style="width:30%"></i></div><small>This takes a few seconds.</small></div>`;
  } else if (s.state === "setup") {
    body = `<div class="gs-card gs-setup"><b>${gsEsc(s.setup.step || "Setting up")}...</b><div class="gs-bar"><i style="width:${s.setup.progress || 2}%"></i></div><small>This only happens once. You can leave this page; it keeps going.</small></div>`;
  } else if (gsIsArk(s)) body = ({ overview: gsArkOverview, console: gsArkConsole, mods: gsArkMods, settings: gsArkSettings }[GS.tab] || gsBackupsView)(s);
  else if (GS.tab === "overview") body = gsOverview(s);
  else if (GS.tab === "console") body = gsConsole(s);
  else if (GS.tab === "mods") body = gsModsView(s);
  else if (GS.tab === "lag") body = `<button type="button" class="gs-link gsx-back" data-tab-go="overview">${GS_I.back}Overview</button>${gsLagView(s)}`;
  else if (GS.tab === "settings") body = gsSettingsView(s);
  else body = `<div id="gsWorldBox">${gsWorldView(s)}</div>${s.kind !== "vanilla" ? `<p class="gsx-h">Live map</p>${gsMapView(s)}` : ""}<p class="gsx-h">Backups</p>${gsBackupsView(s)}`;
  page.innerHTML = `
    <div class="gs-head st-${gsEsc(s.state)}"><button type="button" class="gs-btn icon vh-press" data-back title="Back">${GS_I.back}</button>${gsSrvIcon(s)}
      <div class="t"><h2>${gsEsc(s.name)}</h2><small>${sub}</small></div>${running ? gsAddr(s.address) : ""}${btn}</div>
    ${s.state === "error" ? gsCrashCard(s) : ""}
    ${s.state !== "setup" && s.state !== "offline" && !s.waiting ? `<div class="gs-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" data-tab="${k}" class="${tabOn === k ? "on" : ""}">${l}</button>`).join("")}</div>` : ""}
    ${body}`;
  const sameSrv = GSM.key === "server:" + s.id, was = GSM.state;
  if (!sameSrv) GSM.logT = 0;
  if (GS.tab === "console") gsDrawLog();
  // (3.25.0) the first time a tab that needs more shows (also when another page opened the server on it)
  if (!gsIsArk(s) && s.state !== "offline" && !s.waiting && GSM.need !== s.id + GS.tab) {
    GSM.need = s.id + GS.tab;
    if (GS.tab === "overview" && !GS.players) gsLoadPlayers();
    if (GS.tab === "world" && !GS.world) gsLoadWorld();
  }
  const how = gsmAfter("server:" + s.id, tabOn, tabs.map((t) => t[0]));
  GSM.state = s.state;
  if (window.VHM && !VHM.calm()) {
    if ((how === "open" || how === "view" || how === "tab") && GS.tab === "overview") gsmCount(page);
    if (sameSrv && was && was !== s.state) page.querySelectorAll(".gs-head .gs-pill, .gs-head > .gs-btn:last-child, .gs-head .gs-addr").forEach((el) => VHM.pop(el, { from: .9, dur: 420 }));
  }
  if (["gsModSearch", "gsPackSearch", "gsSeed", "gsArkSearch"].includes(keepSearch) && $(keepSearch)) { const i = $(keepSearch); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  if (keepSearch === "gsCmd" && $("gsCmd")) $("gsCmd").focus();
}

// (3.25.0) Overview: how to join, who's on, how it's doing, and everyone who has played. Even a stopped server
// shows something useful here (the old Console tab was a big empty box until it ran).
function gsJoinCard(s) {
  const running = s.state === "running";
  return `<div class="gs-card"><p class="gs-cardh">Friends join with</p>
      ${running ? (s.address ? `<div class="gs-join"><small>Anywhere</small>${gsAddr(s.address)}</div>` : gsAnywhere(s))
        : `<div class="gs-join"><small>Anywhere</small><span class="gs-muted">${s.settings.share ? "The address shows here when the server runs." : "Turned off in Settings"}</span></div>`}
      ${s.lan ? `<div class="gs-join"><small>Same Wi-Fi only</small>${gsAddr(s.lan)}</div>` : ""}
      <small class="gs-muted">In Minecraft: Multiplayer > Add Server, and paste the address.</small>
      ${running && s.address && typeof chatShareServer === "function" ? `<button type="button" class="gs-link gs-share-chat" data-share-chat>Share in chat</button>` : ""}</div>`;
}

function gsOnlineCard(s) {
  const running = s.state === "running";
  const knock = (s.knocked || []).length ? `<div class="gs-card gs-knock"><p class="gs-cardh">Tried to join</p>
      ${s.knocked.map((n) => `<div class="gs-pl">${gsFace(n)}<span>${gsEsc(n)}</span><button type="button" class="gs-btn go" data-allow-name="${gsEsc(n)}">Let in</button></div>`).join("")}
      <small class="gs-muted">They're not on your Allowed players list yet.</small></div>` : "";
  return `${knock}<div class="gs-card"><p class="gs-cardh">Online now <span class="gs-muted">${s.players.length} of ${s.maxPlayers}</span></p>
      ${s.players.length ? s.players.map((p) => `<div class="gs-pl">${gsFace(p)}<span>${gsEsc(p)}</span>${(s.ops || []).some((o) => o.toLowerCase() === p.toLowerCase()) ? "<em>Op</em>" : ""}<button type="button" class="gs-link" data-kick="${gsEsc(p)}">Kick</button></div>`).join("")
        : `<small class="gs-muted">${running ? "Nobody yet." : s.state === "starting" ? "Starting up..." : "Start the server to play."}</small>`}</div>`;
}

function gsOverview(s) {
  const running = s.state === "running";
  const lag = s.remote ? "" : `<div class="gs-card"><p class="gs-cardh">Laggy?</p><small class="gs-muted">The lag finder looks inside the running server and tells you what slows it down.</small>
      <button type="button" class="gs-btn gs-retry" data-tab-go="lag">Find the lag</button></div>`;
  return `${running ? `<div class="gs-statrow">${gsStatsCard(s)}</div>` : ""}<div class="gs-row"><div class="gs-grow gs-col" id="gsPlMain">${gsPlayersMain(s)}</div>
    <div class="gs-side">${gsJoinCard(s)}${gsOnlineCard(s)}<div class="gs-col" id="gsPlSide">${gsPlayersSide(s)}</div>${lag}</div></div>`;
}

function gsConsole(s) {
  const running = s.state === "running";
  return `<div class="gs-con gsx-con"><div class="lines" id="gsLines"></div>
      <input id="gsCmd" placeholder="${running ? "Type a command, like time set day" : "Start the server to type commands"}" ${running ? "" : "disabled"} autocomplete="off" spellcheck="false"></div>`;
}

// The "Anywhere" address while there isn't one yet: set up playit.gg once, or say what's going on.
function gsAnywhere(s) {
  const p = s.playit || {};
  const line = (text) => `<div class="gs-join"><small>Anywhere</small><span class="gs-muted">${gsEsc(text)}</span></div>`;
  if (s.remote) return line(s.settings.share ? s.tunnelNote || "Not ready yet. The owner's PC gets it from playit.gg." : "Turned off in Settings");
  if (!s.settings.share) return line("Turned off in Settings") + `<button type="button" class="gs-link gs-retry" data-share-retry>Turn the free address on</button>`;
  if (!p.ready && p.claimUrl) return line(s.onOld ? "Finish in your browser: sign in to playit.gg and press Add agent / Approve. This gives your server PC its own playit, so this PC doesn't need playit open." : "Finish in your browser: sign in to playit.gg (or pick guest) and press Add agent / Approve.")
    + `<button type="button" class="gs-link gs-retry" data-playit-setup>Open the playit.gg page again</button>`;
  if (!p.ready) return `<div class="gs-join"><small>Anywhere</small><span class="gs-muted">${gsEsc(p.note || "Get a free address from playit.gg so friends anywhere can join. One time only, no card.")}</span></div>
      <button type="button" class="gs-btn go gs-retry" data-playit-setup>Get a free address</button>`;
  if (s.tunnelNote) return line(s.tunnelNote) + `<button type="button" class="gs-link gs-retry" data-share-retry>Try again</button>`;
  return line("Getting the address from playit.gg...");
}

// ---- how it's doing

function gsSpark(values, max) {
  const v = values.map((x) => (typeof x === "number" ? x : null));
  if (v.filter((x) => x !== null).length < 2) return "";
  const top = max || Math.max(1, ...v.filter((x) => x !== null)), n = v.length - 1;
  const pts = v.map((x, i) => (x === null ? null : `${(i / n * 100).toFixed(1)},${(28 - (x / top) * 26).toFixed(1)}`)).filter(Boolean).join(" ");
  return `<svg class="gs-spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points="${pts}"/></svg>`;
}

function gsStatsCard(s) {
  const st = s.stats || {}, h = st.history || [], col = (i) => h.map((r) => r[i]);
  const tps = st.tps;
  const lag = tps == null ? ["...", "Checking speed", ""] : tps >= 19 ? [`${tps.toFixed(1)}`, "TPS · Smooth", "ok"]
    : tps >= 15 ? [`${tps.toFixed(1)}`, "TPS · A bit laggy", "meh"] : [`${tps.toFixed(1)}`, "TPS · Laggy", "bad"];
  const tile = (big, small, spark = "", cls = "") => `<div class="${cls}"><b>${big}</b><small>${small}</small>${spark}</div>`;
  const gb = (mb) => (mb / 1024).toFixed(1) + " GB";
  return `<div class="gs-card"><p class="gs-cardh">How it's doing</p><div class="gs-stat">
      ${tile(lag[0], lag[1], gsSpark(col(4), 20), "lag " + lag[2])}
      ${tile(st.cpu == null ? "..." : st.cpu + "%", "CPU", gsSpark(col(2), 100))}
      ${tile(s.memMb ? gb(s.memMb) : "...", `of ${s.memoryGb} GB memory`, gsSpark(col(3), s.memoryGb * 1024))}
      ${tile(`${s.players.length}<i>/${s.maxPlayers}</i>`, st.peak ? `Playing · top ${st.peak}` : "Playing", gsSpark(col(1), Math.max(2, s.maxPlayers)))}
      ${tile(gsAgo(s.uptime) || "Just now", "Running for")}
      ${tile(st.worldMb == null ? "..." : st.worldMb >= 1000 ? (st.worldMb / 1000).toFixed(1) + " GB" : st.worldMb + " MB", "World size")}
    </div>${tps != null && tps < 18 && !gsIsArk(s) ? `<small class="gs-muted">Feels laggy? <button type="button" class="gs-link" data-tab-go="lag">Find out why</button></small>` : ""}</div>`;
}

// ---- (3.19.0) lag finder: what makes the server laggy, in plain words (lagfinder.py does the looking)

const GS_LAG_I = {
  bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 10v4M12 17v.01"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/></svg>',
};

function gsLagView(s) {
  const lag = s.lag || {}, r = lag.result, busy = lag.busy, running = s.state === "running";
  const head = `<div class="gs-lag-top"><div><b>Lag finder</b><small class="gs-muted">Looks inside the running server for 10-30 seconds and tells you what slows it down: farms, piles of items, too many mobs, memory, mods.</small></div>
      <button type="button" class="gs-btn go" data-lag-run ${!running || busy ? "disabled" : ""}>${busy ? "Checking..." : r ? "Check again" : "Find the lag"}</button></div>`;
  if (!running && !r) return `<div class="gs-card gs-lag">${head}<small class="gs-muted">Start the server first. It works best while people are playing and it feels laggy.</small></div>`;
  let body = "";
  if (busy) body = `<div class="gs-lag-busy"><span>${gsEsc(busy.step || "Checking...")}</span><div class="gs-bar"><i style="width:${Math.max(4, busy.progress || 0)}%"></i></div></div>`;
  else if (r && r.error) body = `<div class="gs-lag-item bad"><i>${GS_LAG_I.bad}</i><div><b>${gsEsc(r.error)}</b></div></div>`;
  else if (r) {
    const items = (r.findings || []).map((f) => `<div class="gs-lag-item ${f.level}"><i>${GS_LAG_I[f.level] || ""}</i>
        <div><b>${gsEsc(f.title)}</b><small>${gsEsc(f.text)}</small></div>
        ${f.fix ? `<button type="button" class="gs-btn" data-lag-fix="${gsEsc(f.fix.do)}" data-v="${gsEsc(f.fix.value || "")}" ${running || !/^clear/.test(f.fix.do) ? "" : "disabled"}>${gsEsc(f.fix.label)}</button>` : ""}</div>`).join("");
    body = `<small class="gs-muted gs-lag-when">Checked ${gsEsc(gsWhen(r.at))}${r.took ? `, took ${r.took} s` : ""}${r.total != null ? ` · ${r.total.toLocaleString()} things in the world` : ""}</small>${items}`;
  }
  return `<div class="gs-row"><div class="gs-card gs-lag gs-grow">${head}${body}</div><div class="gs-side">${gsLagCounts(r)}${gsSparkCard(s)}</div></div>`;
}

function gsLagCounts(r) {
  if (!r || !r.counts) return "";
  const names = { items: "Dropped items", xp: "XP orbs", villagers: "Villagers", animals: "Farm animals", monsters: "Monsters", water: "Fish and squid",
    golems: "Iron golems", minecarts: "Minecarts", frames: "Frames and stands", arrows: "Arrows", falling: "Falling blocks" };
  const rows = Object.entries(r.counts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (!rows.length) return "";
  const top = rows[0][1] || 1;
  return `<div class="gs-card"><p class="gs-cardh">What's in the world</p>${rows.map(([k, n]) => `<div class="gs-lag-count"><span>${names[k] || k}</span><em>${n.toLocaleString()}</em><i style="width:${Math.max(3, n / top * 100)}%"></i></div>`).join("")}
    ${(r.near || []).length ? `<p class="gs-cardh">Around players</p>${r.near.map((p) => `<div class="gs-lag-count"><span>${gsEsc(p.name)}</span><em>${(p.all || 0).toLocaleString()}</em></div>`).join("")}` : ""}</div>`;
}

// While the lag finder (or spark) works, the page asks every second instead of every few.
function gsLagWatch() {
  clearTimeout(GS.lagTimer);
  const id = GS.id;
  const go = async () => {
    if (GS.id !== id || GS.view !== "server" || $("serversTab").hidden) return;
    await gsLoadServer(true);
    const lag = (GS.srv && GS.srv.lag) || {};
    if (lag.busy || (lag.spark && lag.spark.busy)) GS.lagTimer = setTimeout(go, 1000);
  };
  GS.lagTimer = setTimeout(go, 400);
}

// spark (free profiler by lucko): a deeper look, shown on spark's own site.
function gsSparkCard(s) {
  const lag = s.lag || {}, sp = lag.spark || {};
  if (s.kind === "vanilla") return `<div class="gs-card"><p class="gs-cardh">Want a deeper look?</p><small class="gs-muted">Fabric, Forge and Paper servers can add spark, a free tool that shows exactly which mod or farm takes the time. Vanilla servers can't have it.</small></div>`;
  if (!lag.hasSpark) return `<div class="gs-card"><p class="gs-cardh">Want a deeper look?</p><small class="gs-muted">spark is a free ${s.kind === "paper" ? "plugin" : "mod"} that shows exactly which mod, farm or block takes the time. Only the server needs it.</small>
      ${s.remote ? "" : `<button type="button" class="gs-btn gs-retry" data-lag-addspark>Add spark</button>`}</div>`;
  const state = sp.busy ? `<div class="gs-bar"><i class="wait" style="width:30%"></i></div><small class="gs-muted">spark is watching for 30 seconds...</small>`
    : sp.url ? `<a class="gs-btn go gs-retry" href="${gsEsc(sp.url)}" target="_blank" rel="noopener">Open spark's report</a><small class="gs-muted">The biggest numbers at the top of "Server thread" are what takes the time.</small>`
    : sp.error ? `<small class="gs-muted">${gsEsc(sp.error)}</small>` : "";
  return `<div class="gs-card"><p class="gs-cardh">Deeper look with spark</p><small class="gs-muted">Watches the server for 30 seconds and makes a report on spark's site (it's uploaded there, anyone with the link can see it).</small>
    ${!sp.busy ? `<button type="button" class="gs-btn gs-retry" data-lag-spark ${s.state === "running" ? "" : "disabled"}>Run spark for 30 seconds</button>` : ""}${state}</div>`;
}

function gsDrawLog() {
  const box = $("gsLines");
  if (!box) return;
  const at = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  // (3.22.0) lines newer than the last drawn ones slide in (not on the first draw of a server)
  const last = GSM.logT, anim = last > 0 && window.VHM && !VHM.calm();
  box.innerHTML = GS.log.map(([t, text, kind]) => `<div class="${kind ? "k-" + kind : ""}${anim && t > last ? " gs-new-line" : ""}"><span class="tm">${at(t)}</span>${gsEsc(text)}</div>`).join("")
    || `<div class="gs-muted">The server's messages show up here.</div>`;
  if (GS.log.length) GSM.logT = GS.log[GS.log.length - 1][0];
  if (GS.stick) box.scrollTop = box.scrollHeight;
}

// ---- mods

function gsModsView(s) {
  const word = s.kind === "paper" ? "plugin" : "mod";
  const have = s.modList.map((m) => `<div class="gs-mod${m.off ? " off" : ""}">
      ${m.icon ? `<img src="${gsEsc(m.icon)}" alt="" loading="lazy">` : `<i class="gs-mico">${GS_I.cube}</i>`}
      <div class="t"><b>${gsEsc(m.title)}</b>${gsModState(m)}${m.guide && !m.setupDone && !m.off ? `<button type="button" class="gs-cf-nudge" data-mod-config="${gsEsc(m.project)}">Finish setup</button>` : ""}<small>${m.own ? "Your own file" : gsEsc(m.version)}${m.dep ? " · needed by another mod" : ""}${m.client === "required" && s.kind !== "paper" ? " · friends need it too" : ""}</small></div>
      <button type="button" class="gs-x" data-mod-config="${gsEsc(m.project)}" title="Settings">${GS_I.gear || GS_I.cube}</button>
      ${GS.updates && GS.updates.some((u) => u.project === m.project) ? `<button type="button" class="gs-link" data-mod-update="${gsEsc(m.project)}">Update</button>` : ""}
      <span class="gs-sw${m.off ? "" : " on"}" data-mod-toggle="${gsEsc(m.project)}" role="switch" aria-checked="${!m.off}" tabindex="0"></span>
      <button type="button" class="gs-x" data-mod-remove="${gsEsc(m.project)}" title="Remove">${GS_I.x}</button></div>`).join("");
  const found = GS.mods.map((m) => `<div class="gs-mod">
      ${m.icon ? `<img src="${gsEsc(m.icon)}" alt="" loading="lazy">` : `<i class="gs-mico">${GS_I.cube}</i>`}
      <div class="t"><b>${gsEsc(m.title)}</b><small>${gsEsc(m.about)}</small><small>${gsNum(m.downloads)} downloads${m.author ? " · by " + gsEsc(m.author) : ""}</small></div>
      ${s.modList.some((x) => x.project === m.id) ? `<span class="gs-muted">Added</span>` : `<button type="button" class="gs-btn" data-mod-add="${m.id}" ${GS.modBusy ? "disabled" : ""}>${GS.modBusy === m.id ? "Adding..." : "Add"}</button>`}</div>`).join("");
  const restart = s.state === "running" && s.modList.length ? `<div class="gs-note">Changes to ${word}s start working after you restart the server.</div>` : "";
  return `${restart}<div class="gs-row">
    <div class="gs-card gs-grow"><p class="gs-cardh">Find ${word}s <span class="gs-muted">from Modrinth, for ${GS_KIND[s.kind]} ${gsEsc(s.mc)}</span></p>
      <div class="gs-searchbox">${GS_I.search}<input id="gsModSearch" placeholder="Search ${word}s, like ${s.kind === "paper" ? "EssentialsX" : "Sodium or Create"}" value="${gsEsc(GS.modQuery)}" autocomplete="off"></div>
      <div class="gs-mods">${found || `<small class="gs-muted">Loading popular ${word}s...</small>`}</div></div>
    <div class="gs-side wide"><div class="gs-card"><p class="gs-cardh">On this server <span class="gs-muted">${s.modList.length}</span></p>
      <div class="gs-mods">${have || `<small class="gs-muted">No ${word}s yet. Add some from the list.</small>`}</div>
      ${s.remote ? "" : `<div class="gs-drop" data-mod-pick>${GS_I.folder}<span>Have ${word} files? Drag .jar files here, or <u>pick them</u>.</span></div>`}
      ${s.modList.length ? `<div class="gs-cardfoot"><button type="button" class="gs-link" data-mod-check>Check for updates</button>${s.kind !== "paper" && !s.remote && !s.onOld ? `<button type="button" class="gs-link" data-modpack>Make a modpack for friends</button>` : ""}</div>` : ""}
      </div></div></div>`;
}

// A mod everyone needs in their own game too: say so plainly, right when it's added.
function gsModWarn(names) {
  GS.cfg = null;
  let box = $("gsCfg");
  if (!box) { box = document.createElement("div"); box.id = "gsCfg"; box.className = "gs-modal gs-page"; document.body.appendChild(box); }
  const list = names.length === 1 ? `<b>${gsEsc(names[0])}</b>` : names.map((n) => `<b>${gsEsc(n)}</b>`).join(", ");
  box.innerHTML = `<div class="gs-mbox small"><div class="gs-mhead"><b>Everyone needs this mod too</b><button type="button" class="gs-btn icon" data-cfg-close title="Close">${GS_I.x}</button></div>
    <p class="gs-pad">Added ${list}. Players need ${names.length === 1 ? "it" : "them"} in their own game too, or Minecraft won't let them join.</p>
    <p class="gs-muted">Press <b>Make a modpack</b> and open the file in the Modrinth app or Prism Launcher. It sets everything up. Or remove the mod if you only wanted it for yourself.</p>
    <div class="gs-foot">${GS.srv && GS.srv.kind !== "paper" && !GS.remote && !GS.srv.onOld ? `<button type="button" class="gs-btn" data-modpack>Make a modpack</button>` : ""}<button type="button" class="gs-btn go" data-cfg-close>OK</button></div></div>`;
}

function gsModState(m) {
  const map = { running: ["ok", "Running", "The server loaded it."], next: ["wait", "After restart", "Restart the server to start it."],
    missing: ["bad", "Didn't load", "The server didn't load it. It may be for another Minecraft version, or need another mod. Look in the Console for why."],
    trouble: ["meh", "Warnings", "Running, but it wrote a warning: " + (m.why || "")] };
  const x = map[m.status];
  return x ? `<em class="gs-ms ${x[0]}" title="${gsEsc(x[2])}">${x[1]}</em>` : "";
}

// ---- a mod's settings (3.21.0: Easy view with switches/sliders, File view with the plain file, setup guides)

async function gsOpenConfig(project) {
  const s = GS.srv, m = s && s.modList.find((x) => x.project === project);
  if (!m) return;
  const res = await gsCall("mod-configs", { id: GS.id, project });
  if (!res.ok) return gsToast(res.error);
  const files = res.files.slice();
  const dh = m.guide === "dh";
  if (dh) { // its own file first
    const i = files.findIndex((f) => /distanthorizons\.toml$/i.test(f.path));
    if (i > 0) files.unshift(files.splice(i, 1)[0]);
  }
  GS.cfg = { project, title: m.title, icon: m.icon || "", files, path: files[0] ? files[0].path : "", text: "", orig: "", dirty: false,
    mode: "easy", easy: null, why: "", changes: {}, nav: dh ? "guide" : "all", q: "", dh, guide: null, radius: 256, busy: false };
  if (dh) await gsLoadGuide();
  if (GS.cfg && GS.cfg.path) await gsLoadConfig(GS.cfg.path); else gsDrawConfig();
}

async function gsLoadConfig(path) {
  const res = await gsCall("config-easy", { id: GS.id, path });
  const c = GS.cfg;
  if (!c) return;
  if (!res.ok) return gsToast(res.error);
  Object.assign(c, { path, text: res.text, orig: res.text, dirty: false, warned: false, easy: res.settings, why: res.why || "", changes: {} });
  if (!res.settings) c.mode = "file";
  if (c.nav !== "guide") c.nav = "all";
  gsDrawConfig();
}

async function gsLoadGuide() {
  if (!GS.cfg || !GS.cfg.dh) return;
  const res = await gsCall("dh-guide", { id: GS.id });
  if (!GS.cfg || !res.ok) return;
  GS.cfg.guide = res.guide;
  clearTimeout(GS.cfgTimer);
  if (res.guide.pregen.state === "running") GS.cfgTimer = setTimeout(async () => { await gsLoadGuide(); if (GS.cfg && GS.cfg.nav === "guide" && GS.cfg.mode === "easy") gsDrawConfig(); }, 3000);
}

const gsCfgDirty = () => !!GS.cfg && (GS.cfg.dirty || Object.keys(GS.cfg.changes).length > 0);
const gsCfgVal = (st) => (st.id in GS.cfg.changes ? GS.cfg.changes[st.id] : st.value);
const gsNumShow = (v) => (typeof v === "number" ? (Number.isInteger(v) ? v.toLocaleString() : String(Math.round(v * 1000) / 1000)) : String(v));

// One setting's control. spec (optional) = a guide's nicer way to show it.
function gsCfgCtl(st, spec) {
  const v = gsCfgVal(st), id = gsEsc(st.id);
  const ui = spec && spec.ui;
  if (st.type === "bool" || ui === "switch") return `<span class="gs-sw${v ? " on" : ""}" data-ez-tog="${id}" role="switch" aria-checked="${!!v}" tabindex="0"></span>`;
  if (ui === "seg") {
    const known = spec.choices.some(([x]) => x === v);
    return `<span class="gs-seg">${spec.choices.map(([x, l]) => `<button type="button" class="${x === v ? "on" : ""}" data-ez-set="${id}" data-v="${x}">${l}</button>`).join("")}${known ? "" : `<button type="button" class="on" disabled>${gsEsc(gsNumShow(v))}</button>`}</span>`;
  }
  if (st.type === "int" || st.type === "float") {
    const min = spec && spec.min != null ? spec.min : st.min, max = spec && spec.max != null ? Math.max(spec.max, v) : st.max;
    if (min != null && max != null && max > min && (spec || (max - min <= 10000 && !/port/i.test(st.key)))) {
      const step = spec && spec.step ? spec.step : st.type === "int" ? Math.max(1, Math.round((max - min) / 200)) : (max - min) / 100;
      return `<span class="gs-cf-slide"><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-ez-range="${id}" data-type="${st.type}"><b data-ez-show="${id}">${gsNumShow(v)}${spec && spec.unit ? " " + spec.unit : ""}</b></span>`;
    }
    return `<input class="gs-input small gs-cf-num" type="number" value="${v}" ${st.type === "float" ? 'step="any"' : ""} data-ez-num="${id}" data-type="${st.type}">`;
  }
  if (st.options) return `<select class="gs-input small" data-ez-pick="${id}">${st.options.map((o) => `<option${o === v ? " selected" : ""}>${gsEsc(o)}</option>`).join("")}</select>`;
  return `<input class="gs-input small gs-cf-text" value="${gsEsc(v)}" data-ez-text="${id}" spellcheck="false">`;
}

function gsCfgRow(st, spec) {
  const changed = st.id in GS.cfg.changes;
  const about = spec ? spec.about : st.about;
  return `<div class="gs-cf-row"><div class="t"><b>${gsEsc(spec ? spec.name : st.name)}${changed ? `<i class="gs-cf-dot" title="Changed"></i>` : ""}</b>${about ? `<small>${gsEsc(about)}</small>` : ""}${!spec && st.section ? `<small class="gs-cf-where">${gsEsc(st.section.replace(/\./g, " › "))}</small>` : ""}</div>
    ${changed ? `<button type="button" class="gs-link" data-ez-reset="${gsEsc(st.id)}">Reset</button>` : ""}${gsCfgCtl(st, spec)}</div>`;
}

function gsGuideView(c) {
  const g = c.guide || { pregen: { state: "idle" }, key: [] };
  const s = GS.srv || {}, m = (s.modList || []).find((x) => x.project === c.project) || {};
  const running = s.state === "running";
  const step = (ok, n, title, about, extra = "", side = "") => `<div class="gs-cf-step"><span class="n${ok ? " ok" : ""}">${ok ? GS_I.check : n}</span><div class="t"><b>${title}</b><small>${about}</small>${extra}</div>${side}</div>`;
  const loaded = m.status === "running";
  const canPack = s.kind !== "paper" && !GS.remote && !s.onOld;
  const p = g.pregen;
  let three;
  if (p.state === "running") {
    const pct = Math.max(1, Math.round(p.pct || 0));
    three = step(false, 3, "Build the far land ahead of time", "Building now. The server can stay on and people can play.",
      `<div class="gs-bar gs-cf-bar"><i style="width:${pct}%"></i></div><small>${pct}% done${p.eta ? " · about " + gsEsc(p.eta) + " left" : ""}</small>`,
      `<button type="button" class="gs-btn small" data-dh-pregen="stop">Stop</button>`);
  } else if (p.state === "done") {
    three = step(true, 3, "Far land is built", "Around the middle of the world. New places get built while people explore.", "", `<button type="button" class="gs-link" data-dh-again>Build again</button>`);
  } else {
    const seg = `<span class="gs-seg">${[[128, "Small"], [256, "Medium"], [512, "Big"]].map(([r, l]) => `<button type="button" class="${c.radius === r ? "on" : ""}" data-dh-radius="${r}">${l}</button>`).join("")}</span>`;
    const why = p.state === "failed" ? `<small class="gs-cf-bad">It stopped: ${gsEsc(p.why || "see the Console")}</small>` : p.state === "stopped" ? `<small>Stopped. Start again to go on.</small>` : "";
    three = step(false, 3, "Build the far land ahead of time", `Optional. Without it, far land shows up slowly while people play. Medium is about ${c.radius === 128 ? "2 km" : c.radius === 256 ? "4 km" : "8 km"} across.`,
      `<div class="gs-cf-pick">${seg}</div>${why}`,
      `<button type="button" class="gs-btn small${running ? " go" : ""}" data-dh-pregen="start" ${running && !s.remote ? "" : "disabled"} title="${running ? "" : "Start the server first"}">${running ? "Start" : "Start the server first"}</button>`);
  }
  const keyRows = (g.key || []).map((spec) => {
    const st = c.easy && c.easy.find((x) => x.id === spec.id);
    if (!st) return "";
    return gsCfgRow(st, spec.id.endsWith("numberOfThreads") ? Object.assign({}, spec, { max: g.cores || spec.max }) : spec);
  }).join("");
  return `<div class="gs-cf-guide"><b class="h">Set up ${gsEsc(c.title)} on your server</b><small>The server builds far-away land and sends it to players, so they can see miles away and their game stays smooth.</small>
      ${step(loaded, 1, loaded ? "The server has it" : "Start the server once", loaded ? `Running on ${GS_KIND[s.kind] || ""} ${gsEsc(s.mc || "")}` : "It makes its settings the first time it starts.")}
      ${step(false, 2, "Friends add it to their game", "Only friends who want to see far need it. They pick how far they see in their own game. Without it they can still join.", "",
        canPack ? `<button type="button" class="gs-btn small" data-modpack>Make modpack</button>` : "")}
      ${three}</div>
    ${keyRows ? `<p class="gs-cf-h">The settings that matter</p>${keyRows}` : c.files.length ? "" : `<p class="gs-muted gs-pad">Its settings show up here after the server has started once with it.</p>`}`;
}

function gsDrawConfig() {
  let box = $("gsCfg");
  const c = GS.cfg;
  if (!c) { clearTimeout(GS.cfgTimer); if (box) box.remove(); return; }
  if (!box) { box = document.createElement("div"); box.id = "gsCfg"; box.className = "gs-modal gs-page"; document.body.appendChild(box); }
  const s = GS.srv || {};
  const running = ["running", "starting"].includes(s.state);
  const short = (p) => p.split("/").slice(1).join("/");
  const head = `<div class="gs-cf-head">${c.icon ? `<img src="${gsEsc(c.icon)}" alt="">` : `<i class="gs-mico">${GS_I.cube}</i>`}
      <div><b>${gsEsc(c.title)}</b><small>${c.path ? gsEsc(short(c.path)) : "Settings"}</small></div><span class="gs-grow"></span>
      ${c.files.length ? `<span class="gs-seg"><button type="button" class="${c.mode === "easy" ? "on" : ""}" data-cfg-mode="easy" ${c.easy ? "" : "disabled"}>Easy</button><button type="button" class="${c.mode === "file" ? "on" : ""}" data-cfg-mode="file">File</button></span>` : ""}
      <button type="button" class="gs-btn icon" data-cfg-close title="Close">${GS_I.x}</button></div>`;
  if (!c.files.length && !c.dh) {
    box.innerHTML = `<div class="gs-mbox small">${head}<p class="gs-muted gs-pad">${gsEsc(c.title)} doesn't have a settings file yet. Most mods make one the first time the server runs with them, so start the server once and look again.${s.kind !== "paper" ? " Some mods have no server settings at all." : ""}</p>
      <div class="gs-foot">${GS.remote || s.onOld ? "" : `<button type="button" class="gs-btn" data-folder>${GS_I.folder}Open server folder</button>`}<button type="button" class="gs-btn go" data-cfg-close>OK</button></div></div>`;
    return;
  }
  const list = c.easy || [];
  const sections = [...new Set(list.map((x) => x.section.split(".")[0]))].filter(Boolean);
  const files = c.files.length > 1 ? `<p class="cap">Files</p>${c.files.map((f) => `<button type="button" class="${f.path === c.path ? "on" : ""}" data-cfg-file="${gsEsc(f.path)}" title="${gsEsc(short(f.path))}">${gsEsc(f.path.split("/").pop())}</button>`).join("")}` : "";
  let nav, main;
  if (c.mode === "file") {
    nav = files;
    main = `<textarea id="gsCfgText" spellcheck="false">${gsEsc(c.text)}</textarea>`;
  } else {
    const count = (sec) => list.filter((x) => x.section.split(".")[0] === sec).length;
    nav = `${c.dh ? `<button type="button" class="${c.nav === "guide" ? "on" : ""}" data-cfg-nav="guide">Setup guide</button>` : ""}
      ${c.easy ? `<button type="button" class="${c.nav === "all" ? "on" : ""}" data-cfg-nav="all">All settings <i>${list.length}</i></button>` : ""}
      ${sections.length > 1 ? sections.map((sec) => `<button type="button" class="${c.nav === "s:" + sec ? "on" : ""}" data-cfg-nav="s:${gsEsc(sec)}">${gsEsc(gsNiceSec(sec))} <i>${count(sec)}</i></button>`).join("") : ""}${files}`;
    if (c.nav === "guide") main = gsGuideView(c);
    else {
      const q = c.q.trim().toLowerCase();
      const rows = list.filter((x) => (c.nav === "all" || x.section.split(".")[0] === c.nav.slice(2))
        && (!q || (x.name + " " + x.key + " " + x.about).toLowerCase().includes(q)));
      main = `<div class="gs-searchbox">${GS_I.search}<input id="gsCfgFind" placeholder="Find a setting" value="${gsEsc(c.q)}" autocomplete="off"></div>
        ${rows.slice(0, 250).map((x) => gsCfgRow(x)).join("") || `<p class="gs-muted gs-pad">${q ? "No setting has that name." : "This file has no simple settings. Use File to see all of it."}</p>`}`;
    }
  }
  const n = Object.keys(c.changes).length;
  const note = c.mode === "file"
    ? `${running ? "Changes work after you restart the server." : "Changes work the next time the server starts."} VaultHub keeps a copy of the old file.`
    : n ? `Changed ${n} setting${n === 1 ? "" : "s"}. ${running ? "It works after a restart." : "It works the next time the server starts."}`
      : c.why || "Names and help come from the file's own notes. VaultHub keeps a copy of the old file.";
  const dirty = c.mode === "file" ? c.dirty : n > 0;
  const foot = `<div class="gs-foot"><span class="gs-muted gs-grow">${gsEsc(note)}</span>
      ${dirty ? `<button type="button" class="gs-btn" data-cfg-undo>Undo</button>` : `<button type="button" class="gs-btn" data-cfg-close>Close</button>`}
      ${running && !GS.remote ? `<button type="button" class="gs-btn" data-cfg-save ${dirty ? "" : "disabled"}>Save</button><button type="button" class="gs-btn go" data-cfg-save="restart" ${dirty && !c.busy ? "" : "disabled"}>${c.busy ? "Restarting..." : "Save and restart"}</button>`
        : `<button type="button" class="gs-btn go" data-cfg-save ${dirty ? "" : "disabled"}>Save</button>`}</div>`;
  const keep = document.activeElement && document.activeElement.id === "gsCfgFind" ? document.activeElement.selectionStart : null;
  const scroll = box.querySelector(".gs-cf-main") ? box.querySelector(".gs-cf-main").scrollTop : 0;
  box.innerHTML = `<div class="gs-mbox gs-cf">${head}<div class="gs-cf-body">${nav.trim() ? `<nav class="gs-cf-nav">${nav}</nav>` : ""}<div class="gs-cf-main${c.mode === "file" ? " file" : ""}">${main}</div></div>${foot}</div>`;
  const mainEl = box.querySelector(".gs-cf-main");
  if (mainEl) mainEl.scrollTop = scroll;
  if (keep != null) { const f = $("gsCfgFind"); f.focus(); f.setSelectionRange(keep, keep); }
  const ta = $("gsCfgText");
  if (ta) ta.addEventListener("input", () => { c.text = ta.value; if (!c.dirty) { c.dirty = true; gsDrawFootOnly(); } });
}

// (typing in the File view: only the buttons change, so the cursor stays put)
function gsDrawFootOnly() {
  const ta = $("gsCfgText");
  if (!ta) return gsDrawConfig();
  const pos = [ta.selectionStart, ta.selectionEnd, ta.scrollTop];
  gsDrawConfig();
  const t2 = $("gsCfgText");
  if (t2) { t2.focus(); t2.setSelectionRange(pos[0], pos[1]); t2.scrollTop = pos[2]; }
}

const gsNiceSec = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-]+/g, " ").replace(/^./, (x) => x.toUpperCase());

// A changed value from the Easy view (back to the file's value = not changed).
function gsCfgChange(id, v) {
  const c = GS.cfg, st = c && c.easy && c.easy.find((x) => x.id === id);
  if (!st) return;
  if (v === st.value) delete c.changes[id]; else c.changes[id] = v;
  gsDrawConfig();
}

async function gsCfgSave(restart) {
  const c = GS.cfg;
  if (!c) return;
  let res;
  if (c.mode === "file") res = await gsCall("config-save", { id: GS.id, path: c.path, text: c.text });
  else res = await gsCall("config-set", { id: GS.id, path: c.path, values: c.changes });
  if (!res.ok) return gsToast(res.error);
  if (GS.cfg !== c) return;
  await gsLoadConfig(c.path);
  if (!restart) return gsToast(GS.srv && GS.srv.state === "running" ? "Saved. Restart the server to use it." : "Saved.");
  c.busy = true; gsDrawConfig();
  const id = GS.id;
  const stop = await gsCall("stop", { id });
  if (!stop.ok) { c.busy = false; gsDrawConfig(); return gsToast(stop.error); }
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const g = await gsCall("get", { id });
    if (g.ok && ["stopped", "error"].includes(g.server.state)) break;
  }
  const go = await gsCall("start", { id });
  if (GS.cfg === c) { c.busy = false; gsDrawConfig(); }
  gsToast(go.ok ? "Saved. The server is starting again." : go.error);
  gsLoadServer();
}
// Unsaved changes: the first close only warns.
function gsLeaveOk() {
  if (GS.cfg.warned) return true;
  GS.cfg.warned = true;
  gsToast("You have changes that aren't saved. Click again to leave without saving.");
  return false;
}

let gsSearchTimer = 0;
async function gsSearchMods() {
  const id = GS.id, q = GS.modQuery;
  const res = await gsCall("mods-search", { id, query: q });
  if (GS.id !== id || GS.modQuery !== q) return;
  if (!res.ok) return gsToast(res.error);
  GS.mods = res.mods;
  if (GS.tab === "mods") gsDrawServer();
}

// ---- settings

function gsSettingsView(s) {
  const st = s.settings;
  const seg = (key, opts) => `<span class="gs-seg" data-set="${key}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(st[key]) === String(v) ? "on" : ""}">${l}</button>`).join("")}</span>`;
  const sw = (key) => `<span class="gs-sw${st[key] ? " on" : ""}" data-toggle="${key}" role="switch" aria-checked="${!!st[key]}" tabindex="0"></span>`;
  const row = (title, about, ctl) => `<div class="gs-hz"><div><b>${title}</b>${about ? `<small>${about}</small>` : ""}</div>${ctl}</div>`;
  const people = s.allowed.map((n) => `<div class="gs-pl">${gsFace(n)}<span>${gsEsc(n)}</span>
      <button type="button" class="gs-link${s.ops.some((o) => o.toLowerCase() === n.toLowerCase()) ? " on" : ""}" data-op="${gsEsc(n)}" title="Ops can use commands">Op</button>
      <button type="button" class="gs-x" data-unallow="${gsEsc(n)}" title="Remove">${GS_I.x}</button></div>`).join("");
  return `<div class="gs-row"><div class="gs-card gs-grow">
      ${row("Name", "", `<input class="gs-input small" id="gsRename" maxlength="40" value="${gsEsc(s.name)}">`)}
      ${row("Server picture", "Shows next to your server in Minecraft's server list.", `<span class="gs-picrow">${s.icon ? `<img src="${s.icon}" alt="">` : ""}<button type="button" class="gs-btn" data-icon-pick>${s.icon ? "Change" : "Pick a picture"}</button>${s.icon ? `<button type="button" class="gs-link" data-icon-remove>Remove</button>` : ""}</span>`)}
      ${row("Game mode", "What new players start in.", seg("gamemode", [["survival", "Survival"], ["creative", "Creative"], ["adventure", "Adventure"]]))}
      ${row("Difficulty", "", seg("difficulty", [["peaceful", "Peaceful"], ["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]))}
      ${row("Only friends can join", "Only the people on the list can get in.", sw("whitelist"))}
      ${row("PvP", "Players can hurt each other.", sw("pvp"))}
      ${row("Max players", "", seg("maxPlayers", [[5, "5"], [10, "10"], [20, "20"], [50, "50"]]))}
      ${row("Memory", "How much of your PC's memory the server can use.", seg("memoryGb", [[2, "2 GB"], [4, "4 GB"], [6, "6 GB"], [8, "8 GB"]]))}
      ${row("Free address for friends", "Lets friends anywhere join, with no router setup (from playit.gg).", sw("share"))}
      ${row("Stop when nobody plays", "Turns off after 30 minutes with nobody on.", sw("autoStop"))}
      ${s.remote ? row("Stop managing", `You won't see ${gsEsc(s.remote.owner)}'s server here any more.`, `<button type="button" class="gs-btn danger" data-leave>Leave</button>`) : `
      ${row("Pop-up when friends join", "A small pop-up at the top of your screen, even over a game.", sw("joinPopup"))}
      ${s.onOld ? "" : row("Server files", "Worlds, mods and settings, if you want to look.", `<button type="button" class="gs-btn" data-folder>${GS_I.folder}Open folder</button>`)}
      ${GS.oldHere && (GS.list.find((x) => x.id === s.id) || {}).inHub ? row("Move to your server PC", GS.move && GS.move.id === s.id && GS.move.state === "going" ? `Moving... ${Math.floor(GS.move.done / GS.move.total * 100)}%` : "Runs it there instead, so this PC stays free. Friends get a new address.", `<button type="button" class="gs-btn" data-move-old ${GS.move && GS.move.state === "going" ? "disabled" : ""}>${GS_I.up || ""}Move</button>`) : ""}
      ${row("Delete server", "Removes the server, its world and its backups.", `<button type="button" class="gs-btn danger" data-delete>Delete</button>`)}`}
      <small class="gs-muted gs-pad">Some changes need a restart to work.</small>
    </div>
    <div class="gs-side"><div class="gs-card"><p class="gs-cardh">Allowed players</p>
      <div class="gs-addp"><input class="gs-input small" id="gsAddName" maxlength="16" placeholder="Minecraft name"><button type="button" class="gs-btn" data-allow>Add</button></div>
      ${people || `<small class="gs-muted">Add your friends' Minecraft names so they can join.</small>`}</div>
      ${gsPackCard(s)}
      ${s.remote || s.onOld ? "" : gsManagersCard(s)}</div></div>`;
}

// A resource pack players get when they join: one from Modrinth, or your own .zip.
function gsPackCard(s) {
  const p = s.pack;
  const sw = `<span class="gs-sw${s.settings.packRequired ? " on" : ""}" data-toggle="packRequired" role="switch" aria-checked="${!!s.settings.packRequired}" tabindex="0"></span>`;
  if (p) {
    return `<div class="gs-card"><p class="gs-cardh">Resource pack</p>
      <div class="gs-mod">${p.icon ? `<img src="${gsEsc(p.icon)}" alt="" loading="lazy">` : `<i class="gs-mico">${GS_I.cube}</i>`}
        <div class="t"><b>${gsEsc(p.title)}</b><small>${p.own ? "Your own file" : "From Modrinth"} · ${gsMb(p.size || 0)}</small></div>
        <button type="button" class="gs-x" data-pack-remove title="Remove">${GS_I.x}</button></div>
      ${p.note ? `<div class="gs-note bad">${gsEsc(p.note)}</div>` : !p.ready ? `<small class="gs-muted">Getting it ready to share...</small>` : ""}
      <div class="gs-hz"><div><b>Players must use it</b><small>Off: players can say no to it.</small></div>${sw}</div>
      <small class="gs-muted">Players get it when they join.${s.state === "running" ? " Restart the server first." : ""}</small></div>`;
  }
  const found = (GS.packs || []).slice(0, 6).map((m) => `<div class="gs-mod">
      ${m.icon ? `<img src="${gsEsc(m.icon)}" alt="" loading="lazy">` : `<i class="gs-mico">${GS_I.cube}</i>`}
      <div class="t"><b>${gsEsc(m.title)}</b><small>${gsNum(m.downloads)} downloads</small></div>
      <button type="button" class="gs-btn" data-pack-set="${m.id}" ${GS.packBusy ? "disabled" : ""}>${GS.packBusy === m.id ? "Adding..." : "Use"}</button></div>`).join("");
  return `<div class="gs-card"><p class="gs-cardh">Resource pack</p>
    <div class="gs-searchbox">${GS_I.search}<input id="gsPackSearch" placeholder="Search packs, like Faithful" value="${gsEsc(GS.packQuery)}" autocomplete="off"></div>
    <div class="gs-mods">${GS.packs === null ? `<small class="gs-muted">Loading popular packs...</small>` : found || `<small class="gs-muted">No packs found for Minecraft ${gsEsc(s.mc)}.</small>`}</div>
    ${s.remote ? "" : `<div class="gs-drop" data-pack-pick>${GS_I.folder}<span>Have your own? Drag a .zip here, or <u>pick it</u>.</span></div>`}
    <small class="gs-muted">Players get it when they join.</small></div>`;
}

async function gsSearchPacks() {
  const id = GS.id, q = GS.packQuery;
  const res = await gsCall("packs-search", { id, query: q });
  if (GS.id !== id || GS.packQuery !== q) return;
  if (!res.ok) { GS.packs = []; return gsToast(res.error); }
  GS.packs = res.packs;
  if (GS.tab === "settings") gsDrawServer();
}

async function gsAddPackFile(file, t = gsHere()) {
  if (!/\.zip$/i.test(file.name)) return gsToast("Resource packs are .zip files.");
  gsToast(`Adding ${file.name}...`);
  const res = await gsSendFile("pack", file, t);
  if (!res || !res.ok) return gsToast((res && res.error) || `Couldn't add ${file.name}.`);
  gsToast("Added! Players get it when they join.");
  gsAfterFile(t, "settings");
}

// Friends who can run this server from their own VaultHub.
function gsManagersCard(s) {
  const list = (s.managers || []).map((n) => `<div class="gs-pl">${gsFace(n)}<span>${gsEsc(n)}</span>
      <button type="button" class="gs-x" data-mgr-remove="${gsEsc(n)}" title="Remove">${GS_I.x}</button></div>`).join("");
  return `<div class="gs-card"><p class="gs-cardh">Managers</p>
    ${!s.canShare ? `<small class="gs-muted">Log in to VaultHub to let friends manage this server.</small>` : `
    <div class="gs-addp"><input class="gs-input small" id="gsMgrName" maxlength="30" placeholder="VaultHub username"><button type="button" class="gs-btn" data-mgr-add>Add</button></div>
    ${list}
    <small class="gs-muted">${list ? "They" : "Friends you add"} can start, stop and change this server from their VaultHub, while your PC and VaultHub are on. Only you can delete it.</small>`}</div>`;
}

// ---- players: everyone who has played here

function gsPlayTime(min) {
  if (!min) return "Under a minute";
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} m` : `${m} m`;
}

function gsPlayersMain(s) {
  const d = GS.players;
  if (!d) return `<div class="gs-card"><p class="gs-cardh">Players</p><small class="gs-muted">Loading players...</small></div>`;
  const rows = d.players.map((p) => `<tr><td><div class="gs-pl">${gsFace(p.name)}<b>${gsEsc(p.name)}</b></div></td>
      <td>${p.online ? `<span class="gs-on"><span class="gs-dot"></span>Online now</span>` : p.seen ? gsWhen(p.seen) : "<span class='gs-muted'>Before VaultHub</span>"}</td>
      <td>${gsPlayTime(p.playMin)}</td><td>${p.deaths}</td><td>${p.mobs}</td><td>${p.walkedKm} km</td></tr>`).join("");
  return `<div class="gs-card"><p class="gs-cardh">Players <span class="gs-muted">everyone who has joined</span></p>
      ${rows ? `<table class="gs-table"><thead><tr><th>Player</th><th>Last seen</th><th>Play time</th><th>Deaths</th><th>Mobs</th><th>Walked</th></tr></thead><tbody>${rows}</tbody></table>
        <small class="gs-muted gs-pad">Minecraft saves the numbers every few minutes, and when someone leaves.</small>`
        : `<small class="gs-muted">Nobody has played yet. Players show up here after they join.</small>`}</div>`;
}

function gsPlayersSide(s) {
  const d = GS.players;
  if (!d || !d.players.length) return "";
  // this week: minutes played per day, Monday first
  const now = new Date(), monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const week = [...Array(7)].map((_, i) => {
    const day = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    return { label: "MTWTFSS"[i], sec: d.days[key] || 0, today: day.toDateString() === now.toDateString() };
  });
  const top = Math.max(1, ...week.map((w) => w.sec)), total = week.reduce((a, w) => a + w.sec, 0);
  const bars = week.map((w) => `<div class="gs-wk${w.today ? " on" : ""}"><i style="height:${Math.max(6, (w.sec / top) * 100)}%" title="${gsPlayTime(Math.round(w.sec / 60))}"></i><span>${w.label}</span></div>`).join("");
  const best = (key) => d.players.filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key])[0];
  const facts = [["playMin", "Most time played", (p) => gsPlayTime(p.playMin)], ["deaths", "Died the most", (p) => `${p.deaths} time${p.deaths === 1 ? "" : "s"}`],
    ["walkedKm", "Explorer", (p) => `${p.walkedKm} km walked`]].map(([k, t, f]) => { const p = best(k); return p ? `<div class="gs-fact">${gsFace(p.name)}<div><b>${t}</b><small>${gsEsc(p.name)} · ${f(p)}</small></div></div>` : ""; }).join("");
  return `<div class="gs-card"><p class="gs-cardh">This week <span class="gs-muted">${total ? gsPlayTime(Math.round(total / 60)) + " together" : ""}</span></p>
      <div class="gs-week">${bars}</div></div>
      ${facts ? `<div class="gs-card"><p class="gs-cardh">Fun facts</p>${facts}</div>` : ""}`;
}

async function gsLoadPlayers() {
  const id = GS.id, res = await gsCall("players", { id });
  if (GS.id !== id || !res.ok) return;
  const changed = JSON.stringify(res) !== JSON.stringify(GS.players);
  GS.players = { players: res.players, days: res.days };
  // (3.25.0) only the players parts change: a full redraw here would cut the page's opening motion short
  if (changed && GS.tab === "overview" && GS.srv) {
    const main = $("gsPlMain"), side = $("gsPlSide");
    if (main && side) { main.innerHTML = gsPlayersMain(GS.srv); side.innerHTML = gsPlayersSide(GS.srv); if (window.VHM) VHM.stagger(main.children, { y: 6, dur: 360 }); }
    else gsDrawServer();
  }
}

// ---- the map (BlueMap)

function gsMapView(s) {
  const m = s.map || {};
  if (!m.on) {
    return `<div class="gs-card gs-mapoff"><div class="gs-ico">${GS_I.map}</div><div><b>See your world on a live 3D map</b>
      <small>VaultHub adds BlueMap to the server. It draws your world, and shows where everyone is right now. The first time it draws the world takes a while and uses some CPU.</small></div>
      <button type="button" class="gs-btn go" data-map-on>Add the map</button></div>`;
  }
  if (s.remote) return `<div class="gs-card"><b>The map is on</b><small class="gs-muted gs-pad">For now it only shows on ${gsEsc(s.remote.owner)}'s PC.</small></div>`;
  if (s.state !== "running") return `<div class="gs-card"><b>The map shows while the server runs</b><small class="gs-muted gs-pad">Start the server to see it.</small>
      <div class="gs-cardfoot"><button type="button" class="gs-link" data-map-off>Remove the map</button></div></div>`;
  const url = `http://127.0.0.1:${m.port}/`;
  const loaded = (s.modList.find((x) => (x.modId || "").toLowerCase() === "bluemap") || {}).status;
  return `${loaded === "next" ? `<div class="gs-note">Restart the server to turn the map on.</div>` : ""}
    <div class="gs-mapbox"><iframe src="${url}" title="Map" loading="lazy"></iframe></div>
    <div class="gs-cardfoot"><small class="gs-muted">Empty or not loading? The first time, BlueMap needs a minute to start drawing.</small>
      <a class="gs-link" href="${url}" target="_blank" rel="noopener">Open in your browser</a><button type="button" class="gs-link" data-map-off>Remove the map</button></div>`;
}

// ---- the world

function gsWorldView(s) {
  const w = GS.world;
  if (!w) return `<div class="gs-card"><small class="gs-muted">Loading the world...</small></div>`;
  const stopped = s.state === "stopped" || s.state === "error";
  const mine = w.name ? `<div class="gs-world"><i class="gs-wthumb"></i><div><b>${gsEsc(w.name)}</b><small>${gsMb(w.size)}${w.seed ? ` · Seed ${gsEsc(w.seed)}` : ""}${w.made ? ` · Made ${new Date(w.made * 1000).toLocaleDateString([], { day: "numeric", month: "short" })}` : ""}</small></div>
      ${s.remote || s.onOld ? "" : `<button type="button" class="gs-btn" data-world-download>${GS_I.down}Download</button>`}</div>
      <small class="gs-muted gs-pad">${s.remote || s.onOld ? "" : "Download it to play alone in singleplayer, or keep your own copy."}</small>`
    : `<small class="gs-muted">There's no world yet. It's made the first time the server starts.</small>`;
  const sp = (w.singleplayer || []).map((x, i) => `<div class="gs-world small"><i class="gs-wthumb" style="background:${gsColor(x.folder)}"></i><div><b>${gsEsc(x.folder)}</b><small>Played ${gsWhen(x.played).replace(/^(Today|Yesterday)/, (m) => m.toLowerCase())}</small></div>
      <button type="button" class="gs-btn" data-world-use="${gsEsc(x.folder)}" ${stopped ? "" : 'disabled title="Stop the server first"'}>Use this</button></div>`).join("");
  const seg = [["normal", "Normal"], ["flat", "Flat"], ["large_biomes", "Big biomes"], ["amplified", "Amplified"]]
    .map(([v, l]) => `<button type="button" data-v="${v}" class="${GS.worldType === v ? "on" : ""}">${l}</button>`).join("");
  return `<div class="gs-row"><div class="gs-grow gs-col">
      <div class="gs-card"><p class="gs-cardh">This server's world</p>${mine}</div>
      ${s.remote ? "" : `<div class="gs-card"><p class="gs-cardh">Use another world</p>
        <div class="gs-drop" data-world-pick>${GS_I.folder}<span>Drag a world .zip here, like a map you downloaded, or <u>pick one</u>.</span></div>
        ${sp && !s.onOld ? `<p class="gs-sub">Your singleplayer worlds</p>${sp}` : ""}
        <small class="gs-muted gs-pad">${stopped ? "The current world is backed up first, so you can always go back." : "Stop the server first to change the world."}</small></div>`}</div>
    <div class="gs-side"><div class="gs-card gs-stack"><p class="gs-cardh">Start a new world</p>
      <small class="gs-muted">Seed (optional)</small>
      <input class="gs-input small" id="gsSeed" maxlength="60" placeholder="Empty for a random one" value="${gsEsc(GS.worldSeed)}">
      <small class="gs-muted">Type</small>
      <span class="gs-seg wrap" data-wtype>${seg}</span>
      <button type="button" class="gs-btn go gs-wide" data-world-new ${stopped ? "" : 'disabled title="Stop the server first"'}>Make new world</button>
      <small class="gs-muted gs-pad">Your current world is saved in Backups first.</small></div></div></div>`;
}

async function gsLoadWorld() {
  const id = GS.id, res = await gsCall("world", { id });
  if (GS.id !== id) return;
  if (!res.ok) return gsToast(res.error);
  GS.world = res.world;
  const box = $("gsWorldBox");
  if (GS.tab === "world" && box && GS.srv) { box.innerHTML = gsWorldView(GS.srv); if (window.VHM) VHM.stagger(box.querySelectorAll(".gs-card"), { y: 6, step: 40, dur: 360 }); }
  else if (GS.tab === "world") gsDrawServer();
}

async function gsAddWorldFile(file, t = gsHere()) {
  if (!/\.zip$/i.test(file.name)) return gsToast("Worlds come as .zip files.");
  const s = t.srv;
  if (!s || !["stopped", "error"].includes(s.state)) return gsToast("Stop the server first, then drop the world again.");
  gsToast(`Adding ${file.name}... Big worlds take a moment.`);
  const res = await gsSendFile("world", file, t);
  if (!res || !res.ok) return gsToast((res && res.error) || `Couldn't use ${file.name}.`);
  gsToast("Done! The server uses that world now. The old one is in Backups.");
  if (t.id === GS.id) GS.world = null;
  gsAfterFile(t, "world");
}

// ---- backups

function gsBackupsView(s) {
  const stopped = s.state === "stopped" || s.state === "error";
  const list = s.backups.map((b) => `<div class="gs-bk"><span>${gsWhen(b.at)}</span><em>${gsMb(b.size)}</em>
      <button type="button" class="gs-link" data-restore="${gsEsc(b.file)}" ${stopped ? "" : 'disabled title="Stop the server first"'}>Go back to this</button>
      <button type="button" class="gs-x" data-bk-delete="${gsEsc(b.file)}" title="Delete">${GS_I.x}</button></div>`).join("");
  const every = s.settings.backupHours;
  return `<div class="gs-row"><div class="gs-card gs-grow"><p class="gs-cardh">Backups of your world <button type="button" class="gs-btn" data-backup ${s.backingUp ? "disabled" : ""}>${s.backingUp ? "Backing up..." : "Back up now"}</button></p>
      ${list || `<small class="gs-muted">No backups yet. They're made by themselves while the server runs.</small>`}
      ${list && !stopped ? `<small class="gs-muted gs-pad">To go back to a backup, stop the server first.</small>` : ""}</div>
    <div class="gs-side"><div class="gs-card"><p class="gs-cardh">Back up by itself</p>
      <span class="gs-seg wrap" data-set="backupHours">${[[0, "Off"], [1, "Every hour"], [6, "Every 6 hours"], [24, "Every day"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${every === v ? "on" : ""}">${l}</button>`).join("")}</span>
      <small class="gs-muted gs-pad">Only while the server runs. The newest 10 are kept.</small></div></div></div>`;
}

// ---------------------------------------------------------------- clicks

// (3.17.0) Move this PC's server to the server PC: every file is copied, then it runs there.
async function gsMoveOld() {
  const id = GS.id;
  const res = await gsCall("old-move", { id });
  if (!res.ok) return gsToast(res.error);
  GS.move = { id, ...res.move };
  gsDrawServer();
  while (GS.move && GS.move.state === "going") {
    await new Promise((r) => setTimeout(r, 1000));
    const st = await gsCall("old-move-status", { id });
    if (!st.ok || !st.move) break;
    GS.move = { id, ...st.move };
    if (GS.view === "server" && GS.id === id && GS.tab === "settings") gsDrawServer();
  }
  const m = GS.move;
  GS.move = null;
  if (!m || m.state !== "done") return gsToast((m && m.error) || "The move stopped. Try again.");
  await gsLoadOld();
  gsToast("Moved! It runs on your server PC now. This PC kept a copy, just in case.");
  gsLoadList();
  if (m.newId && gsIsOld(m.newId)) gsOpenServer(m.newId, "console"); else { GS.view = "list"; gsDrawList(); }
}

async function gsDo(action, body, okText) {
  const res = await gsCall(action, { id: GS.id, ...body });
  if (!res.ok) { gsToast(res.error); return null; }
  if (okText) gsToast(okText);
  if (GS.view === "server") gsLoadServer(true); else gsLoadList();
  return res;
}

async function gsSet(changes) {
  GS.srv && Object.assign(GS.srv.settings, changes);
  gsDrawServer();
  await gsDo("settings", { settings: changes });
}

document.addEventListener("click", async (e) => {
  const page = $("serversTab");
  const cfg = $("gsCfg");
  if (!page || page.hidden || !(page.contains(e.target) || (cfg && cfg.contains(e.target)))) return;
  const t = (sel) => e.target.closest(sel);
  let b;
  if ((b = t("[data-copy]"))) {
    e.stopPropagation();
    navigator.clipboard.writeText(b.dataset.copy).then(() => gsToast("Copied. Send it to your friends!"));
    return;
  }
  if ((b = t("[data-start]"))) {
    e.stopPropagation();
    b.disabled = true;
    const res = await gsCall("start", { id: b.dataset.start });
    if (!res.ok) { b.disabled = false; return gsToast(res.error); }
    if (GS.view === "list") return gsOpenServer(b.dataset.start, "console");
    GS.tab = "console"; GS.stick = true;
    return gsLoadServer(true);
  }
  if (t("#gsNew")) { GS.gameQuery = ""; return gsOpenNew(); }
  if ((b = t("[data-game]"))) { gsKeepForm(); GS.form.game = b.dataset.game; return gsOpenNew(); }
  if (t("[data-game-change]")) { gsKeepForm(); GS.form.game = ""; return gsDrawNew(); }
  if ((b = t("[data-open]"))) return gsOpenServer(b.dataset.open, "overview");
  if (t("[data-back]")) { GS.cfg = null; gsDrawConfig(); GS.view = "list"; GS.id = ""; GS.remote = false; gsDrawList(); return gsLoadList(); }
  if ((b = t("[data-seg] button"))) {
    const key = b.parentElement.dataset.seg;
    GS.form[key] = b.dataset.v;
    if (key === "where") { gsKeepForm(); return gsDrawNew(); }
    if (key === "kind") {
      gsKeepForm();
      gsDrawNew();
      const v = await gsVersions(GS.form.kind);
      GS.form.mc = v.includes(GS.form.mc) ? GS.form.mc : v[0] || "";
      if (GS.view === "new") gsDrawNew();
    }
    return;
  }
  if (t("#gsMake")) return gsMake(t("#gsMake"));
  if ((b = t("[data-mod-config]"))) return gsOpenConfig(b.dataset.modConfig);
  if ((b = t("[data-cfg-file]"))) {
    if (gsCfgDirty() && !gsLeaveOk()) return;
    GS.cfg.warned = false;
    if (GS.cfg.nav === "guide") GS.cfg.nav = "all";
    return gsLoadConfig(b.dataset.cfgFile);
  }
  if (t("[data-cfg-close]") || e.target.id === "gsCfg") {
    if (gsCfgDirty() && !gsLeaveOk()) return;
    GS.cfg = null; return gsDrawConfig();
  }
  if ((b = t("[data-cfg-save]"))) return gsCfgSave(b.dataset.cfgSave === "restart");
  if (t("[data-cfg-undo]")) {
    Object.assign(GS.cfg, { changes: {}, text: GS.cfg.orig, dirty: false, warned: false });
    return gsDrawConfig();
  }
  if ((b = t("[data-cfg-mode]"))) {
    const c = GS.cfg;
    if (b.dataset.cfgMode === c.mode) return;
    if (gsCfgDirty()) return gsToast("Save or undo your changes first.");
    c.mode = b.dataset.cfgMode;
    return gsDrawConfig();
  }
  if ((b = t("[data-cfg-nav]"))) { GS.cfg.nav = b.dataset.cfgNav; GS.cfg.q = ""; if (GS.cfg.nav === "guide") await gsLoadGuide(); return gsDrawConfig(); }
  if ((b = t("[data-ez-tog]"))) { const st = GS.cfg.easy.find((x) => x.id === b.dataset.ezTog); return gsCfgChange(st.id, !gsCfgVal(st)); }
  if ((b = t("[data-ez-set]"))) return gsCfgChange(b.dataset.ezSet, Number(b.dataset.v));
  if ((b = t("[data-ez-reset]"))) { delete GS.cfg.changes[b.dataset.ezReset]; return gsDrawConfig(); }
  if ((b = t("[data-dh-radius]"))) { GS.cfg.radius = Number(b.dataset.dhRadius); return gsDrawConfig(); }
  if (t("[data-dh-again]")) { GS.cfg.guide.pregen = { state: "idle" }; return gsDrawConfig(); }
  if ((b = t("[data-dh-pregen]"))) {
    const go = b.dataset.dhPregen === "start";
    b.disabled = true;
    const res = await gsCall("dh-pregen", { id: GS.id, go, radius: GS.cfg.radius });
    if (!res.ok) { gsToast(res.error); return gsDrawConfig(); }
    if (go && GS.cfg.guide) GS.cfg.guide.pregen = { state: "running", pct: 0 };
    gsDrawConfig();
    setTimeout(async () => { await gsLoadGuide(); if (GS.cfg) gsDrawConfig(); }, 1500);
    return;
  }
  if (t("[data-playit-setup]")) {
    const res = await gsCall("playit-setup", { id: GS.id });
    if (!res.ok) return gsToast(res.error);
    if (GS.srv) GS.srv.playit = res.playit;
    return gsDrawServer();
  }
  if ((b = t("[data-pack-set]"))) {
    GS.packBusy = b.dataset.packSet; gsDrawServer();
    const res = await gsCall("pack-set", { id: GS.id, project: GS.packBusy });
    GS.packBusy = "";
    if (!res.ok) gsToast(res.error); else gsToast(`${res.title} is on. Players get it when they join.`);
    return gsLoadServer(true);
  }
  if (t("[data-pack-remove]")) return gsDo("pack-remove");
  if ((b = t("[data-map-on]"))) {
    b.disabled = true; b.textContent = "Adding...";
    const res = await gsCall("map", { id: GS.id, on: true });
    if (!res.ok) { gsToast(res.error); return gsDrawServer(); }
    gsToast(GS.srv.state === "running" ? "Added! Restart the server to turn the map on." : "Added! The map starts with the server.");
    return gsLoadServer(true);
  }
  if ((b = t("[data-map-off]"))) return recSure(b, "Sure?", () => gsDo("map", { on: false }, "Removed the map."));
  if ((b = t("[data-world-download]"))) {
    b.disabled = true; b.textContent = "Zipping...";
    const res = await gsCall("world-download", { id: GS.id });
    if (!res.ok) gsToast(res.error); else gsToast("Saved to your Downloads folder.");
    return gsDrawServer();
  }
  if ((b = t("[data-world-use]"))) return recSure(b, "Sure?", async () => {
    const res = await gsCall("world-use", { id: GS.id, folder: b.dataset.worldUse });
    if (!res.ok) return gsToast(res.error);
    gsToast("Done! The server uses that world now. The old one is in Backups.");
    GS.world = null; gsLoadWorld(); gsLoadServer(true);
  });
  if (t("[data-world-pick]")) {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".zip";
    input.onchange = () => input.files[0] && gsAddWorldFile(input.files[0]);
    return input.click();
  }
  if ((b = t("[data-wtype] button"))) { GS.worldType = b.dataset.v; return gsDrawServer(); }
  if ((b = t("[data-world-new]"))) return recSure(b, "Sure? New world", async () => {
    const res = await gsCall("world-new", { id: GS.id, seed: GS.worldSeed, type: GS.worldType });
    if (!res.ok) return gsToast(res.error);
    gsToast("Your new world is made when you start the server.");
    GS.world = null; gsLoadWorld(); gsLoadServer(true);
  });
  if (t("[data-pack-pick]")) {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".zip";
    input.onchange = () => input.files[0] && gsAddPackFile(input.files[0]);
    return input.click();
  }
  if (t("[data-mod-pick]")) {
    const input = document.createElement("input");
    input.type = "file"; input.multiple = true; input.accept = ".jar";
    input.onchange = () => gsAddModFiles([...input.files]);
    return input.click();
  }
  if ((b = t("[data-tab-go]"))) { GS.tab = b.dataset.tabGo; if (GS.tab === "overview" && !gsIsArk(GS.srv)) gsLoadPlayers(); return gsDrawServer(); }
  if (t("[data-lag-run]")) {
    const res = await gsCall("lag-check", { id: GS.id });
    if (!res.ok) return gsToast(res.error);
    return gsLagWatch();
  }
  if ((b = t("[data-lag-fix]"))) {
    b.disabled = true;
    const res = await gsCall("lag-fix", { id: GS.id, what: b.dataset.lagFix, value: Number(b.dataset.v) || null });
    gsToast(res.ok ? res.note : res.error);
    return gsLoadServer(true);
  }
  if (t("[data-lag-spark]")) {
    const res = await gsCall("lag-spark", { id: GS.id });
    if (!res.ok) return gsToast(res.error);
    return gsLagWatch();
  }
  if ((b = t("[data-lag-addspark]"))) {
    b.disabled = true; b.textContent = "Adding spark...";
    const res = await gsCall("mod-add", { id: GS.id, project: "spark" });
    gsToast(res.ok ? "spark is added. Restart the server, then run it here." : res.error);
    return gsLoadServer(true);
  }
  if ((b = t(".gs-tabs [data-tab]"))) {
    GS.tab = b.dataset.tab; GS.stick = true;
    gsDrawServer();
    if (gsIsArk(GS.srv)) { if (GS.tab === "mods" && !GS.arkFound) gsArkSuggest(); return; }
    if (GS.tab === "mods" && !GS.mods.length) gsSearchMods();
    if (GS.tab === "settings" && GS.packs === null && !GS.srv.pack) gsSearchPacks();
    if (GS.tab === "overview") gsLoadPlayers();
    if (GS.tab === "world") gsLoadWorld();
    return;
  }
  if (t("[data-stop]")) return gsDo("stop");
  if (t("[data-share-retry]")) return gsDo("share-retry", {}, "Getting a free address...");
  if (t("[data-retry]")) return gsDo("retry");
  if ((b = t("[data-kick]"))) return gsDo("kick", { name: b.dataset.kick });
  if ((b = t("[data-set] button"))) {
    const key = b.parentElement.dataset.set, num = ["maxPlayers", "memoryGb", "backupHours", "difficulty", "xp", "taming", "harvest"].includes(key);
    return gsSet({ [key]: num ? Number(b.dataset.v) : b.dataset.v });
  }
  if ((b = t("[data-toggle]"))) return gsSet({ [b.dataset.toggle]: !GS.srv.settings[b.dataset.toggle] });
  if (t("[data-allow]")) {
    const name = $("gsAddName").value.trim();
    if (!name) return $("gsAddName").focus();
    return gsDo("player", { name, allowed: true });
  }
  if ((b = t("[data-allow-name]"))) return gsDo("player", { name: b.dataset.allowName, allowed: true }, `${b.dataset.allowName} can join now.`);
  if ((b = t("[data-unallow]"))) return gsDo("player", { name: b.dataset.unallow, allowed: false });
  if ((b = t("[data-op]"))) return gsDo("player", { name: b.dataset.op, op: !b.classList.contains("on") });
  if (t("[data-folder]")) return gsDo("open-folder");
  if (t("[data-share-chat]")) return chatShareServer(GS.srv); // (3.25.0) an invite card in the chat
  if (t("[data-mgr-add]")) {
    const name = $("gsMgrName").value.trim();
    if (!name) return $("gsMgrName").focus();
    const res = await gsCall("share-invite", { id: GS.id, name });
    if (!res.ok) return gsToast(res.error);
    GS.srv.managers = res.managers; gsDrawServer();
    return gsToast(`${name} can manage this server now.`);
  }
  if ((b = t("[data-mgr-remove]"))) {
    const res = await gsCall("share-remove", { id: GS.id, name: b.dataset.mgrRemove });
    if (!res.ok) return gsToast(res.error);
    GS.srv.managers = res.managers; return gsDrawServer();
  }
  if ((b = t("[data-leave]"))) return recSure(b, "Sure?", async () => {
    const res = await gsCall("remote-leave", { id: GS.id });
    if (!res.ok) return gsToast(res.error);
    GS.shared = GS.shared.filter((x) => x.id !== GS.id); GS.view = "list"; GS.id = ""; GS.remote = false; gsDrawList(); gsLoadList();
  });
  if ((b = t("[data-move-old]"))) return recSure(b, "Move it?", () => gsMoveOld());
  if ((b = t("[data-delete]"))) return recSure(b, "Sure? This deletes the world", async () => { if (await gsDo("delete")) { GS.view = "list"; GS.id = ""; gsLoadList(); } });
  if ((b = t("[data-backup]"))) { b.disabled = true; b.textContent = "Backing up..."; return gsDo("backup", {}, "Backed up your world."); }
  if ((b = t("[data-restore]"))) return recSure(b, "Sure?", () => gsDo("restore", { file: b.dataset.restore }, "Your world went back to that backup."));
  if ((b = t("[data-bk-delete]"))) return recSure(b, "Delete?", () => gsDo("backup-delete", { file: b.dataset.bkDelete }));
  if ((b = t("[data-mod-add]"))) {
    GS.modBusy = b.dataset.modAdd; gsDrawServer();
    const res = await gsCall("mod-add", { id: GS.id, project: GS.modBusy });
    GS.modBusy = "";
    if (!res.ok) gsToast(res.error);
    else if (res.clientNeeded && res.clientNeeded.length) gsModWarn(res.clientNeeded);
    else gsToast(res.added.length > 1 ? `Added ${res.added[0]}, plus ${res.added.length - 1} it needs.` : `Added ${res.added[0] || "it"}.`);
    return gsLoadServer(true);
  }
  if (t("[data-icon-pick]")) return gsPickIcon();
  if (t("[data-icon-remove]")) return gsDo("icon-remove", {}, "Picture removed.");
  if ((b = t("[data-crash-off]"))) return gsDo("mod-toggle", { project: b.dataset.crashOff, on: false }, "Turned off. Press Start again.");
  if ((b = t("[data-mod-toggle]"))) return gsDo("mod-toggle", { project: b.dataset.modToggle, on: !b.classList.contains("on") });
  if ((b = t("[data-mod-remove]"))) return recSure(b, "Sure?", () => gsDo("mod-remove", { project: b.dataset.modRemove }));
  if ((b = t("[data-mod-update]"))) { b.textContent = "Updating..."; const r = await gsDo("mod-update", { project: b.dataset.modUpdate }, "Updated."); if (r && GS.updates) GS.updates = GS.updates.filter((u) => u.project !== b.dataset.modUpdate); return; }
  if ((b = t("[data-mod-check]"))) {
    b.textContent = "Checking...";
    const res = await gsCall("mod-updates", { id: GS.id });
    if (!res.ok) return gsToast(res.error);
    GS.updates = res.updates;
    gsToast(res.updates.length ? `${res.updates.length} can be updated.` : "Everything is up to date.");
    return gsDrawServer();
  }
  if (t("[data-modpack]")) return gsDo("modpack", {}, "Made it! Send the file to your friends to open in the Modrinth app or Prism Launcher.");
});

document.addEventListener("keydown", async (e) => {
  const page = $("serversTab");
  if (!page || page.hidden) return;
  if (e.key === "Escape") {
    const cfg = $("gsCfg");
    if (cfg && cfg.firstElementChild) {
      e.preventDefault(); e.stopPropagation();
      if (gsCfgDirty() && !gsLeaveOk()) return;
      GS.cfg = null; gsDrawConfig();
    }
    return;
  }
  if (e.key !== "Enter") return;
  if (e.target.id === "gsCmd" && e.target.value.trim()) {
    const text = e.target.value;
    e.target.value = "";
    GS.stick = true;
    const res = await gsCall("send", { id: GS.id, text });
    if (!res.ok) gsToast(res.error);
    setTimeout(() => gsLoadServer(), 300);
  } else if (e.target.id === "gsAddName") page.querySelector("[data-allow]").click();
  else if (e.target.id === "gsMgrName") page.querySelector("[data-mgr-add]").click();
  else if (e.target.id === "gsRename" && e.target.value.trim()) { e.target.blur(); }
  else if (e.target.classList.contains("gs-sw")) e.target.click();
});

document.addEventListener("input", (e) => {
  const d = e.target.dataset || {};
  if (e.target.id === "gsCfgFind" && GS.cfg) { GS.cfg.q = e.target.value; return gsDrawConfig(); }
  if (d.ezRange) { // (only the number moves while dragging; it's kept on letting go)
    const show = e.target.parentNode.querySelector("[data-ez-show]");
    if (show) show.textContent = show.textContent.replace(/^[\d.,\s\u00a0\u202f-]+/, gsNumShow(Number(e.target.value)) + " ");
    return;
  }
  if (e.target.id === "gsSeed") { GS.worldSeed = e.target.value; return; }
  if (e.target.id === "gsGameSearch") { GS.gameQuery = e.target.value; return gsDrawGames(); }
  if (e.target.id === "gsPackSearch") {
    GS.packQuery = e.target.value;
    clearTimeout(gsSearchTimer);
    gsSearchTimer = setTimeout(gsSearchPacks, 350);
    return;
  }
  if (e.target.id !== "gsModSearch") return;
  GS.modQuery = e.target.value;
  clearTimeout(gsSearchTimer);
  gsSearchTimer = setTimeout(gsSearchMods, 350);
});

document.addEventListener("change", (e) => {
  const d = e.target.dataset || {};
  if (GS.cfg && (d.ezRange || d.ezNum)) {
    const v = d.type === "int" ? Math.round(Number(e.target.value)) : Number(e.target.value);
    if (e.target.value === "" || !isFinite(v)) return gsDrawConfig();
    return gsCfgChange(d.ezRange || d.ezNum, v);
  }
  if (GS.cfg && d.ezText) return gsCfgChange(d.ezText, e.target.value);
  if (GS.cfg && d.ezPick) return gsCfgChange(d.ezPick, e.target.value);
  if (e.target.id === "gsVer" && GS.form) GS.form.mc = e.target.value;
  if (e.target.id === "gsRename" && GS.srv && e.target.value.trim() && e.target.value.trim() !== GS.srv.name) gsSet({ name: e.target.value.trim() });
});

document.addEventListener("scroll", (e) => {
  if (e.target.id !== "gsLines") return;
  const box = e.target;
  GS.stick = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
}, true);

// ---------------------------------------------------------------- opening the page

function serversTabChanged(tab) {
  clearInterval(GS.timer);
  if (tab !== "servers") { GS.cfg = null; gsDrawConfig(); GSM.key = ""; GSM.cards = 0; return; }
  if (!GS.side) { try { GS.side = localStorage.getItem("vh.serversSide") || "servers"; } catch (e) { GS.side = "servers"; } }
  // (3.25.0) one page: "mods" only while a game's own page is open (after a restart, the page starts at the top)
  if (GS.side === "mods" && !(typeof MP !== "undefined" && MP.view === "pack" && MP.packId)) GS.side = "servers";
  if (GS.side === "mods" && typeof mpOpen === "function") {
    GS.cfg = null; gsDrawConfig();
    mpOpen();
  } else if (GS.view === "server" && GS.id) gsLoadServer(true);
  else if (GS.view === "new") gsDrawNew();
  else { GS.view = "list"; gsDrawList(); gsLoadList(); if (typeof mpLoadGames === "function") mpLoadGames(); }
  GS.timer = setInterval(() => {
    if ($("serversTab").hidden || document.hidden) return;
    GS.tick++;
    if (GS.side === "mods") return typeof mpTick === "function" && mpTick(GS.tick);
    if (GS.view === "server" && (!GS.remote || GS.tick % 2 === 0)) gsLoadServer();
    if (GS.view === "server" && GS.tab === "overview" && GS.srv && !gsIsArk(GS.srv) && GS.tick % 7 === 0) gsLoadPlayers();
    else if (GS.view === "list") { gsLoadList(); if (GS.tick % 20 === 0 && typeof mpLoadGames === "function") mpLoadGames(); }
  }, 1500);
}

if (!$("serversTab").hidden) serversTabChanged("servers");

// ---- your own mod files (dragged in, or picked)

async function gsAddModFiles(files, t = gsHere()) {
  const s = t.srv;
  if (!s) return;
  const jars = files.filter((f) => /\.jar$/i.test(f.name));
  if (!jars.length) return gsToast(`Mods and plugins are .jar files. ${files.length === 1 ? "That one isn't." : "None of those are."}`);
  let added = 0;
  for (const f of jars) {
    gsToast(`Adding ${f.name}...`);
    const res = await gsSendFile("mod", f, t);
    if (!res || !res.ok) gsToast((res && res.error) || `Couldn't add ${f.name}.`);
    else added++;
  }
  if (added) gsToast(added === 1 ? "Added! It's on the server now." : `Added ${added} files to the server.`);
  if (added) gsAfterFile(t, "mods");
}

// The server a dropped or picked file goes to: the open one on this page, unless told otherwise.
function gsHere() { return { id: GS.id, srv: GS.srv, old: gsIsOld(GS.id) }; }

// (3.19.0) Sends one file (the body) to a server's mod/pack/world spot, here or on the server PC.
function gsSendFile(kind, file, t) {
  return fetch(`/api/gs-${kind}-file`, { method: "POST", body: file,
    headers: { "X-File-Name": encodeURIComponent(file.name), "X-Server-Id": t.id, ...(t.old ? { "X-On-Old": "1" } : {}) } })
    .then((r) => r.json()).catch(() => null);
}

// After a file went in: show it where the person is (Servers/Mods page, or Storage's game servers).
function gsAfterFile(t, tab) {
  if (GS.view === "server" && GS.id === t.id && !$("serversTab").hidden) {
    GS.tab = tab;
    if (tab === "world") gsLoadWorld();
    gsLoadServer(true);
  } else if (typeof stGsLoad === "function" && typeof stDraw === "function") stGsLoad().then(() => stDraw());
}

// (3.19.0) Is this .zip a Minecraft world? A world has a level.dat in it; the zip's list of files
// sits at its end, so only the last few MB are read (not the whole, maybe huge, file).
async function gsZipIsWorld(file) {
  try {
    const tail = await file.slice(Math.max(0, file.size - 8 * 1024 * 1024)).arrayBuffer();
    return new TextDecoder("latin1").decode(tail).includes("level.dat");
  } catch (e) { return false; }
}

// A dropped folder (not a file): Windows gives it as a nameless, empty "file".
function gsDroppedFolder(dt) {
  return [...((dt && dt.items) || [])].some((it) => it.kind === "file" && it.webkitGetAsEntry && (it.webkitGetAsEntry() || {}).isDirectory);
}

// (3.19.0) Files dropped on a server: a world .zip becomes its world, another .zip its resource
// pack, .jar files its mods. t = which server (see gsHere); dt = the drop's dataTransfer.
async function gsDropOn(t, files, dt) {
  const list = [...files];
  if (!list.length) return;
  if (gsIsArk(t.srv)) return gsToast("ARK mods come from the Steam Workshop. Add them in the server's Mods tab.");
  if (gsDroppedFolder(dt)) return gsToast("That's a folder. Zip it first (right-click > Send to > Compressed folder), then drop the .zip.");
  const zips = list.filter((f) => /\.zip$/i.test(f.name));
  if (zips.length === 1 && list.length === 1) return (await gsZipIsWorld(zips[0]) ? gsAddWorldFile : gsAddPackFile)(zips[0], t);
  return gsAddModFiles(list, t);
}

// (images.js asks this first when files are dropped anywhere in VaultHub.)
function gsTakesDrop(files, dt) {
  if ($("serversTab").hidden) return false;
  if (GS.view !== "server" || !GS.srv) { gsToast("Open a server first, then drop its files on it."); return true; }
  if (GS.remote) { gsToast("Only the server's owner can add files. Pick from the lists instead."); return true; }
  gsDropOn(gsHere(), files, dt);
  return true;
}
