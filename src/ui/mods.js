// (3.15.0) Servers/Mods > Mods: mod packs for Thunderstore games (R.E.P.O., Lethal Company, Valheim...), shared
// with friends by a code. The backend is modpacks.py (/api/mp-*). It shares the Servers page (#serversTab).
// (3.25.0) One page, no switch: gameservers.js draws the page (your servers on top), this file the "Modded games"
// part under them (mpGamesHtml) and a game's own page (GS.side = "mods" while one is open).

const MP = { view: "games", games: [], gameId: "", packId: "", pack: null, tab: "browse", mods: [], total: 0, cats: [],
  query: "", cat: "", sort: "downloads", busySearch: false, joinCode: "", playAfter: false, gameQuery: "", searchSeq: 0 };

function mpCall(action, body = {}) {
  return fetch("/api/mp-" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => ({ ok: false, error: "VaultHub didn't answer. Try again." }));
}

const mpNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(n || 0));
const mpGame = () => MP.games.find((g) => g.id === MP.gameId) || {};
// (3.25.0) a picture that failed once isn't tried again (the page redraws; a picture still loading would hide the name)
const MP_BAD = new Set();
const mpImg = (url, cls) => (/^https:\/\//.test(url || "") && !MP_BAD.has(url) ? `<img class="${cls}" src="${gsEsc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="${cls} gone"></span>`);

// Back to the page's start (your servers, and the modded games under them)
function mpHome() {
  GS.side = "servers"; GS.view = "list"; MP.view = "games"; MP.pack = null; MP.packId = "";
  try { localStorage.setItem("vh.serversSide", "servers"); } catch (e) { /* (private mode) */ }
  gsDrawList(); gsLoadList(); mpLoadGames();
}

// ---------------------------------------------------------------- the games

async function mpLoadGames() {
  const res = await mpCall("games");
  if (!res.ok) return gsToast(res.error);
  const was = JSON.stringify(MP.games);
  MP.games = res.games;
  if (was !== JSON.stringify(MP.games)) mpDrawGames();
}

// (3.25.0) The "Modded games" part of the page's start, under your servers. A game with no picture gets its own color.
function mpGamesHtml() {
  const covers = MP.games.map((g) => {
    const packs = g.packs || [];
    const shared = packs.find((p) => p.code);
    return `<button type="button" class="mp-game gs-card vh-press" data-mp-game="${g.id}">
        <span class="mp-cover" style="--gc:${gsColor(g.id)}">${mpImg(g.cover, "mp-cimg")}<b>${gsEsc(g.name)}</b>
          ${shared ? `<i class="mp-tag ok">${gsEsc(shared.name)}</i>` : packs.length ? `<i class="mp-tag">${packs.length} pack${packs.length > 1 ? "s" : ""}</i>` : ""}</span>
        <span class="mp-gfoot"><small>${g.installed ? "On this PC" : "Not on this PC"}${packs.length ? ` · ${packs.reduce((n, p) => n + p.mods, 0)} mods` : ""}</small>
          <span class="gs-btn ${packs.length ? "go" : ""}">${packs.length ? "Open" : "Mod it"}</span></span></button>`;
  }).join("");
  return `<div class="gsx-sec"><div><h3>Modded games</h3><small>Pick a game, add mods, and share them with friends by a code.</small></div>
      <div class="mp-join"><input class="gs-input" id="mpCode" maxlength="12" placeholder="Friend's code" value="${gsEsc(MP.joinCode)}" spellcheck="false" autocomplete="off" title="Got a code from a friend? VaultHub gets the same mods for you.">
      <button type="button" class="gs-btn" data-mp-join>Join</button></div></div>
    <div class="mp-games">${covers || `<small class="gs-muted">Loading games...</small>`}</div>`;
}

// The games changed: redraw the page's start if it's showing (it keeps the box you're typing in)
function mpDrawGames() {
  if (GS.side === "servers" && GS.view === "list" && !$("serversTab").hidden) gsDrawList();
}

async function mpOpenGame(id) {
  const g = MP.games.find((x) => x.id === id);
  if (!g) return;
  let pack = (g.packs || [])[0];
  if (!pack) {
    const res = await mpCall("create", { game: id, name: "My pack" });
    if (!res.ok) return gsToast(res.error);
    pack = res.pack;
    g.packs = [pack];
  }
  GS.side = "mods";
  try { localStorage.setItem("vh.serversSide", "mods"); } catch (e) { /* (private mode) */ }
  MP.gameId = id; MP.packId = pack.id; MP.pack = null; MP.view = "pack";
  MP.tab = pack.mods ? "installed" : "browse"; MP.mods = []; MP.query = ""; MP.cat = ""; MP.cats = [];
  mpDrawPack();
  await mpLoadPack();
  mpSearch();
}

// ---------------------------------------------------------------- one pack

async function mpLoadPack() {
  if (!MP.packId) return;
  const res = await mpCall("get", { id: MP.packId });
  if (!res.ok) { gsToast(res.error); return mpHome(); }
  const was = MP.pack;
  MP.pack = res.pack;
  if (MP.playAfter && was && was.busy && !res.pack.busy) {
    MP.playAfter = false;
    if (!res.pack.error) mpPlay(true);
  }
  const sig = (p) => p && JSON.stringify([p.busy, p.playing, p.error, p.crash, p.lastUpdate, p.code, p.name, p.synced, p.modList, p.members, p.gameDir]);
  if (MP.view === "pack" && sig(was) !== sig(res.pack)) mpDrawPack();
}

function mpBanner(p) {
  const g = mpGame();
  const packs = g.packs || [];
  const busy = p && p.busy;
  return `<div class="mp-banner" data-banner-game="${gsEsc(g.id || "")}" style="--gc:${gsColor(g.id || "")}">${mpImg(g.hero, "mp-hero")}<div class="mp-shade"></div>
    <div class="mp-btitle"><button type="button" class="mp-back" data-mp-back>${GS_I.back}Servers/Mods</button>
      <b>${gsEsc(g.name || "")}</b>
      <span>${p ? `<span class="mp-packname">${gsEsc(p.name)}</span> · ${p.mods} mod${p.mods === 1 ? "" : "s"}${p.code && !p.busy ? ` · ${p.synced ? `<i class="ok">Everyone has the same mods</i>` : "Changes not shared yet"}` : ""}` : "Loading..."}</span></div>
    <div class="mp-bbtns">
      ${packs.length > 1 || p ? `<select class="mp-packs" id="mpPackPick" title="Your packs for this game">${packs.map((x) => `<option value="${x.id}" ${x.id === MP.packId ? "selected" : ""}>${gsEsc(x.name)}</option>`).join("")}<option value="+">+ New pack</option></select>` : ""}
      ${p && p.code ? "" : `<button type="button" class="gs-btn glass" data-mp-share>Share with friends</button>`}
      <button type="button" class="gs-btn go" data-mp-play ${!p || busy || p.playing || !p.gameDir ? "disabled" : ""} title="${p && !p.gameDir ? "Install the game on Steam first" : ""}">${GS_I.play}${p && p.playing ? "Playing" : "Play modded"}</button>
    </div></div>`;
}

function mpNotes(p) {
  if (!p) return "";
  const g = mpGame();
  let out = "";
  if (p.busy) out += `<div class="gs-card mp-busy"><b>${gsEsc(p.busy.step)}...</b><div class="gs-bar"><i class="wait" style="width:35%"></i></div></div>`;
  if (p.crash && !p.busy) out += `<div class="gs-card gs-crash"><div class="t"><b>${gsEsc(g.name)} closed right after it started.</b>
      <span>A mod you added or updated may be broken. Go back to the mods it last ran fine with?</span></div>
      <div class="gs-crash-btns"><button type="button" class="gs-btn" data-mp-crash-ok>It's fine</button><button type="button" class="gs-btn go" data-mp-rollback>Go back</button></div></div>`;
  if (p.lastUpdate && !p.busy && !p.crash) {
    const ch = p.lastUpdate.changes;
    out += `<div class="gs-card mp-updated"><div class="t"><b>Updated ${ch.length} mod${ch.length > 1 ? "s" : ""}</b>
      <span>Play to try them. If something broke, undo puts the old versions back.</span></div>
      <div class="mp-chlist">${ch.map((c) => `<div class="mp-ch"><span>${gsEsc(c.name.replace(/_/g, " "))}</span>
        <small>${c.new ? `New, needed by another mod · ${gsEsc(c.to)}` : `${gsEsc(c.from)} → ${gsEsc(c.to)}`}</small>
        <a class="gs-link" href="${gsEsc(c.link)}" target="_blank" rel="noopener">What's new</a></div>`).join("")}</div>
      <div class="gs-crash-btns"><button type="button" class="gs-btn" data-mp-update-undo>Undo</button><button type="button" class="gs-btn go" data-mp-update-ok>Looks good</button></div></div>`;
  }
  if (p.error && !p.busy) out += `<div class="gs-note bad">${gsEsc(p.error)}</div>`;
  if (!p.gameDir) out += `<div class="gs-note">${gsEsc(g.name)} isn't installed on this PC (Steam). You can still pick mods; install the game to play.</div>`;
  return out;
}

function mpDrawPack() {
  const page = $("serversTab");
  if (window.gsmHold && gsmHold(() => {
    if (MP.view !== "pack" || GS.side !== "mods" || page.hidden || !page.querySelector(".mp-banner")) return;
    mpDrawPack();
    // what came in while the banner grew rises in under the tabs
    if (window.VHM && !VHM.calm() && MP.tab !== "browse") { // (browse results rise in on their own)
      const parts = []; let el = page.querySelector(".gs-tabs");
      while (el && (el = el.nextElementSibling)) parts.push(el);
      VHM.stagger(parts, { y: 8, step: 30, dur: 380 });
    }
  })) return;
  const oldBanner = page.querySelector(".mp-banner");
  const p = MP.pack;
  const n = p ? p.modList.filter((m) => !m.loader).length : 0;
  const ups = p ? p.modList.filter((m) => m.update).length : 0;
  const tabs = [["browse", "Browse"], ["installed", `Installed${n ? ` (${n})` : ""}`], ["group", "Friends"]];
  let body = "";
  if (MP.tab === "browse") body = mpBrowseView();
  else if (MP.tab === "installed") body = mpInstalledView(p, ups);
  else body = mpGroupView(p);
  const keep = document.activeElement && document.activeElement.id;
  const caret = keep && $(keep) && $(keep).selectionStart;
  const key = "mods:pack:" + MP.packId;
  if (GSM.key === key) GSM.from = gsmRect(".gs-tabs button.on");
  page.innerHTML = `${mpBanner(p)}${mpNotes(p)}
    <div class="gs-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" data-mp-tab="${k}" class="${MP.tab === k ? "on" : ""}">${l}${k === "installed" && ups ? ` <i class="mp-dot"></i>` : ""}</button>`).join("")}</div>
    ${body}`;
  // (4.0) the same game's banner stays: its picture isn't loaded again and its motion isn't cut short
  const newBanner = page.querySelector(".mp-banner");
  if (oldBanner && newBanner && oldBanner.dataset.bannerGame === newBanner.dataset.bannerGame) {
    for (const sel of [".mp-btitle", ".mp-bbtns"]) {
      const a = oldBanner.querySelector(sel), b = newBanner.querySelector(sel);
      if (a && b && a.innerHTML !== b.innerHTML) a.replaceChildren(...b.childNodes);
    }
    newBanner.replaceWith(oldBanner);
  }
  // (3.22.0) a new view rises, a new tab slides, and new search results rise in one after another
  const how = gsmAfter(key, MP.tab, tabs.map((t) => t[0]));
  if (MP.tab === "browse") {
    const q = MP.query + "|" + MP.cat + "|" + MP.sort, cards = [...page.querySelectorAll(".mp-grid .mp-mod")];
    const seen = MP.drawnQ === q ? MP.drawnN || 0 : 0;
    if (!how && cards.length > seen && window.VHM) VHM.stagger(cards.slice(seen), { y: 10, step: 24, dur: 440 });
    MP.drawnQ = q; MP.drawnN = cards.length;
  }
  if (keep && $(keep)) { const el = $(keep); el.focus(); try { el.setSelectionRange(caret, caret); } catch (e) { /* (not a text box) */ } }
}

// ---- Browse

function mpBrowseView() {
  const have = {};
  ((MP.pack && MP.pack.modList) || []).forEach((m) => { have[m.full] = m; });
  const cards = MP.mods.map((m) => {
    const h = have[m.full];
    const btn = h ? (h.update ? `<button type="button" class="gs-btn small" data-mp-install="${gsEsc(m.full)}">Update</button>`
      : `<span class="mp-have">${GS_I.check || ""}Installed</span>`)
      : `<button type="button" class="gs-btn go small" data-mp-install="${gsEsc(m.full)}">Install</button>`;
    const cat = (m.cats || []).find((c) => c !== "Mods") || "";
    return `<div class="gs-card mp-mod">
      <span class="mp-icon">${mpImg(m.icon, "mp-iimg")}${cat ? `<i class="mp-cat">${gsEsc(cat)}</i>` : ""}</span>
      <div class="mp-mbody"><b title="${gsEsc(m.name)}">${gsEsc(m.name.replace(/_/g, " "))}</b><small>by ${gsEsc(m.owner)}</small>
        <span class="mp-about">${gsEsc(m.about)}</span>
        <span class="mp-mfoot"><small title="Downloads">${GS_I.down || ""}${mpNum(m.downloads)}</small>${btn}</span></div></div>`;
  }).join("");
  const sorts = [["downloads", "Most downloaded"], ["rating", "Most liked"], ["new", "Newest"]];
  return `<div class="mp-bar"><div class="gs-searchbox">${GS_I.search || ""}<input id="mpSearch" placeholder="Search ${gsEsc(mpGame().name || "")} mods" value="${gsEsc(MP.query)}"></div>
      <select class="mp-sort" id="mpSort">${sorts.map(([k, l]) => `<option value="${k}" ${MP.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    ${MP.cats.length ? `<div class="mp-cats">${["", ...MP.cats].map((c) => `<button type="button" data-mp-cat="${gsEsc(c)}" class="${MP.cat === c ? "on" : ""}">${gsEsc(c || "All")}</button>`).join("")}</div>` : ""}
    ${MP.busySearch && !MP.mods.length ? `<div class="gs-card mp-busy"><b>Getting the mod list from Thunderstore...</b><small class="gs-muted">The first time takes a few seconds.</small><div class="gs-bar"><i class="wait" style="width:30%"></i></div></div>`
      : cards ? `<div class="mp-grid">${cards}</div>` : `<div class="gs-empty"><b>No mods found</b><span>Try another word or category.</span></div>`}
    ${MP.mods.length < MP.total ? `<button type="button" class="gs-new" data-mp-more>${MP.busySearch ? "Loading..." : `Show more (${MP.total - MP.mods.length} left)`}</button>` : ""}`;
}

async function mpSearch(more) {
  if (!MP.gameId) return;
  const seq = ++MP.searchSeq;
  MP.busySearch = true;
  if (!more) { MP.mods = []; MP.total = 0; }
  if (MP.view === "pack" && MP.tab === "browse") mpDrawPack();
  const res = await mpCall("search", { game: MP.gameId, query: MP.query, cat: MP.cat, sort: MP.sort, offset: more ? MP.mods.length : 0 });
  if (seq !== MP.searchSeq) return;
  MP.busySearch = false;
  if (!res.ok) { gsToast(res.error); if (MP.tab === "browse") mpDrawPack(); return; }
  MP.mods = more ? MP.mods.concat(res.mods) : res.mods;
  MP.total = res.total;
  if (res.cats) MP.cats = res.cats;
  if (MP.view === "pack" && MP.tab === "browse") mpDrawPack();
}

// ---- Installed

function mpInstalledView(p, ups) {
  if (!p) return "";
  const rows = p.modList.filter((m) => !m.loader);
  if (!rows.length) return `<div class="gs-empty"><b>No mods yet</b><span>Find some in Browse. VaultHub adds what they need (like BepInEx) by itself.</span></div>`;
  return `${ups ? `<div class="gs-note mp-upnote"><span>${ups} mod${ups > 1 ? "s have" : " has"} a new version.${p.code ? " Updating changes them for your friends too." : ""}</span><button type="button" class="gs-btn go small" data-mp-update-all>Update all</button></div>` : ""}
    <div class="gs-card mp-list">${rows.map((m) => `<div class="mp-row${m.off ? " off" : ""}">
      <span class="mp-ricon">${mpImg(m.icon, "mp-iimg")}</span>
      <div class="t"><b>${gsEsc(m.name.replace(/_/g, " "))}</b> <small>by ${gsEsc(m.owner)}</small>
        <small class="mp-sub">${m.update ? `<span class="warn">New version: ${gsEsc(m.version)} → ${gsEsc(m.update)}</span>` : `${gsEsc(m.version)}`}${m.dep ? ` · Added because ${gsEsc(m.neededBy[0] || "another mod")} needs it` : m.neededBy.length ? ` · ${gsEsc(m.neededBy[0])} needs it` : ""}</small></div>
      ${m.update ? `<button type="button" class="gs-btn small" data-mp-install="${gsEsc(m.full)}">Update</button>` : ""}
      <span class="gs-sw${m.off ? "" : " on"}" data-mp-toggle="${gsEsc(m.full)}" role="switch" aria-checked="${!m.off}" tabindex="0" title="${m.off ? "Off" : "On"}"></span>
      <button type="button" class="gs-x" data-mp-remove="${gsEsc(m.full)}" title="Remove">${GS_I.x}</button></div>`).join("")}</div>
    <div class="mp-foot"><button type="button" class="gs-link" data-mp-folder>${GS_I.folder}Open the pack's folder</button>
      <button type="button" class="gs-link" data-mp-rename>Rename pack</button><button type="button" class="gs-link danger" data-mp-delete>Delete pack</button></div>`;
}

// ---- Friends (the share code)

function mpGroupView(p) {
  if (!p) return "";
  if (!p.code) {
    return `<div class="gs-card mp-share"><b>Play with the same mods as your friends</b>
      <small>Share this pack and you get a code. Friends type it in Mods and VaultHub installs the same mods for them. When anyone adds or updates a mod, everyone gets it before they play.</small>
      <button type="button" class="gs-btn go" data-mp-share>Share with friends</button></div>`;
  }
  const members = p.members || [];
  return `<div class="mp-grow"><div class="gs-card mp-share"><small>Your code</small>
      <div class="mp-code">${gsEsc(p.code)}<button type="button" class="gs-btn icon" data-copy="${gsEsc(p.code)}" title="Copy">${GS_I.copy}</button></div>
      <small>Friends open <b>Servers/Mods &gt; Mods</b>, type this code and press Join. That's it.</small></div>
    <div class="gs-card"><b class="mp-h">In this pack</b>${members.length ? members.map((m) => {
      const same = m.hash === p.hash;
      return `<div class="gs-pl">${gsFace(m.name)}<span>${gsEsc(m.name)}</span><small class="${same ? "ok" : "warn"}">${same ? "Ready" : "Gets the new mods when they play"}</small></div>`;
    }).join("") : `<small class="gs-muted">Nobody has joined yet.</small>`}
      <button type="button" class="gs-link" data-mp-sync>Check now</button></div></div>`;
}

// ---------------------------------------------------------------- doing things

async function mpPlay(skipSync) {
  const res = await mpCall("play", { id: MP.packId, skipSync: !!skipSync });
  if (!res.ok) return gsToast(res.error);
  if (res.syncing) { MP.playAfter = true; gsToast("Getting your friends' newest mods first. The game starts right after."); }
  else gsToast(`Starting ${mpGame().name} with mods...`);
  mpLoadPack();
}

async function mpDo(action, body, okText) {
  const res = await mpCall(action, { id: MP.packId, ...body });
  if (!res.ok) { gsToast(res.error); return null; }
  if (okText) gsToast(okText);
  await mpLoadPack();
  return res;
}

async function mpJoin() {
  const code = (($("mpCode") || {}).value || "").trim();
  if (!code) return gsToast("Type the code your friend sent you.");
  const btn = document.querySelector("[data-mp-join]");
  if (btn) btn.disabled = true;
  const res = await mpCall("join", { code });
  if (btn) btn.disabled = false;
  if (!res.ok) return gsToast(res.error);
  MP.joinCode = "";
  await mpLoadGames();
  GS.side = "mods";
  MP.gameId = res.pack.game; MP.packId = res.pack.id; MP.view = "pack"; MP.tab = "installed"; MP.pack = null;
  mpDrawPack(); mpLoadPack(); mpSearch();
}

document.addEventListener("click", async (e) => {
  const page = $("serversTab");
  if (!page || page.hidden || !page.contains(e.target)) return;
  const t = (sel) => e.target.closest(sel);
  let b;
  if ((b = t("[data-mp-game]"))) return mpOpenGame(b.dataset.mpGame);
  if (t("[data-mp-join]")) return mpJoin();
  if (GS.side !== "mods") return;
  if (t("[data-mp-back]")) return mpHome();
  if ((b = t("[data-mp-tab]"))) { MP.tab = b.dataset.mpTab; mpDrawPack(); if (MP.tab === "browse" && !MP.mods.length) mpSearch(); return; }
  if ((b = t("[data-mp-cat]"))) { MP.cat = b.dataset.mpCat; return mpSearch(); }
  if (t("[data-mp-more]")) return mpSearch(true);
  if ((b = t("[data-mp-install]"))) { b.disabled = true; return mpDo("install", { full: b.dataset.mpInstall }); }
  if ((b = t("[data-mp-toggle]"))) return mpDo("toggle", { full: b.dataset.mpToggle, on: !b.classList.contains("on") });
  if ((b = t("[data-mp-remove]"))) return mpDo("remove", { full: b.dataset.mpRemove });
  if (t("[data-mp-update-all]")) return mpDo("update-all", {});
  if (t("[data-mp-update-undo]")) return mpDo("update-undo", {}, "Putting the old versions back.");
  if (t("[data-mp-update-ok]")) return mpDo("update-ok", {});
  if (t("[data-mp-play]")) return mpPlay(false);
  if (t("[data-mp-share]")) {
    const res = await mpDo("share", {});
    if (res) { MP.tab = "group"; mpDrawPack(); gsToast("Done! Send the code to your friends."); }
    return;
  }
  if (t("[data-mp-sync]")) return mpDo("sync", {});
  if (t("[data-mp-rollback]")) return mpDo("rollback", {}, "Going back to the mods that worked.");
  if (t("[data-mp-crash-ok]")) return mpDo("crash-ok", {});
  if (t("[data-mp-folder]")) return mpDo("folder", {});
  if (t("[data-mp-rename]")) {
    const el = document.querySelector(".mp-packname");
    if (!el || !MP.pack) return;
    el.outerHTML = `<input class="gs-input small mp-rename" id="mpRename" maxlength="40" value="${gsEsc(MP.pack.name)}">`;
    const inp = $("mpRename"); inp.focus(); inp.select();
    return;
  }
  if ((b = t("[data-mp-delete]"))) {
    if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Click again to delete"; return; }
    const res = await mpCall("delete", { id: MP.packId });
    if (!res.ok) return gsToast(res.error);
    gsToast("Pack deleted.");
    return mpHome();
  }
});

document.addEventListener("change", async (e) => {
  if (e.target.id === "mpSort") { MP.sort = e.target.value; return mpSearch(); }
  if (e.target.id === "mpPackPick") {
    if (e.target.value === "+") {
      const res = await mpCall("create", { game: MP.gameId, name: `Pack ${(mpGame().packs || []).length + 1}` });
      if (!res.ok) return gsToast(res.error);
      await mpLoadGames();
      MP.packId = res.pack.id;
    } else MP.packId = e.target.value;
    MP.pack = null; MP.tab = "installed"; mpDrawPack(); return mpLoadPack();
  }
});

let mpTyping = 0;
document.addEventListener("input", (e) => {
  if (e.target.id === "mpCode") { MP.joinCode = e.target.value; return; }
  if (e.target.id === "mpSearch") {
    MP.query = e.target.value;
    clearTimeout(mpTyping);
    mpTyping = setTimeout(() => mpSearch(), 300);
  }
});

document.addEventListener("keydown", async (e) => {
  if (e.key !== "Enter" && e.key !== "Escape") return;
  if (e.target.id === "mpCode" && e.key === "Enter") return mpJoin();
  if (GS.side !== "mods") return;
  if (e.target.id === "mpRename") {
    if (e.key === "Enter" && e.target.value.trim()) await mpDo("rename", { name: e.target.value.trim() });
    await mpLoadGames();
    MP.pack = null; mpDrawPack(); mpLoadPack();
  }
});

// Called by serversTabChanged when a game's page is open
function mpOpen() {
  if (MP.view === "pack" && MP.packId) { mpDrawPack(); mpLoadPack(); if (!MP.mods.length) mpSearch(); mpLoadGames(); }
  else mpHome();
}

function mpTick(tick) {
  if (MP.view === "pack") {
    const p = MP.pack;
    if (p && (p.busy || p.playing || MP.playAfter)) mpLoadPack();
    else if (tick % 8 === 0) mpLoadPack();
  } else if (tick % 10 === 0) mpLoadGames();
}

// (a picture that doesn't load: show the plain color box instead)
document.addEventListener("error", (e) => {
  const el = e.target;
  if (el && el.tagName === "IMG" && /\bmp-/.test(el.className)) { el.classList.add("gone"); MP_BAD.add(el.getAttribute("src")); }
}, true);

if (!$("serversTab").hidden && GS.side === "mods") serversTabChanged("servers");
