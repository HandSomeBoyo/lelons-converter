// The Games tab: Steam games friends post to maybe record for YouTube, with Steam's picture,
// price and description. Everyone logged in sees the same list (lelons_games in sfx/setup.sql).
// Uses $, api() from app.js, sfxUser()/avatarEl()/sfxAgo()/openLogin()/loadAccount() from sfx.js.

const GM_STATUS = [
  { key: "", name: "All" }, { key: "idea", name: "Ideas" }, { key: "recording", name: "Recording" }, { key: "done", name: "Done" },
];
const GM_STATUS_ONE = { idea: "Idea", recording: "Recording", done: "Done" };
const GM_CHIPS = [
  { key: "free", name: "Free", test: (g) => g.info.free },
  { key: "sale", name: "On sale", test: (g) => g.info.price && g.info.price.discount > 0 },
  { key: "coop", name: "Co-op", test: (g) => (g.info.players || []).some((p) => /co-op|multi/i.test(p)) },
  { key: "wanted", name: "I want these", test: (g) => g.voted },
];
const gmSvg = (d, fill) => `<svg viewBox="0 0 24 24" fill="${fill ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const GM_ICONS = {
  thumb: gmSvg('<path d="M7 11v9H4.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM7 11l4-7.5a2 2 0 0 1 2.6 2.2L13 10h5.6a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.3 20H7"/>'),
  thumbOn: gmSvg('<path d="M7 11v9H4.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM7 11l4-7.5a2 2 0 0 1 2.6 2.2L13 10h5.6a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.3 20H7z"/>', true),
  chat: gmSvg('<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>'),
  close: gmSvg('<path d="M6 6l12 12M18 6L6 18"/>'),
  steam: gmSvg('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
  play: gmSvg('<path d="M8 5.5v13l11-6.5z"/>', true),
  trash: gmSvg('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>'),
  refresh: gmSvg('<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>'),
  pencil: gmSvg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  yt: '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="4" fill="currentColor"/><path d="M10 9v6l5-3z" fill="var(--yt-play, #fff)"/></svg>',
  people: gmSvg('<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.5c2.4.2 4 1.7 4.5 4.5"/>'),
};

let gmGames = [], gmStatus = "", gmChips = new Set(), gmQuery = "", gmOpen = null, gmLoading = false, gmTimer = 0, gmUserId = null, gmShot = 0, gmSig = "";
const gmEl = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
const gmButton = (cls, html, text, onclick) => {
  const b = gmEl("button", cls);
  b.type = "button";
  if (html) b.innerHTML = html;
  if (text) b.append(text);
  if (onclick) b.addEventListener("click", onclick);
  return b;
};
const gmAgo = (secs) => sfxAgo(secs * 1000);
const gmCents = (g) => (g.info.free ? 0 : g.info.price ? g.info.price.cents : Infinity);
const gmReviewKind = (r) => (!r ? "" : r.percent >= 70 ? "good" : r.percent >= 40 ? "mixed" : "bad");
const gmLoggedIn = () => typeof sfxUser === "function" && !!sfxUser();

// (3.22.0) A detail window grows out of the card that opened it (like macOS), instead of rising from the bottom.
// Used by Games and Clips. Only transform and opacity; nothing when the app is in the calm look.
function recOpenFrom(dialog, from) {
  if (dialog) { RecMo.stopClose(dialog); dialog.style.animation = ""; }
  if (!dialog || !from || !from.isConnected || !window.VHM || VHM.calm()) return;
  const a = from.getBoundingClientRect(), b = dialog.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const s = Math.min(1, Math.max(.2, a.width / b.width));
  dialog.classList.add("rec-from-card");
  const anim = dialog.animate([
    { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${s})`, opacity: 0 },
    { opacity: 1, offset: .3 },
    { transform: "none", opacity: 1 },
  ], { duration: 540, easing: VHM.SHEET });
  dialog._recOpen = anim;
  // (4.0) A popup's own CSS opening (.modal > .dialog) is held off while it grows out of the card. Taking the class
  // away would start that opening again from the beginning, so the game looked like it opened twice: keep it off.
  const end = () => {
    if (dialog.matches(".modal > .dialog")) dialog.style.animation = "none";
    dialog.classList.remove("rec-from-card");
    if (dialog._recOpen === anim) dialog._recOpen = null;
  };
  anim.onfinish = end;
  anim.oncancel = end;
}

// A short note at the bottom of the window, instead of a Windows pop-up box (POVs uses it too).
function recToast(text) {
  let t = $("recToast");
  if (!t) document.body.append(t = gmEl("div", "rec-toast"));
  t.id = "recToast";
  t.textContent = text || "That didn't work. Try again.";
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 4200);
}

// Deleting asks with a second click on the same button (it turns red and says so), not a pop-up box.
function recSure(button, label, go) {
  const text = [...button.childNodes].reverse().find((n) => n.nodeType === 3 && n.textContent.trim());
  const back = () => {
    clearTimeout(button._sure);
    delete button.dataset.sure;
    button.classList.remove("sure");
    button.title = button._title || "";
    if (text && button._text != null) text.textContent = button._text;
  };
  if (button.dataset.sure) { back(); return go(); }
  button.dataset.sure = "1";
  button.classList.add("sure");
  button._title = button.title;
  button.title = label;
  if (text) { button._text = text.textContent; text.textContent = label; }
  button._sure = setTimeout(back, 3500);
}

// ---- loading

