// (3.13.0) The screenshot editor: opens after you take a screenshot (see snip.py). Crop, arrows, text, blur
// and a highlighter, drawn on top of the picture (undo/redo). Copy, Save and Send to chat use the result.
// Everything is kept in the picture's own pixels, so the result is as sharp as the screenshot.
const $ = (id) => document.getElementById(id);
const COLORS = ["#ff4d4d", "#ffcf3f", "#3ddc84", "#3d9bff", "#ffffff", "#111111"];
const ED = { img: null, at: 0, w: 0, h: 0, ops: [], undone: [], tool: "arrow", color: COLORS[0], size: 2, cur: null, last: null, dirty: false };
const cv = $("cv"), ctx = cv.getContext("2d");

async function post(path, body) {
  try {
    const r = await fetch("/api/snip-" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    return await r.json();
  } catch { return { ok: false, error: "VaultHub isn't answering. Is it still open?" }; }
}
async function postPng(path, blob, headers) {
  try {
    const r = await fetch("/api/snip-" + path, { method: "POST", headers: { "Content-Type": "image/png", ...(headers || {}) }, body: blob });
    return await r.json();
  } catch { return { ok: false, error: "VaultHub isn't answering. Is it still open?" }; }
}

let toastTimer = 0;
function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 1800);
}

// ---- the picture and what's drawn on it

const crop = () => { for (let i = ED.ops.length - 1; i >= 0; i--) if (ED.ops[i].t === "crop") return ED.ops[i]; return { x: 0, y: 0, w: ED.w, h: ED.h }; };
const unit = () => Math.max(2, Math.round(Math.min(ED.w, ED.h) / 260)) * [0, 1, 1.7, 2.6][ED.size];

function arrow(c, o) {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, len = Math.hypot(dx, dy);
  if (len < 2) return;
  const a = Math.atan2(dy, dx), head = Math.min(len * 0.45, o.w * 4.2 + 8);
  c.save();
  c.strokeStyle = c.fillStyle = o.c;
  c.lineWidth = o.w;
  c.lineCap = c.lineJoin = "round";
  c.shadowColor = "rgba(0,0,0,.35)";
  c.shadowBlur = o.w * 1.2;
  c.beginPath();
  c.moveTo(o.x1, o.y1);
  c.lineTo(o.x2 - Math.cos(a) * head * 0.6, o.y2 - Math.sin(a) * head * 0.6);
  c.stroke();
  c.beginPath();
  c.moveTo(o.x2, o.y2);
  c.lineTo(o.x2 - head * Math.cos(a - 0.45), o.y2 - head * Math.sin(a - 0.45));
  c.lineTo(o.x2 - head * Math.cos(a + 0.45), o.y2 - head * Math.sin(a + 0.45));
  c.closePath();
  c.fill();
  c.restore();
}

function blur(c, o) {
  const x = Math.round(Math.min(o.x, o.x + o.w)), y = Math.round(Math.min(o.y, o.y + o.h));
  const w = Math.round(Math.abs(o.w)), h = Math.round(Math.abs(o.h));
  if (w < 2 || h < 2) return;
  // Blocks, not a soft blur: a soft blur can sometimes be undone, blocks can't.
  const cell = Math.max(8, Math.round(Math.min(ED.w, ED.h) / 55));
  const sw = Math.max(1, Math.ceil(w / cell)), sh = Math.max(1, Math.ceil(h / cell));
  const small = blur.c || (blur.c = document.createElement("canvas"));
  small.width = sw; small.height = sh;
  const s = small.getContext("2d");
  s.imageSmoothingEnabled = true;
  s.drawImage(ED.img, x, y, w, h, 0, 0, sw, sh);
  c.save();
  c.imageSmoothingEnabled = false;
  c.beginPath();
  c.roundRect ? c.roundRect(x, y, w, h, Math.min(6, w / 4, h / 4)) : c.rect(x, y, w, h);
  c.clip();
  c.drawImage(small, 0, 0, sw, sh, x, y, sw * cell, sh * cell);
  c.restore();
}

function mark(c, o) {
  if (!o.p.length) return;
  c.save();
  c.globalAlpha = 0.42;
  c.strokeStyle = o.c === "#111111" ? "#777" : o.c;
  c.lineWidth = o.w;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(o.p[0][0], o.p[0][1]);
  for (const [x, y] of o.p.slice(1)) c.lineTo(x, y);
  if (o.p.length === 1) c.lineTo(o.p[0][0] + 0.1, o.p[0][1]);
  c.stroke();
  c.restore();
}

