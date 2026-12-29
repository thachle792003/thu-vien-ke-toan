import fs from "node:fs";
import path from "node:path";
import http from "node:http";

const root = process.cwd();
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const target = path.resolve(root, "." + pathname);
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.writeHead(404).end("Not found"); return;
    }
    res.writeHead(200, { "content-type": mime[path.extname(target).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(target).pipe(res);
  } catch (error) { res.writeHead(400).end(String(error)); }
});
await new Promise(resolve => server.listen(4176, "127.0.0.1", resolve));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const english = await browser.newPage();
  const englishPayload = '<img src=x data-xss-probe="english" onerror="window.__englishXss=1">';
  await english.addInitScript(payload => {
    localStorage.setItem("finhub_en_custom", JSON.stringify([{
      id: "security-probe-001", en: payload, vi: payload, cat: payload, acc: payload, ex: payload, isCustom: true
    }]));
  }, englishPayload);
  await english.goto("http://127.0.0.1:4176/tools/tieng-anh-ke-toan/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await english.waitForFunction(() => [...document.querySelectorAll(".v-en")].some(el => el.textContent.includes("data-xss-probe")));
  const englishResult = await english.evaluate(() => ({
    injected: !!document.querySelector('img[data-xss-probe="english"]'),
    executed: window.__englishXss === 1,
    text: [...document.querySelectorAll(".v-en")].find(el => el.textContent.includes("data-xss-probe"))?.textContent || ""
  }));
  if (englishResult.injected || englishResult.executed || !englishResult.text.includes("<img")) {
    throw new Error("English custom vocabulary HTML was not safely rendered: " + JSON.stringify(englishResult));
  }
  await english.close();

  const pos = await browser.newPage();
  await pos.goto("http://127.0.0.1:4176/tools/pos-3way-reconciliation/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await pos.waitForFunction(() => typeof window.renderPreviewTable === "function");
  const posPayload = '<img src=x data-xss-probe="pos" onerror="window.__posXss=1">';
  const posResult = await pos.evaluate(payload => {
    const headers = [payload, "Check Reconciliation Status"];
    const row = { _checkNo: "CHK-001", [payload]: payload, "Check Reconciliation Status": "Khớp 3/3 File" };
    window.renderPreviewTable(headers, [row]);
    return {
      injected: !!document.querySelector('img[data-xss-probe="pos"]'),
      executed: window.__posXss === 1,
      head: document.querySelector("#previewHead")?.textContent || "",
      body: document.querySelector("#previewBody")?.textContent || ""
    };
  }, posPayload);
  if (posResult.injected || posResult.executed || !posResult.head.includes("<img") || !posResult.body.includes("<img")) {
    throw new Error("POS imported workbook text was not safely rendered: " + JSON.stringify(posResult));
  }
  await pos.close();

  const smart = await browser.newPage();
  await smart.goto("http://127.0.0.1:4176/tools/smart-query/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await smart.getByText("1. Lấy dữ liệu", { exact: true }).click();
  await smart.locator("#impInputFiles").setInputFiles({
    name: "security-probe.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('<img src=x data-xss-probe="smart-head" onerror="window.__smartXss=1">,<img src=x data-xss-probe="smart-cell" onerror="window.__smartXss=1">\\nrow1,row2', "utf8")
  });
  await smart.locator("#impList .sq-file-item").waitFor({ timeout: 10000 });
  await smart.locator("#impList .sq-btn-preview").click();
  await smart.locator("#impPreview table").waitFor({ timeout: 10000 });
  const smartResult = await smart.evaluate(() => ({
    injected: !!document.querySelector('img[data-xss-probe^="smart-"]'),
    executed: window.__smartXss === 1,
    text: document.querySelector("#impPreview")?.textContent || ""
  }));
  if (smartResult.injected || smartResult.executed || !smartResult.text.includes("<img")) {
    throw new Error("Smart Query imported CSV text was not safely rendered: " + JSON.stringify(smartResult));
  }
  await smart.close();
  console.log("PASS: untrusted imported vocabulary, POS workbook headers/cells, and Smart Query CSV file/table data render as text; no injected elements or script execution.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
