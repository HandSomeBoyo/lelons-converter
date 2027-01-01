// (2.37.0) Remote: use your own PCs from anywhere (screen, sound, mouse and keyboard). Only for the owner.
// This is the side you sit at. The PC you control runs remote-host.js in a hidden window (see remote.py).

const rdIc = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const RD_ICONS = {
  pc: rdIc('<rect x="3" y="4" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 16v4"/>'),
  laptop: rdIc('<rect x="4.5" y="5" width="15" height="10" rx="2"/><path d="M2.5 18.5h19"/>'),
  plus: rdIc('<path d="M12 5v14M5 12h14"/>'),
  play: rdIc('<path d="M8 5.5v13l10.5-6.5z"/>'),
  moon: rdIc('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  shield: rdIc('<path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6z"/><path d="m9 12 2 2 4-4"/>'),
  lock: rdIc('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  key: rdIc('<rect x="2.5" y="6.5" width="19" height="11" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>'),
  eye: rdIc('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  sound: rdIc('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  mute: rdIc('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
  gear: rdIc('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.2 6.2l2.1 2.1M17.7 15.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 17.8l2.1-2.1M17.7 8.3l2.1-2.1"/>'),
  game: rdIc('<rect x="2.5" y="7" width="19" height="11" rx="4"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.5" r=".9" fill="currentColor"/><circle cx="17.5" cy="13.5" r=".9" fill="currentColor"/>'),
  full: rdIc('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  x: rdIc('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: rdIc('<path d="M15 5l-7 7 7 7"/>'),
  size: rdIc('<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>'),
  mons: rdIc('<rect x="2.5" y="5" width="11" height="8" rx="1.5"/><rect x="10.5" y="9" width="11" height="8" rx="1.5"/>'),
  dots: rdIc('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>'),
  clock: rdIc('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  bolt: rdIc('<path d="M13 2.5 4.5 14H11l-1 7.5L18.5 10H12z"/>'),
  check: rdIc('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 2.6),
  phone: rdIc('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  plug: rdIc('<path d="M9 2.5v5M15 2.5v5M6 7.5h12v3.5a6 6 0 0 1-12 0zM12 17v4.5"/>'),
  wifi: rdIc('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M9 16a4.5 4.5 0 0 1 6 0M12 19.5h.01"/>'),
  link: rdIc('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  remote: rdIc('<rect x="3" y="4" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 16v4"/><path d="m10 8.5 4 1.5-1.7.7-.7 1.7z" fill="currentColor"/>'),
};
const rdEsc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const rd = {
  info: null, devices: [], after: 0, timer: 0, open: false, keys: null, error: "", lastHello: 0,
  conn: null, // the connection to the PC you control
  asking: null, // a PC that wants to control THIS PC (you answer here)
};

// (3.1.2) The owner and admins (each only with the PCs on their own account).
function rdIsOwner() { const u = typeof sfxUser === "function" && sfxUser(); return !!(u && (u.isOwner || u.role === "admin")); }

// ---- the side bar button: only the owner sees it
function rdSideButton() {
  const b = $("remoteSideBtn");
  if (b) b.hidden = !rdIsOwner();
  if (!rdIsOwner() && rd.open && typeof showTab === "function") showTab("home");
}

function remoteAccountChanged() {
  rdSideButton();
  rdLoop();
}

function remoteTabChanged(tab) {
  rd.open = tab === "remote";
  if (rd.open) { rdDraw(); rdLoop(true); }
}

// Every few seconds: what this PC allows (and whether a PC wants in), and, with the page open, your PCs.
async function rdLoop(now) {
  clearTimeout(rd.timer);
  if (!rdIsOwner()) return;
  let wait = rd.open || rd.conn ? 3000 : 2500;
  try {
    const info = await rdPost("/api/remote-info");
    if (info.ok) {
      rd.info = info;
      rdAsking(info.asking);
    }
    if ((rd.open || rd.conn) && (now || Date.now() - rd.lastHello > 2500)) await rdHello();
    // (3.16) With the page closed, still look in now and then while this PC can be controlled: one of
    // your PCs may ask it to restart its Remote part (see rdWake).
    // (3.25.0) Without the list of PCs ("lite"): only the notes are needed then.
    else if (rd.info && rd.info.host && Date.now() - rd.lastHello > 10000) await rdHello(true);
    if (rd.open && !rd.conn && Date.now() - (rd.friendsAt || 0) > 10000) {
      rd.friendsAt = Date.now();
      const f = await rdPost("/api/remote-help-friends");
      if (f.ok) rd.friends = f.friends || [];
    }
    if (rd.open && !rd.conn) rdDraw();
  } catch (e) { wait = 6000; }
  rd.timer = setTimeout(rdLoop, wait);
}

async function rdHello(lite) {
  if (!rd.keys) rd.keys = await rdKeys("ctrl");
  rd.lastHello = Date.now();
  // (3.25.0) The list of PCs only comes back when it changed (or not at all with lite), to keep the online part
  // on Supabase's free plan.
  const res = await rdPost("/api/remote-hello", lite ? { ctrlKey: rd.keys.pub, after: rd.after, lite: true }
    : { ctrlKey: rd.keys.pub, after: rd.after, devs: rd.devs || "" });
  if (!res.ok) {
    rd.error = res.error === "owner_only" ? "Only the owner and admins can use Remote." : res.error === "login" ? "Log in first." : "Can't reach the server right now.";
    return;
  }
  rd.error = "";
  if (!lite) {
    if (!res.same) { rd.devices = res.devices || []; rd.devs = res.devs || ""; }
    const now = Date.now() / 1000;
    for (const d of rd.devices) if (d.online) d.seen = now; // (online ones were here just now)
  }
  for (const s of res.signals || []) {
    rd.after = Math.max(rd.after, s.id);
    if (s.kind === "bye" && rd.primed && /"wake"/.test(s.body || "")) rdPost("/api/remote-wake"); // (3.16)
    else if (s.kind === "bye" && rd.primed && /"power"/.test(s.body || "")) rdPowerIn(s); // (3.25)
    else if (s.kind === "bye" && /"powerNo"/.test(s.body || "")) rdPowerNo(s);
    else if (rd.conn) rdConnSignal(s);
  }
  rd.primed = true; // (wakes from before this app started are old news)
}

// ---- (3.25) Lock, sleep or restart one of your PCs without connecting to it. It goes like a hello: a
// "bye" (older versions ignore it) signed with this PC's key. The other PC only does it if that key is
// one it allowed, the signature fits, it's fresh and never seen before, and controlling is on there.
const RD_POWER = { lock: "Lock", sleep: "Sleep", restart: "Restart" };
const rdNonce = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
function rdPower(id, what) {
  const d = rd.devices.find((x) => x.id === id);
  if (!d || !RD_POWER[what]) return;
  const name = rdEsc(d.name);
  const text = { lock: `${name} goes to its lock screen. Anything open stays open.`,
    sleep: `${name} goes to sleep. To use it again, someone has to wake it up there (Remote can't wake a sleeping PC).`,
    restart: `${name} restarts in a few seconds. Save your work there first. Remote comes back only if "Start VaultHub with Windows" is on there.` }[what];
  const m = rdModal(`<h2>${RD_POWER[what]} ${name}?</h2><p>${text}</p>
    <div class="rd-acts"><button type="button" class="ghost-button" id="rdNo">Cancel</button><button type="button" class="convert" id="rdYes2">${RD_POWER[what]}</button></div>`);
  m.querySelector("#rdNo").addEventListener("click", rdModalClose);
  m.querySelector("#rdYes2").addEventListener("click", () => rdPowerSend(id, what));
}
// Sends it (with a password stamp when that PC asked for its password). The stamp is made for this one
// message (its nonce), like the one for connecting, so it can't be used again or for anything else.
async function rdPowerSend(id, what, pw, salt) {
  const d = rd.devices.find((x) => x.id === id);
  const name = rdEsc(d ? d.name : "it");
  if (!rd.keys) rd.keys = await rdKeys("ctrl");
  const nonce = rdNonce(), ts = Math.round(Date.now() / 1000);
  const proof = pw && salt ? await rdPwProof(pw, salt, `power|${id}|${rd.info.device}|${what}|${nonce}`) : "";
  const sig = await rdSign(rd.keys.priv, `power|${id}|${rd.info.device}|${what}|${nonce}|${ts}|${proof}`);
  const sent = await rdPost("/api/remote-signal", { to: id, kind: "bye", body: JSON.stringify({ power: what, key: rd.keys.pub, nonce, ts, sig, proof }) });
  if (!sent.ok) return rdInfoBox(RD_ICONS.bolt, "That didn't go through", `<p>${rdEsc(sent.error === "slow" ? "Too many tries. Wait a minute." : "Can't reach the server right now. Try again.")}</p>`);
  rd.power = { id, what, nonce };
  rdInfoBox(RD_ICONS.bolt, `Sent to ${name}`, `<p>It happens within about 10 seconds.</p>`);
}
// (the other PC said no: why, and for a password, ask for it here)
function rdPowerNo(s) {
  let body;
  try { body = JSON.parse(s.body); } catch (e) { return; }
  const p = rd.power;
  if (!p || !body || body.nonce !== p.nonce || s.from !== p.id) return;
  rd.power = null;
  const d = rd.devices.find((x) => x.id === p.id);
  const name = rdEsc(d ? d.name : "That PC");
  const why = body.powerNo;
  if ((why === "pin" || why === "pinBad") && /^[0-9a-f]{16,128}$/.test(String(body.salt || ""))) {
    const note = why === "pinBad" ? (body.wait ? `Too many wrong tries. Wait ${Math.ceil(body.wait / 60)} min.` : `Wrong password.${body.left ? ` ${body.left} tries left.` : ""}`) : "";
    const m = rdModal(`<div class="rd-big-ic">${RD_ICONS.lock}</div><h2>Password for ${name}</h2><p>${name} has a password, so it asks for it before it does that.</p>
      <input id="rdPowPin" class="rd-pin-big" type="password" maxlength="64" autocomplete="off" spellcheck="false">
      <p class="rd-error">${rdEsc(note)}</p>
      <div class="rd-acts"><button type="button" class="ghost-button" id="rdNo">Cancel</button><button type="button" class="convert" id="rdPowGo">${RD_POWER[p.what]}</button></div>`);
    const go = () => { const pw = $("rdPowPin").value; if (!pw) return $("rdPowPin").focus(); $("rdPowGo").disabled = true; rdPowerSend(p.id, p.what, pw, body.salt); };
    m.querySelector("#rdNo").addEventListener("click", rdModalClose);
    $("rdPowGo").addEventListener("click", go);
    $("rdPowPin").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    $("rdPowPin").focus();
    return;
  }
  const text = { notAllowed: `${name} hasn't allowed this PC yet. Connect to it once (and press Allow there), then try again.`,
    off: `Controlling is off on ${name}, so it can't be locked, put to sleep or restarted from here.`,
    cant: `${name} couldn't do that.` }[why] || `${name} said no.`;
  rdInfoBox(RD_ICONS.bolt, "It didn't happen", `<p>${text}</p>`);
}
async function rdPowerIn(s) {
  let body;
  try { body = JSON.parse(s.body); } catch (e) { return; }
  const now = Date.now() / 1000;
  if (!body || !RD_POWER[body.power] || typeof body.key !== "string" || typeof body.sig !== "string") return;
  if (typeof body.nonce !== "string" || body.nonce.length < 16 || !(Math.abs(now - Number(body.ts)) < 120)) return;
  const proof = typeof body.proof === "string" ? body.proof : "";
  const ok = await rdVerify(body.key, `power|${rd.info.device}|${s.from}|${body.power}|${body.nonce}|${body.ts}|${proof}`, body.sig).catch(() => false);
  if (!ok) return;
  if ((await rdPost("/api/remote-nonce", { nonce: body.nonce })).fresh !== true) return;
  const no = (why, more = {}) => rdPost("/api/remote-signal", { to: s.from, kind: "bye", body: JSON.stringify({ powerNo: why, nonce: body.nonce, ...more }) });
  const info = await rdPost("/api/remote-info");
  if (!info.ok || !info.host) return no("off");
  if ((await rdPost("/api/remote-allowed", { key: body.key })).allowed !== true) return no("notAllowed");
  // (a PC with a password asks for it here too, every time, with the same try limit as connecting)
  if (info.pin) {
    if (!proof) return no("pin", { salt: info.pinSalt });
    const r = await rdPost("/api/remote-pin", { proof, bound: `power|${rd.info.device}|${s.from}|${body.power}|${body.nonce}`, newcomer: null });
    if (!r.ok) return no("pinBad", { salt: info.pinSalt, left: r.left, wait: r.wait });
  }
  const r = await rdPost("/api/remote-power", { what: body.power });
  if (!r.ok) no("cant");
}

// ---- the Remote page

function rdDraw() {
  const page = $("remoteTab");
  if (!page || !rd.info) return;
  const me = rd.info;
  // (3.25) Split view: your PCs down the left, grouped (Ready, In use, Off), with This PC at the bottom.
  // The one you pick fills the right side: its last picture, details and Connect, or this PC's settings.
  const pcs = rd.devices.filter((d) => !d.me && d.kind !== "phone");
  const phones = rd.devices.filter((d) => !d.me && d.kind === "phone");
  const ready = pcs.filter((d) => d.online && d.host && !d.busy);
  const busy = pcs.filter((d) => d.online && d.host && d.busy);
  const off = pcs.filter((d) => !(d.online && d.host));
  const friends = rdFriends();
  const friend = String(rd.sel || "").startsWith("f:") ? friends.find((f) => "f:" + f.username === rd.sel) || { username: rd.sel.slice(2), gone: true } : null;
  if (rd.sel !== "me" && !friend && !pcs.some((d) => d.id === rd.sel)) rd.sel = (ready[0] || busy[0] || off[0] || { id: "me" }).id;
  const sel = rd.sel === "me" || friend ? null : pcs.find((d) => d.id === rd.sel);
  const icon = (d) => (d.kind === "laptop" ? RD_ICONS.laptop : d.kind === "phone" ? RD_ICONS.phone : RD_ICONS.pc);
  const dot = (d) => `<i class="rd-dot${d.online && d.host ? (d.busy ? " warn" : "") : " off"}"></i>`;
  const item = (d) => `<button type="button" class="rd-item${d.id === rd.sel ? " on" : ""}${d.online && d.host ? "" : " off"}" data-sel="${rdEsc(d.id)}">
      <span class="rd-item-ic">${icon(d)}</span><span class="rd-item-t">${rdEsc(d.name)}</span>${dot(d)}</button>`;
  const group = (label, list) => (list.length ? `<div class="rd-grp">${label}<span>${list.length}</span></div>${list.map(item).join("")}` : "");
  const using = me.session && me.session.peer;
  const side = `<aside class="rd-side">
      ${pcs.length ? group("Ready", ready) + group("In use", busy) + group("Off or asleep", off) : '<p class="rd-side-none">No PCs to control yet.</p>'}
      ${phones.length ? `<div class="rd-grp">Phones<span>${phones.length}</span></div>${phones.map((d) => `<div class="rd-item still"><span class="rd-item-ic">${RD_ICONS.phone}</span><span class="rd-item-t">${rdEsc(d.name)}</span><i class="rd-dot${d.online ? "" : " off"}"></i></div>`).join("")}` : ""}
      <button type="button" class="rd-item add" id="rdAdd"><span class="rd-item-ic">${RD_ICONS.plus}</span><span class="rd-item-t">Add a PC</span></button>
      ${rdFriendsSide(friends)}
      <div class="rd-side-end"><button type="button" class="rd-item${rd.sel === "me" ? " on" : ""}" data-sel="me">
        <span class="rd-item-ic">${RD_ICONS.gear}</span><span class="rd-item-t">This PC<small>${rdEsc(me.name)}${using ? " · in use" : me.host ? "" : " · can't be controlled"}</small></span>${using ? '<i class="rd-dot warn"></i>' : ""}</button></div>
    </aside>`;
  let pane;
  if (friend) pane = rdFriendPane(friend);
  else if (!sel) {
    pane = `<div class="rd-pane-head"><span class="rd-pane-ic">${me.kind === "laptop" ? RD_ICONS.laptop : RD_ICONS.pc}</span><div><h2>This PC · ${rdEsc(me.name)}</h2><p>Who can control this PC, and how.</p></div></div>
      ${using ? `<div class="rd-usingbar"><span><i class="rd-dot warn"></i><b>${rdEsc(using)}</b> is using this PC now</span><button type="button" class="ghost-button rd-small" id="rdStopHere">Stop</button></div>` : ""}
      <div class="rd-sheet rd-inline">${rdSettingsHtml(me)}</div>
      <button type="button" class="rd-link rd-safe-l" id="rdSafeInfo">${RD_ICONS.shield}How it stays safe</button>`;
  } else {
    const d = sel, isReady = d.online && d.host;
    const shot = rdShotOf(d.id);
    const status = isReady ? (d.busy ? "In use right now" : "Ready to connect") : d.online ? "Controlling is off there" : "Offline";
    const facts = [];
    if (d.width && d.height) facts.push(["Screen", `${d.width} × ${d.height}`]);
    if (shot && shot.at) facts.push(["Last used", rdAgo(shot.at / 1000)]);
    if (!isReady && d.seen) facts.push(["Last seen", rdAgo(d.seen)]);
    facts.push(["Type", d.kind === "laptop" ? "Laptop" : "PC"]);
    pane = `<div class="rd-hero${isReady ? "" : " off"}">${isReady && shot && shot.img ? `<img src="${rdEsc(shot.img)}" alt=""><span class="rd-shot-tag">Last time you used it</span>` : `<span class="rd-hero-ic">${isReady ? icon(d) : RD_ICONS.moon}</span>`}</div>
      <div class="rd-pane-title"><div><h2 title="${rdEsc(d.name)}">${rdEsc(d.name)}</h2><span class="rd-stat">${dot(d)}${status}</span></div>
        ${isReady ? `<button type="button" class="convert rd-big-go vh-press" data-connect="${rdEsc(d.id)}">${RD_ICONS.play}${d.busy ? "Connect anyway" : "Connect"}</button>` : ""}</div>
      ${d.busy ? `<p class="rd-pane-note">Another PC or your phone is using it. Connecting only works if that was you.</p>` : ""}
      ${isReady ? "" : `<div class="rd-pane-help">${rdWhyHtml(d)}</div>`}
      <dl class="rd-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      ${isReady ? `<div class="rd-power">${Object.entries(RD_POWER).map(([k, v]) => `<button type="button" class="ghost-button rd-small" data-power="${k}" data-id="${rdEsc(d.id)}">${{ lock: RD_ICONS.lock, sleep: RD_ICONS.moon, restart: RD_ICONS.bolt }[k]}${v}</button>`).join("")}</div>` : ""}
      <div class="rd-pane-acts">${isReady ? `<button type="button" class="rd-link" data-wake="${rdEsc(d.id)}">${RD_ICONS.bolt}Restart Remote on it</button>` : ""}
        <button type="button" class="rd-link" data-forget="${rdEsc(d.id)}">${RD_ICONS.x}Take it off the list</button></div>`;
  }
  const html = `<div class="rd-page rd-split">
    <div class="rd-top"><h1 class="headline">Remote.<br><em>Your own PCs, from anywhere.</em></h1></div>
    ${rd.error ? `<p class="rd-error">${rdEsc(rd.error)}</p>` : ""}
    <div class="rd-box">${side}<section class="rd-pane" data-pane="${rdEsc(rd.sel)}">${pane}</section></div>
    </div>`;
  // (3.0) Only draw it again when something changed: it's checked every 3 seconds, and drawing it anew
  // each time could swallow a click (the button under the mouse was swapped for a new one).
  if (html === rd.drawn && page.firstElementChild) return;
  // (3.25) Not while you're typing a password or a new name here (it would wipe what you typed).
  const typing = [...page.querySelectorAll("input")].some((i) => i === document.activeElement || (i.id === "rdPin" && i.value) || (i.id === "rdName" && i.value !== i.defaultValue));
  if (typing) return;
  const oldPane = page.querySelector(".rd-pane");
  const switched = oldPane && oldPane.dataset.pane !== rd.sel;
  rd.drawn = html;
  page.innerHTML = html;
  if (switched && window.VHM && !VHM.calm()) page.querySelector(".rd-pane").animate([{ opacity: 0, transform: "translateX(8px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: VHM.EASE });
  page.querySelectorAll("[data-sel]").forEach((b) => b.addEventListener("click", () => { rd.sel = b.dataset.sel; rdDraw(); }));
  page.querySelectorAll("[data-connect]").forEach((b) => b.addEventListener("click", () => {
    const h = page.querySelector(".rd-hero");
    rd.from = h ? h.getBoundingClientRect() : null;  // (3.22) the connecting screen grows out of the picture
    const sh = rdShotOf(b.dataset.connect); rd.fromShot = sh && sh.img ? sh.img : "";
    rdConnect(b.dataset.connect);
  }));
  page.querySelectorAll("[data-power]").forEach((b) => b.addEventListener("click", () => rdPower(b.dataset.id, b.dataset.power)));
  page.querySelectorAll("[data-wake]").forEach((b) => b.addEventListener("click", async () => {
    const d = rd.devices.find((x) => x.id === b.dataset.wake);
    await rdWake(b.dataset.wake);
    rdInfoBox(RD_ICONS.bolt, `Restarting Remote on ${rdEsc(d ? d.name : "it")}`, `<p>It takes about 10 seconds. Then press Connect again.</p>`);
  }));
  page.querySelectorAll("[data-forget]").forEach((b) => b.addEventListener("click", () => {
    const d = rd.devices.find((x) => x.id === b.dataset.forget);
    if (d) rdForget(d.id, d.name);
  }));
  page.querySelectorAll("[data-help]").forEach((b) => b.addEventListener("click", () => rdHelpAsk(b.dataset.help, !!rd.helpCtl)));
  if ($("rdHelpCtl")) $("rdHelpCtl").addEventListener("click", () => { rd.helpCtl = !rd.helpCtl; savePref("rdHelpCtl", rd.helpCtl); rdDraw(); });
  if ($("rdStopHere")) $("rdStopHere").addEventListener("click", async () => { await rdPost("/api/remote-stop"); rdLoop(true); });
  rdSettingsBind(page.querySelector(".rd-inline"));
  $("rdAdd").addEventListener("click", () => rdInfoBox(RD_ICONS.plus, "Add a PC", `<ol class="rd-howto">
      <li>Install VaultHub on the other PC</li><li>Log in there with the same account</li>
      <li>Go to Remote there, pick This PC and turn on "Let my other PCs control this one"</li></ol>
      <p>It shows up here by itself in a few seconds.</p>`));
  if ($("rdSafeInfo")) $("rdSafeInfo").addEventListener("click", () => rdInfoBox(RD_ICONS.shield, "How it stays safe", RD_SAFE_HTML));
}

const RD_ADD_SHORT = 'Install VaultHub there, log in and turn on "Let my other PCs control this one".';
const RD_SAFE_HTML = `<div class="rd-safe">
      <div><b>${RD_ICONS.lock}Only your PCs</b>Only PCs logged in to your own account. Nobody else can reach them, not even other admins.</div>
      <div><b>${RD_ICONS.shield}Allowed once</b>The first time, you allow it on that PC after checking a 6-digit code. Or set a password there and type it from anywhere.</div>
      <div><b>${RD_ICONS.eye}Straight PC to PC</b>Picture, sound and keys are locked (encrypted) from PC to PC. Nothing goes through our server.</div>
      <div><b>${RD_ICONS.key}Stop any time</b>A yellow bar shows on the PC being used. Ctrl+Alt+End cuts it off.</div></div>`;

// (3.16) The picture from the last time you used a PC, kept small, shown on its card.
function rdShotOf(id) { const s = loadPref("rdShot:" + id); return s && typeof s === "object" ? s : null; }
function rdKeepShot(c) {
  const v = $("rdVideo");
  if (!v || !v.videoWidth || c.phase !== "on") return;
  try {
    const cv = document.createElement("canvas");
    cv.width = 480; cv.height = Math.round(480 * v.videoHeight / v.videoWidth);
    cv.getContext("2d").drawImage(v, 0, 0, cv.width, cv.height);
    const img = cv.toDataURL("image/jpeg", 0.62);
    if (img.length < 38000) savePref("rdShot:" + c.id, { img, at: Date.now() });
  } catch (e) { /* no picture yet */ }
}

// (3.16) The ⋯ on a card.
function rdMore(btn, id) {
  const old = $("rdMoreMenu");
  if (old) { old.remove(); if (old.dataset.id === id) return; }
  const d = rd.devices.find((x) => x.id === id);
  if (!d) return;
  const m = document.createElement("div");
  m.className = "rd-menu"; m.id = "rdMoreMenu"; m.dataset.id = id;
  m.innerHTML = `${d.online && d.host && d.busy ? `<button type="button" data-a="connect">${RD_ICONS.play}Connect anyway<small>Only works if it's you on another PC</small></button>` : ""}${d.online && d.host ? `<button type="button" data-a="wake">${RD_ICONS.bolt}Restart Remote on it<small>If it gets stuck connecting</small></button>` : ""}
    <button type="button" data-a="forget">${RD_ICONS.x}Take it off the list</button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.top = r.bottom + 6 + "px";
  m.style.left = Math.max(8, r.right - m.offsetWidth) + "px";
  const close = () => { m.remove(); document.removeEventListener("click", close); };
  setTimeout(() => document.addEventListener("click", close), 0);
  m.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", async () => {
    close();
    if (b.dataset.a === "forget") return rdForget(id, d.name);
    if (b.dataset.a === "connect") return rdConnect(id);
    await rdWake(id);
    rdInfoBox(RD_ICONS.bolt, `Restarting Remote on ${rdEsc(d.name)}`, `<p>It takes about 10 seconds. Then press Connect again.</p>`);
  }));
}

// (3.16) A PC that's off or has controlling turned off: what to do about it.
function rdWhyHtml(d) {
  const name = rdEsc(d.name);
  return d.online
    ? `<p>${name} is on, but "Let my other PCs control this one" is turned off there.</p><ol class="rd-howto"><li>Go to ${name}</li><li>Open Remote in VaultHub and pick This PC</li><li>Turn on "Let my other PCs control this one"</li></ol>`
    : `<p>${d.seen ? `${name} was last seen ${rdAgo(d.seen)}. ` : ""}It shows up as ready again when:</p><ol class="rd-howto"><li>${name} is turned on and not asleep</li><li>VaultHub is open on it (minimized is fine)</li><li>It's connected to the internet</li></ol>
       <p class="rd-small-note">Tip: turn on "Keep this PC awake" and "Start VaultHub with Windows" in ${name}'s Remote settings, so it's always ready.</p>`;
}
function rdWhyOff(id) {
  const d = rd.devices.find((x) => x.id === id);
  if (!d) return;
  rdInfoBox(RD_ICONS.moon, d.online ? `Controlling is off on ${rdEsc(d.name)}` : `${rdEsc(d.name)} is offline`, rdWhyHtml(d));
}

// (3.16) Asks one of your PCs to start its hidden Remote part again. It goes the same way as a hello (only
// to PCs on your own account), as a "bye" with nothing in it but wake, so older versions just ignore it.
async function rdWake(id) {
  return rdPost("/api/remote-signal", { to: id, kind: "bye", body: JSON.stringify({ wake: 1 }) });
}

function rdInfoBox(icon, title, body) {
  const m = rdModal(`<div class="rd-big-ic">${icon}</div><h2>${title}</h2>${body}<div class="rd-acts"><button type="button" class="convert" id="rdOk">OK</button></div>`);
  m.querySelector("#rdOk").addEventListener("click", rdModalClose);
}

// (3.0) Take a PC off your list. It also forgets the key this PC kept for it, so after a reinstall
// ("key changed") it can be added again. If it's still on, it shows up again by itself.
function rdForget(id, name) {
  const m = rdModal(`<h2>Take ${rdEsc(name)} off the list?</h2>
    <p>If VaultHub is still open on it, it shows up again in a few seconds, as if it was new. Do this if it was reinstalled or says its key changed.</p>
    <div class="rd-acts"><button type="button" class="ghost-button" id="rdNo">Cancel</button><button type="button" class="convert" id="rdYes2">Take it off</button></div>`);
  m.querySelector("#rdNo").addEventListener("click", rdModalClose);
  m.querySelector("#rdYes2").addEventListener("click", async () => {
    await rdPost("/api/remote-forget", { device: id });
    rdModalClose();
    rd.devices = rd.devices.filter((d) => d.id !== id);
    if (rd.info && rd.info.hosts) delete rd.info.hosts[id];
    rdDraw();
    rdLoop(true);
  });
}

function rdAgo(t) {
  const s = Date.now() / 1000 - (t || 0);
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return s < 172800 ? "yesterday" : Math.round(s / 86400) + " days ago";
}

function rdModal(html, cls = "") {
  rdModalClose();
  const m = document.createElement("div");
  m.className = "rd-modal"; m.id = "rdModal";
  m.innerHTML = `<div class="rd-dlg ${cls}" role="dialog">${html}</div>`;
  document.body.appendChild(m);
  return m;
}
function rdModalClose() { const m = $("rdModal"); if (m) m.remove(); }
const rdCodeHtml = (code) => `<div class="rd-code">${[...code].map((c, i) => (i === 3 ? '<i class="gap"></i>' : "") + `<i>${c}</i>`).join("")}</div>`;

const rdKindIcon = (id) => { const d = rd.devices.find((x) => x.id === id); return d && d.kind === "phone" ? RD_ICONS.phone : d && d.kind === "laptop" ? RD_ICONS.laptop : RD_ICONS.pc; };

// ---- (3.25) Settings for this PC, right on the Remote page (they were in a panel from the right)
const rdDay = (t) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
function rdSettingsHtml(me) {
  const sw = (id, on) => `<button type="button" class="rd-sw${on ? " on" : ""}" data-opt="${id}" role="switch" aria-checked="${on}"></button>`;
  const row = (id, label, small, on) => `<div class="rd-row"><span>${label}${small ? `<small>${small}</small>` : ""}</span>${sw(id, on)}</div>`;
  return `<div class="rd-set">
      ${row("host", "Let my other PCs control this one", `Only PCs logged in to your account${me.windows ? "" : " (Windows only)"}`, me.host)}
      ${me.windows && me.host ? `<div class="rd-row"><span>Admin rights<small>${me.adminRights ? "On. Your PCs can use admin windows here (Task Manager, installers) and open admin programs" : "Lets your PCs use admin windows here too. Windows asks you once"}</small></span><button type="button" class="rd-sw${me.adminRights ? " on" : ""}" id="rdAdminSw" role="switch" aria-checked="${!!me.adminRights}"></button></div>` : ""}
      <div class="rd-row rd-pw-row"><span>Password<small>${me.pin ? "On. A new PC can type it instead of someone pressing Allow" : "Connect from anywhere by typing it, no one needs to press Allow"}</small></span>
        <input id="rdPin" class="rd-pin-in" type="password" autocomplete="new-password" maxlength="64" spellcheck="false" placeholder="${me.pin ? "New password" : "Set a password"}"><button type="button" class="ghost-button rd-small" id="rdPinSave">${me.pin ? "Change" : "Save"}</button>${me.pin ? '<button type="button" class="ghost-button rd-small" id="rdPinOff">Remove</button>' : ""}</div>
    </div>
    <h4 class="rd-lab">Allowed to control this PC</h4>
    <div class="rd-set">${me.allowed.length ? me.allowed.map((a) => `<div class="rd-row rd-ali"><span class="rd-li-ic">${rdKindIcon(a.device)}</span><span>${rdEsc(a.name)}<small>Allowed ${rdDay(a.added)}${a.last ? " · last used " + rdAgo(a.last) : ""}</small></span><button type="button" class="ghost-button rd-small" data-remove="${rdEsc(a.key)}">Remove</button></div>`).join("")
      : '<p class="rd-none">No PCs allowed yet. The first time one connects, you allow it here.</p>'}</div>
    <h4 class="rd-lab">Ready when you're away</h4>
    <div class="rd-set">
      ${row("keepAwake", "Keep this PC awake", "So it doesn't go to sleep while you're away", me.keepAwake)}
      ${me.windows ? row("startup", "Start VaultHub with Windows", "So Remote is ready again after a restart", me.startup) : ""}
      ${row("lockOnEnd", "Lock this PC when they leave", "Careful: you can't unlock Windows from far away", me.lockOnEnd)}
    </div>
    <h4 class="rd-lab">More</h4>
    <div class="rd-set">
      <div class="rd-row"><span>Stop key<small>Press it on this PC to cut someone off right away</small></span><span class="rd-keyname"><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>End</kbd></span></div>
      <div class="rd-row"><span>Name of this PC</span><input id="rdName" class="rd-pin-in" maxlength="40" value="${rdEsc(me.name)}"><button type="button" class="ghost-button rd-small" id="rdNameSave">Save</button></div>
    </div>
    <p class="rd-error" id="rdManageErr"></p>
    ${me.allowed.length ? '<button type="button" class="rd-link rd-red" id="rdRemoveAll">Remove all allowed PCs</button>' : ""}`;
}

function rdSettingsBind(root) {
  if (!root) return;
  const me = rd.info;
  const err = (t) => { $("rdManageErr").textContent = t; };
  const save = async (opts) => {
    const res = await rdPost("/api/remote-set", opts);
    if (!res.ok) return err(res.error);
    rd.info = res; rdDraw();
  };
  root.querySelectorAll("[data-opt]").forEach((b) => b.addEventListener("click", () => save({ [b.dataset.opt]: !me[b.dataset.opt] })));
  // (4.4) Admin rights: Windows' own "Allow" question pops up on this PC, to set it up (or take it away)
  if ($("rdAdminSw")) $("rdAdminSw").addEventListener("click", async () => {
    const sw = $("rdAdminSw");
    if (sw.disabled) return;
    sw.disabled = true; err("Press Yes on the Windows question…");
    const res = await rdPost("/api/remote-admin-rights", { on: !me.adminRights });
    if (!res.ok) { sw.disabled = false; return err(res.error); }
    rd.info = res; rdDraw();
  });
  root.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => save({ forget: b.dataset.remove })));
  // (3.0) An empty box used to save "no PIN", so pressing Change without typing took the PIN off.
  $("rdPinSave").addEventListener("click", () => {
    const pin = $("rdPin").value;
    if (!pin.trim()) { err("Type the new password first (at least 4 characters)."); $("rdPin").focus(); return; }
    $("rdPin").value = ""; // (lets the page draw again)
    save({ pin });
  });
  $("rdPin").addEventListener("keydown", (e) => { if (e.key === "Enter") $("rdPinSave").click(); });
  if ($("rdPinOff")) $("rdPinOff").addEventListener("click", () => save({ pin: "" }));
  const saveName = async () => {
    const name = $("rdName").value.trim();
    if (!name) { err("Type a name first."); return; }
    $("rdName").defaultValue = $("rdName").value; $("rdName").blur();
    await rdPost("/api/remote-rename", { name });
    save({});
  };
  $("rdNameSave").addEventListener("click", saveName);
  $("rdName").addEventListener("keydown", (e) => { if (e.key === "Enter") saveName(); });
  if ($("rdRemoveAll")) $("rdRemoveAll").addEventListener("click", () => save({ forgetAll: true }));
}

// ---- a PC wants to control THIS PC (the first time): you allow it here
function rdAsking(asking) {
  const was = rd.asking;
  rd.asking = asking;
  if (asking && (!was || was.id !== asking.id)) {
    const who = rdEsc(sfxUser() ? sfxUser().username : "you");
    // (3.23.0) A PC that wants to open your storage through your account (not control this PC)
    const isSt = asking.what === "storage";
    const m = rdModal(`<div class="rd-big-ic">${RD_ICONS.remote}</div><h2>${isSt ? `Let ${rdEsc(asking.name)} reach your storage?` : `Let ${rdEsc(asking.name)} control this PC?`}</h2>
      <p>${isSt ? `One of your PCs, logged in as <b>${who}</b>, wants to open your files and game servers on this PC, from anywhere. It can't control this PC.`
        : `One of your PCs, logged in as <b>${who}</b>, wants to use this PC's screen, mouse, keyboard and sound.`}</p>
      <p style="margin-bottom:6px">Only press Allow if <b>${rdEsc(asking.name)}</b> shows this same code:</p>
      ${rdCodeHtml(asking.code)}
      <p class="rd-small-note">${isSt ? "It will be remembered, so you only do this once. You can take it off on your other PC, in Storage: press Linked." : "It will be remembered, so you only do this once. You can take it off in Remote > Safety settings."}</p>
      <div class="rd-acts"><button type="button" class="ghost-button" id="rdNo">Don't allow</button><button type="button" class="convert" id="rdYes">Allow</button></div>`);
    const answer = async (yes) => { await rdPost("/api/remote-answer", { id: asking.id, yes }); rdModalClose(); };
    m.querySelector("#rdNo").addEventListener("click", () => answer(false));
    m.querySelector("#rdYes").addEventListener("click", () => answer(true));
  } else if (!asking && was && $("rdModal") && $("rdModal").querySelector("#rdYes")) {
    rdModalClose(); // it gave up waiting
  }
}

// ---- (3.16) Connecting, step by step, and what to do when a step fails

function rdStepsHtml(c, failAt = -1) {
  const n = rdEsc(c.dev.name);
  const steps = [[`Found ${n} online`, ""], [`${n} answered`, "Its Remote part is awake"],
    ["Making a safe, direct link", "Checking both PCs are really yours"], ["Getting the picture", ""]];
  const done = c.t.length;
  return `<div class="rd-steps2">${steps.map(([t, s], i) => {
    const st = i === failAt ? "bad" : i < done ? "done" : i === done && failAt < 0 ? "now" : "wait";
    const ms = i < done ? (c.t[i] < 1000 ? "0." + Math.max(1, Math.round(c.t[i] / 100)) : (c.t[i] / 1000).toFixed(1)) + " s" : i === failAt && c.failMs ? Math.round(c.failMs / 1000) + " s" : "";
    return `<div class="rd-step ${st}${i === done - 1 && st === "done" ? " new" : ""}"><span class="c">${st === "done" ? RD_ICONS.check : st === "bad" ? RD_ICONS.x : ""}</span>
      <span class="t">${st === "bad" && i === 1 ? `${n} didn't answer` : t}${(st === "now" || st === "bad") && s ? `<small>${i === failAt && c.failNote ? rdEsc(c.failNote) : s}</small>` : ""}</span><span class="tm">${ms}</span></div>`;
  }).join("")}</div>`;
}

function rdStepDone(c) {
  if (rd.conn !== c) return;
  c.t.push(Date.now() - c.since - c.t.reduce((a, b) => a + b, 0));
  if (c.showSteps) rdShowSteps(c);
}

function rdShowSteps(c) {
  const p = $("rdPhase");
  if (!p || rd.conn !== c) return;
  c.showSteps = true;
  p.hidden = false;
  const steps = p.querySelector(".rd-flow:not(.fail) .rd-steps2");  // (3.22) already showing: only the steps change
  if (steps && p.querySelector("h2") && /^Connecting/.test(p.querySelector("h2").textContent)) { steps.outerHTML = rdStepsHtml(c); return; }
  p.innerHTML = `<div class="rd-flow"><div class="rd-flow-pc">${rdShotImg(c.id, c.dev)}</div>
    <h2>Connecting to ${rdEsc(c.dev.name)}</h2><p class="rd-sub">This usually takes 2 to 5 seconds.</p>
    ${rdStepsHtml(c)}<div class="rd-acts"><button type="button" class="ghost-button" id="rdCancel">Cancel</button></div></div>`;
  $("rdCancel").addEventListener("click", () => rdEnd(""));
}

function rdShotImg(id, dev) {
  const s = rdShotOf(id);
  return s && s.img ? `<img src="${rdEsc(s.img)}" alt="">` : `<span class="rd-shot-ic">${dev.kind === "laptop" ? RD_ICONS.laptop : RD_ICONS.pc}</span>`;
}

const RD_FAILS = {
  server: { at: 0, icon: "wifi", title: () => "Couldn't reach the server", text: () => "This PC couldn't reach VaultHub's server, so it can't find your other PCs right now.",
    tips: () => ["Check that this PC is connected to the internet", "Wait a minute and try again"] },
  noanswer: { at: 1, icon: "plug", wake: true, title: (n) => `${n} didn't answer`, text: (n) => `${n} is online, but its Remote part isn't answering. This often happens right after VaultHub restarts on it. Press Restart Remote on it, then it tries again by itself.`,
    tips: (n) => [`Check that VaultHub is open on ${n} (minimized is fine)`, `Close VaultHub on ${n} and open it again`, `Check that "Let my other PCs control this one" is still on there`] },
  link: { at: 2, icon: "link", title: () => "Couldn't make a direct link", text: () => "Both PCs answered, but their networks wouldn't let them talk straight to each other. This can happen on a phone hotspot, or school or work Wi-Fi.",
    tips: () => ["Try again, it often works the second time", "Turn off a VPN if one is on, on either PC", "Try another Wi-Fi or network"] },
  picture: { at: 3, icon: "size", title: (n) => `${n} couldn't share its screen`, text: () => "The link worked, but no picture came through.",
    tips: (n) => [`Make sure ${n} isn't on the lock screen`, `Close VaultHub on ${n} and open it again`] },
};

// Ends the try, but keeps the screen open to show which step failed and what to do.
function rdFail(c, kind, note) {
  if (rd.conn !== c) return;
  const f = RD_FAILS[kind], n = rdEsc(c.dev.name);
  c.failMs = Date.now() - c.since - c.t.reduce((a, b) => a + b, 0);
  c.failNote = note || "";
  const details = `VaultHub Remote: ${kind} at step ${f.at + 1}, to ${c.dev.name}, steps ${c.t.map((t) => t + " ms").join(", ") || "none"}, waited ${c.failMs} ms, ${new Date().toISOString()}`;
  rdEnd("", true);
  const p = $("rdPhase");
  if (!p) return;
  const { id, dev, mode } = c;
  p.hidden = false;
  p.innerHTML = `<div class="rd-flow"><div class="rd-flow-ic">${RD_ICONS[f.icon]}</div>
    <h2>${f.title(n)}</h2><p class="rd-sub">${f.text(n)}</p>
    ${rdStepsHtml(c, f.at)}
    <div class="rd-acts"><button type="button" class="ghost-button" id="rdCancel">Cancel</button>${f.wake ? `<button type="button" class="ghost-button" id="rdWakeGo">${RD_ICONS.bolt}Restart Remote on it</button>` : ""}<button type="button" class="convert" id="rdAgain">Try again</button></div>
    <div class="rd-help"><b>Still stuck? Try these</b><ol>${f.tips(n).map((t) => `<li>${t}</li>`).join("")}</ol></div>
    <button type="button" class="rd-link rd-copy" id="rdCopy">Copy details for help</button></div>`;
  $("rdCancel").addEventListener("click", rdSessionClose);
  $("rdAgain").addEventListener("click", () => { rdSessionClose(); rdConnect(id, 0, mode); });
  $("rdCopy").addEventListener("click", () => { navigator.clipboard.writeText(details).catch(() => {}); $("rdCopy").textContent = "Copied"; });
  if ($("rdWakeGo")) $("rdWakeGo").addEventListener("click", async () => {
    const res = await rdWake(id);
    if (!res.ok) { $("rdWakeGo").textContent = "Couldn't send it"; return; }
    let left = 12;
    p.innerHTML = `<div class="rd-flow"><div class="rd-flow-pc">${rdShotImg(id, dev)}</div><h2>Restarting Remote on ${n}</h2>
      <p class="rd-sub">Trying again in <b id="rdWakeLeft">${left}</b> seconds…</p>
      <div class="rd-acts"><button type="button" class="ghost-button" id="rdCancel">Cancel</button></div></div>`;
    const tick = setInterval(() => {
      if (!$("rdWakeLeft")) return clearInterval(tick);
      left -= 1; $("rdWakeLeft").textContent = left;
      if (left <= 0) { clearInterval(tick); rdSessionClose(); rdConnect(id, 0, mode); }
    }, 1000);
    $("rdCancel").addEventListener("click", () => { clearInterval(tick); rdSessionClose(); });
  });
}

// ---- (4.0) Help a friend: see (and if they let you, control) a friend's PC on their own account.
// They get a pop-up (ui/remotehelp.js) and have to press Allow every time. Nothing is kept afterwards.

// Your own id on a connection: this PC's, or for a friend's PC one made from the help's id.
const rdMyId = (c) => (c.dev.help ? `${c.id}:h` : rd.info.device);

function rdFriends() {
  const me = typeof sfxUser === "function" && sfxUser();
  const mine = String((me && me.username) || "").toLowerCase();
  return (rd.friends || []).filter((f) => String(f.username).toLowerCase() !== mine);
}

const rdAvatar = (f, cls = "") => f.avatarUrl
  ? `<img class="rd-av ${cls}" src="${rdEsc(f.avatarUrl)}" alt="">`
  : `<span class="rd-av ${cls}">${rdEsc(String(f.username || "?").slice(0, 1).toUpperCase())}</span>`;

function rdFriendsSide(friends) {
  const head = `<div class="rd-grp">Help a friend<span>${friends.length}</span></div>`;
  if (!friends.length) return `${head}<p class="rd-side-none">No friends online right now.</p>`;
  return head + friends.map((f) => `<button type="button" class="rd-item${rd.sel === "f:" + f.username ? " on" : ""}" data-sel="f:${rdEsc(f.username)}">
      <span class="rd-item-ic">${rdAvatar(f, "small")}</span><span class="rd-item-t">${rdEsc(f.username)}</span><i class="rd-dot"></i></button>`).join("");
}

function rdFriendPane(f) {
  if (rd.helpCtl == null) rd.helpCtl = loadPref("rdHelpCtl") ?? true;
  const n = rdEsc(f.username);
  return `<div class="rd-hero rd-friend-hero">${rdAvatar(f, "big")}<span class="rd-yes">${RD_ICONS.check}</span></div>
    <div class="rd-pane-title"><div><h2 title="${n}">${n}</h2><span class="rd-stat"><i class="rd-dot${f.gone ? " off" : ""}"></i>${f.gone ? "Not online" : "Online · VaultHub open"}</span></div>
      ${f.gone ? "" : `<button type="button" class="convert rd-big-go vh-press" data-help="${n}">${RD_ICONS.play}Connect</button>`}</div>
    <div class="rd-set rd-help-set"><div class="rd-row"><span>Ask to use their mouse and keys<small>Off: you only see their screen. They can still say "only look".</small></span>
      <button type="button" class="rd-sw${rd.helpCtl ? " on" : ""}" id="rdHelpCtl" role="switch" aria-checked="${!!rd.helpCtl}"></button></div></div>
    <ul class="rd-help-safe">
      <li>${RD_ICONS.check}${n} gets a pop-up and has to press Allow, every time</li>
      <li>${RD_ICONS.check}Only this once: nothing is saved, no way back in later</li>
      <li>${RD_ICONS.check}A yellow bar shows on ${n}'s screen, and they can stop it any time</li>
      <li>${RD_ICONS.check}Their MyVault locks while you're connected</li></ul>`;
}

async function rdHelpAsk(friend, control) {
  if (rd.conn || rd.helpAsking) return;
  if (!rd.keys) rd.keys = await rdKeys("ctrl");
  const res = await rdPost("/api/remote-help-ask", { friend, key: rd.keys.pub, control });
  if (!res.ok) {
    const why = { offline: `${friend} isn't online right now.`, slow: `You asked ${friend} a lot just now. Wait a few minutes.`,
      owner_only: "Only the owner and admins can use Remote.", nobody: "That friend wasn't found." }[res.error]
      || (/newest setup/.test(res.error || "") ? "Helping a friend isn't switched on yet. It will be soon." : "") || "Can't reach the server right now. Try again.";
    return rdInfoBox(RD_ICONS.remote, "That didn't go through", `<p>${rdEsc(why)}</p>`);
  }
  const code = await rdHelpCode(rd.keys.pub);
  const n = rdEsc(friend);
  const ask = rd.helpAsking = { id: res.id, friend, control };
  const m = rdModal(`<div class="rd-big-ic">${RD_ICONS.shield}</div><h2>Waiting for ${n}…</h2>
    <p>${n} got a pop-up. Ask them to check it shows the same code, then press <b>Allow</b>.</p>
    ${rdCodeHtml(code)}
    <p class="rd-small-note" id="rdHelpLeft">They have 60 seconds to answer.</p>
    <div class="rd-acts"><button type="button" class="ghost-button" id="rdHelpCancel">Cancel</button></div>`);
  m.querySelector("#rdHelpCancel").addEventListener("click", () => {
    rd.helpAsking = null; rdModalClose(); rdPost("/api/remote-help-end", { id: ask.id });
  });
  const until = Date.now() + 90000;
  while (rd.helpAsking === ask) {
    await new Promise((r) => setTimeout(r, 1500));
    if (rd.helpAsking !== ask) return;
    const chk = await rdPost("/api/remote-help-check");
    const mine = chk.ok && chk.mine && chk.mine.id === ask.id ? chk.mine : null;
    const status = mine ? mine.status : chk.ok ? "ended" : "";
    if (status === "allowed") {
      rd.helpAsking = null; rdModalClose();
      rd.helpDev = { id: `help:${ask.id}`, help: ask.id, name: friend, kind: "desktop", host: true, online: true,
        friendKey: mine.friendKey || "", control: !!mine.control };
      rd.from = null;
      await rdHelpYes(friend);
      return rdConnect(rd.helpDev.id);
    }
    if (status === "declined" || status === "ended" || Date.now() > until) {
      rd.helpAsking = null;
      return rdInfoBox(RD_ICONS.remote, status === "declined" ? `${n} said no` : `${n} didn't answer`,
        `<p>${status === "declined" ? "Nothing happened on their PC." : "The pop-up closed by itself. You can try again."}</p>`);
    }
  }
}

// While connecting to a friend's PC: their PC's notes back (the answer, or a no).
async function rdHelpConnPoll(c) {
  if (c.polling) return;
  c.polling = true;
  try {
    const res = await rdPost("/api/remote-help-poll", { id: c.dev.help, after: c.helpAfter || 0 });
    if (!res.ok || rd.conn !== c) return;
    if (res.status !== "allowed") return rdEnd(`${c.dev.name} stopped it.`);
    for (const s of res.signals || []) {
      c.helpAfter = Math.max(c.helpAfter || 0, s.id);
      rdConnSignal({ ...s, from: c.id });
    }
  } finally { c.polling = false; }
}

const rdLookOnly = (c) => !!(c && c.dev.help && !c.dev.control);

// (4.0) Only looking: a click drops a yellow dot on your friend's screen (and a ripple here).
function rdPoint(c, at, e) {
  const now = performance.now();
  if (now - (rdPoint.at || 0) < 250) return; // not a flood
  rdPoint.at = now;
  rdSend(c, { point: [Math.round(at.x * 10000) / 10000, Math.round(at.y * 10000) / 10000] });
  const area = $("rdInput");
  if (!area) return;
  const r = area.getBoundingClientRect();
  const dot = document.createElement("i");
  dot.className = "rd-point";
  dot.style.left = e.clientX - r.left + "px"; dot.style.top = e.clientY - r.top + "px";
  area.appendChild(dot);
  setTimeout(() => dot.remove(), 1300);
}

// (4.0) Your friend said yes: their picture gets a green tick, then it grows into their screen.
function rdHelpYes(friend) {
  const hero = document.querySelector(".rd-friend-hero");
  if (!hero || (window.VHM && VHM.calm())) return Promise.resolve();
  hero.classList.add("yes");
  rd.from = hero.getBoundingClientRect(); // (3.22) the connecting screen grows out of the picture
  return new Promise((r) => setTimeout(r, 700));
}

// ---- connecting to one of your PCs

async function rdConnect(id, screen = 0, mode = loadPref("rdMode") || "auto", switching = false) {
  const dev = rd.devices.find((d) => d.id === id) || (rd.helpDev && rd.helpDev.id === id ? rd.helpDev : null);
  if (!dev || rd.conn) return;
  if (!rd.keys) rd.keys = await rdKeys("ctrl");
  const pc = new RTCPeerConnection({ iceServers: RD_ICE });
  const vt = pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  try { // the graphics card's own encoder is used most often for H.264: lower delay
    const caps = RTCRtpReceiver.getCapabilities("video").codecs;
    // (3.1.2) Among H.264 kinds, High first: that's the one graphics cards make (the plain "baseline"
    // kind is often made by the processor). The other PC only picks it if its graphics card can.
    const h264 = (c) => { const p = /profile-level-id=([0-9a-f]{2})/i.exec(c.sdpFmtpLine || ""); return p ? ({ "64": 0, "4d": 0.1, "42": 0.2 }[p[1].toLowerCase()] ?? 0.3) : 0.3; };
    const order = (c) => (/h264/i.test(c.mimeType) ? h264(c) : /vp9/i.test(c.mimeType) ? 1 : /av1/i.test(c.mimeType) ? 2 : 3);
    vt.setCodecPreferences([...caps].sort((a, b) => order(a) - order(b)));
  } catch (e) { /* the default order */ }
  const ctl = pc.createDataChannel("ctl");
  const mv = pc.createDataChannel("mv", { ordered: false, maxRetransmits: 0 });
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const c = rd.conn = { id, dev, pc, ctl, mv, nonce, screen, mode, phase: "calling", stream: new MediaStream(), held: new Set(), t: [0],
    bytes: 0, since: Date.now(), rtt: 0, fps: 0, height: 0, w: 0, h: 0, volume: loadPref("rdVolume") ?? 80, muted: false, tries: 0, switching };
  if (!dev.help) rxStart(c); // (4.3) files, only between your own PCs
  rdSession();
  if (switching) rdPhase(`Switching to screen ${screen + 1}…`);
  else rdShowSteps(c);
  pc.ontrack = (ev) => { c.stream.addTrack(ev.track); const v = $("rdVideo"); if (v) { v.srcObject = c.stream; v.play().catch(() => {}); } try { ev.receiver.jitterBufferTarget = 0; ev.receiver.playoutDelayHint = 0; } catch (e) { /* older */ } };
  pc.onconnectionstatechange = () => {
    if (rd.conn !== c) return;
    if (pc.connectionState === "connected" && c.t.length === 2) rdStepDone(c);
    if (pc.connectionState === "failed") {
      if (c.phase === "joining") return rdFail(c, "link");
      rdEnd("The connection dropped. Check the internet on both PCs and try again.");
    }
  };
  ctl.onmessage = (m) => { c.heard = Date.now(); rdCtl(c, m.data); };
  const offer = await pc.createOffer();
  // (3.1) Start fast: WebRTC normally starts at a low speed and creeps up, so the first seconds were
  // blurry and slow. On a home network it can start high (it still backs off by itself if it's too much).
  offer.sdp = rdStartFast(offer.sdp, mode === "save" ? [1500, 300] : [8000, 1000]);
  await pc.setLocalDescription(offer);
  await rdGathered(pc);
  if (rd.conn !== c) return;
  c.offerSdp = pc.localDescription.sdp;
  const ts = Math.round(Date.now() / 1000);
  const sig = await rdSign(rd.keys.priv, `offer|${id}|${rdMyId(c)}|${rdFingerprint(c.offerSdp)}|${nonce}|${ts}`);
  const sent = await rdPost("/api/remote-signal", { to: id, kind: "offer",
    body: JSON.stringify({ sdp: c.offerSdp, key: rd.keys.pub, name: rd.info.name, nonce, ts, sig, mode, screen }) });
  if (!sent.ok) return sent.error === "slow" ? rdEnd("Too many tries. Wait a minute.") : rdFail(c, "server");
  // Listen fast for the answer.
  c.wait = setInterval(() => { if (rd.conn === c && c.phase === "calling") (dev.help ? rdHelpConnPoll(c) : rdHello()); }, 1000);
  // (2.37.1) After a screen switch the other PC's sender is starting again, which can take a little while.
  c.giveUp = setTimeout(() => { if (rd.conn === c && c.phase === "calling") rdFail(c, "noanswer", `Waited ${switching ? 60 : 20} seconds`); }, switching ? 60000 : 20000);
}

async function rdConnSignal(s) {
  const c = rd.conn;
  if (!c || s.from !== c.id) return;
  let body;
  try { body = JSON.parse(s.body); } catch (e) { return; }
  if (!body || body.nonce !== c.nonce) return;
  if (s.kind === "bye") {
    if (body.why === "clock") { // (3.25)
      const min = Math.max(2, Math.round(Math.abs(Number(body.skew) || 0) / 60));
      return rdEnd(`The clocks on this PC and ${c.dev.name} are about ${min} min apart, so it was turned away to be safe. On the PC with the wrong time: Windows Settings > Time & language > Date & time > Sync now. Then connect again.`);
    }
    return rdEnd(body.why === "busy" ? `Someone is already using ${c.dev.name}.` : `${c.dev.name} said no.`);
  }
  if (s.kind !== "answer" || c.phase !== "calling" || typeof body.sdp !== "string") return;
  // It must really be that PC: signed with its key, over this exact connection.
  const fp = rdFingerprint(body.sdp);
  const ok = fp && await rdVerify(body.key, `answer|${rdMyId(c)}|${c.id}|${fp}|${c.nonce}`, body.sig);
  if (!ok) return rdEnd("That answer wasn't signed right, so it was ignored. Try again.");
  // (4.0) A friend's PC: the key it gave when they pressed Allow.
  if (c.dev.help && body.key !== c.dev.friendKey) return rdEnd("That answer didn't come from your friend's PC, so it was ignored.");
  const pinned = (rd.info.hosts || {})[c.id];
  if (pinned && pinned !== body.key) {
    return rdEnd(`${c.dev.name}'s key changed. If you reinstalled VaultHub on it, remove it with the X and add it again. If not, don't connect.`);
  }
  c.phase = "joining";
  clearInterval(c.wait); clearTimeout(c.giveUp);
  rdStepDone(c);
  c.hostKey = body.key;
  c.pwSalt = typeof body.pin === "string" ? body.pin : ""; // (3.3) newer PCs: the password never leaves this PC
  c.bound = `pw|${rdFingerprint(c.offerSdp)}|${fp}|${c.nonce}`;
  await c.pc.setRemoteDescription({ type: "answer", sdp: body.sdp });
  if (!body.pair && !pinned && !c.dev.help) rdPost("/api/remote-remember-host", { device: c.id, key: body.key });
  if (body.pair) {
    const code = await rdCode(rd.keys.pub, body.key, rdFingerprint(c.offerSdp), fp);
    c.pairing = true;
    c.showSteps = false;
    rdPhase("", `<div class="rd-big-ic">${RD_ICONS.shield}</div><h2>Allow it on ${rdEsc(c.dev.name)}</h2>
      <p>This is the first time this PC connects to ${rdEsc(c.dev.name)}. Go to ${rdEsc(c.dev.name)} and press <b>Allow</b>. Check that it shows the same code:</p>
      ${rdCodeHtml(code)}
      <ul class="rd-steps"><li class="done"><i>✓</i>Found ${rdEsc(c.dev.name)} on your account</li><li class="now"><i>2</i>Waiting for you to press Allow on it…</li><li><i>3</i>Connect. Next time it goes straight in</li></ul>`);
  }
  c.giveUp = setTimeout(() => {
    if (rd.conn !== c || c.phase === "on") return;
    if (c.pairing) rdEnd("Nobody pressed Allow in time.");
    else rdFail(c, c.t.length >= 3 ? "picture" : "link");
  }, c.pairing ? 125000 : 25000);
}

// (3.3) A stamp made from the password and this exact connection. The other PC checks it against what it
// keeps (the same slow hash, see remote.pin_check), so the password itself is never sent.
async function rdPwProof(pw, salt, bound) {
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const salty = new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16)));
  const hash = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salty, iterations: 200000 }, raw, 256);
  const key = await crypto.subtle.importKey("raw", hash, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bound)));
}

