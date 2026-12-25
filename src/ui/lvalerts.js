// (3.0) The Alerts page: alerts that pop up ON your stream, like StreamElements. A picture (your GIF, or a big
// emoji), text like "frostbyte_ is now following!" and a sound. OBS shows them through a Browser Source
// (streamoverlay.py serves the page; "Add to OBS" puts it in every scene). Below: two small sounds just for
// you in VaultHub (a word in chat, a first-time chatter).
// Uses $, api(), LV, LV_ICONS, LV_TONES, lvEsc, lvAlerts/lvSaveAlerts, lvMyWords, lvSound, lvTone, lvToast, lvPads.

const LVA_ORDER = [["follow", "tw"], ["sub", "tw"], ["gift", "tw"], ["raid", "tw"], ["bits", "tw"], ["superchat", "yt"], ["member", "yt"]];
const LVA_SOUNDS = { fanfare: "Fanfare", levelup: "Level up", coins: "Coins", chime: "Chime", ding: "Soft ding", pop: "Pop", none: "No sound" };
const LVA_COLORS = ["#ffcf3f", "#b495ff", "#ff7ab8", "#5ee38f", "#5cc8ff", "#ffffff"];
const LVA_SAMPLE = {
  follow: { name: "frostbyte_" }, sub: { name: "pixelpete", months: 3, message: "Love the streams!" }, gift: { name: "grumpygoat", amount: 5 },
  raid: { name: "BigStreamer", amount: 48 }, bits: { name: "nightowl_k", amount: 500, message: "cheer500 great play" },
  superchat: { name: "Kari", money: "NOK 50", message: "Hi from Bergen!" }, member: { name: "Tor" },
};
const LVAS = { ov: null, sel: "follow", busy: false, error: "", obsMsg: "", peek: true };  // (3.22.0) the preview shows from the start

async function lvaLoad() {
  const [res, chat] = await Promise.all([api("/api/live-ov", {}).catch(() => null), api("/api/live-chat-ov", {}).catch(() => null)]);
  if (res && res.ok) LVAS.ov = res.ov;
  if (chat && chat.ok) LVAS.chat = chat.chat;
  return LVAS.ov;
}
async function lvaSet(change) {
  const res = await api("/api/live-ov-set", change).catch(() => null);
  if (res && res.ok) LVAS.ov = res.ov;
  else lvToast({ emoji: "⚠️", title: "Couldn't save that", text: (res && res.error) || "" });
}

// The overlay on your stream: is an alert of this kind on? (lvAlertFor then stays quiet in VaultHub)
function lvaOnStream(kind) {
  const k = kind === "sticker" ? "superchat" : kind;
  return !!(LVAS.ov && LVAS.ov.prefs.kinds[k] && LVAS.ov.prefs.kinds[k].on);
}

// The preview card only shows once you press ▶ (and goes away with Hide)
function lvaPreview(kind, open) {
  const f = $("lvaFrame"), ov = LVAS.ov;
  if (!f || !ov) return;
  const stage = f.closest(".lva-stage");
  if (stage && !stage.classList.contains("played")) stage.classList.add("played");
  if (stage && typeof VHM !== "undefined") VHM.pop(stage, { from: .97, dur: 420 });
  const kinds = {};
  for (const [k, v] of Object.entries(ov.prefs.kinds)) kinds[k] = { ...v, emoji: ov.kinds[k].emoji };
  f.contentWindow.postMessage({ type: "vh-alert", kinds, style: { color: ov.prefs.color, seconds: ov.prefs.seconds, volume: ov.prefs.volume, tts: ov.prefs.tts },
    alert: { kind, amount: 0, months: 0, to: "", money: "", message: "", ...LVA_SAMPLE[kind] } }, "*");
}

function lvaFileName(name) {
  if (!name) return "";
  return name.replace(/^[a-z]+-(sound|picture)-\d+/, "Your file");
}

