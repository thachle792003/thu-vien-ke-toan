// Đọc / ghi file ZIP tối giản, không cần thư viện ngoài.
// - readZip: hỗ trợ phương thức lưu (0) và nén deflate (8) qua DecompressionStream.
// - makeZip: tạo ZIP không nén (store), tên file UTF-8.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function isZip(bytes) {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

async function readZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Tìm End Of Central Directory (EOCD) từ cuối file
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('File ZIP không hợp lệ');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Central directory lỗi');
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const rawSize = dv.getUint32(p + 24, true);
    // Chặn "zip bomb": một hóa đơn XML không thể lớn tới 50 MB
    if (rawSize > 50 * 1024 * 1024) throw new Error('File trong gói ZIP quá lớn, bỏ qua');
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(start, start + compSize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error('Không hỗ trợ kiểu nén ' + method);
    files.push({ name, data });
  }
  return files;
}

function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

async function deflateRaw(bytes) {
  const cs = new CompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Ghép các mục đã chuẩn bị ({ name, data, crc, rawSize, method }) thành file ZIP
function assembleZip(entries) {
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(new Date());
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of entries) {
    const nameBytes = enc.encode(f.name);
    const compSize = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true); // cờ UTF-8
    lh.setUint16(8, f.method, true); // 0 = lưu, 8 = nén deflate
    lh.setUint16(10, time, true);
    lh.setUint16(12, date, true);
    lh.setUint32(14, f.crc, true);
    lh.setUint32(18, compSize, true);
    lh.setUint32(22, f.rawSize, true);
    lh.setUint16(26, nameBytes.length, true);
    lh.setUint16(28, 0, true);
    parts.push(lh.buffer, nameBytes, f.data);

    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, f.method, true);
    ch.setUint16(12, time, true);
    ch.setUint16(14, date, true);
    ch.setUint32(16, f.crc, true);
    ch.setUint32(20, compSize, true);
    ch.setUint32(24, f.rawSize, true);
    ch.setUint16(28, nameBytes.length, true);
    ch.setUint32(42, offset, true);
    central.push(ch.buffer, nameBytes);
    offset += 30 + nameBytes.length + compSize;
  }
  const files = entries;
  const cdSize = central.reduce((s, b) => s + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

// files: [{ name: string, data: Uint8Array }] -> Blob (không nén; dùng cho file Excel tự tạo và kiểm thử)
function makeZip(files) {
  return assembleZip(files.map((f) => ({ name: f.name, data: f.data, crc: crc32(f.data), rawSize: f.data.length, method: 0 })));
}

// files -> Promise<Blob>, CÓ NÉN: XML/HTML/CSV nhỏ đi khoảng 60%.
// File đã nén sẵn (xlsx, zip, ảnh) hoặc nén không nhỏ hơn thì giữ nguyên.
const ALREADY_COMPRESSED = /\.(xlsx|zip|png|jpe?g|gif|webp|pdf)$/i;
async function makeZipCompressed(files) {
  const entries = [];
  for (const f of files) {
    const crc = crc32(f.data);
    let data = f.data;
    let method = 0;
    if (f.data.length > 64 && !ALREADY_COMPRESSED.test(f.name)) {
      const packed = await deflateRaw(f.data);
      if (packed.length < f.data.length) { data = packed; method = 8; }
    }
    entries.push({ name: f.name, data, crc, rawSize: f.data.length, method });
  }
  return assembleZip(entries);
}

if (typeof module !== 'undefined') module.exports = { readZip, makeZip, makeZipCompressed, crc32, isZip };