async function rdClipSend(c) {
  const r = await rdPost("/api/clipboard-text", { limit: 60000 }).catch(() => null);
  if (!r || !r.ok || typeof r.text !== "string" || !r.text || r.text === c.clipSent || rd.conn !== c) return;
  c.clipSent = r.text;
  rdSend(c, { clip: r.text });
}
function rdSend(c, msg) { if (c.ctl.readyState === "open") c.ctl.send(JSON.stringify(msg)); }

function rdCtl(c, data) {
  if (rd.conn !== c) return;
  let msg;
  try { msg = JSON.parse(data); } catch (e) { return; }
  if (msg.pong) { c.rttCtl = Date.now() - msg.pong; return; }
  if (msg.enc && typeof msg.enc === "object") { c.enc = msg.enc; return; }
  if (msg.waiting) return;
  if (msg.needPin || msg.pinBad) {
    // (3.3) A first-time PC can type the password instead of someone pressing Allow, so its key is only
    // remembered once it's really in (see "ready").
    if (c.pairing && !msg.first) { c.pairing = false; rdPost("/api/remote-remember-host", { device: c.id, key: c.hostKey }); }
    clearTimeout(c.giveUp); // no rush while you type
    c.showSteps = false;
    const why = msg.wait ? `Too many wrong tries. Wait ${Math.ceil(msg.wait / 60)} min.` : msg.pinBad ? `Wrong password.${msg.left ? ` ${msg.left} tries left.` : ""}` : "";
    const name = rdEsc(c.dev.name);
    rdPhase("", `<div class="rd-big-ic">${RD_ICONS.lock}</div><h2>Password for ${name}</h2>
      <p>${msg.first ? `Type ${name}'s password to connect. Someone at ${name} can also press Allow.` : `${name} asks for its password.`}</p>
      <input id="rdPinIn" class="rd-pin-big" type="password" maxlength="64" autocomplete="off" spellcheck="false">
      <p class="rd-error">${rdEsc(why)}</p>`, '<button type="button" class="convert" id="rdPinGo">Connect</button>');
    const go = async () => {
      const pw = $("rdPinIn").value;
      if (!pw) { $("rdPinIn").focus(); return; }
      $("rdPinGo").disabled = true;
      rdSend(c, c.pwSalt ? { proof: await rdPwProof(pw, c.pwSalt, c.bound) } : { pin: pw });
    };
    $("rdPinGo").addEventListener("click", go);
    $("rdPinIn").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    $("rdPinIn").focus();
    return;
  }
  if (msg.ready) {
    if (c.pairing) { c.pairing = false; rdPost("/api/remote-remember-host", { device: c.id, key: c.hostKey }); }
    clearTimeout(c.giveUp);
    while (c.t.length < 4) rdStepDone(c);
    c.phase = "on"; c.w = msg.w; c.h = msg.h; c.screens = msg.screens || 1; c.audio = msg.audio;
    c.sound = msg.sound || (msg.audio ? "screen" : "none"); c.soundWhy = msg.soundWhy || "";
    c.canFiles = !!msg.files; // (4.3) an older VaultHub there can't
    rdPhase("");
    rdToolbar();
    rdHint(true);
    rdSendView();
    rdCursorMode();
    rdSend(c, { res: "list" });
    return;
  }
  if (typeof msg.cur === "string") { c.cur = msg.cur; rdCursorShow(); return; }
  if (typeof msg.helpControl === "boolean") { // (4.0) your friend switched between "only look" and mouse and keys
    const was = rdLookOnly(c);
    c.dev.control = msg.helpControl;
    if (was !== rdLookOnly(c)) rdGameHint(msg.helpControl ? `${c.dev.name} let you use their mouse and keys.` : `${c.dev.name} switched to only look. Click to point at things instead.`);
    return;
  }
  // (3.25) What was copied on that PC (after Ctrl+C there): now it's on this PC's clipboard too.
  if (typeof msg.clip === "string") { c.clipSent = msg.clip; rdPost("/api/remote-clip-set", { text: msg.clip }); return; }
  if (msg.copied) return rxOn(c) && rxCopiedThere(c, msg.copied); // (4.3) files were copied there
  // (3.25) The window in front on that PC runs as admin: Windows doesn't let Remote's clicks and keys in.
  if (typeof msg.admin === "boolean" || typeof msg.secure === "boolean" || typeof msg.elev === "boolean") {
    if (typeof msg.elev === "boolean" && msg.elev !== !!c.elev) { c.elev = msg.elev; if ($("rdPop")) { $("rdPop").remove(); rdMenu(); } }
    // (4.4) The Allow question, the lock screen or Ctrl+Alt+Del: Windows hides those from every app.
    if (msg.secure) rdGameHint(`${c.dev.name} is showing a Windows "Allow" question or the lock screen. Windows hides those from Remote apps, so it has to be answered on that PC.${c.elev ? " Tip: open admin programs from the gear menu instead, they skip the question." : ""}`);
    else if (msg.admin) rdGameHint(`That window runs as admin (like Task Manager), so Windows blocks clicks and keys in it. Turn on Admin rights on ${c.dev.name}'s Remote page (This PC) to use it.`);
    return;
  }
  if (msg.resList) {
    const open = $("rdResPop") && !$("rdResPop").hidden;
    c.res = msg.resList; c.resBusy = false;
    rdToolbar();
    if (open && $("rdResPop")) { $("rdResPop").hidden = false; rdResPop(); }
    return;
  }
  if (msg.resErr) { c.resBusy = false; rdResPop(); rdGameHint(`Couldn't change the size: ${msg.resErr}`); return; }
  if (msg.error === "screen") return c.phase === "on" ? rdEnd(`${c.dev.name} couldn't share its screen.`) : rdFail(c, "picture");
  if (Number.isInteger(msg.switching)) {
    const id = c.id, screen = msg.switching, mode = c.mode;
    c.switchingNow = true; // (4.0) a friend's help goes on
    rdEnd("", true);
    rdSession(); rdPhase(`Switching to screen ${screen + 1}…`);
    setTimeout(() => { rdSessionClose(); rdConnect(id, screen, mode, true); }, 5000);
    return;
  }
  if (msg.bye) {
    rdEnd({ stopped: "They stopped it on " + c.dev.name + ".", dropped: "The connection dropped.", declined: `${c.dev.name} said no.`, left: "" }[msg.bye] ?? "");
  }
}

// (3.1) Adds a start speed and a lowest speed to every video format in the offer (Chrome reads them).
function rdStartFast(sdp, [start, min]) {
  const extra = `x-google-start-bitrate=${start};x-google-min-bitrate=${min}`;
  const lines = sdp.split("\r\n");
  const video = new Set();
  for (const l of lines) { const m = /^a=rtpmap:(\d+) (H264|VP8|VP9|AV1)\/90000/i.exec(l); if (m) video.add(m[1]); }
  const hasFmtp = new Set();
  const out = lines.map((l) => {
    const m = /^a=fmtp:(\d+) /.exec(l);
    if (!m || !video.has(m[1])) return l;
    hasFmtp.add(m[1]);
    return `${l};${extra}`;
  });
  return out.flatMap((l) => { // (VP8 usually has no fmtp line: give it one)
    const m = /^a=rtpmap:(\d+) /.exec(l);
    return m && video.has(m[1]) && !hasFmtp.has(m[1]) ? [l, `a=fmtp:${m[1]} ${extra}`] : [l];
  }).join("\r\n");
}

// ---- the session view

function rdSession() {
  rdSessionClose();
  const s = document.createElement("div");
  s.className = "rd-session"; s.id = "rdSession";
  // (3.0) The other PC gets the whole window (the side bar is hidden behind it); Back or Disconnect returns.
  s.innerHTML = `<div class="rd-tool" id="rdTool"></div><div class="rd-screen" id="rdScreen">
    <video id="rdVideo" autoplay playsinline></video><div class="rd-input" id="rdInput" tabindex="0"></div>
    <div class="rd-phase" id="rdPhase" hidden></div><div class="rd-hint" id="rdHint" hidden></div></div>`;
  document.body.appendChild(s);
  const from = rd.from, ghost = rd.fromShot; rd.from = null; rd.fromShot = "";
  // (3.25) The last picture of that PC stays on screen, soft, until the real one comes in.
  if (ghost) {
    const g = document.createElement("img");
    g.className = "rd-ghost"; g.src = ghost; g.alt = "";
    $("rdScreen").appendChild(g);
    $("rdVideo").addEventListener("playing", () => { g.classList.add("gone"); setTimeout(() => g.remove(), 600); }, { once: true });
  }
  if (from && window.VHM && !VHM.calm()) {
    // (3.25) It opens out of the picture you clicked: the window starts as that picture's box and grows to fill.
    const r = s.getBoundingClientRect();
    const box = `inset(${Math.max(0, from.top - r.top)}px ${Math.max(0, r.right - from.right)}px ${Math.max(0, r.bottom - from.bottom)}px ${Math.max(0, from.left - r.left)}px round 14px)`;
    s.animate([{ clipPath: box, opacity: .6 }, { clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }], { duration: 520, easing: VHM.SHEET });
  }
  rdToolbar();
  rdInputs();
  rxDrops(s);
  // (3.16) The bar shows while the mouse is near the top (or a pop-up of it is open), and hides after.
  const tool = $("rdTool");
  const hide = () => {
    clearTimeout(rdSession.t);
    rdSession.t = setTimeout(() => {
      const open = $("rdPop") || $("rdFilesPop") || ($("rdVolPop") && !$("rdVolPop").hidden) || ($("rdResPop") && !$("rdResPop").hidden);
      if (rd.conn && rd.conn.phase === "on" && !open && !tool.matches(":hover")) tool.classList.add("away");
    }, 1600);
  };
  s.addEventListener("pointermove", (e) => {
    if (document.pointerLockElement) return;
    if (e.clientY - s.getBoundingClientRect().top < 72 || tool.contains(e.target)) { tool.classList.remove("away"); clearTimeout(rdSession.t); }
    else if (!tool.classList.contains("away")) hide();
  });
  s.addEventListener("pointerleave", hide);
  rdSession.wake = () => { tool.classList.remove("away"); hide(); };
}

function rdSessionClose() {
  const s = $("rdSession");
  // (3.22) It fades back into the page instead of vanishing (its ids go at once, so a new one can start).
  if (s && window.VHM && !VHM.calm()) {
    s.id = ""; s.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    s.style.pointerEvents = "none";
    const v = s.querySelector("video"); if (v) v.srcObject = null;
    s.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.98)" }], { duration: 240, easing: VHM.SHEET, fill: "forwards" }).onfinish = () => s.remove();
  } else if (s) s.remove();
  if (document.pointerLockElement) document.exitPointerLock();
  if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function rdPhase(text, html, buttons = "") {
  const p = $("rdPhase");
  if (!p) return;
  p.hidden = !text && !html;
  p.innerHTML = html ? `<div class="rd-dlg">${html}<div class="rd-acts"><button type="button" class="ghost-button" id="rdCancel">Cancel</button>${buttons}</div></div>`
    : `<div class="rd-wait"><div class="rd-spin"></div>${rdEsc(text)}<div class="rd-acts" style="justify-content:center;margin-top:14px"><button type="button" class="ghost-button" id="rdCancel">Cancel</button></div></div>`;
  const cancel = $("rdCancel");
  if (cancel) cancel.addEventListener("click", () => rdEnd(""));
}

function rdHint(show) {
  const h = $("rdHint");
  if (!h) return;
  h.hidden = !show;
  h.innerHTML = rd.conn && rdLookOnly(rd.conn)
    ? `You can see ${rdEsc(rd.conn.dev.name)}'s screen. Click anywhere to point at it: a yellow dot shows there for them.`
    : `Your mouse and keyboard now control ${rdEsc(rd.conn ? rd.conn.dev.name : "it")}. Click the picture to start typing. Move to the top for the bar.`;
  if (show && rdSession.wake) rdSession.wake();
  clearTimeout(rdHint.t);
  if (show) rdHint.t = setTimeout(() => { h.hidden = true; }, 6000);
}

// (3.1) The top bar shows the whole picture delay, not just the network: what you feel is the network
// plus squeezing the picture there, waiting in the buffer here and unpacking it.
function rdDelay(c) {
  if (!c.rtt) return 0;
  const frame = c.fps ? 1000 / c.fps / 2 : 8;
  return Math.round(c.rtt / 2 + (c.enc ? c.enc.ms : 0) + (c.buf || 0) + (c.dec || 0) + frame);
}
function rdLiveHtml(c) {
  const d = rdDelay(c);
  const bars = d ? (d < 50 ? 4 : d < 90 ? 3 : d < 150 ? 2 : 1) : 0;
  return `<span class="rd-bars b${bars}"><i></i><i></i><i></i><i></i></span><b>${d ? d + " ms" : "…"}</b>${c.fps ? ` · ${Math.round(c.fps)} fps` : ""}${c.height ? ` · ${c.height}p` : ""}${
    c.enc && c.enc.battery ? ` · <span class="rd-batt">${rdEsc(c.dev.name)} is on battery</span>` : ""}`;
}
function rdDelayTitle(c) {
  const r = (v) => Math.round(v || 0) + " ms";
  return `Network ${r(c.rtt / 2)} · squeezing there ${r(c.enc && c.enc.ms)} · buffer here ${r(c.buf)} · unpacking ${r(c.dec)}`;
}

function rdToolbar() {
  const t = $("rdTool"), c = rd.conn;
  if (!t || !c) return;
  // (3.16) A slim bar floating over the picture. It slides away when the mouse leaves the top.
  t.innerHTML = `<div class="who">${c.dev.kind === "laptop" ? RD_ICONS.laptop : RD_ICONS.pc}<b>${rdEsc(c.dev.name)}</b></div>
    <div class="live" id="rdLive" title="${rdEsc(rdDelayTitle(c))}">${rdLiveHtml(c)}</div>
    <i class="sep"></i>
    <div class="rd-vol-wrap"><button type="button" class="rd-tb${c.muted ? "" : " on"}" id="rdMute" title="Sound">${c.muted || !c.volume ? RD_ICONS.mute : RD_ICONS.sound}</button>
      <div class="rd-vol-pop" id="rdVolPop" hidden><input type="range" id="rdVol" min="0" max="100" value="${c.volume}" title="Volume"><button type="button" class="rd-link" id="rdMuteBtn">${c.muted ? "Turn sound on" : "Mute"}</button></div></div>
    ${c.res && c.res.list && c.res.list.length > 1 ? `<div class="rd-vol-wrap rd-res-wrap"><button type="button" class="rd-tb" id="rdResBtn" title="Screen size on ${rdEsc(c.dev.name)}">${RD_ICONS.size}${c.res.now[0]}×${c.res.now[1]}</button>
      <div class="rd-vol-pop rd-res-pop" id="rdResPop" hidden></div></div>` : ""}
    ${rxOn(c) ? `<button type="button" class="rd-tb" id="rdFilesBtn" title="Copy files between the PCs">${RD_ICONS.files}${rxLabel(c)}</button>` : ""}
    <button type="button" class="rd-tb" id="rdMenuBtn" title="Picture, screens and keys">${RD_ICONS.gear}${c.screens > 1 ? `Screen ${c.screen + 1}` : ""}</button>
    <button type="button" class="rd-tb${c.game ? " on" : ""}" id="rdGame" title="Game mode: full screen, your mouse stays in the game">${RD_ICONS.game}</button>
    <button type="button" class="rd-tb" id="rdFull" title="Full screen">${RD_ICONS.full}</button>
    <i class="sep"></i>
    <button type="button" class="rd-tb end" id="rdStop" title="Disconnect">${RD_ICONS.x}End</button>`;
  $("rdStop").onclick = () => {
    if (rxBusy(c).length && !(Date.now() - (c.endAsked || 0) < 6000)) { // (4.3) ending also stops the files
      c.endAsked = Date.now();
      return rdGameHint("Files are still copying. Click End again to stop them.");
    }
    rdEnd("");
  };
  if ($("rdFilesBtn")) $("rdFilesBtn").onclick = () => rxOpen(!$("rdFilesPop"));
  $("rdFull").onclick = rdFullscreen;
  $("rdGame").onclick = () => rdGame(!c.game);
  $("rdMenuBtn").onclick = () => rdMenu();
  if ($("rdResBtn")) $("rdResBtn").onclick = (e) => { e.stopPropagation(); const p = $("rdResPop"); p.hidden = !p.hidden; if (!p.hidden) rdResPop(); };
  $("rdMute").onclick = (e) => { e.stopPropagation(); $("rdVolPop").hidden = !$("rdVolPop").hidden; };
  $("rdMuteBtn").onclick = () => { c.muted = !c.muted; rdApplyVolume(); rdToolbar(); $("rdVolPop").hidden = false; };
  $("rdVol").oninput = (e) => {
    c.volume = Number(e.target.value); c.muted = false; savePref("rdVolume", c.volume); rdApplyVolume();
    $("rdMute").innerHTML = c.volume ? RD_ICONS.sound : RD_ICONS.mute; $("rdMuteBtn").textContent = "Mute";
  };
  rdApplyVolume();
}

// (3.4.1) Screen size: a big screen (4K, ultrawide) looks tiny here. Pick a smaller size for it while
// you're connected: everything there gets bigger, and the picture smoother (fewer pixels). Windows puts
// its own size back when you disconnect.
function rdResChoices(res) {
  const [nw, nh] = res.native || res.now, ratio = nw / nh;
  const same = res.list.filter(([w, h]) => Math.abs(w / h - ratio) < 0.03);
  const pool = same.length >= 3 ? same : res.list;
  const dpr = window.devicePixelRatio || 1, tw = screen.width * dpr, th = screen.height * dpr;
  const fit = pool.find(([w, h]) => w <= tw && h <= th) || pool[pool.length - 1];
  const list = pool.slice(0, 8);
  if (fit && !list.some(([w, h]) => w === fit[0] && h === fit[1])) list.push(fit);
  return { list, fit, native: [nw, nh] };
}
function rdResPop() {
  const c = rd.conn, p = $("rdResPop");
  if (!c || !p || !c.res) return;
  const { list, fit, native } = rdResChoices(c.res);
  const is = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
  p.innerHTML = `<div class="rd-res-head">Screen size on ${rdEsc(c.dev.name)}<small>Smaller = bigger text and smoother</small></div>
    ${list.map((r) => `<button type="button" class="rd-res-opt${is(r, c.res.now) ? " on" : ""}" data-res="${r[0]}x${r[1]}"><b>${r[0]} × ${r[1]}</b>${
      is(r, native) ? "<small>Normal</small>" : is(r, fit) ? "<small>Fits this screen</small>" : ""}</button>`).join("")}
    ${c.resBusy ? '<p class="rd-used">Changing…</p>' : ""}`;
  p.querySelectorAll("[data-res]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const [w, h] = b.dataset.res.split("x").map(Number);
    if (is([w, h], c.res.now)) return;
    c.resBusy = true; rdSend(c, { setRes: [w, h] }); rdResPop();
  }));
}