// (3.25) Overlays: one list on the left (every alert, the input overlay, chat on stream and the two sounds just for
// you), and the one you picked on the right, with its preview always there. The Input overlay page (lvinput.js)
// shows the same list, so the two read as one page.
function lvoNavItems() {
  const ov = LVAS.ov, a = lvAlerts();
  const base = ov && ov.url ? ov.url.replace(/\/alerts$/, "") : "";
  const pic = (k) => {
    const pk = ov && ov.prefs.kinds[k];
    if (pk && pk.picture && !/\.(webm|mp4)$/i.test(pk.picture)) return `<img alt="" src="${lvEsc(base)}/alerts/media/${lvEsc(pk.picture)}">`;
    return ov ? ov.kinds[k].emoji : "";
  };
  const groups = [["Alerts", LVA_ORDER.map(([k, plat]) => ({ id: k, ico: pic(k), name: ov ? ov.kinds[k].name : k, plat, on: !!(ov && ov.prefs.kinds[k].on) }))],
    ["On screen", [{ id: "input", ico: "⌨️", name: "Input overlay", state: LVIS.st ? (LVIS.st.watching ? "In OBS" : "") : "" },
      { id: "chat", ico: "💬", name: "Chat on stream", state: LVAS.chat && LVAS.chat.watching ? "In OBS" : "" }]],
    ["Just for you", [{ id: "keyword", ico: "🔔", name: "A word in chat", on: a.keyword.on }, { id: "first", ico: "👋", name: "First-time chatter", on: a.first.on }]]];
  return groups;
}
function lvoSelected() { return !$("lvinputTab").hidden ? "input" : LVAS.sel || "follow"; }
function lvoDrawNav() {
  const sel = lvoSelected();
  const html = lvoNavItems().map(([title, items]) => `<div class="lvo-grp">${title}</div>` + items.map((it) => `
    <div class="lvo-row ${it.id === sel ? "sel" : ""} ${it.on === false ? "off" : ""}" data-id="${it.id}" role="button" tabindex="0">
      <span class="lvo-ico">${it.ico}</span><span class="lvo-name">${lvEsc(it.name)}${it.plat ? ` <span class="lv-tiny ${it.plat}">${LV_ICONS[it.plat]}</span>` : ""}</span>
      ${"on" in it ? `<label class="check lvo-sw" title="On or off"><input type="checkbox" ${it.on ? "checked" : ""}></label>` : it.state ? `<span class="lvo-state">${it.state}</span>` : ""}
    </div>`).join("")).join("");
  document.querySelectorAll(".lvo-nav").forEach((nav) => {
    if (nav.dataset.html === html) { lvoNavPill(nav); return; }
    nav.innerHTML = html;
    nav.dataset.html = html;
    lvoNavPill(nav);
    nav.querySelectorAll(".lvo-row").forEach((row) => {
      const id = row.dataset.id;
      const go = () => {
        if (id === "input") return showTab("lvinput");
        LVAS.sel = id;
        LVAS.autoPlay = id;
        if ($("lvalertsTab").hidden) showTab("lvalerts"); else lvDrawAlerts();
      };
      row.addEventListener("click", (e) => { if (!e.target.closest(".lvo-sw")) go(); });
      row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      row.querySelector(".lvo-sw input")?.addEventListener("change", async (e) => {
        row.classList.toggle("off", !e.target.checked);
        if (id === "keyword" || id === "first") { const x = lvAlerts(); x[id].on = e.target.checked; lvSaveAlerts(x); lvoDrawNav(); if (LVAS.sel === id || LVAS.sel === "you") lvDrawAlerts(); return; }
        await lvaSet({ kinds: { [id]: { on: e.target.checked } } });
        lvoDrawNav();
        if (LVAS.sel === id) lvDrawAlerts();
      });
    });
  });
}
// (3.25) The highlight glides to the one you picked, also when you come over from the other Overlays page
function lvoNavPill(nav) {
  if (typeof LVMO === "undefined" || nav.closest(".tab-page")?.hidden) return;
  nav._lvmPill = LVAS.pill;
  LVMO.pill(nav, nav.querySelector(".lvo-row.sel"), "lvo-pill", (to) => { LVAS.pill = to; });
}
// The editor slides in a little when you pick another one
function lvoSwap() {
  const pane = $("lvAlerts");
  if (pane && typeof VHM !== "undefined" && !VHM.calm()) pane.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.2, .8, .2, 1)" });
}

