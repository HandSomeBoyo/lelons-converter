// (3.6.0) Live > Twitch stats: your Twitch channel, its followers over time, your past streams and top clips.
// The numbers come from Twitch (/api/live-tw-stats); viewers per stream come from VaultHub's own notes (Stream stats).

const LTS = { days: loadPref("ltsDays") || 30, data: null, busy: false };

function ltsLength(text) { // "3h4m12s" -> "3h 4m"
  return (String(text || "").replace(/\d+s$/, "") || String(text || "")).replace(/(\d+)([hms])/g, "$1$2 ").trim();
}
function ltsHours(mins) { return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins || 0} min`; }
function ltsOpen(url) { if (url) api("/api/games-open", { url }).catch(() => {}); }

async function ltsDraw(force) {
  const box = $("lvTwitch");
  if (!LTS.data) box.innerHTML = `<h1 class="headline">Your Twitch.<br><em>How it's doing.</em></h1><p class="lv-muted">Loading...</p>`;
  if (LTS.busy) return;
  LTS.busy = true;
  const res = await api("/api/live-tw-stats", { days: LTS.days, force: !!force }).catch(() => null);
  LTS.busy = false;
  if ($("lvtwitchTab").hidden) return;
  if (!res || !res.ok) {
    box.innerHTML = `<h1 class="headline">Your Twitch.<br><em>How it's doing.</em></h1>
      <div class="lv-card"><p class="lv-muted">${lvEsc((res && res.error) || "Can't reach Twitch right now.")}</p><button type="button" class="small-button" id="ltsAgain">Try again</button></div>`;
    $("ltsAgain").onclick = () => ltsDraw(true);
    return;
  }
  LTS.data = res;
  const st = res.stats || {};
  if (!res.channel || !st.signedIn) {
    box.innerHTML = `<h1 class="headline">Your Twitch.<br><em>How it's doing.</em></h1>
      <div class="nothing"><span class="nothing-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h15v9.5l-4 4h-4l-3 3v-3H5z"/><path d="M11 8.5v4M15.5 8.5v4"/></svg></span><h2>See how your channel is doing</h2>
        <p>Followers over time, subscribers, your past streams and your top clips.</p>
        <button type="button" class="small-button" id="ltsSetup">Sign in with Twitch</button></div>`;
    $("ltsSetup").onclick = () => { showTab("live"); if (typeof lvOpenSetup === "function") lvOpenSetup(); };
    return;
  }
  const t = res.totals || {};
  const partner = st.partner === "partner" ? "Twitch Partner" : st.partner === "affiliate" ? "Twitch Affiliate" : "";
  const range = { 7: "this week", 30: "in 30 days", 90: "in 90 days" }[res.days] || `in ${res.days} days`;
  box.innerHTML = `
    <div class="lts-head">
      <button type="button" class="lts-who" id="ltsChannel" title="Open your channel on Twitch">
        <span class="hw-tw-face">${st.avatar ? `<img alt="" src="${lvEsc(st.avatar)}">` : lvEsc((st.name || "?").slice(0, 1).toUpperCase())}</span>
        <span><b>${lvEsc(st.name)}</b><small>${lvEsc([partner, "twitch.tv/" + st.login].filter(Boolean).join(" · "))}</small></span>
        <span class="hw-tag ${st.live ? "live" : ""}">${st.live ? `Live · ${lvNum(st.viewers)}` : "Offline"}</span>
      </button>
      <span class="sp"></span>
      <div class="find-sources stats-range" id="ltsRange">${[7, 30, 90].map((d) => `<button type="button" data-days="${d}" class="${d === res.days ? "active" : ""}">${d} days</button>`).join("")}</div>
      <button type="button" class="icon-button" id="ltsRefresh" title="Look again"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5"/><path d="M20 3.5v5h-5"/></svg></button>
    </div>
    ${st.live ? `<p class="lv-muted lts-live">Live now: ${lvEsc(st.title)}${st.game ? " · " + lvEsc(st.game) : ""}</p>` : ""}
    <div class="lv-nums lts-nums">
      <div class="lv-num"><small>Followers</small><b>${lvNum(st.followers)}</b>${st.gained != null ? `<i>+${lvNum(st.gained)} ${range}</i>` : ""}</div>
      <div class="lv-num"><small>Subscribers</small><b>${lvNum(st.subs)}</b></div>
      <div class="lv-num"><small>Average viewers</small><b>${lvNum(t.average)}</b></div>
      <div class="lv-num"><small>Most watching</small><b>${lvNum(t.peak)}</b></div>
      <div class="lv-num"><small>Time live</small><b>${t.streams ? ltsHours(t.minutes).replace(/ min$/, "m").replace(" h ", "h ") : "–"}</b>${t.streams ? `<i class="lts-plain">${t.streams} ${t.streams === 1 ? "stream" : "streams"}</i>` : ""}</div>
    </div>
    <div class="lv-card lts-chart-card"><h3>Followers over time</h3><div class="lts-chart" id="ltsChart"></div></div>
    <div class="lv-grid">
      <div class="lv-col"><div class="lv-card"><h3>Past streams</h3><div id="ltsStreams"></div></div></div>
      <div class="lv-col"><div class="lv-card"><h3>Top clips <span class="lv-muted">${range}</span></h3><div id="ltsClips"></div></div></div>
    </div>
    <p class="lv-muted lts-foot">Viewer numbers come from streams you did with VaultHub open. Twitch keeps past streams for 7 to 60 days.</p>`;
  $("ltsChannel").onclick = () => ltsOpen("https://www.twitch.tv/" + st.login);
  $("ltsRefresh").onclick = () => ltsDraw(true);
  box.querySelectorAll("#ltsRange button").forEach((b) => b.onclick = () => {
    LTS.days = Number(b.dataset.days); savePref("ltsDays", LTS.days);
    box.querySelectorAll("#ltsRange button").forEach((x) => x.classList.toggle("active", x === b));
    ltsDraw();
  });
  ltsChart(st.series || []);
  ltsStreams(st.videos || [], res.streams || []);
  ltsClips(st.clips || []);
  if (typeof lvMotionIn === "function") lvMotionIn(box);
}

