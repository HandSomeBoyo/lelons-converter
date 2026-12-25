// (3.2.0) MyVault: your passwords, 2FA codes and notes, locked with a PIN, only on this PC (see myvault.py).
// The page never holds the list's passwords: it asks for one when you press show or copy.

const mvIc = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const MV_I = {
  lock: mvIc('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  plus: mvIc('<path d="M12 5v14M5 12h14"/>'),
  search: mvIc('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
  eye: mvIc('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeoff: mvIc('<path d="M3 3l18 18"/><path d="M10.6 5.6A10 10 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.8 3.6M6.4 6.9A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  copy: mvIc('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>'),
  check: mvIc('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  sliders: mvIc('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  user: mvIc('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>'),
  codes: mvIc('<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8 9.5h2M8 14.5h2M14 9.5h2M14 14.5h2"/>'),
  note: mvIc('<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5"/><path d="M9 12.5h6M9 16h4"/>'),
  back: mvIc('<path d="M15 5l-7 7 7 7"/>'),
  dice: mvIc('<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r=".8" fill="currentColor"/><circle cx="15" cy="15" r=".8" fill="currentColor"/><circle cx="15" cy="9" r=".8" fill="currentColor"/><circle cx="9" cy="15" r=".8" fill="currentColor"/>'),
  shield: mvIc('<path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6z"/><path d="m9 12 2 2 4-4"/>'),
  down: mvIc('<path d="m6 9 6 6 6-6"/>'),
  trash: mvIc('<path d="M5 7h14M10 11v6M14 11v6M6.5 7l1 12.5h9L17.5 7M9.5 7V4.5h5V7"/>'),
  clock: mvIc('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  qr: mvIc('<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M20 14v6h-4M14 18v2"/>'),
  x: mvIc('<path d="M6 6l12 12M18 6 6 18"/>'),
  download: mvIc('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>'),
  phone: mvIc('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>'),
  star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>',
  starO: mvIc('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>', 1.8),
  folder: mvIc('<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>', 1.8),
  dots: mvIc('<circle cx="6" cy="12" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><circle cx="18" cy="12" r=".9" fill="currentColor"/>'),
  sync: mvIc('<path d="M19.5 12a7.5 7.5 0 0 1-13 5.1M4.5 12a7.5 7.5 0 0 1 13-5.1"/><path d="M17.5 3.5v3.4h-3.4M6.5 20.5v-3.4h3.4"/>'),
  // (3.3.0) Bitwarden's shield, on its own blue tile
  bw: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 3H5a1 1 0 0 0-1 1v8c0 5 4.5 8.4 8 9.8 3.5-1.4 8-4.8 8-9.8V4a1 1 0 0 0-1-1Zm-2 9c0 3.3-2.8 5.7-5 6.8V5h5v7Z"/></svg>',
};
// (3.22) The lock on the lock screen: its shackle is its own part, so it can lift open when the PIN is right.
const MV_LOCK2 = mvIc('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path class="mv-shackle" d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><path class="mv-keyhole" d="M12 14.5v2"/>');
const mvEsc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const MV_COLORS = ["#e5484d", "#f76b15", "#e2a300", "#30a46c", "#12a594", "#0090ff", "#3e63dd", "#8e4ec6", "#d6409f", "#5d6370"];

const mv = {
  st: null, open: false, items: [], codes: {}, codesAt: 0, pin: "", pinStep: 0, firstPin: "", busy: false,
  shown: {}, // id -> {value, until}
  sel: "", // (3.22) the item open in the pane on the right
  copied: {}, // id+field -> until
  timer: 0, tick: 0, lastTouch: 0, search: "",
  // (3.3.0) folders, Bitwarden
  folders: [], folder: "all", rev: -1, view: "", job: null, localSetup: false, connecting: false, liveWas: false, form: {},
};

async function mvPost(path, body) {
  try { return await api("/api/mv-" + path, body || {}); } catch { return { ok: false, error: "Couldn't reach VaultHub." }; }
}

// ---- the side bar button: at the very top, its own little group
function mvSideState() {
  const pill = $("mvSideState");
  if (!pill || !mv.st) return;
  const open = !!mv.st.open;
  pill.textContent = !mv.st.mode ? "" : open ? "Open" : "Locked";
  pill.classList.toggle("open", open);
}

function myvaultTabChanged(tab) {
  const was = mv.open;
  mv.open = tab === "myvault";
  if (mv.open && !was) { mvLoad(true); }
  if (!mv.open) mvStopTick();
}

async function mvLoad(fresh) {
  const st = await mvPost("state");
  if (!st.ok) return;
  const changed = !mv.st || mv.st.open !== st.open || mv.st.exists !== st.exists || mv.st.mode !== st.mode
    || !!(mv.st.bw && mv.st.bw.quick) !== !!(st.bw && st.bw.quick);
  const waitChanged = !mv.st || (mv.st.wait || 0) !== (st.wait || 0);
  mv.st = st;
  mvSideState();
  if (!mv.open) return;
  if (mv.view) return;  // (3.3.0) in the middle of connecting Bitwarden: leave that screen alone
  if (st.open) {
    const typing = document.activeElement && document.activeElement.id === "mvSearch";
    if (changed || fresh) await mvRefresh();
    else if (st.rev !== mv.rev && !document.querySelector(".mv-modal") && !typing) await mvRefresh();  // (3.3.0) synced, or a leak found
    else if (!mv.tick) mvStartTick();  // (3.2.4) nothing changed: don't redraw the page (a redraw every 5 s ate clicks)
    else if (st.mode === "bw") mvPillUpdate();
  } else {
    if (changed || fresh) { mv.pin = ""; mv.items = []; mv.shown = {}; }
    const onForm = $("mvMaster") || $("mvBwEmail");
    if (changed || fresh || waitChanged || (!$("mvPad") && !onForm)) mvDraw();
  }
}

async function mvRefresh() {
  const r = await mvPost("items");
  if (!r.ok) { if (/locked/i.test(r.error || "")) return mvLoad(true); return mvToast(r.error); }
  const before = mvRowRects();
  mv.items = r.items; mv.codes = r.codes || {}; mv.codesAt = Date.now();
  mv.folders = r.folders || []; mv.rev = r.rev;
  if (mv.folder !== "all" && mv.folder !== "fav" && !mv.folders.some((f) => f.id === mv.folder)) mv.folder = "all";
  mvDraw();
  mvFlipRows(before);
}

// (3.25) When something is added, starred, moved or deleted, rows glide to their new places instead of jumping.
function mvRowRects() {
  const out = new Map();
  document.querySelectorAll("#myvaultTab .mv-row:not(.gone)").forEach((r) => {
    if (r.closest(".mv-recent")) return;
    out.set(r.dataset.id, { rect: r.getBoundingClientRect(), html: r.outerHTML });
  });
  return out;
}
function mvFlipRows(before) {
  if (!before || !before.size || !window.VHM || VHM.calm()) return;
  const col = document.querySelector("#myvaultTab .mv-listcol");
  if (!col) return;
  const seen = new Set();
  col.querySelectorAll(".mv-group .mv-row:not(.gone)").forEach((row) => {
    const id = row.dataset.id, was = before.get(id);
    seen.add(id);
    const now = row.getBoundingClientRect();
    if (!was) {  // new: it grows in
      row.animate([{ opacity: 0, transform: "scale(.96)", maxHeight: "0px" }, { opacity: 1, transform: "none", maxHeight: "70px" }], { duration: 420, easing: VHM.EASE });
      return;
    }
    const dy = was.rect.top - now.top;
    if (Math.abs(dy) > 1) row.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 440, easing: VHM.EASE });
  });
  // gone: a copy of the row fades out where it was
  const box = col.getBoundingClientRect();
  before.forEach((was, id) => {
    if (seen.has(id) || was.rect.bottom < box.top || was.rect.top > box.bottom) return;
    const tmp = document.createElement("div"); tmp.innerHTML = was.html;
    const ghost = tmp.firstElementChild;
    if (!ghost) return;
    Object.assign(ghost.style, { position: "fixed", left: was.rect.left + "px", top: was.rect.top + "px", width: was.rect.width + "px", height: was.rect.height + "px", margin: 0, zIndex: 5, pointerEvents: "none" });
    ghost.classList.add("mv-ghost");
    document.querySelector("#myvaultTab").appendChild(ghost);
    ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-14px) scale(.97)" }], { duration: 320, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" }).finished.then(() => ghost.remove(), () => ghost.remove());
  });
}

// ---- drawing
function mvDraw() {
  const page = $("myvaultTab");
  if (!page || !mv.st) return;
  if (mv.view) return mvDrawBw(page);
  if ((!mv.st.mode && !mv.localSetup) || (mv.connecting && mv.st.mode === "local")) { mv.view = "connect"; return mvDrawBw(page); }
  if (mv.st.mode === "bw" && !mv.st.open) return mv.st.bw && mv.st.bw.quick ? mvDrawLock(page, "quick") : mvDrawMaster(page);
  if (!mv.st.exists) return mvDrawLock(page, "setup");
  if (!mv.st.open) return mvDrawLock(page, "locked");
  mvDrawList(page);
  mvStartTick();
}

function mvDots(n, cls = "") {
  return `<div class="mv-dots ${cls}" id="mvDots">${Array.from({ length: 6 }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</div>`;
}

function mvDrawLock(page, kind) {
  const setup = kind === "setup";
  const wait = mv.st.wait || 0;
  const head = setup
    ? (mv.pinStep === 0
      ? `<div class="mv-steps"><i class="on"></i><i></i></div><div class="mv-lock-ic">${MV_I.shield}</div><h2>Pick a PIN for MyVault</h2><p>6 numbers. You type it each time you open MyVault.</p>`
      : `<div class="mv-steps"><i class="on"></i><i class="on"></i></div><div class="mv-lock-ic">${MV_I.shield}</div><h2>Type it once more</h2><p>Just to be sure you got it right.</p>`)
    : `<div class="mv-lock-ic">${MV_LOCK2}</div><h2>MyVault is locked</h2><p>Type your ${kind === "quick" ? "quick " : ""}PIN to open it.</p>`;
  const hint = setup
    ? `<div class="mv-hint">Everything stays on this PC, locked with your PIN. Nothing is uploaded.<br><button type="button" class="link-button" id="mvRestore">Bring in a backup instead</button>${mv.st.mode ? "" : ` · <button type="button" class="link-button" id="mvUseBw">Use Bitwarden</button>`}</div>`
    : `<div class="mv-hint ${mv.lockError ? "bad" : ""}" id="mvHint">${mvEsc(mv.lockError || (wait ? `Too many wrong tries. Wait ${wait} seconds.` : "You can also just type on your keyboard."))}</div>`;
  const enter = !page.querySelector(".mv-lock");  // (3.22) rises in only when it first shows, not after a wrong PIN
  const shut = mv.justLocked; mv.justLocked = false;
  page.innerHTML = `<div class="mv-lock${enter ? " enter" : ""}${shut ? " shut" : ""}"><div class="mv-lock-box">${head}${mvDots(mv.pin.length, mv.lockError ? "bad" : "")}
    <div class="mv-pad" id="mvPad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join("")}
      <button type="button" class="ghost" data-act="${setup ? (mv.pinStep ? "back" : "") : kind === "quick" ? "" : "forgot"}">${setup ? (mv.pinStep ? "Back" : "") : kind === "quick" ? "" : "Forgot?"}</button>
      <button type="button" data-n="0">0</button><button type="button" class="ghost" data-act="del" title="Delete">${MV_I.back}</button></div>
    ${kind === "quick" ? `<button type="button" class="mv-usemaster" id="mvUseMaster">Use my master password instead</button>` : ""}${hint}</div></div>`;
  page.querySelectorAll("#mvPad button").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.n != null) mvPinKey(b.dataset.n);
    else if (b.dataset.act === "del") mvPinKey("Backspace");
    else if (b.dataset.act === "back") { mv.pinStep = 0; mv.pin = ""; mv.firstPin = ""; mvDraw(); }
    else if (b.dataset.act === "forgot") mvForgot();
  }));
  if ($("mvUseMaster")) $("mvUseMaster").addEventListener("click", () => mvDrawMaster(page));
  const r = $("mvRestore");
  if (r) r.addEventListener("click", mvRestoreDialog);
  if ($("mvUseBw")) $("mvUseBw").addEventListener("click", () => { mv.localSetup = false; mv.pin = ""; mv.pinStep = 0; mvDraw(); });
}

function mvPinKey(k) {
  if (mv.busy || !mv.st || mv.st.open || !$("mvPad")) return;
  if (k === "Backspace") mv.pin = mv.pin.slice(0, -1);
  else if (/^\d$/.test(k) && mv.pin.length < 6) mv.pin += k;
  else return;
  mv.lockError = "";
  const dots = $("mvDots");
  if (dots) {
    dots.classList.remove("bad");
    dots.querySelectorAll("i").forEach((d, i) => d.classList.toggle("on", i < mv.pin.length));
    const last = dots.querySelectorAll("i")[mv.pin.length - 1];
    if (last && k !== "Backspace") { last.classList.remove("pop"); void last.offsetWidth; last.classList.add("pop"); }
  }
  const pad = $("mvPad");
  if (pad && /^\d$/.test(k)) { const b = pad.querySelector(`[data-n="${k}"]`); if (b) { b.classList.add("press"); setTimeout(() => b.classList.remove("press"), 120); } }
  const hint = $("mvHint");
  if (hint) { hint.classList.remove("bad"); hint.textContent = "You can also just type on your keyboard."; }
  if (mv.pin.length === 6) setTimeout(mvPinDone, 120);
}

