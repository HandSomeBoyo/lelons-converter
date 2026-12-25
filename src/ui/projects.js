// (Beta) Projects: edit videos together. One shared folder per video: the footage, every saved cut,
// notes at an exact second of a cut, and music and sounds from the Library. Only one person edits at a
// time: "Edit in Resolve" gets everything onto this PC and writes the cut's timeline for File > Import >
// Timeline; "Upload new cut" takes the timeline Resolve exports (File > Export > Timeline, FCPXML).
// The work is done by editprojects.py (/api/pj-*). Uses $ and api() from app.js, showTab() from images.js,
// avatarEl()/openLogin()/sfxUser() from sfx.js, timeAgo() from docs.js.

const PJ_KINDS = [
  { key: "video", name: "YouTube video" }, { key: "short", name: "Short" }, { key: "film", name: "Short film" },
  { key: "vlog", name: "Vlog" }, { key: "stream", name: "Stream highlights" }, { key: "other", name: "Something else" },
];
const PJ_STAGES = [
  { key: "footage", name: "Footage" }, { key: "rough", name: "Rough cut" }, { key: "fine", name: "Fine cut" },
  { key: "color", name: "Color" }, { key: "sound", name: "Sound" }, { key: "export", name: "Export" },
];
const PJ_ROLES = [
  { key: "editor", name: "Editor", about: "Edits in Resolve, adds footage and notes" },
  { key: "footage", name: "Footage", about: "Adds footage and notes" },
  { key: "notes", name: "Notes only", about: "Watches cuts and leaves notes" },
];
const PJ_FOLDERS = ["A-cam", "B-cam", "Audio", "Graphics"];
const pjKindName = (k) => (PJ_KINDS.find((x) => x.key === k) || PJ_KINDS[0]).name;
const pjStageName = (k) => k === "done" ? "Done" : (PJ_STAGES.find((x) => x.key === k) || PJ_STAGES[0]).name;
const pjRoleName = (k) => (PJ_ROLES.find((x) => x.key === k) || PJ_ROLES[0]).name;