function ltsChart(series) {
  const box = $("ltsChart");
  const points = series.map(([day, v]) => [Date.parse(day + "T00:00:00Z"), v, day]);
  if (points.length < 2) { box.innerHTML = `<div class="stats-chart-empty">Not enough days for a graph yet.</div>`; return; }
  const W = Math.max(320, Math.round(box.clientWidth) || 640), H = 200, L = 46, R = 12, T = 12, B = 26;
  const x0 = points[0][0], x1 = points[points.length - 1][0];
  let lo = Math.min(...points.map((p) => p[1])), hi = Math.max(...points.map((p) => p[1]));
  if (hi === lo) hi = lo + 1;
  const step = niceStep((hi - lo) / 3 || 1);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const X = (x) => L + (x - x0) / (x1 - x0 || 1) * (W - L - R);
  const Y = (v) => T + (hi - v) / (hi - lo || 1) * (H - T - B);
  const day = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  let grid = "";
  for (let v = lo; v <= hi + step / 2; v += step) grid += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${shortNumber(v)}</text>`;
  grid += `<text x="${L}" y="${H - 6}">${day(points[0][2])}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${day(points[points.length - 1][2])}</text>`;
  const line = points.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
  const area = `${line}L${X(x1).toFixed(1)},${Y(lo)}L${X(x0).toFixed(1)},${Y(lo)}Z`;
  const end = points[points.length - 1];
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="stats-svg ch-svg">
    <defs><linearGradient id="ltsFade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9146ff" stop-opacity=".3"/><stop offset="1" stop-color="#9146ff" stop-opacity="0"/></linearGradient></defs>
    <g class="stats-grid-lines">${grid}</g><path class="ch-area" d="${area}" fill="url(#ltsFade)"/>
    <g class="stats-lines"><path d="${line}" pathLength="1" style="stroke:#9146ff"/><circle cx="${X(end[0])}" cy="${Y(end[1])}" r="3.5" style="fill:#9146ff;animation-delay:900ms"/></g>
    <line class="stats-cursor" y1="${T}" y2="${H - B}" hidden/><circle class="ch-dot" r="4" hidden style="fill:#9146ff"/></svg><div class="stats-tip" hidden></div>`;
  const svg = box.querySelector("svg"), cursor = box.querySelector(".stats-cursor"), dot = box.querySelector(".ch-dot"), tip = box.querySelector(".stats-tip");
  svg.onmousemove = (e) => {
    const rect = svg.getBoundingClientRect();
    const at = x0 + ((e.clientX - rect.left) / rect.width * W - L) / (W - L - R) * (x1 - x0);
    const p = points.reduce((best, q) => Math.abs(q[0] - at) < Math.abs(best[0] - at) ? q : best, points[0]);
    cursor.setAttribute("x1", X(p[0])); cursor.setAttribute("x2", X(p[0]));
    dot.setAttribute("cx", X(p[0])); dot.setAttribute("cy", Y(p[1]));
    cursor.hidden = dot.hidden = false;
    tip.replaceChildren(Object.assign(document.createElement("b"), { textContent: day(p[2]) }),
      Object.assign(document.createElement("span"), { textContent: `${p[1].toLocaleString()} followers` }));
    tip.hidden = false;
    tip.style.left = Math.min(Math.max(X(p[0]) / W * rect.width, 80), rect.width - 80) + "px";
  };
  svg.onmouseleave = () => { cursor.hidden = dot.hidden = tip.hidden = true; };
}