async function mvPinDone() {
  const pin = mv.pin;
  if (pin.length !== 6) return;
  if (!mv.st.exists) {
    if (mv.pinStep === 0) { mv.firstPin = pin; mv.pin = ""; mv.pinStep = 1; return mvDraw(); }
    if (pin !== mv.firstPin) { mv.pinStep = 0; mv.firstPin = ""; mv.pin = ""; mvDraw(); return mvShake("Those didn't match. Pick your PIN again."); }
    mv.busy = true;
    const r = await mvPost("setup", { pin });
    mv.busy = false; mv.pin = ""; mv.pinStep = 0; mv.firstPin = "";
    if (!r.ok) return mvToast(r.error);
    mv.st = r; mvSideState();
    mvToast("MyVault is ready. Press Add to save your first password.");
    return mvRefresh();
  }
  mv.busy = true;
  const quick = mv.st.mode === "bw";
  const r = await mvPost(quick ? "bw-pin-unlock" : "unlock", { pin });
  mv.busy = false; mv.pin = "";
  if (!r.ok) {
    const st = await mvPost("state");
    if (st.ok) mv.st = st;
    if (quick && !(st.bw && st.bw.quick)) { mvDraw(); return mvToast(r.error); }
    mv.lockError = r.error;
    mvDrawLock($("myvaultTab"), quick ? "quick" : "locked");
    return mvShake(r.error, true);
  }
  mv.lockError = ""; mv.st = r; mvSideState();
  await mvUnlockAnim();
  await mvRefresh();
}

// (3.22) The right PIN: the dots fill in, the shackle lifts, then the lock screen steps back (about half a second).
function mvUnlockAnim() {
  const lock = document.querySelector("#myvaultTab .mv-lock");
  if (!lock || (window.VHM && VHM.calm())) return Promise.resolve();
  lock.classList.add("opening");
  return new Promise((res) => setTimeout(res, 560));
}

function mvShake(text, keepDots) {
  const dots = $("mvDots");
  if (dots) {
    if (keepDots) dots.querySelectorAll("i").forEach((d) => d.classList.add("on"));
    dots.classList.add("bad"); dots.classList.remove("shake"); void dots.offsetWidth; dots.classList.add("shake");
    setTimeout(() => { if (!mv.pin) dots.querySelectorAll("i").forEach((d) => d.classList.remove("on")); }, 650);
  }
  const hint = $("mvHint");
  if (hint) { hint.textContent = text; hint.classList.add("bad"); } else if (text) mvToast(text);
}

document.addEventListener("keydown", (e) => {
  if (!mv.open || !mv.st || mv.st.open || document.querySelector(".mv-modal")) return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
  if (/^\d$/.test(e.key) || e.key === "Backspace") { e.preventDefault(); mvPinKey(e.key); }
});

function mvIconHtml(i, cls = "") {
  if (i.icon) return `<div class="mv-ic img ${cls}"><img src="${mvEsc(i.icon)}" alt=""></div>`;
  if (i.kind === "codes") return `<div class="mv-ic ${cls}" style="background:#f76b15">${MV_I.codes}</div>`;
  if (i.kind === "note") return `<div class="mv-ic ${cls}" style="background:#0090ff">${MV_I.note}</div>`;
  const name = i.name || i.site || "?";
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<div class="mv-ic ${cls}" style="background:${MV_COLORS[h % MV_COLORS.length]}">${mvEsc(name.trim()[0] || "?").toUpperCase()}</div>`;
}

function mvRing(frac) {
  const c = 47.1;
  return `<svg class="mv-ring" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5" class="bg"/><circle cx="10" cy="10" r="7.5" class="fg" stroke-dasharray="${(c * frac).toFixed(1)} ${c}" transform="rotate(-90 10 10)"/></svg>`;
}

function mvCode(id) {
  const c = mv.codes[id];
  if (!c) return null;
  const left = Math.max(0, c.left - (Date.now() - mv.codesAt) / 1000);
  return { code: c.code, left, period: c.period };
}

function mvDigits(code) { return [...mvFmtCode(code)].map((d) => d === " " ? '<i class="sp"></i>' : `<i>${d}</i>`).join(""); }
// (3.25) A new code: each number that changed rolls in, one after the other.
function mvRoll(b, was) {
  if (!b || !was || !window.VHM || VHM.calm()) return;
  const old = mvFmtCode(was);
  b.querySelectorAll("i").forEach((el, n) => {
    if (el.classList.contains("sp") || el.textContent === old[n]) return;
    el.animate([{ opacity: 0, transform: "translateY(-70%)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: n * 35, easing: VHM.EASE, fill: "backwards" });
  });
}
function mvFmtCode(code) { return code.length === 6 ? code.slice(0, 3) + " " + code.slice(3) : code; }

// (3.25) A name with the searched letters softly marked.
function mvMark(text, q) {
  const t = String(text || "");
  const at = q ? t.toLowerCase().indexOf(q) : -1;
  if (at < 0) return mvEsc(t);
  return mvEsc(t.slice(0, at)) + "<mark>" + mvEsc(t.slice(at, at + q.length)) + "</mark>" + mvEsc(t.slice(at + q.length));
}

function mvRow(i) {
  const tags = (i.tags || []).slice(0, 1).map((t) => `<i class="mv-tag ${t === "reused" ? "" : "red"}">${{ weak: "Weak", reused: "Used twice", leaked: "Leaked" }[t] || t}</i>`).join("");
  const folder = mv.folder === "all" && i.folder ? (mv.folders.find((f) => f.id === i.folder) || {}).name : "";
  const sub = (i.kind === "codes" ? `${i.count} code${i.count === 1 ? "" : "s"}` : i.kind === "note" ? "Note" : (i.user || i.site || "")) + (folder ? ` · ${folder}` : "");
  const field = i.kind === "account" ? "password" : "text";
  const copiedPw = mv.copied[i.id + field] > Date.now();
  const copiedUser = mv.copied[i.id + "user"] > Date.now();
  const code = i.otp ? mvCode(i.id) : null;
  const canShow = i.kind !== "account" || i.hasPass;
  // (3.25) after a copy, a thin line runs along the bottom of the row until the clipboard is cleared
  const clr = mv.clearing && mv.clearing.id === i.id && mv.clearing.until > Date.now() ? mv.clearing : null;
  const bar = clr ? `<i class="mv-clr" style="animation-duration:${clr.dur}ms;animation-delay:-${Date.now() - clr.at}ms"></i>` : "";
  return `<div class="mv-row" data-id="${i.id}">
    ${mvIconHtml(i)}
    <div class="mv-txt"><b><span class="mv-nm">${mvEsc(i.name)}</span>${i.fav ? `<i class="mv-star">${MV_I.star}</i>` : ""}${tags}</b><span>${mvEsc(sub)}</span></div>
    ${code ? `<button type="button" class="mv-otp ${mv.copied[i.id + "otp"] > Date.now() ? "done" : ""}" data-act="otp" title="Copy 2FA code">${mvRing(code.left / code.period)}<b>${mvDigits(code.code)}</b></button>` : ""}
    <div class="mv-btns">
      ${i.kind === "account" && i.user ? `<button type="button" data-act="user" class="${copiedUser ? "done" : ""}" title="Copy username">${copiedUser ? MV_I.check : MV_I.user}</button>` : ""}
      ${canShow ? `<button type="button" data-act="copy" class="${copiedPw ? "done" : ""}" title="${i.kind === "account" ? "Copy password" : "Copy"}">${copiedPw ? MV_I.check : MV_I.copy}</button>`
        : `<button type="button" data-act="edit" class="wide add-pw">${MV_I.plus}Add password</button>`}
    </div>${bar}</div>`;
}

function mvDrawList(page) {
  if (!page) return;
  const inChip = (i) => mv.folder === "all" || (mv.folder === "fav" ? i.fav : i.folder === mv.folder);
  const list = mv.items.filter(inChip);  // (3.25) search hides rows instead of redrawing (mvApplySearch)
  const favs = mv.folder === "all" ? list.filter((i) => i.fav) : [];
  const rest = list.filter((i) => !favs.includes(i));
  const acc = rest.filter((i) => i.kind === "account"), other = rest.filter((i) => i.kind !== "account");
  const bad = mv.items.filter((i) => (i.tags || []).length).length;
  const leaked = mv.items.some((i) => (i.tags || []).includes("leaked"));
  const p = mv.st.prefs || {};
  const bw = mv.st.mode === "bw";
  const keepSearch = document.activeElement && document.activeElement.id === "mvSearch";
  const old = bw && mv.st.oldVault ? `<div class="mv-health blue"><div class="mv-health-ic bw">${MV_I.bw}</div><div><b>Your old MyVault is still on this PC</b><span>Move what's in it into Bitwarden</span></div><button type="button" id="mvMoveBtn">Move it</button></div>` : "";
  const fold = (id, label, n, icon) => `<button type="button" class="mv-chip ${mv.folder === id ? "on" : ""}" data-f="${mvEsc(id)}">${icon}<span class="mv-fname">${mvEsc(label)}</span><small>${n}</small>${id !== "all" && id !== "fav" ? `<span class="mv-chip-more" data-more="1" title="Rename or remove">${MV_I.dots}</span>` : ""}</button>`;
  const favN = mv.items.filter((i) => i.fav).length;
  const folders = `<nav class="mv-folders" id="mvChips" aria-label="Folders"><small>Folders</small><i class="mv-fpill" aria-hidden="true"></i>
    ${fold("all", "All", mv.items.length, MV_I.codes)}${fold("fav", "Favorites", favN, MV_I.starO)}${mv.folders.map((f) => fold(f.id, f.name, f.count, MV_I.folder)).join("")}
    <button type="button" class="mv-chip add" id="mvNewFolder">${MV_I.plus}<span class="mv-fname">New folder</span></button>
    ${bad ? `<button type="button" class="mv-chip look ${leaked ? "red" : ""}" id="mvLookBtn">${MV_I.shield}<span class="mv-fname">Needs a look</span><small>${bad}</small></button>` : ""}</nav>`;
  const label = mv.folder === "all" ? "" : mv.folder === "fav" ? "Favorites" : (mv.folders.find((f) => f.id === mv.folder) || {}).name || "";
  const group = (title, rows) => rows.length ? `<div class="mv-sec"><div class="mv-label">${mvEsc(title)}</div><div class="mv-group">${rows.map(mvRow).join("")}</div></div>` : "";
  const fromLock = !!page.querySelector(".mv-lock");  // (3.22) just unlocked: the list rises in
  const pillFrom = mv.pillFrom; mv.pillFrom = null;
  const body = mv.folder !== "all" ? group(label, [...acc, ...other])
    : favs.length ? group("Favorites", favs) + group("Everything else", [...acc, ...other])
      : group("Accounts", acc) + group("Codes & notes", other);
  const empty = !mv.items.length;
  const recent = mv.folder === "all" ? mvRecent() : [];
  const recentHtml = recent.length ? `<div class="mv-sec mv-recent"><div class="mv-label">Used a lot</div><div class="mv-cards">${recent.map((i) => {
    const code = i.otp ? mvCode(i.id) : null;
    const done = (f) => mv.copied[i.id + f] > Date.now();
    return `<div class="mv-card mv-row" data-id="${i.id}">${mvIconHtml(i)}<b class="mv-card-nm">${mvEsc(i.name)}</b>
      <div class="mv-card-btns"><button type="button" data-act="copy" class="${done("password") ? "done" : ""}" title="Copy password">${done("password") ? MV_I.check : MV_I.copy}</button>${code ? `<button type="button" data-act="otp" class="${done("otp") ? "done" : ""}" title="Copy 2FA code">${done("otp") ? MV_I.check : MV_I.clock}</button>` : ""}</div></div>`;
  }).join("")}</div></div>` : "";
  const status = `<div class="mv-status">${bw ? `<span class="mv-bwpill" id="mvPill">${mvPillHtml()}</span>` : `<span class="mv-bwpill local">${MV_I.lock}<span>Only on this PC</span></span>`}
    ${bad ? `<button type="button" class="mv-look ${leaked ? "red" : ""}" id="mvHealthBtn">${MV_I.shield}${bad} need${bad === 1 ? "s" : ""} a look</button>` : ""}</div>`;
  page.innerHTML = `<div class="mv-top"><h1 class="headline">Your passwords.</h1>${status}</div>
    <div class="mv-bar">${empty ? "<span></span>" : `<label class="mv-search">${MV_I.search}<input id="mvSearch" placeholder="Find an account…" value="${mvEsc(mv.search)}" autocomplete="off" spellcheck="false"><kbd>/</kbd></label>`}
      <button type="button" class="mv-icon-btn" id="mvSetBtn" title="MyVault settings">${MV_I.sliders}</button><button type="button" class="mv-icon-btn" id="mvLockBtn" title="Lock now">${MV_I.lock}</button><button type="button" class="convert" id="mvAddBtn">${MV_I.plus}Add</button></div>
    ${old}
    ${empty ? `<div class="mv-empty"><div class="mv-lock-ic">${MV_I.shield}</div><h2>Nothing saved yet</h2><p>Add your first account, or bring your 2FA codes over from Google Authenticator.</p>
      <div class="mv-empty-acts"><button type="button" class="convert" id="mvAddFirst">${MV_I.plus}Add an account</button><button type="button" class="ghost-button" id="mvImportFirst">${MV_I.phone}Import from Google Authenticator</button></div></div>` : `
    <div class="mv-shell" id="mvShell">${folders}<div class="mv-listcol">${recentHtml}${body}
    <p class="mv-none" id="mvNone" hidden></p></div>
    <aside class="mv-detail" id="mvDetail" aria-live="polite"></aside></div>
    <div class="mv-foot">${MV_I.clock}${mv.items.length} saved${bw ? " in Bitwarden" : ", only on this PC"}${bw && mv.st.bw.hidden ? ` (+${mv.st.bw.hidden} card${mv.st.bw.hidden === 1 ? "" : "s"} or ID${mv.st.bw.hidden === 1 ? "" : "s"})` : ""} · locks by itself after ${p.lockAfter || 5} minute${p.lockAfter === 1 ? "" : "s"} away · <kbd>Ctrl</kbd>+<kbd>C</kbd> copies the open one's password<span style="flex:1"></span><button type="button" class="link-button" id="mvImportBtn">Import 2FA codes</button></div>`}`;
  const s = $("mvSearch");
  if (s) {
    s.addEventListener("input", () => { mv.search = s.value; mvApplySearch(true); });
    s.addEventListener("keydown", (e) => { if (e.key === "Escape" && s.value) { e.stopPropagation(); s.value = ""; mv.search = ""; mvApplySearch(true); } });
    if (keepSearch) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  }
  $("mvAddBtn").addEventListener("click", () => mvEdit(null));
  $("mvLockBtn").addEventListener("click", mvLockNow);
  $("mvSetBtn").addEventListener("click", mvSettings);
  if ($("mvHealthBtn")) $("mvHealthBtn").addEventListener("click", mvHealth);
  if ($("mvLookBtn")) $("mvLookBtn").addEventListener("click", mvHealth);
  if ($("mvMoveBtn")) $("mvMoveBtn").addEventListener("click", mvMove);
  mvPillBind();
  if ($("mvNewFolder")) $("mvNewFolder").addEventListener("click", () => mvFolderDialog(null));
  page.querySelectorAll(".mv-chip[data-f]").forEach((c) => c.addEventListener("click", (e) => {
    if (e.target.closest("[data-more]")) return mvFolderDialog(mv.folders.find((f) => f.id === c.dataset.f));
    if (mv.folder === c.dataset.f) return;
    const on = page.querySelector(".mv-chip.on[data-f]");
    if (on) mv.pillFrom = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    mv.folder = c.dataset.f; mvDrawList(page);
    if (window.VHM) VHM.stagger(page.querySelectorAll(".mv-label, .mv-row:not(.gone)"), { y: 6, step: 18, dur: 380, max: 12 });
  }));
  if ($("mvAddFirst")) $("mvAddFirst").addEventListener("click", () => mvEdit(null));
  if ($("mvImportFirst")) $("mvImportFirst").addEventListener("click", () => mvImport());
  if ($("mvImportBtn")) $("mvImportBtn").addEventListener("click", () => mvImport());
  mvFolderPill(pillFrom);
  const codesWas = mv.rowCodes || {}; mv.rowCodes = {};
  page.querySelectorAll(".mv-listcol .mv-row[data-id]").forEach((row) => {
    const c = mvCode(row.dataset.id);
    if (!c) return;
    if (!row.closest(".mv-recent")) mv.rowCodes[row.dataset.id] = c.code;
    if (codesWas[row.dataset.id] && codesWas[row.dataset.id] !== c.code) mvRoll(row.querySelector(".mv-otp b"), codesWas[row.dataset.id]);
  });
  mvApplySearch(false);
  page.querySelectorAll(".mv-group .mv-row").forEach((r) => r.classList.toggle("sel", r.dataset.id === mv.sel));
  mvDrawDetail(false);
  if (window.VHM && fromLock) VHM.stagger(page.querySelectorAll(".mv-top, .mv-bar, .mv-empty, .mv-folders .mv-chip, .mv-label, .mv-row, .mv-detail"), { y: 12, step: 24, max: 16 });
  page.querySelectorAll(".mv-row").forEach((row) => row.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) mvEdit(row.dataset.id); }));
  page.querySelectorAll(".mv-row").forEach((row) => row.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    const id = row.dataset.id;
    if (!b) return mvSelect(id, true);
    const act = b.dataset.act;
    if (act === "copy") mvCopy(id, mv.items.find((i) => i.id === id).kind === "account" ? "password" : "text");
    else if (act === "user") mvCopy(id, "user");
    else if (act === "otp") mvCopy(id, "otp");
    else if (act === "edit") mvEdit(id);
  }));
}