const PJ_ICONS = {
  doc: '<path d="M4 7h16M4 12h10M4 17h13"/>',
  film: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M10.5 9.5v5l4-2.5z"/>',
  note: '<path d="M20 11.5a7.5 7.5 0 0 1-11.2 6.5L4 19.5l1.5-4.3A7.5 7.5 0 1 1 20 11.5z"/>',
  music: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  resolve: '<path d="M12 3.5 6.8 6.5v6L12 15.5l5.2-3v-6z"/><path d="M6.8 12.5 3.5 14.4v3.8L6.8 20l3.3-1.9"/><path d="M17.2 12.5l3.3 1.9v3.8L17.2 20l-3.3-1.9"/>',
  up: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  down: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>',
  pen: '<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5z"/><path d="M13.5 7l3 3"/>',
  box: '<rect x="4.5" y="5.5" width="15" height="13" rx="2"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
};
function pjIcon(name, cls = "pj-icon") {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PJ_ICONS[name] || ""}</svg>`;
}
function pjEl(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined && text !== null) el.textContent = text;
  if (tag === "button") el.type = "button";
  return el;
}
function pjButton(label, cls, onClick, icon) {
  const b = pjEl("button", cls);
  b.innerHTML = icon ? pjIcon(icon) : "";
  b.append(document.createTextNode(label));
  if (onClick) b.addEventListener("click", onClick);
  return b;
}
function pjSize(bytes) {
  if (!bytes) return "0 MB";
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1) + " GB";
  return Math.max(1, Math.round(bytes / 1e6)) + " MB";
}
function pjClock(seconds) {
  seconds = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
}
const pjAgo = (when) => typeof timeAgo === "function" ? timeAgo(when) : "";
const pjStem = (name) => String(name || "").replace(/\.[A-Za-z0-9]{1,8}$/, "");
function pjFace(person, cls = "") {
  const el = typeof avatarEl === "function" ? avatarEl(person.avatarUrl || "", person.username || "?", "pj-av " + cls)
    : pjEl("span", "pj-av " + cls, (person.username || "?")[0].toUpperCase());
  el.title = person.username || "";
  return el;
}
function pjFileUrl(store, path) {
  return store && path ? store.base + path.split("/").map(encodeURIComponent).join("/") + "?Authorization=" + encodeURIComponent(store.auth) : "";
}
function pjStill(store, thumb, icon = "film") {
  const box = pjEl("div", "pj-still");
  if (thumb && (store || thumb.startsWith("data:image/"))) {
    const img = pjEl("img");
    img.alt = "";
    img.loading = "lazy";
    img.onerror = () => { img.remove(); box.insertAdjacentHTML("afterbegin", pjIcon(icon, "")); };
    img.src = thumb.startsWith("data:image/") ? thumb : pjFileUrl(store, thumb);  // (2.41.0: a small picture kept in the list)
    box.append(img);
  } else {
    box.innerHTML = pjIcon(icon, "");
  }
  return box;
}
const pjLoggedIn = () => typeof sfxUser === "function" && !!sfxUser();
const pjMe = () => (pjLoggedIn() && sfxUser().username) || "";

// What happened, in words ("Kim added 6 clips to A-cam").
function pjEventText(e) {
  const who = e.by === pjMe() ? "You" : (e.by || "Someone");
  switch (e.kind) {
    case "made": return `${who} made the project`;
    case "joined": return `${who} joined`;
    case "files": {
      const [n, ...rest] = String(e.detail || "").split(" ");
      return `${who} added ${n === "1" ? "a clip" : n + " clips"} to ${rest.join(" ") || "Footage"}`;
    }
    case "sound": return `${who} added "${e.detail}" from the Library`;
    case "editing": return `${who} started editing`;
    case "stopped": return `${who} stopped editing`;
    case "cut": return `${who} uploaded ${e.detail}`;
    case "note": return `${who} left a note: "${e.detail}"`;
    case "stage": return `${who} moved it to ${pjStageName(e.detail)}`;
    case "ask": return `${who} asked ${e.detail === pjMe() ? "you" : e.detail} for a turn`;
    case "shot": return `${who} added "${e.detail}" to the shot list`;
    case "shot_done": return `${who} got the shot "${e.detail}"`;
    default: return who;
  }
}

// ---- the dialog (one, filled in for each use)

let pjModalGo = null;
function pjDialog({ title, sub = "", body = null, go = "OK", cancel = "Cancel", onGo = null, wide = false }) {
  $("pjModalHeading").textContent = title;
  $("pjModalSub").textContent = sub;
  $("pjModalSub").hidden = !sub;
  $("pjModalBody").replaceChildren(...(body ? [body] : []));
  $("pjModalNote").textContent = "";
  $("pjModalGo").textContent = go;
  $("pjModalGo").hidden = !onGo;
  $("pjModalGo").disabled = false;
  $("pjModalCancel").textContent = cancel;
  $("pjModal").querySelector(".dialog").classList.toggle("pj-wide", wide);
  pjModalGo = onGo;
  $("pjModal").hidden = false;
  const first = $("pjModalBody").querySelector("input:not([type=checkbox])");
  if (first) setTimeout(() => first.focus(), 30);
}
let pjAskDone = null;
const pjCloseDialog = () => {
  $("pjModal").hidden = true;
  pjModalGo = null;
  if (pjAskDone) { const done = pjAskDone; pjAskDone = null; done(false); }
};
// (3.25) a yes/no question in VaultHub's own box (not the plain Windows one): resolves true on the go button
function pjAsk(title, sub, go = "OK") {
  return new Promise((resolve) => {
    pjDialog({ title, sub, go, onGo: async () => { pjAskDone = null; resolve(true); return true; } });
    pjAskDone = resolve;
  });
}
// (3.25) something went wrong: a small note in the corner (not the plain Windows box)
const pjOops = (text) => pjToast("That didn't work", text || "Try again.");
const pjDialogNote = (text) => { $("pjModalNote").textContent = text || ""; };
$("pjModalGo").addEventListener("click", async () => {
  if (!pjModalGo) return pjCloseDialog();
  $("pjModalGo").disabled = true;
  let close = false;
  try { close = await pjModalGo(); } catch { pjDialogNote("That didn't work. Try again."); }
  $("pjModalGo").disabled = false;
  if (close) pjCloseDialog();
});
$("pjModalCancel").addEventListener("click", pjCloseDialog);
$("pjModal").addEventListener("click", (e) => { if (e.target === $("pjModal")) pjCloseDialog(); });
$("pjModalBody").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("input:not([type=checkbox])") && pjModalGo) { e.preventDefault(); $("pjModalGo").click(); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("pjModal").hidden) pjCloseDialog(); });

function pjField(label, input) {
  const wrap = pjEl("label", "fx-field");
  wrap.append(pjEl("span", "", label));
  if (input.tagName === "INPUT") {
    const box = pjEl("span", "input");
    box.append(input);
    wrap.append(box);
  } else wrap.append(input);
  return wrap;
}

// ---- the list of projects

let pjData = null, pjFilter = "all", pjOpen = null, pjView = "watch", pjBinFolder = "", pjCutId = "";

async function loadPj() {
  const res = await api("/api/pj-list", {}).catch(() => ({ ok: false, error: "Couldn't load the projects." }));
  if (res.loggedOut && typeof sfxLoggedOut === "function") sfxLoggedOut();
  if (!res.ok) {
    $("pjStatus").textContent = res.error;
    $("pjStatus").hidden = false;
    return;
  }
  $("pjStatus").hidden = true;
  // (3.25) the 12 s look-again: nothing changed, nothing is drawn again (no flicker, hover and scroll stay)
  const same = pjData && JSON.stringify(pjData) === JSON.stringify(res);
  pjData = res;
  if (same) return;
  pjBadge();
  renderPjHome();
}

function pjBadge() {
  const n = pjData ? pjData.invites.length : 0;
  $("projectsTabBadge").textContent = n || "";
  $("projectsTabBadge").hidden = !n;
}

function renderPjHome() {
  const loggedIn = pjLoggedIn();
  $("pjOut").hidden = loggedIn;
  const ready = !!(pjData && pjData.ready);
  $("pjNew").hidden = !loggedIn || !ready;
  $("pjBar").hidden = !loggedIn || !pjData || !pjData.projects.length;
  if (!loggedIn || !pjData) {
    $("pjInvites").replaceChildren();
    $("pjGrid").replaceChildren();
    return;
  }
  $("pjInvites").replaceChildren(...pjData.invites.map((inv) => {
    const row = pjEl("div", "pj-card pj-invite");
    const text = pjEl("div");
    text.append(pjEl("b", "", inv.from), document.createTextNode(" invited you to "), pjEl("b", "", inv.name),
      document.createTextNode(" as "), pjEl("span", "pj-role y", pjRoleName(inv.role)));
    const answer = async (join) => {
      const res = await api("/api/pj-answer", { project: inv.id, join }).catch(() => ({ ok: false, error: "That didn't work." }));
      if (!res.ok) return pjOops(res.error);
      await loadPj();
      if (join) openPj(inv.id);
    };
    row.append(pjFace({ username: inv.from, avatarUrl: inv.avatarUrl }, "big"), text,
      pjButton("Not now", "ghost-button", () => answer(false)), pjButton("Join", "small-button", () => answer(true)));
    return row;
  }));
  document.querySelectorAll("#pjFilter button").forEach((b) => b.classList.toggle("on", b.dataset.f === pjFilter));
  const shown = pjData.projects.filter((p) => pjFilter === "mine" ? p.mine : pjFilter === "shared" ? !p.mine
    : pjFilter === "done" ? p.stage === "done" : true);
  const tiles = shown.map((p) => pjTile(p));
  if (ready && pjFilter === "all") {
    const add = pjEl("button", "pj-tile pj-add-tile");
    add.innerHTML = `<div>${pjIcon("plus", "pj-icon")}<b>New project</b><span class="pj-small">Start a folder for a video</span></div>`;
    add.addEventListener("click", pjNewProject);
    tiles.push(add);
  }
  if (!tiles.length) tiles.push(pjEl("p", "pj-empty", pjData.projects.length ? "Nothing here." : ""));
  if (pjDrawnFilter === pjFilter && $("pjGrid").childElementCount) pjGlide($("pjGrid"), () => $("pjGrid").replaceChildren(...tiles));
  else $("pjGrid").replaceChildren(...tiles);
  pjSegPill();
  // (3.22) a new filter (or the first list): the rows rise in one after another (not on the quiet reload every 12 s)
  if (pjDrawnFilter !== null && pjDrawnFilter !== pjFilter && window.VHM) VHM.stagger(tiles, { y: 8, step: 34, max: 12 });
  pjDrawnFilter = pjFilter;
}

let pjDrawnFilter = null;
// The filter's highlight slides to the picked button.
function pjSegPill() {
  const seg = $("pjFilter"), on = seg.querySelector("button.on"), pill = seg.querySelector(".pj-seg-pill");
  if (!pill || !on || !on.offsetWidth) return;
  const first = !pill.style.width;
  if (first) pill.style.transition = "none";
  pill.style.width = on.offsetWidth + "px";
  pill.style.transform = `translateX(${on.offsetLeft}px)`;
  if (first) { void pill.offsetWidth; pill.style.transition = ""; }
}
window.addEventListener("resize", () => { if (!$("projectsTab").hidden) pjSegPill(); });

function pjTile(p) {
  const tile = pjEl("button", "pj-tile");
  tile.dataset.k = "p:" + p.id;
  const still = pjStill(pjData.store, p.cover);
  const title = pjEl("div");
  const bits = [pjKindName(p.kind)];
  if (p.seconds) bits.push(pjClock(p.seconds));
  bits.push(p.people.filter((x) => x.joined).length === 1 ? "Just you" : p.people.filter((x) => x.joined).length + " people");
  title.append(pjEl("b", "t", p.name), pjEl("div", "pj-muted pj-small", bits.join(" · ")));
  // (3.22) where it is: one step per stage, the ones done filled in
  const step = p.stage === "done" ? PJ_STAGES.length : PJ_STAGES.findIndex((s) => s.key === p.stage) + 1;
  const bar = pjEl("div", "pj-steps" + (p.stage === "done" ? " done" : ""));
  const dots = pjEl("div", "pj-step-dots");
  dots.title = p.stage === "done" ? "Done" : `${pjStageName(p.stage)}: step ${step} of ${PJ_STAGES.length}`;
  PJ_STAGES.forEach((s, i) => dots.append(pjEl("i", i < step ? "on" : "")));
  bar.append(pjEl("span", "pj-step-name", pjStageName(p.stage)), pjEl("span", "pj-step-of", p.stage === "done" ? "" : `${step}/${PJ_STAGES.length}`), dots);
  const row = pjEl("div", "pj-row");
  const faces = pjEl("div", "pj-avs");
  faces.append(...p.people.filter((x) => x.joined).slice(0, 5).map((x) => pjFace(x)));
  const last = p.editor ? `${p.editor === pjMe() ? "You're" : p.editor + " is"} editing now` : p.last ? pjEventText(p.last) : "";
  row.append(faces, pjEl("span", "pj-muted pj-small", last));
  tile.append(still, title, bar, row);
  tile.addEventListener("click", () => openPj(p.id));
  return tile;
}

$("pjFilter").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  pjFilter = b.dataset.f;
  renderPjHome();
});
$("pjNew").addEventListener("click", () => pjNewProject());
$("pjLogin").addEventListener("click", () => openLogin("login"));
function pjNewProject() {
  const body = pjEl("div");
  const name = pjEl("input");
  Object.assign(name, { maxLength: 80, placeholder: "Night Shift", autocomplete: "off" });
  let kind = "video";
  const kinds = pjEl("div", "pj-kinds");
  for (const k of PJ_KINDS) {
    const b = pjEl("button", k.key === kind ? "on" : "", k.name);
    b.addEventListener("click", () => { kind = k.key; kinds.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); });
    kinds.append(b);
  }
  const about = pjEl("textarea");
  Object.assign(about, { maxLength: 600, placeholder: "What's it about? Anything the crew should know." });
  const kindField = pjEl("div", "fx-field");
  kindField.append(pjEl("span", "", "What is it?"), kinds);
  body.append(pjField("Name", name), kindField, pjField("About it (optional)", about));
  body.className = "pj-modal-body";
  pjDialog({
    title: "New project", sub: "A shared folder for one video. You invite your crew next.", body, go: "Make the project",
    onGo: async () => {
      if (!name.value.trim()) { pjDialogNote("Give it a name."); return false; }
      const res = await api("/api/pj-create", { name: name.value, kind, about: about.value }).catch(() => ({ ok: false, error: "That didn't work." }));
      if (!res.ok) { pjDialogNote(res.error); return false; }
      await loadPj();
      openPj(res.id);
      return true;
    },
  });
}

// ---- one project

let pjRedraw = false;  // (3.25) something was changed on screen first: draw again even if the reload looks the same
async function openPj(id, quiet = false) {
  const res = await api("/api/pj-open", { project: id }).catch(() => ({ ok: false, error: "Couldn't open the project." }));
  if (!res.ok) {
    if (!quiet) pjOops(res.error);
    if (!quiet) closePj();
    return;
  }
  const changed = !pjOpen || pjOpen.project.id !== id;
  // (3.25) the 12 s look-again: nothing changed, so the page stays as it is (a playing cut keeps playing)
  if (!changed && quiet && !pjRedraw && JSON.stringify(pjOpen) === JSON.stringify(res)) return;
  pjRedraw = false;
  pjOpen = res;
  if (changed) {
    pjView = "watch";
    pjBinFolder = "";
    pjCutId = res.cuts[0] ? res.cuts[0].id : "";
  }
  if (pjCutId && !res.cuts.some((c) => c.id === pjCutId)) pjCutId = res.cuts[0] ? res.cuts[0].id : "";
  $("pjHome").hidden = true;
  $("pjPage").hidden = false;
  renderPj();
}

function closePj() {
  pjOpen = null;
  pjStopVideo();
  $("pjPage").hidden = true;
  $("pjPage").replaceChildren();
  $("pjHome").hidden = false;
  loadPj();
}

const pjCanEdit = () => pjOpen && pjOpen.role === "editor";
const pjCanAdd = () => pjOpen && pjOpen.role !== "notes";
const pjIsOwner = () => pjOpen && pjOpen.project.mine;
const pjFootage = () => pjOpen.files.filter((f) => f.kind === "footage");
const pjSoundsIn = () => pjOpen.files.filter((f) => f.kind === "sound");

function pjStopVideo() {
  const v = $("pjPage").querySelector("video");
  if (v) v.pause();
}

function renderPj() {
  if (!pjOpen) return;
  const keepScroll = $("pjPage").querySelector(".pj-notes") ? $("pjPage").querySelector(".pj-notes").scrollTop : 0;
  const video = $("pjPage").querySelector("video");
  // (3.25) the cut on screen stays the same element (it keeps playing, the drawing stays): everything
  // around it is drawn again and glides to its new place.
  const keepPlayer = video && pjView === "watch" && video.dataset.cut === pjCutId ? video.closest(".pj-player") : null;
  const oldSide = keepPlayer ? $("pjPage").querySelector(".pj-notes-side") : null;
  const typing = oldSide && document.activeElement && oldSide.contains(document.activeElement) && document.activeElement.tagName === "INPUT";
  if (!keepPlayer) { pjStopVideo(); pjInkReset(); }
  const p = pjOpen.project;
  const page = $("pjPage");
  const fromView = page.dataset.view || "", same = fromView === pjView && page.dataset.project === p.id;
  const crumbs = pjEl("div", "pj-crumbs");
  crumbs.append(pjButton("Projects", "", closePj), pjEl("span", "", "›"), pjEl("b", "", p.name));

  const head = pjEl("div", "pj-head");
  const cover = pjStill(pjOpen.store, p.cover);
  const main = pjEl("div", "pj-head-main");
  const row = pjEl("div", "pj-head-row");
  const buttons = pjEl("div", "pj-buttons");
  if (pjCanEdit()) {
    if (p.editor === pjMe()) buttons.append(pjButton("Upload new cut", "convert small-button", pjUploadCut, "up"));
    else if (!p.editor) buttons.append(pjButton("Edit in Resolve", "convert small-button", () => pjYourTurn(), "resolve"));
  }
  buttons.append(pjButton("", "ghost-button pj-more", pjMenu, "more"));
  buttons.lastChild.title = "More";
  row.append(pjEl("h1", "", p.name), buttons);  // (3.25) the stage shows once, in the steps under it
  const footage = pjFootage();
  const meta = [pjKindName(p.kind)];
  if (pjOpen.cuts[0]) meta.push(`Latest: Cut ${pjOpen.cuts[0].n}${pjOpen.cuts[0].seconds ? " (" + pjClock(pjOpen.cuts[0].seconds) + ")" : ""}`);
  meta.push(`${footage.length} clip${footage.length === 1 ? "" : "s"}, ${pjSize(footage.reduce((a, f) => a + f.size, 0))}`);
  const steps = pjEl("div", "pj-steps");
  const at = p.stage === "done" ? PJ_STAGES.length : PJ_STAGES.findIndex((s) => s.key === p.stage);
  PJ_STAGES.forEach((s, i) => {
    const b = pjEl("button", i < at ? "done" : i === at ? "now" : "", s.name);
    b.disabled = !pjCanEdit();
    if (pjCanEdit()) b.title = "Move the project to " + s.name;
    b.addEventListener("click", () => pjSetStage(i === at && i === PJ_STAGES.length - 1 ? "done" : s.key));
    steps.append(b);
  });
  const metaLine = pjEl("div", "pj-head-meta", meta.join(" · "));
  if (pjOpen.files.some((f) => f.p2p) || !pjOpen.files.some((f) => f.kind === "footage")) {
    metaLine.append(pjEl("span", "pj-p2p", " · ● Shared PC-to-PC, no size limit"));
    metaLine.lastChild.title = "Footage goes straight from PC to PC. Nothing is stored online.";
  }
  main.append(row, metaLine);
  if (p.about) main.append(pjEl("div", "pj-head-meta", p.about));
  main.append(steps);
  head.append(cover, main);

  const parts = [crumbs, head];
  if (p.editor) parts.push(pjLockBar());
  const tabs = pjEl("div", "pj-subtabs");
  const openNotes = pjOpen.notes.filter((n) => !n.done).length;
  const openShots = (pjOpen.shots || []).filter((t) => !t.done).length;
  // (3.25) three tabs: watch the cut + notes (with everything else below it), footage + shot list, music
  for (const [key, label, count] of [["watch", "Watch & notes", openNotes], ["footage", "Footage & shots", footage.length + openShots],
    ["sounds", "Music & sounds", pjSoundsIn().length]]) {
    const b = pjEl("button", key === pjView ? "on" : "", label);
    if (count) b.append(pjEl("em", "", count));
    b.dataset.v = key;
    b.addEventListener("click", () => { if (pjView !== key) { pjView = key; renderPj(); } });
    tabs.append(b);
  }
  tabs.append(pjEl("span", "pj-tab-line"));
  parts.push(tabs);
  const view = pjEl("div", "pj-view");
  ({ watch: pjWatchView, footage: pjFootageAndShots, sounds: pjSoundsView })[pjView](view);
  parts.push(view);
  if (keepPlayer) {
    const fresh = view.querySelector(".pj-player");
    if (fresh) fresh.replaceWith(keepPlayer);
    const freshSide = view.querySelector(".pj-notes-side");
    if (freshSide && oldSide) freshSide.replaceWith(oldSide);
  }
  const draw = () => {
    page.replaceChildren(...parts);
    page.dataset.view = pjView;
    page.dataset.project = p.id;
    if (pjView === "watch") pjDrawNotesSide(typing);
  };
  if (same) pjGlide(page, draw);
  else draw();
  pjTabLine(tabs, same ? null : fromView);
  if (!same && window.VHM) {
    if (!fromView || page.dataset.opened !== p.id) VHM.stagger(parts, { y: 12, step: 45 });  // (a project just opened)
    else {
      const order = ["watch", "footage", "sounds"];
      VHM.swap(view, () => {}, { dir: order.indexOf(pjView) > order.indexOf(fromView) ? 1 : -1, dist: 22, dur: 380 });
      VHM.stagger(view.querySelectorAll("[data-k]"), { y: 8, step: 22, max: 14, delay: 60 });
    }
  }
  page.dataset.opened = p.id;
  const notes = page.querySelector(".pj-notes");
  if (notes) notes.scrollTop = keepScroll;
}

// (3.25) the line under the tabs slides to the picked tab.
let pjTabWas = null;
function pjTabLine(tabs, fromView) {
  const line = tabs.querySelector(".pj-tab-line"), on = tabs.querySelector("button.on");
  if (!line || !on) return;
  const to = { l: on.offsetLeft, w: on.offsetWidth };
  line.style.transform = `translateX(${to.l}px)`;
  line.style.width = to.w + "px";
  if (fromView && pjTabWas && window.VHM && !VHM.calm()) {
    line.animate([{ transform: `translateX(${pjTabWas.l}px)`, width: pjTabWas.w + "px" }, { transform: `translateX(${to.l}px)`, width: to.w + "px" }],
      { duration: 420, easing: VHM.SHEET });
  }
  pjTabWas = to;
}

// (3.25) Smooth changes: before the page is drawn again, look where every row (data-k) is; after, the rows
// that stayed glide from their old spot, new ones rise in, and ones that went fade out where they were.
function pjGlide(root, change) {
  if (!window.VHM || VHM.calm()) return change();
  const old = new Map();
  root.querySelectorAll("[data-k]").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width && r.bottom > -200 && r.top < innerHeight + 200) old.set(el.dataset.k, { el, r });
  });
  change();
  const seen = new Set();
  root.querySelectorAll("[data-k]").forEach((el) => {
    const k = el.dataset.k, o = old.get(k);
    seen.add(k);
    const n = el.getBoundingClientRect();
    if (!o) {
      if (n.bottom > 0 && n.top < innerHeight) el.animate([{ opacity: 0, transform: "translateY(8px) scale(.985)" }, { opacity: 1, transform: "none" }],
        { duration: 420, easing: VHM.EASE, fill: "backwards" });
      return;
    }
    const dx = o.r.left - n.left, dy = o.r.top - n.top;
    if (Math.abs(dx) > .5 || Math.abs(dy) > .5) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 460, easing: VHM.SHEET });
  });
  const host = $("projectsTab");
  for (const [k, { el, r }] of old) {
    if (seen.has(k) || el.isConnected || el._ghost) continue;
    el._ghost = true;
    const ghost = el.cloneNode(true);
    Object.assign(ghost.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px",
      margin: 0, pointerEvents: "none", zIndex: 5 });
    host.append(ghost);
    const g = ghost.getBoundingClientRect();  // (the page's animation can hold it to the page, not the window)
    ghost.style.left = 2 * r.left - g.left + "px";
    ghost.style.top = 2 * r.top - g.top + "px";
    ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.96)" }], { duration: 260, easing: VHM.EASE, fill: "forwards" })
      .finished.then(() => ghost.remove(), () => ghost.remove());
  }
}

function pjLockBar() {
  const p = pjOpen.project;
  const bar = pjEl("div", "pj-card pj-lockbar");
  const icon = pjEl("span", "pj-lockicon");
  icon.innerHTML = pjIcon("lock");
  const text = pjEl("div");
  const since = pjOpen.editingSince ? new Date(pjOpen.editingSince * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  if (p.editor === pjMe()) {
    text.append(pjEl("b", "", "You're editing"),
      pjEl("span", "pj-muted pj-small", `Since ${since}. When you're done, export the timeline from Resolve and upload it as the new cut. Nobody else can edit until then.`));
    bar.append(icon, text, pjButton("Stop editing", "ghost-button", pjStopEditing), pjButton("Upload new cut", "small-button", pjUploadCut));
  } else {
    const person = p.people.find((x) => x.username === p.editor) || { username: p.editor };
    text.append(pjEl("b", "", `${p.editor} is editing right now`),
      pjEl("span", "pj-muted pj-small", `Since ${since}. You'll get the new cut when ${p.editor} is done, so two people never edit the same timeline at once.`));
    bar.append(icon, pjFace(person, "big"), text);
    if (pjIsOwner()) bar.append(pjButton("Take over", "ghost-button", () => pjYourTurn(true)));
    bar.append(pjButton("Ask for a turn", "ghost-button", async (e) => {
      const res = await api("/api/pj-ask_turn", { project: p.id }).catch(() => ({ ok: false }));
      e.target.textContent = res.ok ? "Asked" : "Try again";
      e.target.disabled = !!res.ok;
    }));
  }
  return bar;
}

