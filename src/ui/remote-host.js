// (2.37.0) The hidden sender: runs on the PC you control (remote-host.html, in its own hidden window).
// It waits for notes from your other PCs, checks they're really yours (keys + allowed on this PC + PIN),
// then sends this PC's screen and sound, and passes the mouse and keys on to remote.py.

const rh = { keys: null, me: null, after: 0, nonces: new Set(), sess: null, timer: 0, slow: 0, gate: Promise.resolve(), busyAt: 0 };

function rhSay(text) { document.getElementById("what").textContent = text; }

async function rhTick() {
  clearTimeout(rh.timer);
  // (3.0) 1.5 s so connecting starts sooner. (3.25.0) Only while something is going on (a note came in the last
  // minute, or a session): the rest of the day 4 s, so a PC left on all day doesn't use up the free online plan.
  let wait = rh.sess || Date.now() - rh.busyAt < 60000 ? 1500 : 4000;
  try {
    const info = await rdPost("/api/remote-info");
    if (info.ok) rh.me = info;
    if (info.ok && !rh.after && info.after) rh.after = info.after; // (4.0) started from standby: the note that woke it is next
    if (info.ok && info.help) { await rhHelpPoll(info.help); wait = 1500; }
    else if (rh.sess && rh.sess.help) rhEnd("left"); // (4.0) the friend's help was stopped or ran out
    if (!info.ok || !(info.host || info.storage)) { // (3.23.0) also on a storage server PC (see shSignal)
      wait = info.ok && info.help ? 1500 : 5000;
    } else {
      if (!rh.keys) rh.keys = await rdKeys("host");
      const res = await rdPost("/api/remote-hello", {
        sender: true, hostKey: rh.keys.pub, after: rh.after,
        width: Math.round(screen.width * devicePixelRatio), height: Math.round(screen.height * devicePixelRatio),
      });
      if (!res.ok) {
        wait = res.error === "owner_only" || res.error === "login" ? 60000 : 8000;
        rhSay(res.error === "owner_only" ? "Only the owner and admins can use Remote desktop." : "Not connected: " + res.error);
      } else {
        for (const s of res.signals || []) {
          if (s.id <= rh.after) continue;
          rh.after = Math.max(rh.after, s.id);
          rh.busyAt = Date.now();
          rhSignal(s).catch(() => {});
        }
      }
    }
  } catch (e) {
    wait = 8000;
  }
  if (wait === 4000 && (rh.sess || Date.now() - rh.busyAt < 60000)) wait = 1500; // (a note just came in)
  rh.timer = setTimeout(rhTick, wait);
}

// (4.0) A friend you allowed to help you (just now, on the pop-up): their notes come through the help
// notes on the server, not your own PCs' ones. Only their key, the one whose code you checked, gets in.
async function rhHelpPoll(help) {
  if (!rh.keys) rh.keys = await rdKeys("host");
  if (rh.helpId !== help.id) { rh.helpId = help.id; rh.helpAfter = 0; }
  const res = await rdPost("/api/remote-help-poll", { id: help.id, after: rh.helpAfter });
  if (!res.ok) return;
  if (res.status !== "allowed") { if (rh.sess && rh.sess.help) rhEnd("left"); return; }
  for (const s of res.signals || []) {
    if (s.id <= rh.helpAfter) continue;
    rh.helpAfter = Math.max(rh.helpAfter, s.id);
    rh.busyAt = Date.now();
    rhSignal({ ...s, from: `help:${help.id}:h`, help: help.id }).catch(() => {});
  }
}

function rhParse(text) { try { const v = JSON.parse(text); return v && typeof v === "object" ? v : null; } catch (e) { return null; } }

async function rhSignal(s) {
  const body = rhParse(s.body);
  if (!body) return;
  if (body.st) return s.help ? undefined : shSignal(s, body); // (3.23.0) storage through your account, not Remote
  if (s.kind === "bye") {
    if (rh.sess && rh.sess.from === s.from && body.nonce === rh.sess.nonce) rhEnd("left");
    return;
  }
  if (s.kind !== "offer") return;
  // (2.37.1) Hellos are checked one at a time, so two of them can't both start a session.
  const earlier = rh.gate;
  let release;
  rh.gate = new Promise((r) => { release = r; });
  await earlier;
  try {
    await rhOffer(s, body, release);
  } catch (e) {
    // (3.9.1) Something went wrong half way: end it, so this PC isn't stuck "in use" until a restart
    // (every later try was turned away as busy while your other PC showed it as Ready).
    if (rh.sess && rh.sess.nonce === body.nonce) rhEnd("dropped");
  } finally {
    release();
  }
}

