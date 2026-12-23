// (3.25) The teleprompter: the open document in big letters over the whole screen, scrolling by itself while you
// record. Opened from the editor's top bar or the View menu. It only reads the page you have open, it never
// changes it. What you say is big; headings, scene names, character names and directions are small and gray, so you
// don't read them out loud by mistake.
// Speed is in words a minute, so it stays right when you change the text size.

const TP_ICONS = {
  play: '<path d="M7.5 5v14l11.5-7z" fill="currentColor"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
};
const tpIcon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TP_ICONS[name]}</svg>`;
const TP_MARK = 0.42;            // where on the screen you read (part of its height)
const TP_SIZES = [36, 44, 52, 60, 68, 78, 90, 104, 120];
let tp = null;                   // while it's open

// The page as lines: [{ text, note: small and gray, gap: a new paragraph starts here }]
function tpLines() {
  const lines = [], clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const sentences = (text) => {
    if (!window.Intl || !Intl.Segmenter) return text.match(/[^.!?]+[.!?]*["'”’)]*\s*/g) || [text];
    return [...new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(text)].map((s) => s.segment);
  };
  const add = (text, note) => {
    text = clean(text);
    if (!text) return;
    (note ? [text] : sentences(text).map(clean).filter(Boolean)).forEach((t, i) => lines.push({ text: t, note, gap: !i }));
  };
  // <br> is a new line; innerText would do that too, but not for a page that's hidden or zoomed.
  const addEl = (el, note) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    copy.textContent.split("\n").forEach((t) => add(t, note));
  };
  const spoken = !!docsText.querySelector(":scope > .sp-dialogue"); // a movie script: only the dialogue is said out loud
  const walk = (el) => {
    if (el.matches("ul, ol")) {
      for (const li of el.children) {
        const own = li.cloneNode(true);
        own.querySelectorAll("ul, ol").forEach((x) => x.remove());
        addEl(own, false);
        li.querySelectorAll(":scope > ul, :scope > ol").forEach(walk);
      }
    } else if (el.matches("table") || el.querySelector("table")) {
      const table = el.matches("table") ? el : el.querySelector("table");
      const rows = [...table.rows], head = rows.length ? [...rows[0].cells].map((c) => clean(c.textContent)) : [];
      const say = head.findIndex((h) => /\bsay\b/i.test(h)); // the "Part / What I say / On screen" table: only what you say
      rows.forEach((row, i) => {
        if (say >= 0) { if (i && row.cells[say]) { if (say) add(row.cells[0].textContent, true); addEl(row.cells[say], false); } }
        else add([...row.cells].map((c) => clean(c.textContent)).filter(Boolean).join(", "), false);
      });
    } else {
      addEl(el, /^H[1-6]$/.test(el.tagName) || /\bsp-(scene|character|paren|transition|shot|title|contact|centered)\b/.test(el.className)
        || (spoken && !el.classList.contains("sp-dialogue")));
    }
  };
  for (const el of docsText.children) walk(el);
  return lines;
}

function tpOpen() {
  if (!doc || tp) return;
  const lines = tpLines();
  if (!lines.some((l) => !l.note)) return docToast("Write something first, then the teleprompter can show it.");
  docHidePops();
  const el = document.createElement("div");
  el.className = "tp";
  el.id = "teleprompter";
  el.tabIndex = -1;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Teleprompter");
  el.innerHTML = `<div class="tp-win"><div class="tp-text"></div></div><i class="tp-mark"></i><div class="tp-count" hidden></div>
    <div class="tp-top"><b></b><span class="tp-left"></span></div>
    <div class="tp-bar">
      <button type="button" class="tp-play"></button>
      <label class="tp-speed">Speed<input type="range" min="60" max="300" step="5"><span></span></label>
      <i class="tp-sep"></i>
      <span class="tp-size">Text<button type="button" data-size="-1" title="Smaller text">A−</button><button type="button" data-size="1" title="Bigger text">A+</button></span>
      <i class="tp-sep"></i>
      <button type="button" class="tp-mirror" title="Flip the text, for a glass teleprompter in front of a camera">Mirror</button>
      <button type="button" class="tp-close" title="Close (Esc)">${tpIcon("close")}</button>
    </div><div class="tp-progress"></div>`;
  const q = (s) => el.querySelector(s);
  q(".tp-top b").textContent = $("docTitle").value.trim() || "Untitled document";
  q(".tp-text").append(...lines.map((l) => {
    const p = document.createElement("p");
    p.textContent = l.text;
    p.className = (l.note ? "note" : "") + (l.gap ? " gap" : "");
    return p;
  }));
  const saved = (key, or, min, max) => { const v = Number(loadPref(key)); return loadPref(key) !== null && v >= min && v <= max ? v : or; };
  tp = { el, q, y: 0, push: 0, playing: false, count: 0, last: 0, at: -1, raf: 0, idle: 0, lock: null, spots: [], end: 0,
         words: lines.reduce((n, l) => n + (l.note ? 0 : l.text.split(" ").length), 0),
         speed: saved("tpSpeed", 140, 60, 300), size: saved("tpSize", 4, 0, TP_SIZES.length - 1), mirror: loadPref("tpMirror") === true };
  document.body.append(el);
  document.body.classList.add("tp-open");
  const range = q(".tp-speed input");
  range.value = tp.speed;
  range.addEventListener("input", () => tpSpeed(Number(range.value)));
  q(".tp-play").addEventListener("click", tpToggle);
  q(".tp-mirror").addEventListener("click", () => { tp.mirror = !tp.mirror; savePref("tpMirror", tp.mirror); tpDraw(); });
  q(".tp-close").addEventListener("click", tpClose);
  el.querySelectorAll("[data-size]").forEach((b) => b.addEventListener("click", () => tpSize(Number(b.dataset.size))));
  // Buttons keep no focus, so the space bar always means play or pause.
  el.addEventListener("click", (e) => { if (tp && e.target.closest("button, input")) el.focus({ preventScroll: true }); });
  q(".tp-text").addEventListener("click", (e) => { // click a line to go there
    const i = [...e.currentTarget.children].indexOf(e.target.closest("p"));
    if (i >= 0) tpGo(i);
  });
  el.addEventListener("wheel", (e) => { e.preventDefault(); tpPush(e.deltaY * (e.deltaMode ? 30 : 1)); }, { passive: false });
  el.addEventListener("pointermove", (e) => { if (e.movementX || e.movementY) tpAwake(); });
  tp.sized = new ResizeObserver(tpLayout);
  tp.sized.observe(el);
  tpSpeed(tp.speed);
  tpDraw();
  el.focus({ preventScroll: true });
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {}); // (can't: then it fills the window)
  if (navigator.wakeLock) { // the screen mustn't go dark while you read
    const mine = tp;
    navigator.wakeLock.request("screen").then((lock) => { if (tp === mine) mine.lock = lock; else lock.release(); }).catch(() => {});
  }
  document.fonts.ready.then(tpLayout);
  tpCount();
}

function tpClose() {
  if (!tp) return;
  const t = tp;
  tp = null;
  cancelAnimationFrame(t.raf);
  clearTimeout(t.idle);
  clearTimeout(t.timer);
  t.sized.disconnect();
  if (t.lock) t.lock.release().catch(() => {});
  if (document.fullscreenElement === t.el) document.exitFullscreen().catch(() => {});
  document.body.classList.remove("tp-open");
  t.el.removeAttribute("id");
  t.el.classList.add("bye"); // fades out
  setTimeout(() => t.el.remove(), 240);
  if (doc) docsText.focus({ preventScroll: true });
}

// 3, 2, 1. The pause button or the space bar stops it, so you can start when you want.
function tpCount() {
  tp.count = 3;
  tpDraw();
  tpAwake();
  const box = tp.q(".tp-count"), mine = tp;
  const step = () => {
    if (tp !== mine || !tp.count) return;
    box.textContent = tp.count;
    box.classList.remove("in");
    void box.offsetWidth;
    box.classList.add("in");
    tp.timer = setTimeout(() => { if (tp !== mine || !tp.count) return; tp.count--; tp.count ? step() : tpPlay(true); }, 900);
  };
  step();
}

function tpPlay(on = !tp.playing) {
  clearTimeout(tp.timer);
  tp.count = 0;
  if (on && tp.y + tp.push >= tp.end) tpPush(-tp.end); // at the end: glides back to the top
  tp.playing = on;
  tpWake();
  tpDraw();
  tpAwake();
}

const tpToggle = () => tpPlay(!tp.playing && !tp.count);

function tpFrame(now) {
  if (!tp) return;
  tp.raf = 0;
  const dt = tp.last ? Math.min(.1, (now - tp.last) / 1000) : 0;
  tp.last = now;
  // A jump (a key, a click, the wheel) isn't done at once: it glides there, also while the text scrolls.
  const step = Math.abs(tp.push) < .5 ? tp.push : tp.push * (1 - Math.exp(-dt * 11));
  tp.push -= step;
  tpMove(tp.y + step + (tp.playing && Math.abs(tp.push) < tp.end / 2 ? tpPace() * dt : 0));
  if (tp.playing && tp.y >= tp.end && !tp.push) return tpPlay(false);
  if (tp.playing || tp.push) tpWake(true);
}
function tpWake(going) {
  if (!going && !tp.raf) tp.last = 0;
  if (!tp.raf) tp.raf = requestAnimationFrame(tpFrame);
}
function tpPush(by) {
  tp.push = Math.max(-tp.y, Math.min(tp.end - tp.y, tp.push + by));
  tpWake();
}
const tpPace = () => tp.end / Math.max(1, tp.words) * tp.speed / 60; // pixels a second

function tpMove(y) {
  tp.y = Math.max(0, Math.min(tp.end, y));
  const mark = tp.el.clientHeight * TP_MARK;
  tp.q(".tp-text").style.transform = `translate3d(0, ${mark - tp.first - tp.y}px, 0)`;
  const at = tpLineAt(tp.first + tp.y);
  if (at !== tp.at) {
    if (tp.spots[tp.at]) tp.spots[tp.at].el.classList.remove("on");
    tp.spots[at].el.classList.add("on");
    tp.at = at;
  }
  tp.q(".tp-progress").style.transform = `scaleX(${tp.end ? tp.y / tp.end : 0})`;
  const s = Math.ceil((tp.end - tp.y) / Math.max(1, tpPace()));
  const left = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} left`;
  if (left !== tp.left) tp.q(".tp-left").textContent = tp.left = left;
}

