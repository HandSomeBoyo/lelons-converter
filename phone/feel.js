// Makes the phone app feel like an iPhone app: screens slide in and out, you can swipe back from
// the left edge, pull down to refresh, and hold a chat bubble to react to it.
// Loaded last: it wraps app.js's navigation functions, so it only adds to them.
"use strict";

// ---------------------------------------------------------------- slides between screens

const FEEL = { dir: null, at: 0, stack: [], swiped: false };

// (phone 1.7) Keep a picture of the screen you leave, so swiping back can show it underneath right away.
function feelKeep() {
  const app = document.getElementById("app");
  const under = document.createElement("div");
  under.className = "feel-under";
  for (const n of app.children) {
    if (n.classList.contains("sheet-wrap") || n.classList.contains("feel-under")) continue;
    const c = n.cloneNode(true);
    const sc = n.querySelector(".scroll");
    if (sc) c.dataset.scrollTop = sc.scrollTop;
    under.appendChild(c);
  }
  FEEL.stack.push(under);
  if (FEEL.stack.length > 6) FEEL.stack.shift();
}
const FEEL_MS = 340;

function feelNav(dir) { FEEL.dir = dir; FEEL.at = performance.now(); }

// Wrap the functions that change screens, so we know which way to slide.
for (const [name, dir] of [["openChat", "in"], ["openServer", "in"], ["openDocs", "in"], ["openDoc", "in"], ["openGames", "in"], ["openBoards", "in"], ["openRemote", "in"], ["openBoard", "in"], ["closeView", "out"], ["closeDoc", "out"]]) {
  const orig = window[name];
  if (typeof orig !== "function") continue;
  window[name] = function (...args) {
    if (dir === "in") feelKeep();
    else if (!FEEL.swiped) FEEL.stack.pop();
    feelNav(FEEL.swiped ? null : dir);
    return orig.apply(this, args);
  };
}

// Each time a screen is put on, give it its slide. A screen drawn again a moment later
// (the data came in) keeps sliding from where the first one was, so nothing jumps.
new MutationObserver((records) => {
  for (const r of records) for (const n of r.addedNodes) {
    if (n.nodeType !== 1 || !n.classList.contains("screen")) continue;
    const since = performance.now() - FEEL.at;
    if (!FEEL.dir || since > FEEL_MS) { FEEL.dir = null; continue; }
    n.classList.add("go-" + FEEL.dir);
    n.style.animationDelay = `-${Math.round(since)}ms`;
  }
}).observe(document.getElementById("app"), { childList: true });

// Tabs: a quick fade.
document.addEventListener("click", (e) => {
  if (e.target.closest(".tabs button, [data-tab-go]")) feelNav("tab");
}, true);

// ---------------------------------------------------------------- swipe back from the left edge
// (phone 1.7) Like iPhone apps: the screen follows your finger straight away, the one you came from slides in
// underneath, and letting go finishes the move from where your finger is (no wait, no second animation).

