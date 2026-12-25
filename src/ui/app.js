const $ = (id) => document.getElementById(id);
let format = "mp3";
// (3.1.3) "Save to: Library" on the Link page: converted straight into the Library, not saved on the PC.
let toLibrary = false;
const libraryOn = () => toLibrary && typeof sfxUser === "function" && !!sfxUser() && !!sfxUser().canUpload;
let shownQuality = "";
let previewUrl = "";
let previewTimer = null;
let previewSeconds = 0;

const ICONS = {
  remove: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  retry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
};

// A thumbnail box: the picture, or (no picture, like many sites other than YouTube) a small note or film icon.
const THUMB_ICONS = {
  sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/></svg>',
};
function setThumb(el, url, fmt) {
  el.style.backgroundImage = url ? `url("${url}")` : "";
  const kind = url ? "" : ["mp4", "gif", "jpg"].includes(fmt) ? "video" : fmt ? "sound" : "video";
  if (el.dataset.icon === kind) return;
  el.dataset.icon = kind;
  el.classList.toggle("empty", !!kind);
  el.innerHTML = kind ? THUMB_ICONS[kind] : "";
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  return res.json();
}

// Where to save: asks with the folder picker (unless Settings says "always save to"). null: cancelled.
async function whereToSave() {
  const res = await api("/api/ask-folder", {}).catch(() => ({ ok: false }));
  return res.ok ? res.folder : null;
}

// ---- dragging finished files out, straight into DaVinci Resolve, Premiere, a folder...

const DRAG_HINT = "Drag this into DaVinci Resolve, Premiere or any folder";

// what: the file the app should drag ({kind, id} etc.), or null when there's nothing to drag yet.
function setDrag(el, what) {
  el._drag = what;
  el.draggable = !!what;
  el.classList.toggle("can-drag", !!what);
}

// The page only notices the drag starting; Windows does the real one, like dragging out of Explorer.
// Under the mouse goes a little card the page draws (the name and the waveform), not the file's icon.
document.addEventListener("dragstart", (e) => {
  const el = e.target.closest && e.target.closest(".can-drag");
  if (!el || !el._drag) return;
  e.preventDefault();
  const what = { ...el._drag };
  let image = null;
  try { image = dragCard(el, what); } catch { image = null; }
  if (image) Object.assign(what, image);
  el.classList.remove("drag-dropped", "drag-back");
  el.classList.add("drag-lift");
  api("/api/drag", what).then((res) => {
    if (res && !res.ok) { el.classList.remove("drag-lift"); return callToast(res.error || "Couldn't do that."); }
    if (res && res.drag) watchDrag(el, res.drag);
  }).catch(() => el.classList.remove("drag-lift"));
});

// What the card shows: the sound's name, what it is, and its waveform when the app has one.
function dragCardInfo(el, what) {
  const sound = what.kind === "sound" && typeof sfxSounds !== "undefined" ? sfxSounds.find((s) => s.url === what.url) : null;
  const titleEl = el.querySelector(".title, .name, .info b, b, strong");
  const title = (sound && sound.name) || what.name || (titleEl && titleEl.textContent.trim()) || "File";
  let peaks = null;
  if (sound) peaks = sound.peaks || (typeof sfxPeaks !== "undefined" && sfxPeaks.get(sound.path)) || null;
  if (!peaks) {
    const bars = el.querySelectorAll(".bars i");
    if (bars.length > 8) peaks = [...bars].map((b) => (parseFloat(b.style.height) || 8) / 100);
  }
  const ext = ((what.kind === "sound" ? "mp3" : (title.match(/\.(\w{2,4})$/) || [])[1]) || "").toUpperCase();
  const video = /^(MP4|GIF|WEBM|MOV|MKV)$/.test(ext) || what.kind === "image";
  const sub = [sound ? sound.categoryName : ext || (what.kind === "clip" ? "Clip" : ""),
    sound && sound.seconds ? clock(sound.seconds, false) : ""].filter(Boolean).join(" · ");
  return { title: title.replace(/\.(\w{2,4})$/, ""), sub, peaks, video };
}

function dragCard(el, what) {
  const info = dragCardInfo(el, what);
  const scale = window.devicePixelRatio || 1;
  const w = 300, h = 68, pad = 6; // pad: room for the soft shadow
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((w + pad * 2) * scale);
  canvas.height = Math.round((h + pad * 2) * scale);
  const c = canvas.getContext("2d");
  c.scale(scale, scale);
  c.translate(pad, pad);
  const css = getComputedStyle(document.documentElement);
  const color = (name, fallback) => (css.getPropertyValue(name) || fallback).trim();
  const accent = color("--accent", "#f1f1ee"), panel = color("--panel", "#1d1d1d"), text = color("--text", "#f1efe9"),
    muted = color("--muted", "#8d8a83"), ink = color("--ink", "#141414");
  const round = (x, y, rw, rh, r) => { c.beginPath(); c.roundRect(x, y, rw, rh, r); };
  c.shadowColor = "rgba(0,0,0,.45)";
  c.shadowBlur = 6;
  c.shadowOffsetY = 2;
  round(0, 0, w, h, 14);
  c.fillStyle = panel;
  c.fill();
  c.shadowColor = "transparent";
  c.strokeStyle = "rgba(255,255,255,.08)";
  c.lineWidth = 1;
  round(0.5, 0.5, w - 1, h - 1, 13.5);
  c.stroke();
  // the yellow square with a play (or a film strip for videos)
  round(12, 12, 44, 44, 11);
  c.fillStyle = accent;
  c.fill();
  c.fillStyle = ink;
  c.beginPath();
  if (info.video) {
    c.roundRect(24, 24, 20, 20, 3);
    c.fill();
    c.fillStyle = accent;
    for (const y of [27, 32.5, 38]) { c.fillRect(26, y, 2.5, 2.5); c.fillRect(39.5, y, 2.5, 2.5); }
  } else {
    c.moveTo(29, 24); c.lineTo(29, 44); c.lineTo(45, 34); c.closePath();
    c.fill();
  }
  // name and what it is
  const left = 68, right = w - 14;
  c.textBaseline = "alphabetic";
  c.font = "600 14px Inter, 'Segoe UI', sans-serif";
  c.fillStyle = text;
  let title = info.title;
  while (title.length > 1 && c.measureText(title).width > right - left) title = title.slice(0, -2).trimEnd() + "…";
  c.fillText(title, left, 29);
  // the waveform (or, without one, what kind of file it is)
  if (info.peaks && info.peaks.length) {
    const count = 46, gap = 1.6, top = 37, height = 20;
    const bar = (right - left - gap * (count - 1)) / count;
    c.fillStyle = accent;
    for (let i = 0; i < count; i++) {
      const v = info.peaks[Math.floor(i * info.peaks.length / count)] || 0;
      const bh = Math.max(2.5, v * height);
      round(left + i * (bar + gap), top + (height - bh) / 2, bar, bh, Math.min(1.2, bar / 2));
      c.fill();
    }
    if (info.sub) {
      c.font = "500 11px Inter, 'Segoe UI', sans-serif";
      c.fillStyle = muted;
      c.textAlign = "right";
      c.fillText(info.sub, right, 16);
      c.textAlign = "left";
    }
  } else {
    c.font = "500 12px Inter, 'Segoe UI', sans-serif";
    c.fillStyle = muted;
    c.fillText(info.sub || "Drop it into your editor", left, 48);
  }
  // Under the mouse: a bit in from the left, in the middle (where you grabbed the row, roughly).
  return { image: canvas.toDataURL("image/png"), offset: [Math.round((pad + 34) * scale), Math.round((pad + h / 2) * scale)] };
}

// While it's being dragged the row stays lifted; then it says "Dropped" or settles back.
function watchDrag(el, number) {
  const started = Date.now();
  const check = async () => {
    const res = await api("/api/drag-state", {}).catch(() => null);
    if (res && res.id === number && res.busy && Date.now() - started < 10 * 60 * 1000) return setTimeout(check, 150);
    el.classList.remove("drag-lift");
    if (!res || res.id !== number) return;
    el.classList.add(res.result === "drop" ? "drag-dropped" : "drag-back");
    if (res.result === "drop") dropBadge(el);
    setTimeout(() => el.classList.remove("drag-dropped", "drag-back"), 900);
  };
  setTimeout(check, 150);
}

