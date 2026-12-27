/**
 * content-outlook.js
 * Content script chay tren Outlook Web, nhan lenh tu Popup/Dashboard/Background.
 */
(function () {
  'use strict';

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === 'PING_OUTLOOK') {
      const readiness = window.PinOutlookAdapter
        ? window.PinOutlookAdapter.detectReadiness()
        : { ready: false, reason: 'Adapter chưa được nạp.' };
      sendResponse({
        ok: true,
        isOutlook: window.PinOutlookAdapter ? window.PinOutlookAdapter.isOutlookPage() : false,
        url: window.location.href,
        title: document.title,
        readiness
      });
      return false;
    }

    if (message.type === 'GET_OUTLOOK_FOLDERS') {
      const folders = window.PinOutlookAdapter ? window.PinOutlookAdapter.getAccessibleFolders() : [];
      const activeFolder = window.PinOutlookAdapter ? window.PinOutlookAdapter.detectActiveFolder() : 'Inbox';
      sendResponse({ ok: true, folders, activeFolder });
      return false;
    }

    if (message.type === 'SWITCH_OUTLOOK_FOLDER') {
      window.PinOutlookAdapter.switchOutlookFolder(message.folderName)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, reason: err.message }));
      return true;
    }

    if (message.type === 'SCAN_OUTLOOK_VIEW') {
      try {
        const readiness = window.PinOutlookAdapter.detectReadiness();
        const activeResult = window.PinOutlookAdapter.readActiveEmail();
        const visibleList = window.PinOutlookAdapter.readVisibleEmailList(40);
        const folders = window.PinOutlookAdapter.getAccessibleFolders();

        let classifiedActive = null;
        if (activeResult.ok && activeResult.email) {
          classifiedActive = window.PinInvoiceDetector.classifyEmail(activeResult.email);
        }

        sendResponse({
          ok: true,
          readiness,
          folders,
          activeEmailResult: activeResult.ok
            ? { ok: true, email: classifiedActive }
            : { ok: false, error: activeResult.error },
          visibleList
        });
      } catch (err) {
        sendResponse({
          ok: false,
          error: `Lỗi khi đọc giao diện Outlook: ${err.message}`
        });
      }
      return false;
    }

    if (message.type === 'BATCH_SCAN_OUTLOOK') {
      window.PinOutlookAdapter.batchScanVisibleEmails(message.options || {})
        .then((res) => {
          if (!res.ok) {
            sendResponse(res);
            return;
          }
          const classified = res.emails.map((em) => window.PinInvoiceDetector.classifyEmail(em));
          sendResponse({
            ok: true,
            folderName: res.folderName,
            scannedCount: classified.length,
            emails: classified
          });
        })
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (message.type === 'OPEN_EMAIL_IN_OUTLOOK') {
      window.PinOutlookAdapter.openEmailInOutlook(message.meta || {})
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, reason: err.message }));
      return true;
    }

    if (message.type === 'COMPOSE_OUTLOOK_REPLY') {
      window.PinOutlookAdapter.composeReplyInOutlook(message.replyBodyText || '')
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, reason: err.message }));
      return true;
    }

    if (message.type === 'OPEN_AND_DOWNLOAD_EMAIL') {
      window.PinOutlookAdapter.openEmailAndDownload(message.meta || {})
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, reason: err.message }));
      return true;
    }

    if (message.type === 'TRIGGER_OUTLOOK_DOWNLOAD') {
      window.PinOutlookAdapter.triggerAttachmentDownload()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, reason: err.message }));
      return true;
    }

    if (message.type === 'DIAGNOSE_OUTLOOK_DOM') {
      try {
        const diag = window.PinOutlookAdapter && window.PinOutlookAdapter.diagnoseOutlookDom
          ? window.PinOutlookAdapter.diagnoseOutlookDom()
          : { ok: false, error: 'Chưa nạp hàm diagnoseOutlookDom.' };
        sendResponse(diag);
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return false;
    }

    if (message.type === 'FETCH_OUTLOOK_ATTACHMENT') {
      window.PinOutlookAdapter.tryFetchAttachmentBlob(message.attachment)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, reason: err.message }));
      return true;
    }

    return false;
  });
})();
