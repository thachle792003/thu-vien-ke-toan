/* global readZip, makeZipCompressed, isZip */
// Cổng đã chuyển API từ cổng :30000 sang đường dẫn /api (cổng 443)
const API = 'https://hoadondientu.gdt.gov.vn/api';
const PAGE_SIZE = 50;
const SORT = 'tdlap:desc';
const END_POINT = '/tra-cuu/tra-cuu-hoa-don';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const fileDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const safe = (s) => String(s ?? '').replace(/[\\/:*?"<>|\s]+/g, '_');

let stopRequested = false;

class AuthError extends Error {}

// ---------- Ghi log ----------
function log(msg, cls) {
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = `[${new Date().toLocaleTimeString('vi-VN')}] ${msg}`;
  $('log').appendChild(line);
  $('log').scrollTop = $('log').scrollHeight;
}
function setStatus(el, msg, cls) {
  el.textContent = msg;
  el.className = 'status' + (cls ? ' ' + cls : '');
}
function setProgress(done, total) {
  $('bar').style.width = total ? `${Math.round((done / total) * 100)}%` : '0';
}

// ---------- Token ----------
function decodeJwt(token) {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(b64 + '==='.slice((b64.length + 3) % 4))));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

const JWT_RE = /eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/;
const PORTAL = 'https://hoadondientu.gdt.gov.vn/*';
let lastDiag = '';

function findJwt(value) {
  if (!value) return null;
  let v = String(value);
  try { v = decodeURIComponent(v); } catch { /* giữ nguyên */ }
  const m = v.match(JWT_RE);
  return m ? m[0] : null;
}

// Chạy bên trong tab cổng: tìm JWT trong cookie, localStorage, sessionStorage
function scanPortalStorage() {
  const re = /eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/;
  const found = [];
  const keys = [];
  const scan = (where, store) => {
    try {
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        keys.push(`${where}:${k}`);
        const m = String(store.getItem(k) || '').match(re);
        if (m) found.push({ where: `${where}:${k}`, token: m[0] });
      }
    } catch (e) { keys.push(`${where}:lỗi`); }
  };
  scan('localStorage', localStorage);
  scan('sessionStorage', sessionStorage);
  document.cookie.split(';').forEach((c) => {
    const [k, ...rest] = c.trim().split('=');
    if (!k) return;
    keys.push(`cookie:${k}`);
    let v = rest.join('=');
    try { v = decodeURIComponent(v); } catch (e) { /* bỏ qua */ }
    const m = v.match(re);
    if (m) found.push({ where: `cookie:${k}`, token: m[0] });
  });
  return { found, keys };
}

async function getToken() {

  const diag = [];
  // 1) Cookie của trình duyệt (kể cả cookie HttpOnly) — CHỈ cookie gửi tới hoadondientu,
  //    không đọc cookie của các trang thuế khác (thuedientu, canhan...).
  const cookies = await chrome.cookies.getAll({ url: 'https://hoadondientu.gdt.gov.vn/' });
  diag.push(`Cookie hoadondientu: ${cookies.length ? cookies.map((c) => c.name).join(', ') : '(không có)'}`);
  const preferred = cookies.find((c) => c.name === 'jwt') || cookies.find((c) => findJwt(c.value));
  if (preferred && findJwt(preferred.value)) return findJwt(preferred.value);

  // 2) Đọc trong tab cổng đang mở (localStorage / sessionStorage / document.cookie)
  const tabs = await chrome.tabs.query({ url: PORTAL });
  diag.push(`Tab cổng đang mở: ${tabs.length}`);
  for (const tab of tabs) {
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: scanPortalStorage });
      const r = res && res.result;
      if (!r) continue;
      diag.push(`Khóa lưu trữ trong tab: ${r.keys.length ? r.keys.join(', ') : '(không có)'}`);
      if (r.found.length) return r.found[0].token;
    } catch (e) {
      diag.push(`Không đọc được tab: ${e.message}`);
    }
  }
  lastDiag = diag.join('\n');
  return null;
}

// Nút đăng nhập đổi theo trạng thái: chưa đăng nhập -> "Kiểm tra đăng nhập"; đã đăng nhập -> "✓ Đã đăng nhập"
function setLoginButton(loggedIn) {
  const b = $('btnCheck');
  b.textContent = loggedIn ? '✓ Đã đăng nhập' : 'Kiểm tra đăng nhập';
  b.classList.toggle('btn-done', loggedIn);
  b.title = loggedIn ? 'Bấm để kiểm tra lại phiên đăng nhập' : '';
}

async function checkAuth() {
  const el = $('authStatus');
  const token = await getToken();
  // Ô trạng thái ở đầu trang chỉ ghi ngắn (để thanh đầu trang luôn 1 hàng);
  // hướng dẫn chi tiết hiện cạnh nút "Bắt đầu tải" (khi không đang tải)
  const guide = (msg) => { if (!$('btnStart').disabled) setStatus($('summary'), msg, 'err'); };
  if (!token) {
    setLoginButton(false);
    setStatus(el, 'Chưa đăng nhập', 'err');
    guide('Chưa đăng nhập — bấm "Mở cổng", đăng nhập cổng thuế (để tab cổng mở), rồi bấm "Kiểm tra đăng nhập".');
    if (lastDiag) log('Thông tin chẩn đoán:\n' + lastDiag, 'err');
    return null;
  }
  const p = decodeJwt(token);
  if (p && p.exp && p.exp * 1000 < Date.now()) {
    setLoginButton(false);
    setStatus(el, 'Phiên đăng nhập đã hết hạn', 'err');
    guide('Phiên đăng nhập đã hết hạn — đăng nhập lại cổng thuế, rồi bấm "Kiểm tra đăng nhập".');
    return null;
  }
  setLoginButton(true);
  // Đăng nhập được rồi: xóa các dòng "chẩn đoán" cũ trong nhật ký (khi không đang tải)
  if (lastDiag && !$('btnStart').disabled) $('log').textContent = '';
  lastDiag = '';
  const who = p ? (p.sub || p.username || '') : '';
  let exp = '';
  if (p && p.exp) {
    const t = new Date(p.exp * 1000);
    exp = ` · hết hạn ${pad(t.getHours())}:${pad(t.getMinutes())} ${fmtDate(t)}`;
  }
  setStatus(el, `${who ? 'MST ' + who : 'Đã đăng nhập'}${exp}`, 'ok');
  // Hướng dẫn bước tiếp theo, hiện ngay cạnh nút "Bắt đầu tải" (khi không đang tải)
  if (!$('btnStart').disabled) setStatus($('summary'), 'Đã đăng nhập — thao tác lần lượt Bước 1 → Bước 3, rồi bấm Bắt đầu tải.', 'ok');
  return token;
}

// ---------- Gọi API ----------
// Ở bước có captcha (máy tính tiền), cổng có thể trả 401 khi mã captcha bị từ chối,
// dù phiên đăng nhập vẫn còn. Hàm này kiểm tra lại phiên bằng 1 lệnh không cần captcha.
async function sessionStillValid(token) {
  const d = fmtDate(new Date());
  try {
    await apiGet(`/query/invoices/sold?sort=${SORT}&size=1&search=tdlap=ge=${d}T00:00:00;tdlap=le=${d}T23:59:59`, token, false, '', null, true);
    return true;
  } catch (err) {
    return !(err instanceof AuthError);
  }
}

// Lỗi 401 ở bước có captcha: phiên còn -> coi là captcha bị từ chối; phiên hết -> báo hết phiên thật
async function captchaAuthCheck(err, token) {
  if (!(err instanceof AuthError)) return err;
  if (await sessionStillValid(token)) {
    return new Error('Cổng từ chối yêu cầu (401) dù phiên đăng nhập còn hạn — thường do mã captcha sai/hết hạn'
      + (err.detail ? ` [cổng trả về: ${err.detail}]` : ''));
  }
  throw err;
}

