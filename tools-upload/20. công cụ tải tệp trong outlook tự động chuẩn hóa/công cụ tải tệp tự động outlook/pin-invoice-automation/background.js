/**
 * background.js
 * Service Worker dieu phoi Popup/Dashboard, tab Outlook Web, checkpoint quet va bat tep dinh kem qua chrome.downloads.
 */
'use strict';

const OUTLOOK_URL_PATTERNS = [
  'https://outlook.office.com/*',
  'https://outlook.office365.com/*',
  'https://outlook.live.com/*',
  'https://outlook.cloud.microsoft/*'
];

let lastActiveEmailContext = { emailKey: '', receivedAt: '' };
let lastToolTriggerAt = 0;
const seenDownloadIds = new Set();
const trackedPortalTabs = new Map(); // tabId -> { emailKey, receivedAt, domain }
const outlookTabIds = new Set();
let swStateHydrated = false;
let swStatePromise = null;

function getSessionStorage() {
  return (chrome.storage && (chrome.storage.session || chrome.storage.local)) || null;
}

function persistSwState() {
  const st = getSessionStorage();
  if (!st) return;
  try {
    st.set({
      pinSwState: {
        lastActiveEmailContext,
        lastToolTriggerAt,
        trackedPortalTabs: Array.from(trackedPortalTabs.entries()),
        outlookTabIds: Array.from(outlookTabIds)
      }
    });
  } catch (_) {}
}

async function ensureSwStateLoaded() {
  if (swStateHydrated) return;
  if (swStatePromise) return swStatePromise;
  swStatePromise = (async () => {
    try {
      const st = getSessionStorage();
      if (st) {
        const data = await st.get(['pinSwState']);
        const s = data && data.pinSwState;
        if (s) {
          if (s.lastActiveEmailContext) lastActiveEmailContext = s.lastActiveEmailContext;
          if (typeof s.lastToolTriggerAt === 'number') lastToolTriggerAt = Math.max(lastToolTriggerAt, s.lastToolTriggerAt);
          if (Array.isArray(s.trackedPortalTabs)) {
            s.trackedPortalTabs.forEach(([tid, ctx]) => {
              if (tid && !trackedPortalTabs.has(tid)) trackedPortalTabs.set(tid, ctx);
            });
          }
          if (Array.isArray(s.outlookTabIds)) {
            s.outlookTabIds.forEach((tid) => { if (tid) outlookTabIds.add(tid); });
          }
        }
      }
      if (!cachedPortalSubfolder && chrome.storage && chrome.storage.local) {
        const localData = await chrome.storage.local.get(['portalDownloadSubfolder']);
        if (localData && typeof localData.portalDownloadSubfolder === 'string') {
          cachedPortalSubfolder = localData.portalDownloadSubfolder.trim().replace(/[\\/:*?"<>|]/g, '');
        }
      }
    } catch (_) {
    } finally {
      swStateHydrated = true;
    }
  })();
  return swStatePromise;
}
const frameCaptureBuffer = new Map(); // frameId -> { tabId, frameIndex, dataUrl, rowCount, capturedAt }
const emailSnapshotBuffer = new Map(); // emailKey -> { tabId, emailKey, subject, attachmentCount, dataUrl, byteSize, capturedAt }

async function findOutlookTabs() {
  return chrome.tabs.query({ url: OUTLOOK_URL_PATTERNS });
}

async function ensureContentScripts(tabId) {
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: 'PING_OUTLOOK' });
    if (ping && ping.ok) return true;
  } catch (_) {
    // Content script chua duoc nap
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['outlook-locator.js', 'outlook-adapter.js', 'invoice-detector.js', 'content-outlook.js']
  });
  return true;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function notifyDashboard(payload) {
  try {
    await chrome.runtime.sendMessage(payload);
  } catch (_) {
    if (chrome.storage && chrome.storage.local) {
      const existing = (await chrome.storage.local.get('pinPendingCapturedFiles')).pinPendingCapturedFiles || [];
      existing.push(payload);
      await chrome.storage.local.set({ pinPendingCapturedFiles: existing.slice(-40) });
    }
  }
}

