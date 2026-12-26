// API tests: money in more than one currency — accounts, money moved between them, who may do what.
//   AAHSSO_URL=http://localhost:8080 node --test test/money-api.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const B = process.env.AAHSSO_URL || 'http://localhost:8080';
const rnd = Math.random().toString(36).slice(2, 8);
async function api(method, p, token, body) {
  const headers = {}; if (token) headers.Authorization = 'Bearer ' + token; if (body) headers['content-type'] = 'application/json';
  const r = await fetch(B + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}
const S = {};
const put = (t, col, id, body) => api('PUT', '/api/data/' + col + '/' + id, t, body);
const list = async (t, col) => (await api('GET', '/api/data/' + col, t)).body;
const docs = (b) => (Array.isArray(b) ? b : (b && (b.docs || b.data)) || []);

test('an importer keeps a US bank in dollars; names are unique and the currency stays', async () => {
  const r = await api('POST', '/api/auth/register', null, { businessName: 'Douala Imports ' + rnd, name: 'Ama', login: 'ama' + rnd + '@money.test', password: 'secret12', edition: 'import' });
  assert.equal(r.status, 200, JSON.stringify(r.body)); S.o = r.body.token;
  assert.equal((await put(S.o, 'accounts', 'ac_us', { name: 'US bank', kind: 'bank', country: 'US', currency: 'USD', bank: 'Chase', last4: '1234', since: '2026-10-01' })).status, 200);
  const dup = await put(S.o, 'accounts', 'ac_us2', { name: 'us BANK', kind: 'bank', country: 'US', currency: 'USD' });
  assert.equal(dup.status, 400); assert.match(dup.body.error, /already have an account/);
  assert.equal((await put(S.o, 'accounts', 'ac_x', { name: 'Cash', kind: 'cash', currency: 'XAF' })).status, 400, 'the built-in names are taken');
  const cur = await put(S.o, 'accounts', 'ac_us', { name: 'US bank', kind: 'bank', country: 'US', currency: 'EUR' });
  assert.equal(cur.status, 400); assert.match(cur.body.error, /currency of an account cannot change/);
  assert.equal((await put(S.o, 'accounts', 'ac_bad', { name: 'Wallet', kind: 'mobile', country: 'CM', currency: 'XAF', phone: '12' })).status, 400, 'a phone number that cannot be real');
  const mo = await put(S.o, 'accounts', 'ac_mo', { name: 'Shop MoMo', kind: 'mobile', provider: 'MTN MoMo', country: 'CM', currency: 'XAF', phone: '6 77 00 00 00' });
  assert.equal(mo.status, 200);
  const all = docs(await list(S.o, 'accounts'));
  assert.equal(all.find((a) => a.id === 'ac_mo').phone, '+237677000000', 'numbers are kept in one format');
  assert.equal((await api('DELETE', '/api/data/accounts/cash', S.o)).status, 400, 'a built-in account is hidden, never deleted');
  assert.equal((await put(S.o, 'accounts', 'cash', { archived: true })).status, 200, 'but it can be hidden');
});

test('money moved abroad: not income, the charges become an expense, deleting the move removes them', async () => {
  const bad = await put(S.o, 'moves', 'mv_1', { date: '2026-12-15', fromId: 'bank', toId: 'ac_us', sent: 1240000 });
  assert.equal(bad.status, 400); assert.match(bad.body.error, /arrived in US bank/);
  assert.equal((await put(S.o, 'moves', 'mv_2', { date: '2026-12-15', fromId: 'bank', toId: 'bank', sent: 5 })).status, 400);
  assert.equal((await put(S.o, 'moves', 'mv_1', { date: '2026-12-15', fromId: 'bank', toId: 'ac_us', sent: 1240000, received: 2000, fee: 5000, byId: 'someone-else' })).status, 200);
  let mv = docs(await list(S.o, 'moves')).find((m) => m.id === 'mv_1');
  assert.notEqual(mv.byId, 'someone-else', 'the server says who moved it');
  let e = docs(await list(S.o, 'expenses')).find((x) => x.id === 'e_mv_mv_1');
  assert.ok(e, 'the charges are an expense'); assert.equal(e.amount, 5000); assert.equal(e.accountId, 'bank'); assert.equal(e.moveId, 'mv_1');
  // charges taken in dollars, from the US bank: kept in dollars at the rate of the day
  assert.equal((await put(S.o, 'moves', 'mv_3', { date: '2026-12-16', fromId: 'ac_us', toId: 'bank', sent: 100, received: 61000, fee: 2 })).status, 200);
  e = docs(await list(S.o, 'expenses')).find((x) => x.id === 'e_mv_mv_3');
  assert.equal(e.currency, 'USD'); assert.equal(e.fAmount, 2); assert.ok(e.amount > 0);
  // no charges any more: the expense goes
  assert.equal((await put(S.o, 'moves', 'mv_1', { date: '2026-12-15', fromId: 'bank', toId: 'ac_us', sent: 1240000, received: 2000, fee: 0 })).status, 200);
  assert.ok(!docs(await list(S.o, 'expenses')).some((x) => x.id === 'e_mv_mv_1'));
  assert.equal((await api('DELETE', '/api/data/moves/mv_3', S.o)).status, 200);
  assert.ok(!docs(await list(S.o, 'expenses')).some((x) => x.id === 'e_mv_mv_3'), 'deleting the move deletes its charges');
});

test('who may: a sales rep neither adds accounts nor moves money, nor sees the moves; a manager moves money', async () => {
  const s = await api('POST', '/api/users', S.o, { name: 'Sid', login: 'sid' + rnd + '@money.test', password: 'secret12', role: 'sales' }); assert.equal(s.status, 200, JSON.stringify(s.body));
  const m = await api('POST', '/api/users', S.o, { name: 'Meg', login: 'meg' + rnd + '@money.test', password: 'secret12', role: 'manager' }); assert.equal(m.status, 200, JSON.stringify(m.body));
  const st = docs(await list(S.o, 'settings')).find((x) => x.id === 'main') || {}; delete st.id;
  assert.equal((await put(S.o, 'settings', 'main', Object.assign(st, { clockRequired: false }))).status, 200); // staff work without clocking in here
  S.s = (await api('POST', '/api/auth/login', null, { login: 'sid' + rnd + '@money.test', password: 'secret12' })).body.token;
  S.m = (await api('POST', '/api/auth/login', null, { login: 'meg' + rnd + '@money.test', password: 'secret12' })).body.token;
  assert.ok(S.s && S.m);
  assert.equal((await put(S.s, 'accounts', 'ac_s', { name: 'Mine', kind: 'cash', currency: 'XAF' })).status, 403);
  assert.equal((await put(S.s, 'moves', 'mv_s', { date: '2026-12-15', fromId: 'cash', toId: 'bank', sent: 1000 })).status, 403);
  assert.equal(docs(await list(S.s, 'moves')).length, 0, 'moves are hidden from a sales rep');
  assert.ok(docs(await list(S.s, 'accounts')).some((a) => a.id === 'ac_us'), 'the accounts list is there to choose from');
  assert.equal((await put(S.m, 'accounts', 'ac_m', { name: 'Mine', kind: 'cash', currency: 'XAF' })).status, 403, 'a manager does not add accounts');
  const mm = await put(S.m, 'moves', 'mv_m', { date: '2026-12-15', fromId: 'cash', toId: 'bank', sent: 1000 }); assert.equal(mm.status, 200, 'a manager banks the till: ' + JSON.stringify(mm.body));
});

test('closing the day: the server works out what was expected, locks the day, and only the owner reopens it', async () => {
  const day = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), before = new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10), after = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  assert.equal((await put(S.o, 'accounts', 'cash', { archived: false })).status, 200); // hidden in the first test
  assert.equal((await put(S.o, 'expenses', 'e_cl1', { date: day, amount: 2000, method: 'Cash', category: 'Transport' })).status, 200);
  const accs = docs(await list(S.o, 'accounts'));
  const mine = [{ id: 'cash' }].concat(accs.filter((a) => !a.archived && a.locationId === 'main'));
  const miss = await put(S.m, 'closings', 'cl_main_' + day, { place: 'main', date: day, counts: [] });
  assert.equal(miss.status, 400); assert.match(miss.body.error, /Count every account/);
  const counts = mine.map((a) => ({ accId: a.id, counted: a.id === 'cash' ? -2500 : 0, expected: 999999 }));
  const wrongId = await put(S.m, 'closings', 'cl_main_x', { place: 'main', date: day, counts }); assert.equal(wrongId.status, 400);
  const ok = await put(S.m, 'closings', 'cl_main_' + day, { place: 'main', date: day, counts, countedBy: 'Meg' }); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const cl = docs(await list(S.o, 'closings')).find((x) => x.id === 'cl_main_' + day);
  const cash = cl.counts.find((n) => n.accId === 'cash'); assert.ok(cash && cash.expected !== 999999, 'the server sets what was expected');
  assert.equal(cash.diff, -2500 - cash.expected); assert.equal(cl.by, 'Meg');
  // locked: no expense on or before the day, nothing deleted; after it, fine
  const lk = await put(S.o, 'expenses', 'e_cl2', { date: before, amount: 500, method: 'Cash', category: 'Transport' });
  assert.equal(lk.status, 409); assert.match(lk.body.error, /is closed at/);
  assert.equal((await api('DELETE', '/api/data/expenses/e_cl1', S.o)).status, 409);
  assert.equal((await put(S.o, 'expenses', 'e_cl3', { date: after, amount: 500, method: 'Cash', category: 'Transport' })).status, 200);
  assert.equal((await put(S.m, 'closings', 'cl_main_' + before, { place: 'main', date: before, counts })).status, 400, 'an earlier day is already locked');
  assert.equal((await put(S.m, 'closings', 'cl_main_' + day, Object.assign({}, cl, { counts: [] }))).status, 400, 'a closing never changes');
  // only the owner reopens
  assert.equal((await put(S.m, 'closings', 'cl_main_' + day, Object.assign({}, cl, { reopened: true }))).status, 400);
  const rs = await put(S.s, 'closings', 'cl_main_' + day, Object.assign({}, cl, { reopened: true })); assert.equal(rs.status, 400); assert.match(rs.body.error, /Only the owner/);
  const ro = await put(S.o, 'closings', 'cl_main_' + day, Object.assign({}, cl, { reopened: true })); assert.equal(ro.status, 200, JSON.stringify(ro.body));
  assert.equal((await put(S.o, 'expenses', 'e_cl2', { date: before, amount: 500, method: 'Cash', category: 'Transport' })).status, 200, 'reopened: free again');
  assert.equal((await api('DELETE', '/api/data/closings/cl_main_' + day, S.o)).status, 403, 'a closing is never deleted');
});
