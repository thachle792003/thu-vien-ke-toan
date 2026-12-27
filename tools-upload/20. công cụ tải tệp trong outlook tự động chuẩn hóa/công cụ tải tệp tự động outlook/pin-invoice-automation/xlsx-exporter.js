/**
 * xlsx-exporter.js
 * Tao tep Excel (.xlsx) chuan OpenXML voi cong thuc SUM tinh tong thue suat, khong phu thuoc thu vien ngoai.
 */
(function (global) {
  'use strict';

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZipStore(entries) {
    const encoder = new TextEncoder();
    const fileParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const dataBytes = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
      const crc = crc32(dataBytes);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      fileParts.push(localHeader, dataBytes);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalSize = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalSize);
    let pos = 0;
    for (const part of [...fileParts, ...centralParts, eocd]) {
      out.set(part, pos);
      pos += part.length;
    }
    return out;
  }

  function xmlEscape(str) {
    return String(str == null ? '' : str)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetter(idx) {
    let n = idx + 1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildWorksheetXml(title, headers, rows, numericCols = []) {
    const numSet = new Set(numericCols);
    const xmlRows = [];

    // Row 1: Title
    xmlRows.push(
      `<row r="1"><c r="A1" t="inlineStr" s="1"><is><t>${xmlEscape(title)}</t></is></c></row>`
    );

    // Row 2: Headers
    const headerCells = headers
      .map((h, cIdx) => `<c r="${colLetter(cIdx)}2" t="inlineStr" s="2"><is><t>${xmlEscape(h)}</t></is></c>`)
      .join('');
    xmlRows.push(`<row r="2">${headerCells}</row>`);

    // Data rows starting at row 3
    rows.forEach((row, rIdx) => {
      const rNum = rIdx + 3;
      const cells = row
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rNum}`;
          if (numSet.has(cIdx)) {
            const parsed = Number(val);
            const num = Number.isFinite(parsed) ? parsed : 0;
            return `<c r="${ref}" s="3"><v>${num}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr" s="6"><is><t>${xmlEscape(val)}</t></is></c>`;
        })
        .join('');
      xmlRows.push(`<row r="${rNum}">${cells}</row>`);
    });

    // Total Row with =SUM(...) formulas
    if (rows.length > 0) {
      const sumRowNum = rows.length + 3;
      const lastDataRow = rows.length + 2;
      const sumCells = headers
        .map((_, cIdx) => {
          const ref = `${colLetter(cIdx)}${sumRowNum}`;
          if (cIdx === 1) {
            return `<c r="${ref}" t="inlineStr" s="4"><is><t>TỔNG CỘNG</t></is></c>`;
          }
          if (numSet.has(cIdx)) {
            const col = colLetter(cIdx);
            return `<c r="${ref}" s="5"><f>SUM(${col}3:${col}${lastDataRow})</f></c>`;
          }
          return `<c r="${ref}" s="4"/>`;
        })
        .join('');
      xmlRows.push(`<row r="${sumRowNum}">${sumCells}</row>`);
    }

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetData>${xmlRows.join('')}</sheetData>
</worksheet>`;
  }

  function buildWorkbookBytes(validRows, warningRows, periodLabel = 'Tất cả kỳ', accountingRows = [], lineItemRows = [], vendorSummaryRows = null) {
    const headers = [
      'STT',
      'Tên công ty (NCC)',
      'Mã số thuế',
      'Ký hiệu',
      'Số hóa đơn',
      'Ngày hóa đơn',
      'Tiền hàng 0%',
      'Tiền hàng 5%',
      'Thuế 5%',
      'Tiền hàng 8%',
      'Thuế 8%',
      'Tiền hàng 10%',
      'Thuế 10%',
      'Tiền KCT',
      'Tiền trước thuế',
      'Tổng tiền thuế',
      'Tổng tiền hóa đơn',
      'Cảnh báo',
      'Trạng thái',
      'Tệp đã lưu'
    ];
    const numericCols = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

    const sheet1Xml = buildWorksheetXml(
      `BẢNG KÊ HÓA ĐƠN ĐẦU VÀO HỢP LỆ (${periodLabel})`,
      headers,
      validRows,
      numericCols
    );
    const sheet2Xml = buildWorksheetXml(
      `HÓA ĐƠN CẢNH BÁO GỬI TRỄ / CẦN KIỂM TRA (${periodLabel})`,
      headers,
      warningRows,
      numericCols
    );
    const accHeaders = [
      'STT',
      'Ngày hạch toán',
      'Ngày chứng từ',
      'Số hóa đơn',
      'Ký hiệu',
      'Tên NCC',
      'Mã số thuế',
      'Diễn giải',
      'TK Nợ (Chi phí)',
      'TK Có',
      'Tiền hàng',
      'Tiền thuế GTGT',
      'Tổng thanh toán',
      'Trạng thái'
    ];
    const sheet3Xml = buildWorksheetXml(
      `MẪU IMPORT PHẦN MỀM KẾ TOÁN (${periodLabel})`,
      accHeaders,
      accountingRows,
      [10, 11, 12]
    );
    const itemHeaders = ['STT', 'Số hóa đơn', 'Ngày HĐ', 'Tên NCC', 'Tên hàng hóa / Dịch vụ', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền', 'Thuế suất'];
    const sheet4Xml = buildWorksheetXml(
      `CHI TIẾT HÀNG HÓA DỊCH VỤ (${periodLabel})`,
      itemHeaders,
      lineItemRows,
      [6, 7, 8]
    );
    let summaryRows = Array.isArray(vendorSummaryRows) ? vendorSummaryRows : null;
    if (!summaryRows) {
      const vMap = new Map();
      (validRows || []).forEach((r) => {
        const name = String(r[1] || 'Nhà cung cấp').trim();
        const mst = String(r[2] || '').trim();
        const key = mst ? `mst:${mst.replace(/[^0-9]/g, '')}` : `name:${name.toLowerCase()}`;
        if (!vMap.has(key)) {
          const savedPath = String(r[19] || '').trim();
          const folderParts = savedPath ? savedPath.split('/').slice(0, 2).join('/') : '';
          vMap.set(key, {
            name, mst, count: 0,
            h0: 0, h5: 0, t5: 0, h8: 0, t8: 0, h10: 0, t10: 0, kct: 0,
            preTax: 0, tax: 0, total: 0, invDetails: [], folder: folderParts
          });
        }
        const entry = vMap.get(key);
        if (name && (!entry.name || entry.name === 'Nhà cung cấp')) entry.name = name;
        if (!entry.folder && r[19]) {
          entry.folder = String(r[19]).split('/').slice(0, 2).join('/');
        }
        entry.count += 1;
        entry.h0 += Number(r[6] || 0);
        entry.h5 += Number(r[7] || 0);
        entry.t5 += Number(r[8] || 0);
        entry.h8 += Number(r[9] || 0);
        entry.t8 += Number(r[10] || 0);
        entry.h10 += Number(r[11] || 0);
        entry.t10 += Number(r[12] || 0);
        entry.kct += Number(r[13] || 0);
        entry.preTax += Number(r[14] || 0);
        entry.tax += Number(r[15] || 0);
        entry.total += Number(r[16] || 0);
        const detail = r[4] ? (r[5] ? `${r[4]} (${r[5]})` : String(r[4])) : '';
        if (detail && !entry.invDetails.includes(detail)) entry.invDetails.push(detail);
      });
      summaryRows = Array.from(vMap.values())
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
        .map((v, i) => [
          i + 1, v.name, v.mst, v.count,
          v.h0, v.h5, v.t5, v.h8, v.t8, v.h10, v.t10, v.kct,
          v.preTax, v.tax, v.total, v.invDetails.join(', '), v.folder
        ]);
    }
    const summaryHeaders = [
      'STT', 'Tên công ty (NCC)', 'Mã số thuế', 'Số lượng HĐ',
      'Tiền hàng 0%', 'Tiền hàng 5%', 'Thuế 5%', 'Tiền hàng 8%', 'Thuế 8%', 'Tiền hàng 10%', 'Thuế 10%', 'Tiền KCT',
      'Tiền trước thuế', 'Tổng tiền thuế', 'Tổng tiền hóa đơn', 'Chi tiết số & ngày HĐ', 'Thư mục lưu file'
    ];
    const sheet5Xml = buildWorksheetXml(
      `TỔNG HỢP THEO NHÀ CUNG CẤP (${periodLabel}) — ${summaryRows.length} NCC / ${(validRows || []).length} HÓA ĐƠN`,
      summaryHeaders,
      summaryRows,
      [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
    );

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F3D5E"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F3D5E"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
  <dxfs count="0"/>
  <tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>
</styleSheet>`;

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet5.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/></bookViews>
  <sheets>
    <sheet name="BangKe_HopLe" sheetId="1" r:id="rId1"/>
    <sheet name="CanhBao_CanKiemTra" sheetId="2" r:id="rId2"/>
    <sheet name="Mau_Import_KeToan" sheetId="3" r:id="rId3"/>
    <sheet name="ChiTiet_HangHoa" sheetId="4" r:id="rId4"/>
    <sheet name="TongHop_Theo_NCC" sheetId="5" r:id="rId5"/>
  </sheets>
</workbook>`;

    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet5.xml"/>
  <Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    return buildZipStore([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: relsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: wbRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
      { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
      { name: 'xl/worksheets/sheet3.xml', content: sheet3Xml },
      { name: 'xl/worksheets/sheet4.xml', content: sheet4Xml },
      { name: 'xl/worksheets/sheet5.xml', content: sheet5Xml }
    ]);
  }

  const api = { buildWorkbookBytes, buildZipStore };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.PinXlsxExporter = api;
})(typeof window !== 'undefined' ? window : globalThis);