// The line you're at: the last one that starts above the mark (a small gray one is never it).
function tpLineAt(read) {
  let at = -1;
  tp.spots.forEach((s, i) => { if (!s.note && (at < 0 || s.top - s.lead <= read)) at = i; });
  return at;
}

// Where every line is. Again when the window or the text size changes; you stay on the line you were at.
function tpLayout() {
  if (!tp) return;
  const part = tp.end ? tp.y / tp.end : 0;
  const px = Math.round(TP_SIZES[tp.size] * Math.min(1, Math.max(.45, tp.el.clientWidth / 1300)));
  tp.el.style.setProperty("--tp-size", px + "px");
  tp.spots = [...tp.q(".tp-text").children].map((el) => ({ el, note: el.classList.contains("note"), top: el.offsetTop, h: el.offsetHeight, lead: px * .3 }));
  const said = tp.spots.filter((s) => !s.note), last = said[said.length - 1];
  tp.first = said[0].top + px * .66;                        // the middle of the first line you say
  tp.end = Math.max(1, last.top + last.h - px * .66 - tp.first); // and of the last one
  tpMove(part * tp.end);
}

function tpGo(i) {
  let at = Math.max(0, Math.min(tp.spots.length - 1, i));
  while (tp.spots[at] && tp.spots[at].note) at++;
  if (tp.spots[at]) tpPush(tp.spots[at].top + parseFloat(getComputedStyle(tp.spots[at].el).fontSize) * .66 - tp.first - tp.y - tp.push);
  tpAwake();
}
function tpStep(n) {
  let i = tpLineAt(tp.first + tp.y + tp.push + 1) + n; // (from where a jump on its way will end)
  while (tp.spots[i] && tp.spots[i].note) i += n;
  if (tp.spots[i]) tpGo(i);
}
function tpSpeed(v) {
  tp.speed = Math.max(60, Math.min(300, v));
  savePref("tpSpeed", tp.speed);
  const range = tp.q(".tp-speed input");
  range.value = tp.speed;
  range.style.setProperty("--at", (tp.speed - 60) / 2.4 + "%");
  tp.q(".tp-speed span").textContent = tp.speed + " words/min";
  if (tp.spots.length) tpMove(tp.y);
}
function tpSize(n) {
  tp.size = Math.max(0, Math.min(TP_SIZES.length - 1, tp.size + n));
  savePref("tpSize", tp.size);
  tpLayout();
}

