// Riders (Brocan): shares, cash with riders, limits, closed days. Pure rules in public/compute.js
const test = require('node:test');
const assert = require('node:assert/strict');
const KC = require('../public/compute.js');
const S = Object.assign({}, KC.DEFAULT_SETTINGS);
const trip = (o) => Object.assign({ id: 't1', riderId: 'r1', riderName: 'Paul', pct: 70, base: 2000, at: '2026-12-01T08:00:00Z' }, o);
const sale = (o) => Object.assign({ id: 's1', date: '2026-12-01', locationId: 'main', status: 'completed', discount: 0, lines: [{ productId: 'p', qty: 1, unitPrice: 20000, returns: [] }], payments: [], delivery: { mode: 'local', fee: 2000, payer: 'client_us', payWhen: 'on_delivery', status: 'to_send', trips: [] } }, o);
const done = (o) => sale({ payments: [{ id: 'p1', date: '2026-12-01', method: 'Cash', amount: 22000, byId: 'r1', riderId: 'r1', tripId: 't1', accountId: 'rider_main' }], delivery: { mode: 'local', fee: 2000, payer: 'client_us', payWhen: 'on_delivery', status: 'delivered', trips: [trip({ result: 'delivered', earn: 1400, cash: 22000, momo: 0, endedAt: '2026-12-01T10:00:00Z' })] }, ...o });
const raw = (o) => Object.assign({ settings: S, accounts: [], locations: [{ id: 'yde', name: 'Yaounde' }], sales: [], riders: [{ id: 'r1', name: 'Paul', pct: 70, pay: 'keep', limit: 50000 }], ridercash: [] }, o);
const hand = (o) => Object.assign({ id: 'h1', type: 'handover', status: 'confirmed', riderId: 'r1', riderName: 'Paul', locationId: 'main', date: '2026-12-01', cash: 20600, kept: 1400 }, o);
const bal = (r, id) => (KC.accountBalances(r, S).rows.find((x) => x.id === id) || {}).bal;

