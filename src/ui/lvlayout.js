// (2.34.0) Customize the Live console: move cards, make them wider or narrower, take them off or add them back.
// The console is one 12-column grid (#lvGrid). Each card says how many columns it takes; their height is
// measured, so cards of different heights pack together like bricks. Remembered on this PC (pref lvLayout).
// Uses $, loadPref/savePref from app.js, LV and lvDrawConsole() from livecon.js.

const LV_CARDS = [
  { id: "info", name: "Title & game", desc: "Your Twitch title, game and tags, and a button to change them.", w: 12 },
  { id: "nums", name: "Numbers", desc: "Watching now, most this stream, chat speed, followers and subs.", w: 12 },
  { id: "preview", name: "Preview", desc: "Your stream with sound, the way viewers see it.", w: 8 },
  { id: "chat", name: "Chat", desc: "Twitch and YouTube chat, with writing and mod tools.", w: 4 },
  { id: "raid", name: "Raid a friend", desc: "While you're live, your friends who stream right now, with a Raid button. Hidden when none are live.", w: 4 },
  { id: "ads", name: "Ad timer", desc: "When your next Twitch ad comes, and run or snooze it at a good moment.", w: 4 },
  { id: "graph", name: "Watching graph", desc: "Viewers over time, with raids marked.", w: 8 },
  { id: "health", name: "Stream health", desc: "Upload speed, dropped frames, CPU, graphics card and recording.", w: 8 },
  { id: "multi", name: "Multistream", desc: "Send your stream to Twitch, YouTube, Kick and TikTok at once, with an upload check.", w: 8 },
  { id: "goals", name: "Goals", desc: "Goals for this stream, with progress bars.", w: 4 },
  { id: "events", name: "What happened", desc: "Follows, subs, raids and Super Chats as they come in.", w: 4 },
  { id: "obs", name: "OBS", desc: "OBS's live picture, scene buttons, sound meters, recording and replays.", w: 8 },
  { id: "clips", name: "Clips", desc: "Clip the last moments with one button or a hotkey, even in a game.", w: 4 },
  { id: "modes", name: "Chat modes", desc: "Slow mode, followers-only, emote-only, subs-only and Shield Mode.", w: 4 },
  { id: "newbies", name: "New chatters", desc: "People chatting for the very first time, so you can welcome them.", w: 4 },
  { id: "gamedetect", name: "Game auto-detect", desc: "Your Twitch game changes by itself to the game you're playing.", w: 4 },
  { id: "earn", name: "Earnings", desc: "A rough estimate of what this stream and this month made from subs, bits and ads.", w: 4 },
  { id: "mic", name: "Mic sound", desc: "Pro mic filters in OBS with one click: less noise, even volume, no clipping.", w: 4 },
  { id: "sounds", name: "Soundboard", desc: "Your soundboard's buttons, to play a sound with one click.", w: 4, later: true },
  { id: "costream", name: "Co-stream", desc: "Streaming with friends? See their Twitch chats in your Chat card, mixed in or side by side.", w: 4 },
];
const LV_CARD = Object.fromEntries(LV_CARDS.map((c) => [c.id, c]));
const LV_WIDTHS = [3, 4, 5, 6, 7, 8, 9, 12];
const LV_CHAT_HEIGHTS = { s: "Short", m: "Medium", l: "Tall" };
const LV_ROW = 4;  // px per grid row (the bricks are measured in these)
const LV_GAP = 16;
const LVL = { editing: false, observer: null, drag: null, redraws: null, toolsSoon: 0 };
const LVL_ICONS = {
  grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
  less: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h5M15 12h5M7 9l3 3-3 3M17 9l-3 3 3 3"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>',
  height: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};

// (3.0) A new console starts calm with these cards; the rest wait in Customize > Add a card.
// Layouts saved before 3.0 start over once with this (v: 3).
const LV_START = ["info", "nums", "health", "chat", "raid", "obs"];

