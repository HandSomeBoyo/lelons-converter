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
function openPageMenu(b, e) {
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
}
document.getElementById("tabs").addEventListener("contextmenu", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) openPageMenu(b, e);
});
document.addEventListener("pointerdown", (e) => { if (!sideMenu.contains(e.target)) closeSideMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !sideMenu.hidden) { e.stopPropagation(); closeSideMenu(); } }, true);
window.addEventListener("blur", closeSideMenu);

// ---- pinned pages: up to 4 icon tiles above the list (or next to the logo in the top bar). Drag a page up there (or right-click it) to pin it, drag the tiles to move them.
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
// (with nothing pinned yet, all 4 places show; the first one is the real button, the others are only for the mouse)
const sidePinEmpty = Array.from({ length: SIDE_PINS_MAX - 1 }, () => {
  const el = sidePinAdd.cloneNode(true);
  el.classList.add("more");
  el.tabIndex = -1;
  el.removeAttribute("aria-label");
  el.setAttribute("aria-hidden", "true");
  return el;
});
sidePinBox.addEventListener("click", (e) => {
  const add = e.target.closest(".side-pin-add");
  if (!add) return;
  const box = add.getBoundingClientRect();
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
    setSideRun(tile, b.dataset.run);
    return tile;
  });
  placeSidePins(!tiles.length ? [sidePinAdd, ...sidePinEmpty] : tiles.length < SIDE_PINS_MAX ? [...tiles, sidePinAdd] : tiles);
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
const sideDrag = { row: null, key: "", chip: null, at: -1, x: 0, y: 0 };
const sidePinSlot = Object.assign(document.createElement("span"), { className: "side-pin-slot" });
const sidePinTiles = () => [...sidePinBox.querySelectorAll(".side-pin")];
document.getElementById("tabs").addEventListener("pointerdown", (e) => {
  const row = e.target.closest("button[data-tab]");
  if (!row || e.button !== 0 || e.pointerType !== "mouse" || sideHasLists() || row.dataset.tab === "home" || sidePins.includes(sideKey(row))) return;
  Object.assign(sideDrag, { row, key: sideKey(row), x: e.clientX, y: e.clientY });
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
  if (at >= 0) now.splice(at, 0, sidePinSlot); else now.push(sidePinAdd);
  if (!tiles.length) now.push(...sidePinEmpty);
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
  const key = sideDrag.key, tiles = sidePinTiles(), order = tiles.map((t) => t.dataset.key), pinned = drop && at >= 0;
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
  const mid = pinned ? (to.width > to.height ? to.height : to.width) / 2 - 21 : 0; // (the tiles in the top bar are a bit smaller)
  chip.animate([{ transform: chip.style.transform, opacity: 1 }, { transform: `translate(${pinned ? to.left + to.width / 2 - 21 : to.left}px, ${to.top + mid}px)`, opacity: pinned ? 1 : 0 }],
    { duration: pinned ? 200 : 260, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "forwards" }).finished.then(done, done);
}
document.addEventListener("pointerup", () => endSideDrag(true));
document.addEventListener("pointercancel", () => endSideDrag(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sideDrag.chip) { e.stopPropagation(); endSideDrag(false); } }, true);

