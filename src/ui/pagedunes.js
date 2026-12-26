// (3.25) The moving dunes behind most pages: Convert, History, MyVault, YouTube, Live, Audio, Servers/Mods, Projects,
// Resolve, Remote, Storage, Account, and the Settings window (not Chat: it's on plain black, see pages/chat.css).
// (4.0) Home, Library, Boards, Docs and Recording too: they had a scene of their own inside the page, which had to be
// moved along with it (and jumped when the side bar folded or Home's widgets moved). Now they all share ONE (one
// picture, one moving canvas), fixed behind the whole window, outside the page: it fills it, all the way down, and
// stays put while the page scrolls or moves. dunes.js moves the sand.
// With your own picture behind the pages (Settings > Appearance) there are no dunes at all (html.has-page-bg).
// pages/dunes-pages.css puts what you read on solid panels over it.
const DUNE_PAGES = ["video", "history", "myvault", "channel", "comments", "titles", "copyright", "live", "lvboard", "lvalerts", "lvinput", "lvstats", "lvtwitch",
  "servers", "projects", "assets3d", "resolve", "remote", "storage", "account", "apps", "home", "sfx", "docs", "boards", "games", "povs", "clips"];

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
  let page = open ? open.id.replace(/Tab$/, "") : "";
  if (page === "home" && !open.classList.contains("hm-hero")) page = ""; // (Home has the dunes when it starts with the big box)
  const settings = $("settingsModal"), chat = $("chatPanel");
  const chatOpen = chat && !chat.hidden; // (Chat covers the page: no sand moving behind it)
  const on = !chatOpen && (DUNE_PAGES.includes(page) || (settings && !settings.hidden));
  document.body.classList.toggle("dunes-on", !!on);
  document.body.dataset.dunePage = DUNE_PAGES.includes(page) ? page : "";
}
for (const el of [...document.querySelectorAll("main > .tab-page"), $("settingsModal"), $("chatPanel")])
  if (el) new MutationObserver(dunesPagesCheck).observe(el, { attributes: true, attributeFilter: el.id === "homeTab" ? ["hidden", "class"] : ["hidden"] });
dunesPagesCheck();

// (3.25) Kept, so a page can blow a little sand off something (an answered comment, a good title).
const pageDunes = typeof VHDunes !== "undefined" ? VHDunes.attach(dunesScene.firstElementChild, {
  // The wind blows harder while the page is busy: Convert (or Home) making something, a sound playing in the Library,
  // a card dragged on Boards, a POV going PC to PC.
  blowing: () => {
    const page = document.body.dataset.dunePage;
    if (page === "video") return !!document.querySelector("#queue .job.active, #filesWork .image-row.active, #imagesWork .image-row.working");
    if (page === "home") return !!document.querySelector("#queue .job.active");
    if (page === "sfx") return typeof sfxPlaying !== "undefined" && !!sfxPlaying && !sfxAudio.paused;
    if (page === "boards") return document.body.classList.contains("bd-dragging");
    if (["games", "povs", "clips"].includes(page)) return typeof recMoving === "function" && recMoving();
    return false;
  },
}) : null;
// el: the element, or just its spot on screen (a DOMRect) when the element is about to be redrawn.
function dunesCheer(el) {
  if (typeof VHDunes === "undefined") return;
  VHDunes.gust();
  if (pageDunes && el instanceof Element) pageDunes.puff(el);
  if (el) dunesSandBurst(el);
}