function pjFold(icon, title, from, action) {
  const card = pjEl("div", "pj-card pj-fold");
  const head = pjEl("div", "pj-fh");
  const ic = pjEl("span", "pj-ic");
  ic.innerHTML = pjIcon(icon);
  const text = pjEl("div");
  text.append(pjEl("b", "n", title), pjEl("span", "from", from));
  head.append(ic, text);
  if (action) head.append(action);
  card.append(head);
  return card;
}

// (3.25) "Watch & notes" is one scroll: the latest cut big on top with its notes beside it, then every
// cut, then footage, music and the crew.
function pjWatchView(view) {
  if (pjOpen.cuts.length) {
    pjNotesView(view);
    const cuts = pjEl("div", "pj-sec-block");
    pjCutsView(cuts);
    view.append(cuts);
  } else {
    const first = pjEl("div", "pj-card pj-firstcut");
    const ic = pjEl("span", "pj-ic");
    ic.innerHTML = pjIcon("film");
    const text = pjEl("div");
    text.append(pjEl("b", "", "No cut yet"), pjEl("span", "pj-muted pj-small", pjCanEdit()
      ? "Press Edit in Resolve: you get a timeline with all the footage to start from. Upload it when you're done and everyone can watch it here."
      : "The editors upload one when they're done. Then you can watch it here and leave notes."));
    first.append(ic, text);
    if (pjCanEdit() && !pjOpen.project.editor) first.append(pjButton("Edit in Resolve", "convert small-button", () => pjYourTurn(), "resolve"));
    view.append(first);
  }
  const two = pjEl("div", "pj-two pj-sec-block");
  const folders = pjEl("div", "pj-folders");
  const footage = pjFootage();
  const here = footage.filter((f) => f.here).length;
  const newest = [...footage].sort((a, b) => b.created - a.created);
  const f1 = pjFold("film", "Footage", footage.length ? `${footage.length} clips · ${here === footage.length ? "all on your PC" : here + " on your PC"}` : "Nothing yet",
    pjButton(footage.length ? "See all" : "Add", "link pj-small", () => { pjView = "footage"; renderPj(); }));
  const mini = pjEl("div", "pj-mini");
  mini.append(...newest.slice(0, 4).map((f) => pjStill(pjOpen.store, f.thumb)));
  if (footage.length) f1.append(mini);
  else f1.append(pjEl("p", "pj-help", pjCanAdd() ? "Drop everyone's clips here. They go straight to each friend's PC by themselves." : "The crew hasn't added footage yet."));

  const sounds = pjSoundsIn();
  const f4 = pjFold("music", "Music & sounds", "From the Library · comes along with the footage",
    sounds.length ? pjButton("See all", "link pj-small", () => { pjView = "sounds"; renderPj(); }) : pjCanAdd() ? pjButton("Add", "link pj-small", pjAddSound) : null);
  const sl = pjEl("ul", "pj-list");
  sl.append(...sounds.slice(0, 4).map((s) => { const li = pjEl("li"); li.append(pjEl("span", "tx", pjStem(s.name))); return li; }));
  if (sounds.length) f4.append(sl);
  else f4.append(pjEl("p", "pj-help", "Pick songs and sound effects from the Library. Everyone gets the same files."));
  folders.append(f1, f4);

  const side = pjEl("div");
  side.append(pjCrewBox(), pjNewsBox());
  two.append(folders, side);
  view.append(two);
}

function pjFootageAndShots(view) {
  pjFootageView(view);
  const shots = pjEl("div", "pj-sec-block");
  pjShotsView(shots);
  view.append(shots);
}

function pjCrewBox() {
  const p = pjOpen.project;
  const box = pjEl("div", "pj-card pj-side");
  const head = pjEl("div", "pj-hrow");
  head.append(pjEl("h3", "", "Crew"), pjEl("span", "spacer"));
  if (pjIsOwner()) head.append(pjButton("Invite", "link pj-small", pjInvite));
  box.append(head);
  for (const person of p.people) {
    const row = pjEl("div", "pj-person");
    row.dataset.k = "u:" + person.username;
    const text = pjEl("div");
    const state = !person.joined ? "Invited" : p.editor === person.username ? "Editing now" : person.here ? "Here now" : person.owner ? "Owner" : "";
    text.append(pjEl("b", "", person.username), pjEl("span", "pj-muted pj-small", state));
    row.append(pjFace(person, "big"), text);
    if (pjIsOwner() && !person.owner) {
      const pick = pjEl("select");
      for (const r of PJ_ROLES) { const o = pjEl("option", "", r.name); o.value = r.key; pick.append(o); }
      pick.value = person.role;
      pick.title = "What they can do";
      pick.addEventListener("change", async () => {
        const res = await api("/api/pj-role", { project: p.id, username: person.username, role: pick.value }).catch(() => ({ ok: false }));
        if (!res.ok) pjOops(res.error || "Couldn't change it.");
        openPj(p.id, true);
      });
      const x = pjButton("", "pj-x", (e) => recSure(e.currentTarget, `Click again to take ${person.username} out`, async () => {
        await api("/api/pj-remove", { project: p.id, username: person.username }).catch(() => null);
        openPj(p.id, true);
      }), "x");
      x.title = "Take out of the project";
      row.append(pick, x);
    } else {
      row.append(pjEl("span", "pj-role" + (person.role === "editor" ? " y" : ""), pjRoleName(person.role)));
    }
    box.append(row);
  }
  return box;
}

function pjNewsBox() {
  const box = pjEl("div", "pj-card pj-side");
  box.append(pjEl("h3", "", "What's new"));
  for (const e of pjOpen.events.slice(0, 8)) {
    const row = pjEl("div", "pj-act");
    row.dataset.k = `e:${e.at}:${e.by}:${e.kind}`;
    const text = pjEl("div", "", pjEventText(e));
    text.append(pjEl("small", "", pjAgo(e.at)));
    row.append(pjFace({ username: e.by || "?" }, "tiny"), text);
    box.append(row);
  }
  return box;
}

async function pjSetStage(stage) {
  if (!pjCanEdit()) return;
  const res = await api("/api/pj-edit", { project: pjOpen.project.id, stage }).catch(() => ({ ok: false }));
  if (!res.ok) return pjOops(res.error || "Couldn't change it.");
  openPj(pjOpen.project.id, true);
}

function pjMenu(e) {
  const p = pjOpen.project;
  const menu = pjEl("div", "lib-menu pj-menu");
  const add = (label, fn) => { const b = pjEl("button", "", label); b.addEventListener("click", () => { menu.remove(); fn(); }); menu.append(b); };
  if (pjIsOwner()) add("Invite people", pjInvite);
  if (pjCanEdit()) add("Rename or change it", pjRename);
  add("Open the folder on this PC", () => api("/api/pj-show", { path: pjOpen.folder }));
  if (pjFootage().some((f) => !f.here) || pjSoundsIn().some((f) => !f.here)) add("Get everything now", pjGetAll);
  add("Sharing settings", () => psSettings());
  if (pjIsOwner()) add("Delete the project", async () => {
    if (!(await pjAsk(`Delete "${p.name}"?`, "It goes for everyone, with all its footage and cuts. This can't be undone. The files on your PC stay.", "Delete"))) return;
    const res = await api("/api/pj-delete", { project: p.id }).catch(() => ({ ok: false, error: "Couldn't delete it." }));
    if (!res.ok) return pjOops(res.error);
    closePj();
  });
  else add("Leave the project", async () => {
    if (!(await pjAsk(`Leave "${p.name}"?`, "The files on your PC stay.", "Leave"))) return;
    const res = await api("/api/pj-leave", { project: p.id }).catch(() => ({ ok: false, error: "Couldn't leave." }));
    if (!res.ok) return pjOops(res.error);
    closePj();
  });
  const r = e.currentTarget.getBoundingClientRect();
  Object.assign(menu.style, { position: "fixed", top: r.bottom + 6 + "px", right: Math.max(8, innerWidth - r.right) + "px", zIndex: 60 });
  document.body.append(menu);
  setTimeout(() => document.addEventListener("pointerdown", function away(ev) {
    if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("pointerdown", away); }
  }), 0);
}

function pjRename() {
  const p = pjOpen.project;
  const body = pjEl("div", "pj-modal-body");
  const name = pjEl("input");
  Object.assign(name, { maxLength: 80, value: p.name });
  const about = pjEl("textarea");
  Object.assign(about, { maxLength: 600, value: p.about || "" });
  let kind = p.kind;
  const kinds = pjEl("div", "pj-kinds");
  for (const k of PJ_KINDS) {
    const b = pjEl("button", k.key === kind ? "on" : "", k.name);
    b.addEventListener("click", () => { kind = k.key; kinds.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); });
    kinds.append(b);
  }
  const kindField = pjEl("div", "fx-field");
  kindField.append(pjEl("span", "", "What is it?"), kinds);
  body.append(pjField("Name", name), kindField, pjField("About it", about));
  pjDialog({ title: "Change the project", body, go: "Save", onGo: async () => {
    const res = await api("/api/pj-edit", { project: p.id, name: name.value, about: about.value, kind }).catch(() => ({ ok: false, error: "That didn't work." }));
    if (!res.ok) { pjDialogNote(res.error); return false; }
    openPj(p.id, true);
    return true;
  } });
}

async function pjInvite() {
  const p = pjOpen.project;
  const res = await api("/api/pj-people", {}).catch(() => ({ ok: false, error: "Couldn't load the people." }));
  if (!res.ok) return pjOops(res.error);
  const inside = new Set(p.people.map((x) => x.username.toLowerCase()));
  const body = pjEl("div", "pj-modal-body");
  let role = "editor";
  const roles = pjEl("div", "pj-kinds");
  for (const r of PJ_ROLES) {
    const b = pjEl("button", r.key === role ? "on" : "");
    b.append(document.createTextNode(r.name), pjEl("small", "pj-muted pj-small", ""));
    b.lastChild.style.display = "block";
    b.lastChild.textContent = r.about;
    b.addEventListener("click", () => { role = r.key; roles.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); });
    roles.append(b);
  }
  const roleField = pjEl("div", "fx-field");
  roleField.append(pjEl("span", "", "What they can do"), roles);
  const list = pjEl("div", "pj-sounds");
  const picked = new Set();
  const people = res.people.filter((x) => !inside.has(x.username.toLowerCase()));
  for (const person of people) {
    const row = pjEl("label", "pj-check");
    const box = pjEl("input");
    box.type = "checkbox";
    box.addEventListener("change", () => box.checked ? picked.add(person.username) : picked.delete(person.username));
    row.append(box, pjEl("span", "", person.username), pjFace(person, "tiny"));
    list.append(row);
  }
  if (!people.length) list.append(pjEl("p", "pj-help", "Everyone is in this project already."));
  body.append(roleField, list);
  pjDialog({ title: "Invite people", sub: `They get an invitation on their Projects page. Editors can take turns editing in Resolve.`, body, go: "Invite",
    onGo: async () => {
      if (!picked.size) { pjDialogNote("Pick someone first."); return false; }
      const r = await api("/api/pj-invite", { project: p.id, usernames: [...picked], role }).catch(() => ({ ok: false, error: "That didn't work." }));
      if (!r.ok) { pjDialogNote(r.error); return false; }
      openPj(p.id, true);
      return true;
    } });
}