function dropBadge(el) {
  const box = el.getBoundingClientRect();
  if (!box.width) return;
  const badge = document.createElement("div");
  badge.className = "drop-badge";
  badge.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Dropped';
  badge.style.left = box.left + box.width / 2 + "px";
  badge.style.top = box.top + box.height / 2 + "px";
  document.body.append(badge);
  setTimeout(() => badge.remove(), 1400);
}

// ---- format toggle and quality

const AUDIO_FORMATS = ["mp3", "m4a", "wav", "flac"];
const isVideoFormat = (f) => f === "mp4" || f === "gif";
let playlist = null; // the looked-up playlist, if the link is one
const picked = new Set(); // playlist videos to convert, by url

// Things under the link box that depend on the format.
function showFormatExtras() {
  $("normalizeBox").hidden = !AUDIO_FORMATS.includes(format) && !libraryOn();
  $("fmtPop").classList.toggle("to-lib", libraryOn());
  $("gifHint").hidden = !(format === "gif" && !libraryOn() && $("preview").classList.contains("show")
    && !$("preview").classList.contains("loading") && !$("preview").classList.contains("error") && !trim && !playlist);
  $("trimToggle").textContent = format === "gif" && !trim && !libraryOn() ? "Pick part" : "Trim";
  updateConvertText();
}

// (3.0) The one format button: "MP3 · 320 kbps", "MP4 · 1080p · Trimmed" and so on.
function fmtButtonText() {
  const q = $("quality").selectedOptions[0];
  const quality = q ? q.textContent.replace(/\s*\(.*\)\s*/, "").trim() : "";
  const parts = libraryOn() ? ["Library"] : [format.toUpperCase(), quality];
  if ((AUDIO_FORMATS.includes(format) || libraryOn()) && $("normalize").checked) parts.push("Even volume");
  $("fmtButtonText").textContent = parts.filter(Boolean).join(" · ");
  cvQualityChips();
}
// (3.22) The format, quality and volume sit under the box as chips now (no popup to open).
function openFmt() {}

// (3.22) Segmented chips: one shared pill slides to the picked button (Apple-style).
// Watches its box, so it follows any code that changes which button is "active".
function cvSeg(box) {
  if (!box || box._cvSeg) return;
  box._cvSeg = true;
  box.classList.add("cv-seg");
  const pill = document.createElement("span");
  pill.className = "cv-pill";
  pill.setAttribute("aria-hidden", "true");
  let shown = false;
  const place = () => {
    if (pill.parentNode !== box) box.prepend(pill);
    const b = box.querySelector("button.active");
    if (!b || !box.offsetWidth || !b.offsetWidth) { pill.style.opacity = "0"; shown = false; return; }
    const jump = !shown || VHM.calm();
    if (jump) pill.style.transition = "none";
    pill.style.width = b.offsetWidth + "px";
    pill.style.height = b.offsetHeight + "px";
    pill.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop}px)`;
    pill.style.opacity = "1";
    if (jump) { void pill.offsetWidth; pill.style.transition = ""; }
    shown = true;
  };
  new MutationObserver(place).observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "hidden"] });
  new ResizeObserver(place).observe(box);
  place();
}

// (3.22) Quality as chips: drawn from the (hidden) quality list, which stays the one the app reads.
function cvQualityChips() {
  const select = $("quality"), box = $("cvQuality");
  const key = [...select.options].map((o) => o.value + "=" + o.textContent).join("|");
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.querySelectorAll("button").forEach((b) => b.remove());
    for (const o of select.options) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.value = o.value;
      b.title = o.textContent;
      b.textContent = o.textContent.replace(/\s*\(.*\)\s*/, "").replace(/^Under /, "≤ ").trim();
      b.addEventListener("click", () => {
        if (select.value === o.value) return;
        select.value = o.value;
        select.dispatchEvent(new Event("change"));
        cvQualityChips();
      });
      box.append(b);
    }
  }
  box.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.value === select.value));
  // (3.25) The small button shows what's picked: "320 kbps", "1080p", "320 kbps · Even volume".
  const q = select.selectedOptions[0];
  const even = !$("normalizeBox").hidden && $("normalize").checked;
  cvSay($("cvQBtnText"), [q ? q.textContent.replace(/\s*\(.*\)\s*/, "").replace(/^Under /, "≤ ").trim() : "", even ? "Even volume" : ""].filter(Boolean).join(" · "));
  box.closest(".fmt-section").classList.toggle("cv-one", select.options.length < 2 && $("normalizeBox").hidden);
}
function cvQOpen(open) {
  $("cvQPop").hidden = !open;
  $("cvQBtn").setAttribute("aria-expanded", String(open));
}
smoothHidden($("cvQPop")); // (motion.js: it fades out before it goes)
$("cvQBtn").addEventListener("click", (e) => { e.stopPropagation(); cvQOpen($("cvQPop").hidden); });
$("cvQuality").addEventListener("click", (e) => { if (e.target.closest("button")) setTimeout(() => cvQOpen(false), 160); });
document.addEventListener("click", (e) => { if (!$("cvQPop").hidden && !e.target.closest("#cvQPop, #cvQBtn")) cvQOpen(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("cvQPop").hidden) cvQOpen(false); });
cvSeg($("cvFormatSeg"));
cvSeg($("cvQuality"));

function updateConvertText() {
  fmtButtonText();
  const verb = libraryOn() ? "Add" : "Convert";
  $("convertText").textContent = playlist ? `${verb} ${picked.size} video${picked.size === 1 ? "" : "s"}` : libraryOn() ? "Add to Library" : "Convert";
  $("convert").disabled = !!playlist && picked.size === 0;
}

$("normalize").addEventListener("change", async () => render(await api("/api/normalize", { on: $("normalize").checked })));

document.querySelectorAll("#fmtPop button[data-format]").forEach((btn) => {
  btn.addEventListener("click", () => {
    format = btn.dataset.format;
    document.querySelectorAll("#fmtPop button[data-format]").forEach((b) => b.classList.toggle("active", b === btn));
    showFormatExtras();
    if (previewSeconds && $("preview").classList.contains("show")) prefetchWave(previewUrl, previewSeconds);
    refresh();
  });
});

$("quality").addEventListener("change", async () => {
  render(await api("/api/quality", { format, quality: $("quality").value }));
});

// ---- video preview: look the link up shortly after it's pasted or typed

function looksLikeLink(text) {
  return /^(https?:\/\/)?([\w-]+\.)*(youtube\.com|youtu\.be)\//i.test(text) || /^https?:\/\//i.test(text);
}

function showPreview(kind, title, meta, thumbnail) {
  const box = $("preview");
  box.className = "preview show " + kind;
  cvSay($("previewTitle"), title);
  cvSay($("previewMeta"), meta || "");
  if (kind === "loading" || kind === "error") {
    $("previewThumb").style.backgroundImage = "";
    $("previewThumb").classList.remove("empty");
    $("previewThumb").innerHTML = "";
    $("previewThumb").dataset.icon = "none";
  } else cvThumb($("previewThumb"), thumbnail, format);
  $("wholePlaylist").hidden = true;
  $("thumbGet").hidden = !thumbnail;
  showFormatExtras();
}

function hidePreview() {
  clearTimeout(previewTimer);
  clearTrim();
  $("preview").className = "preview";
  previewUrl = "";
  showPlaylist(null);
}

// A YouTube link to a video that's in a playlist: "watch?v=...&list=..."
function playlistIdIn(url) {
  const match = /[?&]list=([\w-]+)/.exec(url);
  return match && /youtube\.com|youtu\.be/i.test(url) ? match[1] : null;
}

$("wholePlaylist").addEventListener("click", () => {
  const id = playlistIdIn(previewUrl);
  if (!id) return;
  $("url").value = "https://www.youtube.com/playlist?list=" + id;
  lookUp($("url").value);
});

// keep: redrawing the same list (links still being looked up): keep what's picked.
function showPlaylist(list, keep = false) {
  playlist = list;
  if (!keep) picked.clear();
  $("playlist").hidden = !list;
  $("preview").classList.toggle("is-playlist", !!list);
  if (list) {
    if (!keep) list.entries.forEach((e) => { if (!e.note) picked.add(e.url); });
    $("playlistMeta").textContent = list.batch ? `${list.links} links` + (list.looking ? " · looking them up..." : "")
      : [`${list.entries.length} videos`, list.channel].filter(Boolean).join(" · ");
    const rows = [];
    list.entries.forEach((entry, i) => {
      const row = document.createElement("label");
      row.className = "playlist-row";
      row.innerHTML = `<input type="checkbox"><span class="number"></span><span class="thumb"></span>
        <span class="info"><span class="title"></span><span class="meta"></span></span>`;
      row.querySelector("input").checked = picked.has(entry.url);
      row.querySelector("input").disabled = !!entry.note;
      row.classList.toggle("bad", !!entry.note);
      row.classList.toggle("looking", !!entry.looking);
      row.querySelector(".number").textContent = i + 1;
      if (entry.thumbnail || !entry.looking) setThumb(row.querySelector(".thumb"), entry.thumbnail, format);
      row.querySelector(".title").textContent = entry.title;
      row.querySelector(".meta").textContent = entry.note || (entry.looking ? "Looking it up..."
        : [entry.channel, entry.duration].filter(Boolean).join(" · "));
      row.querySelector("input").addEventListener("change", (e) => {
        if (e.target.checked) picked.add(entry.url); else picked.delete(entry.url);
        updatePlaylistBits();
      });
      rows.push(row);
    });
    setChildren($("playlistList"), rows);
  }
  updatePlaylistBits();
  showFormatExtras();
}

// The videos that can be picked (links that didn't work can't).
const pickable = () => (playlist ? playlist.entries.filter((e) => !e.note) : []);

function updatePlaylistBits() {
  if (playlist) {
    const can = pickable().length;
    $("playlistAll").textContent = can && picked.size >= can ? "Select none" : "Select all";
    $("playlistAll").hidden = !can;
    $("playlistTitle").textContent = `${picked.size} of ${can} video${can === 1 ? "" : "s"} picked`;
  }
  updateConvertText();
}

$("playlistAll").addEventListener("click", () => {
  const all = picked.size < pickable().length;
  $("playlistList").querySelectorAll("input").forEach((box, i) => {
    if (box.disabled) return;
    box.checked = all;
    if (all) picked.add(playlist.entries[i].url); else picked.delete(playlist.entries[i].url);
  });
  updatePlaylistBits();
});

// ---- many links at once: each one is looked up, then they're listed like a playlist

// The links in pasted text. (A text box drops line breaks, so links can end up stuck together.)
function linksIn(text) {
  const found = text.match(/https?:\/\/.+?(?=https?:\/\/|[\s,;]|$)/gi) || [];
  return [...new Set(found.map((l) => l.replace(/[)\]>.]+$/, "")))].slice(0, 50);
}

async function lookUpMany(raw, links) {
  previewUrl = raw;
  clearTrim();
  previewSeconds = 0;
  const list = { batch: true, links: links.length, looking: true,
    entries: links.map((url) => ({ url, title: url, channel: "", duration: "", seconds: 0, thumbnail: "", looking: true })) };
  showPreview("", `${links.length} links`, "Looking them up...", "");
  showPlaylist(list);
  let next = 0;
  const one = async () => {
    while (next < links.length) {
      const url = links[next++];
      const res = await api("/api/info", { url }).catch(() => ({ ok: false, error: "Couldn't look up that link." }));
      if (previewUrl !== raw) return; // the box was changed meanwhile
      const at = list.entries.findIndex((e) => e.url === url && e.looking);
      if (at < 0) continue;
      if (res.ok && res.preview.playlist) {
        // A playlist link: all its videos, picked like the others.
        const videos = res.preview.entries.filter((v) => !list.entries.some((e) => e.url === v.url));
        list.entries.splice(at, 1, ...videos);
        picked.delete(url);
        videos.forEach((v) => picked.add(v.url));
      } else if (res.ok) {
        const p = res.preview;
        Object.assign(list.entries[at], { title: p.title, channel: p.channel, duration: p.duration, seconds: p.seconds,
          thumbnail: p.thumbnail, looking: false });
      } else {
        Object.assign(list.entries[at], { looking: false, note: res.error });
        picked.delete(url);
      }
      showPlaylist(list, true);
    }
  };
  await Promise.all([one(), one(), one()]); // 3 at a time
  if (previewUrl !== raw) return;
  list.looking = false;
  const good = list.entries.filter((e) => !e.note);
  const bad = list.entries.length - good.length;
  showPreview(bad === list.entries.length ? "error" : "",
    `${good.length} video${good.length === 1 ? "" : "s"} from ${links.length} links`,
    bad ? `${bad} link${bad === 1 ? "" : "s"} didn't work` : "Untick the ones you don't want", (good[0] || {}).thumbnail);
  showPlaylist(list, true);
}

