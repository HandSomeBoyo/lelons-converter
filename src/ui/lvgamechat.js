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
  return `<button type="button" class="lv-ghost lvgc-btn ${on ? "on" : ""}" id="lvGcOpen" title="See your chat on top of the game you're playing"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2.5"/><path d="M8 21h8M12 17v4"/><path d="M6.5 13.5h5M6.5 10.5h7.5"/></svg>Chat overlay${on ? `<i class="lvgc-dot"></i>` : ""}</button>`;
}

function lvgcHtml() {
  const s = LVGC.state, look = s.look || {};
  const seg = (k, items) => `<div class="lvgc-seg" data-k="${k}">${items.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(look[k]) === String(v) ? "on" : ""}">${t}</button>`).join("")}</div>`;
  return `
    <div class="lvgc-head">
      <div><b>Chat overlay</b><small>Shows your chat on top of your game. Clicks go through to the game.</small></div>
      <button type="button" class="lvgc-switch ${s.on ? "on" : ""}" id="lvGcOn" role="switch" aria-checked="${s.on}" title="${s.on ? "Turn off" : "Turn on"}"><i></i></button>
    </div>
    <div class="lvgc-row"><span>Size</span>${seg("size", [["s", "Small"], ["m", "Medium"], ["l", "Big"]])}</div>
    <div class="lvgc-row"><span>Background</span>${seg("bg", [["dark", "Dark box"], ["soft", "Light box"], ["none", "Just a shadow"]])}</div>
    <label class="lvgc-check"><span>Show follows, subs and raids in it too</span><button type="button" class="lvgc-switch sm ${look.alerts !== false ? "on" : ""}" id="lvGcAlerts" role="switch" aria-checked="${look.alerts !== false}"><i></i></button></label>
    <div class="lvgc-check"><span>Fade out messages after</span><span class="lvgc-secs ${look.fade ? "" : "off"}"><input type="number" id="lvGcSecs" min="1" max="3600" value="${look.fade || 10}" ${look.fade ? "" : "disabled"}>s</span><button type="button" class="lvgc-switch sm ${look.fade ? "on" : ""}" id="lvGcFade" role="switch" aria-checked="${!!look.fade}"><i></i></button></div>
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
  pop.addEventListener("change", lvgcSecsChanged);
  await lvgcApi();
  lvgcDraw();
}

async function lvgcClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  let res;
  if (b.id === "lvGcOn") res = await lvgcApi({ on: !LVGC.state.on });
  else if (b.id === "lvGcFade") {
    const v = (LVGC.state.look || {}).fade ? 0 : lvgcSecs();
    LVGC.state.look = { ...(LVGC.state.look || {}), fade: v };
    lvgcDraw();
    res = await lvgcApi({ fade: v });
  } else if (b.id === "lvGcAlerts") {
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
  if (res && !res.ok && typeof lvToast === "function") lvToast({ title: "Can't show the chat overlay", text: res.error || "Try again.", quiet: true });
  lvgcDraw();
}

// (3.6.0) It was on when you closed VaultHub: put it back.
(async () => {
  const res = await lvgcApi();
  if (res && res.wanted && !res.on) { await lvgcApi({ on: true }); lvgcDraw(); }
})();

// (3.6.0) Type any number of seconds
function lvgcSecs() {
  const n = Math.round(Number((document.getElementById("lvGcSecs") || {}).value) || 10);
  return Math.max(1, Math.min(3600, n));
}

async function lvgcSecsChanged(e) {
  if (e.target.id !== "lvGcSecs") return;
  const v = lvgcSecs();
  e.target.value = v;
  LVGC.state.look = { ...(LVGC.state.look || {}), fade: v };
  await lvgcApi({ fade: v });
}
