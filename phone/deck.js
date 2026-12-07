// (phone 1.7) The Live tab in three parts: Deck (big buttons: clip, mic, ad, scenes), Dashboard (Twitch
// numbers, stream health, chat with mod buttons) and Mixer (your PC's Audio page: volumes, mutes, A/B).
// The Deck and the Mixer go through your PC (pclink.js); the ad and the mod buttons go straight to Twitch.
"use strict";

const DK = { sub: store.get("lvSub", "deck"), drag: false, hold: 0 };

// What the PC told us last (pclink.js keeps PCL.pcs fresh while the Live tab is open).
const pcStatus = () => { const pc = pcPick(); return (pc && pc.status) || {}; };

function lvSubHtml() {
  return `<div class="seg lv-seg">${[["deck", "Deck"], ["dash", "Dashboard"], ["mix", "Mixer"]]
    .map(([k, n]) => `<button data-lvsub="${k}" class="${DK.sub === k ? "on" : ""}">${n}</button>`).join("")}</div>`;
}

// ---------------------------------------------------------------- Deck

const DKI = {
  clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16v12H4z"/><path d="M4 7l3-4h3l-3 4M11 7l3-4h3l-3 4"/></svg>',
  ad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 15l2-6 2 6M8.7 13h2.6M15 9v6h1a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v4l3 2"/></svg>',
};

function deckMic(st) {
  const a = st.audio;
  return a && !a.error ? (a.inputs || []).find((d) => d.default) || null : null;
}

function deckHtml() {
  const pc = pcPick();
  const st = pcStatus();
  const o = st.obs || {};
  const mic = deckMic(st);
  const busy = (k) => (PCL.busy[k] ? " busy" : "");
  const pcOff = !pc;
  const obsOk = !!o.connected;
  const sub = (on, off) => (pcOff ? (PCL.pcs ? "PC is off" : "...") : on || off);
  const tile = (cls, key, icon, name, small, dis) => `<button class="dk ${cls}${busy(key)}" data-deck="${key}"${dis ? " disabled" : ""}><span class="dk-i">${icon}</span><b>${name}</b><span class="xs">${small}</span></button>`;
  const tiles = [
    tile("dk-clip", "clip", DKI.clip, "Clip that", sub("Saves the last moments"), pcOff),
    tile(mic && mic.muted ? "dk-off" : "dk-mic", "mic", mic && mic.muted ? OI.off : OI.mic, mic && mic.muted ? "Mic muted" : "Mic on",
      sub(mic ? (mic.muted ? "Tap to turn on" : "Tap to mute") : st.audio ? "No mic found" : "Looking..."), pcOff || !mic),
    tile("dk-ad", "ad", DKI.ad, "Run ad", LV.token ? (LV.stream ? "Pick a length" : "Only while live") : "Sign in to Twitch", false),
    tile(o.stream ? "live" : "", "stream", OI.live, o.stream ? "End stream" : "Go live", sub(obsOk ? (o.stream ? "You're live" : "Offline") : o.error ? "OBS not open" : "Asking OBS..."), pcOff || !obsOk),
    tile(o.record ? "rec" : "", "record", OI.rec, o.record ? "Stop" : "Record", sub(obsOk ? (o.record ? (o.recordPaused ? "Paused" : "Recording") : "Not recording") : "OBS not open"), pcOff || !obsOk),
    o.replay ? tile("", "replay", DKI.replay, "Save replay", "OBS replay buffer", pcOff) : "",
  ].join("");
  const scenes = obsOk && (o.scenes || []).length
    ? `<div class="obs-lbl">Scenes</div><div class="dk-scenes">${o.scenes.map((s) => `<button class="${s === o.scene ? "on" : ""}${busy("scene:" + s)}" data-obs-scene="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : "";
  const note = pcOff ? `<div class="sm muted dk-note">${PCL.pcs ? "Open VaultHub on your PC to use the deck. Minimized is fine." : "Looking for your PC..."}</div>` : "";
  return `<div id="deckCard">${note}<div class="dk-grid">${tiles}</div>${scenes}</div>`;
}

function adSheet() {
  if (!LV.token) return twitchSignIn();
  if (!LV.stream) return toast("Ads only run while you're live.");
  const sheet = bSheet("Run an ad", `<div class="sm muted sheet-sub">Your viewers see ads for this long. Twitch may shorten it.</div>
    <div class="dk-len">${[30, 60, 90, 120, 180].map((s) => `<button class="btn2" data-adlen="${s}">${s < 60 ? s + " s" : s / 60 + " min"}</button>`).join("")}</div>`);
  sheet.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-adlen]");
    if (!b) return;
    sheet.remove();
    try {
      const r = await helix("channels/commercial", { method: "POST", body: { broadcaster_id: LV.me.user_id, length: +b.dataset.adlen } });
      const d = (r.data || [])[0] || {};
      toast(d.message || `Ad break started (${b.dataset.adlen} seconds).`);
      liveLoad();
    } catch (err) { toast(err.message); }
  });
}

