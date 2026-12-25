// The Home page: the crew's YouTube channels, who's around, what's new, and your own stats.
// Uses $, api(), clock(), setDrag(), DRAG_HINT, linksIn() from app.js, showTab() from images.js,
// avatarEl(), sfxAgo(), sfxUser(), openLogin(), SFX_ICONS from sfx.js, openChat() from chat.js,
// openProfile() and CAT_NAMES from profile.js.

let homeData = null;
let homeTimer = null;
let homePlaying = null;
const homeAudio = new Audio();
homeAudio.addEventListener("ended", () => { homePlaying = null; drawHomeSounds(); });
registerPlayer(homeAudio, () => { homeAudio.pause(); homePlaying = null; drawHomeSounds(); });
for (const type of ["play", "pause"]) homeAudio.addEventListener(type, () => { if (homePlaying) drawHomeSounds(); });

// Play an upload from the Activity card (click again to pause).
function playHome(item) {
  if (homePlaying === item.id && homeAudio.src) {
    if (!homeAudio.paused) return homeAudio.pause();
  } else {
    homeAudio.src = item.url;
    homePlaying = item.id;
  }
  homeAudio.play().catch(() => {});
  drawHomeSounds();
}
const homeCards = new Map(); // video id -> {el, sig}
const homeEls = new Map(); // people, sounds, chat and recent files on Home -> {el, sig}

function homeVisible() { return !$("homeTab").hidden && !document.hidden; }

let homeRun = 0; // only the newest load keeps the polling going
async function loadHome() {
  clearTimeout(homeTimer);
  const mine = ++homeRun;
  try {
    const res = await api("/api/home", {});
    if (res.ok) {
      homeData = res;
      drawHome();
    }
  } catch (e) { /* the app is closing */ }
  if (mine !== homeRun) return;
  // Again soon while a channel is still loading the first time, else every half a minute.
  const waiting = homeData && homeData.channels.some((c) => c.loading);
  homeTimer = setTimeout(() => { if (homeVisible()) loadHome(); }, waiting ? 2500 : 30000);
}

// (4.0) The hello is right the moment Home opens (it said "Hey there." first, then changed once Home had loaded).
function hmDrawHello() { const el = $("homeHello"); if (el) el.textContent = homeGreeting(typeof sfxUser === "function" ? sfxUser() : null); }
function openHome() { hmDrawHello(); loadHome(); }
// Logged in or out (or the account changed): the crew part changes.
function homeAccountChanged(someoneElse) {
  if (someoneElse && homeVisible()) loadHome();
  else drawHome();
}
document.addEventListener("visibilitychange", () => { if (homeVisible()) loadHome(); });

// ---- numbers

function shortNumber(n) {
  if (n == null) return "–";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  return n.toLocaleString();
}

// A number whose digits roll to their new value, like a counter. New digits roll up from 0.
function rollNumber(el, value) {
  const text = value == null ? "–" : value.toLocaleString();
  if (el.dataset.value === text) return;
  el.dataset.value = text;
  el.setAttribute("aria-label", text);
  const chars = [...text];
  const old = [...el.children];
  setChildren(el, chars.map((c, i) => {
    if (!/\d/.test(c)) return Object.assign(document.createElement("span"), { className: "roll-sep", textContent: c });
    let cell = old[old.length - (chars.length - i)]; // the same place, counted from the right
    const fresh = !cell || cell.className !== "roll-digit";
    if (fresh) {
      cell = document.createElement("span");
      cell.className = "roll-digit";
      cell.innerHTML = "<span>" + [..."0123456789"].map((d) => `<i>${d}</i>`).join("") + "</span>";
    }
    const strip = cell.firstChild;
    const go = () => { strip.style.transform = `translateY(-${Number(c) * 10}%)`; };
    if (fresh) requestAnimationFrame(() => requestAnimationFrame(go));
    else go();
    return cell;
  }));
}

