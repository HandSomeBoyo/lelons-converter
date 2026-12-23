// (3.17.0) Storage: your server PC as your own storage server (storage.py). Only the owner account sees it.
// Setup (Tailscale on both PCs, "use this PC as your server"), then Files, Console, Game servers and Settings.

const stIc = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ST_ICONS = {
  folder: stIc('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  chart: stIc('<path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/>'),
  shield: stIc('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
  up: stIc('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
  down: stIc('<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>'),
  pc: stIc('<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 7h6M9 10h6"/><circle cx="12" cy="16" r="1"/>'),
  mon: stIc('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  video: stIc('<rect x="3" y="5" width="14" height="14" rx="2"/><path d="m17 10 4-2v8l-4-2"/>'),
  photo: stIc('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>'),
  music: stIc('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  zip: stIc('<path d="M6 3h8l4 4v14H6z"/><path d="M11 7h2M11 10h2M11 13h2"/>'),
  file: stIc('<path d="M6 3h8l4 4v14H6z"/>'),
  pen: stIc('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  trash: stIc('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  plus: stIc('<path d="M12 5v14M5 12h14"/>'),
  power: stIc('<path d="M12 3v8M7 6a7 7 0 1 0 10 0"/>'),
  restart: stIc('<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>'),
  check: stIc('<path d="m5 12 5 5L20 7"/>'),
  x: stIc('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: stIc('<path d="m15 5-7 7 7 7"/>'),
  next: stIc('<path d="m9 5 7 7-7 7"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',
  link: stIc('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
};
const stEsc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const st = {
  open: false, tab: "files", status: null, info: null, list: null, path: "", filter: "all", busy: false, error: "",
  timer: 0, xferTimer: 0, renaming: "", making: false, loading: false, pc: null, sel: "", anim: true, alerts: null,
  here: false, htab: "home", gs: { list: null, id: "", log: [], since: 0, srv: null, busy: "" },
};
// (3.17.0) On the server PC itself (it is the server), Storage is its own home screen: see stHereMain.
const stHerePost = (what, body) => stPost("here", { ...(body || {}), here: what });
const stDoPc = (body) => st.here ? stHerePost("do", body) : stPost("do", body);

function stIsOwner() { const u = typeof sfxUser === "function" && sfxUser(); return !!(u && u.isOwner); }

function stSideButton() {
  const b = $("storageSideBtn");
  if (b) b.hidden = !stIsOwner();
  if (!stIsOwner() && st.open && typeof showTab === "function") showTab("home");
}

function storageAccountChanged() { stSideButton(); if (st.open && stIsOwner()) stRefresh(true); }

function storageTabChanged(tab) {
  const was = st.open;
  st.open = tab === "storage";
  if (st.open && !was) { st.anim = true; stRefresh(true); }
  if (!st.open) { clearTimeout(st.timer); stViewClose(); }
}

async function stPost(action, body) {
  try { return await api("/api/st-" + action, body || {}); } catch (e) { return { ok: false, error: "offline" }; }
}

// ---- numbers in plain words
function stSize(n) {
  n = Number(n) || 0;
  if (n >= 1e12) return (n / 1e12).toFixed(n >= 1e13 ? 0 : 1) + " TB";
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e11 ? 0 : 1) + " GB";
  if (n >= 1e6) return Math.round(n / 1e6) + " MB";
  if (n >= 1e3) return Math.round(n / 1e3) + " KB";
  return n + " bytes";
}
function stWhen(t) {
  const d = new Date(t * 1000), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return "Today, " + hm;
  if (days === 1) return "Yesterday";
  if (days < 7) return days + " days ago";
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}
function stUp(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600);
  return d ? `up ${d} day${d === 1 ? "" : "s"}` : h ? `up ${h} h` : "just started";
}

// ---- loading
async function stRefresh(fresh) {
  clearTimeout(st.timer);
  clearTimeout(st.again);
  if (!st.open || !stIsOwner()) return;
  const res = await stPost("status", { fresh: !!fresh });
  if (res.ok) {
    st.status = res;
    st.error = "";
    st.here = !!(res.server && res.server.on);
    if (st.here) {
      await stLoadInfo();
      if (st.htab === "settings" && (!st.pc || fresh)) await stLoadPc();
      if (st.htab !== "settings") await stGsLoad();
    } else if (stTarget()) {
      if (!st.list || fresh) { await stLoadList(st.path); if (!st.info) stDrawKeep(); }  // (3.24.1: the files don't wait for the rest)
      if (st.tab === "console" || !st.info || fresh) await stLoadInfo();
      if (st.tab === "settings" && (!st.pc || fresh)) await stLoadPc();
      if (st.tab === "gs") await stGsLoad();
    }
    stTransfersLoop(res.transfers);
  } else st.error = res.error || "offline";
  const typing = document.activeElement && $("storageTab").contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName);
  if (!typing) stDraw();
  else if (document.activeElement.id === "stGsCmd" && $("stGsLog")) {  // (typing a command: only the log moves)
    const box = $("stGsLog"), html = stGsConsole().match(/<div class="sh-log" id="stGsLog">([\s\S]*?)<\/div>\s*<div class="sh-cmd">/);
    if (html) { box.innerHTML = html[1]; box.scrollTop = box.scrollHeight; }
  }
  const quick = st.here || st.tab === "console" || st.tab === "gs";  // (Files: 20 s)
  const gsOpen = st.gs.id && (st.here ? st.htab === "gs" : st.tab === "gs");
  st.timer = setTimeout(() => stRefresh(false), gsOpen ? 3000 : quick ? 10000 : 20000);
}

function stTarget() { return st.status && st.status.servers && st.status.servers[0]; }

async function stLoadList(path) {
  // (3.24.1) Only the newest one counts: on a slow connection an older answer put you back in the folder you just left.
  const turn = st.listTurn = (st.listTurn || 0) + 1;
  st.loading = true;
  const res = await stPost("list", { p: path });
  if (turn !== st.listTurn) return;
  st.loading = false;
  if (res.ok) { st.list = res; st.path = res.path; }
  // (3.24.1) One slow answer isn't gone: ask again soon. The setup page only comes when the server really isn't found.
  else if (res.error === "offline") { st.list = null; st.again = setTimeout(() => stRefresh(true), 3000); }
  else if (res.error) { callToast(res.error); if (path) return stLoadList(""); }
}

async function stLoadInfo() {
  const res = st.here ? await stHerePost("info") : await stPost("info");
  if (res.ok) st.info = res;
}

// ---- drawing
function stDraw() {
  const page = $("storageTab");
  if (!page || !st.open) return;
  const s = st.status;
  if (!s) { page.innerHTML = `<div class="st-page"><h1 class="headline">Storage.<br><em>Your files and game servers, on your server PC.</em></h1><div class="st-empty">Looking for your server…</div></div>`; return; }
  const target = stTarget();
  let body;
  if (s.server && s.server.on) body = stHereMain();
  else if (target) body = stMain(target);
  else if (SL.again) body = stBackSoon();
  else body = stSetup();
  const enter = st.anim === true ? " st-enter" : st.anim === "rows" ? " st-enter-rows" : "";
  page.innerHTML = `<div class="st-page${enter}">${body}</div>${stTransfersHtml()}`;
  stWire(page);
  stBeam(page);
  st.anim = false;
}

// ---- Open desert: every tab opens with one huge number right on the dunes (stHero), and the rest sits on blackish
// panels (.st-pan). Files' number is filled with sand, as high as the storage is full. Motion is off for html.no-gpu.
const ST_KCOL = { video: "var(--st-video, var(--accent))", photo: "var(--st-vi)", other: "var(--st-cy)" };
const ST_KLAB = { video: "Videos", photo: "Photos", other: "Other" };
function stTabs() {
  const tabs = [["files", "Files"], ["console", "Console"], ["gs", "Game servers"], ["settings", "Settings"]];
  return `<div class="st-otabs st-beamtabs" role="tablist"><span class="st-beam" aria-hidden="true"></span>${tabs.map(([id, label]) => `<button type="button" role="tab" data-st-tab="${id}" aria-selected="${st.tab === id}" class="${st.tab === id ? "on" : ""}">${label}</button>`).join("")}</div>`;
}

// The beam under the tabs slides from the tab you were on to the new one.
function stBeam(page) {
  page.querySelectorAll(".st-beamtabs, .sh-tabs").forEach((bar) => {
    let beam = bar.querySelector(".st-beam");
    if (!beam) { beam = document.createElement("span"); beam.className = "st-beam"; bar.prepend(beam); }
    const on = bar.querySelector("button.on");
    if (!on) return;
    const key = bar.classList.contains("sh-tabs") ? "h" : "m";
    const to = [on.offsetLeft, on.offsetWidth];
    const from = (st.beam || {})[key] || to;
    beam.style.transition = "none";
    beam.style.width = from[1] + "px"; beam.style.transform = `translateX(${from[0]}px)`;
    if (from[0] !== to[0] || from[1] !== to[1]) {
      beam.offsetWidth;  // (start from the old place)
      beam.style.transition = "";
      beam.style.width = to[1] + "px"; beam.style.transform = `translateX(${to[0]}px)`;
    }
    st.beam = { ...(st.beam || {}), [key]: to };
  });
}

function stKinds(i) {
  const sp = (i && i.space) || null, k = (i && i.kinds) || {};
  const other = sp ? Math.max(0, sp.used - (k.video || 0) - (k.photo || 0)) : (k.other || 0);
  return [["video", k.video || 0], ["photo", k.photo || 0], ["other", other]];
}

function stTower(small) {
  return `<div class="st-tower${small ? " small" : ""}" aria-hidden="true"><div class="f"><div class="bay"><i class="a"></i></div><div class="bay"><i></i></div><div class="bay"><i></i></div><div class="grl"></div></div><div class="s"></div></div>`;
}

// Its own ring for the server PC's home screen (kept small there).
function stRing(space, kinds) {
  const r = 34, c = 2 * Math.PI * r;
  const total = (space && space.total) || 1;
  let at = 0;
  const arcs = stKinds({ space, kinds }).filter(([, v]) => v > 0).map(([k, v]) => {
    const part = Math.min(1, v / total);
    const el = `<circle cx="42" cy="42" r="${r}" stroke="${ST_KCOL[k]}" stroke-width="9" stroke-dasharray="${Math.max(0, part * c - 2)} ${c}" stroke-dashoffset="${-at * c}"/>`;
    at += part;
    return el;
  }).join("");
  return `<svg class="st-ring" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" stroke="var(--panel2)" stroke-width="9"/>${arcs}</svg>`;
}

// The top of a tab: a huge number or name, what it means under it, and what you can do on the right.
function stHero(big, sub, right, foot) {
  return `<div class="st-dh"><div class="st-dh-l">${big}<div class="st-dh-sub">${sub}</div></div><div class="st-dh-r"><div class="st-row">${right}</div>${foot || ""}</div></div>`;
}
const stBig = (text, unit) => `<div class="st-big">${stEsc(text)}${unit ? `<small>${unit}</small>` : ""}</div>`;
const stOn = (text) => `<span class="st-on"><i class="st-dot"></i>${text}</span>`;

function stFilesHero(target) {
  const i = st.info || {}, sp = i.space;
  const going = (st.status.transfers || []).filter((j) => j.state === "going");
  const speed = going.reduce((a, j) => a + (j.speed || 0), 0);
  const how = target.via === "account" ? "Direct, through your account" : target.direct !== false ? "Direct, at home" : "Through Tailscale";
  const full = sp && sp.total ? Math.min(1, Math.max(0, sp.used / sp.total)) : 0;
  // (the sand carries on from where it was when the page is drawn again)
  const free = sp ? stSize(sp.free) : "…";
  const big = `<div class="st-big st-sand" style="--full:${full.toFixed(3)};--at:-${(performance.now() / 1000 % 3600).toFixed(2)}s" title="${sp ? Math.round(full * 100) + "% full" : ""}">${free}</div>`;
  const key = stKinds(i).filter(([, v]) => v > 0).map(([k, v]) => `<span><i style="background:${ST_KCOL[k]}"></i>${ST_KLAB[k]}<b>${stSize(v)}</b></span>`).join("");
  const screen = typeof rdConnect === "function" ? `<button type="button" class="st-btn" data-st-act="screen"${st.screenBusy ? " disabled" : ""}>${ST_ICONS.mon}${st.screenBusy ? "Opening…" : "See its screen"}</button>` : "";
  return stHero(big, sp ? `free of ${stSize(sp.total)}` : "Checking how full it is…",
    `<span title="${stEsc(how)}">${stOn(speed ? `Moving ${stSize(speed)}/s` : "Server PC online")}</span>${screen}`, `<div class="st-key">${key}</div>`);
}

function stMain(target) {
  const how = target.via === "account" ? "Linked, direct" : "Linked";
  const head = `<div class="st-head"><div class="st-lk-anchor"><h1 class="st-title">Storage<button type="button" class="st-linked" data-st-act="link-pop" aria-expanded="${!!st.linkPop}"><i></i>${how}</button><i class="beta-tag" title="Still being worked on">Beta</i></h1>${st.linkPop ? stLinkPop(target) : ""}</div>${stTabs()}</div>`;
  const view = st.tab === "console" ? stConsoleView() : st.tab === "gs" ? stGsHero() + stGsTab() : st.tab === "settings" ? stSetHero(target) + stSettings() : stFilesHero(target) + stFiles();
  return `<div class="st-od">${head}<div class="st-view">${view}</div></div>`;
}

function stGsHero() {
  const list = st.gs.list;
  if (!list) return "";
  const on = list.filter((s) => s.state === "running"), playing = on.reduce((a, s) => a + (s.players || []).length, 0);
  return stHero(stBig(on.length, `of ${list.length}`), `game server${list.length === 1 ? "" : "s"} running`,
    `${on.length ? stOn(playing ? `${playing} playing now` : "Nobody playing") : ""}<button type="button" class="st-btn" data-st-act="gs-new">${ST_ICONS.plus}New server</button>`);
}

function stSetHero(target) {
  if (!st.pc) return "";
  return stHero(stBig(st.pc.name || target.name), "Changes go to it right away.",
    `${stOn("Online")}<button type="button" class="st-btn" data-st-act="lock">${ST_X.lock}Lock it</button><button type="button" class="st-btn" data-st-act="restart">${ST_ICONS.restart}Restart</button><button type="button" class="st-btn red" data-st-act="shutdown">${ST_ICONS.power}Shut down</button>`);
}

// (3.23.0) Press "Linked": how this PC reaches the server PC, and which PCs may come in through your account.
function stLinkPop(target) {
  const acct = target.via === "account";
  const speed = acct ? Math.max(SL.bytes.inRate || 0, SL.bytes.outRate || 0) : 0;
  const route = (on, title, text) => `<div class="st-lk-r${on ? " on" : ""}"><span class="k">${on ? ST_ICONS.check : ""}</span><div><b>${title}</b><small>${text}</small></div></div>`;
  const links = st.links;
  const list = !links ? `<div class="st-mute small">Loading…</div>` : !links.length ? `<div class="st-mute small">None yet.</div>`
    : links.map((l) => `<div class="st-lk-pc sm"><span class="ic">${ST_ICONS.mon}</span><div class="n"><b>${stEsc(l.name)}</b><small>${l.last ? "Last in " + stEsc(stAgo(l.last).toLowerCase()) : "Allowed " + stEsc(stAgo(l.added).toLowerCase())}</small></div><button type="button" class="st-link" data-st-act="forget-link" data-key="${stEsc(l.id)}">Remove</button></div>`).join("");
  return `<div class="st-lk-pop" role="dialog" aria-label="Connection">
    <div class="st-lk-h"><b>Connection to ${stEsc(target.name)}</b><span class="st-pill ok">Good</span></div>
    <div class="st-lk-route">${route(acct, "Through your VaultHub account", "PC to PC, locked. Works from anywhere.")}${route(!acct, "Through Tailscale", target.direct === false ? "Through Tailscale's relay." : "Direct, on Tailscale.")}</div>
    ${acct ? `<div class="st-lk-kv"><div><small>Ping</small><b>${SL.ping ? SL.ping + " ms" : "…"}</b></div><div><small>Moving</small><b>${speed > 50000 ? stSize(speed) + "/s" : "Quiet"}</b></div><div><small>Locked</small><b>Yes</b></div></div>` : ""}
    <div class="st-lk-h sm"><b>PCs allowed in through your account</b></div>${list}
    ${acct ? `<div class="st-row st-lk-foot"><button type="button" class="st-btn sm" data-st-act="sl-disconnect">Disconnect</button></div>` : ""}</div>`;
}

// Picking a file: only the rows and the preview change (no full redraw).
function stPick() {
  document.querySelectorAll("#storageTab .st-fl[data-st-file]").forEach((r) => r.classList.toggle("sel", r.dataset.stFile === st.sel));
  const box = document.querySelector("#storageTab .st-insp");
  if (box) { box.outerHTML = stInspector(); const n = document.querySelector("#storageTab .st-insp"); if (n) n.classList.add("st-pop"); }
}

// ---- Files: icons, or a list with the picked file big on the right (remembered)
const stIsGrid = () => loadPref("stView") !== "list";
const ST_FILTERS = [["all", "All"], ["video", "Videos"], ["photo", "Photos"], ["music", "Music"], ["other", "Other"]];

function stFiles() {
  const l = st.list;
  const crumbs = ["All files", ...(st.path ? st.path.split("/") : [])];
  const crumbHtml = crumbs.map((c, n) => n === crumbs.length - 1 ? `<b>${stEsc(c)}</b>` : `<button type="button" class="st-crumb" data-st-go="${stEsc(crumbs.slice(1, n + 1).join("/"))}">${stEsc(c)}</button><span class="st-mute">/</span>`).join("");
  const items = (l ? l.items : []).filter((it) => it.dir || st.filter === "all" || (st.filter === "other" ? !["video", "photo", "music"].includes(it.kind) : it.kind === st.filter));
  const files = items.filter((it) => !it.dir);
  if (!files.some((it) => (st.path ? st.path + "/" : "") + it.name === st.sel)) st.sel = files.length ? (st.path ? st.path + "/" : "") + files[0].name : "";
  const grid = stIsGrid(), pins = stPinRow(), pinned = new Set(st.path ? [] : stPins());
  const dirs = items.filter((it) => it.dir && !(grid && pinned.has(it.name)));  // (a pinned one is already on top)
  const making = st.making ? `<div class="st-fl st-new"><span class="st-fl-t folder">${ST_FOLDER}</span><div class="st-fl-n"><input class="st-name-in" id="stNewName" value="New folder" maxlength="120" aria-label="Folder name"></div><div class="st-row"><button type="button" class="st-mini y" data-st-act="mkdir-ok">Make</button><button type="button" class="st-mini" data-st-act="mkdir-no">Cancel</button></div></div>` : "";
  const empty = !items.length && !st.making ? `<div class="st-none">${l ? (st.filter === "all" ? "Nothing here yet. Drop files on this page, or press Upload." : "Nothing of that kind in this folder.") : "Loading…"}</div>` : "";
  const look = `<div class="st-look" role="group" aria-label="View">${[["grid", ST_X.grid, "Icons"], ["list", ST_X.rows, "List"]].map(([id, ic, l]) => `<button type="button" data-st-look="${id}" class="${grid === (id === "grid") ? "on" : ""}" aria-pressed="${grid === (id === "grid")}" title="${l}">${ic}</button>`).join("")}</div>`;
  const sec = (title, cls, html) => html ? `<h4 class="st-sec">${title}</h4><div class="${cls}">${html}</div>` : "";
  const body = grid ? sec("Pinned", "st-dirs", pins) + sec("Folders", "st-dirs", making + dirs.map(stTile).join("")) + sec("Files", "st-docs", files.map(stTile).join(""))
    : `${items.length || st.making ? `<div class="st-fl st-fl-hd"><span></span><span>Name</span><span>Size</span><span>Changed</span></div>` : ""}<div class="st-rows">${making}${items.map(stTile).join("")}</div>`;
  return `<div class="st-tool"><div class="st-pills" role="group" aria-label="Show">${ST_FILTERS.map(([id, label]) => `<button type="button" class="st-chip${st.filter === id ? " on" : ""}" data-st-filter="${id}">${label}</button>`).join("")}</div>
      <div class="st-row st-tool-r">${look}<button type="button" class="st-btn" data-st-act="mkdir">${ST_ICONS.plus}New folder</button><button type="button" class="st-btn sand" data-st-act="upload">${ST_ICONS.up}Upload</button></div></div>
    <div class="st-files${grid ? " icons" : ""}"><div class="st-pan st-flist">
      ${st.path ? `<div class="st-crumbs"><button type="button" class="st-crumb back" data-st-go="${stEsc(st.path.split("/").slice(0, -1).join("/"))}" title="Back">${ST_ICONS.back}</button>${crumbHtml}</div>` : ""}${body}${empty}</div>
    ${grid ? "" : stInspector()}</div>
    <div class="st-drop" id="stDrop" hidden><div>${ST_ICONS.up}<b>Drop to put it on your server</b><span class="st-mute">into ${stEsc(st.path || "Storage")}</span></div></div>`;
}

// The folder itself, in its color (--fc): a darker back with a plain front.
const ST_FOLDER = '<svg class="st-dir" viewBox="0 0 120 94" aria-hidden="true"><path class="b" d="M4 18A12 12 0 0 1 16 6H44c4 0 7 1.2 9.6 3.9L58 14.5H104A12 12 0 0 1 116 26.5V76A12 12 0 0 1 104 88H16A12 12 0 0 1 4 76Z"/><rect class="f" x="4" y="27" width="112" height="61" rx="14"/></svg>';

// Folder colors: every folder is the same warm yellow, until you open its menu (⋯ or right-click) and pick
// another. Saved on this PC by the folder's path [pref stFolderColors].
const ST_FCOLS = [["", "Yellow", "#f5b83d"], ["orange", "Orange", "#f08a3c"], ["red", "Red", "#e5534b"], ["pink", "Pink", "#e86aa6"],
  ["purple", "Purple", "#9a74e8"], ["blue", "Blue", "#4d94f0"], ["teal", "Teal", "#2fb8a8"], ["green", "Green", "#5cbf62"], ["gray", "Gray", "#8e9399"]];
const stFolderCols = () => { try { return JSON.parse(loadPref("stFolderColors") || "{}") || {}; } catch { return {}; } };
function stFolderCol(rel) {
  const id = stFolderCols()[rel] || "";
  return (ST_FCOLS.find((c) => c[0] === id) || ST_FCOLS[0])[2];
}
function stSetFolderCol(rel, id) {
  const all = stFolderCols();
  if (id) all[rel] = id; else delete all[rel];
  savePref("stFolderColors", JSON.stringify(all));
}
// Pinned folders: they come first, over the other folders. Saved on this PC, in the order you pinned them [pref stPins].
const stPins = () => { try { const l = JSON.parse(loadPref("stPins") || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
function stPinRow() {
  if (st.path || !st.list) return "";
  const top = new Map(st.list.items.filter((it) => it.dir).map((it) => [it.name, it]));
  return stPins().filter((p) => top.has(p.split("/")[0])).map((p, n) => {  // (one that's gone from the server stays away)
    if (top.has(p)) return stTile(top.get(p), n);
    const parts = p.split("/"), name = parts.pop();
    return `<div class="st-fl dir" data-st-go="${stEsc(p)}" style="--i:${n};--fc:${stFolderCol(p)}"><span class="st-fl-t folder">${ST_FOLDER}</span><div class="st-fl-n"><b title="${stEsc(p)}">${stEsc(name)}</b><small>in ${stEsc(parts.join(" / "))}</small></div>${stMore(p)}</div>`;
  }).join("");
}
// A folder was renamed (to = its new path) or deleted (no to): its color and pin, and those of folders inside it, follow.
function stFolderMoved(from, to) {
  const at = (p) => p !== from && !p.startsWith(from + "/") ? p : to ? to + p.slice(from.length) : "";
  savePref("stFolderColors", JSON.stringify(Object.fromEntries(Object.entries(stFolderCols()).map(([p, c]) => [at(p), c]).filter(([p]) => p))));
  savePref("stPins", JSON.stringify(stPins().map(at).filter(Boolean)));
}
const stMore = (rel) => `<div class="st-acts"><button type="button" class="st-ico" data-st-act="folder-menu" data-p="${stEsc(rel)}" title="More" aria-label="More">${ST_X.dots}</button></div>`;
// A folder's menu: pin, download, rename, delete and its color.
function stFolderMenu(rel, x, y) {
  stColorClose();
  const now = stFolderCols()[rel] || "", pinned = stPins().includes(rel);
  const here = rel.split("/").slice(0, -1).join("/") === st.path;  // (a pinned one from deeper down: rename and delete it where it lives)
  const item = (act, ic, label, more = "") => `<button type="button" class="st-mi${act === "delete" ? " red" : ""}" data-m="${act}" data-p="${stEsc(rel)}" ${more}>${ic}${label}</button>`;
  const box = document.createElement("div");
  box.className = "st-cpop"; box.id = "stCpop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Folder");
  box.innerHTML = item("pin", ST_X.star, pinned ? "Unpin" : "Pin to the top") + item("download", ST_ICONS.down, "Download", 'data-dir="1"')
    + (here ? item("rename", ST_ICONS.pen, "Rename") + item("delete", ST_ICONS.trash, "Delete") : "")
    + `<b>Color</b><div class="st-cpop-row">${ST_FCOLS.map(([id, label, hex]) => `<button type="button" class="${id === now ? "on" : ""}" data-fc="${id}" title="${label}" aria-label="${label}" style="--fc:${hex}"></button>`).join("")}</div>`;
  document.body.appendChild(box);
  const w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  box.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
  box.onclick = (e) => {
    const m = e.target.closest("[data-m]");
    if (m) {
      const sure = m.dataset.m !== "delete" || m.dataset.sure;  // (delete asks once more, right on the button)
      stAct(m.dataset.m, m);
      if (sure) stColorClose();
      return;
    }
    const b = e.target.closest("[data-fc]");
    if (!b) return;
    stSetFolderCol(rel, b.dataset.fc);
    stColorClose();
    document.querySelectorAll("#storageTab .st-fl.dir[data-st-go]").forEach((r) => { if (r.dataset.stGo === rel) r.style.setProperty("--fc", stFolderCol(rel)); });
  };
  box.querySelector("button").focus({ preventScroll: true });
  setTimeout(() => document.addEventListener("pointerdown", stColorOut, true));
  document.addEventListener("keydown", stColorKey, true);
}
function stColorOut(e) { if (!e.target.closest("#stCpop")) stColorClose(); }
function stColorKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stColorClose(); } }
function stColorClose() {
  const box = $("stCpop");
  if (box) box.remove();
  document.removeEventListener("pointerdown", stColorOut, true);
  document.removeEventListener("keydown", stColorKey, true);
}

function stTile(it, n) {
  const rel = (st.path ? st.path + "/" : "") + it.name;
  const renaming = st.renaming === rel;
  const name = renaming ? `<input class="st-name-in" id="stRenameIn" value="${stEsc(it.name)}" maxlength="120" aria-label="New name">` : `<b title="${stEsc(it.name)}">${stEsc(it.name)}</b>`;
  const sub = it.dir ? `${it.count || 0} item${it.count === 1 ? "" : "s"}` : stEsc((stExt(it.name) || "file").toUpperCase());
  const actions = renaming ? `<div class="st-row"><button type="button" class="st-mini y" data-st-act="rename-ok" data-p="${stEsc(rel)}">Save</button><button type="button" class="st-mini" data-st-act="rename-no">Cancel</button></div>`
    : it.dir ? stMore(rel) : `<div class="st-acts"><button type="button" class="st-ico" data-st-act="download" data-p="${stEsc(rel)}" data-size="${it.size}" title="Download">${ST_ICONS.down}</button><button type="button" class="st-ico" data-st-act="rename" data-p="${stEsc(rel)}" title="Rename">${ST_ICONS.pen}</button><button type="button" class="st-ico danger" data-st-act="delete" data-p="${stEsc(rel)}" title="Delete">${ST_ICONS.trash}</button></div>`;
  const pic = stHasThumb(it) ? `<img class="st-img" src="/st-thumb?p=${encodeURIComponent(rel)}&v=${it.mtime}-${it.size}" alt="" loading="lazy" decoding="async">` : "";
  const thumb = `<span class="st-fl-t ${it.dir ? "folder" : it.kind}">${it.dir ? ST_FOLDER : ST_ICONS[it.kind] || ST_ICONS.file}${pic}</span>`;
  const attrs = renaming ? "" : it.dir ? `data-st-go="${stEsc(rel)}"` : `data-st-file="${stEsc(rel)}" data-size="${it.size}"`;
  return `<div class="st-fl${it.dir ? " dir" : ""}${!it.dir && st.sel === rel ? " sel" : ""}" ${attrs} style="--i:${Math.min(n || 0, 14)}${it.dir ? ";--fc:" + stFolderCol(rel) : ""}">${thumb}<div class="st-fl-n">${name}${renaming ? "" : `<small>${sub}</small>`}</div>
    <span class="st-fl-s">${it.dir ? "" : stSize(it.size)}</span><small class="st-fl-d">${stWhen(it.mtime)}</small>${actions}</div>`;
}

function stInspector() {
  const it = st.sel && stItemOf(st.sel);
  if (!it) return `<div class="st-fr st-insp st-insp-empty"><div class="st-node">${ST_ICONS.file}</div><b>Pick a file</b><span class="st-mute small">It shows up here, big.</span></div>`;
  const rel = st.sel, view = stCanView(rel);
  const pic = stHasThumb(it) ? `<img class="st-img" src="/st-thumb?p=${encodeURIComponent(rel)}&v=${it.mtime}-${it.size}&big=1" alt="" decoding="async">` : "";
  const folder = rel.includes("/") ? rel.split("/").slice(0, -1).join(" / ") : "Storage";
  const kinds = { video: "Video", photo: "Picture", music: "Music" };
  return `<div class="st-fr st-insp hot">
    <div class="st-pv ${it.kind}" ${view ? `data-st-act="view" data-p="${stEsc(rel)}" role="button" tabindex="0" title="Open"` : ""}>${ST_ICONS[it.kind] || ST_ICONS.file}${pic}
      ${view && it.kind !== "photo" ? `<span class="st-pv-play">${ST_ICONS.play}</span>` : ""}<span class="st-pv-tag">${stEsc((stExt(it.name) || "file").toUpperCase())}</span></div>
    <div><b class="st-pv-name" title="${stEsc(it.name)}">${stEsc(it.name)}</b><div class="st-mute small">${stEsc(folder)}</div></div>
    <div class="st-kv"><div><small>Size</small><b>${stSize(it.size)}</b></div><div><small>Kind</small><b>${kinds[it.kind] || "File"}</b></div><div><small>Changed</small><b>${stWhen(it.mtime)}</b></div><div><small>Where</small><b>Your server PC</b></div></div>
    <div class="st-row">${view ? `<button type="button" class="st-btn y" data-st-act="view" data-p="${stEsc(rel)}">${ST_ICONS.play}${it.kind === "photo" ? "Open" : "Play"}</button>` : ""}<button type="button" class="st-btn" data-st-act="download" data-p="${stEsc(rel)}" data-size="${it.size}">${ST_ICONS.down}Download</button></div></div>`;
}

// ---- Console: how busy it is, the last hour right on the dunes, four numbers, then what happened, drives and power
function stScope(i) {
  const lines = [[i.net, "var(--st-cy)", "a"], [i.cpu, "var(--sand)", "b"]].map(([s, col, id], n) => {
    const d = (s || []).map((p) => p[1]);
    if (d.length < 2) return "";
    const mx = n ? 100 : Math.max(1, ...d) * 1.2;
    const at = d.map((v, k) => [k * 600 / (d.length - 1), 180 - Math.min(v, mx) / mx * 165]);
    // (soft bends between the points)
    const line = at.map(([x, y], k) => { if (!k) return `M${x} ${y.toFixed(1)}`; const [a, b] = at[k - 1], m = ((a + x) / 2).toFixed(1); return `C${m} ${b.toFixed(1)} ${m} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`; }).join(" ");
    return `<linearGradient id="stSc${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${col};stop-opacity:.4"/><stop offset="1" style="stop-color:${col};stop-opacity:0"/></linearGradient>
      <path d="${line} L600 182 L0 182Z" fill="url(#stSc${id})"/><path d="${line}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  }).join("");
  if (!lines) return `<div class="st-spark-empty">The graph fills in over the next minutes.</div>`;
  return `<div class="st-scope"><svg viewBox="0 0 600 182" preserveAspectRatio="none" aria-hidden="true">${lines}</svg></div>
    <div class="st-scope-x"><span>1 hour ago</span><span class="k"><i style="background:var(--sand)"></i>Processor<i style="background:var(--st-cy)"></i>Transfers</span><span>Now</span></div>`;
}

function stConsoleView() {
  const i = st.info;
  if (!i) return `<div class="st-empty">Loading…</div>`;
  const last = (s) => s && s.length ? s[s.length - 1][1] : null;
  const cpu = last(i.cpu), net = last(i.net), temp = last(i.temp);
  const sp = i.space;
  const num = (col, value, sub) => `<div><i style="background:${col}"></i><b>${value}</b><small>${stEsc(sub)}</small></div>`;
  const nums = num("var(--st-vi)", i.mem ? stSize(i.mem.used) : "…", i.mem ? `of ${stSize(i.mem.total)} memory` : "memory")
    + num(temp > 80 ? "var(--red)" : "var(--green)", temp == null ? "?" : Math.round(temp) + "°C", temp == null ? (i.tempKnown === false ? "Windows doesn't share the heat" : "Checking the heat…") : temp > 80 ? "Hot. Check the fans." : temp > 65 ? "Warm" : "Cool")
    + num("var(--st-cy)", net == null ? "…" : net >= 0.05 ? net.toFixed(net < 10 ? 1 : 0) + " MB/s" : "Quiet", "to and from it")
    + num("var(--sand)", sp ? stSize(sp.used) : "…", sp ? `of ${stSize(sp.total)} used` : "used");
  const unhealthy = (i.disks || []).filter((d) => d.health && d.health !== "Healthy");
  const healthLine = !(i.disks || []).length ? "" : unhealthy.length ? `<span class="st-pill bad">${stEsc(unhealthy[0].name)}: ${stEsc(unhealthy[0].health)}</span>` : `<span class="st-chip-line"><span class="st-dot"></span>All drives healthy</span>`;
  const busy = (st.status.transfers || []).some((j) => j.state === "going");
  const drives = (i.drives || []).map((d) => {
    const pct = d.total ? Math.round(d.used / d.total * 100) : 0;
    return `<div class="st-dr"><span class="st-led${d.storage && busy ? " busy" : ""}"></span><div><b>${stEsc(d.label || "Local disk")} (${stEsc(d.drive)})</b><small class="st-mute">${d.storage ? "Your storage is here" : "Windows"}</small></div>
      <div class="st-dr-m"><small>${stSize(d.used)} of ${stSize(d.total)}</small><span class="st-bar-line"><i style="width:${Math.max(pct, 1.5)}%"></i></span></div></div>`;
  }).join("");
  const evs = (i.events || []).slice(0, 5).map(([t, kind, text]) => `<div class="st-ev"><i class="k-${stEsc(kind)}"></i><span>${stEsc(text)}</span><small class="st-mute">${stEsc(stAgo(t))}</small></div>`).join("")
    || `<div class="st-mute small">Nothing yet.</div>`;
  const days = (i.days || []).map((d) => {
    const share = d.minutes / 1440;
    return `<i class="${share >= 0.98 ? "full" : share > 0 ? "part" : ""}" title="${stEsc(d.day)}: ${share >= 0.98 ? "on all day" : share > 0 ? "on for " + Math.round(d.minutes / 60) + " h" : "off"}"></i>`;
  }).join("");
  const up = i.uptime || 0, ud = Math.floor(up / 86400), uh = Math.floor(up / 3600);
  const on = up < 3600 ? "Just started" : `On for ${ud ? `${ud} day${ud === 1 ? "" : "s"}` : `${uh} hour${uh === 1 ? "" : "s"}`}`;
  return stHero(stBig(cpu == null ? "…" : Math.round(cpu) + "%"), "busy right now",
    `${stOn(on)}<button type="button" class="st-btn" data-st-act="restart">${ST_ICONS.restart}Restart</button><button type="button" class="st-btn red" data-st-act="shutdown">${ST_ICONS.power}Shut down</button>`)
    + `${stScope(i)}<div class="st-nums">${nums}</div>
    <div class="st-c2"><div class="st-pan"><div class="st-h3">What happened</div><div class="st-evs">${evs}</div></div>
      <div class="st-pan"><div class="st-h3">Drives${healthLine}</div><div class="st-drs">${drives || `<div class="st-mute">No drives found.</div>`}</div>
        ${days ? `<div class="st-h3 st-h3-b">The last 30 days</div><div class="st-days">${days}</div><div class="st-mute small st-days-note">Green is on all day.</div>` : ""}</div></div>`;
}

// ---- (3.17.0) previews: real pictures in the grid, and a viewer that plays straight from the server PC
const ST_NO_THUMB = ["heic", "heif", "raw", "dng"];
function stExt(name) { return (name.split(".").pop() || "").toLowerCase(); }
function stHasThumb(it) { return (it.kind === "video" || it.kind === "photo") && !ST_NO_THUMB.includes(stExt(it.name)); }
function stItemOf(rel) { return ((st.list && st.list.items) || []).find((it) => (st.path ? st.path + "/" : "") + it.name === rel); }
function stCanView(rel) {
  const it = stItemOf(rel);
  return !!it && !it.dir && (it.kind === "video" || it.kind === "music" || (it.kind === "photo" && !ST_NO_THUMB.includes(stExt(it.name)) && stExt(it.name) !== "tif" && stExt(it.name) !== "tiff"));
}
function stViewList() {
  return ((st.list && st.list.items) || []).filter((it) => !it.dir && (st.filter === "all" || it.kind === st.filter))
    .map((it) => (st.path ? st.path + "/" : "") + it.name).filter(stCanView);
}

function stView(rel) {
  const it = stItemOf(rel);
  if (!it) return;
  let box = $("stViewer");
  if (!box) {
    box = document.createElement("div");
    box.id = "stViewer";
    box.className = "st-viewer";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    document.body.appendChild(box);
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sv]");
      if (b) return stViewAct(b.dataset.sv);
      if (e.target === box || e.target.classList.contains("st-v-stage")) stViewClose();
    });
    document.addEventListener("keydown", stViewKey, true);
  }
  const list = stViewList(), n = list.indexOf(rel);
  const src = `/st-file?p=${encodeURIComponent(rel)}`;
  const media = it.kind === "video" ? `<video class="st-v-media" src="${src}" controls autoplay playsinline></video>`
    : it.kind === "music" ? `<div class="st-v-music"><div class="st-thumb music">${ST_ICONS.music}</div><b>${stEsc(it.name)}</b><audio src="${src}" controls autoplay></audio></div>`
    : `<img class="st-v-media" src="${src}" alt="${stEsc(it.name)}">`;
  box.dataset.rel = rel;
  box.innerHTML = `<div class="st-v-top"><div class="st-v-title"><b title="${stEsc(it.name)}">${stEsc(it.name)}</b><span class="st-mute small">${stSize(it.size)} · ${stWhen(it.mtime)}${list.length > 1 ? ` · ${n + 1} of ${list.length}` : ""}</span></div>
      <div class="st-row"><button type="button" class="st-btn" data-sv="download">${ST_ICONS.down}Download</button><button type="button" class="st-ico big" data-sv="close" title="Close (Esc)">${ST_ICONS.x}</button></div></div>
    <div class="st-v-stage"><div class="st-v-wait">Loading from your server…</div>${media}
      <div class="st-v-fail" hidden><b>This one can't play here.</b><span class="st-mute">Its format isn't one the app can play. Download it to watch it on this PC.</span><button type="button" class="st-btn y" data-sv="download">${ST_ICONS.down}Download</button></div></div>
    ${list.length > 1 ? `<button type="button" class="st-v-nav prev" data-sv="prev" title="Previous (←)">${ST_ICONS.back}</button><button type="button" class="st-v-nav next" data-sv="next" title="Next (→)">${ST_ICONS.next}</button>` : ""}`;
  box.hidden = false;
  const m = box.querySelector("video, audio, img");
  const ready = () => box.classList.add("ready");
  box.classList.remove("ready");
  m.addEventListener(m.tagName === "IMG" ? "load" : "loadeddata", ready);
  if (m.tagName === "AUDIO") ready();
  m.addEventListener("error", () => { ready(); box.querySelector(".st-v-fail").hidden = false; if (m.tagName !== "AUDIO") m.hidden = true; });
  box.querySelector("[data-sv=close]").focus({ preventScroll: true });
}

function stViewAct(what) {
  const box = $("stViewer");
  if (!box || box.hidden) return;
  const rel = box.dataset.rel;
  if (what === "close") return stViewClose();
  if (what === "download") { const it = stItemOf(rel); return stAct("download", { dataset: { p: rel, size: it ? it.size : 0 } }); }
  const list = stViewList(), n = list.indexOf(rel);
  if (list.length > 1) stView(list[(n + (what === "next" ? 1 : -1) + list.length) % list.length]);
}

function stViewKey(e) {
  const box = $("stViewer");
  if (!box || box.hidden) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stViewClose(); }
  else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !(e.target.closest && e.target.closest("video, audio"))) { e.preventDefault(); stViewAct(e.key === "ArrowRight" ? "next" : "prev"); }
}

function stViewClose() {
  const box = $("stViewer");
  if (!box) return;
  box.querySelectorAll("video, audio").forEach((m) => { m.pause(); m.removeAttribute("src"); m.load(); });
  box.innerHTML = "";
  box.hidden = true;
}

// ---- Console
function stSpark(series, color, max) {
  const d = (series || []).map((p) => p[1]);
  if (d.length < 2) return `<div class="st-spark-empty">The graph fills in over the next minutes.</div>`;
  const w = 300, h = 60, mx = max || Math.max(1, ...d) * 1.15;
  const pts = d.map((v, n) => [n * w / (d.length - 1), h - Math.min(v, mx) / mx * h]);
  const line = "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L");
  return `<svg class="st-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${line} L${w} ${h} L0 ${h}Z" fill="${color}" opacity=".12"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

// (3.17.0) The Console: Overview (the server PC right now, the last 24 hours, drives, what happened) and Settings
// (the server PC's own settings, changed from here, in a list on the left).
const ST_X = {
  dots: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18.5" cy="12" r="1.9"/></svg>',
  star: stIc('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>'),
  moon: stIc('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  upd: stIc('<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>'),
  rocket: stIc('<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 11l4 4M14 4c3 0 6 3 6 6-2 4-6 7-8 8l-6-6c1-2 4-6 8-8z"/>'),
  bell: stIc('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>'),
  disk: stIc('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/>'),
  gauge: stIc('<path d="M12 14l4-4M4 18a9 9 0 1 1 16 0"/>'),
  cube: stIc('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>'),
  grid: stIc('<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>'),
  rows: stIc('<path d="M5 7h14M5 12h14M5 17h14"/>'),
  newdir: stIc('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>'),
  sliders: stIc('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  lock: stIc('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
};
const ST_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const ST_SET_PAGES = [["power", "moon", "Power and sleep"], ["restarts", "upd", "Restarts"], ["startup", "rocket", "When it turns on"], ["storage", "disk", "Storage"], ["alerts", "bell", "Alerts"], ["pc", "lock", "This PC"]];

function stSettings() {
  const pagesList = st.here ? ST_SET_PAGES.filter((p) => p[0] !== "alerts") : ST_SET_PAGES;
  const pc = st.pc;
  if (!pc) return `<div class="st-empty">Loading the server PC's settings…</div>`;
  const seg = (key, opts) => `<span class="st-sseg">${opts.map(([v, l]) => `<button type="button" data-pc-set="${key}" data-v='${JSON.stringify(v)}' class="${pc[key] === v ? "on" : ""}">${l}</button>`).join("")}</span>`;
  const sw = (key, on, attr = "data-pc-sw") => `<button type="button" role="switch" aria-checked="${!!on}" class="st-sw${on ? " on" : ""}" ${attr}="${key}"><i></i></button>`;
  const row = (t, sub, ctl) => `<div class="st-srow"><div class="t"><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}</div>${ctl}</div>`;
  const a = st.alerts || {};
  const pages = {
    power: row("Sleep", "Never is best for a server", seg("sleep", [["never", "Never"], [60, "1 h"], [180, "3 h"]]))
      + row("Turn the screen off", "Saves power, the PC keeps running", seg("screen", [[5, "5 min"], [15, "15 min"], [0, "Never"]]))
      + row("Power plan", "", seg("plan", [["saver", "Saver"], ["balanced", "Balanced"], ["fast", "Fast"]])),
    restarts: row("Restart once a week", "Keeps Windows fresh. It waits a minute first.", sw("restartWeekly", pc.restartWeekly))
      + (pc.restartWeekly ? row("When", "", `<span class="st-row"><select class="st-sel" data-pc-input="restartDay">${ST_DAYS.map((d, n) => `<option value="${n}"${pc.restartDay === n ? " selected" : ""}>${d}</option>`).join("")}</select><input class="st-sel" type="time" value="${stEsc(pc.restartAt)}" data-pc-input="restartAt"></span>`) : "")
      + (!st.here ? "" : row("Restart now", "Takes a couple of minutes", `<button type="button" class="st-btn sm" data-st-act="restart">${ST_ICONS.restart}Restart</button>`)),
    startup: row("Start VaultHub with Windows", "So Storage is back by itself after a restart or a power cut", sw("startup", pc.startup))
      + row("Start game servers too", "Every server on the server PC starts when VaultHub does", sw("gsAutostart", pc.gsAutostart))
      + row("Turn back on after a power cut", "That's a setting in the PC's BIOS, often called “Restore on AC power loss”. Set it to On once.", ""),
    storage: row("Storage folder", stEsc((st.info && st.info.root) || ""), "")
      + row("Deleted files", `Kept for 30 days in case you need them back. ${stSize(pc.binBytes || 0)} now.`, `<button type="button" class="st-btn sm" data-st-act="empty-bin" ${pc.binBytes ? "" : "disabled"}>Empty</button>`),
    alerts: row("It gets hot", "Over 80°C", sw("hot", a.hot, "data-alert"))
      + row("A drive has trouble", "", sw("drive", a.drive, "data-alert"))
      + row("It goes offline", "For more than 10 minutes", sw("offline", a.offline, "data-alert"))
      + row("It's almost full", "Under 20 GB left", sw("full", a.full, "data-alert")),
    pc: row("Name", "What VaultHub calls it", `<span class="st-row"><input class="st-sel" id="stPcName" maxlength="40" value="${stEsc(pc.name)}"><button type="button" class="st-btn sm" data-st-act="pc-name">Save</button></span>`)
      + (!st.here ? row("Wake it up", "When it's asleep or off. Works when both PCs are at home, and its BIOS allows Wake-on-LAN.", `<button type="button" class="st-btn sm" data-st-act="wake">${ST_ICONS.power}Wake it up</button>`) : "")
      + (!st.here ? "" : row("Lock the screen", "Anyone sitting at the server PC needs your password", `<button type="button" class="st-btn sm" data-st-act="lock">${ST_X.lock}Lock now</button>`))
      + row("Its VaultHub", `Version ${stEsc(pc.version)}`, "")
      + (!st.here ? "" : row("Shut down", "You'll need to press its power button, or use Wake it up", `<button type="button" class="st-btn sm red" data-st-act="shutdown">${ST_ICONS.power}Shut down</button>`)),
  };
  if (!st.here) return stSetPanel(pages);
  // (the server PC itself: every group as its own card, all on one page)
  const cards = pagesList.map(([id, ic, l], n) => `<div class="st-fr st-scard" style="--i:${n}"><div class="st-scard-h"><span class="st-node acc">${ST_X[ic]}</span><b>${l}</b></div><div class="st-slist">${pages[id]}</div></div>`).join("");
  return `${st.here ? `<div class="st-shead"><span class="st-mute">Changes are saved right away.</span></div>` : ""}<div class="st-scards">${cards}</div>`;
}

// From your main PC: the groups in a list on the left, each with how it's set right now, and the picked one on the right.
const ST_SET_LOOK = {
  power: ["#8c64dc", "What it does when nobody's using it"], restarts: ["#4384dd", "A fresh start now and then keeps Windows quick"],
  startup: ["#e07b2e", "What starts by itself"], storage: ["#c98a12", "Where your files live"],
  alerts: ["#d9508f", "Windows notifications on this PC"], pc: ["#2aa698", "Its name, and waking it up"],
};
function stSetNow(id) {
  const pc = st.pc, a = st.alerts || {};
  const on = ["hot", "drive", "offline", "full"].filter((k) => a[k]).length;
  return {
    power: pc.sleep === "never" ? "Never sleeps" : `Sleeps after ${Math.round(pc.sleep / 60)} h`,
    restarts: pc.restartWeekly ? `${ST_DAYS[pc.restartDay] || ""}s at ${pc.restartAt}` : "Only when you say so",
    startup: pc.startup ? (pc.gsAutostart ? "VaultHub and game servers" : "VaultHub") : "Nothing by itself",
    storage: `${stSize(pc.binBytes || 0)} in the trash`,
    alerts: on ? `${on} of 4 on` : "All off", pc: pc.name,
  }[id];
}
function stSetPanel(pages) {
  const id = ST_SET_LOOK[st.set] ? st.set : "power";
  const groups = ST_SET_PAGES.map(([k, ic, l]) => [k, ic, k === "pc" ? "The server PC" : l]), label = groups.find((p) => p[0] === id)[2];
  const list = groups.map(([k, ic, l]) => `<button type="button" role="tab" aria-selected="${k === id}" class="${k === id ? "on" : ""}" data-st-set="${k}"><span class="st-node" style="background:${ST_SET_LOOK[k][0]}">${ST_X[ic]}</span><span class="t"><b>${l}</b><small>${stEsc(stSetNow(k))}</small></span></button>`).join("");
  return `<div class="st-pan st-set"><div class="st-set-l" role="tablist" aria-label="Settings">${list}</div>
    <div class="st-set-r" role="tabpanel" aria-label="${label}"><h3>${label}</h3><p>${ST_SET_LOOK[id][1]}</p><div class="st-set-b">${pages[id]}</div></div></div>`;
}

async function stLoadPc() {
  const res = st.here ? await stHerePost("pc") : await stPost("pc");
  if (res.ok) { st.pc = res.pc; st.alerts = res.alerts; }
  else callToast(stErr(res.error));
}

async function stPcSet(changes) {
  Object.assign(st.pc, changes);
  stDraw();
  const res = await stDoPc({ what: "pc-set", pc: changes });
  if (!res.ok) { callToast(stErr(res.error)); return stLoadPc().then(stDraw); }
  st.pc = res.pc;
  stDraw();
}

// ---- (3.17.0) The server PC itself: Storage is its own home screen (Home, Game servers, Settings)
const ST_H = {
  home: stIc('<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>'),
  gear: stIc('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>'),
  phone: stIc('<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>'),
  play: stIc('<path d="M7 5v14l11-7z"/>'),
  stop: stIc('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  term: stIc('<path d="m5 8 4 4-4 4M12 17h7"/>'),
};
const ST_HTABS = [["home", "Home", ST_H.home], ["gs", "Game servers", ST_X.cube], ["settings", "Settings", ST_H.gear]];

function stHereTabs() {
  return `<div class="sh-tabs" role="tablist">${ST_HTABS.map(([id, l, ic]) => `<button type="button" role="tab" data-st-htab="${id}" aria-selected="${st.htab === id}" class="${st.htab === id ? "on" : ""}">${ic}${l}</button>`).join("")}</div>`;
}

function stHereMain() {
  const head = `<div class="st-head"><h1 class="headline">Storage.<br><em>This PC is your server.</em></h1>${stHereTabs()}</div>`;
  if (st.htab === "settings") return head + stSettings();
  if (st.htab === "gs") return head + stGsTab();
  return head + stHereHome();
}

function stAgo(t) {
  const s = Date.now() / 1000 - t;
  if (s < 90) return "Now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return stWhen(t);
}

function stHereHome() {
  const i = st.info, srv = st.status.server || {};
  if (!i) return `<div class="st-empty">Loading…</div>`;
  const last = (s) => s && s.length ? s[s.length - 1][1] : null;
  const cpu = last(i.cpu), net = last(i.net), temp = last(i.temp);
  const running = srv.running;
  const who = (i.clients || []).map((c) => {
    const ic = /ios|iphone|android/i.test(c.os) ? ST_H.phone : ST_ICONS.mon;
    const ago = stAgo(c.at);
    return `<div class="sh-dev"><span class="ic">${ic}</span><div><b>${stEsc(c.name)}</b><small>${stEsc(c.what)}</small></div><span class="live${ago === "Now" ? "" : " off"}">${ago}</span></div>`;
  }).join("") || `<div class="st-mute small">Nobody yet. Open Storage on your main PC and it shows up here.</div>`;
  const status = running ? `${stEsc(i.name || srv.name || "This PC")} is online` : "Not running yet";
  const lead = running ? "Your other PCs can reach it from anywhere, through your VaultHub account. Keep VaultHub open here, it can sit in the tray."
    : srv.error === "port" ? "Something else on this PC is using VaultHub's storage port. Restart the PC." : "Starting…";
  const stat = (label, value, sub, graph) => `<div class="sh-stat"><div class="row"><span>${label}</span><span>last hour</span></div><b>${value}</b><small>${stEsc(sub)}</small>${graph}</div>`;
  const memPct = i.mem ? i.mem.used / i.mem.total * 100 : 0;
  const gsList = (st.gs.list || []).slice(0, 3).map((s) => stGsCard(s)).join("")
    || `<div class="st-mute small">No game servers here yet. Make one in Servers/Mods, or move one here from your main PC.</div>`;
  const sp = i.space, k = i.kinds || {};
  const unhealthy = (i.disks || []).filter((d) => d.health && d.health !== "Healthy");
  const health = !(i.disks || []).length ? "" : unhealthy.length ? `<span class="st-pill bad">${stEsc(unhealthy[0].name)}: ${stEsc(unhealthy[0].health)}</span>` : `<span class="st-chip-line"><span class="st-dot"></span>Drives healthy</span>`;
  const key = (col, l, v) => `<span><i style="background:${col}"></i>${l}<em>${stSize(v)}</em></span>`;
  const other = sp ? Math.max(0, sp.used - (k.video || 0) - (k.photo || 0)) : 0;
  return `<div class="sh-hero">${stTower()}
      <div><div class="st-mute">Serving your files and games</div><h2>${status}</h2><div class="lead">${lead}</div>
        <div class="sh-chips"><span class="sh-chip${running ? "" : " y"}"><i></i>${running ? stUp(i.uptime || 0).replace(/^up /, "Up for ").replace(/^just/, "Just") : "Not running"}</span><span class="sh-chip y"><i></i>${i.awake === false ? "Sleeps when idle" : "Never sleeps"}</span><span class="sh-chip">${ST_ICONS.folder}${stEsc(i.root || srv.root || "")}</span></div>
        <div class="st-row"><button type="button" class="st-btn" data-st-act="open-folder">${ST_ICONS.folder}Open the folder</button><button type="button" class="st-btn" data-st-htab="settings">${ST_H.gear}Settings</button></div></div>
      <div class="sh-who"><b class="h">Using it</b>${who}</div></div>
    <div class="sh-stats">
      ${stat("Processor", cpu == null ? "…" : Math.round(cpu) + "%", "", stSpark(i.cpu, "#ffcf3f", 100))}
      ${stat("Memory", i.mem ? stSize(i.mem.used) : "…", i.mem ? "of " + stSize(i.mem.total) : "", `<div class="sh-bar"><i style="width:${memPct.toFixed(1)}%"></i></div>`)}
      ${stat("Temperature", temp == null ? "Not shared" : Math.round(temp) + "°C", temp == null ? (i.tempKnown === false ? "This PC's Windows doesn't share it" : "Checking…") : temp > 80 ? "Hot. Check the fans and dust." : temp > 65 ? "Warm" : "Cool", stSpark(i.temp, "#5fd07a"))}
      ${stat("Transfers", net == null ? "…" : net >= 0.05 ? net.toFixed(net < 10 ? 1 : 0) + " MB/s" : "Quiet", "files going to and from here", stSpark(i.net, "#7aa7ff"))}</div>
    <div class="sh-two"><div class="sh-card"><div class="sh-head"><b>Game servers here</b>${(st.gs.list || []).length ? `<button type="button" class="st-link" data-st-htab="gs">See all</button>` : ""}</div>${gsList}</div>
      <div class="sh-card"><div class="sh-head"><b>Storage</b>${health}</div>
        <div class="sh-ring">${stRing(sp, k)}<div>${sp ? `<b>${stSize(sp.free)}</b> <span class="st-mute">free of ${stSize(sp.total)}</span>` : "<b>…</b>"}
          <div class="sh-keys">${key("var(--accent)", "Videos", k.video || 0)}${key("#c38bff", "Photos", k.photo || 0)}${key("#7aa7ff", "Other", other)}</div></div></div></div></div>
    <div class="sh-foot"><span>Want to stop sharing from this PC? Your files stay where they are.</span><button type="button" class="st-btn" data-st-act="server-off">Stop the server</button></div>`;
}

// ---- Game servers (on the server PC): both PCs. The main PC goes through /api/gs-old, the server PC runs its own.
function stGsCall(action, data) {
  const body = data || {};
  if (st.here) return api("/api/gs-" + action, body).catch(() => ({ ok: false, error: "VaultHub didn't answer. Try again." }));
  return api("/api/gs-old", { action, data: body }).catch(() => ({ ok: false, error: "VaultHub didn't answer. Try again." }));
}

async function stGsLoad() {
  const g = st.gs;
  const res = await stGsCall("list");
  g.error = res.ok ? "" : stErr(res.error);
  if (res.ok) g.list = res.servers || [];
  if (!g.list) return;  // (3.24.1: it said "No game servers here yet" when it just couldn't ask)
  if (!g.id && g.list.length) g.id = (g.list.find((s) => s.state === "running") || g.list[0]).id;
  if (g.id && !g.list.some((s) => s.id === g.id)) { g.id = ""; g.srv = null; }
  const onTab = st.here ? st.htab === "gs" : st.tab === "gs";
  if (g.id && onTab) {
    const since = g.since;
    const one = await stGsCall("get", { id: g.id, since });
    if (one.ok && one.server.id === g.id && since === g.since) {  // (3.24.1: two answers at once showed every line twice)
      const s = one.server;
      g.log.push(...(s.log || [])); g.log = g.log.slice(-400);
      if ((s.log || []).length) g.since = s.log[s.log.length - 1][0];
      g.srv = s;
    }
  }
}

function stGsPick(id) {
  const g = st.gs;
  if (g.id === id) return;
  g.id = id; g.log = []; g.since = 0; g.srv = null;
}

function stGsIcon(s, off) {
  return `<span class="gi${off ? " off" : ""}">${s.icon ? `<img src="${stEsc(s.icon)}" alt="">` : ST_X.cube}</span>`;
}

function stGsPill(s) {
  const on = s.state === "running", bad = s.state === "error", off = s.state === "stopped" || s.state === "offline";
  return `<span class="sh-pill${on ? "" : bad ? " bad" : off ? " off" : " wait"}"><i></i>${(typeof GS_STATE !== "undefined" && GS_STATE[s.state]) || s.state}</span>`;
}

function stGsWhat(s) {
  return s.mc ? `${(typeof GS_KIND !== "undefined" && GS_KIND[s.kind]) || ""} ${stEsc(s.mc)}`.trim() : "";
}

function stGsCard(s) {
  const on = s.state === "running", off = s.state === "stopped" || s.state === "error";
  const btn = on ? `<button type="button" class="st-btn" data-st-gs-open="${stEsc(s.id)}">${ST_H.term}Console</button>`
    : off ? `<button type="button" class="st-btn y" data-st-gs="start" data-id="${stEsc(s.id)}">${ST_H.play}Start</button>` : "<span></span>";
  return `<div class="sh-gs">${stGsIcon(s, !on)}<div><b>${stEsc(s.name)}</b><small>${stGsPill(s)}${on ? `${(s.players || []).length} of ${s.maxPlayers} playing` : ""}<span>${stGsWhat(s)}</span></small></div>
    ${on && s.address ? `<span class="sh-addr">${stEsc(s.address)}</span>` : "<span></span>"}${btn}</div>`;
}

function stGsTab() {
  const g = st.gs;
  if (!g.list) return `<div class="st-empty">${g.error ? stEsc(g.error) + " Trying again…" : "Loading…"}</div>`;
  const rows = g.list.map((s) => {
    const on = s.state === "running", off = s.state === "stopped" || s.state === "error";
    const sub = on ? `${(s.players || []).length} of ${s.maxPlayers} playing` : (typeof GS_STATE !== "undefined" && GS_STATE[s.state]) || s.state;
    const right = on ? stGsPill(s) : off ? `<button type="button" class="st-btn sm y" data-st-gs="start" data-id="${stEsc(s.id)}">${ST_H.play}Start</button>` : stGsPill(s);
    return `<div class="sh-gsrow${g.id === s.id ? " on" : ""}" role="button" tabindex="0" data-st-gs-open="${stEsc(s.id)}">${stGsIcon(s, !on)}<div><b>${stEsc(s.name)}</b><small>${stEsc(sub)}</small></div>${right}</div>`;
  }).join("");
  const add = `<button type="button" class="sh-new" data-st-act="gs-new">${ST_ICONS.plus}${st.here ? "New server here" : "New server on the server PC"}</button>`;
  return `<div class="sh-gsl"><div>${rows}${add}</div>${g.list.length ? stGsConsole() : `<div class="sh-con sh-empty">No game servers here yet. Make a new one, or move one from your main PC in Servers/Mods > your server > Settings.</div>`}</div>`;
}

function stGsConsole() {
  const g = st.gs, s = g.srv;
  if (!s) return `<div class="sh-con sh-empty">Loading…</div>`;
  const on = s.state === "running", off = s.state === "stopped" || s.state === "error";
  const at = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const lines = g.log.map(([t, text, kind]) => `<div class="${kind ? "k-" + kind : ""}"><span class="t">${at(t)}</span>${stEsc(text)}</div>`).join("")
    || `<div class="st-mute">The server's messages show up here.</div>`;
  const colors = ["#ffcf3f", "#7aa7ff", "#ff7ab8", "#5fd07a", "#c792ff", "#ff9f5a"];
  const players = (s.players || []).map((p, n) => `<span><i style="background:${colors[n % colors.length]}"></i>${stEsc(p)}</span>`).join("");
  const up = s.uptime ? (s.uptime < 3600 ? Math.round(s.uptime / 60) + " min" : (s.uptime / 3600).toFixed(1) + " h") : "-";
  const back = s.lastBackup ? stWhen(s.lastBackup).replace("Today, ", "") : "Never";
  const busy = g.busy;
  const power = on ? `<button type="button" class="st-btn red" data-st-gs="stop" data-id="${stEsc(s.id)}"${busy ? " disabled" : ""}>${ST_H.stop}Stop</button>`
    : off ? `<button type="button" class="st-btn y" data-st-gs="start" data-id="${stEsc(s.id)}"${busy ? " disabled" : ""}>${ST_H.play}Start</button>` : stGsPill(s);
  const more = [["mods", s.kind === "paper" ? "Plugins" : "Mods"], ["players", "Players"], ["world", "World"], ["backups", "Backups"], ["settings", "Settings"]]
    .filter(([id]) => id !== "mods" || s.kind !== "vanilla")
    .map(([id, l]) => `<button type="button" class="st-btn" data-st-gs-more="${id}">${l}</button>`).join("");
  return `<div class="sh-con"><div class="sh-con-top"><div><h3>${stEsc(s.name)}</h3><span class="st-mute small">${stGsWhat(s)}${s.mods ? `, ${s.mods} ${s.kind === "paper" ? "plugins" : "mods"}` : ""}${st.here ? "" : ", on your server PC"}</span></div>
      <div class="r">${s.address ? `<span class="sh-addr">${stEsc(s.address)}</span>` : ""}${power}</div></div>
    <div class="sh-mini"><div><span>Players</span><b>${(s.players || []).length} of ${s.maxPlayers}</b></div><div><span>Memory</span><b>${s.memMb ? (s.memMb / 1024).toFixed(1) + " GB" : "-"}</b></div><div><span>Up for</span><b>${up}</b></div><div><span>Last backup</span><b>${stEsc(back)}</b></div></div>
    <div class="sh-log" id="stGsLog">${lines}</div>
    <div class="sh-cmd"><input id="stGsCmd" placeholder="${on ? "Type a command, like /time set day" : "Start the server to type commands"}" autocomplete="off" spellcheck="false"${on ? "" : " disabled"}><button type="button" class="st-btn y" data-st-act="gs-send"${on ? "" : " disabled"}>Send</button></div>
    ${players ? `<div class="sh-players">${players}</div>` : ""}
    <div class="st-row" style="margin-top:14px;gap:8px;flex-wrap:wrap">${more}</div></div>`;
}

async function stGsDo(action, id) {
  const g = st.gs;
  g.busy = action; stDraw();
  const res = await stGsCall(action, { id });
  g.busy = "";
  if (!res.ok) callToast(res.error || "That didn't work.");
  else callToast(action === "start" ? "Starting. It takes a minute." : "Stopping.");
  await stGsLoad(); stDraw();
}

async function stGsSend() {
  const box = $("stGsCmd"), text = box && box.value.trim();
  if (!text) return;
  box.value = "";
  const res = await stGsCall("send", { id: st.gs.id, text });
  if (!res.ok) return callToast(res.error || "That didn't work.");
  setTimeout(async () => { await stGsLoad(); stDraw(); const b = $("stGsCmd"); if (b) b.focus(); }, 500);
}

// (3.19.0) "See its screen": the server PC opens in Remote. Its Remote is turned on through the storage
// connection if it was off, and its "let this PC in?" question is answered for you (nobody sits there).
async function stSeeScreen() {
  if (st.screenBusy || typeof rdConnect !== "function") return;
  st.screenBusy = true; stDraw();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const res = await stPost("do", { what: "remote", on: true });
    if (!res.ok) return callToast(res.error === "The server PC's VaultHub can't do that yet. Update it." || /didn't work/.test(res.error || "")
      ? "Update VaultHub on your server PC first, then try again." : stErr(res.error));
    if (res.busy) return callToast("Someone is already controlling your server PC.");
    if (!rd.info) rd.info = await rdPost("/api/remote-info");
    if (!rd.keys) rd.keys = await rdKeys("ctrl");
    // (it shows up as ready a few seconds after its Remote part starts)
    let dev = null;
    for (let n = 0; n < 12; n++) {
      await rdHello();
      dev = rd.devices.find((d) => d.id === res.device);
      if (dev && dev.online && dev.host) break;
      await wait(1500);
    }
    if (!dev || !dev.online || !dev.host) return callToast("Your server PC's Remote didn't start. Make sure VaultHub there is signed in to your account, then try again.");
    showTab("remote");
    rdConnect(res.device);
    const until = Date.now() + 45000;
    while (Date.now() < until && rd.conn && rd.conn.id === res.device && rd.conn.phase !== "on") {
      const ok = await stPost("do", { what: "remote", allow: rd.info.device, key: rd.keys.pub });
      if (ok.ok && ok.allowed) break;
      await wait(1500);
    }
  } finally {
    st.screenBusy = false;
    if (st.open) stDraw();
  }
}

// The full server page (mods, players, world...) lives in Servers/Mods: open it there.
async function stGsOpenFull(id, tab) {
  GS.side = "servers";
  try { localStorage.setItem("vh.serversSide", "servers"); } catch (e) { /* (private mode) */ }
  if (!st.here && typeof gsLoadOld === "function") await gsLoadOld();
  showTab("servers");
  if (id) gsOpenServer(id, tab);
  else if (typeof gsOpenNew === "function") gsOpenNew();
}


// ---- Setup (no server found yet)
// (3.23.0) No Tailscale needed any more: your PCs find the server PC through your VaultHub account (stlink.js).
// Tailscale still works the same when it's there.
const ST_USER = stIc('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>');
const ST_LAPTOP = stIc('<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/>');

// (3.24.1) The connection dropped and is being made again: say so, instead of the setup page.
function stBackSoon() {
  return `<div class="st-head"><h1 class="st-title">Storage.</h1></div><div class="st-empty"><b>Reconnecting to ${stEsc(SL.name || "your server PC")}…</b><br>The connection dropped. It comes back by itself, usually in a few seconds.<br><br><button type="button" class="st-btn sm" data-st-act="sl-disconnect">Stop trying</button></div>`;
}

function stSetup() {
  const s = st.status;
  const srv = s.server || {};
  const me = (SL.devices || []).find((d) => d.me);
  const who = typeof sfxUser === "function" && sfxUser() ? sfxUser().username : "";
  const step = (n, title, text) => `<div class="st-lk-pc"><span class="st-used-n">${n}</span><div class="n"><b>${title}</b><small>${text}</small></div></div>`;
  const pcs = (SL.devices || []).filter((d) => d.kind !== "phone").sort((a, b) => (SL.found.has(b.id) - SL.found.has(a.id)) || (b.me - a.me) || (b.online - a.online));
  const row = (d) => {
    const server = SL.found.has(d.id);
    const ic = d.me ? (d.kind === "laptop" ? ST_LAPTOP : ST_ICONS.mon) : server ? ST_ICONS.pc : d.kind === "laptop" ? ST_LAPTOP : ST_ICONS.mon;
    const sub = d.me ? "This PC" : server ? "Online · storage server" : d.online ? "Online · not a storage server" : `Offline${d.seen ? " · seen " + stAgo(d.seen).toLowerCase() : ""}`;
    const busy = SL.conn && SL.conn.id === d.id;
    const btn = d.me ? `<span class="st-pill">You're here</span>`
      : server ? `<button type="button" class="st-btn y" data-st-act="sl-connect" data-id="${stEsc(d.id)}"${busy ? " disabled" : ""}>${busy ? "Connecting…" : ST_ICONS.link + "Connect"}</button>` : "";
    return `<div class="st-lk-pc"><span class="ic">${ic}</span><div class="n"><b>${stEsc(server ? SL.found.get(d.id).name : d.name)}</b><small><span class="st-lk-dot${d.online || d.me ? "" : " off"}"></span>${stEsc(sub)}</small></div>${btn}</div>`;
  };
  const list = pcs.length ? pcs.map(row).join("") : `<div class="st-mute small">Looking for your PCs…</div>`;
  const thisPc = srv.on
    ? `<div class="st-card st-self"><div class="st-row">${stTower(true)}<div class="grow"><b>This PC is your storage server</b><div class="st-mute small">${srv.running ? `Sharing ${stEsc(srv.root)}. Keep VaultHub open here, it can sit in the tray.` : srv.error === "port" ? "Something else on this PC is using VaultHub's storage port. Restart the PC." : "Starting…"}</div></div>
        <span class="st-pill ${srv.running ? "ok" : "warn"}">${srv.running ? "Running" : "Not running"}</span><button type="button" class="st-btn" data-st-act="server-off">Stop</button></div></div>`
    : `<div class="st-card st-self"><div class="st-row">${stTower(true)}<div class="grow"><b>Is this the server PC?</b><div class="st-mute small">Make it your storage server. Your files go in this folder: <span class="st-path">${stEsc(srv.root || srv.suggest || "")}</span> <button type="button" class="st-link" data-st-act="pick-root">Change</button></div></div>
        <button type="button" class="st-btn y" data-st-act="server-on">Use this PC as the server</button></div></div>`;
  return `<div class="st-head"><h1 class="headline">Storage.<br><em>Turn a spare PC into your own private storage server.</em></h1></div>
    <div class="st-hero st-how"><div class="st-how-row">
      <div class="st-how-pc"><span class="st-node big">${me && me.kind === "laptop" ? ST_LAPTOP : ST_ICONS.mon}</span><b>This PC</b></div>
      <div class="st-lk-mid"><div class="st-flow"><b></b><b></b><b></b></div><div class="st-how-pc"><span class="st-lk-acct">${ST_USER}</span><b>Your VaultHub account</b></div><div class="st-flow"><b></b><b></b><b></b></div></div>
      <div class="st-how-pc">${stTower(true)}<b>Server PC</b></div></div>
      <div class="st-mute st-how-note">No Tailscale, no router settings. Your PCs find each other through your account, then talk straight to each other, locked.</div></div>
    ${s.canWake ? `<div class="st-card st-wake"><div class="t"><b>Is your server PC asleep or off?</b><small class="st-mute">If it's at home, this PC can try to wake it up over your home network.</small></div><button type="button" class="st-btn y" data-st-act="wake">${ST_ICONS.power}Wake it up</button></div>` : ""}
    <div class="st-lk-two">
      <div class="st-card"><div class="st-lk-h"><b>PCs on your account</b><span class="st-mute small">${stEsc(who)}</span></div><div>${list}</div>
        <div class="st-lk-note">Only PCs signed in to your account show up here. The first time a PC connects, you allow it on the server PC.</div></div>
      <div class="st-card"><div class="st-lk-h"><b>Server PC not there?</b></div>
        ${step(1, "Open VaultHub on the server PC", `Signed in to the same account${who ? ` (${stEsc(who)})` : ""}`)}
        ${step(2, "Storage › Use this PC as the server", "Leave VaultHub open there, it can sit in the tray")}
        ${step(3, "It shows up here by itself", "Works from any home, on any Wi-Fi")}
        <div class="st-lk-note">Already use Tailscale? That still works too, nothing to change.</div></div>
    </div>${thisPc}${stLinkModal()}`;
}

// Connecting, waiting for Allow on the server PC (with the code to check), or what went wrong.
function stLinkModal() {
  const stt = SL.status;
  if (!["connecting", "waiting", "failed"].includes(stt)) return "";
  const name = stEsc(SL.name || "your server PC");
  const code = SL.code ? `<div class="rd-code">${[...SL.code].map((c, i) => (i === 3 ? '<i class="gap"></i>' : "") + `<i>${c}</i>`).join("")}</div>` : "";
  const body = stt === "failed" ? `<h2>Couldn't connect</h2><p class="sub">${stEsc(SL.error)}</p>
      <div class="dialog-actions"><span class="spacer"></span><button type="button" class="ghost-button" data-st-act="sl-cancel">Close</button><button type="button" class="small-button" data-st-act="sl-connect" data-id="${stEsc((SL.conn && SL.conn.id) || slLast() || [...SL.found.keys()][0] || "")}">Try again</button></div>`
    : stt === "waiting" ? `<h2>Allow it on ${name}</h2><p class="sub">The first time, ${name} asks if this PC may reach your storage. Press <b>Allow</b> there if it shows this same code:</p>${code}
      <div class="dialog-actions"><span class="spacer"></span><button type="button" class="ghost-button" data-st-act="sl-cancel">Cancel</button></div>`
    : `<h2>Connecting to ${name}…</h2><p class="sub">Finding the fastest way, straight from PC to PC.</p>
      <div class="dialog-actions"><span class="spacer"></span><button type="button" class="ghost-button" data-st-act="sl-cancel">Cancel</button></div>`;
  return `<div class="modal st-lk-modal"><div class="dialog st-lk-ask"><div class="big">${stt === "failed" ? ST_ICONS.x : ST_ICONS.pc}</div>${body}</div></div>`;
}

// ---- transfers (bottom right)
function stTransfersHtml() {
  const jobs = (st.status && st.status.transfers) || [];
  if (!jobs.length) return "";
  const rows = jobs.slice(-4).reverse().map((j) => {
    const pct = j.total ? Math.min(100, Math.round(j.done / j.total * 100)) : 0;
    const left = j.speed && j.total ? Math.max(0, (j.total - j.done) / j.speed) : 0;
    const sub = j.state === "going" ? `${stSize(j.done)} of ${stSize(j.total)} · ${stSize(j.speed)}/s${left > 5 ? ` · ${left > 90 ? Math.round(left / 60) + " min" : Math.round(left) + " s"} left` : ""}`
      : j.state === "done" ? (j.kind === "down" ? "Saved in Downloads" : "On your server") : j.state === "cancelled" ? "Stopped" : j.error || "Didn't work";
    const btn = j.state === "going" ? `<button type="button" class="st-ico" data-st-act="cancel" data-id="${j.id}" title="Stop">${ST_ICONS.x}</button>`
      : j.state === "done" && j.kind === "down" ? `<button type="button" class="st-mini" data-st-act="show" data-id="${j.id}">Show</button>` : "";
    return `<div class="st-x ${j.state}"><span class="st-x-ic">${j.kind === "up" ? ST_ICONS.up : ST_ICONS.down}</span><div class="grow"><div class="st-row sb"><b class="st-x-name">${stEsc(j.name)}</b><span class="st-mute small">${j.state === "going" ? pct + "%" : ""}</span></div>
      ${j.state === "going" ? `<div class="st-bar-line"><i style="width:${pct}%"></i></div>` : ""}<div class="st-mute small${j.state === "failed" ? " st-red" : ""}">${stEsc(sub)}</div></div>${btn}</div>`;
  }).join("");
  const anyGoing = jobs.some((j) => j.state === "going");
  return `<div class="st-xfers">${rows}${anyGoing ? "" : `<button type="button" class="st-link st-x-clear" data-st-act="clear">Clear</button>`}</div>`;
}

function stTransfersLoop(jobs) {
  clearTimeout(st.xferTimer);
  if (!(jobs || []).some((j) => j.state === "going")) return;
  st.xferTimer = setTimeout(async () => {
    const res = await stPost("transfers");
    if (!res.ok || !st.status) return;
    const wasGoing = (st.status.transfers || []).filter((j) => j.state === "going").length;
    st.status.transfers = res.transfers;
    const nowGoing = res.transfers.filter((j) => j.state === "going").length;
    if (nowGoing < wasGoing && res.transfers.some((j) => j.kind === "up")) { await stLoadList(st.path); stDrawKeep(); }
    else if (nowGoing !== wasGoing) stDrawKeep();
    else stDrawXfers();  // (3.20.0) while files move, only the transfer box changes, not the whole page
    stTransfersLoop(res.transfers);
  }, 900);
}

function stDrawXfers() {
  const page = $("storageTab"), box = page && page.querySelector(".st-xfers");
  if (!box) return stDrawKeep();
  const html = stTransfersHtml();
  box.outerHTML = html || "<span></span>";
}

// Draws again without losing a name being typed.
function stDrawKeep() {
  const input = document.activeElement && document.activeElement.classList.contains("st-name-in") ? document.activeElement : null;
  if (input) {
    const box = document.querySelector(".st-xfers");
    const html = stTransfersHtml();
    if (box) box.outerHTML = html || "<span></span>";
    else if (html) $("storageTab").insertAdjacentHTML("beforeend", html);
    stWire($("storageTab"));
    return;
  }
  stDraw();
}

// ---- clicks
function stWire(page) {
  page.oncontextmenu = (e) => {
    const dir = e.target.closest(".st-fl.dir[data-st-go]");
    if (!dir) return;
    e.preventDefault();
    stFolderMenu(dir.dataset.stGo, e.clientX, e.clientY);
  };
  page.onclick = async (e) => {
    if (st.linkPop && !e.target.closest(".st-lk-pop, [data-st-act=link-pop]")) { st.linkPop = false; stDrawKeep(); }  // (3.23.0) a click outside closes it
    const htab = e.target.closest("[data-st-htab]");
    if (htab) {
      if (st.htab === htab.dataset.stHtab) return;
      st.htab = htab.dataset.stHtab; st.anim = true; stDraw();
      if (st.htab === "settings") await stLoadPc(); else await stGsLoad();
      stDraw(); return stRefresh(false);
    }
    const gsBtn = e.target.closest("[data-st-gs]");
    if (gsBtn) { e.stopPropagation(); return stGsDo(gsBtn.dataset.stGs, gsBtn.dataset.id); }
    const gsOpen = e.target.closest("[data-st-gs-open]");
    if (gsOpen) {
      stGsPick(gsOpen.dataset.stGsOpen);
      if (st.here) st.htab = "gs"; else st.tab = "gs";
      stDraw(); await stGsLoad(); stDraw(); return stRefresh(false);
    }
    const gsMore = e.target.closest("[data-st-gs-more]");
    if (gsMore) return stGsOpenFull(st.gs.id, gsMore.dataset.stGsMore);
    const tab = e.target.closest("[data-st-tab]");
    if (tab) {
      if (st.tab === tab.dataset.stTab) return;
      st.tab = tab.dataset.stTab; st.anim = true; stDraw();
      if (st.tab === "console") { await stLoadInfo(); stDraw(); stRefresh(false); }
      if (st.tab === "settings") { const had = !!st.pc; await stLoadPc(); st.anim = !had; stDraw(); }
      if (st.tab === "gs") { const had = !!st.gs.srv; await stGsLoad(); st.anim = !had; stDraw(); stRefresh(false); }
      return;
    }
    const set = e.target.closest("[data-st-set]");
    if (set) { if (st.set !== set.dataset.stSet) { st.set = set.dataset.stSet; stDraw(); page.querySelector(".st-set-b").classList.add("st-pop"); page.querySelector(".st-set-l .on").focus({ preventScroll: true }); } return; }
    const pcSet = e.target.closest("[data-pc-set]");
    if (pcSet) return stPcSet({ [pcSet.dataset.pcSet]: JSON.parse(pcSet.dataset.v) });
    const pcSw = e.target.closest("[data-pc-sw]");
    if (pcSw) return stPcSet({ [pcSw.dataset.pcSw]: !st.pc[pcSw.dataset.pcSw] });
    const al = e.target.closest("[data-alert]");
    if (al) {
      const k = al.dataset.alert;
      st.alerts = { ...st.alerts, [k]: !st.alerts[k] }; stDraw();
      const res = await stPost("alerts", { alerts: { [k]: st.alerts[k] } });
      if (res.ok) st.alerts = res.alerts;
      return;
    }
    const filter = e.target.closest("[data-st-filter]");
    if (filter) { st.filter = filter.dataset.stFilter; st.anim = "rows"; stDraw(); return; }
    const act = e.target.closest("[data-st-act]");
    if (act) { e.stopPropagation(); return stAct(act.dataset.stAct, act); }
    const go = e.target.closest("[data-st-go]");
    if (go && !e.target.closest("input")) {
      const to = st.path = go.dataset.stGo;
      st.renaming = ""; st.making = false;
      st.list = null;  // (3.24.1: the old folder's files don't stay up under the new folder's name)
      const slow = setTimeout(() => { if (st.path === to && !st.list) stDraw(); }, 150);
      await stLoadList(to);
      clearTimeout(slow);
      if (st.path !== to && st.list && st.list.path !== st.path) return;
      st.anim = "rows"; stDraw(); return;
    }
  };
  if (!page.dataset.stImgs) {  // (once: pictures that fail fall back to the icon, the rest fade in)
    page.dataset.stImgs = "1";
    page.addEventListener("error", (e) => { if (e.target.classList && e.target.classList.contains("st-img")) e.target.remove(); }, true);
    page.addEventListener("load", (e) => { if (e.target.classList && e.target.classList.contains("st-img")) e.target.classList.add("in"); }, true);
  }
  page.onclick = ((first) => async (e) => {
    const f = !e.target.closest("[data-st-act], input") && e.target.closest("[data-st-file]");
    const look = e.target.closest("[data-st-look]");
    if (look) { savePref("stView", look.dataset.stLook); st.anim = "rows"; return stDraw(); }
    if (f && (stIsGrid() || st.sel === f.dataset.stFile) && stCanView(f.dataset.stFile)) return stView(f.dataset.stFile);
    if (f) { st.sel = f.dataset.stFile; return stPick(); }
    return first(e);
  })(page.onclick);
  page.ondblclick = (e) => {
    const f = e.target.closest("[data-st-file]");
    if (f && stCanView(f.dataset.stFile)) return stIsGrid() ? null : stView(f.dataset.stFile);
    if (f && !stCanView(f.dataset.stFile)) stAct("download", { dataset: { p: f.dataset.stFile, size: f.dataset.size } });
  };
  page.onchange = (e) => {
    const inp = e.target.closest("[data-pc-input]");
    if (!inp) return;
    const k = inp.dataset.pcInput;
    stPcSet({ [k]: k === "restartDay" ? Number(inp.value) : inp.value });
  };
  const keyed = (id, ok, no) => {
    const el = $(id);
    if (!el) return;
    if (document.activeElement !== el) {  // (3.24.1: a transfer moving on selected the name again while you typed)
      el.focus();
      const dot = id === "stRenameIn" && !((stItemOf(st.renaming) || {}).dir) ? el.value.lastIndexOf(".") : -1;
      if (dot > 0) el.setSelectionRange(0, dot); else el.select();  // (the .mp4 stays)
    }
    el.onkeydown = (e) => { if (e.key === "Enter") ok(); if (e.key === "Escape") no(); };
  };
  const cmd = $("stGsCmd");
  if (cmd) cmd.onkeydown = (e) => { if (e.key === "Enter") stGsSend(); };
  const log = $("stGsLog");
  if (log) log.scrollTop = log.scrollHeight;
  keyed("stNewName", () => stAct("mkdir-ok"), () => stAct("mkdir-no"));
  keyed("stRenameIn", () => stAct("rename-ok", { dataset: { p: st.renaming } }), () => stAct("rename-no"));
}

async function stAct(what, el) {
  const d = (el && el.dataset) || {};
  if (what === "look") { st.status = null; stDraw(); return stRefresh(true); }
  if (what === "get-tailscale") return stPost("get-tailscale");
  // (3.23.0) through your account (stlink.js)
  if (what === "sl-connect") return slAct("connect", d.id);
  if (what === "sl-cancel") return slAct("cancel");
  if (what === "sl-disconnect") { st.linkPop = false; return slAct("disconnect"); }
  if (what === "link-pop") {
    st.linkPop = !st.linkPop; stDrawKeep();
    if (st.linkPop) { const res = await stPost("links"); st.links = res.ok ? res.links : []; if (st.linkPop) stDrawKeep(); }
    return;
  }
  if (what === "forget-link") {
    const res = await stPost("do", { what: "forget-link", key: d.key });
    if (res.ok) { st.links = res.links; stDrawKeep(); }
    return;
  }
  if (what === "pick-root") {
    const res = await stPost("pick-root");
    if (res.ok && res.root) { st.status.server.root = res.root; stDraw(); }
    return;
  }
  if (what === "server-on") {
    el.disabled = true;
    const res = await stPost("server-on", { root: st.status.server.root || st.status.server.suggest });
    if (!res.ok) callToast(res.error || "That didn't work.");
    return stRefresh(true);
  }
  if (what === "server-off") return recSure(el, "Stop the server?", async () => { await stPost("server-off"); stRefresh(true); });
  if (what === "view") return stView(d.p);
  if (what === "mkdir") { st.making = true; st.renaming = ""; return stDraw(); }
  if (what === "mkdir-no") { st.making = false; return stDraw(); }
  if (what === "mkdir-ok") {
    const name = ($("stNewName") || {}).value || "";
    const res = await stPost("do", { what: "mkdir", p: st.path, name });
    if (!res.ok) return callToast(stErr(res.error));
    st.making = false;
    await stLoadList(st.path);
    return stDraw();
  }
  if (what === "rename") { st.renaming = d.p; st.making = false; return stDraw(); }
  if (what === "rename-no") { st.renaming = ""; return stDraw(); }
  if (what === "pin") {
    const pins = stPins();
    savePref("stPins", JSON.stringify(pins.includes(d.p) ? pins.filter((p) => p !== d.p) : [...pins, d.p]));
    return stDrawKeep();
  }
  if (what === "folder-menu") {
    const r = el.getBoundingClientRect();
    return stFolderMenu(d.p, r.left, r.bottom + 6);
  }
  if (what === "rename-ok") {
    const name = ($("stRenameIn") || {}).value || "";
    const res = await stPost("do", { what: "rename", p: d.p, name });
    if (!res.ok) return callToast(stErr(res.error));
    stFolderMoved(d.p, d.p.split("/").slice(0, -1).concat(name.trim()).join("/"));
    st.renaming = "";
    await stLoadList(st.path);
    return stDraw();
  }
  if (what === "delete") {
    return recSure(el, "Delete?", async () => {
      const res = await stPost("do", { what: "delete", p: d.p });
      if (!res.ok) return callToast(stErr(res.error));
      stFolderMoved(d.p);
      callToast("Moved to the server's trash. It's emptied after 30 days.");
      await stLoadList(st.path);
      stDraw();
    });
  }
  if (what === "download") {
    const res = await stPost("download", { p: d.p, size: Number(d.size) || 0, dir: d.dir === "1" });
    if (!res.ok) return callToast(stErr(res.error));
    return stRefresh(false);
  }
  if (what === "upload") {
    const res = await stPost("upload", { p: st.path });
    if (!res.ok) return callToast(stErr(res.error));
    if (res.count) setTimeout(() => stRefresh(false), 400);
    return;
  }
  if (what === "cancel") { await stPost("cancel", { id: Number(d.id) }); return; }
  if (what === "clear") { await stPost("clear"); st.status.transfers = (st.status.transfers || []).filter((j) => j.state === "going"); return stDraw(); }
  if (what === "show") return stPost("show", { id: Number(d.id) });
  if (what === "sleep" || what === "lock") {
    return recSure(el, what === "sleep" ? "Put it to sleep?" : "Lock it?", async () => {
      const res = await stDoPc({ what: "pc-do", how: what });
      callToast(res.ok ? (what === "sleep" ? "Your server is going to sleep. Wake it from Console > Settings > Power and sleep." : "Locked.") : stErr(res.error));
    });
  }
  if (what === "empty-bin") {
    return recSure(el, "Empty it?", async () => {
      const res = await stDoPc({ what: "pc-do", how: "empty-bin" });
      if (!res.ok) return callToast(stErr(res.error));
      callToast("Emptied."); await stLoadPc(); stDraw();
    });
  }
  if (what === "wake") {
    const res = await stPost("wake");
    callToast(res.ok ? "Sent! If it can wake up this way, it's back in a minute or so." : stErr(res.error));
    if (res.ok) setTimeout(() => stRefresh(true), 45000);
    return;
  }
  if (what === "screen") return stSeeScreen();
  if (what === "gs-new") return stGsOpenFull("");
  if (what === "gs-send") return stGsSend();
  if (what === "open-folder") return stHerePost("open-folder");
  if (what === "pc-name") return stPcSet({ name: ($("stPcName") || {}).value || "" });
  if (what === "restart" || what === "shutdown") {
    return recSure(el, what === "restart" ? "Restart it?" : "Shut it down?", async () => {
      const res = await stDoPc({ what: "power", how: what });
      callToast(res.ok ? (what === "restart" ? "Your server restarts in 15 seconds." : "Your server shuts down in 15 seconds.") : stErr(res.error));
    });
  }
}

function stErr(code) {
  return code === "offline" ? "Can't reach your server right now." : code === "not_you" ? "Your server only lets in the account it's signed in to." : code === "owner_only" ? "Only the owner account can use Storage." : code || "That didn't work.";
}

// ---- dropping files on the page
// (3.23.0) Every file in dropped folders, with the folder it's in (relative to what was dropped).
async function stWalkDrop(entries) {
  const out = [];
  const walk = async (entry, dir, depth) => {
    if (entry.isFile) { try { out.push({ f: await new Promise((ok, no) => entry.file(ok, no)), dir }); } catch (e) { /* unreadable: left out */ } return; }
    if (!entry.isDirectory || depth > 30) return;
    const inner = dir ? `${dir}/${entry.name}` : entry.name;
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((ok) => reader.readEntries(ok, () => ok([])));
      if (!batch.length) break;
      for (const x of batch) await walk(x, inner, depth + 1);
    }
  };
  for (const x of entries) await walk(x, "", 0);
  return out;
}

(function stDropSetup() {
  let depth = 0;
  const onFiles = (e) => st.open && stTarget() && st.tab === "files" && e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
  document.addEventListener("dragenter", (e) => { if (!onFiles(e)) return; depth++; const d = $("stDrop"); if (d) d.hidden = false; });
  document.addEventListener("dragleave", () => { if (depth && --depth === 0) { const d = $("stDrop"); if (d) d.hidden = true; } });
  document.addEventListener("dragover", (e) => { if (onFiles(e)) e.preventDefault(); });
  document.addEventListener("drop", async (e) => {
    if (!onFiles(e)) return;
    e.preventDefault();
    depth = 0;
    const d = $("stDrop");
    if (d) d.hidden = true;
    // (3.23.0) Whole folders too (a video project with its footage), with the folders inside them.
    const entries = [...(e.dataTransfer.items || [])].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    const loose = [...e.dataTransfer.files].filter((f) => f.size > 0 || f.type);
    const folder = st.path;
    const files = entries.some((x) => x.isDirectory) ? await stWalkDrop(entries) : loose.map((f) => ({ f, dir: "" }));
    setTimeout(() => stRefresh(false), 600);
    const send = async ({ f, dir }) => {
      const res = await fetch("/api/st-drop", { method: "POST", body: f, headers: {
        "X-File-Name": encodeURIComponent(f.name), "X-Folder": encodeURIComponent([folder, dir].filter(Boolean).join("/")),
        "X-Mtime": String(Math.round(f.lastModified / 1000)), ...(dir ? { "X-Make-Folders": "1" } : {}),
      } }).then((r) => r.json()).catch(() => ({ ok: false }));
      if (!res.ok && res.error) callToast(stErr(res.error));
    };
    // (3.24.2) Three at once: with many small files most of the time went to starting the next one.
    await Promise.all([0, 1, 2].map(async () => { for (let x; (x = files.shift()); ) await send(x); }));
    await stLoadList(st.path);
    stRefresh(false);
  });
})();
// (3.19.0) Files dropped anywhere else on the Storage page (images.js asks): never send them to Convert.
// On Game servers they go to the picked server (a world, a resource pack or mods).
function stTakesDrop(files, dt) {
  if (!st.open) return false;
  const onGs = st.here ? st.htab === "gs" : st.tab === "gs";
  if (onGs && st.gs.id && st.gs.srv && typeof gsDropOn === "function") {
    gsDropOn({ id: st.gs.id, srv: st.gs.srv, old: !st.here }, files, dt);
    return true;
  }
  callToast(onGs ? "Pick a server first, then drop its files on it." : st.here ? "Drop files on your main PC's Storage page to put them here." : "To put files on your server, open Files and drop them there.");
  return true;
}
function stRefreshNow() { return stRefresh(true); }
if ($("storageTab") && !$("storageTab").hidden) storageTabChanged("storage");
// (the account can load before this file does, so check once now too)
stSideButton();
