/* Aahsso — dashboard, customers, reports, expenses, settings, backup */

/* ---------- metrics helpers ---------- */
function periodStats(pred, list) { // list: these sales instead of the ones of the place picked
  const src = list || (K.route === 'reports' && K.ui.repLoc ? repSales() : visibleSales());
  const live = src.filter((s) => !s.opening && pred(saleDate(s)) && K.C.saleX[s.id].status !== 'cancelled'); // a debt from before the start is not a sale
  const r = { n: live.length, revenue: 0, cogs: 0, profit: 0, items: 0, collected: 0, byMethod: {}, owed: 0 };
  live.forEach((s) => { const x = K.C.saleX[s.id]; r.revenue += x.net; r.cogs += x.cogs; r.profit += x.profit; r.owed += Math.max(0, x.balance); (s.lines || []).forEach((l) => (r.items += num(l.qty))); });
  const got = (m, a) => { r.collected += a; r.byMethod[m] = (r.byMethod[m] || 0) + a; };
  if (can('salesAll')) (K.raw.deposits || []).forEach((d) => { if (d.deleted || (K.route === 'reports' && K.ui.repLoc && (d.locationId || 'main') !== K.ui.repLoc)) return; if (!d.opening && pred(d.date)) got(d.method, num(d.amount)); (d.refunds || []).forEach((x) => { if (pred(x.date)) got(x.method, -num(x.amount)); }); }); // money left in advance
  src.forEach((s) => (s.payments || []).forEach((p) => { if (p.method !== KC.ADVANCE && pred(p.date)) { r.collected += num(p.amount); r.byMethod[p.method] = (r.byMethod[p.method] || 0) + num(p.amount); } }));
  return r;
}
const receivables = () => visibleSales().reduce((a, s) => { const x = K.C.saleX[s.id]; return a + (x.status !== 'cancelled' ? Math.max(0, x.balance) : 0); }, 0);