// (3.22) Numbers count up to their value the first time they show, and from the old value when it changes.
const hmShown = new Map(); // key -> the number shown last
function hmCount(el, key, n, fmt) {
  if (typeof n !== "number" || !isFinite(n)) return;
  const from = hmShown.has(key) ? hmShown.get(key) : 0;
  hmShown.set(key, n);
  if (from === n || !window.VHM) { el.textContent = fmt(n); return; }
  el.textContent = fmt(from);
  VHM.countUp(el, n, { from, fmt, dur: 900 });
}
// Every <b data-n> in a box (made by the widgets in homewidgets.js) counts up. Call once it's on the page.
function hmCountIn(box, prefix) {
  box.querySelectorAll("b[data-n]").forEach((b) => {
    const label = (b.nextElementSibling && b.nextElementSibling.textContent) || "";
    hmCount(b, prefix + ":" + label, Number(b.dataset.n), (v) => shortNumber(Math.round(v)));
  });
}
// (3.22) The date above the hello.
function hmDrawDate() {
  const el = $("hmDate");
  if (el) el.textContent = new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
}
hmDrawDate();
hmDrawHello();

// ---- drawing

function drawHome() {
  const d = homeData;
  if (!d) return;
  if (homeEls.size > 200) homeEls.clear();
  const user = sfxUser();
  $("homeHello").textContent = homeGreeting(user);
  hmDrawDate();
  drawChannels();
  drawUploads();
  drawCrew();
  drawHomeSounds();
  drawHomeChat();
  drawStats();
  drawRecent();
  if (typeof hwDrawAll === "function") hwDrawAll(); // the other widgets (homewidgets.js)
}

// (3.0) A hello that fits the time of day.
function homeGreeting(user) {
  const h = new Date().getHours();
  const hello = h >= 5 && h < 12 ? "Good morning" : h >= 12 && h < 18 ? "Good afternoon" : h >= 18 && h < 23 ? "Good evening" : "Up late";
  return user ? `${hello}, ${user.username}.` : `${hello}.`;
}
// (3.0) Widgets with nothing in them hide until there's something (homewidgets.js).
const homeBlank = (id, blank) => { if (typeof hwMarkBlank === "function") hwMarkBlank(id, blank); };
// (3.25) Is anyone here besides you?
const homeOthersOnline = (online) => {
  const people = online.people || [], me = ((sfxUser() || {}).username || "").toLowerCase();
  return people.some((p) => p.username.toLowerCase() !== me) || (online.online || 0) > people.length;
};
// The newest uploads shown in their own row, so Activity doesn't show them a second time.
let homeUploadIds = new Set();
const homeUploadsOn = () => typeof hwLayout !== "function" || hwLayout().items.some((it) => it.id === "uploads");

