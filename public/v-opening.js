/* Aahsso — starting capital: where the business stands on the day it starts with Aahsso.
   Six steps: Location & Currency (the shops and warehouses, the currencies) → Money (each till, bank and wallet, in its own currency)
   → Goods (stock at each place, equipment) → Owners (what each put in) → Debts (loans, suppliers you owe, customers
   who owe you) → Review. A panel beside the steps shows the net worth as it is typed.
   Everything typed becomes a real record: products and stock at their place, equipment, supplier bills, customers'
   debts and loans — so stock, net worth, the cash handover and the debts lists all start from the same day.
   (A new business only has Location & Currency → Owners → Review: the owners' money is all it has.) */
if (!IP.flag) IP.flag = '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>';
if (!IP.store) IP.store = '<path d="M4 10v10h16V10M3 10l2-6h14l2 6M3 10h18M9 20v-5h6v5"/>';
if (!IP.box) IP.box = '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>';
if (!IP.tool) IP.tool = '<path d="M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2z"/>';
if (!IP.user) IP.user = '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>';

const PLACE_TYPES = ['Shop', 'Online', 'Warehouse', 'Market stall', 'Depot', 'Office'];
const PACKS = [['Carton', 'Cartons'], ['Box', 'Boxes'], ['Bag', 'Bags'], ['Crate', 'Crates'], ['Pack', 'Packs'], ['Bale', 'Bales'], ['Dozen', 'Dozens'], ['Sack', 'Sacks'], ['Drum', 'Drums']];
const packPl = (k, n) => { const r = PACKS.find((x) => x[0] === k) || [k, k + 's']; return n === 1 ? r[0] : r[1]; };
/** anything recorded already: the main currency can no longer change (every saved amount is in it) */
const homeLocked = () => K.raw.sales.some((s) => !s.opening) || K.raw.lots.some((l) => !l.opening) || K.raw.expenses.length > 0 || K.raw.bills.some((b) => !b.opening) || K.raw.capital.some((e) => e && e.type !== 'opening' && !e.opening);
const canBranches = () => has('branches') && can('settings') && (!planMax('maxLocations') || placeList().length < planMax('maxLocations'));
const importer = () => !isStore();

A.capOpening = () => {
  const op = byId('capital', 'opening');
  if (op) return openingWizard(op.mode || 'existing');
  const sh = openSheet({ title: 'Starting capital', body: '<p class="cap-sub">How is the business starting with Aahsso?</p><div class="cap-choice">' +
    '<button type="button" data-mode="new"><i>' + ic('plus') + '</i><b>New business</b><span>Starting today. Just enter what each owner puts in.</span><em>Start with a clean slate</em></button>' +
    '<button type="button" data-mode="existing"><i>' + ic('chart') + '</i><b>Existing business</b><span>Already running. Enter your places, money, goods, owners and debts as of a date.</span><em>Run the setup</em></button></div>' });
  sh.classList.add('cap-sheet');
  sh.addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) { closeSheet(); openingWizard(b.dataset.mode); } });
};