async function lookUp(url) {
  previewUrl = url;
  clearTrim();
  previewSeconds = 0;
  showPreview("loading", "Looking up video...", "", "");
  const res = await api("/api/info", { url }).catch(() => ({ ok: false, error: "Couldn't look up that link." }));
  if (previewUrl !== url) return; // the link changed while we were waiting
  if (res.ok && res.preview.playlist) {
    const p = res.preview;
    showPreview("", p.title, ["Playlist", `${p.entries.length} videos`, p.channel].filter(Boolean).join(" · "), p.thumbnail);
    showPlaylist(p);
  } else if (res.ok) {
    const p = res.preview;
    showPlaylist(null);
    showPreview("", p.title, [p.channel, p.duration].filter(Boolean).join(" · "), p.thumbnail);
    previewSeconds = p.seconds || 0;
    $("wholePlaylist").hidden = !playlistIdIn(url);
    prefetchWave(url, previewSeconds);
  } else {
    showPlaylist(null);
    showPreview("error", res.error, "Check the link and try again.", "");
  }
}

// An old "that didn't work" message goes away once you type or paste something new.
function clearNotice() {
  if ($("notice").classList.contains("error")) {
    $("notice").className = "notice";
    $("notice").textContent = "";
  }
}

$("url").addEventListener("input", () => {
  clearTimeout(previewTimer);
  clearNotice();
  urlBoxChanged();
  const url = $("url").value.trim();
  if (url && url === previewUrl) return;
  const links = linksIn(url);
  if (links.length > 1) return void (previewTimer = setTimeout(() => lookUpMany(url, links), 400));
  if (!url || !looksLikeLink(url)) return hidePreview();
  previewTimer = setTimeout(() => lookUp(url), 400);
});
// Pasting several lines of links: put them in the box with spaces, not stuck together.
$("url").addEventListener("paste", (e) => {
  const text = (e.clipboardData || window.clipboardData).getData("text");
  if (linksIn(text).length < 2) return;
  e.preventDefault();
  const box = $("url");
  const joined = text.trim().split(/\s+/).join(" ");
  box.setRangeText(joined, box.selectionStart, box.selectionEnd, "end");
  box.dispatchEvent(new Event("input"));
});

// ---- trim editor: a waveform with a start line and an end line

let trim = null; // the part to keep, {start, end} in seconds, or null for all of it
const waves = new Map(); // url -> waveform from the app (or the request still loading), so it only loads once

function loadWave(key, request, video, prefetch = false) {
  if (!waves.has(key)) {
    const loading = api("/api/waveform", { ...request, video, prefetch })
      .catch(() => ({ ok: false, error: video ? "Couldn't load the video." : "Couldn't load the sound." }));
    loading.prefetch = prefetch;
    waves.set(key, loading);
    loading.then((wave) => {
      if (waves.get(key) !== loading) return;
      if (wave.ok) waves.set(key, wave);
      else waves.delete(key); // try again next time
    });
    // Keep only the newest few (the app deletes older editors' sound and video files).
    while (waves.size > 6) waves.delete(waves.keys().next().value);
  }
  return waves.get(key);
}

// Load the trim editor's sound (or video) right after a lookup, so Trim opens
// straight away. Only for shorter videos: long ones would download a lot for nothing.
const PREFETCH_SECONDS = 20 * 60;
function prefetchWave(url, seconds) {
  if (!seconds || seconds > PREFETCH_SECONDS) return;
  const video = isVideoFormat(format);
  if (video && seconds > PREFETCH_SECONDS / 2) return;
  loadWave((video ? "video:" : "audio:") + url, { url }, video, true);
}
// pos: where the white playhead is. stopAt: where playing stops ("Play my part" stops at the end line).
const editor = { url: "", duration: 0, peaks: null, start: 0, end: 0, pos: 0, dragging: null, raf: 0, stopAt: null };
// What plays in the editor: the video for MP4s (so you can see where you are), else just the sound.
let player = $("trimAudio");