function drawChannels() {
  const d = homeData;
  const known = d.channels.filter((c) => c.info && c.info.subscribers != null);
  const total = known.reduce((sum, c) => sum + c.info.subscribers, 0);
  rollNumber($("homeTotal"), known.length ? total : null);
  $("homeTotal").classList.toggle("waiting", !known.length); // a quiet grey dash until there's a number
  $("homeTotalNote").textContent = !d.channels.length ? "No channels picked yet."
    : d.channels.every((c) => c.loading) ? "Looking at the channels..."
    : !known.length && !d.channels.some((c) => c.loading) ? "Couldn't get the numbers right now."
    : `subscribers across ${d.channels.length === 1 ? "1 channel" : d.channels.length + " channels"}`;
  // (3.12.1) every channel failed: no grey dash, the line above says so
  $("homeTotal").hidden = !known.length && d.channels.length > 0 && !d.channels.some((c) => c.loading);
  $("homeEditChannels").hidden = !d.canEditChannels;

  const list = $("homeChannels");
  const shown = new Set();
  d.channels.forEach((c, i) => {
    shown.add(c.url);
    let card = list.querySelector(`[data-url="${CSS.escape(c.url)}"]`);
    if (!card) {
      card = document.createElement("button");
      card.type = "button";
      card.className = "channel-card";
      card.dataset.url = c.url;
      card.innerHTML = `<span class="channel-face"></span><span class="channel-name"><b></b><small></small></span>
        <span class="channel-subs"><span class="roll"></span><small>subscribers</small></span>`;
      card.addEventListener("click", () => api("/api/open-youtube", { url: c.url }));
      card.style.animationDelay = i * 60 + "ms";
    }
    list.append(card); // keeps the order
    const info = c.info || {};
    const handle = (c.url.match(/\/(@[^/]+)$/) || [])[1] || "";
    card.title = "Open the channel on YouTube";
    card.classList.toggle("loading", !!c.loading);
    card.classList.toggle("failed", !c.info && !!c.error && !c.loading);
    const face = card.querySelector(".channel-face");
    if (face.dataset.src !== (info.avatar || "") || !face.firstChild) {
      face.dataset.src = info.avatar || "";
      face.replaceChildren(avatarEl(info.avatar || "", (info.name || handle.slice(1) || "?"), "big"));
    }
    card.querySelector(".channel-name b").textContent = info.name || handle || c.url;
    card.querySelector(".channel-name small").textContent = c.loading ? "Loading..."
      : !c.info && c.error ? "Couldn't load it right now" : (info.handle || handle);
    rollNumber(card.querySelector(".roll"), info.subscribers == null ? null : info.subscribers);
  });
  [...list.children].forEach((card) => { if (!shown.has(card.dataset.url)) card.remove(); });
}

// "New" on an upload from the last 7 days that you haven't watched in VaultHub yet.
const HOME_NEW_DAYS = 7;
const homeWatched = () => { const v = loadPref("homeWatched"); return Array.isArray(v) ? v : []; };
const homeUploadNew = (u) => !!u.when && Date.now() / 1000 - u.when < HOME_NEW_DAYS * 86400 && !homeWatched().includes(u.id);
function homeMarkWatched(id) {
  const seen = homeWatched();
  if (seen.includes(id)) return;
  savePref("homeWatched", [id, ...seen].slice(0, 200));
  if (homeData) drawUploads();
}

function drawUploads() {
  const d = homeData;
  const all = [];
  for (const c of d.channels) {
    for (const [i, u] of ((c.info && c.info.uploads) || []).entries()) {
      all.push({ ...u, channel: c.info.name, avatar: c.info.avatar, newest: i === 0 });
    }
  }
  // Newest first. Dates on the older uploads are rough, so each channel's newest wins a tie.
  all.sort((a, b) => (b.when || 0) - (a.when || 0) || b.newest - a.newest);
  const top = all.slice(0, 3);
  homeUploadIds = new Set(top.map((u) => u.id));
  homeBlank("uploads", !top.length);
  const box = $("homeUploads");
  // Cards that didn't change are kept, so they don't fade in again every half a minute.
  setChildren(box, top.map((u, i) => keptNode(homeCards, u.id, JSON.stringify([u, i === 0, homeUploadNew(u)]), () => {
    const el = document.createElement("div");
    el.className = "upload-card" + (i === 0 ? " newest" : "");
    el.innerHTML = `<div class="upload-thumb" role="button" tabindex="0"><img alt="" loading="lazy"><span class="upload-new">New</span><span class="upload-length"></span>
      <button type="button" class="outline-button upload-convert">Convert</button></div>
      <div class="upload-body"><b class="upload-title"></b><span class="upload-meta"></span></div>`;
    el.querySelector(".upload-new").hidden = !homeUploadNew(u);
    el.querySelector("img").src = u.thumbnail;
    el.querySelector(".upload-length").textContent = u.seconds ? clock(u.seconds, false) : "";
    el.querySelector(".upload-length").hidden = !u.seconds;
    el.querySelector(".upload-title").textContent = el.querySelector(".upload-title").title = u.title;
    const views = u.views == null ? "" : `${u.views.toLocaleString()} ${u.views === 1 ? "view" : "views"}`;
    const likes = u.likes ? `${shortNumber(u.likes)} likes` : "";
    el.querySelector(".upload-meta").textContent = [u.channel, views, likes, u.when ? sfxAgo(u.when * 1000) : ""].filter(Boolean).join(" · ");
    const watch = () => openWatch(u.url, { title: u.title, sub: el.querySelector(".upload-meta").textContent });
    const thumb = el.querySelector(".upload-thumb");
    thumb.onclick = watch;
    thumb.onkeydown = (e) => { if (e.target === thumb && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); watch(); } };
    thumb.title = "Watch it";
    thumb.setAttribute("aria-label", "Watch " + u.title);
    el.querySelector(".upload-convert").onclick = (e) => { e.stopPropagation(); homeConvert(u.url, false); };
    return el;
  })));
  forgetNodes(homeCards, top.map((u) => u.id));
}

