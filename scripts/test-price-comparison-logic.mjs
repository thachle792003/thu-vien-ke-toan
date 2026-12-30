import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync('tools/price-comparison/index.html', 'utf8');
function extract(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, 'missing ' + name);
  const brace = html.indexOf('{', start);
  let depth = 0, quote = '', escaped = false, template = false;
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
  normCode: v => v == null ? '' : String(v).trim().replace(/\\.0+$/, ''),
  normText: v => String(v ?? '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().trim(),
  parseNumber: v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; },
  $: () => ({ checked: false })
};
vm.createContext(context);
vm.runInContext(extract('computeQuoteMaps') + ';' + extract('lookupPriceForItem'), context);

const q1 = { headerRow: 1, codeCol: 1, nameCol: 2, unitCol: 3, priceCol: 4, fileName: 'BaoGiaA.xlsx', srcSheetName: 'Sheet1', rows: [
  ['Mã','Tên','ĐVT','Đơn giá'],
  ['HH001','Cà phê','Kg',125000],
  ['HH001','Cà phê','Kg',118000],
  ['HH001','Cà phê','Kg','Liên hệ'],
  ['HH002','Trà','Kg',0]
]};
const q2 = { headerRow: 1, codeCol: 1, nameCol: 2, unitCol: 3, priceCol: 4, fileName: 'BaoGiaB.xlsx', srcSheetName: 'Sheet2', rows: [
  ['Mã','Tên','ĐVT','Đơn giá'],
  ['HH001','Cà phê','Kg',120000]
]};
context.computeQuoteMaps(q1); context.computeQuoteMaps(q2);
assert.equal(q1.codeMap.get('HH001').length, 2, 'duplicate code rows retained');
assert.equal(q1.invalidEntries.length, 2, 'non-positive and non-numeric prices flagged');
const item = { code: 'HH001', normName: 'ca phe' };
const result = context.lookupPriceForItem(item, { col: 14, quotes: [q1, q2] });
assert.equal(result, 118000, 'minimum valid price across rows and quote sheets');
assert.equal(item.priceSources[14].candidates.length, 3, 'all valid source prices retained');
assert.equal(item.priceSources[14].selected.fileName, 'BaoGiaA.xlsx', 'selected source trace retained');
assert.equal(context.lookupPriceForItem({code:'HH002',normName:'tra'}, {col:14,quotes:[q1]}), undefined, 'zero price excluded');
assert.ok(html.includes('const price = lookupPriceForItem(it, entry);'), 'export uses same price calculation as preview');
assert.ok(!html.includes('IFERROR(INDEX('), 'old first-match supplier formula removed');
assert.ok(html.includes('Leave priceCol=0'), 'uncertain price column is not guessed by position');
console.log('PASS: 7 price-comparison logic assertions');
