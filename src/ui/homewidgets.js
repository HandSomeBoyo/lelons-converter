// Home widgets: Home is a grid of widgets you pick yourself and drag around (Customize at the top).
// (3.0) The grid has 3 columns. A widget is small (1 column), medium (2) or large (the whole row).
// Drag one anywhere: it snaps to the nearest column, and every widget slides up as far as it can,
// so there are no holes. Ready-made layouts (Classic, Right now, Two columns, You first) are a click away.
// Each widget is a <div class="hw" data-w="..."> in #homeWidgets. This file places, sizes and moves
// those, and draws the widgets that home.js doesn't (right now, calls, game sales, your channel,
// recent docs, boards due, notifications, crew this week, projects). The layout is remembered per account on this PC.
// Uses $, api() from app.js, loadPref()/savePref() from theme.js, setChildren()/keptNode() from motion.js,
// sfxUser()/avatarEl()/sfxAgo()/openLogin() from sfx.js, showTab() from images.js, shortNumber() from home.js,
// openChat()/chatGroups/chatPrivate/unreadIn() from chat.js, call/callLiveGroups/callJoin()/callIsLive() from call.js,
// gmGames/gmOnSale/gmPrice from games.js, docsLocal/docsCollab from docs.js, noteData/noteRow()/noteToggle()
// from notify.js, qkOpenDoc()/qkOpenBoard()/qkOpenGame() from quick.js, liveNow/liveWatch() from live.js,
// statsSeries() from stats.js, openPj()/pjStageName()/pjKindName()/pjEventText() from projects.js.

// size: the size it gets when added. sizes: the ones you may pick (s, m, l). login: only when logged in.
const HW_ALL = ["s", "m", "l"];
const HW_WIDGETS = [
  { id: "now", name: "Right now", desc: "Who's live, who's online, unread chats and calls, in one row.", size: "l", sizes: ["m", "l"], login: true },
  { id: "start", name: "Shortcuts", desc: "Buttons for the things you do most. You pick which.", size: "l", sizes: ["m", "l"] },
  { id: "live", name: "Live now", desc: "Friends streaming right now.", size: "l", sizes: ["m", "l"], login: true },
  { id: "paste", name: "Convert or search", desc: "Paste a link to convert it, or type to find anything.", size: "l", sizes: ["m", "l"] },
  { id: "jump", name: "Pick up where you left off", desc: "The files, documents, boards and projects you used last.", size: "l", sizes: HW_ALL },
  { id: "servers", name: "Game servers", desc: "Your servers: who's playing, start one, copy the address.", size: "s", sizes: HW_ALL },
  { id: "channels", name: "Our channels", desc: "The crew's subscriber counters.", size: "l", sizes: HW_ALL },
  { id: "uploads", name: "Newest uploads", desc: "The newest videos from our channels.", size: "l", sizes: ["m", "l"] },
  { id: "online", name: "Who's online", desc: "Friends in the app right now.", size: "s", sizes: HW_ALL, login: true },
  { id: "activity", name: "Activity", desc: "New sounds, new people and new videos.", size: "m", sizes: HW_ALL, login: true },
  { id: "chat", name: "Live chat", desc: "The newest messages in the crew chat.", size: "s", sizes: HW_ALL, login: true },
  { id: "calls", name: "Calls", desc: "Calls going on in your groups, to jump in.", size: "s", sizes: ["s", "m"], login: true },
  { id: "since", name: "Since you were last here", desc: "What's new since you last opened VaultHub. Hides when there's nothing.", size: "l", sizes: ["m", "l"], login: true },
  { id: "twitch", name: "Your Twitch", desc: "Your Twitch channel: followers, subs, viewers and your latest streams.", size: "m", sizes: HW_ALL },
  { id: "crew", name: "Crew this week", desc: "Who gained the most subscribers in the last 7 days.", size: "s", sizes: HW_ALL },
  { id: "projects", name: "Projects", desc: "The video projects you're making with friends.", size: "m", sizes: HW_ALL, login: true },
  { id: "sales", name: "Game sales", desc: "Games on the Games list that are on sale.", size: "s", sizes: HW_ALL, login: true },
  { id: "mychannel", name: "Your channel", desc: "Subscribers, views and watch time of your own channel.", size: "m", sizes: HW_ALL },
  { id: "docs", name: "Recent docs", desc: "The documents you worked on last.", size: "s", sizes: HW_ALL },
  { id: "notes", name: "Notifications", desc: "The newest from the bell.", size: "s", sizes: HW_ALL },
  { id: "stats", name: "Your stats", desc: "Files converted, hours and your favorite format.", size: "s", sizes: HW_ALL },
  { id: "recent", name: "Recent downloads", desc: "The last things you converted.", size: "s", sizes: HW_ALL },
];
const HW_BY_ID = Object.fromEntries(HW_WIDGETS.map((w) => [w.id, w]));
const HW_SPAN = { s: 1, m: 2, l: 3 };
const HW_GAP = 12;

// The ready-made layouts: [widget, size, column (0-2, left out: wherever it fits best)]
const HW_PRESETS = [
  { id: "everyday", name: "Everyday", items: [["paste", "l"], ["start", "l"], ["now", "l"], ["since", "l"], ["live", "l"],
    ["servers", "s", 0], ["channels", "m", 1], ["uploads", "l"]] },
  { id: "clean", name: "Clean", items: [["now", "l"], ["since", "l"], ["live", "l"], ["paste", "l"], ["channels", "l"], ["uploads", "l"]] },
  { id: "classic", name: "Classic", items: [["start", "l"], ["live", "l"], ["paste", "l"], ["channels", "l"],
    ["activity", "m", 0], ["online", "s", 2], ["chat", "s", 2], ["crew", "s", 2], ["projects", "m", 0], ["sales", "s", 2],
    ["docs", "s", 0], ["stats", "s", 1], ["recent", "s", 2], ["uploads", "l"]] },
  { id: "now", name: "Right now", items: [["now", "l"], ["since", "l"], ["live", "l"], ["paste", "l"], ["channels", "l"],
    ["activity", "m", 0], ["online", "s", 2], ["chat", "s", 2], ["crew", "s", 2], ["projects", "m", 0], ["sales", "s", 2],
    ["docs", "s", 0], ["recent", "s", 2], ["uploads", "l"]] },
  { id: "columns", name: "Two columns", items: [["now", "l"], ["since", "l"], ["live", "l"], ["paste", "m", 0], ["online", "s", 2], ["twitch", "s", 2],
    ["channels", "m", 0], ["chat", "s", 2], ["notes", "s", 2], ["calls", "s", 2], ["crew", "s", 2], ["activity", "m", 0],
    ["sales", "s", 2], ["projects", "m", 0], ["docs", "s", 2], ["recent", "m", 0], ["stats", "s", 2], ["uploads", "l"]] },
  { id: "me", name: "You first", items: [["since", "l"], ["mychannel", "m", 0], ["twitch", "s", 2], ["paste", "l"], ["channels", "m", 0], ["crew", "s", 2],
    ["online", "s", 2], ["activity", "m", 0], ["chat", "s", 2], ["projects", "m", 0], ["docs", "s", 2], ["stats", "s", 2],
    ["recent", "s", 0], ["sales", "s", 1], ["uploads", "l"]] },
];
const hwPresetItems = (p) => p.items.map(([id, size, x]) => ({ id, size, x: x == null ? null : x }));
const HW_DEFAULT = HW_PRESETS[0];
// The Home everyone had before: whoever never changed it gets the new one (Your Twitch put itself on it, so that may be there too).
const HW_OLD_DEFAULT = "now,since,live,paste,channels";
const HW_OLD_EVERYDAY = "paste:l,start:l,now:l,since:l,live:l,jump:m,servers:s,online:s,channels:m,due:s"; // (the same for 3.24's)
// Widgets that came with an update are added to layouts made before it only if they're here (the rest wait in the tray).
const HW_ADD_NEW = ["now", "since", "servers"];
const HW_ICONS = {
  grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};

const hwSlot = (id) => id === "login" ? $("homeCrewOut") : document.querySelector(`#homeWidgets > .hw[data-w="${id}"]`);
const hwThere = (id) => !!document.querySelector(`#homeWidgets > .hw[data-w="${id}"]`); // (a widget whose part of the app isn't in this version)
const hwLoggedIn = () => typeof sfxUser === "function" && !!sfxUser();
const hwSizes = (w) => w.sizes || HW_ALL;
let hwEditing = false;

// ---------------------------------------------------------------- the layout: {items: [{id, size, x}]}