async function deckDo(key) {
  const st = pcStatus();
  if (key === "ad") return adSheet();
  if (key === "stream" || key === "record" || key === "replay") {
    return deckObs(key, st.obs || {});
  }
  const pc = pcPick();
  if (!pc || PCL.busy[key]) return;
  PCL.busy[key] = true;
  const mic = deckMic(st);
  if (key === "mic" && mic) mic.muted = !mic.muted;  // show it straight away
  deckRefresh();
  try {
    const said = await pcDo(pc, "obs", key === "clip" ? { action: "deck-clip" } : { action: "deck-mic", muted: mic ? mic.muted : true });
    if (key === "clip") toast(said);
  } catch (e) { toast(e.message); if (key === "mic" && mic) mic.muted = !mic.muted; }
  delete PCL.busy[key];
  pcList(true).then(lvPcRefresh);
}

function deckObs(key, o) {
  if (key === "stream") {
    const on = !o.stream;
    const sheet = bSheet(on ? "Go live now?" : "End the stream?", `<div class="sm muted sheet-sub">${on
      ? "OBS starts streaming with the scene you have on now." : "OBS stops streaming. Your viewers see the stream end."}</div>
      <button class="btn ${on ? "" : "red"}" data-yes>${on ? "Go live" : "End stream"}</button>`);
    sheet.querySelector("[data-yes]").onclick = () => { sheet.remove(); obsDo("stream", { action: "stream", on }, (x) => { x.stream = on; }); };
    return;
  }
  if (key === "record") return obsDo("record", { action: "record" }, (x) => { x.record = !x.record; x.recordPaused = false; });
  return obsDo("replay", { action: "replay-save" }).then((ok) => { if (ok) toast("Replay saved on your PC."); });
}

function deckRefresh() { const el = $("#deckCard"); if (el) el.outerHTML = deckHtml(); }

// ---------------------------------------------------------------- Dashboard: stream health from OBS

function healthHtml() {
  const h = pcStatus().health;
  if (!h || !h.streaming) return '<div id="healthCard"></div>';
  const bad = h.reconnecting || h.droppedPct >= 5;
  const warn = !bad && (h.droppedPct >= 1 || h.laggedPct >= 2 || (h.warnings || []).length);
  const word = bad ? "Having trouble" : warn ? "A bit shaky" : "Looking good";
  const cls = bad ? "bad" : warn ? "warn" : "good";
  return `<div id="healthCard"><div class="lbl">Stream health</div><div class="card hl ${cls}">
    <div class="row between"><b class="row hl-w"><span class="hl-dot"></span>${word}</b><span class="sm muted">from OBS</span></div>
    <div class="hl-nums"><div><b>${(h.bitrate / 1000).toFixed(1)}</b><span>Mbps</span></div><div><b>${h.droppedPct}%</b><span>dropped</span></div>
      <div><b>${h.fps}</b><span>fps</span></div>${h.cpu != null ? `<div><b>${h.cpu}%</b><span>CPU</span></div>` : ""}</div>
    ${(h.warnings || []).length ? `<div class="sm hl-tip">${esc(h.warnings[0])}</div>` : ""}</div></div>`;
}

// ---------------------------------------------------------------- Dashboard: mod buttons on chat lines

const MOD_SCOPES = ["moderator:manage:chat_messages", "moderator:manage:banned_users"];

