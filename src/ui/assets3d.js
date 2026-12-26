// (4.2) The 3D assets page: 3D models, textures and skies from other sites, a viewer to turn them around in, and My library
// (one folder per project, real folders in Documents/VaultHub 3D). Cards can be dragged straight into Blender or Unreal.
// The app side is assets3d.py. three.js (vendor/three.min.js, window.THREE) is only loaded once you open something.
// Uses $, api(), dragCard(), watchDrag() from app.js, callToast() from callplus.js, sizeText() from images.js, recSure() from games.js.

const A3 = {
  tab: "model", src: ["ph", "sk", "tv", "cg", "fab"].includes(loadPref("a3Src")) ? loadPref("a3Src") : "ph",
  lists: {}, chips: { texture: "", sky: "" }, words: { model: "", texture: "", sky: "" }, asked: 0,
  lib: null, at: "All", saveTo: loadPref("a3Folder") || "", naming: false, jobs: {}, jobTimer: 0, drag: null, view: null, need: "",
};
const a3Esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const a3Svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const A3_I = {
  find: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', cube: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  all: '<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
  loose: '<path d="M4 13.5 6.5 5h11L20 13.5V19H4zM4 13.5h4.5l1.5 2.5h4l1.5-2.5H20"/>', back: '<path d="m14 6-6 6 6 6"/>',
  drag: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>', spin: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.4M20 4.5v4.9h-4.9"/>',
  bg: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
  fit: '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',
};
const A3_LOOSE = "Not sorted";
const A3_SITES = { ph: "Poly Haven", sk: "Sketchfab", tv: "Thingiverse", cg: "CGTrader", fab: "Fab" };
const A3_NOTES = { ph: "All free, no account needed", sk: "Free, credit the maker", tv: "Free, made for 3D printing", cg: "Free and paid", fab: "Free and paid" };
const A3_CHIPS = { texture: ["Wood", "Stone", "Brick", "Ground", "Fabric", "Metal"], sky: ["Day", "Sunset", "Night", "Indoor"] };
const A3_TITLES = {
  model: ["3D models.", "Find one, turn it around, keep it.", "Search for a model"],
  texture: ["Textures.", "See it on a shape before you download it.", "Search for a texture"],
  sky: ["Skies.", "Light your whole scene with a real place.", "Search for a sky"],
  mine: ["My library.", "One folder per project, sorted for you."],
};
const A3_WEB = { cg: "https://www.cgtrader.com/3d-models?keywords=", fab: "https://www.fab.com/search?q=" };
const A3_KEYS = {
  sk: ["Connect Sketchfab", "You need a free Sketchfab account to download. Your key is saved on this PC only.", ["Open your Sketchfab settings and log in", "Copy the API token at the bottom of the page", "Paste it here"], "https://sketchfab.com/settings/password"],
  tv: ["Connect Thingiverse", "Thingiverse wants a key before you can search it. It's free, and saved on this PC only.", ["Log in and make an app there, any name works", "Copy the App Token it gives you", "Paste it here"], "https://www.thingiverse.com/apps/create"],
};
const a3Windows = /Win/.test(navigator.platform); // (Windows does the real drag, see dragout.py)

// ---------------------------------------------------------------- the page

const a3Kind = () => (A3.tab === "mine" ? "model" : A3.tab);
const a3Src = () => (A3.tab === "model" ? A3.src : "ph");
const a3Slot = () => `${a3Src()}|${a3Kind()}`;

function a3Build() {
  $("assets3dTab").innerHTML = `
    <div class="a3-tabs a3-seg" id="a3Tabs" role="tablist">${[["model", "Models"], ["texture", "Textures"], ["sky", "Skies"], ["mine", "My library"]]
    .map(([k, t]) => `<button type="button" role="tab" data-a3-tab="${k}">${t}</button>`).join("")}</div>
    <h1 class="headline" id="a3Title"></h1>
    <div id="a3Find">
      <label class="a3-box">${a3Svg(A3_I.find)}<input id="a3Q" autocomplete="off" spellcheck="false" maxlength="80"></label>
      <div class="a3-row"><div class="a3-seg" id="a3Pick"></div><small id="a3Note"></small></div>
      <div id="a3Out"></div>
    </div>
    <div class="a3-lib" id="a3Mine" hidden><nav id="a3Rail" aria-label="Folders"></nav><div id="a3Shelf"></div></div>
    <input type="file" id="a3File" accept=".glb,.fbx,.obj,.stl,.blend,.zip,.hdr,.exr" multiple hidden>`;
  let timer = 0;
  $("a3Q").addEventListener("input", (e) => {
    A3.words[a3Kind()] = e.target.value;
    clearTimeout(timer);
    if (!A3_WEB[a3Src()]) timer = setTimeout(a3Search, 350);
  });
  $("a3Q").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    clearTimeout(timer);
    if (A3_WEB[a3Src()]) a3OpenWeb(); else a3Search();
  });
  $("a3File").addEventListener("change", (e) => { a3AddFiles([...e.target.files]); e.target.value = ""; });
  $("assets3dTab").addEventListener("click", a3Click);
}

function a3Draw() {
  const mine = A3.tab === "mine", [title, sub, hint] = A3_TITLES[A3.tab];
  for (const b of $("a3Tabs").children) { b.classList.toggle("on", b.dataset.a3Tab === A3.tab); b.setAttribute("aria-selected", String(b.dataset.a3Tab === A3.tab)); }
  $("a3Title").innerHTML = `${title} <em>${sub}</em>`;
  $("a3Find").hidden = mine;
  $("a3Mine").hidden = !mine;
  if (mine) return a3DrawLib();
  const q = $("a3Q");
  q.placeholder = hint;
  q.setAttribute("aria-label", hint);
  if (q.value !== A3.words[a3Kind()]) q.value = A3.words[a3Kind()];
  const model = A3.tab === "model";
  $("a3Pick").innerHTML = model
    ? Object.entries(A3_SITES).map(([k, t]) => `<button type="button" data-a3-src="${k}" class="${k === A3.src ? "on" : ""}">${t}</button>`).join("")
    : ["", ...A3_CHIPS[A3.tab]].map((c) => `<button type="button" data-a3-chip="${c}" class="${c === A3.chips[A3.tab] ? "on" : ""}">${c || "All"}</button>`).join("");
  $("a3Note").textContent = model ? A3_NOTES[A3.src] : "From Poly Haven, all free to use";
  a3DrawOut();
}