// (3.0) Tell the other PC how big the picture is here, so it never sends more pixels than you can see.
function rdSendView() {
  const c = rd.conn, box = $("rdScreen");
  if (!c || c.phase !== "on" || !box) return;
  const h = Math.max(720, Math.ceil((box.clientHeight * (window.devicePixelRatio || 1)) / 180) * 180);
  if (h !== c.viewH) { c.viewH = h; rdSend(c, { viewH: h }); }
}
window.addEventListener("resize", () => { clearTimeout(rdSendView.t); rdSendView.t = setTimeout(rdSendView, 400); });

function rdApplyVolume() {
  const v = $("rdVideo"), c = rd.conn;
  if (!v || !c) return;
  v.muted = c.muted;
  v.volume = Math.max(0, Math.min(1, c.volume / 100));
}

// (3.1.2) Game mode: full screen, every key goes to the other PC (Esc too), and the mouse is locked to
// the picture and sends how far it moved (what games want), so your pointer doesn't show or slide off
// onto this PC's other screen. Hold Esc to get your mouse back; click the picture to go back in.
async function rdGame(on) {
  const c = rd.conn, s = $("rdSession"), area = $("rdInput");
  if (!c || !s || !area) return;
  c.game = on;
  if (on) {
    rdGameLock(true);
    try { if (!document.fullscreenElement) await s.requestFullscreen(); } catch (e) { /* stays in the window */ }
    if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {});
    rdGameHint("Game mode: your mouse and keys stay in the game. Hold Esc to get your mouse back.");
  } else {
    if (document.pointerLockElement) document.exitPointerLock();
    if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  rdToolbar();
  rdCursorMode();
}