test('the share is a percentage of the fee, half for a failed trip', () => {
  assert.equal(KC.riderPay(2000, 70), 1400); assert.equal(KC.riderPay(2000, 70, true), 700); assert.equal(KC.riderPay(1500, 33), 495); assert.equal(KC.riderPay(0, 70), 0);
});
test('the share is never guessed: it must be typed', () => {
  assert.match(KC.riderCheck({ pay: 'keep' }), /share/); assert.match(KC.riderCheck({ pct: 120, pay: 'keep' }), /share/); assert.match(KC.riderCheck({ pct: 50, pay: 'x' }), /paid/); assert.match(KC.riderCheck({ pct: 50, pay: 'keep', limit: -1 }), /limit/); assert.equal(KC.riderCheck({ pct: 0, pay: 'later', limit: null }), '');
});
test('goods 20,000 + fee 2,000 at 70%: collects 22,000, keeps 1,400, hands over 20,600', () => {
  const b = KC.riderBalance(raw({ sales: [done()] }), 'r1'); assert.deepEqual([b.held, b.due, b.keep, b.toShop, b.toRider], [22000, 1400, 1400, 20600, 0]);
  const p = KC.riderBalance(raw({ sales: [done()], riders: [{ id: 'r1', pct: 70, pay: 'later' }] }), 'r1'); assert.deepEqual([p.toShop, p.toRider], [22000, 1400]);
  const m = done(); m.payments = [{ id: 'p1', date: '2026-12-01', method: 'MTN MoMo', amount: 22000, riderId: 'r1', tripId: 't1' }]; const q = KC.riderBalance(raw({ sales: [m] }), 'r1'); assert.deepEqual([q.held, q.toShop, q.toRider], [0, 0, 1400], 'paid by mobile money: the shop owes the share');
});
test('a short handover stays on the rider, and the next share is taken off it', () => {
  const r = raw({ sales: [done()], ridercash: [hand({ cash: 15600 })] }); let b = KC.riderBalance(r, 'r1'); assert.deepEqual([b.held, b.due, b.toShop], [5000, 0, 5000]);
  r.sales.push(Object.assign(done(), { id: 's2', payments: [] })); b = KC.riderBalance(r, 'r1'); assert.deepEqual([b.held, b.keep, b.toShop], [5000, 1400, 3600]);
  r.ridercash.push(hand({ id: 'h2', status: 'pending', cash: 3600 })); assert.equal(KC.riderBalance(r, 'r1').held, 5000, 'nothing counts before the shop confirms');
});
test('cash stays out of the till until the handover', () => {
  const a = raw({ sales: [done()] }); assert.equal(bal(a, 'cash'), 0); assert.equal(bal(a, 'rider_main'), 22000);
  const b = raw({ sales: [done()], ridercash: [hand()] }); assert.equal(bal(b, 'cash'), 20600); assert.equal(bal(b, 'rider_main'), 0);
  const c = raw({ sales: [done()], ridercash: [hand(), hand({ id: 'h2', type: 'payout', cash: 500, kept: 0 })] }); assert.equal(bal(c, 'cash'), 20100);
  const total = (r) => KC.moneyLedger(r, S).lines.reduce((t, x) => t + x.dir * x.amount, 0); assert.equal(total(a), 22000); assert.equal(total(b), 20600);
  const y = done(); y.locationId = 'yde'; y.payments[0].accountId = 'rider_yde'; const d = raw({ sales: [y], ridercash: [hand({ locationId: 'yde' })] }); assert.equal(bal(d, 'till_yde'), 20600); assert.equal(bal(d, 'cash'), 0);
  assert.ok(!KC.collectedBy(a, 'r1', '2026-12-01').total, 'not part of the staff cash handover');
});
test('a branch till is still found when the business has riders', () => {
  const r = raw({ accounts: [{ id: 'own', name: 'Till Y', kind: 'cash', currency: 'XAF', locationId: 'yde' }] }); assert.equal(KC.accountPicker(r, S).pick('', 'Cash', null, '2026-12-01', 'yde').id, 'own'); assert.ok(!KC.moneyAccounts(raw({ riders: [] }), S).some((a) => a.rider), 'nothing changes without riders');
});
test('cash with riders is not counted when closing the day, and a closed day takes a late delivery', () => {
  const r = raw({ sales: [done()] }); assert.ok(!KC.placeAccounts(r, S, 'main').some((a) => a.rider));
  r.closings = [{ id: 'cl', place: 'main', date: '2026-12-01', counts: [] }]; const before = sale({ date: '2026-12-01' });
  assert.equal(KC.lockCheck('sales', done(), before, r, S), null); assert.match(KC.lockCheck('ridercash', hand(), null, r, S), /closed/); assert.equal(KC.openDay(r, 'main', '2026-12-01'), '2026-12-02'); assert.equal(KC.openDay(r, 'main', '2026-12-05'), '2026-12-05');
  const till = done(); delete till.payments[0].accountId; assert.match(KC.lockCheck('sales', till, before, r, S), /closed/, 'cash in the till stays locked');
});
test('the cash limit counts what they hold and what they are about to collect', () => {
  const R = { name: 'Paul', limit: 50000 }; assert.equal(KC.riderLimit(R, { held: 0, carrying: 0 }, 90000), '', 'one big order can go'); assert.equal(KC.riderLimit(R, { held: 22000, carrying: 0 }, 28000), ''); assert.match(KC.riderLimit(R, { held: 22000, carrying: 10000 }, 28000), /over the limit/);
  assert.equal(KC.riderLimit(R, { held: 60000, carrying: 0 }, 0), '', 'an order already paid can go'); assert.equal(KC.riderLimit({ name: 'P', limit: null }, { held: 9e6, carrying: 0 }, 5), '');
});
test('a rider never has a permission, whatever is ticked', () => {
  const p = KC.permsFor({ role: 'rider', perms: { sell: true, costs: true } }, { rider: { label: 'x', perms: ['sell', 'settings'] } }); assert.ok(Object.values(p).every((v) => v === false));
});
test('where a delivery stands', () => {
  const st = (d) => KC.rideState({ delivery: Object.assign({ mode: 'local', status: 'to_send' }, d) });
  assert.equal(st({}), 'to_send'); assert.equal(st({ trips: [trip()] }), 'given'); assert.equal(st({ status: 'sent', trips: [trip({ pickedAt: 'x' })] }), 'road'); assert.equal(st({ trips: [trip({ result: 'failed' })] }), 'failed'); assert.equal(st({ trips: [trip({ result: 'failed' }), trip({ id: 't2' })] }), 'given'); assert.equal(st({ status: 'sent' }), 'sent');
});