async function rhOffer(s, body, release) {
  const help = s.help && rh.me && rh.me.help && rh.me.help.id === s.help ? rh.me.help : null;
  if (!rh.me || !(rh.me.host || help)) return; // (3.23.0) the hidden page also runs for storage only: no screen then
  if (s.help && (!help || body.key !== help.key)) return; // (4.0) only the friend you allowed
  const myId = help ? `help:${help.id}` : rh.me.device;
  // A fresh, signed hello from one of your PCs.
  const now = Date.now() / 1000;
  if (typeof body.sdp !== "string" || typeof body.key !== "string" || typeof body.sig !== "string") return;
  if (typeof body.nonce !== "string" || body.nonce.length < 16 || rh.nonces.has(body.nonce)) return;
  if (!Number.isFinite(Number(body.ts))) return;
  const fpOffer = rdFingerprint(body.sdp);
  if (!fpOffer) return;
  const ok = await rdVerify(body.key, `offer|${myId}|${s.from}|${fpOffer}|${body.nonce}|${body.ts}`, body.sig);
  if (!ok) return;
  // (3.25) The two clocks are too far apart: it's still turned away (an old hello could be sent again
  // otherwise), but now the other PC hears why instead of waiting for an answer that never comes.
  const skew = Math.round(now - Number(body.ts));
  if (!(Math.abs(skew) < 120)) {
    await rdPost("/api/remote-signal", { to: s.from, kind: "bye", body: JSON.stringify({ nonce: body.nonce, why: "clock", skew }) });
    return;
  }
  rh.nonces.add(body.nonce);
  // (2.37.1) The app remembers used hellos too: after a screen switch this page starts fresh, and it
  // mustn't answer the hello from before the switch again (that blocked the new one as "busy").
  if ((await rdPost("/api/remote-nonce", { nonce: body.nonce })).fresh !== true) return;
  // (3.9.1) The same PC calling again means it lost the last connection (a drop, sleep, Wi-Fi blip), even
  // if this side hasn't noticed yet. Let the new one in instead of turning it away as "busy".
  if (rh.sess && rh.sess.from === s.from && rh.sess.key === body.key) rhEnd("again", false);
  if (rh.sess) {
    await rdPost("/api/remote-signal", { to: s.from, kind: "bye", body: JSON.stringify({ nonce: body.nonce, why: "busy" }) });
    return;
  }
  // (4.0) A friend was allowed on the pop-up just now (for this one time, see remote.help_allow).
  const known = help ? true : (await rdPost("/api/remote-allowed", { key: body.key })).allowed === true;

  const pc = new RTCPeerConnection({ iceServers: RD_ICE });
  const sess = rh.sess = {
    pc, from: s.from, key: body.key, name: String(body.name || "PC").slice(0, 40), nonce: body.nonce,
    approved: known, pinOk: help ? true : !rh.me.pin, help: help ? help.id : null, started: false, last: Date.now(), ctl: null, queue: [], sending: false,
    mode: RD_MODES[body.mode] ? body.mode : "auto", screen: Number(body.screen) || 0, stream: null,
  };
  release(); // the next hello may be looked at now (it gets "busy")
  // (3.9.1) Watched from the start (it was only after the answer was sent, so a hiccup before that left
  // the session hanging forever).
  sess.timer = setInterval(() => rhWatch(sess), 700);
  pc.ondatachannel = (ev) => {
    const ch = ev.channel;
    if (ch.label === "files") { if (!sess.help && !sess.files) rhFiles(sess, ch); return; }
    if (ch.label === "ctl") { sess.ctl = ch; ch.onopen = () => rhReady(sess); if (ch.readyState === "open") rhReady(sess); }
    ch.onmessage = (m) => rhMessage(sess, m.data);
  };
  pc.onconnectionstatechange = () => {
    if (["failed", "closed"].includes(pc.connectionState) && rh.sess === sess) rhEnd("dropped");
  };
  await pc.setRemoteDescription({ type: "offer", sdp: body.sdp });
  for (const t of pc.getTransceivers()) t.direction = "sendonly";
  const answer = await pc.createAnswer();
  await pc.setLocalDescription({ type: "answer", sdp: rdTuneOpus(answer.sdp) });
  await rdGathered(pc);
  const sdp = pc.localDescription.sdp;
  const fpAnswer = rdFingerprint(sdp);
  sess.bound = `pw|${fpOffer}|${fpAnswer}|${body.nonce}`; // (3.3) what the password stamp is made for
  const sig = await rdSign(rh.keys.priv, `answer|${s.from}|${myId}|${fpAnswer}|${body.nonce}`);
  await rdPost("/api/remote-signal", {
    to: s.from, kind: "answer",
    body: JSON.stringify({ sdp, key: rh.keys.pub, pair: !known, pin: rh.me.pin && !help ? (rh.me.pinSalt || true) : false, nonce: body.nonce, sig }),
  });
  if (!known) {
    // First time: you have to allow it here, on this PC, after checking the code matches.
    const code = await rdCode(body.key, rh.keys.pub, fpOffer, fpAnswer);
    rhSay("Asking you to allow " + sess.name);
    const ask = await rdPost("/api/remote-ask", { name: sess.name, device: s.from, key: body.key, code });
    if (!ask.ok) return rhEnd("declined");
    const until = Date.now() + (rh.me.pin ? 300000 : 120000); // more time when they can type the password
    while (rh.sess === sess && !sess.approved && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 1000));
      const a = await rdPost("/api/remote-answered", { id: ask.id });
      if (a.answer === true) { sess.approved = true; break; }
      if (a.answer === false) return rhEnd("declined");
    }
    if (!sess.approved) return rhEnd("declined");
    rhReady(sess);
  }
}

