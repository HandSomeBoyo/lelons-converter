// The Account page: your picture, username and password, and (for the owner) everyone's roles.
// Uses $, api() from app.js, showTab() from images.js, and the account bits in sfx.js.

const months = (when) => new Date(when).toLocaleDateString([], { month: "long", year: "numeric" });

function openAccount() {
  closeMenu();
  if (!sfxAccount) loadAccount();
  for (const id of ["acctNameNote", "acctPasswordNote", "acctDeleteNote"]) $(id).textContent = "";
  $("acctDeleteForm").hidden = true;
  $("acctDeleteOpen").hidden = false;
  passwordBox(false);
  drawAccountPage(true);
  loadLinks();
  if (typeof loadProfileEditor === "function") loadProfileEditor();
  if (sfxUser()) loadDevices({ what: "list" });
  if (sfxUser() && sfxUser().canUpload) loadInviteCodes({ what: "list" });
  if (sfxUser() && sfxUser().isOwner) {
    if (typeof loadInbox === "function") loadInbox();
    if (!people.length) $("libPeopleList").textContent = "Loading...";
    loadPeople(api("/api/sfx-people", {}));
  }
}

// Called by drawSfxAccount() whenever the account changes. fresh: also refill the username box.
function drawAccountPage(fresh) {
  const user = sfxUser();
  $("acctLoggedOut").hidden = !!user;
  $("acctMain").hidden = !user;
  if (!user) return;
  $("acctRole").textContent = user.roleName;
  $("acctRole").className = "role role-" + user.role;
  $("acctSince").textContent = [
    user.created_at ? "Joined " + months(user.created_at) : "",
    user.sounds != null ? `${user.sounds} sound${user.sounds === 1 ? "" : "s"} uploaded` : "",
  ].filter(Boolean).join(" · ");
  $("acctPictureRemove").hidden = !user.avatar;
  if (fresh || document.activeElement !== $("acctUsername")) $("acctUsername").value = user.username;
  acctNameState();
  $("libPeople").hidden = !user.isOwner;
  $("acctInvites").hidden = !user.canUpload;
  $("acctInbox").hidden = !user.isOwner;
  $("acctTabInvites").hidden = !user.canUpload;
  $("acctTabPeople").hidden = !user.isOwner;
  $("acctTabInbox").hidden = !user.isOwner;
  $("acctTabSep").hidden = !user.canUpload && !user.isOwner; // (3.25) your own tabs | the group's tabs
  $("acctInboxCount").textContent = user.open_feedback || "";
  $("acctInboxCount").hidden = !user.open_feedback;
  const open = $("acctTabs").querySelector("button.active");
  if (open && open.hidden) acctPane("profile");
  $("acctDeleteBox").hidden = user.isOwner; // the owner's account can't be deleted
  if (typeof drawProfileEditor === "function") drawProfileEditor();
}

function note(id, text, good) {
  $(id).textContent = text;
  $(id).classList.toggle("good", !!good);
}

// From the account button's menu
$("libAccountOpen").addEventListener("click", () => { showTab("account"); acctPane("profile"); });
$("libPeopleOpen").addEventListener("click", () => { showTab("account"); acctPane("people"); });
$("libInvitesOpen").addEventListener("click", () => { showTab("account"); acctPane("invites"); });

