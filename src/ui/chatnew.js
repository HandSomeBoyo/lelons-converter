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
      Object.assign(document.createElement("small"), { textContent: `From ${a.by || "a friend"}` }));
    b.append(t, Object.assign(document.createElement("i"), { className: "cn-new", textContent: "New" }));
    rows.push(b);
  }
  cnServers.replaceChildren(...rows);
  cnFilter();
  cnNewBadges();
}
// The lists are remade often, so only a number that wasn't there before pops in.
let cnBadges = new Set();
function cnNewBadges() {
  const now = new Set();
  for (const b of $("chatConvos").querySelectorAll(".chat-row .at, .cn-new")) {
    const row = b.closest(".chat-row");
    const id = (row.dataset.key || row.textContent) + "|" + b.textContent;
    now.add(id);
    if (!cnBadges.has(id)) b.classList.add("fresh");
  }
  cnBadges = now;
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
// Slid over the chat in a small window: a click next to it or Esc puts it away again.
function cnMembersAway() {
  cnGhostOut($("srvMembers"), "translateX(24px)");
  cnMembersSmall = false;
  cnDrawMembersState();
}
const cnMembersOver = () => $("chatPanel").classList.contains("members-over") && $("chatPanel").classList.contains("srv-on");
document.addEventListener("pointerdown", (e) => {
  if (cnMembersOver() && e.target.closest("#chatPanel") && !e.target.closest("#srvMembers, #cnMembersBtn")) cnMembersAway();
});
$("chatPanel").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && cnMembersOver()) { e.stopPropagation(); cnMembersAway(); }
}, true);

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
    bell = cnBtn("icon-button cn-bell", "", "", () => {
      const k = bell.dataset.key;
      chatSetMuted(k, !chatIsMuted(k));
      bell.classList.remove("rang");
      void bell.offsetWidth;
      bell.classList.add("rang");
    });
    bell.id = "cnBell";
  }
  bell.dataset.key = key;
  bell.innerHTML = muted ? CN_I.bellOff : CN_I.bell;
  bell.classList.toggle("on", muted);
  bell.title = muted ? `Unmute this ${what}` : `Mute this ${what} (no sound or notifications on this PC, except when someone @mentions you)`;
  let people = $("cnMembersBtn");
  if (srvOn()) {
    if (!people) {
      people = cnBtn("icon-button cn-people", CN_I.people, "Show or hide the members", () => {
        if (cnMembersShown()) cnGhostOut($("srvMembers"), "translateX(24px)");
        if (cnSmall()) cnMembersSmall = !cnMembersSmall;
        else { cnMembersOpen = !cnMembersOpen; savePref("chatMembers", cnMembersOpen); }
        cnGlide(cnDrawMembersState);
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
const CN_INVITE = /(?:^|\n)🎮 Join my server: (.{1,60}?) · (.{1,40}?) · ([\w.-]{3,110}(?::\d{1,5})?)\s*$/u;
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

// ---- smooth moves. Only position and see-through are animated (the graphics card does those), so nothing is
// laid out again while it moves: things are measured, changed at once, and then slid from where they were.

const cnStill = () => reduceMotion.matches || document.hidden || document.documentElement.classList.contains("no-gpu") || $("chatPanel").hidden;
const CN_EASE = "cubic-bezier(.22, 1, .36, 1)";

// What's on screen in the talk: the messages by id, plus the buttons at the top and the message box's send button.
function cnSpots(topBar) {
  const spots = new Map();
  const list = $("chatList");
  const view = list.getBoundingClientRect();
  if (view.height) {
    for (let el = list.lastElementChild; el; el = el.previousElementSibling) {
      const r = el.getBoundingClientRect();
      if (r.top > view.bottom) continue;
      if (r.bottom < view.top) break;
      if (el.dataset.id) spots.set("m" + el.dataset.id, [el, r]);
    }
  }
  if (topBar) for (const id of ["chatRoomTools", "chatClose", "chatSend"]) spots.set(id, [$(id), $(id).getBoundingClientRect()]);
  return spots;
}
// Your own messages hang on the right edge, everyone else's on the left.
const cnEdge = (el, r) => (el.classList.contains("mine") || !el.dataset.id ? r.right : r.left);
function cnSlide(before, topBar) {
  for (const [key, [el, now]] of cnSpots(topBar)) {
    const was = before.get(key);
    if (!was || el.classList.contains("new")) continue;
    const x = cnEdge(el, was[1]) - cnEdge(el, now), y = was[1].top - now.top;
    if (Math.abs(x) < 1 && Math.abs(y) < 1) continue;
    el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: 320, easing: CN_EASE });
  }
}
let cnGliding = false;
// Do something that changes the columns (members, a thread, search), and let the talk glide to its new width.
function cnGlide(change) {
  if (cnGliding || cnStill()) return change();
  cnGliding = true;
  const list = $("chatList");
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const before = cnSpots(true);
  try { change(); } finally { cnGliding = false; }
  if (atBottom) list.scrollTop = list.scrollHeight;
  cnSlide(before, true);
}

// Something that closes fades away as a copy, so the real one can go at once.
function cnGhostOut(el, move = "translateY(6px) scale(.97)") {
  if (!el || cnStill()) return;
  const r = el.getBoundingClientRect();
  if (!r.width) return;
  const ghost = el.cloneNode(true);
  const from = [el, ...el.querySelectorAll("*")], to = [ghost, ...ghost.querySelectorAll("*")];
  const look = getComputedStyle(el);
  from.forEach((x, i) => { if (x.scrollTop) to[i].dataset.top = x.scrollTop; });
  const css = { position: "fixed", left: r.left + "px", top: r.top + "px", right: "auto", bottom: "auto", width: r.width + "px", height: r.height + "px",
    margin: "0", boxSizing: "border-box", display: look.display, zIndex: "95", pointerEvents: "none", animation: "none", background: look.backgroundColor,
    borderRadius: look.borderRadius, padding: look.padding, overflow: "hidden", fontFamily: look.fontFamily, color: look.color };
  Object.assign(ghost.style, css);
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  for (const x of to) x.removeAttribute("id");
  document.body.append(ghost);
  for (const x of to) if (x.dataset.top) x.scrollTop = Number(x.dataset.top);
  const a = ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: move }], { duration: 170, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" });
  a.onfinish = a.oncancel = () => ghost.remove();
}

const cnShowPaneBase = showPane;
showPane = function () { if ($("chatPane").hidden) cnGlide(cnShowPaneBase); else cnShowPaneBase(); };
const cnClosePaneBase = closePane;
closePane = function () {
  if ($("chatPane").hidden) return cnClosePaneBase();
  cnGhostOut($("chatPane"), "translateX(24px)");
  cnGlide(cnClosePaneBase);
};
const cnClosePopBase = closePop;
closePop = function () { if (!$("chatPop").hidden) cnGhostOut($("chatPop")); cnClosePopBase(); };
const cnCloseMenuBase = srvCloseMenu;
srvCloseMenu = function () { if (srvMenuEl) cnGhostOut(srvMenuEl); cnCloseMenuBase(); };

// The bars above the message box (replying to, something to send): the talk moves up and down with them.
const cnReplyBarBase = drawReplyBar;
drawReplyBar = function () { if ($("chatReplying").hidden === !chatReplyTo) cnReplyBarBase(); else cnGlide(cnReplyBarBase); };
const cnAttachBase = drawAttach;
drawAttach = function () { if ($("chatAttach").hidden === !chatAttached) cnAttachBase(); else cnGlide(cnAttachBase); };

// Messages: opening another chat fades its messages in; in the same chat, the others glide to make room for a new
// one (or close the gap when one is deleted).
let cnTalk = null; // the chat whose messages are on screen
const cnDrawChatBase = drawChat;
drawChat = function (force) {
  if (cnStill()) { cnDrawChatBase(force); cnTalk = chatLoaded ? chatWith : null; return; }
  const same = cnTalk === chatWith;
  const before = same && !cnGliding ? cnSpots(false) : null;
  cnDrawChatBase(force);
  if (!chatLoaded) return;
  if (before) cnSlide(before, false);
  else if (!same) $("chatList").animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: CN_EASE });
  cnTalk = chatWith;
};

