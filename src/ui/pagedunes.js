// (3.25) The moving dunes behind the rest of the pages: MyVault, YouTube, Live, Audio, Servers/Mods, Projects,
// Resolve, Remote, Storage, Account, and the Settings window (not Chat: it's on plain black, see pages/chat.css). Home, Convert, Library, Boards, Docs and
// Recording have their own scene in the page; these share ONE (one picture, one moving canvas), fixed behind
// the whole window, so it fills it and stays put while the page scrolls. dunes.js moves the sand.
// pages/dunes-pages.css puts what you read on solid panels over it.
const DUNE_PAGES = ["myvault", "channel", "comments", "titles", "copyright", "live", "lvboard", "lvalerts", "lvinput", "lvstats", "lvtwitch",
  "audio", "auobs", "audev", "servers", "projects", "resolve", "remote", "storage", "account"];

const dunesScene = (() => {
  const scene = document.createElement("div");
  scene.className = "vh-dunes";
  scene.setAttribute("aria-hidden", "true");
  scene.innerHTML = `<div class="vh-dunes-view"></div>`;
  document.body.prepend(scene);
  return scene;
})();

function dunesPagesCheck() {
  const open = document.querySelector("main > .tab-page:not([hidden])");
  const page = open ? open.id.replace(/Tab$/, "") : "";
  const settings = $("settingsModal"), chat = $("chatPanel");
  const chatOpen = chat && !chat.hidden; // (Chat covers the page: no sand moving behind it)
  const on = !chatOpen && (DUNE_PAGES.includes(page) || (settings && !settings.hidden));
  document.body.classList.toggle("dunes-on", !!on);
  document.body.dataset.dunePage = DUNE_PAGES.includes(page) ? page : "";
}
for (const el of [...document.querySelectorAll("main > .tab-page"), $("settingsModal"), $("chatPanel")])
  if (el) new MutationObserver(dunesPagesCheck).observe(el, { attributes: true, attributeFilter: ["hidden"] });
dunesPagesCheck();

if (typeof VHDunes !== "undefined") VHDunes.attach(dunesScene.firstElementChild);