function text(c, o) {
  c.save();
  c.font = `700 ${o.s}px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;
  c.textBaseline = "top";
  c.lineJoin = "round";
  const dark = o.c === "#111111";
  c.lineWidth = Math.max(2, o.s / 7);
  c.strokeStyle = dark ? "rgba(255,255,255,.85)" : "rgba(0,0,0,.75)";
  c.fillStyle = o.c;
  o.text.split("\n").forEach((line, i) => {
    c.strokeText(line, o.x, o.y + i * o.s * 1.2);
    c.fillText(line, o.x, o.y + i * o.s * 1.2);
  });
  c.restore();
}

function pen(c, o) {
  if (!o.p.length) return;
  c.save();
  c.strokeStyle = o.c;
  c.lineWidth = o.w;
  c.lineCap = c.lineJoin = "round";
  c.beginPath();
  c.moveTo(o.p[0][0], o.p[0][1]);
  for (let i = 1; i < o.p.length - 1; i++) {  // (smooth: through the middle of each pair of points)
    const [x, y] = o.p[i], [nx, ny] = o.p[i + 1];
    c.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  const [lx, ly] = o.p[o.p.length - 1];
  c.lineTo(lx + (o.p.length === 1 ? 0.1 : 0), ly);
  c.stroke();
  c.restore();
}

function shape(c, o) {
  const n = norm(o);
  if (n.w < 2 || n.h < 2) return;
  c.save();
  c.strokeStyle = o.c;
  c.lineWidth = o.lw;
  c.lineJoin = "round";
  c.shadowColor = "rgba(0,0,0,.3)";
  c.shadowBlur = o.lw;
  c.beginPath();
  if (o.t === "oval") c.ellipse(n.x + n.w / 2, n.y + n.h / 2, n.w / 2, n.h / 2, 0, 0, Math.PI * 2);
  else if (c.roundRect) c.roundRect(n.x, n.y, n.w, n.h, Math.min(o.lw * 2, n.w / 2, n.h / 2));
  else c.rect(n.x, n.y, n.w, n.h);
  c.stroke();
  c.restore();
}

const DRAW = { arrow, blur, mark, text, pen, rect: shape, oval: shape };

// Draws the picture with everything on it. full: the whole picture (cropping), else just the cropped part.
function paint(c, full) {
  const r = full ? { x: 0, y: 0, w: ED.w, h: ED.h } : crop();
  c.save();
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.translate(-r.x, -r.y);
  c.drawImage(ED.img, 0, 0);
  for (const o of ED.ops) if (DRAW[o.t]) DRAW[o.t](c, o);
  if (ED.cur && DRAW[ED.cur.t]) DRAW[ED.cur.t](c, ED.cur);
  c.restore();
}

function draw() {
  if (!ED.img) return;
  const full = ED.tool === "crop";
  const r = full ? { x: 0, y: 0, w: ED.w, h: ED.h } : crop();
  if (cv.width !== r.w || cv.height !== r.h) { cv.width = r.w; cv.height = r.h; fit(); }
  paint(ctx, full);
  if (full) {  // the part outside the crop is dimmed; the box you're dragging shows bright
    const k = ED.cur && ED.cur.t === "crop" ? norm(ED.cur) : crop();
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.beginPath();
    ctx.rect(0, 0, ED.w, ED.h);
    ctx.rect(k.x, k.y, k.w, k.h);
    ctx.fill("evenodd");
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = Math.max(1.5, ED.w / 900);
    ctx.setLineDash([ctx.lineWidth * 4, ctx.lineWidth * 3]);
    ctx.strokeRect(k.x, k.y, k.w, k.h);
    ctx.restore();
  }
  $("dims").textContent = `${r.w} × ${r.h}`;
  $("undo").disabled = !ED.ops.length;
  $("redo").disabled = !ED.undone.length;
}

function fit() {  // as big as fits, never bigger than the screenshot's own pixels
  const st = $("stage"), mw = st.clientWidth - 56, mh = st.clientHeight - 56;
  if (!cv.width || !cv.height) return;
  const s = Math.min(1 / (devicePixelRatio || 1), mw / cv.width, mh / cv.height);
  cv.style.width = Math.max(1, Math.round(cv.width * s)) + "px";
  cv.style.height = Math.max(1, Math.round(cv.height * s)) + "px";
}
addEventListener("resize", () => { fit(); placeText(); });

const norm = (o) => ({ x: Math.round(Math.min(o.x, o.x + o.w)), y: Math.round(Math.min(o.y, o.y + o.h)), w: Math.round(Math.abs(o.w)), h: Math.round(Math.abs(o.h)) });

function add(o) {
  ED.ops.push(o);
  ED.undone = [];
  ED.dirty = true;
  markChanged();
  draw();
}

// ---- the mouse

function at(e) {
  const b = cv.getBoundingClientRect(), r = ED.tool === "crop" ? { x: 0, y: 0 } : crop();
  const x = (e.clientX - b.left) * (cv.width / b.width) + r.x, y = (e.clientY - b.top) * (cv.height / b.height) + r.y;
  return [Math.max(0, Math.min(ED.w, x)), Math.max(0, Math.min(ED.h, y))];
}

cv.addEventListener("pointerdown", (e) => {
  if (!ED.img || e.button !== 0) return;
  if (!$("txt").hidden) { commitText(); if (ED.tool === "text") return; }
  const [x, y] = at(e);
  if (ED.tool === "text") return startText(x, y);
  cv.setPointerCapture(e.pointerId);
  if (ED.tool === "arrow") ED.cur = { t: "arrow", x1: x, y1: y, x2: x, y2: y, c: ED.color, w: unit() };
  else if (ED.tool === "blur" || ED.tool === "crop") ED.cur = { t: ED.tool, x, y, w: 0, h: 0 };
  else if (ED.tool === "mark") ED.cur = { t: "mark", p: [[x, y]], c: ED.color, w: unit() * 5 };
  else if (ED.tool === "pen") ED.cur = { t: "pen", p: [[x, y]], c: ED.color, w: unit() };
  else if (ED.tool === "rect" || ED.tool === "oval") ED.cur = { t: ED.tool, x, y, w: 0, h: 0, c: ED.color, lw: unit() };
  draw();
});
cv.addEventListener("pointermove", (e) => {
  const o = ED.cur;
  if (!o) return;
  let [x, y] = at(e);
  if (o.t === "arrow") { o.x2 = x; o.y2 = y; }
  else if (o.t === "pen") o.p.push([x, y]);
  else if (o.t === "mark") {
    if (e.shiftKey) { const [x0, y0] = o.p[0]; if (Math.abs(x - x0) > Math.abs(y - y0)) y = y0; else x = x0; o.p = [o.p[0], [x, y]]; }
    else o.p.push([x, y]);
  } else { o.w = x - o.x; o.h = y - o.y; }
  draw();
});
cv.addEventListener("pointerup", () => {
  const o = ED.cur;
  ED.cur = null;
  if (!o) return;
  if (o.t === "arrow" && Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 6) return draw();
  if (o.t === "blur" || o.t === "crop" || o.t === "rect" || o.t === "oval") {
    const n = norm(o);
    if (n.w < 6 || n.h < 6) return draw();
    if (o.t === "crop") { add({ t: "crop", ...n }); return pick("arrow"); }
    if (o.t === "rect" || o.t === "oval") return add({ ...o, ...n });
    return add({ t: "blur", ...n });
  }
  add(o);
});

// ---- text: click, type, Enter (Shift+Enter for a new line)

let textAt = null;
function startText(x, y) {
  textAt = { x, y, s: Math.round(unit() * 6.5 + 6), c: ED.color };
  const t = $("txt");
  t.value = "";
  t.hidden = false;
  t.style.color = ED.color;
  placeText();
  setTimeout(() => t.focus(), 0);
}
function placeText() {
  const t = $("txt");
  if (!textAt || t.hidden) return;
  const b = cv.getBoundingClientRect(), f = $("frame").getBoundingClientRect(), r = crop(), k = b.width / cv.width;
  t.style.left = b.left - f.left + (textAt.x - r.x) * k - 2 + "px";
  t.style.top = b.top - f.top + (textAt.y - r.y) * k - 2 + "px";
  t.style.fontSize = textAt.s * k + "px";
  t.style.width = Math.max(40, (t.value.split("\n").reduce((m, l) => Math.max(m, l.length), 1) + 1) * textAt.s * k * 0.62) + "px";
  t.style.height = t.value.split("\n").length * textAt.s * k * 1.2 + 6 + "px";
}
function commitText() {
  const t = $("txt");
  if (t.hidden) return;
  t.hidden = true;
  const v = t.value.replace(/\s+$/, "");
  if (v && textAt) add({ t: "text", x: textAt.x, y: textAt.y, s: textAt.s, c: textAt.c, text: v });
  textAt = null;
}
$("txt").addEventListener("input", placeText);
$("txt").addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitText(); }
  else if (e.key === "Escape") { $("txt").hidden = true; textAt = null; }
});
$("txt").addEventListener("blur", () => setTimeout(commitText, 0));

// ---- tools, colors, sizes

function pick(tool) {
  commitText();
  ED.tool = tool;
  document.querySelectorAll("#tools button").forEach((b) => b.classList.toggle("on", b.dataset.tool === tool));
  cv.style.cursor = tool === "text" ? "text" : "crosshair";
  savePick();
  draw();
}
$("tools").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) pick(ED.tool === b.dataset.tool && b.dataset.tool === "crop" ? "arrow" : b.dataset.tool); });
for (const c of COLORS) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.c = c;
  b.title = { "#ff4d4d": "Red", "#ffcf3f": "Yellow", "#3ddc84": "Green", "#3d9bff": "Blue", "#ffffff": "White", "#111111": "Black" }[c];
  b.setAttribute("aria-label", b.title);
  b.innerHTML = `<i style="--c:${c}"></i>`;
  $("colors").append(b);
}
function setColor(c) {
  ED.color = c;
  document.querySelectorAll("#colors button").forEach((b) => b.classList.toggle("on", b.dataset.c === c));
  savePick();
}
function setSize(n) {
  ED.size = n;
  document.querySelectorAll("#sizes button").forEach((b) => b.classList.toggle("on", +b.dataset.size === n));
  savePick();
}
$("colors").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setColor(b.dataset.c); });
$("sizes").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setSize(+b.dataset.size); });
function savePick() { try { localStorage.setItem("snipPick", JSON.stringify({ tool: ED.tool === "crop" ? "arrow" : ED.tool, color: ED.color, size: ED.size })); } catch { /* fine */ } }

function undo() { commitText(); if (ED.ops.length) { ED.undone.push(ED.ops.pop()); markChanged(); draw(); } }
function redo() { if (ED.undone.length) { ED.ops.push(ED.undone.pop()); markChanged(); draw(); } }
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);

// ---- Copy, Save, Send to chat

function result() {
  return new Promise((done) => {
    const r = crop(), out = document.createElement("canvas");
    out.width = r.w; out.height = r.h;
    paint(out.getContext("2d"), false);
    out.toBlob(done, "image/png");
  });
}
function markChanged() {
  for (const id of ["copy", "save"]) $(id).classList.remove("done");
  $("copy").querySelector("span").textContent = "Copy";
  $("save").querySelector("span").textContent = "Save";
}
function flash(id, word) {
  const b = $(id);
  b.classList.add("done");
  b.querySelector("span").textContent = word;
}

async function copy() {
  commitText();
  const res = await postPng("copy", await result());
  if (!res.ok) return toast(res.error);
  flash("copy", "Copied");
  toast("Copied. Paste it anywhere.");
}
async function save() {
  commitText();
  const res = await postPng("save", await result());
  if (!res.ok) return toast(res.error);
  flash("save", "Saved");
  ED.last = { ...(ED.last || {}), path: res.path, name: res.name };
  note();
  toast("Saved");
}
$("copy").addEventListener("click", copy);
$("save").addEventListener("click", save);
$("showFile").addEventListener("click", () => post("show-file"));
$("del").addEventListener("click", async () => {
  const res = await post("delete");
  if (!res.ok) return toast(res.error);
  ED.last = { ...(ED.last || {}), path: "", name: "" };
  markChanged();
  note();
  toast("File deleted. It's still copied.");
});

function closePop() { $("chatPop").hidden = true; }
async function openChats() {
  commitText();
  const pop = $("chatPop");
  if (!pop.hidden) return closePop();
  const b = $("send").getBoundingClientRect();
  pop.style.bottom = innerHeight - b.top + 8 + "px";
  pop.style.right = innerWidth - b.right + "px";
  pop.hidden = false;
  $("chatText").value = "";
  const list = $("chatList");
  list.innerHTML = '<p class="pop-empty">Loading your chats...</p>';
  $("chatText").focus();
  const res = await post("chats");
  if (!res.ok || res.loggedOut || !(res.chats || []).length) {
    list.innerHTML = "";
    const p = document.createElement("p");
    p.className = "pop-empty";
    p.textContent = res.loggedOut ? "Log in to VaultHub first (Account, at the bottom of the side bar)." : res.error || "No chats yet.";
    return list.append(p);
  }
  list.replaceChildren(...res.chats.map((c) => {
    const row = document.createElement("button");
    row.type = "button";
    const face = document.createElement("span");
    face.className = "face";
    if (c.pic) face.style.backgroundImage = `url("${c.pic.replace(/"/g, "")}")`;
    else if (!c.key) face.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/></svg>';
    else face.textContent = (c.name || "?").slice(0, 1).toUpperCase();
    const name = document.createElement("span");
    name.textContent = c.key ? c.name : "Everyone";
    const kind = document.createElement("small");
    kind.textContent = !c.key ? "Channel" : c.key.startsWith("g:") ? "Group" : "";
    row.append(face, name, kind);
    row.addEventListener("click", () => send(c));
    return row;
  }));
}
async function send(c) {
  closePop();
  const btn = $("send");
  btn.querySelector("span").textContent = "Sending...";
  const res = await postPng("chat", await result(), { "X-With": encodeURIComponent(c.key || ""), "X-Text": encodeURIComponent($("chatText").value.trim()) });
  btn.querySelector("span").textContent = "Send to chat";
  if (!res.ok) return toast(res.loggedOut ? "Log in to VaultHub first." : res.error);
  toast(`Sent to ${c.key ? c.name : "everyone"}`);
}
$("send").addEventListener("click", openChats);
$("chatText").addEventListener("keydown", (e) => { if (e.key === "Escape") closePop(); });
document.addEventListener("pointerdown", (e) => { if (!$("chatPop").hidden && !e.target.closest("#chatPop, #send")) closePop(); });

