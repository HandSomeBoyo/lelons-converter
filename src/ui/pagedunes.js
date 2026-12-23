// (3.25) The moving dunes behind the rest of the pages: MyVault, YouTube, Live, Audio, Servers/Mods, Projects,
// Resolve, Remote, Storage, Account, and the Chat and Settings windows. Home, Convert, Library, Boards, Docs and
// Recording have their own scene in the page; these share ONE (one picture, one moving canvas), fixed behind
// the whole window, so it fills it and stays put while the page scrolls. dunes.js moves the sand.
// pages/dunes-pages.css puts what you read on solid panels over it.
const DUNE_PAGES = ["myvault", "channel", "comments", "titles", "copyright", "live", "lvboard", "lvalerts", "lvinput", "lvstats", "lvtwitch",
  "audio", "auobs", "audev", "servers", "projects", "resolve", "remote", "storage", "account"];

const dunesScene = (() => {
  const scene = document.createElement("div");
  scene.className = "vh-dunes";
  scene.setAttribute("aria-hidden", "true");
  scene.innerHTML = `<div class="vh-dunes-view"></div>`;
  document.body.prepend(scene);
  return scene;
})();

function dunesPagesCheck() {
  const open = document.querySelector("main > .tab-page:not([hidden])");
  const page = open ? open.id.replace(/Tab$/, "") : "";
  const settings = $("settingsModal"), chat = $("chatPanel");
  const on = DUNE_PAGES.includes(page) || (settings && !settings.hidden) || (chat && !chat.hidden);
  document.body.classList.toggle("dunes-on", !!on);
  document.body.dataset.dunePage = DUNE_PAGES.includes(page) ? page : "";
}
for (const el of [...document.querySelectorAll("main > .tab-page"), $("settingsModal"), $("chatPanel")])
  if (el) new MutationObserver(dunesPagesCheck).observe(el, { attributes: true, attributeFilter: ["hidden"] });
dunesPagesCheck();

// (3.25) Kept, so a page can blow a little sand off something (an answered comment, a good title).
const pageDunes = typeof VHDunes !== "undefined" ? VHDunes.attach(dunesScene.firstElementChild) : null;
function dunesCheer(el) {
  if (typeof VHDunes === "undefined") return;
  VHDunes.gust();
  if (pageDunes && el) pageDunes.puff(el);
  if (el) dunesSandBurst(el);
}

// A handful of sand grains blow off the thing you finished and drift away with the wind, gone in about
// a second and a half. One small canvas over the page, only while it blows; nothing in the flat look or
// with "reduce motion".
function dunesSandBurst(el) {
  if (document.documentElement.classList.contains("no-gpu") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const b = el.getBoundingClientRect();
  if (!b.width || !b.height) return;
  const cv = document.createElement("canvas");
  cv.className = "vh-sand-burst";
  const k = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
  cv.width = W * k; cv.height = H * k;
  document.body.append(cv);
  const g = cv.getContext("2d");
  g.scale(k, k);
  const light = document.documentElement.dataset.theme === "light";
  const tones = light ? ["#8a7a5c", "#a08e6c", "#6f6248"] : ["#e9dcc0", "#d8c6a0", "#fff4dc"];
  const grains = [];
  for (let i = 0; i < 170; i++) {
    // mostly off the bottom edge, some off the right side, where the wind takes them
    const side = Math.random() < .7;
    grains.push({
      x: side ? b.left + Math.random() * b.width : b.right - Math.random() * 12,
      y: side ? b.bottom - Math.random() * 10 : b.top + Math.random() * b.height,
      vx: 60 + Math.random() * 240, vy: -30 - Math.random() * 110,
      r: .7 + Math.random() * 1.7, life: .9 + Math.random() * .9, c: tones[i % tones.length], t: -Math.random() * .25,
    });
  }
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    g.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of grains) {
      p.t += dt;
      if (p.t < 0 || p.t > p.life) { if (p.t < 0) alive++; continue; }
      alive++;
      p.vx += 70 * dt;                    // the wind pushes them along
      p.vy += 60 * dt;                    // and they sink a little
      p.x += p.vx * dt; p.y += p.vy * dt + Math.sin((p.t + p.r) * 9) * .3;
      g.globalAlpha = Math.min(1, p.t * 8) * (1 - p.t / p.life) * .9;
      g.fillStyle = p.c;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
    }
    if (alive) requestAnimationFrame(tick); else cv.remove();
  };
  requestAnimationFrame(tick);
}