function lvLayout() {
  let saved = loadPref("lvLayout") || {};
  if (saved.v !== 3) saved = { chatH: saved.chatH, known: LV_CARDS.map((c) => c.id), order: LV_START, off: LV_CARDS.map((c) => c.id).filter((id) => !LV_START.includes(id)) };
  const known = Array.isArray(saved.known) ? saved.known : null;
  let order = Array.isArray(saved.order) ? saved.order.filter((id, i, all) => LV_CARD[id] && all.indexOf(id) === i) : LV_CARDS.map((c) => c.id);
  const off = Array.isArray(saved.off) ? saved.off.filter((id) => LV_CARD[id]) : [];
  // Cards that came with an update show up once, where they'd be in a fresh layout.
  for (const c of LV_CARDS) {
    if (c.later && !order.includes(c.id) && !off.includes(c.id)) off.push(c.id);
    else if (!order.includes(c.id) && !off.includes(c.id) && (!known || !known.includes(c.id))) order.splice(LV_CARDS.indexOf(c), 0, c.id);
  }
  order = order.filter((id) => !off.includes(id));
  return { order, off, w: saved.w || {}, chatH: LV_CHAT_HEIGHTS[saved.chatH] ? saved.chatH : "l" };
}
function lvLayoutSave(l) {
  savePref("lvLayout", { v: 3, order: l.order, off: l.off, w: l.w, chatH: l.chatH, known: LV_CARDS.map((c) => c.id) });
}
function lvWidth(l, id) { const w = +l.w[id]; return LV_WIDTHS.includes(w) ? w : LV_CARD[id].w; }
const lvSlot = (id) => document.querySelector(`#lvGrid > [data-c="${id}"]`);

// Called when the console is built: put the cards in place and keep their heights measured.
function lvLayoutInit() {
  if (LVL.observer) LVL.observer.disconnect();
  LVL.observer = new ResizeObserver((entries) => { entries.map((e) => [e.target, e.target.getBoundingClientRect()]).forEach(([el, r]) => lvFit(el, r)); });
  for (const el of $("lvGrid").children) LVL.observer.observe(el);
  // (2.43.1) Cards draw themselves again with each update, which took their Customize bar (dots, sizes,
  // X) away after a second or two. Put it back whenever a card redraws while customizing.
  if (LVL.redraws) LVL.redraws.disconnect();
  LVL.redraws = new MutationObserver(() => {
    if (!LVL.editing || LVL.toolsSoon) return;
    LVL.toolsSoon = requestAnimationFrame(() => {
      LVL.toolsSoon = 0;
      const grid = $("lvGrid");
      if (LVL.editing && grid) lvDrawCustom(lvLayout());
    });
  });
  for (const el of $("lvGrid").children) LVL.redraws.observe(el, { childList: true });
  if ($("lvcReset")) $("lvcReset").onclick = () => { savePref("lvLayout", {}); lvLayoutApply(true); };
  lvLayoutApply();
  if (LVL.editing) lvLayoutEdit(true);
}

// How many 4px rows a card needs (its own height plus the gap below it).
// (3.4.2) Narrow cards get lvc-narrow / lvc-small, so their insides can stack instead of squeezing text.
function lvFit(el, r = el.getBoundingClientRect()) {
  const h = r.height;
  if (r.width) { el.classList.toggle("lvc-narrow", r.width < 380); el.classList.toggle("lvc-small", r.width < 270); }
  if (el.parentElement && el.parentElement.classList.contains("lv-stage")) return;  // (3.10.0) Stream mode places boxes itself
  el.style.gridRowEnd = h ? `span ${Math.max(1, Math.ceil((h + LV_GAP) / LV_ROW))}` : "";
  lvFillSoon();
}