const a3Card = (m, i) => {
  const sub = m.kind === "model" ? m.by : m.sort || (m.kind === "sky" ? "Sky" : "Texture");
  const pic = m.thumb ? `<img src="${a3Esc(m.thumb)}" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer">` : a3Svg(A3_I.cube);
  return `<button type="button" class="a3-card a3-${m.kind}${m.src === "ph" ? " a3-ph" : ""}" draggable="true" data-a3-${m.key && !m.folder ? "key" : "id"}="${a3Esc(m.folder ? m.id : m.key)}" style="--i:${Math.min(i, 12)}">
    <span class="a3-pic">${pic}</span><span class="a3-tx"><b>${a3Esc(m.name)}</b><small>${a3Esc(sub || (m.ext || "").slice(1).toUpperCase() || "Model")}</small></span></button>`;
};

function a3KeyBox(src) {
  const [title, text, steps, url] = A3_KEYS[src];
  return `<div class="a3-panel"><div><h2>${title}</h2><p>${text}</p><button type="button" class="a3-main" data-a3-web="${url}">Open ${A3_SITES[src]}</button></div>
    <div class="a3-steps">${steps.map((s, i) => `<div><b>${i + 1}</b>${s}</div>`).join("")}
    <form data-a3-keyform="${src}"><input type="password" autocomplete="off" placeholder="Paste your key" aria-label="Your ${A3_SITES[src]} key"><button class="a3-soft">Connect</button></form><small class="a3-err" role="alert"></small></div></div>`;
}

function a3DrawOut() {
  const out = $("a3Out"), src = a3Src(), list = A3.lists[a3Slot()];
  if (A3_WEB[src]) {
    const name = A3_SITES[src];
    out.innerHTML = `<div class="a3-panel"><div><h2>Find it on ${name}, keep it here</h2><p>${name} doesn't let other apps search it, so your search opens in your browser.</p>
      <button type="button" class="a3-main" data-a3-open>Search on ${name}</button></div>
      <div class="a3-steps"><div><b>1</b>Get the model on ${name}</div><div><b>2</b>Download it as .glb or .fbx</div><div><b>3</b>Drop the file here, .zip works too</div>
      <button type="button" class="a3-soft" data-a3-pick>Choose a file</button></div></div>`;
    return;
  }
  if (src === "tv" && A3.lib && !A3.lib.keys.tv) { out.innerHTML = a3KeyBox("tv"); return; }
  if (!list || (list.busy && !list.items.length)) { out.innerHTML = `<div class="a3-grid">${'<span class="a3-card a3-wait"><span class="a3-pic"></span><span class="a3-tx"><b>&nbsp;</b><small>&nbsp;</small></span></span>'.repeat(8)}</div>`; return; }
  if (list.error && !list.items.length) {
    out.innerHTML = list.need ? a3KeyBox(list.need) : `<div class="a3-empty">${a3Esc(list.error)}<button type="button" class="a3-soft" data-a3-again>Try again</button></div>`;
    return;
  }
  out.innerHTML = list.items.length ? `<div class="a3-grid">${list.items.map(a3Card).join("")}</div>${list.more ? `<button type="button" class="a3-soft a3-more" data-a3-more ${list.busy ? "disabled" : ""}>${list.busy ? "Loading..." : "Show more"}</button>` : ""}`
    : `<div class="a3-empty">Nothing found. Try another word, in English.</div>`;
}

async function a3Search(more) {
  const src = a3Src(), kind = a3Kind(), slot = a3Slot(), query = A3.words[kind].trim(), chip = A3.chips[kind] || "";
  if (A3_WEB[src] || A3.tab === "mine" || (src === "tv" && A3.lib && !A3.lib.keys.tv)) return a3DrawOut();
  const had = A3.lists[slot], add = more === true && had && !had.busy;
  const ask = ++A3.asked, what = `${query}|${chip}`;
  if (!add && had && had.what === what && !had.error && (had.items.length || had.busy)) return a3DrawOut();
  const list = A3.lists[slot] = { items: add ? had.items : [], more: add ? had.more : "", page: add ? had.page + 1 : 1, busy: true, what, ask };
  a3DrawOut();
  const res = await api("/api/a3-search", { src, kind, query, chip, page: add && src === "sk" ? had.more : list.page })
    .catch(() => ({ ok: false, error: "That didn't work. Try again." }));
  if (A3.lists[slot] !== list) return;
  list.busy = false;
  if (res.ok) {
    const seen = new Set(list.items.map((m) => m.key));
    list.items = [...list.items, ...res.items.filter((m) => !seen.has(m.key))];
    list.more = res.more;
  } else Object.assign(list, { error: res.error, need: res.need || "" });
  if (add && list.error) callToast(list.error);
  if (a3Slot() === slot && A3.tab !== "mine") a3DrawOut();
}

function a3OpenWeb() { api("/api/a3-web", { url: A3_WEB[a3Src()] + encodeURIComponent(A3.words.model.trim()) }); }

async function a3Click(e) {
  const hit = (name) => { const el = e.target.closest(`[data-a3-${name}]`); return el && [el, el.getAttribute(`data-a3-${name}`)]; };
  let h;
  if ((h = hit("tab"))) { A3.tab = h[1]; a3Draw(); if (A3.tab === "mine") a3LoadLib(); else a3Search(); }
  else if ((h = hit("src"))) { A3.src = h[1]; savePref("a3Src", h[1]); a3Draw(); a3Search(); }
  else if ((h = hit("chip"))) { A3.chips[A3.tab] = h[1]; a3Draw(); a3Search(); }
  else if (hit("more")) a3Search(true);
  else if (hit("again")) a3Search();
  else if (hit("open")) a3OpenWeb();
  else if ((h = hit("web"))) api("/api/a3-web", { url: h[1] });
  else if (hit("pick")) a3PickFiles();
  else if ((h = hit("key"))) a3Open(a3ByKey(h[1]));
  else if ((h = hit("id"))) a3Open(a3ById(h[1]));
  else if ((h = hit("folder"))) { A3.at = h[1]; a3DrawLib(); }
  else if (hit("newfolder")) { A3.naming = true; a3DrawLib(); }
  else if (hit("showfolder")) api("/api/a3-show", { folder: A3.at });
}
const a3ByKey = (key) => Object.values(A3.lists).flatMap((l) => l.items).find((m) => m.key === key);
const a3ById = (id) => A3.lib && A3.lib.items.find((m) => m.id === id);
const a3Have = (key) => key && A3.lib && A3.lib.items.find((m) => m.key === key);