// ---- footage

function pjFootageView(view) {
  const footage = pjFootage();
  const folders = [...new Set([...footage.map((f) => f.folder)])].sort((a, b) => a.localeCompare(b));
  if (pjBinFolder && !folders.includes(pjBinFolder) && !pjNewFolders.has(pjBinFolder)) pjBinFolder = "";
  const bin = pjEl("div", "pj-bin");
  const side = pjEl("div");
  const list = pjEl("div", "pj-bin-side");
  const pick = (name, label, count) => {
    const b = pjEl("button", pjBinFolder === name ? "on" : "", label);
    b.append(pjEl("em", "", count));
    b.addEventListener("click", () => { pjBinFolder = name; renderPj(); });
    list.append(b);
  };
  pick("", "All footage", footage.length);
  for (const f of folders) pick(f, f, footage.filter((x) => x.folder === f).length);
  if (pjCanAdd()) {
    const add = pjButton("New folder", "", () => {
      const input = pjEl("input");
      Object.assign(input, { maxLength: 40, autocomplete: "off", value: PJ_FOLDERS.find((f) => !folders.includes(f)) || "" });
      pjDialog({ title: "New folder", sub: "Like A-cam, Drone or Audio.", body: pjField("Name", input), go: "Make it", onGo: async () => {
        const name = input.value.trim();
        if (!name) { pjDialogNote("Give it a name."); return false; }
        pjBinFolder = name;
        pjNewFolders.add(name);
        renderPj();
        return true;
      } });
    }, "plus");
    list.append(add);
  }
  for (const f of pjNewFolders) if (!folders.includes(f)) {
    const b = pjEl("button", pjBinFolder === f ? "on" : "", f);
    b.append(pjEl("em", "", 0));
    b.addEventListener("click", () => { pjBinFolder = f; renderPj(); });
    list.insertBefore(b, list.lastChild);
  }
  const pc = pjEl("div", "pj-card pj-side pj-syncbox");
  pc.style.marginTop = "14px";
  pjDrawSyncBox(pc);
  side.append(list, pc);

  const main = pjEl("div");
  const head = pjEl("div", "pj-hrow");
  head.style.marginBottom = "12px";
  head.append(pjEl("h3", "pj-sec", pjBinFolder || "All footage"),
    pjEl("span", "pj-muted pj-small", "New clips come to your PC by themselves, straight from your friends' PCs."), pjEl("span", "spacer"));
  if (pjCanAdd()) head.append(pjButton("Add footage", "small-button", () => pjPickFootage(), "up"));
  const shown = footage.filter((f) => !pjBinFolder || f.folder === pjBinFolder);
  const grid = pjEl("div", "pj-clips");
  grid.append(...shown.map((f) => {
    const clip = pjEl("div", "pj-clip");
    clip.dataset.k = "f:" + f.id;
    const still = pjStill(pjOpen.store, f.thumb);
    if (f.seconds) still.append(pjEl("span", "dur", pjClock(f.seconds)));
    const who = pjEl("span", "who");
    who.append(pjFace({ username: f.by || "?" }, "tiny"));
    still.append(who);
    const name = pjEl("div", "cn");
    name.append(pjEl("span", "", f.name));
    name.lastChild.title = `${f.name} · ${pjSize(f.size)} · added by ${f.by || "?"}${f.folder ? " to " + f.folder : ""}`;
    const state = pjEl("span", "pj-sync");
    state.dataset.ps = f.id;
    name.append(state);
    pjDrawClipState(clip, still, state, f);
    if (f.by === pjMe() || pjIsOwner()) {
      const x = pjButton("", "pj-x", (e) => recSure(e.currentTarget, "Click again to delete it for everyone (your copy stays)", async () => {
        const res = await api("/api/pj-delete-file", { project: pjOpen.project.id, id: f.id }).catch(() => ({ ok: false, error: "Couldn't delete it." }));
        if (!res.ok) return pjOops(res.error);
        openPj(pjOpen.project.id, true);
      }), "x");
      x.title = "Delete";
      name.append(x);
    }
    clip.append(still, name);
    return clip;
  }));
  pjDrawUpTiles(grid, true);
  main.append(head, grid);
  const offline = pjOfflineNote(shown);
  if (offline) main.append(offline);
  if (pjCanAdd()) {
    const drop = pjEl("div", "pj-drop");
    drop.innerHTML = `<b>Drop footage here</b> or click to pick files. It goes into <b></b>.`;
    drop.querySelectorAll("b")[1].textContent = pjBinFolder || "Footage";
    drop.addEventListener("click", () => pjPickFootage());
    main.append(drop);
  } else if (!shown.length) main.append(pjEl("p", "pj-empty", "No footage here yet."));
  const where = pjEl("div", "pj-card pj-where");
  const icon = pjEl("span", "pj-ic");
  icon.innerHTML = pjIcon("folder");
  const text = pjEl("div");
  text.append(pjEl("b", "", "On your PC in"), pjEl("span", "pj-muted pj-small", pjOpen.folder));
  where.append(icon, text, pjButton("Open folder", "link pj-small", () => api("/api/pj-show", { path: pjOpen.folder })));
  main.append(where);
  bin.append(side, main);
  view.append(bin);
}
const pjNewFolders = new Set();

// Clips still being added stand in the grid too, after the ones that are in, each with how far it is. A finished
// one stays until the page is drawn again with the real clip in its place (fresh: that drawing).
function pjDrawUpTiles(grid, fresh = false) {
  const busy = (j) => j.status === "waiting" || j.status === "working";
  const old = new Map([...grid.querySelectorAll(".pj-clip.adding")].map((el) => [el.dataset.up, el]));
  for (const j of [...pjJobs, ...pjSending]) {
    if (j.kind !== "up" || j.project !== pjOpen.project.id || (pjBinFolder && j.folder !== pjBinFolder)) continue;
    // Handed over from the page to the app: a new id, but still the same clip.
    let id = j.id;
    if (!old.has(id)) id = [...old.keys()].find((k) => k.startsWith("send") && old.get(k).title === j.name && !pjSending.some((x) => x.id === k)) || id;
    let tile = old.get(id);
    if (!busy(j) && !(tile && j.status === "done" && !fresh)) continue;
    old.delete(id);
    if (!tile) {
      tile = pjEl("div", "pj-clip adding");
      tile.title = j.name;
      const still = pjStill(null, "");
      const pg = pjEl("span", "pj-pg");
      pg.append(pjEl("i"));
      still.append(pjEl("b", "pj-pct"), pg);
      const name = pjEl("div", "cn");
      name.append(pjEl("span", "", j.name));
      tile.append(still, name);
      grid.append(tile);
    }
    tile.dataset.up = j.id;
    tile.dataset.k = "up:" + j.id;
    const pct = j.status === "done" ? 100 : j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : 0;
    tile.classList.toggle("waiting", j.status === "waiting");
    tile.querySelector(".pj-pct").textContent = j.status === "waiting" ? "Waiting" : pct + "%";
    tile.querySelector(".pj-pg i").style.width = pct + "%";
  }
  for (const el of old.values()) el.remove();
}

// (2.41.0) How a clip is doing on this PC: on it, coming in (from whom, how far), or waiting for someone.
function pjDrawClipState(clip, still, state, f) {
  const st = typeof psStateOf === "function" && f.p2p ? psStateOf(f.id) : { state: f.here ? "here" : "off" };
  if (f.here && st.state !== "here") st.state = "here";
  clip.dataset.state = st.state;
  still.querySelectorAll(".pj-from, .pj-pg").forEach((x) => x.remove());
  if (st.state === "getting") {
    still.append(pjEl("span", "pj-from", "From " + st.from.join(" + ")));
    const pg = pjEl("span", "pj-pg");
    const fill = pjEl("i");
    fill.style.width = st.pct + "%";
    pg.append(fill);
    still.append(pg);
  }
  state.className = "pj-sync " + (st.state === "here" ? "ok" : st.state === "getting" ? "dl" : "no");
  state.textContent = st.state === "here" ? "✓" : st.state === "getting" ? `↓ ${st.pct}%` : st.state === "off" ? "↓" : "Waiting";
  state.title = st.state === "here" ? "On your PC" : st.state === "getting" ? `Coming in from ${st.from.join(" and ")}` : st.message || "Not on your PC yet";
}

// The "Syncing" box: how many clips are here, how fast, and who's online to get them from.
function pjDrawSyncBox(box) {
  const footage = pjFootage();
  const here = footage.filter((f) => f.here).length;
  const st = typeof psProjectState === "function" ? psProjectState(pjOpen.project.id) : null;
  const head = pjEl("div", "pj-hrow");
  const busy = st && st.speed > 0;
  head.append(pjEl("b", "", here === footage.length ? "On your PC" : busy ? "Syncing" : "On your PC"), pjEl("span", "spacer"));
  if (busy) head.append(pjEl("span", "pj-sync dl", pjSize(st.speed) + "/s"));
  const bar = pjEl("div", "pj-bar-line" + (here === footage.length ? " done" : ""));
  const fill = pjEl("i");
  fill.style.width = (footage.length ? Math.round((here / footage.length) * 100) : 0) + "%";
  bar.append(fill);
  let line = footage.length ? `${here} of ${footage.length} clips on your PC.` : "Nothing yet.";
  if (busy && st.left) line += ` About ${pjWait(st.left / st.speed)} left.`;
  box.replaceChildren(head, bar, pjEl("span", "pj-muted pj-small", line));
  if (st && st.why) box.append(pjEl("span", "pj-small pj-slowed", st.why === "live" ? "Slowed down while you're live." : "Slowed down while you're in a call."));
  if (st && st.people.length) {
    const list = pjEl("div", "pj-online");
    for (const x of st.people) {
      const row = pjEl("div", "pj-src");
      const state = x.same && x.here ? "Same Wi-Fi · fast" : x.here ? (x.busy ? "Sending" : "Online") : "Offline";
      row.append(pjFace(x, "tiny"), pjEl("span", "", x.username), pjEl("span", "st " + (x.same && x.here ? "g" : x.here ? "y" : ""), state));
      list.append(row);
    }
    box.append(list);
  }
  const missing = footage.filter((f) => !f.here);
  if (missing.length && typeof psOptions !== "undefined" && !psOptions.auto) box.append(pjButton(`Get ${pjSize(missing.reduce((a, f) => a + f.size, 0))} now`, "small-button", pjGetAll, "down"));
  if (missing.some((f) => !f.p2p)) box.append(pjButton(`Download ${pjSize(missing.filter((f) => !f.p2p).reduce((a, f) => a + f.size, 0))}`, "small-button", pjGetAll, "down"));
}
function pjWait(seconds) {
  if (!isFinite(seconds) || seconds <= 0) return "a moment";
  if (seconds < 90) return Math.max(5, Math.round(seconds / 5) * 5) + " seconds";
  if (seconds < 5400) return Math.round(seconds / 60) + " minutes";
  return (seconds / 3600).toFixed(1) + " hours";
}

// "Mats is offline. 2 clips only exist on Mats's PC..."
function pjOfflineNote(files) {
  if (typeof psFile !== "function") return null;
  const stuck = files.filter((f) => f.p2p && !f.here).map((f) => psFile(f.id)).filter((f) => f && !(f.sources || []).length);
  if (!stuck.length) return null;
  const who = [...new Set(stuck.flatMap((f) => f.holders || []))];
  const note = pjEl("div", "pj-card pj-offline");
  note.append(pjEl("b", "", who.length ? `${who.slice(0, 2).join(" and ")} ${who.length === 1 ? "is" : "are"} offline.` : "Nobody online has these yet."),
    document.createTextNode(` ${stuck.length} clip${stuck.length === 1 ? "" : "s"} only ${who.length ? `exist on ${who.length === 1 ? who[0] + "'s PC" : "their PCs"}` : "come in once someone with them opens VaultHub"}, so ${stuck.length === 1 ? "it comes" : "they come"} in next time ${who.length === 1 ? who[0] : "they"} open VaultHub. You can start editing now: Resolve shows ${stuck.length === 1 ? "it" : "them"} as missing until then.`));
  return note;
}

// The page while files come in: only the parts that changed (called by projectsync.js).
let pjSyncDrawn = 0;
function pjSyncChanged() {
  if (!pjOpen || $("projectsTab").hidden || $("pjPage").hidden) return;
  const now = Date.now();
  if (now - pjSyncDrawn < 400) return;
  pjSyncDrawn = now;
  for (const state of $("pjPage").querySelectorAll("[data-ps]")) {
    const f = pjOpen.files.find((x) => x.id === state.dataset.ps);
    const clip = state.closest(".pj-clip");
    if (f && clip) pjDrawClipState(clip, clip.querySelector(".pj-still"), state, f);
  }
  const box = $("pjPage").querySelector(".pj-syncbox");
  if (box) pjDrawSyncBox(box);
  const video = $("pjPage").querySelector(".pj-player .pj-novideo[data-file]");
  if (video) {
    const f = typeof psFile === "function" && psFile(video.dataset.file);
    if (f && f.here) pjRefreshSoon();
    else if (typeof psStateOf === "function") video.querySelector("small").textContent = pjVideoWait(video.dataset.file);
  }
}