// "1:20", "1:02:03", "80" or "1:20.5" -> seconds, or null if it isn't a time
function parseTime(text) {
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(text)) return null;
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

// 80.46 -> "1:20.5"
function clock(seconds, tenths = true) {
  const t = Math.max(0, tenths ? Math.round(seconds * 10) / 10 : Math.floor(seconds));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  let sec = tenths ? s.toFixed(1) : String(Math.floor(s));
  if (s < 10) sec = "0" + sec;
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

function showTrimChip() {
  $("trimChip").hidden = !trim;
  $("trimToggle").classList.toggle("hidden", !!trim);
  if (trim) $("trimEdit").textContent = `Keeping ${clock(trim.start)} to ${clock(trim.end)}`;
  showFormatExtras();
}

function clearTrim() {
  trim = null;
  showTrimChip();
}

// Opens the trim editor. source: {key, request, video, title, duration, start, end, maxLength, done(part or null)}
let trimSource = null;
async function openTrim(source) {
  trimSource = source;
  const video = source.video;
  const key = (video ? "video:" : "audio:") + source.key;
  Object.assign(editor, { url: key, duration: source.duration, peaks: null });
  stopPlaying();
  player = video ? $("trimVideo") : $("trimAudio");
  $("videoBox").hidden = !video;
  document.querySelector(".trim-dialog").classList.toggle("video-mode", video);
  editor.start = source.start ?? 0;
  editor.end = source.end ?? source.duration;
  editor.pos = editor.start;
  warn("");
  $("trimModal").hidden = false;
  if (typeof clipOpened === "function") clipOpened(source);
  $("trimSub").textContent = source.title + (source.maxLength ? ` · GIFs can be up to ${source.maxLength} seconds` : "");
  setPlayable(false);
  layOut();
  let wave = waves.get(key);
  if (!wave || wave instanceof Promise) {
    waveMessage("loading", video ? "Loading the video..." : "Loading the sound...");
    const wasPrefetch = wave && wave.prefetch;
    wave = await loadWave(key, source.request, video);
    // Loading it ahead of time didn't work: try once more now that it's needed.
    if (!wave.ok && wasPrefetch && editor.url === key) wave = await loadWave(key, source.request, video);
  }
  if (editor.url !== key || $("trimModal").hidden) return; // closed or changed meanwhile
  if (!wave.ok) {
    waveMessage("error", wave.error + " You can still type the times below.");
    return;
  }
  waveMessage("", "");
  const wasWhole = editor.end >= editor.duration - 0.05;
  editor.peaks = wave.peaks;
  editor.duration = wave.duration;
  if (wasWhole || editor.end > editor.duration) editor.end = editor.duration;
  // A GIF of a video whose length wasn't known yet: start with the first 10 seconds.
  if (source.maxLength && editor.end - editor.start > source.maxLength) editor.end = Math.min(editor.duration, editor.start + 10);
  if (player.getAttribute("src") !== wave.media) player.src = wave.media;
  setPlayable(true);
  seek(editor.start);
}

// Playing needs the sound (or video) to have loaded.
function setPlayable(on) {
  for (const id of ["trimPlay", "trimPreview", "setStart", "setEnd"]) $(id).disabled = !on;
}

// The trim editor for the link in the Video tab.
function openVideoTrim() {
  const gif = format === "gif";
  openTrim({
    key: previewUrl, request: { url: previewUrl }, video: isVideoFormat(format),
    title: $("previewTitle").textContent, duration: previewSeconds,
    start: trim ? trim.start : 0,
    end: trim ? trim.end : gif ? Math.min(10, previewSeconds) : previewSeconds,
    maxLength: gif ? 60 : 0,
    done: (part) => { trim = part; showTrimChip(); },
    clip: () => ({ source: { url: previewUrl }, title: $("previewTitle").textContent, format, quality: $("quality").value,
                   normalize: AUDIO_FORMATS.includes(format) && $("normalize").checked }),
  });
}

// Show the video at a moment, e.g. where a line is being dragged to (without moving the playhead).
function showFrame(seconds) {
  if (player !== $("trimVideo") || !player.paused || !player.getAttribute("src")) return;
  player.currentTime = Math.min(seconds, Math.max(0, editor.duration - 0.05));
}

function showVideoTime() {
  $("videoTime").textContent = clock(player.currentTime);
}
$("trimVideo").addEventListener("timeupdate", showVideoTime);
$("trimVideo").addEventListener("seeked", showVideoTime);

function closeTrim() {
  stopPlaying();
  if (typeof clipClosed === "function") clipClosed();
  $("trimModal").hidden = true;
  editor.url = "";
}

function waveMessage(kind, text) {
  $("waveMessage").className = "wave-message " + kind;
  $("waveMessage").textContent = text;
}

// A short red note under the times, like "The start has to be before the end."
function warn(text) {
  $("trimLength").classList.toggle("warn", !!text);
  if (text) $("trimLength").textContent = text;
}

const pct = (seconds) => (seconds / (editor.duration || 1)) * 100;

// Draw the waveform and put the lines, shading and times where they belong.
function layOut() {
  const startPct = pct(editor.start), endPct = pct(editor.end);
  $("handleStart").style.left = startPct + "%";
  $("handleEnd").style.left = endPct + "%";
  $("shadeLeft").style.cssText = `left:0;width:${startPct}%`;
  $("shadeRight").style.cssText = `left:${endPct}%;right:0`;
  $("keepBox").style.cssText = `left:${startPct}%;width:${endPct - startPct}%`;
  $("rulerEnd").textContent = editor.duration ? clock(editor.duration, false) : "";
  if (document.activeElement !== $("trimStart")) $("trimStart").value = clock(editor.start);
  if (document.activeElement !== $("trimEnd")) $("trimEnd").value = clock(editor.end);
  if (!$("trimLength").classList.contains("warn")) {
    $("trimLength").textContent = editor.duration
      ? `Keeping ${clock(editor.end - editor.start)} of ${clock(editor.duration, false)}` : "";
  }
  showPlayhead();
  drawWave();
  if (typeof clipChanged === "function") clipChanged();
}

function showPlayhead() {
  const ready = !!editor.peaks;
  $("playhead").hidden = !ready;
  $("playhead").style.left = pct(editor.pos) + "%";
  $("trimNow").textContent = ready ? clock(editor.pos) : "";
}

function drawWave() {
  const canvas = $("waveCanvas");
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);
  if (!editor.peaks) return;
  const bar = 3, gap = 1, count = Math.floor(width / (bar + gap));
  const middle = height / 2, peaks = editor.peaks;
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--wave").trim() || "#d9d5cc";
  for (let i = 0; i < count; i++) {
    // the loudest moment in the stretch of sound this bar covers
    const from = Math.floor((i / count) * peaks.length), to = Math.max(from + 1, Math.floor(((i + 1) / count) * peaks.length));
    let peak = 0;
    for (let j = from; j < to; j++) peak = Math.max(peak, peaks[j]);
    const h = Math.max(2, peak * (height - 16));
    ctx.fillRect(i * (bar + gap), middle - h / 2, bar, h);
  }
}

const MIN_LENGTH = 0.5;

// Move one line. It never pushes the other line: it stops just before it instead.
function setLine(which, seconds) {
  const d = editor.duration;
  if (which === "start") editor.start = Math.min(Math.max(0, seconds), editor.end - MIN_LENGTH);
  else editor.end = Math.max(Math.min(d, seconds), editor.start + MIN_LENGTH);
  warn("");
  layOut();
}

// Move the playhead (and the video picture) to a moment.
function seek(seconds) {
  editor.pos = Math.min(Math.max(0, seconds), editor.duration);
  if (player.getAttribute("src")) player.currentTime = Math.min(editor.pos, Math.max(0, editor.duration - 0.05));
  layOut();
}

function timeAt(clientX) {
  const box = $("wave").getBoundingClientRect();
  return Math.min(Math.max(0, (clientX - box.left) / box.width), 1) * editor.duration;
}

