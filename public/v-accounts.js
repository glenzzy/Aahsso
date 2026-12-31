/* Aahsso — money in more than one currency.
   Accounts: every place the business keeps money — a till, a bank, a mobile money wallet, at home or abroad — each in
   its own currency. Move money: between your own accounts, with the rate you really got; the charges are a cost.
   Exchange rates: today's rate, and the rates of the past (a purchase keeps the rate of its day).
   Net worth: what the business has minus what it owes, at today's rate, and why it changed since the start.
   The money logic lives in compute.js (moneyAccounts, moneyLedger, accountBalances, netWorth). */
if (!IP.swap) IP.swap = '<path d="M7 7h13l-4-4M17 17H4l4 4"/>';
if (!IP.bank) IP.bank = '<path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>';
if (!IP.phone) IP.phone = '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>';

const accAll = () => KC.moneyAccounts(K.raw, S());
const accGet = (id) => accAll().find((a) => a.id === id) || null;
const isFx = (c) => !!c && c !== baseCode();
const rateNow = (c, date) => KC.rateOf(S(), c, null, date || '');
const ACC_IC = { cash: 'wallet', bank: 'bank', mobile: 'phone' };
const canAccounts = () => can('settings') || can('capital');
const canMove = () => can('capital') || can('handover');
const SHORT_COUNTRY = { US: 'USA', GB: 'UK', AE: 'UAE', HK: 'Hong Kong' };
function countryName(code) { if (!code) return ''; if (window.LANG !== 'fr' && SHORT_COUNTRY[code]) return SHORT_COUNTRY[code]; try { return new Intl.DisplayNames([window.LANG === 'fr' ? 'fr' : 'en'], { type: 'region' }).of(code) || code; } catch (e) { return code; } }
/** a country's flag (🌍 when there is none) */
const flagOf = (code) => (/^[A-Z]{2}$/.test(code || '') ? String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '🌍');
/** the countries to buy from: the business's own first, then every other one (not home) */
function buyCountryOpts(v) {
  const mine = KC.buyCountriesOf(S()); const home = KC.homeCountry(S());
  const rest = KC.COUNTRY_CODES.filter((c) => c !== home && !mine.includes(c)).sort((x, y) => countryName(x).localeCompare(countryName(y)));
  const o = (c) => '<option value="' + c + '"' + (c === v ? ' selected' : '') + '>' + esc(countryName(c)) + '</option>';
  return (v ? '' : '<option value="" selected disabled>Choose the country</option>') + mine.map(o).join('') + (mine.length ? '<option disabled>──────</option>' : '') + rest.map(o).join('');
}
/** a heading with its help behind an (i) */
const tipHead = (title, tip, tag) => '<' + (tag || 'h3') + ' class="tip-h">' + title + (tip ? infoTip(tip, 'About ' + title) : '') + '</' + (tag || 'h3') + '>';
/* ---------- places: the main location and the branches, each in a country ---------- */
const placeList = () => KC.placesOf(K.raw, S());
const placeGet = (id) => placeList().find((p) => p.id === id) || null;
/** one place and all the money at home (the default): there is no "company" apart, everything is the business's.
 *  Adding a branch, or an account in another country, sets the business up with several places. */
const onePlace = () => placeList().length < 2 && !accAll().some((a) => !a.archived && a.country && a.country !== KC.homeCountry(S()));
/** the group an account is listed under: its place, or the Head Office in its country (one place: the business) */
const accGroup = (a) => { if (onePlace()) { const p = placeList()[0]; return { key: p.id, name: p.name, country: p.country, place: true }; } const loc = KC.accLoc(a); const p = loc && placeGet(loc); return p ? { key: p.id, name: p.name, country: p.country, place: true } : { key: 'co:' + (a.country || KC.homeCountry(S())), name: 'Head Office, ' + countryName(a.country || KC.homeCountry(S())), country: a.country || KC.homeCountry(S()), place: false }; };
/** groups of accounts in a steady order: places first (main, then branches), then the company by country (home first) */
function accGroups(list) {
  const order = placeList().map((p) => p.id); const home = KC.homeCountry(S()); const g = {};
  list.forEach((a) => { const k = accGroup(a); (g[k.key] = g[k.key] || Object.assign({ list: [] }, k)).list.push(a); });
  return Object.values(g).sort((x, y) => (x.place !== y.place ? (x.place ? -1 : 1) : x.place ? order.indexOf(x.key) - order.indexOf(y.key) : (x.country === home ? -1 : y.country === home ? 1 : x.name.localeCompare(y.name))));
}
const accKind = (k) => (KC.ACC_KINDS.find((x) => x[0] === k) || ['', 'Account'])[1];
/** "Bank account · Chase · United States · ••1234" */
function accSub(a) {
  return [accKind(a.kind), a.bank && a.bank !== a.name ? a.bank : '', a.kind === 'mobile' && a.provider && a.provider !== a.name ? a.provider : '',
    a.country && a.country !== KC.homeCountry(S()) ? countryName(a.country) : '', a.phone || a.handle || '', a.last4 ? '••' + a.last4 : ''].filter(Boolean).join(' · ');
}
/** an amount in its own currency, with its value at home when it is another currency: "$2,000.00 ≈ 1,240,000 FCFA" */
const ownAndHome = (v, cur, home) => money(v, cur) + (isFx(cur) ? ' <span class="muted">≈ ' + F(home) + '</span>' : '');
/** what money has gone through each account: used for the lists (cached until the data changes) */
function accBalances() {
  const key = (K._dataRev || 0) + '|' + (K.raw._place || '*') + '|' + JSON.stringify(S().fxRates || {}) + '|' + K.raw.moves.length + '|' + K.raw.accounts.length; // a place on its own: its own accounts
  if (K._accBal && K._accBal.key === key) return K._accBal.v;
  const v = KC.accountBalances(K.raw, S()); K._accBal = { key, v }; return v;
}
const accRow = (id) => accBalances().rows.find((r) => r.id === id);
/** the accounts to choose from: the ones in use and the business's own (hidden ones left out, the chosen one kept) */
function accChoices(keep) {
  const rows = accBalances().rows;
  return rows.filter((r) => r.id === keep || (!r.archived && !r.rider && (!r.builtin || r.id === 'cash' || r.id === 'bank' || r.n > 0 || r.opening)));
}
/** <option>s of accounts (grouped by place when there are several); value = account id, data-cur = its currency */
function accOpts(selId, opts) {
  opts = opts || {}; const list = accChoices(selId).filter((a) => !opts.only || opts.only(a));
  const one = (a) => '<option value="' + esc(a.id) + '" data-cur="' + esc(a.currency) + '"' + (a.id === selId ? ' selected' : '') + '>' + esc(a.name + (isFx(a.currency) ? ' · ' + a.currency : '')) + '</option>';
  const gs = accGroups(list); if (gs.length < 2) return list.map(one).join('');
  return gs.map((g) => '<optgroup label="' + esc(g.name) + '">' + g.list.map(one).join('') + '</optgroup>').join('');
}
/** the account money paid "by <method>" in <cur> goes through when nobody chose one (same rule as the ledger) */
const accFor = (method, cur, date, loc) => KC.accountPicker(K.raw, S()).pick('', method, cur, date, loc === undefined ? K.loc || 'main' : loc);
const someFx = () => accAll().some((a) => !a.archived && isFx(a.currency));

