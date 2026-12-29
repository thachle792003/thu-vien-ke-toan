import fs from "node:fs";
import path from "node:path";
import http from "node:http";

const root = process.cwd();
const toolCount = JSON.parse(fs.readFileSync("tools.json", "utf8")).length;
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  try {
    const rawPathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const pathname = rawPathname === "/" ? "/index.html" : rawPathname;
    const target = path.resolve(root, "." + pathname);
    if (!target.startsWith(root + path.sep) && target !== root) { res.writeHead(403).end("Forbidden"); return; }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) { res.writeHead(404).end("Not found"); return; }
    res.writeHead(200, { "content-type": mime[path.extname(target).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(target).pipe(res);
  } catch (error) { res.writeHead(400).end(String(error)); }
});
await new Promise(resolve => server.listen(4175, "127.0.0.1", resolve));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const context = await browser.newContext({ serviceWorkers: "allow" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));
const base = "http://127.0.0.1:4175";
try {
  await page.goto(base + "/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(expected => document.querySelector("#totalCount")?.textContent.trim() === String(expected), toolCount, { timeout: 15000 });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 10000 });
  await page.waitForFunction(expected => document.querySelector("#totalCount")?.textContent.trim() === String(expected), toolCount, { timeout: 15000 });

  const cacheCheck = await page.evaluate(async () => {
    const cacheName = (await (await fetch("./sw.js")).text()).match(/const CACHE_NAME=['"]([^'"]+)['"]/)?.[1];
    if (!cacheName) throw new Error("PWA cache name was not found in sw.js.");
    const cache = await caches.open(cacheName);
    const paths = (await cache.keys()).map(request => new URL(request.url).pathname);
    return {
      tools: paths.some(path => path.endsWith("/tools.json")),
      guides: paths.some(path => path.endsWith("/guides.json")),
      english: paths.some(path => path.endsWith("/data/daily-english.json")),
      accountingEnglishTool: paths.some(path => path.endsWith("/tools/tieng-anh-ke-toan/index.html")),
      legal: paths.some(path => path.endsWith("/legal-monitor/latest.json")),
      lawTool: paths.some(path => path.endsWith("/legal-lookup/index.html")),
      lawData: paths.some(path => path.endsWith("/laws-data.json")),
      legacyWallpaper: paths.some(path => path.endsWith("/assets/finhub-cat-background.webp")),
      transparentCat: paths.some(path => path.endsWith("/assets/finhub-cat-cutout.webp"))
    };
  });
  if (Object.values(cacheCheck).some(value => !value)) throw new Error("PWA precache is missing required shell data: " + JSON.stringify(cacheCheck));

  await context.setOffline(true);
  await page.goto(base + "/index.html?view=all", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(expected => document.querySelector("#totalCount")?.textContent.trim() === String(expected), toolCount, { timeout: 15000 });
  await page.locator("#searchInput").fill("opera-vat-control");
  if (await page.locator(".tool-entry").count() !== 1) throw new Error("Offline tool catalog search failed.");
  await page.locator('[data-view="law"]').click();
  await page.waitForFunction(() => !document.querySelector("#categoryPage")?.classList.contains("hidden") && !document.querySelector("#lawLookupFrame")?.classList.contains("hidden"));
  const embeddedLawCount = await page.frameLocator("#lawLookupFrame").locator("#lawGrid .law-card").count();
  if (embeddedLawCount < 1) throw new Error("Embedded law lookup did not render law records.");
  await page.locator('[data-view="english"]').click();
  await page.waitForFunction(() => !document.querySelector("#accountingEnglishFrame")?.classList.contains("hidden"));
  await page.waitForFunction(() => document.querySelector("#accountingEnglishFrame")?.contentDocument?.title.includes("Tiếng Anh"));
  const lawPage = await context.newPage();
  await lawPage.goto(base + "/legal-lookup/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await lawPage.waitForSelector("#lawGrid .law-card", { timeout: 10000 });
  if (await lawPage.locator("#lawGrid .law-card").count() < 1) throw new Error("Offline law lookup did not render law records.");
  if (errors.length) throw new Error("PWA offline page runtime: " + errors.join(" | "));
  console.log("PASS: FinHub shell, embedded law/English tools, transparent cat and legacy wallpaper precache, offline navigation and catalog search (" + toolCount + " tools).");
} finally {
  await context.setOffline(false).catch(() => {});
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
