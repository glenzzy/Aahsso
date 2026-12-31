/* Aahsso — Financials: one page for the money of the whole business (every module).
   Summary · Transactions (the cash ledger) · Cash Flow (periods as columns) · Profit & Loss · Capital Structure.
   Everything reads KC.cashLedger (sales, supplier bills, expenses incl. salaries, claims, equipment, capital & loans),
   so the tabs always agree; the starting capital gives the opening cash. */

const FIN_TABS = [['summary', 'Summary', 'reports'], ['networth', 'Net worth', 'reports'], ['daycash', 'Daily report', 'reports'], ['transactions', 'Transactions', 'reports'], ['cashflow', 'Cash Flow', 'reports'], ['pl', 'Profit & Loss', 'reports'], ['accounts', 'Accounts', 'reports'], ['branches', 'Branches', 'reports'], ['capital', 'Capital Structure', 'capital']];
const finTabs = () => FIN_TABS.filter((t) => (t[0] === 'branches' ? hoOn() && (can('reports') || can('capital') || can('handover')) : t[0] === 'networth' ? can('reports') && seeCost() : t[0] === 'accounts' ? can('reports') || can('capital') || can('handover') : can(t[2])));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const finLedger = () => KC.cashLedger(K.raw, S());
const sgn = (v, cls) => { const r = Math.round(v); if (!r) return '<span class="fz">–</span>'; return '<span' + (cls ? ' class="' + (r < 0 ? 'f-neg' : 'f-pos') + '"' : '') + '>' + (r < 0 ? '−' : '') + fmt(Math.abs(r)) + '</span>'; };

VIEWS.finance = {
  render() {
    const tabs = finTabs(); if (!tabs.length) return '<div class="card pad">You do not have access to the financials.</div>';
    let tab = K.ui.finTab; if (!tabs.some((t) => t[0] === tab)) tab = tabs[0][0];
    const op = byId('capital', 'opening');
    let html = '<div class="cap-head"><div><h2>Financials</h2><div class="hint">' + (allLocs().length > 1 ? tr('Income, expenses, cash flow and capital at') + ' <b>' + esc(locName(K.loc)) + '</b>' : 'Income, expenses, cash flow and capital — for the whole business') + '</div></div><div class="row">' +
      '<button class="btn tour-btn" data-a="finGuide"><span class="tour-q" aria-hidden="true">?</span>How it works</button>' +
      (can('capital') && tab === 'capital' ? '<button class="btn" data-a="capFunder">' + ic('users', 'sm') + 'Add provider</button><button class="btn pri" data-a="capNew">' + ic('plus', 'sm') + 'Record entry</button>' : '') + '</div></div>';
    if (!op && can('capital') && tab !== 'capital' && !(typeof nextStep === 'function' && nextStep())) html += '<div class="cap-cta"><div class="cap-cta-i">' + ic('wallet') + '</div><div class="grow"><b>Set your starting position</b><div class="tiny muted">The money you had in each account — cash, bank, mobile money, at home or abroad, in any currency — when you started with Aahsso. The cash flow and your net worth start from it.</div></div><button class="btn pri" data-a="capOpening">Set up</button></div>';
    html += '<div class="cap-tabs fin-tabs mb">' + tabs.map(([k, l]) => '<button class="' + (tab === k ? 'on' : '') + '" data-a="finTab" data-v="' + k + '">' + l + '</button>').join('') + '</div>';
    if (tab === 'summary') html += finSummary();
    else if (tab === 'networth') html += finNetWorth();
    else if (tab === 'accounts') html += finAccounts();
    else if (tab === 'branches') html += finBranches();
    else if (tab === 'daycash') html += finDayCash();
    else if (tab === 'transactions') html += finTransactions();
    else if (tab === 'cashflow') html += finCashFlow();
    else if (tab === 'pl') html += repMonthly();
    else html += (op ? '<div class="cap-start">' + ic('check', 'sm') + '<span>Starting capital set on <b>' + fmtDate(op.date) + '</b></span><button class="btn sm ghost" data-a="capOpening">Edit</button></div>' : '') + capitalPage(true);
    return html;
  },
};
VIEWS.finance.after = () => { if (typeof finGuideOnce === 'function') finGuideOnce(); const s = $('#cfScroll'); if (s && K._cfKey !== s.dataset.key) { K._cfKey = s.dataset.key; finScroll(); } };
A.finTab = (el) => { K.ui.finTab = el.dataset.v; render(true); setTimeout(finScroll, 30); };

