// Send feedback: bug reports and wishes for the owner. The owner reads them in the Feedback inbox on the Account page.
// Uses $, api() from app.js, showTab() from images.js, sfxUser(), avatarEl(), sfxAgo(), openLogin() from sfx.js.

let feedbackKind = "bug";

function openFeedback() {
  closeMenu();
  const user = sfxUser();
  $("feedbackOut").hidden = !!user;
  $("feedbackForm").hidden = !user;
  $("feedbackThanks").hidden = true;
  $("feedbackNote").textContent = "";
  $("feedbackModal").hidden = false;
  if (user) $("feedbackText").focus();
  countFeedback();
}

function closeFeedback() { $("feedbackModal").hidden = true; }

function countFeedback() {
  const n = $("feedbackText").value.length;
  $("feedbackCount").textContent = n > 1500 ? `${2000 - n} letters left` : "";
}

$("feedbackOpen").addEventListener("click", openFeedback);
$("feedbackMenu").addEventListener("click", openFeedback);
$("libFeedbackOpen").addEventListener("click", openFeedback);
$("feedbackCancel").addEventListener("click", closeFeedback);
$("feedbackDone").addEventListener("click", closeFeedback);
$("feedbackText").addEventListener("input", () => { countFeedback(); $("feedbackNote").textContent = ""; });
$("feedbackModal").addEventListener("click", (e) => { if (e.target === $("feedbackModal")) closeFeedback(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("feedbackModal").hidden) closeFeedback(); });
$("feedbackLogin").addEventListener("click", (e) => { e.stopPropagation(); closeFeedback(); openLogin("login"); });
document.querySelectorAll("#feedbackKinds button").forEach((b) => b.addEventListener("click", () => {
  feedbackKind = b.dataset.kind;
  document.querySelectorAll("#feedbackKinds button").forEach((x) => x.classList.toggle("active", x === b));
  $("feedbackText").placeholder = { bug: "What happened? What did you click, and what did you expect?",
    idea: "What should the app do?", other: "What's on your mind?" }[feedbackKind];
}));

$("feedbackForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("feedbackSend").disabled = true;
  const res = await api("/api/sfx-feedback-send", { kind: feedbackKind, message: $("feedbackText").value })
    .catch(() => ({ ok: false, error: "That didn't send. Check your internet connection." }));
  $("feedbackSend").disabled = false;
  if (sfxLoggedOut(res)) return openFeedback();
  if (!res.ok) return note("feedbackNote", res.error);
  $("feedbackText").value = "";
  $("feedbackForm").hidden = true;
  $("feedbackThanks").hidden = false;
});

// ---- the owner's inbox

let inbox = [];
let inboxOpen = ""; // the message shown on the right
const KIND_NAMES = { bug: "Bug", idea: "Idea", other: "Other" };

async function loadInbox(request) {
  const res = await (request || api("/api/sfx-feedback-list", {})).catch(() => ({ ok: false, error: "Couldn't load the feedback." }));
  if (sfxLoggedOut(res)) return;
  $("inboxError").textContent = res.ok ? "" : res.error;
  if (!res.ok) return;
  inbox = res.feedback;
  drawInbox();
  const open = inbox.filter((f) => !f.done).length;
  if (sfxUser() && sfxUser().open_feedback !== open) {
    sfxAccount.user.open_feedback = open;
    drawSfxAccount();
  }
}

