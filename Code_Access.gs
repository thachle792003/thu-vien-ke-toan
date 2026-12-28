const ACCESS_SHEET_PROPERTY = 'SHEET_ID';
const ACCESS_TAB = 'Phân quyền';
const LOG_TAB = 'Nhật ký truy cập';
const USER_HEADERS = ['Mã truy cập','Họ tên','Vai trò','Trạng thái','Lần truy cập cuối','Số lần truy cập'];
const LOG_HEADERS = ['Thời gian','Mã truy cập','Họ tên','Hành động / Công cụ đã mở','Trạng thái'];

function setupAccessControl() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty(ACCESS_SHEET_PROPERTY);
  let ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create('FinHub - Quản lý người truy cập');
    id = ss.getId();
    props.setProperty(ACCESS_SHEET_PROPERTY, id);
  }
  const users = ensureTab_(ss, ACCESS_TAB, USER_HEADERS);
  ensureTab_(ss, LOG_TAB, LOG_HEADERS);
  const data = users.getDataRange().getValues();
  const hasAdmin = data.slice(1).some(function(row) {
    return String(row[2]) === 'Quản trị' && String(row[3]) === 'Hoạt động';
  });
  let initialCode = '';
  if (!hasAdmin) {
    initialCode = newAccessCode_();
    users.appendRow([initialCode, 'Quản trị FinHub', 'Quản trị', 'Hoạt động', '', 0]);
  }
  Logger.log('FinHub access spreadsheet: ' + ss.getUrl());
  Logger.log('Spreadsheet ID đã lưu trong Script Properties (' + ACCESS_SHEET_PROPERTY + ').');
  if (initialCode) {
    Logger.log('MÃ QUẢN TRỊ BAN ĐẦU (hãy lưu riêng, không chia sẻ công khai): ' + initialCode);
  } else {
    Logger.log('Đã có tài khoản quản trị hoạt động; không tạo lại mã quản trị.');
  }
  return { spreadsheetUrl: ss.getUrl(), initialAdminCode: initialCode };
}

function doGet() {
  return jsonOutput_({ ok: true, service: 'FinHub Access Control', message: 'Web App đang hoạt động.' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return jsonOutput_({ ok: false, message: 'Máy chủ đang xử lý yêu cầu khác. Thử lại sau.' });
  try {
    if (!e || !e.postData || !e.postData.contents) return jsonOutput_({ ok: false, message: 'Thiếu dữ liệu yêu cầu.' });
    const data = JSON.parse(e.postData.contents);
    const ss = getAccessSpreadsheet_();
    const users = ss.getSheetByName(ACCESS_TAB);
    const logs = ss.getSheetByName(LOG_TAB);
    if (!users || !logs) throw new Error('Chưa khởi tạo bảng truy cập. Hãy chạy setupAccessControl().');
    const action = String(data.action || '');
    let result;
    switch (action) {
      case 'login':
        result = login_(users, logs, data.code);
        break;
      case 'tool_open':
        result = toolOpen_(users, logs, data.code, data.toolId, data.toolName);
        break;
      case 'admin_list':
        requireAdmin_(users, data.code);
        result = adminList_(users, logs);
        break;
      case 'admin_add':
        requireAdmin_(users, data.code);
        result = adminAdd_(users, data.name, data.role);
        break;
      case 'admin_toggle':
        requireAdmin_(users, data.code);
        result = adminToggle_(users, data.targetCode, data.status);
        break;
      case 'admin_delete':
        requireAdmin_(users, data.code);
        result = adminDelete_(users, data.targetCode, data.code);
        break;
      case 'COMPANY_LIST':
        result = companyList_(users, data.code);
        break;
      case 'COMPANY_CREATE':
        result = companyCreate_(users, data.code, data.companyName);
        break;
      case 'COMPANY_ARCHIVE':
        result = companyArchive_(users, data.code, data.companyId);
        break;
      case 'COMPANY_RESTORE':
        result = companyRestore_(users, data.code, data.companyId);
        break;
      case 'WORKSPACE_LOAD':
        result = workspaceLoad_(users, data.code, data.companyId);
        break;
      case 'WORKSPACE_SAVE':
        result = workspaceSave_(users, data.code, data.companyId, data.workspace, data.expectedRevision);
        break;
      default:
        result = { ok: false, message: 'Hành động không được hỗ trợ.' };
    }
    return jsonOutput_(result);
  } catch (err) {
    return jsonOutput_({ ok: false, allowed: false, message: err && err.message ? err.message : 'Lỗi máy chủ.' });
  } finally {
    lock.releaseLock();
  }
}

function ensureTab_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    const sheets = ss.getSheets();
    if (sheets.length === 1 && sheets[0].getName() === 'Sheet1' && sheets[0].getLastRow() === 0) {
      sh = sheets[0];
      sh.setName(name);
    } else {
      sh = ss.insertSheet(name);
    }
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sh;
}

function getAccessSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(ACCESS_SHEET_PROPERTY);
  if (!id) throw new Error('Chưa có SHEET_ID trong Script Properties. Hãy chạy setupAccessControl().');
  return SpreadsheetApp.openById(id);
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function normalizeCode_(value) {
  return String(value || '').trim().toUpperCase();
}

function safeText_(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max || 180);
}

