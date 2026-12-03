// (3.10.0) Stream mode: the Live console fills a monitor you pick (all of it, or half, so Discord fits
// next to it) and lays its boxes out to fit the screen's shape. Every box can be dragged and resized
// (Edit layout). One layout per screen shape, remembered on this PC (pref lvStage).
// Uses $, api, loadPref/savePref (app.js), LV_CARDS/LV_CARD/lvSlot/lvLayoutApply (lvlayout.js), lvEsc,
// lvPads/lvPlayPad/LV_COLORS (livecon.js).

const LVS_COLS = 24, LVS_ROWS = 24;
const LVS = { on: false, edit: false, act: null, wasLive: false, tried: false };
const LVS_SHAPES = { tall: "Tall", box: "Square", wide: "Wide", ultra: "Ultrawide" };
const LVS_TEXT = { n: "Normal", b: "Big", h: "Huge" };
// Where each box goes on a fresh screen: [column, row, width, height] on a 24 x 24 grid.
const LVS_START = {
  tall: { info: [0, 0, 24, 2], nums: [0, 2, 24, 2], health: [0, 4, 24, 2], chat: [0, 6, 24, 11], events: [0, 17, 24, 2], obs: [0, 19, 15, 5], sounds: [15, 19, 9, 5] },
  box: { nums: [0, 0, 24, 3], chat: [0, 3, 14, 21], info: [14, 3, 10, 4], events: [14, 7, 10, 4], obs: [14, 11, 10, 8], sounds: [14, 19, 10, 5] },
  wide: { info: [0, 0, 16, 3], nums: [0, 3, 16, 4], health: [0, 7, 8, 5], obs: [0, 12, 8, 12], events: [8, 7, 8, 9], sounds: [8, 16, 8, 8], chat: [16, 0, 8, 24] },
  ultra: { info: [0, 0, 5, 3], nums: [0, 3, 5, 4], health: [0, 7, 5, 4], goals: [0, 11, 5, 5], clips: [0, 16, 5, 8], preview: [5, 0, 10, 15], obs: [5, 15, 10, 9], events: [15, 0, 4, 17], sounds: [15, 17, 4, 7], chat: [19, 0, 5, 24] },
};

function lvsPick() {
  const p = loadPref("lvStagePick") || {};
  return { screen: p.screen || "", part: p.part || "whole", layout: LVS_SHAPES[p.layout] ? p.layout : "auto", text: LVS_TEXT[p.text] ? p.text : "b", auto: !!p.auto };
}
function lvsShape() {
  const pick = lvsPick().layout;
  if (pick !== "auto") return pick;
  const r = innerWidth / Math.max(1, innerHeight);
  return r < 0.8 ? "tall" : r < 1.45 ? "box" : r < 2.1 ? "wide" : "ultra";
}
function lvsLayout(shape = lvsShape()) {
  const saved = (loadPref("lvStage") || {})[shape];
  const src = saved && typeof saved === "object" ? saved : LVS_START[shape];
  const out = {};
  for (const [id, r] of Object.entries(src)) {
    if (!LV_CARD[id] || !Array.isArray(r) || r.length !== 4) continue;
    let [x, y, w, h] = r.map((n) => Math.round(+n) || 0);
    w = Math.max(2, Math.min(LVS_COLS, w)); h = Math.max(2, Math.min(LVS_ROWS, h));
    x = Math.max(0, Math.min(LVS_COLS - w, x)); y = Math.max(0, Math.min(LVS_ROWS - h, y));
    out[id] = [x, y, w, h];
  }
  return out;
}
function lvsSave(l, shape = lvsShape()) {
  const all = loadPref("lvStage") || {};
  if (l) all[shape] = l; else delete all[shape];
  savePref("lvStage", all);
}
const lvsHits = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
function lvsFree(l, r, skip) { return Object.entries(l).every(([id, o]) => id === skip || !lvsHits(r, o)); }

// ---------------------------------------------------------------- on and off