// ---- one highlight for the whole side bar: between a tile and the list (or two tiles) it glides over and changes shape.
// (inside the list, the list's own sliding highlight does it, see motion.js)
const sideBar = document.getElementById("sidebar"); // (4.0) the glide classes sit on it, not on <html>
const sideGlide = document.createElement("span");
sideGlide.className = "side-glide";
document.getElementById("sidebar").prepend(sideGlide);
let sideLit = null, sideLitBox = null, sideGliding = 0;
function sideLitNow() {
  const html = document.documentElement, tile = html.classList.contains("side-on-pin") && sidePinBox.querySelector(".side-pin.on");
  if (tile) return tile;
  if (document.querySelector("#accountTab:not([hidden])")) return null;
  const lit = document.querySelector(html.classList.contains("side-top") ? "#tabs .tab-group.has-page" : "#tabs .tab-group.here") || document.querySelector("#tabs button.active");
  return lit && (!html.classList.contains("side-top") || lit.offsetHeight) ? lit : null; // (MyVault isn't in the top bar's row)
}
const sideBoxOf = (el) => {
  const r = el.getBoundingClientRect(), bar = document.getElementById("sidebar").getBoundingClientRect();
  return { x: r.left - bar.left, y: r.top - bar.top, w: r.width, h: r.height, r: el.classList.contains("side-pin") ? parseFloat(getComputedStyle(el).borderTopLeftRadius) : r.height / 2 };
};
// (4.0) Sizes are read only once the window has drawn the frame (afterDrawn): reading them right after a page
// changed made the window work out the whole new page there and then, 10-40 ms, every frame of the glide.
const afterDrawn = (fn) => requestAnimationFrame(() => setTimeout(fn, 0));
let sideMeasure = 0;
function measureSideLit() {
  const run = ++sideMeasure;
  afterDrawn(() => { if (run === sideMeasure && !sideGliding && sideLit && sideLit.isConnected && sideLit.offsetHeight) sideLitBox = sideBoxOf(sideLit); });
}
function drawSideGlide() {
  const lit = document.documentElement.classList.contains("side-small") ? null : sideLitNow(), was = sideLit;
  if (lit === was) { if (lit && !sideGliding) measureSideLit(); return; }
  sideLit = lit;
  const html = document.documentElement, tile = (el) => el.classList.contains("side-pin");
  const from = was && sideLitBox;
  if (!lit || !from || !(tile(lit) || tile(was) || sideGliding) || !sideMotionOk() || document.body.classList.contains("chat-page")) {
    sideGliding = 0;
    sideBar.classList.remove("side-gliding");
    if (lit) measureSideLit();
    return;
  }
  const run = sideGliding = performance.now(), last = 340;
  sideBar.classList.add("side-gliding");
  let to = null, start = 0;
  const aim = () => afterDrawn(() => { if (sideGliding !== run) return; to = lit.isConnected && sideBoxOf(lit); if (to && to.w) requestAnimationFrame(frame); else stop(); });
  const stop = () => { if (sideGliding !== run) return; sideGliding = 0; sideBar.classList.remove("side-gliding"); measureSideLit(); };
  function frame() {
    if (sideGliding !== run) return;
    start = start || performance.now();
    const t = Math.min(1, (performance.now() - start) / last), k = 1 - (1 - t) ** 3.2;
    const at = sideLitBox = Object.fromEntries(Object.keys(to).map((key) => [key, from[key] + (to[key] - from[key]) * k]));
    Object.assign(sideGlide.style, { transform: `translate(${at.x}px, ${at.y}px)`, width: at.w + "px", height: at.h + "px", borderRadius: at.r + "px" });
    if (t < 1) { // (the goal can still be moving, when its group is opening: looked at again after this frame is drawn)
      afterDrawn(() => { if (sideGliding === run && lit.isConnected && lit.offsetHeight) to = sideBoxOf(lit); });
      return void requestAnimationFrame(frame);
    }
    // Hand over to the tile's (or the list's) own highlight, without a fade (once this last frame is drawn).
    sideLitBox = to;
    afterDrawn(() => {
      if (sideGliding !== run) return;
      sideGliding = 0;
      sideBar.classList.add("side-glided");
      sideBar.classList.remove("side-gliding");
      snapTabLine();
      requestAnimationFrame(() => requestAnimationFrame(() => { sideBar.classList.remove("side-glided"); if (!following) tabLine.classList.add("ready"); }));
    });
  }
  aim();
}

