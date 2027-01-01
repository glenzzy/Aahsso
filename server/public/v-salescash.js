/* Aahsso — Financials › Sales and cash: the owner's one-page summary.
   One table: the day, its week, month and year so far, side by side. Income, expenses, then every kind of account
   (brought forward, in less expenses, withdrawn, total), the grand total, what was sold and what is still owed.
   The money comes from KC.salesCash (same rules as the Daily report); profit from finPeriod (same as Summary). */

const SC_SALES = { cash: 'Cash sales', mtn: 'MTN MoMo sales', om: 'Orange Money sales', mobile: 'Mobile money sales', bank: 'Bank sales', riders: 'Sales paid to riders' };
const SC_NAME = { cash: 'Cash', mtn: 'MTN MoMo', om: 'Orange Money', mobile: 'Mobile money', bank: 'Bank', riders: 'Cash with riders' };
const SC_TOTAL = { cash: 'Total cash', mtn: 'Total MTN MoMo', om: 'Total Orange Money', mobile: 'Total mobile money', bank: 'Total bank', riders: 'Total with riders' };
const SC_COLS = [['Day', 'Day'], ['Week to date', 'Week'], ['Month to date', 'Month'], ['Year to date', 'Year']];
const scSome = (v) => v.some((x) => Math.round(x));
const scMany = () => !!K.raw._full && can('allLocations');
/** people who see every place start with all of them together; "this place" shows the one picked at the top */
const scWhole = () => scMany() && K.ui.scPlace !== 'here';
const scDay = (d) => tr(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay()]);

function scData() {
  const P = K.raw, whole = scWhole(); const loc = whole ? '' : P._place || ''; if (whole) K.raw = P._full;
  try {
    const R = K.raw, c = KC.salesCash(R, S(), { day: K.ui.scDate || '', today: todayStr() }); const day = c.day, T = c.totals; const cost = seeCost();
    const list = can('salesAll') ? R.sales : R.sales.filter((s) => s.createdById === K.me.id); const per = c.cols.map((x) => finPeriod(x.from, x.to, false, list));
    const credit = c.cols.map((x) => list.filter((s) => !s.opening && s.status !== 'cancelled' && saleDate(s) >= x.from && saleDate(s) <= x.to).reduce((a, s) => a + Math.max(0, KC.saleTotals(s).due - (s.payments || []).filter((p) => String(p.date || '').slice(0, 10) <= day).reduce((t, p) => t + num(p.amount), 0)), 0));
    const rows = []; const sec = (l, note) => rows.push({ sec: 1, l: tr(l), note: note || '' });
    const row = (l, v, o) => rows.push(Object.assign({ l: tr(l), v }, o)); const some = (l, v, o) => { if (scSome(v)) row(l, v, o); };
    const neg = (v) => v.map((x) => -x); const same = (x) => c.cols.map(() => x);
    const kids = (xs) => xs.filter((x) => scSome(x.v)).map((x) => ({ l: tr(x.label), v: x.v }));
    const cur = (g) => g.key.slice(0, 4) === 'cur:'; const nm = (g) => (cur(g) ? tr('Money held in') + ' ' + g.cur : tr(SC_NAME[g.key]));
    sec('Income');
    c.groups.forEach((g) => { if (scSome(g.sales) || SC_MAIN.includes(g.key)) row(cur(g) ? tr('Sales in') + ' ' + g.cur : SC_SALES[g.key], g.sales); });
    row('Total sales', T.sales, { b: 1 }); row('Debt collected', T.debt); row('Advances', T.advance); some('Tips (for staff)', T.tips); row('Total income', T.income, { b: 1 });
    sec('Expenses'); row('Expenses paid', T.expenses, { k: 'exp', kids: kids(c.expenses) }); row('Balance (income less expenses)', T.balance, { b: 1 });
    c.groups.forEach((g) => {
      sec(nm(g), cur(g) ? tr('valued in') + ' ' + baseSym() : ''); row('Brought forward (B/F)', g.bf);
      row('In less expenses', g.net, { k: 'net-' + g.key, kids: kids([{ label: 'Income', v: g.received }, { label: 'Other money in', v: g.other }, { label: 'Expenses paid', v: neg(g.spent) }]) });
      some('Moved between accounts', g.moved); (g.key === 'cash' || g.key === 'mtn' ? row : some)('Withdrawal', neg(g.drawn)); some('Change in exchange rate', g.fx);
      row(cur(g) ? tr('Total') + ' ' + g.cur : SC_TOTAL[g.key], g.total, { b: 1, k: 'acc-' + g.key, kids: g.accounts.length > 1 || cur(g) ? g.accounts.map((a) => ({ l: a.name + (cur(g) ? ' (' + money(a.bal, a.cur) + ')' : ''), v: same(a.value), own: 1 })) : [] });
    });
    sec('All accounts'); row('Brought forward (B/F)', T.bf); row('Balance (income less expenses)', T.balance); some('Other money in', T.other, { k: 'other', kids: kids(c.others) });
    some('Moved to or from other places', T.moved); row('Withdrawals', neg(T.drawn)); some('Change in exchange rate', T.fx); row('Grand total (all accounts)', T.total, { b: 1, grand: 1 });
    sec(cost ? 'Sales and profit' : 'Sales made'); row('Number of sales', per.map((p) => p.st.n)); row('Value sold', per.map((p) => p.st.revenue)); row('Not paid yet', credit);
    if (cost) { row('Gross profit', per.map((p) => p.st.profit)); row('Net profit', per.map((p) => p.net), { b: 1 }); }
    sec('Still to collect and to pay', tr('at the end of the day')); row('Customers owe us', same(KC.owedAt(R, day, ''))); some('Advances we hold', same(KC.advances(R, { to: day }).held)); row('We owe suppliers', same(KC.owedSuppliersAt(R, S(), day)));
    if (can('capital')) some('Loans still owed', same(KC.loansOwedAt(R, day)));
    if (cost && day === todayStr()) some('Stock value (cost)', same(loc ? num((KC.branchStock(P._full || P, K.C).locs[loc] || {}).cost) : Object.values(K.C.prodX || {}).reduce((a, x) => a + num(x.stockValue), 0)));
    return { c, rows, place: whole ? tr('All places') : P._place ? locName(P._place) : '' };
  } finally { K.raw = P; }
}
const SC_MAIN = ['cash', 'mtn', 'om'];