/* ---------- dashboard ---------- */
/* ---------- home: 4 numbers, one "to do" list, recent sales ---------- */
/** Everything that needs someone to act, as short rows. level: bad (red) / warn (amber) / info (teal). */
function homeTodos() {
  const t = todayStr(); const w = num(S().expiryWarnDays) || 60, low = num(S().lowStock) || 3; const out = [];
  const add = (level, icon, title, detail, attrs) => out.push({ level, icon, title, detail, attrs });
  if ((can('sell') || can('payments')) && has('onlineShop')) { const o = newOrders(); if (o.length) add('info', 'sell', o.length + ' online order' + (o.length === 1 ? '' : 's') + ' to confirm', F(o.reduce((a, x) => a + num(x.subtotal), 0)), 'data-a="go" data-r="orders"'); }
  if (can('containers')) { // containers: customs money to prepare, dates that passed, no arrival date
    const go = (L) => (L.length === 1 ? 'data-a="openShip" data-id="' + L[0].s.id + '"' : 'data-a="go" data-r="ship"'); const nm = (L) => L.slice(0, 3).map((o) => shipName(o.s.id)).join(', ');
    const L = K.raw.shipments.filter((s) => KC.stepOf(s.status) < 2 && shipAtPlace(s)).map((s) => ({ s, d: KC.shipDates(s, t) })); const c = (n) => n + ' ' + tr(n === 1 ? 'container' : 'containers') + ' ';
    const over = L.filter((o) => o.d.arriveOver), soon = L.filter((o) => o.d.left !== null && o.d.left <= 5), sail = L.filter((o) => o.d.sailOver), none = L.filter((o) => KC.stepOf(o.s.status) === 1 && !o.s.eta);
    if (over.length) add('bad', 'ship', c(over.length) + tr('past the ETA, not marked arrived'), nm(over) + ' — ' + tr('mark it arrived, or change its ETA'), go(over));
    if (soon.length) add('warn', 'ship', c(soon.length) + tr('arriving within 5 days'), nm(soon) + ' — ' + tr('prepare the customs and clearing money'), go(soon));
    if (sail.length) add('warn', 'ship', c(sail.length) + tr('past the ETD, not marked sailed'), nm(sail) + ' — ' + tr('mark it on the way, or change its ETD'), go(sail));
    if (none.length) add('info', 'ship', c(none.length) + tr('on the way without an ETA'), nm(none), go(none));
  }
  if (can('containers')) { // bought abroad but in no shipment yet: they can never reach the shop until they are put in one
    const wl = K.raw.lots.filter((l) => (K.C.lotX[l.id] || {}).stage === 'us'); const wu = wl.reduce((a, l) => a + num(l.qty), 0);
    if (wl.length) add('warn', 'ship', fmt(wu) + ' unit' + (wu === 1 ? '' : 's') + ' waiting to ship', 'Put them in a shipment so they can reach the shop', 'data-a="go" data-r="ship"');
  }
  const toSend = !has('delivery') ? [] : visibleSales().filter((s) => KC.isDelivery(s) && s.delivery.status === 'to_send' && !KC.openTrip(s) && K.C.saleX[s.id].status !== 'cancelled');
  if (toSend.length) add('warn', 'ship', toSend.length + ' deliver' + (toSend.length === 1 ? 'y' : 'ies') + ' to send', toSend.slice(0, 2).map((s) => s.delivery.destination).filter(Boolean).join(', '), typeof ridersOn === 'function' && ridersOn() ? 'data-a="go" data-r="deliveries"' : 'data-a="goSales" data-f="deliver"');
  if (typeof riderMoney === 'function' && ridersOn() && riderMoney()) (K.raw.ridercash || []).filter((x) => x.status === 'pending').forEach((x) => add('warn', 'wallet', 'Rider cash to count', x.riderName + ' · ' + F(x.declared), 'data-a="go" data-r="deliveries"'));
  if (can('reminders')) { const od = owingCustomers().filter((o) => o.daysLate > 0); if (od.length) add('bad', 'wa', od.length + ' customer' + (od.length === 1 ? '' : 's') + ' overdue', F(od.reduce((a, o) => a + o.balance, 0)) + ' to collect', 'data-a="go" data-r="reminders"'); }
  const sub = K.info.mode === 'saas' && canBilling() ? K.info.subscription : null;
  if (sub && sub.status === 'trialing' && !sub.planId) { const left = sub.trialEndsAt ? Math.ceil((new Date(sub.trialEndsAt).getTime() - Date.now()) / 864e5) : null; add('info', 'card', 'Choose your plan', left !== null ? 'Free trial: ' + left + ' day' + (left === 1 ? '' : 's') + ' left' : 'Compare plans and features', 'data-a="go" data-r="plans"'); }
  if (sub && ['expired', 'suspended'].includes(sub.status)) add('bad', 'card', sub.status === 'suspended' ? 'Account suspended' : 'Your subscription has ended', 'Choose a plan to keep recording', 'data-a="go" data-r="plans"');
  const tIn = !has('tills') ? [] : (K.raw.tills || []).filter((x) => x.toId === K.me.id && x.status === 'pending');
  tIn.forEach((x) => add('warn', 'wallet', (x.fromName || 'A colleague') + ' is handing you the till', 'Count it and accept', 'data-a="go" data-r="cash"'));
  if (can('hr')) {
    const lr = (K.raw.leaves || []).filter((l) => l.status === 'requested'); if (lr.length) add('info', 'clock', lr.length + ' leave request' + (lr.length === 1 ? '' : 's') + ' to answer', lr.slice(0, 2).map((l) => l.staffName).join(', '), 'data-a="go" data-r="leave"');
    const y = KC.addDays(t, -1); const open = (K.raw.attendance || []).filter((a) => a.date === y && KC.dayState(a, new Date().toISOString(), S()).open);
    if (open.length) add('warn', 'clock', open.length + (open.length === 1 ? ' person' : ' people') + " didn't clock out yesterday", open.map((a) => a.staffName).join(', '), 'data-a="go" data-r="staff"');
    const td = (K.raw.tills || []).filter((x) => x.status === 'disputed'); if (td.length && can('handover')) add('bad', 'wallet', td.length + ' till takeover' + (td.length === 1 ? '' : 's') + ' with a difference', 'Check and close', 'data-a="go" data-r="cash"');
  }
  if (can('handover') && has('cashHandover')) { const pend = K.raw.handovers.filter((h) => h.status === 'submitted'); if (pend.length) add('info', 'wallet', pend.length + ' cash handover' + (pend.length === 1 ? '' : 's') + ' to confirm', '', 'data-a="go" data-r="cash"'); }
  if (can('payments') && !byId('handovers', hoId(t, K.me.id))) { const mine = KC.collectedBy(K.raw, K.me.id, t).total; if (mine) add('info', 'wallet', 'Close your day', 'You collected ' + F(mine) + ' today', 'data-a="go" data-r="cash"'); }
  { // transfers: the receiving branch counts what arrives; a manager settles any difference
    const rq = can('transfers') ? (K.raw.transfers || []).filter((t) => t.status === 'requested' && (t.from || 'main') === K.loc) : [];
    if (rq.length) add('warn', 'ship', rq.length + ' stock request' + (rq.length === 1 ? '' : 's') + ' to answer', [...new Set(rq.map((t) => locName(t.to)))].join(', '), 'data-a="go" data-r="transfers"');
    const arr = (K.raw.transfers || []).filter((t) => t.status === 'in_transit' && (t.to || 'main') === K.loc);
    if (arr.length) add('info', 'ship', arr.length + ' transfer' + (arr.length === 1 ? '' : 's') + ' arriving', 'Count it and receive it at ' + locName(K.loc), 'data-a="go" data-r="transfers"');
    const gp = (K.raw.transfers || []).filter((t) => KC.trState(t) === 'gap').length;
    if (gp && (can('approve') || can('allLocations'))) add('warn', 'alert', gp + ' transfer gap' + (gp === 1 ? '' : 's') + ' to settle', 'Sent and received do not match', 'data-a="go" data-r="transfers"');
  }
  const pick = visibleSales().filter((s) => !KC.isDelivery(s) && !s.delivered && K.C.saleX[s.id].status !== 'cancelled');
  if (pick.length) add('info', 'clock', pick.length + ' order' + (pick.length === 1 ? '' : 's') + ' waiting for pickup', '', 'data-a="goSales" data-f="pickup"');
  if (can('stockView') || can('stockEdit')) {
    const ov = K.raw.products.filter((p) => (K.C.prodX[p.id] || {}).oversold > 0); if (ov.length) add('bad', 'alert', ov.length + ' item' + (ov.length === 1 ? '' : 's') + ' oversold', 'Sold more than in stock — do a stock count', 'data-a="goStock" data-f="problems"');
    const exp = K.raw.lots.filter((l) => { const x = K.C.lotX[l.id]; return x.stage === 'warehouse' && x.available > 0 && l.expiry && daysUntil(l.expiry) <= w; });
    const expired = exp.filter((l) => daysUntil(l.expiry) < 0).length;
    if (expired) add('bad', 'alert', expired + ' batch' + (expired === 1 ? '' : 'es') + ' expired', 'Remove from sale or discount', 'data-a="goStock" data-f="expiring"');
    if (exp.length - expired > 0) add('warn', 'clock', (exp.length - expired) + ' batch' + (exp.length - expired === 1 ? '' : 'es') + ' expiring soon', 'Within ' + w + ' days — sell these first', 'data-a="goStock" data-f="expiring"');
    const lowP = K.raw.products.filter((p) => !p.archived && K.C.prodX[p.id].available > 0 && K.C.prodX[p.id].available <= low);
    if (lowP.length && !isStore()) add('warn', 'stock', lowP.length + ' item' + (lowP.length === 1 ? '' : 's') + ' running low', lowP.slice(0, 2).map((p) => p.name).join(', ') + (lowP.length > 2 ? '…' : ''), 'data-a="goStock" data-f="low"');
  }
  if (has('stockCount')) {
    (K.raw.audits || []).filter((a) => a.status === 'submitted' && a.handover && a.handover.toId === K.me.id && !a.handover.toAcceptedAt).forEach((a) => add('warn', 'users', 'Accept the stock at ' + locName(a.locationId), (a.handover.fromName ? a.handover.fromName + ' hands it to you' : 'Handover count') + ' — check and accept', 'data-a="auditGo" data-id="' + a.id + '"'));
    (K.raw.audits || []).filter((a) => a.status === 'submitted' && a.handover && a.handover.fromId === K.me.id && a.handover.fromPresent !== false && !a.handover.fromAgreedAt && !a.handover.fromDisputedAt).forEach((a) => add('info', 'users', 'Check the handover count at ' + locName(a.locationId), 'Agree or dispute it', 'data-a="auditGo" data-id="' + a.id + '"'));
    if (can('stockEdit')) { const sub = (K.raw.audits || []).filter((a) => a.status === 'submitted'); if (sub.length) add('info', 'check', sub.length + ' stock count' + (sub.length === 1 ? '' : 's') + ' to approve', sub.slice(0, 2).map((a) => locName(a.locationId)).join(', '), 'data-a="go" data-r="audit"'); }
    if (can('audit') || can('stockEdit')) myLocs().forEach((l) => { if (typeof auDue !== 'function') return; const d = auDue(l.id); if (!d.every || d.days > 0) return; if ((K.raw.audits || []).some((a) => a.status === 'draft' && (a.locationId || 'main') === l.id)) return; add(d.days < 0 ? 'bad' : 'warn', 'check', 'Stock count ' + (d.days < 0 ? 'overdue' : 'due today') + ' at ' + l.name, d.days < 0 ? 'Due ' + fmtDate(d.due) + ' — ' + -d.days + ' day' + (d.days === -1 ? '' : 's') + ' late' : d.last ? 'Last count ' + fmtDate(auAt(d.last).slice(0, 10)) : 'Never counted', 'data-a="go" data-r="audit"'); });
  }
  if (can('stockEdit')) { const lp = (K.raw.losses || []).filter((l) => l.status === 'pending'); if (lp.length) add('warn', 'alert', lp.length + ' loss' + (lp.length === 1 ? '' : 'es') + ' to approve', lp.slice(0, 2).map((l) => KC.lossCause(l.cause).label).join(', '), 'data-a="go" data-r="losses"'); }
  if (can('suppliers')) { const od = K.raw.bills.filter((b) => b.status !== 'cancelled' && billX(b).balance > 0.005 && billDue(b) < t); if (od.length) add('warn', 'buy', od.length + ' supplier bill' + (od.length === 1 ? '' : 's') + ' overdue', F(od.reduce((a, b) => a + billX(b).balanceX, 0)), 'data-a="go" data-r="suppliers"'); }
  if (can('assets')) { const due = K.raw.assets.filter((a) => assetDue(a).length); if (due.length) add('warn', 'truck', due.length + ' asset reminder' + (due.length === 1 ? '' : 's'), due[0].name + ': ' + dueText(assetDue(due[0])[0]), 'data-a="go" data-r="assets"'); }
  const rank = { bad: 0, warn: 1, info: 2 }; return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
/* ---------- Getting started: one list of steps, in order ----------
 * The same steps (and the same headings) everywhere: the Home checklist, and the "Next step" banner at the top of
 * every screen until the business is set up. A step is done by doing it; one that does not apply can be skipped. */
const STEP_SKIP = () => 'aahsso-steps-skip-' + ((K.info.tenant && K.info.tenant.id) || '');
const STEP_OFF = () => 'aahsso-steps-off-' + ((K.info.tenant && K.info.tenant.id) || '');
const STEP_REVIEWED = () => 'aahsso-steps-reviewed-' + ((K.info.tenant && K.info.tenant.id) || '');
const setupReviewed = () => { try { return localStorage.getItem(STEP_REVIEWED()) === '1'; } catch (e) { return false; } };
const stepSkipped = () => { try { return JSON.parse(localStorage.getItem(STEP_SKIP()) || '[]'); } catch (e) { return []; } };
/** [{k, title, desc, done, ok (allowed here), act (attributes of the button), route, tab}] */
function setupSteps() {
  const named = S().businessName && S().businessName !== KC.DEFAULT_SETTINGS.businessName; const skip = stepSkipped();
  const resto = typeof isResto === 'function' && isResto();
  const st = [
    { k: 'accounts', title: 'Add your accounts', desc: 'Cash, mobile money and banks, each in its own currency', done: K.raw.accounts.some((x) => !x.deleted), ok: canAccounts() && navOk('finance'), act: 'data-a="goAccounts"', route: 'finance', tab: 'accounts' },
    { k: 'opening', title: 'Set your starting position', desc: 'The money you had in each account when you started with Aahsso', done: !!byId('capital', 'opening'), ok: can('capital') && navOk('finance'), act: 'data-a="capOpening"' },
    { k: 'capital', title: 'Set your capital structure', desc: 'Owners, the money they put in, and any loans', done: !!((K.raw.funders || []).length || (K.raw.loans || []).length), ok: can('capital') && navOk('capital'), act: 'data-a="go" data-r="capital"', route: 'capital' },
    ...(resto ? [
      { k: 'menu', title: 'Add your menu', desc: 'What you serve: price, category and photo', done: rMenu().length > 0, ok: can('menu') && navOk('menu'), act: 'data-a="go" data-r="menu"', route: 'menu' },
      { k: 'floor', title: 'Add your tables', desc: 'Areas and tables, and print their QR codes', done: (K.raw.tables || []).length > 0, ok: can('tables') && navOk('floor'), act: 'data-a="go" data-r="floor"', route: 'floor' },
      { k: 'buy', title: 'Record what you bought', desc: 'The drinks and food in stock', done: K.raw.lots.length > 0, ok: can('purchases') && navOk('buy'), act: 'data-a="go" data-r="buy"', route: 'buy' },
    ] : [
      { k: 'settings', title: 'Add your business details', desc: 'Name, logo and MoMo numbers for receipts', done: named, ok: can('settings'), act: 'data-a="go" data-r="settings"', route: 'settings' },
      { k: 'buy', title: 'Record what you bought', desc: (isStore() ? 'Supplier, items and price' : 'Seller, items and tax') + ' — from a receipt or an Excel list', done: K.raw.lots.length > 0, ok: can('purchases') && navOk('buy'), act: 'data-a="go" data-r="buy"', route: 'buy' },
      { k: 'ship', title: 'Put it in a shipment', desc: 'Container, loading and shipping costs', done: K.raw.shipments.length > 0, ok: can('containers') && navOk('ship'), act: 'data-a="go" data-r="ship"', route: 'ship' },
      { k: 'receive', title: 'Receive it locally', desc: 'Customs, unloading and prices', done: K.raw.shipments.some((x) => stIdx(x.status) >= 5), ok: can('containers') && navOk('receive'), act: 'data-a="go" data-r="receive"', route: 'receive' },
      { k: 'sell', title: 'Start selling', desc: 'At the shop, by phone or online', done: visibleSales().length > 0, ok: can('sell') && navOk('sell'), act: 'data-a="go" data-r="sell"', route: 'sell' },
    ]),
  ].filter((x) => x.ok);
  // last: look over everything once, then carry on with the app
  if (st.length) st.push({ k: 'review', title: 'Review your setup', desc: 'Check that everything is ready, then carry on', done: setupReviewed(), ok: true, act: 'data-a="setupReview"' });
  st.forEach((x) => { x.skipped = !x.done && skip.includes(x.k); });
  return st;
}
/** the next step, or null when everything is done (or the guide was put away) */
function nextStep() {
  if (K.info.supportView || !K.member) return null;
  try { if (localStorage.getItem(STEP_OFF()) === '1') return null; } catch (e) { }
  const st = setupSteps(); const i = st.findIndex((x) => !x.done && !x.skipped); if (i < 0) return null;
  return Object.assign({ n: i + 1, of: st.length, steps: st }, st[i]);
}
/** "Next step" at the top of every screen (not on Home while its own checklist shows).
 *  It shows the step to do now, or an earlier one the user went back to (K.ui.stepView): Previous and Next walk
 *  through every step, done or not, so a finished step can always be looked at again. */
function nextBanner() {
  const x = nextStep(); if (!x || planGate()) return '';
  if (K.route === 'home' && !K.raw.products.length && can('purchases')) return '';
  const st = x.steps; const pend = x.n - 1;
  let at = pend; const vi = K.ui.stepView ? st.findIndex((s) => s.k === K.ui.stepView) : -1;
  if (vi >= 0 && vi < pend) at = vi; else K.ui.stepView = null;
  const cur = st[at]; const browsing = at < pend;
  const here = cur.route && cur.route === K.route && (!cur.tab || K.ui.finTab === cur.tab);
  const done = st.filter((s) => s.done).length; const pct = Math.round(done / x.of * 100);
  const before = at > 0 ? st[at - 1] : null; // Previous: the step just before, done or not
  const after = browsing ? st[at + 1] : st.slice(at + 1).find((s) => !s.done && !s.skipped);
  const state = cur.done ? ' · <span class="nx-ok">' + ic('check', 'sm') + 'done</span>' : cur.skipped ? ' · <span>skipped</span>' : here ? ' · <span>you’re on it</span>' : '';
  const ring = '<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" class="nx-r0"/><circle cx="18" cy="18" r="15.5" class="nx-r1" stroke-dasharray="' + (pct * 0.974).toFixed(1) + ' 100"/></svg>';
  // left: the step shown (tap it to open it) · right: ‹ Previous · what comes next · Next ›
  return '<div class="nx-bar" role="navigation" aria-label="Getting started"><div class="nx-ring" role="img" aria-label="' + done + ' / ' + x.of + '" title="' + done + ' / ' + x.of + '">' + ring + '</div>' +
    '<div class="grow nx-t"><div class="nx-k"><span>Step ' + (at + 1) + ' of ' + x.of + '</span>' + state + '</div>' +
      (here ? '<b>' + esc(cur.title) + '</b>' : '<button type="button" class="nx-now" ' + cur.act + '>' + esc(cur.title) + ic('chev', 'sm') + '</button>') + '</div>' +
    '<div class="nx-nav">' + (before ? '<button type="button" class="btn sm nx-prev" data-a="stepBack" data-k="' + before.k + '" title="Back to: ' + esc(before.title) + '">' + ic('chev', 'sm nx-flip') + 'Previous</button>' : '') +
      '<div class="nx-nt"><span>' + (after ? 'Next step' : 'Last step') + '</span>' + (after ? '<b>' + esc(after.title) + '</b>' : '') + '</div>' +
      '<button type="button" class="btn sm pri" data-a="stepNext" data-k="' + cur.k + '">' + (after ? 'Next' : cur.k === 'review' ? 'Review' : 'Finish') + ic('chev', 'sm') + '</button></div>' +
    '<button class="icon-btn nx-x" data-a="stepsOff" aria-label="Hide the guide" title="Hide the guide">' + ic('x', 'sm') + '</button></div>';
}
A.stepSkip = (el) => { const s = stepSkipped(); if (!s.includes(el.dataset.k)) s.push(el.dataset.k); try { localStorage.setItem(STEP_SKIP(), JSON.stringify(s)); } catch (e) { } render(true); };
const stepUnskip = (k) => { const s = stepSkipped().filter((x) => x !== k); try { localStorage.setItem(STEP_SKIP(), JSON.stringify(s)); } catch (e) { } };
/** run a step's own way in (its page, its window) */
const stepOpen = (st) => { const t = document.createElement('div'); t.innerHTML = '<button ' + st.act + '></button>'; const b = t.firstChild; if (A[b.dataset.a]) A[b.dataset.a](b); };
const pendingIdx = (st) => st.findIndex((x) => !x.done && !x.skipped);
/** Next: when looking back, go one step forward; on the step to do now, leave it for later and open the one after;
 *  on the last step, open the final review */
A.stepNext = (el) => {
  const st = setupSteps(); const i = st.findIndex((x) => x.k === el.dataset.k); const pend = pendingIdx(st);
  if (K.ui.stepView && i >= 0 && pend >= 0 && i < pend) { const t = st[i + 1]; K.ui.stepView = i + 1 < pend ? t.k : null; render(true); stepOpen(t); return; }
  if (el.dataset.k === 'review') { A.setupReview(); return; }
  K.ui.stepView = null; A.stepSkip(el); const x = nextStep(); if (x) stepOpen(x); else toast('Setup done — the steps stay on Home if you need them');
};
/** Previous: the step before comes back (a skipped one is no longer skipped), and opens */
A.stepBack = (el) => {
  const k = el.dataset.k; stepUnskip(k);
  const st = setupSteps(); const i = st.findIndex((x) => x.k === k); const pend = pendingIdx(st);
  K.ui.stepView = i >= 0 && (pend < 0 || i < pend) ? k : null; render(true); if (i >= 0) stepOpen(st[i]);
};
/* ---------- Final review: everything set up, in one place, before carrying on ---------- */
function setupFacts(k) {
  const n = (a, one, many) => a + ' ' + (a === 1 ? one : many || one + 's');
  const op = byId('capital', 'opening'); const accs = K.raw.accounts.filter((a) => !a.deleted && !a.archived);
  switch (k) {
    case 'accounts': return accs.length ? n(accs.length, 'account') + ': ' + accs.slice(0, 4).map((a) => a.name).join(', ') + (accs.length > 4 ? '…' : '') : '';
    case 'opening': return op ? 'As of ' + fmtDate(op.date) : '';
    case 'capital': { const f = (K.raw.funders || []).length, l = (K.raw.loans || []).filter((x) => !x.deleted).length; return f || l ? [f ? n(f, 'owner') : '', l ? n(l, 'loan') : ''].filter(Boolean).join(' · ') : ''; }
    case 'settings': return S().businessName || '';
    case 'buy': return K.raw.lots.length ? n(K.raw.products.length, 'product') + ' in stock records' : '';
    case 'ship': return K.raw.shipments.length ? n(K.raw.shipments.length, 'shipment') : '';
    case 'receive': { const r = K.raw.shipments.filter((x) => stIdx(x.status) >= 5).length; return r ? n(r, 'shipment') + ' received' : ''; }
    case 'sell': { const v = visibleSales().length; return v ? n(v, 'sale') : ''; }
    case 'menu': return typeof rMenu === 'function' && rMenu().length ? n(rMenu().length, 'item') + ' on the menu' : '';
    case 'floor': return (K.raw.tables || []).length ? n(K.raw.tables.length, 'table') : '';
    default: return '';
  }
}
A.setupReview = () => {
  const st = setupSteps().filter((x) => x.k !== 'review'); const left = st.filter((x) => !x.done);
  const row = (x) => '<li class="sr-row' + (x.done ? ' ok' : '') + '"><span class="sr-ic">' + ic(x.done ? 'check' : 'alert', 'sm') + '</span><div class="grow"><b>' + esc(x.title) + '</b><small>' + esc(x.done ? setupFacts(x.k) || x.desc : (x.skipped ? 'Skipped · ' : 'Not done yet · ') + x.desc) + '</small></div>' +
    '<button type="button" class="btn sm' + (x.done ? '' : ' pri') + '" data-a="setupDo" data-k="' + x.k + '">' + (x.done ? 'Check' : 'Do it now') + '</button></li>';
  openSheet({ title: 'Review your setup',
    body: '<div class="sr-top ' + (left.length ? 'warn' : 'ok') + '">' + ic(left.length ? 'alert' : 'check') + '<div><b>' + (left.length ? left.length + ' of ' + st.length + ' steps still to do' : 'Everything is set up') + '</b><small>' + (left.length ? 'You can carry on now and finish them later from Home.' : 'Look over each step once. Tap Check to open one again.') + '</small></div></div>' +
      '<ul class="sr-list">' + st.map(row).join('') + '</ul>',
    foot: '<button class="btn grow" data-a="sheetClose">Not yet</button><button class="btn pri grow" data-a="setupDone">' + (left.length ? 'Carry on anyway' : 'Looks good, let’s go') + '</button>' });
};
A.setupDo = (el) => { closeSheet(); const k = el.dataset.k; stepUnskip(k); const st = setupSteps(); const i = st.findIndex((x) => x.k === k); const pend = pendingIdx(st); K.ui.stepView = i >= 0 && pend >= 0 && i < pend ? k : null; render(true); if (i >= 0) stepOpen(st[i]); };
A.setupDone = () => { try { localStorage.setItem(STEP_REVIEWED(), '1'); } catch (e) { } K.ui.stepView = null; closeSheet(); render(true); toast('You’re all set. The steps stay on Home if you need them.'); };
A.stepsOff = async () => { if (!(await confirmBox('Hide the step-by-step guide? You can still follow the steps on Home.', 'Hide'))) return; try { localStorage.setItem(STEP_OFF(), '1'); } catch (e) { } render(true); };
/* First visit: no stock yet → one calm "get started" path instead of empty numbers and lists. */
function homeWelcome(hello) {
  const steps = setupSteps().map((x) => [x.k, x.title, x.desc, x.done || x.skipped, true, x.act]);
  const next = steps.find((x) => !x[3]);
  return '<div class="welcome"><div class="hint">' + fmtDate(todayStr()) + '</div><h1>' + hello + (K.me.name ? ', ' + esc(K.me.name.split(' ')[0]) : '') + '</h1>' +
    '<p class="muted">' + (isStore() ? 'Aahsso keeps your shop in order: what you buy, what you sell, what you have left and who owes you.' : 'Aahsso follows your goods from the shop where you buy them to the customer who buys them from you.') + '</p><button class="btn tour-btn mb2" data-a="tourStart"><span class="tour-q" aria-hidden="true">?</span>Take the 1-minute tour</button>' +
    '<ol class="wsteps card">' + steps.map(([r, t, d, done, , act], i) => '<li class="' + (done ? 'done' : x_(next, r) ? 'now' : '') + '" ' + act + ' role="button" tabindex="0"><span class="ws-n">' + (done ? ic('check', 'sm') : i + 1) + '</span><div class="grow"><div class="ws-t">' + t + '</div><div class="hint">' + d + '</div></div>' + (x_(next, r) ? '<span class="btn sm pri">Start</span>' : ic('chev', 'sm')) + '</li>').join('') + '</ol></div>';
}
/** Financials → Accounts, where money accounts and their currencies are set up */
A.goAccounts = () => { go('finance'); K.ui.finTab = 'accounts'; render(true); };
const x_ = (next, r) => !!next && next[0] === r;
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('.wsteps li')) e.target.click(); });
VIEWS.home = {
  after() { maybeTour(); },
  render() {
    const t = todayStr(), m = monthStr(); const d = periodStats((x) => x === t), mo = periodStats((x) => (x || '').slice(0, 7) === m);
    const h = new Date().getHours(); const hello = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    const owing = visibleSales().filter((s) => ['partial', 'unpaid'].includes(K.C.saleX[s.id].status)).length;
    const recent = visibleSales().slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);
    const todos = homeTodos();
    const empty = !K.raw.products.length && can('purchases');
    const byMode = Object.entries(d.byMethod).filter(([, v]) => v).map(([k, v]) => k.replace('Orange Money', 'OM').replace('MTN MoMo', 'MoMo') + ' ' + fmt(v)).join(' · ');
    if (typeof isResto === 'function' && isResto()) return restoHome(hello);
    if (empty) return homeWelcome(hello);
    if (isStore()) return storeHome(hello, t, d, todos, recent);
    return '<div class="home-head"><div><div class="hint">' + fmtDate(t) + (can('salesAll') ? '' : ' · your sales') + '</div><h1>' + hello + (K.me.name ? ', ' + esc(K.me.name.split(' ')[0]) : '') + '</h1></div><div class="row gap6"><button class="btn tour-btn" data-a="tourStart"><span class="tour-q" aria-hidden="true">?</span>How Aahsso works</button>' + (can('sell') ? '<a class="btn pri lg desk-only" href="#sell">' + ic('sell') + 'New sale</a>' : '') + '</div></div>' + phaseHead('', true) +
      ((K.info.mode === 'saas' || K.raw.staff.length) && has('attendance') ? '<div class="mb2">' + clockCard(true) + '</div>' : '') +
      '<div class="kpis kp-fold mb2' + foldCls('homeKpis') + '">' + kpi('Sales today', F(d.revenue), d.n + ' receipt' + (d.n === 1 ? '' : 's') + (seeCost() && d.revenue ? ' · profit ' + fmt(d.profit) : '')) + kpi('Collected today', F(d.collected), byMode || 'Nothing yet') +
        kpi('Owed to you', F(receivables()), owing + ' open sale' + (owing === 1 ? '' : 's')) + kpi('This month', F(mo.revenue), seeCost() ? 'profit ' + fmt(mo.profit) : mo.n + ' receipts') + '</div>' + foldBtn('homeKpis', 'Owed to you · this month') + scHomeLink() +
      '<div class="home-grid">' +
        '<section class="card home-card"><div class="home-card-h"><h2>To do</h2>' + (todos.length ? '<span class="hint">' + todos.length + ' thing' + (todos.length === 1 ? '' : 's') + '</span>' : '') + '</div>' +
          (todos.length ? '<div class="todo-list td-fold' + foldCls('homeTodo') + '">' + todos.map((x) => '<div class="todo ' + x.level + '" ' + x.attrs + ' role="button" tabindex="0"><span class="todo-ic">' + ic(x.icon, 'sm') + '</span><div class="grow"><div class="todo-t">' + esc(x.title) + '</div>' + (x.detail ? '<div class="todo-d">' + esc(x.detail) + '</div>' : '') + '</div>' + ic('chev', 'sm') + '</div>').join('') + '</div>' + (todos.length > 4 ? foldBtn('homeTodo', 'Show ' + (todos.length - 4) + ' more') : '')
            : '<div class="all-clear">' + ic('check') + '<div><b>All clear</b><div class="hint">Nothing needs your attention right now.</div></div></div>') + '</section>' +
        '<div class="col" style="gap:16px">' +
          '<section class="card home-card"><div class="home-card-h"><h2>Recent sales</h2><a href="#sales" class="hint">See all</a></div>' + (recent.length ? '<div class="mini-list">' + recent.map((s) => { const x = K.C.saleX[s.id]; return '<div class="mini" data-a="openSale" data-id="' + s.id + '" role="button" tabindex="0"><div class="grow"><div class="mini-t">' + esc(s.customerName) + '</div><div class="mini-d">' + esc(s.no) + ' · ' + esc(fmtDate(saleDate(s))) + '</div></div><div class="right"><div class="mini-v">' + fmt(x.net) + '</div>' + (x.status !== 'paid' ? statusBadge(x.status) : '') + '</div></div>'; }).join('') + '</div>' : '<div class="hint pad">No sales yet.</div>') + '</section>' +
        '</div>' +
      '</div>';
  },
};
/* Aahsso Store home: three buttons (sell, buy, spend), today in four numbers, what is running low, the last sales. */
function storeHome(hello, t, d, todos, recent) {
  const low = num(S().lowStock) || 3;
  const lows = K.raw.products.filter((p) => !p.archived && K.C.prodX[p.id].available <= low && (K.C.prodX[p.id].available > 0 || K.C.prodX[p.id].sold > 0)).sort((a, b) => K.C.prodX[a.id].available - K.C.prodX[b.id].available);
  const spent = K.raw.expenses.filter((e) => e.date === t).reduce((a, e) => a + num(e.amount), 0);
  const tile = (l, v, cls) => '<div class="sh-k' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span><b class="money">' + v + '</b></div>';
  const act = (href, a, icon, l, cls) => (href ? '<a class="sh-a' + (cls || '') + '" href="#' + href + '">' : '<button type="button" class="sh-a' + (cls || '') + '" data-a="' + a + '">') + ic(icon) + '<span>' + l + '</span>' + (href ? '</a>' : '</button>');
  return '<div class="sh-head"><div><div class="hint">' + fmtDate(t) + (can('salesAll') ? '' : ' · your sales') + '</div><h1>' + hello + (K.me.name ? ', ' + esc(K.me.name.split(' ')[0]) : '') + '</h1></div><button class="icon-btn sh-help" data-a="tourStart" title="How Aahsso works" aria-label="How Aahsso works">' + ic('help') + '</button></div>' +
    '<div class="sh-acts">' + (can('sell') ? act('sell', '', 'sell', 'Sell', ' pri') : '') + (can('purchases') ? act('', 'newPurchase', 'buy', 'Buy') : '') + (can('expenses') && has('expenses') ? act('', 'expEdit', 'wallet', 'Expense') : '') + '</div>' +
    '<div class="sh-ks">' + tile('Sold today', fmt(d.revenue)) + (seeCost() ? tile('Profit today', fmt(d.profit), 'ok') : tile('Cash in today', fmt(d.collected))) + (has('expenses') && can('expenses') ? tile('Spent today', fmt(spent)) : '') + tile('Owed to you', fmt(receivables()), receivables() ? 'warn' : '') + '</div>' + scHomeLink() +
    (todos.length ? '<section class="card sh-sec"><div class="sh-sh"><h2>To do</h2></div>' + todos.slice(0, 4).map((x) => '<div class="sh-row todo ' + x.level + '" ' + x.attrs + ' role="button" tabindex="0"><span class="todo-ic">' + ic(x.icon, 'sm') + '</span><div class="grow ellipsis">' + esc(x.title) + '</div>' + ic('chev', 'sm') + '</div>').join('') + '</section>' : '') +
    (lows.length ? '<section class="card sh-sec"><div class="sh-sh"><h2>Running low</h2><a href="#stock" data-a="goStock" data-f="low">See all</a></div>' + lows.slice(0, 5).map((p) => { const n = K.C.prodX[p.id].available; return '<div class="sh-row"><div class="grow ellipsis">' + esc(p.name) + '</div><span class="badge ' + (n > 0 ? 'warn' : 'bad') + '">' + (n > 0 ? fmt(n) + ' left' : 'Sold out') + '</span></div>'; }).join('') + '</section>' : '') +
    '<section class="card sh-sec"><div class="sh-sh"><h2>Last sales</h2>' + (recent.length ? '<a href="#sales">See all</a>' : '') + '</div>' + (recent.length ? recent.map((s) => { const x = K.C.saleX[s.id]; return '<div class="sh-row" data-a="openSale" data-id="' + s.id + '" role="button" tabindex="0"><div class="grow ellipsis">' + esc(s.customerName || 'Walk-in') + ' <span class="faint">· ' + esc(fmtDT(s.createdAt)) + '</span></div>' + (x.status !== 'paid' ? statusBadge(x.status) : '') + '<b class="money">' + fmt(x.net) + '</b></div>'; }).join('') : '<div class="hint sh-none">No sales yet. Tap <b>Sell</b> to make your first one.</div>') + '</section>';
}
/* Aahsso Store: the extra tools in the plan, one tap each */
VIEWS.tools = {
  render() {
    const desc = { orders: 'Orders from your online shop', promos: 'Discounts for a period', audit: 'Count your stock', losses: 'Broken, expired or missing items', transfers: 'Move stock between branches', reminders: 'Remind customers who owe you', cash: 'Close the day and hand over cash', claims: 'Return goods to a supplier', assets: 'Equipment you own', staff: 'Clock in and out', leave: 'Days off', payroll: 'Salaries and payslips', employees: 'Your staff', activity: 'Who did what' };
    return '<div class="card list sh-tools">' + storeTools().map((r) => { const n = NAV.find((x) => x[0] === r); const c = n && n[4] ? n[4]() : 0; return '<a class="li" href="#' + r + '"><div class="av ink">' + ic(n ? n[2] : 'more', 'sm') + '</div><div class="grow"><div class="t">' + esc(TAB_LABEL[r] || TITLES[r]) + '</div><div class="hint">' + esc(desc[r] || '') + '</div></div>' + (c ? '<span class="nav-count">' + c + '</span>' : '') + ic('chev', 'sm') + '</a>'; }).join('') + '</div>';
  },
};
// keyboard: Enter on a focusable row behaves like a click
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('.todo[role=button], .mini[role=button]')) e.target.click(); });
A.goStock = (el) => { K.ui.stockFilter = el.dataset.f; go('stock'); };
A.goSales = (el) => { K.ui.salesStatus = el.dataset.f; go('sales'); };
A.openShipD = (el) => openShip(el.dataset.id);

