/* Aahsso Brocan — riders: the shop's Deliveries page, and the page a rider sees on their phone.
   Everything here goes through the server (src/riders.js): giving a delivery, each step, cash and pay need a connection. */

const ridersOn = () => !!K.info && K.info.edition === 'import' && K.info.mode === 'saas' && has('delivery');
const canGiveRide = () => ridersOn() && (can('sell') || can('payments') || can('handover'));
const riderMoney = () => can('handover') && can('salesAll'); // sees each rider's cash and pay
const riderGet = (id) => (K.raw.riders || []).find((r) => r.id === id) || null;
const ridersAt = (loc) => (K.raw.riders || []).filter((r) => r.active !== false && (r.locationId || 'main') === (loc || 'main')).sort((a, b) => String(a.name).localeCompare(String(b.name)));
const riderBal = (id) => KC.riderBalance(K.raw._full || K.raw, id);
const RIDE_ST = { to_send: ['To send', 'warn'], given: ['Given to a rider', 'info'], road: ['On the road', 'info'], sent: ['Sent', 'info'], failed: ['Not delivered', 'bad'], delivered: ['Delivered', 'ok'] };
const rideBadge = (s) => { const x = RIDE_ST[KC.rideState(s)]; return '<span class="badge ' + x[1] + '">' + x[0] + '</span>'; };
const momoToCheck = (s) => KC.tripsOf(s).filter((t) => num(t.momo) > 0 && !t.momoOk && (s.payments || []).some((p) => p.tripId === t.id));
/** one call to the server, then fresh sales and rider cash. Returns the answer, or null when refused (the reason is shown) */
async function rideCall(path, body) {
  try { const r = await K.store.req('POST', '/api/riders/' + path, body); if (!meRider()) ['sales', 'ridercash'].forEach((c) => K.store._refresh(c)); return r; }
  catch (e) { toast(e.message, true); return null; }
}