function hwKey() { return hwLoggedIn() ? "u:" + sfxUser().username.toLowerCase() : ""; }
function hwFix(it) {
  const w = HW_BY_ID[it.id];
  const size = hwSizes(w).includes(it.size) ? it.size : w.size;
  const x = Number.isInteger(it.x) ? Math.max(0, Math.min(it.x, 3 - HW_SPAN[size])) : null;
  return { id: it.id, size, x };
}
function hwLayout() {
  const saved = (loadPref("homeWidgets") || {})[hwKey()];
  let items;
  const kept = saved && Array.isArray(saved.items) ? saved.items.filter((it) => it.id !== "twitch") : null, known = (saved && saved.known) || [];
  if (kept && ((!known.includes("jump") && kept.map((it) => it.id).join() === HW_OLD_DEFAULT)
      || (!known.includes("uploads") && kept.map((it) => it.id + ":" + it.size).join() === HW_OLD_EVERYDAY))) {
    const tw = saved.items.some((it) => it.id === "twitch") ? [{ id: "twitch", size: "m", x: 0 }] : [];
    return { items: [...hwPresetItems(HW_DEFAULT), ...tw].map(hwFix), preset: tw.length ? "" : HW_DEFAULT.id };
  }
  if (saved && Array.isArray(saved.items)) items = saved.items;
  // (before 3.0) {order, wide}: the same widgets in the same order, wide ones large.
  else if (saved && Array.isArray(saved.order)) items = saved.order.map((id) => ({ id, size: saved.wide && saved.wide[id] ? "l" : null, x: null }));
  else items = hwPresetItems(HW_DEFAULT);
  items = items.filter((it, i, all) => it && HW_BY_ID[it.id] && all.findIndex((o) => o.id === it.id) === i).map(hwFix);
  // Widgets that came with an update are added once, where they'd be in a fresh layout.
  if (saved && Array.isArray(saved.known)) {
    HW_ADD_NEW.forEach((id, i) => {
      if (!saved.known.includes(id) && !items.some((it) => it.id === id)) items.splice(Math.min(i, items.length), 0, hwFix({ id, x: null }));
    });
  }
  // (3.25) Pick up where you left off put itself on Home in 3.24. It's off again; it waits in the tray.
  if (saved && !(saved.known || []).includes("uploads")) items = items.filter((it) => it.id !== "jump");
  // (3.25) Newest uploads used to be part of Our channels: whoever has that gets them as their own row, last.
  if (saved && !(saved.known || []).includes("uploads") && items.some((it) => it.id === "channels") && !items.some((it) => it.id === "uploads")) {
    items.push(hwFix({ id: "uploads", x: null }));
  }
  return { items, preset: saved ? saved.preset || "" : HW_DEFAULT.id };
}
function hwSave(layout) {
  const all = { ...(loadPref("homeWidgets") || {}) };
  all[hwKey()] = { items: layout.items, preset: layout.preset || "", known: HW_WIDGETS.map((w) => w.id) };
  savePref("homeWidgets", all);
}

// The widgets that show, in order. Logged out: the ones that need an account give way to one "Log in"
// card, after Our channels (or where the first of them was).
function hwShown(layout = hwLayout()) {
  const loggedIn = !!(homeData ? homeData.loggedIn : hwLoggedIn());
  const list = layout.items.filter((it) => hwThere(it.id));
  if (!loggedIn && !hwEditing) {
    const first = list.findIndex((it) => HW_BY_ID[it.id].login);
    if (first >= 0) {
      const ch = list.findIndex((it) => it.id === "channels");
      list.splice(ch >= 0 && ch >= first ? ch + 1 : first, 0, { id: "login", size: "l", x: 0 });
    }
  }
  return list;
}

// Put the widgets in place: each goes in its column (or where it fits best), as high as it can.
function hwPack(list, cols, heightOf) {
  const tops = new Array(cols).fill(0);
  const out = new Map();
  for (const it of list) {
    const span = Math.min(cols, HW_SPAN[it.size] || 1);
    const topAt = (c) => Math.max(...tops.slice(c, c + span));
    let x = it.x;
    if (cols === 2) x = null; // two columns: wherever there is room, so no holes
    if (x == null || cols === 1) {
      x = 0;
      for (let c = 1; c <= cols - span; c++) if (topAt(c) < topAt(x)) x = c;
    }
    x = Math.max(0, Math.min(x, cols - span));
    const top = topAt(x), h = heightOf(it.id);
    for (let c = x; c < x + span; c++) tops[c] = top + h + HW_GAP;
    out.set(it.id, { x, span, top, h });
  }
  out.height = Math.max(0, Math.max(0, ...tops) - HW_GAP);
  return out;
}

// The list with one widget a column wider, where that column is empty all the way beside it. null: nothing to widen.
function hwWiden(list) {
  for (const it of list) {
    const p = hwPos.get(it.id);
    const free = (c) => c >= 0 && c < hwCols && !list.some((o) => { const q = hwPos.get(o.id); return q.x <= c && c < q.x + q.span && q.top < p.top + p.h && p.top < q.top + q.h; });
    const right = free(p.x + p.span);
    if (p.span >= hwCols || !(right || free(p.x - 1))) continue;
    const wide = { ...it, size: p.span === 1 ? "m" : "l", x: right ? p.x : p.x - 1 };
    const rest = list.filter((o) => o !== it);
    let at = list.indexOf(it);
    // A whole row now: the narrower ones after it go first, so they still fit in beside the ones above.
    if (p.span + 1 === hwCols) while (at < rest.length && HW_SPAN[rest[at].size] < hwCols) at++;
    rest.splice(at, 0, wide);
    return rest;
  }
  return null;
}
// Where a column ends sooner than the one next to it, its widgets share the room that's left, so the bottoms line up.
function hwFill(list) {
  const all = list.map((it) => hwPos.get(it.id));
  const over = (a, b) => a.x < b.x + b.span && b.x < a.x + a.span;
  for (const p of all) {
    const below = all.filter((o) => o.top > p.top && over(o, p));
    const room = (below.length ? Math.min(...below.map((o) => o.top)) - HW_GAP : hwPos.height) - p.top - p.h;
    if (room < 1) continue;
    const stack = [p]; // it, and the ones right above it of the same width
    for (let up; (up = all.find((o) => o.x === p.x && o.span === p.span && Math.abs(o.top + o.h + HW_GAP - stack[0].top) < 1)); ) stack.unshift(up);
    stack.forEach((o, i) => { o.top += room * i / stack.length; o.h += room / stack.length; });
  }
}

// (3.25) The dunes: with Convert or search first, Home opens on a big picture. The box and the shortcuts are
// centered on it, then there's some room to see it, and the other widgets start below.
const HW_ON_SCENE = ["paste", "start"];
const hwHasScene = (list) => list.length > 0 && list[0].id === "paste" && list[0].size === "l";
// (4.0) Only a little room under the big box now: the dunes are behind the whole window, so no empty strip is needed to show them.
const hwSceneRoom = () => 28;
// (4.0) The picture itself is the one shared scene behind the whole window (pagedunes.js): it stands still while
// the page scrolls, the side bar folds or the widgets move, and fills the window all the way down.
addEventListener("resize", () => hwRelayout());
// A little dust blows off a shortcut when the mouse gets there.
const hwPuff = (el) => { if (typeof pageDunes !== "undefined" && pageDunes) pageDunes.puff(el); };
$("homeStart").addEventListener("pointerover", (e) => hwPuff(e.pointerType === "mouse" ? e.target.closest(".hm-key") : null));
$("homeStart").addEventListener("pointerleave", () => hwPuff(null));

let hwPos = new Map(), hwCols = 3, hwColW = 0, hwList = [];
function hwRender(list = hwShown()) {
  const grid = $("homeWidgets");
  hwList = list;
  if ($("homeTab").hidden) return; // (4.3.1) looked at first: measuring a closed Home cost a layout every step of sizing the window
  const width = grid.clientWidth;
  if (!width) return;
  const cols = width >= 760 ? 3 : width >= 460 ? 2 : 1;
  if (hwQuick(cols, width)) return;
  hwCols = cols;
  hwColW = (width - HW_GAP * (hwCols - 1)) / hwCols;
  hwFullAt = performance.now();
  const scene = hwHasScene(list);
  $("homeTab").classList.toggle("hm-hero", scene); // (first: it changes how tall things are)
  let visible = list.filter((it) => { const el = hwSlot(it.id); return el && !el.hidden && getComputedStyle(el).display !== "none"; });
  const place = () => {
    for (const it of visible) {
      const el = hwSlot(it.id), span = Math.min(hwCols, HW_SPAN[it.size]);
      el.style.width = span * hwColW + (span - 1) * HW_GAP + "px";
      el.style.minHeight = ""; // (measured as tall as it wants to be; hwFill makes it taller)
      el.dataset.size = it.size;
    }
    const heights = new Map(visible.map((it) => [it.id, hwSlot(it.id).offsetHeight]));
    hwPos = hwPack(visible, hwCols, (id) => heights.get(id));
  };
  // The ones on the picture have a place of their own, above the rest.
  const top = [];
  if (scene && !hwEditing) while (visible.length && HW_ON_SCENE.includes(visible[0].id) && visible[0].size === "l") top.push(visible.shift());
  const all = visible;
  visible = top;
  place();
  const topPos = hwPos, room = top.length ? hwPos.height + hwSceneRoom() : 0;
  visible = all;
  place();
  // (3.25) No empty space, except while you're arranging things yourself (or dragging one).
  if (!hwEditing && !hwDrag) {
    for (let wider; (wider = hwWiden(visible)); ) { visible = wider; place(); }
    hwFill(visible);
    for (const it of visible) hwSlot(it.id).style.minHeight = hwPos.get(it.id).h + "px";
  }
  if (top.length) {
    const height = room + hwPos.height;
    for (const p of hwPos.values()) p.top += room;
    for (const [id, p] of topPos) hwPos.set(id, p);
    hwPos.height = height;
  }
  for (const it of [...top, ...visible]) {
    const el = hwSlot(it.id), p = hwPos.get(it.id);
    // (3.22) placed with transform, so moving glides on the GPU (home.css springs it)
    el.style.transform = `translate3d(${p.x * (hwColW + HW_GAP)}px, ${p.top}px, 0)`;
  }
  grid.style.height = hwPos.height + "px";
  if (!grid.classList.contains("hw-ready")) requestAnimationFrame(() => grid.classList.add("hw-ready")); // glide from now on
}
// (4.3.1) While the window is being sized the boxes only stretch and slide with it (no measuring, so the window doesn't
// lay out Home three or four times a frame): a full placing a few times a second, and once more when you let go.
let hwFullAt = 0;
function hwQuick(cols, width) {
  if (typeof vhResizing !== "function" || !vhResizing() || hwEditing || hwDrag || cols !== hwCols || !hwPos.size) return false;
  if (performance.now() - hwFullAt > 250) return false;
  const colW = (width - HW_GAP * (cols - 1)) / cols;
  if (Math.abs(colW - hwColW) < .5) return true;
  hwColW = colW;
  for (const [id, p] of hwPos) {
    const el = hwSlot(id);
    if (!el || !p) continue;
    const span = Math.min(cols, p.span || 1);
    el.style.width = span * colW + (span - 1) * HW_GAP + "px";
    el.style.transform = `translate3d(${p.x * (colW + HW_GAP)}px, ${p.top}px, 0)`;
  }
  return true;
}
addEventListener("vh-resized", () => hwRelayout());
// Something got taller or shorter (new messages, a picture loaded, the window changed): place them again.
let hwRenderSoon = 0;
function hwRelayout() {
  if (hwRenderSoon) return;
  hwRenderSoon = requestAnimationFrame(() => { hwRenderSoon = 0; hwRender(hwDrag ? hwDrag.list : hwList.length ? hwList : undefined); });
}
const hwSizeWatch = new ResizeObserver(hwRelayout);
hwSizeWatch.observe($("homeWidgets"));
for (const el of $("homeWidgets").children) hwSizeWatch.observe(el);
// (a widget that was made taller doesn't change size when a row in it goes away)
new MutationObserver(hwRelayout).observe($("homeWidgets"), { childList: true, subtree: true });

