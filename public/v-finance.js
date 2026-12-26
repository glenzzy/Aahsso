/* Aahsso — Financials: one page for the money of the whole business (every module).
   Summary · Transactions (the cash ledger) · Cash Flow (periods as columns) · Profit & Loss · Capital Structure.
   Everything reads KC.cashLedger (sales, supplier bills, expenses incl. salaries, claims, equipment, capital & loans),
   so the tabs always agree; the starting capital gives the opening cash. */

const FIN_TABS = [['summary', 'Summary', 'reports'], ['networth', 'Net worth', 'reports'], ['accounts', 'Accounts', 'reports'], ['daycash', 'Cash handover', 'reports'], ['transactions', 'Transactions', 'reports'], ['cashflow', 'Cash Flow', 'reports'], ['pl', 'Profit & Loss', 'reports'], ['capital', 'Capital Structure', 'capital']];
const finTabs = () => FIN_TABS.filter((t) => (t[0] === 'networth' ? can('reports') && seeCost() : t[0] === 'accounts' ? can('reports') || can('capital') || can('handover') : can(t[2])));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const finLedger = () => KC.cashLedger(K.raw, S());
const sgn = (v, cls) => { const r = Math.round(v); if (!r) return '<span class="fz">–</span>'; return '<span' + (cls ? ' class="' + (r < 0 ? 'f-neg' : 'f-pos') + '"' : '') + '>' + (r < 0 ? '−' : '') + fmt(Math.abs(r)) + '</span>'; };