// ---------- Gửi yêu cầu từ NGAY TRONG TAB CỔNG (dùng cho các bước có captcha) ----------
// Cổng gắn mã captcha với cookie phiên của trang cổng. Yêu cầu gửi từ trang tiện ích không mang
// cookie đó nên cổng báo "Mã captcha không đúng". Chạy trong tab cổng thì giống hệt khi bấm trên cổng.
function portalFetchInPage(url, headers, binary) { // hàm này chạy BÊN TRONG tab cổng
  return fetch(url, { headers, credentials: 'include' }).then(async (res) => {
    const out = { status: res.status, ok: res.ok };
    if (res.ok && binary) {
      const buf = new Uint8Array(await res.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      out.b64 = btoa(s);
    } else {
      out.text = await res.text();
    }
    return out;
  }).catch((e) => ({ status: 0, error: String((e && e.message) || e) }));
}

async function apiGetPortal(path, token, binary, action, extraHeaders) {
  const tabs = await chrome.tabs.query({ url: PORTAL });
  if (!tabs.length) {
    throw new Error('Cần mở tab cổng hoadondientu.gdt.gov.vn (đã đăng nhập, để nguyên tab) cho bước có captcha');
  }
  const headers = {
    Accept: binary ? '*/*' : 'application/json, text/plain, */*',
    'Accept-Language': 'vi',
    'End-Point': END_POINT,
    'request-id': crypto.randomUUID(),
    ...(extraHeaders || {}),
  };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (action) headers.Action = encodeURIComponent(action);
  let res;
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: tabs[0].id }, world: 'MAIN', func: portalFetchInPage, args: [API + path, headers, !!binary],
    });
    res = r && r.result;
  } catch (e) {
    throw new Error('Không chạy được trong tab cổng: ' + e.message + ' (tải lại tab cổng rồi thử lại)');
  }
  if (!res || res.status === 0) throw new Error('Lỗi kết nối trong tab cổng: ' + ((res && res.error) || 'không rõ'));
  if (res.status === 401) {
    const err = new AuthError('Phiên đăng nhập hết hạn (401). Hãy đăng nhập lại cổng.');
    err.detail = (res.text || '').replace(/\s+/g, ' ').slice(0, 200);
    throw err;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}${res.text ? ': ' + res.text.slice(0, 200) : ''}`);
  if (binary) {
    const bin = atob(res.b64 || '');
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return JSON.parse(res.text);
}

async function apiGet(path, token, binary, action, extraHeaders, noRetry) {
  const maxAttempts = noRetry ? 1 : 3;
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      const headers = {
        Accept: binary ? '*/*' : 'application/json, text/plain, */*',
        'Accept-Language': 'vi',
        'End-Point': END_POINT,
        'request-id': crypto.randomUUID(),
        ...(extraHeaders || {}),
      };
      if (token) headers.Authorization = 'Bearer ' + token;
      if (action) headers.Action = encodeURIComponent(action);
      res = await fetch(API + path, { headers, credentials: 'include' });
    } catch (e) {
      if (attempt >= maxAttempts) throw new Error('Lỗi kết nối: ' + e.message);
      await sleep(1500 * attempt);
      continue;
    }
    if (res.status === 401) {
      let detail = '';
      try { detail = (await res.text()).replace(/\s+/g, ' ').slice(0, 200); } catch { /* bỏ qua */ }
      const err = new AuthError('Phiên đăng nhập hết hạn (401). Hãy đăng nhập lại cổng.');
      err.detail = detail;
      throw err;
    }
    if (res.ok) return binary ? new Uint8Array(await res.arrayBuffer()) : res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= maxAttempts) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 200); } catch { /* bỏ qua */ }
      throw new Error(`HTTP ${res.status}${detail ? ': ' + detail : ''}`);
    }
    await sleep(2000 * attempt);
  }
}

// ---------- Chia khoảng ngày theo tháng ----------
function splitByMonth(from, to) {
  const out = [];
  let s = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (s <= to) {
    let e = new Date(s.getFullYear(), s.getMonth() + 1, 0);
    if (e > to) e = new Date(to.getFullYear(), to.getMonth(), to.getDate());
    out.push([s, e]);
    s = new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1);
  }
  return out;
}

// Các nguồn tra cứu theo loại hóa đơn.
// Hóa đơn máy tính tiền (sco-query): cổng yêu cầu captcha khi tìm kiếm,
// công cụ hiện ảnh captcha để NGƯỜI DÙNG tự nhập, rồi tự tải phần còn lại.
function buildSources(kind, useQuery, useSco) {
  const src = [];
  const label = kind === 'sold' ? 'bán ra' : 'mua vào';
  if (useSco) {
    src.push({ name: 'Máy tính tiền', base: 'sco-query', filter: '', captcha: true,
      action: `Tìm kiếm (hóa đơn máy tính tiền ${label})` });
  }
  if (useQuery) {
    if (kind === 'sold') {
      src.push({ name: 'HĐĐT', base: 'query', filter: '', action: 'Tìm kiếm (hóa đơn bán ra)' });
    } else {
      src.push({ name: 'HĐĐT đã cấp mã', base: 'query', filter: ';ttxly==5', action: 'Tìm kiếm (hóa đơn mua vào)' });
      src.push({ name: 'HĐĐT không mã', base: 'query', filter: ';ttxly==6', action: 'Tìm kiếm (hóa đơn mua vào)' });
    }
  }
  return src;
}

// ---------- Captcha (người dùng tự nhập) ----------
class SkipError extends Error {}
let captchaResolve = null;
let captchaKey = '';
let captchaImgUrl = '';

// Ảnh captcha của cổng chỉ có hiệu lực một lúc (trên cổng ảnh tự đổi). Để lâu chưa nhập thì tự đổi ảnh mới.
const CAPTCHA_REFRESH_MS = 50000;
let captchaTimer = null;

async function loadCaptchaImage(auto) {
  // Xóa mã của ảnh cũ ngay: nếu tải ảnh mới lỗi, người dùng không thể gửi mã theo ảnh cũ
  captchaKey = '';
  $('capImg').removeAttribute('src');
  $('capInput').value = '';
  $('capErr').textContent = '';
  clearTimeout(captchaTimer);
  try {
    const d = await apiGetPortal('/captcha', null, false, '', null);
    captchaKey = d.key;
    if (captchaImgUrl) URL.revokeObjectURL(captchaImgUrl);
    captchaImgUrl = URL.createObjectURL(new Blob([d.content], { type: 'image/svg+xml' }));
    $('capImg').src = captchaImgUrl;
    if (auto === true) $('capErr').textContent = 'Ảnh cũ đã quá thời gian nên công cụ tự đổi ảnh mới — nhập mã trong ảnh này.';
    // Chưa nhập sau một lúc -> tự đổi ảnh (chỉ khi khung captcha còn mở)
    captchaTimer = setTimeout(() => { if (captchaResolve) loadCaptchaImage(true); }, CAPTCHA_REFRESH_MS);
  } catch (e) {
    $('capErr').textContent = 'Không tải được ảnh captcha: ' + e.message + ' — bấm "Đổi ảnh khác" để thử lại.';
  }
  $('capInput').focus();
}

function askCaptcha(label, note) {
  return new Promise((resolve) => {
    captchaResolve = resolve;
    $('capLabel').textContent = label;
    $('capNote').textContent = note || '';
    $('capBox').hidden = false;
    $('capBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.title = '⚠ Nhập captcha — Tải hàng loạt hóa đơn điện tử từ Cổng thuế';
    loadCaptchaImage();
  });
}

function finishCaptcha(value) {
  clearTimeout(captchaTimer);
  $('capBox').hidden = true;
  document.title = 'Tải hàng loạt hóa đơn điện tử từ Cổng thuế';
  const r = captchaResolve;
  captchaResolve = null;
  if (r) r(value);
}

function submitCaptcha() {
  const v = $('capInput').value.trim();
  if (!v) { $('capErr').textContent = 'Nhập mã captcha trước khi xác nhận.'; return; }
  if (!captchaKey) { $('capErr').textContent = 'Chưa có ảnh captcha, bấm "Đổi ảnh khác".'; return; }
  finishCaptcha({ ckey: captchaKey, cvalue: v });
}

function buildSearch(source, from, to) {
  return `tdlap=ge=${fmtDate(from)}T00:00:00;tdlap=le=${fmtDate(to)}T23:59:59${source.filter}`;
}

// ---------- Danh sách tổng hợp (nút "Xuất hóa đơn" trên cổng) ----------
// Bán ra: /export-excel ; Mua vào: /export-excel-sold?type=purchase (đúng như cổng đang gọi)
async function exportListExcel(token, kind, source, from, to) {
  const label = kind === 'sold' ? 'bán ra' : 'mua vào';
  const action = source.base === 'sco-query'
    ? `Xuất hóa đơn (hóa đơn máy tính tiền ${label})`
    : `Xuất hóa đơn (hóa đơn ${label})`;
  let path = kind === 'sold'
    ? `/${source.base}/invoices/export-excel?sort=${SORT}&search=${buildSearch(source, from, to)}`
    : `/${source.base}/invoices/export-excel-sold?sort=${SORT}&search=${buildSearch(source, from, to)}&type=purchase`;

  const check = (bytes) => {
    if (bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) return bytes; // file .xlsx (ZIP)
    const head = new TextDecoder().decode(bytes.subarray(0, 200)).trim();
    throw new Error('Cổng không trả về file Excel: ' + head.slice(0, 120));
  };

  if (!source.captcha) return check(await apiGet(path, token, true, action));

  // Máy tính tiền: cổng yêu cầu captcha cho cả thao tác xuất danh sách
  for (let tries = 0; tries < 3; tries++) {
    const note = tries ? 'Mã vừa rồi không được chấp nhận (sai hoặc hết hạn), vui lòng nhập lại.' : '';
    const cap = await askCaptcha(`Xuất danh sách ${source.name} ${label} ${fmtDate(from)} - ${fmtDate(to)}`, note);
    if (!cap) throw new SkipError('Bỏ qua (không nhập captcha)');
    const capPath = `${path}&ckey=${encodeURIComponent(cap.ckey)}&cvalue=${encodeURIComponent(cap.cvalue)}`;
    try {
      return check(await apiGetPortal(capPath, token, true, action, cap));
    } catch (e0) {
      const err = await captchaAuthCheck(e0, token); // hết phiên thật thì ném ra, dừng hẳn
      log(`Captcha không được chấp nhận: ${err.message}`, 'err');
      if (tries >= 2) throw new Error('Đã thử 3 lần không được, bỏ qua');
    }
  }
  throw new Error('Đã thử 3 lần không được, bỏ qua');
}

// ---------- Đọc file Excel "Xuất hóa đơn" của cổng thành danh sách hóa đơn ----------
// Dòng tiêu đề có: Ký hiệu mẫu số | Ký hiệu hóa đơn | Số hóa đơn | Ngày lập | MST người bán/... | ...
// Cột được nhận theo TÊN tiêu đề (không theo vị trí), vì file mua vào / bán ra / máy tính tiền xếp cột khác nhau.
function xlsxCellsToRows(sheetXml, shared) {
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const colIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const rows = [];
  for (const m of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of m[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = (c[1].match(/\br="([A-Z]+)\d+"/) || [])[1];
      if (!ref) continue;
      const type = (c[1].match(/\bt="(\w+)"/) || [])[1];
      const body = c[2] || '';
      const v = body.match(/<v>([\s\S]*?)<\/v>/);
      let val = '';
      if (type === 's' && v) val = shared[+v[1]] ?? '';
      else if (type === 'inlineStr') val = unesc([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
      else if (v) val = unesc(v[1]);
      row[colIndex(ref)] = String(val).trim();
    }
    rows.push(row);
  }
  return rows;
}

async function parsePortalInvoiceExcel(bytes, source) {
  const files = await readZip(bytes);
  const text = (n) => { const f = files.find((x) => x.name === n); return f ? new TextDecoder().decode(f.data) : ''; };
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => unesc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const sheetName = files.map((f) => f.name).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!sheetName) throw new Error('File Excel của cổng không có trang tính');
  const rows = xlsxCellsToRows(text(sheetName), shared);

  // So khớp tiêu đề không phân biệt dấu (hóa/hoá, chữ hoa/thường)
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  const want = {
    khmshdon: (h) => h === 'ky hieu mau so', khhdon: (h) => h === 'ky hieu hoa don', shdon: (h) => h === 'so hoa don',
    tdlap: (h) => h === 'ngay lap', nbmst: (h) => h.startsWith('mst nguoi ban'), nbten: (h) => h.startsWith('ten nguoi ban'),
    nmmst: (h) => h.startsWith('mst nguoi mua'), nmten: (h) => h.startsWith('ten nguoi mua'),
    tgtcthue: (h) => h === 'tong tien chua thue', tgtthue: (h) => h === 'tong tien thue', tgtttbso: (h) => h === 'tong tien thanh toan',
    tthai: (h) => h === 'trang thai hoa don',
  };
  const headerIdx = rows.findIndex((r) => r && r.some((c) => norm(c) === 'ky hieu hoa don'));
  if (headerIdx < 0) throw new Error('Không nhận ra dòng tiêu đề trong file Excel của cổng');
  const col = {};
  rows[headerIdx].forEach((h, i) => { const n = norm(h); for (const [k, f] of Object.entries(want)) if (col[k] === undefined && f(n)) col[k] = i; });
  for (const k of ['khmshdon', 'khhdon', 'shdon', 'nbmst']) if (col[k] === undefined) throw new Error('File Excel của cổng thiếu cột ' + k);

  const intText = (v) => String(v || '').replace(/\.0+$/, '');
  const num = (v) => (v === undefined || v === '' ? '' : Number(v));
  const isoDate = (v) => { const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T00:00:00` : v; };
  const out = [];
  for (const r of rows.slice(headerIdx + 1)) {
    if (!r || !r[col.khhdon] || !r[col.shdon]) continue;
    out.push({
      khmshdon: intText(r[col.khmshdon]), khhdon: r[col.khhdon], shdon: intText(r[col.shdon]), nbmst: r[col.nbmst],
      tdlap: isoDate(r[col.tdlap]), nbten: r[col.nbten] || '', nmmst: r[col.nmmst] || '', nmten: r[col.nmten] || '',
      tgtcthue: num(r[col.tgtcthue]), tgtthue: num(r[col.tgtthue]), tgtttbso: num(r[col.tgtttbso]), tthai: r[col.tthai] || '',
      _base: source.base, _src: source.name,
    });
  }
  return out;
}