// Show the widgets you picked (and that may show now), and place them.
function hwApply() {
  const layout = hwLayout();
  const loggedIn = !!(homeData ? homeData.loggedIn : hwLoggedIn());
  const on = new Set(layout.items.map((it) => it.id));
  for (const w of HW_WIDGETS) {
    const slot = hwSlot(w.id);
    if (!slot) continue;
    slot.classList.toggle("hw-off", !on.has(w.id));
    slot.classList.toggle("hw-needs-login", on.has(w.id) && !!w.login && !loggedIn);
  }
  const list = hwShown(layout);
  $("homeCrewOut").hidden = !list.some((it) => it.id === "login");
  hwRender(list);
  if (hwSess && typeof VHEdit !== "undefined") VHEdit.draw();
}

// (3.0) A widget with nothing to show hides (except in Customize), and comes back when it has something.
function hwMarkBlank(id, blank) {
  const slot = hwSlot(id);
  if (!slot || slot.classList.contains("hw-blank") === !!blank) return;
  slot.classList.toggle("hw-blank", !!blank);
  hwRelayout();
}
const hwBlankIf = (id, blank) => { hwMarkBlank(id, blank); return blank; };

// ---------------------------------------------------------------- Customize

// (4.0) Customize is one calm panel on the right (editpanel.js), the same as the Live console's. Home stays
// exactly as it will look and makes room for it; "+ Add a box" opens a gallery with a picture of each box.
// hwSess is the panel's list: the boxes on Home when it opened, plus the ones added since. A box you
// switch off keeps its row (dimmed), so switching it on again puts it back where it was.
let hwSess = null;
const HW_SIZE_NAMES = { s: ["S", "Small"], m: ["M", "Medium"], l: ["L", "Large"] };
const HW_CAT = { now: "Friends", live: "Friends", online: "Friends", activity: "Friends", chat: "Friends", calls: "Friends", projects: "Friends",
  channels: "Channels", uploads: "Channels", twitch: "Channels", crew: "Channels", mychannel: "Channels",
  servers: "Games", sales: "Games" };
const HW_KIND = { now: "people", start: "chips", live: "video", paste: "input", channels: "number", uploads: "thumbs", online: "people",
  chat: "chat", calls: "people", twitch: "number", crew: "graph", mychannel: "graph", stats: "number", sales: "thumbs" };
const hwSessFrom = (layout = hwLayout()) => layout.items.filter((it) => hwThere(it.id)).map((it) => it.id);
// (4.0 smooth pass) The page makes room at once now, so the boxes just glide to their new spots by themselves.
const hwSqueeze = () => {};

// Each box's own settings, behind the arrow on its row.
const HW_OPTS = {
  start: {
    has: () => true,
    draw(box) {
      const all = hwKeysAll();
      const chips = () => {
        const picked = hwKeysPicked();
        row.replaceChildren(...all.map((k) => {
          const on = picked.includes(k.id), b = hwEl("button", "vhe-chip" + (on ? " on" : ""));
          b.type = "button";
          b.innerHTML = k.icon;
          b.append(hwEl("span", "", k.label));
          b.setAttribute("aria-pressed", String(on));
          b.disabled = !on && picked.length >= HW_KEYS_MAX;
          b.onclick = () => { savePref("homeKeys", on ? picked.filter((id) => id !== k.id) : [...picked, k.id]); hwDrawKeys(); chips(); };
          return b;
        }));
      };
      const row = hwEl("div", "vhe-chiprow");
      box.append(hwEl("p", "", `Pick up to ${HW_KEYS_MAX} buttons.`), row);
      chips();
    },
  },
  channels: {
    has: () => !$("homeEditChannels").hidden,
    draw(box) {
      const b = hwEl("button", "vhe-btn", "Change channels");
      b.type = "button";
      b.onclick = () => $("homeEditChannels").click();
      box.append(hwEl("p", "", "Which YouTube channels the counters show, for everyone."), b);
    },
  },
};

const HW_EDIT = {
  page: $("homeTab"),
  title: "Customize Home", sub: "Switch boxes on or off, pick a size, and drag to change the order.", noun: "box", listTitle: "On your Home",
  cats: ["Friends", "Channels", "Tools", "Games"],
  presets: () => { const l = hwLayout(); return HW_PRESETS.map((p) => ({ id: p.id, name: p.name, on: l.preset === p.id })); },
  usePreset: (id) => { hwUsePreset(id); hwSess = hwSessFrom(); },
  rows() {
    const l = hwLayout(), loggedIn = hwLoggedIn();
    return hwSess.filter(hwThere).map((id) => {
      const w = HW_BY_ID[id], it = l.items.find((x) => x.id === id), slot = hwSlot(id);
      const note = !it ? "" : w.login && !loggedIn ? "Shows when you're logged in" : slot && slot.classList.contains("hw-blank") ? "Hidden until it has something to show" : "";
      return { id, name: w.name, desc: w.desc, on: !!it, size: it ? it.size : w.size, note,
        sizes: hwSizes(w).map((k) => [k, ...HW_SIZE_NAMES[k]]), opts: !!(HW_OPTS[id] && HW_OPTS[id].has()) };
    });
  },
  toggle(id, on) {
    hwChange((l) => {
      l.preset = "";
      if (!on) { l.items = l.items.filter((it) => it.id !== id); return; }
      if (l.items.some((it) => it.id === id)) return;
      const before = hwSess.slice(0, hwSess.indexOf(id));
      let at = 0;
      l.items.forEach((it, i) => { if (before.includes(it.id)) at = i + 1; });
      l.items.splice(at, 0, { id, size: HW_BY_ID[id].size, x: null });
    });
  },
  size: (id, k) => hwSetSize(id, k),
  // The new order (the one that moved goes where it fits best); boxes that aren't here keep their place at the end.
  hwOrdered(l, ids, moved) {
    const by = new Map(l.items.map((it) => [it.id, it]));
    return [...ids.filter((id) => by.has(id)).map((id) => (id === moved ? { ...by.get(id), x: null } : by.get(id))), ...l.items.filter((it) => !ids.includes(it.id))];
  },
  order(ids, moved) { hwSess = ids; hwChange((l) => { l.items = HW_EDIT.hwOrdered(l, ids, moved); l.preset = ""; }); },
  preview(ids, moved) { const l = hwLayout(); hwRender(hwShown({ ...l, items: HW_EDIT.hwOrdered(l, ids, moved) })); },
  add(id) { if (hwSess.includes(id)) return HW_EDIT.toggle(id, true); hwSess.push(id); hwAdd(id); }, // (a box switched off here comes back in its own spot)
  catalog() {
    const on = new Set(hwLayout().items.map((it) => it.id));
    return HW_WIDGETS.filter((w) => hwThere(w.id)).map((w) => ({ id: w.id, name: w.name, desc: w.desc, cat: HW_CAT[w.id] || "Tools", kind: HW_KIND[w.id] || "list", on: on.has(w.id) }));
  },
  hover(id) {
    document.querySelectorAll("#homeWidgets > .vhe-hl").forEach((el) => el.classList.remove("vhe-hl"));
    const slot = id && hwSlot(id);
    if (slot) slot.classList.add("vhe-hl");
  },
  land: (id) => hwLand(id),
  opts: (id, box) => HW_OPTS[id].draw(box),
  snap: () => ({ l: JSON.parse(JSON.stringify(hwLayout())), s: [...hwSess] }),
  restore(s) { hwSess = [...s.s]; hwSave(s.l); hwApply(); hwDrawAll(); },
  reset() { hwUsePreset(HW_DEFAULT.id); hwSess = hwSessFrom(); },
  done() {
    hwSess = null;
    hwLand(null);
    hwSqueeze();
    $("homeWidgets").classList.remove("hw-panel");
    hwApply();
  },
};

