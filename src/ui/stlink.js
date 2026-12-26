// (3.23.0) Storage through your account: reach your server PC from any of your PCs, with no Tailscale.
// The PCs find each other the way Remote does (short notes through your VaultHub account), then talk straight to
// each other over a locked WebRTC data channel. This page only carries bytes: the app's storage code talks HTTP to a
// small doorway on this PC (stlink.py), this page picks up those requests, sends them across, and hands back the
// answers. The server PC's side is stlink-host.js. See stlink.py for the whole picture.
//
// Uses rdPost, rdKeys, rdSign, rdVerify, rdFingerprint, rdCode, rdGathered, RD_ICE (remote-common.js) and st,
// stPost, stDrawKeep, stRefresh (storage.js).

const SL_FRAME = 64 * 1024;
const SL_HIGH = 512 * 1024; // (3.24.1 was 8 MB) what may wait to go out: on slow internet a click waited behind all of it
const SL_AHEAD = 8 * 1024 * 1024; // (3.24.1) how much of an upload may be on its way before the server PC has saved it

const SL = {
  devices: [], me: "", after: 0, keys: null, timer: 0, askAt: 0, primed: false,
  found: new Map(), // device id -> {id, name, at}: PCs that said "I'm a storage server"
  conn: null, // {id, name, pc, dc, nonce, state: connecting|waiting|up, code, last, ping, rx: Map}
  again: false, retryAt: 0, // (3.24.1) it dropped: keep trying to get it back, on any page
  status: "", // "" | connecting | waiting | up | failed
  error: "", code: "", name: "", ping: 0, bytes: { in: 0, out: 0, at: 0, inRate: 0, outRate: 0 },
};

const slOwner = () => typeof stIsOwner === "function" && stIsOwner();
const slWanted = () => slOwner() && ((typeof st !== "undefined" && st.open) || SL.conn || SL.again);
const slLast = () => { try { return localStorage.getItem("slLast") || ""; } catch (e) { return ""; } };
// Only the setup screen and the connection box show these, so only they are drawn again (not the file list).
function slRedraw() {
  if (typeof st === "undefined" || !st.open || typeof stDrawKeep !== "function" || !st.status) return;
  if (st.linkPop || (!st.here && !stTarget())) stDrawKeep();
}
const slLook4 = () => JSON.stringify([SL.devices.map((d) => [d.id, d.name, d.online, d.kind]), [...SL.found.keys()], SL.status, SL.code, SL.ping]);
function slNonce() { const b = crypto.getRandomValues(new Uint8Array(16)); return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); }

// Every few seconds while the Storage page is open (or a connection is up): your PCs, and notes for this one.
async function slTick() {
  clearTimeout(SL.timer);
  let wait = 3000;
  if (!slWanted()) { SL.timer = setTimeout(slTick, 5000); return; }
  try {
    if (!SL.keys) SL.keys = await rdKeys("ctrl");
    // (3.25.0) The list only comes back when it changed (Supabase's free plan).
    const res = await rdPost("/api/remote-hello", { ctrlKey: SL.keys.pub, after: SL.after, devs: SL.devs || "" });
    if (res.ok) {
      if (!res.same) { SL.devices = res.devices || []; SL.devs = res.devs || ""; }
      const me = SL.devices.find((d) => d.me);
      if (me) SL.me = me.id;
      for (const s of res.signals || []) {
        if (s.id <= SL.after) continue;
        SL.after = Math.max(SL.after, s.id);
        if (SL.primed) slSignal(s);
      }
      SL.primed = true;
      slLook();
    } else wait = 8000;
  } catch (e) { wait = 8000; }
  const look = slLook4();
  if (look !== SL.drawn) { SL.drawn = look; slRedraw(); }
  SL.timer = setTimeout(slTick, wait);
}

// Asks your other PCs (only the online ones) which is a storage server, now and then while none is reachable.
function slLook() {
  const viaTailscale = typeof st !== "undefined" && st.status && (st.status.servers || []).some((s) => s.via !== "account");
  if (viaTailscale) SL.again = false;
  if (viaTailscale || SL.conn || (typeof st !== "undefined" && st.here)) return; // (3.24.1: the server PC itself doesn't look)
  for (const [id, f] of SL.found) if (Date.now() - f.at > 90000) SL.found.delete(id);
  const last = slLast();
  const auto = last && SL.found.has(last) && SL.status !== "failed";
  if (auto) return Date.now() < SL.retryAt ? undefined : slConnect(last, true);
  if (Date.now() - SL.askAt < 20000) return;
  SL.askAt = Date.now();
  for (const d of SL.devices) {
    if (d.me || !d.online || d.kind === "phone") continue;
    rdPost("/api/remote-signal", { to: d.id, kind: "offer", body: JSON.stringify({ st: "ask", nonce: slNonce() }) });
  }
}