// Máy tính tiền: lấy danh sách qua file Excel "Xuất hóa đơn" (1 captcha/lần xuất).
// Nếu số dòng đọc được là số tròn (bội số 500) thì có thể cổng đã giới hạn số dòng khi xuất:
// tự chia đôi khoảng ngày và xuất lại từng nửa để không bị thiếu hóa đơn.
const CAP_STEP = 500;
async function listScoViaExcel(token, kind, src, from, to, delay) {
  const xlsx = await exportListExcel(token, kind, src, from, to);
  const rows = await parsePortalInvoiceExcel(xlsx, src);
  const range = `${fmtDate(from)} - ${fmtDate(to)}`;
  const days = Math.round((to - from) / 86400000);
  const capped = rows.length > 0 && rows.length % CAP_STEP === 0;
  if (capped && days >= 1 && !stopRequested) {
    log(`${src.name} ${range}: đọc được đúng ${rows.length} hóa đơn (số tròn) — có thể cổng giới hạn số dòng khi xuất Excel. `
      + 'Tự chia đôi khoảng ngày để lấy đủ (cần nhập thêm captcha).', 'err');
    const mid = new Date(from.getFullYear(), from.getMonth(), from.getDate() + Math.floor(days / 2));
    const next = new Date(mid.getFullYear(), mid.getMonth(), mid.getDate() + 1);
    await sleep(delay);
    const a = await listScoViaExcel(token, kind, src, from, mid, delay);
    await sleep(delay);
    const b = await listScoViaExcel(token, kind, src, next, to, delay);
    return { rows: [...a.rows, ...b.rows], files: [...a.files, ...b.files] };
  }
  if (capped) {
    log(`${src.name} ${range}: đọc được đúng ${rows.length} hóa đơn trong 1 ngày — có thể chưa đủ; hãy đối chiếu với cổng.`, 'err');
  }
  return { rows, files: rows.length ? [{ xlsx, from, to }] : [] };
}