function hwSetEditing(on, gallery) {
  if (!on) { if (hwSess) VHEdit.close(); return; }
  if (!hwSess) {
    hwSess = hwSessFrom();
    hwSqueeze();
    $("homeWidgets").classList.add("hw-panel");
    VHEdit.open(HW_EDIT);
  }
  if (gallery) VHEdit.openGallery();
}

// Where a new box would land: a dashed outline on Home, under the boxes already there.
function hwLand(id) {
  const grid = $("homeWidgets");
  let box = grid.querySelector(":scope > .vhe-land");
  if (!id || !HW_BY_ID[id]) { if (box) box.remove(); return; }
  const w = HW_BY_ID[id], span = Math.min(hwCols, HW_SPAN[w.size]);
  const tops = new Array(hwCols).fill(0);
  for (const p of hwPos.values()) for (let c = p.x; c < p.x + p.span && c < hwCols; c++) tops[c] = Math.max(tops[c], p.top + p.h + HW_GAP);
  const topAt = (c) => Math.max(...tops.slice(c, c + span));
  let x = 0;
  for (let c = 1; c <= hwCols - span; c++) if (topAt(c) < topAt(x)) x = c;
  const top = topAt(x), slot = hwSlot(id), h = Math.max(96, Math.min(220, (slot && slot.offsetHeight) || 120));
  if (!box) { box = hwEl("div", "vhe-land"); grid.append(box); }
  box.textContent = `${w.name} goes here`;
  const at = `translate3d(${x * (hwColW + HW_GAP)}px, ${top}px, 0)`;
  Object.assign(box.style, { width: span * hwColW + (span - 1) * HW_GAP + "px", height: h + "px", transform: at });
  box.style.setProperty("--at", at);
  const r = box.getBoundingClientRect();
  if (r.bottom > innerHeight - 20 || r.top < 0) box.scrollIntoView({ block: "nearest", behavior: window.VHM && VHM.calm() ? "auto" : "smooth" });
}

// While the panel is open, a box on Home can be dragged by any part of it, and a click finds its row.
$("homeWidgets").addEventListener("pointerdown", (e) => {
  const slot = hwSess && e.target.closest("#homeWidgets > .hw");
  if (slot && slot.dataset.w !== "login") hwDragStart(e, slot);
});

function hwChange(change) {
  const layout = hwLayout();
  change(layout);
  layout.items = layout.items.map(hwFix);
  layout.preset = layout.preset || "";
  hwSave(layout);
  hwApply();
  hwDrawAll();
}
function hwAdd(id) {
  hwChange((l) => { l.items = [...l.items.filter((it) => it.id !== id), { id, size: HW_BY_ID[id].size, x: null }]; l.preset = ""; });
  const slot = hwSlot(id);
  if (slot) {
    slot.classList.add("hw-new"); setTimeout(() => slot.classList.remove("hw-new"), 900);
    // (3.22) the new widget springs in where it lands (scale/opacity: its place is the transform)
    if (window.VHM && !VHM.calm()) slot.animate([{ opacity: 0, scale: .92 }, { opacity: 1, scale: 1 }], { duration: 480, easing: VHM.SPRING });
    setTimeout(() => slot.scrollIntoView({ block: "nearest", behavior: "smooth" }), 380);
  }
}
let hwLeaving = new Set();
function hwRemove(id) {
  const go = () => { hwLeaving.delete(id); hwChange((l) => { l.items = l.items.filter((it) => it.id !== id); l.preset = ""; }); };
  const slot = hwSlot(id);
  if (hwLeaving.has(id)) return;
  // (3.22) it shrinks away first, then the others glide into its place
  if (!slot || !window.VHM || VHM.calm() || !slot.getClientRects().length) return go();
  hwLeaving.add(id);
  slot.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: .9 }], { duration: 200, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" })
    .finished.then(() => { go(); slot.getAnimations().forEach((a) => a.cancel()); }, go);
}
function hwSetSize(id, size) {
  hwChange((l) => { const it = l.items.find((x) => x.id === id); if (it && it.size !== size) { it.size = size; l.preset = ""; } });
}
function hwUsePreset(id) {
  const p = HW_PRESETS.find((x) => x.id === id);
  hwChange((l) => { l.items = hwPresetItems(p); l.preset = p.id; });
}

$("homeCustomize").addEventListener("click", () => hwSetEditing(true));
$("hwAddHint").addEventListener("click", () => hwSetEditing(true, true));

// ---------------------------------------------------------------- dragging a widget by its handle

// While you drag, the widget's spot (a dashed box) moves to where it would go, and the others slide out
// of the way. Where it goes: the column under the widget you're holding, before the first widget there
// whose middle is below the pointer.
let hwDrag = null;
function hwDragStart(e, slot) {
  if (e.button !== 0) return;
  e.preventDefault();
  const r = slot.getBoundingClientRect();
  const ghost = slot.cloneNode(true);
  ghost.removeAttribute("id");
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  ghost.className = slot.className + " hw-ghost";
  ghost.style.transform = ""; // (its place in the grid; the ghost is placed by left/top)
  Object.assign(ghost.style, { width: r.width + "px", height: r.height + "px", left: r.left + "px", top: r.top + "px" });
  document.body.append(ghost);
  slot.classList.add("hw-dragging");
  const id = slot.dataset.w;
  const list = hwShown();
  const others = list.filter((it) => it.id !== id);
  const heights = new Map(others.map((it) => [it.id, (hwPos.get(it.id) || {}).h || 0]));
  hwDrag = { slot, ghost, id, list, item: list.find((it) => it.id === id), others, snap: hwSess ? HW_EDIT.snap() : null,
    spots: hwPack(others.filter((it) => heights.get(it.id)), hwCols, (x) => heights.get(x)), dx: e.clientX - r.left, dy: e.clientY - r.top, key: "" };
  document.documentElement.classList.add("hw-grabbing");
  addEventListener("pointermove", hwDragMove);
  addEventListener("pointerup", hwDragEnd, { once: true });
  addEventListener("pointercancel", hwDragEnd, { once: true });
}

function hwDragMove(e) {
  const d = hwDrag;
  if (!d) return;
  d.ghost.style.left = e.clientX - d.dx + "px";
  d.ghost.style.top = e.clientY - d.dy + "px";
  // Scroll the page when near the top or bottom.
  const page = $("homeTab").closest("main") || document.scrollingElement;
  const edge = 60;
  if (e.clientY < edge) page.scrollTop -= 14; else if (e.clientY > innerHeight - edge) page.scrollTop += 14;
  const grid = $("homeWidgets").getBoundingClientRect();
  const span = Math.min(hwCols, HW_SPAN[d.item.size]);
  const left = e.clientX - d.dx - grid.left;
  let x = Math.max(0, Math.min(hwCols - span, Math.round(left / (hwColW + HW_GAP))));
  const y = e.clientY - grid.top;
  let at = d.others.length;
  for (let i = 0; i < d.others.length; i++) {
    const p = d.spots.get(d.others[i].id);
    if (!p || p.x >= x + span || p.x + p.span <= x) continue; // not in these columns
    if (p.top + p.h / 2 > y) { at = i; break; }
  }
  const key = x + ":" + at;
  if (key === d.key) return;
  d.key = key;
  // In a narrow window the columns are fewer: only the order changes.
  const col = hwCols === 3 ? (span === 3 ? 0 : x) : d.item.x;
  d.list = [...d.others.slice(0, at), { ...d.item, x: col }, ...d.others.slice(at)];
  hwRender(d.list);
}

function hwDragEnd() {
  const d = hwDrag;
  hwDrag = null;
  removeEventListener("pointermove", hwDragMove);
  document.documentElement.classList.remove("hw-grabbing");
  if (!d) return;
  const r = d.slot.getBoundingClientRect();
  d.ghost.classList.add("hw-ghost-drop");
  const grid = $("homeWidgets").getBoundingClientRect(), p = hwPos.get(d.id);
  const to = p ? { left: grid.left + p.x * (hwColW + HW_GAP), top: grid.top + p.top } : r;
  Object.assign(d.ghost.style, { left: to.left + "px", top: to.top + "px", width: r.width + "px", height: r.height + "px" });
  setTimeout(() => { d.ghost.remove(); d.slot.classList.remove("hw-dragging"); }, 220);
  if (!d.key) { if (hwSess) { hwRender(); VHEdit.focus(d.id); } return; }
  // The new order (and column); widgets that aren't on the page right now keep their place at the end.
  const layout = hwLayout();
  const placed = d.list.filter((it) => it.id !== "login");
  layout.items = [...placed, ...layout.items.filter((it) => !placed.some((p2) => p2.id === it.id))];
  layout.preset = "";
  hwSave(layout);
  if (hwSess) { // the panel's list follows; the move can be undone there
    const on = hwSessFrom(layout);
    hwSess = [...on, ...hwSess.filter((x) => !on.includes(x))];
    VHEdit.remember(`Moved ${HW_BY_ID[d.id].name}`, d.snap);
  }
  hwApply();
}

// ---------------------------------------------------------------- the widgets' own content