/* ---------- an account: add, change, hide ---------- */
A.accNew = (el) => accForm(null, { kind: (el && el.dataset && el.dataset.k) || 'bank' });
A.accEdit = (el) => accForm(el.dataset.id);
function countryOpts(v) {
  const top = ['CM', 'US', 'CN', 'AE', 'TR', 'IN', 'NG', 'FR'];
  const rest = KC.COUNTRY_CODES.filter((c) => !top.includes(c)).sort((x, y) => countryName(x).localeCompare(countryName(y)));
  const o = (c) => '<option value="' + c + '"' + (c === v ? ' selected' : '') + '>' + esc(countryName(c)) + '</option>';
  return top.map(o).join('') + '<option disabled>──────</option>' + rest.map(o).join('');
}
const curOpts = (v) => KC.CURRENCIES.map((c) => '<option value="' + c[0] + '"' + (c[0] === v ? ' selected' : '') + '>' + c[0] + ' — ' + esc(c[2]) + '</option>').join('');
/** what to call the name, for each kind of account: label and example */
const ACC_NAME = { cash: ['Name of the cash box', 'e.g. Shop till, Dollar box'], bank: ['Name of the bank', 'e.g. Afriland, UBA, Chase'], mobile: ['Name of the mobile money', 'e.g. MTN MoMo, Orange Money, Wave'] };
/** opts: {kind, since (date money starts going through it), locationId, country, currency, done(id)} */
function accForm(id, opts) {
  opts = opts || {}; const a0 = id ? accGet(id) : null; const builtin = !!(a0 && a0.builtin); const home = KC.homeCountry(S());
  const one = onePlace(); const r0 = id ? accRow(id) : null; const used = !!(r0 && (r0.n > 0 || r0.opening)); const places = placeList();
  const kind0 = (a0 && a0.kind) || opts.kind || 'bank';
  const loc0 = a0 ? KC.accLoc(a0) : opts.locationId !== undefined ? opts.locationId : kind0 === 'bank' || opts.country ? '' : (placeGet(K.loc) ? K.loc : 'main');
  const a = Object.assign({ kind: kind0, country: opts.country || (placeGet(loc0) || {}).country || home || 'CM', currency: opts.currency || (opts.country ? KC.currencyFor(opts.country) : baseCode()), name: '', provider: '', phone: '', handle: '', bank: '', last4: '' }, a0 || {});
  const placeOpts = (v) => places.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === v ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + (builtin ? '' : '<option value=""' + (v === '' ? ' selected' : '') + '>Head Office (not one place)</option>');
  const sh = openSheet({ title: a0 ? a0.name : 'Add an account', body: '<div class="col acc-form">' +
    (builtin ? '<div class="acc-bi">' + ic(ACC_IC[a.kind] || 'wallet', 'sm') + '<span>Comes with Aahsso · ' + esc(curShortName(baseCode())) + '</span>' + infoTip('This account comes with Aahsso. It is always in ' + esc(baseCode()) + '. Add the number, move it to another place, or hide it.') + '</div>'
      : '<div class="seg acc-kinds" role="group" aria-label="Type of account">' + KC.ACC_KINDS.map(([k, l]) => '<button type="button" data-k="' + k + '" class="' + (a.kind === k ? 'on' : '') + '">' + ic(ACC_IC[k], 'sm') + l + '</button>').join('') + '</div><input type="hidden" name="kind" value="' + esc(a.kind) + '">') +
    (builtin ? '' : '<div class="grid2">' + field('<span id="accNameL">' + ACC_NAME[a.kind][0] + '</span>', inp('name', a.name, 'maxlength="40" autocomplete="off" placeholder="' + esc(ACC_NAME[a.kind][1]) + '"')) +
      field('Currency' + (used ? infoTip('Money has gone through this account, so its currency stays ' + esc(a.currency) + '. For another currency, add a new account.') : ''), '<select class="inp" name="currency"' + (used ? ' disabled' : '') + '>' + curOpts(a.currency) + '</select>') + '</div>') +
    (builtin && a.kind === 'bank' ? '' : one ? '<input type="hidden" name="locationId" value="' + esc(loc0) + '">' + (builtin ? '' : '<div id="accCtry">' + field('Country', '<select class="inp" name="country">' + countryOpts(a.country) + '</select>') + '</div>') : '<div class="grid2">' + field('Belongs to' + infoTip('A shop’s own till and wallets: they show in its daily cash handover, and its sales are paid into them. A bank or money abroad usually belongs to the Head Office.'), '<select class="inp" name="locationId">' + placeOpts(loc0) + '</select>') +
      (builtin ? '<div></div>' : '<div id="accCtry">' + field('Country', '<select class="inp" name="country">' + countryOpts(a.country) + '</select>') + '</div>') + '</div>') +
    '<div id="accBank" class="grid2' + (a.kind === 'bank' ? '' : ' hide') + '">' + (builtin ? field('Name of the bank', inp('bank', a.bank, 'placeholder="e.g. Afriland, UBA, Chase" autocomplete="off"')) : '') + field('Last 4 digits of the account (optional)', inp('last4', a.last4, 'inputmode="numeric" data-nofmt maxlength="4" placeholder="1234" autocomplete="off"')) + '</div>' +
    '<div id="accMob" class="grid2' + (a.kind === 'mobile' ? '' : ' hide') + '">' + (builtin ? '' : field('Service', '<select class="inp" name="provider"></select>')) + field('<span id="accPhL">Phone number (optional)</span>', inp('phone', a.phone || a.handle, 'autocomplete="off"')) + '</div>' +
    (builtin || a0 ? '<label class="toggle mt"><input type="checkbox" name="archived"' + (a.archived ? ' checked' : '') + '><b>Hide this account</b>' + infoTip(builtin ? 'Hidden accounts are not offered when you pay. Their history stays.' : 'For an account you closed. Its history stays in the reports.') + '</label>' : '') +
    '</div>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="accSave">' + ic('check') + 'Save</button>' });
  const val = (n) => ($('[name=' + n + ']', sh) || {}).value || '';
  const country = () => { const p = placeGet(val('locationId')); return p ? p.country : val('country') || a.country || home; };
  const fillServices = () => { const p = $('[name=provider]', sh); if (!p) return; const list = KC.walletServices(country()); const keep = p.value || a.provider; const cur = keep && !list.includes(keep) ? [keep].concat(list) : list; p.innerHTML = cur.map((x) => '<option' + (x === keep ? ' selected' : '') + '>' + esc(x) + '</option>').join(''); };
  const phoneHint = () => {
    const ph = $('[name=phone]', sh); if (!ph) return; const c = country(); const dial = (KC.COUNTRY_INFO[c] || [])[1]; const prov = val('provider') || a.provider; const handle = KC.HANDLE_SERVICES.includes(prov);
    $('#accPhL', sh).textContent = handle ? 'Phone, email or tag (optional)' : 'Phone number (optional)';
    ph.setAttribute('inputmode', handle ? 'email' : 'tel'); ph.placeholder = handle ? 'e.g. name@mail.com or $name' : c === 'CM' ? '6XX XX XX XX' : dial ? '+' + dial + ' …' : '+ and the full number';
  };
  // a place decides the country (and so the usual currency and wallet services)
  const syncPlace = () => { const p = placeGet(val('locationId')); const box = $('#accCtry', sh); if (box) box.classList.toggle('hide', !!p); if (p && $('[name=country]', sh)) { $('[name=country]', sh).value = p.country; const c = $('[name=currency]', sh); if (c && !c.disabled && !a0) c.value = KC.currencyFor(p.country); } fillServices(); phoneHint(); };
  // the name says what it is: the bank's name, the mobile money's name, the cash box's name
  const nameHint = () => { const L = $('#accNameL', sh), n = $('[name=name]', sh); if (!L || !n) return; const k = val('kind') || a.kind; L.textContent = ACC_NAME[k][0]; n.placeholder = k === 'mobile' && val('provider') && val('provider') !== 'Other' ? val('provider') : ACC_NAME[k][1]; };
  syncPlace(); nameHint();
  sh.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b) return; $$('[data-k]', sh).forEach((x) => x.classList.toggle('on', x === b)); $('[name=kind]', sh).value = b.dataset.k; $('#accBank', sh).classList.toggle('hide', b.dataset.k !== 'bank'); $('#accMob', sh).classList.toggle('hide', b.dataset.k !== 'mobile'); nameHint(); if (!a0 && $('[name=locationId]', sh)) { $('[name=locationId]', sh).value = b.dataset.k === 'bank' ? '' : placeGet(K.loc) ? K.loc : 'main'; syncPlace(); } /* a bank: the company's; a till or wallet: the shop's */ });
  sh.addEventListener('change', (e) => {
    if (e.target.name === 'locationId') return syncPlace();
    if (e.target.name === 'provider') { nameHint(); return phoneHint(); }
    if (e.target.name !== 'country') return; fillServices(); phoneHint();
    const c = $('[name=currency]', sh); if (c && !c.disabled) c.value = KC.currencyFor(e.target.value); // the usual currency of that country; it can still be changed
  });
  $('#accSave', sh).onclick = async () => {
    const v = formVals(sh); const now = new Date().toISOString(); const p = placeGet(v.locationId || '');
    const doc = Object.assign({}, byId('accounts', id || '') || {}, { id: id || uid('ac_') });
    const ctry = p ? p.country : v.country || a.country || home;
    if (builtin) Object.assign(doc, { phone: v.phone || '', bank: v.bank || '', last4: v.last4 || '', archived: !!v.archived }, v.locationId !== undefined && a.kind !== 'bank' ? { locationId: v.locationId || 'main' } : {});
    else {
      Object.assign(doc, { name: String(v.name || '').trim(), kind: v.kind, country: ctry, currency: used ? a.currency : v.currency, locationId: p ? p.id : '', archived: !!v.archived });
      const where = p ? p.name : countryName(ctry);
      if (!doc.name) doc.name = v.kind === 'cash' ? 'Cash' + (isFx(doc.currency) ? ' (' + doc.currency + ')' : '') + ', ' + where : v.kind === 'bank' ? 'Bank, ' + where : (v.provider && v.provider !== 'Other' ? v.provider : 'Wallet') + ', ' + where;
      doc.bank = v.kind === 'bank' ? doc.name : ''; doc.last4 = v.kind === 'bank' ? v.last4 || '' : '';
      doc.provider = v.kind === 'mobile' ? v.provider || '' : ''; doc.phone = v.kind === 'mobile' ? v.phone || '' : ''; doc.handle = '';
      if (!a0) { doc.createdAt = now; doc.since = opts.since || todayStr(); }
    }
    if (doc.phone) {
      const ph = KC.normPhone(doc.phone, doc.country || home); const hd = ph === null ? KC.readHandle(doc.phone, doc.provider) : null;
      if (ph === null && hd === null) return toast(KC.HANDLE_SERVICES.includes(doc.provider) ? 'Check the phone number, email or tag' : 'Check the phone number', true);
      if (hd) { doc.handle = hd; doc.phone = ''; } else doc.phone = ph;
    }
    const bad = KC.accountCheck(doc, K.raw.accounts, S()); if (bad) return toast(bad, true);
    if (!(await save('accounts', doc))) return;
    closeSheet(); toast(a0 ? 'Account saved' : doc.name + ' added'); if (opts.done) opts.done(doc.id); else render(true);
  };
}