function slSignal(s) {
  let body;
  try { body = JSON.parse(s.body); } catch (e) { return; }
  if (!body || !body.st) return;
  if (s.kind === "answer" && body.st === "here") {
    const d = SL.devices.find((x) => x.id === s.from);
    if (!d) return;
    const had = SL.found.has(s.from);
    SL.found.set(s.from, { id: s.from, name: String(body.name || d.name || "Server PC").slice(0, 40), at: Date.now() });
    if (!had) { slLook(); slRedraw(); }
    return;
  }
  const c = SL.conn;
  if (!c || body.nonce !== c.nonce || s.from !== c.id) return;
  if (s.kind === "answer" && body.st === "answer") slAnswered(c, body).catch(() => slFail(c, "Couldn't connect. Try again."));
  if (s.kind === "bye" && body.st === "no") slFail(c, body.why === "busy" ? "Your server PC is busy with other PCs. Try again in a moment." : "Storage is off on that PC.");
}

// ---- connecting
async function slConnect(id, auto) {
  if (SL.conn) return;
  const d = SL.devices.find((x) => x.id === id);
  if (!d || !SL.keys) return;
  SL.retryAt = Date.now() + 10000;
  const pc = new RTCPeerConnection({ iceServers: RD_ICE });
  const dc = pc.createDataChannel("st", { ordered: true });
  dc.binaryType = "arraybuffer";
  dc.bufferedAmountLowThreshold = SL_HIGH / 2;
  const c = SL.conn = { id, name: (SL.found.get(id) || d).name, pc, dc, nonce: slNonce(), state: "connecting", last: Date.now(), rx: new Map(), auto };
  SL.status = "connecting"; SL.error = ""; SL.code = ""; SL.name = c.name;
  slRedraw();
  dc.onmessage = (m) => slMessage(c, m.data);
  dc.onclose = () => slDrop(c);
  pc.onconnectionstatechange = () => { if (["failed", "closed"].includes(pc.connectionState)) slDrop(c); };
  c.giveUp = setTimeout(() => { if (c.state === "connecting") slFail(c, "Couldn't reach it. Is VaultServer open on it, and online?"); }, 25000);
  await rdSideOpen();
  await pc.setLocalDescription(await pc.createOffer());
  await rdGathered(pc);
  const sdp = pc.localDescription.sdp;
  c.fpOffer = rdFingerprint(sdp);
  const ts = Math.floor(Date.now() / 1000);
  const sig = await rdSign(SL.keys.priv, `st-offer|${id}|${SL.me}|${c.fpOffer}|${c.nonce}|${ts}`);
  const mine = SL.devices.find((x) => x.me);
  const name = (typeof rd !== "undefined" && rd.info && rd.info.name) || (mine && mine.name) || "PC";
  await rdPost("/api/remote-signal", { to: id, kind: "offer", body: JSON.stringify({ st: "offer", sdp, key: SL.keys.pub, name, nonce: c.nonce, ts, sig }) });
}

async function slAnswered(c, body) {
  if (c.answered || typeof body.sdp !== "string" || typeof body.key !== "string") return;
  const fpAnswer = rdFingerprint(body.sdp);
  const d = SL.devices.find((x) => x.id === c.id);
  if (d && d.hostKey && d.hostKey !== body.key) return slFail(c, "That PC's key didn't match. Not connected, to be safe.");
  if (!fpAnswer || !(await rdVerify(body.key, `st-answer|${SL.me}|${c.id}|${fpAnswer}|${c.nonce}`, body.sig))) return slFail(c, "Couldn't connect. Try again.");
  c.answered = true;
  if (body.pair) { SL.code = c.code = await rdCode(SL.keys.pub, body.key, c.fpOffer, fpAnswer); c.state = SL.status = "waiting"; }
  await c.pc.setRemoteDescription({ type: "answer", sdp: body.sdp });
  slRedraw();
}

function slMessage(c, data) {
  c.last = Date.now();
  if (typeof data !== "string") return slPiece(c, data);
  let msg;
  try { msg = JSON.parse(data); } catch (e) { return; }
  if (!msg || typeof msg !== "object") return;
  if (msg.pong) { SL.ping = Math.max(1, Date.now() - msg.pong); return; }
  if (msg.waiting) { c.state = SL.status = "waiting"; return slRedraw(); }
  if (msg.no) return slFail(c, msg.no === "declined" ? "The server PC didn't allow this PC." : "Not allowed.");
  if (msg.ok) { c.v = Number(msg.v) || 1; return slUp(c, msg.name); }
  if (msg.sdp && c.lanes) return lnNote(c.lanes, msg, false).catch(() => {});
  if (Number.isInteger(msg.r)) {
    const rx = c.rx.get(msg.r);
    if (!rx) return; // (3.24.1) stopped on this side already
    if (msg.o) { rx.open = true; if (rx.wake) rx.wake(); return; } // (3.24.2) it's ready for pieces on the lanes
    if (msg.a) { rx.saved += Number(msg.a) || 0; if (rx.wake) rx.wake(); return; }
    if (msg.s) rx.chain = rx.chain.then(() => rdSidePost(0, "/api/st-link-head", { id: msg.r, s: msg.s, h: msg.h }));
    if (msg.end) lnEnd(rx.order, msg.err ? 0 : Number(msg.b) || 0, () => {
      rx.over = true;
      if (rx.wake) rx.wake();
      rx.chain = rx.chain.then(() => slFlush(rx, msg.r)).then(() => rdSidePost(0, "/api/st-link-end", { id: msg.r, err: msg.err || "" }));
      c.rx.delete(msg.r);
    });
  }
}

