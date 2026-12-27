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
const pass = results.filter(r => r.result === "PASS").length;
console.log("BROWSER SMOKE RESULT: " + pass + "/" + catalog.length + " tools passed.");
if (failed || pass !== catalog.length) process.exitCode = 1;