/* ---------- one account: balance, details, what went in and out ---------- */
A.accOpen = (el) => {
  const id = el.dataset.id; const r = accRow(id); if (!r) return;
  const lines = KC.cashLedger(K.raw, S()).filter((x) => x.accId === id).slice(-60).reverse();
  const sh = openSheet({ title: r.name, body: '<div class="small muted mb">' + esc(accSub(r)) + '</div>' +
    '<div class="acc-big"><span>Balance</span><b class="money">' + money(r.bal, r.currency) + '</b>' + (isFx(r.currency) ? '<small>≈ ' + F(r.value) + ' at ' + fmt(r.rate) + ' · ' + (Math.round(r.fx) ? (r.fx > 0 ? '+' : '−') + fmt(Math.abs(r.fx)) + ' from the rate' : 'no change from the rate') + '</small>' : '') + '</div>' +
    '<h3 class="mb mt">Money in and out</h3><div class="card list">' + (lines.length ? lines.map((x) => '<div class="li" style="cursor:default"><div class="grow"><div class="t">' + esc(x.label || KC.cfRow(x.key)[1]) + '</div><div class="tiny muted">' + fmtDate(x.date) + (x.who ? ' · ' + esc(x.who) : '') + '</div></div><div class="right money ' + (x.dir > 0 ? 'f-pos' : 'f-neg') + '">' + (x.dir > 0 ? '+' : '−') + money(x.camt, x.cur) + '</div></div>').join('') : '<div class="empty small">Nothing yet.</div>') + '</div>' +
    (lines.length >= 60 ? '<p class="tiny muted mt">The last 60 movements. All of them are in Financials → Transactions.</p>' : ''),
    foot: (canAccounts() ? '<button class="btn" data-a="accEdit" data-id="' + esc(id) + '">' + ic('edit', 'sm') + 'Edit</button>' : '') + (canMove() ? '<button class="btn pri grow" data-a="mvNew" data-from="' + esc(id) + '">' + ic('swap', 'sm') + 'Move money from here</button>' : '<button class="btn grow" data-a="sheetClose">Close</button>') });
  sh.classList.add('acc-sheet');
};

