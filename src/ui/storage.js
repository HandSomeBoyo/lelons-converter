// (3.17.0) Storage: your old PC as your own storage server (storage.py). Only the owner account sees it.
// Setup (Tailscale on both PCs, "use this PC as your server"), then Files, Console and Backups.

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
  timer: 0, xferTimer: 0, renaming: "", making: false, loading: false,
};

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
  if (st.open && !was) stRefresh(true);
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
  if (!st.open || !stIsOwner()) return;
  const res = await stPost("status", { fresh: !!fresh });
  if (res.ok) {
    st.status = res;
    st.error = "";
    if (stTarget()) {
      if (!st.list || fresh) await stLoadList(st.path);
      if (st.tab === "console" || !st.info || fresh) await stLoadInfo();
    }
    stTransfersLoop(res.transfers);
  } else st.error = res.error || "offline";
  stDraw();
  st.timer = setTimeout(() => stRefresh(false), st.tab === "console" ? 10000 : 20000);
}

function stTarget() { return st.status && st.status.servers && st.status.servers[0]; }

async function stLoadList(path) {
  st.loading = true;
  const res = await stPost("list", { p: path });
  st.loading = false;
  if (res.ok) { st.list = res; st.path = res.path; }
  else if (res.error === "offline") st.status.servers = [];
  else if (res.error) { callToast(res.error); if (path) return stLoadList(""); }
}

async function stLoadInfo() {
  const res = await stPost("info");
  if (res.ok) st.info = res;
}

// ---- drawing
function stDraw() {
  const page = $("storageTab");
  if (!page || !st.open) return;
  const s = st.status;
  if (!s) { page.innerHTML = `<div class="st-page"><h1 class="headline">Storage.<br><em>Your own server, from your old PC.</em></h1><div class="st-empty">Looking for your server…</div></div>`; return; }
  const target = stTarget();
  let body;
  if (target) body = stMain(target);
  else body = stSetup();
  page.innerHTML = `<div class="st-page">${body}</div>${stTransfersHtml()}`;
  stWire(page);
}

function stTabs() {
  const tabs = [["files", "Files", ST_ICONS.folder], ["console", "Console", ST_ICONS.chart], ["backups", "Backups", ST_ICONS.shield]];
  return `<div class="st-seg" role="tablist">${tabs.map(([id, label, ic]) => `<button type="button" role="tab" data-st-tab="${id}" aria-selected="${st.tab === id}" class="${st.tab === id ? "on" : ""}">${ic}${label}</button>`).join("")}</div>`;
}

function stTower(small) {
  return `<div class="st-tower${small ? " small" : ""}" aria-hidden="true"><div class="f"><div class="bay"><i class="a"></i></div><div class="bay"><i></i></div><div class="bay"><i></i></div><div class="grl"></div></div><div class="s"></div></div>`;
}

function stRing(space, kinds) {
  const r = 34, c = 2 * Math.PI * r;
  const total = (space && space.total) || 1;
  const k = kinds || {};
  const seg = [[k.video || 0, "var(--accent)"], [k.photo || 0, "#c38bff"], [Math.max(0, (space ? space.used : 0) - (k.video || 0) - (k.photo || 0)), "#7aa7ff"]];
  let at = 0;
  const arcs = seg.filter(([v]) => v > 0).map(([v, col]) => {
    const part = Math.min(1, v / total);
    const el = `<circle cx="42" cy="42" r="${r}" stroke="${col}" stroke-width="9" stroke-dasharray="${Math.max(0, part * c - 2)} ${c}" stroke-dashoffset="${-at * c}"/>`;
    at += part;
    return el;
  }).join("");
  return `<svg class="st-ring" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" stroke="var(--panel2)" stroke-width="9"/>${arcs}</svg>`;
}