// (3.25) The white pill behind the open folder slides from the last one.
function mvFolderPill(from) {
  const nav = $("mvChips"), pill = nav && nav.querySelector(".mv-fpill"), on = nav && nav.querySelector(".mv-chip.on[data-f]");
  if (!pill) return;
  if (!on) { pill.hidden = true; return; }
  pill.hidden = false;
  Object.assign(pill.style, { width: on.offsetWidth + "px", height: on.offsetHeight + "px", transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)` });
  if (from && window.VHM && !VHM.calm()) {
    pill.animate([{ transform: `translate(${from.x}px, ${from.y}px)`, width: from.w + "px", height: from.h + "px" },
      { transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)`, width: on.offsetWidth + "px", height: on.offsetHeight + "px" }],
    { duration: 340, easing: "cubic-bezier(.22, 1, .36, 1)" });
  }
}

// (3.25) Typing in the search box: rows that don't match fold away, the matching letters get a soft mark.
function mvApplySearch(anim) {
  const page = $("myvaultTab");
  if (!page) return;
  const q = mv.search.trim().toLowerCase();
  const calm = !anim || !window.VHM || VHM.calm();
  let shown = 0;
  const rc = page.querySelector(".mv-recent");
  if (rc) rc.classList.toggle("gone", !!q);
  page.querySelectorAll(".mv-group .mv-row").forEach((row) => {
    const i = mv.items.find((x) => x.id === row.dataset.id);
    if (!i) return;
    const hit = !q || [i.name, i.user, i.site].some((t) => (t || "").toLowerCase().includes(q));
    const nm = row.querySelector(".mv-nm");
    if (nm) nm.innerHTML = mvMark(i.name, q);
    if (hit) shown++;
    if (row.classList.contains("gone") === !hit) return;
    row.classList.toggle("gone", !hit);
    row.classList.toggle("fold", !calm);
  });
  page.querySelectorAll(".mv-sec:not(.mv-recent)").forEach((sec) => sec.classList.toggle("gone", !sec.querySelector(".mv-row:not(.gone)")));
  const none = $("mvNone");
  if (none) {
    none.hidden = shown > 0;
    none.textContent = q ? `Nothing matches "${mv.search.trim()}".` : mv.folder === "fav" ? "No favorites yet. Open one and press the star." : "Nothing in this folder yet. Open something and pick this folder.";
  }
  // the open one stays open while it's still in the list, or the first one that matches takes over
  const vis = [...page.querySelectorAll(".mv-group .mv-row:not(.gone)")];
  if (vis.length && !vis.some((r) => r.dataset.id === mv.sel)) {
    if (anim) mvSelect(vis[0].dataset.id); else mv.sel = vis[0].dataset.id;
  }
}

// ---- (3.22) the pane on the right: one item, big and calm
const MV_RING_C = 125.7; // 2 * pi * 20

function mvDetailHtml(i) {
  if (!i) return `<div class="mv-d-none"><div class="mv-lock-ic">${MV_I.lock}</div><b>Pick something on the left</b><span>Its username, password and 2FA code show here.</span></div>`;
  const shown = mv.shown[i.id];
  const field = i.kind === "account" ? "password" : "text";
  const done = (f) => mv.copied[i.id + f] > Date.now();
  const copy = (f, act) => `<button type="button" class="mv-d-btn copy ${done(f) ? "done" : ""}" data-act="${act}">${done(f) ? MV_I.check + "Copied" : MV_I.copy + "Copy"}</button>`;
  const code = i.otp ? mvCode(i.id) : null;
  const canShow = i.kind !== "account" || i.hasPass;
  const folder = i.folder ? (mv.folders.find((f) => f.id === i.folder) || {}).name : "";
  const sub = i.kind === "codes" ? `${i.count} backup code${i.count === 1 ? "" : "s"}` : i.kind === "note" ? "Note" : i.site || "";
  const warn = { weak: "This password is weak. A longer one is much safer.", reused: "You use this password on another site too.", leaked: "This password showed up in a leak. Change it soon." };
  const tag = (i.tags || []).find((t) => warn[t]);
  const what = i.kind === "account" ? "Password" : i.kind === "codes" ? "Backup codes" : "Note";
  const left = shown ? Math.max(0, Math.ceil((shown.until - Date.now()) / 1000)) : 0;
  return `<div class="mv-d-head"><button type="button" class="mv-d-close" data-act="close" title="Back to the list">${MV_I.back}</button>${mvIconHtml(i, "big")}<div class="mv-d-name"><b>${mvEsc(i.name)}</b><span>${mvEsc(sub)}</span></div>${i.fav ? `<i class="mv-star">${MV_I.star}</i>` : ""}</div>
    ${tag ? `<div class="mv-d-warn ${tag === "reused" ? "" : "red"}">${MV_I.shield}<span>${warn[tag]}</span><button type="button" data-act="health">Fix</button></div>` : ""}
    <div class="mv-d-card">
      ${i.kind === "account" && i.user ? `<div class="mv-d-field"><label>Username</label><div class="mv-d-row"><span class="v">${mvEsc(i.user)}</span>${copy("user", "user")}</div></div>` : ""}
      ${canShow ? `<div class="mv-d-field"><label>${what}${shown ? `<em class="mv-timer">Hides in ${left}s</em>` : ""}</label><div class="mv-d-row"><span class="v mono ${shown ? "shown" : "hid"}">${shown ? mvEsc(shown.value) : "•".repeat(10)}</span>
        <button type="button" class="mv-d-btn icon" data-act="show" title="Hold to peek, click to show">${shown ? MV_I.eyeoff : MV_I.eye}</button>${copy(field, "copy")}</div></div>`
        : `<div class="mv-d-field"><label>Password</label><div class="mv-d-row"><span class="v muted">No password saved</span><button type="button" class="mv-d-btn" data-act="edit">${MV_I.plus}Add</button></div></div>`}
      ${code ? `<button type="button" class="mv-d-otp ${done("otp") ? "done" : ""}" data-act="otp" title="Copy 2FA code">
        <span class="mv-d-ring"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" class="bg"/><circle cx="24" cy="24" r="20" class="fg" stroke-dasharray="${(MV_RING_C * code.left / code.period).toFixed(1)} ${MV_RING_C}" transform="rotate(-90 24 24)"/></svg><i>${Math.ceil(code.left)}</i></span>
        <span class="mv-d-code"><label>2FA code</label><b>${mvDigits(code.code)}</b></span><span class="mv-d-otp-copy">${done("otp") ? MV_I.check : MV_I.copy}</span></button>` : ""}
    </div>
    <div class="mv-d-foot"><span>${folder ? `<span>${MV_I.folder}${mvEsc(folder)}</span>` : ""}${i.changed ? `<span>${MV_I.clock}Changed ${mvAgo(i.changed)}</span>` : ""}</span><button type="button" class="mv-d-btn" data-act="edit">Edit</button></div>`;
}

function mvDrawDetail(anim, fromRow) {
  const d = $("mvDetail");
  if (!d) return;
  const i = mv.items.find((x) => x.id === mv.sel);
  const c = i && i.otp ? mvCode(i.id) : null;
  const codeWas = mv.dFor === mv.sel ? mv.dCode : "";
  d.innerHTML = mvDetailHtml(i);
  mv.dFor = mv.sel; mv.dCode = c ? c.code : "";
  const calm = !window.VHM || VHM.calm();
  if (anim && !calm) {
    // (3.25) the row's logo glides over into the pane while the rest fades in
    const ic = d.querySelector(".mv-d-head .mv-ic"), src = fromRow && fromRow.querySelector(".mv-ic");
    if (ic && src) {
      const a = src.getBoundingClientRect(), b = ic.getBoundingClientRect();
      if (a.width && b.width) ic.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})`, transformOrigin: "0 0" },
        { transform: "none", transformOrigin: "0 0" }], { duration: 420, easing: VHM.EASE });
    }
    [...d.children].forEach((el, n) => el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
      { duration: 340, delay: 40 + n * 40, easing: VHM.EASE, fill: "backwards" }));
  } else if (!calm && codeWas && c && codeWas !== c.code) {  // (3.25) a new 2FA code: each changed number rolls in, one after the other
    mvRoll(d.querySelector(".mv-d-code b"), codeWas);
  }
  d.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || !i) return;
    const act = b.dataset.act;
    if (act === "show") { if (e.detail === 0 || !mv.peekHeld) mvShow(i.id); mv.peekHeld = false; }  // a held press already peeked
    else if (act === "copy") mvCopy(i.id, i.kind === "account" ? "password" : "text");
    else if (act === "user") mvCopy(i.id, "user");
    else if (act === "otp") mvCopy(i.id, "otp");
    else if (act === "edit") mvEdit(i.id);
    else if (act === "health") mvHealth();
    else if (act === "close") { const sh = $("mvShell"); if (sh) sh.classList.remove("peek"); }
  };
  d.onpointerdown = (e) => {
    const b = e.target.closest('[data-act="show"]');
    if (!b || !i || e.button !== 0 || mv.shown[i.id]) return;
    mv.peek = { id: i.id, t0: Date.now() }; mv.peekHeld = false; mv.peekLate = "";
    mvShow(i.id);
  };
}

// (3.25) Hold the eye to peek: let go after a moment and the password hides again. A quick click keeps it shown for a bit.
document.addEventListener("pointerup", () => {
  const pk = mv.peek;
  if (!pk) return;
  mv.peek = null;
  if (Date.now() - pk.t0 < 320) return;
  mv.peekHeld = true;
  setTimeout(() => { mv.peekHeld = false; }, 400);
  if (mv.shown[pk.id]) { delete mv.shown[pk.id]; mvDrawList($("myvaultTab")); } else mv.peekLate = pk.id;  // still on its way: hide it when it comes
});

// (3.25) "Used a lot": the 3 things you copy most, as cards over the list. Counts stay in this window's storage
// (only ids, never names or passwords) and fade over time, so what you use now wins.
function mvUseMap() { try { return JSON.parse(localStorage.getItem("mvUse") || "{}") || {}; } catch { return {}; } }
function mvUsed(id) {
  const m = mvUseMap(), now = Date.now(), u = m[id] || { n: 0, t: now };
  u.n = u.n * Math.pow(0.5, (now - u.t) / (14 * 864e5)) + 1; u.t = now; m[id] = u;
  const keep = Object.entries(m).sort((a, b) => b[1].n - a[1].n).slice(0, 40);
  try { localStorage.setItem("mvUse", JSON.stringify(Object.fromEntries(keep))); } catch { /* storage full or off */ }
}
function mvRecent() {
  if (mv.items.length < 6) return [];
  const m = mvUseMap(), now = Date.now();
  return mv.items.map((i) => ({ i, s: m[i.id] ? m[i.id].n * Math.pow(0.5, (now - m[i.id].t) / (14 * 864e5)) : 0 }))
    .filter((x) => x.s >= 1.5).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.i);
}

// (3.25) The open one, from the keyboard: Ctrl+C password, Ctrl+Shift+C username, Ctrl+Alt+C 2FA code.
document.addEventListener("keydown", (e) => {
  if (!mv.open || !mv.st || !mv.st.open || !mv.sel || document.querySelector(".mv-modal")) return;
  if (!e.ctrlKey || e.metaKey || (e.key || "").toLowerCase() !== "c") return;
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
  const sel = window.getSelection && String(window.getSelection());
  if (sel) return;  // they picked some text: let normal copy happen
  const i = mv.items.find((x) => x.id === mv.sel);
  if (!i || !document.querySelector("#myvaultTab .mv-shell")) return;
  const field = e.altKey ? "otp" : e.shiftKey ? "user" : i.kind === "account" ? "password" : "text";
  if ((field === "otp" && !i.otp) || (field === "user" && !i.user) || (field === "password" && !i.hasPass)) return;
  e.preventDefault();
  mvCopy(i.id, field);
});

function mvSelect(id, fromClick) {
  if (!id) return;
  const same = id === mv.sel;
  mv.sel = id;
  const row = document.querySelector(`#myvaultTab .mv-group .mv-row[data-id="${CSS.escape(id)}"]`);
  document.querySelectorAll("#myvaultTab .mv-group .mv-row").forEach((r) => r.classList.toggle("sel", r.dataset.id === id));
  const sh = $("mvShell");
  if (sh && fromClick) sh.classList.add("peek");  // narrow window: the pane slides over the list
  if (!same) mvDrawDetail(true, row);
}