async function lvStageEnter(pick) {
  if (pick) savePref("lvStagePick", { ...lvsPick(), ...pick });
  const p = lvsPick();
  if (typeof showTab === "function" && $("liveTab").hidden) showTab("live");
  if (typeof LVL !== "undefined" && LVL.editing) lvLayoutEdit(false);
  if (p.screen) {
    const res = await api("/api/live-stage", { do: "enter", screen: p.screen, part: p.part }).catch(() => null);
    if (!(res && res.ok) && typeof callToast === "function") callToast("Couldn't move VaultHub to that screen. Stream mode is on in this window.");
  }
  LVS.on = true;
  document.documentElement.classList.add("lv-staged");
  if (typeof lvDrawTopBar === "function" && $("lvTop")) { $("lvTop").dataset.html = ""; try { lvDrawTopBar(); } catch (e) { console.error(e); } }
  setTimeout(lvStageApply, 60);  // (after the window got its new size)
  setTimeout(lvStageApply, 400);
}

async function lvStageLeave() {
  lvStageEdit(false);
  LVS.on = false;
  document.documentElement.classList.remove("lv-staged");
  const grid = $("lvGrid");
  if (grid) {
    grid.classList.remove("lv-stage");
    grid.style.height = "";
    delete grid.dataset.text;
    for (const el of grid.children) el.style.gridArea = "";
  }
  if ($("lvTop")) { $("lvTop").dataset.html = ""; try { lvDrawTopBar(); } catch (e) { console.error(e); } }
  lvLayoutApply();
  api("/api/live-stage", { do: "leave" }).catch(() => {});
}

// Put every box where this shape's layout says.
function lvStageApply() {
  const grid = $("lvGrid");
  if (!LVS.on || !grid) return;
  const shape = lvsShape(), l = lvsLayout(shape);
  grid.classList.add("lv-stage");
  grid.dataset.shape = shape;
  grid.dataset.text = lvsPick().text;
  for (const el of grid.querySelectorAll(":scope > [data-c]")) {
    const r = l[el.dataset.c];
    el.classList.toggle("lv-off", !r);
    el.style.gridArea = r ? `${r[1] + 1} / ${r[0] + 1} / span ${r[3]} / span ${r[2]}` : "";
    if (r && typeof lvFit === "function") lvFit(el);
  }
  lvsSize();
  if (LVS.edit) lvsDrawEdit();
}