async function listInvoices(token, kind, source, from, to, delay = 300) {
  const search = buildSearch(source, from, to);
  const range = `${fmtDate(from)} - ${fmtDate(to)}`;
  const all = [];
  let state = '';
  let cap = null;
  let capTries = 0;
  for (let page = 0; page < 1000; page++) {
    if (stopRequested) break;
    let path = `/${source.base}/invoices/${kind}?sort=${SORT}&size=${PAGE_SIZE}&search=${search}`;
    if (state) path += `&state=${encodeURIComponent(state)}`;
    let data;
    if (source.captcha) {
      if (!cap) {
        const note = capTries ? 'Mã vừa rồi không được chấp nhận (sai hoặc hết hạn), vui lòng nhập lại.' : '';
        cap = await askCaptcha(`${source.name} ${kind === 'sold' ? 'bán ra' : 'mua vào'} ${fmtDate(from)} - ${fmtDate(to)}${page ? ` (trang ${page + 1})` : ''}`, note);
        if (!cap) throw new SkipError('Bỏ qua (không nhập captcha)');
      }
      const capPath = `${path}&ckey=${encodeURIComponent(cap.ckey)}&cvalue=${encodeURIComponent(cap.cvalue)}`;
      try {
        data = await apiGetPortal(capPath, token, false, page === 0 ? source.action : '', cap);
      } catch (e0) {
        const err = await captchaAuthCheck(e0, token); // hết phiên thật thì ném ra, dừng hẳn
        capTries++;
        cap = null;
        if (capTries >= 3) throw new Error(`${err.message} — đã thử 3 lần, bỏ qua ${source.name} tháng này`);
        log(`Captcha không được chấp nhận: ${err.message}`, 'err');
        page--; // nhập lại captcha cho đúng trang này
        continue;
      }
    } else {
      data = await apiGet(path, token, false, page === 0 ? source.action : '');
    }
    const rows = data.datas || [];
    rows.forEach((r) => all.push({ ...r, _base: source.base, _src: source.name }));
    state = data.state;
    // Tiến độ lấy danh sách (tháng nhiều hóa đơn phải lật nhiều trang, tránh tưởng bị treo)
    setStatus($('summary'), `Đang lấy danh sách ${source.name} ${range}: trang ${page + 1}, đã có ${all.length} hóa đơn...`);
    if (!state || rows.length < PAGE_SIZE) break;
    await sleep(Math.max(300, delay));
  }
  return all;
}

// ---------- Tải XML ----------
function invoiceName(inv) {
  return safe(`${inv.khmshdon ?? ''}${inv.khhdon ?? ''}_${inv.shdon ?? ''}_${inv.nbmst ?? ''}`);
}

class NoXmlError extends Error {}

function invoiceQuery(inv) {
  return new URLSearchParams({
    nbmst: inv.nbmst ?? '',
    khhdon: inv.khhdon ?? '',
    shdon: String(inv.shdon ?? ''),
    khmshdon: String(inv.khmshdon ?? ''),
  });
}

async function fetchInvoiceXml(token, inv, kind) {
  // Cổng chỉ cho xuất XML khi hóa đơn có hồ sơ gốc (trường hsgoc)
  if ('hsgoc' in inv && !inv.hsgoc) throw new NoXmlError('Không tồn tại hồ sơ gốc (cổng không lưu XML)');
  const q = invoiceQuery(inv);
  const label = kind === 'sold' ? 'bán ra' : 'mua vào';
  const action = inv._base === 'sco-query' ? `Xuất xml (hóa đơn máy tính tiền ${label})` : `Xuất xml (hóa đơn ${label})`;
  const bytes = await apiGet(`/${inv._base}/invoices/export-xml?${q}`, token, true, action);
  if (isZip(bytes)) {
    const entries = await readZip(bytes);
    const xmls = entries.filter((e) => /\.xml$/i.test(e.name));
    const main = xmls.find((e) => /invoice\.xml$/i.test(e.name)) || xmls[0];
    if (!main) throw new Error('Gói tải về không chứa file XML');
    return { xml: main.data, mainName: main.name, extras: entries.filter((x) => x !== main) };
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 200)).trim();
  if (head.startsWith('<')) return { xml: bytes, mainName: 'invoice.xml', extras: [] };
  throw new Error('Phản hồi không phải XML: ' + head.slice(0, 120));
}

// ---------- Bản xem HTML có sẵn trong gói tải XML của cổng ----------
// Trả về danh sách file cần đưa vào ZIP (thư mục XemHoaDon), hoặc null nếu gói của cổng không có HTML.
// - HTML tự chứa (không gọi file khác)  -> XemHoaDon/<tên>.html
// - HTML cần file đi kèm (js, css, xml...) -> giữ nguyên bộ file trong XemHoaDon/<tên>/
function portalViewFiles(name, xml, mainName, extras) {
  const htmls = extras.filter((x) => /\.html?$/i.test(x.name));
  if (!htmls.length) return null;
  const base = (p) => p.split('/').pop();
  const others = extras.filter((x) => !htmls.includes(x));
  const htmlText = new TextDecoder().decode(htmls[0].data);
  const needsSiblings = htmls.length > 1
    || others.some((o) => htmlText.includes(base(o.name)))
    || htmlText.includes(base(mainName));
  if (!needsSiblings) return [{ name: `XemHoaDon/${name}.html`, data: htmls[0].data }];
  // Giữ tên file riêng biệt: 2 file cùng tên (ở 2 thư mục khác nhau trong gói) không được đè lên nhau
  const used = new Set();
  const uniq = (n) => {
    let out = safe(n);
    const dot = out.lastIndexOf('.');
    const stem = dot > 0 ? out.slice(0, dot) : out;
    const ext = dot > 0 ? out.slice(dot) : '';
    for (let i = 2; used.has(out.toLowerCase()); i++) out = `${stem}_${i}${ext}`;
    used.add(out.toLowerCase());
    return out;
  };
  const files = [{ name: `XemHoaDon/${name}/${uniq(base(mainName))}`, data: xml }];
  for (const x of extras) files.push({ name: `XemHoaDon/${name}/${uniq(base(x.name))}`, data: x.data });
  return files;
}

// ---------- Hóa đơn không có XML: lấy dữ liệu chi tiết, dựng bản HTML ----------
async function fetchInvoiceDetail(token, inv, kind) {
  const label = kind === 'sold' ? 'bán ra' : 'mua vào';
  const action = inv._base === 'sco-query' ? `Xem hóa đơn (hóa đơn máy tính tiền ${label})` : `Xem hóa đơn (hóa đơn ${label})`;
  return apiGet(`/${inv._base}/invoices/detail?${invoiceQuery(inv)}`, token, false, action);
}

const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNum = (v) => {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('vi-VN', { maximumFractionDigits: 4 }) : String(v);
};
const fmtRate = (it) => {
  if (it.ltsuat) return it.ltsuat;
  if (it.tsuat === null || it.tsuat === undefined || it.tsuat === '') return '';
  const n = Number(it.tsuat);
  if (!Number.isFinite(n)) return String(it.tsuat);
  return `${Math.round((n <= 1 ? n * 100 : n) * 100) / 100}%`;
};
const fmtDay = (v) => {
  const d = v ? new Date(v) : null;
  return d && !isNaN(d) ? fmtDate(d) : (v || '');
};