// (3.25) No empty holes: a card with free space to its right (say a narrow card beside the chat) grows into it.
// Only on screen: the saved sizes stay as they are, and Customize shows the real ones.
function lvFillSoon() {
  if (LVL.fillSoon) return;
  LVL.fillSoon = requestAnimationFrame(() => { LVL.fillSoon = 0; lvFill(); });
}
function lvFill() {
  const grid = $("lvGrid");
  if (!grid || !grid.classList.contains("lv-board") || (typeof LVS !== "undefined" && LVS.on)) return;
  const cards = [...grid.children].filter((el) => el.dataset.c);
  cards.forEach((el) => { el.style.gridColumn = ""; });
  const g = grid.getBoundingClientRect();
  const colW = (g.width - 11 * LV_GAP) / 12;
  if (LVL.editing || colW <= 0) return;  // (Customize shows the real sizes)
  const boxes = cards.map((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const c0 = Math.round((r.left - g.left) / (colW + LV_GAP)), n = Math.round((r.width + LV_GAP) / (colW + LV_GAP));
    // (the rows it holds in the grid, not its height right now: they differ for a moment while it grows)
    const span = +(/span (\d+)/.exec(el.style.gridRowEnd) || [])[1] || Math.ceil((r.height + LV_GAP) / LV_ROW);
    return { el, c0, c1: c0 + n, top: r.top, bottom: r.top + span * LV_ROW - 1 };
  }).filter(Boolean);
  for (const b of boxes) {
    let end = b.c1;
    while (end < 12 && !boxes.some((o) => o !== b && o.c0 <= end && end < o.c1 && o.top < b.bottom && b.top < o.bottom)) end++;
    if (end > b.c1) { b.el.style.gridColumn = `${b.c0 + 1} / ${end + 1}`; b.c1 = end; }
  }
}

function lvLayoutApply(animate) {
  const grid = $("lvGrid");
  if (!grid) return;
  if (typeof LVS !== "undefined" && LVS.on) return lvStageApply();  // (3.10.0)
  const l = lvLayout();
  const move = () => {
    for (const id of l.order) { const el = lvSlot(id); if (el) grid.append(el); }
    for (const c of LV_CARDS) {
      const el = lvSlot(c.id);
      if (!el) continue;
      if (!l.order.includes(c.id)) grid.append(el);
      el.classList.toggle("lv-off", !l.order.includes(c.id));
      el.style.setProperty("--w", lvWidth(l, c.id));
    }
    grid.dataset.chat = l.chatH;
  };
  if (animate) lvFlip(move); else move();
  [...grid.children].map((el) => [el, el.getBoundingClientRect()]).forEach(([el, r]) => lvFit(el, r)); // (all measured first)
  if (LVL.editing) lvDrawLayoutTools(l);
}

// ---------------------------------------------------------------- Customize mode

// (3.9.0) Customize is a calm panel on the right: switch cards on or off, pick a size, drag to reorder.
// The console stays visible next to it and changes as you go. (The old bars on every card are gone.)
// (4.0) The same panel as Home's (editpanel.js): switches, S/M/L, drag to change the order, Chat's height
// behind its arrow, and "+ Add a card" opens a gallery with a picture of each card.
function lvLayoutEdit(on) {
  if (!on) { if (LVL.editing && typeof VHEdit !== "undefined" && VHEdit.isOpen()) VHEdit.close(); else lvEditOff(); return; }
  const grid = $("lvGrid");
  if (!grid || LVL.editing) return;
  setTimeout(lvFillSoon, 0);
  LVL.editing = true;
  LVL.sess = [...lvLayout().order];
  grid.classList.add("lv-editing");
  $("liveTab").classList.add("lv-customizing");
  if ($("lvCbar")) $("lvCbar").hidden = true;
  VHEdit.open(LV_EDIT);
  try { if (typeof lvDrawConsole === "function") lvDrawConsole([]); } catch (e) { console.error(e); }  // (3.0) signed-out cards show or step aside
  try { lvLayoutApply(); } catch (e) { console.error(e); }  // (a card that fails to fit must not keep you stuck in Customize)
}
function lvEditOff() {
  setTimeout(lvFillSoon, 0);
  if (LVL.drag) lvDragEnd();
  LVL.editing = false;
  LVL.sess = null;
  LV_EDIT.land(null);
  LV_EDIT.hover(null);
  const grid = $("lvGrid");
  if (grid) grid.classList.remove("lv-editing");
  if ($("liveTab")) $("liveTab").classList.remove("lv-customizing");
  try { if (typeof lvDrawConsole === "function") lvDrawConsole([]); } catch (e) { console.error(e); }
  try { lvLayoutApply(); } catch (e) { console.error(e); }
}

