(function () {
  'use strict';
  if (window.FinHubCompanyWorkspace) return;
  const API_KEY = 'finhub_access_api_v1';
  const CODE_KEY = 'finhub_access_code_v1';
  const ACTIVE_KEY = 'finhub_contract_active_company_v1';
  const STORAGE_PREFIX = 'finhub_ap_suite_clean_v2__company_';
  let cfg = null, companies = [], activeId = '', timer = null, inFlight = null;
  let sequence = 0, suppress = false, initialized = false;

  function apiUrl() { try { return localStorage.getItem(API_KEY) || ''; } catch (_) { return ''; } }
  function accessCode() { try { return localStorage.getItem(CODE_KEY) || ''; } catch (_) { return ''; } }
  function storageKey(id) { return STORAGE_PREFIX + id; }
  function dirtyKey(id) { return storageKey(id) + '__dirty'; }
  function revisionKey(id) { return storageKey(id) + '__revision'; }
  function hasData(s) {
    return !!s && ['suppliers','invoices','contracts','dntts','payments','auditLog'].some(k => Array.isArray(s[k]) && s[k].length);
  }
  function clone(v) { return JSON.parse(JSON.stringify(v || {})); }
  function setStatus(message, kind) {
    const el = document.getElementById('companyWorkspaceStatus');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'text-[10px] sm:text-[11px] ' + (kind === 'error' ? 'text-rose-600' : kind === 'success' ? 'text-emerald-700' : 'text-slate-500');
  }
  async function request(action, extra) {
    const url = apiUrl(), code = accessCode();
    if (!url || !url.startsWith('https://script.google.com/') || !code) throw new Error('Chưa có phiên đăng nhập FinHub hợp lệ. Hãy đăng nhập lại từ trang chủ.');
    const response = await fetch(url, {
      method: 'POST', mode: 'cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action, code }, extra || {}))
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const result = await response.json();
    if (!result || result.ok !== true) throw new Error(result && result.message || 'Máy chủ không xác nhận yêu cầu.');
    return result;
  }
  function renderSelector() {
    const select = document.getElementById('companyWorkspaceSelect');
    const archive = document.getElementById('btnArchiveCompany');
    if (!select) return;
    const previous = activeId;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = companies.length ? '— Chọn công ty —' : '— Chưa có công ty —';
    select.appendChild(placeholder);
    companies.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.status === 'Hoạt động' ? c.companyId : 'archived:' + c.companyId;
      opt.textContent = c.status === 'Hoạt động' ? c.name : c.name + ' · Đã lưu trữ';
      select.appendChild(opt);
    });
    select.value = previous;
    if (archive) archive.disabled = !activeId;
  }
  function ensureModal() {
    if (document.getElementById('companyCreateModal')) return;
    const modal = document.createElement('div');
    modal.id = 'companyCreateModal';
    modal.className = 'hidden fixed inset-0 z-[100] bg-slate-900/50 p-4 items-center justify-center';
    modal.innerHTML = '<div class="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"><div class="flex items-center justify-between gap-3"><h2 class="text-base font-semibold text-slate-900">Thêm công ty theo dõi</h2><button type="button" id="companyModalClose" class="text-slate-500 text-xl" aria-label="Đóng">×</button></div><p class="mt-2 text-xs text-slate-500">FinHub sẽ tạo một Google Sheet riêng trong Google Drive của tài khoản triển khai Apps Script.</p><label class="mt-4 block text-xs font-medium text-slate-700" for="companyNewName">Tên công ty</label><input id="companyNewName" maxlength="120" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Nhập tên công ty"><div id="companyModalError" class="mt-2 min-h-4 text-xs text-rose-600"></div><div class="mt-4 flex justify-end gap-2"><button type="button" id="companyModalCancel" class="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700">Hủy</button><button type="button" id="companyModalCreate" class="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white">Tạo công ty &amp; Google Sheet</button></div></div>';
    document.body.appendChild(modal);
    const close = () => { modal.classList.add('hidden'); modal.classList.remove('flex'); };
    modal.querySelector('#companyModalClose').onclick = close;
    modal.querySelector('#companyModalCancel').onclick = close;
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    modal.querySelector('#companyModalCreate').onclick = createCompany;
    document.getElementById('btnAddCompany').onclick = () => {
      modal.querySelector('#companyNewName').value = '';
      modal.querySelector('#companyModalError').textContent = '';
      modal.classList.remove('hidden'); modal.classList.add('flex');
      modal.querySelector('#companyNewName').focus();
    };
  }
  async function loadRemoteCompany(id) {
    activeId = id;
    cfg.setStorageKey(storageKey(id));
    let local = cfg.loadLocal(storageKey(id));
    cfg.setState(local);
    const dirty = localStorage.getItem(dirtyKey(id)) === '1';
    if (dirty) {
      const ok = await saveNow();
      if (!ok) throw new Error('Dữ liệu cục bộ chưa đồng bộ được. Đã giữ nguyên dữ liệu và chưa chuyển công ty.');
    } else {
      const result = await request('WORKSPACE_LOAD', { companyId: id });
      if (result.workspace) {
        suppress = true;
        cfg.setState(result.workspace);
        cfg.saveLocal();
        suppress = false;
        localStorage.setItem(revisionKey(id), result.revision || '');
      } else if (hasData(local)) {
        const ok = await saveNow();
        if (!ok) throw new Error('Không thể đồng bộ dữ liệu cục bộ lên Google Sheet.');
      } else {
        const ok = await saveNow();
        if (!ok) throw new Error('Không thể khởi tạo dữ liệu trên Google Sheet.');
      }
    }
    activeId = id;
    localStorage.setItem(ACTIVE_KEY, id);
    const company = companies.find(c => c.companyId === id);
    if (company && cfg.setSheetId) cfg.setSheetId(company.spreadsheetId || '');
    renderSelector();
    cfg.render();
    setStatus('Đang theo dõi: ' + (company ? company.name : 'Công ty') + ' · dữ liệu đã nạp', 'success');
    return true;
  }
  async function saveNow() {
    if (!activeId || !initialized) return true;
    if (inFlight) {
      const completed = await inFlight;
      if (!completed) return false;
      if (localStorage.getItem(dirtyKey(activeId)) === '1') return saveNow();
      return true;
    }
    const id = activeId, seq = sequence, snapshot = clone(cfg.getState());
    inFlight = request('WORKSPACE_SAVE', { companyId: id, workspace: snapshot, expectedRevision: localStorage.getItem(revisionKey(id)) || '' }).then(result => {
      localStorage.setItem(revisionKey(id), result.revision || '');
      if (seq === sequence) localStorage.removeItem(dirtyKey(id));
      setStatus('Đã đồng bộ Google Sheet · ' + (result.savedAt || 'vừa xong'), 'success');
      return true;
    }).catch(err => {
      setStatus('Chưa đồng bộ: ' + err.message + ' · dữ liệu vẫn lưu trên trình duyệt', 'error');
      return false;
    }).finally(() => { inFlight = null; });
    const ok = await inFlight;
    if (ok && seq !== sequence && activeId === id) return saveNow();
    return ok;
  }
  function scheduleSave() {
    if (!initialized || suppress || !activeId) return;
    sequence++;
    localStorage.setItem(dirtyKey(activeId), '1');
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; saveNow(); }, 1200);
  }
  async function switchCompany(id) {
    if (!id || id === activeId) { renderSelector(); return; }
    if (activeId) {
      if (timer) { clearTimeout(timer); timer = null; }
      const ok = await saveNow();
      if (!ok) { renderSelector(); return; }
    }
    try {
      setStatus('Đang nạp dữ liệu công ty…');
      await loadRemoteCompany(id);
    } catch (err) {
      renderSelector();
      setStatus(err.message, 'error');
      alert(err.message);
    }
  }
  async function createCompany() {
    const modal = document.getElementById('companyCreateModal');
    const input = document.getElementById('companyNewName');
    const error = document.getElementById('companyModalError');
    const button = document.getElementById('companyModalCreate');
    const name = (input.value || '').trim();
    if (!name) { error.textContent = 'Hãy nhập tên công ty.'; input.focus(); return; }
    button.disabled = true; button.textContent = 'Đang tạo…'; error.textContent = '';
    try {
      if (activeId) {
        if (timer) { clearTimeout(timer); timer = null; }
        const flushed = await saveNow();
        if (!flushed) throw new Error('Công ty hiện tại chưa đồng bộ được. Hãy xử lý lỗi đồng bộ trước khi tạo công ty mới.');
      }
      const original = activeId ? cfg.emptyState() : clone(cfg.getState());
      const result = await request('COMPANY_CREATE', { companyName: name });
      companies.push(result.company);
      activeId = result.company.companyId;
      cfg.setStorageKey(storageKey(activeId));
      cfg.setState(original);
      localStorage.setItem(ACTIVE_KEY, activeId);
      suppress = true; cfg.saveLocal(); suppress = false;
      initialized = true;
      const ok = await saveNow();
      if (!ok) throw new Error('Sheet đã tạo nhưng dữ liệu chưa đồng bộ. Dữ liệu cục bộ vẫn được giữ; hãy thử đồng bộ lại.');
      if (cfg.setSheetId) cfg.setSheetId(result.company.spreadsheetId || '');
      renderSelector(); cfg.render();
      modal.classList.add('hidden'); modal.classList.remove('flex');
      setStatus('Đã tạo công ty và Google Sheet riêng: ' + name, 'success');
    } catch (err) {
      error.textContent = err.message;
    } finally {
      button.disabled = false; button.textContent = 'Tạo công ty & Google Sheet';
    }
  }
  async function archiveCurrent() {
    if (!activeId) return;
    const company = companies.find(c => c.companyId === activeId);
    if (!company || !confirm('Lưu trữ công ty “' + company.name + '”? Google Sheet và toàn bộ dữ liệu sẽ được giữ nguyên, không bị xóa.')) return;
    if (timer) { clearTimeout(timer); timer = null; }
    const saved = await saveNow();
    if (!saved) return;
    try {
      await request('COMPANY_ARCHIVE', { companyId: activeId });
      company.status = 'Đã lưu trữ';
      activeId = '';
      localStorage.removeItem(ACTIVE_KEY);
      cfg.setStorageKey('finhub_ap_suite_clean_v2');
      cfg.setState(cfg.emptyState());
      if (cfg.setSheetId) cfg.setSheetId('');
      renderSelector(); cfg.render();
      setStatus('Đã lưu trữ. Google Sheet và dữ liệu vẫn được giữ nguyên.', 'success');
    } catch (err) { setStatus(err.message, 'error'); alert(err.message); }
  }
  async function handleSelection(value) {
    if (!value) { renderSelector(); return; }
    if (value.startsWith('archived:')) {
      const id = value.slice(9), company = companies.find(c => c.companyId === id);
      if (!company || !confirm('Khôi phục công ty “' + company.name + '” để tiếp tục theo dõi?')) { renderSelector(); return; }
      try {
        await request('COMPANY_RESTORE', { companyId: id });
        company.status = 'Hoạt động';
        await switchCompany(id);
      } catch (err) { renderSelector(); setStatus(err.message, 'error'); alert(err.message); }
      return;
    }
    await switchCompany(value);
  }
  async function init(options) {
    cfg = options;
    ensureModal();
    const legacySheetConfig = document.getElementById('customSheetInput');
    if (legacySheetConfig && legacySheetConfig.parentElement && legacySheetConfig.parentElement.parentElement) legacySheetConfig.parentElement.parentElement.classList.add('hidden');
    const legacyGasConfig = document.getElementById('gasUrlInput');
    if (legacyGasConfig && legacyGasConfig.parentElement && legacyGasConfig.parentElement.parentElement) legacyGasConfig.parentElement.parentElement.classList.add('hidden');
    const select = document.getElementById('companyWorkspaceSelect');
    if (select) select.addEventListener('change', () => handleSelection(select.value));
    const archive = document.getElementById('btnArchiveCompany');
    if (archive) archive.addEventListener('click', archiveCurrent);
    initialized = false;
    try {
      const result = await request('COMPANY_LIST');
      companies = result.companies || [];
      const saved = localStorage.getItem(ACTIVE_KEY) || '';
      const active = companies.filter(c => c.status === 'Hoạt động');
      initialized = true;
      renderSelector();
      if (saved && active.some(c => c.companyId === saved)) {
        await loadRemoteCompany(saved);
      } else if (!hasData(cfg.getState()) && active.length === 1) {
        await loadRemoteCompany(active[0].companyId);
      } else if (hasData(cfg.getState())) {
        setStatus('Dữ liệu cũ đang ở trình duyệt. Tạo công ty để chuyển dữ liệu lên Google Sheet.', 'info');
      } else if (!active.length) {
        setStatus('Chưa có công ty. Bấm “Thêm công ty” để tạo Google Sheet riêng.', 'info');
      } else {
        setStatus('Chọn công ty để nạp dữ liệu riêng.', 'info');
      }
      initialized = true;
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }
  window.FinHubCompanyWorkspace = {
    init,
    scheduleSave,
    flush: saveNow,
    getActiveCompanyId: () => activeId
  };
})();