document.addEventListener("submit", async (e) => { // a site's key
  const form = e.target.closest("[data-a3-keyform]");
  if (!form) return;
  e.preventDefault();
  const src = form.dataset.a3Keyform, button = form.querySelector("button"), err = form.parentElement.querySelector(".a3-err");
  const key = form.querySelector("input").value.trim();
  if (!key) { err.textContent = "Paste your key first."; return; }
  button.disabled = true; button.textContent = "Checking..."; err.textContent = "";
  const res = await api("/api/a3-key", { src, key }).catch(() => ({ ok: false, error: "That didn't work. Try again." }));
  button.disabled = false; button.textContent = "Connect";
  if (!res.ok) { err.textContent = res.error; return; }
  callToast(`${A3_SITES[src]} is connected.`);
  await a3LoadLib();
  if (A3.view) a3Foot();
  if (src === "tv") { delete A3.lists["tv|model"]; a3Search(); }
});

// ---------------------------------------------------------------- My library

async function a3LoadLib() {
  const res = await api("/api/a3-library", {}).catch(() => null);
  if (!res || !res.ok) return;
  A3.lib = res;
  if (A3.at !== "All" && A3.at !== A3_LOOSE && !res.folders.includes(A3.at)) A3.at = "All";
  if (A3.saveTo && !res.folders.includes(A3.saveTo)) A3.saveTo = "";
  if (A3.tab === "mine" && !A3.naming) a3DrawLib();
}

function a3DrawLib() {
  const lib = A3.lib;
  if (!lib) return;
  const inside = (f) => lib.items.filter((m) => f === "All" || m.folder === f);
  const row = (f, icon) => `<button type="button" data-a3-folder="${a3Esc(f)}" class="${f === A3.at ? "on" : ""}">${a3Svg(icon)}<span>${a3Esc(f)}</span><small>${inside(f).length}</small></button>`;
  $("a3Rail").innerHTML = row("All", A3_I.all) + row(A3_LOOSE, A3_I.loose) + "<hr>" + lib.folders.map((f) => row(f, A3_I.folder)).join("")
    + (A3.naming ? '<input id="a3NewName" placeholder="Folder name" maxlength="60" aria-label="Folder name">' : `<button type="button" data-a3-newfolder>${a3Svg(A3_I.plus)}<span>New folder</span></button>`);
  const items = inside(A3.at), real = A3.at !== "All";
  const part = (title, kind) => { const list = items.filter((m) => m.kind === kind); return list.length ? `<h3>${title}<small>${list.length}</small></h3><div class="a3-grid">${list.map(a3Card).join("")}</div>` : ""; };
  $("a3Shelf").innerHTML = `<div class="a3-shead"><div><h2>${a3Esc(A3.at)}</h2><p>${real && A3.at !== A3_LOOSE ? `Documents › VaultHub 3D › ${a3Esc(A3.at)}` : real ? "Drag these onto a folder" : "Everything you saved on this PC"}</p></div>
    <button type="button" class="a3-soft" data-a3-pick>Add a file</button><button type="button" class="a3-soft" data-a3-showfolder>Open on PC</button></div>`
    + (part("Models", "model") + part("Textures", "texture") + part("Skies", "sky") || `<div class="a3-empty">Nothing here yet. ${real ? "Drag something onto this folder, or download into it." : "Download something, or drop a file here."}</div>`);
  if (!A3.naming) return;
  const input = $("a3NewName");
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    A3.naming = false;
    const name = input.value.trim();
    if (save && name) {
      const res = await api("/api/a3-new-folder", { name }).catch(() => ({ ok: false, error: "Couldn't make that folder." }));
      if (res.ok) { A3.at = res.folder; await a3LoadLib(); a3SaveTo(res.folder); } else callToast(res.error);
    }
    a3DrawLib();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") { e.stopPropagation(); finish(false); } });
  input.addEventListener("blur", () => finish(true));
}

function a3SaveTo(folder) { A3.saveTo = folder === A3_LOOSE ? "" : folder; savePref("a3Folder", A3.saveTo); }

async function a3Move(id, folder) {
  const m = a3ById(id);
  if (!m || folder === "All" || folder === m.folder) return;
  const res = await api("/api/a3-move", { id, folder }).catch(() => ({ ok: false, error: "Couldn't move it." }));
  if (!res.ok) return callToast(res.error);
  await a3LoadLib();
  callToast(`${m.name} is in ${folder} now.`);
}

// ---- your own files
const A3_OWN = /\.(glb|fbx|obj|stl|blend|zip|hdr|exr)$/i;
const a3Folder = () => (A3.tab === "mine" && A3.at !== "All" ? A3.at : A3.saveTo || A3_LOOSE);

async function a3PickFiles() {
  const res = await api("/api/a3-pick", { folder: a3Folder() }).catch(() => ({ ok: false, error: "That didn't work." }));
  if (res.fallback) return $("a3File").click();
  if (!res.ok) return callToast(res.error);
  if (res.ids.length) a3Added(res.ids);
}
async function a3AddFiles(files) {
  const good = files.filter((f) => A3_OWN.test(f.name)), ids = [];
  if (!good.length) return callToast("Drop a .glb, .fbx, .obj, .stl, .blend, .zip, .hdr or .exr file here.");
  callToast(good.length > 1 ? `Adding ${good.length} files...` : `Adding ${good[0].name}...`);
  for (const f of good) {
    const res = await fetch("/api/a3-add", { method: "POST", headers: { "X-File-Name": encodeURIComponent(f.name), "X-Folder": encodeURIComponent(a3Folder()) }, body: f })
      .then((r) => r.json()).catch(() => ({ ok: false, error: "Couldn't add that file." }));
    if (res.ok) ids.push(res.id); else callToast(res.error);
  }
  if (ids.length) a3Added(ids);
}
async function a3Added(ids) {
  await a3LoadLib();
  if (A3.tab !== "mine") { A3.tab = "mine"; a3Draw(); }
  if (ids.length === 1 && a3ById(ids[0])) a3Open(a3ById(ids[0]));
  else callToast(`Added ${ids.length} files to My library.`);
}
// A file dropped anywhere on the page (images.js asks). Something dragged out of here and dropped back isn't new.
function a3TakesDrop(files) {
  if ($("assets3dTab").hidden) return false;
  if (!A3.drag) a3AddFiles(files);
  return true;
}

