// (4.0) Remote: a friend helps you. When a friend presses Connect on their Remote page, you get a pop-up
// here (on any page, for everyone): their code, "only look" or "look and use my mouse and keys", and
// Allow this time or Decline. While they help, a yellow bar at the top lets you change your mind or stop.
// Nothing is kept: the next time they have to ask again (see remote.help_allow and lelons_remote_help).

const rhp = { timer: 0, shown: "", answered: new Set(), here: null, control: true };

async function rhpLoop() {
  clearTimeout(rhp.timer);
  let wait = 15000; // (every open VaultHub asks this, so not too often)
  const me = typeof sfxUser === "function" && sfxUser();
  if (me) {
    const res = await rdPost("/api/remote-help-check");
    if (res.ok) {
      const ask = (res.asks || []).find((a) => a.status === "asked" && !rhp.answered.has(a.id));
      if (ask && rhp.shown !== ask.id) rhpAsk(ask);
      if (!ask && rhp.shown) rhpClose();
      rhpBar(res.here || null);
      if (ask || res.here) wait = 2000;
    } else wait = rhp.here ? 2000 : 60000; // (no internet, or the server doesn't have this yet)
  } else if (rhp.here) rhpBar(null);
  rhp.timer = setTimeout(rhpLoop, wait);
}

function rhpClose() {
  const m = document.getElementById("rhpModal");
  if (m) m.remove();
  rhp.shown = "";
}

async function rhpAsk(ask) {
  rhpClose();
  rhp.shown = ask.id;
  rhp.control = ask.control !== false;
  const n = rdEsc(ask.helper);
  const code = await rdHelpCode(ask.key);
  const m = document.createElement("div");
  m.className = "rd-modal rhp-modal"; m.id = "rhpModal";
  const opt = (ctl, title, small) => `<button type="button" class="rhp-opt${rhp.control === ctl ? " on" : ""}" data-ctl="${ctl}"><i></i><span><b>${title}</b><small>${small}</small></span></button>`;
  m.innerHTML = `<div class="rd-dlg rhp-dlg" role="dialog">
      ${ask.avatarUrl ? `<img class="rd-av big" src="${rdEsc(ask.avatarUrl)}" alt="">` : `<span class="rd-av big">${n.slice(0, 1).toUpperCase()}</span>`}
      <h2>${n} wants to help you</h2>
      <p>Only allow it if you asked ${n} for help. The code on ${n}'s screen:</p>
      ${rdCodeHtml(code)}
      ${opt(false, "Only see my screen", "They watch, you click.")}
      ${ask.control !== false ? opt(true, "See and use my mouse and keys", "You can take it back any time.") : ""}
      <div class="rd-acts"><button type="button" class="ghost-button" id="rhpNo">Decline</button><button type="button" class="convert" id="rhpYes">Allow this time</button></div>
      <p class="rd-small-note rhp-left" id="rhpLeft">Closes by itself in 60 s if you don't answer.</p></div>`;
  document.body.appendChild(m);
  m.querySelectorAll("[data-ctl]").forEach((b) => b.addEventListener("click", () => {
    rhp.control = b.dataset.ctl === "true";
    m.querySelectorAll("[data-ctl]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  const answer = async (yes) => {
    rhp.answered.add(ask.id);
    m.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    let key = "";
    if (yes) {
      try { key = (await rdKeys("host")).pub; } catch (e) { yes = false; }
    }
    await rdPost("/api/remote-help-answer", { id: ask.id, yes, control: rhp.control, key, helperKey: ask.key, peer: ask.helper });
    rhpClose();
    if (yes) rhpLoop();
  };
  m.querySelector("#rhpNo").addEventListener("click", () => answer(false));
  m.querySelector("#rhpYes").addEventListener("click", () => answer(true));
  const until = Date.now() + 60000;
  const tick = setInterval(() => {
    const left = document.getElementById("rhpLeft");
    if (!left || rhp.shown !== ask.id) return clearInterval(tick);
    const s = Math.max(0, Math.round((until - Date.now()) / 1000));
    left.textContent = `Closes by itself in ${s} s if you don't answer.`;
    if (!s) { clearInterval(tick); answer(false); }
  }, 1000);
}

// The yellow bar while a friend helps you (or is about to).
function rhpBar(here) {
  rhp.here = here;
  let bar = document.getElementById("rhpBar");
  if (!here) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "rhpBar"; bar.className = "rhp-bar";
    document.body.appendChild(bar);
  }
  const n = rdEsc(here.peer);
  const html = here.on
    ? `<span><i class="rhp-live"></i><b>${n}</b> is helping you · ${here.control ? "can use your mouse and keys" : "can only look"}</span>
       <button type="button" data-a="ctl">${here.control ? "Only let them look" : "Let them use mouse and keys"}</button><button type="button" data-a="stop" class="stop">Stop</button>`
    : `<span><i class="rhp-live"></i>Waiting for <b>${n}</b> to connect…</span><button type="button" data-a="stop" class="stop">Cancel</button>`;
  if (bar.dataset.html === html) return;
  bar.dataset.html = html;
  bar.innerHTML = html;
  bar.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", async () => {
    if (b.dataset.a === "stop") {
      await rdPost("/api/remote-help-end", { id: here.id });
      rhpBar(null);
    } else {
      const r = await rdPost("/api/remote-help-control", { on: !here.control });
      if (r.ok) rhpBar(r.here);
    }
  }));
}

setTimeout(rhpLoop, 4000);
