/**
 * invoice-detector.js
 * Phat hien email hoa don, trich xuat ma hoa don / ma tra cuu, phan loai tep dinh kem va duong dan tai hoa don HTTPS.
 */
(function (global) {
  'use strict';

  const NON_INVOICE_DOC_PATTERNS = [
    'bao gia', 'báo giá', 'quotation', 'quote',
    'hop dong', 'hợp đồng', 'contract',
    'don dat hang', 'đơn đặt hàng', 'purchase order',
    'phieu giao hang', 'phiếu giao hàng', 'bien ban giao nhan', 'biên bản giao nhận', 'delivery note',
    'sao ke', 'sao kê', 'bank statement',
    'uy nhiem chi', 'ủy nhiệm chi',
    'de nghi thanh toan', 'đề nghị thanh toán', 'payment request',
    'bien ban nghiem thu', 'biên bản nghiệm thu'
  ];

  const INVOICE_KEYWORDS = [
    'hóa đơn',
    'hoa don',
    'hđđt',
    'hddt',
    'e-invoice',
    'einvoice',
    'invoice',
    'ký hiệu',
    'ky hieu',
    'số hóa đơn',
    'so hoa don',
    'mã số thuế',
    'ma so thue',
    'mst',
    'gtgt',
    'vat',
    'mã tra cứu',
    'ma tra cuu',
    'thông tư 78',
    'nghị định 123'
  ];

  const KNOWN_INVOICE_PORTALS = [
    'vinvoice.viettel.vn',
    'sinvoice.viettel.vn',
    'meinvoice.vn',
    'ehoadon.vn',
    'hoadon.ehoadon.vn',
    'van.ehoadon.vn',
    'bkav.com.vn',
    'bkavca.vn',
    'einvoice.fpt.com.vn',
    'vnpt-invoice.com.vn',
    'vnpt-invoice.vn',
    'hoadondientu.gdt.gov.vn',
    'tracuuhoadon.gdt.gov.vn',
    'minvoice.vn',
    'easyinvoice.vn',
    'easyinvoice.com.vn',
    'softdreams.vn',
    'cyberbill.vn',
    'smartsign.com.vn',
    'smartvas.vn',
    'hilo.com.vn',
    'hiloinvoice.vn',
    'equanlyhoadon.vn',
    'abcsys.vn',
    'wininvoice.vn',
    'vin-hoadon.com',
    'vinhoadon.com',
    'xuathoadon.vn',
    'efy.com.vn',
    'ihoadon.vn',
    'newca.vn',
    'newhoadon.vn',
    'matbao.in',
    'thaison.vn',
    'einvoice.vn',
    'fastinvoice.vn',
    'fast.com.vn',
    'bravo.com.vn',
    'icorp.vn',
    'hoadon30s.vn',
    'mobifoneinvoice.vn',
    'cmcinvoice.vn',
    'ts24.com.vn',
    'evat.vn',
    'evat.com.vn',
    'tax24.com.vn',
    'vnpayinvoice.vn',
    'vietinvoice.vn',
    'ca2.vn',
    'safeca.com.vn'
  ];

  const GENERIC_PORTAL_HOST_RE = /(?:^|\.)(?:hddt|hoadon|hoa-don|einvoice|ehoadon|e-invoice|sinvoice|vinvoice|minvoice|wininvoice|easyinvoice|meinvoice|cyberbill|ihoadon|xuathoadon|tracuuhoadon)\./i;

  function normalizeText(str) {
    return (str || '').toLowerCase();
  }

  function classifyLink(link) {
    const url = (link && link.url) || '';
    const domain = (link && link.domain) || '';
    const text = normalizeText((link && link.anchorText) || '');
    const lowerUrl = url.toLowerCase();

    if (!lowerUrl.startsWith('https://')) {
      return { ...link, category: 'ignored', autoDownloadable: false, needsManualAction: false };
    }

    const isDirectFile = /\.(pdf|xml|zip)(\?|$)/i.test(lowerUrl);
    const isPortal = KNOWN_INVOICE_PORTALS.some((p) => domain.includes(p)) || GENERIC_PORTAL_HOST_RE.test(domain);
    const hasInvoiceHint = /invoice|hoadon|hoa-don|tra-cuu|tracuu|einvoice|ehoadon|sinvoice|vinvoice|meinvoice|hddt|lookup|matracuu|ma-tra-cuu|tai-pdf|tai-xml|xem-hoa-don|download|tai-ve/i.test(
      lowerUrl + ' ' + text
    );

    if (isDirectFile) {
      return {
        ...link,
        category: 'direct_file_link',
        autoDownloadable: true,
        needsManualAction: false,
        note: 'Đường dẫn tệp trực tiếp (HTTPS)'
      };
    }

    if (isPortal || hasInvoiceHint) {
      return {
        ...link,
        category: 'invoice_portal_link',
        autoDownloadable: false,
        needsManualAction: true,
        note: 'Cổng tra cứu nhà cung cấp — mở link tải (tự động điền mã tra cứu nếu trang hỗ trợ)'
      };
    }

    return {
      ...link,
      category: 'other_https_link',
      autoDownloadable: false,
      needsManualAction: false,
      note: 'Liên kết khác'
    };
  }

  function extractLookupCodes(text) {
    const raw = String(text || '');
    const codes = [];
    const seen = new Set();

    const patterns = [
      /(?:M[aã]\s*tra\s*c[uứ]u|M[aã]\s*nh[aậ]n\s*h[oó]a\s*[đd][oơ]n|Secret\s*code|Lookup\s*code|MTC)[:\s]*([A-Z0-9_-]{5,40})/gi,
      /(?:M[aã]\s*c[uủ]a\s*c[oơ]\s*quan\s*thu[eế]|M[aã]\s*CQT)[:\s]*([A-Z0-9]{16,40})/gi
    ];

    for (const re of patterns) {
      let m;
      while ((m = re.exec(raw)) !== null) {
        const val = m[1].trim();
        if (val && !seen.has(val)) {
          seen.add(val);
          codes.push(val);
        }
      }
    }
    return codes;
  }

  function extractInvoiceNumbersFromText(text) {
    const raw = String(text || '');
    const numbers = [];
    const seen = new Set();
    const patterns = [
      /(?:h[oó]a\s*[đd][oơ]n\s*(?:[đd]i[eệ]n\s*t[uử]\s*)?s[oố]|s[oố]\s*h[oó]a\s*[đd][oơ]n|s[oố]\s*H[ĐD]|Invoice\s*(?:No\.?|Number|#))[:\s#-]*([0-9]{3,10})/gi,
      /(?:S[oố])\s*:\s*([0-9]{4,10})/g
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(raw)) !== null) {
        const val = m[1].trim();
        if (val && !seen.has(val)) {
          seen.add(val);
          numbers.push(val);
        }
      }
    }
    return numbers;
  }

  function detectCancellationNotice(text) {
    const raw = String(text || '');
    const isCancellation = /(?:h[uủ]y\s*h[oó]a\s*[đd][oơ]n|x[oó]a\s*b[oỏ]\s*h[oó]a\s*[đd][oơ]n|th[oô]ng\s*b[aá]o\s*h[uủ]y|h[oó]a\s*[đd][oơ]n\s*[đd][aã]\s*b[iị]\s*h[uủ]y)/i.test(raw);
    if (!isCancellation) return { isCancellationNotice: false, cancelledInvoiceNumbers: [] };
    const nums = [];
    const seen = new Set();
    const re = /(?:(?:h[oó]a\s*[đd][oơ]n|H[ĐD])\s*s[oố]|s[oố]\s*(?:h[oó]a\s*[đd][oơ]n|H[ĐD]))[:\s#]*([0-9]{3,10})/gi;
    let m;
    while ((m = re.exec(raw)) !== null) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        nums.push(m[1]);
      }
    }
    return { isCancellationNotice: true, cancelledInvoiceNumbers: nums };
  }

  function computeExpectedInvoiceCount(attachments, invoiceNumbers, invoiceLinks) {
    const stems = new Set();
    for (const att of attachments) {
      const fmt = (att.format || '').toLowerCase();
      if (['pdf', 'xml', 'zip'].includes(fmt)) {
        const stem = String(att.name || '').replace(/\.(pdf|xml|zip)$/i, '').toLowerCase();
        if (stem) stems.add(stem);
      }
    }
    return Math.max(stems.size, invoiceNumbers.length, invoiceLinks.length > 0 ? 1 : 0);
  }

  function classifyEmail(email) {
    const subject = normalizeText(email.subject);
    const body = normalizeText(email.bodyText);
    const combined = `${subject} ${body}`;
    const rawCombined = `${email.subject || ''} ${email.bodyText || ''}`;

    const matchedKeywords = INVOICE_KEYWORDS.filter((kw) => combined.includes(kw));
    const attachments = Array.isArray(email.attachments) ? email.attachments : [];
    const invoiceAttachments = attachments.filter((att) =>
      ['pdf', 'xml', 'zip', 'excel'].includes((att.format || '').toLowerCase())
    );
    const xmlCount = attachments.filter((a) => (a.format || '').toLowerCase() === 'xml').length;
    const pdfCount = attachments.filter((a) => (a.format || '').toLowerCase() === 'pdf').length;
    const zipCount = attachments.filter((a) => (a.format || '').toLowerCase() === 'zip').length;
    const excelCount = attachments.filter((a) => (a.format || '').toLowerCase() === 'excel').length;

    const classifiedLinks = (Array.isArray(email.links) ? email.links : [])
      .map(classifyLink)
      .filter((l) => l.category !== 'ignored');

    const invoiceLinks = classifiedLinks.filter(
      (l) => l.category === 'direct_file_link' || l.category === 'invoice_portal_link'
    );

    const invoiceNumbers = extractInvoiceNumbersFromText(rawCombined);
    const expectedInvoiceCount = computeExpectedInvoiceCount(attachments, invoiceNumbers, invoiceLinks);

    const matchedNonInvoice = NON_INVOICE_DOC_PATTERNS.filter((p) => combined.includes(p));
    const hasStrongInvoiceSignal = xmlCount > 0 || matchedKeywords.some((k) => ['hoa don', 'hoadon', 'gtgt', 'vat', 'einvoice', 'e-invoice', 'meinvoice', 'ehoadon', 'thong bao phat hanh', 'hoa don dien tu', 'hoa don ban hang', 'thay the', 'dieu chinh'].includes(k)) || invoiceNumbers.length > 0 || invoiceLinks.length > 0;

    let score = 0;
    if (invoiceAttachments.length > 0) score += 3;
    if (invoiceLinks.length > 0) score += 2;
    if (matchedKeywords.length >= 2) score += 2;
    else if (matchedKeywords.length === 1) score += 1;
    if (invoiceNumbers.length > 0) score += 1;
    if (matchedNonInvoice.length > 0 && !hasStrongInvoiceSignal) {
      score -= 3;
    }

    let confidence = 'none';
    if (score >= 4) confidence = 'high';
    else if (score >= 2) confidence = 'medium';
    else if (score >= 1) confidence = 'low';

    const hasManualPortal = invoiceLinks.some((l) => l.needsManualAction);
    const cancelInfo = detectCancellationNotice(rawCombined);
    const isInvoiceCandidate = confidence === 'high' || confidence === 'medium';

    return {
      ...email,
      detection: {
        isInvoiceCandidate,
        confidence,
        score,
        matchedKeywords,
        invoiceAttachmentCount: invoiceAttachments.length,
        attachmentStats: { total: attachments.length, xmlCount, pdfCount, zipCount, excelCount },
        invoiceNumbers,
        expectedInvoiceCount,
        invoiceLinkCount: invoiceLinks.length,
        hasManualPortal,
        isCancellationNotice: cancelInfo.isCancellationNotice,
        cancelledInvoiceNumbers: cancelInfo.cancelledInvoiceNumbers,
        lookupCodes: extractLookupCodes(rawCombined),
        matchedNonInvoice,
        classifiedLinks
      }
    };
  }

  const api = {
    INVOICE_KEYWORDS,
    KNOWN_INVOICE_PORTALS,
    classifyLink,
    extractLookupCodes,
    extractInvoiceNumbersFromText,
    detectCancellationNotice,
    classifyEmail
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.PinInvoiceDetector = api;
})(typeof window !== 'undefined' ? window : globalThis);
