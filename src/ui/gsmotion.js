// (3.25.0) Servers/Mods: smooth motion on top of gameservers.js / mods.js (which already rise views in and slide tabs).
// - Opening a server: its card grows into the page's header; going back shrinks the header into the card again.
// - Opening a game: its cover grows into the game's banner; going back shrinks it into the card again.
// - Switches finish their slide even when the page redraws right after the click.
// - New players online, new mods and a new join address pop in; progress bars grow from where they were.
// Mostly transform + opacity (bars: width), nothing loops, and all of it is off with reduce motion or the flat look (VHM.calm).
(function () {
  const page = document.getElementById("serversTab");
  if (!page || !window.VHM) return;
  const M = { to: null, back: null, sw: null, seenKey: "", seen: new Set(), bars: [], live: [] };
  const rect = (el) => (el ? el.getBoundingClientRect() : null);
  const q = (sel) => page.querySelector(sel);

  // Motion that lives on across redraws: the page often redraws once more right after it opens (the server's first
  // answer, the mod list...), which would cut an animation short. Each one is kept by its selector and picked up again,
  // at the same point, on the new element.
  const now = () => document.timeline.currentTime || performance.now();
  function play(sel, kf, o) {
    const el = q(sel);
    if (!el) return;
    if (o.origin) el.style.transformOrigin = o.origin;
    el.animate(kf, o)._gsm = true;
    M.live.push({ sel, kf, o, t0: now() });
  }
  function replay() {
    const t = now();
    M.live = M.live.filter((e) => t - e.t0 < (e.o.delay || 0) + e.o.duration);
    for (const e of M.live) {
      const el = q(e.sel);
      if (!el || el.getAnimations().some((a) => a._gsm)) continue;
      if (e.o.origin) el.style.transformOrigin = e.o.origin;
      const a = el.animate(e.kf, e.o);
      a._gsm = true;
      a.currentTime = t - e.t0;
    }
  }

  // Fly the element at sel from where `from` was to where it is now (translate, and scale if the size changed).
  function fly(sel, from, o = {}) {
    const el = q(sel);
    if (!el || !from) return;
    const to = el.getBoundingClientRect();
    if (!to.width || !from.width) return;
    const sx = from.width / to.width, sy = from.height / to.height;
    play(sel, [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${sx}, ${sy})` }, { transform: "none" }],
      { duration: o.dur || 520, easing: VHM.SHEET, origin: "0 0" });
  }
  // What's inside a box that just grew into place fades in once the box has (nearly) its size
  const grow = (sel) => page.querySelectorAll(sel).forEach((el, i) =>
    el.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 200 + i * 30, easing: VHM.EASE, fill: "backwards" }));

  // ---- before a click is handled: remember where things are
  document.addEventListener("click", (e) => {
    if (page.hidden || !page.contains(e.target) || VHM.calm()) return;
    const t = (sel) => e.target.closest(sel);
    let b;
    if ((b = t(".gs-srv[data-open]")) && !t("[data-start], [data-copy]")) {
      M.to = { kind: "srv", id: b.dataset.open, card: rect(b), at: now() };
    } else if (t("[data-back]") && GS.view === "server") {
      M.back = { kind: "srv", id: GS.id, head: rect(q(".gs-head")) };
    } else if ((b = t("[data-mp-game]"))) {
      M.to = { kind: "game", id: b.dataset.mpGame, cover: rect(b.querySelector(".mp-cover")), at: now() };
    } else if (t("[data-mp-back]") && typeof MP !== "undefined") {
      M.holdUntil = 0; clearTimeout(M.holdT);
      M.back = { kind: "game", id: MP.gameId, banner: rect(q(".mp-banner")) };
    }
  }, true);

  // ---- after the click: a switch slides at once (the page may redraw before its slide is over)
  document.addEventListener("click", (e) => {
    if (page.hidden || !page.contains(e.target)) return;
    const sw = e.target.closest(".gs-sw");
    if (!sw) return;
    const attr = [...sw.attributes].find((a) => a.name.startsWith("data-"));
    M.sw = attr && { sel: `.gs-sw[${attr.name}="${CSS.escape(attr.value)}"]`, on: !sw.classList.contains("on"), at: performance.now() };
    sw.classList.toggle("on");
  });

  // ---- after every redraw of the page
  function after() {
    if (page.hidden) return;
    const calm = VHM.calm();
    replay();
    // a server or game opened from its card (kept until its page shows: the server's page waits for its first answer)
    const to = M.to;
    if (to && (calm || now() - to.at > 3000)) M.to = null;
    else if (to && to.kind === "srv" && GS.view === "server" && GS.id === to.id && q(".gs-head h2")) {
      M.to = null;
      // the card grows into the page's header, and what's in the header fades in once it has its size
      q(".gs-head").getAnimations().forEach((a) => a.cancel());
      fly(".gs-head", to.card, { dur: 480 });
      grow(".gs-head > *");
    } else if (to && to.kind === "game" && GS.side === "mods" && q(".mp-banner")) {
      M.to = null;
      q(".mp-banner").getAnimations().forEach((a) => a.cancel());
      fly(".mp-banner", to.cover, { dur: 560 });
      M.holdUntil = performance.now() + 560; // (redraws wait for it: see gsmHold)
      [".mp-btitle", ".mp-bbtns"].forEach((sel, i) => play(sel, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
        { duration: 420, delay: 200 + i * 60, easing: VHM.EASE, fill: "backwards" }));
    }
    // back to the page's start: the card takes its picture and name back
    const back = M.back; M.back = null;
    if (back && !calm && GS.view === "list") {
      if (back.kind === "srv") {
        const sel = `.gs-srv[data-open="${CSS.escape(back.id)}"]`, card = q(sel);
        if (card) {
          card.getAnimations().forEach((a) => a.cancel());
          fly(sel, back.head, { dur: 480 });
          grow(sel + " > *");
        }
      } else {
        const sel = `.mp-game[data-mp-game="${CSS.escape(back.id)}"]`, card = q(sel);
        if (card) {
          card.scrollIntoView({ block: "nearest" });
          card.getAnimations().forEach((a) => a.cancel());
          fly(sel + " .mp-cover", back.banner, { dur: 520 });
          play(sel + " .mp-gfoot", [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 260, easing: VHM.EASE, fill: "backwards" });
        }
      }
    }
    // the switch that was just clicked finishes its slide
    const sw = M.sw;
    if (sw && performance.now() - sw.at < 260) {
      const el = q(sw.sel);
      if (el && el.classList.contains("on") === sw.on && !calm) {
        const left = Math.max(60, 220 - (performance.now() - sw.at));
        const css = getComputedStyle(document.documentElement), was = css.getPropertyValue(sw.on ? "--panel2" : "--accent").trim();
        if (was) el.animate([{ backgroundColor: was }, { backgroundColor: getComputedStyle(el).backgroundColor }], { duration: left, easing: VHM.EASE });
        el.animate([{ transform: `translateX(${sw.on ? 0 : 16}px)` }, { transform: `translateX(${sw.on ? 16 : 0}px)` }], { duration: left, easing: VHM.EASE, pseudoElement: "::after" });
      }
    } else M.sw = null;
    // new players online, new mods, a join address that just came: they pop in (not the first time a view shows)
    const key = GSM.key;
    const items = page.querySelectorAll(".gs-side .gs-pl, .gs-mods .gs-mod, .gs-join .gs-addr, .gs-knock");
    const names = [...items].map((el) => (el.classList.contains("gs-addr") ? "addr:" : "") + el.textContent.trim().slice(0, 80));
    if (key === M.seenKey && !calm) items.forEach((el, i) => { if (!M.seen.has(names[i])) VHM.pop(el, { from: .94, dur: 420 }); });
    M.seenKey = key; M.seen = new Set(names);
    // progress bars (setting up, lag finder, downloads) grow from where they were
    const bars = [...page.querySelectorAll(".gs-bar > i:not(.wait)")];
    if (!calm) bars.forEach((b, i) => {
      const was = M.bars[i], now = b.style.width;
      if (was && now && was !== now) b.animate([{ width: was }, { width: now }], { duration: 600, easing: VHM.EASE });
    });
    M.bars = bars.map((b) => b.style.width);
  }

  new MutationObserver(after).observe(page, { childList: true });

  // (4.0) While a game's cover grows into its banner, the game's page draws itself again two or three times (its pack,
  // then the mod list). Each one rebuilt the whole page in the middle of the motion, so it jumped. Now those redraws
  // wait until the banner has its size, then happen once. Returns true when it took the redraw.
  window.gsmHold = (fn) => {
    const left = (M.holdUntil || 0) - performance.now();
    if (left <= 0 || page.hidden) return false;
    clearTimeout(M.holdT);
    M.holdT = setTimeout(() => { M.holdUntil = 0; fn(); }, left + 16);
    return true;
  };
})();