function extractHostFromUrl(url) {
  try {
    if (!url || !/^https?:/i.test(url)) return '';
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch (_) {
    return '';
  }
}

function registerTrackedPortalTab(tabId, ctx) {
  if (!tabId || tabId < 0) return;
  const prev = trackedPortalTabs.get(tabId) || {};
  const domains = new Set(Array.isArray(prev.domains) ? prev.domains : (prev.domain ? [prev.domain] : []));
  if (ctx && ctx.domain) domains.add(String(ctx.domain).replace(/^www\./i, '').toLowerCase());
  if (ctx && Array.isArray(ctx.domains)) ctx.domains.forEach((d) => d && domains.add(String(d).replace(/^www\./i, '').toLowerCase()));
  const domainList = Array.from(domains).filter(Boolean);
  trackedPortalTabs.set(tabId, {
    emailKey: (ctx && ctx.emailKey) || prev.emailKey || lastActiveEmailContext.emailKey || '',
    receivedAt: (ctx && ctx.receivedAt) || prev.receivedAt || lastActiveEmailContext.receivedAt || '',
    domain: (ctx && ctx.domain) ? String(ctx.domain).replace(/^www\./i, '').toLowerCase() : (prev.domain || domainList[0] || ''),
    domains: domainList
  });
}

if (chrome.tabs && chrome.tabs.onCreated) {
  chrome.tabs.onCreated.addListener(async (tab) => {
    await ensureSwStateLoaded();
    if (!tab || !tab.id) return;
    const pendingOrUrl = tab.pendingUrl || tab.url || '';
    const host = extractHostFromUrl(pendingOrUrl);
    if (tab.openerTabId && trackedPortalTabs.has(tab.openerTabId)) {
      registerTrackedPortalTab(tab.id, { ...trackedPortalTabs.get(tab.openerTabId), domain: host || trackedPortalTabs.get(tab.openerTabId).domain });
      persistSwState();
    } else if (tab.openerTabId && outlookTabIds.has(tab.openerTabId) && pendingOrUrl && !/outlook\.|office\.|office365\.|live\.com|microsoft\./i.test(pendingOrUrl)) {
      if (PORTAL_SOURCE_RE.test(pendingOrUrl) || (Date.now() - lastToolTriggerAt) < 120000) {
        registerTrackedPortalTab(tab.id, { domain: host });
        persistSwState();
      }
    }
  });
}
if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    const newUrl = changeInfo.url || (changeInfo.status === 'complete' && tab && tab.url) || '';
    if (!newUrl || !/^https?:/i.test(newUrl)) return;
    await ensureSwStateLoaded();
    const host = extractHostFromUrl(newUrl);
    if (!host) return;
    if (trackedPortalTabs.has(tabId)) {
      const existing = trackedPortalTabs.get(tabId);
      if (!existing.domains || !existing.domains.includes(host) || existing.domain !== host) {
        registerTrackedPortalTab(tabId, { ...existing, domain: host });
        persistSwState();
      }
      return;
    }
    if (!outlookTabIds.has(tabId) && !/outlook\.|office\.|office365\.|live\.com|microsoft\./i.test(host) && PORTAL_SOURCE_RE.test(newUrl)) {
      registerTrackedPortalTab(tabId, { domain: host });
      persistSwState();
    }
  });
}
if (chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    let changed = false;
    if (trackedPortalTabs.delete(tabId)) changed = true;
    if (outlookTabIds.delete(tabId)) changed = true;
    if (changed) persistSwState();
  });
}

