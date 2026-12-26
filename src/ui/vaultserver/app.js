// VaultServer's window: Home, Game servers, Shared files, Your PCs and Settings, and the first-time page.
// It asks the app how things are every 2 seconds and only redraws what changed. See server_main.py.
const S = { s: null, page: "home", set: "updates", gs: "", log: [], since: 0, srv: null, busy: "", error: "", always: true, root: "", html: "", key: "" };
const NAV = [["home", "Home", I.home], ["games", "Game servers", I.cube], ["files", "Shared files", I.folder], ["pcs", "Your PCs", I.pcs], ["settings", "Settings", I.gear]];

const btn = (what, label, ic = "", cls = "", more = "") => `<button type="button" class="btn ${cls}" data-do="${what}" ${more}>${ic}${label}</button>`;
const row = (col, ic, title, sub, end = "") => `<div class="r"><span class="ic" style="background:${col}">${ic}</span><span class="t cut"><b>${title}</b><small>${sub}</small></span><span class="e">${end}</span></div>`;
const on = (t, c = "") => `<i class="dot ${c}"></i>${t}`;
const hero = (big, sub, right = "", key = "") => `<div class="hero"><div>${big}<div class="sub">${sub}</div></div><div class="right"><div class="btns">${right}</div>${key}</div></div>`;
const sw = (is, what, v = "") => `<button type="button" class="sw${is ? " on" : ""}" role="switch" aria-checked="${!!is}" data-do="${what}" data-v="${v}" data-on="${is ? 0 : 1}"></button>`;
const seg = (what, now, opts) => `<span class="seg">${opts.map(([v, l]) => `<button type="button" data-do="${what}" data-v="${v}" class="${String(now) === String(v) ? "on" : ""}">${l}</button>`).join("")}</span>`;
const pcName = (n) => esc(String(n).replace(" (through your account)", ""));
const isOn = (s) => s.state === "running";
const dotOf = (s) => (isOn(s) ? "" : s.state === "error" ? "bad" : s.state === "stopped" ? "off" : "wait");
const picture = (s) => (s.icon && s.icon.startsWith("data:image/png;base64,") ? `<img src="${esc(s.icon)}" alt="">` : I.cube);

function toast(t) {
  const el = $("toast");
  el.textContent = t; el.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 4200);
}

// ---------------------------------------------------------------- the pages

function first() {
  const s = S.s, h = s.hub || {}, me = s.user, own = !me || me.owner;
  const bring = h.storage || h.servers;
  const root = S.root || s.place.root;
  const steps = [];
  if (me) steps.push(`<div class="step"><span class="n ok">${I.check}</span><span class="t"><b>Signed in as ${esc(me.name)}</b><small>Your other PCs find this one through your VaultHub account.</small></span>${btn("logout", "Change", "", "sm")}</div>`);
  else steps.push(`<div class="step"><span class="n">1</span><span class="t"><b>Sign in</b><small>${s.signedIn ? "Checking your account…" : "With your VaultHub account, the same as on your other PCs."}</small></span>${h.signedIn ? btn("use-vaulthub", "Use VaultHub's", "", "sm") : ""}</div>
    ${s.signedIn ? "" : `<div class="login"><input id="u" placeholder="Name" autocomplete="off" spellcheck="false" aria-label="Name"><input id="p" type="password" placeholder="Password" aria-label="Password">${btn("login", "Sign in")}</div>`}`);
  if (S.error) steps.push(`<div class="err">${esc(S.error)}</div>`);
  if (own) steps.push(`<div class="step"><span class="n">2</span><span class="t"><b>Where shared files go</b><small>${esc(root)} · ${size(s.place.free)} free</small></span>${btn("setup-root", "Change", "", "sm")}</div>`);
  steps.push(`<div class="step"><span class="n">${own ? 3 : 2}</span><span class="t"><b>Start with Windows, never sleep</b><small>So your ${own ? "files and " : ""}game servers are always there.</small></span>${sw(S.always, "always")}</div>`);
  return `<div class="setup"><div class="mark">${LOGO}</div><h1>Make this PC<br>your Server PC.</h1><div class="sub">${own ? "Three" : "Two"} things, then it runs by itself.</div>
    <div class="pan">${steps.join("")}</div>
    <div class="go"><small>${bring ? `Moving from VaultHub: ${[h.storage ? "your shared files stay where they are" : "", h.servers ? `${h.servers} game server${h.servers === 1 ? " comes" : "s come"} with you` : ""].filter(Boolean).join(", ")}.` : ""}</small>
      ${btn("setup", S.busy === "setup" ? (bring ? "Moving over…" : "Starting…") : "Start the server", "", "white large", me && !S.busy ? "" : "disabled")}</div></div>`;
}