// A soft breath of sand peels off the thing you finished and drifts away on the wind: a faint haze plus
// fine grains that curl with it, gone in about two seconds. Kept subtle on purpose. One small canvas over
// the page, only while it drifts; nothing in the flat look or with "reduce motion".
let dunesHazeDot = null;
function dunesSandBurst(el) {
  if (document.documentElement.classList.contains("no-gpu") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const b = el instanceof Element ? el.getBoundingClientRect() : el;
  if (!b.width || !b.height) return;
  const light = document.documentElement.dataset.theme === "light";
  const sand = light ? [120, 104, 76] : [232, 218, 190];
  if (!dunesHazeDot) {  // one soft round puff, drawn once and stamped many times
    dunesHazeDot = document.createElement("canvas");
    dunesHazeDot.width = dunesHazeDot.height = 64;
    const d = dunesHazeDot.getContext("2d"), r = d.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(.45, "rgba(255,255,255,.45)"); r.addColorStop(1, "rgba(255,255,255,0)");
    d.fillStyle = r; d.fillRect(0, 0, 64, 64);
  }
  const W = innerWidth, H = innerHeight, k = Math.min(devicePixelRatio || 1, 2);
  const cv = document.createElement("canvas");
  cv.className = "vh-sand-burst";
  cv.width = W * k; cv.height = H * k;
  document.body.append(cv);
  const g = cv.getContext("2d");
  g.scale(k, k);
  // tint the puff once
  const puff = document.createElement("canvas");
  puff.width = puff.height = 64;
  const pg = puff.getContext("2d");
  pg.drawImage(dunesHazeDot, 0, 0);
  pg.globalCompositeOperation = "source-in";
  pg.fillStyle = `rgb(${sand})`;
  pg.fillRect(0, 0, 64, 64);

  const rnd = (a, z) => a + Math.random() * (z - a);
  // Where the sand comes from: around a round or small thing (the score ring, a Send button), or off the bottom and right edges of a card.
  const round = b.width < 200 || (el instanceof Element && getComputedStyle(el).borderRadius === "50%"); // small things: all around them, like the ring
  const spot = () => {
    if (round) {
      const a = rnd(-1.9, 1.9), rx = b.width / 2, ry = b.height / 2; // the right-hand side of the circle, where the wind blows
      return [b.left + rx + Math.cos(a) * rx * .92, b.top + ry + Math.sin(a) * ry * .92];
    }
    return Math.random() < .7 ? [b.left + b.width * Math.pow(Math.random(), .6), b.bottom - rnd(0, 4)] : [b.right - rnd(0, 6), b.top + b.height * Math.random()];
  };
  const haze = [], grains = [];
  for (let i = 0; i < 14; i++) { const [x, y] = spot(); haze.push({ x, y, vx: rnd(12, 40), vy: rnd(-12, -2), r: rnd(8, 16), grow: rnd(22, 40), life: rnd(1.5, 2.2), t: -rnd(0, .3), a: rnd(.08, .13) }); }
  for (let i = 0; i < 120; i++) { const [x, y] = spot(); grains.push({ x, y, vx: rnd(6, 46), vy: rnd(-22, 4), r: rnd(.6, 1.35), life: rnd(1.2, 2.3), t: -rnd(0, .45), a: rnd(.45, .9), ph: rnd(0, 6.3) }); }
  const ease = (u) => u <= 0 ? 0 : u >= 1 ? 0 : Math.min(1, u * 6) * (1 - u) * (1 - u); // quick in, long soft out

  let last = performance.now(), clock = 0;
  const tick = (now) => {
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now; clock += dt;
    g.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of haze) {
      p.t += dt;
      if (p.t > p.life) continue;
      alive++;
      if (p.t < 0) continue;
      p.vx += (34 - p.vx) * dt * .9;            // the wind takes it up to its own pace
      p.vy *= 1 - dt * 1.2;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.t / p.life, r = p.r + p.grow * (1 - Math.pow(1 - u, 2));
      g.globalAlpha = p.a * ease(u);
      g.drawImage(puff, p.x - r * 1.3, p.y - r, r * 2.6, r * 2);  // a little stretched along the wind
    }
    g.fillStyle = `rgb(${sand})`;
    for (const p of grains) {
      p.t += dt;
      if (p.t > p.life) continue;
      alive++;
      if (p.t < 0) continue;
      // a soft curl in the wind, so each grain drifts on its own line
      const curl = Math.sin(p.x * .018 + clock * 1.7 + p.ph) * 18 + Math.cos(p.y * .03 - clock * 1.3) * 10;
      p.vx += (70 - p.vx) * dt * .8;
      p.vy += (curl - p.vy) * dt * 1.4 + 8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalAlpha = p.a * ease(p.t / p.life);
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.2832); g.fill();
    }
    if (alive) requestAnimationFrame(tick); else cv.remove();
  };
  requestAnimationFrame(tick);
}