const LV_PRESETS = [
  { id: "simple", name: "Simple", sub: "The basics", cards: LV_START },
  { id: "gaming", name: "Gaming", sub: "+ clips, ads, events", cards: ["info", "nums", "health", "chat", "obs", "clips", "ads", "events"] },
  { id: "all", name: "Everything", sub: "All cards", cards: ["info", "nums", "health", "chat", ...LV_CARDS.map((c) => c.id).filter((id) => !["info", "nums", "health", "chat"].includes(id))] },
];
const LV_SIZES = [[4, "Narrow"], [8, "Wide"], [12, "Full"]];

function lvSizeOf(l, id) {
  const w = lvWidth(l, id);
  return w >= 10 ? 12 : w >= 6 ? 8 : 4;
}

const LV_CAT = { info: "Stream", nums: "Stream", preview: "Stream", graph: "Stream", health: "Stream", multi: "Stream", obs: "Stream", earn: "Stream",
  chat: "Chat", modes: "Chat", newbies: "Chat", events: "Chat", costream: "Chat" };
const LV_KIND = { info: "list", nums: "number", preview: "video", chat: "chat", raid: "people", ads: "number", graph: "graph", health: "meters",
  multi: "list", goals: "meters", events: "list", obs: "video", clips: "thumbs", modes: "chips", newbies: "people", earn: "number", mic: "meters", sounds: "chips", costream: "chat" };
const LV_SIZE_KEYS = [[4, "S", "Narrow"], [8, "M", "Wide"], [12, "L", "Full width"]];