function topBar(title) {
  const up = S.s.info && S.s.info.uptime;
  return `<div class="top"><h1>${title}</h1><span class="live">${on(up ? `Running · PC on for ${lasted(up)}` : "Running")}</span></div>`;
}

// What needs you, on Home (and the PC that asks, everywhere it matters)
function notes() {
  const s = S.s;
  let out = askCard();
  const note = (col, ic, b, t, right) => `<div class="pan note r"><span class="ic" style="background:${col}">${ic}</span><span class="t"><b>${b}</b><small>${t}</small></span>${right}</div>`;
  if (!s.signedIn) out += note(COL.pink, I.user, "You're signed out", "Your other PCs can't reach this one until you sign in again.", btn("go", "Sign in", "", "white", 'data-v="account"'));
  if (s.storage.on && s.storage.error === "port") out += note(COL.orange, I.folder, "Shared files can't start", "Another program uses the same door on this PC. Close VaultHub here, or restart the PC.", "");
  if (s.hub && s.hub.servers) out += note(COL.green, I.cube, `${s.hub.servers} game server${s.hub.servers === 1 ? " is" : "s are"} still in VaultHub`, "Move them here, so they keep running without VaultHub.", btn("move", S.busy === "move" || s.moving ? "Moving…" : "Move them", "", "white", S.busy ? "disabled" : ""));
  if (s.update && !s.updating && s.updates === "ask") out += note(COL.blue, I.down, `VaultServer ${esc(s.update)} is ready`, "Game servers save, stop and start again. It takes a minute.", btn("update", "Update now", "", "white"));
  if (s.updating) out += note(COL.blue, I.down, `Getting VaultServer ${esc(s.update)}`, `${s.progress}%`, "");
  return out;
}

function askCard() {
  const a = S.s.asking;
  if (!a) return "";
  const what = a.what === "storage" ? "your shared files" : "this PC's screen, mouse and keyboard";
  return `<div class="pan ask"><span class="t"><b>${esc(a.name)} wants to connect</b><small>To ${what}. Only press Allow if ${esc(a.name)} shows the same code.</small></span>
    <span class="code">${esc(a.code.slice(0, 3))} ${esc(a.code.slice(3))}</span>${btn("deny", "Not now")}${btn("allow", "Allow", "", "white")}</div>`;
}