// ---------------------------------------------------------------- downloading

async function a3Get(m, size) {
  const res = await api("/api/a3-get", { key: m.key, size, folder: A3.saveTo || A3_LOOSE }).catch(() => ({ ok: false, error: "That didn't work. Try again." }));
  if (!res.ok) { if (res.need) A3.need = res.need; else callToast(res.error); if (A3.view) a3Foot(); return ""; }
  if (res.id) return res.id;
  A3.jobs[m.key] = { busy: true, progress: 0 };
  if (A3.view) a3Foot();
  for (;;) {
    await new Promise((ok) => setTimeout(ok, 250));
    const all = await api("/api/a3-jobs", {}).catch(() => null), job = all && all.jobs[m.key];
    if (all && !job) return "";
    if (!job) continue;
    A3.jobs[m.key] = job;
    if (job.busy) { a3Progress(m.key, job.progress); continue; }
    delete A3.jobs[m.key];
    api("/api/a3-job-forget", { key: m.key });
    if (job.error) { if (job.need) A3.need = job.need; else callToast(job.error); } else await a3LoadLib();
    if (A3.view && A3.view.key === m.key) { if (!job.error && A3.view.embed) a3Open(a3Have(m.key)); else a3Foot(); }
    return job.id;
  }
}
function a3Progress(key, n) {
  const bar = $("a3DlBar");
  if (!bar || !A3.view || A3.view.key !== key) return;
  bar.style.transform = `scaleX(${n / 100})`;
  bar.nextElementSibling.textContent = n ? `Downloading ${n}%` : "Downloading...";
}

// ---- dragging: out into Blender or Unreal (Windows does it), or onto a folder in My library
document.addEventListener("dragstart", async (e) => {
  const el = e.target.closest && e.target.closest("[data-a3-key][draggable], [data-a3-id][draggable]");
  if (!el) return;
  const m = el.dataset.a3Id ? a3ById(el.dataset.a3Id) : a3ByKey(el.dataset.a3Key) || (A3.view && A3.view.key === el.dataset.a3Key ? A3.view : null);
  if (!m) return e.preventDefault();
  let have = m.folder ? m : a3Have(m.key);
  if (!a3Windows) { // (no real drag here: only onto a folder)
    if (!have) { e.preventDefault(); return callToast("Download it first, then use Show in folder."); }
    A3.drag = have.id;
    e.dataTransfer.setData("text/plain", have.name);
    e.dataTransfer.effectAllowed = "copyMove";
    return;
  }
  e.preventDefault();
  if (A3.drag) return;
  A3.drag = "new";
  const fresh = !have;
  try {
    if (fresh) {
      const ghost = a3Ghost(e, m);
      const id = await a3Get(m, "2K");
      ghost();
      if (!id) { if (A3.need && !A3.view) a3Open(m); return; }
      have = a3ById(id);
      if (!have) return;
    }
    A3.drag = have.id;
    const what = { kind: "a3", id: have.id, name: `${have.name}${have.ext}` };
    try { Object.assign(what, dragCard(el, what)); } catch { /* the file's own icon then */ }
    const res = await api("/api/drag", what);
    if (!res.ok) return callToast(res.error || "Couldn't do that.");
    if (!fresh) el.classList.add("drag-lift");
    if (el.isConnected && !fresh) watchDrag(el, res.drag);
    for (let n = 0; n < 4000; n++) {
      await new Promise((ok) => setTimeout(ok, 150));
      const now = await api("/api/drag-state", {}).catch(() => null);
      if (!now || now.id !== res.drag || !now.busy) {
        if (fresh && now && now.result !== "drop") callToast(`${have.name} is in My library now. Drag it again to use it.`);
        break;
      }
    }
  } catch { callToast("Couldn't do that. Try again."); } finally { setTimeout(() => { A3.drag = null; a3Over(null); }, 200); }
});
document.addEventListener("dragend", () => { if (!a3Windows) { A3.drag = null; a3Over(null); } });

// A card under the mouse while it's still downloading: keep holding, then it can be dropped.
function a3Ghost(e, m) {
  const el = Object.assign(document.createElement("div"), { className: "a3-ghost" });
  el.innerHTML = `${m.thumb ? `<img src="${a3Esc(m.thumb)}" alt="" referrerpolicy="no-referrer">` : ""}<span><b>${a3Esc(m.name)}</b><small>Getting it ready, keep holding</small></span><i></i>`;
  const at = (x, y) => { el.style.transform = `translate(${x + 12}px, ${y + 12}px)`; }, move = (ev) => at(ev.clientX, ev.clientY);
  at(e.clientX, e.clientY);
  document.body.append(el);
  addEventListener("pointermove", move);
  const timer = setInterval(() => { const j = A3.jobs[m.key]; if (j) el.lastElementChild.style.transform = `scaleX(${j.progress / 100})`; }, 200);
  return () => { clearInterval(timer); removeEventListener("pointermove", move); el.remove(); };
}
const a3OverFolder = (e) => { const b = A3.drag && A3.drag !== "new" && e.target.closest && e.target.closest("#a3Rail [data-a3-folder]"); return b && b.dataset.a3Folder !== "All" ? b : null; };
function a3Over(b) { for (const x of document.querySelectorAll("#a3Rail .over")) if (x !== b) x.classList.remove("over"); if (b) b.classList.add("over"); }
document.addEventListener("dragover", (e) => { if (!A3.drag) return; const b = a3OverFolder(e); a3Over(b); if (b) e.preventDefault(); });
document.addEventListener("drop", (e) => { const b = a3OverFolder(e); a3Over(null); if (!b) return; e.preventDefault(); a3Move(A3.drag, b.dataset.a3Folder); });