// (3.22) A copy button gives a small spring when it turns into "Copied".
function mvBump(id, field) {
  if (!window.VHM || VHM.calm()) return;
  const act = field === "user" ? "user" : field === "otp" ? "otp" : "copy";
  const sel = `#myvaultTab .mv-row[data-id="${CSS.escape(id)}"] [data-act="${act}"]` + (mv.sel === id ? `, #mvDetail [data-act="${act}"]` : "");
  document.querySelectorAll(sel).forEach((b) => b.animate([{ transform: "scale(.92)" }, { transform: "scale(1.04)", offset: .55 }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.22, 1, .36, 1)" }));
}

// (3.25) "/" jumps to the search box.
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || !mv.open || !mv.st || !mv.st.open || document.querySelector(".mv-modal")) return;
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
  const s = $("mvSearch");
  if (s) { e.preventDefault(); s.focus(); s.select(); }
});

// (3.22) Up and down arrows walk the list.
document.addEventListener("keydown", (e) => {
  if (!mv.open || !mv.st || !mv.st.open || document.querySelector(".mv-modal")) return;
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || e.ctrlKey || e.altKey || e.metaKey) return;
  const t = e.target;
  if (t && (t.tagName === "TEXTAREA" || t.isContentEditable || (t.tagName === "INPUT" && t.id !== "mvSearch"))) return;
  const rows = [...document.querySelectorAll("#myvaultTab .mv-group .mv-row:not(.gone)")];
  if (!rows.length) return;
  e.preventDefault();
  const at = rows.findIndex((r) => r.dataset.id === mv.sel);
  const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
  mvSelect(next.dataset.id);
  next.scrollIntoView({ block: "nearest", behavior: window.VHM && !VHM.calm() ? "smooth" : "auto" });
});

// ---- every second: codes count down, shown passwords hide again
function mvStartTick() {
  if (mv.tick) return;
  mv.tick = setInterval(mvTickNow, 1000);
}
function mvStopTick() { clearInterval(mv.tick); mv.tick = 0; }

async function mvTickNow() {
  if (!mv.open || !mv.st || !mv.st.open) return mvStopTick();
  const now = Date.now();
  let redraw = false;
  for (const [id, s] of Object.entries(mv.shown)) if (s.until <= now) { delete mv.shown[id]; redraw = true; }
  for (const [k, until] of Object.entries(mv.copied)) if (until <= now) { delete mv.copied[k]; redraw = true; }
  const expired = Object.keys(mv.codes).some((id) => { const c = mvCode(id); return c && c.left <= 0.2; });
  if (expired) {
    const r = await mvPost("codes");
    if (r.ok) { mv.codes = r.codes; mv.codesAt = Date.now(); }
    else if (/locked/i.test(r.error || "")) return mvLoad(true);
    redraw = true;
  }
  if (document.querySelector(".mv-modal")) return mvUpdateModalCode();
  if (redraw) return mvDrawList($("myvaultTab"));
  // just move the rings and timers
  document.querySelectorAll("#myvaultTab .mv-row").forEach((row) => {
    const c = mvCode(row.dataset.id);
    const ring = row.querySelector(".mv-ring .fg");
    if (c && ring) ring.setAttribute("stroke-dasharray", `${(47.1 * c.left / c.period).toFixed(1)} 47.1`);
    const s = mv.shown[row.dataset.id], t = row.querySelector(".mv-timer");
    if (s && t) t.textContent = `Hides in ${Math.ceil((s.until - now) / 1000)}s`;
  });
  const d = $("mvDetail");
  if (d && mv.sel) {
    const c = mvCode(mv.sel), fg = d.querySelector(".mv-d-ring .fg"), n = d.querySelector(".mv-d-ring i");
    if (c && fg) fg.setAttribute("stroke-dasharray", `${(MV_RING_C * c.left / c.period).toFixed(1)} ${MV_RING_C}`);
    if (c && n) n.textContent = Math.ceil(c.left);
    const s = mv.shown[mv.sel], t = d.querySelector(".mv-timer");
    if (s && t) t.textContent = `Hides in ${Math.max(0, Math.ceil((s.until - now) / 1000))}s`;
  }
}

function mvLive() { const on = $("lvOnAir"); return !!(on && !on.hidden); }

async function mvShow(id) {
  if (mv.shown[id]) { delete mv.shown[id]; return mvDrawList($("myvaultTab")); }
  if (mvLive() && (mv.st.prefs || {}).hideLive) return mvToast("Hidden while you're live. You can still copy it.");
  const item = mv.items.find((i) => i.id === id);
  const r = await mvPost("reveal", { id, field: item && item.kind !== "account" ? "text" : "password" });
  if (!r.ok) return mvToast(r.error);
  if (mv.peekLate === id) { mv.peekLate = ""; return; }
  mv.shown[id] = { value: r.value, until: Date.now() + 15000 };
  mvDrawList($("myvaultTab"));
}

async function mvCopy(id, field) {
  const r = await mvPost("copy", { id, field });
  if (!r.ok) return mvToast(r.error);
  mv.copied[id + field] = Date.now() + 2500;
  mvUsed(id);
  if (r.clearIn && field !== "otp") mv.clearing = { id, at: Date.now(), dur: r.clearIn * 1000, until: Date.now() + r.clearIn * 1000 };
  const what = field === "user" ? "Username" : field === "otp" ? "2FA code" : field === "password" ? "Password" : "Copied";
  const after = r.clearIn ? (field === "otp" ? `New code in ${Math.ceil((mvCode(id) || { left: 30 }).left)}s` : `Clipboard clears in ${r.clearIn}s`) : "";
  mvToast(what === "Copied" ? "Copied" : what + " copied", after);
  if (!document.querySelector(".mv-modal")) { mvDrawList($("myvaultTab")); mvBump(id, field); }
}

async function mvLockNow() {
  const shell = document.querySelector("#myvaultTab .mv-shell, #myvaultTab .mv-empty");
  if (shell && window.VHM && !VHM.calm()) {  // (3.25) the list steps back and fades, then the lock closes
    const parts = document.querySelectorAll("#myvaultTab > *");
    const anims = [...parts].map((el, n) => el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(10px) scale(.985)" }],
      { duration: 260, delay: n * 25, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" }));
    await Promise.all(anims.map((a) => a.finished.catch(() => {})));
    mv.justLocked = true;
  }
  await mvPost("lock");
  mv.shown = {}; mv.items = []; mv.codes = {};
  mvCloseModal();
  await mvLoad(true);
}

// ---- small things
function mvToast(text, small) {
  let t = $("mvToast");
  if (!t) { t = document.createElement("div"); t.id = "mvToast"; t.className = "mv-toast"; document.body.appendChild(t); }
  t.innerHTML = `${MV_I.check}<span>${mvEsc(text)}</span>${small ? `<small>${mvEsc(small)}</small>` : ""}`;
  t.classList.remove("on"); void t.offsetWidth; t.classList.add("on");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 2600);
}

function mvModal(html, cls = "") {
  mvCloseModal(true);
  const m = document.createElement("div");
  m.className = "modal mv-modal";
  m.innerHTML = `<div class="dialog mv-dlg ${cls}" role="dialog">${html}</div>`;
  document.body.appendChild(m);
  m.addEventListener("mousedown", (e) => { if (e.target === m) mvCloseModal(); });
  return m;
}

function mvCloseModal(now) {
  const m = document.querySelector(".mv-modal");
  if (!m) return;
  if (m._close) m._close();
  if (now) return m.remove();
  m.classList.add("leaving");
  setTimeout(() => m.remove(), 220);
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector(".mv-modal")) { e.stopPropagation(); mvCloseModal(); }
}, true);

function mvStrength(pw) {
  pw = pw || "";
  if (!pw) return 0;
  const common = ["123456", "password", "qwerty", "111111", "abc123", "password1", "12345678", "iloveyou", "passord", "minecraft", "fortnite"];
  if (common.includes(pw.toLowerCase()) || new Set(pw).size <= 2) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter((r) => r.test(pw)).length;
  let pool = { 1: 26, 2: 52, 3: 62, 4: 94 }[kinds] || 10;
  if (/^\d+$/.test(pw)) pool = 10;
  let bits = pw.length * Math.log2(pool);
  if (/(.)\1\1/.test(pw) || /0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf/i.test(pw)) bits -= 10;
  return bits < 28 ? 0 : bits < 40 ? 1 : bits < 55 ? 2 : bits < 75 ? 3 : 4;
}

function mvMakePassword() {
  const sets = ["abcdefghijkmnopqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!#$%&*+-=?@"];
  const all = sets.join("");
  const pick = (s) => { const r = new Uint32Array(1); crypto.getRandomValues(r); return s[r[0] % s.length]; };
  for (;;) {
    const pw = Array.from({ length: 20 }, () => pick(all)).join("");
    if (sets.every((s) => [...pw].some((c) => s.includes(c)))) return pw;
  }
}

