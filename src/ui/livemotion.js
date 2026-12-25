// (3.25) Live in motion: nothing on the 4 Live tabs jumps any more.
// LVMO.watch(root, selector): when anything inside root changes (a card shows up, a panel opens, a pad goes,
// the Console fills a gap), the parts that move glide from where they were to where they are now, and new
// parts fade in one after another. Only transform + opacity, nothing loops, off with reduce motion / flat look.
const LVMO = (() => {
  const calm = () => typeof VHM === "undefined" || VHM.calm();
  const EASE = "cubic-bezier(.22, 1, .36, 1)", SHEET = "cubic-bezier(.32, .72, 0, 1)";
  const keyOf = (el) => el.dataset.k || el.dataset.c || el.dataset.id || el.dataset.i || el.id
    || (el.className && typeof el.className === "string" ? el.className.split(" ")[0] : el.tagName) + ":" + ((el.querySelector("h3, b") || {}).textContent || "").slice(0, 24);
  // where it sits in the page, without any running transform (offsetLeft/Top ignore transforms)
  const pos = (el) => { let x = 0, y = 0, e = el; while (e) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return [x, y]; };
  const watchers = [];

  function watch(root, selector, o = {}) {
    if (!root) return;
    const w = { root, selector, o, last: null };
    const measure = () => {
      if (!root.offsetParent && root.getClientRects().length === 0) return null;  // (hidden tab)
      const r0 = pos(root), m = new Map();
      root.querySelectorAll(selector).forEach((el) => {
        if (!el.offsetParent) return;
        const p = pos(el);
        m.set(keyOf(el), { el, x: p[0] - r0[0], y: p[1] - r0[1] });
      });
      return m;
    };
    // (4.0) Reading where things are while a page has just opened (or a number is counting) made the window lay out
    // the whole page there and then, often several times a frame. Nothing to glide from: learn the spots once the
    // frame is drawn, when reading them costs nothing. A hidden Live tab isn't measured at all.
    const page = root.closest(".tab-page");
    let learnSoon = 0;
    const learn = () => {
      if (learnSoon) return;
      learnSoon = requestAnimationFrame(() => setTimeout(() => { learnSoon = 0; if (!w.last) w.last = measure(); }, 0));
    };
    const run = () => {
      if (page && page.hidden) { w.last = null; return; }
      if (!w.last) return learn();
      const now = measure();
      if (!now) { w.last = null; return; }
      if (!w.last || calm() || (o.skip && o.skip())) { w.last = now; return; }
      let fresh = 0;
      // (4.0) Everything is read before anything is animated: reading after each new animation made the window work
      // out the styles again for every part (Stats: 14 times, ~100 ms).
      const busy = new Set(), at = new Map();
      for (const [k, n] of now) {
        if (!w.last.get(k)) { if (n.el.getAnimations().some((a) => a.playState === "running")) busy.add(n.el); }
        else if (n.el._lvmGlide && n.el._lvmGlide.playState === "running") { const t = getComputedStyle(n.el).transform; at.set(n.el, new DOMMatrix(t === "none" ? undefined : t)); }
      }
      for (const [k, n] of now) {
        const was = w.last.get(k);
        if (!was) {
          if (busy.has(n.el)) continue;
          n.el.animate([{ opacity: 0, transform: `translateY(${o.rise ?? 8}px) scale(${o.scale ?? .985})` }, { opacity: 1, transform: "none" }],
            { duration: 460, delay: Math.min(fresh++, 10) * 34, easing: EASE, fill: "backwards" });
          continue;
        }
        let dx = was.x - n.x, dy = was.y - n.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        // still gliding from the last change: start from where it is on screen right now
        const old = n.el._lvmGlide;
        if (old && at.has(n.el)) {
          const m = at.get(n.el);
          dx += m.e; dy += m.f;
          old.cancel();
        }
        n.el._lvmGlide = n.el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: o.dur || 480, easing: SHEET });
      }
      w.last = now;
    };
    w.run = run;
    // a MutationObserver runs before the next paint, so the first frame already shows the old spot
    // (4.0) Many changes in one frame are looked at once, after the window has laid them out and before it paints
    // them (a one-time ResizeObserver): measuring right at each change laid the whole page out each time.
    let soon = null;
    const runSoon = () => {
      if (soon) return;
      soon = new ResizeObserver(() => { soon.disconnect(); soon = null; run(); });
      soon.observe(root);
    };
    new MutationObserver((list) => {
      if (o.ignore && list.every((m) => m.target.closest && m.target.closest(o.ignore))) return;
      if (list.every((m) => m.target._lvmHeld && m.type === "attributes")) return; // (a number held while it counts)
      runSoon();
    }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "style"] });
    run();
    watchers.push(w);
  }
  // the window got bigger or smaller: just learn the new spots
  addEventListener("resize", () => watchers.forEach((w) => { w.last = null; requestAnimationFrame(w.run); }));

  // A sliding highlight behind the picked one (Overlays list, Stats switch). box: the container, on: the picked child.
  // (4.0) Placed once the window has laid the page out, just before it paints (a one-time ResizeObserver): reading
  // the spot right after the page was drawn made the window lay out the whole page in the middle of the click.
  function pill(box, on, cls, keep) {
    if (!box) return;
    if (box._lvmPillSoon) box._lvmPillSoon.disconnect();
    const ro = box._lvmPillSoon = new ResizeObserver(() => { ro.disconnect(); if (box._lvmPillSoon === ro) { box._lvmPillSoon = null; placePill(box, on, cls, keep); } });
    ro.observe(box);
  }
  function placePill(box, on, cls, keep) {
    let p = box.querySelector(":scope > ." + cls);
    if (!p) { p = document.createElement("span"); p.className = cls; p.setAttribute("aria-hidden", "true"); box.prepend(p); }
    if (!on || !on.offsetParent) { p.style.opacity = "0"; return; }
    const from = box._lvmPill;
    const to = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    Object.assign(p.style, { opacity: "1", width: to.w + "px", height: to.h + "px", transform: `translate(${to.x}px, ${to.y}px)` });
    box._lvmPill = to;
    if (keep) keep(to);
    if (from && !calm() && (from.x !== to.x || from.y !== to.y)) {
      p.animate([{ transform: `translate(${from.x}px, ${from.y}px) scale(${from.w / to.w}, ${from.h / to.h})`, transformOrigin: "0 0" },
        { transform: `translate(${to.x}px, ${to.y}px)`, transformOrigin: "0 0" }], { duration: 420, easing: SHEET });
    }
  }
  // A number that counts up changes its text every frame, and each change made the whole page lay itself out
  // again (slow frames on Stats). Holding the box at its final size while it counts keeps that work inside it.
  // (4.0) Numbers held in the same moment are all measured together, then all held (measuring one after holding the
  // last laid the page out each time).
  let holding = null;
  function hold(el, ms) {
    if (!el || calm()) return;
    if (!holding) { holding = []; queueMicrotask(() => { const all = holding; holding = null; all.map(([e, t]) => [e, t, e.getBoundingClientRect()]).forEach(([e, t, r]) => holdAt(e, t, r)); }); }
    holding.push([el, ms]);
  }
  function holdAt(el, ms, r) {
    if (!r.width) return;
    el._lvmHeld = true;
    Object.assign(el.style, { display: "inline-block", width: Math.ceil(r.width) + "px", height: Math.ceil(r.height) + "px", contain: "strict", whiteSpace: "nowrap" });
    clearTimeout(el._lvmHold);
    el._lvmHold = setTimeout(() => { for (const k of ["display", "width", "height", "contain", "whiteSpace"]) el.style[k] = ""; setTimeout(() => { el._lvmHeld = false; }); }, ms + 60);
  }
  // countUp with the box held at the new number's size
  function count(el, to, fmt, dur = 800) {
    if (calm() || typeof VHM === "undefined") { el.textContent = fmt(to); el.dataset.vhmN = to; return; }
    if (+el.dataset.vhmN === to) return;
    el.textContent = fmt(to);
    hold(el, dur);
    VHM.countUp(el, to, { fmt, dur });
  }
  return { watch, pill, calm, hold, count };
})();

