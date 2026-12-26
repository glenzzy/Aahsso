/* Aahsso Bar & Resto — tables, QR orders, waiters, kitchen & bar screens, menu, bills, reservations.
 * Records (all through the normal data API, so they sync, work offline and show in the activity log):
 *   menu         {name, category, price, station, kind: plain|stock|portion|recipe, uses:[{productId, qty}], desc, photo, soldOut, active}
 *   areas        {name, waiterIds:[userId]}            tables {label, seats, areaId, token, waiterId, call:{kind, at}}
 *   tabs         {tableId, tableLabel, status: open|paid|merged|void, customerName, waiterId, openedAt, billAskedAt, saleIds, deposit}
 *   rorders      {no, tabId, tableId, tableLabel, source: qr|staff|counter, customerName, waiterIds, waiterId, status: new|accepted|ready|served|rejected, lines, st:{kitchen,bar}}
 *   reservations {name, phone, date, time, people, areaId, tableId, deposit, depositMethod, status, note}
 * Paying a tab writes a normal sale (menu lines take their ingredients from stock), so stock, reports, cash and receipts all keep working. */

const isResto = () => !!K.info && K.info.edition === 'resto';
const venue = () => S().venueType || 'both';
const stations = () => KC.venueStations(venue());
const STATION = { kitchen: 'Kitchen', bar: 'Bar' };
const rMenu = () => (K.raw.menu || []).filter((m) => m.name);
const rAreas = () => (K.raw.areas || []).slice().sort((a, b) => num(a.sort) - num(b.sort) || String(a.name).localeCompare(b.name));
const rTables = () => (K.raw.tables || []).filter((t) => !t.archived).sort((a, b) => String(a.label || '').localeCompare(String(b.label || ''), undefined, { numeric: true }));
const openTab = (tableId) => (K.raw.tabs || []).find((t) => t.tableId === tableId && t.status === 'open');
/** served, not paid yet: the order was served (its stock is out) and its bill is still open with money due */
const tabById = (id) => (K.raw.tabs || []).find((t) => t.id === id);
function orderPay(o) {
  const tab = tabById(o.tabId); if (o.paid || (tab && tab.status === 'paid')) return 'paid';
  if (o.status === 'served' && tab && tab.status === 'open' && tabDue(tab) > 0.5) return 'unpaid';
  return '';
}
const unpaidOrders = () => (K.raw.rorders || []).filter((o) => orderPay(o) === 'unpaid');
/** open bills with something served and not paid: [{tab, due, orders}] */
function unpaidBills() {
  const m = new Map(); unpaidOrders().forEach((o) => { const tab = tabById(o.tabId); const x = m.get(tab.id) || { tab, due: tabDue(tab), orders: [] }; x.orders.push(o); m.set(tab.id, x); });
  return [...m.values()].sort((a, b) => String(a.tab.openedAt).localeCompare(String(b.tab.openedAt)));
}
const tabOrders = (tab) => (K.raw.rorders || []).filter((o) => o.tabId === tab.id).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
const menuById = (id) => (K.raw.menu || []).find((m) => m.id === id);
const areaName = (id) => (rAreas().find((a) => a.id === id) || {}).name || '';
const people = () => (typeof teamPeople === 'function' ? teamPeople() : []);
const personName = (id) => (people().find((p) => p.id === id) || {}).name || '';
const mins = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso || Date.now()).getTime()) / 60000));
const rAgo = (iso) => { const m = mins(iso); return m < 1 ? 'now' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
const lateMins = () => num(S().lateMins) || 15;
const priceNow = (m) => KC.menuPrice(m, S(), new Date(), has('happyHour'));
const hexId = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
const tokenId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join('');
const tableLink = (t) => location.origin + '/t/' + S().menuKey + '/' + t.token;
const menuLink = () => location.origin + '/m/' + (S().menuSlug || S().menuKey);
const menuLinkShort = () => location.host + '/m/' + (S().menuSlug || S().menuKey);
/** a ticket is for me: assigned to me, to my area, or to nobody yet */
const forMe = (o) => o.waiterId === K.me.id || (!o.waiterId && (!(o.waiterIds || []).length || (o.waiterIds || []).includes(K.me.id)));
const isWaiterOnly = () => can('serve') && !can('tables') && !can('salesAll');

/* ---------- the QR menu needs a key; a venue switched in by the admin may not have one yet ---------- */
let _slugAsked = false;
/* settings are saved whole: never before the venue's own settings have arrived from the server,
   or the defaults ("My Business", no menu key) would overwrite them */
const settingsLoaded = () => K.sync === 'ok' && !!K.raw.settings && K.raw.settings.id === 'main';
async function ensureMenuKey() {
  if (!can('settings') || !settingsLoaded() || planGate()) return S().menuKey;
  if (!S().menuKey) await saveSettings({ menuKey: hexId(6) });
  if (!S().menuSlug && !_slugAsked) { // venues made before menu addresses: one from the business name
    _slugAsked = true;
    try { const r = await K.store.req('GET', '/api/menu-address?slug=' + encodeURIComponent(S().businessName || 'menu')); const slug = r.available ? r.slug : r.suggestion; if (slug) await saveSettings({ menuSlug: slug }); } catch (e) { _slugAsked = false; }
  }
  return S().menuKey;
}

/* ================= live alerts: a new order, a call, a bill request ================= */
const _seen = { ro: null, kds: null, calls: null };
let _actx = null;
function ding(msg) {
  try { navigator.vibrate && navigator.vibrate([180, 90, 180]); } catch (e) { }
  try { _actx = _actx || new (window.AudioContext || window.webkitAudioContext)(); const o = _actx.createOscillator(); const g = _actx.createGain(); o.connect(g); g.connect(_actx.destination); o.frequency.value = 880; g.gain.setValueAtTime(0.15, _actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, _actx.currentTime + 0.5); o.start(); o.stop(_actx.currentTime + 0.5); } catch (e) { }
  if (msg) toast(msg);
}
/** the staff device must be tapped once before the browser lets it ring: say so with a button that turns it on */
const bellWanted = () => isResto() && !!K.member && (can('serve') || can('bills')) && K.sync === 'ok';
function bellPrompt() {
  const el = document.getElementById('bellOn');
  if (!window.Bell || Bell.on() || !bellWanted()) { if (el) el.remove(); return; }
  if (el) return;
  const b = document.createElement('button'); b.id = 'bellOn'; b.type = 'button';
  b.innerHTML = '🔔 <span>Tap to turn on the table bell</span>';
  b.setAttribute('aria-label', 'Turn on the table bell: customers calling the waiter or asking for the bill ring here');
  const go = (e) => { e.preventDefault(); if (!b.isConnected && e.type === 'click') return; Bell.ring(0); b.remove(); toast('Table bell on — this device rings when a customer calls'); };
  b.addEventListener('pointerdown', go); b.addEventListener('click', go); // on press: the sound wakes on the same touch
  document.body.appendChild(b);
}
if (window.Bell) Bell.onchange = () => setTimeout(bellPrompt, 0); // after the press has been handled
/** a customer rang from the menu: the table bell, for as long as they held it (bell.js) */
function bell(ms, msg) {
  if (!window.Bell) return ding(msg);
  bellPrompt(); // the sound could not play yet: the button stays up until someone taps
  try { navigator.vibrate && navigator.vibrate(ms > 600 ? [Math.min(ms, 3000)] : [180, 90, 180]); } catch (e) { }
  Bell.ring(ms); if (msg) toast(msg);
}
/** called by the data layer before a collection is replaced (boot.js) */
function restoWatch(col, docs) {
  if (!isResto() || !K.member) return;
  if (col === 'rorders') {
    const nw = docs.filter((o) => o.status === 'new'); const acc = docs.filter((o) => o.status === 'accepted');
    if (_seen.ro && (can('serve') || can('bills'))) { const f = nw.filter((o) => !_seen.ro.has(o.id) && (forMe(o) || can('tables') || o.away)); if (f.length) ding('New order · ' + (f[0].tableLabel || 'Counter') + (f[0].customerName ? ' · ' + f[0].customerName : '')); }
    if (_seen.kds && can('kds') && !can('serve')) { const at = K.route === 'barscreen' ? 'bar' : K.route === 'kds' ? 'kitchen' : ''; const f = acc.filter((o) => !_seen.kds.has(o.id) && (!at || (o.lines || []).some((l) => (l.station || 'kitchen') === at))); if (f.length) ding((at === 'bar' ? 'New drinks · ' : at === 'kitchen' ? 'New food · ' : 'New ticket · ') + (f[0].tableLabel || 'Counter')); }
    _seen.ro = new Set(nw.map((o) => o.id)); _seen.kds = new Set(acc.map((o) => o.id));
  }
  if (col === 'sales' && can('bills') && !K._tabSweep && !K.readOnly) { K._tabSweep = setTimeout(() => { K._tabSweep = null; (K.raw.tabs || []).filter((t) => t.status === 'open' && (t.saleIds || []).length && !dueLines(t).length && tabOwing(t) < 0.5).forEach((t) => save('tabs', Object.assign({}, t, { status: 'paid', closedAt: new Date().toISOString(), closedBy: K.me.name || '' }))); }, 1500); }
  if (col === 'tables') {
    setTimeout(bellPrompt, 0);
    const calls = new Map(docs.filter((t) => t.call && t.call.at).map((t) => [t.id, t.call.at]));
    if (_seen.calls && (can('serve') || can('bills'))) { const f = docs.find((t) => t.call && t.call.at && _seen.calls.get(t.id) !== t.call.at); if (f) bell(f.call.ring, (f.label || 'A table') + (f.call.kind === 'bill' ? ' asks for the bill' : ' is calling the waiter')); }
    _seen.calls = calls;
  }
}
// minutes on tickets move on their own
setInterval(() => { if (isResto() && ['tickets', 'kds', 'barscreen', 'floor', 'home', 'bookings'].includes(K.route) && !K.sheets.length) scheduleRender(); }, 30000);

/* ================= HOME: tonight ================= */
function restoHome(hello) {
  const t = todayStr(); const d = periodStats((x) => x === t);
  const tabs = (K.raw.tabs || []).filter((x) => x.status === 'open'); const ords = K.raw.rorders || [];
  const waiting = ords.filter((o) => o.status === 'new'); const late = ords.filter((o) => ['new', 'accepted'].includes(o.status) && mins(o.createdAt) >= lateMins());
  const calls = rTables().filter((x) => x.call && x.call.at);
  const tile = (l, v, cls) => '<div class="sh-k' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span><b class="money">' + v + '</b></div>';
  const act = (href, icon, l, cls) => '<a class="sh-a' + (cls || '') + '" href="#' + href + '">' + ic(icon) + '<span>' + l + '</span></a>';
  const best = {}; visibleSales().filter((s) => saleDate(s) === t && s.status !== 'cancelled').forEach((s) => (s.lines || []).forEach((l) => { if (l.menuId) best[l.name] = (best[l.name] || 0) + num(l.qty); }));
  const top = Object.entries(best).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return '<div class="sh-head"><div><div class="hint">' + fmtDate(t) + ' · ' + esc(KC.VENUE_TYPES.find((v) => v[0] === venue())[1]) + '</div><h1>' + hello + (K.me.name ? ', ' + esc(K.me.name.split(' ')[0]) : '') + '</h1></div><button class="icon-btn sh-help" data-a="tourStart" title="How Aahsso works" aria-label="How Aahsso works">' + ic('help') + '</button></div>' +
    '<div class="sh-acts">' + (navOk('floor') ? act('floor', 'table', 'Tables', ' pri') : '') + (navOk('tickets') ? act('tickets', 'bell', 'Orders' + (waiting.length ? ' · ' + waiting.length : '')) : '') + (navOk('kds') ? act('kds', 'chef', 'Kitchen') : '') + (navOk('barscreen') ? act('barscreen', 'glass', 'Bar') : '') + (!navOk('kds') && !navOk('barscreen') && navOk('menu') ? act('menu', 'tag', 'Menu') : '') + '</div>' +
    '<div class="sh-ks">' + tile('Sold today', fmt(d.revenue)) + tile('Open tables', fmt(tabs.length)) + tile('Orders waiting', fmt(waiting.length), waiting.length ? 'warn' : '') + (unpaidBills().length ? tile('Served, not paid', fmt(unpaidBills().reduce((a, x) => a + x.due, 0)), 'warn') : '') + (seeCost() ? tile('Profit today', fmt(d.profit), 'ok') : tile('Cash in today', fmt(d.collected))) + '</div>' +
    (calls.length || late.length || unpaidBills().length ? '<section class="card sh-sec"><div class="sh-sh"><h2>Needs you now</h2></div>' +
      unpaidBills().slice(0, 5).map((x) => '<div class="sh-row todo warn" data-a="' + (x.tab.tableId ? 'tableOpen' : 'tabPay') + '" data-id="' + esc(x.tab.tableId || x.tab.id) + '" role="button"><span class="todo-ic">' + ic('wallet', 'sm') + '</span><div class="grow ellipsis">' + esc(x.tab.tableLabel && x.tab.tableLabel !== 'Counter' ? 'Table ' + x.tab.tableLabel : 'Counter') + ' · served, not paid <span class="faint">' + rAgo(x.orders[x.orders.length - 1].servedAt || x.tab.openedAt) + '</span></div><b class="money">' + fmt(x.due) + '</b>' + ic('chev', 'sm') + '</div>').join('') +
      calls.map((x) => '<div class="sh-row todo warn" data-a="tableOpen" data-id="' + x.id + '" role="button"><span class="todo-ic">' + ic('bell', 'sm') + '</span><div class="grow ellipsis">' + esc(x.label) + (x.call.kind === 'bill' ? ' asks for the bill' : ' is calling') + ' <span class="faint">· ' + rAgo(x.call.at) + '</span></div>' + ic('chev', 'sm') + '</div>').join('') +
      late.slice(0, 5).map((o) => '<div class="sh-row todo bad" data-a="go" data-r="tickets" role="button"><span class="todo-ic">' + ic('clock', 'sm') + '</span><div class="grow ellipsis">' + esc(o.tableLabel || 'Counter') + ' · waiting ' + rAgo(o.createdAt) + '</div>' + ic('chev', 'sm') + '</div>').join('') + '</section>' : '') +
    (rMenu().length && can('settings') ? menuCard() : '') +
    (top.length ? '<section class="card sh-sec"><div class="sh-sh"><h2>Selling tonight</h2></div>' + top.map(([n, q]) => '<div class="sh-row"><div class="grow ellipsis">' + esc(n) + '</div><b>' + fmt(q) + '</b></div>').join('') + '</section>' : '') +
    (() => { // capital structure first, then the menu, the tables, the stock
      const rows = [[!K.raw.accounts.some((x) => !x.deleted) && canAccounts() && navOk('finance'), 'accounts', 'Add your accounts: cash, mobile money and banks, each in its own currency'], [!capitalSet() && can('capital') && navOk('capital'), 'capital', 'Set your capital structure: owners, money put in, loans'], [!rMenu().length && can('menu'), 'menu', 'Add your menu'], [!rMenu().length && can('tables'), 'floor', 'Add your tables and print their QR codes'], [!rMenu().length && can('purchases'), 'buy', 'Record the drinks and food you bought']].filter((x) => x[0]);
      return rows.length ? '<section class="card sh-sec"><div class="sh-sh"><h2>Get started</h2></div>' + rows.map(([, r, t], k) => '<div class="sh-row" ' + (r === 'accounts' ? 'data-a="goAccounts"' : 'data-a="go" data-r="' + r + '"') + ' role="button"><div class="grow">' + (k + 1) + ' · ' + t + '</div>' + ic('chev', 'sm') + '</div>').join('') + '</section>' : ''; })();
}

/* ================= TABLES (floor) ================= */
function tableState(t) {
  const tab = openTab(t.id);
  if (t.call && t.call.at) return { k: 'call', l: t.call.kind === 'bill' ? 'Bill asked' : 'Calling', tab };
  if (!tab) { const r = bookingFor(t.id); return { k: r ? 'booked' : 'free', l: r ? 'Booked ' + r.time : 'Free', tab }; }
  const os = tabOrders(tab).filter((o) => o.status !== 'rejected');
  if (tab.billAskedAt) return { k: 'call', l: 'Bill asked', tab };
  if (!os.length) return { k: 'served', l: 'Seated', tab };
  if (os.some((o) => o.status === 'new')) return { k: 'new', l: 'New order', tab };
  if (os.some((o) => o.status === 'ready')) return { k: 'ready', l: 'Ready to serve', tab };
  if (os.some((o) => o.status === 'accepted')) return { k: 'prep', l: 'Preparing', tab };
  return tabDue(tab) > 0.5 ? { k: 'unpaid', l: 'Served · not paid', tab } : { k: 'served', l: 'Served', tab };
}
const tabDue = (tab) => dueLines(tab).reduce((a, l) => a + l.qty * l.price, 0) + tabOwing(tab);
VIEWS.floor = {
  render() {
    if ((!S().menuKey || !S().menuSlug) && can('settings') && settingsLoaded()) setTimeout(ensureMenuKey, 0);
    const areas = rAreas(); const cur = K.ui.floorArea || ''; let ts = rTables(); if (cur) ts = ts.filter((t) => t.areaId === cur);
    if (isWaiterOnly() && K.ui.floorMine !== false) { const mine = rTables().filter((t) => t.waiterId === K.me.id || (rAreas().find((a) => a.id === t.areaId) || { waiterIds: [] }).waiterIds.includes(K.me.id)); if (mine.length) ts = ts.filter((t) => mine.includes(t)); }
    const tops = '<div class="row wrap mb">' + (can('serve') ? '<button class="btn pri" data-a="rNewOrder">' + ic('plus') + 'New order</button>' : '') +
      (has('payFirst') && S().payFirst && can('bills') ? '<button class="btn" data-a="rCounter">' + ic('sell') + 'Counter sale</button>' : '') +
      (can('tables') ? '<button class="btn" data-a="floorSetup">' + ic('gear') + 'Tables & areas</button>' : '') + (can('settings') ? '<button class="btn ghost" data-a="venueSettings">' + ic('gear') + 'Venue settings</button>' : '') + '</div>';
    const chips = menuCard() + (areas.length ? '<div class="chips mb">' + [['', 'All']].concat(areas.map((a) => [a.id, a.name])).map(([k, l]) => '<button class="chip' + (cur === k ? ' on' : '') + '" data-a="floorArea" data-v="' + esc(k) + '">' + esc(l) + '</button>').join('') + '</div>' : '');
    if (!rTables().length) return tops + menuCard() + '<div class="card empty"><div class="big">🍽️</div>No tables yet.' + (can('tables') ? '<div class="mt"><button class="btn pri" data-a="floorSetup">' + ic('plus') + 'Add your tables</button></div>' : '') + '</div>';
    return tops + chips + '<div class="floor">' + ts.map((t) => { const st = tableState(t); const due = st.tab ? tabDue(st.tab) : 0; return '<button type="button" class="tbl tbl-' + st.k + '" data-a="tableOpen" data-id="' + t.id + '"><span class="tbl-l">' + esc(t.label) + '</span><span class="tbl-s">' + esc(st.l) + '</span>' + (st.tab ? '<span class="tbl-m">' + fmt(due) + ' · ' + rAgo(st.tab.openedAt) + '</span>' : '<span class="tbl-m">' + fmt(num(t.seats) || 0) + ' seats</span>') + '</button>'; }).join('') + '</div>' +
      '<div class="tbl-key hint mt">' + [['free', 'Free'], ['new', 'New order'], ['prep', 'Preparing'], ['ready', 'Ready'], ['unpaid', 'Served · not paid'], ['served', 'Served · paid'], ['call', 'Calling / bill']].map(([k, l]) => '<span><i class="tbl-dot tbl-' + k + '"></i>' + l + '</span>').join('') + '</div>';
  },
};
/* the venue's public menu link: customers open it (or scan its QR poster), pick their table and order */
const menuOrdersOn = () => has('qrOrders') && S().qrOn !== false;
function menuCard() {
  if (!S().menuKey || !(can('tables') || can('settings') || can('menu'))) return '';
  const on = menuOrdersOn(); const pickOn = on && S().pickTable !== false; const link = menuLink();
  const lead = !on ? 'Customers can see your menu here. Ordering from the phone is off.' : pickOn ? 'Customers open this link, choose their table and order. You accept each order.' : 'Customers see the menu here; they order by scanning the QR code on their table.';
  return '<div class="shop-link mb"><div class="lbl">Customer menu ' + infoTip(esc(lead), 'About the customer menu') + '</div><div class="shop-url">' + esc(menuLinkShort()) + '</div><div class="shop-acts">' +
    '<a class="btn sm" target="_blank" rel="noopener" href="' + esc(link) + '">Open menu</a><button class="btn sm" data-a="mnLink">' + ic('copy', 'sm') + 'Copy link</button>' +
    '<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent('See our menu' + (pickOn ? ' and order from your table' : '') + ': ' + link) + '">' + ic('wa', 'sm') + 'Share</a>' +
    '<button class="btn sm" data-a="qrMenuPrint">' + ic('dl', 'sm') + 'QR poster</button>' + (rTables().length && on ? '<button class="btn sm" data-a="qrPrint">' + ic('dl', 'sm') + 'Table QR codes</button>' : '') +
    (can('settings') ? '<button class="btn sm ghost" data-a="menuSlugEdit">' + ic('edit', 'sm') + 'Change address</button>' : '') + '</div></div>';
}
/* the menu address: /m/sky-lounge — checked as you type; earlier addresses keep working */
A.menuSlugEdit = () => {
  const cur = S().menuSlug || KC.shopSlugify(S().businessName);
  const sh = openSheet({ title: 'Menu address', body: '<div class="col">' +
    '<label class="f"><span class="lbl">Your menu address</span><div class="slug-in"><span class="slug-pre">' + esc(location.host) + '/m/</span><input class="inp" id="menuSlug" value="' + esc(cur) + '" maxlength="40" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="your-venue-name"></div>' +
    '<span class="hint slug-msg" id="mSlugMsg">Your venue name, easy to remember and share. Letters, numbers and dashes.</span></label>' +
    '<p class="hint">Links and posters with your earlier address keep working. The QR codes on your tables do not change.</p></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="msGo">Save</button>' });
  const msg = (t, cls) => { const m = $('#mSlugMsg', sh); if (m) { m.textContent = t; m.className = 'hint slug-msg' + (cls ? ' ' + cls : ''); } };
  let timer = null;
  $('#menuSlug', sh).oninput = (e) => {
    clearTimeout(timer); const slug = KC.shopSlugify(e.target.value); const bad = KC.shopSlugError(slug);
    if (bad) return msg(bad.replace('your shop', 'your menu'), 'bad');
    if (slug === S().menuSlug) return msg('✓ This is your current address', 'ok');
    msg('Checking…');
    timer = setTimeout(async () => {
      try { const r = await K.store.req('GET', '/api/menu-address?slug=' + encodeURIComponent(slug)); if (KC.shopSlugify($('#menuSlug', sh).value) !== r.slug) return;
        msg(r.available ? '✓ Available: ' + location.host + '/m/' + r.slug : (r.reason || 'Not available') + (r.suggestion ? ' — try ' + r.suggestion : ''), r.available ? 'ok' : 'bad'); }
      catch (err) { msg('Could not check right now — it will be checked when you save.'); }
    }, 400);
  };
  $('#menuSlug', sh).onblur = (e) => { const v = KC.shopSlugify(e.target.value); if (v) e.target.value = v; };
  $('#msGo', sh).onclick = async () => {
    const slug = KC.shopSlugify($('#menuSlug', sh).value); $('#menuSlug', sh).value = slug;
    const bad = KC.shopSlugError(slug); if (bad) { msg(bad.replace('your shop', 'your menu'), 'bad'); return; }
    if (slug === S().menuSlug) return closeSheet();
    try { const r = await K.store.req('GET', '/api/menu-address?slug=' + encodeURIComponent(slug)); if (!r.available) { msg((r.reason || 'Not available') + (r.suggestion ? ' — try ' + r.suggestion : ''), 'bad'); return; } } catch (e) { }
    if (await saveSettings({ menuSlug: slug })) { closeSheet(); render(true); toast('Your menu is now at ' + location.host + '/m/' + slug); }
  };
};
A.floorArea = (el) => { K.ui.floorArea = el.dataset.v; render(true); };

/* ---------- one table: its tickets, its bill ---------- */
A.tableOpen = (el) => tableSheet(el.dataset.id);
function tableSheet(id) {
  const sh = openSheet({ title: 'Table', body: '', wide: true });
  sh._refresh = () => {
    const t = (K.raw.tables || []).find((x) => x.id === id); if (!t) return closeSheet();
    const tab = openTab(id); const os = tab ? tabOrders(tab) : []; const lines = tab ? dueLines(tab) : []; const owing = tab ? tabOwing(tab) : 0;
    const total = lines.reduce((a, l) => a + l.qty * l.price, 0);
    $('.sh h2, .sh .t', sh) && ($('.sh h2, .sh .t', sh).textContent = t.label + (t.areaId ? ' · ' + areaName(t.areaId) : ''));
    setSheetBody(sh,
      (t.call && t.call.at ? '<div class="alert warn mb row between"><span>' + ic('bell', 'sm') + ' ' + (t.call.kind === 'bill' ? 'Asks for the bill' : 'Calling the waiter') + (t.call.name ? ' · ' + esc(t.call.name) : '') + ' · ' + rAgo(t.call.at) + '</span><button class="btn sm" data-a="callDone" data-id="' + id + '">Done</button></div>' : '') +
      (!tab ? '<div class="empty small">Free table · ' + fmt(num(t.seats) || 0) + ' seats' + (bookingFor(id) ? '<br>Booked at ' + esc(bookingFor(id).time) + ' for ' + esc(bookingFor(id).name) : '') + '</div>' :
        '<div class="row between mb"><div class="small muted">' + (tab.customerName ? esc(tab.customerName) + ' · ' : tab.source === 'qr' ? 'Guest · ' : '') + 'open ' + rAgo(tab.openedAt) + (tab.waiterId ? ' · ' + esc(personName(tab.waiterId) || 'waiter') : '') + '</div>' + (tab.billAskedAt ? '<span class="badge warn">Bill asked</span>' : '') + '</div>' +
        os.map((o) => ticketCard(o, true)).join('') +
        '<div class="card pad mt"><div class="row between"><b>' + (owing > 0 ? 'Still to pay' : 'Bill so far') + '</b><b class="money" style="font-size:14.5px">' + F(total + owing) + '</b></div>' + lines.map((l) => '<div class="row between small"><span>' + fmt(l.qty) + ' × ' + esc(l.name) + '</span><span class="money">' + fmt(l.qty * l.price) + '</span></div>').join('') +
          tabReturnsHTML(tab) + preBillNote(tab) +
          (lines.length || owing > 0 ? '<div class="tb-acts mt">' + ((can('serve') || can('bills')) ? '<button type="button" class="btn sm" data-a="tabPreBill" data-id="' + tab.id + '">' + ic('sales', 'sm') + 'Print bill</button>' : '') + (can('bills') && lines.length ? '<button type="button" class="btn sm" data-a="tabReturn" data-id="' + tab.id + '">' + ic('undo', 'sm') + 'Return an item</button>' : '') + '</div>' : '') + '</div>'),
    );
    const foot = $('.sf', sh);
    if (foot) foot.innerHTML = (can('serve') ? '<button class="btn grow" data-a="rAddOrder" data-id="' + id + '">' + ic('plus') + (tab ? 'Add order' : 'New order') + '</button>' : '') +
      (tab && (can('tables') || can('bills')) && has('tabsPlus') ? '<button class="btn" data-a="tabMore" data-id="' + tab.id + '" title="Move, merge, print">' + ic('more') + '</button>' : '') +
      (tab && can('bills') ? '<button class="btn pri grow" data-a="tabPay" data-id="' + tab.id + '">' + ic('wallet') + 'Bill</button>' : '');
  };
  if (!$('.sf', sh)) { const f = document.createElement('div'); f.className = 'sf'; sh.querySelector('.sheet').appendChild(f); }
  sh._refresh();
}
A.callDone = async (el) => { const t = (K.raw.tables || []).find((x) => x.id === el.dataset.id); if (!t) return; const n = Object.assign({}, t); delete n.call; await save('tables', n); const tab = openTab(t.id); if (tab && tab.billAskedAt && t.call && t.call.kind === 'bill') { /* keep billAskedAt until paid */ } refreshSheets(); scheduleRender(); };

/* ---------- tickets: one round of ordering ---------- */
function ticketCard(o, inSheet) { // inSheet: inside the table's sheet, whose bill card already has Print bill / Return an item
  const late = ['new', 'accepted'].includes(o.status) && mins(o.createdAt) >= lateMins();
  const badge = { new: '<span class="badge warn">New</span>', accepted: '<span class="badge info">Preparing</span>', ready: '<span class="badge ok">Ready</span>', served: orderPay(o) === 'unpaid' ? '<span class="badge warn">Served · not paid</span>' : orderPay(o) === 'paid' ? '<span class="badge ok">Served · paid</span>' : '<span class="badge">Served</span>', rejected: '<span class="badge bad">Rejected</span>' }[o.status] || '';
  const acts = [];
  if (o.status === 'new' && can('serve')) acts.push('<button class="btn sm" data-a="tkReject" data-id="' + o.id + '">Reject</button><button class="btn sm pri" data-a="tkAccept" data-id="' + o.id + '">' + ic('check', 'sm') + 'Accept</button>');
  if (o.status === 'accepted' && (can('serve') || can('kds')) && (!has('kds') || can('tables'))) acts.push('<button class="btn sm" data-a="tkReady" data-id="' + o.id + '">Ready</button>');
  if (orderPay(o) === 'unpaid' && can('bills')) { const tb = tabById(o.tabId); acts.push('<span class="tk-due">' + ic('wallet', 'sm') + 'Bill open · <b class="money">' + fmt(tabDue(tb)) + '</b></span>' + (inSheet ? '' : (dueLines(tb).length ? '<button class="btn sm" data-a="tabReturn" data-id="' + esc(tb.id) + '" title="Take an item off this bill (handed back, cancelled)">' + ic('undo', 'sm') + 'Return an item</button>' : '') + '<button class="btn sm" data-a="tabPreBill" data-id="' + esc(tb.id) + '" title="Print the bill for the customer to check (not paid)">' + ic('sales', 'sm') + 'Print bill</button>') + '<button class="btn sm pri" data-a="tabPay" data-id="' + esc(tb.id) + '">Take payment</button>'); }
  if (o.away && can('serve') && ['accepted', 'ready'].includes(o.status)) {
    if (o.away.mode === 'delivery') acts.push((o.dlv && o.dlv.stage === 'out') ? '<button class="btn sm pri" data-a="dlDone" data-id="' + o.id + '">' + ic('check', 'sm') + 'Delivered</button>' : '<button class="btn sm' + (o.status === 'ready' ? ' pri' : '') + '" data-a="dlOut" data-id="' + o.id + '">' + ic('truck', 'sm') + 'Out for delivery</button>');
    else acts.push('<button class="btn sm' + (o.status === 'ready' ? ' pri' : '') + '" data-a="dlDone" data-id="' + o.id + '">' + ic('check', 'sm') + 'Picked up</button>');
  } else if (['accepted', 'ready'].includes(o.status) && can('serve')) acts.push(KC.serveBlocked(o, S()) ? (can('kds') ? '<button class="btn sm pri" data-a="barHand" data-id="' + o.id + '">' + ic('glass', 'sm') + 'Hand out drinks</button>' : '<span class="tk-wait">' + ic('clock', 'sm') + 'Waiting for the bar</span>') : '<button class="btn sm pri" data-a="tkServed" data-id="' + o.id + '">' + ic('check', 'sm') + 'Serve</button>');
  if (o.handedAt && S().barHandover) acts.unshift('<span class="tk-hand">' + ic('glass', 'sm') + 'Drinks handed by ' + esc(o.handedBy || 'the bar') + ' · ' + new Date(o.handedAt).toTimeString().slice(0, 5) + '</span>');
  return '<div class="card tk' + (late ? ' tk-late' : '') + (orderPay(o) === 'unpaid' ? ' tk-unpaid' : '') + '"><div class="row between"><div><b>' + esc(o.tableLabel || 'Counter') + '</b> <span class="faint small tk-no">' + esc(tkNo(o)) + (!o.away && (o.customerName || o.source === 'qr') ? ' · ' + esc(o.customerName || 'Guest') : '') + (o.source === 'qr' ? ' · QR' : '') + '</span></div><div class="row gap6">' + badge + '<span class="small ' + (late ? 'bad-t' : 'faint') + '">' + rAgo(o.createdAt) + '</span></div></div>' +
    (o.away ? awayInfo(o) : '') +
    '<div class="tk-lines">' + (o.lines || []).filter((l) => l.menuId !== '_delivery').map((l) => '<div><b>' + fmt(l.qty) + '×</b> ' + esc(l.name) + (l.note ? ' <span class="faint">— ' + esc(l.note) + '</span>' : '') + (stations().length > 1 ? ' <span class="tk-st">' + esc(STATION[l.station] || '') + '</span>' : '') + '</div>').join('') + (o.note ? '<div class="faint small">' + esc(o.note) + '</div>' : '') + (o.rejectReason ? '<div class="small bad-t">' + esc(o.rejectReason) + '</div>' : '') + '</div>' +
    (acts.length ? '<div class="row gap6 tk-acts">' + acts.join('') + '</div>' : '') + '</div>';
}
/** a delivery / pickup order: who, where, when, how they pay — call or WhatsApp in one tap */
function awayInfo(o) {
  const a = o.away; const st = KC.takeawayStage(o); const wa = (p) => 'https://wa.me/' + (String(p).replace(/\D/g, '').length === 9 ? '237' : '') + String(p).replace(/\D/g, '');
  const fee = (o.lines || []).find((l) => l.menuId === '_delivery');
  return '<div class="aw' + (a.mode === 'pickup' ? ' aw-p' : '') + '"><div class="aw-h"><span class="aw-b">' + (a.mode === 'delivery' ? '🛵 Delivery' : '🛍 Pickup') + '</span><span class="aw-st">' + esc(st.label) + '</span></div>' +
    '<div class="aw-r"><b>' + esc(o.customerName || '') + '</b> · <a href="tel:' + esc(a.phone) + '">' + esc(a.phone) + '</a> · <a href="' + esc(wa(a.phone)) + '" target="_blank" rel="noopener">WhatsApp</a></div>' +
    (a.mode === 'delivery' ? '<div class="aw-r">📍 ' + esc((a.zone ? a.zone + ' — ' : '') + (a.address || '')) + (fee ? ' <span class="faint">· fee ' + fmt(fee.price) + '</span>' : '') + '</div>' : a.who === 'other' ? '<div class="aw-r">Collected by <b>' + esc(a.byName) + '</b>' + (a.byPhone ? ' · <a href="tel:' + esc(a.byPhone) + '">' + esc(a.byPhone) + '</a>' : '') + '</div>' : '') +
    '<div class="aw-r">🕒 ' + (a.when === 'asap' ? 'As soon as possible' : 'For ' + esc(a.when)) + ' · ' + (a.pay === 'Cash' ? (a.mode === 'delivery' ? 'Cash on delivery' : 'Pays at pickup') : esc(a.pay) + (a.payRef ? ' · ref <b>' + esc(a.payRef) + '</b> (check it)' : ' · no reference yet')) + '</div>' +
    (o.dlv && o.dlv.rider ? '<div class="aw-r">Rider: <b>' + esc(o.dlv.rider) + '</b></div>' : '') + '</div>';
}
/** delivery steps: out with a rider, then delivered (or picked up) — that is when its stock leaves, like a served table */
A.dlOut = (el) => {
  const o = rOrder(el.dataset.id); if (!o) return;
  const sh = openSheet({ title: 'Out for delivery', body: field('Who is delivering?', inp('rider', (o.dlv && o.dlv.rider) || K.ui.lastRider || '', 'placeholder="Rider\'s name"')) + '<p class="hint">The customer sees it is on the way.</p>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="dlGo">' + ic('truck', 'sm') + 'On the way</button>' });
  $('#dlGo', sh).onclick = async () => { const rider = $('[name=rider]', sh).value.trim(); K.ui.lastRider = rider; const now = new Date().toISOString();
    await setOrder(o, Object.assign({ dlv: { stage: 'out', rider, at: now } }, o.status === 'accepted' ? { status: 'ready', readyAt: now } : {})); closeSheet(); toast((o.customerName || 'The order') + ' is on the way'); };
};
A.dlDone = async (el) => {
  const o = rOrder(el.dataset.id); if (!o) return; if (KC.serveBlocked(o, S())) return toast('The bar must hand out the drinks first', true); const now = new Date().toISOString();
  await setOrder(o, { status: 'served', servedLoc: K.loc || 'main', servedAt: now, servedBy: K.me.name || '', servedById: K.me.id, dlv: Object.assign({}, o.dlv || {}, { stage: o.away && o.away.mode === 'pickup' ? 'picked' : 'delivered', doneAt: now }) });
  toast(o.away && o.away.mode === 'pickup' ? 'Picked up — take the payment if not done' : 'Delivered — take the payment if not done');
};
const rOrder = (id) => (K.raw.rorders || []).find((o) => o.id === id);
async function setOrder(o, patch) { const n = Object.assign({}, o, patch); if (await save('rorders', n)) { refreshSheets(); scheduleRender(); return n; } return null; }
A.tkAccept = async (el) => {
  const o = rOrder(el.dataset.id); if (!o || o.status !== 'new') return;
  const st = {}; (o.lines || []).forEach((l) => { st[l.station || KC.stationOf(menuById(l.menuId) || {}, venue())] = { s: 'todo' }; });
  const n = await setOrder(o, { status: 'accepted', acceptedAt: new Date().toISOString(), waiterId: o.waiterId || K.me.id, acceptedBy: K.me.name || '', st });
  const tab = n && (K.raw.tabs || []).find((x) => x.id === o.tabId); if (tab && !tab.waiterId) save('tabs', Object.assign({}, tab, { waiterId: K.me.id }));
  if (n) toast('Accepted · sent to ' + Object.keys(st).map((k) => STATION[k] || k).join(' & '));
};
A.tkReject = async (el) => {
  const o = rOrder(el.dataset.id); if (!o) return;
  const sh = openSheet({ title: 'Reject this order', body: field('Why? (the customer sees it)', sel('why', ['Sold out', 'Kitchen is closed', 'Order sent by mistake', 'Other'], 'Sold out')) + field('Details (optional)', inp('whyMore', '')), foot: '<button class="btn grow" data-a="sheetClose">Back</button><button class="btn danger grow" id="rjGo">Reject</button>' });
  $('#rjGo', sh).onclick = async () => { const v = formVals(sh); await setOrder(o, { status: 'rejected', rejectReason: [v.why, v.whyMore].filter(Boolean).join(' — '), rejectedBy: K.me.name || '', rejectedAt: new Date().toISOString() }); closeSheet(); };
};
A.tkReady = async (el) => { const o = rOrder(el.dataset.id); if (o) await setOrder(o, { status: 'ready', readyAt: new Date().toISOString() }); };
A.tkServed = async (el) => { const o = rOrder(el.dataset.id); if (o && KC.serveBlocked(o, S())) return toast('The bar must hand out the drinks first', true); if (o) await setOrder(o, { status: 'served', servedLoc: K.loc || 'main', servedAt: new Date().toISOString(), servedBy: K.me.name || '', servedById: K.me.id, waiterId: o.waiterId || K.me.id }); };

/* ================= ORDERS (tickets) ================= */
VIEWS.tickets = {
  render() {
    const tab = K.ui.tkTab || 'live'; const mine = K.ui.tkMine !== undefined ? K.ui.tkMine : isWaiterOnly();
    let list = (K.raw.rorders || []).slice(); if (mine) list = list.filter(forMe);
    const t = todayStr(); const by = { live: (o) => ['new', 'accepted', 'ready'].includes(o.status), new: (o) => o.status === 'new', ready: (o) => o.status === 'ready', unpaid: (o) => orderPay(o) === 'unpaid', away: (o) => !!o.away && (!['served', 'rejected'].includes(o.status) || orderPay(o) === 'unpaid'), done: (o) => ['served', 'rejected'].includes(o.status) && String(o.createdAt).slice(0, 10) === t };
    const every = list; const n = (k) => every.filter(by[k]).length; // counts over all orders, not only the tab shown
    list = list.filter(by[tab]).sort((a, b) => (tab === 'done' ? String(b.createdAt).localeCompare(String(a.createdAt)) : String(a.createdAt).localeCompare(String(b.createdAt))));
    return '<div class="row wrap between mb"><div class="chips">' + [['live', 'Open'], ['new', 'New'], ['ready', 'Ready']].concat((K.raw.rorders || []).some((o) => o.away) || (S().takeaway || {}).on ? [['away', '🛵 Delivery & pickup']] : []).concat([['unpaid', 'Not paid'], ['done', 'Done today']]).map(([k, l]) => '<button class="chip' + (tab === k ? ' on' : '') + (k === 'unpaid' && n(k) ? ' chip-warn' : '') + '" data-a="tkTab" data-v="' + k + '">' + l + (k !== 'done' && n(k) ? ' · ' + n(k) : '') + '</button>').join('') + '</div>' +
      '<div class="row gap6">' + (can('serve') && can('tables') ? '<label class="toggle small"><input type="checkbox" data-c="tkMine"' + (mine ? ' checked' : '') + '>Only mine</label>' : '') + (can('serve') ? '<button class="btn pri" data-a="rNewOrder">' + ic('plus') + 'New order</button>' : '') + '</div></div>' +
      (() => { const ub = unpaidBills(); if (!ub.length || tab === 'unpaid') return ''; const due = ub.reduce((a, x) => a + x.due, 0);
        return '<div class="alert warn mb np-bar" role="status">' + ic('wallet', 'sm') + '<span><b>Served, not paid yet:</b> ' + ub.length + ' bill' + (ub.length === 1 ? '' : 's') + ' · <b class="money">' + F(due) + '</b> — ' + esc(ub.slice(0, 4).map((x) => x.tab.tableLabel === 'Counter' || !x.tab.tableLabel ? 'Counter' : 'Table ' + x.tab.tableLabel).join(', ')) + (ub.length > 4 ? '…' : '') + '. The stock is already out; it closes when the bill is paid.</span><button class="btn sm" data-a="tkTab" data-v="unpaid">See them</button></div>'; })() +
      (tab === 'unpaid' && list.length ? '<p class="hint mb">Served and still on an open bill. Their stock is already out of the shelf; everything closes when the bill is paid.</p>' : '') +
      (list.length ? '<div class="tk-grid">' + list.map(ticketCard).join('') + '</div>' : '<div class="card empty"><div class="big">' + (tab === 'unpaid' ? '✅' : '🔔') + '</div>' + (tab === 'done' ? 'Nothing served yet today.' : tab === 'unpaid' ? 'Every served order is paid.' : 'No orders waiting.') + '</div>');
  },
};
A.tkTab = (el) => { K.ui.tkTab = el.dataset.v; render(true); };
CH.tkMine = (el) => { K.ui.tkMine = el.checked; render(true); };

/* ================= KITCHEN & BAR SCREEN ================= */
/* ================= KITCHEN SCREEN (food) and BAR SCREEN (drinks) =================
   A bar & restaurant has both; a restaurant only the kitchen screen; a bar only the bar screen. */
const hasStation = (k) => isResto() && stations().includes(k);
VIEWS.kds = { render() { return stationScreen('kitchen'); } };
VIEWS.barscreen = { render() { return stationScreen('bar'); } };
function stationScreen(st) {
    const live = (K.raw.rorders || []).filter((o) => o.status === 'accepted' && (o.lines || []).some((l) => (l.station || 'kitchen') === st) && !((o.st || {})[st] && o.st[st].s === 'ready')).sort((a, b) => String(a.acceptedAt || a.createdAt).localeCompare(String(b.acceptedAt || b.createdAt)));
    const done = (K.raw.rorders || []).filter((o) => (o.st || {})[st] && o.st[st].s === 'ready' && String(o.st[st].at || '').slice(0, 10) === todayStr()).sort((a, b) => String(b.st[st].at).localeCompare(String(a.st[st].at))).slice(0, 6);
    if (!hasStation(st)) return '<div class="card empty"><div class="big">' + (st === 'bar' ? '🍸' : '👨‍🍳') + '</div>' + esc(KC.venueLabel(venue())) + ' venues have no ' + STATION[st].toLowerCase() + ' screen.</div>';
    const head = '<div class="kds-head"><span class="kds-ic">' + ic(st === 'bar' ? 'glass' : 'chef') + '</span><div><b>' + (st === 'bar' ? 'Bar screen' : 'Kitchen screen') + '</b><div class="hint">' + (st === 'bar' ? 'Drinks to prepare' : 'Food to prepare') + ' · ' + live.length + ' ticket' + (live.length === 1 ? '' : 's') + '</div></div></div>';
    return head + (st === 'kitchen' ? potStrip() : '') +
      (live.length ? '<div class="kds">' + live.map((o) => { const s = (o.st || {})[st] || {}; const m = mins(o.acceptedAt || o.createdAt); return '<div class="kd' + (m >= lateMins() ? ' late' : s.s === 'started' ? ' go' : '') + '"><div class="kd-h"><b>' + esc(o.tableLabel || 'Counter') + ' <span class="kd-no">' + esc(tkNo(o, st)) + '</span></b><span>' + m + ' min</span></div><div class="kd-l">' +
        (o.lines || []).filter((l) => (l.station || 'kitchen') === st).map((l) => '<div><b>' + fmt(l.qty) + '</b> ' + esc(l.name) + (l.note ? '<i>' + esc(l.note) + '</i>' : '') + '</div>').join('') + '</div>' +
        '<div class="kd-a">' + (s.s !== 'started' ? '<button class="btn" data-a="kdsGo" data-id="' + o.id + '" data-s="' + st + '" data-v="started">Start</button>' : '') + (st === 'bar' && S().barHandover ? '<button class="btn pri" data-a="barHand" data-id="' + o.id + '">' + ic('check') + 'Handed to ' + esc(personName(o.waiterId) || 'waiter') + '</button>' : '<button class="btn pri" data-a="kdsGo" data-id="' + o.id + '" data-s="' + st + '" data-v="ready">' + ic('check') + 'Ready</button>') + '</div></div>'; }).join('') + '</div>'
        : '<div class="card empty"><div class="big">' + (st === 'bar' ? '🍸' : '👨‍🍳') + '</div>' + (st === 'bar' ? 'No drinks to prepare.' : 'Nothing to cook right now.') + '</div>') +
      (done.length ? '<h3 class="mt2 mb">Ready</h3><div class="card list">' + done.map((o) => '<div class="li" style="cursor:default"><div class="grow">' + esc(o.tableLabel || 'Counter') + ' <span class="faint">' + esc(tkNo(o, st)) + '</span></div><span class="hint">' + rAgo(o.st[st].at) + ' ago</span></div>').join('') + '</div>' : '');
}
/** the barman hands the drinks to the waiter: from now they are out of stock, under the waiter's name */
A.barHand = async (el) => {
  const o = rOrder(el.dataset.id); if (!o || o.handedAt) return; const now = new Date().toISOString();
  const st = Object.assign({}, o.st || {}, { bar: { s: 'ready', at: now, by: K.me.name || '' } });
  const need = [...new Set((o.lines || []).filter((l) => l.station !== 'none').map((l) => l.station || 'kitchen'))]; const all = need.every((x) => st[x] && st[x].s === 'ready');
  const to = o.waiterId || ''; const toName = personName(to) || '';
  await setOrder(o, Object.assign({ st, handedAt: now, handedBy: K.me.name || '', handedById: K.me.id, handedTo: to, handedToName: toName, handedLoc: K.loc || 'main' }, all ? { status: 'ready', readyAt: now } : {}));
  toast('Drinks handed' + (toName ? ' to ' + toName : '') + ' — out of stock');
};
A.kdsGo = async (el) => {
  const o = rOrder(el.dataset.id); if (!o) return; const k = el.dataset.s; const now = new Date().toISOString();
  const st = Object.assign({}, o.st || {}, { [k]: { s: el.dataset.v, at: now, by: K.me.name || '' } });
  const need = [...new Set((o.lines || []).filter((l) => l.station !== 'none').map((l) => l.station || 'kitchen'))]; const all = need.every((x) => st[x] && st[x].s === 'ready');
  await setOrder(o, Object.assign({ st }, all ? { status: 'ready', readyAt: now } : {}));
  if (all) toast((o.tableLabel || 'Counter') + ' is ready to serve');
};

/* ================= taking an order (waiter phone, or the counter) ================= */
A.rNewOrder = () => pickTable((t) => composeOrder({ tableId: t.id }));
A.rAddOrder = (el) => composeOrder({ tableId: el.dataset.id });
A.rCounter = () => composeOrder({ counter: true });
function pickTable(cb) {
  const ts = rTables(); if (!ts.length) { if (has('payFirst') && S().payFirst) return composeOrder({ counter: true }); return toast('Add your tables first (Tables → Tables & areas)', true); }
  const sh = openSheet({ title: 'Which table?', body: '<div class="floor floor-sm">' + ts.map((t) => { const st = tableState(t); return '<button type="button" class="tbl tbl-' + st.k + '" data-pick="' + t.id + '"><span class="tbl-l">' + esc(t.label) + '</span><span class="tbl-s">' + esc(st.l) + '</span></button>'; }).join('') + '</div>' });
  sh.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (!b) return; closeSheet(); cb(ts.find((x) => x.id === b.dataset.pick)); });
}
function composeOrder(opt) {
  const items = rMenu().filter((m) => m.active !== false); if (!items.length) return toast('Add your menu first (Menu → New item)', true);
  const cats = [...new Set((S().menuCats || []).concat(items.map((m) => m.category || 'Other')))].filter((c) => items.some((m) => (m.category || 'Other') === c));
  const t = opt.tableId ? (K.raw.tables || []).find((x) => x.id === opt.tableId) : null; const cart = {}; let cat = '', q = '';
  const sh = openSheet({ title: t ? 'Order · ' + t.label : 'Counter sale', wide: true, body: '' });
  const units = (m) => (m.uses && m.uses.length ? KC.menuUnits(K.C, m, K.loc) : Infinity);
  const draw = () => {
    const list = items.filter((m) => (!cat || (m.category || 'Other') === cat) && (!q || m.name.toLowerCase().includes(q)));
    const n = Object.values(cart).reduce((a, c) => a + c.qty, 0); const tot = Object.values(cart).reduce((a, c) => a + c.qty * priceNow(c.m), 0);
    setSheetBody(sh, (t && !openTab(t.id) ? field('Customer name (optional)', inp('custName', K.ui.coName || '', 'placeholder="e.g. Brenda" id="coName"')) : '') +
      '<div class="search mb">' + ic('search') + '<input class="inp" id="coQ" placeholder="Search the menu" value="' + esc(q) + '"></div>' +
      '<div class="chips mb">' + [['', 'All']].concat(cats.map((c) => [c, c])).map(([k, l]) => '<button type="button" class="chip' + (cat === k ? ' on' : '') + '" data-cocat="' + esc(k) + '">' + esc(l) + '</button>').join('') + '</div>' +
      '<div class="card list">' + list.map((m) => { const c = cart[m.id]; const out = m.soldOut || units(m) < 1; const p = priceNow(m); return '<div class="li co-i' + (out ? ' off' : '') + '" style="cursor:default"><div class="grow" style="min-width:0"><div class="t ellipsis">' + esc(m.name) + '</div><div class="tiny muted">' + (p < num(m.price) ? '<s>' + fmt(m.price) + '</s> ' : '') + fmt(p) + (out ? ' · sold out' : units(m) < 6 ? ' · ' + units(m) + ' left' : '') + (!out && KC.isBatch(m) && canFinish() ? ' · <button type="button" class="lnk-fin" data-cofin="' + m.id + '">Finished?</button>' : '') + '</div></div>' +
        (c ? '<div class="stepper"><button type="button" data-co="-" data-id="' + m.id + '">−</button><span class="co-q">' + c.qty + '</span><button type="button" data-co="+" data-id="' + m.id + '">+</button></div>' : '<button type="button" class="btn sm" data-co="+" data-id="' + m.id + '"' + (out ? ' disabled' : '') + '>' + ic('plus', 'sm') + 'Add</button>') + '</div>'; }).join('') + '</div>' +
      (n ? '<div class="card pad mt">' + Object.values(cart).map((c) => '<div class="row between small co-l"><span>' + c.qty + ' × ' + esc(c.m.name) + '</span><input class="inp co-note" data-note="' + c.m.id + '" placeholder="Note (no ice…)" value="' + esc(c.note || '') + '"></div>').join('') + '</div>' : ''));
    $('.sf', sh).innerHTML = '<span class="grow b">' + (n ? n + ' item' + (n === 1 ? '' : 's') + ' · ' + F(tot) : 'Tap items to add them') + '</span><button class="btn pri" id="coGo"' + (n ? '' : ' disabled') + '>' + (opt.counter ? ic('wallet') + 'Pay' : ic('check') + 'Send') + '</button>';
    $('#coGo', sh).onclick = () => (opt.counter ? payCounter(cart, sh) : sendOrder(t, cart, sh));
  };
  if (!$('.sf', sh)) { const f = document.createElement('div'); f.className = 'sf'; sh.querySelector('.sheet').appendChild(f); }
  sh.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cocat]'); if (c) { cat = c.dataset.cocat; draw(); return; }
    const fin = e.target.closest('[data-cofin]'); if (fin) { const m = items.find((x) => x.id === fin.dataset.cofin); if (m) finishDish(m).then((ok) => { if (ok) { m.soldOut = true; delete cart[m.id]; draw(); } }); return; }
    const b = e.target.closest('[data-co]'); if (!b) return; const m = items.find((x) => x.id === b.dataset.id); if (!m) return;
    const cur = cart[m.id] || { m, qty: 0 }; cur.qty += b.dataset.co === '+' ? 1 : -1; if (cur.qty <= 0) delete cart[m.id]; else cart[m.id] = cur; draw();
  });
  sh.addEventListener('input', (e) => { if (e.target.id === 'coQ') { q = e.target.value.toLowerCase(); draw(); setTimeout(() => { const i = $('#coQ', sh); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 0); } if (e.target.dataset.note) { const c = cart[e.target.dataset.note]; if (c) c.note = e.target.value; } if (e.target.id === 'coName') K.ui.coName = e.target.value; });
  draw();
}
const ticketLines = (cart) => Object.values(cart).map((c) => ({ menuId: c.m.id, name: c.m.name, qty: c.qty, price: priceNow(c.m), category: c.m.category || '', station: KC.stationOf(c.m, venue()), note: (c.note || '').slice(0, 120) }));
const shortNo = () => ''; // the server gives the number (per business, from 001; bar and kitchen apart)
const tkNo = (o, st) => KC.orderNoText(o, st) || '…';
async function sendOrder(t, cart, sh) {
  const now = new Date().toISOString(); let tab = openTab(t.id);
  if (!tab) { tab = { id: uid('tb_'), tableId: t.id, tableLabel: t.label, status: 'open', openedAt: now, customerName: (K.ui.coName || '').trim(), waiterId: K.me.id, source: 'staff' }; if (!(await save('tabs', tab))) return; K.ui.coName = ''; }
  const lines = ticketLines(cart); const st = {}; lines.forEach((l) => (st[l.station] = { s: 'todo' }));
  const o = { id: uid('ro_'), no: shortNo(), tabId: tab.id, tableId: t.id, tableLabel: t.label, areaId: t.areaId || '', source: 'staff', customerName: tab.customerName || '', waiterIds: [K.me.id], waiterId: K.me.id, status: 'accepted', acceptedAt: now, acceptedBy: K.me.name || '', createdAt: now, by: K.me.name || '', lines, st };
  if (await save('rorders', o)) { closeSheet(); toast('Sent to ' + Object.keys(st).map((k) => STATION[k] || k).join(' & ')); refreshSheets(); scheduleRender(); }
}