// (4.3) Files between your own PCs (remotefiles.js). Nothing is taken or given before you're really in
// (allowed, password typed, session started), and never while a friend helps you.
function rhFiles(sess, ch) {
  const may = () => rh.sess === sess && sess.approved && sess.pinOk && sess.started && !sess.help;
  sess.files = rxLink(ch, {
    may,
    onNote: async (msg) => {
      if (!may()) return;
      if (msg.f === "show") rdPost("/api/remote-file-show", { path: String(msg.path || "") });
      if (msg.f === "ask") { // only what was copied (Ctrl+C) on this PC
        const r = await rxCopied();
        if (!may()) return;
        sess.files.say({ f: "list", n: r.files.length, error: r.error || "" });
        if (r.files.length) sess.files.send(r.files);
      }
    },
  });
  ch.addEventListener("message", () => { sess.last = Date.now(); });
}

function rhSend(sess, msg) {
  if (sess.ctl && sess.ctl.readyState === "open") sess.ctl.send(JSON.stringify(msg));
}

function rhReady(sess) {
  if (rh.sess !== sess || !sess.ctl || sess.ctl.readyState !== "open") return;
  // (3.3) With a password set, a PC that's new here may type it instead of someone pressing Allow.
  if (!sess.approved && !(rh.me.pin && !sess.pinOk)) { rhSend(sess, { waiting: true }); return; }
  if (!sess.pinOk) { rhSend(sess, { needPin: true, first: !sess.approved }); return; }
  rhGo(sess);
}

