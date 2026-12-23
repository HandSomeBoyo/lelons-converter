// (3.25) The Recording page (Games, POVs, Clips) on the moving dunes, like Home, Convert, Library, Boards and Docs.
// Each tab has its own scene (index.html .rec-scene): the picture fills the window and stays put while the
// page scrolls; dunes.js moves the sand. The wind picks up while a POV goes PC to PC (and for a moment when a
// game is posted or a clip is saved, VHDunes.gust in games.js/clips.js).
const REC_TABS = ["gamesTab", "povsTab", "clipsTab"];

function recPlaceScene() {
  for (const id of REC_TABS) {
    const tab = $(id), scene = tab && tab.querySelector(":scope > .rec-scene");
    if (!scene || tab.hidden) continue;
    const box = tab.getBoundingClientRect(), top = box.top + scrollY;
    scene.style.left = -box.left + "px";
    scene.style.top = -top + "px";
    scene.style.width = document.documentElement.clientWidth + "px";
    scene.style.height = Math.round(Math.max(innerHeight, top + tab.offsetHeight + 40)) + "px";
  }
}
addEventListener("resize", recPlaceScene);

const recMoving = () => typeof pvGets !== "undefined" && ([...pvGets.values()].some((g) => g.status === "getting" || g.status === "sending")
  || [...pvSends.values()].some((s) => s.status === "sending"));
for (const id of REC_TABS) {
  const tab = $(id);
  if (!tab) continue;
  new ResizeObserver(recPlaceScene).observe(tab);
  if (typeof VHDunes !== "undefined") VHDunes.attach(tab.querySelector(":scope > .rec-scene > .rec-view"), { blowing: recMoving });
}
