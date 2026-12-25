// Hide pages you don't use from the side bar: right-click a page there, or pick them in Settings > Appearance.
// Remembered. Home always stays. A hidden page still opens from Search, and shows in the side bar while it's open.
const sideHidden = new Set(Array.isArray(loadPref("sideHidden")) ? loadPref("sideHidden") : []);
const sidePages = () => [...document.querySelectorAll("#tabs button[data-tab]")];
const sideName = (b) => b.querySelector("span").textContent;

function drawSideHidden() {
  for (const b of sidePages()) b.classList.toggle("side-hidden", sideHidden.has(sideKey(b)));
  for (const head of document.querySelectorAll("#tabs .tab-group[data-group]")) {
    head.classList.toggle("side-hidden", groupButtons(head).every((b) => b.hidden || b.classList.contains("side-hidden")));
  }
  drawSidePicks();
  if (typeof qkSideTitles === "function") qkSideTitles();
  followTabLine();
}
function setSideHidden(key, hide) {
  if (hide) sideHidden.add(key); else sideHidden.delete(key);
  savePref("sideHidden", [...sideHidden]);
  drawSideHidden();
}
function drawSidePicks() {
  document.getElementById("sidePicks").replaceChildren(...sidePages().filter((b) => !b.hidden && b.dataset.tab !== "home").map((b) => {
    const key = sideKey(b), shown = !sideHidden.has(key);
    const pick = Object.assign(document.createElement("button"), { type: "button", className: "side-pick" + (shown ? " on" : "") });
    pick.dataset.key = key;
    pick.setAttribute("aria-pressed", String(shown));
    pick.append(b.querySelector("svg").cloneNode(true), sideName(b));
    pick.addEventListener("click", () => {
      setSideHidden(key, shown);
      const again = document.querySelector(`#sidePicks [data-key="${key}"]`);
      if (again) again.focus();
    });
    return pick;
  }));
}

// ---- right-click a page: a small menu
const sideMenu = Object.assign(document.createElement("div"), { className: "side-menu", hidden: true });
document.body.append(sideMenu);
const closeSideMenu = () => { sideMenu.hidden = true; };
const sideMenuItem = (label, fn, icon) => {
  const el = Object.assign(document.createElement("button"), { type: "button" });
  if (icon) el.append(icon.cloneNode(true));
  el.append(label);
  if (fn) el.addEventListener("click", () => { closeSideMenu(); fn(); }); else el.disabled = true;
  return el;
};
function openSideMenu(items, x, y) {
  sideMenu.replaceChildren(...items);
  sideMenu.hidden = false;
  sideMenu.style.left = Math.min(x, innerWidth - sideMenu.offsetWidth - 8) + "px";
  sideMenu.style.top = Math.max(8, Math.min(y, innerHeight - sideMenu.offsetHeight - 8)) + "px";
}
document.getElementById("tabs").addEventListener("contextmenu", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (!b) return;
  e.preventDefault();
  if (b.dataset.tab === "home") return closeSideMenu();
  const key = sideKey(b), hidden = sideHidden.has(key), name = sideName(b);
  const items = [];
  if (sidePins.includes(key)) items.push(sideMenuItem(`Unpin ${name}`, () => setSidePins(sidePins.filter((k) => k !== key))));
  else if (sidePinButtons().length < SIDE_PINS_MAX) items.push(sideMenuItem(`Pin ${name}`, () => addSidePin(key)));
  else items.push(sideMenuItem("4 pages are pinned already"));
  items.push(sideMenuItem(`${hidden ? "Show" : "Hide"} ${name}`, () => setSideHidden(key, !hidden)));
  if (sideHidden.size) items.push(sideMenuItem("Show all pages", () => { sideHidden.clear(); savePref("sideHidden", []); drawSideHidden(); }));
  openSideMenu(items, e.clientX, e.clientY);
});
document.addEventListener("pointerdown", (e) => { if (!sideMenu.contains(e.target)) closeSideMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !sideMenu.hidden) { e.stopPropagation(); closeSideMenu(); } }, true);
window.addEventListener("blur", closeSideMenu);