// ---------- Đọc file XML hóa đơn (chuẩn TT78) thành dữ liệu để dựng HTML ----------
function parseInvoiceXml(bytes) {
  let text = new TextDecoder('utf-8').decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('File XML không đọc được');
  const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
  const child = (el, path) => path.split('/').reduce((n, name) => (n ? kids(n, name)[0] : null), el);
  const txt = (el, path) => { const n = child(el, path); return n ? n.textContent.trim() : ''; };
  const num = (el, path) => { const v = txt(el, path); return v === '' ? '' : Number(v); };
  const deep = (el, name) => (el ? el.getElementsByTagNameNS('*', name)[0] || null : null);

  const hdon = doc.documentElement.localName === 'HDon' ? doc.documentElement : deep(doc, 'HDon');
  const dl = child(hdon, 'DLHDon') || deep(doc, 'DLHDon');
  if (!dl) throw new Error('Không phải file XML hóa đơn (thiếu DLHDon)');
  const tt = child(dl, 'TTChung');
  const nd = child(dl, 'NDHDon');
  const nb = child(nd, 'NBan');
  const nm = child(nd, 'NMua');
  const toan = child(nd, 'TToan');

  const items = kids(child(nd, 'DSHHDVu'), 'HHDVu').map((h) => ({
    stt: num(h, 'STT'), tchat: num(h, 'TChat'), mhhdvu: txt(h, 'MHHDVu'), ten: txt(h, 'THHDVu'),
    dvtinh: txt(h, 'DVTinh'), sluong: num(h, 'SLuong'), dgia: num(h, 'DGia'),
    stckhau: num(h, 'STCKhau'), ltsuat: txt(h, 'TSuat'), thtien: num(h, 'ThTien'),
  }));
  const taxRates = kids(child(toan, 'THTTLTSuat'), 'LTSuat').map((l) => ({
    tsuat: txt(l, 'TSuat'), thtien: num(l, 'ThTien'), tthue: num(l, 'TThue'),
  }));

  // Hóa đơn liên quan (thay thế / điều chỉnh)
  const lq = child(tt, 'TTHDLQuan');
  let related = '';
  if (lq) {
    const kindText = { 1: 'Thay thế cho', 2: 'Điều chỉnh cho' }[txt(lq, 'TCHDon')] || 'Liên quan tới';
    related = `${kindText} hóa đơn mẫu ${txt(lq, 'KHMSHDCLQuan')}, ký hiệu ${txt(lq, 'KHHDCLQuan')}, số ${txt(lq, 'SHDCLQuan')}`
      + (txt(lq, 'NLHDCLQuan') ? `, ngày ${fmtDay(txt(lq, 'NLHDCLQuan'))}` : '')
      + (txt(lq, 'GChu') ? ` — ${txt(lq, 'GChu')}` : '');
  }
  const signNb = deep(child(child(hdon, 'DSCKS'), 'NBan'), 'SigningTime');

  return {
    thdon: txt(tt, 'THDon'), khmshdon: txt(tt, 'KHMSHDon'), khhdon: txt(tt, 'KHHDon'), shdon: txt(tt, 'SHDon'),
    tdlap: txt(tt, 'NLap'), dvtte: txt(tt, 'DVTTe'), tgia: txt(tt, 'TGia'), thtttoan: txt(tt, 'HTTToan'),
    mhdon: txt(hdon, 'MCCQT'),
    nbten: txt(nb, 'Ten'), nbmst: txt(nb, 'MST'), nbdchi: txt(nb, 'DChi'), nbsdthoai: txt(nb, 'SDThoai'),
    nbstkhoan: txt(nb, 'STKNHang'), nbtnhang: txt(nb, 'TNHang'),
    nmten: txt(nm, 'Ten'), nmmst: txt(nm, 'MST'), nmdchi: txt(nm, 'DChi'), nmtnmua: txt(nm, 'HVTNMHang'),
    nmstkhoan: txt(nm, 'STKNHang'),
    hdhhdvu: items,
    tgtcthue: num(toan, 'TgTCThue'), tgtthue: num(toan, 'TgTThue'), ttcktmai: num(toan, 'TTCKTMai'),
    tgtttbso: num(toan, 'TgTTTBSo'), tgtttbchu: txt(toan, 'TgTTTBChu'),
    _taxRates: taxRates, _related: related,
    _signTime: signNb ? signNb.textContent.trim() : '',
  };
}

const NOTE_NO_XML = 'Bản thể hiện dữ liệu hóa đơn lấy từ cổng hoadondientu.gdt.gov.vn (chức năng Xem hóa đơn). '
  + 'Hóa đơn này cổng không lưu file XML gốc có chữ ký số; dùng để đối chiếu, tra cứu.';
const noteFromXml = (file) => `Bản thể hiện để xem/in, dựng tự động từ file XML gốc "${file}". `
  + 'Chứng từ có giá trị pháp lý là file XML có chữ ký số, không phải bản HTML này.';
const TCHAT = { 2: 'Khuyến mại', 3: 'Chiết khấu thương mại', 4: 'Ghi chú, diễn giải' };