// (2.33.0) The page's tabs: Profile, Account, Invites, People.
function acctPane(name) {
  // (3.25) The new tab slides in from the side it's on, its cards one after another.
  const tabs = [...$("acctTabs").querySelectorAll("button[data-pane]")];
  const was = tabs.findIndex((b) => b.classList.contains("active")), now = tabs.findIndex((b) => b.dataset.pane === name);
  $("acctMain").dataset.dir = now < was ? "back" : "on";
  const pane = $("acctMain").querySelector(`.acct-pane[data-pane="${name}"]`);
  if (pane) {
    const parts = name === "profile" ? [pane.querySelector(".ap-previewcol"), ...pane.querySelectorAll(".ap-editcol > .acct-card")] : [...pane.children];
    parts.filter(Boolean).forEach((el, i) => el.style.setProperty("--i", Math.min(i, 6)));
  }
  for (const b of $("acctTabs").querySelectorAll("button")) b.classList.toggle("active", b.dataset.pane === name);
  for (const pane of $("acctMain").querySelectorAll(".acct-pane")) pane.hidden = pane.dataset.pane !== name;
  acctxMovePill(true);
  if (name === "people" && people.length) loadPersonLooks();
}
// (3.22) The tabs are a segmented control: one pill slides to the picked tab.
const acctxPill = Object.assign(document.createElement("i"), { className: "acct-pill", ariaHidden: "true" });
$("acctTabs").prepend(acctxPill);
function acctxMovePill(slide) {
  const on = $("acctTabs").querySelector("button.active");
  if (!on || !on.offsetWidth) return; // (the page is hidden: placed when it shows)
  acctxPill.classList.toggle("slide", !!slide);
  acctxPill.style.transform = `translateX(${on.offsetLeft}px)`;
  acctxPill.style.width = on.offsetWidth + "px";
}
new ResizeObserver(() => acctxMovePill(false)).observe($("acctTabs"));
$("acctTabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-pane]");
  if (b) acctPane(b.dataset.pane);
});
$("acctOutLogin").addEventListener("click", (e) => { e.stopPropagation(); openLogin("login"); });
$("acctOutSignup").addEventListener("click", (e) => { e.stopPropagation(); openLogin("signup"); });
$("acctLogout").addEventListener("click", logOut);

// (3.25) A row folds away smoothly before it's taken out (logging out a device, deleting a code, removing a person).
function acctLeave(el, then) {
  if (document.documentElement.classList.contains("no-gpu") || matchMedia("(prefers-reduced-motion: reduce)").matches) return then();
  el.style.height = el.offsetHeight + "px";
  void el.offsetHeight; // (so the fold starts from the real height)
  el.classList.add("acct-leaving");
  setTimeout(then, 280);
}

// ---- picture

async function sendPicture(promise) {
  $("libMeButton").classList.add("saving");
  $("acctPicture").disabled = true;
  $("acctPicture").classList.add("saving");
  const res = await promise.catch(() => ({ ok: false, error: "Couldn't save the picture." }));
  $("acctPicture").disabled = false;
  $("acctPicture").classList.remove("saving");
  if (sfxLoggedOut(res)) return;
  if (res.ok && res.account) setSfxAccount(res.account);
  else drawSfxAccount();
  if (!res.ok && typeof drawProfileEditor === "function") {
    note("peNote", res.error); // (was a Windows pop-up)
    drawProfileEditor();
  }
}

$("acctPicture").addEventListener("click", async () => {
  const res = await api("/api/sfx-picture-pick", {}).catch(() => ({ ok: false, fallback: true }));
  if (res.fallback) return $("acctPictureInput").click(); // not on Windows: the browser's own picker
  sendPicture(Promise.resolve(res));
});
$("acctPictureInput").addEventListener("change", () => {
  const file = $("acctPictureInput").files[0];
  $("acctPictureInput").value = "";
  if (file) sendPicture(fetch("/api/sfx-picture", { method: "POST", body: file }).then((r) => r.json()));
});
$("acctPictureRemove").addEventListener("click", () => sendPicture(api("/api/sfx-picture-remove", {})));
$("acctPictureChange").addEventListener("click", () => $("acctPicture").click()); // (3.25) the same as clicking the picture

// ---- username

// (3.25) Save only lights up once the name is different.
function acctNameState() {
  const user = sfxUser();
  $("acctNameSave").disabled = !user || !$("acctUsername").value.trim() || $("acctUsername").value.trim() === user.username;
}
$("acctUsername").addEventListener("input", acctNameState);

$("acctNameForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("acctUsername").value.trim();
  if (name === sfxUser().username) return note("acctNameNote", "That's already your username.");
  $("acctNameSave").disabled = true;
  const res = await api("/api/sfx-rename", { username: name }).catch(() => ({ ok: false, error: "Something went wrong. Try again." }));
  acctNameState();
  if (sfxLoggedOut(res)) return;
  if (!res.ok) return note("acctNameNote", res.error);
  setSfxAccount(res.account);
  $("acctUsername").value = sfxUser().username;
  acctNameState();
  note("acctNameNote", "Saved! Everyone sees your new name now.", true);
  sfxLastLoad = 0; // the Library shows the new name next time
});

