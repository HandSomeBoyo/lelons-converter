// The Apps page: installs and opens our own apps. VaultServer turns a PC into a server (vaultserver.py), VaultAudio is
// for your voice and volumes (vaultaudio.py).
// Other pages send you here with a data-go-apps button, or open VaultServer with data-vs-open.
const VSA = { s: null, audio: null, busy: false, timer: 0 };

const vsaBtn = (what, label, cls = "") => `<button type="button" class="app-btn ${cls}" ${what}>${label}</button>`;

// What both apps have: not for this PC, or being installed right now.
function vsaBusy(s) {
  if (!s.windows) return `<span class="app-soon">For Windows PCs</span>`;
  if (s.job.busy) return `<div class="app-bar" role="progressbar" aria-valuenow="${s.job.progress}" aria-valuemin="0" aria-valuemax="100"><i style="width:${s.job.progress}%"></i></div><small>${gsEsc(s.job.step)}${s.job.step === "Downloading" ? ` · ${s.job.progress}%` : "…"}</small>`;
  return "";
}

function vsaHtml(s) {
  const btn = vsaBtn;
  const live = (t, on) => `<span class="app-live${on ? " on" : ""}"><i></i>${t}</span>`;
  if (!s || vsaBusy(s)) return s ? vsaBusy(s) : "";
  const error = s.job.error ? `<small class="app-err">${gsEsc(s.job.error)}</small>` : "";
  if (!s.installed) return btn("data-vs-install", "Install", "go") + error;
  if (!s.running) return btn("data-vs-open", "Open", "go") + live("Not open") + error;
  return s.setup ? btn("data-vs-open", "Open") + live("This PC is a server", true) : btn("data-vs-open", "Finish setup", "go") + live("Installed");
}

function vaaHtml(s) {
  if (!s || vsaBusy(s)) return s ? vsaBusy(s) : "";
  const error = s.job.error ? `<small class="app-err">${gsEsc(s.job.error)}</small>` : "";
  if (!s.installed) return vsaBtn("data-va-install", "Install", "go") + error;
  return (s.update ? vsaBtn("data-va-install", "Update", "go") : "") + vsaBtn("data-va-open", "Open", s.update ? "" : "go") + error;
}

async function vsaLoad(path = "/api/vs-status") {
  const res = await api(path, {}).catch(() => null);
  if (!res) return;
  if (!res.ok) { callToast(res.error || "That didn't work. Try again."); return; }
  const audio = path.startsWith("/api/va-");
  VSA[audio ? "audio" : "s"] = res;
  const box = $(audio ? "appAudioDo" : "appServerDo"), html = (audio ? vaaHtml : vsaHtml)(res);
  if (box && box.dataset.was !== html) {
    const bar = box.querySelector(".app-bar i"), next = res.job.busy && bar;
    if (next) { bar.style.width = res.job.progress + "%"; box.querySelector("small").textContent = res.job.step + (res.job.step === "Downloading" ? ` · ${res.job.progress}%` : "…"); }
    else box.innerHTML = html;
    box.dataset.was = html;
  }
}

function vsaLoop() {
  clearTimeout(VSA.timer);
  const page = $("appsTab");
  if (!page || page.hidden) return;
  const again = () => { VSA.timer = setTimeout(vsaLoop, [VSA.s, VSA.audio].some((s) => s && s.job.busy) ? 700 : 3000); };
  if (document.hidden) return again();
  Promise.all([vsaLoad(), vsaLoad("/api/va-status")]).then(again);
}

document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-go-apps]")) return showTab("apps");
  if (e.target.closest("[data-vs-install]")) { await vsaLoad("/api/vs-install"); return vsaLoop(); }
  if (e.target.closest("[data-va-install]")) { await vsaLoad("/api/va-install"); return vsaLoop(); }
  if (e.target.closest("[data-va-open]")) return vsaLoad("/api/va-open");
  if (e.target.closest("[data-vs-open]")) return vsaLoad("/api/vs-open");
});
new MutationObserver(vsaLoop).observe($("appsTab"), { attributes: true, attributeFilter: ["hidden"] });
vsaLoop();