const LV_EDIT = {
  title: "Customize console", sub: "Switch cards on or off, pick a size, and drag to change the order.", noun: "card", nouns: "cards", listTitle: "On your console",
  cats: ["Stream", "Chat", "Tools"],
  get page() { return $("liveTab"); },
  presets() {
    const on = lvLayout().order.filter((id) => LV_CARD[id]);
    return LV_PRESETS.map((p) => ({ id: p.id, name: p.name, on: p.cards.length === on.length && p.cards.every((id) => on.includes(id)) }));
  },
  usePreset(id) {
    const p = LV_PRESETS.find((q) => q.id === id);
    lvLayoutChange((x) => { x.order = [...p.cards]; x.off = LV_CARDS.map((c) => c.id).filter((k) => !p.cards.includes(k)); });
    LVL.sess = [...p.cards];
  },
  rows() {
    const l = lvLayout();
    return (LVL.sess || []).filter((id) => LV_CARD[id]).map((id) => ({ id, name: LV_CARD[id].name, desc: LV_CARD[id].desc, on: l.order.includes(id),
      size: lvSizeOf(l, id), sizes: id === "chat" ? null : LV_SIZE_KEYS, opts: id === "chat",
      note: id === "chat" ? `Height: ${LV_CHAT_HEIGHTS[l.chatH]}` : "" }));
  },
  toggle(id, on) {
    lvLayoutChange((x) => {
      if (!on) { x.order = x.order.filter((k) => k !== id); if (!x.off.includes(id)) x.off.push(id); return; }
      x.off = x.off.filter((k) => k !== id);
      if (x.order.includes(id)) return;
      const before = LVL.sess.slice(0, LVL.sess.indexOf(id));
      let at = 0;
      x.order.forEach((k, i) => { if (before.includes(k)) at = i + 1; });
      x.order.splice(at, 0, id);
    });
  },
  size: (id, k) => lvLayoutChange((x) => { x.w[id] = +k; }),
  order(ids) { LVL.sess = ids; lvLayoutChange((x) => { x.order = [...ids.filter((id) => x.order.includes(id)), ...x.order.filter((id) => !ids.includes(id))]; }); },
  add(id) {
    if (LVL.sess.includes(id)) LV_EDIT.toggle(id, true); // (a card switched off here comes back in its own spot)
    else { LVL.sess.push(id); lvLayoutChange((x) => { x.off = x.off.filter((k) => k !== id); if (!x.order.includes(id)) x.order.push(id); }); }
    const el = lvSlot(id);
    if (el) setTimeout(() => el.scrollIntoView({ block: "nearest", behavior: VHM && VHM.calm() ? "auto" : "smooth" }), 380);
  },
  catalog() {
    const on = lvLayout().order;
    return LV_CARDS.map((c) => ({ id: c.id, name: c.name, desc: c.desc, cat: LV_CAT[c.id] || "Tools", kind: LV_KIND[c.id] || "list", on: on.includes(c.id) }));
  },
  hover(id) {
    document.querySelectorAll("#lvGrid > .vhe-hl").forEach((el) => el.classList.remove("vhe-hl"));
    const el = id && lvSlot(id);
    if (el) el.classList.add("vhe-hl");
  },
  // Where a new card would land: a dashed outline at the end of the console.
  land(id) {
    const grid = $("lvGrid");
    let box = grid && grid.querySelector(":scope > .vhe-land");
    if (!id || !grid) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement("div"); box.className = "vhe-land"; }
    const last = [...grid.querySelectorAll(":scope > [data-c]:not(.lv-off):not([hidden])")].pop();
    if (last) last.after(box); else grid.prepend(box);
    const h = id === "chat" || id === "preview" || id === "obs" ? 220 : 130;
    Object.assign(box.style, { gridColumn: `span ${lvWidth(lvLayout(), id)}`, height: h + "px", gridRowEnd: `span ${Math.ceil((h + LV_GAP) / LV_ROW)}` });
    box.textContent = `${LV_CARD[id].name} goes here`;
    const r = box.getBoundingClientRect();
    if (r.bottom > innerHeight - 20 || r.top < 0) box.scrollIntoView({ block: "nearest", behavior: VHM && VHM.calm() ? "auto" : "smooth" });
  },
  opts(id, box) {
    const row = document.createElement("div");
    row.className = "vhe-chiprow";
    const draw = () => {
      const l = lvLayout();
      row.innerHTML = Object.entries(LV_CHAT_HEIGHTS).map(([k, n]) => `<button type="button" class="vhe-chip${l.chatH === k ? " on" : ""}" data-h="${k}">${n}</button>`).join("");
      row.querySelectorAll("button").forEach((b) => b.onclick = () => { lvLayoutChange((x) => { x.chatH = b.dataset.h; }); draw(); });
    };
    const p = document.createElement("p");
    p.textContent = "How tall the chat is.";
    box.append(p, row);
    draw();
  },
  snap: () => ({ l: JSON.parse(JSON.stringify(lvLayout())), s: [...(LVL.sess || [])] }),
  restore(s) { LVL.sess = [...s.s]; lvLayoutSave(s.l); lvLayoutApply(true); },
  reset() { savePref("lvLayout", {}); lvLayoutApply(true); LVL.sess = [...lvLayout().order]; },
  done: () => lvEditOff(),
};

// The panel draws itself again after every change (and when a card redraws).
function lvDrawCustom() {
  if (LVL.editing && typeof VHEdit !== "undefined" && VHEdit.isOpen()) VHEdit.draw();
}

// While customizing, a card can be dragged by any part of it, and a click finds its row in the panel.
document.addEventListener("pointerdown", (e) => {
  if (!LVL.editing || !e.target.closest) return;
  const el = e.target.closest("#lvGrid > [data-c]");
  if (el && !el.classList.contains("lv-off")) { LVL.snap = LV_EDIT.snap(); LVL.moved = false; lvDragStart(e, el); }
});