/** the table, on screen and on paper; open(k) says which rows show what they are made of */
function scTable(x, open, paper) {
  const n = (v) => { const r = Math.round(v); return '<td class="money' + (r < 0 ? ' f-neg' : r ? '' : ' sc-0') + '">' + fmt(r) + '</td>'; };
  const info = (l, f) => '<tr class="sc-info"><th scope="row">' + tr(l) + '</th>' + x.c.cols.map((c) => '<td>' + f(c) + '</td>').join('') + '</tr>';
  return '<table class="sc-t"><thead><tr><th scope="col">' + tr('Period') + '</th>' + SC_COLS.map(([l, s]) => '<th scope="col"><span class="sc-l">' + tr(l) + '</span><span class="sc-s">' + tr(s) + '</span></th>').join('') + '</tr></thead><tbody>' +
    info('From', (c) => fmtDate(c.from)) + info('To', (c) => fmtDate(c.to)) + info('Days recorded', (c) => fmt(c.days)) +
    x.rows.map((r) => {
      if (r.sec) return '<tr class="sc-band"><th colspan="5" scope="colgroup"><span>' + esc(r.l) + (r.note ? ' <small>' + esc(r.note) + '</small>' : '') + '</span></th></tr>';
      const more = r.k && r.kids && r.kids.length; const on = more && open(r.k);
      return '<tr class="' + (r.b ? 'sc-b' : '') + (r.grand ? ' sc-grand' : '') + '"><th scope="row">' + (more && !paper ? '<button type="button" class="sc-more' + (on ? ' on' : '') + '" data-a="scMore" data-k="' + esc(r.k) + '" aria-expanded="' + !!on + '">' + esc(r.l) + ic('chev', 'sm') + '</button>' : esc(r.l)) + '</th>' + r.v.map(n).join('') + '</tr>' +
        (on ? r.kids.map((q) => '<tr class="sc-kid"><th scope="row"' + (q.own ? ' translate="no"' : '') + '>' + esc(q.l) + '</th>' + q.v.map(n).join('') + '</tr>').join('') : '');
    }).join('') + '</tbody></table>';
}
const scOpen = (k) => !!(K.ui.scAll || (K.ui.scOpen || {})[k]);
const scTitle = () => tr('Sales and cash summary');
function finSalesCash() {
  const x = K._sc = scData(); const day = x.c.day;
  return '<section class="card sc">' +
    '<div class="sc-top"><div class="sc-h"><h2>' + scTitle() + '</h2>' + (scMany() ? '<div class="fin-seg" role="group" aria-label="' + esc(tr('Place')) + '"><button data-a="scPlace" data-v="all" class="' + (scWhole() ? 'on' : '') + '">' + tr('All places') + '</button><button data-a="scPlace" data-v="here" class="' + (scWhole() ? '' : 'on') + '">' + esc(locName(K.raw._place)) + '</button></div>' : '') + '</div>' +
    '<div class="sc-pick"><label for="scDate">' + tr('Date to view') + '</label><input id="scDate" type="date" class="inp" data-c="scDate" value="' + esc(K.ui.scDate || '') + '" max="' + todayStr() + '"' + (x.c.since ? ' min="' + x.c.since + '"' : '') + '><span class="hint">' + tr('Choose any date, or leave blank for the latest day recorded.') + '</span>' +
    '<span class="sc-sl">' + tr('Showing') + '</span><div class="sc-show"><button class="icon-btn" data-a="scStep" data-d="-1" aria-label="' + esc(tr('Previous day')) + '"' + (x.c.since && day <= x.c.since ? ' disabled' : '') + '>' + ic('chev', 'sm rot180') + '</button><b><span>' + scDay(day) + '</span> <span>' + fmtDate(day) + '</span></b><button class="icon-btn" data-a="scStep" data-d="1" aria-label="' + esc(tr('Next day')) + '"' + (day >= todayStr() ? ' disabled' : '') + '>' + ic('chev', 'sm') + '</button></div></div>' +
    '<div class="sc-acts"><button class="btn sm" data-a="scAll" aria-pressed="' + !!K.ui.scAll + '">' + tr(K.ui.scAll ? 'Hide details' : 'Show details') + '</button><span class="grow"></span>' + (can('export') ? '<button class="btn sm" data-a="scXlsx">' + ic('dl', 'sm') + 'Excel</button>' : '') + '<button class="btn sm" data-a="scCopy" aria-label="' + esc(tr('Copy for WhatsApp')) + '">' + ic('copy', 'sm') + '<span class="sc-l">' + tr('Copy for WhatsApp') + '</span><span class="sc-s">WhatsApp</span></button><button class="btn sm" data-a="scPrint">' + ic('print', 'sm') + tr('Print') + '</button></div></div>' +
    '<div class="sc-wrap">' + scTable(x, scOpen) + '</div>' +
    '<div class="hint sc-foot"><span>' + tr('Amounts in') + ' ' + esc(baseSym()) + '.</span> <span>' + tr('Weeks start on Monday.') + '</span>' + (x.c.since ? ' <span>' + tr('Counted since your starting capital:') + '</span> <span>' + fmtDate(x.c.since) + '</span>' : '') + '</div></section>';
}
CH.scDate = (el) => { K.ui.scDate = el.value; render(true); };
A.scStep = (el) => { const d = KC.addDays(K._sc.c.day, num(el.dataset.d)); K.ui.scDate = d > todayStr() ? todayStr() : d; render(true); };
A.scPlace = (el) => { K.ui.scPlace = el.dataset.v; render(true); };
A.scMore = (el) => { const k = el.dataset.k; if (K.ui.scAll) { K.ui.scAll = false; K.ui.scOpen = {}; K._sc.rows.forEach((r) => { if (r.k) K.ui.scOpen[r.k] = true; }); } const o = (K.ui.scOpen = K.ui.scOpen || {}); o[k] = !o[k]; render(true); };
A.scAll = () => { K.ui.scAll = !K.ui.scAll; K.ui.scOpen = {}; render(true); };
/** every row with what it is made of */
function scRows(x) {
  const h = [tr('Period')].concat(SC_COLS.map((c) => tr(c[0]))); const line = (l, v) => Object.fromEntries(h.map((k, i) => [k, i ? (v ? v[i - 1] : '') : l])); const r0 = (v) => v.map((n) => Math.round(n));
  const out = [line(tr('From'), x.c.cols.map((c) => c.from)), line(tr('To'), x.c.cols.map((c) => c.to)), line(tr('Days recorded'), x.c.cols.map((c) => c.days))];
  x.rows.forEach((r) => { if (r.sec) { out.push(line(r.l.toUpperCase() + (r.note ? ' (' + r.note + ')' : ''))); return; } out.push(line(r.l, r0(r.v))); (r.kids || []).forEach((q) => out.push(line('   ' + q.l, r0(q.v)))); });
  return out;
}
A.scXlsx = () => xlsxDownload('Sales-and-cash-' + K._sc.c.day + '.xlsx', { 'Sales and cash': scRows(K._sc) });
function scText(x) {
  const c = x.c, T = c.totals; const t = ['*' + scTitle() + '*', [x.place || S().businessName || '', scDay(c.day) + ' ' + fmtDate(c.day)].filter(Boolean).join(' · ')]; let cut = false;
  x.rows.forEach((r) => { if (cut) return; if (r.sec) { t.push('', r.l.toUpperCase()); return; } if (!r.b && !Math.round(r.v[0])) return; const s = r.l + ': ' + F(Math.round(r.v[0])); t.push(r.b ? '*' + s + '*' : s); if (r.grand) cut = true; });
  c.cols.slice(1).forEach((k, i) => t.push('', '*' + tr(SC_COLS[i + 1][0]) + '* (' + fmtDate(k.from) + ')', tr('Total income') + ': ' + F(T.income[i + 1]), tr('Expenses paid') + ': ' + F(T.expenses[i + 1]), tr('Balance') + ': ' + F(T.balance[i + 1])));
  return t.join('\n');
}
A.scCopy = () => copyText(scText(K._sc));
A.scPrint = () => {
  const x = K._sc; let area = document.getElementById('printArea'); if (!area) { area = document.createElement('div'); area.id = 'printArea'; document.body.appendChild(area); }
  area.className = 'sc-print'; area.innerHTML = '<h2>' + scTitle() + '</h2><p>' + esc([S().businessName, x.place].filter(Boolean).join(' · ')) + '</p><p><b>' + scDay(x.c.day) + ' ' + fmtDate(x.c.day) + '</b> · ' + tr('Amounts in') + ' ' + esc(baseSym()) + '</p>' + scTable(x, scOpen, true);
  let pg = document.getElementById('printPage'); if (!pg) { pg = document.createElement('style'); pg.id = 'printPage'; document.head.appendChild(pg); } pg.textContent = '@page{size:A4 portrait;margin:10mm}';
  document.body.classList.add('printing'); const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); }; window.addEventListener('afterprint', done); setTimeout(done, 60000); setTimeout(() => window.print(), 50);
};
/** Home: straight to this page, for the people who see the reports */
const scHomeLink = () => (navOk('finance') && can('reports') ? '<button type="button" class="sc-link" data-a="scGo">' + ic('wallet', 'sm') + '<span><b>' + scTitle() + '</b><small>' + tr('Day, week, month and year, with every account') + '</small></span>' + ic('chev', 'sm') + '</button>' : '');
A.scGo = () => { K.ui.finTab = 'glance'; closeSheet(); go('finance'); };
