// Products from a spreadsheet: reading any layout, and what each row would do. node --test test/product-import.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const PI = require('../public/product-import.js');
const CATS = { 'Food & Snacks': ['Cereal & Oats'], Electronics: [], Other: [] };
const O = { rate: 600, units: ['piece', 'kg', 'box'], cats: CATS };
const run = (rows, products, o) => { const p = PI.pickSheet([{ name: 'S', rows }], null, ['XAF', 'FCFA']); return Object.assign(PI.plan(PI.read(p.rows, p.hr, p.map).items, products || [], Object.assign({}, O, o)), { map: p.map, hr: p.hr }); };

test('amounts as people type them', () => {
  const v = (x, d) => PI.amount(x, d).v;
  assert.deepEqual([v(12500), v('12 500 FCFA'), v('12,500'), v('12.500'), v('$9.98', true), v('9,98', true), v('1,250.50', true), v('1.250', true), v('25\u202f000 F'), v('XAF 900'), v('1.250.000'), v('0.500')], [12500, 12500, 12500, 12500, 9.98, 9.98, 1250.5, 1.25, 25000, 900, 1250000, 0.5]);
  ['9500/pack', '9500 - 10000', '2x500', 'ask Paul'].forEach((x) => assert.equal(PI.amount(x).bad, true, x)); ['', '-', 'N/A'].forEach((x) => assert.deepEqual(PI.amount(x), { v: null }));
});
test('headings in two languages under title rows; only a lowest and a highest price; totals left out', () => {
  const r = run([['Items and prices'], [], ['No\nN°', 'Category\nCatégorie', 'Item\nArticle', 'LOWEST price now\nPrix MINIMUM', 'HIGHEST price now\nPrix MAXIMUM', 'STOCK NOW'], ['', '', 'TOTAL', '', '', 50], [1, 'Food & Snacks', 'Oats', 8000, 10000, 4], [2, 'Nuts / Noix', 'Almonds', '', '', 9]]);
  assert.equal(r.hr, 2); assert.equal(r.map.code, undefined, 'a line number is not a Product ID'); assert.equal(r.n.new, 2);
  const a = r.rows[0].next; assert.deepEqual([a.code, a.name, a.category, a.priceMin, a.priceMax, a.priceHigh, a.unit], ['P0001', 'Oats', 'Food & Snacks', 8000, 10000, 10000, 'piece']); assert.deepEqual(r.newCats, { 'Nuts / Noix': [] });
});
test('columns: cost is never the selling price, in dollars or francs', () => {
  const r = run([['SKU Code', 'Item Name (System Entry)', 'Sub-Category', 'Volume (ml)', 'Est. Cost Price (XAF)', 'Price Tier', 'Ref. Price (XAF)', 'Barcode (EAN)'], ['BEER-1', 'Castel', 'Lager', 650, 600, 'Standard', 700, 6171]]);
  const a = r.rows[0].next; assert.deepEqual([a.code, a.size, a.sizeUnit, a.costUsd, a.priceMax, a.barcode, a.subcategory], ['BEER1', 650, 'mL', 1, 700, '6171', 'Lager']);
  assert.equal(PI.autoMap([['Item', 'Cost'], ['A', 9.5], ['B', 20]], 0).map.costUsd, 1); assert.equal(PI.autoMap([['Item', 'Cost'], ['A', 9500], ['B', 20000]], 0).map.costBase, 1);
});
const HAVE = [{ id: 'a', code: 'P0001', name: 'Oats', category: 'Food & Snacks', unit: 'piece', priceMax: 10000, priceMin: 8000, notes: 'keep me', images: ['x'], condition: 'New' }, { id: 'b', code: 'P0007', name: 'Milk', category: 'Other', unit: 'piece', barcode: '55' }];
test('products already there: by ID, else by name; empty cells erase nothing; uploading twice changes nothing', () => {
  const f = [['Product ID', 'Product name', 'Selling price', 'Lowest price', 'Notes', 'Unit'], ['p-0001', '', 11000, '', '', 'kg'], ['X9', 'milk', 500, '', '', ''], ['', 'Bread', 300, '', '', ''], ['P0010', 'Rice', 400, '', '', '']];
  const r = run(f, HAVE, { used: (id) => id === 'a' }); assert.deepEqual(r.n, { new: 2, change: 2, same: 0, skip: 0, bad: 0 });
  const a = r.rows[0]; assert.deepEqual(a.changes, [{ k: 'priceMax', from: 10000, to: 11000 }]); assert.deepEqual([a.next.priceMin, a.next.notes, a.next.images[0], a.next.unit, a.next.name], [8000, 'keep me', 'x', 'piece', 'Oats']); assert.equal(a.notes[0][0], 'unit kept');
  assert.equal(r.rows[1].next.code, 'P0007', 'keeps its Product ID'); assert.equal(r.rows[2].next.code, 'P0011', 'a new ID never takes one used further down the file');
  const after = [a.next, r.rows[1].next, Object.assign({ id: 'c' }, r.rows[2].next), Object.assign({ id: 'd' }, r.rows[3].next)]; assert.deepEqual(run(f, after, { used: (id) => id === 'a' }).n, { new: 0, change: 0, same: 4, skip: 0, bad: 0 });
  assert.deepEqual(run(f, HAVE, { existing: 'skip' }).n, { new: 2, change: 0, same: 0, skip: 2, bad: 0 });
});
test('rows that cannot be right are left out, and say why', () => {
  const r = run([['Product ID', 'Product name', 'Lowest price', 'Selling price', 'Highest price', 'Barcode'], ['P0001', 'Vodka', '', 5, '', ''], ['', 'A', 900, 800, '', ''], ['', 'B', '', 800, 700, ''], ['', 'C', 1, 2, 3, '55'], ['', 'c', 1, 2, 3, ''], ['Z1', '', 1, 2, 3, ''], ['', 'D', '', -5, '', ''], ['P0001', 'Oats', 12000, '', '', '']], HAVE);
  assert.deepEqual(r.rows.map((x) => (x.status === 'bad' ? x.why[0] : x.status)), ['other name', 'low over price', 'high under price', 'new', 'twice', 'unknown id', 'negative', 'low over price']); assert.equal(r.rows[3].next.barcode, ''); assert.equal(r.renames, 1);
  assert.equal(run([['Product ID', 'Product name'], ['P0001', 'Oats 2 kg']], HAVE, { rename: true }).rows[0].next.name, 'Oats 2 kg');
});
test('a single and a pack with the same name; a price nobody can read; no right to see costs', () => {
  const r = run([['Item', 'Pack of', 'Price'], ['Crest', 1, 500], ['Crest', 5, 2000], ['Jif', 1, '900/pack']]); assert.deepEqual(r.rows.map((x) => x.next.name), ['Crest', 'Crest x5', 'Jif']); assert.equal(r.rows[2].notes[0][0], 'not read'); assert.equal(r.rows[2].next.priceMax, null);
  const s = run([['Item', 'Price'], ['Oats', 5]], HAVE, { cost: false }).rows[0]; assert.equal(s.status, 'same'); assert.equal(s.notes[0][0], 'no right');
});
test('a list downloaded in French and uploaded again changes nothing', () => {
  const FR = { 'Cereal & Oats': 'Céréales', 'Food & Snacks': 'Alimentation', Oats: 'Avoine' }; const tr = (s) => FR[s] || s;
  const have = [Object.assign({}, HAVE[0], { subcategory: 'Cereal & Oats' })];
  const r = run([['Product ID', 'Nom du produit', 'Catégorie', 'Sous-catégorie', 'Notes'], ['P0001', 'Avoine', 'Alimentation', 'Céréales', 'keep me']], have, { tr }); assert.deepEqual(r.n, { new: 0, change: 0, same: 1, skip: 0, bad: 0 }); assert.deepEqual(r.newCats, {});
});
