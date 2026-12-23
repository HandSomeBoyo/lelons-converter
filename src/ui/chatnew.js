// (3.25.0) The tidier Chat. The strip of server buttons on the left is gone: your servers are in the chat list
// now, with "join a server" and "make a server" next to the Chat title, and a box to find a chat. In a server, the
// members list stays on the right (a people button shows or hides it). Plus game server invites (a card with the
// address, Copy and whether it's online) and muting a chat or a whole server.
// Loads after chat.js, chatplus.js and servers.js. Mute itself lives in chat.js (chatIsMuted / chatSetMuted).

const CN_I = {
  compass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 6-6 6 6 6"/></svg>',
  people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M16 11.5a2.8 2.8 0 1 0 0-5.6M16.5 14c2.2.3 3.6 2 4 5"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>',
  bellOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 5.3A6 6 0 0 1 18 11v4M18 18H4.5L6 16v-5c0-.9.2-1.8.6-2.6"/><path d="M10 20.5a2 2 0 0 0 4 0M3.5 3.5l17 17"/></svg>',
  game: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10a5 5 0 0 1 4.6 7l-.9 2.1a2.5 2.5 0 0 1-4.3.5L15 15H9l-1.4 1.6a2.5 2.5 0 0 1-4.3-.5L2.4 14A5 5 0 0 1 7 7z"/><path d="M7.5 10v3M6 11.5h3M15.5 11h.01M17.5 12.5h.01"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 9V6.5A2.5 2.5 0 0 0 12.5 4h-6A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15H9"/></svg>',
};
const cnEl = (tag, cls, html) => { const el = document.createElement(tag); if (cls) el.className = cls; if (html) el.innerHTML = html; return el; };
const cnBtn = (cls, html, title, fn) => {
  const b = cnEl("button", cls, html);
  b.type = "button";
  if (title) b.title = title;
  b.addEventListener("click", (e) => { e.stopPropagation(); fn(e, b); });
  return b;
};

// ---- the top of the list: Chat, join a server, make a server, and the find box

(() => {
  const head = document.querySelector("#chatPanel .chat-side-head");
  head.append(cnBtn("cn-head-btn", CN_I.compass, "Join a server with an invite code", () => srvJoinDialog()),
    cnBtn("cn-head-btn", CN_I.plus, "Make a server", () => srvCreateDialog()));
  const find = cnEl("label", "cn-find", CN_I.search);
  const input = cnEl("input");
  input.id = "chatFind";
  input.placeholder = "Find a chat or person";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.addEventListener("input", cnFilter);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && input.value) { e.stopPropagation(); input.value = ""; cnFilter(); }
    if (e.key === "Enter") { const first = [...$("chatConvos").querySelectorAll(".chat-row")].find((r) => !r.hidden); if (first) first.click(); }
  });
  find.append(input);
  head.after(find);
})();

function cnFilter() {
  const q = ($("chatFind").value || "").trim().toLowerCase();
  const box = $("chatConvos");
  box.classList.toggle("finding", !!q);
  for (const row of box.querySelectorAll(".chat-row")) row.hidden = !!q && !row.textContent.toLowerCase().includes(q);
  for (const sec of box.querySelectorAll(".chat-sec")) {
    let next = sec.nextElementSibling, any = false;
    while (next && !next.classList.contains("chat-sec")) { if (next.classList.contains("chat-row") && !next.hidden) any = true; next = next.nextElementSibling; }
    sec.hidden = !!q && !any;
  }
}

// ---- your servers in the chat list (under the chat with everyone)