async function rhGo(sess) {
  if (sess.started) return;
  sess.started = true;
  const start = await rdPost("/api/remote-start", { key: sess.key, name: sess.name, screen: sess.screen });
  if (!start.ok) return rhEnd("declined");
  const m = RD_MODES[sess.mode];
  let stream;
  try {
    // The hidden window starts with a switch that picks the whole screen by itself (no picker).
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: m.fps, max: 60 }, height: { max: m.height }, cursor: "always" },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      systemAudio: "include", selfBrowserSurface: "exclude", surfaceSwitching: "exclude",
    });
  } catch (e) {
    rhSend(sess, { error: "screen" });
    return rhEnd("screen");
  }
  if (rh.sess !== sess) return stream.getTracks().forEach((t) => t.stop());
  sess.stream = stream;
  const video = stream.getVideoTracks()[0];
  // (3.0) When the screen is picked by itself (no picker), the engine leaves the sound out. Then the
  // sound comes from Windows itself (loopback.py) instead.
  // (3.1) Windows' own sound first (it's what you hear on this PC); the screen's sound only if that fails.
  let audio = await rhPcSound(sess).catch((e) => { sess.soundWhy = String(e && e.message || e); return null; });
  if (!audio && stream.getAudioTracks()[0]) { audio = stream.getAudioTracks()[0]; sess.soundHow = "screen"; }
  if (rh.sess !== sess) { if (sess.soundStop) sess.soundStop(); return stream.getTracks().forEach((t) => t.stop()); }
  for (const t of sess.pc.getTransceivers()) {
    const kind = t.receiver.track && t.receiver.track.kind;
    if (kind === "video") await t.sender.replaceTrack(video).catch(() => {});
    if (kind === "audio" && audio) await t.sender.replaceTrack(audio).catch(() => {});
  }
  await rhMode(sess, sess.mode);
  const set = video.getSettings();
  rhSend(sess, { ready: true, w: set.width, h: set.height, audio: !!audio, screens: rh.me.screens, screen: sess.screen, files: !sess.help,
    sound: audio ? sess.soundHow || "pc" : "none", soundWhy: sess.soundWhy || "" });
  rhSay("Sending to " + sess.name);
}

// (3.1.2) Smarter Auto: when this PC struggles (on battery, or the processor can't keep up), Auto
// steps down to a steady 30 fps at 1080p at most instead of collapsing to a few frames. Back up to 60
// after it's been fine (plugged in, processor keeping up) for about 30 seconds.
function rhEase(sess, cpu, lowFps) {
  if (sess.mode !== "auto") { sess.eased = false; sess.ok = 0; sess.bad = 0; return; }
  if (!sess.eased) {
    sess.bad = cpu || lowFps || sess.battery ? (sess.bad || 0) + 1 : 0;
    if (sess.bad >= 2 || sess.battery) { sess.eased = true; sess.ok = 0; rhMode(sess, "auto"); }
  } else {
    sess.ok = !sess.battery && !cpu ? (sess.ok || 0) + 1 : 0;
    if (sess.ok >= 15) { sess.eased = false; sess.bad = 0; rhMode(sess, "auto"); }
  }
}

async function rhMode(sess, mode) {
  let m = RD_MODES[mode] || RD_MODES.auto;
  if (mode === "auto" && sess.eased) m = { ...m, fps: 30, height: Math.min(m.height, 1080), bitrate: 10e6 };
  sess.mode = mode;
  const video = sess.stream && sess.stream.getVideoTracks()[0];
  if (!video) return;
  video.contentHint = m.hint;
  // (3.0) Never bigger than the picture on your other PC's window: fewer pixels = less delay and data.
  const height = Math.min(m.height, sess.viewH || m.height);
  await video.applyConstraints({ frameRate: { ideal: m.fps, max: 60 }, height: { max: height } }).catch(() => {});
  for (const t of sess.pc.getTransceivers()) {
    if (t.sender.track !== video) continue;
    const p = t.sender.getParameters();
    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = m.bitrate;
    p.encodings[0].maxFramerate = m.fps;
    p.degradationPreference = m.keep;
    await t.sender.setParameters(p).catch(() => {});
  }
}

