// (3.25) The Recording page (Games, POVs, Clips) on the moving dunes, like Home, Convert, Library, Boards and Docs.
// (4.0) The picture is the shared scene behind the whole window (pagedunes.js). The wind picks up while a POV goes
// PC to PC (and for a moment when a game is posted or a clip is saved, VHDunes.gust in games.js/clips.js).
const REC_TABS = ["gamesTab", "povsTab", "clipsTab"];

const recMoving = () => typeof pvGets !== "undefined" && ([...pvGets.values()].some((g) => g.status === "getting" || g.status === "sending")
  || [...pvSends.values()].some((s) => s.status === "sending"));