/* ---------- customers ---------- */
VIEWS.customers = {
  render() {
    const q = K.ui.custQ.toLowerCase();
    const stats = {}; visibleSales().forEach((s) => { if (!s.customerId || s.opening) return; const x = K.C.saleX[s.id]; if (x.status === 'cancelled') return; const o = (stats[s.customerId] = stats[s.customerId] || { n: 0, total: 0, owed: 0, last: '' }); o.n++; o.total += x.net; o.owed += Math.max(0, x.balance); if (saleDate(s) > o.last) o.last = saleDate(s); });
    const m = monthStr(); const S_ = (c) => stats[c.id] || { n: 0, total: 0, owed: 0, last: '' };
    const CF = { all: () => true, owing: (c) => S_(c).owed > 0.5, repeat: (c) => S_(c).n >= 2, none: (c) => !S_(c).n, new: (c) => String(c.createdAt || '').slice(0, 7) === m };
    const f = CF[K.ui.custF] ? K.ui.custF : 'all'; const words = q.trim().split(/\s+/).filter(Boolean);
    const list = K.raw.customers.filter(CF[f]).filter((c) => { if (!words.length) return true; const t = [c.name, c.phone, c.city, c.email, c.notes].filter(Boolean).join(' ').toLowerCase(); return words.every((w) => t.includes(w)); })
      .sort((a, b) => S_(b).total - S_(a).total || String(a.name || '').localeCompare(String(b.name || '')));
    const all = K.raw.customers; const n = (k) => all.filter(CF[k]).length;
    const total = all.reduce((x, c) => x + S_(c).total, 0), owed = all.reduce((x, c) => x + S_(c).owed, 0);
    const chip = (k, l) => '<button type="button" class="chip' + (f === k ? ' on' : '') + '" data-a="custF" data-v="' + k + '">' + esc(tr(l)) + ' <span class="chip-n">' + fmt(n(k)) + '</span></button>';
    const ghost = (can('customers') ? '<button class="btn ghost" data-a="importCust">' + ic('up') + tr('Import Excel') + '</button>' : '') + (can('export') ? '<button class="btn ghost" data-a="exportCust">' + ic('dl') + 'Excel</button>' : '');
    return '<div class="row wrap between mb st-top"><div class="row wrap gap6">' + (can('customers') ? '<button class="btn pri" data-a="newCust">' + ic('plus') + tr('New customer') + '</button>' : '') + '</div>' + (ghost ? '<div class="row wrap gap6">' + ghost + '</div>' : '') + '</div>' +
      '<div class="kpis mb2">' + kpi(tr('Customers'), fmt(all.length), fmt(n('new')) + ' ' + tr('new this month')) + kpi(tr('Bought from you'), F(total), fmt(all.length - n('none')) + ' ' + tr('have bought')) +
        kpi(tr('Owe you'), F(owed), n('owing') ? fmt(n('owing')) + ' ' + tr(n('owing') === 1 ? 'customer owing' : 'customers owing') : tr('nothing owed')) + kpi(tr('Repeat buyers'), fmt(n('repeat')), all.length - n('none') ? pct(n('repeat') / (all.length - n('none')) * 100) + ' ' + tr('of buyers came back') : '') + '</div>' +
      '<section class="card"><div class="home-card-h"><h2>' + tr('Customers') + '</h2><span class="hint">' + fmt(all.length) + '</span></div>' +
        '<div class="pad row wrap ship-tools"><div class="chips">' + chip('all', 'All') + chip('owing', 'Owing') + chip('repeat', 'Repeat buyers') + chip('new', 'New this month') + chip('none', 'No purchase yet') + '</div></div>' +
        '<div class="pad row wrap ship-tools"><div class="search grow">' + ic('search') + '<input class="inp" placeholder="' + esc(tr('Search name, phone, town')) + '" value="' + esc(K.ui.custQ) + '" data-i="custQ" type="search" autocomplete="off"></div></div>' +
        custTable(list, stats) + '<div class="hint pad">' + tr('Tap a customer to see what they bought, what they owe and their customer goods.') + '</div></section>';
  },
};
A.custF = (el) => { K.ui.custF = el.dataset.v; render(true); };
I.custQ = liveSearch('custQ');
A.newCust = () => editCustomer(null);
A.openCust = (el) => {
  const id = el.dataset.id;
  const sh = openSheet({ title: 'Customer', body: '' });
  sh._refresh = () => {
    const c = byId('customers', id); if (!c) return closeSheet();
    const sales = visibleSales().filter((s) => s.customerId === id).sort((a, b) => saleDate(b).localeCompare(saleDate(a)));
    const live = sales.filter((s) => K.C.saleX[s.id].status !== 'cancelled'); const owed = live.reduce((a, s) => a + Math.max(0, K.C.saleX[s.id].balance), 0);
    const wa = phoneWA(c.whatsapp || c.phone);
    setSheetBody(sh, '<div class="row mb"><div class="av" style="width:52px;height:52px;font-size:15.5px">' + esc(initials(c.name)) + '</div><div class="grow"><div class="b" style="font-size:15.5px">' + esc(c.name) + '</div><div class="small muted">' + esc([c.phone, c.email, c.city].filter(Boolean).join(' · ')) + '</div></div></div>' +
      '<div class="row wrap mb">' + (wa ? '<a class="btn" style="background:#25D366;border-color:#25D366;color:#fff" target="_blank" rel="noopener" href="https://wa.me/' + wa + '">' + ic('wa') + 'WhatsApp</a>' : '') + '' + (can('customers') ? '<button class="btn" data-a="custEdit" data-id="' + id + '">' + ic('edit') + 'Edit</button>' : '') + (can('sell') ? '<button class="btn pri" data-a="custSell" data-id="' + id + '">' + ic('sell') + 'New sale</button>' : '') + '</div>' +
      '<div class="grid3 mb">' + kpi('Bought', F(live.reduce((a, s) => a + K.C.saleX[s.id].net, 0))) + kpi('Sales', fmt(live.length)) + kpi('Owes', F(owed)) + '</div>' +
      custCredit(c, owed) + custAdvance(c) + custHeld(c) + custItems(live) +
      (c.notes ? '<div class="alert info mb">' + esc(c.notes) + '</div>' : '') + '<h3 class="mb">Purchase history</h3><div class="card list">' + saleCards(sales) + '</div>');
  };
  sh._refresh();
};
A.custEdit = (el) => editCustomer(el.dataset.id, () => refreshSheets());
A.custSell = (el) => { K.cart.customerId = el.dataset.id; saveCart(); while (K.sheets.length) closeSheet(); A.newSale(); };
A.exportCust = () => xlsxDownload('Customers-' + todayStr() + '.xlsx', { Customers: K.raw.customers.map((c) => ({ Name: c.name, Phone: c.phone, WhatsApp: c.whatsapp, Email: c.email, City: c.city, Type: c.type, Notes: c.notes })) });
A.importCust = async () => {
  if (!window.XLSX) return toast('Excel library still loading', true);
  const f = await pickFile('.xlsx,.xls,.csv'); if (!f) return;
  const wb = await readSheet(f); const ws = wb.Sheets[wb.SheetNames.find((n) => /cust|client/i.test(n)) || wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
  const have = new Set(K.raw.customers.map((c) => phoneWA(c.phone)).filter(Boolean));
  const list = rows.map((r) => ({ id: uid('c_'), name: String(pickCol(r, ['Name', 'Customer', 'Full Name'])).trim(), phone: String(pickCol(r, ['Phone', 'Tel', 'Mobile'])), whatsapp: String(pickCol(r, ['WhatsApp', 'WA'])), email: String(pickCol(r, ['Email'])), city: String(pickCol(r, ['City', 'Town', 'Area'])), type: String(pickCol(r, ['Type'])) || 'Retail', notes: String(pickCol(r, ['Notes'])) }))
    .filter((c) => c.name && !(c.phone && have.has(phoneWA(c.phone))));
  list.forEach((c) => { if (!c.whatsapp) c.whatsapp = c.phone; });
  if (!list.length) return toast('No new customers found in the file', true);
  if (!(await confirmBox('Import ' + list.length + ' new customer(s)? Existing phone numbers are skipped.', 'Import'))) return;
  await saveMany('customers', list); scheduleRender(); toast(list.length + ' customers imported');
};

/* ---------- expenses ---------- */
/* ---------- end of day: record the day's expenses and do the subtractions ---------- */
/** Everything for one day: money in (by mode), expenses (by mode), and what is left. */
function dayClose(d) {
  const st = periodStats((x) => x === d);
  const exps = K.raw.expenses.filter((e) => e.date === d).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  const expBy = {}; exps.forEach((e) => { const m = e.method || 'Cash'; expBy[m] = (expBy[m] || 0) + num(e.amount); });
  const expT = exps.reduce((a, e) => a + num(e.amount), 0);
  const modes = [...new Set(['Cash'].concat(Object.keys(st.byMethod), Object.keys(expBy)))];
  const perMode = modes.map((m) => ({ m, inn: st.byMethod[m] || 0, out: expBy[m] || 0, left: (st.byMethod[m] || 0) - (expBy[m] || 0) }));
  return { d, st, exps, expT, perMode, left: st.collected - expT, profitLeft: st.profit - expT };
}
function dayCloseText(c) {
  return '*End of day — ' + fmtDate(c.d) + ' · ' + S().businessName + '*\n' +
    'Sales: ' + F(c.st.revenue) + ' (' + c.st.n + ' receipts)\n' +
    'Money collected: ' + F(c.st.collected) + '\n' + c.perMode.filter((r) => r.inn).map((r) => '  ' + r.m + ': ' + F(r.inn)).join('\n') + (c.perMode.some((r) => r.inn) ? '\n' : '') +
    'Expenses: −' + F(c.expT) + '\n' + c.exps.map((e) => '  ' + e.category + (e.description ? ' (' + e.description + ')' : '') + ': ' + F(e.amount)).join('\n') + (c.exps.length ? '\n' : '') +
    '*Left after expenses: ' + F(c.left) + '*\n' +
    c.perMode.filter((r) => r.inn || r.out).map((r) => '  ' + r.m + ' left: ' + F(r.left)).join('\n') +
    (seeCost() ? '\nGross profit: ' + F(c.st.profit) + '\n*Profit after expenses: ' + F(c.profitLeft) + '*' : '');
}
// quick-add row: what was typed survives a background refresh (K.ui.eodQuick)
const eodQ = () => (K.ui.eodQuick = K.ui.eodQuick || { category: KC.EXPENSE_CATS[0], amount: '', accountId: 'cash', description: '', stage: 'general', shipmentId: '' });
/** Steps grouped by phase (Day-to-day last), as a <select>. */
function stageSel(id, val, attrs) {
  const groups = KC.EXPENSE_PHASES.map((ph) => [ph, KC.EXPENSE_STAGES.filter((x) => x[2] === ph && (!x[3] || x[0] === val))]); // the in-between steps of older shipments only when already chosen
  return '<select class="inp" id="' + id + '" ' + (attrs || '') + '>' + groups.map(([ph, list]) => ph === 'Day-to-day' ? list.map((x) => '<option value="' + x[0] + '"' + (x[0] === val ? ' selected' : '') + '>Day-to-day</option>').join('')
    : '<optgroup label="' + ph + '">' + list.map((x) => '<option value="' + x[0] + '"' + (x[0] === val ? ' selected' : '') + '>' + (list.length > 1 ? ph + ' · ' : '') + x[1] + '</option>').join('') + '</optgroup>').join('') + '</select>';
}
const stageNeedsShip = (st) => ['Ship', 'Receive', 'Sell'].includes((KC.EXPENSE_STAGES.find((x) => x[0] === st) || [])[2]);
/** Shipments to link an expense to (the ones at that step first). */
function shipOpts(st, val) {
  const list = K.raw.shipments.slice().sort((a, b) => (a.status === st ? 0 : 1) - (b.status === st ? 0 : 1) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  return [['', '— No particular shipment —']].concat(list.map((x) => [x.id, (x.name || x.containerNo || 'Shipment') + ' · ' + KC.SHIP_STATUSES[stIdx(x.status)][1]]));
}
function eodQuickForm() {
  const q = eodQ(); const withShip = stageNeedsShip(q.stage) && K.raw.shipments.length;
  return '<div class="quick-add" id="eodQuick">' +
    '<label class="f qa-cat"><span class="lbl">What for</span>' + sel('qCat', KC.EXPENSE_CATS, q.category, 'id="qCat"') + '</label>' +
    (isStore() ? '' : '<label class="f qa-st"><span class="lbl">Phase</span>' + stageSel('qStage', q.stage) + '</label>') +
    (withShip ? '<label class="f qa-sh"><span class="lbl">Shipment</span>' + sel('qShip', shipOpts(q.stage, q.shipmentId), q.shipmentId, 'id="qShip"') + '</label>' : '') +
    '<label class="f qa-amt"><span class="lbl">Amount</span><div class="in-unit"><input class="inp" id="qAmt" inputmode="decimal" value="' + esc(q.amount) + '" placeholder="0" autocomplete="off"><span id="qCur">' + esc(curShortName((accGet(q.accountId) || accGet('cash')).currency)) + '</span></div></label>' +
    '<label class="f qa-pay"><span class="lbl">Paid from</span><select class="inp" id="qAcc">' + accOpts((accGet(q.accountId) || accGet('cash')).id) + '</select></label>' +
    '<label class="f grow qa-desc"><span class="lbl">Details <span class="hint">(optional)</span></span><input class="inp" id="qDesc" value="' + esc(q.description) + '" placeholder="e.g. lunch for staff" autocomplete="off"></label>' +
    '<button type="button" class="btn pri qa-go" data-a="eodAdd">' + ic('plus') + 'Add</button></div>';
}
['input', 'change'].forEach((t) => document.addEventListener(t, (e) => {
  const m = { qCat: 'category', qAmt: 'amount', qAcc: 'accountId', qDesc: 'description', qStage: 'stage', qShip: 'shipmentId' }[e.target.id]; if (!m) return;
  eodQ()[m] = e.target.value;
  if (m === 'accountId') { const c = $('#qCur'); const a = accGet(e.target.value); if (c && a) c.textContent = curShortName(a.currency); }
  if (m === 'stage' && t === 'change') { // show / hide the shipment box, keep what was typed
    const q = eodQ(); if (!stageNeedsShip(q.stage)) q.shipmentId = ''; else { const at = K.raw.shipments.find((x) => x.status === q.stage); if (at) q.shipmentId = at.id; } // the shipment at that step, if there is one
    const box = $('#eodQuick'); if (box) { box.outerHTML = eodQuickForm(); const st = $('#qStage'); if (st) st.focus(); }
  }
}));
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ['qAmt', 'qDesc'].includes(e.target.id)) { e.preventDefault(); A.eodAdd(); } });
A.eodAdd = async () => {
  const q = eodQ(); const amount = Math.round(num(q.amount) * 100) / 100; const d = K.ui.eodDate || todayStr();
  if (!(amount > 0)) { const a = $('#qAmt'); if (a) a.focus(); return toast('Type the amount', true); }
  const st = KC.expenseStage({ stage: q.stage });
  const pay = fxRead({ accountId: q.accountId || 'cash', amount, fxRate: '' }); if (pay.currency) delete pay.fxRate; if (!pay.currency) { delete pay.currency; delete pay.fAmount; delete pay.fxRate; }
  if (pay.currency) pay.fxRate = rateNow(pay.currency, d);
  if (pay.currency) pay.amount = Math.round(amount * pay.fxRate);
  if (await save('expenses', Object.assign({ id: uid('e_'), date: d, category: q.category, description: (q.description || '').trim(), stage: st[0], shipmentId: stageNeedsShip(st[0]) ? q.shipmentId || '' : '', locationId: K.loc, by: K.me.name || '', byId: K.me.id || '' }, pay))) {
    K.ui.eodQuick = { category: q.category, amount: '', accountId: q.accountId, description: '', stage: q.stage, shipmentId: q.shipmentId };
    render(true); const a = $('#qAmt'); if (a) a.focus(); toast(q.category + ' · ' + (pay.currency ? money(amount, pay.currency) + ' = ' : '') + F(pay.amount) + ' · ' + (st[0] === 'general' ? 'day-to-day' : st[2] + ' · ' + st[1]));
  }
};
CH.eodDate = (el) => { K.ui.eodDate = el.value; render(true); };
A.eodCopy = () => copyText(dayCloseText(dayClose(K.ui.eodDate || todayStr())));
VIEWS.expenses = {
  render() {
    const d = K.ui.eodDate || todayStr(); const c = dayClose(d); const isToday = d === todayStr();
    const m = K.ui.expMonth || monthStr(); const list = K.raw.expenses.filter((e) => (e.date || '').slice(0, 7) === m).sort((a, b) => b.date.localeCompare(a.date));
    const monthTotal = list.reduce((a, e) => a + num(e.amount), 0);
    const neg = (v) => v < 0 ? ' neg' : '';
    const modes = c.perMode.filter((r) => r.inn || r.out);
    return '<div class="page-head"><div><div class="hint">' + (isToday ? 'Today' : 'Day') + '</div><h1>' + fmtDate(d) + '</h1></div><div class="row wrap"><input type="date" class="inp" style="width:auto" value="' + d + '" data-c="eodDate" aria-label="Choose the day"><button class="btn" data-a="eodCopy" title="Copy the day\'s summary for WhatsApp">' + ic('copy') + 'Copy summary</button></div></div>' +
      // the day's result: what came in, what went out, what is left
      '<div class="kpis mb2">' + (isStore() ? '' : kpi('Collected', F(c.st.collected), c.st.n + ' sale' + (c.st.n === 1 ? '' : 's'))) + kpi('Expenses', F(c.expT), c.exps.length + ' entr' + (c.exps.length === 1 ? 'y' : 'ies')) +
        '<div class="card kpi kpi-result' + neg(c.left) + '"><div class="l">Left after expenses</div><div class="v">' + F(c.left) + '</div><div class="s">collected − expenses</div></div>' +
        (seeCost() && !isStore() ? '<div class="card kpi' + neg(c.profitLeft) + '"><div class="l">Profit after expenses</div><div class="v">' + F(c.profitLeft) + '</div><div class="s">gross profit ' + fmt(c.st.profit) + '</div></div>' : '') + '</div>' +
      '<section class="card exp-card"><div class="home-card-h"><h2>' + (isToday ? 'Today\'s expenses' : 'Expenses on ' + fmtDate(d)) + '</h2><span class="hint st-x">Water, food, transport, fuel…</span></div>' +
        '<div class="pad-x">' + eodQuickForm() + '</div>' +
        (c.exps.length ? '<div class="pad-x mt">' + expTable(c.exps, 'eodList', { noDate: true, plain: true }) + '</div>' : '<div class="hint pad-x mt">Nothing recorded for this day yet.</div>') +
        (modes.length ? '<details class="fold pad-x"><summary>Cash & mobile money breakdown</summary><div class="fold-body">' + modes.map((r) => '<div class="row between cl"><span>' + esc(r.m) + '</span><span class="hint">' + fmt(r.inn) + ' in · ' + fmt(r.out) + ' out</span><b class="money' + neg(r.left) + '">' + F(r.left) + '</b></div>').join('') + '</div></details>' : '') +
      '</section>' +
      '<div class="page-head mt2"><div><h2>' + MONTHS[+m.slice(5) - 1] + ' ' + m.slice(0, 4) + ' · ' + F(monthTotal) + '</h2>' + (isStore() ? '' : '<div class="hint">Equipment and vehicles go in <a href="#assets">Assets</a>; costs added to a shipment raise the landed cost of its items.</div>') + '</div><div class="row wrap"><input type="month" class="inp" style="width:auto" value="' + m + '" data-c="expMonth" aria-label="Choose the month">' + (can('export') ? '<button class="btn ghost" data-a="expXlsx" data-m="' + m + '">' + ic('dl') + 'Excel</button>' : '') + '<button class="btn ghost" data-a="expEdit">' + ic('plus') + 'Other date</button></div></div>' +
      (isStore() ? '' : expPhaseCards(list)) +
      expTable(K.ui.expPhase && !isStore() ? list.filter((e) => KC.expenseStage(e)[2] === K.ui.expPhase) : list, 'expList', { empty: K.ui.expPhase ? 'No ' + K.ui.expPhase.toLowerCase() + ' expenses this month.' : 'No expenses this month.' });
  },
};
CH.expMonth = (el) => { K.ui.expMonth = el.value; render(true); };
/** The month by phase: total and count per phase, each card filters the list; steps listed inside. */
function expPhaseCards(list) {
  const tot = list.reduce((a, e) => a + num(e.amount), 0); const cur = K.ui.expPhase || '';
  const by = {}; KC.EXPENSE_PHASES.forEach((p) => (by[p] = { amt: 0, n: 0, steps: {} }));
  list.forEach((e) => { const st = KC.expenseStage(e); const b = by[st[2]]; b.amt += num(e.amount); b.n++; b.steps[st[1]] = (b.steps[st[1]] || 0) + num(e.amount); });
  return '<div class="ph-cards" role="tablist" aria-label="Expenses by phase"><button class="phc' + (!cur ? ' on' : '') + '" data-a="expPhase" data-v=""><span class="phc-l">All phases</span><b>' + F(tot) + '</b><span class="phc-s">' + list.length + ' entr' + (list.length === 1 ? 'y' : 'ies') + '</span></button>' +
    KC.EXPENSE_PHASES.map((p) => { const b = by[p]; const steps = Object.entries(b.steps).sort((x, y) => y[1] - x[1]); return '<button class="phc ph-' + p.toLowerCase().replace(/[^a-z]/g, '') + (cur === p ? ' on' : '') + (b.n ? '' : ' empty') + '" data-a="expPhase" data-v="' + p + '"><span class="phc-l">' + p + '</span><b>' + F(b.amt) + '</b><span class="phc-s">' + (b.n ? (steps.length > 1 || p === 'Ship' || p === 'Receive' ? steps.map(([k, v]) => k + ' ' + fmt(v)).join(' · ') : b.n + ' entr' + (b.n === 1 ? 'y' : 'ies')) : 'Nothing yet') + '</span>' + (tot && b.amt ? '<span class="phc-bar"><i style="width:' + Math.round(b.amt / tot * 100) + '%"></i></span>' : '') + '</button>'; }).join('') + '</div>';
}
A.expPhase = (el) => { K.ui.expPhase = el.dataset.v || ''; render(true); };
A.expXlsx = (el) => {
  const m = el.dataset.m; const rows = K.raw.expenses.filter((e) => (e.date || '').slice(0, 7) === m).sort((a, b) => a.date.localeCompare(b.date)).map((e) => { const st = KC.expenseStage(e); return { Date: e.date, 'What for': e.category, Phase: st[2], Step: st[0] === 'general' ? '' : st[1], Shipment: e.shipmentId ? ((byId('shipments', e.shipmentId) || {}).name || '') : '', Details: e.description || '', 'Paid by': e.method || 'Cash', ['Amount (' + baseSym() + ')']: num(e.amount), 'Recorded by': e.by || '', Branch: locName(e.locationId || 'main') }; });
  const sum = KC.EXPENSE_PHASES.map((p) => ({ Phase: p, Entries: rows.filter((r) => r.Phase === p).length, ['Amount (' + baseSym() + ')']: rows.filter((r) => r.Phase === p).reduce((a, r) => a + r['Amount (' + baseSym() + ')'], 0) }));
  xlsxDownload('Expenses-' + m + '.xlsx', { Expenses: rows, 'By phase': sum });
};
A.expEdit = (el) => {
  const id = el.dataset.id; const e = id ? byId('expenses', id) : { date: el.dataset.d || todayStr(), method: 'Cash', category: KC.EXPENSE_CATS[0] };
  const acc0 = e.accountId || (id ? accFor(e.method, e.currency, e.date).id : (accChoices().find((a) => a.id === K.ui.expAcc) || {}).id || 'cash');
  if (e.moveId) return toast('These are the charges of money moved between accounts — change them on the move (Financials → Accounts)', true);
  const sh = openSheet({ title: id ? 'Edit expense' : 'Add expense', body: '<div class="col"><div class="grid2">' + field('Date', inp('date', e.date, 'type="date"')) + field('Category', sel('category', KC.EXPENSE_CATS, e.category)) + '</div>' + fxFields(acc0, e.currency && e.currency !== baseCode() ? e.fAmount : e.amount, e.fxRate, { date: e.date }) + '<div class="grid2">' + (isStore() ? '<input type="hidden" name="stage" id="eStage" value="general">' : field('Phase', stageSel('eStage', KC.expenseStage(e)[0], 'name="stage"'))) + '<div id="eShipBox" class="' + (stageNeedsShip(KC.expenseStage(e)[0]) && K.raw.shipments.length ? '' : 'hide') + '">' + field('Shipment', sel('shipmentId', shipOpts(KC.expenseStage(e)[0], e.shipmentId), e.shipmentId || '')) + '</div></div>' + field('Description', inp('description', e.description)) + (K.raw.assets.length ? field('For asset (optional)', sel('assetId', [['', '—']].concat(K.raw.assets.filter((a) => !KC.assetGone(a) || a.id === e.assetId).map((a) => [a.id, a.name + (a.tag ? ' · ' + a.tag : '')])), e.assetId || '')) : '') + '</div>', foot: (id ? '<button class="btn danger" id="eDel">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="eSave">Save</button>' });
  $('#eStage', sh).addEventListener('change', (ev) => { const show = stageNeedsShip(ev.target.value) && K.raw.shipments.length; $('#eShipBox', sh).classList.toggle('hide', !show); if (!show) $('[name=shipmentId]', sh).value = ''; });
  fxWire(sh);
  $('#eSave', sh).onclick = async () => { const v = formVals(sh); if (!(num(v.amount) > 0)) return toast('Enter an amount', true); const pay = fxRead(v); delete v.accountId; delete v.fxRate; if (!stageNeedsShip(v.stage)) v.shipmentId = ''; K.ui.expAcc = pay.accountId; if (await save('expenses', Object.assign({ locationId: K.loc }, id ? {} : { by: K.me.name || '', byId: K.me.id || '' }, e, v, pay, { id: id || uid('e_') }))) { closeSheet(); scheduleRender(); } };
  if (id) $('#eDel', sh).onclick = async () => { if (await confirmBox('Delete this expense?', 'Delete', true)) { await remove('expenses', id); closeSheet(); scheduleRender(); } };
};

/* ---------- settings + backup ---------- */
/* ---------- settings page: section menu + one card per section ---------- */
const SET_SECTIONS = [['business', 'Business', 'home'], ['clockin', 'Clock-in & location', 'clock'], ['currency', 'Currency', 'wallet'], ['pricing', 'Pricing', 'tag'], ['sources', 'Order sources', 'sell'], ['credit', 'Wholesale & credit', 'users'], ['approvals', 'Approvals', 'key'], ['money', 'Mobile money', 'wallet'], ['reminders', 'Reminders', 'wa'], ['catalogue', 'Stores & categories', 'buy'], ['units', 'Units of measure', 'tag'], ['delivery', 'Delivery', 'ship'], ['staff', 'Staff & pay', 'clock'], ['shop', 'Online shop', 'sell'], ['branches', 'Branches', 'home'], ['backup', 'Backup', 'dl'], ['account', 'Account', 'gear']];
const SET_FEATURE = { sources: ['sell'], clockin: ['attendance'], reminders: ['reminders'], delivery: ['delivery'], staff: ['attendance', 'leave', 'payroll'], shop: ['onlineShop'], branches: ['branches'], backup: ['excel'] };
const ST_SET_HIDE = ['credit', 'approvals']; // Aahsso Store: kept simple (the saved values stay as they are)
const setSections = () => SET_SECTIONS.filter(([k]) => !SET_FEATURE[k] || hasAny(...SET_FEATURE[k]));
const setCard = (id, title, desc, body, side) => '<section class="card set-card" id="set-' + id + '"><header class="set-head"><div><h2>' + title + (desc && id !== 'account' ? ' ' + infoTip(desc, 'About ' + title) : '') + '</h2>' + (desc && id === 'account' ? '<p>' + desc + '</p>' : '') + '</div>' + (side || '') + '</header>' + body + '</section>';
/** label + input + optional hint (one small grey line). */
const sf = (label, inner, hint, cls) => '<label class="f' + (cls ? ' ' + cls : '') + '"><span class="lbl">' + label + (hint ? ' ' + infoTip(hint) : '') + '</span>' + inner + '</label>';
/** input with its unit inside the box: 25 [%], 50 [F], 14 [days] */
const unitIn = (name, val, unit, attrs) => '<div class="in-unit"><input class="inp" name="' + name + '" value="' + esc(val === undefined || val === null ? '' : val) + '" ' + (attrs || 'inputmode="decimal"') + '><span>' + esc(unit) + '</span></div>';
const REM_TOKENS = [['{name}', 'Customer name'], ['{balance}', 'Amount owed'], ['{due}', 'Due date'], ['{business}', 'Your business'], ['{momo}', 'Your MoMo numbers'], ['{receipts}', 'Receipt numbers']];
function fxRow(code, rate, base) {
  const k = 'fx' + Math.random().toString(36).slice(2, 8);
  const opts = KC.CURRENCIES.filter((c) => c[0] !== base).map((c) => '<option value="' + c[0] + '"' + (c[0] === code ? ' selected' : '') + '>' + c[0] + '</option>').join('');
  return '<div class="fx-row" data-fxrow><span class="fx-one">1</span><select class="inp fx-code" data-fxc="' + k + '" aria-label="Foreign currency">' + opts + '</select><span class="fx-eq">=</span>' +
    '<div class="in-unit fx-rate"><input class="inp" inputmode="decimal" data-fxr="' + k + '" value="' + esc(rate === undefined ? '' : rate) + '" placeholder="Rate" aria-label="Exchange rate"><span class="fx-base">' + esc(base) + '</span></div>' +
    '<span class="fx-eg hint"></span><button type="button" class="icon-btn" data-a="fxDel" title="Remove this currency" aria-label="Remove this currency">' + ic('trash', 'sm') + '</button></div>';
}
function mmRow(a) {
  return '<div class="mm-row" data-mm>' + sel('mmMethod', ['MTN MoMo', 'Orange Money', 'Bank transfer'], a.method || 'MTN MoMo', 'aria-label="Type"') +
    '<input class="inp" data-mmn value="' + esc(a.number || '') + '" placeholder="Number, e.g. 677 00 00 00" inputmode="tel" aria-label="Number">' +
    '<input class="inp" data-mml value="' + esc(a.label || '') + '" placeholder="Label, e.g. Shop MoMo" aria-label="Label">' +
    sel('mmUse', KC.MOMO_USES, a.use || '', 'data-mmu aria-label="Used in" title="Where this number is shown to customers"') +
    '<button type="button" class="icon-btn" data-a="mmDel" title="Remove this number" aria-label="Remove this number">' + ic('trash', 'sm') + '</button></div>';
}
function currencyBlock(s) {
  const base = s.currency || 'XAF'; const rates = Object.entries(s.fxRates || { USD: s.fxRate || 600 });
  return '<div class="set-grid">' +
    sf('Your currency', '<select class="inp" name="baseCurrency" id="baseCur">' + KC.CURRENCIES.map((c) => '<option value="' + c[0] + '"' + (c[0] === base ? ' selected' : '') + '>' + c[0] + ' — ' + esc(c[2]) + '</option>').join('') + '</select>', 'Sales, prices, profit and reports are always in this currency.', 'span2') +
    sf('Symbol on receipts', '<input class="inp" name="currencySymbol" id="curSym" value="' + esc(baseSym()) + '" maxlength="5">', 'Prices show as <b id="curEg">25,000 ' + esc(baseSym()) + '</b>') + '</div>' +
    (isStore() ? '' : '<div class="set-sub"><h3>Exchange rates</h3><p class="hint">For purchases made abroad ($, €…) and money kept in other currencies. A new rate counts from today: what was bought before keeps the rate of its day. A rate set on a container is used instead for that container.</p>' +
    '<div id="fxBox">' + rates.map(([c, r]) => fxRow(c, r, base)).join('') + '</div><button type="button" class="btn sm" data-a="fxAdd">' + ic('plus', 'sm') + 'Add a currency</button></div>');
}
VIEWS.settings = {
  form: true,
  render() {
    const s = S();
    K.ui.feeDraft = feeCopy(s.momoFeeTables);
    K.ui.storeDraft = (s.vendors || []).slice(); K.ui.srcDraft = KC.sourcesOf(s).map((x) => Object.assign({}, x)); K.ui.uomDraft = KC.unitsOf(s).map((u) => ({ name: u.name, eq: u.eq ?? '', of: u.of || '' })); K.ui.agDraft = (s.shopAgencies || []).slice(); K.ui.catDraft = catDraftFrom(s.categories); K.ui.catOpen = K.ui.catOpen || {}; K.ui.catRen = null;
    if (!can('settings')) return '<div class="card pad2 mb"><h2 class="mb">Downloads</h2><div class="row wrap"><button class="btn" data-a="backupXlsx">' + ic('dl') + 'All data as Excel</button><button class="btn" data-a="backupJson">' + ic('dl') + 'Full backup</button></div></div>';
    const cats = stockCats(); const subN = Object.values(cats).reduce((a, v) => a + v.length, 0);
    const secs = setSections().filter(([k]) => ((k !== 'account' && k !== 'approvals') || K.info.mode === 'saas') && !(isStore() && ST_SET_HIDE.includes(k)));
    const nav = '<nav class="set-nav" aria-label="Settings sections">' + secs.map(([k, l, i]) => '<button type="button" data-a="setGo" data-v="' + k + '" class="' + (k === 'business' ? 'on' : '') + '">' + ic(i, 'sm') + '<span>' + l + '</span></button>').join('') + '</nav>';
    const form = '<div id="setForm">' +
      setCard('business', 'Business', 'How your business appears on receipts, the shop page and messages to customers.',
        '<div class="logo-row" id="setLogo">' + logoHTML('logo" style="width:64px;height:64px;font-size:19px') + '<div class="logo-txt"><div class="b">Logo ' + infoTip('Square PNG or JPG works best.') + '</div></div><button type="button" class="btn sm" data-a="logoUp">' + ic('up', 'sm') + 'Upload logo</button>' + (s.logo ? '<button type="button" class="btn sm ghost" data-a="logoDel">Remove</button>' : '') + '</div>' +
        '<div class="set-grid">' + sf('Business name', inp('businessName', s.businessName)) + sf('Tagline', inp('tagline', s.tagline, 'placeholder="' + (isStore() ? 'e.g. Everything for your home' : 'e.g. Quality goods from the USA') + '"')) + sf('Phone (on receipts)', inp('phone', s.phone, 'inputmode="tel"')) + sf('Address', inp('address', s.address)) + '</div>' +
        sf('Receipt footer', inp('receiptFooter', s.receiptFooter), 'Printed at the bottom of every receipt.', 'mt') +
        '<button type="button" class="btn mt" data-a="receiptDesign">' + ic('edit', 'sm') + 'Design the receipt — logo, messages, NIU, QR code</button>' +
        '<h3 class="set-sub">Social media</h3><p class="hint mb">Printed as “Follow us” on receipts and sent with WhatsApp receipts. After a POS sale, the customer can scan a QR code to follow you. Type the page name or paste the link.</p>' +
        '<div class="set-grid">' + KC.SOCIALS.map(([k, label]) => { const so = s.socials || {}; const old = k === 'website' && !so.website && s.receipt && s.receipt.web && !/facebook|instagram|tiktok|youtube|twitter|x\.com/i.test(s.receipt.web) ? s.receipt.web : '';
          return sf(label, inp('so_' + k, so[k] || old, 'autocomplete="off" placeholder="' + ({ facebook: 'e.g. chezmado or facebook.com/chezmado', instagram: 'e.g. @chezmado', tiktok: 'e.g. @chezmado', youtube: 'e.g. @chezmado', x: 'e.g. @chezmado', website: 'e.g. chezmado.cm' }[k]) + '"')); }).join('') + '</div>' +
        '<h3 class="set-sub">Tips</h3><label class="toggle"><input type="checkbox" name="tipsOn"' + (s.tipsOn !== false ? ' checked' : '') + '>Offer a tip when taking payment (POS, bills and sales)</label><p class="hint">The tip is added on top of the bill, printed on the receipt and credited to the person who served. It is not counted as sales.</p>') +
      (has('attendance') ? setCard('clockin', 'Clock-in & location', 'Where your staff must be to clock in, and whether they must clock in before using Aahsso.', clockSettings() + '<button type="button" class="btn pri lg block mt2" data-a="saveSettings">' + ic('check') + 'Save settings</button>') : '') +
      setCard('currency', 'Currency', isStore() ? 'The money your shop works in.' : 'Your money, and how purchases in other currencies are converted.', currencyBlock(s)) +
      setCard('pricing', 'Pricing', 'How selling prices are worked out from what each item cost you, and when to warn you.',
        '<div class="set-grid">' + sf('Default markup', unitIn('defaultMarkup', s.defaultMarkup, '%'), 'Selling price = ' + costWord() + ' + this %.') + sf('Lowest markup', unitIn('minMarkup', s.minMarkup, '%'), 'Staff cannot sell below this without permission.') + sf('Round prices up to', unitIn('roundTo', s.roundTo, baseSym(), 'inputmode="numeric"'), 'e.g. 50 → 12,330 becomes 12,350.') +
        sf('Low stock alert at', unitIn('lowStock', s.lowStock, 'units', 'inputmode="numeric"'), 'Items at or below this show as Low.') + sf('Expiry warning', unitIn('expiryWarnDays', s.expiryWarnDays, 'days', 'inputmode="numeric"'), 'Warn this many days before expiry.') +
        (K.info.edition === 'import' ? sf('Price outside the allowed range', sel('priceRule', [['flag', 'Allow it and flag it'], ['ask', 'A manager must approve'], ['block', 'Do not allow it']], s.priceRule || 'flag'), 'When a sale is under the lowest price or above the highest price of an item.') : '') + '</div>') +
      (has('sell') ? setCard('sources', 'Order sources', 'Where your sales come from. Staff tag every sale with one of these, and Sell and Reports show what each one brings in.', srcEditor()) : '') +
      setCard('credit', 'Wholesale & credit', 'Prices for resellers and how much customers may owe. Who sees costs and profit is set per person in <a href="#employees">Staff → Employees</a>.',
        '<div class="set-grid">' + sf('Wholesale markup', unitIn('wholesaleMarkup', s.wholesaleMarkup, '%'), 'For customers marked Wholesale or Reseller.') + sf('Bulk price from', unitIn('bulkQty', s.bulkQty, 'units', 'inputmode="numeric"'), '0 = off. Buying this many gets the wholesale price.') +
        sf('Days to pay', unitIn('creditDays', s.creditDays, 'days', 'inputmode="numeric"'), 'Default due date for credit sales.') + sf('Credit limit per customer', unitIn('defaultCreditLimit', s.defaultCreditLimit ?? '', baseSym(), 'inputmode="numeric" placeholder="No limit"'), 'Empty = no limit, 0 = cash only. Can be changed per customer.') + '</div>') +
      (K.info.mode === 'saas' ? setCard('approvals', 'Approvals', 'When a manager must approve on the spot by typing their PIN on the cashier\'s phone. Staff without the permission to cancel, refund, discount below the minimum or sell over a credit limit can always ask a manager.',
        '<div class="set-grid">' + sf('Discount above', unitIn('apDiscountPct', (s.approvals || {}).discountPct ?? '', '%', 'inputmode="numeric" placeholder="Off"'), 'Bigger discounts need a manager, even for staff allowed to discount. Empty = off.') +
          sf('Refund above', unitIn('apRefundAbove', (s.approvals || {}).refundAbove ?? '', baseSym(), 'inputmode="numeric" placeholder="Off"'), 'Bigger refunds need a manager. Empty = off.') + '</div>' +
        '<label class="toggle mt"><input type="checkbox" name="apCancel"' + ((s.approvals || {}).cancel ? ' checked' : '') + '>Every cancelled sale and deleted payment needs a manager</label>' +
        '<p class="hint">People with the <b>Approve risky actions</b> permission (owners, admins and managers by default) are never stopped, and approve for others with the PIN they set in <a href="#profile">My profile</a>.</p>') : '') +
      setCard('money', 'Mobile money', 'Numbers customers send money to, and the withdrawal charges suggested at payment.',
        '<h3>Receiving numbers</h3><p class="hint" style="margin-top:2px">When a customer pays by Mobile Money, the number for their network (MTN or Orange) is shown on the screen for them to send to. Choose where each number is used — e.g. one number for the POS and another for the bar. Also printed on receipts and reminders.</p><div id="momoList">' + (s.momoAccounts || []).map(mmRow).join('') + '</div><button type="button" class="btn sm" data-a="mmAdd">' + ic('plus', 'sm') + 'Add a number</button>' +
        '<div class="set-sub"><h3>Withdrawal charges</h3><p class="hint">When a customer pays by MTN MoMo or Orange Money, this grid suggests the charge (kept apart from the sale amount). Staff can still change it on each payment.</p>' + feeEditor() + '</div>') +
      (!has('reminders') ? '' : setCard('reminders', 'Payment reminders', 'The message sent to customers who owe you money.',
        '<div class="tok-row"><span class="hint">Insert:</span>' + REM_TOKENS.map(([t, l]) => '<button type="button" class="chip" data-a="remTok" data-v="' + t + '" title="' + l + '">' + l + '</button>').join('') + '</div>' +
        '<textarea class="inp" name="reminderTemplate" id="remTpl" rows="3">' + esc(s.reminderTemplate || '') + '</textarea>' +
        '<div class="rem-prev"><div class="hint b">Preview</div><div id="remPrev"></div></div>' +
        '<div class="set-grid mt">' + sf('Remind the same customer at most every', unitIn('reminderEvery', s.reminderEvery, 'days', 'inputmode="numeric"'), 'Nobody is reminded twice within this time.') + '</div>' + (K.info.mode === 'saas' ? '<p class="hint mt">Customers with an email address on their profile also get the reminder by email.</p>' : ''))) +
      setCard('catalogue', 'Stores & categories', 'Lists that make adding purchases and items faster.',
        '<h3>' + (isStore() ? 'Suppliers you buy from' : 'Stores you buy from') + '</h3><p class="hint" style="margin:2px 0 10px">Suggested when you add a purchase. Type a name and press Enter.</p>' + storeEditor() +
        '<div class="set-sub"><h3>Categories</h3><p class="hint" style="margin:2px 0 12px">Used to group your items in stock, sales reports and the online shop. Open a category to manage its subcategories.</p>' + catEditor() + '</div>' +
        '<button type="button" class="btn pri lg block mt2" data-a="saveSettings">' + ic('check') + 'Save settings</button>') +
      setCard('units', 'Units of measure', 'The units you buy and sell by — kg, g, cups, bags, buckets… Each item counts its stock in one of them and can be bought or sold in any other that converts.',
        '<p class="hint" style="margin:0 0 12px">Give a unit a size to convert it (1 cup = 250 g). kg, g, litre, mL and the like always convert. Each item can use its own size (a cup of groundnuts weighs more than a cup of salt) — set it on the item, in Stock.</p>' + uomEditor() +
        '<button type="button" class="btn pri lg block mt2" data-a="saveSettings">' + ic('check') + 'Save settings</button>') +
      (!has('delivery') ? '' : setCard('delivery', 'Delivery', 'Agencies you send parcels with, and how customers pay for deliveries.',
        '<h3>Travel agencies</h3><p class="hint" style="margin:2px 0 10px">Suggested at checkout and offered to customers in the online shop. Type a name and press Enter.</p>' + agEditor() +
        '<div class="set-sub"><h3>Who pays, and when</h3><ul class="dl-rules">' +
          '<li><b>Customer sends someone to collect</b><span>Must be paid in full before their delivery person collects.</span></li>' +
          '<li><b>We deliver</b> (local, travel agency, courier)<span>The customer pays before delivery or on delivery — you choose at checkout. Before: it can\'t be sent until paid. On delivery: record the payment before marking it delivered.</span></li>' +
          '<li><b>Delivery fee</b><span>Always paid by the customer — added to the bill, or paid straight to the agency / driver.</span></li></ul></div>' +
        '<button type="button" class="btn pri lg block mt2" data-a="saveSettings">' + ic('check') + 'Save settings</button>')) +
      (hasAny('attendance', 'leave', 'payroll') ? staffRulesCard() : '') +
      '</div>';
    const rest = (has('onlineShop') ? '<div id="set-shop" class="set-anchor">' + shopCard() + '</div>' : '') + (has('branches') ? '<div id="set-branches" class="set-anchor">' + locationsCard() + '</div>' : '') +
      setCard('backup', 'Backup & restore', 'Download all your records to keep them safe. You can restore the file here or load it into the full version of the app.',
        '<div class="row wrap"><button class="btn pri" data-a="backupJson">' + ic('dl') + 'Download full backup</button><button class="btn" data-a="backupXlsx">' + ic('dl') + 'All data as Excel</button><button class="btn" data-a="restore">' + ic('up') + 'Restore from backup</button></div><div class="hint mt">Last backup: ' + (s.lastBackup ? fmtDT(s.lastBackup) : '<b>never</b>') + '</div>') +
      (K.info.mode === 'saas' ? setCard('account', 'Account', K.info.tenant ? 'Plan: <b>' + esc(K.info.tenant.plan) + '</b>' + (K.info.tenant.trialEndsAt ? ' · trial ends ' + fmtDate(String(K.info.tenant.trialEndsAt).slice(0, 10)) : '') : '',
        '<div class="row wrap"><a class="btn" href="#profile">' + ic('user') + 'My profile, email & password</a>' + (canBilling() ? '<a class="btn" href="#billing">' + ic('card') + 'Billing & subscription</a>' : '') + '<a class="btn" href="#help">' + ic('help') + 'Help & support</a></div>' +
        (can('settings') ? '<label class="toggle mt"><input type="checkbox" id="emOrders"' + (s.emailOrders === false ? '' : ' checked') + '>Email the owner and admins when a new online order comes in</label>' : '') +
        (K.info.emailOn === false ? '<div class="alert warn mt small">Emails are not set up on the server yet (no Resend key), so nothing is sent for now.</div>' : ''),
        '<button class="btn sm" data-a="logoutAsk">' + ic('logout', 'sm') + 'Log out</button>') : '');
    setTimeout(setAfterRender, 0);
    return '<div class="settings">' + nav + '<div class="set-main">' + form + rest + '</div></div>' +
      '<div class="set-savebar" id="setBar" role="status" aria-live="polite"><span><b>Unsaved changes</b><span class="hint"> — save before leaving this page</span></span><span class="row"><button type="button" class="btn" data-a="setDiscard">Discard</button><button type="button" class="btn pri" data-a="saveSettings">' + ic('check') + 'Save settings</button></span></div>';
  },
};
/* live bits after the page is drawn: exchange-rate examples, reminder preview */
function setAfterRender() { fxExamples(); remPreview(); tipHints($('#setForm')); }
function fxExamples() {
  const base = ($('#baseCur') || {}).value || baseCode(); const sym = ($('#curSym') || {}).value || baseSym();
  $$('[data-fxrow]').forEach((r) => { const c = $('select', r).value; const v = num($('[data-fxr]', r).value); const sy = (KC.CURRENCIES.find((x) => x[0] === c) || [0, c])[1]; $('.fx-eg', r).textContent = v > 0 ? sy + ' 100 = ' + fmt(v * 100) + ' ' + sym : ''; $('.fx-base', r).textContent = base; });
  const eg = $('#curEg'); if (eg) eg.textContent = '25,000 ' + sym;
}
function remPreview() {
  const ta = $('#remTpl'), out = $('#remPrev'); if (!ta || !out) return; const st = S();
  const momo = ($$('[data-mm]').map((r) => $('select', r).value + ' ' + $('[data-mmn]', r).value).filter((x) => /\d/.test(x)).join(', ')) || st.phone || '';
  out.textContent = ta.value.replace(/\{name\}/g, 'Jeanne').replace(/\{balance\}/g, F(25000)).replace(/\{due\}/g, fmtDate(KC.addDays(todayStr(), 7))).replace(/\{business\}/g, ($('[name=businessName]') || {}).value || st.businessName).replace(/\{momo\}/g, momo).replace(/\{receipts\}/g, 'S261111-A1B');
}
/* staff rules: working days and hours, lateness, overtime, vacation */
function staffRulesCard() {
  const R = KC.staffRules(S()); const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return setCard('staff', 'Staff & pay', 'Used by Attendance (late arrivals, absences), Leave and Payroll.',
    '<h3>Working days</h3><div class="wd-row">' + [1, 2, 3, 4, 5, 6, 0].map((d) => '<label class="wd"><input type="checkbox" name="srD' + d + '"' + (R.workWeek.includes(d) ? ' checked' : '') + '><span>' + DN[d] + '</span></label>').join('') + '</div>' +
    '<div class="set-grid mt">' + sf('Work starts', '<input class="inp" type="time" name="srStart" value="' + esc(R.workStart) + '">', 'Clocking in later than this counts as late.') + sf('Work ends', '<input class="inp" type="time" name="srEnd" value="' + esc(R.workEnd) + '">') +
    sf('Late after', unitIn('srGrace', R.lateGraceMin, 'min', 'inputmode="numeric"'), 'Minutes of grace before someone is marked late.') + sf('Normal working day', unitIn('srHours', R.hoursPerDay, 'hours', 'inputmode="decimal"'), 'Hours beyond this are overtime.') +
    sf('Overtime pay', unitIn('srOT', R.overtimeRate, '× normal', 'inputmode="decimal"'), 'Only for people whose file says overtime is paid.') + sf('Paid vacation per year', unitIn('srLeave', R.leavePerYear, 'days', 'inputmode="decimal"'), 'Can be changed per person in Employees.') +
    sf('Clock in early', unitIn('srEarly', R.earlyMin, 'min', 'inputmode="numeric"'), 'How long before their shift starts staff can clock in.') + '</div>' +
    '<h3 class="mt2">Shifts</h3><p class="hint">Give each person a usual shift in Employees, and change single days in Attendance → Shifts &amp; rota. Lateness, leaving early and overtime are measured against the shift. A shift that ends before it starts (22:00–06:00) runs overnight.</p>' +
    '<div id="shList" class="col">' + KC.shiftsOf(S()).map((s, i) => shiftRow(s, i)).join('') + '</div>' +
    '<button type="button" class="btn sm mt" data-a="shAdd">' + ic('plus', 'sm') + 'Add a shift</button>' +
    '<button type="button" class="btn pri lg block mt2" data-a="saveSettings">' + ic('check') + 'Save settings</button>');
}
const SHIFT_COLORS = ['#E8A33D', '#2F6FB3', '#7A4FB5', '#14202E', '#0D5C63', '#C2410C', '#2E7D32', '#B83280'];
function shiftRow(s, i) {
  s = s || {}; const id = s.id || uid('sh_');
  return '<div class="shf-row" data-shrow="' + esc(id) + '"><input type="color" class="sh-col" value="' + esc(s.color || SHIFT_COLORS[i % SHIFT_COLORS.length]) + '" aria-label="Colour" data-shk="color">' +
    '<input class="inp sh-name" data-shk="name" value="' + esc(s.name || '') + '" placeholder="Name, e.g. Morning" aria-label="Shift name" maxlength="30">' +
    '<input class="inp" type="time" data-shk="start" value="' + esc(s.start || '08:00') + '" aria-label="Starts">' +
    '<span class="muted">–</span><input class="inp" type="time" data-shk="end" value="' + esc(s.end || '16:00') + '" aria-label="Ends">' +
    unitIn('shB_' + id, s.breakMin ?? 30, 'min break', 'inputmode="numeric" data-shk="breakMin" aria-label="Unpaid break"') +
    '<button type="button" class="btn ghost sm" data-a="shDel" aria-label="Delete shift">' + ic('trash', 'sm') + '</button></div>';
}
A.shAdd = () => { $('#shList').insertAdjacentHTML('beforeend', shiftRow(null, $$('#shList [data-shrow]').length)); $$('#shList [data-shk="name"]').pop().focus(); setDirty(); };
A.shDel = async (el) => {
  const row = el.closest('[data-shrow]'); const id = row.dataset.shrow;
  const days = K.raw.rota.filter((r) => r.shiftId === id && r.date >= todayStr()).length; const ppl = (K.raw.staff || []).filter((f) => f.shift && f.shift.id === id).length;
  if ((days || ppl) && !(await confirmBox('This shift is in use' + (ppl ? ' — the usual shift of ' + ppl + (ppl === 1 ? ' person' : ' people') : '') + (days ? (ppl ? ' and' : ' —') + ' planned on ' + days + ' coming day' + (days === 1 ? '' : 's') : '') + '. Without it, those people work the business hours and those days become days off. Delete it?', 'Delete', true))) return;
  row.parentNode.removeChild(row); setDirty();
};
function readShifts() {
  if (!$('#shList')) return S().shifts;
  const out = $$('#shList [data-shrow]').map((r) => { const g = (k) => ($('[data-shk="' + k + '"]', r) || {}).value || ''; return { id: r.dataset.shrow, name: g('name').trim().slice(0, 30), start: g('start'), end: g('end'), breakMin: Math.max(0, Math.round(num(g('breakMin')))), color: g('color') }; });
  return out.filter((s) => s.name && s.start && s.end && s.start !== s.end);
}
/** clock in: required before using the app, and only at work (a point + a distance per branch) */
function clockSettings() {
  const s = S(); const G = s.clockGeo || {};
  return '<div><input type="hidden" name="clockCardOn" value="1">' +
    '<label class="toggle"><input type="checkbox" name="clockRequired"' + (s.clockRequired !== false ? ' checked' : '') + '>Staff must clock in before they can use Aahsso</label>' +
    '<div class="b small mt2">Clock in only at work</div><p class="hint">Stand at the place and tap <b>Use my location here</b>. Staff can then clock in only within the distance you choose. Phone GPS is accurate to about 5–15 m, so the smallest distance is ' + KC.GEO_MIN_RADIUS + ' m; 30–50 m works well indoors.</p>' +
    allLocs().map((L) => { const g = G[L.id] || {}; const set = g.lat !== undefined && g.lat !== '';
      return '<div class="cg-row" data-cg="' + esc(L.id) + '"><div class="cg-n"><b>' + esc(L.name) + '</b><span class="tiny ' + (set ? '' : 'muted') + '" data-cgt>' + (set ? '📍 ' + num(g.lat).toFixed(5) + ', ' + num(g.lng).toFixed(5) + (g.acc ? ' (±' + g.acc + ' m)' : '') : 'Anywhere — no location set') + '</span></div>' +
        '<input type="hidden" name="cg_' + esc(L.id) + '_lat" value="' + esc(g.lat ?? '') + '"><input type="hidden" name="cg_' + esc(L.id) + '_lng" value="' + esc(g.lng ?? '') + '"><input type="hidden" name="cg_' + esc(L.id) + '_acc" value="' + esc(g.acc ?? '') + '">' +
        unitIn('cg_' + L.id + '_r', g.radius || 50, 'm', 'inputmode="numeric" aria-label="Distance allowed"') +
        '<button type="button" class="btn sm" data-a="cgHere" data-id="' + esc(L.id) + '">' + ic('check', 'sm') + 'Use my location here</button>' + (set ? '<button type="button" class="btn sm ghost" data-a="cgClear" data-id="' + esc(L.id) + '">Remove</button>' : '') + '</div>'; }).join('') + '</div>';
}
A.cgHere = async (el) => {
  const row = el.closest('[data-cg]'); const id = row.dataset.cg; el.disabled = true; const t0 = el.innerHTML; el.innerHTML = 'Finding you…';
  const pos = await herePos(); el.disabled = false; el.innerHTML = t0; if (typeof pos === 'string') return toast(pos, true);
  $('[name="cg_' + id + '_lat"]', row).value = pos.lat.toFixed(6); $('[name="cg_' + id + '_lng"]', row).value = pos.lng.toFixed(6); $('[name="cg_' + id + '_acc"]', row).value = pos.acc;
  $('[data-cgt]', row).textContent = '📍 ' + pos.lat.toFixed(5) + ', ' + pos.lng.toFixed(5) + ' (±' + pos.acc + ' m) — save to keep it'; $('[data-cgt]', row).classList.remove('muted'); setDirty();
  if (pos.acc > 30) toast('Location found, but only accurate to ±' + pos.acc + ' m. Try again near a window for a better point.', true);
};
A.cgClear = (el) => { const row = el.closest('[data-cg]'); const id = row.dataset.cg; ['lat', 'lng', 'acc'].forEach((k) => ($('[name="cg_' + id + '_' + k + '"]', row).value = '')); $('[data-cgt]', row).textContent = 'Anywhere — save to apply'; setDirty(); };
function readClockGeo(v) {
  const out = {}; allLocs().forEach((L) => { const lat = v['cg_' + L.id + '_lat'], lng = v['cg_' + L.id + '_lng']; if (lat !== undefined && lat !== '' && lng !== '') out[L.id] = { lat: num(lat), lng: num(lng), acc: num(v['cg_' + L.id + '_acc']) || 0, radius: Math.max(KC.GEO_MIN_RADIUS, Math.round(num(v['cg_' + L.id + '_r']) || 50)) }; });
  return out;
}
const setDirty = () => { K.viewDirty = true; const b = $('#setBar'); if (b) b.classList.add('show'); };
['input', 'change'].forEach((t) => document.addEventListener(t, (e) => {
  if (!e.target.closest || !e.target.closest('#setForm')) return;
  if (e.target.matches('#catQ, #catNew, #storeIn, #catRen, [data-subin]')) return;
  setDirty();
  if (e.target.closest('#set-currency')) fxExamples();
  if (e.target.id === 'remTpl' || e.target.closest('#set-money') || e.target.name === 'businessName') remPreview();
}));
A.setGo = (el) => { const t = $('#set-' + el.dataset.v); if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' }); };
A.setDiscard = async () => { if (await confirmBox('Discard the changes you made on this page?', 'Discard', true)) { K.viewDirty = false; render(true); } };
A.fxAdd = () => { const used = $$('[data-fxc]').map((s) => s.value); const base = ($('#baseCur') || {}).value || baseCode(); const next = (KC.CURRENCIES.find((c) => c[0] !== base && !used.includes(c[0])) || ['USD'])[0]; $('#fxBox').insertAdjacentHTML('beforeend', fxRow(next, '', base)); $$('#fxBox [data-fxr]').pop().focus(); setDirty(); fxExamples(); };
A.fxDel = (el) => { el.closest('[data-fxrow]').remove(); setDirty(); };
A.mmAdd = () => { $('#momoList').insertAdjacentHTML('beforeend', mmRow({})); $$('#momoList [data-mmn]').pop().focus(); setDirty(); };
A.mmDel = (el) => { el.closest('[data-mm]').remove(); setDirty(); remPreview(); };
A.remTok = (el) => { const ta = $('#remTpl'); const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a; ta.value = ta.value.slice(0, a) + el.dataset.v + ta.value.slice(b); ta.focus(); ta.setSelectionRange(a + el.dataset.v.length, a + el.dataset.v.length); setDirty(); remPreview(); };
document.addEventListener('change', (e) => { if (e.target.id === 'baseCur') { const c = KC.CURRENCIES.find((x) => x[0] === e.target.value); const sy = $('#curSym'); if (c && sy) sy.value = c[1]; fxExamples(); } });
// highlight the section you are looking at in the menu
window.addEventListener('scroll', () => {
  if (K.route !== 'settings') return; const nav = $('.set-nav'); if (!nav) return;
  let cur = 'business'; for (const [k] of SET_SECTIONS) { const el = $('#set-' + k); if (el && el.getBoundingClientRect().top < 140) cur = k; }
  $$('button', nav).forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
}, { passive: true });
/* ---------- order sources: the owner's own list (WA, WI, RP, TT, FB…) ---------- */
const srcUsed = () => { const m = {}; K.raw.sales.forEach((x) => { if (x.orderSrc) m[x.orderSrc] = (m[x.orderSrc] || 0) + 1; }); return m; };
function srcEditor() {
  const d = K.ui.srcDraft || []; const used = srcUsed();
  return '<div id="srcEd"><p class="hint" style="margin:0 0 10px">' + tr('Each source has a short code (shown on receipts and lists), a name and a colour. A source already on sales keeps its code: you can rename it, recolour it or hide it from new sales.') + '</p>' +
    '<div class="src-ed">' + d.map((x, i) => { const lock = !x.isNew && !!used[x.code]; // on sales already: its code stays
      return '<div class="src-er' + (x.off ? ' off' : '') + '"><span class="badge src" style="--sc:' + (/^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : '#64748b') + '">' + esc(x.code || '?') + '</span>' +
        '<input class="inp src-ec" value="' + esc(x.code || '') + '" maxlength="4" autocapitalize="characters" placeholder="TT" aria-label="' + esc(tr('Code')) + '" data-i="srcEd" data-k="code" data-n="' + i + '"' + (lock ? ' readonly title="' + esc(tr('On sales already: the code stays')) + '"' : '') + '>' +
        '<input class="inp grow" value="' + esc(x.name || '') + '" placeholder="' + esc(tr('e.g. TikTok')) + '" aria-label="' + esc(tr('Name')) + '" data-i="srcEd" data-k="name" data-n="' + i + '">' +
        '<input type="color" class="src-col" value="' + (/^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : '#64748b') + '" aria-label="' + esc(tr('Colour')) + '" data-i="srcEd" data-k="color" data-n="' + i + '">' +
        '<span class="src-eu hint">' + (used[x.code] && !x.isNew ? fmt(used[x.code]) + ' ' + tr(used[x.code] === 1 ? 'sale' : 'sales') : '') + '</span>' +
        '<button type="button" class="btn sm ghost" data-a="srcOff" data-n="' + i + '">' + tr(x.off ? 'Show' : 'Hide') + '</button>' +
        (used[x.code] && !x.isNew ? '<span></span>' : '<button type="button" class="btn sm ghost danger" data-a="srcDel" data-n="' + i + '" aria-label="' + esc(tr('Remove')) + '">' + ic('trash', 'sm') + '</button>') + '</div>'; }).join('') + '</div>' +
    '<div class="row wrap between mt"><button type="button" class="btn" data-a="srcAdd">' + ic('plus') + tr('Add a source') + '</button><button type="button" class="btn pri" data-a="srcSave">' + ic('check') + tr('Save order sources') + '</button></div></div>';
}
const srcRedraw = () => { const e = document.getElementById('srcEd'); if (e) e.outerHTML = srcEditor(); };
I.srcEd = (el) => { const x = (K.ui.srcDraft || [])[+el.dataset.n]; if (!x) return; let v = el.value; if (el.dataset.k === 'code') { v = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); if (el.value !== v) el.value = v; } x[el.dataset.k] = v; if (el.dataset.k !== 'name') { const b = el.closest('.src-er').querySelector('.badge'); b.textContent = x.code || '?'; if (el.dataset.k === 'color') b.style.setProperty('--sc', v); } };
A.srcAdd = () => { const cols = ['#ea580c', '#0891b2', '#65a30d', '#c026d3', '#dc2626', '#4f46e5', '#ca8a04']; const d = K.ui.srcDraft; d.push({ code: '', name: '', color: cols[d.length % cols.length], isNew: true }); srcRedraw(); const ins = $$('#srcEd .src-ec'); if (ins.length) ins[ins.length - 1].focus(); };
A.srcOff = (el) => { const x = K.ui.srcDraft[+el.dataset.n]; x.off = !x.off; srcRedraw(); };
A.srcDel = (el) => { K.ui.srcDraft.splice(+el.dataset.n, 1); srcRedraw(); };
A.srcSave = async () => {
  const list = K.ui.srcDraft.map((x) => { const o = { code: String(x.code || '').toUpperCase(), name: String(x.name || '').trim(), color: /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color.toLowerCase() : '#64748b' }; if (x.off) o.off = true; return o; });
  const err = KC.sourcesCheck(list, Object.keys(srcUsed())); if (err) return toast(tr(err), true);
  if (await saveSettings({ orderSources: list })) { K.ui.srcDraft = list.map((x) => Object.assign({}, x)); srcRedraw(); toast(tr('Order sources saved')); }
};

async function saveSettings(patch) {
  const cur = Object.assign({}, K.raw.settings, patch, { id: 'main' });
  K.raw.settings = cur; recompute();
  return save('settings', cur);
}
function readStaffRules(v) {
  const R = KC.staffRules(S()); const wk = [0, 1, 2, 3, 4, 5, 6].filter((d) => v['srD' + d]);
  if (v.srStart === undefined) return S().staffRules || null;
  return { workWeek: wk.length ? wk : R.workWeek, workStart: v.srStart || R.workStart, workEnd: v.srEnd || R.workEnd, lateGraceMin: Math.max(0, num(v.srGrace)), hoursPerDay: num(v.srHours) || R.hoursPerDay, overtimeRate: num(v.srOT) || R.overtimeRate, leavePerYear: v.srLeave === '' ? R.leavePerYear : num(v.srLeave), earlyMin: v.srEarly === '' || v.srEarly === undefined ? R.earlyMin : Math.max(0, Math.round(num(v.srEarly))) };
}
A.saveSettings = async () => {
  const v = formVals($('#setForm'));
  const cd = catDraftForSave(); const cats = cd.cats;
  if (!Object.keys(cats).length) { toast('Keep at least one category', true); return; }
  if (cd.items.length && !(await confirmBox('Renaming moves ' + cd.items.length + ' item' + (cd.items.length === 1 ? '' : 's') + ' to the new name. Continue?', 'Save and move items'))) return;
  const mm = $$('#momoList [data-mm]').map((r) => ({ method: $('[name=mmMethod]', r).value, number: $('[data-mmn]', r).value.trim(), label: $('[data-mml]', r).value.trim(), use: ($('[data-mmu]', r) || {}).value || '' })).map((m) => { if (!m.use) delete m.use; return m; }).filter((m) => m.number);
  const fee = feeDraftForSave(); if (fee.error) { toast(fee.error, true); const ed = $('#feeEd'); if (ed) ed.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  const momoFeeTables = fee.tables;
  const rates = isStore() ? Object.assign({}, S().fxRates || {}) : {}; $$('[data-fxc]').forEach((i) => { const c = i.value.trim().toUpperCase(); const r = num($('[data-fxr="' + i.dataset.fxc + '"]').value); if (c && r > 0 && c !== v.baseCurrency) rates[c] = r; });
  const curInfo = KC.CURRENCIES.find((c) => c[0] === v.baseCurrency) || [v.baseCurrency, v.baseCurrency];
  const uo = uomDraftForSave(); if (uo.error) { toast(uo.error, true); const ed = $('#uomEd'); if (ed) ed.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  const patch = { ...(v.priceRule ? { priceRule: v.priceRule } : {}), ...(uo.units ? { units: uo.units } : {}), currency: v.baseCurrency || 'XAF', currencySymbol: v.currencySymbol || curInfo[1], fxRates: rates, fxRate: rates.USD || num(S().fxRate) || 600, businessName: v.businessName || 'My Business', tagline: v.tagline, phone: v.phone, address: v.address, receiptFooter: v.receiptFooter, socials: Object.fromEntries(KC.SOCIALS.map(([k]) => [k, String(v['so_' + k] || '').trim().slice(0, 120)]).filter((x) => x[1])), tipsOn: !!v.tipsOn,  defaultMarkup: num(v.defaultMarkup), minMarkup: num(v.minMarkup), roundTo: num(v.roundTo), lowStock: num(v.lowStock), expiryWarnDays: num(v.expiryWarnDays), wholesaleMarkup: num(v.wholesaleMarkup), bulkQty: num(v.bulkQty), creditDays: num(v.creditDays) || 14, reminderTemplate: v.reminderTemplate, reminderEvery: num(v.reminderEvery) || 7, defaultCreditLimit: v.defaultCreditLimit === '' ? null : num(v.defaultCreditLimit),
    ...(v.clockCardOn ? { clockRequired: !!v.clockRequired, clockGeo: readClockGeo(v) } : {}),
    ...(K.info.mode === 'saas' && v.apDiscountPct !== undefined ? { approvals: { discountPct: v.apDiscountPct === '' ? null : Math.max(0, Math.min(100, num(v.apDiscountPct))), refundAbove: v.apRefundAbove === '' ? null : Math.max(0, num(v.apRefundAbove)), cancel: !!v.apCancel } } : {}), momoAccounts: mm, momoFeeTables, vendors: K.ui.storeDraft.slice(), shopAgencies: (K.ui.agDraft || []).slice(0, 30), staffRules: readStaffRules(v), shifts: readShifts(), categories: Object.keys(cats).length ? cats : KC.CATEGORIES };
  if (patch.currency === (S().currency || 'XAF')) { const h = KC.fxHistWith(S(), patch.fxRates, todayStr()); if (Object.keys(h).length) patch.fxHist = h; } // a new rate from today: what was bought before keeps its rate
  if (await saveSettings(patch)) {
    // items that used a renamed category / subcategory follow the new name
    for (const pr of cd.items) { const m = cd.moves.find((x) => (pr.category || 'Other') === x.from && (x.sub === undefined || (pr.subcategory || '') === x.sub)); await save('products', Object.assign({}, pr, { category: m.to }, m.toSub !== undefined ? { subcategory: m.toSub } : {})); }
    toast(cd.items.length ? 'Settings saved · ' + cd.items.length + ' item(s) moved to the new name' : 'Settings saved'); render(true);
  }
};
A.logoUp = async () => {
  const f = await snapPhoto({ title: 'Your logo' }); if (!f) return;
  const img = new Image(); img.src = URL.createObjectURL(f); await img.decode();
  const c = document.createElement('canvas'); const s = 256; c.width = c.height = s; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, s, s); const r = Math.min(s / img.width, s / img.height); g.drawImage(img, (s - img.width * r) / 2, (s - img.height * r) / 2, img.width * r, img.height * r);
  // save the logo without re-drawing the form, so unsaved edits on this screen are kept
  if (await saveSettings({ logo: c.toDataURL('image/jpeg', 0.85) })) { toast('Logo updated'); refreshLogo(); }
};
A.logoDel = async () => { await saveSettings({ logo: '' }); refreshLogo(); };
function refreshLogo() { const row = $('#setLogo'); const s = S(); if (row) row.innerHTML = logoHTML('logo" style="width:64px;height:64px;font-size:19px') + '<div class="logo-txt"><div class="b">Logo ' + infoTip('Square PNG or JPG works best.') + '</div></div><button type="button" class="btn sm" data-a="logoUp">' + ic('up', 'sm') + 'Upload logo</button>' + (s.logo ? '<button type="button" class="btn sm ghost" data-a="logoDel">Remove</button>' : ''); shell(); }
function fullBackup() { const o = { app: 'aahsso', version: 1, exportedAt: new Date().toISOString(), business: S().businessName, data: {} }; COLLECTIONS.forEach((c) => (o.data[c] = c === 'settings' ? [Object.assign({ id: 'main' }, K.raw.settings)] : K.raw[c])); if (K.raw.members.length) o.data.members = K.raw.members; return o; }
async function embedPhotos(b) {
  // Photos stored as files are copied into the backup so it restores anywhere.
  const inline = async (ref) => { if (!ref || String(ref).startsWith('data:')) return ref; try { const bl = await (await fetch(imgSrc(ref))).blob(); return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(bl); }); } catch (e) { return ref; } };
  for (const p of b.data.products) {
    const done = {}; // the cover is also in the gallery: copied once
    if (p.image) p.image = done[p.image] = await inline(p.image);
    if (Array.isArray(p.images)) for (let i = 0; i < p.images.length; i++) { const r = p.images[i]; p.images[i] = done[r] !== undefined ? done[r] : (done[r] = await inline(r)); }
  }
}
A.backupJson = async () => {
  const b = JSON.parse(JSON.stringify(fullBackup()));
  toast('Preparing backup…'); await embedPhotos(b); await saveFile('Backup-' + S().businessName.replace(/\W+/g, '-') + '-' + todayStr() + '.json', new Blob([JSON.stringify(b)], { type: 'application/json' }));
  if (can('settings')) saveSettings({ lastBackup: new Date().toISOString() });
};
A.backupXlsx = () => {
  const flat = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => (r[k] = v && typeof v === 'object' ? JSON.stringify(v) : v)); return r; };
  const sheets = {
    Products: K.raw.products.map((p) => Object.assign(flat(p), { in_stock: K.C.prodX[p.id].available, avg_cost: Math.round(K.C.prodX[p.id].avgCost), price_max: K.C.prodX[p.id].priceMax })),
    Purchases: K.raw.lots.map((l) => Object.assign(flat(l), { item: (byId('products', l.productId) || {}).name, landed_unit_cost: Math.round(K.C.lotX[l.id].landedUnit), available: K.C.lotX[l.id].available })),
    Containers: K.raw.shipments.map((s) => flat(s)),
    ContainerCosts: K.raw.shipments.flatMap((s) => (s.costs || []).map((c) => Object.assign({ container: s.name }, c))),
    Customers: K.raw.customers.map(flat), Sales: K.raw.sales.map(saleRow),
    SaleLines: K.raw.sales.flatMap((s) => (s.lines || []).map((l) => ({ receipt: s.no, date: saleDate(s), customer: s.customerName, item: l.name, qty: l.qty, unit_price: l.unitPrice, condition: l.condition || '', working: l.working || '', collected: s.delivered ? 'yes' : 'no', returned: (l.returns || []).reduce((a, r) => a + num(r.qty), 0) }))),
    Payments: K.raw.sales.flatMap((s) => (s.payments || []).map((p) => ({ receipt: s.no, sale_txn_id: KC.saleTxnId(s), customer: s.customerName, date: p.date, mode: p.method, account: p.account, txn_id: p.ref, amount: p.amount, momo_charges: num(p.fee), total_sent: num(p.amount) + Math.max(0, num(p.fee)), note: p.note || '', by: p.by || '' }))),
    SupplierPayments: K.raw.bills.flatMap((b) => (b.payments || []).map((p) => ({ bill_txn_id: KC.billTxnId(b), supplier: (byId('suppliers', b.supplierId) || {}).name || '', description: b.description || '', currency: b.currency, date: p.date, mode: p.method, paid_to: p.account || '', txn_id: p.ref || '', amount: p.amount, momo_charges: num(p.fee), total_sent: num(p.amount) + Math.max(0, num(p.fee)), by: p.by || '' }))),
    Adjustments: K.raw.adjustments.map(flat), Expenses: K.raw.expenses.map(flat),
  };
  if (K.raw.assets.length) sheets.Assets = K.raw.assets.map((a) => { const v = KC.assetValue(a, S(), todayStr()); return Object.assign(flat(a), { full_cost: Math.round(v.cost), value_today: Math.round(v.book), value_lost: Math.round(v.accumulated) }); });
  xlsxDownload('All-data-' + todayStr() + '.xlsx', sheets);
};
A.restore = async () => {
  const f = await pickFile('.json,application/json'); if (!f) return;
  let b; try { b = JSON.parse(await f.text()); } catch (e) { return toast('That file is not a valid backup', true); }
  if (!b || !b.data) return toast('That file is not an Aahsso backup', true);
  const counts = COLLECTIONS.map((c) => (b.data[c] || []).length);
  const total = counts.reduce((a, n) => a + n, 0);
  if (!(await confirmBox('Restore ' + total + ' records from ' + (b.business || 'backup') + ' (' + fmtDT(b.exportedAt) + ')? Records with the same ID are overwritten; nothing is deleted.', 'Restore'))) return;
  const sh = openSheet({ title: 'Restoring…', body: '<div class="center"><div class="b" id="rsP">0 / ' + total + '</div><div class="bar mt"><i id="rsB" style="width:0"></i></div><div class="tiny muted mt">Keep this screen open.</div></div>' });
  let n = 0; const first = ['settings', 'locations', 'customers', 'deposits']; // an advance must be there before the sale it paid
  for (const c of first.concat(COLLECTIONS.filter((x) => !first.includes(x))).concat(K.info.mode === 'cloud' && can('team') ? ['members'] : [])) for (const d of b.data[c] || []) {
    if (!d || !d.id || (c === 'deposits' && d.deleted)) continue; const o = Object.assign({}, d);
    if (c === 'products' && K.store.uploadImage) { // photos inside the backup become files again (the cover and the gallery, each once)
      const up = {}; const put = async (r) => { if (!r || !String(r).startsWith('data:')) return r; if (up[r]) return up[r]; try { const bl = await (await fetch(r)).blob(); up[r] = (await K.store.uploadImage(bl)) || r; } catch (e) { up[r] = r; } return up[r]; };
      if (o.image) o.image = await put(o.image); if (Array.isArray(o.images)) o.images = await Promise.all(o.images.map(put));
    }
    try { await K.store.put(c, c === 'settings' ? 'main' : o.id, o); } catch (e) { console.warn(e); }
    n++; if (n % 5 === 0) { $('#rsP', sh).textContent = n + ' / ' + total; $('#rsB', sh).style.width = (n / total * 100) + '%'; await new Promise((r) => setTimeout(r, 40)); }
  }
  for (const d of (b.data.deposits || []).filter((x) => !x.deleted && (x.refunds || []).length)) { try { await K.store.put('deposits', d.id, Object.assign({}, d)); } catch (e) { console.warn(e); } } // then what was given back
  closeSheet(); toast('Restored ' + n + ' records'); scheduleRender();
};