async function loadGames(quiet) {
  if (gmLoading) return;
  gmLoading = true;
  const res = await api("/api/games-list", {}).catch(() => ({ ok: false, error: "Couldn't load the games." }));
  gmLoading = false;
  if (!res.ok) {
    if (typeof sfxLoggedOut === "function" && sfxLoggedOut(res)) return renderGamesPage();
    if (!quiet) { $("gmStatus").textContent = res.error; $("gmStatus").hidden = false; }
    return;
  }
  $("gmStatus").hidden = true;
  // A look every 30 seconds usually finds nothing new: then the cards stay as they are (no flicker, and the
  // pictures and where your mouse is aren't drawn again).
  const sig = JSON.stringify(res.games);
  if (quiet && sig === gmSig) return;
  gmSig = sig;
  gmGames = res.games;
  if (!$("gamesTab").hidden) gmSeeSales();
  renderGamesPage();
  if (gmOpen) {
    const fresh = gmGames.find((g) => g.id === gmOpen.id);
    // (not while you're writing in it: the box was made again and what you'd typed was gone)
    if (fresh) { gmOpen = fresh; const side = $("gmSide"); if (!side || !side.contains(document.activeElement)) drawGameSide(); } else closeGame();
  }
}

// Others post and vote too: look again every 30 seconds while the tab is open.
function gmPoll() {
  clearTimeout(gmTimer);
  gmTimer = setTimeout(async () => {
    if ($("gamesTab").hidden || !gmLoggedIn()) return;
    if (!document.hidden && document.activeElement !== $("gmLink")) await loadGames(true);
    gmPoll();
  }, 30000);
}

function renderGamesPage() {
  const loggedIn = gmLoggedIn();
  $("gmOut").hidden = loggedIn;
  $("gmMain").hidden = !loggedIn;
  if (loggedIn) renderGames();
}

// ---- the list

function renderGamePills() {
  // (3.25) The buttons stay the same ones, so the pill slides and the ticks pop instead of everything being drawn again.
  const count = (s) => String(s.key ? gmGames.filter((g) => g.status === s.key).length : gmGames.length);
  const pill = (s) => {
    const b = gmButton("gm-pill" + (gmStatus === s.key ? " active" : "") + (s.key ? " " + s.key : ""), "", "", () => { gmStatus = s.key; renderGames(); });
    if (s.key) b.append(gmEl("i", "gm-dot"));
    b.append(gmEl("span", "", s.name), gmEl("small", "", count(s)));
    return b;
  };
  const pills = $("gmPills");
  if (!pills.querySelector("button")) pills.append(...GM_STATUS.map(pill));
  pills.querySelectorAll("button").forEach((b, i) => {
    b.classList.toggle("active", gmStatus === GM_STATUS[i].key);
    RecMo.text(b.querySelector("small"), count(GM_STATUS[i]));
  });
  RecMo.pill(pills);
  // The filters sit in one small Filter menu (they were four pills always on screen).
  if (!$("gmChips").children.length) $("gmChips").append(...GM_CHIPS.map((c) => {
    const b = gmButton("gm-filter-row" + (gmChips.has(c.key) ? " on" : ""), '<i class="gm-check"></i>', c.name, () => {
      if (gmChips.has(c.key)) gmChips.delete(c.key); else gmChips.add(c.key);
      renderGames();
    });
    b.setAttribute("role", "menuitemcheckbox");
    return b;
  }));
  [...$("gmChips").children].forEach((b, i) => {
    const on = gmChips.has(GM_CHIPS[i].key);
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  });
  $("gmFilterBtn").classList.toggle("on", gmChips.size > 0);
  $("gmFilterCount").hidden = !gmChips.size;
  $("gmFilterCount").textContent = gmChips.size;
}

function gmPrice(info, big) {
  const box = gmEl("div", "gm-price" + (big ? " big" : ""));
  if (info.free) { box.append(gmEl("strong", "free", "Free")); return box; }
  const p = info.price;
  if (!p) { box.append(gmEl("strong", "none", info.soon ? "Coming soon" : "No price")); return box; }
  if (p.discount) box.append(gmEl("span", "gm-off", "-" + p.discount + "%"));
  const col = gmEl("span", "gm-amounts");
  if (p.was) col.append(gmEl("s", "", p.was));
  col.append(gmEl("strong", p.discount ? "sale" : "", p.text));
  box.append(col);
  return box;
}

function gmReviews(r, short) {
  const el = gmEl("span", "gm-reviews " + gmReviewKind(r), short ? `${r.percent}% liked it` : r.text);
  el.title = `${r.percent}% of ${r.total.toLocaleString()} reviews are positive`;
  return el;
}

function gmVoteButton(game, big) {
  const b = gmButton("gm-vote" + (game.voted ? " on" : "") + (big ? " big" : ""), game.voted ? GM_ICONS.thumbOn : GM_ICONS.thumb, "", (e) => {
    e.stopPropagation();
    gmVote(game);
  });
  b.title = game.voted ? "You want to record this (click to take it back)" : "I want to record this";
  if (big) b.append(game.voted ? "You want to record this" : "I want to record this");
  b.append(gmEl("b", "", String(game.voters.length)));
  return b;
}

