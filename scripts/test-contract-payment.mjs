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
page.on("pageerror", e => errors.push(e.message));
try {
  const response = await page.goto("http://127.0.0.1:4174/tools/theo-doi-chung-tu/index.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  assert.equal(response?.status(), 200, "tool page should load");
  await page.evaluate(({ key, seed }) => localStorage.setItem(key, JSON.stringify(seed)), { key, seed });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const migrated = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || "{}"), key);
  const appSource = fs.readFileSync(appPath, "utf8");
  assert.ok(!appSource.includes("mode: 'no-cors'"), "Sheets sync must not use opaque no-cors requests");
  assert.ok(appSource.includes("mode: 'cors'"), "Sheets sync must use a readable CORS response");
  assert.ok(!appSource.includes("Newtown") && !appSource.includes("Ma_Quy"), "removed branding and fund fields must not remain in the tool");
  const saveGasStart = appSource.indexOf("getElementById('btnSaveGasUrl').addEventListener");
  const tokenSetAt = appSource.indexOf("setGasToken(document.getElementById('gasTokenInput')", saveGasStart);
  const pingAt = appSource.indexOf("syncToSheets('PING'", saveGasStart);
  assert.ok(tokenSetAt >= 0 && pingAt > tokenSetAt, "Google sync token must be stored before the connection check");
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

  await page.locator('[data-tab="ocr"]').click();
  await page.locator("#ocrTargetType").selectOption("CONTRACT_DOC");
  await page.locator("#ocrContractSelect").selectOption("HD-TEST");
  await page.locator("#ocrDocType").selectOption("HOA_DON");
  await page.locator("#ocrDocNo").fill("0002");
  await page.locator("#ocrInvoiceSymbol").fill("1C26TAA");
  await page.locator("#ocrDocDate").fill("2026-12-02");
  await page.locator("#ocrAmount").fill("500000");
  await page.locator("#ocrTaxCode").fill("0101234567");
  await page.locator("#ocrDocUrl").fill("https://example.com/ocr-invoice-0002.pdf");
  await page.locator("#ocrNote").fill("Hóa đơn OCR kiểm thử");
  await page.locator('#ocrSaveForm button[type="submit"]').click();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").invoices?.length === 2, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.ok(state.invoices.some(inv => inv.invoiceNumber === "0002" && inv.invoiceSymbol === "1C26TAA"), "OCR contract document must create invoice register entry");

  await page.locator('[data-tab="ocr"]').click();
  await page.locator("#ocrTargetType").selectOption("NEW_PAYMENT");
  await page.locator("#ocrContractSelect").selectOption("HD-TEST");
  await page.locator("#ocrDocType").selectOption("UNC");
  await page.locator("#ocrDocNo").fill("UNC-OCR-NO-EVIDENCE");
  await page.locator("#ocrDocDate").fill("2026-12-28");
  await page.locator("#ocrAmount").fill("100000");
  await page.locator("#ocrDocUrl").fill("");
  await page.locator('#ocrSaveForm button[type="submit"]').click();
  await page.getByText(/Cần có ảnh chứng từ hoặc link UNC/).waitFor({ timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.payments.length, 0, "OCR payment without evidence must not be recorded");

  await page.locator("#ocrTargetType").selectOption("NEW_DNTT");
  await page.locator("#ocrDocType").selectOption("HOA_DON");
  await page.locator("#ocrDocNo").fill("0003");
  await page.locator("#ocrInvoiceSymbol").fill("1C26TAA");
  await page.locator("#ocrDocDate").fill("2026-12-03");
  await page.locator("#ocrAmount").fill("300000");
  await page.locator("#ocrTaxCode").fill("0101234567");
  await page.locator("#ocrDocUrl").fill("https://example.com/ocr-invoice-0003.pdf");
  await page.locator("#ocrNote").fill("DNTT OCR hóa đơn 0003");
  await page.locator('#ocrSaveForm button[type="submit"]').click();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").dntts?.length === 1, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const ocrInvoice0003 = state.invoices.find(inv => inv.invoiceNumber === "0003");
  const ocrDntt = state.dntts.find(d => d.items?.some(item => item.invoiceNo === "0003"));
  assert.ok(ocrInvoice0003 && ocrDntt, "OCR new DNTT should create invoice and DNTT records");
  assert.equal(ocrDntt.items[0].invoiceId, ocrInvoice0003.id, "OCR DNTT line should link to created invoice");

  await page.locator('[data-tab="contracts"]').click();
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

  await page.locator('[data-add-appendix="HD-TEST"]').first().click();
  await page.locator('#appendixForm [name="number"]').fill("PL-02");
  await page.locator('#appendixForm [name="title"]').fill("Điều chỉnh có hiệu lực tương lai");
  await page.locator('#appendixForm [name="date"]').fill("2026-12-27");
  await page.locator('#appendixForm [name="effectiveDate"]').fill("2027-01-10");
  await page.locator('#appendixForm [name="valueAdjustment"]').fill("500000");
  await page.locator('#appendixForm [name="status"]').selectOption("DA_HIEU_LUC");
  await page.locator('#appendixForm button[type="submit"]').click();
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.contracts[0].appendices.length, 2, "future appendix should be preserved in history");
  assert.equal(state.contracts[0].totalValue, 10000000, "appendices must not overwrite original contract value");
  assert.match(await page.locator("#contractDetail").innerText(), /11\.000\.000/, "future-effective appendix must not change current contract value early");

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
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").dntts?.length === 2, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const dntt = state.dntts.find(d => d.items?.length === 2);
  assert.ok(dntt, "manual multi-line DNTT should be created");
  assert.equal(dntt.amount, 1000000, "DNTT total must equal sum of lines");
  assert.equal(dntt.items.length, 2, "DNTT should retain multiple detail lines");
  const invoice0001 = state.invoices.find(inv => inv.invoiceNumber === "0001");
  assert.ok(invoice0001, "legacy invoice 0001 should remain in invoice register");
  assert.equal(dntt.items[0].invoiceId, invoice0001.id, "DNTT detail should link to its contract invoice");

  const settlementDnttId = dntt.id;
  await page.locator("#btnOpenNewDntt").click();
  await page.locator("#dnttContractSelect").selectOption("HD-TEST");
  await page.locator('#dnttForm [name="requestType"]').selectOption("TAM_UNG");
  await page.locator('#dnttForm [name="dueDate"]').fill("2026-12-31");
  const advanceLine = page.locator("#dnttItems [data-dntt-item]").first();
  await advanceLine.locator("[data-item-description]").fill("Tạm ứng theo hợp đồng");
  await advanceLine.locator("[data-item-amount]").fill("2000000");
  await page.locator('#dnttForm [name="content"]').fill("Đề nghị tạm ứng đợt 1");
  await page.locator('#dnttForm button[type="submit"]').click();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").dntts?.length === 3, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const advanceDntt = state.dntts.find(d => d.requestType === "TAM_UNG");
  assert.ok(advanceDntt, "advance DNTT should be recorded as TAM_UNG");

  await page.locator('[data-tab="payments"]').click();
  await page.locator("#btnOpenNewPayment").click();
  await page.locator("#payContractSelect").selectOption("HD-TEST");
  await page.locator("#payDnttSelect").selectOption(settlementDnttId);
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
  assert.equal(state.dntts.find(d => d.id === settlementDnttId).status, "CHO_DUYET_CHI", "partial payment must not close DNTT");

  await page.locator("#btnOpenNewPayment").click();
  await page.locator("#payContractSelect").selectOption("HD-TEST");
  await page.locator("#payDnttSelect").selectOption(settlementDnttId);
  await page.locator("#payAmountInput").fill("600000");
  await page.locator('#paymentForm [name="payDate"]').fill("2026-12-28");
  await page.locator('#paymentForm [name="uncNo"]').fill("UNC-TEST-002");
  await page.locator('#paymentForm [name="url"]').fill("https://example.com/unc-002.pdf");
  await page.locator('#paymentForm button[type="submit"]').click();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").payments?.length === 2, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.dntts.find(d => d.id === settlementDnttId).status, "DA_THANH_TOAN", "DNTT should close only after fully paid");
  assert.equal(state.payments.reduce((sum, p) => sum + p.amount, 0), 1000000, "partial payments should total the settlement DNTT amount");

  await page.locator("#btnOpenNewPayment").click();
  await page.locator("#payContractSelect").selectOption("HD-TEST");
  await page.locator("#payDnttSelect").selectOption(advanceDntt.id);
  await page.locator("#payAmountInput").fill("1000000");
  await page.locator('#paymentForm [name="payDate"]').fill("2026-12-28");
  await page.locator('#paymentForm [name="uncNo"]').fill("UNC-TEST-003");
  await page.locator('#paymentForm [name="url"]').fill("https://example.com/unc-003.pdf");
  await page.locator('#paymentForm button[type="submit"]').click();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) || "{}").payments?.length === 3, key, { timeout: 5000 });
  state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.equal(state.dntts.find(d => d.id === advanceDntt.id).status, "CHO_DUYET_CHI", "partially paid advance DNTT should remain open");
  assert.equal(state.payments.reduce((sum, p) => sum + p.amount, 0), 2000000, "actual payments should retain advance and settlement transactions");

  await page.locator('[data-tab="contracts"]').click();
  const detailText = await page.locator("#contractDetail").innerText();
  assert.match(detailText, /Tạm ứng đã chi/, "contract detail should show advance paid separately");
  assert.match(detailText, /Thanh toán đã chi/, "contract detail should show settlement paid separately");
  assert.match(detailText, /ĐNTT còn chờ chi/, "contract detail should show pending DNTT balance");
  assert.match(detailText, /1\.300\.000/, "pending balance should include OCR DNTT and unpaid advance remainder");
  assert.match(detailText, /Còn lại chưa cam kết/, "contract detail should show uncommitted contract balance");
  assert.match(detailText, /7\.700\.000/, "uncommitted contract balance should subtract paid and pending commitments");

  await page.locator('[data-tab="finhub"]').click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#btnExportAllJson").click()
  ]);
  assert.ok(download.suggestedFilename().endsWith(".json"), "backup export should produce JSON");
  const backupPath = await download.path();
  const backup = JSON.parse(fs.readFileSync(backupPath, "utf8"));
  assert.equal(backup.schemaVersion, "finhub-ap-suite-v3", "backup schema should be version 3");
  assert.equal(backup.suppliers.length, 1, "backup must include suppliers");
  assert.equal(backup.invoices.length, 3, "backup must include invoices");
  await page.locator("#importJsonInput").setInputFiles(backupPath);
  await page.waitForFunction(k => {
    const restored = JSON.parse(localStorage.getItem(k) || "{}");
    return restored.suppliers?.length === 1 && restored.invoices?.length === 3 && restored.payments?.length === 3 && restored.dntts?.length === 3;
  }, key, { timeout: 5000 });

  assert.deepEqual(errors, [], "browser runtime should have no uncaught errors");
  console.log("PASS: legacy/OCR invoice register and OCR-created DNTT linking, duplicate invoice guard, effective-date appendices, multi-line DNTT, advance/settlement split, evidence-required manual/OCR payments, partial payment status, contract balance breakdown, JSON backup/restore.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