function custCredit(c, owed) {
  if (!has('credit')) return '';
  const lim = KC.creditLimitOf(S(), c); if (lim === null && !owed) return '';
  const used = lim ? Math.min(100, owed / lim * 100) : 0;
  return '<div class="card pad mb"><div class="row between"><h3>Credit</h3><span class="small">' + (lim === null ? 'No limit set' : 'Limit ' + F(lim) + (c.creditLimit === undefined || c.creditLimit === null || c.creditLimit === '' ? ' (default)' : '')) + '</span></div>' +
    (lim !== null ? '<div class="bar mt"><i style="width:' + used + '%;background:' + (used >= 100 ? 'var(--bad)' : used > 75 ? 'var(--accent)' : 'var(--brand)') + '"></i></div><div class="row between small mt"><span class="muted">Owes ' + F(owed) + '</span><b>' + F(Math.max(0, lim - owed)) + ' available</b></div>' : '<div class="small muted mt">Owes ' + F(owed) + '</div>') + '</div>';
}
function custHeld(c) {
  const lots = K.raw.lots.filter((l) => l.reservedFor === c.id && K.C.lotX[l.id] && K.C.lotX[l.id].clientAvail > 0);
  if (!lots.length) return '';
  return '<div class="card pad mb"><h3 class="mb">Ordered for this client (not yet sold)</h3>' + lots.map((l) => { const p = byId('products', l.productId) || {}; const x = K.C.lotX[l.id]; return '<div class="row cl">' + thumb(p, 36, 9) + '<div class="grow"><div class="b">' + esc(p.name) + '</div><div class="tiny muted">' + x.clientAvail + ' unit(s) · ' + lotStageBadge(l) + '</div></div>' + (seeCost() ? '<div class="right"><div class="tiny faint">Full landed cost</div><b class="money">' + F(x.landedUnit) + '</b></div>' : '') + '</div>'; }).join('') + '<div class="tiny muted mt">Sell it to them from New sale (select this customer first). Charge at least the full landed cost.</div></div>';
}
function custItems(live) {
  const m = {}; live.forEach((s) => (s.lines || []).forEach((l) => { const o = (m[l.productId] = m[l.productId] || { name: l.name, times: 0, qty: 0, total: 0, last: '', prices: [] }); const rq = (l.returns || []).reduce((a, r) => a + num(r.qty), 0); o.times++; o.qty += num(l.qty) - rq; o.total += (num(l.qty) - rq) * num(l.unitPrice); o.prices.push(num(l.unitPrice)); if (saleDate(s) > o.last) o.last = saleDate(s); }));
  const rows = Object.values(m).sort((a, b) => b.total - a.total); if (!rows.length) return '';
  return '<div class="card mb"><div class="pad"><h3>Items they buy</h3></div><div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Times</th><th class="r">Units</th><th class="r">Avg price</th><th class="r">Total</th><th>Last</th></tr></thead><tbody>' +
    rows.map((o) => '<tr><td class="si-item">' + esc(o.name) + '</td><td class="r">' + o.times + '</td><td class="r">' + fmt(o.qty) + '</td><td class="r money">' + fmt(o.prices.reduce((a, b) => a + b, 0) / o.prices.length) + '</td><td class="r money">' + fmt(o.total) + '</td><td class="nowrap">' + fmtDate(o.last) + '</td></tr>').join('') + '</tbody></table></div></div>';
}


