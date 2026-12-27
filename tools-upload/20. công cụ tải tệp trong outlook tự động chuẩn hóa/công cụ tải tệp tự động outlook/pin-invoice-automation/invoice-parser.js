/**
 * invoice-parser.js
 * Trich xuat thong tin hoa don tu XML (uu tien), PDF (pure JS + DecompressionStream) va ZIP.
 * Ho tro tinh SHA-256 cho kiem tra trung tep.
 */
(function (global) {
  'use strict';

  function parseNumber(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (!val) return 0;
    const cleaned = String(val)
      .replace(/[^\d.,-]/g, '')
      .replace(/,(?=\d{3}(\D|$))/g, '')
      .replace(/\.(?=\d{3}(\D|$))/g, '');
    const num = parseFloat(cleaned.replace(',', '.'));
    return Number.isFinite(num) ? num : 0;
  }

  function normalizeDate(raw) {
    if (!raw) return '';
    const s = String(raw).trim();
    // YYYY-MM-DD
    let m = s.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }
    // DD/MM/YYYY or DD-MM-YYYY
    m = s.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (m) {
      return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    // Ngay DD thang MM nam YYYY
    m = s.match(/(\d{1,2})\s+th[aá]ng\s+(\d{1,2})\s+n[aă]m\s+(\d{4})/i);
    if (m) {
      return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    return '';
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;|&#39;/gi, "'")
      .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

  function getXmlTagValue(xmlStr, tagNames) {
    for (const tag of tagNames) {
      const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
      const match = xmlStr.match(regex);
      if (match && match[1]) {
        const inner = match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
        return decodeXmlEntities(inner).trim();
      }
    }
    return '';
  }

  function extractLineItemsFromXml(xmlText) {
    const items = [];
    const itemMatches = [...String(xmlText || '').matchAll(/<HHDVu>([\s\S]*?)<\/HHDVu>/gi)];
    itemMatches.forEach((m, idx) => {
      const block = m[1];
      const tenHang = getXmlTagValue(block, ['THHDVu', 'TenHang', 'Name']);
      if (!tenHang) return;
      const donViTinh = getXmlTagValue(block, ['DVTinh', 'Unit']);
      const soLuong = parseNumber(getXmlTagValue(block, ['SLuong', 'Quantity']));
      const donGia = parseNumber(getXmlTagValue(block, ['DGia', 'UnitPrice']));
      const thanhTien = parseNumber(getXmlTagValue(block, ['ThTien', 'Amount']));
      const thueSuat = getXmlTagValue(block, ['TSuat', 'VatRate']);
      items.push({
        stt: Number(getXmlTagValue(block, ['STT'])) || idx + 1,
        tenHang: tenHang.trim(),
        donViTinh: donViTinh.trim(),
        soLuong,
        donGia,
        thanhTien,
        thueSuat: thueSuat.trim()
      });
    });
    return items;
  }

  function extractTaxBreakdownFromXml(xmlText, tienTruocThue, tienThue) {
    const breakdown = {
      tienHang0: 0,
      tienHang5: 0,
      tienThue5: 0,
      tienHang8: 0,
      tienThue8: 0,
      tienHang10: 0,
      tienThue10: 0,
      tienKCT: 0
    };

    const ltSuatMatches = [...xmlText.matchAll(/<LTSuat>([\s\S]*?)<\/LTSuat>/gi)];
    if (ltSuatMatches.length > 0) {
      for (const m of ltSuatMatches) {
        const block = m[1];
        const tSuat = getXmlTagValue(block, ['TSuat']).toUpperCase();
        const thTien = parseNumber(getXmlTagValue(block, ['ThTien']));
        const tThue = parseNumber(getXmlTagValue(block, ['TThue']));
        if (tSuat.includes('10')) {
          breakdown.tienHang10 += thTien;
          breakdown.tienThue10 += tThue;
        } else if (tSuat.includes('8')) {
          breakdown.tienHang8 += thTien;
          breakdown.tienThue8 += tThue;
        } else if (tSuat.includes('5')) {
          breakdown.tienHang5 += thTien;
          breakdown.tienThue5 += tThue;
        } else if (tSuat.includes('0')) {
          breakdown.tienHang0 += thTien;
        } else if (tSuat.includes('KCT') || tSuat.includes('KKKNT')) {
          breakdown.tienKCT += thTien;
        }
      }
      return breakdown;
    }

    // Fallback tu danh sach hang hoa DSHHDVu
    const itemMatches = [...xmlText.matchAll(/<HHDVu>([\s\S]*?)<\/HHDVu>/gi)];
    if (itemMatches.length > 0) {
      let matchedAny = false;
      for (const m of itemMatches) {
        const block = m[1];
        const tSuat = getXmlTagValue(block, ['TSuat']).toUpperCase();
        const thTien = parseNumber(getXmlTagValue(block, ['ThTien']));
        if (!tSuat || !thTien) continue;
        matchedAny = true;
        if (tSuat.includes('10')) {
          breakdown.tienHang10 += thTien;
          breakdown.tienThue10 += Math.round(thTien * 0.1);
        } else if (tSuat.includes('8')) {
          breakdown.tienHang8 += thTien;
          breakdown.tienThue8 += Math.round(thTien * 0.08);
        } else if (tSuat.includes('5')) {
          breakdown.tienHang5 += thTien;
          breakdown.tienThue5 += Math.round(thTien * 0.05);
        } else if (tSuat.includes('0')) {
          breakdown.tienHang0 += thTien;
        } else if (tSuat.includes('KCT')) {
          breakdown.tienKCT += thTien;
        }
      }
      if (matchedAny) return breakdown;
    }

    // Fallback suy luan tu ty le tienThue / tienTruocThue
    if (tienTruocThue > 0) {
      const ratio = tienThue / tienTruocThue;
      if (Math.abs(ratio - 0.1) < 0.01) {
        breakdown.tienHang10 = tienTruocThue;
        breakdown.tienThue10 = tienThue;
      } else if (Math.abs(ratio - 0.08) < 0.01) {
        breakdown.tienHang8 = tienTruocThue;
        breakdown.tienThue8 = tienThue;
      } else if (Math.abs(ratio - 0.05) < 0.01) {
        breakdown.tienHang5 = tienTruocThue;
        breakdown.tienThue5 = tienThue;
      } else if (tienThue === 0) {
        breakdown.tienHang0 = tienTruocThue;
      }
    }
    return breakdown;
  }

  function extractXmlSignatureInfo(xmlText) {
    const hasSignature = /<Signature[\s>]/i.test(xmlText) && /<SignatureValue>/i.test(xmlText);
    const signingTime = getXmlTagValue(xmlText, ['SigningTime', 'signingTime']);
    const subjectName = getXmlTagValue(xmlText, ['X509SubjectName']);
    let signerName = '';
    if (subjectName) {
      const cnMatch = subjectName.match(/CN=([^,]+)/i);
      signerName = cnMatch ? cnMatch[1].trim() : subjectName.slice(0, 80);
    }
    return {
      hasSignature,
      signerName,
      signingTime: signingTime ? normalizeDate(signingTime) : ''
    };
  }

  function parseXmlInvoice(xmlText) {
    const text = String(xmlText || '');
    if (!text.includes('<')) {
      return { ok: false, error: 'Nội dung không phải XML hợp lệ.' };
    }

    let mstNcc = '';
    let tenNcc = '';
    let khMau = '';
    let kyHieu = '';
    let soHoaDon = '';
    let ngayHoaDon = '';
    let tienTruocThue = 0;
    let tienThue = 0;
    let tongThanhToan = 0;
    let loaiHoaDon = 'Gốc';
    let relatedInvoiceNumber = '';
    let relatedInvoiceSymbol = '';

    // Tach rieng khoi NBan / Seller de tranh nham voi MST NMua
    const nBanBlockMatch = text.match(/<(?:NBan|Seller|TTCQT)>([\s\S]*?)<\/(?:NBan|Seller|TTCQT)>/i);
    const nMuaBlockMatch = text.match(/<(?:NMua|Buyer)>([\s\S]*?)<\/(?:NMua|Buyer)>/i);
    const nMuaBlock = nMuaBlockMatch ? nMuaBlockMatch[1] : '';
    const textWithoutBuyer = nMuaBlockMatch ? text.replace(nMuaBlockMatch[0], '') : text;
    const nBanBlock = nBanBlockMatch ? nBanBlockMatch[1] : textWithoutBuyer;

    mstNcc = getXmlTagValue(nBanBlock, ['MST', 'ComTaxCode', 'SellerTaxCode', 'TaxCode']);
    tenNcc = getXmlTagValue(nBanBlock, ['Ten', 'ComName', 'TenDVBan', 'SellerLegalName', 'SellerName', 'Name']);
    const buyerMst = nMuaBlock ? getXmlTagValue(nMuaBlock, ['MST', 'TaxCode', 'BuyerTaxCode']) : '';
    const buyerTen = nMuaBlock ? getXmlTagValue(nMuaBlock, ['Ten', 'BuyerName', 'Name']) : '';

    khMau = getXmlTagValue(text, ['KHMSHDon', 'MauSo']);
    const kHHDon = getXmlTagValue(text, ['KHHDon', 'KyHieu', 'Serial']);
    kyHieu = khMau && kHHDon && !kHHDon.startsWith(khMau) ? `${khMau}${kHHDon}` : kHHDon;

    soHoaDon = getXmlTagValue(text, ['SHDon', 'SoHD', 'InvoiceNumber']);
    ngayHoaDon = normalizeDate(getXmlTagValue(text, ['NLap', 'NgayLap', 'InvoiceDate']));

    tienTruocThue = parseNumber(getXmlTagValue(text, ['TgTCThue', 'TotalAmountWithoutVAT']));
    tienThue = parseNumber(getXmlTagValue(text, ['TgTThue', 'VATAmount']));
    tongThanhToan = parseNumber(getXmlTagValue(text, ['TgTTTBSo', 'TotalAmount']));

    // Xac dinh loai hoa don theo TT78 (TTHDLQuan -> TCHDon: 1=Thay the, 2=Dieu chinh)
    const tchDon = getXmlTagValue(text, ['TCHDon']);
    const ghiChu = getXmlTagValue(text, ['GChu', 'GhiChu']);
    relatedInvoiceNumber = getXmlTagValue(text, ['SHDCLQuan']);
    relatedInvoiceSymbol = getXmlTagValue(text, ['KHHDCLQuan']);

    if (tchDon === '1' || /thay\s*th[eế]/i.test(ghiChu)) {
      loaiHoaDon = 'Thay thế';
    } else if (tchDon === '2' || /[đd]i[eề]u\s*ch[iỉ]nh/i.test(ghiChu)) {
      loaiHoaDon = 'Điều chỉnh';
    }

    return {
      ok: true,
      sourceFormat: 'xml',
      needsOcr: false,
      signatureInfo: extractXmlSignatureInfo(text),
      fields: {
        mstNcc: mstNcc.trim(),
        tenNcc: tenNcc.trim(),
        buyerMst: buyerMst.trim(),
        buyerTen: buyerTen.trim(),
        kyHieu: kyHieu.trim().toUpperCase(),
        soHoaDon: soHoaDon.trim(),
        ngayHoaDon,
        tienTruocThue,
        tienThue,
        tongThanhToan,
        loaiHoaDon,
        relatedInvoiceNumber: relatedInvoiceNumber.trim(),
        relatedInvoiceSymbol: relatedInvoiceSymbol.trim().toUpperCase(),
        taxBreakdown: extractTaxBreakdownFromXml(text, tienTruocThue, tienThue),
        lineItems: extractLineItemsFromXml(text)
      }
    };
  }

  async function inflateDeflate(uint8Bytes, format = 'deflate') {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Trình duyệt không hỗ trợ DecompressionStream.');
    }
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    const readPromise = new Response(ds.readable).arrayBuffer();
    await Promise.all([
      writer.write(uint8Bytes).catch(() => {}),
      writer.close().catch(() => {})
    ]);
    const buf = await readPromise;
    return new Uint8Array(buf);
  }

  function fixUtf8Mojibake(str) {
    if (!str || !/[\u0080-\u00ff]/.test(str)) return str;
    try {
      const bytes = new Uint8Array(str.length);
      for (let i = 0; i < str.length; i += 1) {
        const c = str.charCodeAt(i);
        if (c > 255) return str;
        bytes[i] = c;
      }
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (_) {
      return str;
    }
  }

  function decodePdfString(raw) {
    const unescaped = raw
      .replace(/\\([0-7]{1,3})/g, (_, oct) => {
        const code = parseInt(oct, 8);
        return code >= 32 ? String.fromCharCode(code) : ' ';
      })
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\');
    return fixUtf8Mojibake(unescaped);
  }

  function hexToUnicodeString(hex) {
    const clean = String(hex || '').replace(/\s+/g, '');
    if (clean.length < 2) return '';
    if (clean.length % 4 === 0) {
      let out = '';
      for (let i = 0; i + 3 < clean.length; i += 4) {
        const code = parseInt(clean.slice(i, i + 4), 16);
        if (code >= 32) out += String.fromCharCode(code);
      }
      return out;
    }
    let out = '';
    for (let i = 0; i + 1 < clean.length; i += 2) {
      const code = parseInt(clean.slice(i, i + 2), 16);
      if (code >= 32) out += String.fromCharCode(code);
    }
    return out;
  }

  function parseToUnicodeCmap(streamText, cmap) {
    // Parse beginbfchar ... endbfchar
    const bfcharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
    let m;
    while ((m = bfcharRegex.exec(streamText)) !== null) {
      const pairRx = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let pm;
      while ((pm = pairRx.exec(m[1])) !== null) {
        const src = pm[1].toUpperCase();
        const dst = hexToUnicodeString(pm[2]);
        if (src && dst) cmap.set(src, dst);
      }
    }
    // Parse beginbfrange ... endbfrange
    const bfrangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = bfrangeRegex.exec(streamText)) !== null) {
      const lines = m[1].split(/\r?\n/);
      for (const line of lines) {
        const rm = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
        const arrRm = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]+)\]/);
        if (arrRm) {
          const start = parseInt(arrRm[1], 16);
          const padLen = arrRm[1].length;
          const dstHexes = [...arrRm[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
          dstHexes.forEach((dh, idx) => {
            const key = (start + idx).toString(16).toUpperCase().padStart(padLen, '0');
            const dst = hexToUnicodeString(dh);
            if (dst) cmap.set(key, dst);
          });
          continue;
        }
        if (rm) {
          const start = parseInt(rm[1], 16);
          const end = parseInt(rm[2], 16);
          let dstStart = parseInt(rm[3], 16);
          const padLen = rm[1].length;
          if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start && end - start <= 512) {
            for (let code = start; code <= end; code += 1) {
              const key = code.toString(16).toUpperCase().padStart(padLen, '0');
              if (dstStart >= 32) cmap.set(key, String.fromCharCode(dstStart));
              dstStart += 1;
            }
          }
        }
      }
    }
  }

  function decodePdfHexString(hex, cmap) {
    const clean = hex.replace(/\s+/g, '').toUpperCase();
    if (clean.length < 2) return '';
    if (cmap && cmap.size > 0) {
      // Try 4-hex-digit CID lookup first, then 2-hex-digit
      if (clean.length % 4 === 0) {
        let mapped = '';
        let hits = 0;
        for (let i = 0; i + 3 < clean.length; i += 4) {
          const k = clean.slice(i, i + 4);
          if (cmap.has(k)) { mapped += cmap.get(k); hits += 1; }
        }
        if (hits > 0 && hits * 4 >= clean.length * 0.4) return mapped;
      }
      if (clean.length % 2 === 0) {
        let mapped = '';
        let hits = 0;
        for (let i = 0; i + 1 < clean.length; i += 2) {
          const k = clean.slice(i, i + 2);
          if (cmap.has(k)) { mapped += cmap.get(k); hits += 1; }
        }
        if (hits > 0 && hits * 2 >= clean.length * 0.4) return mapped;
      }
    }
    let isUtf16 = clean.startsWith('FEFF') || clean.startsWith('00');
    if (!isUtf16 && clean.length >= 4 && clean.length % 4 === 0) {
      let vnHighCount = 0;
      const pairs = clean.length / 4;
      for (let i = 0; i < clean.length; i += 4) {
        const hi = clean.slice(i, i + 2);
        if (hi === '00' || hi === '01' || hi === '1E' || hi === '03') vnHighCount += 1;
      }
      if (vnHighCount >= Math.ceil(pairs * 0.5)) isUtf16 = true;
    }
    if (isUtf16 && clean.length % 4 === 0) {
      let out = '';
      const start = clean.startsWith('FEFF') ? 4 : 0;
      for (let i = start; i + 3 < clean.length; i += 4) {
        const code = parseInt(clean.slice(i, i + 4), 16);
        if (code >= 32) out += String.fromCharCode(code);
      }
      return out;
    }
    let out = '';
    for (let i = 0; i + 1 < clean.length; i += 2) {
      const code = parseInt(clean.slice(i, i + 2), 16);
      if (code >= 32) out += String.fromCharCode(code);
    }
    return out;
  }

  function extractTextOperators(streamText, cmap) {
    const lines = [];
    let currentLine = [];
    const tokenRegex = /<([0-9A-Fa-f\s]+)>\s*Tj|\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[([\s\S]*?)\]\s*TJ|\b(T\*|Td|TD|Tm|ET)\b/g;
    let m;
    while ((m = tokenRegex.exec(streamText)) !== null) {
      if (m[1] !== undefined) {
        const decoded = decodePdfHexString(m[1], cmap);
        if (decoded) currentLine.push(decoded);
      } else if (m[2] !== undefined) {
        const decoded = decodePdfString(m[2]);
        if (decoded) currentLine.push(decoded);
      } else if (m[3] !== undefined) {
        const inner = m[3];
        const strParts = [];
        const partRegex = /<([0-9A-Fa-f\s]+)>|\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
        let pm;
        while ((pm = partRegex.exec(inner)) !== null) {
          if (pm[1] !== undefined) {
            const decodedHex = decodePdfHexString(pm[1], cmap);
            if (decodedHex) strParts.push(decodedHex);
          } else if (pm[2] !== undefined) {
            strParts.push(decodePdfString(pm[2]));
          }
        }
        if (strParts.length > 0) currentLine.push(strParts.join(''));
      } else if (m[4] !== undefined) {
        if (currentLine.length > 0) {
          lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
          currentLine = [];
        }
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
    }
    return lines.filter(Boolean).join('\n');
  }

  async function extractPdfText(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const latinText = new TextDecoder('latin1').decode(bytes);
    const streamRegex = /<<([\s\S]*?)>>\s*stream(?:\r\n|\n|\r)([\s\S]*?)endstream/g;
    const decodedStreams = [];
    const cmap = new Map();
    let match;

    while ((match = streamRegex.exec(latinText)) !== null) {
      const dict = match[1];
      const startIdx = match.index + match[0].indexOf(match[2]);
      const rawLen = match[2].replace(/\r?\n$/, '').length;
      const streamBytes = bytes.slice(startIdx, startIdx + rawLen);

      let decodedStream = '';
      if (/\/FlateDecode/i.test(dict)) {
        try {
          const inflated = await inflateDeflate(streamBytes, 'deflate');
          decodedStream = new TextDecoder('latin1').decode(inflated);
        } catch (_) {
          continue;
        }
      } else {
        decodedStream = new TextDecoder('latin1').decode(streamBytes);
      }

      if (decodedStream.includes('beginbfchar') || decodedStream.includes('beginbfrange')) {
        parseToUnicodeCmap(decodedStream, cmap);
      }
      if (decodedStream.includes('Tj') || decodedStream.includes('TJ')) {
        decodedStreams.push(decodedStream);
      }
    }

    const collectedTexts = [];
    for (const ds of decodedStreams) {
      const text = extractTextOperators(ds, cmap);
      if (text.trim()) collectedTexts.push(text);
    }

    return collectedTexts.join('\n').trim();
  }

  function parseInvoiceFieldsFromText(text) {
    const clean = String(text || '');
    const flat = clean.replace(/\s+/g, ' ');
    const mstMatch = clean.match(/(?:MST|M[aã]\s*s[oố]\s*thu[eế])(?:\s*\([^)]+\))?[:\s]*([0-9]{10}(?:-[0-9]{3})?)/i)
      || flat.match(/(?:MST|M[aã]\s*s[oố]\s*thu[eế])(?:\s*\([^)]+\))?[:\s]*([0-9]{10}(?:-[0-9]{3})?)/i);
    let tenNcc = '';
    const E_INVOICE_PROVIDER_RE = /(?:misa|meinvoice|vnpt|viettel|bkav|softdreams|th[aá]i\s*s[oơ]n|thai\s*son|ph[aá]t\s*tri[eể]n\s*c[oô]ng\s*ngh[eệ]|e-?invoice|wininvoice|easyinvoice|minvoice|m-?invoice|icorp|hilo|cyberbill|efy|matbao|m[aắ]t\s*b[aã]o|newca|vin-?hoadon|s-?invoice|mobifone|cyberlotus)/i;
    const sellerSectionRaw = clean.split(/(?:[ĐD][oơ]n\s*v[iị]\s*mua|Ng[uư][oờ]i\s*mua|\(Buyer\)|H[oọ]\s*t[eê]n\s*ng[uư][oờ]i\s*mua)/i)[0] || clean;
    const sellerSection = sellerSectionRaw
      .split('\n')
      .filter((ln) => !/(?:gi[aả]i\s*ph[aá]p\s*h[oó]a\s*[đd][oơ]n|cung\s*c[aấ]p\s*b[oở]i|kh[oở]i\s*t[aạ]o\s*t[uừ]\s*ph[aầ]n\s*m[eề]m|ph[aầ]n\s*m[eề]m\s*h[oó]a\s*[đd][oơ]n)/i.test(ln))
      .join('\n');
    const vendorLabelMatch = sellerSection.match(/(?:[ĐD][oơ]n\s*v[iị]\s*b[aá]n\s*h[aà]ng|[ĐD][oơ]n\s*v[iị]\s*b[aá]n|Ng[uư][oờ]i\s*b[aá]n)(?:\s*\([^)]+\))?[ \t]*:[ \t]*([^\n\r]{4,120})/i);
    if (vendorLabelMatch && vendorLabelMatch[1] && !/^\s*\(Seller\)\s*$/i.test(vendorLabelMatch[1])) {
      const candLabel = vendorLabelMatch[1].trim();
      if (!E_INVOICE_PROVIDER_RE.test(candLabel) && !/^(?:MST|M[aã]\s*s[oố]\s*thu[eế]|[ĐD][iị]a\s*ch[iỉ]|S[oố]\s*t[aà]i\s*kho[aả]n)/i.test(candLabel)) {
        tenNcc = candLabel;
      }
    }
    if (!tenNcc) {
      const companyMatches = [...sellerSection.matchAll(/(?:^|\n)\s*((?:C[OÔ]NG\s*TY|CHI\s*NH[AÁ]NH|DOANH\s*NGHI[EỆ]P|H[OỘ]\s*KINH\s*DOANH)\s+[^\n\r]{3,110})/gi)];
      for (const cm of companyMatches) {
        const cand = (cm[1] || '').trim();
        if (cand && !E_INVOICE_PROVIDER_RE.test(cand)) {
          tenNcc = cand;
          break;
        }
      }
    }
    if (!tenNcc) {
      const flatCoMatches = [...flat.matchAll(/((?:C[OÔ]NG\s*TY|CHI\s*NH[AÁ]NH|DOANH\s*NGHI[EỆ]P)\s+(?:TNHH|C[OỔ]\s*PH[AẦ]N|CP|T[UƯ]\s*NH[AÂ]N)[^\n\r,;]{3,90})/gi)];
      for (const fm of flatCoMatches) {
        const cand = (fm[1] || '').trim();
        if (cand && !E_INVOICE_PROVIDER_RE.test(cand)) {
          tenNcc = cand;
          break;
        }
      }
    }
    const symbolMatch = clean.match(/(?:K[yý]\s*hi[eệ]u)(?:\s*\([^)]+\))?[:\s]*([A-Z0-9]{4,12})/i)
      || flat.match(/(?:K[yý]\s*hi[eệ]u)(?:\s*\([^)]+\))?[:\s]*([A-Z0-9]{4,12})/i);
    const numberRegex = /(?:S[oố]\s*(?:h[oó]a\s*[đd][oơ]n|H[ĐD])(?:\s*\([^)]+\))?|S[oố]\s*\(No\.?\)|(?:^|\n)\s*S[oố]\s*(?!l[uư][oợ]ng|t[aà]i\s*kho[aả]n|TK|[ĐD]T|[đd]i[eệ]n\s*tho[aạ]i|fax|CMND|CCCD))[:\s]*([0-9]{1,10})/i;
    const numberMatch = clean.match(numberRegex) || flat.match(/(?:S[oố]\s*(?:h[oó]a\s*[đd][oơ]n|H[ĐD])(?:\s*\([^)]+\))?|S[oố]\s*\(No\.?\))[:\s]*([0-9]{1,10})/i);
    const dateRegex = /(?:Ng[aà]y\s*(?:l[aậ]p|h[oó]a\s*[đd][oơ]n)?(?:\s*\(Date\))?[:\s]*([0-9]{1,4}[-/][0-9]{1,2}[-/][0-9]{1,4})|Ng[aà]y\s+([0-9]{1,2}\s+th[aá]ng\s+[0-9]{1,2}\s+n[aă]m\s+[0-9]{4}))/i;
    const dateMatch = clean.match(dateRegex) || flat.match(dateRegex);
    const extractAmountByLabel = (labelRe) => {
      const m = clean.match(labelRe) || flat.match(labelRe);
      if (!m) return 0;
      const tail = m[1] || '';
      // Find first monetary number (skipping percentages like 8%, 10%, 5%, 0%)
      const numMatches = [...tail.matchAll(/([0-9][0-9.,\s]{2,20})(?!\s*%)/g)];
      for (const nm of numMatches) {
        const raw = nm[1].replace(/\s+/g, '');
        if (/^(?:0|5|8|10)$/.test(raw)) continue;
        const val = parseNumber(raw);
        if (val >= 100) return val;
      }
      return 0;
    };
    let tienTruocThue = extractAmountByLabel(/(?:C[oộ]ng\s*ti[eề]n\s*h[aà]ng(?:\s*h[oó]a,?\s*d[iị]ch\s*v[uụ])?|Ti[eề]n\s*tr[uư][oớ]c\s*thu[eế]|Ti[eề]n\s*h[aà]ng\s*ch[uư]a\s*thu[eế]|Total\s*amount\s*without\s*VAT|Sub\s*total)([^\n]{0,80}(?:\n[^\n]{0,60})?)/i);
    let tienThue = extractAmountByLabel(/(?:Ti[eề]n\s*thu[eế]\s*GTGT|Ti[eề]n\s*thu[eế]\s*GT|Ti[eề]n\s*thu[eế](?!\s*su[aấ]t)|VAT\s*amount)([^\n]{0,80}(?:\n[^\n]{0,60})?)/i);
    let tongThanhToan = extractAmountByLabel(/(?:T[oổ]ng\s*(?:c[oộ]ng\s*)?(?:ti[eề]n\s*)?thanh\s*to[aá]n|S[oố]\s*ti[eề]n\s*ph[aả]i\s*thanh\s*to[aá]n|T[oổ]ng\s*ti[eề]n\s*ph[aả]i\s*tr[aả]|Total\s*payment|Grand\s*total)([^\n]{0,80}(?:\n[^\n]{0,60})?)/i);

    if (tongThanhToan === 0 && tienTruocThue > 0) {
      tongThanhToan = tienTruocThue + tienThue;
    } else if (tienTruocThue === 0 && tongThanhToan > 0 && tongThanhToan >= tienThue) {
      tienTruocThue = tongThanhToan - tienThue;
    } else if (tienThue === 0 && tongThanhToan > tienTruocThue && tienTruocThue > 0) {
      tienThue = tongThanhToan - tienTruocThue;
    }
    const taxBreakdown = { tienHang0: 0, tienHang5: 0, tienThue5: 0, tienHang8: 0, tienThue8: 0, tienHang10: 0, tienThue10: 0, tienKCT: 0 };
    if (tienTruocThue > 0) {
      const ratio = tienThue / tienTruocThue;
      if (ratio >= 0.092 && ratio <= 0.108) {
        taxBreakdown.tienHang10 = tienTruocThue;
        taxBreakdown.tienThue10 = tienThue;
      } else if (ratio >= 0.072 && ratio <= 0.088) {
        taxBreakdown.tienHang8 = tienTruocThue;
        taxBreakdown.tienThue8 = tienThue;
      } else if (ratio >= 0.042 && ratio <= 0.058) {
        taxBreakdown.tienHang5 = tienTruocThue;
        taxBreakdown.tienThue5 = tienThue;
      } else if (tienThue === 0) {
        if (/kh[oô]ng\s*ch[iị]u\s*thu[eế]|KCT/i.test(clean)) taxBreakdown.tienKCT = tienTruocThue;
        else taxBreakdown.tienHang0 = tienTruocThue;
      }
    }

    let loaiHoaDon = 'Gốc';
    if (/thay\s*th[eế]/i.test(clean)) loaiHoaDon = 'Thay thế';
    else if (/[đd]i[eề]u\s*ch[iỉ]nh/i.test(clean)) loaiHoaDon = 'Điều chỉnh';

    const looksGarbled = (s) => {
      if (!s) return false;
      const weird = (s.match(/[\uFFFD\u0080-\u009F]|(?:Ã|Â|á»|Ä|Æ)[\u0080-\u00ff]/g) || []).length;
      const validLetters = (s.match(/[A-Za-zÀ-ỹ0-9\s.,&()-]/g) || []).length;
      return weird > 0 || validLetters < s.length * 0.7;
    };
    if (looksGarbled(tenNcc)) tenNcc = '';

    return {
      mstNcc: mstMatch ? mstMatch[1].trim() : '',
      tenNcc,
      kyHieu: symbolMatch ? symbolMatch[1].trim().toUpperCase() : '',
      soHoaDon: numberMatch ? numberMatch[1].trim() : '',
      ngayHoaDon: dateMatch ? normalizeDate(dateMatch[1] || dateMatch[2]) : '',
      tienTruocThue,
      tienThue,
      tongThanhToan,
      taxBreakdown,
      loaiHoaDon,
      relatedInvoiceNumber: '',
      relatedInvoiceSymbol: ''
    };
  }

  async function parsePdfInvoice(arrayBuffer) {
    try {
      const text = await extractPdfText(arrayBuffer);
      const alphaNumCount = (text.match(/[a-zA-Z0-9]/g) || []).length;
      if (alphaNumCount < 20) {
        return {
          ok: true,
          sourceFormat: 'pdf',
          needsOcr: true,
          ocrNote: 'PDF dạng ảnh hoặc không trích xuất được lớp văn bản — cần OCR hoặc kiểm tra thủ công, không tự suy đoán.',
          rawText: '',
          fields: {
            mstNcc: '',
            tenNcc: '',
            kyHieu: '',
            soHoaDon: '',
            ngayHoaDon: '',
            tienTruocThue: 0,
            tienThue: 0,
            tongThanhToan: 0,
            loaiHoaDon: 'Gốc',
            relatedInvoiceNumber: '',
            relatedInvoiceSymbol: ''
          }
        };
      }

      const fields = parseInvoiceFieldsFromText(text);
      return {
        ok: true,
        sourceFormat: 'pdf',
        needsOcr: false,
        rawText: text,
        fields
      };
    } catch (err) {
      return {
        ok: false,
        sourceFormat: 'pdf',
        needsOcr: true,
        error: `Lỗi đọc PDF: ${err.message}`
      };
    }
  }

  async function extractZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const entries = [];
    let offset = 0;

    // Parse Local File Headers (PK\x03\x04)
    while (offset + 30 <= bytes.length) {
      const sig = view.getUint32(offset, true);
      if (sig !== 0x04034b50) break;

      const compressionMethod = view.getUint16(offset + 8, true);
      const compressedSize = view.getUint32(offset + 18, true);
      const fileNameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);

      const nameBytes = bytes.slice(offset + 30, offset + 30 + fileNameLen);
      const fileName = new TextDecoder('utf-8').decode(nameBytes);
      const dataStart = offset + 30 + fileNameLen + extraLen;
      const dataEnd = dataStart + compressedSize;

      if (dataEnd > bytes.length) break;
      const rawData = bytes.slice(dataStart, dataEnd);

      if (!fileName.endsWith('/')) {
        let contentBytes = null;
        if (compressionMethod === 0) {
          contentBytes = rawData;
        } else if (compressionMethod === 8) {
          try {
            contentBytes = await inflateDeflate(rawData, 'deflate-raw');
          } catch (_) {
            contentBytes = null;
          }
        }
        entries.push({ fileName, contentBytes });
      }
      offset = dataEnd;
    }
    return entries;
  }

  async function computeSha256(arrayBuffer) {
    if (global.crypto && global.crypto.subtle) {
      const hashBuffer = await global.crypto.subtle.digest('SHA-256', arrayBuffer);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    // Node fallback for automated unit testing
    if (typeof require === 'function') {
      const nodeCrypto = require('crypto');
      return nodeCrypto.createHash('sha256').update(Buffer.from(arrayBuffer)).digest('hex');
    }
    throw new Error('Không hỗ trợ SHA-256 trong môi trường hiện tại.');
  }

  const api = {
    parseNumber,
    normalizeDate,
    parseXmlInvoice,
    parsePdfInvoice,
    parseInvoiceFieldsFromText,
    extractPdfText,
    extractZipEntries,
    computeSha256
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.PinInvoiceParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