(function swipeBack() {
  let drag = null;
  const backBtn = () => document.getElementById("back");
  document.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (e.touches.length !== 1 || t.clientX > 32 || !S.view || !backBtn() || document.getElementById("call") || PL.open) return;
    const screen = document.querySelector("#app > .screen");
    if (!screen) return;
    drag = { x: t.clientX, y: t.clientY, dx: 0, last: [[t.clientX, performance.now()]], screen, moved: false, under: null };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!drag) return;
    const t = e.touches[0];
    const dx = t.clientX - drag.x, dy = t.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dy) > Math.abs(dx) + 2) { drag = null; return; }  // scrolling up/down
      drag.moved = true;
      const app = document.getElementById("app");
      // Use the saved picture as it is (no copy while your finger moves, so the first frame doesn't stutter).
      const under = FEEL.stack[FEEL.stack.length - 1];
      if (under) {
        drag.under = under;
        if (!under.querySelector(".feel-dim")) under.insertAdjacentHTML("beforeend", '<div class="feel-dim"></div>');
        drag.dim = under.querySelector(".feel-dim");
        Object.assign(under.style, { transition: "none", transform: "" });
        drag.dim.style.transition = "none";
        app.prepend(under);
        under.querySelectorAll("[data-scroll-top]").forEach((c) => { const sc = c.querySelector(".scroll"); if (sc) sc.scrollTop = +c.dataset.scrollTop; });
      }
      // The slide-in animation would otherwise keep the screen pinned in place while you drag.
      drag.screen.classList.remove("go-in", "go-out", "go-back", "go-tab");
      drag.screen.classList.add("feel-drag");
      Object.assign(drag.screen.style, { transition: "none", position: "relative", zIndex: 2, animation: "none" });
    }
    drag.dx = Math.max(0, dx);
    drag.last.push([t.clientX, performance.now()]);
    if (drag.last.length > 5) drag.last.shift();
    const w = window.innerWidth, f = drag.dx / w;
    drag.screen.style.transform = `translate3d(${drag.dx}px,0,0)`;
    if (drag.under) { drag.under.style.transform = `translate3d(${-28 * (1 - f)}%,0,0)`; drag.dim.style.opacity = String(0.4 * (1 - f)); }
    e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    const [x0, t0] = d.last[0], [x1, t1] = d.last[d.last.length - 1];
    const speed = (x1 - x0) / Math.max(1, t1 - t0);  // px per ms, at the end of the swipe
    const w = window.innerWidth;
    const go = speed > 0.35 || (d.dx > w * 0.4 && speed > -0.2);
    const ms = Math.round(Math.max(120, Math.min(300, (go ? w - d.dx : d.dx) / Math.max(0.8, Math.abs(speed)))));
    const ease = `${ms}ms cubic-bezier(.25,.9,.3,1)`;
    d.screen.style.transition = `transform ${ease}`;
    d.screen.style.transform = go ? `translate3d(${w}px,0,0)` : "translate3d(0,0,0)";
    if (d.under) {
      d.under.style.transition = `transform ${ease}`;
      d.under.style.transform = go ? "translate3d(0,0,0)" : "translate3d(-28%,0,0)";
      d.dim.style.transition = `opacity ${ease}`;
      d.dim.style.opacity = go ? "0" : ".4";
    }
    setTimeout(() => {
      if (go) {
        FEEL.stack.pop();
        FEEL.swiped = true;
        const b = backBtn();
        try { if (b) b.click(); } finally { FEEL.swiped = false; FEEL.dir = null; }
      } else {
        d.screen.classList.remove("feel-drag");
        Object.assign(d.screen.style, { transition: "", transform: "", position: "", zIndex: "", animation: "" });
        if (d.under) d.under.remove();  // still saved, for the next swipe
      }
    }, ms);
  };
  document.addEventListener("touchend", end);
  document.addEventListener("touchcancel", end);
})();

// ---------------------------------------------------------------- (phone 1.7) the tab bar: drag the glass

