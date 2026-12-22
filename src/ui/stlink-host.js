// (3.23.0) Storage through your account, the server PC's side. Runs in the hidden page (remote-host.html) next to
// the Remote sender, while this PC is your storage server. Your other PCs (ui/stlink.js) find it with a short note
// ("are you a storage server?"), then open a locked WebRTC connection. Nothing goes through our server but the notes.
//
// Safety, like Remote: every hello is signed with the other PC's own key and covers the connection's lock. A PC
// that's new here has to be allowed ON THIS PC first, after checking that both PCs show the same 6-digit code.
// Allowed for storage is its own list: it doesn't let that PC control this one. Every request that comes across
// still carries your sign-in, and the storage server checks it like it always does (storage.py).
//
// Uses rdPost, rdKeys, rdSign, rdVerify, rdFingerprint, rdCode, rdGathered, RD_ICE (remote-common.js) and rh
// (remote-host.js).

const SH_FRAME = 64 * 1024; // the most one message on the data channel carries
const SH_HIGH = 512 * 1024; // how much may wait to go out before reading more (3.24.1: was 8 MB, see SL_HIGH)
const SH_AHEAD = 8 * 1024 * 1024; // (3.24.1) how much of one answer may be on its way before the other PC took it
const sh = { sess: new Map() }; // nonce -> session

const shBye = (to, nonce, why) => rdPost("/api/remote-signal", { to, kind: "bye", body: JSON.stringify({ st: "no", nonce, why }) });

async function shSignal(s, body) {
  if (s.kind === "offer" && body.st === "ask") {
    // "Are you a storage server?" Yes, with this PC's name (nothing else).
    if (!rh.me || !rh.me.storage || typeof body.nonce !== "string") return;
    return rdPost("/api/remote-signal", { to: s.from, kind: "answer", body: JSON.stringify({ st: "here", nonce: body.nonce.slice(0, 64), name: rh.me.name }) });
  }
  if (s.kind === "bye" && body.st === "bye") {
    const sess = sh.sess.get(body.nonce);
    if (sess && sess.from === s.from) shEnd(sess);
    return;
  }
  if (s.kind === "offer" && body.st === "offer") return shOffer(s, body).catch(() => {});
}

async function shOffer(s, body) {
  if (!rh.me || !rh.me.storage) return shBye(s.from, body.nonce, "off");
  const now = Date.now() / 1000;
  if (typeof body.sdp !== "string" || typeof body.key !== "string" || typeof body.sig !== "string") return;
  if (typeof body.nonce !== "string" || body.nonce.length < 16 || body.nonce.length > 64 || rh.nonces.has(body.nonce)) return;
  if (!(Math.abs(now - Number(body.ts)) < 120)) return;
  const fpOffer = rdFingerprint(body.sdp);
  if (!fpOffer) return;
  if (!(await rdVerify(body.key, `st-offer|${rh.me.device}|${s.from}|${fpOffer}|${body.nonce}|${body.ts}`, body.sig))) return;
  rh.nonces.add(body.nonce);
  if ((await rdPost("/api/remote-nonce", { nonce: body.nonce })).fresh !== true) return;
  // The same PC again (it lost the last connection): the old one goes.
  for (const old of sh.sess.values()) if (old.from === s.from && old.key === body.key) shEnd(old);
  if (sh.sess.size >= 4) return shBye(s.from, body.nonce, "busy");
  if (!rh.keys) rh.keys = await rdKeys("host");
  await rdSideOpen();
  const known = (await rdPost("/api/remote-allowed", { key: body.key, what: "storage" })).allowed === true;
  const pc = new RTCPeerConnection({ iceServers: RD_ICE });
  const sess = {
    pc, dc: null, from: s.from, key: body.key, name: String(body.name || "PC").slice(0, 40), nonce: body.nonce,
    approved: known, last: Date.now(), jobs: new Map(),
  };
  sh.sess.set(sess.nonce, sess);
  sess.timer = setInterval(() => { if (Date.now() - sess.last > 30000) shEnd(sess); }, 5000);
  pc.ondatachannel = (ev) => {
    if (ev.channel.label !== "st") return;
    const ch = sess.dc = ev.channel;
    ch.binaryType = "arraybuffer";
    ch.bufferedAmountLowThreshold = SH_HIGH / 2;
    ch.onopen = () => shReady(sess);
    ch.onmessage = (m) => shMessage(sess, m.data);
    ch.onclose = () => shEnd(sess);
    if (ch.readyState === "open") shReady(sess);
  };
  pc.onconnectionstatechange = () => { if (["failed", "closed"].includes(pc.connectionState)) shEnd(sess); };
  await pc.setRemoteDescription({ type: "offer", sdp: body.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await rdGathered(pc);
  const sdp = pc.localDescription.sdp;
  const fpAnswer = rdFingerprint(sdp);
  const sig = await rdSign(rh.keys.priv, `st-answer|${s.from}|${rh.me.device}|${fpAnswer}|${body.nonce}`);
  await rdPost("/api/remote-signal", {
    to: s.from, kind: "answer", body: JSON.stringify({ st: "answer", sdp, key: rh.keys.pub, pair: !known, nonce: body.nonce, sig, name: rh.me.name }),
  });
  if (known) return;
  // First time: you allow it here, after checking the code is the same on both PCs.
  const code = await rdCode(body.key, rh.keys.pub, fpOffer, fpAnswer);
  const ask = await rdPost("/api/remote-ask", { name: sess.name, device: s.from, key: body.key, code, what: "storage" });
  if (!ask.ok) return shNo(sess, "declined");
  const until = Date.now() + 120000;
  while (sh.sess.get(sess.nonce) === sess && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 1000));
    sess.last = Date.now();
    const a = await rdPost("/api/remote-answered", { id: ask.id });
    if (a.answer === true) { sess.approved = true; return shReady(sess); }
    if (a.answer === false) return shNo(sess, "declined");
  }
  shNo(sess, "declined");
}