// ---- add / edit
async function mvEdit(id) {
  let item = { kind: "account", name: "", site: "", user: "", password: "", text: "", otp: null,
    folder: mv.folder !== "all" && mv.folder !== "fav" ? mv.folder : "", fav: mv.folder === "fav" };
  if (id) {
    const r = await mvPost("get", { id });
    if (!r.ok) return mvToast(r.error);
    item = r.item;
  }
  const ed = { ...item, showPw: false };
  const m = mvModal("", "mv-edit");
  const draw = () => {
    const k = ed.kind;
    const st = mvStrength(ed.password);
    const otpBox = ed.otp
      ? `<div class="mv-in mv-otp-set"><span class="mv-otp-now" id="mvEdCode">${ed.otpCode ? mvFmtCode(ed.otpCode) : "2FA code saved"}</span><em class="ph">${mvEsc(ed.otp.issuer || "")}</em><button type="button" id="mvOtpRemove">${MV_I.trash}Remove</button></div>`
      : `<div class="mv-in"><input id="mvOtpIn" placeholder="Paste the setup key" autocomplete="off" spellcheck="false"><button type="button" id="mvOtpScan">${MV_I.qr}Scan QR on screen</button></div>`;
    const bw = mv.st.mode === "bw";
    const folderField = `<div class="mv-field"><label>Folder</label><div class="mv-chips small" id="mvEdFolders">${mv.folders.map((f) => `<button type="button" class="mv-chip ${ed.folder === f.id ? "on" : ""}" data-f="${mvEsc(f.id)}">${mvEsc(f.name)}</button>`).join("")}${ed.newFolder ? `<span class="mv-chip-in"><input id="mvNewFolderIn" placeholder="Folder name" maxlength="60" autocomplete="off"></span>` : `<button type="button" class="mv-chip add" id="mvEdNewFolder">${MV_I.plus}New</button>`}</div></div>`;
    m.querySelector(".mv-dlg").innerHTML = `
      <div class="mv-dlg-head"><h2>${id ? "Edit" : bw ? "Add to Bitwarden" : "Add to MyVault"}</h2><button type="button" class="mv-fav ${ed.fav ? "on" : ""}" id="mvFav" title="${ed.fav ? "Remove from favorites" : "Add to favorites"}">${ed.fav ? MV_I.star : MV_I.starO}</button></div>
      <p>${bw ? "Saved in your Bitwarden, and synced to your phone." : "Only you can see it, and only after your PIN."}</p>
      ${id ? "" : `<div class="mv-types">${[["account", MV_I.user, "Account"], ["codes", MV_I.codes, "Codes"], ["note", MV_I.note, "Note"]].map(([v, ic, label]) => `<button type="button" class="${k === v ? "on" : ""}" data-kind="${v}">${ic}${label}</button>`).join("")}</div>`}
      ${k === "account" ? `
        <div class="mv-field"><label for="mvSite">Website or app</label><div class="mv-in">${ed.icon ? `<img class="mv-in-ic" src="${mvEsc(ed.icon)}" alt="">` : ""}<input id="mvSite" placeholder="twitch.tv" value="${mvEsc(ed.site || ed.name)}" autocomplete="off" spellcheck="false"></div></div>
        ${folderField}
        <div class="mv-field"><label for="mvUser">Username or email</label><div class="mv-in"><input id="mvUser" value="${mvEsc(ed.user)}" autocomplete="off" spellcheck="false"></div></div>
        <div class="mv-field"><label for="mvPw">Password</label><div class="mv-in"><input id="mvPw" class="mono" type="${ed.showPw ? "text" : "password"}" value="${mvEsc(ed.password)}" autocomplete="new-password" spellcheck="false"><button type="button" id="mvPwShow" title="${ed.showPw ? "Hide" : "Show"}">${ed.showPw ? MV_I.eyeoff : MV_I.eye}</button><button type="button" id="mvPwMake">${MV_I.dice}Make one</button></div>
          <div class="mv-strength s${st}" id="mvStrength">${[0, 1, 2, 3].map((n) => `<i class="${ed.password && n < Math.max(1, st) ? "on" : ""}"></i>`).join("")}<span>${ed.password ? ["Very weak", "Weak", "Okay", "Good", "Strong"][st] : ""}</span></div></div>
        <div class="mv-field"><label>2FA code (optional)</label>${otpBox}</div>`
      : `<div class="mv-field"><label for="mvName">Name</label><div class="mv-in"><input id="mvName" value="${mvEsc(ed.name)}" placeholder="${k === "codes" ? "Google backup codes" : "Wi-Fi at home"}" autocomplete="off"></div></div>
        ${folderField}
        <div class="mv-field"><label for="mvText">${k === "codes" ? "Codes, one on each line" : "Note"}</label><textarea id="mvText" class="mv-area ${k === "codes" ? "mono" : ""}" rows="${k === "codes" ? 8 : 6}" spellcheck="false">${mvEsc(ed.text)}</textarea></div>`}
      <div class="mv-err" id="mvErr"></div>
      <div class="mv-acts">${id ? `<button type="button" class="ghost-button mv-del" id="mvDel">${MV_I.trash}Delete</button><span style="flex:1"></span>` : ""}<button type="button" class="ghost-button" id="mvCancel">Cancel</button><button type="button" class="convert" id="mvSave">Save</button></div>`;
    const dlg = m.querySelector(".mv-dlg");
    dlg.querySelectorAll(".mv-types button").forEach((b) => b.addEventListener("click", () => { grab(); ed.kind = b.dataset.kind; draw(); }));
    const bind = (elId, key) => { const el = $(elId); if (el) el.addEventListener("input", () => { ed[key] = el.value; if (key === "password") strength(); }); };
    bind("mvSite", "site"); bind("mvUser", "user"); bind("mvPw", "password"); bind("mvName", "name"); bind("mvText", "text"); bind("mvOtpIn", "otpText");
    if ($("mvPwShow")) $("mvPwShow").addEventListener("click", () => { grab(); ed.showPw = !ed.showPw; draw(); });
    if ($("mvPwMake")) $("mvPwMake").addEventListener("click", () => { grab(); ed.password = mvMakePassword(); ed.showPw = true; draw(); });
    if ($("mvOtpRemove")) $("mvOtpRemove").addEventListener("click", () => { grab(); ed.otp = null; ed.otpText = ""; draw(); });
    if ($("mvOtpScan")) $("mvOtpScan").addEventListener("click", async () => {
      grab();
      const b = $("mvOtpScan"); b.disabled = true; b.innerHTML = `${MV_I.qr}Looking…`;
      const link = await mvScanScreen();
      if (!link) { b.disabled = false; b.innerHTML = `${MV_I.qr}Scan QR on screen`; return err("No QR code found. Show it on your screen, then try again."); }
      if (/^otpauth-migration:/i.test(link)) { mvCloseModal(true); return mvImport(link); }
      await useOtp(link);
    });
    $("mvFav").addEventListener("click", () => { grab(); ed.fav = !ed.fav; draw(); });
    dlg.querySelectorAll("#mvEdFolders .mv-chip[data-f]").forEach((c) => c.addEventListener("click", () => { grab(); ed.folder = ed.folder === c.dataset.f ? "" : c.dataset.f; draw(); }));
    if ($("mvEdNewFolder")) $("mvEdNewFolder").addEventListener("click", () => { grab(); ed.newFolder = true; draw(); $("mvNewFolderIn").focus(); });
    const nf = $("mvNewFolderIn");
    if (nf) {
      const make = async () => {
        const name = nf.value.trim();
        if (!name) { ed.newFolder = false; return draw(); }
        nf.disabled = true;
        const r = await mvPost("folder-save", { name });
        if (!r.ok) { nf.disabled = false; return err(r.error); }
        mv.folders.push({ ...r.folder, count: 0 });
        grab(); ed.folder = r.folder.id; ed.newFolder = false; draw();
      };
      nf.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); make(); } else if (e.key === "Escape") { e.stopPropagation(); ed.newFolder = false; draw(); } });
      nf.addEventListener("blur", () => { if (!nf.disabled && ed.newFolder) make(); });
    }
    $("mvCancel").addEventListener("click", () => mvCloseModal());
    $("mvSave").addEventListener("click", save);
    if ($("mvDel")) $("mvDel").addEventListener("click", del);
    dlg.querySelectorAll("input:not(#mvNewFolderIn)").forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); }));
    const first = dlg.querySelector(k === "account" ? (id ? "#mvPw" : "#mvSite") : "#mvName");
    if (first && !ed.newFolder) first.focus();
  };
  const grab = () => {
    for (const [elId, key] of [["mvSite", "site"], ["mvUser", "user"], ["mvPw", "password"], ["mvName", "name"], ["mvText", "text"], ["mvOtpIn", "otpText"]]) { const el = $(elId); if (el) ed[key] = el.value; }
  };
  const strength = () => {
    const box = $("mvStrength"); if (!box) return;
    const st = mvStrength(ed.password);
    box.className = `mv-strength s${st}`;
    box.querySelectorAll("i").forEach((d, n) => d.classList.toggle("on", !!ed.password && n < Math.max(1, st)));
    box.querySelector("span").textContent = ed.password ? ["Very weak", "Weak", "Okay", "Good", "Strong"][st] : "";
  };
  const err = (t) => { const e = $("mvErr"); if (e) e.textContent = t || ""; };
  const useOtp = async (text) => {
    const r = await mvPost("otp-parse", { text });
    if (!r.ok) { err(r.error); return false; }
    ed.otp = r.otp; ed.otpText = "";
    if (!ed.user && r.otp.account) ed.user = r.otp.account;
    if (!ed.site && r.otp.issuer) ed.site = r.otp.issuer;
    draw();
    return true;
  };
  const save = async () => {
    grab();
    if (ed.kind === "account" && ed.otpText && ed.otpText.trim() && !ed.otp) { if (!(await useOtp(ed.otpText))) return; }
    const input = (ed.site || "").trim();
    const looksSite = /\.[a-z]{2,}(\/|$)/i.test(input);
    const body = { id: id || undefined, kind: ed.kind, text: ed.text || "", folder: ed.folder || "", fav: !!ed.fav };
    if (ed.kind === "account") {
      if (!input) return err("Type the website or app, like twitch.tv or Steam.");
      let name, site;
      if (looksSite) { site = input; name = id && input === item.site ? item.name : ""; }
      else { name = input; site = mvGuessSite(input) || (id && input === item.name ? item.site : ""); }
      Object.assign(body, { name, site, user: ed.user || "", password: ed.password || "", otp: ed.otp || null });
    } else body.name = ed.name || "";
    const sb = $("mvSave");
    sb.disabled = true; sb.textContent = "Saving…";
    const r = await mvPost("save", { item: body });
    if (!r.ok) { sb.disabled = false; sb.textContent = "Save"; return err(r.error); }
    mvCloseModal();
    mvToast(id ? "Saved" : mv.st.mode === "bw" ? "Added to Bitwarden" : "Added to MyVault");
    mvRefresh();
  };
  const del = async () => {
    const b = $("mvDel");
    if (!b.classList.contains("sure")) { b.classList.add("sure"); b.innerHTML = `${MV_I.trash}Delete for good?`; return; }
    b.disabled = true;
    const r = await mvPost("delete", { id });
    if (!r.ok) { b.disabled = false; return err(r.error); }
    mvCloseModal(); mvToast("Deleted", mv.st.mode === "bw" ? "It's in Bitwarden's trash for 30 days" : ""); mvRefresh();
  };
  ed.otpCode = id && mv.codes[id] ? mv.codes[id].code : "";
  draw();
}

function mvUpdateModalCode() {
  // (the edit window shows the saved 2FA code; nothing to move every second besides that)
}

const MV_SITES = {
  google: "google.com", gmail: "google.com", youtube: "youtube.com", twitch: "twitch.tv", discord: "discord.com", steam: "steampowered.com",
  epic: "epicgames.com", "epic games": "epicgames.com", instagram: "instagram.com", facebook: "facebook.com", x: "x.com", twitter: "x.com",
  tiktok: "tiktok.com", microsoft: "microsoft.com", outlook: "microsoft.com", github: "github.com", amazon: "amazon.com", apple: "apple.com",
  reddit: "reddit.com", kick: "kick.com", paypal: "paypal.com", spotify: "spotify.com", netflix: "netflix.com", "battle.net": "battle.net",
  blizzard: "battle.net", riot: "riotgames.com", "riot games": "riotgames.com", ea: "ea.com", "ea app": "ea.com", ubisoft: "ubisoft.com",
  snapchat: "snapchat.com", streamelements: "streamelements.com", streamlabs: "streamlabs.com", vipps: "vipps.no", nvidia: "nvidia.com",
  roblox: "roblox.com", minecraft: "minecraft.net", playstation: "playstation.com", xbox: "xbox.com", nintendo: "nintendo.com",
};
function mvGuessSite(name) { return MV_SITES[String(name || "").trim().toLowerCase()] || ""; }

// ---- QR codes: on the screen, from the webcam, or a photo (jsQR, loaded only when needed)
function mvQrLib() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "vendor/jsQR.js"; s.onload = () => ok(window.jsQR); s.onerror = fail;
    document.head.appendChild(s);
  });
}