function stHero(target) {
  const i = st.info || {};
  const sp = i.space;
  const k = i.kinds || {};
  const direct = target.direct !== false;
  const going = (st.status.transfers || []).filter((j) => j.state === "going");
  const speed = going.length ? going.reduce((a, j) => a + j.speed, 0) : 0;
  return `<div class="st-hero">
    <div class="st-hero-pc">${stTower()}<div><div class="st-mute">Your server</div><div class="st-big">${stEsc(i.name || target.name)}</div>
      <div class="st-row"><span class="st-pill ok"><span class="st-dot"></span>Online</span>${i.uptime ? `<span class="st-mute">${stUp(i.uptime)}</span>` : ""}</div></div></div>
    <div class="st-hero-space">${stRing(sp, k)}<div>${sp ? `<div class="st-big">${stSize(sp.free)} <span class="st-unit">free</span></div><div class="st-mute">${stSize(sp.used)} used of ${stSize(sp.total)}</div>` : `<div class="st-big">…</div>`}
      <div class="st-keys"><span><i style="background:var(--accent)"></i>Videos</span><span><i style="background:#c38bff"></i>Photos</span><span><i style="background:#7aa7ff"></i>Other</span></div></div></div>
    <div class="st-vl"></div>
    <div class="st-hero-link"><div class="st-row"><span class="st-node">${ST_ICONS.mon}</span><div class="st-flow${going.length ? " busy" : ""}"><b></b><b></b><b></b></div><span class="st-node acc">${ST_ICONS.pc}</span></div>
      <div class="st-row sb"><span class="st-mute">${direct ? "Direct connection" : "Through Tailscale's relay"}</span><b>${speed ? stSize(speed) + "/s" : "Ready"}</b></div></div>
  </div>`;
}

function stMain(target) {
  const head = `<div class="st-head"><h1 class="headline">Storage.<br><em>Your own server, from your old PC.</em></h1>${stTabs()}</div>`;
  const view = st.tab === "console" ? stConsole() : st.tab === "backups" ? stBackups() : stFiles();
  return head + stHero(target) + view;
}

// ---- Files
const ST_FILTERS = [["all", "All"], ["video", "Videos"], ["photo", "Photos"], ["music", "Music"], ["other", "Other"]];

function stFiles() {
  const l = st.list;
  const crumbs = ["Storage", ...(st.path ? st.path.split("/") : [])];
  const crumbHtml = crumbs.map((c, n) => n === crumbs.length - 1 ? `<b>${stEsc(c)}</b>` : `<button type="button" class="st-crumb" data-st-go="${stEsc(crumbs.slice(1, n + 1).join("/"))}">${stEsc(c)}</button><span class="st-mute">/</span>`).join("");
  const items = (l ? l.items : []).filter((it) => it.dir || st.filter === "all" || (st.filter === "other" ? !["video", "photo", "music"].includes(it.kind) : it.kind === st.filter));
  const tiles = items.map(stTile).join("");
  const making = st.making ? `<div class="st-tile st-new"><div class="st-thumb folder">${ST_ICONS.folder}</div><div class="st-meta"><input class="st-name-in" id="stNewName" value="New folder" maxlength="120" aria-label="Folder name"><div class="st-row"><button type="button" class="st-mini y" data-st-act="mkdir-ok">Make</button><button type="button" class="st-mini" data-st-act="mkdir-no">Cancel</button></div></div></div>` : "";
  const empty = !items.length && !st.making ? `<div class="st-empty">${l ? (st.filter === "all" ? "Nothing here yet. Drop files on this page, or press Upload." : "Nothing of that kind in this folder.") : "Loading…"}</div>` : "";
  return `<div class="st-bar"><div class="st-crumbs">${st.path ? `<button type="button" class="st-crumb back" data-st-go="${stEsc(st.path.split("/").slice(0, -1).join("/"))}" title="Back">${ST_ICONS.back}</button>` : ""}${crumbHtml}</div>
      <div class="st-row"><button type="button" class="st-btn" data-st-act="mkdir">${ST_ICONS.folder}New folder</button><button type="button" class="st-btn y" data-st-act="upload">${ST_ICONS.up}Upload</button></div></div>
    <div class="st-pills" role="group" aria-label="Show">${ST_FILTERS.map(([id, label]) => `<button type="button" class="st-chip${st.filter === id ? " on" : ""}" data-st-filter="${id}">${label}</button>`).join("")}</div>
    <div class="st-grid">${making}${tiles}</div>${empty}
    <div class="st-drop" id="stDrop" hidden><div>${ST_ICONS.up}<b>Drop to put it on your server</b><span class="st-mute">into ${stEsc(st.path || "Storage")}</span></div></div>`;
}