function slPiece(c, buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 4) return;
  const r = new DataView(buf).getUint32(0);
  const rx = c.rx.get(r);
  if (rx) lnPut(rx.order, rx.order.at, new Uint8Array(buf, 4), (b) => slGot(rx, r, b));
}

function slGot(rx, r, bytes) {
  SL.bytes.in += bytes.byteLength;
  rx.parts.push(bytes);
  rx.size += bytes.byteLength;
  // (3.24.1) Handed over as soon as the last piece is through (was: only per 1 MB, so a video started late).
  if (!rx.queued) { rx.queued = true; rx.chain = rx.chain.then(() => { rx.queued = false; return slFlush(rx, r); }); }
}

async function slFlush(rx, r) {
  if (!rx.size) return;
  const blob = new Blob(rx.parts);
  rx.parts = []; rx.size = 0;
  await rdSidePost(r, `/api/stl-data?id=${r}`, blob);
}

async function slUp(c, name) {
  if (c.state === "up") return;
  clearTimeout(c.giveUp);
  c.state = SL.status = "up";
  SL.again = false;
  SL.error = ""; SL.code = "";
  if (name) c.name = SL.name = String(name).slice(0, 40);
  try { localStorage.setItem("slLast", c.id); } catch (e) { /* fine */ }
  await stPost("link", { up: true, name: c.name, device: c.id });
  c.ticker = setInterval(() => {
    if (Date.now() - c.last > 25000) return slDrop(c); // (3.24.1 was 12 s: too quick on busy internet)
    if (c.dc.readyState === "open") c.dc.send(JSON.stringify({ ping: Date.now() }));
    const now = Date.now(), b = SL.bytes;
    if (b.at) { b.inRate = (b.in / (now - b.at)) * 1000; b.outRate = (b.out / (now - b.at)) * 1000; }
    b.in = 0; b.out = 0; b.at = now;
  }, 4000);
  if (c.dc.readyState === "open") c.dc.send(JSON.stringify({ ping: Date.now() }));
  if (c.v >= 3) { // (3.24.2) big files go over several connections at once (stlanes.js)
    c.lanes = lnMake((msg) => { if (c.dc.readyState === "open") c.dc.send(JSON.stringify(msg)); },
      (r, at, bytes) => { c.last = Date.now(); const rx = c.rx.get(r); if (rx) lnPut(rx.order, at, bytes, (b) => slGot(rx, r, b)); },
      () => slDrop(c));
    lnOpen(c.lanes);
  }
  slPump(c);
  if (typeof stRefresh === "function") stRefresh(true);
}

// Requests the app wants sent: picked up here (a long wait on the app), sent across, one by one per request.
async function slPump(c) {
  while (SL.conn === c && c.state === "up") {
    const res = await rdSidePost(0, "/api/st-link-next", { wait: 15 });
    if (SL.conn !== c) break;
    if (!res.ok) { await new Promise((r) => setTimeout(r, 1000)); continue; }
    const tell = (msg) => { if (c.v >= 2 && c.dc.readyState === "open") c.dc.send(JSON.stringify(msg)); };
    for (const [r, a] of res.rooms || []) tell({ r, a });
    for (const r of res.stops || []) {
      const rx = c.rx.get(r);
      if (rx) { rx.over = true; if (rx.wake) rx.wake(); c.rx.delete(r); }
      tell({ r, x: 1 });
    }
    for (const job of res.jobs || []) slRun(c, job).catch(() => { c.rx.delete(job.id); rdSidePost(0, "/api/st-link-end", { id: job.id, err: "gone" }); });
  }
}