function tpDraw() {
  const b = tp.q(".tp-play"), going = tp.playing || tp.count > 0;
  b.innerHTML = tpIcon(going ? "pause" : "play");
  b.title = b.ariaLabel = going ? "Pause (space)" : "Play (space)";
  tp.q(".tp-count").hidden = !tp.count;
  tp.el.classList.toggle("counting", tp.count > 0);
  tp.el.classList.toggle("mirror", tp.mirror);
  tp.q(".tp-mirror").classList.toggle("on", tp.mirror);
  tp.q(".tp-mirror").setAttribute("aria-pressed", String(tp.mirror));
}

// The controls (and the mouse) hide while you read, and come back when you move the mouse or pause.
function tpAwake() {
  tp.el.classList.remove("quiet");
  clearTimeout(tp.idle);
  tp.idle = setTimeout(() => {
    if (!tp) return;
    if (tp.playing && !tp.q(".tp-bar:hover") && !tp.q(".tp-bar :focus-visible")) tp.el.classList.add("quiet"); else tpAwake();
  }, 2200);
}

// Its keys come before everything else's, and nothing you press here ends up in the document.
addEventListener("keydown", (e) => {
  if (!tp) return;
  if (e.key === "Tab" || e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key)) return e.stopPropagation();
  e.stopPropagation();
  const onButton = e.target.closest && e.target.closest(".tp-bar button, .tp-bar input");
  if (onButton && (e.key === "Enter" || (e.target.tagName === "INPUT" && /^Arrow/.test(e.key)))) return;
  e.preventDefault();
  if (e.key === "Escape") tpClose();
  else if (e.key === " " && !e.repeat) tpToggle();
  else if (e.key === "ArrowUp") { tpSpeed(tp.speed + 5); tpAwake(); }
  else if (e.key === "ArrowDown") { tpSpeed(tp.speed - 5); tpAwake(); }
  else if (e.key === "ArrowLeft" || e.key === "PageUp") tpStep(-1);
  else if (e.key === "ArrowRight" || e.key === "PageDown") tpStep(1);
  else if (e.key === "Home") tpGo(0);
}, true);
// Esc in full screen only leaves full screen (the browser keeps the key for itself): that closes it too.
document.addEventListener("fullscreenchange", () => {
  if (!tp) return;
  if (document.fullscreenElement === tp.el) tp.full = true;
  else if (tp.full) tpClose();
});

$("docPromptButton").innerHTML = docIcon("prompter");
$("docPromptButton").addEventListener("mousedown", (e) => e.preventDefault());
$("docPromptButton").addEventListener("click", tpOpen);