// Dragging a yellow line moves only that line.
for (const [id, which] of [["handleStart", "start"], ["handleEnd", "end"]]) {
  const handle = $(id);
  handle.addEventListener("pointerdown", (e) => {
    if (!editor.duration) return;
    e.stopPropagation();
    e.preventDefault();
    editor.dragging = which;
    handle.classList.add("dragging");
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener("pointermove", (e) => {
    if (editor.dragging !== which) return;
    setLine(which, timeAt(e.clientX));
    showFrame(editor[which]);
  });
  const drop = () => {
    if (editor.dragging !== which) return;
    editor.dragging = null;
    handle.classList.remove("dragging");
    // The playhead goes to the line, so pressing play plays from there.
    seek(which === "start" ? editor.start : Math.max(editor.start, editor.end - 2));
  };
  handle.addEventListener("pointerup", drop);
  handle.addEventListener("pointercancel", drop);
}

// Clicking (or dragging) anywhere else on the waveform only moves the playhead.
$("wave").addEventListener("pointerdown", (e) => {
  if (!editor.duration) return;
  editor.dragging = "playhead";
  $("wave").setPointerCapture(e.pointerId);
  seek(timeAt(e.clientX));
});
$("wave").addEventListener("pointermove", (e) => {
  // A thin line and the time under the mouse, so you can see where a click goes.
  const hover = $("hoverLine");
  if (editor.duration && editor.peaks && !editor.dragging) {
    const box = $("wave").getBoundingClientRect();
    const x = Math.min(Math.max(0, e.clientX - box.left), box.width);
    hover.hidden = false;
    hover.style.left = x + "px";
    hover.classList.toggle("flip", x > box.width - 60);
    $("hoverTime").textContent = clock(timeAt(e.clientX));
  } else {
    hover.hidden = true;
  }
  if (editor.dragging === "playhead") seek(timeAt(e.clientX));
});
$("wave").addEventListener("pointerleave", () => { $("hoverLine").hidden = true; });
const endScrub = () => { if (editor.dragging === "playhead") editor.dragging = null; };
$("wave").addEventListener("pointerup", endScrub);
$("wave").addEventListener("pointercancel", endScrub);

// "Set start here" / "Set end here": the line jumps to the playhead.
function setHere(which) {
  const t = editor.pos;
  if (which === "start" && t > editor.end - MIN_LENGTH) {
    return warn(`The start has to be before the end (${clock(editor.end)}). Move the end first, or pick an earlier moment.`);
  }
  if (which === "end" && t < editor.start + MIN_LENGTH) {
    return warn(`The end has to be after the start (${clock(editor.start)}). Move the start first, or pick a later moment.`);
  }
  setLine(which, t);
}
$("setStart").addEventListener("click", () => setHere("start"));
$("setEnd").addEventListener("click", () => setHere("end"));

// -1s / +1s next to the times (with Shift: a tenth of a second).
document.querySelectorAll(".nudge").forEach((button) => button.addEventListener("click", (e) => {
  if (!editor.duration) return;
  const which = button.dataset.which;
  const step = Number(button.dataset.step) * (e.shiftKey ? 0.1 : 1);
  const before = editor[which];
  setLine(which, before + step);
  if (editor[which] === before) {
    warn(which === "start" && step > 0 ? "The start can't go past the end." : which === "end" && step < 0
      ? "The end can't go before the start." : "That's as far as it goes.");
  }
  seek(which === "start" ? editor.start : Math.max(editor.start, editor.end - 2));
}));

["trimStart", "trimEnd"].forEach((id) => {
  const input = $(id), which = id === "trimStart" ? "start" : "end";
  input.addEventListener("input", () => input.classList.remove("bad"));
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
  input.addEventListener("change", () => {
    const t = parseTime(input.value.trim());
    if (t === null || t > editor.duration) {
      input.classList.add("bad");
      return warn(`Type a time like 1:20${editor.duration ? `, up to ${clock(editor.duration, false)}` : ""}.`);
    }
    if (which === "start" ? t > editor.end - MIN_LENGTH : t < editor.start + MIN_LENGTH) {
      input.classList.add("bad");
      return warn(which === "start" ? `The start has to be before the end (${clock(editor.end)}).`
        : `The end has to be after the start (${clock(editor.start)}).`);
    }
    input.classList.remove("bad");
    setLine(which, t);
    seek(which === "start" ? editor.start : Math.max(editor.start, editor.end - 2));
  });
  input.addEventListener("blur", () => { if (!input.classList.contains("bad")) layOut(); });
});

function stopPlaying() {
  player.pause();
  cancelAnimationFrame(editor.raf);
  editor.stopAt = null;
  $("trimPlay").classList.remove("playing");
  $("trimPreview").textContent = "Play my part";
}

function followPlayhead() {
  editor.pos = player.currentTime;
  if (editor.stopAt !== null && editor.pos >= editor.stopAt) {
    editor.pos = editor.stopAt;
    stopPlaying();
    return showPlayhead();
  }
  showPlayhead();
  editor.raf = requestAnimationFrame(followPlayhead);
}

function play(from, stopAt) {
  stopPlaying();
  player.currentTime = from;
  editor.pos = from;
  player.play().then(() => {
    editor.stopAt = stopAt;
    $("trimPlay").classList.add("playing");
    if (stopAt !== null) $("trimPreview").textContent = "Stop";
    followPlayhead();
  }).catch(() => warn("Couldn't play the sound, but trimming still works."));
}

// Play / pause from the playhead.
$("trimPlay").addEventListener("click", () => {
  if (!player.paused) return stopPlaying();
  play(editor.pos >= editor.duration - 0.05 ? 0 : editor.pos, null);
});
// Play just the part between the lines.
$("trimPreview").addEventListener("click", () => {
  if (!player.paused) return stopPlaying();
  play(editor.start, editor.end);
});
const ended = () => { stopPlaying(); editor.pos = editor.duration; showPlayhead(); };
$("trimAudio").addEventListener("ended", ended);
$("trimVideo").addEventListener("ended", ended);
$("trimVideo").addEventListener("click", () => { if (!$("trimPlay").disabled) $("trimPlay").click(); });

$("trimReset").addEventListener("click", () => {
  editor.start = 0;
  editor.end = editor.duration;
  warn("");
  layOut();
});
$("trimCancel").addEventListener("click", closeTrim);
$("trimDone").addEventListener("click", () => {
  const max = trimSource && trimSource.maxLength;
  if (max && editor.end - editor.start > max + 0.05) {
    return warn(`That's ${clock(editor.end - editor.start)}. GIFs can be up to ${max} seconds, so move the lines closer together.`);
  }
  // (A GIF without a part picked would be the first 10 seconds, so a GIF of all of it keeps the part.)
  const whole = editor.start <= 0.05 && editor.end >= editor.duration - 0.05 && !(trimSource && trimSource.maxLength);
  const part = whole || !editor.duration ? null : { start: editor.start, end: editor.end };
  const source = trimSource;
  closeTrim();
  if (source) source.done(part);
});
$("trimToggle").addEventListener("click", openVideoTrim);
$("trimEdit").addEventListener("click", openVideoTrim);
$("trimClear").addEventListener("click", clearTrim);
document.addEventListener("keydown", (e) => {
  if ($("trimModal").hidden) return;
  if (e.key === "Escape") return closeTrim();
  if (e.target.tagName === "INPUT") return;
  if (e.key === " ") {
    e.preventDefault();
    $("trimPlay").click();
  } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && editor.peaks) {
    // Arrow keys move the playhead 1 second (with Shift: a tenth).
    e.preventDefault();
    const step = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 0.1 : 1);
    const playing = !player.paused, stopAt = editor.stopAt;
    seek(editor.pos + step);
    if (playing) play(editor.pos, stopAt);
  }
});
window.addEventListener("resize", () => { if (!$("trimModal").hidden) drawWave(); });

// ---- adding to the queue

