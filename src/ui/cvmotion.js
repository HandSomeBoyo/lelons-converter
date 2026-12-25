// (3.25) Smooth changes on the Convert and History pages. Everything on these pages is shown, hidden, added and
// removed by plain code (el.hidden, a class, a list redrawn). This watches the page and makes each change glide:
// - what moved because something above it came or went slides to its new place,
// - what's new rises in, and what's gone fades out where it was,
// - a box that got taller or shorter opens or closes instead of jumping to its new size.
// The change is seen before the window paints it, so nothing jumps first. It only works at the moment something
// changes, moves things with transform (never layout), and is off in the flat look and with "reduce motion".
const CV_GLIDE = 460, CV_OUT = 220;

// boxes: the containers whose children each move on their own (the page itself is always one).
function cvFlow(tab, boxes) {
  const fixed = [tab, ...boxes.map((id) => $(id)).filter(Boolean)];
  let isBox = new Set(fixed);
  const MAX = 80; // (a long history: the rest is far below the window)
  let seen = null, width = 0;

  // Where everything is now, without counting animations on their way (offsetTop doesn't see transforms).
  function look() {
    const spots = new Map(), at = new Map([[tab, { x: 0, y: 0 }]]);
    const spot = (el) => {
      if (!el) return { x: 0, y: 0 };
      if (!at.has(el)) { const p = spot(el.offsetParent); at.set(el, { x: p.x + el.offsetLeft, y: p.y + el.offsetTop }); }
      return at.get(el);
    };
    isBox = new Set([...fixed, ...[...tab.querySelectorAll(".cv-day-box")].filter((el) => !el.closest(".cv-ghost"))]);
    for (const box of isBox) {
      if (box !== tab && !box.offsetHeight) continue;
      let n = 0;
      for (const el of box.children) {
        if (el.matches(".cv-ghost, .sub-tabs, .cv-pill, script, input[hidden]")) continue;
        if (++n > MAX) break;
        const w = el.offsetWidth, h = el.offsetHeight;
        if (!w || !h) continue;
        // (a heading held at the top of the window: where it is without that)
        spots.set(el, { ...spot(el.matches(".cv-day") ? box : el), w, h, box, cls: el.className, text: el.childElementCount ? null : el.textContent });
      }
    }
    return spots;
  }
  const parentSpot = (spots, r) => (r.box === tab ? { x: 0, y: 0 } : spots.get(r.box));

  // How far an element still is from its place, when it's caught halfway.
  function onItsWay(el) {
    if (!el._cvMove || el._cvMove.playState !== "running") return { x: 0, y: 0 };
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return { x: m.m41, y: m.m42 };
  }
  function glide(el, dx, dy) {
    const now = onItsWay(el);
    if (el._cvMove) el._cvMove.cancel();
    el._cvMove = el.animate([{ transform: `translate(${dx + now.x}px, ${dy + now.y}px)` }, { transform: "none" }], { duration: CV_GLIDE, easing: VHM.SHEET });
  }
  function rise(el, i) {
    el.animate([{ opacity: 0, translate: "0 10px", scale: .985 }, { opacity: 1, translate: "0 0", scale: 1 }], // (not transform: it may have to glide too)
      { duration: CV_GLIDE, delay: 50 + Math.min(i, 8) * 40, easing: VHM.EASE, fill: "backwards" });
  }
  // Taller: the new part is uncovered. Shorter: the old part (its own color) is drawn below and closes up.
  function resize(el, was, h) {
    const run = el._cvSize && el._cvSize.anim.playState === "running" ? el._cvSize : null;
    const left = run ? run.by * (1 - (run.anim.effect.getComputedTiming().progress || 0)) : 0;
    const by = was + left - h;
    if (run) run.anim.cancel();
    if (Math.abs(by) < 1) return;
    const css = getComputedStyle(el), r = css.borderBottomLeftRadius;
    const frames = by < 0
      ? [{ clipPath: `inset(0 0 ${-by}px 0 round ${r})` }, { clipPath: `inset(0 0 0 0 round ${r})` }]
      : [{ boxShadow: `0 ${Math.min(by, h)}px 0 0 ${css.backgroundColor}`, overflow: "visible" }, { boxShadow: `0 0 0 0 ${css.backgroundColor}`, overflow: "visible" }];
    el._cvSize = { by, anim: el.animate(frames, { duration: CV_GLIDE, easing: VHM.SHEET }) };
  }

  // A copy of something that just went away, as it looked, fading where it was.
  function copyOf(el, spots) {
    const r = spots.get(el), mine = isBox.has(el) ? [...spots].filter(([, s]) => s.box === el).map(([k]) => k) : null;
    const copy = el.cloneNode(!mine);
    copy.className = r.cls;
    copy.removeAttribute("hidden");
    if (r.text !== null) copy.textContent = r.text;
    if (mine) copy.append(...mine.map((k) => copyOf(k, spots)));
    return copy;
  }
  function ghost(el, spots) {
    const r = spots.get(el);
    let out = copyOf(el, spots);
    out.style.margin = "0";
    // Inside empty copies of the boxes it was in, so it keeps its looks.
    for (let box = r.box; box !== tab; box = spots.get(box).box) {
      const shell = box.cloneNode(false);
      shell.className = spots.get(box).cls;
      shell.removeAttribute("hidden");
      shell.style.cssText = "display:block;margin:0;padding:0;border:0;background:none;box-shadow:none;overflow:visible;max-width:none";
      shell.append(out);
      out = shell;
    }
    const holder = document.createElement("div");
    holder.className = "cv-ghost";
    holder.inert = true;
    holder.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
    // (pages/convert.css styles "#videoTab > ...": the outer box sits right in a holder, sized by it)
    holder.append(out);
    tab.append(holder);
    holder.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.985)" }], { duration: CV_OUT, easing: "ease-out", fill: "forwards" })
      .finished.catch(() => {}).then(() => holder.remove());
  }

  // (4.0) A page that is hidden, or has just opened, isn't measured right away: that made the window lay out the
  // whole new page in the middle of the click. Its spots are learnt once the frame is drawn (nothing to glide from).
  let learnSoon = 0;
  function update() {
    if (tab.hidden) { seen = null; return; }
    if (!seen) {
      if (!learnSoon) learnSoon = requestAnimationFrame(() => setTimeout(() => { learnSoon = 0; if (!seen && !tab.hidden && tab.offsetWidth) { seen = look(); width = tab.clientWidth; } }, 0));
      return;
    }
    if (!tab.offsetWidth) { seen = null; return; }
    const before = seen, now = seen = look(), w = tab.clientWidth;
    const still = !before || w !== width || VHM.calm(); // just opened, or the window changes size: things just stand where they are
    width = w;
    if (still) return;
    const gone = new Set([...before.keys()].filter((el) => !now.has(el)));
    const fresh = new Set([...now.keys()].filter((el) => !before.has(el)));
    // A row that was only made again (same place, same title) isn't new.
    const title = (el) => { const t = el.matches(".cv-day") ? el.firstElementChild : el.querySelector(".title"); return t ? t.textContent : ""; };
    for (const el of fresh) {
      const name = title(el);
      const old = name && [...gone].find((g) => before.get(g).box === now.get(el).box && title(g) === name);
      if (old) { before.set(el, before.get(old)); before.delete(old); gone.delete(old); fresh.delete(el); }
    }
    const top = tab.getBoundingClientRect().top;
    const inView = (r) => top + r.y < innerHeight + 200 && top + r.y + r.h > -200;
    let i = 0;
    for (const [el, r] of now) {
      if (fresh.has(el)) {
        if (!fresh.has(r.box) && inView(r)) rise(el, i++);
        continue;
      }
      const o = before.get(el), a = parentSpot(before, o), b = parentSpot(now, r);
      if (!a || !b || !(inView(r) || inView(o))) continue;
      const dx = o.x - a.x - (r.x - b.x), dy = o.y - a.y - (r.y - b.y);
      if (Math.abs(dx) + Math.abs(dy) > 1) glide(el, dx, dy);
      if (o.h !== r.h && el.matches(".jobs, .image-options, .preview, .playlist, .file-list")) resize(el, o.h, r.h);
    }
    for (const el of gone) if (!gone.has(before.get(el).box) && inView(before.get(el))) ghost(el, before);
  }
  // (percentages counting up change many times a second, and never move anything)
  const counting = (m) => m.target instanceof Element && m.target.matches(".pct, #convertState");
  new MutationObserver((list) => { if (!list.every(counting)) update(); }).observe(tab, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "class"] });
  new ResizeObserver(update).observe(tab);
}
cvFlow($("videoTab"), ["fmtPop", "filesWork", "fileScans", "fileList", "fileOptions", "watchBox", "watchList",
  "imagesWork", "imageList", "imageOptions", "queue", "jobs", "cvLatest", "cvLatestList"]);
cvFlow($("historyTab"), ["historyList"]);