function home() {
  const s = S.s, list = s.servers, trouble = list.filter((x) => x.state === "error").length;
  const wrong = !s.signedIn || (s.storage.on && !s.storage.running) || trouble;
  const sub = !s.signedIn ? "Sign in again so your PCs can reach this one." : trouble ? `${trouble} game server${trouble === 1 ? " needs" : "s need"} a look.`
    : s.storage.on ? "Your PCs can reach this one through your account." : "Your game servers run here.";
  const sp = s.info.space;
  const games = list.slice(0, 4).map((x) => `<div class="r pick" data-do="open-game" data-v="${esc(x.id)}" role="button" tabindex="0"><span class="ic" style="background:${isOn(x) ? COL.green : COL.grey}">${picture(x)}</span><span class="t cut"><b>${esc(x.name)}</b><small>${esc(game(x))}${isOn(x) ? ` · ${x.players.length} playing` : ""}</small></span><span class="e">${on(STATE[x.state] || "", dotOf(x))}</span></div>`).join("");
  const now = Date.now() / 1000, here = s.clients.filter((c) => now - c.at < 90), was = s.clients.find((c) => now - c.at >= 90);
  const ev = s.events.slice(0, 7).map(([at, , text]) => {
    const d = new Date(at * 1000), same = d.toDateString() === new Date().toDateString();
    return `<div class="ev"><time>${same ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : now - at < 6 * 86400 ? d.toLocaleDateString("en", { weekday: "short" }) : d.toLocaleDateString("en", { day: "numeric", month: "short" })}</time><span>${esc(text)}</span></div>`;
  }).join("");
  return topBar("Home") + hero(`<div class="big">${wrong ? "Look here." : "All good."}</div>`, sub, btn("restart", "Restart PC", I.restart) + (s.storage.on ? btn("open-folder", "Open folder", I.folder) : "")) + notes()
    + `<div class="grid g3"><div class="pan"><h3>Running</h3>
      ${row(COL.sand, I.folder, "Shared files", sp ? `${size(sp.free)} free of ${size(sp.total)}` : s.user && !s.user.owner ? "Only for the owner's account" : "Turn it on in Shared files", s.storage.running ? on("On") : on("Off", "off"))}
      ${games || row(COL.grey, I.cube, "No game servers yet", "Make one from VaultHub")}
      ${s.storage.on ? row(COL.violet, I.mon, "See its screen", "From your other PCs", s.remote.session ? on("In use") : s.remote.host ? on("Ready") : on("When asked", "off")) : ""}</div>
    <div class="pan"><h3>Connected now</h3>${here.map((c) => row(COL.grey, /ios|iphone|android/i.test(c.os) ? I.phone : I.pcs, pcName(c.name), esc(c.what), on(""))).join("")}
      ${here.length ? "" : `<p class="lede">Nobody right now.</p>`}${was ? `<p class="lede">${pcName(was.name)} was here ${ago(was.at)}.</p>` : ""}</div>
    <div class="pan"><h3>What happened</h3>${ev || `<p class="lede">Nothing yet.</p>`}</div></div>`;
}

function games() {
  const list = S.s.servers, run = list.filter(isOn), playing = run.reduce((n, x) => n + x.players.length, 0);
  const h = hero(`<div class="big">${run.length}<small>of ${list.length}</small></div>`, run.length ? `running, ${playing || "nobody"} playing` : "running", "");
  if (!list.length) return topBar("Game servers") + notes() + h + `<div class="pan"><h3>No game servers yet</h3><p class="lede">Open VaultHub on your PC, go to Servers/Mods and press New server. It runs here and shows up on this page.</p></div>`;
  const rows = list.map((x) => `<div class="r pick${x.id === S.gs ? " on" : ""}" data-do="pick" data-v="${esc(x.id)}" role="button" tabindex="0"><span class="ic" style="background:${isOn(x) ? COL.green : COL.grey}">${picture(x)}</span>
    <span class="t cut"><b>${esc(x.name)}</b><small>${esc(game(x))}${x.mods ? ` · ${x.mods} mods` : ""}${x.players.length ? ` · ${esc(x.players.join(", "))}` : ""}</small></span><span class="e">${x.state === "setup" ? `${x.setup.progress || 0}%` : on(STATE[x.state] || "", dotOf(x))}</span></div>`).join("");
  return topBar("Game servers") + h + notes() + `<div class="grid g2"><div class="pan"><h3>On this PC</h3>${rows}<p class="lede">New servers, mods and worlds: from Servers/Mods in VaultHub, on any of your PCs.</p></div><div class="pan">${console_()}</div></div>`;
}