async function slRun(c, job) {
  const rx = { chain: Promise.resolve(), parts: [], size: 0, queued: false, saved: 0, sent: 0, over: false, wake: null,
    open: false, order: lnOrder() };
  c.rx.set(job.id, rx);
  const fast = job.n > LN_FROM && lnReady(c.lanes);
  c.dc.send(JSON.stringify({ r: job.id, m: job.m, p: job.p, h: job.h, n: job.n, f: 1, l: fast ? 1 : 0 }));
  if (!job.n) return;
  const get = () => fetch(rdSideUrl(job.id, `/api/stl-body?id=${job.id}`))
    .then((res) => { if (!res.ok) throw new Error("gone"); return res.arrayBuffer(); });
  let next = get();
  const nap = () => new Promise((ok) => { rx.wake = ok; setTimeout(ok, 1000); });
  while (fast && !rx.open && !rx.over && SL.conn === c) await nap();
  for (;;) {
    const buf = new Uint8Array(await next);
    if (!buf.byteLength) break;
    next = get(); // (the next piece comes while this one goes out)
    next.catch(() => {});
    const step = fast ? LN_FRAME : SL_FRAME - 4;
    for (let at = 0; at < buf.byteLength; at += step) {
      const part = buf.subarray(at, Math.min(buf.byteLength, at + step));
      while (c.v >= 2 && rx.sent - rx.saved > SL_AHEAD && !rx.over && SL.conn === c) await nap();
      if (rx.over) return; // (3.24.1) stopped, or the server PC answered already (it's full, say)
      if (fast) {
        await lnSend(c.lanes, job.id, rx.sent, part, () => rx.over);
        rx.sent += part.byteLength;
        SL.bytes.out += part.byteLength;
        continue;
      }
      const out = new Uint8Array(part.byteLength + 4);
      new DataView(out.buffer).setUint32(0, job.id);
      out.set(part, 4);
      if (c.dc.readyState !== "open") throw new Error("closed");
      c.dc.send(out);
      rx.sent += part.byteLength;
      SL.bytes.out += part.byteLength;
      if (c.dc.bufferedAmount > SL_HIGH) await slRoom(c);
    }
  }
  c.dc.send(JSON.stringify({ r: job.id, e: 1, b: rx.sent }));
}

function slRoom(c) {
  return new Promise((ok) => {
    const dc = c.dc;
    const done = () => { dc.removeEventListener("bufferedamountlow", done); dc.removeEventListener("close", done); clearTimeout(t); ok(); };
    const t = setTimeout(done, 30000);
    dc.addEventListener("bufferedamountlow", done);
    dc.addEventListener("close", done);
  });
}

function slClose(c) {
  clearTimeout(c.giveUp);
  clearInterval(c.ticker);
  try { if (c.dc.readyState === "open") c.dc.send(JSON.stringify({ bye: 1 })); } catch (e) { /* fine */ }
  lnClose(c.lanes);
  try { c.pc.close(); } catch (e) { /* fine */ }
  for (const rx of c.rx.values()) { rx.over = true; if (rx.wake) rx.wake(); }
  if (SL.conn === c) SL.conn = null;
  if (c.state === "up") stPost("link", { up: false });
}

function slFail(c, why) {
  if (SL.conn !== c) return;
  const wasUp = c.state === "up";
  const again = c.auto && c.state === "connecting"; // (3.24.1) getting it back by itself: keeps trying, no error box
  slClose(c);
  SL.status = again ? "" : "failed"; SL.error = again ? "" : why; SL.code = "";
  if (!again) SL.again = false;
  if (wasUp && typeof stRefresh === "function") stRefresh(true);
  slRedraw();
}

// The connection dropped (sleep, Wi-Fi, the server PC restarted): try again by itself a few seconds later.
function slDrop(c) {
  if (SL.conn !== c) return;
  const wasUp = c.state === "up";
  slClose(c);
  if (!wasUp && c.auto) { SL.status = ""; slRedraw(); return; } // (slLook tries again)
  if (!wasUp) { SL.status = "failed"; SL.error = SL.error || "Couldn't connect to it directly. Both PCs need internet, and VaultServer open on the server PC."; slRedraw(); return; }
  SL.status = "";
  SL.again = true;
  SL.found.set(c.id, { id: c.id, name: c.name, at: Date.now() });
  if (typeof stRefresh === "function") stRefresh(true);
  setTimeout(() => { if (!SL.conn && SL.found.has(c.id)) slConnect(c.id, true); }, 3000);
}

// From the page: connect, stop waiting, disconnect.
function slAct(what, id) {
  if (what === "connect") { SL.status = ""; SL.error = ""; return slConnect(id || slLast()); }
  if (what === "cancel" || what === "disconnect") {
    SL.again = false;
    if (SL.conn) slClose(SL.conn);
    SL.status = ""; SL.error = ""; SL.code = "";
    if (what === "disconnect") { try { localStorage.removeItem("slLast"); } catch (e) { /* fine */ } SL.found.clear(); SL.askAt = Date.now(); }
    if (typeof stRefresh === "function") stRefresh(true);
    return slRedraw();
  }
}

slTick();