// (3.4.1) Instant mouse: the arrow in the picture always trails a little (it's filmed, sent and shown),
// so the other PC hides its arrow and this one shows its own, the same kind (text, hand...), with no
// delay at all. Not in Game mode (games show their own, and the mouse is locked there).
const rdInstant = () => loadPref("rdInstantMouse") !== false;
// (4.4.3) Game mode mouse speed: 0.25x to 4x (a MacBook trackpad moves much less than a gaming mouse).
const rdSens = () => { const v = Number(loadPref("rdGameSens")); return v > 0 ? Math.min(4, Math.max(0.25, v)) : 1; };
function rdCursorMode() {
  const c = rd.conn;
  if (!c || c.phase !== "on") return;
  rdSend(c, { cursor: rdInstant() && !c.game ? "local" : "picture" });
  rdCursorShow();
}
function rdCursorShow() {
  const c = rd.conn, area = $("rdInput");
  if (!c || !area) return;
  area.style.cursor = rdInstant() && !c.game ? (c.cur || "default") : "";
}
function rdGameLock() {
  const area = $("rdInput");
  if (!area || document.pointerLockElement === area) return;
  area.focus();
  // Raw moves (no mouse speed-up) where that's offered. (4.4.1) The plain lock is asked for in the same
  // click when the raw kind isn't known (Mac), not later in a .catch, where the click no longer counts.
  // (4.4.2) Apple's web view turns the raw kind down unless a separate mouse is plugged in (a MacBook's
  // trackpad doesn't count), and its "no" comes after the click, so the plain lock then needed a click too.
  // On the Mac only the plain lock is asked for.
  const mac = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Edg\//.test(navigator.userAgent);
  let p = null;
  try { p = mac ? area.requestPointerLock() : area.requestPointerLock({ unadjustedMovement: true }); } catch (e) { p = null; }
  if (p && p.catch) p.catch(() => { if (!mac && document.pointerLockElement !== area) { const q = area.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } });
  else if (!mac && document.pointerLockElement !== area) { try { area.requestPointerLock(); } catch (e) { /* refused */ } }
}
function rdGameHint(text) {
  const h = $("rdHint");
  if (!h) return;
  h.hidden = false; h.textContent = text;
  clearTimeout(rdHint.t);
  rdHint.t = setTimeout(() => { h.hidden = true; }, 5000);
}
document.addEventListener("pointerlockchange", () => {
  const c = rd.conn;
  if (c && c.game && !document.pointerLockElement) rdGameHint("Mouse is free. Click the picture to go back into the game, or turn Game mode off.");
});
// (4.4.1) The lock was refused (or dropped when the window went full screen): say so, don't fail quietly.
document.addEventListener("pointerlockerror", () => {
  const c = rd.conn;
  if (c && c.game) setTimeout(() => { if (rd.conn === c && c.game && !document.pointerLockElement) rdGameHint("Couldn't lock the mouse to the game. Click the picture to try again."); }, 400);
});
document.addEventListener("fullscreenchange", () => {
  const c = rd.conn;
  if (c && c.game && document.fullscreenElement && !document.pointerLockElement) rdGameLock();
});