function stTile(it) {
  const rel = (st.path ? st.path + "/" : "") + it.name;
  const renaming = st.renaming === rel;
  const name = renaming ? `<input class="st-name-in" id="stRenameIn" value="${stEsc(it.name)}" maxlength="120" aria-label="New name">` : `<div class="st-name" title="${stEsc(it.name)}">${stEsc(it.name)}</div>`;
  const sub = it.dir ? `${it.count || 0} item${it.count === 1 ? "" : "s"}` : `${stSize(it.size)} · ${stWhen(it.mtime)}`;
  const actions = renaming ? `<div class="st-row"><button type="button" class="st-mini y" data-st-act="rename-ok" data-p="${stEsc(rel)}">Save</button><button type="button" class="st-mini" data-st-act="rename-no">Cancel</button></div>`
    : `<div class="st-acts">${it.dir ? "" : `<button type="button" class="st-ico" data-st-act="download" data-p="${stEsc(rel)}" data-size="${it.size}" title="Download">${ST_ICONS.down}</button>`}<button type="button" class="st-ico" data-st-act="rename" data-p="${stEsc(rel)}" title="Rename">${ST_ICONS.pen}</button><button type="button" class="st-ico danger" data-st-act="delete" data-p="${stEsc(rel)}" title="Delete">${ST_ICONS.trash}</button></div>`;
  const pic = stHasThumb(it) ? `<img class="st-img" src="/st-thumb?p=${encodeURIComponent(rel)}&v=${it.mtime}-${it.size}" alt="" loading="lazy" decoding="async">` : "";
  const play = it.kind === "video" ? `<span class="st-play">${ST_ICONS.play}</span>` : "";
  const thumb = it.dir ? `<div class="st-thumb folder"><span class="st-back-card"></span>${ST_ICONS.folder}</div>` : `<div class="st-thumb ${it.kind}">${ST_ICONS[it.kind] || ST_ICONS.file}${pic}${play}<span class="st-ext">${stEsc((it.name.split(".").pop() || "").slice(0, 5))}</span></div>`;
  return `<div class="st-tile${it.dir ? " dir" : ""}" ${it.dir && !renaming ? `data-st-go="${stEsc(rel)}"` : !renaming ? `data-st-file="${stEsc(rel)}" data-size="${it.size}"` : ""}>${thumb}<div class="st-meta">${name}${renaming ? "" : `<div class="st-mute small">${sub}</div>`}${actions}</div></div>`;
}

// ---- (3.17.0) previews: real pictures in the grid, and a viewer that plays straight from the old PC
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