// ---- password (3.0: folded away behind a "Change password" button)

function passwordBox(open) {
  $("acctPasswordForm").hidden = !open;
  $("acctPwOpen").hidden = open;
  $("acctOldPassword").value = $("acctNewPassword").value = "";
  if (open) {
    note("acctPasswordNote", "");
    $("acctOldPassword").focus();
  }
}
$("acctPwOpen").addEventListener("click", () => passwordBox(true));
$("acctPwCancel").addEventListener("click", () => passwordBox(false));

$("acctPasswordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const res = await api("/api/sfx-password", { old: $("acctOldPassword").value, new: $("acctNewPassword").value })
    .catch(() => ({ ok: false, error: "Something went wrong. Try again." }));
  if (sfxLoggedOut(res)) return;
  if (!res.ok) return note("acctPasswordNote", res.error);
  passwordBox(false);
  note("acctPasswordNote", "Password changed. Your other devices were logged out.", true);
  loadDevices({ what: "list" }); // (the others were logged out)
});

// ---- delete my account

$("acctDeleteOpen").addEventListener("click", () => {
  $("acctDeleteOpen").hidden = true;
  $("acctDeleteForm").hidden = false;
  $("acctDeletePassword").value = "";
  $("acctDeletePassword").focus();
});
$("acctDeleteForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const res = await api("/api/sfx-delete-me", { password: $("acctDeletePassword").value })
    .catch(() => ({ ok: false, error: "Something went wrong. Try again." }));
  if (sfxLoggedOut(res)) return;
  if (!res.ok) return note("acctDeleteNote", res.error);
  stopSfx();
  setSfxAccount(res.account);
  setLoginMode("login");
  showTab("sfx");
});

// ---- People and roles (only the owner)

let people = [];
let personOpen = "";              // whose card is unfolded (one at a time)
const personLooks = new Map();    // username -> their profile, for the card's banner, ring and online dot
const personCards = new Map();    // username -> what redraws just that card's look

async function loadPeople(request) {
  const res = await request.catch(() => ({ ok: false, error: "Couldn't load the accounts." }));
  if (sfxLoggedOut(res)) return;
  $("libPeopleError").textContent = res.ok ? "" : res.error;
  if (res.ok) people = res.people;
  drawPeople();
  if (res.ok) loadPersonLooks();
}

// (3.25) Everyone's banner and online dot, a few at a time and only while the People tab is open.
let personLooksBusy = false;
async function loadPersonLooks() {
  const showing = () => !$("accountTab").hidden && !$("libPeople").closest(".acct-pane").hidden;
  if (personLooksBusy || !showing()) return;
  personLooksBusy = true;
  const left = people.map((p) => p.username);
  const next = async () => {
    while (left.length && showing()) {
      const name = left.shift();
      const res = await api("/api/sfx-profile", { username: name }).catch(() => ({ ok: false }));
      if (!res.ok) continue; // the card just keeps its plain look
      personLooks.set(name, res.profile);
      if (personCards.has(name)) personCards.get(name)();
    }
  };
  await Promise.all([next(), next(), next()]);
  personLooksBusy = false;
}

function drawPeople() {
  personCards.clear();
  setChildren($("libPeopleList"), people.map(personCard));
}