const hwOn = (id) => !$("homeTab").hidden && hwThere(id) && (hwEditing || hwLayout().items.some((it) => it.id === id));
const hwEl = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
const hwEmpty = (text, button, onclick) => {
  const box = hwEl("div", "hw-empty");
  box.append(hwEl("p", "home-muted", text));
  if (button) { const b = hwEl("button", "small-button", button); b.type = "button"; b.onclick = onclick; box.append(b); }
  return box;
};
// A row: a picture (or avatar), a title and a line under it, and maybe a button on the right.
function hwRow({ face, pic, title, sub, tag, tagKind, button, onclick, onbutton }) {
  const row = hwEl(onclick ? "button" : "div", "hw-row");
  if (onclick) { row.type = "button"; row.onclick = onclick; }
  if (face) row.append(face);
  else if (pic !== undefined) { const p = hwEl("span", "hw-pic"); if (pic) p.style.backgroundImage = `url("${pic}")`; row.append(p); }
  const text = hwEl("span", "hw-row-text");
  text.append(hwEl("b", "", title), hwEl("small", "", sub || ""));
  row.append(text);
  if (tag) row.append(hwEl("span", "hw-tag " + (tagKind || ""), tag));
  if (button) {
    const b = hwEl("span", "small-button hw-row-button", button);
    b.setAttribute("role", "button");
    b.onclick = (e) => { e.stopPropagation(); onbutton(); };
    row.append(b);
  }
  return row;
}

let hwWho = null;
function hwDrawAll() {
  if (hwWho !== hwKey()) { // logged in, out, or someone else: their own layout and their own lists
    hwWho = hwKey();
    hwDocsAt = hwGamesAt = hwChAt = hwJumpAt = hwSrvAt = 0;
    hwApply();
  }
  hwDrawNow();
  hwDrawKeys();
  hwDrawJump();
  hwDrawServers();
  hwDrawSince();
  hwTwOnce();
  hwDrawTwitch();
  hwDrawCalls();
  hwDrawCrew();
  hwDrawProjects();
  hwDrawSales();
  hwDrawChannel();
  hwDrawDocs();
  hwDrawNotes();
}

// ---- calls

function hwDrawCalls() {
  if (!hwOn("calls") || !hwLoggedIn()) return;
  const rows = [];
  const live = typeof callIsLive === "function" && callIsLive() && call.phase !== "incoming" ? call : null;
  if (live) {
    rows.push(hwRow({ face: avatarEl(live.pictureUrl, live.title || "?"), title: live.title || "A call",
      sub: live.phase === "joining" ? "Joining..." : "You're in this call", tag: "Live", tagKind: "live",
      onclick: () => openChat(live.key) }));
  }
  for (const g of (typeof callLiveGroups !== "undefined" ? callLiveGroups : [])) {
    if (live && live.id === g.room) continue;
    const group = (typeof chatGroups !== "undefined" ? chatGroups : []).find((x) => x.id === g.group) || {};
    rows.push(hwRow({ face: avatarEl(group.pictureUrl, group.name || "?", "group-avatar"), title: group.name || "A group call",
      sub: g.people === 1 ? "1 person in the call" : `${g.people} people in the call`,
      button: "Join", onbutton: () => callJoin(g.room, "g:" + g.group), onclick: () => openChat("g:" + g.group) }));
  }
  hwMarkBlank("calls", !rows.length);
  setChildren($("hwCalls"), rows.length ? rows : [hwEmpty("Nobody's in a call right now. Start one from any chat.", "Open the chat", () => openChat(""))]);
}
// (3.6.1) only while Home is the page you see: it redrew the call list on every page, every 4 seconds
setInterval(() => { if (!document.hidden && !$("homeTab").hidden) { hwDrawCalls(); hwDrawNow(); } }, 4000);
$("hwCallsOpen").addEventListener("click", () => openChat(""));

// ---- game sales

let hwGamesAt = 0;
async function hwDrawSales() {
  if (!hwOn("sales") || !hwLoggedIn()) return;
  const games = typeof gmGames !== "undefined" ? gmGames : [];
  if (!games.length && Date.now() - hwGamesAt > 10 * 60000) {
    hwGamesAt = Date.now();
    const res = await api("/api/games-list", {}).catch(() => null);
    if (res && res.ok && !gmGames.length) { gmGames = res.games; return hwDrawSales(); }
  }
  const sale = games.filter((g) => g.info && gmOnSale(g))
    .sort((a, b) => !!b.info.free - !!a.info.free || ((b.info.price || {}).discount || 0) - ((a.info.price || {}).discount || 0)).slice(0, 4);
  hwMarkBlank("sales", !sale.length);
  setChildren($("hwSales"), sale.length ? sale.map((g) => hwRow({
    pic: g.info.header || "", title: g.info.name,
    sub: g.info.free ? "Free right now" : [g.info.price.text ? "Now " + g.info.price.text : "", g.info.price.was ? "was " + g.info.price.was : ""].filter(Boolean).join(", "),
    tag: g.info.free ? "Free" : `-${g.info.price.discount}%`, tagKind: "sale", onclick: () => qkOpenGame(g.id) }))
    : [hwEmpty(games.length ? "Nothing on the Games list is on sale right now." : "No games on the list yet.", "Open Games", () => showTab("games"))]);
}
$("hwSalesOpen").addEventListener("click", () => showTab("games"));

// ---- your channel

let hwCh = null, hwChAt = 0;
async function hwDrawChannel() {
  if (!hwOn("mychannel")) return;
  if (Date.now() - hwChAt > (hwCh && hwCh.loading ? 5000 : 5 * 60000)) {
    hwChAt = Date.now();
    const res = await api("/api/ch-page", { days: 28 }).catch(() => null);
    if (res && res.ok) hwCh = res;
  }
  const box = $("hwChannel");
  if (!hwCh) return setChildren(box, [hwEmpty("Loading...")]);
  if (hwBlankIf("mychannel", hwCh.mode === "none")) return setChildren(box, [hwEmpty("Add your channel to see how it's doing.", "Add my channel", () => showTab("channel"))]);
  const c = hwCh.channel || {}, t = hwCh.totals || {};
  const head = hwEl("div", "hw-ch-head");
  head.append(avatarEl(c.avatar, c.name || "?"), hwEl("span", "hw-row-text"));
  head.lastChild.append(hwEl("b", "", c.name || "Your channel"), hwEl("small", "", hwCh.loading ? "Reading your channel..." : c.handle || ""));
  const nums = hwEl("div", "hw-ch-nums");
  const num = (label, n, change) => {
    const el = hwEl("div");
    el.append(hwEl("b", "", n == null ? "–" : shortNumber(n)), hwEl("span", "", label));
    if (typeof n === "number") el.firstChild.dataset.n = n;
    if (change) el.append(hwEl("small", change > 0 ? "up" : "down", (change > 0 ? "+" : "−") + shortNumber(Math.abs(change))));
    return el;
  };
  nums.append(num("subscribers", t.subs && t.subs.value, t.subs && t.subs.change),
    num("views", t.views && t.views.value, t.views && t.views.change),
    ...(t.watch ? [num("hours watched, 28 days", t.watch.value)] : [])); // (watch time needs Google sign-in)
  setChildren(box, [head, nums]);
  hmCountIn(nums, "ch");
}
$("hwChOpen").addEventListener("click", () => showTab("channel"));

// ---- recent docs

let hwDocsAt = 0;
async function hwDrawDocs() {
  if (!hwOn("docs")) return;
  const noShared = hwLoggedIn() && (typeof docsCollab === "undefined" || !docsCollab);
  if (Date.now() - hwDocsAt > (noShared ? 15000 : 2 * 60000)) {
    hwDocsAt = Date.now();
    const res = await api("/api/docs-list", { collab: hwLoggedIn() }).catch(() => null);
    if (res && res.ok) { docsLocal = res.local; if (res.collab) docsCollab = res.collab; }
  }
  const all = [
    ...(typeof docsLocal !== "undefined" ? docsLocal || [] : []).map((d) => ({ ...d, where: "local" })),
    ...((typeof docsCollab !== "undefined" && docsCollab && docsCollab.docs) || []).map((d) => ({ ...d, where: "collab" })),
  ];
  const when = (d) => typeof d.updated_at === "number" ? d.updated_at * 1000 : Date.parse(d.updated_at) || 0;
  const top = all.sort((a, b) => when(b) - when(a)).slice(0, 5);
  const kinds = { script: "Movie script", doc: "Document", pdf: "PDF" };
  hwMarkBlank("docs", !top.length);
  setChildren($("hwDocs"), top.length ? top.map((d) => hwRow({
    face: hwEl("span", "hw-doc-icon " + (d.where === "collab" ? "collab" : "")),
    title: d.title || "Untitled", sub: [kinds[d.kind] || "Document", d.where === "collab" ? "Shared" : "", when(d) ? sfxAgo(when(d)) : ""].filter(Boolean).join(" · "),
    onclick: () => qkOpenDoc(d.where, d.id) }))
    : [hwEmpty("No documents yet.", "Write one", () => showTab("docs"))]);
}
$("hwDocsOpen").addEventListener("click", () => showTab("docs"));

// ---- notifications