let pjRefreshTimer = 0;
function pjRefreshSoon() {
  clearTimeout(pjRefreshTimer);
  pjRefreshTimer = setTimeout(() => { if (pjOpen && !$("projectsTab").hidden && $("pjModal").hidden) openPj(pjOpen.project.id, true); }, 600);
}

// A little message in the corner ("Night Shift is ready to edit").
function pjToast(title, text) {
  const box = pjEl("div", "pj-toast");
  box.append(pjEl("b", "", title), pjEl("span", "", text));
  box.addEventListener("click", () => box.remove());
  document.body.append(box);
  setTimeout(() => box.classList.add("out"), 7000);
  setTimeout(() => box.remove(), 7600);
}

async function pjPickFootage(shot = "", folder = pjBinFolder || "Footage") {
  const res = await api("/api/pj-pick-footage", { project: pjOpen.project.id, folder, shot }).catch(() => ({ ok: false, fallback: true }));
  if (res.fallback) return pjFileInput(folder, shot);
  if (!res.ok) return pjOops(res.error);
  if (res.added) pjPollJobs();
}

function pjFileInput(folder, shot = "") {
  const input = pjEl("input");
  Object.assign(input, { type: "file", multiple: true, accept: "video/*,audio/*,image/*,.mov,.mxf,.braw,.r3d,.exr" });
  input.addEventListener("change", () => pjSendFiles([...input.files], folder, shot));
  input.click();
}

function pjTakesDrop(files) {
  if (!pjDropFolder()) return false;
  const folder = pjDropFolder();
  if (pjView !== "footage") { pjView = "footage"; pjBinFolder = ""; renderPj(); }
  pjSendFiles(files, folder);
  return true;
}

// Files can be dropped anywhere on an open project: the folder they'd go in, or "" when they can't.
function pjDropFolder() {
  if ($("projectsTab").hidden || !pjOpen || !pjCanAdd() || document.querySelector(".modal:not([hidden])")) return "";
  return (pjView === "footage" && pjBinFolder) || "Footage";
}

// While files are held over the page, all of it lights up. "dragover" keeps coming as long as they are there,
// so when it stops (dropped, taken away, Esc) the light goes out by itself.
let pjDropTimer = 0;
function pjDropLight(folder) {
  clearTimeout(pjDropTimer);
  const box = $("pjDropAll");
  box.classList.toggle("on", !!folder);
  if (!folder) return;
  $("pjDropFolder").textContent = folder;
  pjDropTimer = setTimeout(() => pjDropLight(""), 700);
}
window.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) pjDropLight(pjDropFolder()); });
window.addEventListener("drop", () => pjDropLight(""), true);

// Files dropped on the page (or picked in the page) are handed to the app one by one. Each shows in the box
// right away, with how far it's read; once the app has it, its own job takes over.
let pjSending = [], pjSendCount = 0;
async function pjSendFiles(files, folder, shot = "") {
  const project = pjOpen.project.id;
  const mine = [...files].map((file) => {
    const j = { id: "send" + ++pjSendCount, kind: "up", project, folder, name: file.name, status: "waiting", step: "Reading", done: 0, total: file.size, file };
    j.stop = () => {
      j.stopped = true;
      if (j.xhr) j.xhr.abort();
      pjSending = pjSending.filter((x) => x !== j);
      drawPjJobs();
    };
    return j;
  });
  pjSending.push(...mine);
  drawPjJobs();
  for (const j of mine) {
    if (j.stopped) continue;
    j.status = "working";
    drawPjJobs();
    const res = await pjSendOne(j, project, folder, shot);
    if (j.stopped) continue;
    if (!res.ok) pjOops(res.error);
    else j.handed = true;
    await pjPollJobs();
    pjSending = pjSending.filter((x) => x !== j);
    drawPjJobs();
  }
}
function pjSendOne(j, project, folder, shot) {
  return new Promise((resolve) => {
    const failed = () => resolve({ ok: false, error: "Couldn't open " + j.name });
    const xhr = j.xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/pj-add");
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(j.name));
    xhr.setRequestHeader("X-Project", project);
    xhr.setRequestHeader("X-Folder", encodeURIComponent(folder));
    xhr.setRequestHeader("X-Shot", shot);
    xhr.upload.onprogress = (e) => { j.done = e.loaded; drawPjJobs(); };
    xhr.onload = () => { try { resolve(JSON.parse(xhr.responseText)); } catch { failed(); } };
    xhr.onerror = xhr.onabort = failed;
    xhr.send(j.file);
  });
}

async function pjGetAll() {
  if (typeof psGetNow === "function") psGetNow(pjOpen.files.filter((f) => f.p2p && !f.here).map((f) => f.id));  // (2.41.0) PC to PC
  if (!pjOpen.files.some((f) => !f.here && !f.p2p)) return;
  const res = await api("/api/pj-get-all", { project: pjOpen.project.id }).catch(() => ({ ok: false, error: "Couldn't start the download." }));
  if (!res.ok) return pjOops(res.error);
  pjPollJobs();
}

// ---- (2.41.0) the shot list: clips the project still needs, handed out to people

function pjShotsView(view) {
  const shots = pjOpen.shots || [];
  const got = shots.filter((t) => t.done).length;
  const head = pjEl("div", "pj-hrow");
  head.style.marginBottom = "12px";
  head.append(pjEl("h3", "pj-sec", "Shot list"),
    pjEl("span", "pj-muted pj-small", "Clips the project still needs. Add a clip for a shot and it ticks itself off."), pjEl("span", "spacer"));
  head.append(pjButton("Add shot", "small-button", () => pjShotDialog(), "plus"));
  view.append(head);
  if (!shots.length) {
    view.append(pjEl("p", "pj-empty", "No shots on the list yet. Add what you still need to film, like \"Drone shot of the house\", and who should get it."));
    return;
  }
  const top = pjEl("div", "pj-card pj-shots-top");
  const bar = pjEl("div", "pj-bar-line" + (got === shots.length ? " done" : ""));
  const fill = pjEl("i");
  fill.style.width = Math.round((got / shots.length) * 100) + "%";
  bar.append(fill);
  const mine = shots.filter((t) => !t.done && t.who === pjMe()).length;
  top.append(pjEl("b", "", `${got} of ${shots.length} shots got`), bar,
    pjEl("span", "pj-muted pj-small", mine ? `${mine} on the list ${mine === 1 ? "is" : "are"} for you.` : got === shots.length ? "Everything on the list is in. Nice!" : "Pick one and film it."));
  view.append(top);
  const list = pjEl("div", "pj-shots");
  for (const t of [...shots.filter((x) => !x.done), ...shots.filter((x) => x.done)]) {
    const row = pjEl("div", "pj-shot" + (t.done ? " done" : "") + (t.who === pjMe() && !t.done ? " mine" : ""));
    row.dataset.k = "t:" + t.id;
    const tick = pjEl("button", "pj-tick", t.done ? "✓" : "");
    tick.title = t.done ? "Not got yet" : "Got it (without adding a clip)";
    tick.addEventListener("click", async () => {
      await api("/api/pj-shot_done", { project: pjOpen.project.id, id: t.id, done: !t.done }).catch(() => null);
      openPj(pjOpen.project.id, true);
    });
    const text = pjEl("div", "pj-shot-text");
    text.append(pjEl("b", "", `${t.n}. ${t.title}`));
    if (t.about) text.append(pjEl("span", "pj-muted pj-small", t.about));
    const clip = t.file && pjOpen.files.find((f) => f.id === t.file);
    if (t.done) text.append(pjEl("span", "pj-small pj-got", clip ? `Got it: ${clip.name} by ${clip.by || t.doneBy || "?"}` : `Got it${t.doneBy ? " · " + t.doneBy : ""}`));
    const who = pjEl("div", "pj-shot-who");
    if (t.who) {
      const person = pjOpen.project.people.find((x) => x.username === t.who) || { username: t.who };
      who.append(pjFace(person, "tiny"), pjEl("span", "", t.who === pjMe() ? "You" : t.who));
    } else who.append(pjEl("span", "pj-muted", "Anyone"));
    row.append(tick);
    if (clip) {
      const still = pjStill(pjOpen.store, clip.thumb);
      still.classList.add("pj-shot-still");
      row.append(still);
    }
    row.append(text, who);
    const buttons = pjEl("div", "pj-buttons");
    if (!t.done && pjCanAdd()) buttons.append(pjButton("Add clip", "ghost-button", () => pjPickFootage(t.id, "Shots"), "up"));
    const more = pjButton("", "pj-x", () => pjShotDialog(t), "more");
    more.title = "Change";
    buttons.append(more);
    row.append(buttons);
    list.append(row);
  }
  view.append(list);
}

async function pjShotDialog(t = null) {
  const body = pjEl("div", "pj-modal-body");
  const title = pjEl("input");
  Object.assign(title, { maxLength: 120, placeholder: "Drone shot of the house", value: t ? t.title : "", autocomplete: "off" });
  const about = pjEl("textarea");
  Object.assign(about, { maxLength: 400, placeholder: "Anything that helps (where, when, how long)", value: t ? t.about : "" });
  const who = pjEl("select");
  const any = pjEl("option", "", "Anyone");
  any.value = "";
  who.append(any);
  for (const x of pjOpen.project.people.filter((x) => x.joined && x.role !== "notes")) {
    const o = pjEl("option", "", x.username === pjMe() ? `${x.username} (you)` : x.username);
    o.value = x.username;
    who.append(o);
  }
  who.value = t ? t.who || "" : "";
  body.append(pjField("What's the shot?", title), pjField("Who gets it?", who), pjField("Notes (optional)", about));
  if (t && (t.by === pjMe() || pjIsOwner())) {
    const del = pjButton("Delete this shot", "link pj-small", (e) => recSure(e.currentTarget, "Click again to delete", async () => {
      await api("/api/pj-shot_delete", { project: pjOpen.project.id, id: t.id }).catch(() => null);
      pjCloseDialog();
      openPj(pjOpen.project.id, true);
    }));
    del.style.color = "var(--red)";
    body.append(del);
  }
  pjDialog({ title: t ? `Shot ${t.n}` : "Add a shot", sub: t ? "" : "It goes on the list. When someone adds a clip for it, it's ticked off.", body, go: t ? "Save" : "Add",
    onGo: async () => {
      if (!title.value.trim()) { pjDialogNote("Say what the shot is."); return false; }
      const data = { project: pjOpen.project.id, title: title.value, about: about.value, who: who.value };
      const res = await api(t ? "/api/pj-shot_edit" : "/api/pj-shot_add", t ? { ...data, id: t.id } : data).catch(() => ({ ok: false, error: "That didn't work." }));
      if (!res.ok) { pjDialogNote(res.error); return false; }
      openPj(pjOpen.project.id, true);
      return true;
    } });
}

// ---- cuts

function pjCutsView(view) {
  const head = pjEl("div", "pj-hrow");
  head.style.marginBottom = "12px";
  head.append(pjEl("h3", "pj-sec", "Cuts"), pjEl("span", "pj-muted pj-small", "Every version of the edit anyone uploaded, newest first."), pjEl("span", "spacer"));
  if (pjCanEdit() && pjOpen.project.editor === pjMe()) head.append(pjButton("Upload new cut", "small-button", pjUploadCut, "up"));
  view.append(head);
  if (!pjOpen.cuts.length) {
    view.append(pjEl("p", "pj-empty", pjCanEdit() ? "No cut yet. Press Edit in Resolve: you get a timeline with all the footage to start from." : "No cut yet. The editors upload one when they're done."));
    return;
  }
  for (const c of pjOpen.cuts) {
    const row = pjEl("div", "pj-cut");
    row.dataset.k = "c:" + c.id;
    const notes = pjOpen.notes.filter((n) => n.cut === c.id);
    const text = pjEl("div");
    text.append(pjEl("b", "", `Cut ${c.n}`), document.createTextNode(c.note ? " · " + c.note : ""));
    text.append(pjEl("div", "pj-muted pj-small", `${c.by || "?"} · ${pjAgo(c.created)}${c.seconds ? " · " + pjClock(c.seconds) : ""} · ${notes.filter((n) => !n.done).length} open notes${c.video || c.file ? "" : " · no video to watch"}`));
    const icon = pjEl("span", "pj-ic");
    icon.innerHTML = pjIcon("doc");
    const buttons = pjEl("div", "pj-buttons");
    buttons.append(pjButton(c.video || c.file ? "Watch" : "Notes", "ghost-button", () => { pjCutId = c.id; pjView = "watch"; renderPj(); $("pjPage").querySelector(".pj-player")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }));
    if (pjCanEdit() && !pjOpen.project.editor) buttons.append(pjButton("Edit from this cut", "ghost-button", () => pjYourTurn(false, c.id)));
    if (c.by === pjMe() || pjIsOwner()) {
      const x = pjButton("", "pj-x", (e) => recSure(e.currentTarget, `Click again to delete Cut ${c.n} and its notes for everyone`, async () => {
        const res = await api("/api/pj-delete-cut", { project: pjOpen.project.id, id: c.id }).catch(() => ({ ok: false, error: "Couldn't delete it." }));
        if (!res.ok) return pjOops(res.error);
        openPj(pjOpen.project.id, true);
      }), "x");
      x.title = "Delete this cut";
      buttons.append(x);
    }
    row.append(icon, text, buttons);
    view.append(row);
  }
}