// ---------------------------------------------------------------- the viewer

const V3 = { ready: null, on: false, look: "full", shape: "ball", tile: 2, stand: "balls", turn: 0, bg: 0, run: 0 };

function a3Three() { // three.js and the scene, made the first time
  return V3.ready ??= new Promise((ok, bad) => {
    const s = document.createElement("script");
    s.src = "vendor/three.min.js";
    s.onload = ok;
    s.onerror = () => { V3.ready = null; bad(new Error("three")); };
    document.head.append(s);
  }).then(() => {
    const T = window.THREE, r = V3.r = new T.WebGLRenderer({ antialias: true, alpha: true });
    r.toneMapping = T.ACESFilmicToneMapping;
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    $("a3Stage").prepend(r.domElement);
    V3.s = new T.Scene();
    V3.c = new T.PerspectiveCamera(32, 1, .01, 100);
    V3.pm = new T.PMREMGenerator(r);
    V3.room = V3.s.environment = V3.pm.fromScene(new T.RoomEnvironment(), .03).texture;
    V3.key = new T.DirectionalLight(0xffffff, 1.6);
    V3.key.position.set(3, 5, 4);
    V3.s.add(V3.key);
    const o = V3.o = new T.OrbitControls(V3.c, r.domElement);
    Object.assign(o, { enableDamping: true, autoRotateSpeed: 1.4, autoRotate: !matchMedia("(prefers-reduced-motion: reduce)").matches, minDistance: .6, maxDistance: 9 });
    o.addEventListener("start", () => { $("a3Hint").style.opacity = 0; });
    V3.clay = new T.MeshStandardMaterial({ color: 0xc9c5bd, roughness: .75, side: T.DoubleSide });
    V3.wire = new T.MeshBasicMaterial({ color: 0xf1efe9, wireframe: true, transparent: true, opacity: .35 });
    new ResizeObserver(a3Size).observe($("a3Stage"));
    a3Size();
  });
}
function a3Size() {
  const w = $("a3Stage").clientWidth, h = $("a3Stage").clientHeight;
  if (!w || !h || !V3.r) return;
  V3.r.setSize(w, h, false);
  V3.c.aspect = w / h;
  V3.c.updateProjectionMatrix();
}
function a3Tick() { V3.o.update(); V3.r.render(V3.s, V3.c); }
function a3Center() {
  const sky = A3.view && A3.view.kind === "sky";
  V3.o.target.set(0, sky ? 0 : -.1, 0);
  V3.c.fov = sky ? 52 : 32;
  V3.c.updateProjectionMatrix();
  V3.c.position.set(...(sky ? [.5, .45, 3.3] : [1.7, 1.05, 3.1])).multiplyScalar(Math.max(1, .95 / V3.c.aspect));
  V3.o.update();
}
function a3Free(o) { // (the graphics card doesn't give the memory back by itself)
  o.traverse((x) => {
    if (x.geometry) x.geometry.dispose();
    for (const m of [x.userData.own || x.material].flat().filter(Boolean)) {
      if (m === V3.clay || m === V3.wire) continue;
      for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
      m.dispose();
    }
  });
}
function a3Put(o, keep) {
  if (V3.now) { V3.s.remove(V3.now); if (!keep) a3Free(V3.now); }
  V3.now = o;
  if (o) V3.s.add(o);
}
function a3Look() {
  if (!V3.now || !A3.view || A3.view.kind !== "model") return;
  V3.now.traverse((o) => { if (o.isMesh) { o.userData.own ??= o.material; o.material = V3.look === "full" ? o.userData.own : V3[V3.look]; } });
}

// What a model is made of: read by the loader that fits the file.
async function a3Read(url, ext) {
  const T = window.THREE, res = await fetch(url);
  if (!res.ok) throw new Error("gone");
  if (ext === ".obj") return new T.OBJLoader().parse(await res.text());
  const buf = await res.arrayBuffer();
  if (ext === ".fbx") return new T.FBXLoader().parse(buf, "");
  return (await new T.GLTFLoader().parseAsync(buf, "")).scene;
}
function a3Triangles(o) {
  let n = 0;
  o.traverse((x) => { if (x.isMesh) n += (x.geometry.index || x.geometry.attributes.position).count / 3 * (x.isInstancedMesh ? x.count : 1); });
  return Math.round(n);
}

async function a3ShowModel(m, url, run) {
  const T = window.THREE, o = await a3Read(url, m.ext || ".glb");
  if (run !== V3.run) return a3Free(o);
  const box = new T.Box3().setFromObject(o), radius = box.getBoundingSphere(new T.Sphere()).radius;
  if (!(radius > 0)) throw new Error("empty");
  const size = box.getSize(new T.Vector3()), w = new T.Group();
  o.position.sub(box.getCenter(new T.Vector3()));
  w.add(o);
  w.scale.setScalar(1.04 / radius);
  if (m.src === "ph") w.rotation.y = Math.PI; // (theirs face the other way)
  a3Put(w);
  a3Look();
  a3Fact("Triangles", a3Triangles(o).toLocaleString("en"));
  if (m.src !== "sk" && m.src !== "own") a3Fact("Real size", [size.x, size.y, size.z].map((v) => (v >= 1 ? v.toFixed(1) + " m" : v >= .01 ? Math.round(v * 100) + " cm" : Math.round(v * 1000) + " mm")).join(" × "));
}
function a3Dress() {
  const T = window.THREE, skin = V3.skin;
  if (!skin) return;
  const geo = { ball: () => new T.SphereGeometry(.76, 96, 64), cube: () => new T.RoundedBoxGeometry(1.15, 1.15, 1.15, 6, .04), floor: () => new T.PlaneGeometry(1.8, 1.8).rotateX(-Math.PI / 2) }[V3.shape]();
  for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap"]) if (skin[k]) skin[k].repeat.set(V3.shape === "ball" ? V3.tile * 2 : V3.tile, V3.tile);
  const o = new T.Mesh(geo, skin);
  if (V3.shape === "floor") o.position.y = -.1;
  if (V3.now && V3.now.geometry) V3.now.geometry.dispose();
  a3Put(o, true);
}
async function a3ShowTexture(m, files, run) {
  const T = window.THREE;
  let skin;
  if (m.folder) { // (the file you'd drag: a flat tile with the finished material on it)
    (await a3Read(files.main, ".glb")).traverse((x) => { if (x.isMesh) skin = x.material; });
    if (!skin) throw new Error("no material");
    skin.aoMap = null;
  } else {
    const pic = (url) => new T.TextureLoader().loadAsync(url).catch(() => null);
    const [map, normalMap, arm] = await Promise.all([pic(files.color), pic(files.normal), pic(files.arm)]);
    if (!map) throw new Error("no color");
    map.colorSpace = T.SRGBColorSpace;
    skin = new T.MeshStandardMaterial({ map, normalMap, roughnessMap: arm, metalnessMap: arm, metalness: arm ? 1 : 0, roughness: arm ? 1 : .8 });
  }
  if (run !== V3.run) return;
  for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap"]) if (skin[k]) { skin[k].wrapS = skin[k].wrapT = T.RepeatWrapping; skin[k].anisotropy = 8; }
  skin.side = T.DoubleSide;
  skin.envMapIntensity = .6;
  V3.skin = skin;
  a3Dress();
}