function hwDrawNotes() {
  if (!hwOn("notes") || typeof noteData === "undefined") return;
  const list = noteData.list.slice(0, 4);
  hwMarkBlank("notes", !list.length);
  setChildren($("hwNotes"), list.length ? list.map((n) => noteRow(n)) : [hwEmpty("Nothing new. Messages, invitations, sales and new POVs show up here.")]);
}
$("hwNotesOpen").addEventListener("click", (e) => { e.stopPropagation(); noteToggle(true); });
// The bell's list changes: the widget follows.
if (typeof noteDraw === "function") {
  const drawBell = noteDraw;
  noteDraw = function () { drawBell(); hwDrawNotes(); };
}

$("hwStatsHistory").addEventListener("click", () => showTab("history"));

// ---- right now: one row of what's going on

const hwNowIcons = {
  online: '<i class="online-dot"></i>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/></svg>',
  call: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>',
};
let hwNowSig = "";
async function hwDrawNow() {
  if (!hwOn("now")) return;
  if (!hwLoggedIn()) return hwMarkBlank("now", true); // (no empty strip while your account is still loading)
  hwDrawNowChips();
}
// "mira and jonas are online" when it's a few friends, else how many.
function hwOnlineText(online) {
  const me = hwLoggedIn() ? sfxUser().username : "", names = (online.people || []).map((p) => p.username).filter((n) => n !== me);
  const count = `${online.online} online`;
  if (!names.length || names.length > 2 || online.online > names.length + 2) return count;
  return names.length === 1 ? `${names[0]} is online` : `${names[0]} and ${names[1]} are online`;
}
function hwDrawNowChips() {
  const chips = [];
  const chip = (kind, html, text, onclick, hot) => chips.push({ kind, html, text, onclick, hot });
  const live = typeof liveNow !== "undefined" ? liveNow : [];
  if (live.length) {
    chip("live", '<i class="live-dot"></i>', live.length === 1 ? `${live[0].username} is live` : `${live.length} friends live`,
      () => live.length === 1 && typeof liveWatch === "function" ? liveWatch(live[0]) : $("homeLive") && $("homeLive").scrollIntoView({ block: "center", behavior: "smooth" }), true);
  }
  const online = (homeData && homeData.online) || { online: 0, people: [] };
  // (3.25) what has its own box on Home isn't shown here a second time
  if (!hwOn("online") && homeOthersOnline(online)) chip("online", hwNowIcons.online, hwOnlineText(online), () => openChat(""));
  if (typeof unreadIn === "function" && typeof chatPrivate !== "undefined") {
    const unread = (unreadIn("") ? 1 : 0) + chatPrivate.filter((p) => unreadIn(p.username)).length + chatGroups.filter((g) => unreadIn("g:" + g.id)).length;
    if (unread) chip("chat", hwNowIcons.chat, unread === 1 ? "1 unread chat" : `${unread} unread chats`, () => openChat(""), true);
  }
  const calls = typeof callLiveGroups !== "undefined" ? callLiveGroups.length : 0;
  if (calls) chip("call", hwNowIcons.call, calls === 1 ? "A call is going on" : `${calls} calls going on`, () => openChat(""), true);
  const bell = typeof noteData !== "undefined" ? noteData.list.filter((n) => !n.read).length : 0;
  if (bell) chip("bell", hwNowIcons.bell, bell === 1 ? "1 new notification" : `${bell} new notifications`, () => noteToggle(true));
  hwMarkBlank("now", !chips.length); // nothing going on: no bar
  const sig = JSON.stringify(chips.map((c) => [c.kind, c.text, c.hot])) + JSON.stringify((online.people || []).slice(0, 3));
  if (sig === hwNowSig) return;
  hwNowSig = sig;
  const box = $("hwNow");
  const nodes = [hwEl("span", "hw-now-title", "Right now")];
  for (const c of chips) {
    const b = hwEl("button", "hw-chip " + c.kind + (c.hot ? " hot" : ""));
    b.type = "button";
    b.innerHTML = c.html;
    if (c.kind === "online" && online.people && online.people.length) {
      const faces = hwEl("span", "hw-chip-faces");
      faces.append(...(c.text === `${online.online} online` ? online.people : online.people.filter((p) => !hwLoggedIn() || p.username !== sfxUser().username)).slice(0, 3).map((p) => avatarEl(p.avatarUrl, p.username, "tiny")));
      b.append(faces);
    }
    b.append(hwEl("span", "", c.text));
    b.addEventListener("click", (e) => { e.stopPropagation(); c.onclick(); });
    nodes.push(b);
  }
  if (!chips.length) nodes.push(hwEl("span", "home-muted hw-now-quiet", "All quiet. Nothing new right now."));
  setChildren(box, nodes);
}
// Live friends and unread chats change outside Home: the row follows.
if (typeof liveDraw === "function") { const was = liveDraw; liveDraw = function () { was(); hwDrawNow(); }; }
if (typeof drawUnread === "function") { const was = drawUnread; drawUnread = function () { was(); hwDrawNow(); }; }

// ---- since you were last here (3.0): what's new since VaultHub was open last time

// When you were here last: kept per account, the time of the last look while the app was open.
const hwSinceKey = () => "seen:" + hwKey();
let hwSinceFrom = null; // (this time) what counts as new: since this
let hwSinceGone = false; // "Got it"
function hwSinceStart() {
  if (hwSinceFrom != null || !hwLoggedIn()) return;
  const all = loadPref("homeSince") || {};
  hwSinceFrom = all[hwSinceKey()] || 0; // 0: the first time, nothing to compare with
  hwSinceTick();
}
function hwSinceTick() {
  if (!hwLoggedIn()) return;
  const all = { ...(loadPref("homeSince") || {}) };
  all[hwSinceKey()] = Date.now();
  savePref("homeSince", all);
}
setInterval(() => { if (!document.hidden && hwSinceFrom != null) hwSinceTick(); }, 5 * 60000);
addEventListener("pagehide", hwSinceTick);

function hwDrawSince() {
  if (!hwOn("since")) return;
  if (!hwLoggedIn()) return hwMarkBlank("since", true);
  hwSinceStart();
  const from = hwSinceFrom;
  const items = [];
  if (from && !hwSinceGone && homeData) {
    const newer = (homeData.activity || []).filter((a) => Date.parse(a.at) > from);
    const count = (kind) => newer.filter((a) => a.kind === kind).length;
    const sounds = count("upload"), people = count("joined"), milestones = count("milestone");
    let videos = 0;
    for (const c of homeData.channels || []) for (const v of ((c.info && c.info.uploads) || [])) if (v.when && v.when * 1000 > from) videos++;
    const unread = typeof unreadIn === "function" && typeof chatPrivate !== "undefined"
      ? (unreadIn("") ? 1 : 0) + chatPrivate.filter((p) => unreadIn(p.username)).length + chatGroups.filter((g) => unreadIn("g:" + g.id)).length : 0;
    const add = (n, one, many, go, icon) => { if (n) items.push({ text: n === 1 ? one : many.replace("#", n), go, icon }); };
    add(videos, "1 new video", "# new videos", () => $("homeChannels").scrollIntoView({ block: "center", behavior: "smooth" }), "▶");
    add(sounds, "1 new sound", "# new sounds", () => showTab("sfx"), "♪");
    add(unread, "1 chat with new messages", "# chats with new messages", () => openChat(""), "💬");
    add(people, "1 new member", "# new members", () => openChat(""), "👋");
    add(milestones, "1 channel passed a milestone", "# channels passed a milestone", () => showTab("stats"), "🎉");
  }
  $("hwSinceHead").textContent = from ? `Since you were here ${sfxAgo(from).replace(/^just now$/, "a moment ago")}` : "Since you were last here";
  hwMarkBlank("since", !items.length);
  setChildren($("hwSince"), items.length ? items.map((it) => {
    const b = hwEl("button", "hw-since-item");
    b.type = "button";
    b.append(hwEl("span", "hw-since-icon", it.icon), hwEl("span", "", it.text));
    b.onclick = it.go;
    return b;
  }) : [hwEmpty(from ? "Nothing new since last time." : "Next time you open VaultHub, what's new since now shows up here.")]);
}
$("hwSinceDone").addEventListener("click", () => { hwSinceGone = true; hwDrawSince(); });

// ---- your Twitch (3.0): the channel from the Live page's setup

