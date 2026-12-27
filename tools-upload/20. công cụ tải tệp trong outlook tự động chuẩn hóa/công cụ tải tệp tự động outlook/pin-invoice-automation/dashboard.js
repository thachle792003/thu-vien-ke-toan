/**
 * dashboard.js
 * Bo dieu khien chinh cua PIN Invoice Automation Dashboard (Outlook Integrated + Smart Matching + Reconciliation).
 */
(function () {
  'use strict';

  const state = {
    emails: [],
    invoices: [],
    vendors: [],
    mappings: [],
    history: [],
    outlookFolders: [],
    selectedFolderPaths: [],
    showSystemFolders: false,
    rootDirHandle: null,
    downloadsDirHandle: null,
    customInvoiceDirHandle: null,
    autoDlDirHandle: null,
    normalizedResults: [],
    autoDlFolderFiles: [],
    folderPerm: { status: 'not_configured', granted: false, message: '' },
    autoDlFolderPerm: { status: 'not_configured', granted: false, message: '' },
    autoDownloadOnScan: false,
    companyProfile: { mst: '', name: '', dailyReminder: false, geminiApiKey: '', geminiModel: 'gemini-2.5-flash' },
    invoicePage: 1,
    invoicePageSize: 50,
    namingConfig: { fileTemplate: '{TEN_NCC}_{NGAY_HD}_HD_{SO_HD}', zipTemplate: '{MST}_{TEN_NCC}_{NAM}_{THANG}' },
    scanCheckpoint: null,
    outlookUi: {
      folder: 'ALL',
      vendorFolder: '',
      filter: 'all',
      search: '',
      date: '',
      selectedEmailKey: '',
      toolsScope: 'email',
      checkedEmailKeys: [],
      previewHtml: '',
      viewMode: 'workflow',
      wfFilter: 'all',
      selectedGroupKey: '',
      skipDownloaded: true
    },
    reconcileFilter: 'all',
    pendingDraft: null,
    step4DateCustom: false,
    lastNormDiskState: null,
    lastNormPreviewRange: null,
    autoDlMetaIndex: [],
    autoDlXmlCache: {},
    activeTask: '',
    cancelRequested: false,
    pdfParseCache: {}
  };

  // --- Helpers ---
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMoney(num) {
    return new Intl.NumberFormat('vi-VN').format(Number(num) || 0) + ' đ';
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('vi-VN');
  }

  function toLocalYmd(iso) {
    if (!iso) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function statusBadge(statusCode, statusLabel) {
    const map = {
      new: 'badge-success',
      replacement: 'badge-info',
      adjustment: 'badge-info',
      duplicate_key_match: 'badge-danger',
      exact_file_duplicate: 'badge-danger',
      suspected_duplicate: 'badge-warning',
      insufficient_data: 'badge-warning',
      save_error: 'badge-danger'
    };
    const cls = map[statusCode] || 'badge-muted';
    return `<span class="badge ${cls}">${escapeHtml(statusLabel || statusCode)}</span>`;
  }

  function verificationBadge(verStatus, verLabel) {
    if (!verStatus) return '';
    const map = {
      auto_confirmed: 'badge-success',
      confirmed_by_user: 'badge-success',
      pending_confirm: 'badge-warning',
      manual_warning: 'badge-danger'
    };
    const cls = map[verStatus] || 'badge-muted';
    return `<span class="badge ${cls}">${escapeHtml(verLabel || verStatus)}</span>`;
  }

  function switchScreen(screenId) {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.screen === screenId);
    });
    document.querySelectorAll('.screen').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `screen-${screenId}`);
    });
    const gBanner = document.getElementById('globalFolderBanner');
    if (gBanner) {
      gBanner.style.display = screenId === 'outlook' ? 'none' : 'flex';
    }
    if (screenId === 'outlook' && typeof syncOutlookFolders === 'function') {
      syncOutlookFolders(true);
    }
  }

  function showScanFeedback(type, msg) {
    ['scanFeedback', 'olFeedbackBanner'].forEach((id) => {
      const box = document.getElementById(id);
      if (!box) return;
      box.className = `alert alert-${type}`;
      box.textContent = msg;
      box.style.display = 'block';
    });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // --- Folder Permission ---
  async function refreshFolderStatus(requestIfPrompt = false) {
    state.rootDirHandle = await window.PinFileStorage.getSavedRootDirectory();
    state.folderPerm = await window.PinFileStorage.checkDirectoryPermission(
      state.rootDirHandle,
      requestIfPrompt
    );
    state.autoDlDirHandle = await window.PinDatabase.getSetting('autoDlDirHandle');
    state.autoDlFolderPerm = await window.PinFileStorage.checkDirectoryPermission(
      state.autoDlDirHandle,
      requestIfPrompt
    );
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      if (state.autoDlDirHandle && state.autoDlDirHandle.name) {
        chrome.storage.local.set({ portalDownloadSubfolder: state.autoDlDirHandle.name });
      } else {
        chrome.storage.local.remove('portalDownloadSubfolder');
      }
    }

    const banner = document.getElementById('globalFolderBanner');
    const bannerText = document.getElementById('folderBannerText');
    const bannerBtn = document.getElementById('btnBannerPickFolder');
    const settingsBox = document.getElementById('settingsFolderStatus');

    if (state.folderPerm.granted) {
      if (banner) banner.className = 'alert alert-success';
      if (bannerText) bannerText.textContent = `Thư mục lưu đang hoạt động: "${state.rootDirHandle.name}"`;
      if (bannerBtn) bannerBtn.textContent = 'Đổi thư mục';
      if (settingsBox) {
        settingsBox.className = 'alert alert-success';
        settingsBox.textContent = state.folderPerm.message;
      }
    } else if (state.folderPerm.status === 'prompt' || state.folderPerm.status === 'denied') {
      if (banner) banner.className = 'alert alert-danger';
      if (bannerText) bannerText.textContent = state.folderPerm.message;
      if (bannerBtn) bannerBtn.textContent = 'Cấp lại quyền';
      if (settingsBox) {
        settingsBox.className = 'alert alert-danger';
        settingsBox.textContent = state.folderPerm.message;
      }
    } else {
      if (banner) banner.className = 'alert alert-warning';
      if (bannerText) bannerText.textContent = 'Chưa chọn thư mục lưu hóa đơn. Hãy chọn thư mục gốc bằng File System Access API.';
      if (bannerBtn) bannerBtn.textContent = 'Chọn thư mục lưu';
      if (settingsBox) {
        settingsBox.className = 'alert alert-warning';
        settingsBox.textContent = state.folderPerm.message;
      }
    }
    renderWorkflowView();
  }

  async function refreshDownloadsStatus() {
    state.downloadsDirHandle = await window.PinFileStorage.getSavedDownloadsDirectory();
    const el = document.getElementById('settingsDownloadsStatus');
    if (!el) return;
    if (!state.downloadsDirHandle) {
      el.textContent = 'Chưa chọn thư mục Downloads.';
      return;
    }
    const perm = await state.downloadsDirHandle.queryPermission({ mode: 'read' });
    el.textContent =
      perm === 'granted'
        ? `Đang theo dõi thư mục Downloads: "${state.downloadsDirHandle.name}" (đã cấp quyền đọc).`
        : `Đã chọn "${state.downloadsDirHandle.name}" nhưng cần bấm chọn lại để cấp quyền đọc.`;
  }

  async function handlePickDownloadsFolder() {
    try {
      await window.PinFileStorage.pickDownloadsDirectory();
      await refreshDownloadsStatus();
    } catch (err) {
      if (err.name !== 'AbortError') alert(`Không thể chọn thư mục Downloads: ${err.message}`);
    }
  }

  async function handlePickFolder() {
    try {
      await window.PinFileStorage.pickRootDirectory();
      await refreshFolderStatus(false);
      await window.PinDatabase.addHistory({
        action: 'PICK_STORAGE_FOLDER',
        status: 'success',
        detail: `Đã chọn thư mục lưu: ${state.rootDirHandle.name}`
      });
      await scanAutoFolderForExistingFiles(false);
      await loadAllData();
    switchScreen('outlook');
    } catch (err) {
      if (err.name !== 'AbortError') {
        alert(`Không thể chọn thư mục: ${err.message}`);
      }
    }
  }

  async function handleRegrantFolder() {
    if (!state.rootDirHandle) {
      return handlePickFolder();
    }
    await refreshFolderStatus(true);
    await window.PinDatabase.addHistory({
      action: 'REGRANT_FOLDER_PERMISSION',
      status: state.folderPerm.granted ? 'success' : 'error',
      detail: state.folderPerm.message
    });
    await loadAllData();
  }

  async function refreshScanCheckpoint() {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;
    chrome.runtime.sendMessage({ type: 'GET_SCAN_CHECKPOINT' }, (resp) => {
      if (chrome.runtime.lastError) return;
      state.scanCheckpoint = (resp && resp.checkpoint) || null;
      ['btnResumeScan', 'btnOlResumeScan'].forEach((id) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        if (state.scanCheckpoint && !state.scanCheckpoint.completed && (state.scanCheckpoint.processedRowIds || []).length > 0) {
          btn.style.display = 'inline-flex';
          btn.textContent = `Tiếp tục từ Checkpoint (${state.scanCheckpoint.scannedCount || 0} — ${state.scanCheckpoint.folderName || 'Inbox'})`;
        } else {
          btn.style.display = 'none';
        }
      });
    });
  }

  // --- Data Load & Overview Filtering ---
  function initOverviewYearOptions() {
    const yearSel = document.getElementById('ovFilterYear');
    if (!yearSel || yearSel.options.length > 0) return;
    const curYear = new Date().getFullYear();
    for (let y = curYear; y >= curYear - 4; y -= 1) {
      const opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = `Năm ${y}`;
      yearSel.appendChild(opt);
    }
    const mEl = document.getElementById('ovFilterMonth');
    if (mEl) mEl.value = String(new Date().getMonth() + 1).padStart(2, '0');
  }

  function getOverviewDateRange() {
    const presetEl = document.getElementById('ovFilterPreset');
    if (!presetEl) return { from: '', to: '', label: 'Tất cả' };
    const preset = presetEl.value;
    const now = new Date();
    const todayStr = toLocalYmd(now.toISOString());
    if (preset === 'today') {
      return { from: todayStr, to: todayStr, label: `Hôm nay (${todayStr})` };
    }
    if (preset === 'month') {
      const m = (document.getElementById('ovFilterMonth')?.value) || String(now.getMonth() + 1).padStart(2, '0');
      const y = (document.getElementById('ovFilterYear')?.value) || String(now.getFullYear());
      return { from: `${y}-${m}-01`, to: `${y}-${m}-31`, label: `Tháng ${m}/${y}` };
    }
    if (preset === 'year') {
      const y = (document.getElementById('ovFilterYear')?.value) || String(now.getFullYear());
      return { from: `${y}-01-01`, to: `${y}-12-31`, label: `Năm ${y}` };
    }
    if (preset === 'custom') {
      const from = (document.getElementById('ovDateFrom')?.value) || '';
      const to = (document.getElementById('ovDateTo')?.value) || '';
      return { from, to, label: `${from || '...'} đến ${to || '...'}` };
    }
    return { from: '', to: '', label: 'Tất cả thời gian' };
  }

  function isEmailProcessed(em) {
    if (em.manualProcessed) return true;
    const invs = state.invoices.filter((i) => i.emailKey === em.emailKey);
    if (invs.some((i) => i.fileSaved)) return true;
    const isCand = em.detection && em.detection.isInvoiceCandidate;
    return !isCand;
  }

  function getMissingEmailInvoices(emailsList, invoicesList) {
    return emailsList.filter((em) => {
      if (em.manualProcessed) return false;
      const isCand = em.detection && em.detection.isInvoiceCandidate;
      if (!isCand) return false;
      const linked = invoicesList.filter((i) => i.emailKey === em.emailKey && i.fileSaved);
      const expected = (em.detection && em.detection.expectedInvoiceCount) || 1;
      return linked.length < expected;
    });
  }

  async function loadAllData() {
    const [emails, invoices, vendors, mappings, history] = await Promise.all([
      window.PinDatabase.getAll('emails'),
      window.PinDatabase.getAll('invoices'),
      window.PinDatabase.getAll('vendors'),
      window.PinDatabase.getAll('mappings'),
      window.PinDatabase.getAll('history')
    ]);

    state.emails = emails.sort((a, b) => new Date(b.receivedAt || b.scannedAt) - new Date(a.receivedAt || a.scannedAt));
    state.invoices = invoices.sort((a, b) => (b.id || 0) - (a.id || 0));
    state.vendors = vendors.sort((a, b) => (b.totalAmount || 0) - (a.totalAmount || 0));
    state.mappings = mappings;
    state.history = history.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    renderKpis();
    renderOverviewHistory();
    renderOutlookIntegrated();
    renderEmailsTable();
    populateVendorFilter();
    renderInvoicesTable();
    renderVendorsTable();
    renderDuplicatesTable();
    renderReviewScreen();
    renderReconcileScreen();
    renderHistoryTable();
    await renderVendorAliasesSettings();
  }

  function renderKpis() {
    const allReviewCountTop = state.invoices.filter(
      (i) =>
        i.needsOcr ||
        i.statusCode === 'insufficient_data' ||
        i.saveError ||
        i.verificationStatus === 'pending_confirm' ||
        i.verificationStatus === 'manual_warning'
    ).length;
    const allDupCountTop = state.invoices.filter((i) =>
      ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate', 'replacement', 'adjustment'].includes(i.statusCode)
    ).length;
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setTxt('navCountOutlook', state.emails.length);
    setTxt('navCountEmails', state.emails.length);
    setTxt('navCountInvoices', state.invoices.length);
    setTxt('navCountVendors', state.vendors.length);
    setTxt('navCountDuplicates', allDupCountTop);
    setTxt('navCountReview', allReviewCountTop);
    setTxt('invTabReviewCount', allReviewCountTop);
    setTxt('invTabDupCount', allDupCountTop);

    if (!document.getElementById('kpiEmails')) return;
    const range = getOverviewDateRange();
    const sumEl = document.getElementById('ovFilterSummary');
    if (sumEl) sumEl.textContent = `Kỳ đang xem: ${range.label}`;

    const scopedEmails = state.emails.filter((em) => {
      const d = toLocalYmd(em.receivedAt || em.scannedAt);
      if (range.from && d && d < range.from) return false;
      if (range.to && d && d > range.to) return false;
      return true;
    });

    const scopedInvoices = state.invoices.filter((inv) => {
      const f = inv.fields || {};
      const d = toLocalYmd(f.ngayHoaDon || inv.receivedAt);
      if (range.from && d && d < range.from) return false;
      if (range.to && d && d > range.to) return false;
      return true;
    });

    const unreadCount = scopedEmails.filter((e) => e.isUnread).length;
    const withAttCount = scopedEmails.filter((e) => e.hasAttachment || (e.attachments && e.attachments.length > 0)).length;
    const candidateEmails = scopedEmails.filter((e) => e.detection && e.detection.isInvoiceCandidate);
    const savedCount = scopedInvoices.filter((i) => i.fileSaved).length;
    const missingFromEmails = getMissingEmailInvoices(scopedEmails, scopedInvoices);
    const unprocessedEmails = scopedEmails.filter((e) => !isEmailProcessed(e)).length;

    const dupCount = scopedInvoices.filter((i) =>
      ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate', 'replacement', 'adjustment'].includes(i.statusCode)
    ).length;

    const reviewInvoices = scopedInvoices.filter(
      (i) =>
        i.needsOcr ||
        i.statusCode === 'insufficient_data' ||
        i.saveError ||
        i.verificationStatus === 'pending_confirm' ||
        i.verificationStatus === 'manual_warning'
    );
    const errorCount = scopedInvoices.filter((i) => i.saveError).length;

    document.getElementById('kpiEmails').textContent = scopedEmails.length;
    document.getElementById('kpiUnread').textContent = unreadCount;
    document.getElementById('kpiWithAtt').textContent = withAttCount;
    document.getElementById('kpiInvoiceEmails').textContent = candidateEmails.length;
    document.getElementById('kpiDetected').textContent = scopedInvoices.length;
    document.getElementById('kpiSaved').textContent = savedCount;
    document.getElementById('kpiNotDownloaded').textContent = missingFromEmails.length;
    document.getElementById('kpiUnprocessed').textContent = unprocessedEmails;
    document.getElementById('kpiReview').textContent = reviewInvoices.length;
    document.getElementById('kpiDuplicate').textContent = dupCount;
    document.getElementById('kpiError').textContent = errorCount;

    const totalAtts = scopedEmails.reduce((sum, e) => sum + ((e.attachments && e.attachments.length) || 0), 0);
    const expectedInvs = candidateEmails.reduce((sum, e) => sum + ((e.detection && e.detection.expectedInvoiceCount) || 1), 0);
    const recBox = document.getElementById('overviewReconciliationBox');
    if (recBox) {
      recBox.innerHTML = `
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap:10px;">
          <div style="padding:10px; background:#f8fafc; border-radius:8px; border:1px solid var(--border);">
            <div class="muted">Email ứng viên hóa đơn</div>
            <strong style="font-size:16px;">${candidateEmails.length} email</strong>
            <div class="muted">Dự kiến ~${expectedInvs} hóa đơn</div>
          </div>
          <div style="padding:10px; background:#f8fafc; border-radius:8px; border:1px solid var(--border);">
            <div class="muted">Tổng tệp đính kèm phát hiện</div>
            <strong style="font-size:16px;">${totalAtts} tệp</strong>
            <div class="muted">Đã lưu đĩa: ${savedCount} hóa đơn</div>
          </div>
          <div style="padding:10px; background:${missingFromEmails.length > 0 ? '#fffbeb' : '#ecfdf5'}; border-radius:8px; border:1px solid var(--border);">
            <div class="muted">Phát hiện thiếu dữ liệu</div>
            <strong style="font-size:16px; color:${missingFromEmails.length > 0 ? 'var(--warning)' : 'var(--success)'};">
              ${missingFromEmails.length > 0 ? `${missingFromEmails.length} email chưa tải đủ HĐ` : 'Đầy đủ — Không thiếu'}
            </strong>
            <div class="muted">Bấm vào để đối soát chi tiết</div>
          </div>
        </div>`;
    }

    const allReviewCount = state.invoices.filter(
      (i) =>
        i.needsOcr ||
        i.statusCode === 'insufficient_data' ||
        i.saveError ||
        i.verificationStatus === 'pending_confirm' ||
        i.verificationStatus === 'manual_warning'
    ).length;
    const allDupCount = state.invoices.filter((i) =>
      ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate', 'replacement', 'adjustment'].includes(i.statusCode)
    ).length;

    document.getElementById('navCountOutlook').textContent = state.emails.length;
    document.getElementById('navCountEmails').textContent = state.emails.length;
    document.getElementById('navCountInvoices').textContent = state.invoices.length;
    document.getElementById('navCountVendors').textContent = state.vendors.length;
    document.getElementById('navCountDuplicates').textContent = allDupCount;
    document.getElementById('navCountReview').textContent = allReviewCount;
    if (document.getElementById('invTabReviewCount')) document.getElementById('invTabReviewCount').textContent = allReviewCount;
    if (document.getElementById('invTabDupCount')) document.getElementById('invTabDupCount').textContent = allDupCount;
  }

  function renderOverviewHistory() {
    const box = document.getElementById('overviewRecentHistory');
    if (!box) return;
    if (state.history.length === 0) {
      box.textContent = 'Chưa có hoạt động nào. Hãy bấm "Quét Outlook ngay" hoặc "Nạp bộ dữ liệu mẫu kiểm thử".';
      return;
    }
    box.innerHTML = state.history
      .slice(0, 8)
      .map(
        (h) =>
          `<div style="padding:6px 0; border-bottom:1px solid #f1f5f9;">
            <strong>${escapeHtml(h.action)}</strong> — ${escapeHtml(h.detail)}
            <span class="muted" style="margin-left:8px;">(${formatDateTime(h.timestamp)})</span>
          </div>`
      )
      .join('');
  }

  // --- Integrated Outlook 4-Pane View (Outlook Folders + Virtual Vendor Folders + Reading + Tools) ---
  function getDiscoveredFolderInfos() {
    const map = new Map();
    const ensure = (f) => {
      const name = String((typeof f === 'string' ? f : f.name) || 'Inbox').trim();
      const fullPath = String((typeof f === 'object' && f.fullPath) || name).trim();
      const inFavorites = Boolean(typeof f === 'object' && f.inFavorites);
      const key = (inFavorites ? `fav:${fullPath}` : fullPath).toLowerCase();
      const itemCountHint = (typeof f === 'object' && f.itemCountHint) || 0;
      const isMailboxRoot = Boolean(typeof f === 'object' && f.isMailboxRoot);
      const hasChildren = Boolean(typeof f === 'object' && f.hasChildren);
      const accountName = (typeof f === 'object' && f.accountName) || '';
      const level = (typeof f === 'object' && Number(f.level)) || 1;
      const isSystemNoise = Boolean(typeof f === 'object' && f.isSystemNoise);
      if (!map.has(key)) {
        map.set(key, { name, fullPath, accountName, level, isMailboxRoot, hasChildren, inFavorites, isSystemNoise, itemCountHint });
      } else if (itemCountHint > 0) {
        map.get(key).itemCountHint = itemCountHint;
      }
    };
    state.outlookFolders.forEach((f) => f && f.name && ensure(f));
    state.emails.forEach((em) => em.folderName && ensure(em.folderName));
    if (map.size === 0) {
      ensure({ name: 'Inbox', fullPath: 'Inbox' });
    }
    return Array.from(map.values());
  }

  function buildVirtualVendorGroups() {
    const groups = new Map();
    state.emails.forEach((em) => {
      const linked = state.invoices.filter((i) => i.emailKey === em.emailKey);
      const info = window.PinInvoiceMatcher.resolveVirtualVendorFolder(em, linked, state.mappings, state.companyProfile.name);
      if (!groups.has(info.folderKey)) {
        groups.set(info.folderKey, { ...info, emails: [] });
      }
      groups.get(info.folderKey).emails.push(em);
    });
    return Array.from(groups.values()).sort((a, b) => b.emails.length - a.emails.length);
  }

  async function downloadMultipleEmails(targetEmails) {
    const withAtts = targetEmails.filter((em) => (em.attachments || []).length > 0);
    const linkOnly = targetEmails.filter((em) => (em.attachments || []).length === 0 && ((em.detection && em.detection.classifiedLinks) || []).some((l) => l.category === 'direct_file_link' || l.category === 'invoice_portal_link'));
    if (withAtts.length === 0 && linkOnly.length === 0) {
      alert('Không có tệp đính kèm hoặc link hóa đơn nào trong nhóm đã chọn.');
      return;
    }
    showScanFeedback('info', `Đang xử lý tải trong công cụ (${withAtts.length} email có tệp, ${linkOnly.length} email chỉ có link)...`);
    let count = 0;
    for (const em of withAtts) {
      const sampleAtts = (em.attachments || []).filter((a) => a.sampleFile);
      if (sampleAtts.length > 0) {
        for (const a of sampleAtts) {
          await processExtensionSampleFile(a.sampleFile, a.name, em.emailKey);
        }
        count += 1;
        continue;
      }
      const directAtts = (em.attachments || []).filter((a) => a.downloadUrl && a.downloadUrl.startsWith('https://'));
      if (directAtts.length > 0) {
        let fetchedAny = false;
        for (const a of directAtts) {
          const dlRes = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'DOWNLOAD_DIRECT_URL', url: a.downloadUrl }, (r) => { void chrome.runtime.lastError; resolve(r); });
          });
          if (dlRes && dlRes.ok && dlRes.base64) {
            await autoProcessAndSaveBuffer(base64ToArrayBuffer(dlRes.base64), a.name, em.emailKey, em.receivedAt);
            fetchedAny = true;
          }
        }
        if (fetchedAny) {
          count += 1;
          continue;
        }
      }
      const res = await triggerDownloadForEmail(em);
      if (res && res.ok) count += 1;
      await sleep(1100);
    }

    for (const em of linkOnly) {
      const links = ((em.detection && em.detection.classifiedLinks) || []).filter((l) => l.category === 'direct_file_link');
      for (const lk of links) {
        await fetchInvoiceFromLinkForEmail(em, lk);
        count += 1;
      }
    }

    const msg = linkOnly.length > 0
      ? `Đã kích hoạt tải ${count}/${withAtts.length + linkOnly.length} email. Các email chỉ có link cổng tra cứu hãy bấm "Lấy HĐ từ link & Lưu vào mail này" ở cột phải.`
      : `Đã kích hoạt tải xong ${count}/${withAtts.length} email trong thư mục.`;
    showScanFeedback(count > 0 ? 'success' : 'warning', msg);
  }

  function buildStoreZipBytes(entries) {
    const encoder = new TextEncoder();
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
    const crc32 = (u8) => {
      let c = 0xffffffff;
      for (let i = 0; i < u8.length; i += 1) c = crcTable[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };

    const localParts = [];
    const centralParts = [];
    let offset = 0;

    entries.forEach((entry) => {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const crc = crc32(data);
      const lh = new ArrayBuffer(30);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localParts.push(new Uint8Array(lh), nameBytes, data);

      const ch = new ArrayBuffer(46);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralParts.push(new Uint8Array(ch), nameBytes);

      offset += 30 + nameBytes.length + data.length;
    });

    const centralSize = centralParts.reduce((s, a) => s + a.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + 22;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    [...localParts, ...centralParts, new Uint8Array(eocd)].forEach((chunk) => {
      out.set(chunk, pos);
      pos += chunk.length;
    });
    return out;
  }

  async function exportVendorZipBundle(vendorInfo, folderEmails) {
    const emailKeys = new Set(folderEmails.map((e) => e.emailKey));
    const relatedInvs = state.invoices.filter((i) => emailKeys.has(i.emailKey) && (i.fileSaved || i.browserSaved || i.blobKey));
    if (relatedInvs.length === 0) {
      alert('Thư mục này chưa có tệp hóa đơn nào được tải về trình duyệt hoặc đĩa. Hãy bấm "Tải toàn bộ thư mục" trước.');
      return;
    }
    const entries = [];
    const seenNames = new Set();
    for (const inv of relatedInvs) {
      try {
        let buf = null;
        if (inv.blobKey && window.PinDatabase.getFileBlob) {
          const br = await window.PinDatabase.getFileBlob(inv.blobKey);
          if (br && br.data) buf = new Uint8Array(br.data);
        }
        if (!buf && inv.fileSaved && state.rootDirHandle) {
          const file = await window.PinFileStorage.readSavedFile(state.rootDirHandle, inv.savedSegments, inv.savedFileName);
          buf = new Uint8Array(await file.arrayBuffer());
        }
        if (!buf) continue;
        let name = inv.savedFileName || inv.originalFileName || `HD_${inv.id}.${inv.ext || 'pdf'}`;
        if (seenNames.has(name)) name = `${inv.id}_${name}`;
        seenNames.add(name);
        entries.push({ name, data: buf });
      } catch (_) {}
    }
    if (entries.length === 0) {
      alert('Không đọc được tệp đã lưu từ thư mục gốc. Vui lòng kiểm tra quyền thư mục trong Cài đặt.');
      return;
    }
    const zipName = window.PinFileStorage.buildZipFileName(
      { mst: vendorInfo.mst, tenNcc: vendorInfo.tenNcc },
      state.namingConfig.zipTemplate
    );
    const zipBytes = buildStoreZipBytes(entries);
    const blob = new Blob([zipBytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = zipName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showScanFeedback('success', `Đã xuất gói ZIP "${zipName}" gồm ${entries.length} tệp hóa đơn.`);
  }

  async function mergeVendorFolder(vendorInfo, folderEmails) {
    const targetMst = prompt(`Nhập MST nhà cung cấp đích để gộp "${vendorInfo.tenNcc}" vào chung 1 thư mục:`, vendorInfo.mst || '');
    if (!targetMst || !targetMst.trim()) return;
    const targetName = prompt('Nhập Tên nhà cung cấp chuẩn:', vendorInfo.tenNcc || targetMst.trim()) || vendorInfo.tenNcc;
    for (const em of folderEmails) {
      const mapKey = window.PinInvoiceMatcher.buildMappingKey(em);
      if (mapKey) {
        await window.PinDatabase.upsertMapping({
          mappingKey: mapKey,
          senderEmail: em.senderEmail || '',
          senderName: em.senderName || '',
          mstNcc: targetMst.trim(),
          tenNcc: targetName.trim()
        });
      }
    }
    await loadAllData();
    showScanFeedback('success', `Đã gộp ${folderEmails.length} email vào thư mục MST ${targetMst.trim()} — ${targetName.trim()}.`);
  }

  async function fetchInvoiceFromLinkForEmail(email, link) {
    if (!email || !link) return;
    const codes = (email.detection && email.detection.lookupCodes) || [];
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'SET_ACTIVE_EMAIL_CONTEXT', emailContext: { emailKey: email.emailKey, receivedAt: email.receivedAt } },
          () => resolve()
        );
      });
    }
    if (link.category === 'direct_file_link') {
      const fileName = (link.url.split('/').pop() || 'hoadon.pdf').split('?')[0];
      chrome.runtime.sendMessage({ type: 'DOWNLOAD_DIRECT_URL', url: link.url }, async (resp) => {
        if (chrome.runtime.lastError) return;
        if (!resp || !resp.ok) {
          alert(`Không thể tải trực tiếp (${(resp && resp.error) || 'lỗi mạng'}). Hệ thống sẽ mở link để bạn tải thủ công.`);
          if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({
        type: 'OPEN_PORTAL_FOR_EMAIL',
        url: link.url,
        domain: link.domain,
        emailContext: { emailKey: email.emailKey, receivedAt: email.receivedAt }
      });
    } else {
      window.open(link.url, '_blank', 'noopener');
    }
          return;
        }
        const buf = base64ToArrayBuffer(resp.base64);
        await autoProcessAndSaveBuffer(buf, fileName, email.emailKey, email.receivedAt);
      });
      return;
    }
    if (codes.length > 0 && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({
        pinPendingPortalLookup: {
          code: codes[0],
          domain: link.domain,
          timestamp: Date.now()
        }
      });
    }
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({
        type: 'OPEN_PORTAL_FOR_EMAIL',
        url: link.url,
        domain: link.domain || '',
        emailContext: { emailKey: email.emailKey, receivedAt: email.receivedAt }
      });
    } else {
      window.open(link.url, '_blank', 'noopener');
    }
  }

  async function previewAttachmentInToolsPane(email, attName) {
    const previewBox = document.getElementById('olFilePreviewBox');
    if (!previewBox) return;
    previewBox.innerHTML = '<div class="muted">Đang nạp xem trước tệp...</div>';

    // 1. Check if already saved on disk
    const savedInv = state.invoices.find(
      (i) => i.emailKey === email.emailKey && i.fileSaved && ((i.originalFileName || '').toLowerCase() === attName.toLowerCase() || (i.savedFileName || '').toLowerCase().includes(attName.replace(/\.[^.]+$/, '').toLowerCase()))
    ) || state.invoices.find((i) => i.emailKey === email.emailKey && i.fileSaved);

    if (savedInv && savedInv.blobKey && window.PinDatabase.getFileBlob) {
      try {
        const blobRec = await window.PinDatabase.getFileBlob(savedInv.blobKey);
        if (blobRec && blobRec.data) {
          if ((savedInv.ext || '').toLowerCase() === 'pdf' || attName.toLowerCase().endsWith('.pdf')) {
            const url = URL.createObjectURL(new Blob([blobRec.data], { type: 'application/pdf' }));
            previewBox.innerHTML = `<iframe src="${url}" style="width:100%; height:260px; border:1px solid var(--border); border-radius:6px;"></iframe>`;
            return;
          }
          const f = savedInv.fields || {};
          previewBox.innerHTML = `<div style="font-size:12.5px; line-height:1.5;"><strong>${escapeHtml(f.tenNcc || savedInv.savedFileName || attName)}</strong><br>MST: <code>${escapeHtml(f.mstNcc || '-')}</code> • Số HĐ: <strong>${escapeHtml(f.soHoaDon || '-')}</strong><br>Ký hiệu: ${escapeHtml(f.kyHieu || '-')} • Ngày: ${escapeHtml(f.ngayHoaDon || '-')}<br>Tổng cộng: <strong style="color:var(--primary);">${formatMoney(f.tongThanhToan || 0)}</strong></div>`;
          return;
        }
      } catch (_) {}
    }

    if (savedInv && state.rootDirHandle) {
      try {
        const file = await window.PinFileStorage.readSavedFile(state.rootDirHandle, savedInv.savedSegments, savedInv.savedFileName);
        if ((savedInv.ext || '').toLowerCase() === 'pdf' || attName.toLowerCase().endsWith('.pdf')) {
          const url = URL.createObjectURL(file);
          previewBox.innerHTML = `<iframe src="${url}" style="width:100%; height:260px; border:1px solid var(--border); border-radius:6px;"></iframe>`;
          return;
        }
        const f = savedInv.fields || {};
        previewBox.innerHTML = `
          <div style="font-size:12.5px; line-height:1.5;">
            <strong>${escapeHtml(f.tenNcc || savedInv.savedFileName)}</strong><br>
            MST: <code>${escapeHtml(f.mstNcc || '-')}</code> • Số HĐ: <strong>${escapeHtml(f.soHoaDon || '-')}</strong><br>
            Ký hiệu: ${escapeHtml(f.kyHieu || '-')} • Ngày: ${escapeHtml(f.ngayHoaDon || '-')}<br>
            Trước thuế: ${formatMoney(f.tienTruocThue || 0)} • Thuế: ${formatMoney(f.tienThue || 0)}<br>
            Tổng cộng: <strong style="color:var(--primary);">${formatMoney(f.tongThanhToan || 0)}</strong>
          </div>`;
        return;
      } catch (_) {
        // Fallback below
      }
    }

    // 2. Check sample attachment
    const attObj = (email.attachments || []).find((a) => a.name === attName);
    if (attObj && attObj.sampleFile) {
      try {
        const url = chrome.runtime.getURL(attObj.sampleFile);
        if (attName.toLowerCase().endsWith('.pdf')) {
          previewBox.innerHTML = `<iframe src="${url}" style="width:100%; height:260px; border:1px solid var(--border); border-radius:6px;"></iframe>`;
        } else {
          const resp = await fetch(url);
          const xmlText = await resp.text();
          const parsed = window.PinInvoiceParser.parseXmlInvoice(xmlText);
          const f = (parsed && parsed.fields) || {};
          previewBox.innerHTML = `<div style="font-size:12.5px;"><strong>${escapeHtml(f.tenNcc || attName)}</strong><br>MST: <code>${escapeHtml(f.mstNcc || '-')}</code> • Số HĐ: <strong>${escapeHtml(f.soHoaDon || '-')}</strong><br>Tổng: <strong>${formatMoney(f.tongThanhToan || 0)}</strong></div>`;
        }
        return;
      } catch (_) {}
    }

    previewBox.innerHTML = `<div class="muted">Tệp <strong>${escapeHtml(attName)}</strong> chưa được tải về thư mục máy. Hãy bấm <strong>Tải tệp đã tick</strong> để tải &amp; xem trước trực tiếp.</div>`;
  }

  function emailHasPdfAttachment(em) {
    return (em.attachments || []).some((a) => (a.format || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(a.name || ''));
  }

  const WORKFLOW_LOCK_BTN_IDS = [
    'btnWfScanOnly', 'btnWfDownloadMissing', 'btnWfRetryMissing', 'btnWfCheckExistingFolder',
    'btnWfCrossCheck3Way', 'btnWfAutoOpenLinks', 'btnWfPreviewNormalize', 'btnWfExportNormalize',
    'btnWfExportExcel', 'btnWfExportZip', 'btnWfQuickToday', 'btnWfClearSession'
  ];

  function setWorkflowLockUi(locked, taskLabel = '') {
    WORKFLOW_LOCK_BTN_IDS.forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.disabled = Boolean(locked);
      if (locked) btn.setAttribute('data-locked-by', taskLabel);
      else btn.removeAttribute('data-locked-by');
    });
  }

  async function runExclusiveWorkflowTask(taskName, fn) {
    if (state.activeTask) {
      showScanFeedback('warning', `Đang chạy "${state.activeTask}". Vui lòng chờ hoàn tất hoặc bấm "Dừng an toàn" để tránh xung đột.`);
      return { ok: false, busy: true };
    }
    state.activeTask = taskName;
    state.cancelRequested = false;
    setWorkflowLockUi(true, taskName);
    try {
      return await fn();
    } finally {
      state.activeTask = '';
      state.cancelRequested = false;
      setWorkflowLockUi(false);
      setWorkflowProgress(false);
    }
  }

  let _pinWorker = null;
  let _pinWorkerSeq = 0;
  const _pinWorkerPending = new Map();

  function getPinWorker() {
    if (typeof Worker === 'undefined') return null;
    if (_pinWorker) return _pinWorker;
    try {
      _pinWorker = new Worker('pin-worker.js');
      _pinWorker.onmessage = (ev) => {
        const msg = ev.data || {};
        const req = _pinWorkerPending.get(msg.id);
        if (!req) return;
        _pinWorkerPending.delete(msg.id);
        clearTimeout(req.timer);
        if (msg.ok) req.resolve(msg.result);
        else req.reject(new Error(msg.error || 'Worker error'));
      };
      _pinWorker.onerror = () => {
        for (const [, req] of _pinWorkerPending.entries()) {
          clearTimeout(req.timer);
          req.reject(new Error('Worker crashed'));
        }
        _pinWorkerPending.clear();
        _pinWorker = null;
      };
      return _pinWorker;
    } catch (_) {
      return null;
    }
  }

  function runWorkerTask(action, payload, timeoutMs = 15000) {
    const w = getPinWorker();
    if (!w) return Promise.reject(new Error('Worker unavailable'));
    return new Promise((resolve, reject) => {
      const id = ++_pinWorkerSeq;
      const timer = setTimeout(() => {
        _pinWorkerPending.delete(id);
        reject(new Error('Worker timeout'));
      }, timeoutMs);
      _pinWorkerPending.set(id, { resolve, reject, timer });
      try {
        w.postMessage({ id, action, payload });
      } catch (err) {
        clearTimeout(timer);
        _pinWorkerPending.delete(id);
        reject(err);
      }
    });
  }

  async function computeSha256Fast(buffer) {
    try {
      return await runWorkerTask('computeSha256', { buffer }, 8000);
    } catch (_) {
      return window.PinInvoiceParser && window.PinInvoiceParser.computeSha256
        ? window.PinInvoiceParser.computeSha256(buffer)
        : '';
    }
  }

  async function parsePdfInvoiceFast(buffer, cacheMeta = null) {
    const cache = state.pdfParseCache || (state.pdfParseCache = {});
    const cacheKey = cacheMeta && cacheMeta.fileName
      ? `${String(cacheMeta.fileName).toLowerCase()}|${buffer ? buffer.byteLength : 0}|${cacheMeta.lastModified || ''}`
      : '';
    if (cacheKey && cache[cacheKey]) {
      return { ...cache[cacheKey], fields: { ...(cache[cacheKey].fields || {}) }, fromCache: true };
    }
    let res = null;
    try {
      res = await runWorkerTask('parsePdfInvoice', { buffer }, 12000);
    } catch (_) {
      res = await window.PinInvoiceParser.parsePdfInvoice(buffer);
    }
    if (cacheKey && res && res.ok && res.fields) {
      cache[cacheKey] = {
        ok: true,
        fields: { ...res.fields },
        rawText: String(res.rawText || '').slice(0, 1500)
      };
      state._pdfCacheDirty = true;
    }
    return res;
  }

  async function extractZipBufferEntries(arrayBuffer) {
    try {
      const wList = await runWorkerTask('extractZipEntries', { buffer: arrayBuffer }, 12000);
      if (Array.isArray(wList) && wList.length > 0) {
        return wList.map((e) => ({ name: e.name, buffer: e.buffer }));
      }
    } catch (_) {}
    if (window.PinFileStorage && window.PinFileStorage.extractZipEntries) {
      const list = await window.PinFileStorage.extractZipEntries(arrayBuffer);
      if (Array.isArray(list) && list.length > 0) {
        return list.map((e) => ({ name: e.name, buffer: e.buffer }));
      }
    }
    if (window.PinInvoiceParser && window.PinInvoiceParser.extractZipEntries) {
      const list = await window.PinInvoiceParser.extractZipEntries(arrayBuffer);
      return (list || [])
        .filter((e) => e.contentBytes && e.fileName)
        .map((e) => ({
          name: String(e.fileName).split('/').pop().split('\\').pop(),
          buffer: e.contentBytes.buffer.slice(e.contentBytes.byteOffset, e.contentBytes.byteOffset + e.contentBytes.byteLength)
        }));
    }
    return [];
  }

  async function autoExtractZipsInLinkedFolder() {
    if (!state.autoDlDirHandle || !window.PinFileStorage.readAllFilesFromDirectory) return { extracted: 0, skippedDup: 0, removedZips: 0 };
    const perm = await window.PinFileStorage.checkDirectoryPermission(state.autoDlDirHandle, false);
    if (!perm.granted) return { extracted: 0, skippedDup: 0, removedZips: 0 };
    const dirRes = await window.PinFileStorage.readAllFilesFromDirectory(state.autoDlDirHandle);
    if (!dirRes.ok) return { extracted: 0, skippedDup: 0, removedZips: 0 };
    const zipFiles = dirRes.files.filter((f) => /\.zip$/i.test(f.name));
    if (zipFiles.length === 0) return { extracted: 0, skippedDup: 0, removedZips: 0 };

    const existingNormNames = new Set(
      dirRes.files.filter((f) => !/\.zip$/i.test(f.name)).map((f) => normalizeFileNameForMatch(f.name))
    );
    const existingHashes = new Set();
    for (const f of dirRes.files) {
      if (!/\.zip$/i.test(f.name) && window.PinInvoiceParser && window.PinInvoiceParser.computeSha256) {
        try {
          const h = await window.PinInvoiceParser.computeSha256(f.buffer);
          if (h) existingHashes.add(h);
        } catch (_) {}
      }
    }

    let extracted = 0;
    let skippedDup = 0;
    let removedZips = 0;
    for (const zf of zipFiles) {
      const entries = (await extractZipBufferEntries(zf.buffer))
        .filter((e) => e.name && e.buffer && /\.(xml|pdf)$/i.test(e.name))
        .sort((a, b) => (a.name.toLowerCase().endsWith('.xml') ? -1 : 1) - (b.name.toLowerCase().endsWith('.xml') ? -1 : 1));
      for (const ent of entries) {
        const normName = normalizeFileNameForMatch(ent.name);
        let sha = '';
        if (window.PinInvoiceParser && window.PinInvoiceParser.computeSha256) {
          try { sha = await window.PinInvoiceParser.computeSha256(ent.buffer); } catch (_) {}
        }
        if ((normName && existingNormNames.has(normName)) || (sha && existingHashes.has(sha))) {
          skippedDup += 1;
          continue;
        }
        const saved = await window.PinFileStorage.saveRawToAutoFolder(state.autoDlDirHandle, ent.name, ent.buffer);
        if (saved && saved.ok && !saved.alreadyExists) {
          extracted += 1;
          if (normName) existingNormNames.add(normName);
          if (sha) existingHashes.add(sha);
        } else {
          skippedDup += 1;
        }
      }
      if (window.PinFileStorage.removeFileFromDir) {
        const removed = await window.PinFileStorage.removeFileFromDir(state.autoDlDirHandle, zf.name);
        if (removed) removedZips += 1;
      }
    }
    return { extracted, skippedDup, removedZips };
  }

  function isZipSatisfiedOnDisk(zipName, em, diskNames, diskSet, diskBaseSet) {
    const lower = String(zipName || '').toLowerCase();
    let decoded = lower;
    try { decoded = decodeURIComponent(lower); } catch (_) {}
    const norm = normalizeFileNameForMatch(zipName);
    if (diskSet.has(lower) || diskSet.has(decoded) || diskBaseSet.has(norm)) return true;
    const stem = norm.replace(/\.zip$/i, '');
    if (stem && stem.length >= 4) {
      const hasExtractedMatch = diskNames.some((dn) => {
        const dLower = String(dn || '').toLowerCase();
        return /\.(pdf|xml)$/i.test(dLower) && dLower.includes(stem);
      });
      if (hasExtractedMatch) return true;
    }
    const zipNums = extractInvoiceNumbersFromEmail({
      subject: zipName,
      attachments: [{ name: zipName }],
      bodyText: ''
    });
    const emNums = zipNums.length > 0 ? zipNums : extractInvoiceNumbersFromEmail(em);
    if (emNums.length > 0) {
      return diskNames.some((dn) => /\.(pdf|xml)$/i.test(dn) && emNums.some((num) => diskFileMatchesInvoiceNum(dn, num)));
    }
    return false;
  }

  async function refreshAutoDlMetaIndex() {
    const idx = [];
    if (!state.autoDlDirHandle) {
      state.autoDlMetaIndex = idx;
      return idx;
    }
    try {
      if (window.PinFileStorage && window.PinFileStorage.checkDirectoryPermission) {
        const perm = await window.PinFileStorage.checkDirectoryPermission(state.autoDlDirHandle, false);
        if (!perm.granted) { state.autoDlMetaIndex = idx; return idx; }
      }
      const cache = state.autoDlXmlCache || (state.autoDlXmlCache = {});
      const walk = async (dirHandle, depth) => {
        if (depth > 2) return;
        for await (const [name, handle] of dirHandle.entries()) {
          if (handle.kind === 'file' && /\.(pdf|xml|zip|xlsx|xls)$/i.test(name)) {
            const lower = String(name).toLowerCase();
            const norm = normalizeFileNameForMatch(name);
            const ext = (lower.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
            const entry = { fileName: name, lower, norm, ext, mstDigits: '', soClean: '', kyHieu: '', ngayHoaDon: '', maTraCuu: '', rawMetaText: '' };
            if (ext === 'xml' && window.PinInvoiceParser && window.PinInvoiceParser.parseXmlInvoice) {
              try {
                const file = await handle.getFile();
                const cacheKey = `${name}|${file.size}|${file.lastModified}`;
                if (cache[cacheKey]) {
                  Object.assign(entry, cache[cacheKey]);
                } else {
                  const xmlText = await file.text();
                  const parsed = window.PinInvoiceParser.parseXmlInvoice(xmlText);
                  const f = (parsed && parsed.fields) || {};
                  const mc = xmlText.match(/<(?:MCCQT|MaTraCuu|Fkey|InvToken|LookupCode)[^>]*>([^<]{4,64})<\/(?:MCCQT|MaTraCuu|Fkey|InvToken|LookupCode)>/i);
                  const meta = {
                    mstDigits: String(f.mstNcc || '').replace(/[^0-9]/g, ''),
                    soClean: String(f.soHoaDon || '').trim().replace(/^0+(?=\d)/, ''),
                    kyHieu: String(f.kyHieu || '').trim().toLowerCase(),
                    ngayHoaDon: String(f.ngayHoaDon || '').trim(),
                    maTraCuu: mc && mc[1] ? mc[1].trim().toLowerCase() : '',
                    rawMetaText: xmlText.slice(0, 4000).toLowerCase()
                  };
                  cache[cacheKey] = meta;
                  Object.assign(entry, meta);
                }
              } catch (_) {}
            }
            idx.push(entry);
          } else if (handle.kind === 'directory' && depth < 2) {
            await walk(handle, depth + 1);
          }
        }
      };
      await walk(state.autoDlDirHandle, 0);
    } catch (_) {}
    state.autoDlMetaIndex = idx;
    return idx;
  }

  async function scanAutoFolderForExistingFiles(showToast = false) {
    if (showToast && !state.autoDlDirHandle) {
      showScanFeedback('warning', 'Chưa liên kết Thư mục tải tự động! Hãy bấm "1. Chọn thư mục tải tự động" ở Bước 1.');
      return [];
    }
    if (showToast && state.autoDlDirHandle && (!state.autoDlFolderPerm || !state.autoDlFolderPerm.granted)) {
      await refreshFolderStatus(true);
    }
    let zipStats = { extracted: 0, skippedDup: 0, removedZips: 0 };
    let preNames = [];
    if (state.autoDlDirHandle && window.PinFileStorage.listFileNamesRecursive) {
      preNames = await window.PinFileStorage.listFileNamesRecursive(state.autoDlDirHandle, 2);
      if (preNames.some((n) => /\.zip$/i.test(n))) {
        zipStats = await autoExtractZipsInLinkedFolder();
      }
    }
    const found = new Set();
    let autoCount = 0;
    let normCount = 0;
    if (state.autoDlDirHandle && window.PinFileStorage.listFileNamesRecursive) {
      const names = zipStats.extracted > 0 || zipStats.removedZips > 0
        ? await window.PinFileStorage.listFileNamesRecursive(state.autoDlDirHandle, 2)
        : preNames;
      autoCount = names.length;
      names.forEach((n) => found.add(n.toLowerCase()));
      await refreshAutoDlMetaIndex();
    }
    if (state.rootDirHandle && window.PinFileStorage.listFileNamesRecursive) {
      const names = await window.PinFileStorage.listFileNamesRecursive(state.rootDirHandle, 3);
      normCount = names.length;
      names.forEach((n) => found.add(n.toLowerCase()));
    }
    state.autoDlFolderFiles = Array.from(found);
    if (showToast) {
      const autoName = state.autoDlDirHandle ? state.autoDlDirHandle.name : 'Thư mục tải tự động';
      const zipNote = zipStats.removedZips > 0
        ? ` (đã giải nén ${zipStats.extracted} tệp từ ${zipStats.removedZips} ZIP${zipStats.skippedDup ? `, bỏ qua ${zipStats.skippedDup} tệp trùng` : ''})`
        : '';
      showScanFeedback('info', `Đã quét "${autoName}": ${autoCount} tệp tải về${normCount ? ` + ${normCount} tệp đã chuẩn hóa` : ''} (tổng ${state.autoDlFolderFiles.length} tệp để lọc trùng)${zipNote}.`);
      renderWorkflowView();
    }
    return state.autoDlFolderFiles;
  }

  function setWorkflowProgress(active, text = 'Đang xử lý...', current = 0, total = 0) {
    const wrap = document.getElementById('wfProgressBarWrap');
    if (!wrap) return;
    if (!active) {
      wrap.style.display = 'none';
      return;
    }
    const textEl = document.getElementById('wfProgressText');
    const pctEl = document.getElementById('wfProgressPct');
    const fillEl = document.getElementById('wfProgressFill');
    const pct = total > 0 ? Math.min(100, Math.max(4, Math.round((current / total) * 100))) : 15;
    wrap.style.display = 'block';
    if (textEl) textEl.textContent = text;
    if (pctEl) pctEl.textContent = total > 0 ? `${current}/${total} (${pct}%)` : 'Đang chạy...';
    if (fillEl) fillEl.style.width = `${pct}%`;
  }

  function getBuyerMstDigits() {
    return ((state.companyProfile && state.companyProfile.mst) || '0400657801').replace(/[^0-9]/g, '');
  }

  function extractInvoiceNumbersFromEmail(em) {
    if (!em) return [];
    const buyerMst = getBuyerMstDigits();
    const out = new Set();
    const addNum = (raw) => {
      const s = String(raw || '').trim();
      if (!s || !/^\d{1,10}$/.test(s)) return;
      if (buyerMst && s === buyerMst) return;
      out.add(s);
      const stripped = s.replace(/^0+(?=\d)/, '');
      if (stripped) out.add(stripped);
    };
    if (em.detection && em.detection.extractedFields && em.detection.extractedFields.soHoaDon) {
      addNum(em.detection.extractedFields.soHoaDon);
    }
    const textPool = `${em.subject || ''}\n${(em.bodyText || '').slice(0, 6000)}`;
    const rx = /(?:h[oó]a\s*[đd][oơ]n(?:\s*[đd]i[eệ]n\s*t[uử])?|hđ|s[oố])\s*(?:h[oó]a\s*[đd][oơ]n)?\s*[:#\-]?\s*([0-9]{1,10})\b/gi;
    let m;
    while ((m = rx.exec(textPool)) !== null) {
      addNum(m[1]);
    }
    const links = ((em.detection && em.detection.classifiedLinks) || []);
    for (const lk of links) {
      let decodedUrl = String((lk && lk.url) || '');
      try { decodedUrl = decodeURIComponent(decodedUrl); } catch (_) {}
      const um = decodedUrl.match(/(?:sohoadon|so_hoa_don|invno|invoice_no|sohd)=0*([0-9]{1,10})\b/i);
      if (um && um[1]) addNum(um[1]);
    }
    return Array.from(out);
  }

  function extractEmailMatchSignals(em) {
    const buyerMst = getBuyerMstDigits();
    const invNums = extractInvoiceNumbersFromEmail(em);
    const invStripped = new Set(invNums.map((n) => String(n).replace(/^0+(?=\d)/, '')).filter(Boolean));
    const lookupCodes = new Set();
    const addCode = (c) => {
      const clean = String(c || '').trim().toLowerCase();
      if (clean && clean.length >= 5 && !/^(https?|invoice|download|tracuu|hoadon)$/i.test(clean)) {
        lookupCodes.add(clean);
      }
    };
    if (em.detection && Array.isArray(em.detection.lookupCodes)) {
      em.detection.lookupCodes.forEach(addCode);
    }
    const bodyPool = `${em.subject || ''}\n${(em.bodyText || '').slice(0, 6000)}`;
    const codeRx = /(?:m[aã]\s*tra\s*c[uứ]u|m[aã]\s*nh[aậ]n\s*h[oó]a\s*[đd][oơ]n|m[aã]\s*b[aả]o\s*m[aậ]t|secret\s*code|lookup\s*code|fkey)\s*[:\-]?\s*([A-Z0-9_-]{5,40})/gi;
    let cm;
    while ((cm = codeRx.exec(bodyPool)) !== null) addCode(cm[1]);
    const links = ((em.detection && em.detection.classifiedLinks) || []);
    for (const lk of links) {
      let decodedUrl = String((lk && lk.url) || '');
      try { decodedUrl = decodeURIComponent(decodedUrl); } catch (_) {}
      const qpRx = /(?:code|key|fkey|token|matracuu|secret)=([A-Z0-9_-]{5,40})/gi;
      let qm;
      while ((qm = qpRx.exec(decodedUrl)) !== null) addCode(qm[1]);
    }
    const sellerMsts = new Set();
    const mstRx = /(?:m[aã]\s*s[oố]\s*thu[eế]|mst)\s*(?:b[eê]n\s*b[aá]n|ncc|ng[uư][oờ]i\s*b[aá]n)?\s*[:\-]?\s*([0-9]{10}(?:-[0-9]{3})?)/gi;
    let mm;
    while ((mm = mstRx.exec(bodyPool)) !== null) {
      const d = mm[1].replace(/[^0-9]/g, '');
      if (d && d !== buyerMst) sellerMsts.add(d);
    }
    if (em.detection && em.detection.extractedFields && em.detection.extractedFields.mstNcc) {
      const d = String(em.detection.extractedFields.mstNcc).replace(/[^0-9]/g, '');
      if (d && d !== buyerMst) sellerMsts.add(d);
    }
    const emailDate = toLocalYmd(em.receivedAt);
    return { invNums, invStripped, lookupCodes, sellerMsts, emailDate };
  }

  function diskFileMatchesInvoiceNum(fileName, invNum) {
    const fn = String(fileName || '').toLowerCase();
    if (!/\.(pdf|xml)$/i.test(fn) || !invNum) return false;
    const escaped = String(invNum).replace(/[^0-9]/g, '');
    if (!escaped) return false;
    const padded = escaped.padStart(4, '0');
    return (
      new RegExp(`[_-\\s]0*${escaped}(?:[_.-\\s]|signed|\\.(?:pdf|xml))`, 'i').test(fn) ||
      (escaped.length >= 4 && fn.includes(escaped)) ||
      (padded.length >= 4 && fn.includes(padded))
    );
  }

  function findMatchingDiskFilesForLinkEmail(em) {
    if (!em) return { matchedFiles: [], hasPdf: false, hasAny: false };
    const metaIndex = state.autoDlMetaIndex || [];
    const folderFiles = state.autoDlFolderFiles || [];
    const signals = extractEmailMatchSignals(em);
    const matched = new Map();

    // 1) Check rich metaIndex (filename + parsed XML fields)
    for (const item of metaIndex) {
      if (!/\.(pdf|xml)$/i.test(item.lower)) continue;
      let hit = false;
      if (signals.invNums.some((num) => diskFileMatchesInvoiceNum(item.fileName, num))) {
        const mstConflict = signals.sellerMsts.size > 0 && item.mstDigits && !signals.sellerMsts.has(item.mstDigits);
        if (!mstConflict) hit = true;
      }
      if (!hit && item.soClean && signals.invStripped.has(item.soClean)) {
        const mstConflict = signals.sellerMsts.size > 0 && item.mstDigits && !signals.sellerMsts.has(item.mstDigits);
        if (!mstConflict) hit = true;
      }
      if (!hit && signals.lookupCodes.size > 0) {
        for (const code of signals.lookupCodes) {
          if (item.lower.includes(code) || (item.maTraCuu && item.maTraCuu === code) || (item.rawMetaText && item.rawMetaText.includes(code))) {
            hit = true;
            break;
          }
        }
      }
      if (!hit && signals.sellerMsts.size > 0 && item.mstDigits && signals.sellerMsts.has(item.mstDigits)) {
        if (signals.emailDate && item.ngayHoaDon) {
          const diffDays = Math.abs((new Date(signals.emailDate) - new Date(item.ngayHoaDon)) / 86400000);
          if (diffDays <= 2) hit = true;
        }
      }
      if (hit) matched.set(item.lower, item.fileName);
    }

    // 2) Fallback against flat folderFiles list if metaIndex wasn't populated
    if (matched.size === 0 && folderFiles.length > 0) {
      for (const fn of folderFiles) {
        if (!/\.(pdf|xml)$/i.test(fn)) continue;
        if (signals.invNums.some((num) => diskFileMatchesInvoiceNum(fn, num)) ||
            Array.from(signals.lookupCodes).some((code) => fn.toLowerCase().includes(code))) {
          matched.set(fn.toLowerCase(), fn);
        }
      }
    }

    // 3) Check DB invoices linked to this email whose file exists in folder
    for (const inv of state.invoices) {
      if (inv.emailKey === em.emailKey && inv.originalFileName) {
        const norm = normalizeFileNameForMatch(inv.originalFileName);
        if (folderFiles.some((fn) => normalizeFileNameForMatch(fn) === norm)) {
          matched.set(inv.originalFileName.toLowerCase(), inv.originalFileName);
        }
      }
    }

    const matchedFiles = Array.from(matched.values());
    const hasPdf = matchedFiles.some((n) => /\.pdf$/i.test(n));
    return { matchedFiles, hasPdf, hasAny: matchedFiles.length > 0 };
  }

  function normalizeFileNameForMatch(name) {
    let s = String(name || '').trim();
    try {
      s = decodeURIComponent(s);
    } catch (_) {}
    return s.toLowerCase().replace(/\s*\(\d+\)(?=\.[a-z0-9]+$)/i, '').trim();
  }

  function emailHasSavedPdf(em) {
    if (!em) return false;
    const folderFiles = state.autoDlFolderFiles || [];
    const hasLinkedFolder = Boolean(state.autoDlDirHandle);
    const folderNormSet = new Set(folderFiles.map((n) => normalizeFileNameForMatch(n)));
    const folderExactSet = new Set(folderFiles.map((n) => String(n || '').toLowerCase()));
    const allPdfAtts = (em.attachments || []).filter((a) => (a.format || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(a.name || ''));
    const isNonInvoiceCircular = (name) => /^(?:thong[_%\s-]*tu|huong[_%\s-]*dan|quy[_%\s-]*dinh|nghi[_%\s-]*dinh)/i.test(String(name || '').trim());
    const invoicePdfAtts = allPdfAtts.filter((a) => !isNonInvoiceCircular(a.name || ''));
    const pdfAtts = invoicePdfAtts.length > 0 ? invoicePdfAtts : allPdfAtts;

    if (hasLinkedFolder) {
      if (pdfAtts.length > 0) {
        // Require EVERY invoice PDF attachment of this email to exist on disk (consistent with 3-way cross-check)
        return pdfAtts.every((a) => {
          const raw = String(a.name || '').toLowerCase();
          let decoded = raw;
          try { decoded = decodeURIComponent(raw); } catch (_) {}
          const norm = normalizeFileNameForMatch(a.name || '');
          return (raw && folderExactSet.has(raw)) || (decoded && folderExactSet.has(decoded)) || (norm && folderNormSet.has(norm));
        });
      }
      // ZIP-only email: check if extracted PDF matching the ZIP stem exists on disk
      const zipAtts = (em.attachments || []).filter((a) => (a.format || '').toLowerCase() === 'zip' || /\.zip$/i.test(a.name || ''));
      if (zipAtts.length > 0) {
        const hasExtractedPdf = zipAtts.some((za) => {
          const stem = normalizeFileNameForMatch(za.name || '').replace(/\.zip$/i, '');
          return stem && stem.length >= 4 && folderFiles.some((fn) => /\.pdf$/i.test(fn) && fn.includes(stem));
        });
        if (hasExtractedPdf) return true;
      }
      // Link-only / ZIP-only email: match by invoice number, lookup code, XML MST+date, or linked DB record
      const linkMatch = findMatchingDiskFilesForLinkEmail(em);
      if (linkMatch.hasAny) return true;
      return state.invoices.some((i) => i.emailKey === em.emailKey && i.fileSaved && (i.ext || 'pdf').toLowerCase() === 'pdf');
    }

    if (state.invoices.some((i) => i.emailKey === em.emailKey && (i.fileSaved || i.browserSaved) && (i.ext || 'pdf').toLowerCase() === 'pdf')) {
      return true;
    }
    return false;
  }

  function getEmailPairCompleteness(em) {
    if (!em) return { hasPdf: false, hasXml: false, status: 'missing_both' };
    const folderFiles = state.autoDlFolderFiles || [];
    const folderExactSet = new Set(folderFiles.map((n) => String(n || '').toLowerCase()));
    const folderNormSet = new Set(folderFiles.map((n) => normalizeFileNameForMatch(n)));
    const hasFileOnDisk = (name) => {
      const raw = String(name || '').toLowerCase();
      let dec = raw;
      try { dec = decodeURIComponent(raw); } catch (_) {}
      const norm = normalizeFileNameForMatch(name || '');
      return (raw && folderExactSet.has(raw)) || (dec && folderExactSet.has(dec)) || (norm && folderNormSet.has(norm));
    };
    const isNonInvoiceCircular = (name) => /^(?:thong[_%\s-]*tu|huong[_%\s-]*dan|quy[_%\s-]*dinh|nghi[_%\s-]*dinh)/i.test(String(name || '').trim());
    const atts = (em.attachments || []).filter((a) => !isNonInvoiceCircular(a.name || ''));
    const pdfAtts = atts.filter((a) => (a.format || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(a.name || ''));
    const xmlAtts = atts.filter((a) => (a.format || '').toLowerCase() === 'xml' || /\.xml$/i.test(a.name || ''));
    const zipAtts = atts.filter((a) => (a.format || '').toLowerCase() === 'zip' || /\.zip$/i.test(a.name || ''));
    const invNums = extractInvoiceNumbersFromEmail(em);

    let hasPdf = pdfAtts.some((a) => hasFileOnDisk(a.name));
    let hasXml = xmlAtts.some((a) => hasFileOnDisk(a.name));

    if (zipAtts.length > 0) {
      for (const za of zipAtts) {
        const stem = normalizeFileNameForMatch(za.name || '').replace(/\.zip$/i, '');
        if (stem && stem.length >= 4) {
          if (!hasPdf && folderFiles.some((fn) => /\.pdf$/i.test(fn) && fn.includes(stem))) hasPdf = true;
          if (!hasXml && folderFiles.some((fn) => /\.xml$/i.test(fn) && fn.includes(stem))) hasXml = true;
        }
      }
    }
    if (invNums.length > 0) {
      if (!hasPdf && folderFiles.some((fn) => /\.pdf$/i.test(fn) && invNums.some((num) => diskFileMatchesInvoiceNum(fn, num)))) hasPdf = true;
      if (!hasXml && folderFiles.some((fn) => /\.xml$/i.test(fn) && invNums.some((num) => diskFileMatchesInvoiceNum(fn, num)))) hasXml = true;
    }
    if (atts.length === 0) {
      const lm = findMatchingDiskFilesForLinkEmail(em);
      if (lm.hasPdf) hasPdf = true;
      if (lm.matchedFiles.some((n) => /\.xml$/i.test(n))) hasXml = true;
    }
    if (!hasPdf && emailHasSavedPdf(em)) hasPdf = true;

    const status = hasPdf && hasXml
      ? 'complete'
      : hasPdf
      ? 'missing_xml'
      : hasXml
      ? 'missing_pdf'
      : 'missing_both';
    return { hasPdf, hasXml, status };
  }

  function getStep4DateRange() {
    const nFrom = document.getElementById('wfNormDateFrom');
    const nTo = document.getElementById('wfNormDateTo');
    if (nFrom || nTo) {
      return {
        fromDate: (nFrom && nFrom.value) || '',
        toDate: (nTo && nTo.value) || ''
      };
    }
    return {
      fromDate: (document.getElementById('wfDateFrom') && document.getElementById('wfDateFrom').value) || '',
      toDate: (document.getElementById('wfDateTo') && document.getElementById('wfDateTo').value) || ''
    };
  }

  function syncStep4DateRangeFromStep1(force = false) {
    if (!force && state.step4DateCustom) return;
    const sFrom = (document.getElementById('wfDateFrom') && document.getElementById('wfDateFrom').value) || '';
    const sTo = (document.getElementById('wfDateTo') && document.getElementById('wfDateTo').value) || '';
    const nFrom = document.getElementById('wfNormDateFrom');
    const nTo = document.getElementById('wfNormDateTo');
    if (nFrom) nFrom.value = sFrom;
    if (nTo) nTo.value = sTo;
  }

  function setStep4QuickMonthRange(which) {
    state.step4DateCustom = true;
    const nFrom = document.getElementById('wfNormDateFrom');
    const nTo = document.getElementById('wfNormDateTo');
    if (which === 'all') {
      if (nFrom) nFrom.value = '';
      if (nTo) nTo.value = '';
      return;
    }
    const now = new Date();
    let y = now.getFullYear();
    let m = now.getMonth();
    if (which === 'last') {
      m -= 1;
      if (m < 0) { m = 11; y -= 1; }
    }
    const from = new Date(y, m, 1);
    const to = new Date(y, m + 1, 0);
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (nFrom) nFrom.value = fmt(from);
    if (nTo) nTo.value = fmt(to);
  }

  function setQuickMonthRange(which) {
    const now = new Date();
    let y = now.getFullYear();
    let m = now.getMonth();
    if (which === 'last') {
      m -= 1;
      if (m < 0) { m = 11; y -= 1; }
    }
    const from = new Date(y, m, 1);
    const to = new Date(y, m + 1, 0);
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const elFrom = document.getElementById('wfDateFrom');
    const elTo = document.getElementById('wfDateTo');
    if (elFrom) elFrom.value = fmt(from);
    if (elTo) elTo.value = fmt(to);
    syncStep4DateRangeFromStep1(false);
    renderWorkflowView();
  }

  function normalizeVendorFolderKey(name) {
    let s = String(name || '')
      .toLocaleLowerCase('vi-VN')
      .replace(/[<>:"/\|?* -.,;()\[\]{}\-–_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!s) return '';
    const stripped = s
      .replace(/(cong ty|công ty|cty|tnhh|mtv|mot thanh vien|một thành viên|co phan|cổ phần|cp|tm|dv|thuong mai|thương mại|dich vu|dịch vụ|san xuat|sản xuất|sx|dau tu|đầu tư|phat trien|phát triển|xay dung|xây dựng|chi nhanh|chi nhánh|cn|van phong dai dien|vpdd)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const core = stripped.length >= 4 ? stripped : s;
    return core
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function scanNormalizedDiskState(rootDirHandle) {
    const diskState = {
      hasRoot: Boolean(rootDirHandle),
      fileNamesSet: new Set(),
      filePathsSet: new Set(),
      vendorFoldersByKey: new Map(),
      monthVendorFolders: new Map()
    };
    if (!rootDirHandle) return diskState;
    try {
      if (window.PinFileStorage && window.PinFileStorage.checkDirectoryPermission) {
        const perm = await window.PinFileStorage.checkDirectoryPermission(rootDirHandle, false);
        if (!perm.granted) return diskState;
      }
      const walk = async (dirHandle, relParts, depth) => {
        if (depth > 3) return;
        for await (const [name, handle] of dirHandle.entries()) {
          const nextParts = [...relParts, name];
          if (handle.kind === 'file' && /\.(pdf|xml|zip|xlsx|xls)$/i.test(name)) {
            diskState.fileNamesSet.add(String(name).toLowerCase());
            diskState.filePathsSet.add(nextParts.join('/').toLowerCase());
          } else if (handle.kind === 'directory') {
            if (depth === 1 && /^th[aá]ng\s*\d+/i.test(relParts[0] || '')) {
              const vKey = normalizeVendorFolderKey(name);
              if (vKey && !diskState.vendorFoldersByKey.has(vKey)) {
                diskState.vendorFoldersByKey.set(vKey, name);
              }
              const mKey = `${String(relParts[0] || '').toLowerCase()}|${vKey}`;
              if (vKey && !diskState.monthVendorFolders.has(mKey)) {
                diskState.monthVendorFolders.set(mKey, name);
              }
            }
            if (depth < 3) {
              await walk(handle, nextParts, depth + 1);
            }
          }
        }
      };
      await walk(rootDirHandle, [], 0);
    } catch (_) {}
    return diskState;
  }

  function reconcileRowWithNormalizedDisk(rowObj, diskState) {
    if (!rowObj) return;
    rowObj.displayPath = computeNormalizedPreviewPath(rowObj);
    const targetPathLower = String(rowObj.displayPath || '').toLowerCase();
    const targetFileLower = String((rowObj.displayPath || '').split('/').pop() || '').toLowerCase();
    const fileSet = (diskState && diskState.fileNamesSet) || new Set();
    const pathSet = (diskState && diskState.filePathsSet) || new Set();
    const existsOnDisk = Boolean(
      (targetPathLower && pathSet.has(targetPathLower)) ||
      (targetFileLower && fileSet.has(targetFileLower))
    );
    const wasPreviouslyNormalized = Boolean(rowObj.alreadyNormalized);
    rowObj.alreadyNormalized = existsOnDisk;
    if (existsOnDisk) {
      rowObj.checked = false;
      rowObj.statusText = 'Đã chuẩn hóa';
      rowObj.statusClass = 'badge-success';
    } else {
      if (wasPreviouslyNormalized || rowObj.statusText === 'Đã chuẩn hóa' || rowObj.statusText === 'Đã chuẩn hóa trước đó' || rowObj.statusText === 'Đã lưu chuẩn' || rowObj.statusText === 'Đã có sẵn') {
        rowObj.checked = true;
      }
      if (typeof rowObj.checked !== 'boolean') rowObj.checked = true;
      rowObj.statusText = 'Chưa chuẩn hóa';
      rowObj.statusClass = 'badge-warning';
    }
  }

  function getSelectedAllowedExts() {
    const checked = Array.from(document.querySelectorAll('.wf-ext-cb:checked')).map((c) => c.value);
    return checked.length ? checked : ['pdf'];
  }

  function extractCompanyFromSubject(subject) {
    let s = String(subject || '').trim();
    if (!s) return '';
    // Cut trailing email boilerplate right away so it never leaks into company name
    s = s.replace(/\s+(?:gửi|phát\s*hành|thông\s*báo|kính\s*gửi|v\/v|hóa\s*đơn\s*(?:gtgt|điện\s*tử)|cho\s+công\s*ty)\b.*$/i, '').trim();
    const buyerName = (state.companyProfile && state.companyProfile.tenCongTy) ? state.companyProfile.tenCongTy.toLowerCase() : '';
    const m = s.match(/((?:CÔNG\s*TY|CTY|DOANH\s*NGHIỆP|DNTN|CHI\s*NHÁNH|HỘ\s*KINH\s*DOANH)[^\n\r]{2,140}?)(?=\s+[-–]\s*(?:\d|MST)|$)/i);
    if (m && m[1]) {
      const cand = m[1].trim();
      if (buyerName && cand.toLowerCase().includes(buyerName.slice(0, 18))) return '';
      if (/nguyễn kim đà nẵng/i.test(cand)) return '';
      return window.PinFileStorage.shortenCompanyName(cand);
    }
    return '';
  }

  function computeNormalizedPreviewPath(item) {
    const normFields = {
      tenNcc: item.shortVendor,
      ngayHoaDon: item.ngayHoaDon,
      soHoaDon: item.soHoaDon || 'Chưa rõ số'
    };
    return window.PinFileStorage.buildReadableNormalizedPath
      ? window.PinFileStorage.buildReadableNormalizedPath(normFields, 'pdf').displayPath
      : window.PinFileStorage.buildTargetPath(normFields, 'pdf', '', 'month_vendor').displayPath;
  }

  function getFilteredStep4Pairs() {
    const items = state.normalizePreviewItems || [];
    const q = ((document.getElementById('wfSearchInput') && document.getElementById('wfSearchInput').value) || '').trim().toLowerCase();
    const stFilter = (document.getElementById('wfStatusFilter') && document.getElementById('wfStatusFilter').value) || 'all';
    const hideAlreadyNorm = Boolean(document.getElementById('chkWfHideAlreadyNorm') && document.getElementById('chkWfHideAlreadyNorm').checked);
    return items
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => {
        if (hideAlreadyNorm && (r.alreadyNormalized || ['Đã chuẩn hóa', 'Đã chuẩn hóa trước đó', 'Đã lưu chuẩn', 'Đã có sẵn'].includes(r.statusText))) {
          return false;
        }
        if (q) {
          const hay = `${r.originalName} ${r.shortVendor} ${r.soHoaDon} ${r.displayPath}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (stFilter === 'unresolved') {
          const missName = !r.shortVendor || r.shortVendor === 'Nhà cung cấp' || r.shortVendor.length <= 2;
          const missNum = !r.soHoaDon || r.soHoaDon === 'Chưa rõ số';
          return missName || missNum;
        }
        if (stFilter === 'needs_review') {
          const missMst = !r.mstNcc || String(r.mstNcc).trim().length < 10;
          const missAmt = !r.fields || !Number(r.fields.tongThanhToan);
          const isOcr = Boolean(r.fields && r.fields.needsOcr);
          const missNum = !r.soHoaDon || r.soHoaDon === 'Chưa rõ số';
          return missMst || missAmt || isOcr || missNum;
        }
        return true;
      });;
  }

  function syncStep4SelectAllCheckbox() {
    const cbAll = document.getElementById('wfPvSelectAll');
    if (!cbAll) return;
    const filteredPairs = getFilteredStep4Pairs();
    const visChecked = filteredPairs.filter(({ r }) => r.checked).length;
    cbAll.checked = filteredPairs.length > 0 && visChecked === filteredPairs.length;
    cbAll.indeterminate = visChecked > 0 && visChecked < filteredPairs.length;
  }

  function renderStep4PreviewTable() {
    const tbody = document.getElementById('wfNormalizedTableBody');
    if (!tbody) return;
    const items = state.normalizePreviewItems || [];
    const q = ((document.getElementById('wfSearchInput') && document.getElementById('wfSearchInput').value) || '').trim().toLowerCase();
    const stFilter = (document.getElementById('wfStatusFilter') && document.getElementById('wfStatusFilter').value) || 'all';
    const hideAlreadyNorm = Boolean(document.getElementById('chkWfHideAlreadyNorm') && document.getElementById('chkWfHideAlreadyNorm').checked);
    const filteredPairs = getFilteredStep4Pairs();
    const cbAll = document.getElementById('wfPvSelectAll');
    if (cbAll) {
      const visChecked = filteredPairs.filter(({ r }) => r.checked).length;
      cbAll.checked = filteredPairs.length > 0 && visChecked === filteredPairs.length;
      cbAll.indeterminate = visChecked > 0 && visChecked < filteredPairs.length;
    }
    if (filteredPairs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">Không có hóa đơn PDF nào khớp điều kiện xem trước. Hãy bấm "1. Đọc &amp; Xem trước".</td></tr>';
      return;
    }
    tbody.innerHTML = filteredPairs.map(({ r, idx }) => {
      const xmlBadge = r.hasPairedXml
        ? '<span class="badge badge-success" style="margin-left:4px;">XML+PDF</span>'
        : '<span class="badge badge-muted" style="margin-left:4px;">Thiếu XML</span>';
      const typeBadge = r.invoiceTypeBadge
        ? `<span class="badge ${r.invoiceTypeClass || 'badge-warning'}" style="margin-left:4px;">${escapeHtml(r.invoiceTypeBadge)}</span>`
        : '';
      return `
      <tr>
        <td><input type="checkbox" class="wf-pv-cb" data-idx="${idx}" ${r.checked ? 'checked' : ''}></td>
        <td style="font-size:12px;">
          <div>${escapeHtml(r.originalName)}</div>
          <button type="button" class="btn btn-secondary btn-sm wf-pv-view-pdf" data-idx="${idx}" style="margin-top:4px; padding:2px 7px; font-size:11px;">Xem PDF</button>
        </td>
        <td><input type="text" class="input wf-pv-vendor" data-idx="${idx}" value="${escapeHtml(r.shortVendor)}" style="min-width:160px; padding:4px 8px; font-size:12.5px;"></td>
        <td><input type="date" class="input wf-pv-date" data-idx="${idx}" value="${escapeHtml(r.ngayHoaDon)}" style="padding:4px 6px; font-size:12.5px;"></td>
        <td><input type="text" class="input wf-pv-sohd" data-idx="${idx}" value="${escapeHtml(r.soHoaDon)}" style="width:105px; padding:4px 8px; font-size:12.5px;"></td>
        <td>
          <code class="wf-pv-path" data-idx="${idx}">${escapeHtml(r.displayPath)}</code>
          <span class="badge ${r.statusClass || 'badge-info'}" style="margin-left:4px;">${escapeHtml(r.statusText || 'Xem trước')}</span>
          ${xmlBadge}${typeBadge}
        </td>
      </tr>`;
    }).join('');

    tbody.querySelectorAll('.wf-pv-cb').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        if (items[idx]) {
          items[idx].checked = e.target.checked;
          saveStep4ManualEdit(items[idx]);
        }
        syncStep4SelectAllCheckbox();
      });
    });
    tbody.querySelectorAll('.wf-pv-view-pdf').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const idx = Number(e.target.dataset.idx);
        const it = items[idx];
        if (!it || !it.buffer) return;
        const blob = new Blob([it.buffer], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      });
    });
    const STEP4_SHARED_RELAY_RE = /meinvoice|misa|wininvoice|easyinvoice|viettel|vnpt|bkav|icorp|minvoice|ehoadon|vin-hoadon|hoadon|einvoice|cyberbill|hilo|softdreams|efy|newca|thaison|noreply|no-reply|gmail\.com|yahoo\.com|outlook\.com/i;
    const isSameCompanyRow = (cur, other) => {
      if (!cur || !other) return false;
      const curMst = (cur.mstNcc || '').replace(/[^0-9]/g, '');
      const oMst = (other.mstNcc || '').replace(/[^0-9]/g, '');
      if (curMst || oMst) {
        return Boolean(curMst && oMst && curMst === oMst);
      }
      const curOrig = cur.originalVendorKey || '';
      const oOrig = other.originalVendorKey || '';
      if (curOrig && oOrig && curOrig === oOrig) return true;
      const curSender = (cur.senderEmail || '').trim().toLowerCase();
      const oSender = (other.senderEmail || '').trim().toLowerCase();
      if (curSender && oSender && curSender === oSender && !STEP4_SHARED_RELAY_RE.test(curSender)) return true;
      return false;
    };
    const updateRowUi = (idx, reconcileDisk = true) => {
      const it = items[idx];
      if (!it) return;
      if (reconcileDisk && state.lastNormDiskState) {
        const prevChecked = it.checked;
        reconcileRowWithNormalizedDisk(it, state.lastNormDiskState);
        if (!it.alreadyNormalized && prevChecked === true) it.checked = true;
      } else {
        it.displayPath = computeNormalizedPreviewPath(it);
      }
      const pathEl = tbody.querySelector(`.wf-pv-path[data-idx="${idx}"]`);
      if (pathEl) {
        pathEl.textContent = it.displayPath;
        const badgeEl = pathEl.nextElementSibling;
        if (badgeEl && badgeEl.classList.contains('badge')) {
          badgeEl.className = `badge ${it.statusClass || 'badge-info'}`;
          badgeEl.style.marginLeft = '4px';
          badgeEl.textContent = it.statusText || 'Chưa chuẩn hóa';
        }
      }
      const cbEl = tbody.querySelector(`.wf-pv-cb[data-idx="${idx}"]`);
      if (cbEl) cbEl.checked = Boolean(it.checked);
    };
    tbody.querySelectorAll('.wf-pv-vendor').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.idx);
        if (items[idx]) { items[idx].shortVendor = e.target.value; updateRowUi(idx, false); }
      });
      inp.addEventListener('change', async (e) => {
        const idx = Number(e.target.dataset.idx);
        const cur = items[idx];
        if (!cur) return;
        const newName = e.target.value.trim();
        cur.shortVendor = newName;
        updateRowUi(idx, true);
        // Propagate edited vendor name ONLY to rows of the exact same company (same MST, or when no MST, same originalVendorKey / non-shared senderEmail)
        const related = [];
        if (newName && newName.length > 2) {
          items.forEach((other, j) => {
            if (j === idx) return;
            if (isSameCompanyRow(cur, other)) {
              other.shortVendor = newName;
              updateRowUi(j, true);
              const otherInp = tbody.querySelector(`.wf-pv-vendor[data-idx="${j}"]`);
              if (otherInp) otherInp.value = newName;
              related.push(other);
            }
          });
        }
        syncStep4SelectAllCheckbox();
        await saveVendorAliasEntries([cur]);
        await saveStep4ManualEdit(cur);
        if (related.length > 0) await saveStep4ManualEditsBatch(related);
        await renderVendorAliasesSettings();
      });
    });
    tbody.querySelectorAll('.wf-pv-date').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        if (items[idx]) {
          items[idx].ngayHoaDon = e.target.value;
          updateRowUi(idx, true);
          syncStep4SelectAllCheckbox();
          saveStep4ManualEdit(items[idx]);
        }
      });
    });
    tbody.querySelectorAll('.wf-pv-sohd').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.idx);
        if (items[idx]) { items[idx].soHoaDon = e.target.value; updateRowUi(idx, false); }
      });
      inp.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        if (items[idx]) {
          items[idx].soHoaDon = e.target.value.trim();
          updateRowUi(idx, true);
          syncStep4SelectAllCheckbox();
          saveStep4ManualEdit(items[idx]);
        }
      });
    });
  }

  async function getStep4ManualEditsMap() {
    if (!window.PinDatabase || !window.PinDatabase.getSetting) return {};
    return (await window.PinDatabase.getSetting('step4ManualEdits')) || {};
  }

  async function saveStep4ManualEdit(item) {
    if (!item || !item.originalName || !window.PinDatabase || !window.PinDatabase.setSetting) return;
    const key = normalizeFileNameForMatch(item.originalName);
    if (!key) return;
    const map = await getStep4ManualEditsMap();
    map[key] = {
      shortVendor: item.shortVendor || '',
      ngayHoaDon: item.ngayHoaDon || '',
      soHoaDon: item.soHoaDon || '',
      checked: Boolean(item.checked),
      updatedAt: new Date().toISOString()
    };
    await window.PinDatabase.setSetting('step4ManualEdits', map);
  }

  async function saveStep4ManualEditsBatch(items) {
    if (!Array.isArray(items) || items.length === 0 || !window.PinDatabase || !window.PinDatabase.setSetting) return;
    const map = await getStep4ManualEditsMap();
    let changed = false;
    for (const item of items) {
      if (!item || !item.originalName) continue;
      const key = normalizeFileNameForMatch(item.originalName);
      if (!key) continue;
      map[key] = {
        shortVendor: item.shortVendor || '',
        ngayHoaDon: item.ngayHoaDon || '',
        soHoaDon: item.soHoaDon || '',
        checked: Boolean(item.checked),
        updatedAt: new Date().toISOString()
      };
      changed = true;
    }
    if (changed) await window.PinDatabase.setSetting('step4ManualEdits', map);
  }

  async function getVendorAliasMap() {
    if (!window.PinDatabase || !window.PinDatabase.getSetting) return {};
    return (await window.PinDatabase.getSetting('vendorAliasMap')) || {};
  }

  async function saveVendorAliasEntries(items) {
    if (!window.PinDatabase || !window.PinDatabase.setSetting) return;
    const map = await getVendorAliasMap();
    let changed = false;
    for (const it of items) {
      const sv = String(it.shortVendor || '').trim();
      if (!sv || sv === 'Nhà cung cấp' || sv.length <= 2 || /^hàng(\s*hóa)?$|^stt$|^đơn\s*vị$/i.test(sv)) continue;
      const hasMst = Boolean(it.mstNcc && it.mstNcc.replace(/[^0-9]/g, ''));
      if (hasMst) {
        map[`mst:${it.mstNcc.replace(/[^0-9]/g, '')}`] = sv;
        changed = true;
      } else {
        if (it.filePrefix && !/^[1-6][ck]\d{2}[a-z0-9]{2,5}$/i.test(it.filePrefix) && it.filePrefix.length >= 10) {
          map[`prefix:${it.filePrefix.toLowerCase()}`] = sv;
          changed = true;
        }
        if (it.senderEmail && !/meinvoice|misa|wininvoice|easyinvoice|viettel|vnpt|bkav|icorp|minvoice|ehoadon|vin-hoadon|hoadon|einvoice|cyberbill|hilo|softdreams|efy|newca|thaison|noreply|no-reply|gmail\.com|yahoo\.com|outlook\.com/i.test(it.senderEmail)) {
          map[`sender:${it.senderEmail.toLowerCase()}`] = sv;
          changed = true;
        }
      }
    }
    if (changed) await window.PinDatabase.setSetting('vendorAliasMap', map);
  }

  async function runStep4PreviewNormalize() {
    const statusEl = document.getElementById('wfNormalizeStatus');
    if (statusEl) statusEl.textContent = 'Đang đọc PDF trong khung thời gian để tạo bảng xem trước...';
    const vendorAliasMap = await getVendorAliasMap();
    const step4ManualEdits = await getStep4ManualEditsMap();

    const { fromDate, toDate } = getStep4DateRange();
    state.lastNormPreviewRange = { fromDate, toDate };

    const rawItems = [];
    const rawXmlItems = [];
    if (state.autoDlDirHandle) {
      const dirRes = await window.PinFileStorage.readAllFilesFromDirectory(state.autoDlDirHandle);
      if (dirRes.ok) {
        const zipFiles = [];
        dirRes.files.forEach((f) => {
          if (/\.xml$/i.test(f.name)) {
            rawXmlItems.push({ fileName: f.name, buffer: f.buffer });
          } else if (/\.zip$/i.test(f.name)) {
            zipFiles.push(f);
          } else {
            rawItems.push({ fileName: f.name, buffer: f.buffer, lastModified: f.lastModified, emailKey: '' });
          }
        });
        if (zipFiles.length > 0 && window.PinFileStorage.extractZipEntries) {
          const existingPdfNames = new Set(rawItems.map((x) => x.fileName.toLowerCase()));
          const existingXmlNames = new Set(rawXmlItems.map((x) => x.fileName.toLowerCase()));
          for (const zf of zipFiles) {
            const entries = await window.PinFileStorage.extractZipEntries(zf.buffer);
            for (const ent of entries) {
              const lower = ent.name.toLowerCase();
              if (/\.xml$/i.test(ent.name)) {
                if (!existingXmlNames.has(lower)) {
                  existingXmlNames.add(lower);
                  rawXmlItems.push({ fileName: ent.name, buffer: ent.buffer });
                }
              } else if (/\.pdf$/i.test(ent.name)) {
                if (!existingPdfNames.has(lower)) {
                  existingPdfNames.add(lower);
                  rawItems.push({ fileName: ent.name, buffer: ent.buffer, lastModified: zf.lastModified, emailKey: '' });
                }
              }
            }
          }
        }
      }
    }
    for (const inv of state.invoices) {
      const extLower = (inv.ext || 'pdf').toLowerCase();
      if (inv.blobKey && window.PinDatabase.getFileBlob) {
        const b = await window.PinDatabase.getFileBlob(inv.blobKey);
        if (b && b.buffer) {
          if (extLower === 'pdf' && !rawItems.some((x) => x.fileName.toLowerCase() === (inv.originalFileName || '').toLowerCase())) {
            rawItems.push({ fileName: inv.originalFileName || 'invoice.pdf', buffer: b.buffer, lastModified: inv.receivedAt, emailKey: inv.emailKey || '', existingInv: inv });
          } else if (extLower === 'xml' && !rawXmlItems.some((x) => x.fileName.toLowerCase() === (inv.originalFileName || '').toLowerCase())) {
            rawXmlItems.push({ fileName: inv.originalFileName || 'invoice.xml', buffer: b.buffer });
          }
        }
      }
    }

    // Index XML invoices for 100% font-accurate XML+PDF pairing
    const xmlByMstSo = new Map();
    const xmlBySoList = new Map();
    const xmlByBase = new Map();
    const xmlByExactName = new Map();
    for (const xit of rawXmlItems) {
      try {
        const xmlText = new TextDecoder('utf-8').decode(new Uint8Array(xit.buffer));
        const xParsed = window.PinInvoiceParser.parseXmlInvoice(xmlText);
        if (xParsed && xParsed.ok && xParsed.fields) {
          const xf = xParsed.fields;
          const xSo = String(xf.soHoaDon || '').trim().replace(/^0+(?=\d)/, '');
          const xMst = String(xf.mstNcc || '').replace(/[^0-9]/g, '');
          const xBase = xit.fileName.replace(/\s*\(\d+\)(?=\.xml$)/i, '').replace(/\.xml$/i, '').toLowerCase();
          const entry = { fileName: xit.fileName, baseName: xBase, buffer: xit.buffer, fields: xf, mstDigits: xMst, soClean: xSo };
          if (xMst && xSo) xmlByMstSo.set(`${xMst}_${xSo}`, entry);
          if (xSo) {
            const arr = xmlBySoList.get(xSo) || [];
            arr.push(entry);
            xmlBySoList.set(xSo, arr);
          }
          if (xBase) xmlByBase.set(xBase, entry);
          xmlByExactName.set(normalizeFileNameForMatch(xit.fileName), entry);
        }
      } catch (_) {}
    }

    // Deduplicate browser copy files like "1C26TGX_00039313 (1).pdf" when base exists or same SHA-256
    const seenBaseNames = new Set();
    const seenHashes = new Set();
    const items = [];
    const sortedRaw = [...rawItems].sort((a, b) => (/\(\d+\)\.pdf$/i.test(a.fileName) ? 1 : 0) - (/\(\d+\)\.pdf$/i.test(b.fileName) ? 1 : 0));
    for (const it of sortedRaw) {
      if (!/\.pdf$/i.test(it.fileName)) continue;
      const baseName = it.fileName.replace(/\s*\(\d+\)(?=\.pdf$)/i, '').toLowerCase();
      if (seenBaseNames.has(baseName)) continue;
      const sha = await computeSha256Fast(it.buffer);
      if (sha && seenHashes.has(sha)) continue;
      seenBaseNames.add(baseName);
      if (sha) seenHashes.add(sha);
      items.push(it);
    }

    const normDiskState = await scanNormalizedDiskState(state.rootDirHandle);
    state.lastNormDiskState = normDiskState;

    const buyerMstDigits = getBuyerMstDigits();
    const isBuyerOrBogusNum = (num) => {
      const clean = String(num || '').trim();
      if (!clean) return true;
      if (buyerMstDigits && clean === buyerMstDigits) return true;
      if (/^0{0,7}1$/.test(clean)) return true; // often "Mẫu số: 1"
      return false;
    };
    const stripLeadingZeros = (num) => {
      const s = String(num || '').trim();
      return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
    };
    const extractInvoiceNumberFromFilename = (fileName) => {
      let s = String(fileName || '').replace(/\s*\(\d+\)(?=\.pdf$)/i, '').replace(/\.pdf$/i, '');
      if (buyerMstDigits) s = s.replace(new RegExp(`[_-]${buyerMstDigits}$`), '');
      // Pattern: SERIES_NUMBER (e.g. 1C26TDN_00042720, 1C26TTP_40, C26TTX_00029799signed)
      const mSeries = s.match(/^[A-Z0-9]{4,12}[_-]0*([0-9]{1,10})(?:signed|_signed|-signed)?/i);
      if (mSeries && !isBuyerOrBogusNum(mSeries[1])) return mSeries[1];
      const mLast = s.match(/[_-]0*([0-9]{1,10})(?:signed|_signed|-signed)?$/i);
      if (mLast && !isBuyerOrBogusNum(mLast[1])) return mLast[1];
      return '';
    };
    const extractInvoiceNumberFromText = (str) => {
      const s = String(str || '');
      const m1 = s.match(/(?:h[oó]a\s*[đd][oơ]n(?:\s*[đd]i[eệ]n\s*t[uử])?|hđ|s[oố])\s*(?:h[oó]a\s*[đd][oơ]n)?\s*[:\-_#]*\s*0*([0-9]{1,10})\b/i);
      if (m1 && !isBuyerOrBogusNum(m1[1])) return m1[1];
      return '';
    };
    const extractDateFromText = (str) => {
      const s = String(str || '');
      let m = s.match(/(\d{4})[-_](\d{2})[-_](\d{2})/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
      m = s.match(/(\d{1,2})[\/_.-](\d{1,2})[\/_.-](\d{4})/);
      if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      return '';
    };
    const extractMstFromText = (str) => {
      const m = String(str || '').match(/^([0-9]{10}(?:[0-9]{3})?)[_-]/);
      if (!m) return '';
      const mst = m[1].length === 13 ? `${m[1].slice(0, 10)}-${m[1].slice(10)}` : m[1];
      return mst.replace(/[^0-9]/g, '') === buyerMstDigits ? '' : mst;
    };

    const SHARED_RELAY_RE = /meinvoice|misa|viettel|vnpt|bkav|softdreams|icorp|easyinvoice|wininvoice|minvoice|hilo|cyberbill|efy|matbao|newca|thaison|einvoice|vin-hoadon|hoadon|noreply|no-reply/i;
    const previewList = [];
    for (const item of items) {
      const fnInvNum = extractInvoiceNumberFromFilename(item.fileName);
      const fnMst = extractMstFromText(item.fileName);
      const fnMstDigits = fnMst.replace(/[^0-9]/g, '');
      const cleanName = item.fileName.replace(/\s*\(\d+\)(?=\.pdf$)/i, '').toLowerCase();
      const pdfBase = item.fileName.replace(/\s*\(\d+\)(?=\.pdf$)/i, '').replace(/\.pdf$/i, '').toLowerCase();

      // Match linkedEmail strictly: exact emailKey -> exact attachment filename -> MST + invNo -> unique invNo
      const linkedEmail =
        state.emails.find((e) => item.emailKey && e.emailKey === item.emailKey) ||
        state.emails.find((e) => (e.attachments || []).some((a) => (a.name || '').toLowerCase() === cleanName)) ||
        (fnMstDigits && fnInvNum
          ? state.emails.find((e) => (e.bodyText || '').includes(fnMstDigits) && extractInvoiceNumbersFromEmail(e).some((num) => stripLeadingZeros(num) === stripLeadingZeros(fnInvNum)))
          : null) ||
        (fnInvNum ? state.emails.find((e) => extractInvoiceNumbersFromEmail(e).some((num) => stripLeadingZeros(num) === stripLeadingZeros(fnInvNum))) : null) ||
        (fnInvNum && fnInvNum.length >= 3 ? state.emails.find((e) => (e.subject || '').includes(fnInvNum)) : null) ||
        null;

      // STEP 4 XML-FIRST: Pair XML before trusting PDF text
      const fnSoClean = stripLeadingZeros(fnInvNum || '');
      let pairedXml =
        xmlByBase.get(pdfBase) ||
        (fnMstDigits && fnSoClean && xmlByMstSo.get(`${fnMstDigits}_${fnSoClean}`)) ||
        null;
      if (!pairedXml && linkedEmail && Array.isArray(linkedEmail.attachments)) {
        for (const att of linkedEmail.attachments) {
          if (/\.xml$/i.test(att.name || '')) {
            const xFound = xmlByExactName.get(normalizeFileNameForMatch(att.name || ''));
            if (xFound) { pairedXml = xFound; break; }
          }
        }
      }
      if (!pairedXml && pdfBase.length >= 6) {
        for (const [xBaseKey, xEntry] of xmlByBase.entries()) {
          if (xBaseKey.includes(pdfBase) || pdfBase.includes(xBaseKey)) {
            pairedXml = xEntry;
            break;
          }
        }
      }
      if (!pairedXml && fnSoClean) {
        const candidatesBySo = xmlBySoList.get(fnSoClean) || [];
        if (candidatesBySo.length === 1) {
          const c = candidatesBySo[0];
          const mstConflict = fnMstDigits && c.mstDigits && fnMstDigits !== c.mstDigits;
          const pdfSer = (pdfBase.match(/^([a-z0-9]{5,10})[_-]/i) || [])[1] || '';
          const xmlSer = (c.baseName.match(/^([a-z0-9]{5,10})[_-]/i) || [])[1] || '';
          const serConflict = pdfSer && xmlSer && pdfSer !== xmlSer && !pdfSer.includes(xmlSer) && !xmlSer.includes(pdfSer);
          if (!mstConflict && !serConflict) {
            pairedXml = c;
          }
        }
      }

      const xmlFields = pairedXml && pairedXml.fields ? pairedXml.fields : null;
      const xmlComplete = Boolean(xmlFields && xmlFields.tenNcc && xmlFields.ngayHoaDon && xmlFields.soHoaDon && xmlFields.mstNcc);
      if (state.cancelRequested) break;
      let parsed = xmlComplete ? { ok: true, fields: { ...xmlFields }, rawText: '' } : await parsePdfInvoiceFast(item.buffer, { fileName: item.originalName || item.fileName, lastModified: item.lastModified });
      let fields = (parsed && parsed.fields) ? { ...parsed.fields } : {};

      const matchedDbInv = item.existingInv || state.invoices.find(
        (i) => (i.originalFileName || '').toLowerCase() === cleanName ||
               (fnMstDigits && fnInvNum && i.fields && (i.fields.mstNcc || '').replace(/[^0-9]/g, '') === fnMstDigits && stripLeadingZeros(i.fields.soHoaDon) === stripLeadingZeros(fnInvNum))
      );

      if (matchedDbInv && matchedDbInv.fields) {
        fields.tenNcc = fields.tenNcc || matchedDbInv.fields.tenNcc;
        fields.ngayHoaDon = fields.ngayHoaDon || matchedDbInv.fields.ngayHoaDon;
        if (!isBuyerOrBogusNum(matchedDbInv.fields.soHoaDon)) {
          fields.soHoaDon = fields.soHoaDon || matchedDbInv.fields.soHoaDon;
        }
        fields.mstNcc = fields.mstNcc || matchedDbInv.fields.mstNcc;
      }

      if (linkedEmail && linkedEmail.bodyText) {
        const bodyParsed = window.PinInvoiceParser.parseInvoiceFieldsFromText(linkedEmail.bodyText);
        if (bodyParsed) {
          fields.tenNcc = fields.tenNcc || bodyParsed.tenNcc;
          if (isBuyerOrBogusNum(fields.soHoaDon) && !isBuyerOrBogusNum(bodyParsed.soHoaDon)) {
            fields.soHoaDon = bodyParsed.soHoaDon;
          }
          fields.ngayHoaDon = fields.ngayHoaDon || bodyParsed.ngayHoaDon;
          fields.mstNcc = fields.mstNcc || bodyParsed.mstNcc;
          fields.kyHieu = fields.kyHieu || bodyParsed.kyHieu;
        }
      }
      if (!fields.mstNcc) {
        fields.mstNcc = extractMstFromText(item.fileName);
      }

      // Cross-check Vendor Name from Email Subject / Sender / PDF
      const subCo = linkedEmail ? extractCompanyFromSubject(linkedEmail.subject) : '';
      const bodyCo = linkedEmail ? extractCompanyFromSubject(linkedEmail.bodyText || '') : '';
      const E_INV_SOFTWARE_RE = /meinvoice|misa|viettel|vnpt|bkav|softdreams|icorp|easyinvoice|wininvoice|minvoice|hilo|cyberbill|efy|matbao|newca|th[aá]i\s*s[oơ]n|thai\s*son|e-?invoice|không rõ/i;
      const goodSender = linkedEmail && linkedEmail.senderName && linkedEmail.senderName.trim().length > 2 &&
        !E_INV_SOFTWARE_RE.test(linkedEmail.senderName)
        ? window.PinFileStorage.shortenCompanyName(linkedEmail.senderName)
        : '';
      const cleanPdfVendor = fields.tenNcc ? window.PinFileStorage.shortenCompanyName(fields.tenNcc) : '';
      const pdfVendorLooksBad = !cleanPdfVendor || cleanPdfVendor.length <= 2 ||
        E_INV_SOFTWARE_RE.test(cleanPdfVendor) ||
        /nguyễn kim đà nẵng|tui suneo|nhà cung cấp|quý khách|^hàng(\s*hóa)?$|^stt$|^đơn\s*vị$/i.test(cleanPdfVendor);
      if (subCo && (pdfVendorLooksBad || cleanPdfVendor.length > 55)) {
        fields.tenNcc = subCo;
      } else if (pdfVendorLooksBad) {
        fields.tenNcc = subCo || bodyCo || goodSender || '';
      } else {
        fields.tenNcc = cleanPdfVendor;
      }

      if ((!fields.tenNcc || fields.tenNcc.trim().length <= 2) && fields.mstNcc) {
        const mstClean = fields.mstNcc.replace(/[^0-9]/g, '');
        const vMatch = state.vendors.find((v) => (v.mstNcc || '').replace(/[^0-9]/g, '') === mstClean) ||
          state.invoices.find((i) => i.fields && (i.fields.mstNcc || '').replace(/[^0-9]/g, '') === mstClean && i.fields.tenNcc);
        if (vMatch) {
          fields.tenNcc = window.PinFileStorage.shortenCompanyName(vMatch.tenNcc || (vMatch.fields && vMatch.fields.tenNcc) || '');
        }
      }

      // Step 4 Priority: Pair with XML FIRST if available (XML provides 100% font-accurate vendor, date, invoice number & amounts)
      const emailSubjSoHd = linkedEmail ? extractInvoiceNumberFromText(linkedEmail.subject) : '';
      const emailBodySoHd = linkedEmail ? extractInvoiceNumberFromText(linkedEmail.bodyText || '') : '';
      const pdfSoHd = isBuyerOrBogusNum(fields.soHoaDon) ? '' : stripLeadingZeros(fields.soHoaDon);
      fields.soHoaDon = stripLeadingZeros(pdfSoHd || fnInvNum || emailSubjSoHd || emailBodySoHd || '');

      const soStripped = stripLeadingZeros(fields.soHoaDon || fnInvNum || '');
      const mstCleanForXml = String(fields.mstNcc || '').replace(/[^0-9]/g, '');
      if (!pairedXml && mstCleanForXml && soStripped) {
        pairedXml = xmlByMstSo.get(`${mstCleanForXml}_${soStripped}`) || null;
      }
      if (!pairedXml && soStripped) {
        const candidatesBySo = xmlBySoList.get(soStripped) || [];
        if (candidatesBySo.length === 1) {
          const c = candidatesBySo[0];
          const mstConflict = mstCleanForXml && c.mstDigits && mstCleanForXml !== c.mstDigits;
          if (!mstConflict) pairedXml = c;
        }
      }
      if (pairedXml && pairedXml.fields) {
        const xf = pairedXml.fields;
        if (xf.tenNcc) fields.tenNcc = xf.tenNcc;
        if (xf.mstNcc) fields.mstNcc = xf.mstNcc;
        if (xf.kyHieu) fields.kyHieu = xf.kyHieu;
        if (xf.ngayHoaDon) fields.ngayHoaDon = xf.ngayHoaDon;
        if (xf.soHoaDon && !isBuyerOrBogusNum(xf.soHoaDon)) fields.soHoaDon = stripLeadingZeros(xf.soHoaDon);
        if (xf.tienTruocThue) fields.tienTruocThue = xf.tienTruocThue;
        if (xf.tienThue !== undefined) fields.tienThue = xf.tienThue;
        if (xf.tongThanhToan) fields.tongThanhToan = xf.tongThanhToan;
        if (xf.taxBreakdown) fields.taxBreakdown = xf.taxBreakdown;
      }

      // Invoice Date Priority: XML/PDF date -> Subject date -> Body date -> Filename date -> Email receivedAt
      const subjDate = linkedEmail ? extractDateFromText(linkedEmail.subject) : '';
      const bodyDate = linkedEmail ? extractDateFromText(linkedEmail.bodyText || '') : '';
      const fnDate = extractDateFromText(item.fileName);
      fields.ngayHoaDon = fields.ngayHoaDon || subjDate || bodyDate || fnDate || (linkedEmail && linkedEmail.receivedAt ? toLocalYmd(linkedEmail.receivedAt) : '');

      // Enforce selected time range strictly
      const checkDate = (linkedEmail && linkedEmail.receivedAt ? toLocalYmd(linkedEmail.receivedAt) : '') || fields.ngayHoaDon || (item.lastModified ? toLocalYmd(item.lastModified) : '');
      if (fromDate && checkDate && checkDate < fromDate) continue;
      if (toDate && checkDate && checkDate > toDate) continue;

      const prefixMatch = item.fileName.match(/^([A-Z0-9]{5,15})[_-]/i);
      const filePrefix = prefixMatch ? prefixMatch[1] : '';
      const mstDigitsForAlias = fields.mstNcc ? fields.mstNcc.replace(/[^0-9]/g, '') : '';
      const mstKey = mstDigitsForAlias ? `mst:${mstDigitsForAlias}` : '';
      const prefixKey = !mstDigitsForAlias && filePrefix ? `prefix:${filePrefix.toLowerCase()}` : '';
      const senderEmailRaw = linkedEmail && linkedEmail.senderEmail ? linkedEmail.senderEmail.toLowerCase() : '';
      const senderKey = !mstDigitsForAlias && senderEmailRaw && !SHARED_RELAY_RE.test(senderEmailRaw) ? `sender:${senderEmailRaw}` : '';
      const isBadAlias = (v) => !v || String(v).trim().length <= 2 || E_INV_SOFTWARE_RE.test(String(v).trim()) || /^hàng(\s*hóa)?$|^stt$|^đơn\s*vị$|nguyễn kim đà nẵng|tui suneo/i.test(String(v).trim());
      const rawAlias = (mstKey && vendorAliasMap[mstKey]) || (prefixKey && vendorAliasMap[prefixKey]) || (senderKey && vendorAliasMap[senderKey]) || '';
      const rememberedAlias = isBadAlias(rawAlias) ? '' : rawAlias;

      // Detect replacement / adjustment / cancellation warnings
      const typePool = `${(parsed && parsed.rawText) || ''}\n${linkedEmail ? `${linkedEmail.subject || ''} ${linkedEmail.bodyText || ''}` : ''}`;
      let invoiceTypeBadge = '';
      let invoiceTypeClass = 'badge-warning';
      if (matchedDbInv && (matchedDbInv.statusCode === 'cancelled' || matchedDbInv.cancelledNotice)) {
        invoiceTypeBadge = 'Có thông báo hủy';
        invoiceTypeClass = 'badge-danger';
      } else if (fields.soHoaDon && state.emails.some((e) =>
        /h[uủ]y\s*h[oó]a\s*[đd][oơ]n|th[oô]ng\s*b[aá]o\s*h[uủ]y|x[oó]a\s*b[oỏ]\s*h[oó]a\s*[đd][oơ]n/i.test(`${e.subject || ''} ${e.bodyText || ''}`) &&
        extractInvoiceNumbersFromEmail(e).some((n) => stripLeadingZeros(n) === stripLeadingZeros(fields.soHoaDon))
      )) {
        invoiceTypeBadge = 'Có thông báo hủy';
        invoiceTypeClass = 'badge-danger';
      } else if (/h[oó]a\s*[đd][oơ]n\s*thay\s*th[eế]|thay\s*th[eế]\s*(?:cho\s*)?h[oó]a\s*[đd][oơ]n/i.test(typePool)) {
        invoiceTypeBadge = 'Thay thế';
      } else if (/h[oó]a\s*[đd][oơ]n\s*[đd]i[eề]u\s*ch[iỉ]nh|[đd]i[eề]u\s*ch[iỉ]nh\s*(?:cho\s*)?h[oó]a\s*[đd][oơ]n/i.test(typePool)) {
        invoiceTypeBadge = 'Điều chỉnh';
      }

      const finalVendorSource = pairedXml && pairedXml.fields && pairedXml.fields.tenNcc
        ? window.PinFileStorage.shortenCompanyName(pairedXml.fields.tenNcc)
        : (fields.tenNcc || 'Nhà cung cấp');
      const shortRaw = rememberedAlias || window.PinFileStorage.shortenCompanyName(finalVendorSource);
      const shortVendor = rememberedAlias
        ? rememberedAlias
        : (window.PinFileStorage.toTitleCaseVietnamese ? window.PinFileStorage.toTitleCaseVietnamese(shortRaw) : shortRaw);
      const finalDate = fields.ngayHoaDon || checkDate || new Date().toISOString().slice(0, 10);
      const finalSoHd = fields.soHoaDon || 'Chưa rõ số';

      const origVendorClean = String(finalVendorSource || '').trim();
      const origVendorKey = /^nhà cung cấp$|^không rõ$/i.test(origVendorClean) ? '' : normalizeVendorFolderKey(origVendorClean);
      const rowObj = {
        checked: true,
        alreadyNormalized: false,
        originalName: item.fileName,
        buffer: item.buffer,
        hasPairedXml: Boolean(pairedXml),
        pairedXmlBuffer: pairedXml ? pairedXml.buffer : null,
        pairedXmlName: pairedXml ? pairedXml.fileName : '',
        invoiceTypeBadge,
        invoiceTypeClass,
        mstNcc: fields.mstNcc || '',
        kyHieu: fields.kyHieu || '',
        filePrefix,
        senderEmail: (linkedEmail && linkedEmail.senderEmail) || '',
        originalVendorKey: origVendorKey,
        hasRememberedAlias: Boolean(rememberedAlias),
        hasManualVendorEdit: false,
        fields,
        shortVendor,
        ngayHoaDon: finalDate,
        soHoaDon: finalSoHd,
        displayPath: '',
        statusText: 'Chưa chuẩn hóa',
        statusClass: 'badge-warning'
      };
      const manualKey = normalizeFileNameForMatch(item.fileName);
      const savedManual = manualKey ? step4ManualEdits[manualKey] : null;
      if (savedManual) {
        if (savedManual.shortVendor) {
          rowObj.shortVendor = savedManual.shortVendor;
          rowObj.hasManualVendorEdit = true;
        }
        if (savedManual.ngayHoaDon) rowObj.ngayHoaDon = savedManual.ngayHoaDon;
        if (savedManual.soHoaDon) rowObj.soHoaDon = savedManual.soHoaDon;
        rowObj.manualChecked = savedManual.checked;
      }
      previewList.push(rowObj);
    }

    // Unified company folder resolution: guarantee 1 company (same MST or same normalized core name) -> 1 canonical folder
    const mstToCanonicalVendor = new Map();
    const mstGroups = new Map();
    for (const r of previewList) {
      const m = String(r.mstNcc || '').replace(/[^0-9]/g, '');
      if (!m) continue;
      if (!mstGroups.has(m)) mstGroups.set(m, []);
      mstGroups.get(m).push(r);
    }
    for (const [m, group] of mstGroups.entries()) {
      const aliasName = vendorAliasMap[`mst:${m}`];
      if (aliasName && !/^nhà cung cấp$|^không rõ$/i.test(aliasName)) {
        mstToCanonicalVendor.set(m, aliasName);
        continue;
      }
      const manualRow = group.find((r) => r.hasManualVendorEdit && r.shortVendor && r.shortVendor.length > 2);
      if (manualRow) {
        mstToCanonicalVendor.set(m, manualRow.shortVendor);
        continue;
      }
      let existingFolderMatch = '';
      for (const r of group) {
        const vk = normalizeVendorFolderKey(r.shortVendor);
        if (vk && normDiskState.vendorFoldersByKey.has(vk)) {
          existingFolderMatch = normDiskState.vendorFoldersByKey.get(vk);
          break;
        }
      }
      if (existingFolderMatch) {
        mstToCanonicalVendor.set(m, existingFolderMatch);
        continue;
      }
      const candidates = group
        .map((r) => String(r.shortVendor || '').trim())
        .filter((n) => n && n.length > 2 && !/^nhà cung cấp$/i.test(n));
      if (candidates.length > 0) {
        candidates.sort((a, b) => a.length - b.length);
        mstToCanonicalVendor.set(m, candidates[0]);
      }
    }
    const coreKeyToCanonical = new Map();
    for (const r of previewList) {
      const m = String(r.mstNcc || '').replace(/[^0-9]/g, '');
      if (m && mstToCanonicalVendor.has(m)) {
        r.shortVendor = mstToCanonicalVendor.get(m);
      }
      const vk = normalizeVendorFolderKey(r.shortVendor);
      if (vk) {
        if (normDiskState.vendorFoldersByKey.has(vk) && !r.hasManualVendorEdit && !(m && vendorAliasMap[`mst:${m}`])) {
          r.shortVendor = normDiskState.vendorFoldersByKey.get(vk);
        }
        if (!coreKeyToCanonical.has(vk)) {
          coreKeyToCanonical.set(vk, r.shortVendor);
        } else if (!r.hasManualVendorEdit && !(m && vendorAliasMap[`mst:${m}`])) {
          r.shortVendor = coreKeyToCanonical.get(vk);
        }
      }
      reconcileRowWithNormalizedDisk(r, normDiskState);
      if (!r.alreadyNormalized && r.manualChecked === false && !normDiskState.hasRoot) {
        r.checked = false;
      }
    }

    const previewDedup = new Map();
    for (const row of previewList) {
      const rf = row.fields || {};
      const rmst = String(row.mstNcc || rf.mstNcc || '').replace(/[^0-9]/g, '');
      const rso = String(row.soHoaDon || rf.soHoaDon || '').trim().replace(/^0+(?=\d)/, '');
      const rven = String(row.shortVendor || rf.tenNcc || '').trim().toLowerCase();
      const rkey = (rso && !/chưa rõ/i.test(rso))
        ? (rmst ? `mst:${rmst}|so:${rso}` : `v:${rven}|so:${rso}|d:${row.ngayHoaDon || ''}`)
        : `file:${String(row.originalName || '').toLowerCase()}`;
      const prev = previewDedup.get(rkey);
      if (!prev) {
        previewDedup.set(rkey, row);
      } else {
        const prevScore = (prev.hasPairedXml ? 10 : 0) + (Number((prev.fields || {}).tongThanhToan || 0) > 0 ? 5 : 0) + (/signed/i.test(prev.originalName || '') ? 2 : 0);
        const curScore = (row.hasPairedXml ? 10 : 0) + (Number(rf.tongThanhToan || 0) > 0 ? 5 : 0) + (/signed/i.test(row.originalName || '') ? 2 : 0);
        if (curScore > prevScore) previewDedup.set(rkey, row);
      }
    }
    const dedupedPreviewList = Array.from(previewDedup.values());
    if (state._pdfCacheDirty && window.PinDatabase && window.PinDatabase.setSetting) {
      state._pdfCacheDirty = false;
      const entries = Object.entries(state.pdfParseCache || {});
      if (entries.length > 500) {
        state.pdfParseCache = Object.fromEntries(entries.slice(-500));
      }
      try { await window.PinDatabase.setSetting('pdfParseCache', state.pdfParseCache); } catch (_) {}
    }
    state.normalizePreviewItems = dedupedPreviewList;
    const cbAll = document.getElementById('wfPvSelectAll');
    if (cbAll) cbAll.checked = dedupedPreviewList.some((x) => x.checked) && dedupedPreviewList.every((x) => x.checked);
    renderStep4PreviewTable();
    if (statusEl) {
      const pendingCount = dedupedPreviewList.filter((x) => x.checked).length;
      const donePrevCount = dedupedPreviewList.length - pendingCount;
      const prevNote = donePrevCount > 0 ? ` (${donePrevCount} hóa đơn đã chuẩn hóa trước đó được tự động bỏ tick)` : '';
      statusEl.innerHTML = dedupedPreviewList.length > 0
        ? `<span style="color:#0369a1; font-weight:600;">Đã nạp ${dedupedPreviewList.length} hóa đơn duy nhất trong khung thời gian — <strong>${pendingCount}</strong> hóa đơn mới chờ xuất${prevNote}.</span>`
        : '<span style="color:#b45309;">Không có tệp PDF nào khớp khung thời gian đã chọn trong Thư mục tải tự động.</span>';
    }
  }

  async function runStep4ExportNormalize() {
    const statusEl = document.getElementById('wfNormalizeStatus');
    if (!state.normalizePreviewItems || state.normalizePreviewItems.length === 0) {
      await runStep4PreviewNormalize();
      return;
    }
    const targetRoot = state.rootDirHandle;
    if (!targetRoot) {
      if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;">Vui lòng bấm "Chọn thư mục đích chuẩn hóa" trước khi xuất.</span>';
      return;
    }
    // Re-scan target folder live so any deleted normalized file is immediately detected & re-checked
    const liveDiskState = await scanNormalizedDiskState(targetRoot);
    state.lastNormDiskState = liveDiskState;
    for (const row of state.normalizePreviewItems) {
      if (row.alreadyNormalized) {
        reconcileRowWithNormalizedDisk(row, liveDiskState);
      }
    }
    const selected = state.normalizePreviewItems.filter((x) => x.checked);
    if (selected.length === 0) {
      renderStep4PreviewTable();
      if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;">Chưa chọn hóa đơn nào để xuất (hoặc tất cả đã chuẩn hóa trên ổ đĩa).</span>';
      return;
    }

    let okCount = 0;
    for (let i = 0; i < selected.length; i += 1) {
      if (state.cancelRequested) break;
      const item = selected[i];
      setWorkflowProgress(true, `Đang xuất chuẩn hóa (${i + 1}/${selected.length}): ${escapeHtml(item.shortVendor || item.originalName)}`, i + 1, selected.length);
      const normFields = {
        tenNcc: item.shortVendor,
        ngayHoaDon: item.ngayHoaDon,
        soHoaDon: item.soHoaDon || 'Chưa rõ số'
      };
      const saveRes = await window.PinFileStorage.saveInvoiceFile(
        targetRoot,
        normFields,
        item.buffer,
        'pdf',
        '',
        'readable_month_vendor'
      );
      const exportXmlAlso = Boolean(document.getElementById('chkWfExportXml') && document.getElementById('chkWfExportXml').checked);
      if (exportXmlAlso && item.pairedXmlBuffer && (saveRes.ok || saveRes.alreadyExists)) {
        await window.PinFileStorage.saveInvoiceFile(
          targetRoot,
          normFields,
          item.pairedXmlBuffer,
          'xml',
          '',
          'readable_month_vendor'
        );
      }
      item.displayPath = saveRes.displayPath || computeNormalizedPreviewPath(item);
      if (saveRes.ok) {
        okCount += 1;
        item.alreadyNormalized = true;
        item.checked = false;
        item.statusText = 'Đã lưu chuẩn';
        item.statusClass = 'badge-success';
      } else if (saveRes.alreadyExists) {
        okCount += 1;
        item.alreadyNormalized = true;
        item.checked = false;
        item.statusText = 'Đã chuẩn hóa';
        item.statusClass = 'badge-success';
      } else {
        item.statusText = saveRes.error || 'Lỗi lưu';
        item.statusClass = 'badge-warning';
      }
    }

    state.lastNormDiskState = await scanNormalizedDiskState(targetRoot);
    setWorkflowProgress(false);
    await saveVendorAliasEntries(selected);
    await saveStep4ManualEditsBatch(selected);
    await renderVendorAliasesSettings();
    renderStep4PreviewTable();
    if (statusEl) {
      statusEl.innerHTML = `<span style="color:#059669; font-weight:600;">Đã xuất chuẩn hóa ${okCount}/${selected.length} hóa đơn PDF vào thư mục "${escapeHtml(targetRoot.name)}" và lưu ghi nhớ tên NCC cho các lần sau.</span>`;
    }
  }

  async function runStep4ExportExcel() {
    const statusEl = document.getElementById('wfNormalizeStatus');
    const curRange = getStep4DateRange();
    const prevRange = state.lastNormPreviewRange || {};
    if (!state.normalizePreviewItems || state.normalizePreviewItems.length === 0 || prevRange.fromDate !== curRange.fromDate || prevRange.toDate !== curRange.toDate) {
      await runStep4PreviewNormalize();
    }
    const allPreview = state.normalizePreviewItems || [];
    // Include all invoices in the period (both pending and previously normalized) and deduplicate strictly by canonical invoice key
    const dedupMap = new Map();
    const buildInvDedupKey = (it) => {
      const f = it.fields || {};
      const mst = String(it.mstNcc || f.mstNcc || '').replace(/[^0-9]/g, '');
      const so = String(it.soHoaDon || f.soHoaDon || '').trim().replace(/^0+(?=\d)/, '');
      const vendor = String(it.shortVendor || f.tenNcc || '').trim().toLowerCase();
      const dateStr = String(it.ngayHoaDon || f.ngayHoaDon || '').trim();
      if (so && !/chưa rõ/i.test(so)) {
        return mst ? `mst:${mst}|so:${so}` : `v:${vendor}|so:${so}|d:${dateStr}`;
      }
      return `file:${String(it.originalName || '').toLowerCase()}`;
    };
    allPreview.forEach((it) => {
      const key = buildInvDedupKey(it);
      const prev = dedupMap.get(key);
      if (!prev) {
        dedupMap.set(key, it);
      } else {
        // Prefer XML-paired or higher-detail record, never double-count
        const prevScore = (prev.hasPairedXml ? 10 : 0) + (Number((prev.fields || {}).tongThanhToan || 0) > 0 ? 5 : 0) + (prev.mstNcc ? 2 : 0);
        const curScore = (it.hasPairedXml ? 10 : 0) + (Number((it.fields || {}).tongThanhToan || 0) > 0 ? 5 : 0) + (it.mstNcc ? 2 : 0);
        if (curScore > prevScore) dedupMap.set(key, it);
      }
    });
    const selected = Array.from(dedupMap.values())
      .sort((a, b) => {
        const va = String(a.shortVendor || '').localeCompare(String(b.shortVendor || ''), 'vi');
        if (va !== 0) return va;
        const da = String(a.ngayHoaDon || '').localeCompare(String(b.ngayHoaDon || ''));
        if (da !== 0) return da;
        return String(a.soHoaDon || '').localeCompare(String(b.soHoaDon || ''), undefined, { numeric: true });
      });
    if (selected.length === 0) {
      if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;">Chưa có hóa đơn nào trong khung thời gian để xuất Bảng kê Excel.</span>';
      return;
    }
    if (!window.PinXlsxExporter || !window.PinXlsxExporter.buildWorkbookBytes) {
      if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;">Không tìm thấy module xuất Excel.</span>';
      return;
    }

    const { fromDate, toDate } = getStep4DateRange();
    const periodLabel = fromDate && toDate ? `${fromDate} đến ${toDate}` : (fromDate ? `Từ ${fromDate}` : (toDate ? `Đến ${toDate}` : 'Tất cả thời gian'));

    const validRows = [];
    const warningRows = [];
    selected.forEach((it) => {
      const f = it.fields || {};
      const tb = f.taxBreakdown || {};
      const totalAmt = Number(f.tongThanhToan || 0);
      const soHd = it.soHoaDon || f.soHoaDon || '';
      const isCancelled = /h[uủ]y/i.test(it.invoiceTypeBadge || '');
      const isMissingCore = !soHd || /chưa rõ/i.test(soHd) || totalAmt <= 0;
      const warnNote = isCancelled
        ? 'Có thông báo hủy (không cộng vào tổng hợp)'
        : isMissingCore
          ? 'Thiếu số HĐ hoặc số tiền = 0 (cần kiểm tra/OCR)'
          : (it.invoiceTypeBadge || '');
      const rowData = [
        0,
        it.shortVendor || f.tenNcc || '',
        it.mstNcc || f.mstNcc || '',
        it.kyHieu || f.kyHieu || '',
        soHd,
        it.ngayHoaDon || f.ngayHoaDon || '',
        Number(tb.tienHang0 || 0),
        Number(tb.tienHang5 || 0),
        Number(tb.tienThue5 || 0),
        Number(tb.tienHang8 || 0),
        Number(tb.tienThue8 || 0),
        Number(tb.tienHang10 || 0),
        Number(tb.tienThue10 || 0),
        Number(tb.tienKCT || 0),
        Number(f.tienTruocThue || 0),
        Number(f.tienThue || 0),
        totalAmt,
        warnNote,
        it.hasPairedXml ? `${it.statusText || 'Hợp lệ'} (Đọc từ XML+PDF)` : `${it.statusText || 'Hợp lệ'} (Đọc từ PDF)`,
        it.displayPath || it.originalName
      ];
      if (isCancelled || isMissingCore) {
        rowData[0] = warningRows.length + 1;
        warningRows.push(rowData);
      } else {
        rowData[0] = validRows.length + 1;
        validRows.push(rowData);
      }
    });

    const accountingRows = selected.map((it, idx) => {
      const f = it.fields || {};
      return [
        idx + 1,
        it.ngayHoaDon || f.ngayHoaDon || '',
        it.ngayHoaDon || f.ngayHoaDon || '',
        it.soHoaDon || f.soHoaDon || '',
        it.kyHieu || f.kyHieu || '',
        it.shortVendor || f.tenNcc || '',
        it.mstNcc || f.mstNcc || '',
        `Mua hàng / dịch vụ - ${it.shortVendor || ''} (HĐ ${it.soHoaDon || ''})`,
        '642 / 156',
        '331 / 112',
        Number(f.tienTruocThue || 0),
        Number(f.tienThue || 0),
        Number(f.tongThanhToan || 0),
        it.statusText || 'Đã chuẩn hóa'
      ];
    });

    const lineItemRows = [];
    selected.forEach((it) => {
      const f = it.fields || {};
      const items = Array.isArray(f.lineItems) ? f.lineItems : [];
      items.forEach((li) => {
        lineItemRows.push([
          lineItemRows.length + 1,
          it.soHoaDon || f.soHoaDon || '',
          it.ngayHoaDon || f.ngayHoaDon || '',
          it.shortVendor || f.tenNcc || '',
          li.tenHang || '',
          li.donViTinh || '',
          Number(li.soLuong || 0),
          Number(li.donGia || 0),
          Number(li.thanhTien || 0),
          li.thueSuat || ''
        ]);
      });
    });
    const xlsxBytes = window.PinXlsxExporter.buildWorkbookBytes(validRows, warningRows, periodLabel, accountingRows, lineItemRows);
    const fileName = `Bang_ke_hoa_don_dau_vao_${fromDate || 'tu'}_${toDate || 'den'}.xlsx`;
    const blob = new Blob([xlsxBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const vendorSet = new Set(selected.map((it) => {
      const mst = String(it.mstNcc || (it.fields && it.fields.mstNcc) || '').replace(/[^0-9]/g, '');
      return mst ? `mst:${mst}` : `name:${String(it.shortVendor || '').trim().toLowerCase()}`;
    }));
    if (statusEl) {
      statusEl.innerHTML = `<span style="color:#059669; font-weight:600;">Đã xuất Bảng kê Excel "${escapeHtml(fileName)}" gồm <strong>${selected.length}</strong> hóa đơn của <strong>${vendorSet.size}</strong> nhà cung cấp (không trùng PDF/XML, đủ 5 sheet kể cả Tổng hợp theo NCC).</span>`;
    }
  }

  async function runStep4ExportZip() {
    const statusEl = document.getElementById('wfNormalizeStatus');
    const curRange = getStep4DateRange();
    const prevRange = state.lastNormPreviewRange || {};
    if (!state.normalizePreviewItems || state.normalizePreviewItems.length === 0 || prevRange.fromDate !== curRange.fromDate || prevRange.toDate !== curRange.toDate) {
      await runStep4PreviewNormalize();
    }
    const allPreviewZip = state.normalizePreviewItems || [];
    const checkedZip = allPreviewZip.filter((x) => x.checked);
    const selected = checkedZip.length > 0 ? checkedZip : allPreviewZip;
    if (selected.length === 0) {
      if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;">Chưa có hóa đơn nào trong khung thời gian để đóng gói ZIP.</span>';
      return;
    }
    if (!window.PinXlsxExporter || !window.PinXlsxExporter.buildZipStore) {
      if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;">Không tìm thấy module đóng gói ZIP.</span>';
      return;
    }
    const entries = [];
    const usedNames = new Set();
    for (const item of selected) {
      const normPath = computeNormalizedPreviewPath(item);
      if (!usedNames.has(normPath)) {
        usedNames.add(normPath);
        entries.push({ name: normPath, content: new Uint8Array(item.buffer) });
      }
      if (item.pairedXmlBuffer) {
        const xmlPath = window.PinFileStorage.buildReadableNormalizedPath ? window.PinFileStorage.buildReadableNormalizedPath({ tenNcc: item.shortVendor, ngayHoaDon: item.ngayHoaDon, soHoaDon: item.soHoaDon || 'Chưa rõ số' }, 'xml').displayPath : normPath.replace(/\/PDF\//i, '/XML/').replace(/\.pdf$/i, '.xml');
        if (!usedNames.has(xmlPath)) {
          usedNames.add(xmlPath);
          entries.push({ name: xmlPath, content: new Uint8Array(item.pairedXmlBuffer) });
        }
      }
    }
    const zipBytes = window.PinXlsxExporter.buildZipStore(entries);
    const { fromDate, toDate } = getStep4DateRange();
    const zipName = `Hoa_don_chuan_hoa_${fromDate || 'tu'}_${toDate || 'den'}.zip`;
    const blob = new Blob([zipBytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = zipName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (statusEl) {
      statusEl.innerHTML = `<span style="color:#059669; font-weight:600;">Đã đóng gói tệp ZIP "${escapeHtml(zipName)}" gồm ${entries.length} tệp (theo cấu trúc Tháng / Tên đơn vị).</span>`;
    }
  }

  async function renderVendorAliasesSettings() {
    const tbody = document.getElementById('vendorAliasesTableBody');
    if (!tbody) return;
    const map = await getVendorAliasMap();
    const entries = Object.entries(map || {}).sort((a, b) => a[0].localeCompare(b[0]));
    if (entries.length === 0) {
      tbody.innerHTML = '<tr><td colspan="3" class="muted">Chưa có tên NCC rút gọn nào được ghi nhớ.</td></tr>';
      return;
    }
    tbody.innerHTML = entries.map(([key, val]) => `
      <tr>
        <td><code>${escapeHtml(key)}</code></td>
        <td>${escapeHtml(val)}</td>
        <td><button type="button" class="btn btn-secondary btn-sm alias-del-btn" data-key="${escapeHtml(key)}">Xóa</button></td>
      </tr>
    `).join('');
    tbody.querySelectorAll('.alias-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const k = btn.dataset.key;
        const cur = await getVendorAliasMap();
        delete cur[k];
        if (window.PinDatabase && window.PinDatabase.setSetting) {
          await window.PinDatabase.setSetting('vendorAliasMap', cur);
        }
        await renderVendorAliasesSettings();
      });
    });
  }

  async function clearCurrentSession() {
    const ok = confirm(
      'Xóa toàn bộ dữ liệu phiên làm việc hiện tại (email đã quét, hóa đơn tạm, lịch sử & bảng xem trước)?\n(Các thư mục đã liên kết và tên đơn vị rút gọn đã nhớ sẽ được giữ lại.)'
    );
    if (!ok) return;
    if (window.PinDatabase && window.PinDatabase.clearSessionData) {
      await window.PinDatabase.clearSessionData();
    }
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        await chrome.storage.local.remove(['pinScanCheckpoint', 'pinPendingCapturedFiles']);
      } catch (_) {}
    }
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({ type: 'CLEAR_SESSION_CONTEXT' }, () => { void chrome.runtime.lastError; });
      } catch (_) {}
    }
    state.emails = [];
    state.invoices = [];
    state.vendors = [];
    state.history = [];
    state.normalizePreviewItems = [];
    state.autoDlFolderFiles = [];
    if (state.selectedEmailKeys && typeof state.selectedEmailKeys.clear === 'function') state.selectedEmailKeys.clear();
    state.outlookUi.selectedEmailKey = '';
    state.outlookUi.search = '';
    state.outlookUi.date = '';
    state.outlookUi.filter = 'all';
    const clearIds = ['wfCrossCheckResultBox', 'wfMissingWarningBanner', 'olFeedbackBanner', 'scanFeedback', 'wfDiagnoseBox'];
    clearIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.style.display = 'none'; el.innerHTML = ''; }
    });
    const badgeBox = document.getElementById('wfReconcileBadgeBox');
    if (badgeBox) badgeBox.innerHTML = '';
    const normSt = document.getElementById('wfNormalizeStatus');
    if (normSt) normSt.textContent = '';
    if (document.getElementById('wfSearchInput')) document.getElementById('wfSearchInput').value = '';
    if (document.getElementById('wfStatusFilter')) document.getElementById('wfStatusFilter').value = 'all';
    await loadAllData();
    renderStep4PreviewTable();
    renderWorkflowView();
    showScanFeedback('success', 'Đã xóa sạch dữ liệu phiên làm việc hiện tại trong trình duyệt. Bạn có thể bắt đầu quét & tải mới.');
  }

  async function runThreeWayCrossCheck() {
    const ccBox = document.getElementById('wfCrossCheckResultBox');
    if (!state.autoDlDirHandle) {
      if (ccBox) {
        ccBox.style.display = 'block';
        ccBox.className = 'alert alert-warning';
        ccBox.innerHTML = '<strong>Chưa liên kết Thư mục tải tự động!</strong> Hãy bấm <strong>1. Chọn thư mục tải tự động</strong> ở Bước 1 trước khi đối chiếu chéo 3 bên.';
      }
      return;
    }
    if (!state.autoDlFolderPerm || !state.autoDlFolderPerm.granted) {
      await refreshFolderStatus(true);
      if (!state.autoDlFolderPerm || !state.autoDlFolderPerm.granted) {
        if (ccBox) {
          ccBox.style.display = 'block';
          ccBox.className = 'alert alert-warning';
          ccBox.innerHTML = '<strong>Chưa được cấp quyền đọc Thư mục tải tự động!</strong> Hãy bấm <strong>Cấp lại quyền</strong> ở Bước 1 rồi đối chiếu lại.';
        }
        return;
      }
    }

    let diskNames = window.PinFileStorage.listFileNamesRecursive
      ? await window.PinFileStorage.listFileNamesRecursive(state.autoDlDirHandle, 2)
      : [];
    if (diskNames.some((n) => /\.zip$/i.test(n))) {
      await autoExtractZipsInLinkedFolder();
      diskNames = window.PinFileStorage.listFileNamesRecursive
        ? await window.PinFileStorage.listFileNamesRecursive(state.autoDlDirHandle, 2)
        : diskNames;
    }
    state.autoDlFolderFiles = diskNames.map((n) => n.toLowerCase());
    await refreshAutoDlMetaIndex();
    const diskSet = new Set(diskNames.map((n) => n.toLowerCase()));
    const stripCopySuffix = (n) => normalizeFileNameForMatch(n);
    const diskBaseSet = new Set(diskNames.map((n) => stripCopySuffix(n)));

    const fromDate = (document.getElementById('wfDateFrom') && document.getElementById('wfDateFrom').value) || '';
    const toDate = (document.getElementById('wfDateTo') && document.getElementById('wfDateTo').value) || '';
    const allowedExts = getSelectedAllowedExts().map((e) => (e === 'excel' ? 'xlsx' : e));

    const inRangeEmails = state.emails.filter((em) => {
      const d = toLocalYmd(em.receivedAt);
      if ((fromDate || toDate) && !d) return false;
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    });
    const activeEmails = inRangeEmails.filter((em) => !em.ignoredInPipeline);

    const expectedEmailFiles = [];
    const missingOnDisk = [];
    const linkPending = [];

    const isNonInvoiceCircular = (name) => /^(?:thong[_%\s-]*tu|huong[_%\s-]*dan|quy[_%\s-]*dinh|nghi[_%\s-]*dinh)/i.test(String(name || '').trim());
    for (const em of activeEmails) {
      const rawAtts = (em.attachments || []).filter((a) => {
        const fmt = (a.format || '').toLowerCase() === 'excel' ? 'xlsx' : (a.format || '').toLowerCase();
        return allowedExts.includes(fmt);
      });
      const nonCircAtts = rawAtts.filter((a) => !isNonInvoiceCircular(a.name || ''));
      const atts = nonCircAtts.length > 0 ? nonCircAtts : rawAtts;
      if (atts.length > 0) {
        let emMissing = [];
        for (const a of atts) {
          const fname = String(a.name || '').trim();
          expectedEmailFiles.push({ em, fname });
          const lower = fname.toLowerCase();
          let decodedLower = lower;
          try { decodedLower = decodeURIComponent(lower); } catch (_) {}
          const isZip = /\.zip$/i.test(lower);
          const hasOnDisk = isZip
            ? isZipSatisfiedOnDisk(fname, em, diskNames, diskSet, diskBaseSet)
            : (diskSet.has(lower) || diskSet.has(decodedLower) || diskBaseSet.has(stripCopySuffix(lower)) || diskBaseSet.has(stripCopySuffix(decodedLower)));
          if (!hasOnDisk) emMissing.push(fname || '(không rõ tên tệp)');
        }
        if (emMissing.length > 0) {
          missingOnDisk.push({ em, missingFiles: emMissing });
        }
      } else {
        const links = ((em.detection && em.detection.classifiedLinks) || []).filter(
          (l) => l.category === 'invoice_portal_link' || l.category === 'direct_file_link'
        );
        if (links.length > 0) {
          const linkMatch = findMatchingDiskFilesForLinkEmail(em);
          if (linkMatch.matchedFiles.length > 0) {
            linkMatch.matchedFiles.forEach((fn) => expectedEmailFiles.push({ em, fname: fn }));
          } else if (!emailHasSavedPdf(em)) {
            linkPending.push(em);
          }
        }
      }
    }

    const invNamesInDb = new Set(
      state.invoices.map((i) => stripCopySuffix(i.originalFileName || '')).filter(Boolean)
    );
    const expectedBaseSet = new Set(expectedEmailFiles.map((x) => stripCopySuffix(x.fname)));
    const allEmailInvNums = activeEmails.flatMap((em) => extractInvoiceNumbersFromEmail(em));
    const diskInvoiceFiles = diskNames.filter((n) => /\.(pdf|xml|zip|xlsx|xls)$/i.test(n));
    const diskPdfCount = diskNames.filter((n) => /\.pdf$/i.test(n)).length;
    const diskXmlCount = diskNames.filter((n) => /\.xml$/i.test(n)).length;

    const diskNotInScannedEmails = diskInvoiceFiles.filter(
      (n) => !expectedBaseSet.has(stripCopySuffix(n)) && !allEmailInvNums.some((num) => diskFileMatchesInvoiceNum(n, num))
    );
    const diskNotInDb = diskInvoiceFiles.filter((n) => !invNamesInDb.has(stripCopySuffix(n)));
    const dbInRangeKeys = new Set();
    state.invoices.forEach((inv) => {
      const d = toLocalYmd(inv.receivedAt || (inv.fields && inv.fields.ngayHoaDon));
      if ((fromDate || toDate) && !d) return;
      if (fromDate && d < fromDate) return;
      if (toDate && d > toDate) return;
      const f = inv.fields || {};
      const mst = String(f.mstNcc || '').replace(/[^0-9]/g, '');
      const so = String(f.soHoaDon || '').trim().replace(/^0+(?=\d)/, '');
      const k = (mst && so) ? `${mst}_${so}` : (inv.duplicateKey || stripCopySuffix(inv.originalFileName || '') || String(inv.id || ''));
      if (k) dbInRangeKeys.add(k);
    });
    const dbInRangeCount = dbInRangeKeys.size;

    const allGood = missingOnDisk.length === 0 && linkPending.length === 0 && activeEmails.length > 0;
    if (ccBox) {
      ccBox.style.display = 'block';
      ccBox.className = allGood ? 'alert alert-success' : 'alert alert-warning';
      const missingHtml = missingOnDisk.length
        ? `<div style="margin-top:6px;"><strong>Email thiếu tệp trên ổ đĩa (${missingOnDisk.length}):</strong><ul style="margin:4px 0 0 18px; padding:0;">${missingOnDisk
            .slice(0, 8)
            .map((x) => `<li>${escapeHtml(toLocalYmd(x.em.receivedAt) || '')} — ${escapeHtml(x.em.senderName || x.em.senderEmail)}: <code>${escapeHtml(x.missingFiles.join(', '))}</code></li>`)
            .join('')}${missingOnDisk.length > 8 ? `<li>...và ${missingOnDisk.length - 8} email khác</li>` : ''}</ul></div>`
        : '';
      const linkHtml = linkPending.length
        ? `<div style="margin-top:6px;"><strong>Email chỉ có Link chưa tải PDF (${linkPending.length}):</strong> ${linkPending.slice(0, 5).map((e) => escapeHtml(e.senderName || e.subject)).join('; ')}</div>`
        : '';
      const extraDiskHtml = diskNotInScannedEmails.length
        ? `<div style="margin-top:6px;" class="muted"><strong>Tệp có sẵn trong thư mục nhưng không khớp email đang lọc (${diskNotInScannedEmails.length}):</strong> ${diskNotInScannedEmails.slice(0, 6).map((n) => `<code>${escapeHtml(n)}</code>`).join(', ')}${diskNotInScannedEmails.length > 6 ? '...' : ''}</div>`
        : '';
      const pairStats = { complete: 0, missingXml: 0, missingPdf: 0 };
      const missingXmlList = [];
      for (const em of activeEmails) {
        const isCand = (em.detection && em.detection.isInvoiceCandidate) || (em.attachments || []).some((a) => /\.(pdf|xml|zip)$/i.test(a.name || ''));
        if (!isCand) continue;
        const ps = getEmailPairCompleteness(em);
        if (ps.status === 'complete') pairStats.complete += 1;
        else if (ps.status === 'missing_xml') { pairStats.missingXml += 1; missingXmlList.push(em); }
        else if (ps.status === 'missing_pdf') pairStats.missingPdf += 1;
      }
      const pairHtml = (pairStats.complete + pairStats.missingXml + pairStats.missingPdf) > 0
        ? `<div style="margin-top:6px; font-size:12px;"><strong>Độ đủ cặp PDF + XML:</strong> <span style="color:#059669;">Đủ PDF+XML: ${pairStats.complete}</span>${pairStats.missingXml ? ` • <span style="color:#b45309;">Thiếu XML (Bước 4 vẫn chạy theo PDF, có thể bổ sung XML sau): ${pairStats.missingXml}</span>` : ''}${pairStats.missingPdf ? ` • <span style="color:#dc2626;">Chỉ có XML, thiếu PDF: ${pairStats.missingPdf}</span>` : ''}</div>`
        : '';
      const notInDbHtml = diskNotInDb.length
        ? `<div style="margin-top:4px;" class="muted">Tệp có trên ổ đĩa nhưng chưa lưu bản ghi trong CSDL (${diskNotInDb.length}) — Bước 4 vẫn sẽ tự đọc trực tiếp từ thư mục này.</div>`
        : '';

      ccBox.innerHTML = `
        <div><strong>Kết quả đối chiếu chéo 3 bên:</strong> ${allGood ? 'Khớp đủ 3 bên — Sẵn sàng sang Bước 4 (Đọc &amp; Chuẩn hóa)!' : 'Còn chênh lệch cần kiểm tra trước khi sang Bước 4.'}</div>
        <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:6px; font-size:12.5px;">
          <span><strong>1. Email hợp lệ trong khung giờ:</strong> ${activeEmails.length} email (${expectedEmailFiles.length} tệp cần tải)</span>
          <span>• <strong>2. Bản ghi CSDL:</strong> ${dbInRangeCount} hóa đơn</span>
          <span>• <strong>3. Tệp thực tế trong "${escapeHtml(state.autoDlDirHandle.name)}":</strong> ${diskInvoiceFiles.length} tệp (PDF: ${diskPdfCount}, XML: ${diskXmlCount})</span>
        </div>
        ${missingHtml}
        ${linkHtml}
        ${pairHtml}
        ${extraDiskHtml}
        ${notInDbHtml}
      `;
    }
    renderWorkflowView();
  }

  function updateFolderPickerSummary() {
    const sumEl = document.getElementById('wfFolderPickerSummary');
    if (!sumEl) return;
    const sel = state.selectedFolderPaths || [];
    if (sel.length === 0) {
      sumEl.textContent = 'Thư mục đang mở trên Outlook';
      return;
    }
    const shortNames = sel.map((p) => {
      const parts = String(p).split(' / ');
      return parts.length > 1 ? `${parts[0].split('@')[0]} › ${parts[parts.length - 1]}` : parts[0];
    });
    sumEl.textContent =
      sel.length === 1
        ? `Quét: ${shortNames[0]}`
        : `Đã chọn ${sel.length} thư mục (${shortNames.slice(0, 2).join(', ')}${sel.length > 2 ? ', ...' : ''})`;
  }

  function renderFolderTreePicker() {
    updateFolderPickerSummary();
    const listEl = document.getElementById('wfFolderTreeList');
    if (!listEl) return;

    const all = getDiscoveredFolderInfos().filter((f) => !f.inFavorites);
    const visible = all.filter((f) => state.showSystemFolders || !f.isSystemNoise);
    if (visible.length === 0) {
      listEl.innerHTML = '<div class="muted" style="padding:8px;">Chưa có cây thư mục. Hãy mở tab Outlook và bấm "Làm mới cây".</div>';
      return;
    }

    const selectedSet = new Set((state.selectedFolderPaths || []).map((x) => x.toLowerCase()));
    const isChecked = (f) => {
      if (selectedSet.has(f.fullPath.toLowerCase())) return true;
      if (f.isMailboxRoot) {
        const prefix = `${f.fullPath.toLowerCase()} / `;
        const children = visible.filter((c) => !c.isMailboxRoot && c.fullPath.toLowerCase().startsWith(prefix));
        return children.length > 0 && children.every((c) => selectedSet.has(c.fullPath.toLowerCase()));
      }
      return false;
    };

    listEl.innerHTML = visible.map((f, idx) => {
      const pad = Math.max(0, (f.level || 1) - 1) * 16;
      const cls = `wf-tree-row${f.isMailboxRoot ? ' is-account' : ''}${f.isSystemNoise ? ' is-noise' : ''}`;
      const cnt = f.itemCountHint ? ` <span class="muted">(${f.itemCountHint})</span>` : '';
      const badge = f.isMailboxRoot ? ' <span class="badge badge-info" style="font-size:10px; padding:1px 5px;">Email cha</span>' : '';
      return `<label class="${cls}" style="padding-left:${6 + pad}px;">
        <input type="checkbox" class="wf-tree-cb" data-idx="${idx}" data-path="${escapeHtml(f.fullPath)}" ${isChecked(f) ? 'checked' : ''}>
        <span>${escapeHtml(f.name)}${badge}${cnt}</span>
      </label>`;
    }).join('');

    listEl.querySelectorAll('.wf-tree-cb').forEach((cb) => {
      cb.addEventListener('change', async (e) => {
        const fp = e.target.dataset.path;
        const checked = e.target.checked;
        const clickedItem = visible.find((x) => x.fullPath === fp);
        const nextSet = new Set(state.selectedFolderPaths || []);
        const prefix = `${fp.toLowerCase()} / `;

        if (clickedItem && (clickedItem.isMailboxRoot || clickedItem.hasChildren)) {
          const descendants = visible.filter((c) => !c.isMailboxRoot && c.fullPath.toLowerCase().startsWith(prefix));
          if (!clickedItem.isMailboxRoot) {
            if (checked) nextSet.add(clickedItem.fullPath);
            else nextSet.delete(clickedItem.fullPath);
          }
          descendants.forEach((d) => {
            if (checked) nextSet.add(d.fullPath);
            else nextSet.delete(d.fullPath);
          });
        } else {
          if (checked) nextSet.add(fp);
          else nextSet.delete(fp);
        }

        state.selectedFolderPaths = Array.from(nextSet);
        if (window.PinDatabase && window.PinDatabase.setSetting) {
          await window.PinDatabase.setSetting('selectedFolderPaths', state.selectedFolderPaths);
        }
        renderFolderTreePicker();
      });
    });
  }

  function renderWorkflowView() {
    renderFolderTreePicker();

    const autoLbl = document.getElementById('wfAutoDlFolderLabel');
    const autoRegrantBtn = document.getElementById('btnRegrantAutoDlFolder');
    if (autoLbl) {
      if (!state.autoDlDirHandle) {
        autoLbl.className = 'badge badge-muted';
        autoLbl.textContent = 'Chưa liên kết';
      } else if (state.autoDlFolderPerm && state.autoDlFolderPerm.granted) {
        autoLbl.className = 'badge badge-success';
        autoLbl.textContent = `Đã liên kết: "${state.autoDlDirHandle.name}"`;
      } else {
        autoLbl.className = 'badge badge-warning';
        autoLbl.textContent = `Cần cấp lại quyền: "${state.autoDlDirHandle.name}"`;
      }
    }
    if (autoRegrantBtn) {
      autoRegrantBtn.style.display = state.autoDlDirHandle && (!state.autoDlFolderPerm || !state.autoDlFolderPerm.granted) ? 'inline-flex' : 'none';
    }

    const normLbl = document.getElementById('wfNormFolderLabel');
    const normRegrantBtn = document.getElementById('btnWfRegrantNormFolder');
    if (normLbl) {
      if (!state.rootDirHandle) {
        normLbl.className = 'badge badge-muted';
        normLbl.textContent = 'Chưa liên kết';
      } else if (state.folderPerm && state.folderPerm.granted) {
        normLbl.className = 'badge badge-success';
        normLbl.textContent = `Đã liên kết: "${state.rootDirHandle.name}"`;
      } else {
        normLbl.className = 'badge badge-warning';
        normLbl.textContent = `Cần cấp lại quyền: "${state.rootDirHandle.name}"`;
      }
    }
    if (normRegrantBtn) {
      normRegrantBtn.style.display = state.rootDirHandle && (!state.folderPerm || !state.folderPerm.granted) ? 'inline-flex' : 'none';
    }

    const fromDate = (document.getElementById('wfDateFrom') && document.getElementById('wfDateFrom').value) || '';
    const toDate = (document.getElementById('wfDateTo') && document.getElementById('wfDateTo').value) || '';
    const inRangeEmails = state.emails.filter((em) => {
      const d = toLocalYmd(em.receivedAt);
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      return true;
    });
    const wfQuery = ((document.getElementById('wfSearchInput') && document.getElementById('wfSearchInput').value) || '').trim().toLowerCase();
    const wfStatus = (document.getElementById('wfStatusFilter') && document.getElementById('wfStatusFilter').value) || 'all';
    const visibleRangeEmails = inRangeEmails.filter((em) => {
      if (wfQuery) {
        const hay = `${em.senderName || ''} ${em.senderEmail || ''} ${em.subject || ''} ${(em.attachments || []).map((a) => a.name).join(' ')}`.toLowerCase();
        if (!hay.includes(wfQuery)) return false;
      }
      if (wfStatus === 'downloaded') return emailHasSavedPdf(em);
      if (wfStatus === 'ignored') return Boolean(em.ignoredInPipeline);
      if (wfStatus === 'missing') return !em.ignoredInPipeline && !emailHasSavedPdf(em);
      return true;
    });

    const linkOnlyEmails = inRangeEmails.filter((em) => {
      if (emailHasPdfAttachment(em)) return false;
      const links = ((em.detection && em.detection.classifiedLinks) || []).filter((l) => l.category === 'invoice_portal_link' || l.category === 'direct_file_link');
      return links.length > 0;
    });
    const downloadedCount = inRangeEmails.filter((em) => emailHasSavedPdf(em)).length;
    const ignoredCount = inRangeEmails.filter((em) => em.ignoredInPipeline).length;
    const missingCount = inRangeEmails.filter((em) => {
      if (em.ignoredInPipeline || emailHasSavedPdf(em)) return false;
      return emailHasPdfAttachment(em) || ((em.detection && em.detection.isInvoiceCandidate) && linkOnlyEmails.some((x) => x.emailKey === em.emailKey));
    }).length;

    const badgeBox = document.getElementById('wfReconcileBadgeBox');
    if (badgeBox) {
      badgeBox.innerHTML = `
        <span class="badge badge-info">Trong khung giờ: ${inRangeEmails.length}</span>
        <span class="badge badge-success">Đã tải PDF: ${downloadedCount}</span>
        <span class="badge badge-warning">Thiếu / Chờ link: ${missingCount}</span>
        <span class="badge badge-muted">Đã bỏ qua: ${ignoredCount}</span>
      `;
    }

    const warnBanner = document.getElementById('wfMissingWarningBanner');
    if (warnBanner) {
      if (inRangeEmails.length > 0 && missingCount > 0) {
        warnBanner.style.display = 'block';
        warnBanner.className = 'alert alert-warning';
        warnBanner.innerHTML = `<strong>Cảnh báo đối soát:</strong> Còn <strong>${missingCount}</strong> email hóa đơn trong khung thời gian chưa có tệp PDF trong Thư mục tải tự động. Hãy tải bổ sung hoặc bấm <strong>Bỏ qua</strong> nếu hóa đơn đó đã tải từ trước để đủ điều kiện sang Bước 4.`;
      } else if (inRangeEmails.length > 0 && missingCount === 0) {
        warnBanner.style.display = 'block';
        warnBanner.className = 'alert alert-success';
        warnBanner.innerHTML = '<strong>Đủ hóa đơn trong khung thời gian!</strong> Bạn có thể bấm nút <strong>Chuẩn hóa hóa đơn</strong> ở Bước 4 bên dưới.';
      } else {
        warnBanner.style.display = 'none';
      }
    }

    const scannedBody = document.getElementById('wfScannedTableBody');
    if (scannedBody) {
      scannedBody.innerHTML = visibleRangeEmails.length === 0
        ? '<tr><td colspan="5" class="muted">Không có email nào khớp khung thời gian / bộ lọc.</td></tr>'
        : (() => {
            const folderFiles = state.autoDlFolderFiles || [];
            const folderExactSet = new Set(folderFiles.map((n) => String(n || '').toLowerCase()));
            const folderNormSet = new Set(folderFiles.map((n) => normalizeFileNameForMatch(n)));
            return visibleRangeEmails.map((em) => {
            const pdfAtts = (em.attachments || []).filter((a) => (a.format || '').toLowerCase() === 'pdf' || /\.pdf$/i.test(a.name || ''));
            const diskPdfCount = state.autoDlDirHandle
              ? (pdfAtts.length > 0
                ? pdfAtts.filter((a) => {
                    const raw = String(a.name || '').toLowerCase();
                    let dec = raw;
                    try { dec = decodeURIComponent(raw); } catch (_) {}
                    const norm = normalizeFileNameForMatch(a.name || '');
                    return (raw && folderExactSet.has(raw)) || (dec && folderExactSet.has(dec)) || (norm && folderNormSet.has(norm));
                  }).length
                : (emailHasSavedPdf(em) ? 1 : 0))
              : state.invoices.filter((i) => i.emailKey === em.emailKey && (i.fileSaved || i.browserSaved) && (i.ext || 'pdf').toLowerCase() === 'pdf').length;
            const hasSavedAll = emailHasSavedPdf(em);
            const pairInfo = getEmailPairCompleteness(em);
            const pdfCount = diskPdfCount;
            const st = em.ignoredInPipeline
              ? '<span class="badge badge-muted">Đã bỏ qua</span>'
              : hasSavedAll
              ? (pairInfo.status === 'missing_xml' && ((em.attachments || []).some((a) => /\.(pdf|xml|zip)$/i.test(a.name || '')) || (em.detection && em.detection.isInvoiceCandidate))
                ? '<span class="badge badge-success">Đã tải vào thư mục</span> <span class="badge badge-warning" title="Email hoặc ZIP không có XML — Bước 4 vẫn đọc theo PDF, có thể bổ sung XML sau">Thiếu XML</span>'
                : '<span class="badge badge-success">Đã tải vào thư mục</span>')
              : pairInfo.status === 'missing_pdf'
              ? '<span class="badge badge-warning">Chỉ có XML · Thiếu PDF</span>'
              : diskPdfCount > 0
              ? '<span class="badge badge-warning">Thiếu PDF</span>'
              : emailHasPdfAttachment(em)
              ? '<span class="badge badge-warning">Chờ tải tệp</span>'
              : '<span class="badge badge-info">Không đính PDF</span>';
            const attList = (em.attachments || []).map((a) => a.name).filter(Boolean);
            const snapNote = em.snapshotMeta
              ? (em.snapshotMeta.hasAttachmentHint && attList.length === 0
                ? '<div style="font-size:11px; color:#b45309;">Đã chụp đối chiếu · Có ghim đính kèm nhưng chưa đọc được tệp</div>'
                : `<div class="muted" style="font-size:11px;">Đã đối chiếu${attList.length ? ` · ${attList.length} tệp: ${escapeHtml(attList.slice(0, 2).join(', '))}${attList.length > 2 ? '...' : ''}` : ''}</div>`)
              : (attList.length ? `<div class="muted" style="font-size:11px;">Tệp: ${escapeHtml(attList.slice(0, 2).join(', '))}${attList.length > 2 ? '...' : ''}</div>` : '');
            return `<tr>
              <td><div>${escapeHtml(em.senderName || em.senderEmail)}</div><div class="muted" style="font-size:11px;">${escapeHtml(toLocalYmd(em.receivedAt) || em.receivedDateText || "")}</div></td>
              <td><div>${escapeHtml(em.subject)}</div>${snapNote}</td>
              <td><strong>${pdfCount}</strong></td>
              <td>${st}</td>
              <td><button class="btn btn-secondary btn-sm wf-ignore-btn" data-key="${escapeHtml(em.emailKey)}">${em.ignoredInPipeline ? 'Hủy bỏ qua' : 'Bỏ qua'}</button></td>
            </tr>`;
          }).join(''); })()
      scannedBody.querySelectorAll('.wf-ignore-btn').forEach((b) => {
        b.addEventListener('click', async () => {
          const em = state.emails.find((x) => x.emailKey === b.dataset.key);
          if (!em) return;
          await window.PinDatabase.upsertEmail({ ...em, ignoredInPipeline: !em.ignoredInPipeline });
          await loadAllData();
        });
      });
    }

    const linkBody = document.getElementById('wfLinkTableBody');
    if (linkBody) {
      linkBody.innerHTML = linkOnlyEmails.length === 0
        ? '<tr><td colspan="3" class="muted">Không có email chỉ chứa link trong khung thời gian.</td></tr>'
        : linkOnlyEmails.map((em) => {
            const links = ((em.detection && em.detection.classifiedLinks) || []).filter((l) => l.category === 'invoice_portal_link' || l.category === 'direct_file_link');
            const linkMatch = findMatchingDiskFilesForLinkEmail(em);
            const done = linkMatch.hasAny || emailHasSavedPdf(em);
            let codes = ((em.detection && em.detection.lookupCodes) || []).filter(Boolean);
            if (codes.length === 0 && em.bodyText) {
              const cm = em.bodyText.match(/(?:m[aã]\s*tra\s*c[uứ]u|m[aã]\s*nh[aậ]n\s*h[oó]a\s*[đd][oơ]n|m[aã]\s*b[aả]o\s*m[aậ]t|secret\s*code|lookup\s*code)\s*[:\-]?\s*([A-Z0-9_-]{4,32})/i);
              if (cm && cm[1]) codes = [cm[1]];
            }
            const codeHtml = codes.length
              ? codes.slice(0, 3).map((c) => `<span style="display:inline-flex;align-items:center;gap:4px;margin:3px 6px 2px 0;background:#f1f5f9;padding:2px 6px;border-radius:4px;font-size:11px;">Mã tra cứu: <strong><code>${escapeHtml(c)}</code></strong> <button type="button" class="btn btn-secondary btn-sm wf-copy-code-btn" data-code="${escapeHtml(c)}" style="padding:1px 6px;font-size:11px;">Copy</button></span>`).join('')
              : '<div class="muted" style="font-size:11px;margin-top:2px;">Không thấy mã tra cứu tự động (xem trong mail gốc).</div>';
            const linksHtml = links.map((lk) => `
              <div style="margin-top:4px;font-size:11px;word-break:break-all;">
                <a href="${escapeHtml(lk.url)}" target="_blank" rel="noopener noreferrer" class="wf-portal-anchor" data-key="${escapeHtml(em.emailKey)}" data-domain="${escapeHtml(lk.domain || "")}" style="color:#0369a1;text-decoration:underline;">${escapeHtml(lk.url)}</a>
                <button type="button" class="btn btn-secondary btn-sm wf-copy-url-btn" data-url="${escapeHtml(lk.url)}" style="padding:1px 6px;font-size:11px;margin-left:4px;">Copy link</button>
              </div>
            `).join('');
            return `<tr>
              <td>${escapeHtml(em.senderName || em.senderEmail)}<br><span class="muted">${escapeHtml(toLocalYmd(em.receivedAt))}</span></td>
              <td>
                <div style="font-size:12px;font-weight:600;">${escapeHtml(em.subject)}</div>
                ${codeHtml}
                ${linksHtml}
              </td>
              <td>${done ? `<span class="badge badge-success">Đã có trong thư mục</span>${linkMatch.matchedFiles.length ? `<div class="muted" style="font-size:11px;margin-top:3px;">${escapeHtml(linkMatch.matchedFiles.slice(0, 2).join(', '))}</div>` : ''}` : em.ignoredInPipeline ? '<span class="badge badge-muted">Đã bỏ qua</span>' : '<span class="badge badge-warning">Chờ tải thủ công từ link</span>'}</td>
            </tr>`;
          }).join('');
      linkBody.querySelectorAll('.wf-copy-code-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const val = b.dataset.code || '';
          if (val && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(val);
            const old = b.textContent;
            b.textContent = 'Đã copy';
            setTimeout(() => { b.textContent = old; }, 1200);
          }
        });
      });
      linkBody.querySelectorAll('.wf-portal-anchor').forEach((a) => {
        a.addEventListener('click', (ev) => {
          const em = state.emails.find((x) => x.emailKey === a.dataset.key);
          if (em && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
            ev.preventDefault();
            chrome.runtime.sendMessage({
              type: 'OPEN_PORTAL_FOR_EMAIL',
              url: a.getAttribute('href'),
              domain: a.dataset.domain || '',
              emailContext: { emailKey: em.emailKey, receivedAt: em.receivedAt }
            });
          }
        });
      });
      linkBody.querySelectorAll('.wf-copy-url-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const val = b.dataset.url || '';
          if (val && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(val);
            const old = b.textContent;
            b.textContent = 'Đã copy';
            setTimeout(() => { b.textContent = old; }, 1200);
          }
        });
      });
    }
  }

  function renderOutlookIntegrated() {
    const wfShell = document.getElementById('olWorkflowShell');
    const clShell = document.getElementById('olClassicShell');
    const isWf = state.outlookUi.viewMode !== 'classic';
    if (wfShell) wfShell.style.display = isWf ? 'flex' : 'none';
    if (clShell) clShell.style.display = isWf ? 'none' : 'grid';
    if (isWf) {
      renderWorkflowView();
    }
    const foldersPane = document.getElementById('olFoldersPane');
    const listPane = document.getElementById('olEmailListPane');
    const readingPane = document.getElementById('olReadingPane');
    const toolsPane = document.getElementById('olToolsPane');
    if (!foldersPane || !listPane || !readingPane || !toolsPane) return;

    const folderInfos = getDiscoveredFolderInfos();
    const vendorGroups = buildVirtualVendorGroups();

    const outlookFoldersHtml = folderInfos
      .map((fi) => {
        const scannedInFolder = state.emails.filter(
          (e) => (e.folderName || 'Inbox').toLowerCase() === fi.name.toLowerCase()
        ).length;
        const countLabel = fi.itemCountHint > 0 ? `${scannedInFolder}/${fi.itemCountHint}` : `${scannedInFolder}`;
        const label = fi.name === 'Inbox' ? 'Hộp thư đến (Inbox)' : fi.name === 'Sent Items' ? 'Thư đã gửi (Sent)' : fi.name;
        const isActive = !state.outlookUi.vendorFolder && state.outlookUi.folder.toLowerCase() === fi.name.toLowerCase();
        return `<button class="outlook-folder-btn ${isActive ? 'active' : ''}" data-ol-folder="${escapeHtml(fi.name)}">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(label)}</span>
          <span class="badge badge-muted">${countLabel}</span>
        </button>`;
      })
      .join('');

    const vendorFoldersHtml = vendorGroups
      .map((vg) => {
        const isActive = state.outlookUi.vendorFolder === vg.folderKey;
        return `<button class="outlook-folder-btn ${isActive ? 'active' : ''}" data-ol-vendor="${escapeHtml(vg.folderKey)}" title="${escapeHtml(vg.label)}">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(vg.label)}</span>
          <span class="badge badge-info">${vg.emails.length}</span>
        </button>`;
      })
      .join('');

    foldersPane.innerHTML =
      `<div style="font-size:11px; text-transform:uppercase; color:var(--muted); font-weight:700; padding:4px 10px;">Thư mục Outlook</div>
      <button class="outlook-folder-btn ${!state.outlookUi.vendorFolder && state.outlookUi.folder === 'ALL' ? 'active' : ''}" data-ol-folder="ALL">
        <span>Tất cả thư mục</span><span class="badge badge-muted">${state.emails.length}</span>
      </button>
      ${outlookFoldersHtml}
      <div style="font-size:11px; text-transform:uppercase; color:var(--primary); font-weight:700; padding:12px 10px 4px; border-top:1px solid var(--border); margin-top:6px;">Thư mục Nhà cung cấp (Tự gom)</div>
      ${vendorFoldersHtml || '<div class="muted" style="padding:4px 10px; font-size:11.5px;">Chưa có dữ liệu NCC</div>'}`;

    foldersPane.querySelectorAll('[data-ol-folder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.outlookUi.vendorFolder = '';
        state.outlookUi.folder = btn.dataset.olFolder;
        renderOutlookIntegrated();
      });
    });
    foldersPane.querySelectorAll('[data-ol-vendor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.outlookUi.vendorFolder = btn.dataset.olVendor;
        renderOutlookIntegrated();
      });
    });

    const q = state.outlookUi.search.trim().toLowerCase();
    const dFilter = state.outlookUi.date;
    const filtered = state.emails.filter((em) => {
      if (state.outlookUi.vendorFolder) {
        const linked = state.invoices.filter((i) => i.emailKey === em.emailKey);
        const vg = window.PinInvoiceMatcher.resolveVirtualVendorFolder(em, linked, state.mappings, state.companyProfile.name);
        if (vg.folderKey !== state.outlookUi.vendorFolder) return false;
      } else if (state.outlookUi.folder !== 'ALL') {
        const ef = (em.folderName || 'Inbox').toLowerCase();
        if (ef !== state.outlookUi.folder.toLowerCase()) return false;
      }
      if (state.outlookUi.filter === 'unread' && !em.isUnread) return false;
      if (state.outlookUi.filter === 'read' && em.isUnread) return false;
      if (state.outlookUi.filter === 'invoice_cand' && !(em.detection && em.detection.isInvoiceCandidate)) return false;
      if (state.outlookUi.filter === 'unprocessed' && isEmailProcessed(em)) return false;
      if (state.outlookUi.filter === 'has_att' && !(em.hasAttachment || (em.attachments && em.attachments.length > 0))) return false;
      if (dFilter) {
        const recDay = toLocalYmd(em.receivedAt || em.scannedAt);
        if (recDay !== dFilter) return false;
      }
      if (q) {
        const linkedInvs = state.invoices.filter((i) => i.emailKey === em.emailKey);
        const invText = linkedInvs.map((i) => `${(i.fields && i.fields.tenNcc) || ''} ${(i.fields && i.fields.soHoaDon) || ''} ${(i.fields && i.fields.mstNcc) || ''}`).join(' ');
        const detNums = ((em.detection && em.detection.invoiceNumbers) || []).join(' ');
        const hay = `${em.senderName || ''} ${em.senderEmail || ''} ${em.subject || ''} ${detNums} ${invText} ${em.receivedDateText || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById('olListCounter').textContent = `${filtered.length} email`;
    if (filtered.length === 0) {
      const scanFolderBtn = !state.outlookUi.vendorFolder && state.outlookUi.folder !== 'ALL'
        ? `<div style="margin-top:10px;"><button id="btnScanSpecificFolder" class="btn btn-primary btn-sm">Quét thư mục "${escapeHtml(state.outlookUi.folder)}" từ Outlook</button></div>`
        : '';
      listPane.innerHTML = `<div class="muted" style="padding:16px;">Chưa có email nào trong thư mục/bộ lọc này.${scanFolderBtn}</div>`;
      if (document.getElementById('btnScanSpecificFolder')) {
        document.getElementById('btnScanSpecificFolder').addEventListener('click', () => {
          const sel = document.getElementById('scanFolderSelect');
          if (sel) sel.value = state.outlookUi.folder;
          batchScanOutlook(false, state.outlookUi.folder);
        });
      }
      readingPane.innerHTML = '<div class="muted">Không có email để hiển thị.</div>';
      toolsPane.innerHTML = '<div class="muted">Chọn thư mục hoặc quét thêm email từ Outlook.</div>';
      return;
    }

    if (!state.outlookUi.selectedEmailKey || !filtered.some((e) => e.emailKey === state.outlookUi.selectedEmailKey)) {
      state.outlookUi.selectedEmailKey = filtered[0].emailKey;
    }

    listPane.innerHTML = filtered
      .map((em) => {
        const isActive = em.emailKey === state.outlookUi.selectedEmailKey;
        const isChecked = state.outlookUi.checkedEmailKeys.includes(em.emailKey);
        const linkedCount = state.invoices.filter((i) => i.emailKey === em.emailKey && i.fileSaved).length;
        const isCand = em.detection && em.detection.isInvoiceCandidate;
        const statusTag = linkedCount > 0
          ? `<span class="badge badge-success">Đã lưu ${linkedCount} HĐ</span>`
          : isCand
          ? '<span class="badge badge-warning">Chưa tải HĐ</span>'
          : '<span class="badge badge-muted">Thư thường</span>';
        return `
          <div class="outlook-mail-item ${isActive ? 'active' : ''} ${em.isUnread ? 'unread' : ''}" data-ol-key="${escapeHtml(em.emailKey)}">
            <div style="display:flex; justify-content:space-between; gap:6px; font-size:12px;">
              <label class="ol-row-label" style="display:flex; align-items:center; gap:5px; cursor:pointer;">
                <input type="checkbox" class="ol-row-cb" data-ol-key="${escapeHtml(em.emailKey)}" ${isChecked ? 'checked' : ''}>
                <span class="mail-sender">${em.isUnread ? '<span class="unread-dot"></span>' : ''}${escapeHtml(em.senderName || em.senderEmail)}</span>
              </label>
              <span class="muted">${escapeHtml((em.receivedDateText || toLocalYmd(em.receivedAt)).slice(0, 14))}</span>
            </div>
            <div class="mail-subject" style="font-size:12.5px; margin:3px 0;">${escapeHtml(em.subject)}</div>
            <div style="display:flex; gap:6px; align-items:center;">
              ${statusTag}
              ${(em.attachments && em.attachments.length) ? `<span class="muted">${em.attachments.length} tệp</span>` : ''}
            </div>
          </div>`;
      })
      .join('');

    listPane.querySelectorAll('.outlook-mail-item').forEach((row) => {
      row.addEventListener('click', () => {
        state.outlookUi.selectedEmailKey = row.dataset.olKey;
        renderOutlookIntegrated();
      });
    });
    listPane.querySelectorAll('.ol-row-label').forEach((lbl) => {
      lbl.addEventListener('click', (ev) => ev.stopPropagation());
    });
    listPane.querySelectorAll('.ol-row-cb').forEach((cb) => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.olKey;
        if (cb.checked && !state.outlookUi.checkedEmailKeys.includes(key)) {
          state.outlookUi.checkedEmailKeys.push(key);
        } else if (!cb.checked) {
          state.outlookUi.checkedEmailKeys = state.outlookUi.checkedEmailKeys.filter((k) => k !== key);
        }
      });
    });

    const selectAllCb = document.getElementById('olSelectAllEmails');
    if (selectAllCb) {
      selectAllCb.checked = filtered.length > 0 && filtered.every((em) => state.outlookUi.checkedEmailKeys.includes(em.emailKey));
      selectAllCb.onchange = () => {
        state.outlookUi.checkedEmailKeys = selectAllCb.checked ? filtered.map((em) => em.emailKey) : [];
        renderOutlookIntegrated();
      };
    }

    const dlFolderBtn = document.getElementById('btnOlDownloadFolderAll');
    if (dlFolderBtn) {
      dlFolderBtn.onclick = () => {
        const picked = filtered.filter((em) => state.outlookUi.checkedEmailKeys.includes(em.emailKey));
        downloadMultipleEmails(picked.length > 0 ? picked : filtered);
      };
    }

    // Column 3: Reading pane
    const selected = filtered.find((e) => e.emailKey === state.outlookUi.selectedEmailKey) || filtered[0];
    const linkedInvoices = state.invoices.filter((i) => i.emailKey === selected.emailKey);

    readingPane.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; border-bottom:1px solid var(--border); padding-bottom:12px; margin-bottom:12px;">
        <div>
          <h3 style="margin:0 0 4px; font-size:15.5px;">${escapeHtml(selected.subject)}</h3>
          <div class="muted">
            <strong>${escapeHtml(selected.senderName)}</strong> &lt;${escapeHtml(selected.senderEmail)}&gt;<br>
            Thư mục: <code>${escapeHtml(selected.folderName || 'Inbox')}</code> • Ngày nhận: ${escapeHtml(selected.receivedDateText || formatDateTime(selected.receivedAt))}
          </div>
        </div>
        <div class="row-actions">
          <button id="btnOlOpenOriginal" class="btn btn-secondary btn-sm">Mở &amp; Kiểm tra email gốc</button>
          <button id="btnOlMarkDone" class="btn btn-success btn-sm">${selected.manualProcessed ? 'Đã xử lý' : 'Đánh dấu đã xử lý'}</button>
        </div>
      </div>
      <div style="margin-bottom:12px; padding:10px; background:#f8fafc; border-radius:8px; border:1px solid var(--border);">
        <strong>Hóa đơn đã đọc/lưu từ email này (${linkedInvoices.length}):</strong>
        ${
          linkedInvoices.length === 0
            ? '<div class="muted">Chưa có tệp hóa đơn nào được đọc/lưu từ email này.</div>'
            : linkedInvoices
                .map(
                  (inv) =>
                    `<div style="margin-top:6px;">
                      ${statusBadge(inv.statusCode, inv.statusLabel)}
                      ${verificationBadge(inv.verificationStatus, inv.verificationLabel)}
                      <strong>${escapeHtml((inv.fields && inv.fields.tenNcc) || '')}</strong>
                      — Số HĐ: <code>${escapeHtml((inv.fields && inv.fields.soHoaDon) || '-')}</code>
                      — ${formatMoney((inv.fields && inv.fields.tongThanhToan) || 0)}
                    </div>`
                )
                .join('')
        }
      </div>
      <div style="white-space:pre-wrap; font-size:13.5px; line-height:1.6; color:#1e293b;">${escapeHtml(selected.bodyText || '(Không có nội dung văn bản)')}</div>
    `;

    document.getElementById('btnOlOpenOriginal').addEventListener('click', () => openOriginalEmailInOutlook(selected));
    document.getElementById('btnOlMarkDone').addEventListener('click', async () => {
      await window.PinDatabase.upsertEmail({ ...selected, manualProcessed: !selected.manualProcessed });
      await loadAllData();
    });

    // Column 4: Processing Tools & File Preview
    const scopeEmails = state.outlookUi.toolsScope === 'folder' ? filtered : [selected];
    const allToolFiles = [];
    scopeEmails.forEach((em) => {
      (em.attachments || []).forEach((att) => {
        const isSaved = state.invoices.some(
          (i) => i.emailKey === em.emailKey && i.fileSaved && ((i.originalFileName || '').toLowerCase() === att.name.toLowerCase() || (i.ext || '').toLowerCase() === (att.format || '').toLowerCase())
        );
        allToolFiles.push({ email: em, att, isSaved });
      });
    });

    const portalLinks = ((selected.detection && selected.detection.classifiedLinks) || []).filter(
      (l) => l.category === 'direct_file_link' || l.category === 'invoice_portal_link'
    );
    const lookupCodes = (selected.detection && selected.detection.lookupCodes) || [];

    toolsPane.innerHTML = `
      <div class="tool-box">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h4 style="margin:0;">Tệp đính kèm (${allToolFiles.length})</h4>
          <select id="olToolsScopeSel" class="select" style="padding:3px 6px; font-size:11.5px;">
            <option value="email" ${state.outlookUi.toolsScope === 'email' ? 'selected' : ''}>Email đang mở</option>
            <option value="folder" ${state.outlookUi.toolsScope === 'folder' ? 'selected' : ''}>Cả thư mục (${filtered.length} mail)</option>
          </select>
        </div>
        <div class="row-actions" style="margin-bottom:8px;">
          <button id="btnToolSelectAllFiles" class="btn btn-secondary btn-sm">Tick tất cả tệp</button>
          <button id="btnToolDlCheckedFiles" class="btn btn-primary btn-sm">Tải tệp đã tick</button>
          <button id="btnToolDlAllFolder" class="btn btn-success btn-sm">Tải toàn bộ thư mục</button>
          <button id="btnToolExportVendorZip" class="btn btn-secondary btn-sm">Xuất gói ZIP</button>
          <button id="btnToolMergeVendor" class="btn btn-secondary btn-sm">Gộp NCC</button>
        </div>
        <div style="max-height:190px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;">
          ${
            allToolFiles.length === 0
              ? '<div class="muted">Không có tệp đính kèm trong phạm vi đang chọn.</div>'
              : allToolFiles
                  .map(
                    (item, idx) => `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:5px 6px; border:1px solid var(--border); border-radius:6px; font-size:12px;">
                      <label style="display:flex; align-items:center; gap:5px; overflow:hidden; cursor:pointer; flex:1;">
                        <input type="checkbox" class="ol-tool-file-cb" data-email-key="${escapeHtml(item.email.emailKey)}" checked>
                        <span class="badge badge-info" style="font-size:10px; padding:1px 5px;">${escapeHtml((item.att.format || 'file').toUpperCase())}</span>
                        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(item.att.name)}">${escapeHtml(item.att.name)}</span>
                      </label>
                      <span class="badge ${item.isSaved ? 'badge-success' : 'badge-warning'}">${item.isSaved ? 'Đã lưu' : 'Chưa lưu'}</span>
                      <button class="btn btn-secondary btn-sm btn-tool-preview" data-idx="${idx}" style="padding:2px 6px;">Xem</button>
                    </div>`
                  )
                  .join('')
          }
        </div>
      </div>

      <div class="tool-box">
        <h4>Tự động lấy HĐ từ Link (${portalLinks.length})</h4>
        ${lookupCodes.length ? `<div class="muted" style="margin-bottom:6px;">Mã tra cứu: <code>${escapeHtml(lookupCodes[0])}</code></div>` : ''}
        ${
          portalLinks.length === 0
            ? '<div class="muted">Email này không có link cổng hóa đơn.</div>'
            : portalLinks
                .map(
                  (lk, idx) => `
                  <div style="margin-bottom:6px; font-size:12px;">
                    <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" class="muted">${escapeHtml(lk.domain)}</div>
                    <button class="btn btn-primary btn-sm btn-block btn-tool-fetch-link" data-link-idx="${idx}" style="margin-top:4px;">Lấy HĐ từ link &amp; Lưu vào mail này</button>
                  </div>`
                )
                .join('')
        }
      </div>

      <div class="tool-box">
        <h4>Xem trước tệp</h4>
        <div id="olFilePreviewBox" class="muted" style="font-size:12px;">Bấm nút <strong>Xem</strong> ở tệp đính kèm bên trên để xem trước PDF hoặc chi tiết XML.</div>
      </div>
    `;

    document.getElementById('olToolsScopeSel').addEventListener('change', (e) => {
      state.outlookUi.toolsScope = e.target.value;
      renderOutlookIntegrated();
    });
    document.getElementById('btnToolSelectAllFiles').addEventListener('click', () => {
      const cbs = toolsPane.querySelectorAll('.ol-tool-file-cb');
      const allChecked = Array.from(cbs).every((c) => c.checked);
      cbs.forEach((c) => { c.checked = !allChecked; });
    });
    document.getElementById('btnToolDlCheckedFiles').addEventListener('click', () => {
      const keys = Array.from(toolsPane.querySelectorAll('.ol-tool-file-cb:checked')).map((c) => c.dataset.emailKey);
      const uniqueEmails = Array.from(new Set(keys)).map((k) => state.emails.find((e) => e.emailKey === k)).filter(Boolean);
      downloadMultipleEmails(uniqueEmails);
    });
    document.getElementById('btnToolDlAllFolder').addEventListener('click', () => {
      downloadMultipleEmails(filtered);
    });
    document.getElementById('btnToolExportVendorZip').addEventListener('click', () => {
      const linked = state.invoices.filter((i) => i.emailKey === selected.emailKey);
      const vg = window.PinInvoiceMatcher.resolveVirtualVendorFolder(selected, linked, state.mappings, state.companyProfile.name);
      exportVendorZipBundle(vg, filtered);
    });
    document.getElementById('btnToolMergeVendor').addEventListener('click', () => {
      const linked = state.invoices.filter((i) => i.emailKey === selected.emailKey);
      const vg = window.PinInvoiceMatcher.resolveVirtualVendorFolder(selected, linked, state.mappings, state.companyProfile.name);
      mergeVendorFolder(vg, filtered);
    });
    toolsPane.querySelectorAll('.btn-tool-preview').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = allToolFiles[Number(btn.dataset.idx)];
        if (item) previewAttachmentInToolsPane(item.email, item.att.name);
      });
    });
    toolsPane.querySelectorAll('.btn-tool-fetch-link').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lk = portalLinks[Number(btn.dataset.linkIdx)];
        if (lk) fetchInvoiceFromLinkForEmail(selected, lk);
      });
    });
  }

  function openOriginalEmailInOutlook(email) {
    if (!email) return;
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
      alert('Không thể kết nối tab Outlook khi mở ngoài Extension.');
      return;
    }
    chrome.runtime.sendMessage(
      {
        type: 'OPEN_EMAIL_IN_OUTLOOK_TAB',
        focusTab: true,
        meta: { convId: email.convId, subject: email.subject, receivedAt: email.receivedAt, folderName: email.folderName, scrollTopHint: email.scrollTopHint }
      },
      (resp) => {
        if (!resp || !resp.ok) {
          alert((resp && resp.reason) || 'Không tìm thấy email này trên tab Outlook Web đang mở.');
        }
      }
    );
  }

  function triggerDownloadForEmail(email, btnEl = null) {
    if (!email) return Promise.resolve({ ok: false });
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = 'Đang tải...';
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (resp) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = 'Tải & Lưu tệp';
        }
        if (resp && resp.ok) {
          showScanFeedback('info', `${resp.message} Hệ thống sẽ tự đọc và gom vào thư mục công ty theo MST.`);
        } else {
          showScanFeedback('warning', (resp && resp.reason) || 'Không kích hoạt được nút tải trên Outlook.');
        }
        resolve(resp || { ok: false });
      };
      const timer = setTimeout(() => {
        done({ ok: false, reason: 'Quá thời gian chờ phản hồi từ tab Outlook (15s). Hãy kiểm tra tab Outlook đang mở đúng thư mục.' });
      }, 15000);
      chrome.runtime.sendMessage(
        {
          type: 'DOWNLOAD_EMAIL_BY_META',
          meta: { convId: email.convId, subject: email.subject, senderEmail: email.senderEmail, folderName: email.folderName, pdfOnly: Boolean(email._pdfOnly) },
          emailContext: { emailKey: email.emailKey, receivedAt: email.receivedAt }
        },
        (resp) => {
          if (chrome.runtime.lastError) {
            done({ ok: false, reason: chrome.runtime.lastError.message });
          } else {
            done(resp || { ok: false });
          }
        }
      );
    });
  }

  // --- Scan Table ---
  function renderEmailsTable() {
    const tbody = document.getElementById('emailsTableBody');
    if (state.emails.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="muted">Chưa có email nào được quét.</td></tr>';
      return;
    }

    tbody.innerHTML = state.emails
      .map((em) => {
        const atts = (em.attachments || []).map((a) => escapeHtml(a.name)).join('<br>');
        const links = ((em.detection && em.detection.classifiedLinks) || [])
          .filter((l) => l.category === 'direct_file_link' || l.category === 'invoice_portal_link')
          .map((l) => `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener">${escapeHtml(l.domain)}</a>`)
          .join('<br>');
        const isInv = em.detection && em.detection.isInvoiceCandidate;
        const badge = isInv
          ? `<span class="badge badge-success">Hóa đơn (${em.detection.confidence})</span>`
          : '<span class="badge badge-muted">Không rõ</span>';

        const invAtts = (em.attachments || []).filter((a) => ['xml', 'pdf', 'zip', 'excel'].includes((a.format || '').toLowerCase()));
        const hasXml = invAtts.some((a) => a.format === 'xml');
        const hasPdf = invAtts.some((a) => a.format === 'pdf');
        const savedCountForEmail = state.invoices.filter((inv) => inv.emailKey === em.emailKey && inv.fileSaved).length;
        const expectedInv = (em.detection && em.detection.expectedInvoiceCount) || 0;

        let attStatusHtml = '';
        if (hasXml && hasPdf) {
          attStatusHtml = `<br><span class="badge badge-success">Đủ XML + PDF (${invAtts.length} tệp)</span>`;
        } else if (hasPdf && !hasXml) {
          attStatusHtml = `<br><span class="badge badge-warning">Chỉ có PDF (thiếu XML)</span>`;
        } else if (hasXml && !hasPdf) {
          attStatusHtml = `<br><span class="badge badge-info">Chỉ có XML</span>`;
        } else if (invAtts.length > 0) {
          attStatusHtml = `<br><span class="badge badge-info">${invAtts.length} tệp hóa đơn</span>`;
        } else {
          attStatusHtml = `<br><span class="badge badge-muted">0 tệp đính kèm</span>`;
        }
        if (invAtts.length > 0 || expectedInv > 0) {
          attStatusHtml += ` <span class="muted">(Đã lưu ${savedCountForEmail}/${Math.max(invAtts.length, expectedInv)} • Dự kiến ${expectedInv} HĐ)</span>`;
        }

        const sampleButtons = (em.attachments || [])
          .filter((a) => a.sampleFile)
          .map(
            (a) =>
              `<button class="btn btn-primary btn-sm btn-process-sample" data-email-key="${escapeHtml(em.emailKey)}" data-sample-file="${escapeHtml(a.sampleFile)}" data-file-name="${escapeHtml(a.name)}">Xử lý ${escapeHtml(a.format.toUpperCase())}</button>`
          )
          .join(' ');

        const liveDlBtn = !sampleButtons && invAtts.length > 0
          ? `<button class="btn btn-primary btn-sm btn-dl-email-att" data-email-key="${escapeHtml(em.emailKey)}">Tải &amp; Lưu tệp</button>`
          : '';

        const firstPortal = ((em.detection && em.detection.classifiedLinks) || []).find((l) => l.needsManualAction);
        const portalBtn = firstPortal
          ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(firstPortal.url)}" target="_blank" rel="noopener">Mở link tải</a>`
          : '';

        return `
          <tr>
            <td><input type="checkbox" class="email-select-cb" data-email-key="${escapeHtml(em.emailKey)}" ${isInv && savedCountForEmail < invAtts.length ? 'checked' : ''}></td>
            <td>${escapeHtml(em.receivedDateText || formatDateTime(em.receivedAt))}<br><span class="muted">${escapeHtml(em.folderName || 'Inbox')}</span></td>
            <td><strong>${escapeHtml(em.senderName)}</strong><br><span class="muted">${escapeHtml(em.senderEmail)}</span></td>
            <td>${escapeHtml(em.subject)}</td>
            <td>${atts || '<span class="muted">Không có tệp</span>'}${links ? '<br>' + links : ''}</td>
            <td>${badge}${attStatusHtml}</td>
            <td class="row-actions">${sampleButtons || liveDlBtn} ${portalBtn}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.btn-process-sample').forEach((btn) => {
      btn.addEventListener('click', () => {
        processExtensionSampleFile(btn.dataset.sampleFile, btn.dataset.fileName, btn.dataset.emailKey);
      });
    });

    tbody.querySelectorAll('.btn-dl-email-att').forEach((btn) => {
      btn.addEventListener('click', () => {
        const em = state.emails.find((x) => x.emailKey === btn.dataset.emailKey);
        triggerDownloadForEmail(em, btn);
      });
    });
  }

  async function batchDownloadSelectedEmails() {
    const checkedKeys = Array.from(document.querySelectorAll('.email-select-cb:checked')).map((cb) => cb.dataset.emailKey);
    const targets = state.emails.filter((em) => checkedKeys.includes(em.emailKey) && em.attachments && em.attachments.length > 0);
    if (targets.length === 0) {
      showScanFeedback('warning', 'Hãy tích chọn ít nhất 1 email có tệp đính kèm để tải hàng loạt.');
      return;
    }
    showScanFeedback('info', `Đang xếp hàng tải lần lượt ${targets.length} email (tránh nghẽn trình duyệt)...`);
    let triggered = 0;
    for (const em of targets) {
      const sampleAtts = (em.attachments || []).filter((a) => a.sampleFile);
      if (sampleAtts.length > 0) {
        for (const a of sampleAtts) {
          await processExtensionSampleFile(a.sampleFile, a.name, em.emailKey);
        }
        triggered += 1;
      } else {
        const res = await triggerDownloadForEmail(em);
        if (res && res.ok) triggered += 1;
        await sleep(1100);
      }
    }
    showScanFeedback('success', `Đã kích hoạt tải hàng loạt cho ${triggered}/${targets.length} email.`);
  }

  // --- Invoices, Vendors, Duplicates ---
  function populateVendorFilter() {
    const sel = document.getElementById('filterVendor');
    const current = sel.value;
    sel.innerHTML = '<option value="">Tất cả nhà cung cấp</option>';
    state.vendors.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.mst;
      opt.textContent = `${v.mst} — ${v.tenNcc}`;
      sel.appendChild(opt);
    });
    sel.value = current;
  }

  function getFilteredInvoices() {
    const q = document.getElementById('filterSearch').value.trim().toLowerCase();
    const vendor = document.getElementById('filterVendor').value;
    const status = document.getElementById('filterStatus').value;
    const from = document.getElementById('filterDateFrom').value;
    const to = document.getElementById('filterDateTo').value;
    const period = document.getElementById('filterPeriod').value;
    const sort = document.getElementById('sortInvoices').value;

    const list = state.invoices.filter((inv) => {
      const f = inv.fields || {};
      if (vendor && f.mstNcc !== vendor) return false;
      if (status === 'saved_only' && !inv.fileSaved) return false;
      else if (status && status !== 'saved_only' && inv.statusCode !== status) return false;
      if (from && f.ngayHoaDon && f.ngayHoaDon < from) return false;
      if (to && f.ngayHoaDon && f.ngayHoaDon > to) return false;
      if (period && f.ngayHoaDon) {
        const [y, mStr] = f.ngayHoaDon.split('-');
        const m = Number(mStr);
        const now = new Date();
        if (period === 'month_current') {
          const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
          if (`${y}-${mStr}` !== curYm) return false;
        } else if (period === 'quarter_1' && !(m >= 1 && m <= 3)) return false;
        else if (period === 'quarter_2' && !(m >= 4 && m <= 6)) return false;
        else if (period === 'quarter_3' && !(m >= 7 && m <= 9)) return false;
        else if (period === 'quarter_4' && !(m >= 10 && m <= 12)) return false;
      }
      if (q) {
        const hay = `${f.tenNcc || ''} ${f.mstNcc || ''} ${f.soHoaDon || ''} ${f.kyHieu || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const fa = a.fields || {};
      const fb = b.fields || {};
      if (sort === 'date_asc') return (fa.ngayHoaDon || '').localeCompare(fb.ngayHoaDon || '');
      if (sort === 'amount_desc') return (fb.tongThanhToan || 0) - (fa.tongThanhToan || 0);
      if (sort === 'amount_asc') return (fa.tongThanhToan || 0) - (fb.tongThanhToan || 0);
      return (fb.ngayHoaDon || '').localeCompare(fa.ngayHoaDon || '');
    });

    return list;
  }

  function formatTaxBreakdownHtml(f) {
    const tb = f.taxBreakdown || {};
    const parts = [];
    if (tb.tienHang10 || tb.tienThue10) parts.push(`10%: ${formatMoney(tb.tienThue10)} (HĐ: ${formatMoney(tb.tienHang10)})`);
    if (tb.tienHang8 || tb.tienThue8) parts.push(`8%: ${formatMoney(tb.tienThue8)} (HĐ: ${formatMoney(tb.tienHang8)})`);
    if (tb.tienHang5 || tb.tienThue5) parts.push(`5%: ${formatMoney(tb.tienThue5)} (HĐ: ${formatMoney(tb.tienHang5)})`);
    if (tb.tienHang0) parts.push(`0%: ${formatMoney(tb.tienHang0)}`);
    if (tb.tienKCT) parts.push(`KCT: ${formatMoney(tb.tienKCT)}`);
    if (parts.length === 0) return `Thuế: ${formatMoney(f.tienThue || 0)}`;
    return parts.join('<br>');
  }

  function renderInvoicesTable() {
    const tbody = document.getElementById('invoicesTableBody');
    const rows = getFilteredInvoices();
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" class="muted">Không có hóa đơn phù hợp bộ lọc.</td></tr>';
      return;
    }

    const pageSize = state.invoicePageSize || 50;
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    if (state.invoicePage > totalPages) state.invoicePage = totalPages;
    if (state.invoicePage < 1) state.invoicePage = 1;
    const startIdx = (state.invoicePage - 1) * pageSize;
    const pageRows = rows.slice(startIdx, startIdx + pageSize);

    const pagerEl = document.getElementById('invoicesPager');
    if (pagerEl) {
      if (rows.length <= pageSize) {
        pagerEl.innerHTML = `<span class="muted" style="font-size:12px;">Hiển thị ${rows.length} hóa đơn</span>`;
      } else {
        pagerEl.innerHTML = `
          <span class="muted" style="font-size:12px;">Trang <strong>${state.invoicePage}/${totalPages}</strong> (Tổng ${rows.length} hóa đơn)</span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" id="btnInvPrevPage" ${state.invoicePage <= 1 ? 'disabled' : ''}>← Trước</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btnInvNextPage" ${state.invoicePage >= totalPages ? 'disabled' : ''}>Sau →</button>
          </div>
        `;
        const prevBtn = document.getElementById('btnInvPrevPage');
        const nextBtn = document.getElementById('btnInvNextPage');
        if (prevBtn) prevBtn.addEventListener('click', () => { state.invoicePage -= 1; renderInvoicesTable(); });
        if (nextBtn) nextBtn.addEventListener('click', () => { state.invoicePage += 1; renderInvoicesTable(); });
      }
    }

    tbody.innerHTML = pageRows
      .map((inv, idx) => {
        const f = inv.fields || {};
        const late = inv.lateInfo || window.PinDuplicateChecker.checkLateInvoice(f.ngayHoaDon, inv.receivedAt);
        const buyerCheck = window.PinDuplicateChecker.validateBuyerInfo(f, state.companyProfile);
        const buyerBadge = !buyerCheck.valid
          ? `<br><span class="badge badge-danger">${escapeHtml(buyerCheck.warnings[0])}</span>`
          : '';
        const intBadge = (inv.integrityWarnings && inv.integrityWarnings.length)
          ? `<br><span class="badge badge-warning">${escapeHtml(inv.integrityWarnings[0])}</span>`
          : '';
        const cancelBadge = inv.cancelledWarning
          ? `<br><span class="badge badge-danger">${escapeHtml(inv.cancelledWarning)}</span>`
          : '';
        const lateBadge = late && late.isLate
          ? `<br><span class="badge badge-warning" title="${escapeHtml(late.warningText)}">${escapeHtml(late.warningText)}</span>`
          : '';
        const verHtml = inv.verificationStatus
          ? `<br>${verificationBadge(inv.verificationStatus, inv.verificationLabel)}`
          : '';
        const pairHtml = inv.pairedFileName
          ? `<br><span class="badge badge-info">Ghép cặp: ${escapeHtml(inv.pairedFileName)}</span>`
          : '';
        const srcEmail = state.emails.find((e) => e.emailKey === inv.emailKey);
        const srcHtml = srcEmail ? `<br><span class="muted">Từ: ${escapeHtml(srcEmail.senderName)}</span>` : '';
        const fileCell = inv.fileSaved
          ? `<span class="badge badge-success">Đã lưu</span><br><span class="muted">${escapeHtml(inv.savedFileName || '')}</span>${pairHtml}${srcHtml}`
          : `<span class="badge badge-danger">Chưa lưu tệp</span><br><span class="muted">${escapeHtml(inv.saveError || 'Chưa ghi đĩa')}</span>${srcHtml}`;

        return `
          <tr>
            <td>${startIdx + idx + 1}</td>
            <td>${escapeHtml(f.tenNcc || 'Chưa xác định')}</td>
            <td><code>${escapeHtml(f.mstNcc || '-')}</code></td>
            <td><strong>${escapeHtml(f.kyHieu || '')} / ${escapeHtml(f.soHoaDon || '-')}</strong></td>
            <td>${escapeHtml(f.ngayHoaDon || '-')}</td>
            <td class="text-right">${formatMoney(f.tienTruocThue || 0)}</td>
            <td class="muted">${formatTaxBreakdownHtml(f)}</td>
            <td class="text-right"><strong>${formatMoney(f.tongThanhToan)}</strong></td>
            <td>${statusBadge(inv.statusCode, inv.statusLabel)}${verHtml}${lateBadge}${buyerBadge}${intBadge}${cancelBadge}</td>
            <td>${fileCell}</td>
            <td class="row-actions">
              <button class="btn btn-secondary btn-sm btn-view-inv" data-id="${inv.id}">Chi tiết</button>
              ${inv.fileSaved ? `<button class="btn btn-secondary btn-sm btn-open-file" data-id="${inv.id}">Mở tệp</button>` : ''}
              ${srcEmail ? `<button class="btn btn-secondary btn-sm btn-trace-email" data-email-key="${escapeHtml(srcEmail.emailKey)}">Email gốc</button>` : ''}
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.btn-view-inv').forEach((btn) => {
      btn.addEventListener('click', () => openExistingInvoiceModal(Number(btn.dataset.id)));
    });
    tbody.querySelectorAll('.btn-open-file').forEach((btn) => {
      btn.addEventListener('click', () => openSavedInvoiceFile(Number(btn.dataset.id)));
    });
    tbody.querySelectorAll('.btn-trace-email').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.outlookUi.selectedEmailKey = btn.dataset.emailKey;
        switchScreen('outlook');
        renderOutlookIntegrated();
      });
    });
  }

  function renderVendorsTable() {
    const tbody = document.getElementById('vendorsTableBody');
    const missingAlert = document.getElementById('missingRecurringVendorsAlert');
    const curYm = new Date().toISOString().slice(0, 7);
    const missingRecurring = state.vendors.filter(
      (v) => v.isRecurring && v.lastInvoiceMonth !== curYm
    );

    if (missingAlert) {
      if (missingRecurring.length > 0) {
        missingAlert.style.display = 'block';
        missingAlert.textContent = `Cảnh báo tháng ${curYm}: Có ${missingRecurring.length} nhà cung cấp định kỳ chưa thấy hóa đơn trong tháng này: ${missingRecurring.map((v) => v.tenNcc).join(', ')}.`;
      } else {
        missingAlert.style.display = 'none';
      }
    }

    if (state.vendors.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="muted">Chưa có dữ liệu nhà cung cấp.</td></tr>';
      return;
    }
    tbody.innerHTML = state.vendors
      .map(
        (v) => `
        <tr>
          <td><code>${escapeHtml(v.mst)}</code></td>
          <td><strong>${escapeHtml(v.tenNcc)}</strong><br><span class="muted">Tháng HĐ gần nhất: ${escapeHtml(v.lastInvoiceMonth || '-')}</span></td>
          <td class="text-right">${v.invoiceCount || 0}</td>
          <td class="text-right">${formatMoney(v.totalAmount)}</td>
          <td><input type="checkbox" class="vendor-rec-cb" data-mst="${escapeHtml(v.mst)}" ${v.isRecurring ? 'checked' : ''}></td>
          <td><input type="text" class="input vendor-acc-inp" data-mst="${escapeHtml(v.mst)}" value="${escapeHtml(v.defaultAccount || '')}" placeholder="6427" style="width:90px;"></td>
          <td><input type="text" class="input vendor-desc-inp" data-mst="${escapeHtml(v.mst)}" value="${escapeHtml(v.defaultDescription || '')}" placeholder="Chi phí dịch vụ..." style="width:180px;"></td>
        </tr>`
      )
      .join('');

    tbody.querySelectorAll('.vendor-rec-cb').forEach((cb) => {
      cb.addEventListener('change', async () => {
        await window.PinDatabase.updateVendorSettings(cb.dataset.mst, { isRecurring: cb.checked });
        await loadAllData();
      });
    });
    tbody.querySelectorAll('.vendor-acc-inp').forEach((inp) => {
      inp.addEventListener('change', async () => {
        await window.PinDatabase.updateVendorSettings(inp.dataset.mst, { defaultAccount: inp.value.trim() });
      });
    });
    tbody.querySelectorAll('.vendor-desc-inp').forEach((inp) => {
      inp.addEventListener('change', async () => {
        await window.PinDatabase.updateVendorSettings(inp.dataset.mst, { defaultDescription: inp.value.trim() });
      });
    });
  }

  function renderDuplicatesTable() {
    const tbody = document.getElementById('duplicatesTableBody');
    const items = state.invoices.filter((i) =>
      ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate', 'replacement', 'adjustment'].includes(
        i.statusCode
      )
    );
    if (items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">Chưa ghi nhận hóa đơn trùng, thay thế hoặc điều chỉnh.</td></tr>';
      return;
    }
    tbody.innerHTML = items
      .map((inv) => {
        const f = inv.fields || {};
        return `
          <tr>
            <td><code>${escapeHtml(f.mstNcc || '-')}</code></td>
            <td>${escapeHtml(f.tenNcc || '-')}</td>
            <td>${escapeHtml(f.kyHieu || '')} / ${escapeHtml(f.soHoaDon || '-')}</td>
            <td>${escapeHtml(f.ngayHoaDon || '-')}</td>
            <td>${statusBadge(inv.statusCode, inv.statusLabel)}</td>
            <td class="muted">${escapeHtml(inv.duplicateReason || '')}</td>
          </tr>`;
      })
      .join('');
  }

  // --- Verification & Control Screen ---
  function renderReviewScreen() {
    const invBody = document.getElementById('reviewInvoicesBody');
    const needReview = state.invoices.filter(
      (i) =>
        i.needsOcr ||
        i.statusCode === 'insufficient_data' ||
        i.saveError ||
        i.verificationStatus === 'pending_confirm' ||
        i.verificationStatus === 'manual_warning'
    );
    if (needReview.length === 0) {
      invBody.innerHTML = '<tr><td colspan="4" class="muted">Tất cả hóa đơn đã được xác nhận hợp lệ.</td></tr>';
    } else {
      invBody.innerHTML = needReview
        .map((inv) => {
          const f = inv.fields || {};
          const srcEmail = state.emails.find((e) => e.emailKey === inv.emailKey);
          const reasons = []
            .concat(inv.verificationReasons || [])
            .concat(inv.ocrNote ? [inv.ocrNote] : [])
            .concat(inv.saveError ? [inv.saveError] : [])
            .filter(Boolean);
          const uniqueReasons = Array.from(new Set(reasons));
          return `
            <tr>
              <td>
                <strong>${escapeHtml(inv.originalFileName || inv.savedFileName || 'Hóa đơn')}</strong>
                ${srcEmail ? `<div class="muted">Email: ${escapeHtml(srcEmail.senderName)}<br>${escapeHtml(srcEmail.subject)}</div>` : ''}
              </td>
              <td>
                <strong>${escapeHtml(f.tenNcc || 'Chưa rõ NCC')}</strong><br>
                MST: <code>${escapeHtml(f.mstNcc || '-')}</code> • Số HĐ: <strong>${escapeHtml(f.soHoaDon || '-')}</strong><br>
                Ngày: ${escapeHtml(f.ngayHoaDon || '-')} • Tổng: <strong>${formatMoney(f.tongThanhToan || 0)}</strong>
              </td>
              <td>
                ${verificationBadge(inv.verificationStatus || 'manual_warning', inv.verificationLabel || 'Cần kiểm tra')}
                <div class="muted" style="margin-top:4px;">${uniqueReasons.map((r) => `• ${escapeHtml(r)}`).join('<br>')}</div>
              </td>
              <td class="row-actions">
                <button class="btn btn-primary btn-sm btn-fix-review" data-id="${inv.id}">Xem trước &amp; Xác nhận</button>
                ${srcEmail ? `<button class="btn btn-secondary btn-sm btn-rev-trace" data-email-key="${escapeHtml(srcEmail.emailKey)}">Kiểm tra email gốc</button>` : ''}
              </td>
            </tr>`;
        })
        .join('');
      invBody.querySelectorAll('.btn-fix-review').forEach((b) => {
        b.addEventListener('click', () => openExistingInvoiceModal(Number(b.dataset.id)));
      });
      invBody.querySelectorAll('.btn-rev-trace').forEach((b) => {
        b.addEventListener('click', () => {
          state.outlookUi.selectedEmailKey = b.dataset.emailKey;
          switchScreen('outlook');
          renderOutlookIntegrated();
        });
      });
    }

    const linkBody = document.getElementById('reviewLinksBody');
    const portalRows = [];
    state.emails.forEach((em) => {
      const links = (em.detection && em.detection.classifiedLinks) || [];
      links
        .filter((l) => l.needsManualAction || l.category === 'direct_file_link')
        .forEach((l) => portalRows.push({ email: em, link: l }));
    });
    if (portalRows.length === 0) {
      linkBody.innerHTML = '<tr><td colspan="4" class="muted">Không có đường dẫn cổng nhà cung cấp cần tải thủ công.</td></tr>';
    } else {
      linkBody.innerHTML = portalRows
        .map(({ email, link }) => {
          const codes = (email.detection && email.detection.lookupCodes) || [];
          const codeHtml = codes.length
            ? `<div style="margin-top:4px;">Mã tra cứu/CQT: <code>${escapeHtml(codes[0])}</code> <button class="btn btn-secondary btn-sm btn-copy-code" data-code="${escapeHtml(codes[0])}">Copy mã</button></div>`
            : '';
          const actionBtn =
            link.category === 'direct_file_link'
              ? `<button class="btn btn-primary btn-sm btn-direct-dl" data-url="${escapeHtml(link.url)}" data-email-key="${escapeHtml(email.emailKey)}">Tải tự động</button>`
              : `<a class="btn btn-secondary btn-sm btn-open-portal" data-code="${escapeHtml(codes[0] || '')}" data-domain="${escapeHtml(link.domain)}" href="${escapeHtml(link.url)}" target="_blank" rel="noopener">Mở link tải</a>`;
          return `
            <tr>
              <td>${escapeHtml(email.subject)}</td>
              <td><code>${escapeHtml(link.domain)}</code>${codeHtml}</td>
              <td class="muted">${escapeHtml(link.note)}</td>
              <td class="row-actions">${actionBtn}</td>
            </tr>`;
        })
        .join('');

      linkBody.querySelectorAll('.btn-open-portal').forEach((a) => {
        a.addEventListener('click', () => {
          if (a.dataset.code && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            chrome.storage.local.set({
              pinPendingPortalLookup: {
                code: a.dataset.code,
                domain: a.dataset.domain,
                timestamp: Date.now()
              }
            });
          }
        });
      });

      linkBody.querySelectorAll('.btn-copy-code').forEach((btn) => {
        btn.addEventListener('click', () => {
          navigator.clipboard.writeText(btn.dataset.code || '');
          btn.textContent = 'Đã copy!';
          setTimeout(() => { btn.textContent = 'Copy mã'; }, 1500);
        });
      });

      linkBody.querySelectorAll('.btn-direct-dl').forEach((btn) => {
        btn.addEventListener('click', () => {
          const url = btn.dataset.url;
          const fileName = (url.split('/').pop() || 'hoadon.pdf').split('?')[0];
          chrome.runtime.sendMessage({ type: 'DOWNLOAD_DIRECT_URL', url }, async (resp) => {
        if (chrome.runtime.lastError) return;
            if (!resp || !resp.ok) {
              alert(`Không thể tải trực tiếp (${(resp && resp.error) || 'lỗi mạng'}). Hãy bấm mở link thủ công.`);
              return;
            }
            const buf = base64ToArrayBuffer(resp.base64);
            await autoProcessAndSaveBuffer(buf, fileName, btn.dataset.emailKey);
          });
        });
      });
    }
  }

  // --- Reconciliation & Report Screen ---
  function renderReconcileScreen() {
    const grid = document.getElementById('reconcileSummaryGrid');
    const tbody = document.getElementById('reconcileDetailBody');
    if (!grid || !tbody) return;

    const candEmails = state.emails.filter((e) => e.detection && e.detection.isInvoiceCandidate);
    const savedInvs = state.invoices.filter((i) => i.fileSaved);
    const missingEmails = getMissingEmailInvoices(state.emails, state.invoices);
    const dupInvs = state.invoices.filter((i) =>
      ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate'].includes(i.statusCode)
    );
    const errorInvs = state.invoices.filter((i) => i.saveError);
    const reviewInvs = state.invoices.filter(
      (i) => i.needsOcr || i.verificationStatus === 'pending_confirm' || i.verificationStatus === 'manual_warning'
    );

    const cards = [
      { key: 'all', label: 'Email đã quét', val: state.emails.length },
      { key: 'all', label: 'Email có hóa đơn', val: candEmails.length },
      { key: 'all', label: 'Hóa đơn nhận diện', val: state.invoices.length },
      { key: 'saved', label: 'Tải & lưu thành công', val: savedInvs.length },
      { key: 'missing', label: 'Hóa đơn thiếu / Chưa tải', val: missingEmails.length },
      { key: 'duplicates', label: 'Hóa đơn trùng', val: dupInvs.length },
      { key: 'errors', label: 'Hóa đơn lỗi lưu/tải', val: errorInvs.length },
      { key: 'review', label: 'Chờ xác nhận', val: reviewInvs.length }
    ];

    grid.innerHTML = cards
      .map(
        (c) =>
          `<div class="kpi-card clickable" data-rec-card="${c.key}">
            <div class="kpi-label">${c.label}</div>
            <div class="kpi-value">${c.val}</div>
          </div>`
      )
      .join('');

    grid.querySelectorAll('[data-rec-card]').forEach((card) => {
      card.addEventListener('click', () => {
        state.reconcileFilter = card.dataset.recCard;
        renderReconcileScreen();
      });
    });

    const rows = [];
    if (state.reconcileFilter === 'all' || state.reconcileFilter === 'missing') {
      missingEmails.forEach((em) => {
        rows.push({
          typeBadge: '<span class="badge badge-warning">Thiếu hóa đơn / Chưa tải</span>',
          invText: `${(em.attachments || []).map((a) => a.name).join(', ') || 'Link cổng ngoài'} (Dự kiến ${(em.detection && em.detection.expectedInvoiceCount) || 1} HĐ)`,
          email: em,
          statusText: 'Chưa có tệp lưu trên thư mục máy',
          invId: null
        });
      });
    }

    const filterInvs = state.invoices.filter((inv) => {
      if (state.reconcileFilter === 'missing') return false;
      if (state.reconcileFilter === 'saved') return inv.fileSaved;
      if (state.reconcileFilter === 'duplicates') {
        return ['duplicate_key_match', 'exact_file_duplicate', 'suspected_duplicate'].includes(inv.statusCode);
      }
      if (state.reconcileFilter === 'errors') return Boolean(inv.saveError);
      if (state.reconcileFilter === 'review') {
        return inv.needsOcr || inv.verificationStatus === 'pending_confirm' || inv.verificationStatus === 'manual_warning';
      }
      return true;
    });

    filterInvs.forEach((inv) => {
      const f = inv.fields || {};
      const srcEmail = state.emails.find((e) => e.emailKey === inv.emailKey) || null;
      rows.push({
        typeBadge: statusBadge(inv.statusCode, inv.statusLabel),
        invText: `${f.tenNcc || 'Chưa rõ NCC'} — Số HĐ: ${f.soHoaDon || '-'} (${formatMoney(f.tongThanhToan)})`,
        email: srcEmail,
        statusText: inv.fileSaved
          ? `Đã lưu: ${(inv.savedSegments || []).join('/')}/${inv.savedFileName}`
          : `Lỗi/Chưa lưu: ${inv.saveError || 'Chưa ghi đĩa'}`,
        invId: inv.id
      });
    });

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">Không có bản ghi nào khớp mục đối soát đang chọn.</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map(
        (r) => `
        <tr>
          <td>${r.typeBadge}</td>
          <td>${escapeHtml(r.invText)}</td>
          <td>${r.email ? `<strong>${escapeHtml(r.email.senderName)}</strong><br><span class="muted">${escapeHtml(r.email.subject)}</span>` : '<span class="muted">Nạp thủ công từ máy</span>'}</td>
          <td class="muted">${escapeHtml(r.statusText)}</td>
          <td class="row-actions">
            ${r.email ? `<button class="btn btn-secondary btn-sm btn-rec-open-mail" data-email-key="${escapeHtml(r.email.emailKey)}">Kiểm tra email gốc</button>` : ''}
            ${r.invId ? `<button class="btn btn-secondary btn-sm btn-rec-open-inv" data-id="${r.invId}">Chi tiết HĐ</button>` : ''}
          </td>
        </tr>`
      )
      .join('');

    tbody.querySelectorAll('.btn-rec-open-mail').forEach((b) => {
      b.addEventListener('click', () => {
        state.outlookUi.selectedEmailKey = b.dataset.emailKey;
        switchScreen('outlook');
        renderOutlookIntegrated();
      });
    });
    tbody.querySelectorAll('.btn-rec-open-inv').forEach((b) => {
      b.addEventListener('click', () => openExistingInvoiceModal(Number(b.dataset.id)));
    });
  }

  function renderHistoryTable() {
    const recPreview = document.getElementById('reconcileHistoryPreview');
    if (recPreview) {
      recPreview.innerHTML = state.history.length === 0
        ? '<div class="muted">Chưa có lịch sử xử lý.</div>'
        : `<table><thead><tr><th>Thời gian</th><th>Hành động</th><th>Trạng thái</th><th>Chi tiết</th></tr></thead><tbody>${state.history.slice(0, 30).map((h) => `<tr><td>${formatDateTime(h.timestamp)}</td><td><strong>${escapeHtml(h.action)}</strong></td><td>${h.status === 'error' ? '<span class="badge badge-danger">Lỗi</span>' : '<span class="badge badge-success">Thành công</span>'}</td><td>${escapeHtml(h.detail)}</td></tr>`).join('')}</tbody></table>`;
    }
    const tbody = document.getElementById('historyTableBody');
    if (state.history.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="muted">Chưa có lịch sử xử lý.</td></tr>';
      return;
    }
    tbody.innerHTML = state.history
      .slice(0, 120)
      .map(
        (h) => `
        <tr>
          <td>${formatDateTime(h.timestamp)}</td>
          <td><strong>${escapeHtml(h.action)}</strong></td>
          <td>${h.status === 'error' ? '<span class="badge badge-danger">Lỗi</span>' : '<span class="badge badge-success">Thành công</span>'}</td>
          <td>${escapeHtml(h.detail)}</td>
        </tr>`
      )
      .join('');
  }

  // --- Outlook Scanning & Sample Loader ---
  function syncOutlookFolders(silent = false) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve([]);
        return;
      }
      chrome.runtime.sendMessage({ type: 'GET_OUTLOOK_FOLDERS' }, async (resp) => {
      if (chrome.runtime.lastError) return;
        if (!resp || !resp.ok) {
          if (!silent) {
            showScanFeedback('warning', (resp && resp.error) || 'Không đồng bộ được cây thư mục từ tab Outlook Web.');
          }
          resolve(state.outlookFolders);
          return;
        }
        state.outlookFolders = resp.folders || [];
        await window.PinDatabase.setSetting('outlookFolders', state.outlookFolders);
        const sel = document.getElementById('scanFolderSelect');
        if (sel) {
          sel.innerHTML = '<option value="">Thư mục đang mở trên Outlook</option>';
          state.outlookFolders.forEach((f) => {
            const opt = document.createElement('option');
            opt.value = f.name;
            opt.textContent = f.name;
            sel.appendChild(opt);
          });
        }
        if (!silent) {
          showScanFeedback('success', `Đã đồng bộ ${state.outlookFolders.length} thư mục từ Outlook Web.`);
        }
        renderOutlookIntegrated();
        resolve(state.outlookFolders);
      });
    });
  }

  async function checkAndFlagCancelledInvoices(email) {
    if (!email || !email.detection || !email.detection.isCancellationNotice) return;
    const nums = email.detection.cancelledInvoiceNumbers || [];
    if (nums.length === 0) return;
    let flagged = 0;
    for (const inv of state.invoices) {
      const soHd = inv.fields && inv.fields.soHoaDon;
      if (soHd && nums.includes(soHd) && !inv.cancelledWarning) {
        await window.PinDatabase.updateInvoice({
          ...inv,
          cancelledWarning: `Có email thông báo hủy HĐ số ${soHd} (${email.subject})`
        });
        flagged += 1;
      }
    }
    if (flagged > 0) {
      await window.PinDatabase.addHistory({
        action: 'CANCELLATION_NOTICE',
        status: 'error',
        detail: `Phát hiện email thông báo hủy hóa đơn (${nums.join(', ')}) — đã gắn cảnh báo lên ${flagged} hóa đơn.`
      });
    }
  }

  async function runOutlookDomDiagnosis(silentIfOk = false) {
    const box = document.getElementById('wfDiagnoseBox');
    if (box && !silentIfOk) {
      box.style.display = 'block';
      box.className = 'alert alert-info';
      box.textContent = 'Đang kiểm tra cấu trúc giao diện & định vị vùng bấm an toàn trên tab Outlook Web...';
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'DIAGNOSE_OUTLOOK_DOM' }, (resp) => {
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          const errMsg = (resp && resp.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'Hãy mở tab Outlook Web rồi thử lại.';
          if (box) {
            box.style.display = 'block';
            box.className = 'alert alert-warning';
            box.innerHTML = `<strong>Chưa định vị được tab Outlook:</strong> ${escapeHtml(errMsg)}`;
          }
          resolve({ ok: false, error: errMsg });
          return;
        }
        const safeCount = (resp.sampleRows || []).filter((r) => r.safeClickPoint && r.safeClickPoint.safe).length;
        const activeHtml = resp.activeEmail
          ? `<div><strong>Email đang mở:</strong> ${escapeHtml(resp.activeEmail.subject)} | NCC/Gửi: ${escapeHtml(resp.activeEmail.senderName)} (${escapeHtml(resp.activeEmail.senderEmail)}) | Đính kèm: <strong>${resp.activeEmail.attachmentCount}</strong> ${resp.activeEmail.attachments.length ? `(<code>${escapeHtml(resp.activeEmail.attachments.join(', '))}</code>)` : ''} | Link: ${resp.activeEmail.linkCount}</div>`
          : '<div class="muted">Chưa có email nào đang mở trong ngăn đọc Outlook.</div>';
        if (box) {
          box.style.display = 'block';
          box.className = 'alert alert-success';
          box.innerHTML = `
            <div><strong>Đã tự động định vị cấu trúc Outlook Web</strong> (tô sáng viền xanh/lục trên tab Outlook trong 3.5 giây):</div>
            <div style="margin-top:4px;">• Thư mục: <strong>${escapeHtml(resp.activeFolder)}</strong> • Dòng hiển thị: <strong>${resp.visibleRowCount}</strong> • Vùng cuộn: <strong>${resp.hasScrollBox ? `${resp.clientHeight}px / ${resp.scrollHeight}px` : 'Không thấy'}</strong> • Ngăn đọc: <strong>${resp.hasReadingPane ? 'Có' : 'Chưa thấy'}</strong> • Điểm bấm an toàn: <strong>${safeCount}/${(resp.sampleRows || []).length}</strong></div>
            ${activeHtml}
          `;
        }
        resolve(resp);
      });
    });
  }

  async function batchScanOutlook(resumeFromCheckpoint = false, overrideFolderName = '', includeAllInDateRange = false, overrideAutoDownload = null) {
    if (window.location.protocol === 'file:' || typeof chrome === 'undefined' || !chrome.runtime) {
      showScanFeedback('danger', 'Bạn đang mở Dashboard từ tệp file://. Vui lòng mở Dashboard qua biểu tượng PIN Invoice trên thanh công cụ Chrome.');
      return;
    }
    const fromDate = document.getElementById('scanDateFrom').value;
    const toDate = document.getElementById('scanDateTo').value;
    const folderName = overrideFolderName || (document.getElementById('scanFolderSelect') ? document.getElementById('scanFolderSelect').value : '');
    const diag = await runOutlookDomDiagnosis(true);
    if (!diag || !diag.ok) {
      showScanFeedback('danger', (diag && diag.error) || 'Không tìm thấy tab Outlook Web sẵn sàng để quét.');
      return { ok: false };
    }
    await scanAutoFolderForExistingFiles(false);
    const autoDl = overrideAutoDownload !== null ? Boolean(overrideAutoDownload) : false;
    const skipDone = (!autoDl || includeAllInDateRange) ? false : Boolean(state.outlookUi.skipDownloaded);
    const doneEmails = skipDone
      ? state.emails.filter((em) => emailHasSavedPdf(em))
      : [];
    const scanMode = (document.getElementById('wfScanMode') && document.getElementById('wfScanMode').value) || 'thorough';
    const folderPaths = (!overrideFolderName && Array.isArray(state.selectedFolderPaths) && state.selectedFolderPaths.length > 0)
      ? state.selectedFolderPaths
      : null;
    const options = {
      maxCount: 1500,
      autoDownload: autoDl,
      scanMode,
      folderPaths,
      fromDate,
      toDate,
      skipConvIds: autoDl ? doneEmails.map((e) => e.convId).filter(Boolean) : [],
      allowedExts: autoDl ? getSelectedAllowedExts() : [],
      skipFileNames: autoDl ? (state.autoDlFolderFiles || []) : [],
      skipSubjects: autoDl ? doneEmails.map((e) => e.subject).filter(Boolean) : [],
      folderName: resumeFromCheckpoint && state.scanCheckpoint ? state.scanCheckpoint.folderName : folderName,
      resumeFromCheckpoint,
      resumeProcessedIds: resumeFromCheckpoint && state.scanCheckpoint ? state.scanCheckpoint.processedRowIds : []
    };

    showScanFeedback(
      'info',
      resumeFromCheckpoint
        ? 'Đang tiếp tục quét từ Checkpoint đã lưu trên Outlook...'
        : 'Đang tự động quét phân trang & cuộn danh sách email trên Outlook (có lưu Checkpoint tự động)...'
    );

    setWorkflowProgress(true, 'Đang quét email trên Outlook Web...', 1, 3);
    return new Promise((resolveScan) => {
    chrome.runtime.sendMessage({ type: 'BATCH_SCAN_OUTLOOK_TAB', options }, async (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        setWorkflowProgress(false);
        showScanFeedback('danger', (resp && resp.error) || 'Không thể quét hàng loạt tab Outlook.');
        await refreshScanCheckpoint();
        resolveScan({ ok: false });
        return;
      }

      let added = 0;
      let matchedCount = 0;
      const seenBatch = new Set();
      const freshKeys = new Set();
      for (const em of resp.emails || []) {
        const recDay = toLocalYmd(em.receivedAt);
        if ((fromDate || toDate) && !recDay) continue;
        if (fromDate && recDay < fromDate) continue;
        if (toDate && recDay > toDate) continue;
        const sig = `${(em.emailKey || '').trim()}|${(em.convId || '').trim()}|${(em.subject || '').trim().toLowerCase()}|${recDay}`;
        if (seenBatch.has(sig)) continue;
        seenBatch.add(sig);
        freshKeys.add(em.emailKey);
        matchedCount += 1;
        const r = await window.PinDatabase.upsertEmail(em);
        if (r.isNew) added += 1;
        await checkAndFlagCancelledInvoices(em);
      }
      // Clean stale/duplicate email records in the same folder & date range after a full fresh scan
      if (!resumeFromCheckpoint && includeAllInDateRange && freshKeys.size > 0 && window.PinDatabase.deleteEmail) {
        const scannedSet = new Set(
          Array.isArray(resp.scannedFolders) && resp.scannedFolders.length
            ? resp.scannedFolders.map((s) => String(s).toLowerCase())
            : [(resp.folderName || folderName || '').toLowerCase()].filter(Boolean)
        );
        for (const oldEm of state.emails) {
          if (freshKeys.has(oldEm.emailKey)) continue;
          const oldDay = toLocalYmd(oldEm.receivedAt);
          if (fromDate && (!oldDay || oldDay < fromDate)) continue;
          if (toDate && (!oldDay || oldDay > toDate)) continue;
          if (scannedSet.size > 0 && !scannedSet.has((oldEm.folderName || '').toLowerCase())) continue;
          await window.PinDatabase.deleteEmail(oldEm.emailKey);
        }
      }

      const folderScopeNote = Array.isArray(resp.scannedFolders) && resp.scannedFolders.length > 1
        ? `"${resp.folderName || 'Outlook'}" (${resp.scannedFolders.length} thư mục con)`
        : `"${resp.folderName || 'Outlook'}"`;
      await window.PinDatabase.addHistory({
        action: 'BATCH_SCAN_OUTLOOK',
        status: 'success',
        detail: `Quét ${folderScopeNote}: ${resp.scannedCount} email; khớp lọc ngày: ${matchedCount} (${added} mới).`
      });
      const skipNote = resp.skippedDownloaded ? `; đã bỏ qua ${resp.skippedDownloaded} thư đã tải PDF` : '';
      let diagNote = '';
      if (resp.scannedCount === 0 && (resp.clickedCount > 0 || resp.preClickSkippedNewer > 0 || resp.preClickSkippedOlder > 0)) {
        const dateList = Array.isArray(resp.sampleSeenDates) && resp.sampleSeenDates.length ? resp.sampleSeenDates.join(', ') : 'không rõ';
        diagNote = ` — Đã duyệt qua ${resp.preClickSkippedNewer || 0} thư mới hơn, ${resp.preClickSkippedOlder || 0} thư cũ hơn, mở ${resp.clickedCount || 0} thư ngoài khung (${fromDate} → ${toDate}; ngày đọc được: ${dateList}).`;
      }
      showScanFeedback(
        resp.scannedCount === 0 && resp.clickedCount > 0 ? 'warning' : 'success',
        `Đã quét ${resp.scannedCount} email trên ${folderScopeNote} (${matchedCount} khớp lọc, ${added} mới${skipNote})${diagNote}.`
      );
      setWorkflowProgress(false);
      await refreshScanCheckpoint();
      await loadAllData();
      try {
        chrome.runtime.sendMessage({ type: 'RELEASE_EMAIL_SNAPSHOT', clearAll: true }, () => { void chrome.runtime.lastError; });
      } catch (_) {}
      resolveScan({ ok: true, scannedCount: resp.scannedCount, matchedCount });
    });
    });
  }

  async function scanLiveOutlook() {
    if (window.location.protocol === 'file:' || typeof chrome === 'undefined' || !chrome.runtime) {
      showScanFeedback('danger', 'Bạn đang mở Dashboard từ tệp file://. Vui lòng mở Dashboard qua biểu tượng PIN Invoice trên thanh công cụ Chrome.');
      return;
    }
    showScanFeedback('info', 'Đang kết nối tới tab Outlook Web...');
    chrome.runtime.sendMessage({ type: 'SCAN_OUTLOOK_TAB', autoDownload: Boolean(state.autoDownloadOnScan) }, async (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        showScanFeedback('danger', (resp && resp.error) || 'Không tìm thấy tab Outlook đang mở.');
        return;
      }
      if (!resp.activeEmailResult || !resp.activeEmailResult.ok) {
        const visible = Array.isArray(resp.visibleList) ? resp.visibleList : [];
        if (visible.length > 0) {
          let added = 0;
          for (const row of visible) {
            const candidate = window.PinInvoiceDetector.classifyEmail({
              emailKey: row.emailKey,
              convId: row.convId || '',
              isUnread: Boolean(row.isUnread),
              hasAttachment: Boolean(row.hasAttachmentHint),
              senderName: row.senderEmail ? row.senderEmail.split('@')[0] : 'Outlook Inbox',
              senderEmail: row.senderEmail || '',
              subject: row.summaryText || '(Email trong danh sách)',
              receivedDateText: '',
              receivedAt: new Date().toISOString(),
              bodyText: row.summaryText || '',
              attachments: [],
              links: [],
              scannedAt: new Date().toISOString()
            });
            const r = await window.PinDatabase.upsertEmail(candidate);
            if (r.isNew) added += 1;
          }
          await window.PinDatabase.addHistory({
            action: 'SCAN_OUTLOOK_LIST',
            status: 'success',
            detail: `Quét ${visible.length} dòng email hiển thị trong danh sách (${added} mới).`
          });
          showScanFeedback(
            'warning',
            `Đã quét ${visible.length} email đang hiển thị trong danh sách hộp thư (${added} mới). Hãy dùng "Quét hàng loạt" để đọc chi tiết tệp đính kèm.`
          );
          switchScreen('scan');
          await loadAllData();
          return;
        }
        showScanFeedback(
          'warning',
          (resp.activeEmailResult && resp.activeEmailResult.error) || 'Chưa có email đang mở trong ngăn đọc.'
        );
        return;
      }
      const email = resp.activeEmailResult.email;
      const upsertRes = await window.PinDatabase.upsertEmail(email);
      await checkAndFlagCancelledInvoices(email);
      await window.PinDatabase.addHistory({
        action: 'SCAN_OUTLOOK',
        status: 'success',
        emailKey: email.emailKey,
        detail: `${upsertRes.isNew ? 'Phát hiện mới' : 'Quét lại (không tạo trùng)'}: ${email.subject}`
      });
      showScanFeedback(
        'success',
        upsertRes.isNew
          ? `Đã quét email mới: "${email.subject}"`
          : `Email "${email.subject}" đã tồn tại — đã cập nhật mà không tạo bản ghi trùng.`
      );
      switchScreen('scan');
      await loadAllData();
    });
  }

  async function loadSampleEmails() {
    try {
      const url = chrome.runtime.getURL('sample-data/sample-outlook-emails.json');
      const resp = await fetch(url);
      const samples = await resp.json();
      let added = 0;
      for (const raw of samples) {
        const classified = window.PinInvoiceDetector.classifyEmail({
          folderName: 'Inbox',
          isUnread: false,
          hasAttachment: Array.isArray(raw.attachments) && raw.attachments.length > 0,
          ...raw
        });
        const res = await window.PinDatabase.upsertEmail(classified);
        if (res.isNew) added += 1;
      }
      await window.PinDatabase.addHistory({
        action: 'LOAD_SAMPLE_DATASET',
        status: 'success',
        detail: `Nạp bộ dữ liệu mẫu: ${samples.length} email (${added} email mới).`
      });
      showScanFeedback(
        'success',
        `Đã nạp ${samples.length} email mẫu kiểm thử (${added} mới). Hãy bấm "Xử lý XML/PDF" ở từng dòng để kiểm tra nhận diện, đối chiếu và lưu thư mục.`
      );
      switchScreen('scan');
      await loadAllData();
    } catch (err) {
      showScanFeedback('danger', `Lỗi nạp dữ liệu mẫu: ${err.message}`);
    }
  }

  // --- File Parsing & Verification Modal ---
  async function ingestArrayBuffer(arrayBuffer, fileName, emailKey = '', receivedAt = new Date().toISOString()) {
    const lower = fileName.toLowerCase();
    const sha256 = await window.PinInvoiceParser.computeSha256(arrayBuffer);

    if (lower.endsWith('.zip')) {
      const entries = await window.PinInvoiceParser.extractZipEntries(arrayBuffer);
      const supported = entries.filter(
        (e) => e.contentBytes && /\.(xml|pdf)$/i.test(e.fileName)
      );
      if (supported.length === 0) {
        alert(`Tệp ZIP "${fileName}" không chứa tệp XML hoặc PDF hợp lệ.`);
        return;
      }
      for (const entry of supported) {
        await ingestArrayBuffer(entry.contentBytes.buffer, entry.fileName, emailKey, receivedAt);
      }
      return;
    }

    let parsed;
    let ext = 'pdf';
    if (lower.endsWith('.xml')) {
      ext = 'xml';
      const xmlText = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer));
      parsed = window.PinInvoiceParser.parseXmlInvoice(xmlText);
    } else if (lower.endsWith('.pdf')) {
      ext = 'pdf';
      parsed = await window.PinInvoiceParser.parsePdfInvoice(arrayBuffer);
      if (parsed && parsed.needsOcr && state.companyProfile && state.companyProfile.geminiApiKey && window.PinOcrBridge && window.PinOcrBridge.recognizeWithGemini) {
        const gem = await window.PinOcrBridge.recognizeWithGemini(arrayBuffer, 'application/pdf', state.companyProfile.geminiApiKey, state.companyProfile.geminiModel);
        if (gem && gem.ok && gem.fields) {
          parsed.fields = { ...parsed.fields, ...gem.fields };
          parsed.needsOcr = Boolean(gem.needsReview);
          parsed.ocrNote = gem.needsReview && gem.uncertainFields && gem.uncertainFields.length
            ? `Gemini OCR cần kiểm tra lại: ${gem.uncertainFields.join(', ')}`
            : 'Đã trích xuất bằng Gemini OCR — vui lòng đối chiếu trước khi lưu.';
        }
      }
    } else if (/\.(png|jpe?g|webp)$/i.test(lower)) {
      ext = lower.split('.').pop();
      if (state.companyProfile && state.companyProfile.geminiApiKey && window.PinOcrBridge && window.PinOcrBridge.recognizeWithGemini) {
        const mime = lower.endsWith('.png') ? 'image/png' : (lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
        const gem = await window.PinOcrBridge.recognizeWithGemini(arrayBuffer, mime, state.companyProfile.geminiApiKey, state.companyProfile.geminiModel);
        if (gem && gem.ok) {
          parsed = {
            ok: true,
            needsOcr: Boolean(gem.needsReview),
            ocrNote: gem.needsReview ? 'Gemini OCR từ ảnh — cần kế toán xác nhận.' : 'Đã trích xuất ảnh bằng Gemini OCR.',
            fields: gem.fields
          };
        } else {
          parsed = { ok: false, error: (gem && gem.reason) || 'Không thể OCR ảnh bằng Gemini.' };
        }
      } else {
        alert(`Tệp ảnh "${fileName}" cần nhập Gemini API Key trong Cài đặt để tự động trích xuất.`);
        return;
      }
    } else {
      alert(`Định dạng tệp "${fileName}" chưa được hỗ trợ trích xuất tự động.`);
      return;
    }

    if (!parsed || !parsed.ok) {
      alert((parsed && parsed.error) || 'Không thể đọc nội dung tệp hóa đơn.');
      return;
    }

    state.customInvoiceDirHandle = null;
    document.getElementById('fldCustomDirLabel').textContent = 'Lưu theo thư mục gốc mặc định';

    state.pendingDraft = {
      arrayBuffer,
      ext,
      sha256,
      emailKey,
      receivedAt,
      originalFileName: fileName,
      needsOcr: Boolean(parsed.needsOcr),
      ocrNote: parsed.ocrNote || '',
      signatureInfo: parsed.signatureInfo || null,
      taxBreakdown: (parsed.fields && parsed.fields.taxBreakdown) || {},
      editingInvoiceId: null
    };

    openModalWithFields(parsed.fields, parsed.needsOcr ? parsed.ocrNote : '');
  }

  async function processExtensionSampleFile(samplePath, fileName, emailKey) {
    try {
      const url = chrome.runtime.getURL(samplePath);
      const resp = await fetch(url);
      const buf = await resp.arrayBuffer();
      await ingestArrayBuffer(buf, fileName, emailKey);
    } catch (err) {
      alert(`Không thể đọc tệp mẫu: ${err.message}`);
    }
  }

  function openExistingInvoiceModal(invoiceId) {
    const inv = state.invoices.find((i) => i.id === invoiceId);
    if (!inv) return;
    state.customInvoiceDirHandle = null;
    document.getElementById('fldCustomDirLabel').textContent = 'Lưu theo thư mục gốc mặc định';
    state.pendingDraft = {
      arrayBuffer: null,
      ext: inv.ext || 'xml',
      sha256: inv.sha256 || '',
      emailKey: inv.emailKey || '',
      receivedAt: inv.receivedAt,
      originalFileName: inv.originalFileName || inv.savedFileName,
      needsOcr: Boolean(inv.needsOcr),
      ocrNote: inv.ocrNote || '',
      signatureInfo: inv.signatureInfo || null,
      taxBreakdown: (inv.fields && inv.fields.taxBreakdown) || {},
      editingInvoiceId: inv.id
    };
    const warning = inv.ocrNote || (inv.verificationReasons && inv.verificationReasons.join('; ')) || '';
    openModalWithFields(inv.fields || {}, warning);
    if (inv.fileSaved && inv.ext === 'pdf' && state.rootDirHandle) {
      window.PinFileStorage.readSavedFile(state.rootDirHandle, inv.savedSegments, inv.savedFileName)
        .then((file) => {
          const wrap = document.getElementById('modalPdfPreviewWrap');
          const frame = document.getElementById('modalPdfPreviewFrame');
          frame.src = URL.createObjectURL(file);
          wrap.style.display = 'block';
        })
        .catch(() => {});
    }
  }

  function readFieldsFromModal() {
    return {
      mstNcc: document.getElementById('fldMst').value.trim(),
      tenNcc: document.getElementById('fldTen').value.trim(),
      kyHieu: document.getElementById('fldKyHieu').value.trim().toUpperCase(),
      soHoaDon: document.getElementById('fldSoHd').value.trim(),
      ngayHoaDon: document.getElementById('fldNgayHd').value,
      loaiHoaDon: document.getElementById('fldLoai').value,
      tienTruocThue: Number(document.getElementById('fldTienTruocThue').value) || 0,
      tienThue: Number(document.getElementById('fldTienThue').value) || 0,
      tongThanhToan: Number(document.getElementById('fldTongThanhToan').value) || 0
    };
  }

  function updateModalDuplicatePreview() {
    if (!state.pendingDraft) return;
    const fields = readFieldsFromModal();
    const others = state.pendingDraft.editingInvoiceId
      ? state.invoices.filter((i) => i.id !== state.pendingDraft.editingInvoiceId)
      : state.invoices;
    const dup = window.PinDuplicateChecker.classifyDuplicate(
      { fields, sha256: state.pendingDraft.sha256 },
      others
    );
    const box = document.getElementById('modalDuplicatePreview');
    box.className =
      dup.statusCode === 'new'
        ? 'alert alert-success'
        : dup.statusCode === 'replacement' || dup.statusCode === 'adjustment'
        ? 'alert alert-info'
        : 'alert alert-warning';
    box.textContent = `Kết quả kiểm tra trùng: ${dup.statusLabel} — ${dup.reason}`;
  }

  function openModalWithFields(fields, warningMsg = '') {
    document.getElementById('fldMst').value = fields.mstNcc || '';
    document.getElementById('fldTen').value = fields.tenNcc || '';
    document.getElementById('fldKyHieu').value = fields.kyHieu || '';
    document.getElementById('fldSoHd').value = fields.soHoaDon || '';
    document.getElementById('fldNgayHd').value = fields.ngayHoaDon || '';
    document.getElementById('fldLoai').value = fields.loaiHoaDon || 'Gốc';
    document.getElementById('fldTienTruocThue').value = fields.tienTruocThue || 0;
    document.getElementById('fldTienThue').value = fields.tienThue || 0;
    document.getElementById('fldTongThanhToan').value = fields.tongThanhToan || 0;

    const pdfWrap = document.getElementById('modalPdfPreviewWrap');
    if (pdfWrap) pdfWrap.style.display = 'none';
    const modalAlert = document.getElementById('modalAlert');
    if (warningMsg) {
      modalAlert.className = 'alert alert-warning';
      modalAlert.textContent = warningMsg;
      modalAlert.style.display = 'block';
    } else {
      modalAlert.style.display = 'none';
    }

    updateModalDuplicatePreview();
    document.getElementById('invoiceModal').classList.add('open');
  }

  async function confirmSaveInvoice() {
    if (!state.pendingDraft) return;
    const fields = readFieldsFromModal();
    const others = state.pendingDraft.editingInvoiceId
      ? state.invoices.filter((i) => i.id !== state.pendingDraft.editingInvoiceId)
      : state.invoices;
    const dup = window.PinDuplicateChecker.classifyDuplicate(
      { fields, sha256: state.pendingDraft.sha256 },
      others
    );

    const targetDirHandle = state.customInvoiceDirHandle || state.rootDirHandle;
    const targetPermGranted = state.customInvoiceDirHandle ? true : state.folderPerm.granted;

    let fileSaved = false;
    let savedSegments = null;
    let savedFileName = '';
    let saveError = '';

    if (state.pendingDraft.arrayBuffer) {
      if (!targetDirHandle || !targetPermGranted) {
        saveError = 'Chưa cấp quyền ghi thư mục lưu trữ.';
      } else {
        const writeRes = await window.PinFileStorage.saveInvoiceFile(
          targetDirHandle,
          fields,
          state.pendingDraft.arrayBuffer,
          state.pendingDraft.ext,
          state.namingConfig.fileTemplate
        );
        if (writeRes.ok) {
          fileSaved = true;
          savedSegments = writeRes.segments;
          savedFileName = writeRes.fileName;
        } else {
          fileSaved = false;
          saveError = writeRes.error;
        }
      }
    }

    const srcEmail = state.emails.find((e) => e.emailKey === state.pendingDraft.emailKey) || null;
    if (document.getElementById('fldRememberMapping').checked && srcEmail && fields.mstNcc) {
      const mapKey = window.PinInvoiceMatcher.buildMappingKey(srcEmail);
      if (mapKey) {
        await window.PinDatabase.upsertMapping({
          mappingKey: mapKey,
          senderEmail: srcEmail.senderEmail || '',
          senderName: srcEmail.senderName || '',
          mstNcc: fields.mstNcc,
          tenNcc: fields.tenNcc
        });
      }
    }

    const existingInv = state.pendingDraft.editingInvoiceId
      ? state.invoices.find((i) => i.id === state.pendingDraft.editingInvoiceId)
      : null;

    const record = {
      emailKey: state.pendingDraft.emailKey,
      receivedAt: state.pendingDraft.receivedAt,
      originalFileName: state.pendingDraft.originalFileName,
      ext: state.pendingDraft.ext,
      sha256: state.pendingDraft.sha256,
      duplicateKey: dup.duplicateKey,
      statusCode: dup.statusCode,
      statusLabel: dup.statusLabel,
      duplicateReason: dup.reason,
      matchedInvoiceId: dup.matchedInvoiceId,
      needsOcr: state.pendingDraft.needsOcr && !dup.duplicateKey,
      ocrNote: dup.duplicateKey ? '' : state.pendingDraft.ocrNote,
      verificationStatus: dup.duplicateKey && !saveError ? 'confirmed_by_user' : 'manual_warning',
      verificationLabel: dup.duplicateKey && !saveError ? 'Đã xác nhận thủ công' : 'Cần kiểm tra thêm',
      verificationReasons: [],
      fields: {
        ...fields,
        taxBreakdown: (state.pendingDraft && state.pendingDraft.taxBreakdown) || {}
      },
      lateInfo: window.PinDuplicateChecker.checkLateInvoice(fields.ngayHoaDon, state.pendingDraft.receivedAt),
      fileSaved: existingInv ? (fileSaved || existingInv.fileSaved) : fileSaved,
      savedSegments: savedSegments || (existingInv ? existingInv.savedSegments : null),
      savedFileName: savedFileName || (existingInv ? existingInv.savedFileName : ''),
      saveError
    };

    if (existingInv) {
      await window.PinDatabase.updateInvoice({ ...existingInv, ...record, id: existingInv.id });
    } else {
      await window.PinDatabase.addInvoice(record);
      if (fields.mstNcc) {
        await window.PinDatabase.upsertVendor(fields.mstNcc, fields.tenNcc, fields.tongThanhToan, fields.ngayHoaDon);
      }
    }

    await window.PinDatabase.addHistory({
      action: 'SAVE_INVOICE',
      status: saveError ? 'error' : 'success',
      emailKey: state.pendingDraft.emailKey,
      detail: saveError
        ? `Xác nhận (${dup.statusLabel}) nhưng CHƯA ghi được tệp: ${saveError}`
        : `Đã xác nhận & lưu ${record.savedFileName || record.originalFileName} (${dup.statusLabel})`
    });

    document.getElementById('invoiceModal').classList.remove('open');
    state.pendingDraft = null;
    state.customInvoiceDirHandle = null;
    await loadAllData();

    if (saveError) {
      alert(`Lưu ý: Metadata đã ghi nhận, nhưng thao tác ghi tệp vào thư mục thất bại: ${saveError}`);
    }
  }

  async function openSavedInvoiceFile(invoiceId) {
    const inv = state.invoices.find((i) => i.id === invoiceId);
    if (!inv || !inv.fileSaved || !inv.savedSegments) return;
    try {
      const fileOrBlob = inv.savedInnerPath
        ? await window.PinFileStorage.readFileFromVendorZip(
            state.rootDirHandle,
            inv.savedSegments,
            inv.savedFileName,
            inv.savedInnerPath
          )
        : await window.PinFileStorage.readSavedFile(
            state.rootDirHandle,
            inv.savedSegments,
            inv.savedFileName
          );
      const url = URL.createObjectURL(fileOrBlob);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      alert(`Không thể mở tệp: ${err.message}`);
    }
  }

  // --- Export XLSX, CSV & Backup/Restore ---
  function exportInvoicesXlsx() {
    const rows = getFilteredInvoices();
    if (rows.length === 0) {
      alert('Không có dữ liệu hóa đơn để xuất Excel.');
      return;
    }
    const validRows = [];
    const warningRows = [];

    rows.forEach((inv) => {
      const f = inv.fields || {};
      const tb = f.taxBreakdown || {};
      const late = inv.lateInfo || window.PinDuplicateChecker.checkLateInvoice(f.ngayHoaDon, inv.receivedAt);
      const buyerCheck = window.PinDuplicateChecker.validateBuyerInfo(f, state.companyProfile);
      const warnParts = [];
      if (late && late.isLate) warnParts.push(late.warningText);
      if (!buyerCheck.valid) warnParts.push(...buyerCheck.warnings);
      const warnText = warnParts.join('; ') || 'Đúng hạn';

      const isWarningRow =
        (late && late.isLate) ||
        !buyerCheck.valid ||
        inv.needsOcr ||
        inv.statusCode === 'insufficient_data' ||
        Boolean(inv.saveError);

      const targetArr = isWarningRow ? warningRows : validRows;
      targetArr.push([
        targetArr.length + 1,
        f.tenNcc || '',
        f.mstNcc || '',
        f.kyHieu || '',
        f.soHoaDon || '',
        f.ngayHoaDon || '',
        tb.tienHang0 || 0,
        tb.tienHang5 || 0,
        tb.tienThue5 || 0,
        tb.tienHang8 || 0,
        tb.tienThue8 || 0,
        tb.tienHang10 || 0,
        tb.tienThue10 || 0,
        tb.tienKCT || 0,
        f.tienTruocThue || 0,
        f.tienThue || 0,
        f.tongThanhToan || 0,
        warnText,
        inv.statusLabel || inv.statusCode || '',
        inv.savedFileName || inv.saveError || ''
      ]);
    });

    const periodSel = document.getElementById('filterPeriod');
    const periodLabel = periodSel.options[periodSel.selectedIndex].text || 'Tất cả kỳ';
    const vendorMap = new Map(state.vendors.map((v) => [v.mst, v]));
    const accountingRows = rows.map((inv, idx) => {
      const f = inv.fields || {};
      const v = vendorMap.get(f.mstNcc) || {};
      return [
        idx + 1,
        f.ngayHoaDon || '',
        f.ngayHoaDon || '',
        f.soHoaDon || '',
        f.kyHieu || '',
        f.tenNcc || '',
        f.mstNcc || '',
        v.defaultDescription || `Mua hàng hóa/dịch vụ của ${f.tenNcc || ''}`,
        v.defaultAccount || '6427',
        '331',
        f.tienTruocThue || 0,
        f.tienThue || 0,
        f.tongThanhToan || 0,
        inv.statusLabel || inv.statusCode || ''
      ];
    });
    const xlsxBytes = window.PinXlsxExporter.buildWorkbookBytes(validRows, warningRows, periodLabel, accountingRows);
    const blob = new Blob([xlsxBytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PIN_BangKeHoaDon_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function syncAutoDownloadToggles() {
    const chkTop = document.getElementById('chkAutoDownloadOnScan');
    const chkCfg = document.getElementById('cfgAutoDownloadOnScan');
    if (chkTop) chkTop.checked = Boolean(state.autoDownloadOnScan);
    if (chkCfg) chkCfg.checked = Boolean(state.autoDownloadOnScan);
  }

  async function setAutoDownloadOnScan(enabled) {
    state.autoDownloadOnScan = Boolean(enabled);
    syncAutoDownloadToggles();
    await window.PinDatabase.setSetting('autoDownloadOnScan', state.autoDownloadOnScan);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ autoDownloadOnScan: state.autoDownloadOnScan });
    }
  }

  async function saveCompanySettings() {
    const profile = {
      mst: document.getElementById('cfgCompanyMst').value.trim(),
      name: document.getElementById('cfgCompanyName').value.trim(),
      dailyReminder: document.getElementById('cfgDailyReminder').checked,
      autoDownloadOnScan: document.getElementById('cfgAutoDownloadOnScan') ? document.getElementById('cfgAutoDownloadOnScan').checked : false,
      geminiApiKey: document.getElementById('cfgGeminiApiKey') ? document.getElementById('cfgGeminiApiKey').value.trim() : '',
      geminiModel: document.getElementById('cfgGeminiModel') ? document.getElementById('cfgGeminiModel').value : 'gemini-2.5-flash'
    };
    state.companyProfile = profile;
    state.autoDownloadOnScan = Boolean(profile.autoDownloadOnScan);
    syncAutoDownloadToggles();
    await window.PinDatabase.setSetting('autoDownloadOnScan', state.autoDownloadOnScan);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ autoDownloadOnScan: state.autoDownloadOnScan });
    }
    await window.PinDatabase.setSetting('companyProfile', profile);
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'SET_DAILY_REMINDER', enabled: profile.dailyReminder });
    }
    await loadAllData();
    alert('Đã lưu cấu hình công ty và lịch nhắc quét hằng ngày.');
  }

  function sendOutlookReplyTemplate(kind) {
    const f = readFieldsFromModal();
    let text = '';
    if (kind === 'confirm') {
      text = `Kính gửi Quý đối tác ${f.tenNcc || ''},\n\nBộ phận Kế toán xác nhận đã nhận được hóa đơn điện tử số ${f.soHoaDon || ''}, ký hiệu ${f.kyHieu || ''}, ngày ${f.ngayHoaDon || ''}.\n\nTrân trọng.`;
    } else if (kind === 'need_xml') {
      text = `Kính gửi Quý đối tác ${f.tenNcc || ''},\n\nChúng tôi đã nhận được bản PDF hóa đơn số ${f.soHoaDon || ''}. Nhờ Quý đối tác gửi bổ sung tệp XML gốc của hóa đơn này để phục vụ lưu trữ và kê khai.\n\nTrân trọng.`;
    } else {
      text = `Kính gửi Quý đối tác ${f.tenNcc || ''},\n\nKhi kiểm tra hóa đơn số ${f.soHoaDon || ''}, ký hiệu ${f.kyHieu || ''}, chúng tôi thấy thông tin Người mua chưa khớp (MST đúng: ${state.companyProfile.mst || '[MST công ty]'}, Tên đúng: ${state.companyProfile.name || '[Tên công ty]'}). Nhờ Quý đối tác kiểm tra và xuất lại hóa đơn thay thế/điều chỉnh giúp.\n\nTrân trọng.`;
    }

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'COMPOSE_REPLY_ON_TAB', replyBodyText: text }, (resp) => {
        if (chrome.runtime.lastError) return;
        if (resp && resp.ok) {
          alert(resp.message);
        } else {
          navigator.clipboard.writeText(text);
          alert(`${(resp && resp.reason) || 'Không thể điền trực tiếp vào Outlook.'} Nội dung mẫu đã được copy sẵn để bạn dán vào email.`);
        }
      });
    }
  }

  function exportInvoicesCsv() {
    const rows = getFilteredInvoices();
    if (rows.length === 0) {
      alert('Không có dữ liệu hóa đơn để xuất.');
      return;
    }
    const headers = [
      'STT', 'Tên công ty (NCC)', 'Mã số thuế', 'Ký hiệu', 'Số hóa đơn', 'Ngày tháng hóa đơn',
      'Loại hóa đơn', 'Tiền hàng 0%', 'Tiền hàng 5%', 'Thuế 5%', 'Tiền hàng 8%', 'Thuế 8%',
      'Tiền hàng 10%', 'Thuế 10%', 'Tiền KCT', 'Tiền trước thuế', 'Tổng tiền thuế',
      'Tổng tiền hóa đơn', 'Cảnh báo gửi trễ', 'Trạng thái', 'Tệp đã lưu'
    ];
    const csvLines = [headers.join(',')];
    rows.forEach((inv, idx) => {
      const f = inv.fields || {};
      const tb = f.taxBreakdown || {};
      const late = inv.lateInfo || window.PinDuplicateChecker.checkLateInvoice(f.ngayHoaDon, inv.receivedAt);
      const cols = [
        idx + 1, f.tenNcc || '', f.mstNcc || '', f.kyHieu || '', f.soHoaDon || '',
        f.ngayHoaDon || '', f.loaiHoaDon || '', tb.tienHang0 || 0, tb.tienHang5 || 0,
        tb.tienThue5 || 0, tb.tienHang8 || 0, tb.tienThue8 || 0, tb.tienHang10 || 0,
        tb.tienThue10 || 0, tb.tienKCT || 0, f.tienTruocThue || 0, f.tienThue || 0,
        f.tongThanhToan || 0, late && late.isLate ? late.warningText : 'Đúng hạn',
        inv.statusLabel || inv.statusCode || '', inv.savedFileName || inv.saveError || ''
      ].map((c) => {
        let s = String(c == null ? '' : c);
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return `"${s.replace(/"/g, '""')}"`;
      });
      csvLines.push(cols.join(','));
    });

    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PIN_DanhSachHoaDon_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleBackupJson() {
    const payload = await window.PinDatabase.exportBackupJson();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PIN_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleRestoreJson(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const counts = await window.PinDatabase.importBackupJson(parsed);
      await window.PinDatabase.addHistory({
        action: 'RESTORE_BACKUP',
        status: 'success',
        detail: `Khôi phục ${counts.invoices} hóa đơn, ${counts.emails} email, ${counts.mappings || 0} mapping.`
      });
      await loadAllData();
      alert(`Khôi phục thành công: ${counts.invoices} hóa đơn, ${counts.emails} email.`);
    } catch (err) {
      alert(`Lỗi khôi phục dữ liệu: ${err.message}`);
    }
  }

  // --- Event Binding ---
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchScreen(btn.dataset.screen));
    });

    // Overview time filters (optional)
    const ovPreset = document.getElementById('ovFilterPreset');
    if (ovPreset) {
      const syncOvControls = () => {
        const v = ovPreset.value;
        const elM = document.getElementById('ovFilterMonth');
        const elY = document.getElementById('ovFilterYear');
        const elF = document.getElementById('ovDateFrom');
        const elT = document.getElementById('ovDateTo');
        if (elM) elM.style.display = v === 'month' ? 'inline-block' : 'none';
        if (elY) elY.style.display = v === 'month' || v === 'year' ? 'inline-block' : 'none';
        if (elF) elF.style.display = v === 'custom' ? 'inline-block' : 'none';
        if (elT) elT.style.display = v === 'custom' ? 'inline-block' : 'none';
        renderKpis();
      };
      ovPreset.addEventListener('change', syncOvControls);
      ['ovFilterMonth', 'ovFilterYear', 'ovDateFrom', 'ovDateTo'].forEach((id) => {
        document.getElementById(id)?.addEventListener('change', renderKpis);
      });
    }

    // Clickable KPIs
    document.querySelectorAll('[data-kpi-target]').forEach((card) => {
      card.addEventListener('click', () => {
        const [screen, filter] = card.dataset.kpiTarget.split(':');
        if (screen === 'outlook') {
          state.outlookUi.filter = filter || 'all';
          if (document.getElementById('olQuickFilter')) document.getElementById('olQuickFilter').value = state.outlookUi.filter;
          switchScreen('outlook');
          renderOutlookIntegrated();
        } else if (screen === 'invoices') {
          document.getElementById('filterStatus').value = filter === 'saved' ? 'saved_only' : '';
          switchScreen('invoices');
          renderInvoicesTable();
        } else if (screen === 'reconcile') {
          state.reconcileFilter = filter || 'all';
          switchScreen('reconcile');
          renderReconcileScreen();
        } else {
          switchScreen(screen);
        }
      });
    });

    document.getElementById('btnGoReconcile')?.addEventListener('click', () => {
      state.reconcileFilter = 'missing';
      switchScreen('reconcile');
      renderReconcileScreen();
    });

    // Integrated Outlook listeners
    let olTimer = null;
    document.getElementById('olSearchInput')?.addEventListener('input', (e) => {
      clearTimeout(olTimer);
      olTimer = setTimeout(() => {
        state.outlookUi.search = e.target.value;
        renderOutlookIntegrated();
      }, 150);
    });
    document.getElementById('olSearchDate')?.addEventListener('change', (e) => {
      state.outlookUi.date = e.target.value;
      renderOutlookIntegrated();
    });
    document.getElementById('olQuickFilter')?.addEventListener('change', (e) => {
      state.outlookUi.filter = e.target.value;
      renderOutlookIntegrated();
    });
    document.getElementById('btnOlResetFilter')?.addEventListener('click', () => {
      state.outlookUi = { folder: 'ALL', filter: 'all', search: '', date: '', selectedEmailKey: '' };
      if (document.getElementById('olSearchInput')) document.getElementById('olSearchInput').value = '';
      if (document.getElementById('olSearchDate')) document.getElementById('olSearchDate').value = '';
      if (document.getElementById('olQuickFilter')) document.getElementById('olQuickFilter').value = 'all';
      renderOutlookIntegrated();
    });
    document.getElementById('btnSyncOutlookFolders')?.addEventListener('click', () => syncOutlookFolders(false));
    document.getElementById('btnOutlookQuickScan')?.addEventListener('click', () => batchScanOutlook(false));

    // Reconcile detail filter buttons
    document.querySelectorAll('[data-rec-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.reconcileFilter = btn.dataset.recFilter;
        renderReconcileScreen();
      });
    });

    document.getElementById('btnBannerPickFolder').addEventListener('click', () => {
      if (state.folderPerm.status === 'prompt' || state.folderPerm.status === 'denied') {
        handleRegrantFolder();
      } else {
        handlePickFolder();
      }
    });
    document.getElementById('btnPickFolder').addEventListener('click', handlePickFolder);
    document.getElementById('btnPickDownloadsFolder').addEventListener('click', handlePickDownloadsFolder);
    document.getElementById('btnRegrantFolder').addEventListener('click', handleRegrantFolder);

    document.getElementById('btnOverviewScan')?.addEventListener('click', scanLiveOutlook);
    document.getElementById('btnScanOutlookTab').addEventListener('click', scanLiveOutlook);
    document.getElementById('btnBatchScanOutlook').addEventListener('click', () => batchScanOutlook(false));
    document.getElementById('btnResumeScan').addEventListener('click', () => batchScanOutlook(true));
    document.getElementById('btnBatchDownloadSelected').addEventListener('click', batchDownloadSelectedEmails);
    document.getElementById('btnSelectUnprocessedEmails').addEventListener('click', () => {
      document.querySelectorAll('.email-select-cb').forEach((cb) => {
        const em = state.emails.find((x) => x.emailKey === cb.dataset.emailKey);
        cb.checked = Boolean(em && !isEmailProcessed(em));
      });
    });
    document.getElementById('btnLoadSampleData')?.addEventListener('click', loadSampleEmails);

    const dropZone = document.getElementById('dropZone');
    if (dropZone) {
      dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = '#0f3d5e';
        dropZone.style.background = '#eff6ff';
      });
      dropZone.addEventListener('dragleave', () => {
        dropZone.style.borderColor = '#cbd5e1';
        dropZone.style.background = 'transparent';
      });
      dropZone.addEventListener('drop', async (e) => {
        e.preventDefault();
        dropZone.style.borderColor = '#cbd5e1';
        dropZone.style.background = 'transparent';
        const files = Array.from(e.dataTransfer.files || []);
        for (const file of files) {
          const buf = await file.arrayBuffer();
          await autoProcessAndSaveBuffer(buf, file.name);
        }
      });
    }

    document.getElementById('manualFileInput').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      for (const file of files) {
        const buf = await file.arrayBuffer();
        await ingestArrayBuffer(buf, file.name);
      }
      e.target.value = '';
    });

    let searchTimer = null;
    document.getElementById('filterSearch').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderInvoicesTable, 180);
    });
    ['filterVendor', 'filterStatus', 'filterDateFrom', 'filterDateTo', 'filterPeriod', 'sortInvoices'].forEach(
      (id) => {
        document.getElementById(id).addEventListener('change', renderInvoicesTable);
      }
    );

    document.getElementById('btnExportCsv').addEventListener('click', exportInvoicesCsv);
    document.getElementById('btnExportXlsx').addEventListener('click', exportInvoicesXlsx);
    document.getElementById('btnSaveCompanySettings').addEventListener('click', saveCompanySettings);
    const chkTopAutoDl = document.getElementById('chkAutoDownloadOnScan');
    if (chkTopAutoDl) {
      chkTopAutoDl.addEventListener('change', () => setAutoDownloadOnScan(chkTopAutoDl.checked));
    }
    const chkCfgAutoDl = document.getElementById('cfgAutoDownloadOnScan');
    if (chkCfgAutoDl) {
      chkCfgAutoDl.addEventListener('change', () => setAutoDownloadOnScan(chkCfgAutoDl.checked));
    }
    document.getElementById('btnReplyConfirm').addEventListener('click', () => sendOutlookReplyTemplate('confirm'));
    document.getElementById('btnReplyNeedXml').addEventListener('click', () => sendOutlookReplyTemplate('need_xml'));
    document.getElementById('btnReplyWrongInfo').addEventListener('click', () => sendOutlookReplyTemplate('wrong_info'));
    document.getElementById('btnBackupJson').addEventListener('click', handleBackupJson);
    document.getElementById('inputRestoreJson').addEventListener('change', (e) => {
      handleRestoreJson(e.target.files[0]);
      e.target.value = '';
    });
    document.getElementById('btnExportAliases')?.addEventListener('click', async () => {
      const map = await getVendorAliasMap();
      const blob = new Blob([JSON.stringify(map, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pin_vendor_aliases_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    document.getElementById('inputImportAliases')?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          alert('Tệp JSON tên NCC không hợp lệ.');
          return;
        }
        const cur = await getVendorAliasMap();
        let count = 0;
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && v.trim().length > 2) {
            cur[k] = v.trim();
            count += 1;
          }
        }
        if (window.PinDatabase && window.PinDatabase.setSetting) {
          await window.PinDatabase.setSetting('vendorAliasMap', cur);
        }
        await renderVendorAliasesSettings();
        alert(`Đã nhập thành công ${count} ánh xạ tên NCC rút gọn.`);
      } catch (err) {
        alert('Lỗi đọc tệp JSON tên NCC: ' + err.message);
      }
    });

    document.getElementById('btnPickCustomInvoiceFolder').addEventListener('click', async () => {
      try {
        const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
        state.customInvoiceDirHandle = handle;
        document.getElementById('fldCustomDirLabel').textContent = `Lưu riêng vào: "${handle.name}"`;
      } catch (err) {
        if (err.name !== 'AbortError') alert(err.message);
      }
    });

    document.getElementById('btnCloseModal').addEventListener('click', () => {
      document.getElementById('invoiceModal').classList.remove('open');
      state.pendingDraft = null;
      state.customInvoiceDirHandle = null;
    });
    document.getElementById('btnRecheckDuplicate').addEventListener('click', updateModalDuplicatePreview);
    document.getElementById('btnConfirmSaveInvoice').addEventListener('click', confirmSaveInvoice);
    const updateNamingPreview = () => {
      const fTpl = (document.getElementById('cfgFileNameTemplate').value || '').trim() || '{TEN_NCC}_{NGAY_HD}_HD_{SO_HD}';
      const zTpl = (document.getElementById('cfgZipNameTemplate').value || '').trim() || '{MST}_{TEN_NCC}_{NAM}_{THANG}';
      const samplePath = window.PinFileStorage.buildTargetPath({
        tenNcc: 'CONG TY HOAI GIANG XANH',
        mstNcc: '0401309934',
        ngayHoaDon: '2026-12-10',
        soHoaDon: '00039316',
        kyHieu: '1C26TGX'
      }, 'pdf', fTpl);
      const sampleZip = window.PinFileStorage.buildZipFileName({
        mst: '0401309934',
        tenNcc: 'CONG TY HOAI GIANG XANH',
        year: '2026',
        month: '12'
      }, zTpl);
      document.getElementById('cfgFileNamePreview').textContent = `Ví dụ: ${samplePath.fileName}`;
      document.getElementById('cfgZipNamePreview').textContent = `Ví dụ: ${sampleZip}`;
    };
    document.getElementById('cfgFileNameTemplate').addEventListener('input', updateNamingPreview);
    document.getElementById('cfgZipNameTemplate').addEventListener('input', updateNamingPreview);
    document.getElementById('btnSaveNamingSettings').addEventListener('click', async () => {
      state.namingConfig = {
        fileTemplate: document.getElementById('cfgFileNameTemplate').value.trim() || '{TEN_NCC}_{NGAY_HD}_HD_{SO_HD}',
        zipTemplate: document.getElementById('cfgZipNameTemplate').value.trim() || '{MST}_{TEN_NCC}_{NAM}_{THANG}'
      };
      await window.PinDatabase.setSetting('namingConfig', state.namingConfig);
      updateNamingPreview();
      alert('Đã lưu quy tắc đặt tên tệp PDF/XML và tệp ZIP.');
    });

    document.getElementById('btnOlResumeScan').addEventListener('click', () => batchScanOutlook(true));
    const chkSkip = document.getElementById('chkSkipDownloaded');
    if (chkSkip) {
      chkSkip.checked = Boolean(state.outlookUi.skipDownloaded);
      chkSkip.addEventListener('change', () => {
        state.outlookUi.skipDownloaded = chkSkip.checked;
      });
    }
    const wfSel = document.getElementById('wfGroupFilter');
    if (wfSel) {
      wfSel.addEventListener('change', () => {
        state.outlookUi.wfFilter = wfSel.value;
        renderWorkflowView();
      });
    }
    const btnThisM = document.getElementById('btnWfRangeThisMonth');
    if (btnThisM) btnThisM.addEventListener('click', () => setQuickMonthRange('this'));
    const btnLastM = document.getElementById('btnWfRangeLastMonth');
    if (btnLastM) btnLastM.addEventListener('click', () => setQuickMonthRange('last'));
    ['wfDateFrom', 'wfDateTo'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => {
        syncStep4DateRangeFromStep1(false);
        renderWorkflowView();
      });
    });
    const btnPickAuto = document.getElementById('btnPickAutoDlFolder');
    if (btnPickAuto) {
      btnPickAuto.addEventListener('click', async () => {
        try {
          const handle = await window.showDirectoryPicker({ id: 'pin_auto_dl_folder', mode: 'readwrite' });
          state.autoDlDirHandle = handle;
          await window.PinDatabase.setSetting('autoDlDirHandle', handle);
          if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            chrome.storage.local.set({ portalDownloadSubfolder: handle.name });
          }
          await refreshFolderStatus(false);
        } catch (err) {
          if (err.name !== 'AbortError') alert(err.message);
        }
      });
    }
    const btnRegrantAuto = document.getElementById('btnRegrantAutoDlFolder');
    if (btnRegrantAuto) {
      btnRegrantAuto.addEventListener('click', () => refreshFolderStatus(true));
    }
    const btnRegrantNorm = document.getElementById('btnWfRegrantNormFolder');
    if (btnRegrantNorm) {
      btnRegrantNorm.addEventListener('click', () => handleRegrantFolder());
    }
    async function waitForActiveDownloadsToFinish(maxWaitMs = 6000, settleMs = 500) {
      if (typeof chrome === 'undefined' || !chrome.downloads || !chrome.downloads.search) {
        await sleep(1200);
        return;
      }
      const start = Date.now();
      while (Date.now() - start < maxWaitMs) {
        const active = await new Promise((resolve) => {
          try {
            chrome.downloads.search({ state: 'in_progress' }, (items) => resolve(items || []));
          } catch (_) { resolve([]); }
        });
        if (!active || active.length === 0) break;
        await sleep(250);
      }
      if (settleMs > 0) await sleep(settleMs);
    }
    async function downloadMissingPdfsInRange() {
      await scanAutoFolderForExistingFiles(false);
      const fromD = (document.getElementById('wfDateFrom') && document.getElementById('wfDateFrom').value) || '';
      const toD = (document.getElementById('wfDateTo') && document.getElementById('wfDateTo').value) || '';
      const allowedExts = getSelectedAllowedExts();
      const diskFiles = state.autoDlFolderFiles || [];
      const diskSet = new Set(diskFiles.map((n) => String(n || '').toLowerCase()));
      const diskNormSet = new Set(diskFiles.map((n) => normalizeFileNameForMatch(n)));
      const isAttAlreadyOnDisk = (attName, em) => {
        if (!attName) return false;
        const lower = String(attName).toLowerCase();
        let dec = lower;
        try { dec = decodeURIComponent(lower); } catch (_) {}
        const norm = normalizeFileNameForMatch(attName);
        if (/\.zip$/i.test(lower)) {
          return isZipSatisfiedOnDisk(attName, em, diskFiles, diskSet, diskNormSet);
        }
        return diskSet.has(lower) || diskSet.has(dec) || (norm && diskNormSet.has(norm));
      };
      const buildMissingResolver = () => {
        const curFiles = state.autoDlFolderFiles || [];
        const curSet = new Set(curFiles.map((n) => String(n || '').toLowerCase()));
        const curNormSet = new Set(curFiles.map((n) => normalizeFileNameForMatch(n)));
        const checkAttOnDisk = (attName, em) => {
          if (!attName) return false;
          const lower = String(attName).toLowerCase();
          let dec = lower;
          try { dec = decodeURIComponent(lower); } catch (_) {}
          const norm = normalizeFileNameForMatch(attName);
          if (/\.zip$/i.test(lower)) {
            return isZipSatisfiedOnDisk(attName, em, curFiles, curSet, curNormSet);
          }
          return curSet.has(lower) || curSet.has(dec) || (norm && curNormSet.has(norm));
        };
        return (em) => (em.attachments || [])
          .filter((a) => allowedExts.includes((a.format || '').toLowerCase()) && !checkAttOnDisk(a.name, em))
          .map((a) => a.name)
          .filter(Boolean);
      };
      const getMissingPass1 = buildMissingResolver();
      const missingList = state.emails.filter((em) => {
        const d = toLocalYmd(em.receivedAt);
        if ((fromD || toD) && !d) return false;
        if (fromD && d < fromD) return false;
        if (toD && d > toD) return false;
        if (em.ignoredInPipeline) return false;
        return getMissingPass1(em).length > 0;
      }).sort((a, b) => (a.scrollTopHint || 0) - (b.scrollTopHint || 0));
      if (missingList.length === 0) {
        showScanFeedback('info', `Không còn email nào có tệp (${allowedExts.join(', ').toUpperCase()}) bị thiếu trong khung thời gian.`);
        return;
      }
      showScanFeedback('info', `Đang mở ${missingList.length} email và tải tệp (${allowedExts.join(', ').toUpperCase()}) vào Thư mục tải tự động...`);
      let okCount = 0;
      let failCount = 0;
      let lastFailReason = '';
      const failedItems = [];
      const triggerOneEmail = (em, expectedFileNames) => new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: 'DOWNLOAD_EMAIL_BY_META',
            emailContext: { emailKey: em.emailKey, receivedAt: em.receivedAt },
            meta: {
              convId: em.convId,
              subject: em.subject,
              receivedAt: em.receivedAt,
              receivedDateText: em.receivedDateText || '',
              rowTextHint: em.rowTextHint || '',
              bodyHint: (em.bodyText || '').slice(0, 600),
              folderName: em.folderName,
              scrollTopHint: em.scrollTopHint,
              allowedExts,
              expectedFileNames
            }
          },
          (resp) => {
            if (chrome.runtime.lastError) {
              resolve({ ok: false, reason: chrome.runtime.lastError.message });
              return;
            }
            resolve(resp || { ok: false, reason: 'Không nhận được phản hồi từ tab Outlook.' });
          }
        );
      });
      // Pass 1: Fast sequential sweep in scroll order
      for (let i = 0; i < missingList.length; i += 1) {
        if (state.cancelRequested) break;
        const em = missingList[i];
        setWorkflowProgress(true, `Lượt 1 — Đang tải (${i + 1}/${missingList.length}): ${em.senderName || em.subject}`, i + 1, missingList.length);
        const expectedFileNames = getMissingPass1(em);
        if (expectedFileNames.length === 0) continue;
        const res = await triggerOneEmail(em, expectedFileNames);
        if (res && res.ok) {
          okCount += 1;
          await sleep(240);
          await waitForActiveDownloadsToFinish(3500, 100);
        } else {
          if (res && res.reason) lastFailReason = res.reason;
          await sleep(250);
        }
      }
      await waitForActiveDownloadsToFinish(5500, 350);
      await scanAutoFolderForExistingFiles(false);

      // Pass 2: Smart recovery pass ONLY for emails whose files are still missing on disk
      const getMissingPass2 = buildMissingResolver();
      const stillMissing = state.cancelRequested ? [] : missingList.filter((em) => getMissingPass2(em).length > 0);
      for (let i = 0; i < stillMissing.length; i += 1) {
        if (state.cancelRequested) break;
        const em = stillMissing[i];
        setWorkflowProgress(true, `Lượt 2 (bổ sung) — ${i + 1}/${stillMissing.length}: ${em.senderName || em.subject}`, i + 1, stillMissing.length);
        const expectedFileNames = getMissingPass2(em);
        if (expectedFileNames.length === 0) continue;
        const res = await triggerOneEmail(em, expectedFileNames);
        if (res && res.ok) {
          okCount += 1;
          await sleep(360);
          await waitForActiveDownloadsToFinish(4500, 150);
        } else {
          failCount += 1;
          if (res && res.reason) lastFailReason = res.reason;
          failedItems.push(`${(em.subject || em.senderName || 'Email').slice(0, 40)} (${(res && res.reason) || 'lỗi'})`);
          await sleep(350);
        }
      }
      if (stillMissing.length > 0) {
        await waitForActiveDownloadsToFinish(5500, 350);
        await scanAutoFolderForExistingFiles(false);
      }

      setWorkflowProgress(false);
      renderWorkflowView();

      const getMissingFinal = buildMissingResolver();
      const finalStillMissing = missingList.filter((em) => getMissingFinal(em).length > 0).length;
      const missingXmlCount = missingList.filter((em) => getEmailPairCompleteness(em).status === 'missing_xml').length;
      const missingPdfCount = missingList.filter((em) => getEmailPairCompleteness(em).status === 'missing_pdf').length;
      const pairNotes = [];
      if (missingXmlCount > 0) pairNotes.push(`${missingXmlCount} email chỉ có PDF (thiếu XML — Bước 4 vẫn chạy theo PDF, có thể bổ sung XML sau)`);
      if (missingPdfCount > 0) pairNotes.push(`${missingPdfCount} email chỉ có XML (thiếu PDF)`);
      const pairNoteStr = pairNotes.length ? ` · Lưu ý: ${pairNotes.join('; ')}.` : '';

      if (finalStillMissing === 0 && failCount === 0) {
        showScanFeedback('success', `Đã tải và đối chiếu đủ ${missingList.length}/${missingList.length} email hóa đơn.${pairNoteStr}`);
      } else if (finalStillMissing === 0) {
        showScanFeedback('success', `Đã tải đủ ${missingList.length}/${missingList.length} email hóa đơn sau lượt bổ sung.${pairNoteStr}`);
      } else {
        showScanFeedback(
          'warning',
          `Đã tải xong ${missingList.length - finalStillMissing}/${missingList.length} email (còn ${finalStillMissing} email thiếu tệp${failedItems.length ? `: ${failedItems.slice(0, 3).join('; ')}` : (lastFailReason ? `: ${lastFailReason}` : '')}).${pairNoteStr}`
        );
      }
    }

    const pickerWrap = document.getElementById('wfFolderPicker');
    const pickerMenu = document.getElementById('wfFolderPickerMenu');
    const pickerToggle = document.getElementById('btnWfFolderPickerToggle');
    if (pickerToggle && pickerMenu) {
      pickerToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = pickerMenu.style.display !== 'none';
        pickerMenu.style.display = isOpen ? 'none' : 'block';
        if (!isOpen) renderFolderTreePicker();
      });
      document.addEventListener('click', (e) => {
        if (pickerWrap && !pickerWrap.contains(e.target)) {
          pickerMenu.style.display = 'none';
        }
      });
    }
    const saveSelectedFolders = async (arr) => {
      state.selectedFolderPaths = arr;
      if (window.PinDatabase && window.PinDatabase.setSetting) {
        await window.PinDatabase.setSetting('selectedFolderPaths', state.selectedFolderPaths);
      }
      renderFolderTreePicker();
    };
    document.getElementById('btnWfPickCurrent')?.addEventListener('click', async () => {
      await saveSelectedFolders([]);
      if (pickerMenu) pickerMenu.style.display = 'none';
    });
    document.getElementById('btnWfPickClear')?.addEventListener('click', () => saveSelectedFolders([]));
    document.getElementById('btnWfPickAllInvoice')?.addEventListener('click', () => {
      const all = getDiscoveredFolderInfos().filter((f) => !f.inFavorites && !f.isMailboxRoot && !f.isSystemNoise).map((f) => f.fullPath);
      saveSelectedFolders(all);
    });
    document.getElementById('btnWfSyncTree')?.addEventListener('click', async () => {
      await syncOutlookFolders(false);
      renderFolderTreePicker();
    });
    document.getElementById('chkWfShowSystemFolders')?.addEventListener('change', (e) => {
      state.showSystemFolders = e.target.checked;
      renderFolderTreePicker();
    });

    const btnCancelTask = document.getElementById('btnWfCancelTask');
    if (btnCancelTask) {
      btnCancelTask.addEventListener('click', () => {
        state.cancelRequested = true;
        const txt = document.getElementById('wfProgressText');
        if (txt) txt.textContent = 'Đang dừng an toàn sau bước hiện tại...';
      });
    }
    const btnScanOnly = document.getElementById('btnWfScanOnly');
    if (btnScanOnly) {
      btnScanOnly.addEventListener('click', () => runExclusiveWorkflowTask('Quét email Outlook', async () => {
        if (pickerMenu) pickerMenu.style.display = 'none';
        const fromD = (document.getElementById('wfDateFrom') && document.getElementById('wfDateFrom').value) || '';
        const toD = (document.getElementById('wfDateTo') && document.getElementById('wfDateTo').value) || '';
        if (document.getElementById('scanDateFrom')) document.getElementById('scanDateFrom').value = fromD;
        if (document.getElementById('scanDateTo')) document.getElementById('scanDateTo').value = toD;
        await batchScanOutlook(false, '', true, false);
      }));
    }
    const btnDlMissing = document.getElementById('btnWfDownloadMissing');
    if (btnDlMissing) {
      btnDlMissing.addEventListener('click', () => runExclusiveWorkflowTask('Tải hóa đơn', downloadMissingPdfsInRange));
    }
    const btnPickNorm = document.getElementById('btnWfPickNormalizedFolder');
    if (btnPickNorm) {
      btnPickNorm.addEventListener('click', async () => {
        await handlePickFolder();
        renderWorkflowView();
      });
    }
    const btnCheckExisting = document.getElementById('btnWfCheckExistingFolder');
    if (btnCheckExisting) {
      btnCheckExisting.addEventListener('click', () => runExclusiveWorkflowTask('Quét kiểm tra thư mục', async () => {
        await scanAutoFolderForExistingFiles(true);
        const ccBox = document.getElementById('wfCrossCheckResultBox');
        if (ccBox && ccBox.style.display !== 'none') {
          await runThreeWayCrossCheck();
        }
      }));
    }
    const btnCrossCheck = document.getElementById('btnWfCrossCheck3Way');
    if (btnCrossCheck) {
      btnCrossCheck.addEventListener('click', () => runExclusiveWorkflowTask('Đối chiếu chéo 3 bên', runThreeWayCrossCheck));
    }
    const btnClearSession = document.getElementById('btnWfClearSession');
    if (btnClearSession) {
      btnClearSession.addEventListener('click', clearCurrentSession);
    }
    const btnDiagnose = document.getElementById('btnWfDiagnoseOutlook');
    if (btnDiagnose) {
      btnDiagnose.addEventListener('click', () => runOutlookDomDiagnosis(false));
    }
    const wfSearchInp = document.getElementById('wfSearchInput');
    if (wfSearchInp) {
      wfSearchInp.addEventListener('input', () => {
        renderWorkflowView();
        if (state.normalizePreviewItems && state.normalizePreviewItems.length) renderStep4PreviewTable();
      });
    }
    const wfStatusSel = document.getElementById('wfStatusFilter');
    if (wfStatusSel) {
      wfStatusSel.addEventListener('change', () => {
        renderWorkflowView();
        if (state.normalizePreviewItems && state.normalizePreviewItems.length) renderStep4PreviewTable();
      });
    }
    const btnRetryMissing = document.getElementById('btnWfRetryMissing');
    if (btnRetryMissing) {
      btnRetryMissing.addEventListener('click', () => runExclusiveWorkflowTask('Tải lại email thiếu PDF', downloadMissingPdfsInRange));
    }
    const btnAutoOpenLinks = document.getElementById('btnWfAutoOpenLinks');
    if (btnAutoOpenLinks) {
      btnAutoOpenLinks.addEventListener('click', async () => {
        const fromD = (document.getElementById('wfDateFrom') && document.getElementById('wfDateFrom').value) || '';
        const toD = (document.getElementById('wfDateTo') && document.getElementById('wfDateTo').value) || '';
        const pendingLinks = state.emails.filter((em) => {
          const d = toLocalYmd(em.receivedAt);
          if (fromD && d && d < fromD) return false;
          if (toD && d && d > toD) return false;
          if (em.ignoredInPipeline || emailHasSavedPdf(em) || emailHasPdfAttachment(em)) return false;
          const links = ((em.detection && em.detection.classifiedLinks) || []).filter(
            (l) => l.category === 'invoice_portal_link' || l.category === 'direct_file_link'
          );
          return links.length > 0;
        });
        if (pendingLinks.length === 0) {
          showScanFeedback('info', 'Không còn email chỉ chứa link nào cần mở trong khung thời gian.');
          return;
        }
        showScanFeedback('info', `Đang tự động mở ${pendingLinks.length} link cổng hóa đơn (tự điền mã tra cứu & bấm tải PDF nếu không có CAPTCHA)...`);
        for (let i = 0; i < pendingLinks.length; i += 1) {
          const em = pendingLinks[i];
          setWorkflowProgress(true, `Đang mở link tải hóa đơn (${i + 1}/${pendingLinks.length}): ${em.senderName || em.subject}`, i + 1, pendingLinks.length);
          const lk = ((em.detection && em.detection.classifiedLinks) || []).find(
            (l) => l.category === 'invoice_portal_link' || l.category === 'direct_file_link'
          );
          if (lk) {
            await fetchInvoiceFromLinkForEmail(em, lk, null);
            await sleep(2200);
          }
        }
        await waitForActiveDownloadsToFinish(4000);
        setWorkflowProgress(false);
        await scanAutoFolderForExistingFiles(false);
        renderWorkflowView();
        showScanFeedback('success', `Đã mở xong ${pendingLinks.length} link hóa đơn. Nếu cổng có CAPTCHA, bạn hãy nhập CAPTCHA trên tab vừa mở để hoàn tất tải.`);
      });
    }
    const btnPvNorm = document.getElementById('btnWfPreviewNormalize');
    if (btnPvNorm) {
      btnPvNorm.addEventListener('click', () => runExclusiveWorkflowTask('Đọc & Xem trước Bước 4', runStep4PreviewNormalize));
    }
    const btnExpNorm = document.getElementById('btnWfExportNormalize');
    if (btnExpNorm) {
      btnExpNorm.addEventListener('click', () => runExclusiveWorkflowTask('Xuất chuẩn hóa', runStep4ExportNormalize));
    }
    const btnExpExcel = document.getElementById('btnWfExportExcel');
    if (btnExpExcel) {
      btnExpExcel.addEventListener('click', () => runExclusiveWorkflowTask('Xuất Bảng kê Excel', runStep4ExportExcel));
    }
    const btnExpZip = document.getElementById('btnWfExportZip');
    if (btnExpZip) {
      btnExpZip.addEventListener('click', () => runExclusiveWorkflowTask('Đóng gói ZIP', runStep4ExportZip));
    }
    const chkHideNorm = document.getElementById('chkWfHideAlreadyNorm');
    if (chkHideNorm) {
      chkHideNorm.addEventListener('change', renderStep4PreviewTable);
    }
    ['wfNormDateFrom', 'wfNormDateTo'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', () => {
          state.step4DateCustom = true;
          if (state.autoDlDirHandle || state.invoices.length > 0) runStep4PreviewNormalize();
        });
      }
    });
    const btnNormSync = document.getElementById('btnWfNormSyncDate');
    if (btnNormSync) {
      btnNormSync.addEventListener('click', () => {
        state.step4DateCustom = false;
        syncStep4DateRangeFromStep1(true);
        if (state.autoDlDirHandle || state.invoices.length > 0) runStep4PreviewNormalize();
      });
    }
    const btnNormThisM = document.getElementById('btnWfNormThisMonth');
    if (btnNormThisM) {
      btnNormThisM.addEventListener('click', () => {
        setStep4QuickMonthRange('this');
        if (state.autoDlDirHandle || state.invoices.length > 0) runStep4PreviewNormalize();
      });
    }
    const btnNormLastM = document.getElementById('btnWfNormLastMonth');
    if (btnNormLastM) {
      btnNormLastM.addEventListener('click', () => {
        setStep4QuickMonthRange('last');
        if (state.autoDlDirHandle || state.invoices.length > 0) runStep4PreviewNormalize();
      });
    }
    const btnNormAll = document.getElementById('btnWfNormAllDates');
    if (btnNormAll) {
      btnNormAll.addEventListener('click', () => {
        setStep4QuickMonthRange('all');
        if (state.autoDlDirHandle || state.invoices.length > 0) runStep4PreviewNormalize();
      });
    }
    const btnQuickToday = document.getElementById('btnWfQuickToday');
    if (btnQuickToday) {
      btnQuickToday.addEventListener('click', async () => {
        if (pickerMenu) pickerMenu.style.display = 'none';
        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        if (document.getElementById('wfDateFrom')) document.getElementById('wfDateFrom').value = todayStr;
        if (document.getElementById('wfDateTo')) document.getElementById('wfDateTo').value = todayStr;
        if (document.getElementById('scanDateFrom')) document.getElementById('scanDateFrom').value = todayStr;
        if (document.getElementById('scanDateTo')) document.getElementById('scanDateTo').value = todayStr;
        renderWorkflowView();
        const scanRes = await batchScanOutlook(false, '', true, false);
        if (scanRes && scanRes.ok) {
          await downloadMissingPdfsInRange();
          await runThreeWayCrossCheck();
        }
      });
    }
    const cbPvAll = document.getElementById('wfPvSelectAll');
    if (cbPvAll) {
      cbPvAll.addEventListener('change', (e) => {
        const filteredPairs = getFilteredStep4Pairs();
        const toggled = filteredPairs.map(({ r }) => {
          r.checked = e.target.checked;
          return r;
        });
        saveStep4ManualEditsBatch(toggled);
        renderStep4PreviewTable();
      });
    }

    const toggleBtn = document.getElementById('btnToggleOlViewMode');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        state.outlookUi.viewMode = state.outlookUi.viewMode === 'classic' ? 'workflow' : 'classic';
        toggleBtn.textContent = state.outlookUi.viewMode === 'classic' ? 'Chuyển quy trình 3 bước' : 'Chuyển giao diện 4 cột';
        renderOutlookIntegrated();
      });
    }
    document.getElementById('olManualFileInput')?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      for (const file of files) {
        const buf = await file.arrayBuffer();
        await autoProcessAndSaveBuffer(buf, file.name, state.outlookUi.selectedEmailKey || '');
      }
      e.target.value = '';
    });

    document.getElementById('btnMultiFolderSync')?.addEventListener('click', async () => {
      await syncOutlookFolders(true);
      const box = document.getElementById('multiFolderChecklist');
      const folders = getDiscoveredFolderInfos();
      box.innerHTML = folders.map((f) => `
        <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; border:1px solid var(--border); border-radius:6px; cursor:pointer;">
          <input type="checkbox" class="mf-cb" value="${escapeHtml(f.name)}" ${['inbox', 'opera', 'simphony', 'beetrack'].includes(f.name.toLowerCase()) ? 'checked' : ''}>
          <span>${escapeHtml(f.name)}</span>
          ${f.itemCountHint ? `<span class="muted">(${f.itemCountHint} mục)</span>` : ''}
        </label>
      `).join('');
      document.getElementById('multiFolderModal').classList.add('open');
    });
    if (document.getElementById('btnMfSelectAll')) {
      document.getElementById('btnMfSelectAll').addEventListener('click', () => {
        document.querySelectorAll('.mf-cb').forEach((c) => { c.checked = true; });
      });
    }
    if (document.getElementById('btnMfSelectNone')) {
      document.getElementById('btnMfSelectNone').addEventListener('click', () => {
        document.querySelectorAll('.mf-cb').forEach((c) => { c.checked = false; });
      });
    }
    document.getElementById('btnCloseMultiFolderModal').addEventListener('click', () => {
      document.getElementById('multiFolderModal').classList.remove('open');
    });
    document.getElementById('btnStartMultiFolderSync').addEventListener('click', async () => {
      const selected = Array.from(document.querySelectorAll('.mf-cb:checked')).map((c) => c.value);
      document.getElementById('multiFolderModal').classList.remove('open');
      if (selected.length === 0) return;
      for (const fname of selected) {
        await new Promise((resolve) => {
          showScanFeedback('info', `Đang đồng bộ thư mục "${fname}" trên Outlook...`);
          chrome.runtime.sendMessage({ type: 'BATCH_SCAN_OUTLOOK_TAB', options: { maxCount: 1500, autoDownload: Boolean(state.autoDownloadOnScan), folderName: fname } }, async (resp) => {
            if (resp && resp.ok) {
              for (const em of resp.emails || []) {
                await window.PinDatabase.upsertEmail(em);
                await checkAndFlagCancelledInvoices(em);
              }
            }
            resolve();
          });
        });
      }
      await loadAllData();
      showScanFeedback('success', `Đã đồng bộ xong ${selected.length} thư mục Outlook.`);
    });

    if (document.getElementById('btnQuickShowReview')) {
      document.getElementById('btnQuickShowReview').addEventListener('click', () => switchScreen('review'));
    }
    if (document.getElementById('btnQuickShowDups')) {
      document.getElementById('btnQuickShowDups').addEventListener('click', () => switchScreen('duplicates'));
    }
    if (document.getElementById('btnQuickShowVendors')) {
      document.getElementById('btnQuickShowVendors').addEventListener('click', () => switchScreen('vendors'));
    }
  }

  function base64ToArrayBuffer(base64) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  async function autoProcessAndSaveBuffer(arrayBuffer, fileName, emailKey = '', receivedAt = new Date().toISOString(), skipReload = false, downloadId = null) {
    const lower = String(fileName || '').toLowerCase();

    if (lower.endsWith('.zip')) {
      const entries = await extractZipBufferEntries(arrayBuffer);
      const supported = entries
        .filter((e) => e.buffer && e.name && /\.(xml|pdf)$/i.test(e.name))
        .sort((a, b) => (a.name.toLowerCase().endsWith('.xml') ? -1 : 1) - (b.name.toLowerCase().endsWith('.xml') ? -1 : 1));

      if (state.autoDlDirHandle) {
        // Remove the .zip archive itself so ONLY extracted files remain in the linked folder
        if (window.PinFileStorage.removeFileFromDir) {
          await window.PinFileStorage.removeFileFromDir(state.autoDlDirHandle, fileName);
        }
        if (downloadId && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ type: 'CLEANUP_CHROME_DOWNLOAD', downloadId, forceRemove: true }, () => { void chrome.runtime.lastError; });
        }
        await scanAutoFolderForExistingFiles(false);
      }

      const existingDiskNorm = new Set((state.autoDlFolderFiles || []).map((n) => normalizeFileNameForMatch(n)));
      let savedFromZip = 0;
      let skippedFromZip = 0;
      for (const entry of supported) {
        const entryNorm = normalizeFileNameForMatch(entry.name);
        const entrySha = await window.PinInvoiceParser.computeSha256(entry.buffer);
        const dupInFolder = Boolean(entryNorm && existingDiskNorm.has(entryNorm));
        const dupShaInDb = Boolean(
          entrySha &&
          state.invoices.some((i) => i.sha256 === entrySha && (!state.autoDlDirHandle || existingDiskNorm.has(normalizeFileNameForMatch(i.originalFileName || ''))))
        );
        if (dupInFolder || dupShaInDb) {
          skippedFromZip += 1;
          continue;
        }
        await autoProcessAndSaveBuffer(entry.buffer, entry.name, emailKey, receivedAt, true);
        if (entryNorm) existingDiskNorm.add(entryNorm);
        savedFromZip += 1;
      }
      await scanAutoFolderForExistingFiles(false);
      await loadAllData();
      showScanFeedback(
        'success',
        `Đã giải nén "${fileName}": lưu ${savedFromZip} tệp vào thư mục liên kết${skippedFromZip ? `, tự động bỏ qua ${skippedFromZip} tệp trùng đã có sẵn` : ''}.`
      );
      return;
    }

    if (state.autoDlDirHandle && /\.(pdf|xml|xlsx|xls)$/i.test(fileName || '')) {
      try {
        const rawSave = await window.PinFileStorage.saveRawToAutoFolder(state.autoDlDirHandle, fileName, arrayBuffer);
        if (rawSave && rawSave.ok && !rawSave.alreadyExists && downloadId && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ type: 'CLEANUP_CHROME_DOWNLOAD', downloadId }, () => { void chrome.runtime.lastError; });
        }
      } catch (_) {}
    }
    const sha256 = await window.PinInvoiceParser.computeSha256(arrayBuffer);

    let parsed;
    let ext = 'pdf';
    if (lower.endsWith('.xml')) {
      ext = 'xml';
      const xmlText = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer));
      parsed = window.PinInvoiceParser.parseXmlInvoice(xmlText);
    } else if (lower.endsWith('.pdf')) {
      ext = 'pdf';
      parsed = await window.PinInvoiceParser.parsePdfInvoice(arrayBuffer);
    } else {
      return;
    }

    if (!parsed || !parsed.ok) return;
    const fields = parsed.fields || {};
    const dup = window.PinDuplicateChecker.classifyDuplicate({ fields, sha256 }, state.invoices);

    const pairTarget = window.PinDuplicateChecker.findPairCandidate(dup.duplicateKey, ext, state.invoices);
    if (pairTarget && dup.statusCode === 'duplicate_key_match') {
      let pairFileName = fileName || '';
      const updatedFields = ext === 'xml' ? { ...fields, taxBreakdown: fields.taxBreakdown || {} } : pairTarget.fields;
      await window.PinDatabase.updateInvoice({
        ...pairTarget,
        fields: updatedFields,
        pairedFileName: pairFileName || fileName
      });
      await window.PinDatabase.addHistory({
        action: 'PAIR_XML_PDF',
        status: 'success',
        emailKey,
        detail: `Đã ghép cặp ${ext.toUpperCase()} "${pairFileName || fileName}" với hóa đơn #${pairTarget.id}.`
      });
      await loadAllData();
      showScanFeedback('success', `Đã ghép cặp ${ext.toUpperCase()} vào hóa đơn sẵn có số ${fields.soHoaDon} mà không tạo dòng trùng.`);
      return;
    }

    const lateInfo = window.PinDuplicateChecker.checkLateInvoice(fields.ngayHoaDon, receivedAt);
    const integrity = window.PinDuplicateChecker.validateInvoiceIntegrity(fields, ext, parsed.signatureInfo);
    const buyerCheck = window.PinDuplicateChecker.validateBuyerInfo(fields, state.companyProfile);
    const srcEmail = state.emails.find((e) => e.emailKey === emailKey) || null;
    const matchEval = window.PinInvoiceMatcher.evaluateInvoiceMatch({
      fields,
      sourceEmail: srcEmail,
      mappings: state.mappings,
      dupResult: dup,
      integrity,
      buyerCheck,
      needsOcr: Boolean(parsed.needsOcr),
      sourceFormat: ext
    });

    let fileSaved = false;
    let savedSegments = null;
    let savedFileName = '';
    let saveError = '';

    if (dup.statusCode === 'exact_file_duplicate' || dup.statusCode === 'duplicate_key_match') {
      saveError = dup.reason;
    } else if (state.autoDlDirHandle) {
      fileSaved = true;
      savedFileName = fileName;
    }

    const blobKey = `blob_${sha256 || Date.now()}_${ext}`;
    if (arrayBuffer && arrayBuffer.byteLength <= 6 * 1024 * 1024 && window.PinDatabase.saveFileBlob) {
      await window.PinDatabase.saveFileBlob(blobKey, arrayBuffer, { fileName, ext });
    }

    await window.PinDatabase.addInvoice({
      emailKey,
      receivedAt,
      originalFileName: fileName,
      ext,
      sha256,
      blobKey,
      browserSaved: true,
      duplicateKey: dup.duplicateKey,
      statusCode: dup.statusCode,
      statusLabel: dup.statusLabel,
      duplicateReason: dup.reason,
      matchedInvoiceId: dup.matchedInvoiceId,
      needsOcr: Boolean(parsed.needsOcr),
      ocrNote: parsed.ocrNote || '',
      lateInfo,
      signatureInfo: parsed.signatureInfo || null,
      integrityWarnings: integrity.warnings || [],
      verificationStatus: matchEval.verificationStatus,
      verificationLabel: matchEval.verificationLabel,
      verificationReasons: matchEval.reasons || [],
      confidenceScore: matchEval.confidenceScore,
      fields: {
        ...fields,
        taxBreakdown: fields.taxBreakdown || {}
      },
      fileSaved,
      savedSegments,
      savedFileName,
      saveError
    });

    if (fields.mstNcc) {
      await window.PinDatabase.upsertVendor(fields.mstNcc, fields.tenNcc, fields.tongThanhToan, fields.ngayHoaDon);
    }

    await window.PinDatabase.addHistory({
      action: 'AUTO_SAVE_ATTACHMENT',
      status: saveError ? 'error' : 'success',
      emailKey,
      detail: saveError
        ? `Tự động thu thập "${fileName}" (${dup.statusLabel} • ${matchEval.verificationLabel}) — ${saveError}`
        : `Tự động lưu "${savedFileName}" (${dup.statusLabel} • ${matchEval.verificationLabel})`
    });

    if (!skipReload) await loadAllData();
    showScanFeedback(
      saveError ? 'warning' : 'success',
      saveError
        ? `Đã tự động đọc "${fileName}" (${matchEval.verificationLabel}): ${saveError}`
        : `Đã tự động tải, đối chiếu (${matchEval.verificationLabel}) và lưu "${savedFileName}".`
    );
  }

  async function handleCapturedMessage(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'AUTO_CAPTURED_FILE' && msg.base64) {
      const buf = base64ToArrayBuffer(msg.base64);
      await autoProcessAndSaveBuffer(buf, msg.fileName, msg.emailKey, msg.receivedAt, false, msg.downloadId || null);
    } else if (msg.type === 'AUTO_CAPTURED_FILE_FROM_DOWNLOADS' || msg.type === 'AUTO_CAPTURED_FILE_NEEDS_DRAG') {
      if (state.downloadsDirHandle) {
        try {
          const buf = await window.PinFileStorage.readFileFromDownloads(state.downloadsDirHandle, msg.fileName);
          await autoProcessAndSaveBuffer(buf, msg.fileName, msg.emailKey, msg.receivedAt, false, msg.downloadId || null);
          return;
        } catch (_) {
          // Fallback to drag-drop notice
        }
      }
      showScanFeedback(
        'warning',
        `Đã tải "${msg.fileName}" về Downloads. Kéo-thả tệp vào khung nét đứt bên dưới hoặc chọn thư mục Downloads trong "Cài đặt thư mục" để lần sau tự lấy hoàn toàn.`
      );
    }
  }

  async function drainPendingCapturedFiles() {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    const data = await chrome.storage.local.get('pinPendingCapturedFiles');
    const queue = data && data.pinPendingCapturedFiles;
    if (!Array.isArray(queue) || queue.length === 0) return;
    await chrome.storage.local.remove('pinPendingCapturedFiles');
    for (const msg of queue) {
      await handleCapturedMessage(msg);
    }
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'FRAME_SCAN_PROGRESS') {
        const progText = document.getElementById('wfProgressText');
        const progWrap = document.getElementById('wfProgressBarWrap');
        if (progWrap) progWrap.style.display = 'block';
        if (progText) {
          if (msg.released) {
            progText.textContent = `Khung #${msg.frameIndex}: đã quét đủ ${msg.doneInFrame}/${msg.totalInFrame} email (đã xóa ảnh đệm) — Tổng khớp: ${msg.scannedTotal}`;
          } else {
            const kb = msg.byteSize ? ` (${Math.max(1, Math.round(msg.byteSize / 1024))} KB)` : '';
            const capNote = msg.captured ? `đã chụp đệm${kb}` : 'đã khóa khung';
            progText.textContent = `Khung #${msg.frameIndex}: ${capNote} — đang bấm & kiểm tra ${msg.doneInFrame}/${msg.totalInFrame} email...`;
          }
        }
        return;
      }
      handleCapturedMessage(msg);
    });
  }

  async function init() {
    initOverviewYearOptions();
    bindEvents();
    const initialHash = (window.location.hash || '').replace('#', '');
    if (initialHash && document.getElementById(`screen-${initialHash}`)) {
      switchScreen(initialHash);
    }
    const savedNaming = await window.PinDatabase.getSetting('namingConfig');
    if (savedNaming) {
      state.namingConfig = { ...state.namingConfig, ...savedNaming };
    }
    if (document.getElementById('cfgFileNameTemplate')) {
      document.getElementById('cfgFileNameTemplate').value = state.namingConfig.fileTemplate;
      document.getElementById('cfgFileNameTemplate').dispatchEvent(new Event('input'));
    }
    if (document.getElementById('cfgZipNameTemplate')) {
      document.getElementById('cfgZipNameTemplate').value = state.namingConfig.zipTemplate;
    }

    const savedPdfCache = await window.PinDatabase.getSetting('pdfParseCache');
    if (savedPdfCache && typeof savedPdfCache === 'object') state.pdfParseCache = savedPdfCache;
    const savedAutoDir = await window.PinDatabase.getSetting('autoDlDirHandle');
    if (savedAutoDir) state.autoDlDirHandle = savedAutoDir;
    setQuickMonthRange('this');
    const savedFolders = await window.PinDatabase.getSetting('outlookFolders');
    if (Array.isArray(savedFolders) && savedFolders.length > 0) {
      state.outlookFolders = savedFolders;
    }
    const savedSelectedPaths = await window.PinDatabase.getSetting('selectedFolderPaths');
    if (Array.isArray(savedSelectedPaths)) {
      state.selectedFolderPaths = savedSelectedPaths;
    }
    const savedAutoDl = await window.PinDatabase.getSetting('autoDownloadOnScan');
    state.autoDownloadOnScan = Boolean(savedAutoDl);
    syncAutoDownloadToggles();
    const savedProfile = await window.PinDatabase.getSetting('companyProfile');
    if (savedProfile) {
      state.companyProfile = savedProfile;
      document.getElementById('cfgCompanyMst').value = savedProfile.mst || '';
      document.getElementById('cfgCompanyName').value = savedProfile.name || '';
      document.getElementById('cfgDailyReminder').checked = Boolean(savedProfile.dailyReminder);
      if (document.getElementById('cfgGeminiApiKey')) document.getElementById('cfgGeminiApiKey').value = savedProfile.geminiApiKey || '';
      if (document.getElementById('cfgGeminiModel') && savedProfile.geminiModel) document.getElementById('cfgGeminiModel').value = savedProfile.geminiModel;
    }
    await refreshFolderStatus(false);
    await refreshDownloadsStatus();
    await refreshScanCheckpoint();
    await loadAllData();
    syncOutlookFolders();
    await drainPendingCapturedFiles();
  }

  init();
})();
