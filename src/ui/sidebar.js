// Hide pages you don't use from the side bar: right-click a page there, or pick them in Settings > Appearance.
// Remembered. Home always stays. A hidden page still opens from Search, and shows in the side bar while it's open.
const sideHidden = new Set(Array.isArray(loadPref("sideHidden")) ? loadPref("sideHidden") : []);
const sidePages = () => [...document.querySelectorAll("#tabs button[data-tab]")];
const sideName = (b) => b.querySelector("span").textContent;
// (data-tab changes to the last page used inside a place, so a place goes by its section)
const sideKey = (b) => b.dataset.section || b.dataset.tab;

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
document.getElementById("tabs").addEventListener("contextmenu", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (!b) return;
  e.preventDefault();
  if (b.dataset.tab === "home") return closeSideMenu();
  const item = (label, fn) => {
    const el = Object.assign(document.createElement("button"), { type: "button", textContent: label });
    el.addEventListener("click", () => { closeSideMenu(); fn(); });
    return el;
  };
  const key = sideKey(b), hidden = sideHidden.has(key);
  const items = [item(`${hidden ? "Show" : "Hide"} ${sideName(b)}`, () => setSideHidden(key, !hidden))];
  if (sideHidden.size) items.push(item("Show all pages", () => { sideHidden.clear(); savePref("sideHidden", []); drawSideHidden(); }));
  sideMenu.replaceChildren(...items);
  sideMenu.hidden = false;
  sideMenu.style.left = Math.min(e.clientX, innerWidth - sideMenu.offsetWidth - 8) + "px";
  sideMenu.style.top = Math.min(e.clientY, innerHeight - sideMenu.offsetHeight - 8) + "px";
});
document.addEventListener("pointerdown", (e) => { if (!sideMenu.contains(e.target)) closeSideMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !sideMenu.hidden) { e.stopPropagation(); closeSideMenu(); } }, true);
window.addEventListener("blur", closeSideMenu);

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
    document.getElementById("tabs").before(sideSearch);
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