(function tabDrag() {
  // (phone 1.8) The glass "lens" is moved by a small spring, like iOS liquid glass: it lags a touch behind your finger,
  // stretches the way it moves, swells while you hold it, and wobbles a little when it settles.
  const L = { x: null, v: 0, to: 0, b: 1, bv: 0, press: false, raf: 0, t: 0 };
  const nav = () => document.querySelector(".tabs");
  const geo = (n) => { const r = n.getBoundingClientRect(); return { r, w: (r.width - 10) / TABS.length }; };
  const idx = (n, x) => { const { r, w } = geo(n); return Math.max(0, Math.min(TABS.length - 1, Math.floor((x - r.left - 5) / w))); };
  const onIdx = (n) => +(n.style.getPropertyValue("--i") || 0);
  function paint() {
    const n = nav(), lens = n && n.querySelector(".tab-lens");
    if (!lens) return;
    const st = Math.min(0.32, Math.abs(L.v) / 2600);
    lens.style.transition = "background .2s, box-shadow .2s";
    lens.style.transform = `translateX(${L.x}px) scale(${L.b * (1 + st)}, ${L.b * (1 - st * 0.5) + (L.b - 1) * 0.3})`;
  }
  function step(now) {
    const dt = Math.min(0.032, (now - (L.t || now)) / 1000 || 0.016);
    L.t = now;
    const k = 560, c = 2 * Math.sqrt(k) * 0.6;                     // a bit bouncy
    L.v += (k * (L.to - L.x) - c * L.v) * dt; L.x += L.v * dt;
    const bk = 700, bc = 2 * Math.sqrt(bk) * 0.45, bt = L.press ? 1.16 : 1;  // the swell, with a wobble
    L.bv += (bk * (bt - L.b) - bc * L.bv) * dt; L.b += L.bv * dt;
    paint();
    const done = !L.press && Math.abs(L.to - L.x) < 0.3 && Math.abs(L.v) < 4 && Math.abs(1 - L.b) < 0.002 && Math.abs(L.bv) < 0.02;
    if (done) {
      L.raf = 0; L.t = 0; L.v = 0; L.b = 1;
      const lens = nav() && nav().querySelector(".tab-lens");
      if (lens) { lens.style.transform = ""; lens.style.transition = ""; }
      return;
    }
    L.raf = requestAnimationFrame(step);
  }
  const run = () => { if (!L.raf) { L.t = 0; L.raf = requestAnimationFrame(step); } };

  let d = null;
  document.addEventListener("touchstart", (e) => {
    const n = e.target.closest(".tabs");
    if (!n || e.touches.length !== 1) return;
    const { w } = geo(n);
    if (!L.raf) L.x = onIdx(n) * w;
    L.to = L.x; L.press = true;
    n.classList.add("press");
    d = { x: e.touches[0].clientX, on: false, hover: -1 };
    run();
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!d) return;
    const x = e.touches[0].clientX, n = nav();
    if (!n) return;
    if (!d.on && Math.abs(x - d.x) < 6) return;
    e.preventDefault();
    if (!d.on) { d.on = true; n.classList.add("drag"); }
    const { r, w } = geo(n);
    L.to = Math.max(-6, Math.min(r.width - 4 - w, x - r.left - 5 - w / 2));
    run();
    const i = idx(n, x);
    if (i !== d.hover) {
      d.hover = i;
      n.querySelectorAll("button").forEach((b, j) => b.classList.toggle("hover", j === i));
      haptic();
    }
  }, { passive: false });
  const end = (e) => {
    if (!d) return;
    const x = d, n = nav();
    d = null;
    L.press = false;
    if (!n) return;
    n.classList.remove("press", "drag");
    const { w } = geo(n);
    if (!x.on) { L.to = onIdx(n) * w; run(); return; }   // a tap: the click below moves it
    if (e.cancelable) e.preventDefault();  // (no click on the tab you started on)
    L.to = x.hover * w; run();
    const b = n.querySelectorAll("button")[x.hover];
    if (b && !b.classList.contains("on")) setTimeout(() => { FEEL.lensFrom = "keep"; b.click(); }, 0);
    else n.querySelectorAll("button").forEach((y) => y.classList.remove("hover"));
  };
  document.addEventListener("touchend", end, { passive: false });
  document.addEventListener("touchcancel", end);
  // A tapped tab: the glass slides over from the old tab.
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".tabs button");
    if (!b) return;
    const n = b.parentNode, { w } = geo(n);
    if (FEEL.lensFrom == null) { if (L.x == null || !L.raf) L.x = onIdx(n) * w; FEEL.lensFrom = "keep"; }
  }, true);
  // The tab bar is drawn again when the tab changes: carry on from where the glass was, straight away (no flash).
  new MutationObserver(() => {
    if (FEEL.lensFrom == null) return;
    const n = nav();
    if (!n) return;
    FEEL.lensFrom = null;
    L.to = onIdx(n) * geo(n).w;
    paint(); run();
  }).observe(document.getElementById("app"), { childList: true });
})();

// ---------------------------------------------------------------- (phone 1.7) a little tap you can feel

// iPhones don't let web apps vibrate, but they do give a tiny "tick" when a switch flips (iOS 18 and newer).
// So we flip an invisible switch. Other phones use the normal vibrate.
function haptic() {
  if (!store.get("haptics", true)) return;
  try {
    if (navigator.vibrate) { navigator.vibrate(8); return; }
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.setAttribute("switch", "");
    label.appendChild(box);
    label.style.display = "none";
    document.body.appendChild(label);
    label.click();
    label.remove();
  } catch { /* no tick, that's fine */ }
}
document.addEventListener("click", (e) => {
  if (e.isTrusted && e.target.closest("button")) haptic();
}, true);

