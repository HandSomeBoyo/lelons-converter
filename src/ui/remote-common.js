// (2.37.0) Remote desktop: what both sides use (the Remote page, and the hidden sender on the PC you control).
//
// Safety, in short: every PC has its own key pair, made here with the browser's own crypto. The private half
// can't be read back out, not even by this page (it's "non-extractable"), and it never leaves the PC.
// Each hello note is signed, and the signature covers the connection's lock (the DTLS fingerprint in the
// SDP). So a note that was changed on the way (even by our own server) doesn't match and is thrown away.
// The first time, both PCs show a 6-digit code made from both keys and both locks: you check it's the same.

const RD_ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
const RD_TOKEN = new URLSearchParams(location.search).get("t") || "";

async function rdPost(path, body) {
  const headers = { "Content-Type": "application/json" };
  if (RD_TOKEN) headers["X-Lelons-Token"] = RD_TOKEN;
  try {
    const res = await fetch(path, { method: "POST", headers, body: JSON.stringify(body || {}) });
    return await res.json();
  } catch (e) {
    return { ok: false, error: "offline" };
  }
}

// (3.24.1) Storage through your account talks to the app on ports of its own (main.py side_doors), so the page's
// own requests (pictures, lists) can never hold up the connection they're waiting for. n picks one of the ports:
// 0 is for the short notes, the rest for the bytes.
const rdSide = { ports: [] };
async function rdSideOpen() {
  if (rdSide.ports.length || !RD_TOKEN) return;
  const res = await rdPost("/api/st-link-doors");
  if (res.ok && Array.isArray(res.ports)) rdSide.ports = res.ports;
}
function rdSideUrl(n, path) {
  const ports = rdSide.ports;
  const base = ports.length ? `http://127.0.0.1:${n === 0 ? ports[0] : ports[1 + (n % (ports.length - 1))]}` : "";
  return `${base}${path}${path.includes("?") ? "&" : "?"}${RD_TOKEN ? "t=" + encodeURIComponent(RD_TOKEN) : ""}`;
}
async function rdSidePost(n, path, body) {
  try {
    const res = await fetch(rdSideUrl(n, path), { method: "POST", body: body instanceof Blob ? body : JSON.stringify(body || {}) });
    return await res.json();
  } catch (e) {
    return { ok: false, error: "offline" };
  }
}

const rdB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const rdUnB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const rdBytes = (text) => new TextEncoder().encode(text);

// role: "ctrl" (this PC controls others) or "host" (others control this PC).
// (2.38.1) The keys are kept by the app (locked with Windows' DPAPI), not in this page's storage: that
// storage belongs to the app's address, whose port is new each start, so every restart made new keys.
async function rdKeys(role) {
  const load = (priv) => crypto.subtle.importKey("pkcs8", rdUnB64(priv), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  let kept = await rdPost("/api/remote-key", { role });
  if (!kept.ok) throw new Error("no key");
  if (!kept.priv) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const pub = rdB64(await crypto.subtle.exportKey("spki", pair.publicKey));
    const priv = rdB64(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    kept = await rdPost("/api/remote-key", { role, pub, priv }); // (if two made one at once, the first is kept)
    if (!kept.ok || !kept.priv) throw new Error("no key");
  }
  return { priv: await load(kept.priv), pub: kept.pub };
}

async function rdSign(priv, text) {
  return rdB64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, rdBytes(text)));
}
async function rdVerify(pub, text, sig) {
  try {
    const key = await crypto.subtle.importKey("spki", rdUnB64(pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, rdUnB64(sig), rdBytes(text));
  } catch (e) {
    return false;
  }
}

// The connection's lock: WebRTC encrypts everything with DTLS, and this is its fingerprint.
function rdFingerprint(sdp) {
  const m = /^a=fingerprint:sha-256 ([0-9A-F:]+)/im.exec(sdp || "");
  return m ? m[1].toUpperCase() : "";
}

// The 6-digit code both PCs show the first time. Made from both keys and both locks: if anything sat in
// the middle, the two PCs would show different numbers.
async function rdCode(ctrlKey, hostKey, fpOffer, fpAnswer) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", rdBytes(`vaulthub-remote|${ctrlKey}|${hostKey}|${fpOffer}|${fpAnswer}`)));
  const n = ((hash[0] << 24) >>> 0) + (hash[1] << 16) + (hash[2] << 8) + hash[3];
  return String(n % 1000000).padStart(6, "0");
}

// 6 digits made from this PC's key: your friend's pop-up shows the same ones, so they know it's really you.
async function rdHelpCode(key) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", rdBytes(`vaulthub-help|${key}`)));
  const n = ((hash[0] << 24) >>> 0) + (hash[1] << 16) + (hash[2] << 8) + hash[3];
  return String(n % 1000000).padStart(6, "0");
}

// (3.0) Faster: it doesn't wait for every address server to answer (a slow one used to hold it up to
// 4 seconds). Once the internet address is known (a "srflx" one), a short moment more is enough.
function rdGathered(pc) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((done) => {
    let soon = 0;
    const check = () => { if (pc.iceGatheringState === "complete") finish(); };
    const found = (e) => { if (e.candidate && / typ srflx /.test(e.candidate.candidate) && !soon) soon = setTimeout(finish, 300); };
    const finish = () => {
      pc.removeEventListener("icegatheringstatechange", check); pc.removeEventListener("icecandidate", found);
      clearTimeout(timer); clearTimeout(soon); done();
    };
    const timer = setTimeout(finish, 2500);
    pc.addEventListener("icegatheringstatechange", check);
    pc.addEventListener("icecandidate", found);
  });
}

// The other PC's sound in stereo, at good quality.
function rdTuneOpus(sdp) {
  for (const [, pt] of sdp.matchAll(/^a=rtpmap:(\d+) opus\/48000/gim)) {
    const line = new RegExp(`^a=fmtp:${pt} (.*)$`, "m");
    const found = sdp.match(line);
    const extra = "stereo=1;sprop-stereo=1;maxaveragebitrate=192000";
    sdp = found ? sdp.replace(line, `a=fmtp:${pt} ${found[1]};${extra}`) : sdp;
  }
  return sdp;
}

// Picture modes: [frames a second, most pixels high, bits per second, what WebRTC gives up first]
const RD_MODES = {
  // (3.1) Auto keeps the picture moving: "detail" made Chrome treat it like a slideshow (it let the frame
  // rate drop to keep text sharp), which felt laggy even on a fast network. Sharp is still there for that.
  auto: { fps: 60, height: 1440, bitrate: 20e6, keep: "maintain-framerate", hint: "motion" },
  smooth: { fps: 60, height: 1080, bitrate: 12e6, keep: "maintain-framerate", hint: "motion" },
  sharp: { fps: 60, height: 2160, bitrate: 30e6, keep: "maintain-resolution", hint: "detail" },
  save: { fps: 30, height: 720, bitrate: 2.5e6, keep: "balanced", hint: "detail" },
};