// (3.25) Like a mail app: the messages on the left, the one you picked on the right.
function drawInbox() {
  inbox.sort((a, b) => !!a.done - !!b.done || new Date(b.created_at) - new Date(a.created_at)); // the open ones first, then the newest
  $("inboxBox").hidden = !inbox.length;
  $("inboxEmpty").hidden = !!inbox.length;
  if (!inbox.length) return;
  if (!inbox.some((f) => f.id === inboxOpen)) {
    inboxOpen = inbox[0].id;
    $("inboxBox").classList.remove("reading");
  }
  const firstDone = inbox.findIndex((f) => f.done);
  const rows = inbox.map((item) => {
    const el = pfEl("button", "ibx-row" + (item.done ? " done" : "") + (item.id === inboxOpen ? " on" : ""));
    el.type = "button";
    el.dataset.id = item.id;
    const words = pfEl("span", "ibx-words"), top = pfEl("span", "ibx-top");
    top.append(pfEl("b", "", item.username), pfEl("small", "", sfxAgo(item.created_at)));
    const line = pfEl("span", "ibx-line");
    line.append(inboxKind(item), pfEl("span", "ibx-peek", item.message));
    words.append(top, line);
    el.append(avatarEl(item.avatarUrl, item.username), words);
    el.onclick = () => pickInbox(item.id, true);
    return el;
  });
  if (firstDone >= 0) rows.splice(firstDone, 0, pfEl("p", "ibx-label", "Done"));
  setChildren($("inboxList"), rows);
  drawInboxMessage();
}

function inboxKind(item) {
  return pfEl("span", "inbox-kind kind-" + item.kind, KIND_NAMES[item.kind] || "Other");
}

// reading: in a small window the message takes the list's place until you go back.
function pickInbox(id, reading) {
  inboxOpen = id;
  if (reading) $("inboxBox").classList.add("reading");
  for (const row of $("inboxList").querySelectorAll(".ibx-row")) row.classList.toggle("on", row.dataset.id === String(id));
  drawInboxMessage();
}

// Where to go when a message is done or deleted: the next open one, else stay by the top.
function nextInbox(item) {
  const open = inbox.filter((f) => !f.done && f !== item);
  const after = open.find((f) => inbox.indexOf(f) > inbox.indexOf(item));
  return (after || open[0] || inbox.find((f) => f !== item) || {}).id || "";
}

function drawInboxMessage() {
  const item = inbox.find((f) => f.id === inboxOpen);
  const back = pfEl("button", "link ibx-back", "Back to the list");
  back.type = "button";
  back.onclick = () => $("inboxBox").classList.remove("reading");

  const head = pfEl("div", "ibx-head"), who = pfEl("div", "ibx-who");
  who.append(pfEl("b", "", item.username), pfEl("small", "", sfxAgo(item.created_at) + (item.app_version ? " · version " + item.app_version : "")));
  head.append(profileLink(avatarEl(item.avatarUrl, item.username, "big"), item.username), who, inboxKind(item));

  const done = pfEl("button", "small-button" + (item.done ? " acct-quiet" : ""), item.done ? "Move back to open" : "Mark as done");
  done.type = "button";
  done.onclick = () => {
    if (!item.done) inboxOpen = nextInbox(item);
    item.done = !item.done;
    $("inboxBox").classList.remove("reading");
    drawInbox();
    loadInbox(api("/api/sfx-feedback-set", { id: item.id, done: item.done }));
  };
  const bin = pfEl("button", "small-button acct-quiet ibx-delete", "Delete");
  bin.type = "button";
  let sure = 0;
  bin.onclick = () => {
    if (!sure) { // the first click only asks
      bin.textContent = "Really delete?";
      bin.classList.add("sure");
      sure = setTimeout(() => { sure = 0; bin.textContent = "Delete"; bin.classList.remove("sure"); }, 4000);
      return;
    }
    clearTimeout(sure);
    inboxOpen = nextInbox(item);
    inbox = inbox.filter((f) => f !== item);
    $("inboxBox").classList.remove("reading");
    drawInbox();
    loadInbox(api("/api/sfx-feedback-set", { id: item.id, remove: true }));
  };
  const actions = pfEl("div", "ibx-actions");
  actions.append(done, bin);

  const box = $("inboxMessage"), changed = box.dataset.id !== String(item.id);
  box.dataset.id = item.id;
  box.replaceChildren(back, head, pfEl("p", "ibx-text", item.message), actions);
  if (changed) { // a new message slides in, the same one drawn again doesn't
    box.classList.remove("ibx-in");
    void box.offsetWidth;
    box.classList.add("ibx-in");
  }
}

$("libInboxOpen").addEventListener("click", () => {
  showTab("account");
  acctPane("inbox");
});