function stConsole() {
  const i = st.info;
  if (!i) return `<div class="st-empty">Loading…</div>`;
  const last = (s) => s && s.length ? s[s.length - 1][1] : null;
  const cpu = last(i.cpu), net = last(i.net), temp = last(i.temp);
  const mem = i.mem ? `${stSize(i.mem.used)} of ${stSize(i.mem.total)} memory in use` : "";
  const tiles = [
    ["Processor", cpu == null ? "…" : Math.round(cpu) + "%", mem, stSpark(i.cpu, "#ffcf3f", 100)],
    ["Transfers", net == null ? "…" : net >= 0.05 ? net.toFixed(net < 10 ? 1 : 0) + " MB/s" : "Quiet", "files going to and from the server", stSpark(i.net, "#7aa7ff")],
    ["Temperature", temp == null ? "Not shared" : Math.round(temp) + "°C", temp == null ? (i.tempKnown === false ? "This PC's Windows doesn't share it" : "Checking…") : temp > 80 ? "Hot. Check the fans and dust." : temp > 65 ? "Warm" : "Cool", stSpark(i.temp, "#5fd07a")],
  ].map(([label, value, sub, graph]) => `<div class="st-card st-gc"><div class="st-row sb"><span class="st-mute">${label}</span><span class="st-mute small">last hour</span></div><div class="st-big">${value}</div><div class="st-mute small">${stEsc(sub)}</div>${graph}</div>`).join("");
  const unhealthy = (i.disks || []).filter((d) => d.health && d.health !== "Healthy");
  const healthLine = !(i.disks || []).length ? "" : unhealthy.length ? `<span class="st-pill bad">${stEsc(unhealthy[0].name)}: ${stEsc(unhealthy[0].health)}</span>` : `<span class="st-chip-line"><span class="st-dot"></span>All drives healthy</span>`;
  const drives = (i.drives || []).map((d) => {
    const pct = d.total ? Math.round(d.used / d.total * 100) : 0;
    return `<div class="st-drive${d.storage ? " main" : ""}"><div class="st-row sb"><div class="st-slots"><i></i><i></i><i></i><i></i></div><span class="st-led${d.storage && (st.status.transfers || []).some((j) => j.state === "going") ? " busy" : ""}"></span></div>
      <b>${stEsc(d.label || "Local disk")} (${stEsc(d.drive)})</b><div class="st-mute small">${d.storage ? "Your storage is here" : stSize(d.total)}</div>
      <div class="st-bar-line"><i style="width:${Math.max(pct, 1.5)}%"></i></div><div class="st-row sb small"><span class="st-mute">${pct}% used</span><span>${stSize(d.total - d.used)} free</span></div></div>`;
  }).join("");
  const days = (i.days || []).map((d) => {
    const share = d.minutes / 1440;
    return `<i class="${share >= 0.98 ? "full" : share > 0 ? "part" : ""}" title="${stEsc(d.day)}: ${share >= 0.98 ? "on all day" : share > 0 ? "on for " + Math.round(d.minutes / 60) + " h" : "off"}"></i>`;
  }).join("");
  return `<div class="st-gauges">${tiles}</div>
    <div class="st-two"><div class="st-card"><div class="st-row sb st-card-head"><b>Drives</b>${healthLine}</div><div class="st-drives">${drives || `<div class="st-mute">No drives found.</div>`}</div></div>
    <div class="st-card"><div class="st-row sb st-card-head"><b>Power</b><span class="st-mute small">${stUp(i.uptime || 0)}</span></div>
      <div class="st-days">${days}</div><div class="st-mute small st-days-note">The last 30 days. Green is on all day.</div>
      <div class="st-power"><button type="button" class="st-btn" data-st-act="restart">${ST_ICONS.restart}Restart</button><button type="button" class="st-btn red" data-st-act="shutdown">${ST_ICONS.power}Shut down</button></div>
      <div class="st-mute small">Shutting down means you'll need to press its power button to get it back.</div></div></div>`;
}

// ---- Backups (next step)
function stBackups() {
  const card = (ic, title, text) => `<div class="st-card st-soon"><div class="st-node acc">${ic}</div><b>${title}</b><div class="st-mute small">${text}</div><span class="st-pill">Coming next</span></div>`;
  return `<div class="st-three">${card(ST_ICONS.mon, "This PC, every night", "Your Documents, Desktop and recordings copied to the server at night, with 30 days of older versions.")}
    ${card(ST_ICONS.photo, "iPhone photos", "New photos saved to the server when your phone is on home Wi-Fi, through the VaultHub phone app.")}
    ${card(ST_ICONS.restart, "Get a file back", "Pick a day and copy back anything you lost or changed by mistake.")}</div>`;
}