// ---- notes on a cut (watch it, click to leave a note at that second)

function pjNotesView(view) {
  if (!pjOpen.cuts.length) {
    view.append(pjEl("p", "pj-empty", "Notes go on a cut. There's no cut yet."));
    return;
  }
  const cut = pjOpen.cuts.find((c) => c.id === pjCutId) || pjOpen.cuts[0];
  pjCutId = cut.id;
  const two = pjEl("div", "pj-two");
  two.style.gridTemplateColumns = "minmax(0, 1fr) 330px";
  const left = pjEl("div", "pj-card pj-player");
  const render = cut.file && pjOpen.files.find((f) => f.id === cut.file);
  if ((cut.video && pjOpen.store) || (render && render.here)) {
    const video = pjEl("video");
    video.controls = true;
    video.preload = "metadata";
    video.dataset.cut = cut.id;
    video.src = render ? `/pj-file/${encodeURIComponent(render.id)}` : pjFileUrl(pjOpen.store, cut.video);
    // (3.25) the drawing layer over the picture: draw on a note, or see someone's drawing
    const box = pjEl("div", "pj-vbox");
    box.append(video, pjInkLayer());
    left.append(box);
  } else if (render) {  // (2.41.0) the cut's video is still on its way from a friend's PC
    const wait = pjEl("div", "pj-novideo");
    wait.dataset.file = render.id;
    wait.append(pjEl("b", "", "Getting the video of this cut..."), pjEl("small", "", pjVideoWait(render.id)));
    left.append(wait);
  } else {
    left.append(pjEl("div", "pj-novideo", "This cut has no video to watch. Whoever uploads a cut can add a quick render (File › Quick Export in Resolve) so the crew can watch it here."));
  }
  const bar = pjEl("div", "pj-pbar");
  const top = pjEl("div", "pj-hrow");
  top.append(pjEl("b", "", `Cut ${cut.n}`), pjEl("span", "pj-muted pj-small", `by ${cut.by || "?"} · ${pjAgo(cut.created)}`), pjEl("span", "spacer"));
  if (pjOpen.cuts.length > 1) {
    const seg = pjEl("div", "pj-seg");
    for (const c of pjOpen.cuts.slice(0, 5).reverse()) {
      const b = pjEl("button", c.id === cut.id ? "on" : "", `Cut ${c.n}`);
      b.addEventListener("click", () => { pjCutId = c.id; renderPj(); });
      seg.append(b);
    }
    top.append(seg);
  }
  const scrub = pjEl("div", "pj-scrub");
  scrub.title = "Click to jump there";
  const hint = pjEl("div", "pj-muted pj-small pj-keys");
  if (left.querySelector("video")) {
    // (3.25) the keys that work while watching
    for (const [k, what] of [["Space", "play"], ["N", "note"], ["D", "draw"], ["← →", "one frame"], ["Shift ← →", "5 s"]]) {
      const span = pjEl("span");
      span.append(pjEl("kbd", "", k), document.createTextNode(" " + what));
      hint.append(span);
    }
  } else hint.textContent = cut.video || cut.file ? "Pause where something should change and write a note. It's saved at that exact second." : "Type the time in the note box, like 1:42 Cut this shorter.";
  bar.append(top, scrub, hint);
  left.append(bar);
  const right = pjEl("div", "pj-card pj-side pj-notes-side");
  two.append(left, right);
  view.append(two);
  const video = left.querySelector("video");
  if (video) {
    video.addEventListener("timeupdate", () => pjDrawScrub());
    video.addEventListener("loadedmetadata", () => pjDrawScrub());
    video.addEventListener("play", () => { if (!pjInk.on) pjInkShow(null); });
  }
  scrub.addEventListener("click", (e) => {
    const length = pjLength();
    if (!video || !length) return;
    const r = scrub.getBoundingClientRect();
    video.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * length;
  });
}

const pjVideo = () => $("pjPage").querySelector(".pj-player video");
function pjVideoWait(fileId) {
  const st = typeof psStateOf === "function" ? psStateOf(fileId) : null;
  if (!st) return "";
  if (st.state === "getting") return `${st.pct}% · from ${st.from.join(" and ")}`;
  return st.message || "Waiting for someone who has it to come online.";
}
function pjLength() {
  const cut = pjOpen && pjOpen.cuts.find((c) => c.id === pjCutId);
  const v = pjVideo();
  return (v && isFinite(v.duration) && v.duration) || (cut && cut.seconds) || 0;
}

function pjDrawScrub() {
  const scrub = $("pjPage").querySelector(".pj-scrub");
  if (!scrub || !pjOpen) return;
  const length = pjLength(), v = pjVideo();
  const fill = pjEl("i");
  fill.style.width = length && v ? (v.currentTime / length) * 100 + "%" : "0";
  // (3.25) each note on the bar shows who left it
  const marks = pjOpen.notes.filter((n) => n.cut === pjCutId && length).map((n) => {
    const m = pjEl("em", n.done ? "done" : "");
    m.style.left = Math.min(100, (n.at / length) * 100) + "%";
    m.title = `${pjClock(n.at)} ${n.by}: ${n.body}`;
    const person = pjOpen.project.people.find((x) => x.username === n.by) || { username: n.by };
    m.append(pjFace(person, "tiny pj-mark-face"));
    m.lastChild.title = m.title;
    m.addEventListener("click", (e) => { e.stopPropagation(); if (v) { v.currentTime = n.at; v.pause(); } if (!pjInk.on) pjInkShow(n.drawing || null, n.by); });
    return m;
  });
  scrub.replaceChildren(fill, ...marks);
}

function pjDrawNotesSide(wasTyping = false) {
  const side = $("pjPage").querySelector(".pj-notes-side");
  if (!side) return;
  const typing = side.querySelector("input");
  const draft = typing ? typing.value : "";
  const hadFocus = typing && (wasTyping || document.activeElement === typing);
  const notes = pjOpen.notes.filter((n) => n.cut === pjCutId);
  const open = notes.filter((n) => !n.done);
  const head = pjEl("div", "pj-hrow");
  head.append(pjEl("h3", "", "Notes"), pjEl("span", "pj-tag " + (open.length ? "y" : "g"), open.length ? `${open.length} to fix` : "All done"));
  if (pjFix.on && pjFix.cut !== pjCutId) pjFix.on = false;
  if (!pjFix.on && open.length && pjCanEdit()) {
    head.append(pjEl("span", "spacer"), pjButton("Fix notes", "small-button pj-fix-go", () => pjFixStart(), "check"));
    head.lastChild.title = "Go through the open notes one by one (F)";
  }
  const fixCard = pjFix.on ? pjFixCard(notes) : null;
  const list = pjEl("div", "pj-notes");
  for (const n of notes) {
    const row = pjEl("div", "pj-note" + (n.done ? " done" : "") + (pjFix.on && pjFix.id === n.id ? " on" : ""));
    row.dataset.k = "n:" + n.id;
    row.tabIndex = 0;
    const text = pjEl("div");
    text.append(pjEl("b", "", n.by + " "), document.createTextNode(n.body));
    const small = pjEl("small");
    small.append(pjEl("span", "", n.done ? `Fixed${n.doneBy ? " · " + n.doneBy : ""}` : pjAgo(n.created)));
    const done = pjEl("button", "", n.done ? "Not fixed" : "Fixed");
    done.addEventListener("click", async (e) => {
      e.stopPropagation();
      await api("/api/pj-note_done", { project: pjOpen.project.id, id: n.id, done: !n.done }).catch(() => null);
      openPj(pjOpen.project.id, true);
    });
    small.append(done);
    if (n.by === pjMe() || pjIsOwner()) {
      const del = pjEl("button", "", "Delete");
      del.addEventListener("click", async (e) => {
        e.stopPropagation();
        await api("/api/pj-note_delete", { project: pjOpen.project.id, id: n.id }).catch(() => null);
        openPj(pjOpen.project.id, true);
      });
      small.append(del);
    }
    text.append(small);
    if (n.drawing) {
      const mark = pjEl("span", "pj-drew");
      mark.innerHTML = pjIcon("pen");
      mark.title = "Has a drawing on the picture";
      text.querySelector("b").after(mark);
    }
    row.append(pjEl("span", "tc", pjClock(n.at)), text);
    row.addEventListener("click", () => {
      const v = pjVideo();
      if (v) { v.currentTime = n.at; v.pause(); }
      if (!pjInk.on) pjInkShow(n.drawing || null, n.by);
      if (pjFix.on && !n.done && pjFix.id !== n.id) { pjFix.id = n.id; pjDrawNotesSide(); }
    });
    list.append(row);
  }
  if (!notes.length) list.append(pjEl("p", "pj-help", "No notes on this cut yet."));
  const form = pjEl("form", "pj-note-form");
  const box = pjEl("label", "input");
  const input = pjEl("input");
  Object.assign(input, { maxLength: 1000, placeholder: "Note at this second...", autocomplete: "off", value: draft });
  box.append(input);
  const pen = pjButton("", "ghost-button pj-pen" + (pjInk.on ? " on" : ""), (e) => { e.preventDefault(); pjInkToggle(); }, "pen");
  pen.title = pjInk.on ? "Stop drawing" : "Draw on the picture";
  if (!pjVideo()) pen.hidden = true;
  if (pjInk.strokes.length) pen.append(pjEl("em", "", pjInk.strokes.length));
  form.append(box, pen, pjButton("Add", "small-button"));
  form.lastChild.type = "submit";
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    let body = input.value.trim();
    if (!body) return;
    const v = pjVideo();
    let at = v ? v.currentTime : 0;
    const typed = body.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})\s+(.+)$/);  // "1:42 Cut this shorter"
    if (typed) { at = (+typed[1] || 0) * 3600 + +typed[2] * 60 + +typed[3]; body = typed[4]; }
    const drawing = pjInk.strokes.length ? JSON.stringify(pjInk.strokes) : "";
    const res = await api("/api/pj-note", { project: pjOpen.project.id, cut: pjCutId, at, body, drawing }).catch(() => ({ ok: false, error: "Couldn't save the note." }));
    if (!res.ok) return pjOops(res.error);
    input.value = "";
    pjInkReset();
    openPj(pjOpen.project.id, true);
  });
  input.addEventListener("focus", () => { const v = pjVideo(); if (v) v.pause(); });
  const kids = fixCard ? [head, fixCard, list, form] : [head, list, form];
  if (side.childElementCount) pjGlide(side, () => side.replaceChildren(...kids));
  else side.replaceChildren(...kids);
  side.classList.toggle("fixing", !!fixCard);
  if (hadFocus) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  pjDrawScrub();
}

// ---- music and sounds from the Library

function pjSoundsView(view) {
  const head = pjEl("div", "pj-hrow");
  head.style.marginBottom = "12px";
  head.append(pjEl("h3", "pj-sec", "Music & sounds"), pjEl("span", "pj-muted pj-small", "From the Library. They download with the footage, into the project's folder."), pjEl("span", "spacer"));
  if (pjCanAdd()) head.append(pjButton("Add from Library", "small-button", pjAddSound, "plus"));
  view.append(head);
  const sounds = pjSoundsIn();
  if (!sounds.length) return view.append(pjEl("p", "pj-empty", "Nothing picked yet."));
  const list = pjEl("ul", "pj-list");
  for (const s of sounds) {
    const li = pjEl("li");
    li.dataset.k = "s:" + s.id;
    const play = pjButton("", "pj-x", () => pjPlay(s.url, play), "play");
    play.title = "Listen";
    li.append(play, pjEl("span", "tx", pjStem(s.name)), pjEl("span", "pj-muted pj-small", `${s.by || "?"}${s.seconds ? " · " + pjClock(s.seconds) : ""}`),
      pjEl("span", "pj-sync " + (s.here ? "ok" : "no"), s.here ? "✓ on your PC" : ""));
    if (s.by === pjMe() || pjIsOwner()) {
      li.append(pjButton("", "pj-x", async () => {
        await api("/api/pj-delete-file", { project: pjOpen.project.id, id: s.id }).catch(() => null);
        openPj(pjOpen.project.id, true);
      }, "x"));
      li.lastChild.title = "Take it out";
    }
    list.append(li);
  }
  view.append(list);
}

let pjAudio = null;
function pjPlay(url, button) {
  if (pjAudio && pjAudio.src === url && !pjAudio.paused) { pjAudio.pause(); return; }
  if (pjAudio) pjAudio.pause();
  pjAudio = new Audio(url);
  pjAudio.play().catch(() => {});
  if (button) button.blur();
}