// (the highlight's own class changes, see motion.js, aren't a reason to draw the tiles again)
new MutationObserver((changes) => { if (changes.some((c) => c.target !== tabLine)) drawSidePins(); }).observe(document.getElementById("tabs"), { subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
drawSidePins();

// ---- folding in and out: everything goes to its new place in one movement. The icons and the highlight glide over,
// the names fade out (folding) or come in (unfolding), and the page moves along at the same speed.
const SIDE_FOLD_MS = 450;
const SIDE_ICONS = ".side-fold, .side-brand .mark, .side-search > svg, #tabs > button:not(.in-group) > svg, .tab-group-icon, .side-foot .side-link > svg, .side-me .avatar";
const SIDE_NAMES = ".side-name, .side-link > span, #tabs > button > span, #tabs .tab-badge, #mvSideState, .tab-group > span, .tab-group-arrow, .side-me-text, .side-pin";
const SIDE_LOOK = ["display", "flex-direction", "align-items", "place-items", "gap", "box-sizing", "padding", "width", "height", "overflow", "white-space", "text-overflow",
  "font", "letter-spacing", "color", "opacity", "background-color", "border-radius", "transform"];
let sideFolding = 0, sideFoldAnims = [];
const sideSeen = (what) => [...document.getElementById("sidebar").querySelectorAll(what)].filter((el) => !el.closest(".side-gone")
  && el.getClientRects().length && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
const sideSpots = (els) => new Map(els.map((el) => [el, el.getBoundingClientRect()]));
// A name that is on its way out: a copy that looks the same and stays where it was.
function sideGoneCopy(el, box, bar) {
  const copy = el.cloneNode(true), from = [el, ...el.querySelectorAll("*")], to = [copy, ...copy.querySelectorAll("*")];
  from.forEach((f, i) => {
    to[i].removeAttribute("id");
    if (f.ownerSVGElement) return;
    const look = getComputedStyle(f);
    to[i].style.cssText = SIDE_LOOK.map((k) => `${k}:${look.getPropertyValue(k)}`).join(";");
  });
  if (el.matches(".side-pin.on")) copy.style.backgroundColor = "transparent"; // (the highlight itself glides on)
  Object.assign(copy.style, { position: "absolute", margin: 0, left: box.left - bar.left + "px", top: box.top - bar.top + "px" });
  return copy;
}
function glideSideFold(small, set) {
  const html = document.documentElement, bar = document.getElementById("sidebar"), run = ++sideFolding;
  closeSideFly();
  const lit = () => html.classList.contains("side-small") ? document.querySelector("#tabs .tab-group.has-page") || document.querySelector("#tabs button.active") : sideLitNow();
  const noLit = document.body.classList.contains("chat-page") || !!document.querySelector("#accountTab:not([hidden])");
  // Where everything is now (also halfway through the last fold), and then where it ends up.
  const was = sideSpots(sideSeen(SIDE_ICONS)), barBox = bar.getBoundingClientRect(), litWas = noLit || !lit() ? null
    : html.classList.contains("side-folding") ? { ...sideBoxOf(sideGlide), r: parseFloat(getComputedStyle(sideGlide).borderTopLeftRadius) } : sideBoxOf(lit());
  const gone = small ? sideSeen(SIDE_NAMES).map((el) => sideGoneCopy(el, el.getBoundingClientRect(), barBox)) : [];
  // (4.0) The open page (and the player bar, the chat, the fade behind the list) move over with transform only:
  // they take their new place at once and glide there from the old one. Animating the page's padding laid the
  // whole page out again every frame, which is what made folding stutter on big pages.
  const slid = [document.querySelector("main > .tab-page:not([hidden])"), ...document.querySelectorAll(".player-bar, .chat-panel, .side-fade")]
    .filter((el) => el && el.getClientRects().length);
  const slidWas = slid.map((el) => el.getBoundingClientRect()); // (also halfway through the last fold)
  sideFoldAnims.forEach((a) => a.cancel());
  bar.querySelectorAll(".side-gone").forEach((el) => el.remove());
  html.classList.add("side-folding");
  set();
  snapTabLine();
  const ease = getComputedStyle(html).getPropertyValue("--ease").trim() || "ease", move = { duration: SIDE_FOLD_MS, easing: ease };
  const now = sideSpots(sideSeen(SIDE_ICONS)), anims = sideFoldAnims = [];
  const litNow = litWas && lit() && lit().offsetHeight ? sideBoxOf(lit()) : null;
  slid.forEach((el, i) => {
    const a = slidWas[i], b = el.getBoundingClientRect();
    if (el.classList.contains("side-fade")) {
      if (b.width && Math.abs(a.width - b.width) > .5) anims.push(el.animate([{ transform: `scaleX(${a.width / b.width})` }, { transform: "none" }], move));
    } else if (Math.abs(a.left - b.left) > .5) anims.push(el.animate([{ translate: `${a.left - b.left}px 0` }, { translate: "0 0" }], move));
  });
  const names = small ? [] : [...sideSpots(sideSeen(SIDE_NAMES))];
  for (const [el, to] of now) {
    const from = was.get(el);
    anims.push(el.animate(from ? [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }] : [{ opacity: 0 }, {}], move));
  }
  if (litNow) {
    const at = (b) => ({ opacity: 1, transform: `translate(${b.x}px, ${b.y}px)`, width: b.w + "px", height: b.h + "px", borderRadius: b.r + "px" });
    anims.push(sideGlide.animate([at(litWas), at(litNow)], { ...move, fill: "forwards" }));
  }
  if (gone.length) {
    const box = Object.assign(document.createElement("div"), { className: "side-gone" });
    box.setAttribute("aria-hidden", "true");
    box.append(...gone);
    bar.append(box);
    anims.push(box.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-10px)" }], { duration: 170, easing: "ease-out", fill: "forwards" }));
  }
  for (const [el, box] of names) { // (from the top down, only just)
    anims.push(el.animate(el.matches(".side-pin") ? [{ opacity: 0, transform: "scale(.85)" }, {}] : [{ opacity: 0, translate: "-10px 0" }, {}],
      { duration: 280, delay: 70 + 90 * box.top / innerHeight, easing: ease, fill: "backwards" }));
  }
  followTabLine(); // (until the page has moved over)
  // (The dunes are fixed behind the whole window, outside the page: they stay where they are by themselves.)
  // The list doesn't cut off an icon on its way (unless there's more in it than fits).
  const list = document.getElementById("tabs");
  // (on the list, not the whole window: a class on <html> makes the window work out the style of everything again)
  list.classList.toggle("side-fits", list.scrollHeight <= list.clientHeight + 1);
  Promise.allSettled(anims.map((a) => a.finished)).then(() => {
    if (run !== sideFolding) return;
    sideBar.classList.add("side-glided"); // (hands over to the normal highlight, without a fade)
    html.classList.remove("side-folding");
    list.classList.remove("side-fits");
    anims.forEach((a) => a.cancel());
    following = false; // (motion.js: the highlight stops following, the page is where it ends up)
    setTimeout(() => window.dispatchEvent(new Event("resize")), 80); // (what fits itself to the page's width does it once, a moment after, not in the same frame)
    bar.querySelectorAll(".side-gone").forEach((el) => el.remove());
    snapTabLine();
    drawSideGlide();
    requestAnimationFrame(() => requestAnimationFrame(() => { sideBar.classList.remove("side-glided"); if (!following) tabLine.classList.add("ready"); }));
  });
}

// ---- icons only, or the bar across the top: pointing at a group (or clicking it) slides out a small list with its pages
const sideFly = Object.assign(document.createElement("div"), { className: "side-fly" });
sideFly.setAttribute("role", "group");
document.body.append(sideFly);
let sideFlyHead = null, sideFlyTimer = 0;
const sideFlyPage = new WeakMap(); // (the page each row in the list goes to)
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
    setSideRun(row, b.dataset.run);
    sideFlyPage.set(row, b);
    row.append(b.querySelector("svg").cloneNode(true), Object.assign(document.createElement("span"), { textContent: sideName(b) }));
    row.addEventListener("click", () => { closeSideFly(); b.click(); });
    list.append(row);
  }
  const was = wasOpen && sideFly.firstElementChild.getBoundingClientRect(), wasLeft = wasOpen && sideFly.offsetLeft;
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
  if (sideMotionOk()) rollInSideFly(list, was, sideTopNow() ? Math.sign(parseFloat(sideFly.style.left) - wasLeft) : 0);
}
// The names in the list come in softly, one right after the other. Going from one group to the next, the list also
// changes size smoothly, and in the top bar the names come from the side you're going to.
function rollInSideFly(list, was, side) {
  const now = { width: list.offsetWidth, height: list.offsetHeight };
  if (was) list.animate([{ width: was.width + "px", height: was.height + "px", minWidth: 0, boxSizing: "border-box", overflow: "hidden" },
    { width: now.width + "px", height: now.height + "px", minWidth: 0, boxSizing: "border-box", overflow: "hidden" }],
  { duration: 240, easing: getComputedStyle(list).getPropertyValue("--ease").trim() || "ease" });
  const from = was && side ? `translateX(${side * 10}px)` : "translateY(-6px)";
  [...list.children].forEach((row, i) => row.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }],
    { duration: 240, delay: 20 + i * 30, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "backwards" }));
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
    if (e.pointerType !== "mouse" || sideDrag.chip) return;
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
// A page in the list can be pinned from here too: right-click it, or (top bar) drag it to the tiles.
sideFly.addEventListener("contextmenu", (e) => {
  const row = e.target.closest("button");
  if (!row) return;
  openPageMenu(sideFlyPage.get(row), e);
  closeSideFly();
});
sideFly.addEventListener("pointerdown", (e) => {
  const row = e.target.closest("button"), key = row && sideKey(sideFlyPage.get(row));
  if (!row || e.button !== 0 || e.pointerType !== "mouse" || !sideTopNow() || !sidePinsRoom.matches || sidePins.includes(key)) return;
  Object.assign(sideDrag, { row, key, x: e.clientX, y: e.clientY });
});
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
  drawSidePins();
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
sidePinsRoom.addEventListener("change", () => { drawSideGroups(); drawSidePins(); followTabLine(); });
// Pages scroll under the top bar: then the fade behind it gets stronger, so the names stay easy to read.
const drawSideScrolled = () => document.documentElement.classList.toggle("side-scrolled", scrollY > 6);
window.addEventListener("scroll", drawSideScrolled, { passive: true });

