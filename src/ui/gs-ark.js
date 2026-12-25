// (3.18.0) ARK: Survival Evolved servers on the Servers page (the old ARK, not Ascended). See arkserver.py.
// gameservers.js draws the page and calls into here when a server (or the New server form) is an ARK one.

GS_GAMES.push({ id: "ark", name: "ARK: Survival Evolved", about: "The original ARK. Steam Workshop mods, any map", tags: "ark survival evolved ase dinos steam workshop" });
GS_I.ark = gsIcon('<path d="M4 18c2.5-1 4-3.5 5-7l1.5-4.5L13 9l2-2 1 3.5c1.6.2 3 1.3 4 3-2 .2-3.2 1-4 2.5-1.5 2.8-5 4-12 2z"/><circle cx="15.5" cy="11.5" r=".6"/>', 1.7);

const gsIsArk = (s) => !!s && s.game === "ark";
const GS_ARK_DIFF = [[1, "Easy (up to level 30)"], [4, "Classic (up to 120)"], [5, "Official (up to 150)"]];

// ---- making one

function gsArkNewForm(f, seg) {
  const maps = [["TheIsland", "The Island"], ["TheCenter", "The Center"], ["Ragnarok", "Ragnarok"], ["Valguero_P", "Valguero"], ["CrystalIsles", "Crystal Isles"],
    ["LostIsland", "Lost Island"], ["Fjordur", "Fjordur"], ["ScorchedEarth_P", "Scorched Earth (DLC)"], ["Aberration_P", "Aberration (DLC)"],
    ["Extinction", "Extinction (DLC)"], ["Genesis", "Genesis: Part 1 (DLC)"], ["Gen2", "Genesis: Part 2 (DLC)"]];
  f.map = f.map || "TheIsland";
  return `
      <div class="gs-step">Name</div>
      <input class="gs-input" id="gsName" maxlength="40" placeholder="Like: Lelon's Island" value="${gsEsc(f.name)}">
      <div class="gs-step">Map</div>
      <select class="gs-select" id="gsMap">${maps.map(([v, l]) => `<option value="${v}"${v === f.map ? " selected" : ""}>${l}</option>`).join("")}</select>
      <small class="gs-muted gs-block">${/\(DLC\)/.test((maps.find((m) => m[0] === f.map) || [])[1] || "") ? "Everyone who joins needs this DLC in their own game." : "Free for everyone. You can change the map later."}</small>
      <div class="gs-step">Join password <span class="gs-muted">(optional)</span></div>
      <input class="gs-input" id="gsPass" maxlength="40" placeholder="Only people with the password can join" value="${gsEsc(f.password || "")}">
      <div class="gs-note gs-arknote">The first time takes a while: VaultHub downloads ARK's free server from Steam (about 20 GB). It needs about 6 to 8 GB of memory while it runs.</div>`;
}

function gsArkKeepForm(f) {
  if ($("gsMap")) f.map = $("gsMap").value;
  if ($("gsPass")) f.password = $("gsPass").value;
}

// ---- one server

const gsArkWhat = (s) => `ARK${s.mapName ? " · " + gsEsc(s.mapName) : ""}${s.mods ? ` · ${s.mods} mod${s.mods === 1 ? "" : "s"}` : ""}`;
const gsArkTabs = () => [["overview", "Overview"], ["console", "Console"], ["mods", "Mods"], ["world", "World"], ["settings", "Settings"]];