function lvDrawAlerts() {
  if (!LVAS.ov) {
    $("lvAlerts").innerHTML = `<p class="lv-muted">Loading...</p>`;
    lvaLoad().then(() => { if (LVAS.ov) lvDrawAlerts(); });
    return;
  }
  if (!LVIS.st && typeof lvisLoad === "function") lvisLoad().then(() => lvoDrawNav());
  lvoDrawNav();
  const ov = LVAS.ov, p = ov.prefs, a = lvAlerts();
  const sel = LVAS.sel || "follow";
  if (sel === "chat") { $("lvAlerts").innerHTML = lvaChatCard() + lvaObsHelp(); lvaChatWire(); return; }
  if (sel === "keyword" || sel === "first") { $("lvAlerts").innerHTML = lvaYouCard(a); lvaYouWire(); return; }
  const k = LVA_ORDER.some(([x]) => x === sel) ? sel : "follow";
  const plat = LVA_ORDER.find(([x]) => x === k)[1];
  const pk = p.kinds[k], info = ov.kinds[k];
  const base = ov.url ? ov.url.replace(/\/alerts$/, "") : "";
  const soundOptions = (cur) => Object.entries(LVA_SOUNDS).map(([kk, n]) => `<option value="${kk}" ${cur === kk ? "selected" : ""}>${n}</option>`).join("")
    + (/\./.test(cur) ? `<option value="${lvEsc(cur)}" selected>Your sound</option>` : "") + `<option value="__file">Use my own sound...</option>`;
  $("lvAlerts").innerHTML = `
    <div class="lv-card lvo-ed ${pk.on ? "" : "off"}" data-k="${k}">
      <div class="lvo-ed-head">
        <span class="lva-pic">${pk.picture ? /\.(webm|mp4)$/i.test(pk.picture) ? `<video src="${lvEsc(base)}/alerts/media/${lvEsc(pk.picture)}" muted></video>` : `<img alt="" src="${lvEsc(base)}/alerts/media/${lvEsc(pk.picture)}">` : info.emoji}</span>
        <div class="words"><h3>${lvEsc(info.name)} <span class="lv-tiny ${plat}">${LV_ICONS[plat]}</span></h3><small>${pk.on ? (ov.watching ? "On, showing in OBS" : "On") : "Off: this one won't show"}</small></div>
        <span class="sp"></span>
        <label class="check" title="On or off"><input type="checkbox" class="lva-on" ${pk.on ? "checked" : ""}></label>
      </div>
      <div class="lva-stage"><iframe id="lvaFrame" title="Alert preview" allow="autoplay" src="${lvEsc(ov.url)}?preview=1"></iframe>
        <span class="lva-idle"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>Press Preview to see it here</span></div>
      <div class="lvo-acts">
        <button type="button" class="small-button lva-try"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>Preview</button>
        <button type="button" class="ghost-button lva-obs" title="Show this alert in OBS now (on stream too, if you're live)">Test in OBS</button>
        <span class="sp"></span><span class="lv-muted">Only you see the preview</span>
      </div>
      <div class="lva-edit-box">
        <label class="fx-field"><span>What it says <i>${k === "gift" ? "{name} {subs}" : k === "raid" || k === "bits" ? "{name} {amount}" : k === "superchat" ? "{name} {money}" : k === "sub" ? "{name} {months}" : "{name}"} fill in by themselves</i></span>
          <span class="input"><input class="lva-text" maxlength="120" value="${lvEsc(pk.text)}" spellcheck="false"></span></label>
        <div class="lva-two">
          <div class="fx-field"><span>Picture</span>
            <div class="lva-filerow"><span class="lva-file">${pk.picture ? "Your picture" : `Emoji ${info.emoji}`}</span>
              <button type="button" class="ghost-button lva-pick" data-what="picture">${pk.picture ? "Change" : "Use a GIF"}</button>
              ${pk.picture ? `<button type="button" class="link lva-unpic">Back to emoji</button>` : ""}</div></div>
          <div class="fx-field"><span>Sound</span>
            <div class="lva-filerow"><select class="lv-snd lva-snd">${soundOptions(pk.sound)}</select>
              <input type="range" class="volume-slider lva-vol" min="0" max="100" value="${pk.volume}" title="This alert's volume"></div></div>
        </div>
        <form class="lva-link"><span class="input"><input class="lva-link-in" placeholder="Or paste a link to a GIF or sound (Giphy, Tenor...)" spellcheck="false"></span>
          <button type="submit" class="ghost-button" ${LVAS.linking ? "disabled" : ""}>${LVAS.linking ? "Getting it..." : "Use it"}</button></form>
        <div class="lva-row-actions"><button type="button" class="link lva-reset">Use the standard text</button></div>
      </div>
    </div>
    <div class="lv-card">
      <h3>Every alert<span class="sp"></span><span class="lv-muted" style="font-weight:500">the same for all of them</span></h3>
      <div class="lva-set"><span>Name color</span><span class="sp"></span><span class="lva-colors">${LVA_COLORS.map((c) => `<button type="button" class="${p.color.toLowerCase() === c ? "on" : ""}" data-c="${c}" style="--c:${c}" title="${c}"></button>`).join("")}</span></div>
      <div class="lva-set"><span>On screen for</span><span class="sp"></span><input type="range" class="volume-slider" id="lvaSecs" min="3" max="15" value="${p.seconds}"><b id="lvaSecsN">${p.seconds} s</b></div>
      <div class="lva-set"><span>Volume</span><span class="sp"></span><input type="range" class="volume-slider" id="lvaVol" min="0" max="100" value="${p.volume}"><b id="lvaVolN">${p.volume}%</b></div>
      <div class="lva-set"><span class="words"><b>Read messages out loud</b><small>Messages with subs, bits and Super Chats</small></span><span class="sp"></span>
        <label class="check"><input type="checkbox" id="lvaTts" ${p.tts ? "checked" : ""}></label></div>
    </div>
    <div class="lv-card">
      <h3>In OBS<span class="sp"></span>${ov.watching ? `<span class="lva-ok">Showing</span>` : ""}</h3>
      ${ov.watching || LVAS.added ? `<p class="lv-muted">${ov.watching ? "OBS shows your alerts in every scene." : "Added to OBS."} Move or resize the <b>VaultHub alerts</b> source in OBS if you like.</p>
          <button type="button" class="link" id="lvaAdd" ${LVAS.busy ? "disabled" : ""}>${LVAS.busy ? "Fixing..." : "Can't hear the sounds? Fix it"}</button>`
        : `<p class="lv-muted">One click puts the alerts in all your OBS scenes. OBS needs to be open.</p>
          <button type="button" class="small-button" id="lvaAdd" ${LVAS.busy ? "disabled" : ""}>${LVAS.busy ? "Adding..." : "Add to OBS"}</button>`}
      ${LVAS.obsMsg ? `<p class="lva-msg">${lvEsc(LVAS.obsMsg)}</p>` : ""}
      <details class="lv-more-box"><summary>Add it yourself instead</summary>
        <ol class="lv-steps"><li>In OBS, press <b>+</b> under Sources and pick <b>Browser</b>.</li>
          <li>Paste this as the URL, with width <b>1920</b> and height <b>1080</b>:</li></ol>
        <div class="lv-row"><label class="input" style="flex:1"><input readonly value="${lvEsc(ov.url)}" id="lvaUrl"></label><button type="button" class="ghost-button" id="lvaCopy">Copy</button></div>
        <ol class="lv-steps" start="3"><li>Tick <b>Control audio via OBS</b>, so the sounds reach your stream.</li>
          <li>To hear them yourself: right-click the source in the Audio Mixer, pick <b>Advanced Audio Properties</b> and set <b>Audio Monitoring</b> to <b>Monitor and Output</b>.</li></ol>
      </details>
    </div>
    <input type="file" id="lvaFile" hidden>`;
  lvaWire(k);
  if (LVAS.autoPlay === k) { LVAS.autoPlay = ""; $("lvaFrame").addEventListener("load", () => setTimeout(() => lvaPreview(k), 250), { once: true }); }
  // The preview is the real 1920 x 1080 page, made small
  const stage = document.querySelector("#lvAlerts .lva-stage");
  const fit = () => { if ($("lvaFrame")) $("lvaFrame").style.transform = `scale(${stage.clientWidth / 1920})`; };
  // (4.0) No fit() right here: the ResizeObserver fits it once the page is laid out, before it's painted
  if (LVAS.fitter) LVAS.fitter.disconnect();
  LVAS.fitter = new ResizeObserver(fit);
  LVAS.fitter.observe(stage);
}