const cnServers = cnEl("div", "cn-servers");
let cnServersDrawn = "";
function cnDrawServers() {
  const list = (typeof srvList !== "undefined" && srvList) || { servers: [], asks: [] };
  const sig = JSON.stringify([list.servers, list.asks, [...chatMutedSet]]);
  if (sig === cnServersDrawn) return;
  cnServersDrawn = sig;
  const rows = [];
  if ((list.servers || []).length || (list.asks || []).length) {
    const h = cnEl("div", "chat-sec");
    h.append(Object.assign(document.createElement("span"), { textContent: "Servers" }));
    rows.push(h);
  }
  for (const s of list.servers || []) {
    const muted = chatIsMuted("srv:" + s.id);
    const b = cnBtn("chat-row srv-row" + (s.unread && !muted ? " unread" : "") + (muted ? " muted" : ""), "", "", () => srvOpen(s.id));
    b.dataset.key = "srv:" + s.id;
    b.append(srvPic(s, "avatar"));
    const t = cnEl("span", "chat-row-text");
    t.append(Object.assign(document.createElement("b"), { textContent: s.name }));
    if (s.voice) t.append(Object.assign(document.createElement("small"), { textContent: "Someone's in a voice channel" }));
    b.append(t);
    if (s.mentions) b.append(Object.assign(document.createElement("i"), { className: "at", textContent: s.mentions > 9 ? "9+" : String(s.mentions) }));
    else if (muted) b.append(cnEl("i", "cn-muted-ico", CN_I.bellOff));
    rows.push(b);
  }
  for (const a of list.asks || []) {
    const b = cnBtn("chat-row srv-row ask", "", "", () => srvShowAsk(a));
    b.append(srvPic(a, "avatar"));
    const t = cnEl("span", "chat-row-text");
    t.append(Object.assign(document.createElement("b"), { textContent: a.name }),
      Object.assign(document.createElement("small"), { textContent: `${a.by || "A friend"} invited you` }));
    b.append(t, Object.assign(document.createElement("i"), { className: "cn-new", textContent: "New" }));
    rows.push(b);
  }
  cnServers.replaceChildren(...rows);
  cnFilter();
}

// drawConvos (chat.js) redraws the list: put the servers back in under "everyone", and keep the find box's filter.
const cnDrawConvosBase = drawConvos;
drawConvos = function () {
  cnDrawConvosBase();
  const box = $("chatConvos");
  const everyone = box.querySelector(".chat-row");
  if (everyone && cnServers.previousElementSibling !== everyone) everyone.after(cnServers);
  for (const row of box.querySelectorAll(".chat-row:not(.srv-row)")) {
    const key = row.dataset.key;
    if (key === undefined) continue;
    const muted = chatIsMuted(key);
    row.classList.toggle("muted", muted);
    if (muted && !row.querySelector(".cn-muted-ico")) row.append(cnEl("i", "cn-muted-ico", CN_I.bellOff));
    if (!muted) { const i = row.querySelector(".cn-muted-ico"); if (i) i.remove(); }
  }
  cnDrawServers();
  cnFilter();
};
const cnDrawRailBase = srvDrawRail;
srvDrawRail = function () { cnDrawRailBase(); cnDrawServers(); };

// Right-click a chat or a server: mute or unmute it.
$("chatConvos").addEventListener("contextmenu", (e) => {
  const row = e.target.closest(".chat-row");
  if (!row || row.dataset.key === undefined) return;
  e.preventDefault();
  const key = row.dataset.key;
  const muted = chatIsMuted(key);
  const what = key.startsWith("srv:") ? "server" : "chat";
  srvPopMenu(row, [[muted ? `Unmute this ${what}` : `Mute this ${what}`, () => chatSetMuted(key, !muted)]]);
});

// ---- in a server: a way back to your chats, and the members list on the right

const cnDrawSideBase = srvDrawSide;
srvDrawSide = function () {
  cnDrawSideBase();
  const banner = $("srvSide").querySelector(".srv-banner");
  if (banner && !banner.querySelector(".cn-back")) banner.prepend(cnBtn("cn-back", CN_I.back + "<span>Chats</span>", "Back to your chats", () => srvGoHome()));
};

let cnMembersOpen = loadPref("chatMembers") !== false; // a normal chat window: shown unless you hid it
let cnMembersSmall = false; // a small chat window: hidden until you press the people button (it slides over the chat)
const cnSmall = () => $("chatPanel").classList.contains("cw-s");
function cnMembersShown() { return cnSmall() ? cnMembersSmall : cnMembersOpen; }
function cnDrawMembersState() {
  const shown = cnMembersShown();
  $("chatPanel").classList.toggle("members-off", !shown);
  $("chatPanel").classList.toggle("members-over", cnSmall() && shown);
  const b = $("cnMembersBtn");
  if (b) b.classList.toggle("on", shown);
}
new ResizeObserver(() => cnDrawMembersState()).observe($("chatPanel"));

