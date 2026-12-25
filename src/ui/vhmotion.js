// VHM: small shared motion helpers for the per-page designs (pages/*.css).
// Apple-style: short, springy, only opacity + transform, nothing loops, and everything turns
// itself off with Windows' "reduce motion" or the flat look (html.no-gpu).
// Loaded before the page scripts, so any page script can use window.VHM.
(function () {
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const calm = () => reduce.matches || root.classList.contains("no-gpu");
  const EASE = "cubic-bezier(.22, 1, .36, 1)";     // things appearing (same as --ease-out)
  const SHEET = "cubic-bezier(.32, .72, 0, 1)";     // panels and sheets (same as --ease)
  const SPRING = "cubic-bezier(.34, 1.4, .64, 1)";  // presses and pops (same as --spring)

  // Parts rise in one after another. nodes: array or NodeList. Returns nothing.
  function stagger(nodes, o = {}) {
    if (calm()) return;
    const { y = 10, scale = 1, delay = 0, step = 32, dur = 520, max = 16 } = o;
    [...nodes].slice(0, max).forEach((el, i) => el.animate(
      [{ opacity: 0, transform: `translateY(${y}px) scale(${scale})` }, { opacity: 1, transform: "none" }],
      { duration: dur, delay: delay + i * step, easing: EASE, fill: "backwards" }));
  }

  // A number counts up (or down) to its new value. fmt(n) makes the text (default: whole number with spaces).
  function countUp(el, to, o = {}) {
    const { dur = 800, from = parseFloat(String(el.dataset.vhmN ?? "0")) || 0, fmt = (n) => Math.round(n).toLocaleString() } = o;
    el.dataset.vhmN = to;
    if (calm() || from === to || !el.isConnected) { counting.delete(el); el.textContent = fmt(to); return; }
    // (4.0) All numbers count in one loop, and only the text itself changes (not the element's children): replacing
    // the text node each frame woke every watcher of the page, which then measured it (forced layouts, ~15 fps on Stats).
    const text = el.firstChild && el.firstChild.nodeType === 3 && !el.firstChild.nextSibling ? el.firstChild : null;
    if (!text) el.textContent = fmt(from);
    counting.set(el, { t0: performance.now(), dur, from, to, fmt, text: el.firstChild });
    if (!countRaf) countRaf = requestAnimationFrame(countTick);
  }
  const counting = new Map();
  let countRaf = 0;
  function countTick(t) {
    countRaf = 0;
    for (const [el, c] of counting) {
      const k = Math.max(0, Math.min(1, (t - c.t0) / c.dur)), e = 1 - Math.pow(1 - k, 4), s = c.fmt(c.from + (c.to - c.from) * e);
      if (!el.isConnected || c.text.parentNode !== el) { counting.delete(el); continue; } // (redrawn meanwhile: its new text stands)
      if (c.text.data !== s) c.text.data = s;
      if (k >= 1) counting.delete(el);
    }
    if (counting.size) countRaf = requestAnimationFrame(countTick);
  }

  // FLIP: call with the items, then a function that changes the DOM (reorder/add/remove);
  // items that stay glide from their old spot to the new one, new ones fade in.
  function flip(items, change, o = {}) {
    const { dur = 420 } = o;
    const before = new Map([...items].map((el) => [el, el.getBoundingClientRect()]));
    change();
    if (calm()) return;
    for (const [el, r] of before) {
      if (!el.isConnected) continue;
      const n = el.getBoundingClientRect();
      const dx = r.left - n.left, dy = r.top - n.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: dur, easing: SHEET });
    }
  }

  // Swap what a box shows with a quick cross-fade (dir: 1 = forward/slides left, -1 = back, 0 = fade).
  function swap(el, change, o = {}) {
    const { dir = 0, dist = 14, dur = 300 } = o;
    if (calm()) { change(); return; }
    change();
    el.animate([{ opacity: 0, transform: `translateX(${dir * dist}px)` }, { opacity: 1, transform: "none" }], { duration: dur, easing: EASE });
  }

  // A little spring pop (a badge, a new card, a check mark).
  function pop(el, o = {}) {
    if (calm() || !el) return;
    const { from = .86, dur = 460 } = o;
    el.animate([{ opacity: 0, transform: `scale(${from})` }, { opacity: 1, transform: "none" }], { duration: dur, easing: SPRING });
  }

  window.VHM = { calm, stagger, countUp, flip, swap, pop, EASE, SHEET, SPRING };
})();