function gameCard(game) {
  const { info } = game;
  const card = gmEl("article", "gm-card " + game.status);
  card.tabIndex = 0;
  card.dataset.id = game.id;
  const pic = gmEl("div", "gm-pic");
  const img = gmEl("img");
  img.alt = "";
  img.loading = "lazy";
  img.className = "fade-pic";
  img.addEventListener("load", () => img.classList.add("in"));
  img.src = info.header;
  if (img.complete && img.naturalWidth) img.classList.add("in");
  img.addEventListener("error", () => { img.remove(); pic.classList.add("none"); pic.prepend(gmEl("span", "", info.name)); }); // (keeps the tags on the picture)
  pic.append(img);
  if (game.status !== "idea") {
    const tag = gmEl("span", "gm-tag " + game.status);
    tag.append(gmEl("i", "gm-dot"), GM_STATUS_ONE[game.status]);
    pic.append(tag);
  }
  // (3.25) the sale shows once, by the price (it was on the picture too)
  let ytPill = null;
  if (game.youtube && game.youtube.count) {
    const yt = gmEl("span", "gm-yt-pill " + gmYtKind(game.youtube));
    yt.innerHTML = GM_ICONS.yt;
    yt.append(gmViews(game.youtube.middle) + " views");
    yt.title = `YouTube videos about it usually get ${gmViews(game.youtube.middle)} views`;
    ytPill = yt;
  }
  if (gmNewSale(game)) pic.append(gmEl("span", "gm-new-sale", info.free ? "Free now!" : "New sale!"));

  const body = gmEl("div", "gm-body");
  body.append(gmEl("h3", "", info.name));
  const kinds = [...(info.genres || []).filter((x) => !/^(indie|early access|free to play)$/i.test(x)).slice(0, 2)];
  const coop = (info.players || []).find((p) => /co-op/i.test(p)) || (info.players || []).find((p) => /multi/i.test(p));
  if (coop) kinds.push(coop);
  if ((info.genres || []).some((x) => /early access/i.test(x))) kinds.push("Early Access");
  body.append(gmEl("p", "gm-kinds", kinds.join(" · ") || (info.type === "dlc" ? "DLC" : "Game")));
  // (the long Steam text is only in the game's window: the cards stay short)
  if (game.note) {
    const note = gmEl("div", "gm-note-line");
    note.append(profileLink(avatarEl(game.byAvatar, game.by || "?"), game.by), gmEl("span", "", game.note));
    body.append(note);
  }

  const foot = gmEl("div", "gm-foot");
  foot.append(gmPrice(info));
  // (3.22.0) The reviews sit on the picture, like a store shelf: the bottom row is only the price and the vote.
  if (info.reviews) pic.append(gmReviews(info.reviews, true));
  foot.append(gmEl("span", "gm-grow"), gmVoteButton(game));

  const by = gmEl("p", "gm-by");
  by.append(gmEl("span", "gm-by-who", `Posted by ${game.by || "someone"} · ${gmAgo(game.created)}`)); // (3.25) cut short, not off the card
  if (ytPill) by.append(ytPill);
  if (game.comments) {
    const c = gmEl("span", "gm-count");
    c.innerHTML = GM_ICONS.chat;
    c.append(String(game.comments));
    c.title = game.comments === 1 ? "1 comment" : game.comments + " comments";
    by.append(c);
  }
  card.append(pic, body, foot, by);
  card.addEventListener("click", () => openGame(game.id, card));
  card.addEventListener("keydown", (e) => { if (e.key === "Enter") openGame(game.id, card); });
  return card;
}

function renderGames() {
  renderGamePills();
  const q = gmQuery.trim().toLowerCase(), sort = $("gmSort").value;
  let list = gmGames.filter((g) => (!gmStatus || g.status === gmStatus)
    && GM_CHIPS.every((c) => !gmChips.has(c.key) || c.test(g))
    && (!q || [g.info.name, g.info.short, g.note, g.by, ...(g.info.genres || []), ...(g.info.developers || [])].join(" ").toLowerCase().includes(q)));
  const by = {
    votes: (a, b) => b.voters.length - a.voters.length || b.created - a.created,
    cheap: (a, b) => gmCents(a) - gmCents(b) || a.info.name.localeCompare(b.info.name),
    reviews: (a, b) => ((b.info.reviews || {}).percent || 0) - ((a.info.reviews || {}).percent || 0),
    youtube: (a, b) => ((b.youtube || {}).middle || 0) - ((a.youtube || {}).middle || 0),
    new: (a, b) => b.created - a.created,
  };
  list = list.slice().sort(by[sort] || by.new);
  // (3.25) Searching, filtering, sorting, voting: cards glide to their new spot, the rest fade in or out.
  RecMo.list($("gmGrid"), list.map((g) => ({ key: g.id, sig: JSON.stringify([g, gmAgo(g.created), gmNewSale(g)]), make: () => gameCard(g) })));
  $("gmEmpty").hidden = list.length > 0;
  if (!gmGames.length) $("gmEmpty").textContent = "No games yet. Paste a Steam link above to post the first one.";
  else $("gmEmpty").replaceChildren("No games match that. ", gmButton("link", "", "Show all games", () => {
    gmStatus = "";
    gmChips.clear();
    gmQuery = $("gmSearch").value = "";
    renderGames();
  }));
}

// ---- posting games