// Chat on stream: the "add it yourself" help is on the card itself, so nothing more here
function lvaObsHelp() { return ""; }

function lvaYouCard(a) {
  return `<div class="lv-card">
    <h3>Just for you<span class="sp"></span><span class="lv-muted" style="font-weight:500">plays in VaultHub, not on stream</span></h3>
    ${[["keyword", "🔔", "A word shows up in chat", "Your name always counts"], ["first", "👋", "Someone chats for the first time", "Twitch"]].map(([k, emo, name, sub]) => `
      <div class="lv-rule ${a[k].on ? "" : "off"}" data-k="${k}">
        <span class="ico">${emo}</span><div class="words"><b>${name}</b><small>${sub}</small></div><span class="sp"></span>
        <select class="lv-snd" title="Sound">${Object.entries(LV_TONES).map(([t, n]) => `<option value="${t}" ${a[k].sound === t ? "selected" : ""}>${n}</option>`).join("")}</select>
        <label class="check"><input type="checkbox" ${a[k].on ? "checked" : ""}></label>
      </div>
      ${k === "keyword" ? `<div class="lv-kw" id="lvWords">${a.words.map((w, i) => `<span class="lv-chip">${lvEsc(w)}<button type="button" data-i="${i}" title="Remove">×</button></span>`).join("")}<form id="lvWordForm"><input id="lvWordIn" placeholder="+ Add a word" maxlength="40"></form></div>` : ""}`).join("")}
  </div>`;
}
function lvaYouWire() {
  const box = $("lvAlerts");
  box.querySelectorAll(".lv-rule").forEach((row) => {
    const k = row.dataset.k;
    row.querySelector("input[type=checkbox]").onchange = (e) => { const x = lvAlerts(); x[k].on = e.target.checked; lvSaveAlerts(x); row.classList.toggle("off", !e.target.checked); lvoDrawNav(); };
    row.querySelector("select").onchange = (e) => { const x = lvAlerts(); x[k].sound = e.target.value; lvSaveAlerts(x); lvSound(e.target.value, x.volume); };
  });
  $("lvWords").onclick = (e) => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    const x = lvAlerts();
    x.words.splice(+b.dataset.i, 1);
    lvSaveAlerts(x);
    lvDrawAlerts();
  };
  $("lvWordForm").onsubmit = (e) => {
    e.preventDefault();
    const w = $("lvWordIn").value.trim();
    if (!w) return;
    const x = lvAlerts();
    if (!x.words.includes(w) && x.words.length < 30) x.words.push(w);
    lvSaveAlerts(x);
    lvDrawAlerts();
    $("lvWordIn").focus();
  };
}