function rdFullscreen() {
  const s = $("rdSession");
  if (!s) return;
  if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
  s.requestFullscreen().then(() => {
    // In full screen, Alt+Tab and the Windows key can go to the other PC too (when that's on).
    if (loadPref("rdSystemKeys") && navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {});
  }).catch(() => {});
}

// (4.4) With Admin rights on there: these open as admin, without Windows' Allow question.
const RD_ADMIN_APPS = { cmd: "Command Prompt", powershell: "PowerShell", taskmgr: "Task Manager", regedit: "Registry Editor", devmgmt: "Device Manager", services: "Services" };

function rdMenu() {
  const old = $("rdPop");
  if (old) { old.remove(); return; }
  const c = rd.conn;
  if (!c) return;
  const opt = (id, name, text) => `<button type="button" class="rd-opt${c.mode === id ? " on" : ""}" data-mode="${id}"><i class="r"></i><div><b>${name}</b>${text}</div></button>`;
  const gb = c.bytes / 1e9;
  const p = document.createElement("div");
  p.className = "rd-pop"; p.id = "rdPop";
  p.innerHTML = `<div><h4>Picture</h4>
      ${opt("auto", "Auto", "Picks the best for your internet, changes by itself.")}
      ${opt("smooth", "Smooth", "Always 60 fps, a bit softer. Best for games.")}
      ${opt("sharp", "Sharp", "Full detail for small text. Needs fast internet.")}
      ${opt("save", "Save data", "720p, 30 fps. For a phone hotspot: about 1 GB an hour.")}
      <p class="rd-used">Used ${gb < 0.1 ? Math.round(c.bytes / 1e6) + " MB" : gb.toFixed(2) + " GB"} so far</p>
      <p class="rd-used">${rdEsc(rdDelayTitle(c))}${c.enc ? `<br>Picture made by ${c.enc.gpu ? "the graphics card" : "the processor (slower)"}${c.enc.why && c.enc.why !== "none" ? `, held back by ${c.enc.why === "cpu" ? "the processor" : "the internet"}` : ""}${
   c.enc.eased ? "<br>Auto: steady 30 fps for now, so it doesn't stutter" : ""}${c.enc.battery ? `<br>${rdEsc(c.dev.name)} is on battery. Plug it in for a smoother picture.` : ""}` : ""}</p>
      <p class="rd-used">${c.sound === "none" ? `No sound from ${rdEsc(c.dev.name)}${c.soundWhy ? ` (${rdEsc(c.soundWhy)})` : ""}` : `Sound: on (${c.sound === "screen" ? "from the screen" : "from its speakers"})`}</p></div>
    ${c.screens > 1 ? `<div><h4>Screen</h4><div class="rd-mons">${Array.from({ length: c.screens }, (_, i) => `<button type="button" class="${i === c.screen ? "on" : ""}" data-screen="${i}">${i + 1}${i === 0 ? " · Main" : ""}</button>`).join("")}</div></div>` : ""}
    <div><h4>Mouse and keys</h4>
      <div class="rd-row"><span>Instant mouse<small>Your own arrow, with no delay. Off: the arrow from the picture</small></span><button type="button" class="rd-sw${rdInstant() ? " on" : ""}" id="rdInstantSw"></button></div>
      <div class="rd-row"><span>Game mode mouse speed<small>How far a game turns when you move your mouse</small></span><span class="rd-sens"><input type="range" id="rdSens" min="-20" max="20" step="1" value="${Math.round(Math.log2(rdSens()) * 10)}"><b id="rdSensVal">${rdSens().toFixed(1)}x</b></span></div>
      <div class="rd-row"><span>Send Alt+Tab and the Windows key<small>In full screen. Off: they stay on this PC</small></span><button type="button" class="rd-sw${loadPref("rdSystemKeys") ? " on" : ""}" id="rdSysKeys"></button></div>
      <div class="rd-keys"><button type="button" data-keys="win">Windows key</button><button type="button" data-keys="alttab">Alt Tab</button><button type="button" data-keys="altf4">Alt F4</button><button type="button" data-keys="taskmgr">Task Manager</button><button type="button" data-keys="lock">Lock that PC</button></div></div>
    ${c.elev ? `<div><h4>Open as admin</h4><div class="rd-keys">${Object.entries(RD_ADMIN_APPS).map(([k, v]) => `<button type="button" data-admin-open="${k}">${v}</button>`).join("")}</div></div>` : ""}`;
  $("rdSession").appendChild(p);
  const btn = $("rdMenuBtn").getBoundingClientRect();
  p.style.top = btn.bottom + 6 + "px";
  p.style.right = Math.max(8, innerWidth - btn.right) + "px";
  p.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
    c.mode = b.dataset.mode; savePref("rdMode", c.mode); rdSend(c, { mode: c.mode }); p.remove(); rdMenu();
  }));
  p.querySelectorAll("[data-screen]").forEach((b) => b.addEventListener("click", () => { p.remove(); rdSend(c, { screen: Number(b.dataset.screen) }); }));
  p.querySelectorAll("[data-keys]").forEach((b) => b.addEventListener("click", () => rdSend(c, { keys: b.dataset.keys })));
  p.querySelectorAll("[data-admin-open]").forEach((b) => b.addEventListener("click", () => { rdSend(c, { adminOpen: b.dataset.adminOpen }); p.remove(); }));
  $("rdInstantSw").addEventListener("click", () => { savePref("rdInstantMouse", !rdInstant()); rdCursorMode(); p.remove(); rdMenu(); });
  $("rdSens").addEventListener("input", (e) => { const v = Math.pow(2, Number(e.target.value) / 10); savePref("rdGameSens", v); $("rdSensVal").textContent = v.toFixed(1) + "x"; });
  $("rdSysKeys").addEventListener("click", () => { savePref("rdSystemKeys", !loadPref("rdSystemKeys")); p.remove(); rdMenu(); });
}

