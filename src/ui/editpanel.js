// (4.0) One calm way to change the boxes on a page (Home and the Live console): a panel on the right with
// every box in a list (switch on or off, S/M/L, drag to change the order, the box's own options behind
// its arrow), and "+ Add a box" opens a gallery next to it with a small picture of each box. Pointing at a
// box in the gallery shows a dashed outline on the page where it will land. Switching a box off, moving one,
// a ready-made layout and Start over can be undone for a few seconds.
// The page hands open() an adapter (see homewidgets.js / lvlayout.js):
//   title, sub, noun ("box"/"card"), presets() [{id, name, on}], usePreset(id),
//   rows() [{id, name, desc, on, size, sizes: [[key, label, title]], opts: bool, note}] in the panel's order,
//   toggle(id, on), size(id, key), order(ids, movedId), preview(ids)?, add(id),
//   catalog() [{id, name, desc, cat, kind, on}], cats [names], hover(id|null), land(id|null), opts(id, box),
//   snap(), restore(snap), reset(), done(), focus?(id)
// Uses $ from app.js and VHM (vhmotion.js) when it's there. Everything moves with transform/opacity only,
// and stands still under "reduce motion" and the flat look.
const VHEdit = (() => {
  let cur = null;
  const calm = () => (window.VHM ? VHM.calm() : matchMedia("(prefers-reduced-motion: reduce)").matches) || document.documentElement.classList.contains("no-gpu");
  const SPRING = "cubic-bezier(.25, 1.15, .45, 1)";
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (cls, text, title) => { const b = el("button", cls, text); b.type = "button"; if (title) b.title = title; return b; };
  const ICON = {
    grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
  };

  // ------------------------------------------------------------ a little picture of a box, for the gallery
  function preview(kind) {
    const pv = el("div", "vhe-pv vhe-pv-" + (kind || "list"));
    const bars = (n, w = 88) => { for (let i = 0; i < n; i++) { const b = el("i", "vhe-bar"); b.style.width = (w - i * 17) + "%"; pv.append(b); } };
    if (kind === "people") { const r = el("span", "vhe-faces"); for (let i = 0; i < 4; i++) r.append(el("i")); pv.append(r); bars(1, 60); }
    else if (kind === "number") { pv.append(el("b", "vhe-num", "1,482")); bars(2, 70); }
    else if (kind === "chips") { const r = el("span", "vhe-chips"); for (let i = 0; i < 4; i++) r.append(el("i")); pv.append(r); }
    else if (kind === "input") { const r = el("span", "vhe-input"); r.append(el("i"), el("em")); pv.append(r); }
    else if (kind === "thumbs") { const r = el("span", "vhe-thumbs"); for (let i = 0; i < 3; i++) r.append(el("i")); pv.append(r); bars(1, 50); }
    else if (kind === "graph") pv.innerHTML = '<svg viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0 38 L14 30 L28 33 L42 20 L56 24 L70 12 L84 16 L98 6 L120 10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>';
    else if (kind === "video") { const r = el("span", "vhe-video"); r.append(el("i")); pv.append(r); }
    else if (kind === "chat") { for (let i = 0; i < 3; i++) { const r = el("span", "vhe-msg"); r.append(el("i"), el("em")); r.lastChild.style.width = [70, 45, 60][i] + "%"; pv.append(r); } }
    else if (kind === "meters") { const r = el("span", "vhe-meters"); for (let i = 0; i < 5; i++) { const m = el("i"); m.style.height = [60, 85, 40, 70, 50][i] + "%"; r.append(m); } pv.append(r); }
    else { for (let i = 0; i < 3; i++) { const r = el("span", "vhe-li"); r.append(el("i"), el("em")); r.lastChild.style.width = [75, 55, 65][i] + "%"; pv.append(r); } }
    return pv;
  }

  // ------------------------------------------------------------ open / close

  // How much room the page gives up on the right so nothing hides behind the panel (it keeps its left side).
  function room() {
    const m = document.querySelector("main");
    if (!m) return;
    const right = m.getBoundingClientRect().right;
    document.documentElement.style.setProperty("--vhe-room", Math.max(44, Math.round(right - (innerWidth - 384) + 28)) + "px");
  }

  function open(a) {
    if (cur) close(true);
    room();
    const panel = el("aside", "vhe");
    panel.setAttribute("aria-label", a.title);
    panel.innerHTML = `<div class="vhe-head"><h2></h2><button type="button" class="vhe-icon" data-close title="Done">${ICON.x}</button></div>
      <p class="vhe-sub"></p><div class="vhe-presets" role="tablist"><span class="vhe-pill" aria-hidden="true"></span></div>
      <div class="vhe-scroll"><h4></h4><div class="vhe-list"></div>
        <button type="button" class="vhe-add">${ICON.plus}<span></span></button></div>
      <div class="vhe-undo" hidden><span></span><button type="button">Undo</button></div>
      <div class="vhe-foot"><button type="button" class="vhe-ghost" data-reset>Start over</button><span class="sp"></span><button type="button" class="vhe-done" data-close>Done</button></div>`;
    panel.querySelector("h2").textContent = a.title;
    panel.querySelector(".vhe-sub").textContent = a.sub;
    panel.querySelector("h4").textContent = a.listTitle || "On this page";
    panel.querySelector(".vhe-add span").textContent = `Add a ${a.noun || "box"}`;
    document.body.append(panel);
    cur = { a, panel, rows: new Map(), added: new Set(), openOpts: null, gal: null };
    panel.querySelectorAll("[data-close]").forEach((b) => b.onclick = () => close());
    panel.querySelector("[data-reset]").onclick = () => undoable("Started over", () => a.reset());
    panel.querySelector(".vhe-add").onclick = () => (cur.gal ? closeGallery() : openGallery());
    panel.querySelector(".vhe-undo button").onclick = undo;
    document.documentElement.classList.add("vhe-open");
    if (a.page) { // another page opened: the panel goes too
      cur.watch = new MutationObserver(() => { if (a.page.hidden) close(); });
      cur.watch.observe(a.page, { attributes: true, attributeFilter: ["hidden"] });
    }
    if (!calm()) panel.animate([{ opacity: 0, transform: "translateX(28px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: SPRING });
    draw();
    if (!calm()) [...panel.querySelectorAll(".vhe-row")].forEach((r, i) =>
      r.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 60 + Math.min(i, 12) * 24, easing: SPRING, fill: "backwards" }));
  }

  function close(now) {
    if (!cur) return;
    const { a, panel } = cur;
    closeGallery(now);
    clearTimeout(cur.undoAt);
    if (cur.watch) cur.watch.disconnect();
    cur = null;
    document.documentElement.classList.remove("vhe-open");
    a.hover(null);
    if (now || calm()) panel.remove();
    else panel.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(28px)" }], { duration: 240, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" }).finished.then(() => panel.remove(), () => panel.remove());
    a.done();
  }

  // ------------------------------------------------------------ the list

  function draw() {
    if (!cur) return;
    const { a, panel } = cur;
    // the ready-made layouts, with a pill that slides to the one in use
    const bar = panel.querySelector(".vhe-presets"), presets = a.presets();
    bar.hidden = !presets.length;
    const sig = presets.map((p) => p.id).join();
    if (bar.dataset.sig !== sig) {
      bar.dataset.sig = sig;
      bar.querySelectorAll("button").forEach((b) => b.remove());
      for (const p of presets) {
        const b = btn("", p.name);
        b.dataset.p = p.id;
        b.onclick = () => undoable(`Layout: ${p.name}`, () => a.usePreset(p.id));
        bar.append(b);
      }
    }
    bar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", !!presets.find((p) => p.id === b.dataset.p && p.on)));
    requestAnimationFrame(() => pill(bar));
    // the rows: kept, so they can glide to new places
    const list = panel.querySelector(".vhe-list"), rows = a.rows();
    const before = new Map([...cur.rows].map(([id, r]) => [id, r.getBoundingClientRect().top]));
    const keep = new Set(rows.map((r) => r.id));
    for (const [id, r] of cur.rows) if (!keep.has(id)) { r.remove(); cur.rows.delete(id); }
    rows.forEach((info) => {
      let r = cur.rows.get(info.id);
      if (!r) { r = makeRow(info.id); cur.rows.set(info.id, r); }
      fillRow(r, info);
      if (list.children[rows.indexOf(info)] !== r) list.insertBefore(r, list.children[rows.indexOf(info)] || null);
    });
    if (!calm()) for (const [id, r] of cur.rows) {
      if (r.classList.contains("vhe-dragging")) continue;
      const was = before.get(id), now = r.getBoundingClientRect().top;
      if (was == null) r.animate([{ opacity: 0, transform: "translateX(18px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: SPRING });
      else if (Math.abs(was - now) > 1) r.animate([{ transform: `translateY(${was - now}px)` }, { transform: "none" }], { duration: 420, easing: SPRING });
    }
    if (cur.gal) drawGallery();
  }

  function pill(bar) {
    const p = bar.querySelector(".vhe-pill"), on = bar.querySelector("button.on");
    if (!p) return;
    if (!on || !on.offsetWidth) { p.style.opacity = 0; return; }
    const jump = p.style.opacity !== "1";
    p.style.transition = jump || calm() ? "none" : "";
    Object.assign(p.style, { opacity: 1, width: on.offsetWidth + "px", height: on.offsetHeight + "px", transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)` });
  }

  function makeRow(id) {
    const r = el("div", "vhe-row");
    r.dataset.id = id;
    r.innerHTML = `<div class="vhe-line"><span class="vhe-grip" title="Drag to move">${ICON.grip}</span>
      <span class="vhe-name"><b></b><small></small></span><span class="vhe-sizes"></span>
      <button type="button" class="vhe-more" title="Settings for this one" aria-expanded="false">${ICON.down}</button>
      <button type="button" class="vhe-sw" role="switch"><i></i></button></div><div class="vhe-opts" hidden></div>`;
    r.querySelector(".vhe-grip").addEventListener("pointerdown", (e) => dragStart(e, r));
    r.addEventListener("pointerenter", () => cur && !cur.drag && cur.a.hover(id));
    r.addEventListener("pointerleave", () => cur && !cur.drag && cur.a.hover(null));
    r.querySelector(".vhe-sw").onclick = () => {
      const on = r.querySelector(".vhe-sw").getAttribute("aria-checked") !== "true";
      const name = r.querySelector("b").textContent;
      if (on) { cur.a.toggle(id, true); draw(); }
      else undoable(`${name} is hidden`, () => cur.a.toggle(id, false));
    };
    r.querySelector(".vhe-more").onclick = () => toggleOpts(r, id);
    return r;
  }

  function fillRow(r, info) {
    r.classList.toggle("off", !info.on);
    r.querySelector("b").textContent = info.name;
    const just = cur.added.has(info.id);
    r.classList.toggle("vhe-just", just);
    r.querySelector("small").textContent = just ? "Just added" : info.note || info.desc || "";
    const sw = r.querySelector(".vhe-sw");
    sw.setAttribute("aria-checked", String(!!info.on));
    sw.title = info.on ? "Hide it" : "Show it";
    const sizes = r.querySelector(".vhe-sizes"), sig = (info.sizes || []).map((s) => s[0]).join();
    if (sizes.dataset.sig !== sig) {
      sizes.dataset.sig = sig;
      sizes.replaceChildren(...(info.sizes || []).map(([k, label, title]) => {
        const b = btn("", label, title);
        b.dataset.k = k;
        b.onclick = () => { cur.a.size(info.id, k); draw(); };
        return b;
      }));
    }
    sizes.hidden = !info.sizes || info.sizes.length < 2;
    sizes.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === String(info.size)));
    r.querySelector(".vhe-more").hidden = !info.opts;
    if (!info.opts && cur.openOpts === info.id) toggleOpts(r, info.id);
  }

  // A box's own options open under its row.
  function toggleOpts(r, id) {
    const box = r.querySelector(".vhe-opts"), more = r.querySelector(".vhe-more");
    const opening = box.hidden;
    if (cur.openOpts && cur.openOpts !== id) { const o = cur.rows.get(cur.openOpts); if (o) toggleOpts(o, cur.openOpts); }
    cur.openOpts = opening ? id : null;
    more.setAttribute("aria-expanded", String(opening));
    r.classList.toggle("vhe-opened", opening);
    if (opening) {
      box.replaceChildren();
      cur.a.opts(id, box);
      box.hidden = false;
      if (!calm()) box.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: SPRING });
      setTimeout(() => r.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" }), 60);
    } else box.hidden = true;
  }

  // ------------------------------------------------------------ drag a row to move its box

  function dragStart(e, r) {
    if (e.button !== 0 || !cur) return;
    e.preventDefault();
    const list = r.parentElement, start = e.clientY, top0 = r.offsetTop;
    const ids = () => [...list.children].map((x) => x.dataset.id);
    const first = ids().join();
    cur.drag = { r };
    r.classList.add("vhe-dragging");
    document.documentElement.classList.add("hw-grabbing");
    cur.a.hover(r.dataset.id);
    const move = (ev) => {
      const dy = ev.clientY - start;
      r.style.transform = `translateY(${top0 + dy - r.offsetTop}px) scale(1.02)`;
      const mid = ev.clientY;
      for (const other of list.children) {
        if (other === r) continue;
        const b = other.getBoundingClientRect();
        if (mid > b.top && mid < b.bottom) {
          const after = mid > b.top + b.height / 2;
          const target = after ? other.nextElementSibling : other;
          if (target === r || target === r.nextElementSibling) break;
          const rects = new Map([...list.children].map((x) => [x, x.getBoundingClientRect().top]));
          list.insertBefore(r, target);
          r.style.transform = `translateY(${top0 + dy - r.offsetTop}px) scale(1.02)`;
          if (!calm()) for (const x of list.children) {
            if (x === r) continue;
            const d = rects.get(x) - x.getBoundingClientRect().top;
            if (d) x.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: 300, easing: SPRING });
          }
          if (cur.a.preview) cur.a.preview(ids(), r.dataset.id);
          break;
        }
      }
    };
    const up = () => {
      removeEventListener("pointermove", move);
      document.documentElement.classList.remove("hw-grabbing");
      if (!cur) return;
      cur.drag = null;
      const from = r.style.transform;
      r.style.transform = "";
      r.classList.remove("vhe-dragging");
      if (!calm() && from) r.animate([{ transform: from }, { transform: "none" }], { duration: 260, easing: SPRING });
      cur.a.hover(null);
      const now = ids();
      if (now.join() !== first) {
        const snap = cur.lastSnap = cur.a.snapBefore || null;
        undoable(`Moved ${r.querySelector("b").textContent}`, () => cur.a.order(now, r.dataset.id), snap);
      }
    };
    cur.a.snapBefore = cur.a.snap();
    addEventListener("pointermove", move);
    addEventListener("pointerup", up, { once: true });
    addEventListener("pointercancel", up, { once: true });
  }

  // ------------------------------------------------------------ undo

  function undoable(text, change, snap) {
    if (!cur) return;
    const s = snap || cur.a.snap();
    change();
    if (!cur) return;
    cur.undo = s;
    draw();
    const bar = cur.panel.querySelector(".vhe-undo");
    bar.querySelector("span").textContent = text;
    const was = !bar.hidden;
    bar.hidden = false;
    if (!was && !calm()) bar.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: SPRING });
    clearTimeout(cur.undoAt);
    cur.undoAt = setTimeout(hideUndo, 6000);
  }
  function hideUndo() {
    if (!cur) return;
    const bar = cur.panel.querySelector(".vhe-undo");
    cur.undo = null;
    if (bar.hidden) return;
    if (calm()) { bar.hidden = true; return; }
    bar.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], { duration: 200 }).finished.then(() => { if (!cur || !cur.undo) bar.hidden = true; }, () => {});
  }
  function undo() {
    if (!cur || !cur.undo) return;
    cur.a.restore(cur.undo);
    clearTimeout(cur.undoAt);
    hideUndo();
    draw();
  }

  // ------------------------------------------------------------ the gallery: add a box

  function openGallery(standalone) {
    const host = standalone || cur;
    if (!host || host.gal) return;
    const g = el("div", "vhe-gal" + (standalone ? " alone" : ""));
    g.setAttribute("role", "dialog");
    g.setAttribute("aria-label", `Add a ${host.a.noun || "box"}`);
    g.innerHTML = `<div class="vhe-head"><h2></h2><button type="button" class="vhe-icon" title="Close">${ICON.x}</button></div>
      <label class="vhe-search">${ICON.search}<input type="search" placeholder="Search"></label>
      <div class="vhe-cats"><span class="vhe-pill" aria-hidden="true"></span></div><div class="vhe-cards"></div>`;
    g.querySelector("h2").textContent = `Add a ${host.a.noun || "box"}`;
    g.querySelector("input").placeholder = `Search ${host.a.nouns || "boxes"}`;
    document.body.append(g);
    if (!standalone) { // as wide as the room left of the page, so the page (and where a box lands) stays in sight
      const m = document.querySelector("main"), left = m ? m.getBoundingClientRect().left + parseFloat(getComputedStyle(m).paddingLeft) : 0;
      g.style.width = Math.round(Math.max(290, Math.min(480, left - 32))) + "px";
    }
    host.gal = g;
    host.cat = "All";
    host.q = "";
    g.querySelector(".vhe-icon").onclick = () => closeGallery(false, host);
    g.querySelector("input").oninput = (e) => { host.q = e.target.value.trim().toLowerCase(); drawGallery(host); };
    const cats = g.querySelector(".vhe-cats");
    for (const c of ["All", ...(host.a.cats || [])]) {
      const b = btn("", c);
      b.onclick = () => { host.cat = c; drawGallery(host); };
      cats.append(b);
    }
    if (!standalone) cur.panel.querySelector(".vhe-add").classList.add("on");
    drawGallery(host, true);
    const from = standalone ? 40 : -40;
    if (!calm()) g.animate([{ opacity: 0, transform: `translateX(${from}px) scale(.98)` }, { opacity: 1, transform: "none" }], { duration: 440, easing: SPRING });
    setTimeout(() => g.querySelector("input").focus({ preventScroll: true }), 80);
  }

  function closeGallery(now, host = cur) {
    if (!host || !host.gal) return;
    const g = host.gal;
    host.gal = null;
    host.a.land(null);
    if (host === cur) cur.panel.querySelector(".vhe-add").classList.remove("on");
    if (now || calm()) g.remove();
    else g.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${g.classList.contains("alone") ? 30 : -30}px) scale(.98)` }], { duration: 220, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" }).finished.then(() => g.remove(), () => g.remove());
    if (host.onClose) host.onClose();
  }

  function drawGallery(host = cur, first) {
    if (!host || !host.gal) return;
    const g = host.gal, a = host.a;
    const cats = g.querySelector(".vhe-cats");
    cats.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.textContent === host.cat));
    requestAnimationFrame(() => pill(cats));
    // (the ones you don't have yet come first; the rest show a ✓)
    const items = a.catalog().sort((x, y) => (x.on ? 1 : 0) - (y.on ? 1 : 0)).filter((it) => (host.cat === "All" || it.cat === host.cat)
      && (!host.q || (it.name + " " + it.desc).toLowerCase().includes(host.q)));
    const box = g.querySelector(".vhe-cards");
    const sig = items.map((it) => it.id + (it.on ? "+" : "")).join() + "|" + host.cat + host.q;
    if (box.dataset.sig === sig) return;
    const fresh = box.dataset.list !== items.map((it) => it.id).join();
    box.dataset.sig = sig;
    box.dataset.list = items.map((it) => it.id).join();
    if (!fresh) { // only a ✓ changed: keep the cards
      for (const it of items) {
        const c = box.querySelector(`[data-id="${it.id}"]`);
        if (c) setAdd(c, it.on);
      }
      return;
    }
    box.replaceChildren(...items.map((it) => {
      const c = el("div", "vhe-card");
      c.dataset.id = it.id;
      c.append(preview(it.kind));
      const info = el("div", "vhe-info"), t = el("span", "vhe-name");
      t.append(el("b", "", it.name), el("small", "", it.desc));
      const add = btn("vhe-plus", "", `Add ${it.name}`);
      info.append(t, add);
      c.append(info);
      setAdd(c, it.on);
      add.onclick = () => {
        if (c.classList.contains("on")) return;
        a.add(it.id);
        if (host === cur) cur.added.add(it.id);
        a.land(null);
        setAdd(c, true);
        if (!calm()) add.animate([{ transform: "scale(.7)" }, { transform: "scale(1.18)" }, { transform: "none" }], { duration: 420, easing: SPRING });
        if (host === cur) draw(); else if (host.onAdd) host.onAdd(it.id);
        box.dataset.sig = "";
      };
      c.addEventListener("pointerenter", () => { if (!c.classList.contains("on")) a.land(it.id); });
      c.addEventListener("pointerleave", () => a.land(null));
      return c;
    }));
    if (!items.length) box.append(el("p", "vhe-none", `No ${a.nouns || "boxes"} match.`));
    if (!calm()) [...box.children].forEach((c, i) =>
      c.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: (first ? 120 : 0) + Math.min(i, 10) * 30, easing: SPRING, fill: "backwards" }));
  }
  function setAdd(card, on) {
    card.classList.toggle("on", !!on);
    const b = card.querySelector(".vhe-plus");
    b.innerHTML = on ? ICON.ok : ICON.plus;
    b.title = on ? "Already there" : b.title.replace(/^Already there$/, "Add");
  }

  // The gallery on its own (Stream mode places boxes on a free screen and has no list).
  function gallery(a) {
    const host = { a, gal: null, onAdd: a.onAdd, onClose: a.onClose };
    openGallery(host);
    return { close: () => closeGallery(false, host), redraw: () => { if (host.gal) { host.gal.querySelector(".vhe-cards").dataset.sig = ""; drawGallery(host); } } };
  }

  // Click a box on the page: its row lights up in the panel.
  function focus(id) {
    if (!cur) return;
    const r = cur.rows.get(id);
    if (!r) return;
    r.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
    if (!calm()) r.animate([{ boxShadow: "0 0 0 2px var(--accent)" }, { boxShadow: "0 0 0 2px transparent" }], { duration: 1100, easing: "ease-out" });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !cur || document.querySelector(".modal:not([hidden])")) return;
    if (cur.gal) closeGallery(); else close();
  });
  addEventListener("resize", () => { if (cur) { room(); pill(cur.panel.querySelector(".vhe-presets")); } });

  // A change the page made itself (a box dragged on the page): show Undo for it.
  const remember = (text, snap) => { if (cur && snap) undoable(text, () => {}, snap); };
  return { open, close, draw, focus, gallery, remember, openGallery: () => openGallery(), isOpen: () => !!cur, preview };
})();
