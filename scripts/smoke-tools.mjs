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
const expectedToolCount = catalog.length;
const expectedCategoryCount = new Set(catalog.map(tool => tool.category).filter(Boolean)).size;
const legalReviewToolCount = catalog.filter(tool => tool.legalReviewRequired === true).length;
const tncnTool = catalog.find(tool => tool.id === "tncn-tax-return");
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const results = [];
let failed = false;
try {
  const firstVisit = await browser.newPage();
  await firstVisit.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await firstVisit.waitForFunction(expected => document.querySelector("#totalCount")?.textContent.trim() === String(expected), expectedToolCount, { timeout: 10000 });
    if (await firstVisit.locator("#fhApi, #fhCode, .fh-access-overlay, #fhAccessAdminBtn").count()) throw new Error("Login and access administration UI must be removed.");
  await firstVisit.close();

  const home = await browser.newPage({ acceptDownloads: true });
  const homeErrors = [];
  const homeConsoleErrors = [];
  home.on("console", msg => { if (msg.type() === "error") homeConsoleErrors.push(msg.text()); });
  home.on("pageerror", e => homeErrors.push(e.message));
  try {
    const response = await home.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
    if (response?.status() !== 200) throw new Error("Homepage HTTP " + response?.status());
    const homeFont = await home.evaluate(() => getComputedStyle(document.body).fontFamily);
    if (!homeFont.includes("Be Vietnam Pro")) throw new Error("Homepage shell is not using the shared FinHub font.");
    await home.waitForFunction(expected => document.querySelector("#totalCount")?.textContent.trim() === String(expected), expectedToolCount, { timeout: 15000 });
    await home.waitForSelector("#lobbyPage:not(.hidden)", { timeout: 5000 });
    if (await home.locator(".nav-btn").count() !== 3) throw new Error("Sidebar must contain exactly three primary navigation items.");
    if (await home.locator('[data-view="other"]').count()) throw new Error("Separate Utilities navigation must be removed.");
    if (await home.locator("#searchInput:visible").count()) throw new Error("Search must not appear on the lobby");
    if (await home.locator(".home-panel,.shortcut-card,.lobby-shortcut").count()) throw new Error("Lobby must not contain duplicate shortcut cards");
    if (!/\d{4}/.test(await home.locator("#lobbyDate").innerText())) throw new Error("Lobby date is missing or has no year.");
    if (!(await home.locator("#accountingPeriod").innerText()).includes("Kỳ kế toán")) throw new Error("Accounting period is missing");
    if (!(await home.locator("#dailyTipText").innerText()).trim()) throw new Error("Daily tip is empty");
    if (!(await home.locator("#usdRate").innerText()).trim() || !(await home.locator("#eurRate").innerText()).trim()) throw new Error("Fallback exchange rates are missing");
    if (await home.locator("#finhub-mo").count() !== 1) throw new Error("Mèo Mỡ must exist once in the sidebar");
    if (!(await home.locator(".mascot-slot #finhub-mo").count())) throw new Error("Mèo Mỡ is not mounted in the sidebar footer");
    const mascotBox = await home.locator("#finhub-mo .mo-main").boundingBox();
    if (!mascotBox || mascotBox.width < 43 || mascotBox.width > 48 || mascotBox.height < 50 || mascotBox.height > 57) throw new Error("Sidebar mascot size is outside the compact target");
    const mascotStyle = await home.locator("#finhub-mo").evaluate(el => getComputedStyle(el).position);
    if (mascotStyle !== "absolute") throw new Error("Mascot must not float with position:fixed");
    if (await home.locator("#feedbackBtn, .footer-actions button:has-text('Góp ý / Báo lỗi')").count()) throw new Error("Feedback / report-error UI should be removed");
    await home.locator("#finhub-mo .mo-main").click({ force: true });
    await home.waitForFunction(() => document.querySelector("#finhub-mo .mo-bubble")?.classList.contains("show"), { timeout: 2000 });
    if (!(await home.locator("#finhub-mo .mo-bubble").evaluate(el => getComputedStyle(el).left === "0px"))) throw new Error("Mascot speech bubble should open above its left edge");
    await home.setViewportSize({ width: 390, height: 844 });
    if (!(await home.locator("#mobileMenuBtn").isVisible())) throw new Error("Mobile drawer toggle is missing");
    await home.locator("#mobileMenuBtn").click();
    if (!(await home.locator("#sidebar").evaluate(el => el.classList.contains("mobile-open")))) throw new Error("Mobile sidebar drawer did not open");
    if (!(await home.locator(".mascot-slot #finhub-mo").count())) throw new Error("Mascot must remain in mobile drawer footer");
    await home.locator('[data-view="all"]').click();
    if (await home.locator("#libraryPage").evaluate(el => el.classList.contains("hidden"))) throw new Error("Tool library navigation did not open");
    const catalogCategoryCount = new Set(catalog.map(tool => tool.category || "Khác")).size;
    if (await home.locator(".category-group").count() !== catalogCategoryCount) throw new Error("Tool library category groups do not match tools.json.");
    await home.locator("#searchInput").fill("opera-vat-control");
    if (await home.locator(".tool-entry").count() !== 1 || !(await home.locator(".tool-original-name").first().innerText()).includes("OPERA VAT CONTROL")) throw new Error("Tool library search did not return the expected tool.");
    await home.locator("#searchInput").fill("finhub-no-match-ci");
    if (await home.locator(".tool-entry").count() !== 0 || !(await home.locator("#resultCount").innerText()).startsWith("0 công cụ")) throw new Error("Tool library empty-state count is stale.");
    await home.locator("#searchInput").fill("");
    await home.locator("#searchInput").fill("opera-vat-control");
    await home.locator('.fav-toggle[data-id="opera-vat-control"]').click();
    await home.locator("#searchInput").fill("");
    await home.locator("#favoritesViewBtn").click();
    if (await home.locator(".tool-entry").count() !== 1 || !(await home.locator(".tool-original-name").first().textContent()).includes("OPERA VAT CONTROL")) throw new Error("Favorites view did not isolate the selected tool.");
    await home.locator("#favoritesViewBtn").click();
    await home.locator("#searchInput").fill("opera-vat-control");
    await home.locator('.fav-toggle[data-id="opera-vat-control"]').click();
    await home.locator("#searchInput").fill("");
    await home.setViewportSize({ width: 1280, height: 720 });
    await home.locator("#finhub-mo .mo-main").click({ force: true });
    const mascotBubble = home.locator("#finhub-mo .mo-bubble");
    await home.waitForFunction(() => document.querySelector("#finhub-mo .mo-bubble")?.classList.contains("show"), { timeout: 2000 });
    const mascotText = await mascotBubble.textContent();
    const englishPhrases = JSON.parse(fs.readFileSync("data/daily-english.json", "utf8")).phrases || [];
    if (!englishPhrases.some(p => p.sentence && (mascotText || "").includes(p.sentence))) throw new Error("Mascot English phrase missing");
    await home.locator("#finhub-mo .mo-close").click({ force: true });
    if (!(await home.locator("#finhub-mo").evaluate(el => el.classList.contains("collapsed")))) throw new Error("Mascot collapse button failed");
    await home.reload({ waitUntil: "domcontentloaded" });
    await home.waitForSelector("#finhub-mo", { timeout: 5000 });
    if (!(await home.locator("#lobbyPage").isVisible()) || !(await home.locator("#libraryPage").evaluate(el => el.classList.contains("hidden")))) throw new Error("F5 must always return to the lobby");
    if (!(await home.locator("#finhub-mo").evaluate(el => el.classList.contains("collapsed")))) throw new Error("Mascot collapsed state did not persist in localStorage");
    await home.locator("#finhub-mo .mo-paw-button").click({ force: true });
    if (await home.locator("#finhub-mo").evaluate(el => el.classList.contains("collapsed"))) throw new Error("Mascot paw restore failed");
    await home.locator('[data-view="all"]').click();
    await home.locator("#searchInput").fill("xuong-xu-ly-tai-lieu");
    if (await home.locator(".tool-entry").count() !== 1 || !(await home.locator(".tool-original-name").first().innerText()).includes("XƯỞNG XỬ LÝ TÀI LIỆU")) throw new Error("Document workshop must appear in the unified tool library.");
    await home.locator('[data-tool-toggle="xuong-xu-ly-tai-lieu"]').click();
    if (!(await home.locator('[data-tool-detail="xuong-xu-ly-tai-lieu"]').innerText()).includes("Nhóm chi tiết: Tài liệu & tiện ích")) throw new Error("Document workshop is not classified inside the unified library.");
    await home.locator("#searchInput").fill("");
    if (homeErrors.length) throw new Error("Homepage runtime: " + homeErrors.join(" | "));
    if (homeConsoleErrors.length) throw new Error("Homepage console errors: " + homeConsoleErrors.join(" | "));
    if (!(await home.locator("#whatsNew").count())) throw new Error("Missing release notes panel");
    if (await home.locator(".task-finder, [data-task], #activeTaskHint").count()) throw new Error("Removed task finder section is still present");
    if (await home.locator("[data-category]").count() !== expectedCategoryCount) throw new Error("Category navigation count does not match tools.json.");
    if (await home.locator("#recentList, #workSetList, #recentSection, #createWorkSetBtn, #favCount, #groupCount, .stats").count()) throw new Error("Removed bulky panels/stat cards are still present");
    if (!(await home.locator(".library-count").innerText()).includes(String(expectedToolCount))) throw new Error("Compact tool count does not match tools.json.");
    if (!(await home.locator("#legalReviewPanel").count())) throw new Error("Missing legal review panel");
    await home.locator("#legalReviewPanel").evaluate(el => el.open = true);
    if (await home.locator(".legal-review-item").count() !== legalReviewToolCount) throw new Error("Legal review panel count does not match tools.json.");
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
    if (tncnTool?.policySourcesCheckedAt && !(await taxDetail.innerText()).includes(tncnTool.policySourcesCheckedAt)) throw new Error("TNCN policy source check date does not match tools.json.");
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


    // Dedicated legal lookup: embedded in FinHub, law data, controls and shared theme.
    const pagesBeforeLaw = home.context().pages().length;
    await home.locator('[data-view="law"]').click();
    const lawFrame = home.frameLocator("#lawLookupFrame");
    await lawFrame.locator("#lawGrid .law-card").first().waitFor({ timeout: 15000 });
    if (await lawFrame.locator("#lawGrid .law-card").count() < 10) throw new Error("Embedded legal lookup did not load bundled law records.");
    if (home.context().pages().length !== pagesBeforeLaw) throw new Error("Tra cứu luật unexpectedly opened a new tab.");
    await home.evaluate(() => localStorage.setItem("finhub_dark_v1", "true"));
    await lawFrame.locator("html[data-theme='dark']").waitFor({ timeout: 5000 });
    const lawContrast = await lawFrame.locator("html").evaluate(el => {
      const css = getComputedStyle(el);
      const rgb = value => { const m = value.match(/#([0-9a-f]{6})/i); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
      const lum = c => c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((a,v,i) => a + v * [.2126,.7152,.0722][i], 0);
      const fg = rgb(css.getPropertyValue("--text").trim()), bg = rgb(css.getPropertyValue("--bg").trim());
      return fg && bg ? (Math.max(lum(fg),lum(bg)) + .05) / (Math.min(lum(fg),lum(bg)) + .05) : 0;
    });
    if (lawContrast < 7) throw new Error("Legal lookup dark-mode contrast below target: " + lawContrast);
    await home.evaluate(() => localStorage.setItem("finhub_dark_v1", "false"));
    await lawFrame.locator("html:not([data-theme='dark'])").waitFor({ timeout: 5000 });
    await lawFrame.locator("#searchInput").fill("Thông tư 99/2025");
    if (await lawFrame.locator("#lawGrid .law-card").count() !== 2) throw new Error("Legal lookup search should show the current TT99 and its replaced TT200 record.");
    await lawFrame.locator("#lawGrid [data-act='star']").first().click();
    await lawFrame.locator('[data-view="saved"]').click();
    if (await lawFrame.locator("#savedGrid .law-card").count() < 1) throw new Error("Legal lookup bookmark/save view failed.");
    await lawFrame.locator('[data-view="compare"]').click();
    if (await lawFrame.locator("#compareBody tr").count() < 1) throw new Error("Legal comparison table did not render.");
    await lawFrame.locator('[data-view="tncn"]').click();
    await lawFrame.locator("#calcIncome").fill("25000000");
    if (!(await lawFrame.locator("#kpiNew").innerText()).trim()) throw new Error("TNCN calculator did not update.");
    await lawFrame.locator('[data-view="lookup"]').click();
    await lawFrame.locator("#hdrAddLawBtn").click();
    await lawFrame.locator("#nl_code").fill("CI-XSS-001");
    await lawFrame.locator("#nl_title").fill("<img src=x onerror=alert(1)>");
    await lawFrame.locator("#saveAddLawBtn").click();
    await lawFrame.locator("#searchInput").fill("CI-XSS-001");
    if (await lawFrame.locator("#lawGrid img").count()) throw new Error("Custom law content was interpreted as HTML.");
    if (!(await lawFrame.locator("#lawGrid .law-card").first().innerText()).includes("<img src=x onerror=alert(1)>")) throw new Error("Custom law title was not safely rendered as text.");
    await lawFrame.locator('[data-view="saved"]').click();
    const [lawBackup] = await Promise.all([home.waitForEvent("download"), lawFrame.locator("#exportJsonBtn").click()]);
    if (!lawBackup.suggestedFilename().includes("finhub-luat-backup")) throw new Error("Legal lookup JSON backup export failed.");

    // Accounting English is also embedded and must not open a new tab.
    await home.locator('[data-view="english"]').click();
    const englishFrame = home.frameLocator("#accountingEnglishFrame");
    await englishFrame.locator("h1").filter({ hasText: "Tiếng Anh Kế toán" }).waitFor({ timeout: 15000 });
    if (home.context().pages().length !== pagesBeforeLaw) throw new Error("Tiếng Anh kế toán unexpectedly opened a new tab.");

    // Restore light theme for the rest of the isolated test.
    await home.locator("#avatarBtn").click();
    await home.locator("#themeBtn").click();
    await home.evaluate(() => { localStorage.removeItem("finhub_github_pat_v1"); sessionStorage.removeItem("finhub_github_pat_v1"); });
    await home.locator("#settingsMenuBtn").click();
    await home.waitForURL("**/settings.html", { timeout: 10000 });
    const settingsFont = await home.evaluate(() => getComputedStyle(document.body).fontFamily);
    if (!settingsFont.includes("Be Vietnam Pro")) throw new Error("Settings page is not using the shared FinHub font.");
    if (!(await home.locator("#ghSessionOnly").isChecked())) throw new Error("GitHub PAT must default to session-only storage when no saved token exists.");
    for (const id of ["#ghRepo", "#ghBaseBranch", "#ghDestination", "#ghToken", "#ghSessionOnly", "#ghCheck", "#ghDeleteToken", "#ghFilesInput", "#ghFolderInput", "#ghUpload", "#ghFileRows"]) {
      if (!(await home.locator(id).count())) throw new Error("GitHub import settings missing control: " + id);
    }
    if (homeErrors.length) throw new Error("Settings page runtime: " + homeErrors.join(" | "));
    const sessionPage = await browser.newPage();
    const sessionErrors = [];
    sessionPage.on("pageerror", e => sessionErrors.push(e.message));
    await sessionPage.addInitScript(() => localStorage.setItem("finhub_ap_suite_clean_v2", JSON.stringify({suppliers:[{id:"legacy-ci"}],invoices:[],contracts:[],dntts:[],payments:[],auditLog:[]})));
    await sessionPage.goto("http://127.0.0.1:4173/session.html?id=smart-query", { waitUntil: "domcontentloaded", timeout: 30000 });
    await sessionPage.waitForURL("**/tools/smart-query/index.html", { timeout: 15000 });
    if (!(await sessionPage.title()).includes("SMART QUERY")) throw new Error("Session did not open SMART QUERY as a standalone page.");
    if (await sessionPage.locator("iframe, #finhub-mo, #toolFrame").count()) throw new Error("Standalone tool page must not contain an iframe or floating mascot.");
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
    await guestSession.waitForURL("**/tools/smart-query/index.html", { timeout: 15000 });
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
    await auditSession.waitForURL("**/tools/smart-audit/index.html", { timeout: 15000 });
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
    results.push({ tool: "finhub-homepage", result: "PASS", checks: ["direct public access without login", "tool session launch", "legacy contract data preservation", "cross-tool localStorage and IndexedDB preservation", "current-tool data preserved after session close", "compact homepage", "per-tool guides", "mascot desktop/mobile", "dark mode", "settings backup", "legal monitor panel"] });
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

      if (tool.id === "ai-file-preprocessor") {
        const sampleText = "FINHUB CI SYNTHETIC DOCUMENT\nMST: 0101234567\nDoanh thu: 1250000";
        await page.locator("#picker").setInputFiles({ name: "finhub-ci.txt", mimeType: "text/plain", buffer: Buffer.from(sampleText, "utf8") });
        await page.locator("#run").click();
        await page.waitForFunction(needle => document.querySelector("#output")?.value.includes(needle), "FINHUB CI SYNTHETIC DOCUMENT", { timeout: 10000 });
        const markdown = await page.locator("#output").inputValue();
        if (!markdown.includes("0101234567") || !markdown.includes("1250000")) throw new Error("AI File Preprocessor did not preserve synthetic TXT content.");
        if (await page.locator("#download").isDisabled()) throw new Error("AI File Preprocessor did not enable Markdown export.");
        await page.locator("#clear").click();
        if ((await page.locator("#output").inputValue()) !== "") throw new Error("AI File Preprocessor clear action did not reset the output.");
      }

      if (tool.id === "so-sanh-2-file") {
        await page.locator("#btnPasteModal").click();
        await page.locator("#pasteA").fill("Mã,Tên,Số tiền\nA01,Alpha,100\nA02,Beta,200");
        await page.locator("#pasteB").fill("Mã,Tên,Số tiền\nA01,Alpha,150\nA03,Gamma,300");
        await page.locator("#btnApplyPaste").click();
        await page.waitForFunction(() => document.querySelector("#kpiTotal")?.textContent.trim() === "3", { timeout: 10000 });
        const metrics = await page.evaluate(() => Object.fromEntries(["kpiChanged","kpiAdded","kpiRemoved","kpiUnchanged"].map(id => [id, document.getElementById(id)?.textContent.trim()])));
        if (metrics.kpiChanged !== "1" || metrics.kpiAdded !== "1" || metrics.kpiRemoved !== "1" || metrics.kpiUnchanged !== "0") {
          throw new Error("Two-file comparison produced unexpected synthetic reconciliation metrics: " + JSON.stringify(metrics));
        }
        if (await page.locator("#btnExportXlsx").isDisabled() || await page.locator("#btnExportCsv").isDisabled()) throw new Error("Two-file comparison did not enable export after processing.");
      }

      if (tool.id === "pin-financial-intelligence") {
        await page.locator('.nav-btn[data-view="entities"]').click();
        await page.locator('button[onclick*="seedSyntheticEntities"]').click();
        await page.waitForFunction(() => document.querySelectorAll("#globalEntitySelect option").length === 6, { timeout: 15000 });
        const entityIds = await page.locator("#globalEntitySelect option").evaluateAll(options => options.map(option => option.value));
        if (entityIds.some(id => !id)) throw new Error("Financial Intelligence synthetic entities contain an empty ID.");
        await page.locator("#globalEntitySelect").selectOption(entityIds[1]);
        await page.waitForFunction(expected => document.querySelector("#globalPeriodSelect")?.value === expected + "-2026", entityIds[1], { timeout: 10000 });
        const isolation = await page.evaluate(() => ({ entities: PINApp._state.entities.length, periods: PINApp._state.periods.length, selectedEntity: PINApp._state.selectedEntityId, selectedPeriod: PINApp._state.selectedPeriodId }));
        if (isolation.entities !== 6 || isolation.periods !== 6 || isolation.selectedEntity !== entityIds[1] || isolation.selectedPeriod !== entityIds[1] + "-2026") {
          throw new Error("Financial Intelligence entity/period isolation failed: " + JSON.stringify(isolation));
        }
      }

      if (tool.id === "opera-vat-control") {
        const selfTestPassed = await page.evaluate(() => typeof window.runSelfTests === "function" && window.runSelfTests() === true);
        if (!selfTestPassed) throw new Error("OPERA VAT CONTROL formula and numeric-coercion self-tests did not pass.");
      }

      if (tool.id === "beetract-inventory-converter") {
        await page.locator("#btnLoadDemo").click();
        await page.waitForFunction(() => document.querySelector("#infoRowCount")?.textContent.trim() === "3", { timeout: 15000 });
        const sampleStatus = await page.locator("#headerStatusBadge").innerText();
        if (!sampleStatus.includes("Đang xem dữ liệu mẫu")) throw new Error("Beetract did not identify its synthetic demo dataset.");
        if (await page.locator("#previewBody tr").count() !== 3) throw new Error("Beetract demo preview did not render all three synthetic asset rows.");
      }

      if (tool.id === "pos-3way-reconciliation") {
        await page.locator("#btnRunSelfTest").click();
        await page.waitForSelector("#selfTestBanner:not(.hidden)", { timeout: 10000 });
        const msg = await page.locator("#selfTestMsg").innerText();
        if (!msg.includes("thành công 100%")) throw new Error("Self-Test không đạt 100%: " + msg);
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
console.log("BROWSER SMOKE RESULT: " + toolPass + "/" + expectedToolCount + " tools passed; homepage feature test " + (homepagePass ? "PASS" : "FAIL") + ".");
if (failed || toolPass !== catalog.length || !homepagePass) process.exitCode = 1;