VIEWS.finance = {
  render() {
    const tabs = finTabs(); if (!tabs.length) return '<div class="card pad">You do not have access to the financials.</div>';
    let tab = K.ui.finTab; if (!tabs.some((t) => t[0] === tab)) tab = tabs[0][0];
    const op = byId('capital', 'opening');
    let html = '<div class="cap-head"><div><h2>Financials</h2><div class="hint">Income, expenses, cash flow and capital — for the whole business</div></div><div class="row">' +
      '<button class="btn tour-btn" data-a="finGuide"><span class="tour-q" aria-hidden="true">?</span>How it works</button>' +
      (can('capital') && tab === 'capital' ? (op ? '' : '<button class="btn desk-only" data-a="capOpening">' + ic('wallet', 'sm') + 'Starting capital</button>') + '<button class="btn pri" data-a="capNew">' + ic('plus', 'sm') + 'Record entry</button>' : '') + '</div></div>';
    if (!op && can('capital')) html += '<div class="cap-cta"><div class="cap-cta-i">' + ic('wallet') + '</div><div class="grow"><b>Set your starting position</b><div class="tiny muted">The money you had in each account — cash, bank, mobile money, at home or abroad, in any currency — when you started with Aahsso. The cash flow and your net worth start from it.</div></div><button class="btn pri" data-a="capOpening">Set up</button></div>';
    html += '<div class="cap-tabs fin-tabs mb">' + tabs.map(([k, l]) => '<button class="' + (tab === k ? 'on' : '') + '" data-a="finTab" data-v="' + k + '">' + l + '</button>').join('') + '</div>';
    if (tab === 'summary') html += finSummary();
    else if (tab === 'networth') html += finNetWorth();
    else if (tab === 'accounts') html += finAccounts();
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
  const net = st.profit - expT - losses - at.depreciation + at.gain - interest; const seeC = seeCost();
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
    (() => { const by = {}, n = {}; live.filter((x) => x.src === 'sales').forEach((x) => { by[x.account] = (by[x.account] || 0) + x.dir * x.amount; if (x.dir > 0 && x.key === 'sales') n[x.account] = (n[x.account] || 0) + 1; });
      const all = FIN_CHANNELS.reduce((a, [k]) => a + (by[k] || 0), 0);
      return FIN_CHANNELS.map(([k, l, tone]) => finCard(l, F(by[k] || 0), (n[k] || 0) + ' payment' + (n[k] === 1 ? '' : 's') + (all > 0 ? ' · ' + Math.round((by[k] || 0) / all * 100) + '% of sales money' : ''), tone, 'wallet')).join(''); })() + '</div>';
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
    (seeC ? rpCard('Profit for the period', finMiniPL(st, expT, losses, at, interest, net)) : '') + '</div>';
  return h;
}
/** how customers pay: the three channels shown everywhere in Financials */
const FIN_CHANNELS = [['Cash', 'Cash', 'emerald'], ['MTN MoMo', 'MTN MoMo', 'mtn'], ['Orange Money', 'Orange Money', 'om']];
const finCard = (l, v, s, tone, icon) => '<div class="fin-card t-' + tone + '"><div class="fin-ci">' + ic(icon, 'sm') + '</div><div class="fin-cl">' + l + '</div><div class="fin-cv money">' + v + '</div><div class="fin-cs">' + s + '</div></div>';
const finAccCls = (k, a) => ({ Cash: 'a-cash', 'MTN MoMo': 'a-mtn', 'Orange Money': 'a-om', Bank: 'a-bank' })[k] || (a && { cash: 'a-cash', bank: 'a-bank', mobile: a.provider === 'MTN MoMo' ? 'a-mtn' : a.provider === 'Orange Money' ? 'a-om' : 'a-other' }[a.kind]) || 'a-other';
function finMiniPL(st, expT, losses, at, interest, net) {
  return [['Sales', st.revenue], ['− Cost of goods sold', -(st.cogs - (st.cooked || 0))], ...(st.cooked ? [['− Ingredients cooked', -st.cooked]] : []), ['= Gross profit', st.profit, 1], ['− Expenses', -expT], ['− Stock losses', -losses], ...(at.depreciation ? [['− Depreciation', -at.depreciation]] : []), ...(at.gain ? [['+ Gain on equipment sold', at.gain]] : []), ...(interest ? [['− Loan interest', -interest]] : []), ['= Net profit', net, 1]]
    .map(([l, v, b]) => '<div class="row between cl' + (b ? ' b' : '') + '"><span>' + l + '</span><span class="money' + (b && v < 0 ? ' f-neg' : '') + '">' + F(v) + '</span></div>').join('');
}

/* ================= Transactions: the cash ledger ================= */
const FIN_GROUP = { in: ['Income', 'g-in'], out: ['Expense', 'g-out'], inv: ['Investing', 'g-inv'], fin: ['Financing', 'g-fin'], mv: ['Transfer', 'g-mv'] };
/** What a customer's money was for: 'sale' (paid at the till), 'debt' (a sale from an earlier day, or a payment
 * added after the sale was made, even the same day), 'advance' (items not picked up yet), 'tip', 'refund'; '' if
 * the line is not a sale payment. One rule for the Transactions table and the Cash handover. */
function salePayKind(x) {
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
    (rows.length ? rows.map((x) => '<tr' + (x.src === 'sales' && byId('sales', x.id) ? ' class="fin-click" data-a="openSale" data-id="' + x.id + '" title="Open the sale"' : '') + '><td class="nw">' + fmtDate(x.date) + '</td><td><span class="fin-g ' + FIN_GROUP[x.section][1] + '">' + FIN_GROUP[x.section][0] + '</span></td><td class="nw">' + (x.kind ? '<span class="fin-k ' + PAY_KIND[x.kind][1] + '">' + PAY_KIND[x.kind][0] + '</span>' : '<span class="tiny muted">' + esc(KC.cfRow(x.key)[1]) + '</span>') + '</td><td><div class="fin-d">' + esc(x.label) + '</div><div class="tiny muted">' + (x.kind === 'debt' || x.kind === 'advance' ? '<span>Sold</span> ' + esc(fmtDate(saleDate(byId('sales', x.id)))) : esc(KC.cfRow(x.key)[1])) + (x.ref && x.ref !== (byId('sales', x.id) || {}).no ? ' · ' + esc(x.ref) : '') + '</div></td><td>' + esc(x.who || '—') + '</td><td class="nw"><span class="fin-acc"><i class="' + finAccCls(x.account, accGet(x.accId)) + '"></i>' + esc(x.account) + '</span></td><td class="r money f-pos">' + (x.dir > 0 ? fmt(Math.round(x.amount)) + finOwn(x) : '<span class="fz">–</span>') + '</td><td class="r money f-neg">' + (x.dir < 0 ? fmt(Math.round(x.amount)) + finOwn(x) : '<span class="fz">–</span>') + '</td></tr>').join('')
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

/* ================= Cash handover: the day's money, account by account =================
 * Income (sales by channel, debts paid, advances) − expenses = balance; then for each account (Cash, MTN MoMo,
 * Orange Money…): brought forward from the day before + money in − spent − withdrawn = balance at the end of the day.
 * Everything comes from the cash ledger, so it always agrees with the Summary, Transactions and Cash Flow. */
/** the places whose own money can be counted apart: shown as a choice when there is more than one */
function dcPlaces() { const ps = placeList(); return ps.length > 1 ? ps : []; }
function dayCash(d, loc) {
  loc = loc || ''; const ids = loc ? new Set(accAll().filter((a) => KC.accLoc(a) === loc).map((a) => a.id)) : null;
  const L = finLedger(); const today = L.filter((x) => x.date === d && (!ids || ids.has(x.accId)));
  const pos = (asOf) => { if (!ids) return KC.cashPosition(K.raw, S(), asOf).accounts; const o = {}; KC.cashPosition(K.raw, S(), asOf).rows.forEach((r) => { if (ids.has(r.id) && (r.n || r.opening || Math.abs(r.book) > 0.005)) o[r.name] = (o[r.name] || 0) + r.book; }); return o; };
  const b4 = pos(KC.addDays(d, -1)), end = pos(d);
  // a payment on a sale: paid at the till, a debt (a sale from an earlier day, or a payment added after the sale
  // was made, even the same day), or an advance (items not picked up yet)
  const kind = (x) => { const k = salePayKind(x); return k === 'tip' ? 'tips' : k === 'debt' || k === 'advance' ? k : 'sales'; };
  const inc = { sales: {}, debt: 0, advance: 0, tips: 0 }; const acc = {};
  const A_ = (k) => (acc[k] = acc[k] || { k, bf: num(b4[k]), today: 0, other: 0, spent: 0, out: 0, end: num(end[k]) });
  const outs = {}, drawn = {};
  today.forEach((x) => {
    const a = A_(x.account);
    if (x.dir > 0) {
      if (x.src === 'sales') { const t = kind(x); if (t === 'sales') inc.sales[x.account] = (inc.sales[x.account] || 0) + x.amount; else inc[t] += x.amount; a.today += x.amount; }
      else a.other += x.amount;
    } else if (x.key === 'drawing' || x.key === 'moveOut') a.out += x.amount;
    else { a.spent += x.amount; const lab = String(x.key).startsWith('exp:') ? (x.label && x.label !== KC.cfRow(x.key)[1] ? KC.cfRow(x.key)[1] + ' — ' + x.label : KC.cfRow(x.key)[1]) : KC.cfRow(x.key)[1]; const k = x.src === 'expenses' ? 'e|' + x.id : lab + '|' + x.account; (outs[k] = outs[k] || { label: lab, account: x.account, amount: 0, src: x.src, id: x.id }).amount += x.amount; }
    if (x.key === 'drawing') { (drawn[x.id] = drawn[x.id] || { label: x.who ? 'Withdrawal — ' + x.who : 'Withdrawal', account: x.account, amount: 0, id: x.id }).amount += x.amount; }
    if (x.key === 'moveOut') { (drawn['mv' + x.id] = drawn['mv' + x.id] || { label: x.label || 'Moved', account: x.account, amount: 0, id: x.id }).amount += x.amount; }
  });
  if (!loc || loc === 'main') FIN_CHANNELS.forEach(([k]) => A_(k)); else accAll().filter((a) => ids.has(a.id) && !a.archived).forEach((a) => A_(a.name)); Object.keys(end).forEach((k) => { if (Math.round(num(end[k])) || Math.round(num(b4[k]))) A_(k); });
  const salesT = Object.values(inc.sales).reduce((a, v) => a + v, 0); const income = salesT + inc.debt + inc.advance + inc.tips;
  const expenses = Object.values(outs).sort((a, b) => b.amount - a.amount); const expT = expenses.reduce((a, e) => a + e.amount, 0);
  const order = FIN_CHANNELS.map(([k]) => k); const accounts = Object.values(acc).sort((a, b) => (order.indexOf(a.k) + 1 || 9) - (order.indexOf(b.k) + 1 || 9));
  accounts.forEach((a) => { a.total = a.bf + a.today + a.other; });
  const chans = !loc || loc === 'main' ? FIN_CHANNELS.map(([k, l]) => [k, l]) : accAll().filter((a) => ids.has(a.id) && !a.archived).map((a) => [a.name, a.name]); // a shop's sales lines are its own till and wallets
  return { d, loc, chans, place: loc ? (placeGet(loc) || {}).name || '' : '', inc, salesT, income, expenses, expT, accounts, withdrawals: Object.values(drawn), onHand: accounts.reduce((s, a) => s + a.end, 0), since: KC.openingCash(K.raw, S()).date };
}
const dcRow = (l, v, cls) => '<div class="row between cl' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span><b class="money' + (v < -0.5 ? ' f-neg' : '') + '">' + F(v) + '</b></div>';
const dcLoc = () => { const ps = dcPlaces(); const v = K.ui.dcLoc !== undefined ? K.ui.dcLoc : can('allLocations') || !K.loc ? '' : K.loc; return ps.some((p) => p.id === v) ? v : ''; };
function finDayCash() {
  const d = K.ui.dcDate || todayStr(); const c = dayCash(d, dcLoc()); const ps = dcPlaces();
  let h = '<div class="fin-bar">' + (ps.length ? '<select class="inp dc-loc" data-c="dcLoc" aria-label="Place">' + (can('allLocations') || !K.loc ? '<option value="">All places</option>' : '') + ps.filter((p) => can('allLocations') || !K.loc || p.id === K.loc).map((p) => '<option value="' + esc(p.id) + '"' + (p.id === c.loc ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' : '') + '<div class="fin-step"><button class="icon-btn" data-a="dcStep" data-d="-1" aria-label="Previous day">' + ic('chev', 'sm rot180') + '</button><input type="date" class="inp" value="' + d + '" data-c="dcDate" aria-label="Day"><button class="icon-btn" data-a="dcStep" data-d="1" aria-label="Next day"' + (d >= todayStr() ? ' disabled' : '') + '>' + ic('chev', 'sm') + '</button></div>' +
    '<button class="btn" data-a="dcCopy">' + ic('copy', 'sm') + 'Copy for WhatsApp</button></div>';
  const rec = [
    can('expenses') ? '<button class="btn" data-a="expEdit" data-d="' + d + '">' + ic('wallet', 'sm') + 'Expense</button>' : '',
    can('payments') ? '<button class="btn" data-a="dcPayIn" data-d="' + d + '" data-k="debt">' + ic('dl', 'sm') + 'Debt payment</button><button class="btn" data-a="dcPayIn" data-d="' + d + '" data-k="advance">' + ic('dl', 'sm') + 'Advance</button>' : '',
    can('capital') ? '<button class="btn" data-a="dcCap" data-d="' + d + '" data-t="drawing">' + ic('up', 'sm') + 'Withdrawal</button><button class="btn" data-a="dcCap" data-d="' + d + '" data-t="injection">' + ic('plus', 'sm') + 'Money put in</button>' : '',
  ].join('');
  if (rec) h += '<div class="dc-rec card pad mb"><div class="dc-rec-l"><b>Record for ' + esc(fmtDate(d)) + '</b><span class="tiny muted">Sales come from the till; record everything else here.</span></div><div class="row wrap gap6">' + rec + '</div></div>';
  if (!c.since && can('capital')) h += '<div class="hint mb">Set your <a href="#" data-a="capOpening">starting capital</a> so the amounts brought forward (B/F) start from the right balance.</div>';
  // income · expenses · overall
  h += '<div class="dc-grid">' +
    '<section class="card pad dc-card"><h3 class="mb">Income</h3>' + c.chans.map(([k, l]) => dcRow('Sales ' + esc(l), c.inc.sales[k] || 0)).join('') +
      Object.keys(c.inc.sales).filter((k) => !c.chans.some(([x]) => x === k)).map((k) => dcRow('Sales ' + esc(k), c.inc.sales[k])).join('') +
      dcRow('Sales total', c.salesT, 'b dc-sub') + dcRow('Debt payments', c.inc.debt) + dcRow('Advances', c.inc.advance) + (c.inc.tips ? dcRow('Tips (for staff)', c.inc.tips) : '') + dcRow('Total income', c.income, 'b dc-tot') + '</section>' +
    '<section class="card pad dc-card"><h3 class="mb">Expenses</h3>' + (c.expenses.length ? c.expenses.map((e) => dcRow(esc(e.label) + ' <span class="tiny muted">· ' + esc(e.account) + '</span>', e.amount, e.src === 'expenses' && can('expenses') ? 'dc-link" data-a="expEdit" data-id="' + esc(e.id) : '')).join('') : '<div class="muted small cl">Nothing paid out.</div>') + dcRow('Total expenses', c.expT, 'b dc-tot') +
      (c.withdrawals.length ? '<div class="dc-wd">' + c.withdrawals.map((w) => dcRow(esc(w.label) + ' <span class="tiny muted">· ' + esc(w.account) + '</span>', w.amount, can('capital') ? 'dc-link" data-a="capEntry" data-id="' + esc(w.id) : '')).join('') + '</div>' : '') + '</section>' +
    '<section class="card pad dc-card"><h3 class="mb">Overall summary</h3>' + dcRow('Income', c.income) + dcRow('Expenses', c.expT) + dcRow('Balance', c.income - c.expT, 'b dc-tot') + '</section></div>';
  // each account: B/F → balance
  h += '<h3 class="mb mt2">Cash & mobile money balance</h3><div class="dc-grid">' + c.accounts.map((a) => '<section class="card pad dc-card"><div class="row between mb"><span class="fin-acc b"><i class="' + finAccCls(a.k) + '"></i>' + esc(a.k) + '</span></div>' +
    dcRow('Brought forward (B/F)', a.bf) + dcRow('In today', a.today) + (a.other ? dcRow('Other money in', a.other) : '') + dcRow('Total', a.total, 'b dc-sub') + dcRow('Spent', a.spent) + dcRow('Withdrawal', a.out) + dcRow('Balance', a.end, 'b dc-tot') + '</section>').join('') +
    '<section class="card pad dc-card dc-all"><h3 class="mb">Money on hand</h3>' + c.accounts.map((a) => dcRow('<span class="fin-acc"><i class="' + finAccCls(a.k) + '"></i>' + esc(a.k) + '</span>', a.end)).join('') + dcRow('Total', c.onHand, 'b dc-tot') + '</section></div>';
  // the team's handovers for the day
  if (has('cashHandover') && typeof hoRowsFor === 'function') { const rows = hoRowsFor(d); h += '<h3 class="mb mt2">Staff handovers · ' + esc(fmtDate(d)) + '</h3>' + (rows.length ? hoTable(rows, d) : '<div class="card pad muted small">Nobody collected money on this day.</div>'); }
  return h;
}
function dayCashText(c) {
  const L = (l, v) => l + ' = ' + F(v); const B = (l, v) => '*' + l + ' = ' + F(v) + '*';
  const t = ['*Cash report — ' + fmtDate(c.d) + (c.place ? ' · ' + c.place : S().businessName ? ' · ' + S().businessName : '') + '*', '', '*Income*']
    .concat(c.chans.map(([k, l]) => L('Sales ' + l, c.inc.sales[k] || 0)), [L('Sales total', c.salesT), L('Debt payments', c.inc.debt), L('Advances', c.inc.advance)], c.inc.tips ? [L('Tips (for staff)', c.inc.tips)] : [], [B('Total', c.income), '', '*Expenses*'])
    .concat(c.expenses.map((e) => L(e.label + ' (' + e.account + ')', e.amount)), [B('Total', c.expT), '', '*Overall summary*', 'Income: ' + F(c.income), 'Expenses: ' + F(c.expT), '*Balance: ' + F(c.income - c.expT) + '*']);
  c.accounts.forEach((a) => { t.push('', '*' + a.k + '*', a.k + ' B/F: ' + F(a.bf), a.k + ' today: ' + F(a.today)); if (a.other) t.push('Other money in: ' + F(a.other)); t.push(a.k + ' total: ' + F(a.total), 'Spent: ' + F(a.spent), 'Withdrawal: ' + F(a.out), '*' + a.k + ' balance: ' + F(a.end) + '*'); });
  t.push('', '*Money on hand*'); c.accounts.forEach((a) => t.push(a.k + ': ' + F(a.end))); t.push('*Total: ' + F(c.onHand) + '*');
  return t.join('\n');
}
A.dcStep = (el) => { const d = KC.addDays(K.ui.dcDate || todayStr(), num(el.dataset.d)); K.ui.dcDate = d > todayStr() ? todayStr() : d; render(true); };
CH.dcDate = (el) => { K.ui.dcDate = el.value || todayStr(); render(true); };
A.dcCopy = () => copyText(dayCashText(dayCash(K.ui.dcDate || todayStr(), dcLoc())));
CH.dcLoc = (el) => { K.ui.dcLoc = el.value; render(true); };

/* record from the Cash handover tab: a customer paying a debt or an advance on an order, on the chosen day */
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
      (adv && can('sell') ? '<button class="btn block mt" data-a="go" data-r="sell">' + ic('plus', 'sm') + 'New order with a deposit</button>' : ''),
    foot: '<button class="btn grow" data-a="sheetClose">Close</button>' });
  const q = $('#dcQ', sh); if (q) q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); $$('#dcL [data-q]', sh).forEach((b) => b.classList.toggle('hide', !!t && !b.dataset.q.includes(t))); });
};
A.dcCap = (el) => { while (K.sheets.length) closeSheet(); capEntryModal(el.dataset.t, { date: el.dataset.d }); };

/** account names for the filters: the ones money went through, and the one chosen */
function finAccNames(keep) { const names = []; accBalances().rows.forEach((r) => { if ((r.n || r.opening || r.id === 'cash') && !names.includes(r.name)) names.push(r.name); }); if (keep && !names.includes(keep)) names.push(keep); return names; }
/** under a home-currency amount: what it was in the account's own currency ("$100.00") */
const finOwn = (x) => (x.cur && x.cur !== baseCode() ? '<div class="tiny muted">' + money(x.camt, x.cur) + '</div>' : '');
