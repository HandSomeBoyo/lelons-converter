// (3.25) Motion for the Recording page (Games, POVs, Clips). Loaded after vhmotion.js, before games.js.
// Only movement and fades, each plays once, and a new move always starts from where things are right now,
// so clicking fast never makes anything jump back. Nothing moves in the calm look (VHM.calm).
const RecMo = (() => {
  const calm = () => !window.VHM || VHM.calm();
  const near = (r) => r.width > 0 && r.bottom > -200 && r.top < innerHeight + 200; // (far off screen: no need to move it)

  // Slide an element to where it is now from where it was. A slide on its way is taken over, not restarted.
  function glide(el, was, dur = 420) {
    if (el._recGlide) { el._recGlide.cancel(); el._recGlide = null; }
    const now = el.getBoundingClientRect(), dx = was.left - now.left, dy = was.top - now.top;
    if ((Math.abs(dx) < .5 && Math.abs(dy) < .5) || !(near(was) || near(now))) return;
    const a = el._recGlide = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: dur, easing: VHM.SHEET });
    a.onfinish = () => { if (el._recGlide === a) el._recGlide = null; };
  }

  const appear = (el, delay = 0, y = 10) => el.animate([{ opacity: 0, transform: `translateY(${y}px) scale(.98)` }, { opacity: 1, transform: "none" }],
    { duration: 420, delay, easing: VHM.EASE, fill: "backwards" });

  // Something that's leaving stays in its spot (on top of the layout) while it fades out.
  // (box has position: relative; el can still be on the page: then a copy fades.)
  function ghost(el, box, r = el.getBoundingClientRect()) {
    if (calm() || !near(r)) return el.isConnected || el.remove();
    const g = el.isConnected ? el.cloneNode(true) : el, b = box.getBoundingClientRect();
    if (g !== el) g.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
    g.removeAttribute("id");
    g.removeAttribute("data-id");
    g.inert = true;
    g.classList.add("rec-ghost");
    Object.assign(g.style, { left: r.left - b.left - box.clientLeft + box.scrollLeft + "px", top: r.top - b.top - box.clientTop + box.scrollTop + "px", width: r.width + "px", height: r.height + "px" });
    box.append(g);
    const a = g.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.96)" }], { duration: 200, easing: "ease-out", fill: "forwards" });
    a.onfinish = a.oncancel = () => g.remove();
  }

  // A list of cards. items: [{ key, sig, make() }]. A card that shows the same thing stays the same card (its picture
  // never flashes), cards glide to their new spot, new ones come in, and ones that are gone fade out.
  // o.fresh(card): how a card that just arrived comes in; o.first(cards): how the first look comes in.
  function list(box, items, o = {}) {
    const kids = box._recKids || (box._recKids = new Map()), first = !kids.size;
    const show = !calm() && box.getClientRects().length > 0;
    const was = new Map();
    if (show) for (const [key, k] of kids) if (k.el.isConnected) was.set(key, k.el.getBoundingClientRect());
    const next = new Map(), fresh = [], gone = [];
    for (const it of items) {
      const old = kids.get(it.key);
      if (old && old.sig === it.sig && old.el.isConnected) { next.set(it.key, old); continue; }
      const el = it.make();
      next.set(it.key, { sig: it.sig, el });
      if (!old) { fresh.push(el); continue; }
      const a = old.el.querySelector("img"), b = el.querySelector("img"); // the picture is loaded already: keep it
      if (a && b && a.src === b.src && a.complete && a.naturalWidth) { a.className = b.className; if (b.classList.contains("fade-pic")) a.classList.add("in"); b.replaceWith(a); }
    }
    for (const [key, k] of kids) if (!next.has(key)) gone.push([k.el, was.get(key)]);
    const ghosts = [...box.children].filter((x) => x.classList.contains("rec-ghost"));
    setChildren(box, [...next.values()].map((k) => k.el), ...ghosts);
    box._recKids = next;
    if (!show) return;
    for (const [el, r] of gone) if (r) ghost(el, box, r);
    // (all the measuring first, then the moving: the window lays the page out once)
    const moves = [];
    for (const [key, k] of next) if (was.has(key)) { if (k.el._recGlide) { k.el._recGlide.cancel(); k.el._recGlide = null; } moves.push([k.el, was.get(key)]); }
    const now = moves.map(([el]) => el.getBoundingClientRect());
    moves.forEach(([el, r], i) => { if (r.left !== now[i].left || r.top !== now[i].top) glide(el, r); });
    if (first && o.first) return o.first(fresh);
    fresh.filter((el) => near(el.getBoundingClientRect())).slice(0, 14).forEach((el, i) => (o.fresh && !gone.length && fresh.length < 3 ? o.fresh(el) : appear(el, (gone.length ? 60 : 0) + i * 26)));
  }

  // Change something in a box (a line comes or goes, a card gets taller): the rest glides to its new spot
  // and what's new fades in. leaving: parts that are about to go, they fade out in place.
  function shift(box, change, ...leaving) {
    if (calm() || !box || !box.getClientRects().length) return change();
    const was = new Map([...box.children].filter((x) => !x.matches(".rec-ghost, .rec-scene, .sub-tabs, .rec-pill")).map((x) => [x, x.getBoundingClientRect()]));
    leaving.forEach((x) => { if (x && x.getBoundingClientRect().height) ghost(x, box); });
    change();
    const now = [...box.children].filter((x) => !x.matches(".rec-ghost, .rec-scene, .sub-tabs, .rec-pill"));
    now.forEach((x) => { if (x._recGlide) { x._recGlide.cancel(); x._recGlide = null; } });
    const rects = now.map((x) => x.getBoundingClientRect());
    now.forEach((x, i) => {
      const r = was.get(x);
      if (r && r.height) { if (rects[i].height && (r.left !== rects[i].left || r.top !== rects[i].top)) glide(x, r, 360); }
      else if (rects[i].height) appear(x, 0, 6);
    });
  }

  // A window that gets taller or shorter (the trimmer opens): it grows to its new size from where it was.
  function grow(card, change) {
    if (calm() || !card) return change();
    const r = card.getBoundingClientRect();
    change();
    const n = card.getBoundingClientRect(), dy = r.top - n.top, dh = Math.round(n.height - r.height);
    if (!dh) return;
    const cut = (px) => `inset(0 0 ${px}px 0 round 20px)`;
    card.animate(dh > 0 ? [{ transform: `translateY(${dy}px)`, clipPath: cut(dh) }, { transform: "none", clipPath: cut(0) }]
      : [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 360, easing: VHM.SHEET });
  }

  // The pill under the picked button of a switch slides over to the new one. mem keeps its spot when the switch is drawn again.
  const pills = new Set();
  function pill(box, mem = box, slide = true) {
    const on = box.querySelector("button.on, button.active");
    let p = box.querySelector(":scope > .rec-pill");
    if (!on || !on.offsetWidth) return;
    if (!p) { p = document.createElement("i"); p.className = "rec-pill"; p.setAttribute("aria-hidden", "true"); box.prepend(p); sized.observe(box); }
    pills.add(box);
    box._recMem = mem;
    const to = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    let from = mem._recSpot;
    if (p._run) { // still sliding: go on from where it is now
      const a = p.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (!slide && from && from.x === to.x && from.w === to.w) return;
      from = { x: a.left - b.left - box.clientLeft, y: a.top - b.top - box.clientTop, w: a.width, h: a.height };
      p._run.cancel(); p._run = null;
    }
    mem._recSpot = to;
    Object.assign(p.style, { width: to.w + "px", height: to.h + "px", transform: `translate(${to.x}px, ${to.y}px)` });
    if (!slide || calm() || !from || (from.x === to.x && from.y === to.y && from.w === to.w)) return;
    const a = p._run = p.animate([{ transform: `translate(${from.x}px, ${from.y}px) scale(${from.w / to.w}, ${from.h / to.h})` }, { transform: p.style.transform }], { duration: 340, easing: VHM.SHEET });
    a.onfinish = () => { if (p._run === a) p._run = null; };
  }
  const settle = () => { for (const box of pills) if (box.isConnected) pill(box, box._recMem, false); else pills.delete(box); };
  const sized = new ResizeObserver(settle); // (a narrower window, a longer number: the pill stays under its button)

  // A window closes back into the card it came from. Returns how long that takes (0: no card to go to).
  function closeInto(dialog, to) {
    if (calm() || !dialog || !to || !to.isConnected) return 0;
    const t = to.getBoundingClientRect();
    if (!t.width || t.bottom < 40 || t.top > innerHeight - 40) return 0;
    const from = getComputedStyle(dialog).transform;
    if (dialog._recOpen) dialog._recOpen.cancel();
    const b = dialog.getBoundingClientRect(), s = Math.min(1, Math.max(.2, t.width / b.width));
    dialog.style.transformOrigin = "0 0";
    dialog._recShut = dialog.animate([{ transform: from, opacity: 1 }, { opacity: .9, offset: .45 }, { transform: `translate(${t.left - b.left}px, ${t.top - b.top}px) scale(${s})`, opacity: 0 }],
      { duration: 300, easing: VHM.SHEET, fill: "forwards" });
    return 300;
  }
  function stopClose(dialog) { // (opened again before it was gone)
    if (dialog._recShut) { dialog._recShut.cancel(); dialog._recShut = null; }
    dialog.style.transformOrigin = "";
  }

  // New words in a line fade in.
  function text(el, words) {
    if (el.textContent === words) return;
    el.textContent = words;
    if (words && !calm()) el.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: VHM.EASE });
  }

  return { list, shift, grow, pill, closeInto, stopClose, ghost, text };
})();