function a3Shade() { // a soft shadow for under the things that stand in a sky
  const T = window.THREE;
  if (!V3.shade) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, "rgba(0,0,0,.6)"); g.addColorStop(.55, "rgba(0,0,0,.3)"); g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    V3.shade = c;
  }
  return new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(V3.shade), transparent: true, depthWrite: false }));
}
async function a3Stand() {
  const T = window.THREE, run = V3.run, stand = V3.stand, w = new T.Group();
  if (stand === "balls") {
    for (const [look, x] of [[{ color: 0xffffff, metalness: 1, roughness: .02 }, -.62], [{ color: 0xb8b8b8, roughness: .9 }, .62]]) {
      const o = new T.Mesh(new T.SphereGeometry(.52, 64, 48), new T.MeshStandardMaterial(look)), under = a3Shade();
      o.position.x = under.position.x = x;
      under.position.y = -.52;
      under.scale.setScalar(1.5);
      w.add(o, under);
    }
  } else {
    const o = await a3Read("scene/a3-chair.glb", ".glb"), box = new T.Box3().setFromObject(o), z = box.getSize(new T.Vector3()), k = 1.5 / Math.max(z.x, z.y, z.z), under = a3Shade();
    o.scale.multiplyScalar(k);
    o.position.sub(box.getCenter(new T.Vector3())).multiplyScalar(k);
    under.scale.set(z.x * k * 1.5, 1, z.z * k * 1.5);
    under.position.y = -z.y * k / 2;
    w.rotation.y = Math.PI;
    w.add(o, under);
  }
  if (run === V3.run && stand === V3.stand) a3Put(w); else a3Free(w);
}
function a3Turn() { V3.s.environmentRotation.y = V3.s.backgroundRotation.y = V3.turn * Math.PI / 180; }
async function a3ShowSky(m, url, run) {
  const T = window.THREE, t = await new (m.folder && m.ext === ".exr" ? T.EXRLoader : T.HDRLoader)().loadAsync(url);
  if (run !== V3.run) return t.dispose();
  t.mapping = T.EquirectangularReflectionMapping;
  V3.sky = t;
  V3.s.environment = V3.skyEnv = V3.pm.fromEquirectangular(t).texture;
  V3.s.background = t;
  // How bright it is decides how much it's turned up: a night stays dark, but not black.
  const d = t.image.data, half = t.type === T.HalfFloatType, step = Math.max(4, Math.floor(d.length / 4 / 5000) * 4);
  let sum = 0, n = 0;
  for (let i = 0; i + 2 < d.length; i += step, n++) { const v = (j) => Math.min(8, half ? T.DataUtils.fromHalfFloat(d[i + j]) : d[i + j]); sum += .3 * v(0) + .6 * v(1) + .1 * v(2); }
  V3.s.environmentIntensity = V3.s.backgroundIntensity = Math.min(12, Math.max(.35, (.55 / Math.max(1e-4, sum / n)) ** .6)) * (m.sort === "Night" ? .3 : 1);
  V3.key.visible = false;
  a3Turn();
  await a3Stand();
}
function a3Reset() {
  a3Put(null);
  if (V3.skin) { for (const v of Object.values(V3.skin)) if (v && v.isTexture) v.dispose(); V3.skin.dispose(); V3.skin = null; }
  for (const k of ["sky", "skyEnv"]) if (V3[k]) { V3[k].dispose(); V3[k] = null; }
  if (!V3.s) return;
  Object.assign(V3.s, { environment: V3.room, background: null, environmentIntensity: 1, backgroundIntensity: 1 });
  V3.s.environmentRotation.y = 0;
  V3.key.visible = true;
  V3.key.intensity = A3.view && A3.view.kind === "texture" ? 1 : 1.6;
}