function personCard(person) {
  const el = pfEl("div", "acp-card");
  el.innerHTML = `<button type="button" class="acp-top"><span class="pf-banner acp-banner"></span>
    <span class="pf-face acp-face"><span class="pf-dot" hidden></span></span>
    <span class="acp-who"><b></b><small></small></span><span class="role"></span></button>
    <div class="acp-more"><div class="acp-more-in"></div></div>`;
  const top = el.querySelector(".acp-top"), face = el.querySelector(".acp-face"), dot = el.querySelector(".pf-dot");
  face.prepend(avatarEl(person.avatarUrl, person.username, "big"));
  el.querySelector("b").textContent = person.username + (person.me ? " (you)" : "");
  const role = el.querySelector(".role");
  const drawRole = () => {
    role.textContent = sfxAccount.roles[person.role] || person.role;
    role.className = "role role-" + person.role;
  };
  drawRole();

  const drawLook = () => {
    const p = personLooks.get(person.username) || {};
    pfPaint(el, p.accent);
    pfBanner(el.querySelector(".acp-banner"), p.bannerUrl);
    pfLook(el.querySelector(".acp-banner"), face, { ...(p.look || {}), banner: p.bannerUrl ? "" : (p.look || {}).banner });
    dot.hidden = !p.online;
    dot.className = "pf-dot" + (p.in_call ? " in-call" : "");
    el.querySelector("small").textContent = [
      person.me ? "" : p.in_call ? "In a call" : p.online ? "Online now" : person.last_seen ? "Seen " + sfxAgo(person.last_seen) : "",
      person.sounds ? `${person.sounds} sound${person.sounds === 1 ? "" : "s"}` : "",
    ].filter(Boolean).join(" · ") || "Joined " + sfxAgo(person.created_at);
  };
  drawLook();
  personCards.set(person.username, drawLook);

  if (person.role === "owner") { // nothing to change on the owner: the card opens the profile
    el.querySelector(".acp-more").remove();
    top.title = "Open the profile";
    top.onclick = () => openProfile(person.username);
    return el;
  }

  const more = el.querySelector(".acp-more-in");
  const unfold = (open) => {
    el.classList.toggle("open", open);
    top.setAttribute("aria-expanded", open);
    more.inert = !open;
  };
  unfold(personOpen === person.id);
  el.acpFold = () => unfold(false);
  top.onclick = () => {
    const open = personOpen !== person.id;
    for (const card of $("libPeopleList").children) if (card !== el && card.acpFold) card.acpFold();
    personOpen = open ? person.id : "";
    unfold(open);
  };

  const chips = pfEl("div", "chips acp-roles");
  for (const key of ["admin", "viewer"]) {
    const b = pfEl("button", person.role === key ? "active" : "", sfxAccount.roles[key]);
    b.type = "button";
    b.onclick = () => {
      if (person.role === key) return;
      person.role = key;
      for (const other of chips.children) other.classList.toggle("active", other === b);
      drawRole();
      loadPeople(api("/api/sfx-role", { id: person.id, role: key }));
    };
    chips.append(b);
  }
  const see = pfEl("button", "small-button acct-quiet", "See profile");
  see.type = "button";
  see.onclick = () => openProfile(person.username);
  const remove = pfEl("button", "small-button acct-quiet acp-remove", "Remove");
  remove.type = "button";
  remove.title = "Remove this account (their sounds stay)";
  let sure = 0;
  remove.onclick = () => {
    if (!sure) { // the first click only asks
      remove.textContent = "Really remove?";
      remove.classList.add("sure");
      sure = setTimeout(() => { sure = 0; remove.textContent = "Remove"; remove.classList.remove("sure"); }, 4000);
      return;
    }
    clearTimeout(sure);
    remove.disabled = true;
    acctLeave(el, () => {
      people = people.filter((p) => p.id !== person.id);
      drawPeople();
      loadPeople(api("/api/sfx-remove-person", { id: person.id }));
    });
  };
  const buttons = pfEl("div", "acp-buttons");
  buttons.append(see, remove);
  more.append(chips, buttons);
  return el;
}

if (!$("accountTab").hidden) openAccount();

// ---- invite codes (owner and admins): new accounts need one

let inviteCodes = [], inviteCodeNew = "";

