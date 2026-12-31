// API tests: riders of an importer (Brocan): what a rider sees, each step, cash and pay.
//   AAHSSO_URL=http://localhost:8080 node --test test/riders-api.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const B = process.env.AAHSSO_URL || 'http://localhost:8080';
const rnd = Math.random().toString(36).slice(2, 8);
async function api(method, p, token, body) {
  const headers = {}; if (token) headers.Authorization = 'Bearer ' + token; if (body) headers['content-type'] = 'application/json';
  const r = await fetch(B + p, { method, headers, body: body ? JSON.stringify(body) : undefined }); const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}
const S = {}, U = {};
const put = (t, col, id, b) => api('PUT', '/api/data/' + col + '/' + id, t, b);
const list = async (t, col) => (await api('GET', '/api/data/' + col, t)).body.docs; const one = async (t, col, id) => (await list(t, col)).find((x) => x.id === id);
const ok = (r, m) => assert.equal(r.status, 200, (m || '') + ' ' + JSON.stringify(r.body)); const no = (r, s, re) => { assert.equal(r.status, s, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
const day = (n) => new Date(Date.now() + 3600e3 - n * 864e5).toISOString().slice(0, 10);
const sale = (o) => Object.assign({ no: 'S', date: day(0), locationId: 'main', status: 'completed', discount: 0, customerName: 'Awa', payments: [], lines: [{ productId: 'oats', name: 'Oats', qty: 2, unitPrice: 10000, alloc: [{ lotId: 'l', qty: 2 }], returns: [] }], delivery: { mode: 'local', destination: 'Bonamoussadi', address: 'Near the market', recipientName: 'Awa', recipientPhone: '677112233', fee: 2000, payer: 'client_us', payWhen: 'on_delivery', status: 'to_send' } }, o);
const me = async (k) => { const r = await api('GET', '/api/rider/me', S[k]); ok(r); return r.body; };
const post = (k, p, b) => api('POST', '/api/riders/' + p, S[k], b);
const tripId = async (k, sid) => (await me(k)).open.find((x) => x.saleId === sid).tripId;

test('set up: a team with riders; the share must be typed', async () => {
  const r = await api('POST', '/api/auth/register', null, { businessName: 'Ride ' + rnd, name: 'Olga', login: 'ro' + rnd + '@r.test', password: 'secret12', edition: 'import' }); ok(r); S.o = r.body.token;
  ok(await put(S.o, 'settings', 'main', { clockRequired: false, businessName: 'Ride', secretNote: 'margin 40%' })); ok(await put(S.o, 'locations', 'yde', { name: 'Yaounde' }));
  const mk = async (k, role, loc, rider) => { const x = await api('POST', '/api/users', S.o, { name: k, login: 'r' + k + rnd + '@r.test', password: 'secret12', role, locationId: loc, rider, perms: role === 'rider' ? { sell: true, costs: true } : undefined }); if (x.status === 200) { U[k] = x.body.user.id; S[k] = (await api('POST', '/api/auth/login', null, { login: 'r' + k + rnd + '@r.test', password: 'secret12' })).body.token; } return x; };
  no(await mk('paul', 'rider', 'main'), 400, /share/); ok(await mk('paul', 'rider', 'main', { pct: 70, limit: 50000, pay: 'keep' })); ok(await mk('jean', 'rider', 'main', { pct: 50, pay: 'later' })); ok(await mk('yves', 'rider', 'yde', { pct: 50, pay: 'keep' }));
  ok(await mk('m', 'manager', 'main')); ok(await mk('s', 'sales', 'main'));
  ok(await put(S.o, 'products', 'oats', { name: 'Oats', priceMax: 10000 })); ok(await put(S.o, 'lots', 'l', { productId: 'oats', qty: 100, unitCost: 3000, currency: 'XAF', sourceType: 'Local (Cameroon)', purchaseDate: day(9), locationId: 'main' }));
});

test('a rider sees only their own deliveries, and changes nothing else', async () => {
  ok(await put(S.s, 'sales', 's1', sale({ no: 'S-1' }))); ok(await put(S.s, 'sales', 's2', sale({ no: 'S-2' })));
  no(await post('s', 'assign', { saleId: 's1', riderId: U.yves }), 400, /another branch/); no(await post('paul', 'assign', { saleId: 's1', riderId: U.paul }), 403); ok(await post('s', 'assign', { saleId: 's1', riderId: U.paul }));
  const m = await me('paul'); assert.equal(m.open.length, 1); assert.equal(m.open[0].collect, 22000); assert.equal(m.open[0].earn, 1400); assert.ok(!/Oats|3000/.test(JSON.stringify(m)), 'no goods, no costs'); assert.equal((await me('jean')).open.length, 0);
  for (const c of ['sales', 'products', 'lots', 'customers', 'expenses', 'riders', 'ridercash', 'accounts', 'moves', 'closings', 'shipments', 'adjustments', 'transfers', 'packs', 'losses']) assert.deepEqual(await list(S.paul, c), [], c);
  assert.ok(!('secretNote' in (await one(S.paul, 'settings', 'main')))); const all = await api('GET', '/api/data?cols=sales,products', S.paul); assert.deepEqual(all.body.cols, { sales: [], products: [] });
  no(await put(S.paul, 'sales', 's9', sale()), 403); no(await put(S.paul, 'customers', 'c', { name: 'x' }), 403); no(await put(S.paul, 'ridercash', 'x', {}), 403); for (const p of ['/api/users', '/api/export', '/api/audit']) assert.ok([402, 403].includes((await api('GET', p, S.paul)).status), p);
  no(await api('GET', '/api/rider/me', S.s), 403); assert.equal((await api('GET', '/api/team-names', S.paul)).body.people.length, 1);
});

test('picked up, delivered: the bill is paid, the cash is with the rider', async () => {
  const t = await tripId('paul', 's1'); no(await post('jean', 'trip', { saleId: 's1', tripId: t, action: 'pick' }), 404); no(await post('paul', 'trip', { saleId: 's1', tripId: t, action: 'deliver', cash: 22000 }), 409, /Picked up/);
  ok(await post('paul', 'trip', { saleId: 's1', tripId: t, action: 'pick' })); no(await post('s', 'assign', { saleId: 's1', riderId: U.jean }), 409, /already picked/);
  const s = await one(S.o, 'sales', 's1'); no(await put(S.o, 'sales', 's1', Object.assign({}, s, { status: 'cancelled' })), 409, /has this order/); no(await put(S.o, 'sales', 's1', Object.assign({}, s, { delivery: { mode: 'pickup' } })), 409);
  no(await post('paul', 'trip', { saleId: 's1', tripId: t, action: 'deliver', cash: 21000 }), 400, /add up/); no(await post('paul', 'trip', { saleId: 's1', tripId: t, action: 'deliver', cash: 30000, momo: -8000 }), 400);
  const two = await Promise.all([1, 2].map(() => post('paul', 'trip', { saleId: 's1', tripId: t, action: 'deliver', cash: 22000 }))); two.forEach((r) => ok(r)); const d = await one(S.o, 'sales', 's1'); assert.equal(d.payments.length, 1, 'tapped twice, paid once'); assert.equal(d.payments[0].accountId, 'rider_main'); assert.equal(d.delivery.status, 'delivered');
  assert.deepEqual((await me('paul')).balance, { held: 22000, due: 1400, keep: 1400, toShop: 20600, toRider: 0 });
});

test('the shop saving a sale cannot change the trips or move the rider’s cash', async () => {
  const s = await one(S.o, 'sales', 's1'); const f = JSON.parse(JSON.stringify(s)); f.delivery.trips[0].earn = 99999; f.payments[0].accountId = 'cash'; delete f.payments[0].riderId; f.payments[0].amount = 1; f.notes = 'hello';
  ok(await put(S.o, 'sales', 's1', f)); const n = await one(S.o, 'sales', 's1'); assert.equal(n.notes, 'hello'); assert.equal(n.delivery.trips[0].earn, 1400); assert.equal(n.payments[0].accountId, 'rider_main'); assert.equal(n.payments[0].riderId, U.paul); assert.equal(n.payments[0].amount, 22000);
  ok(await put(S.s, 'sales', 'forge', sale({ no: 'F', delivery: Object.assign(sale().delivery, { trips: [{ id: 'x', riderId: U.paul, result: 'delivered', earn: 50000 }] }), payments: [{ id: 'z', method: 'Cash', amount: 1000, date: day(0), riderId: U.paul, accountId: 'rider_main' }] })));
  const g = await one(S.o, 'sales', 'forge'); assert.ok(!g.delivery.trips); assert.ok(!g.payments[0].riderId && !g.payments[0].accountId); assert.equal((await me('paul')).balance.due, 1400);
});

test('the cash limit, and a failed trip that pays half', async () => {
  ok(await put(S.s, 'sales', 's3', sale({ no: 'S-3', lines: [Object.assign(sale().lines[0], { qty: 3, alloc: [{ lotId: 'l', qty: 3 }] })] }))); no(await post('s', 'assign', { saleId: 's3', riderId: U.paul }), 409, /over the limit/); ok(await post('s', 'assign', { saleId: 's2', riderId: U.paul }));
  const t = await tripId('paul', 's2'); ok(await post('paul', 'trip', { saleId: 's2', tripId: t, action: 'pick' })); no(await post('paul', 'trip', { saleId: 's2', tripId: t, action: 'fail' }), 400, /why/); no(await post('paul', 'trip', { saleId: 's2', tripId: t, action: 'fail', reason: 'Other' }), 400); ok(await post('paul', 'trip', { saleId: 's2', tripId: t, action: 'fail', reason: 'Customer not there' }));
  const s = await one(S.o, 'sales', 's2'); assert.equal(s.delivery.status, 'to_send'); assert.equal(s.payments.length, 0); assert.equal(s.delivered, false); assert.equal((await me('paul')).balance.due, 2100);
  ok(await post('s', 'assign', { saleId: 's2', riderId: U.jean })); assert.equal((await one(S.o, 'sales', 's2')).delivery.trips.length, 2, 'both trips are kept'); ok(await post('s', 'assign', { saleId: 's2', riderId: null })); assert.equal((await one(S.o, 'sales', 's2')).delivery.trips.length, 1, 'taken back before pick-up: no trip, no pay');
});

test('paid by mobile money: a reference is needed and the shop checks it', async () => {
  ok(await post('s', 'assign', { saleId: 's2', riderId: U.jean })); const t = await tripId('jean', 's2'); ok(await post('jean', 'trip', { saleId: 's2', tripId: t, action: 'pick' }));
  no(await post('jean', 'trip', { saleId: 's2', tripId: t, action: 'deliver', cash: 2000, momo: 20000, method: 'MTN MoMo' }), 400); no(await post('jean', 'trip', { saleId: 's2', tripId: t, action: 'deliver', cash: 2000, momo: 20000, method: 'Bank', ref: 'x' }), 400);
  ok(await post('jean', 'trip', { saleId: 's2', tripId: t, action: 'deliver', cash: 2000, momo: 20000, method: 'MTN MoMo', ref: 'MM123' })); assert.deepEqual((await me('jean')).balance, { held: 2000, due: 1000, keep: 0, toShop: 2000, toRider: 1000 });
  no(await post('jean', 'trip', { saleId: 's2', tripId: t, action: 'momo_ok' }), 403); ok(await post('s', 'trip', { saleId: 's2', tripId: t, action: 'momo_ok' }));
});

test('handing over: the rider asks, the shop counts, the missing part stays', async () => {
  no(await post('paul', 'handover', { cash: 99999 }), 400, /only owe/); ok(await post('paul', 'handover', { cash: 19900 })); ok(await post('paul', 'handover', { cash: 19000 })); const p = (await list(S.o, 'ridercash')).filter((x) => x.status === 'pending'); assert.equal(p.length, 1, 'asked twice: one request'); assert.equal((await me('paul')).balance.held, 22000);
  no(await post('s', 'handover', { id: p[0].id, cash: 19000 }), 403); no(await post('m', 'handover', { id: p[0].id, cash: 25000 }), 400, /More than/); no(await post('m', 'handover', { id: p[0].id }), 400);
  const r = await post('m', 'handover', { riderId: U.paul, cash: 18900 }); ok(r); assert.equal(r.body.short, 1000); const b = (await me('paul')).balance; assert.deepEqual([b.held, b.due, b.toShop], [1000, 0, 1000]); assert.ok(!(await list(S.o, 'ridercash')).some((x) => x.status === 'pending')); no(await post('m', 'handover', { id: p[0].id, cash: 1 }), 409);
  const s = await one(S.o, 'sales', 's1'); no(await put(S.o, 'sales', 's1', Object.assign({}, s, { payments: [] })), 409, /already handed over/);
  const u = (o) => api('PATCH', '/api/users/' + U.paul, S.o, o); no(await u({ active: false }), 409, /still holds/); no(await u({ role: 'sales' }), 409); no(await u({ locationId: 'yde' }), 409); ok(await u({ rider: { pct: 60, limit: '', pay: 'keep' } })); assert.equal((await me('paul')).rider.pct, 60); assert.equal((await one(S.o, 'sales', 's1')).delivery.trips[0].earn, 1400, 'past trips keep their share');
  ok(await post('m', 'handover', { riderId: U.paul, cash: 1000 })); ok(await u({ active: false })); assert.equal((await api('GET', '/api/rider/me', S.paul)).status, 401);
});

test('paying a rider, and taking a record back', async () => {
  no(await post('s', 'pay', { riderId: U.jean, cash: 1000 }), 403); no(await post('m', 'pay', { riderId: U.jean, cash: 1500 }), 400, /More than/); ok(await post('m', 'pay', { riderId: U.jean, cash: 0, offset: true })); assert.deepEqual((await me('jean')).balance, { held: 1000, due: 0, keep: 0, toShop: 1000, toRider: 0 });
  const x = (await list(S.o, 'ridercash')).find((y) => y.riderId === U.jean); ok(await post('m', 'handover', { id: x.id, action: 'cancel' })); assert.equal((await me('jean')).balance.held, 2000); no(await put(S.o, 'ridercash', x.id, Object.assign({}, x, { cash: 5 })), 409);
  ok(await post('m', 'pay', { riderId: U.jean, cash: 1000 })); assert.equal((await me('jean')).balance.toRider, 0);
});

test('after the day is closed a delivery still goes through; money for the till is dated the next day', async () => {
  ok(await post('s', 'assign', { saleId: 's3', riderId: U.jean })); const t = await tripId('jean', 's3'); ok(await post('jean', 'trip', { saleId: 's3', tripId: t, action: 'pick' }));
  const KC = require('../public/compute.js'); const raw = { settings: await one(S.o, 'settings', 'main') }; for (const c of ['accounts', 'locations', 'sales', 'bills', 'expenses', 'claims', 'cargo', 'assets', 'capital', 'moves', 'closings', 'deposits', 'riders', 'ridercash']) raw[c] = await list(S.o, c);
  const St = Object.assign({}, KC.DEFAULT_SETTINGS, raw.settings); ok(await put(S.o, 'closings', 'cl_main_' + day(0), { place: 'main', date: day(0), counts: KC.placeAccounts(raw, St, 'main', KC.accountBalances(raw, St, day(0))).map((a) => ({ accId: a.id, counted: a.bal })) }));
  ok(await post('jean', 'trip', { saleId: 's3', tripId: t, action: 'deliver', cash: 12000, momo: 20000, method: 'Orange Money', ref: 'OM9' })); const s = await one(S.o, 'sales', 's3'); assert.equal(s.payments.find((p) => p.method === 'Cash').date, day(0)); assert.equal(s.payments.find((p) => p.method !== 'Cash').date, day(-1));
  ok(await post('m', 'handover', { riderId: U.jean, cash: 14000 })); assert.equal((await list(S.o, 'ridercash')).filter((x) => x.riderId === U.jean && x.type === 'handover')[0].date, day(-1));
});

test('other editions have no riders', async () => {
  const r = await api('POST', '/api/auth/register', null, { businessName: 'Shop ' + rnd, name: 'Sam', login: 'rs' + rnd + '@r.test', password: 'secret12', edition: 'store' }); if (r.status !== 200) return;
  no(await api('POST', '/api/users', r.body.token, { name: 'x', login: 'x' + rnd + '@r.test', password: 'secret12', role: 'rider', rider: { pct: 5, pay: 'keep' } }), 400); no(await api('POST', '/api/riders/assign', r.body.token, { saleId: 'a' }), 404);
});