function lvlToolButton(icon, title, onclick, cls = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "lv-tool " + cls;
  b.innerHTML = icon;
  b.title = title;
  b.onclick = onclick;
  return b;
}

function lvDrawLayoutTools(l) {
  return lvDrawCustom(l);  // (3.9.0) the panel replaces the bars on each card
}

function lvDrawLayoutToolsOld(l) {
  for (const c of LV_CARDS) {
    const el = lvSlot(c.id);
    if (!el) continue;
    let tools = el.querySelector(":scope > .lv-tools");
    if (!tools) {
      tools = document.createElement("div");
      tools.className = "lv-tools";
      el.prepend(tools);
    }
    const w = lvWidth(l, c.id), i = LV_WIDTHS.indexOf(w);
    const grip = lvlToolButton(LVL_ICONS.grip, "Drag to move", null, "grip");
    grip.addEventListener("pointerdown", (e) => lvDragStart(e, el));
    const name = document.createElement("span");
    name.className = "lv-tool-name";
    name.textContent = c.name;
    const parts = [grip, name, document.createElement("i")];
    parts[2].className = "sp";
    const less = lvlToolButton(LVL_ICONS.less, "Narrower", () => lvLayoutChange((x) => { x.w[c.id] = LV_WIDTHS[Math.max(0, i - 1)]; }));
    const more = lvlToolButton(LVL_ICONS.more, "Wider", () => lvLayoutChange((x) => { x.w[c.id] = LV_WIDTHS[Math.min(LV_WIDTHS.length - 1, i + 1)]; }));
    less.disabled = i <= 0;
    more.disabled = i >= LV_WIDTHS.length - 1;
    const size = document.createElement("span");
    size.className = "lv-tool-size";
    size.textContent = w === 12 ? "Full" : `${Math.round(w / 12 * 100)}%`;
    parts.push(less, size, more);
    if (c.id === "chat") {
      const keys = Object.keys(LV_CHAT_HEIGHTS);
      parts.push(lvlToolButton(LVL_ICONS.height, `Height: ${LV_CHAT_HEIGHTS[l.chatH]} (click to change)`,
        () => lvLayoutChange((x) => { x.chatH = keys[(keys.indexOf(x.chatH) + 1) % keys.length]; }), "tall"));
    }
    parts.push(lvlToolButton(LVL_ICONS.x, "Take it off", () => lvLayoutChange((x) => { x.order = x.order.filter((id) => id !== c.id); x.off.push(c.id); }), "x"));
    tools.replaceChildren(...parts);
  }
  // The tray: cards you took off, to add back.
  let tray = $("lvTray");
  const off = LV_CARDS.filter((c) => !l.order.includes(c.id));
  if (!tray) {
    tray = document.createElement("div");
    tray.id = "lvTray";
    tray.className = "lv-tray";
    $("lvGrid").after(tray);
  }
  tray.innerHTML = `<h3>Add a card</h3>${off.length ? "" : `<p class="lv-muted">Every card is on the console.</p>`}<div class="lv-tray-list"></div>`;
  tray.querySelector(".lv-tray-list").replaceChildren(...off.map((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hw-pick";
    b.innerHTML = `<span class="hw-pick-plus">${LVL_ICONS.plus}</span><span class="hw-pick-text"><b></b><small></small></span>`;
    b.querySelector("b").textContent = c.name;
    b.querySelector("small").textContent = c.desc;
    b.onclick = () => lvLayoutChange((x) => { x.off = x.off.filter((id) => id !== c.id); x.order.push(c.id); });
    return b;
  }));
}

function lvLayoutChange(change) {
  const l = lvLayout();
  change(l);
  lvLayoutSave(l);
  lvLayoutApply(true);
}

// (2.43.1) Done works even if the console was drawn again since Customize opened.
document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#lvcDone")) lvLayoutEdit(false); });