/* ================= DELIVERIES (the shop) ================= */
const DLV_F = [['open', 'All in progress'], ['to_send', 'To send'], ['given', 'Given to a rider'], ['road', 'On the road'], ['failed', 'Not delivered'], ['delivered', 'Delivered']];
const dlvDay = (s) => { const t = KC.lastTrip(s); return String((s.delivery && s.delivery.deliveredAt) || (t && t.endedAt) || s.createdAt || s.date || '').slice(0, 10); };
function dlvMatch(s, f) { const st = KC.rideState(s); return f === 'open' ? st !== 'delivered' : f === 'road' ? st === 'road' || st === 'sent' : st === f && (st !== 'delivered' || dlvDay(s) >= KC.addDays(todayStr(), -30)); }
VIEWS.deliveries = {
  render() {
    const all = visibleSales().filter((s) => KC.isDelivery(s) && s.status !== 'cancelled' && KC.OUR_DELIVERY.includes(s.delivery.mode));
    const tabs = [['list', 'Deliveries']].concat(riderMoney() ? [['riders', 'Riders'], ['cash', 'Cash & pay']] : []); const tab = tabs.some((t) => t[0] === K.ui.dlvTab) ? K.ui.dlvTab : 'list';
    let h = '<div class="row wrap between mb">' + (tabs.length > 1 ? '<div class="seg">' + tabs.map(([k, l]) => '<button data-a="dlvTab" data-v="' + k + '" class="' + (tab === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' : '<span></span>') + '</div>';
    if (riderMoney()) h += riderWaiting();
    if (tab === 'riders') return h + riderTable();
    if (tab === 'cash') return h + riderCashTable(K.raw.ridercash || []);
    const chk = can('payments') || can('handover') ? all.filter((s) => momoToCheck(s).length) : [];
    if (chk.length) h += '<section class="card pad mb"><h3 class="mb">Mobile money to check</h3><p class="tiny muted mb">The rider says the customer paid by mobile money. Look at the shop’s phone, then confirm.</p>' + chk.map((s) => momoToCheck(s).map((t) => { const p = (s.payments || []).find((x) => x.tripId === t.id && num(x.amount) === num(t.momo) && KC.isMobileMoney(x.method)) || {}; return '<div class="row between wrap cl"><div><b>' + F(t.momo) + '</b> <span class="small muted">' + esc([p.method, p.ref || p.phone, s.no, t.riderName].filter(Boolean).join(' · ')) + '</span></div><button class="btn sm" data-a="momoOk" data-id="' + s.id + '" data-t="' + t.id + '">' + ic('check', 'sm') + 'Money received</button></div>'; }).join('')).join('') + '</section>';
    const f = K.ui.dlvF || 'open'; const list = all.filter((s) => dlvMatch(s, f)).sort((a, b) => dlvDay(b).localeCompare(dlvDay(a)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    if (!(K.raw.riders || []).length && can('team')) h += '<div class="alert info mb">' + ic('truck', 'sm') + '<div><b>No rider yet.</b> <span>Add each rider in Settings → Team with the role Rider. They sign in on their phone and see only their own deliveries.</span> <a href="#team">Open Team</a></div></div>';
    return h + '<section class="card"><div class="pad row wrap ship-tools"><div class="chips">' + DLV_F.map(([k, l]) => '<button class="chip' + (f === k ? ' on' : '') + '" data-a="dlvF" data-v="' + k + '">' + tr(l) + ' <span class="chip-n">' + fmt(all.filter((s) => dlvMatch(s, k)).length) + '</span></button>').join('') + '</div></div>' + dlvTable(list) + (f === 'delivered' ? '<div class="hint pad">The last 30 days.</div>' : '') + '</section>';
  },
};
A.dlvTab = (el) => { K.ui.dlvTab = el.dataset.v; render(true); };
A.dlvF = (el) => { K.ui.dlvF = el.dataset.v; render(true); };
A.momoOk = async (el) => { if (await rideCall('trip', { saleId: el.dataset.id, tripId: el.dataset.t, action: 'momo_ok' })) toast('Checked'); };
function dlvTable(list) {
  const T = (s) => KC.lastTrip(s) || {}; const X = (s) => K.C.saleX[s.id] || {}; const at = (v) => (v ? esc(fmtDT(v)) : dtNil);
  return dataTable({
    id: 'dlvList', rows: list, noun: 'delivery', limit: 300, empty: '<div class="big">🛵</div>No deliveries here.',
    rowAttr: (s) => ' data-a="openSale" data-id="' + s.id + '"',
    cols: [
      { k: 'no', label: 'Receipt', core: true, v: (s) => s.no, html: (s) => '<b>' + esc(s.no) + '</b>' },
      { k: 'date', label: 'Sale date', v: (s) => saleDate(s), html: (s) => dtDate(saleDate(s)) },
      { k: 'name', label: 'Recipient', core: true, v: (s) => s.delivery.recipientName || s.customerName || '' },
      { k: 'phone', label: 'Recipient phone', core: true, v: (s) => s.delivery.recipientPhone || s.customerPhone || '', cls: 'mut' },
      { k: 'town', label: 'Town / area', core: true, v: (s) => s.delivery.destination || '' },
      { k: 'addr', label: 'Address', v: (s) => s.delivery.address || '', wrap: true },
      { k: 'st', label: 'Status', core: true, v: (s) => tr(RIDE_ST[KC.rideState(s)][0]), html: rideBadge },
      { k: 'rider', label: 'Rider', core: true, v: (s) => T(s).riderName || '', html: (s) => T(s).riderName ? esc(T(s).riderName) + (KC.rideState(s) === 'failed' && canGiveRide() ? ' <button class="btn sm" data-a="rideGive" data-id="' + s.id + '">' + ic('truck', 'sm') + 'Send again</button>' : '') : canGiveRide() && KC.canRide(s) ? '<button class="btn sm" data-a="rideGive" data-id="' + s.id + '">' + ic('truck', 'sm') + 'Choose a rider</button>' : dtNil },
      { k: 'collect', label: 'To collect', core: true, money: true, v: (s) => Math.max(0, num(X(s).balance)) || '', total: (r) => fmt(dtSum(r, (s) => Math.max(0, num(X(s).balance)))) },
      { k: 'fee', label: 'Delivery fee', money: true, v: (s) => num(s.delivery.fee) || '', total: (r) => fmt(dtSum(r, (s) => num(s.delivery.fee))) },
      { k: 'given', label: 'Given at', v: (s) => T(s).at || '', html: (s) => at(T(s).at) },
      { k: 'pick', label: 'Picked up at', core: true, v: (s) => T(s).pickedAt || '', html: (s) => at(T(s).pickedAt) },
      { k: 'end', label: 'Delivered at', core: true, v: (s) => s.delivery.deliveredAt || '', html: (s) => at(s.delivery.deliveredAt) },
      { k: 'why', label: 'Reason', core: K.ui.dlvF === 'failed', v: (s) => tr(T(s).reason || ''), wrap: true },
      { k: 'tries', label: 'Trips', num: true, v: (s) => KC.tripsOf(s).length || '' },
    ],
  });
}
/** handovers the riders asked for: the shop counts and confirms */
function riderWaiting() {
  return (K.raw.ridercash || []).filter((x) => x.status === 'pending').map((x) => '<div class="card pad2 mb till-in"><div class="row between wrap"><div><h2>' + esc(x.riderName) + ' · ' + F(x.declared) + '</h2><div class="small muted">Cash to hand over. Count it, then confirm.</div></div><button class="btn pri" data-a="riderTake" data-id="' + x.riderId + '" data-h="' + x.id + '">' + ic('check') + 'Count and confirm</button></div></div>').join('');
}
function riderTable() {
  const m = monthStr(); const rows = (K.raw.riders || []).filter((r) => atPlace(r.locationId)).map((r) => {
    const b = riderBal(r.id); let del = 0, fail = 0, earn = 0; K.raw.sales.forEach((s) => KC.tripsOf(s).forEach((t) => { if (t.riderId !== r.id || !t.result || String(t.endedAt).slice(0, 7) !== m) return; if (t.result === 'failed') fail++; else del++; earn += num(t.earn); }));
    return Object.assign({}, r, { b, del, fail, earn });
  }).filter((r) => r.active !== false || r.b.held > 0 || r.b.due > 0);
  return '<section class="card">' + dataTable({
    id: 'riderList', rows, noun: 'rider', empty: '<div class="big">🛵</div>No rider yet. Add them in Settings → Team with the role Rider.', rowAttr: (r) => ' data-a="riderOpen" data-id="' + r.id + '"',
    cols: [
      { k: 'name', label: 'Rider', core: true, v: (r) => r.name, html: (r) => '<b>' + esc(r.name) + '</b>' },
      { k: 'held', label: 'Cash with them', core: true, money: true, v: (r) => r.b.held || '', html: (r) => r.b.held ? '<b>' + fmt(r.b.held) + '</b>' : dtNil, total: (x) => fmt(dtSum(x, (r) => r.b.held)) },
      { k: 'shop', label: 'To hand over', core: true, money: true, v: (r) => r.b.toShop || '', total: (x) => fmt(dtSum(x, (r) => r.b.toShop)) },
      { k: 'owe', label: 'We owe them', core: true, money: true, v: (r) => r.b.toRider || '', total: (x) => fmt(dtSum(x, (r) => r.b.toRider)) },
      { k: 'open', label: 'In progress', core: true, num: true, v: (r) => r.b.open || '' },
      { k: 'earn', label: 'Earned this month', core: true, money: true, v: (r) => r.earn || '', total: (x) => fmt(dtSum(x, (r) => r.earn)) },
      { k: 'del', label: 'Delivered this month', core: true, num: true, v: (r) => r.del || '' },
      { k: 'fail', label: 'Not delivered this month', core: true, num: true, v: (r) => r.fail || '' },
      { k: 'pct', label: 'Share of the fee', num: true, v: (r) => num(r.pct), html: (r) => num(r.pct) + '%' },
      { k: 'lim', label: 'Cash limit', money: true, v: (r) => (r.limit === null || r.limit === undefined ? '' : num(r.limit)) },
    ],
  }) + '</section>';
}
const RC_ST = { pending: ['Waiting for the shop', 'warn'], confirmed: ['Confirmed', 'ok'], cancelled: ['Cancelled', ''] };
function riderCashTable(list, id) {
  return '<section class="card">' + dataTable({
    id: id || 'riderCash', rows: list.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))), noun: 'record', limit: 300, empty: 'No cash handed over yet.', rowClass: (x) => (x.status === 'cancelled' ? 'cx' : ''),
    cols: [
      { k: 'date', label: 'Date', core: true, v: (x) => x.date, html: (x) => dtDate(x.date) },
      { k: 'no', label: 'No.', v: (x) => x.no || '' },
      { k: 'who', label: 'Rider', core: !id, v: (x) => x.riderName || '' },
      { k: 'type', label: 'Type', core: true, v: (x) => tr(x.type === 'payout' ? 'Paid to the rider' : 'Cash handed over') },
      { k: 'cash', label: 'Amount', core: true, money: true, v: (x) => (x.status === 'pending' ? num(x.declared) : num(x.cash)) },
      { k: 'kept', label: 'Share kept', core: true, money: true, v: (x) => num(x.kept) || '' },
      { k: 'short', label: 'Missing', core: true, money: true, v: (x) => num(x.short) || '', html: (x) => num(x.short) ? '<span style="color:var(--bad);font-weight:600">' + fmt(x.short) + '</span>' : dtNil },
      { k: 'st', label: 'Status', core: true, v: (x) => tr((RC_ST[x.status] || [''])[0]), html: (x) => '<span class="badge ' + (RC_ST[x.status] || ['', ''])[1] + '">' + (RC_ST[x.status] || [''])[0] + '</span>' },
      { k: 'by', label: 'Confirmed by', v: (x) => x.confirmedBy || '', cls: 'mut' },
      { k: 'note', label: 'Note', v: (x) => x.note || '', wrap: true },
      { k: 'undo', label: 'Correct', core: true, v: () => '', html: (x) => x.status === 'cancelled' ? dtNil : '<button class="btn sm ghost" data-a="riderUndo" data-id="' + x.id + '">' + ic('undo', 'sm') + 'Cancel</button>' },
    ],
  }) + '</section>';
}
A.riderUndo = async (el) => {
  const x = (K.raw.ridercash || []).find((r) => r.id === el.dataset.id); if (!x) return;
  if (!(await confirmBox(x.type === 'payout' ? 'Cancel this payment? The shop will owe it to the rider again.' : 'Cancel this handover? The cash goes back on the rider’s name.', 'Yes, cancel it', true))) return;
  if (await rideCall('handover', { id: x.id, action: 'cancel' })) toast('Cancelled');
};
A.riderOpen = (el) => {
  const id = el.dataset.id; const sh = openSheet({ title: (riderGet(id) || {}).name || 'Rider', wide: true, body: '' });
  sh._refresh = () => {
    const r = riderGet(id); if (!r) return closeSheet(); const b = riderBal(id); const line = (l, v, cls) => '<div class="row between cl"><span>' + l + '</span><b class="money"' + (cls ? ' style="color:var(--' + cls + ')"' : '') + '>' + v + '</b></div>';
    const trips = []; (K.raw._full || K.raw).sales.forEach((s) => KC.tripsOf(s).forEach((t) => t.riderId === id && t.result && trips.push({ s, t }))); trips.sort((x, y) => String(y.t.endedAt).localeCompare(String(x.t.endedAt)));
    setSheetBody(sh, '<div class="card pad mb">' + line('Cash with them', F(b.held)) + line('Their pay not received yet', F(b.due)) + (b.keep ? line('Share they keep from the cash', F(b.keep)) : '') + line('To hand over to the shop', F(b.toShop), b.toShop ? 'bad' : '') + (b.toRider ? line('The shop owes them', F(b.toRider), 'warn') : '') + '</div>' +
      '<div class="row wrap mb">' + (b.held > 0 ? '<button class="btn pri" data-a="riderTake" data-id="' + id + '">' + ic('wallet') + 'Receive their cash</button>' : '') + (b.due > 0 && (b.toRider > 0 || r.pay === 'later') ? '<button class="btn" data-a="riderPayOut" data-id="' + id + '">' + ic('wallet') + 'Pay the rider</button>' : '') + (r.phone ? '' : '') + '</div>' +
      '<h3 class="mb">Trips</h3><section class="card mb2">' + dataTable({ id: 'riderTrips', rows: trips.map((x) => Object.assign({ id: x.t.id }, x)), noun: 'trip', limit: 100, empty: 'No trip finished yet.', rowAttr: (x) => ' data-a="openSale" data-id="' + x.s.id + '"', cols: [
        { k: 'end', label: 'Date', core: true, v: (x) => x.t.endedAt, html: (x) => esc(fmtDT(x.t.endedAt)) }, { k: 'no', label: 'Receipt', core: true, v: (x) => x.s.no }, { k: 'town', label: 'Town / area', core: true, v: (x) => x.s.delivery.destination || '' },
        { k: 'res', label: 'Status', core: true, v: (x) => tr(x.t.result === 'failed' ? 'Not delivered' : 'Delivered'), html: (x) => '<span class="badge ' + (x.t.result === 'failed' ? 'bad' : 'ok') + '">' + (x.t.result === 'failed' ? 'Not delivered' : 'Delivered') + '</span>' }, { k: 'why', label: 'Reason', v: (x) => tr(x.t.reason || ''), wrap: true },
        { k: 'fee', label: 'Fee counted', money: true, v: (x) => num(x.t.base) }, { k: 'pct', label: 'Share', num: true, v: (x) => num(x.t.pct), html: (x) => num(x.t.pct) + '%' }, { k: 'earn', label: 'Earned', core: true, money: true, v: (x) => num(x.t.earn), total: (r2) => fmt(dtSum(r2, (x) => num(x.t.earn))) }, { k: 'cash', label: 'Cash collected', core: true, money: true, v: (x) => num(x.t.cash) || '' }, { k: 'momo', label: 'Mobile money', money: true, v: (x) => num(x.t.momo) || '' }] }) + '</section>' +
      '<h3 class="mb">Cash & pay</h3>' + riderCashTable((K.raw._full || K.raw).ridercash.filter((x) => x.riderId === id), 'riderCash1'));
  };
  sh._refresh();
};
A.riderTake = (el) => {
  const id = el.dataset.id; const r = riderGet(id); const b = riderBal(id); const all = (K.raw._full || K.raw).ridercash; const h = all.find((x) => (el.dataset.h ? x.id === el.dataset.h : x.riderId === id) && x.status === 'pending');
  const kept = h ? Math.min(b.keep, h.keep) : b.keep; const owed = Math.min(b.held, h ? h.held : b.held) - kept;
  const tills = accChoices('').filter((a) => a.kind === 'cash' && !a.rider && !isFx(a.currency) && (KC.accLoc(a) || 'main') === (r.locationId || 'main'));
  const sh = openSheet({ title: 'Receive cash · ' + r.name, body: '<div class="col"><div class="card pad"><div class="row between"><span>Cash collected</span><b class="money">' + F(owed + kept) + '</b></div>' + (kept ? '<div class="row between"><span>Share they keep from the cash</span><b class="money">− ' + F(kept) + '</b></div>' : '') + '<div class="row between b"><span>You should receive</span><span class="money">' + F(owed) + '</span></div>' + (h ? '<div class="row between small muted"><span>The rider says</span><span class="money">' + F(h.declared) + '</span></div>' : '') + '</div>' +
    field('Cash you counted (' + baseSym() + ')', inp('rCash', '', 'inputmode="numeric" autocomplete="off"')) + '<div class="row between b"><span>Difference</span><span id="rDiff">—</span></div>' + (tills.length > 1 ? field('Put it in', sel('rAcc', tills.map((a) => [a.id, a.name]), (accFor('Cash', null, todayStr(), r.locationId || 'main') || {}).id)) : '') + field('Note (optional)', inp('rNote', '')) + '<p class="hint" style="margin:0">Anything missing stays on the rider’s name until they bring it or it is taken from their next share.</p></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="rSave">' + ic('check') + 'Confirm cash received</button>' });
  const calc = () => { const v = $('[name=rCash]', sh).value; const d = num(v) - owed; const o = $('#rDiff', sh); o.textContent = v === '' ? '—' : Math.abs(d) < 1 ? 'None' : d < 0 ? tr('Missing') + ' ' + F(-d) : tr('Too much') + ' ' + F(d); o.style.color = v === '' || Math.abs(d) < 1 ? '' : 'var(--bad)'; return d; }; sh.addEventListener('input', calc);
  $('#rSave', sh).onclick = async () => {
    const v = formVals(sh); if (String(v.rCash).trim() === '') return toast('Type the amount counted', true); const d = calc();
    if (d < -0.5 && !(await confirmBox(F(-d) + ' is missing. It stays on the rider’s name. Confirm?', 'Confirm'))) return;
    if (await rideCall('handover', { id: h ? h.id : undefined, riderId: id, action: 'confirm', cash: Math.round(num(v.rCash)), accountId: v.rAcc || '', note: v.rNote })) { closeSheet(); toast('Cash received'); }
  };
};
A.riderPayOut = (el) => {
  const id = el.dataset.id; const r = riderGet(id); const b = riderBal(id); const later = r.pay === 'later'; const loc = r.locationId || 'main'; const off = Math.max(0, Math.min(b.held, b.due));
  const accs = accChoices('').filter((a) => !a.rider && !isFx(a.currency) && (!KC.accLoc(a) || KC.accLoc(a) === loc)); const owe = later ? b.due : b.toRider;
  const sh = openSheet({ title: 'Pay the rider · ' + r.name, body: '<div class="col"><div class="card pad"><div class="row between b"><span>The shop owes them</span><span class="money">' + F(owe) + '</span></div></div>' + (later && off ? '<label class="toggle"><input type="checkbox" name="pOff">' + tr('Take off the cash still with them') + ': ' + F(off) + '</label>' : '') +
    field('Amount paid (' + baseSym() + ')', inp('pAmt', owe, 'inputmode="numeric"')) + field('Paid from', sel('pAcc', accs.map((a) => [a.id, a.name]), (accFor('Cash', null, todayStr(), loc) || {}).id)) + field('Note (optional)', inp('pNote', '')) + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="pSave">' + ic('check') + 'Record the payment</button>' });
  const o = $('[name=pOff]', sh); if (o) o.onchange = () => { $('[name=pAmt]', sh).value = owe - (o.checked ? off : 0); };
  $('#pSave', sh).onclick = async () => { const v = formVals(sh); if (await rideCall('pay', { riderId: id, cash: Math.round(num(v.pAmt)), accountId: v.pAcc, offset: !!v.pOff, note: v.pNote })) { closeSheet(); toast('Payment recorded'); } };
};

/* ---------- on a sale: choose the rider, follow the trip ---------- */
A.rideGive = (el) => {
  const s = byId('sales', el.dataset.id); const cur = KC.openTrip(s); const list = ridersAt(s.locationId); const left = Math.max(0, num((K.C.saleX[s.id] || {}).balance)); const fee = KC.deliveryFeeDue(s);
  if (!list.length) return toast(can('team') ? 'Add a rider first: Settings → Team, role Rider' : 'No rider works at this branch yet', true);
  const lab = (r) => { if (!riderMoney()) return r.name; const b = riderBal(r.id); return r.name + (b.open ? ' · ' + b.open + ' ' + tr('in progress') : '') + (b.held > 0 ? ' · ' + tr('holds') + ' ' + F(b.held) : ''); };
  const sh = openSheet({ title: 'Choose a rider · ' + s.no, body: '<div class="col">' + field('Rider', sel('rdId', [['', tr('Choose…')]].concat(list.map((r) => [r.id, lab(r)])), cur ? cur.riderId : list.length === 1 ? list[0].id : '')) +
    '<div class="card pad"><div class="row between"><span>Recipient</span><b>' + esc(s.delivery.recipientName || s.customerName || '') + '</b></div><div class="row between"><span>Town / area</span><b>' + esc(s.delivery.destination || '') + '</b></div><div class="row between"><span>To collect from the customer</span><b class="money">' + F(left) + '</b></div></div>' +
    field('Fee the rider’s share is counted on (' + baseSym() + ')', inp('rdBase', cur ? cur.base : fee, 'inputmode="numeric"')) + (fee ? '' : '<p class="hint" style="margin:0">No delivery fee on this bill: type what the trip is worth, or the rider earns nothing.</p>') + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="rdSave">' + ic('truck') + 'Give to the rider</button>' });
  $('#rdSave', sh).onclick = async () => { const v = formVals(sh); if (!v.rdId) return toast('Choose a rider', true); if (await rideCall('assign', { saleId: s.id, riderId: v.rdId, base: Math.round(num(v.rdBase)) })) { closeSheet(); toast('Given to the rider'); } };
};
A.rideBack = async (el) => { if (await confirmBox('Take this order back from the rider?', 'Take the order back') && await rideCall('assign', { saleId: el.dataset.id, riderId: null })) toast('Taken back'); };
/** the buttons of a sale that is with a rider (or could be), '' when the usual delivery buttons apply */
function rideButtons(s) {
  if (!ridersOn() || !KC.canRide(s)) return ''; const t = KC.openTrip(s); const d = ' data-id="' + s.id + '"'; const money_ = can('payments') || can('handover');
  if (!t) return canGiveRide() ? '<button class="btn" data-a="rideGive"' + d + '>' + ic('truck') + 'Give to a rider</button>' : '';
  const tt = d + ' data-t="' + t.id + '"';
  return t.pickedAt ? (money_ ? '<button class="btn" data-a="rideDone"' + tt + '>' + ic('check') + 'Delivered</button><button class="btn" data-a="rideFail"' + tt + '>' + ic('x') + 'Not delivered</button>' : '')
    : (money_ ? '<button class="btn" data-a="ridePick"' + tt + '>' + ic('ship') + 'Picked up</button>' : '') + (canGiveRide() ? '<button class="btn" data-a="rideGive"' + d + '>' + ic('users') + 'Change the rider</button><button class="btn" data-a="rideBack"' + d + '>' + ic('undo') + 'Take the order back</button>' : '');
}
/** the trips of a sale, in its Delivery card */
function rideHistory(s) {
  const ts = KC.tripsOf(s); if (!ts.length) return ''; const row = (l, v) => v ? '<div class="row between small cl"><span class="muted">' + l + '</span><span class="b" style="text-align:right">' + v + '</span></div>' : '';
  return ts.map((t) => '<div class="rd-trip">' + row('Rider', esc(t.riderName)) + row('Given at', esc(fmtDT(t.at))) + row('Picked up at', t.pickedAt ? esc(fmtDT(t.pickedAt)) : '') + row(t.result === 'failed' ? 'Not delivered at' : 'Delivered at', t.endedAt ? esc(fmtDT(t.endedAt)) : '') + row('Reason', t.reason ? '<span>' + esc(tr(t.reason)) + '</span>' + (t.note ? ' · ' + esc(t.note) : '') : '') + row('Cash collected', num(t.cash) ? F(t.cash) : '') + row('Mobile money', num(t.momo) ? F(t.momo) : '') + row('Rider’s share', t.result && riderMoney() ? F(t.earn) : '') + row('Recorded by', esc(t.doneBy || '')) + '</div>').join('');
}

/* ================= THE RIDER'S PAGE ================= */
/** load (or reload) the rider's own deliveries */
async function loadRide() {
  if (!meRider() || !K.store || !K.store.req) return;
  try { K._ride = await K.store.req('GET', '/api/rider/me'); K._rideErr = ''; } catch (e) { K._rideErr = e.message; }
  if (K.route === 'ride' && !clockLocked()) render();
}
const rideSoon = (() => { let t; return () => { clearTimeout(t); t = setTimeout(loadRide, 250); }; })();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && K.info && meRider()) rideSoon(); });
const waNum = (p) => { const d = String(p || '').replace(/[^\d]/g, ''); return d.length === 9 && d[0] === '6' ? '237' + d : d; };
VIEWS.ride = {
  render() {
    if (!K._ride && !K._rideErr) return LOADER; const r = K._ride; const e = K._rideErr ? '<div class="alert warn mb">' + ic('alert', 'sm') + '<div><span>' + esc(tr(K._rideErr)) + '</span> <a href="#" data-a="rideReload">Try again</a></div></div>' : ''; if (!r) return e;
    const b = r.balance; const t = todayStr(); const day = r.done.filter((x) => todayStr(new Date(x.endedAt)) === t); const wk = KC.addDays(t, -6); const week = r.done.filter((x) => todayStr(new Date(x.endedAt)) >= wk); const sum = (l) => l.reduce((a, x) => a + num(x.earn), 0);
    const line = (l, v, big) => '<div class="row between' + (big ? ' rd-big' : '') + '"><span>' + l + '</span><b class="money">' + v + '</b></div>';
    return e + '<section class="card pad2 mb rd-cash"><h2 class="mb">Cash with you</h2>' + line('Cash collected', F(b.held)) + (b.keep ? line('Your share, you keep it', '− ' + F(b.keep)) : '') + line('To hand over to the shop', F(b.toShop), true) + (b.toRider ? line('The shop owes you', F(b.toRider)) : '') +
        (r.pending ? '<div class="alert info mt"><span>Waiting for the shop to confirm</span> <b>' + F(r.pending.declared) + '</b> <a href="#" data-a="rideUnhand" data-id="' + r.pending.id + '">Cancel</a></div>' : b.held > 0 ? '<button class="btn pri block mt" data-a="rideHand">' + ic('wallet') + 'Hand over the cash</button>' : '') + '</section>' +
      '<h2 class="mb">To deliver <span class="chip-n">' + r.open.length + '</span></h2>' + (r.open.length ? r.open.map(rideCard).join('') : '<div class="card empty mb"><div class="big">🛵</div>No delivery for you right now.</div>') +
      '<div class="kpis mb2 mt">' + kpi('Earned today', F(sum(day)), '', true) + kpi('Earned in 7 days', F(sum(week))) + '</div>' +
      '<h2 class="mb">Finished</h2><div class="card list">' + (r.done.length ? r.done.slice(0, 40).map((x) => '<div class="li" style="cursor:default"><div class="grow" style="min-width:0"><div class="t ellipsis">' + esc(x.name) + '</div><div class="tiny muted">' + esc([x.no, x.town, fmtDT(x.endedAt)].filter(Boolean).join(' · ')) + '</div>' + (x.reason ? '<div class="tiny">' + esc(tr(x.reason)) + '</div>' : '') + '</div><div class="right"><b class="money">+ ' + F(x.earn) + '</b><div><span class="badge ' + (x.result === 'failed' ? 'bad' : 'ok') + '">' + (x.result === 'failed' ? 'Not delivered' : 'Delivered') + '</span></div></div></div>').join('') : '<div class="empty">Nothing finished yet.</div>') + '</div>' +
      (r.cash.length ? '<h2 class="mb mt2">Cash & pay</h2><div class="card list">' + r.cash.map((x) => '<div class="li" style="cursor:default"><div class="grow"><div class="t">' + (x.type === 'payout' ? 'Paid to you' : 'Cash handed over') + '</div><div class="tiny muted">' + esc(fmtDate(x.date)) + (x.by ? ' · ' + esc(x.by) : '') + '</div></div><div class="right"><b class="money">' + F(x.status === 'pending' ? x.declared : x.cash) + '</b>' + (num(x.short) ? '<div class="tiny" style="color:var(--bad)">' + tr('Missing') + ' ' + F(x.short) + '</div>' : x.status === 'pending' ? '<div class="tiny muted">Waiting for the shop</div>' : '') + '</div></div>').join('') + '</div>' : '');
  },
  after() { if (!K._rideAsked) { K._rideAsked = true; ['sales', 'ridercash', 'riders'].forEach((c) => K.store.on && K.store.on(c, rideSoon)); loadRide(); } },
};
function rideCard(x) {
  const d = ' data-id="' + esc(x.saleId) + '" data-t="' + esc(x.tripId) + '"'; const tel = String(x.phone || '').replace(/[^\d+]/g, '');
  return '<section class="card pad2 mb rd-card"><div class="row between"><h2 translate="no">' + esc(x.name) + '</h2><span class="tiny muted">' + esc(x.no) + '</span></div>' +
    '<div class="rd-to">' + esc([x.agency, x.town, x.address].filter(Boolean).join(' · ')) + '</div>' + (x.notes ? '<div class="small muted">' + esc(x.notes) + '</div>' : '') +
    (tel ? '<div class="row gap6 mt"><a class="btn grow" href="tel:' + esc(tel) + '">' + ic('phone') + esc(x.phone) + '</a><a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + esc(waNum(tel)) + '" aria-label="WhatsApp">' + ic('wa') + '</a></div>' : '') +
    '<div class="rd-amt' + (x.collect ? '' : ' paid') + '">' + (x.collect ? '<span>Collect from the customer</span><b class="money">' + F(x.collect) + '</b>' : '<span>Already paid, nothing to collect</span>') + '</div>' +
    '<div class="row between small mb"><span class="muted">Your share</span><b class="money">' + F(x.earn) + '</b></div>' +
    (x.pickedAt ? '<div class="col gap6"><button class="btn pri lg block" data-a="rideDone"' + d + '>' + ic('check') + 'Delivered</button><button class="btn block" data-a="rideFail"' + d + '>' + ic('x') + 'Not delivered</button></div>' : '<button class="btn pri lg block" data-a="ridePick"' + d + '>' + ic('ship') + 'Picked up</button>') + '</section>';
}
const rideOf = (el) => (meRider() ? (K._ride || { open: [] }).open.find((x) => x.tripId === el.dataset.t) : (() => { const s = byId('sales', el.dataset.id); return { saleId: s.id, tripId: el.dataset.t, name: s.delivery.recipientName || s.customerName || '', collect: Math.max(0, num((K.C.saleX[s.id] || {}).balance)) }; })());
const rideAct = async (x, o, msg) => { const r = await rideCall('trip', Object.assign({ saleId: x.saleId, tripId: x.tripId }, o)); if (meRider()) await loadRide(); if (r) toast(msg); return r; };
A.rideReload = () => loadRide();
A.ridePick = (el) => { const x = rideOf(el); return x && rideAct(x, { action: 'pick' }, 'Picked up'); };
A.rideFail = (el) => {
  const x = rideOf(el); if (!x) return; const sh = openSheet({ title: 'Not delivered', body: '<div class="col"><div class="rd-why">' + KC.RIDER_FAILS.map((w) => '<label class="rd-opt"><input type="radio" name="why" value="' + esc(w) + '"><span>' + esc(w) + '</span></label>').join('') + '</div>' + field('Note (optional)', inp('fNote', '')) + '<p class="hint" style="margin:0">Bring the goods back to the shop. You still earn half of your share.</p></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn danger grow" id="fSave">Confirm: not delivered</button>' });
  $('#fSave', sh).onclick = async () => { const w = $('input[name=why]:checked', sh); if (!w) return toast('Choose why it was not delivered', true); if (await rideAct(x, { action: 'fail', reason: w.value, note: $('[name=fNote]', sh).value }, 'Recorded')) { closeSheet(); render(true); } };
};
A.rideDone = async (el) => {
  const x = rideOf(el); if (!x) return;
  if (!x.collect) { if (await confirmBox('Delivered to ' + x.name + '?', 'Yes, delivered')) await rideAct(x, { action: 'deliver', cash: 0, momo: 0 }, 'Delivered'); return; }
  let how = 'cash';
  const sh = openSheet({ title: 'Delivered', body: '<div class="col"><div class="rd-amt"><span>The customer pays</span><b class="money">' + F(x.collect) + '</b></div><div class="seg rd-how">' + [['cash', 'Cash'], ['momo', 'Mobile money'], ['both', 'Both']].map(([k, l]) => '<button type="button" data-how="' + k + '" class="' + (k === 'cash' ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
    '<div id="dBoth" class="hide">' + field('Cash part (' + baseSym() + ')', inp('dCash', '', 'inputmode="numeric"')) + '<div class="row between small mt"><span class="muted">By mobile money</span><b class="money" id="dRest">—</b></div></div>' +
    '<div id="dMomo" class="col hide">' + field('Mobile money', sel('dMeth', ['MTN MoMo', 'Orange Money'], 'MTN MoMo')) + field('Transaction ID or the customer’s number', inp('dRef', '', 'autocomplete="off"')) + '<p class="hint" style="margin:0">Only money sent to the shop’s number. The shop checks it.</p></div>' +
    '<p class="hint" id="dHint" style="margin:0">Count the cash before you tap. It is on your name until you hand it over.</p></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="dSave">' + ic('check') + 'Money received, delivered</button>' });
  const cash = () => (how === 'cash' ? x.collect : how === 'momo' ? 0 : Math.round(num($('[name=dCash]', sh).value)));
  const draw = () => { $$('[data-how]', sh).forEach((b) => b.classList.toggle('on', b.dataset.how === how)); $('#dBoth', sh).classList.toggle('hide', how !== 'both'); $('#dMomo', sh).classList.toggle('hide', how === 'cash'); $('#dHint', sh).classList.toggle('hide', how === 'momo'); $('#dRest', sh).textContent = F(Math.max(0, x.collect - cash())); };
  $$('[data-how]', sh).forEach((b) => (b.onclick = () => { how = b.dataset.how; draw(); })); sh.addEventListener('input', draw);
  $('#dSave', sh).onclick = async () => {
    const c = cash(); if (how === 'both' && !(c > 0 && c < x.collect)) return toast('Type the cash part', true); const ref = String($('[name=dRef]', sh).value || '').trim(); if (how !== 'cash' && !ref) return toast('Type the transaction ID or the customer’s number', true);
    const phone = /^\+?[\d\s]{8,15}$/.test(ref) && waNum(ref).length === 12; // a phone number, not a transaction ID
    if (await rideAct(x, { action: 'deliver', cash: c, momo: x.collect - c, method: $('[name=dMeth]', sh).value, ref: phone ? '' : ref, phone: phone ? ref : '' }, 'Delivered')) { closeSheet(); render(true); }
  };
};
A.rideHand = () => {
  const b = K._ride.balance; const sh = openSheet({ title: 'Hand over the cash', body: '<div class="col"><div class="rd-amt"><span>To hand over to the shop</span><b class="money">' + F(b.toShop) + '</b></div>' + (b.keep ? '<div class="row between small"><span class="muted">Your share, you keep it</span><b class="money">' + F(b.keep) + '</b></div>' : '') + field('Cash you are giving (' + baseSym() + ')', inp('hCash', b.toShop, 'inputmode="numeric"')) + field('Note (optional)', inp('hNote', '')) + '<p class="hint" style="margin:0">Give the cash to the shop. They count it and confirm. Until then it stays on your name.</p></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="hSave">Send to the shop</button>' });
  $('#hSave', sh).onclick = async () => { const v = formVals(sh); if (await rideCall('handover', { cash: Math.round(num(v.hCash)), note: v.hNote })) { closeSheet(); await loadRide(); render(true); toast('Sent. Give the cash to the shop now.'); } };
};
A.rideUnhand = async (el) => { if (await rideCall('handover', { id: el.dataset.id, action: 'cancel' })) { await loadRide(); toast('Cancelled'); } };
