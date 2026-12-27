# FinHub v1.2.1 — Tool input templates and test audit

Date: 2026-12-27  
Scope: 13 tools currently listed in `tools.json`.

## Test status and limits

- Static JavaScript syntax scan: **PASS — 13/13 tools, 37 inline scripts parsed**.
- Download-resource path check: **PASS — 12/12 resource links added in this change resolve to files already present in the repository**.
- Headless Chromium page-load smoke test: **PASS — 13/13 tools returned HTTP 200, rendered a non-empty page, and produced no uncaught page errors**.
- POS built-in logic Self-Test: **PASS** in browser; check-number reconciliation, duplicate-column removal, 5 added Closed Checks fields and fill-down assertions passed.
- Beetract sample template generation: **PASS** in browser; download event completed and file size exceeded 1 KB.
- Sample-resource HTTP checks: **PASS — all 12 links returned successful responses**.
- Full source-data import, processing, and exported-workbook reconciliation for every tool: **NOT RUN**. A page-load smoke test is not a full functional acceptance test.
- No accounting calculations, mappings, formulas, or source data were intentionally changed.

## Tool-by-tool input assessment

| Tool | Input contract found in source | Template decision | Test status |
|---|---|---|---|
| SMART QUERY | Multi-file Excel/CSV/TXT/JSON/XML import; dynamic column names and query workflow. | No fixed workbook template; a generic template would misrepresent its flexible import behavior. | Static JS syntax PASS; runtime import/export not run. |
| AI FILE PREPROCESSOR | TXT/MD/CSV/JSON/XML/HTML/PDF/DOCX/XLSX/PPTX and image inputs. | No fixed input template. | Static JS syntax PASS; sample document processing not run. |
| ONE FOR ALL | Multi-file XLSX/XLS/XLSM/XLSB/CSV/TXT/ODS input; workflows depend on selected reconciliation/tax task. | No single template; the relevant source report/export format depends on the workflow. | Static JS syntax PASS; reconciliation/tax workflows not run. |
| SMART AUDIT | General file ingestion for spreadsheets, PDF/images, OCR and module-specific data; includes an integrated 12-sheet Cost F&B template and other sample skills. | Existing integrated templates retained; no single global template. | Static JS syntax PASS; OCR and module workflows not run. |
| PIN FINANCIAL INTELLIGENCE | XLSX/XLSM/CSV/TSV/JSON/PDF; auto-detects statement/report layouts including Smile formats. | No universal blank template; use actual four financial statements or supported accounting exports. Sample statement PDFs already exist under `resources/financial-intelligence/`. | Static JS syntax PASS; analysis and built-in test fixtures not executed in browser. |
| LẬP TỜ KHAI THUẾ TNCN | Multiple monthly payroll workbooks; separate MST file; dependent-person schedule; configurable tax form templates. | Existing dependent-person template and default tax-form templates retained. Payroll input is mapped dynamically, so no single mandatory payroll workbook layout. | Static JS syntax PASS; payroll/tax calculation not run. |
| TỔNG HỢP TỜ KHAI GTGT & TNCN | XML declaration files only, multiple files supported. | No fillable Excel template; XML must be exported/downloaded from the tax system. | Static JS syntax PASS; XML parsing not run. |
| OPERA VAT CONTROL | Four inputs: 5-sheet OPERA VAT CONTROL workbook, FolioTax, 46-column Journal, and invoice register. | Added download links for the existing workbook and three sample source files. They are reference/sample-period files, not empty files for official data entry. | Static JS syntax PASS; 4 resource paths verified; workbook validation/export not run. |
| POS 3-WAY RECONCILIATION | Three POS exports: Transaction detail by Menu Item, Transaction detail by Payment Type, Closed Checks by Tender Type. File 1 supplies the output layout; Check Number is a key field. | Added download links to the three existing sample reports. They are reference exports, not blank forms; actual data must be re-exported from POS for the target period. | Static JS syntax PASS; 3 resource paths verified; built-in Self-Test and workbook merge not run. |
| FO CASH FLOW FORECAST | PMS booking exports plus Smile BO GL Detail or MISA journal exports; plan/actual input has separate parsers. | Existing “Tải file mẫu Chi” template already exists. PMS/accounting reports must come from their source systems. | Static JS syntax PASS; existing template function not run in browser; imports not run. |
| HOTEL COST & SALES AUTOMATION | Five required inputs: Transaction Detail POS, Sales Mix, Cost Report, Cost Food, Cost Beverage; MenuItems and Smile item reference are optional. | Added links for the three existing Cost Report/Food/Beverage workbooks and Sales Mix/MenuItems references. Transaction Detail is a POS export, not a manually fillable form. | Static JS syntax PASS; 5 resource paths verified; full mapping/cost processing not run. |
| BEETRACT INVENTORY CONVERTER | One XLSX export from Beetract; tool preserves source workbook structure and images. | Added “Tải mẫu Excel để điền”: generated workbook with the same 18 headers as the built-in demo, plus a guide sheet. Official inventory work should still start from a Beetract export. | Static JS syntax PASS; generated-template code parsed; actual XLSX download/open/import not browser-tested. |
| TẠO PHIẾU LƯƠNG | Flexible payroll workbook with auto-detected headers/key columns; Word/PDF payslip template selected separately. | Existing built-in Word templates retained. Payroll Excel input is intentionally flexible, not a fixed template. | Static JS syntax PASS; payroll mapping and document generation not run. |

## New UI changes in this branch

1. OPERA VAT CONTROL: links to the 5-sheet workbook sample, FolioTax, Journal, and invoice register sample.
2. POS 3-WAY RECONCILIATION: links to all three reference POS reports.
3. HOTEL COST & SALES: links to Cost Report, Cost Food, Cost Beverage, Sales Mix, and MenuItems reference files.
4. BEETRACT INVENTORY CONVERTER: creates and downloads an Excel input template with 18 expected headers and a guide sheet.
5. CI validator: additionally parses inline JavaScript for every catalogued tool and checks that relative `../../resources/` links resolve.
6. FinHub tool rows: version labels are aligned to the right; added vertical breathing room and separators.
7. Guide filters: normalized SMART QUERY and ONE FOR ALL to the same `Đối chiếu dữ liệu` group so only one filter appears.
8. Initial tool count: displays a neutral loading dash instead of `0` until the tool catalog is loaded; blank version metadata is hidden rather than replaced with `Chưa khai báo`.
9. Footer release label synchronized to FinHub v1.2.1.

## Important data-handling note

The linked OPERA/POS/Hotel files are existing repository resources. They may contain period-specific operational data; treat them as examples only, inspect and anonymize where required, and do not use sample-period figures for official reporting. FinHub is hosted as a public GitHub Pages site, so files committed to the repository are publicly retrievable.

## Acceptance criteria still outstanding

- Open each tool in a real browser.
- Download each template/sample and confirm the file opens in Excel.
- Import representative source files and verify expected sheet/header detection.
- Run each tool's main processing action and inspect the generated output.
- Verify error handling for missing files, wrong file types, empty sheets, and malformed workbooks.
- For OPERA, POS, and Hotel Cost, confirm output formulas/styles and compare totals to the source reports before using operationally.
