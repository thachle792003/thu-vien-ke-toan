/**
 * portal-helper.js
 * Tu dong dien Ma tra cuu va bam nut Tai hoa don (PDF) tren cac cong hoa don dien tu
 * (MISA meInvoice, Viettel, VNPT, FPT, EasyInvoice, WinInvoice, M-Invoice, GDT).
 * Khong bao gio tu dong giai hoac vuot qua CAPTCHA / OTP.
 */
(function () {
  'use strict';

  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'PING_PORTAL_TAB', domain: window.location.hostname || '' });
    }
  } catch (_) {}

  function findLookupInput() {
    const selectors = [
      'input[placeholder*="mã tra cứu" i]',
      'input[placeholder*="mã nhận" i]',
      'input[placeholder*="mã bí mật" i]',
      'input[placeholder*="search code" i]',
      'input[placeholder*="secret code" i]',
      'input[name*="SearchCode" i]',
      'input[name*="LookupCode" i]',
      'input[id*="SearchCode" i]',
      'input[id*="txtCode" i]',
      'input[id*="maTraCuu" i]',
      'input[placeholder*="mã số bí mật" i]',
      'input[placeholder*="mã hóa đơn" i]',
      'input[name*="code" i]',
      'input[id*="code" i]'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function hasCaptchaOnPage() {
    const captchaSelectors = [
      'img[src*="captcha" i]',
      'img[alt*="captcha" i]',
      'input[placeholder*="captcha" i]',
      'input[placeholder*="mã xác nhận" i]',
      'input[placeholder*="mã bảo mật" i]',
      'input[placeholder*="mã kiểm tra" i]',
      '.g-recaptcha',
      'iframe[src*="recaptcha" i]',
      '[class*="captcha" i]'
    ];
    return captchaSelectors.some((sel) => {
      const el = document.querySelector(sel);
      if (!el || el.offsetParent === null) return false;
      const rect = el.getBoundingClientRect();
      return rect && rect.width > 5 && rect.height > 5;
    });
  }

  function showToast(msg) {
    const existing = document.getElementById('pin-portal-toast');
    if (existing) existing.remove();
    const div = document.createElement('div');
    div.id = 'pin-portal-toast';
    div.textContent = msg;
    Object.assign(div.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      zIndex: '999999',
      background: '#0f3d5e',
      color: '#ffffff',
      padding: '10px 14px',
      borderRadius: '8px',
      fontSize: '13px',
      fontFamily: 'Segoe UI, Arial, sans-serif',
      boxShadow: '0 6px 20px rgba(0,0,0,0.25)'
    });
    (document.body || document.documentElement).appendChild(div);
    setTimeout(() => div.remove(), 7000);
  }

  function setNativeValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  let didFillCode = false;
  let didClickSearch = false;
  let didClickDownload = false;
  let didWarnCaptcha = false;

  async function tryAutoFill() {
    if (didFillCode || !chrome.storage || !chrome.storage.local) return;
    const data = await chrome.storage.local.get('pinPendingPortalLookup');
    const pending = data && data.pinPendingPortalLookup;
    if (!pending || !pending.code) return;

    if (Date.now() - (pending.timestamp || 0) > 5 * 60 * 1000) return;
    if (pending.domain && !window.location.hostname.includes(pending.domain.replace(/^www\./, ''))) {
      return;
    }

    const input = findLookupInput();
    if (!input) return;

    didFillCode = true;
    setNativeValue(input, pending.code);

    if (hasCaptchaOnPage()) {
      didWarnCaptcha = true;
      showToast(`PIN Invoice: Đã điền mã tra cứu "${pending.code}". Cổng có CAPTCHA — vui lòng nhập CAPTCHA để tải.`);
      const capInput = document.querySelector('input[placeholder*="captcha" i], input[placeholder*="mã xác nhận" i], input[placeholder*="mã bảo mật" i]');
      if (capInput) capInput.focus();
      return;
    }

    if (!didClickSearch) {
      const searchBtn = Array.from(document.querySelectorAll('button, input[type="submit"], [role="button"]')).find((b) => {
        if (b.offsetParent === null) return false;
        const t = (b.textContent || b.value || b.getAttribute('aria-label') || '').trim().toLowerCase();
        return t.includes('tra cứu') || t.includes('tìm kiếm') || t === 'search' || t.includes('xem hóa đơn');
      });
      if (searchBtn) {
        didClickSearch = true;
        showToast(`PIN Invoice: Đã điền mã "${pending.code}" và tự động tra cứu...`);
        searchBtn.click();
      } else {
        showToast(`PIN Invoice: Đã điền sẵn mã tra cứu "${pending.code}".`);
      }
    }
  }

  function getElLabel(el) {
    return [
      el.textContent || '',
      el.getAttribute('aria-label') || '',
      el.getAttribute('title') || '',
      el.getAttribute('data-tooltip') || '',
      el.getAttribute('data-original-title') || ''
    ].join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function tryAutoClickDownloadOnResultPage() {
    if (didClickDownload) return true;
    if (hasCaptchaOnPage()) {
      if (!didWarnCaptcha) {
        didWarnCaptcha = true;
        showToast('PIN Invoice: Trang có CAPTCHA — vui lòng nhập CAPTCHA rồi bấm tải hóa đơn.');
        const capInput = document.querySelector('input[placeholder*="captcha" i], input[placeholder*="mã xác nhận" i], input[placeholder*="mã bảo mật" i]');
        if (capInput) capInput.focus();
      }
      return false;
    }

    const dlCandidates = Array.from(document.querySelectorAll('a, button, [role="button"], [role="menuitem"], li, span[title], i[title]'));
    const isPdfBtn = (t) =>
      t.includes('tải file pdf') ||
      t.includes('tải tệp pdf') ||
      t.includes('tải hóa đơn pdf') ||
      t.includes('tải bản thể hiện') ||
      t === 'tải pdf' ||
      t === 'download pdf' ||
      t.includes('tải xuống pdf') ||
      t.includes('tải về pdf');
    const isGeneralDlBtn = (t) =>
      t === 'tải hóa đơn' ||
      t === 'tải xuống' ||
      t === 'tải về' ||
      t === 'download' ||
      t.includes('tải hóa đơn') ||
      t.includes('tải xuống hóa đơn');

    const visibleCandidates = dlCandidates.filter((el) => {
      if (el.offsetParent === null) return false;
      const t = getElLabel(el);
      if (!t || t.length > 75) return false;
      if (t.includes('xml') && !t.includes('pdf')) return false;
      if (t.includes('in hóa đơn') && !t.includes('tải')) return false;
      return isPdfBtn(t) || isGeneralDlBtn(t);
    });

    const pdfFirst = visibleCandidates.find((el) => isPdfBtn(getElLabel(el)));
    const directPdfHref = visibleCandidates.find((el) => el.tagName === 'A' && /\.pdf(\?|$)/i.test(el.getAttribute('href') || ''));
    const targetBtn = pdfFirst || directPdfHref || visibleCandidates[0];
    if (!targetBtn) return false;

    targetBtn.click();
    setTimeout(() => {
      const subItems = Array.from(document.querySelectorAll('a, button, [role="menuitem"], li, span')).filter((el) => {
        if (el.offsetParent === null) return false;
        const t = getElLabel(el);
        return t.length <= 75 && isPdfBtn(t);
      });
      if (subItems[0] && subItems[0] !== targetBtn) {
        subItems[0].click();
      }
    }, 450);

    const isXmlBtn = (t) =>
      (t.includes('xml') && (t.includes('tải') || t.includes('download') || t === 'xml' || t.includes('file xml') || t.includes('tệp xml')));
    const xmlBtn = dlCandidates.find((el) => {
      if (el.offsetParent === null || el === targetBtn) return false;
      const t = getElLabel(el);
      return t && t.length <= 75 && isXmlBtn(t);
    });
    if (xmlBtn) {
      setTimeout(() => {
        try { xmlBtn.click(); } catch (_) {}
      }, 950);
    }

    didClickDownload = true;
    showToast(xmlBtn
      ? 'PIN Invoice: Đã tự động bấm tải PDF + XML về thư mục liên kết!'
      : 'PIN Invoice: Đã tự động bấm tải hóa đơn PDF về thư mục!');
    return true;
  }

  let attempts = 0;
  const pollTimer = setInterval(async () => {
    attempts += 1;
    await tryAutoFill();
    const done = tryAutoClickDownloadOnResultPage();
    if (done || attempts >= 20) {
      clearInterval(pollTimer);
    }
  }, 750);
})();