/* ---------- a period: month / year / all, with ‹ › ---------- */
function finRange(mode, ref) {
  const d = ref || todayStr(); const y = +d.slice(0, 4), m = +d.slice(5, 7);
  if (mode === 'year') return { from: y + '-01-01', to: y + '-12-31', label: String(y) };
  if (mode === 'all') return { from: '0000-01-01', to: '9999-12-31', label: 'All time' };
  const last = new Date(y, m, 0).getDate(); return { from: d.slice(0, 7) + '-01', to: d.slice(0, 7) + '-' + pad2(last), label: MONTHS[m - 1] + ' ' + y };
}
const shiftRef = (ref, mode, k) => { const d = new Date(+ref.slice(0, 4), +ref.slice(5, 7) - 1, 1); if (mode === 'year') d.setFullYear(d.getFullYear() + k); else d.setMonth(d.getMonth() + k); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-01'; };
function periodBar(key, modes) {
  const mode = K.ui[key + 'Mode'] || modes[0][0]; const ref = K.ui[key + 'Ref'] || todayStr(); const r = finRange(mode, ref);
  return '<div class="fin-bar"><div class="fin-seg">' + modes.map(([k, l]) => '<button class="' + (mode === k ? 'on' : '') + '" data-a="finMode" data-k="' + key + '" data-v="' + k + '">' + l + '</button>').join('') + '</div>' +
    (mode === 'all' ? '' : '<div class="fin-step"><button class="icon-btn" data-a="finStep" data-k="' + key + '" data-d="-1" aria-label="Previous">' + ic('chev', 'sm rot180') + '</button><b>' + r.label + '</b><button class="icon-btn" data-a="finStep" data-k="' + key + '" data-d="1" aria-label="Next">' + ic('chev', 'sm') + '</button></div>') + '</div>';
}
A.finMode = (el) => { K.ui[el.dataset.k + 'Mode'] = el.dataset.v; render(true); setTimeout(finScroll, 30); };
A.finStep = (el) => { const k = el.dataset.k; const mode = K.ui[k + 'Mode'] || (k === 'cf' ? 'month' : 'month'); const stepMode = k === 'cf' ? (mode === 'day' ? 'month' : 'year') : mode; K.ui[k + 'Ref'] = shiftRef(K.ui[k + 'Ref'] || todayStr(), stepMode, num(el.dataset.d) * (k === 'cf' && mode === 'year' ? 5 : 1)); render(true); setTimeout(finScroll, 30); };

/* ================= Summary ================= */
function finSummary() {
  const mode = K.ui.sumMode || 'month'; const r = finRange(mode, K.ui.sumRef);
  const inR = (d) => d >= r.from && d <= r.to;
  const st = withCooked(periodStats((d) => !!d && inR(d)), cookedCost((d) => !!d && inR(d))); const L = finLedger(); const live = L.filter((x) => inR(x.date));
  const exps = K.raw.expenses.filter((e) => inR(e.date || '')); const expT = exps.reduce((a, e) => a + num(e.amount), 0);
  const losses = K.raw.adjustments.filter((a) => !a.cookId && inR(a.date || '') && num(a.qty) < 0).reduce((a, j) => a + adjCost(j), 0); // pots cooked: in the cost of goods
  const at = mode === 'all' ? { depreciation: 0, gain: 0 } : KC.assetTotals(K.raw.assets, S(), r.from, r.to);
  const interest = KC.capitalInterest(K.raw, r.from, r.to);
  const ovs = KC.overShort(K.raw, S(), mode === 'all' ? '' : r.from, mode === 'all' ? '' : r.to);
  const cg = cargoIncome(mode === 'all' ? '' : r.from, mode === 'all' ? '' : r.to); // customer goods shipped: what customers paid for it
  const net = st.profit + cg - expT - losses - at.depreciation + at.gain - interest + ovs; const seeC = seeCost();
  const cashIn = live.filter((x) => x.section === 'in').reduce((a, x) => a + x.amount, 0), cashOut = live.filter((x) => x.section === 'out').reduce((a, x) => a + x.amount, 0);
  const realL = L.filter((x) => x.section !== 'mv'); // moving money between your own accounts is neither in nor out
  const pos = KC.cashPosition(K.raw, S()); const last = L.length ? L[L.length - 1].date : '';
  const owedUs = receivables(), weOwe = typeof totalOwedSuppliers === 'function' ? totalOwedSuppliers() : 0;
  let h = periodBar('sum', [['month', 'Month'], ['year', 'Year'], ['all', 'All time']]);
  h += '<div class="fin-kpis">' +
    finCard('Total sales', F(st.revenue), st.n + ' sale' + (st.n === 1 ? '' : 's'), 'sky', 'sales') +
    finCard('Total expenses', F(expT), exps.length + ' expense' + (exps.length === 1 ? '' : 's') + (interest ? ' · + interest ' + fmt(interest) : ''), 'rose', 'wallet') +
    (seeC ? finCard(net >= 0 ? 'Net profit' : 'Net loss', F(Math.abs(net)), 'sales − cost of goods − expenses − losses', net >= 0 ? 'emerald' : 'amber', 'chart') : '') +
    finCard('Money received', F(cashIn), 'all money in from operations', 'brand', 'dl') +
    finCard('Money paid out', F(cashOut), 'stock, expenses, refunds, charges', 'violet', 'up') +
    finCard('Cash on hand', F(pos.value), (pos.rows.some((r) => r.used && r.currency !== baseCode()) ? 'all accounts at today\'s rate' : pos.since ? 'since ' + fmtDate(pos.since) : 'set the starting position'), pos.value >= 0 ? 'slate' : 'amber', 'wallet') +
    // sales money by channel: Cash, MTN MoMo, Orange Money (refunds taken off)
    (() => { const by = {}, n = {}; const AR = {}; accBalances().rows.forEach((r) => (AR[r.id] = r)); const ch = (x) => { const r = AR[x.accId]; return r && r.kind === 'cash' ? 'Cash' : r && r.kind === 'mobile' && r.provider ? r.provider : x.account; }; // a branch's own till is still cash
      live.filter((x) => x.src === 'sales' || x.src === 'deposits').forEach((x) => { const k = ch(x); by[k] = (by[k] || 0) + x.dir * x.amount; if (x.dir > 0 && x.key === 'sales') n[k] = (n[k] || 0) + 1; });
      const all = FIN_CHANNELS.reduce((a, [k]) => a + (by[k] || 0), 0);
      return FIN_CHANNELS.map(([k, l, tone]) => finCard(l, F(by[k] || 0), (n[k] || 0) + ' payment' + (n[k] === 1 ? '' : 's') + (all > 0 ? ' · ' + Math.round((by[k] || 0) / all * 100) + '% of sales money' : ''), tone, 'wallet')).join(''); })() + '</div>';
  // sales by order source (WA / WI / RP), against the month / year before
  { const pv = mode === 'month' ? { from: KC.addDays(r.from, -1).slice(0, 8) + '01', to: KC.addDays(r.from, -1) } : mode === 'year' ? { from: (+r.from.slice(0, 4) - 1) + '-01-01', to: (+r.from.slice(0, 4) - 1) + '-12-31' } : null;
    const ff = (a, b) => KC.saleFacts(K.raw, K.C, { from: a, to: b, sales: visibleSales() });
    h += srcCard(srcRows(ff(r.from, r.to), pv ? ff(pv.from, pv.to) : null), pv ? tr(mode === 'month' ? 'the month before' : 'the year before') : ''); }
  // where the money is + who owes
  const accs = pos.rows.filter((r) => r.used && (Math.round(r.bal) || r.n)).sort((a, b) => b.value - a.value);
  h += '<div class="fin-row mb"><div class="card pad"><div class="row between mb"><b>Where the money is</b><a href="#" class="tiny" data-a="finTab" data-v="accounts">All accounts</a></div>' +
    (accs.length ? accs.map((r) => '<div class="row between cl"><span class="fin-acc"><i class="' + finAccCls(r.name, r) + '"></i>' + esc(r.name) + '</span><span class="r"><b class="money' + (r.bal < 0 ? ' f-neg' : '') + '">' + money(r.bal, r.currency) + '</b>' + (r.currency !== baseCode() ? '<span class="tiny muted"> ≈ ' + fmt(r.value) + '</span>' : '') + '</span></div>').join('') + (accs.some((r) => r.bal < 0) ? '<div class="tiny muted mt">A negative balance means money was paid from an account without its starting balance — check the starting position.</div>' : '') : '<div class="hint">No money recorded yet.</div>') + '</div>' +
    '<div class="card pad"><b class="mb" style="display:block">Still to collect & to pay</b><div class="row between cl"><span>Customers owe us</span><b class="money">' + F(owedUs) + '</b></div><div class="row between cl"><span>We owe suppliers</span><b class="money">' + F(weOwe) + '</b></div>' +
    (can('capital') ? '<div class="row between cl"><span>Loans still owed</span><b class="money">' + F(KC.capitalSummary(K.raw).debt) + '</b></div>' : '') + '<div class="row between cl"><span class="muted">Last activity</span><span>' + (last ? fmtDate(last) : '—') + '</span></div></div></div>';
  // charts
  const buckets = mode === 'month' ? KC.cfPeriods(r.from, r.to, 'day') : mode === 'year' ? KC.cfPeriods(r.from, r.to, 'month') : KC.cfPeriods(L.length ? L[0].date.slice(0, 7) + '-01' : todayStr(), todayStr(), 'month');
  const flow = buckets.map((b) => { const xs = realL.filter((x) => x.date >= b.from && x.date <= b.to); return { label: mode === 'month' ? String(+b.key.slice(8)) : MON[+b.key.slice(5, 7) - 1] + (mode === 'all' ? ' ' + b.key.slice(2, 4) : ''), a: xs.filter((x) => x.dir > 0).reduce((s, x) => s + x.amount, 0), b: xs.filter((x) => x.dir < 0).reduce((s, x) => s + x.amount, 0) }; });
  const byCat = {}; live.filter((x) => x.dir < 0 && x.section !== 'fin' && x.section !== 'mv').forEach((x) => { const l = KC.cfRow(x.key)[1]; byCat[l] = (byCat[l] || 0) + x.amount; });
  const bySrc = {}; live.filter((x) => x.dir > 0 && x.section !== 'mv').forEach((x) => { const l = KC.cfRow(x.key)[1]; bySrc[l] = (bySrc[l] || 0) + x.amount; });
  h += '<div class="fin-charts">' +
    rpCard('Money in and out', Charts.combo(flow, { fmt: F, aLabel: 'Money in', bLabel: 'Money out', maxLabels: 12, empty: 'No money moved in this period.' })) +
    rpCard('Where the money went', Charts.hbar(Object.entries(byCat).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value), { fmt: F, max: 8, empty: 'Nothing paid out in this period.' })) +
    rpCard('Where the money came from', Charts.donut(Object.entries(bySrc).map(([label, value]) => ({ label, value })), { fmt: F, empty: 'No money in for this period.' })) +
    (seeC ? rpCard('Profit for the period', finMiniPL(st, expT, losses, at, interest, net, ovs, cg)) : '') + '</div>';
  return h;
}
/** how customers pay: the three channels shown everywhere in Financials */
const FIN_CHANNELS = [['Cash', 'Cash', 'emerald'], ['MTN MoMo', 'MTN MoMo', 'mtn'], ['Orange Money', 'Orange Money', 'om']];
const finCard = (l, v, s, tone, icon) => '<div class="fin-card t-' + tone + '"><div class="fin-ci">' + ic(icon, 'sm') + '</div><div class="fin-cl">' + l + '</div><div class="fin-cv money">' + v + '</div><div class="fin-cs">' + s + '</div></div>';
const finAccCls = (k, a) => ({ Cash: 'a-cash', 'MTN MoMo': 'a-mtn', 'Orange Money': 'a-om', Bank: 'a-bank' })[k] || (a && { cash: 'a-cash', bank: 'a-bank', mobile: a.provider === 'MTN MoMo' ? 'a-mtn' : a.provider === 'Orange Money' ? 'a-om' : 'a-other' }[a.kind]) || 'a-other';
/** what customers paid for their goods shipped in our containers, between two days (home currency; '' = no limit) */
function cargoIncome(from, to) {
  return (K.raw.cargo || []).filter((g) => !g.cancelled).reduce((a, g) => a + KC.cargoTotals(g, S()).pays.filter((p) => (!from || p.date >= from) && (!to || p.date <= to)).reduce((t, p) => t + p.home, 0), 0);
}
function finMiniPL(st, expT, losses, at, interest, net, ovs, cg) {
  return [['Sales', st.revenue], ['− Cost of goods sold', -(st.cogs - (st.cooked || 0))], ...(st.cooked ? [['− Ingredients cooked', -st.cooked]] : []), ['= Gross profit', st.profit, 1], ...(Math.round(cg || 0) ? [['+ ' + tr('Customer goods shipped'), cg]] : []), ['− Expenses', -expT], ['− Stock losses', -losses], ...(at.depreciation ? [['− Depreciation', -at.depreciation]] : []), ...(at.gain ? [['+ Gain on equipment sold', at.gain]] : []), ...(interest ? [['− Loan interest', -interest]] : []), ...(Math.round(ovs || 0) ? [[(ovs > 0 ? '+ Cash over' : '− Cash short') + ' at closing', ovs]] : []), ['= Net profit', net, 1]]
    .map(([l, v, b]) => '<div class="row between cl' + (b ? ' b' : '') + '"><span>' + l + '</span><span class="money' + (b && v < 0 ? ' f-neg' : '') + '">' + F(v) + '</span></div>').join('');
}

/* ================= Transactions: the cash ledger ================= */
const FIN_GROUP = { in: ['Income', 'g-in'], out: ['Expense', 'g-out'], inv: ['Investing', 'g-inv'], fin: ['Financing', 'g-fin'], mv: ['Transfer', 'g-mv'] };
/** What a customer's money was for: 'sale' (paid at the till), 'debt' (a sale from an earlier day, or a payment
 * added after the sale was made, even the same day), 'advance' (items not picked up yet), 'tip', 'refund'; '' if
 * the line is not a sale payment. One rule for the Transactions table and the Cash handover. */
