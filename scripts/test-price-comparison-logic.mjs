import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync('tools/price-comparison/index.html', 'utf8');
function extract(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, 'missing ' + name);
  const brace = html.indexOf('{', start);
  let depth = 0, quote = '', escaped = false;
  for (let i = brace; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('unterminated function ' + name);
}
const context = {
  normCode: v => v == null ? '' : String(v).trim(),
  normText: v => String(v ?? '').toLowerCase().trim(),
  parseNumber: v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; },
  $: () => ({ checked: false })
};
vm.createContext(context);
vm.runInContext(extract('computeQuoteMaps') + ';' + extract('lookupPriceForItem'), context);

const q1 = { headerRow: 1, codeCol: 1, nameCol: 2, unitCol: 3, priceCol: 4, fileName: 'BaoGiaA.xlsx', srcSheetName: 'Sheet1', rows: [
  ['Mã','Tên','ĐVT','Đơn giá'], ['HH001','Cà phê','Kg',125000],
  ['HH001','Cà phê','Kg',118000], ['HH001','Cà phê','Kg','Liên hệ'],
  ['HH002','Trà','Kg',0]
]};
const q2 = { headerRow: 1, codeCol: 1, nameCol: 2, unitCol: 3, priceCol: 4, fileName: 'BaoGiaB.xlsx', srcSheetName: 'Sheet2', rows: [
  ['Mã','Tên','ĐVT','Đơn giá'], ['HH001','Cà phê','Kg',120000]
]};
context.computeQuoteMaps(q1); context.computeQuoteMaps(q2);
assert.equal(q1.codeMap.get('HH001').length, 2);
assert.equal(q1.invalidEntries.length, 2);
const item = { code: 'HH001', normName: 'cà phê' };
assert.equal(context.lookupPriceForItem(item, { col: 14, quotes: [q1, q2] }), 118000);
assert.equal(item.priceSources[14].candidates.length, 3);
assert.equal(item.priceSources[14].selected.fileName, 'BaoGiaA.xlsx');
assert.equal(context.lookupPriceForItem({code:'HH002',normName:'trà'}, {col:14,quotes:[q1]}), undefined);
assert.equal(context.lookupPriceForItem({code:'HH001',normName:'cà phê',unit:'Thùng'}, {col:14,quotes:[q1,q2]}), undefined, 'incompatible units are not compared');
assert.ok(html.includes('const price = lookupPriceForItem(it, entry);'));
const exportStart = html.indexOf('// 5. Write computed prices to guarantee exact parity with the preview.');
assert.notEqual(exportStart, -1);
const exportEnd = html.indexOf('// 6. Write / expand summary formulas', exportStart);
assert.ok(exportEnd > exportStart);
assert.ok(!html.slice(exportStart, exportEnd).includes('IFERROR(INDEX('));
assert.ok(html.includes('Leave priceCol=0'));
console.log('PASS: 9 price-comparison logic assertions');
