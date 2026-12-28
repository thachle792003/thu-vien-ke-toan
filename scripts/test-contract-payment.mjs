import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";

const root = process.cwd();
const appPath = path.join(root, "tools/theo-doi-chung-tu/index.html");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
  const target = path.resolve(root, "." + pathname);
  if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404).end("Not found"); return;
  }
  res.writeHead(200, { "content-type": mime[path.extname(target)] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
});
await new Promise(resolve => server.listen(4174, "127.0.0.1", resolve));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const key = "finhub_ap_suite_clean_v2";
const seed = {
  selectedContractId: "HD-TEST",
  contracts: [{
    id: "HD-TEST", maNCC: "NCC-TEST", vendorName: "Công ty Kiểm thử",
    title: "Hợp đồng kiểm thử", totalValue: 10000000, taxCode: "0101234567",
    docs: [{
      id: "CT-INV-001", type: "HOA_DON", docNo: "0001", invoiceSymbol: "1C26TAA",
      date: "2026-12-01", amount: 5000000, url: "https://example.com/invoice.pdf",
      taxCode: "0101234567"
    }]
  }],
  dntts: [], payments: [], auditLog: []
};
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
page.on("pageerror", e => { errors.push(e.message); console.error("BROWSER PAGEERROR:", e.message); });
page.on("console", msg => { if (msg.type() === "error") console.error("BROWSER CONSOLE:", msg.text()); });
try {
  const response = await page.goto("http://127.0.0.1:4174/tools/theo-doi-chung-tu/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  assert.equal(response?.status(), 200, "tool page should load");
  await page.evaluate(({ key, seed }) => localStorage.setItem(key, JSON.stringify(seed)), { key, seed });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const migrated = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || "{}"), key);
  console.log("DEBUG INITIAL STATE:", JSON.stringify({ suppliers: migrated.suppliers?.length, invoices: migrated.invoices?.length, contracts: migrated.contracts?.length, docs: migrated.contracts?.[0]?.docs?.length, errors }));
  assert.ok(Array.isArray(migrated.suppliers) && migrated.suppliers.length === 1, "legacy contract should migrate one supplier");
  assert.ok(Array.isArray(migrated.invoices) && migrated.invoices.length === 1, "legacy invoice should migrate to invoice register");

  await page.locator('[data-tab="invoices"]').click();
  assert.equal(await page.locator("#invoiceTableBody tr").count(), 1, "legacy invoice should migrate to invoice register");
  assert.match(await page.locator("#invoiceTableBody").innerText(), /0001/, "invoice number should be visible");

  await page.locator('[data-tab="contracts"]').click();
  await page.locator('[data-add-doc="HD-TEST"]').click();
  await page.locator("#addDocType").selectOption("HOA_DON");
  await page.locator('#addDocForm [name="docNo"]').fill("0001");
  await page.locator('#addDocForm [name="invoiceSymbol"]').fill("1C26TAA");
  await page.locator('#addDocForm button[type="submit"]').click();
  await page.getByText(/CHẶN TRÙNG HÓA ĐƠN/).waitFor({ timeout: 5000 });
  let state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.invoices.length, 1, "duplicate invoice should not be created");
  await page.locator('[data-close-modal="addDocModal"]').first().click();

  await page.locator('[data-add-appendix="HD-TEST"]').first().click();
  await page.locator('#appendixForm [name="number"]').fill("PL-01");
  await page.locator('#appendixForm [name="title"]').fill("Điều chỉnh giá trị");
  await page.locator('#appendixForm [name="date"]').fill("2026-12-20");
  await page.locator('#appendixForm [name="effectiveDate"]').fill("2026-12-25");
  await page.locator('#appendixForm [name="valueAdjustment"]').fill("1000000");
  await page.locator('#appendixForm [name="status"]').selectOption("DA_HIEU_LUC");
  await page.locator('#appendixForm button[type="submit"]').click();
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.contracts[0].totalValue, 10000000, "original contract value must remain unchanged");
  assert.equal(state.contracts[0].appendices.length, 1, "appendix should be append-only");
  assert.equal(state.contracts[0].appendices[0].valueAdjustment, 1000000, "effective adjustment should be saved");

  await page.locator('[data-tab="dntt"]').click();
  await page.locator("#btnOpenNewDntt").click();
  await page.locator("#dnttContractSelect").selectOption("HD-TEST");
  await page.locator('#dnttForm [name="requestType"]').selectOption("THANH_TOAN");
  await page.locator('#dnttForm [name="dueDate"]').fill("2026-12-31");
  const first = page.locator("#dnttItems [data-dntt-item]").nth(0);
  await first.locator("[data-item-description]").fill("Thanh toán hóa đơn 0001");
  await first.locator("[data-item-invoice]").fill("0001");
  await first.locator("[data-item-amount]").fill("400000");
  await page.locator("#btnAddDnttItem").click();
  const second = page.locator("#dnttItems [data-dntt-item]").nth(1);
  await second.locator("[data-item-description]").fill("Chi phí bổ sung");
  await second.locator("[data-item-invoice]").fill("");
  await second.locator("[data-item-amount]").fill("600000");
  await page.locator('#dnttForm [name="content"]').fill("Đề nghị thanh toán nhiều dòng");
  await page.locator('#dnttForm button[type="submit"]').click();
  await page.waitForTimeout(300);
  const dnttDebug = await page.evaluate(() => ({
    valid: document.getElementById("dnttForm")?.checkValidity(),
    invalid: [...(document.getElementById("dnttForm")?.querySelectorAll(":invalid") || [])].map(el => ({ name: el.name, value: el.value, placeholder: el.placeholder })),
    overBudgetVisible: !document.getElementById("overBudgetModal")?.classList.contains("hidden"),
    toast: document.querySelector("#toast")?.innerText || ""
  }));
  console.log("DEBUG DNTT SUBMIT:", JSON.stringify(dnttDebug));
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").dntts?.length === 1, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const dntt = state.dntts[0];
  assert.equal(dntt.amount, 1000000, "DNTT total must equal sum of lines");
  assert.equal(dntt.items.length, 2, "DNTT should retain multiple detail lines");
  assert.equal(dntt.items[0].invoiceId, state.invoices[0].id, "DNTT detail should link to its contract invoice");

  await page.locator('[data-tab="payments"]').click();
  await page.locator("#btnOpenNewPayment").click();
  await page.locator("#payContractSelect").selectOption("HD-TEST");
  await page.locator("#payDnttSelect").selectOption(dntt.id);
  await page.locator("#payAmountInput").fill("400000");
  await page.locator('#paymentForm [name="payDate"]').fill("2026-12-28");
  await page.locator('#paymentForm [name="uncNo"]').fill("UNC-TEST-001");
  await page.locator('#paymentForm button[type="submit"]').click();
  await page.getByText(/Cần đính kèm chứng từ chi/).waitFor({ timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.payments.length, 0, "payment without evidence must not be recorded");

  await page.locator('#paymentForm [name="url"]').fill("https://example.com/unc-001.pdf");
  await page.locator('#paymentForm button[type="submit"]').click();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").payments?.length === 1, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.dntts[0].status, "CHO_DUYET_CHI", "partial payment must not close DNTT");

  await page.locator("#btnOpenNewPayment").click();
  await page.locator("#payContractSelect").selectOption("HD-TEST");
  await page.locator("#payDnttSelect").selectOption(dntt.id);
  await page.locator("#payAmountInput").fill("600000");
  await page.locator('#paymentForm [name="payDate"]').fill("2026-12-28");
  await page.locator('#paymentForm [name="uncNo"]').fill("UNC-TEST-002");
  await page.locator('#paymentForm [name="url"]').fill("https://example.com/unc-002.pdf");
  await page.locator('#paymentForm button[type="submit"]').click();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").payments?.length === 2, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.dntts[0].status, "DA_THANH_TOAN", "DNTT should close only after fully paid");
  assert.equal(state.payments.reduce((sum, p) => sum + p.amount, 0), 1000000, "partial payments should total the DNTT amount");

  await page.locator('[data-tab="finhub"]').click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#btnExportAllJson").click()
  ]);
  assert.ok(download.suggestedFilename().endsWith(".json"), "backup export should produce JSON");
  const backupPath = await download.path();
  const backup = JSON.parse(fs.readFileSync(backupPath, "utf8"));
  assert.equal(backup.suppliers.length, 1, "backup must include suppliers");
  assert.equal(backup.invoices.length, 1, "backup must include invoices");
  await page.locator("#importJsonInput").setInputFiles(backupPath);
  await page.waitForFunction(k => {
    const restored = JSON.parse(localStorage.getItem(k) || "{}");
    return restored.suppliers?.length === 1 && restored.invoices?.length === 1 && restored.payments?.length === 2;
  }, key, { timeout: 5000 });

  assert.deepEqual(errors, [], "browser runtime should have no uncaught errors");
  console.log("PASS: supplier/invoice migration, duplicate invoice guard, append-only appendix, multi-line DNTT invoice linking, evidence-required payments, partial payment status, JSON backup.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