// ---------------------------------------------------------------- (phone 1.7) Look and feel (in More)

const feelDesign = () => document.documentElement.dataset.design = store.get("design", "") === "glass" ? "glass" : "";
if (!store.get("studio18", false)) { store.set("design", ""); store.set("studio18", true); }  // (1.8) back to the PC look
feelDesign();

function feelRowsHtml(ic) {
  const glass = store.get("design", "") === "glass", tick = store.get("haptics", true);
  const drop = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/></svg>';
  const hand = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M12 3v3M5.6 5.6l2.1 2.1M18.4 5.6l-2.1 2.1M3 12h3M18 12h3"/><circle cx="12" cy="15" r="4"/></svg>';
  return `<div class="srow">${ic("#7c4dff", drop)}<div class="grow">Glass look<div class="sm muted">Colorful see-through design (off = the PC's look)</div></div>
      <button class="switch ${glass ? "on" : ""}" data-feel="design" aria-label="Glass look"><i></i></button></div>
    <div class="srow">${ic("#ff9500", hand)}<div class="grow">Feel taps<div class="sm muted">A tiny tick when you press buttons</div></div>
      <button class="switch ${tick ? "on" : ""}" data-feel="haptics" aria-label="Feel taps"><i></i></button></div>`;
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-feel]");
  if (!t) return;
  if (t.dataset.feel === "design") { store.set("design", store.get("design", "") === "glass" ? "" : "glass"); feelDesign(); }
  else store.set("haptics", !store.get("haptics", true));
  t.classList.toggle("on");
});

// ---------------------------------------------------------------- pull down to refresh

(function pullToRefresh() {
  let pull = null;
  const what = () => {
    if (S.view && S.view.kind === "docs") return () => loadDocs();
    if (S.view) return null;
    if (S.tab === "lib") return () => loadSounds();
    if (S.tab === "live") return typeof liveLoad === "function" ? () => liveLoad() : null;
    if (S.tab === "home") return () => { S.games = null; return refreshAll(); };
    return () => refreshAll();
  };
  document.addEventListener("touchstart", (e) => {
    const sc = e.target.closest(".scroll");
    if (!sc || sc.id === "msgs" || sc.id === "dscroll" || sc.scrollTop > 0 || e.touches.length !== 1 || !what()) return;
    pull = { y: e.touches[0].clientY, x: e.touches[0].clientX, sc, d: 0, el: null };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!pull) return;
    const dy = e.touches[0].clientY - pull.y;
    if (dy <= 0 || pull.sc.scrollTop > 0) { if (pull.el) pull.el.style.height = "0px"; pull.d = 0; return; }
    if (Math.abs(e.touches[0].clientX - pull.x) > dy) { pull = null; return; }
    pull.d = Math.min(110, dy * 0.5);
    if (!pull.el) {
      pull.el = document.createElement("div");
      pull.el.className = "ptr";
      pull.el.innerHTML = "<i></i>";
      pull.sc.prepend(pull.el);
    }
    pull.el.style.height = pull.d + "px";
    pull.el.firstChild.style.transform = `rotate(${pull.d * 4}deg)`;
    pull.el.classList.toggle("ready", pull.d > 64);
    e.preventDefault();
  }, { passive: false });
  document.addEventListener("touchend", async () => {
    if (!pull) return;
    const p = pull;
    pull = null;
    if (!p.el) return;
    if (p.d > 64) {
      p.el.classList.add("busy");
      p.el.style.height = "52px";
      try { await what()(); } catch { /* the page says so itself */ }
      setTimeout(() => { if (p.el.isConnected) { p.el.style.height = "0px"; setTimeout(() => p.el.remove(), 250); } }, 250);
    } else {
      p.el.style.height = "0px";
      setTimeout(() => p.el.remove(), 250);
    }
  });
})();

// ---------------------------------------------------------------- reactions on chat bubbles

const REACTS = ["❤️", "😂", "🔥", "👍", "😮", "😢"];

function reactBarClose() { const b = document.querySelector(".reactbar"); if (b) b.remove(); document.querySelectorAll(".brow.held").forEach((x) => x.classList.remove("held")); }