let cachedPortalSubfolder = '';
if (chrome.storage && chrome.storage.local) {
  chrome.storage.local.get(['portalDownloadSubfolder'], (res) => {
    if (res && typeof res.portalDownloadSubfolder === 'string') {
      cachedPortalSubfolder = res.portalDownloadSubfolder.trim().replace(/[\\/:*?"<>|]/g, '');
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.portalDownloadSubfolder) {
      cachedPortalSubfolder = String(changes.portalDownloadSubfolder.newValue || '').trim().replace(/[\\/:*?"<>|]/g, '');
    }
  });
}

const PORTAL_SOURCE_RE = /meinvoice\.vn|viettel\.vn|sinvoice|vinvoice|ehoadon\.vn|bkav\.com\.vn|bkavca\.vn|vnpt-invoice\.com\.vn|vnpt-invoice\.vn|vnpt\.com\.vn|fpt\.com\.vn|easyinvoice\.vn|easyinvoice\.com\.vn|softdreams\.vn|minvoice\.vn|gdt\.gov\.vn|hoadondientu|tracuuhoadon|hilo\.com\.vn|hiloinvoice\.vn|equanlyhoadon\.vn|abcsys\.vn|thaison|einvoice|bkav|cyberbill|efy|ihoadon|wininvoice|vin-hoadon|vinhoadon|xuathoadon|newca|newhoadon|matbao\.in|icorp|smartsign|smartvas|fastinvoice|fast\.com\.vn|bravo\.com\.vn|mobifoneinvoice|cmcinvoice|ts24\.com\.vn|evat\.vn|evat\.com\.vn|tax24\.com\.vn|vnpayinvoice|hoadon30s|vietinvoice|nacencomm|ca2\.vn|safeca|(?:^|[/.])(?:hddt|hoadon|hoa-don|einvoice|ehoadon|e-invoice|tracuu-hoadon)(?:[./-]|$)|(?:downloadpdf|downloadxml|download_invoice|tai-hoa-don|taihoadon|xemhoadon|tra-cuu-hoa-don)/i;

function isDownloadFromToolOrPortal(item, dlUrl, refUrl) {
  const combinedUrls = `${dlUrl} ${refUrl}`;
  let isTrackedPortal = Boolean(item && item.tabId && trackedPortalTabs.has(item.tabId));
  if (!isTrackedPortal) {
    for (const ctx of trackedPortalTabs.values()) {
      const domains = Array.isArray(ctx.domains) && ctx.domains.length ? ctx.domains : (ctx.domain ? [ctx.domain] : []);
      if (domains.some((d) => d && (dlUrl.includes(d) || refUrl.includes(d)))) {
        isTrackedPortal = true;
        break;
      }
    }
  }
  if (!isTrackedPortal && PORTAL_SOURCE_RE.test(combinedUrls)) {
    isTrackedPortal = true;
  }
  const withinToolWindow = (Date.now() - lastToolTriggerAt) < 120000;
  const fromKnownOutlookTab = Boolean(item && item.tabId && outlookTabIds.has(item.tabId));
  const matchesOutlookUrl = /outlook|office|office365|office\.net|live\.com|sharepoint|graph\.microsoft|substrate|microsoft|attachments|blob\.core\.windows\.net|^blob:/i.test(combinedUrls);
  const isFromToolDownload = withinToolWindow && (fromKnownOutlookTab || matchesOutlookUrl || (item && item.tabId === -1 && trackedPortalTabs.size > 0 && /^blob:/i.test(dlUrl)));
  return { isTrackedPortal, isFromToolDownload };
}

if (chrome.downloads && chrome.downloads.onDeterminingFilename) {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    (async () => {
      try {
        await ensureSwStateLoaded();
        if (!cachedPortalSubfolder || !item || !item.filename) {
          suggest();
          return;
        }
        const rawName = String(item.filename || '');
        const baseName = rawName.split(/[/\\]/).pop() || '';
        if (!/\.(pdf|xml|zip|xlsx|xls)$/i.test(baseName)) {
          suggest();
          return;
        }
        const dlUrl = item.finalUrl || item.url || '';
        const refUrl = item.referrer || '';
        const { isTrackedPortal, isFromToolDownload } = isDownloadFromToolOrPortal(item, dlUrl, refUrl);
        if (!isTrackedPortal && !isFromToolDownload) {
          suggest();
          return;
        }
        const normalizedPrefix = `${cachedPortalSubfolder}/`.toLowerCase();
        if (rawName.replace(/\\/g, '/').toLowerCase().startsWith(normalizedPrefix)) {
          suggest();
          return;
        }
        suggest({ filename: `${cachedPortalSubfolder}/${baseName}`, conflictAction: 'overwrite' });
      } catch (_) {
        try { suggest(); } catch (_2) {}
      }
    })();
    return true;
  });
}

if (chrome.downloads && chrome.downloads.onChanged) {
  chrome.downloads.onChanged.addListener((delta) => {
    if (!delta || !delta.state || delta.state.current !== 'complete') return;
    if (seenDownloadIds.has(delta.id)) return;
    seenDownloadIds.add(delta.id);

    chrome.downloads.search({ id: delta.id }, async (items) => {
      await ensureSwStateLoaded();
      const item = items && items[0];
      if (!item) return;

      const filePath = item.filename || '';
      const baseName = filePath.split(/[/\\]/).pop() || 'invoice.pdf';
      if (!/\.(xml|pdf|zip|xlsx|xls)$/i.test(baseName)) return;

      const dlUrl = item.finalUrl || item.url || '';
      const refUrl = item.referrer || '';
      const { isTrackedPortal, isFromToolDownload } = isDownloadFromToolOrPortal(item, dlUrl, refUrl);
      if (!isTrackedPortal && !isFromToolDownload) return;

      let matchedPortalTabId = (item.tabId && trackedPortalTabs.has(item.tabId)) ? item.tabId : null;
      let portalCtx = matchedPortalTabId ? trackedPortalTabs.get(matchedPortalTabId) : null;
      if (!portalCtx) {
        for (const [tabId, ctx] of trackedPortalTabs.entries()) {
          if (ctx.domain && (dlUrl.includes(ctx.domain) || refUrl.includes(ctx.domain))) {
            matchedPortalTabId = tabId;
            portalCtx = ctx;
            break;
          }
        }
      }
      const targetEmailKey = (portalCtx && portalCtx.emailKey) || lastActiveEmailContext.emailKey || '';
      const targetReceivedAt = (portalCtx && portalCtx.receivedAt) || lastActiveEmailContext.receivedAt || new Date().toISOString();

      try {
        if (dlUrl.startsWith('blob:')) throw new Error('blob_url');
        const resp = await fetch(dlUrl, { credentials: 'include' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const buf = await resp.arrayBuffer();
        notifyDashboard({
          type: 'AUTO_CAPTURED_FILE',
          fileName: baseName,
          base64: arrayBufferToBase64(buf),
          emailKey: targetEmailKey,
          receivedAt: targetReceivedAt,
          downloadId: delta.id
        });
      } catch (err) {
        let fetchedInPage = false;
        try {
          let activeTab = null;
          if (matchedPortalTabId) {
            try { activeTab = await chrome.tabs.get(matchedPortalTabId); } catch (_) {}
          }
          if (!activeTab && item.tabId) {
            try { activeTab = await chrome.tabs.get(item.tabId); } catch (_) {}
          }
          if (!activeTab) {
            const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            activeTab = activeTabs && activeTabs[0];
          }
          if (!activeTab) {
            const tabs = await findOutlookTabs();
            activeTab = tabs.find((t) => t.active) || tabs[0];
          }
          if (activeTab && dlUrl) {
            const [{ result: pageB64 }] = await chrome.scripting.executeScript({
              target: { tabId: activeTab.id },
              func: async (u) => {
                try {
                  const r = await fetch(u, { credentials: 'include' });
                  if (!r.ok) return null;
                  const b = await r.arrayBuffer();
                  const bytes = new Uint8Array(b);
                  let bin = '';
                  for (let i = 0; i < bytes.length; i += 0x8000) {
                    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
                  }
                  return btoa(bin);
                } catch (_) {
                  return null;
                }
              },
              args: [dlUrl]
            });
            if (pageB64) {
              fetchedInPage = true;
              notifyDashboard({
                type: 'AUTO_CAPTURED_FILE',
                fileName: baseName,
                base64: pageB64,
                emailKey: targetEmailKey,
                receivedAt: targetReceivedAt,
                downloadId: delta.id
              });
            }
          }
        } catch (_) {
          // Ignore page fetch failure
        }
        if (!fetchedInPage) {
          notifyDashboard({
            type: 'AUTO_CAPTURED_FILE_FROM_DOWNLOADS',
            fileName: baseName,
            downloadPath: filePath,
            emailKey: targetEmailKey,
            receivedAt: targetReceivedAt,
            downloadId: delta.id,
            reason: err.message
          });
        }
      }
    });
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'PING_PORTAL_TAB') {
    const senderTabId = _sender && _sender.tab && _sender.tab.id;
    const senderUrl = (_sender && _sender.tab && _sender.tab.url) || '';
    const domain = (message.domain || extractHostFromUrl(senderUrl) || '').replace(/^www\./i, '').toLowerCase();
    if (senderTabId) {
      registerTrackedPortalTab(senderTabId, { domain });
      persistSwState();
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'OPEN_PORTAL_FOR_EMAIL') {
    lastToolTriggerAt = Date.now();
    if (message.emailContext) {
      lastActiveEmailContext = message.emailContext;
    }
    chrome.tabs.create({ url: message.url, active: true }, (tab) => {
      if (tab && tab.id) {
        const initHost = extractHostFromUrl(message.url) || (message.domain || '');
        registerTrackedPortalTab(tab.id, {
          emailKey: (message.emailContext && message.emailContext.emailKey) || '',
          receivedAt: (message.emailContext && message.emailContext.receivedAt) || new Date().toISOString(),
          domain: initHost
        });
        persistSwState();
        const injectedUrls = new Set();
        const onTabUpdated = (tabId, info, updatedTab) => {
          if (tabId === tab.id && info.status === 'complete') {
            const curUrl = (updatedTab && updatedTab.url) || '';
            if (!injectedUrls.has(curUrl)) {
              injectedUrls.add(curUrl);
              const curHost = extractHostFromUrl(curUrl);
              if (curHost) {
                registerTrackedPortalTab(tabId, { domain: curHost });
                persistSwState();
              }
              chrome.scripting.executeScript({ target: { tabId }, files: ['portal-helper.js'] }).catch(() => {});
            }
          }
        };
        if (chrome.tabs.onUpdated) {
          chrome.tabs.onUpdated.addListener(onTabUpdated);
          setTimeout(() => {
            try { chrome.tabs.onUpdated.removeListener(onTabUpdated); } catch (_) {}
          }, 30000);
        }
      }
      sendResponse({ ok: true, tabId: tab ? tab.id : null });
    });
    return true;
  }

  if (message.type === 'SET_ACTIVE_EMAIL_CONTEXT') {
    lastToolTriggerAt = Date.now();
    if (message.emailContext) {
      lastActiveEmailContext = message.emailContext;
    }
    persistSwState();
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'CAPTURE_OUTLOOK_FRAME') {
    const frameId = `f_${Date.now()}_${message.frameIndex || 0}`;
    sendResponse({ ok: true, frameId, captured: false, byteSize: 0 });
    return false;
  }

  if (message.type === 'CAPTURE_EMAIL_SNAPSHOT') {
    sendResponse({ ok: true, emailKey: message.emailKey || '', captured: false, byteSize: 0 });
    return false;
  }

  if (message.type === 'RELEASE_EMAIL_SNAPSHOT') {
    const keys = Array.isArray(message.emailKeys) ? message.emailKeys : (message.emailKey ? [message.emailKey] : []);
    if (message.clearAll) {
      emailSnapshotBuffer.clear();
    } else {
      keys.forEach((k) => emailSnapshotBuffer.delete(k));
    }
    sendResponse({ ok: true, remainingEmailSnapshots: emailSnapshotBuffer.size });
    return false;
  }

  if (message.type === 'RELEASE_OUTLOOK_FRAME') {
    const frameId = message.frameId;
    if (frameId && frameCaptureBuffer.has(frameId)) {
      frameCaptureBuffer.delete(frameId);
    }
    sendResponse({ ok: true, remainingBuffered: frameCaptureBuffer.size });
    return false;
  }

  if (message.type === 'FRAME_SCAN_PROGRESS') {
    notifyDashboard({
      type: 'FRAME_SCAN_PROGRESS',
      frameIndex: message.frameIndex,
      totalInFrame: message.totalInFrame,
      doneInFrame: message.doneInFrame,
      scannedTotal: message.scannedTotal,
      released: Boolean(message.released),
      captured: Boolean(message.captured),
      byteSize: message.byteSize || 0
    });
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'SCAN_CHECKPOINT_UPDATE') {
    if (chrome.storage && chrome.storage.local && message.checkpoint) {
      chrome.storage.local.set({ pinScanCheckpoint: message.checkpoint });
    }
    return false;
  }

  if (message.type === 'GET_SCAN_CHECKPOINT') {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.get('pinScanCheckpoint', (data) => {
        sendResponse({ ok: true, checkpoint: data.pinScanCheckpoint || null });
      });
      return true;
    }
    sendResponse({ ok: true, checkpoint: null });
    return false;
  }

  if (message.type === 'CLEAR_SCAN_CHECKPOINT') {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.remove('pinScanCheckpoint', () => sendResponse({ ok: true }));
      return true;
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'GET_OUTLOOK_TABS') {
    findOutlookTabs()
      .then((tabs) => {
        sendResponse({
          ok: true,
          tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, active: t.active }))
        });
      })
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'GET_OUTLOOK_FOLDERS') {
    (async () => {
      try {
        const tabs = await findOutlookTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, error: 'Không tìm thấy tab Outlook Web nào đang mở.' });
          return;
        }
        const targetTabId = (tabs.find((t) => t.active) || tabs[0]).id;
        await ensureContentScripts(targetTabId);
        const res = await chrome.tabs.sendMessage(targetTabId, { type: 'GET_OUTLOOK_FOLDERS' });
        sendResponse(res);
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'SCAN_OUTLOOK_TAB') {
    if (chrome.action) chrome.action.setBadgeText({ text: '' });
    (async () => {
      try {
        let targetTabId = message.tabId;
        if (!targetTabId) {
          const tabs = await findOutlookTabs();
          if (tabs.length === 0) {
            sendResponse({ ok: false, error: 'Không tìm thấy tab Outlook Web nào đang mở.' });
            return;
          }
          const activeTab = tabs.find((t) => t.active) || tabs[0];
          targetTabId = activeTab.id;
        }

        await ensureContentScripts(targetTabId);
        const result = await chrome.tabs.sendMessage(targetTabId, { type: 'SCAN_OUTLOOK_VIEW' });

        if (result && result.activeEmailResult && result.activeEmailResult.ok) {
          const em = result.activeEmailResult.email;
          lastActiveEmailContext = { emailKey: em.emailKey, receivedAt: em.receivedAt };

          if (message.autoDownload && em.attachments && em.attachments.length > 0) {
            const dlTrigger = await chrome.tabs.sendMessage(targetTabId, {
              type: 'TRIGGER_OUTLOOK_DOWNLOAD'
            });
            result.downloadTriggerResult = dlTrigger;
          }
        }

        sendResponse({ ...result, tabId: targetTabId });
      } catch (err) {
        sendResponse({
          ok: false,
          error: `Không thể kết nối tới tab Outlook: ${err.message}. Hãy tải lại trang Outlook (F5) rồi thử lại.`
        });
      }
    })();
    return true;
  }

  if (message.type === 'BATCH_SCAN_OUTLOOK_TAB') {
    (async () => {
      try {
        let targetTabId = message.tabId;
        if (!targetTabId) {
          const tabs = await findOutlookTabs();
          if (tabs.length === 0) {
            sendResponse({ ok: false, error: 'Không tìm thấy tab Outlook Web đang mở.' });
            return;
          }
          const activeTab = tabs.find((t) => t.active) || tabs[0];
          targetTabId = activeTab.id;
        }
        await ensureContentScripts(targetTabId);
        const result = await chrome.tabs.sendMessage(targetTabId, {
          type: 'BATCH_SCAN_OUTLOOK',
          options: message.options || {}
        });
        sendResponse({ ...result, tabId: targetTabId });
      } catch (err) {
        sendResponse({ ok: false, error: `Lỗi quét hàng loạt: ${err.message}` });
      }
    })();
    return true;
  }

  if (message.type === 'OPEN_EMAIL_IN_OUTLOOK_TAB') {
    (async () => {
      try {
        const tabs = await findOutlookTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, reason: 'Không tìm thấy tab Outlook đang mở.' });
          return;
        }
        const targetTab = tabs.find((t) => t.active) || tabs[0];
        await ensureContentScripts(targetTab.id);
        const res = await chrome.tabs.sendMessage(targetTab.id, {
          type: 'OPEN_EMAIL_IN_OUTLOOK',
          meta: message.meta || {}
        });
        if (res && res.ok && message.focusTab) {
          await chrome.tabs.update(targetTab.id, { active: true });
        }
        sendResponse(res);
      } catch (err) {
        sendResponse({ ok: false, reason: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'DOWNLOAD_EMAIL_BY_META' || message.type === 'DOWNLOAD_EMAIL_FROM_OUTLOOK') {
    lastToolTriggerAt = Date.now();
    (async () => {
      try {
        const tabs = await findOutlookTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, reason: 'Không tìm thấy tab Outlook đang mở.' });
          return;
        }
        const targetTabId = (tabs.find((t) => t.active) || tabs[0]).id;
        outlookTabIds.add(targetTabId);
        lastToolTriggerAt = Date.now();
        if (message.emailContext) lastActiveEmailContext = message.emailContext;
        persistSwState();
        await ensureContentScripts(targetTabId);
        const res = await chrome.tabs.sendMessage(targetTabId, {
          type: 'OPEN_AND_DOWNLOAD_EMAIL',
          meta: message.meta || {}
        });
        sendResponse(res);
      } catch (err) {
        sendResponse({ ok: false, reason: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'TRIGGER_DOWNLOAD_ON_TAB') {
    (async () => {
      try {
        const tabs = await findOutlookTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, reason: 'Không tìm thấy tab Outlook.' });
          return;
        }
        const targetTabId = message.tabId || (tabs.find((t) => t.active) || tabs[0]).id;
        outlookTabIds.add(targetTabId);
        lastToolTriggerAt = Date.now();
        if (message.emailContext) lastActiveEmailContext = message.emailContext;
        persistSwState();
        await ensureContentScripts(targetTabId);
        const res = await chrome.tabs.sendMessage(targetTabId, { type: 'TRIGGER_OUTLOOK_DOWNLOAD' });
        sendResponse(res);
      } catch (err) {
        sendResponse({ ok: false, reason: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'FETCH_ATTACHMENT_FROM_TAB') {
    (async () => {
      try {
        await ensureContentScripts(message.tabId);
        const result = await chrome.tabs.sendMessage(message.tabId, {
          type: 'FETCH_OUTLOOK_ATTACHMENT',
          attachment: message.attachment
        });
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, reason: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'DOWNLOAD_DIRECT_URL') {
    (async () => {
      try {
        const resp = await fetch(message.url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const buf = await resp.arrayBuffer();
        sendResponse({ ok: true, base64: arrayBufferToBase64(buf) });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'COMPOSE_REPLY_ON_TAB') {
    (async () => {
      try {
        const tabs = await findOutlookTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, reason: 'Không tìm thấy tab Outlook đang mở.' });
          return;
        }
        const targetTabId = message.tabId || (tabs.find((t) => t.active) || tabs[0]).id;
        await ensureContentScripts(targetTabId);
        const res = await chrome.tabs.sendMessage(targetTabId, {
          type: 'COMPOSE_OUTLOOK_REPLY',
          replyBodyText: message.replyBodyText || ''
        });
        sendResponse(res);
      } catch (err) {
        sendResponse({ ok: false, reason: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'CLEANUP_CHROME_DOWNLOAD') {
    const dlId = Number(message.downloadId);
    if (dlId && chrome.downloads) {
      (async () => {
        await ensureSwStateLoaded();
        chrome.downloads.search({ id: dlId }, (items) => {
          const item = items && items[0];
          const normPath = String((item && item.filename) || '').replace(/\\/g, '/').toLowerCase();
          const subNorm = cachedPortalSubfolder ? `/${cachedPortalSubfolder.toLowerCase()}/` : '';
          const alreadyInLinkedFolder = Boolean(subNorm && normPath.includes(subNorm));
          if (alreadyInLinkedFolder && !message.forceRemove) {
            chrome.downloads.erase({ id: dlId }, () => { void chrome.runtime.lastError; });
          } else {
            chrome.downloads.removeFile(dlId, () => {
              void chrome.runtime.lastError;
              chrome.downloads.erase({ id: dlId }, () => { void chrome.runtime.lastError; });
            });
          }
        });
      })();
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'CLEAR_SESSION_CONTEXT') {
    lastActiveEmailContext = { emailKey: '', receivedAt: '' };
    lastToolTriggerAt = 0;
    trackedPortalTabs.clear();
    outlookTabIds.clear();
    seenDownloadIds.clear();
    persistSwState();
    if (chrome.action && chrome.action.setBadgeText) {
      chrome.action.setBadgeText({ text: '' });
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'DIAGNOSE_OUTLOOK_DOM') {
    (async () => {
      try {
        const tabs = await findOutlookTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, error: 'Không tìm thấy tab Outlook Web nào đang mở.' });
          return;
        }
        const targetTab = tabs.find((t) => t.active) || tabs[0];
        await ensureContentScripts(targetTab.id);
        const res = await chrome.tabs.sendMessage(targetTab.id, { type: 'DIAGNOSE_OUTLOOK_DOM' });
        sendResponse(res || { ok: false, error: 'Không nhận được phản hồi từ tab Outlook.' });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'SET_DAILY_REMINDER') {
    configureDailyAlarms(Boolean(message.enabled));
    sendResponse({ ok: true, enabled: Boolean(message.enabled) });
    return false;
  }

  if (message.type === 'OPEN_DASHBOARD') {
    const url = chrome.runtime.getURL('dashboard.html') + (message.hash ? `#${message.hash}` : '');
    chrome.tabs.create({ url }, (tab) => {
      sendResponse({ ok: true, tabId: tab ? tab.id : null });
    });
    return true;
  }

  return false;
});

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === 'pin_daily_scan_morning' || alarm.name === 'pin_daily_scan_afternoon') {
      chrome.action.setBadgeText({ text: 'QUÉT' });
      chrome.action.setBadgeBackgroundColor({ color: '#d97706' });
    }
    if (alarm.name === 'pin_auto_detect_new_emails') {
      try {
        const tabs = await findOutlookTabs();
        if (tabs.length === 0) return;
        const tabId = (tabs.find((t) => t.active) || tabs[0]).id;
        await ensureContentScripts(tabId);
        const view = await chrome.tabs.sendMessage(tabId, { type: 'SCAN_OUTLOOK_VIEW' });
        const list = (view && view.visibleList) || [];
        const newCount = list.filter((it) => it.isUnread && it.hasAttachmentHint).length;
        if (newCount > 0) {
          chrome.action.setBadgeText({ text: String(newCount) });
          chrome.action.setBadgeBackgroundColor({ color: '#0ea5e9' });
        }
      } catch (_) {
        // Silent when tab is busy
      }
    }
  });
  chrome.alarms.create('pin_auto_detect_new_emails', { periodInMinutes: 15 });
}

function configureDailyAlarms(enabled) {
  if (!chrome.alarms) return;
  chrome.alarms.clear('pin_daily_scan_morning');
  chrome.alarms.clear('pin_daily_scan_afternoon');
  if (!enabled) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  const now = new Date();
  const nextAt = (h, m) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  };
  chrome.alarms.create('pin_daily_scan_morning', { when: nextAt(9, 0), periodInMinutes: 1440 });
  chrome.alarms.create('pin_daily_scan_afternoon', { when: nextAt(16, 30), periodInMinutes: 1440 });
}