function lvaWire(k) {
  const r = document.querySelector("#lvAlerts .lvo-ed");
  r.querySelector(".lva-on").onchange = async (e) => { r.classList.toggle("off", !e.target.checked); await lvaSet({ kinds: { [k]: { on: e.target.checked } } }); lvDrawAlerts(); };
  r.querySelector(".lva-try").onclick = () => lvaPreview(k, true);
  r.querySelector(".lva-obs").onclick = (e) => lvaTestObs(k, e.currentTarget);
  const text = r.querySelector(".lva-text");
  text.onchange = async () => { await lvaSet({ kinds: { [k]: { text: text.value } } }); lvDrawAlerts(); lvaPreview(k); };
  r.querySelector(".lva-reset").onclick = async () => { await lvaSet({ kinds: { [k]: { text: "" } } }); lvDrawAlerts(); lvaPreview(k); };
  r.querySelector(".lva-snd").onchange = async (e) => {
    if (e.target.value === "__file") return lvaPick(k, "sound");
    await lvaSet({ kinds: { [k]: { sound: e.target.value } } });
    lvaPreview(k);
  };
  r.querySelector(".lva-vol").onchange = async (e) => { await lvaSet({ kinds: { [k]: { volume: +e.target.value } } }); lvaPreview(k); };
  r.querySelector(".lva-pick").onclick = () => lvaPick(k, "picture");
  r.querySelector(".lva-link").onsubmit = async (e) => {
    e.preventDefault();
    const url = r.querySelector(".lva-link-in").value.trim();
    if (!url || LVAS.linking) return;
    LVAS.linking = true; lvDrawAlerts();
    const res = await api("/api/live-ov-link", { kind: k, what: "auto", url }).catch(() => null);
    LVAS.linking = false;
    if (!res || !res.ok) lvToast({ emoji: "⚠️", title: "Couldn't use that link", text: (res && res.error) || "" });
    await lvaLoad();
    lvDrawAlerts();
    if (res && res.ok) lvaPreview(k);
  };
  r.querySelector(".lva-unpic")?.addEventListener("click", async () => { await lvaSet({ kinds: { [k]: { picture: "" } } }); lvDrawAlerts(); lvaPreview(k); });
  // OBS
  $("lvaAdd")?.addEventListener("click", async () => {
    LVAS.busy = true; LVAS.obsMsg = ""; lvDrawAlerts();
    const res = await api("/api/live-ov-obs", {}).catch(() => null);
    LVAS.busy = false;
    LVAS.added = !!(res && res.ok);
    LVAS.obsMsg = res && res.ok ? `Done! The alerts are in ${res.obs.scenes === 1 ? "your scene" : `all ${res.obs.scenes} scenes`}. To see one, press Test in OBS.` : (res && res.error) || "Couldn't reach OBS.";
    await lvaLoad();
    lvDrawAlerts();
    setTimeout(async () => { await lvaLoad(); if (!$("lvalertsTab").hidden) lvDrawAlerts(); }, 4000);
  });
  $("lvaTts").onchange = async (e) => { await lvaSet({ tts: e.target.checked }); if (e.target.checked) lvaPreview("sub"); };
  $("lvaCopy").onclick = () => { navigator.clipboard.writeText($("lvaUrl").value).catch(() => {}); $("lvaCopy").textContent = "Copied"; };
  // Every alert
  $("lvAlerts").querySelectorAll(".lva-colors button").forEach((b) => { b.onclick = async () => { await lvaSet({ color: b.dataset.c }); lvDrawAlerts(); lvaPreview(k); }; });
  $("lvaSecs").oninput = (e) => { $("lvaSecsN").textContent = e.target.value + " s"; };
  $("lvaSecs").onchange = async (e) => { await lvaSet({ seconds: +e.target.value }); lvaPreview(k); };
  $("lvaVol").oninput = (e) => { $("lvaVolN").textContent = e.target.value + "%"; };
  $("lvaVol").onchange = async (e) => { await lvaSet({ volume: +e.target.value }); lvaPreview(k); };
}