let convertBusy = false;
$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  // (3.25) The link you copied is waiting in the box: Convert takes it.
  let copied = null;
  if (!$("url").value.trim() && !$("convert").dataset.show && !$("copiedOffer").hidden) {
    copied = $("copiedThumb").cloneNode(true);
    copied._spot = $("copiedThumb").getBoundingClientRect();
    $("copiedUse").click();
  }
  const url = $("url").value.trim();
  // (3.25) "Show file": the button is showing what you just made.
  if ($("convert").dataset.show && !url) {
    const id = Number($("convert").dataset.show) || $("convert").dataset.show;
    cvButtonReset();
    api("/api/show-file", { id });
    return;
  }
  if ($("convert").classList.contains("cv-show")) cvButtonReset();
  // A trim or playlist from a link that was changed since doesn't count.
  const same = url === previewUrl;
  const part = trim && same ? { start: trim.start.toFixed(1), end: trim.end.toFixed(1) } : {};
  const items = playlist && same ? playlist.entries.filter((entry) => picked.has(entry.url)) : null;
  if (items && !items.length) return;
  // (3.25) An empty box or plain words: say so right away, before asking where to save, and keep what was typed.
  if (!items) {
    const problem = !url ? "Paste a link first."
      : !linksIn(url).length && !looksLikeLink(url) && !/[\w-]+\.[a-z]{2,}\//i.test(url)
        ? "That doesn't look like a link. Copy the address from YouTube, TikTok or another site." : "";
    if (problem) {
      $("notice").className = "notice error";
      $("notice").textContent = problem;
      $("url").focus();
      return;
    }
  }
  if (convertBusy) return; // a double click or double Enter starts it once
  convertBusy = true;
  try {
    if (libraryOn()) {
      // (3.1.3) Asks for the name and category, then it's downloaded into a temporary file and uploaded.
      const title = !items && same ? $("previewTitle").textContent : "";
      const res = await askToLibrary(title, items ? items.length : 0, (library) => items
        ? api("/api/convert-many", { format: "mp3", items, library })
        : api("/api/convert", { url, format: "mp3", library, ...part }));
      if (!res) return; // Cancel
      linksIn(url).concat(url).forEach((l) => offerSeen.add(l));
      $("url").value = "";
      hidePreview();
      urlBoxChanged();
      $("url").focus();
      $("notice").className = "notice";
      $("notice").textContent = "";
      return;
    }
    const folder = await whereToSave();
    if (!folder) return;
    cvFlyFrom(items ? null : copied || (same ? $("previewThumb") : null));
    linksIn(url).concat(url).forEach((l) => offerSeen.add(l)); // don't offer it again afterwards
    $("url").value = "";
    hidePreview();
    urlBoxChanged();
    $("url").focus();
    cvButtonWatch();
    const res = items ? await api("/api/convert-many", { format, items, folder }) : await api("/api/convert", { url, format, folder, ...part });
    if (!res.ok) cvButtonReset();
    $("notice").className = res.ok ? "notice" : "notice error";
    $("notice").textContent = res.ok ? "" : res.error;
  } finally {
    convertBusy = false;
    refresh();
  }
});

// ---- (3.0) Paste and clear in the link box, "Use the link you copied?", and the Thumbnail button

// The text on the clipboard. The app reads it (no permission popup); ask: may the window ask itself
// (only when Paste is clicked, never by itself, since it could show a permission popup).
async function clipboardText(ask) {
  const res = await api("/api/clipboard-text", {}).catch(() => ({ ok: false }));
  if (res.ok) return String(res.text || "");
  if (ask && res.fallback && navigator.clipboard) {
    try { return await navigator.clipboard.readText(); } catch (e) { /* not allowed */ }
  }
  return "";
}

// Paste when the box is empty, clear (x) when it isn't.
function urlBoxChanged() {
  const filled = !!$("url").value;
  $("urlPaste").hidden = filled;
  $("urlClear").hidden = !filled;
  if (filled) hideOffer();
}

let pasteTimer = null;
$("urlPaste").addEventListener("click", async (e) => {
  e.preventDefault();
  const text = (await clipboardText(true)).trim();
  if (!text) {
    $("urlPasteText").textContent = "Nothing copied";
    $("urlPaste").classList.add("flash");
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(() => { $("urlPasteText").textContent = "Paste"; $("urlPaste").classList.remove("flash"); }, 1800);
    return;
  }
  const links = linksIn(text);
  offerSeen.add(text);
  $("url").value = links.length > 1 ? links.join(" ") : links[0] || text;
  $("url").dispatchEvent(new Event("input"));
  $("url").focus();
});
$("urlClear").addEventListener("click", (e) => {
  e.preventDefault();
  $("url").value = "";
  $("url").dispatchEvent(new Event("input"));
  $("url").focus();
});

// A link copied in another app (like YouTube in the browser): offered under the box when you come
// to the Link page. Only links to video and music sites, and each one only once.
const offerSeen = new Set();
let offerText = "";
const MEDIA_SITE = /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|tiktok\.com|twitch\.tv|instagram\.com|x\.com|twitter\.com|vimeo\.com|soundcloud\.com|reddit\.com|facebook\.com|fb\.watch|kick\.com|dailymotion\.com|bandcamp\.com|streamable\.com|bilibili\.com)\//i;

const copiedLinks = (text) => linksIn(text).filter((l) => MEDIA_SITE.test(l));

smoothHidden($("copiedOffer")); // (motion.js: it fades out before it goes)
function hideOffer() {
  if (offerText) offerSeen.add(offerText);
  offerText = "";
  $("copiedOffer").hidden = true;
}

async function checkCopied() {
  if ($("videoTab").hidden || document.hidden || $("url").value.trim() || convertBusy) return;
  const text = (await clipboardText(false)).trim();
  const links = copiedLinks(text);
  if (!links.length || offerSeen.has(text) || links.every((l) => offerSeen.has(l)) || text === offerText) return;
  if ($("videoTab").hidden || $("url").value.trim()) return;
  offerText = text;
  const short = (l) => l.replace(/^https?:\/\/(www\.)?/i, "").slice(0, 70);
  $("copiedTitle").textContent = links.length > 1 ? `${links.length} links` : short(links[0]);
  setThumb($("copiedThumb"), "", "mp4");
  $("copiedOffer").hidden = false;
  if (links.length === 1) {
    // Its title and picture (the lookup is kept, so "Use it" opens straight away).
    const res = await api("/api/info", { url: links[0] }).catch(() => null);
    if (offerText !== text || !res || !res.ok) return;
    cvSay($("copiedTitle"), res.preview.title || short(links[0]));
    cvThumb($("copiedThumb"), res.preview.thumbnail, "mp4");
  }
}
$("copiedUse").addEventListener("click", () => {
  const links = copiedLinks(offerText);
  hideOffer();
  if (!links.length) return;
  $("url").value = links.join(" ");
  $("url").dispatchEvent(new Event("input"));
  $("url").focus();
});
$("copiedNo").addEventListener("click", hideOffer);
window.addEventListener("focus", () => setTimeout(checkCopied, 150));
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(checkCopied, 150); });
function linkTabChanged(tab) {
  if (tab === "video") setTimeout(checkCopied, 100); else hideOfferQuietly();
  if (tab === "home") setTimeout(homeCheckCopied, 100);
  else if (typeof homeOfferHide === "function") homeOfferHide(); // not there yet while the app starts
}
// Leaving the page doesn't count as "no thanks": it can be offered again when you come back.
function hideOfferQuietly() {
  offerText = "";
  $("copiedOffer").hidden = true;
}

// The video's thumbnail, saved as a JPG (it shows up in Downloads like the rest).
$("thumbGet").addEventListener("click", async () => {
  if (!previewUrl || playlist) return;
  const url = previewUrl;
  const folder = await whereToSave();
  if (!folder) return;
  const res = await api("/api/thumbnail", { url, folder }).catch(() => ({ ok: false, error: "Couldn't reach the app." }));
  $("notice").className = res.ok ? "notice" : "notice error";
  $("notice").textContent = res.ok ? "" : res.error;
  if (res.ok) {
    $("thumbGetText").textContent = "Saving...";
    setTimeout(() => { $("thumbGetText").textContent = "Thumbnail"; }, 1500);
  }
  refresh();
});