function shSend(sess, msg) {
  if (sess.dc && sess.dc.readyState === "open") sess.dc.send(typeof msg === "string" || msg instanceof ArrayBuffer || ArrayBuffer.isView(msg) ? msg : JSON.stringify(msg));
}

function shReady(sess) {
  if (!sess.dc || sess.dc.readyState !== "open") return;
  shSend(sess, sess.approved ? { ok: 1, name: rh.me.name, v: 3 } : { waiting: 1 });
}

function shNo(sess, why) {
  shSend(sess, { no: why });
  setTimeout(() => shEnd(sess), 500);
}

function shEnd(sess) {
  if (sh.sess.get(sess.nonce) !== sess) return;
  sh.sess.delete(sess.nonce);
  clearInterval(sess.timer);
  for (const job of sess.jobs.values()) shStop(job);
  lnClose(sess.lanes);
  try { sess.pc.close(); } catch (e) { /* already closed */ }
  rdPost("/api/st-link-close", { prefix: sess.nonce });
}

function shMessage(sess, data) {
  sess.last = Date.now();
  if (typeof data !== "string") return shPiece(sess, data);
  let msg;
  try { msg = JSON.parse(data); } catch (e) { return; }
  if (!msg || typeof msg !== "object") return;
  if (msg.ping) return shSend(sess, { pong: msg.ping });
  if (msg.bye) return shEnd(sess);
  if (!sess.approved) return;
  if (msg.sdp) { // (3.24.2) big files go over several connections at once (stlanes.js)
    if (!sess.lanes) sess.lanes = lnMake((m) => shSend(sess, m), (r, at, bytes) => { sess.last = Date.now(); shPut(sess, r, at, bytes); }, () => shEnd(sess));
    return lnNote(sess.lanes, msg, true).catch(() => {});
  }
  if (Number.isInteger(msg.r) && typeof msg.m === "string") return shOpen(sess, msg);
  if (Number.isInteger(msg.r) && (msg.a || msg.x)) { // (3.24.1) it took some of an answer, or doesn't want the rest
    const job = sess.jobs.get(msg.r);
    if (!job) return;
    if (msg.a) { job.taken += Number(msg.a) || 0; if (job.wake) job.wake(); return; }
    shStop(job);
    sess.jobs.delete(msg.r);
    rdSidePost(0, "/api/st-link-close", { key: job.key });
    return;
  }
  if (Number.isInteger(msg.r) && msg.e) {
    const job = sess.jobs.get(msg.r);
    if (job) lnEnd(job.order, Number(msg.b) || 0, () => { job.ended = true; job.chain = job.chain.then(() => shFlush(sess, job, true)); });
  }
}

function shStop(job) {
  job.ok = false;
  job.stop = true;
  if (job.reader) job.reader.cancel().catch(() => {});
  if (job.wake) job.wake();
}