// ---- keys

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea")) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey && key === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (e.ctrlKey && key === "y") { e.preventDefault(); redo(); }
  else if (e.ctrlKey && key === "c") { e.preventDefault(); copy(); }
  else if (e.ctrlKey && key === "s") { e.preventDefault(); save(); }
  else if (e.key === "Escape") { if (!$("chatPop").hidden) closePop(); else if (ED.tool === "crop") pick("arrow"); }
  else if (!e.ctrlKey && !e.altKey) {
    const t = { c: "crop", p: "pen", a: "arrow", r: "rect", o: "oval", t: "text", b: "blur", h: "mark" }[key];
    if (t) pick(t);
  }
});

// ---- a new screenshot

function note() {
  const l = ED.last || {};
  const n = $("note");
  n.replaceChildren();
  const b = document.createElement("b");
  b.textContent = "Copied";
  n.append(b, l.name ? ". Saved as " + l.name : ". Paste it anywhere.");
  $("showFile").hidden = !l.name;
  $("del").hidden = !l.name;
}

async function load() {
  const res = await post("last");
  if (!res.ok || !res.last || !res.last.at || res.last.at === ED.at) return;
  const l = res.last;
  if (l.accent) document.documentElement.style.setProperty("--accent", l.accent);
  document.documentElement.dataset.theme = l.theme === "light" ? "light" : "dark";
  const img = new Image();
  img.onload = () => {
    commitText();
    Object.assign(ED, { img, at: l.at, w: img.naturalWidth, h: img.naturalHeight, ops: [], undone: [], cur: null, last: l, dirty: false });
    markChanged();
    note();
    cv.width = 0;
    draw();
    const f = $("frame");
    f.classList.remove("in");
    requestAnimationFrame(() => requestAnimationFrame(() => f.classList.add("in")));
  };
  img.src = "/snip-last.png?" + l.at;
}

try {
  const p = JSON.parse(localStorage.getItem("snipPick") || "{}");
  if (COLORS.includes(p.color)) ED.color = p.color;
  if ([1, 2, 3].includes(p.size)) ED.size = p.size;
  if (["pen", "arrow", "rect", "oval", "text", "blur", "mark"].includes(p.tool)) ED.tool = p.tool;
} catch { /* fine */ }
pick(ED.tool); setColor(ED.color); setSize(ED.size);
if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (e) => { if (e.data === "snip:new") load(); });
}
load();