$("change").addEventListener("click", () => openSettings("save"));
// "Check now" in Settings: when it finds an update, Settings closes so you see the update popup
// (it was hidden behind Settings). Otherwise the line under it says you're up to date.
let checkFromSettings = null;
$("checkNow").addEventListener("click", () => {
  dismissedUpdate = null;
  checkFromSettings = { at: Date.now(), seen: false };
  $("setVersionLine").textContent = "Checking...";
  api("/api/check-updates", {}).then(refresh);
});
function settingsCheckDone(s) {
  const c = checkFromSettings;
  if (!c) return;
  if (s.checking) c.seen = true;
  if (!s.appUpdate && (s.checking || (!c.seen && Date.now() - c.at < 4000))) return;
  checkFromSettings = null;
  if (s.appUpdate) {
    $("setVersionLine").textContent = `Version ${s.appUpdate.version} is ready to install.`;
    if (typeof closeSettings === "function") closeSettings();
  } else {
    $("setVersionLine").textContent = s.checkFailed
      ? `Couldn't reach GitHub to check. You have ${s.version}. Try again in a minute.`
      : `You have the newest version (${s.version}).`;
  }
}
$("autoUpdate").addEventListener("change", async () => render(await api("/api/auto-update", { on: $("autoUpdate").checked })));
$("clear").addEventListener("click", () => api("/api/clear", {}).then(refresh));
$("updateInstall").addEventListener("click", async () => {
  $("updateInstall").disabled = true;
  const res = await api("/api/install-app-update", {}).catch(() => ({ ok: false, error: "Couldn't reach the app." }));
  $("updateInstall").disabled = false;
  if (!res.ok) $("updateText").textContent = res.error;
  else refresh();
});
$("updateLater").addEventListener("click", () => {
  dismissedUpdate = $("updateModal").dataset.version;
  $("updateModal").hidden = true;
});

// ---- drawing the window from the app's state

