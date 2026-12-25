// The Library's list in motion (3.25). libGlide(change) runs a change to the list and makes it smooth:
// - what's still there glides from its old spot to the new one
// - what's new fades in, row after row
// - what's gone fades out where it stood (a copy of it, so the list itself is already done)
// - the panel behind the rows grows or shrinks along
// Only transform, opacity and clip-path move, and it can be interrupted: a new change starts from where
// things are on screen right now, so typing fast in the search doesn't make it jump.
const libGlide = (() => {
  const MOVE = 380, FADE = 170, EASE = "cubic-bezier(.22, 1, .36, 1)";
  const moving = new Map(); // element -> its glide
  let edge = null; // the panel growing or shrinking right now: {el, anim, ghost}

  // The panel as it looks right now: halfway through growing or shrinking, its bottom isn't the list's own.
  function panelNow(list) {
    const box = list.childElementCount ? list.getBoundingClientRect() : null;
    if (!edge) return box;
    const r = edge.el.getBoundingClientRect(), cut = /inset\(\S+ \S+ ([\d.]+)px/.exec(getComputedStyle(edge.el).clipPath);
    const bottom = r.bottom - (cut ? +cut[1] : 0);
    return { left: r.left, width: r.width, top: r.top, bottom: box && edge.ghost ? Math.max(bottom, box.bottom) : bottom };
  }
  function stopEdge() {
    if (!edge) return;
    const { el, anim, ghost } = edge;
    edge = null;
    anim.cancel();
    if (ghost) el.remove();
  }
  function moveEdge(el, frames, ghost) {
    const anim = el.animate(frames, { duration: MOVE, easing: EASE, fill: ghost ? "forwards" : "none" });
    const mine = edge = { el, anim, ghost };
    anim.onfinish = () => { if (edge === mine) stopEdge(); };
  }

  // The parts around the list that get pushed when genres or a playlist open.
  const parts = () => ["sfxGenres", "sfxPlaylistBar", "sfxShowing", "sfxEmpty"].map((id) => $(id)).concat($("sfxTab").querySelector(".lib-tools"));

  // Everything on screen: key -> {el, box}. A row that's made again keeps its key (the sound's id).
  function look(list) {
    const seen = new Map();
    for (const el of parts()) {
      if (el && !el.hidden && el.offsetHeight) seen.set(el.id || "tools", { el, box: el.getBoundingClientRect(), text: el.dataset.title || el.dataset.kind || "" });
    }
    for (const el of list.children) {
      const box = el.getBoundingClientRect();
      if (box.bottom < 0) continue;
      if (box.top > innerHeight && el.dataset.id) break;
      if (box.top <= innerHeight) seen.set(el.dataset.id ? "row" + el.dataset.id : "more", { el, box, row: true });
    }
    return seen;
  }

  function glide(el, dx, dy) {
    if (Math.abs(dx) < .5 && Math.abs(dy) < .5) return;
    const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: MOVE, easing: EASE });
    moving.set(el, a);
    a.onfinish = a.oncancel = () => { if (moving.get(el) === a) moving.delete(el); };
  }

  return function (change) {
    const tab = $("sfxTab"), list = $("sfxList");
    // (4.0) Not on the page that has only just opened (nothing on screen yet to glide from): measuring it then made the
    // window lay out the whole new page in the middle of opening it. The page's own entrance plays instead.
    if (!window.VHM || VHM.calm() || document.hidden || tab.hidden || tab._lmFresh || $("sfxMain").hidden || list.querySelector(".drag-lift")) return change();
    const before = look(list), panel = panelNow(list);
    change();
    // (stopped only now, so "before" was where things really were on screen)
    for (const a of [...moving.values()]) a.cancel();
    moving.clear();
    stopEdge();
    const after = look(list), now = list.childElementCount ? list.getBoundingClientRect() : null;
    const home = tab.getBoundingClientRect();

    // Gone, or showing something else now: a copy fades out in the old spot.
    const gone = [...before].filter(([key, b]) => !after.has(key) || after.get(key).text !== b.text);
    const shrinks = panel && (!now || now.bottom < Math.min(panel.bottom, innerHeight) - 1);
    if (gone.length) {
      // The copies live in a layer as big as the window, so they never make the page longer.
      const layer = document.createElement("div");
      layer.className = "lib-ghosts";
      layer.setAttribute("aria-hidden", "true");
      layer.inert = true;
      layer.style.cssText = `left:${-home.left}px;top:${-home.top}px;width:${document.documentElement.clientWidth}px;height:${innerHeight}px`;
      layer.style.setProperty("--acts", list.style.getPropertyValue("--acts"));
      for (const [, b] of gone) {
        const copy = b.el.cloneNode(true);
        copy.removeAttribute("id");
        copy.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
        copy.hidden = false;
        copy.classList.remove("genres-in");
        copy.classList.add("lib-ghost");
        copy.style.cssText += `;left:${b.box.left}px;top:${b.box.top}px;width:${b.box.width}px;height:${b.box.height}px`;
        layer.append(copy);
      }
      tab.append(layer);
      layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE, easing: "ease-out", fill: "forwards" }).onfinish = () => layer.remove();
    }
    const round = getComputedStyle(list).borderTopLeftRadius || "18px";
    if (shrinks) {
      // The old, taller panel stands behind the list and shrinks to the new size.
      const to = now || { top: panel.top, bottom: panel.top }, h = Math.min(panel.bottom, innerHeight + 40) - panel.top;
      const back = document.createElement("div");
      back.className = "lib-panel-ghost";
      back.style.cssText = `left:${panel.left - home.left}px;top:${to.top - home.top}px;width:${panel.width}px;height:${h}px`;
      tab.append(back);
      moveEdge(back, [{ transform: `translateY(${panel.top - to.top}px)`, clipPath: `inset(0px 0px 0px 0px round ${round})`, opacity: 1 },
        { transform: "none", clipPath: `inset(0px 0px ${Math.max(0, h - (to.bottom - to.top))}px 0px round ${round})`, opacity: now ? 1 : 0 }], true);
    }

    // The list's panel moves as one; the rows in it only move by what's left.
    const dy = panel && now ? panel.top - now.top : 0;
    if (now) glide(list, 0, dy);
    if (panel && now && now.bottom > panel.bottom + 1 && panel.bottom < innerHeight) {
      const cut = (px) => ({ clipPath: `inset(0px 0px ${Math.max(0, px)}px 0px round ${round})` });
      moveEdge(list, [cut(now.height - (panel.bottom - panel.top)), cut(now.bottom - innerHeight - 40)], false);
    }
    let fresh = 0;
    for (const [key, a] of after) {
      const b = before.get(key);
      if (b) glide(a.el, b.box.left - a.box.left, b.box.top - a.box.top - (a.row ? dy : 0));
      if (b && a.text === b.text || !a.row && a.el.id === "sfxGenres") continue; // (the genres rise in by themselves, library.css)
      const delay = a.row ? Math.min(fresh++, 12) * 22 : 0;
      a.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay, easing: "ease-out", fill: "backwards" });
      if (!b) {
        const rise = a.el.animate([{ transform: "translateY(10px)" }, { transform: "none" }], { duration: MOVE, delay, easing: EASE, fill: "backwards" });
        moving.set(a.el, rise);
        rise.onfinish = rise.oncancel = () => { if (moving.get(a.el) === rise) moving.delete(a.el); };
      }
    }
  };
})();

// (4.0) The Library counts as just opened until its first frame is drawn
(() => {
  const tab = document.getElementById("sfxTab");
  if (!tab) return;
  let was = tab.hidden;
  new MutationObserver(() => {
    if (was && !tab.hidden) { tab._lmFresh = true; requestAnimationFrame(() => setTimeout(() => { tab._lmFresh = false; }, 0)); }
    was = tab.hidden;
  }).observe(tab, { attributes: true, attributeFilter: ["hidden"] });
})();
