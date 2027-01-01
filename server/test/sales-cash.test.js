// Sales and cash summary: day, week, month and year side by side. Pure rules in public/compute.js
const test = require('node:test');
const assert = require('node:assert/strict');
const KC = require('../public/compute.js');
const S = Object.assign({}, KC.DEFAULT_SETTINGS);
const sale = (id, date, amount, pays, o) => Object.assign({ id, date, status: 'completed', locationId: 'main', discount: 0, lines: [{ productId: 'p', qty: 1, unitPrice: amount, returns: [] }], payments: pays.map((p, i) => Object.assign({ id: id + i, date, method: 'Cash' }, p)) }, o);
// Wed 30 Dec 2026: its week starts on Mon 28 Dec
const raw = (o) => Object.assign({ settings: S, accounts: [], locations: [], moves: [], bills: [], deposits: [],
  capital: [{ id: 'opening', type: 'opening', date: '2026-11-01', accounts: [{ id: 'cash', amount: 100000 }, { id: 'mtn', amount: 50000 }] }, { id: 'd1', type: 'drawing', date: '2026-12-30', amount: 10000, method: 'Cash' }, { id: 'i1', type: 'injection', date: '2026-12-29', amount: 7000, method: 'Cash' }],
  sales: [sale('a', '2026-12-30', 20000, [{ amount: 15000 }]), sale('b', '2026-12-28', 30000, [{ amount: 30000, method: 'MTN MoMo' }]), sale('c', '2026-12-01', 9000, [{ amount: 4000 }, { amount: 5000, date: '2026-12-30' }]),
    sale('d', '2026-11-10', 8000, [{ amount: 8000 }]), sale('old', '2026-10-10', 999, [{ amount: 999 }]), sale('x', '2026-12-30', 777, [], { status: 'cancelled' })],
  expenses: [{ id: 'e1', date: '2026-12-30', category: 'Transport', amount: 2000, method: 'Cash' }, { id: 'e2', date: '2026-12-02', category: 'Rent', amount: 6000, method: 'MTN MoMo' }] }, o);
const run = (r, o) => KC.salesCash(r, S, Object.assign({ today: '2026-12-31' }, o));
const g = (r, k) => r.groups.find((x) => x.key === k);
/** brought forward + in less expenses + moved − withdrawn + exchange rate = total, in every column and every group */
const adds = (r) => { r.groups.concat().forEach((x) => r.cols.forEach((c, i) => assert.ok(Math.abs(x.bf[i] + x.net[i] + x.moved[i] - x.drawn[i] + x.fx[i] - x.total[i]) < 0.01, x.key + ' ' + c.key)));
  const t = r.totals; r.cols.forEach((c, i) => assert.ok(Math.abs(t.bf[i] + t.balance[i] + t.other[i] + t.moved[i] - t.drawn[i] + t.fx[i] - t.total[i]) < 0.01, 'all ' + c.key)); };