function drawCrew() {
  const d = homeData;
  if (typeof hwApply === "function") hwApply(); // which widgets show (homewidgets.js): some need you logged in
  if (!d.loggedIn) return;
  const online = d.online || { online: 0, people: [] };
  const people = online.people || [];
  const others = Math.max(0, (online.online || 0) - people.length);
  homeBlank("online", !homeOthersOnline(online)); // only you here: no box
  $("homeOnlineCount").textContent = online.online ? `${online.online} online` : "Nobody online";
  setChildren($("homeOnline"), people.map((p) => keptNode(homeEls, "p" + p.username, JSON.stringify(p), () => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "home-person";
    b.title = "See " + p.username + "'s profile";
    b.append(avatarEl(p.avatarUrl, p.username, "big"), Object.assign(document.createElement("span"), { textContent: p.username }));
    b.onclick = () => openProfile(p.username);
    return b;
  })));
  $("homeOnlineMore").hidden = !others;
  $("homeOnlineMore").textContent = others === 1 ? "+ 1 person not logged in" : `+ ${others} people not logged in`;
}

// The crew's activity: new sounds (with a play button), new people, new videos and channels
// passing a round number. Newest first.
let homeActivityAll = false;
function activityItems() {
  const d = homeData;
  const items = (d.activity || []).map((a) => ({ ...a, when: Date.parse(a.at) }));
  const weekAgo = Date.now() - 7 * 86400000;
  for (const c of d.channels) {
    const info = c.info;
    for (const v of ((info && info.videos) || info && info.uploads || []).slice(0, 3)) {
      if (homeUploadIds.has(v.id) && homeUploadsOn()) continue; // already in Our channels
      if (v.when && v.when * 1000 > weekAgo) {
        items.push({ kind: "video", when: v.when * 1000, id: v.id, title: v.title, url: v.url, thumbnail: v.thumbnail,
          channel: info.name, avatarUrl: info.avatar });
      }
    }
  }
  const channelOf = (url) => (d.channels.find((c) => c.url === url) || {}).info || {};
  for (const item of items) {
    if (item.kind === "milestone") {
      const info = channelOf(item.channel);
      item.name = info.name || item.channel.split("/").pop();
      item.avatarUrl = info.avatar || "";
    }
  }
  return items.sort((a, b) => b.when - a.when);
}