function salePayKind(x) {
  if (x.src === 'deposits') return x.dir > 0 ? 'advance' : 'refund';
  if (x.src !== 'sales') return ''; if (x.key === 'tips') return 'tip'; if (x.dir < 0) return 'refund';
  const s = byId('sales', x.id); if (!s) return 'sale'; if (s.delivered === false) return 'advance';
  const p = (s.payments || []).find((q) => q.id === x.pay);
  const later = !!p && (!!p.later || (!!p.at && !!s.createdAt && Date.parse(p.at) - Date.parse(s.createdAt) > 5 * 60000));
  return saleDate(s) < x.date || later ? 'debt' : 'sale';
}
const PAY_KIND = { sale: ['Sale', 'k-sale'], debt: ['Debt payment', 'k-debt'], advance: ['Advance', 'k-adv'], tip: ['Tip', 'k-tip'], refund: ['Refund', 'k-ref'] };
function finTransactions() {
  const r = finRange('month', K.ui.txRef); const f = K.ui.txF || 'all'; const q = String(K.ui.txQ || '').toLowerCase(); const acc = K.ui.txAcc || '';
  let rows = finLedger().filter((x) => x.date >= r.from && x.date <= r.to);
  const op = byId('capital', 'opening');
  rows.forEach((x) => { x.kind = salePayKind(x); });
  const nDebt = rows.filter((x) => x.kind === 'debt').length;
  if (f !== 'all') rows = rows.filter((x) => f === 'in' ? x.section === 'in' : f === 'debt' ? x.kind === 'debt' : f === 'out' ? x.section === 'out' : x.section === 'inv' || x.section === 'fin' || x.section === 'mv');
  if (acc) rows = rows.filter((x) => x.account === acc);
  if (q) rows = rows.filter((x) => [x.label, x.who, x.ref, KC.cfRow(x.key)[1], x.method].join(' ').toLowerCase().includes(q));
  rows = rows.slice().reverse();
  const tIn = rows.reduce((a, x) => a + (x.dir > 0 ? x.amount : 0), 0), tOut = rows.reduce((a, x) => a + (x.dir < 0 ? x.amount : 0), 0);
  K._finTx = rows.map((x) => ({ Date: x.date, Group: FIN_GROUP[x.section][0], Type: x.kind ? PAY_KIND[x.kind][0] : KC.cfRow(x.key)[1], Category: KC.cfRow(x.key)[1], Description: x.label, Counterparty: x.who || '', Reference: x.ref || '', Account: x.account, 'Paid by': x.method || '', ['Cash in (' + baseSym() + ')']: x.dir > 0 ? Math.round(x.amount) : '', ['Cash out (' + baseSym() + ')']: x.dir < 0 ? Math.round(x.amount) : '', 'Account currency': x.cur || baseCode(), 'Amount in account currency': (x.dir < 0 ? -1 : 1) * x.camt }));
  let h = '<div class="fin-bar"><div class="search grow" style="min-width:180px">' + ic('search') + '<input class="inp" placeholder="Search the ledger…" value="' + esc(K.ui.txQ || '') + '" data-i="finTxQ" aria-label="Search the ledger"></div>' +
    '<div class="fin-seg">' + [['all', 'All'], ['in', 'Income'], ['debt', 'Debt payments'], ['out', 'Expense'], ['fin', 'Financing']].map(([k, l]) => '<button class="' + (f === k ? 'on' : '') + '" data-a="finTxF" data-v="' + k + '">' + l + (k === 'debt' && nDebt ? '<span class="fin-n">' + nDebt + '</span>' : '') + '</button>').join('') + '</div>' +
    '<select class="inp fin-sel" data-c="finTxAcc" aria-label="Account"><option value="">All accounts</option>' + finAccNames(acc).map((a) => '<option' + (acc === a ? ' selected' : '') + '>' + esc(a) + '</option>').join('') + '</select>' +
    '<div class="fin-step"><button class="icon-btn" data-a="finTxStep" data-d="-1" aria-label="Previous month">' + ic('chev', 'sm rot180') + '</button><b>' + r.label + '</b><button class="icon-btn" data-a="finTxStep" data-d="1" aria-label="Next month">' + ic('chev', 'sm') + '</button></div>' +
    (can('export') ? '<button class="btn pri" data-a="finTxXlsx">' + ic('dl', 'sm') + 'Export</button>' : '') + '</div>';
  if (op && r.to < op.date) h += '<div class="alert info mb">' + ic('help', 'sm') + '<div>This month is before your starting position (' + fmtDate(op.date) + '): it is not counted in the cash balance.</div></div>';
  if (f === 'debt' && rows.length) { const who = new Set(rows.map((x) => x.id && byId('sales', x.id) ? byId('sales', x.id).customerId || x.who : x.who)).size; h += '<div class="fin-debt mb">' + ic('wallet', 'sm') + '<div><b>' + F(Math.round(tIn)) + '</b> <span>collected on old debts</span> · <span>' + rows.length + '</span> <span>' + (rows.length === 1 ? 'payment' : 'payments') + '</span> · <span>' + who + '</span> <span>' + (who === 1 ? 'customer' : 'customers') + '</span> · <span>still owed today</span> <b>' + F(receivables()) + '</b></div></div>'; }
  h += '<div class="card fin-tx"><div class="fin-scroll"><table class="t fin-ltab"><thead><tr><th>Date</th><th>Group</th><th>Type</th><th>Description</th><th>Counterparty</th><th>Account</th><th class="r">Cash in</th><th class="r">Cash out</th></tr></thead><tbody>' +
    (rows.length ? rows.map((x) => '<tr' + (x.src === 'sales' && byId('sales', x.id) ? ' class="fin-click" data-a="openSale" data-id="' + x.id + '" title="Open the sale"' : '') + '><td class="nw">' + fmtDate(x.date) + '</td><td><span class="fin-g ' + FIN_GROUP[x.section][1] + '">' + FIN_GROUP[x.section][0] + '</span></td><td class="nw">' + (x.kind ? '<span class="fin-k ' + PAY_KIND[x.kind][1] + '">' + PAY_KIND[x.kind][0] + '</span>' : '<span class="tiny muted">' + esc(KC.cfRow(x.key)[1]) + '</span>') + '</td><td><div class="fin-d">' + esc(x.label) + '</div><div class="tiny muted">' + ((x.kind === 'debt' || x.kind === 'advance') && x.src === 'sales' ? '<span>Sold</span> ' + esc(fmtDate(saleDate(byId('sales', x.id)))) : esc(KC.cfRow(x.key)[1])) + (x.ref && x.ref !== (byId('sales', x.id) || {}).no ? ' · ' + esc(x.ref) : '') + '</div></td><td>' + esc(x.who || '—') + '</td><td class="nw"><span class="fin-acc"><i class="' + finAccCls(x.account, accGet(x.accId)) + '"></i>' + esc(x.account) + '</span></td><td class="r money f-pos">' + (x.dir > 0 ? fmt(Math.round(x.amount)) + finOwn(x) : '<span class="fz">–</span>') + '</td><td class="r money f-neg">' + (x.dir < 0 ? fmt(Math.round(x.amount)) + finOwn(x) : '<span class="fz">–</span>') + '</td></tr>').join('')
      : '<tr><td colspan="8"><div class="empty">' + (f === 'debt' ? 'No debt payments this month.' : 'No transactions for this period.') + '</div></td></tr>') +
    '</tbody>' + (rows.length ? '<tfoot><tr><td colspan="6"><b>Total</b> · ' + rows.length + ' transaction' + (rows.length === 1 ? '' : 's') + ' · net <b class="' + (tIn - tOut < 0 ? 'f-neg' : 'f-pos') + '">' + (tIn - tOut < 0 ? '−' : '') + fmt(Math.abs(Math.round(tIn - tOut))) + '</b></td><td class="r money f-pos">' + fmt(Math.round(tIn)) + '</td><td class="r money f-neg">' + fmt(Math.round(tOut)) + '</td></tr></tfoot>' : '') + '</table></div></div>' +
    '<div class="tiny muted mt">Built from your sales, supplier payments, expenses (salaries included), equipment and capital. To change a line, change the sale, bill or expense it comes from.</div>';
  return h;
}
I.finTxQ = (el) => { K.ui.txQ = el.value; clearTimeout(I._ftq); I._ftq = setTimeout(() => { const pos = el.selectionStart; render(true); const n = $('[data-i=finTxQ]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* */ } } }, 250); };
A.finTxF = (el) => { K.ui.txF = el.dataset.v; render(true); };
CH.finTxAcc = (el) => { K.ui.txAcc = el.value; render(true); };
A.finTxStep = (el) => { K.ui.txRef = shiftRef(K.ui.txRef || todayStr(), 'month', num(el.dataset.d)); render(true); };
A.finTxXlsx = () => xlsxDownload('Transactions-' + (K.ui.txRef || todayStr()).slice(0, 7) + '.xlsx', { Transactions: K._finTx || [] });

/* ================= Cash Flow: periods as columns ================= */
const CF_MODES = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly'], ['custom', 'Custom']];
const CF_CLASS = { moveIn: 'Transfer', moveOut: 'Transfer', sales: 'Operating income', tips: 'Operating income', claims: 'Operating income', stock: 'Cost of goods', fees: 'Operating expense', refunds: 'Operating expense', interest: 'Finance cost', assetBuy: 'Capital expense', assetSell: 'Capital income', injection: 'Equity financing', drawing: 'Equity financing', loan: 'Debt financing', principal: 'Debt financing' };
function cfSetup() {
  const mode = K.ui.cfMode || 'month'; const ref = K.ui.cfRef || todayStr(); const y = +ref.slice(0, 4);
  if (mode === 'day') { const r = finRange('month', ref); return { mode, by: 'day', from: r.from, to: r.to, label: r.label, col: (p) => String(+p.key.slice(8)) }; }
  if (mode === 'week') return { mode, by: 'week', from: y + '-01-01', to: y + '-12-31', label: String(y), col: (p, i) => 'W' + (i + 1) };
  if (mode === 'quarter') return { mode, by: 'quarter', from: y + '-01-01', to: y + '-12-31', label: String(y), col: (p) => p.key.slice(5) };
  if (mode === 'year') return { mode, by: 'year', from: (y - 4) + '-01-01', to: y + '-12-31', label: (y - 4) + ' – ' + y, col: (p) => p.key };
  if (mode === 'custom') { const from = K.ui.cfFrom || y + '-01-01', to = K.ui.cfTo || todayStr(); return { mode, by: 'all', from, to, label: '', col: () => fmtDate(from) + ' – ' + fmtDate(to) }; }
  return { mode, by: 'month', from: y + '-01-01', to: y + '-12-31', label: String(y), col: (p) => MON[+p.key.slice(5, 7) - 1] };
}
function finCashFlow() {
  const cf0 = cfSetup(); const acc = K.ui.cfAcc || '';
  const cf = KC.cashFlow(K.raw, S(), { from: cf0.from, to: cf0.to, by: cf0.by, account: acc }); const P = cf.periods;
  const cur = todayStr(); const nowIdx = P.findIndex((p) => cur >= p.from && cur <= p.to);
  const cell = (v, color) => '<td class="r">' + sgn(v, color) + '</td>';
  const row = (label, cls, vals, total, opt) => '<tr class="' + (opt && opt.cls || '') + '"><th class="c1">' + label + '</th><td class="c2">' + (cls || '') + '</td>' + vals.map((v) => opt && opt.fmt ? '<td class="r">' + opt.fmt(v) + '</td>' : cell(v, opt && opt.color)).join('') + '<td class="r ct">' + (opt && opt.fmt ? opt.fmt(total) : sgn(total, opt && opt.color)) + '</td></tr>';
  const head = (t) => '<tr class="cf-sec"><td colspan="' + (P.length + 3) + '"><span>' + t + '</span></td></tr>';
  const sec = (k) => cf.sections.find((s) => s.key === k);
  const secRows = (k, empty) => { const s = sec(k); return s.rows.length ? s.rows.map((r) => row(esc(r.label), CF_CLASS[r.key] || (r.key.startsWith('exp:') ? 'Operating expense' : ''), r.cells, r.total)).join('') : '<tr class="cf-none"><th class="c1">' + empty + '</th><td class="c2"></td>' + P.map(() => '<td class="r"><span class="fz">–</span></td>').join('') + '<td class="r ct"><span class="fz">–</span></td></tr>'; };
  const colSec = (k) => P.map((p) => p.sec[k]);
  const opv = P.map((p) => p.operating), netv = P.map((p) => p.net), inv = colSec('in');
  const margin = (o, i) => i ? Math.round(o / i * 1000) / 10 : 0;
  const pctF = (v) => { const r = Math.round(v * 10) / 10; return r ? '<span class="' + (r < 0 ? 'f-neg' : 'f-pos') + '">' + r + '%</span>' : '<span class="fz">–</span>'; };
  const stF = (v) => '<span class="cf-st ' + (v < 0 ? 'f-neg' : 'f-pos') + '">' + (v < 0 ? 'Negative' : 'Positive') + '</span>';
  K._cfRows = cfExportRows(cf, cf0);
  let h = '<div class="fin-bar"><div class="fin-seg">' + CF_MODES.map(([k, l]) => '<button class="' + (cf0.mode === k ? 'on' : '') + '" data-a="finMode" data-k="cf" data-v="' + k + '">' + l + '</button>').join('') + '</div>' +
    (cf0.mode === 'custom' ? '<div class="fin-step"><input class="inp" type="date" value="' + cf0.from + '" data-c="cfFrom" aria-label="From"><span class="muted">to</span><input class="inp" type="date" value="' + cf0.to + '" data-c="cfTo" aria-label="To"></div>'
      : '<div class="fin-step"><button class="icon-btn" data-a="finStep" data-k="cf" data-d="-1" aria-label="Previous">' + ic('chev', 'sm rot180') + '</button><b>' + cf0.label + '</b><button class="icon-btn" data-a="finStep" data-k="cf" data-d="1" aria-label="Next">' + ic('chev', 'sm') + '</button></div>') +
    '<select class="inp fin-sel" data-c="cfAcc" aria-label="Account"><option value="">All accounts</option>' + finAccNames(acc).map((a) => '<option' + (acc === a ? ' selected' : '') + '>' + esc(a) + '</option>').join('') + '</select>' +
    '<span class="grow"></span>' + (can('export') ? '<button class="btn pri" data-a="cfXlsx">' + ic('dl', 'sm') + 'Export statement</button>' : '') + '</div>';
  h += '<div class="card cf-wrap"><div class="cf-scroll" id="cfScroll" data-now="' + nowIdx + '" data-key="' + esc(cf0.mode + cf0.from + cf0.to + acc) + '"><table class="cf"><thead><tr><th class="c1">Category</th><th class="c2">Classification</th>' + P.map((p, i) => '<th class="r' + (i === nowIdx ? ' now' : '') + '">' + esc(cf0.col(p, i)) + '</th>').join('') + '<th class="r ct">Total</th></tr></thead><tbody>' +
    head('Income') + secRows('in', 'No money in') + row('Income total', 'Operating income', inv, sec('in').total, { cls: 'cf-tot' }) +
    head('Expenses') + secRows('out', 'No money out') + row('Expenses total', 'OPEX', colSec('out'), sec('out').total, { cls: 'cf-tot' }) +
    row('Operating cash flow', 'Operating cash', opv, cf.totals.operating, { cls: 'cf-tot', color: true }) +
    head('Investing') + secRows('inv', 'No equipment bought or sold') + row('Investing total', 'CAPEX', colSec('inv'), sec('inv').total, { cls: 'cf-tot' }) +
    head('Financing') + secRows('fin', 'No capital or loan movement') + row('Financing total', 'Equity & debt', colSec('fin'), sec('fin').total, { cls: 'cf-tot' }) +
    (sec('mv').rows.some((r) => Math.round(r.total) || r.cells.some((v) => Math.round(v))) ? head('Between your accounts') + secRows('mv', '') + row('Moved, net', 'Transfers', colSec('mv'), sec('mv').total, { cls: 'cf-tot' }) : '') +
    head('Summary') +
    row('Opening cash balance', 'Cash position', P.map((p) => p.opening), cf.opening, { cls: 'cf-tot' }) +
    row('Net cash movement', 'Net cash', netv, cf.totals.net, { cls: 'cf-tot', color: true }) +
    row('Closing cash balance', 'Cash position', P.map((p) => p.closing), cf.closing, { cls: 'cf-tot cf-close', color: true }) +
    (cf.foreign ? row('Effect of exchange rates', 'Money in other currencies', P.map((p) => p.fx), cf.totals.fx, { color: true }) + row('Closing balance at the rate of the day', 'Cash position', P.map((p) => p.closingAtRate), cf.closingAtRate, { cls: 'cf-tot', color: true }) : '') +
    row('Operating margin', 'Profitability KPI', P.map((p) => margin(p.operating, p.sec.in)), margin(cf.totals.operating, cf.totals.in), { cls: 'cf-kpi', fmt: pctF }) +
    row('Cash position status', 'Status', P.map((p) => p.closing), cf.closing, { cls: 'cf-kpi', fmt: stF }) +
    '</tbody></table></div></div>' +
    '<div class="tiny muted mt">' + (cf.startDate ? 'Opening balance = your starting position on ' + fmtDate(cf.startDate) + ' plus every movement since. ' : 'Set your starting position so the opening balance includes the money you already had. ') + 'Tips are collected for staff. Interest is a cost; loan principal is financing.' + (cf.foreign ? ' Money moved between your accounts nets to zero. Money in other currencies is counted at the rate of its day; the effect of exchange rates brings it to the rate of each period’s last day.' : '') + '</div>';
  return h;
}
function cfExportRows(cf, cf0) {
  const P = cf.periods; const out = []; const line = (Category, Classification, vals, Total) => { const o = { Category, Classification }; P.forEach((p, i) => (o[cf0.col(p, i)] = Math.round(vals[i]))); o.Total = Math.round(Total); out.push(o); };
  const sec = (k, t, totLabel) => { out.push({ Category: t.toUpperCase() }); const s = cf.sections.find((x) => x.key === k); s.rows.forEach((r) => line(r.label, CF_CLASS[r.key] || 'Operating expense', r.cells, r.total)); line(totLabel, '', P.map((p) => p.sec[k]), s.total); };
  sec('in', 'Income', 'Income total'); sec('out', 'Expenses', 'Expenses total'); line('Operating cash flow', 'Operating cash', P.map((p) => p.operating), cf.totals.operating);
  sec('inv', 'Investing', 'Investing total'); sec('fin', 'Financing', 'Financing total');
  if (cf.sections[4].rows.length) sec('mv', 'Between your accounts', 'Moved, net');
  out.push({ Category: 'SUMMARY' }); line('Opening cash balance', 'Cash position', P.map((p) => p.opening), cf.opening); line('Net cash movement', 'Net cash', P.map((p) => p.net), cf.totals.net); line('Closing cash balance', 'Cash position', P.map((p) => p.closing), cf.closing);
  if (cf.foreign) { line('Effect of exchange rates', 'Money in other currencies', P.map((p) => p.fx), cf.totals.fx); line('Closing balance at the rate of the day', 'Cash position', P.map((p) => p.closingAtRate), cf.closingAtRate); }
  return out;
}
CH.cfFrom = (el) => { K.ui.cfFrom = el.value; render(true); };
CH.cfTo = (el) => { K.ui.cfTo = el.value; render(true); };
CH.cfAcc = (el) => { K.ui.cfAcc = el.value; render(true); setTimeout(finScroll, 30); };
A.cfXlsx = () => { const c = cfSetup(); xlsxDownload('Cash-flow-' + (c.mode === 'custom' ? c.from + '_' + c.to : c.label.replace(/\s/g, '')) + '.xlsx', { 'Cash flow': K._cfRows || [] }); };
/** scroll the cash flow table to the current period */
function finScroll() { const s = $('#cfScroll'); if (!s) return; const i = +s.dataset.now; const th = s.querySelectorAll('thead th')[i + 2]; if (i >= 0 && th) s.scrollLeft = Math.max(0, th.offsetLeft - s.clientWidth / 2); else s.scrollLeft = s.scrollWidth; }

/* ================= Daily report: the day's money, account by account =================
 * Income (sales by account, debts paid, advances) − expenses = balance, in each currency; then for each account
 * (Cash, MTN MoMo, a dollar account…): brought forward from the day before + money in − spent − withdrawn = balance
 * at the end of the day, in its own currency. Sales not paid that day are shown apart (on credit: not in the balance).
 * Closing the day: each account is counted; any gap is booked as cash over or short, and the day (and every day
 * before it) is locked at that place until the owner reopens it. Everything comes from the money ledger, so it
 * always agrees with the Summary, Transactions and Cash Flow. */
/** the places whose own money can be counted apart: shown as a choice when there is more than one */
function dcPlaces() { if (K.raw._place) return []; const ps = placeList(); return ps.length > 1 ? ps : []; } // a place on its own: no picker
/** the place a day is closed for: the one chosen, or the only one ('' = all places: choose one first) */
const dcClosePlace = (loc) => loc || K.raw._place || (dcPlaces().length ? '' : 'main');
/** a day at a place: closed (counted that day), locked (a later day was closed) or open */
function dcStatus(d, place) {
  if (!place) return { k: 'open' };
  const cl = KC.closingsOf(K.raw).find((c) => c.place === place && c.date === d); if (cl) return { k: 'closed', cl };
  const lt = KC.lockedThrough(K.raw, place); return lt && d <= lt ? { k: 'locked', through: lt } : { k: 'open' };
}
const DC_TAGS = { closed: 'Closed', locked: 'Locked', open: 'Not closed' };
const dcTag = (k) => '<span class="dc-tag dc-' + k + '">' + ic(k === 'open' ? 'clock' : 'lock', 'sm') + DC_TAGS[k] + '</span>';
const dcCanClose = () => can('payments') || can('handover') || can('capital');
const DC_KIND = { cash: 0, mobile: 1, bank: 2 };
function dayCash(d, loc) {
  loc = loc || ''; const base = baseCode(); const mine = (a) => !loc || KC.accLoc(a) === loc;
  const ML = KC.moneyLedger(K.raw, S()); const om = KC.openingMoney(K.raw, S());
  const AB0 = KC.accountBalances(K.raw, S(), KC.addDays(d, -1), { ledger: ML, opening: om }), AB1 = KC.accountBalances(K.raw, S(), d, { ledger: ML, opening: om });
  const ids = new Set(AB1.rows.filter(mine).map((a) => a.id));
  const today = ML.lines.filter((x) => x.date === d && ids.has(x.accId));
  // a payment on a sale: paid at the till, a debt (a sale from an earlier day, or a payment added after the sale
  // was made, even the same day), or an advance (items not picked up yet)
  const kind = (x) => { const k = salePayKind(x); return k === 'tip' ? 'tips' : k === 'debt' || k === 'advance' ? k : 'sales'; };
  const acc = {};
  const A_ = (id) => { if (acc[id]) return acc[id]; const r0 = AB0.rows.find((r) => r.id === id) || {}, r1 = AB1.rows.find((r) => r.id === id) || {};
    return (acc[id] = { id, k: r1.name || id, row: r1, cur: r1.currency || base, bf: num(r0.bal), today: 0, other: 0, spent: 0, out: 0, end: num(r1.bal), book: num(r1.book) }); };
  const cur = {}; const C_ = (c) => (cur[c] = cur[c] || { cur: c, sales: {}, salesT: 0, debt: 0, advance: 0, tips: 0, income: 0, outs: {}, drawn: {}, expT: 0 });
  today.forEach((x) => {
    const a = A_(x.accId), g = C_(x.cur), v = x.camt;
    if (x.dir > 0) {
      if (x.src === 'sales' || x.src === 'deposits') { const t = kind(x); if (t === 'sales') { g.sales[x.accId] = (g.sales[x.accId] || 0) + v; g.salesT += v; } else g[t] += v; g.income += v; a.today += v; }
      else a.other += v;
    } else if (x.key === 'drawing' || x.key === 'moveOut') {
      a.out += v; const k = (x.key === 'drawing' ? 'd' : 'm') + x.id;
      (g.drawn[k] = g.drawn[k] || { label: x.key === 'drawing' ? (x.who ? 'Withdrawal — ' + x.who : 'Withdrawal') : x.label || 'Moved', account: a.k, amount: 0, id: x.id, cap: x.key === 'drawing' }).amount += v;
    } else {
      a.spent += v; g.expT += v;
      const lab = String(x.key).startsWith('exp:') ? (x.label && x.label !== KC.cfRow(x.key)[1] ? KC.cfRow(x.key)[1] + ' — ' + x.label : KC.cfRow(x.key)[1]) : x.key === 'overshort' ? x.label : KC.cfRow(x.key)[1];
      const k = x.src === 'expenses' ? 'e|' + x.id : lab + '|' + x.accId; (g.outs[k] = g.outs[k] || { label: lab, account: a.k, amount: 0, src: x.src, id: x.id }).amount += v;
    }
  });
  AB1.rows.filter((r) => ids.has(r.id) && ((r.used && !r.archived) || Math.abs(r.bal) > 0.005)).forEach((r) => A_(r.id));
  AB0.rows.filter((r) => ids.has(r.id) && Math.abs(r.bal) > 0.005).forEach((r) => A_(r.id));
  const accounts = Object.values(acc).sort((a, b) => (a.cur === base ? 0 : 1) - (b.cur === base ? 0 : 1) || a.cur.localeCompare(b.cur) || (DC_KIND[a.row.kind] ?? 3) - (DC_KIND[b.row.kind] ?? 3));
  accounts.forEach((a) => { a.total = a.bf + a.today + a.other; C_(a.cur); });
  C_(base);
  const curs = Object.values(cur).sort((a, b) => (a.cur === base ? 0 : 1) - (b.cur === base ? 0 : 1) || a.cur.localeCompare(b.cur));
  curs.forEach((g) => { g.accounts = accounts.filter((a) => a.cur === g.cur); g.expenses = Object.values(g.outs).sort((a, b) => b.amount - a.amount); g.withdrawals = Object.values(g.drawn); g.onHand = g.accounts.reduce((s, a) => s + a.end, 0); });
  // what was sold that day at the place, and what of it was not paid that day (on credit: not in the balance)
  const sold = K.raw.sales.filter((s) => saleDate(s) === d && s.status !== 'cancelled' && (!loc || (s.locationId || 'main') === loc)).map((s) => {
    const t = KC.saleTotals(s); const paid = (s.payments || []).filter((p) => String(p.date || '').slice(0, 10) === d).reduce((a, p) => a + num(p.amount), 0);
    return { s, id: s.id, no: s.no || '', who: s.customerName || 'Walk-in customer', items: (s.lines || []).filter((l) => l.productId !== 'tip').map((l) => fmt(num(l.qty)) + ' × ' + (l.name || '')).join(', '), total: Math.round(t.due), paid: Math.round(paid), credit: Math.max(0, Math.round(t.due - paid)), at: s.createdAt || '' };
  }).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  // what customers owe us, and what we hold for them: how each moved that day (Brocan)
  const roll = !!K.info && K.info.edition === 'import' ? (() => { const y = KC.addDays(d, -1); const cr = sold.reduce((a, x) => a + x.credit, 0); const o0 = KC.owedAt(K.raw, y, loc || ''), o1 = KC.owedAt(K.raw, d, loc || ''); return { owed: { before: o0, credit: cr, paid: o0 + cr - o1, end: o1 }, adv: KC.advances(K.raw, { loc: loc || '', from: d, to: d }) }; })() : null;
  return { roll, d, loc, place: loc ? (placeGet(loc) || {}).name || '' : '', base, accounts, curs, sold, soldT: sold.reduce((a, x) => a + x.total, 0), creditT: sold.reduce((a, x) => a + x.credit, 0),
    ML, ids, onHandHome: accounts.reduce((s, a) => s + a.book, 0), since: om.date };
}
/** the days before (and including) the chosen one: what was sold, what went out, money on hand, closed or not */
function dcPast(c, n) {
  const end = todayStr(); const place = dcClosePlace(c.loc); const L = c.ML.lines.filter((x) => c.ids.has(x.accId));
  const nowBook = KC.accountBalances(K.raw, S(), end, { ledger: c.ML }).rows.filter((r) => c.ids.has(r.id)).reduce((a, r) => a + r.book, 0);
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = KC.addDays(end, -i); if (c.since && d < c.since) break;
    const xs = L.filter((x) => x.date === d && x.key !== 'moveIn' && x.key !== 'moveOut');
    const after = L.filter((x) => x.date > d && x.date <= end && (!c.since || x.date >= c.since)).reduce((a, x) => a + x.dir * x.amount, 0);
    out.push({ d, sales: xs.filter((x) => x.src === 'sales' && x.dir > 0).reduce((a, x) => a + x.amount, 0), out: xs.filter((x) => x.dir < 0).reduce((a, x) => a + x.amount, 0), bal: nowBook - after, st: dcStatus(d, place).k });
  }
  return out;
}
const dcRow = (l, v, cls, cur) => '<div class="row between cl' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span><b class="money' + (v < -0.5 ? ' f-neg' : '') + '">' + money(v, cur || baseCode()) + '</b></div>';
const dcLoc = () => { if (K.raw._place) return K.raw._place; const ps = dcPlaces(); const v = K.ui.dcLoc !== undefined ? K.ui.dcLoc : can('allLocations') || !K.loc ? '' : K.loc; return ps.some((p) => p.id === v) ? v : ''; };
const dcAccLabel = (a) => '<span class="fin-acc"><i class="' + finAccCls(a.k, a.row) + '"></i>' + esc(a.k) + '</span>';
function finDayCash() {
  const d = K.ui.dcDate || todayStr(); const c = dayCash(d, dcLoc()); const ps = dcPlaces(); const place = dcClosePlace(c.loc); const st = dcStatus(d, place);
  const placeName = place ? (placeGet(place) || {}).name || KC.mainPlaceName(S()) : '';
  let h = '<div class="fin-bar">' + (ps.length ? '<select class="inp dc-loc" data-c="dcLoc" aria-label="Place">' + (can('allLocations') || !K.loc ? '<option value="">All places</option>' : '') + ps.filter((p) => can('allLocations') || !K.loc || p.id === K.loc).map((p) => '<option value="' + esc(p.id) + '"' + (p.id === c.loc ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' : '') + '<div class="fin-step"><button class="icon-btn" data-a="dcStep" data-d="-1" aria-label="Previous day">' + ic('chev', 'sm rot180') + '</button><input type="date" class="inp" value="' + d + '" data-c="dcDate" aria-label="Day"><button class="icon-btn" data-a="dcStep" data-d="1" aria-label="Next day"' + (d >= todayStr() ? ' disabled' : '') + '>' + ic('chev', 'sm') + '</button></div>' +
    (place ? dcTag(st.k) : '') + '<span class="grow"></span>' +
    '<button class="btn" data-a="dcCopy">' + ic('copy', 'sm') + 'Copy for WhatsApp</button></div>';
  if (st.k === 'open') {
    const rec = [
      can('expenses') ? '<button class="btn" data-a="expEdit" data-d="' + d + '">' + ic('wallet', 'sm') + 'Expense</button>' : '',
      can('payments') ? '<button class="btn" data-a="dcPayIn" data-d="' + d + '" data-k="debt">' + ic('dl', 'sm') + 'Debt payment</button><button class="btn" data-a="dcPayIn" data-d="' + d + '" data-k="advance">' + ic('dl', 'sm') + 'Advance</button>' : '',
      can('capital') ? '<button class="btn" data-a="dcCap" data-d="' + d + '" data-t="drawing">' + ic('up', 'sm') + 'Withdrawal</button><button class="btn" data-a="dcCap" data-d="' + d + '" data-t="injection">' + ic('plus', 'sm') + 'Money put in</button>' : '',
    ].join('');
    if (rec) h += '<div class="dc-rec card pad mb"><div class="dc-rec-l"><b>Record for ' + esc(fmtDate(d)) + '</b><span class="tiny muted">Sales come from the till; record everything else here.</span></div><div class="row wrap gap6">' + rec + '</div></div>';
  } else h += '<div class="hint mb dc-lockhint">' + ic('lock', 'sm') + '<span>' + (st.k === 'closed' ? 'This day is closed' : 'This day is locked: ' + esc(fmtDate(st.through)) + ' was closed') + ' at ' + esc(placeName) + '. Its records can no longer change' + (can('capital') ? '. Reopen the day below to correct something.' : ' · Ask the owner to reopen it to correct something.') + '</span></div>';
  if (!c.since && can('capital')) h += '<div class="hint mb">Set your <a href="#" data-a="capOpening">starting capital</a> so the amounts brought forward (B/F) start from the right balance.</div>';
  // income · expenses · overall, in each currency
  const multi = c.curs.length > 1;
  c.curs.forEach((g) => {
    const M = (l, v, cls) => dcRow(l, v, cls, g.cur); const isBase = g.cur === c.base;
    if (!isBase && !g.income && !g.expT && !g.withdrawals.length) return;
    if (multi) h += '<h3 class="mb dc-cur">' + (isBase ? 'In ' : 'Money in ') + esc(g.cur) + '</h3>';
    h += '<div class="dc-grid">' +
      '<section class="card pad dc-card"><h3 class="mb">Income</h3>' + g.accounts.map((a) => M('Sales ' + esc(a.k), g.sales[a.id] || 0)).join('') +
        Object.keys(g.sales).filter((k) => !g.accounts.some((a) => a.id === k)).map((k) => M('Sales ' + esc((c.accounts.find((a) => a.id === k) || { k }).k), g.sales[k])).join('') +
        M('Sales total', g.salesT, 'b dc-sub') + M('Debt payments', g.debt) + M('Advances', g.advance) + (g.tips ? M('Tips (for staff)', g.tips) : '') + M('Total income', g.income, 'b dc-tot') +
        (isBase ? '<div class="row between cl dc-credit"><span>Sold on credit<span class="tiny muted"> · not in the balance</span></span><b class="money">' + F(c.creditT) + '</b></div>' : '') + '</section>' +
      '<section class="card pad dc-card"><h3 class="mb">Expenses</h3>' + (g.expenses.length ? g.expenses.map((e) => M(esc(e.label) + ' <span class="tiny muted">· ' + esc(e.account) + '</span>', e.amount, e.src === 'expenses' && can('expenses') && st.k === 'open' ? 'dc-link" data-a="expEdit" data-id="' + esc(e.id) : '')).join('') : '<div class="muted small">No expenses on this day.</div>') + M('Total', g.expT, 'b dc-tot') +
        (g.withdrawals.length ? '<div class="dc-wd">' + g.withdrawals.map((w) => M(esc(w.label) + ' <span class="tiny muted">· ' + esc(w.account) + '</span>', w.amount, w.cap && can('capital') && st.k === 'open' ? 'dc-link" data-a="capEntry" data-id="' + esc(w.id) : '')).join('') + '</div>' : '') + '</section>' +
      '<section class="card pad dc-card"><h3 class="mb">Overall summary</h3>' + M('Income', g.income) + M('Expenses', g.expT) + M('Balance', g.income - g.expT, 'b dc-tot') + '</section></div>';
  });
  if (c.roll) { const o = c.roll.owed, v = c.roll.adv, M = (l, n, cls) => dcRow(l, n, cls);
    h += '<div class="dc-grid mt"><section class="card pad dc-card"><h3 class="mb">' + tr('Customers owe us') + '</h3>' + M(tr('Brought forward (B/F)'), o.before) + M('+ ' + tr('Sold on credit'), o.credit) + M('− ' + tr('Paid or corrected'), o.paid) + M(tr('Owed at the end of the day'), o.end, 'b dc-tot') + '</section>' +
      '<section class="card pad dc-card"><h3 class="mb">' + tr('Advances we hold') + '</h3>' + M(tr('Brought forward (B/F)'), v.before) + M('+ ' + tr('Received'), v.received) + M('− ' + tr('Used on sales'), v.used) + (v.refunded ? M('− ' + tr('Given back'), v.refunded) : '') + M(tr('Held at the end of the day'), v.held, 'b dc-tot') + '</section></div>'; }
  // what was sold
  if (c.sold.length) { const ss = c.sold.map((r) => byId('sales', r.id)).filter(Boolean); h += '<div class="mt2">' + srcCard(srcRows(KC.saleFacts(K.raw, K.C, { sales: ss }), null), '') + '</div>'; }
  h += '<h3 class="mb mt2">What was sold · ' + esc(fmtDate(d)) + '</h3>' + (c.sold.length ? dataTable({
    id: 'dcSold', rows: c.sold, noun: 'sale', bar: false, limit: 60,
    rowAttr: (r) => ' data-a="openSale" data-id="' + esc(r.id) + '"',
    cols: [
      { k: 'no', label: 'Sale', core: true, v: (r) => r.no, html: (r) => '<b>' + esc(r.no || '—') + '</b>' },
      { k: 'who', label: 'Customer', core: true, v: (r) => r.who },
      { k: 'src', label: 'Source', core: true, v: (r) => (byId('sales', r.id) || {}).orderSrc || '', html: (r) => srcBadge((byId('sales', r.id) || {}).orderSrc) },
      { k: 'items', label: 'Items', core: true, wrap: true, v: (r) => r.items, cls: 'mut' },
      { k: 'total', label: 'Total', core: true, money: true, cls: 'b', v: (r) => r.total, total: (rs) => fmt(dtSum(rs, (r) => r.total)) },
      { k: 'paid', label: 'Paid that day', core: true, money: true, v: (r) => r.paid, total: (rs) => fmt(dtSum(rs, (r) => r.paid)) },
      { k: 'credit', label: 'On credit', core: true, money: true, v: (r) => r.credit || '', html: (r) => r.credit ? '<span class="dc-owe">' + fmt(r.credit) + '</span>' : dtNil, total: (rs) => fmt(dtSum(rs, (r) => r.credit)) },
    ],
  }) : '<div class="card pad muted small mb">Nothing was sold on this day' + (c.place ? ' at ' + esc(c.place) : '') + '.</div>');
  // each account: B/F → balance, in its own currency
  h += '<h3 class="mb mt2">Cash & mobile money balance</h3><div class="dc-grid">' + c.accounts.map((a) => { const M = (l, v, cls) => dcRow(l, v, cls, a.cur);
    return '<section class="card pad dc-card"><div class="row between mb"><span class="b">' + dcAccLabel(a) + '</span>' + (a.cur !== c.base ? '<span class="tiny muted">' + esc(a.cur) + '</span>' : '') + '</div>' +
      M('Brought forward (B/F)', a.bf) + M('In today', a.today) + (a.other ? M('Other money in', a.other) : '') + M('Total', a.total, 'b dc-sub') + M('Spent', a.spent) + M('Withdrawal', a.out) + M('Balance', a.end, 'b dc-tot') + '</section>'; }).join('') +
    '<section class="card pad dc-card dc-all"><h3 class="mb">Money on hand</h3>' + c.accounts.map((a) => dcRow(dcAccLabel(a), a.end, '', a.cur)).join('') +
      c.curs.filter((g) => g.accounts.length).map((g) => dcRow('Total' + (multi ? ' ' + esc(g.cur) : ''), g.onHand, 'b dc-tot', g.cur)).join('') +
      (multi ? '<div class="row between cl tiny muted"><span>All together</span><span>≈ ' + F(c.onHandHome) + '</span></div>' : '') + '</section></div>';
  h += dcClosePanel(c, d, place, placeName, st);
  // the last two weeks: open, closed or locked
  const past = dcPast(c, 14);
  if (past.length) h += '<h3 class="mb mt2">Past days</h3>' + dataTable({
    id: 'dcPast', rows: past, noun: 'day', bar: false,
    rowAttr: (r) => ' data-a="dcGo" data-d="' + r.d + '"', rowClass: (r) => (r.d === d ? 'dc-on' : ''),
    cols: [
      { k: 'd', label: 'Day', core: true, v: (r) => r.d, html: (r) => '<b>' + esc(fmtDate(r.d)) + '</b>' + (r.d === d ? ' <span class="tiny muted">· shown</span>' : '') },
      { k: 'sales', label: 'Sales', core: true, money: true, v: (r) => r.sales },
      { k: 'out', label: 'Out', core: true, money: true, v: (r) => r.out },
      { k: 'bal', label: 'Money on hand', core: true, money: true, cls: 'b', v: (r) => Math.round(r.bal) },
      ...(place ? [{ k: 'st', label: 'Status', core: true, v: (r) => r.st, html: (r) => dcTag(r.st) }] : []),
    ],
  });
  // the team's handovers for the day
  if (has('cashHandover') && typeof hoRowsFor === 'function') { const rows = hoRowsFor(d); h += '<h3 class="mb mt2">Staff handovers · ' + esc(fmtDate(d)) + '</h3>' + (rows.length ? hoTable(rows, d) : '<div class="card pad muted small">Nobody collected money on this day.</div>'); }
  return h;
}
/** close the day: count each account; or, once closed, what was counted (and reopen, for the owner) */
function dcClosePanel(c, d, place, placeName, st) {
  let h = '<h3 class="mb mt2">Close the day</h3>';
  if (!place) return h + '<div class="card pad muted small mb">Choose a place above to count its money and close its day.</div>';
  if (st.k === 'closed') {
    const cl = st.cl; const later = KC.closingsOf(K.raw).some((x) => x.place === place && x.date > d);
    return h + '<section class="card pad mb dc-close dc-done"><div class="row between wrap gap6 mb"><div><b>' + ic('lock', 'sm') + ' Closed</b><div class="tiny muted">' + [cl.by ? '<span>By</span> <span translate="no">' + esc(cl.by) + '</span>' : '', cl.at ? '<span>' + esc(fmtDT(cl.at)) + '</span>' : '', cl.countedBy ? '<span>' + esc('counted by ' + cl.countedBy) + '</span>' : ''].filter(Boolean).join(' · ') + '</div></div>' +
      (can('capital') ? (later ? '<span class="tiny muted">Reopen the later days first</span>' : '<button class="btn" data-a="dcReopen" data-id="' + esc(cl.id) + '">' + ic('key', 'sm') + 'Reopen this day</button>') : '') + '</div>' +
      '<div class="dc-cnt-h row between tiny muted"><span>Account</span><span>Expected</span><span>Counted</span><span>Difference</span></div>' +
      (cl.counts || []).map((n) => '<div class="dc-cnt-r"><span>' + esc(n.name || n.accId) + '</span><span class="money">' + money(n.expected, n.currency) + '</span><span class="money">' + money(n.counted, n.currency) + '</span>' + dcDiff(n.diff, n.currency) + '</div>').join('') + '</section>';
  }
  if (st.k === 'locked') return h + '<div class="card pad muted small mb">' + esc(fmtDate(st.through)) + ' was closed at ' + esc(placeName) + ', so this day is locked with it.</div>';
  if (!dcCanClose()) return h + '<div class="card pad muted small mb">A manager closes the day once the money has been counted.</div>';
  const accs = KC.placeAccounts(K.raw, S(), place, KC.accountBalances(K.raw, S(), d));
  if (!accs.length) return h + '<div class="card pad muted small mb">' + esc(placeName) + ' has no money account to count.</div>';
  const lt = KC.lockedThrough(K.raw, place);
  return h + '<section class="card pad mb dc-close"><p class="small muted mb">Count the money in each account at the end of ' + esc(fmtDate(d)) + ' and type what you find. A difference is booked as <b>cash over or short</b>. Closing locks this day' + (lt ? ' and the days since ' + esc(fmtDate(lt)) : ' and every day before it') + ' at ' + esc(placeName) + ': nothing dated then can change until the owner reopens it.</p>' +
    '<div class="dc-cnt-h row between tiny muted"><span>Account</span><span>Expected</span><span>Counted</span><span>Difference</span></div>' +
    accs.map((a) => { const e = Math.round(num(a.bal) * 100) / 100; return '<div class="dc-cnt-r"><span>' + dcAccLabel({ k: a.name, row: a }) + '</span><span class="money">' + money(e, a.currency) + '</span><input class="inp dc-in" data-i="dcCnt" data-acc="' + esc(a.id) + '" data-exp="' + e + '" data-cur="' + esc(a.currency) + '" inputmode="decimal" placeholder="' + esc(fmt(e)) + '" aria-label="' + esc(a.name) + ' counted"><span class="dc-df muted tiny">—</span></div>'; }).join('') +
    '<div class="row wrap gap6 mt dc-close-f"><label class="f grow"><span>Counted by</span><input class="inp" name="dcBy" value="' + esc(K.me.name || '') + '" maxlength="80"></label><button class="btn pri" data-a="dcClose" data-d="' + d + '" data-p="' + esc(place) + '">' + ic('lock', 'sm') + 'Close this day</button></div></section>';
}
const dcDiff = (v, cur) => { v = num(v); return '<span class="dc-df ' + (Math.abs(v) < 0.5 ? 'ok' : v < 0 ? 'bad' : 'warn') + '">' + (Math.abs(v) < 0.5 ? 'Matches' : (v < 0 ? 'Short ' : 'Over ') + money(Math.abs(v), cur)) + '</span>'; };
I.dcCnt = (el) => { const df = el.nextElementSibling; if (!df) return; if (el.value.trim() === '') { df.className = 'dc-df muted tiny'; df.textContent = '—'; return; } df.outerHTML = dcDiff(num(el.value) - num(el.dataset.exp), el.dataset.cur); };
A.dcClose = async (el) => {
  const d = el.dataset.d, place = el.dataset.p; const box = el.closest('.dc-close'); const ins = [...box.querySelectorAll('[data-i=dcCnt]')];
  const empty = ins.find((i) => i.value.trim() === ''); if (empty) { toast('Count every account before closing the day', true); empty.focus(); return; }
  const by = ((box.querySelector('[name=dcBy]') || {}).value || '').trim();
  const obj = { id: 'cl_' + place + '_' + d, place, date: d, counts: ins.map((i) => ({ accId: i.dataset.acc, counted: num(i.value) })), countedBy: by };
  const bad = KC.closingCheck(obj, null, K.raw, S(), { today: todayStr() }); if (bad) { toast(bad, true); return; }
  const off = obj.counts.filter((x) => Math.abs(x.diff) >= 0.5); const pn = (placeGet(place) || {}).name || KC.mainPlaceName(S());
  if (!(await confirmBox('Close ' + fmtDate(d) + ' at ' + pn + '? ' + (off.length ? off.map((x) => x.name + ': ' + (x.diff < 0 ? 'short ' : 'over ') + money(Math.abs(x.diff), x.currency)).join(' · ') + ' — booked as cash over or short. ' : 'Every account matches. ') + 'The day is then locked.', 'Close the day'))) return;
  obj.by = K.me.name || ''; obj.byId = K.me.id || ''; obj.at = new Date().toISOString();
  if (await save('closings', obj)) { toast('Day closed'); render(true); }
};
A.dcReopen = async (el) => {
  const cl = byId('closings', el.dataset.id); if (!cl) return;
  if (!(await confirmBox('Reopen ' + fmtDate(cl.date) + '? Its records can be changed again and its count difference is taken off until the day is closed again.', 'Reopen', true))) return;
  const next = Object.assign({}, cl, { reopened: true, reopenedBy: K.me.name || '', reopenedAt: new Date().toISOString() });
  const bad = KC.closingCheck(next, cl, K.raw, S(), { canReopen: can('capital') }); if (bad) { toast(bad, true); return; }
  if (await save('closings', next)) { toast('Day reopened'); render(true); }
};
A.dcGo = (el) => { K.ui.dcDate = el.dataset.d; render(true); };
function dayCashText(c) {
  const st = dcStatus(c.d, dcClosePlace(c.loc));
  const t = ['*Daily report — ' + fmtDate(c.d) + (c.place ? ' · ' + c.place : S().businessName ? ' · ' + S().businessName : '') + '*' + (st.k !== 'open' ? ' (' + DC_TAGS[st.k] + ')' : '')];
  const multi = c.curs.length > 1;
  c.curs.forEach((g) => {
    const L = (l, v) => l + ' = ' + money(v, g.cur); const B = (l, v) => '*' + l + ' = ' + money(v, g.cur) + '*';
    if (g.cur !== c.base && !g.income && !g.expT) return;
    if (multi) t.push('', '*— ' + g.cur + ' —*');
    t.push('', '*Income*'); g.accounts.forEach((a) => t.push(L('Sales ' + a.k, g.sales[a.id] || 0)));
    t.push(L('Sales total', g.salesT), L('Debt payments', g.debt), L('Advances', g.advance)); if (g.tips) t.push(L('Tips (for staff)', g.tips)); t.push(B('Total', g.income));
    if (g.cur === c.base && c.creditT) t.push(L('Sold on credit (not in the balance)', c.creditT));
    t.push('', '*Expenses*'); g.expenses.forEach((e) => t.push(L(e.label + ' (' + e.account + ')', e.amount))); g.withdrawals.forEach((w) => t.push(L(w.label + ' (' + w.account + ')', w.amount))); t.push(B('Total', g.expT));
    t.push('', '*Overall summary*', 'Income: ' + money(g.income, g.cur), 'Expenses: ' + money(g.expT, g.cur), '*Balance: ' + money(g.income - g.expT, g.cur) + '*');
  });
  c.accounts.forEach((a) => { const m = (v) => money(v, a.cur); t.push('', '*' + a.k + '*', 'B/F: ' + m(a.bf), 'In today: ' + m(a.today)); if (a.other) t.push('Other money in: ' + m(a.other)); t.push('Total: ' + m(a.total), 'Spent: ' + m(a.spent), 'Withdrawal: ' + m(a.out), '*Balance: ' + m(a.end) + '*'); });
  t.push('', '*Money on hand*'); c.accounts.forEach((a) => t.push(a.k + ': ' + money(a.end, a.cur)));
  c.curs.filter((g) => g.accounts.length).forEach((g) => t.push('*Total' + (multi ? ' ' + g.cur : '') + ': ' + money(g.onHand, g.cur) + '*'));
  if (c.roll) { const o = c.roll.owed, v = c.roll.adv; t.push('', '*' + tr('Customers owe us') + '*', 'B/F: ' + F(o.before), tr('Sold on credit') + ': ' + F(o.credit), tr('Paid or corrected') + ': ' + F(o.paid), '*' + tr('Owed at the end of the day') + ': ' + F(o.end) + '*');
    if (v.before || v.received || v.used || v.refunded) { t.push('', '*' + tr('Advances we hold') + '*', 'B/F: ' + F(v.before), tr('Received') + ': ' + F(v.received), tr('Used on sales') + ': ' + F(v.used)); if (v.refunded) t.push(tr('Given back') + ': ' + F(v.refunded)); t.push('*' + tr('Held at the end of the day') + ': ' + F(v.held) + '*'); } }
  if (st.k === 'closed') { t.push('', '*Counted at closing*'); (st.cl.counts || []).forEach((n) => t.push(n.name + ': ' + money(n.counted, n.currency) + (Math.abs(num(n.diff)) >= 0.5 ? ' (' + (n.diff < 0 ? 'short ' : 'over ') + money(Math.abs(n.diff), n.currency) + ')' : ''))); }
  return t.join('\n');
}
A.dcStep = (el) => { const d = KC.addDays(K.ui.dcDate || todayStr(), num(el.dataset.d)); K.ui.dcDate = d > todayStr() ? todayStr() : d; render(true); };
CH.dcDate = (el) => { K.ui.dcDate = el.value || todayStr(); render(true); };
A.dcCopy = () => copyText(dayCashText(dayCash(K.ui.dcDate || todayStr(), dcLoc())));
CH.dcLoc = (el) => { K.ui.dcLoc = el.value; render(true); };

/* record from the Daily report tab: a customer paying a debt or an advance on an order, on the chosen day */
A.dcPayIn = (el) => {
  const d = el.dataset.d || todayStr(); const adv = el.dataset.k === 'advance';
  // everything still owed up to that day (same list as "Customers owe us"); orders not picked up are advances
  const owed = visibleSales().filter((s) => { const x = K.C.saleX[s.id]; return x && x.status !== 'cancelled' && x.balance > 0.5 && saleDate(s) <= d; });
  const isAdv = (s) => s.delivered === false;
  const others = owed.filter((s) => isAdv(s) !== adv), otherT = others.reduce((a, s) => a + K.C.saleX[s.id].balance, 0);
  const list = owed.filter((s) => isAdv(s) === adv)
    .sort((a, b) => (a.customerName || '').localeCompare(b.customerName || '') || saleDate(b).localeCompare(saleDate(a)));
  const row = (s) => { const x = K.C.saleX[s.id]; return '<button type="button" class="li dc-pick" data-a="addPay" data-id="' + s.id + '" data-d="' + d + '" data-q="' + esc(((s.customerName || '') + ' ' + (s.no || '')).toLowerCase()) + '"><div class="grow"><b>' + esc(s.customerName || 'Walk-in customer') + '</b><div class="tiny muted">Sale ' + esc(s.no || '') + ' · ' + esc(fmtDate(saleDate(s))) + '</div>' + '</div><b class="money">' + F(x.balance) + '</b></button>'; };
  const sh = openSheet({ title: (adv ? 'Advance on an order' : 'Debt payment') + ' · ' + fmtDate(d),
    body: '<div class="hint mb">' + (adv ? 'Orders not picked up yet. Pick one to record the money received. A new order with a deposit is made from the till.' : 'Customers who still owe. Pick a sale to record what they paid.') + '</div>' +
      (list.length ? '<div class="row between small mb"><span class="muted">Total still owed</span><b class="money">' + F(list.reduce((a, s) => a + K.C.saleX[s.id].balance, 0)) + '</b></div>' : '') +
      (list.length > 6 ? '<input class="inp mb" id="dcQ" placeholder="Search a customer or receipt" autocomplete="off">' : '') +
      (list.length ? '<div class="card list" id="dcL">' + list.map(row).join('') + '</div>' : '<div class="card pad muted small">' + (adv ? 'No order waiting to be picked up with money still to pay.' : 'Nobody owes anything.') + '</div>') +
      (otherT > 0.5 ? '<div class="hint mt">' + '<span>' + (adv ? 'Debts from customers (use Debt payment):' : 'Orders not picked up yet (use Advance):') + '</span> <b class="money">' + F(otherT) + '</b>' + '</div>' : '') +
      (adv && advOn() ? '<button class="btn pri block mt" data-a="custAdvNew" data-d="' + d + '">' + ic('plus', 'sm') + tr('Advance without an order') + '</button>' : '') +
      (adv && can('sell') ? '<button class="btn block mt" data-a="go" data-r="sell">' + ic('plus', 'sm') + 'New order with a deposit</button>' : ''),
    foot: '<button class="btn grow" data-a="sheetClose">Close</button>' });
  const q = $('#dcQ', sh); if (q) q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); $$('#dcL [data-q]', sh).forEach((b) => b.classList.toggle('hide', !!t && !b.dataset.q.includes(t))); });
};
A.dcCap = (el) => { while (K.sheets.length) closeSheet(); capEntryModal(el.dataset.t, { date: el.dataset.d }); };

/** account names for the filters: the ones money went through, and the one chosen */
function finAccNames(keep) { const names = []; accBalances().rows.forEach((r) => { if ((r.n || r.opening || r.id === 'cash') && !names.includes(r.name)) names.push(r.name); }); if (keep && !names.includes(keep)) names.push(keep); return names; }
/** under a home-currency amount: what it was in the account's own currency ("$100.00") */
const finOwn = (x) => (x.cur && x.cur !== baseCode() ? '<div class="tiny muted">' + money(x.camt, x.cur) + '</div>' : '');

/* ================= BRANCHES AND HEAD OFFICE (Brocan) =================
 * Each branch's account with head office: what its sales make due, minus the expenses head office accepts and the
 * payments it sends. The rules are in compute.js (branchAccount). */
const hoOn = () => !!K.info && K.info.edition === 'import' && allLocs().length > 1;
const hoMgr = () => can('approve') || can('allLocations');
const hoLocs = () => allLocs().filter((l) => l.id !== KC.hoOf(S()) && (can('allLocations') || l.id === K.loc));
const hoAcc = (loc) => KC.branchAccount(K.raw._full || K.raw, K.C, S(), loc);
function finBranches() {
  const ho = KC.hoOf(S()); const rows = hoLocs().map((l) => Object.assign({ name: l.name }, hoAcc(l.id)));
  const tot = rows.reduce((a, r) => a + r.owed, 0);
  const bs = KC.branchStock(K.raw._full || K.raw, K.C); const cost = seeCost(); const all = can('allLocations');
  const sl = allLocs().filter((l) => all || l.id === K.loc).map((l) => Object.assign({ name: l.name, id: l.id }, bs.locs[l.id] || { units: 0, sell: 0, cost: 0, noPrice: 0, below: 0 }));
  const sum = (k) => sl.reduce((a, r) => a + r[k], 0) + (all ? bs.way[k] : 0);
  const stockT = '<h3 class="mb">Stock in each branch</h3><div class="tw mb2"><table class="t ho-t"><thead><tr><th>Branch</th><th class="r">Units</th><th class="r">At selling price</th>' + (cost ? '<th class="r">At cost</th>' : '') + '<th></th></tr></thead><tbody>' +
    sl.map((r) => '<tr><td><b>' + esc(r.name) + '</b>' + (r.id === ho ? ' <span class="tiny muted">head office</span>' : '') + '</td><td class="r">' + fmtQ(r.units) + '</td><td class="r">' + F(r.sell) + '</td>' + (cost ? '<td class="r">' + F(r.cost) + '</td>' : '') + '<td class="r">' + (r.noPrice ? '<span class="badge warn">' + r.noPrice + ' without a price</span> ' : '') + (r.below ? '<span class="badge bad">' + r.below + ' below zero</span>' : '') + '</td></tr>').join('') +
    (all ? '<tr><td>On the way between branches</td><td class="r">' + fmtQ(bs.way.units) + '</td><td class="r">' + F(bs.way.sell) + '</td>' + (cost ? '<td class="r">' + F(bs.way.cost) + '</td>' : '') + '<td></td></tr>' +
      '<tr class="tot"><td>Total</td><td class="r">' + fmtQ(sum('units')) + '</td><td class="r"><b>' + F(sum('sell')) + '</b></td>' + (cost ? '<td class="r"><b>' + F(sum('cost')) + '</b></td>' : '') + '<td></td></tr>' : '') + '</tbody></table></div>' +
    (all && bs.gap.units ? '<p class="small mb"><span class="badge warn">' + fmtQ(bs.gap.units) + ' unit(s) in open transfer gaps</span> <span class="muted">worth ' + F(bs.gap.sell) + ', not in any branch until settled.</span> <a href="#transfers">Settle</a></p>' : '');
  return stockT + '<h3 class="mb">Owed to head office</h3><p class="small muted mb">' + tr('What each branch owes') + ' ' + esc(locName(ho)) + ' ' + tr('(head office): its sales') + ' ' + tr(S().hoBasis === 'cost' ? 'at cost price (the branch keeps the margin)' : 'at the selling price') + ', ' + tr('minus accepted expenses and the money it sent.') + (can('settings') ? ' <a href="#settings">Change in Settings</a>' : '') + '</p>' +
    (rows.length ? '<div class="tw"><table class="t ho-t"><thead><tr><th>Branch</th><th class="r">Owed before</th><th class="r">Sales</th><th class="r">Due</th><th class="r">Expenses</th><th class="r">Paid</th><th class="r">Still owed</th></tr></thead><tbody>' +
      rows.map((r) => '<tr class="click" data-a="hoBranch" data-id="' + esc(r.loc) + '"><td><b>' + esc(r.name) + '</b>' + (r.unconfirmed ? ' <span class="badge warn">' + F(r.unconfirmed) + ' to confirm</span>' : '') + '</td><td class="r">' + fmt(r.opening) + '</td><td class="r">' + fmt(r.sales) + '</td><td class="r">' + fmt(r.due) + '</td><td class="r">' + (r.deducted ? '−' + fmt(r.deducted) : '–') + '</td><td class="r">' + (r.paid ? '−' + fmt(r.paid) : '–') + '</td><td class="r"><b class="' + (r.owed > 0.5 ? 'bad-t' : '') + '">' + F(r.owed) + '</b></td></tr>').join('') +
      (rows.length > 1 ? '<tr class="tot"><td>Total</td><td colspan="5"></td><td class="r"><b>' + F(tot) + '</b></td></tr>' : '') + '</tbody></table></div>' : '<div class="card pad muted">No branch yet.</div>');
}
A.hoBranch = (el) => {
  const loc = el.dataset.id; const r = hoAcc(loc); const ho = KC.hoOf(S()); const mgr = hoMgr() && K.loc === ho; // head office confirms and accepts; the branch pays
  const accs = accBalances().rows.filter((a) => a.used && !a.archived && !a.rider && KC.accLoc(a) === loc);
  const line = (l, v, cls) => '<div class="ho-l' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span><b>' + v + '</b></div>';
  const pays = r.pays.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const exps = r.exps.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const sh = openSheet({ title: locName(loc) + ' · ' + tr('account with') + ' ' + locName(ho), wide: true,
    body: '<div class="ho-sum">' + line('Owed before', F(r.opening)) + line(tr('+ Sales due') + ' (' + r.salesN + ')', F(r.due)) + line('− Expenses accepted', F(r.deducted)) + line(tr('− Paid to') + ' ' + esc(locName(ho)), F(r.paid)) + line('Still owed', F(r.owed), 'tot') + '</div>' +
      (accs.length ? '<h3 class="mt mb">' + tr('Money at') + ' ' + esc(locName(loc)) + '</h3><div class="ho-accs">' + accs.map((a) => '<div><span>' + esc(a.name) + '</span><b class="money">' + money(a.bal, a.currency) + '</b></div>').join('') + '</div>' : '') +
      '<h3 class="mt mb">' + tr('Payments to') + ' ' + esc(locName(ho)) + '</h3>' + '<p class="tiny muted mb">' + (K.loc === loc ? esc(locName(loc)) + ' ' + tr('records each payment it sends;') + ' ' + esc(locName(ho)) + ' ' + tr('confirms it when the money arrives.') : K.loc === ho ? tr('Confirm each payment when the money has arrived. The branch records its payments itself.') : '') + '</p>' + (pays.length ? '<div class="tw"><table class="t"><tbody>' + pays.map((m) => '<tr><td>' + fmtDate(m.date) + '</td><td>' + esc((accGet(m.fromId) || {}).name || '') + ' → ' + esc((accGet(m.toId) || {}).name || '') + (m.ref ? '<div class="tiny muted">' + esc(m.ref) + '</div>' : '') + '</td><td class="r"><b>' + F(num(m.hoAmount ?? m.sent)) + '</b></td><td class="r">' + (m.hoConfirmed ? '<span class="badge ok">Received</span>' : mgr ? '<button class="btn sm pri" data-a="hoConfirm" data-id="' + esc(m.id) + '" data-loc="' + esc(loc) + '">Confirm</button>' : '<span class="badge warn">' + tr('Waiting for') + ' ' + esc(locName(ho)) + '</span>') + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="small muted">None yet.</p>') +
      '<h3 class="mt mb">' + tr('Expenses at') + ' ' + esc(locName(loc)) + '</h3>' + (exps.length ? '<p class="tiny muted mb">' + (mgr ? tr('Tick the ones') + ' ' + esc(locName(ho)) + ' ' + tr('accepts to take off what the branch owes.') : 'Head office decides which ones are taken off what the branch owes.') + '</p><div class="tw"><table class="t"><tbody>' + exps.slice(0, 50).map((e) => '<tr><td>' + fmtDate(e.date) + '</td><td>' + esc(e.description || e.category || '') + '</td><td class="r">' + F(num(e.amount)) + '</td><td class="r">' + (mgr ? '<label class="toggle sm"><input type="checkbox" data-hoexp="' + esc(e.id) + '" data-loc="' + esc(loc) + '"' + (e.hoDeduct ? ' checked' : '') + '><span>Deduct</span></label>' : e.hoDeduct ? '<span class="badge ok">Deducted</span>' : '<span class="tiny muted">Not deducted</span>') + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="small muted">None.</p>'),
    foot: '<button class="btn grow" data-a="sheetClose">Close</button>' + (canMove() && K.loc === loc ? '<button class="btn pri grow" data-a="hoPay" data-loc="' + esc(loc) + '">' + ic('plus', 'sm') + tr('Payment to') + ' ' + esc(locName(ho)) + '</button>' : '') });
  sh.addEventListener('change', async (e) => { const c = e.target.closest('[data-hoexp]'); if (!c) return; if (K.loc !== ho) { c.checked = !c.checked; return toast(tr('Head office decides this. Switch to') + ' ' + locName(ho) + ' ' + tr('at the top'), true); } const x = byId('expenses', c.dataset.hoexp); if (!x) return; c.disabled = true;
    if (await save('expenses', Object.assign({}, x, { hoDeduct: c.checked, hoBy: K.me.name || '', hoAt: new Date().toISOString() }))) { closeSheet(); A.hoBranch({ dataset: { id: loc } }); scheduleRender(); } else c.disabled = false; });
};
A.hoConfirm = async (el) => { const m = byId('moves', el.dataset.id); if (!m) return; if (K.loc !== KC.hoOf(S())) return toast(tr('Head office confirms the money it received. Switch to') + ' ' + locName(KC.hoOf(S())) + ' ' + tr('at the top'), true); el.disabled = true; if (await save('moves', Object.assign({}, m, { hoConfirmed: { by: K.me.name || '', byId: K.me.id || '', at: new Date().toISOString() } }))) { closeSheet(); A.hoBranch({ dataset: { id: el.dataset.loc } }); scheduleRender(); toast('Confirmed'); } else el.disabled = false; };
/** a branch sends money to head office: a move from one of its accounts to one of head office's, in the main currency */
A.hoPay = (el) => {
  const loc = el.dataset.loc; const ho = KC.hoOf(S()); const base = baseCode(); const r = hoAcc(loc);
  if (K.loc !== loc) return toast(tr('The branch records what it pays. Switch to') + ' ' + locName(loc) + ' ' + tr('at the top'), true);
  const list = accBalances().rows.filter((a) => !a.archived && a.currency === base);
  const from = list.filter((a) => KC.accLoc(a) === loc), to = list.filter((a) => KC.accLoc(a) === ho || (KC.accLoc(a) === '' && a.kind === 'bank'));
  if (!from.length) return toast('Add an account at ' + locName(loc) + ' first (Financials → Accounts)', true);
  if (!to.length) return toast('Add an account at ' + locName(ho) + ' first (Financials → Accounts)', true);
  const o = (xs) => xs.map((a) => '<option value="' + esc(a.id) + '">' + esc(a.name) + ' · ' + esc(fmt(a.bal)) + '</option>').join('');
  const sh = openSheet({ title: tr('Payment to') + ' ' + locName(ho),
    body: '<p class="small muted mb">' + esc(locName(loc)) + ' ' + tr('still owes') + ' <b>' + F(r.owed) + '</b>.</p><div class="grid2">' + field('Amount', inp('amt', r.owed > 0 ? Math.round(r.owed) : '', 'inputmode="decimal"')) + field('Date', inp('date', todayStr(), 'type="date"')) +
      field('From', '<select class="inp" name="fromId">' + o(from) + '</select>') + field('To', '<select class="inp" name="toId">' + o(to) + '</select>') + '</div>' + field('Reference (optional)', inp('ref', '', 'placeholder="Transaction ID, receipt no."')),
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="hoGo">Save</button>' });
  $('#hoGo', sh).onclick = async (e) => {
    const v = formVals(sh); const amt = Math.round(num(v.amt) * 100) / 100; if (!(amt > 0)) return toast('Type the amount', true);
    const doc = { id: uid('mv_'), at: new Date().toISOString(), date: v.date || todayStr(), fromId: v.fromId, toId: v.toId, sent: amt, fee: 0, ref: String(v.ref || '').trim(), note: tr('Paid to') + ' ' + locName(ho), ho: true, hoLoc: loc, hoAmount: amt, by: K.me.name || '' };
    const bad = KC.moveCheck(doc, accAll(), KC.openingMoney(K.raw, S()).date); if (bad) return toast(bad, true);
    e.target.disabled = true; if (await save('moves', doc)) { closeSheet(); closeSheet(); A.hoBranch({ dataset: { id: loc } }); scheduleRender(); toast(tr('Saved') + ' · ' + locName(ho) + ' ' + tr('confirms it when the money arrives')); } else e.target.disabled = false;
  };
};