test('blank date: the latest day recorded, with its week from Monday, month and year', () => {
  const r = run(raw()); assert.equal(r.day, '2026-12-30');
  assert.deepEqual(r.cols.map((c) => c.from), ['2026-12-30', '2026-12-28', '2026-12-01', '2026-11-01'], 'the year starts with the starting capital');
  assert.deepEqual(r.cols.map((c) => c.days), [1, 3, 5, 6]);
});
test('income, expenses and balance', () => {
  const t = run(raw()).totals; assert.deepEqual(t.sales, [15000, 45000, 49000, 57000]); assert.deepEqual(t.debt, [5000, 5000, 5000, 5000]);
  assert.deepEqual(t.income, [20000, 50000, 54000, 62000]); assert.deepEqual(t.expenses, [2000, 2000, 8000, 8000]); assert.deepEqual(t.balance, [18000, 48000, 46000, 54000]); assert.deepEqual(t.other, [0, 7000, 7000, 7000]);
});
test('each kind of account adds up, and the total is what the accounts hold', () => {
  const r = raw(); const c = run(r); adds(c); assert.deepEqual(g(c, 'cash').bf, [119000, 112000, 108000, 100000]); assert.deepEqual(g(c, 'cash').drawn, [10000, 10000, 10000, 10000]);
  assert.deepEqual(g(c, 'mtn').total, [74000, 74000, 74000, 74000]); assert.equal(Math.round(c.totals.total[0]), Math.round(KC.accountBalances(r, S, '2026-12-30').total));
  assert.deepEqual(c.groups.map((x) => x.key), ['cash', 'mtn', 'om'], 'nothing in the bank: not shown');
});
test('an advance and a tip are income, a refund is an expense', () => {
  const c = run(raw({ deposits: [{ id: 'dp', date: '2026-12-30', amount: 3000, method: 'Cash', refunds: [{ id: 'r', date: '2026-12-30', amount: 1000, method: 'Cash' }] }] })); adds(c);
  assert.equal(c.totals.advance[0], 3000); assert.equal(c.totals.expenses[0], 3000); assert.ok(c.expenses.some((e) => e.key === 'refunds'));
});
test('banking the till is neither income nor expense', () => {
  const c = run(raw({ moves: [{ id: 'm', date: '2026-12-30', fromId: 'cash', toId: 'bank', sent: 40000 }] })); adds(c);
  assert.equal(g(c, 'cash').moved[0], -40000); assert.equal(g(c, 'bank').total[0], 40000); assert.equal(c.totals.moved[0], 0); assert.equal(c.totals.income[0], 20000);
});
test('a dollar account: at the rate of the day, with what the rate changed', () => {
  const S2 = Object.assign({}, S, { fxRates: { USD: 620 }, fxHist: { USD: [['0000-01-01', 600], ['2026-12-30', 620]] } });
  const r = raw({ settings: S2, accounts: [{ id: 'usd', name: 'Zelle', kind: 'bank', currency: 'USD', country: 'US' }] }); r.capital[0].accounts.push({ id: 'usd', amount: 100 }); r.capital[0].rates = { USD: 600 };
  const c = KC.salesCash(r, S2, { today: '2026-12-31' }); adds(c); const u = g(c, 'cur:USD'); assert.deepEqual(u.bf, [60000, 60000, 60000, 60000]); assert.deepEqual(u.total, [62000, 62000, 62000, 62000]); assert.deepEqual(u.fx, [2000, 2000, 2000, 2000]); assert.equal(u.accounts[0].bal, 100);
});
test('an earlier day, a day before the start, and a future day', () => {
  assert.deepEqual(run(raw(), { day: '2026-12-29' }).totals.income, [0, 30000, 34000, 42000]); assert.equal(run(raw(), { day: '2026-01-01' }).day, '2026-11-01'); assert.equal(run(raw(), { day: '2027-05-01' }).day, '2026-12-31');
  const e = run({ settings: S, sales: [], expenses: [] }); assert.equal(e.day, '2026-12-31'); assert.equal(e.totals.total[0], 0); assert.equal(e.cols[3].days, 0);
});
test('one branch on its own, then the whole business', () => {
  const full = raw({ locations: [{ id: 'yde', name: 'Yaounde' }] }); full.sales.push(sale('y', '2026-12-30', 2500, [{ amount: 2500 }], { locationId: 'yde' }));
  const place = Object.assign({}, full, { _full: full, _place: 'yde', sales: full.sales.filter((s) => s.locationId === 'yde') });
  const p = run(place), a = run(full); adds(p); adds(a); assert.equal(p.totals.income[0], 2500); assert.equal(a.totals.income[0], 22500);
  assert.equal(a.groups.find((x) => x.key === 'cash').accounts.length, 2, 'both tills under Cash');
});
test('suppliers and loans owed on a past day', () => {
  const r = { bills: [{ id: 'b', date: '2026-12-01', amount: 5000, currency: 'XAF', payments: [{ id: 'p', date: '2026-12-20', amount: 2000 }] }], funders: [], loans: [{ id: 'l', principal: 9000, startDate: '2026-12-10' }], capital: [{ id: 'q', type: 'repayment', loanId: 'l', date: '2026-12-15', amount: 1000 }] };
  assert.deepEqual(['2026-11-30', '2026-12-10', '2026-12-31'].map((d) => KC.owedSuppliersAt(r, S, d)), [0, 5000, 3000]); assert.deepEqual(['2026-12-01', '2026-12-10', '2026-12-31'].map((d) => KC.loansOwedAt(r, d)), [0, 9000, 8000]);
});