let hwTw = null, hwTwAt = 0;
// (3.6.0) Once Twitch is set up on the Live page, Your Twitch is put on Home one time (remove it and it stays gone).
let hwTwChecked = "", hwTwCheckedAt = 0;
async function hwTwOnce() {
  if ($("homeTab").hidden || (hwTwChecked === hwKey() && Date.now() - hwTwCheckedAt < 5 * 60000)) return;
  hwTwChecked = hwKey(); hwTwCheckedAt = Date.now();
  const key = "hwTwAdded:" + hwKey();
  try { if (localStorage.getItem(key)) return; } catch { return; }
  const mark = () => { try { localStorage.setItem(key, "1"); } catch {} };
  if (hwLayout().items.some((it) => it.id === "twitch")) return mark();
  hwTwCheckedAt = Date.now() + 1e12; // one look at a time
  const res = await api("/api/live-home", {}).catch(() => null);
  hwTwCheckedAt = Date.now();
  if (!res || !res.ok || !res.channel) return; // looked again in 5 minutes
  hwTw = res; hwTwAt = Date.now();
  mark();
  hwChange((l) => { l.items = [...l.items, { id: "twitch", size: "m", x: 0 }]; l.preset = ""; });
}
async function hwDrawTwitch() {
  if (!hwOn("twitch")) return;
  if (Date.now() - hwTwAt > (hwTw && hwTw.channel && hwTw.signedIn && !(hwTw.stats || {}).name ? 8000 : 60000)) {
    hwTwAt = Date.now();
    const res = await api("/api/live-home", {}).catch(() => null);
    if (res && res.ok) hwTw = res;
  }
  const box = $("hwTwitch");
  if (!hwTw) return setChildren(box, [hwEmpty("Loading...")]);
  if (hwBlankIf("twitch", !hwTw.channel)) return setChildren(box, [hwEmpty("Add your Twitch channel on the Live page to see it here.", "Set up Live", () => showTab("live"))]);
  const t = hwTw.twitch || {}, last = hwTw.last, st = hwTw.stats || {};
  const live = st.live != null ? st.live : t.live, viewers = st.viewers != null ? st.viewers : t.viewers;
  const followers = st.followers != null ? st.followers : t.followers;
  const size = (box.closest(".hw") || {}).dataset ? box.closest(".hw").dataset.size : "m";
  const open = (url) => api("/api/games-open", { url }).catch(() => {});
  const head = hwEl("button", "hw-tw-head");
  head.type = "button";
  head.title = "See all your Twitch stats";
  head.onclick = () => showTab("lvtwitch");
  const text = hwEl("span", "hw-row-text");
  text.append(hwEl("b", "", st.name || hwTw.channel), hwEl("small", "", live ? (st.title || t.title || "Live now")
    : st.partner === "partner" ? "Twitch Partner" : st.partner === "affiliate" ? "Twitch Affiliate" : "twitch.tv/" + hwTw.channel));  // (the tag on the right already says Offline)
  const face = hwEl("span", "hw-tw-face", st.avatar ? "" : hwTw.channel.slice(0, 1).toUpperCase());
  if (st.avatar) { const img = hwEl("img"); img.alt = ""; img.src = st.avatar; face.append(img); }
  head.append(face, text, hwEl("span", "hw-tag " + (live ? "live" : ""), live ? (viewers != null ? `Live · ${shortNumber(viewers)}` : "Live") : "Offline"));
  const nums = hwEl("div", "hw-ch-nums");
  const num = (label, n, sub, cls) => {
    const el = hwEl("div");
    el.append(hwEl("b", "", n == null ? "–" : typeof n === "number" ? shortNumber(n) : n), hwEl("span", "", label));
    if (typeof n === "number") el.firstChild.dataset.n = n;
    if (sub) el.append(hwEl("small", cls || "up", sub));
    return el;
  };
  const week = st.gained && st.gained.week;
  nums.append(num("followers", followers, week ? `${week > 0 ? "+" : ""}${shortNumber(week)} this week` : "", week < 0 ? "down" : "up"));
  if (size !== "s") {
    if (st.subs != null) nums.append(num("subscribers", st.subs));
    nums.append(num("average viewers", hwTw.avg));
  }
  const out = [head, nums];
  const m = hwTw.month || {};
  const hours = (mins) => mins >= 60 ? Math.floor(mins / 60) + " h " + (mins % 60) + " min" : mins + " min";
  if (m.streams) out.push(hwEl("p", "home-muted hw-note", `This month: ${m.streams} ${m.streams === 1 ? "stream" : "streams"} · ${hours(m.minutes || 0)} live`));
  const vids = (st.videos || []).slice(0, size === "l" ? 3 : size === "m" ? 2 : 0);
  if (vids.length) {
    const row = hwEl("div", "hw-tw-vods");
    for (const v of vids) {
      const b = hwEl("button", "hw-tw-vod");
      b.type = "button";
      b.title = "Watch it on Twitch";
      b.onclick = () => open(v.url);
      const th = hwEl("span", "hw-tw-thumb");
      if (v.thumbnail && !v.thumbnail.includes("404_processing")) { const img = hwEl("img"); img.alt = ""; img.loading = "lazy"; img.src = v.thumbnail; th.append(img); }
      if (v.length) th.append(hwEl("span", "upload-length", (v.length.replace(/\d+s$/, "") || v.length).replace(/(\d+)([hms])/g, "$1$2 ").trim()));
      b.append(th, hwEl("b", "", v.title), hwEl("small", "", [v.views != null ? `${shortNumber(v.views)} views` : "", v.when ? sfxAgo(v.when * 1000) : ""].filter(Boolean).join(" · ")));
      row.append(b);
    }
    out.push(row);
  } else if (last) {
    out.push(hwEl("p", "home-muted hw-note", `Last stream: ${last.title || "Stream"} · ${hours(last.minutes || 0)} · ${sfxAgo(last.start * 1000)}`));
  } else if (!hwTw.signedIn) {
    out.push(hwEl("p", "home-muted hw-note", "Stream with the Live page open and your stream's numbers show up here."));
  }
  if (followers == null && !hwTw.signedIn) out.push(hwEl("p", "home-muted hw-note", "Sign in with Twitch on the Live page to see your followers."));
  setChildren(box, out);
  hmCountIn(nums, "tw");
}
$("hwTwOpen").addEventListener("click", () => showTab("lvtwitch"));

// ---- crew this week: the crew's channels by subscribers gained in 7 days

let hwCrew = null, hwCrewAt = 0;
async function hwDrawCrew() {
  if (!hwOn("crew")) return;
  if (Date.now() - hwCrewAt > (hwCrew && hwCrew.channels.some((c) => c.loading) ? 5000 : 10 * 60000)) {
    hwCrewAt = Date.now();
    const res = await api("/api/stats", { days: 7 }).catch(() => null);
    if (res && res.ok) hwCrew = res;
  }
  if (!hwCrew) return setChildren($("hwCrew"), [hwEmpty("Loading...")]);
  const rows = hwCrew.channels.map((c) => {
    const pts = typeof statsSeries === "function" ? statsSeries(c) : [];
    return { ...c, gained: pts.length >= 2 ? pts[pts.length - 1][1] - pts[0][1] : null };
  });
  const byGain = rows.some((r) => r.gained != null);
  rows.sort((a, b) => byGain ? (b.gained ?? -Infinity) - (a.gained ?? -Infinity) || (b.subscribers || 0) - (a.subscribers || 0)
    : (b.subscribers || 0) - (a.subscribers || 0));
  const list = rows.slice(0, 5).map((r, i) => {
    const face = hwEl("span", "hw-rank" + (i === 0 ? " first" : ""), String(i + 1));
    const row = hwRow({ face, title: r.name, sub: r.loading ? "Loading..." : r.subscribers == null ? "–" : shortNumber(r.subscribers) + " subscribers",
      tag: r.gained == null ? "" : (r.gained > 0 ? "+" : r.gained < 0 ? "−" : "") + shortNumber(Math.abs(r.gained)),
      tagKind: r.gained > 0 ? "up" : r.gained < 0 ? "down" : "", onclick: () => api("/api/open-youtube", { url: r.url }) });
    row.insertBefore(avatarEl(r.avatar, r.name), row.children[1]);
    return row;
  });
  hwMarkBlank("crew", !list.length);
  const out = list.length ? list : [hwEmpty("No channels picked yet.")];
  if (list.length && !byGain) out.push(hwEl("p", "home-muted hw-note", hwCrew.loggedIn ? "The gains fill in over the week." : "Log in to see who gained the most."));
  setChildren($("hwCrew"), out);
}
$("hwCrewOpen").addEventListener("click", () => showTab("stats"));

// ---- projects: the video projects you're in

let hwPj = null, hwPjAt = 0;
async function hwDrawProjects() {
  if (!hwOn("projects") || !hwLoggedIn()) return;
  if (Date.now() - hwPjAt > 2 * 60000) {
    hwPjAt = Date.now();
    const res = await api("/api/pj-list", {}).catch(() => null);
    if (res && res.ok) hwPj = res;
  }
  const d = hwPj || (typeof pjData !== "undefined" ? pjData : null);
  if (!d) return setChildren($("hwProjects"), [hwEmpty("Loading...")]);
  if (hwBlankIf("projects", !d.ready || (!(d.projects || []).length && !(d.invites || []).length))) {
    if (!d.ready) return setChildren($("hwProjects"), [hwEmpty("Projects isn't set up yet.", "Open Projects", () => showTab("projects"))]);
  }
  if (!d.ready) return setChildren($("hwProjects"), [hwEmpty("Projects isn't set up yet.", "Open Projects", () => showTab("projects"))]);
  const stage = (p) => typeof pjStageName === "function" ? pjStageName(p.stage) : p.stage;
  const list = [...(d.projects || [])].slice(0, 4).map((p) => {
    const joined = (p.people || []).filter((x) => x.joined);
    const faces = hwEl("span", "hw-pj-faces");
    faces.append(...joined.slice(0, 3).map((x) => avatarEl(x.avatarUrl || "", x.username || "?", "tiny")));
    const who = joined.length === 1 ? "Just you" : `${joined.length} people`;
    const last = p.editor ? `${p.editor} is editing now` : p.last && typeof pjEventText === "function" ? pjEventText(p.last) : "";
    const row = hwRow({ face: faces, title: p.name, sub: [who, last].filter(Boolean).join(" · "), tag: stage(p),
      tagKind: p.stage === "done" ? "up" : p.stage === "footage" ? "" : "soon",
      onclick: () => { showTab("projects"); if (typeof openPj === "function") openPj(p.id); } });
    return row;
  });
  const invites = (d.invites || []).length;
  const out = list.length ? list : [hwEmpty("No projects yet. Make a video together with friends.", "Start one", () => showTab("projects"))];
  if (invites) out.unshift(hwRow({ face: hwEl("span", "hw-due-dot soon"), title: invites === 1 ? "1 invitation" : `${invites} invitations`,
    sub: "Someone wants you in a project", onclick: () => showTab("projects") }));
  setChildren($("hwProjects"), out);
}
$("hwPjOpen").addEventListener("click", () => showTab("projects"));