// Dựng bản thể hiện HTML từ dữ liệu hóa đơn (mọi giá trị đều được escape)
function renderInvoiceHtml(d, note = NOTE_NO_XML) {
  const e = escHtml;
  const items = Array.isArray(d.hdhhdvu) ? [...d.hdhhdvu].sort((a, b) => (Number(a.stt) || 0) - (Number(b.stt) || 0)) : [];
  const row = (k, v) => (v === undefined || v === null || v === '' ? '' : `<tr><th>${k}</th><td>${e(v)}</td></tr>`);
  const tag = (it) => (TCHAT[it.tchat] ? ` <i class="tc">(${TCHAT[it.tchat]})</i>` : '');
  const rates = Array.isArray(d._taxRates) ? d._taxRates.filter((r) => r.tsuat || r.thtien || r.tthue) : [];
  const rateTable = rates.length > 1
    ? `<table class="items box rates"><thead><tr><th>Thuế suất</th><th>Tiền chưa thuế</th><th>Tiền thuế</th></tr></thead><tbody>${
      rates.map((r) => `<tr><td class="c">${e(r.tsuat)}</td><td class="r">${e(fmtNum(r.thtien))}</td><td class="r">${e(fmtNum(r.tthue))}</td></tr>`).join('')
    }</tbody></table>` : '';
  const itemRows = items.map((it, i) => `<tr>
      <td class="c">${e(it.stt ?? i + 1)}</td><td>${e(it.ten)}${tag(it)}</td><td class="c">${e(it.dvtinh)}</td>
      <td class="r">${e(fmtNum(it.sluong))}</td><td class="r">${e(fmtNum(it.dgia))}</td>
      <td class="r">${e(fmtNum(it.stckhau))}</td><td class="c">${e(fmtRate(it))}</td>
      <td class="r">${e(fmtNum(it.thtien))}</td></tr>`).join('');
  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8">
<title>${e(`${d.khmshdon ?? ''}${d.khhdon ?? ''} - ${d.shdon ?? ''}`)}</title>
<style>
body{font:14px/1.5 "Times New Roman",serif;max-width:900px;margin:20px auto;padding:0 16px;color:#111}
.note{background:#fff8e6;border:1px solid #e8a317;padding:8px 12px;font:13px Arial,sans-serif;margin-bottom:16px}
h1{text-align:center;font-size:20px;margin:8px 0}.sub{text-align:center;margin-bottom:12px}
table{border-collapse:collapse;width:100%}.info th{text-align:left;width:190px;font-weight:normal;color:#444;padding:2px 0}
.info td{padding:2px 0}.box{border-top:1px solid #999;padding-top:8px;margin-top:8px}
.items th,.items td{border:1px solid #777;padding:4px 6px}.items th{background:#f0f0f0}
.c{text-align:center}.r{text-align:right}.tot th{text-align:right;font-weight:normal;padding:2px 8px}.tot td{text-align:right;width:180px}
.tc{color:#666;font-size:12px}.rates{width:60%;margin-left:auto}.rel{text-align:center;color:#a33;margin-bottom:8px}
.sign{margin-top:16px;color:#2b6a2b;font:13px Arial,sans-serif}
@media print{.note{display:none}}
</style></head><body>
<div class="note">${e(note)}</div>
<h1>${e(d.thdon || 'HÓA ĐƠN')}</h1>
<div class="sub">Ký hiệu mẫu số: <b>${e(d.khmshdon)}</b> &nbsp; Ký hiệu: <b>${e(d.khhdon)}</b> &nbsp; Số: <b>${e(d.shdon)}</b><br>
Ngày lập: ${e(fmtDay(d.tdlap || d.nlap))}${d.mhdon ? ` &nbsp; Mã CQT: ${e(d.mhdon)}` : ''}</div>
${d._related ? `<div class="rel">${e(d._related)}</div>` : ''}
<table class="info box">
${row('Đơn vị bán hàng', d.nbten)}${row('Mã số thuế', d.nbmst)}${row('Địa chỉ', d.nbdchi)}
${row('Điện thoại', d.nbsdthoai)}${row('Số tài khoản', d.nbstkhoan)}${row('Ngân hàng', d.nbtnhang)}
</table>
<table class="info box">
${row('Họ tên người mua', d.nmtnmua)}${row('Đơn vị mua hàng', d.nmten)}${row('Mã số thuế', d.nmmst)}
${row('Địa chỉ', d.nmdchi)}${row('Số tài khoản', d.nmstkhoan)}${row('Hình thức thanh toán', d.thtttoan || d.httttoan)}
${row('Đơn vị tiền tệ', d.dvtte)}${d.tgia && Number(d.tgia) !== 1 ? row('Tỷ giá', fmtNum(d.tgia)) : ''}
</table>
<table class="items box"><thead><tr><th>STT</th><th>Tên hàng hóa, dịch vụ</th><th>ĐVT</th><th>Số lượng</th>
<th>Đơn giá</th><th>Chiết khấu</th><th>Thuế suất</th><th>Thành tiền chưa thuế</th></tr></thead>
<tbody>${itemRows || '<tr><td colspan="8" class="c">(Không có dòng hàng hóa)</td></tr>'}</tbody></table>
${rateTable}
<table class="tot box">
<tr><th>Tổng tiền chưa thuế:</th><td>${e(fmtNum(d.tgtcthue))}</td></tr>
${d.ttcktmai ? `<tr><th>Chiết khấu thương mại:</th><td>${e(fmtNum(d.ttcktmai))}</td></tr>` : ''}
<tr><th>Tiền thuế GTGT:</th><td>${e(fmtNum(d.tgtthue))}</td></tr>
<tr><th><b>Tổng tiền thanh toán:</b></th><td><b>${e(fmtNum(d.tgtttbso))}</b></td></tr>
</table>
${d.tgtttbchu ? `<p><i>Số tiền viết bằng chữ: ${e(d.tgtttbchu)}</i></p>` : ''}
${d._signTime ? `<div class="sign">File XML gốc có chữ ký số của người bán (ký ngày ${e(fmtDay(d._signTime))})${d.mhdon ? ' và mã của cơ quan thuế' : ''}. Bản HTML này không kiểm tra tính hợp lệ của chữ ký.</div>` : ''}
</body></html>`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false }, (id) => {
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(id);
    });
  });
}

// ---------- Bảng kê CSV ----------
const STATUS = { 1: 'Mới', 2: 'Thay thế', 3: 'Điều chỉnh', 4: 'Đã bị thay thế', 5: 'Đã bị điều chỉnh', 6: 'Đã bị hủy' };
function buildCsv(rows) {
  const head = ['STT', 'Nguồn', 'Ký hiệu mẫu số', 'Ký hiệu HĐ', 'Số HĐ', 'Ngày lập', 'MST người bán', 'Tên người bán',
    'MST người mua', 'Tên người mua', 'Tiền chưa thuế', 'Tiền thuế', 'Tổng thanh toán', 'Trạng thái HĐ', 'Kết quả tải XML', 'Tên file',
    'Xem hóa đơn'];
  // Liên kết tới bản xem HTML (đường dẫn tương đối, dùng được sau khi giải nén ZIP).
  // Công thức do CÔNG CỤ tạo, chỉ từ tên file đã lọc ký tự (safe()), nên không đi qua bộ chặn công thức bên dưới.
  // HYPERLINK 1 tham số để không phụ thuộc dấu phân cách công thức (, hay ;) của Excel từng máy.
  const link = (p) => {
    if (!p || !/^[\w.\-\/À-ỹ]+$/.test(p)) return '';
    return { formula: `=HYPERLINK("${p.replace(/\//g, '\\')}")` };
  };
  const esc = (v) => {
    if (v && typeof v === 'object' && v.formula) return `"${v.formula.replace(/"/g, '""')}"`;
    let s = String(v ?? '');
    // Chống chèn công thức Excel (CSV injection): tên người bán/mua do bên ngoài nhập,
    // ô bắt đầu bằng = + - @ có thể bị Excel chạy như công thức. Số âm thật vẫn giữ nguyên.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head.join(',')];
  rows.forEach((r, i) => {
    const d = r.tdlap ? new Date(r.tdlap) : null;
    lines.push([
      i + 1, r._src, r.khmshdon, r.khhdon, r.shdon, d && !isNaN(d) ? fmtDate(d) : r.tdlap,
      r.nbmst, r.nbten, r.nmmst, r.nmten, r.tgtcthue, r.tgtthue, r.tgtttbso,
      STATUS[r.tthai] || r.tthai, r._result, r._file, link(r._view),
    ].map(esc).join(','));
  });
  return new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

// ---------- Chạy ----------
// Chỉ cho 1 lượt tải tại một thời điểm, kể cả khi mở nhiều tab công cụ (ví dụ nhấn lối tắt Desktop nhiều lần):
// 2 lượt chạy song song sẽ gọi cổng gấp đôi, dễ bị chặn 429 và ra file trùng.
async function start() {
  const locks = typeof navigator !== 'undefined' && navigator.locks;
  if (!locks) return runDownload();
  // Dự phòng: nếu trình duyệt không trả lời yêu cầu khóa trong 2 giây thì vẫn chạy bình thường,
  // để nút "Bắt đầu tải" không bao giờ bấm mà không có phản ứng.
  let entered = false;
  let abandoned = false;
  const locked = locks.request('hoadonxml-download', { ifAvailable: true }, async (lock) => {
    if (abandoned) return; // đã chạy theo đường dự phòng, không chạy lần 2
    entered = true;
    if (!lock) {
      setStatus($('summary'), 'Đang có một tab công cụ khác tải hóa đơn. Hãy đợi tab đó xong (hoặc bấm Dừng ở tab đó) rồi bấm lại.', 'err');
      return;
    }
    await runDownload();
  }).catch(() => { /* lỗi khóa: xử lý ở dưới */ });
  const timeout = new Promise((r) => setTimeout(() => r('timeout'), 2000));
  if ((await Promise.race([locked.then(() => 'done'), timeout])) === 'timeout' && !entered) {
    abandoned = true;
    return runDownload();
  }
  return locked;
}

async function runDownload() {
  $('log').textContent = '';
  setProgress(0, 0);
  const summary = $('summary');

  const fromVal = $('from').value;
  const toVal = $('to').value;
  if (!fromVal || !toVal) return setStatus(summary, 'Vui lòng chọn Từ ngày và Đến ngày.', 'err');
  const [fy, fm, fd] = fromVal.split('-').map(Number);
  const [ty, tm, td] = toVal.split('-').map(Number);
  const from = new Date(fy, fm - 1, fd);
  const to = new Date(ty, tm - 1, td);
  if (from > to) return setStatus(summary, 'Từ ngày phải nhỏ hơn hoặc bằng Đến ngày.', 'err');

  const kind = $('kind').value;
  const sources = buildSources(kind, $('srcQuery').checked, $('srcSco').checked);
  if (!sources.length) return setStatus(summary, 'Chọn ít nhất một nguồn hóa đơn.', 'err');

  const token = await checkAuth();
  if (!token) return setStatus(summary, 'Chưa đăng nhập.', 'err');

  const exportList = $('exportList').checked;
  const downloadXml = $('downloadXml').checked;
  if (!exportList && !downloadXml) return setStatus(summary, 'Chọn ít nhất một việc: tải XML hoặc tải danh sách tổng hợp.', 'err');
  // Tối thiểu 300 ms giữa các lượt tải để không gây quá tải cho cổng thuế
  const MIN_DELAY = 300;
  const delay = Math.max(MIN_DELAY, Number($('delay').value) || 0);
  if (Number($('delay').value) < MIN_DELAY) $('delay').value = MIN_DELAY;
  const kindLabel = kind === 'sold' ? 'BanRa' : 'MuaVao';
  const label = `${kindLabel}_${fileDate(from)}_${fileDate(to)}`;

  stopRequested = false;
  $('btnStart').disabled = true;
  $('btnStop').disabled = false;

  // Kết quả luôn gom vào file ZIP. Khoảng lớn: chia nhiều ZIP (mỗi ZIP tối đa PART_SIZE hóa đơn).
  // Bị dừng hoặc lỗi giữa chừng: lưu ngay phần đã tải thành ..._DoDang.zip.
  const PART_SIZE = 1000;
  const invoices = [];
  let zipFiles = [];
  let partNo = 0;
  let totalParts = 1;
  const savedZips = [];
  const processedSoFar = () => (downloadXml ? invoices.filter((r) => r._result) : invoices);
  const flushZip = async (suffix, withCsv) => {
    const files = zipFiles;
    zipFiles = [];
    const rows = withCsv ? processedSoFar() : [];
    if (rows.length) files.push({ name: `BangKe_${label}.csv`, data: new Uint8Array(await buildCsv(rows).arrayBuffer()) });
    if (!files.length) return null;
    partNo++;
    const partTag = totalParts > 1 ? `_Phan${partNo}of${totalParts}` : '';
    const fname = `HoaDonXML/HoaDon_${label}${partTag}${suffix}.zip`;
    setStatus($('summary'), `Đang nén và lưu ${fname.split('/').pop()}...`);
    await downloadBlob(await makeZipCompressed(files), fname);
    savedZips.push(fname.split('/').pop());
    return fname;
  };

  try {
    // Bước 1: lấy danh sách. Nhóm cần captcha (máy tính tiền) chạy trước,
    // để bạn nhập captcha ngay lúc đầu, sau đó công cụ tự chạy phần còn lại.
    const seen = new Set();
    let listFiles = 0;
    const months = splitByMonth(from, to);
    // Ghi rõ những gì sẽ tải, để người dùng kiểm tra đúng lựa chọn ở Bước 1–3
    const jobs = [downloadXml && 'file XML từng hóa đơn', exportList && 'danh sách tổng hợp (Excel)'].filter(Boolean).join(' + ');
    log(`Tải ${kind === 'sold' ? 'BÁN RA' : 'MUA VÀO'} ${fmtDate(from)} - ${fmtDate(to)} · Nguồn: ${sources.map((s) => s.name).join(', ')} · Nội dung: ${jobs}`, 'ok');
    if (sources.some((s) => s.captcha)) {
      log(`Hóa đơn máy tính tiền chạy TRƯỚC: cần nhập ${months.length} mã captcha (mỗi tháng 1 lần). Sau đó công cụ tự chạy.`);
    }
    const addRows = (rows) => {
      let added = 0;
      for (const r of rows) {
        const key = r.id || `${r.nbmst}|${r.khmshdon}|${r.khhdon}|${r.shdon}`;
        if (seen.has(key)) continue;
        seen.add(key);
        invoices.push(r);
        added++;
      }
      return added;
    };
    for (const src of sources) {
      for (const [s, e] of months) {
        if (stopRequested) break;
        const range = `${fmtDate(s)} - ${fmtDate(e)}`;

        // Máy tính tiền: lấy danh sách qua file Excel "Xuất hóa đơn" của cổng
        // (1 captcha/tháng, trả về toàn bộ, không phải lật trang — cổng từ chối captcha khi lật nhiều trang)
        if (src.captcha) {
          setStatus(summary, `Đang lấy danh sách ${src.name} ${range} (qua file Excel của cổng)...`);
          try {
            const { rows, files } = await listScoViaExcel(token, kind, src, s, e, delay);
            log(`${src.name} ${range}: ${addRows(rows)} hóa đơn`);
            if (exportList) {
              for (const f of files) {
                zipFiles.push({ name: `DanhSachTongHop/DS_${kindLabel}_${safe(src.name)}_${fileDate(f.from)}_${fileDate(f.to)}.xlsx`, data: f.xlsx });
                listFiles++;
              }
            }
          } catch (err) {
            if (err instanceof AuthError) throw err;
            log(`Lỗi lấy danh sách ${src.name} ${range}: ${err.message}`, 'err');
          }
          await sleep(delay);
          continue;
        }

        setStatus(summary, `Đang lấy danh sách ${src.name} ${range}...`);
        let count = 0;
        try {
          const rows = await listInvoices(token, kind, src, s, e, delay);
          count = rows.length;
          log(`${src.name} ${range}: ${addRows(rows)} hóa đơn`);
        } catch (err) {
          if (err instanceof AuthError) throw err;
          if (err instanceof SkipError) log(`${src.name} ${range}: ${err.message}`, 'err');
          else log(`Lỗi lấy danh sách ${src.name} ${range}: ${err.message}`, 'err');
        }
        await sleep(delay);

        // Danh sách tổng hợp (file Excel của cổng) — chỉ xuất khi tháng đó có hóa đơn
        if (exportList && count > 0 && !stopRequested) {
          setStatus(summary, `Đang xuất danh sách tổng hợp ${src.name} ${range}...`);
          try {
            const xlsx = await exportListExcel(token, kind, src, s, e);
            const fname = `DanhSachTongHop/DS_${kindLabel}_${safe(src.name)}_${fileDate(s)}_${fileDate(e)}.xlsx`;
            zipFiles.push({ name: fname, data: xlsx });
            listFiles++;
            log(`Đã xuất danh sách tổng hợp ${src.name} ${range}`, 'ok');
          } catch (err) {
            if (err instanceof AuthError) throw err;
            log(`Không xuất được danh sách tổng hợp ${src.name} ${range}: ${err.message}`, 'err');
          }
          await sleep(delay);
        }
      }
    }
    log(`Tổng cộng: ${invoices.length} hóa đơn`, 'ok');
    if (!invoices.length) {
      setStatus(summary, 'Không có hóa đơn nào trong khoảng thời gian đã chọn.');
      return;
    }

    // Bước 2: tải XML từng hóa đơn (có thể tắt nếu chỉ cần danh sách tổng hợp)
    const usedNames = new Set();
    let ok = 0;
    let htmlOk = 0;
    let htmlPortal = 0;
    let htmlBuilt = 0;
    let fail = 0;
    let inPart = 0;
    if (downloadXml) {
      totalParts = Math.max(1, Math.ceil(invoices.length / PART_SIZE));
      if (totalParts > 1) log(`Có ${invoices.length} hóa đơn: sẽ lưu thành ${totalParts} file ZIP (mỗi file tối đa ${PART_SIZE} hóa đơn).`);
    } else {
      log('Bỏ qua tải XML từng hóa đơn (theo tùy chọn).');
    }
    for (let i = 0; downloadXml && i < invoices.length; i++) {
      if (stopRequested) { log('Đã dừng theo yêu cầu.', 'err'); break; }
      const inv = invoices[i];
      let name = invoiceName(inv);
      for (let n = 2; usedNames.has(name); n++) name = `${invoiceName(inv)}_${n}`;
      usedNames.add(name);
      setStatus(summary, `Đang tải ${i + 1}/${invoices.length}: ${name}`);
      let xmlErr = null;
      try {
        const { xml, mainName, extras } = await fetchInvoiceXml(token, inv, kind);
        zipFiles.push({ name: `${name}.xml`, data: xml });
        // Bản xem HTML: ưu tiên lấy nguyên file HTML của cổng trong gói tải về.
        // Chỉ khi gói không có HTML mới dựng từ file XML (lỗi phần này không ảnh hưởng file XML).
        const view = portalViewFiles(name, xml, mainName, extras);
        if (view) {
          zipFiles.push(...view);
          const page = view.find((f) => /\.html?$/i.test(f.name));
          if (page) inv._view = page.name; // đường dẫn file HTML để bảng kê tạo liên kết "Xem hóa đơn"
          htmlPortal++;
        } else {
          try {
            const html = renderInvoiceHtml(parseInvoiceXml(xml), noteFromXml(`${name}.xml`));
            zipFiles.push({ name: `XemHoaDon/${name}.html`, data: new TextEncoder().encode(html) });
            inv._view = `XemHoaDon/${name}.html`;
            htmlBuilt++;
          } catch (err) {
            log(`Không tạo được bản xem HTML cho ${name}: ${err.message}`, 'err');
          }
        }
        inv._result = 'OK';
        inv._file = `${name}.xml`;
        ok++;
      } catch (err) {
        if (err instanceof AuthError) throw err;
        xmlErr = err;
      }

      // Không có XML (thường là HĐ không mã): luôn lấy dữ liệu "Xem hóa đơn" và lưu bản HTML + JSON
      if (xmlErr) {
        try {
          if (!(xmlErr instanceof NoXmlError)) await sleep(delay);
          const detail = await fetchInvoiceDetail(token, inv, kind);
          const html = new TextEncoder().encode(renderInvoiceHtml(detail, NOTE_NO_XML));
          const json = new TextEncoder().encode(JSON.stringify(detail, null, 2));
          const sub = 'KhongCoXML';
          zipFiles.push({ name: `${sub}/${name}.html`, data: html });
          zipFiles.push({ name: `${sub}/${name}.json`, data: json });
          inv._result = 'Không có XML - đã lưu bản HTML';
          inv._file = `${sub}/${name}.html`;
          inv._view = `${sub}/${name}.html`;
          htmlOk++;
          xmlErr = null;
        } catch (err) {
          if (err instanceof AuthError) throw err;
          xmlErr = new Error(`${xmlErr.message}; lấy dữ liệu xem hóa đơn cũng lỗi: ${err.message}`);
        }
      }
      if (xmlErr) {
        inv._result = 'Lỗi: ' + xmlErr.message;
        fail++;
        log(`Không tải được ${name}: ${xmlErr.message}`, 'err');
      }
      setProgress(i + 1, invoices.length);

      // Đủ PART_SIZE hóa đơn thì lưu ngay 1 file ZIP, giải phóng bộ nhớ
      inPart++;
      if (inPart >= PART_SIZE && i < invoices.length - 1) {
        const saved = await flushZip('', false);
        if (saved) log(`Đã lưu ${saved.split('/').pop()}`, 'ok');
        inPart = 0;
      }
      await sleep(delay);
    }

    // Bước 3: lưu file ZIP cuối (kèm bảng kê CSV của toàn bộ hóa đơn)
    const stopped = stopRequested;
    if (!downloadXml && stopped) log('Đã dừng theo yêu cầu.', 'err');
    await flushZip(stopped ? '_DoDang' : '', true);
    const parts = [];
    if (exportList) parts.push(`${listFiles} file danh sách tổng hợp (thư mục DanhSachTongHop)`);
    if (downloadXml) {
      parts.push(`${ok} hóa đơn tải được file XML, ${htmlOk} hóa đơn cổng không lưu XML (đã lưu bản xem trong thư mục KhongCoXML), ${fail} lỗi`);
      parts.push(`bản xem HTML (thư mục XemHoaDon): ${htmlPortal} lấy từ cổng${htmlBuilt ? `, ${htmlBuilt} dựng từ XML vì gói của cổng không có HTML` : ''}`);
    }
    const where = savedZips.length ? ` Đã lưu: ${savedZips.join(', ')} (thư mục Downloads/HoaDonXML).` : '';
    const msg = `${stopped ? 'Đã dừng — lưu phần đã tải' : 'Hoàn tất'}: ${parts.join('; ')}.${where}`;
    setStatus(summary, msg, fail || stopped ? 'err' : 'ok');
    log(msg, stopped ? 'err' : 'ok');
  } catch (err) {
    setStatus(summary, err.message, 'err');
    log(err.message, 'err');
    // Lỗi giữa chừng (ví dụ hết phiên đăng nhập): vẫn lưu phần đã tải
    try {
      const saved = await flushZip('_DoDang', true);
      if (saved) {
        const msg = `${err.message} — Đã lưu phần đã tải: ${saved.split('/').pop()}. Đăng nhập lại và chạy tiếp phần còn thiếu.`;
        setStatus(summary, msg, 'err');
        log(`Đã lưu phần đã tải: ${saved.split('/').pop()}`, 'ok');
      }
    } catch (e2) {
      log('Không lưu được phần đã tải: ' + e2.message, 'err');
    }
  } finally {
    $('btnStart').disabled = false;
    $('btnStop').disabled = true;
  }
}

// ---------- Khởi tạo ----------
(function init() {
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // Chọn nhanh khoảng ngày
  const presets = {
    lastMonth: (n) => [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)],
    thisMonth: (n) => [new Date(n.getFullYear(), n.getMonth(), 1), n],
    lastQuarter: (n) => {
      const q = Math.floor(n.getMonth() / 3);
      return [new Date(n.getFullYear(), q * 3 - 3, 1), new Date(n.getFullYear(), q * 3, 0)];
    },
    thisYear: (n) => [new Date(n.getFullYear(), 0, 1), n],
  };
  const chips = document.querySelectorAll('.chip[data-preset]');
  const applyPreset = (key) => {
    const [f, t] = presets[key](new Date());
    $('from').value = iso(f);
    $('to').value = iso(t);
    chips.forEach((c) => c.classList.toggle('active', c.dataset.preset === key));
  };
  chips.forEach((c) => c.addEventListener('click', () => applyPreset(c.dataset.preset)));
  ['from', 'to'].forEach((id) => $(id).addEventListener('input', () => chips.forEach((c) => c.classList.remove('active'))));
  applyPreset('lastMonth');

  // Nút gạt Mua vào / Bán ra -> ô ẩn #kind mà phần tải đang đọc
  document.querySelectorAll('input[name=kindSeg]').forEach((r) => {
    r.addEventListener('change', () => { if (r.checked) $('kind').value = r.value; });
  });

  $('btnCheck').addEventListener('click', checkAuth);
  $('btnStart').addEventListener('click', start);
  $('btnStop').addEventListener('click', () => {
    stopRequested = true;
    $('btnStop').disabled = true;
    finishCaptcha(null);
  });
  $('capOk').addEventListener('click', submitCaptcha);
  $('capReload').addEventListener('click', () => loadCaptchaImage(false));
  $('capSkip').addEventListener('click', () => finishCaptcha(null));
  $('capInput').addEventListener('input', () => { $('capErr').textContent = ''; });
  $('capInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitCaptcha(); });
  checkAuth();
})();