// (3.4.0) Your chat on stream: its own Browser Source ("VaultHub chat"), put in the scene OBS shows now
function lvaChatCard() {
  const ch = LVAS.chat;
  if (!ch) return "";
  const l = ch.look;
  const seg = (id, opts, cur) => `<span class="lv-seg" id="${id}">${opts.map(([v, n]) => `<button type="button" data-v="${v}" class="${String(cur) === String(v) ? "on" : ""}">${n}</button>`).join("")}</span>`;
  return `<div class="lv-card" id="lvaChat">
    <h3>Chat on your stream<span class="sp"></span>${ch.watching ? `<span class="lva-ok">Showing</span>` : ""}</h3>
    <p class="lv-muted">Your Twitch and YouTube chat as a box in OBS. New messages slide in at the bottom.</p>
    <div class="lva-chat-prev"><iframe title="Chat preview" src="${lvEsc(ch.url)}?demo=1" tabindex="-1"></iframe></div>
    <div class="lva-set"><span>Text size</span><span class="sp"></span>${seg("lvaChatSize", [["s", "Small"], ["m", "Medium"], ["l", "Big"]], l.size)}</div>
    <div class="lva-set"><span>Fade out messages after</span><span class="sp"></span><span class="lvgc-secs ${l.fade ? "" : "off"}"><input type="number" id="lvaChatSecs" min="1" max="3600" value="${l.fade || 10}" ${l.fade ? "" : "disabled"}>s</span><label class="check"><input type="checkbox" id="lvaChatFadeOn" ${l.fade ? "checked" : ""}></label></div>
    <div class="lva-set"><span>Dark box behind each message</span><span class="sp"></span><label class="check"><input type="checkbox" id="lvaChatBox" ${l.box ? "checked" : ""}></label></div>
    <div class="lva-row-actions" style="margin-top:8px">
      <button type="button" class="${ch.watching ? "ghost-button" : "small-button"}" id="lvaChatAdd">${ch.watching ? "Add to this scene too" : "Add to OBS"}</button>
      <span class="sp"></span><button type="button" class="link" id="lvaChatCopy" title="${lvEsc(ch.url)}">Copy its link</button></div>
    ${LVAS.chatMsg ? `<p class="lva-msg">${lvEsc(LVAS.chatMsg)}</p>` : ""}
  </div>`;
}