function modSheet(line) {
  const m = LV.chat.find((x) => x.id === line.dataset.mid);
  if (!m || !m.uid || m.uid === (LV.me && LV.me.user_id)) return;
  const can = MOD_SCOPES.every((s) => (LV.scopes || []).includes(s));
  const sheet = bSheet(m.name, `<div class="sm muted sheet-sub mod-said">"${esc(m.text)}"</div>${can ? `
    <button class="btn2 mod-b" data-mod="delete">Delete this message</button>
    <button class="btn2 mod-b" data-mod="timeout">Time out for 10 minutes</button>
    <button class="btn2 mod-b red" data-mod="ban">Ban from your chat</button>` : `
    <div class="sm muted sheet-sub">To delete messages and time out or ban people, sign in to Twitch once more (Twitch asks you to allow it).</div>
    <button class="btn" data-mod="signin">Sign in to Twitch again</button>`}`);
  sheet.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-mod]");
    if (!b) return;
    const a = b.dataset.mod, id = LV.me.user_id;
    if (a === "signin") return twitchSignIn();
    if (a === "ban" && !b.dataset.sure) { b.dataset.sure = "1"; b.textContent = `Tap again to ban ${m.name}`; return; }
    sheet.remove();
    try {
      if (a === "delete") {
        await helix(`moderation/chat?broadcaster_id=${id}&moderator_id=${id}&message_id=${encodeURIComponent(m.id)}`, { method: "DELETE" });
        twGone((x) => x.id === m.id);
        toast("Message deleted.");
      } else {
        await helix(`moderation/bans?broadcaster_id=${id}&moderator_id=${id}`, { method: "POST",
          body: { data: { user_id: m.uid, ...(a === "timeout" ? { duration: 600 } : {}), reason: "From VaultHub" } } });
        twGone((x) => x.uid === m.uid);
        toast(a === "timeout" ? `${m.name} is timed out for 10 minutes.` : `${m.name} is banned.`);
      }
    } catch (err) { toast(err.message); }
  });
}

// A message (or everything someone said) was removed: grey it out on the phone too.
function twGone(match) {
  LV.chat.forEach((x) => { if (match(x)) x.gone = true; });
  document.querySelectorAll("#lvChat [data-mid]").forEach((el) => {
    const m = LV.chat.find((x) => x.id === el.dataset.mid);
    if (m && m.gone) el.classList.add("gone");
  });
}

// ---------------------------------------------------------------- Mixer

const MXI = {
  spk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>',
  spkOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
};

function mixRow(x, kind, letters) {
  const pct = Math.round((x.volume || 0) * 100);
  const key = kind === "app" ? x.key : x.id;
  const icon = kind === "in" ? (x.muted ? OI.off : OI.mic) : x.muted ? MXI.spkOff : MXI.spk;
  const ab = kind === "app" && Object.keys(letters).length > 1 && x.key !== "system"
    ? `<div class="mx-ab">${Object.entries(letters).map(([id, l]) => `<button class="${x.dev === id ? "on" : ""}" data-mxroute="${esc(id)}" data-key="${esc(x.key)}">${l}</button>`).join("")}</div>` : "";
  const letter = kind === "out" && letters[x.id] ? `<span class="mx-l">${letters[x.id]}</span>` : "";
  return `<div class="mx ${x.muted ? "muted" : ""}" data-mxkind="${kind}" data-mxkey="${esc(key)}">
    <div class="row mx-top"><button class="mx-mute" data-mxmute aria-label="${x.muted ? "Unmute" : "Mute"}">${icon}</button>
      <b class="grow one">${letter}${esc(x.name || "Sound")}</b><span class="mx-pct">${x.muted ? "Muted" : pct + "%"}</span></div>
    <input class="mx-sl" type="range" min="0" max="100" value="${pct}" style="--v:${pct}%" aria-label="${esc(x.name)} volume">${ab}</div>`;
}

function mixHtml() {
  const pc = pcPick();
  const a = pcStatus().audio;
  const wrap = (inner) => `<div id="mixCard">${inner}</div>`;
  if (!PCL.pcs) return wrap('<div class="spin"></div>');
  if (!pc) return wrap('<div class="card obs sm muted">Open VaultHub on your PC to control its sound from here. Minimized is fine.</div>');
  if (!a) return wrap(`<div class="card obs sm muted">Asking ${esc(pc.name)} about its sound... (needs VaultHub 3.11 or newer on your PC)</div>`);
  if (a.error) return wrap(`<div class="card obs sm muted">${esc(a.error)}</div>`);
  const letters = {};
  (a.outputs || []).forEach((d, i) => { letters[d.id] = "ABCDEF"[i]; });
  const grp = (title, items, kind) => items.length ? `<div class="lbl">${title}</div><div class="card mx-card">${items.map((x) => mixRow(x, kind, letters)).join("")}</div>` : "";
  const o = pcStatus().obs || {};
  return wrap(`${(a.presets || []).length ? `<div class="mx-pre">${a.presets.map((p) => `<button class="${p.id === a.preset ? "on" : ""}" data-mxpreset="${esc(p.id)}">${esc(p.name)}</button>`).join("")}</div>` : ""}
    ${grp("Mics", a.inputs || [], "in")}
    ${grp("Apps", a.apps || [], "app")}
    ${grp((a.outputs || []).length > 1 ? "Outputs (A, B: where you hear each app)" : "Output", a.outputs || [], "out")}
    ${o.connected && (o.inputs || []).length ? `<div class="lbl">In OBS</div><div class="card obs"><div class="obs-mix">${o.inputs.map((i) => `<button class="obs-in ${i.muted ? "muted" : ""}" data-obs-mute="${esc(i.name)}">
        <span class="obs-mic">${i.muted ? OI.off : OI.mic}</span><span class="grow one">${esc(i.name)}</span><span class="xs">${i.muted ? "Muted" : "On"}</span></button>`).join("")}</div></div>` : ""}`);
}