// ---- your mouse and keys go to the other PC

function rdInputs() {
  const area = $("rdInput"), video = $("rdVideo");
  if (!area) return;
  const at = (e) => {
    // Where on the other PC's screen: the picture is letterboxed inside the video box.
    const r = video.getBoundingClientRect(), vw = video.videoWidth || 16, vh = video.videoHeight || 9;
    const scale = Math.min(r.width / vw, r.height / vh), w = vw * scale, h = vh * scale;
    const x = (e.clientX - r.left - (r.width - w) / 2) / w, y = (e.clientY - r.top - (r.height - h) / 2) / h;
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
  };
  const live = () => rd.conn && rd.conn.phase === "on";
  let pending = null;
  let rel = null; // (3.1.2) Game mode: how far the mouse moved since the last frame
  const carry = { x: 0, y: 0 };
  const flushMove = () => {
    rdInputs.frame = 0;
    const c = rd.conn;
    if (!live()) return;
    if (rel && (rel.dx || rel.dy) && c.mv.readyState === "open") {
      // Speed applied here; the part smaller than a pixel is kept for next time so slow moves aren't lost.
      const k = rdSens(), x = rel.dx * k + carry.x, y = rel.dy * k + carry.y, dx = Math.round(x), dy = Math.round(y);
      carry.x = x - dx; carry.y = y - dy;
      if (dx || dy) c.mv.send(JSON.stringify({ e: [{ t: "r", dx, dy }] }));
    }
    rel = null;
    if (pending && c.mv.readyState === "open") c.mv.send(JSON.stringify({ e: [{ t: "m", ...pending }] }));
    pending = null;
  };
  const locked = () => document.pointerLockElement === area;
  area.addEventListener("pointermove", (e) => {
    if (!live()) return;
    if (locked()) {
      rel = rel || { dx: 0, dy: 0 };
      rel.dx += e.movementX; rel.dy += e.movementY;
      if (!rdInputs.frame) rdInputs.frame = requestAnimationFrame(flushMove);
      return;
    }
    pending = at(e);
    // (3.4.1) Sent right away (it used to wait for the next screen refresh, up to 16 ms), at most
    // every 4 ms so a fast gaming mouse doesn't flood the line.
    const now = performance.now();
    if (now - (rdInputs.sent || 0) >= 4) { rdInputs.sent = now; if (rdInputs.frame) { cancelAnimationFrame(rdInputs.frame); rdInputs.frame = 0; } flushMove(); }
    else if (!rdInputs.frame) rdInputs.frame = requestAnimationFrame(flushMove);
  });
  const btn = (e) => (e.button === 2 ? 2 : e.button === 1 ? 1 : 0);
  area.addEventListener("pointerdown", (e) => {
    if (!live()) return;
    e.preventDefault();
    area.focus();
    $("rdPop") && $("rdPop").remove();
    $("rdVolPop") && ($("rdVolPop").hidden = true);
    if (locked()) return rdSend(rd.conn, { e: [{ t: "d", b: btn(e) }] });
    try { area.setPointerCapture(e.pointerId); } catch (err) { /* not while the mouse is locked */ }
    if (rd.conn.game) { rdGameLock(); return; } // back into the game: this click only grabs the mouse
    if (rdLookOnly(rd.conn)) return rdPoint(rd.conn, at(e), e); // (4.0) only looking: a click points instead
    rdSend(rd.conn, { e: [{ t: "m", ...at(e) }, { t: "d", b: btn(e) }] });
  });
  area.addEventListener("pointerup", (e) => {
    if (!live()) return;
    if (locked()) return rdSend(rd.conn, { e: [{ t: "u", b: btn(e) }] });
    if (rdLookOnly(rd.conn)) return;
    if (!rd.conn.game) rdSend(rd.conn, { e: [{ t: "m", ...at(e) }, { t: "u", b: btn(e) }] });
  });
  area.addEventListener("contextmenu", (e) => e.preventDefault());
  area.addEventListener("wheel", (e) => {
    if (!live()) return;
    e.preventDefault();
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1.2; // lines / pages / pixels -> wheel steps of 120
    rdSend(rd.conn, { e: [{ t: "w", dy: e.deltaY * k, dx: e.deltaX * k }] });
  }, { passive: false });
  const key = (down) => (e) => {
    if (!live() || document.activeElement !== area) return;
    e.preventDefault();
    if (down && e.repeat && rd.conn.held.has(e.code)) { /* held: Windows repeats it there by itself */ return; }
    rd.conn.held[down ? "add" : "delete"](e.code);
    // (3.25) Copy and paste between the PCs: when Ctrl goes down, what you copied here goes over first (so
    // Ctrl+V pastes it there), and after Ctrl+C or Ctrl+X there, what was copied comes back here.
    if (down && !e.repeat && (e.code === "ControlLeft" || e.code === "ControlRight")) rdClipSend(rd.conn);
    if (!down && (e.code === "KeyC" || e.code === "KeyX") && e.ctrlKey) { const c = rd.conn; setTimeout(() => { if (rd.conn === c) rdSend(c, { clipAsk: 1 }); }, 350); }
    if (down && !e.repeat && e.code === "KeyV" && e.ctrlKey) rxPasted(rd.conn); // (4.3)
    rdSend(rd.conn, { e: [{ t: down ? "kd" : "ku", code: e.code }] });
  };
  area.addEventListener("keydown", key(true));
  area.addEventListener("keyup", key(false));
  area.addEventListener("blur", () => { // let go of anything still held (so no key gets stuck down there)
    const c = rd.conn;
    if (!c || !c.held.size) return;
    rdSend(c, { e: [...c.held].map((code) => ({ t: "ku", code })) });
    c.held.clear();
  });
}