A.meEmail = async () => {
  const v = $('#meEmail').value.trim();
  if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return toast('Type a valid email address', true);
  try { const r = await K.store.req('PATCH', '/api/me', { email: v }); K.info.user = Object.assign({}, K.info.user, { email: r.email || '' }); toast(v ? 'Email saved' : 'Email removed'); } catch (e) { toast(e.message, true); }
};
document.addEventListener('change', async (e) => { const el = e.target; if (el.id !== 'emOrders') return;  const on = el.checked; if (await saveSettings({ emailOrders: on })) toast(on ? 'You will get an email for each new order' : 'No more order emails'); else el.checked = !on; });
A.pwChange = async () => { try { await K.store.req('POST', '/api/me/password', { current: $('#pwOld').value, password: $('#pwNew').value }); $('#pwOld').value = $('#pwNew').value = ''; toast('Password changed'); } catch (e) { toast(e.message, true); } };

/* ---------- tables: customers, expenses ---------- */
function custTable(list, stats) {
  const st = (c) => stats[c.id] || { n: 0, total: 0, owed: 0, last: '' };
  return dataTable({
    id: 'custList', rows: list, noun: 'customer', empty: '<div class="big">👥</div>No customers yet.',
    rowAttr: (c) => ' data-a="openCust" data-id="' + c.id + '"',
    cols: [
      { k: 'name', label: 'Name', core: true, v: (c) => c.name, html: (c) => '<b>' + esc(c.name) + '</b>' },
      { k: 'phone', label: 'Phone', core: true, v: (c) => c.phone || '' },
      { k: 'wa', label: 'WhatsApp', v: (c) => c.whatsapp && c.whatsapp !== c.phone ? c.whatsapp : '', cls: 'mut' },
      { k: 'type', label: 'Type', core: true, st: false, v: (c) => c.type || 'Retail', html: (c) => c.type && c.type !== 'Retail' ? '<span class="badge brand">' + esc(c.type) + '</span>' : '<span class="mut">Retail</span>' },
      { k: 'city', label: 'Town', v: (c) => c.city || '' },
      { k: 'email', label: 'Email', v: (c) => c.email || '', cls: 'mut' },
      { k: 'n', label: 'Purchases', core: true, st: false, num: true, v: (c) => st(c).n, total: (rows) => fmt(dtSum(rows, (c) => st(c).n)) },
      { k: 'total', label: 'Total bought', core: true, money: true, cls: 'b', v: (c) => st(c).total, total: (rows) => fmt(dtSum(rows, (c) => st(c).total)) },
      { k: 'owed', label: 'Owes', core: true, money: true, v: (c) => st(c).owed || '', html: (c) => st(c).owed > 0 ? '<span style="color:var(--bad);font-weight:600">' + fmt(st(c).owed) + '</span>' : dtNil, total: (rows) => fmt(dtSum(rows, (c) => st(c).owed)) },
      has('credit') && { k: 'lim', label: 'Credit limit', money: true, v: (c) => { const l = KC.creditLimitOf(S(), c); return l === null ? '' : l; } },
      has('credit') && { k: 'left', label: 'Credit left', money: true, v: (c) => { const l = KC.creditLimitOf(S(), c); return l === null ? '' : Math.max(0, l - st(c).owed); } },
      { k: 'last', label: 'Last purchase', core: true, st: false, v: (c) => st(c).last, html: (c) => dtDate(st(c).last) },
      { k: 'since', label: 'Customer since', v: (c) => (c.createdAt || '').slice(0, 10), html: (c) => dtDate((c.createdAt || '').slice(0, 10)) },
    ],
  });
}
function expTable(list, id, opts = {}) {
  return dataTable({
    id, rows: list, noun: 'expense', empty: opts.empty || 'No expenses here.', bar: opts.plain ? false : undefined,
    rowAttr: (e) => ' data-a="expEdit" data-id="' + e.id + '"',
    cols: [
      opts.noDate ? null : { k: 'date', label: 'Date', core: true, v: (e) => e.date, html: (e) => dtDate(e.date) },
      { k: 'cat', label: 'What for', core: true, v: (e) => e.category, html: (e) => '<b>' + esc(e.category) + '</b>' },
      { k: 'phase', label: 'Phase', core: true, st: false, v: (e) => { const st = KC.expenseStage(e); return st[0] === 'general' ? 'Day-to-day' : st[2] === st[1] ? st[2] : st[2] + ' · ' + st[1]; }, html: (e) => { const st = KC.expenseStage(e); return '<span class="phb ph-' + st[2].toLowerCase().replace(/[^a-z]/g, '') + '">' + esc(st[0] === 'general' ? 'Day-to-day' : st[2] === st[1] ? st[2] : st[2] + ' · ' + st[1]) + '</span>'; } },
      { k: 'ship', label: 'Shipment', v: (e) => e.shipmentId ? ((byId('shipments', e.shipmentId) || {}).name || '') : '', cls: 'mut' },
      { k: 'desc', label: 'Details', core: true, v: (e) => e.description || '' },
      { k: 'method', label: 'Paid from', core: true, v: (e) => (e.accountId && accGet(e.accountId) ? accGet(e.accountId).name : accFor(e.method, e.currency, e.date).name) },
      { k: 'amount', label: 'Amount', core: true, money: true, cls: 'b', v: (e) => num(e.amount), html: (e) => fmt(num(e.amount)) + (e.currency && e.currency !== baseCode() && num(e.fAmount) ? '<div class="tiny muted">' + money(num(e.fAmount), e.currency) + '</div>' : ''), total: (rows) => fmt(dtSum(rows, (e) => e.amount)) },
      { k: 'by', label: 'Recorded by', core: !!opts.plain, st: false, v: (e) => e.by || '', cls: 'mut' },
      allLocs().length > 1 ? { k: 'branch', label: 'Branch', v: (e) => locName(e.locationId || 'main'), cls: 'mut' } : null,
      K.raw.assets.length ? { k: 'asset', label: 'Asset', v: (e) => e.assetId ? assetName(e.assetId) : '', cls: 'mut' } : null,
    ],
  });
}

