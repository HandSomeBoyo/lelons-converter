// (3.13.0) The pop-up in the corner after a screenshot: shows the picture (it's already copied). Click it for
// the editor, the bin deletes the saved file (the picture stays copied), and it goes away by itself.
const $ = (id) => document.getElementById(id);
let at = 0, hideTimer = 0, hovering = false;

async function post(path) {
  try {
    const r = await fetch("/api/snip-" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    return await r.json();
  } catch { return null; }
}

function later(ms) { clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!hovering) hide(); else later(1500); }, ms); }

async function look() {
  const res = await post("last");
  if (!res || !res.ok || !res.last.at) return;
  const l = res.last;
  if (l.accent) document.documentElement.style.setProperty("--accent", l.accent);
  const box = $("sp");
  box.classList.remove("on", "off");
  $("del").hidden = !l.path;
  $("sub").textContent = l.name ? "Saved too. Click to edit." : "Click to edit";
  if (l.at !== at) {
    at = l.at;
    await new Promise((done) => { const img = $("pic"); img.onload = img.onerror = done; img.src = "/snip-last.png?" + l.at; });
  }
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add("on")));
  later(7000);
}

function hide() {
  clearTimeout(hideTimer);
  const box = $("sp");
  box.classList.remove("on");
  box.classList.add("off");
  setTimeout(() => post("popup-hide"), 220);
}

$("sp").addEventListener("mouseenter", () => { hovering = true; });
$("sp").addEventListener("mouseleave", () => { hovering = false; });
$("sp").addEventListener("click", (e) => { if (!e.target.closest("button")) { clearTimeout(hideTimer); post("edit-last"); } });
$("close").addEventListener("click", hide);
$("del").addEventListener("click", async () => {
  const res = await post("delete");
  if (res && res.ok) { $("del").hidden = true; $("sub").textContent = "File deleted. It's still copied."; later(2500); }
  else if (res) $("sub").textContent = res.error;
});

if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (e) => { if (e.data === "bubble:show") look(); });
}
look();