function activityRow(item) {
  const row = document.createElement("div");
  row.className = "activity " + item.kind;
  const text = document.createElement("div");
  text.className = "activity-text";
  const line = document.createElement("p");
  const b = (t) => Object.assign(document.createElement("b"), { textContent: t });
  const meta = document.createElement("small");
  let face;
  if (item.kind === "upload") {
    face = avatarEl(item.avatarUrl, item.username);
    line.append(b(item.username || "Someone"), " uploaded ", b(item.name));
    meta.textContent = `${CAT_NAMES[item.category] || "SFX"} · ${clock(item.seconds, false)} · ${sfxAgo(item.at)}`;
    setDrag(row, { kind: "sound", url: item.url, name: item.name });
    row.title = DRAG_HINT;
  } else if (item.kind === "joined") {
    face = avatarEl(item.avatarUrl, item.username);
    line.append(b(item.username), " joined the crew 👋");
    meta.textContent = sfxAgo(item.at);
  } else if (item.kind === "milestone") {
    face = avatarEl(item.avatarUrl, item.name);
    line.append(b(item.name), " passed ", b(Number(item.subs).toLocaleString()), " subscribers 🎉");
    meta.textContent = sfxAgo(item.at);
  } else {
    face = avatarEl(item.avatarUrl, item.channel);
    line.append(b(item.channel), " posted ", b(item.title));
    meta.textContent = sfxAgo(item.when);
  }
  if (item.kind === "joined" || item.kind === "upload") {
    face.classList.add("clickable");
    face.title = "See " + item.username + "'s profile";
    face.onclick = () => openProfile(item.username);
  }
  text.append(line, meta);
  row.append(face, text);
  if (item.kind === "upload") {
    const play = document.createElement("button");
    play.type = "button";
    play.className = "play";
    const playing = homePlaying === item.id && !homeAudio.paused;
    play.innerHTML = playing ? SFX_ICONS.pause : SFX_ICONS.play;
    play.title = playing ? "Pause" : "Play";
    play.onclick = () => playHome(item);
    row.classList.toggle("playing", homePlaying === item.id);
    row.append(play);
  } else if (item.kind === "video") {
    const thumb = document.createElement("button");
    thumb.type = "button";
    thumb.className = "activity-thumb";
    thumb.title = "Watch it";
    thumb.append(Object.assign(document.createElement("img"), { src: item.thumbnail, alt: "", loading: "lazy" }));
    thumb.onclick = () => openWatch(item.url, { title: item.title, sub: item.channel });
    row.append(thumb);
  }
  return row;
}

function drawHomeSounds() {
  const d = homeData;
  if (!d || !d.loggedIn) return;
  const items = activityItems();
  const shown = homeActivityAll ? items.slice(0, 25) : items.slice(0, 6);
  $("homeSoundsEmpty").hidden = items.length > 0;
  homeBlank("activity", !items.length);
  $("homeActivityMore").hidden = items.length <= 6;
  $("homeActivityMore").textContent = homeActivityAll ? "Show less" : "Show more";
  setChildren($("homeSounds"), shown.map((item) => {
    const key = "a" + item.kind + (item.id || item.username || item.channel) + (item.subs || "");
    return keptNode(homeEls, key, JSON.stringify([item, item.kind === "upload" && homePlaying === item.id, item.kind === "upload" && homePlaying === item.id && homeAudio.paused, sfxAgo(item.when)]),
      () => activityRow(item));
  }));
}
$("homeActivityMore").addEventListener("click", () => { homeActivityAll = !homeActivityAll; drawHomeSounds(); });

function drawHomeChat() {
  const d = homeData;
  if (!d || !d.loggedIn) return;
  $("homeChatEmpty").hidden = d.chat.length > 0;
  homeBlank("chat", !d.chat.length);
  setChildren($("homeChat"), d.chat.map((m) => keptNode(homeEls, "m" + m.id, JSON.stringify(m), () => {
    const row = document.createElement("div");
    row.className = "home-chat-msg";
    const text = document.createElement("div");
    const who = Object.assign(document.createElement("b"), { textContent: m.username });
    const what = m.message || (m.sound_name ? "shared " + m.sound_name : m.file_name ? "shared a clip" : "");
    text.append(who, Object.assign(document.createElement("span"), { textContent: what }));
    row.append(avatarEl(m.avatarUrl, m.username, "tiny"), text,
      Object.assign(document.createElement("small"), { textContent: sfxAgo(m.created_at) }));
    return row;
  })));
}