/* ---------- settings: online shop ---------- */
const newShopKey = () => { const a = new Uint8Array(10); crypto.getRandomValues(a); return Array.from(a, (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };
function shopCard() {
  const s = S(); const on = !!s.shopEnabled && !!(s.shopSlug || s.shopId);
  const slug = s.shopSlug || KC.shopSlugify(s.businessName) || '';
  if (K.info.mode !== 'saas') return '<div class="card pad2 mb"><h2 class="mb">Online shop</h2><p class="muted small" style="margin:0">Clients can browse your stock and send orders with their delivery details from a public link. This needs the online (server) version of Aahsso.</p></div>';
  return '<div class="card pad2 mb" id="shopCard"><div class="row between wrap mb"><h2>Online shop</h2>' + (on ? '<span class="badge ok">On</span>' : '<span class="badge">Off</span>') + '</div>' +
    '<p class="muted small" style="margin-top:0">A public page where clients see items in stock with prices and photos, choose quantities and type their own details: name, phone, delivery (pickup, local, travel agency, courier), town, agency, recipient name and number. Orders arrive under <a href="#orders">Online orders</a> for you to confirm. Costs and exact stock are never shown.</p>' +
    (on ? '<div class="shop-link"><div class="lbl">Your shop link</div><div class="shop-url">' + esc(shopLink()) + '</div><div class="shop-acts"><button class="btn sm" data-a="shopCopy">' + ic('copy', 'sm') + 'Copy link</button><a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent('Order from ' + s.businessName + ' here: ' + shopLink()) + '">' + ic('wa', 'sm') + 'Share on WhatsApp</a><a class="btn sm" target="_blank" rel="noopener" href="' + esc(shopLink()) + '">Open shop</a></div></div>' : '') +
    '<label class="toggle shop-toggle"><input type="checkbox" id="shopOn"' + (on ? ' checked' : '') + '> Online shop is on</label>' +
    '<label class="f"><span class="lbl">Shop address</span><div class="slug-in"><span class="slug-pre">' + esc(location.host) + '/s/</span><input class="inp" id="shopSlug" value="' + esc(slug) + '" maxlength="40" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="your-store-name"></div>' +
      '<span class="hint slug-msg" id="slugMsg">Your store name, easy to remember and share. Letters, numbers and dashes.</span></label>' +
    field('Message at the top of your shop (optional)', '<textarea class="inp" id="shopMsg" rows="2" maxlength="300" placeholder="e.g. Delivery everywhere in Cameroon by travel agency. Pay by MTN MoMo or Orange Money.">' + esc(s.shopMessage || '') + '</textarea>') +
    '<p class="hint" style="margin:4px 0 0">Travel agencies offered to customers are set in <b>Delivery</b>.</p>' +
    '<div class="row wrap shop-save"><button class="btn pri" data-a="shopSave">' + ic('check') + 'Save online shop</button></div></div>';
}
A.shopSave = async () => {
  const on = $('#shopOn').checked; const s = S();
  const slug = KC.shopSlugify($('#shopSlug').value); $('#shopSlug').value = slug;
  const bad = KC.shopSlugError(slug); if (bad) { slugMsg(bad, 'bad'); $('#shopSlug').focus(); return toast(bad, true); }
  if (s.shopSlug && slug !== s.shopSlug && s.shopEnabled && !(await confirmBox('Change your shop address to /s/' + slug + '? The old address /s/' + s.shopSlug + ' will stop working for anyone who has it.', 'Change address', true))) return;
  try {
    const chk = await K.store.req('GET', '/api/shop-address?slug=' + encodeURIComponent(slug));
    if (!chk.available && slug !== s.shopSlug) { slugMsg(chk.reason + (chk.suggestion ? ' — try ' + chk.suggestion : ''), 'bad'); return toast('That address is taken' + (chk.suggestion ? ' — try ' + chk.suggestion : ''), true); }
  } catch (e) { /* offline: the server checks again when it saves */ }
  const patch = { shopEnabled: on, shopId: s.shopId || newShopKey(), shopSlug: slug, shopMessage: $('#shopMsg').value.trim().slice(0, 300) };
  const before = { shopSlug: s.shopSlug, shopEnabled: s.shopEnabled };
  const ok = await saveSettings(patch);
  if (!ok) { Object.assign(K.raw.settings, before); recompute(); render(true); return; }
  toast(on ? 'Online shop is on — copy the link and share it' : 'Online shop saved (off)'); render(true);
};
const slugMsg = (t, cls) => { const m = $('#slugMsg'); if (m) { m.textContent = t; m.className = 'hint slug-msg' + (cls ? ' ' + cls : ''); } };
let slugTimer = null;
document.addEventListener('input', (e) => {
  if (e.target.id !== 'shopSlug') return;
  clearTimeout(slugTimer);
  const raw = e.target.value; const slug = KC.shopSlugify(raw);
  const bad = KC.shopSlugError(slug); if (bad) return slugMsg(bad, 'bad');
  if (slug === S().shopSlug) return slugMsg('✓ This is your current address: ' + location.host + '/s/' + slug, 'ok');
  slugMsg('Checking…');
  slugTimer = setTimeout(async () => {
    try {
      const r = await K.store.req('GET', '/api/shop-address?slug=' + encodeURIComponent(slug));
      if (KC.shopSlugify($('#shopSlug').value) !== r.slug) return;
      slugMsg(r.available ? '✓ Available: ' + location.host + '/s/' + r.slug : (r.reason || 'Not available') + (r.suggestion ? ' — try ' + r.suggestion : ''), r.available ? 'ok' : 'bad');
    } catch (err) { slugMsg('Could not check right now — it will be checked when you save.'); }
  }, 400);
});
document.addEventListener('blur', (e) => { if (e.target.id === 'shopSlug') { const v = KC.shopSlugify(e.target.value); if (v) e.target.value = v; } }, true);

/* ---------- settings: MoMo / Orange Money withdrawal charges (visual editor, no JSON) ---------- */
const FEE_OPS = ['MTN MoMo', 'Orange Money'];
const feeCopy = (t) => JSON.parse(JSON.stringify(t || KC.DEFAULT_MOMO_FEE_TABLES));
/** Problems in one operator's grid. errors block saving; warnings are only shown. */
function feeIssues(tiers) {
  const errors = [], warnings = [];
  const rows = tiers.map((t, i) => Object.assign({ n: i + 1 }, t)).sort((a, b) => num(a.min) - num(b.min));
  tiers.forEach((t, i) => {
    const n = 'Range ' + (i + 1);
    if (t.min === '' || t.min === null || t.min === undefined) errors.push(n + ': type the "From" amount');
    if (t.max !== '' && t.max !== null && t.max !== undefined && num(t.max) < num(t.min)) errors.push(n + ': "To" is below "From"');
    if (t.type === 'pct' ? t.pct === '' || t.pct === undefined || t.pct === null : t.fee === '' || t.fee === undefined || t.fee === null) errors.push(n + ': type the ' + (t.type === 'pct' ? 'percentage' : 'charge'));
    if ([t.min, t.max, t.fee, t.pct, t.taxPct, t.taxFixed].some((v) => v !== '' && v !== null && v !== undefined && num(v) < 0)) errors.push(n + ': amounts cannot be negative');
  });
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i]; const aMax = a.max === '' || a.max == null ? Infinity : num(a.max);
    if (num(b.min) <= aMax) errors.push('Ranges ' + a.n + ' and ' + b.n + ' overlap');
    else if (num(b.min) > aMax + 1) warnings.push('No charge for amounts from ' + fmt(aMax + 1) + ' to ' + fmt(num(b.min) - 1) + ' ' + baseSym());
  }
  // operators have their own minimum and maximum withdrawal, so the outer edges are information, not a problem
  const last = rows[rows.length - 1];
  const covers = rows.length ? fmt(num(rows[0].min)) + ' ' + baseSym() + ' – ' + (last.max === '' || last.max == null ? 'no limit' : fmt(num(last.max)) + ' ' + baseSym()) : '';
  return { errors, warnings, covers };
}
function feeEditor() { return '<div id="feeEd">' + feeEditorInner() + '</div>'; }
function feeEditorInner() {
  const op = K.ui.feeOp || FEE_OPS[0]; const tiers = K.ui.feeDraft[op] || (K.ui.feeDraft[op] = []);
  const tables = Object.assign({}, K.ui.feeDraft); const iss = feeIssues(tiers);
  const LBL = { min: 'From', max: 'To', fee: 'Charge', pct: 'Charge %', taxPct: 'Tax %', taxFixed: 'Extra' };
  const numIn = (i, k, v, unit, ph) => '<div class="fee-in' + (unit ? (unit === '%' ? ' pct' : '') : ' bare') + '"><input class="inp" inputmode="decimal" data-ft="' + k + '" data-fi="' + i + '" value="' + (v === undefined || v === null ? '' : esc(v)) + '" placeholder="' + (ph || '') + '" aria-label="' + LBL[k] + ' for range ' + (i + 1) + '">' + (unit ? '<span class="fee-u">' + unit + '</span>' : '') + '</div>';
  const top = (t) => { const hi = t.max === '' || t.max == null ? null : num(t.max); return hi === null ? '—' : fmt(KC.calcMomoFee(op, hi, { momoFeeTables: tables })) + ' ' + baseSym(); };
  const tryAmt = K.ui.feeTry === undefined ? 50000 : K.ui.feeTry; const tryFee = KC.calcMomoFee(op, tryAmt, { momoFeeTables: tables });
  return '<div class="row wrap between mb"><div class="seg" role="tablist">' + FEE_OPS.map((o) => '<button type="button" role="tab" aria-selected="' + (o === op) + '" class="' + (o === op ? 'on' : '') + '" data-a="feeOp" data-v="' + esc(o) + '">' + esc(o) + ' <span class="tiny muted">' + (K.ui.feeDraft[o] || []).length + '</span></button>').join('') + '</div>' +
      '<div class="row wrap"><button type="button" class="btn sm" data-a="feeAdd">' + ic('plus', 'sm') + 'Add a range</button><button type="button" class="btn sm" data-a="feeReset">Reset to standard grid</button></div></div>' +
    (tiers.length ? '<div class="fee-grid"><div class="fee-hd" aria-hidden="true"><span>#</span><span>From <i>' + baseSym() + '</i></span><span>To <i>' + baseSym() + '</i></span><span>Charge type</span><span>Charge <i>' + baseSym() + ' / %</i></span><span>+ Tax <i>%</i></span><span>+ Extra <i>' + baseSym() + '</i></span><span class="r" title="The charge for the largest amount in this range">At top</span><span></span></div>' +
      tiers.map((t, i) => { const pct = t.type === 'pct'; const na = '<span class="fee-na" title="Only for percentage charges">—</span>';
        const cell = (cls, label, inner) => '<div class="fee-c ' + cls + '"><span class="fee-ml">' + label + '</span>' + inner + '</div>';
        return '<div class="fee-r"><div class="fee-c c-n"><span class="fee-num">' + (i + 1) + '</span></div>' +
          cell('c-min', 'From (' + baseSym() + ')', numIn(i, 'min', t.min, '', '0')) +
          cell('c-max', 'To (' + baseSym() + ')', numIn(i, 'max', t.max, '', 'No limit')) +
          cell('c-type', 'Charge type', '<select class="inp fee-type" data-ft="type" data-fi="' + i + '" aria-label="Charge type for range ' + (i + 1) + '"><option value="fixed"' + (pct ? '' : ' selected') + '>Fixed</option><option value="pct"' + (pct ? ' selected' : '') + '>Percent</option></select>') +
          cell('c-fee', pct ? 'Charge (%)' : 'Charge (' + baseSym() + ')', pct ? numIn(i, 'pct', t.pct, '', '1') : numIn(i, 'fee', t.fee, '', '0')) +
          cell('c-tax', '+ Tax (%)', pct ? numIn(i, 'taxPct', t.taxPct, '', '0') : na) +
          cell('c-ext', '+ Extra (' + baseSym() + ')', pct ? numIn(i, 'taxFixed', t.taxFixed, '', '0') : na) +
          cell('c-top', 'At top of range', '<b class="fee-top" data-top="' + i + '" title="The charge for the largest amount in this range">' + top(t) + '</b>') +
          '<div class="fee-c c-del"><button type="button" class="icon-btn" data-a="feeDel" data-i="' + i + '" title="Remove this range" aria-label="Remove range ' + (i + 1) + '">' + ic('trash', 'sm') + '</button></div></div>'; }).join('') +
      '</div>' : '<div class="card empty small">No ranges for ' + esc(op) + ' — no charge will be suggested. <button type="button" class="btn sm" data-a="feeAdd">Add a range</button></div>') +
    '<div id="feeMsgs">' + feeMsgs(iss) + '</div>' +
    '<div class="card pad mt fee-try"><div class="row wrap"><b>Try it</b><span class="muted small">A customer pays</span><div class="fee-in fee-try-in"><input class="inp" inputmode="numeric" id="feeTry" value="' + esc(tryAmt) + '" aria-label="Amount to test"><span class="fee-u">' + baseSym() + '</span></div><span class="muted small">by ' + esc(op) + ' →</span>' +
      '<span>charge <b id="feeTryOut">' + fmt(tryFee) + ' ' + baseSym() + '</b></span><span class="muted small">· customer sends <b id="feeTryGross">' + fmt(num(tryAmt) + tryFee) + ' ' + baseSym() + '</b></span></div></div>';
}
const feeMsgs = (iss) => (iss.errors.length ? '<div class="alert bad mt">' + iss.errors.map(esc).join('<br>') + '</div>' : '') + (iss.warnings.length ? '<div class="alert mt small">' + iss.warnings.map(esc).join('<br>') + '</div>' : '') + (!iss.errors.length && !iss.warnings.length && iss.covers ? '<div class="tiny mt" style="color:var(--ok)">✓ Ranges are complete and do not overlap · covers ' + esc(iss.covers) + '</div>' : '');
/** Refresh the parts that depend on the numbers without redrawing the inputs (keeps the cursor where it is). */
function feeLive() {
  const op = K.ui.feeOp || FEE_OPS[0]; const tables = K.ui.feeDraft; const tiers = tables[op] || [];
  tiers.forEach((t, i) => { const c = $('[data-top="' + i + '"]'); if (c) c.textContent = t.max === '' || t.max == null ? '—' : fmt(KC.calcMomoFee(op, num(t.max), { momoFeeTables: tables })) + ' ' + baseSym(); });
  const m = $('#feeMsgs'); if (m) m.innerHTML = feeMsgs(feeIssues(tiers));
  const amt = num(K.ui.feeTry === undefined ? 50000 : K.ui.feeTry); const f = KC.calcMomoFee(op, amt, { momoFeeTables: tables });
  if ($('#feeTryOut')) { $('#feeTryOut').textContent = fmt(f) + ' ' + baseSym(); $('#feeTryGross').textContent = fmt(amt + f) + ' ' + baseSym(); }
}
const feeRedraw = () => { const e = $('#feeEd'); if (e) e.innerHTML = feeEditorInner(); };
['input', 'change'].forEach((evt) => document.addEventListener(evt, (e) => {
  const t = e.target;
  if (t.id === 'feeTry') { K.ui.feeTry = t.value; return feeLive(); }
  if (!t.dataset || !t.dataset.ft) return;
  const op = K.ui.feeOp || FEE_OPS[0]; const row = (K.ui.feeDraft[op] || [])[+t.dataset.fi]; if (!row) return;
  const k = t.dataset.ft;
  if (k === 'type') { row.type = t.value; if (row.type === 'pct') { delete row.fee; row.pct = row.pct ?? ''; row.taxPct = row.taxPct ?? ''; row.taxFixed = row.taxFixed ?? ''; } else { row.fee = row.fee ?? ''; delete row.pct; delete row.taxPct; delete row.taxFixed; } return feeRedraw(); }
  row[k] = t.value.trim() === '' ? '' : num(t.value); feeLive();
}));
A.feeOp = (el) => { K.ui.feeOp = el.dataset.v; feeRedraw(); };
A.feeAdd = () => {
  const op = K.ui.feeOp || FEE_OPS[0]; const tiers = K.ui.feeDraft[op] || (K.ui.feeDraft[op] = []);
  const last = tiers.slice().sort((a, b) => num(a.min) - num(b.min)).pop(); const from = last ? (last.max === '' || last.max == null ? '' : num(last.max) + 1) : 0;
  tiers.push({ min: from, max: '', type: 'fixed', fee: '' }); K.viewDirty = true; feeRedraw();
  const ins = $$('#feeEd [data-ft="fee"]'); if (ins.length) ins[ins.length - 1].focus();
};
A.feeDel = (el) => { const op = K.ui.feeOp || FEE_OPS[0]; (K.ui.feeDraft[op] || []).splice(+el.dataset.i, 1); K.viewDirty = true; feeRedraw(); };
A.feeReset = async () => {
  const op = K.ui.feeOp || FEE_OPS[0];
  if (!(await confirmBox('Replace the ' + op + ' ranges with the standard Cameroon grid? Your changes for ' + op + ' are lost (only after you press Save).', 'Reset', true))) return;
  K.ui.feeDraft[op] = feeCopy(KC.DEFAULT_MOMO_FEE_TABLES)[op] || []; K.viewDirty = true; feeRedraw();
};
/** The edited grid, cleaned and sorted, or { error } — used by the Settings Save button. */
function feeDraftForSave() {
  const out = {};
  for (const op of Object.keys(K.ui.feeDraft || {})) {
    const iss = feeIssues(K.ui.feeDraft[op]); if (iss.errors.length) return { error: op + ' charges — ' + iss.errors[0] };
    out[op] = K.ui.feeDraft[op].map((t) => t.type === 'pct'
      ? { min: num(t.min), max: t.max === '' || t.max == null ? null : num(t.max), type: 'pct', pct: num(t.pct), taxPct: num(t.taxPct), taxFixed: num(t.taxFixed) }
      : { min: num(t.min), max: t.max === '' || t.max == null ? null : num(t.max), type: 'fixed', fee: num(t.fee) }).sort((a, b) => a.min - b.min);
  }
  return { tables: out };
}

/* ---------- settings: stores (chips) and categories (list editor) ---------- */
// Working copies, refreshed each time Settings is drawn. Saved with the Settings "Save" button.
// Each category / subcategory remembers its original name so renames can move the items that use it.
function catDraftFrom(cats) { return Object.entries(cats || defaultCats()).map(([name, subs]) => ({ name, orig: name, subs: (subs || []).map((x) => ({ name: x, orig: x })) })); }
const catUse = (cat) => K.raw.products.filter((p) => !p.archived && (p.category || 'Other') === cat).length;
const subUse = (cat, sub) => K.raw.products.filter((p) => !p.archived && (p.category || 'Other') === cat && (p.subcategory || '') === sub).length;
const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/* stores: chips + "type and press Enter" */
function storeEditor() {
  return '<div class="tag-box" id="storeBox">' + K.ui.storeDraft.map((s, i) => '<span class="tag">' + esc(s) + '<button type="button" data-a="storeDel" data-i="' + i + '" aria-label="Remove ' + esc(s) + '">×</button></span>').join('') +
    '<input id="storeIn" placeholder="' + (K.ui.storeDraft.length ? 'Add another store…' : 'Type a store and press Enter') + '" aria-label="Add a store" autocomplete="off"></div>';
}
function storeAdd(raw) {
  const names = String(raw || '').split(',').map((x) => x.trim()).filter(Boolean); let added = 0;
  names.forEach((n) => { if (!K.ui.storeDraft.some((s) => sameName(s, n))) { K.ui.storeDraft.push(n.slice(0, 60)); added++; } });
  if (added) { setDirty(); const box = $('#storeBox'); box.outerHTML = storeEditor(); $('#storeIn').focus(); }
  return added;
}
A.storeDel = (el) => { K.ui.storeDraft.splice(+el.dataset.i, 1); setDirty(); $('#storeBox').outerHTML = storeEditor(); $('#storeIn').focus(); };
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'storeIn') {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const v = e.target.value; if (v.trim()) { if (!storeAdd(v)) { e.target.value = ''; toast('Already in the list'); } } }
    else if (e.key === 'Backspace' && !e.target.value && K.ui.storeDraft.length) { K.ui.storeDraft.pop(); setDirty(); $('#storeBox').outerHTML = storeEditor(); $('#storeIn').focus(); }
  }
});
document.addEventListener('focusout', (e) => { if (e.target.id === 'storeIn' && e.target.value.trim()) storeAdd(e.target.value); });
document.addEventListener('click', (e) => { if (e.target.id === 'storeBox') $('#storeIn').focus(); });

