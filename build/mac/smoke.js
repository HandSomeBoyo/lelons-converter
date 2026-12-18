// (Mac version) Opens the running app's page in WebKit (the engine behind the Mac window), clicks
// through every page that's shown, and saves a picture of each plus any errors the page hit.
// Usage: node smoke.js <data dir> <out dir> [chromium|webkit]
const fs = require("fs");
const path = require("path");
const pw = require("playwright");

(async () => {
  const [dataDir, out, engine = "webkit"] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const [port, token] = fs.readFileSync(path.join(dataDir, "running.port"), "utf8").trim().split(" ");
  const browser = await pw[engine].launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`[${page.__at || "start"}] ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`[${page.__at || "start"}] console: ${m.text()}`); });
  await page.goto(`http://127.0.0.1:${port}/?t=${token}`);
  await page.waitForTimeout(3000);
  // Skip the first-time tour / sign-in cover if one is up.
  await page.keyboard.press("Escape").catch(() => {});
  const isMac = await page.evaluate(() => document.documentElement.classList.contains("mac"));
  const side = await page.$$eval("#tabs button[data-tab]", (bs) => bs.filter((b) => b.offsetParent).map((b) => b.dataset.section || b.dataset.tab));
  const shown = [];
  for (const name of side) {
    page.__at = name;
    const b = await page.$(`#tabs button[data-section="${name}"], #tabs button[data-tab="${name}"]:not([data-section])`);
    if (!b) continue;
    await b.click().catch((e) => errors.push(`[${name}] click: ${e.message}`));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(out, `${shown.length + 1}-${name}.png`) });
    shown.push(name);
    const subs = await page.$$eval(`.sub-tabs[data-section="${name}"] button[data-tab]`, (bs) => bs.filter((b) => b.offsetParent).map((b) => b.dataset.tab)).catch(() => []);
    for (const sub of subs.slice(1)) {
      page.__at = `${name}/${sub}`;
      await page.click(`.sub-tabs[data-section="${name}"] button[data-tab="${sub}"]`).catch((e) => errors.push(`[${sub}] click: ${e.message}`));
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(out, `${shown.length + 1}-${name}-${sub}.png`) });
      shown.push(`${name}/${sub}`);
    }
  }
  const report = { engine, isMac, pages: shown, errors };
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
