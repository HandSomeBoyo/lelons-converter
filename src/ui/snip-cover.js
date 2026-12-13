// (3.13.0) The cover over your screens: a photo of them taken the moment you pressed your screenshot key,
// dimmed. Drag a box, click a window, or press Enter for the screen your mouse is on. Esc cancels.
// It loads each new photo while still hidden, then asks to be shown (so nothing flashes). See snip.py.
const $ = (id) => document.getElementById(id);
let info = null, at = 0, down = null, box = null, hover = null, busy = false;

async function post(path, body) {
  try {
    const r = await fetch("/api/snip-" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    return await r.json();
  } catch { return null; }
}

const k = () => (info && info.w ? info.w / innerWidth : devicePixelRatio || 1);  // photo pixels per page pixel
const inside = (r, x, y) => x >= r[0] && y >= r[1] && x < r[0] + r[2] && y < r[1] + r[3];
function screenAt(x, y) {
  const list = (info && info.screens) || [];
  return list.find((s) => inside(s, x, y)) || list[0] || [0, 0, info ? info.w : innerWidth, info ? info.h : innerHeight];
}

function show(r, kind) {  // r in photo pixels
  const hole = $("hole"), s = k();
  hole.className = "hole " + (r ? kind : "none");
  if (!r) { Object.assign(hole.style, { left: "0px", top: "0px", width: "0px", height: "0px" }); return; }
  Object.assign(hole.style, { left: r[0] / s + "px", top: r[1] / s + "px", width: r[2] / s + "px", height: r[3] / s + "px" });
  const size = $("size");
  size.textContent = `${Math.round(r[2])} × ${Math.round(r[3])}`;
  size.classList.toggle("inside", (r[1] + r[3]) / s > innerHeight - 40);
  // (the bar steps out of the way when the box is under it)
  const bar = $("bar").getBoundingClientRect();
  const over = !(r[0] / s > bar.right || (r[0] + r[2]) / s < bar.left || r[1] / s > bar.bottom || (r[1] + r[3]) / s < bar.top);
  $("bar").classList.toggle("away", kind === "drag" && over);
}

function placeBar() {
  // (3.13.1) always on the main monitor (it used to follow the mouse, so it could open on a 2nd screen)
  const main = info && info.main, s = k();
  const scr = main ? screenAt(main[0] + 1, main[1] + 1) : screenAt(0, 0);
  const bar = $("bar");
  bar.style.left = (scr[0] + scr[2] / 2) / s + "px";
  bar.style.top = scr[1] / s + 18 + "px";
  $("all").hidden = !(info && info.screens && info.screens.length > 1);
}

function winAt(x, y) {
  return ((info && info.wins) || []).find((w) => inside(w, x, y)) || screenAt(x, y);
}

async function take(r) {
  if (busy || !r) return;
  busy = true;
  document.body.classList.remove("ready");
  const res = await post("cut", { x: Math.round(r[0]), y: Math.round(r[1]), w: Math.round(r[2]), h: Math.round(r[3]) });
  busy = false;
  if (!res || !res.ok) post("cancel");
}

function cancel() {
  if (busy) return;
  document.body.classList.remove("ready");
  post("cancel");
}

function point(e) { const s = k(); return [e.clientX * s, e.clientY * s]; }

document.addEventListener("pointerdown", (e) => {
  if (e.target.closest(".bar")) return;
  if (e.button === 2) return cancel();
  if (e.button !== 0) return;
  down = point(e);
  box = null;
  document.documentElement.setPointerCapture?.(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (!info || busy) return;
  const [x, y] = point(e);
  if (down) {
    if (!box && Math.hypot(x - down[0], y - down[1]) < 5 * k()) return;
    box = [Math.min(x, down[0]), Math.min(y, down[1]), Math.abs(x - down[0]), Math.abs(y - down[1])];
    return show(box, "drag");
  }
  if (e.target.closest(".bar")) return;
  const w = winAt(x, y);
  if (w !== hover) { hover = w; show(w, "win"); }
});
document.addEventListener("pointerup", (e) => {
  if (!down) return;
  const was = box;
  down = box = null;
  if (was) return was[2] >= 3 && was[3] >= 3 ? take(was) : show(null);
  const [x, y] = point(e);
  take(winAt(x, y));
});
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); cancel(); }
  else if (e.key === "Enter") { e.preventDefault(); const m = (info && info.mouse) || [0, 0]; take(screenAt(m[0], m[1])); }
});
$("screen").addEventListener("click", () => { const m = (info && info.mouse) || [0, 0]; take(screenAt(m[0], m[1])); });
$("all").addEventListener("click", () => take([0, 0, info.w, info.h]));
$("cancel").addEventListener("click", cancel);

async function fresh() {
  const res = await post("info");
  if (!res || !res.ok || !res.at || res.at === at) return;
  info = res;
  at = res.at;
  if (res.accent) document.documentElement.style.setProperty("--accent", res.accent);
  const img = $("shot");
  img.onload = () => {
    down = box = null;
    hover = info.mouse ? winAt(info.mouse[0], info.mouse[1]) : null;
    show(hover, "win");
    placeBar();
    post("ready");
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("ready")));
  };
  img.onerror = () => post("cancel");
  img.src = "/snip-frozen.png?" + at;
}

if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (e) => { if (e.data === "snip:new") fresh(); });
}
fresh();