let homeStatsDrawn = "";
function drawStats() {
  const s = homeData.stats;
  homeBlank("stats", !s.files);
  if (JSON.stringify(s) === homeStatsDrawn) return;
  homeStatsDrawn = JSON.stringify(s);
  const minutes = Math.round(s.seconds / 60);
  const hours = minutes >= 600;
  const whole = (n) => Math.round(n).toLocaleString();
  // [number to count up to (or null), how it's written, the line under it]
  const boxes = [
    [s.files, whole, s.files === 1 ? "file converted" : "files converted"],
    [hours ? Math.round(minutes / 60) : minutes, (n) => whole(n) + (hours ? " h" : " min"), "of sound and video"],
    [null, () => s.top ? s.top.toUpperCase() : "–", s.top ? `your favorite (${s.topCount}×)` : "your favorite format"],
  ];
  const nums = [];
  setChildren($("homeStats"), boxes.map(([n, fmt, label], i) => {
    const box = document.createElement("div");
    const b = Object.assign(document.createElement("b"), { textContent: fmt(n) });
    if (n != null) nums.push([b, "stats" + i + (hours ? "h" : ""), n, fmt]);
    box.append(b, Object.assign(document.createElement("span"), { textContent: label }));
    return box;
  }));
  nums.forEach(([b, key, n, fmt]) => hmCount(b, key, n, fmt));
}

function drawRecent() {
  const items = homeData.recent;
  $("homeRecentEmpty").hidden = items.length > 0;
  homeBlank("recent", !items.length);
  setChildren($("homeRecent"), items.map((item) => keptNode(homeEls, "r" + item.id, JSON.stringify(item), () => {
    const row = document.createElement("div");
    row.className = "home-file";
    setDrag(row, { kind: "history", id: item.id });
    row.title = DRAG_HINT;
    const thumb = document.createElement("div");
    thumb.className = "home-file-thumb";
    if (item.thumbnail) thumb.style.backgroundImage = `url("${item.thumbnail}")`;
    const info = document.createElement("div");
    info.className = "info";
    info.append(Object.assign(document.createElement("b"), { textContent: item.title || item.url }),
      Object.assign(document.createElement("span"), {
        textContent: [(item.format || "").toUpperCase(), item.trimLabel, whenText(item.date)].filter(Boolean).join(" · "),
      }));
    const folder = document.createElement("button");
    folder.type = "button";
    folder.className = "icon-button";
    folder.title = "Show in folder";
    folder.innerHTML = ICONS.folder;
    folder.onclick = () => api("/api/history-show", { id: item.id });
    row.append(thumb, info, folder);
    return row;
  })));
}

// ---- the quick paste box: one link converts right away, several open in the Video tab to pick from

function homeConvert(text, fromBox = true) {
  text = text.trim();
  if (!text) return;
  showTab("video");
  const box = $("url");
  box.value = text;
  if (linksIn(text).length > 1 || !fromBox) {
    box.dispatchEvent(new Event("input"));  // shows the preview (or the list) to check first
    box.focus();
  } else {
    $("form").requestSubmit();
  }
  VHDunes.gust();
  if (fromBox) $("homeUrl").value = "";
}

$("homeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("homeUrl").value.trim() || homeOfferUse();
  if (!text || homeIsLink(text)) return homeConvert(text);
  openQuick(text); // not a link: look for it in your docs, boards, sounds, games and pages
  $("homeUrl").value = "";
  homeGoLabel();
});
const homeIsLink = (text) => typeof qkLinks !== "function" || qkLinks(text).length > 0;
function homeGoLabel() {
  const text = $("homeUrl").value.trim();
  $("homeGoText").textContent = text && !homeIsLink(text) ? "Search" : "Convert";
}
$("homeUrl").addEventListener("input", homeGoLabel);