function mvQrFrom(source, w, h, scale = 1) {
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(source, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const found = window.jsQR(img.data, c.width, c.height, { inversionAttempts: "attemptBoth" });
  return found ? found.data : "";
}

async function mvScanScreen() {
  try {
    await mvQrLib();
    const res = await fetch("/api/mv-screen");
    if (!res.ok) return "";
    const bmp = await createImageBitmap(await res.blob());
    return mvQrFrom(bmp, bmp.width, bmp.height) || (bmp.width > 2400 ? mvQrFrom(bmp, bmp.width, bmp.height, .5) : "");
  } catch { return ""; }
}

async function mvScanFile(file) {
  try {
    await mvQrLib();
    const bmp = await createImageBitmap(file);
    const big = Math.max(bmp.width, bmp.height);
    return mvQrFrom(bmp, bmp.width, bmp.height, big > 2000 ? 2000 / big : 1) || mvQrFrom(bmp, bmp.width, bmp.height, big > 1000 ? 1000 / big : 1);
  } catch { return ""; }
}

// ---- import from Google Authenticator
async function mvImport(firstLink) {
  if (typeof firstLink !== "string") firstLink = "";  // (3.2.4) a click passes its event here: that broke the whole import
  const got = { codes: [], batches: new Set(), size: 1 };
  let stream = null, timer = 0, reading = false;
  const m = mvModal(`
    <h2>Import from Google Authenticator</h2><p>Move your 2FA codes over in about a minute.</p>
    <div class="mv-imp">
      <ol class="mv-ol"><li><span><b>Open Google Authenticator</b> on your phone</span></li><li><span>Tap <b>⋯</b> then <b>Transfer accounts</b> › <b>Export accounts</b></span></li><li><span>Pick your accounts, then hold the QR code up to your webcam</span></li></ol>
      <div class="mv-cam-col"><div class="mv-cam" id="mvCam"><video id="mvVideo" playsinline muted></video><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><span class="mv-cam-tag" id="mvCamTag"><i></i>Getting ready…</span></div>
      <label class="mv-cam-pick" id="mvCamWrap" hidden><span>Camera</span><select id="mvCamPick"></select></label></div>
    </div>
    <div class="mv-err" id="mvErr"></div>
    <div class="mv-acts"><label class="ghost-button mv-photo">Use a photo<input type="file" id="mvPhoto" accept="image/*" hidden></label><button type="button" class="ghost-button" id="mvCamApp">Camera app</button><button type="button" class="ghost-button" id="mvRetry" hidden>Try again</button><span style="flex:1"></span><button type="button" class="ghost-button" id="mvCancel">Cancel</button></div>`, "mv-import");
  const tag = (t) => { const e = $("mvCamTag"); if (e) e.innerHTML = `<i></i>${mvEsc(t)}`; };
  const stop = () => { clearInterval(timer); timer = 0; if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
  let appTimer = 0, appMode = false;
  m._close = () => { stop(); clearInterval(appTimer); };
  $("mvCancel").addEventListener("click", () => mvCloseModal());
  const use = async (link) => {
    link = (link || "").trim();
    if (!link || reading) return;
    if (!/^otpauth-migration:/i.test(link)) {
      if (/^otpauth:/i.test(link)) return void ($("mvErr").textContent = "That's a single 2FA code. Add it with Add > 2FA code instead.");
      $("mvErr").className = "mv-err";
      return void ($("mvErr").textContent = `That QR code isn't from Google Authenticator's Export accounts (it starts with "${link.slice(0, 40)}"). In Authenticator, use Transfer accounts > Export accounts.`);
    }
    reading = true;
    const r = await mvPost("import-read", { link });
    reading = false;
    if (!r.ok) return void ($("mvErr").textContent = r.error);
    const [index, size] = r.batch || [0, 1];
    if (got.batches.has(index)) return;
    got.batches.add(index); got.size = size;
    for (const c of r.codes) got.codes.push({ ...c, on: true });
    if (got.batches.size < size) { tag(`Got ${got.batches.size} of ${size}. Show the next QR code.`); return; }
    stop();
    mvImportFound(got.codes);
  };
  $("mvPhoto").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const link = await mvScanFile(f);
    if (!link) return void ($("mvErr").textContent = "No QR code found in that picture. Try a sharper photo.");
    use(link);
  });
  if (firstLink) return use(firstLink);
  // (3.2.1) the webcam: never wait forever. Skip virtual cameras (OBS etc.) first, and let the user switch.
  const VIRTUAL = /obs|virtual|snap camera|xsplit|streamlabs|nvidia broadcast|ndi|mmhmm|manycam/i;
  const late = (p, ms, why) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(why)), ms))]);
  let cams = [], run = 0;
  const pick = $("mvCamPick");
  const fail = (why) => {
    stop();
    tag(why === "busy" ? "The webcam didn't start" : why === "blocked" ? "Webcam blocked" : "No webcam found");
    $("mvCam").classList.add("off");
    $("mvErr").className = "mv-tip";
    $("mvErr").textContent = why === "busy" ? "Windows didn't hand over the webcam. Close apps that might be using it (OBS, Discord, Teams) and press Try again. Or press Camera app to take the photo there."
      : why === "blocked" ? "Windows is blocking the webcam. Open Settings > Privacy & security > Camera and turn on \"Let desktop apps access your camera\", then press Try again."
      : "Press Camera app to take the photo there, or take one with another phone and press Use a photo.";
    $("mvRetry").hidden = false;
  };
  const listCams = async () => {  // (3.2.2) the user picks the camera; real ones first, virtual ones (OBS...) last
    try { cams = (await late(navigator.mediaDevices.enumerateDevices(), 4000, "list")).filter((d) => d.kind === "videoinput"); } catch { cams = []; }
    cams.sort((x, y) => VIRTUAL.test(x.label) - VIRTUAL.test(y.label));
    const was = pick.value || (loadPref("mvCamId") || "");
    pick.innerHTML = cams.map((c, n) => `<option value="${mvEsc(c.deviceId)}">${mvEsc(c.label || `Camera ${n + 1}`)}</option>`).join("");
    if (cams.some((c) => c.deviceId === was)) pick.value = was;
    $("mvCamWrap").hidden = cams.length < 2;
  };
  const start = async () => {
    if (appMode) return;  // they went with the Camera app
    const me = ++run;
    stop(); clearInterval(appTimer);
    $("mvCam").classList.remove("off"); $("mvRetry").hidden = true;
    $("mvErr").className = "mv-err"; $("mvErr").textContent = "";
    // A watchdog: whatever gets stuck, the box never just sits on "Starting".
    const dog = setTimeout(() => { if (me === run && !timer && document.body.contains(m)) { run++; fail("busy"); } }, 15000);
    try {
      tag("Starting the webcam…");
      const deviceId = pick.value;
      const video = deviceId ? { deviceId: { exact: deviceId } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
      const asking = navigator.mediaDevices.getUserMedia({ video, audio: false });
      let gaveUp = false;
      asking.then((got) => { if (gaveUp || me !== run) got.getTracks().forEach((t) => t.stop()); }, () => {});  // came too late: let go of it
      const got = await late(asking, 10000, "busy").catch((e) => { gaveUp = true; throw e; });
      if (me !== run || !document.body.contains(m)) return got.getTracks().forEach((t) => t.stop());
      stream = got;
      const now = stream.getVideoTracks()[0]?.getSettings().deviceId || "";
      await listCams();  // names show up once the camera is allowed
      if (!deviceId && cams.length > 1 && VIRTUAL.test(cams.find((c) => c.deviceId === now)?.label || "") && !VIRTUAL.test(cams[0].label)) {
        pick.value = cams[0].deviceId; clearTimeout(dog); return start();  // it gave us OBS's camera: use the real one
      }
      if (now && cams.some((c) => c.deviceId === now)) pick.value = now;
      tag("Turning on the camera…");
      const v = $("mvVideo"); v.srcObject = stream;
      await late(v.play(), 6000, "busy");
      await late(new Promise((ok) => { if (v.videoWidth) ok(); else v.addEventListener("loadeddata", ok, { once: true }); }), 6000, "busy");
      tag("Getting the QR reader…");
      await late(mvQrLib(), 6000, "busy");
      if (me !== run) return;
      tag("Looking for a QR code…");
      timer = setInterval(() => {
        if (!v.videoWidth || reading || !window.jsQR) return;
        const link = mvQrFrom(v, v.videoWidth, v.videoHeight, Math.min(1, 960 / v.videoWidth));
        if (link) use(link);
      }, 250);
    } catch (e) {
      if (me !== run || !document.body.contains(m)) return;
      const n = (e && e.name) || "";
      fail(n === "NotAllowedError" || n === "SecurityError" ? "blocked" : n === "NotFoundError" || n === "OverconstrainedError" ? "none" : "busy");
    } finally { clearTimeout(dog); }
  };
  $("mvRetry").addEventListener("click", () => { appMode = false; start(); });
  pick.addEventListener("change", () => { savePref("mvCamId", pick.value); appMode = false; start(); });
  // (3.2.3) the Windows Camera app: take the photo there, it comes over by itself (and is deleted from Camera Roll)
  $("mvCamApp").addEventListener("click", async () => {
    appMode = true; run++; stop(); clearInterval(appTimer);
    const r = await mvPost("camera-app", {});
    if (!r.ok) { $("mvErr").className = "mv-err"; return void ($("mvErr").textContent = r.error); }
    $("mvCam").classList.add("off"); $("mvRetry").hidden = true;
    tag("Waiting for your photo…");
    $("mvErr").className = "mv-tip";
    $("mvErr").textContent = "Take a photo of the QR code in the Camera app. It shows up here by itself, and the photo is deleted from your PC after.";
    const until = Date.now() + 5 * 60 * 1000;
    let busy = false;
    appTimer = setInterval(async () => {
      if (busy) return;
      if (!document.body.contains(m) || Date.now() > until) { clearInterval(appTimer); if (document.body.contains(m)) tag("Press Camera app to try again"); return; }
      busy = true;
      try {
        const p = await mvPost("camera-photo", {});
        if (p.ok && p.found) {
          tag("Reading the photo…");
          const blob = await (await fetch(p.image)).blob();
          const link = await mvScanFile(blob);
          if (!link) { tag("Waiting for your photo…"); $("mvErr").className = "mv-err"; $("mvErr").textContent = "No QR code found in that photo. Take another one a bit closer, and keep it sharp."; }
          else { clearInterval(appTimer); use(link); }
        }
      } catch {}
      busy = false;
    }, 1500);
  });
  listCams().then(start, start);
}

function mvImportFound(codes) {
  const m = mvModal("", "mv-import");
  const draw = () => {
    const on = codes.filter((c) => c.on);
    const matched = codes.filter((c) => c.match).length;
    m.querySelector(".mv-dlg").innerHTML = codes.length ? `
      <div class="mv-score"><div class="mv-health-ic ok">${MV_I.check}</div><div><h2>Found ${codes.length} code${codes.length === 1 ? "" : "s"}</h2><p>${matched ? `${matched} go${matched === 1 ? "es" : ""} with accounts you already saved.` : "They'll be added as new accounts."}</p></div></div>
      <div class="mv-group mv-found">${codes.map((c, n) => `<label class="mv-row" data-n="${n}">${mvIconHtml({ name: c.issuer || c.account, kind: "account" })}
        <div class="mv-txt"><b>${mvEsc(c.issuer || "2FA code")}</b><span>${mvEsc(c.account)}</span></div>
        <span class="mv-match ${c.match ? "" : "new"}">${c.match ? (c.hasCode ? `Replaces the code on ${mvEsc(c.matchName)}` : `Goes with ${mvEsc(c.matchName)}`) : "New account"}</span>
        <input type="checkbox" ${c.on ? "checked" : ""} hidden><i class="mv-cb ${c.on ? "on" : ""}">${MV_I.check}</i></label>`).join("")}</div>
      <div class="mv-note">${MV_I.shield}<span>Keep them in Google Authenticator too until you've checked they work here.</span></div>
      <div class="mv-err" id="mvErr"></div>
      <div class="mv-acts"><button type="button" class="ghost-button" id="mvCancel">Cancel</button><button type="button" class="convert" id="mvAddCodes" ${on.length ? "" : "disabled"}>Add ${on.length} code${on.length === 1 ? "" : "s"}</button></div>`
      : `<h2>No codes found</h2><p>That QR code had no time-based 2FA codes in it.</p><div class="mv-acts"><button type="button" class="convert" id="mvCancel">OK</button></div>`;
    m.querySelectorAll(".mv-found .mv-row").forEach((row) => row.addEventListener("click", (e) => { e.preventDefault(); const c = codes[+row.dataset.n]; c.on = !c.on; draw(); }));
    $("mvCancel").addEventListener("click", () => mvCloseModal());
    if ($("mvAddCodes")) $("mvAddCodes").addEventListener("click", async () => {
      const r = await mvPost("import-add", { codes: codes.filter((c) => c.on) });
      if (!r.ok) return void ($("mvErr").textContent = r.error);
      mvCloseModal(); mvToast(`Added ${r.added} code${r.added === 1 ? "" : "s"}`); mvRefresh();
    });
  };
  draw();
}