function a3BuildView() {
  const v = Object.assign(document.createElement("section"), { id: "a3View", className: "a3-view", hidden: true });
  v.setAttribute("role", "dialog");
  v.setAttribute("aria-labelledby", "a3Name");
  const b = (attr, text, on) => `<button type="button" ${attr} class="${on ? "on" : ""}">${text}</button>`;
  v.innerHTML = `<div class="a3-stage" id="a3Stage"><button type="button" class="a3-soft a3-back" id="a3Back">${a3Svg(A3_I.back)}Back</button>
      <div class="a3-hint" id="a3Hint"></div>
      <div class="a3-bar" id="a3Bar"><span data-for="model">${b('data-a3v-look="full"', "Full", 1)}${b('data-a3v-look="clay"', "Clay")}${b('data-a3v-look="wire"', "Wireframe")}</span>
        <span data-for="texture">${b('data-a3v-shape="ball"', "Ball", 1)}${b('data-a3v-shape="cube"', "Cube")}${b('data-a3v-shape="floor"', "Floor")}</span>
        <span data-for="sky">${b('data-a3v-stand="balls"', "Balls", 1)}${b('data-a3v-stand="chair"', "Chair")}</span><hr>
        <button type="button" id="a3Spin" title="Spin by itself">${a3Svg(A3_I.spin)}<em>Spin</em></button><button type="button" id="a3Bg" title="Change the background">${a3Svg(A3_I.bg)}<em>Background</em></button>
        <button type="button" id="a3Fit" title="Put it back">${a3Svg(A3_I.fit)}<em>Center</em></button></div></div>
    <div class="a3-info"><h2 id="a3Name"></h2><p id="a3By"></p><dl id="a3Facts"></dl><div class="a3-foot" id="a3Foot"></div></div>`;
  document.body.append(v);
  $("a3Back").addEventListener("click", a3Close);
  $("a3Bar").addEventListener("click", (e) => {
    for (const k of ["look", "shape", "stand"]) {
      const hit = e.target.closest(`[data-a3v-${k}]`);
      if (!hit || !V3.r) continue;
      V3[k] = hit.getAttribute(`data-a3v-${k}`);
      a3Marks();
      ({ look: a3Look, shape: a3Dress, stand: a3Stand })[k]();
    }
  });
  $("a3Spin").addEventListener("click", () => { if (V3.o) { V3.o.autoRotate = !V3.o.autoRotate; a3Marks(); } });
  $("a3Fit").addEventListener("click", () => V3.o && a3Center());
  $("a3Bg").addEventListener("click", () => {
    V3.bg = (V3.bg + 1) % 3;
    $("a3Stage").dataset.bg = V3.bg;
    if (V3.wire) V3.wire.color.set(V3.bg === 2 ? 0x222222 : 0xf1efe9);
  });
  v.addEventListener("click", a3ViewClick);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && A3.view && !e.defaultPrevented && !document.querySelector(".modal:not([hidden])")) { e.stopPropagation(); a3Close(); } });
}
function a3Marks() {
  for (const k of ["look", "shape", "stand"]) for (const x of document.querySelectorAll(`[data-a3v-${k}]`)) x.classList.toggle("on", x.getAttribute(`data-a3v-${k}`) === V3[k]);
  $("a3Spin").classList.toggle("on", !!V3.o && V3.o.autoRotate);
}
function a3Fact(name, value) {
  const dl = $("a3Facts"), had = [...dl.children].find((d) => d.firstElementChild.textContent === name);
  if (had) { had.lastElementChild.textContent = value; return; }
  dl.insertAdjacentHTML("beforeend", `<div><dt>${a3Esc(name)}</dt><dd>${a3Esc(value)}</dd></div>`);
}

async function a3Open(m) {
  if (!m) return;
  const have = m.folder ? m : a3Have(m.key);
  if (have) m = have; // (what's on your PC opens from there)
  if (!$("a3View")) a3BuildView();
  const run = ++V3.run, fresh = !A3.view;
  A3.view = m;
  A3.need = "";
  a3Reset();
  const embedWas = $("a3Stage").querySelector("iframe");
  if (embedWas) embedWas.remove();
  $("a3Stage").classList.remove("live");
  $("a3View").hidden = false;
  if (fresh) $("a3Back").focus({ preventScroll: true });
  $("a3Name").textContent = m.name;
  $("a3By").textContent = m.kind !== "model" || !m.by ? (m.src === "own" ? "From your PC" : `from ${A3_SITES[m.src]}`) : `by ${m.by}, ${A3_SITES[m.src]}`;
  a3Facts();
  a3Foot();
  $("a3Bar").hidden = $("a3Hint").hidden = false;
  for (const s of $("a3Bar").querySelectorAll("[data-for]")) s.hidden = s.dataset.for !== m.kind;
  $("a3Bg").hidden = m.kind === "sky";
  const hint = $("a3Hint");
  hint.style.opacity = 1;
  hint.textContent = "Loading...";
  try {
    let files = m.folder ? { main: `/a3-file/${m.id}/main` } : null;
    if (m.folder && m.kind === "sky" && m.src === "ph") { files.main = `/a3-look/${m.key}/main`; m = { ...m, ext: ".hdr" }; } // (a big one, shown smaller)
    if (!files) {
      const res = await api("/api/a3-look", { key: m.key });
      if (run !== V3.run) return;
      if (!res.ok) { hint.textContent = res.error; if (res.need) { A3.need = res.need; a3Foot(); } return; }
      Object.assign(m, res.item);
      m.sizes = res.sizes;
      m.embed = res.embed || "";
      files = res.files;
      a3Facts();
      a3Foot();
    }
    if (m.embed && !m.folder) {
      $("a3Bar").hidden = hint.hidden = true;
      const f = Object.assign(document.createElement("iframe"), { src: m.embed, title: m.name, allow: "autoplay; fullscreen", referrerPolicy: "no-referrer" });
      f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
      $("a3Stage").prepend(f);
      return;
    }
    if (m.ext === ".blend") { $("a3Bar").hidden = true; hint.textContent = "Blender files can't be shown here. Drag it into Blender."; return; }
    await a3Three();
    if (run !== V3.run) return;
    a3Reset();
    a3Size();
    a3Center();
    a3Marks();
    V3.r.setAnimationLoop(a3Tick);
    $("a3Stage").classList.add("live");
    if (m.kind === "sky") await a3ShowSky(m, files.main, run);
    else if (m.kind === "texture") await a3ShowTexture(m, files, run);
    else await a3ShowModel(m, files.main, run);
    if (run !== V3.run) return;
    hint.textContent = "Drag to turn, scroll to zoom, right-drag to move";
    if (m.folder && !m.thumb) a3Thumb(m);
  } catch (err) {
    if (run === V3.run) hint.textContent = V3.r || V3.ready ? "This one couldn't be opened here." : "The 3D viewer couldn't start on this PC.";
  }
}
function a3Thumb(m) { // your own model: a picture for its card
  a3Tick();
  const from = V3.r.domElement, c = document.createElement("canvas"), k = Math.max(480 / from.width, 430 / from.height);
  c.width = 480; c.height = 430;
  c.getContext("2d").drawImage(from, (480 - from.width * k) / 2, (430 - from.height * k) / 2, from.width * k, from.height * k);
  api("/api/a3-thumb", { id: m.id, image: c.toDataURL("image/png") }).then(a3LoadLib).catch(() => {});
}
function a3Close() {
  if (!A3.view) return;
  V3.run++;
  A3.view = null;
  if (V3.r) V3.r.setAnimationLoop(null);
  a3Reset();
  const f = $("a3Stage").querySelector("iframe");
  if (f) f.remove();
  $("a3View").hidden = true;
}