async function rhMessage(sess, data) {
  if (rh.sess !== sess) return;
  sess.last = Date.now();
  const msg = rhParse(data);
  if (!msg) return;
  if (msg.ping) return rhSend(sess, { pong: msg.ping });
  if (msg.bye) return rhEnd("left");
  if (!sess.pinOk && rh.me.pin) {
    if (sess.checking || (typeof msg.pin !== "string" && typeof msg.proof !== "string")) return;
    sess.checking = true;
    const newcomer = sess.approved ? null : { key: sess.key, name: sess.name, device: sess.from };
    const r = await rdPost("/api/remote-pin", typeof msg.proof === "string"
      ? { proof: msg.proof, bound: sess.bound, newcomer } : { pin: msg.pin, newcomer });
    sess.checking = false;
    if (rh.sess !== sess) return;
    if (r.ok) { sess.pinOk = true; sess.approved = true; rhReady(sess); }
    else rhSend(sess, { pinBad: true, left: r.left, wait: r.wait, first: !sess.approved });
    return;
  }
  if (!sess.approved) return;
  if (!sess.started) return;
  if (Array.isArray(msg.e)) { sess.queue.push(...msg.e.slice(0, 100)); rhFlush(sess); }
  if (msg.mode && RD_MODES[msg.mode]) rhMode(sess, msg.mode);
  if (Number.isInteger(msg.viewH) && msg.viewH >= 360 && msg.viewH !== sess.viewH) { sess.viewH = msg.viewH; rhMode(sess, sess.mode); }
  if (Number.isInteger(msg.screen) && msg.screen !== sess.screen) {
    rhSend(sess, { switching: msg.screen });
    rhEnd("screen", false);
    rdPost("/api/remote-screen", { screen: msg.screen }); // the hidden window starts again on that screen
  }
  if (msg.keys) rhKeys(sess, msg.keys);
  if (!sess.help && typeof msg.adminOpen === "string") rdPost("/api/remote-admin-open", { what: msg.adminOpen }); // (4.4)
  // (4.0) A friend helping you points at something: a yellow dot on this screen for a moment.
  if (sess.help && Array.isArray(msg.point) && msg.point.length === 2) rdPost("/api/remote-help-point", { x: Number(msg.point[0]), y: Number(msg.point[1]) });
  // (4.0) A friend who may only look: no clipboard and no screen size either (keys and mouse are stopped in remote.py).
  // (Asked fresh, not from the last tick: "Only let them look" counts right away.)
  if (sess.help) {
    if (!("clip" in msg || msg.clipAsk || msg.res || msg.setRes || msg.cursor)) return;
    const now = await rdPost("/api/remote-info");
    if (rh.sess !== sess || !(now.help && now.help.control)) return;
  }
  // (3.25) Copy and paste between the PCs: what was copied there goes on this clipboard, and after a
  // Ctrl+C or Ctrl+X here, what got copied goes back.
  if (typeof msg.clip === "string") { sess.clip = msg.clip; rdPost("/api/remote-clip-set", { text: msg.clip.slice(0, 60000) }); }
  if (msg.clipAsk) {
    const r = await rdPost("/api/clipboard-text", { limit: 60000 });
    if (rh.sess === sess && r.ok && typeof r.text === "string" && r.text && r.text !== sess.clip) { sess.clip = r.text; rhSend(sess, { clip: r.text }); }
    if (!sess.help) { // (4.3) files copied there: offered on the other PC
      const f = await rdPost("/api/remote-file-peek");
      if (rh.sess === sess && f.ok) rhSend(sess, { copied: { n: f.n, name: f.name } });
    }
  }
  // (3.4.1) Screen size: the sizes this screen can use, or change it for now (back at the end).
  if (msg.res === "list") { const r = await rdPost("/api/remote-resolutions"); if (r.ok) rhSend(sess, { resList: r }); }
  if (Array.isArray(msg.setRes) && msg.setRes.length === 2) {
    const r = await rdPost("/api/remote-resolution", { w: Number(msg.setRes[0]), h: Number(msg.setRes[1]) });
    rhSend(sess, r.ok ? { resList: r } : { resErr: r.error || "it didn't work" });
  }
  if ((msg.cursor === "local" || msg.cursor === "picture") && msg.cursor !== sess.cursor) {
    sess.cursor = msg.cursor; sess.cur = "";
    const r = await rdPost("/api/remote-cursor", { hide: msg.cursor === "local" });
    rhCursor(sess, r.cur || "default");
  }
}

