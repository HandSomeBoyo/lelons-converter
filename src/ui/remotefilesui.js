// (4.3) The Files button while you control one of your PCs (Remote): send files there (pick them, drop them
// on the picture, or send what you copied), and get what you copied there. The copying itself is in
// remotefiles.js. Only between your own PCs: not while you help a friend.

RD_ICONS.files = rdIc('<path d="M7 20V7M3.5 10.5 7 7l3.5 3.5"/><path d="M17 4v13M13.5 13.5 17 17l3.5-3.5"/>');

const rxOn = (c) => !!(c && c.files && c.phase === "on" && !c.dev.help);
const rxBusy = (c) => (c && c.files ? c.files.list.filter((t) => t.state === "wait" || t.state === "go") : []);
function rxSize(n) {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < 4) { n /= 1000; i++; }
  return `${n >= 100 || !i ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}
const rxDone = (t) => (t.state === "done" ? t.size : t.dir === "out" ? t.acked : t.done);

// Called for every connection to one of your own PCs, before the offer is made.
function rxStart(c) {
  c.want = 0; // how many files you asked for: nothing else is let in on this PC
  c.files = rxLink(c.pc.createDataChannel("files"), {
    may: () => c.want > 0 && !!c.want--,
    onChange: (t) => {
      if (t.state === "err" && rd.conn === c) rdGameHint(`${t.name}: ${t.error}`);
      rxDraw(c);
    },
    onNote: (msg) => {
      if (msg.f !== "list" || rd.conn !== c || !c.asked) return;
      c.asked = false;
      if (msg.n) { c.want += Math.min(Number(msg.n) || 0, 5000); rxOpen(true); }
      else rdGameHint(String(msg.error || `No files are copied on ${c.dev.name}. Select them there and press Ctrl+C first.`).slice(0, 200));
      rxDraw(c);
    },
  });
  c.files.ch.addEventListener("message", () => { c.heard = Date.now(); });
}

function rxSend(items) {
  const c = rd.conn;
  if (!rxOn(c) || !items.length) return;
  if (!c.canFiles) return rxOpen(true);
  c.files.send(items);
  rxOpen(true);
}
async function rxSendCopied() {
  const c = rd.conn, r = await rxCopied();
  if (rd.conn !== c) return;
  if (!r.files.length) return rdGameHint(r.error || "No files are copied on this PC. Select them and press Ctrl+C first.");
  rxSend(r.files);
}
function rxGet() {
  const c = rd.conn;
  if (!rxOn(c) || !c.canFiles || c.asked) return;
  c.asked = true;
  c.files.say({ f: "ask" });
}

// ---- the panel under the button

function rxOpen(on) {
  const old = $("rdFilesPop"), s = $("rdSession"), c = rd.conn;
  if (!on) { if (old) old.remove(); return; }
  if (!rxOn(c) || !s) return;
  if (!old) {
    const p = document.createElement("div");
    p.className = "rd-pop rx-pop"; p.id = "rdFilesPop";
    const name = rdEsc(c.dev.name);
    p.innerHTML = c.canFiles ? `<div class="rx-acts">
        <button type="button" class="rx-act" id="rxPick"><b>Send files to ${name}</b><span>Or drop them on the picture. Folders work too.</span></button>
        <button type="button" class="rx-act" id="rxCopied"><b>Send what I copied here</b><span>Files you pressed Ctrl+C on, on this PC.</span></button>
        <button type="button" class="rx-act" id="rxGet"><b>Get files from ${name}</b><span>Select them there and press Ctrl+C first.</span></button></div>
        <div class="rx-list" id="rxList"></div><p class="rd-used">Files land in Downloads.</p>`
      : `<p class="rx-old">Update VaultHub on ${name} to copy files. Then connect again.</p>`;
    s.appendChild(p);
    if (c.canFiles) {
      $("rxPick").addEventListener("click", () => {
        const input = document.createElement("input");
        input.type = "file"; input.multiple = true;
        input.addEventListener("change", () => rxSend([...input.files].map((file) => ({ file, name: file.name, size: file.size }))));
        input.click();
      });
      $("rxCopied").addEventListener("click", rxSendCopied);
      $("rxGet").addEventListener("click", rxGet);
      $("rxList").addEventListener("click", (e) => {
        const b = e.target.closest("[data-stop],[data-show]");
        if (!b) return;
        if (b.dataset.stop) return c.files.stop(b.dataset.stop);
        const t = c.files.list.find((x) => x.id === b.dataset.show);
        if (!t) return;
        if (t.dir === "out") { c.files.say({ f: "show", path: t.path }); rxOpen(false); }
        else rdPost("/api/remote-file-show", { path: t.path }).then((r) => { if (!r.ok) rdGameHint(r.error); });
      });
    }
  }
  if (rdSession.wake) rdSession.wake();
  rxDraw(c);
  const btn = $("rdFilesBtn"), p = $("rdFilesPop");
  if (btn && p) {
    const r = btn.getBoundingClientRect();
    p.style.top = r.bottom + 6 + "px";
    p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.left + r.width / 2 - p.offsetWidth / 2)) + "px";
    p.style.right = "auto";
  }
}

// Many small steps come in: drawn at most 5 times a second.
function rxDraw(c) {
  if (rxDraw.t) return;
  rxDraw.t = setTimeout(() => { rxDraw.t = 0; if (rd.conn === c) rxDrawNow(c); }, 200);
}
function rxDrawNow(c) {
  const busy = rxBusy(c), btn = $("rdFilesBtn"), list = $("rxList");
  if (btn) btn.innerHTML = RD_ICONS.files + rxLabel(c);
  if (!list) return;
  const old = c.files.list.filter((t) => !busy.includes(t)).slice(-5).reverse();
  const shown = [...busy.slice(0, 4), ...old].slice(0, 6);
  const more = busy.length - Math.min(4, busy.length);
  list.innerHTML = shown.map((t) => {
    const got = rxDone(t), pct = t.size ? Math.floor((got / t.size) * 100) : 0;
    const secs = (Date.now() - (t.start || Date.now())) / 1000, speed = secs > 1 ? got / secs : 0;
    const left = speed ? Math.ceil((t.size - got) / speed) : 0;
    const note = t.state === "go" ? `${rxSize(got)} of ${rxSize(t.size)}${speed ? ` · ${rxSize(speed)}/s · ${left > 90 ? Math.round(left / 60) + " min" : left + " s"} left` : ""}`
      : t.state === "wait" ? "Waiting" : t.state === "stop" ? "Stopped" : t.state === "err" ? rdEsc(t.error)
        : `${rxSize(t.size)} · ${t.dir === "out" ? `on ${rdEsc(c.dev.name)}` : "on this PC"}`;
    return `<div class="rx-row ${t.state}"><div class="rx-t"><b title="${rdEsc(t.name)}">${rdEsc(t.saved || t.name)}</b><span>${note}</span>${
      t.state === "go" ? `<i class="rx-bar"><i style="width:${pct}%"></i></i>` : ""}</div>${
      t.state === "go" || t.state === "wait" ? `<button type="button" class="rd-tb" data-stop="${rdEsc(t.id)}" title="Stop">${RD_ICONS.x}</button>`
        : t.state === "done" ? `<button type="button" class="rd-link" data-show="${rdEsc(t.id)}">Show</button>` : ""}</div>`;
  }).join("") + (more ? `<p class="rd-used">and ${more} more waiting</p>` : "");
}
function rxLabel(c) {
  const busy = rxBusy(c);
  if (!busy.length) return "Files";
  const all = busy.reduce((n, t) => n + t.size, 0);
  return all ? Math.floor((busy.reduce((n, t) => n + rxDone(t), 0) / all) * 100) + "%" : "Files";
}

// ---- "3 files copied": offered right after Ctrl+C there (or Ctrl+V with files copied on this PC)

function rxChip(text, button, go) {
  const s = $("rdSession");
  if (!s) return;
  if ($("rxChip")) $("rxChip").remove();
  const el = document.createElement("div");
  el.className = "rx-chip"; el.id = "rxChip";
  el.innerHTML = `<span>${rdEsc(text)}</span><button type="button" class="convert">${rdEsc(button)}</button>`;
  el.querySelector("button").addEventListener("click", () => { el.remove(); go(); });
  s.appendChild(el);
  clearTimeout(rxChip.t);
  rxChip.t = setTimeout(() => el.remove(), 8000);
}
const rxWhat = (r) => (r.n === 1 ? String(r.name) : `${r.n} files`);
function rxCopiedThere(c, r) {
  c.copiedThere = !!(r && r.n > 0);
  if (c.copiedThere && !c.game) rxChip(`${rxWhat(r)} copied on ${c.dev.name}`, "Get", rxGet);
}
async function rxPasted(c) { // Ctrl+V there, while files are copied on this PC
  if (!rxOn(c) || !c.canFiles || c.game || c.copiedThere) return;
  const r = await rdPost("/api/remote-file-peek");
  if (rd.conn === c && r.ok && r.n) rxChip(`${rxWhat(r)} copied on this PC`, `Send to ${c.dev.name}`, rxSendCopied);
}

// ---- dropping files on the picture

function rxDrops(s) {
  const files = (e) => rxOn(rd.conn) && e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  const light = (on) => {
    const el = $("rxDrop");
    if (!on) { if (el) el.remove(); return; }
    if (el) return;
    const d = document.createElement("div");
    d.className = "rx-drop"; d.id = "rxDrop"; d.textContent = `Drop to send to ${rd.conn.dev.name}`;
    s.appendChild(d);
  };
  s.addEventListener("dragover", (e) => { if (files(e)) light(true); });
  s.addEventListener("dragleave", (e) => { if (!e.relatedTarget || !s.contains(e.relatedTarget)) light(false); });
  s.addEventListener("drop", async (e) => {
    light(false);
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault(); // (never to Convert behind it, see images.js)
    if (!files(e)) return;
    const c = rd.conn, plain = [...e.dataTransfer.files], inside = droppedFolders(e.dataTransfer);
    const all = inside ? await inside : plain.map((file) => ({ file, folder: "" }));
    if (rd.conn !== c) return;
    if (all.length >= 2000) return rdGameHint("That's too many files at once. Zip the folder first.");
    rxSend(all.map(({ file, folder }) => ({ file, name: file.name, size: file.size, sub: folder })));
  });
}

document.addEventListener("pointerdown", (e) => {
  if ($("rdFilesPop") && !e.target.closest("#rdFilesPop, #rdFilesBtn")) rxOpen(false);
});
