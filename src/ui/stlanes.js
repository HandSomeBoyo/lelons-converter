// (3.24.2) Storage through your account, the fast part: big files go over several connections at once ("lanes").
// One WebRTC connection backs off hard every time the internet drops a packet, so a file crawled at 1 to 2 MB/s on
// a line that can do 12. Here the bytes are spread over LN_COUNT connections, and lnGrow keeps just enough on the
// way to fill the line without flooding it (it watches how much longer a tiny note takes than on a quiet line).
//
// Used by both sides: stlink.js (the PC you use) and stlink-host.js (the server PC). The lanes are set up through the
// connection that's already open and checked, so nobody else can add one. Small things stay on that first connection.
// A piece on a lane: [request id u32][where it goes in the file f64][bytes]. The other side
// answers each with its size, and puts the pieces back in order (lnPut). One extra lane only carries tiny "how long
// does this take" notes ("p<when>", answered with "q<when>"): those show how busy the line itself is.

const LN_COUNT = 8;
const LN_HEAD = 12;
const LN_FRAME = 32 * 1024;
const LN_FROM = 256 * 1024; // smaller things aren't worth it
const LN_LEAST = 192 * 1024, LN_MOST = 32 * 1024 * 1024; // how much may be on its way, all lanes together
const LN_EXTRA = 30; // ms the line may be behind: enough to keep it full, too little to flood it

// tell(msg): over the first connection. take(r, at, bytes): a piece came. gone(): a lane broke (the first one is
// most likely gone too).
function lnMake(tell, take, gone) {
  return {
    tell, take, gone, list: [], probe: null, asked: 0, got: 0, closed: false, out: 0, win: LN_LEAST, wake: [],
    least: Infinity, leastWas: Infinity, turn: 0, // the quiet line's answer time, now and in the turn before
    quietTill: 0, keep: 0, // a short pause to measure it again
    round: { at: 0, min: Infinity, full: false, got: 0 },
  };
}

function lnWire(L, lane, dc) {
  lane.dc = dc;
  dc.binaryType = "arraybuffer";
  dc.onopen = () => { lane.open = true; };
  if (dc.readyState === "open") lane.open = true;
  dc.onclose = () => { if (!L.closed && lane.open) L.gone(); };
  dc.onmessage = (m) => {
    if (L.closed) return;
    if (typeof m.data === "string") {
      if (m.data[0] === "p") { if (dc.readyState === "open") dc.send("q" + m.data.slice(1)); return; }
      if (m.data[0] === "q") return lnGrow(L, Math.max(1, lnNow() - Number(m.data.slice(1))));
      return lnAcked(L, lane, Number(m.data));
    }
    if (m.data.byteLength < LN_HEAD) return;
    const v = new DataView(m.data);
    if (dc.readyState === "open") dc.send(String(m.data.byteLength - LN_HEAD));
    L.take(v.getUint32(0), v.getFloat64(4), new Uint8Array(m.data, LN_HEAD));
  };
}

// The PC you use starts them, once it's connected.
function lnOpen(L) {
  for (let i = 0; i <= LN_COUNT; i++) {
    const pc = new RTCPeerConnection({ iceServers: RD_ICE });
    const lane = { i, pc, dc: null, open: false, out: 0 };
    L.list.push(lane);
    if (i === LN_COUNT) L.probe = lane;
    lnWire(L, lane, pc.createDataChannel("ln", i === LN_COUNT ? { ordered: false, maxRetransmits: 0 } : { ordered: false }));
    (async () => {
      await pc.setLocalDescription(await pc.createOffer());
      await rdGathered(pc);
      if (!L.closed) L.tell({ lane: i, sdp: pc.localDescription.sdp });
    })().catch(() => {});
  }
}