async function pjAddSound() {
  const body = pjEl("div", "pj-modal-body");
  const search = pjEl("input");
  Object.assign(search, { placeholder: "Search the Library...", autocomplete: "off", spellcheck: false });
  const list = pjEl("div", "pj-sounds");
  body.append(pjField("Find a song or sound", search), list);
  pjDialog({ title: "Add from the Library", sub: "Click a sound to add it to the project.", body, cancel: "Done" });
  list.append(pjEl("p", "pj-help", "Loading the Library..."));
  const res = await api("/api/sfx-list", {}).catch(() => ({ ok: false }));
  const sounds = res.ok ? res.sounds : [];
  const added = new Set(pjSoundsIn().map((s) => s.path));
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = sounds.filter((s) => !q || s.name.toLowerCase().includes(q)).slice(0, 80);
    list.replaceChildren(...shown.map((s) => {
      const b = pjEl("button");
      const play = pjButton("", "pj-x", (e) => { e.stopPropagation(); pjPlay(s.url, play); }, "play");
      b.append(play, pjEl("span", "", s.name), pjEl("span", "pj-muted pj-small", added.has(s.path) ? "Added ✓" : s.categoryName || ""));
      b.lastChild.style.flex = "none";
      b.addEventListener("click", async () => {
        if (added.has(s.path)) return;
        const r = await api("/api/pj-add-sound", { project: pjOpen.project.id, sound: { name: s.name, path: s.path, seconds: s.seconds } }).catch(() => ({ ok: false, error: "Couldn't add it." }));
        if (!r.ok) return pjDialogNote(r.error);
        added.add(s.path);
        draw();
        openPj(pjOpen.project.id, true);
      });
      return b;
    }));
    if (!shown.length) list.append(pjEl("p", "pj-help", res.ok ? "No sounds with that name." : "Couldn't load the Library."));
  };
  search.addEventListener("input", draw);
  draw();
}

// ---- your turn: Edit in Resolve, and Upload new cut

async function pjYourTurn(force = false, cutId = "") {
  const p = pjOpen.project;
  const cut = pjOpen.cuts.find((c) => c.id === cutId) || pjOpen.cuts[0];
  const footage = pjFootage(), sounds = pjSoundsIn();
  const missing = pjOpen.files.filter((f) => !f.here);
  const openNotes = cut ? pjOpen.notes.filter((n) => n.cut === cut.id && !n.done) : [];
  const body = pjEl("div", "pj-modal-body");
  const line = (label, state, ok) => {
    const row = pjEl("div", "pj-check");
    row.append(pjEl("span", "pj-state " + (ok ? "ok" : ""), ok ? "✓" : "↓"), pjEl("span", "", label), pjEl("span", "pj-muted pj-small", state));
    return row;
  };
  const missingFootage = missing.filter((f) => f.kind === "footage");
  body.append(line("Footage on your PC", missingFootage.length ? `${footage.length - missingFootage.length} of ${footage.length}${missingFootage.some((f) => f.p2p) ? ", the rest is still coming" : ""}` : `${footage.length} of ${footage.length}`, !missingFootage.length));
  if (sounds.length) body.append(line("Music & sounds from the Library", `${sounds.length} file${sounds.length === 1 ? "" : "s"}`, !missing.some((f) => f.kind === "sound")));
  const markers = pjEl("label", "pj-check");
  const markBox = pjEl("input");
  markBox.type = "checkbox";
  markBox.checked = true;
  markers.append(markBox, pjEl("span", "", `${openNotes.length} open note${openNotes.length === 1 ? "" : "s"} as markers in Resolve`));
  if (cut && openNotes.length) body.append(markers);
  body.append(pjEl("p", "pj-help", "Nobody else can edit while it's your turn, so two people never change the same timeline at once."));
  const help = pjEl("p", "pj-help");
  help.innerHTML = "When you're done: in Resolve <b>File › Export › Timeline</b> (pick FCPXML), then press <b>Upload new cut</b> here.";
  body.append(help);
  pjDialog({
    title: force ? "Take over the edit" : "Your turn to edit",
    sub: cut ? `VaultHub writes Cut ${cut.n} for this PC, ready for DaVinci Resolve. Clips still coming show as missing in Resolve until they're here.`
      : "There's no cut yet, so you start with a timeline of all the footage, one clip after the other.",
    body, go: force ? "Take over" : "Get it ready",
    onGo: async () => {
      const res = await api("/api/pj-edit-start", { project: p.id, cut: cut ? cut.id : "", markers: markBox.checked, force }).catch(() => ({ ok: false, error: "That didn't work." }));
      if (!res.ok) { pjDialogNote(res.error); return false; }
      if (res.busy) { pjDialogNote(`${res.busy} is editing right now. Ask for a turn, or wait for their cut.`); openPj(p.id, true); return false; }
      pjWaitFor = res.job;
      $("pjModalGo").hidden = true;
      $("pjModalHeading").textContent = "Getting it ready...";
      pjPollJobs();
      openPj(p.id, true);
      return false;
    },
  });
}

let pjWaitFor = "";
function pjTurnReady(job) {
  if ($("pjModal").hidden) return;  // (the window was closed: the jobs corner says it's done)
  const r = job.result || {};
  const body = pjEl("div", "pj-modal-body");
  const steps = pjEl("ol", "pj-help");
  steps.style.paddingLeft = "18px";
  steps.innerHTML = "<li>Open DaVinci Resolve and your project (or make a new one).</li><li><b>File › Import › Timeline</b>, and pick the file below.</li><li>When you're done, <b>File › Export › Timeline</b> (FCPXML), then <b>Upload new cut</b> here.</li>";
  const file = pjEl("div", "pj-pick");
  file.append(pjEl("span", "got", (r.file || "").split(/[\\/]/).pop()), pjButton("Show the file", "link pj-small", () => api("/api/pj-show", { path: r.file })));
  body.append(steps, file);
  if (r.missing && r.missing.length) body.append(pjEl("p", "pj-help", `Not in the project, so Resolve will ask where these are: ${r.missing.join(", ")}`));
  if (r.coming && r.coming.length) body.append(pjEl("p", "pj-help", `Still coming from friends' PCs: ${r.coming.join(", ")}. They show as missing in Resolve until they're here, then right-click them and pick Relink.`));
  pjDialog({ title: "Ready for Resolve!", sub: r.cut ? `Cut ${r.cut} with everything on your PC.` : "A timeline with all the footage to start from.", body, cancel: "Got it" });
}

function pjUploadCut() {
  const p = pjOpen.project;
  const picked = { timeline: "", video: "" };
  const body = pjEl("div", "pj-modal-body");
  const help = pjEl("p", "pj-help");
  help.innerHTML = "In Resolve: <b>File › Export › Timeline</b>, pick <b>FCPXML</b> and save it. For the crew to watch it, also render a quick video (<b>File › Quick Export</b>, H.264).";
  const pickRow = (kind, label, optional) => {
    const row = pjEl("div", "pj-pick");
    const name = pjEl("span", "", label);
    row.append(name, pjButton("Choose...", "ghost-button", async () => {
      const res = await api("/api/pj-pick-file", { kind }).catch(() => ({ ok: false, error: "Couldn't open the window." }));
      if (!res.ok) return pjDialogNote(res.error);
      if (!res.path) return;
      picked[kind] = res.path;
      name.textContent = res.name;
      name.classList.add("got");
    }));
    if (optional) row.title = "Optional";
    return row;
  };
  const note = pjEl("input");
  Object.assign(note, { maxLength: 300, placeholder: "What changed? (like: shorter intro, new music)", autocomplete: "off" });
  body.append(help, pickRow("timeline", "The timeline file (.fcpxml)"), pickRow("video", "A video of the cut to watch (optional)", true), pjField("Note (optional)", note));
  const next = (pjOpen.cuts[0] ? pjOpen.cuts[0].n : 0) + 1;
  pjDialog({
    title: `Save Cut ${next}`, sub: "Clips you added that the project doesn't have yet are shared too, straight from your PC. Then it's someone else's turn.", body, go: "Save the cut",
    onGo: async () => {
      if (!picked.timeline) { pjDialogNote("Choose the timeline file first."); return false; }
      const res = await api("/api/pj-upload-cut", { project: p.id, timeline: picked.timeline, video: picked.video, note: note.value })
        .catch(() => ({ ok: false, error: "That didn't work." }));
      if (!res.ok) { pjDialogNote(res.error); return false; }
      pjPollJobs();
      return true;
    },
  });
}

async function pjStopEditing() {
  if (!(await pjAsk("Stop editing without uploading a cut?", "Then someone else can take a turn.", "Stop editing"))) return;
  await api("/api/pj-edit-stop", { project: pjOpen.project.id }).catch(() => null);
  openPj(pjOpen.project.id, true);
}

// ---- uploads and downloads in the corner

let pjJobs = [], pjJobsTimer = 0, pjJobsGen = 0, pjSeenDone = new Set();
async function pjPollJobs() {
  clearTimeout(pjJobsTimer);
  const gen = ++pjJobsGen;
  const res = await api("/api/pj-jobs", {}).catch(() => null);
  if (gen !== pjJobsGen) return;
  if (res && res.ok) {
    pjJobs = res.jobs;
    pjSending = pjSending.filter((j) => !j.handed);  // the app has these now, as its own jobs
    drawPjJobs();
    let refresh = false;
    for (const j of pjJobs) {
      if (j.status === "working" || j.status === "waiting" || pjSeenDone.has(j.id)) continue;
      pjSeenDone.add(j.id);
      refresh = true;
      if (j.id === pjWaitFor) {
        pjWaitFor = "";
        if (j.status === "done") pjTurnReady(j);
        else if (!$("pjModal").hidden) { $("pjModalHeading").textContent = "That didn't work"; pjDialogNote(j.message); }
      }
    }
    if (refresh) pjRedraw = true;
    if (refresh && pjOpen) openPj(pjOpen.project.id, true);
  }
  if (pjJobs.some((j) => j.status === "waiting" || j.status === "working")) {
    pjJobsTimer = setTimeout(pjPollJobs, document.hidden || $("projectsTab").hidden ? 3000 : 800);
  }
}

// The box in the corner with what's being added or downloaded. It sits outside the page (in index.html): the
// page's own animation would otherwise hold a "fixed" box to the page, below the window's edge.
// Rows are kept and only changed, so the bars move smoothly and the buttons stay under the mouse.
function drawPjJobs() {
  const grid = pjOpen && $("pjPage").querySelector(".pj-clips");
  if (grid) pjDrawUpTiles(grid);
  const box = $("pjJobs");
  const jobs = [...pjJobs, ...pjSending];
  box.hidden = !jobs.length || $("projectsTab").hidden;
  if (!jobs.length) return box.replaceChildren();
  let head = box.querySelector(".fx-jobs-head");
  if (!head) {
    head = pjEl("div", "fx-jobs-head");
    head.append(pjEl("strong"), pjButton("Clear", "link", async () => {
      const r = await api("/api/pj-clear", {}).catch(() => ({ ok: false }));
      if (r.ok) { pjJobs = r.jobs; drawPjJobs(); }
    }));
    box.replaceChildren(head);
  }
  const running = jobs.filter((j) => j.status === "working" || j.status === "waiting").length;
  const failed = jobs.filter((j) => j.status === "error").length;
  head.firstChild.textContent = running ? `${jobs.length - running} of ${jobs.length} done` : failed ? `${failed} didn't work` : "All done";
  head.lastChild.hidden = running === jobs.length;
  const rows = [];
  const old = new Map([...box.querySelectorAll(".fx-job")].map((row) => [row.dataset.id, row]));
  for (const j of jobs) {
    let row = old.get(j.id);
    old.delete(j.id);
    if (!row) row = pjJobRow(j);
    pjDrawJob(row, j);
    rows.push(row);
  }
  for (const row of old.values()) row.remove();
  rows.forEach((row, i) => { if (box.children[i + 1] !== row) box.insertBefore(row, box.children[i + 1] || null); });
}

function pjJobRow(j) {
  const row = pjEl("div", "fx-job");
  row.dataset.id = j.id;
  const text = pjEl("div", "fx-job-text");
  const name = pjEl("b", "", (j.kind === "up" || j.kind === "cut" ? "↑ " : "↓ ") + j.name);
  name.title = j.name;
  text.append(name, pjEl("small"));
  const bar = pjEl("div", "fx-job-bar");
  bar.append(pjEl("i"));
  row.append(text, bar);
  return row;
}

function pjJobLabel(j, pct) {
  if (j.status === "done") return { up: "Added · friends get it from your PC", cut: `Cut ${(j.result && j.result.n) || ""} is saved`, get: "On your PC", edit: "Ready for Resolve" }[j.kind];
  if (j.status === "error") return j.message;
  if (j.status === "waiting") return "Waiting...";
  if (j.step && !/^Upload|^Download|^Checking|^Reading/.test(j.step)) return j.step + "...";
  return `${j.step || (j.kind === "up" || j.kind === "cut" ? "Adding" : "Downloading")} ${j.total ? pct + "% · " + pjSize(j.done) + " of " + pjSize(j.total) : ""}`;
}

function pjDrawJob(row, j) {
  const pct = j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : 0;
  row.querySelector("small").textContent = pjJobLabel(j, pct);
  row.querySelector(".fx-job-bar i").style.width = (j.status === "done" ? 100 : pct) + "%";
  if (row.dataset.status === j.status) return;
  row.dataset.status = j.status;
  row.className = "fx-job " + j.status;
  row.querySelectorAll(":scope > button").forEach((b) => b.remove());
  let button = null;
  if (j.status === "working" || j.status === "waiting") {
    button = pjButton("", "fx-icon", async () => {
      if (j.stop) return j.stop();
      await api("/api/pj-cancel", { id: j.id }).catch(() => null);
      pjPollJobs();
    }, "x");
    button.title = "Stop";
  } else if (j.status === "done" && j.kind === "edit" && j.result) {
    button = pjButton("Show", "link", () => api("/api/pj-show", { path: j.result.file }));
  }
  if (button) row.querySelector(".fx-job-text").after(button);
}

// ---- opening the tab, and keeping it fresh