function mixFind(el) {
  const row = el.closest("[data-mxkind]");
  const a = pcStatus().audio || {};
  const kind = row.dataset.mxkind, key = row.dataset.mxkey;
  const list = kind === "app" ? a.apps : kind === "in" ? a.inputs : a.outputs;
  return { row, kind, key, x: (list || []).find((x) => (kind === "app" ? x.key : x.id) === key) };
}

async function mixSend(data, key) {
  const pc = pcPick();
  if (!pc) return;
  PCL.busy["mx:" + key] = true;
  try { await pcDo(pc, "obs", { action: "audio-set", ...data }); } catch (e) { toast(e.message); }
  delete PCL.busy["mx:" + key];
  pcList(true).then(lvPcRefresh);
}

function mixRefresh() {
  const el = $("#mixCard");
  if (!el || DK.drag || Object.keys(PCL.busy).some((k) => k.startsWith("mx:"))) return;
  const html = mixHtml();
  if (el.outerHTML !== html) el.outerHTML = html;
}

document.addEventListener("input", (e) => {
  if (!e.target.classList.contains("mx-sl")) return;
  DK.drag = true;
  const v = +e.target.value;
  e.target.style.setProperty("--v", v + "%");
  const f = mixFind(e.target);
  if (f.x) { f.x.volume = v / 100; f.row.querySelector(".mx-pct").textContent = f.x.muted ? "Muted" : v + "%"; }
});
document.addEventListener("change", (e) => {
  if (!e.target.classList.contains("mx-sl")) return;
  DK.drag = false;
  const f = mixFind(e.target);
  const v = +e.target.value / 100;
  mixSend(f.kind === "app" ? { what: "app", key: f.key, volume: v } : { what: "dev", id: f.key, volume: v }, f.key);
});

// ---------------------------------------------------------------- refresh + clicks

// Called every 2 s while the Live tab is open (pclink.js obsLoop).
function lvPcRefresh() {
  if (S.tab !== "live" || S.view) return;
  if (DK.sub === "deck") deckRefresh();
  else if (DK.sub === "mix") mixRefresh();
  else { const h = $("#healthCard"); if (h) { const html = healthHtml(); if (h.outerHTML !== html) h.outerHTML = html; } }
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-lvsub],[data-deck],[data-mxmute],[data-mxroute],[data-mxpreset],#lvChat [data-mid]");
  if (!t) return;
  if (t.dataset.lvsub) {
    if (DK.sub === t.dataset.lvsub) return;
    DK.sub = t.dataset.lvsub; store.set("lvSub", DK.sub);
    document.body.dataset.lvsub = DK.sub;
    return render();
  }
  if (t.dataset.deck) return deckDo(t.dataset.deck);
  if (t.dataset.mid !== undefined) return modSheet(t);
  if (t.dataset.mxpreset) {
    const a = pcStatus().audio;
    if (a) a.preset = t.dataset.mxpreset;
    document.querySelectorAll("[data-mxpreset]").forEach((b) => b.classList.toggle("on", b === t));
    return mixSend({ what: "preset", id: t.dataset.mxpreset }, "preset");
  }
  if (t.dataset.mxroute) {
    const a = pcStatus().audio || {};
    const x = (a.apps || []).find((y) => y.key === t.dataset.key);
    if (x) x.dev = t.dataset.mxroute;
    t.parentNode.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === t));
    return mixSend({ what: "route", key: t.dataset.key, id: t.dataset.mxroute }, t.dataset.key);
  }
  if (t.dataset.mxmute !== undefined) {
    const f = mixFind(t);
    if (!f.x) return;
    f.x.muted = !f.x.muted;
    f.row.outerHTML = mixRow(f.x, f.kind, Object.fromEntries(((pcStatus().audio || {}).outputs || []).map((d, i) => [d.id, "ABCDEF"[i]])));
    return mixSend(f.kind === "app" ? { what: "app", key: f.key, muted: f.x.muted } : { what: "dev", id: f.key, muted: f.x.muted }, f.key);
  }
});
document.body.dataset.lvsub = DK.sub;