// The grid fills the window from under the top bar to the bottom.
function lvsSize() {
  const grid = $("lvGrid");
  if (!LVS.on || !grid) return;
  const top = grid.getBoundingClientRect().top;
  grid.style.height = Math.max(240, innerHeight - top - 14) + "px";
  const ed = $("lvsEdit");
  if (ed) { const r = grid.getBoundingClientRect(); Object.assign(ed.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" }); }
}
addEventListener("resize", () => {
  if (!LVS.on) return;
  const g = $("lvGrid");
  if (g && g.dataset.shape !== lvsShape()) lvStageApply(); else lvsSize();
});

// (called with every console redraw) start by itself when you go live, if you asked for that
function lvStageTick() {
  const s = LV.state || {};
  const live = !!(s.session || (s.twitch && s.twitch.live) || (s.obs && s.obs.streaming));
  if (live && !LVS.wasLive && LVS.tried && lvsPick().auto && !LVS.on) lvStageEnter();
  LVS.wasLive = live;
  LVS.tried = true;  // (not on the very first look: VaultHub opened in the middle of a stream)
  if (LVS.on) lvsSize();
}

// ---------------------------------------------------------------- the Stream mode window (pick a screen)

async function lvStageOpen() {
  let m = $("lvsModal");
  if (!m) {
    m = document.createElement("div");
    m.className = "modal";
    m.id = "lvsModal";
    m.innerHTML = `<div class="dialog lvs-dialog" role="dialog" aria-labelledby="lvsHeading"><div id="lvsBody"></div></div>`;
    document.body.append(m);
    m.addEventListener("mousedown", (e) => { if (e.target === m) m.hidden = true; });
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") m.hidden = true; });
  }
  const res = await api("/api/live-stage", { do: "screens" }).catch(() => null);
  LVS.screens = (res && res.screens) || [];
  const p = lvsPick();
  LVS.draft = { ...p, screen: LVS.screens.some((s) => s.id === p.screen) ? p.screen : ((LVS.screens.find((s) => s.here) || LVS.screens[0] || {}).id || "") };
  lvsDrawPicker();
  m.hidden = false;
}

function lvsKind(s) {
  const r = s.w / s.h;
  return r < 1 ? "Vertical" : r > 2.1 ? "Ultrawide" : "Wide";
}

function lvsDrawPicker() {
  const d = LVS.draft, screens = LVS.screens;
  const pickS = screens.find((s) => s.id === d.screen);
  const tall = pickS ? pickS.h > pickS.w : innerHeight > innerWidth;
  const parts = tall ? [["whole", "Whole"], ["top", "Top half"], ["bottom", "Bottom half"]] : [["whole", "Whole"], ["left", "Left half"], ["right", "Right half"]];
  if (!parts.some(([k]) => k === d.part)) d.part = "whole";
  // The screens, drawn to scale where they really are.
  let map = "";
  if (screens.length) {
    const x0 = Math.min(...screens.map((s) => s.x)), y0 = Math.min(...screens.map((s) => s.y));
    const x1 = Math.max(...screens.map((s) => s.x + s.w)), y1 = Math.max(...screens.map((s) => s.y + s.h));
    const k = Math.min(560 / (x1 - x0), 210 / (y1 - y0));
    const half = { top: "top:5px;left:5px;right:5px;height:calc(50% - 7px)", bottom: "bottom:5px;left:5px;right:5px;height:calc(50% - 7px)",
      left: "left:5px;top:5px;bottom:5px;width:calc(50% - 7px)", right: "right:5px;top:5px;bottom:5px;width:calc(50% - 7px)" };
    map = `<div class="lvs-screens" style="width:${Math.round((x1 - x0) * k) + 2}px;height:${Math.round((y1 - y0) * k) + 2}px">${screens.map((s) => `
      <button type="button" class="lvs-screen ${s.id === d.screen ? "on" : ""}" data-s="${lvEsc(s.id)}" style="left:${Math.round((s.x - x0) * k)}px;top:${Math.round((s.y - y0) * k)}px;width:${Math.round(s.w * k) - 6}px;height:${Math.round(s.h * k) - 6}px">
        ${s.id === d.screen && d.part !== "whole" ? `<i class="lvs-half" style="${half[d.part]}"></i>` : ""}
        <span><b>${lvsKind(s)}</b>${s.w} × ${s.h}${s.primary ? " · main" : ""}</span>
      </button>`).join("")}</div>`;
  } else {
    map = `<div class="lvs-screens lvs-one"><span><b>This window</b>Stream mode lays everything out to fit it. Resize the window and it follows.</span></div>`;
  }
  const seg = (key, opts) => `<span class="lv-seg lvs-seg" data-k="${key}">${opts.map(([v, n]) => `<button type="button" data-v="${v}" class="${d[key] === v ? "on" : ""}">${n}</button>`).join("")}</span>`;
  const where = pickS ? (d.part === "whole" ? `on ${lvsKind(pickS)}` : `on the ${parts.find(([k]) => k === d.part)[1].toLowerCase()}`) : "";
  $("lvsBody").innerHTML = `
    <h2 id="lvsHeading">Stream mode</h2>
    <p class="sub">VaultHub fills the screen you pick (or half of it) and lays everything out to fit.</p>
    <div class="lvs-map">${map}</div>
    ${screens.length ? `<div class="lvs-opt"><div><b>How much of the screen</b><small>Leave room for Discord or anything else</small></div>${seg("part", parts)}</div>` : ""}
    <div class="lvs-opt"><div><b>Layout</b><small>Auto picks the best fit for the screen's shape</small></div>${seg("layout", [["auto", "Auto"], ...Object.entries(LVS_SHAPES)])}</div>
    <div class="lvs-opt"><div><b>Text size</b><small>Bigger is easier to read from your chair</small></div>${seg("text", Object.entries(LVS_TEXT))}</div>
    <div class="lvs-opt"><div><b>Start stream mode when I go live</b><small>Opens ${screens.length ? "on this screen " : ""}by itself</small></div><label class="check"><input type="checkbox" id="lvsAuto" ${d.auto ? "checked" : ""}></label></div>
    <div class="dialog-actions">
      ${LVS.on ? `<button type="button" class="ghost-button" id="lvsLeave">Leave stream mode</button>` : ""}
      <span class="spacer"></span>
      <button type="button" class="ghost-button" id="lvsCancel">Cancel</button>
      <button type="button" class="small-button" id="lvsGo">${LVS.on ? "Save" : "Open"} ${where}</button>
    </div>`;
  $("lvsBody").querySelectorAll(".lvs-screen").forEach((b) => b.onclick = () => { d.screen = b.dataset.s; lvsDrawPicker(); });
  $("lvsBody").querySelectorAll(".lvs-seg button").forEach((b) => b.onclick = () => { d[b.parentElement.dataset.k] = b.dataset.v; lvsDrawPicker(); });
  $("lvsAuto").onchange = (e) => { d.auto = e.target.checked; };
  $("lvsCancel").onclick = () => { $("lvsModal").hidden = true; };
  if ($("lvsLeave")) $("lvsLeave").onclick = () => { $("lvsModal").hidden = true; lvStageLeave(); };
  $("lvsGo").onclick = () => { $("lvsModal").hidden = true; lvStageEnter({ ...d }); };
}

// ---------------------------------------------------------------- Edit layout: drag, resize, take off, add

function lvStageEdit(on) {
  LVS.edit = !!on && LVS.on;
  document.documentElement.classList.toggle("lv-stage-editing", LVS.edit);
  if (!LVS.edit) { $("lvsEdit")?.remove(); $("lvsBar")?.remove(); return; }
  lvsDrawEdit();
}

function lvsDrawEdit() {
  const grid = $("lvGrid");
  if (!grid) return;
  let ed = $("lvsEdit");
  if (!ed) {
    ed = document.createElement("div");
    ed.id = "lvsEdit";
    ed.className = "lvs-edit";
    document.body.append(ed);
    const bar = document.createElement("div");
    bar.id = "lvsBar";
    bar.className = "lvs-bar";
    bar.innerHTML = `<span class="lvs-bar-t"><b>Editing layout</b> · drag boxes, pull a corner to resize</span>
      <span class="lvs-add-wrap"><button type="button" class="ghost-button" id="lvsAdd">+ Add a box</button><div class="lv-menu lvs-addmenu" id="lvsAddMenu" hidden></div></span>
      <button type="button" class="link" id="lvsReset">Start over</button>
      <button type="button" class="small-button" id="lvsDone">Done</button>`;
    document.body.append(bar);
    $("lvsDone").onclick = () => lvStageEdit(false);
    $("lvsReset").onclick = () => { lvsSave(null); lvStageApply(); };
    $("lvsAdd").onclick = (e) => { e.stopPropagation(); lvsAddMenu(); };
  }
  const l = lvsLayout();
  ed.innerHTML = Object.entries(l).map(([id, r]) => `
    <div class="lvs-ghost" data-id="${id}" style="grid-area:${r[1] + 1} / ${r[0] + 1} / span ${r[3]} / span ${r[2]}">
      <span class="lvs-name"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>${lvEsc(LV_CARD[id].name)}</span>
      <button type="button" class="lvs-x" title="Take it off">${LVL_ICONS.x}</button>
      <span class="lvs-size" title="Drag to resize"></span>
    </div>`).join("") + `<div class="lvs-drop" id="lvsDrop" hidden></div>`;
  ed.querySelectorAll(".lvs-ghost").forEach((g) => {
    g.addEventListener("pointerdown", (e) => lvsGrab(e, g.dataset.id, e.target.closest(".lvs-size") ? "size" : "move"));
    g.querySelector(".lvs-x").addEventListener("pointerdown", (e) => e.stopPropagation());
    g.querySelector(".lvs-x").onclick = () => { const x = lvsLayout(); delete x[g.dataset.id]; lvsSave(x); lvStageApply(); };
  });
  lvsSize();
}

// Which grid cell a point on screen is in.
function lvsCell(e) {
  const r = $("lvsEdit").getBoundingClientRect();
  return [Math.floor((e.clientX - r.left) / r.width * LVS_COLS), Math.floor((e.clientY - r.top) / r.height * LVS_ROWS)];
}

function lvsGrab(e, id, how) {
  if (e.button !== 0) return;
  e.preventDefault();
  const l = lvsLayout(), from = l[id], start = lvsCell(e), ghost = document.querySelector(`.lvs-ghost[data-id="${id}"]`);
  const drop = $("lvsDrop");
  const sx = e.clientX, sy = e.clientY;
  let to = from.slice(), ok = true, swap = null;
  ghost.classList.add("held");
  document.documentElement.classList.add("hw-grabbing");
  const move = (ev) => {
    const [cx, cy] = lvsCell(ev);
    swap = null;
    if (how === "move") {
      ghost.style.transform = `translate(${ev.clientX - sx}px, ${ev.clientY - sy}px) rotate(-.6deg)`;
      // Over another box: the two trade places.
      swap = Object.keys(l).find((k) => k !== id && lvsHits([cx, cy, 1, 1], l[k])) || null;
      to = swap ? l[swap].slice() : [Math.max(0, Math.min(LVS_COLS - from[2], from[0] + cx - start[0])), Math.max(0, Math.min(LVS_ROWS - from[3], from[1] + cy - start[1])), from[2], from[3]];
    } else {
      to = [from[0], from[1], Math.max(2, Math.min(LVS_COLS - from[0], cx - from[0] + 1)), Math.max(2, Math.min(LVS_ROWS - from[1], cy - from[1] + 1))];
      ghost.style.gridArea = `${to[1] + 1} / ${to[0] + 1} / span ${to[3]} / span ${to[2]}`;
    }
    ok = swap ? true : lvsFree(l, to, id);
    drop.hidden = false;
    drop.classList.toggle("bad", !ok);
    drop.textContent = swap ? `Swap with ${LV_CARD[swap].name}` : ok ? "" : "Something's in the way";
    drop.style.gridArea = `${to[1] + 1} / ${to[0] + 1} / span ${to[3]} / span ${to[2]}`;
  };
  const up = () => {
    removeEventListener("pointermove", move);
    document.documentElement.classList.remove("hw-grabbing");
    if (swap) { l[swap] = from; l[id] = to; lvsSave(l); }
    else if (ok && to.join() !== from.join()) { l[id] = to; lvsSave(l); }
    lvStageApply();
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up, { once: true });
  addEventListener("pointercancel", up, { once: true });
}

// The first free spot for a new box: as big as fits, from 6 x 6 down to 2 x 2.
function lvsRoom(l) {
  for (const [w, h] of [[6, 6], [6, 4], [4, 6], [4, 4], [3, 4], [3, 2], [2, 2]]) {
    for (let y = 0; y + h <= LVS_ROWS; y++) for (let x = 0; x + w <= LVS_COLS; x++) if (lvsFree(l, [x, y, w, h])) return [x, y, w, h];
  }
  return null;
}

function lvsAddMenu() {
  const menu = $("lvsAddMenu"), l = lvsLayout();
  const off = LV_CARDS.filter((c) => !l[c.id]);
  menu.innerHTML = off.length ? off.map((c) => `<button type="button" role="menuitem" data-id="${c.id}"><b>${lvEsc(c.name)}</b><small>${lvEsc(c.desc)}</small></button>`).join("")
    : `<p class="lv-muted" style="padding:8px 10px;margin:0">Every box is on the screen.</p>`;
  menu.hidden = !menu.hidden;
  menu.querySelectorAll("[data-id]").forEach((b) => b.onclick = () => {
    menu.hidden = true;
    const x = lvsLayout(), spot = lvsRoom(x);
    if (!spot) { if (typeof callToast === "function") callToast("No room left. Make a box smaller or take one off first."); return; }
    x[b.dataset.id] = spot;
    lvsSave(x);
    lvStageApply();
  });
}
document.addEventListener("click", (e) => { const m = $("lvsAddMenu"); if (m && !m.hidden && !e.target.closest(".lvs-add-wrap")) m.hidden = true; });

// ---------------------------------------------------------------- the Soundboard box

function lvDrawSoundsCard() {
  const box = $("lvSounds");
  if (!box || typeof lvPads !== "function") return;
  const pads = lvPads();
  const html = `<h3>Soundboard</h3>${pads.length ? `<div class="lvs-pads">${pads.map((p, i) => `
    <button type="button" class="lvs-pad" data-i="${i}"><span class="emo" style="background:${lvEsc(p.color || LV_COLORS[i % 8])}">${lvEsc(p.emoji || "🔊")}</span><b>${lvEsc(p.name)}</b></button>`).join("")}</div>`
    : `<p class="lv-muted">No sounds yet. Add a few on the Soundboard tab.</p>`}`;
  if (box.dataset.html === html) return;
  box.dataset.html = html;
  box.innerHTML = html;
  box.querySelectorAll(".lvs-pad").forEach((b) => b.onclick = () => lvPlayPad(+b.dataset.i));
}

// (3.10.1) Esc finishes Edit layout in Stream mode too, like it does in the normal console.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && LVS.edit && !document.querySelector(".modal:not([hidden])")) lvStageEdit(false);
});