function console_() {
  const x = S.s.servers.find((y) => y.id === S.gs);
  if (!x) return "";
  const power = isOn(x) || x.state === "starting" ? btn("gs-stop", "Stop", I.stop, "sm") : x.state === "stopped" || x.state === "error" ? btn("gs-start", "Start", I.play, "sm white") : "";
  const bad = x.crash && x.crash.why ? `<div class="trouble"><b>${esc(x.crash.why)}</b>${esc(x.crash.fix)}</div>` : x.error ? `<div class="trouble">${esc(x.error)}</div>` : "";
  return `<div class="con-h"><h3>${esc(x.name)}</h3><span class="btns">${x.address ? `<button type="button" class="addr" data-do="copy" data-v="${esc(x.address)}" title="Copy the address for friends">${esc(x.address)}${I.copy}</button>` : ""}${power}</span></div>
    ${bad}<div class="log" id="log"></div>
    ${x.game === "ark" || !x.mc ? "" : `<div class="cmd"><input id="cmd" placeholder="${isOn(x) ? "Type a command, like /say hi" : "Start the server to type commands"}" autocomplete="off" spellcheck="false" ${isOn(x) ? "" : "disabled"}>${btn("send", "Send", "", "", isOn(x) ? "" : "disabled")}</div>`}`;
}

function files() {
  const s = S.s, sp = s.info.space, k = s.info.kinds || {};
  if (s.user && !s.user.owner) return topBar("Shared files") + hero(`<div class="big">Off</div>`, "Sharing files is only for the owner's account for now.");
  if (!s.storage.on) return topBar("Shared files") + hero(`<div class="big">Off</div>`, "Your PCs can't open files on this one.", btn("files-on", "Share a folder", I.folder, "white")) + notes();
  const other = sp ? Math.max(0, sp.used - (k.video || 0) - (k.photo || 0)) : 0;
  const key = (c, l, v) => `<span><i style="background:${c}"></i>${l}<b>${size(v)}</b></span>`;
  const now = Date.now() / 1000, using = s.clients.filter((c) => now - c.at < 90), net = (s.info.net || []).at(-1), mb = net ? net[1] : 0;
  const disks = s.info.disks || [], bad = disks.find((d) => d.health && d.health !== "Healthy");
  return topBar("Shared files") + hero(`<div class="big sand" style="--full:${sp ? (sp.used / sp.total).toFixed(3) : 0}">${sp ? size(sp.free) : "…"}</div>`, sp ? `free of ${size(sp.total)}` : "",
    btn("open-folder", "Open folder", I.folder) + btn("change-root", "Change place"), sp ? `<div class="key">${key("#f5b83d", "Videos", k.video || 0)}${key("#a47bf0", "Photos", k.photo || 0)}${key("#4d94f0", "Other", other)}</div>` : "") + notes()
    + `<div class="grid g2"><div class="pan"><h3>In use now</h3>${using.map((c) => row(COL.sand, I.pcs, esc(c.what), pcName(c.name))).join("") || `<p class="lede">Nobody is using them right now.</p>`}${mb >= 0.05 ? `<p class="lede">Moving ${mb.toFixed(mb < 10 ? 1 : 0)} MB/s</p>` : ""}</div>
      <div class="pan"><h3>Looking after them</h3>
      ${row(COL.sand, I.folder, "Where they are", esc(s.storage.root))}
      ${row(COL.pink, I.trash, "Deleted files", `Kept 30 days · ${s.windows.binBytes ? size(s.windows.binBytes) : "empty"}`, s.windows.binBytes ? btn("empty-bin", "Empty", "", "sm") : "")}
      ${disks.length ? row(bad ? COL.orange : COL.green, I.check, bad ? `${esc(bad.name)} has trouble` : "Drives are healthy", bad ? "Copy what matters somewhere else soon" : disks.map((d) => esc(d.name)).join(", ")) : ""}
      ${`<div class="r"><span class="ic" style="background:${COL.blue}">${I.globe}</span><span class="t cut"><b>Sharing</b><small>Your files stay here if you turn it off</small></span><span class="e">${sw(true, "files-off")}</span></div>`}</div></div>`;
}