// The highlight in the lists slides from the chat (or channel) you were in to the one you picked.
const cnPicked = new Map(); // which list -> where its highlight is
function cnSlidePick(name, box, sel, off) {
  const row = box && box.querySelector(sel);
  if (!row || !row.offsetWidth) return cnPicked.delete(name);
  const id = row.dataset.key !== undefined ? row.dataset.key : row.dataset.ch;
  const r = row.getBoundingClientRect(), frame = box.getBoundingClientRect();
  const now = { id, y: r.top - frame.top + box.scrollTop, h: r.height, group: srvId };
  const was = cnPicked.get(name);
  if (was && was.id === id) { if (!was.busy) cnPicked.set(name, now); return; }
  cnPicked.set(name, now);
  if (!was || was.group !== now.group || cnStill()) return;
  for (const old of box.parentElement.querySelectorAll(":scope > .cn-glide")) old.remove();
  const holder = box.parentElement.getBoundingClientRect(), look = getComputedStyle(row);
  const g = cnEl("i", "cn-glide");
  Object.assign(g.style, { left: r.left - holder.left + "px", top: r.top - holder.top + "px", width: r.width + "px", height: r.height + "px",
    borderRadius: look.borderRadius, background: look.backgroundColor, boxShadow: look.boxShadow });
  box.before(g);
  box.classList.add(off);
  now.busy = true;
  const a = g.animate([{ transform: `translateY(${was.y - now.y}px)` }, { transform: "none" }], { duration: 300, easing: CN_EASE });
  a.onfinish = a.oncancel = () => {
    g.remove();
    now.busy = false;
    if (!box.parentElement || !box.parentElement.querySelector(":scope > .cn-glide")) box.classList.remove(off);
  };
}
const cnDrawConvosServers = drawConvos;
drawConvos = function () { cnDrawConvosServers(); cnNewBadges(); cnSlidePick("chats", $("chatConvos"), ".chat-row.active", "cn-gliding"); };
const cnDrawSideBack = srvDrawSide;
srvDrawSide = function () { cnDrawSideBack(); cnSlidePick("channels", $("srvSide").querySelector(".srv-chans"), ".srv-ch.on", "cn-gliding"); };