let pjUserId = null, pjTicker = 0;
function pjAccountChanged() {
  const id = pjLoggedIn() ? sfxUser().id : null;
  if (id === pjUserId) return;
  pjUserId = id;
  pjData = null;
  if (pjOpen) { pjOpen = null; $("pjPage").hidden = true; $("pjHome").hidden = false; }
  renderPjHome();
  if (id) loadPj();  // (for the invitation badge on the side bar)
  else pjBadge();
  if (typeof psAccountChanged === "function") psAccountChanged();  // (2.41.0) files PC to PC
}

async function pjTabChanged(tab) {
  clearInterval(pjTicker);
  drawPjJobs();
  if (tab !== "projects") {
    pjStopVideo();
    if (pjAudio) pjAudio.pause();
    return;
  }
  renderPjHome();
  if (typeof sfxAccount !== "undefined" && (!sfxAccount || sfxFromCache)) await loadAccount();
  if (!pjLoggedIn()) return renderPjHome();
  if (pjOpen) openPj(pjOpen.project.id, true);
  else await loadPj();
  pjPollJobs();
  // Someone else may upload, take a turn or leave a note: look again now and then.
  pjTicker = setInterval(() => {
    if (document.hidden || !$("pjModal").hidden) return;
    const typing = document.activeElement && document.activeElement.closest && document.activeElement.closest("#pjPage input, #pjPage select");
    if (typing) return;
    if (pjOpen) openPj(pjOpen.project.id, true);
    else loadPj();
  }, 12000);
}

// ---- (3.25) drawing on the picture with a note

// Strokes are kept as 0..1 of the picture: {t: "pen", p: [[x, y], ...]} or {t: "box", a: [x, y], b: [x, y]}.
const pjInk = { on: false, tool: "pen", strokes: [], shown: null };
const PJ_INK = "#ff5148";
function pjInkLayer() {
  const wrap = pjEl("div", "pj-ink");
  const canvas = pjEl("canvas");
  const bar = pjEl("div", "pj-inkbar");
  const tool = (name, label) => {
    const b = pjButton(label, "pj-inktool" + (pjInk.tool === name ? " on" : ""), () => {
      pjInk.tool = name;
      bar.querySelectorAll(".pj-inktool").forEach((x) => x.classList.toggle("on", x === b));
    }, name);
    return b;
  };
  const undo = pjButton("Undo", "pj-inktool", () => { pjInk.strokes.pop(); pjInkDraw(); pjInkCount(); }, "undo");
  const clear = pjButton("Clear", "pj-inktool", () => { pjInk.strokes = []; pjInkDraw(); pjInkCount(); });
  const done = pjButton("Done", "pj-inkdone", () => pjInkToggle(false));
  bar.append(tool("pen", "Pen"), tool("box", "Box"), pjEl("span", "pj-inksep"), undo, clear, done);
  const who = pjEl("div", "pj-inkwho");
  wrap.append(canvas, bar, who);
  let live = null;
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 1000) / 1000,
      Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * 1000) / 1000];
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (!pjInk.on) return;
    canvas.setPointerCapture(e.pointerId);
    const p = at(e);
    live = pjInk.tool === "box" ? { t: "box", a: p, b: p } : { t: "pen", p: [p] };
    pjInk.strokes.push(live);
    pjInkDraw();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!live) return;
    const p = at(e);
    if (live.t === "box") live.b = p;
    else {
      const last = live.p[live.p.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.004) return;
      live.p.push(p);
    }
    pjInkDraw();
  });
  const end = () => {
    if (!live) return;
    if (live.t === "box" && Math.abs(live.a[0] - live.b[0]) < 0.01 && Math.abs(live.a[1] - live.b[1]) < 0.01) pjInk.strokes.pop();
    live = null;
    pjInkDraw();
    pjInkCount();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  new ResizeObserver(() => pjInkDraw()).observe(wrap);
  return wrap;
}
const pjInkWrap = () => $("pjPage").querySelector(".pj-ink");
function pjInkDraw() {
  const wrap = pjInkWrap();
  if (!wrap) return;
  const canvas = wrap.querySelector("canvas"), r = wrap.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (!r.width) return;
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
  }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, r.width, r.height);
  const strokes = pjInk.on ? pjInk.strokes : pjInk.shown || [];
  g.strokeStyle = PJ_INK;
  g.lineWidth = Math.max(3, r.width * 0.0055);
  g.lineCap = g.lineJoin = "round";
  g.shadowColor = "rgba(0, 0, 0, .45)";
  g.shadowBlur = 3;
  for (const s of strokes) {
    g.beginPath();
    if (s.t === "box") {
      const x = Math.min(s.a[0], s.b[0]) * r.width, y = Math.min(s.a[1], s.b[1]) * r.height;
      const w = Math.abs(s.a[0] - s.b[0]) * r.width, h = Math.abs(s.a[1] - s.b[1]) * r.height;
      g.roundRect ? g.roundRect(x, y, w, h, 6) : g.rect(x, y, w, h);
    } else if (s.p && s.p.length) {
      g.moveTo(s.p[0][0] * r.width, s.p[0][1] * r.height);
      if (s.p.length === 1) g.lineTo(s.p[0][0] * r.width + 0.1, s.p[0][1] * r.height);
      for (let i = 1; i < s.p.length - 1; i++) {  // smooth: a curve through the middle of each pair
        const mx = (s.p[i][0] + s.p[i + 1][0]) / 2, my = (s.p[i][1] + s.p[i + 1][1]) / 2;
        g.quadraticCurveTo(s.p[i][0] * r.width, s.p[i][1] * r.height, mx * r.width, my * r.height);
      }
      if (s.p.length > 1) { const z = s.p[s.p.length - 1]; g.lineTo(z[0] * r.width, z[1] * r.height); }
    }
    g.stroke();
  }
}
function pjInkCount() {
  const pen = $("pjPage").querySelector(".pj-pen");
  if (!pen) return;
  pen.querySelector("em")?.remove();
  if (pjInk.strokes.length) pen.append(pjEl("em", "", pjInk.strokes.length));
}
function pjInkToggle(on = !pjInk.on) {
  const wrap = pjInkWrap(), v = pjVideo();
  if (!wrap || !v) return;
  pjInk.on = on;
  if (on) { v.pause(); pjInk.shown = null; }
  v.controls = !on;
  wrap.classList.toggle("drawing", on);
  wrap.classList.remove("showing");
  const pen = $("pjPage").querySelector(".pj-pen");
  if (pen) { pen.classList.toggle("on", on); pen.title = on ? "Stop drawing" : "Draw on the picture"; }
  if (window.VHM && on) VHM.pop(wrap.querySelector(".pj-inkbar"), { from: .92 });
  if (!on && pjInk.strokes.length) { pjInk.shown = pjInk.strokes; wrap.classList.add("showing"); }
  pjInkDraw();
  if (!on) $("pjPage").querySelector(".pj-note-form input")?.focus();
}
// Show a saved drawing (JSON text) over the picture, with who drew it; null hides it.
function pjInkShow(json, by = "") {
  const wrap = pjInkWrap();
  if (!wrap) return;
  let strokes = null;
  try { strokes = json ? JSON.parse(json) : null; } catch { strokes = null; }
  pjInk.shown = Array.isArray(strokes) && strokes.length ? strokes : null;
  wrap.classList.toggle("showing", !!pjInk.shown);
  wrap.querySelector(".pj-inkwho").textContent = pjInk.shown && by ? `${by === pjMe() ? "Your" : by + "'s"} drawing` : "";
  pjInkDraw();
  if (pjInk.shown && window.VHM && !VHM.calm()) wrap.querySelector("canvas").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: VHM.EASE });
}
function pjInkReset() {
  pjInk.strokes = [];
  pjInk.shown = null;
  if (pjInk.on) pjInkToggle(false);
  pjInk.on = false;
  const wrap = pjInkWrap();
  if (wrap) { wrap.classList.remove("showing", "drawing"); pjInkDraw(); }
  pjInkCount();
}

// ---- (3.25) fix-it mode: the editor goes through the open notes one by one

const pjFix = { on: false, id: "", cut: "" };
const pjOpenNotes = () => pjOpen.notes.filter((n) => n.cut === pjCutId && !n.done);
function pjFixStart() {
  const first = pjOpenNotes()[0];
  if (!first) return;
  Object.assign(pjFix, { on: true, id: first.id, cut: pjCutId });
  pjFixGo(first);
  pjDrawNotesSide();
}
function pjFixStop() {
  pjFix.on = false;
  pjInkShow(null);
  pjDrawNotesSide();
}
// Jump the cut to the note and show its drawing.
function pjFixGo(n) {
  const v = pjVideo();
  if (v) { v.pause(); v.currentTime = n.at; }
  pjInkShow(n.drawing || null, n.by);
  pjFix.id = n.id;
}
function pjFixMove(step) {
  const open = pjOpenNotes();
  if (!open.length) return;
  let i = open.findIndex((n) => n.id === pjFix.id);
  i = i < 0 ? 0 : (i + step + open.length) % open.length;
  pjFixGo(open[i]);
  pjDrawNotesSide();
}
async function pjFixDone() {
  const open = pjOpenNotes();
  const i = open.findIndex((n) => n.id === pjFix.id);
  const n = open[i];
  if (!n) return;
  n.done = true;  // (shown at once; the reload below confirms it)
  n.doneBy = pjMe();
  const next = open[i + 1] || open.find((x) => x.id !== n.id && !x.done);
  if (next) pjFixGo(next);
  else { pjFix.id = ""; pjInkShow(null); }
  pjDrawNotesSide();
  const res = await api("/api/pj-note_done", { project: pjOpen.project.id, id: n.id, done: true }).catch(() => ({ ok: false }));
  if (res && res.ok === false) pjOops("Couldn't mark it fixed.");
  pjRedraw = true;
  openPj(pjOpen.project.id, true);
}
function pjFixCard(notes) {
  const open = notes.filter((n) => !n.done);
  const card = pjEl("div", "pj-fixcard");
  card.dataset.k = "fix";
  const n = open.find((x) => x.id === pjFix.id) || open[0];
  if (!n) {
    card.classList.add("all");
    card.append(pjEl("b", "", "All notes fixed"), pjEl("span", "pj-muted pj-small", "Upload the new cut when you're happy with it."),
      pjButton("Done", "small-button", pjFixStop));
    return card;
  }
  pjFix.id = n.id;
  const top = pjEl("div", "pj-fixtop");
  top.append(pjEl("span", "pj-muted pj-small", `Note ${open.indexOf(n) + 1} of ${open.length}`), pjEl("span", "spacer"));
  const x = pjButton("", "pj-x", pjFixStop, "x");
  x.title = "Stop (Esc)";
  top.append(x);
  const body = pjEl("div", "pj-fixbody");
  const who = pjOpen.project.people.find((p) => p.username === n.by) || { username: n.by };
  const text = pjEl("div");
  text.append(pjEl("b", "", n.by), pjEl("p", "", n.body));
  body.append(pjEl("span", "tc", pjClock(n.at)), text, pjFace(who, "big"));
  const buttons = pjEl("div", "pj-fixbtns");
  const back = pjButton("", "ghost-button", () => pjFixMove(-1), "undo");
  back.title = "Previous note";
  const watch = pjButton("Watch", "ghost-button", () => { const v = pjVideo(); if (v) { pjInkShow(null); v.currentTime = Math.max(0, n.at - 3); v.play(); } }, "play");
  watch.title = "Play from 3 seconds before";
  const skip = pjButton("Skip", "ghost-button", () => pjFixMove(1));
  const done = pjButton("Fixed", "small-button", pjFixDone, "check");
  done.title = "Mark it fixed and go to the next one (F)";
  buttons.append(back, watch, pjEl("span", "spacer"), skip, done);
  card.append(top, body, buttons);
  return card;
}

// ---- (3.25) keys while watching a cut: Space play, N note, D draw, arrows step, F fixed, Esc stop

document.addEventListener("keydown", (e) => {
  if ($("projectsTab").hidden || !pjOpen || pjView !== "watch" || !$("pjModal").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (t.closest("input, textarea, select, [contenteditable=true]") || document.querySelector(".modal:not([hidden])"))) {
    if (e.key === "Escape" && t.closest && t.closest(".pj-note-form")) t.blur();
    return;
  }
  const v = pjVideo();
  if (!v) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const step = (sec) => { v.pause(); v.currentTime = Math.max(0, Math.min(v.duration || 1e9, v.currentTime + sec)); pjDrawScrub(); };
  if (k === " ") { if (pjInk.on) return; v.paused ? v.play() : v.pause(); }
  else if (k === "n") { e.preventDefault(); v.pause(); setTimeout(() => $("pjPage").querySelector(".pj-note-form input")?.focus(), 0); }
  else if (k === "d") pjInkToggle();
  else if (k === "ArrowLeft") step(e.shiftKey ? -5 : -1 / 30);
  else if (k === "ArrowRight") step(e.shiftKey ? 5 : 1 / 30);
  else if (k === "f" && pjCanEdit()) { if (pjFix.on) pjFixDone(); else pjFixStart(); }
  else if (k === "Escape") { if (pjInk.on) pjInkToggle(false); else if (pjFix.on) pjFixStop(); else return; }
  else return;
  e.preventDefault();
});

if (!$("projectsTab").hidden) pjTabChanged("projects");