/* ---------- Financials → Accounts: where the money is, in each currency ---------- */
function finAccounts() {
  const ab = accBalances(); const base = baseCode(); const rows = ab.rows.filter((r) => r.used); const hidden = ab.rows.filter((r) => r.archived && (r.n || Math.abs(r.bal) > 0.005));
  const byCur = {}; rows.forEach((r) => { byCur[r.currency] = (byCur[r.currency] || 0) + r.bal; });
  const fxCurs = [...new Set(rows.map((r) => r.currency).filter(isFx))];
  const total = rows.reduce((s, r) => s + r.value, 0); const fxGain = rows.reduce((s, r) => s + r.fx, 0);
  let h = '<div class="fin-bar"><div class="acc-rates">' + (fxCurs.length ? fxCurs.map((c) => '<button class="acc-rate" ' + (can('settings') ? 'data-a="fxQuick" data-c="' + c + '"' : 'disabled') + ' title="Today\'s rate"><span>1 ' + c + ' =</span><b>' + fmt(rateNow(c)) + ' ' + esc(baseSym()) + '</b>' + (can('settings') ? ic('edit', 'sm') : '') + '</button>').join('') : '<span class="tiny muted">' + esc(baseSym()) + infoTip('All your accounts are in ' + esc(baseSym()) + '. Add one in another currency for money kept abroad.') + '</span>') + '</div><span class="grow"></span>' +
    (canAccounts() ? '<button class="btn" data-a="accNew">' + ic('plus', 'sm') + 'Add account</button>' : '') + (canMove() ? '<button class="btn pri" data-a="mvNew">' + ic('swap', 'sm') + 'Move money</button>' : '') + '</div>';
  h += '<div class="fin-kpis acc-kpis">' + Object.entries(byCur).sort((x, y) => (x[0] === base ? -1 : y[0] === base ? 1 : x[0].localeCompare(y[0]))).map(([c, v]) => finCard(c === base ? 'In ' + baseSym() : 'In ' + (CUR_NAME[c] || c), money(v, c), c === base ? 'cash, mobile money and banks at home' : '≈ ' + F(v * rateNow(c)) + ' at today\'s rate', c === base ? 'emerald' : 'sky', 'wallet')).join('') +
    finCard('All your money', F(total), fxCurs.length ? 'at today\'s rate' + (Math.round(fxGain) ? ' · ' + (fxGain > 0 ? '+' : '−') + fmt(Math.abs(fxGain)) + ' from the rate' : '') : (ab.since ? 'since ' + fmtDate(ab.since) : 'set the starting position'), 'slate', 'chart') + '</div>';
  h += accGroups(rows).map((g) => {
    const list = g.list; const sub = {}; list.forEach((r) => (sub[r.currency] = (sub[r.currency] || 0) + r.bal));
    return '<div class="acc-grp"><div class="acc-gh"><b>' + esc(g.name) + (g.place && placeList().some((p) => p.country !== KC.homeCountry(S())) ? ' <span class="tiny muted">' + esc(countryName(g.country)) + '</span>' : '') + '</b><span class="money">' + Object.entries(sub).map(([k, v]) => money(v, k)).join(' + ') + '</span></div><div class="card list">' +
      list.map((r) => '<div class="li" data-a="accOpen" data-id="' + esc(r.id) + '"><div class="av acc-av k-' + esc(r.kind) + '">' + ic(ACC_IC[r.kind] || 'wallet', 'sm') + '</div><div class="grow" style="min-width:0"><div class="t ellipsis">' + esc(r.name) + (isFx(r.currency) ? ' <span class="badge info">' + esc(r.currency) + '</span>' : '') + '</div><div class="tiny muted ellipsis">' + esc(accSub(r)) + '</div></div>' +
        '<div class="right"><div class="b money' + (r.bal < -0.005 ? ' f-neg' : '') + '">' + money(r.bal, r.currency) + '</div>' + (isFx(r.currency) ? '<div class="tiny muted">≈ ' + F(r.value) + (Math.round(r.fx) ? ' · <span class="' + (r.fx > 0 ? 'f-pos' : 'f-neg') + '">' + (r.fx > 0 ? '+' : '−') + fmt(Math.abs(r.fx)) + '</span>' : '') + '</div>' : '') + '</div></div>').join('') + '</div></div>';
  }).join('');
  if (rows.some((r) => r.bal < -0.005)) h += '<div class="alert warn mt">' + ic('alert', 'sm') + '<div>An account below zero usually means its starting balance is missing, or a payment was recorded from the wrong account.' + (can('capital') ? ' <a href="#" data-a="capOpening">Check the starting position</a>' : '') + '</div></div>';
  if (hidden.length) h += '<p class="tiny muted mt">Hidden: ' + hidden.map((r) => '<a href="#" data-a="accOpen" data-id="' + esc(r.id) + '">' + esc(r.name) + '</a>').join(', ') + '</p>';
  // money moved between accounts
  const mv = K.raw.moves.filter((m) => !m.deleted).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 40);
  const since = ab.since; const early = since ? K.raw.moves.filter((m) => !m.deleted && String(m.date || '') < since) : [];
  if (early.length) h += '<div class="alert warn mt">' + ic('alert', 'sm') + '<div>' + early.length + (early.length === 1 ? ' move is' : ' moves are') + ' dated before your starting position (' + esc(fmtDate(since)) + ') and not counted in the balances. Open ' + (early.length === 1 ? 'it' : 'each one') + ' and change the date' + (can('capital') ? ', or <a href="#" data-a="capOpening">move the starting position earlier</a>' : '') + '.</div></div>';
  if (mv.length) h += '<div class="mt2 mb">' + tipHead('Money moved between accounts', 'Sending money abroad, buying dollars, banking the till. Not income, not a cost: only the charges are. The rate you got is kept.') + '</div><div class="card list">' + mv.map(moveRow).join('') + '</div>';
  return h;
}
const mvEarly = (m) => { const s = KC.openingMoney(K.raw, S()).date; return !!s && String(m.date || '') < s; };
function moveRow(m) {
  const from = accGet(m.fromId) || { name: '?', currency: baseCode() }, to = accGet(m.toId) || { name: '?', currency: baseCode() };
  const got = from.currency === to.currency ? num(m.sent) : num(m.received); const rt = moveRate(from.currency, num(m.sent), to.currency, got);
  return '<div class="li"' + (canMove() ? ' data-a="mvEdit" data-id="' + esc(m.id) + '"' : ' style="cursor:default"') + '><div class="av ink">' + ic('swap', 'sm') + '</div><div class="grow" style="min-width:0"><div class="t ellipsis">' + esc(from.name) + ' → ' + esc(to.name) + '</div><div class="tiny muted">' + fmtDate(m.date) + (mvEarly(m) ? ' · <span class="mv-early">before the starting position · not counted</span>' : '') + (rt ? ' · ' + rt.text : '') + (num(m.fee) ? ' · charges ' + money(num(m.fee), from.currency) : '') + (m.note ? ' · ' + esc(m.note) : '') + (m.ref ? ' · ' + esc(m.ref) : '') + '</div></div>' +
    '<div class="right' + (mvEarly(m) ? ' mv-off' : '') + '"><div class="b money">−' + money(num(m.sent), from.currency) + '</div>' + (from.currency !== to.currency ? '<div class="tiny muted money">+' + money(got, to.currency) + '</div>' : '') + '</div></div>';
}
/** the rate a move got, as "1 USD = 620 FCFA" (the home currency, or the bigger number, on the right) */
function moveRate(cf, sent, ct, got) {
  if (cf === ct || !(sent > 0) || !(got > 0)) return null; const base = baseCode();
  if (ct === base || (cf !== base && got / sent >= 1)) { const r = got / sent; return { per: cf, r, text: '1 ' + cf + ' = ' + fmtRate(r) + ' ' + curShortName(ct) }; }
  const r = sent / got; return { per: ct, r, text: '1 ' + ct + ' = ' + fmtRate(r) + ' ' + curShortName(cf) };
}
const curShortName = (c) => (c === baseCode() ? baseSym() : c);
const fmtRate = (r) => (r >= 100 ? fmt(Math.round(r * 100) / 100) : String(Math.round(r * 10000) / 10000));