function a3Facts() {
  const m = A3.view, rows = [];
  if (m.kind === "model") { if (m.tri) rows.push(["Triangles", m.tri]); } else if (m.sort) rows.push(["Type", m.sort]);
  if (m.kind === "texture") rows.push(["Includes", "Color, bumps, shine"]);
  if (m.folder) rows.push(["File", `${m.ext.slice(1).toUpperCase()}, ${sizeText(m.bytes)}`]);
  if (m.license) rows.push(["License", m.license]);
  $("a3Facts").innerHTML = rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${a3Esc(b)}</dd></div>`).join("")
    + (m.kind === "texture" ? `<div><dt>Repeat</dt><dd><input type="range" id="a3Tile" min="1" max="6" value="${V3.tile}" aria-label="Repeat"></dd></div>`
      : m.kind === "sky" ? `<div><dt>Turn the sky</dt><dd><input type="range" id="a3Turn" min="0" max="360" value="${V3.turn}" aria-label="Turn the sky"></dd></div>` : "");
  if ($("a3Tile")) $("a3Tile").addEventListener("input", (e) => { V3.tile = +e.target.value; a3Dress(); });
  if ($("a3Turn")) $("a3Turn").addEventListener("input", (e) => { V3.turn = +e.target.value; if (V3.s) a3Turn(); });
}

function a3Foot() {
  const m = A3.view, foot = $("a3Foot");
  if (!m) return;
  const have = m.folder ? a3ById(m.id) || m : a3Have(m.key), job = A3.jobs[m.key];
  const drag = (attr) => `<div class="a3-soft a3-dragme" draggable="true" ${attr}>${a3Svg(A3_I.drag)}Drag to Blender or Unreal</div>`;
  const pick = (id, label, list, on) => `<label>${label}<select id="${id}" aria-label="${label}">${list.map((f) => `<option ${f === on ? "selected" : ""}>${a3Esc(f)}</option>`).join("")}</select></label>`;
  const places = A3.lib ? [...A3.lib.folders, A3_LOOSE] : [A3_LOOSE];
  const credit = m.src === "sk" || m.src === "tv" ? '<button type="button" class="link" data-a3v="credit">Copy credit</button>' : "";
  const site = m.page ? '<button type="button" class="link" data-a3v="page">Website</button>' : "";
  if (have) {
    foot.innerHTML = pick("a3To", "Folder", places, have.folder) + '<button type="button" class="a3-main" data-a3v="show">Show in folder</button>'
      + (a3Windows ? drag(`data-a3-id="${have.id}"`) : "") + `<div class="a3-links">${credit}${site}<button type="button" class="link" data-a3v="remove">Delete</button></div>`;
    $("a3To").addEventListener("change", (e) => a3Move(have.id, e.target.value));
    return;
  }
  const need = A3.need || (m.src === "sk" && A3.lib && !A3.lib.keys.sk ? "ask" : "");
  if (A3.need) { foot.innerHTML = a3KeyBox(A3.need); return; }
  foot.innerHTML = pick("a3To", "Save in", places, A3.saveTo || A3_LOOSE) + (m.sizes && m.sizes.length ? pick("a3Res", "Size", m.sizes, A3.size && m.sizes.includes(A3.size) ? A3.size : m.sizes.includes("2K") ? "2K" : m.sizes[0]) : "")
    + `<button type="button" class="a3-main" data-a3v="get" ${job ? "disabled" : ""}><i id="a3DlBar"></i><span>${job ? "Downloading..." : "Download"}</span></button>`
    + (a3Windows && !need ? drag(`data-a3-key="${a3Esc(m.key)}"`) : "") + `<div class="a3-links">${credit}${site}</div>`;
  $("a3To").addEventListener("change", (e) => a3SaveTo(e.target.value));
  if ($("a3Res")) $("a3Res").addEventListener("change", (e) => { A3.size = e.target.value; });
}

async function a3ViewClick(e) {
  const web = e.target.closest("[data-a3-web]");
  if (web) return api("/api/a3-web", { url: web.getAttribute("data-a3-web") });
  const b = e.target.closest("[data-a3v]"), m = A3.view;
  if (!b || !m) return;
  const have = m.folder ? a3ById(m.id) || m : a3Have(m.key), what = b.dataset.a3v;
  if (what === "get") {
    if (m.src === "sk" && A3.lib && !A3.lib.keys.sk) { A3.need = "sk"; return a3Foot(); }
    a3Get(m, $("a3Res") ? $("a3Res").value : "2K");
  } else if (what === "show") {
    const res = await api("/api/a3-show", { id: have.id }).catch(() => null);
    if (res && !res.ok) callToast(res.error);
  } else if (what === "page") api("/api/a3-web", { url: m.page });
  else if (what === "credit") {
    const text = `"${m.name}" by ${m.by || "Unknown"} (${m.page})${m.license ? `, ${m.license}` : ""}${m.licenseUrl ? ` (${m.licenseUrl})` : ""}`;
    navigator.clipboard.writeText(text).then(() => callToast("Copied. Paste it in your credits or video description."), () => callToast("Couldn't copy that."));
  } else if (what === "remove") recSure(b, "Sure?", async () => {
    const res = await api("/api/a3-remove", { id: have.id }).catch(() => ({ ok: false, error: "Couldn't delete it." }));
    if (!res.ok) return callToast(res.error);
    a3Close();
    await a3LoadLib();
    callToast("Moved to the Recycle Bin.");
  });
}

// ---------------------------------------------------------------- opening the page

function assets3dTabChanged(tab) {
  if (tab !== "assets3d") { if (A3.view) a3Close(); return; }
  if (!$("a3Tabs")) a3Build();
  a3Draw();
  a3LoadLib().then(() => { if (A3.tab !== "mine") a3Search(); });
}
if (!$("assets3dTab").hidden) assets3dTabChanged("assets3d");