// ---- password health
async function mvHealth() {
  const r = await mvPost("health");
  if (!r.ok) return mvToast(r.error);
  const bad = new Set([...r.leaked, ...r.weak, ...r.reused].map((i) => i.id)).size;
  const frac = r.total ? r.good / r.total : 1;
  const row = (i) => `<div class="mv-row" data-id="${i.id}">${mvIconHtml(i)}<div class="mv-txt"><b>${mvEsc(i.name)}</b><span>${mvEsc(i.why)}</span></div><div class="mv-btns"><button type="button" class="wide" data-act="new">Make a new one</button></div></div>`;
  const m = mvModal(`
    <div class="mv-score"><div class="mv-score-ring"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" class="bg"/><circle cx="32" cy="32" r="27" class="fg" stroke-dasharray="${(169.6 * frac).toFixed(1)} 169.6" transform="rotate(-90 32 32)"/></svg><b>${r.good}/${r.total}</b></div>
      <div><h2>Password health</h2><p>${bad ? `Fix ${bad === 1 ? "this one" : `these ${bad}`} and you're all good.` : "All your passwords look good."}</p></div></div>
    ${r.leaked.length ? `<div class="mv-label">Found in data leaks</div><div class="mv-group">${r.leaked.map(row).join("")}</div>` : ""}
    ${r.weak.length ? `<div class="mv-label">Weak</div><div class="mv-group">${r.weak.map(row).join("")}</div>` : ""}
    ${r.reused.length ? `<div class="mv-label">Used on more than one site</div><div class="mv-group">${r.reused.map(row).join("")}</div>` : ""}
    ${bad ? `<div class="mv-note">${MV_I.check}<span>Make a new one makes a strong password for you. Change it on the site too, then press Save.</span></div>` : ""}
    ${r.checking ? `<div class="mv-note">${MV_I.clock}<span>Still checking your passwords against known data leaks…</span></div>` : r.leakCheck ? `<div class="mv-note">${MV_I.shield}<span>Checked against known data leaks (Have I Been Pwned). Only the first 5 letters of a scrambled copy of each password left this PC.</span></div>` : ""}
    <div class="mv-acts"><button type="button" class="convert" id="mvDone">Done</button></div>`, "mv-wide");
  $("mvDone").addEventListener("click", () => mvCloseModal());
  m.querySelectorAll("[data-act=new]").forEach((b) => b.addEventListener("click", async () => {
    const id = b.closest(".mv-row").dataset.id;
    mvCloseModal(true);
    await mvEdit(id);
    const make = $("mvPwMake"); if (make) make.click();
  }));
}

// ---- settings
function mvSettings() {
  const p = { ...(mv.st.prefs || {}) };
  const sel = (key, opts) => `<span class="mv-sel"><select data-k="${key}">${opts.map(([v, t]) => `<option value="${v}" ${p[key] === v ? "selected" : ""}>${t}</option>`).join("")}</select>${MV_I.down}</span>`;
  const sw = (key) => `<button type="button" class="mv-sw ${p[key] ? "on" : ""}" data-k="${key}" role="switch" aria-checked="${!!p[key]}"></button>`;
  const bw = mv.st.mode === "bw", b = mv.st.bw || {};
  const host = (b.server || "").replace(/^https:\/\//, "");
  const m = mvModal(`
    <h2>MyVault settings</h2><p>How MyVault locks${bw ? ", opens and syncs" : " and opens"}.</p>
    ${bw ? `<div class="mv-bwacc"><div class="mv-bwlogo sm">${MV_I.bw}</div><div class="t"><b>Bitwarden</b><small>${mvEsc(b.email)} · ${mvEsc(host)}${b.tool ? ` · tool ${mvEsc(b.tool)}` : ""}</small></div><button type="button" class="btn" id="mvSyncBtn">Sync now</button><button type="button" class="btn" id="mvSignOut">Sign out</button></div>` : ""}
    <div class="mv-set">
      <div class="r"><div><b>Lock by itself</b><small>When you leave MyVault alone</small></div>${sel("lockAfter", [[1, "After 1 minute"], [5, "After 5 minutes"], [15, "After 15 minutes"], [30, "After 30 minutes"], [60, "After 1 hour"]])}</div>
      <div class="r"><div><b>Offer to fill in logins</b><small>A small pop-up when Steam, Epic or a login page opens</small></div>${sw("offerFill")}</div>
      <div class="r"><div><b>Lock when I minimize</b><small>Or when the PC goes to sleep</small></div>${sw("lockMinimize")}</div>
      <div class="r"><div><b>Lock when I go live</b><small>So nobody can open it while you stream</small></div>${sw("lockLive")}</div>
      <div class="r"><div><b>Hide passwords while I'm live</b><small>So nothing shows up on stream by accident</small></div>${sw("hideLive")}</div>
      <div class="r"><div><b>Check for leaked passwords</b><small>Only the first 5 letters of a scrambled copy leave the PC</small></div>${sw("leakCheck")}</div>
      <div class="r"><div><b>Clear copied passwords</b><small>Removes them from the clipboard</small></div>${sel("clearAfter", [[10, "After 10 seconds"], [30, "After 30 seconds"], [60, "After 1 minute"], [0, "Never"]])}</div>
      ${p.never && p.never.length ? `<div class="r"><div><b>Never offer for</b><small>${mvEsc(p.never.map((n) => n.replace(/\.exe$/, "")).join(", "))}</small></div><button type="button" class="btn" id="mvNeverClear">Offer again</button></div>` : ""}
      ${bw ? `<div class="r"><div><b>Quick unlock with a PIN</b><small>While VaultHub stays open. Master password after a restart.</small></div><button type="button" class="mv-sw ${b.pin ? "on" : ""}" id="mvQuickPin" role="switch" aria-checked="${!!b.pin}"></button></div>` : `
      <div class="r"><div><b>Change PIN</b></div><button type="button" class="btn" id="mvPinBtn">Change</button></div>
      <div class="r"><div><b>Use Bitwarden instead</b><small>Syncs to your phone and browsers. Brings these over.</small></div><button type="button" class="btn" id="mvToBw">Connect</button></div>
      <div class="r"><div><b>Back up MyVault</b><small>A locked file you can move to a new PC</small></div><button type="button" class="btn" id="mvBackupBtn">Save file</button></div>
      <div class="r"><div><b>Forgot your PIN?</b><small>Wipes MyVault so you can start over</small></div><button type="button" class="btn red" id="mvResetBtn">Reset</button></div>`}
    </div>
    <div class="mv-acts"><button type="button" class="convert" id="mvDone">Done</button></div>`, "mv-wide");
  const put = async (changes) => {
    const r = await mvPost("prefs", { prefs: changes });
    if (r.ok) { mv.st.prefs = r.prefs; Object.assign(p, r.prefs); }
  };
  m.querySelectorAll("select[data-k]").forEach((s) => s.addEventListener("change", () => put({ [s.dataset.k]: +s.value })));
  m.querySelectorAll(".mv-sw[data-k]").forEach((b) => b.addEventListener("click", () => {
    const on = !b.classList.contains("on"); b.classList.toggle("on", on); b.setAttribute("aria-checked", on); put({ [b.dataset.k]: on });
  }));
  if ($("mvNeverClear")) $("mvNeverClear").addEventListener("click", () => { put({ never: [] }); $("mvNeverClear").closest(".r").remove(); });
  if ($("mvPinBtn")) $("mvPinBtn").addEventListener("click", mvChangePin);
  if ($("mvBackupBtn")) $("mvBackupBtn").addEventListener("click", mvBackup);
  if ($("mvResetBtn")) $("mvResetBtn").addEventListener("click", () => mvForgot(true));
  if ($("mvToBw")) $("mvToBw").addEventListener("click", async () => { mvCloseModal(true); await mvPost("lock"); mv.connecting = true; mv.view = "connect"; await mvLoad(true); mvDraw(); });
  if ($("mvSyncBtn")) $("mvSyncBtn").addEventListener("click", () => { mvSync(); $("mvSyncBtn").textContent = "Syncing…"; });
  if ($("mvSignOut")) $("mvSignOut").addEventListener("click", mvSignOut);
  if ($("mvQuickPin")) $("mvQuickPin").addEventListener("click", () => (b.pin ? mvQuickPinOff() : mvQuickPinOn()));
  $("mvDone").addEventListener("click", () => { mvCloseModal(); mvDrawList($("myvaultTab")); });
}

function mvAsk({ title, text, fields, button, danger, onSubmit }) {
  const m = mvModal(`<h2>${mvEsc(title)}</h2><p>${text}</p>
    ${fields.map((f) => `<div class="mv-field"><label for="${f.id}">${mvEsc(f.label)}</label><div class="mv-in"><input id="${f.id}" type="${f.type || "password"}" ${f.pin ? 'inputmode="numeric" maxlength="6" class="mono"' : ""} autocomplete="off" placeholder="${mvEsc(f.placeholder || "")}"></div></div>`).join("")}
    <div class="mv-err" id="mvErr"></div>
    <div class="mv-acts"><button type="button" class="ghost-button" id="mvCancel">Cancel</button><button type="button" class="convert ${danger ? "danger" : ""}" id="mvOk">${mvEsc(button)}</button></div>`);
  const go = async () => {
    const vals = Object.fromEntries(fields.map((f) => [f.id, $(f.id).value]));
    $("mvOk").disabled = true;
    const e = await onSubmit(vals);
    if ($("mvOk")) $("mvOk").disabled = false;
    if (e) $("mvErr").textContent = e;
  };
  $("mvCancel").addEventListener("click", () => mvCloseModal());
  $("mvOk").addEventListener("click", go);
  m.querySelectorAll("input").forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }));
  const first = m.querySelector("input"); if (first) first.focus();
  return m;
}

function mvChangePin() {
  mvAsk({
    title: "Change PIN", text: "Type your PIN now, then the new one.", button: "Change PIN",
    fields: [{ id: "mvOld", label: "PIN now", pin: true }, { id: "mvNew", label: "New PIN (6 numbers)", pin: true }, { id: "mvNew2", label: "New PIN again", pin: true }],
    onSubmit: async (v) => {
      if (v.mvNew !== v.mvNew2) return "The new PINs don't match.";
      const r = await mvPost("change-pin", { old: v.mvOld, new: v.mvNew });
      if (!r.ok) return r.error;
      mvCloseModal(); mvToast("PIN changed");
    },
  });
}

function mvBackup() {
  mvAsk({
    title: "Back up MyVault", text: "The file is locked with a backup password. You need it to bring MyVault to another PC. Keep it somewhere safe.", button: "Save file",
    fields: [{ id: "mvBp", label: "Backup password (at least 8 characters)" }, { id: "mvBp2", label: "Backup password again" }],
    onSubmit: async (v) => {
      if (v.mvBp !== v.mvBp2) return "The passwords don't match.";
      if (v.mvBp.length < 8) return "Pick a backup password with at least 8 characters.";
      const r = await mvPost("backup", { password: v.mvBp });
      if (r.cancelled) return "";
      if (!r.ok) return r.error;
      mvCloseModal(); mvToast("Backup saved", r.path.split(/[\\/]/).pop());
    },
  });
}

function mvRestoreDialog() {
  mvAsk({
    title: "Bring in a backup", text: "Pick your MyVault backup file next. Then type its backup password and a new PIN for this PC.", button: "Pick the file",
    fields: [{ id: "mvBp", label: "Backup password" }, { id: "mvPinNew", label: "New PIN for this PC (6 numbers)", pin: true }],
    onSubmit: async (v) => {
      const r = await mvPost("restore", { password: v.mvBp, pin: v.mvPinNew });
      if (r.cancelled) return "";
      if (!r.ok) return r.error;
      mvCloseModal(); mv.st = r; mvSideState(); mvToast("MyVault is back"); mvRefresh();
    },
  });
}

function mvForgot(fromSettings) {
  mvAsk({
    title: "Reset MyVault?", text: "There's no way into MyVault without your PIN, not even for us. Resetting <b>deletes everything in it</b> so you can start over. Type <b>RESET</b> to be sure.",
    button: "Delete everything", danger: true, fields: [{ id: "mvSure", label: "Type RESET", type: "text" }],
    onSubmit: async (v) => {
      if (v.mvSure.trim().toUpperCase() !== "RESET") return "Type RESET to delete everything.";
      const r = await mvPost("reset");
      if (!r.ok) return r.error;
      mvCloseModal(); mv.st = r; mv.items = []; mv.pin = ""; mvSideState(); mvDraw();
      mvToast(fromSettings ? "MyVault was reset" : "MyVault was reset. Pick a new PIN.");
    },
  });
}

// ---- (3.3.0) Bitwarden: connecting, unlocking with the master password, syncing
function mvAgo(t) {
  const s = Math.max(0, Date.now() / 1000 - t);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
}

function mvPillHtml() {
  const b = mv.st.bw || {};
  const when = b.syncing ? "syncing…" : b.offline ? "offline, showing the copy on this PC" : b.synced ? `synced ${mvAgo(b.synced)}` : "opened";
  return `<span class="dot">${MV_I.bw}</span><span title="${mvEsc(b.email)}"><b>Bitwarden</b> · ${when}</span>${b.syncing ? `<i class="mv-spin">${MV_I.sync}</i>` : ""}${b.syncing ? "" : `<button type="button" id="mvPillSync">Sync now</button>`}`;
}
function mvPillUpdate() { const p = $("mvPill"); if (p) { p.innerHTML = mvPillHtml(); mvPillBind(); } }
function mvPillBind() { const b = $("mvPillSync"); if (b) b.addEventListener("click", mvSync); }

async function mvSync() {
  const r = await mvPost("bw-sync");
  if (!r.ok) return mvToast(r.error);
  if (mv.st.bw) mv.st.bw.syncing = true;
  mvPillUpdate();
  for (let n = 0; n < 60; n++) {
    await new Promise((ok) => setTimeout(ok, 1000));
    const st = await mvPost("state");
    if (!st.ok) return;
    mv.st = st;
    if (!st.bw || !st.bw.syncing) break;
  }
  if (mv.st.open) { await mvRefresh(); mvToast(mv.st.bw && mv.st.bw.offline ? "Couldn't reach Bitwarden" : "Synced with Bitwarden"); }
}

function mvOpenLink(url) { mvPost("open-link", { url }); }
function mvServer() { return (mv.st && mv.st.bw && mv.st.bw.server) || (mv.form.server === "eu" ? "https://vault.bitwarden.eu" : "https://vault.bitwarden.com"); }

function mvBwBox(page, html) {
  mvStopTick();
  page.innerHTML = `<div class="mv-lock"><div class="mv-lock-box mv-bwbox">${html}</div></div>`;
  const f = page.querySelector("input:not([type=hidden])");
  if (f && !f.value) f.focus();
}

function mvDrawBw(page) {
  const v = mv.view, f = mv.form, j = mv.job || {};
  const logo = `<div class="mv-bwlogo">${MV_I.bw}</div>`;
  const err = `<div class="mv-err" id="mvErr">${mvEsc(mv.bwError || "")}</div>`;
  const back = `<button type="button" class="link-button" id="mvBwBack">Start over</button>`;
  if (v === "connect") {
    mvBwBox(page, `${logo}<h2>Connect your Bitwarden</h2><p>MyVault keeps your passwords in your Bitwarden account, so they sync to your phone and browsers too.</p>
      <div class="mv-field"><label for="mvBwEmail">Email</label><div class="mv-in"><input id="mvBwEmail" type="email" value="${mvEsc(f.email || "")}" autocomplete="off" spellcheck="false"></div></div>
      <div class="mv-field"><label for="mvBwPw">Master password</label><div class="mv-in"><input id="mvBwPw" type="password" autocomplete="off" spellcheck="false"></div></div>
      <div class="mv-field"><label for="mvBwServer">Where your account is</label><span class="mv-sel wide"><select id="mvBwServer"><option value="us" ${f.server !== "eu" && f.server !== "self" ? "selected" : ""}>bitwarden.com (US)</option><option value="eu" ${f.server === "eu" ? "selected" : ""}>bitwarden.eu (Europe)</option><option value="self" ${f.server === "self" ? "selected" : ""}>My own server</option></select>${MV_I.down}</span></div>
      ${f.server === "self" ? `<div class="mv-field"><label for="mvBwUrl">Server address</label><div class="mv-in"><input id="mvBwUrl" placeholder="https://vault.example.com" value="${mvEsc(f.custom || "")}" autocomplete="off" spellcheck="false"></div></div>` : ""}
      ${err}<button type="button" class="convert mv-bwgo" id="mvBwGo">Connect</button>
      <div class="mv-bwsmall">No Bitwarden account? <button type="button" class="link-button" id="mvBwNew">Make one free</button><br>VaultHub never saves your master password.<br>
      ${mv.connecting ? `<button type="button" class="link-button" id="mvBwNo">Back to MyVault</button>` : ""}</div>`);
    const grab = () => { f.email = $("mvBwEmail").value.trim(); f.server = $("mvBwServer").value; if ($("mvBwUrl")) f.custom = $("mvBwUrl").value.trim(); };
    $("mvBwServer").addEventListener("change", () => { grab(); mvDrawBw(page); });
    const go = async () => {
      grab();
      const pw = $("mvBwPw").value;
      $("mvBwGo").disabled = true;
      const r = await mvPost("bw-connect", { email: f.email, password: pw, server: f.server, custom: f.custom });
      if (!r.ok) { $("mvBwGo").disabled = false; return void ($("mvErr").textContent = r.error); }
      mvJobGo(r);
    };
    $("mvBwGo").addEventListener("click", go);
    page.querySelectorAll("input").forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }));
    $("mvBwNew").addEventListener("click", () => mvOpenLink((f.server === "eu" ? "https://vault.bitwarden.eu" : "https://vault.bitwarden.com") + "/#/register"));
    if ($("mvBwLocal")) $("mvBwLocal").addEventListener("click", () => { mv.view = ""; mv.localSetup = true; mv.bwError = ""; mvDraw(); });
    if ($("mvBwNo")) $("mvBwNo").addEventListener("click", () => { mv.view = ""; mv.connecting = false; mv.bwError = ""; mvLoad(true); });
    return;
  }
  if (v === "busy") {
    const dl = j.step === "download";
    const frac = dl && j.total ? Math.min(1, j.got / j.total) : 0;
    const title = dl ? "Getting Bitwarden ready" : j.step === "open" ? "Opening your vault" : "Signing in to Bitwarden";
    const text = dl ? "VaultHub is downloading Bitwarden's official tool and checking it. This only happens once." : "This takes a few seconds.";
    const small = dl && j.total ? `${Math.round(j.got / 1048576)} MB of ${Math.round(j.total / 1048576)} MB` : "";
    if ($("mvBwBar") && page.querySelector("h2").textContent === title) {
      $("mvBwBar").className = `mv-bwbar ${dl && j.total ? "" : "busy"}`;
      $("mvBwBar").firstChild.style.width = `${Math.round(frac * 100)}%`;
      $("mvBwBarText").textContent = small;
      return;
    }
    return mvBwBox(page, `${logo}<h2>${title}</h2><p>${text}</p><div class="mv-bwbar ${dl && j.total ? "" : "busy"}" id="mvBwBar"><i style="width:${Math.round(frac * 100)}%"></i></div><div class="mv-bwsmall" id="mvBwBarText">${small}</div>`);
  }
  if (v === "code") {
    const email = j.method === "email";
    mvBwBox(page, `${logo}<h2>${email ? "Check your email" : "Two-step login"}</h2><p>${email ? `Bitwarden sent a code to ${mvEsc(f.email)}.` : "Type the code from your authenticator app."}</p>
      <div class="mv-field"><div class="mv-in"><input id="mvBwCode" class="mono mv-bwcode" inputmode="numeric" maxlength="12" autocomplete="one-time-code"></div></div>
      ${err}<button type="button" class="convert mv-bwgo" id="mvBwGo">Continue</button>
      <div class="mv-bwsmall">${email ? `<button type="button" class="link-button" id="mvBwMail">Send a new code</button>` : `<button type="button" class="link-button" id="mvBwMail">Email me a code instead</button>`} · ${back}</div>`);
    const go = async () => {
      $("mvBwGo").disabled = true;
      const r = await mvPost("bw-more", { what: "code", code: $("mvBwCode").value, method: email ? "email" : "app" });
      if (!r.ok) { $("mvBwGo").disabled = false; return void ($("mvErr").textContent = r.error); }
      mvJobGo(r);
    };
    $("mvBwGo").addEventListener("click", go);
    $("mvBwCode").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    $("mvBwMail").addEventListener("click", async () => { const r = await mvPost("bw-more", { what: "send-email" }); if (!r.ok) return void ($("mvErr").textContent = r.error); mvJobGo(r, "email"); });
  } else if (v === "device") {
    mvBwBox(page, `${logo}<h2>Check your email</h2><p>Bitwarden sent a code to ${mvEsc(f.email)}, because this is a new PC for your account.</p>
      <div class="mv-field"><div class="mv-in"><input id="mvBwCode" class="mono mv-bwcode" inputmode="numeric" maxlength="12" autocomplete="one-time-code"></div></div>
      ${err}<button type="button" class="convert mv-bwgo" id="mvBwGo">Continue</button>
      <div class="mv-bwsmall"><button type="button" class="link-button" id="mvBwKey">No email? Use an API key instead</button> · ${back}</div>`);
    const go = async () => {
      $("mvBwGo").disabled = true;
      const r = await mvPost("bw-more", { what: "device", code: $("mvBwCode").value });
      if (!r.ok) { $("mvBwGo").disabled = false; return void ($("mvErr").textContent = r.error); }
      mvJobGo(r);
    };
    $("mvBwGo").addEventListener("click", go);
    $("mvBwCode").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    $("mvBwKey").addEventListener("click", () => { mv.view = "apikey"; mv.bwError = ""; mvDrawBw(page); });
  } else if (v === "apikey") {
    mvBwBox(page, `${logo}<h2>One more step</h2><p>Bitwarden wants to be sure this PC is yours. On Bitwarden's website, go to <b>Settings › Security › Keys</b>, press <b>View API key</b>, and paste both here.</p>
      <div class="mv-field"><label for="mvBwId">client_id</label><div class="mv-in"><input id="mvBwId" class="mono" placeholder="user.…" autocomplete="off" spellcheck="false"></div></div>
      <div class="mv-field"><label for="mvBwSecret">client_secret</label><div class="mv-in"><input id="mvBwSecret" class="mono" type="password" autocomplete="off" spellcheck="false"></div></div>
      ${err}<button type="button" class="convert mv-bwgo" id="mvBwGo">Continue</button>
      <div class="mv-bwsmall"><button type="button" class="link-button" id="mvBwSite">Open Bitwarden's website</button> · ${back}<br>The API key is only used once to sign in, and isn't saved.</div>`);
    const go = async () => {
      $("mvBwGo").disabled = true;
      const r = await mvPost("bw-more", { what: "apikey", clientId: $("mvBwId").value, clientSecret: $("mvBwSecret").value });
      if (!r.ok) { $("mvBwGo").disabled = false; return void ($("mvErr").textContent = r.error); }
      mvJobGo(r);
    };
    $("mvBwGo").addEventListener("click", go);
    page.querySelectorAll("input").forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }));
    $("mvBwSite").addEventListener("click", () => mvOpenLink(mvServer() + "/#/settings/security/security-keys"));
  }
  if ($("mvBwBack")) $("mvBwBack").addEventListener("click", async () => { await mvPost("bw-cancel"); mv.view = "connect"; mv.bwError = ""; mvDrawBw(page); });
}

async function mvJobGo(first, method) {
  mv.bwError = "";
  let j = first;
  for (;;) {
    mv.job = { ...j, method: method || j.method };
    if (j.done) break;
    if (mv.view !== "busy" || $("mvBwBar")) { mv.view = "busy"; mvDrawBw($("myvaultTab")); }
    await new Promise((ok) => setTimeout(ok, 400));
    const r = await mvPost("bw-job");
    if (!r.ok) { j = { done: true, error: r.error }; break; }
    j = r;
  }
  mv.job = { ...j, method: method || j.method };
  const page = $("myvaultTab");
  if (j.need) { mv.view = j.need; mv.bwError = j.error || ""; return mvDrawBw(page); }
  if (j.error) { mv.view = "connect"; mv.bwError = j.error; return mvDrawBw(page); }
  mv.view = ""; mv.connecting = false; mv.localSetup = false;
  mv.st = j.state; mvSideState();
  await mvRefresh();
  mvToast("Connected to Bitwarden", `${mv.items.length} thing${mv.items.length === 1 ? "" : "s"} in your vault`);
  if (mv.st.oldVault) setTimeout(mvMove, 600);
}

function mvDrawMaster(page) {
  const b = mv.st.bw || {};
  mvBwBox(page, `<div class="mv-lock-ic">${MV_I.lock}</div><h2>MyVault is locked</h2><p>Type your Bitwarden master password to open it.</p>
    <div class="mv-field"><div class="mv-in"><input id="mvMaster" type="password" autocomplete="off" spellcheck="false" style="text-align:center"></div></div>
    <div class="mv-err" id="mvErr"></div><button type="button" class="convert mv-bwgo" id="mvBwGo">Unlock</button>
    <div class="mv-bwsmall">Signed in as ${mvEsc(b.email)} · <button type="button" class="link-button" id="mvBwOut">Sign out</button></div>`);
  $("mvMaster").focus();
  const go = async () => {
    const btn = $("mvBwGo");
    btn.disabled = true; btn.textContent = "Opening…";
    const r = await mvPost("bw-unlock", { password: $("mvMaster").value });
    if (!r.ok) {
      if ($("mvBwGo")) { btn.disabled = false; btn.textContent = "Unlock"; $("mvErr").textContent = r.error; $("mvMaster").select(); }
      if (/signed out/i.test(r.error)) setTimeout(() => mvLoad(true), 1500);
      return;
    }
    mv.st = r; mvSideState();
    await mvRefresh();
    if (r.bw && !r.bw.pin && !mv.askedPin) { mv.askedPin = true; }
  };
  $("mvBwGo").addEventListener("click", go);
  $("mvMaster").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  $("mvBwOut").addEventListener("click", mvSignOut);
}

function mvSignOut() {
  mvAsk({
    title: "Sign out of Bitwarden?", text: "Your passwords stay safe in your Bitwarden account. You can connect again any time.", button: "Sign out", fields: [],
    onSubmit: async () => {
      const r = await mvPost("bw-signout");
      if (!r.ok) return r.error;
      mvCloseModal(); mv.st = r; mv.items = []; mv.view = ""; mvSideState(); mvDraw(); mvToast("Signed out of Bitwarden");
    },
  });
}

function mvQuickPinOn() {
  mvAsk({
    title: "Quick unlock with a PIN", text: "While VaultHub stays open, this PIN opens MyVault instead of your master password. After a restart it's the master password again.", button: "Turn on",
    fields: [{ id: "mvQp", label: "Pick a PIN (6 numbers)", pin: true }, { id: "mvQp2", label: "PIN again", pin: true }],
    onSubmit: async (v) => {
      if (!/^\d{6}$/.test(v.mvQp)) return "Your PIN is 6 numbers.";
      if (v.mvQp !== v.mvQp2) return "The PINs don't match.";
      const r = await mvPost("bw-pin", { pin: v.mvQp });
      if (!r.ok) return r.error;
      mv.st = r; mvCloseModal(); mvToast("Quick PIN is on", "Next time MyVault locks, your PIN opens it");
    },
  });
}

async function mvQuickPinOff() {
  const r = await mvPost("bw-pin", { off: true });
  if (r.ok) { mv.st = r; mvToast("Quick PIN is off"); const s = $("mvQuickPin"); if (s) { s.classList.remove("on"); s.setAttribute("aria-checked", "false"); } }
}

// ---- (3.3.0) folders
function mvFolderDialog(folder) {
  const m = mvAsk({
    title: folder ? "Folder" : "New folder", text: mv.st.mode === "bw" ? "Folders sync to Bitwarden on your phone too." : "Keep things sorted.", button: folder ? "Save" : "Make folder",
    fields: [{ id: "mvFolderName", label: "Name", type: "text" }],
    onSubmit: async (v) => {
      const r = await mvPost("folder-save", { id: folder ? folder.id : "", name: v.mvFolderName });
      if (!r.ok) return r.error;
      mvCloseModal(); if (!folder) mv.folder = r.folder.id;
      mvToast(folder ? "Folder renamed" : "Folder made", folder ? "" : "Open something and pick it to put it here");
      mvRefresh();
    },
  });
  if (folder) {
    $("mvFolderName").value = folder.name;
    const acts = m.querySelector(".mv-acts");
    acts.insertAdjacentHTML("afterbegin", `<button type="button" class="ghost-button mv-del" id="mvFolderDel">${MV_I.trash}Remove</button><span style="flex:1"></span>`);
    $("mvFolderDel").addEventListener("click", async () => {
      const b = $("mvFolderDel");
      if (!b.classList.contains("sure")) { b.classList.add("sure"); b.innerHTML = `${MV_I.trash}Remove folder?`; $("mvErr").textContent = "What's in it stays, just without a folder."; return; }
      b.disabled = true;
      const r = await mvPost("folder-delete", { id: folder.id });
      if (!r.ok) { b.disabled = false; return void ($("mvErr").textContent = r.error); }
      mvCloseModal(); mv.folder = "all"; mvToast("Folder removed"); mvRefresh();
    });
  }
}

// ---- (3.3.0) moving the old MyVault into Bitwarden
function mvMove() {
  const ask = mvAsk({
    title: "Move MyVault to Bitwarden", text: "Type the PIN of your old MyVault on this PC, and everything in it goes into your Bitwarden.", button: "Next",
    fields: [{ id: "mvMovePin", label: "Old MyVault PIN", pin: true }],
    onSubmit: async (v) => {
      const pin = v.mvMovePin;
      const r = await mvPost("move-preview", { pin });
      if (!r.ok) return r.error;
      const n = r.items.length;
      const m = mvModal(`<div class="mv-score"><div class="mv-bwlogo sm">${MV_I.bw}</div><div><h2>Move MyVault to Bitwarden</h2><p>You have ${n} thing${n === 1 ? "" : "s"} saved in the old MyVault on this PC.</p></div></div>
        ${n ? `<div class="mv-group mv-moving">${r.items.map((i) => `<div class="mv-row">${mvIconHtml(i)}<div class="mv-txt"><b>${mvEsc(i.name)}</b><span>${mvEsc(i.kind === "account" ? i.user || i.site : i.kind === "codes" ? "Codes" : "Note")}</span></div><i class="mv-cb on">${MV_I.check}</i></div>`).join("")}</div>` : ""}
        <div class="mv-note">${MV_I.shield}<span>2FA codes come along too, and MyVault keeps showing them. When it's done, the old MyVault is deleted from this PC.</span></div>
        <div class="mv-err" id="mvErr"></div>
        <div class="mv-acts"><button type="button" class="ghost-button" id="mvCancel">Not now</button><button type="button" class="convert" id="mvMoveGo">Move ${n} to Bitwarden</button></div>`, "mv-wide");
      $("mvCancel").addEventListener("click", () => mvCloseModal());
      $("mvMoveGo").addEventListener("click", async () => {
        const b = $("mvMoveGo"); b.disabled = true; b.textContent = "Moving…";
        const res = await mvPost("move", { pin });
        if (!res.ok) { b.disabled = false; b.textContent = `Move ${n} to Bitwarden`; return void ($("mvErr").textContent = res.error); }
        mv.st = res.state;
        if (res.failed.length) { b.disabled = false; b.textContent = "Try again"; return void ($("mvErr").textContent = `Couldn't move ${res.failed.join(", ")}. The old MyVault was kept.`); }
        mvCloseModal(); mvToast(`Moved ${res.moved} to Bitwarden`, "The old MyVault is gone from this PC"); mvRefresh();
      });
      void m;
    },
  });
  ask.querySelector(".mv-err").insertAdjacentHTML("afterend", `<div class="mv-bwsmall" style="margin:0 0 6px"><button type="button" class="link-button" id="mvOldDel">Forgot that PIN? Delete the old MyVault</button></div>`);
  $("mvOldDel").addEventListener("click", async () => {
    const b = $("mvOldDel");
    if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Press again to delete it for good (Bitwarden isn't touched)"; return; }
    const r = await mvPost("old-delete");
    if (!r.ok) return void ($("mvErr").textContent = r.error);
    mv.st = r; mvCloseModal(); mvToast("The old MyVault is deleted"); mvDrawList($("myvaultTab"));
  });
}