function openingWizard(mode) {
  const op = byId('capital', 'opening') || {}; const S0 = S(); const base0 = baseCode();
  /** the country goods bought abroad wait in: their own, else the one of their money; it joins "Where you buy" so it stays listed */
  const abroadOf = (l) => { const c = [l.buyCountry, KC.countryOfCurrency(l.currency), KC.buyCountriesOf(S0)[0], 'US'].find((x) => x && KC.COUNTRY_INFO[x] && x !== KC.homeCountry(S0)) || 'US'; if (!W.buyCountries.includes(c)) W.buyCountries.push(c); return c; };
  const W = { mode, step: 0, open: '', date: op.date || todayStr(), rates: Object.assign({}, op.rates || {}), home: S0.currency || 'XAF', second: S0.currency2 || '', buyCountries: KC.buyCountriesOf(S0),
    places: [], accs: [], goods: [], equip: [], owners: [], loans: [], sups: [], custs: [], del: { goods: [], equip: [], sups: [], custs: [] } };
  const base = () => W.home;
  // places, as saved (the main location lives in Settings)
  W.places = placeList().map((p) => ({ id: p.id, main: !!p.main, name: p.main ? KC.mainPlaceName(S0) : p.name, type: p.type || (p.main ? S0.mainLocationType || (isStore() ? 'Shop' : 'Warehouse') : 'Shop'), country: p.country, manager: p.manager || '' }));
  // money: every account, with what was in it on the starting date
  const om = KC.openingMoney(K.raw, S0);
  const addAcc = (id, amount) => { if (!accGet(id)) return; const r = W.accs.find((x) => x.id === id); if (r) { if (amount !== '') r.amount = num(r.amount) + num(amount); } else W.accs.push({ id, amount }); };
  Object.entries(om.own).forEach(([id, v]) => addAcc(id, Math.round(num(v) * 100) / 100));
  addAcc('cash', ''); /* only the cash box: mobile money and banks are added in Accounts */
  accBalances().rows.filter((r) => r.builtin && !r.archived && r.n > 0).forEach((r) => addAcc(r.id, ''));
  accAll().filter((a) => !a.builtin && !a.archived && !a.rider).forEach((a) => addAcc(a.id, ''));
  // goods and equipment already set as starting stock (editable), and what Aahsso held before the date (counted as it is)
  const PK = (p) => (p && p.packs && p.packs[0]) || null;
  K.raw.lots.filter((l) => l.opening).forEach((l) => { const p = byId('products', l.productId) || {}; const size = num(l.packSize) > 1 ? num(l.packSize) : 1;
    W.goods.push({ lotId: l.id, name: p.name || '', place: l.inWarehouse ? l.locationId || 'main' : 'abroad:' + abroadOf(l), pack: size > 1 ? l.packName || (PK(p) || {}).name || 'Carton' : '', size: size > 1 ? size : '', qty: num(l.qty) / size, price: Math.round(num(l.unitCost) * size * 100) / 100, cur: l.currency || base0, locked: !!(K.C.lotX[l.id] && (K.C.lotX[l.id].out || K.C.lotX[l.id].adj)) }); });
  K.raw.assets.filter((a) => a.opening).forEach((a) => W.equip.push({ assetId: a.id, name: a.name || '', qty: num(a.qty) || 1, price: Math.round(num(a.price) / (num(a.qty) || 1) * 100) / 100, cur: a.currency || base0 }));
  K.raw.bills.filter((b) => b.opening && b.status !== 'cancelled').forEach((b) => W.sups.push({ billId: b.id, name: supName(b.supplierId), amount: num(b.amount), cur: b.currency || base0, locked: (b.payments || []).length > 0 }));
  K.raw.sales.filter((s) => s.opening && s.status !== 'cancelled').forEach((s) => W.custs.push({ saleId: s.id, name: s.customerName || '', amount: KC.saleTotals(s).total, locked: (s.payments || []).length > 0 }));
  W.owners = equityFunders().map((f) => { const e = byId('capital', 'opi_' + f.id); const fx = e && e.currency && e.currency !== base0; return { id: f.id, name: f.name, role: f.role || 'Owner', amount: e ? (fx ? num(e.fAmount) : num(e.amount)) : '', cur: fx ? e.currency : base0, rate: fx ? num(e.fxRate) : '', acc: (e && e.accountId) || '', stake: num(f.stakePct) }; });
  if (!W.owners.length) W.owners.push({ id: '', name: K.me.name && K.me.name !== 'Owner' ? K.me.name : '', role: 'Owner', amount: '', cur: base0, rate: '', acc: '', stake: 100 });
  const oldLoans = K.raw.loans.filter((l) => l.opening && !l.deleted);
  const STEPS = mode === 'new' ? [['places', 'Location & Currency'], ['owners', 'Owners'], ['review', 'Review']] : [['places', 'Location & Currency'], ['money', 'Money'], ['goods', 'Goods'], ['owners', 'Owners'], ['debts', 'Debts'], ['review', 'Review']];
  const sh = openSheet({ title: 'Starting capital', wide: true, body: '<div class="wz-steps"></div><div class="wz-grid"><div class="wz-body"></div><aside class="wz-live" aria-live="polite"></aside></div>', foot: '<button class="btn grow" id="wzBack"></button><button class="btn pri grow" id="wzNext"></button>' });
  sh.classList.add('cap-sheet', 'wz', 'wz2'); sh._sticky = true;

  /* ---------- values ---------- */
  const rateOf = (c) => (c === base() ? 1 : num(W.rates[c]) || KC.rateOf(S(), c, null, W.date));
  const toHome = (v, c) => num(v) * rateOf(c);
  const accCur = (r) => (accGet(r.id) || {}).currency || base();
  const ownerAcc = (r) => accGet(r.acc) || accGet('cash');
  const ownerCur = (r) => (mode === 'new' ? ownerAcc(r).currency : r.cur || base());
  const ownerHome = (r) => num(r.amount) * (ownerCur(r) === base() ? 1 : num(r.rate) || rateOf(ownerCur(r)));
  const placeOf = (id) => W.places.find((p) => p.id === id) || null;
  const isAbroad = (id) => String(id || '').startsWith('abroad');
  const abroadC = (id) => String(id || '').slice(7) || W.buyCountries[0] || '';
  const pname = (id) => (isAbroad(id) ? 'Bought abroad, not shipped' : ((placeOf(id) || {}).name || (id === 'main' ? locW().main : 'Place')));
  const pcountry = (id) => (isAbroad(id) ? abroadC(id) : (placeOf(id) || {}).country || KC.homeCountry(S()));
  const gTotal = (g) => num(g.qty) * num(g.price);
  const gUnits = (g) => num(g.qty) * (g.pack ? Math.max(1, num(g.size)) : 1);
  // what Aahsso held before the starting date (bought or counted then): already part of the start
  const stockBefore = () => K.raw.lots.filter((l) => !l.opening && String(l.purchaseDate || '') <= W.date && K.C.lotX[l.id]).reduce((a, l) => a + (num(K.C.lotX[l.id].landedUnit) || num(K.C.lotX[l.id].paidX)) * num(K.C.lotX[l.id].received || l.qty), 0);
  const equipBefore = () => { const list = K.raw.assets.filter((a) => !a.opening && !KC.assetGone(a) && String(a.purchaseDate || '') <= W.date); return list.length ? KC.assetTotals(list, S(), W.date, W.date).book : 0; };
  const moneyRows = () => (mode === 'new' ? Object.values(W.owners.reduce((m, r) => { if (num(r.amount)) { const a = ownerAcc(r); (m[a.id] = m[a.id] || { id: a.id, amount: 0 }).amount += num(r.amount); } return m; }, {})) : W.accs.filter((r) => num(r.amount)));
  const usedCurs = () => [...new Set([].concat(mode === 'new' ? W.owners.map(ownerCur) : W.accs.filter((r) => num(r.amount)).map(accCur).concat(W.owners.filter((r) => num(r.amount)).map(ownerCur)),
    W.goods.map((g) => g.cur), W.equip.map((x) => x.cur), W.loans.map((x) => x.cur), W.sups.map((x) => x.cur), W.second ? [W.second] : []).filter((c) => c && c !== base()))];
  function totals() {
    const byC = {}; const C = (c) => (byC[c] = byC[c] || { money: {}, goods: 0 });
    let money = 0; moneyRows().forEach((r) => { const a = accGet(r.id); if (!a) return; const c = accGroup(a).country; C(c).money[a.currency] = (C(c).money[a.currency] || 0) + num(r.amount); money += toHome(r.amount, a.currency); });
    let goods = 0; if (mode !== 'new') { W.goods.forEach((g) => { const v = toHome(gTotal(g), g.cur); goods += v; C(pcountry(g.place)).goods += v; }); const sb = stockBefore(); if (sb) { goods += sb; C(KC.homeCountry(S())).goods += sb; } }
    const equip = mode === 'new' ? 0 : W.equip.reduce((a, x) => a + toHome(num(x.qty) * num(x.price), x.cur), 0) + equipBefore();
    const recv = mode === 'new' ? 0 : W.custs.reduce((a, x) => a + num(x.amount), 0);
    const pay = mode === 'new' ? 0 : W.sups.reduce((a, x) => a + toHome(x.amount, x.cur), 0);
    const loans = (mode === 'new' ? 0 : W.loans.reduce((a, x) => a + toHome(x.amount, x.cur), 0)) + oldLoans.reduce((a, l) => a + num(l.principal), 0);
    const owners = W.owners.reduce((a, r) => a + ownerHome(r), 0);
    const own = money + goods + equip + recv, owe = pay + loans, net = own - owe;
    return { byC, money, goods, equip, recv, pay, loans, owners, own, owe, net, earlier: net - owners };
  }

  /* ---------- pieces ---------- */
  const H = (t, tip, plus) => '<div class="wz-h"><h3>' + t + '</h3>' + (tip ? infoTip(tip, 'About ' + t) : '') + (plus || '') + '</div>';
  /** the round + after a heading: opens its little menu (W.pop) */
  const plusBtn = (k, label, off) => '<button type="button" class="wz-plus' + (W.pop === k ? ' on' : '') + '" data-pop="' + k + '" aria-label="' + esc(label) + '" title="' + esc(label) + '" aria-expanded="' + (W.pop === k) + '"' + (off ? ' disabled' : '') + '>' + ic('plus', 'sm') + '</button>';
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const BUY_TOP = ['CN', 'US', 'AE', 'TR', 'IN', 'FR', 'NG', 'GB', 'DE'];
  const inpW = (p, v, a) => '<input class="inp" data-p="' + p + '" value="' + esc(v ?? '') + '" autocomplete="off" ' + (a || '') + '>';
  const selW = (p, opts, v, a) => '<select class="inp" data-p="' + p + '" ' + (a || '') + '>' + opts.map((o) => { const [k, l] = Array.isArray(o) ? o : [o, o]; return '<option value="' + esc(k) + '"' + (String(k) === String(v) ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('') + '</select>';
  const F_ = (cls, label, inner) => '<label class="f ' + cls + '"><span class="wz-lb">' + label + '</span>' + inner + '</label>';
  const curList = (v) => [base()].concat(usedCurs().filter((c) => c !== base()), KC.CURRENCIES.map((c) => c[0]).filter((c) => c !== base() && !usedCurs().includes(c))).map((c) => [c, curShortName(c)]);
  /** an amount box with its currency inside it */
  const amtCur = (k, i, x, label, cls, amtKey) => F_(cls, label, '<div class="wz-ac">' + inpW(k + '.' + i + '.' + (amtKey || 'amount'), x[amtKey || 'amount'], 'inputmode="decimal" placeholder="0"') + selW(k + '.' + i + '.cur', curList(x.cur), x.cur, 'aria-label="Currency"') + '</div>');
  const eqHome = (v, c) => (c !== base() && num(v) ? '≈ ' + F(toHome(v, c)) : W.second && c === base() && num(v) && rateOf(W.second) ? '≈ ' + money(num(v) / rateOf(W.second), W.second) : '');
  const placeOpts = () => W.places.map((p) => [p.id, p.name || pname(p.id)]).concat(importer() && mode !== 'new' ? W.buyCountries.map((c) => ['abroad:' + c, 'Bought abroad, not shipped (' + countryName(c) + ')']) : []);
  const typeIc = (t) => (/online/i.test(t) ? 'globe' : /warehouse|depot/i.test(t) ? 'home' : 'store');
  /** one line per item: what it is, its amount, and Edit (only one open at a time) */
  const HEAD = {
    places: (p) => [p.name || (p.main ? locW().main : 'New place'), [p.type, countryName(p.country), p.manager].filter(Boolean).join(' · '), '', '', typeIc(p.type)],
    goods: (g) => [g.name || 'New product', (g.pack ? fmt(num(g.qty)) + ' ' + packPl(g.pack, num(g.qty)).toLowerCase() + ' of ' + fmt(num(g.size)) : fmt(num(g.qty)) + ' unit' + (num(g.qty) === 1 ? '' : 's')) + ' · ' + pname(g.place), gTotal(g) ? money(gTotal(g), g.cur) : '', eqHome(gTotal(g), g.cur), 'box'],
    equip: (x) => [x.name || 'New equipment', num(x.qty) > 1 ? fmt(num(x.qty)) + ' × ' + money(num(x.price), x.cur) : '', num(x.qty) * num(x.price) ? money(num(x.qty) * num(x.price), x.cur) : '', eqHome(num(x.qty) * num(x.price), x.cur), 'tool'],
    owners: (r) => [r.name || 'New owner', [r.role, num(r.stake) ? num(r.stake) + '%' : ''].filter(Boolean).join(' · ') + (mode === 'new' ? ' · paid into ' + ownerAcc(r).name : ''), num(r.amount) ? money(num(r.amount), ownerCur(r)) : '', ownerCur(r) !== base() && num(r.amount) ? '≈ ' + F(ownerHome(r)) : '', 'user'],
    loans: (x) => [x.name || 'New loan', [num(x.rate) ? num(x.rate) + '% a year' : '', num(x.months) ? fmt(num(x.months)) + ' months left' : ''].filter(Boolean).join(' · ') || 'Loan', num(x.amount) ? money(num(x.amount), x.cur) : '', eqHome(x.amount, x.cur), 'bank'],
    sups: (x) => [x.name || 'New supplier', 'You owe them', num(x.amount) ? money(num(x.amount), x.cur) : '', eqHome(x.amount, x.cur), 'store'],
    custs: (x) => [x.name || 'New customer', 'Owes you', num(x.amount) ? F(num(x.amount)) : '', '', 'user'],
  };
  const BODY = {
    places: (p, i) => '<div class="wzg">' + F_('c6', 'Name', inpW('places.' + i + '.name', p.name, 'maxlength="40" placeholder="' + (p.main ? esc(locW().main) : 'e.g. Yaoundé shop') + '"')) + F_('c6', 'Type', selW('places.' + i + '.type', PLACE_TYPES, p.type)) +
      F_('c6', 'Country', '<select class="inp" data-p="places.' + i + '.country">' + countryOpts(p.country) + '</select>') + F_('c6', 'Person in charge', inpW('places.' + i + '.manager', p.manager, 'list="wzPeople" placeholder="Optional"')) + '</div>',
    goods: (g, i) => '<div class="wzg">' + F_('c8', 'Product', inpW('goods.' + i + '.name', g.name, 'list="wzProds" placeholder="e.g. Phone cases"')) + F_('c4', 'Where it is now', selW('goods.' + i + '.place', placeOpts(), g.place)) +
      F_('c4', 'Packed in', selW('goods.' + i + '.pack', [['', 'Single units']].concat(PACKS.map((x) => [x[0], x[1]])), g.pack)) + (g.pack ? F_('c3', 'Units in one', inpW('goods.' + i + '.size', g.size, 'inputmode="numeric" placeholder="e.g. 100"')) : '') +
      F_(g.pack ? 'c2' : 'c3', g.pack ? packPl(g.pack, 2) : 'Quantity', inpW('goods.' + i + '.qty', g.qty, 'inputmode="decimal" placeholder="0"')) + amtCur('goods', i, g, (g.pack ? 'Price of one ' + g.pack.toLowerCase() : 'Price of one unit') + infoTip('What one cost you, so the stock counts at cost. Price × quantity gives the total.'), g.pack ? 'c3' : 'c5', 'price') +
      '<div class="c12 tiny muted" data-x="goods.' + i + '"></div></div>',
    equip: (x, i) => '<div class="wzg">' + F_('c6', 'Equipment', inpW('equip.' + i + '.name', x.name, 'placeholder="e.g. Delivery van, shelves"')) + F_('c2', 'Quantity', inpW('equip.' + i + '.qty', x.qty, 'inputmode="numeric" placeholder="1"')) + amtCur('equip', i, x, 'Value of one', 'c4', 'price') + '</div>',
    owners: (r, i) => '<div class="wzg">' + F_('c6', 'Name', inpW('owners.' + i + '.name', r.name, 'placeholder="Full name"' + (r.id ? ' readonly' : ''))) + F_('c3', 'Role', selW('owners.' + i + '.role', KC.EQUITY_ROLES, r.role)) + F_('c3', 'Stake %', inpW('owners.' + i + '.stake', r.stake, 'inputmode="decimal" placeholder="0"')) +
      (mode === 'new' ? F_('c6', 'Put in', inpW('owners.' + i + '.amount', r.amount, 'inputmode="decimal" placeholder="0"')) + F_('c6', 'Into', '<select class="inp" data-p="owners.' + i + '.acc">' + accOpts(ownerAcc(r).id) + '</select>') : amtCur('owners', i, r, 'Put in', 'c6')) +
      (ownerCur(r) !== base() ? F_('c6', '1 ' + esc(ownerCur(r)) + ' that day' + infoTip('Money put in keeps the rate of the day it was put in. It does not move with the rate afterwards.'), inpW('owners.' + i + '.rate', r.rate, 'inputmode="decimal" placeholder="' + esc(fmtRate(rateOf(ownerCur(r)))) + '"')) : '') + '</div>',
    loans: (x, i) => '<div class="wzg">' + F_('c6', 'Lender', inpW('loans.' + i + '.name', x.name, 'list="wzLenders" placeholder="e.g. CCA Bank"')) + amtCur('loans', i, x, 'Still to repay' + infoTip('In the currency you must repay it in.'), 'c6') +
      F_('c6', 'Interest, % a year', inpW('loans.' + i + '.rate', x.rate, 'inputmode="decimal" placeholder="0"')) + F_('c6', 'Months left', inpW('loans.' + i + '.months', x.months, 'inputmode="numeric" placeholder="12"')) + '</div>',
    sups: (x, i) => '<div class="wzg">' + F_('c6', 'Supplier', inpW('sups.' + i + '.name', x.name, 'list="wzSups" placeholder="Name"' + (x.locked ? ' readonly' : ''))) + amtCur('sups', i, x, 'You owe', 'c6') + '</div>',
    custs: (x, i) => '<div class="wzg">' + F_('c6', 'Customer', inpW('custs.' + i + '.name', x.name, 'list="wzCusts" placeholder="Name"' + (x.locked ? ' readonly' : ''))) + F_('c6', 'Owes you (' + esc(curShortName(base())) + ')', inpW('custs.' + i + '.amount', x.amount, 'inputmode="decimal" placeholder="0"')) + '</div>',
  };
  const item = (k, i) => {
    const x = W[k][i]; const id = k + '.' + i; const on = W.open === id; const [t, sub, amt, eq, icn] = HEAD[k](x);
    const lockedTip = x.locked ? infoTip(k === 'goods' ? 'Some of it was sold or counted already: change it in Stock.' : 'A payment was recorded on it: it stays as it is.') : '';
    return '<div class="wz-it' + (on ? ' open' : '') + '" data-it="' + id + '"><div class="wz-it-top"><div class="wz-it-ic">' + ic(icn, 'sm') + '</div><div class="wz-it-t"><b data-ht="' + id + '">' + esc(t) + '</b><small data-hs="' + id + '">' + subH(sub) + '</small></div>' +
      '<div class="wz-it-a"><b class="money" data-ha="' + id + '">' + amt + '</b><small data-he="' + id + '">' + eq + '</small></div>' +
      (x.locked ? lockedTip : '<button type="button" class="wz-ed" data-open="' + id + '">' + (on ? 'Done' : 'Edit') + '</button>') + '</div>' +
      (on ? '<div class="wz-it-b">' + BODY[k](x, i) + (k === 'places' && x.main ? '' : '<div class="row between mt"><span></span><button type="button" class="wz-rm" data-rm="' + id + '">Remove</button></div>') + '</div>' : '') + '</div>';
  };
  const list = (k) => W[k].map((x, i) => item(k, i)).join('');
  const subH = (t) => String(t || '').split(' · ').map((x) => '<span>' + esc(x) + '</span>').join(' · '); // each part on its own: translated on its own
  /** a + that adds a line straight away, and a quiet hint while a list is empty */
  const addPlus = (k, label) => '<button type="button" class="wz-plus" data-add="' + k + '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' + ic('plus', 'sm') + '</button>';
  const none = (k) => (W[k].length ? '' : '<div class="wz-empty-l">None yet</div>');
  const rateBlock = (cs) => (cs.length ? H('Rates on the starting date', 'How much one unit of each currency was worth in your main currency on the starting date. Today’s rates are filled in: change them to the rates of that day.') +
    '<div class="wzg">' + cs.map((c) => F_('c4', '1 ' + esc(c) + ' → ' + esc(curShortName(base())), inpW('rate.' + c, W.rates[c] ?? '', 'inputmode="decimal" placeholder="' + esc(fmtRate(KC.rateOf(S(), c, null, W.date))) + '"'))).join('') + '</div>' : '');
  const dateField = () => '<div class="wzg">' + F_('c4', 'Starting date' + infoTip('The day Aahsso starts from. Everything here is as it was on that day; what happens after is recorded as usual.'), inpW('date', W.date, 'type="date" max="' + todayStr() + '"')) + '</div>';
  const lists = () => '<datalist id="wzProds">' + K.raw.products.slice(0, 400).map((p) => '<option value="' + esc(p.name) + '">').join('') + '</datalist>' +
    '<datalist id="wzSups">' + K.raw.suppliers.map((x) => '<option value="' + esc(x.name) + '">').join('') + '</datalist><datalist id="wzCusts">' + K.raw.customers.slice(0, 400).map((x) => '<option value="' + esc(x.name) + '">').join('') + '</datalist>' +
    '<datalist id="wzLenders">' + lenders().map((x) => '<option value="' + esc(x.name) + '">').join('') + '</datalist><datalist id="wzPeople">' + (K.raw.members || []).map((x) => '<option value="' + esc(x.name) + '">').join('') + '</datalist>';

  /* ---------- the steps ---------- */
  const STEP = {
    places: () => {
      const locked = homeLocked(); const curs = KC.CURRENCIES.map((c) => [c[0], c[0] === 'XAF' ? 'FCFA' : c[0] + ' — ' + c[2]]);
      const PL = [['Shop', 'store', 'Where you sell to customers'], ['Warehouse', 'home', 'Where you keep stock'], ['Online', 'globe', 'A shop on the internet']];
      const home = KC.homeCountry(S()); const free = BUY_TOP.concat(KC.COUNTRY_CODES.filter((c) => !BUY_TOP.includes(c)).sort((a, b) => countryName(a).localeCompare(countryName(b)))).filter((c) => c !== home && !W.buyCountries.includes(c));
      return H('Add location', 'Every shop, warehouse or branch. Goods and money are kept apart for each one, under the person in charge.', plusBtn('places', 'Add a location', !canBranches())) +
        (W.pop === 'places' ? '<div class="wz-pop wz-pmenu" role="menu">' + PL.map(([t, i, d]) => '<button type="button" role="menuitem" data-add="places" data-type="' + t + '" title="' + d + '">' + ic(i, 'sm') + '<span>' + t + '</span></button>').join('') + '</div>' : '') +
        list('places') +
        (canBranches() ? '' : '<div class="tiny muted wz-note">One place on your plan' + infoTip(has('branches') ? 'Your plan allows ' + planMax('maxLocations') + ' places. Upgrade for more.' : 'Branches are not on your plan. Upgrade to add more shops or warehouses.') + '</div>') +
        (importer() && mode !== 'new' ? H('Add where you buy from', 'Every country you buy from. Goods you buy abroad wait there until they are shipped. They show as “bought, not shipped” in that country.', plusBtn('buy', 'Add a country')) +
          (W.pop === 'buy' ? '<div class="wz-pop wz-cpick"><div class="search">' + ic('search') + '<input class="inp" id="wzBcQ" placeholder="Search a country" autocomplete="off" aria-label="Search a country"></div><div class="wz-clist" role="listbox">' +
            free.map((c, i) => (i === BUY_TOP.filter((x) => free.includes(x)).length && i ? '<div class="wz-csep"></div>' : '') + '<button type="button" role="option" data-bcpick="' + c + '" data-n="' + esc(norm(countryName(c) + ' ' + c + ' ' + KC.currencyFor(c))) + '"><span class="wz-flag">' + flagOf(c) + '</span><span class="grow">' + esc(countryName(c)) + '</span><small>' + KC.currencyFor(c) + '</small></button>').join('') +
            '<div class="wz-cnone hide">No country found</div></div></div>' : '') +
          (W.buyCountries.length ? '<div class="wz-ctrys">' + W.buyCountries.map((c, i) => '<div class="wz-ctry' + (W.flash === c ? ' new' : '') + '"' + (i === 0 ? ' title="Main country"' : '') + '><span class="wz-flag">' + flagOf(c) + '</span><span>' + esc(countryName(c)) + '</span><button type="button" class="wz-x" data-bcrm="' + i + '" aria-label="Remove ' + esc(countryName(c)) + '" title="Remove">' + ic('x', 'sm') + '</button></div>').join('') + '</div>'
            : '<div class="wz-empty-l">No country yet</div>') : '') +
        H('Currencies', 'Totals are in the main currency and also shown in the second one. The main currency locks once something is recorded, because every amount is saved in it.') +
        '<div class="wzg">' + F_('c6', 'Main currency' + (locked ? infoTip('Locked: records are already saved in ' + esc(W.home) + '.') : ''), selW('home', curs, W.home, locked ? 'disabled' : '')) + F_('c6', 'Also show in', selW('second', [['', 'Nothing else']].concat(curs.filter(([c]) => c !== W.home)), W.second)) + '</div>';
    },
    money: () => {
      const rows = W.accs.map((r, i) => ({ r, i, a: accGet(r.id) })).filter((x) => x.a);
      const gs = accGroups(rows.map((x) => Object.assign({}, x.a, { _i: x.i })));
      const line = (a) => { const r = W.accs[a._i]; const c = a.currency;
        return '<div class="wz-it wz-acc2"><div class="wz-it-top"><div class="wz-it-ic k-' + esc(a.kind) + '">' + ic(ACC_IC[a.kind] || 'wallet', 'sm') + '</div><div class="wz-it-t"><b>' + esc(a.name) + '</b><small>' + esc(accSub(a)) + '</small></div>' +
          '<div class="wz-bal"><div class="wz-ac"><span>' + esc(curShortName(c)) + '</span>' + inpW('accs.' + a._i + '.amount', r.amount, 'inputmode="decimal" placeholder="0" aria-label="Balance of ' + esc(a.name) + '"') + '</div><small data-he="accs.' + a._i + '">' + eqHome(r.amount, c) + '</small></div>' +
          '<button type="button" class="wz-ed" data-accedit="' + esc(a.id) + '">Edit</button></div></div>'; };
      return H('Add where your money is', 'Type each balance in its own currency, as it was on the starting date. Give each shop its own cash and wallets, so each one can be checked every day.', plusBtn('acc', 'Add an account')) +
        (W.pop === 'acc' ? '<div class="wz-pop wz-pmenu" role="menu">' + KC.ACC_KINDS.map(([k, l]) => '<button type="button" role="menuitem" data-newacc="' + k + '">' + ic(ACC_IC[k], 'sm') + '<span>' + l + '</span></button>').join('') +
          (importer() ? W.buyCountries.filter((c) => c !== KC.homeCountry(S()) && !accAll().some((a) => a.country === c && !a.archived)).map((c) => '<button type="button" role="menuitem" data-newacc="bank" data-country="' + esc(c) + '">' + ic('bank', 'sm') + '<span>Bank in ' + esc(countryName(c)) + '</span></button>').join('') : '') + '</div>' : '') +
        gs.map((g) => '<div class="wz-grp"><div class="wz-gh"><b>' + esc(g.name) + '</b><span class="money" data-gs="' + esc(g.key) + '"></span></div>' + g.list.map(line).join('') + '</div>').join('') +
        dateField() + rateBlock(usedCurs());
    },
    goods: () => {
      const sb = stockBefore(), eb = equipBefore();
      return H('Add goods you already have', 'What they cost you and where they are now. Goods in a warehouse abroad are not yet goods in your shop. The same product in two places needs two lines.', addPlus('goods', 'Add a product')) +
        (sb > 0.5 ? '<div class="wz-it wz-note"><div class="wz-it-top"><div class="wz-it-ic">' + ic('check', 'sm') + '</div><div class="wz-it-t"><b>Already in Aahsso</b><small>bought or counted before ' + fmtDate(W.date) + '</small></div><div class="wz-it-a"><b class="money">' + F(sb) + '</b></div>' + infoTip('Recorded in Aahsso before the starting date, so it is counted already. Add only what is not in Aahsso yet.') + '</div></div>' : '') +
        list('goods') + (sb > 0.5 ? '' : none('goods')) +
        H('Add equipment', 'Vehicles, shelves, computers, freezers: what they are worth now. They become assets that lose value over time.', addPlus('equip', 'Add equipment')) +
        (eb > 0.5 ? '<div class="wz-it wz-note"><div class="wz-it-top"><div class="wz-it-ic">' + ic('check', 'sm') + '</div><div class="wz-it-t"><b>Already in Aahsso</b><small>equipment</small></div><div class="wz-it-a"><b class="money">' + F(eb) + '</b></div></div></div>' : '') +
        list('equip') + (eb > 0.5 ? '' : none('equip')) + rateBlock(usedCurs().filter((c) => W.goods.concat(W.equip).some((x) => x.cur === c)));
    },
    owners: () => {
      const st = W.owners.reduce((a, r) => a + num(r.stake), 0);
      return H('Add owners', mode === 'new' ? 'What each owner puts in, the account it goes into, and their stake.' : 'What each owner put in, in the currency it was put in, with their stake.', mode === 'new' ? plusBtn('own', 'Add') : addPlus('owners', 'Add an owner')) +
        (W.pop === 'own' ? '<div class="wz-pop wz-pmenu" role="menu"><button type="button" role="menuitem" data-add="owners">' + ic('user', 'sm') + '<span>Owner</span></button><button type="button" role="menuitem" data-newacc="bank">' + ic('bank', 'sm') + '<span>Account the money goes into</span></button></div>' : '') +
        (mode === 'new' ? dateField() : '') + list('owners') + none('owners') +
        '<div class="wz-stake ' + (st > 100.001 ? 'bad' : st < 99.999 ? 'warn' : 'ok') + '"><span>Total stake</span><b>' + Math.round(st * 100) / 100 + '%</b><span>' + (st > 100.001 ? 'more than 100%' : st < 99.999 ? Math.round((100 - st) * 100) / 100 + '% not given yet' : 'all given') + '</span></div>' +
        rateBlock(usedCurs().filter((c) => mode === 'new' || W.owners.some((r) => ownerCur(r) === c && !num(r.rate))));
    },
    debts: () => H('Add loans', 'What is left to repay, in the currency you must repay it in.', addPlus('loans', 'Add a loan')) +
      (oldLoans.length ? oldLoans.map((l) => '<div class="wz-it wz-note"><div class="wz-it-top"><div class="wz-it-ic">' + ic('bank', 'sm') + '</div><div class="wz-it-t"><b>' + esc(funderName(l.funderId)) + '</b><small>' + num(l.ratePct) + '% a year · ' + num(l.termMonths) + ' months</small></div><div class="wz-it-a"><b class="money">' + (l.currency && l.currency !== base() ? money(num(l.fAmount), l.currency) : F(num(l.principal))) + '</b></div>' + infoTip('Saved. Change it in Financials → Capital Structure.') + '</div></div>').join('') : '') +
      list('loans') + (oldLoans.length ? '' : none('loans')) +
      H('Add suppliers you owe', 'Bills not paid yet on the starting date. They show with the supplier, to be paid as usual.', addPlus('sups', 'Add a supplier')) + list('sups') + none('sups') +
      H('Add customers who owe you', 'Debts from before the start. They show with the customer, to be collected as usual. Not counted as sales.', addPlus('custs', 'Add a customer')) + list('custs') + none('custs') +
      rateBlock(usedCurs().filter((c) => W.loans.concat(W.sups).some((x) => x.cur === c))),
    review: () => {
      const t = totals(); const R = []; const row = (name, sub, own, home) => R.push('<tr><td>' + esc(name) + '<small>' + esc(sub) + '</small></td><td class="r money">' + (own || '') + '</td><td class="r money' + (home < -0.5 ? ' f-neg' : '') + '">' + fmt(home) + '</td></tr>');
      moneyRows().forEach((r) => { const a = accGet(r.id); if (!a) return; row(a.name, accGroup(a).name, isFx(a.currency) || a.currency !== base() ? money(num(r.amount), a.currency) : '', toHome(r.amount, a.currency)); });
      if (mode !== 'new') {
        const gp = {}; W.goods.forEach((g) => { (gp[g.place] = gp[g.place] || 0); gp[g.place] += toHome(gTotal(g), g.cur); }); const sb = stockBefore(); if (sb > 0.5) gp._b = sb;
        Object.entries(gp).forEach(([k, v]) => row(k === '_b' ? 'Goods already in Aahsso' : 'Goods at ' + pname(k), 'at cost', '', v));
        if (t.equip > 0.5) row('Equipment', 'value now', '', t.equip);
        W.custs.filter((x) => num(x.amount)).forEach((x) => row(x.name, 'owes you', '', num(x.amount)));
        W.sups.filter((x) => num(x.amount)).forEach((x) => row(x.name, 'supplier you owe', x.cur !== base() ? '−' + money(num(x.amount), x.cur) : '', -toHome(x.amount, x.cur)));
        W.loans.filter((x) => num(x.amount)).forEach((x) => row(x.name, 'loan', x.cur !== base() ? '−' + money(num(x.amount), x.cur) : '', -toHome(x.amount, x.cur)));
        oldLoans.forEach((l) => row(funderName(l.funderId), 'loan', '', -num(l.principal)));
      }
      const cs = usedCurs();
      return H('Check before you start', 'Everything as it was on the starting date. Go back to any step to change something.') +
        '<table class="wz-tbl"><thead><tr><th></th><th></th><th class="r">' + esc(curShortName(base())) + '</th></tr></thead><tbody>' + (R.join('') || '<tr><td colspan="3" class="muted">Nothing entered yet.</td></tr>') + '</tbody></table>' +
        '<table class="wz-tbl wz-sum"><tbody><tr><td>Owners put in</td><td class="r money">' + F(t.owners) + '</td></tr>' +
        (mode === 'new' ? '' : '<tr><td>' + (t.earlier < 0 ? 'Lost before the start' : 'Earned before the start') + infoTip('Net worth minus what the owners put in: the profit (or loss) kept from before.') + '</td><td class="r money">' + F(t.earlier) + '</td></tr>') +
        '<tr class="b"><td>Net worth</td><td class="r money">' + F(t.net) + '</td></tr></tbody></table>' +
        (cs.length ? '<p class="tiny muted mt">Rates on ' + fmtDate(W.date) + ': ' + cs.map((c) => '1 ' + c + ' = ' + fmtRate(rateOf(c)) + ' ' + curShortName(base())).join(' · ') + '.</p>' : '');
    },
  };

  /* ---------- the panel beside it: net worth as it is typed ---------- */
  function live() {
    const t = totals(); const box = $('.wz-live', sh); if (!box) return; const home = KC.homeCountry(S());
    const cash = (o) => Object.entries(o).filter(([, v]) => num(v)).map(([c, v]) => money(v, c)).join(' + ');
    const cs = Object.entries(t.byC).sort((a, b) => (a[0] === home ? -1 : b[0] === home ? 1 : a[0].localeCompare(b[0])));
    box.innerHTML = '<button type="button" class="wz-lt" data-live>' + '<span>Net worth</span><b class="money">' + F(t.net) + '</b>' + (W.second && rateOf(W.second) ? '<small>≈ ' + money(t.net / rateOf(W.second), W.second) + '</small>' : '') + '</button>' +
      '<dl>' + cs.map(([c, v]) => '<dt class="c">' + esc(countryName(c) || 'Other') + '</dt>' + (cash(v.money) ? '<dt>Money</dt><dd class="money">' + cash(v.money) + '</dd>' : '') + (v.goods > 0.5 ? '<dt>Goods</dt><dd class="money">' + F(v.goods) + '</dd>' : '')).join('') +
      '<dt class="c">Total</dt><dt>You own</dt><dd class="money">' + F(t.own) + '</dd><dt>You owe</dt><dd class="money">' + F(t.owe) + '</dd></dl>';
    // the group sums on the Money step
    $$('[data-gs]', sh).forEach((el) => { const o = {}; W.accs.forEach((r) => { const a = accGet(r.id); if (a && accGroup(a).key === el.dataset.gs) o[a.currency] = (o[a.currency] || 0) + num(r.amount); }); el.innerHTML = cash(o); });
  }

  /* ---------- reading what is typed ---------- */
  const set = (p, v) => {
    const k = p.split('.');
    if (k[0] === 'rate') { if (String(v).trim()) W.rates[k[1]] = String(v).trim(); else delete W.rates[k[1]]; return; }
    if (k.length === 1) { W[k[0]] = v; return; }
    const o = W[k[0]][+k[1]]; if (!o) return; o[k[2]] = v;
    if (k[0] === 'goods' && k[2] === 'place') o.cur = KC.currencyFor(pcountry(v)) === base() || !KC.CURRENCIES.some((c) => c[0] === KC.currencyFor(pcountry(v))) ? base() : KC.currencyFor(pcountry(v));
    if (k[0] === 'goods' && k[2] === 'pack' && v && !num(o.size)) o.size = '';
    if (k[0] === 'owners' && k[2] === 'cur' && v !== base() && !num(o.rate)) o.rate = '';
  };
  const head = (id) => { const [k, i] = id.split('.'); const x = W[k] && W[k][+i]; if (!x || !HEAD[k]) return; const [t, sub, amt, eq] = HEAD[k](x);
    const q = (a) => $('[data-' + a + '="' + id + '"]', sh); if (q('ht')) q('ht').textContent = t; if (q('hs')) q('hs').innerHTML = subH(sub); if (q('ha')) q('ha').innerHTML = amt; if (q('he')) q('he').textContent = eq;
    if (k === 'goods') { const el = $('[data-x="' + id + '"]', sh); if (el) { const u = gUnits(x); el.textContent = gTotal(x) ? 'Total ' + money(gTotal(x), x.cur).replace(/<[^>]+>/g, '') + (x.pack && u ? ' · ' + fmt(u) + ' units · unit cost ' + money(gTotal(x) / u, x.cur).replace(/<[^>]+>/g, '') : '') : ''; } }
  };
  const show = (focusId) => {
    const [k] = STEPS[W.step];
    $('.wz-steps', sh).innerHTML = STEPS.map(([, l], i) => '<button type="button" data-step="' + i + '" class="' + (i < W.step ? 'done' : i === W.step ? 'on' : '') + '"' + (i > W.step ? ' disabled' : '') + '><i>' + (i < W.step ? ic('check', 'sm') : i + 1) + '</i><em>' + l + '</em></button>').join('');
    $('.wz-body', sh).innerHTML = STEP[k]() + lists();
    $('#wzBack', sh).textContent = W.step ? 'Back' : 'Cancel';
    $('#wzNext', sh).innerHTML = k === 'review' ? ic('check') + 'Start' : 'Next';
    $$('[data-it]', sh).forEach((el) => head(el.dataset.it)); live();
    if (focusId) { const el = $('[data-p="' + focusId + '"]', sh); if (el) { el.focus(); try { if (el.select && el.tagName === 'INPUT') el.select(); } catch (e) { /* */ } } }
  };
  const check = () => {
    const k = STEPS[W.step][0]; const miss = () => usedCurs().find((c) => !(rateOf(c) > 0));
    if (k === 'places') { const p = W.places.findIndex((x) => !x.main && !String(x.name || '').trim()); if (p >= 0) { W.open = 'places.' + p; return 'Give each place a name'; } }
    if (k === 'money') { if (!/^\d{4}-\d{2}-\d{2}$/.test(W.date)) return 'Enter the starting date'; if (W.date > todayStr()) return 'The starting date cannot be in the future'; const m = miss(); if (m) return 'Enter the rate of ' + m + ' on the starting date'; if (W.accs.some((r) => num(r.amount) < 0)) return 'Balances cannot be below zero'; }
    if (k === 'goods') {
      const i = W.goods.findIndex((g) => !String(g.name || '').trim() || !(num(g.qty) > 0) || !(num(g.price) > 0) || (g.pack && !(num(g.size) > 0)));
      if (i >= 0) { W.open = 'goods.' + i; const g = W.goods[i]; return !String(g.name || '').trim() ? 'Enter the product' : !(num(g.qty) > 0) ? 'Enter how many of ' + g.name : g.pack && !(num(g.size) > 0) ? 'Enter how many units are in one pack' : 'Enter the price of ' + g.name; }
      const j = W.equip.findIndex((x) => !String(x.name || '').trim() || !(num(x.price) > 0)); if (j >= 0) { W.open = 'equip.' + j; return 'Enter the name and value of each piece of equipment'; }
      const m = miss(); if (m) return 'Enter the rate of ' + m + ' on the starting date';
    }
    if (k === 'owners') { if (W.owners.some((r) => !String(r.name || '').trim())) return 'Enter each owner’s name'; if (W.owners.reduce((a, r) => a + num(r.stake), 0) > 100.001) return 'The stakes add up to more than 100%'; if (W.owners.some((r) => num(r.amount) < 0)) return 'Amounts cannot be below zero'; if (mode === 'new') { if (!/^\d{4}-\d{2}-\d{2}$/.test(W.date)) return 'Enter the starting date'; const m = miss(); if (m) return 'Enter the rate of ' + m + ' on the starting date'; } }
    if (k === 'debts') {
      const a = W.loans.findIndex((r) => !String(r.name || '').trim() || !(num(r.amount) > 0)); if (a >= 0) { W.open = 'loans.' + a; return 'Each loan needs the lender and what is still to repay'; }
      const b = W.sups.findIndex((r) => !String(r.name || '').trim() || !(num(r.amount) > 0)); if (b >= 0) { W.open = 'sups.' + b; return 'Enter each supplier and what you owe them'; }
      const c = W.custs.findIndex((r) => !String(r.name || '').trim() || !(num(r.amount) > 0)); if (c >= 0) { W.open = 'custs.' + c; return 'Enter each customer and what they owe'; }
      const m = miss(); if (m) return 'Enter the rate of ' + m + ' on the starting date';
    }
    return '';
  };
  /** leaving Places: the places and currencies are saved then, so the accounts can belong to them */
  async function savePlaces() {
    const S1 = S(); const patch = {};
    const main = W.places.find((p) => p.main);
    if (main) { const m = { mainLocationName: String(main.name || '').trim(), mainLocationType: main.type, mainLocationCountry: main.country, mainLocationManager: String(main.manager || '').trim() }; Object.keys(m).forEach((k) => { if ((S1[k] || '') !== m[k]) patch[k] = m[k]; }); }
    if (!homeLocked() && W.home !== (S1.currency || 'XAF')) Object.assign(patch, { currency: W.home, fxRates: {}, fxHist: {} }); // a new business choosing its currency: rates start fresh
    if ((S1.currency2 || '') !== W.second) patch.currency2 = W.second;
    if (importer() && JSON.stringify(KC.buyCountriesOf(S1)) !== JSON.stringify(W.buyCountries)) Object.assign(patch, { buyCountry: W.buyCountries[0] || '', buyCountries: W.buyCountries.slice() }); // the first is the main one
    if (Object.keys(patch).length && !(await saveSettings(patch))) return false;
    for (const p of W.places.filter((x) => !x.main)) {
      const old = p.id && byId('locations', p.id); const doc = Object.assign({}, old || {}, { id: p.id && old ? p.id : p.id || uid('loc_'), name: String(p.name).trim(), type: p.type, country: p.country, manager: String(p.manager || '').trim() });
      if (old && ['name', 'type', 'country', 'manager'].every((k) => (old[k] || '') === (doc[k] || ''))) continue;
      if (!(await save('locations', doc))) return false; p.id = doc.id;
    }
    return true;
  }

  /* ---------- events ---------- */
  const NEW = {
    places: (b) => ({ id: uid('loc_'), name: '', type: (b && b.dataset.type) || 'Shop', country: KC.homeCountry(S()), manager: '' }),
    goods: () => { const p = W.places[0]; return { name: '', place: p ? p.id : 'main', pack: '', size: '', qty: '', price: '', cur: base() }; },
    equip: () => ({ name: '', qty: 1, price: '', cur: base() }),
    owners: () => ({ id: '', name: '', role: 'Partner', amount: '', cur: base(), rate: '', acc: '', stake: '' }),
    loans: () => ({ name: '', amount: '', cur: base(), rate: '', months: '' }),
    sups: () => ({ name: '', amount: '', cur: W.second && importer() ? W.second : base() }),
    custs: () => ({ name: '', amount: '' }),
  };
  const FIRST = { places: 'name', goods: 'name', equip: 'name', owners: 'name', loans: 'name', sups: 'name', custs: 'name' };
  const newAcc = (kind, country) => {
    const o = { kind, since: W.date, done: (id) => { if (!W.accs.some((r) => r.id === id)) W.accs.push({ id, amount: '' }); const a = accGet(id); if (a && a.currency !== base() && !W.rates[a.currency]) W.rates[a.currency] = KC.rateOf(S(), a.currency, null, W.date); if (mode === 'new') { const r = W.owners.find((x) => !x.acc || x.acc === 'cash'); if (r && a && a.currency !== base()) r.acc = id; } show('accs.' + W.accs.findIndex((r) => r.id === id) + '.amount'); } };
    if (country) { o.country = country; o.currency = KC.currencyFor(country); o.locationId = ''; } accForm(null, o);
  };
  sh.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('.itip')) return;
    const st = t.closest('[data-step]'); if (st && !st.disabled) { W.step = +st.dataset.step; W.open = ''; W.pop = ''; show(); return; }
    const n = t.closest('[data-newacc]'); if (n) { W.pop = ''; newAcc(n.dataset.newacc, n.dataset.country || ''); return; }
    const ed = t.closest('[data-accedit]'); if (ed) { accForm(ed.dataset.accedit, { done: () => show() }); return; }
    const op = t.closest('[data-open]'); if (op) { W.open = W.open === op.dataset.open ? '' : op.dataset.open; const k = W.open.split('.')[0]; show(W.open ? W.open + '.' + FIRST[k] : ''); return; }
    // where you buy: add, remove a country (goods waiting in a removed country move to the first one)
    const pop = t.closest('[data-pop]'); if (pop) { W.pop = W.pop === pop.dataset.pop ? '' : pop.dataset.pop; show(); if (W.pop === 'buy') setTimeout(() => { const q = $('#wzBcQ', sh); if (q) q.focus(); }, 30); return; }
    const pk = t.closest('[data-bcpick]'); if (pk) { const c = pk.dataset.bcpick; if (!W.buyCountries.includes(c)) W.buyCountries.push(c); W.pop = ''; W.flash = c; show(); setTimeout(() => { W.flash = ''; }, 1200); return; }
    if (W.pop && !t.closest('.wz-pop')) { W.pop = ''; if (!t.closest('[data-add]')) { show(); return; } } // a click elsewhere closes the little menu
    if (t.closest('[data-bcadd]')) { const pick = ['CN', 'US', 'AE', 'TR', 'IN', 'FR', 'NG', 'GB', 'DE'].concat(KC.COUNTRY_CODES).find((c) => c !== KC.homeCountry(S()) && !W.buyCountries.includes(c)); if (pick) W.buyCountries.push(pick); show(); return; }
    const bcr = t.closest('[data-bcrm]'); if (bcr) { const c = W.buyCountries[+bcr.dataset.bcrm]; if (W.goods.some((g) => g.place === 'abroad:' + c)) { toast('Some goods are still waiting in ' + countryName(c) + ' · Change where they are first (Goods step)', true); return; } W.buyCountries.splice(+bcr.dataset.bcrm, 1); show(); return; }
    const ad = t.closest('[data-add]'); if (ad) { W.pop = ''; const k = ad.dataset.add; W[k].push(NEW[k](ad)); W.open = k + '.' + (W[k].length - 1); show(W.open + '.' + FIRST[k]); return; }
    const rm = t.closest('[data-rm]'); if (rm) { const [k, i] = rm.dataset.rm.split('.'); const x = W[k][+i]; if (x.locked) return; const key = { goods: 'lotId', equip: 'assetId', sups: 'billId', custs: 'saleId' }[k]; if (key && x[key]) W.del[k].push(x[key]); W[k].splice(+i, 1); W.open = ''; show(); return; }
    if (t.closest('[data-live]')) { sh.classList.toggle('wz-live-on'); }
  });
  sh.addEventListener('input', (e) => {
    if (e.target.id === 'wzBcQ') { // filter the countries as you type
      const q = norm(e.target.value).trim(); let n = 0; $$('[data-bcpick]', sh).forEach((b) => { const on = !q || b.dataset.n.includes(q); b.classList.toggle('hide', !on); if (on) n++; });
      $$('.wz-csep', sh).forEach((x) => x.classList.toggle('hide', !!q)); const no = $('.wz-cnone', sh); if (no) no.classList.toggle('hide', n > 0); return;
    }
    const p = e.target.dataset.p; if (!p || e.target.tagName === 'SELECT') return; set(p, e.target.value);
    const k = p.split('.'); if (k.length === 3) { head(k[0] + '.' + k[1]); if (k[0] === 'accs') { const r = W.accs[+k[1]]; const el = $('[data-he="accs.' + k[1] + '"]', sh); if (el && r) el.textContent = eqHome(r.amount, accCur(r)); } }
    if (k[0] === 'owners' && k[2] === 'stake') { const s2 = W.owners.reduce((a, r) => a + num(r.stake), 0); const box = $('.wz-stake', sh); if (box) { box.className = 'wz-stake ' + (s2 > 100.001 ? 'bad' : s2 < 99.999 ? 'warn' : 'ok'); box.innerHTML = '<span>Total stake</span><b>' + Math.round(s2 * 100) / 100 + '%</b><span>' + (s2 > 100.001 ? 'more than 100%' : s2 < 99.999 ? Math.round((100 - s2) * 100) / 100 + '% not given yet' : 'all given') + '</span>'; } }
    if (k[0] === 'rate' || k[0] === 'date') { $$('[data-it]', sh).forEach((el) => head(el.dataset.it)); W.accs.forEach((r, i) => { const el = $('[data-he="accs.' + i + '"]', sh); if (el) el.textContent = eqHome(r.amount, accCur(r)); }); }
    live();
  });
  sh.addEventListener('change', (e) => {
    if (e.target.dataset.bc !== undefined) { const i = +e.target.dataset.bc, old = W.buyCountries[i], v = e.target.value; if (W.buyCountries.includes(v) && W.buyCountries[i] !== v) { toast(countryName(v) + ' is already in the list', true); show(); return; }
      W.buyCountries[i] = v; W.goods.forEach((g) => { if (g.place === 'abroad:' + old) g.place = 'abroad:' + v; }); show(); return; }
    const p = e.target.dataset.p; if (!p || e.target.tagName !== 'SELECT') return;
    if (p === 'home') { W.home = e.target.value; if (W.second === W.home) W.second = ''; W.owners.forEach((r) => { if (!r.id && !num(r.amount)) r.cur = W.home; }); show(p); return; }
    set(p, e.target.value); show(p);
  });
  sh.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && W.pop) { e.stopPropagation(); W.pop = ''; show(); return; }
    if (e.key === 'Enter' && e.target.id === 'wzBcQ') { e.preventDefault(); const b = $$('[data-bcpick]', sh).find((x) => !x.classList.contains('hide')); if (b) b.click(); }
  }, true);
  $('#wzBack', sh).onclick = () => { if (!W.step) return closeSheet(); W.step--; W.open = ''; show(); };
  $('#wzNext', sh).onclick = async () => {
    const bad = check(); if (bad) { show(); return toast(bad, true); }
    const k = STEPS[W.step][0];
    if (k === 'places') { const b = $('#wzNext', sh); b.disabled = true; const ok = await savePlaces(); b.disabled = false; if (!ok) return; W.places = placeList().map((p) => Object.assign({}, W.places.find((x) => x.id === p.id) || {}, { id: p.id, main: !!p.main, name: p.main ? S().mainLocationName || '' : p.name, type: p.type || (W.places.find((x) => x.id === p.id) || {}).type, country: p.country, manager: p.manager || '' })); }
    if (W.step < STEPS.length - 1) { W.step++; W.open = ''; show(); $('.sb', sh).scrollTop = 0; return; }
    const b = $('#wzNext', sh); b.disabled = true; try { await saveOpening(W, oldLoans, { rateOf, toHome, ownerCur, ownerHome, ownerAcc, moneyRows, usedCurs, stockBefore, equipBefore, gUnits, totals }); } finally { b.disabled = false; }
  };
  show();
}

