// The little pop-up above VaultServer's icon by the clock.
let trayWas = "";
async function trayDraw() {
  const s = await vs("state");
  if (!s.ok) return;
  const now = (s.clients || []).filter((c) => Date.now() / 1000 - c.at < 90).map((c) => c.name.replace(" (through your account)", ""));
  const row = (a, b) => `<div class="row"><span>${esc(a)}</span><span>${esc(b)}</span></div>`;
  const on = (s.servers || []).filter((x) => x.state === "running");
  const html = `<div class="hd"><span class="lg">${LOGO}</span><div><b>VaultServer</b><small><i class="dot${s.setup ? "" : " off"}"></i>${s.setup ? "Running" : "Not set up yet"}</small></div></div>`
    + (s.asking ? row(`${s.asking.name} wants in`, "Open to allow it") : "")
    + (s.setup && s.storage.on ? row("Shared files", s.info && s.info.space ? size(s.info.space.free) + " free" : "On") : "")
    + on.slice(0, 4).map((x) => row(x.name, `${x.players.length} playing`)).join("")
    + (s.setup ? row("Connected", now.length ? now.join(", ") : "Nobody right now") : "")
    + row("Version", s.update ? `${s.update} is ready` : s.version)
    + `<div class="bt"><button type="button" class="w" data-t="show">Open</button><button type="button" data-t="quit">Quit</button></div>`;
  if (html === trayWas) return;
  trayWas = html;
  $("tray").innerHTML = html;
  vs("tray-height", { height: Math.ceil($("tray").getBoundingClientRect().height) });
}
let sure = 0;
$("tray").addEventListener("click", (e) => {
  const b = e.target.closest("[data-t]");
  if (!b) return;
  if (b.dataset.t === "quit" && Date.now() - sure > 4000) { sure = Date.now(); b.textContent = "Quit? All stops"; return; }
  vs(b.dataset.t);
});
trayDraw();
setInterval(() => { if (!document.hidden) trayDraw(); }, 3000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) trayDraw(); });