// ---- pinned pages: up to 4 icon tiles above the list. Drag a page up there (or right-click it) to pin it, drag the tiles to move them.
const SIDE_PINS_MAX = 4;
const sidePinDrag = { tile: null, x: 0, moved: false };
const sidePinBox = Object.assign(document.createElement("div"), { className: "side-pins" });
sidePinBox.setAttribute("aria-label", "Pinned pages");
document.getElementById("tabs").before(sidePinBox);
// (a pinned page that isn't there right now, like Storage when you're logged out, keeps its place)
const sidePinButtons = () => sidePins.map((key) => sidePages().find((b) => sideKey(b) === key)).filter((b) => b && !b.hidden);
const sidePinAdd = Object.assign(document.createElement("button"), { type: "button", className: "side-pin-add", title: "Pin a page" });
sidePinAdd.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>';
sidePinAdd.setAttribute("aria-label", "Pin a page");
sidePinAdd.addEventListener("click", () => {
  const box = sidePinAdd.getBoundingClientRect();
  openSideMenu(sidePages().filter((b) => !b.hidden && b.dataset.tab !== "home" && !sidePins.includes(sideKey(b)))
    .map((b) => sideMenuItem(sideName(b), () => addSidePin(sideKey(b)), b.querySelector("svg"))), box.left, box.bottom + 6);
});
function drawSidePins() {
  if ((sidePinDrag.tile && sidePinDrag.moved) || sideDrag.chip) return; // (it's drawn when you let go)
  const pins = sidePinButtons(), had = new Map([...sidePinBox.querySelectorAll(".side-pin")].map((t) => [t.dataset.key, t]));
  const tiles = pins.map((b) => {
    const key = sideKey(b);
    let tile = had.get(key);
    if (!tile) {
      tile = Object.assign(document.createElement("button"), { type: "button", className: "side-pin", title: sideName(b) });
      tile.dataset.key = key;
      tile.setAttribute("aria-label", sideName(b));
      tile.append(b.querySelector("svg").cloneNode(true));
    }
    const on = b.classList.contains("active");
    tile.classList.toggle("on", on);
    if (on) tile.setAttribute("aria-current", "page"); else tile.removeAttribute("aria-current");
    tile.classList.toggle("news", sidePageNews(b));
    return tile;
  });
  placeSidePins(tiles.length && tiles.length < SIDE_PINS_MAX ? [...tiles, sidePinAdd] : tiles);
  sidePinBox.hidden = !tiles.length;
  drawSideGlide();
}
// Only touched when a tile came, went or moved. The others glide to their new place, a new one pops in.
function placeSidePins(now) {
  if (now.length === sidePinBox.children.length && now.every((t, i) => t === sidePinBox.children[i])) return;
  const was = new Map([...sidePinBox.children].map((t) => [t, t.getBoundingClientRect()]));
  sidePinBox.replaceChildren(...now);
  if (was.size && !reduceMotion.matches) for (const t of now) glideSidePin(t, was.get(t));
}
function glideSidePin(tile, from) {
  if (tile === sidePinDrag.tile) return;
  const to = tile.getBoundingClientRect();
  if (!from) tile.animate([{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: "cubic-bezier(.2, .8, .2, 1)" });
  else if (Math.abs(from.left - to.left) > 1) tile.animate([{ transform: `translateX(${from.left - to.left}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2, .8, .2, 1)" });
}
function setSidePins(pins) {
  sidePins = pins;
  savePref("sidePins", pins);
  drawSideGroups();
  drawSidePins();
  followTabLine();
}
// (a pin that isn't there right now makes room if all 4 places are taken)
function addSidePin(key) {
  let pins = sidePins;
  if (pins.length >= SIDE_PINS_MAX) { const there = sidePinButtons().map(sideKey), gone = pins.find((k) => !there.includes(k)); pins = pins.filter((k) => k !== gone); }
  setSidePins([...pins, key]);
}
sidePinBox.addEventListener("pointerdown", (e) => {
  const tile = e.target.closest(".side-pin");
  if (tile && e.button === 0) Object.assign(sidePinDrag, { tile, x: e.clientX, moved: false });
});
document.addEventListener("pointermove", (e) => {
  const { tile, x } = sidePinDrag;
  if (!tile) return;
  if (!sidePinDrag.moved) {
    if (Math.abs(e.clientX - x) < 6) return;
    sidePinDrag.moved = true;
    tile.setPointerCapture(e.pointerId);
    tile.classList.add("dragging");
  }
  tile.style.transform = `translateX(${e.clientX - sidePinDrag.x}px)`;
  const mid = tile.getBoundingClientRect().left + tile.offsetWidth / 2;
  const tiles = [...sidePinBox.querySelectorAll(".side-pin")], at = tiles.indexOf(tile);
  const boxLeft = sidePinBox.getBoundingClientRect().left;
  const over = tiles.findIndex((t) => t !== tile && mid > boxLeft + t.offsetLeft && mid < boxLeft + t.offsetLeft + t.offsetWidth);
  if (over < 0) return;
  const was = new Map(tiles.map((t) => [t, t.getBoundingClientRect()])), left = tile.offsetLeft;
  if (over > at) tiles[over].after(tile); else tiles[over].before(tile);
  sidePinDrag.x += tile.offsetLeft - left; // (it stays under the mouse)
  tile.style.transform = `translateX(${e.clientX - sidePinDrag.x}px)`;
  if (!reduceMotion.matches) for (const t of tiles) glideSidePin(t, was.get(t));
});
function dropSidePin() {
  const { tile, moved } = sidePinDrag;
  sidePinDrag.tile = null;
  if (!tile || !moved) return;
  setTimeout(() => { sidePinDrag.moved = false; });
  const from = tile.getBoundingClientRect();
  tile.classList.remove("dragging");
  tile.style.transform = "";
  if (!reduceMotion.matches) glideSidePin(tile, from);
  const order = [...sidePinBox.querySelectorAll(".side-pin")].map((t) => t.dataset.key);
  setSidePins([...order, ...sidePins.filter((k) => !order.includes(k))]);
}
document.addEventListener("pointerup", dropSidePin);
document.addEventListener("pointercancel", dropSidePin);
sidePinBox.addEventListener("click", (e) => {
  const tile = e.target.closest(".side-pin");
  if (!tile || sidePinDrag.moved) return; // (the end of a drag isn't a click)
  const b = sidePages().find((p) => sideKey(p) === tile.dataset.key);
  if (b) b.click();
});
sidePinBox.addEventListener("contextmenu", (e) => {
  const tile = e.target.closest(".side-pin");
  if (!tile) return;
  e.preventDefault();
  openSideMenu([sideMenuItem(`Unpin ${tile.title}`, () => setSidePins(sidePins.filter((k) => k !== tile.dataset.key)))], e.clientX, e.clientY);
});

// ---- drag a page from the list up to the tiles. With all 4 places taken, it takes the place of the one you drop it on.
const sideDrag = { row: null, chip: null, at: -1, x: 0, y: 0 };
const sidePinSlot = Object.assign(document.createElement("span"), { className: "side-pin-slot" });
const sidePinTiles = () => [...sidePinBox.querySelectorAll(".side-pin")];
document.getElementById("tabs").addEventListener("pointerdown", (e) => {
  const row = e.target.closest("button[data-tab]");
  if (!row || e.button !== 0 || e.pointerType !== "mouse" || sideHasLists() || row.dataset.tab === "home" || sidePins.includes(sideKey(row))) return;
  Object.assign(sideDrag, { row, x: e.clientX, y: e.clientY });
});
document.addEventListener("pointermove", (e) => {
  if (!sideDrag.row) return;
  if (!sideDrag.chip) {
    if (Math.hypot(e.clientX - sideDrag.x, e.clientY - sideDrag.y) < 7) return;
    const chip = Object.assign(document.createElement("div"), { className: "side-pin-chip" });
    chip.append(sideDrag.row.querySelector("svg").cloneNode(true));
    document.body.append(chip);
    sideDrag.chip = chip;
    sideDrag.at = -1;
    sideDrag.row.classList.add("side-dragged");
    document.documentElement.classList.add("side-pinning");
    if (!reduceMotion.matches) chip.firstChild.animate([{ transform: "scale(.6)" }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2, .8, .2, 1)" });
    if (sidePinBox.hidden) { sidePinBox.hidden = false; placeSidePins([sidePinSlot]); }
  }
  sideDrag.chip.style.transform = `translate(${e.clientX - 21}px, ${e.clientY - 21}px)`;
  // Which place is it over?
  const box = sidePinBox.getBoundingClientRect(), tiles = sidePinTiles(), full = tiles.length >= SIDE_PINS_MAX;
  const inside = e.clientX > box.left - 12 && e.clientX < box.right + 12 && e.clientY > box.top - 16 && e.clientY < box.bottom + 16;
  const at = inside ? Math.max(0, Math.min(Math.floor((e.clientX - box.left) / (box.width / SIDE_PINS_MAX)), full ? SIDE_PINS_MAX - 1 : tiles.length)) : -1;
  if (at === sideDrag.at) return;
  sideDrag.at = at;
  tiles.forEach((t, i) => t.classList.toggle("giving-way", full && i === at));
  if (full) return;
  const now = [...tiles];
  if (at >= 0) now.splice(at, 0, sidePinSlot); else now.push(tiles.length ? sidePinAdd : sidePinSlot);
  placeSidePins(now);
});
function endSideDrag(drop) {
  const { row, chip, at } = sideDrag;
  sideDrag.row = sideDrag.chip = null;
  if (!chip) return;
  // (letting go over the row it came from isn't a click on it)
  const noClick = (e) => { e.stopPropagation(); e.preventDefault(); };
  document.addEventListener("click", noClick, { capture: true, once: true });
  setTimeout(() => document.removeEventListener("click", noClick, { capture: true }));
  document.documentElement.classList.remove("side-pinning");
  const key = sideKey(row), tiles = sidePinTiles(), order = tiles.map((t) => t.dataset.key), pinned = drop && at >= 0;
  tiles.forEach((t) => t.classList.remove("giving-way"));
  if (pinned) {
    order.splice(at, order.length >= SIDE_PINS_MAX ? 1 : 0, key);
    const there = sidePages().filter((b) => !b.hidden).map(sideKey);
    setSidePins([...order, ...sidePins.filter((k) => !there.includes(k))].slice(0, SIDE_PINS_MAX));
  } else drawSidePins();
  // The icon lands in its place, or goes back to where it came from.
  const goal = pinned ? sidePinBox.querySelector(`[data-key="${key}"]`) : row, to = goal.getBoundingClientRect();
  const done = () => { chip.remove(); row.classList.remove("side-dragged"); if (pinned) goal.style.visibility = ""; };
  if (reduceMotion.matches) return done();
  if (pinned) goal.style.visibility = "hidden";
  chip.animate([{ transform: chip.style.transform, opacity: 1 }, { transform: `translate(${to.left}px, ${to.top}px)`, opacity: pinned ? 1 : 0 }],
    { duration: pinned ? 200 : 260, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "forwards" }).finished.then(done, done);
}
document.addEventListener("pointerup", () => endSideDrag(true));
document.addEventListener("pointercancel", () => endSideDrag(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sideDrag.chip) { e.stopPropagation(); endSideDrag(false); } }, true);

// ---- one highlight for the whole side bar: between a tile and the list (or two tiles) it glides over and changes shape.
// (inside the list, the list's own sliding highlight does it, see motion.js)
const sideGlide = document.createElement("span");
sideGlide.className = "side-glide";
document.getElementById("sidebar").prepend(sideGlide);
let sideLit = null, sideLitBox = null, sideGliding = 0;
const sideLitNow = () => sidePinBox.querySelector(".side-pin.on")
  || (document.querySelector("#accountTab:not([hidden])") ? null : document.querySelector("#tabs .tab-group.here") || document.querySelector("#tabs button.active"));
const sideBoxOf = (el) => {
  const r = el.getBoundingClientRect(), bar = document.getElementById("sidebar").getBoundingClientRect();
  return { x: r.left - bar.left, y: r.top - bar.top, w: r.width, h: r.height, r: el.classList.contains("side-pin") ? parseFloat(getComputedStyle(el).borderTopLeftRadius) : r.height / 2 };
};
function drawSideGlide() {
  const lit = sideHasLists() ? null : sideLitNow(), was = sideLit;
  if (lit === was) { if (lit && !sideGliding) sideLitBox = sideBoxOf(lit); return; }
  sideLit = lit;
  const html = document.documentElement, tile = (el) => el.classList.contains("side-pin");
  const from = was && (sideGliding || !was.isConnected || !was.offsetHeight ? sideLitBox : sideBoxOf(was));
  if (!lit || !from || !(tile(lit) || tile(was) || sideGliding) || !sideMotionOk() || document.body.classList.contains("chat-page")) {
    sideGliding = 0;
    html.classList.remove("side-gliding");
    if (lit) sideLitBox = sideBoxOf(lit);
    return;
  }
  const run = sideGliding = performance.now(), last = 340;
  html.classList.add("side-gliding");
  (function frame() {
    if (sideGliding !== run) return;
    const t = Math.min(1, (performance.now() - run) / last), k = 1 - (1 - t) ** 3.2, to = sideBoxOf(lit); // (the goal can still be moving, when its group is opening)
    const at = sideLitBox = Object.fromEntries(Object.keys(to).map((key) => [key, from[key] + (to[key] - from[key]) * k]));
    Object.assign(sideGlide.style, { transform: `translate(${at.x}px, ${at.y}px)`, width: at.w + "px", height: at.h + "px", borderRadius: at.r + "px" });
    if (t < 1) return void requestAnimationFrame(frame);
    // Hand over to the tile's (or the list's) own highlight, without a fade.
    sideGliding = 0;
    html.classList.add("side-glided");
    html.classList.remove("side-gliding");
    snapTabLine();
    requestAnimationFrame(() => requestAnimationFrame(() => { html.classList.remove("side-glided"); if (!following) tabLine.classList.add("ready"); }));
  })();
}

new MutationObserver(drawSidePins).observe(document.getElementById("tabs"), { subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
drawSidePins();

// ---- icons only, or the bar across the top: pointing at a group (or clicking it) slides out a small list with its pages
const sideFly = Object.assign(document.createElement("div"), { className: "side-fly" });
sideFly.setAttribute("role", "group");
document.body.append(sideFly);
let sideFlyHead = null, sideFlyTimer = 0;
function openSideFly(head) {
  clearTimeout(sideFlyTimer);
  if (!sideHasLists() || head === sideFlyHead) return;
  const wasOpen = !!sideFlyHead;
  if (wasOpen) sideFlyHead.classList.remove("fly-open");
  sideFlyHead = head;
  const name = head.querySelector("span").textContent;
  const list = Object.assign(document.createElement("div"), { className: "side-fly-list" });
  list.append(Object.assign(document.createElement("b"), { textContent: name }));
  for (const b of groupButtons(head)) {
    const on = b.classList.contains("active");
    if (b.hidden || (b.classList.contains("side-hidden") && !on)) continue;
    const row = Object.assign(document.createElement("button"), { type: "button", className: (on ? "on" : "") + (sidePageNews(b) ? " news" : "") });
    row.append(b.querySelector("svg").cloneNode(true), Object.assign(document.createElement("span"), { textContent: sideName(b) }));
    row.addEventListener("click", () => { closeSideFly(); b.click(); });
    list.append(row);
  }
  sideFly.replaceChildren(list);
  sideFly.setAttribute("aria-label", name);
  // Next to the icon, or centered under the name in the top bar, and always inside the window.
  // Going from one group to the next, it glides along.
  if (!wasOpen) sideFly.style.transition = "none";
  const box = head.getBoundingClientRect();
  const within = (at, size, all) => Math.max(8, Math.min(at, all - size - 8)) + "px";
  if (sideTopNow()) {
    sideFly.style.left = within(box.left + box.width / 2 - sideFly.offsetWidth / 2, sideFly.offsetWidth, innerWidth);
    sideFly.style.top = box.bottom + "px";
  } else {
    sideFly.style.left = document.getElementById("sidebar").getBoundingClientRect().right + "px";
    sideFly.style.top = within(box.top - 6, sideFly.offsetHeight, innerHeight);
  }
  void sideFly.offsetWidth;
  sideFly.style.transition = "";
  sideFly.classList.add("open");
  head.classList.add("fly-open");
}
function closeSideFly() {
  clearTimeout(sideFlyTimer);
  if (!sideFlyHead) return;
  sideFlyHead.classList.remove("fly-open");
  sideFlyHead = null;
  sideFly.classList.remove("open");
}
const closeSideFlySoon = (e) => { if (e.pointerType === "mouse") { clearTimeout(sideFlyTimer); sideFlyTimer = setTimeout(closeSideFly, 220); } };
for (const head of sideGroupHeads()) {
  head.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(sideFlyTimer);
    sideFlyTimer = setTimeout(() => openSideFly(head), 70);
  });
  head.addEventListener("pointerleave", closeSideFlySoon);
  head.addEventListener("click", (e) => {
    openSideFly(head);
    if (sideFlyHead && !e.detail) sideFly.querySelector("button").focus(); // (opened with the keyboard)
  });
}
sideFly.addEventListener("pointerenter", () => clearTimeout(sideFlyTimer));
sideFly.addEventListener("pointerleave", closeSideFlySoon);
sideFly.addEventListener("focusout", (e) => { if (e.relatedTarget && !sideFly.contains(e.relatedTarget)) closeSideFly(); });
sideFly.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const rows = [...sideFly.querySelectorAll("button")];
  rows[(rows.indexOf(document.activeElement) + step + rows.length) % rows.length].focus();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !sideFlyHead) return;
  e.stopPropagation();
  const head = sideFlyHead, inside = sideFly.contains(document.activeElement);
  closeSideFly();
  if (inside) head.focus();
}, true);
document.addEventListener("pointerdown", (e) => { if (sideFlyHead && !sideFly.contains(e.target) && !sideFlyHead.contains(e.target)) closeSideFly(); });
window.addEventListener("blur", closeSideFly);
window.addEventListener("resize", closeSideFly);

// ---- the menu's place: down the side, or a bar across the top (Settings > Appearance > Menu). Remembered.
// The bar is the same side bar laid out flat. Its right end has just Search, the bell, Chat and your picture:
// the pages below the groups (MyVault), Settings and Help are in your picture's menu there.
const sideRight = Object.assign(document.createElement("div"), { className: "side-right" });
const sideTopRight = document.querySelector(".top > .top-right"), sideSearch = document.getElementById("quickOpen"), sideFoot = document.querySelector(".side-foot");
const sideMore = Object.assign(document.createElement("div"), { className: "lib-menu side-more" });
function drawSideMore() {
  const end = sidePages().filter((b) => !b.classList.contains("in-group") && b.dataset.tab !== "home" && !b.hidden && !(b.classList.contains("side-hidden") && !b.classList.contains("active")));
  const row = (icon, name, fn, on) => {
    const el = Object.assign(document.createElement("button"), { type: "button", className: on ? "on" : "" });
    el.append(icon.cloneNode(true), name);
    el.addEventListener("click", (e) => { e.stopPropagation(); closeMenu(); fn(); });
    return el;
  };
  const settings = document.getElementById("settingsOpen"), help = document.getElementById("helpButton");
  sideMore.replaceChildren(
    ...end.map((b) => row(b.querySelector("svg"), sideName(b), () => b.click(), b.classList.contains("active"))),
    row(settings.querySelector("svg"), "Settings", () => settings.click()),
    row(help.querySelector("svg"), "Help", () => help.click()));
}
document.getElementById("libMeButton").addEventListener("click", () => { if (sideTopNow()) drawSideMore(); });
function drawMenuPlace() {
  const top = sideTopNow(), bar = document.getElementById("sidebar");
  document.documentElement.classList.toggle("side-top", top);
  closeSideFly();
  if (top && !sideRight.isConnected) {
    sideRight.append(sideSearch, sideTopRight, sideFoot);
    bar.append(sideRight);
    document.getElementById("libMeCard").after(sideMore);
  } else if (!top && sideRight.isConnected) {
    document.querySelector(".top").append(sideTopRight);
    sidePinBox.before(sideSearch);
    bar.append(sideFoot);
    sideRight.remove();
    sideMore.remove();
  }
  for (const b of document.querySelectorAll("#menuPlace button")) {
    const on = (b.dataset.place === "top") === top;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  }
  drawSideFold();
  drawSideGroups();
  followTabLine();
}
document.getElementById("menuPlace").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-place]");
  if (!b || (b.dataset.place === "top") === sideTopNow()) return;
  savePref("menuPlace", b.dataset.place);
  // The old and new menu fade into each other.
  const html = document.documentElement;
  const go = () => {
    html.classList.add("side-moving");
    drawMenuPlace();
    window.dispatchEvent(new Event("resize")); // (the dunes and the highlight fit the new width at once)
    requestAnimationFrame(() => requestAnimationFrame(() => html.classList.remove("side-moving")));
  };
  const soft = document.startViewTransition && !reduceMotion.matches && !html.classList.contains("no-gpu");
  if (soft) document.startViewTransition(go); else go();
});
// Pages scroll under the top bar: then the fade behind it gets stronger, so the names stay easy to read.
const drawSideScrolled = () => document.documentElement.classList.toggle("side-scrolled", scrollY > 6);
window.addEventListener("scroll", drawSideScrolled, { passive: true });

// (Storage and Remote only turn up once you're logged in)
new MutationObserver(drawSideHidden).observe(document.getElementById("tabs"), { subtree: true, attributes: true, attributeFilter: ["hidden"] });
drawMenuPlace();
drawSideHidden();