$("gmAdd").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("gmLink").value.trim();
  if (!text) return $("gmLink").focus();
  const many = (text.match(/\/app\/\d+|steam:\/\/|s\.team\/a\//gi) || []).length > 1;
  $("gmAddGo").disabled = true;
  $("gmAddMsg").className = "gm-add-msg";
  $("gmAddMsg").textContent = many ? "Getting the games from Steam..." : "Getting the game from Steam...";
  const res = await api("/api/games-add", { text, note: $("gmNote").value }).catch(() => ({ ok: false, error: "That didn't work. Try again." }));
  $("gmAddGo").disabled = false;
  if (!res.ok) {
    if (typeof sfxLoggedOut === "function" && sfxLoggedOut(res)) return renderGamesPage();
    $("gmAddMsg").className = "gm-add-msg bad";
    $("gmAddMsg").textContent = res.error;
    return;
  }
  $("gmLink").value = $("gmNote").value = "";
  gmShowNote();
  if (res.added.length && typeof VHDunes !== "undefined") VHDunes.gust(); // (3.25)
  const parts = [];
  if (res.added.length) parts.push(res.added.length === 1 ? `Posted ${res.added[0].info.name}.` : `Posted ${res.added.length} games.`);
  if (res.already.length) parts.push(res.already.length === 1 ? `${res.already[0].info.name} was already here (posted by ${res.already[0].by || "someone"}).` : `${res.already.length} were already here.`);
  if (res.failed.length) parts.push(`${res.failed.length} didn't work: ${res.failed[0].error}`);
  $("gmAddMsg").className = "gm-add-msg good";
  $("gmAddMsg").textContent = parts.join(" ");
  gmStatus = "";
  await loadGames();
  const first = res.added[0] || res.already[0];
  const card = first && [...$("gmGrid").children].find((c) => c.querySelector("h3") && c.querySelector("h3").textContent === first.info.name);
  if (card) { card.classList.add("fresh"); card.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
});
$("gmLink").addEventListener("input", () => { $("gmAddMsg").textContent = ""; gmShowNote(); });
// "Why this one?" only shows up once there's a link to post.
function gmShowNote() {
  const box = $("gmAdd"), on = !!$("gmLink").value.trim() || !!$("gmNote").value.trim();
  if (box.classList.contains("has-link") !== on) RecMo.shift(box, () => box.classList.toggle("has-link", on));
}
gmShowNote();

smoothHidden($("gmChips"));
$("gmModal")._leaveMs = 320; // (back into its card, see closeGame)
function gmFilterOpen(open) {
  $("gmChips").hidden = !open; // (smoothHidden: it fades out first)
  $("gmFilterBtn").setAttribute("aria-expanded", String(open));
}
$("gmFilterBtn").addEventListener("click", (e) => { e.stopPropagation(); gmFilterOpen($("gmChips").hidden); });
$("gmChips").addEventListener("click", (e) => e.stopPropagation()); // (ticking one redraws the menu: it stays open)
document.addEventListener("click", (e) => { if (!$("gmChips").hidden && !e.target.closest(".gm-filter")) gmFilterOpen(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("gmChips").hidden) gmFilterOpen(false); });

async function gmVote(game) {
  const on = !game.voted;
  const res = await api("/api/games-vote", { game: game.id, on }).catch(() => ({ ok: false, error: "Couldn't save that." }));
  if (!res.ok) return recToast(res.error);
  gmReplace(res.game);
  // (3.25) the thumb and the number give a little pop, only on the one you clicked
  if (window.VHM) document.querySelectorAll(`.gm-card[data-id="${CSS.escape(game.id)}"] .gm-vote > *, #gmSide .gm-vote > *`).forEach((x) => VHM.pop(x, { from: .6, dur: 380 }));
}

function gmReplace(game) {
  gmGames = gmGames.map((g) => (g.id === game.id ? game : g));
  renderGames();
  if (gmOpen && gmOpen.id === game.id) { gmOpen = game; drawGameSide(); }
}

// ---- one game

async function openGame(id, from) {
  const game = gmGames.find((g) => g.id === id);
  if (!game) return;
  gmOpen = game;
  gmShot = 0;
  $("gmDialog").classList.remove("gm-settled");
  drawGame();
  $("gmModal").hidden = false;
  $("gmDialog").scrollTop = 0;
  RecMo.stopClose($("gmDialog"));
  recOpenFrom($("gmDialog"), from);
  RecMo.pill($("gmDialog").querySelector(".gm-seg"), $("gmDialog"), false);
  loadGameComments();
  // Games posted before 2.17.0 don't have their trailers yet: read them from Steam now.
  if (!game.info.movies) {
    const res = await api("/api/games-refresh", { game: game.id }).catch(() => null);
    if (res && res.ok && gmOpen && gmOpen.id === game.id) {
      // (4.0) drawn again with the trailers, without its parts rising in a second time
      $("gmDialog").classList.add("gm-settled");
      gmReplace(res.game); gmShot = 0; drawGame(); loadGameComments();
    }
  }
}

function closeGame() {
  // (3.25) back into its card, if that's still in view
  if (gmOpen && !$("gmModal").hidden) RecMo.closeInto($("gmDialog"), document.querySelector(`.gm-card[data-id="${CSS.escape(gmOpen.id)}"]`));
  gmOpen = null;
  gmStopTrailer();
  $("gmDialog").style.animation = ""; // (its closing animation can play again)
  $("gmModal").hidden = true;
}

function drawGame() {
  const game = gmOpen, { info } = game;
  const box = $("gmDialog");
  gmStopTrailer();
  const hero = gmEl("div", "gm-hero");
  hero.id = "gmHero";
  const movies = info.movies || [];
  // The strip under the text: trailers first (with a play sign), then the screenshots.
  const pics = [...movies.map((m) => ({ thumb: m.thumb, movie: m })),
    ...(info.screens && info.screens.length ? info.screens : [{ thumb: info.header, full: info.header }])];
  const shots = gmEl("div", "gm-shots");
  const show = (i, play) => {
    gmShot = i;
    shots.querySelectorAll(".gm-shot").forEach((x, j) => x.classList.toggle("on", j === i));
    const p = pics[i];
    if (p.movie && play) return gmPlayTrailer(p.movie);
    gmStopTrailer();
    const img = gmEl("img", "gm-hero-img");
    img.alt = "";
    img.src = p.movie ? p.movie.thumb : p.full;
    // (3.25) the new picture fades in over the old one once it's loaded, so it never goes black in between
    const keep = hero.querySelector(".gm-close"), old = hero.querySelector("img.gm-hero-img:last-of-type");
    hero.replaceChildren(...(old ? [old] : []), img, keep);
    if (old && window.VHM && !VHM.calm()) {
      img.classList.add("over");
      img.style.animation = "none";
      img.decode().catch(() => {}).then(() => {
        if (!img.isConnected) return;
        img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: VHM.EASE }).onfinish = () => { old.remove(); img.classList.remove("over"); };
        img.style.opacity = 1;
      });
    } else if (old) old.remove();
    if (p.movie) {
      const go = gmButton("gm-trailer-go", GM_ICONS.play, "Watch the trailer", () => gmPlayTrailer(p.movie));
      hero.append(go);
    }
  };
  pics.forEach((p, i) => {
    const b = gmButton("gm-shot" + (p.movie ? " movie" : ""), "", "", () => show(i, true));
    const img = gmEl("img");
    img.alt = "";
    img.loading = "lazy";
    img.src = p.thumb;
    b.append(img);
    if (p.movie) { const play = gmEl("span", "gm-shot-play"); play.innerHTML = GM_ICONS.play; b.append(play); }
    shots.append(b);
  });
  hero.append(gmButton("gm-close", GM_ICONS.close, "", closeGame));
  show(Math.min(gmShot, pics.length - 1), false);

  const main = gmEl("div", "gm-detail-main");
  main.append(gmEl("h2", "", info.name));
  const sub = [(info.developers || []).join(", "), info.release ? (info.soon ? "Comes out " : "Released ") + info.release : ""].filter(Boolean).join(" · ");
  if (sub) main.append(gmEl("p", "gm-sub", sub));
  main.append(gmEl("p", "gm-about", info.short));
  const tags = gmEl("div", "gm-tags");
  for (const t of [...(info.genres || []), ...(info.players || [])]) tags.append(gmEl("span", "", t));
  main.append(tags);
  if (pics.length > 1) main.append(shots);
  main.append(gmEl("div", "gm-yt"), gmEl("div", "gm-note-box"), gmEl("div", "gm-talk"));

  const side = gmEl("div", "gm-detail-side");
  side.id = "gmSide";
  const cols = gmEl("div", "gm-detail");
  cols.append(main, side);
  box.replaceChildren(hero, cols);
  drawGameSide();
  drawGameYoutube();
}

