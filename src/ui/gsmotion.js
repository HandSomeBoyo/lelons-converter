// (3.25.0) Servers/Mods: smooth motion on top of gameservers.js / mods.js (which already rise views in and slide tabs).
// - Opening a server: its picture and name fly from the card into the page's header; going back flies them home.
// - Opening a game: its cover grows into the game's banner; going back shrinks it into the card again.
// - Switches finish their slide even when the page redraws right after the click.
// - New players online, new mods and a new join address pop in; progress bars grow from where they were.
// Mostly transform + opacity (bars: width), nothing loops, and all of it is off with reduce motion or the flat look (VHM.calm).
(function () {
  const page = document.getElementById("serversTab");
  if (!page || !window.VHM) return;
  const M = { to: null, back: null, sw: null, seenKey: "", seen: new Set(), bars: [] };
  const rect = (el) => (el ? el.getBoundingClientRect() : null);
  const q = (sel) => page.querySelector(sel);

  // Fly el from where `from` was to where el is now (translate, and scale if the size changed).
  function fly(el, from, o = {}) {
    if (!el || !from) return;
    const to = el.getBoundingClientRect();
    if (!to.width || !from.width) return;
    const sx = o.keepSize ? 1 : from.width / to.width, sy = o.keepSize ? 1 : (o.even ? sx : from.height / to.height);
    el.style.transformOrigin = "0 0";
    el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${sx}, ${sy})`, opacity: o.fade ? 0.6 : 1 },
      { transform: "none", opacity: 1 }], { duration: o.dur || 520, easing: VHM.SHEET });
  }

  // ---- before a click is handled: remember where things are
  document.addEventListener("click", (e) => {
    if (page.hidden || !page.contains(e.target) || VHM.calm()) return;
    const t = (sel) => e.target.closest(sel);
    let b;
    if ((b = t(".gs-srv[data-open]")) && !t("[data-start], [data-copy]")) {
      M.to = { kind: "srv", id: b.dataset.open, ico: rect(b.querySelector(".gs-ico")), name: rect(b.querySelector(".t b")) };
    } else if (t("[data-back]") && GS.view === "server") {
      M.back = { kind: "srv", id: GS.id, ico: rect(q(".gs-head .gs-ico")), name: rect(q(".gs-head h2")) };
    } else if ((b = t("[data-mp-game]"))) {
      M.to = { kind: "game", id: b.dataset.mpGame, cover: rect(b.querySelector(".mp-cover")) };
    } else if (t("[data-mp-back]") && typeof MP !== "undefined") {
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
    // a server or game opened from its card
    const to = M.to; M.to = null;
    if (to && !calm) {
      if (to.kind === "srv" && GS.view === "server" && GS.id === to.id && q(".gs-head")) {
        const head = q(".gs-head");
        head.getAnimations().forEach((a) => a.cancel());
        head.animate([{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: VHM.EASE });
        fly(q(".gs-head .gs-ico"), to.ico, { keepSize: true });
        fly(q(".gs-head h2"), to.name, { even: true });
      } else if (to.kind === "game" && GS.side === "mods" && q(".mp-banner")) {
        const ban = q(".mp-banner");
        ban.getAnimations().forEach((a) => a.cancel());
        fly(ban, to.cover, { dur: 560 });
        ban.querySelectorAll(".mp-btitle, .mp-bbtns").forEach((el, i) =>
          el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 180 + i * 60, easing: VHM.EASE, fill: "backwards" }));
      }
    }
    // back to the page's start: the card takes its picture and name back
    const back = M.back; M.back = null;
    if (back && !calm && GS.view === "list") {
      if (back.kind === "srv") {
        const card = q(`.gs-srv[data-open="${CSS.escape(back.id)}"]`);
        if (card) {
          card.getAnimations().forEach((a) => a.cancel());
          fly(card.querySelector(".gs-ico"), back.ico, { keepSize: true });
          fly(card.querySelector(".t b"), back.name, { even: true });
          VHM.pop(card, { from: .97, dur: 420 });
        }
      } else {
        const card = q(`.mp-game[data-mp-game="${CSS.escape(back.id)}"]`);
        if (card) {
          card.scrollIntoView({ block: "nearest" });
          card.getAnimations().forEach((a) => a.cancel());
          const cover = card.querySelector(".mp-cover");
          fly(cover, back.banner, { dur: 520 });
          card.querySelector(".mp-gfoot").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 260, easing: VHM.EASE, fill: "backwards" });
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
})();
