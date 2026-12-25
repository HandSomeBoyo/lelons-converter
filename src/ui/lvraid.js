// (3.25) Raid helper: near the end of a stream, the friends who are live on Twitch right now, with a Raid button.
// And after someone raids you, the toast gets a Shout out button (lvToast in livecon.js).
const LVRD = { busy: "", done: "", msg: "" };

function lvRaidFriends() {
  const me = String((LV.cfg && (LV.cfg.twitchLogin || LV.cfg.twitch)) || "").toLowerCase();
  return (typeof liveNow !== "undefined" ? liveNow : [])
    .filter((f) => f.kind === "twitch" || /twitch\.tv\//i.test(f.url || ""))
    .map((f) => ({ ...f, login: String((/twitch\.tv\/([A-Za-z0-9_]+)/i.exec(f.url || "") || [])[1] || f.channel || f.username || "").toLowerCase() }))
    .filter((f) => f.login && f.login !== me)
    .sort((a, b) => (b.viewers || 0) - (a.viewers || 0));
}

function lvDrawRaid() {
  const box = $("lvRaid");
  if (!box) return;
  const s = LV.state || {}, tw = s.twitch || {};
  const friends = lvRaidFriends();
  const live = !!(LV.cfg && LV.cfg.twitch && (tw.live || s.session));
  box.hidden = !(live && friends.length);
  if (box.hidden) return;
  const mins = (t) => t ? Math.max(1, Math.round((Date.now() / 1000 - t) / 60)) : 0;
  const html = `<h3>Raid a friend<span class="sp"></span><span class="lv-muted" style="font-weight:500">${friends.length} live now</span></h3>
    <div class="lvr-list">${friends.slice(0, 5).map((f) => `
      <div class="lvr-row">
        <span class="lvr-face">${f.avatarUrl ? `<img alt="" src="${lvEsc(f.avatarUrl)}">` : lvEsc(f.username.slice(0, 1).toUpperCase())}</span>
        <span class="lvr-who"><b>${lvEsc(f.username)}</b><small>${lvEsc(f.title || "Live")}${f.viewers != null ? ` · ${lvNum(f.viewers)} watching` : ""}${f.started ? ` · ${mins(f.started) >= 60 ? Math.floor(mins(f.started) / 60) + " h" : mins(f.started) + " min"} in` : ""}</small></span>
        <button type="button" class="${LVRD.done === f.login ? "ghost-button" : "small-button"} lvr-go" data-login="${lvEsc(f.login)}" ${LVRD.busy ? "disabled" : ""}>${LVRD.busy === f.login ? "Starting..." : LVRD.done === f.login ? "Raiding" : "Raid"}</button>
      </div>`).join("")}</div>
    ${LVRD.msg ? `<p class="lva-msg">${lvEsc(LVRD.msg)}</p>` : `<p class="lv-muted">Twitch counts down 10 seconds, then sends your viewers over. End your stream in OBS after.</p>`}`;
  if (box.dataset.html === html) return;
  box.dataset.html = html;
  box.innerHTML = html;
  box.querySelectorAll(".lvr-go").forEach((b) => b.addEventListener("click", () => lvRaid(b.dataset.login)));
}

async function lvRaid(login) {
  if (LVRD.busy) return;
  LVRD.busy = login; LVRD.msg = ""; lvDrawRaid();
  const res = await api("/api/live-tw-raid", { login }).catch(() => null);
  LVRD.busy = "";
  if (res && res.ok) { LVRD.done = login; LVRD.msg = `Raid on its way to ${login}. Twitch shows a Raid Now button on your stream page if you want it sooner.`; }
  else LVRD.msg = (res && res.error) || "Couldn't reach Twitch.";
  lvDrawRaid();
}

async function lvShoutout(login, btn) {
  btn.disabled = true;
  btn.textContent = "...";
  const res = await api("/api/live-tw-shoutout", { login }).catch(() => null);
  btn.textContent = res && res.ok ? "Done" : "Couldn't";
  if (!(res && res.ok)) lvToast({ emoji: "⚠️", title: "Couldn't shout out " + login, text: (res && res.error) || "" });
}
