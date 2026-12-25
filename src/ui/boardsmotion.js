// (3.25) How the Boards page moves. The board is drawn from scratch on every change, so this looks at where
// everything was, lets it be drawn, and then glides each thing from its old place to its new one:
// - cards, lists and buttons slide, new ones fade in, removed ones fade out where they were
// - lists grow and shrink with what's in them
// - a drawing in the middle of a move carries on from where things are, so nothing jumps
// Off in the flat look (html.no-gpu) and with Windows' "reduce motion". Used by boards.js, needs vhmotion.js.

const BDM = (() => {
  const calm = () => !window.VHM || VHM.calm();
  const GLIDE = "cubic-bezier(.32, .72, 0, 1)", OUT = "cubic-bezier(.22, 1, .36, 1)";
  const ID = "bdm-glide", ENTER = "bdm-enter";
  const MAX_GONE = 12;  // at most this many fade out at once (a filter can hide a whole board)

  const BOARD = ".bd-canvas > :is(.bd-list, .bd-add-list, .bd-list-ph), .bd-canvas :is(.bd-card[data-id], .bd-card-ph, .bd-list-foot, .bd-composer), .bd-title";
  const CARD = ".bd-cd-cover, .bd-cd-top, .bd-cd-meta, .bd-cd-section, .bd-item, .bd-link-row, .bd-feed, .bd-item-add, .bd-cl-add, .bd-cd-side > *";
  const HOME = ".bd-tile, .bd-home-head, .bd-invite, .bd-home-login";

  function keyOf(el) {
    const id = el.dataset.k || el.dataset.id;
    if (id) return el.classList[0] + id;
    const home = el.parentElement.closest("[data-k], [data-id]");
    return el.classList[0] + (home ? home.dataset.k || home.dataset.id : "") + (el.closest(".bd-cd-side, #bdHome") ? el.textContent : "");
  }

  // What a list looks like right now: in the middle of growing that's its moving back, not its box.
  function boxOf(el) {
    const r = el.getBoundingClientRect();
    if (!el._bdBack) return r;
    const b = el._bdBack.el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: b.width, height: b.height, right: r.left + b.width, bottom: r.top + b.height };
  }

  // ---- before: where everything is
  function look(root, sel) {
    const was = new Map();
    if (root) was.base = root.getBoundingClientRect();
    if (calm() || !root || root.hidden) return was;
    for (const el of root.querySelectorAll(sel)) {
      const enter = el.getAnimations().find((a) => a.id === ENTER && a.playState === "running");
      const list = el.closest(".bd-list");
      was.set(keyOf(el), { el, r: boxOf(el), list: list && list.dataset.id,
        enter: enter && { frames: enter.effect.getKeyframes(), timing: enter.effect.getTiming(), at: enter.currentTime } });
    }
    return was;
  }

  const go = (el, frames, dur, easing = GLIDE, more) => { const a = el.animate(frames, { duration: dur, easing, ...more }); a.id = ID; return a; };
  function enter(el, frames, timing, at = 0) { const a = el.animate(frames, timing); a.id = ENTER; a.currentTime = at; return a; }

  // ---- after: glide there. o: {dur, skip (an id that's landing by itself), layer (where fading ones sit), inside (root moves on its own: only count moves inside it)}
  function glide(root, sel, was, o = {}) {
    if (!was.size || calm()) return;
    const { dur = 420, skip = "", layer = 40 } = o;
    const now = [...root.querySelectorAll(sel)].map((el) => ({ el, key: keyOf(el), r: el.getBoundingClientRect() }));  // (all measured first, moved after)
    const shift = new Map(), seen = new Set();
    const base = root.getBoundingClientRect();
    const own = o.inside ? { x: was.base.left - base.left, y: was.base.top - base.top } : { x: 0, y: 0 };
    let fresh = 0;
    for (const { el, key, r } of now) {
      seen.add(key);
      const w = was.get(key);
      if (skip && el.dataset.id === skip) continue;
      if (!w) {
        if (el.classList.contains("bd-list-foot")) continue;
        if (el.parentElement.closest("[data-bdnew]")) continue;  // (comes in with the thing it's in)
        el.dataset.bdnew = "";
        enter(el, [{ opacity: 0, transform: "translateY(8px) scale(.97)" }, { opacity: 1, transform: "none" }],
          { duration: 380, delay: Math.min(fresh++, 8) * 25, easing: OUT, fill: "backwards" });
        continue;
      }
      if (w.enter) { enter(el, w.enter.frames, w.enter.timing, w.enter.at); continue; }
      const d = { x: w.r.left - r.left, y: w.r.top - r.top };
      shift.set(el, d);
      let p = el.parentElement;
      while (p && p !== root && !shift.has(p)) p = p.parentElement;
      const up = (p && shift.get(p)) || own;  // (its list already carries it that far)
      const x = d.x - up.x, y = d.y - up.y;
      const list = el.closest(".bd-list");
      if (w.list && list && el.dataset.id && w.list !== list.dataset.id && el.classList.contains("bd-card")) { fly(el, w.r, r); continue; }
      if (Math.abs(x) > .5 || Math.abs(y) > .5) go(el, [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], dur);
      if (el.matches(".bd-list, .bd-add-list") && (Math.abs(w.r.width - r.width) > 1 || Math.abs(w.r.height - r.height) > 1)) {
        grow(el, w.r, r, dur);
        if (w.el !== el && w.el.className !== el.className) for (const kid of el.children) if (!kid.classList.contains("bd-back-move")) kid.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
      }
      if (el.classList.contains("bd-card") && w.el !== el) changed(el, w, r, dur);
    }
    // A list's box cuts off cards that glide in from below it: not while they're on their way.
    if (sel === BOARD) root.querySelectorAll(".bd-cards").forEach((box) => {
      clearTimeout(box._bdOpen);
      box.style.overflow = "";
      if ([...box.children].reduce((h, c) => h + c.offsetHeight + 8, 0) > box.clientHeight + 16) return;  // (a long list that scrolls)
      box.style.overflow = "visible";
      box._bdOpen = setTimeout(() => { box.style.overflow = ""; }, dur);
    });
    root.querySelectorAll("[data-bdnew]").forEach((el) => delete el.dataset.bdnew);
    // what's not there any more fades out where it was
    let gone = 0;
    for (const [key, w] of was) {
      if (seen.has(key) || gone >= MAX_GONE || !w.r.width || !w.el.matches(".bd-list, .bd-card, .bd-item, .bd-link-row, .bd-feed, .bd-tile, .bd-invite")) continue;
      if (w.el.classList.contains("bd-card") && w.list && !seen.has("bd-list" + w.list)) continue;  // (goes with its list)
      if (w.r.bottom < 0 || w.r.top > innerHeight || w.r.right < 0 || w.r.left > innerWidth) continue;
      gone++;
      const folded = w.el.classList.contains("bd-card") && root.querySelector(`.bd-list.collapsed[data-id="${CSS.escape(w.list || "")}"]`);
      leave(w.el, w.r, layer, folded ? 110 : 220);
    }
  }

  // A card that got a cover, or was just marked done.
  function changed(el, w, r, dur) {
    if (r.height > w.r.height + 1) go(el, [{ clipPath: `inset(0 0 ${r.height - w.r.height}px 0 round 12px)` }, { clipPath: "inset(0 0 0 0 round 12px)" }], dur);
    const cover = el.querySelector(".bd-cover");
    if (cover && !w.el.querySelector(".bd-cover")) go(cover, [{ opacity: 0 }, { opacity: 1 }], 450, "ease-out");
    const done = el.querySelector(".bd-due.done, .bd-badge.all-done");
    if (done && !w.el.querySelector(".bd-due.done, .bd-badge.all-done")) go(done, [{ transform: "scale(.8)" }, { transform: "none" }], 420, "cubic-bezier(.34, 1.4, .64, 1)");
  }

  // A list getting bigger or smaller. Only its back changes size (what's in it just slides), so it stays light.
  function grow(el, a, b, dur) {
    if (el._bdBack) el._bdBack.end();
    const cs = getComputedStyle(el);
    const back = document.createElement("i");
    back.className = "bd-back-move";
    Object.assign(back.style, { backgroundColor: cs.backgroundColor, boxShadow: cs.boxShadow, borderRadius: cs.borderRadius });
    Object.assign(el.style, { transition: "none", backgroundColor: "transparent", boxShadow: "none" });
    el.append(back);
    const end = () => {
      if (el._bdBack && el._bdBack.el !== back) return;
      el._bdBack = null;
      back.remove();
      el.style.backgroundColor = el.style.boxShadow = "";
      void el.offsetWidth;
      el.style.transition = "";
    };
    el._bdBack = { el: back, end };
    const move = back.animate([{ width: a.width + "px", height: a.height + "px" }, { width: b.width + "px", height: b.height + "px" }], { duration: dur, easing: GLIDE, fill: "forwards" });
    move.onfinish = end;
  }

  // A picture of something, on top of the page at r.
  function ghost(el, r, layer = 40) {
    const g = el.cloneNode(true);
    g.querySelectorAll(".bd-back-move").forEach((b) => b.remove());
    g.removeAttribute("id");
    g.inert = true;
    g.classList.add("bd-ghost", "bd-gone");
    Object.assign(g.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", margin: "0", zIndex: layer, transition: "none", backgroundColor: "", boxShadow: "" });
    document.body.append(g);
    return g;
  }
  function leave(el, r, layer, dur) {
    const g = ghost(el, r, layer);
    g.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.94)" }], { duration: dur, easing: "ease-out", fill: "forwards" }).onfinish = () => g.remove();
  }
  // A card that moved to another list by itself: it flies there over the lists.
  function fly(el, from, to) {
    const g = ghost(el, to);
    el.style.visibility = "hidden";
    const a = g.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }], { duration: 460, easing: GLIDE });
    a.onfinish = a.oncancel = () => { g.remove(); el.style.visibility = ""; };
  }

  // Changing the page without drawing it again (making room while dragging).
  function around(root, sel, change, o) {
    const was = look(root, sel);
    if (was.size) for (const w of was.values()) w.el.getAnimations().forEach((a) => { if (a.id === ID) a.cancel(); });
    change();
    glide(root, sel, was, o);
  }

  // The parts of a page or board rising in, one after another.
  function rise(els, o = {}) {
    if (calm()) return;
    [...els].slice(0, 14).forEach((el, i) => enter(el, [{ opacity: 0, transform: `translateY(${o.y || 18}px)` }, { opacity: 1, transform: "none" }],
      { duration: 560, delay: i * 45, easing: OUT, fill: "backwards" }));
  }

  // Something on top of the page closing: a still copy fades while the real one is already gone.
  function closing(el, frames, dur = 170) {
    if (calm() || !el.isConnected) return;
    const g = el.cloneNode(false);
    g.removeAttribute("id");
    g.inert = true;
    g.append(...el.childNodes);
    g.style.animation = "none";
    g.style.pointerEvents = "none";
    document.body.append(g);
    g.animate(frames, { duration: dur, easing: "ease-in", fill: "forwards" }).onfinish = () => g.remove();
  }

  // A bar that fills up slides on from where it was. key: whose bar it is.
  const bars = new Map();
  function bar(fill, key, pct) {
    const was = bars.get(key);
    bars.set(key, pct);
    fill.style.width = pct + "%";
    if (was !== undefined && was !== pct && !calm()) go(fill, [{ width: was + "%" }, { width: pct + "%" }], 500);
    return fill;
  }

  return { BOARD, CARD, HOME, GLIDE, calm, look, glide, around, rise, closing, bar, go };
})();