function pcs() {
  const s = S.s, n = s.links.length;
  const list = s.links.map((l) => row(COL.grey, I.pcs, esc(l.name), l.last ? `Last here ${ago(l.last)}` : `Allowed ${ago(l.added)}`, btn("forget", "Remove", "", "sm", `data-v="${esc(l.id)}"`))).join("");
  return topBar("Your PCs") + hero(`<div class="big">${n}<small>PC${n === 1 ? "" : "s"}</small></div>`, "can open the files on this one", btn("remote", s.remote.host ? "Turn screen sharing off" : "Let my PCs see this screen", I.mon, "", `data-on="${s.remote.host ? 0 : 1}"`)) + askCard()
    + `<div class="pan"><h3>Allowed</h3>${list || `<p class="lede">None yet. On your other PC, open Storage in VaultHub and press Connect.</p>`}<p class="lede">Only PCs signed in to your VaultHub account can ask, and you allow each one once.</p></div>`;
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
function settings() {
  const s = S.s, w = s.windows;
  const line = (b, t, right) => `<div class="r"><span class="t"><b>${b}</b><small>${t}</small></span>${right}</div>`;
  const P = [
    ["updates", "Updates", s.updates === "auto" ? "By itself, when nobody plays" : "Asks first", COL.blue, I.down, "So you never have to walk over to this PC.",
      () => line("Update by itself", "Waits until nobody is playing or using files", seg("p-updates", s.updates, [["auto", "By itself"], ["ask", "Ask me"]]))
        + (s.updates === "auto" ? line("Best time", "Night is between 2 and 6", seg("p-when", s.when, [["any", "Any time"], ["night", "Night"]])) : "")
        + line(`VaultServer ${esc(s.version)}`, s.updating ? `Getting ${esc(s.update)} · ${s.progress}%` : s.update ? `${esc(s.update)} is ready` : s.note ? esc(s.note) : s.checked ? `Up to date · checked ${ago(s.checked)}` : "Not checked yet", s.update ? btn("update", "Update now", "", "sm white", s.updating ? "disabled" : "") : btn("check", S.busy === "check" ? "Checking…" : "Check now", "", "sm"))],
    ["power", "Power and sleep", w.sleep === "never" ? "Never sleeps" : `Sleeps after ${w.sleep / 60} h`, COL.violet, I.moon, "A sleeping PC can't be reached.",
      () => line("Sleep", "When nobody uses it", seg("pc-sleep", w.sleep, [["never", "Never"], [60, "1 h"], [180, "3 h"]]))
        + line("Turn the screen off", "The server keeps running", seg("pc-screen", w.screen, [[5, "5 min"], [15, "15 min"], [0, "Never"]]))
        + line("Speed", "Quiet uses less power, Fast is best for big game servers", seg("pc-plan", w.plan, [["saver", "Quiet"], ["balanced", "Normal"], ["fast", "Fast"]]))],
    ["restarts", "Restarts", w.restartWeekly ? `${DAYS[w.restartDay]}s at ${w.restartAt}` : "Only when you do it", COL.teal, I.restart, "A restart now and then keeps Windows fresh.",
      () => line("Restart every week", "Game servers save first and come back after", sw(w.restartWeekly, "pc-restartWeekly"))
        + (w.restartWeekly ? line("When", "Pick a time when nobody plays", `<span class="e"><select id="day" aria-label="Day">${DAYS.map((d, i) => `<option value="${i}"${i === w.restartDay ? " selected" : ""}>${d}</option>`).join("")}</select><select id="at" aria-label="Time">${Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0") + ":00").map((t) => `<option${t === w.restartAt ? " selected" : ""}>${t}</option>`).join("")}</select></span>`) : "")],
    ["start", "When it turns on", w.startup ? "Starts with Windows" : "You open it yourself", COL.orange, I.power, "After a power cut or a restart.",
      () => line("Start with Windows", "As soon as someone signs in to this PC", sw(w.startup, "pc-startup"))
        + line("Start every game server too", "The ones that were running come back anyway", sw(w.gsAutostart, "pc-gsAutostart"))],
    ["account", "Account", s.user ? esc(s.user.name) : "Signed out", COL.pink, I.user, "The same VaultHub account as on your other PCs.",
      () => (s.signedIn ? line(s.user ? esc(s.user.name) : "Signed in", "Your PCs can't reach this one while you're signed out", btn("logout", "Sign out", "", "sm"))
        : line("Sign in", s.hub && S.error ? esc(S.error) : "With your name and password", `<span class="e"><input id="u" size="12" placeholder="Name" aria-label="Name" autocomplete="off" spellcheck="false"><input id="p" size="12" type="password" placeholder="Password" aria-label="Password">${btn("login", "Sign in", "", "white")}</span>`))
        + line("This PC's name", "What your other PCs call it", `<span class="e"><input id="pcname" size="16" maxlength="40" value="${esc(s.pc)}" aria-label="This PC's name">${btn("rename", "Save", "", "sm")}</span>`)],
  ];
  if (!s.storage.on) P.splice(2, 1); // (the weekly restart comes with shared files)
  const p = P.find((x) => x[0] === S.set) || P[0];
  return topBar("Settings") + hero(`<div class="big name">${esc(s.pc)}</div>`, "Changes save right away.", btn("restart", "Restart PC", I.restart) + btn("shutdown", "Shut down", I.power, "red"))
    + `<div class="pan set"><div class="set-l">${P.map((x) => `<button type="button" data-do="set" data-v="${x[0]}" class="${x[0] === p[0] ? "on" : ""}"><span class="ic" style="background:${x[3]}">${x[4]}</span><span class="t"><b>${x[1]}</b><small>${x[2]}</small></span></button>`).join("")}</div>
      <div class="set-r"><h3>${p[1]}</h3><p>${p[5]}</p>${p[6]()}</div></div>`;
}

// ---------------------------------------------------------------- drawing

const PAGES = { home, games, files, pcs, settings };

function nav() {
  const box = $("nav");
  if (box.children.length === 1) box.insertAdjacentHTML("beforeend", NAV.map(([id, l, ic]) => `<button type="button" data-do="go" data-v="${id}" data-go="${id}">${ic}<span>${l}</span></button>`).join(""));
  let at = null;
  for (const b of box.querySelectorAll("[data-go]")) {
    const is = b.dataset.go === S.page;
    b.classList.toggle("on", is);
    if (is) { b.setAttribute("aria-current", "page"); at = b; } else b.removeAttribute("aria-current");
    const badge = b.querySelector("b"), ask = b.dataset.go === "pcs" && S.s.asking;
    if (ask && !badge) b.insertAdjacentHTML("beforeend", "<b>1</b>"); else if (!ask && badge) badge.remove();
  }
  $("pill").style.transform = `translateY(${at.offsetTop}px)`; $("pill").style.height = at.offsetHeight + "px";
  const u = S.s.user;
  const me = `<span class="face">${u && u.picture ? `<img src="${esc(u.picture)}" alt="">` : u ? esc(u.name.slice(0, 1).toUpperCase()) : ""}</span><div><b>${u ? esc(u.name) : "Signed out"}</b><small>${esc(S.s.pc)}</small></div>`;
  if ($("me").dataset.was !== me) { $("me").innerHTML = me; $("me").dataset.was = me; }
}

function draw() {
  if (!S.s) return;
  const setup = !S.s.setup;
  document.body.classList.remove("loading");
  document.body.classList.toggle("first", setup);
  if (!setup) {
    if (S.page === "games" && !S.s.servers.some((x) => x.id === S.gs)) { const x = S.s.servers.find(isOn) || S.s.servers[0]; openGame(x ? x.id : ""); }
    nav();
  }
  const key = setup ? "first" : S.page, html = setup ? first() : PAGES[S.page]();
  if (html === S.html && key === S.key) return;
  const box = $("page"), fresh = key !== S.key;
  // (what you're typing, the scroll and the log stay through a redraw)
  const typed = fresh ? [] : [...box.querySelectorAll("input")].map((i) => [i.id, i.value, i.defaultValue]);
  const el = document.activeElement, focus = !fresh && el && box.contains(el) ? { id: el.id, a: el.selectionStart, b: el.selectionEnd, d: el.dataset.do, v: el.dataset.v } : null;
  const log = $("log"), logAt = log && !fresh ? [log.scrollTop, log.scrollHeight - log.scrollTop - log.clientHeight < 30] : null;
  S.html = html; S.key = key;
  box.innerHTML = `<div class="in${fresh ? " enter" : ""}">${html}</div>`;
  if (fresh) box.scrollTop = 0;
  for (const [id, v, was] of typed) if (id && $(id) && v !== was) $(id).value = v;
  if (focus) {
    const back = focus.id ? $(focus.id) : focus.d ? box.querySelector(`[data-do="${focus.d}"]${focus.v ? `[data-v="${CSS.escape(focus.v)}"]` : ""}`) : null;
    if (back) { back.focus({ preventScroll: true }); if (focus.a != null && back.setSelectionRange) try { back.setSelectionRange(focus.a, focus.b); } catch (e) { /* not a text box */ } }
  }
  drawLog(true);
  if (logAt && !logAt[1] && $("log")) $("log").scrollTop = logAt[0];
}

function drawLog(all) {
  const box = $("log");
  if (!box) return;
  const down = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
  const html = S.log.map(([t, text, kind]) => `<div class="${kind === "ok" || kind === "warn" || kind === "info" ? kind : ""}">[${new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}] ${esc(text)}</div>`).join("") || "The server's messages show up here.";
  if (all || box.dataset.n !== String(S.since)) { box.innerHTML = html; box.dataset.n = S.since; if (down || all) box.scrollTop = box.scrollHeight; }
}

function openGame(id) { if (S.gs !== id) { S.gs = id; S.log = []; S.since = 0; loadLog(); } }

async function loadLog() {
  const id = S.gs, since = S.since;
  if (!id) return;
  const res = await post("/api/gs-get", { id, since });
  if (!res.ok || id !== S.gs || since !== S.since) return;
  const lines = res.server.log || [];
  if (!lines.length) return;
  S.log.push(...lines); S.log = S.log.slice(-400); S.since = lines[lines.length - 1][0];
  drawLog();
}

let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  const s = await vs("state").finally(() => { loading = false; });
  if (s.ok) { S.s = s; draw(); }
  if (S.page === "games" && s.setup) loadLog();
}