function newAccessCode_() {
  return Utilities.getUuid().replace(/-/g, '').substring(0, 24).toUpperCase();
}

function findUser_(sheet, code) {
  const key = normalizeCode_(code);
  if (!key) return null;
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const rows = sheet.getRange(2, 1, last - 1, USER_HEADERS.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (normalizeCode_(rows[i][0]) === key) {
      return { row: i + 2, code: String(rows[i][0]), name: String(rows[i][1]), role: String(rows[i][2]), status: String(rows[i][3]), lastAccess: rows[i][4], count: Number(rows[i][5]) || 0 };
    }
  }
  return null;
}

function logAccess_(sheet, code, name, action, status) {
  sheet.appendRow([new Date(), safeText_(code, 80), safeText_(name, 120), safeText_(action, 180), status]);
}

function displayDate_(value) {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return Utilities.formatDate(d, Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');
}

function login_(users, logs, code) {
  const user = findUser_(users, code);
  if (!user || user.status !== 'Hoạt động') {
    logAccess_(logs, normalizeCode_(code), user ? user.name : '', 'Đăng nhập', 'Bị chặn');
    return { ok: true, allowed: false, message: 'Mã truy cập không tồn tại hoặc đã bị chặn.' };
  }
  const now = new Date();
  users.getRange(user.row, 5, 1, 2).setValues([[now, user.count + 1]]);
  logAccess_(logs, user.code, user.name, 'Đăng nhập FinHub', 'Cho phép');
  return { ok: true, allowed: true, user: { code: user.code, name: user.name, role: user.role, status: user.status, lastAccess: displayDate_(now), count: user.count + 1 } };
}

function toolOpen_(users, logs, code, toolId, toolName) {
  const user = findUser_(users, code);
  const tool = safeText_(toolName || toolId || 'Không rõ công cụ', 180);
  if (!user || user.status !== 'Hoạt động') {
    logAccess_(logs, normalizeCode_(code), user ? user.name : '', 'Mở công cụ: ' + tool, 'Bị chặn');
    return { ok: true, allowed: false, message: 'Tài khoản không còn quyền truy cập.' };
  }
  users.getRange(user.row, 5).setValue(new Date());
  logAccess_(logs, user.code, user.name, 'Mở công cụ: ' + tool, 'Cho phép');
  return { ok: true, allowed: true, user: { code: user.code, name: user.name, role: user.role, status: user.status } };
}

function requireAdmin_(users, code) {
  const user = findUser_(users, code);
  if (!user || user.status !== 'Hoạt động' || user.role !== 'Quản trị') throw new Error('Không có quyền quản trị.');
  return user;
}

function adminList_(users, logs) {
  const lastUser = users.getLastRow();
  const rows = lastUser > 1 ? users.getRange(2, 1, lastUser - 1, USER_HEADERS.length).getValues() : [];
  const allUsers = rows.map(function(r) {
    return { code: String(r[0]), name: String(r[1]), role: String(r[2]), status: String(r[3]), lastAccess: displayDate_(r[4]), count: Number(r[5]) || 0 };
  });
  const lastLog = logs.getLastRow();
  const count = Math.min(20, Math.max(0, lastLog - 1));
  const logRows = count ? logs.getRange(lastLog - count + 1, 1, count, LOG_HEADERS.length).getValues() : [];
  const recent = logRows.reverse().map(function(r) {
    return { time: displayDate_(r[0]), code: String(r[1]), name: String(r[2]), action: String(r[3]), status: String(r[4]) };
  });
  return { ok: true, users: allUsers, logs: recent };
}

function adminAdd_(users, name, role) {
  const cleanName = safeText_(name, 120);
  const cleanRole = role === 'Quản trị' ? 'Quản trị' : 'Người dùng';
  if (!cleanName) return { ok: false, message: 'Họ tên không được để trống.' };
  let code = newAccessCode_();
  while (findUser_(users, code)) code = newAccessCode_();
  users.appendRow([code, cleanName, cleanRole, 'Hoạt động', '', 0]);
  return { ok: true, accessCode: code };
}

function adminToggle_(users, targetCode, status) {
  if (status !== 'Hoạt động' && status !== 'Đã chặn') return { ok: false, message: 'Trạng thái không hợp lệ.' };
  const target = findUser_(users, targetCode);
  if (!target) return { ok: false, message: 'Không tìm thấy người dùng.' };
  if (target.role === 'Quản trị' && status === 'Đã chặn' && countActiveAdmins_(users) <= 1) {
    return { ok: false, message: 'Không thể chặn tài khoản quản trị hoạt động cuối cùng.' };
  }
  users.getRange(target.row, 4).setValue(status);
  return { ok: true };
}

function adminDelete_(users, targetCode, actorCode) {
  const target = findUser_(users, targetCode);
  if (!target) return { ok: false, message: 'Không tìm thấy người dùng.' };
  if (normalizeCode_(target.code) === normalizeCode_(actorCode)) return { ok: false, message: 'Không thể tự xóa mã quản trị đang đăng nhập.' };
  if (target.role === 'Quản trị' && target.status === 'Hoạt động' && countActiveAdmins_(users) <= 1) {
    return { ok: false, message: 'Không thể xóa tài khoản quản trị hoạt động cuối cùng.' };
  }
  users.deleteRow(target.row);
  return { ok: true };
}

function countActiveAdmins_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  return sheet.getRange(2, 3, last - 1, 2).getValues().filter(function(r) {
    return String(r[0]) === 'Quản trị' && String(r[1]) === 'Hoạt động';
  }).length;
}