// (3.25) Something just finished: its row glows softly in yellow for a moment.
function cvGlow(el) {
  if (!window.VHM || VHM.calm()) return;
  const glow = (n) => `inset 0 0 0 400px color-mix(in srgb, var(--accent) ${n}%, transparent)`;
  el.animate([{ boxShadow: glow(0) }, { boxShadow: glow(20), offset: .16 }, { boxShadow: glow(0) }], { duration: 2200, easing: "ease-out" });
}
// New words fade in, so a text never just flips.
function cvSay(el, text) {
  if (el.textContent === text) return;
  el.textContent = text;
  if (window.VHM && !VHM.calm() && el.offsetWidth) el.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: VHM.EASE });
}
// A percentage counts up between two looks at the app instead of skipping numbers.
function cvPercent(el, pct, fmt) {
  if (el.dataset.vhmN === String(pct) && el.textContent) return;
  const from = parseFloat(el.dataset.vhmN) || 0;
  VHM.countUp(el, pct, { dur: 700, from: el.textContent && from < pct ? from : pct, fmt });
}
// A picture fades in when it arrives.
function cvThumb(el, url, fmt) {
  const had = el.style.backgroundImage;
  setThumb(el, url, fmt);
  if (url && el.style.backgroundImage !== had && !VHM.calm()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 480, easing: "ease-out" });
}
function renderJob(el, job) {
  if (!el) {
    el = document.createElement("div");
    el.innerHTML = `
      <div class="thumb"></div>
      <div class="body">
        <div class="title"></div>
        <div class="line"><span class="badge"></span><span class="msg"></span></div>
        <div class="bar"><div></div></div>
      </div>
      <div class="pct"></div>
      <div class="actions"></div>
      <span class="cv-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
    el.dataset.id = job.id;
  }
  const sig = JSON.stringify(job);
  if (el.dataset.sig === sig) return el; // unchanged: long lists stay cheap
  el.dataset.sig = sig;
  // (3.22) Just finished (seen working before): the check mark pops in.
  const was = el.dataset.status;
  el.dataset.status = job.status;
  el.className = "job " + job.status;
  if (job.status === "done" && was && was !== "done" && window.VHM) { VHM.pop(el.querySelector(".cv-check"), { from: .3, dur: 520 }); cvGlow(el); }
  const lib = job.library; // (3.1.3) went straight into the Library: there's no file on the PC
  setDrag(el, job.status === "done" && !lib ? { kind: "job", id: job.id } : null);
  el.title = job.status === "done" && !lib ? DRAG_HINT : "";
  cvThumb(el.querySelector(".thumb"), job.thumbnail, lib ? "mp3" : job.format);
  el.querySelector(".title").textContent = job.title;
  el.querySelector(".title").title = job.title;
  el.querySelector(".badge").textContent = (lib ? ["Library", lib.categoryName, lib.genre, job.trimLabel]
    : [job.format.toUpperCase(), job.qualityLabel.replace(/ \(.*\)/, ""), job.trimLabel]).filter(Boolean).join(" · ");
  if (was && was !== job.status) cvSay(el.querySelector(".msg"), job.message); else el.querySelector(".msg").textContent = job.message;

  const bar = el.querySelector(".bar");
  bar.hidden = job.status !== "active";
  bar.classList.toggle("indeterminate", !job.progress || job.progress >= 100);
  bar.firstElementChild.style.width = job.progress && job.progress < 100 ? job.progress + "%" : "";
  const pct = el.querySelector(".pct");
  if (job.status === "active" && job.progress && job.progress < 100) cvPercent(pct, Math.floor(job.progress), (n) => Math.floor(n) + "%");
  else { cancelAnimationFrame(pct._vhmRaf); pct.textContent = ""; delete pct.dataset.vhmN; }

  const actions = el.querySelector(".actions");
  const wanted = { queued: ["remove"], active: job.cancel || job.uploading ? [] : ["stop"],
    done: lib ? ["remove"] : ["folder", "remove"], error: ["retry", "remove"] }[job.status];
  if (actions.dataset.kind !== wanted.join()) {
    if (actions.dataset.kind !== undefined) VHM.pop(actions, { from: .8, dur: 360 });
    actions.dataset.kind = wanted.join();
    actions.innerHTML = "";
    const titles = { remove: "Remove from list", retry: "Try again", folder: "Show in folder", stop: "Stop this download" };
    const routes = { remove: "/api/remove", retry: "/api/retry", folder: "/api/show-file", stop: "/api/cancel" };
    for (const kind of wanted) {
      const b = document.createElement("button");
      b.className = "icon-button";
      b.title = titles[kind];
      b.innerHTML = ICONS[kind];
      b.onclick = () => api(routes[kind], { id: job.id }).then(refresh);
      actions.append(b);
    }
  }
  return el;
}

const DRAG_TIP_TIMES = 3;
const tipCounted = new Set(); // finished downloads already counted for the tip

function renderQueue(jobs) {
  $("queue").classList.toggle("show", jobs.length > 0);
  $("clear").hidden = !jobs.some((j) => j.status === "done" || j.status === "error");
  // (3.0) The drag tip shows for the first few finished downloads, then it's known.
  for (const j of jobs) {
    if (j.status === "done" && !j.library && !tipCounted.has(j.id)) {
      tipCounted.add(j.id);
      if ((loadPref("dragTipSeen") || 0) < DRAG_TIP_TIMES) savePref("dragTipSeen", (loadPref("dragTipSeen") || 0) + 1);
      else tipCounted.late = true;
    }
  }
  $("dragTip").hidden = !jobs.some((j) => j.status === "done" && !j.library) || !!tipCounted.late;
  cvLastJobs = jobs;
  cvButtonState(jobs);
  const list = $("jobs");
  const existing = new Map([...list.children].map((el) => [el.dataset.id, el]));
  const ordered = [...jobs].reverse(); // newest on top
  // (New ones rise in, the rest glides: cvmotion.js.)
  ordered.forEach((job, i) => {
    const el = renderJob(existing.get(String(job.id)), job);
    existing.delete(String(job.id));
    if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null);
  });
  existing.forEach((el) => el.remove());
  if (cvFly && cvMine) {
    const job = ordered.find((j) => !cvMine.before.has(j.id));
    if (job) cvFlyTo(list.querySelector(`[data-id="${job.id}"] .thumb`));
  }
}

// (3.25) Press Convert, and the link's picture flies from where it was down into its row in Downloads.
let cvFly = null;
function cvFlyFrom(thumb) {
  const image = thumb && thumb.style.backgroundImage, spot = thumb && (thumb._spot || thumb.getBoundingClientRect());
  cvFly = image && spot.width && !VHM.calm() ? { image, spot, at: performance.now() } : null;
}
function cvFlyTo(thumb) {
  const { image, spot: a, at } = cvFly;
  cvFly = null;
  if (!thumb || $("videoTab").hidden || performance.now() - at > 5000) return;
  const b = thumb.getBoundingClientRect();
  if (!b.width || b.top > innerHeight) return; // its row is further down than you can see
  const el = document.createElement("div");
  el.className = "cv-fly";
  el.style.cssText = `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px`;
  el.style.backgroundImage = image;
  document.body.append(el);
  const x = a.left + a.width / 2 - b.left - b.width / 2, y = a.top + a.height / 2 - b.top - b.height / 2, big = a.width / b.width;
  const time = { duration: 720, easing: "cubic-bezier(.45, .05, .2, 1)" };
  thumb.animate([{ opacity: 0 }, { opacity: 0 }], time);
  // It lifts off a little first, then swoops down in a curve.
  el.animate([
    { transform: `translate(${x}px, ${y}px) scale(${big})`, boxShadow: "0 0 0 rgba(0, 0, 0, 0)" },
    { transform: `translate(${x * .82 + 26}px, ${y * .5}px) scale(${(big * 1.08 + 1) / 2})`, boxShadow: "0 18px 40px rgba(0, 0, 0, .5)", offset: .45 },
    { transform: "none", boxShadow: "0 0 0 rgba(0, 0, 0, 0)" },
  ], time).finished.catch(() => {}).then(() => el.remove());
}

// The popup that offers a new version of the app.
let dismissedUpdate = null;
let closing = false;

function renderUpdatePopup(s) {
  const update = s.appUpdate;
  const modal = $("updateModal");
  const installing = s.appUpdateProgress !== null;
  modal.hidden = !update || (!installing && dismissedUpdate === update.version);
  if (modal.hidden) return;
  modal.dataset.version = update.version;
  if (installing) modal.dataset.shown = "";
  $("updateActions").hidden = installing;
  $("updateBar").hidden = !installing;
  $("updateBar").firstElementChild.style.width = installing ? s.appUpdateProgress + "%" : "";
  if (!installing) {
    $("updateHeading").textContent = "Update available";
    if (!$("updateInstall").disabled && modal.dataset.shown !== update.version) {
      modal.dataset.shown = update.version;
      $("updateText").textContent = `Version ${update.version} of VaultHub is ready to install. You have ${s.version}.`;
    }
  } else if (s.appUpdateProgress < 100) {
    $("updateHeading").textContent = "Updating...";
    $("updateText").textContent = "Downloading the new version.";
  } else {
    $("updateHeading").textContent = "Almost done";
    $("updateText").textContent = "The installer is opening. Click Install, and the app opens again when it's finished.";
    if (!closing) {
      closing = true;
      setTimeout(() => window.close(), 2500);
    }
  }
}

function render(s) {
  if (!s || !s.quality) return; // (an answer that's only an error)
  $("version").textContent = "Version " + s.version;
  $("sideVersion").textContent = "Version " + s.version;
  if (typeof drawAbout === "function") drawAbout(s);  // (Settings > About)
  if (typeof checkWhatsNew === "function") checkWhatsNew(s);
  const key = format + ":" + s.quality[format];
  if (key !== shownQuality) {
    $("quality").innerHTML = "";
    for (const [value, label] of s.qualities[format]) $("quality").add(new Option(label, value));
    $("quality").value = s.quality[format];
    shownQuality = key;
  }
  fmtButtonText();
  $("checkNow").disabled = s.checking;
  settingsCheckDone(s);
  $("autoUpdate").checked = s.autoUpdate;
  $("normalize").checked = s.normalize;
  if (s.notice) {
    $("notice").className = "notice " + s.notice.kind;
    $("notice").textContent = s.notice.text;
  } else if (!$("notice").classList.contains("error")) {
    $("notice").textContent = "";
  }
  renderQueue(s.jobs);
  if (typeof notifyJobs === "function") notifyJobs(s.jobs);
  if (typeof renderFiles === "function") renderFiles(s.files, s.fileScans, s.watches);
  if (typeof renderResolve === "function") renderResolve(s.resolveTools, s.project);
  if (typeof renderHistoryVersion === "function") renderHistoryVersion(s.historyVersion);
  if (typeof renderSfxUploads === "function") renderSfxUploads(s.sfxUploads);
  renderUpdatePopup(s);
  if (typeof notifyUpdate === "function") notifyUpdate(s);
  if (typeof syncSettings === "function") syncSettings(s);
  if (typeof renderOnline === "function") renderOnline(s.online);
}

let failedChecks = 0;
let lastState = "";
let lastRenderAt = 0;
let lastChangeAt = 0;
async function refresh() {
  try {
    const text = await (await fetch("/api/state")).text();
    // Nothing changed (most of the time): skip redrawing the whole list. Still redrawn now and then.
    const key = format + "\n" + text;
    if (key !== lastState) lastChangeAt = Date.now();
    if (key !== lastState || (!document.hidden && Date.now() - lastRenderAt > 5000)) {
      render(JSON.parse(text));
      lastState = key;
      lastRenderAt = Date.now();
    }
    failedChecks = 0;
  } catch (e) {
    // The app isn't answering: it was closed (or is updating).
    if (++failedChecks === 6 && !closing) {
      $("notice").className = "notice error";
      $("notice").textContent = "VaultHub was closed. Close this window and open the app again.";
    }
  }
}
showFormatExtras();
// Ask again only after the last answer came back (so a busy moment can't stack up requests),
// and less often while the window is minimized.
// Quick while something is going on (the answer keeps changing), calmer when it's all quiet.
async function keepRefreshing() {
  await refresh();
  // (3.12.3) Nothing going on for a while: every 2 seconds is plenty.
  const quiet = Date.now() - lastChangeAt;
  setTimeout(keepRefreshing, document.hidden ? 5000 : quiet < 4000 ? 500 : quiet < 30000 ? 1000 : 2000);
}
keepRefreshing();
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
// (The token from the address: a goodbye message can't carry the window's cookie when it closes.)
window.addEventListener("pagehide", () => navigator.sendBeacon("/api/bye?t=" + encodeURIComponent(new URLSearchParams(location.search).get("t") || "")));

// (3.25) The Convert button shows how far the download you just started is, then turns into "Show file".
let cvLastJobs = [], cvMine = null, cvShowTimer = null;
function cvButtonWatch() { cvMine = { before: new Set(cvLastJobs.map((j) => j.id)) }; }
function cvButtonReset() {
  cvMine = null;
  clearTimeout(cvShowTimer);
  const b = $("convert");
  b.classList.remove("cv-busy", "cv-show");
  b.style.removeProperty("--p");
  delete b.dataset.show;
  const text = $("convertState"), was = !text.hidden;
  cancelAnimationFrame(text._vhmRaf);
  delete text.dataset.vhmN;
  text.hidden = true;
  text.textContent = "";
  if (was) VHM.swap($("convertText"), () => {});
}
function cvButtonState(jobs) {
  if (!cvMine) return;
  const mine = jobs.filter((j) => !cvMine.before.has(j.id) && !j.library);
  if (!mine.length) return;
  const b = $("convert"), busy = mine.filter((j) => j.status === "active" || j.status === "queued");
  if (busy.length) {
    const pct = Math.floor(mine.reduce((n, j) => n + (j.status === "done" ? 100 : j.status === "active" ? Math.min(99, j.progress || 0) : 0), 0) / mine.length);
    b.classList.add("cv-busy");
    b.classList.remove("cv-show");
    b.style.setProperty("--p", pct + "%");
    const text = $("convertState"), first = text.hidden;
    text.hidden = false;
    if (first || !pct) cvSay(text, pct ? `Converting ${pct}%` : "Starting...");
    else cvPercent(text, pct, (n) => `Converting ${Math.floor(n)}%`);
    return;
  }
  const done = mine.filter((j) => j.status === "done");
  if (!done.length) return cvButtonReset(); // it didn't work: the list says why
  if (b.classList.contains("cv-show")) return;
  b.classList.remove("cv-busy");
  b.classList.add("cv-show");
  b.dataset.show = done[done.length - 1].id;
  cancelAnimationFrame($("convertState")._vhmRaf);
  $("convertState").hidden = false;
  cvSay($("convertState"), done.length > 1 ? "Show files" : "Show file");
  if (window.VHM && !VHM.calm()) b.animate([{ transform: "scale(.96)" }, { transform: "none" }], { duration: 420, easing: VHM.SPRING });
  clearTimeout(cvShowTimer);
  cvShowTimer = setTimeout(cvButtonReset, 30000);
}
$("url").addEventListener("input", () => { if ($("convert").classList.contains("cv-show")) cvButtonReset(); });
