/**
 * file-storage.js
 * Quan ly luu tru tep hoa don qua File System Access API.
 * Khong mac dinh quyen ghi; khong ghi de tep da ton tai.
 */
(function (global) {
  'use strict';

  function sanitizeDisplaySegment(str, fallback = 'Chưa rõ') {
    const cleaned = String(str || '')
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .slice(0, 75);
    return cleaned || fallback;
  }

  function toTitleCaseVietnamese(str) {
    const s = String(str || '').trim();
    if (!s) return '';
    // Only convert if mostly uppercase or all lowercase
    const letters = s.replace(/[^\p{L}]/gu, '');
    const upperCount = (s.match(/\p{Lu}/gu) || []).length;
    if (letters.length > 0 && (upperCount / letters.length > 0.7 || upperCount === 0)) {
      return s
        .toLocaleLowerCase('vi-VN')
        .split(/\s+/)
        .map((w) => (w ? w.charAt(0).toLocaleUpperCase('vi-VN') + w.slice(1) : ''))
        .join(' ');
    }
    return s;
  }

  function sanitizeSegment(str, fallback = 'KHONG_RO') {
    const cleaned = String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'D')
      .replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/\.{2,}/g, '_').replace(/^[._]+|[._]+$/g, '')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);
    return cleaned || fallback;
  }

  function shortenCompanyName(fullName) {
    let s = String(fullName || '').trim();
    if (!s) return '';
    // Strip trailing email-subject / boilerplate phrases if leaked
    s = s.replace(/\s+(?:thông\s*báo\s*gửi|thông\s*báo|gửi\s*hóa\s*đơn|gửi\s*hđ|phát\s*hành|kính\s*gửi|v\/v|cho\s+công\s*ty|hóa\s*đơn\s*(?:gtgt|điện\s*tử)|mst\s*[:\-])\b.*$/i, '').trim();
    const prefixes = [
      /^công\s*ty\s*tnhh\s*mtv\s+/i,
      /^công\s*ty\s*trách\s*nhiệm\s*hữu\s*hạn\s*một\s*thành\s*viên\s+/i,
      /^công\s*ty\s*trách\s*nhiệm\s*hữu\s*hạn\s+/i,
      /^công\s*ty\s*tnhh\s+/i,
      /^công\s*ty\s*cổ\s*phần\s*/i,
      /^công\s*ty\s*cp\s+/i,
      /^công\s*ty\s+/i,
      /^cty\s*tnhh\s+/i,
      /^cty\s*cp\s+/i,
      /^cty\s+/i,
      /^doanh\s*nghiệp\s*tư\s*nhân\s+/i,
      /^dntn\s+/i,
      /^hộ\s*kinh\s*doanh\s+/i,
      /^chi\s*nhánh\s+/i,
      /^cn\s+/i
    ];
    let changed = true;
    while (changed) {
      changed = false;
      for (const rx of prefixes) {
        if (rx.test(s)) {
          s = s.replace(rx, '').trim();
          changed = true;
        }
      }
    }
    return s.replace(/^[\-–:,.;\s]+|[\-–:,.;\s]+$/g, '').trim() || String(fullName || '').trim();
  }

  function getSubfolderByType(loaiHoaDon) {
    if (loaiHoaDon === 'Thay thế') return 'HoaDon_ThayThe';
    if (loaiHoaDon === 'Điều chỉnh') return 'HoaDon_DieuChinh';
    return 'HoaDon_Goc';
  }

  const DEFAULT_FILE_TEMPLATE = '{TEN_NCC}_{NGAY_HD}_HD_{SO_HD}';
  const DEFAULT_ZIP_TEMPLATE = '{MST}_{TEN_NCC}_{NAM}_{THANG}';

  function applyNamingTemplate(template, vars, fallback) {
    let out = String(template || '').trim() || fallback;
    Object.keys(vars).forEach((k) => {
      out = out.replace(new RegExp(`\\{${k}\\}`, 'gi'), vars[k]);
    });
    return sanitizeSegment(out, 'HOA_DON');
  }

  function buildTargetPath(fields, ext = 'pdf', namingTemplate = '', folderLayout = 'month_vendor') {
    const dateStr = fields.ngayHoaDon || new Date().toISOString().slice(0, 10);
    const [yearRaw, monthRaw] = dateStr.split('-');
    const year = yearRaw || String(new Date().getFullYear());
    const month = monthRaw || String(new Date().getMonth() + 1).padStart(2, '0');
    const mst = sanitizeSegment(fields.mstNcc, 'CHUA_CO_MST');
    const ten = sanitizeSegment(fields.tenNcc, 'NHA_CUNG_CAP');
    const soHd = sanitizeSegment(fields.soHoaDon, 'SOHD');
    const kyHieu = sanitizeSegment(fields.kyHieu, 'KYHIEU');
    const safeExt = sanitizeSegment(ext, 'pdf').toLowerCase();

    const segments = folderLayout === 'year_month_mst_vendor'
      ? ['PIN_HOA_DON', year, `Thang_${month}`, `${mst}_${ten}`]
      : [`Thang_${month}`, ten];

    const stem = applyNamingTemplate(
      namingTemplate,
      { TEN_NCC: ten, MST: mst, NGAY_HD: dateStr, SO_HD: soHd, KY_HIEU: kyHieu, NAM: year, THANG: month },
      DEFAULT_FILE_TEMPLATE
    );
    const fileName = `${stem}.${safeExt}`;
    return {
      segments,
      fileName,
      displayPath: `${segments.join('/')}/${fileName}`
    };
  }

  function buildReadableNormalizedPath(fields, ext = 'pdf') {
    const dateStr = fields.ngayHoaDon || new Date().toISOString().slice(0, 10);
    const [yearRaw, monthRaw, dayRaw] = dateStr.split('-');
    const month = (monthRaw || String(new Date().getMonth() + 1).padStart(2, '0')).padStart(2, '0');
    const day = (dayRaw || String(new Date().getDate()).padStart(2, '0')).padStart(2, '0');
    const shortRaw = shortenCompanyName(fields.tenNcc || '');
    const vendorDisplay = sanitizeDisplaySegment(toTitleCaseVietnamese(shortRaw), 'Nhà cung cấp');
    const soHd = sanitizeDisplaySegment(fields.soHoaDon, 'Chưa rõ số');
    const safeExt = sanitizeSegment(ext, 'pdf').toLowerCase();

    const monthNum = parseInt(month, 10) || (new Date().getMonth() + 1);
    const typeFolder = safeExt === 'xml' ? 'XML' : 'PDF';
    const segments = [`Tháng ${monthNum}`, vendorDisplay, typeFolder];
    const fileName = `${vendorDisplay} _ ${month}.${day} _ HĐ ${soHd}.${safeExt}`;
    return {
      segments,
      fileName,
      displayPath: `${segments.join('/')}/${fileName}`
    };
  }

  function buildZipFileName(info = {}, zipTemplate = '') {
    const now = new Date();
    const year = String(info.year || now.getFullYear());
    const month = String(info.month || String(now.getMonth() + 1).padStart(2, '0'));
    const mst = sanitizeSegment(info.mst, 'NCC');
    const ten = sanitizeSegment(info.tenNcc, 'NHA_CUNG_CAP');
    const ngayXuat = now.toISOString().slice(0, 10);
    const stem = applyNamingTemplate(
      zipTemplate,
      { MST: mst, TEN_NCC: ten, NAM: year, THANG: month, NGAY_XUAT: ngayXuat },
      DEFAULT_ZIP_TEMPLATE
    );
    return `${stem}.zip`;
  }

  async function pickRootDirectory() {
    if (typeof global.showDirectoryPicker !== 'function') {
      throw new Error('Trình duyệt hiện tại không hỗ trợ File System Access API (showDirectoryPicker). Hãy dùng Chrome phiên bản mới.');
    }
    const handle = await global.showDirectoryPicker({
      id: 'pin_invoice_root',
      mode: 'readwrite'
    });
    if (global.PinDatabase) {
      await global.PinDatabase.setSetting('rootDirHandle', handle);
    }
    return handle;
  }

  async function getSavedRootDirectory() {
    if (!global.PinDatabase) return null;
    return global.PinDatabase.getSetting('rootDirHandle');
  }

  async function checkDirectoryPermission(handle, requestIfPrompt = false) {
    if (!handle) {
      return { status: 'not_configured', granted: false, message: 'Chưa chọn thư mục lưu trữ.' };
    }
    try {
      let state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'prompt' && requestIfPrompt) {
        state = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (state === 'granted') {
        return { status: 'granted', granted: true, message: `Đã cấp quyền ghi vào thư mục "${handle.name}".` };
      }
      if (state === 'prompt') {
        return { status: 'prompt', granted: false, message: `Cần xác nhận lại quyền truy cập thư mục "${handle.name}".` };
      }
      return { status: 'denied', granted: false, message: `Quyền truy cập thư mục "${handle.name}" đã bị từ chối hoặc thu hồi.` };
    } catch (err) {
      return { status: 'error', granted: false, message: `Không thể kiểm tra quyền thư mục: ${err.message}` };
    }
  }

  async function ensureSubdirectories(rootHandle, segments) {
    let current = rootHandle;
    for (const seg of segments) {
      current = await current.getDirectoryHandle(seg, { create: true });
    }
    return current;
  }

  async function fileExists(dirHandle, fileName) {
    try {
      await dirHandle.getFileHandle(fileName, { create: false });
      return true;
    } catch (err) {
      if (err && err.name === 'NotFoundError') return false;
      throw err;
    }
  }

  async function saveInvoiceFile(rootHandle, fields, arrayBuffer, ext, namingTemplate = '', folderLayout = 'month_vendor') {
    const perm = await checkDirectoryPermission(rootHandle, false);
    if (!perm.granted) {
      return { ok: false, error: perm.message, permissionStatus: perm.status };
    }

    const pathInfo = folderLayout === 'readable_month_vendor'
      ? buildReadableNormalizedPath(fields, ext)
      : buildTargetPath(fields, ext, namingTemplate, folderLayout);
    try {
      const targetDir = await ensureSubdirectories(rootHandle, pathInfo.segments);
      const exists = await fileExists(targetDir, pathInfo.fileName);
      if (exists) {
        return {
          ok: false,
          alreadyExists: true,
          displayPath: pathInfo.displayPath,
          segments: pathInfo.segments,
          fileName: pathInfo.fileName,
          error: `Tệp "${pathInfo.fileName}" đã tồn tại trong thư mục đích. Hệ thống không tự động ghi đè hóa đơn cũ.`
        };
      }

      const fileHandle = await targetDir.getFileHandle(pathInfo.fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(arrayBuffer);
      await writable.close();

      return {
        ok: true,
        displayPath: pathInfo.displayPath,
        segments: pathInfo.segments,
        fileName: pathInfo.fileName
      };
    } catch (err) {
      return {
        ok: false,
        error: `Ghi tệp thất bại: ${err.message}`
      };
    }
  }

  async function saveInvoiceToVendorZip(rootHandle, fields, arrayBuffer, ext) {
    const perm = await checkDirectoryPermission(rootHandle, false);
    if (!perm.granted) {
      return { ok: false, error: perm.message, permissionStatus: perm.status };
    }
    if (!global.PinXlsxExporter || !global.PinXlsxExporter.buildZipStore || !global.PinInvoiceParser) {
      return saveInvoiceFile(rootHandle, fields, arrayBuffer, ext);
    }

    const dateStr = fields.ngayHoaDon || new Date().toISOString().slice(0, 10);
    const [year, month] = dateStr.split('-');
    const mst = sanitizeSegment(fields.mstNcc, 'CHUA_CO_MST');
    const ten = sanitizeSegment(fields.tenNcc, 'NHA_CUNG_CAP');
    const soHd = sanitizeSegment(fields.soHoaDon, 'SOHD');
    const safeExt = sanitizeSegment(ext, 'pdf').toLowerCase();

    const segments = [
      'PIN_HOA_DON',
      year || String(new Date().getFullYear()),
      `Thang_${month || String(new Date().getMonth() + 1).padStart(2, '0')}`
    ];
    const zipFileName = `${mst}_${ten}.zip`;
    const innerFolder = getSubfolderByType(fields.loaiHoaDon);
    const innerFileName = `${ten}_${dateStr}_HD_${soHd}.${safeExt}`;
    const innerPath = `${innerFolder}/${innerFileName}`;

    try {
      const targetDir = await ensureSubdirectories(rootHandle, segments);
      let existingEntries = [];
      if (await fileExists(targetDir, zipFileName)) {
        const fhExisting = await targetDir.getFileHandle(zipFileName, { create: false });
        const fileExisting = await fhExisting.getFile();
        const bufExisting = await fileExisting.arrayBuffer();
        const parsedEntries = await global.PinInvoiceParser.extractZipEntries(bufExisting);
        existingEntries = parsedEntries
          .filter((e) => e.contentBytes)
          .map((e) => ({ name: e.fileName, content: e.contentBytes }));

        if (existingEntries.some((e) => e.name.toLowerCase() === innerPath.toLowerCase())) {
          return {
            ok: false,
            alreadyExists: true,
            displayPath: `${segments.join('/')}/${zipFileName} -> ${innerPath}`,
            segments,
            fileName: zipFileName,
            innerPath,
            error: `Tệp "${innerPath}" đã tồn tại trong "${zipFileName}". Hệ thống không tự động ghi đè.`
          };
        }
      }

      const newEntries = [
        ...existingEntries,
        { name: innerPath, content: new Uint8Array(arrayBuffer) }
      ];
      const zipBytes = global.PinXlsxExporter.buildZipStore(newEntries);
      const fhOut = await targetDir.getFileHandle(zipFileName, { create: true });
      const writable = await fhOut.createWritable();
      await writable.write(zipBytes);
      await writable.close();

      return {
        ok: true,
        isVendorZip: true,
        displayPath: `${segments.join('/')}/${zipFileName} -> ${innerPath}`,
        segments,
        fileName: zipFileName,
        innerPath
      };
    } catch (err) {
      return {
        ok: false,
        error: `Ghi tệp ZIP nhà cung cấp thất bại: ${err.message}`
      };
    }
  }

  async function readFileFromVendorZip(rootHandle, segments, zipFileName, innerPath) {
    const zipFile = await readSavedFile(rootHandle, segments, zipFileName);
    const buf = await zipFile.arrayBuffer();
    const entries = await global.PinInvoiceParser.extractZipEntries(buf);
    const found = entries.find((e) => e.fileName === innerPath);
    if (!found || !found.contentBytes) {
      throw new Error(`Không tìm thấy "${innerPath}" bên trong "${zipFileName}".`);
    }
    const mime = innerPath.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml';
    return new Blob([found.contentBytes], { type: mime });
  }

  async function readSavedFile(rootHandle, segments, fileName) {
    const perm = await checkDirectoryPermission(rootHandle, true);
    if (!perm.granted) {
      throw new Error(perm.message);
    }
    let current = rootHandle;
    for (const seg of segments) {
      current = await current.getDirectoryHandle(seg, { create: false });
    }
    const fh = await current.getFileHandle(fileName, { create: false });
    return fh.getFile();
  }

  async function pickDownloadsDirectory() {
    if (typeof global.showDirectoryPicker !== 'function') {
      throw new Error('Trình duyệt không hỗ trợ showDirectoryPicker.');
    }
    const handle = await global.showDirectoryPicker({
      id: 'pin_downloads_watch',
      mode: 'read'
    });
    if (global.PinDatabase) {
      await global.PinDatabase.setSetting('downloadsDirHandle', handle);
    }
    return handle;
  }

  async function getSavedDownloadsDirectory() {
    if (!global.PinDatabase) return null;
    return global.PinDatabase.getSetting('downloadsDirHandle');
  }

  async function readFileFromDownloads(downloadsHandle, fileName) {
    if (!downloadsHandle) {
      throw new Error('Chưa cấu hình thư mục Downloads.');
    }
    let state = await downloadsHandle.queryPermission({ mode: 'read' });
    if (state !== 'granted') {
      throw new Error('Chưa có quyền đọc thư mục Downloads.');
    }
    const fh = await downloadsHandle.getFileHandle(fileName, { create: false });
    const file = await fh.getFile();
    return file.arrayBuffer();
  }

  async function removeFileFromDir(dirHandle, fileName) {
    if (!dirHandle || !fileName) return false;
    try {
      await dirHandle.removeEntry(fileName);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function saveRawToAutoFolder(autoDirHandle, fileName, arrayBuffer) {
    const perm = await checkDirectoryPermission(autoDirHandle, false);
    if (!perm.granted) {
      return { ok: false, error: perm.message };
    }
    const safeName = String(fileName || 'invoice.pdf').replace(/[<>:"/\\|?*]+/g, '_');
    try {
      const targetName = safeName;
      const baseWithoutCopy = targetName.replace(/\s*\(\d+\)(?=\.[a-z0-9]+$)/i, '');
      if ((await fileExists(autoDirHandle, targetName)) || (baseWithoutCopy !== targetName && await fileExists(autoDirHandle, baseWithoutCopy))) {
        return { ok: true, alreadyExists: true, fileName: baseWithoutCopy };
      }
      const fileHandle = await autoDirHandle.getFileHandle(targetName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(arrayBuffer);
      await writable.close();
      return { ok: true, fileName: targetName };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function listFileNamesRecursive(dirHandle, maxDepth = 3, depth = 0) {
    const names = [];
    if (!dirHandle || depth > maxDepth) return names;
    const perm = await checkDirectoryPermission(dirHandle, false);
    if (!perm.granted) return names;
    try {
      for await (const [name, handle] of dirHandle.entries()) {
        if (handle.kind === 'file' && /\.(pdf|xml|zip|xlsx|xls)$/i.test(name)) {
          names.push(name);
        } else if (handle.kind === 'directory' && depth < maxDepth) {
          const sub = await listFileNamesRecursive(handle, maxDepth, depth + 1);
          sub.forEach((s) => names.push(s));
        }
      }
    } catch (_) {}
    return names;
  }

  async function extractZipEntries(arrayBuffer) {
    const out = [];
    if (!arrayBuffer || arrayBuffer.byteLength < 22) return out;
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    // Locate End of Central Directory (PK\x05\x06)
    let eocdOffset = -1;
    const minSearch = Math.max(0, bytes.length - 65558);
    for (let i = bytes.length - 22; i >= minSearch; i -= 1) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        eocdOffset = i;
        break;
      }
    }
    const entriesMeta = [];
    if (eocdOffset >= 0) {
      const cdOffset = dv.getUint32(eocdOffset + 16, true);
      const cdTotal = dv.getUint16(eocdOffset + 10, true);
      let ptr = cdOffset;
      for (let idx = 0; idx < cdTotal && ptr + 46 <= bytes.length; idx += 1) {
        if (dv.getUint32(ptr, true) !== 0x02014b50) break;
        const method = dv.getUint16(ptr + 10, true);
        const compSize = dv.getUint32(ptr + 20, true);
        const nameLen = dv.getUint16(ptr + 28, true);
        const extraLen = dv.getUint16(ptr + 30, true);
        const commentLen = dv.getUint16(ptr + 32, true);
        const lfhOffset = dv.getUint32(ptr + 42, true);
        const rawName = new TextDecoder('utf-8').decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
        entriesMeta.push({ rawName, method, compSize, lfhOffset });
        ptr += 46 + nameLen + extraLen + commentLen;
      }
    }
    for (const em of entriesMeta) {
      const baseName = em.rawName.split('/').pop().split('\\').pop();
      if (!baseName || !/\.(pdf|xml)$/i.test(baseName)) continue;
      if (em.lfhOffset + 30 > bytes.length || dv.getUint32(em.lfhOffset, true) !== 0x04034b50) continue;
      const lfhNameLen = dv.getUint16(em.lfhOffset + 26, true);
      const lfhExtraLen = dv.getUint16(em.lfhOffset + 28, true);
      const dataStart = em.lfhOffset + 30 + lfhNameLen + lfhExtraLen;
      const dataEnd = dataStart + em.compSize;
      if (dataEnd > bytes.length) continue;
      const slice = bytes.subarray(dataStart, dataEnd);
      try {
        if (em.method === 0) {
          out.push({ name: baseName, buffer: slice.slice().buffer });
        } else if (em.method === 8 && typeof DecompressionStream !== 'undefined') {
          const ds = new DecompressionStream('deflate-raw');
          const stream = new Blob([slice]).stream().pipeThrough(ds);
          const buf = await new Response(stream).arrayBuffer();
          out.push({ name: baseName, buffer: buf });
        }
      } catch (_) {}
    }
    return out;
  }

  async function readAllFilesFromDirectory(dirHandle) {
    const perm = await checkDirectoryPermission(dirHandle, false);
    if (!perm.granted) {
      return { ok: false, error: perm.message, files: [] };
    }
    const files = [];
    for await (const [name, handle] of dirHandle.entries()) {
      if (handle.kind === 'file' && /\.(pdf|xml|zip)$/i.test(name)) {
        const f = await handle.getFile();
        const buf = await f.arrayBuffer();
        files.push({ name, buffer: buf, lastModified: f.lastModified });
      }
    }
    return { ok: true, files };
  }

  const api = {
    sanitizeSegment,
    sanitizeDisplaySegment,
    toTitleCaseVietnamese,
    shortenCompanyName,
    buildReadableNormalizedPath,
    getSubfolderByType,
    DEFAULT_FILE_TEMPLATE,
    DEFAULT_ZIP_TEMPLATE,
    buildTargetPath,
    buildZipFileName,
    pickRootDirectory,
    getSavedRootDirectory,
    checkDirectoryPermission,
    saveInvoiceFile,
    saveInvoiceToVendorZip,
    readFileFromVendorZip,
    readSavedFile,
    pickDownloadsDirectory,
    getSavedDownloadsDirectory,
    readFileFromDownloads,
    saveRawToAutoFolder,
    readAllFilesFromDirectory,
    extractZipEntries,
    removeFileFromDir,
    listFileNamesRecursive
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.PinFileStorage = api;
})(typeof window !== 'undefined' ? window : globalThis);