// ---- trailers (Steam's own, played right here)

let gmHls = null, gmHlsLoading = null;
function gmLoadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (!gmHlsLoading) gmHlsLoading = new Promise((ok, bad) => {
    const tag = document.createElement("script");
    tag.src = "hls/hls.light.min.js";
    tag.onload = () => ok(window.Hls);
    tag.onerror = bad;
    document.head.append(tag);
  });
  return gmHlsLoading;
}

async function gmPlayTrailer(movie) {
  const hero = $("gmHero");
  if (!hero) return;
  gmStopTrailer();
  const video = gmEl("video", "gm-hero-img gm-trailer");
  Object.assign(video, { controls: true, autoplay: true, playsInline: true, poster: movie.thumb });
  hero.replaceChildren(video, hero.querySelector(".gm-close"));
  const file = movie.webm || movie.mp4;
  if (file) video.src = file;
  else if (video.canPlayType("application/vnd.apple.mpegurl")) video.src = movie.hls;
  else {
    try {
      const Hls = await gmLoadHls();
      if (!video.isConnected) return;
      gmHls = new Hls();
      gmHls.loadSource(movie.hls);
      gmHls.attachMedia(video);
    } catch (e) {
      hero.append(gmEl("p", "gm-trailer-bad", "Couldn't play the trailer. Open it in Steam instead."));
      return;
    }
  }
  video.play().catch(() => {});
}

function gmStopTrailer() {
  if (gmHls) { gmHls.destroy(); gmHls = null; }
  document.querySelectorAll("#gmHero video").forEach((v) => { v.pause(); v.removeAttribute("src"); v.load(); });
}

// ---- how big it is on YouTube

const gmViews = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(n || 0));
const gmYtKind = (yt) => (yt.middle >= 500000 ? "huge" : yt.middle >= 100000 ? "big" : yt.middle >= 20000 ? "ok" : "small");
const GM_YT_SAY = {
  huge: ["Huge on YouTube", "Videos about it get loads of views. Lots of people search for it, but there are many videos too."],
  big: ["Big on YouTube", "Videos about it do really well. A good pick for views."],
  ok: ["Doing OK on YouTube", "Videos about it get a fair amount of views."],
  small: ["Not big on YouTube yet", "Not many views yet. That can be a chance: be one of the first to post it."],
};
const gmYtBusy = new Set();

async function gmCheckYoutube(game) {
  if (gmYtBusy.has(game.id)) return;
  gmYtBusy.add(game.id);
  drawGameYoutube();
  const res = await api("/api/games-youtube", { game: game.id, name: game.info.name }).catch(() => ({ ok: false, error: "Couldn't look on YouTube." }));
  gmYtBusy.delete(game.id);
  if (res.ok) gmReplace(res.game);
  else if (gmOpen && gmOpen.id === game.id) gmOpen.ytError = res.error;
  drawGameYoutube();
}