// The top of the chat gets a bell (mute this chat) and, in a server, the people button.
const cnDrawRoomBase = drawRoom;
drawRoom = function () {
  cnDrawRoomBase();
  if (!sfxUser()) return;
  const tools = $("chatRoomTools");
  const key = srvOn() ? "srv:" + srvId : chatWith;
  const muted = chatIsMuted(key);
  const what = srvOn() ? "server" : "chat";
  let bell = $("cnBell");
  if (!bell) {
    bell = cnBtn("icon-button cn-bell", "", "", () => { const k = bell.dataset.key; chatSetMuted(k, !chatIsMuted(k)); });
    bell.id = "cnBell";
  }
  bell.dataset.key = key;
  bell.innerHTML = muted ? CN_I.bellOff : CN_I.bell;
  bell.classList.toggle("on", muted);
  bell.title = muted ? `Unmute this ${what}` : `Mute this ${what} (no sound or pop-ups, except when someone @mentions you)`;
  let people = $("cnMembersBtn");
  if (srvOn()) {
    if (!people) {
      people = cnBtn("icon-button cn-people", CN_I.people, "Show or hide the members", () => {
        if (cnSmall()) cnMembersSmall = !cnMembersSmall;
        else { cnMembersOpen = !cnMembersOpen; savePref("chatMembers", cnMembersOpen); }
        cnDrawMembersState();
      });
      people.id = "cnMembersBtn";
    }
  }
  const want = srvOn() ? [bell, people] : [bell];
  const first = tools.firstChild;
  for (const b of want) if (b.parentElement !== tools) tools.insertBefore(b, first);
  if (!srvOn() && people && people.parentElement) people.remove();
  cnDrawMembersState();
};
// A server's own menu (its name at the top) can mute it too.
const cnSrvMenuBase = srvMenu;
srvMenu = function (anchor) {
  const key = "srv:" + srvId;
  const muted = chatIsMuted(key);
  const base = srvPopMenu;
  srvPopMenu = (a, items) => { srvPopMenu = base; base(a, [[muted ? "Unmute server" : "Mute server", () => chatSetMuted(key, !muted)], ...items]); };
  try { cnSrvMenuBase(anchor); } finally { srvPopMenu = base; }
};

// ---- game server invites: a card with the address, Copy, and whether it's online

// The message itself stays plain text, so an older VaultHub or the phone app still shows something you can read:
// "🎮 Join my server: Lelon SMP · Minecraft 1.21.1 · name.gl.joinmc.link"
const CN_INVITE = /(?:^|\n)🎮 Join my server: (.{1,60}?) · (.{1,40}?) · ([^\s·]{3,120})\s*$/u;
function chatInviteOf(text) {
  const m = CN_INVITE.exec(text || "");
  if (!m) return null;
  return { name: m[1], game: m[2], address: m[3], rest: text.slice(0, m.index).trim() };
}
function chatInviteText(s) {
  const clean = (x) => String(x || "").replace(/[·\n]/g, " ").replace(/\s+/g, " ").trim();
  const game = s.game === "ark" ? "ARK" : `Minecraft${s.mc ? " " + s.mc : ""}`;
  return `🎮 Join my server: ${clean(s.name).slice(0, 60) || "My server"} · ${clean(game)} · ${s.address}`;
}

const cnPings = new Map(); // address -> {at, status} or a promise
function cnPing(address) {
  const hit = cnPings.get(address);
  if (hit && (hit instanceof Promise || Date.now() - hit.at < 30000)) return hit instanceof Promise ? hit : Promise.resolve(hit.status);
  const p = api("/api/sfx-chat-server-ping", { address }).then((res) => (res && res.ok ? res.status : null)).catch(() => null)
    .then((status) => { cnPings.set(address, { at: Date.now(), status }); return status; });
  cnPings.set(address, p);
  return p;
}

