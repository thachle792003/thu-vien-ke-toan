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