function drawGameYoutube() {
  const box = $("gmDialog").querySelector(".gm-yt");
  if (!box || !gmOpen) return;
  const game = gmOpen, yt = game.youtube;
  const head = gmEl("div", "gm-note-head");
  head.append(gmEl("small", "gm-label", "On YouTube"));
  if (gmYtBusy.has(game.id)) {
    VHM.swap(box, () => box.replaceChildren(head, gmEl("p", "gm-yt-wait", "Looking at YouTube videos about it...")));
    return;
  }
  // Looked up again when it's 3 days old (by whoever opens it).
  if (!game.ytError && (!yt || Date.now() / 1000 - (game.youtube_at || 0) > 3 * 86400)) { gmCheckYoutube(game); if (!yt) return drawGameYoutube(); }
  if (!yt) {
    head.append(gmButton("link", GM_ICONS.refresh, "Try again", () => { game.ytError = ""; gmCheckYoutube(game); }));
    return box.replaceChildren(head, gmEl("p", "gm-yt-wait", game.ytError || ""));
  }
  head.append(gmButton("link", GM_ICONS.refresh, "Check again", () => gmCheckYoutube(game)));
  const kind = gmYtKind(yt), [title, say] = yt.count ? GM_YT_SAY[kind] : ["No videos yet", "Nobody has posted videos about it. You could be the first!"];
  const sum = gmEl("div", "gm-yt-sum " + (yt.count ? kind : "small"));
  const big = gmEl("div", "gm-yt-big");
  big.innerHTML = GM_ICONS.yt;
  big.append(gmEl("strong", "", title));
  sum.append(big, gmEl("p", "", say));
  const stats = gmEl("div", "gm-yt-stats");
  for (const [k, v] of [["Usual views", gmViews(yt.middle)], ["Best video", gmViews(yt.top)], ["Over 100K views", `${yt.big} of ${yt.count}`]]) {
    const st = gmEl("div");
    st.append(gmEl("strong", "", v), gmEl("small", "", k));
    stats.append(st);
  }
  sum.append(stats);
  const list = gmEl("div", "gm-yt-list");
  for (const v of yt.videos || []) {
    const row = gmButton("gm-yt-video", "", "", () => openWatch("https://www.youtube.com/watch?v=" + v.id, { title: v.title, sub: `${v.channel} · ${gmViews(v.views)} views` }));
    const pic = gmEl("span", "gm-yt-thumb");
    const img = gmEl("img");
    img.alt = "";
    img.loading = "lazy";
    img.src = `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`;
    pic.append(img);
    if (v.seconds) pic.append(gmEl("i", "", `${Math.floor(v.seconds / 60)}:${String(v.seconds % 60).padStart(2, "0")}`));
    const text = gmEl("span", "gm-yt-text");
    text.append(gmEl("b", "", v.title), gmEl("small", "", `${v.channel} · ${gmViews(v.views)} views`));
    row.append(pic, text);
    list.append(row);
  }
  const when = gmEl("p", "gm-yt-when", `Top ${yt.count} videos for "${game.info.name} gameplay", checked ${gmAgo(game.youtube_at)}.`);
  VHM.swap(box, () => box.replaceChildren(head, sum, list, when));
}

// ---- sale alerts: a badge on the Games tab when a game on the list goes on sale or becomes free

const gmOnSale = (g) => g.info.free || (g.info.price && g.info.price.discount > 0);
const gmSaleSeen = () => +loadPref("gamesSaleSeen") || 0;
let gmShownSales = new Set(); // sales that were new when you opened the tab (they keep their tag until you leave)
const gmNewSale = (g) => gmShownSales.has(g.id) || (!!g.sale_at && g.sale_at > gmSaleSeen() && gmOnSale(g));

function gmDrawBadge() {
  if (typeof notifyAdd === "function" && gmLoggedIn() && $("gamesTab").hidden) {
    for (const g of gmGames.filter((x) => x.sale_at && x.sale_at > gmSaleSeen() && gmOnSale(x))) {
      notifyAdd({ key: "sale:" + g.id, stamp: g.sale_at, kind: "games", title: g.info.free ? `${g.info.name} is free!` : `${g.info.name} is on sale`,
        text: g.info.free ? "Grab it while it lasts." : `${g.info.price.discount}% off` + (g.info.price.text ? `, now ${g.info.price.text}` : "") + ".",
        pic: g.info.header || "", open: { tab: "games" } });
    }
  }
  const n = gmLoggedIn() && $("gamesTab").hidden ? gmGames.filter((g) => g.sale_at && g.sale_at > gmSaleSeen() && gmOnSale(g)).length : 0;
  $("gamesTabBadge").hidden = !n;
  $("gamesTabBadge").textContent = n;
  $("gamesTabBadge").title = n === 1 ? "A game on your list went on sale" : n + " games on your list went on sale";
}

// Opening the tab: show what went on sale since last time, then count it as seen.
function gmSeeSales() {
  const fresh = gmGames.filter((g) => g.sale_at && g.sale_at > gmSaleSeen() && gmOnSale(g));
  fresh.forEach((g) => gmShownSales.add(g.id));
  const banner = $("gmSales");
  const all = gmGames.filter((g) => gmShownSales.has(g.id) && gmOnSale(g));
  if (banner.hidden === !!all.length) RecMo.shift($("gmMain"), () => { banner.hidden = !all.length; }, all.length ? null : banner);
  if (all.length) {
    const names = all.slice(0, 3).map((g) => g.info.name + (g.info.free ? " (free!)" : ` (-${g.info.price.discount}%)`)).join(", ");
    $("gmSalesText").textContent = (all.length === 1 ? "A game on your list went on sale: " : `${all.length} games on your list went on sale: `) + names + (all.length > 3 ? " and more" : "");
  }
  if (typeof notifyRead === "function") notifyRead((n) => n.kind === "games");
  const newest = Math.max(gmSaleSeen(), ...gmGames.map((g) => g.sale_at || 0));
  if (newest > gmSaleSeen()) savePref("gamesSaleSeen", newest);
  gmDrawBadge();
}

