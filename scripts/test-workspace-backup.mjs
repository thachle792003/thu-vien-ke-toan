import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createHash } from "node:crypto";

const root = process.cwd();
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
  const target = path.resolve(root, "." + pathname);
  if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404).end("Not found"); return;
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { "content-type": ext === ".html" ? "text/html; charset=utf-8" : "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
});
await new Promise(resolve => server.listen(4174, "127.0.0.1", resolve));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "pin-workspace-backup-"));
const page = await browser.newPage({ acceptDownloads: true });
const requests = [];
page.on("request", request => requests.push(request.url()));
try {
  await page.addInitScript(() => {
    localStorage.setItem("sample_accounting_config", "keep-this-value");
    localStorage.setItem("test_api_token", "do-not-export-this-secret");
    sessionStorage.setItem("sample_current_tab", "session-value");
  });
  const response = await page.goto("http://127.0.0.1:4174/workspace/pin-workspace-backup/index.html", { waitUntil: "domcontentloaded" });
  if (response?.status() !== 200) throw new Error("Backup page did not load.");

  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("pin_workspace_backup_test_db", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("records", { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      tx.objectStore("records").put({
        id: "sample-001",
        label: "Synthetic accounting test row",
        blob: new Blob(["binary-test-content"], { type: "text/plain" }),
        buffer: new Uint8Array([1, 2, 3, 254]).buffer,
        created: new Date("2026-12-28T00:00:00.000Z"),
        nested: { valid: true }
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });

  const originalStorage = await page.evaluate(() => ({
    local: Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => {
      const k = localStorage.key(i); return [k, localStorage.getItem(k)];
    })),
    session: Object.fromEntries(Array.from({ length: sessionStorage.length }, (_, i) => {
      const k = sessionStorage.key(i); return [k, sessionStorage.getItem(k)];
    }))
  }));

  await page.locator("#scan").click();
  await page.locator(".db").filter({ hasText: "pin_workspace_backup_test_db" }).waitFor();
  const [storageDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#storage").click()
  ]);
  const storagePath = path.join(temp, "storage.json");
  await storageDownload.saveAs(storagePath);
  const storage = JSON.parse(fs.readFileSync(storagePath, "utf8"));
  const localConfig = storage.localStorage.find(x => x.key === "sample_accounting_config");
  const token = storage.localStorage.find(x => x.key === "test_api_token");
  const session = storage.sessionStorage.find(x => x.key === "sample_current_tab");
  if (localConfig?.value !== "keep-this-value") throw new Error("Non-sensitive Local Storage value was not preserved.");
  if (!token?.redacted || token.value !== null) throw new Error("Credential-like key was not redacted by default.");
  if (session?.value !== "session-value") throw new Error("Current-tab Session Storage was not exported.");

  const [dbDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(".db").filter({ hasText: "pin_workspace_backup_test_db" }).locator("button").click()
  ]);
  const dbPath = path.join(temp, "database.json");
  await dbDownload.saveAs(dbPath);
  const exported = JSON.parse(fs.readFileSync(dbPath, "utf8"));
  const { verification, ...payload } = exported;
  const checksum = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  if (checksum !== verification?.checksum) throw new Error("IndexedDB backup SHA-256 checksum mismatch.");
  if (verification.recordCount !== 1) throw new Error("IndexedDB record count is incorrect.");
  const record = exported.data.find(s => s.name === "records")?.records?.[0];
  if (!record || record.key !== "sample-001") throw new Error("IndexedDB primary key was not preserved.");
  const props = record.value?.properties || {};
  const blob = props.blob;
  const buffer = props.buffer;
  if (blob?.$type !== "Blob" || blob.mime !== "text/plain" || blob.base64 !== Buffer.from("binary-test-content").toString("base64")) {
    throw new Error("Blob binary content was not preserved.");
  }
  if (buffer?.$type !== "ArrayBuffer" || buffer.base64 !== Buffer.from([1, 2, 3, 254]).toString("base64")) {
    throw new Error("ArrayBuffer binary content was not preserved.");
  }
  if (props.created?.$type !== "Date" || props.created.value !== "2026-12-28T00:00:00.000Z") {
    throw new Error("Date value was not preserved.");
  }
  const afterStorage = await page.evaluate(() => ({
    local: Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => {
      const k = localStorage.key(i); return [k, localStorage.getItem(k)];
    })),
    session: Object.fromEntries(Array.from({ length: sessionStorage.length }, (_, i) => {
      const k = sessionStorage.key(i); return [k, sessionStorage.getItem(k)];
    }))
  }));
  if (JSON.stringify(originalStorage) !== JSON.stringify(afterStorage)) throw new Error("Source browser Storage changed during backup.");
  if (requests.some(url => !url.startsWith("http://127.0.0.1:4174/"))) throw new Error("Unexpected external network request detected.");
  console.log("PASS: storage export, default secret redaction, current-tab session export, IndexedDB record/key, Blob, ArrayBuffer, Date, SHA-256, source preservation, no external requests.");
} finally {
  await page.close();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(temp, { recursive: true, force: true });
}