/* ================= BILL: pay all, pay some items, split equally; tips, service, loyalty ================= */
/** lines of the tab not yet on a sale */
function dueLines(tab) {
  const paid = {}; (tab.saleIds || []).forEach((sid) => { const s = byId('sales', sid); if (s && s.status !== 'cancelled') (s.lines || []).forEach((l) => { if (l.menuId) { const k = l.menuId + '|' + num(l.unitPrice); paid[k] = (paid[k] || 0) + num(l.qty); } }); });
  return KC.tabLines(tab, K.raw.rorders).map((l) => { const k = l.menuId + '|' + l.price; const left = l.qty - (paid[k] || 0); return Object.assign({}, l, { qty: Math.max(0, left) }); }).filter((l) => l.qty > 0);
}
/** what is still owed on the tab's sales (a split bill in progress) */
const tabOwing = (tab, saved) => (tab.saleIds || []).reduce((a, sid) => { const x = saved && saved.id === sid ? KC.saleTotals(saved) : K.C.saleX[sid]; return a + (x && x.status !== 'cancelled' ? Math.max(0, x.balance) : 0); }, 0); // `saved`: the bill just saved (fresher than a data refresh in flight)
const saleNo = () => { const d = new Date(); return 'S' + String(d.getFullYear()).slice(2) + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(); };
A.tabPay = (el) => billSheet(el.dataset.id);