/* units of measure: name · size (1 cup = 250 g) */
const UOM_OF = ['g', 'kg', 'mL', 'litre', 'piece', 'metre'];
function uomEditor() { return '<div id="uomEd">' + uomEditorInner() + '</div>'; }
function uomEditorInner() {
  const d = K.ui.uomDraft || []; const names = d.map((u) => u.name).filter(Boolean);
  return '<div class="card tw mb"><table class="t nonum uom-t"><thead><tr><th>Unit</th><th>Size of one</th><th></th></tr></thead><tbody>' + d.map((u, i) => {
    const std = KC.isStdUnit(u.name);
    const ofs = [...new Set(UOM_OF.concat(names.filter((n) => KC.uomKey(n) !== KC.uomKey(u.name))))];
    return '<tr><td><input class="inp" data-uo="name" data-i="' + i + '" value="' + esc(u.name) + '" placeholder="e.g. cup" aria-label="Unit name" maxlength="24" translate="no"></td>' +
      '<td>' + (std ? '<span class="hint">Standard — always converts</span>' : '<div class="row gap6 nowrap"><span class="hint">1 ' + esc(u.name || 'unit') + ' =</span><input class="inp r" style="width:84px" data-uo="eq" data-i="' + i + '" value="' + esc(u.eq) + '" inputmode="decimal" placeholder="—" aria-label="Size"><select class="inp" style="width:auto" data-uo="of" data-i="' + i + '" aria-label="Measured in"><option value="">no fixed size</option>' + ofs.map((o) => '<option' + (KC.uomKey(o) === KC.uomKey(u.of) ? ' selected' : '') + ' translate="no">' + esc(o) + '</option>').join('') + '</select></div>') + '</td>' +
      '<td class="r"><button type="button" class="icon-btn" data-a="uomDel" data-i="' + i + '" aria-label="Remove ' + esc(u.name) + '">' + ic('x', 'sm') + '</button></td></tr>';
  }).join('') + '</tbody></table></div><div class="row wrap"><button type="button" class="btn sm" data-a="uomAdd">' + ic('plus', 'sm') + 'Add a unit</button><button type="button" class="btn sm ghost" data-a="uomReset">Put back the usual list</button></div>';
}
const uomRedraw = () => { const ed = $('#uomEd'); if (ed) ed.innerHTML = uomEditorInner(); };
A.uomAdd = () => { K.ui.uomDraft.push({ name: '', eq: '', of: '' }); setDirty(); uomRedraw(); const ins = $$('#uomEd [data-uo=name]'); if (ins.length) ins[ins.length - 1].focus(); };
A.uomDel = (el) => { K.ui.uomDraft.splice(+el.dataset.i, 1); setDirty(); uomRedraw(); };
A.uomReset = () => { K.ui.uomDraft = KC.DEFAULT_UNITS.map((u) => ({ name: u.name, eq: u.eq ?? '', of: u.of || '' })); setDirty(); uomRedraw(); };
document.addEventListener('input', (e) => { const f = e.target.dataset && e.target.dataset.uo; if (!f || !K.ui.uomDraft) return; const u = K.ui.uomDraft[+e.target.dataset.i]; if (!u) return; u[f] = e.target.value; setDirty(); });
document.addEventListener('change', (e) => { const f = e.target.dataset && e.target.dataset.uo; if (!f || !K.ui.uomDraft) return; const u = K.ui.uomDraft[+e.target.dataset.i]; if (!u) return; u[f] = e.target.value; if (f === 'name') uomRedraw(); });
function uomDraftForSave() {
  if (!$('#uomEd') || !K.ui.uomDraft) return {};
  const out = []; const seen = new Set();
  for (const u of K.ui.uomDraft) {
    const name = String(u.name || '').trim().slice(0, 24); if (!name) continue; const k = KC.uomKey(name);
    if (seen.has(k)) return { error: 'The unit "' + name + '" is in the list twice' }; seen.add(k);
    const eq = num(u.eq) > 0 ? num(u.eq) : null; const of = eq && u.of && KC.uomKey(u.of) !== k ? String(u.of) : '';
    out.push(Object.assign({ name }, eq && of && !KC.isStdUnit(name) ? { eq, of } : {}));
  }
  if (!out.length) return { error: 'Keep at least one unit' };
  const test = { units: out }; const loop = out.find((u) => u.eq && !KC.uomBase(u.name, test)); // 1 cup = 2 tins, 1 tin = 3 cups…
  if (loop) return { error: 'Give "' + loop.of + '" a size too, so "' + loop.name + '" can convert (or pick g, kg, litre…)' };
  return { units: out };
}

