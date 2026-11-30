// (3.6.0) Chat over your game: your stream's chat on YOUR screen, on top of the game you're playing.
// No window around it, see-through, and clicks go straight through to the game. Ctrl+Shift+C hides it.
// (Viewers' chat on stream is a different thing: Alerts > Chat on your stream > Add to OBS.)
const LVGC = { state: { on: false, move: false, look: { size: "m", fade: 30 } } };

async function lvgcApi(body) {
  const res = await api("/api/live-gamechat", body || {}).catch(() => null);
  if (res) LVGC.state = res;
  return res;
}

function lvgcButton() {
  const on = LVGC.state.on;
  return `<button type="button" class="lv-ghost lvgc-btn ${on ? "on" : ""}" id="lvGcOpen" title="See your chat on top of the game you're playing"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2.5"/><path d="M8 21h8M12 17v4"/><path d="M6.5 13.5h5M6.5 10.5h7.5"/></svg>Chat over game${on ? `<i class="lvgc-dot"></i>` : ""}</button>`;
}

function lvgcHtml() {
  const s = LVGC.state, look = s.look || {};
  const seg = (k, items) => `<div class="lvgc-seg" data-k="${k}">${items.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(look[k]) === String(v) ? "on" : ""}">${t}</button>`).join("")}</div>`;
  return `
    <div class="lvgc-head">
      <div><b>Chat over game</b><small>Shows your chat on top of your game. Clicks go through to the game.</small></div>
      <button type="button" class="lvgc-switch ${s.on ? "on" : ""}" id="lvGcOn" role="switch" aria-checked="${s.on}" title="${s.on ? "Turn off" : "Turn on"}"><i></i></button>
    </div>
    <div class="lvgc-row"><span>Size</span>${seg("size", [["s", "Small"], ["m", "Medium"], ["l", "Big"]])}</div>
    <div class="lvgc-row"><span>Background</span>${seg("bg", [["dark", "Dark box"], ["soft", "Light box"], ["none", "Just a shadow"]])}</div>
    <label class="lvgc-check"><span>Show follows, subs and raids in it too</span><button type="button" class="lvgc-switch sm ${look.alerts !== false ? "on" : ""}" id="lvGcAlerts" role="switch" aria-checked="${look.alerts !== false}"><i></i></button></label>
    <div class="lvgc-row"><span>Messages go after</span>${seg("fade", [[15, "15s"], [30, "30s"], [60, "1 min"], [0, "Never"]])}</div>
    <button type="button" class="lvgc-move" id="lvGcMove" ${s.on ? "" : "disabled"}>${s.move ? "Done moving" : "Move and size it"}</button>
    <p class="lvgc-tip"><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>C</kbd> hides it and shows it again, even in a game.${s.keyTaken ? " <b>Another program uses that key right now.</b>" : ""}<br>Can't see it in a game? Set the game to <b>Borderless</b> or <b>Windowed</b> in its settings.</p>`;
}

function lvgcDraw() {
  const pop = document.getElementById("lvGcPop");
  if (pop) pop.innerHTML = lvgcHtml();
  const btn = document.getElementById("lvGcOpen");
  if (btn) {
    btn.classList.toggle("on", !!LVGC.state.on);
    const dot = btn.querySelector(".lvgc-dot");
    if (LVGC.state.on && !dot) btn.insertAdjacentHTML("beforeend", `<i class="lvgc-dot"></i>`);
    if (!LVGC.state.on && dot) dot.remove();
  }
}

function lvgcClose() {
  const pop = document.getElementById("lvGcPop");
  if (pop) { pop.classList.add("out"); setTimeout(() => pop.remove(), 160); }
  document.removeEventListener("mousedown", lvgcOutside, true);
}

function lvgcOutside(e) {
  if (!e.target.closest("#lvGcPop, #lvGcOpen")) lvgcClose();
}

async function lvgcOpen(e) {
  if (document.getElementById("lvGcPop")) return lvgcClose();
  const btn = e.currentTarget, box = btn.getBoundingClientRect();
  const pop = document.createElement("div");
  pop.id = "lvGcPop";
  pop.className = "lvgc-pop";
  pop.style.top = Math.round(box.bottom + 8) + "px";
  pop.style.left = Math.round(Math.max(12, Math.min(box.left, innerWidth - 352))) + "px";
  document.body.append(pop);
  pop.innerHTML = lvgcHtml();
  document.addEventListener("mousedown", lvgcOutside, true);
  pop.addEventListener("click", lvgcClick);
  await lvgcApi();
  lvgcDraw();
}

async function lvgcClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  let res;
  if (b.id === "lvGcOn") res = await lvgcApi({ on: !LVGC.state.on });
  else if (b.id === "lvGcAlerts") {
    const v = !((LVGC.state.look || {}).alerts !== false);
    LVGC.state.look = { ...(LVGC.state.look || {}), alerts: v };
    lvgcDraw();
    res = await lvgcApi({ alerts: v });
  } else if (b.id === "lvGcMove") res = await lvgcApi({ move: !LVGC.state.move });
  else if (b.parentElement.classList.contains("lvgc-seg")) {
    const k = b.parentElement.dataset.k, v = k === "fade" ? Number(b.dataset.v) : b.dataset.v;
    LVGC.state.look = { ...(LVGC.state.look || {}), [k]: v };
    lvgcDraw();
    res = await lvgcApi({ [k]: v });
  }
  if (res && !res.ok && typeof lvToast === "function") lvToast({ title: "Can't show the chat over your game", text: res.error || "Try again.", quiet: true });
  lvgcDraw();
}

// (3.6.0) It was on when you closed VaultHub: put it back.
(async () => {
  const res = await lvgcApi();
  if (res && res.wanted && !res.on) { await lvgcApi({ on: true }); lvgcDraw(); }
})();