// ---- Setup (no server found yet)
function stSetup() {
  const s = st.status;
  const ts = s.tailscale || {};
  const srv = s.server || {};
  const tsLine = s.test ? `<span class="st-pill ok">Test mode</span>` : !ts.installed ? `<span class="st-pill">Not installed</span>` : !ts.running ? `<span class="st-pill warn">Installed, not signed in</span>` : `<span class="st-pill ok">On, as ${stEsc(ts.name)}</span>`;
  const tsDone = s.test || (ts.installed && ts.running);
  const step = (n, done, title, text, extra) => `<div class="st-card st-step${done ? " done" : ""}"><div class="st-num">${done ? ST_ICONS.check : n}</div><b>${title}</b><div class="st-mute small">${text}</div>${extra || ""}</div>`;
  const thisPc = srv.on
    ? `<div class="st-card st-self"><div class="st-row">${stTower(true)}<div class="grow"><b>This PC is your storage server</b><div class="st-mute small">${srv.running ? `Sharing ${stEsc(srv.root)}. Keep VaultHub open here, it can sit in the tray.` : srv.error === "tailscale" ? "Waiting for Tailscale. Install it and sign in on this PC." : srv.error === "port" ? "Something else on this PC is using VaultHub's storage port. Restart the PC." : "Starting…"}</div></div>
        <span class="st-pill ${srv.running ? "ok" : "warn"}">${srv.running ? "Running" : "Not running"}</span><button type="button" class="st-btn" data-st-act="server-off">Stop</button></div></div>`
    : `<div class="st-card st-self"><div class="st-row">${stTower(true)}<div class="grow"><b>Is this the old PC?</b><div class="st-mute small">Make it your storage server. Your files go in this folder: <span class="st-path">${stEsc(srv.root || srv.suggest || "")}</span> <button type="button" class="st-link" data-st-act="pick-root">Change</button></div></div>
        <button type="button" class="st-btn y" data-st-act="server-on"${tsDone ? "" : " disabled title=\"Set up Tailscale on this PC first\""}>Use this PC as the server</button></div></div>`;
  return `<div class="st-head"><h1 class="headline">Storage.<br><em>Turn your old PC into your own private storage.</em></h1></div>
    <div class="st-hero st-how"><div class="st-how-row">
      <div class="st-how-pc"><span class="st-node big">${ST_ICONS.mon}</span><b>This PC</b></div>
      <div class="st-how-line"><div class="st-flow"><b></b><b></b><b></b></div><span class="st-mute small">Tailscale, a private network for your own devices</span></div>
      <div class="st-how-pc">${stTower(true)}<b>Old PC</b></div></div>
      <div class="st-mute st-how-note">No router settings needed. Only your own devices can reach the server, and only while signed in to your VaultHub account.</div></div>
    <div class="st-three">
      ${step(1, tsDone, "Get Tailscale on both PCs", "It's free. Install it on this PC and on the old PC, and sign in with the same account on both.", `<div class="st-row sb st-step-foot">${tsLine}${tsDone ? "" : `<button type="button" class="st-btn sm" data-st-act="get-tailscale">${ST_ICONS.link}Get Tailscale</button>`}</div>`)}
      ${step(2, false, "Turn on the old PC as a server", "On the old PC, install VaultHub, sign in to your account, open Storage and press “Use this PC as the server”.")}
      ${step(3, false, "That's it", "This page finds the old PC by itself and shows your files here.", `<div class="st-row st-step-foot"><button type="button" class="st-btn sm" data-st-act="look">Look again</button></div>`)}
    </div>${thisPc}`;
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
    if (nowGoing < wasGoing && res.transfers.some((j) => j.kind === "up")) { await stLoadList(st.path); }
    stDrawKeep();
    stTransfersLoop(res.transfers);
  }, 900);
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
  page.onclick = async (e) => {
    const tab = e.target.closest("[data-st-tab]");
    if (tab) { st.tab = tab.dataset.stTab; stDraw(); if (st.tab === "console") { await stLoadInfo(); stDraw(); stRefresh(false); } return; }
    const filter = e.target.closest("[data-st-filter]");
    if (filter) { st.filter = filter.dataset.stFilter; stDraw(); return; }
    const act = e.target.closest("[data-st-act]");
    if (act) { e.stopPropagation(); return stAct(act.dataset.stAct, act); }
    const go = e.target.closest("[data-st-go]");
    if (go && !e.target.closest("input")) { st.path = go.dataset.stGo; st.renaming = ""; st.making = false; await stLoadList(st.path); stDraw(); return; }
  };
  if (!page.dataset.stImgs) {  // (once: pictures that fail fall back to the icon, the rest fade in)
    page.dataset.stImgs = "1";
    page.addEventListener("error", (e) => { if (e.target.classList && e.target.classList.contains("st-img")) e.target.remove(); }, true);
    page.addEventListener("load", (e) => { if (e.target.classList && e.target.classList.contains("st-img")) e.target.classList.add("in"); }, true);
  }
  page.onclick = ((first) => async (e) => {
    const f = !e.target.closest("[data-st-act], input") && e.target.closest("[data-st-file]");
    if (f && stCanView(f.dataset.stFile)) return stView(f.dataset.stFile);
    return first(e);
  })(page.onclick);
  page.ondblclick = (e) => {
    const f = e.target.closest("[data-st-file]");
    if (f && !stCanView(f.dataset.stFile)) stAct("download", { dataset: { p: f.dataset.stFile, size: f.dataset.size } });
  };
  const keyed = (id, ok, no) => {
    const el = $(id);
    if (!el) return;
    el.focus();
    el.select();
    el.onkeydown = (e) => { if (e.key === "Enter") ok(); if (e.key === "Escape") no(); };
  };
  keyed("stNewName", () => stAct("mkdir-ok"), () => stAct("mkdir-no"));
  keyed("stRenameIn", () => stAct("rename-ok", { dataset: { p: st.renaming } }), () => stAct("rename-no"));
}