/* travel agencies: chips + "type and press Enter" */
function agEditor() {
  return '<div class="tag-box" id="agBox">' + (K.ui.agDraft || []).map((s, i) => '<span class="tag">' + esc(s) + '<button type="button" data-a="agDel" data-i="' + i + '" aria-label="Remove ' + esc(s) + '">×</button></span>').join('') +
    '<input id="agIn" placeholder="' + ((K.ui.agDraft || []).length ? 'Add another agency…' : 'e.g. General Express — press Enter') + '" aria-label="Add a travel agency" autocomplete="off"></div>';
}
function agAdd(raw) {
  K.ui.agDraft = K.ui.agDraft || [];
  const names = String(raw || '').split(',').map((x) => x.trim()).filter(Boolean); let added = 0;
  names.forEach((n) => { if (!K.ui.agDraft.some((x) => sameName(x, n)) && K.ui.agDraft.length < 30) { K.ui.agDraft.push(n.slice(0, 60)); added++; } });
  if (added) { setDirty(); $('#agBox').outerHTML = agEditor(); $('#agIn').focus(); }
  return added;
}
A.agDel = (el) => { K.ui.agDraft.splice(+el.dataset.i, 1); setDirty(); $('#agBox').outerHTML = agEditor(); $('#agIn').focus(); };
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'agIn') return;
  if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const v = e.target.value; if (v.trim() && !agAdd(v)) { e.target.value = ''; toast('Already in the list'); } }
  else if (e.key === 'Backspace' && !e.target.value && (K.ui.agDraft || []).length) { K.ui.agDraft.pop(); setDirty(); $('#agBox').outerHTML = agEditor(); $('#agIn').focus(); }
});
document.addEventListener('focusout', (e) => { if (e.target.id === 'agIn' && e.target.value.trim()) agAdd(e.target.value); });
document.addEventListener('click', (e) => { if (e.target.id === 'agBox') $('#agIn').focus(); });

/* categories */
function catEditor() { return '<div id="catEd">' + catEditorInner() + '</div>'; }
function catEditorInner() {
  const d = K.ui.catDraft; const q = (K.ui.catQ || '').trim().toLowerCase();
  const subTotal = d.reduce((a, c) => a + c.subs.length, 0);
  const list = d.map((c, i) => ({ c, i })).filter(({ c }) => !q || c.name.toLowerCase().includes(q) || c.subs.some((s) => s.name.toLowerCase().includes(q)));
  const row = ({ c, i }) => {
    const open = q ? true : !!K.ui.catOpen[c.orig || c.name]; const used = catUse(c.orig || c.name); const renaming = K.ui.catRen === i;
    const subs = c.subs.map((s, j) => { const u = subUse(c.orig || c.name, s.orig || s.name); const hit = q && s.name.toLowerCase().includes(q);
      return '<span class="tag' + (hit ? ' hit' : '') + '">' + esc(s.name) + (u ? '<em>' + u + '</em>' : '') + '<button type="button" data-a="subDel" data-i="' + i + '" data-j="' + j + '" aria-label="Remove ' + esc(s.name) + '">×</button></span>'; }).join('');
    return '<div class="cat-row' + (open ? ' open' : '') + '" data-ci="' + i + '">' +
      '<div class="cat-head">' +
        '<button type="button" class="cat-tog" data-a="catTog" data-i="' + i + '" aria-expanded="' + open + '" aria-label="Show subcategories of ' + esc(c.name) + '">' + ic(open ? 'down' : 'chev', 'sm') + '</button>' +
        (renaming ? '<input class="inp cat-ren" id="catRen" value="' + esc(c.name) + '" aria-label="New name" maxlength="60">' + '<button type="button" class="btn sm pri" data-a="catRenOk" data-i="' + i + '">Save name</button><button type="button" class="btn sm ghost" data-a="catRenNo">Cancel</button>'
          : '<button type="button" class="cat-name" data-a="catTog" data-i="' + i + '">' + esc(c.name) + (c.orig && c.orig !== c.name ? ' <span class="badge info">renamed</span>' : '') + (!c.orig ? ' <span class="badge ok">new</span>' : '') + '</button>' +
            '<span class="cat-meta">' + c.subs.length + ' subcategor' + (c.subs.length === 1 ? 'y' : 'ies') + ' · ' + (used ? used + ' item' + (used === 1 ? '' : 's') : 'no items yet') + '</span>' +
            '<span class="cat-acts"><button type="button" class="btn sm ghost" data-a="catRen" data-i="' + i + '" title="Rename" aria-label="Rename ' + esc(c.name) + '">' + ic('edit', 'sm') + '<span class="ren-t">Rename</span></button><button type="button" class="icon-btn" data-a="catDel" data-i="' + i + '" title="Delete category" aria-label="Delete ' + esc(c.name) + '">' + ic('trash', 'sm') + '</button></span>') +
      '</div>' +
      (open ? '<div class="cat-body"><div class="tag-box">' + subs + '<input data-subin="' + i + '" placeholder="Add a subcategory and press Enter" aria-label="Add a subcategory to ' + esc(c.name) + '" autocomplete="off"></div><div class="hint">Numbers show how many items use each subcategory.</div></div>' : '') + '</div>';
  };
  return '<div class="cat-tools"><div class="search grow">' + ic('search') + '<input class="inp" id="catQ" placeholder="Search categories and subcategories" value="' + esc(K.ui.catQ || '') + '" autocomplete="off"></div>' +
      '<button type="button" class="btn sm" data-a="catSort">Sort A–Z</button><button type="button" class="btn sm" data-a="catSuggest">' + ic('plus', 'sm') + 'Add suggested</button></div>' +
    '<div class="cat-sum hint">' + d.length + ' categories · ' + subTotal + ' subcategories' + (q ? ' · showing ' + list.length + ' matching' : '') + '</div>' +
    '<div class="cat-list">' + (list.length ? list.map(row).join('') : '<div class="empty small">No category or subcategory matches “' + esc(K.ui.catQ) + '”.</div>') + '</div>' +
    '<div class="cat-new"><input class="inp" id="catNew" placeholder="New category, e.g. Baby & Kids" maxlength="60" autocomplete="off" aria-label="New category name"><button type="button" class="btn" data-a="catAdd">' + ic('plus') + 'Add category</button></div>';
}
const catRedraw = (focusSel) => { const e = $('#catEd'); if (!e) return; e.innerHTML = catEditorInner(); if (focusSel) { const f = $(focusSel); if (f) { f.focus(); if (f.select && focusSel === '#catRen') f.select(); } } };
const catExists = (name, exceptIndex) => K.ui.catDraft.some((c, i) => i !== exceptIndex && sameName(c.name, name));
A.catTog = (el) => { const c = K.ui.catDraft[+el.dataset.i]; const k = c.orig || c.name; K.ui.catOpen[k] = !K.ui.catOpen[k]; catRedraw(K.ui.catOpen[k] ? '[data-subin="' + el.dataset.i + '"]' : null); };
A.catAdd = () => {
  const inp_ = $('#catNew'); const name = inp_.value.trim();
  if (!name) { inp_.focus(); return toast('Type the new category name', true); }
  if (catExists(name)) return toast('“' + name + '” already exists', true);
  K.ui.catDraft.push({ name, orig: '', subs: [] }); K.ui.catOpen[name] = true; K.ui.catQ = ''; setDirty();
  catRedraw('[data-subin="' + (K.ui.catDraft.length - 1) + '"]');
};
A.catRen = (el) => { K.ui.catRen = +el.dataset.i; catRedraw('#catRen'); };
A.catRenNo = () => { K.ui.catRen = null; catRedraw(); };
A.catRenOk = (el) => {
  const i = +el.dataset.i; const name = ($('#catRen').value || '').trim();
  if (!name) return toast('The name cannot be empty', true);
  if (catExists(name, i)) return toast('“' + name + '” already exists', true);
  const c = K.ui.catDraft[i]; const k = c.orig || c.name; c.name = name; K.ui.catRen = null; K.ui.catOpen[c.orig || name] = K.ui.catOpen[k]; setDirty(); catRedraw();
};
A.catDel = async (el) => {
  const i = +el.dataset.i; const c = K.ui.catDraft[i]; const used = c.orig ? catUse(c.orig) : 0;
  if (used) return toast(used + ' item' + (used === 1 ? ' uses' : 's use') + ' “' + c.name + '”. Move them to another category first, or rename it instead.', true);
  if (c.subs.length && !(await confirmBox('Delete “' + c.name + '” and its ' + c.subs.length + ' subcategories?', 'Delete', true))) return;
  K.ui.catDraft.splice(i, 1); setDirty(); catRedraw();
};
A.subDel = (el) => {
  const c = K.ui.catDraft[+el.dataset.i]; const s = c.subs[+el.dataset.j]; const used = c.orig && s.orig ? subUse(c.orig, s.orig) : 0;
  if (used) return toast(used + ' item' + (used === 1 ? ' uses' : 's use') + ' “' + s.name + '”. Change them first.', true);
  c.subs.splice(+el.dataset.j, 1); setDirty(); catRedraw('[data-subin="' + el.dataset.i + '"]');
};
A.catSort = () => { K.ui.catDraft.sort((a, b) => a.name.localeCompare(b.name)); K.ui.catDraft.forEach((c) => c.subs.sort((a, b) => a.name.localeCompare(b.name))); setDirty(); catRedraw(); toast('Sorted A–Z'); };
A.catSuggest = () => {
  let nc = 0, ns = 0;
  Object.entries(defaultCats()).forEach(([name, subs]) => {
    // a category you renamed from a suggested one counts as already there
    let c = K.ui.catDraft.find((x) => sameName(x.name, name) || (x.orig && sameName(x.orig, name)));
    if (!c) { c = { name, orig: '', subs: [] }; K.ui.catDraft.push(c); nc++; }
    subs.forEach((s) => { if (!c.subs.some((x) => sameName(x.name, s))) { c.subs.push({ name: s, orig: '' }); ns++; } });
  });
  if (!nc && !ns) return toast('You already have all the suggested categories');
  setDirty(); catRedraw(); toast('Added ' + nc + ' categor' + (nc === 1 ? 'y' : 'ies') + ' and ' + ns + ' subcategories — press Save to keep them');
};
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.subin !== undefined && (e.key === 'Enter' || e.key === ',')) {
    e.preventDefault(); const i = +t.dataset.subin; const c = K.ui.catDraft[i]; const names = t.value.split(',').map((x) => x.trim()).filter(Boolean);
    if (!names.length) return; let dup = '';
    names.forEach((n) => { if (c.subs.some((s) => sameName(s.name, n))) dup = n; else c.subs.push({ name: n.slice(0, 60), orig: '' }); });
    if (dup) toast('“' + dup + '” is already in ' + c.name);
    setDirty(); catRedraw('[data-subin="' + i + '"]');
  } else if (t.id === 'catNew' && e.key === 'Enter') { e.preventDefault(); A.catAdd(); }
  else if (t.id === 'catRen' && e.key === 'Enter') { e.preventDefault(); A.catRenOk({ dataset: { i: K.ui.catRen } }); }
  else if (t.id === 'catRen' && e.key === 'Escape') { e.preventDefault(); A.catRenNo(); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'catQ') { K.ui.catQ = e.target.value; const pos = e.target.selectionStart; catRedraw('#catQ'); const q = $('#catQ'); if (q) q.setSelectionRange(pos, pos); } });
/** For Save: the categories object, and the renames to apply to items. */
function catDraftForSave() {
  const d = K.ui.catDraft; const cats = {}; const moves = [];
  d.forEach((c) => {
    cats[c.name] = c.subs.map((s) => s.name);
    if (c.orig && c.orig !== c.name) moves.push({ from: c.orig, to: c.name });
    c.subs.forEach((s) => { if (s.orig && s.orig !== s.name) moves.push({ from: c.orig, sub: s.orig, to: c.name, toSub: s.name }); });
  });
  const items = K.raw.products.filter((p) => moves.some((m) => (p.category || 'Other') === m.from && (m.sub === undefined || (p.subcategory || '') === m.sub)));
  return { cats, moves, items };
}