function chatInviteCard(inv) {
  const card = cnEl("div", "cn-invite");
  const ark = /^ark\b/i.test(inv.game);
  const top = cnEl("div", "cn-invite-top");
  top.append(cnEl("span", "cn-invite-ico", CN_I.game));
  const t = cnEl("div", "cn-invite-text");
  t.append(Object.assign(document.createElement("small"), { textContent: "Game server" }),
    Object.assign(document.createElement("b"), { textContent: inv.name }));
  const state = cnEl("span", "cn-invite-state");
  state.textContent = inv.game;
  t.append(state);
  top.append(t);
  const addr = cnEl("div", "cn-invite-addr");
  addr.append(Object.assign(document.createElement("code"), { textContent: inv.address, title: inv.address }));
  addr.append(cnBtn("cn-invite-copy", CN_I.copy + "<span>Copy</span>", "Copy the address", (e, b) => {
    navigator.clipboard.writeText(inv.address).then(() => {
      b.classList.add("done");
      b.querySelector("span").textContent = "Copied";
      setTimeout(() => { b.classList.remove("done"); b.querySelector("span").textContent = "Copy"; }, 1600);
    });
  }));
  const how = cnEl("small", "cn-invite-how");
  how.textContent = ark ? "In Steam: View > Game Servers > Favorites > Add, and paste the address." : "In Minecraft: Multiplayer > Add Server, and paste the address.";
  card.append(top, addr, how);
  if (ark) {
    card.append(cnBtn("cn-invite-steam", "Open Steam's server list", "", () => api("/api/gs-steam-join", {})));
  } else {
    state.classList.add("checking");
    cnPing(inv.address).then((st) => {
      state.classList.remove("checking");
      if (!st || st.unknown) return;
      state.classList.add(st.online ? "up" : "down");
      state.textContent = st.online ? `${inv.game} · Online · ${st.players} of ${st.max} playing` : `${inv.game} · Offline right now`;
    });
  }
  return card;
}

// The + menu in the message box: share one of your game servers.
$("chatPlus").addEventListener("click", () => {
  const pop = document.querySelector(".menu-pop");
  if (!pop || pop.querySelector(".cn-share")) return;
  const b = cnEl("button", "pop-item cn-share");
  b.type = "button";
  const i = cnEl("span", "pop-icon", CN_I.game);
  const t = cnEl("span", "pop-text");
  t.append(Object.assign(document.createElement("b"), { textContent: "Share a game server" }),
    Object.assign(document.createElement("small"), { textContent: "Friends get the address and see if it's on" }));
  b.append(i, t);
  b.addEventListener("click", (ev) => { ev.stopPropagation(); closePop(); cnPickServer(); });
  pop.prepend(b);
});

async function cnPickServer() {
  const pop = openPop($("chatPlus"), "menu-pop cn-pick");
  pop.append(cnEl("p", "cn-pick-note", "Loading your servers..."));
  const res = await api("/api/gs-list", {}).catch(() => ({ ok: false }));
  if (!pop.isConnected) return;
  const servers = (res && res.ok && res.servers) || [];
  const rows = servers.map((s) => {
    const ready = s.state === "running" && !!s.address;
    const b = cnEl("button", "pop-item");
    b.type = "button";
    b.disabled = !ready;
    const t = cnEl("span", "pop-text");
    t.append(Object.assign(document.createElement("b"), { textContent: s.name }),
      Object.assign(document.createElement("small"), { textContent: ready ? (s.game === "ark" ? "ARK" : "Minecraft " + (s.mc || "")) + " · " + s.address
        : s.state === "running" ? "Waiting for its free address" : "Start it on the Servers page to share it" }));
    b.append(cnEl("span", "pop-icon", CN_I.game), t);
    b.addEventListener("click", (ev) => { ev.stopPropagation(); closePop(); chatShareServer(s); });
    return b;
  });
  pop.replaceChildren(...(rows.length ? rows : [cnEl("p", "cn-pick-note", "You don't have any game servers yet. Make one on the Servers page.")]));
}

// Also used by the Servers page ("Share in chat"): put the invite above the message box, ready to send.
function chatShareServer(s) {
  if (!s || !s.address) return;
  shareToChat({ server: { name: s.name, game: s.game, mc: s.mc, address: s.address }, name: s.name + " (game server invite)" });
}