// ---- (3.3.0) lock when you go live
setInterval(() => {
  const live = mvLive();
  if (live && !mv.liveWas && mv.st && mv.st.open && (mv.st.prefs || {}).lockLive) {
    mvLockNow().then(() => mvToast("MyVault locked", "Because you went live"));
  }
  mv.liveWas = live;
}, 1500);

// ---- staying open only while you use it
["mousemove", "keydown", "mousedown", "wheel"].forEach((ev) => document.addEventListener(ev, () => {
  if (!mv.open || !mv.st || !mv.st.open) return;
  if (Date.now() - mv.lastTouch < 20000) return;
  mv.lastTouch = Date.now();
  mvPost("touch");
}, { passive: true }));

document.addEventListener("visibilitychange", () => {
  if (document.hidden && mv.st && mv.st.open && (mv.st.prefs || {}).lockMinimize) mvLockNow();
});

// Every few seconds: locked by itself (time ran out, or from the login pop-up)?
setInterval(() => { if (!document.hidden && (mv.open || (mv.st && mv.st.open))) mvLoad(); }, 5000);
// (3.6.1) not while minimized: checked again the moment you come back
document.addEventListener("visibilitychange", () => { if (!document.hidden && (mv.open || (mv.st && mv.st.open))) mvLoad(); });
mv.open = !!($("myvaultTab") && !$("myvaultTab").hidden); // (the app may have opened right on MyVault)
mvLoad(true);