function gsArkJoin(s) {
  const addr = s.joinIp || s.address, pass = s.settings.password;
  const steps = (a) => `<ol class="gs-steps">
        <li>In Steam: <b>View &gt; Game Servers &gt; Favorites</b>, press <b>+</b> and paste ${a ? `<b>${gsEsc(a)}</b>` : "the address"}.</li>
        <li>In ARK: <b>Join ARK</b>, set the filter at the bottom to <b>Favorites</b>.</li>
        <li>Pick <b>${gsEsc(s.name || "your server")}</b> and press Join${pass ? ` (password <b>${gsEsc(pass)}</b>)` : ""}.</li></ol>`;
  return `<div class="gs-card"><p class="gs-cardh">Friends join with</p>
      ${s.address ? `<div class="gs-join"><small>Anywhere</small>${gsAddr(addr)}</div>
        <small class="gs-muted">Friends only need ARK on Steam. Send them the address${pass ? " and password" : ""}, then:</small>${steps(addr)}
        <button type="button" class="gs-btn gs-retry" data-ark-join="1">${GS_I.play}Open Steam's server list</button>`
        : s.settings.share && (s.playit || {}).ready && !s.tunnelNote && !s.remote ? `<div class="gs-join"><small>Anywhere</small><span class="gs-muted">Stop and start the server to get the address.</span></div>`
        : gsAnywhere(s)}
      ${s.lan ? `<div class="gs-join"><small>Same Wi-Fi only</small>${gsAddr(s.lan)}</div>
        ${s.address ? "" : `<small class="gs-muted">Join the same way, with this address:</small>${steps(s.lan)}`}` : ""}</div>`;
}

// (3.25.0) Overview: how friends join, who's on and how it's doing. Console is only the console now.
function gsArkOverview(s) {
  const running = s.state === "running";
  const players = `<div class="gs-card"><p class="gs-cardh">Online now <span class="gs-muted">${s.players.length} of ${s.maxPlayers}</span></p>
      ${s.players.length ? s.players.map((p) => `<div class="gs-pl">${gsFace(p)}<span>${gsEsc(p)}</span><button type="button" class="gs-link" data-kick="${gsEsc(p)}">Kick</button></div>`).join("")
        : `<small class="gs-muted">${running ? "Nobody yet." : s.state === "starting" ? "ARK takes a few minutes to start." : "Start the server to play."}</small>`}</div>`;
  const st = s.stats || {}, h = st.history || [], col = (i) => h.map((r) => r[i]);
  const tile = (big, small, spark = "") => `<div><b>${big}</b><small>${small}</small>${spark}</div>`;
  const stats = running ? `<div class="gs-card"><p class="gs-cardh">How it's doing</p><div class="gs-stat">
      ${tile(st.cpu == null ? "..." : st.cpu + "%", "CPU", gsSpark(col(2), 100))}
      ${tile(s.memMb ? (s.memMb / 1024).toFixed(1) + " GB" : "...", "Memory used", gsSpark(col(3)))}
      ${tile(`${s.players.length}<i>/${s.maxPlayers}</i>`, st.peak ? `Playing · top ${st.peak}` : "Playing", gsSpark(col(1), Math.max(2, s.maxPlayers)))}
      ${tile(gsAgo(s.uptime) || "Just now", "Running for")}</div></div>` : "";
  const join = running ? gsArkJoin(s) : `<div class="gs-card"><p class="gs-cardh">Friends join with</p>
      <div class="gs-join"><small>Anywhere</small><span class="gs-muted">${s.settings.share ? "The address and join steps show here when the server runs." : "Turned off in Settings"}</span></div>
      ${s.lan ? `<div class="gs-join"><small>Same Wi-Fi only</small>${gsAddr(s.lan)}</div>` : ""}
      <small class="gs-muted">Friends only need ARK on Steam.</small></div>`;
  return `${stats ? `<div class="gs-statrow">${stats}</div>` : ""}<div class="gs-row"><div class="gs-grow gs-col">${join}</div><div class="gs-side">${players}</div></div>`;
}

function gsArkConsole(s) {
  const running = s.state === "running";
  return `<div class="gs-con gsx-con"><div class="lines" id="gsLines"></div>
      <input id="gsCmd" placeholder="${running ? "Type a command, like Broadcast Hello or SaveWorld" : "Start the server to type commands"}" ${running ? "" : "disabled"} autocomplete="off" spellcheck="false"></div>`;
}

function gsArkMods(s) {
  const list = s.arkMods || [], n = list.length;
  const have = list.map((m, i) => `<div class="gs-mod${m.off ? " off" : ""}">
      ${m.icon ? `<img src="${gsEsc(m.icon)}" alt="" loading="lazy">` : `<i class="gs-mico">${GS_I.ark}</i>`}
      <div class="t"><b>${gsEsc(m.title)}</b>${m.next && s.state === "running" ? `<em class="gs-ms wait" title="Restart the server to start it.">After restart</em>` : ""}<small>Loads ${i + 1}</small></div>
      <button type="button" class="gs-x" data-ark-up="${m.id}" title="Load earlier" ${i === 0 ? "disabled" : ""}>${gsIcon('<path d="M6 15l6-6 6 6"/>')}</button>
      <button type="button" class="gs-x" data-ark-down="${m.id}" title="Load later" ${i === n - 1 ? "disabled" : ""}>${gsIcon('<path d="M6 9l6 6 6-6"/>')}</button>
      <span class="gs-sw${m.off ? "" : " on"}" data-mod-toggle="${m.id}" role="switch" aria-checked="${!m.off}" tabindex="0"></span>
      <button type="button" class="gs-x" data-mod-remove="${m.id}" title="Remove">${GS_I.x}</button></div>`).join("");
  const found = (GS.arkFound || []).map((m) => `<div class="gs-mod">
      ${m.icon ? `<img src="${gsEsc(m.icon)}" alt="" loading="lazy">` : `<i class="gs-mico">${GS_I.ark}</i>`}
      <div class="t"><b>${gsEsc(m.title)}</b>${m.about ? `<small>${gsEsc(m.about)}</small>` : ""}<small>${gsNum(m.subs)} players use it</small></div>
      ${list.some((x) => x.id === m.id) ? `<span class="gs-muted">Added</span>` : `<button type="button" class="gs-btn" data-ark-add="${m.id}" ${GS.modBusy ? "disabled" : ""}>${GS.modBusy === m.id ? "Adding..." : "Add"}</button>`}</div>`).join("");
  const restart = s.state === "running" && list.some((m) => m.next) ? `<div class="gs-note">Restart the server to use the mod changes.</div>` : "";
  return `${restart}<div class="gs-row">
    <div class="gs-card gs-grow"><p class="gs-cardh">Find mods <span class="gs-muted">from the Steam Workshop</span></p>
      <div class="gs-searchbox">${GS_I.search}<input id="gsArkSearch" placeholder="Search mods, like Structures Plus or Dino Storage" value="${gsEsc(GS.arkQuery || "")}" autocomplete="off"></div>
      <div class="gs-mods">${GS.arkFound === null || GS.arkFound === undefined ? `<small class="gs-muted">Loading popular mods...</small>`
        : found || `<small class="gs-muted">${GS.arkError ? gsEsc(GS.arkError) : "No mods found. Try other words."}</small>`}</div>
      <p class="gs-sub">Or paste a Workshop link</p>
      <div class="gs-addp"><input class="gs-input" id="gsArkLink" placeholder="steamcommunity.com/sharedfiles/filedetails/?id=..." autocomplete="off"><button type="button" class="gs-btn" data-ark-add-link ${GS.modBusy ? "disabled" : ""}>${GS.modBusy === "link" ? "Adding..." : "Add"}</button></div>
      <small class="gs-muted gs-pad">The server downloads mods when it starts, and friends' games get them when they join.</small></div>
    <div class="gs-side wide"><div class="gs-card"><p class="gs-cardh">On this server <span class="gs-muted">${n}</span></p>
      <div class="gs-mods">${have || `<small class="gs-muted">No mods yet. Paste a Workshop link to add one.</small>`}</div>
      ${n > 1 ? `<small class="gs-muted gs-pad">If two mods change the same thing, the one higher up wins.</small>` : ""}</div></div></div>`;
}

async function gsArkSuggest() {
  const id = GS.id, q = GS.arkQuery || "", res = await gsCall("ark-mods-search", { id, query: q });
  if (GS.id !== id || (GS.arkQuery || "") !== q) return;
  GS.arkFound = res.ok ? res.mods : [];
  GS.arkError = res.ok ? "" : res.error;
  if (GS.tab === "mods") gsDrawServer();
}
let gsArkTimer = 0;
document.addEventListener("input", (e) => {
  if (e.target.id !== "gsArkSearch") return;
  GS.arkQuery = e.target.value;
  clearTimeout(gsArkTimer);
  gsArkTimer = setTimeout(gsArkSuggest, 400);
});

async function gsArkAdd(text, busy) {
  GS.modBusy = busy; gsDrawServer();
  const res = await gsCall("ark-mod-add", { id: GS.id, text });
  GS.modBusy = "";
  if (!res.ok) gsToast(res.error);
  else gsToast(`Added ${res.title}.`);
  return gsLoadServer(true);
}

function gsArkSettings(s) {
  const st = s.settings;
  const seg = (key, opts) => `<span class="gs-seg wrap" data-set="${key}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(st[key]) === String(v) ? "on" : ""}">${l}</button>`).join("")}</span>`;
  const sw = (key) => `<span class="gs-sw${st[key] ? " on" : ""}" data-toggle="${key}" role="switch" aria-checked="${!!st[key]}" tabindex="0"></span>`;
  const row = (title, about, ctl) => `<div class="gs-hz"><div><b>${title}</b>${about ? `<small>${about}</small>` : ""}</div>${ctl}</div>`;
  const mult = [[1, "1x"], [2, "2x"], [3, "3x"], [5, "5x"], [10, "10x"]];
  const map = (s.maps || []).find((m) => m.id === s.arkMap) || {};
  return `<div class="gs-row"><div class="gs-card gs-grow">
      ${row("Name", "Shows in ARK's server list.", `<input class="gs-input small" id="gsRename" maxlength="40" value="${gsEsc(s.name)}">`)}
      ${row("Map", map.dlc ? "Everyone who joins needs this DLC." : "Each map keeps its own world.", `<select class="gs-select" id="gsArkMap">${(s.maps || []).map((m) => `<option value="${m.id}"${m.id === s.arkMap ? " selected" : ""}>${gsEsc(m.name)}${m.dlc ? " (DLC)" : ""}</option>`).join("")}</select>`)}
      ${row("Join password", "Empty means anyone with the address can join.", `<input class="gs-input small" id="gsArkPass" maxlength="40" placeholder="No password" value="${gsEsc(st.password)}">`)}
      ${row("Max players", "", seg("maxPlayers", [[5, "5"], [10, "10"], [20, "20"], [40, "40"]]))}
      ${row("Difficulty", "How strong wild dinos can get.", seg("difficulty", GS_ARK_DIFF.map(([v, l]) => [v, l.split(" (")[0]])))}
      ${row("PvE", "Players can't hurt each other or each other's bases.", sw("pve"))}
      ${row("XP", "How fast you level up.", seg("xp", mult))}
      ${row("Taming speed", "", seg("taming", mult))}
      ${row("Gathering", "How much you get from trees, rocks and so on.", seg("harvest", mult))}
      ${row("Crosshair", "", sw("crosshair"))}
      ${row("Third person", "", sw("thirdPerson"))}
      ${row("Your dot on the map", "Shows where you are on the map.", sw("mapDot"))}
      ${row("Free address for friends", "Lets friends anywhere join, with no router setup (from playit.gg).", sw("share"))}
      ${row("Stop when nobody plays", "Turns off after 30 minutes with nobody on.", sw("autoStop"))}
      ${row("Pop-up when friends join", "A small pop-up at the top of your screen, even over a game.", sw("joinPopup"))}
      ${row("Update ARK's server", "If friends can't join after ARK updated, get the newest server from Steam.", `<button type="button" class="gs-btn" data-ark-update>Update</button>`)}
      ${s.onOld ? "" : row("Server files", "Saves, settings and logs, if you want to look.", `<button type="button" class="gs-btn" data-folder>${GS_I.folder}Open folder</button>`)}
      ${row("Delete server", "Removes the server, its world and its backups.", `<button type="button" class="gs-btn danger" data-delete>Delete</button>`)}
      <small class="gs-muted gs-pad">Changes here work after a restart. Closing VaultHub saves and stops your servers.</small>
    </div>
    <div class="gs-side"><div class="gs-card"><p class="gs-cardh">Admin password</p>
      ${gsAddr(s.adminPass)}
      <small class="gs-muted gs-pad">For you in the game: press Tab and type <b>EnableCheats</b> and this password, to use admin commands.</small></div></div></div>`;
}

