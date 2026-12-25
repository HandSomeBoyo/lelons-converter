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

// ---- pinned pages: up to 4 icon tiles above the list. Right-click a page to pin it, drag the tiles to move them.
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
  if (sidePinDrag.tile && sidePinDrag.moved) return; // (it's drawn when you let go)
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
  const now = tiles.length && tiles.length < SIDE_PINS_MAX ? [...tiles, sidePinAdd] : tiles;
  // Only touched when a tile came, went or moved. The others glide to their new place, a new one pops in.
  if (now.length !== sidePinBox.children.length || now.some((t, i) => t !== sidePinBox.children[i])) {
    const was = new Map([...sidePinBox.children].map((t) => [t, t.getBoundingClientRect()]));
    sidePinBox.replaceChildren(...now);
    if (was.size && !reduceMotion.matches) for (const t of now) glideSidePin(t, was.get(t));
  }
  sidePinBox.hidden = !tiles.length;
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
  drawSidePins();
  drawSideGroups();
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