// ---- shortcuts: buttons for what you do most, picked by you

// A shortcut is an action (below) or a page ("p:docs"). Kept on this PC.
const HW_KEYS_MAX = 8;
const HW_KEYS_FIRST = ["file", "doc", "board", "shot"];
function hwKeysAll() {
  const icon = (name) => QK_ICONS[name];
  const acts = [
    { id: "file", label: "Convert a file", icon: icon("sliders"), run: () => { showTab("files"); $("mediaFiles").click(); } },
    { id: "doc", label: "New document", icon: icon("doc"), run: () => qkNew("docs") },
    { id: "board", label: "New board", icon: icon("board"), run: () => qkNew("boards") },
    { id: "shot", label: "Screenshot", icon: QK_ICON('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>'),
      run: () => api("/api/snip-now", {}).catch(() => {}) },
  ];
  const pages = qkPages().filter((p) => p.tab !== "home").map((p) => ({ id: "p:" + (p.tab || p.label.toLowerCase()), label: p.tab === "live" ? "Live" : p.label, icon: p.icon, run: p.run }));
  return [...acts, ...pages];
}
const hwKeysPicked = () => { const v = loadPref("homeKeys"); return Array.isArray(v) ? v : HW_KEYS_FIRST; };
let hwKeysSig = "";
function hwDrawKeys() {
  if (!hwOn("start")) return;
  const all = hwKeysAll(), open = !$("homeStartPick").hidden;
  const list = hwKeysPicked().map((id) => all.find((k) => k.id === id)).filter(Boolean);
  const sig = JSON.stringify([list.map((k) => k.id), open, open && all.map((k) => k.id)]);
  if (sig === hwKeysSig) return;
  hwKeysSig = sig;
  const button = (cls, k) => {
    const b = hwEl("button", cls);
    b.type = "button";
    b.innerHTML = k.icon;
    b.append(hwEl("span", "", k.label));
    return b;
  };
  const edit = button("hm-key hm-key-edit", { icon: QK_ICONS[open ? "sliders" : "plus"], label: open ? "Done" : list.length ? "Edit" : "Add shortcuts" });
  edit.title = open ? "Done" : "Pick your shortcuts";
  edit.setAttribute("aria-label", edit.title);
  edit.setAttribute("aria-expanded", String(open));
  edit.onclick = () => { $("homeStartPick").hidden = open; hwDrawKeys(); };
  $("homeStart").replaceChildren(...list.map((k) => { const b = button("hm-key", k); b.onclick = k.run; return b; }), edit);
  if (!open) return;
  const picked = list.map((k) => k.id);
  $("homeStartPick").replaceChildren(hwEl("p", "home-muted", `Pick up to ${HW_KEYS_MAX}. Click one to add it or take it away.`), ...all.map((k) => {
    const on = picked.includes(k.id), b = button("hm-pick" + (on ? " on" : ""), k);
    b.setAttribute("aria-pressed", String(on));
    b.disabled = !on && picked.length >= HW_KEYS_MAX;
    b.onclick = () => { savePref("homeKeys", on ? picked.filter((id) => id !== k.id) : [...picked, k.id]); hwDrawKeys(); };
    return b;
  }));
}

// ---- pick up where you left off: the files, documents, boards and projects you used last

let hwJumpAt = 0, hwJumpBoards = [];
async function hwDrawJump() {
  if (!hwOn("jump")) return;
  if (Date.now() - hwJumpAt > 2 * 60000) {
    hwJumpAt = Date.now();
    const user = hwLoggedIn(), ask = (path, body) => api(path, body).catch(() => null);
    const [d, b, p] = await Promise.all([ask("/api/docs-list", { collab: user }), ask("/api/boards-list", {}), user ? ask("/api/pj-list", {}) : null]);
    if (d && d.ok) { docsLocal = d.local; if (d.collab) docsCollab = d.collab; }
    if (b && b.ok) hwJumpBoards = b.boards || [];
    if (p && p.ok) { hwPj = p; hwPjAt = Date.now(); }
  }
  const when = (v) => qkStamp(v) * 1000, ago = (at) => at ? sfxAgo(at) : "";
  const icon = (name, cls) => { const el = hwEl("span", "hm-jump-ico " + (cls || "")); el.innerHTML = QK_ICONS[name]; return el; };
  const items = [];
  for (const [list, where] of [[docsLocal, "local"], [docsCollab && docsCollab.docs, "collab"]]) {
    for (const d of list || []) items.push({ at: when(d.updated_at), face: icon("doc"), title: d.title || "Untitled", kind: where === "collab" ? "Shared document" : "Document", go: () => qkOpenDoc(where, d.id) });
  }
  for (const b of hwJumpBoards) items.push({ at: when(Math.max(b.updated || 0, b.opened || 0)), face: icon("board"), title: b.title || "Untitled board", kind: "Board", go: () => qkOpenBoard(b.id, false) });
  for (const p of (hwPj && hwPj.projects) || []) {
    const at = when(p.last && p.last.at);
    if (at) items.push({ at, face: icon("video"), title: p.name, kind: "Project", go: () => { showTab("projects"); if (typeof openPj === "function") openPj(p.id); } });
  }
  // (at most three files, so a bunch of downloads doesn't push out everything else)
  for (const f of ((homeData && homeData.recent) || []).slice(0, 3)) {
    items.push({ at: when(f.date), pic: f.thumbnail || "", face: f.thumbnail ? null : icon("music"), title: f.title || f.url, kind: (f.format || "File").toUpperCase(), file: f.id, go: () => api("/api/history-show", { id: f.id }) });
  }
  const top = items.sort((a, b) => b.at - a.at).slice(0, 4); // (3.25) one slim row of four
  hwMarkBlank("jump", !top.length);
  setChildren($("hwJump"), top.length ? top.map((it) => {
    const row = hwRow({ face: it.face, pic: it.pic, title: it.title, sub: [it.kind, ago(it.at)].filter(Boolean).join(" · "), onclick: it.go });
    row.title = it.file ? "Show in folder. Or drag it into another app" : "Open";
    if (it.file) setDrag(row, { kind: "history", id: it.file });
    return row;
  }) : [hwEmpty("Nothing yet. What you convert, write and plan shows up here.")]);
}
$("hwJumpAll").addEventListener("click", () => showTab("history"));

// ---- game servers: on this PC and on your server PC

let hwSrv = null, hwSrvAt = 0, hwSrvSig = "", hwSrvBusy = false;
async function hwDrawServers() {
  if (!hwOn("servers") || typeof gsCall !== "function" || hwSrvBusy) return;
  // Every 10 seconds while there's a server to follow, else now and then.
  if (Date.now() - hwSrvAt > (hwSrv && hwSrv.length ? 9000 : 60000)) {
    hwSrvAt = Date.now();
    hwSrvBusy = true;
    const [here, old] = await Promise.all([gsCall("list"), gsCall("old-list")]).finally(() => { hwSrvBusy = false; });
    if (here.ok) {
      GS.list = here.servers;
      if (old.ok) { GS.oldHere = !!old.here; GS.old = old.servers || []; GS.oldPc = old.pc || ""; }
      hwSrv = [...(old.ok ? old.servers || [] : []).map((s) => ({ ...s, old: true })), ...here.servers];
    }
  }
  const list = hwSrv || [];
  hwMarkBlank("servers", !list.length);
  const sig = JSON.stringify(list.map((s) => [s.id, s.name, s.state, (s.players || []).length, s.address, s.lan, s.old]));
  if (sig === hwSrvSig && $("hwServers").children.length) return;
  hwSrvSig = sig;
  const on = (s) => s.state === "running";
  const rows = [...list].sort((a, b) => on(b) - on(a)).slice(0, 4).map((s) => {
    const n = (s.players || []).length, addr = s.address || s.lan || "";
    const sub = on(s) ? (n ? `${n} playing` : "Running, nobody on") : s.state === "stopped" ? "Off" : GS_STATE[s.state] || s.state;
    return hwRow({
      face: hwEl("span", "hm-srv-dot" + (on(s) ? " on" : s.state === "stopped" ? "" : " wait")), title: s.name, sub: sub + (s.old ? " · Server PC" : ""),
      button: on(s) && addr ? "Copy address" : s.state === "stopped" ? "Start" : "",
      onbutton: async () => {
        if (on(s)) { await navigator.clipboard.writeText(addr).catch(() => {}); return callToast(`Copied ${addr}`); }
        const res = await gsCall("start", { id: s.id });
        if (!res.ok) return callToast(res.error);
        hwSrvAt = 0; hwDrawServers();
      },
      onclick: () => { showTab("servers"); gsOpenServer(s.id); },
    });
  });
  setChildren($("hwServers"), rows.length ? rows : [hwEmpty("No servers yet. Make one to play with friends.", "Make a server", () => showTab("servers"))]);
}
$("hwServersOpen").addEventListener("click", () => showTab("servers"));
setInterval(() => { if (!document.hidden && !$("homeTab").hidden) hwDrawServers(); }, 5000);

// ---------------------------------------------------------------- start

hwApply();
hwDrawAll();