// While the app is open, look now and then, so the badge shows up without opening the tab.
async function gmBackgroundCheck() {
  if (!gmLoggedIn() || !$("gamesTab").hidden || document.hidden) return;
  const res = await api("/api/games-list", {}).catch(() => null);
  if (res && res.ok && $("gamesTab").hidden) { gmGames = res.games; gmSig = ""; gmDrawBadge(); }
}
setTimeout(gmBackgroundCheck, 15000);
setTimeout(gmBackgroundCheck, 120000); // (the first look asks Steam for new prices; this one sees them)
setInterval(gmBackgroundCheck, 20 * 60000);

// The parts that change when someone votes or moves the game along.
function drawGameSide() {
  const game = gmOpen, { info } = game, side = $("gmSide");
  if (!side) return;
  const buy = gmEl("div", "gm-buy");
  buy.append(gmPrice(info, true));
  buy.append(gmButton("ghost-button small-button gm-steam", GM_ICONS.steam, "Open in Steam", () => api("/api/games-open", { app: game.app_id })));
  if (info.reviews) {
    const r = gmEl("p", "gm-review-line");
    r.append(gmReviews(info.reviews), ` ${info.reviews.percent}% of ${info.reviews.total.toLocaleString()} reviews`);
    buy.append(r);
  }

  const vote = gmEl("div", "gm-side-box");
  vote.append(gmVoteButton(game, true));
  if (game.voters.length) {
    const who = gmEl("div", "gm-voters");
    for (const v of game.voters) { const p = profileLink(gmEl("span"), v.username); p.append(avatarEl(v.avatarUrl, v.username), v.username); who.append(p); }
    vote.append(who);
  }

  const st = gmEl("div", "gm-side-box");
  st.append(gmEl("small", "gm-label", "Where is it at?"));
  const seg = gmEl("div", "gm-seg");
  for (const key of ["idea", "recording", "done"]) {
    const b = gmButton(key + (game.status === key ? " on" : ""), "", "", () => gmSetStatus(key));
    b.append(gmEl("i", "gm-dot"), GM_STATUS_ONE[key]);
    seg.append(b);
  }
  st.append(seg);
  if (game.status === "done") {
    if (game.video) st.append(gmButton("ghost-button gm-watch", GM_ICONS.play, "Watch the video", () => openWatch(game.video, { title: game.info.name, sub: "The video we made" })));
    const row = gmEl("form", "gm-video-row");
    const input = gmEl("input");
    Object.assign(input, { placeholder: "Paste the YouTube link", value: game.video || "", maxLength: 300, spellcheck: false });
    row.append(input, gmButton("small-button", "", "Save"));
    row.querySelector("button").type = "submit";
    row.addEventListener("submit", (e) => { e.preventDefault(); gmSetStatus("done", input.value); });
    st.append(row);
  }

  const facts = gmEl("div", "fx-facts gm-facts");
  const fact = (k, v) => { if (!v) return; const f = gmEl("div"); f.append(gmEl("small", "", k), gmEl("strong", "", v)); facts.append(f); };
  fact("Released", info.release);
  fact("Made by", (info.developers || []).join(", "));
  fact("Posted by", `${game.by || "someone"}, ${gmAgo(game.created)}`);
  fact("Price checked", gmAgo(game.refreshed));

  const tools = gmEl("div", "gm-tools-row");
  tools.append(gmButton("link gm-refresh", GM_ICONS.refresh, "Check the price again", async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    const res = await api("/api/games-refresh", { game: game.id }).catch(() => ({ ok: false, error: "Couldn't reach Steam." }));
    if (!res.ok) { button.disabled = false; return recToast(res.error); } // (it stayed greyed out for good)
    gmReplace(res.game);
    drawGame();
    loadGameComments();
  }));
  if (game.can_edit) {
    tools.append(gmButton("link gm-danger", GM_ICONS.trash, "Delete", (e) => recSure(e.currentTarget, "Click again to take it off the list", async () => {
      const res = await api("/api/games-delete", { game: game.id }).catch(() => ({ ok: false, error: "Couldn't delete it." }));
      if (!res.ok) return recToast(res.error);
      closeGame();
      recToast(`Took ${info.name} off the list.`);
      loadGames();
    })));
  }
  side.replaceChildren(buy, vote, st, facts, tools);
  RecMo.pill(seg, $("gmDialog"));
  drawGameNote();
}

function drawGameNote() {
  const game = gmOpen, box = $("gmDialog").querySelector(".gm-note-box");
  if (!box) return;
  box.replaceChildren();
  if (!game.note && !game.can_edit) return;
  const head = gmEl("div", "gm-note-head");
  head.append(gmEl("small", "gm-label", game.note ? `Why ${game.by || "they"} posted it` : "Note"));
  if (game.can_edit) head.append(gmButton("link", GM_ICONS.pencil, game.note ? "Change" : "Add a note", () => gmEditNote(box, game)));
  box.append(head);
  if (game.note) {
    const q = gmEl("div", "gm-note-line big");
    q.append(profileLink(avatarEl(game.byAvatar, game.by || "?"), game.by), gmEl("span", "", game.note));
    box.append(q);
  }
}