// Start watching once the page parts exist (they're in index.html, filled later)
document.addEventListener("DOMContentLoaded", () => {
  const skipDrag = () => typeof LVL !== "undefined" && !!LVL.drag;
  // Console: the cards (raid card coming and going, Customize, the gap filler)
  const grid = () => $("lvGrid");
  const startGrid = () => { if (grid() && !grid()._lvm) { grid()._lvm = 1; LVMO.watch(grid(), ":scope > [data-c]", { skip: skipDrag, ignore: "#lvMsgs, .lv-events, .lvo-meter, #lvClock, #lvAirN, .lv-chart, #lvPrevCard video" }); } };
  new MutationObserver(startGrid).observe($("lvBody") || document.body, { childList: true });
  startGrid();
  // Sounds: pads, the editor panel, channel points
  LVMO.watch($("lvBoard"), ":scope > *, #lvPads > *, #lvPadPanel > *");
  // Overlays: the editor cards on the right, and the Input overlay page
  LVMO.watch($("lvAlerts"), ":scope > *", { ignore: ".lva-stage" });
  LVMO.watch($("lvInput"), ":scope > *, .lv-grid > *, .lv-col > *", { ignore: ".lvi-stage, iframe" });
  // Stats: every card, the hero numbers and both columns
  LVMO.watch($("lvStats"), ":scope > *, .lst-hero > *, .lst-trio > *, .lvr-stats > .lv-col > *");
  LVMO.watch($("lvTwitch"), ":scope > *, .lv-grid > .lv-col > *, .lv-nums > *");
});

// (3.25) The sand on Live: the wind picks up for a moment when something happens on your stream
// (an alert or a raid pops up, a sound plays, you go live, you send a raid).
(() => {
  const gust = () => { if (typeof VHDunes !== "undefined" && document.body.classList.contains("dunes-on")) VHDunes.gust(); };
  const wrap = (name, when = () => true) => {
    const f = window[name];
    if (typeof f !== "function") return;
    window[name] = function (...a) { const r = f.apply(this, a); if (when(...a)) gust(); return r; };
  };
  document.addEventListener("DOMContentLoaded", () => {
    wrap("lvToast", (t) => t && !t.quiet && t.emoji !== "⚠️");  // alerts, raids, channel points (not error notes)
    wrap("lvPlayPad");                        // a sound pad
    wrap("lvRaid");                           // you raid a friend
    wrap("lvaPreview");                       // trying an alert in the editor
    // going live
    let was = document.body.classList.contains("lv-onair");
    new MutationObserver(() => { const on = document.body.classList.contains("lv-onair"); if (on && !was) gust(); was = on; })
      .observe(document.body, { attributes: true, attributeFilter: ["class"] });
  });
})();