// Every 2 seconds: how fast it is (shown at the top), and a ping so the other PC knows you're still there.
setInterval(async () => {
  const c = rd.conn;
  if (!c || c.phase === "calling") return;
  // (3.9.1) Nothing back from the other PC for 15 seconds while connected: it's gone. End it here too, so
  // connecting again starts clean (the screen used to sit frozen until you closed it yourself).
  if (c.phase === "on" && Date.now() - (c.heard || c.since) > 15000) return rdEnd("The connection dropped.");
  rdSend(c, { ping: Date.now() });
  try {
    const stats = await c.pc.getStats();
    let bytes = 0;
    let pair = "";
    stats.forEach((s) => { if (s.type === "transport" && s.selectedCandidatePairId) pair = s.selectedCandidatePairId; });
    let rtt = 0;
    stats.forEach((s) => {
      if (s.type === "inbound-rtp") {
        bytes += s.bytesReceived || 0;
        if (s.kind === "video") {
          c.fps = s.framesPerSecond || 0; c.height = s.frameHeight || 0;
          // (3.1) How long pictures wait here before they're shown (buffer + unpacking), since last time.
          const jbN = (s.jitterBufferEmittedCount || 0) - (c.jbN || 0), jbT = (s.jitterBufferDelay || 0) - (c.jbT || 0);
          const dN = (s.framesDecoded || 0) - (c.dN || 0), dT = (s.totalDecodeTime || 0) - (c.dT || 0);
          c.jbN = s.jitterBufferEmittedCount || 0; c.jbT = s.jitterBufferDelay || 0; c.dN = s.framesDecoded || 0; c.dT = s.totalDecodeTime || 0;
          c.buf = jbN > 0 ? (jbT / jbN) * 1000 : 0; c.dec = dN > 0 ? (dT / dN) * 1000 : 0;
          c.decName = s.decoderImplementation || "";
        }
      }
      if (s.type === "candidate-pair" && (s.id === pair || (!pair && s.nominated)) && s.currentRoundTripTime != null) rtt = s.currentRoundTripTime * 1000;
    });
    c.rtt = rtt || c.rttCtl || 0;
    c.bytes = bytes;
    const live = $("rdLive");
    if (live && c.phase === "on") {
      live.innerHTML = rdLiveHtml(c);
      live.title = rdDelayTitle(c);
    }
  } catch (e) { /* closed */ }
}, 2000);