// A request came across: the app makes it to the storage server here (stlink.Outbound).
function shOpen(sess, msg) {
  const key = `${sess.nonce}:${msg.r}`;
  const job = { r: msg.r, key, n: Number(msg.n) || 0, parts: [], size: 0, ended: false, chain: Promise.resolve(), ok: true,
    queued: false, flow: !!msg.f, sent: 0, taken: 0, stop: false, reader: null, wake: null, port: msg.r, order: lnOrder() };
  sess.jobs.set(msg.r, job);
  if (msg.l) shSend(sess, { r: msg.r, o: 1 });
  job.chain = rdSidePost(0, "/api/st-link-open", { key, m: msg.m, p: msg.p, h: msg.h, n: job.n, via: sess.name, pc: sess.key }).then((res) => {
    if (job.stop) return rdSidePost(0, "/api/st-link-close", { key }); // (stopped while it opened)
    if (!res.ok) { job.ok = false; return shFail(sess, job, res.error === "not_allowed" ? "not_allowed" : "gone"); }
    if (!job.n) shAnswer(sess, job);
  });
}

function shPiece(sess, buf) {
  if (!sess.approved || !(buf instanceof ArrayBuffer) || buf.byteLength < 4) return;
  shPut(sess, new DataView(buf).getUint32(0), -1, new Uint8Array(buf, 4));
}

// A piece of an upload. at: where it goes (-1: right after the one before).
function shPut(sess, r, at, bytes) {
  const job = sess.jobs.get(r);
  if (!job) return;
  lnPut(job.order, at < 0 ? job.order.at : at, bytes, (b) => {
    job.parts.push(b);
    job.size += b.byteLength;
    if (!job.queued) { job.queued = true; job.chain = job.chain.then(() => { job.queued = false; return shFlush(sess, job, false); }); }
  });
}

async function shFlush(sess, job, last) {
  if (!job.ok) return;
  if (job.size) {
    const blob = new Blob(job.parts), size = job.size;
    job.parts = []; job.size = 0;
    const res = await rdSidePost(job.port, `/api/stl-in?id=${encodeURIComponent(job.key)}`, blob);
    if (job.stop) return;
    if (res.ok && job.flow) shSend(sess, { r: job.r, a: size });
    if (!res.ok) { job.ok = false; return shFail(sess, job, "gone"); }
  }
  if (last) shAnswer(sess, job);
}

function shFail(sess, job, err) {
  sess.jobs.delete(job.r);
  if (!job.stop) shSend(sess, { r: job.r, end: 1, err });
  rdSidePost(0, "/api/st-link-close", { key: job.key });
}

// The storage server's answer, sent back as it comes (and only as fast as the connection takes it).
async function shAnswer(sess, job) {
  let res;
  try {
    res = await fetch(rdSideUrl(job.port, `/api/stl-out?key=${encodeURIComponent(job.key)}`));
  } catch (e) { return shFail(sess, job, "gone"); }
  if (!res.ok || !res.headers.get("X-Tun-Status")) return shFail(sess, job, "gone");
  let head = {};
  try { head = JSON.parse(res.headers.get("X-Tun-Headers") || "{}"); } catch (e) { head = {}; }
  shSend(sess, { r: job.r, s: Number(res.headers.get("X-Tun-Status")), h: head });
  const reader = job.reader = res.body.getReader();
  if (job.stop) return void reader.cancel().catch(() => {});
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (let at = 0, step; at < value.byteLength; at += step) {
        const fast = job.fast = job.fast || (job.sent >= LN_FROM && lnReady(sess.lanes));
        step = fast ? LN_FRAME : SH_FRAME - 4;
        const part = value.subarray(at, Math.min(value.byteLength, at + step));
        if (!sess.dc || sess.dc.readyState !== "open") throw new Error("closed");
        if (job.stop) return;
        if (fast) await lnSend(sess.lanes, job.r, job.sent, part, () => job.stop);
        else {
          const out = new Uint8Array(part.byteLength + 4);
          new DataView(out.buffer).setUint32(0, job.r);
          out.set(part, 4);
          sess.dc.send(out);
        }
        job.sent += part.byteLength;
        sess.last = Date.now();
        if (!fast && sess.dc.bufferedAmount > SH_HIGH) await shRoom(sess);
        while (job.flow && job.sent - job.taken > SH_AHEAD && !job.stop) {
          await new Promise((ok) => { job.wake = ok; setTimeout(ok, 1000); });
        }
      }
    }
    if (job.stop) return;
    sess.jobs.delete(job.r);
    shSend(sess, { r: job.r, end: 1, b: job.sent });
  } catch (e) {
    reader.cancel().catch(() => {});
    shFail(sess, job, "gone");
  }
}

function shRoom(sess) {
  return new Promise((ok) => {
    const dc = sess.dc;
    const done = () => { dc.removeEventListener("bufferedamountlow", done); dc.removeEventListener("close", done); clearTimeout(t); ok(); };
    const t = setTimeout(done, 30000);
    dc.addEventListener("bufferedamountlow", done);
    dc.addEventListener("close", done);
  });
}
