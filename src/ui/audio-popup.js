// (3.7.0) The volume pop-up by the clock: click VaultHub's icon there for a slider for each app. Just the
// volumes, nothing else (the user asked for that). Click an app's icon to mute it. See audiomix.py.
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10"/></svg>';
const MUTED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
const EAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.5"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.5"/></svg>';
const BOX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3.5" width="12" height="17" rx="2.5"/><circle cx="12" cy="14" r="3"/><circle cx="12" cy="7.5" r=".8" fill="currentColor"/></svg>';
const v = { m: null, sig: "", drag: "", sent: 0, timer: 0, at: 0, wait: 0 };

async function post(path, body) {
  try {
    const r = await fetch("/api/audio-" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    return await r.json();
  } catch { return { ok: false }; }
}

function row(a) {
  const pct = Math.round((a.volume || 0) * 100);
  const face = a.icon ? `<img src="${esc(a.icon)}" alt="">` : a.key === "system" ? SPEAKER : esc((a.name || "?").slice(0, 1).toUpperCase());
  return `<div class="r${a.muted ? " muted-row" : ""}" data-key="${esc(a.key)}">
    <button class="ic${a.muted ? " muted" : ""}" title="${a.muted ? "Unmute" : "Mute"} ${esc(a.name)}">${face}</button>
    <div class="body"><div class="top"><span class="nm" title="${esc(a.name)}">${esc(a.name)}</span><span class="v">${pct}</span></div>
    <input type="range" min="0" max="100" value="${pct}" style="--v:${pct}%" aria-label="${esc(a.name)} volume"></div></div>`;
}

function draw() {
  const m = v.m;
  if (!m) return;
  const names = m.names || {};
  const apps = (m.apps || []).map((a) => ({ ...a, name: names[a.key] || a.name }));
  const sig = JSON.stringify([m.device, m.master, apps.map((a) => [a.key, a.name, a.icon.length, a.muted, Math.round(a.volume * 100)])]);
  if (sig === v.sig || v.drag) return;
  v.sig = sig;
  const d = m.device || {}, mm = m.master, pct = mm ? Math.round(mm.volume * 100) : 0;
  const ear = /head(phone|set)|ørepl|hodetelef/i.test((d.name || "") + (d.full || ""));
  $("vp").innerHTML = `<div class="main${mm && mm.muted ? " muted-row" : ""}" data-key="@master">
      <div class="hd"><span class="dev">${ear ? EAR : BOX}</span><div class="t"><b>${esc(d.name || "No sound device")}</b><small>${esc(d.detail || "")}</small></div>
        ${mm ? `<span class="big"><span class="v">${pct}</span><i>%</i></span>` : ""}</div>
      ${mm ? `<div class="mrow"><button class="mute${mm.muted ? " on" : ""}" title="${mm.muted ? "Unmute" : "Mute"}">${mm.muted ? MUTED : SPEAKER}</button>
        <input type="range" min="0" max="100" value="${pct}" style="--v:${pct}%" aria-label="Main volume"></div>` : ""}
    </div>
    <div class="apps">${apps.length ? apps.map(row).join("") : `<div class="none">No app is playing sound right now.</div>`}</div>`;
  const h = Math.ceil($("vp").getBoundingClientRect().height);
  if (Math.abs(h - v.sent) > 2) { v.sent = h; post("popup-size", { height: h }); }
}

async function look() {
  const res = await post("popup", {});
  if (res && res.ok) { v.m = res; draw(); }
}

function send(key, volume) {
  clearTimeout(v.wait);
  const go = () => { v.at = Date.now(); post(key === "@master" ? "master" : "app", key === "@master" ? { volume } : { key, volume }); };
  if (Date.now() - v.at > 40) go(); else v.wait = setTimeout(go, 40);
}

document.addEventListener("input", (e) => {
  const r = e.target.closest(".r, .main");
  if (!r) return;
  v.drag = r.dataset.key;
  e.target.style.setProperty("--v", e.target.value + "%");
  r.querySelector(".v").textContent = e.target.value;
  send(r.dataset.key, +e.target.value / 100);
});
document.addEventListener("change", () => { setTimeout(() => { v.drag = ""; look(); }, 400); });
document.addEventListener("click", async (e) => {
  const b = e.target.closest(".ic, .mute");
  if (!b) return;
  const key = b.closest(".r, .main").dataset.key;
  const a = key === "@master" ? v.m.master : v.m.apps.find((x) => x.key === key);
  if (!a) return;
  await post(key === "@master" ? "master" : "app", key === "@master" ? { muted: !a.muted } : { key, muted: !a.muted });
  look();
});
// The mouse wheel works on a slider without clicking it first (like Windows' own volume).
document.addEventListener("wheel", (e) => {
  const r = e.target.closest(".r, .main");
  if (!r) return;
  e.preventDefault();
  const range = r.querySelector("input");
  range.value = Math.max(0, Math.min(100, +range.value + (e.deltaY < 0 ? 2 : -2)));
  range.dispatchEvent(new Event("input", { bubbles: true }));
  clearTimeout(v.timer);
  v.timer = setTimeout(() => { v.drag = ""; look(); }, 500);
}, { passive: false });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") post("popup-hide"); });

if (window.chrome && window.chrome.webview) window.chrome.webview.addEventListener("message", (e) => { if (e.data === "bubble:show") { v.sig = ""; look(); } });
look();
setInterval(() => { if (!document.hidden) look(); }, 1500);
