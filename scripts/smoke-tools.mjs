import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".pdf": "application/pdf", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};
const server = http.createServer((req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const target = path.resolve(root, "." + pathname);
    if (!target.startsWith(root + path.sep) && target !== root) {
      res.writeHead(403).end("Forbidden"); return;
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.writeHead(404).end("Not found"); return;
    }
    res.writeHead(200, { "content-type": mime[path.extname(target).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(target).pipe(res);
  } catch (e) { res.writeHead(400).end(String(e)); }
});
await new Promise(resolve => server.listen(4173, "127.0.0.1", resolve));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const catalog = JSON.parse(fs.readFileSync("tools.json", "utf8"));
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const results = [];
let failed = false;

try {
  const home = await browser.newPage({ acceptDownloads: true });
  const homeErrors = [];
  home.on("pageerror", e => homeErrors.push(e.message));
  try {
    const response = await home.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
    if (response?.status() !== 200) throw new Error("Homepage HTTP " + response?.status());
    await home.waitForFunction(() => document.querySelector("#totalCount")?.textContent.trim() === "13", { timeout: 15000 });
    if (homeErrors.length) throw new Error("Homepage runtime: " + homeErrors.join(" | "));
    if (!(await home.locator("#whatsNew").count())) throw new Error("Missing release notes panel");
    if (await home.locator("#recentList, #workSetList, #recentSection, #createWorkSetBtn, #favCount, #groupCount, .stats").count()) throw new Error("Removed bulky panels/stat cards are still present");
    if (!(await home.locator(".library-count").innerText()).includes("13")) throw new Error("Compact tool count is missing");
    if (!(await home.locator("#legalReviewPanel").count())) throw new Error("Missing legal review panel");
    await home.locator("#legalReviewPanel").evaluate(el => el.open = true);
    if (!(await home.locator(".legal-review-item").count() === 3)) throw new Error("Expected three declared legal-review tools");
    if (!(await home.locator("#legalReviewCount").innerText()).includes("3 công cụ cần rà soát hôm nay")) throw new Error("Daily legal review due count is incorrect");
    const legalSource = home.locator('[data-legal-check="tncn-tax-return"][data-legal-kind="source"]');
    const legalLogic = home.locator('[data-legal-check="tncn-tax-return"][data-legal-kind="logic"]');
    if (!(await home.locator('#legalReviewList a[href*="mof.gov.vn"]').count())) throw new Error("Legal review panel is missing official source links");
    await legalSource.click();
    await legalLogic.click();
    if (await legalSource.getAttribute("aria-pressed") !== "true" || await legalLogic.getAttribute("aria-pressed") !== "true") throw new Error("Daily legal review confirmations were not saved");
    if (!(await home.locator("#legalReviewCount").innerText()).includes("2 công cụ cần rà soát hôm nay")) throw new Error("Daily legal review count did not update");

    await home.keyboard.press("/");
    if (await home.locator("#searchInput").evaluate(el => document.activeElement !== el)) throw new Error("Slash shortcut did not focus search");
    await home.keyboard.press("Control+k");
    if (await home.locator("#searchInput").evaluate(el => document.activeElement !== el)) throw new Error("Ctrl+K shortcut did not focus search");

    if (await home.locator('[data-view="guide"]').count()) throw new Error("Standalone guide navigation should be removed");
    const firstCategory = home.locator("[data-category]").first();
    await firstCategory.click();
    const firstToolToggle = home.locator("[data-tool-toggle]").first();
    const firstToolId = await firstToolToggle.getAttribute("data-tool-toggle");
    await firstToolToggle.click();
    const toolDetail = home.locator('[data-tool-detail="' + firstToolId + '"]');
    if (!(await toolDetail.locator("[data-open-tool]").count())) throw new Error("Tool action panel is missing Open Tool");
    if (!(await toolDetail.locator('a[download]').count())) throw new Error("Tool action panel is missing Download HTML");
    if (!(await toolDetail.locator("[data-guide-action]").count())) throw new Error("Tool action panel is missing Guide");
    await toolDetail.locator("[data-guide-action]").click();
    if (await home.locator("#guideOverlay").evaluate(el => el.classList.contains("hidden"))) throw new Error("Per-tool Guide action did not open guide");
    if (!(await home.locator("[data-guide-modal-open]").count())) throw new Error("Guide modal has no Open Tool link");
    await home.locator("[data-guide-modal-close]").click();

    // Prevent navigation in this smoke test while exercising the real click handlers.
    await home.evaluate(() => document.addEventListener("click", e => {
      if (e.target.closest("[data-open-tool], [data-guide-modal-open], [data-guide-open-tool]")) e.preventDefault();
    }, true));
    await toolDetail.locator("[data-open-tool]").click();
    await toolDetail.locator("[data-guide-action]").click();
    await home.locator("[data-guide-modal-open]").click();
    await home.locator("[data-guide-modal-close]").click();

    const categoryButtons = home.locator("[data-category]");
    const categoryCount = await categoryButtons.count();
    for (let i = 0; i < categoryCount; i++) {
      const button = categoryButtons.nth(i);
      if (await button.getAttribute("aria-expanded") !== "true") await button.click();
    }
    await home.locator('[data-tool-toggle="tncn-tax-return"]').click();
    const taxDetail = home.locator('[data-tool-detail="tncn-tax-return"]');
    if (!(await taxDetail.innerText()).includes("27/12/2026")) throw new Error("TNCN policy source check date missing");
    if (!(await taxDetail.locator('a[href*="mof.gov.vn"]').count())) throw new Error("TNCN official source link missing");
    if (!(await home.locator('[data-tool-toggle="tncn-tax-return"] .new-badge').count())) throw new Error("TNCN New badge missing");

    // Pin five tools and verify the backup reminder appears.
    for (let i = 0; i < 5; i++) await home.locator(".fav-toggle").nth(i).click();
    if (await home.locator("#backupReminder").evaluate(el => el.classList.contains("hidden"))) throw new Error("Backup reminder did not appear at five pinned tools");

    const [settingsDownload] = await Promise.all([
      home.waitForEvent("download", { timeout: 15000 }),
      home.locator("#exportSettingsBtn").click()
    ]);
    const settingsPath = await settingsDownload.path();
    const backup = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    if (!Array.isArray(backup.settings?.workSets) || !Array.isArray(backup.settings?.recentTools)) throw new Error("Settings backup omitted recent/workset data");

    await home.locator("#avatarBtn").click();
    await home.locator("#themeBtn").click();
    if (!(await home.locator("html").evaluate(el => el.classList.contains("dark")))) throw new Error("Existing Dark Mode toggle failed");
    await home.reload({ waitUntil: "domcontentloaded" });
    if (!(await home.locator("html").evaluate(el => el.classList.contains("dark")))) throw new Error("Dark Mode preference did not persist");

    // Restore light theme for the rest of the isolated test.
    await home.locator("#avatarBtn").click();
    await home.locator("#themeBtn").click();
    results.push({ tool: "finhub-homepage", result: "PASS", checks: ["compact count", "removed recent/workset panels", "slash/Ctrl+K", "tool-to-guide", "daily legal review checklist", "official source links", "new badge", "backup reminder", "settings backup", "dark mode persistence"] });
  } catch (e) {
    failed = true;
    results.push({ tool: "finhub-homepage", result: "FAIL", error: e.message, pageErrors: homeErrors });
  } finally {
    await home.close();
  }

  for (const tool of catalog) {
    const page = await browser.newPage({ acceptDownloads: true });
    const pageErrors = [];
    page.on("pageerror", e => pageErrors.push(e.message));
    const route = tool.path.replace(/^\.\//, "");
    let status = 0, title = "", bodyLength = 0;
    try {
      const response = await page.goto("http://127.0.0.1:4173/" + route, { waitUntil: "domcontentloaded", timeout: 90000 });
      status = response?.status() || 0;
      await page.waitForTimeout(1200);
      title = await page.title();
      bodyLength = (await page.locator("body").innerText().catch(() => "")).trim().length;
      if (status !== 200) throw new Error("HTTP " + status);
      if (!bodyLength) throw new Error("Trang không có nội dung hiển thị");
      if (pageErrors.length) throw new Error("PageError: " + pageErrors.slice(0, 3).join(" | "));

      if (tool.id === "pos-3way-reconciliation") {
        await page.locator("#btnRunSelfTest").click();
        await page.waitForSelector("#selfTestBanner:not(.hidden)", { timeout: 10000 });
        const msg = await page.locator("#selfTestMsg").innerText();
        if (!msg.includes("thành công")) throw new Error("Self-Test không trả kết quả thành công: " + msg);
      }

      if (tool.id === "beetract-inventory-converter") {
        const [download] = await Promise.all([
          page.waitForEvent("download", { timeout: 15000 }),
          page.locator("#btnDownloadSample").click()
        ]);
        const filePath = await download.path();
        if (!filePath || fs.statSync(filePath).size < 1000) throw new Error("File mẫu Excel tải xuống rỗng hoặc quá nhỏ");
        execFileSync("unzip", ["-t", filePath], { stdio: "pipe" });
      }

      const sampleLinks = await page.locator('a[download][href^="../../resources/"]').evaluateAll(as =>
        as.map(a => a.getAttribute("href"))
      );
      for (const href of sampleLinks) {
        const url = new URL(href, page.url()).href;
        const r = await page.request.get(url);
        if (!r.ok()) throw new Error("Tài nguyên mẫu không tải được (" + r.status() + "): " + href);
      }

      results.push({ tool: tool.id, result: "PASS", http: status, title, bodyChars: bodyLength, pageErrors: 0, sampleLinks: sampleLinks.length });
    } catch (e) {
      failed = true;
      results.push({ tool: tool.id, result: "FAIL", http: status, title, bodyChars: bodyLength, pageErrors, error: e.message });
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}

for (const r of results) console.log(JSON.stringify(r));
const toolPass = results.filter(r => r.tool !== "finhub-homepage" && r.result === "PASS").length;
const homepagePass = results.some(r => r.tool === "finhub-homepage" && r.result === "PASS");
console.log("BROWSER SMOKE RESULT: " + toolPass + "/" + catalog.length + " tools passed; homepage feature test " + (homepagePass ? "PASS" : "FAIL") + ".");
if (failed || toolPass !== catalog.length || !homepagePass) process.exitCode = 1;
