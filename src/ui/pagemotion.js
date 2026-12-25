// Page motion (3.20.0, with pagemotion.css). Nothing here runs while the app sits still:
// it only does a little work at the moment you open a page or pick a tab.
// - The parts of a page rise in one after another when you open it.
// - The bar at the top of a page (Files, Images, History...) slides a pill to the page you pick.
// Uses showTab() from images.js. Off in the flat look (html.no-gpu) and with Windows' "reduce motion".
// Everything is measured first and changed after, so the window lays the page out only once.

(function () {
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const calm = () => reduce.matches || root.classList.contains("no-gpu");
  const SKIP = new Set(["storageTab"]); // the Storage page has its own motion
  const MAX = 12; // at most this many parts rise in; the rest just show

  const shown = (el) => !el.hidden && el.getClientRects().length > 0;
  const kidsOf = (el) => [...el.children].filter((k) => !k.classList.contains("sub-tabs") && k.id !== "bdScene" && k.tagName !== "SCRIPT" && k.tagName !== "TEMPLATE" && shown(k));

  // ---- parts of a page rising in

  // The parts of a page: walk down past lone wrappers, then open up grids and lists of cards. (Only reads.)
  function partsOf(page) {
    let kids = kidsOf(page);
    for (let d = 0; d < 3 && kids.length === 1 && kids[0].children.length > 1; d++) kids = kidsOf(kids[0]);
    const bottom = innerHeight + 40;
    const onScreen = (el) => el.getBoundingClientRect().top <= bottom;
    const out = [];
    for (const k of kids) {
      if (out.length >= MAX || !onScreen(k)) break; // below the window: no need to move it
      const cs = getComputedStyle(k);
      const n = k.children.length;
      if (n > 1 && n <= 40 && (cs.display === "grid" || (cs.display === "flex" && cs.flexWrap === "wrap"))) {
        for (const c of kidsOf(k)) { if (out.length >= MAX || !onScreen(c)) break; out.push(c); }
      } else out.push(k);
    }
    // Only a few big blocks (a title and one long list): open up the tallest one too.
    if (out.length > 0 && out.length <= 3) {
      const big = out.reduce((a, b) => (b.offsetHeight > a.offsetHeight ? b : a));
      const inner = kidsOf(big).filter(onScreen);
      if (inner.length > 1 && inner.length <= 40) out.splice(out.indexOf(big), 1, ...inner.slice(0, MAX - out.length + 1));
    }
    return out;
  }

  // Changes only: last visit's parts go back to normal (the page was hidden, so nothing jumps), the new ones rise.
  function rise(page, parts, late) {
    if (!late) {
      (page._moParts || []).forEach((el) => { el.classList.remove("mo-rise"); el.style.removeProperty("--mo-i"); });
      page._moParts = [];
      page.classList.toggle("mo-page", parts.length > 1);
    }
    parts.forEach((el, i) => { el.style.setProperty("--mo-i", i); el.classList.add("mo-rise"); });
    page._moParts = (page._moParts || []).concat(parts);
    // The classes stay on: a finished animation costs nothing, and the next visit plays it again.
  }

  // Pages that draw themselves after they open (like Remote): their parts rise in when they arrive.
  // The change is seen before the window paints it, so nothing shows first and then jumps.
  function waitForParts(page, before) {
    if (page._moWait) page._moWait.disconnect();
    const watch = new MutationObserver(() => {
      watch.disconnect(); page._moWait = null;
      if (page.hidden || calm()) return;
      const seen = new Set(before);
      const parts = partsOf(page).filter((el) => !seen.has(el)); // what was already on screen stays put
      if (parts.length) { rise(page, parts, true); settle(page); }
    });
    watch.observe(page, { childList: true, subtree: true });
    page._moWait = watch;
    setTimeout(() => { if (page._moWait === watch) { watch.disconnect(); page._moWait = null; } }, 1500);
  }

  // (4.0) A page that opens again plays every entrance its rows and cards have (they restart when the page shows), each
  // from invisible, on top of the parts rising in: a flash of empty cards, and on long lists many things moving at once
  // (lag). The parts rising in are the page's entrance; anything else that would play once is put at its end at once.
  // (Things that loop, like a live dot, keep going. Things that arrive later still come in as before.)
  function settle(page) {
    if (!page.getAnimations) return;
    // (4.0) All looked at first, then all finished: finishing one and then looking at the next made the window work out
    // the page's styles again for every one (14 times, 100+ ms, on the Library and Account).
    const done = page.getAnimations({ subtree: true }).filter((a) => typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation && a.animationName !== "mo-rise" && isFinite(a.effect.getTiming().iterations));
    done.forEach((a) => a.finish());
  }

  // ---- the sliding pill in the bar at the top of a page

  function pillOf(bar) {
    let pill = bar.querySelector(":scope > .mo-pill");
    if (!pill) {
      pill = document.createElement("i");
      pill.className = "mo-pill"; pill.setAttribute("aria-hidden", "true");
      bar.prepend(pill);
    }
    return pill;
  }
  const spotOf = (bar) => { // (only reads)
    const on = bar.querySelector("button.active");
    return on && shown(bar) ? { w: on.offsetWidth, h: on.offsetHeight, x: on.offsetLeft, y: on.offsetTop } : null;
  };
  // The pill only ever moves with transform, so the window never has to lay anything out while it slides:
  // it takes its new size at once, starts squeezed to the old size at the old spot, then glides open.
  function putPill(bar, spot, slide) {
    if (!spot) return;
    const pill = pillOf(bar);
    const from = pill._spot;
    pill._spot = spot;
    const glide = slide !== null && slide && from && !calm() && bar.classList.contains("mo-ready");
    if (slide !== null && !glide) bar.classList.remove("mo-slide");
    pill.style.width = spot.w + "px";
    pill.style.height = spot.h + "px";
    if (glide) {
      bar.classList.remove("mo-slide");
      pill.style.transform = `translate(${from.x}px, ${from.y}px) scale(${from.w / spot.w}, ${from.h / spot.h})`;
      pill.getBoundingClientRect(); // (the start, before the glide is switched on)
      bar.classList.add("mo-slide");
    }
    pill.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
    bar.classList.add("mo-ready");
  }
  const bars = () => [...document.querySelectorAll(".sub-tabs")];
  // Badges, a narrower window or the folded side bar change the buttons' sizes: keep the pill under its button.
  const resized = new ResizeObserver(() => bars().forEach((bar) => putPill(bar, spotOf(bar), null))); // (null: a slide on its way keeps going)
  bars().forEach((bar) => { resized.observe(bar); bar.querySelectorAll("button").forEach((b) => resized.observe(b)); });

  // ---- hooked into showTab (images.js)

  const base = window.showTab;
  if (typeof base !== "function") return;
  window.showTab = function (tab) {
    const page = document.getElementById(tab + "Tab");
    const was = page && !page.hidden;
    const barsBefore = new Set(bars().filter(shown));
    const out = base.apply(this, arguments);
    // (4.0) The rest waits until the window has laid the new page out, just before it paints it (a one-time
    // ResizeObserver): reading it here, in the middle of the click, made the window lay out the whole page there
    // and then (10-40 ms on a real PC), and everything after it had to wait for that.
    const run = ++turn;
    const ro = new ResizeObserver(() => {
      ro.disconnect();
      if (run !== turn) return; // (another page was picked meanwhile: that one does it)
      // Read everything first...
      const spots = bars().map((bar) => [bar, spotOf(bar)]).filter(([, s]) => s);
      const parts = page && !was && !page.hidden && !SKIP.has(page.id) && !calm() ? partsOf(page) : null;
      // ...then change it.
      spots.forEach(([bar, s]) => putPill(bar, s, barsBefore.has(bar)));
      if (parts) {
        rise(page, parts.length > 1 ? parts : [], false);
        if (parts.length < 2) waitForParts(page, parts);
      } else if (page && !was) rise(page, [], false);
      if (page && !was && !SKIP.has(page.id)) settle(page);
    });
    ro.observe(page && !page.hidden ? page : document.body);
    return out;
  };
  let turn = 0;
})();