// Multi-company workspace: one private spreadsheet per active user/company.
const COMPANY_TAB = 'Danh mục công ty';
const COMPANY_HEADERS = ['Mã truy cập','Mã công ty','Tên công ty','Spreadsheet ID','Đường dẫn Google Sheet','Trạng thái','Ngày tạo','Cập nhật gần nhất','Revision hiện hành'];
const WORKSPACE_TAB = 'Dữ liệu đồng bộ';
const WORKSPACE_HEADERS = ['Revision','Phần','Tổng phần','Nội dung JSON','Thời điểm lưu'];
const WORKSPACE_CHUNK_SIZE = 40000;
const WORKSPACE_MAX_CHARS = 8000000;
const WORKSPACE_KEEP_REVISIONS = 5;

function ensureCompanyRegistry_() {
  return ensureTab_(getAccessSpreadsheet_(), COMPANY_TAB, COMPANY_HEADERS);
}
function activeCompanyUser_(users, code) {
  const user = findUser_(users, code);
  if (!user || user.status !== 'Hoạt động') throw new Error('Mã truy cập không hợp lệ hoặc đã bị chặn.');
  return user;
}
function findCompanyRow_(sheet, ownerCode, companyId) {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const rows = sheet.getRange(2, 1, last - 1, COMPANY_HEADERS.length).getValues();
  const owner = normalizeCode_(ownerCode), id = String(companyId || '').trim();
  for (var i = 0; i < rows.length; i++) {
    if (normalizeCode_(rows[i][0]) === owner && String(rows[i][1]) === id) {
      return { row: i + 2, ownerCode: String(rows[i][0]), companyId: String(rows[i][1]), name: String(rows[i][2]), spreadsheetId: String(rows[i][3]), url: String(rows[i][4]), status: String(rows[i][5]), revision: String(rows[i][8] || '') };
    }
  }
  return null;
}
function companyPublic_(row) {
  return { companyId: row.companyId, name: row.name, spreadsheetId: row.spreadsheetId, url: row.url, status: row.status, createdAt: displayDate_(row.createdAt), updatedAt: displayDate_(row.updatedAt) };
}
function companyList_(users, code) {
  activeCompanyUser_(users, code);
  var sheet = ensureCompanyRegistry_(), last = sheet.getLastRow(), result = [];
  if (last > 1) {
    var rows = sheet.getRange(2, 1, last - 1, COMPANY_HEADERS.length).getValues();
    rows.forEach(function(r) {
      if (normalizeCode_(r[0]) === normalizeCode_(code)) {
        result.push({ companyId: String(r[1]), name: String(r[2]), spreadsheetId: String(r[3]), url: String(r[4]), status: String(r[5]), createdAt: displayDate_(r[6]), updatedAt: displayDate_(r[7]) });
      }
    });
  }
  return { ok: true, companies: result };
}
function companyCreate_(users, code, companyName) {
  var user = activeCompanyUser_(users, code);
  var name = safeText_(companyName, 120);
  if (!name) return { ok: false, message: 'Tên công ty không được để trống.' };
  var registry = ensureCompanyRegistry_(), existing = companyList_(users, user.code).companies;
  if (existing.some(function(c) { return c.status === 'Hoạt động' && c.name.toLocaleLowerCase() === name.toLocaleLowerCase(); })) {
    return { ok: false, message: 'Tên công ty đang được theo dõi đã tồn tại.' };
  }
  var ss = SpreadsheetApp.create('FinHub - ' + name);
  var workspace = ensureTab_(ss, WORKSPACE_TAB, WORKSPACE_HEADERS);
  workspace.setFrozenRows(1);
  var id = Utilities.getUuid().replace(/-/g, '').toUpperCase();
  var now = new Date();
  registry.appendRow([user.code, id, name, ss.getId(), ss.getUrl(), 'Hoạt động', now, now, '']);
  logAccess_(getAccessSpreadsheet_().getSheetByName(LOG_TAB), user.code, user.name, 'Tạo vùng dữ liệu công ty: ' + name, 'Cho phép');
  return { ok: true, company: { companyId: id, name: name, spreadsheetId: ss.getId(), url: ss.getUrl(), status: 'Hoạt động', createdAt: displayDate_(now), updatedAt: displayDate_(now) } };
}
function updateCompanyStatus_(users, code, companyId, status) {
  activeCompanyUser_(users, code);
  var registry = ensureCompanyRegistry_(), company = findCompanyRow_(registry, code, companyId);
  if (!company) return { ok: false, message: 'Không tìm thấy công ty hoặc bạn không có quyền truy cập.' };
  if (company.status === status) return { ok: true, companyId: company.companyId, status: status };
  registry.getRange(company.row, 6).setValue(status);
  registry.getRange(company.row, 8).setValue(new Date());
  var user = findUser_(users, code);
  logAccess_(getAccessSpreadsheet_().getSheetByName(LOG_TAB), user.code, user.name, (status === 'Đã lưu trữ' ? 'Lưu trữ công ty: ' : 'Khôi phục công ty: ') + company.name, 'Cho phép');
  return { ok: true, companyId: company.companyId, status: status };
}
function companyArchive_(users, code, companyId) {
  return updateCompanyStatus_(users, code, companyId, 'Đã lưu trữ');
}
function companyRestore_(users, code, companyId) {
  return updateCompanyStatus_(users, code, companyId, 'Hoạt động');
}
function workspaceLoad_(users, code, companyId) {
  activeCompanyUser_(users, code);
  var registry = ensureCompanyRegistry_(), company = findCompanyRow_(registry, code, companyId);
  if (!company) return { ok: false, message: 'Không tìm thấy công ty hoặc bạn không có quyền truy cập.' };
  if (company.status !== 'Hoạt động') return { ok: false, message: 'Công ty đã lưu trữ. Hãy khôi phục trước khi mở dữ liệu.' };
  if (!company.revision) return { ok: true, companyId: company.companyId, revision: '', workspace: null };
  var ss = SpreadsheetApp.openById(company.spreadsheetId), sh = ss.getSheetByName(WORKSPACE_TAB);
  if (!sh || sh.getLastRow() < 2) return { ok: true, companyId: company.companyId, revision: '', workspace: null };
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, WORKSPACE_HEADERS.length).getValues();
  var chunks = rows.filter(function(r) { return String(r[0]) === company.revision; }).sort(function(a,b) { return Number(a[1]) - Number(b[1]); });
  if (!chunks.length) throw new Error('Không tìm thấy phiên bản dữ liệu đã lưu.');
  var total = Number(chunks[0][2]);
  if (chunks.length !== total) throw new Error('Bản dữ liệu trên Google Sheet chưa đầy đủ; dữ liệu cục bộ được giữ nguyên.');
  for (var i = 0; i < chunks.length; i++) {
    if (Number(chunks[i][1]) !== i + 1 || Number(chunks[i][2]) !== total) throw new Error('Thứ tự phần dữ liệu không hợp lệ; dữ liệu cục bộ được giữ nguyên.');
  }
  var json = chunks.map(function(r) { return String(r[3]); }).join('');
  return { ok: true, companyId: company.companyId, revision: company.revision, workspace: JSON.parse(json) };
}
function workspaceSave_(users, code, companyId, workspaceData, expectedRevision) {
  activeCompanyUser_(users, code);
  var registry = ensureCompanyRegistry_(), company = findCompanyRow_(registry, code, companyId);
  if (!company) return { ok: false, message: 'Không tìm thấy công ty hoặc bạn không có quyền truy cập.' };
  if (company.status !== 'Hoạt động') return { ok: false, message: 'Công ty đã lưu trữ; không thể ghi dữ liệu.' };
  if (String(expectedRevision || '') !== String(company.revision || '')) return { ok: false, conflict: true, message: 'Dữ liệu Google Sheet đã được cập nhật ở phiên khác. Hệ thống đã giữ nguyên dữ liệu trên thiết bị này và chưa ghi đè. Hãy tải lại dữ liệu mới nhất trước khi tiếp tục.' };
  if (!workspaceData || typeof workspaceData !== 'object' || Array.isArray(workspaceData)) return { ok: false, message: 'Dữ liệu workspace không hợp lệ.' };
  var json = JSON.stringify(workspaceData);
  if (json.length > WORKSPACE_MAX_CHARS) return { ok: false, message: 'Dữ liệu vượt giới hạn đồng bộ hiện tại. Hãy xuất JSON sao lưu và giảm dung lượng tệp đính kèm.' };
  var revision = Utilities.getUuid().replace(/-/g, '').toUpperCase();
  var total = Math.max(1, Math.ceil(json.length / WORKSPACE_CHUNK_SIZE));
  var now = new Date(), rows = [];
  for (var i = 0; i < total; i++) {
    rows.push([revision, i + 1, total, json.substring(i * WORKSPACE_CHUNK_SIZE, (i + 1) * WORKSPACE_CHUNK_SIZE), now]);
  }
  var ss = SpreadsheetApp.openById(company.spreadsheetId);
  var sh = ensureTab_(ss, WORKSPACE_TAB, WORKSPACE_HEADERS);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, WORKSPACE_HEADERS.length).setValues(rows);
  // Publish the new revision only after all chunks have been written.
  registry.getRange(company.row, 8, 1, 2).setValues([[now, revision]]);
  // Keep the newest five complete revisions as recovery points; prune older chunks only after publish.
  try {
    var savedRows = sh.getRange(2, 1, Math.max(0, sh.getLastRow() - 1), WORKSPACE_HEADERS.length).getValues();
    var keep = {};
    var revisionOrder = [];
    for (var ri = savedRows.length - 1; ri >= 0; ri--) {
      var rev = String(savedRows[ri][0] || '');
      if (rev && !keep[rev]) {
        keep[rev] = true;
        revisionOrder.push(rev);
        if (revisionOrder.length >= WORKSPACE_KEEP_REVISIONS) break;
      }
    }
    for (var di = savedRows.length - 1; di >= 0; di--) {
      if (!keep[String(savedRows[di][0] || '')]) sh.deleteRow(di + 2);
    }
  } catch (cleanupError) {
    // Cleanup is best-effort; the published revision remains authoritative.
    console.log('Workspace revision cleanup deferred: ' + cleanupError.message);
  }
  return { ok: true, companyId: company.companyId, revision: revision, savedAt: displayDate_(now), chunks: total };
}