// The mouse and keys go to remote.py one batch at a time (the next batch waits for the last one).
async function rhFlush(sess) {
  if (sess.sending || !sess.queue.length) return;
  sess.sending = true;
  // Moves in between don't matter: only the newest one is kept, the clicks and keys all go.
  const list = [];
  for (const e of sess.queue.splice(0)) {
    const last = list[list.length - 1];
    if (e && e.t === "m" && last && last.t === "m") list[list.length - 1] = e;
    else if (e && e.t === "r" && last && last.t === "r") list[list.length - 1] = { t: "r", dx: last.dx + e.dx, dy: last.dy + e.dy }; // (3.1.2) moves add up
    else list.push(e);
  }
  const r = await rdPost("/api/remote-input", { e: list });
  sess.sending = false;
  if (r && r.stop) return rhEnd("stopped");
  rhCursor(sess, r && r.cur);
  rhAdmin(sess, r);
  // The app under the mouse picks its arrow a moment after the move: look again shortly after.
  clearTimeout(sess.curTimer);
  sess.curTimer = setTimeout(async () => {
    if (rh.sess !== sess) return;
    const st = await rdPost("/api/remote-host-state");
    rhCursor(sess, st.cur); rhAdmin(sess, st);
  }, 60);
  if (sess.queue.length) rhFlush(sess);
}

// (3.25) Tell the other PC when the window in front runs as admin (Windows blocks clicks and keys there).
// (4.4) Also: Windows' secure screen is up (an Allow question, the lock screen), and admin rights are on.
function rhAdmin(sess, st) {
  if (!st || typeof st.admin !== "boolean") return;
  const now = { admin: st.admin, secure: !!st.secure, elev: !!st.elev };
  if (now.admin === !!sess.admin && now.secure === !!sess.secure && now.elev === !!sess.elev) return;
  Object.assign(sess, now);
  rhSend(sess, now);
}

// (3.4.1) Tell the other PC which arrow to show (the instant mouse), only when it changed.
function rhCursor(sess, cur) {
  if (sess.cursor !== "local" || typeof cur !== "string" || !cur || cur === sess.cur) return;
  sess.cur = cur;
  rhSend(sess, { cur });
}

function rhKeys(sess, what) {
  const press = (...codes) => [...codes.map((c) => ({ t: "kd", code: c })), ...codes.reverse().map((c) => ({ t: "ku", code: c }))];
  const list = { win: press("MetaLeft"), alttab: press("AltLeft", "Tab"), altf4: press("AltLeft", "F4"),
    taskmgr: press("ControlLeft", "ShiftLeft", "Escape"), lock: [{ t: "cad" }] }[what];
  if (list) { sess.queue.push(...list); rhFlush(sess); }
}

async function rhWatch(sess) {
  if (rh.sess !== sess) return clearInterval(sess.timer);
  if (Date.now() - sess.last > 15000) return rhEnd("dropped"); // nothing from the other PC for a while
  if (!sess.started) return;
  // (3.1) About every 2 seconds: how long this PC takes to squeeze each picture, and with what (the
  // graphics card or the processor). The other PC adds it to the delay it shows.
  if ((sess.ticks = (sess.ticks || 0) + 1) % 3 === 0) {
    try {
      const st = await sess.pc.getStats();
      st.forEach((s) => {
        if (s.type !== "outbound-rtp" || s.kind !== "video") return;
        const n = s.framesEncoded - (sess.encN || 0), t = s.totalEncodeTime - (sess.encT || 0);
        sess.encN = s.framesEncoded; sess.encT = s.totalEncodeTime;
        rhSend(sess, { enc: { ms: n > 0 ? Math.round((t / n) * 1000) : 0, fps: Math.round(s.framesPerSecond || 0),
          gpu: s.powerEfficientEncoder === true, name: String(s.encoderImplementation || "").slice(0, 60), why: s.qualityLimitationReason || "",
          battery: !!sess.battery, eased: !!sess.eased } });
        rhEase(sess, s.qualityLimitationReason === "cpu", (s.framesPerSecond || 0) < 40);
      });
    } catch (e) { /* closed */ }
  }
  const st = await rdPost("/api/remote-host-state");
  if (st.ok) { sess.battery = st.battery; rhCursor(sess, st.cur); if (sess.started) rhAdmin(sess, st); }
  // (4.0) Tell the friend helping when "only look" was switched on or off here.
  if (sess.help && rh.me.help && rh.me.help.control !== sess.helpCtl) { sess.helpCtl = rh.me.help.control; rhSend(sess, { helpControl: sess.helpCtl }); }
  if (st.ok && st.stop) rhEnd("stopped");
}