/* ---------- the bill before payment (pre-bill): printed for the table to check what they had ----------
 * Same printer and design as receipts, titled "BILL · NOT PAID". Items handed back are listed, not charged.
 * After payment, the sale's receipt (PAID) is the final one. Every print is kept on the bill: when, who, the total. */
const tabBillNo = (tab) => 'B-' + String(tab.id).replace(/[^a-z0-9]/gi, '').slice(-5).toUpperCase();
function tabBillSale(tab) {
  const lines = dueLines(tab).map((l) => ({ name: l.name, qty: l.qty, unitPrice: l.price }));
  const svcPct = has('tabsPlus') ? num(S().serviceCharge) : 0; const sub = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  if (svcPct && sub) lines.push({ name: 'Service charge ' + svcPct + '%', qty: 1, unitPrice: Math.round(sub * svcPct / 100) });
  return { no: tabBillNo(tab), date: todayStr(), createdAt: new Date().toISOString(), createdBy: personName(tab.waiterId) || K.me.name || '', customerName: tab.customerName || '', lines, discount: 0, payments: [], status: 'open', delivered: true };
}
const tabBillTotal = (tab) => { const s = tabBillSale(tab); return s.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0) + tabOwing(tab); };
function preBillNote(tab) {
  const ps = tab.billPrints || []; if (!ps.length) return '';
  const last = ps[ps.length - 1]; const changed = Math.round(last.total) !== Math.round(tabBillTotal(tab));
  return '<div class="pb-note' + (changed ? ' warn' : '') + '">' + ic(changed ? 'alert' : 'check', 'sm') + '<span>' + (changed ? '<b>The bill changed since it was printed</b> · <span>print it again for the customer</span>' : '<span>Bill printed</span> ' + (ps.length > 1 ? ps.length + '× · ' : '· ') + esc(last.by || '') + ' ' + new Date(last.at).toTimeString().slice(0, 5) + ' · ' + fmt(last.total)) + '</span></div>';
}
A.tabPreBill = async (el) => {
  const tab = tabById(el.dataset.id); if (!tab || tab.status !== 'open') return;
  const s = tabBillSale(tab); const owing = tabOwing(tab);
  if (!s.lines.length && owing < 0.5) return toast('Nothing on this bill yet', true);
  const copy = (tab.billPrints || []).length + 1; const total = tabBillTotal(tab);
  const returned = (tab.returns || []).map((r) => ({ name: r.name || (menuById(r.menuId) || {}).name || 'Item', qty: num(r.qty), amt: num(r.qty) * num(r.price) }));
  await Printer.printBlocks(Printer.blocks(s, { prebill: { table: tab.tableLabel || 'Counter', returned, owing, copy } })); // print first: the browser allows its print window only straight after the tap
  const t2 = tabById(tab.id) || tab;
  await save('tabs', Object.assign({}, t2, { billPrints: (t2.billPrints || []).concat([{ at: new Date().toISOString(), by: K.me.name || K.info.userLabel || '', total }]).slice(-20) }));
  refreshSheets(); scheduleRender();
};

/* ---------- an item handed back on an open bill: 4 beers ordered, 3 drunk, 1 returned ----------
 * Not opened: off the bill and back on the shelf. Opened or spilled: off the bill, and a loss (stock stays out).
 * Kept on the bill (tab.returns) with who, when and why; only people who take payments can do it. */