function rdEnd(why, quiet) {
  const c = rd.conn;
  if (!c) return;
  if (!c.dev.help) rdKeepShot(c); // (3.16) for its card (not a friend's screen)
  rd.conn = null;
  if (c.dev.help && !c.switchingNow) { rdPost("/api/remote-help-end", { id: c.dev.help }); rd.helpDev = null; }
  clearInterval(c.wait); clearTimeout(c.giveUp);
  if (c.files) c.files.close();
  if (c.held.size) rdSend(c, { e: [...c.held].map((code) => ({ t: "ku", code })) });
  rdSend(c, { bye: true });
  if (c.phase === "calling" || c.phase === "joining") rdPost("/api/remote-signal", { to: c.id, kind: "bye", body: JSON.stringify({ nonce: c.nonce }) });
  setTimeout(() => { try { c.pc.close(); } catch (e) { /* gone */ } }, 200);
  if (quiet) return;
  rdSessionClose();
  if (why) rdModal(`<div class="rd-big-ic">${RD_ICONS.remote}</div><h2>Disconnected</h2><p>${rdEsc(why)}</p><div class="rd-acts"><button type="button" class="convert" id="rdOk">OK</button></div>`)
    .querySelector("#rdOk").addEventListener("click", rdModalClose);
  if (rd.open) rdDraw();
}

document.addEventListener("click", (e) => { // a click anywhere else closes the volume pop-up
  for (const pop of [$("rdVolPop"), $("rdResPop")]) if (pop && !pop.hidden && !e.target.closest(".rd-vol-wrap")) pop.hidden = true;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("rdResPop") && !$("rdResPop").hidden) $("rdResPop").hidden = true;
  else if (e.key === "Escape" && $("rdVolPop") && !$("rdVolPop").hidden) $("rdVolPop").hidden = true;
  else if (e.key === "Escape" && $("rdPop")) $("rdPop").remove();
  else if (e.key === "Escape" && $("rdFilesPop")) rxOpen(false);
  else if (e.key === "Escape" && $("rdModal") && !$("rdModal").querySelector("#rdYes")) rdModalClose();
});
// (2.38.2) When the app opens on the Remote page, the page was picked before this file loaded, so it
// never heard about it and stayed empty until you clicked Remote again.
if ($("remoteTab") && !$("remoteTab").hidden) rd.open = true;
remoteAccountChanged();
