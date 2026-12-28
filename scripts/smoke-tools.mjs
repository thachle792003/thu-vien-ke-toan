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
const mockAccess = async (page, seed = true) => {
  await page.route("https://script.google.com/macros/s/FINHUB_TEST_DEPLOYMENT/exec", async route => {
    const payload = JSON.parse(route.request().postData() || "{}");
    const user = { code: "CI-ADMIN", name: "FinHub CI", role: "Quản trị", status: "Hoạt động" };
    let data = { ok: true, allowed: true, user };
    if (payload.action === "admin_list") data = { ok: true, users: [user], logs: [{ time: "28/12/2026 10:00:00", code: user.code, name: user.name, action: "Mở công cụ: Đối chiếu dữ liệu Excel", status: "Cho phép" }] };
    if (payload.action === "admin_add") data = { ok: true, accessCode: "CI-NEW-USER-CODE" };
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(data) });
  });
  if (seed) await page.addInitScript(() => {
    localStorage.setItem("finhub_access_api_v1", "https://script.google.com/macros/s/FINHUB_TEST_DEPLOYMENT/exec");
    localStorage.setItem("finhub_access_code_v1", "CI-ADMIN");
  });
};

try {
  const firstVisit = await browser.newPage();
  await firstVisit.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await firstVisit.waitForFunction(() => document.documentElement.classList.contains("fh-authenticated"), { timeout: 10000 });
  await firstVisit.waitForFunction(() => document.querySelector("#totalCount")?.textContent.trim() === "17", { timeout: 10000 });
  if (await firstVisit.locator("#fhApi, #fhCode, .fh-access-overlay").count()) throw new Error("FinHub must open as a guest when access tracking is not configured.");
  await firstVisit.close();

  const home = await browser.newPage({ acceptDownloads: true });
  await mockAccess(home);
  const homeErrors = [];
  const homeConsoleErrors = [];
  home.on("console", msg => { if (msg.type() === "error") homeConsoleErrors.push(msg.text()); });
  home.on("pageerror", e => homeErrors.push(e.message));
  try {
    const response = await home.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
    if (response?.status() !== 200) throw new Error("Homepage HTTP " + response?.status());
    await home.waitForFunction(() => document.querySelector("#totalCount")?.textContent.trim() === "17", { timeout: 15000 });
    await home.waitForFunction(() => document.documentElement.classList.contains("fh-authenticated"), { timeout: 15000 });
    if (!(await home.locator("#fhAccessAdminBtn").count())) throw new Error("Admin access button missing for administrator");
    if (!(await home.locator("#finhub-mo").count())) throw new Error("Mèo Mỡ mascot missing after authentication");
    const mascotBox = await home.locator("#finhub-mo .mo-main").boundingBox();
    if (!mascotBox || mascotBox.width !== 64 || mascotBox.height !== 64) throw new Error("Mascot desktop size must be 64x64");
    const collapseSvg = home.locator("#collapseBtn svg");
    if (!(await collapseSvg.count()) || await collapseSvg.getAttribute("width") !== "18" || await collapseSvg.getAttribute("height") !== "18") throw new Error("Collapse menu must use an 18x18 SVG icon");
    await home.locator("#searchInput").focus();
    if (!(await home.locator("#finhub-mo .mo-svg").evaluate(el => el.classList.contains("tilt")))) throw new Error("Mascot did not tilt on search focus");
    await home.locator("#searchInput").blur();
    await home.setViewportSize({ width: 390, height: 844 });
    const mobileMascot = await home.locator("#finhub-mo .mo-main").boundingBox();
    if (!mobileMascot || mobileMascot.width !== 52 || mobileMascot.height !== 52) throw new Error("Mascot mobile size must be 52x52");
    await home.emulateMedia({ reducedMotion: "reduce" });
    if (await home.locator("#finhub-mo .mo-main").evaluate(el => getComputedStyle(el).animationName !== "none")) throw new Error("Mascot did not respect prefers-reduced-motion");
    await home.emulateMedia({ reducedMotion: "no-preference" });
    await home.setViewportSize({ width: 1280, height: 720 });
    await home.locator("#finhub-mo .mo-main").click();
    const mascotBubble = home.locator("#finhub-mo .mo-bubble");
    await home.waitForFunction(() => document.querySelector("#finhub-mo .mo-bubble")?.classList.contains("show"), { timeout: 2000 });
    const mascotText = await mascotBubble.textContent();
    if (!(["Cần em giúp tính gì không ạ?","Hôm nay đối soát mượt mà nha!","Cẩn thận trùng số hóa đơn nhé!","Uống ngụm nước rồi làm tiếp nè~","Chúc bạn chốt sổ nhanh gọn!"].some(x => (mascotText || "").includes(x)))) throw new Error("Mascot click message missing");
    await home.locator("#finhub-mo .mo-close").click();
    if (!(await home.locator("#finhub-mo").evaluate(el => el.classList.contains("collapsed")))) throw new Error("Mascot collapse button failed");
    await home.reload({ waitUntil: "domcontentloaded" });
    await home.waitForFunction(() => document.documentElement.classList.contains("fh-authenticated"), { timeout: 15000 });
    await home.waitForSelector("#finhub-mo", { timeout: 5000 });
    if (!(await home.locator("#finhub-mo").evaluate(el => el.classList.contains("collapsed")))) throw new Error("Mascot collapsed state did not persist in localStorage");
    await home.locator("#finhub-mo .mo-paw").click();
    if (await home.locator("#finhub-mo").evaluate(el => el.classList.contains("collapsed"))) throw new Error("Mascot paw restore failed");
    await home.locator("#fhAccessAdminBtn").click();
    if (!(await home.locator(".fh-admin-box").count())) throw new Error("Administrator access modal did not open");
    await home.waitForFunction(() => document.querySelector("#fhAdminContent")?.innerText.includes("FinHub CI"), { timeout: 10000 });
    if (!(await home.locator(".fh-admin-table tbody tr").count())) throw new Error("Admin user/log tables are empty in test fixture");
    await home.locator("#fhNewName").fill("Người dùng kiểm thử");
    await home.locator("#fhAddUser").click();
    await home.waitForFunction(() => document.querySelector("#fhAdminContent")?.innerText.includes("CI-NEW-USER-CODE"), { timeout: 10000 });
    await home.locator("#fhAdminClose").click();
    if (homeErrors.length) throw new Error("Homepage runtime: " + homeErrors.join(" | "));
    if (homeConsoleErrors.length) throw new Error("Homepage console errors: " + homeConsoleErrors.join(" | "));
    if (!(await home.locator("#whatsNew").count())) throw new Error("Missing release notes panel");
    if (await home.locator(".task-finder, [data-task], #activeTaskHint").count()) throw new Error("Removed task finder section is still present");
    if (await home.locator("[data-category]").count() !== 5) throw new Error("Expected exactly five business categories");
    if (await home.locator("#recentList, #workSetList, #recentSection, #createWorkSetBtn, #favCount, #groupCount, .stats").count()) throw new Error("Removed bulky panels/stat cards are still present");
    if (!(await home.locator(".library-count").innerText()).includes("17")) throw new Error("Compact tool count is missing");
    if (!(await home.locator("#legalReviewPanel").count())) throw new Error("Missing legal review panel");
    await home.locator("#legalReviewPanel").evaluate(el => el.open = true);
    if (await home.locator(".legal-review-item").count() !== 16) throw new Error("Expected legal coverage for all 15 tools");
    if (!(await home.locator("#legalMonitorLastRun").count())) throw new Error("Missing automatic legal monitor status");
    if (await home.locator("[data-legal-check], .legal-check").count()) throw new Error("Manual legal confirmation controls should be removed");
    if (!(await home.locator('#legalReviewList a[href*="vbpl.vn"]').count())) throw new Error("Legal monitor panel is missing official source links");

    await home.keyboard.press("/");
    if (await home.locator("#searchInput").evaluate(el => document.activeElement !== el)) throw new Error("Slash shortcut did not focus search");
    await home.keyboard.press("Control+k");
    if (await home.locator("#searchInput").evaluate(el => document.activeElement !== el)) throw new Error("Ctrl+K shortcut did not focus search");

    if (await home.locator('[data-view="guide"]').count()) throw new Error("Standalone guide navigation should be removed");
    const firstCategory = home.locator("[data-category]").first();
    await firstCategory.click();
    const firstToolEntry = home.locator(".tool-entry").first();
    await firstToolEntry.hover();
    await home.waitForTimeout(220);
    if (!(await home.locator("#finhub-mo .mo-bubble").evaluate(el => el.classList.contains("show")))) throw new Error("Mascot tool hover bubble did not appear");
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
    await home.locator("#settingsMenuBtn").click();
    await home.waitForURL("**/settings.html", { timeout: 10000 });
    for (const id of ["#ghRepo", "#ghBaseBranch", "#ghDestination", "#ghToken", "#ghSessionOnly", "#ghCheck", "#ghDeleteToken", "#ghFilesInput", "#ghFolderInput", "#ghUpload", "#ghFileRows"]) {
      if (!(await home.locator(id).count())) throw new Error("GitHub import settings missing control: " + id);
    }
    if (homeErrors.length) throw new Error("Settings page runtime: " + homeErrors.join(" | "));
    const sessionPage = await browser.newPage();
    await mockAccess(sessionPage);
    const sessionErrors = [];
    sessionPage.on("pageerror", e => sessionErrors.push(e.message));
    await sessionPage.addInitScript(() => localStorage.setItem("finhub_ap_suite_clean_v2", JSON.stringify({suppliers:[{id:"legacy-ci"}],invoices:[],contracts:[],dntts:[],payments:[],auditLog:[]})));
    await sessionPage.goto("http://127.0.0.1:4173/session.html?id=smart-query", { waitUntil: "domcontentloaded", timeout: 30000 });
    await sessionPage.waitForFunction(() => document.documentElement.classList.contains("fh-authenticated") && !!document.getElementById("toolFrame")?.getAttribute("src"), { timeout: 15000 });
    const legacyWorkspace = await sessionPage.evaluate(() => JSON.parse(localStorage.getItem("finhub_ap_suite_clean_v2") || "null"));
    if (legacyWorkspace?.suppliers?.[0]?.id !== "legacy-ci") throw new Error("Session startup deleted legacy contract workspace data before migration.");
    if (sessionErrors.length) throw new Error("Session access runtime: " + sessionErrors.join(" | "));
    await sessionPage.close();
    const dataContext = await browser.newContext();
    const seedPage = await dataContext.newPage();
    await seedPage.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
    await seedPage.evaluate(async () => {
      localStorage.setItem("finhub_ap_suite_clean_v2", JSON.stringify({suppliers:[{id:"guest-legacy"}],invoices:[],contracts:[],dntts:[],payments:[],auditLog:[]}));
      localStorage.setItem("smartaudit_user_prefs", JSON.stringify({fixture:"preserve-me"}));
      for (const name of ["smart_query_v1_db", "smartaudit"]) {
        await new Promise((resolve, reject) => {
          const request = indexedDB.open(name, 1);
          request.onupgradeneeded = () => request.result.createObjectStore("fixture");
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result, tx = db.transaction("fixture", "readwrite");
            tx.objectStore("fixture").put({value:"preserve-me"}, "sentinel");
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => reject(tx.error);
          };
        });
      }
    });
    await seedPage.close();

    const guestSession = await dataContext.newPage();
    const guestSessionErrors = [];
    guestSession.on("pageerror", e => guestSessionErrors.push(e.message));
    await guestSession.goto("http://127.0.0.1:4173/session.html?id=smart-query", { waitUntil: "domcontentloaded", timeout: 30000 });
    await guestSession.waitForFunction(() => document.documentElement.classList.contains("fh-authenticated") && !!document.getElementById("toolFrame")?.getAttribute("src"), { timeout: 15000 });
    const guestDataDuring = await guestSession.evaluate(async () => ({
      legacy: JSON.parse(localStorage.getItem("finhub_ap_suite_clean_v2") || "null"),
      prefs: JSON.parse(localStorage.getItem("smartaudit_user_prefs") || "null"),
      databases: (await indexedDB.databases()).map(db => db.name)
    }));
    if (guestDataDuring.legacy?.suppliers?.[0]?.id !== "guest-legacy") throw new Error("Guest session did not preserve legacy contract data.");
    if (guestDataDuring.prefs?.fixture !== "preserve-me") throw new Error("Opening a session deleted another tool's localStorage data.");
    if (!guestDataDuring.databases.includes("smart_query_v1_db") || !guestDataDuring.databases.includes("smartaudit")) throw new Error("Opening a session deleted a tool's IndexedDB data.");
    if (guestSessionErrors.length) throw new Error("Guest session runtime: " + guestSessionErrors.join(" | "));
    await guestSession.close();

    const afterGuestClose = await dataContext.newPage();
    await afterGuestClose.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
    const guestDataAfterClose = await afterGuestClose.evaluate(async () => ({
      prefs: JSON.parse(localStorage.getItem("smartaudit_user_prefs") || "null"),
      databases: (await indexedDB.databases()).map(db => db.name)
    }));
    if (guestDataAfterClose.prefs?.fixture !== "preserve-me" || !guestDataAfterClose.databases.includes("smart_query_v1_db") || !guestDataAfterClose.databases.includes("smartaudit")) {
      throw new Error("Closing a guest session deleted persistent tool data.");
    }
    await afterGuestClose.close();

    const auditSession = await dataContext.newPage();
    await auditSession.goto("http://127.0.0.1:4173/session.html?id=smart-audit", { waitUntil: "domcontentloaded", timeout: 30000 });
    await auditSession.waitForFunction(() => document.documentElement.classList.contains("fh-authenticated") && !!document.getElementById("toolFrame")?.getAttribute("src"), { timeout: 15000 });
    await auditSession.close();
    const afterAuditClose = await dataContext.newPage();
    await afterAuditClose.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
    const auditDataAfterClose = await afterAuditClose.evaluate(async () => ({
      prefs: JSON.parse(localStorage.getItem("smartaudit_user_prefs") || "null"),
      databases: (await indexedDB.databases()).map(db => db.name)
    }));
    if (auditDataAfterClose.prefs?.fixture !== "preserve-me" || !auditDataAfterClose.databases.includes("smartaudit")) {
      throw new Error("Closing the matching tool session deleted that tool's own persistent data.");
    }
    await dataContext.close();
    results.push({ tool: "finhub-homepage", result: "PASS", checks: ["guest fallback without Apps Script", "configured server authentication", "guest session launch", "legacy contract data preservation", "cross-tool localStorage and IndexedDB preservation", "current-tool data preserved after session close", "compact homepage", "per-tool guides", "mascot desktop/mobile", "dark mode", "settings backup", "legal monitor panel"] });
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
      if (tool.installType === "extension") {
        if (!(await page.locator("#installGuide").count())) throw new Error("Missing first-run installation guide");
        if (!(await page.locator('a[href*="releases/latest/download"]').count())) throw new Error("Missing extension download link");
        if (await page.locator("script").evaluateAll(xs => xs.some(x => x.textContent.includes(".innerHTML")))) throw new Error("Launcher contains dynamic innerHTML");
      }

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