/* ---------- move money between two of your accounts ---------- */
A.mvNew = (el) => { while (K.sheets && K.sheets.length) closeSheet(); moveForm(null, el && el.dataset ? el.dataset.from : ''); };
A.mvEdit = (el) => moveForm(el.dataset.id);
function moveForm(id, fromId) {
  const m0 = id ? byId('moves', id) : null; const list = accChoices(); const base = baseCode();
  const from0 = (m0 && m0.fromId) || fromId || 'cash'; const fromA = accGet(from0) || list[0];
  const to0 = (m0 && m0.toId) || ((list.find((a) => a.id !== fromA.id && a.currency !== fromA.currency) || list.find((a) => a.id !== fromA.id) || {}).id || '');
  const m = Object.assign({ date: todayStr(), sent: '', received: '', fee: '', ref: '', note: '' }, m0 || {}, { fromId: fromA.id, toId: to0 });
  const sh = openSheet({ title: m0 ? 'Money moved' : 'Move money', body: '<div class="col">' +
    '<div class="grid2 mv-ft">' + field('From' + infoTip('Between your own accounts: sending money to buy abroad, changing francs for dollars, putting the till in the bank. It is not income or a cost; the charges are.'), '<select class="inp" name="fromId">' + accOpts(m.fromId) + '</select>') + field('To', '<select class="inp" name="toId">' + accOpts(m.toId) + '</select>') + '</div>' +
    // one grid that flows: with the same currency on both sides, "Amount that arrived" is hidden and Charges moves up beside the amount
    '<div class="grid2 mv-g"><div>' + field('<span id="mvSentL">Amount sent</span>', inp('sent', m.sent, 'inputmode="decimal" placeholder="0" autocomplete="off"')) + '<div class="mv-bal" id="mvBal"></div></div>' +
      '<div id="mvGotBox">' + field('<span id="mvGotL">Amount that arrived</span>', inp('received', m.received, 'inputmode="decimal" placeholder="0" autocomplete="off"')) + '</div>' +
      '<div class="cap-note mv-note" id="mvNote"></div>' +
      field('<span id="mvFeeL">Charges (optional)</span>', inp('fee', m.fee, 'inputmode="decimal" placeholder="0" autocomplete="off"')) + field('Date', inp('date', m.date, 'type="date"')) +
      field('Reference (optional)', inp('ref', m.ref, 'placeholder="e.g. transfer no." autocomplete="off"')) + field('Note (optional)', inp('note', m.note, 'placeholder="e.g. through Ali, money agent" autocomplete="off"'), 'mv-nf') + '</div></div>',
    foot: (m0 ? '<button class="btn danger" id="mvDel">' + ic('trash', 'sm') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="mvSave">' + ic('check') + 'Save</button>' });
  const upd = () => {
    const v = formVals(sh); const a = accGet(v.fromId), b = accGet(v.toId); if (!a || !b) return; const same = a.currency === b.currency;
    $('#mvSentL', sh).textContent = 'Amount sent (' + curShortName(a.currency) + ')'; $('#mvGotL', sh).textContent = 'Amount that arrived (' + curShortName(b.currency) + ')'; $('#mvFeeL', sh).textContent = 'Charges (' + curShortName(a.currency) + ', optional)';
    $('#mvGotBox', sh).classList.toggle('hide', same); $('.mv-g', sh).classList.toggle('mv-same', same); // one field less: the note takes the whole row
    const sent = num(v.sent), got = same ? sent : num(v.received); const parts = [];
    const ra = accRow(a.id); const bal = $('#mvBal', sh);
    if (ra) { const left = ra.bal + (m0 && m0.fromId === a.id ? num(m0.sent) + num(m0.fee) : 0); const short = sent + num(v.fee) > left + 0.005; bal.className = 'mv-bal' + (short ? ' bad' : ''); bal.innerHTML = 'Balance: ' + money(left, a.currency) + (short ? ' · not enough' : ''); } else bal.innerHTML = '';
    if (!same && sent > 0 && got > 0) {
      const rt = moveRate(a.currency, sent, b.currency, got); const mk = rateNow(rt.per, v.date);
      const home = a.currency === base ? sent : b.currency === base ? got : sent * rateNow(a.currency, v.date);
      const atMarket = a.currency === base ? got * rateNow(b.currency, v.date) : b.currency === base ? sent * rateNow(a.currency, v.date) : 0;
      parts.unshift('<span>Rate you got</span><b>' + esc(rt.text) + '</b>');
      if (atMarket && (a.currency === base || b.currency === base)) { const gap = a.currency === base ? home - atMarket : atMarket - home; parts.push('<span>' + (Math.abs(gap) < 1 ? 'The same as your rate of the day' : 'Your rate of the day is ' + fmtRate(mk) + ': this cost you ' + (gap > 0 ? '<b class="bad-t">' + F(gap) + ' more</b>' : '<b class="f-pos">' + F(-gap) + ' less</b>') + ' than at that rate') + '</span>'); }
    } else if (!same) parts.unshift('<span class="muted">Type both amounts: the rate you got is worked out from them.</span>');
    $('#mvNote', sh).innerHTML = parts.join('');
  };
  sh.addEventListener('input', upd); sh.addEventListener('change', upd); upd();
  if (m0) $('#mvDel', sh).onclick = async () => { if (!(await confirmBox('Delete this move? The money goes back to ' + ((accGet(m0.fromId) || {}).name || 'the account') + (num(m0.fee) ? ' and its charges are removed from the expenses' : '') + '.', 'Delete', true))) return; if (await remove('moves', id)) { if (!serverSide()) await remove('expenses', 'e_mv_' + id); closeSheet(); render(true); toast('Deleted'); } };
  $('#mvSave', sh).onclick = async () => {
    const v = formVals(sh); const a = accGet(v.fromId), b = accGet(v.toId); const now = new Date().toISOString();
    const doc = Object.assign({}, m0 || { at: now }, { id: id || uid('mv_'), date: v.date || todayStr(), fromId: v.fromId, toId: v.toId, sent: Math.round(num(v.sent) * 100) / 100, fee: Math.round(Math.max(0, num(v.fee)) * 100) / 100, ref: String(v.ref || '').trim(), note: String(v.note || '').trim() });
    if (a && b && a.currency !== b.currency) doc.received = Math.round(num(v.received) * 100) / 100; else delete doc.received;
    if (a && b && isFx(a.currency) && isFx(b.currency)) doc.rate = rateNow(a.currency, doc.date); else delete doc.rate;
    const bad = KC.moveCheck(doc, accAll(), KC.openingMoney(K.raw, S()).date); if (bad) return toast(bad, true);
    if (!(await save('moves', doc))) return;
    if (!serverSide()) await moveFeeLocal(doc, a, b);
    closeSheet(); render(true); toast('Saved · ' + a.name + ' → ' + b.name);
  };
}
/** the server keeps a move's charges as an expense; working without one (this phone only), do it here */
const serverSide = () => !!(K.info && K.info.mode === 'saas');
async function moveFeeLocal(m, a, b) {
  const eid = 'e_mv_' + m.id; const fee = num(m.fee);
  if (!(fee > 0)) { if (byId('expenses', eid)) await remove('expenses', eid); return; }
  const fx = isFx(a.currency) ? num(m.rate) || rateNow(a.currency, m.date) : 1;
  const e = { id: eid, date: m.date, category: 'MoMo / bank fees', amount: Math.round(fee * fx), method: KC.methodOfAccount(a), accountId: a.id, description: 'Charges · to ' + b.name, moveId: m.id, stage: 'general', locationId: K.loc || 'main', by: K.me.name || '', byId: K.me.id || '' };
  if (isFx(a.currency)) Object.assign(e, { currency: a.currency, fAmount: fee, fxRate: fx });
  await save('expenses', e);
}

/* ---------- today's rate (and the rates of the past) ---------- */
A.fxQuick = (el) => {
  const c = el.dataset.c || 'USD'; const base = baseCode(); const cur = rateNow(c); const hist = ((S().fxHist || {})[c] || []).filter((e) => e[0] !== '0000-01-01').slice(-8).reverse();
  const peg = ['XAF', 'XOF'].includes(base) && c !== 'EUR';
  const sh = openSheet({ title: 'Rate of ' + (CUR_NAME[c] || c), body: '<div class="col">' +
    '<div class="fx-one-big"><span>1 ' + esc(c) + ' =</span><input class="inp" name="rate" inputmode="decimal" value="' + esc(cur) + '" autocomplete="off"><span>' + esc(baseSym()) + '</span></div>' +
    (peg ? '<details class="fold"><summary>From the euro rate</summary><div class="fold-body"><p class="hint">The ' + esc(baseSym()) + ' is fixed to the euro (1 EUR = 655.957). Type how many ' + esc(c) + ' one euro buys today.</p>' + field('1 EUR = … ' + esc(c), inp('eur', '', 'inputmode="decimal" placeholder="e.g. 1.08" autocomplete="off"')) + '</div></details>' : '') +
    '<p class="tiny muted">From today' + infoTip('Purchases, expenses and payments already recorded keep the rate of their day. Money you hold in ' + esc(c) + ' is valued at this rate.') + '</p>' +
    (hist.length ? '<h3 class="mt">Earlier rates</h3><div class="card list">' + hist.map((e) => '<div class="li" style="cursor:default"><div class="grow">' + fmtDate(e[0]) + '</div><b class="money">' + fmtRate(num(e[1])) + '</b></div>').join('') + '</div>' : '') + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="fxSave">' + ic('check') + 'Save rate</button>' });
  const eur = $('[name=eur]', sh); if (eur) eur.addEventListener('input', () => { const x = num(eur.value); if (x > 0) $('[name=rate]', sh).value = Math.round(655.957 / x * 100) / 100; });
  $('#fxSave', sh).onclick = async () => {
    const r = num($('[name=rate]', sh).value); if (!(r > 0)) return toast('Type the rate', true);
    const rates = Object.assign({}, S().fxRates || {}, { [c]: r }); const patch = { fxRates: rates, fxHist: KC.fxHistWith(S(), { [c]: r }, todayStr()) }; if (c === 'USD') patch.fxRate = r;
    if (await saveSettings(patch)) { closeSheet(); render(true); toast('1 ' + c + ' = ' + fmtRate(r) + ' ' + baseSym()); }
  };
};

/* ---------- an amount in the currency of the account it is paid from ----------
 * Used by expenses and the capital entries: the account decides the currency; in another currency, the rate of the
 * day (it can be changed) gives the value at home, which is what the reports count. */
function fxFields(accId, amount, rate, opts) {
  opts = opts || {}; const a = accGet(accId) || accGet('cash'); const fx = isFx(a.currency);
  return '<div class="grid2 fx-pay">' + field(esc(opts.accLabel || 'Paid from'), '<select class="inp" name="' + (opts.accName || 'accountId') + '" data-fxacc>' + accOpts(a.id) + '</select>') +
    field('<span data-fxlbl>' + esc(opts.label || 'Amount') + ' (' + esc(curShortName(a.currency)) + ')</span>', inp(opts.amtName || 'amount', amount, 'inputmode="decimal" placeholder="0" autocomplete="off"')) + '</div>' +
    '<div class="grid2 fx-rate' + (fx ? '' : ' hide') + '" data-fxbox>' + field('<span data-fxrl>Rate: 1 ' + esc(a.currency) + ' =</span>', '<div class="in-unit"><input class="inp" name="fxRate" inputmode="decimal" value="' + esc(fx ? rate || rateNow(a.currency, opts.date) : '') + '" autocomplete="off"><span>' + esc(baseSym()) + '</span></div>') + '<div class="fx-eq" data-fxeq></div></div>';
}
/** keep the currency label, the rate and "= … FCFA" in step with the chosen account and amount */
function fxWire(root, opts) {
  opts = opts || {}; const accEl = $('[data-fxacc]', root); if (!accEl) return;
  const sync = (changed) => {
    const a = accGet(accEl.value) || accGet('cash'); const fx = isFx(a.currency); const amt = num(($('[name=' + (opts.amtName || 'amount') + ']', root) || {}).value);
    $('[data-fxlbl]', root).textContent = (opts.label || 'Amount') + ' (' + curShortName(a.currency) + ')';
    $('[data-fxbox]', root).classList.toggle('hide', !fx); const r = $('[name=fxRate]', root);
    if (fx) { $('[data-fxrl]', root).textContent = 'Rate: 1 ' + a.currency + ' ='; if (changed || !num(r.value)) r.value = rateNow(a.currency, ($('[name=date]', root) || {}).value || ''); $('[data-fxeq]', root).innerHTML = amt ? '= <b>' + F(Math.round(amt * num(r.value))) + '</b>' : ''; }
    if (opts.onChange) opts.onChange(a);
  };
  accEl.addEventListener('change', () => sync(true)); root.addEventListener('input', (e) => { if (e.target.name === (opts.amtName || 'amount') || e.target.name === 'fxRate') sync(false); }); sync(false);
}
/** read what fxFields shows into a record: amount (home), accountId, method, and for another currency: currency, fAmount, fxRate */
function fxRead(v, opts) {
  opts = opts || {}; const a = accGet(v[opts.accName || 'accountId']) || accGet('cash'); const amt = num(v[opts.amtName || 'amount']);
  const out = { accountId: a.id, method: KC.methodOfAccount(a) };
  if (isFx(a.currency)) { const r = num(v.fxRate) || rateNow(a.currency); Object.assign(out, { currency: a.currency, fAmount: Math.round(amt * 100) / 100, fxRate: r, amount: Math.round(amt * r) }); }
  else Object.assign(out, { currency: '', fAmount: '', fxRate: '', amount: Math.round(amt) });
  return out;
}

/* ---------- Financials → Net worth ---------- */
/** profit (or loss) between two days: the same figure as Profit & Loss */
function plBetween(from, to) {
  const inR = (d) => !!d && d >= from && d <= to;
  const st = withCooked(periodStats(inR), cookedCost(inR));
  const expT = K.raw.expenses.filter((e) => inR(e.date || '')).reduce((a, e) => a + num(e.amount), 0);
  const losses = K.raw.adjustments.filter((a) => !a.cookId && inR(a.date || '') && num(a.qty) < 0).reduce((a, j) => a + adjCost(j), 0);
  const at = KC.assetTotals(K.raw.assets, S(), from, to); const interest = KC.capitalInterest(K.raw, from, to);
  return st.profit - expT - losses - at.depreciation + at.gain - interest + KC.overShort(K.raw, S(), from, to);
}
function finNetWorth() {
  const base = baseCode(); const op = byId('capital', 'opening');
  const what = K.ui.nwWhat || {}; const rates = {}; Object.entries(what).forEach(([c, r]) => { if (num(r) > 0) rates[c] = num(r); });
  const profit = op && op.date ? plBetween(op.date, todayStr()) : null;
  const nw = KC.netWorth(K.raw, S(), K.C, { today: todayStr(), profit, rates });
  const fxCurs = [...new Set(nw.money.map((r) => r.currency).concat(nw.payables.map((p) => p.currency)).filter(isFx))];
  const show = fxCurs.includes(K.ui.nwCur) ? K.ui.nwCur : base; const rt = (c) => num(rates[c]) || rateNow(c);
  const V = (v) => (show === base ? F(v) : money(v / rt(show), show));
  const alt = fxCurs[0];
  const NOTE = 'Goods count at what they cost. Money, customers’ debts and bills count at today’s rate. Owners’ money keeps the rate of the day it was put in.';
  let h = '<div class="nw-top"><div class="nw-hero"><span>Net worth today' + infoTip(NOTE) + '</span><b class="money">' + V(nw.net) + '</b>' +
    '<small>' + (show === base && alt ? '≈ ' + money(nw.net / rt(alt), alt) + ' · ' : show !== base ? '≈ ' + F(nw.net) + ' · ' : '') + 'what you have ' + V(nw.assets) + ' − what you owe ' + V(nw.liabilities) + '</small></div>' +
    (fxCurs.length ? '<div class="nw-side"><div class="fin-seg">' + [base].concat(fxCurs).map((c) => '<button class="' + (show === c ? 'on' : '') + '" data-a="nwCur" data-v="' + c + '">' + esc(curShortName(c)) + '</button>').join('') + '</div>' +
      fxCurs.map((c) => '<label class="nw-what"><span>If 1 ' + esc(c) + ' =</span><input class="inp" inputmode="decimal" data-i="nwWhat" data-c="' + c + '" value="' + esc(what[c] || '') + '" placeholder="' + fmtRate(rateNow(c)) + '"><span>' + esc(baseSym()) + '</span></label>').join('') +
      (Object.keys(rates).length ? '<a href="#" data-a="nwWhatReset" class="tiny">Back to today\'s rate</a>' : '<span class="tiny muted">Try another rate to see what it would change.</span>') + '</div>' : '') + '</div>';
  // the totals at a glance (money by kind, at today's rate)
  const W = nw.where; const kindT = (k) => W.rows.reduce((a, r) => a + Object.entries(r[k]).reduce((t, [c, v]) => t + v * rt(c), 0), 0);
  const tiles = [['Goods', nw.stock + nw.transit], ['Cash', kindT('cash')], ['Mobile money', kindT('mobile')], ['Bank', kindT('bank')], ['Equipment', nw.equipment], ['Owed to you', nw.receivables], ['You owe', -nw.liabilities]].filter((t, i) => i < 4 || Math.round(t[1]));
  h += '<div class="nw-tiles">' + tiles.map(([l, v]) => '<div><span>' + l + '</span><b class="money' + (v < -0.5 ? ' f-neg' : '') + '">' + V(v) + '</b></div>').join('') + '</div>';
  // what is where: each country, its places, and the company's own money there
  const cell = (o) => { const e = Object.entries(o).filter(([, v]) => Math.abs(v) > 0.005).sort(([c]) => (c === base ? -1 : 1)); return e.length ? e.map(([c, v]) => (c === base && show === base ? fmt(v) : money(v, c))).join(' + ') : '–'; };
  const num0 = (v) => (Math.abs(v) < 0.5 ? '–' : show === base ? fmt(v) : money(v / rt(show), show));
  const tr = (r, cls) => '<tr class="' + cls + '"><td class="nw-pn">' + esc(r.kind === 'company' ? 'Head Office' : r.kind === 'abroad' ? 'Bought, not shipped yet' : r.name) + (r.kind === 'place' && r.manager ? '<small>' + esc(r.manager) + '</small>' : '') + '</td><td class="r" data-l="Goods">' + num0(r.goods) + '</td><td class="r" data-l="Cash">' + cell(r.cash) + '</td><td class="r" data-l="Mobile money">' + cell(r.mobile) + '</td><td class="r" data-l="Bank">' + cell(r.bank) + '</td><td class="r b" data-l="Total">' + num0(r.total) + '</td></tr>';
  const mgr = {}; W.places.forEach((p) => (mgr[p.id] = p.manager || '')); W.rows.forEach((r) => { if (r.kind === 'place') r.manager = mgr[r.key]; });
  const many = W.groups.length > 1 || W.groups.some((g) => g.rows.length > 1) || W.onTheWay > 0.5;
  if (!onePlace() && (many || W.groups.some((g) => g.goods > 0.5))) { // one place: nothing to split
    const unit = curShortName(show);
    h += '<div class="card pad mb">' + tipHead('What is where', 'Goods at cost. Money in its own currency; a number with no currency is in ' + esc(baseSym()) + '. Totals at today’s rate.') +
      '<div class="nw-where-wrap"><table class="nw-where"><thead><tr><th></th><th class="r">Goods (' + esc(unit) + ')</th><th class="r">Cash</th><th class="r">Mobile money</th><th class="r">Bank</th><th class="r">Total (' + esc(unit) + ')</th></tr></thead><tbody>' +
      W.groups.map((g) => { const sum = { goods: g.goods, cash: {}, mobile: {}, bank: {}, total: g.total, name: countryName(g.country) || 'Other', kind: 'country' }; g.rows.forEach((r) => ['cash', 'mobile', 'bank'].forEach((k) => Object.entries(r[k]).forEach(([c, v]) => (sum[k][c] = (sum[k][c] || 0) + v))));
        return (W.groups.length > 1 ? tr(sum, 'nw-c') : '') + g.rows.map((r) => tr(r, 'nw-r')).join(''); }).join('') +
      (W.onTheWay > 0.5 ? tr({ name: 'On the way', kind: 'way', goods: W.onTheWay, cash: {}, mobile: {}, bank: {}, total: W.onTheWay }, 'nw-c') : '') + '</tbody></table></div></div>';
  }
  // why it changed
  if (nw.start !== null && op) {
    const steps = [['Starting position', nw.start, 'starting date ' + fmtDate(op.date), 'base'], ['Profit', nw.profit, 'sales − costs − expenses since then', 'pl'], ['Exchange rates', nw.exchange.total, fxCurs.length ? 'money and bills in other currencies' : 'none: everything is in ' + baseSym(), 'fx'], ['Owners in or out', nw.owners, 'money put in − money taken out', 'own']].filter((x, i) => i < 2 || Math.round(x[1]));
    if (Math.abs(nw.other) >= 1) steps.push(['Other changes', nw.other, 'records from before the start, stock counted, tips held…', 'oth']);
    const big = Math.max(1, ...steps.map((x) => Math.abs(x[1])), Math.abs(nw.net));
    h += '<div class="card pad mb"><div class="row between mb">' + tipHead('Why it changed', 'Profit is sales minus the cost of the goods, expenses and losses. Exchange rates: what the rate did to the money you hold and owe in other currencies. It is not part of the profit.') + '<span class="tiny muted">changes since ' + fmtDate(op.date) + '</span></div><div class="nw-bars">' +
      steps.map(([l, v, sb, k], i) => '<div class="nw-b nw-' + k + '"><div class="nw-bl"><span>' + (i ? (v < 0 ? '− ' : '+ ') : '') + esc(l) + '</span><small>' + esc(sb) + '</small></div><div class="nw-bt"><i class="' + (i && v < 0 ? 'neg' : '') + '" style="width:' + Math.max(1, Math.round(Math.abs(v) / big * 100)) + '%"></i></div><b class="money' + (i && v < 0 ? ' f-neg' : '') + '">' + V(Math.abs(v)) + '</b></div>').join('') +
      '<div class="nw-b nw-now"><div class="nw-bl"><span>= Now</span></div><div class="nw-bt"><i style="width:' + Math.max(1, Math.round(Math.abs(nw.net) / big * 100)) + '%"></i></div><b class="money">' + V(nw.net) + '</b></div></div></div>';
  } // no starting position yet: the Financials page already asks for it at the top
  // what you have and what you owe: a small balance sheet, grouped, with the totals and how they make the net worth
  const row = (l, sub, own, home, warn) => '<div class="bs-l' + (home < -0.5 ? ' neg' : '') + '"><div class="bs-n"><span>' + l + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + (warn ? '<em>' + warn + '</em>' : '') + '</div>' +
    (own ? '<span class="bs-own money">' + own + '</span>' : '') + '<b class="money">' + V(home) + '</b></div>';
  const grp = (t, total, rows) => rows.length ? '<div class="bs-g"><div class="bs-gh"><span>' + t + '</span><b class="money">' + V(total) + '</b></div>' + rows.join('') + '</div>' : '';
  const moneyT = nw.money.reduce((a, r) => a + r.value, 0), goodsT = nw.stock + nw.transit, otherT = nw.receivables + nw.equipment;
  const have = grp('Money', moneyT, nw.money.map((r) => row(esc(r.name), accSub(r) === r.name ? '' : esc(accSub(r)), isFx(r.currency) || show !== base ? money(r.bal, r.currency) : '', r.value, r.value < -0.5 ? 'Below zero: more went out than came in. Check its starting balance.' : ''))) +
    grp('Goods', goodsT, [nw.stock ? row('Stock', 'at what it cost', '', nw.stock) : '', nw.transit ? row('Goods on the way', 'bought, not arrived yet', '', nw.transit) : ''].filter(Boolean)) +
    grp('Other things you own', otherT, [nw.receivables ? row('Customers owe you', '', '', nw.receivables) : '', nw.equipment ? row('Equipment', 'value after wear', '', nw.equipment) : ''].filter(Boolean));
  const owe = grp('Suppliers', nw.payables.reduce((a, p) => a + p.value, 0), nw.payables.map((p) => row(isFx(p.currency) ? 'Bills in ' + esc(p.currency) : 'Bills', p.n + ' bill' + (p.n === 1 ? '' : 's'), isFx(p.currency) ? money(p.owed, p.currency) : '', p.value))) +
    grp('Loans', nw.loans, nw.loans ? [row('Loans', 'still to repay', '', nw.loans)] : []) +
    grp('Customers', num(nw.advances), num(nw.advances) ? [row('Advances from customers', 'money left before buying', '', nw.advances)] : []);
  // the mix of what you have, as one bar (only the parts above zero)
  const mix = [['Money', moneyT, 'm'], ['Goods', goodsT, 'g'], ['Owed to you & equipment', otherT, 'o']].filter((x) => x[1] > 0.5); const mixT = mix.reduce((a, x) => a + x[1], 0);
  const bar = mix.length > 1 ? '<div class="bs-bar">' + mix.map(([, v, k]) => '<i class="bs-' + k + '" style="width:' + (v / mixT * 100).toFixed(1) + '%"></i>').join('') + '</div><div class="bs-key">' + mix.map(([l, v, k]) => '<span><i class="bs-' + k + '"></i>' + l + ' ' + Math.round(v / mixT * 100) + '%</span>').join('') + '</div>' : '';
  const cash = Object.entries(nw.cash);
  const spend = cash.length ? '<div class="bs-cash"><div class="bs-ch">Cash you can spend' + infoTip('Your money in every till, wallet and bank, in each currency. Goods, equipment and what customers owe you are not cash yet.') + '</div>' +
    cash.map(([c, v]) => '<div class="bs-cv' + (v < -0.5 ? ' neg' : '') + '"><b class="money">' + money(v, c) + '</b><small>' + (c === base ? 'for costs at home' : 'for buying and costs where ' + esc(c) + ' is used') + '</small></div>').join('') +
    (cash.some(([, v]) => v < -0.5) ? '<p class="bs-warn">' + ic('alert', 'sm') + '<span>Below zero means more money was recorded going out than coming in. Set or check the starting capital, so each account starts from what it really held.</span></p>' : '') + '</div>' : '';
  h += '<section class="card mb bs">' + '<header class="bs-top"><h3>What you have and what you owe</h3></header><div class="bs-cols">' +
    '<div class="bs-side"><div class="bs-h"><span>What you have</span><b class="money">' + V(nw.assets) + '</b></div>' + bar + (have || '<div class="bs-none">Nothing yet.</div>') + '</div>' +
    '<div class="bs-side"><div class="bs-h"><span>What you owe</span><b class="money">' + V(nw.liabilities) + '</b></div>' + (owe || '<div class="bs-none ok">' + ic('check', 'sm') + 'You owe nothing: no bills to pay and no loans.</div>') + spend + '</div></div>' +
    '<footer class="bs-eq"><div><small>What you have</small><b class="money">' + V(nw.assets) + '</b></div><i>−</i><div><small>What you owe</small><b class="money">' + V(nw.liabilities) + '</b></div><i>=</i><div class="bs-net' + (nw.net < -0.5 ? ' neg' : '') + '"><small>Net worth</small><b class="money">' + V(nw.net) + '</b></div></footer></section>';
  // folded below: the exchange rates and the running costs abroad, when there are any
  let more = '';
  if (fxCurs.length) {
    const ex = nw.exchange; const rows = [['Money held in other currencies', ex.money], ['Bills owed in other currencies', ex.bills], ['Loans in other currencies', ex.loans], ['Paid at another rate than the bill', ex.realized]].filter((x) => Math.round(x[1]));
    more += '<details><summary>Exchange rates <b class="money ' + (ex.total < 0 ? 'f-neg' : 'f-pos') + '">' + (ex.total < 0 ? '−' : '+') + V(Math.abs(ex.total)) + '</b></summary><div class="mt">' +
      (rows.length ? rows.map(([l, v]) => '<div class="row between cl"><span>' + l + '</span><span class="money ' + (v < 0 ? 'f-neg' : 'f-pos') + '">' + (v < 0 ? '−' : '+') + V(Math.abs(v)) + '</span></div>').join('') : '<div class="hint">No change from the rate yet.</div>') +
      '<p class="tiny muted mt">Not part of the profit: your stock keeps the rate of the day it was bought. Today: ' + fxCurs.map((c) => '1 ' + c + ' = ' + fmtRate(rt(c)) + ' ' + baseSym()).join(' · ') + '.</p></div></details>';
  }
  const m = monthStr(); const L = KC.cashLedger(K.raw, S()).filter((x) => x.src === 'expenses' && x.date.slice(0, 7) === m);
  if (L.length) {
    const by = {}; L.forEach((x) => { const a = accGet(x.accId) || {}; const k = (a.country || '') + '|' + x.cur; (by[k] = by[k] || { country: a.country || '', cur: x.cur, own: 0, home: 0 }); by[k].own += x.camt; by[k].home += x.amount; });
    more += '<details><summary>Running costs this month, by country</summary><div class="mt">' + Object.values(by).map((g) => '<div class="row between cl"><span>' + esc(countryName(g.country) || 'Other') + '</span><span class="money">' + ownAndHome(g.own, g.cur, g.home) + '</span></div>').join('') + '</div></details>';
  }
  if (more) h += '<div class="card pad mb nw-more">' + more + '</div>';
  return h;
}
A.nwCur = (el) => { K.ui.nwCur = el.dataset.v; render(true); };
A.nwWhatReset = (el, e) => { if (e) e.preventDefault(); K.ui.nwWhat = {}; render(true); };
I.nwWhat = (el) => { K.ui.nwWhat = Object.assign({}, K.ui.nwWhat || {}, { [el.dataset.c]: el.value }); clearTimeout(I._nww); I._nww = setTimeout(() => { const c = el.dataset.c, pos = el.selectionStart; render(true); const n = $('[data-i=nwWhat][data-c="' + c + '"]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* */ } } }, 350); };