/* ---------- saving: every line becomes a real record ---------- */
async function saveOpening(W, oldLoans, h) {
  const now = new Date().toISOString(); const date = W.date || todayStr(); const me = { by: K.me.name || '', byId: K.me.id || '' }; const base = baseCode();
  const progress = toast('Saving the starting capital…');
  const fxOf = (c) => (c && c !== base ? h.rateOf(c) : '');
  // goods: a product (found by name, or new) and its stock at the place, dated the starting day
  if (W.mode !== 'new') {
    for (const g of W.goods) {
      if (g.locked) continue;
      const r = findOrCreateProduct(g.name, 'Other', '', 'New', ''); let p = r.p; let changed = r.isNew;
      const size = g.pack ? Math.max(1, Math.floor(num(g.size))) : 1;
      if (size > 1 && !KC.packsOf(p).some((k) => k.size === size)) { p = Object.assign({}, p, { packs: ((p.packs || []).concat([{ name: g.pack.toLowerCase(), size, price: null }])).slice(0, 3) }); changed = true; }
      if (changed && !(await save('products', p))) return;
      const abroad = isAbroad(g.place); const old = g.lotId ? byId('lots', g.lotId) : null;
      const lot = Object.assign({}, old || { id: uid('l_'), by: me.by, createdAt: now }, { productId: p.id, purchaseDate: date, sourceType: abroad ? 'Store' : 'Local (Cameroon)', vendor: 'Starting stock', vendorPhone: '', currency: g.cur || base, fxRate: fxOf(g.cur), regularPrice: null,
        unitCost: Math.round(num(g.price) / size * 10000) / 10000, unitTax: 0, qty: h.gUnits(g), packSize: size > 1 ? size : null, packName: size > 1 ? g.pack : '', condition: 'New', working: 'Working', collected: true, shipmentId: '', inWarehouse: !abroad, locationId: abroad ? '' : g.place || 'main', buyCountry: abroad ? abroadC(g.place) : '', reservedFor: '', notes: '', opening: true });
      if (!(await save('lots', lot))) return; g.lotId = lot.id;
    }
    for (const id of W.del.goods) { const x = K.C.lotX[id]; if (x && !x.out && !x.adj) await remove('lots', id); }
    // equipment: an asset each, worth what was typed on the starting day (paid before: no money moves)
    for (const x of W.equip) {
      const old = x.assetId ? byId('assets', x.assetId) : null; const q = Math.max(1, Math.round(num(x.qty))); const life = (KC.ASSET_LIFE && KC.ASSET_LIFE.Other) || 5;
      const a = Object.assign({}, old || { id: uid('as_'), category: 'Other', usefulLife: life, residualValue: 0, depMethod: 'straight', extraCosts: 0, locationId: 'main', history: [{ id: uid('h'), date: todayStr(), at: now, by: me.by, text: 'Owned at the start' }] },
        { name: String(x.name).trim(), qty: q, price: Math.round(num(x.price) * q * 100) / 100, currency: x.cur || base, fxRate: fxOf(x.cur), purchaseDate: date, paidBy: '', opening: true });
      if (!(await save('assets', a))) return; x.assetId = a.id;
    }
    for (const id of W.del.equip) await remove('assets', id);
  }
  // the starting position itself
  const rows = h.moneyRows().map((r) => ({ id: r.id, amount: Math.max(0, Math.round(num(r.amount) * 100) / 100) })).filter((r) => r.amount);
  const rates = {}; h.usedCurs().concat(rows.map((r) => (accGet(r.id) || {}).currency)).forEach((c) => { if (c && c !== base) rates[c] = h.rateOf(c); });
  const T = h.totals();
  const doc = Object.assign(byId('capital', 'opening') || { createdAt: now }, { id: 'opening', type: 'opening', mode: W.mode, date, by: me.by, accounts: rows, rates, cash: 0, banks: [], wallets: [],
    stock: W.mode === 'new' ? 0 : Math.max(0, Math.round(T.goods)), equipment: W.mode === 'new' ? 0 : Math.max(0, Math.round(T.equip)) });
  if (!(await capSave('capital', doc))) return;
  for (const r of rows) { const a = byId('accounts', r.id); if (a && a.since && a.since > date) await save('accounts', Object.assign({}, a, { since: date })); }
  // owners: stakes going down first, so the total never passes 100% on the way
  const plan = W.owners.map((r) => ({ r, f: r.id ? byId('funders', r.id) : null })).sort((a, b) => (num(a.r.stake) - num((a.f || {}).stakePct)) - (num(b.r.stake) - num((b.f || {}).stakePct)));
  for (const { r, f } of plan) {
    const fu = Object.assign(f ? Object.assign({}, f) : { id: uid('fu_'), kind: 'equity', createdAt: now }, { name: f ? f.name : String(r.name).trim(), role: r.role || 'Owner', stakePct: Math.round(num(r.stake) * 100) / 100 });
    if (!(await capSave('funders', fu))) return;
    const eid = 'opi_' + fu.id; const own = Math.max(0, Math.round(num(r.amount) * 100) / 100); const c = h.ownerCur(r);
    if (own > 0) {
      const e = { id: eid, type: 'injection', opening: true, date, funderId: fu.id, amount: Math.round(h.ownerHome(r)), method: '', note: 'Starting capital', currency: '', fAmount: '', fxRate: '', accountId: W.mode === 'new' ? h.ownerAcc(r).id : '' };
      if (c !== base) Object.assign(e, { currency: c, fAmount: own, fxRate: num(r.rate) || h.rateOf(c) });
      if (!(await capSave('capital', Object.assign(byId('capital', eid) || Object.assign({ at: now }, me), e)))) return;
    } else if (byId('capital', eid)) await remove('capital', eid);
  }
  if (W.mode !== 'new') {
    // loans still being repaid: in the currency they are repaid in (the value at home follows the rate)
    for (const r of W.loans) {
      const nm = String(r.name).trim(); let f = lenders().find((x) => x.name.toLowerCase() === nm.toLowerCase());
      if (!f) { f = { id: uid('fu_'), name: nm, kind: 'debt', role: 'Bank', createdAt: now }; if (!(await capSave('funders', f))) return; }
      const fx = r.cur && r.cur !== base; const principal = Math.round(h.toHome(r.amount, r.cur || base));
      const loan = Object.assign({ id: uid('ln_'), funderId: f.id, name: 'Loan from ' + nm, principal, ratePct: Math.round(num(r.rate) * 100) / 100, termMonths: Math.max(1, Math.round(num(r.months)) || 12), startDate: date, opening: true, status: 'active', createdAt: now }, fx ? { currency: r.cur, fAmount: num(r.amount), fxRate: h.rateOf(r.cur) } : {});
      if (!(await capSave('loans', loan))) return;
      await capSave('capital', Object.assign({ id: uid('ce_'), type: 'loan', opening: true, date, loanId: loan.id, funderId: f.id, amount: principal, note: 'Running at the start', at: now }, me));
    }
    W.loans = [];
    // suppliers you owe: a bill each, to be paid as usual
    for (const x of W.sups) {
      if (x.locked) continue; const old = x.billId ? byId('bills', x.billId) : null;
      const sid = old ? old.supplierId : await ensureSupplier({ newSupplier: x.name }); if (!sid) return toast('Add the supplier ' + x.name, true);
      const bill = Object.assign({}, old || { id: uid('b_'), txnId: KC.newTxnId('PU', date), payments: [], status: 'open', shipmentId: '', costId: '', createdAt: now }, { supplierId: sid, description: 'Owed at the start', amount: Math.round(num(x.amount) * 100) / 100, currency: x.cur || base, date, dueDate: (old && old.dueDate) || KC.addDays(date, 14), opening: true });
      if (x.cur && x.cur !== base) bill.fxRate = h.rateOf(x.cur); else delete bill.fxRate;
      if (!(await save('bills', bill))) return; x.billId = bill.id;
    }
    for (const id of W.del.sups) { const b = byId('bills', id); if (b && !(b.payments || []).length) await save('bills', Object.assign({}, b, { status: 'cancelled' })); }
    // customers who owe you: kept as a debt on the customer (a sale marked opening: never counted as a sale)
    const day0 = KC.addDays(date, -1);
    for (const x of W.custs) {
      if (x.locked) continue; const old = x.saleId ? byId('sales', x.saleId) : null; const nm = String(x.name).trim();
      let cu = K.raw.customers.find((c) => c.name.trim().toLowerCase() === nm.toLowerCase());
      if (!cu) { cu = { id: uid('c_'), name: nm, phone: '', type: 'Retail', createdAt: now }; if (!(await save('customers', cu))) return; }
      const amt = Math.round(num(x.amount));
      const sale = Object.assign({}, old || { id: uid('s_'), no: 'OB-' + date.replace(/-/g, '').slice(2) + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(), payments: [], status: 'open', createdBy: me.by, createdById: me.byId, createdAt: now },
        { date: day0, customerId: cu.id, customerName: cu.name, customerPhone: cu.whatsapp || cu.phone || '', lines: [{ id: uid('ln'), name: 'Owed before the start', qty: 1, unitPrice: amt }], discount: 0, notes: 'Debt from before ' + fmtDate(date), locationId: 'main', delivered: true, opening: true });
      if (!(await save('sales', sale))) return; x.saleId = sale.id;
    }
    for (const id of W.del.custs) { const s = byId('sales', id); if (s && !(s.payments || []).length) await save('sales', Object.assign({}, s, { status: 'cancelled', cancelledAt: now, cancelReason: 'Removed from the starting capital' })); }
  }
  if (progress && progress.remove) progress.remove();
  closeSheet(); toast('Starting capital saved'); render(true);
}