function rhEnd(why, tell = true) {
  const sess = rh.sess;
  if (!sess) return;
  rh.sess = null;
  clearInterval(sess.timer);
  if (tell) rhSend(sess, { bye: why });
  if (sess.files) sess.files.close();
  setTimeout(() => {
    try { sess.pc.close(); } catch (e) { /* gone */ }
  }, 300);
  if (sess.stream) sess.stream.getTracks().forEach((t) => t.stop());
  if (sess.soundStop) sess.soundStop();
  if (why !== "screen") rdPost("/api/remote-end", { reason: why });
  rhSay("Waiting for your other PCs.");
  if (sess.help && why !== "screen" && why !== "again") rdPost("/api/remote-help-end", { id: sess.help });
}

// (3.0) This PC's own sound, from Windows (see loopback.py): raw samples over a local stream, made into a
// sound track for the connection.
// (3.1) The track is made with MediaStreamTrackGenerator when there is one: it doesn't need the page's
// sound to be "allowed to play" (a hidden window with no clicks may not be), which kept it silent before.
// Otherwise a small audio worklet (remote-sound.js) plays it into a track.
async function rhPcSound(sess) {
  const ctrl = new AbortController();
  const res = await fetch("/api/remote-sound", { headers: RD_TOKEN ? { "X-Lelons-Token": RD_TOKEN } : {}, signal: ctrl.signal });
  const fmt = JSON.parse(res.headers.get("X-Sound") || "null");
  if (!res.ok || !res.body || !fmt || !fmt.rate || !fmt.channels) {
    let why = "no sound from Windows";
    try { why = (await res.json()).error || why; } catch (e) { /* not JSON */ }
    ctrl.abort();
    throw new Error(why);
  }
  let push, track;
  if (typeof MediaStreamTrackGenerator === "function" && typeof AudioData === "function") {
    const gen = new MediaStreamTrackGenerator({ kind: "audio" });
    const writer = gen.writable.getWriter();
    let ts = 0, last = 0;
    push = (l, r) => {
      const n = l.length, now = performance.now() * 1000;
      if (now - last > 200000) ts = now; // after a pause (nothing playing), start the clock again from now
      last = now;
      const data = new Float32Array(n * 2);
      data.set(l); data.set(r, n);
      writer.write(new AudioData({ format: "f32-planar", sampleRate: fmt.rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(ts), data })).catch(() => {});
      ts += (n * 1e6) / fmt.rate;
    };
    sess.soundStop = () => { ctrl.abort(); writer.close().catch(() => {}); gen.stop(); };
    track = gen;
    sess.soundHow = "pc";
  } else {
    const ctx = new AudioContext({ sampleRate: fmt.rate, latencyHint: "interactive" });
    await ctx.audioWorklet.addModule("remote-sound.js");
    const node = new AudioWorkletNode(ctx, "rd-feed", { numberOfInputs: 0, outputChannelCount: [2] });
    const dest = ctx.createMediaStreamDestination();
    node.connect(dest);
    await ctx.resume().catch(() => {});
    if (ctx.state !== "running") sess.soundWhy = "sound engine is " + ctx.state;
    push = (l, r) => node.port.postMessage({ l, r }, [l.buffer, r.buffer]);
    sess.soundStop = () => { ctrl.abort(); ctx.close().catch(() => {}); };
    track = dest.stream.getAudioTracks()[0] || null;
    sess.soundHow = "pc-worklet";
  }
  const ch = fmt.channels, bytes = fmt.kind === "s16" ? 2 : 4, frame = ch * bytes;
  const reader = res.body.getReader();
  (async () => {
    let rest = new Uint8Array(0);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      let buf = value;
      if (rest.length) { buf = new Uint8Array(rest.length + value.length); buf.set(rest); buf.set(value, rest.length); }
      const n = Math.floor(buf.length / frame);
      rest = buf.slice(n * frame);
      if (!n) continue;
      const dv = new DataView(buf.buffer, buf.byteOffset, n * frame);
      const l = new Float32Array(n), r = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const o = i * frame;
        if (bytes === 4) { l[i] = dv.getFloat32(o, true); r[i] = ch > 1 ? dv.getFloat32(o + 4, true) : l[i]; }
        else { l[i] = dv.getInt16(o, true) / 32768; r[i] = ch > 1 ? dv.getInt16(o + 2, true) / 32768 : l[i]; }
      }
      push(l, r);
    }
  })().catch(() => {});
  return track;
}

rhTick();