// ---- clicks

document.addEventListener("click", (e) => {
  const page = $("serversTab");
  if (!page || page.hidden || !gsIsArk(GS.srv)) return;
  const t = (sel) => e.target.closest(sel);
  let b;
  if (t("[data-ark-add-link]")) {
    const text = $("gsArkLink").value.trim();
    if (!text) return $("gsArkLink").focus();
    return gsArkAdd(text, "link");
  }
  if ((b = t("[data-ark-join]"))) {
    api("/api/gs-steam-join", {}).then((r) => gsToast(r && r.ok ? "Opening Steam's server list. Pick Favorites, then press +." : (r && r.error) || "Couldn't open Steam."));
    return;
  }
  if (t("[data-ark-update]")) return gsDo("ark-update", {}, "Checking Steam for a newer server...");
  if ((b = t("[data-ark-add]"))) return gsArkAdd(b.dataset.arkAdd, b.dataset.arkAdd);
  if ((b = t("[data-ark-up]"))) return gsDo("ark-mod-move", { project: b.dataset.arkUp, step: -1 });
  if ((b = t("[data-ark-down]"))) return gsDo("ark-mod-move", { project: b.dataset.arkDown, step: 1 });
});

document.addEventListener("change", (e) => {
  if (e.target.id === "gsMap" && GS.form) { GS.form.map = e.target.value; gsKeepForm(); gsDrawNew(); }
  if (!gsIsArk(GS.srv)) return;
  if (e.target.id === "gsArkMap") gsSet({ map: e.target.value });
  if (e.target.id === "gsArkPass" && e.target.value !== GS.srv.settings.password) gsSet({ password: e.target.value });
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.id === "gsArkLink") document.querySelector("[data-ark-add-link]").click();
  if (e.target.id === "gsArkPass") e.target.blur();
});