// Writing the note right there (it was a Windows pop-up box).
function gmEditNote(box, game) {
  const form = gmEl("form", "gm-say gm-note-edit");
  const input = gmEl("input");
  Object.assign(input, { placeholder: "Why this game? (optional)", value: game.note || "", maxLength: 300, spellcheck: true });
  const save = gmButton("small-button", "", "Save");
  save.type = "submit";
  form.append(input, gmButton("ghost-button", "", "Cancel", () => drawGameNote()), save);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    save.disabled = true;
    const res = await api("/api/games-note", { game: game.id, note: input.value }).catch(() => ({ ok: false, error: "Couldn't save that." }));
    save.disabled = false;
    if (!res.ok) return recToast(res.error);
    gmReplace(res.game);
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); drawGameNote(); } });
  VHM.swap(box, () => box.replaceChildren(box.firstChild, form));
  input.focus();
  input.select();
}

async function gmSetStatus(status, video) {
  const body = { game: gmOpen.id, status };
  if (video !== undefined) body.video = video;
  const res = await api("/api/games-status", body).catch(() => ({ ok: false, error: "Couldn't save that." }));
  if (!res.ok) return recToast(res.error);
  gmReplace(res.game);
}

// ---- talking about it

async function loadGameComments() {
  const game = gmOpen;
  const res = await api("/api/games-comments", { game: game.id }).catch(() => null);
  // (by id: a vote or the YouTube look swaps gmOpen for a fresh copy of the same game while this loads)
  if (res && res.ok && gmOpen && gmOpen.id === game.id) drawGameTalk(res.comments);
}

function drawGameTalk(comments) {
  const box = $("gmDialog").querySelector(".gm-talk");
  if (!box) return;
  const title = comments.length ? `Talk about it (${comments.length})` : "Talk about it";
  const row1 = (c) => {
    const row = gmEl("div", "gm-comment");
    const text = gmEl("div");
    const who = gmEl("p", "gm-who");
    who.append(profileLink(gmEl("b", "", c.by || "someone"), c.by), gmEl("span", "", gmAgo(c.created)));
    text.append(who, gmEl("p", "", c.text));
    row.append(profileLink(avatarEl(c.avatarUrl, c.by || "?"), c.by), text);
    if (c.mine) row.append(gmButton("gm-x", GM_ICONS.close, "", async () => {
      const res = await api("/api/games-delete-comment", { game: gmOpen.id, comment: c.id }).catch(() => null);
      if (res && res.ok) { drawGameTalk(res.comments); gmCountComments(res.comments.length); }
    }));
    return row;
  };
  // (3.25) A new comment slides in and a deleted one fades out; the rest (and what you're typing) stays.
  const items = comments.map((c) => ({ key: c.id, sig: JSON.stringify([c, gmAgo(c.created)]), make: () => row1(c) }));
  const there = box.querySelector(".gm-comments");
  if (there) {
    box.firstChild.textContent = title;
    return RecMo.shift(box, () => RecMo.list(there, items));
  }
  const head = gmEl("small", "gm-label", title);
  const list = gmEl("div", "gm-comments");
  RecMo.list(list, items);
  const form = gmEl("form", "gm-say");
  const input = gmEl("input");
  Object.assign(input, { placeholder: "Write something...", maxLength: 500 });
  form.append(input, gmButton("small-button", "", "Send"));
  form.querySelector("button").type = "submit";
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    const res = await api("/api/games-comment", { game: gmOpen.id, text: input.value }).catch(() => ({ ok: false, error: "Couldn't send it." }));
    if (!res.ok) return recToast(res.error);
    input.value = "";
    drawGameTalk(res.comments);
    gmCountComments(res.comments.length);
    input.focus();
  });
  box.replaceChildren(head, list, form);
}

function gmCountComments(n) {
  const game = gmGames.find((g) => g.id === (gmOpen && gmOpen.id));
  if (game) { game.comments = n; renderGames(); }
}

$("gmModal").addEventListener("click", (e) => { if (e.target === $("gmModal")) closeGame(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("gmModal").hidden) closeGame(); });
$("gmLogin").addEventListener("click", () => openLogin("login"));
$("gmSearch").addEventListener("input", (e) => { gmQuery = e.target.value; renderGames(); });
$("gmSort").addEventListener("change", renderGames);
$("gmSalesShow").addEventListener("click", () => { gmChips.add("sale"); gmStatus = ""; renderGames(); });

// ---- opening the tab

function gamesAccountChanged() {
  const id = gmLoggedIn() ? sfxUser().id : null;
  if (id === gmUserId) return;
  gmUserId = id;
  gmGames = [];
  gmSig = "";
  gmShownSales = new Set();
  gmDrawBadge();
  if (gmOpen) closeGame();
  if (!$("gamesTab").hidden) gamesTabChanged("games");
}

async function gamesTabChanged(tab) {
  if (tab !== "games") {
    clearTimeout(gmTimer);
    if (gmShownSales.size) { gmShownSales = new Set(); $("gmSales").hidden = true; }
    gmDrawBadge();
    return;
  }
  renderGamesPage();
  if (typeof sfxAccount !== "undefined" && (!sfxAccount || sfxFromCache)) await loadAccount();
  renderGamesPage();
  if (gmLoggedIn()) {
    await loadGames();
    gmPoll();
  }
}
if (!$("gamesTab").hidden) gamesTabChanged("games");