// Cards glide to their new places (note where they were, move, then slide from there).
function lvFlip(move) {
  // (3.22.0) FLIP with a soft spring: cards glide from their old spot to the new one, and a card that was
  // just switched on rises in. Only transform and opacity; off with "reduce motion" and the flat look.
  const grid = $("lvGrid");
  const cards = [...grid.children];
  const before = new Map(cards.map((el) => [el, { r: el.getBoundingClientRect(), off: el.classList.contains("lv-off") || el.hidden }]));
  move();
  cards.map((el) => [el, el.getBoundingClientRect()]).forEach(([el, r]) => lvFit(el, r)); // (all measured first)
  if (typeof VHM !== "undefined" ? VHM.calm() : (typeof reduceMotion !== "undefined" && reduceMotion.matches)) return;
  for (const el of cards) {
    const a = before.get(el), b = el.getBoundingClientRect();
    if (!b.width || el.classList.contains("lv-dragging")) continue;
    if ((a.off || !a.r.width) && !el.classList.contains("lv-off")) {
      el.animate([{ opacity: 0, transform: "translateY(10px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.25, 1.15, .45, 1)" });
      continue;
    }
    const dx = a.r.left - b.left, dy = a.r.top - b.top;
    if (!dx && !dy) continue;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 460, easing: "cubic-bezier(.25, 1.15, .45, 1)" });
  }
}

// ---------------------------------------------------------------- dragging a card by its dots

function lvDragStart(e, el) {
  if (e.button !== 0) return;
  e.preventDefault();
  el.classList.add("lv-dragging");
  LVL.drag = { el, last: 0 };
  document.documentElement.classList.add("hw-grabbing");
  addEventListener("pointermove", lvDragMove);
  addEventListener("pointerup", lvDragEnd, { once: true });
  addEventListener("pointercancel", lvDragEnd, { once: true });
}

function lvDragMove(e) {
  const d = LVL.drag;
  if (!d) return;
  const page = $("liveTab").closest("main") || document.scrollingElement;
  if (e.clientY < 60) page.scrollTop -= 14; else if (e.clientY > innerHeight - 60) page.scrollTop += 14;
  if (Date.now() - d.last < 80) return;
  const grid = $("lvGrid");
  for (const el of grid.querySelectorAll(":scope > [data-c]:not(.lv-off):not([hidden]):not(.lv-dragging)")) {
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
    const after = r.width > grid.clientWidth * 0.8 ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
    const target = after ? el.nextElementSibling : el;
    if (target === d.el || target === d.el.nextElementSibling) return;
    d.last = Date.now();
    LVL.moved = true;
    lvFlip(() => grid.insertBefore(d.el, target));
    return;
  }
}

function lvDragEnd() {
  const d = LVL.drag;
  LVL.drag = null;
  removeEventListener("pointermove", lvDragMove);
  document.documentElement.classList.remove("hw-grabbing");
  if (!d) return;
  d.el.classList.remove("lv-dragging");
  const l = lvLayout();
  l.order = [...$("lvGrid").querySelectorAll(":scope > [data-c]:not(.lv-off)")].map((el) => el.dataset.c).filter((id) => LV_CARD[id]);
  lvLayoutSave(l);
  if (!LVL.sess || typeof VHEdit === "undefined") return;
  if (!LVL.moved) return VHEdit.focus(d.el.dataset.c);
  LVL.sess = [...l.order, ...LVL.sess.filter((id) => !l.order.includes(id))];
  VHEdit.remember(`Moved ${LV_CARD[d.el.dataset.c].name}`, LVL.snap);
}

// (a safety net, called with every redraw: measure every card again)
function lvRefit() {
  const grid = $("lvGrid");
  // (4.0) All measured first, then changed: measuring one card after changing the last laid the page out each time
  if (grid && !$("liveTab").hidden) [...grid.children].map((el) => [el, el.getBoundingClientRect()]).forEach(([el, r]) => lvFit(el, r));
}