const TR_REASONS = ['Customer changed their mind', 'Wrong item served', 'Not good (quality)', 'Too much ordered', 'Other'];
function tabReturnsHTML(tab, compact) {
  const r = (tab && tab.returns) || []; if (!r.length) return '';
  return '<div class="tr-list' + (compact ? ' mb' : ' mt') + '"><div class="tr-h">' + ic('undo', 'sm') + 'Returned — not on the bill</div>' + r.map((x) => '<div class="tr-r"><span><b>' + fmtQ(num(x.qty)) + ' × ' + esc(x.name || (menuById(x.menuId) || {}).name || 'Item') + '</b> <span class="tr-k ' + (x.opened ? 'loss' : 'shelf') + '">' + (x.opened ? 'Opened · loss' : 'Back on the shelf') + '</span></span>' +
    (compact ? '<span class="money faint"><s>' + fmt(num(x.qty) * num(x.price)) + '</s></span>' : '<span class="tiny muted">' + esc([x.reason, x.by, x.at ? new Date(x.at).toTimeString().slice(0, 5) : ''].filter(Boolean).join(' · ')) + '</span>') + '</div>').join('') + '</div>';
}
A.tabReturn = (el) => {
  if (!can('bills')) return toast('Only someone who takes payments can return an item', true);
  const tabId = el.dataset.id; const ui = { q: {}, opened: null };
  const sh = openSheet({ title: 'Return an item', body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="trGo" disabled>Return</button>' });
  const draw = () => {
    const tab = tabById(tabId); if (!tab || tab.status !== 'open') return closeSheet();
    const due = dueLines(tab); const n = Object.values(ui.q).reduce((a, v) => a + v, 0);
    const less = due.reduce((a, l) => a + Math.min(num(ui.q[l.menuId + '|' + l.price]), l.qty) * l.price, 0);
    setSheetBody(sh, '<div class="hint mb"><b>' + esc(tab.tableLabel || 'Counter') + '</b> · <span>Pick what the customer gave back. It comes off the bill.</span></div>' +
      '<div class="card list mb">' + (due.length ? due.map((l) => { const k = l.menuId + '|' + l.price; const v = num(ui.q[k]); return '<div class="li tr-it' + (v ? ' on' : '') + '"><div class="grow"><b>' + esc(l.name) + '</b><div class="tiny muted">' + fmtQ(l.qty) + ' on the bill · ' + fmt(l.price) + ' each</div></div><span class="ns-stp' + (v ? '' : ' off') + '"><button type="button" data-trk="' + esc(k) + '" data-d="-1" aria-label="One less"' + (v ? '' : ' disabled') + '>−</button><b>' + fmtQ(v) + '</b><button type="button" data-trk="' + esc(k) + '" data-d="1" data-max="' + l.qty + '" aria-label="One more"' + (v >= l.qty ? ' disabled' : '') + '>+</button></span></div>'; }).join('') : '<div class="empty small">Nothing left on this bill.</div>') + '</div>' +
      '<div class="pay-lbl">Was it opened?</div><div class="tr-ch">' +
        '<button type="button" class="tr-opt' + (ui.opened === false ? ' on' : '') + '" data-tro="0">' + ic('stock', 'sm') + '<span><b>Not opened</b><small>Goes back on the shelf — stock goes up</small></span></button>' +
        '<button type="button" class="tr-opt loss' + (ui.opened === true ? ' on' : '') + '" data-tro="1">' + ic('alert', 'sm') + '<span><b>Opened or spilled</b><small>Cannot be sold again — counted as a loss</small></span></button></div>' +
      '<div class="grid2 mt">' + field('Why', sel('trWhy', TR_REASONS, ui.why || TR_REASONS[0], 'id="trWhy"')) + field('Note (optional)', inp('trNote', ui.note || '', 'id="trNote" autocomplete="off"')) + '</div>' +
      (n ? '<div class="alert info mt">' + ic('wallet', 'sm') + '<div>The bill goes down by <b class="money">' + F(less) + '</b> · ' + fmtQ(n) + ' item' + (n === 1 ? '' : 's') + (ui.opened === true ? ' recorded as a loss' : ui.opened === false ? ' back in stock' : '') + '</div></div>' : ''));
    const go = $('#trGo', sh); go.disabled = !n || ui.opened === null; go.innerHTML = ic('undo', 'sm') + (n ? 'Return ' + fmtQ(n) + ' item' + (n === 1 ? '' : 's') : 'Return');
  };
  sh.addEventListener('click', (e) => {
    const b = e.target.closest('[data-trk]'); if (b) { const k = b.dataset.trk; ui.q[k] = Math.max(0, Math.min(num(ui.q[k]) + num(b.dataset.d), b.dataset.max ? num(b.dataset.max) : Infinity)); draw(); return; }
    const o = e.target.closest('[data-tro]'); if (o) { ui.opened = o.dataset.tro === '1'; draw(); }
  });
  sh.addEventListener('input', (e) => { if (e.target.id === 'trNote') ui.note = e.target.value; });
  sh.addEventListener('change', (e) => { if (e.target.id === 'trWhy') ui.why = e.target.value; });
  $('#trGo', sh).onclick = async () => {
    const tab = tabById(tabId); if (!tab) return; const due = dueLines(tab); const now = new Date().toISOString(); const loc = tab.locationId || K.loc || 'main';
    const add = due.map((l) => ({ l, q: Math.min(num(ui.q[l.menuId + '|' + l.price]), l.qty) })).filter((x) => x.q > 0)
      .map(({ l, q }) => ({ id: uid('tr_'), menuId: l.menuId, name: l.name, price: l.price, qty: q, opened: !!ui.opened, reason: ui.why || TR_REASONS[0], note: String(ui.note || '').trim(), at: now, by: K.me.name || K.info.userLabel || '', byId: K.me.id || '', loc }));
    if (!add.length || ui.opened === null) return;
    $('#trGo', sh).disabled = true;
    if (!(await save('tabs', Object.assign({}, tab, { returns: (tab.returns || []).concat(add) })))) { $('#trGo', sh).disabled = false; return; }
    if (ui.opened) { // opened: what the menu item uses is written off as a loss
      for (const r of add) for (const u of KC.saleUses(menuById(r.menuId))) {
        let left = num(u.qty) * r.qty, j = 0; if (!(left > 0)) continue; const lots = lossLots(u.productId, loc);
        for (const lt of lots) { if (left <= 1e-9) break; const av = Math.max(0, (K.C.lotX[lt.id].byLoc || {})[loc] || 0); const take = Math.min(av, left); if (take <= 0) continue; await save('adjustments', { id: 'a_tr_' + r.id + '_' + u.productId + '_' + j++, date: todayStr(), productId: u.productId, lotId: lt.id, qty: -Math.round(take * 10000) / 10000, locationId: loc, reason: 'Opened, then returned at the bar', cause: 'barReturn', notes: (tab.tableLabel || 'Counter') + ' · ' + r.name + ' · ' + r.reason + (r.note ? ' · ' + r.note : ''), tabId: tab.id, byId: K.me.id || '', by: K.me.name || '' }); left -= take; }
        if (left > 1e-9 && lots[0]) await save('adjustments', { id: 'a_tr_' + r.id + '_' + u.productId + '_' + j++, date: todayStr(), productId: u.productId, lotId: lots[0].id, qty: -Math.round(left * 10000) / 10000, locationId: loc, reason: 'Opened, then returned at the bar', cause: 'barReturn', notes: (tab.tableLabel || 'Counter') + ' · ' + r.name, tabId: tab.id, byId: K.me.id || '', by: K.me.name || '' });
      }
    }
    recompute(); closeSheet();
    const t2 = tabById(tabId); const n = add.reduce((a, r) => a + r.qty, 0);
    toast(fmtQ(n) + ' item' + (n === 1 ? '' : 's') + ' returned' + (ui.opened ? ' · counted as a loss' : ' · back on the shelf'));
    if (t2 && !dueLines(t2).length && tabOwing(t2) < 0.5) await closeTabIfDone(tabId, null, null); // nothing left to pay: the table is free
    else { refreshSheets(); scheduleRender(); }
  };
  draw();
};
function billSheet(tabId) {
  const tab0 = (K.raw.tabs || []).find((x) => x.id === tabId); if (!tab0) return;
  const svcPct = has('tabsPlus') ? num(S().serviceCharge) : 0; const loyal = has('loyalty') && S().loyaltyOn;
  // who ordered (from the QR menu, or typed by the waiter): name and phone are filled in for the payment
  const who = (() => { const os = tabOrders(tab0).slice().reverse(); const o = os.find((x) => x.customerPhone) || os.find((x) => x.customerName) || {};
    return { name: tab0.customerName || o.customerName || '', phone: tab0.customerPhone || o.customerPhone || '' }; })();
  const known = who.phone && typeof custByPhone === 'function' ? custByPhone(who.phone) : null; // already a customer: theirs
  const ui = { pick: null, split: 1, cust: has('loyalty') && S().loyaltyOn ? known : null, spend: 0, tip: 0, qc: { name: (known && known.name) || who.name, phone: who.phone } };
  const sh = openSheet({ title: 'Bill · ' + (tab0.tableLabel || 'Counter'), wide: true, body: '' });
  sh.classList.add('bill-sheet');
  if (!$('.sf', sh)) { const f = document.createElement('div'); f.className = 'sf'; sh.querySelector('.sheet').appendChild(f); }
  sh._refresh = () => {
    const tab = (K.raw.tabs || []).find((x) => x.id === tabId); if (!tab || tab.status !== 'open') return closeSheet();
    const owing = tabOwing(tab); const open = (tab.saleIds || []).map((id) => byId('sales', id)).find((s) => s && K.C.saleX[s.id] && K.C.saleX[s.id].balance > 0.5 && s.status !== 'cancelled');
    const due = dueLines(tab); const pickOn = ui.pick && has('tabsPlus');
    const chosen = due.map((l) => Object.assign({}, l, { qty: pickOn ? Math.min(l.qty, num(ui.pick[l.menuId + '|' + l.price] || 0)) : l.qty })).filter((l) => l.qty > 0);
    const sub = chosen.reduce((a, l) => a + l.qty * l.price, 0); const svc = Math.round(sub * svcPct / 100);
    const pts = ui.cust ? KC.loyaltyPoints(K.raw, ui.cust.id) : 0; const spend = Math.min(num(ui.spend), pts); const spendVal = Math.round(spend * (num(S().pointValue) || 10));
    const total = Math.max(0, sub + svc - spendVal);
    if (open) { // a split bill in progress: take the next payment on it
      setSheetBody(sh, '<div class="alert info mb">Bill ' + esc(open.no) + ': ' + F(K.C.saleX[open.id].net) + ' · paid ' + F(K.C.saleX[open.id].paid) + ' · <b>still ' + F(K.C.saleX[open.id].balance) + '</b></div>' + payFields(Math.round(ui.split > 1 ? Math.min(K.C.saleX[open.id].balance, K.C.saleX[open.id].net / ui.split) : K.C.saleX[open.id].balance), { kind: 'sale', where: 'resto' }));
      syncPayCharges(sh);
      $('.sf', sh).innerHTML = '<button class="btn grow" data-a="sheetClose">Later</button><button class="btn pri grow" id="bpGo">' + ic('check') + 'Record payment</button>';
      $('#bpGo', sh).onclick = async () => { const p = readPayment(formVals(sh), 'sale'); if (p === false) return; if (!p) return toast('Enter the amount', true); const s = byId('sales', open.id); const n = Object.assign({}, s, { payments: (s.payments || []).concat([p]) }); if (await save('sales', n)) { recompute(); await closeTabIfDone(tabId, n.id, n); } };
      return;
    }
    setSheetBody(sh,
      (has('tabsPlus') ? '<div class="seg mb"><button type="button" class="' + (!pickOn ? 'on' : '') + '" data-bm="all">Whole bill</button><button type="button" class="' + (pickOn ? 'on' : '') + '" data-bm="pick">Pay some items</button></div>' : '') +
      '<div class="card pad mb">' + tabReturnsHTML(tab, true) + due.map((l) => { const k = l.menuId + '|' + l.price; return '<div class="row between small bl-l"><span>' + (pickOn ? '<span class="stepper sm"><button type="button" data-pk="-" data-k="' + esc(k) + '">−</button><span>' + num(ui.pick[k] || 0) + '/' + l.qty + '</span><button type="button" data-pk="+" data-k="' + esc(k) + '" data-max="' + l.qty + '">+</button></span> ' : fmt(l.qty) + ' × ') + esc(l.name) + '</span><span class="money">' + fmt(l.qty * l.price) + '</span></div>'; }).join('') +
        '<div class="bl-t"><div class="row between"><span>Items</span><span class="money">' + F(sub) + '</span></div>' + (svc ? '<div class="row between"><span>Service ' + svcPct + '%</span><span class="money">' + F(svc) + '</span></div>' : '') + (spendVal ? '<div class="row between"><span>Points (' + fmt(spend) + ')</span><span class="money">−' + F(spendVal) + '</span></div>' : '') + '<div class="row between' + (ui.tip ? '' : ' hide') + '" id="bTipRow"><span>Tip</span><span class="money" id="bTip">' + F(ui.tip) + '</span></div><div class="row between b"><span>To pay</span><span class="money" style="font-size:14.5px" id="bTot">' + F(total + ui.tip) + '</span></div></div></div>' +
      (loyal ? '<div class="card pad mb"><div class="row between"><b>Loyalty</b>' + (ui.cust ? '<span class="small">' + esc(ui.cust.name) + ' · <b>' + fmt(pts) + '</b> points</span>' : '') + '</div><div class="row mt">' + inp('lyQ', '', 'placeholder="Customer phone or name" id="lyQ"') + '<button type="button" class="btn sm" data-a="lyFind">Find</button></div>' + (ui.cust && pts ? field('Use points (1 point = ' + fmt(num(S().pointValue) || 10) + ')', inp('lySpend', ui.spend || '', 'inputmode="numeric" id="lySpend"')) : '') + (ui.cust ? '<div class="hint">Earns ' + fmt(Math.floor(total / (num(S().loyaltyPer) || 1000))) + ' points on this bill</div>' : '') + '</div>' : '') +
      tipPicker(total, ui.tip) +
      (has('tabsPlus') || can('discount') ? '<div class="bl-row">' + (has('tabsPlus') ? field('Split', sel('split', [1, 2, 3, 4, 5, 6, 8, 10].map((n) => [n, n === 1 ? 'No split' : n + ' people']), ui.split, 'id="bSplit"')) : '') + (can('discount') ? field('Discount', inp('disc', ui.disc || '', 'inputmode="numeric" placeholder="0"')) : '') + '</div>' : '') +
      (has('tabsPlus') ? (ui.split > 1 ? '<div class="alert info mb">Each pays <b>' + F(Math.ceil((total + ui.tip) / ui.split)) + '</b>. Take the first payment now, the others one by one.</div>' : '') : '') +
      (loyal ? '' : custQuick(ui.qc.name, ui.qc.phone)) +
      (tab.deposit && num(tab.deposit.amount) > 0 && !tab.depositUsed ? '<div class="alert ok mb">Deposit from the reservation: ' + F(tab.deposit.amount) + ' (' + esc(tab.deposit.method || 'Cash') + ') — counted in this bill.</div>' : '') +
      payFields(Math.max(0, Math.round((ui.split > 1 ? Math.ceil((total + ui.tip) / ui.split) : total + ui.tip) - (tab.deposit && !tab.depositUsed ? num(tab.deposit.amount) : 0))), { kind: 'sale', where: 'resto', phone: ui.qc.phone || who.phone }));
    sh._total = total; sh._dep = tab.deposit && !tab.depositUsed ? num(tab.deposit.amount) : 0;
    syncPayCharges(sh);
    $('.sf', sh).innerHTML = '<button class="btn grow" data-a="sheetClose">Later</button><button class="btn" data-a="tabPreBill" data-id="' + tab.id + '" title="Print the bill for the customer to check (not paid)">' + ic('sales', 'sm') + '<span class="hide-sm">Print bill</span></button><button class="btn pri grow" id="bpGo"' + (chosen.length ? '' : ' disabled') + '>' + ic('check') + 'Take payment</button>';
    $('#bpGo', sh).onclick = async () => { const done = await paySale(tab, chosen, { svc, spend, spendVal, cust: ui.cust, total }); if (done) { ui.pick = null; ui.spend = 0; ui.tip = 0; if (K.sheets.includes(sh)) sh._refresh(); } }; // the rest: whole bill again
  };
  sh.addEventListener('click', async (e) => {
    const m = e.target.closest('[data-bm]'); if (m) { ui.pick = m.dataset.bm === 'pick' ? {} : null; sh._refresh(); return; }
    const p = e.target.closest('[data-pk]'); if (p) { const k = p.dataset.k; const v = num(ui.pick[k] || 0) + (p.dataset.pk === '+' ? 1 : -1); ui.pick[k] = Math.max(0, Math.min(v, num(p.dataset.max || v))); sh._refresh(); return; }
    if (e.target.closest('[data-a=lyFind]')) { const qv = ($('#lyQ', sh).value || '').trim().toLowerCase(); if (!qv) return; let c = K.raw.customers.find((x) => (x.phone || '').replace(/\D/g, '').endsWith(qv.replace(/\D/g, '')) && qv.replace(/\D/g, '').length >= 6) || K.raw.customers.find((x) => (x.name || '').toLowerCase().includes(qv));
      if (!c && /\d{8,}/.test(qv.replace(/\D/g, '')) && can('customers')) { c = { id: uid('c_'), name: 'Customer ' + qv.slice(-4), phone: qv, type: 'Retail' }; await save('customers', c); toast('New loyalty customer added'); }
      ui.cust = c || null; if (!c) toast('No customer found', true); sh._refresh(); }
  });
  sh.addEventListener('input', (e) => {
    if (e.target.name === 'disc') { ui.disc = e.target.value; return; } // kept when the bill redraws (split, tip)
    if (e.target.name === 'qcName' || e.target.name === 'qcPhone') { ui.qc = { name: ($('[name=qcName]', sh) || {}).value, phone: ($('[name=qcPhone]', sh) || {}).value }; return; }
    if (e.target.name !== 'tip' || sh._total === undefined) return; // a tip: the amount to pay follows
    ui.tip = tipOf(sh); const all = sh._total + ui.tip; const r = $('#bTipRow', sh); if (r) { r.classList.toggle('hide', !ui.tip); $('#bTip', sh).textContent = F(ui.tip); $('#bTot', sh).textContent = F(all); }
    const pa = $('#payAmount', sh); if (pa) { pa.value = Math.max(0, Math.round((ui.split > 1 ? Math.ceil(all / ui.split) : all) - sh._dep)); const fe = $('#payFee', sh); if (fe) fe.dataset.auto = '1'; syncPayCharges(sh); }
  });
  sh.addEventListener('change', (e) => { if (e.target.id === 'bSplit') { ui.split = num(e.target.value) || 1; sh._refresh(); } if (e.target.id === 'lySpend') { ui.spend = num(e.target.value); sh._refresh(); } });
  sh._refresh();
}
async function paySale(tab, chosen, o) {
  const sh = K.sheets[K.sheets.length - 1]; const v = formVals(sh);
  const p = readPayment(v, 'sale'); if (p === false) return;
  const tip = tipsOn() ? Math.max(0, Math.round(num(v.tip))) : 0; const disc = can('discount') ? Math.max(0, num(v.disc)) : 0;
  const lines = chosen.map((l) => { const m = menuById(l.menuId) || { uses: [] }; return { productId: 'm:' + l.menuId, menuId: l.menuId, name: l.name, qty: l.qty, unitPrice: l.price, category: l.category || m.category || 'Menu', alloc: KC.allocMenu(K.C, K.raw.lots, m, l.qty, K.loc) }; });
  if (o.svc) lines.push({ productId: 'svc', name: 'Service charge', qty: 1, unitPrice: o.svc, category: 'Service', alloc: [] });
  const now = new Date(); const payments = [];
  if (tab.deposit && num(tab.deposit.amount) > 0 && !tab.depositUsed) payments.push({ id: uid('p_'), date: tab.deposit.date || todayStr(), method: tab.deposit.method || 'Cash', amount: num(tab.deposit.amount), fee: 0, ref: 'Reservation deposit', by: tab.deposit.by || '' });
  if (p) payments.push(p);
  let cust = o.cust; const qc = !cust ? await quickCustomer(v) : null; if (qc && qc.cu) cust = qc.cu; // the bill's name / phone fields
  const sale = { id: uid('s_'), no: saleNo(), date: todayStr(), createdAt: now.toISOString(), status: 'open', createdBy: K.me.name || '', createdById: K.me.id || '', customerId: cust ? cust.id : null, customerName: cust ? cust.name : (qc && qc.name !== 'Walk-in customer' && qc.name) || tab.customerName || (tab.tableLabel ? (/^table\b/i.test(tab.tableLabel) ? '' : 'Table ') + tab.tableLabel : 'Counter'), noName: !cust && !((qc && qc.name !== 'Walk-in customer' && qc.name) || tab.customerName) || undefined, customerPhone: cust ? cust.phone || '' : (qc && qc.phone) || '',
    lines, discount: disc + num(o.spendVal), payments, locationId: K.loc, delivered: true, source: 'resto', tabId: tab.id, tableLabel: tab.tableLabel || '', waiterId: tab.waiterId || K.me.id };
  if (tip) Object.assign(sale, { tip }, tipStaff(tab.waiterId || K.me.id));
  if (cust && has('loyalty') && S().loyaltyOn) sale.loyalty = { earn: Math.floor(Math.max(0, o.total - disc) / (num(S().loyaltyPer) || 1000)), spend: num(o.spend) };
  const t = KC.saleTotals(sale); if (!payments.length && !(await confirmBox('No payment entered. Keep this bill unpaid (the customer owes ' + F(t.due) + ')?', 'Keep unpaid'))) return;
  if (typeof applySaleTxnId === 'function') applySaleTxnId(sale, true);
  if (!(await save('sales', sale))) return;
  Printer.auto(sale); // paid: the receipt prints on its own
  const n = Object.assign({}, tab, { saleIds: (tab.saleIds || []).concat([sale.id]) }); if (payments.some((x) => x.ref === 'Reservation deposit')) n.depositUsed = true;
  await save('tabs', n); recompute(); await closeTabIfDone(tab.id, sale.id, sale); return true;
}
async function closeTabIfDone(tabId, saleId, saved) {
  const tab = (K.raw.tabs || []).find((x) => x.id === tabId); if (!tab || tab.status !== 'open') return;
  if (!dueLines(tab).length && tabOwing(tab, saved) < 0.5) {
    await save('tabs', Object.assign({}, tab, { status: 'paid', closedAt: new Date().toISOString(), closedBy: K.me.name || '' }));
    (K.raw.rorders || []).filter((o) => o.tabId === tabId && ['new', 'accepted', 'ready'].includes(o.status)).forEach((o) => save('rorders', Object.assign({}, o, { status: o.status === 'new' ? 'rejected' : 'served', servedLoc: o.servedLoc || K.loc || 'main', servedBy: o.servedBy || K.me.name || '', servedAt: o.servedAt || new Date().toISOString(), rejectReason: o.status === 'new' ? 'Bill closed' : o.rejectReason })));
    const t = (K.raw.tables || []).find((x) => x.id === tab.tableId); if (t && t.call) { const c = Object.assign({}, t); delete c.call; save('tables', c); }
    while (K.sheets.length) closeSheet(); toast('Paid · ' + (tab.tableLabel || 'counter') + ' is free'); scheduleRender();
    if (saleId && typeof openSale === 'function') setTimeout(() => openSale(saleId), 300); // receipt: print or WhatsApp
  } else { refreshSheets(); scheduleRender(); toast('Payment recorded'); }
}
/* the counter (pay-first): pay now, then the ticket goes to the bar / kitchen */
function payCounter(cart, sh0) {
  const lines0 = ticketLines(cart); const total = lines0.reduce((a, l) => a + l.qty * l.price, 0);
  const sh = openSheet({ title: 'Counter sale · ' + F(total), body: tipPicker(total, 0) + payFields(total, { kind: 'sale', where: 'resto' }) + custQuick('', ''), foot: '<button class="btn grow" data-a="sheetClose">Back</button><button class="btn pri grow" id="cpGo">' + ic('check') + 'Paid · send</button>' });
  syncPayCharges(sh);
  sh.addEventListener('input', (e) => { if (e.target.name !== 'tip') return; const pa = $('#payAmount', sh); pa.value = total + tipOf(sh); const fe = $('#payFee', sh); if (fe) fe.dataset.auto = '1'; syncPayCharges(sh); });
  $('#cpGo', sh).onclick = async () => {
    const v = formVals(sh); const tip = tipsOn() ? tipOf(sh) : 0; const qc = await quickCustomer(v);
    const p = readPayment(v, 'sale'); if (p === false) return; if (!p) return toast('Enter the amount', true);
    const now = new Date().toISOString(); const tab = { id: uid('tb_'), tableId: '', tableLabel: 'Counter', status: 'open', openedAt: now, waiterId: K.me.id, source: 'counter' };
    const st = {}; lines0.forEach((l) => (st[l.station] = { s: 'todo' }));
    const o = { id: uid('ro_'), no: shortNo(), tabId: tab.id, tableId: '', tableLabel: 'Counter', source: 'counter', waiterIds: [K.me.id], waiterId: K.me.id, status: 'accepted', acceptedAt: now, createdAt: now, by: K.me.name || '', lines: lines0, st, paid: true };
    if (!(await save('tabs', tab)) || !(await save('rorders', o))) return;
    const lines = lines0.map((l) => { const m = menuById(l.menuId) || { uses: [] }; return { productId: 'm:' + l.menuId, menuId: l.menuId, name: l.name, qty: l.qty, unitPrice: l.price, category: l.category || 'Menu', alloc: KC.allocMenu(K.C, K.raw.lots, m, l.qty, K.loc) }; });
    const sale = { id: uid('s_'), no: saleNo(), date: todayStr(), createdAt: now, status: 'open', createdBy: K.me.name || '', createdById: K.me.id || '', customerId: qc && qc.cu ? qc.cu.id : null, customerName: qc ? (qc.cu ? qc.cu.name : qc.name) : 'Counter', noName: !(qc && (qc.cu || (qc.name && qc.name !== 'Walk-in customer'))) || undefined, customerPhone: qc ? (qc.cu ? qc.cu.phone || '' : qc.phone) : '', lines, discount: 0, payments: [p], locationId: K.loc, delivered: true, source: 'resto', tabId: tab.id, tableLabel: 'Counter', waiterId: K.me.id };
    if (tip) Object.assign(sale, { tip }, tipStaff(K.me.id));
    if (typeof applySaleTxnId === 'function') applySaleTxnId(sale, true);
    if (!(await save('sales', sale))) return;
    await save('tabs', Object.assign({}, tab, { saleIds: [sale.id], status: 'paid', closedAt: now }));
    Printer.auto(sale);
    while (K.sheets.length) closeSheet(); toast('Paid · order sent to the ' + (stations().length === 1 ? STATION[stations()[0]].toLowerCase() : 'bar and kitchen')); scheduleRender();
  };
}

/* ---------- move, merge, print (tabsPlus) ---------- */
A.tabMore = (el) => {
  const tab = (K.raw.tabs || []).find((x) => x.id === el.dataset.id); if (!tab) return;
  const free = rTables().filter((t) => !openTab(t.id)); const others = (K.raw.tabs || []).filter((x) => x.status === 'open' && x.id !== tab.id && x.tableId);
  const sh = openSheet({ title: tab.tableLabel + ' · more', body: '<div class="col">' + field('Move to a free table', sel('mv', [['', 'Choose…']].concat(free.map((t) => [t.id, t.label])), '')) + field('Merge another table into this bill', sel('mg', [['', 'Choose…']].concat(others.map((x) => [x.id, x.tableLabel + ' · ' + fmt(tabDue(x))])), '')) + '<button type="button" class="btn" data-a="tabPrint" data-id="' + tab.id + '">' + ic('dl') + 'Print the bill</button></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Close</button><button class="btn pri grow" id="tmGo">Apply</button>' });
  $('#tmGo', sh).onclick = async () => {
    const v = formVals(sh);
    if (v.mv) { const t = rTables().find((x) => x.id === v.mv); await save('tabs', Object.assign({}, tab, { tableId: t.id, tableLabel: t.label })); for (const o of (K.raw.rorders || []).filter((x) => x.tabId === tab.id)) await save('rorders', Object.assign({}, o, { tableId: t.id, tableLabel: t.label })); toast('Moved to ' + t.label); }
    if (v.mg) { const b = (K.raw.tabs || []).find((x) => x.id === v.mg); for (const o of (K.raw.rorders || []).filter((x) => x.tabId === b.id)) await save('rorders', Object.assign({}, o, { tabId: tab.id })); await save('tabs', Object.assign({}, b, { status: 'merged', mergedInto: tab.id, closedAt: new Date().toISOString() })); toast(b.tableLabel + ' merged into this bill'); }
    while (K.sheets.length) closeSheet(); scheduleRender();
  };
};
A.tabPrint = (el) => A.tabPreBill(el);

/* ================= TABLES & AREAS set-up, QR codes ================= */
A.floorSetup = async () => {
  await ensureMenuKey();
  const sh = openSheet({ title: 'Tables & areas', wide: true, body: '' });
  sh._refresh = () => {
    const lim = planMax('maxTables'); const n = rTables().length;
    setSheetBody(sh, '<div class="row wrap mb"><button class="btn pri" data-a="tblEdit">' + ic('plus') + 'Add a table</button><button class="btn" data-a="tblMany">' + ic('plus') + 'Add several</button><button class="btn" data-a="areaEdit">' + ic('plus') + 'Add an area</button><button class="btn" data-a="qrPrint">' + ic('dl') + 'Print QR codes</button></div>' +
      (lim ? '<div class="hint mb">' + n + ' of ' + lim + ' tables in your plan.</div>' : '') +
      (rAreas().length ? '<h3 class="mb">Areas</h3><div class="card list mb">' + rAreas().map((a) => '<div class="li" data-a="areaEdit" data-id="' + a.id + '"><div class="grow"><div class="t">' + esc(a.name) + '</div><div class="tiny muted">' + ((a.waiterIds || []).map(personName).filter(Boolean).join(', ') || 'Any waiter') + ' · ' + rTables().filter((t) => t.areaId === a.id).length + ' tables</div></div>' + ic('edit', 'sm') + '</div>').join('') + '</div>' : '') +
      '<h3 class="mb">Tables</h3><div class="card list">' + (rTables().map((t) => '<div class="li" data-a="tblEdit" data-id="' + t.id + '"><div class="av">' + esc(String(t.label).slice(0, 3)) + '</div><div class="grow"><div class="t">' + esc(t.label) + '</div><div class="tiny muted">' + [areaName(t.areaId), fmt(num(t.seats)) + ' seats', t.waiterId ? personName(t.waiterId) : ''].filter(Boolean).join(' · ') + '</div></div>' + ic('edit', 'sm') + '</div>').join('') || '<div class="empty small">No tables yet.</div>') + '</div>');
  };
  sh._refresh();
};
A.areaEdit = (el) => {
  const id = el.dataset.id; const a = id ? rAreas().find((x) => x.id === id) : { waiterIds: [] }; const ps = people();
  const sh = openSheet({ title: id ? 'Edit area' : 'New area', body: '<div class="col">' + field('Name', inp('name', a.name, 'placeholder="e.g. Terrace, VIP, Bar counter"')) + '<div class="lbl-t">Waiters for this area <span class="hint">(they get its orders; none = everyone)</span></div><div class="perm-grid">' + ps.map((p) => '<label class="check"><input type="checkbox" name="w_' + p.id + '"' + ((a.waiterIds || []).includes(p.id) ? ' checked' : '') + '> ' + esc(p.name) + '</label>').join('') + '</div></div>',
    foot: (id ? '<button class="btn danger" id="arDel">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="arGo">Save</button>' });
  $('#arGo', sh).onclick = async () => { const v = formVals(sh); if (!(v.name || '').trim()) return toast('Type a name', true); const w = ps.filter((p) => v['w_' + p.id]).map((p) => p.id); if (await save('areas', Object.assign({}, a, { id: id || uid('ar_'), name: v.name.trim(), waiterIds: w }))) { closeSheet(); refreshSheets(); } };
  if (id) $('#arDel', sh).onclick = async () => { if (rTables().some((t) => t.areaId === id)) return toast('Move its tables to another area first', true); if (await confirmBox('Delete ' + a.name + '?', 'Delete', true)) { await remove('areas', id); closeSheet(); refreshSheets(); } };
};
A.tblEdit = (el) => {
  const id = el.dataset.id; const t = id ? (K.raw.tables || []).find((x) => x.id === id) : { seats: 4, areaId: K.ui.floorArea || '' };
  const sh = openSheet({ title: id ? 'Edit ' + t.label : 'New table', body: '<div class="col"><div class="grid2">' + field('Label', inp('label', t.label, 'placeholder="e.g. T4, VIP 2"')) + field('Seats', inp('seats', t.seats, 'inputmode="numeric"')) + '</div>' + field('Area', sel('areaId', [['', 'No area']].concat(rAreas().map((a) => [a.id, a.name])), t.areaId)) + field('Its own waiter (optional)', sel('waiterId', [['', 'The area\'s waiters']].concat(people().map((p) => [p.id, p.name])), t.waiterId || '')) +
      (id && t.token && S().menuKey ? '<div class="hint">QR link: <a href="' + esc(tableLink(t)) + '" target="_blank" rel="noopener">' + esc(tableLink(t)) + '</a></div><button type="button" class="btn sm" data-a="tblNewQr" data-id="' + id + '">New QR code (the old one stops working)</button>' : '') + '</div>',
    foot: (id ? '<button class="btn danger" id="tbDel" title="Remove">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="tbGo">Save</button>' });
  $('#tbGo', sh).onclick = async () => { const v = formVals(sh); const label = (v.label || '').trim(); if (!label) return toast('Type a label', true); if (rTables().some((x) => x.id !== id && x.label.toLowerCase() === label.toLowerCase())) return toast('There is already a table ' + label, true); if (await save('tables', Object.assign({}, t, { id: id || uid('tbl_'), label, seats: num(v.seats) || 0, areaId: v.areaId, waiterId: v.waiterId, token: t.token || tokenId() }))) { closeSheet(); refreshSheets(); scheduleRender(); } };
  if (id) $('#tbDel', sh).onclick = async () => { if (openTab(id)) return toast('Close its bill first', true); if (await confirmBox('Remove table ' + t.label + '? Its QR code stops working.', 'Remove', true)) { await save('tables', Object.assign({}, t, { archived: true })); closeSheet(); refreshSheets(); } };
};
A.tblNewQr = async (el) => { const t = (K.raw.tables || []).find((x) => x.id === el.dataset.id); if (t && await confirmBox('Make a new QR code for ' + t.label + '? Print it again: the old one stops working.', 'New code')) { await save('tables', Object.assign({}, t, { token: tokenId() })); closeSheet(); toast('New QR code ready to print'); } };
A.tblMany = () => {
  const sh = openSheet({ title: 'Add several tables', body: '<div class="col"><div class="grid2">' + field('Label start', inp('pre', 'T', 'placeholder="T"')) + field('How many', inp('n', 10, 'inputmode="numeric"')) + field('First number', inp('from', rTables().length + 1, 'inputmode="numeric"')) + field('Seats each', inp('seats', 4, 'inputmode="numeric"')) + '</div>' + field('Area', sel('areaId', [['', 'No area']].concat(rAreas().map((a) => [a.id, a.name])), '')) + '</div>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="tmGo">Add</button>' });
  $('#tmGo', sh).onclick = async () => { const v = formVals(sh); const n = Math.min(100, Math.max(1, num(v.n))); const from = num(v.from) || 1; let made = 0;
    for (let i = 0; i < n; i++) { const label = (v.pre || '') + (from + i); if (rTables().some((x) => x.label.toLowerCase() === label.toLowerCase())) continue; if (!(await save('tables', { id: uid('tbl_'), label, seats: num(v.seats) || 0, areaId: v.areaId, token: tokenId() }))) break; made++; }
    closeSheet(); refreshSheets(); scheduleRender(); toast(made + ' table' + (made === 1 ? '' : 's') + ' added'); };
};
/* QR codes: one card per table, ready to print and stick on the tables */
function loadScript(src) { return new Promise((ok, no) => { if ([...document.scripts].some((s) => s.src === src)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load the QR tool — check the internet')); document.head.appendChild(s); }); }
A.qrPrint = async () => {
  await ensureMenuKey(); const ts = rTables(); if (!ts.length) return toast('Add tables first', true);
  try { await loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'); } catch (e) { return toast(e.message, true); }
  const card = (t) => { const q = qrcode(0, 'M'); q.addData(tableLink(t)); q.make(); return '<div class="c"><div class="b">' + esc(S().businessName) + '</div><img src="' + q.createDataURL(6, 8) + '" alt=""><div class="t">' + esc(t.label) + '</div><div class="s">Scan to see the menu and order</div></div>'; };
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the QR codes', true);
  w.document.write('<!doctype html><meta charset="utf-8"><title>QR codes</title><style>body{font-family:system-ui;margin:12px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}.c{border:1px dashed #aaa;border-radius:12px;padding:14px;text-align:center;break-inside:avoid}.c img{width:170px;height:170px}.b{font-weight:600;font-size:13px}.t{font-size:26px;font-weight:700;margin-top:4px}.s{font-size:12px;color:#555}@media print{.c{border-color:#ccc}}</style><div class="g">' + ts.map(card).join('') + '</div><script>setTimeout(()=>print(),300)<\/script>');
  w.document.close();
};
/* one big QR code for the menu link — for the door, the counter or the bar */
A.qrMenuPrint = async () => {
  await ensureMenuKey();
  try { await loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'); } catch (e) { return toast(e.message, true); }
  const q = qrcode(0, 'M'); q.addData(menuLink()); q.make(); const pickOn = menuOrdersOn() && S().pickTable !== false;
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the QR code', true);
  w.document.write('<!doctype html><meta charset="utf-8"><title>Menu QR</title><style>body{font-family:system-ui;margin:0;display:grid;place-items:center;min-height:100vh;text-align:center}.b{font-size:28px;font-weight:700}.s{font-size:18px;color:#444;margin-top:8px}img{width:320px;height:320px;margin-top:16px}.u{font-size:13px;color:#777;margin-top:8px}</style><div><div class="b">' + esc(S().businessName) + '</div><img src="' + q.createDataURL(8, 8) + '" alt=""><div class="s">' + (pickOn ? 'Scan to see the menu and order from your table' : 'Scan to see the menu') + '</div><div class="u">' + esc(menuLink()) + '</div></div><script>setTimeout(()=>print(),300)<\/script>');
  w.document.close();
};

/* ================= MENU ================= */
VIEWS.menu = {
  render() {
    if (!Drinks.ready()) Drinks.load().then(() => scheduleRender()).catch(() => {}); // photos for drinks added before the catalog had them
    const items = rMenu(); const cats = [...new Set((S().menuCats || []).concat(items.map((m) => m.category || 'Other')))]; const cur = K.ui.mnCat || ''; const q = (K.ui.mnQ || '').toLowerCase();
    const list = items.filter((m) => (!cur || (m.category || 'Other') === cur) && (!q || m.name.toLowerCase().includes(q))).sort((a, b) => cats.indexOf(a.category) - cats.indexOf(b.category) || a.name.localeCompare(b.name));
    const kind = { plain: '', stock: 'From stock', portion: 'Glass / shot', recipe: 'Recipe' };
    // the same drink twice (same name, or the same stock item sold the same way): flagged, to delete the extra one
    const keyOf = (m) => { const u = stockUse(m); return u ? 's:' + u.productId + ':' + num(u.qty) : 'n:' + String(m.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
    const seen = {}; items.forEach((m) => { const k = keyOf(m); seen[k] = (seen[k] || 0) + 1; const n = 'n:' + String(m.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); if (k !== n) seen[n] = (seen[n] || 0) + 1; });
    const twice = (m) => seen[keyOf(m)] > 1 || seen['n:' + String(m.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()] > 1;
    const dupN = items.filter(twice).length;
    return (dupN && can('menu') ? '<div class="alert bad mb">' + ic('alert', 'sm') + ' ' + dupN + ' items are on the menu more than once (marked “twice”) — open the extra one and delete it.</div>' : '') + '<div class="row wrap mb">' + (can('menu') ? '<button class="btn pri" data-a="mnEdit">' + ic('plus') + 'New item</button><button class="btn" data-a="dkMenu">' + ic('glass') + 'Add drinks</button>' + '<button class="btn" data-a="flyer">' + ic('cam') + 'Daily menu flyer</button>' + '<button class="btn" data-a="mnCats">' + ic('tag') + 'Categories</button>' : '') + (S().menuKey ? '<button class="btn ghost" data-a="mnLink">' + ic('copy') + 'Menu link</button>' : '') + '</div>' +
      (hhLive() ? '<div class="alert ok mb">Happy hour now: −' + num(S().happyHour.pct) + '% until ' + esc(S().happyHour.to) + '</div>' : '') +
      '<div class="search mb">' + ic('search') + '<input class="inp" placeholder="Search the menu" value="' + esc(K.ui.mnQ || '') + '" data-c="mnQ"></div>' +
      '<div class="chips mb">' + [['', 'All']].concat(cats.map((c) => [c, c])).map(([k, l]) => '<button class="chip' + (cur === k ? ' on' : '') + '" data-a="mnCat" data-v="' + esc(k) + '">' + esc(l) + '</button>').join('') + '</div>' +
      (list.length ? '<div class="card list">' + list.map((m) => { const u = m.uses && m.uses.length ? KC.menuUnits(K.C, m, K.loc) : null; const out = m.soldOut || u === 0; return '<div class="li mn-i' + (m.active === false ? ' off' : '') + '"' + (can('menu') ? ' data-a="mnEdit" data-id="' + m.id + '"' : '') + '>' + (m.photo ? '<img class="mn-ph" src="' + esc(imgSrc(m.photo)) + '" alt="">' : '<div class="av">' + esc(initials(m.name)) + '</div>') +
        '<div class="grow" style="min-width:0"><div class="t ellipsis">' + esc(m.name) + (twice(m) ? ' <span class="mn-twice">twice</span>' : '') + '</div><div class="tiny muted">' + [esc(m.category || 'Other'), stations().length > 1 ? STATION[KC.stationOf(m, venue())] : '', KC.isBatch(m) ? 'Cooked in a pot' : kind[KC.menuKind(m)], u !== null && u !== Infinity ? (u === 0 ? 'no stock' : u + ' left') : '', m.active === false ? 'hidden' : ''].filter(Boolean).join(' · ') + (KC.isBatch(m) ? '<div class="tiny ck-when' + (m.soldOut ? ' off' : '') + '">' + esc(m.soldOut ? 'Finished' + (m.cookedAt ? ' · ' + cookedLine(m) : '') : cookedLine(m)) + '</div>' : '') + (KC.menuKind(m) === 'recipe' && !KC.isBatch(m) ? (() => { const sh = KC.recipeShort(K.C, m, K.loc); return sh.length ? '<div class="tiny rc-short">' + ic('alert', 'sm') + 'Out: ' + esc(sh.map((x) => (byId('products', x.productId) || {}).name || '?').join(', ')) + '</div>' : ''; })() : '') + '</div></div>' +
        (KC.isBatch(m) && canCook() ? '<button type="button" class="btn sm ck-btn" data-a="mnCook" data-id="' + m.id + '">' + ic('chef', 'sm') + 'Cook</button>' : '') +
        '<b class="money">' + fmt(m.price) + '</b>' + (can('menu') || can('serve') ? '<label class="sw" title="Sold out" data-stop><input type="checkbox" data-c="mnOut" data-id="' + m.id + '"' + (out ? '' : ' checked') + (u === 0 ? ' disabled' : '') + '><span></span></label>' : '') + '</div>'; }).join('') + '</div>'
        : '<div class="card empty"><div class="big">🍹</div>' + (items.length ? 'Nothing here.' : 'Your menu is empty.') + (can('menu') && !items.length ? '<div class="mt row wrap" style="justify-content:center"><button class="btn pri" data-a="dkMenu">' + ic('glass') + 'Add drinks in stock</button><button class="btn" data-a="mnEdit">' + ic('plus') + 'Add your own item</button></div><div class="hint mt">Drinks go on the menu once they are bought and in stock — buy them in Stock → Buy drinks.</div>' : '') + '</div>') +
      '<p class="hint mt">The switch on each item: on = served, off = sold out (hidden from the QR menu).' + (rMenu().some((m) => KC.isBatch(m)) ? ' <span>A dish cooked in a pot: press <b>Cook</b> when it is cooked (its ingredients leave stock), switch it off when the pot is empty.</span>' : '') + '</p>';
  },
};
const hhLive = () => has('happyHour') && KC.hhActive(S(), new Date());
A.mnCat = (el) => { K.ui.mnCat = el.dataset.v; render(true); };
CH.mnQ = (el) => { K.ui.mnQ = el.value; render(true); };
CH.mnOut = async (el) => { const m = menuById(el.dataset.id); if (m) { await save('menu', Object.assign({}, m, { soldOut: !el.checked })); toast(m.name + (el.checked ? ' is back on the menu' : KC.isBatch(m) ? ' is finished' : ' is sold out')); } };
/* ---------- dishes cooked in a pot: Cook (the ingredients leave stock, the dish goes on) and Finished (the pot is empty) ---------- */
const canCook = () => can('stockEdit') || can('kds');
const canFinish = () => can('menu') || can('serve') || can('bills') || can('kds');
const localDate = (iso) => { const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const cookedLine = (m) => { if (!m.cookedAt) return 'Not cooked yet'; const hm = new Date(m.cookedAt).toTimeString().slice(0, 5); return 'Cooked ' + (localDate(m.cookedAt) === todayStr() ? hm : fmtDate(localDate(m.cookedAt)) + ' ' + hm) + (m.cookedBy ? ' · ' + m.cookedBy : ''); };
/** the units an ingredient can be measured in: its own, and every unit that converts to it (kg ↔ g ↔ bag…) */
function unitsFor(p) {
  if (!p) return []; const own = uName(p); const seen = new Set();
  return [own].concat(KC.unitsOf(S()).map((u) => u.name), Object.keys(p.unitEq || {})).filter((n) => { const k = KC.uomKey(n); if (seen.has(k)) return false; seen.add(k); return k === KC.uomKey(own) || KC.uomFactor(n, own, S(), p) > 0; });
}
/** an amount in some unit → in the ingredient's stock unit (null: the size of that unit is not known) */
const inStockUnit = (p, qty, unit, eq) => { if (!p || !(num(qty) > 0)) return 0; const own = uName(p); if (!unit || KC.uomKey(unit) === KC.uomKey(own)) return num(qty); const f = KC.uomFactor(unit, own, S(), p) || (num(eq) > 0 ? num(eq) : null); return f ? num(qty) * f : null; };
/** this unit has no known size for the ingredient (1 kg of spring onions = ? bunches): asked right there, once */
const needsEq = (p, unit) => !!p && !!unit && KC.uomKey(unit) !== KC.uomKey(uName(p)) && !(KC.uomFactor(unit, uName(p), S(), p) > 0);
async function finishDish(m) {
  if (!m || !canFinish()) return false;
  if (!(await confirmBox(m.name + ' is finished? It can no longer be ordered until it is cooked again.', 'Yes, finished'))) return false;
  const cur = menuById(m.id) || m; const ok = await save('menu', Object.assign({}, cur, { soldOut: true }));
  if (ok) { toast(m.name + ' is finished'); scheduleRender(); } return ok;
}
A.mnFinish = (el) => finishDish(menuById(el.dataset.id));
/** the kitchen screen: the pots of today — cook one, or say it is finished */
function potStrip() {
  const pots = rMenu().filter((m) => KC.isBatch(m) && m.active !== false); if (!pots.length) return '';
  return '<div class="ck-strip">' + pots.map((m) => '<div class="ck-pot' + (m.soldOut ? ' off' : '') + '"><div class="grow" style="min-width:0"><b class="ellipsis">' + esc(m.name) + '</b><div class="tiny muted">' + esc(m.soldOut ? 'Finished' : cookedLine(m)) + '</div></div>' +
    (canCook() ? '<button type="button" class="btn sm' + (m.soldOut || !m.cookedAt ? ' pri' : '') + '" data-a="mnCook" data-id="' + m.id + '">' + ic('chef', 'sm') + 'Cook</button>' : '') +
    (!m.soldOut && canFinish() ? '<button type="button" class="btn sm" data-a="mnFinish" data-id="' + m.id + '">Finished</button>' : '') + '</div>').join('') + '</div>';
}
/** Cook: what was used for this pot (the recipe's usual amounts, changed to what was really used) leaves stock now; the dish goes on the menu */
A.mnCook = (el) => {
  const m0 = menuById(el.dataset.id); if (!m0) return; if (!canCook()) return toast('Only the kitchen or a manager can record cooking', true);
  const prods = K.raw.products.filter((p) => !p.archived).sort((a, b) => (KC.kitchenOnly(b) - KC.kitchenOnly(a)) || a.name.localeCompare(b.name));
  const avail = (p) => Math.max(0, num(((K.C.prodX[p.id] || {}).byLoc || {})[K.loc] ?? (K.C.prodX[p.id] || {}).available));
  const rows = (m0.uses || []).filter((u) => u.productId && byId('products', u.productId)).map((u) => ({ p: u.productId, q: num(u.qty) > 0 ? String(u.qty) : '', u: u.unit || uName(byId('products', u.productId)), e: num(u.eq) > 0 ? String(u.eq) : '' }));
  if (!rows.length) rows.push({ p: '', q: '', u: '', e: '' });
  const opts = [['', 'Choose an ingredient…']].concat(prods.map((p) => [p.id, p.name + ' — ' + fmtQ(avail(p)) + ' ' + KC.uomPlural(uName(p), avail(p)) + ' in stock']));
  const sh = openSheet({ title: 'Cook · ' + m0.name, body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="ckGo">' + ic('check') + 'Cooked</button>' });
  const keep = () => { const v = formVals(sh); rows.forEach((r, i) => { if (v['ckP' + i] !== undefined) { if (r.p !== v['ckP' + i]) { r.p = v['ckP' + i]; r.u = r.p ? uName(byId('products', r.p)) : ''; r.e = ''; } else if (v['ckU' + i] && v['ckU' + i] !== r.u) { r.u = v['ckU' + i]; r.e = ''; } else if (v['ckE' + i] !== undefined) r.e = v['ckE' + i]; r.q = v['ckQ' + i] || ''; } }); return v; };
  const note = (r) => { const p = byId('products', r.p); if (!p) return ''; const have = avail(p); const n = inStockUnit(p, r.q, r.u, r.e);
    if (n === null) return '<span class="bad-t">Type the size above</span>';
    const U = (x) => esc(KC.uomPlural(uName(p), x)); return n > have + 1e-9 ? '<span class="bad-t">' + ic('alert', 'sm') + 'Only ' + fmtQ(have) + ' ' + U(have) + ' in stock</span>' : fmtQ(have) + ' ' + U(have) + ' in stock' + (n && KC.uomKey(r.u) !== KC.uomKey(uName(p)) ? ' · uses ' + fmtQ(n) + ' ' + U(n) : ''); };
  const draw = () => {
    setSheetBody(sh, '<p class="hint">What you used to cook this pot. It leaves stock now — not with each plate. When the pot is empty, mark the dish <b>Finished</b>.</p>' +
      rows.map((r, i) => { const p = byId('products', r.p); const us = unitsFor(p); if (r.u && p && !us.some((n) => KC.uomKey(n) === KC.uomKey(r.u))) us.push(r.u); return '<div class="ck-r"><div class="ck-in">' + field(i ? '' : 'Ingredient', sel('ckP' + i, opts, r.p)) + field(i ? '' : 'Amount used', '<div class="rcp-q"><input class="inp" name="ckQ' + i + '" value="' + esc(r.q) + '" inputmode="decimal" placeholder="e.g. 10">' + (us.length > 1 ? sel('ckU' + i, us, r.u) : '<span class="rcp-u">' + esc(r.u || '') + '</span>') + '</div>') + '</div>' + (needsEq(p, r.u) ? '<label class="ck-eq" translate="no"><span>1 ' + esc(r.u) + ' of ' + esc(p.name) + ' =</span><input class="inp" name="ckE' + i + '" value="' + esc(r.e || '') + '" inputmode="decimal" placeholder="?"><span>' + esc(KC.uomPlural(uName(p), 2)) + '</span></label>' : '') + '<div class="tiny muted ck-n" data-ckn="' + i + '">' + note(r) + '</div></div>'; }).join('') +
      '<button type="button" class="btn sm" id="ckAdd">' + ic('plus', 'sm') + 'Add an ingredient</button>' +
      field('Note (optional)', inp('ckNote', '', 'placeholder="e.g. big pot for the wedding"')) +
      (can('menu') ? '<label class="toggle"><input type="checkbox" name="ckKeep" checked>Use these amounts next time</label>' : ''));
    $('#ckAdd', sh).onclick = () => { keep(); rows.push({ p: '', q: '', u: '' }); draw(); };
  };
  sh.addEventListener('change', (e) => { if (/^ck[PU]\d/.test(e.target.name || '')) { keep(); draw(); } });
  sh.addEventListener('input', (e) => { const mm = /^ck[QE](\d+)$/.exec(e.target.name || ''); if (mm) { keep(); const nb = $('[data-ckn="' + mm[1] + '"]', sh); if (nb) nb.innerHTML = note(rows[+mm[1]]); } });
  draw();
  $('#ckGo', sh).onclick = async () => {
    if (sh._cooking) return; const v = keep(); const use = rows.filter((r) => r.p && num(r.q) > 0);
    if (!use.length) return toast('Type what you used to cook it', true);
    const unk = use.find((r) => inStockUnit(byId('products', r.p), r.q, r.u, r.e) === null); if (unk) { const p = byId('products', unk.p); toast('How many ' + KC.uomPlural(uName(p), 2) + ' of ' + p.name + ' are in 1 ' + unk.u + '? Type it in the box', true); const x = $('[name=ckE' + rows.indexOf(unk) + ']', sh); if (x) x.focus(); return; }
    sh._cooking = true; const cookId = uid('ck_'); const short = []; const m = menuById(m0.id) || m0;
    try {
      for (const r of use) {
        const p = byId('products', r.p); const need = inStockUnit(p, r.q, r.u, r.e);
        const lots = (K.C.prodX[p.id].lotIds || []).map((id) => byId('lots', id)).filter((l) => l && K.C.lotX[l.id] && K.C.lotX[l.id].stage === 'warehouse' && !l.reservedFor).sort((a, b) => (a.purchaseDate || '').localeCompare(b.purchaseDate || ''));
        let left = need;
        for (const l of lots) { if (left <= 1e-9) break; const av = Math.max(0, (K.C.lotX[l.id].byLoc || {})[K.loc] ?? K.C.lotX[l.id].available); const take = Math.min(av, left); if (take <= 1e-9) continue;
          if (!(await save('adjustments', { id: uid('a_ck_'), date: todayStr(), productId: p.id, lotId: l.id, qty: -Math.round(take * 10000) / 10000, locationId: K.loc, reason: 'Cooked: ' + m.name, cause: 'kitchen', cookId, menuId: m.id, notes: v.ckNote || '', byId: K.me.id || '', by: K.me.name || K.info.userLabel || '' }))) return;
          left -= take; }
        if (left > 1e-6) short.push(p.name + ' (' + fmtQ(need - left) + ' of ' + fmtQ(need) + ' ' + uName(p) + ')');
      }
      for (const r of use) { const p = byId('products', r.p); if (num(r.e) > 0 && needsEq(p, r.u) && can('stockEdit')) await save('products', Object.assign({}, p, { unitEq: Object.assign({}, p.unitEq || {}, { [KC.uomKey(r.u)]: num(r.e) }) })); } // "1 kg = 4 bunches": never asked again
      const patch = { soldOut: false, cookedAt: new Date().toISOString(), cookedBy: K.me.name || K.info.userLabel || '' };
      if (v.ckKeep && can('menu')) patch.uses = use.map((r) => Object.assign({ productId: r.p, qty: num(r.q), unit: r.u || uName(byId('products', r.p)) }, num(r.e) > 0 ? { eq: num(r.e) } : {}));
      await save('menu', Object.assign({}, m, patch));
      closeSheet(); scheduleRender(); refreshSheets();
      toast(m.name + ' cooked · on the menu' + (short.length ? ' — not enough in stock: ' + short.join(', ') + '. Buy it or correct the stock.' : ''), !!short.length);
    } finally { sh._cooking = false; }
  };
};
document.addEventListener('click', (e) => { if (e.target.closest('[data-stop]')) e.stopPropagation(); }, true);
A.mnLink = async () => { await ensureMenuKey(); await copyText(menuLink()); toast('Menu link copied — share it on WhatsApp'); };
A.rcBuy = () => { A.buyIngredients(); };
A.mnCats = () => {
  const cats = (S().menuCats || []).slice();
  const sh = openSheet({ title: 'Menu categories', body: '<p class="hint">In the order customers see them. One per line.</p><textarea class="inp" id="mcT" rows="10">' + esc(cats.join('\n')) + '</textarea>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="mcGo">Save</button>' });
  $('#mcGo', sh).onclick = async () => { const v = [...new Set($('#mcT', sh).value.split('\n').map((x) => x.trim()).filter(Boolean))].slice(0, 40); if (await saveSettings({ menuCats: v })) { closeSheet(); render(true); } };
};
/* ----- one selling price per drink: the bottle price is the stock item's selling price, the crate price its crate price.
   Set either in Stock or here on the menu — every menu line selling that stock item follows, and so do the till,
   the QR menu and the flyer. A crate is its own menu line ("33 Export — crate of 12") that takes 12 bottles out. ----- */
const stockUse = (m) => (m && KC.menuKind(m) === 'stock' && m.uses && m.uses.length === 1 && m.uses[0].productId ? m.uses[0] : null);
const crateOf = (p) => (p && (p.packs || []).find((k) => num(k.size) > 1)) || null;
const isCrateLine = (m) => { const u = stockUse(m); return !!u && num(u.qty) > 1; };
/** the price a menu line selling a stock item as it is gets: a bottle → its selling price, a crate → the crate price */
function stockPriceFor(m) { const u = stockUse(m); const p = u && byId('products', u.productId); if (!p) return 0; if (num(u.qty) === 1) return num(p.priceMax); const pk = crateOf(p); return pk && num(u.qty) === num(pk.size) ? num(pk.price) : 0; }
/** a stock item's prices as set on the menu (the one place prices are set in a bar): per bottle and per crate */
function menuPricesOf(pid) {
  const lines = rMenu().filter((m) => { const u = stockUse(m); return u && u.productId === pid; });
  const line = lines.find((m) => num(stockUse(m).qty) === 1) || null; const cl = lines.find((m) => num(stockUse(m).qty) > 1) || null;
  const p = byId('products', pid); const pk = crateOf(p); const unit = (p && p.unit && p.unit !== 'piece' ? p.unit : 'bottle');
  return { unit: line ? num(line.price) : 0, crate: cl ? num(cl.price) : 0, size: cl ? num(stockUse(cl).qty) : pk ? num(pk.size) : 0, packName: (pk && pk.name) || 'crate', unitName: unit, line, crateLine: cl };
}
/** "Change on the menu" from Stock: the drink's menu item opens (or a new one, already linked to the stock item) */
A.priceOnMenu = (el) => {
  const pid = el.dataset.id; const p = byId('products', pid); if (!p) return;
  if (!can('menu')) return toast('Prices are set on the menu — ask someone who can change the menu', true);
  const mp = menuPricesOf(pid); if (mp.line) return A.mnEdit({ dataset: { id: mp.line.id } });
  const d = p.drink && Drinks.ready() ? Drinks.bySku(p.drink.sku) : null;
  K.ui.mnPrefill = { name: p.name, kind: 'stock', uses: [{ productId: pid, qty: 1 }], drink: (p.drink && p.drink.sku) || '', category: d ? Drinks.menuCat(d, S().menuCats || []) : (S().menuCats || [])[0] || 'Drinks', price: num(p.priceMax) || '' };
  A.mnEdit({ dataset: {} }); toast(p.name + ' is not on the menu yet — type its price and save');
};
/** after a stock item's price changed (anywhere): its menu lines take it */
async function syncMenuPrices(p) {
  if (!isResto() || !can('menu') || !p) return;
  for (const m of rMenu()) { const u = stockUse(m); if (!u || u.productId !== p.id) continue; const want = stockPriceFor(m); if (want > 0 && want !== num(m.price)) await save('menu', Object.assign({}, m, { price: want })); }
  if (K.route === 'menu') render(true);
}
/** the drink already on the menu: same drinks-list code, same name, or the same stock item sold by the bottle */
const onMenu = (d, but) => { const p = d.pack === 'Served' ? null : Drinks.productOf(d); return rMenu().find((m) => m.id !== but && !isCrateLine(m) && (m.drink === d.sku || Drinks.norm(m.name) === Drinks.norm(d.name) || (p && stockUse(m) && stockUse(m).productId === p.id))); };
const ownPrice = (d) => { const p = d.pack === 'Served' ? null : Drinks.productOf(d); return p && num(p.priceMax) > 0 ? num(p.priceMax) : null; };
const crateName = (name, pk) => name + ' — ' + (pk.name || 'crate') + ' of ' + num(pk.size);
/** a menu item made from a catalog drink: its stock item (made if needed), price and category */
function dkMenuItem(d, price, prod) {
  const cats = S().menuCats || []; const served = d.pack === 'Served';
  return { id: uid('mn_'), name: d.name, price: num(price) || num(d.priceBar), category: Drinks.menuCat(d, cats), desc: [Drinks.size(d.ml), d.abv ? d.abv + '%' : '', d.country && d.country !== 'Cameroon' ? d.country : ''].filter(Boolean).join(' · '),
    kind: served || !prod ? 'plain' : 'stock', uses: served || !prod ? [] : [{ productId: prod.id, qty: 1 }], active: true, drink: d.sku, photo: (prod && prod.image) || d.img || null };
}
/** the line above the list and the empty state: on the menu only what is in stock — buy the rest first */
const dkLead = (shown) => '<div class="dk-lead">' + ic('info', 'sm') + '<span>Showing the ' + shown + ' drink' + (shown === 1 ? '' : 's') + ' you have in stock. Not here? <button type="button" class="linkish" data-a="dkBuy">Buy it first</button> — it appears once it is in stock.</span></div>';
const dkEmpty = '<div class="empty dk-empty"><div class="big">📦</div><b>No drinks in stock yet</b><p class="small muted">Buy your drinks first: pick them from the list, type how many and what you paid. Then add them to the menu.</p><div class="mt"><button type="button" class="btn pri" data-a="dkBuy">' + ic('buy', 'sm') + 'Buy drinks</button></div></div>';
A.dkMenu = () => Drinks.picker({
  title: 'Add drinks to your menu', many: true, prices: ['bar', 'lounge'], priceFor: ownPrice,
  only: Drinks.servable, lead: can('purchases') ? dkLead : null, empty: dkEmpty,
  note: (d) => (d.pack === 'Served' ? 'Prepared to order' : Drinks.inStock(d) + ' in stock'),
  taken: (d) => (onMenu(d) ? 'On your menu' : null),
  action: (n) => (n ? 'Add ' + n + ' to the menu' : 'Choose drinks'),
  onOwn: (q) => { K.ui.mnPrefill = { name: q }; A.mnEdit({ dataset: {} }); },
  onPick: async (list, o) => {
    const cats = (S().menuCats || []).slice(); let n = 0;
    for (const d of list) {
      if (onMenu(d) || !Drinks.servable(d)) continue; // never a drink that was not bought
      const prod = d.pack === 'Served' ? null : Drinks.productOf(d);
      const m = dkMenuItem(d, o.priceOf(d), prod); if (!cats.includes(m.category)) cats.push(m.category);
      if (await save('menu', m)) n++;
      if (prod && !(num(prod.priceMax) > 0) && can('costs')) await save('products', Object.assign({}, prod, { priceMax: m.price })); // the menu price becomes the drink's selling price
      const pk = crateOf(prod); if (pk && num(pk.price) > 0) await save('menu', Object.assign(dkMenuItem(d, pk.price, prod), { name: crateName(d.name, pk), uses: [{ productId: prod.id, qty: num(pk.size) }], crateOf: m.id }));
    }
    if (cats.length !== (S().menuCats || []).length) await saveSettings({ menuCats: cats });
    render(true); toast(n === 1 ? list[0].name + ' is on your menu' : n + ' drinks added to your menu — tap one to change its price');
  },
});
A.mnEdit = (el) => {
  const id = el.dataset.id; const pre = !id && K.ui.mnPrefill; K.ui.mnPrefill = null;
  const m0 = id ? menuById(id) : Object.assign({ kind: barOnly() ? 'stock' : 'plain', category: K.ui.mnCat || (S().menuCats || [])[0] || 'Other', uses: [], active: true }, pre || {}); const m = JSON.parse(JSON.stringify(m0));
  m.kind = KC.menuKind(m); const prods = K.raw.products.filter((p) => !p.archived).sort((a, b) => a.name.localeCompare(b.name));
  // sold as itself (a bottle, a glass): only what was bought and is for sale; dishes may use anything, kitchen ingredients first
  const bought = (p) => (K.C.prodX[p.id] || {}).lotIds && K.C.prodX[p.id].lotIds.length > 0;
  const forSale = prods.filter((p) => !KC.kitchenOnly(p) && bought(p)); const forDish = prods.filter((p) => KC.kitchenOnly(p)).concat(prods.filter((p) => !KC.kitchenOnly(p)));
  const kinds = barOnly() // a bar sells drinks: a bottle, a glass, a cocktail — no dishes
    ? [['stock', 'Bottle / can', 'One per serving (a bottle of beer, a can)']].concat(has('portions') ? [['portion', 'Glass / shot', 'Part of a bottle (e.g. 25 shots per bottle)']] : []).concat(has('recipes') ? [['recipe', 'Cocktail', 'Mixed from drinks in stock']] : []).concat([['plain', 'Not counted', 'Sold without counting stock (e.g. palm wine by the jug)']])
    : [['plain', 'Dish', 'Food from the kitchen, without counting its ingredients'], ['stock', 'From stock', 'One stock item per serving (a bottle of beer, a can)']].concat(has('portions') ? [['portion', 'Glass / shot', 'Part of a bottle (e.g. 25 shots per bottle)']] : []).concat(has('recipes') ? [['recipe', 'Recipe', 'Made from ingredients in stock']] : []);
  const left = (p) => Math.max(0, Math.floor((K.C.prodX[p.id] || {}).available || 0));
  const optOf = (p) => [p.id, p.name + ' — ' + (left(p) ? left(p) + ' ' + (p.unit && p.unit !== 'piece' ? p.unit + ' ' : '') + 'in stock' : 'none in stock')];
  const pOpts = [['', forSale.length ? 'Choose a drink or item you bought…' : 'Nothing bought for sale yet — buy it first']].concat(forSale.map(optOf)); // a bottle, a glass: bought, for sale
  const rOpts = [['', barOnly() ? 'Choose a drink…' : 'Choose an ingredient…']].concat(forDish.map(optOf)); // a recipe: kitchen ingredients (and drinks for cocktails)
  const unitOf = (pid) => { const p = byId('products', pid); return p ? p.unit || 'piece' : ''; };
  const sh = openSheet({ title: id ? 'Edit ' + m.name : 'New menu item', wide: true, body: '' });
  // a drink sold from stock: its price per bottle (and per crate) is the stock item's selling price — the same everywhere
  const prodOf = () => { const u = stockUse(m); return u ? byId('products', u.productId) : null; };
  const crateSize = () => { const p = prodOf(); const pk = crateOf(p); const dk = m.drink && Drinks.ready() ? Drinks.bySku(m.drink) : null; return pk ? num(pk.size) : dk && dk.perCase > 1 ? dk.perCase : 0; };
  const unitWord = () => { const p = prodOf(); return p && p.unit && p.unit !== 'piece' ? p.unit : 'bottle'; };
  const crateLine = () => { const u = stockUse(m); const sz = crateSize(); return u && sz ? rMenu().find((x) => x.id !== id && stockUse(x) && stockUse(x).productId === u.productId && num(stockUse(x).qty) === sz) : null; };
  const priceLbl = () => (isCrateLine(m) ? 'Price per crate (' + baseSym() + ')' : stockUse(m) ? 'Price per ' + unitWord() + ' (' + baseSym() + ')' : 'Price (' + baseSym() + ')');
  const crateHtml = () => { // the crate price, beside the bottle price
    if (!stockUse(m) || isCrateLine(m) || !crateSize()) return '';
    const pk = crateOf(prodOf()); const cl = crateLine(); const v = m._crate !== undefined ? m._crate : cl ? cl.price : pk && num(pk.price) > 0 ? pk.price : '';
    return field('Price per ' + ((pk && pk.name) || 'crate') + ' of ' + crateSize() + ' (' + baseSym() + ')', inp('crate', v, 'inputmode="numeric" placeholder="Optional"'), 'mn-num');
  };
  const draw = () => {
    const dk = m.drink && Drinks.ready() ? Drinks.bySku(m.drink) : null;
    const per = m.kind === 'portion' && m.uses[0] ? Math.round(1 / num(m.uses[0].qty)) : (dk && dk.pours ? Math.floor(dk.pours) : 25);
    setSheetBody(sh, '<div class="col">' + (isResto() ? '<button type="button" class="dk-fill" id="dkFill">' + ic('glass', 'sm') + '<span><b>' + (dk ? esc(dk.name) : 'Choose from the drinks list') + '</b><span class="hint">' + (dk ? esc(Drinks.metaLine(dk)) + ' · tap to choose another' : 'Drinks you have in stock — name, price, category and stock item filled in') + '</span></span>' + ic('chev', 'sm') + '</button>' : '') +
      // one row: name · price per bottle · price per crate; the next: category · prepared at · description (they wrap on a phone)
      '<div class="mn-row">' + field('Name', inp('name', m.name, 'placeholder="e.g. Grilled fish, 33 Export, Glass of red"'), 'mn-wide') + field(priceLbl(), inp('price', m.price, 'inputmode="numeric"'), 'mn-num') + crateHtml() + '</div>' +
      '<div class="mn-row">' + field('Category', sel('category', [...new Set((S().menuCats || []).concat([m.category || 'Other']))], m.category || 'Other'), 'mn-mid') + (stations().length > 1 ? field('Prepared at', sel('station', [['', 'Automatic']].concat(stations().map((k) => [k, STATION[k]])), m.station || ''), 'mn-mid') : '') +
        field('Description (optional)', inp('desc', m.desc, 'placeholder="What is in it, size…"'), 'mn-wide') + '</div>' +
      '<div class="lbl-t">Stock</div><div class="biz-pick">' + kinds.map(([k, l, h]) => '<label class="biz-opt"><input type="radio" name="kind" value="' + k + '"' + (m.kind === k ? ' checked' : '') + '><span><b>' + l + '</b><span class="hint">' + h + '</span></span></label>').join('') + '</div>' +
      (m.kind === 'stock' ? field('Stock item', sel('p0', pOpts, (m.uses[0] || {}).productId || '')) : '') +
      (m.kind === 'portion' ? '<div class="grid2">' + field('Bottle (stock item)', sel('p0', pOpts, (m.uses[0] || {}).productId || '')) + field('Servings per bottle', inp('per', per, 'inputmode="numeric"')) + '</div>' : '') +
      (m.kind === 'recipe' ? (!barOnly() ? '<div class="seg mb rc-mode"><button type="button" data-rcm="pot" class="' + (m.batch ? 'on' : '') + '">Cooked in a pot</button><button type="button" data-rcm="plate" class="' + (!m.batch ? 'on' : '') + '">Per plate</button></div>' : '') +
        '<div id="rcp">' + (m.uses.length ? m.uses : [{ productId: '', qty: '' }]).map((u, i) => { const p = byId('products', u.productId); const us = m.batch ? unitsFor(p) : []; const cu = m.batch && u.unit && us.some((n) => KC.uomKey(n) === KC.uomKey(u.unit)) ? u.unit : unitOf(u.productId);
          return '<div class="grid2 rcp-r">' + field(i ? '' : 'Ingredient', sel('rp' + i, rOpts, u.productId || '')) + field(i ? '' : (m.batch ? 'Usual amount for one pot' : 'Quantity per serving'), '<div class="rcp-q"><input class="inp" name="rq' + i + '" value="' + esc(u.qty === 0 ? '' : u.qty) + '" inputmode="decimal" placeholder="' + (m.batch ? 'e.g. 10' : 'e.g. 0.25') + '">' + (us.length > 1 ? sel('ru' + i, us, cu) : '<span class="rcp-u">' + esc(cu) + '</span>') + '</div>') + '</div>'; }).join('') + '</div><div class="row wrap gap6"><button type="button" class="btn sm" id="rcAdd">' + ic('plus', 'sm') + 'Add ingredient</button>' + (can('purchases') && hasStation('kitchen') ? '<button type="button" class="btn sm ghost" data-a="rcBuy">' + ic('buy', 'sm') + 'Buy ingredients</button>' : '') + '</div>' + (m.batch ? '<p class="hint">The usual amounts for <b>one pot</b> — the cook changes them to what was really used. Ingredients leave stock when someone presses <b>Cook</b>, not with each plate. When the pot is empty, the dish is marked <b>Finished</b>.</p>' : '<p class="hint">Quantities are in each ingredient\'s unit: 150 g of beef = <b>0.15</b> kg, 2 Maggi cubes = <b>2</b> cube. They leave stock when the dish is served. A missing ingredient never stops the dish being ordered — the menu shows what is short.</p>') : '') +
      '<div class="row wrap">' + (has('photos') ? '<button type="button" class="btn sm" id="mnPh">' + ic('cam', 'sm') + (m.photo ? 'Change photo' : 'Add photo') + '</button>' : '') + '<label class="toggle"><input type="checkbox" name="active"' + (m.active !== false ? ' checked' : '') + '>On the menu</label></div></div>');
    sh.querySelectorAll('[data-rcm]').forEach((b) => (b.onclick = () => { keep(); m.batch = b.dataset.rcm === 'pot'; if (!m.batch) m.uses = m.uses.map((u) => { const p = byId('products', u.productId); const n = inStockUnit(p, u.qty, u.unit); return { productId: u.productId, qty: n === null ? '' : n || '' }; }); draw(); }));
    sh.querySelectorAll('[name^=ru]').forEach((x) => (x.onchange = () => keep()));
    sh.querySelectorAll('[name=kind]').forEach((r) => (r.onchange = () => { keep(); const pid = (m.uses[0] || {}).productId; m.kind = r.value; if (m.kind === 'recipe' && m.batch === undefined) m.batch = !barOnly(); m.uses = pid && ['stock', 'portion'].includes(r.value) ? [{ productId: pid, qty: r.value === 'stock' ? 1 : 1 / Math.max(1, (dk && dk.pours) || 25) }] : []; draw(); }));
    if ($('#dkFill', sh)) $('#dkFill', sh).onclick = () => Drinks.picker({ title: 'Choose a drink', prices: ['bar', 'lounge'], priceFor: ownPrice, only: Drinks.servable, lead: can('purchases') ? dkLead : null, empty: dkEmpty,
      taken: (d) => (onMenu(d, id) ? 'Already on your menu' : null),
      note: (d) => (d.pack === 'Served' ? 'Prepared to order' : Drinks.inStock(d) + ' in stock'), onOwn: (q) => { if (q) { keep(); m.name = q; draw(); } }, onPick: ([d], o) => {
      const dup = onMenu(d, id); if (dup) { toast(dup.name + ' is already on your menu — open it there to change it', true); return; }
      keep(); m.name = d.name; m.price = o.price || d.priceBar || m.price; m.drink = d.sku; m.category = Drinks.menuCat(d, S().menuCats || []);
      m.desc = m.desc || [Drinks.size(d.ml), d.abv ? d.abv + '%' : ''].filter(Boolean).join(' · ');
      if (d.pack === 'Served') { m.kind = 'plain'; m.uses = []; }
      else { const p = Drinks.productOf(d); if (m.kind !== 'portion') m.kind = 'stock'; m.uses = p ? [{ productId: p.id, qty: m.kind === 'portion' ? 1 / Math.max(1, Math.floor(d.pours || 25)) : 1 }] : []; }
      draw(); toast(d.name + ' filled in — check the price');
    } });
    if ($('#rcAdd', sh)) $('#rcAdd', sh).onclick = () => { keep(); m.uses.push({ productId: '', qty: '' }); draw(); };
    sh.querySelectorAll('[name^=rp]').forEach((x) => (x.onchange = () => { keep(); draw(); })); // the unit follows the ingredient
    if ($('[name=p0]', sh) && m.kind === 'stock') $('[name=p0]', sh).onchange = () => { keep(); const p = prodOf(); if (p && num(p.priceMax) > 0 && !isCrateLine(m)) m.price = p.priceMax; draw(); }; // the stock item's own price
    if ($('#mnPh', sh)) $('#mnPh', sh).onclick = async () => { const f = await photoPicker(); if (!f) return; keep(); m.photo = await storePhoto(f); draw(); toast('Photo added'); };
  };
  const keep = () => { const v = formVals(sh); ['name', 'price', 'category', 'station', 'desc'].forEach((k) => { if (v[k] !== undefined) m[k] = v[k]; }); m.active = !!v.active;
    if (m.kind === 'stock') m.uses = v.p0 ? [{ productId: v.p0, qty: m.uses[0] && m.uses[0].productId === v.p0 && num(m.uses[0].qty) > 1 ? num(m.uses[0].qty) : 1 }] : [];
    if (v.crate !== undefined) m._crate = v.crate;
    if (m.kind === 'portion') m.uses = v.p0 ? [{ productId: v.p0, qty: Math.round(10000 / Math.max(1, num(v.per) || 25)) / 10000 }] : [];
    if (m.kind === 'recipe') { const out = []; for (let i = 0; i < 40; i++) { if (v['rp' + i] === undefined) break; if (v['rp' + i]) { const p = byId('products', v['rp' + i]); const was = m.uses[i] && m.uses[i].productId === v['rp' + i] ? m.uses[i] : null; const okU = (u) => !!u && unitsFor(p).some((n) => KC.uomKey(n) === KC.uomKey(u)); const unit = m.batch ? (was && okU(v['ru' + i]) ? v['ru' + i] : was && okU(was.unit) ? was.unit : uName(p)) : ''; out.push(Object.assign({ productId: v['rp' + i], qty: v['rq' + i] === '' || v['rq' + i] === undefined ? '' : num(v['rq' + i]) }, unit ? { unit } : {})); } } m.uses = out; } // rows stay while being filled in
    if (m.kind === 'plain') m.uses = []; };
  if (!$('.sf', sh)) { const f = document.createElement('div'); f.className = 'sf'; sh.querySelector('.sheet').appendChild(f); }
  $('.sf', sh).innerHTML = (id ? '<button class="btn danger" id="mnDel">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="mnGo">Save</button>';
  draw();
  $('#mnGo', sh).onclick = async () => { keep(); if (m.kind === 'recipe') m.uses = m.uses.filter((u) => u.productId && (m.batch || num(u.qty) > 0)).map((u) => Object.assign({}, u, { qty: num(u.qty) || 0 })); if (m.kind !== 'recipe') delete m.batch; m.name = (m.name || '').trim(); if (!m.name) return toast('Type the name', true); if (!(num(m.price) > 0)) return toast('Type the price', true); if (['stock', 'portion'].includes(m.kind) && !m.uses.length) return toast('Choose the stock item', true); if (m.kind === 'recipe' && !m.uses.length) return toast('Add at least one ingredient', true);
    m.price = num(m.price);
    // only what was bought is sold: a drink (prepared at the bar) comes from stock; stock sold as itself must be bought and for sale
    if (m.kind === 'plain' && KC.stationOf(m, venue()) === 'bar') return toast('A drink must come from stock: buy it first, then choose it under “From stock”. Drinks you prepare (cocktails, juices) are a Recipe.', true);
    const notSale = ['stock', 'portion'].includes(m.kind) && (m.uses || []).map((u) => byId('products', u.productId)).find((p) => p && (KC.kitchenOnly(p) || !bought(p)));
    if (notSale) return toast(KC.kitchenOnly(notSale) ? notSale.name + ' is a kitchen ingredient — it is not sold as itself. Put it in a dish (Recipe).' : notSale.name + ' has not been bought yet — buy it first.', true);
    const nm = (x) => (typeof Drinks !== 'undefined' ? Drinks.norm(x) : String(x).toLowerCase().trim());
    const su = stockUse(m); const dupe = rMenu().find((x) => x.id !== id && (nm(x.name) === nm(m.name) || (su && stockUse(x) && stockUse(x).productId === su.productId && num(stockUse(x).qty) === num(su.qty))));
    if (dupe) return toast(dupe.name + ' is already on the menu — open it to change it', true);
    const crateV = m._crate === undefined || m._crate === '' ? 0 : num(m._crate); delete m._crate;
    if (m.category && !(S().menuCats || []).includes(m.category)) await saveSettings({ menuCats: (S().menuCats || []).concat([m.category]) });
    const p = prodOf(); const sz = crateSize(); const cl = crateLine();
    if (p && can('costs')) { // the drink's selling price(s), kept on the stock item: the same everywhere
      const np = JSON.parse(JSON.stringify(p)); let ch = false;
      if (isCrateLine(m)) { const pk = crateOf(np); if (pk && num(pk.price) !== m.price) { pk.price = m.price; ch = true; } }
      else {
        if (num(np.priceMax) !== m.price) { np.priceMax = m.price; ch = true; }
        if (sz && crateV) { let pk = crateOf(np); if (!pk) { const dk = m.drink && Drinks.ready() ? Drinks.bySku(m.drink) : null; pk = { name: dk && !dk.returnable ? 'case' : 'crate', size: sz, price: null }; np.packs = (np.packs || []).concat([pk]); } if (num(pk.price) !== crateV) { pk.price = crateV; ch = true; } }
      }
      if (ch) await save('products', typeof withPriceLog === 'function' ? withPriceLog(p, np, 'Menu price') : np);
    }
    if (await save('menu', Object.assign(m, { id: id || uid('mn_') }))) {
      if (!isCrateLine(m) && sz && su) { // the crate line: made, kept in step, or taken off
        const pk = crateOf(byId('products', su.productId)) || { name: 'crate', size: sz };
        if (crateV) await save('menu', Object.assign({}, cl || { id: uid('mn_'), kind: 'stock', uses: [{ productId: su.productId, qty: sz }] }, { name: crateName(m.name, pk), price: crateV, category: m.category, station: m.station || '', desc: m.desc || '', active: m.active, drink: m.drink || '', crateOf: m.id }));
        else if (cl && cl.crateOf === m.id) await remove('menu', cl.id);
      }
      closeSheet(); render(true); toast(id ? 'Saved' : m.name + ' added to the menu');
    } };
  if (id) $('#mnDel', sh).onclick = async () => { if (await confirmBox('Delete ' + m.name + ' from the menu?', 'Delete', true)) { await remove('menu', id); closeSheet(); render(true); } };
};

/* ================= RESERVATIONS ================= */
const vClock = () => KC.venueClock(S()) || { date: todayStr(), time: '00:00', mins: 0, city: '', zone: '' };
const bookingFor = (tableId) => { if (!has('reservations')) return null; const vc = vClock(); const t = vc.date; const hm = vc.mins; return (K.raw.reservations || []).find((r) => r.tableId === tableId && r.date === t && r.status === 'booked' && (() => { const [h, m] = String(r.time || '0:0').split(':').map(Number); const x = h * 60 + m; return x >= hm - 30 && x <= hm + 180; })()); };
VIEWS.bookings = {
  render() {
    const vc = vClock(); const d = K.ui.bkDate || vc.date; const list = (K.raw.reservations || []).filter((r) => r.date === d).sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const badge = { booked: 'info', seated: 'ok', done: '', cancelled: 'bad', noshow: 'warn' };
    const ph = new Date(); const phone = String(ph.getHours()).padStart(2, '0') + ':' + String(ph.getMinutes()).padStart(2, '0');
    const clock = '<div class="bk-clock" role="status">' + ic('clock') + '<div class="grow"><div><b class="bk-now">' + esc(vc.time) + '</b> at the venue · ' + esc(vc.weekday) + ' ' + esc(fmtDate(vc.date)) + '</div><div class="hint">' + esc(vc.city) + (vc.zone ? ' (' + esc(vc.zone) + ')' : '') + (phone !== vc.time ? ' · your phone shows ' + phone : '') + (can('settings') ? ' · <button type="button" class="linkish" data-a="venueSettings">change time zone</button>' : '') + '</div></div>' + (d !== vc.date ? '<button class="btn sm" data-a="bkToday">Today</button>' : '') + '</div>';
    const soon = (r) => { if (r.status !== 'booked' || r.date !== vc.date) return ''; const [h, m] = String(r.time || '0:0').split(':').map(Number); const diff = h * 60 + m - vc.mins;
      return diff < -5 ? '<span class="badge warn">late ' + rDur(-diff) + '</span>' : diff <= 60 ? '<span class="badge info">' + (diff <= 0 ? 'now' : 'in ' + rDur(diff)) + '</span>' : ''; };
    return clock + '<div class="row wrap mb"><input type="date" class="inp" style="width:auto" value="' + d + '" data-c="bkDate">' + (can('reservations') ? '<button class="btn pri" data-a="bkEdit">' + ic('plus') + 'New reservation</button>' : '') + '</div>' +
      (list.length ? '<div class="card list">' + list.map((r) => '<div class="li" data-a="bkEdit" data-id="' + r.id + '"><div class="av">' + esc(r.time || '') + '</div><div class="grow" style="min-width:0"><div class="t ellipsis">' + esc(r.name) + ' · ' + fmt(num(r.people)) + ' people ' + soon(r) + '</div><div class="tiny muted">' + [r.tableId ? ((K.raw.tables || []).find((t) => t.id === r.tableId) || {}).label : areaName(r.areaId), r.phone, num(r.deposit) ? 'deposit ' + fmt(r.deposit) : ''].filter(Boolean).map(esc).join(' · ') + '</div></div><span class="badge ' + (badge[r.status] || '') + '">' + esc((KC.RESV_STATUSES.find((x) => x[0] === r.status) || [0, r.status])[1]) + '</span></div>').join('') + '</div>'
        : '<div class="card empty"><div class="big">📅</div>No reservations on ' + fmtDate(d) + '.</div>');
  },
};
CH.bkDate = (el) => { K.ui.bkDate = el.value; render(true); };
A.bkToday = () => { K.ui.bkDate = ''; render(true); };
const rDur = (mins) => (mins >= 60 ? Math.floor(mins / 60) + ' h' + (mins % 60 ? ' ' + (mins % 60) + ' min' : '') : mins + ' min');
/** the next quarter hour by the venue's clock (new reservations start there) */
const nextQuarter = () => { const vc = vClock(); const q = Math.ceil((vc.mins + 1) / 15) * 15; if (q >= 24 * 60) return { date: KC.addDays(vc.date, 1), time: '00:00' }; return { date: vc.date, time: String(Math.floor(q / 60)).padStart(2, '0') + ':' + String(q % 60).padStart(2, '0') }; };
A.bkEdit = (el) => {
  const nq = nextQuarter(); const vc = vClock();
  const id = el.dataset.id; const r = id ? (K.raw.reservations || []).find((x) => x.id === id) : { date: K.ui.bkDate && K.ui.bkDate > nq.date ? K.ui.bkDate : nq.date, time: K.ui.bkDate && K.ui.bkDate > nq.date ? '20:00' : nq.time, people: 2, status: 'booked', depositMethod: 'Cash' };
  const sh = openSheet({ title: id ? r.name : 'New reservation', body: '<div class="col"><div class="grid2">' + field('Name', inp('name', r.name)) + field('Phone', inp('phone', r.phone, 'inputmode="tel"')) + field('Date', inp('date', r.date, 'type="date"')) + field('Time <span class="hint">(venue time · now ' + esc(vc.time) + ')</span>', inp('time', r.time, 'type="time"')) + field('People', inp('people', r.people, 'inputmode="numeric"')) +
      field('Table', sel('tableId', [['', 'Any']].concat(rTables().map((t) => [t.id, t.label])), r.tableId || '')) + field('Deposit (' + baseSym() + ')', inp('deposit', r.deposit || '', 'inputmode="numeric" placeholder="0"')) + field('Paid by', sel('depositMethod', KC.PAY_METHODS, r.depositMethod || 'Cash')) + '</div>' + field('Note', inp('note', r.note, 'placeholder="Birthday, VIP, no smoking…"')) +
      (id ? field('Status', sel('status', KC.RESV_STATUSES, r.status)) : '') + '</div>',
    foot: (id && r.status === 'booked' && r.tableId && can('serve') ? '<button class="btn" id="bkSeat">' + ic('table') + 'Seat now</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="bkGo">Save</button>' });
  $('#bkGo', sh).onclick = async () => { const v = formVals(sh); if (!(v.name || '').trim()) return toast('Type the name', true);
    const now = vClock(); if ((v.status || r.status) === 'booked' && (v.date < now.date || (v.date === now.date && String(v.time) < now.time)) && !(id && v.date === r.date && v.time === r.time) && !(await confirmBox('That time has passed at the venue (it is ' + now.time + ' on ' + fmtDate(now.date) + '). Save it anyway?', 'Save anyway'))) return;
    v.tz = now.tz; if (await save('reservations', Object.assign({}, r, v, { id: id || uid('rv_'), people: num(v.people), deposit: num(v.deposit), by: r.by || K.me.name || '' }))) { closeSheet(); render(true); } };
  if ($('#bkSeat', sh)) $('#bkSeat', sh).onclick = async () => {
    const t = (K.raw.tables || []).find((x) => x.id === r.tableId); if (!t) return; if (openTab(t.id)) return toast(t.label + ' is busy', true);
    const tab = { id: uid('tb_'), tableId: t.id, tableLabel: t.label, status: 'open', openedAt: new Date().toISOString(), customerName: r.name, waiterId: K.me.id, source: 'reservation', reservationId: r.id };
    if (num(r.deposit) > 0) tab.deposit = { amount: num(r.deposit), method: r.depositMethod || 'Cash', date: r.date, by: r.by || '' };
    await save('tabs', tab); await save('reservations', Object.assign({}, r, { status: 'seated', seatedAt: new Date().toISOString() })); closeSheet(); toast(r.name + ' seated at ' + t.label); go('floor');
  };
};

/* ================= VENUE SETTINGS ================= */
/** on a Bar & Resto plan, the venue (bar / restaurant / both) is the plan's: it changes by choosing another plan */
const planVenueLock = () => !!(K.info && K.info.subscription && K.info.subscription.planVenue);
A.venueSettings = () => {
  const s = S(); const hh = s.happyHour || { on: false, from: '17:00', to: '19:00', pct: 20, days: [], cats: [] };
  const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const sh = openSheet({ title: 'Venue settings', wide: true, body: '<div class="col">' +
    (planVenueLock() ? field('What do you run?', '<div class="ven-lock">' + ic('lock', 'sm') + '<b>' + esc(KC.venueLabel(venue())) + '</b><span class="hint">Set by your plan. To change it, choose a plan for ' + (venue() === 'both' ? 'bars or restaurants' : 'another venue') + ' in <a href="#billing" data-a="sheetClose">Billing & subscription</a>.</span></div>')
      : field('What do you run?', sel('venueType', KC.VENUE_TYPES, venue()))) +
    '<label class="toggle"><input type="checkbox" name="qrOn"' + (s.qrOn !== false ? ' checked' : '') + (has('qrOrders') ? '' : ' disabled') + '>Customers can order from their phone' + (has('qrOrders') ? '' : ' <span class="hint">(not in your plan)</span>') + '</label>' +
    (has('qrOrders') ? '<label class="toggle"><input type="checkbox" name="pickTable"' + (s.pickTable !== false ? ' checked' : '') + '>On the menu link, customers choose their table <span class="hint">(off: only the QR code on each table)</span></label>' : '') +
    field('Time zone', (() => { const cur = s.timezone || 'Africa/Douala'; let all = []; try { all = Intl.supportedValuesOf('timeZone'); } catch (e) { } if (!all.length) all = ['Africa/Douala', 'Africa/Lagos', 'Africa/Abidjan', 'Africa/Accra', 'Africa/Kinshasa', 'Africa/Nairobi', 'Africa/Johannesburg', 'Europe/Paris', 'Europe/London', 'America/New_York'];
      if (!all.includes(cur)) all = [cur].concat(all); return sel('timezone', all.map((z) => [z, z.replace(/_/g, ' ')]), cur); })() + '<div class="tiny muted">Reservations, “late” and today\'s times follow this clock. Cameroon: Africa/Douala.</div>') +
    field('An order is late after (minutes)', inp('lateMins', s.lateMins || 15, 'inputmode="numeric"')) +
    (stations().includes('bar') ? '<div class="card pad"><label class="toggle"><input type="checkbox" name="barHandover"' + (s.barHandover ? ' checked' : '') + '><b>The bar hands out the drinks</b></label><div class="hint">Drinks leave the stock only when the barman taps <b>Handed to waiter</b> on the bar screen, and waiters cannot mark an order served before. Leave it off in a small bar where the waiter also serves the drinks.</div></div>' : '') +
    (has('payFirst') ? '<label class="toggle"><input type="checkbox" name="payFirst"' + (s.payFirst ? ' checked' : '') + '>Pay-first counter (order and pay at the counter)</label>' : '') +
    (has('tabsPlus') ? field('Service charge (%)', inp('serviceCharge', s.serviceCharge || '', 'inputmode="decimal" placeholder="0 = none"')) : '') +
    (has('happyHour') ? '<div class="card pad"><label class="toggle"><input type="checkbox" name="hhOn"' + (hh.on ? ' checked' : '') + '><b>Happy hour</b></label><div class="grid3 mt">' + field('From', inp('hhFrom', hh.from, 'type="time"')) + field('To', inp('hhTo', hh.to, 'type="time"')) + field('Discount %', inp('hhPct', hh.pct, 'inputmode="numeric"')) + '</div><div class="row wrap mt">' + D.map((d, i) => '<label class="check"><input type="checkbox" name="hhd' + i + '"' + (!(hh.days || []).length || hh.days.includes(i) ? ' checked' : '') + '> ' + d + '</label>').join('') + '</div>' + field('Only these categories (empty = all)', inp('hhCats', (hh.cats || []).join(', '), 'placeholder="e.g. Beers, Cocktails"')) + '</div>' : '') +
    (has('qrOrders') ? (() => { const tw = s.takeaway || {}; return '<div class="card pad"><label class="toggle"><input type="checkbox" name="twOn"' + (tw.on ? ' checked' : '') + '><b>Delivery & pickup</b> <span class="hint">customers order online from your menu link</span></label>' +
      '<div class="row wrap mt"><label class="check"><input type="checkbox" name="twDel"' + (tw.delivery !== false ? ' checked' : '') + '>We deliver</label><label class="check"><input type="checkbox" name="twPick"' + (tw.pickup !== false ? ' checked' : '') + '>Customers collect (or send someone)</label></div>' +
      '<div class="grid3 mt">' + field('Delivery fee (' + baseSym() + ')', inp('twFee', tw.fee ?? 1000, 'inputmode="numeric"')) + field('Minimum order', inp('twMin', tw.minOrder || '', 'inputmode="numeric" placeholder="None"')) + field('Ready in about (minutes)', inp('twPrep', tw.prepMins || 30, 'inputmode="numeric"')) + '</div>' +
      field('Fee by area <span class="hint">(optional — one per line, e.g. “Akwa: 1000”)</span>', '<textarea class="inp" name="twZones" rows="3" placeholder="Akwa: 1000&#10;Bonapriso: 1500&#10;Makepe: 2000">' + esc(tw.zones || '') + '</textarea>') +
      '<div class="hint">Customers pay cash on delivery or at pickup' + ((s.momoAccounts || []).some((a) => /momo|orange/i.test(a.method || '')) ? ', or by mobile money to your numbers (' + esc((s.momoAccounts || []).filter((a) => /momo|orange/i.test(a.method || '')).map((a) => a.method + ' ' + a.number).join(', ')) + ')' : ' — add your MTN MoMo / Orange Money numbers in Settings → Mobile money to take mobile money too') + '.</div></div>'; })() : '') +
    (has('loyalty') ? '<div class="card pad"><label class="toggle"><input type="checkbox" name="loyaltyOn"' + (s.loyaltyOn ? ' checked' : '') + '><b>Loyalty points</b></label><div class="grid2 mt">' + field('1 point for every (' + baseSym() + ')', inp('loyaltyPer', s.loyaltyPer || 1000, 'inputmode="numeric"')) + field('1 point is worth (' + baseSym() + ')', inp('pointValue', s.pointValue || 10, 'inputmode="numeric"')) + '</div></div>' : '') +
    '</div>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="vsGo">Save</button>' });
  $('#vsGo', sh).onclick = async () => {
    const v = formVals(sh); if (planVenueLock() || !v.venueType) v.venueType = venue(); const patch = { venueType: v.venueType, qrOn: !!v.qrOn, lateMins: Math.max(1, num(v.lateMins) || 15), timezone: v.timezone || s.timezone || 'Africa/Douala' }; if (has('qrOrders')) patch.pickTable = !!v.pickTable;
    if (has('payFirst')) patch.payFirst = !!v.payFirst;
    if (stations().includes('bar')) patch.barHandover = !!v.barHandover;
    if (has('tabsPlus')) patch.serviceCharge = Math.max(0, Math.min(30, num(v.serviceCharge)));
    if (has('happyHour')) { const days = D.map((_, i) => i).filter((i) => v['hhd' + i]); patch.happyHour = { on: !!v.hhOn, from: v.hhFrom || '17:00', to: v.hhTo || '19:00', pct: Math.max(0, Math.min(90, num(v.hhPct))), days: days.length === 7 ? [] : days, cats: String(v.hhCats || '').split(',').map((x) => x.trim()).filter(Boolean) }; }
    if (has('qrOrders')) patch.takeaway = { on: !!v.twOn, delivery: !!v.twDel, pickup: !!v.twPick, fee: Math.max(0, Math.round(num(v.twFee))), minOrder: Math.max(0, Math.round(num(v.twMin))), prepMins: Math.max(5, Math.round(num(v.twPrep) || 30)), zones: String(v.twZones || '').slice(0, 2000) };
    if (has('loyalty')) { patch.loyaltyOn = !!v.loyaltyOn; patch.loyaltyPer = Math.max(1, num(v.loyaltyPer) || 1000); patch.pointValue = Math.max(0, num(v.pointValue) || 10); }
    if (v.venueType !== venue() && !(S().menuCats || []).length) patch.menuCats = KC.MENU_CATS[v.venueType].slice();
    if (await saveSettings(patch)) { closeSheet(); render(true); toast('Venue settings saved'); }
  };
};

/* ================= WAITER & TABLE REPORTS ================= */
VIEWS.rstats = {
  render() {
    const days = num(K.ui.rsDays) || 7; const from = KC.addDays(todayStr(), -(days - 1));
    const sales = visibleSales().filter((s) => s.source === 'resto' && s.status !== 'cancelled' && saleDate(s) >= from);
    const ords = (K.raw.rorders || []).filter((o) => String(o.createdAt).slice(0, 10) >= from);
    const W = {}; const w = (id) => (W[id] = W[id] || { id, sales: 0, bills: 0, tips: 0, serve: [], tickets: 0 });
    sales.forEach((s) => { const x = w(s.waiterId || s.createdById || '?'); x.sales += K.C.saleX[s.id].net; x.bills++; x.tips += KC.saleTip(s); });
    ords.forEach((o) => { if (!o.waiterId) return; const x = w(o.waiterId); x.tickets++; if (o.servedAt && (o.acceptedAt || o.createdAt)) x.serve.push((new Date(o.servedAt) - new Date(o.acceptedAt || o.createdAt)) / 60000); });
    const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
    const tabs = (K.raw.tabs || []).filter((t) => t.status === 'paid' && t.tableId && String(t.closedAt).slice(0, 10) >= from);
    const T = {}; tabs.forEach((t) => { const x = (T[t.tableLabel] = T[t.tableLabel] || { n: 0, m: [] }); x.n++; x.m.push((new Date(t.closedAt) - new Date(t.openedAt)) / 60000); });
    const H = new Array(24).fill(0); sales.forEach((s) => { const h = new Date(s.createdAt).getHours(); H[h] += K.C.saleX[s.id].net; }); const hmax = Math.max(1, ...H);
    return '<div class="chips mb">' + [[1, 'Today'], [7, '7 days'], [30, '30 days']].map(([k, l]) => '<button class="chip' + (days === k ? ' on' : '') + '" data-a="rsDays" data-v="' + k + '">' + l + '</button>').join('') + '</div>' +
      '<h3 class="mb">Waiters</h3>' + dataTable({ id: 'rsW', rows: Object.values(W), noun: 'waiter', bar: false, cols: [
        { k: 'n', label: 'Waiter', core: true, v: (x) => personName(x.id) || 'Other' },
        { k: 's', label: 'Sales', core: true, money: true, v: (x) => Math.round(x.sales) },
        { k: 'b', label: 'Bills', core: true, st: false, num: true, v: (x) => x.bills },
        { k: 't', label: 'Tips', core: true, money: true, v: (x) => x.tips || '' },
        { k: 'm', label: 'Avg serve (min)', core: true, num: true, v: (x) => avg(x.serve) ?? '' } ] }) +
      '<h3 class="mb mt2">Tables</h3>' + dataTable({ id: 'rsT', rows: Object.entries(T).map(([k, x]) => ({ k, n: x.n, m: avg(x.m) })), noun: 'table', bar: false, cols: [
        { k: 'k', label: 'Table', core: true, v: (x) => x.k }, { k: 'n', label: 'Bills', core: true, num: true, v: (x) => x.n }, { k: 'm', label: 'Avg stay (min)', core: true, num: true, v: (x) => x.m ?? '' } ] }) +
      '<h3 class="mb mt2">Busiest hours</h3><div class="card pad hours">' + H.map((v, h) => (v ? '<div class="hr"><span>' + pad2(h) + 'h</span><i style="width:' + Math.round(v / hmax * 100) + '%"></i><b>' + fmt(v) + '</b></div>' : '')).join('') + '</div>';
  },
};
A.rsDays = (el) => { K.ui.rsDays = el.dataset.v; render(true); };