function ltsStreams(videos, local) {
  const box = $("ltsStreams");
  // A Twitch video and VaultHub's notes are the same stream when they started within 10 minutes of each other.
  const used = new Set();
  const rows = videos.map((v) => {
    const mine = local.find((s) => !used.has(s.id) && v.when && Math.abs(s.start - v.when) < 600);
    if (mine) used.add(mine.id);
    return { v, s: mine };
  });
  for (const s of local) if (!used.has(s.id)) rows.push({ v: null, s });
  rows.sort((a, b) => ((b.v && b.v.when) || b.s.start) - ((a.v && a.v.when) || a.s.start));
  if (!rows.length) { box.innerHTML = `<p class="lv-muted">No streams in this time.</p>`; return; }
  box.replaceChildren(...rows.slice(0, 12).map(({ v, s }) => {
    const el = document.createElement("div");
    el.className = "lts-stream";
    const when = (v && v.when) || s.start;
    const thumb = v && v.thumbnail && !v.thumbnail.includes("404_processing") ? `<img alt="" loading="lazy" src="${lvEsc(v.thumbnail)}">` : "";
    const meta = [new Date(when * 1000).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }),
      v && v.length ? ltsLength(v.length) : s ? ltsHours(s.minutes) : "", v && v.views != null ? `${lvNum(v.views)} views` : ""].filter(Boolean).join(" · ");
    el.innerHTML = `<button type="button" class="lts-thumb" title="${v ? "Watch it on Twitch" : "Twitch doesn't have this one anymore"}" ${v ? "" : "disabled"}>${thumb}</button>
      <div class="lts-stream-text"><b></b><small>${lvEsc(meta)}</small>
      ${s ? `<span class="lts-chips"><span>${lvNum(s.average)} average</span><span>${lvNum(s.peak)} most</span>${s.followers ? `<span class="up">+${lvNum(s.followers)} followers</span>` : ""}</span>` : ""}</div>
      ${s ? `<button type="button" class="link lts-more">Stream stats</button>` : ""}`;
    el.querySelector("b").textContent = el.querySelector("b").title = (v && v.title) || s.title;
    if (v) el.querySelector(".lts-thumb").onclick = () => ltsOpen(v.url);
    if (s) el.querySelector(".lts-more").onclick = () => { LV.statsId = s.id; showTab("lvstats"); };
    return el;
  }));
}

function ltsClips(clips) {
  const box = $("ltsClips");
  if (!clips.length) { box.innerHTML = `<p class="lv-muted">No clips in this time. Press your Clip key on the Console while you're live to make one.</p>`; return; }
  const grid = document.createElement("div");
  grid.className = "lts-clips";
  grid.replaceChildren(...clips.slice(0, 6).map((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hw-tw-vod";
    b.title = "Watch it on Twitch";
    b.innerHTML = `<span class="hw-tw-thumb">${c.thumbnail ? `<img alt="" loading="lazy" src="${lvEsc(c.thumbnail)}">` : ""}${c.seconds ? `<span class="upload-length">0:${String(Math.round(c.seconds)).padStart(2, "0")}</span>` : ""}</span><b></b><small>${lvEsc([c.views != null ? `${lvNum(c.views)} views` : "", c.by ? "by " + c.by : ""].filter(Boolean).join(" · "))}</small>`;
    b.querySelector("b").textContent = c.title;
    b.onclick = () => ltsOpen(c.url);
    return b;
  }));
  box.replaceChildren(grid);
}