// ---------------------------------------------------------------- buttons

async function act(what, body, done) {
  const res = await vs(what, body);
  if (!res.ok) toast(res.error || "That didn't work. Try again.");
  else if (done) toast(done);
  await load();
  return res;
}
async function wait(name, fn) { S.busy = name; draw(); try { return await fn(); } finally { S.busy = ""; draw(); } }

async function login() {
  const username = $("u").value.trim(), password = $("p").value;
  if (!username || !password) return toast("Type your name and password.");
  const res = await vs("login", { username, password });
  S.error = res.ok ? "" : res.error;
  await load(); draw();
}

const ask = {}; // buttons that ask "Sure?" first: what -> until when
const SURE = { restart: "Sure? Restart", shutdown: "Sure? Shut down", "empty-bin": "Sure? For good", forget: "Sure?", "gs-stop": "", logout: "Sure?" };

const DO = {
  go: (v) => { if (v === "account") { S.page = "settings"; S.set = "account"; } else S.page = v; draw(); },
  set: (v) => { S.set = v; draw(); },
  login,
  "use-vaulthub": async () => { const res = await vs("use-vaulthub"); S.error = res.ok ? "" : res.error; await load(); draw(); },
  logout: () => act("logout"),
  always: (v, b) => { S.always = b.dataset.on === "1"; draw(); },
  "setup-root": async () => { const res = await vs("pick-root"); if (res.root) { S.root = res.root; draw(); } },
  setup: () => wait("setup", async () => { const res = await vs("setup", { root: S.root || S.s.place.root, always: S.always }); S.error = res.ok ? "" : res.error; await load(); }),
  move: () => wait("move", () => act("move", {}, "They run here now.")),
  restart: () => act("power", { how: "restart" }, "Restarting in 45 seconds. Game servers save first."),
  shutdown: () => act("power", { how: "shutdown" }, "Shutting down in 45 seconds. Game servers save first."),
  "open-folder": () => act("open-folder"),
  "files-on": async () => { const res = await vs("pick-root"); if (res.root) act("files", { root: res.root }, "Your PCs can open it now."); },
  "files-off": () => act("files", { on: false }, "Your files aren't shared any more."),
  "change-root": async () => { const res = await vs("pick-root"); if (res.root) act("files", { root: res.root }, "Your PCs see this folder now. The old one is left as it was."); },
  "empty-bin": () => act("empty-bin", {}, "Emptied."),
  allow: () => act("answer", { id: S.s.asking && S.s.asking.id, yes: true }, "Allowed."),
  deny: () => act("answer", { id: S.s.asking && S.s.asking.id, yes: false }),
  forget: (v) => act("forget", { id: v }, "It has to ask again now."),
  remote: (v, b) => act("remote", { on: b.dataset.on === "1" }),
  check: () => wait("check", () => act("check")),
  update: () => act("update"),
  "p-updates": (v) => act("prefs", { updates: v }),
  "p-when": (v) => act("prefs", { when: v }),
  rename: () => { const name = $("pcname").value.trim(); if (name) act("pc", { pc: { name } }, "Saved."); },
  "open-game": (v) => { S.page = "games"; openGame(v); draw(); },
  pick: (v) => { openGame(v); draw(); },
  "gs-start": async () => { const res = await post("/api/gs-start", { id: S.gs }); if (!res.ok) toast(res.error); load(); },
  "gs-stop": async () => { const res = await post("/api/gs-stop", { id: S.gs }); if (!res.ok) toast(res.error); load(); },
  send: async () => { const box = $("cmd"), text = box && box.value.trim(); if (!text) return; box.value = ""; const res = await post("/api/gs-send", { id: S.gs, text }); if (!res.ok) toast(res.error); setTimeout(loadLog, 400); },
  copy: async (v) => { try { await navigator.clipboard.writeText(v); toast("Copied. Send it to your friends."); } catch (e) { toast(v); } },
};
for (const k of ["sleep", "screen", "plan"]) DO["pc-" + k] = (v) => act("pc", { pc: { [k]: k === "plan" || v === "never" ? v : Number(v) } });
for (const k of ["restartWeekly", "startup", "gsAutostart"]) DO["pc-" + k] = (v, b) => act("pc", { pc: { [k]: b.dataset.on === "1" } });

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-do]");
  if (!b || b.disabled) return;
  const what = b.dataset.do, id = what + (b.dataset.v || "");
  if (SURE[what] && !(ask[id] > Date.now())) {
    ask[id] = Date.now() + 4000;
    const was = b.innerHTML;
    b.textContent = SURE[what]; b.classList.add("sure");
    setTimeout(() => { if (b.isConnected) { b.innerHTML = was; b.classList.remove("sure"); } }, 4000);
    return;
  }
  delete ask[id];
  if (DO[what]) DO[what](b.dataset.v, b);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "cmd") DO.send();
  if (e.key === "Enter" && (e.target.id === "u" || e.target.id === "p")) login();
  if (e.key === "Enter" && e.target.id === "pcname") DO.rename();
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[role=button][data-do]")) { e.preventDefault(); e.target.click(); }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "day") act("pc", { pc: { restartDay: Number(e.target.value) } });
  if (e.target.id === "at") act("pc", { pc: { restartAt: e.target.value } });
});

if (typeof VHDunes !== "undefined") VHDunes.attach($("dunes"));
load();
setInterval(() => { if (!document.hidden) load(); }, 2000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