async function stAct(what, el) {
  const d = (el && el.dataset) || {};
  if (what === "look") { st.status = null; stDraw(); return stRefresh(true); }
  if (what === "get-tailscale") return stPost("get-tailscale");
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
  if (what === "rename-ok") {
    const name = ($("stRenameIn") || {}).value || "";
    const res = await stPost("do", { what: "rename", p: d.p, name });
    if (!res.ok) return callToast(stErr(res.error));
    st.renaming = "";
    await stLoadList(st.path);
    return stDraw();
  }
  if (what === "delete") {
    return recSure(el, "Delete?", async () => {
      const res = await stPost("do", { what: "delete", p: d.p });
      if (!res.ok) return callToast(stErr(res.error));
      callToast("Moved to the server's trash. It's emptied after 30 days.");
      await stLoadList(st.path);
      stDraw();
    });
  }
  if (what === "download") {
    const res = await stPost("download", { p: d.p, size: Number(d.size) || 0 });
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
  if (what === "restart" || what === "shutdown") {
    return recSure(el, what === "restart" ? "Restart it?" : "Shut it down?", async () => {
      const res = await stPost("do", { what: "power", how: what });
      callToast(res.ok ? (what === "restart" ? "Your server restarts in 15 seconds." : "Your server shuts down in 15 seconds.") : stErr(res.error));
    });
  }
}

function stErr(code) {
  return code === "offline" ? "Can't reach your server right now." : code === "not_you" ? "Your server only lets in the account it's signed in to." : code === "owner_only" ? "Only the owner account can use Storage." : code || "That didn't work.";
}

// ---- dropping files on the page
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
    const files = [...e.dataTransfer.files].filter((f) => f.size > 0 || f.type);
    const folder = st.path;
    setTimeout(() => stRefresh(false), 600);
    for (const f of files) {
      const res = await fetch("/api/st-drop", { method: "POST", body: f, headers: {
        "X-File-Name": encodeURIComponent(f.name), "X-Folder": encodeURIComponent(folder), "X-Mtime": String(Math.round(f.lastModified / 1000)),
      } }).then((r) => r.json()).catch(() => ({ ok: false }));
      if (!res.ok && res.error) callToast(stErr(res.error));
    }
    await stLoadList(st.path);
    stRefresh(false);
  });
})();
function stRefreshNow() { return stRefresh(true); }
if ($("storageTab") && !$("storageTab").hidden) storageTabChanged("storage");
// (the account can load before this file does, so check once now too)
stSideButton();
