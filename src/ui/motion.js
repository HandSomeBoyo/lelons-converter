// Smooth motion: popups, the chat panel and the account menu glide in and out, and a line slides
// under the active tab. Loaded before the other scripts.
//
// Popups are shown and hidden all over the app with `el.hidden = true / false`. For the ones below,
// hiding first plays the closing animation (class "leaving") and only then really hides them.
// Reading el.hidden gives the new value straight away, so the rest of the app doesn't notice.

// Like el.replaceChildren(...nodes), but nodes already in place stay put, and the old ones only go
// once the new ones are in. replaceChildren empties the list first: with a button in it focused,
// the browser lays out the empty page and the window jumps to the top.
function setChildren(parent, nodes, ...more) {
  nodes = [...nodes, ...more].map((n) => typeof n === "string" ? document.createTextNode(n) : n);
  const keep = new Set(nodes);
  let at = parent.firstChild;
  for (const node of nodes) {
    while (at && !keep.has(at)) at = at.nextSibling; // old ones are skipped here, removed below
    if (at === node) { at = at.nextSibling; continue; }
    parent.insertBefore(node, at);
  }
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
}

// A cached element: the one made before for this key if what it shows (sig) is the same, else a
// new one from make(). Lists that redraw often use it so unchanged rows aren't made again.
function keptNode(cache, key, sig, make) {
  const kept = cache.get(key);
  if (kept && kept.sig === sig) return kept.el;
  const el = make();
  cache.set(key, { el, sig });
  return el;
}
function forgetNodes(cache, keys) {
  const keep = new Set(keys);
  for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const LEAVE_MS = 220;

function smoothHidden(el) {
  let hidden = el.hasAttribute("hidden");
  let timer = null;
  Object.defineProperty(el, "hidden", {
    configurable: true,
    get: () => hidden,
    set(value) {
      value = !!value;
      if (value === hidden) return;
      hidden = value;
      clearTimeout(timer);
      if (!value) {
        el.classList.remove("leaving");
        el.removeAttribute("hidden");
        return;
      }
      if (reduceMotion.matches || !el.isConnected) {
        el.setAttribute("hidden", "");
        return;
      }
      el.classList.add("leaving");
      timer = setTimeout(() => {
        el.classList.remove("leaving");
        if (hidden) el.setAttribute("hidden", "");
      }, el._leaveMs || LEAVE_MS);
    },
  });
}

document.querySelectorAll(".modal, #chatPanel, #libMenu").forEach(smoothHidden);

// ---- the line under the active tab

const tabLine = document.createElement("span");
tabLine.className = "tab-line";
document.getElementById("tabs").append(tabLine);
let tabLineReady = false;

function moveTabLine(instant) {
  // (a page in a closed group, icons only, or the top bar: the highlight sits on the group)
  const active = document.querySelector("html:not(.side-small) #tabs .tab-group.here, html:is(.side-small, .side-top) #tabs .tab-group.has-page") || document.querySelector("#tabs button.active");
  // (and on a pinned tile, the tile has it)
  if (!active || !active.offsetHeight || document.querySelector("html.side-on-pin:not(.side-small)") || document.querySelector("#accountTab:not([hidden])")) {
    tabLine.style.opacity = "0";
    return;
  }
  tabLine.style.opacity = "1";
  const x = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`; // (the tabs are a list down the side)
  // Moving to a tab close by, the highlight slides there quickly. Going further it doesn't fly past
  // everything in between: it just fades in on the new tab.
  const from = tabLine.style.transform && /translate\([^,]*,\s*(-?[\d.]+)px/.exec(tabLine.style.transform);
  const far = !instant && tabLineReady && from && from.length > 1 && Math.abs(Number(from[1]) - active.offsetTop) > 90 && !reduceMotion.matches;
  if (far) tabLine.classList.remove("ready");
  tabLine.style.width = active.offsetWidth + "px";
  tabLine.style.height = active.offsetHeight + "px";
  tabLine.style.transform = x;
  if (far) {
    void tabLine.offsetWidth;
    tabLine.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "cubic-bezier(.2, .8, .2, 1)" });
    requestAnimationFrame(() => { if (!following) tabLine.classList.add("ready"); });
  }
  if (!tabLineReady) {
    // The first time it just appears there; after that it slides.
    tabLineReady = true;
    requestAnimationFrame(() => tabLine.classList.add("ready"));
  }
}

// (its own class changes don't count: those are just the slide starting and ending)
// (4.0) Moved once the new page is drawn: reading the tab's spot right after the page changed made the window lay the
// whole new page out there and then (10-40 ms on a big page), and again for every other change in the same click.
let tabLineSoon = 0;
function moveTabLineSoon() {
  if (tabLineSoon) return;
  tabLineSoon = requestAnimationFrame(() => setTimeout(() => { tabLineSoon = 0; moveTabLine(); }, 0));
}
new MutationObserver((changes) => { if (changes.some((c) => c.target !== tabLine)) moveTabLineSoon(); })
  .observe(document.getElementById("tabs"), { subtree: true, attributes: true, attributeFilter: ["class"] });
new MutationObserver(moveTabLineSoon).observe(document.getElementById("accountTab"), { attributes: true, attributeFilter: ["hidden"] });
// Resizing the window: the glass follows at once (no slide, no stretch).
// (Snapped without the slide: putting the slide back on only after the new spot is drawn.)
function snapTabLine() {
  tabLine.classList.remove("ready", "moving");
  moveTabLine(true);
  void tabLine.offsetWidth;
}
// (4.3.1) Looked at once the frame is drawn (and once per frame at most): reading it in the resize itself made the
// window lay the whole page out there and then, on every step of sizing the window, and once more after.
let tabLineResize = 0;
window.addEventListener("resize", () => {
  if (tabLineResize) return;
  tabLineResize = requestAnimationFrame(() => setTimeout(() => {
    tabLineResize = 0;
    snapTabLine();
    if (!following) requestAnimationFrame(() => tabLine.classList.add("ready"));
  }, 0));
});
// (3.12.3) The font coming in moves the buttons a little: the highlight snaps along, it doesn't slide in from above.
document.fonts && document.fonts.ready.then(() => { snapTabLine(); if (!following) requestAnimationFrame(() => tabLine.classList.add("ready")); });
moveTabLine();

// (nothing in the side bar moves while the app is still starting)
let sideStarted = false;
const sideMotionOk = () => sideStarted && !reduceMotion.matches && !document.documentElement.classList.contains("no-gpu");

// ---- the side bar: fold it in (icons only) and out again; remembered. A narrow window always shows it small.
function drawSideFold() {
  const small = sideSmallNow(), html = document.documentElement;
  const set = () => {
    html.classList.toggle("side-small", small);
    const fold = document.getElementById("sideFold"), title = small ? "Show the side bar" : "Make the side bar smaller";
    if (fold.title !== title) fold.title = title; // (not set again on every step of sizing the window)
    fold.classList.toggle("folded", small);
  };
  // (switching to or from the top bar has its own fade)
  const glide = html.classList.contains("side-small") !== small && !html.matches(".side-top, .side-moving") && sideMotionOk();
  if (glide) glideSideFold(small, set); else set(); // (glideSideFold is in sidebar.js)
}
// While the side bar changes size, the glass under the open page is moved along every frame,
// until the side bar is done (or a moment later, if that never comes).
let following = false, followGiveUp = 0;
function followTabLine() {
  followGiveUp = performance.now() + 1500;
  if (following) return;
  following = true;
  // (4.0) Each look is taken after a frame is drawn (reading it mid-change cost a whole-page layout every frame for
  // 1.5 s), and it stops as soon as the tab has stood still for a few frames.
  let still = 0, spot = "";
  const frame = () => setTimeout(() => {
    if (!following) return;
    snapTabLine();
    const now = tabLine.style.transform + tabLine.style.width + tabLine.style.height + tabLine.style.opacity;
    still = now === spot ? still + 1 : 0; spot = now;
    if (performance.now() < followGiveUp && still < 4) return void requestAnimationFrame(frame);
    following = false;
    tabLine.classList.add("ready");
  }, 0);
  requestAnimationFrame(frame);
}
document.getElementById("sideFold").addEventListener("click", () => {
  savePref("sideSmall", !document.documentElement.classList.contains("side-small"));
  drawSideFold();
  followTabLine();
});
window.addEventListener("resize", drawSideFold);
// The glass under the open page follows once the page has moved over.
document.body.addEventListener("transitionend", (e) => {
  if (e.target === document.body && e.propertyName === "padding-left") { following = false; window.dispatchEvent(new Event("resize")); }
});
drawSideFold();

// ---- side bar groups (Create, Plan, Stream, Your PCs): click one to open it, and the one that was open closes.
// Remembered. Going to a page opens its group. When the open page's own group is closed, the group's name gets the
// highlight instead. A closed group shows a dot when a page in it has news.
let sideGroupOpen = loadPref("sideGroupOpen") || "", sideGroupPage = null;
function groupButtons(head) {
  const out = [];
  for (let el = head.nextElementSibling; el && !el.classList.contains("tab-group") && el.id !== "appsSideBtn" && el.id !== "mvSideBtn"; el = el.nextElementSibling) if (el.matches("button[data-tab]")) out.push(el);
  return out;
}
// Pinned pages: up to 4 small tiles above the list (drawn in sidebar.js). A place goes by its section, because
// data-tab changes to the last page used inside it.
const sideKey = (b) => b.dataset.section || b.dataset.tab;
// Nothing is pinned to begin with: the row shows its empty places, each with a plus.
let sidePins = Array.isArray(loadPref("sidePins")) ? loadPref("sidePins") : [];
const sidePageNews = (b) => !b.hidden && !!b.querySelector(":is(.tab-badge, .tab-dot):not([hidden])");
// (icons only, or the bar across the top: a group's pages are in a list that slides out, see sidebar.js)
const sideHasLists = () => document.documentElement.matches(".side-small, .side-top");
// (the top bar only has room for the pinned pages in a wide window, same width as in sidebar.css)
const sidePinsRoom = matchMedia("(min-width: 1181px)");
const sideGroupHeads = () => [...document.querySelectorAll("#tabs .tab-group[data-group]")];
function drawSideGroups() {
  const page = document.querySelector("#tabs button.active"), lists = sideHasLists();
  const onPin = !!page && !page.hidden && sidePins.includes(sideKey(page)) && (!document.documentElement.classList.contains("side-top") || sidePinsRoom.matches);
  const wasOnPin = document.documentElement.classList.contains("side-on-pin");
  document.documentElement.classList.toggle("side-on-pin", onPin);
  // (the highlight comes or goes with it: it was left where it stood, and hid the page's name)
  if (wasOnPin !== onPin) moveTabLineSoon();
  if (page !== sideGroupPage) { // went to another page (a pinned one shows on its tile, so the list stays as it is)
    sideGroupPage = page;
    const home = page && sideGroupHeads().find((h) => groupButtons(h).includes(page));
    if (home && !(onPin && !sideHasLists()) && home.dataset.group !== sideGroupOpen) openSideGroup(home.dataset.group);
  }
  for (const head of sideGroupHeads()) {
    const shut = head.dataset.group !== sideGroupOpen, pages = groupButtons(head);
    head.classList.toggle("shut", shut);
    head.classList.toggle("has-page", pages.includes(page));
    head.classList.toggle("here", shut && pages.includes(page));
    head.setAttribute("aria-expanded", String(lists ? head.classList.contains("fly-open") : !shut));
    for (const b of pages) {
      b.classList.toggle("in-group", true);
      b.classList.toggle("group-shut", shut);
      if (shut) b.tabIndex = -1; else b.removeAttribute("tabindex");
    }
    const news = pages.some(sidePageNews);
    head.classList.toggle("has-news", news);
    head.classList.toggle("news", shut && news);
  }
}
function openSideGroup(group) {
  const other = group !== sideGroupOpen;
  sideGroupOpen = group;
  savePref("sideGroupOpen", group);
  drawSideGroups();
  if (!sideHasLists()) followTabLine(); // (icons only, or the top bar: nothing folds out, so the highlight just slides over)
  if (other) rollInSideGroup(group);
}
// The pages of the group you open come in softly, one right after the other.
function rollInSideGroup(group) {
  const head = sideGroupHeads().find((h) => h.dataset.group === group);
  if (!head || sideHasLists() || !sideMotionOk()) return;
  groupButtons(head).filter((b) => !b.hidden && !b.classList.contains("side-hidden")).forEach((b, i) => b.animate(
    [{ opacity: 0, transform: "translateY(-7px)" }, { opacity: 1, transform: "none" }],
    { duration: 260, delay: 30 + i * 35, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "backwards" }));
}
document.getElementById("tabs").addEventListener("click", (e) => {
  const head = e.target.closest(".tab-group[data-group]");
  if (head && !sideHasLists()) openSideGroup(head.classList.contains("shut") ? head.dataset.group : "");
});
document.getElementById("tabs").addEventListener("keydown", (e) => {
  const head = e.target.closest(".tab-group[data-group]");
  if (head && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); head.click(); }
});
// A page opened (or a badge changed) while its group is closed: keep things right.
new MutationObserver(() => drawSideGroups()).observe(document.getElementById("tabs"), { subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
drawSideGroups();
sideStarted = true;

/* ---- scrolling stays inside the open panel
   When the mouse is over a popup, Settings, a menu or a side panel, the wheel
   should only ever scroll that panel. Without this, reaching the end of the
   panel (or scrolling over a part that doesn't scroll) passes the scroll on
   to the page behind it. The side bar and the player bar are left alone. */
(() => {
  const free = (el) => el.matches(".sidebar, .player-bar");
  const canScroll = (el, dy) => {
    if (el.scrollHeight <= el.clientHeight + 1) return false;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== "auto" && oy !== "scroll" && oy !== "overlay") return false;
    return dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  };
  document.addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.defaultPrevented) return;
    const dy = e.deltaY;
    if (!dy || Math.abs(e.deltaX) > Math.abs(dy)) return;
    let el = e.target instanceof Element ? e.target : null;
    let panel = null;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (getComputedStyle(n).position === "fixed") panel = n;
    }
    if (!panel || free(panel)) return;
    for (let n = el; n; n = n.parentElement) {
      if (canScroll(n, dy)) return;
      if (n === panel) break;
    }
    e.preventDefault();
  }, { passive: false, capture: true });
})();