function reactBarOpen(row) {
  reactBarClose();
  const id = Number(row.dataset.mid);
  const m = S.view && S.view.messages && S.view.messages.find((x) => x.id === id);
  if (!m) return;
  row.classList.add("held");
  const bar = document.createElement("div");
  bar.className = "reactbar glass";
  bar.innerHTML = REACTS.map((e) => {
    const mine = (m.reactions || []).some((r) => r.emoji === e && r.mine);
    return `<button class="${mine ? "mine" : ""}" data-react="${e}" data-mid="${id}" data-on="${mine ? 0 : 1}">${e}</button>`;
  }).join("");
  document.getElementById("app").appendChild(bar);
  const r = row.querySelector(".bub").getBoundingClientRect();
  const app = document.getElementById("app").getBoundingClientRect();
  const w = bar.offsetWidth;
  let left = row.classList.contains("me") ? r.right - w : r.left;
  left = Math.max(10, Math.min(app.width - w - 10, left - app.left));
  let top = r.top - app.top - bar.offsetHeight - 8;
  if (top < 90) top = r.bottom - app.top + 8;
  bar.style.left = left + "px";
  bar.style.top = top + "px";
}

async function reactTo(id, emoji, on) {
  reactBarClose();
  const v = S.view;
  const m = v && v.messages && v.messages.find((x) => x.id === id);
  if (!m) return;
  // Show it straight away, then tell the library.
  const list = (m.reactions || []).map((r) => ({ ...r }));
  const r = list.find((x) => x.emoji === emoji);
  if (on) { if (r) { if (!r.mine) { r.mine = true; r.count++; } } else list.push({ emoji, count: 1, mine: true }); }
  else if (r && r.mine) { r.mine = false; r.count--; }
  m.reactions = list.filter((x) => x.count > 0);
  renderMessages();
  try { await rpcMe("lelons_chat_react", { message_id: id, emoji, on_off: !!on }); }
  catch (e) { toast(e.message); }
}

(function holdToReact() {
  let hold = null, lastTap = { id: 0, t: 0 }, opened = 0, swallow = false;
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest(".reactbar")) swallow = false;
    const bub = e.target.closest("#msgs .bub");
    if (!bub || e.target.closest("button, a, audio")) return;
    const row = bub.closest(".brow");
    hold = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { hold = null; opened = performance.now(); swallow = true; reactBarOpen(row); }, 420) };
  });
  document.addEventListener("pointermove", (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) { clearTimeout(hold.timer); hold = null; }
  });
  document.addEventListener("pointerup", () => { if (hold) { clearTimeout(hold.timer); hold = null; } });
  document.addEventListener("pointercancel", () => { if (hold) { clearTimeout(hold.timer); hold = null; } });
  document.addEventListener("contextmenu", (e) => { if (e.target.closest("#msgs .bub")) e.preventDefault(); });
  document.addEventListener("click", (e) => {
    const r = e.target.closest("[data-react]");
    if (r) { e.stopPropagation(); return reactTo(Number(r.dataset.mid), r.dataset.react, r.dataset.on === "1"); }
    if (swallow) { swallow = false; e.stopPropagation(); return; }  // (the click that ends the long press)
    if (document.querySelector(".reactbar") && !e.target.closest(".reactbar")) { reactBarClose(); return; }
    // Double tap a bubble: ❤️
    const bub = e.target.closest("#msgs .bub");
    if (bub && !e.target.closest("button, a, audio")) {
      const id = Number(bub.closest(".brow").dataset.mid);
      const now = performance.now();
      if (lastTap.id === id && now - lastTap.t < 320) {
        lastTap = { id: 0, t: 0 };
        const m = S.view && S.view.messages && S.view.messages.find((x) => x.id === id);
        const mine = m && (m.reactions || []).some((x) => x.emoji === "❤️" && x.mine);
        reactTo(id, "❤️", !mine);
      } else lastTap = { id, t: now };
    }
  }, true);
  document.addEventListener("scroll", (e) => { if (e.target.id === "msgs" && performance.now() - opened > 600) reactBarClose(); }, true);
})();