// A video link you just copied is offered in the empty box, so Convert is one click. "No thanks"
// here counts on the Convert page too, and the other way around.
let homeOffer = "";
function homeOfferHide(no) {
  if (no && homeOffer) offerSeen.add(homeOffer);
  homeOffer = "";
  $("homeOffer").hidden = true;
  $("homeForm").classList.remove("offering");
}
function homeOfferUse() {
  const links = copiedLinks(homeOffer);
  homeOfferHide(true);
  return links.join(" ");
}
async function homeCheckCopied() {
  const box = $("homeUrl");
  const busy = () => $("homeTab").hidden || document.hidden || box.value.trim() || document.activeElement === box || !box.offsetHeight;
  if (busy()) return;
  const text = (await clipboardText(false)).trim();
  const links = copiedLinks(text);
  if (text === homeOffer && homeOffer) return;
  if (!links.length || offerSeen.has(text) || links.every((l) => offerSeen.has(l))) return homeOfferHide();
  if (busy()) return;
  homeOffer = text;
  $("homeOfferTitle").textContent = links.length > 1 ? `${links.length} links` : links[0].replace(/^https?:\/\/(www\.)?/i, "");
  setThumb($("homeOfferThumb"), "", "mp4");
  $("homeOffer").hidden = false;
  $("homeForm").classList.add("offering");
  if (links.length > 1) return;
  const res = await api("/api/info", { url: links[0] }).catch(() => null);
  if (homeOffer !== text || !res || !res.ok) return;
  if (res.preview.title) $("homeOfferTitle").textContent = res.preview.title;
  setThumb($("homeOfferThumb"), res.preview.thumbnail, "mp4");
}
$("homeOfferNo").addEventListener("click", () => homeOfferHide(true));
$("homeUrl").addEventListener("focus", () => homeOfferHide());
window.addEventListener("focus", () => setTimeout(homeCheckCopied, 150));
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(homeCheckCopied, 150); });
$("homeUrl").addEventListener("paste", (e) => {
  const text = (e.clipboardData || window.clipboardData).getData("text");
  if (linksIn(text).length < 2) return;
  e.preventDefault();
  $("homeUrl").value = text.trim().split(/\s+/).join(" ");
});

$("homeLogin").addEventListener("click", () => openLogin("login"));
$("homeSignup").addEventListener("click", () => openLogin("signup"));
$("homeOpenChat").addEventListener("click", () => openChat(""));
$("homeAllSounds").addEventListener("click", () => showTab("sfx"));
$("homeAllHistory").addEventListener("click", () => showTab("history"));

// ---- the owner picks the channels

$("homeEditChannels").addEventListener("click", () => {
  $("channelsText").value = (homeData ? homeData.channelLinks : []).join("\n");
  $("channelsNote").textContent = "";
  $("channelsModal").hidden = false;
  $("channelsText").focus();
});
function closeChannels() { $("channelsModal").hidden = true; }
$("channelsCancel").addEventListener("click", closeChannels);
$("channelsModal").addEventListener("click", (e) => { if (e.target === $("channelsModal")) closeChannels(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("channelsModal").hidden) closeChannels(); });
$("channelsSave").addEventListener("click", async () => {
  const channels = $("channelsText").value.split(/[\s,]+/).filter(Boolean);
  $("channelsSave").disabled = true;
  const res = await api("/api/home-channels", { channels }).catch(() => ({ ok: false, error: "That didn't work. Try again." }));
  $("channelsSave").disabled = false;
  if (!res.ok) return void ($("channelsNote").textContent = res.error);
  homeData = res;
  drawHome();
  closeChannels();
  loadHome();
});
// Instant start: Home as it was last time, until the fresh numbers come in.
if (pageCache.home && pageCache.home.channels && (!pageCache.home.loggedIn || sfxUser())) {
  homeData = pageCache.home;
  drawHome();
}
if (!$("homeTab").hidden) loadHome();