function inviteCodeLeft(seconds) {
  const left = seconds - Date.now() / 1000;
  const mins = Math.max(1, Math.round(left / 60));
  if (mins < 60) return `${mins} min`; // (59.9 minutes is "1 hour", not "60 min")
  const hours = Math.round(left / 3600);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${Math.round(left / 86400)} days`;
}

async function loadInviteCodes(body) {
  const res = await api("/api/sfx-invites", body).catch(() => ({ ok: false, error: "Couldn't load the invite codes." }));
  if (sfxLoggedOut(res)) return;
  note("invNote", res.ok ? "" : res.error);
  if (res.ok) {
    inviteCodes = res.invites;
    if (res.made) inviteCodeNew = res.made;
  }
  drawInviteCodes();
}

function drawInviteCodes() {
  const list = $("invList");
  if (!inviteCodes.length) {
    setChildren(list, [Object.assign(document.createElement("p"), { className: "inv-empty", textContent: "No codes yet." })]);
    return;
  }
  setChildren(list, inviteCodes.map((inv) => {
    const el = pfEl("div", "tkt" + (inv.working ? "" : " ran-out") + (inv.code === inviteCodeNew ? " is-new" : ""));
    el.innerHTML = '<div class="tkt-main"><span class="tkt-state"></span><span class="inv-code"></span><span class="tkt-used"></span><small class="tkt-joined"></small></div><div class="tkt-stub"></div>';
    el.querySelector(".inv-code").textContent = inv.code.slice(0, 5) + "-" + inv.code.slice(5);
    el.querySelector(".tkt-state").textContent = !inv.working ? (inv.max_uses && inv.uses >= inv.max_uses ? "Used up" : "Ran out")
      : inv.expires ? inviteCodeLeft(inv.expires) + " left" : "Works until you delete it";
    // A dot for every spot (filled = taken), then the same in words.
    const used = el.querySelector(".tkt-used");
    if (inv.max_uses && inv.max_uses <= 5) {
      const dots = pfEl("span", "tkt-dots");
      dots.ariaHidden = "true";
      for (let i = 0; i < inv.max_uses; i++) dots.append(pfEl("i", i < inv.uses ? "on" : ""));
      used.append(dots);
    }
    used.append(!inv.uses && inv.max_uses === 1 ? "Not used yet" : inv.max_uses ? `${inv.uses} of ${inv.max_uses} used` : `Used ${inv.uses} time${inv.uses === 1 ? "" : "s"}`);
    el.querySelector(".tkt-joined").textContent = [
      inv.joined.length ? "Joined: " + inv.joined.join(", ") : "",
      inv.mine ? "" : "Made by " + inv.by,
    ].filter(Boolean).join(" · ");
    const stub = el.querySelector(".tkt-stub");
    if (inv.working) {
      const copy = Object.assign(pfEl("button", "small-button tkt-copy", "Copy"), { type: "button" });
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(el.querySelector(".inv-code").textContent);
          copy.textContent = "Copied!";
        } catch { copy.textContent = "Couldn't copy"; }
        setTimeout(() => { copy.textContent = "Copy"; }, 1600);
      };
      stub.append(copy);
    }
    if (inv.mine || sfxUser().isOwner) {
      const del = Object.assign(document.createElement("button"), { type: "button", className: "icon-button inv-del",
        innerHTML: SFX_ICONS.trash, title: "Delete the code (people who already joined keep their accounts)" });
      del.onclick = () => acctLeave(el, () => {
        inviteCodes = inviteCodes.filter((x) => x !== inv);
        drawInviteCodes();
        loadInviteCodes({ what: "delete", code: inv.code });
      });
      stub.append(del);
    }
    return el;
  }));
  inviteCodeNew = ""; // it pops in once
}

$("invMake").addEventListener("click", async () => {
  $("invMake").disabled = true;
  await loadInviteCodes({ what: "make", hours: $("invHours").value || null, uses: $("invUses").value || null });
  $("invMake").disabled = false;
});

// ---- your devices: the computers logged in to your account (2.33.0)

let acctDevices = [];
const devIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const DEV_ICONS = {
  pc: devIcon('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  laptop: devIcon('<rect x="5" y="5" width="14" height="10" rx="1.8"/><path d="M2.5 19h19"/>'),
  phone: devIcon('<rect x="7" y="2.8" width="10" height="18.4" rx="2.6"/><path d="M11 18h2"/>'),
};
// The phone app calls itself iPhone, iPad, Android phone or Phone. A PC only gives its name.
const devKind = (name) => /^(iphone|ipad|android phone|phone)$/i.test(name || "") ? "phone" : /laptop|notebook|macbook/i.test(name || "") ? "laptop" : "pc";

async function loadDevices(body) {
  const res = await api("/api/sfx-devices", body).catch(() => ({ ok: false, error: "Couldn't load your devices." }));
  if (sfxLoggedOut(res)) return;
  note("devNote", res.ok ? "" : res.error);
  if (res.ok) acctDevices = [...res.devices].sort((a, b) => !!b.this - !!a.this || b.used - a.used); // this one first
  drawDevices();
}

function drawDevices() {
  setChildren($("devList"), acctDevices.map((d) => {
    const el = document.createElement("div");
    el.className = "dvc" + (d.this ? " this" : "");
    el.innerHTML = `<span class="dev-icon">${DEV_ICONS[devKind(d.device)]}</span><div class="dev-info"><b></b><small></small></div>`;
    el.querySelector("b").textContent = d.device || "A computer (logged in before devices were shown)";
    if (d.this) el.querySelector("b").append(Object.assign(document.createElement("span"), { className: "dev-here", textContent: "This PC" }));
    el.querySelector("small").textContent = d.this ? "Using it now" : "Last used " + sfxAgo(d.used * 1000);
    el.title = [d.version ? "VaultHub " + d.version : "", d.device ? "logged in " + sfxAgo(d.since * 1000) : ""].filter(Boolean).join(", ");
    if (!d.this) {
      const out = Object.assign(document.createElement("button"), { type: "button", className: "small-button acct-logout", textContent: "Log out" });
      out.onclick = () => acctLeave(el, () => {
        acctDevices = acctDevices.filter((x) => x !== d);
        drawDevices();
        loadDevices({ what: "out", id: d.id });
      });
      el.append(out);
    }
    return el;
  }));
  $("devOutOthers").hidden = acctDevices.filter((d) => !d.this).length < 2;
}

$("devOutOthers").addEventListener("click", () => {
  acctDevices = acctDevices.filter((d) => d.this);
  drawDevices();
  loadDevices({ what: "out_others" }).then(() => note("devNote", "Logged out everywhere else.", true));
});

// ---- connected accounts (3.0): the Twitch and Google sign-ins the Live and YouTube pages use, in one place

const LINK_ICONS = {
  twitch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3 3.5 6.5V19h4v2.5h2.5l2.5-2.5h3.5l5-5V3z" fill="#a970ff"/><path d="M11 7.5v5M15.5 7.5v5" stroke="#fff" stroke-width="2"/></svg>',
  google: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="4" fill="#ff3d3d"/><path d="M10 9v6l5-3z" fill="#fff"/></svg>',
};
let acctLinks = null;

async function loadLinks() {
  const res = await api("/api/live-config", {}).catch(() => null);
  acctLinks = res && res.ok ? res.config : null;
  drawLinks();
}

function drawLinks() {
  const c = acctLinks;
  $("acctLinks").hidden = !c;
  if (!c) return;
  const rows = [
    { key: "twitch", name: "Twitch", on: c.twitchSignedIn, who: c.twitchLogin, what: "Live: chat, followers, title and game",
      signIn: () => { showTab("live"); if (typeof lvOpenSetup === "function") setTimeout(lvOpenSetup, 60); },
      signOut: () => api("/api/live-twitch-signout", {}) },
    { key: "google", name: "YouTube (Google)", on: c.google, who: c.googleName, what: "YouTube: exact channel numbers and comments",
      signIn: () => showTab("channel"),
      signOut: () => api("/api/ch-disconnect", {}) },
  ];
  setChildren($("linkList"), rows.map((r) => {
    const el = document.createElement("div");
    el.className = "link-row" + (r.on ? " on" : "");
    el.innerHTML = `<span class="link-icon">${LINK_ICONS[r.key]}</span><div class="dev-info"><b></b><small></small></div>`;
    el.querySelector("b").textContent = r.name;
    el.querySelector("small").textContent = r.on ? (r.who ? "Signed in as " + r.who : "Signed in") : "Not signed in · " + r.what;
    const b = Object.assign(document.createElement("button"), { type: "button", className: "small-button acct-quiet",
      textContent: r.on ? "Sign out" : "Sign in" });
    b.onclick = async () => {
      if (!r.on) return r.signIn();
      b.disabled = true;
      await r.signOut().catch(() => {});
      if (typeof lvLoadConfig === "function") lvLoadConfig().catch(() => {}); // the Live page sees it too
      loadLinks();
    };
    el.append(b);
    return el;
  }));
}