function lvaChatWire() {
  if (!$("lvaChat")) return;
  const look = (change) => {
    const f = document.querySelector(".lva-chat-prev iframe");
    api("/api/live-chat-ov-set", change).then((res) => {
      if (!res || !res.ok) return;
      LVAS.chat = res.chat;
      if (f && f.contentWindow) f.contentWindow.postMessage({ type: "vh-chat-look", look: res.chat.look }, "*");
    }).catch(() => {});
  };
  for (const [id, key] of [["lvaChatSize", "size"]]) {
    $(id).onclick = (e) => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      look({ [key]: key === "fade" ? +b.dataset.v : b.dataset.v });
    };
  }
  $("lvaChatBox").onchange = (e) => look({ box: e.target.checked });
  // (3.6.0) Any number of seconds, and the messages fade out smoothly
  const secs = () => Math.max(1, Math.min(3600, Math.round(Number($("lvaChatSecs").value) || 10)));
  $("lvaChatFadeOn").onchange = (e) => {
    $("lvaChatSecs").disabled = !e.target.checked;
    $("lvaChatSecs").parentElement.classList.toggle("off", !e.target.checked);
    look({ fade: e.target.checked ? secs() : 0 });
  };
  $("lvaChatSecs").onchange = () => { $("lvaChatSecs").value = secs(); look({ fade: secs() }); };
  $("lvaChatCopy").onclick = () => { navigator.clipboard.writeText(LVAS.chat.url).catch(() => {}); $("lvaChatCopy").textContent = "Copied"; };
  $("lvaChatAdd").onclick = async () => {
    $("lvaChatAdd").disabled = true;
    $("lvaChatAdd").textContent = "Adding...";
    const res = await api("/api/live-chat-ov-obs", {}).catch(() => null);
    LVAS.chatMsg = res && res.ok ? `Added to "${res.obs.scene}". Drag and resize it in OBS. To add it to another scene, switch to it in OBS and press this again.`
      : (res && res.error) || "Couldn't reach OBS.";
    await lvaLoad();
    lvDrawAlerts();
  };
}

// (3.4.0) "Test in OBS" on each alert: sends a pretend one to the alerts page in OBS
async function lvaTestObs(kind, btn) {
  const res = await api("/api/live-ov-test", { kind }).catch(() => null);
  const ok = res && res.ok;
  btn.textContent = !ok ? "Couldn't send" : LVAS.ov && LVAS.ov.watching ? "Sent ✓" : "OBS isn't showing alerts";
  btn.classList.toggle("bad", !(ok && LVAS.ov && LVAS.ov.watching));
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { btn.textContent = "Test in OBS"; btn.classList.remove("bad"); }, 2500);
}

function lvaPick(kind, what) {
  const input = $("lvaFile");
  input.accept = what === "sound" ? ".mp3,.wav,.ogg,.m4a,audio/*" : ".gif,.png,.jpg,.jpeg,.webp,.webm,.mp4";
  input.value = "";
  input.onchange = async () => {
    const f = input.files[0];
    if (!f) return lvDrawAlerts();
    const res = await fetch("/api/live-ov-file", { method: "POST", body: f,
      headers: { "X-File-Name": encodeURIComponent(f.name), "X-Alert-Kind": kind, "X-Alert-What": what } }).then((r) => r.json()).catch(() => null);
    if (!res || !res.ok) lvToast({ emoji: "⚠️", title: "Couldn't use that file", text: (res && res.error) || "" });
    await lvaLoad();
    lvDrawAlerts();
    lvaPreview(kind);
  };
  input.oncancel = () => lvDrawAlerts();
  input.click();
}

// Keep "Showing in OBS" fresh while the page is open
setInterval(async () => {
  if (!$("lvalertsTab") || $("lvalertsTab").hidden || !LVAS.ov || LVAS.busy) return;
  const was = LVAS.ov.watching;
  await lvaLoad();
  if (LVAS.ov && LVAS.ov.watching !== was && !$("lvalertsTab").hidden && !document.activeElement?.closest?.("#lvAlerts")) lvDrawAlerts();
}, 5000);
lvaLoad();