// A lane note from the other side: an offer (on the server PC) or its answer (on the PC you use).
async function lnNote(L, msg, host) {
  if (L.closed || typeof msg.sdp !== "string") return;
  const i = Number(msg.lane);
  if (!host) {
    const lane = L.list[i];
    if (lane && !lane.answered) { lane.answered = true; await lane.pc.setRemoteDescription({ type: "answer", sdp: msg.sdp }); }
    return;
  }
  if (!Number.isInteger(i) || i < 0 || i > LN_COUNT || L.list.some((x) => x.i === i)) return;
  const pc = new RTCPeerConnection({ iceServers: RD_ICE });
  const lane = { i, pc, dc: null, open: false, out: 0 };
  L.list.push(lane);
  if (i === LN_COUNT) L.probe = lane;
  pc.ondatachannel = (ev) => { if (ev.channel.label === "ln" && !lane.dc) lnWire(L, lane, ev.channel); };
  await pc.setRemoteDescription({ type: "offer", sdp: msg.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await rdGathered(pc);
  if (!L.closed) L.tell({ lane: i, sdp: pc.localDescription.sdp });
}

const lnReady = (L) => !!L && !L.closed && !!L.probe && L.probe.open && L.list.some((x) => x.open && x !== L.probe);

function lnClose(L) {
  if (!L || L.closed) return;
  L.closed = true;
  for (const lane of L.list) { try { lane.pc.close(); } catch (e) { /* already closed */ } }
  for (const w of L.wake.splice(0)) w();
}

const lnNow = () => Math.floor(performance.now()) >>> 0;

function lnAcked(L, lane, size) {
  if (!(size > 0)) return;
  lane.out = Math.max(0, lane.out - size);
  L.out = Math.max(0, L.out - size);
  L.got += size;
  lnAsk(L);
  for (const w of L.wake.splice(0)) w();
}

// A tiny note to see how busy the line is (only while something is being sent).
function lnAsk(L) {
  const now = lnNow(), dc = L.probe && L.probe.dc;
  if (now - L.asked < 10 || !dc || dc.readyState !== "open" || dc.bufferedAmount > 200) return;
  L.asked = now;
  dc.send("p" + now);
}

// How much may be on its way. Once per round trip: more while the notes come back as fast as on a quiet line, less
// when they get slower (the line is full, more would only be thrown away).
function lnGrow(L, took) {
  const now = lnNow(), r = L.round;
  if (!(took < 10000)) return;
  L.least = Math.min(L.least, took);
  r.min = Math.min(r.min, took);
  if (L.quietTill) {
    if (now < L.quietTill) return;
    L.quietTill = 0; L.win = L.keep;
    Object.assign(r, { at: now, min: Infinity, full: false, got: L.got });
    for (const w of L.wake.splice(0)) w();
    return;
  }
  const least = Math.min(L.least, L.leastWas), time = now - r.at;
  if (time < Math.max(20, least)) return;
  const want = (least + LN_EXTRA) / r.min;
  if (want < 1) L.win = Math.max(LN_LEAST, L.win * Math.max(0.7, want));
  else if (r.full) {
    const speed = (L.got - r.got) / time; // (no point in much more on its way than the line gets through)
    const most = Math.max(L.win * 0.95, 1024 * 1024 + speed * (least + LN_EXTRA) * 3);
    L.win = Math.min(LN_MOST, most, L.win * Math.min(1.25, want));
  }
  Object.assign(r, { at: now, min: Infinity, full: false, got: L.got });
  // Now and then the line is let empty for a moment, to see how fast it answers when it's quiet.
  if (!L.turn) L.turn = now;
  if (now - L.turn > 15000) {
    L.turn = now; L.leastWas = L.least; L.least = Infinity;
    L.keep = L.win; L.win = LN_LEAST / 2; L.quietTill = now + Math.min(400, 100 + 2 * least);
  }
}

// Sends one piece (LN_FRAME at most) when there's room. stopped(): nobody wants it anymore.
async function lnSend(L, r, at, bytes, stopped) {
  while (!L.closed && L.out >= L.win && !stopped()) {
    L.round.full = true;
    lnAsk(L);
    await new Promise((ok) => { L.wake.push(ok); });
  }
  if (stopped()) return;
  let lane = null;
  for (const x of L.list) if (x !== L.probe && x.open && x.dc.readyState === "open" && (!lane || x.out < lane.out)) lane = x;
  if (L.closed || !lane) throw new Error("closed");
  const out = new Uint8Array(bytes.byteLength + LN_HEAD);
  const v = new DataView(out.buffer);
  v.setUint32(0, r); v.setFloat64(4, at);
  out.set(bytes, LN_HEAD);
  lane.out += bytes.byteLength;
  L.out += bytes.byteLength;
  lane.dc.send(out);
}

// Pieces back in order. o = {at, stash, end}; give(bytes) gets them one after the other.
const lnOrder = () => ({ at: 0, stash: new Map(), size: -1, end: null });
function lnPut(o, at, bytes, give) {
  if (at < o.at || o.stash.has(at)) return;
  o.stash.set(at, bytes);
  for (let b; (b = o.stash.get(o.at)); ) { o.stash.delete(o.at); o.at += b.byteLength; give(b); }
  if (o.end && o.at >= o.size) { const end = o.end; o.end = null; end(); }
}
// "That was all of it" can come before the last pieces do: then it waits for them.
function lnEnd(o, size, done) {
  if (!(size > o.at)) return done();
  o.size = size; o.end = done;
}