// (Storage and Remote only turn up once you're logged in)
// (a page's little badge coming or going doesn't count, that used to stop the highlight on its way)
new MutationObserver((changes) => { if (changes.some((c) => c.target.matches("button[data-tab]"))) drawSideHidden(); }).observe(document.getElementById("tabs"), { subtree: true, attributes: true, attributeFilter: ["hidden"] });
drawMenuPlace();
drawSideHidden();

// ---- a small dot on a page when something is running there: red when you're live or recording, green when a server is on.
// It shows on the page, its tile, and its group while that's closed.
const SIDE_RUNS = { live: "You're live", recording: "You're recording", servers: "A server is running" };
let sideServerOn = false, sideServerAt = 0, sideOldOn = false, sideOldAt = 0;
function setSideRun(el, run) {
  if ((el.dataset.run || "") === (run || "")) return;
  if (run) el.dataset.run = run; else delete el.dataset.run;
}
function sideRunsNow() {
  const s = LV.state || {}, obs = s.obs || {};
  return {
    live: !!(s.session || (s.twitch || {}).live || (s.youtube || {}).live || obs.streaming),
    recording: !!((obs.recording || {}).active || callRec),
    servers: sideServerOn || sideOldOn,
  };
}
function drawSideRuns() {
  const on = sideRunsNow();
  for (const b of sidePages()) {
    const key = sideKey(b);
    if (!(key in SIDE_RUNS) || !!b.dataset.run === on[key]) continue; // (nothing changed)
    b.dataset.title = b.dataset.title || b.title;
    b.title = on[key] ? `${sideName(b)}: ${SIDE_RUNS[key]}` : b.dataset.title;
    setSideRun(b, on[key] ? key : "");
    const tile = sidePinTiles().find((t) => t.dataset.key === key);
    if (tile) { setSideRun(tile, b.dataset.run); tile.title = on[key] ? b.title : sideName(b); }
  }
  for (const head of sideGroupHeads()) setSideRun(head, (groupButtons(head).find((b) => b.dataset.run && !b.hidden) || { dataset: {} }).dataset.run);
}
// Servers on this PC, and now and then the ones on the server PC.
async function checkSideServers() {
  const now = Date.now(), any = (res) => !!res && res.ok && (res.servers || []).some((s) => s.state === "running");
  if (now > sideServerAt) {
    sideServerAt = now + 10000;
    const res = await api("/api/gs-list", {}).catch(() => null);
    if (res && res.ok) { sideServerOn = any(res); if (!res.servers.length) sideServerAt = now + 60000; }
  }
  if (now > sideOldAt) {
    sideOldAt = now + 60000;
    const res = await api("/api/gs-old-list", {}).catch(() => null);
    sideOldOn = any(res);
    if (!res || !res.here) sideOldAt = now + 5 * 60000; // (no server PC, or it's off)
  }
}
window.addEventListener("load", () => setInterval(() => {
  if (document.hidden) return;
  checkSideServers();
  drawSideRuns();
}, 2000));
