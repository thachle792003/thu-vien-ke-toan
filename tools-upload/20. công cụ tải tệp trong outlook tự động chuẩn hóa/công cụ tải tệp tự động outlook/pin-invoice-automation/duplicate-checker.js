/**
 * duplicate-checker.js
 * Nghiep vu kiem tra hoa don trung theo khoa nghiep vu va SHA-256.
 * Khoa kiem tra trung: MST_NCC + KY_HIEU + SO_HOA_DON + NGAY_HOA_DON.
 */
(function (global) {
  'use strict';

  function buildDuplicateKey(fields) {
    const mst = String(fields.mstNcc || '').trim().toUpperCase();
    const kyHieu = String(fields.kyHieu || '').trim().toUpperCase();
    const soHd = String(fields.soHoaDon || '').trim().toUpperCase().replace(/^0+(?=\d)/, '');
    const ngayHd = String(fields.ngayHoaDon || '').trim();
    if (!mst || !kyHieu || !soHd || !ngayHd) {
      return '';
    }
    return `${mst}|${kyHieu}|${soHd}|${ngayHd}`;
  }

  function classifyDuplicate(candidate, existingInvoices = []) {
    const fields = candidate.fields || {};
    const sha256 = candidate.sha256 || '';
    const duplicateKey = buildDuplicateKey(fields);
    const loai = fields.loaiHoaDon || 'Gốc';

    // 1. Kiem tra tep trung hoan toan bang SHA-256
    if (sha256) {
      const exactFile = existingInvoices.find((inv) => inv.sha256 && inv.sha256 === sha256);
      if (exactFile) {
        return {
          duplicateKey,
          statusCode: 'exact_file_duplicate',
          statusLabel: 'Tệp trùng hoàn toàn',
          matchedInvoiceId: exactFile.id || null,
          reason: `Trùng mã băm SHA-256 với hóa đơn #${exactFile.id || exactFile.soHoaDon}.`
        };
      }
    }

    // 2. Neu thieu thong tin cot loi -> Chưa đủ dữ liệu để xác định
    if (!duplicateKey) {
      return {
        duplicateKey: '',
        statusCode: 'insufficient_data',
        statusLabel: 'Chưa đủ dữ liệu để xác định',
        matchedInvoiceId: null,
        reason: 'Thiếu một trong các trường khóa (MST_NCC, Ký hiệu, Số hóa đơn, Ngày hóa đơn) — chuyển sang Cần kiểm tra.'
      };
    }

    // 3. Hoa don thay the / dieu chinh -> luu rieng va lien ket hoa don goc
    if (loai === 'Thay thế' || loai === 'Điều chỉnh') {
      const related = existingInvoices.find((inv) => {
        if (fields.relatedInvoiceNumber && inv.fields) {
          return (
            inv.fields.mstNcc === fields.mstNcc &&
            inv.fields.soHoaDon === fields.relatedInvoiceNumber
          );
        }
        return false;
      });

      return {
        duplicateKey,
        statusCode: loai === 'Thay thế' ? 'replacement' : 'adjustment',
        statusLabel: loai === 'Thay thế' ? 'Hóa đơn thay thế' : 'Hóa đơn điều chỉnh',
        matchedInvoiceId: related ? related.id : null,
        reason: related
          ? `Liên kết tới hóa đơn gốc số ${related.fields.soHoaDon} (ID #${related.id}).`
          : `Hóa đơn ${loai.toLowerCase()} (lưu riêng, chưa tìm thấy hóa đơn gốc trong CSDL).`
      };
    }

    // 4. Trung khoa nghiep vu day du
    const keyMatch = existingInvoices.find(
      (inv) => inv.duplicateKey && inv.duplicateKey === duplicateKey
    );
    if (keyMatch) {
      return {
        duplicateKey,
        statusCode: 'duplicate_key_match',
        statusLabel: 'Hóa đơn đã tồn tại',
        matchedInvoiceId: keyMatch.id || null,
        reason: `Trùng khóa MST + Ký hiệu + Số HĐ + Ngày HĐ với bản ghi #${keyMatch.id || keyMatch.soHoaDon}.`
      };
    }

    // 5. Nghi trung: cung MST + So hoa don nhung khac ky hieu/ngay, hoac cung MST + Ngay + Tong tien
    const suspected = existingInvoices.find((inv) => {
      const f = inv.fields || {};
      const sameMstAndNum = f.mstNcc === fields.mstNcc && f.soHoaDon === fields.soHoaDon;
      const sameMstDateTotal =
        f.mstNcc === fields.mstNcc &&
        f.ngayHoaDon === fields.ngayHoaDon &&
        Number(fields.tongThanhToan) > 0 &&
        Number(f.tongThanhToan) === Number(fields.tongThanhToan);
      return sameMstAndNum || sameMstDateTotal;
    });

    if (suspected) {
      return {
        duplicateKey,
        statusCode: 'suspected_duplicate',
        statusLabel: 'Hóa đơn nghi trùng',
        matchedInvoiceId: suspected.id || null,
        reason: `Nghi trùng với hóa đơn #${suspected.id || suspected.fields.soHoaDon} (cùng MST và số hóa đơn hoặc ngày + tổng tiền).`
      };
    }

    // 6. Hoa don moi
    return {
      duplicateKey,
      statusCode: 'new',
      statusLabel: 'Hóa đơn mới',
      matchedInvoiceId: null,
      reason: 'Hóa đơn hợp lệ, chưa tồn tại trong hệ thống.'
    };
  }

  function checkLateInvoice(ngayHoaDon, receivedAt) {
    if (!ngayHoaDon) {
      return { isLate: false, lateType: 'unknown', daysDiff: 0, warningText: '' };
    }
    const invDate = new Date(`${ngayHoaDon}T00:00:00`);
    const recDate = receivedAt ? new Date(receivedAt) : new Date();
    if (Number.isNaN(invDate.getTime()) || Number.isNaN(recDate.getTime())) {
      return { isLate: false, lateType: 'unknown', daysDiff: 0, warningText: '' };
    }

    const invYm = `${invDate.getFullYear()}-${String(invDate.getMonth() + 1).padStart(2, '0')}`;
    const recYm = `${recDate.getFullYear()}-${String(recDate.getMonth() + 1).padStart(2, '0')}`;
    const daysDiff = Math.floor((recDate.getTime() - invDate.getTime()) / (1000 * 60 * 60 * 24));

    if (invYm < recYm) {
      return {
        isLate: true,
        lateType: 'cross_month',
        daysDiff,
        warningText: `Gửi trễ khác tháng (HĐ lập ${invYm}, nhận mail ${recYm})`
      };
    }
    if (daysDiff > 5) {
      return {
        isLate: true,
        lateType: 'delayed',
        daysDiff,
        warningText: `Gửi trễ ${daysDiff} ngày so với ngày lập hóa đơn`
      };
    }
    return { isLate: false, lateType: 'ok', daysDiff: Math.max(0, daysDiff), warningText: '' };
  }

  function normalizeCompanyText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'D')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  }

  function validateBuyerInfo(fields, companyProfile) {
    if (!companyProfile || (!companyProfile.mst && !companyProfile.name)) {
      return { valid: true, warnings: [] };
    }
    const warnings = [];
    const expectedMst = String(companyProfile.mst || '').trim();
    const actualMst = String(fields.buyerMst || '').trim();
    if (expectedMst && actualMst && expectedMst !== actualMst) {
      warnings.push(`Sai MST người mua (HĐ: ${actualMst}, Công ty bạn: ${expectedMst})`);
    }

    const expectedName = normalizeCompanyText(companyProfile.name);
    const actualName = normalizeCompanyText(fields.buyerTen);
    if (expectedName && actualName && !actualName.includes(expectedName) && !expectedName.includes(actualName)) {
      warnings.push(`Tên người mua trên HĐ ("${fields.buyerTen}") chưa khớp hoàn toàn tên công ty bạn`);
    }
    return { valid: warnings.length === 0, warnings };
  }

  function findPairCandidate(duplicateKey, ext, existingInvoices = []) {
    if (!duplicateKey) return null;
    const targetExt = String(ext || '').toLowerCase();
    return (
      existingInvoices.find(
        (inv) =>
          inv.duplicateKey === duplicateKey &&
          inv.ext &&
          inv.ext.toLowerCase() !== targetExt &&
          !inv.pairedFileName
      ) || null
    );
  }

  function validateInvoiceIntegrity(fields, sourceFormat, signatureInfo) {
    const warnings = [];
    if (sourceFormat === 'xml' && signatureInfo && !signatureInfo.hasSignature) {
      warnings.push('File XML chưa thấy thẻ chữ ký số (<Signature>)');
    }
    const pre = Number(fields.tienTruocThue) || 0;
    const tax = Number(fields.tienThue) || 0;
    const total = Number(fields.tongThanhToan) || 0;
    if (total > 0 && Math.abs((pre + tax) - total) > 10) {
      warnings.push(`Lệch cộng tiền: ${pre.toLocaleString('vi-VN')} + ${tax.toLocaleString('vi-VN')} ≠ ${total.toLocaleString('vi-VN')}`);
    }
    return { valid: warnings.length === 0, warnings };
  }

  const api = {
    buildDuplicateKey,
    classifyDuplicate,
    checkLateInvoice,
    validateBuyerInfo,
    findPairCandidate,
    validateInvoiceIntegrity
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.PinDuplicateChecker = api;
})(typeof window !== 'undefined' ? window : globalThis);
