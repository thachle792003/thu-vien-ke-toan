/**
 * invoice-matcher.js
 * Bo doi chieu thong minh & phan loai 3 muc do tin cay:
 * - auto_confirmed: Tu dong xac nhan khi MST, So HD, Ky hieu, Ngay HD, Cong tien hop le & khop mapping/nguon.
 * - pending_confirm: Cho xac nhan khi co sai lech nho hoac NCC moi chua co mapping.
 * - manual_warning: Canh bao & kiem tra thu cong khi thieu dinh danh, sai MST nguoi mua, lech cong tien, trung hoac can OCR.
 * Khong bao gio tu dong xac nhan chi dua tren diem tuong dong ten cong ty.
 */
(function (global) {
  'use strict';

  function normalizeCompany(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'D')
      .toUpperCase()
      .replace(/\b(CONG TY|CO PHAN|TNHH|TRACH NHIEM HUU HAN|MTV|TM|DV|DICH VU|THUONG MAI|CHI NHANH)\b/g, ' ')
      .replace(/[^A-Z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenSimilarity(a, b) {
    const na = normalizeCompany(a);
    const nb = normalizeCompany(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    if (na.includes(nb) || nb.includes(na)) return 0.85;
    const setA = new Set(na.split(' ').filter((w) => w.length >= 2));
    const setB = new Set(nb.split(' ').filter((w) => w.length >= 2));
    if (setA.size === 0 || setB.size === 0) return 0;
    let common = 0;
    setA.forEach((w) => {
      if (setB.has(w)) common += 1;
    });
    return common / Math.max(setA.size, setB.size);
  }

  function buildMappingKey(sourceEmail) {
    const email = sourceEmail || {};
    const sender = String(email.senderEmail || '').trim().toLowerCase();
    if (sender) return `sender:${sender}`;
    const name = normalizeCompany(email.senderName || '');
    return name ? `name:${name}` : '';
  }

  function evaluateInvoiceMatch({
    fields = {},
    sourceEmail = null,
    mappings = [],
    dupResult = null,
    integrity = null,
    buyerCheck = null,
    needsOcr = false,
    sourceFormat = ''
  }) {
    const reasons = [];
    const hasCoreIds = Boolean(
      fields.mstNcc &&
      fields.soHoaDon &&
      fields.kyHieu &&
      fields.ngayHoaDon &&
      Number(fields.tongThanhToan) > 0
    );

    if (needsOcr) {
      reasons.push('PDF dạng ảnh scan, cần đối chiếu & nhập liệu thủ công');
    }
    if (!fields.mstNcc) reasons.push('Thiếu Mã số thuế nhà cung cấp');
    if (!fields.soHoaDon) reasons.push('Thiếu Số hóa đơn');
    if (!fields.kyHieu) reasons.push('Thiếu Ký hiệu hóa đơn');
    if (!fields.ngayHoaDon) reasons.push('Thiếu Ngày hóa đơn');

    if (buyerCheck && !buyerCheck.valid && Array.isArray(buyerCheck.warnings)) {
      reasons.push(...buyerCheck.warnings);
    }
    if (integrity && !integrity.valid && Array.isArray(integrity.warnings)) {
      reasons.push(...integrity.warnings);
    }
    if (dupResult && ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate'].includes(dupResult.statusCode)) {
      reasons.push(dupResult.reason || dupResult.statusLabel);
    }

    // Hard warnings -> manual_warning
    const hasCriticalFailure =
      needsOcr ||
      !fields.mstNcc ||
      !fields.soHoaDon ||
      !fields.ngayHoaDon ||
      (buyerCheck && !buyerCheck.valid) ||
      (integrity && Array.isArray(integrity.warnings) && integrity.warnings.some((w) => w.includes('Lệch cộng tiền'))) ||
      (dupResult && ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate'].includes(dupResult.statusCode));

    if (hasCriticalFailure) {
      return {
        verificationStatus: 'manual_warning',
        verificationLabel: 'Cảnh báo — Kiểm tra thủ công',
        confidenceScore: 25,
        matchedMappingKey: '',
        reasons
      };
    }

    // Compare against saved mapping & source email
    const mapKey = buildMappingKey(sourceEmail);
    const savedMapping = mapKey ? mappings.find((m) => m.mappingKey === mapKey) : null;
    const mappingMstMatches = Boolean(savedMapping && savedMapping.mstNcc && savedMapping.mstNcc === fields.mstNcc);

    let emailInvoiceNumMatch = false;
    let nameSim = 0;
    if (sourceEmail) {
      const emailText = `${sourceEmail.subject || ''} ${sourceEmail.bodyText || ''}`;
      if (fields.soHoaDon && emailText.includes(String(fields.soHoaDon).replace(/^0+/, ''))) {
        emailInvoiceNumMatch = true;
      }
      const simSender = tokenSimilarity(fields.tenNcc, sourceEmail.senderName);
      const simSubj = tokenSimilarity(fields.tenNcc, sourceEmail.subject);
      nameSim = Math.max(simSender, simSubj);
    }

    // Rule: never auto-confirm solely on company name similarity!
    // Auto-confirm requires full valid core identifiers + (XML digital/structured source OR saved MST mapping OR email invoice number match) + no integrity warnings.
    const hasNonCriticalIntegrityWarning = integrity && Array.isArray(integrity.warnings) && integrity.warnings.length > 0;
    const strongIdentityAnchor = mappingMstMatches || (sourceFormat === 'xml' && hasCoreIds && !hasNonCriticalIntegrityWarning) || (emailInvoiceNumMatch && hasCoreIds);

    if (hasCoreIds && strongIdentityAnchor && !hasNonCriticalIntegrityWarning) {
      return {
        verificationStatus: 'auto_confirmed',
        verificationLabel: 'Tự động xác nhận',
        confidenceScore: mappingMstMatches ? 98 : 92,
        matchedMappingKey: mappingMstMatches ? savedMapping.mappingKey : '',
        reasons: mappingMstMatches
          ? [`Khớp MST ${fields.mstNcc} theo mapping đã lưu từ ${sourceEmail.senderEmail || sourceEmail.senderName}`]
          : ['Đủ trường định danh hợp lệ (MST, Ký hiệu, Số HĐ, Ngày, Tổng tiền) và khớp nguồn hóa đơn']
      };
    }

    // Minor mismatch or new unmapped vendor -> pending_confirm
    if (savedMapping && savedMapping.mstNcc && savedMapping.mstNcc !== fields.mstNcc) {
      reasons.push(`MST trên hóa đơn (${fields.mstNcc}) khác mapping đã lưu trước đó (${savedMapping.mstNcc})`);
    } else if (!savedMapping && sourceEmail) {
      reasons.push('Nhà cung cấp mới hoặc chưa có mapping người gửi — cần xác nhận lần đầu');
    }
    if (sourceEmail && nameSim < 0.45 && !mappingMstMatches) {
      reasons.push(`Tên NCC trên hóa đơn ("${fields.tenNcc || ''}") khác tên người gửi email ("${sourceEmail.senderName || ''}")`);
    }
    if (!hasCoreIds) {
      reasons.push('Thiếu ký hiệu hoặc tổng tiền để tự động xác nhận');
    }

    return {
      verificationStatus: 'pending_confirm',
      verificationLabel: 'Chờ xác nhận',
      confidenceScore: Math.round(55 + nameSim * 25),
      matchedMappingKey: savedMapping ? savedMapping.mappingKey : '',
      reasons: reasons.length > 0 ? reasons : ['Cần kế toán xác nhận thông tin trước khi chốt']
    };
  }


  const ACCOUNTING_SOFTWARE_DOMAINS = [
    'meinvoice.vn',
    'ehoadon.vn',
    'viettel.vn',
    'vnpt-invoice.com.vn',
    'fpt.com.vn',
    'minvoice.vn',
    'easyinvoice.vn',
    'hilo.com.vn',
    'cyberbill.vn',
    'equanlyhoadon.vn'
  ];

  function extractVendorFromEmail(email, buyerCompanyName = '') {
    const e = email || {};
    const subj = String(e.subject || '').trim();
    const body = String(e.bodyText || '').trim();
    const combined = `${subj} ${body}`;
    const normBuyer = normalizeCompany(buyerCompanyName);

    let extractedMst = '';
    const mstMatch = combined.match(/(?:M[aã]\s*s[oố]\s*thu[eế]|MST)[:\s]*([0-9]{10}(?:-[0-9]{3})?)/i);
    if (mstMatch) extractedMst = mstMatch[1].trim();

    let extractedName = '';
    const isBuyerMatch = (candidate) => {
      if (!normBuyer) return false;
      const nc = normalizeCompany(candidate);
      return nc && (nc === normBuyer || nc.includes(normBuyer) || normBuyer.includes(nc));
    };

    const strictPatterns = [
      /(?:V\/v\s+)?((?:CÔNG TY|CONG TY|DOANH NGHIỆP|HỘ KINH DOANH|CHI NHÁNH|TRUNG TÂM)[^\n\r]{4,90}?)(?:\s+(?:gửi|phát hành|thông báo|xuất|vừa|cung cấp)\s+h[oó]a\s*[đd][oơ]n)/i,
      /((?:CÔNG TY|CONG TY|DOANH NGHIỆP|CHI NHÁNH)[^\n\r]{4,90}?)(?:\s+(?:xin gửi cho quý khách|we would like to send))/i
    ];
    for (const re of strictPatterns) {
      const m = subj.match(re) || body.slice(0, 900).match(re);
      if (m && m[1] && !isBuyerMatch(m[1])) {
        extractedName = m[1].replace(/\s+/g, ' ').trim();
        break;
      }
    }

    if (!extractedName) {
      const globalRe = /((?:CÔNG TY|CONG TY|DOANH NGHIỆP|CHI NHÁNH)\s+[A-ZÀ-Ỹ0-9\s.,&-]{4,80})/gi;
      const candidates = [];
      let gm;
      const scanText = `${subj}\n${body.slice(0, 900)}`;
      while ((gm = globalRe.exec(scanText)) !== null) {
        const cand = gm[1].replace(/\s+/g, ' ').trim();
        if (!isBuyerMatch(cand)) {
          candidates.push(cand);
          break;
        }
      }
      if (candidates.length > 0) extractedName = candidates[0];
    }

    return { extractedMst, extractedName };
  }

  function isAutomatedAccountingSender(email) {
    const sender = String((email && email.senderEmail) || '').toLowerCase();
    const name = String((email && email.senderName) || '').toLowerCase();
    if (/no-?reply|noreply|einvoice|e-invoice|invoice|hoadon/.test(sender)) return true;
    if (ACCOUNTING_SOFTWARE_DOMAINS.some((d) => sender.includes(d))) return true;
    if (/meinvoice|ehoadon|viettel|vnpt|misa/.test(name)) return true;
    return false;
  }

  function resolveVirtualVendorFolder(email, linkedInvoices = [], mappings = [], buyerCompanyName = '') {
    const e = email || {};
    // 1. Linked invoice with verified MST
    const invWithMst = (linkedInvoices || []).find((i) => i.fields && i.fields.mstNcc);
    if (invWithMst) {
      const mst = invWithMst.fields.mstNcc.trim();
      const ten = (invWithMst.fields.tenNcc || mst).trim();
      return {
        folderKey: `mst:${mst}`,
        mst,
        tenNcc: ten,
        label: `${mst} — ${ten}`,
        source: 'invoice'
      };
    }

    // 2. Saved mapping by sender
    const mapKey = buildMappingKey(e);
    const mapped = mapKey ? (mappings || []).find((m) => m.mappingKey === mapKey && m.mstNcc) : null;
    if (mapped && !isAutomatedAccountingSender(e)) {
      return {
        folderKey: `mst:${mapped.mstNcc}`,
        mst: mapped.mstNcc,
        tenNcc: mapped.tenNcc || mapped.mstNcc,
        label: `${mapped.mstNcc} — ${mapped.tenNcc || mapped.mstNcc}`,
        source: 'mapping'
      };
    }

    // 3. Automated accounting software email -> split by vendor extracted from subject/body
    const { extractedMst, extractedName } = extractVendorFromEmail(e, buyerCompanyName);
    if (isAutomatedAccountingSender(e)) {
      if (extractedMst) {
        return {
          folderKey: `mst:${extractedMst}`,
          mst: extractedMst,
          tenNcc: extractedName || extractedMst,
          label: extractedName ? `${extractedMst} — ${extractedName}` : `MST ${extractedMst}`,
          source: 'email_mst'
        };
      }
      if (extractedName) {
        const norm = normalizeCompany(extractedName) || extractedName.toUpperCase();
        return {
          folderKey: `vendor:${norm}`,
          mst: '',
          tenNcc: extractedName,
          label: extractedName,
          source: 'subject_vendor'
        };
      }
    }

    // 4. Direct sender email -> group all emails from same sender address together
    const sender = String(e.senderEmail || '').trim().toLowerCase();
    if (sender) {
      const display = extractedName || e.senderName || sender;
      return {
        folderKey: `sender:${sender}`,
        mst: extractedMst || '',
        tenNcc: display,
        label: `${display} (${sender})`,
        source: 'sender_email'
      };
    }

    const fallbackName = extractedName || e.senderName || 'Khác';
    return {
      folderKey: `name:${normalizeCompany(fallbackName) || 'KHAC'}`,
      mst: extractedMst || '',
      tenNcc: fallbackName,
      label: fallbackName,
      source: 'fallback'
    };
  }

  const api = {
    normalizeCompany,
    tokenSimilarity,
    buildMappingKey,
    evaluateInvoiceMatch,
    extractVendorFromEmail,
    resolveVirtualVendorFolder
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.PinInvoiceMatcher = api;
})(typeof window !== 'undefined' ? window : globalThis);
