// API tests: how goods and money move between branches of an importer (Brocan) — requests, shared containers, closed days,
// planned prices, price rule, advances.
//   AAHSSO_URL=http://localhost:8080 node --test test/flows-api.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const KC = require('../public/compute.js');
const B = process.env.AAHSSO_URL || 'http://localhost:8080';
const rnd = Math.random().toString(36).slice(2, 8);
async function api(method, p, token, body) {
  const headers = {}; if (token) headers.Authorization = 'Bearer ' + token; if (body) headers['content-type'] = 'application/json';
  const r = await fetch(B + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}
const S = {};
const put = (t, col, id, body, at) => api('PUT', '/api/data/' + col + '/' + id, t, at ? Object.assign({ _at: at }, body) : body); // _at: the place chosen at the top
const docs = (b) => (Array.isArray(b) ? b : (b && (b.docs || b.data)) || []);
const list = async (t, col) => docs((await api('GET', '/api/data/' + col, t)).body);
const one = async (t, col, id) => (await list(t, col)).find((x) => x.id === id);
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const ok = (r, m) => assert.equal(r.status, 200, (m || '') + ' ' + JSON.stringify(r.body));
const no = (r, status, re) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
const sale = (o) => Object.assign({ date: day(0), locationId: 'main', status: 'completed', discount: 0, payments: [] }, o);
const line = (productId, qty, unitPrice, lotId) => ({ productId, name: productId, qty, unitPrice, alloc: [{ lotId, qty }], returns: [] });

test('set up: a business with two branches, a container and a team', async () => {
  const r = await api('POST', '/api/auth/register', null, { businessName: 'Flows ' + rnd, name: 'Olga', login: 'o' + rnd + '@flows.test', password: 'secret12', edition: 'import' }); ok(r); S.o = r.body.token;
  ok(await put(S.o, 'settings', 'main', Object.assign((await one(S.o, 'settings', 'main')) || {}, { clockRequired: false }))); // staff work without clocking in here
  ok(await put(S.o, 'locations', 'yde', { name: 'Yaounde' }));
  for (const [k, role, loc] of [['m', 'manager', 'main'], ['y', 'sales', 'yde'], ['s', 'sales', 'main']]) {
    ok(await api('POST', '/api/users', S.o, { name: k, login: k + rnd + '@flows.test', password: 'secret12', role, locationId: loc }));
    S[k] = (await api('POST', '/api/auth/login', null, { login: k + rnd + '@flows.test', password: 'secret12' })).body.token; assert.ok(S[k]);
  }
  ok(await put(S.o, 'products', 'oats', { name: 'Oats', priceMax: 10000, priceMin: 8000, priceHigh: 12000, priceWholesale: 7000 }));
  ok(await put(S.o, 'products', 'milk', { name: 'Milk', priceMax: 5000, priceMin: 4000 }));
});

test('a container is shared between branches when it is received, and not changed after', async () => {
  ok(await put(S.o, 'shipments', 'c1', { name: 'C1', status: 'in_transit', fxRate: 600, costs: [] }));
  const lot = { productId: 'oats', qty: 50, unitCost: 5, currency: 'USD', shipmentId: 'c1', purchaseDate: day(30), split: { yde: 10 } };
  no(await put(S.o, 'lots', 'l_o', Object.assign({}, lot, { split: { yde: 60 } })), 400, /More units shared/);
  no(await put(S.o, 'lots', 'l_o', Object.assign({}, lot, { split: { nowhere: 5 } })), 400, /Unknown branch/);
  ok(await put(S.o, 'lots', 'l_o', lot)); ok(await put(S.o, 'lots', 'l_m', { productId: 'milk', qty: 20, unitCost: 2, currency: 'USD', shipmentId: 'c1', purchaseDate: day(30) }));
  ok(await put(S.o, 'shipments', 'c1', { name: 'C1', status: 'received', receivedAt: day(20), locationId: 'main', fxRate: 600, costs: [] }));
  no(await put(S.o, 'lots', 'l_o', Object.assign({}, lot, { split: { yde: 20 } })), 409, /already in stock/);
  no(await put(S.y, 'sales', 's_y0', sale({ locationId: 'yde', lines: [line('oats', 11, 10000, 'l_o')], payments: [{ id: 'p', method: 'Cash', amount: 110000, date: day(0) }] })), 409);
  ok(await put(S.y, 'sales', 's_y1', sale({ locationId: 'yde', lines: [line('oats', 4, 10000, 'l_o')], payments: [{ id: 'p', method: 'Cash', amount: 40000, date: day(0) }] })));
});

test('request → send less → receive, on one record', async () => {
  const rq = { no: 'TR-1', from: 'main', to: 'yde', status: 'requested', requestNote: 'for Friday', lines: [{ productId: 'oats', reqQty: 10, qty: 99, alloc: [{ lotId: 'l_o', qty: 99 }] }, { productId: 'milk', reqQty: 5 }] };
  no(await put(S.s, 'transfers', 't1', rq), 403); // another branch cannot ask for it
  ok(await put(S.y, 'transfers', 't1', rq), 'branch staff who sell may ask');
  let t = await one(S.o, 'transfers', 't1'); assert.equal(t.lines[0].qty, 0); assert.deepEqual(t.lines[0].alloc, []); assert.equal(t.reqBy, 'y'); assert.equal(t.gaps, true);
  no(await put(S.y, 'transfers', 't1', Object.assign({}, t, { status: 'in_transit' })), 403);
  no(await put(S.o, 'transfers', 't1', Object.assign({}, t, { status: 'received' })), 400, /Send this request/);
  const sent = Object.assign({}, t, { status: 'in_transit', date: day(2), carrier: 'Bus', lines: [{ productId: 'oats', qty: 6, alloc: [{ lotId: 'l_o', qty: 6 }] }, { productId: 'milk', qty: 0, alloc: [] }] });
  no(await put(S.o, 'transfers', 't1', sent, 'yde'), 403, /Only/);
  no(await put(S.o, 'transfers', 't1', Object.assign({}, sent, { lines: [{ productId: 'oats', qty: 6, alloc: [{ lotId: 'l_m', qty: 6 }] }] }), 'main'), 400);
  no(await put(S.o, 'transfers', 't1', Object.assign({}, sent, { lines: [{ productId: 'oats', qty: 41, alloc: [{ lotId: 'l_o', qty: 41 }] }] }), 'main'), 409, /Not enough stock/);
  ok(await put(S.m, 'transfers', 't1', sent, 'main'));
  t = await one(S.o, 'transfers', 't1'); assert.deepEqual(t.lines.map((l) => [l.reqQty, l.qty]), [[10, 6], [5, 0]]); assert.equal(t.date, day(2)); assert.equal(t.reqBy, 'y');
  no(await put(S.y, 'transfers', 't1', Object.assign({}, t, { status: 'requested' })), 403); no(await put(S.o, 'transfers', 't1', Object.assign({}, t, { status: 'requested' }), 'yde'), 409, /already answered/);
  no(await put(S.o, 'transfers', 't1', Object.assign({}, t, { status: 'received', receivedDate: day(5), lines: t.lines.map((l) => Object.assign({}, l, { receivedQty: l.qty })) }), 'yde'), 400, /before the day it was sent/);
  ok(await put(S.o, 'transfers', 't1', Object.assign({}, t, { status: 'received', receivedDate: day(1), lines: [Object.assign({}, t.lines[0], { receivedQty: 6 }), t.lines[1]] }), 'yde'));
  t = await one(S.o, 'transfers', 't1'); assert.equal(t.receivedDate, day(1)); assert.equal(t.lines[1].receivedQty, 0); assert.equal(KC.trState(t), 'done');
});

test('a request can be refused by the sender or taken back by the branch', async () => {
  const rq = (id) => ({ no: id, from: 'main', to: 'yde', status: 'requested', lines: [{ productId: 'milk', reqQty: 2 }] });
  ok(await put(S.y, 'transfers', 't2', rq('TR-2'))); ok(await put(S.y, 'transfers', 't3', rq('TR-3')));
  ok(await put(S.m, 'transfers', 't2', Object.assign(rq('TR-2'), { status: 'cancelled', cancelReason: 'none left' }), 'main')); let t = await one(S.o, 'transfers', 't2'); assert.equal(t.declined, true); assert.equal(t.cancelReason, 'none left');
  ok(await put(S.y, 'transfers', 't3', Object.assign(rq('TR-3'), { status: 'cancelled' }))); t = await one(S.o, 'transfers', 't3'); assert.equal(t.declined, false);
});

test('wholesale customers have their own lowest price; the owner chooses what happens outside the range', async () => {
  ok(await put(S.o, 'customers', 'cw', { name: 'Whole', type: 'Wholesale' })); ok(await put(S.o, 'customers', 'cr', { name: 'Retail' }));
  const at = (id, customerId, price) => put(S.s, 'sales', id, sale({ customerId, customerName: 'x', lines: [line('oats', 1, price, 'l_o')], payments: [{ id: 'p' + id, method: 'Cash', amount: price, date: day(0) }] }));
  ok(await at('w1', 'cw', 7000)); assert.ok(!(await one(S.o, 'sales', 'w1')).lines[0].priceFlag, 'wholesale price is normal for a wholesale customer');
  ok(await at('w2', 'cr', 7000)); assert.ok((await one(S.o, 'sales', 'w2')).lines[0].priceFlag, 'flagged for anyone else');
  const st = (await one(S.o, 'settings', 'main')) || {}; ok(await put(S.o, 'settings', 'main', Object.assign({}, st, { priceRule: 'ask' })));
  const a = await at('w3', 'cr', 7000); no(a, 403, /Price not allowed/); assert.equal(a.body.code, 'approval_required');
  ok(await at('w4', 'cr', 9000), 'inside the range');
  ok(await put(S.m, 'sales', 'w5', sale({ lines: [line('oats', 1, 7000, 'l_o')], payments: [{ id: 'pw5', method: 'Cash', amount: 7000, date: day(0) }] })), 'a manager may');
  ok(await put(S.o, 'settings', 'main', Object.assign({}, st, { priceRule: 'block' }))); no(await put(S.m, 'sales', 'w6', sale({ lines: [line('oats', 1, 7000, 'l_o')], payments: [{ id: 'pw6', method: 'Cash', amount: 7000, date: day(0) }] })), 400, /Price not allowed/);
  ok(await put(S.o, 'settings', 'main', Object.assign({}, st, { priceRule: 'flag' })));
});

test('a price that starts on a date, for one branch', async () => {
  const p = await one(S.o, 'products', 'oats'); no(await put(S.o, 'products', 'oats', Object.assign({}, p, { pricePlan: [{ id: 'x', from: day(1), loc: 'yde', max: 5, min: 9 }] })), 400);
  ok(await put(S.o, 'products', 'oats', Object.assign({}, p, { pricePlan: [{ id: 'x', from: day(1), loc: 'yde', max: 20000, min: 18000, high: 22000 }] })));
  const mk = (loc, d, price) => sale({ locationId: loc, date: d, lines: [line('oats', 1, price, 'l_o')], payments: [{ id: 'pp' + loc + d, method: 'Cash', amount: price, date: d }] });
  ok(await put(S.y, 'sales', 'd1', mk('yde', day(0), 10000))); assert.ok((await one(S.o, 'sales', 'd1')).lines[0].priceFlag, 'under the new price of Yaounde');
  ok(await put(S.y, 'sales', 'd2', mk('yde', day(0), 20000))); assert.ok(!(await one(S.o, 'sales', 'd2')).lines[0].priceFlag);
  ok(await put(S.s, 'sales', 'd3', mk('main', day(0), 10000))); assert.ok(!(await one(S.o, 'sales', 'd3')).lines[0].priceFlag, 'the main branch keeps its price');
  ok(await put(S.o, 'sales', 'd4', mk('yde', day(3), 10000), 'yde')); assert.ok(!(await one(S.o, 'sales', 'd4')).lines[0].priceFlag, 'a sale from before keeps the old price');
});

test('advances: held for the customer at the branch, used on a sale, never twice', async () => {
  no(await put(S.s, 'deposits', 'd1', { customerId: 'cr', amount: 0, method: 'Cash', date: day(0), locationId: 'main' }), 400); no(await put(S.s, 'deposits', 'd1', { customerId: 'ghost', amount: 5, method: 'Cash', date: day(0) }), 400);
  no(await put(S.y, 'deposits', 'd1', { customerId: 'cr', amount: 20000, method: 'Cash', date: day(0), locationId: 'main' }), 403);
  ok(await put(S.m, 'deposits', 'd1', { customerId: 'cr', amount: 20000, method: 'Cash', date: day(0), locationId: 'main', no: 'HACK', refunds: [{ id: 'z', amount: 1 }] }));
  let d = await one(S.o, 'deposits', 'd1'); assert.equal(d.no, 'AV-0001'); assert.equal(d.customerName, 'Retail'); assert.deepEqual(d.refunds, []);
  const adv = (amount, o) => sale(Object.assign({ customerId: 'cr', customerName: 'Retail', lines: [line('oats', 2, 10000, 'l_o')], payments: [{ id: 'pa', method: 'Advance', amount, date: day(0) }] }, o));
  no(await put(S.s, 'sales', 'a0', adv(5000, { customerId: 'cw' })), 409, /has only 0 F/); no(await put(S.s, 'sales', 'a0', adv(5000, { customerId: '' })), 400, /Choose the customer/);
  ok(await put(S.s, 'sales', 'a1', adv(15000)));
  no(await put(S.s, 'sales', 'a2', adv(15000)), 409, /has only 5,000 F/);
  no(await put(S.m, 'deposits', 'd1', Object.assign({}, d, { refunds: [{ id: 'r1', date: day(0), amount: 6000, method: 'Cash' }] })), 409, /already used/);
  ok(await put(S.m, 'deposits', 'd1', Object.assign({}, d, { amount: 999999, refunds: [{ id: 'r1', date: day(0), amount: 5000, method: 'Cash' }] })));
  d = await one(S.o, 'deposits', 'd1'); assert.equal(d.amount, 20000, 'the amount never changes'); assert.equal(d.refunds.length, 1);
  const race = await Promise.all([1, 2, 3, 4].map((i) => put(S.m, 'deposits', 'dr' + i, { customerId: 'cw', amount: 1000, method: 'Cash', date: day(0), locationId: 'main' }))); race.forEach((r) => ok(r));
  assert.equal(new Set((await list(S.o, 'deposits')).map((x) => x.no)).size, 5, 'each advance has its own number');
  const use = await Promise.all([1, 2, 3].map((i) => put(S.s, 'sales', 'ar' + i, sale({ customerId: 'cw', customerName: 'Whole', lines: [line('oats', 1, 7000, 'l_o')], payments: [{ id: 'q' + i, method: 'Advance', amount: 4000, date: day(0) }] })))); assert.equal(use.filter((r) => r.status === 200).length, 1, 'the same advance is used once');
  const colleague = (await list(S.s, 'sales')).find((x) => x.id === 'w5'); assert.ok(!colleague || !colleague.customerName, 'a colleague\'s sale stays hidden');
});

test('a closed day keeps its stock and its money', async () => {
  const accs = async (pl) => [{ id: pl === 'main' ? 'cash' : 'cash@' + pl }].concat((await list(S.o, 'accounts')).filter((a) => !a.archived && a.locationId === pl));
  const close = async (d) => { let r = await put(S.o, 'closings', 'cl_main_' + d, { place: 'main', date: d, counts: (await accs('main')).map((a) => ({ accId: a.id, counted: 0 })) }); if (r.status === 400 && /differ|reason|explain/i.test(r.body.error)) r = await put(S.o, 'closings', 'cl_main_' + d, { place: 'main', date: d, note: 'test', counts: (await accs('main')).map((a) => ({ accId: a.id, counted: 0, reason: 'test', note: 'test' })) }); return r; };
  ok(await put(S.o, 'transfers', 't4', { no: 'TR-4', from: 'main', to: 'yde', status: 'in_transit', gaps: true, date: day(1), lines: [{ productId: 'milk', qty: 3, alloc: [{ lotId: 'l_m', qty: 3 }] }] }, 'main'));
  ok(await close(day(1)));
  const tr = (d) => ({ no: 'TR-5', from: 'main', to: 'yde', status: 'in_transit', gaps: true, date: d, lines: [{ productId: 'milk', qty: 1, alloc: [{ lotId: 'l_m', qty: 1 }] }] });
  const r = await put(S.o, 'transfers', 't5', tr(day(1)), 'main'); no(r, 409); assert.equal(r.body.code, 'locked'); ok(await put(S.o, 'transfers', 't5', tr(day(0)), 'main'));
  no(await put(S.o, 'adjustments', 'aj', { lotId: 'l_m', productId: 'milk', qty: -1, date: day(2), locationId: 'main', reason: 'Damaged' }, 'main'), 409); ok(await put(S.o, 'adjustments', 'aj', { lotId: 'l_m', productId: 'milk', qty: -1, date: day(0), locationId: 'main', reason: 'Damaged' }, 'main'));
  const l = await one(S.o, 'lots', 'l_m'); no(await put(S.o, 'lots', 'l_m', Object.assign({}, l, { qty: 25 })), 409); ok(await put(S.o, 'lots', 'l_m', Object.assign({}, l, { notes: 'ok' })));
  no(await put(S.o, 'deposits', 'dl', { customerId: 'cr', amount: 1000, method: 'Cash', date: day(1), locationId: 'main' }), 409);
  const t = await one(S.o, 'transfers', 't4'); ok(await put(S.o, 'transfers', 't4', Object.assign({}, t, { status: 'received', receivedDate: day(0), lines: [Object.assign({}, t.lines[0], { receivedQty: 2 })] }), 'yde'), 'the other branch is still open');
});

test('other editions keep working as before', async () => {
  const r = await api('POST', '/api/auth/register', null, { businessName: 'Shop ' + rnd, name: 'Sam', login: 'sh' + rnd + '@flows.test', password: 'secret12', edition: 'store' }); if (r.status !== 200) return; const t = r.body.token;
  no(await put(t, 'deposits', 'd', { customerId: 'x', amount: 5, method: 'Cash', date: day(0) }), 400, /not available/); no(await put(t, 'transfers', 't', { from: 'main', to: 'x', status: 'requested', lines: [] }), 400);
  ok(await put(t, 'products', 'p', { name: 'P', priceMax: 10, pricePlan: [{ id: 'a', from: day(0), max: 5 }] })); assert.ok(!(await one(t, 'products', 'p')).pricePlan);
});

test('containers: one spelling per shipping line, and the server keeps the history of ETD and ETA', async () => {
  const c = { name: 'C9', status: 'planning', fxRate: 600, costs: [], carrier: 'maersk line', etd: day(-5), eta: day(-40) };
  ok(await put(S.o, 'shipments', 'c9', c)); let s = await one(S.o, 'shipments', 'c9'); assert.equal(s.carrier, 'Maersk'); assert.equal(s.dateLog.length, 2);
  no(await put(S.o, 'shipments', 'c9', Object.assign({}, s, { eta: day(0) })), 400, /ETA cannot be before/); no(await put(S.o, 'shipments', 'c9', Object.assign({}, s, { departedAt: day(-9) })), 400, /use the ETD/);
  ok(await put(S.m, 'shipments', 'c9', Object.assign({}, s, { eta: day(-45), dateLog: [] }))); s = await one(S.o, 'shipments', 'c9'); assert.equal(s.dateLog.length, 2, 'the history cannot be wiped'); assert.equal(s.dateLog[1].by, 'm');
});
