// (3.25) Motion on the Docs page: everything that changes glides there. Uses VHM (vhmotion.js) and wraps a few
// functions of docs.js, so docs.js itself doesn't know about it. Nothing here runs while the page sits still.
// - Opening a document: its row grows into the page. Going back: the page shrinks into its row.
// - The list: rows glide when you pin, sort, search or delete, folders slide in and out sideways.
// - Outline, guide, comments and the find box: the page glides aside instead of jumping.
// - Menus close softly. Switching page and zooming glide.
// Movement is transform and opacity only, which the graphics card does by itself. The one exception is the height
// of the list's box, which is a small box that moves for a moment.
// Off in the flat look (html.no-gpu) and with "reduce motion", like the rest (VHM.calm).

(function () {
  const { calm, EASE, SHEET, SPRING } = VHM;
  const grid = $("docsGrid"), chips = $("docsFolders");
  const wrap = (name, make) => { window[name] = make(window[name]); };
  const run = (el, name, frames, o) => { // one animation of each kind per element: a new one takes over
    el._dm = el._dm || {};
    if (el._dm[name]) el._dm[name].cancel();
    return (el._dm[name] = el.animate(frames, { easing: SHEET, fill: "backwards", ...o }));
  };
  const rise = (el, o = {}) => run(el, "in", [{ opacity: 0, transform: `translate(${o.x || 0}px, ${o.y ?? 12}px)` }, { opacity: 1, transform: "none" }],
    { duration: o.dur || 480, delay: o.delay || 0, easing: EASE });

  // A copy of something that just went away, fading out where it was.
  function ghost(el, box, parent, frames, o = {}) {
    const copy = el.cloneNode(true);
    copy.hidden = false;
    copy.removeAttribute("hidden");
    copy.inert = true;
    copy.setAttribute("aria-hidden", "true");
    delete copy.dataset.key;
    copy.classList.add("dm-ghost");
    Object.assign(copy.style, { left: box.x + "px", top: box.y + "px", width: box.w + "px", height: box.h + "px" });
    parent.append(copy);
    copy.scrollTop = o.scroll || 0;
    copy.animate(frames, { duration: o.dur || 200, easing: "ease-out", fill: "forwards" }).finished.finally(() => copy.remove());
  }

  // ---------------------------------------------------------------- the list

  let shownView = null, reopening = false;
  const viewNow = () => docsWhere + "|" + docsFolderAt;
  const depth = (id) => (id ? folderPath(id).length : 0);

  // Where each row and folder is, inside its own box. (Only reads.)
  function spots() {
    const out = new Map();
    for (const box of [chips, grid]) {
      const b = box.getBoundingClientRect();
      for (const el of box.children) {
        if (!el.dataset.key) continue;
        const r = el.getBoundingClientRect();
        out.set(el.dataset.key, { el, box, x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height, seen: r.bottom > -80 && r.top < innerHeight + 80 });
      }
    }
    return out;
  }

  function glide(before, h0, top0) {
    // Stop what's still moving first, so the new places are the real ones. (They start from where they were on screen.)
    for (const el of [...grid.children, ...chips.children]) if (el._dm) Object.values(el._dm).forEach((a) => a.cancel());
    if (grid._dm) Object.values(grid._dm).forEach((a) => a.cancel());
    const after = spots(), g = grid.getBoundingClientRect(), moves = [];
    let fresh = 0;
    for (const [key, now] of after) {
      const was = before.get(key);
      if (!was) { if (now.seen && fresh < 14) rise(now.el, { y: 10, delay: fresh++ * 24, dur: 420 }); continue; }
      const dx = was.x - now.x, dy = was.y - now.y;
      if ((Math.abs(dx) > .5 || Math.abs(dy) > .5) && (was.seen || now.seen)) moves.push({ el: now.el, dx, dy, far: Math.abs(dy) });
    }
    // Rows that pass each other are solid while they move, so their words don't mix. The ones on their way up go on
    // top, and the one that travels furthest (the document you pinned) over all of them.
    const top = moves.reduce((a, b) => (b.far > (a ? a.far : 0) ? b : a), null);
    for (const m of moves) {
      const lift = m === top && moves.length > 1 && moves.filter((x) => x.far === m.far).length === 1;
      m.el.classList.add("dm-move");
      m.el.classList.toggle("dm-up", m.dy > 0);
      m.el.classList.toggle("dm-lift", lift);
      const a = run(m.el, "move", [{ transform: `translate(${m.dx}px, ${m.dy}px)` }, { transform: "none" }], { duration: 460 });
      a.finished.catch(() => {}).finally(() => { if (m.el._dm.move === a) m.el.classList.remove("dm-move", "dm-up", "dm-lift"); });
    }
    let gone = 0;
    for (const [key, was] of before) {
      if (after.has(key) || !was.seen || gone++ > 14) continue;
      ghost(was.el, was, was.box, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.98)" }], { dur: 180 });
    }
    if (h0 && g.height && Math.abs(h0 - g.height) > 1) run(grid, "size", [{ height: h0 + "px" }, { height: g.height + "px" }], { duration: 420 }).effect.updateTiming({ fill: "none" });
    const dy = top0 - (g.top + scrollY);
    if (h0 && g.height && Math.abs(dy) > .5) run(grid, "move", [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 420 });
  }

  // The parts of the Docs home coming in. dir: 0 = from below, 1 = from the right (into a folder), -1 = from the left (out again).
  function enter(dir, whole, delay = 0) {
    const x = dir * 26, y = dir ? 0 : 12;
    let i = 0;
    const next = (el) => { if (el && !el.hidden && el.offsetWidth) rise(el, { x, y, delay: delay + Math.min(i++, 14) * 28 }); };
    if (whole) for (const el of [document.querySelector("#docsHome > .headline"), document.querySelector("#docsHome .dbx-bar"), $("docsWhere"), document.querySelector("#docsHome .docs-list-head")]) next(el);
    else next($("docsListTitle"));
    next($("docsCrumbs"));
    [...chips.children, $("dbxNewFolder")].forEach(next);
    if (whole && grid.offsetWidth) run(grid, "in", [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: delay + 60 });
    [...grid.children].slice(0, 14).forEach(next);
    [$("docsNothing"), $("docsEmpty"), $("docsLoggedOut")].forEach(next);
    if (whole) next($("docsTrash"));
  }

  wrap("drawDocsHome", (base) => function () {
    const on = !calm() && !$("docsTab").hidden && !$("docsHome").hidden && !document.hidden;
    const was = shownView, same = was !== null && was === viewNow();
    if (!on) { base(); shownView = $("docsTab").hidden || $("docsHome").hidden ? null : viewNow(); return; }
    grid.querySelectorAll(".dm-ghost").forEach((x) => x.remove());
    chips.querySelectorAll(".dm-ghost").forEach((x) => x.remove());
    const before = same ? spots() : null, g = grid.getBoundingClientRect(), h0 = g.height, top0 = g.top + scrollY;
    const nothing = $("docsNothing").hidden, empty = $("docsEmpty").hidden;
    base();
    shownView = viewNow();
    if (same) {
      glide(before, h0, top0);
      if (nothing && !$("docsNothing").hidden) rise($("docsNothing"));
      if (empty && !$("docsEmpty").hidden) rise($("docsEmpty"), { y: 6, dur: 320 });
    } else if (was === null) {
      if (!reopening) enter(0, true);
    } else {
      const [where, folder] = was.split("|");
      enter(where !== docsWhere ? (docsWhere === "collab" ? 1 : -1) : depth(docsFolderAt) >= depth(folder) ? 1 : -1, false);
      if (h0 && grid.offsetHeight) run(grid, "size", [{ height: h0 + "px" }, { height: grid.offsetHeight + "px" }], { duration: 420 }).effect.updateTiming({ fill: "none" });
    }
  });

  // Opening the Docs page itself. (The list is already there from last time, or comes a moment later.)
  wrap("docsTabChanged", (base) => function (tab) {
    if (tab === "docs" && !calm()) {
      shownView = null;
      if (doc) editorIn(null);
    }
    return base.apply(this, arguments);
  });

  wrap("docsPin", (base) => function (id) {
    base(id);
    if (calm()) return;
    const row = grid.querySelector(`[data-key="${docsWhere + id}"]`), svg = row && row.querySelector(".doc-pin svg");
    if (svg) run(svg, "pop", [{ transform: "scale(.4) rotate(-35deg)" }, { transform: "none" }], { duration: 480, easing: SPRING });
  });
  $("docsSort").addEventListener("click", () => {
    if (!calm()) run($("docsSort").querySelector("span"), "in", [{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE });
  });

  // ---------------------------------------------------------------- opening and closing a document

  let opening = false, clicked = null;
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  // The page as far as you see it: the rest is under the window.
  function pageRect() {
    const r = rectOf($("docPage")), y = Math.max(0, r.y);
    return { x: r.x, y, w: r.w, h: Math.max(60, Math.min(innerHeight, r.y + r.h) - y) };
  }

  // A plain sheet that goes from one place to another. It has the page's color, so the swap can't be seen.
  function sheet(from, to, color, radius, frames, dur) {
    const s = document.createElement("div");
    s.className = "dm-sheet";
    Object.assign(s.style, { left: to.x + "px", top: to.y + "px", width: to.w + "px", height: to.h + "px", background: color, borderRadius: radius });
    document.body.append(s);
    const away = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.w / to.w}, ${from.h / to.h})`;
    s.animate(frames(away), { duration: dur, fill: "both" }).finished.finally(() => s.remove());
  }

  function editorIn(row) {
    const page = $("docPage"), top = document.querySelector("#docEditor .doc-top");
    const pdf = page.hidden || !page.offsetWidth;
    run(top, "in", [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 40, easing: EASE });
    run($("docToolbar"), "in", [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 90, easing: EASE });
    run($("docParts"), "in", [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 180 });
    for (const side of ["docOutline", "docGuide", "docNotes"]) if (!$(side).hidden) run($(side), "in", [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 160 });
    if (row && !pdf) {
      const cs = getComputedStyle(page);
      sheet(row, pageRect(), cs.backgroundColor, "10px", (away) => [
        { transform: away, opacity: .5, easing: SHEET }, { opacity: 1, offset: .16 },
        { opacity: 1, offset: .34 }, { transform: "none", opacity: 0 }], 480);
      // The sheet covers nearly the whole page by now: from here the words come through it.
      run(page, "in", [{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1, offset: .34 }, { opacity: 1 }], { duration: 480, easing: "linear" });
    } else {
      run(pdf ? $("pdfeView") : page, "in", [{ opacity: 0, transform: "translateY(26px)" }, { opacity: 1, transform: "none" }], { duration: 520, delay: 50, easing: EASE });
    }
  }

  // (The row is looked up when you press it: the list may be drawn again while the document loads.)
  grid.addEventListener("click", (e) => { const r = e.target.closest(".doc-row"); clicked = r ? { rect: rectOf(r), at: performance.now() } : null; }, true);
  grid.addEventListener("keydown", (e) => { const r = e.key === "Enter" && e.target.closest(".doc-row"); if (r) clicked = { rect: rectOf(r), at: performance.now() }; }, true);
  wrap("openDoc", (base) => async function () {
    const from = clicked && performance.now() - clicked.at < 3000 ? clicked.rect : null;
    clicked = null;
    opening = true;
    try { await base.apply(this, arguments); } finally { opening = false; }
    if (!calm() && doc && !$("docEditor").hidden && !$("docsTab").hidden) editorIn(from); // (before the window draws it for the first time)
  });

  wrap("closeDoc", (base) => function (quiet) {
    if (quiet || calm() || !doc || $("docsTab").hidden) return base.apply(this, arguments);
    const key = doc.where + doc.id, page = $("docPage"), pdf = !page.offsetWidth;
    const from = pdf ? null : pageRect(), color = getComputedStyle(page).backgroundColor;
    shownView = null;
    reopening = true;
    let out;
    try { out = base.apply(this, arguments); } finally { reopening = false; }
    if ($("docsHome").hidden) return out;
    const row = grid.querySelector(`[data-key="${CSS.escape(key)}"]`), to = row && rectOf(row);
    const land = to && to.y > 0 && to.y + to.h < innerHeight;
    if (from) {
      if (land) sheet(from, to, color, "14px", (away) => [
        { transform: away, opacity: 1, easing: SHEET }, { opacity: 1, offset: .4 }, { transform: "none", opacity: 0 }], 440);
      else sheet(from, { x: from.x, y: from.y + 24, w: from.w, h: from.h }, color, "10px", (away) => [{ transform: away, opacity: 1 }, { transform: "none", opacity: 0 }], 260);
    }
    enter(0, true, 60);
    return out;
  });

  // ---------------------------------------------------------------- inside a document

  // Something next to or above the page opens or closes: the page glides to its new place.
  const PANELS = ["docOutline", "docGuide", "docNotes", "docFind"];
  function around(change) {
    if (calm() || opening || !doc || $("docEditor").hidden) return change();
    const body = document.querySelector("#docEditor .doc-body"), main = document.querySelector("#docEditor .doc-sheet");
    const open = PANELS.map($).filter((el) => !el.hidden).map((el) => ({ el, r: rectOf(el), scroll: el.scrollTop }));
    const was = rectOf(main), top = body.getBoundingClientRect().top + scrollY;
    const out = change();
    for (const el of [body, main]) if (el._dm && el._dm.move) el._dm.move.cancel();
    const editor = rectOf($("docEditor"));
    for (const { el, r, scroll } of open) {
      if (!el.hidden) continue;
      const side = el.id === "docOutline" ? -14 : el.id === "docFind" ? 0 : 14;
      ghost(el, { x: r.x - editor.x, y: r.y - editor.y, w: r.w, h: r.h }, $("docEditor"),
        [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate(${side}px, ${side ? 0 : -8}px)` }], { scroll });
    }
    const now = rectOf(main), dx = was.x + was.w / 2 - now.x - now.w / 2, k = now.w ? was.w / now.w : 1;
    if (Math.abs(dx) > .5 || Math.abs(k - 1) > .002) run(main, "move", [{ transform: `translateX(${dx}px) scale(${k})` }, { transform: "none" }], { duration: 440 });
    const dy = top - (body.getBoundingClientRect().top + scrollY);
    if (Math.abs(dy) > .5) run(body, "move", [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 380 });
    return out;
  }
  for (const name of ["docShowGuide", "docShowNotes", "docOpenFind", "docCloseFind", "docSetZoom", "docFocus"])
    wrap(name, (base) => function (...a) { return around(() => base.apply(this, a)); });
  wrap("docCommand", (base) => function (...a) { return a[0] === "outline" ? around(() => base.apply(this, a)) : base.apply(this, a); });

  // Another page of the document: slides in from the side it's on.
  wrap("docShowTab", (base) => function (id) {
    if (calm() || opening || !doc || id === docTab) return base.apply(this, arguments);
    const order = ["", ...docTabsList().map((t) => t.id)], from = order.indexOf(docTab);
    const out = base.apply(this, arguments);
    const dir = order.indexOf(docTab) < from ? -1 : 1; // (a brand new page isn't in the old order... it goes last)
    const to = order.includes(docTab) ? dir : 1;
    run($("docPage").offsetWidth ? docsText : $("pdfeView"), "in", [{ opacity: 0, transform: `translateX(${to * 28}px)` }, { opacity: 1, transform: "none" }], { duration: 380, easing: EASE });
    const on = document.querySelector("#docParts .doc-part.on");
    if (on) run(on, "in", [{ opacity: .35 }, { opacity: 1 }], { duration: 260 });
    return out;
  });

  wrap("openDocTypes", (base) => function () {
    const out = base.apply(this, arguments);
    VHM.stagger($("docTypes").children, { y: 12, delay: 90, step: 22, dur: 460, max: 14 });
    return out;
  });

  // Menus fade out instead of vanishing (they already pop in). smoothHidden is from motion.js.
  for (const el of [$("docPop"), $("docSuggest"), $("docsCardMenu"), docTabMenuEl]) smoothHidden(el);
})();
