// (3.13.0) Settings > Screenshots: the key (one of the app's hotkeys, id 500), what happens after, and where
// they're saved. The screenshot itself happens in snip.py, snip-cover.js and snip-edit.js.
// Uses $, api(), loadPref(), savePref() from app.js/theme.js and lvVk(), lvKeyLabel(), lvSendHotkeys() from livecon.js.
const SNIP_DEFAULT = { vk: 0x53, mods: 6 };  // Ctrl+Shift+S
function snipKeyNow() { const k = loadPref("snipKey"); return k && typeof k === "object" ? k : SNIP_DEFAULT; }

function snipDrawKey() {
  const k = snipKeyNow(), b = $("snipKey");
  b.textContent = k.vk ? lvKeyLabel(k) : "Off";
  const taken = k.vk && typeof LV !== "undefined" && LV.taken && LV.taken.has(500);
  $("snipKeyNote").textContent = taken ? "Another program already uses this key. Pick another one."
    : "Click, then press the keys you want. Backspace turns it off.";
  $("snipKeyNote").classList.toggle("snip-taken", !!taken);
}

function snipDraw(p) {
  if (!p) return;
  document.querySelectorAll('input[name="snipAfter"]').forEach((r) => { r.checked = r.value === p.after; });
  $("snipSave").checked = !!p.save;
  $("snipFolder").textContent = p.folder || "";
  snipDrawKey();
}

async function snipLoad() {
  const res = await api("/api/snip-prefs", {}).catch(() => null);
  if (res && res.ok) snipDraw(res.prefs);
}
async function snipSet(changes) {
  const res = await api("/api/snip-prefs", changes).catch(() => null);
  if (res && res.ok) snipDraw(res.prefs);
}

$("snipKey").addEventListener("click", () => {
  const b = $("snipKey");
  b.textContent = "Press keys...";
  b.classList.add("listening");
  const grab = (e) => {
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    document.removeEventListener("keydown", grab, true);
    b.classList.remove("listening");
    if (e.key === "Escape") return snipDrawKey();
    if (e.key === "Backspace" || e.key === "Delete") savePref("snipKey", { vk: 0, mods: 0 });
    else {
      const vk = lvVk(e), mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0);
      if (!vk) return snipDrawKey();
      savePref("snipKey", { vk, mods });
    }
    snipDrawKey();
    lvSendHotkeys();
    setTimeout(snipDrawKey, 600);  // (after Windows said if another program has it)
  };
  document.addEventListener("keydown", grab, true);
});
$("snipNow").addEventListener("click", async () => {
  const res = await api("/api/snip-now", {}).catch(() => null);
  if (!res || !res.ok || !res.started) callToast("Screenshots work in the VaultHub app on Windows.");
});
document.querySelectorAll('input[name="snipAfter"]').forEach((r) => r.addEventListener("change", () => snipSet({ after: r.value })));
$("snipSave").addEventListener("change", () => snipSet({ save: $("snipSave").checked }));
$("snipPick").addEventListener("click", async () => {
  const res = await api("/api/snip-pick-folder", {}).catch(() => null);
  if (res && res.ok) snipDraw(res.prefs);
});
$("snipOpen").addEventListener("click", () => api("/api/snip-open-folder", {}).catch(() => {}));
document.querySelector('#setNav button[data-set="snip"]').addEventListener("click", snipLoad);

// The key works from the start (it's on unless you turned it off).
setTimeout(() => { if (typeof lvSendHotkeys === "function") lvSendHotkeys(); }, 1200);
