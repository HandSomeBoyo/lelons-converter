// Opens the running app's page and presses every button it can find on every page and in Settings, looking for errors.
// Things that would leave the page (sign-ins, folder windows, quitting, downloads...) are answered with a fake "ok: false".
// Usage: node click.js <data dir | url> <out dir> [chromium|webkit|msedge] [part/of, like 1/3]
const fs = require("fs"), path = require("path");
const pw = require("playwright");
const NATIVE = /\/api\/(ask-folder|pick|.*pick|.*-pick-folder|open-|.*open|.*-show$|show-|file-show|quit|bye|install|.*install|check-updates|auto-update|drag|clipboard|settings\/reset|.*(login|signin|sign-in|connect|google|twitch-start)|live-(stage|popout|gamechat)|snip-|clips-(start|on|key)|remote-|mv-(bw|reset|setup)|gs-(create|start)|trash-(empty|delete)|share-)/;
(async () => {
  const [where, out, engine = "webkit", part = "1/1"] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  let url = where;
  if (!/^http/.test(where)) { const [port, token] = fs.readFileSync(path.join(where, "running.port"), "utf8").trim().split(" "); url = `http://127.0.0.1:${port}/?t=${token}`; }
  const browser = engine === "msedge" ? await pw.chromium.launch({ channel: "msedge" }) : await pw[engine].launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  let at = "start"; const errors = new Map(), bad = new Map(); let clicks = 0;
  const err = (t) => { const k = t.slice(0, 260); if (!errors.has(k)) errors.set(k, at); };
  page.on("pageerror", (e) => err(e.message + " " + String(e.stack || "").split("\n").slice(0, 3).join(" ").slice(0, 160)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_|status of/.test(m.text())) err("console: " + m.text()); });
  page.on("dialog", (d) => { err("native box: " + d.message()); d.dismiss().catch(() => {}); });
  page.on("response", (r) => { if (r.status() >= 500 || (r.status() === 404 && /127\.0\.0\.1/.test(r.url()))) bad.set(`${r.status()} ${new URL(r.url()).pathname}`, at); });
  page.on("requestfailed", (r) => { const why = (r.failure() || {}).errorText || ""; if (/127\.0\.0\.1/.test(r.url()) && !/abort|cancel/i.test(why)) bad.set(`${why} ${new URL(r.url()).pathname}`, at); });
  page.on("popup", (p) => p.close().catch(() => {}));
  await page.route((u) => NATIVE.test(u.pathname), (r) => r.fulfill({ json: { ok: false, error: "Not in this test" } }));
  await page.goto(url); await page.waitForTimeout(2500);
  if (!(await page.evaluate(() => typeof showTab === "function" && typeof $ === "function"))) { console.log("CLICKS the page didn't load whole:", JSON.stringify([...bad.keys()])); await page.reload(); await page.waitForTimeout(3000); }
  for (let i = 0; i < 4; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(150); }
  let tabs = await page.evaluate(() => [...new Set([...document.querySelectorAll("#tabs button[data-tab], .sub-tabs button[data-tab]")].map((b) => b.dataset.tab))]);
  tabs.push("#settings", "#chat", "#account");
  const [n, of] = part.split("/").map(Number); tabs = tabs.filter((_, k) => k % of === n - 1);
  const go = async (t) => {
    if (t === "#settings") await page.evaluate(() => document.getElementById("settingsOpen").click());
    else if (t === "#chat") await page.evaluate(() => document.getElementById("chatButton").click());
    else if (t === "#account") await page.evaluate(() => showTab("account"));
    else await page.evaluate((t) => showTab(t), t);
    await page.waitForTimeout(500);
  };
  for (const t of tabs) {
    at = t; const seen = new Set(); await go(t);
    const end = Date.now() + 25000;
    for (let k = 0; k < 70 && Date.now() < end; k++) {
      const hit = await page.evaluate(({ t, seen }) => {
        const vis = (e) => { const r = e.getBoundingClientRect(); return e.offsetParent !== null && r.width > 3 && r.height > 3; };
        const names = (e) => (e.id || "") + "|" + (e.title || e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40) + "|" + Object.values(e.dataset).join(",").slice(0, 40);
        const skip = /log ?out|sign ?out|quit|reload/i;
        const all = [...document.querySelectorAll("button, summary, select, input[type=checkbox], [role=button]")].filter((e) => vis(e) && !e.disabled && !e.closest(".sidebar, .sub-tabs"));
        const top = all.filter((e) => { const r = e.getBoundingClientRect(); const o = document.elementFromPoint(Math.min(innerWidth - 2, Math.max(1, r.x + r.width / 2)), Math.min(innerHeight - 2, Math.max(1, r.y + r.height / 2))); return !o || r.y > innerHeight || r.y < 0 || e.contains(o) || o.contains(e); });
        const e = top.find((e) => !seen.includes(names(e)) && !skip.test(names(e)));
        if (!e) return null;
        const id = names(e);
        try { e.scrollIntoView({ block: "center" }); if (e.tagName === "SELECT") { e.selectedIndex = (e.selectedIndex + 1) % Math.max(1, e.options.length); e.dispatchEvent(new Event("change", { bubbles: true })); } else e.click(); } catch (x) { return id + " !" + x.message; }
        return id;
      }, { t, seen: [...seen] }).catch((e) => "gone: " + e.message);
      if (!hit) {
        if (seen.has("~again")) break;
        seen.add("~again"); for (let i = 0; i < 3; i++) await page.keyboard.press("Escape"); await go(t); continue;
      }
      if (hit.startsWith("gone")) { err(hit); await page.waitForTimeout(800); await go(t).catch(() => {}); continue; }
      seen.add(hit); clicks++; await page.waitForTimeout(130);
      const still = await page.evaluate((t) => t[0] === "#" || !document.getElementById(t + "Tab") || !document.getElementById(t + "Tab").hidden, t).catch(() => true);
      if (!still) await go(t);
    }
    for (let i = 0; i < 4; i++) await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); if (wide) err("page wider than the window");
  }
  const rep = { engine, part, pages: tabs.length, clicks, errors: [...errors].map(([e, a]) => `[${a}] ${e}`), bad: [...bad].map(([e, a]) => `[${a}] ${e}`) };
  fs.writeFileSync(path.join(out, `clicks-${n}.json`), JSON.stringify(rep, null, 1)); console.log("CLICKS " + JSON.stringify(rep, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
