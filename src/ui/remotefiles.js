// (4.3) Files between your PCs while you control one of them (Remote). Loaded by both sides: the Remote
// page and the hidden sender (remote-host.html). The files go over the Remote connection itself, on a
// data channel of their own ("files"), so there's no server in between and no size limit.
//
// One file at a time per direction: a "put" note, its bytes in small pieces, then "end". The side that
// gets it writes it down through the app (remotefiles.py) and says how far it is, so the sender never
// runs too far ahead of a slow drive.

const RX_PIECE = 64 * 1024;           // one message on the channel
const RX_BLOCK = 4 * 1024 * 1024;     // read and written this much at a time
const RX_AHEAD = 32 * 1024 * 1024;    // how much may be on its way before the other side wrote it down
const RX_BUFFER = 1024 * 1024;        // how much may wait inside the channel (keeps the mouse and keys quick)

async function rxFetch(path, headers, body) {
  if (RD_TOKEN) headers["X-Lelons-Token"] = RD_TOKEN;
  return fetch(path, { method: "POST", headers, body });
}

// ch: the data channel. opts.may(): is the other side allowed to do this right now?
// opts.onChange(t): a file's progress changed. opts.onNote(msg): the other side's notes for the page.
function rxLink(ch, opts) {
  const link = { ch, list: [], sending: false, queue: [], incoming: null, closed: false };
  ch.binaryType = "arraybuffer";
  ch.bufferedAmountLowThreshold = 256 * 1024;
  const say = (msg) => { if (ch.readyState === "open") ch.send(JSON.stringify(msg)); };
  const change = (t) => { if (opts.onChange) opts.onChange(t); };

  // ---- sending

  link.send = (items) => { // items: [{ name, size, sub, file?, tok? }]
    const batch = Math.random().toString(36).slice(2);
    for (const it of items) {
      const t = { id: Math.random().toString(36).slice(2, 12), dir: "out", name: it.name, size: it.size, sub: it.sub || "", batch, done: 0, acked: 0,
        state: "wait", file: it.file, tok: it.tok, at: Date.now() };
      link.list.push(t); link.queue.push(t); change(t);
    }
    pump();
  };

  const read = async (t, at, n) => {
    if (t.file) return t.file.slice(at, at + n).arrayBuffer();
    const res = await rxFetch("/api/remote-file-read", { "Content-Type": "application/json" }, JSON.stringify({ tok: t.tok, at, n }));
    if (!res.ok) throw new Error("read");
    return res.arrayBuffer();
  };
  const room = () => new Promise((go) => {
    if (ch.bufferedAmount < RX_BUFFER) return go();
    const tick = setInterval(() => { if (ch.bufferedAmount < RX_BUFFER || link.closed) { clearInterval(tick); ch.onbufferedamountlow = null; go(); } }, 50);
    ch.onbufferedamountlow = () => { clearInterval(tick); ch.onbufferedamountlow = null; go(); };
  });

  async function pump() {
    if (link.sending) return;
    link.sending = true;
    while (link.queue.length && !link.closed) {
      const t = link.queue.shift();
      if (t.state !== "wait") continue;
      t.state = "go"; t.start = Date.now(); change(t);
      say({ f: "put", id: t.id, name: t.name, size: t.size, sub: t.sub, batch: t.batch });
      try {
        for (let at = 0; at < t.size && t.state === "go" && !link.closed;) {
          const block = await read(t, at, Math.min(RX_BLOCK, t.size - at));
          if (!block.byteLength) throw new Error("short");
          for (let p = 0; p < block.byteLength && t.state === "go" && !link.closed; p += RX_PIECE) {
            await room();
            if (link.closed) break;
            ch.send(block.slice(p, p + RX_PIECE));
          }
          at += block.byteLength;
          t.done = at; change(t);
          while (t.done - t.acked > RX_AHEAD && t.state === "go" && !link.closed) await new Promise((r) => { t.wake = r; setTimeout(r, 1000); });
        }
      } catch (e) {
        if (t.state === "go") { t.state = "err"; t.error = t.file ? "Couldn't read it on this PC." : "Couldn't read it. Copy it again."; say({ f: "stop", id: t.id }); change(t); }
      }
      if (t.state === "go") say({ f: "end", id: t.id });
      if (t.tok) rdPost("/api/remote-file-done", { tok: t.tok });
    }
    link.sending = false;
  }

  // ---- getting

  const flush = (cur) => {
    if (!cur.len) return;
    const pieces = cur.pieces, at = cur.at, len = cur.len;
    cur.pieces = []; cur.at += len; cur.len = 0;
    cur.chain = cur.chain.then(async () => {
      if (cur.t.state !== "go") return;
      const res = await rxFetch("/api/remote-file-write", { "X-File": cur.fid, "X-At": String(at) }, new Blob(pieces));
      const r = await res.json();
      if (!r.ok) throw new Error(r.error || "write");
      cur.t.done = r.got; change(cur.t);
      say({ f: "ack", id: cur.t.id, got: r.got });
    });
    cur.chain.catch((e) => fail(cur, e.message));
  };
  const fail = (cur, why) => {
    if (cur.t.state !== "go") return;
    cur.t.state = "err"; cur.t.error = why || "Couldn't save it."; change(cur.t);
    if (cur.fid) rdPost("/api/remote-file-cancel", { id: cur.fid });
    say({ f: "err", id: cur.t.id, error: cur.t.error });
  };

  function take(msg) {
    const t = { id: String(msg.id), dir: "in", name: String(msg.name || "file").slice(0, 200), size: Number(msg.size) || 0, sub: String(msg.sub || ""), done: 0, state: "go", at: Date.now(), start: Date.now() };
    const cur = link.incoming = { t, pieces: [], len: 0, at: 0, chain: Promise.resolve(), fid: null };
    link.list.push(t); change(t);
    if (opts.may && !opts.may()) { fail(cur, "That PC didn't take it."); return; }
    cur.chain = cur.chain.then(async () => {
      const r = await rdPost("/api/remote-file-begin", { name: t.name, size: t.size, sub: t.sub, batch: String(msg.batch || "") });
      if (!r.ok) throw new Error(r.error || "Couldn't save it.");
      cur.fid = r.id;
      if (t.state !== "go") rdPost("/api/remote-file-cancel", { id: r.id });
    });
    cur.chain.catch((e) => fail(cur, e.message));
  }
  function finish(cur) {
    flush(cur);
    cur.chain.then(async () => {
      if (cur.t.state !== "go") return;
      const r = await rdPost("/api/remote-file-finish", { id: cur.fid });
      if (!r.ok) throw new Error(r.error || "Couldn't save it.");
      cur.t.state = "done"; cur.t.saved = r.name; cur.t.path = r.path; cur.t.end = Date.now(); change(cur.t);
      say({ f: "saved", id: cur.t.id, name: r.name, path: r.path });
    }).catch((e) => fail(cur, e.message));
  }

  link.stop = (id) => {
    const t = link.list.find((x) => x.id === id);
    if (!t || !["wait", "go"].includes(t.state)) return;
    const was = t.state;
    t.state = "stop"; change(t);
    if (t.wake) t.wake();
    if (was === "wait") return;
    if (t.dir === "in" && link.incoming && link.incoming.t === t && link.incoming.fid) rdPost("/api/remote-file-cancel", { id: link.incoming.fid });
    say({ f: "stop", id });
  };

  ch.onmessage = (m) => {
    if (typeof m.data !== "string") {
      const cur = link.incoming;
      if (!cur || cur.t.state !== "go") return;
      cur.pieces.push(m.data); cur.len += m.data.byteLength;
      if (cur.len >= RX_BLOCK) flush(cur);
      return;
    }
    let msg;
    try { msg = JSON.parse(m.data); } catch (e) { return; }
    if (!msg || typeof msg !== "object") return;
    const mine = (dir) => link.list.find((x) => x.id === msg.id && x.dir === dir);
    if (msg.f === "put") return take(msg);
    if (msg.f === "end") { if (link.incoming && link.incoming.t.id === msg.id) finish(link.incoming); return; }
    if (msg.f === "ack") { const t = mine("out"); if (t) { t.acked = Number(msg.got) || 0; if (t.wake) t.wake(); change(t); } return; }
    if (msg.f === "saved") { const t = mine("out"); if (t && t.state === "go") { t.state = "done"; t.saved = String(msg.name || t.name); t.path = String(msg.path || ""); t.end = Date.now(); change(t); } return; }
    if (msg.f === "err") { const t = mine("out"); if (t && t.state === "go") { t.state = "err"; t.error = String(msg.error || "").slice(0, 200); if (t.wake) t.wake(); change(t); } return; }
    if (msg.f === "stop") {
      const t = mine("in") || mine("out");
      if (!t || t.state !== "go") return;
      t.state = "stop"; if (t.wake) t.wake(); change(t);
      if (t.dir === "in" && link.incoming && link.incoming.t === t && link.incoming.fid) rdPost("/api/remote-file-cancel", { id: link.incoming.fid });
      return;
    }
    if (opts.onNote) opts.onNote(msg);
  };
  link.say = say;
  link.close = () => {
    link.closed = true;
    for (const t of link.list) if (["wait", "go"].includes(t.state)) {
      t.state = "err"; t.error = "The connection ended."; change(t);
      if (t.wake) t.wake();
      if (t.dir === "in" && link.incoming && link.incoming.t === t && link.incoming.fid) rdPost("/api/remote-file-cancel", { id: link.incoming.fid });
    }
  };
  ch.onclose = () => link.close();
  return link;
}

// The files you copied on this PC (Ctrl+C in File Explorer), ready to send.
async function rxCopied() {
  const r = await rdPost("/api/remote-file-copied");
  return r.ok ? { files: r.files, size: r.size } : { files: [], error: r.error };
}
