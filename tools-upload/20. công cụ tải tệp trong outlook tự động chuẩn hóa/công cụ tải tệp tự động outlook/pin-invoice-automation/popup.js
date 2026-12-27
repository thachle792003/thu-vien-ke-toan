/**
 * popup.js
 * Xu ly giao dien Popup: nhan dien tab Outlook, quet nhanh email dang mo, luu vao IndexedDB va mo Dashboard.
 */
(function () {
  'use strict';

  const statusBox = document.getElementById('outlookStatusBox');
  const btnScan = document.getElementById('btnScanNow');
  const btnOpenDashboard = document.getElementById('btnOpenDashboard');
  const btnGoToScanTab = document.getElementById('btnGoToScanTab');
  const scanResultBox = document.getElementById('scanResultBox');

  let activeOutlookTabId = null;

  function setStatus(type, text) {
    statusBox.className = `alert alert-${type}`;
    statusBox.textContent = text;
  }

  function detectOutlookTabs() {
    chrome.runtime.sendMessage({ type: 'GET_OUTLOOK_TABS' }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        setStatus('danger', 'Không thể kiểm tra tab trình duyệt.');
        btnScan.disabled = true;
        return;
      }
      if (!resp.tabs || resp.tabs.length === 0) {
        setStatus(
          'warning',
          'Chưa phát hiện tab Outlook Web. Hãy mở outlook.office.com hoặc outlook.office365.com và đăng nhập hộp thư.'
        );
        btnScan.disabled = true;
        return;
      }
      const preferred = resp.tabs.find((t) => t.active) || resp.tabs[0];
      activeOutlookTabId = preferred.id;
      setStatus('success', `Đã nhận diện Outlook: ${preferred.title || preferred.url}`);
      btnScan.disabled = false;
    });
  }

  btnScan.addEventListener('click', () => {
    if (!activeOutlookTabId) return;
    btnScan.disabled = true;
    btnScan.textContent = 'Đang quét email...';
    scanResultBox.style.display = 'none';

    chrome.storage.local.get(['autoDownloadOnScan'], (st) => {
      const autoDl = Boolean(st && st.autoDownloadOnScan);
      chrome.runtime.sendMessage({ type: 'SCAN_OUTLOOK_TAB', tabId: activeOutlookTabId, autoDownload: autoDl }, async (resp) => {
      btnScan.disabled = false;
      btnScan.textContent = 'Quét email Outlook đang hiển thị';

      if (chrome.runtime.lastError || !resp || !resp.ok) {
        setStatus('danger', (resp && resp.error) || 'Không thể quét tab Outlook.');
        return;
      }

      if (!resp.activeEmailResult || !resp.activeEmailResult.ok) {
        setStatus(
          'warning',
          (resp.activeEmailResult && resp.activeEmailResult.error) ||
            'Chưa có email nào đang mở trong ngăn đọc Outlook.'
        );
        return;
      }

      const email = resp.activeEmailResult.email;
      const upsertRes = await window.PinDatabase.upsertEmail(email);
      await window.PinDatabase.addHistory({
        action: 'SCAN_OUTLOOK_POPUP',
        status: 'success',
        emailKey: email.emailKey,
        detail: `${upsertRes.isNew ? 'Quét mới' : 'Quét lại (không tạo trùng)'}: ${email.subject}`
      });

      document.getElementById('resSubject').textContent = email.subject;
      document.getElementById('resSender').textContent = `Từ: ${email.senderName} <${email.senderEmail || 'không rõ'}>`;
      document.getElementById('resDate').textContent = `Ngày nhận: ${email.receivedDateText || email.receivedAt}`;

      const badge = document.getElementById('resBadge');
      if (email.detection && email.detection.isInvoiceCandidate) {
        badge.className = 'badge badge-success';
        badge.textContent = 'Có khả năng là Hóa đơn';
      } else {
        badge.className = 'badge badge-muted';
        badge.textContent = 'Email thường';
      }

      const attNames = (email.attachments || []).map((a) => `${a.name} (${a.format.toUpperCase()})`);
      document.getElementById('resAttachments').textContent = attNames.length
        ? `Tệp đính kèm: ${attNames.join(', ')}`
        : 'Tệp đính kèm: Không phát hiện';

      const invLinks = (email.detection && email.detection.classifiedLinks || [])
        .filter((l) => l.category === 'direct_file_link' || l.category === 'invoice_portal_link');
      document.getElementById('resLinks').textContent = invLinks.length
        ? `Link hóa đơn (${invLinks.length}): ${invLinks.map((l) => l.domain).join(', ')}`
        : 'Link hóa đơn: Không có';

      scanResultBox.style.display = 'block';
      setStatus(
        'success',
        upsertRes.isNew
          ? 'Đã quét và lưu email mới vào danh sách.'
          : 'Email đã tồn tại — đã cập nhật (không tạo bản ghi trùng).'
      );
      });
    });
  });

  function openDashboard(hash = '') {
    chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD', hash });
  }

  btnOpenDashboard.addEventListener('click', () => openDashboard('overview'));
  btnGoToScanTab.addEventListener('click', () => openDashboard('scan'));

  detectOutlookTabs();
})();
