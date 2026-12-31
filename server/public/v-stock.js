/* Aahsso — Stock, products, pricing, labels, purchases, containers */

const catOpts = () => Object.keys(stockCats());
const subOpts = (cat) => (stockCats()[cat] || []);
const lotStageBadge = (l) => { const x = K.C.lotX[l.id]; if (!x) return ''; return x.stage === 'warehouse' ? '<span class="badge ok">Warehouse</span>' : x.stage === 'transit' ? '<span class="badge info">' + esc((KC.SHIP_STATUSES.find((s) => s[0] === (byId('shipments', l.shipmentId) || {}).status) || [0, 'In transit'])[1]) + '</span>' : '<span class="badge acc">Waiting to ship</span>'; };
const shipName = (id) => { const s = id && byId('shipments', id); return s ? [s.code, s.name || s.containerNo || (s.code ? '' : 'Container')].filter(Boolean).join(' · ') : '—'; };
/** a purchase line's batch: P0003-C001 (its item's Product ID and its container's ID; '' when not in a container) */
const lotBatch = (l) => (l && l.shipmentId ? KC.batchOf(byId('products', l.productId), byId('shipments', l.shipmentId)) : '');
const batchTag = (l) => { const b = lotBatch(l); return b ? '<span class="batch-t" title="Batch: Product ID - Container ID">' + esc(b) + '</span>' : ''; };

/* ---------- stock ---------- */
/** does item p belong under filter f (In stock, Incoming, Low…)? — the list and the counts on the chips use the same test */
function stockMatch(p, f) {
  const x = K.C.prodX[p.id]; const a = stockHere(p.id); const w = num(S().expiryWarnDays) || 60; // with several places: what is at the place picked at the top
  if (f === 'archived') return !!p.archived; if (p.archived) return false;
  if (f === 'all') return a > 0 || (allLocs().length > 1 ? false : x.reserved > 0);
  if (f === 'transit') return x.transit + x.us > 0;
  if (f === 'low') return a > 0 && a <= KC.lowAt(p, S());
  if (f === 'expiring') return a > 0 && x.nextExpiry && daysUntil(x.nextExpiry) <= w;
  if (f === 'out') return a <= 0 && x.transit + x.us <= 0;
  if (f === 'problems') return x.oversold > 0;
  if (f === 'kitchen') return KC.kitchenOnly(p);
  return true;
}
function stockList() {
  const f = K.ui.stockFilter, cat = K.ui.stockCat; const words = String(K.ui.stockQ || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const find = (p) => [p.code, p.name, p.category, p.subcategory, p.barcode, p.brand, p.model, p.supplier].concat(words.some((w) => w.includes('-')) ? K.C.prodX[p.id].lotIds.map((id) => lotBatch(byId('lots', id))) : []).filter(Boolean).join(' ').toLowerCase();
  return K.raw.products.filter((p) => stockMatch(p, f)).filter((p) => !cat || p.category === cat).filter((p) => { if (!words.length) return true; const t = find(p); return words.every((w) => t.includes(w)); })
    .sort((a, b) => f === 'expiring' ? (K.C.prodX[a.id].nextExpiry || '').localeCompare(K.C.prodX[b.id].nextExpiry || '') : a.name.localeCompare(b.name));
}
VIEWS.stock = {
  render() {
    if (typeof isResto === 'function' && isResto() && !Drinks.ready()) Drinks.load().catch(() => {}); // the drinks' photos
    const tabs = '<div class="seg st-tabs mb" role="tablist" aria-label="Stock"><button type="button" role="tab" aria-selected="' + (K.ui.stockTab !== 'moves') + '"' + (K.ui.stockTab !== 'moves' ? ' class="on"' : '') + ' data-a="stTab" data-v="items">' + ic('stock', 'sm') + 'Items</button><button type="button" role="tab" aria-selected="' + (K.ui.stockTab === 'moves') + '"' + (K.ui.stockTab === 'moves' ? ' class="on"' : '') + ' data-a="stTab" data-v="moves">' + ic('chart', 'sm') + 'Movements</button></div>';
    if (K.ui.stockTab === 'moves') return tabs + movesView();
    const acts = (can('stockEdit') && !barPrices() ? '<button class="btn pri" data-a="pricing">' + ic('tag') + (isStore() ? 'Set prices' : 'Set prices / markup') + '</button>' : '') + (can('stockEdit') ? '<button class="btn" data-a="labels">' + ic('barcode') + 'Barcode labels</button>' : '') + (can('export') ? '<button class="btn" data-a="exportStock">' + ic('dl') + 'Excel</button>' : '');
    return '<div class="row wrap between mb st-top">' + tabs.replace('seg st-tabs mb', 'seg st-tabs') + (acts ? '<div class="row wrap gap6">' + acts + '</div>' : '') + '</div>' + (typeof shopLinkCard === 'function' ? shopLinkCard() : '') + VIEWS.stock.items();
  },
  items() {
    const F_ = isStore() ? [['all', 'In stock'], ['low', 'Low stock'], ['out', 'Sold out'], ['every', 'All items']].concat(K.raw.products.some((p) => KC.kitchenOnly(p)) ? [['kitchen', 'Ingredients']] : []) : [['all', 'In stock'], ['transit', 'Incoming'], ['low', 'Low stock'], ['expiring', 'Expiring'], ['out', 'Sold out'], ['every', 'All items'], ['archived', 'Archived']].concat(K.raw.products.some((p) => (K.C.prodX[p.id] || {}).oversold > 0) ? [['problems', '⚠ Oversold']] : []);
    const list = stockList();
    const tot = K.raw.products.reduce((a, p) => { const x = K.C.prodX[p.id]; const k = stockHereShare(p.id); a.u += stockHere(p.id); a.c += x.stockValue * k; a.r += x.retailValue * k; a.t += x.transit + x.us; a.ship += x.transit; a.wait += x.us; if (!p.archived && stockHere(p.id) > 0) a.n++; return a; }, { u: 0, c: 0, r: 0, t: 0, ship: 0, wait: 0, n: 0 });
    const multi = allLocs().length > 1; const elsewhere = multi ? K.raw.products.reduce((a, p) => a + Math.max(0, (K.C.prodX[p.id].available || 0) - stockHere(p.id)), 0) : 0;
    const cnt = (k) => K.raw.products.filter((p) => stockMatch(p, k)).length; const f = K.ui.stockFilter;
    const kp = stockCapped() ? '' : isStore() ? (seeCost() ? '<div class="kpis mb">' + kpi('Units in stock', fmt(tot.u), '', true) + kpi('Worth (at cost)', F(tot.c), 'sells for ' + fmt(tot.r)) + '</div>' : '')
      : '<div class="kpis mb2">' + kpi(tr('In stock'), fmtQ(tot.u) + ' <span class="hint">' + tr('units') + '</span>', fmt(tot.n) + ' ' + tr('items')) +
        kpi(tr('Incoming'), fmtQ(tot.t) + ' <span class="hint">' + tr('units') + '</span>', fmtQ(tot.ship) + ' ' + tr('on the way') + ' · ' + fmtQ(tot.wait) + ' ' + tr('waiting to ship')) +
        kpi(tr('Low stock'), fmt(cnt('low')), fmt(cnt('out')) + ' ' + tr('sold out')) +
        (seeCost() ? kpi(tr('Stock at cost'), F(tot.c), tr('at selling price') + ' ' + F(tot.r)) + kpi(tr('Potential profit'), F(tot.r - tot.c), tot.c ? pct((tot.r - tot.c) / tot.c * 100) + ' ' + tr('markup') : '') : '') + '</div>';
    return (multi ? '<p class="st-here small muted">' + ic('home', 'sm') + '<span>' + tr('Stock at') + ' <b>' + esc(locName(K.loc)) + '</b>' + (elsewhere > 0 ? ' · ' + fmtQ(elsewhere) + ' ' + tr('more at your other places') : '') + '</span></p>' : '') + kp +
      '<section class="card st-card"><div class="home-card-h"><h2>' + tr('Items') + '</h2><span class="hint">' + fmt(K.raw.products.filter((p) => !p.archived).length) + ' ' + tr('items') + (tot.n ? ' · ' + fmt(tot.n) + ' ' + tr('in stock') : '') + '</span></div>' +
      '<div class="pad row wrap ship-tools"><div class="chips">' + F_.map(([k, l]) => '<button class="chip' + (f === k ? ' on' : '') + '" data-a="stockFilter" data-v="' + k + '">' + l + (k === 'every' ? '' : ' <span class="chip-n">' + fmt(cnt(k)) + '</span>') + '</button>').join('') + '</div></div>' +
      '<div class="pad row wrap ship-tools"><div class="search grow">' + ic('search') + '<input class="inp" type="search" autocomplete="off" placeholder="' + esc(tr(isStore() ? 'Search item or barcode' : 'Search Product ID, item, barcode, supplier, batch…')) + '" value="' + esc(K.ui.stockQ) + '" data-i="stockQ"></div><select class="inp" style="width:auto;max-width:44%" data-c="stockCat" aria-label="' + esc(tr('Category')) + '"><option value="">' + tr('All categories') + '</option>' + catOpts().map((c) => '<option' + (K.ui.stockCat === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></div>' +
      stockRows(list) + '<div class="hint pad">' + tr('Tap an item to see its details, prices and where each unit came from.') + '</div></section>';
  },
};
function stockRows(list) {
  const X = (p) => K.C.prodX[p.id]; const multi = allLocs().length > 1; const cost = seeCost();
  const low = num(S().lowStock) || 3; const w = num(S().expiryWarnDays) || 60;
  const here = (p) => multi ? (X(p).byLoc[K.loc] || 0) : X(p).available;
  // one status per item: the most important thing to know. Nothing here but units coming is not sold out (same as the Sold out tab).
  const status = (p) => { const x = X(p); const a = here(p); if (x.oversold > 0) return ['Oversold', 'bad']; if (a <= 0) return x.transit > 0 ? ['On the way', 'info'] : x.us > 0 ? ['Waiting to ship', 'acc'] : ['Sold out', '']; if (x.nextExpiry && daysUntil(x.nextExpiry) <= w) return ['Expiring', 'warn']; if (a <= KC.lowAt(p, S())) return ['Low', 'warn']; return ['In stock', 'ok']; };
  return dataTable({
    id: 'stockList', rows: list, noun: 'item', limit: 400,
    empty: '<div class="big">📦</div>Nothing here.' + (can('purchases') && !K.raw.products.length ? '<div class="mt"><a class="btn pri" href="#buy">Record your first purchase</a></div>' : ''),
    rowAttr: (p) => ' data-a="toggleX" data-k="p' + p.id + '"',
    expand: { key: (p) => 'p' + p.id, html: (p) => productExpand(p) },
    cols: [
      { k: 'photo', label: 'Photo', core: true, cls: 'thumbc', v: () => '', html: (p) => photoBtn(p, 36, 9) },
      { k: 'code', label: 'Product ID', core: true, v: (p) => p.code || '', html: (p) => p.code ? '<span class="pid-t">' + esc(p.code) + '</span>' : dtNil },
      { k: 'name', label: 'Item', core: true, wrap: true, cls: 'si-item', v: (p) => p.name, html: (p) => '<b>' + esc(p.name) + '</b>' + (KC.kitchenOnly(p) ? ' <span class="badge kit-b" title="Kitchen ingredient: used in dishes, not sold">Kitchen</span>' : '') },
      K.raw.products.some((p) => p.brand) ? { k: 'brand', label: 'Brand', v: (p) => p.brand || '', cls: 'mut' } : null,
      K.raw.products.some((p) => p.model) ? { k: 'model', label: 'Model', v: (p) => p.model || '', cls: 'mut' } : null,
      { k: 'cat', label: 'Category', core: true, st: false, v: (p) => p.category || '' },
      { k: 'sub', label: 'Subcategory', v: (p) => p.subcategory || '', cls: 'mut' },
      { k: 'cond', label: 'Condition', v: (p) => p.condition || 'New' },
      { k: 'size', label: 'Size', v: (p) => KC.sizeLabel(p) || '' },
      { k: 'unit', label: 'Unit', core: isStore() || K.raw.products.some((p) => p.unit && KC.uomKey(p.unit) !== 'piece'), v: (p) => uName(p) },
      { k: 'barcode', label: 'Barcode', v: (p) => p.barcode || '', cls: 'mut' },
      K.raw.products.some((p) => p.supplier) ? { k: 'supplier', label: 'Usual supplier', v: (p) => p.supplier || '', cls: 'mut' } : null,
      { k: 'lowAt', label: 'Low-stock level', num: true, v: (p) => KC.lowAt(p, S()) },
      K.raw.products.some((p) => num(p.moq) > 0) ? { k: 'moq', label: 'Min. order (MOQ)', num: true, v: (p) => num(p.moq) || '' } : null,
      { k: 'qty', label: multi ? 'In stock here' : 'In stock', core: true, num: true, cls: 'b', v: here, html: (p) => stockCapped() ? qtyTxt(here(p)) : fmtQ(here(p)), total: (rows) => fmt(dtSum(rows, here)) },
      K.raw.products.some((p) => X(p).inService > 0) ? { k: 'served', label: 'Served, not paid', core: true, num: true, v: (p) => X(p).inService > 0 ? Math.round(X(p).inService * 100) / 100 : '', html: (p) => X(p).inService > 0 ? '<span class="np-t" title="Served on open bills: already out of the shelf, not paid yet">' + fmtQ(X(p).inService) + '</span>' : dtNil } : null,
      K.raw.products.some((p) => KC.packText(p, here(p))) ? { k: 'packs', label: 'In packs', v: (p) => KC.packText(p, here(p)) || '', cls: 'mut' } : null,
      multi && !stockCapped() ? { k: 'all', label: 'All branches', num: true, v: (p) => X(p).available } : null,
      stockCapped() ? null : { k: 'inc', label: 'Incoming', core: !isStore(), num: true, v: (p) => X(p).transit + X(p).us || '', total: (rows) => fmt(dtSum(rows, (p) => X(p).transit + X(p).us)) },
      stockCapped() ? null : { k: 'held', label: 'Held for clients', num: true, v: (p) => X(p).reserved || '' },
      { k: 'online', label: 'Reserved online', num: true, v: (p) => X(p).held || '', html: (p) => X(p).held ? '<span class="badge warn" title="' + esc('Online orders not paid yet: ' + X(p).heldBy.map((h) => h.no + ' ×' + fmtQ(h.qty)).join(', ')) + '">' + fmtQ(X(p).held) + '</span>' : '' },
      barPrices() ? { k: 'price', label: 'Price', core: true, money: true, v: (p) => menuPricesOf(p.id).unit, html: (p) => { const mp = menuPricesOf(p.id); return mp.unit ? fmt(mp.unit) : '<span class="faint small">not on the menu</span>'; } } : null,
      barPrices() && K.raw.products.some((p) => menuPricesOf(p.id).crate) ? { k: 'pack', label: 'Pack', core: true, v: (p) => menuPricesOf(p.id).crate ? menuPricesOf(p.id).packName : '' } : null,
      barPrices() && K.raw.products.some((p) => menuPricesOf(p.id).crate) ? { k: 'crate', label: 'Pack price', money: true, core: true, v: (p) => menuPricesOf(p.id).crate || '' } : null,
      barPrices() ? null :
      { k: 'price', label: 'Selling price', core: true, money: true, v: (p) => X(p).priceMax },
      K.raw.products.some((p) => X(p).promo) ? { k: 'promo', label: 'Promo price', core: true, money: true, v: (p) => X(p).promo ? X(p).promo.price : '', html: (p) => X(p).promo ? '<span class="promo-p">' + fmt(X(p).promo.price) + '</span>' : dtNil } : null,
      { k: 'ws', label: 'Wholesale price', money: true, v: (p) => X(p).priceWholesale },
      { k: 'min', label: 'Lowest allowed', money: true, v: (p) => X(p).priceMin },
      cost ? { k: 'avg', label: 'Avg ' + costWord(), money: true, v: (p) => Math.round(X(p).avgCost) } : null,
      cost ? { k: 'val', label: 'Stock value (cost)', money: true, v: (p) => Math.round(X(p).stockValue), total: (rows) => fmt(dtSum(rows, (p) => X(p).stockValue)) } : null,
      { k: 'sold', label: 'Sold', num: true, v: (p) => X(p).sold || '' },
      { k: 'exp', label: 'Next expiry', v: (p) => X(p).nextExpiry || '', html: (p) => X(p).nextExpiry ? expiryBadge(X(p).nextExpiry) : dtNil },
      { k: 'status', label: 'Status', core: true, st: false, v: (p) => status(p)[0], html: (p) => '<span class="badge ' + status(p)[1] + '">' + status(p)[0] + '</span>' },
    ],
  });
}
function productExpand(p) {
  const x = K.C.prodX[p.id]; const lots = x.lotIds.map((id) => byId('lots', id)).filter(Boolean).sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''));
  const src = imgSrc(p.image); const st = isStore(); const cost = seeCost();
  const fact = (l, v, cls) => v === '' || v == null ? '' : '<div><span>' + esc(tr(l)) + '</span><b' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</b></div>';
  const group = (title, inner) => inner ? '<div class="pe-g"><h4>' + esc(tr(title)) + '</h4><div class="pe-f">' + inner + '</div></div>' : '';
  const locRow = allLocs().length > 1 && !stockCapped() ? '<div class="row wrap gap6 mb">' + allLocs().map((L) => '<span class="badge' + (L.id === K.loc ? ' brand' : '') + '">' + esc(L.name) + ': ' + fmt(x.byLoc[L.id] || 0) + '</span>').join('') + '</div>' : '';
  const details = fact('Product ID', p.code ? esc(p.code) : '') + fact('Category', esc([p.category, p.subcategory].filter(Boolean).join(' › '))) + fact('Sold by', esc(p.unit || 'piece')) + fact('Size', KC.sizeLabel(p) ? esc(KC.sizeLabel(p)) : '') +
    fact('Barcode', p.barcode ? esc(p.barcode) : '') + fact('Usual supplier', p.supplier ? esc(p.supplier) : '') + fact('Low stock at', fmt(KC.lowAt(p, S()))) + fact('Min. order', num(p.moq) > 0 ? fmt(p.moq) : '');
  const prices = barPrices() ? (() => { const mp = menuPricesOf(p.id); return fact('Price per ' + mp.unitName, mp.unit ? F(mp.unit) : '—', 'money') + (mp.size ? fact('Price per ' + mp.packName + ' of ' + mp.size, mp.crate ? F(mp.crate) : '—', 'money') : '') + '<div><button type="button" class="btn sm" data-a="priceOnMenu" data-id="' + p.id + '">' + ic('tag', 'sm') + (mp.line ? 'Change on the menu' : 'Put it on the menu') + '</button></div>'; })()
    : fact('Selling price', F(x.priceMax), 'money') + fact('Wholesale' + (x.bulkQty ? ' / ' + x.bulkQty + '+' : ''), F(x.priceWholesale), 'money') + fact('Lowest allowed', F(x.priceMin), 'money') +
      (cost ? fact('Avg ' + costWord(), F(x.avgCost), 'money') + fact('Markup', x.priceManual ? tr('Fixed price') : pct(x.markup)) : '');
  const stock = stockCapped() ? fact('In stock', qtyTxt(x.available)) : fact('In stock', fmtQ(x.available), 'big') + (st ? '' : fact('On the way', x.transit ? fmtQ(x.transit) : '') + fact('Waiting to ship', x.us ? fmtQ(x.us) : '')) + fact('Held for clients', x.reserved ? fmtQ(x.reserved) : '') + fact('Next expiry', x.nextExpiry ? fmtDate(x.nextExpiry) : '');
  const sales = cost ? fact('Sold', fmt(x.sold)) + fact('Revenue', F(x.revenue), 'money') + fact('Profit', F(x.profit), 'money ok-t') + fact('Margin', x.revenue ? pct(x.profit / x.revenue * 100) : '—') : '';
  const photo = '<div class="pe-ph">' + (src ? '<img src="' + esc(src) + '" alt="">' : '<div class="pe-noph">' + ic('cam') + '</div>') + ((can('stockEdit') || can('purchases')) ? '<button class="btn sm" data-a="quickPhoto" data-id="' + p.id + '">' + ic('cam', 'sm') + (src ? 'Change photo' : 'Add photo') + '</button>' : '') + '</div>';
  const lotsT = stockCapped() || !lots.length ? '' : '<h4 class="pe-lt">' + tr('Where each unit came from') + ' <span class="hint">(' + fmt(lots.length) + ')</span></h4><div class="tw"><table class="t"><thead><tr><th>' + tr('Bought') + '</th><th>' + tr('Supplier') + '</th>' + (st ? '' : '<th>' + tr('Batch') + '</th><th>' + tr('Container') + '</th>') + '<th>' + tr('Where') + '</th><th class="r">' + tr('Qty') + '</th><th class="r">' + tr('Left') + '</th>' + (cost ? '<th class="r">' + tr('Paid') + '</th><th class="r">' + (st ? tr('Cost') : tr('Landed')) + '/' + tr('unit') + '</th>' : '') + '<th>' + tr('Expiry') + '</th></tr></thead><tbody>' +
    lots.map((l) => { const lx = K.C.lotX[l.id]; return '<tr><td class="nowrap">' + fmtDate(l.purchaseDate) + '</td><td>' + esc(l.vendor || l.sourceType || '') + '</td>' + (st ? '' : '<td class="nowrap">' + (batchTag(l) || '<span class="faint">—</span>') + '</td><td>' + (l.shipmentId ? esc(shipName(l.shipmentId)) : '<span class="faint">—</span>') + '</td>') +
      '<td>' + lotStageBadge(l) + (l.reservedFor ? ' <span class="badge acc">For ' + esc(custName(l.reservedFor)) + '</span>' : '') + '</td><td class="r">' + l.qty + (lx.received < num(l.qty) ? '<div class="tiny" style="color:var(--bad)">−' + (num(l.qty) - lx.received) + ' lost</div>' : '') + '</td><td class="r b">' + (l.reservedFor ? lx.clientAvail : lx.stage === 'warehouse' ? lx.available : '—') + '</td>' +
      (cost ? '<td class="r money">' + money(l.unitCost, l.currency) + '</td><td class="r money">' + fmt(lx.landedUnit) + '</td>' : '') + '<td class="nowrap">' + (l.expiry ? fmtDate(l.expiry) : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  const btns = '<div class="row wrap gap6 mt">' + (x.available > 0 ? '<button class="btn sm pri" data-a="sellThis" data-id="' + p.id + '">' + ic('sell', 'sm') + 'Sell</button>' : '') + (can('stockEdit') ? '<button class="btn sm" data-a="editProduct" data-id="' + p.id + '">' + ic('edit', 'sm') + (barPrices() ? 'Edit' : 'Edit / price') + '</button>' : '') +
    (can('lossReport') || can('stockEdit') ? '<button class="btn sm" data-a="lossNew" data-id="' + p.id + '">' + ic('alert', 'sm') + 'Record loss</button>' : '') + (can('stockEdit') ? '<button class="btn sm" data-a="adjustStock" data-id="' + p.id + '">' + ic('check', 'sm') + 'Correct count</button>' : '') +
    '<button class="btn sm" data-a="itemHistory" data-id="' + p.id + '">' + ic('clock', 'sm') + 'History</button><button class="btn sm" data-a="labelOne" data-id="' + p.id + '">' + ic('barcode', 'sm') + 'Label</button></div>';
  return '<div class="expand pe">' + locRow + '<div class="pe-top">' + photo + '<div class="pe-gs">' + group('Stock', stock) + group('Prices', prices) + group('Sales', sales) + group('Details', details) + '</div></div>' + lotsT + btns + '</div>';
}
A.stTab = (el) => { K.ui.stockTab = el.dataset.v; render(true); };

/* ---------- Stock movements: every bottle in and out, with the quantity before and after (like a ledger) ---------- */
const MV_PAGE = 50;
const mvState = () => (K.ui.mv = K.ui.mv || { preset: '7d', from: '', to: '', type: '', q: '', page: 0 });
function mvRange(st) {
  const t = todayStr(); if (st.preset === 'custom') return [st.from || '0000-00-00', st.to || '9999-12-31'];
  if (st.preset === 'today') return [t, t]; if (st.preset === '7d') return [KC.addDays(t, -6), t]; if (st.preset === '30d') return [KC.addDays(t, -29), t];
  if (st.preset === 'month') return [t.slice(0, 8) + '01', t]; return ['0000-00-00', '9999-12-31'];
}
function mvAll() { if (K._mvC !== K.C) { K._mvC = K.C; K._mvRows = KC.stockMovements(K.raw, K.C); } return K._mvRows; }
function mvRows() {
  const st = mvState(); const [a, b] = mvRange(st);
  const norm = (s) => (typeof Drinks !== 'undefined' ? Drinks.norm(s) : String(s || '').toLowerCase()); const words = norm(st.q).split(' ').filter(Boolean); const nm = (pid) => (byId('products', pid) || {}).name || '';
  return mvAll().filter((r) => r.date >= a && r.date <= b && (!st.type || (st.type === 'in' ? r.dir > 0 : st.type === 'out' ? r.dir < 0 : r.type === st.type)) && (!words.length || words.every((w) => norm(nm(r.productId) + ' ' + r.ref + ' ' + r.by).includes(w))));
}
const mvLabel = (r) => (KC.MOVE_TYPES.find((t) => t.k === r.type) || { label: r.type }).label;
const mvQty = (n) => { const v = Math.round(num(n) * 100) / 100; return fmt(v); };
const mvUnit = (pid, n) => { const u = (byId('products', pid) || {}).unit || 'piece'; return Math.abs(n) === 1 ? u : plural2(u); };
function movesView() {
  const st = mvState(); const list = mvRows(); const c = seeCost(); const many = allLocs().length > 1;
  const inR = list.filter((r) => r.dir > 0), outR = list.filter((r) => r.dir < 0);
  const sum = (rs, k) => rs.reduce((x, r) => x + num(r[k]), 0);
  const pages = Math.max(1, Math.ceil(list.length / MV_PAGE)); const page = Math.min(st.page, pages - 1);
  const show = list.slice().reverse().slice(page * MV_PAGE, page * MV_PAGE + MV_PAGE); // newest first
  const P = [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['all', 'All'], ['custom', 'Dates…']];
  const types = [['', 'All movements'], ['in', 'Stock in (+)'], ['out', 'Stock out (−)']].concat(KC.MOVE_TYPES.filter((t) => mvAll().some((r) => r.type === t.k)).map((t) => [t.k, t.label]));
  const [a, b] = mvRange(st);
  return '<div class="kpis mb">' + kpi('Stock in', '+' + mvQty(sum(inR, 'qty')), inR.length + ' movement' + (inR.length === 1 ? '' : 's') + (c ? ' · ' + F(sum(inR, 'value')) : ''), true) + kpi('Stock out', '−' + mvQty(sum(outR, 'qty')), outR.length + ' movement' + (outR.length === 1 ? '' : 's') + (c ? ' · ' + F(sum(outR, 'value')) : '')) +
      kpi('Net change', (sum(inR, 'qty') - sum(outR, 'qty') >= 0 ? '+' : '−') + mvQty(Math.abs(sum(inR, 'qty') - sum(outR, 'qty'))), st.preset === 'all' ? 'since the start' : esc(fmtDate(a)) + (a !== b ? ' → ' + esc(fmtDate(b)) : '')) + '</div>' +
    '<div class="mv-bar mb">' + (can('stockEdit') || can('lossReport') || can('purchases') ? '<button class="btn pri" data-a="mvRecord">' + ic('plus') + 'Record movement</button>' : '') +
      '<div class="chips mv-pre">' + P.map(([k, l]) => '<button type="button" class="chip' + (st.preset === k ? ' on' : '') + '" data-a="mvPreset" data-v="' + k + '">' + l + '</button>').join('') + '</div>' +
      (can('export') ? '<button class="btn ghost" data-a="mvXlsx" title="Download as Excel">' + ic('dl') + 'Excel</button>' : '') + '</div>' +
    (st.preset === 'custom' ? '<div class="row wrap mb mv-dates"><label class="f"><span class="lbl">From</span><input class="inp" type="date" value="' + esc(st.from) + '" data-c="mvFrom"></label><label class="f"><span class="lbl">To</span><input class="inp" type="date" value="' + esc(st.to) + '" data-c="mvTo"></label></div>' : '') +
    '<div class="row mb mv-f"><div class="search grow">' + ic('search') + '<input class="inp" placeholder="Search item, table, supplier or person" value="' + esc(st.q) + '" data-i="mvQ"></div><select class="inp" data-c="mvType" aria-label="Movement type">' + types.map(([k, l]) => '<option value="' + k + '"' + (st.type === k ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></div>' +
    (show.length ? '<div class="card"><div class="tw"><table class="t mv-t"><thead><tr><th>Date</th><th>Item</th><th>Movement</th><th class="r">Before</th><th class="r">Moved</th><th class="r">After</th>' + (c ? '<th class="r">Unit cost</th><th class="r">Value</th>' : '') + (many ? '<th>Location</th>' : '') + '<th>By</th><th>Reference</th></tr></thead><tbody>' +
      show.map((r) => { const p = byId('products', r.productId) || { name: '?' };
        return '<tr class="mv-' + r.type + '"><td class="nowrap" data-l="Date">' + esc(fmtDate(r.date)) + (r.time ? '<div class="tiny muted">' + esc(new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) + '</div>' : '') + '</td>' +
          '<td class="mv-item" data-l="Item"><button type="button" class="linkish mv-name" data-a="itemHistory" data-id="' + esc(r.productId) + '">' + esc(p.name) + '</button></td>' +
          '<td data-l="Movement"><span class="mv-chip mv-c-' + r.type + '">' + esc(mvLabel(r)) + '</span>' + (r.type === 'served' ? (r.bill === 'open' ? '<div class="mv-bill np">Bill not paid</div>' : r.bill === 'paid' ? '<div class="mv-bill ok">Paid</div>' : '') : '') + '</td>' +
          '<td class="r tnum" data-l="Before">' + mvQty(r.before) + '</td>' +
          '<td class="r tnum mv-q ' + (r.dir > 0 ? 'in' : 'out') + '" data-l="Moved">' + (r.dir > 0 ? '+' : '−') + mvQty(r.qty) + ' <span class="tiny muted">' + esc(mvUnit(r.productId, r.qty)) + '</span></td>' +
          '<td class="r tnum b" data-l="After" data-before="' + mvQty(r.before) + '">' + mvQty(r.after) + '</td>' +
          (c ? '<td class="r tnum" data-l="Unit cost">' + (r.unitCost ? fmt(Math.round(r.unitCost)) : '—') + '</td><td class="r tnum' + (r.dir < 0 ? ' mv-neg' : '') + '" data-l="Value">' + (r.value ? (r.dir < 0 ? '−' : '') + fmt(Math.round(r.value)) : '—') + '</td>' : '') +
          (many ? '<td data-l="Location">' + esc(locName(r.loc)) + (r.to ? ' → ' + esc(locName(r.to)) : r.from ? ' ← ' + esc(locName(r.from)) : '') + '</td>' : '') +
          '<td data-l="By">' + esc(r.by || '—') + '</td><td class="mv-ref" data-l="Reference">' + esc(r.ref || '—') + (r.notes ? '<div class="tiny muted" title="' + esc(r.notes) + '">' + esc(r.notes.length > 70 ? r.notes.slice(0, 68) + '…' : r.notes) + '</div>' : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div>' + (pages > 1 ? '<div class="mv-pages"><span class="small muted">Page <b>' + (page + 1) + '</b> of <b>' + pages + '</b> · ' + list.length + ' movements</span><span class="row gap6"><button class="btn sm" data-a="mvPage" data-v="' + (page - 1) + '"' + (page ? '' : ' disabled') + '>‹ Newer</button><button class="btn sm" data-a="mvPage" data-v="' + (page + 1) + '"' + (page < pages - 1 ? '' : ' disabled') + '>Older ›</button></span></div>' : '') + '</div>'
      : '<div class="card empty"><div class="big">📦</div><b>No stock movements' + (st.q || st.type || st.preset !== 'all' ? ' for these filters' : ' yet') + '</b><div class="small muted mt">' + (st.q || st.type || st.preset !== 'all' ? 'Try another period or <button type="button" class="linkish" data-a="mvClear">clear the filters</button>.' : 'Purchases, served orders, sales, losses and counts appear here as they happen.') + '</div></div>') +
    '<p class="hint mt">Stock goes down when an order is served and up when a purchase is saved. “Before” and “After” are the item\'s total stock' + (many ? ' across all locations' : '') + '.</p>';
}
A.mvPreset = (el) => { const st = mvState(); st.preset = el.dataset.v; st.page = 0; if (st.preset === 'custom' && !st.from) { const [a, b] = mvRange({ preset: '30d' }); st.from = a; st.to = b; } render(true); };
I.mvQ = (el) => { const st = mvState(); st.q = el.value; st.page = 0; clearTimeout(I._mv); I._mv = setTimeout(() => { render(true); const i = document.querySelector('[data-i=mvQ]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 220); };
A.mvPage = (el) => { mvState().page = Math.max(0, +el.dataset.v); render(true); };
A.mvClear = () => { K.ui.mv = { preset: 'all', from: '', to: '', type: '', q: '', page: 0 }; render(true); };
CH.mvType = (el) => { const st = mvState(); st.type = el.value; st.page = 0; render(true); };
CH.mvFrom = (el) => { const st = mvState(); st.from = el.value; st.page = 0; render(true); };
CH.mvTo = (el) => { const st = mvState(); st.to = el.value; st.page = 0; render(true); };
A.mvXlsx = () => { const c = seeCost(); xlsxDownload('Stock-movements-' + todayStr() + '.xlsx', { Movements: mvRows().slice().reverse().map((r) => Object.assign({ Date: r.date, Time: r.time ? new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '', Item: (byId('products', r.productId) || {}).name || '', Movement: mvLabel(r), Before: r.before, Moved: r.dir * r.qty, After: r.after, Unit: (byId('products', r.productId) || {}).unit || 'piece' },
  c ? { ['Unit cost (' + baseSym() + ')']: Math.round(r.unitCost || 0), ['Value (' + baseSym() + ')']: Math.round(r.dir * (r.value || 0)) } : {}, { Location: locName(r.loc) + (r.to ? ' → ' + locName(r.to) : ''), By: r.by, Reference: r.ref, Bill: r.type === 'served' ? (r.bill === 'open' ? 'Not paid yet' : r.bill === 'paid' ? 'Paid' : '') : '', Notes: r.notes })) }); };
/** Record a movement: each kind opens the flow that already handles it (loss with approval, count, transfer, purchase) */
A.mvRecord = () => {
  const opt = (a, icon, t, h, ok) => (ok ? '<button type="button" class="mv-opt" data-a="' + a + '">' + ic(icon) + '<span><b>' + t + '</b><span class="hint">' + h + '</span></span>' + ic('chev', 'sm') + '</button>' : '');
  openSheet({ title: 'Record a stock movement', body: '<div class="mv-opts">' +
    opt('mvBuy', 'buy', 'Purchase', 'Stock bought — goes to Buy', can('purchases')) +
    opt('mvLoss', 'alert', 'Loss / wastage', 'Broken, expired, stolen, given away… (with photo, a manager approves)', can('lossReport') || can('stockEdit')) +
    opt('mvUse', 'chef', 'Kitchen use', 'Ingredients used outside a recipe (staff meal, preparation…)', can('stockEdit') && K.raw.products.some((p) => KC.kitchenOnly(p))) +
    opt('mvCount', 'check', 'Count correction', 'The shelf count differs from the system', can('stockEdit')) +
    opt('mvMove', 'truck', 'Transfer', 'Move stock to another location', can('stockEdit') && allLocs().length > 1) +
    '</div><p class="hint mt">Served orders and sales are recorded on their own.</p>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button>' });
};
A.mvBuy = () => { closeSheet(); location.hash = '#buy'; setTimeout(() => { if (typeof isResto === 'function' && isResto() && A.buyDrinks) A.buyDrinks(); else A.newPurchase(); }, 250); };
A.mvLoss = (el) => { closeSheet(); A.lossNew(el); };
A.mvMove = () => { closeSheet(); if (A.newTransfer) A.newTransfer(); };
/** ingredients used in the kitchen outside a dish's recipe: they leave stock with a reason */
A.mvUse = () => {
  closeSheet(); const prods = K.raw.products.filter((p) => !p.archived && KC.kitchenOnly(p) && (K.C.prodX[p.id] || {}).available > 0).sort((a, b) => a.name.localeCompare(b.name));
  if (!prods.length) return toast('No ingredients in stock — buy some first', true);
  const rows = [{ p: '', q: '' }];
  const sh = openSheet({ title: 'Kitchen use', body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="kuGo">Save</button>' });
  const opts = [['', 'Choose an ingredient…']].concat(prods.map((p) => [p.id, p.name + ' — ' + mvQty(K.C.prodX[p.id].available) + ' ' + (p.unit || '') + ' in stock']));
  const keep = () => { const v = formVals(sh); rows.forEach((r, i) => { r.p = v['kuP' + i] || ''; r.q = v['kuQ' + i] || ''; }); return v; };
  const draw = () => { setSheetBody(sh, '<p class="hint">Ingredients used for a dish leave stock on their own when it is served. Record here what was used otherwise.</p>' +
    rows.map((r, i) => { const p = byId('products', r.p); return '<div class="grid2 ku-r">' + field(i ? '' : 'Ingredient', sel('kuP' + i, opts, r.p)) + field(i ? '' : 'Quantity used', '<div class="in-unit"><input class="inp" name="kuQ' + i + '" value="' + esc(r.q) + '" inputmode="decimal" placeholder="e.g. 0.5"><span>' + esc(p ? p.unit || '' : '') + '</span></div>') + '</div>'; }).join('') +
    '<button type="button" class="btn sm" id="kuAdd">' + ic('plus', 'sm') + 'Add an ingredient</button>' +
    '<div class="grid2 mt">' + field('Why', sel('kuWhy', ['Staff meal', 'Preparation', 'Tasting / testing', 'Other'], 'Staff meal')) + field('Date', inp('kuDate', todayStr(), 'type="date"')) + '</div>' + field('Note', inp('kuNote', '', 'placeholder="Optional"')));
    $('#kuAdd', sh).onclick = () => { keep(); rows.push({ p: '', q: '' }); draw(); };
    sh.querySelectorAll('[name^=kuP]').forEach((x) => (x.onchange = () => { keep(); draw(); })); };
  draw();
  $('#kuGo', sh).onclick = async () => {
    const v = keep(); const use = rows.filter((r) => r.p && num(r.q) > 0); if (!use.length) return toast('Choose an ingredient and the quantity used', true);
    for (const r of use) {
      const p = byId('products', r.p); const lots = K.C.prodX[p.id].lotIds.map((id) => byId('lots', id)).filter((l) => l && K.C.lotX[l.id].stage === 'warehouse' && !l.reservedFor).sort((a, b) => (a.purchaseDate || '').localeCompare(b.purchaseDate || ''));
      let left = num(r.q), j = 0;
      for (const l of lots) { if (left <= 1e-9) break; const av = Math.max(0, (K.C.lotX[l.id].byLoc || {})[K.loc] ?? K.C.lotX[l.id].available); const take = Math.min(av, left); if (take <= 0) continue;
        await save('adjustments', { id: uid('a_ku_'), date: v.kuDate || todayStr(), productId: p.id, lotId: l.id, qty: -Math.round(take * 10000) / 10000, locationId: K.loc, reason: v.kuWhy || 'Used in the kitchen', cause: 'kitchen', notes: v.kuNote || '', byId: K.me.id || '', by: K.me.name || K.info.userLabel || '' }); left -= take; j++; }
      if (left > 1e-9) toast(p.name + ': only ' + mvQty(num(r.q) - left) + ' ' + (p.unit || '') + ' was in stock', true);
    }
    closeSheet(); scheduleRender(); toast('Kitchen use recorded');
  };
};
A.mvCount = () => {
  closeSheet(); const prods = K.raw.products.filter((p) => !p.archived && (K.C.prodX[p.id] || {}).lotIds && K.C.prodX[p.id].lotIds.length).sort((a, b) => a.name.localeCompare(b.name));
  if (!prods.length) return toast('Nothing in stock yet — buy something first', true);
  const sh = openSheet({ title: 'Count correction · choose the item', body: field('Item', sel('mvP', [['', 'Choose…']].concat(prods.map((p) => [p.id, p.name + ' — ' + mvQty(K.C.prodX[p.id].available) + ' in stock'])), '')), foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="mvGo">Next</button>' });
  $('#mvGo', sh).onclick = () => { const id = $('[name=mvP]', sh).value; if (!id) return toast('Choose the item', true); closeSheet(); A.adjustStock({ dataset: { id } }); };
};
A.stockFilter = (el) => { K.ui.stockFilter = el.dataset.v; render(true); };
CH.stockCat = (el) => { K.ui.stockCat = el.value; render(true); };
I.stockQ = (el) => { K.ui.stockQ = el.value; clearTimeout(I._st); I._st = setTimeout(() => dtRefresh('stockList'), 120); };
A.sellThis = (el) => { A.newSale(); addToCart(el.dataset.id); };
A.exportStock = () => {
  const rows = K.raw.products.map((p) => { const x = K.C.prodX[p.id]; const r = { 'Product ID': p.code || '', Item: p.name, 'Usual supplier': p.supplier || '', 'Low-stock level': KC.lowAt(p, S()), 'Min. order (MOQ)': num(p.moq) || '', Brand: p.brand || '', Model: p.model || '', Category: p.category, Subcategory: p.subcategory, Condition: p.condition, Barcode: p.barcode || '', 'In stock': x.available, Incoming: x.transit + x.us, ['Price max (' + baseSym() + ')']: x.priceMax, ['Price min (' + baseSym() + ')']: x.priceMin, 'Next expiry': x.nextExpiry || '' }; if (seeCost()) Object.assign(r, { ['Avg landed cost (' + baseSym() + ')']: Math.round(x.avgCost), ['Stock value (' + baseSym() + ')']: Math.round(x.stockValue), 'Units sold': x.sold, ['Revenue (' + baseSym() + ')']: Math.round(x.revenue), ['Profit (' + baseSym() + ')']: Math.round(x.profit) }); return r; });
  xlsxDownload('Stock-' + todayStr() + '.xlsx', { Stock: rows });
};

/* ---------- product edit ---------- */
A.editProduct = (el) => editProduct(el.dataset.id);
/** Bar & Resto: a price is set in one place, the menu (per bottle and per crate) — Stock shows it */
const barPrices = () => typeof isResto === 'function' && isResto() && typeof menuPricesOf === 'function';
/** menu items that sell this stock item as itself (a bottle, a glass) — not dishes that use it as an ingredient */
const rMenuUses = (pid) => (K.raw.menu || []).filter((m) => m.name && ['stock', 'portion'].includes(KC.menuKind(m)) && (m.uses || []).some((u) => u.productId === pid)).map((m) => m.name);
function editProduct(id) {
  const p = byId('products', id); const x = K.C.prodX[id];
  const sh = openSheet({
    title: 'Edit item',
    body: '<div class="col"><div><div class="lbl gal-l">Photos <span class="hint">The first one is the cover: lists, the till and the online shop show it.</span></div><div class="gal" id="pGal"></div></div><div class="row"><div class="pid-f">' + field('Product ID', inp('code', p.code || '', 'maxlength="24" autocapitalize="characters" autocomplete="off" placeholder="' + esc(KC.nextCode(K.raw.products)) + '"')) + '</div><div class="grow">' + field('Item name', inp('name', p.name)) + '</div></div><div class="grid2">' + field('Brand', inp('brand', p.brand || '', 'placeholder="e.g. Samsung"')) + field('Model', inp('model', p.model || '', 'placeholder="e.g. Galaxy A15"')) + '</div>' + unitFields(p) + uomFields(p) + packFields(p) + '<div class="grid2">' + field('Category', sel('category', !p.category || catOpts().includes(p.category) ? catOpts() : [p.category].concat(catOpts()), p.category, 'id="pCat"')) + field('Subcategory', sel('subcategory', subOpts(p.category), p.subcategory, 'id="pSub"')) + '</div>' +
      '<div class="grid2">' + field('Condition', sel('condition', KC.CONDITIONS, p.condition || 'New')) + field('Barcode', '<div class="row gap6">' + inp('barcode', p.barcode, 'id="pBar" placeholder="Scan or generate"') + '<button class="btn sm" type="button" data-a="genBar">Gen</button></div>') + '</div>' +
      '<div class="grid3">' + field('Usual supplier', inp('supplier', p.supplier || '', 'list="pSupL" placeholder="e.g. Costco"') + '<datalist id="pSupL">' + [...new Set(K.raw.products.map((o) => o.supplier).concat(K.raw.lots.map((l) => l.vendor)).filter(Boolean))].slice(0, 200).map((n) => '<option value="' + esc(n) + '">').join('') + '</datalist>') +
        field('Low-stock level', inp('lowStock', p.lowStock ?? '', 'inputmode="numeric" placeholder="Default ' + (num(S().lowStock) || 3) + '"')) + field('Min. order (MOQ)', inp('moq', p.moq ?? '', 'inputmode="numeric" placeholder="Optional"')) + '</div>' +
      (barPrices() ? (() => { const mp = menuPricesOf(p.id); return '<div class="card pad"><h3>Selling price</h3><div class="row wrap gap6 mt" style="align-items:baseline">' + (mp.unit ? '<span>Per ' + esc(mp.unitName) + ' <b class="money">' + F(mp.unit) + '</b></span>' + (mp.crate ? '<span class="faint">·</span><span>per ' + esc(mp.packName) + ' of ' + mp.size + ' <b class="money">' + F(mp.crate) + '</b></span>' : '') : '<span class="muted">Not on the menu yet</span>') + '</div><div class="hint mt">Prices are set on the menu, and are the same everywhere.</div><button type="button" class="btn sm mt" data-a="priceOnMenu" data-id="' + p.id + '">' + ic('tag', 'sm') + (mp.line ? 'Change on the menu' : 'Put it on the menu') + '</button></div>'; })() :
      '<div class="card pad"><h3>Pricing</h3><div class="tiny muted mb">Average ' + costWord() + ': <b class="money">' + F(x.avgCost) + '</b>. Leave the selling price empty to follow the markup.</div><div class="grid2">' +
      field('Markup % (sets the selling price)', inp('markup', p.markup ?? '', 'inputmode="decimal" placeholder="Default ' + S().defaultMarkup + '"')) + field('Min markup % (bulk)', inp('minMarkup', p.minMarkup ?? '', 'inputmode="decimal" placeholder="Default ' + S().minMarkup + '"')) +
      field('Selling price (' + baseSym() + ')', inp('priceMax', p.priceMax || '', 'inputmode="numeric" placeholder="Auto: ' + fmt(x.priceMax) + '"')) + field('Lowest allowed (' + baseSym() + ')', inp('priceMin', p.priceMin || '', 'inputmode="numeric" placeholder="Auto: ' + fmt(x.priceMin) + '"')) + '</div>' +
      '<h3 class="mt">Wholesale / bulk</h3><div class="tiny muted mb">Used automatically for Wholesale & Reseller customers, or when a line reaches the bulk quantity.</div><div class="grid3">' + field('Wholesale markup %', inp('wholesaleMarkup', p.wholesaleMarkup ?? '', 'inputmode="decimal" placeholder="Default ' + S().wholesaleMarkup + '"')) + field('Fixed wholesale price', inp('priceWholesale', p.priceWholesale || '', 'inputmode="numeric" placeholder="Auto: ' + fmt(x.priceWholesale) + '"')) + field('Bulk from qty', inp('bulkQty', p.bulkQty || '', 'inputmode="numeric" placeholder="' + (S().bulkQty ? 'Default ' + S().bulkQty : 'Off') + '"')) + '</div></div>') +
      field('Notes', '<textarea class="inp" name="notes">' + esc(p.notes || '') + '</textarea>') + (typeof isResto === 'function' && isResto() ? '<label class="toggle"><input type="checkbox" name="kitchen"' + (KC.kitchenOnly(p) ? ' checked' : '') + '>Kitchen ingredient — used in dishes, not sold</label>' : '') +
      (has('onlineShop') && !(typeof isResto === 'function' && isResto()) ? '<div class="card pad"><h3>Online shop</h3><div class="tiny muted mb">Customers see the photo, name, brand, price and this description. Never the cost.</div>' +
        '<label class="toggle"><input type="checkbox" name="shopShow"' + (p.shopHidden ? '' : ' checked') + '>Show in the online shop (when in stock)</label>' +
        '<label class="toggle"><input type="checkbox" name="shopFeatured"' + (p.shopFeatured ? ' checked' : '') + '>Featured: show it first</label>' +
        field('Description for customers', '<textarea class="inp" name="shopDesc" rows="3" maxlength="1500" placeholder="e.g. 128 GB, dual SIM, 1-year warranty. Colours: black, blue.">' + esc(p.shopDesc || '') + '</textarea>') + '</div>' : '') +
      '<label class="toggle"><input type="checkbox" name="archived" ' + (p.archived ? 'checked' : '') + '>Archive (hide from lists)</label></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="pSave">Save</button>',
  });
  uomWire(sh, p);
  sh._imgs = KC.imagesOf(p).map((ref) => ({ ref, url: imgSrc(ref) })); galWire(sh);
  $('#pCat', sh).onchange = (e) => ($('#pSub', sh).innerHTML = subOpts(e.target.value).map((s) => '<option>' + esc(s) + '</option>').join(''));
  $('#pSave', sh).onclick = async () => {
    const v = formVals(sh);
    ['markup', 'minMarkup', 'wholesaleMarkup'].forEach((k) => { if (k in v) v[k] = v[k] === '' ? null : num(v[k]); });
    ['priceMax', 'priceMin', 'priceWholesale', 'bulkQty'].forEach((k) => { if (k in v) v[k] = v[k] === '' ? null : num(v[k]); });
    if (v.barcode && K.raw.products.some((o) => o.id !== id && o.barcode === v.barcode)) return toast('Another item already uses this barcode', true);
    v.code = String(v.code || '').toUpperCase().replace(/[\s-]+/g, '') || p.code || ''; { const o = KC.byCode(K.raw.products.filter((q) => q.id !== id), v.code); if (o) return toast(tr('Product ID') + ' ' + v.code + ' ' + tr('is already used by') + ' ' + o.name, true); }
    v.lowStock = v.lowStock === '' ? null : Math.max(0, num(v.lowStock)); v.moq = v.moq === '' ? null : Math.max(0, num(v.moq)); v.supplier = String(v.supplier || '').trim();
    v.size = v.size === '' ? null : num(v.size);
    if ('shopShow' in v) { v.shopHidden = !v.shopShow; delete v.shopShow; v.shopDesc = String(v.shopDesc || '').slice(0, 1500); }
    if ('kitchen' in v) { v.kitchen = !!v.kitchen; if (v.kitchen && rMenuUses(id).length) return toast(p.name + ' is on the menu as itself (' + rMenuUses(id).join(', ') + ') — take it off the menu first, or keep it for sale', true); }
    const uo = readUoms(sh); if (typeof uo === 'string') return toast(uo, true); Object.assign(v, uo);
    const packs = readPacks(sh, p); if (typeof packs === 'string') return toast(packs, true); v.packs = packs; ['pkName0', 'pkSize0', 'pkPrice0', 'pkName1', 'pkSize1', 'pkPrice1', 'pkName2', 'pkSize2', 'pkPrice2'].forEach((k) => delete v[k]);
    const before = KC.imagesOf(p); const refs = await galRefs(sh); if (refs === null) return;
    if (refs.join('|') !== before.join('|')) { v.images = refs; v.image = refs[0] || ''; }
    if (await save('products', withPriceLog(p, Object.assign({}, p, v), 'Edit item'))) { closeSheet(); scheduleRender(); refreshSheets(); toast('Saved'); }
  };
}
A.genBar = (el) => { const i = $('#pBar', el.closest('.sheet')); i.value = genBarcode(); };
function genBarcode() { let c; do { c = '20' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); } while (K.raw.products.some((p) => p.barcode === c)); return c; }

/* ---------- adjustments ---------- */
A.adjustStock = (el) => {
  const p = byId('products', el.dataset.id); const x = K.C.prodX[p.id];
  const here = (l) => K.C.lotX[l.id].byLoc[K.loc] || 0;
  const lots = x.lotIds.map((id) => byId('lots', id)).filter((l) => K.C.lotX[l.id].stage === 'warehouse' && !l.reservedFor);
  const sys = lots.reduce((a, l) => a + Math.max(0, here(l)), 0);
  if (!lots.length) return toast('No stock of this item in the warehouse yet', true);
  const sh = openSheet({
    title: 'Correct stock count · ' + p.name,
    body: '<div class="alert info mb">System stock at ' + esc(locName(K.loc)) + ': <b>' + sys + '</b>. Count what is on the shelf; the difference is recorded. For something stolen, damaged or eaten by pests, use <b>Record loss</b> instead.</div>' +
      '<div class="col">' + field('Quantity counted on shelf', inp('countQty', '', 'inputmode="numeric"')) +
      field('Reason', sel('reason', ['Count correction', 'Stock count difference', 'Found / extra', 'Unaccounted for'], 'Count correction')) + field('Date', inp('date', todayStr(), 'type="date"')) + field('Notes', inp('notes', '')) + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="aSave">Save</button>',
  });
  sh._mode = 'count';
  $('#aSave', sh).onclick = async () => {
    const v = formVals(sh); const diff = num(v.countQty) - sys;
    if (v.countQty === '') return toast('Enter the counted quantity', true);
    if (!diff) { closeSheet(); return toast('No difference — nothing to record'); }
    // spread across lots: losses from lots with most recent purchase first; gains to newest lot
    const ordered = lots.slice().sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''));
    const adj = []; let left = diff;
    if (diff > 0) adj.push({ lotId: ordered[0].id, qty: diff });
    else for (const l of ordered) { if (left >= 0) break; const av = Math.max(0, here(l)); const take = Math.min(av, -left); if (take > 0) { adj.push({ lotId: l.id, qty: -take }); left += take; } }
    if (left < 0 && diff < 0 && !adj.length) return toast('Nothing in stock to remove', true);
    for (const a of adj) await save('adjustments', { id: uid('a_'), date: v.date || todayStr(), productId: p.id, lotId: a.lotId, qty: a.qty, locationId: K.loc, byId: K.me.id || '', reason: v.reason, cause: a.qty < 0 ? 'count' : undefined, notes: v.notes, by: K.info.userLabel || '' });
    closeSheet(); scheduleRender(); toast('Stock updated (' + (diff > 0 ? '+' : '') + diff + ')');
  };
};

/* ---------- pricing tool ---------- */
A.pricing = (el) => {
  const sh = openSheet({ title: 'Prices & markup', wide: true, body: '', foot: '<button class="btn grow" data-a="sheetClose">Close</button><button class="btn pri grow" id="prSave">Save changes</button>' });
  sh._f = { cat: '', ship: (el && el.dataset && el.dataset.ship) || '', q: '' }; sh._chg = {};
  const ships = K.raw.shipments.slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const rowsFor = () => K.raw.products.filter((p) => !p.archived).filter((p) => { const x = K.C.prodX[p.id]; return x.available + x.transit + x.us > 0; })
    .filter((p) => !sh._f.cat || p.category === sh._f.cat).filter((p) => !sh._f.ship || K.C.prodX[p.id].lotIds.some((id) => (byId('lots', id) || {}).shipmentId === sh._f.ship))
    .filter((p) => !sh._f.q || p.name.toLowerCase().includes(sh._f.q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const preview = (p) => { const c = sh._chg[p.id] || {}; const m = Object.assign({}, p, c); const x = K.C.prodX[p.id]; const mk = m.markup ?? S().defaultMarkup; const mn = m.minMarkup ?? S().minMarkup; const mx = num(m.priceMax) > 0 ? num(m.priceMax) : KC.roundTo(x.avgCost * (1 + num(mk) / 100), S().roundTo); const mi = num(m.priceMin) > 0 ? num(m.priceMin) : Math.min(mx, KC.roundTo(x.avgCost * (1 + num(mn) / 100), S().roundTo)); return { mk, mn, mx, mi, prof: x.avgCost ? (mx - x.avgCost) / x.avgCost * 100 : 0 }; };
  const draw = () => {
    const rows = rowsFor();
    setSheetBody(sh, '<div class="alert info mb">Your target: mark everything up (e.g. 100%), then adjust individual items. Prices round up to the nearest ' + S().roundTo + ' ' + baseSym() + '. Fixed prices override markup.</div>' +
      '<div class="row wrap mb"><select class="inp" style="width:auto" id="fCat"><option value="">All categories</option>' + catOpts().map((c) => '<option' + (sh._f.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select><select class="inp" style="width:auto" id="fShip"><option value="">All shipments</option>' + ships.map((s) => '<option value="' + s.id + '"' + (sh._f.ship === s.id ? ' selected' : '') + '>' + esc(s.name || s.containerNo) + '</option>').join('') + '</select><input class="inp grow" style="min-width:140px" id="fQ" placeholder="Search" value="' + esc(sh._f.q) + '"></div>' +
      '<div class="card pad mb row wrap"><span class="b">Apply to all ' + rows.length + ' shown:</span><input class="inp" style="width:90px" id="bulkMk" inputmode="decimal" placeholder="100"><span>% markup</span><input class="inp" style="width:90px" id="bulkMn" inputmode="decimal" placeholder="' + S().minMarkup + '"><span>% min</span><button class="btn acc" id="bulkGo">Apply</button></div>' +
      '<div class="tw card"><table class="t"><thead><tr><th>Item</th><th class="r">Stock</th><th class="r">Cost</th><th class="r">Markup %</th><th class="r">Selling price</th><th class="r">Lowest allowed</th><th class="r">Wholesale</th><th class="r">Profit</th></tr></thead><tbody>' +
      rows.map((p) => { const x = K.C.prodX[p.id], pv = preview(p), c = Object.assign({}, p, sh._chg[p.id] || {}); return '<tr><td class="si-item">' + esc(p.name) + '</td><td class="r">' + x.available + (x.transit + x.us ? '<span class="faint">+' + (x.transit + x.us) + '</span>' : '') + '</td><td class="r money">' + fmt(x.avgCost) + '</td>' +
        '<td class="r"><input class="inp price-in" style="width:76px" inputmode="decimal" data-pr="markup" data-id="' + p.id + '" value="' + (c.markup ?? '') + '" placeholder="' + S().defaultMarkup + '"></td><td class="r"><input class="inp price-in" inputmode="numeric" data-pr="priceMax" data-id="' + p.id + '" value="' + (num(c.priceMax) || '') + '" placeholder="' + fmt(pv.mx) + '"></td><td class="r"><input class="inp price-in" inputmode="numeric" data-pr="priceMin" data-id="' + p.id + '" value="' + (num(c.priceMin) || '') + '" placeholder="' + fmt(pv.mi) + '"></td><td class="r"><input class="inp price-in" inputmode="numeric" data-pr="priceWholesale" data-id="' + p.id + '" value="' + (num(c.priceWholesale) || '') + '" placeholder="' + fmt(x.priceWholesale) + '"></td><td class="r b" style="color:' + (pv.prof < 0 ? 'var(--bad)' : 'var(--ok)') + '">' + pct(pv.prof) + '</td></tr>'; }).join('') + '</tbody></table></div>');
    $('#fCat', sh).onchange = (e) => { sh._f.cat = e.target.value; draw(); };
    $('#fShip', sh).onchange = (e) => { sh._f.ship = e.target.value; draw(); };
    $('#fQ', sh).onchange = (e) => { sh._f.q = e.target.value; draw(); };
    $('#bulkGo', sh).onclick = () => { const mk = $('#bulkMk', sh).value, mn = $('#bulkMn', sh).value; if (mk === '' && mn === '') return; rows.forEach((p) => { const c = (sh._chg[p.id] = sh._chg[p.id] || {}); if (mk !== '') { c.markup = num(mk); c.priceMax = null; } if (mn !== '') { c.minMarkup = num(mn); c.priceMin = null; } }); draw(); toast('Applied — tap Save changes'); };
    $$('[data-pr]', sh).forEach((i) => i.addEventListener('change', () => { const c = (sh._chg[i.dataset.id] = sh._chg[i.dataset.id] || {}); c[i.dataset.pr] = i.value === '' ? null : num(i.value); }));
  };
  draw();
  $('#prSave', sh).onclick = async () => {
    const ids = Object.keys(sh._chg); if (!ids.length) return closeSheet();
    let n = 0; for (const id of ids) { const p = byId('products', id); if (p && await save('products', withPriceLog(p, Object.assign({}, p, sh._chg[id]), 'Prices & markup'))) n++; }
    closeSheet(); scheduleRender(); toast(n + ' item(s) repriced');
  };
};

/* ---------- barcode labels ---------- */
A.labelOne = (el) => labelsSheet([el.dataset.id]);
A.labels = () => labelsSheet(null);
function labelsSheet(preIds) {
  const prods = K.raw.products.filter((p) => !p.archived && (preIds ? preIds.includes(p.id) : K.C.prodX[p.id].available > 0)).sort((a, b) => a.name.localeCompare(b.name));
  const sh = openSheet({
    title: 'Print barcode labels', wide: true,
    body: '<div class="alert info mb">Pick items and how many labels. Items without a barcode get one generated automatically. The PDF prints on A4 sticker sheets (3×8) or a label printer (50×30 mm).</div>' +
      '<div class="row wrap mb">' + field('Format', sel('fmt', [['a4', 'A4 sheet · 24 labels'], ['roll', 'Label printer · 50×30 mm']], 'a4')) + '<label class="toggle" style="margin-top:18px"><input type="checkbox" name="showPrice" checked>Show price</label></div>' +
      '<div class="card list">' + prods.map((p) => '<div class="li" style="cursor:default"><input type="checkbox" data-lb="' + p.id + '" ' + (preIds ? 'checked' : '') + ' style="width:20px;height:20px;accent-color:var(--brand)"><div class="grow"><div class="t">' + esc(p.name) + '</div><div class="tiny muted">' + (p.barcode ? esc(p.barcode) : 'No barcode yet') + ' · ' + F(K.C.prodX[p.id].priceMax) + '</div></div><input class="inp" style="width:70px" inputmode="numeric" data-lq="' + p.id + '" value="' + Math.max(1, preIds ? 1 : K.C.prodX[p.id].available) + '"></div>').join('') + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="lbGo">' + ic('dl') + 'Download labels PDF</button>',
  });
  $('#lbGo', sh).onclick = async () => {
    if (!window.jspdf || !window.JsBarcode) return toast('Label tools still loading — try again', true);
    const v = formVals(sh); const pick = $$('[data-lb]', sh).filter((c) => c.checked).map((c) => ({ p: byId('products', c.dataset.lb), n: Math.max(1, Math.floor(num($('[data-lq="' + c.dataset.lb + '"]', sh).value))) }));
    if (!pick.length) return toast('Select at least one item', true);
    for (const it of pick) if (!it.p.barcode) { it.p = Object.assign({}, it.p, { barcode: genBarcode(), useBarcode: true }); await save('products', it.p); }
    const roll = v.fmt === 'roll';
    const doc = roll ? new window.jspdf.jsPDF({ unit: 'mm', format: [50, 30], orientation: 'landscape' }) : new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    const W = roll ? 50 : 70, H = roll ? 30 : 37.125; let k = 0;
    const cv = document.createElement('canvas');
    for (const it of pick) {
      JsBarcode(cv, it.p.barcode, { format: 'CODE128', displayValue: true, fontSize: 18, height: 60, margin: 4 });
      const img = cv.toDataURL('image/png');
      for (let n = 0; n < it.n; n++) {
        let x0, y0;
        if (roll) { if (k) doc.addPage([50, 30], 'landscape'); x0 = 0; y0 = 0; }
        else { const pos = k % 24; if (k && pos === 0) doc.addPage(); x0 = (pos % 3) * W; y0 = Math.floor(pos / 3) * H; }
        doc.setFontSize(7); doc.setFont('helvetica', 'normal'); doc.text(S().businessName.slice(0, 34), x0 + 3, y0 + 4);
        doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.text(doc.splitTextToSize(it.p.name, W - 6)[0], x0 + 3, y0 + 8);
        doc.addImage(img, 'PNG', x0 + 3, y0 + 9.5, W - 6, H - (v.showPrice ? 17 : 12));
        if (v.showPrice) { doc.setFontSize(10); doc.text(fmt(K.C.prodX[it.p.id].priceMax) + ' ' + baseCode(), x0 + W / 2, y0 + H - 2.5, { align: 'center' }); }
        k++;
      }
    }
    saveFile('Labels-' + todayStr() + '.pdf', doc.output('blob')); closeSheet();
  };
}

/* ---------- purchases ---------- */
/* One purchase = all lines saved together. New purchases share a transaction ID (lot.purchaseTxnId, same as their
 * bill); older ones are grouped by date + store + order no. as before. */
const purchKey = (l) => l.purchaseTxnId || ('old|' + (l.purchaseDate || '') + '|' + (l.vendor || l.sourceType || '') + '|' + (l.poNumber || ''));
function purchaseGroups(lots) {
  const billByTxn = {}; (K.raw.bills || []).forEach((b) => { if (b.txnId) billByTxn[b.txnId] = b; });
  const m = new Map();
  lots.forEach((l) => { const k = purchKey(l); if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
  return [...m.entries()].map(([key, ls]) => {
    const f = ls[0]; const cur = f.currency || 'USD';
    const sub = ls.reduce((a, l) => a + num(l.unitCost) * num(l.qty), 0), tax = ls.reduce((a, l) => a + num(l.unitTax) * num(l.qty), 0);
    const total = sub + tax;
    const totalX = ls.reduce((a, l) => a + K.C.lotX[l.id].paidX * num(l.qty), 0);
    const units = ls.reduce((a, l) => a + num(l.qty), 0);
    const bill = f.purchaseTxnId ? billByTxn[f.purchaseTxnId] : null;
    const bx = bill ? billX(bill) : null;
    const stages = {}; ls.forEach((l) => { const s = K.C.lotX[l.id].stage; stages[s] = (stages[s] || 0) + 1; });
    const ships = [...new Set(ls.map((l) => l.shipmentId).filter(Boolean))].map((id) => shipName(id));
    const atSeller = ls.filter((l) => l.collected === false).length; // older lines (no field) count as collected
    // several receipts in one purchase: its lines keep their own seller and date — the purchase shows who it was paid to and the last date
    const sellers = [...new Set(ls.map((l) => l.vendor || '').filter(Boolean))]; const dates = ls.map((l) => l.purchaseDate || '').sort();
    const payee = bill && (K.raw.suppliers || []).find((x) => x.id === bill.supplierId);
    const vendor = sellers.length > 1 ? (payee ? payee.name : 'Several sellers') : f.vendor || '';
    return { atSeller, key, lots: ls, first: f, date: dates[dates.length - 1] || '', vendor, sellers, source: f.sourceType || '', po: f.poNumber || '', txnId: f.purchaseTxnId || '', cur, sub, tax, total, totalX, units, bill, bx, stages, ships };
  }).sort((a, b) => (b.date + (b.first.createdAt || '')).localeCompare(a.date + (a.first.createdAt || '')));
}
const STAGE_BADGE = { us: '<span class="badge acc">Waiting to ship</span>', transit: '<span class="badge info">Shipping</span>', warehouse: '<span class="badge ok">In stock</span>' };
const STAGE_NAME = { us: 'Waiting to ship', transit: 'Shipping', warehouse: 'In stock' };
/** where a receipt's (or purchase's) lines are now: waiting to ship, the step of each shipment (loading, arrived…), in stock — with the units in each when they are split */
function whereOf(lots) {
  const m = new Map();
  lots.forEach((l) => { const st = (K.C.lotX[l.id] || {}).stage || 'us'; const sh = st === 'transit' && l.shipmentId ? byId('shipments', l.shipmentId) : null; const i = sh ? KC.stepOf(sh.status) : -1;
    const k = st === 'transit' ? 'transit|' + (i >= 0 ? i : '') : st; if (!m.has(k)) m.set(k, { st, name: st === 'transit' && i >= 0 ? KC.SHIP_STEPS[i][1] : STAGE_NAME[st] || st, order: st === 'us' ? 0 : st === 'transit' ? 1 + Math.max(0, i) / 10 : 2, units: 0 }); m.get(k).units += num(l.qty); });
  return [...m.values()].sort((a, b) => a.order - b.order);
}
const WHERE_CLS = { us: 'acc', transit: 'info', warehouse: 'ok' };
const whereTxt = (lots) => { const w = whereOf(lots); return w.map((x) => x.name + (w.length > 1 ? ' (' + fmt(x.units) + ')' : '')).join(', '); };
const whereHtml = (lots) => { const w = whereOf(lots); return '<span class="where-b">' + w.map((x) => '<span class="badge ' + (WHERE_CLS[x.st] || '') + '">' + esc(tr(x.name)) + (w.length > 1 ? ' · ' + fmt(x.units) : '') + '</span>').join(' ') + '</span>'; };
/* ---------- the Buy list three ways: by purchase, by receipt (a purchase imported "all in one" still shows its
 * receipts), or every item together as one list (all purchases as one) ---------- */
const BUY_BY = [['purch', 'Purchases'], ['rcpt', 'Receipts'], ['items', 'All items']];
const buyBy = () => (BUY_BY.some((x) => x[0] === K.ui.buyBy) ? K.ui.buyBy : 'purch');
function buyBySeg(inline) { return '<div class="seg buy-by' + (inline ? '' : ' mb') + '" role="group" aria-label="List by"><span class="buy-by-l">List by</span>' + BUY_BY.map(([k, l]) => '<button type="button" class="' + (buyBy() === k ? 'on' : '') + '" data-a="buyBy" data-v="' + k + '" aria-pressed="' + (buyBy() === k) + '">' + l + '</button>').join('') + '</div>'; }
A.buyBy = (el) => { K.ui.buyBy = el.dataset.v; try { localStorage.setItem('aahsso-buyby', K.ui.buyBy); } catch (e) { } render(true); };
try { if (!K.ui.buyBy) K.ui.buyBy = localStorage.getItem('aahsso-buyby') || ''; } catch (e) { }
function buyList(groups) { const b = buyBy(); return b === 'rcpt' ? receiptTable(groups) : b === 'items' ? itemsTable(groups) : purchaseTable(groups); }
/** a line's own receipt inside its purchase: its seller, date and receipt no. */
const rcptKey = (l) => /Added up from \d+ lines on \d+ receipts/.test(l.notes || '') ? '~multi' : String(l.poNumber || '').trim() ? '#' + String(l.poNumber).trim().toLowerCase() : [String(l.vendor || '').toLowerCase().trim(), l.purchaseDate || ''].join('|'); // a receipt no.: one receipt, whatever its suppliers and dates
const lotSum = (ls) => ({ sub: ls.reduce((a, l) => a + num(l.unitCost) * num(l.qty), 0), tax: ls.reduce((a, l) => a + num(l.unitTax) * num(l.qty), 0), units: ls.reduce((a, l) => a + num(l.qty), 0) });
const itemsTxt = (lots) => { const m = new Map(); lots.forEach((l) => { const n = (byId('products', l.productId) || {}).name || '?'; m.set(n, (m.get(n) || 0) + num(l.qty)); }); return [...m].map(([n, q]) => n + ' ×' + q).join(', '); };
/* the Receipts and Purchases lists: every item line on its own row, under a header row for its receipt / purchase.
 * The header carries the receipt's (purchase's) own facts and its totals, in the same columns as the lines. */
// a receipt's suppliers by name (the header has the room): "Costco, Walmart, Mama Ngono", more than 4 → "… +2"
const supList = (ls) => { const m = new Map(); ls.forEach((l) => { const v = String(l.vendor || '').trim(); if (v && !m.has(v.toLowerCase())) m.set(v.toLowerCase(), v); }); const n = [...m.values()]; return n.length > 4 ? n.slice(0, 4).join(', ') + ' +' + (n.length - 4) : n.join(', '); };
function buyLineRows(groups, byRcpt) {
  const rows = [];
  groups.forEach((g) => {
    const m = new Map(); g.lots.forEach((l) => { const k = byRcpt ? rcptKey(l) : ''; if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
    let i = 0; const n = m.size;
    for (const [rk, ls] of m) { i++; const gk = g.key + '§' + rk; const part = byRcpt && n > 1 ? i + ' of ' + n : '';
      ls.forEach((l) => rows.push({ l, p: byId('products', l.productId) || { name: '?' }, g, rk, gk, part, x: K.C.lotX[l.id] || {} })); }
  });
  return rows;
}
const lotsOfRows = (rs) => rs.map((r) => r.l);
function buyLineCols(oneCur, extra) {
  const st = isStore();
  const each = (r) => num(r.l.unitCost) * Math.max(1, num(r.l.pack) || 1);
  const sub = (r) => num(r.l.unitCost) * num(r.l.qty), tax = (r) => num(r.l.unitTax) * num(r.l.qty);
  const gsum = (f) => (rs) => rs.reduce((a, r) => a + f(r), 0);
  const gm = (f) => (rs) => money(gsum(f)(rs), rs[0].g.cur);
  const curTotal = (f) => (rs) => oneCur ? money(dtSum(rs, f), oneCur) : '';
  return [
    { k: 'photo', label: 'Photo', core: true, cls: 'thumbc', v: () => '', html: (r) => photoBtn(r.p, 34, 8) },
    { k: 'item', label: 'Item', core: true, wrap: true, cls: 'si-item', v: (r) => r.p.name, html: (r) => '<b>' + esc(r.p.name) + '</b>' + ([r.p.category, r.l.condition && r.l.condition !== 'New' ? r.l.condition : ''].filter(Boolean).length ? '<span class="dt-sub">' + esc([r.p.category, r.l.condition && r.l.condition !== 'New' ? r.l.condition : ''].filter(Boolean).join(' · ')) + '</span>' : '') },
    { k: 'sup', label: st ? 'Supplier' : 'Seller', core: true, v: (r) => r.l.vendor || '', cls: 'mut' },
    { k: 'date', label: 'Date', core: true, v: (r) => r.l.purchaseDate || '', html: (r) => dtDate(r.l.purchaseDate) },
    { k: 'po', label: 'Receipt no.', v: (r) => r.l.poNumber || '', cls: 'mut' },
    st ? null : { k: 'from', label: 'Bought from', v: (r) => r.l.sourceType || '', cls: 'mut' },
    { k: 'qty', label: 'Qty', core: true, num: true, v: (r) => num(r.l.qty), g: (rs) => '<b>' + fmt(gsum((r) => num(r.l.qty))(rs)) + '</b>', total: (rs) => fmt(dtSum(rs, (r) => num(r.l.qty))) },
    st ? null : { k: 'wt', label: 'Weight', num: true, v: (r) => num(r.l.weightKg) ? Math.round(num(r.l.weightKg) * num(r.l.qty) * 100) / 100 : '', html: (r) => num(r.l.weightKg) ? fmtKg(num(r.l.weightKg) * num(r.l.qty)) : dtNil, g: (rs) => { const w = gsum((r) => num(r.l.weightKg) * num(r.l.qty))(rs); return w ? fmtKg(w) : ''; } },
    { k: 'each', label: 'Price each', core: true, money: true, v: (r) => num(r.l.unitCost), html: (r) => money(num(r.l.unitCost), r.l.currency || r.g.cur), g: () => '' },
    { k: 'subt', label: 'Before tax', money: true, v: sub, html: (r) => money(sub(r), r.g.cur), g: gm(sub), total: curTotal(sub) },
    { k: 'tax', label: 'Tax', core: true, money: true, v: (r) => tax(r) || '', html: (r) => tax(r) ? money(tax(r), r.g.cur) : dtNil, g: (rs) => gsum(tax)(rs) ? gm(tax)(rs) : '', total: curTotal(tax) },
    { k: 'total', label: 'Total', core: true, money: true, cls: 'b', v: (r) => sub(r) + tax(r), html: (r) => money(sub(r) + tax(r), r.g.cur), g: (rs) => '<b>' + gm((r) => sub(r) + tax(r))(rs) + '</b>', total: curTotal((r) => sub(r) + tax(r)) },
    st ? null : { k: 'totalx', label: 'Total (' + baseCode() + ')', money: true, v: (r) => Math.round(num(r.x.paidX) * num(r.l.qty)), g: (rs) => fmt(gsum((r) => num(r.x.paidX) * num(r.l.qty))(rs)), total: (rs) => fmt(dtSum(rs, (r) => num(r.x.paidX) * num(r.l.qty))) },
  ].concat(extra || []).concat([
    st ? null : { k: 'where', label: 'Where', core: true, v: (r) => whereTxt([r.l]), html: (r) => whereHtml([r.l]) + (r.l.shipmentId && r.x.stage === 'transit' ? '<span class="dt-sub">' + esc(shipName(r.l.shipmentId)) + '</span>' : ''), g: (rs) => whereOf(lotsOfRows(rs)).length > 1 ? whereHtml(lotsOfRows(rs)) : '' },
    st ? null : { k: 'ship', label: 'Shipment', v: (r) => r.l.shipmentId ? shipName(r.l.shipmentId) : '', cls: 'mut' },
    st ? null : { k: 'batch', label: 'Batch', v: (r) => lotBatch(r.l), cls: 'mut nowrap' },
    // like the workbook's Purchases Loading: what each unit costs landed, the selling price, and the margin to expect
    st || !seeCost() ? null : { k: 'landed', label: 'Landed / unit', money: true, v: (r) => Math.round(num(r.x.landedUnit)) || '' },
    st || !seeCost() ? null : { k: 'price', label: 'Selling price', money: true, v: (r) => Math.round(num((K.C.prodX[r.l.productId] || {}).priceMax)) || '' },
    st || !seeCost() ? null : { k: 'expm', label: 'Expected margin', num: true, v: (r) => expMargin(r.l), html: (r) => expMarginHtml(r.l) },
  ]);
}
/** (selling price − landed cost per unit) ÷ selling price, in % — null when either is unknown */
const expMargin = (l) => { const p = num((K.C.prodX[l.productId] || {}).priceMax), c = num((K.C.lotX[l.id] || {}).landedUnit); return p > 0 && c > 0 ? Math.round((p - c) / p * 1000) / 10 : null; };
const expMarginHtml = (l) => { const m = expMargin(l); return m == null ? dtNil : '<b style="color:' + (m < 0 ? 'var(--bad)' : m < 20 ? 'var(--warn, #b7791f)' : 'var(--ok)') + '">' + m + '%</b>'; };
function receiptTable(groups) {
  const rows = buyLineRows(groups, true);
  const oneCur = new Set(groups.map((g) => g.cur)).size === 1 ? (groups[0] || {}).cur : null;
  return dataTable({
    id: 'buyRcpt', rows, noun: 'line', limit: 600, footLabel: 'All receipts',
    empty: '<div class="big">🧾</div>No receipts here yet.',
    rowAttr: (r) => ' data-a="openPurchase" data-k="' + esc(r.g.key) + '" data-r="' + esc(r.rk) + '"',
    group: {
      key: (r) => r.gk, noun: 'receipt',
      attr: (rs) => ' data-a="openPurchase" data-k="' + esc(rs[0].g.key) + '" data-r="' + esc(rs[0].rk) + '" title="' + esc(tr('Open this receipt')) + '"',
      title: (rs) => { const ls = lotsOfRows(rs); const multi = rs[0].rk === '~multi'; const ds = ls.map((l) => l.purchaseDate || '').filter(Boolean).sort();
        return '<div class="dt-gh"><b>' + esc(multi ? 'Several receipts (items added up)' : supList(ls) || rs[0].g.vendor || 'Seller not given') + '</b><span>' + [ds.length ? (ds[0] === ds[ds.length - 1] ? fmtDate(ds[0]) : fmtDate(ds[0]) + ' – ' + fmtDate(ds[ds.length - 1])) : fmtDate(rs[0].g.date), ls[0].poNumber ? tr('Receipt') + ' #' + esc(ls[0].poNumber) : '', esc(rs[0].g.txnId || '') + (rs[0].part ? ' · ' + tr('receipt') + ' ' + rs[0].part : ''), rs.length + ' ' + (rs.length === 1 ? tr('line') : tr('lines'))].filter(Boolean).join(' · ') + '</span></div>'; },
    },
    cols: buyLineCols(oneCur),
  });
}
/** every purchase line together, one row per item (all purchases as one): quantities added, average price */
function itemsTable(groups) {
  const m = new Map();
  groups.forEach((g) => g.lots.forEach((l) => { const k = l.productId + '|' + (l.currency || 'USD'); if (!m.has(k)) m.set(k, { pid: l.productId, cur: l.currency || 'USD', lots: [], purch: new Set() }); const o = m.get(k); o.lots.push(l); o.purch.add(g.key); }));
  const rows = [...m.values()].map((o) => { const p = byId('products', o.pid) || {}; const t = lotSum(o.lots); const dates = o.lots.map((l) => l.purchaseDate).filter(Boolean).sort();
    return Object.assign(o, t, { name: p.name || '?', cat: [p.category, p.subcategory].filter(Boolean).join(' · '), total: t.sub + t.tax, avg: t.units ? t.sub / t.units : 0, first: dates[0] || '', last: dates[dates.length - 1] || '', totalX: o.lots.reduce((a, l) => a + K.C.lotX[l.id].paidX * num(l.qty), 0), sellers: [...new Set(o.lots.map((l) => l.vendor).filter(Boolean))] }); });
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const oneCur = new Set(rows.map((r) => r.cur)).size === 1 ? (rows[0] || {}).cur : null;
  const curTotal = (f) => (rs) => oneCur ? money(dtSum(rs, f), oneCur) : '';
  const st = isStore();
  return dataTable({
    id: 'buyItems', rows, noun: 'item', limit: 500, footLabel: 'All purchases',
    empty: '<div class="big">📦</div>No items here yet.',
    rowAttr: (r) => ' data-a="itemHistory" data-id="' + esc(r.pid) + '"',
    cols: [
      { k: 'photo', label: 'Photo', core: true, cls: 'thumbc', v: () => '', html: (r) => photoBtn(byId('products', r.pid), 36, 9) },
      { k: 'name', label: 'Item', core: true, wrap: true, cls: 'si-item', v: (r) => r.name, html: (r) => '<b>' + esc(r.name) + '</b>' },
      { k: 'cat', label: 'Category', core: true, v: (r) => r.cat, cls: 'mut' },
      { k: 'units', label: 'Units', core: true, num: true, v: (r) => r.units, total: (rs) => fmt(dtSum(rs, (r) => r.units)) },
      { k: 'avg', label: 'Avg price each', core: true, money: true, v: (r) => r.avg, html: (r) => money(r.avg, r.cur) },
      { k: 'subt', label: 'Before tax', money: true, v: (r) => r.sub, html: (r) => money(r.sub, r.cur), total: curTotal((r) => r.sub) },
      { k: 'tax', label: 'Tax', money: true, v: (r) => r.tax || '', html: (r) => r.tax ? money(r.tax, r.cur) : dtNil, total: curTotal((r) => r.tax) },
      { k: 'total', label: 'Total', core: true, money: true, cls: 'b', v: (r) => r.total, html: (r) => money(r.total, r.cur), total: curTotal((r) => r.total) },
      st ? null : { k: 'totalx', label: 'Total (' + baseCode() + ')', money: true, v: (r) => Math.round(r.totalX), total: (rs) => fmt(dtSum(rs, (r) => r.totalX)) },
      { k: 'lines', label: 'Lines', num: true, v: (r) => r.lots.length, total: (rs) => fmt(dtSum(rs, (r) => r.lots.length)) },
      { k: 'np', label: 'Purchases', core: true, num: true, v: (r) => r.purch.size },
      { k: 'sellers', label: st ? 'Suppliers' : 'Sellers', v: (r) => r.sellers.join(', '), cls: 'mut' },
      { k: 'last', label: 'Last bought', v: (r) => r.last, html: (r) => dtDate(r.last) },
      st ? null : { k: 'where', label: 'Where', core: true, v: (r) => whereTxt(r.lots), html: (r) => whereHtml(r.lots) + (can('containers') && r.lots.some(lotMovable) ? '<button class="btn sm pm-one" data-a="buyItemMove" data-k="' + esc(r.pid + '|' + r.cur) + '">' + ic('chev', 'sm') + 'Move</button>' : '') },
    ],
  });
}
/** Buy → All items: move an item along (waiting → shipment → stock). One line: the Move window at once; several: pick which lines. */
A.buyItemMove = (el) => {
  const [pid, cur] = el.dataset.k.split('|'); const p = byId('products', pid) || {};
  const lotsOf = () => K.raw.lots.filter((l) => l.productId === pid && (l.currency || 'USD') === cur && lotMovable(l)).sort((a, b) => (a.purchaseDate || '').localeCompare(b.purchaseDate || ''));
  const ls = lotsOf(); if (!ls.length) return toast('Nothing to move', true);
  if (ls.length === 1) return pmMove([ls[0].id], true);
  const sh = openSheet({ title: 'Move ' + (p.name || 'item'), wide: true, body: '' });
  sh._refresh = () => {
    const lots = lotsOf(); if (!lots.length) return closeSheet();
    sh._mv = lots.map((l) => l.id); sh._sel = new Set([...(sh._sel || [])].filter((id) => sh._mv.includes(id)));
    setSheetBody(sh, '<div class="small muted mb">' + tr('Bought on several lines. Move one line, or tick some and move them together.') + '</div>' + pmBar(sh, { lots }) +
      '<div class="card tw mb"><table class="t"><thead><tr><th class="pm-tk"><input type="checkbox" id="pmAll" aria-label="Select all lines"' + (sh._mv.every((id) => sh._sel.has(id)) ? ' checked' : '') + '></th><th>Date</th><th>Bought from</th><th>Receipt</th><th class="r">Qty</th><th>Where</th></tr></thead><tbody>' +
      lots.map((l) => '<tr><td class="pm-tk"><input type="checkbox" data-pm="' + l.id + '" aria-label="Select line"' + (sh._sel.has(l.id) ? ' checked' : '') + '></td><td class="nowrap">' + fmtDate(l.purchaseDate) + '</td><td>' + esc(l.vendor || '—') + '</td><td>' + esc(l.poNumber || '—') + '</td><td class="r b">' + fmt(l.qty) + '</td><td class="st">' + whereHtml([l]) + '<button class="btn sm pm-one" data-a="pmMove1" data-id="' + l.id + '">' + ic('chev', 'sm') + 'Move</button></td></tr>').join('') +
      '</tbody></table></div>');
  };
  sh._refresh(); pmWire(sh);
};
function purchaseTable(groups) {
  const today = todayStr(); const st = isStore();
  const pays = (g) => g.bill ? (g.bill.payments || []).filter((p) => num(p.amount) > 0) : [];
  const owed = (g) => g.bx && g.bill.status !== 'cancelled' && g.bx.balance > 0.005 ? g.bx.balance : 0;
  const oneCur = new Set(groups.map((g) => g.cur)).size === 1 ? (groups[0] || {}).cur : null; // totals in purchase currency only when all the same
  const G = (rs) => rs[0].g; const firstOf = (rs, r) => rs.indexOf(r) === 0;
  const uniq = (rows) => { const seen = new Set(); return rows.filter((r) => !seen.has(r.g.key) && seen.add(r.g.key)); }; // one per purchase (footer totals)
  const curTotal = (f) => (rows) => oneCur ? money(dtSum(uniq(rows), (r) => f(r.g)), oneCur) : '';
  // the purchase's own facts (payment, bill): on its header row only — the lines leave them empty
  const pcol = (k, label, core, gf, o) => Object.assign({ k, label, core, v: (r) => { const x = gf(r.g); return typeof x === 'string' && /<[a-z]/i.test(x) ? '' : x; }, html: () => '', g: (rs) => { const x = gf(G(rs)); return x === '' || x == null ? '' : typeof x === 'number' ? money(x, G(rs).cur) : x; } }, o || {});
  const rows = buyLineRows(groups, false);
  return dataTable({
    id: 'buyList', rows, noun: 'line', limit: 600, footLabel: 'All purchases',
    empty: '<div class="big">🛒</div>No purchases here. Tap <b>New purchase</b> each time you buy stock, or import an Excel list inside it.',
    rowAttr: (r) => ' data-a="openPurchase" data-k="' + esc(r.g.key) + '"',
    group: {
      key: (r) => r.g.key, noun: 'purchase',
      attr: (rs) => ' data-a="openPurchase" data-k="' + esc(G(rs).key) + '" title="' + esc(tr('Open this purchase')) + '"',
      title: (rs) => { const g = G(rs); const nR = new Set(g.lots.map(rcptKey)).size;
        return '<div class="dt-gh"><b>' + esc(g.vendor || g.source || 'Seller not given') + '</b><span>' + [fmtDate(g.date), g.po && nR < 2 ? tr('Receipt') + ' #' + esc(g.po) : '', esc(g.txnId || ''), nR > 1 ? nR + ' ' + tr('receipts') : '', rs.length + ' ' + (rs.length === 1 ? tr('line') : tr('lines')), g.atSeller ? '<span class="badge warn">' + (g.atSeller === g.lots.length ? tr('Not collected') : tr('Partly collected')) + '</span>' : ''].filter(Boolean).join(' · ') + '</span></div>'; },
    },
    cols: buyLineCols(oneCur, [
      pcol('paid', 'Paid', true, (g) => g.bx ? g.bx.paid : '', { money: true, total: curTotal((g) => g.bx ? g.bx.paid : 0) }),
      pcol('owed', 'Owed', true, (g) => owed(g) ? '<span style="color:var(--bad);font-weight:600">' + money(owed(g), g.cur) + '</span>' : g.bill ? '<span class="dt-nil">—</span>' : '', { money: true, v: (r) => owed(r.g) || '', total: curTotal(owed) }),
      pcol('due', 'Pay by', false, (g) => { if (!owed(g)) return ''; const d = g.bill.dueDate || g.bill.date; return d < today ? '<span class="badge bad">Overdue · ' + esc(dayMon(d)) + '</span>' : dtDate(d); }, { v: (r) => owed(r.g) ? (r.g.bill.dueDate || r.g.bill.date) : '' }),
      pcol('mode', 'Payment mode', false, (g) => pays(g).length ? esc([...new Set(pays(g).map((p) => p.method || 'Cash'))].join(', ')) : g.bill ? '<span class="badge warn">Not paid</span>' : '', { v: (r) => pays(r.g).length ? [...new Set(pays(r.g).map((p) => p.method || 'Cash'))].join(', ') : r.g.bill ? 'Not paid' : '' }),
      pcol('ref', 'Payment txn ID', false, (g) => esc(pays(g).map((p) => p.ref).filter(Boolean).join(', ')), { v: (r) => pays(r.g).map((p) => p.ref).filter(Boolean).join(', ') }),
      pcol('fees', 'MoMo charges', false, (g) => g.bx && g.bx.fees > 0 ? g.bx.fees : '', { money: true }),
      pcol('phone', st ? 'Supplier phone' : 'Seller phone', false, (g) => esc(g.first.vendorPhone || ''), { v: (r) => r.g.first.vendorPhone || '' }),
    ]),
  });
}
function purchaseRow(g) { // Excel row
  const pays = g.bill ? (g.bill.payments || []).filter((p) => num(p.amount) > 0) : [];
  return { Date: g.date, 'Transaction ID': g.txnId, 'Receipt no': g.po, Seller: g.vendor, 'Bought from': g.source, 'Seller phone': g.first.vendorPhone || '', Items: g.lots.map((l) => ((byId('products', l.productId) || {}).name || '?') + ' x' + num(l.qty)).join('; '), Lines: g.lots.length, Units: g.units, Currency: g.cur, 'Total (before tax)': Math.round(g.sub * 100) / 100, Tax: Math.round(g.tax * 100) / 100, 'Total with tax': Math.round(g.total * 100) / 100, ['Total (' + baseCode() + ')']: Math.round(g.totalX), 'Payment mode': [...new Set(pays.map((p) => p.method))].join(', '), 'Payment txn IDs': pays.map((p) => p.ref).filter(Boolean).join(', '), Paid: g.bx ? g.bx.paid : '', 'MoMo charges': g.bx ? g.bx.fees : '', Owed: g.bx ? Math.max(0, g.bx.balance) : '', Shipment: g.ships.join(', '), 'Collected from seller': g.atSeller ? (g.atSeller === g.lots.length ? 'No' : 'Partly') : 'Yes' };
}
A.purchCollected = async (el) => {
  const g = purchaseGroups(K.raw.lots).find((x) => x.key === el.dataset.k); if (!g) return;
  const at = new Date().toISOString();
  for (const l of g.lots.filter((x) => x.collected === false)) await save('lots', Object.assign({}, byId('lots', l.id), { collected: true, collectedAt: at, collectedBy: K.me.name || '' }));
  refreshSheets(); scheduleRender(); toast('Marked as collected');
};
A.exportPurch = () => xlsxDownload('Purchases-' + todayStr() + '.xlsx', { Purchases: (K._buyGroups || []).map(purchaseRow), 'Purchase lines': (K._buyGroups || []).flatMap((g) => g.lots.map((l) => ({ 'Transaction ID': g.txnId, Date: l.purchaseDate, Store: l.vendor || '', 'Order no': l.poNumber || '', Item: (byId('products', l.productId) || {}).name || '', Currency: l.currency, 'Weight each (kg)': num(l.weightKg) || '', 'Price each': num(l.unitCost), Qty: num(l.qty), Total: Math.round(num(l.unitCost) * num(l.qty) * 100) / 100, 'Line Tax': Math.round(num(l.unitTax) * num(l.qty) * 100) / 100, 'Total with tax': Math.round((num(l.unitCost) + num(l.unitTax)) * num(l.qty) * 100) / 100, 'Regular price': num(l.regularPrice) || '', Condition: l.condition || 'New', Working: l.working || 'Working', Collected: l.collected === false ? 'No' : 'Yes', Shipment: shipName(l.shipmentId), Stage: STAGE_NAME[K.C.lotX[l.id].stage] }))) });
/** One purchase: its lines (tap a line to edit it) and how it was paid. */
A.openPurchase = (el) => {
  const key = el.dataset.k; const rk0 = el.dataset.r || '';
  const g0 = purchaseGroups(K.raw.lots).find((x) => x.key === key); if (!g0) return;
  const sh = openSheet({ title: (g0.vendor || 'Purchase') + (g0.po ? ' · #' + g0.po : ''), wide: true, body: '' });
  // redrawn after a line is edited or deleted (refreshSheets), so figures stay correct
  sh._rk = rk0; // opened from the Receipts list: that receipt's lines (the rest one tap away)
  sh._refresh = () => {
  const g0 = purchaseGroups(K.raw.lots).find((x) => x.key === key); if (!g0) return closeSheet();
  const nR = new Set(g0.lots.map(rcptKey)).size; if (nR < 2) sh._rk = '';
  const rLots = sh._rk ? g0.lots.filter((l) => rcptKey(l) === sh._rk) : null; if (rLots && !rLots.length) sh._rk = '';
  const g = sh._rk ? Object.assign({}, g0, { lots: rLots }) : g0; // the table, moves and repeats: this receipt; the money boxes: the whole purchase
  const cur = (v) => money(v, g.cur);
  const rBar = sh._rk ? (() => { const t = lotSum(rLots); return '<div class="alert info mb rp-ban">' + ic('buy', 'sm') + '<div class="grow"><b>Receipt: ' + esc(receiptOfLots(rLots)) + '</b><span class="sub">' + rLots.length + ' of ' + g0.lots.length + ' lines of this purchase · ' + fmt(t.units) + ' units · ' + cur(t.sub + t.tax) + ' with tax</span></div><button class="btn sm" data-a="purchAllLines">Show all ' + g0.lots.length + ' lines</button></div>'; })()
    : nR > 1 ? '<div class="hint mb">' + nR + ' receipts in this purchase — <a href="#" data-a="purchByRcpt">see them one by one</a></div>' : '';
  sh._mv = can('containers') ? g.lots.filter(lotMovable).map((l) => l.id) : []; if (!sh._mv.length) sh._mv = null; // lines that can move along: waiting to ship → shipment → stock
  sh._sel = new Set([...(sh._sel || [])].filter((id) => sh._mv && sh._mv.includes(id)));
  setSheetBody(sh,
    '<div class="small muted mb">' + fmtDate(g.date) + (g.source && !isStore() ? ' · ' + esc(g.source) : '') + (g.first.vendorPhone ? ' · ' + esc(g.first.vendorPhone) : '') + (g.txnId ? ' · txn ' + esc(g.txnId) : '') + ' · collected from ' + (isStore() ? 'supplier' : 'seller') + ': <b>' + (g.atSeller ? (g.atSeller === g.lots.length ? 'No' : 'partly (' + (g.lots.length - g.atSeller) + ' of ' + g.lots.length + ' lines)') : 'Yes') + '</b></div>' +
    (g.atSeller ? '<div class="alert info mb row between"><span>Goods still at the ' + (isStore() ? 'supplier' : 'seller') + ' — pick them up later.</span><button class="btn sm pri" data-a="purchCollected" data-k="' + esc(g.key) + '">' + ic('check', 'sm') + 'Mark collected</button></div>' : '') +
    '<div class="grid4 mb">' + kpi('Total', cur(g0.total), g0.tax ? 'incl. ' + cur(g0.tax) + ' tax' : g.cur !== baseCode() ? F(g0.totalX) : '') + kpi('Paid', g0.bx ? cur(g0.bx.paid) : '—', g0.bx && g0.bx.fees > 0 ? '+ ' + cur(g0.bx.fees) + ' MoMo charges' : '') + kpi('Owed', g0.bx ? cur(Math.max(0, g0.bx.balance)) : '—') + kpi('Units', fmt(g0.units), g0.lots.length + ' line(s)') + '</div>' +
    rBar + (can('purchases') ? rpBanner(g0) : '') + pmBar(sh, g) +
    '<div class="card tw mb"><table class="t sales"><thead><tr>' + (sh._mv ? '<th class="pm-tk"><input type="checkbox" id="pmAll" aria-label="Select all lines"' + (sh._mv.every((id) => sh._sel.has(id)) ? ' checked' : '') + '></th>' : '') + '<th>Item</th><th class="r">Qty</th>' + (isStore() ? '' : '<th class="r">Weight</th>') + '<th class="r">Price paid</th><th class="r">Tax share</th><th class="r">Line total</th><th>Where</th></tr></thead><tbody>' +
    g.lots.map((l) => { const p = byId('products', l.productId) || { name: '?' }; const sv = num(l.regularPrice) > num(l.unitCost) ? Math.round((1 - num(l.unitCost) / num(l.regularPrice)) * 100) : 0; return '<tr data-a="editLot" data-id="' + l.id + '">' + (sh._mv ? '<td class="pm-tk">' + (sh._mv.includes(l.id) ? '<input type="checkbox" data-pm="' + l.id + '" aria-label="Select ' + esc(p.name) + '"' + (sh._sel.has(l.id) ? ' checked' : '') + '>' : '') + '</td>' : '') + '<td class="wrap"><div class="ph-row">' + photoBtn(p, 36, 9) + '<div>' + esc(p.name) + '<span class="sub">' + esc([l.condition || p.condition || 'New', isStore() ? '' : l.working || 'Working', l.collected === false ? 'at ' + (isStore() ? 'supplier' : 'seller') : '', l.expiry ? 'exp ' + fmtDate(l.expiry) : '', l.reservedFor ? 'for ' + custName(l.reservedFor) : ''].filter(Boolean).join(' · ')) + '</span></div></div></td><td class="r">' + fmtQ(l.qty) + (KC.uomDecimal(uName(p), S()) ? ' <span class="faint">' + esc(uName(p)) + '</span>' : '') + '</td>' + (isStore() ? '' : '<td class="r">' + (num(l.weightKg) ? fmtKg(num(l.weightKg) * num(l.qty)) : '<span class="faint">—</span>') + '</td>') + '<td class="r money">' + cur(l.unitCost) + '</td><td class="r money">' + (num(l.unitTax) ? cur(num(l.unitTax) * num(l.qty)) : '<span class="faint">—</span>') + (sv ? '<span class="sub">−' + sv + '% vs shelf</span>' : '') + '</td><td class="r money b">' + cur((num(l.unitCost) + num(l.unitTax)) * num(l.qty)) + '</td><td class="st">' + lotStageBadge(l) + '<span class="sub">' + esc(shipName(l.shipmentId)) + '</span>' + (sh._mv && sh._mv.includes(l.id) ? '<button class="btn sm pm-one" data-a="pmMove1" data-id="' + l.id + '">' + ic('chev', 'sm') + 'Move</button>' : '') + '</td></tr>'; }).join('') +
    '</tbody></table></div>' +
    (g.bill ? '<h3 class="mb">Payments</h3><div class="card list mb">' + ((g.bill.payments || []).map((p) => billPayRow(p, cur)).join('') || '<div class="empty small">No payment yet.</div>') + '</div><button class="btn" data-a="billOpen" data-id="' + g.bill.id + '">' + ic('wallet') + 'Open bill' + (g.bx.balance > 0.005 ? ' · record payment' : '') + '</button>' : '<div class="tiny muted">Payment details are recorded for purchases added from now on.</div>'));
  };
  sh._refresh(); pmWire(sh);
};
const receiptOfLots = (ls) => rcptKey(ls[0]) === '~multi' ? 'several receipts (items added up)' : receiptLabel(ls);
A.purchAllLines = (el) => { const sh = el.closest('.scrim'); sh._rk = ''; sh._sel = new Set(); sh._refresh(); };
A.purchByRcpt = (el) => { while (K.sheets.length) closeSheet(); K.ui.buyBy = 'rcpt'; try { localStorage.setItem('aahsso-buyby', 'rcpt'); } catch (e) { } if (K.route !== 'buy') location.hash = 'buy'; render(true); };
/* ---------- repeated lines: the same item on several lines of one purchase → one line ----------
 * Same item = same product, condition, state, expiry, where it is (shipment / stock / location), collected and
 * reserved-for. Quantities are added; the money stays exactly the same (price each and tax each = weighted averages).
 * A line already used by a sale, transfer, count or loss is never touched (those point to the line itself). */
function lotRefs() { const s = JSON.stringify(Object.entries(K.raw).filter(([k]) => k !== 'lots' && k !== 'products' && k !== 'settings').map(([, v]) => v)); return (id) => s.includes('"' + id + '"'); }
function lotRepeats(lots, used) {
  used = used || lotRefs();
  const free = (l) => { const x = K.C.lotX[l.id] || {}; return !l.split && !num(x.sold) && !num(x.out) && !num(x.adj) && !used(l.id); };
  const key = (l) => [l.productId, l.condition || 'New', l.working || '', l.expiry || '', l.shipmentId || '', l.inWarehouse ? 1 : 0, l.locationId || '', l.collected === false ? 0 : 1, l.reservedFor || '', l.currency || 'USD'].join('|');
  const m = new Map(); let held = 0; const odd = [];
  lots.forEach((l) => { const k = key(l); if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
  const out = [];
  for (const g of m.values()) {
    if (g.length < 2) continue; const f = g.filter(free); held += g.length - f.length; if (f.length < 2) continue;
    const c = f.map((l) => num(l.unitCost)).filter((v) => v > 0); // a price each 3× another: most likely a wrong pack size — checked by a person, not averaged
    if (c.length && Math.max(...c) > 3 * Math.min(...c)) { odd.push(f); continue; }
    out.push(f);
  }
  return { groups: out, held, odd };
}
async function mergeLots(g) {
  const r = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  const q = g.reduce((a, l) => a + num(l.qty), 0); if (!(q > 0)) return false;
  const V = g.reduce((a, l) => a + num(l.unitCost) * num(l.qty), 0), T = g.reduce((a, l) => a + num(l.unitTax) * num(l.qty), 0);
  const rp = g.filter((l) => num(l.regularPrice) > 0), rq = rp.reduce((a, l) => a + num(l.qty), 0);
  const same = (k) => g.every((l) => String(l[k] ?? '') === String(g[0][k] ?? ''));
  const keep = Object.assign({}, g[0], {
    qty: q, unitCost: r(V / q, 6), unitTax: r(T / q, 8),
    regularPrice: rq ? r(rp.reduce((a, l) => a + num(l.regularPrice) * num(l.qty), 0) / rq, 2) : g[0].regularPrice,
    weightKg: g.find((l) => num(l.weightKg)) ? num(g.find((l) => num(l.weightKg)).weightKg) : g[0].weightKg,
    recvMissing: g.reduce((a, l) => a + num(l.recvMissing), 0) || undefined, recvDamaged: g.reduce((a, l) => a + num(l.recvDamaged), 0) || undefined,
    poNumber: same('poNumber') ? g[0].poNumber : g[0].poNumber, barcode: g[0].barcode,
    notes: [...new Set(g.map((l) => String(l.notes || '').trim()).filter(Boolean))].concat(['Added up from ' + g.length + ' lines: ' + g.map((l) => [l.vendor, l.purchaseDate ? fmtDate(l.purchaseDate) : ''].filter(Boolean).join(' ') + ' ×' + fmt(num(l.qty)) + ' at ' + num(l.unitCost)).join('; ')]).join('; '),
  });
  ['recvMissing', 'recvDamaged'].forEach((k) => { if (keep[k] === undefined) delete keep[k]; });
  if (!(await save('lots', keep))) return false; // the kept line first: if that fails, nothing is lost
  for (const l of g.slice(1)) await remove('lots', l.id);
  return true;
}
async function combineGroups(groups) {
  let ok = 0, bad = 0; K._bulk = (K._bulk || 0) + 1;
  try { for (const g of groups) { if (await mergeLots(g)) ok++; else bad++; } } finally { K._bulk--; if (!K._bulk) recompute(); }
  try { if (K.store.refreshNow && !K.outbox.length) { await K.store.refreshNow(['lots']); recompute(); } } catch (e) { /* offline: the phone's own copy is shown */ }
  refreshSheets(); scheduleRender(); return { ok, bad };
}
function rpBanner(g) {
  const r = lotRepeats(g.lots);
  const oddTxt = r.odd.length ? '<div class="alert mb rp-ban">' + ic('alert', 'sm') + '<div class="grow"><b>Not combined: ' + r.odd.map((x) => esc((byId('products', x[0].productId) || {}).name || '?')).join(', ') + '</b><span class="sub">The same item at very different prices each (' + r.odd.map((x) => x.map((l) => money(l.unitCost, g.cur)).join(' / ')).join('; ') + ') — usually a wrong pack size. Tap the line to correct it.</span></div></div>' : '';
  if (!r.groups.length) return oddTxt;
  const n = r.groups.length, lines = r.groups.reduce((a, x) => a + x.length, 0);
  return '<div class="alert warn mb rp-ban">' + ic('alert', 'sm') + '<div class="grow"><b>' + n + ' item' + (n === 1 ? ' is' : 's are') + ' on more than one line</b> (' + lines + ' lines)<span class="sub">Combine them: one line per item, quantities added — the total stays ' + money(g.total, g.cur) + '.</span></div><button class="btn sm pri" data-a="rpCombine" data-k="' + esc(g.key) + '">Combine repeated lines</button></div>' + oddTxt;
}
/** the preview: what becomes one line, then combine */
function rpConfirm(groups, title) {
  return new Promise((done) => {
    const rows = groups.map((g) => { const p = byId('products', g[0].productId) || {}; const q = g.reduce((a, l) => a + num(l.qty), 0); const cur = g[0].currency || 'USD'; const V = g.reduce((a, l) => a + (num(l.unitCost) + num(l.unitTax)) * num(l.qty), 0);
      return '<tr><td class="wrap">' + esc(p.name || '?') + '<span class="sub">' + g.map((l) => fmt(num(l.qty)) + ' at ' + money(l.unitCost, cur)).join(' + ') + '</span></td><td class="r">' + g.length + '</td><td class="r b">' + fmt(q) + '</td><td class="r money">' + money(V, cur) + '</td></tr>'; }).join('');
    const sh = openSheet({ title, wide: true,
      body: '<p class="small mb">Each item below becomes one line with the quantities added. Prices become the average of its lines, so every total stays exactly the same. Where each part came from is kept in the line\'s notes.</p><div class="card tw"><table class="t"><thead><tr><th>Item</th><th class="r">Lines</th><th class="r">Qty after</th><th class="r">Line total</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
      foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="rpGo">' + ic('check') + 'Combine ' + groups.length + ' item' + (groups.length === 1 ? '' : 's') + '</button>' });
    sh._onClose = () => done(false);
    $('#rpGo', sh).onclick = () => { sh._onClose = null; closeSheet(); done(true); };
  });
}
A.rpCombine = async (el) => {
  const g = purchaseGroups(K.raw.lots).find((x) => x.key === el.dataset.k); if (!g) return;
  const r = lotRepeats(g.lots); if (!r.groups.length) return toast('No repeated lines left');
  if (!(await rpConfirm(r.groups, 'Combine repeated lines'))) return;
  const before = r.groups.reduce((a, x) => a + x.length, 0); const res = await combineGroups(r.groups);
  toast(res.bad ? res.bad + ' item' + (res.bad === 1 ? '' : 's') + ' could not be combined — check your connection and try again' : before + ' lines combined into ' + res.ok + ' · total unchanged', !!res.bad);
};
/** the Buy page: every purchase with repeated lines, and purchases that look entered twice */
A.rpScan = () => { const sh = openSheet({ title: 'Check for repeats', wide: true, body: '' }); sh._refresh = () => setSheetBody(sh, rpScanHTML()); sh._refresh(); };
function rpScanHTML() {
  const used = lotRefs(); const groups = purchaseGroups(K.raw.lots);
  const withRep = groups.map((g) => ({ g, r: lotRepeats(g.lots, used) })).filter((x) => x.r.groups.length);
  // the same receipt saved twice: same seller, date, items and quantities, same total
  const sig = (g) => [String(g.vendor || '').toLowerCase().trim(), g.date || '', Math.round(g.total * 100), g.lots.map((l) => l.productId + '×' + num(l.qty)).sort().join(',')].join('|');
  const bySig = new Map(); groups.forEach((g) => { const k = sig(g); if (!bySig.has(k)) bySig.set(k, []); bySig.get(k).push(g); });
  const twice = [...bySig.values()].filter((x) => x.length > 1);
  const nItems = withRep.reduce((a, x) => a + x.r.groups.length, 0);
  const pRow = (g, extra) => '<div class="li" data-a="openPurchase" data-k="' + esc(g.key) + '"><div class="grow"><b>' + esc(g.vendor || 'Purchase') + '</b> · ' + esc(fmtDate(g.date)) + '<div class="tiny muted">' + fmt(g.lots.length) + ' lines · ' + fmt(g.units) + ' units · ' + money(g.total, g.cur) + (g.txnId ? ' · txn ' + esc(g.txnId) : '') + '</div></div>' + (extra || '') + ic('chev', 'sm') + '</div>';
  return (
    '<h3 class="mb">The same item on several lines</h3>' +
    (withRep.length ? '<div class="row between wrap mb"><span class="small">' + nItems + ' item' + (nItems === 1 ? '' : 's') + ' in ' + withRep.length + ' purchase' + (withRep.length === 1 ? '' : 's') + ' can be combined (totals stay the same).</span><button class="btn pri sm" data-a="rpAll">' + ic('check', 'sm') + 'Combine all</button></div><div class="card list mb">' + withRep.map((x) => pRow(x.g, '<span class="badge warn">' + x.r.groups.length + ' repeated</span>')).join('') + '</div>'
      : '<div class="alert ok mb">' + ic('check', 'sm') + '<div>No purchase has the same item on several lines.</div></div>') +
    '<h3 class="mb mt2">Purchases that look entered twice</h3>' +
    (twice.length ? '<p class="small muted mb">Same seller, date, items, quantities and total. If one is a copy, open it and delete its lines (and its payment) — adding them together would count the goods twice.</p>' + twice.map((x) => '<div class="card list mb">' + x.map((g) => pRow(g)).join('') + '</div>').join('')
      : '<div class="alert ok mb">' + ic('check', 'sm') + '<div>No purchase seems to be saved twice.</div></div>'));
}
A.rpAll = async (el) => {
  const used = lotRefs(); const all = purchaseGroups(K.raw.lots).flatMap((g) => lotRepeats(g.lots, used).groups);
  if (!all.length) return toast('No repeated lines left');
  if (!(await rpConfirm(all, 'Combine repeated lines in all purchases'))) return;
  const before = all.reduce((a, x) => a + x.length, 0); const res = await combineGroups(all);
  toast(res.bad ? res.bad + ' item' + (res.bad === 1 ? '' : 's') + ' could not be combined — try again' : before + ' lines combined into ' + res.ok + ' · totals unchanged', !!res.bad);
};

/* ---------- moving a purchase's items along: waiting to ship → a shipment (and its steps) → in stock; all at once or line by line ---------- */
const lotMovable = (l) => !isStore() && l.sourceType !== 'Local (Cameroon)';
/** where a line is now: waiting, in a shipment (done = already unloaded), or in stock */
function pmWhere(l) { const s = l.shipmentId && byId('shipments', l.shipmentId); if (s) { const i = KC.stepOf(s.status); return { k: 'ship', s, i, done: i >= 3 }; } return { k: (K.C.lotX[l.id] || {}).stage === 'warehouse' ? 'stock' : 'wait' }; }
const pmSelTxt = (sh) => { const n = sh._sel.size; if (!n) return 'Tick lines to move only some of them'; const u = [...sh._sel].reduce((a, id) => a + num((byId('lots', id) || {}).qty), 0); return n + ' line' + (n === 1 ? '' : 's') + ' selected · ' + fmt(u) + ' unit' + (u === 1 ? '' : 's'); };
function pmBar(sh, g) {
  if (!sh._mv) return '';
  const by = new Map();
  g.lots.forEach((l) => { const w = pmWhere(l); const k = w.k === 'ship' ? (w.done ? 'stock' : 's:' + w.s.id) : w.k;
    const o = by.get(k) || { lab: k === 'wait' ? 'Waiting to ship' : k === 'stock' ? 'In stock' : shipName(w.s.id) + ' · ' + tr(KC.SHIP_STEPS[w.i][1]), cls: k === 'wait' ? 'acc' : k === 'stock' ? 'ok' : 'info', u: 0 };
    o.u += num(l.qty); by.set(k, o); });
  return '<div class="card pad mb pm-bar"><div class="pm-where"><span class="tiny muted">Where the units are</span>' + [...by.values()].map((o) => '<span class="badge ' + o.cls + '">' + esc(o.lab) + ' · ' + fmt(o.u) + '</span>').join('') + '</div>' +
    pmAct(sh) + '</div>';
}
// With lines ticked, "Move N selected" becomes the main button and "Move all" steps back.
function pmAct(sh) {
  const n = sh._sel.size, m = sh._mv.length, all = 'Move all ' + m + ' line' + (m === 1 ? '' : 's');
  return '<div class="pm-act' + (n ? ' pm-on' : '') + '" id="pmAct"><span class="hint grow" id="pmN">' + pmSelTxt(sh) + '</span>' + (n
    ? '<button class="btn sm ghost" data-a="pmMoveAll">' + all + '</button><button class="btn pri" data-a="pmMoveSel" id="pmSel">' + ic('chev', 'sm') + 'Move ' + n + ' selected</button>'
    : '<button class="btn sm" data-a="pmMoveSel" id="pmSel" disabled>Move selected</button><button class="btn sm pri" data-a="pmMoveAll">' + ic('chev', 'sm') + all + '</button>') + '</div>';
}
function pmWire(sh) {
  sh.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.pm-tk')) e.stopPropagation(); }); // ticking a line does not open it
  sh.addEventListener('change', (e) => {
    const t = e.target; if (!sh._sel) return;
    if (t.id === 'pmAll') $$('[data-pm]', sh).forEach((c) => { c.checked = t.checked; if (t.checked) sh._sel.add(c.dataset.pm); else sh._sel.delete(c.dataset.pm); });
    else if (t.dataset && t.dataset.pm) { if (t.checked) sh._sel.add(t.dataset.pm); else sh._sel.delete(t.dataset.pm); const a = $('#pmAll', sh); if (a) a.checked = sh._mv.every((id) => sh._sel.has(id)); }
    else return;
    const a = $('#pmAct', sh); if (a) a.outerHTML = pmAct(sh);
  });
}
A.lotMove = (el) => { closeSheet(); pmMove([el.dataset.id], true); }; // one way to move a line: the Move window
A.pmMove1 = (el) => pmMove([el.dataset.id], true, el.closest('.scrim'));
A.pmMoveSel = (el) => { const sh = el.closest('.scrim'); if (!sh._sel || !sh._sel.size) return toast('Tick the lines to move', true); pmMove([...sh._sel], false, sh); };
A.pmMoveAll = async (el) => { const sh = el.closest('.scrim'); if (!sh._mv) return;
  const n = sh._sel ? sh._sel.size : 0;
  if (n && n < sh._mv.length && !(await confirmBox('You ticked ' + n + ' of ' + sh._mv.length + ' lines. Move all ' + sh._mv.length + ' lines anyway?', 'Move all'))) return;
  pmMove(sh._mv.slice(), false, sh); };
/** `qty` units of a line get `patch` (a new shipment, stock…); the rest stays as it is, as its own line of the same purchase */
async function splitLot(lot, qty, patch) {
  qty = Math.floor(qty); const total = num(lot.qty); if (qty <= 0) return true;
  if (qty >= total) return save('lots', Object.assign({}, lot, patch));
  const part = Object.assign({}, lot, patch, { id: uid('l_'), qty, splitFrom: lotGroup(lot) }); delete part.createdAt; delete part.updatedAt; ['recvMissing', 'recvDamaged', 'split'].forEach((k) => delete part[k]);
  const rest = Object.assign({}, lot, { qty: total - qty }); delete rest.split; // shared between branches again when it is received
  return (await save('lots', rest)) && save('lots', part);
}
/** The Move window: which container a line is in — never the container's step (that is moved on the container itself,
 *  with its one Next button). Waiting to ship → a container → (bought locally / taken out) straight to stock. */
function pmMove(ids, one, psh) {
  const lots = ids.map((id) => byId('lots', id)).filter(Boolean); if (!lots.length) return;
  const ws = lots.map(pmWhere); const units = lots.reduce((a, l) => a + num(l.qty), 0);
  const open = K.raw.shipments.filter((s) => KC.stepOf(s.status) < 3 && shipAtPlace(s));
  const inShip = ws.find((w) => w.k === 'ship' && !w.done);
  const sameShip = inShip && ws.every((w) => w.k === 'ship' && !w.done && w.s.id === inShip.s.id);
  // where it most likely goes: waiting → the newest open container (or a new one); in a container → back to waiting
  const def = ws.every((w) => w.k === 'wait') ? (open.length ? open[open.length - 1].id : '__new') : sameShip ? 'wait' : 'wait';
  const shipLab = (s) => shipName(s.id) + ' · ' + tr(KC.SHIP_STEPS[KC.stepOf(s.status)][1]);
  const opt = (v, l) => '<option value="' + esc(v) + '"' + (def === v ? ' selected' : '') + '>' + esc(l) + '</option>';
  const toOpts = opt('wait', tr('Waiting to ship')) + '<optgroup label="' + esc(tr('In a container')) + '">' + open.map((s) => opt(s.id, shipLab(s))).join('') + opt('__new', '+ ' + tr('New container')) + '</optgroup>' + opt('stock', tr('In stock · no shipping'));
  const kindOf = (v) => (v === 'wait' || v === 'stock' ? v : 'ship');
  const p0 = byId('products', lots[0].productId) || {};
  const m = openSheet({
    title: one ? 'Move ' + (p0.name || 'this line') : 'Move ' + lots.length + ' line' + (lots.length === 1 ? '' : 's'),
    body: '<div class="col">' +
      '<div class="small">' + (one ? esc((p0.code ? p0.code + ' · ' : '') + (p0.name || '?')) : lots.length + ' line' + (lots.length === 1 ? '' : 's')) + ' · <b>' + fmt(units) + ' unit' + (units === 1 ? '' : 's') + '</b></div>' +
      (one && num(lots[0].qty) > 1 ? '<div class="pm-qty"><div class="pm-qb"><span class="lbl">' + tr('On this line') + '</span><b>' + fmt(lots[0].qty) + '</b></div><span class="pm-op" aria-hidden="true">−</span>' +
        '<label class="pm-qb pm-qin"><span class="lbl">' + tr('Units to move') + '</span><input class="inp" name="pmQ" inputmode="numeric" value="' + num(lots[0].qty) + '" autocomplete="off"></label><span class="pm-op" aria-hidden="true">=</span>' +
        '<div class="pm-qb pm-left"><span class="lbl">' + tr('Stays where it is') + '</span><b id="pmLeft">0</b></div></div><div class="pm-qerr hide" id="pmQErr" role="alert"></div>' : '') +
      '<div class="pm-now"><span class="lbl">' + tr('Now') + '</span>' + [...new Set(ws.map((w) => w.k === 'wait' ? tr('Waiting to ship') : w.k === 'stock' || w.done ? tr('In stock') : shipLab(w.s)))].map((t) => '<span class="badge">' + esc(t) + '</span>').join(' ') + '</div>' +
      field('Move to', '<select class="inp pm-to" name="pmTo">' + toOpts + '</select>') +
      '<div id="pmNew" class="hide">' + field('New container name', inp('pmName', 'Shipment #' + (K.raw.shipments.length + 1) + ' – ' + MONTHS[new Date().getMonth()] + ' ' + new Date().getFullYear())) + '</div>' +
      (allLocs().length > 1 ? '<div id="pmLocW">' + field('Into', sel('pmLoc', allLocs().map((L) => [L.id, L.name]), K.loc)) + '</div>' : '') +
      '<div class="hint">' + tr('The container\'s step (on the way, arrived, received) is changed on the container itself, for all its items at once.') + '</div>' +
      '<div class="hint" id="pmNote"></div></div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="pmGo">Move</button>',
  });
  const val = (n) => { const e = $('[name=' + n + ']', m); return e ? e.value : ''; };
  const sync = () => {
    const v = val('pmTo'), to = kindOf(v); const s = to === 'ship' && v !== '__new' ? byId('shipments', v) : null;
    const go = $('#pmGo', m); if (go) go.textContent = to === 'stock' ? tr('Move to stock') : to === 'wait' ? tr('Move to waiting to ship') : v === '__new' ? tr('Put in a new container') : tr('Put in') + ' ' + (s && s.name || tr('the container'));
    $('#pmNew', m).classList.toggle('hide', v !== '__new');
    const lw = $('#pmLocW', m); if (lw) lw.classList.toggle('hide', to !== 'stock');
    const notes = [];
    const sold = lots.filter((l, i) => !ws[i].done && ws[i].k !== 'wait' && num((K.C.lotX[l.id] || {}).sold) + num((K.C.lotX[l.id] || {}).out) > 0).length;
    const done = ws.filter((w) => w.done).length;
    if (to === 'stock' && ws.some((w) => w.k === 'ship' && !w.done)) notes.push(tr('They leave their container: no shipping costs, in stock now. To receive a whole container, use its Next step.'));
    else if (to === 'stock' && ws.some((w) => w.k === 'wait')) notes.push(tr('Bought locally or not shipped: straight to stock, with no shipping costs.'));
    if (s && KC.stepOf(s.status) === 2) notes.push(tr('This container has already arrived: these units are counted with it when it is received.'));
    if (to !== 'stock' && sold) notes.push(sold + ' line' + (sold === 1 ? ' has' : 's have') + ' sales already and stay' + (sold === 1 ? 's' : '') + ' where ' + (sold === 1 ? 'it is' : 'they are') + '.');
    if (done) notes.push(done + ' line' + (done === 1 ? ' is' : 's are') + ' already received in stock and stay' + (done === 1 ? 's' : '') + ' there.');
    $('#pmNote', m).innerHTML = notes.map((t) => '<div>' + esc(t) + '</div>').join('');
  };
  const qSync = () => { const qi = $('[name=pmQ]', m); if (!qi) return; const tot = num(lots[0].qty), q = Math.floor(num(qi.value)), bad = qi.value.trim() !== '' && !(q > 0 && q <= tot);
    $('#pmLeft', m).textContent = fmt(Math.max(0, tot - (q > 0 ? Math.min(q, tot) : 0))); $('.pm-left', m).classList.toggle('all', !(q > 0)); qi.classList.toggle('bad', bad);
    const er = $('#pmQErr', m); er.classList.toggle('hide', !bad); er.textContent = bad ? (q > tot ? tr('Only') + ' ' + fmt(tot) + ' ' + tr('units on this line') : tr('Type how many to move (at least 1)')) : ''; };
  m.addEventListener('input', (e) => { if (e.target.name === 'pmQ') qSync(); });
  { const qi = $('[name=pmQ]', m); if (qi) { qi.addEventListener('focus', () => qi.select()); qSync(); } }
  m.addEventListener('change', () => sync());
  sync();
  $('#pmGo', m).onclick = async () => {
    const v = val('pmTo'), to = kindOf(v); if (!v) return toast('Choose where they go', true);
    const q = one && $('[name=pmQ]', m) ? Math.floor(num(val('pmQ'))) : 0;
    if (one && $('[name=pmQ]', m) && !(q > 0 && q <= num(lots[0].qty))) return toast('Type between 1 and ' + fmt(lots[0].qty) + ' units', true);
    let sid = to === 'ship' ? v : ''; const loc = val('pmLoc') || K.loc; let newShip = null;
    if (sid === '__new') {
      const fxRates = Object.assign({}, S().fxRates || { USD: S().fxRate });
      newShip = { id: uid('sh_'), name: val('pmName').trim() || 'Shipment #' + (K.raw.shipments.length + 1), status: 'planning', origin: shipOrigin(lots), destination: shipDest(), size: "40' HC", fxRates, fxRate: fxRates.USD || num(S().fxRate) || 600, costs: [] };
      sid = newShip.id;
    }
    const jobs = []; let moved = 0, mu = 0; const skip = { sold: 0, done: 0 };
    lots.forEach((l, i) => {
      const w = ws[i]; const x = K.C.lotX[l.id] || {}; const used = num(x.sold) + num(x.out) > 0; let patch = null;
      if (w.done) { skip.done++; return; }
      if (to === 'wait') { if (w.k === 'wait') return; if (used) return skip.sold++; patch = { shipmentId: '', inWarehouse: false, locationId: '' }; }
      else if (to === 'ship') { if (w.k === 'ship' && w.s.id === sid) return; if (used) return skip.sold++; patch = { shipmentId: sid, inWarehouse: false, locationId: '' }; }
      else { if (w.k === 'stock') return; if (used) return skip.sold++; patch = { shipmentId: '', inWarehouse: true, locationId: loc }; }
      const n = one && q ? q : num(l.qty); moved++; mu += n;
      jobs.push(() => splitLot(byId('lots', l.id), n, patch));
    });
    if (!jobs.length) { closeSheet(); return toast(skip.sold || skip.done ? 'Nothing moved: ' + [skip.sold ? skip.sold + ' with sales' : '', skip.done ? skip.done + ' already received' : ''].filter(Boolean).join(', ') : 'They are already there'); }
    let bad = 0;
    K._bulk = (K._bulk || 0) + 1;
    try {
      if (newShip && !(await save('shipments', newShip))) return toast('Could not create the shipment — try again', true);
      bad = (await runPool(jobs)).filter((r) => !r).length;
    } finally { K._bulk--; if (!K._bulk) recompute(); }
    closeSheet(); if (psh && psh._sel) psh._sel.clear(); refreshSheets(); scheduleRender();
    const dest = to === 'wait' ? tr('waiting to ship') : to === 'stock' ? tr('stock') : ((byId('shipments', sid) || newShip || {}).name || tr('the container'));
    const parts = [moved + ' line' + (moved === 1 ? '' : 's') + ' (' + fmt(mu) + ' unit' + (mu === 1 ? '' : 's') + ') moved to ' + dest];
    if (skip.sold) parts.push(skip.sold + ' with sales stayed');
    if (skip.done) parts.push(skip.done + ' already received stayed');
    toast(bad ? bad + ' line' + (bad === 1 ? '' : 's') + ' could not be moved — check your connection and try again' : parts.join(' · '), !!bad);
  };
}
A.buyF = (el) => { K.ui.buyF = el.dataset.v; render(true); };
I.buyQ = liveSearch('buyQ');

function findOrCreateProduct(name, cat, sub, cond, barcode, code) {
  const byId_ = KC.byCode(K.raw.products, code); if (byId_) return { p: byId_, isNew: false }; // a Product ID on the line: that item
  const n = name.trim().toLowerCase();
  let p = K.raw.products.find((x) => x.name.trim().toLowerCase() === n && (x.condition || 'New') === (cond || 'New'));
  if (p) { if (barcode && !p.barcode) { p = Object.assign({}, p, { barcode }); return { p, isNew: false, changed: true }; } return { p, isNew: false }; }
  p = { id: uid('pr_'), code: /^P\d{1,9}$/i.test(String(code || '').trim()) ? String(code).trim().toUpperCase() : '', name: name.trim(), category: cat || 'Other', subcategory: sub || '', condition: cond || 'New', barcode: barcode || '', markup: null, minMarkup: null, priceMax: null, priceMin: null };
  return { p, isNew: true };
}

/** Saves a purchase's lines: their products first, then the lines, a few at a time. `progress(done, total)` while it
 *  works. Returns false when some could not be saved — calling it again saves only those (each line saved is marked). */
async function savePurchaseLines(h, lines, progress) {
  const todo = lines.filter((l) => !l._done); if (!todo.length) return true;
  const made = new Map(); const prodJobs = []; const lotJobs = []; let done = 0, total = 0, linesDone = lines.length - todo.length;
  const tick = (isLine) => { done++; if (isLine) linesDone++; if (progress) progress(done, total, linesDone, lines.length); }; // the bar: all the work; the words: the purchase's lines
  K._bulk = (K._bulk || 0) + 1;
  try {
  for (const l of todo) {
    const mk = l.name.trim().toLowerCase() + '|' + (l.condition || 'New');
    if (made.has(mk)) { l._pid = made.get(mk); continue; } // the same new item twice on the receipt: one product
    const r = findOrCreateProduct(l.name, l.category, l.subcategory, l.condition, l.barcode, l.code);
    if (r.isNew) Object.assign(r.p, { unit: l.unit || 'piece', size: l.size || null, sizeUnit: l.sizeUnit || '' });
    if ((l.brand && !r.p.brand) || (l.model && !r.p.model)) { r.p = Object.assign({}, r.p, { brand: r.p.brand || l.brand || '', model: r.p.model || l.model || '' }); r.changed = true; } // brand / model from the receipt
    const dk = r.isNew && typeof isResto === 'function' && isResto() && Drinks.ready() ? Drinks.byName(l.name) : null; // a drink from the catalog: its category, size, crate…
    if (dk) { const fromCat = Drinks.toProduct(dk, null); r.p = Object.assign(fromCat, { id: r.p.id, name: dk.name, barcode: r.p.barcode || '' }); await Drinks.addStockCats([dk]); }
    const ig = r.isNew && !dk && typeof isResto === 'function' && isResto() ? Ingredients.byName(l.name) : null; // an ingredient: its category, unit, tray…
    if (ig) { r.p = Object.assign(Ingredients.toProduct(ig), { id: r.p.id, name: ig.name, barcode: r.p.barcode || '' }); await Drinks.addStockCats([ig]); }
    else if (r.isNew && !dk && l.unit && typeof isResto === 'function' && isResto()) r.p.unit = l.unit;
    if (l.unitEq) { const eq = r.p.unitEq || {}; if (Object.keys(l.unitEq).some((k) => num(eq[k]) !== num(l.unitEq[k]))) { r.p = Object.assign({}, r.p, { unitEq: Object.assign({}, eq, l.unitEq) }); r.changed = true; } } // "1 bag = 25 kg" typed on the purchase: the item remembers it
    if (num(l.pack) > 1 && !KC.packsOf(r.p).some((k) => k.size === num(l.pack))) { r.p = Object.assign({}, r.p, { packs: ((r.p.packs || []).concat([{ name: l.packName || 'pack', size: Math.floor(num(l.pack)), price: null }])).slice(0, 3) }); r.changed = true; } // bought by the pack: sell by the pack too
    else if (!r.p.size && l.size) { r.p = Object.assign({}, r.p, { size: l.size, sizeUnit: l.sizeUnit, unit: r.p.unit || l.unit }); r.changed = true; }
    if (num(l.sellPrice) > 0 && num(r.p.priceMax) !== num(l.sellPrice)) { const was = r.isNew ? null : byId('products', r.p.id); r.p = Object.assign({}, r.p, { priceMax: num(l.sellPrice) }); if (was) r.p = withPriceLog(was, r.p, 'New purchase'); r.changed = true; } // the selling price typed on the purchase: the item's price everywhere, logged in its price changes
    if (l.photo) { try { const ref = await storePhoto(l.photo); r.p = Object.assign({}, r.p, { image: ref, images: [ref].concat(KC.imagesOf(r.p)).slice(0, KC.MAX_PHOTOS) }); r.changed = true; } catch (e) { toast('Photo not saved: ' + e.message, true); } }
    if (l.kitchen !== undefined && typeof isResto === 'function' && isResto() && KC.kitchenOnly(r.p) !== !!l.kitchen) { r.p = Object.assign({}, r.p, { kitchen: !!l.kitchen }); r.changed = true; } // Bar & Resto: for sale, or kept in the kitchen
    if (r.isNew || r.changed) { const pp = r.p; prodJobs.push(async () => { const ok = await save('products', pp); tick(); return ok; }); }
    made.set(mk, r.p.id); l._pid = r.p.id;
  }
  for (const l of todo) {
    const local = h.shipmentId === '__local' || h.sourceType === 'Local (Cameroon)';
    const lot = { id: l._lotId || (l._lotId = uid('l_')), by: K.me.name || K.info.userLabel || '', productId: l._pid, purchaseDate: l.purchaseDate || h.purchaseDate || todayStr(), sourceType: l.sourceType || h.sourceType, vendor: l.vendor || h.vendor || '', vendorPhone: h.vendorPhone || '', weightKg: num(l.weightKg) || null, poNumber: l.poNumber || h.poNumber || '', lotNumber: l.lotNumber || h.lotNumber || '', currency: h.currency || 'USD', buyCountry: local ? '' : h.buyCountry || '', regularPrice: l.regularPrice, unitCost: l.unitCost, unitTax: num(l.unitTax) || 0, qty: l.qty, expiry: l.expiry || '', condition: l.condition || 'New', working: l.working || 'Working', collected: h.puCollected !== 'no', shipmentId: local ? '' : (l.shipmentId || h.shipmentId || ''), inWarehouse: local, locationId: local ? K.loc : '', reservedFor: l.reservedFor || '', notes: l.notes || '', purchaseTxnId: h.purchaseTxnId || '' };
    lotJobs.push(async () => { const ok = await save('lots', lot); if (ok) l._done = true; tick(ok); return ok; });
  }
  total = prodJobs.length + lotJobs.length; if (progress) progress(0, total, linesDone, lines.length);
  if ((await runPool(prodJobs)).some((ok) => !ok)) return false; // an item not saved: its line waits (a retry sends it again)
  return !(await runPool(lotJobs)).some((ok) => !ok);
  } finally { K._bulk--; if (!K._bulk) recompute(); }
}
A.editLot = (el) => {
  const l = byId('lots', el.dataset.id); const p = byId('products', l.productId) || {}; const x = K.C.lotX[l.id];
  const sh = openSheet({
    title: 'Purchase line',
    body: '<div class="col"><div class="ph-row">' + photoBtn(p, 56, 12) + '<div><div class="b">' + esc(p.name) + '</div>' + (l.purchaseTxnId ? '<div class="tiny muted">Purchase txn ' + esc(l.purchaseTxnId) + '</div>' : '') + '</div></div>' + '<div class="grid2">' + field('Date', inp('purchaseDate', l.purchaseDate, 'type="date"')) + (isStore() ? '<input type="hidden" name="sourceType" value="' + esc(l.sourceType || 'Local (Cameroon)') + '">' : field('Bought from', sel('sourceType', KC.SOURCE_TYPES.includes(l.sourceType) || !l.sourceType ? KC.SOURCE_TYPES : KC.SOURCE_TYPES.concat([l.sourceType]), l.sourceType))) + field(isStore() ? 'Supplier' : 'Seller', inp('vendor', l.vendor)) + field('Receipt / order no.', inp('poNumber', l.poNumber)) +
      field('Regular price / unit', inp('regularPrice', l.regularPrice ?? '', 'inputmode="decimal"')) + field('Price paid / unit (' + curSym(l.currency) + ')', inp('unitCost', l.unitCost, 'inputmode="decimal"')) + field('Tax / unit (' + curSym(l.currency) + ')', inp('unitTax', l.unitTax ? Math.round(num(l.unitTax) * 10000) / 10000 : '', 'inputmode="decimal" placeholder="0"')) + field('Quantity', inp('qty', l.qty, 'inputmode="decimal"')) + field('Expiry date', inp('expiry', l.expiry, 'type="date"')) + '</div>' +
      '<div class="grid3">' + field('Condition', sel('condition', KC.CONDITIONS, l.condition || 'New')) + (isStore() ? '<input type="hidden" name="working" value="' + esc(l.working || 'Working') + '">' : field('Working?', sel('working', KC.WORKING, l.working || 'Working'))) + field('Collected from ' + (isStore() ? 'supplier' : 'seller') + '?', sel('collected', [['yes', 'Yes'], ['no', 'No — still at the ' + (isStore() ? 'supplier' : 'seller')]], l.collected === false ? 'no' : 'yes')) + '</div>' +
      (isStore() ? '<input type="hidden" name="shipmentId" value="__local">' : '<input type="hidden" name="shipmentId" value="' + esc(l.inWarehouse ? '__local' : l.shipmentId || '') + '">' + field('Where it is', '<div class="row">' + whereHtml([l]) + (can('containers') && lotMovable(l) ? '<button type="button" class="btn sm" data-a="lotMove" data-id="' + l.id + '">' + ic('chev', 'sm') + 'Move</button>' : '') + '</div>')) + field('Bought for client', sel('reservedFor', custOpts(), l.reservedFor || '')) + field('Notes', inp('notes', l.notes)) +
      (!seeCost() ? '' : isStore() ? '<div class="alert info">Cost per unit: <b class="money">' + F(x.landedUnit) + '</b>' + (x.taxX ? ' (' + F(x.unitX) + ' item + ' + F(x.taxX) + ' tax)' : '') + '</div>'
        : '<div class="alert info">Landed cost per unit: <b class="money">' + F(x.landedUnit) + '</b> (' + F(x.unitX) + ' item' + (x.taxX ? ' + ' + F(x.taxX) + ' tax' : '') + ' + ' + F(x.landedUnit - x.paidX) + ' shipping & customs share)</div>') +
      (x.sold > 0 ? '<div class="hint">' + fmtQ(x.sold) + ' already sold keep their profit' + (seeCost() ? ' · a new price paid applies to the ' + fmtQ(Math.max(0, num(l.qty) - x.sold)) + ' left' : '') + '. The quantity cannot go below ' + fmtQ(lotUsed(l, x)) + '.</div>' : '') +
      lotChangesHTML(l) + '</div>',
    foot: '<button class="btn danger" id="lDel">' + ic('trash') + '</button><button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="lSave">Save</button>',
  });
  $('#lSave', sh).onclick = async () => { const v = formVals(sh); const local = v.shipmentId === '__local'; Object.assign(v, { regularPrice: num(v.regularPrice) || null, unitCost: num(v.unitCost), unitTax: num(v.unitTax) || 0, qty: Math.round(num(v.qty) * 1000) / 1000, shipmentId: local ? '' : v.shipmentId, inWarehouse: local, collected: v.collected !== 'no' }); const used = lotUsed(l, x); if (v.qty < used - 1e-9) return toast(fmtQ(used) + ' of these are already sold or written off — the quantity cannot go below ' + fmtQ(used), true); if (await save('lots', Object.assign({}, l, v))) { closeSheet(); refreshSheets(); scheduleRender(); } };
  $('#lDel', sh).onclick = async () => { if (x.sold > 0) return toast('This line has sales — adjust quantity instead of deleting', true); if (await confirmBox('Delete this purchase line?', 'Delete', true)) { await remove('lots', l.id); closeSheet(); refreshSheets(); scheduleRender(); } };
};
/** Units of a purchase line already gone (sold, written off, missing or damaged on arrival): its quantity cannot go lower. */
function lotUsed(l, x) { return x ? Math.round((Math.max(0, x.out) + Math.max(0, -x.adj) + num(l.recvMissing) + num(l.recvDamaged)) * 1000) / 1000 : 0; }
/** The change log of a purchase line (kept by the server): when, who, price paid / tax / quantity before → after. */
function lotChangeRows(l) {
  const c = seeCost(); const cs = curSym(l.currency);
  return (l.costLog || []).slice().reverse().map((e) => { const b = e.before || {}, a = e.after || {}; const parts = [];
    if (c && num(b.unitCost) !== num(a.unitCost)) parts.push('Price paid ' + fmtQ(b.unitCost) + ' → <b>' + fmtQ(a.unitCost) + '</b> ' + esc(cs));
    if (c && num(b.unitTax) !== num(a.unitTax)) parts.push('Tax ' + fmtQ(b.unitTax) + ' → <b>' + fmtQ(a.unitTax) + '</b> ' + esc(cs));
    if (num(b.qty) !== num(a.qty)) parts.push('Quantity ' + fmtQ(b.qty) + ' → <b>' + fmtQ(a.qty) + '</b>');
    if (!parts.length) return null;
    return { l, e, html: parts.join(' · ') + (num(e.sold) > 0 ? '<span class="pc-s">' + fmtQ(e.sold) + ' already sold kept their profit</span>' : '') }; }).filter(Boolean);
}
function lotChangesHTML(l) {
  const rows = lotChangeRows(l); if (!rows.length) return '';
  return '<div class="lc-box"><div class="ph-sub">Changes to this purchase <span class="hint">(' + rows.length + ')</span></div><table class="t nonum lc-t" data-multi><tbody>' +
    rows.map((r) => '<tr><td class="nowrap">' + esc(fmtDT(r.e.at)) + '<span class="pc-s">' + esc(r.e.by || '') + '</span></td><td>' + r.html + '</td></tr>').join('') + '</tbody></table></div>';
}
/** Item history: every change made to its purchases (price paid, tax, quantity). */
function purchaseChangesCard(p) {
  const rows = [].concat(...K.raw.lots.filter((l) => l.productId === p.id).map(lotChangeRows)).sort((a, b) => String(b.e.at).localeCompare(String(a.e.at)));
  if (!rows.length) return '';
  return '<section class="card mb"><div class="pad"><h3>Purchase changes <span class="hint">(' + rows.length + ')</span></h3><div class="hint">Sales made before a change keep the cost they had — their profit does not move.</div></div><div class="tw"><table class="t lc-t" data-multi><thead><tr><th>When</th><th>Purchase</th><th>Change</th><th>By</th></tr></thead><tbody>' +
    rows.map((r) => '<tr data-a="editLot" data-id="' + r.l.id + '"><td class="nowrap">' + esc(fmtDT(r.e.at)) + '</td><td class="nowrap">' + esc(fmtDate(r.l.purchaseDate)) + (r.l.vendor ? ' · ' + esc(r.l.vendor) : '') + '</td><td data-multi>' + r.html + '</td><td>' + esc(r.e.by || '') + '</td></tr>').join('') + '</tbody></table></div></section>';
}
/** a cell by column name: exact name first (case, spaces and symbols ignored), then a column whose name contains it — except columns matching `avoid` */
function pickCol(row, names, avoid) { const keys = Object.keys(row); for (const n of names) { const k = keys.find((k) => k.toLowerCase().replace(/[^a-z]/g, '') === n.toLowerCase().replace(/[^a-z]/g, '')); if (k && row[k] !== '' && row[k] != null) return row[k]; } for (const n of names) { const k = keys.find((k) => k.toLowerCase().includes(n.toLowerCase()) && !(avoid && avoid.test(k))); if (k && row[k] !== '' && row[k] != null) return row[k]; } return ''; }
function xlDate(v) { if (!v) return ''; if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); } const d = new Date(v); return isNaN(d) ? String(v) : todayStr(d); }
async function readSheet(file) { const buf = await file.arrayBuffer(); const wb = XLSX.read(buf, { type: 'array' }); return wb; }
/* ---------- containers ---------- */
/** where a new shipment leaves from: the country its goods were bought in (or the business's first), and where it arrives: the main place at home */
function shipOrigin(lots) {
  const cs = [...new Set((lots || []).map((l) => l.buyCountry || (l.currency && l.currency !== baseCode() ? KC.countryOfCurrency(l.currency) : '')).filter(Boolean))];
  if (!lots) { const wait = K.raw.lots.filter((l) => !l.shipmentId && !l.inWarehouse && num(l.qty) > 0); if (wait.length) return shipOrigin(wait); } // a new shipment: from where the goods wait
  const c = cs.length === 1 ? cs[0] : lots && lots.length ? '' : KC.buyCountriesOf(S())[0] || '';
  return c ? countryName(c) : '';
}
const shipDest = () => [KC.mainPlaceName(S()), countryName(KC.homeCountry(S()))].filter(Boolean).join(', ');
const stIdx = (st) => KC.SHIP_STATUSES.findIndex((s) => s[0] === st);
A.newShip = () => shipForm(null);
function shipForm(id) {
  const s = id ? byId('shipments', id) : { status: 'planning', origin: shipOrigin(), destination: shipDest(), size: "40' HC", fxRates: Object.assign({}, S().fxRates || { USD: S().fxRate }) };
  const n = K.raw.shipments.length + 1;
  const sh = openSheet({
    title: id ? 'Edit shipment' : 'New shipment',
    body: '<div class="col"><div class="row"><div class="pid-f">' + field('Container ID', inp('code', s.code || '', 'maxlength="24" autocapitalize="characters" autocomplete="off" placeholder="' + esc(KC.nextCode(K.raw.shipments, 'C', 3)) + '"')) + '</div><div class="grow">' + field('Name', inp('name', s.name || 'Shipment #' + n + ' – ' + MONTHS[new Date().getMonth()] + ' ' + new Date().getFullYear())) + '</div></div>' + (id ? '' : shipPickHTML()) + '<h3 class="mt">Container</h3><div class="grid2">' + field('Booking no.', inp('bookingNo', s.bookingNo)) + field('Container no.', inp('containerNo', s.containerNo, 'placeholder="MSCU1234567"')) + field('Seal no.', inp('sealNo', s.sealNo)) + field('Size', sel('size', ["20'", "40'", "40' HC", "45' HC"], s.size)) +
      field('Shipping line', inp('carrier', s.carrier, 'list="shLines" autocomplete="off" placeholder="MSC, Maersk, CMA CGM…"') + '<datalist id="shLines">' + shipLines().map((l) => '<option value="' + esc(l) + '">').join('') + '</datalist>') + field('Clearing agent (Douala)', inp('agent', s.agent)) + field('Ship from', inp('origin', s.origin)) + field('Ship to', inp('destination', s.destination)) + '</div><h3 class="mt">Progress</h3><div class="grid2">' +
      (id ? field('Step', sel('status', KC.SHIP_STEPS.filter(([k]) => k !== 'received' || KC.stepOf(s.status) === 3), KC.SHIP_STEPS[KC.stepOf(s.status)][0]) + (KC.stepOf(s.status) < 3 ? '<div class="hint">' + tr('To put it in stock: Next step → count what arrived.') + '</div>' : '')) : '') + field('Loaded on', inp('loadedAt', s.loadedAt, 'type="date"')) + field('ETD (planned sailing)', inp('etd', s.etd, 'type="date"')) + field('Sailed on', inp('departedAt', s.departedAt, 'type="date"')) + field('ETA (planned arrival)', inp('eta', s.eta, 'type="date"')) + field('Arrived on', inp('arrivedAt', s.arrivedAt, 'type="date"')) + (s.receivedAt ? field('Received on', inp('receivedAt', s.receivedAt, 'type="date"')) : '') + '</div>' + field('Notes', '<textarea class="inp" name="notes">' + esc(s.notes || '') + '</textarea>') + '</div>',
    foot: (id ? '<button class="btn danger" id="sDel">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="sSave">Save</button>',
  });
  $('#sSave', sh).onclick = async () => { const v = formVals(sh); Object.keys(v).filter((k) => k.startsWith('sq_') || k.startsWith('sp_')).forEach((k) => delete v[k]); v.fxRates = Object.assign({}, s.fxRates || S().fxRates || {}); v.fxRate = v.fxRates.USD || num(s.fxRate) || num(S().fxRate) || 600;
    if (!v.status || KC.stepOf(v.status) === KC.stepOf(s.status)) v.status = s.status; // the same step: keep what it was (an older in-between key)
    else if (KC.stepOf(v.status) === 3) v.status = s.status; // in stock only by counting it (Next step)
    v.code = String(v.code || '').toUpperCase().replace(/[\s-]+/g, '');
    if (!v.code) delete v.code; // left empty: keep its ID (a new one gets the next C number)
    const dup = v.code && K.raw.shipments.find((x) => x.id !== id && String(x.code || '').toUpperCase() === v.code);
    if (dup) return toast(tr('Container ID') + ' ' + v.code + ' ' + tr('is already used by') + ' ' + (dup.name || dup.code) + '.', true);
    v.carrier = KC.lineName(v.carrier, shipLines()); { const bad = KC.shipDatesCheck(Object.assign({}, s, v), id ? s : null, todayStr()); if (bad) return toast(tr(bad), true); }
    const o = Object.assign({ costs: [] }, s, v, { id: id || uid('sh_') }); const pick = id ? [] : readShipPick(sh);
    if (pick === false) return;
    if (await save('shipments', o)) { for (const [lid, q] of pick) { const l = byId('lots', lid); if (l) await shipUnits(l, q, o.id); } closeSheet(); scheduleRender(); refreshSheets(); if (!id) { openShip(o.id); toast(pick.length ? fmt(pick.reduce((a, x) => a + x[1], 0)) + ' units put in ' + (o.name || 'the shipment') : 'Shipment created — add its items on the Items tab'); } } };
  if (!id) wireShipPick(sh);
  if (id) $('#sDel', sh).onclick = async () => { if (K.raw.lots.some((l) => l.shipmentId === id)) return toast('Remove its items first', true); if (await confirmBox('Delete this shipment?', 'Delete', true)) { await remove('shipments', id); while (K.sheets.length) closeSheet(); scheduleRender(); } };
}
/** the shipping lines to choose from: the usual ones, and any other already used */
const shipLines = () => [...new Set(KC.SHIP_LINES.map((l) => l[0]).concat(K.raw.shipments.map((s) => KC.lineName(s.carrier)).filter(Boolean)))];
const nDays = (n) => fmt(n) + ' ' + tr(n === 1 ? 'day' : 'days');
/** beside a planned date: how it compares with what happened, or how long is left. → [text, tone] or null */
function shipNote(s, k) {
  const d = KC.shipDates(s, todayStr());
  if (k === 'etd') return d.sailed ? (d.sailLate > 0 ? [nDays(d.sailLate) + ' ' + tr('late'), 'warn'] : d.sailLate === null ? null : [tr('sailed on time'), 'ok']) : d.sailOver ? [nDays(d.sailOver) + ' ' + tr('past, not sailed'), 'bad'] : null;
  if (d.arrived) return d.arriveLate === null ? null : d.arriveLate > 0 ? [nDays(d.arriveLate) + ' ' + tr('late'), 'warn'] : [tr('arrived on time'), 'ok'];
  if (d.arriveOver) return [nDays(d.arriveOver) + ' ' + tr('past, not arrived'), 'bad'];
  return d.left === null ? null : [d.left ? tr('arrives in') + ' ' + nDays(d.left) : tr('arrives today'), d.left <= 5 ? 'warn' : ''];
}
// the one thing to know about a container's dates now: late to sail, arriving in…, past the ETA, or how late it came
const shipTiming = (s) => KC.shipDates(s, todayStr()).sailOver ? shipNote(s, 'etd') : shipNote(s, 'eta');
const shipNoteCell = (n) => n ? '<span class="sd-t ' + n[1] + '">' + esc(n[0]) + '</span>' : dtNil;
const shipDue = (s) => { const d = KC.shipDates(s, todayStr()); return d.arrived ? '' : d.sailOver ? -d.sailOver : d.arriveOver ? -d.arriveOver : d.left ?? ''; }; // for sorting: the most overdue first
/** the shipping line and its dates, planned and real (container page) */
function shipWhen(s) {
  const f = (l, v, n) => '<div><span>' + l + '</span><b>' + (v ? esc(v) : '—') + '</b>' + (n ? '<i class="sd-n ' + n[1] + '">' + esc(n[0]) + '</i>' : '') + '</div>'; const D = (d) => (d ? fmtDate(d) : '');
  const no = s.containerNo || s.bookingNo; const url = KC.lineTrack(s.carrier, no); const moves = (s.dateLog || []).filter((e) => e.from);
  return '<div class="recv-facts sd-f">' + f(tr('Shipping line'), s.carrier) + f(tr('Container no.'), s.containerNo) + f(tr('Booking no.'), s.bookingNo) + f('ETD', D(s.etd), shipNote(s, 'etd')) + f(tr('Sailed'), D(s.departedAt)) + f('ETA', D(s.eta), shipNote(s, 'eta')) + f(tr('Arrived'), D(s.arrivedAt)) + '</div>' +
    (url ? '<button type="button" class="btn sm mt" data-a="shipTrack" data-id="' + s.id + '">' + ic('ship', 'sm') + tr('Track with') + ' ' + esc(KC.lineName(s.carrier)) + '</button>' : '') +
    (moves.length ? '<details class="mt"><summary class="small muted">' + tr('Planned dates changed') + ' (' + moves.length + ')</summary><ul class="tiny muted tr-log">' + moves.slice().reverse().map((e) => '<li>' + (e.k === 'etd' ? 'ETD' : 'ETA') + ' ' + esc(fmtDate(e.from)) + ' → ' + esc(e.to ? fmtDate(e.to) : '—') + ' · ' + esc(fmtDate(String(e.at).slice(0, 10))) + (e.by ? ' · ' + esc(e.by) : '') + '</li>').join('') + '</ul></details>' : '');
}
/** open the line's own tracking page; the number is copied, ready to paste there */
A.shipTrack = (el) => { const s = byId('shipments', el.dataset.id); if (!s) return; const no = s.containerNo || s.bookingNo; if (no) copyText(no); window.open(KC.lineTrack(s.carrier, no), '_blank', 'noopener'); };
A.openShip = (el) => openShip(el.dataset.id);
function openShip(id, tab) {
  const sh = openSheet({ title: 'Shipment', wide: true, body: '' }); sh._tab = tab || 'sum'; sh.classList.add('pu-xw'); // the wider window: the Items table has many columns
  sh._refresh = () => {
    const s = byId('shipments', id); if (!s) return closeSheet(); const x = K.C.shipX[s.id];
    $('.sh h2', sh).textContent = shipName(s.id);
    const lots = K.raw.lots.filter((l) => l.shipmentId === id);
    const goods = (K.raw.cargo || []).filter((g) => g.shipmentId === id && !g.cancelled);
    const T = [['sum', 'Overview'], ['items', 'Items (' + lots.length + ')'], ['costs', 'Costs (' + (s.costs || []).length + ')'], ['cargo', tr('Customer goods') + ' (' + goods.length + ')'], ['recv', KC.stepOf(s.status) === 3 ? 'Counts' : 'Count & receive']];
    let body = '<div class="row wrap between mb"><div class="seg">' + T.map(([k, l]) => '<button class="' + (sh._tab === k ? 'on' : '') + '" data-a="shTab" data-v="' + k + '">' + l + '</button>').join('') + '</div><button class="btn sm" data-a="editShip" data-id="' + id + '">' + ic('edit', 'sm') + 'Details</button></div>';
    if (sh._tab === 'sum') {
      const i = KC.stepOf(s.status);
      body += '<div class="card pad mb"><div class="row between"><div><div class="tiny muted">' + esc([s.containerNo, s.size].filter(Boolean).join(' · ') || 'Add container details') + '</div><div class="b">' + esc(s.origin || '') + ' → ' + esc(s.destination || '') + '</div></div><span class="badge brand">' + esc(tr(KC.SHIP_STEPS[i][1])) + '</span></div>' + shipSteps(i) +
        shipWhen(s) + '<div class="tiny muted mt">' + esc([s.loadedAt ? tr('Loaded') + ' ' + fmtDate(s.loadedAt) : '', s.receivedAt ? tr('Received') + ' ' + fmtDate(s.receivedAt) : ''].filter(Boolean).join(' · ')) + '</div>' +
        (can('containers') ? shipNextBtn(s, 'mt') : '') + '</div>' +
        (seeCost() ? '<div class="mb">' + costTiles(s) + '</div>' : '') +
        '<div class="kpis mb">' + kpi('Goods cost', F(x.goodsX), 'tax included, in ' + baseCode()) + kpi('Shipping & receiving', F(x.costsX), 'shipping ' + fmt(x.usX) + ' · receiving ' + fmt(x.cmX)) + kpi('Total landed', F(x.landedX), x.units ? fmt(x.landedX / x.units) + ' F / unit avg' : '') + kpi('Discount captured', F(Math.max(0, x.regularX - x.goodsX)), 'vs regular prices') + '</div>' +
        '<div class="kpis mb">' + kpi('Units', fmt(x.units), fmt(x.unitsSold) + ' sold') + kpi('Revenue', F(x.revenue)) + kpi('Gross profit', F(x.revenue - x.cogs), x.revenue ? pct((x.revenue - x.cogs) / x.revenue * 100) + ' margin' : '') + kpi('Losses', F(x.lossX), 'missing, damaged, theft') + '</div>' +
        '<div class="card pad"><div class="row between"><b>Recovered so far</b><b>' + (x.landedX ? pct(x.revenue / x.landedX * 100) : '—') + ' of landed cost</b></div><div class="bar mt"><i style="width:' + Math.min(100, x.landedX ? x.revenue / x.landedX * 100 : 0) + '%;background:var(--accent)"></i></div><div class="tiny muted mt">Remaining stock from this container: ' + F(x.stockX) + ' at cost.</div></div>' +
        (x.unalloc ? '<div class="alert mt">' + F(x.unalloc) + ' of costs could not be assigned to items (e.g. "vehicles only" but no vehicle in the container).</div>' : '');
    } else if (sh._tab === 'items') {
      const free = K.raw.lots.filter((l) => K.C.lotX[l.id].stage === 'us');
      body += '<div class="row wrap mb"><button class="btn pri" data-a="shAddItems" data-id="' + id + '"' + (free.length ? '' : ' disabled') + '>' + ic('plus') + 'Add items waiting to ship (' + free.length + ')</button></div>' +
        '<div class="tiny muted mb">' + (lots.some((l) => num(l.weightKg)) ? 'Total weight: <b>' + fmtKg(lots.reduce((a, l) => a + num(l.weightKg) * num(l.qty), 0)) + '</b> · ' : '') + 'Tip: if you don\'t know exactly what went in, add everything you bought. Record what was missing on the <b>Receive</b> tab or later with a stock count.</div>' +
        '<div class="card">' + dataTable({
          id: 'shipItems', rows: lots, noun: 'line', empty: 'No items yet.',
          cols: [
            { k: 'batch', label: 'Batch', v: (l) => lotBatch(l), html: (l) => batchTag(l) || dtNil },
            { k: 'item', label: 'Item', core: true, wrap: true, cls: 'si-item', v: (l) => (byId('products', l.productId) || {}).name || '', html: (l) => { const p = byId('products', l.productId) || {}; return '<div class="ph-row">' + photoBtn(p, 32, 9) + '<div>' + esc(p.name || '') + '</div></div>'; } },
            { k: 'sup', label: 'Supplier', core: true, v: (l) => l.vendor || '' },
            { k: 'date', label: 'Bought', core: true, v: (l) => l.purchaseDate || '', html: (l) => dtDate(l.purchaseDate) },
            { k: 'qty', label: 'Qty', core: true, num: true, v: (l) => num(l.qty), total: (rows) => fmt(dtSum(rows, (l) => num(l.qty))),
              html: (l) => stIdx(s.status) < 5 && can('containers') ? '<input class="inp sq-in" inputmode="numeric" data-shq="' + l.id + '" value="' + num(l.qty) + '" aria-label="Units shipped">' + (waitOf(l) ? '<div class="tiny faint">+' + fmt(waitOf(l)) + ' ' + tr('waiting') + '</div>' : '') : fmt(l.qty) },
            { k: 'paid', label: 'Paid', core: true, num: true, v: (l) => num(l.unitCost), html: (l) => money(l.unitCost, l.currency) },
            { k: 'landed', label: 'Landed/unit', core: true, money: true, v: (l) => Math.round(K.C.lotX[l.id].landedUnit) },
            seeCost() ? { k: 'sp', label: 'Selling price', core: true, money: true, v: (l) => num((K.C.prodX[l.productId] || {}).priceMax) || '', html: (l) => num((K.C.prodX[l.productId] || {}).priceMax) ? fmt(K.C.prodX[l.productId].priceMax) : '—' } : null,
            seeCost() ? { k: 'em', label: 'Expected margin', core: true, num: true, v: (l) => expMargin(l) ?? '', html: (l) => expMarginHtml(l) } : null,
            { k: 'sold', label: 'Sold', core: true, num: true, v: (l) => K.C.lotX[l.id].sold },
            can('containers') ? { k: 'x', label: '', core: true, v: () => '', html: (l) => '<button class="icon-btn" data-a="shRemoveLot" data-id="' + l.id + '" aria-label="' + esc(tr('Take out of this container')) + '">' + ic('x', 'sm') + '</button>' } : null,
          ].filter(Boolean),
        }) + '</div>';
    } else if (sh._tab === 'cargo') {
      body += cargoShipTab(s);
    } else if (sh._tab === 'costs') {
      const fx = x.fx; const cs = s.costs || [];
      const grp_ = (side) => cs.filter((c) => (c.side || 'US') === side);
      const tbl = (side) => { const g = grp_(side); return '<div class="card mb"><div class="pad row between" style="padding-bottom:4px"><b>' + (side === 'US' ? 'Shipping costs <span class="hint">consolidation, loading, freight, BESC, tests…</span>' : 'Receiving costs <span class="hint">customs, clearing, offloading…</span>') + '</b><b class="money">' + F(g.reduce((a, c) => a + num(c.amount) * KC.rateOf(S(), c.currency || 'USD', s), 0)) + '</b></div><div class="list">' + (g.length ? g.map((c) => '<div class="li" data-a="shCost" data-s="' + id + '" data-c="' + c.id + '"><div class="grow"><div class="t">' + esc(c.category) + '</div><div class="tiny muted">' + esc([c.label, c.paidTo, c.payment ? c.payment.method + (c.payment.ref ? ' txn ' + c.payment.ref : '') + (num(c.payment.fee) > 0 ? ' + ' + money(c.payment.fee, c.currency) + ' charges' : '') : c.billed ? 'on bills to pay' : '', c.date && fmtDate(c.date), { all: 'all items', goods: 'goods only', vehicles: 'vehicles only' }[c.appliesTo || 'all'] || 'one item'].filter(Boolean).join(' · ')) + '</div></div><div class="right b money">' + money(c.amount, c.currency) + '</div></div>').join('') : '<div class="empty small">No costs yet.</div>') + '</div></div>'; };
      body += '<div class="mb">' + costTiles(s) + '</div>' +
        '<div class="tiny muted mb">' + tr('Tap a box to add or change it. Each cost is for the whole container: it is spread over its items by purchase value, so expensive items carry more of the freight and customs.') + '</div>' + tbl('US') + tbl('CM');
    } else {
      const canSplit = trGapsOn() && allLocs().length > 1; const home = sh._recvLoc || s.locationId || K.loc; const others = canSplit ? allLocs().filter((L) => L.id !== home) : []; const inStock = KC.stepOf(s.status) >= 3;
      const spCell = (l) => others.map((L) => '<td class="r">' + (inStock ? (num((l.split || {})[L.id]) ? fmtQ(num(l.split[L.id])) : '—') : '<input class="inp sq-in" inputmode="numeric" data-sp="' + esc(L.id) + '" data-id="' + l.id + '" value="' + ((l.split || {})[L.id] || '') + '" placeholder="0" aria-label="' + esc(L.name) + '">') + '</td>').join('');
      body += '<div class="alert info mb">' + tr('Count the whole container once: enter only what was missing or damaged. Then tap Received · put in stock — all its items can be sold.') + '</div>' +
        '<div class="card tw"><table class="t"><thead><tr><th>' + tr('Product ID') + '</th><th>Item</th><th class="r">Shipped</th><th class="r">Missing</th><th class="r">Damaged</th>' + others.map((L) => '<th class="r">' + tr('To') + ' ' + esc(L.name) + '</th>').join('') + '</tr></thead><tbody>' +
        lots.map((l) => { const p = byId('products', l.productId) || {}; return '<tr><td class="nowrap">' + (p.code ? '<span class="pid-t" title="' + esc(tr('Batch') + ' ' + lotBatch(l)) + '">' + esc(p.code) + '</span>' : '—') + '</td><td class="si-item"><div class="ph-row">' + photoBtn(p, 32, 9) + '<div>' + esc(p.name) + '</div></div></td><td class="r">' + l.qty + '</td><td class="r"><input class="inp sq-in" inputmode="numeric" data-rv="recvMissing" data-id="' + l.id + '" value="' + (l.recvMissing || '') + '" placeholder="0"></td><td class="r"><input class="inp sq-in" inputmode="numeric" data-rv="recvDamaged" data-id="' + l.id + '" value="' + (l.recvDamaged || '') + '" placeholder="0"></td>' + spCell(l) + '</tr>'; }).join('') + '</tbody></table></div>' +
        (others.length && !inStock ? '<p class="hint mt">' + tr('Sharing it between branches? Type what goes straight to each one. The rest stays at') + ' <b>' + esc(locName(home)) + '</b>.</p>' : '') +
        (allLocs().length > 1 ? '<div class="mt">' + field('Unload into', sel('recvLoc', allLocs().map((L) => [L.id, L.name]), home, 'id="recvLoc"')) + '</div>' : '') +
        '<div class="row wrap mt"><button class="btn" data-a="shSaveRecv" data-id="' + id + '">Save counts</button>' + (KC.stepOf(s.status) < 3 ? '<button class="btn pri" data-a="shReceive" data-id="' + id + '">' + ic('check') + tr('Received · put in stock') + '</button>' : '<span class="badge ok">' + tr('Received') + ' ' + fmtDate(s.receivedAt) + '</span>') + '</div>';
    }
    setSheetBody(sh, body);
    const rl = $('#recvLoc', sh); if (rl && trGapsOn() && KC.stepOf(s.status) < 3) rl.onchange = async () => { const to = rl.value; if ((await saveRecv(rl, true)) === false) { rl.value = sh._recvLoc || s.locationId || K.loc; return; } sh._recvLoc = to; sh._refresh(); };
  };
  sh._refresh();
}
A.shTab = (el) => { const sh = el.closest('.scrim'); sh._tab = el.dataset.v; sh._refresh(); };
A.editShip = (el) => shipForm(el.dataset.id);
/** Items in a shipment; moving an empty shipment forward is what left goods "waiting to ship" for ever. */
const shipLots = (sid) => K.raw.lots.filter((l) => l.shipmentId === sid);
function needsItems(s) {
  if (shipLots(s.id).length) return false;
  const w = K.raw.lots.filter((l) => K.C.lotX[l.id].stage === 'us').length;
  toast((s.name || 'This shipment') + ' is empty — add its items first' + (w ? ' (' + w + ' line' + (w === 1 ? '' : 's') + ' waiting to ship)' : ''), true);
  if (w && can('containers')) A.shAddItems({ dataset: { id: s.id } }); return true;
}
/** the one button that moves a container on: Loading → On the way → Arrived · clearing → (count) Received · in stock */
function shipNextBtn(s, cls) {
  const i = KC.stepOf(s.status); if (i >= 3) return '';
  return '<button class="btn pri ship-next' + (cls ? ' ' + cls : '') + '" data-a="shAdvance" data-id="' + s.id + '">' + (i === 2 ? ic('check', 'sm') + tr('Count & receive') : tr('Next') + ': ' + esc(tr(KC.SHIP_STEPS[i + 1][1]))) + ' ' + ic('chev', 'sm') + '</button>';
}
A.shAdvance = async (el) => {
  const s = byId('shipments', el.dataset.id); if (needsItems(s)) return; const i = KC.stepOf(s.status); if (i >= 3) return;
  const next = KC.SHIP_STEPS[i + 1][0];
  if (next === 'received') { const sh = el.closest('.scrim'); if (sh && sh._refresh && sh._tab !== undefined) { sh._tab = 'recv'; sh._refresh(); } else openShip(s.id, 'recv'); return; } // counted first, then in stock
  const dk = { in_transit: 'departedAt', at_port: 'arrivedAt' }[next]; const o = Object.assign({}, s, { status: next }); if (dk && !o[dk]) o[dk] = todayStr();
  if (await save('shipments', o)) { refreshSheets(); scheduleRender(); toast((s.name || 'Shipment') + ': ' + tr(KC.SHIP_STEPS[i + 1][1]).toLowerCase()); }
};
A.shReceive = async (el) => { const s = byId('shipments', el.dataset.id); if (needsItems(s)) return; if ((await saveRecv(el)) === false) return; if (!(await confirmBox(tr('Put everything in') + ' "' + (s.name || 'container') + '" ' + tr('in stock? All its items become available for sale.'), tr('Received · put in stock')))) return; const rl = $('#recvLoc', el.closest('.scrim') || document); if (!(await save('shipments', Object.assign({}, byId('shipments', s.id), { status: 'received', receivedAt: todayStr(), locationId: rl ? rl.value : (s.locationId || K.loc) })))) return; refreshSheets(); scheduleRender(); toast('Items are now in stock'); };
/** save the counts, and what goes to each other branch (the rest stays where the container is unloaded); false: refused */
async function saveRecv(el, moving) {
  const sh = el.closest('.scrim'); const m = new Map(); const at = (id) => { if (!m.has(id)) m.set(id, {}); return m.get(id); };
  $$('[data-rv]', sh).forEach((i) => (at(i.dataset.id)[i.dataset.rv] = Math.max(0, Math.floor(num(i.value)))));
  $$('[data-sp]', sh).forEach((i) => { const o = at(i.dataset.id); o.split = o.split || {}; const v = Math.max(0, num(i.value)); if (v) o.split[i.dataset.sp] = v; });
  const todo = [];
  for (const [id, v] of m) {
    const l = byId('lots', id); if (!l) continue; const n = Object.assign({}, l, v); if (!v.split) n.split = l.split; if (n.split && !Object.keys(n.split).length) delete n.split;
    if (moving && n.split) delete n.split[$('#recvLoc', sh).value]; // what goes to the place it is unloaded into is simply the rest
    const sum = Object.values(v.split || {}).reduce((a, x) => a + x, 0), got = num(l.qty) - num(n.recvMissing) - num(n.recvDamaged);
    if (sum > got + 1e-9) { toast(((byId('products', l.productId) || {}).name || '?') + ': ' + tr('you share') + ' ' + fmtQ(sum) + ', ' + tr('but only') + ' ' + fmtQ(Math.max(0, got)) + ' ' + tr('arrived'), true); return false; }
    if (num(l.recvMissing) !== num(n.recvMissing) || num(l.recvDamaged) !== num(n.recvDamaged) || JSON.stringify(l.split || {}) !== JSON.stringify(n.split || {})) todo.push(n);
  }
  for (const n of todo) if (!(await save('lots', n))) return false;
  return true;
}
A.shSaveRecv = async (el) => { if ((await saveRecv(el)) === false) return; refreshSheets(); scheduleRender(); toast('Counts saved'); };
A.shRemoveLot = async (el) => { const l = byId('lots', el.dataset.id); if (K.C.lotX[l.id].sold > 0) return toast('Item already has sales', true); await unshipUnits(l, num(l.qty)); refreshSheets(); scheduleRender(); toast('Back to waiting to ship'); };
A.shAddItems = (el) => {
  const free = K.raw.lots.filter((l) => K.C.lotX[l.id].stage === 'us');
  if (!free.length) return toast('Nothing is waiting to ship. Record what you bought abroad in Buy first.', true);
  const fixed = el.dataset.id ? byId('shipments', el.dataset.id) : null; const pre = el.dataset.lot ? [el.dataset.lot] : [];
  const open = K.raw.shipments.filter((s) => KC.stepOf(s.status) < 2 && shipAtPlace(s)).sort((a, b) => KC.stepOf(a.status) - KC.stepOf(b.status) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const label = (s) => shipName(s.id) + ' · ' + tr(KC.SHIP_STEPS[KC.stepOf(s.status)][1]);
  const pickBox = fixed ? '' : '<div class="sp-to">' + field(tr('Put them in'), sel('spTo', open.map((s) => [s.id, label(s)]).concat([['__new', '+ ' + tr('New container') + ' (' + KC.nextCode(K.raw.shipments, 'C', 3) + ')']]), open.length ? open[0].id : '__new', 'id="spTo"')) + '</div>';
  const sh = openSheet({ title: fixed ? tr('Add items to') + ' ' + shipName(fixed.id) : tr('Put items in a container'), wide: true, body: pickBox + shipPickHTML(true, pre), foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="afGo" disabled>' + tr('Add to shipment') + '</button>' });
  wireShipPick(sh, (n, u) => { const b = $('#afGo', sh); b.disabled = !n; b.textContent = n ? tr('Add') + ' ' + fmt(u) + ' ' + (u === 1 ? tr('unit') : tr('units')) : tr('Tick the items to add'); });
  $('#afGo', sh).onclick = async () => {
    const pick = readShipPick(sh); if (pick === false) return; if (!pick.length) return toast('Choose at least one item', true);
    let sx = fixed;
    if (!sx) { const to = $('#spTo', sh).value; if (to !== '__new') sx = byId('shipments', to);
      else { const n = K.raw.shipments.length + 1; const o = { id: uid('sh_'), name: 'Shipment #' + n + ' – ' + MONTHS[new Date().getMonth()] + ' ' + new Date().getFullYear(), status: 'planning', origin: shipOrigin(), destination: shipDest(), size: "40' HC", costs: [], fxRates: Object.assign({}, S().fxRates || { USD: S().fxRate }), fxRate: num((S().fxRates || {}).USD) || num(S().fxRate) || 600 };
        if (!(await save('shipments', o))) return; sx = byId('shipments', o.id) || o; } }
    if (!sx) return toast('Choose a container', true);
    if (stIdx(sx.status) >= 3 && !(await confirmLocalAdd(sx, pick))) return; // already in Cameroon: say what this does first
    for (const [lid, q] of pick) { const l = byId('lots', lid); if (l) await shipUnits(l, q, sx.id); }
    closeSheet(); refreshSheets(); scheduleRender(); const units = pick.reduce((x, p) => x + p[1], 0);
    toast(fmt(units) + ' unit' + (units === 1 ? '' : 's') + ' ' + tr('put in') + ' ' + shipName(sx.id) + (stIdx(sx.status) >= 5 ? ' — already in the warehouse, ready to sell' : ''));
  };
};
A.shCost = (el) => {
  const s = byId('shipments', el.dataset.s); const c = el.dataset.c ? (s.costs || []).find((x) => x.id === el.dataset.c) : { side: el.dataset.side, category: el.dataset.cat || '', currency: el.dataset.side === 'CM' ? baseCode() : 'USD', appliesTo: 'all', date: todayStr() };
  const cats = KC.COST_CATEGORIES.filter((x) => x[0] === c.side).map((x) => x[1]); if (c.category && !cats.includes(c.category)) cats.push(c.category);
  const lots = K.raw.lots.filter((l) => l.shipmentId === s.id);
  const sh = openSheet({
    title: (c.id ? 'Edit ' : 'Add ') + (c.side === 'US' ? 'shipping cost' : 'receiving cost'),
    body: '<div class="col">' + field('Cost type', sel('category', cats, c.category || cats[0])) + field('Description', inp('label', c.label, 'placeholder="e.g. Houston port → Katy and back"')) + '<div class="grid2">' + field('Amount', inp('amount', c.amount, 'inputmode="decimal"')) + field('Currency', sel('currency', curOptions(), c.currency)) + field('Paid to', inp('paidTo', c.paidTo)) + field('Date', inp('date', c.date, 'type="date"')) + '</div>' +
      (!c.id && can('suppliers') ? '<div class="card pad"><label class="toggle"><input type="checkbox" name="unpaid" id="ccUnpaid">Not paid yet — add to bills to pay</label><div id="ccSup" class="hide mt">' + supplierSelect('') + '<div class="grid2 mt hide" id="newSup">' + field('New supplier name', inp('newSupplier', c.paidTo || '')) + field('Type', sel('newSupplierType', SUP_TYPES, c.side === 'CM' ? 'Clearing agent' : 'Trucker')) + '</div>' + field('Pay by', inp('billDue', KC.addDays(todayStr(), 14), 'type="date"'), 'mt') + '</div></div>' : '') +
      (!c.id ? '<div id="ccPay"><h3 class="mb">How it was paid</h3>' + payFields(c.amount || '', { kind: 'purchase', currency: c.currency }) + '</div>' : c.payment ? '<div class="alert info">Paid by ' + esc(c.payment.method) + (c.payment.ref ? ' · txn ' + esc(c.payment.ref) : '') + (num(c.payment.fee) > 0 ? ' · charges ' + money(c.payment.fee, c.currency) : '') + (c.txnId ? ' · cost txn ' + esc(c.txnId) : '') + '</div>' : '') +
      (lots.some((l) => (byId('products', l.productId) || {}).category === 'Vehicles') || (c.appliesTo && c.appliesTo !== 'all')
        ? field('Charge this cost to', sel('appliesTo', [['all', 'All items in the shipment (by value)'], ['goods', 'Goods only (not vehicles)'], ['vehicles', 'Vehicles only']].concat(lots.filter((l) => l.id === c.appliesTo).map((l) => [l.id, 'Only: ' + ((byId('products', l.productId) || {}).name || '')])), c.appliesTo || 'all'))
        : '<input type="hidden" name="appliesTo" value="all"><div class="hint">' + tr('For the whole container: spread over all its items by purchase value.') + '</div>') + '</div>',
    foot: (c.id ? '<button class="btn danger" id="cDel">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="cSave">Save cost</button>',
  });
  if ($('#ccPay', sh)) {
    // amount & date come from the cost itself; the payment block only asks mode, charges, txn ID
    $('#ccPay #payBox > .grid2', sh).classList.add('hide');
    setFieldLabel($('#ccPay [name=payAccount]', sh), 'MoMo number / account paid to');
    const mirror = () => { $('#payAmount', sh).value = $('[name=amount]', sh).value; setPayCurrency(sh, $('[name=currency]', sh).value); };
    $('[name=amount]', sh).addEventListener('input', mirror); $('[name=currency]', sh).addEventListener('change', mirror); mirror();
  }
  if ($('#ccUnpaid', sh)) { $('#ccUnpaid', sh).onchange = (e) => { $('#ccSup', sh).classList.toggle('hide', !e.target.checked); if ($('#ccPay', sh)) $('#ccPay', sh).classList.toggle('hide', e.target.checked); }; $('#ccSup [name=supplierId]', sh).onchange = (e) => $('#newSup', sh).classList.toggle('hide', e.target.value !== '__new'); }
  $('#cSave', sh).onclick = async () => { const v = formVals(sh); v.amount = num(v.amount); if (!v.amount) return toast('Enter an amount', true); const unpaid = v.unpaid; const bill = { supplierId: v.supplierId, newSupplier: v.newSupplier || v.paidTo, newSupplierType: v.newSupplierType, dueDate: v.billDue }; let pay = null; if (!c.id && !unpaid) { pay = readPayment(Object.assign({}, v, { payAmount: v.amount, payDate: v.date }), 'purchase'); if (pay === false) return; }
    ['unpaid', 'supplierId', 'newSupplier', 'newSupplierType', 'billDue', 'payAmount', 'payDate', 'payMethod', 'payFee', 'payAccount', 'payAccountOther', 'payRef'].forEach((k) => delete v[k]); const cur = byId('shipments', s.id); const cost = Object.assign({}, c, v, { id: c.id || uid('k_') });
    if (!cost.txnId) cost.txnId = KC.newTxnId('PU', cost.date); if (pay) { cost.payment = pay; if (!cost.paidTo && pay.account) cost.paidTo = pay.account; }
    if (unpaid) { if (!bill.supplierId || bill.supplierId === '__new') { if (!bill.newSupplier) return toast('Choose or name the supplier', true); bill.supplierId = '__new'; } const ok = await createBillFor(Object.assign(bill, { description: cost.category + (cost.label ? ' — ' + cost.label : '') + ' · ' + (cur.name || ''), amount: cost.amount, currency: cost.currency, date: cost.date, shipmentId: s.id, costId: cost.id, txnId: cost.txnId })); if (!ok) return; cost.billed = true; }
    const costs = (cur.costs || []).filter((x) => x.id !== c.id).concat([cost]); if (await save('shipments', Object.assign({}, cur, { costs }))) { closeSheet(); refreshSheets(); scheduleRender(); if (unpaid) toast('Cost added and bill created'); } };
  if (c.id) $('#cDel', sh).onclick = async () => { const cur = byId('shipments', s.id); await save('shipments', Object.assign({}, cur, { costs: cur.costs.filter((x) => x.id !== c.id) })); closeSheet(); refreshSheets(); scheduleRender(); };
};

/* ---------- packs (carton, box…): sold whole, stock kept in pieces ---------- */
function packFields(p) {
  const pk = (p.packs || []).slice(0, 3); while (pk.length < 2) pk.push({});
  const x = K.C.prodX[p.id] || {};
  return '<div class="card pad mt"><h3>Packs <span class="tiny muted">(optional)</span></h3><div class="tiny muted mb">Sell a whole carton or box at once. Stock stays counted in ' + esc(plural2(p.unit || 'piece')) + '. Leave the price empty to use the bulk price.</div>' +
    pk.map((k, i) => '<div class="pk-row">' + sel('pkName' + i, [['', '—']].concat(KC.PACK_NAMES.map((n) => [n, n[0].toUpperCase() + n.slice(1)])), k.name || '') +
      '<label class="pk-of"><span>of</span><input class="inp" name="pkSize' + i + '" inputmode="numeric" data-nofmt value="' + esc(k.size || '') + '" placeholder="24"></label>' +
      (barPrices() ? '' : '<input class="inp" name="pkPrice' + i + '" inputmode="numeric" value="' + esc(k.price || '') + '" placeholder="' + (x.priceMax ? 'Auto' : 'Price') + '" aria-label="Pack price">') + '</div>').join('') +
    (pk.length < 3 ? '<div class="tiny muted">Up to 3 pack sizes.</div>' : '') + '</div>';
}
const plural2 = (w) => /(s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's';
function readPacks(sh, p0) {
  const v = formVals(sh); const out = [];
  for (let i = 0; i < 3; i++) {
    const name = v['pkName' + i]; const size = Math.floor(num(v['pkSize' + i])); const old = ((p0 && p0.packs) || []).find((k) => num(k.size) === Math.floor(num(v['pkSize' + i]))); const price = v['pkPrice' + i] === undefined ? (old ? old.price : null) : v['pkPrice' + i] === '' ? null : num(v['pkPrice' + i]); // a bar's form has no price: keep it
    if (!name && !size) continue;
    if (!name) return 'Choose the pack name (carton, box…)';
    if (!(size > 1)) return 'A ' + name + ' holds at least 2 pieces';
    if (out.some((o) => o.size === size)) return 'Two packs with the same size';
    out.push({ name, size, price: price > 0 ? price : null });
  }
  return out;
}

/* ---------- units & photos ---------- */
/** the units to choose from: yours (Settings → Units of measure) + the item's own */
const unitChoices = (cur) => { const l = KC.unitsOf(S()).map((u) => u.name); if (cur && !l.some((n) => KC.uomKey(n) === KC.uomKey(cur))) l.unshift(cur); return l; };
/** other units this item is bought / sold by: 1 cup = 0.3 kg (its own size, else the one in Settings), and its price */
function uomFields(p) {
  return '<div class="card pad mt"><h3>Other units <span class="tiny muted">(optional)</span></h3><div class="tiny muted mb">Buy or sell it by the cup, the bag, the gram… Stock stays counted in the unit above. Leave a box empty to use your Settings and the item\'s price.</div><div id="uomP"></div></div>';
}
function uomWire(sh, p) {
  sh._uo = { eq: Object.assign({}, p.unitEq || {}), price: Object.assign({}, p.unitPrices || {}), off: new Set((p.unitOff || []).map(KC.uomKey)), extra: Object.keys(p.unitEq || {}) };
  const own = () => ($('[name=unit]', sh) || {}).value || 'piece';
  const draw = () => {
    const o = own(); const ko = KC.uomKey(o); const measured = KC.uomDecimal(o, S()); const u = sh._uo; const x = K.C.prodX[p.id] || {};
    const names = [...new Set(KC.unitsOf(S()).map((z) => z.name).filter((n) => measured && KC.uomFactor(n, o, S())).concat(u.extra))].filter((n) => KC.uomKey(n) !== ko);
    const rest = KC.unitsOf(S()).map((z) => z.name).filter((n) => KC.uomKey(n) !== ko && !names.some((m) => KC.uomKey(m) === KC.uomKey(n)));
    $('#uomP', sh).innerHTML = (names.length ? '<div class="tw"><table class="t nonum uom-t"><thead><tr><th>Sell by</th><th>Size of one</th><th class="r">Price of one</th></tr></thead><tbody>' + names.map((n) => {
      const k = KC.uomKey(n); const auto = KC.uomFactor(n, o, S()); const size = num(u.eq[k]) > 0 ? num(u.eq[k]) : auto; const ap = size && x.priceMax ? KC.uomAutoPrice(x.priceMax, size, S()) : 0;
      return '<tr><td><label class="toggle"><input type="checkbox" data-uoff="' + esc(k) + '"' + (u.off.has(k) ? '' : ' checked') + '><span translate="no">' + esc(n) + '</span></label></td>' +
        '<td><div class="row gap6 nowrap"><span class="hint">1 ' + esc(n) + ' =</span><input class="inp r" style="width:84px" data-ueq="' + esc(k) + '" inputmode="decimal" data-nofmt value="' + esc(u.eq[k] ?? '') + '" placeholder="' + (auto ? esc(String(Math.round(auto * 10000) / 10000)) : '?') + '" aria-label="Size of one ' + esc(n) + '"><span class="hint" translate="no">' + esc(o) + '</span></div></td>' +
        '<td class="r"><input class="inp r" style="width:96px" data-upr="' + esc(k) + '" inputmode="decimal" value="' + esc(u.price[k] ?? '') + '" placeholder="' + (ap ? 'Auto ' + fmt(ap) : 'Auto') + '" aria-label="Price of one ' + esc(n) + '"></td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="hint mb">' + (measured ? 'No other unit converts to ' + esc(o) + ' yet.' : 'Counted by the ' + esc(o) + ' — add a unit below to also sell it another way (e.g. a cup).') + '</div>') +
      (rest.length ? '<div class="row gap6 mt"><select class="inp" style="width:auto" id="uomAddSel"><option value="">+ Add a unit…</option>' + rest.map((n) => '<option translate="no">' + esc(n) + '</option>').join('') + '</select></div>' : '');
  };
  sh._uoDraw = draw; draw();
  sh.addEventListener('change', (e) => {
    if (e.target.matches('[data-uown]')) { draw(); return; }
    if (e.target.id === 'uomAddSel' && e.target.value) { const k = KC.uomKey(e.target.value); if (!sh._uo.extra.includes(k)) sh._uo.extra.push(k); draw(); const i = $('[data-ueq="' + k + '"]', sh); if (i) i.focus(); return; }
    if (e.target.dataset.uoff !== undefined) { const k = e.target.dataset.uoff; if (e.target.checked) sh._uo.off.delete(k); else sh._uo.off.add(k); }
  });
  sh.addEventListener('input', (e) => { const d = e.target.dataset || {}; if (d.ueq !== undefined) sh._uo.eq[d.ueq] = e.target.value; if (d.upr !== undefined) sh._uo.price[d.upr] = e.target.value; });
}
/** what the Other units box saves: { unitEq, unitPrices, unitOff } — or an error */
function readUoms(sh) {
  const u = sh._uo; if (!u) return {}; const own = ($('[name=unit]', sh) || {}).value || 'piece'; const eq = {}, price = {};
  for (const k of Object.keys(u.eq)) { const v = String(u.eq[k] ?? '').trim(); if (!v || k === KC.uomKey(own)) continue; if (!(num(v) > 0)) return 'The size of one ' + k + ' must be above 0'; eq[k] = num(v); }
  for (const k of Object.keys(u.price)) { const v = String(u.price[k] ?? '').trim(); if (v && num(v) > 0) price[k] = num(v); }
  return { unitEq: Object.keys(eq).length ? eq : null, unitPrices: Object.keys(price).length ? price : null, unitOff: u.off.size ? [...u.off] : null };
}
function unitFields(p) {
  return '<div class="grid2 mt">' + field('Stock counted in (unit)', sel('unit', unitChoices(p.unit), p.unit || 'piece', 'data-uown')) + field('Size / weight', '<div class="row gap6"><input class="inp" name="size" value="' + esc(p.size ?? '') + '" inputmode="decimal" placeholder="2.6" style="min-width:0;flex:1">' + sel('sizeUnit', [['', '—']].concat(Object.keys(KC.SIZE_UNITS)), p.sizeUnit || '', 'style="width:auto;flex:none"') + '</div>') + '</div><div class="tiny muted" data-conv style="margin-top:4px"></div>';
}
document.addEventListener('input', (e) => { if (e.target.name === 'size' || e.target.name === 'sizeUnit') convHint(e.target); });
document.addEventListener('change', (e) => { if (e.target.name === 'sizeUnit') convHint(e.target); });
function convHint(el) { const root = el.closest('.card,.sb') || document; const sz = $('[name=size]', root), su = $('[name=sizeUnit]', root), out = $('[data-conv]', root); if (sz && su && out) { const c = KC.convertSize(sz.value, su.value); out.textContent = c ? '= ' + c : ''; } }
/* ---------- an item's photos (up to 8): add several at once, choose the cover, put them in order, remove ---------- */
function galWire(sh) {
  const draw = () => {
    const g = $('#pGal', sh); if (!g) return; const L = sh._imgs; const max = KC.MAX_PHOTOS;
    g.innerHTML = L.map((x, i) => '<div class="gal-t' + (i ? '' : ' cover') + '"><button type="button" class="gal-im" data-gal="view" data-i="' + i + '" aria-label="See photo ' + (i + 1) + '"><img src="' + esc(x.url) + '" alt=""></button>' + (i ? '' : '<span class="gal-c">Cover</span>') +
      '<div class="gal-a">' + (i ? '<button type="button" data-gal="cover" data-i="' + i + '" title="Make it the cover" aria-label="Make photo ' + (i + 1) + ' the cover">★</button><button type="button" data-gal="left" data-i="' + i + '" title="Move left" aria-label="Move photo ' + (i + 1) + ' left">‹</button>' : '') +
      (i < L.length - 1 ? '<button type="button" data-gal="right" data-i="' + i + '" title="Move right" aria-label="Move photo ' + (i + 1) + ' right">›</button>' : '') + '<button type="button" data-gal="rm" data-i="' + i + '" title="Remove" aria-label="Remove photo ' + (i + 1) + '">✕</button></div></div>').join('') +
      (L.length < max ? '<button type="button" class="gal-add" data-gal="add">' + ic('cam') + '<span>' + (L.length ? 'Add photos' : 'Add photos') + '</span><small>' + L.length + ' / ' + max + '</small></button>' : '');
  };
  sh.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-gal]'); if (!b || !sh.contains(b)) return; const L = sh._imgs; const i = +b.dataset.i;
    if (b.dataset.gal === 'add') {
      const got = await photoPicker({ multiple: true, title: 'Photos of the item' }); if (!got) return; const files = [].concat(got);
      const room = KC.MAX_PHOTOS - L.length; files.slice(0, room).forEach((f) => L.push({ file: f, url: URL.createObjectURL(f) }));
      if (files.length > room) toast('Up to ' + KC.MAX_PHOTOS + ' photos per item · ' + (files.length - room) + ' not added', true);
    } else if (b.dataset.gal === 'view') return photoViewer(L.map((x) => x.ref || x.url), i);
    else if (b.dataset.gal === 'cover') L.unshift(L.splice(i, 1)[0]);
    else if (b.dataset.gal === 'left') [L[i - 1], L[i]] = [L[i], L[i - 1]];
    else if (b.dataset.gal === 'right') [L[i + 1], L[i]] = [L[i], L[i + 1]];
    else if (b.dataset.gal === 'rm') L.splice(i, 1);
    draw();
  });
  draw();
}
/** the gallery as saved refs (new photos uploaded now); null when one could not be saved */
async function galRefs(sh) {
  const out = [];
  for (const x of sh._imgs) {
    if (x.ref) { out.push(x.ref); continue; }
    try { x.ref = await storePhoto(x.file); out.push(x.ref); } catch (e) { toast('Photo not saved: ' + e.message, true); return null; }
  }
  return out;
}
A.photoView = (el) => { const p = byId('products', el.dataset.id); if (p && imgSrc(p.image)) photoViewer(KC.imagesOf(p), +el.dataset.i || 0, p.name, { id: p.id }); else if (el.tagName === 'IMG') photoViewer([el.getAttribute('src')], 0); }; // an item's photos (or that picture alone)
A.photoChange = (el) => { const id = el.dataset.id; closeSheet(); A.quickPhoto({ dataset: { id }, classList: { contains: () => false }, isConnected: false }); }; // a new main photo (the others stay)
A.pickPhoto = async (el) => {
  const f = await photoPicker(); if (!f) return;
  const sh = el.closest('.scrim'); sh._photo = f;
  el.innerHTML = '<img src="' + URL.createObjectURL(f) + '">';
};
A.quickPhoto = async (el) => {
  const f = await photoPicker(); if (!f) return;
  const p = byId('products', el.dataset.id); toast('Saving photo…');
  try { const ref = await storePhoto(f); const cur = byId('products', p.id) || p; const np = Object.assign({}, cur, { image: ref, images: [ref].concat(KC.imagesOf(cur)).slice(0, KC.MAX_PHOTOS) }); /* the new photo is the cover; the others stay */ await save('products', np); if (el.classList.contains('ph-btn') && el.isConnected) { const w = parseInt(el.style.width) || 36, r = parseInt(el.style.borderRadius) || 9; el.outerHTML = photoBtn(np, w, r); } scheduleRender(); refreshSheets(); toast('Photo saved'); } catch (e) { toast(e.message, true); }
};

const custOpts = () => [['', '— For stock (anyone can buy) —']].concat(K.raw.customers.slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => [c.id, c.name + (c.phone ? ' · ' + c.phone : '')]));
const custName = (id) => (byId('customers', id) || {}).name || 'customer';

/* ---------- item history: purchases & sales ---------- */
const stats = (arr) => arr.length ? { min: Math.min(...arr), max: Math.max(...arr), avg: arr.reduce((a, b) => a + b, 0) / arr.length, last: arr[arr.length - 1] } : null;
A.itemHistory = (el) => {
  const p = byId('products', el.dataset.id); const x = K.C.prodX[p.id]; const c = seeCost();
  const lots = x.lotIds.map((id) => byId('lots', id)).filter(Boolean).sort((a, b) => (a.purchaseDate || '').localeCompare(b.purchaseDate || ''));
  const buys = lots.map((l) => ({ l, lx: K.C.lotX[l.id] }));
  const buyPrices = buys.map((b) => b.lx.unitX), landed = buys.map((b) => b.lx.landedUnit);
  const sales = []; visibleSales().forEach((s) => { const t = K.C.saleX[s.id]; if (t.status === 'cancelled') return; (s.lines || []).forEach((ln) => { if (ln.productId !== p.id) return; const rq = (ln.returns || []).reduce((a, r) => a + num(r.qty), 0); sales.push({ s, date: saleDate(s), qty: num(ln.qty) - rq, price: num(ln.unitPrice), customer: s.customerName, customerId: s.customerId || s.customerName }); }); });
  sales.sort((a, b) => a.date.localeCompare(b.date));
  const sp = stats(sales.map((r) => r.price)), bp = stats(buyPrices), lp = stats(landed);
  const byCust = {}; sales.forEach((r) => { const o = (byCust[r.customerId] = byCust[r.customerId] || { name: r.customer, times: 0, qty: 0, total: 0, last: '' }); o.times++; o.qty += r.qty; o.total += r.qty * r.price; if (r.date > o.last) o.last = r.date; });
  const byMonth = {}; sales.forEach((r) => { const m = r.date.slice(0, 7); byMonth[m] = (byMonth[m] || 0) + r.qty; });
  const totalSoldQty = sales.reduce((a, r) => a + r.qty, 0), totalBought = lots.reduce((a, l) => a + num(l.qty), 0);
  const sb = (l, v) => '<div><div class="faint tiny">' + l + '</div><b class="money">' + v + '</b></div>';
  K._histRows = { Purchases: buys.map(({ l, lx }) => Object.assign({ Date: l.purchaseDate, Store: l.vendor, Source: l.sourceType, 'Order no': l.poNumber, Container: shipName(l.shipmentId), Qty: l.qty, 'For client': l.reservedFor ? custName(l.reservedFor) : '' }, c ? { ['Paid each (' + baseSym() + ')']: Math.round(lx.unitX), ['Landed each (' + baseSym() + ')']: Math.round(lx.landedUnit) } : {})), Sales: sales.map((r) => ({ Date: r.date, Receipt: r.s.no, Customer: r.customer, Qty: r.qty, ['Price (' + baseSym() + ')']: r.price })), Customers: Object.values(byCust).map((o) => ({ Customer: o.name, Times: o.times, Qty: o.qty, ['Total (' + baseSym() + ')']: Math.round(o.total), 'Last bought': o.last })) };
  K._histRows['Price changes'] = (p.priceHistory || []).slice().reverse().map((e) => Object.assign({ When: e.at, By: e.by, How: e.how, Reason: e.note || '', ['Selling before']: e.before.max, ['Selling after']: e.after.max, ['Lowest before']: e.before.min, ['Lowest after']: e.after.min, ['Wholesale before']: e.before.ws, ['Wholesale after']: e.after.ws }, c && e.cost != null ? { ['Landed cost then']: e.cost } : {}));
  const hs = openSheet({ title: p.name, wide: true, body:
    '<div class="row mb">' + photoBtn(p, 64, 14) + '<div><div class="b">' + esc(p.name) + '</div>' + (KC.imagesOf(p).length > 1 ? '<div class="gal-strip mt">' + KC.imagesOf(p).map((r, i) => '<button type="button" data-a="photoView" data-id="' + p.id + '" data-i="' + i + '" aria-label="Photo ' + (i + 1) + '"><img src="' + esc(imgSrc(r)) + '" alt="" loading="lazy"></button>').join('') + '</div>' : '') + '<div class="tiny muted">' + esc([p.category, p.subcategory, KC.sizeLabel(p)].filter(Boolean).join(' · ')) + '</div>' + (can('export') ? '<button class="btn sm mt" data-a="histXlsx" data-n="' + esc(p.name.replace(/\W+/g, '-')) + '">' + ic('dl', 'sm') + 'Excel</button>' : '') + '</div></div>' +
    priceHistoryCard(p) + purchaseChangesCard(p) +
    '<div class="kpis mb">' + kpi('Times bought', fmt(lots.length), fmt(totalBought) + ' units total', true) + kpi('Times sold', fmt(sales.length), fmt(totalSoldQty) + ' units') + kpi('Customers', fmt(Object.keys(byCust).length)) + kpi('In stock', fmt(x.available), x.reserved ? x.reserved + ' held for clients' : '') + '</div>' +
    '<div class="card pad mb"><h3 class="mb">Selling prices</h3>' + (sp ? '<div class="grid4 small">' + sb('Lowest', F(sp.min)) + sb('Average', F(sp.avg)) + sb('Highest', F(sp.max)) + sb('Last', F(sp.last)) + '</div>' : '<div class="muted small">Not sold yet.</div>') +
    (c ? '<h3 class="mb mt">Buying prices (per unit)</h3>' + (bp ? '<div class="grid4 small">' + sb('Lowest paid', F(bp.min)) + sb('Average paid', F(bp.avg)) + sb('Highest paid', F(bp.max)) + sb('Last paid', F(bp.last)) + '</div><div class="grid4 small mt">' + sb('Lowest ' + (isStore() ? 'with tax' : 'landed'), F(lp.min)) + sb('Average ' + (isStore() ? 'with tax' : 'landed'), F(lp.avg)) + sb('Highest ' + (isStore() ? 'with tax' : 'landed'), F(lp.max)) + sb('Last ' + (isStore() ? 'with tax' : 'landed'), F(lp.last)) + '</div>' + (sp ? '<div class="alert info mt"><div>Average margin on this item: <b>' + pct((sp.avg - lp.avg) / sp.avg * 100) + '</b> (' + F(sp.avg - lp.avg) + ' per unit)</div></div>' : '') : '') : '') + '</div>' +
    '<div class="card mb"><div class="pad"><h3>Who buys it</h3></div><div class="tw"><table class="t"><thead><tr><th>Customer</th><th class="r">Times</th><th class="r">Units</th><th class="r">Total</th><th>Last</th></tr></thead><tbody>' + Object.values(byCust).sort((a, b) => b.qty - a.qty).map((o) => '<tr><td>' + esc(o.name) + '</td><td class="r">' + o.times + '</td><td class="r">' + fmt(o.qty) + '</td><td class="r money">' + fmt(o.total) + '</td><td class="nowrap">' + fmtDate(o.last) + '</td></tr>').join('') + '</tbody></table>' + (sales.length ? '' : '<div class="empty small">No sales yet.</div>') + '</div></div>' +
    (Object.keys(byMonth).length > 1 ? '<div class="card pad mb"><h3>Units sold per month</h3>' + vbars(Object.entries(byMonth).sort().slice(-12).map(([k, v]) => ({ key: k, qty: v })), (r) => MONTHS[+r.key.slice(5) - 1], 'qty') + '</div>' : '') +
    '<div class="card mb"><div class="pad"><h3>Purchase history</h3></div><div class="tw"><table class="t"><thead><tr><th>Date</th><th>Where</th>' + (isStore() ? '' : '<th>Container</th>') + '<th class="r">Qty</th>' + (c ? '<th class="r">Paid</th><th class="r">' + (isStore() ? 'Cost' : 'Landed') + '</th>' : '') + '</tr></thead><tbody>' + buys.slice().reverse().map(({ l, lx }) => '<tr><td class="nowrap">' + fmtDate(l.purchaseDate) + '</td><td>' + esc(l.vendor || l.sourceType || '') + (l.reservedFor ? '<div class="tiny">for ' + esc(custName(l.reservedFor)) + '</div>' : '') + '</td>' + (isStore() ? '' : '<td>' + esc(shipName(l.shipmentId)) + '</td>') + '<td class="r">' + l.qty + '</td>' + (c ? '<td class="r money">' + money(l.unitCost, l.currency) + '</td><td class="r money">' + fmt(lx.landedUnit) + '</td>' : '') + '</tr>').join('') + '</tbody></table></div></div>' +
    '<div class="card mb"><div class="pad"><h3>Sales history</h3></div><div class="tw"><table class="t"><thead><tr><th>Date</th><th>Customer</th><th class="r">Qty</th><th class="r">Price</th></tr></thead><tbody>' + sales.slice().reverse().slice(0, 200).map((r) => '<tr><td class="nowrap">' + fmtDate(r.date) + '</td><td>' + esc(r.customer) + '</td><td class="r">' + r.qty + '</td><td class="r money">' + fmt(r.price) + '</td></tr>').join('') + '</tbody></table></div></div>' });
  hs._hist = p.id;
};
/* ---------- selling prices: every change is logged on the item (who, when, before → after) ---------- */
/** Return newP with a price-history entry when its selling prices differ from oldP's (kept to the last 200). */
function withPriceLog(oldP, newP, how, note) {
  const px = K.C.prodX[oldP.id] || {}; const cost = px.avgCost || 0;
  const b = KC.sellingPrices(oldP, cost, S()), a = KC.sellingPrices(newP, cost, S());
  if (b.max === a.max && b.min === a.min && b.ws === a.ws) return newP;
  const e = { at: new Date().toISOString(), by: K.me.name || K.info.userLabel || '', byId: K.me.id || '', how, note: note || '', before: { max: b.max, min: b.min, ws: b.ws }, after: { max: a.max, min: a.min, ws: a.ws }, cost: Math.round(cost) };
  return Object.assign({}, newP, { priceHistory: (oldP.priceHistory || []).concat([e]).slice(-200) });
}
/** One price cell: the new price on top; under it the old price and the change (or just the price when unchanged). */
const priceCell = (b, a) => {
  if (b === a) return '<span class="pc-v same">' + fmt(a) + '</span><span class="pc-s">no change</span>';
  const ch = b ? (a - b) / b * 100 : 0; const r = Math.abs(ch) >= 100 ? Math.round(Math.abs(ch)) : Math.round(Math.abs(ch) * 10) / 10;
  return '<span class="pc-v ' + (a > b ? 'up' : 'down') + '">' + fmt(a) + '</span><span class="pc-s">was ' + fmt(b) + '</span>' + (b ? '<span class="pc-d ' + (a > b ? 'up' : 'down') + '">' + (ch > 0 ? '+' : '−') + r + '%</span>' : '');
};
/** prices that start on a day, or hold for one branch: in force, replaced or still to come */
function planRows(p) {
  const L = (p.pricePlan || []).slice().sort((a, b) => b.from.localeCompare(a.from)); if (!L.length || !trGapsOn()) return ''; const t = todayStr();
  const on = new Set(allLocs().map((l) => (KC.priceEntryAt(p, l.id, t) || {}).id));
  return '<div class="ph-sub">' + tr('Planned prices') + '</div><div class="mini-list">' + L.map((e) => '<div class="mini" style="cursor:default"><div class="grow"><div class="mini-t">' + esc(e.loc ? locName(e.loc) : tr('All branches')) + ' · ' + tr('from') + ' ' + esc(fmtDate(e.from)) + '</div><div class="mini-d">' + tr('Lowest') + ' ' + (num(e.min) ? fmt(e.min) : '—') + (num(e.high) ? ' · ' + tr('Highest') + ' ' + fmt(e.high) : '') + ' · ' + tr('Wholesale') + ' ' + (num(e.ws) ? fmt(e.ws) : '—') + (e.note ? ' · ' + esc(e.note) : '') + (e.by ? ' · ' + esc(e.by) : '') + '</div></div><div class="right"><div class="mini-v">' + F(e.max) + '</div><span class="badge ' + (e.from > t ? 'info' : on.has(e.id) ? 'ok' : '') + '">' + tr(e.from > t ? 'To come' : on.has(e.id) ? 'In force' : 'Replaced') + '</span></div>' + (can('stockEdit') ? '<button class="icon-btn" data-a="planDel" data-id="' + p.id + '" data-e="' + esc(e.id) + '" aria-label="' + esc(tr('Remove')) + '">' + ic('trash', 'sm') + '</button>' : '') + '</div>').join('') + '</div>';
}
A.planDel = async (el) => {
  const p = byId('products', el.dataset.id); const e = (p.pricePlan || []).find((x) => x.id === el.dataset.e); if (!e) return;
  if (!(await confirmBox(tr('Remove this planned price? The price before it applies again. Sales already made do not change.'), tr('Remove'), true))) return;
  if (await save('products', Object.assign({}, p, { pricePlan: p.pricePlan.filter((x) => x.id !== e.id) }))) { scheduleRender(); reopenHistory(p.id); toast(tr('Planned price removed')); }
};
function priceHistoryCard(p) {
  const x = K.C.prodX[p.id]; const hist = (p.priceHistory || []).slice().reverse();
  const promos = (K.raw.promos || []).filter((pr) => KC.promoCovers(pr, p)).sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  const chip = (l, v, cls) => '<div class="pchip' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span><b>' + F(v) + '</b></div>';
  if (barPrices()) { const mp = menuPricesOf(p.id); return '<section class="card mb ph-card"><div class="ph-head"><h3>Prices</h3><div class="row wrap gap6"><button class="btn sm pri" data-a="priceOnMenu" data-id="' + p.id + '">' + ic('tag', 'sm') + (mp.line ? 'Change on the menu' : 'Put it on the menu') + '</button></div></div>' +
    '<div class="pchips">' + (mp.unit ? chip('Per ' + esc(mp.unitName), mp.unit) : '') + (mp.crate ? chip('Per ' + esc(mp.packName) + ' of ' + mp.size, mp.crate) : '') + (seeCost() ? chip('Cost', x.avgCost, 'cost') : '') + '</div>' + (mp.line ? '<div class="hint ph-empty">Set on the menu — the same in Stock, at the till, on the QR menu and the flyer.</div>' : '<div class="hint ph-empty">Not on the menu yet: put it on the menu to give it a price.</div>') + '</section>'; }
  return '<section class="card mb ph-card"><div class="ph-head"><h3>Prices</h3><div class="row wrap gap6">' + (can('stockEdit') ? '<button class="btn sm pri" data-a="priceSet" data-id="' + p.id + '">' + ic('tag', 'sm') + 'Change price</button><button class="btn sm" data-a="promoFor" data-id="' + p.id + '">Launch a promotion</button>' : '') + '</div></div>' +
    '<div class="pchips">' + (x.promo ? chip('Promo price · ' + esc(x.promo.name), x.promo.price, 'promo') : '') + chip('Selling price', x.priceMax) + chip('Lowest allowed', x.priceMin) + chip('Wholesale', x.priceWholesale) + (seeCost() ? chip('Landed cost', x.avgCost, 'cost') : '') + '</div>' +
    planRows(p) +
    '<div class="ph-sub">Price changes' + (hist.length ? ' <span class="hint">(' + hist.length + ')</span>' : '') + '</div>' +
    (hist.length ? '<div class="ph-tw"><table class="pch-t"><colgroup><col class="c-when"><col class="c-pr"><col class="c-pr"><col class="c-pr"><col class="c-by"><col class="c-how"></colgroup>' +
      '<thead><tr><th class="w-when">When</th><th class="r w-pr">Selling</th><th class="r w-pr">Lowest</th><th class="r w-pr">Wholesale</th><th class="w-by">Changed by</th><th class="w-how">How · reason</th></tr></thead><tbody>' +
      hist.map((e) => { const d = new Date(e.at); return '<tr>' +
        '<td><span class="pc-v">' + esc(fmtDate(e.at.slice(0, 10))) + '</span><span class="pc-s">' + (isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')) + '</span></td>' +
        '<td class="r">' + priceCell(e.before.max, e.after.max) + '</td><td class="r">' + priceCell(e.before.min, e.after.min) + '</td><td class="r">' + priceCell(e.before.ws, e.after.ws) + '</td>' +
        '<td><span class="pc-v ell" title="' + esc(e.by || '') + '">' + esc(e.by || '—') + '</span></td>' +
        '<td><span class="pc-v">' + esc(e.how || '—') + '</span>' + (e.note ? '<span class="pc-s wrap">' + esc(e.note) + '</span>' : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div>'
      : '<div class="hint ph-empty">No price changes recorded yet. Changes made from now on appear here with who made them.</div>') +
    (promos.length ? '<div class="ph-sub">Promotions</div><div class="mini-list">' + promos.map((pr) => { const st = KC.promoStatus(pr); return '<div class="mini" data-a="promoOpen" data-id="' + pr.id + '" role="button" tabindex="0"><div class="grow"><div class="mini-t">' + esc(pr.name || 'Promotion') + '</div><div class="mini-d">' + esc(promoDesc(pr)) + ' · ' + esc(promoDates(pr)) + '</div></div><div class="right"><div class="mini-v">' + F(KC.promoPriceOf(pr, x.priceMax, S())) + '</div>' + promoBadge(st) + '</div></div>'; }).join('') + '</div>' : '') +
    '</section>';
}
A.priceSet = (el) => {
  if (barPrices()) return A.priceOnMenu(el); // a bar sets prices on the menu
  const p = byId('products', el.dataset.id); const x = K.C.prodX[p.id]; const dated = trGapsOn();
  const sh = openSheet({ title: 'Change price · ' + p.name, body: '<div class="col">' +
    (seeCost() ? '<div class="hint">' + costWord(true) + ': <b>' + F(x.avgCost) + '</b> per unit</div>' : '') +
    '<div class="' + (K.info.edition === 'import' ? 'grid4' : 'grid3') + '">' + field('Selling price (' + baseSym() + ')', inp('pmax', x.priceMax, 'inputmode="numeric" id="psMax"')) + field('Lowest allowed', inp('pmin', x.priceMin, 'inputmode="numeric"')) + (K.info.edition === 'import' ? field('Highest allowed', inp('phigh', x.priceHigh || '', 'inputmode="numeric" placeholder="Optional"')) : '') + field('Wholesale', inp('pws', x.priceWholesale, 'inputmode="numeric"')) + '</div>' +
    ((p.packs || []).filter((k) => num(k.size) > 1).length ? '<div class="grid3">' + (p.packs || []).map((k, i) => num(k.size) > 1 ? field('Price per ' + esc(k.name || 'pack') + ' of ' + num(k.size) + ' (' + baseSym() + ')', inp('pk' + i, k.price || '', 'inputmode="numeric" placeholder="Not sold by the ' + esc(k.name || 'pack') + '"')) : '').join('') + '</div>' : '') +
    '<div class="hint" id="psMargin"></div>' +
    (dated ? '<div class="grid2">' + field('Starts on', inp('from', todayStr(), 'type="date" min="' + todayStr() + '"')) + (allLocs().length > 1 ? field('For', sel('ploc', [['', tr('All branches')]].concat(allLocs().map((l) => [l.id, l.name])), '')) : '') + '</div><div class="hint">' + tr('Today and for all branches: the price changes now, everywhere, and ends any planned price already started. Otherwise it starts by itself on that day.') + '</div>' : '') +
    field('Reason <span class="hint">(optional)</span>', inp('note', '', 'placeholder="e.g. new stock cost more, market price, clearing old stock"')) + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="psSave">Save price</button>' });
  const margin = () => { const m = $('#psMargin', sh); if (!m || !seeCost() || !x.avgCost) return; const v = num($('#psMax', sh).value); m.textContent = v ? 'Profit per unit: ' + F(v - x.avgCost) + ' (' + pct((v - x.avgCost) / x.avgCost * 100) + ' markup)' : ''; };
  $('#psMax', sh).addEventListener('input', margin); margin();
  setTimeout(() => { const i = $('#psMax', sh); i.focus(); i.select(); }, 60);
  $('#psSave', sh).onclick = async () => {
    const v = formVals(sh); const mx = num(v.pmax), mn = num(v.pmin), ws = num(v.pws);
    if (!(mx > 0)) return toast('Type the selling price', true);
    if (mn > mx) return toast('The lowest price cannot be above the selling price', true);
    if (ws > mx) return toast('The wholesale price cannot be above the selling price', true);
    const hi = num(v.phigh); if (v.phigh !== undefined && hi && hi < mx) return toast('The highest price cannot be under the selling price', true);
    const packs = (p.packs || []).map((k, i) => (v['pk' + i] === undefined ? k : Object.assign({}, k, { price: num(v['pk' + i]) > 0 ? num(v['pk' + i]) : null }))); // per crate / case
    const np = Object.assign({}, p, { priceMax: mx, priceMin: mn || null, priceWholesale: ws || null, packs }, v.phigh !== undefined ? { priceHigh: hi || null } : {});
    if (dated && ((v.from && v.from !== todayStr()) || v.ploc)) { // starts later, or for one branch only
      if (v.from < todayStr()) return toast(tr('The price cannot start before today'), true);
      const e = { id: uid('pp_'), from: v.from || todayStr(), loc: v.ploc || '', max: mx, min: mn || null, high: hi || null, ws: ws || null, note: String(v.note || '').trim(), by: K.me.name || '', at: new Date().toISOString() };
      const plan = (p.pricePlan || []).filter((q) => !(q.from === e.from && (q.loc || '') === e.loc)).concat([e]); const bad = KC.pricePlanCheck(plan); if (bad) return toast(bad, true);
      if (await save('products', Object.assign({}, p, { pricePlan: plan }))) { closeSheet(); scheduleRender(); reopenHistory(p.id); toast(tr('Price planned') + ' · ' + F(mx) + ' · ' + fmtDate(e.from) + (e.loc ? ' · ' + locName(e.loc) : '')); }
      return;
    }
    if (dated && (p.pricePlan || []).length) np.pricePlan = p.pricePlan.filter((e) => e.from > todayStr());
    const logged = withPriceLog(dated ? KC.pricedAt(p, K.loc, todayStr()) : p, np, 'Price change', v.note);
    if (logged === np && JSON.stringify(packs) === JSON.stringify(p.packs || []) && num(np.priceHigh) === num(x.priceHigh !== undefined ? x.priceHigh : p.priceHigh) && JSON.stringify(np.pricePlan || []) === JSON.stringify(p.pricePlan || [])) { closeSheet(); return toast('No change'); }
    if (await save('products', logged)) { closeSheet(); scheduleRender(); reopenHistory(p.id); toast('Price saved · ' + F(mx)); }
  };
};
/** Redraw an open history modal for this item (prices changed). */
function reopenHistory(pid) { const h = K.sheets.find((s) => s._hist === pid); if (!h) return; const i = K.sheets.indexOf(h); while (K.sheets.length > i) closeSheet(); A.itemHistory({ dataset: { id: pid } }); }
A.histXlsx = (el) => xlsxDownload('History-' + el.dataset.n + '.xlsx', K._histRows);

/* ---------- transfers between branches (send → receive) ---------- */
/** Brocan: transfers keep open gaps (the receiver types what was counted; a manager settles any difference) */
const trGapsOn = () => !!K.info && K.info.edition === 'import';
const trManager = () => can('approve') || can('allLocations');
/* each side does its own part: the sending place sends and cancels, the receiving place counts, a manager at head office
   (or at the sending place) settles a gap. The server checks the same (the place picked travels with every save). */
const trCanReceive = (t) => t.status === 'in_transit' && K.loc === (t.to || 'main') && (can('transfers') || myLocs().some((l) => l.id === t.to));
const trCanCancel = (t) => t.status === 'in_transit' && can('transfers') && K.loc === (t.from || 'main');
const trCanSettle = (t) => trManager() && [t.from || 'main', KC.hoOf(S())].includes(K.loc);
/** who does the next step, when it is not done here */
const trCanAsk = () => trGapsOn() && allLocs().length > 1 && (can('transfers') || can('sell') || can('stockEdit'));
const trCanSend = (t) => t.status === 'requested' && can('transfers') && K.loc === (t.from || 'main');
const trWaitNote = (t) => t.status === 'requested' ? '<p class="small muted mb">' + ic('clock', 'sm') + ' ' + tr('Nothing has left yet.') + ' ' + (trCanSend(t) ? tr('Send all or part of it, or refuse it.') : tr('Waiting for') + ' <b>' + esc(locName(t.from)) + '</b> ' + tr('to send it.')) + '</p>' : t.status === 'in_transit' && K.loc !== (t.to || 'main') ? '<p class="small muted mb">' + ic('clock', 'sm') + ' ' + tr('Counted and received at') + ' <b>' + esc(locName(t.to)) + '</b>' + (allLocs().length > 1 && myLocs().some((l) => l.id === t.to) ? ' · ' + tr('switch to that place at the top to receive it') : '') + '.</p>' : KC.trState(t) === 'gap' && !trCanSettle(t) ? '<p class="small muted mb">' + tr('A manager settles the difference at') + ' ' + esc(locName(KC.hoOf(S()))) + (t.from && t.from !== KC.hoOf(S()) ? ' ' + tr('or') + ' ' + esc(locName(t.from)) : '') + '.</p>' : '';
const TR_STATE = { way: ['On the way', 'info'], ok: ['Confirmed', 'ok'], short: ['Short', 'bad'], extra: ['Extra', 'warn'], fixed: ['Corrected', 'ok'], settled: ['Settled', ''] };
const trLineBadge = (l) => { const L = KC.trLine(l); const [t, c] = TR_STATE[L.state]; return '<span class="badge ' + c + '">' + t + (L.open ? ' ' + fmtQ(Math.abs(L.gap)) : '') + '</span>'; };
/** a received transfer whose gaps were closed: what was lost (or found extra) is said in its status */
const trClosedGap = (t) => (t.lines || []).reduce((a, l) => { const L = KC.trLine(l); return a + (L.state === 'settled' ? L.gap : 0); }, 0);
const trBadge = (t) => t.gaps ? (KC.trState(t) === 'done' && trClosedGap(t) ? '<span class="badge ' + (trClosedGap(t) < 0 ? 'bad' : 'warn') + '">' + tr('Received') + ' · ' + fmtQ(Math.abs(trClosedGap(t))) + ' ' + tr(trClosedGap(t) < 0 ? 'missing' : 'extra') + '</span>' : ({ cancelled: '<span class="badge">' + (t.declined ? 'Refused' : 'Cancelled') + '</span>', asked: '<span class="badge warn">Requested</span>', way: '<span class="badge info">On the way</span>', gap: '<span class="badge warn">Gap to settle</span>', done: '<span class="badge ok">Received</span>' })[KC.trState(t)]) : t.status === 'cancelled' ? '<span class="badge">Cancelled</span>' : t.status === 'in_transit' ? '<span class="badge info">On the way</span>' : (t.lines || []).some((l) => l.receivedQty !== undefined && num(l.receivedQty) < num(l.qty)) ? '<span class="badge bad">Received short</span>' : '<span class="badge ok">Received</span>';
VIEWS.transfers = {
  render() {
    const L = allLocs();
    if (L.length < 2) return '<div class="card pad2"><h2>One branch</h2><p class="muted">Add your branches and warehouses in <a href="#settings">Settings → Branches & warehouses</a>, then move stock between them here.</p></div>';
    const list = K.raw.transfers.slice().sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    const waiting = list.filter((t) => t.status === 'in_transit' && t.to === K.loc);
    const gaps = list.filter((t) => KC.trState(t) === 'gap' && (can('allLocations') || t.to === K.loc || t.from === K.loc));
    const asked = list.filter((t) => t.status === 'requested' && t.from === K.loc);
    return '<p class="muted small mb">' + tr('Stock leaves a branch when it is sent, and enters the other branch only when it is counted there.') + ' ' + tr(trGapsOn() ? 'A difference stays open until a manager settles it.' : 'Anything missing is recorded as a loss.') + '</p>' +
      (asked.length ? '<h2 class="mb">' + tr('Requests to answer') + '</h2>' + trTable(asked, 'trAsked') : '') +
      (waiting.length ? '<h2 class="mb">Arriving at ' + esc(locName(K.loc)) + '</h2>' + trTable(waiting, 'trWaiting') : '') +
      (gaps.length ? '<h2 class="mb">Gaps to settle</h2>' + trTable(gaps, 'trGaps') : '') +
      (can('transfers') || trCanAsk() ? '<div class="row wrap mb">' + (can('transfers') ? '<button class="btn pri" data-a="newTransfer">' + ic('plus') + 'Send stock to a branch</button>' : '') + (trCanAsk() ? '<button class="btn' + (can('transfers') ? '' : ' pri') + '" data-a="askStock">' + ic('dl') + 'Ask another branch for stock</button>' : '') + '</div>' : '') +
      trTable(list, 'trList');
  },
};
const trNo = () => { const d = new Date(); return 'T' + String(d.getFullYear()).slice(2) + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(); };
/* ---------- ask another branch for stock (Brocan): the request becomes the transfer when that branch sends it ---------- */
A.askStock = (el) => {
  const old = el && el.dataset && el.dataset.id ? byId('transfers', el.dataset.id) : null; const to = old ? old.to : K.loc; const places = allLocs().filter((l) => l.id !== to); if (!places.length) return;
  const st = { from: old ? old.from : (places.find((l) => l.id === KC.hoOf(S())) || places[0]).id, days: 14, note: old ? old.requestNote || '' : '', lines: old ? old.lines.map((l) => ({ productId: l.productId, reqQty: num(l.reqQty) })) : [] };
  const sh = openSheet({ title: (old ? tr('Change the request') : tr('Ask for stock')) + ' · ' + locName(to), wide: true, body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="rqGo">' + ic('check') + (old ? 'Save' : 'Send the request') + '</button>' });
  const at = (pid, loc) => Math.max(0, num(((K.C.prodX[pid] || {}).byLoc || {})[loc])); const nm = (pid) => (byId('products', pid) || {}).name || '?';
  const base = old ? Object.assign({}, K.raw, { transfers: K.raw.transfers.filter((t) => t.id !== old.id) }) : K.raw; // its own request is not "already asked"
  const put = (pid, q) => { const ex = st.lines.find((l) => l.productId === pid); if (ex) ex.reqQty = q; else st.lines.push({ productId: pid, reqQty: q }); };
  const draw = (q) => {
    const sug = KC.requestSuggest(base, K.C, to, st.from, todayStr(), st.days).filter((x) => !st.lines.some((l) => l.productId === x.productId));
    const prods = q ? K.raw.products.filter((p) => !p.archived && at(p.id, st.from) > 0 && p.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30) : [];
    setSheetBody(sh, '<div class="grid2 mb">' + field('Ask', sel('from', places.map((l) => [l.id, l.name]), st.from, 'id="rqFrom"')) + field('Note (optional)', inp('note', st.note, 'id="rqNote" maxlength="300"')) + '</div>' +
      (st.lines.length ? '<div class="card pad mb"><h3 class="mb">' + tr('Asking for') + '</h3>' + st.lines.map((l, i) => '<div class="row between cl"><span>' + esc(nm(l.productId)) + ' <span class="tiny faint">' + fmtQ(at(l.productId, to)) + ' ' + tr('here') + ' · ' + fmtQ(at(l.productId, st.from)) + ' ' + tr('at') + ' ' + esc(locName(st.from)) + '</span></span><div class="row gap6"><input class="inp" style="width:80px" inputmode="numeric" value="' + l.reqQty + '" data-rqq="' + i + '" aria-label="' + esc(nm(l.productId)) + '"><button class="icon-btn" data-rqrm="' + i + '" aria-label="' + esc(tr('Remove')) + '">' + ic('trash', 'sm') + '</button></div></div>').join('') + '</div>' : '') +
      '<div class="card mb"><div class="pad row between wrap gap6"><div><b>' + tr('Suggested') + '</b><div class="tiny muted">' + tr('From what you sold in the last 30 days, what is left here and what is already coming.') + '</div></div><div class="row gap6">' + sel('days', [[7, tr('For 7 days')], [14, tr('For 14 days')], [30, tr('For 30 days')], [60, tr('For 60 days')]], st.days, 'id="rqDays" aria-label="Days"') + (sug.length ? '<button type="button" class="btn sm pri" id="rqAll">' + tr('Use all') + '</button>' : '') + '</div></div>' +
        (sug.length ? '<div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">' + tr('Sold (30 days)') + '</th><th class="r">' + tr('Here') + '</th><th class="r">' + tr('Coming') + '</th><th class="r">' + tr('There') + '</th><th class="r">' + tr('Suggested') + '</th><th></th></tr></thead><tbody>' + sug.slice(0, 40).map((x) => '<tr><td>' + esc(x.name) + '</td><td class="r">' + fmtQ(x.sold) + '</td><td class="r">' + fmtQ(x.here) + '</td><td class="r">' + (x.coming ? fmtQ(x.coming) : '—') + '</td><td class="r">' + fmtQ(x.there) + '</td><td class="r"><b>' + fmtQ(x.suggest) + '</b></td><td class="r"><button type="button" class="btn sm" data-rqadd="' + esc(x.productId) + '" data-q="' + x.suggest + '">' + tr('Add') + '</button></td></tr>').join('') + '</tbody></table></div>' : '<div class="empty small">' + (st.lines.length ? tr('Nothing more to suggest.') : tr('Nothing to suggest: enough stock here, or no sales yet.')) + '</div>') + '</div>' +
      '<div class="search mb">' + ic('search') + '<input class="inp" id="rqQ" placeholder="' + esc(tr('Search item at') + ' ' + locName(st.from)) + '" value="' + esc(q || '') + '"></div>' + (q ? '<div class="card list">' + (prods.map((p) => '<div class="li" data-rqadd="' + p.id + '" data-q="1">' + thumb(p, 36, 9) + '<div class="grow t">' + esc(p.name) + '</div><span class="small muted">' + fmtQ(at(p.id, st.from)) + ' ' + tr('there') + '</span>' + ic('plus', 'sm') + '</div>').join('') || '<div class="empty small">' + tr('No stock at this branch.') + '</div>') + '</div>' : ''));
    $('#rqFrom', sh).onchange = (e) => { st.from = e.target.value; draw(); }; $('#rqNote', sh).oninput = (e) => { st.note = e.target.value; }; $('#rqDays', sh).onchange = (e) => { st.days = num(e.target.value); draw(q); };
    if ($('#rqAll', sh)) $('#rqAll', sh).onclick = () => { sug.forEach((x) => put(x.productId, x.suggest)); draw(); };
    $$('[data-rqadd]', sh).forEach((b) => (b.onclick = () => { if (!st.lines.some((l) => l.productId === b.dataset.rqadd)) put(b.dataset.rqadd, num(b.dataset.q)); draw(); }));
    $$('[data-rqq]', sh).forEach((i) => (i.oninput = () => { st.lines[+i.dataset.rqq].reqQty = Math.max(0, num(i.value)); }));
    $$('[data-rqrm]', sh).forEach((b) => (b.onclick = () => { st.lines.splice(+b.dataset.rqrm, 1); draw(q); }));
    $('#rqQ', sh).oninput = (e) => { clearTimeout(sh._t); sh._t = setTimeout(() => { draw(e.target.value); const i = $('#rqQ', sh); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  };
  draw();
  $('#rqGo', sh).onclick = async (e) => {
    const lines = st.lines.filter((l) => l.reqQty > 0).map((l) => ({ productId: l.productId, qty: 0, reqQty: l.reqQty, alloc: [] })); if (!lines.length) return toast(tr('Choose the items you need'), true);
    e.target.disabled = true; const d = new Date();
    const t = Object.assign({}, old || { id: uid('t_'), no: trNo(), to, date: todayStr(), reqDate: todayStr(), reqBy: K.me.name || '', reqById: K.me.id || '', reqAt: d.toISOString(), reason: KC.TRANSFER_REASONS[0] }, { from: st.from, status: 'requested', gaps: true, requestNote: st.note.trim(), lines });
    if (await save('transfers', t)) { closeSheet(); if (old) closeSheet(); scheduleRender(); toast(tr('Request sent to') + ' ' + locName(st.from)); trOpenGaps(byId('transfers', t.id)); }
    e.target.disabled = false;
  };
};
A.newTransfer = () => sendStock();
/** send stock: a new transfer, or the answer to a request (req) — all of it, a part, or other items too */
function sendStock(req) {
  const L = myLocs().length > 1 || can('allLocations') ? allLocs() : allLocs(); const st = { from: K.loc, to: req ? req.to : (L.find((l) => l.id !== K.loc) || {}).id, date: todayStr(), lines: [] };
  const sh = openSheet({ title: req ? tr('Send') + ' ' + (req.no || '') + ' · ' + locName(req.to) : 'Send stock', wide: true, body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="trGo">' + ic('ship') + 'Send</button>' });
  const availAt = (pid, loc) => { const x = K.C.prodX[pid]; return x ? Math.max(0, x.byLoc[loc] || 0) : 0; };
  if (req) { st.reason = req.reason; st.lines = (req.lines || []).map((l) => ({ productId: l.productId, reqQty: num(l.reqQty), qty: Math.min(num(l.reqQty), availAt(l.productId, st.from)) })); }
  const fromOpts = L.filter((l) => l.id === K.loc); // stock leaves from the place you are working at (switch place at the top to send from another)
  const draw = (q) => {
    const prods = K.raw.products.filter((p) => availAt(p.id, st.from) > 0 && (!q || p.name.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60);
    setSheetBody(sh, '<div class="grid2 mb">' + field('From', sel('from', fromOpts.map((l) => [l.id, l.name]), st.from, 'id="trFrom"')) + field('To', sel('to', L.filter((l) => (req ? l.id === req.to : l.id !== st.from)).map((l) => [l.id, l.name]), st.to, 'id="trTo"')) + field('Reason', sel('reason', KC.TRANSFER_REASONS, st.reason || KC.TRANSFER_REASONS[0], 'id="trReason"')) + field('Carried by (driver / staff)', inp('carrier', st.carrier || '', 'id="trCarrier"')) + (trGapsOn() ? field('Sent on', inp('sentOn', st.date, 'type="date" id="trDate" max="' + todayStr() + '"')) : '') + '</div>' + (req && req.requestNote ? '<div class="alert info mb">' + esc(req.reqBy || '') + ': ' + esc(req.requestNote) + '</div>' : '') +
      (st.lines.length ? '<div class="card pad mb"><h3 class="mb">Sending</h3>' + st.lines.map((l, i) => '<div class="row between cl"><span>' + esc((byId('products', l.productId) || {}).name) + (l.reqQty ? ' <b class="tiny">' + tr('asked') + ' ' + fmtQ(l.reqQty) + '</b>' : '') + ' <span class="tiny faint">' + availAt(l.productId, st.from) + ' here · ' + Math.max(0, availAt(l.productId, st.from) - l.qty) + ' left after</span></span><div class="row gap6"><input class="inp" style="width:80px" inputmode="numeric" value="' + l.qty + '" data-trq="' + i + '"><button class="icon-btn" data-trrm="' + i + '">' + ic('trash', 'sm') + '</button></div></div>').join('') + '</div>' : '') +
      '<div class="search mb">' + ic('search') + '<input class="inp" id="trQ" placeholder="Search item at ' + esc(locName(st.from)) + '" value="' + esc(q || '') + '"></div><div class="card list">' + (prods.map((p) => '<div class="li" data-tradd="' + p.id + '">' + thumb(p, 36, 9) + '<div class="grow t">' + esc(p.name) + '</div><span class="small muted">' + availAt(p.id, st.from) + ' here</span>' + ic('plus', 'sm') + '</div>').join('') || '<div class="empty small">No stock at this branch.</div>') + '</div>');
    $('#trFrom', sh).onchange = (e) => { st.from = e.target.value; st.lines = []; if (st.to === st.from) st.to = (L.find((l) => l.id !== st.from) || {}).id; draw(); };
    $('#trTo', sh).onchange = (e) => { st.to = e.target.value; };
    $('#trReason', sh).onchange = (e) => { st.reason = e.target.value; };
    $('#trCarrier', sh).oninput = (e) => { st.carrier = e.target.value; }; if ($('#trDate', sh)) $('#trDate', sh).onchange = (e) => { st.date = e.target.value || todayStr(); };
    $('#trQ', sh).oninput = (e) => { clearTimeout(sh._t); sh._t = setTimeout(() => { draw(e.target.value); const i = $('#trQ', sh); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
    $$('[data-tradd]', sh).forEach((el) => (el.onclick = () => { const pid = el.dataset.tradd; const ex = st.lines.find((l) => l.productId === pid); if (ex) ex.qty = Math.min(ex.qty + 1, availAt(pid, st.from)); else st.lines.push({ productId: pid, qty: 1 }); draw($('#trQ', sh).value); }));
    $$('[data-trq]', sh).forEach((el) => (el.oninput = () => { const l = st.lines[+el.dataset.trq]; const have = availAt(l.productId, st.from); l.qty = Math.max(0, Math.min(Math.floor(num(el.value)), have));
      const lab = el.closest('.cl') && el.closest('.cl').querySelector('.tiny.faint'); if (lab) lab.textContent = tr(have + ' here · ' + Math.max(0, have - l.qty) + ' left after');
      el.classList.toggle('bad', num(el.value) > have); }));
    $$('[data-trrm]', sh).forEach((el) => (el.onclick = () => { const l = st.lines[+el.dataset.trrm]; if (l.reqQty) l.qty = 0; else st.lines.splice(+el.dataset.trrm, 1); draw($('#trQ', sh).value); }));
  };
  draw();
  $('#trGo', sh).onclick = async (e) => {
    if (!st.to || st.from === st.to) return toast('Choose two different branches', true);
    const lines = []; for (const l of st.lines.filter((x) => x.qty > 0)) { const alloc = KC.allocate(K.C, K.raw.lots, l.productId, l.qty, {}, null, st.from); if (!alloc) return toast('Not enough ' + (byId('products', l.productId) || {}).name + ' at ' + locName(st.from), true); lines.push({ productId: l.productId, qty: l.qty, alloc }); }
    if (!lines.length) return toast('Add items to send', true);
    if (st.date > todayStr()) return toast(tr('The day it was sent cannot be in the future'), true);
    if (req) {
      const cur = JSON.parse(JSON.stringify(byId('transfers', req.id) || req)); if (cur.status !== 'requested') return toast(tr('This request was already answered'), true);
      const by = {}; lines.forEach((l) => (by[l.productId] = l)); const out = cur.lines.map((l) => { const s = by[l.productId]; delete by[l.productId]; return { productId: l.productId, reqQty: num(l.reqQty), qty: s ? s.qty : 0, alloc: s ? s.alloc : [] }; }).concat(Object.values(by));
      e.target.disabled = true;
      if (await save('transfers', Object.assign(cur, { status: 'in_transit', date: st.date, reason: st.reason || cur.reason, carrier: st.carrier || '', lines: out, by: K.me.name || '', byId: K.me.id || '', sentAt: new Date().toISOString() }))) { closeSheet(); closeSheet(); scheduleRender(); toast(tr('Sent') + ' · ' + locName(cur.to) + ' ' + tr('counts it on arrival')); trOpenGaps(byId('transfers', cur.id)); }
      e.target.disabled = false; return;
    }
    e.target.disabled = true;
    const d = new Date();
    if (await save('transfers', { id: uid('t_'), no: trNo(), date: st.date, from: st.from, to: st.to, reason: st.reason || KC.TRANSFER_REASONS[0], carrier: st.carrier || '', lines, status: 'in_transit', gaps: trGapsOn(), by: K.me.name || '', byId: K.me.id || '', sentAt: d.toISOString() })) { closeSheet(); scheduleRender(); toast(tr('Sent') + ' · ' + locName(st.to) + ' ' + tr('counts it on arrival')); }
    e.target.disabled = false;
  };
}
A.openTransfer = (el) => {
  const t = byId('transfers', el.dataset.id); if (!t) return;
  if (t.gaps) return trOpenGaps(t);
  const canReceive = trCanReceive(t);
  const sh = openSheet({ title: (t.no ? t.no + ' · ' : '') + locName(t.from) + ' → ' + locName(t.to), body: '<div class="row between mb"><div class="tiny muted">' + fmtDate(t.date) + ' · sent by ' + esc(t.by || '—') + (t.carrier ? ' · carried by ' + esc(t.carrier) : '') + ' · ' + esc(t.reason || '') + (t.receivedBy ? '<br>Received by ' + esc(t.receivedBy) + ' ' + fmtDT(t.receivedAt) : '') + '</div>' + trBadge(t) + '</div>' +
    (canReceive ? '<div class="alert info mb">Count what actually arrived. Anything missing is recorded as a loss at ' + esc(locName(t.to)) + '.</div>' : '') +
    '<div class="card list">' + (t.lines || []).map((l, i) => { const p = byId('products', l.productId) || {}; return '<div class="li" style="cursor:default">' + thumb(p, 36, 9) + '<div class="grow"><div class="t">' + esc(p.name) + '</div><div class="tiny muted">Sent ' + l.qty + (l.receivedQty !== undefined ? ' · received ' + l.receivedQty : '') + '</div></div>' + (canReceive ? '<input class="inp" style="width:80px" inputmode="numeric" data-rq="' + i + '" value="' + l.qty + '">' : '<b>' + (l.receivedQty !== undefined ? l.receivedQty : l.qty) + '</b>') + '</div>'; }).join('') + '</div>' + (canReceive ? field('Note', inp('rnote', ''), 'mt') : ''),
    foot: (trCanCancel(t) ? '<button class="btn danger" id="trCancel">Cancel</button>' : '') + (canReceive ? '<button class="btn pri grow" id="trRecv">' + ic('check') + 'Receive at ' + esc(locName(t.to)) + '</button>' : '') });
  if ($('#trCancel', sh)) $('#trCancel', sh).onclick = async () => { if (await confirmBox('Cancel this transfer? Stock goes back to ' + locName(t.from) + '.', 'Cancel transfer', true)) { await save('transfers', Object.assign({}, t, { status: 'cancelled' })); closeSheet(); scheduleRender(); } };
  if ($('#trRecv', sh)) $('#trRecv', sh).onclick = async (e) => {
    const cur = JSON.parse(JSON.stringify(byId('transfers', t.id))); let short = 0; const adjs = [];
    $$('[data-rq]', sh).forEach((inp_) => { const l = cur.lines[+inp_.dataset.rq]; const got = Math.max(0, Math.min(num(l.qty), Math.floor(num(inp_.value)))); l.receivedQty = got; let miss = num(l.qty) - got; short += miss;
      for (const a of l.alloc.slice().reverse()) { if (miss <= 0) break; const take = Math.min(miss, num(a.qty)); adjs.push({ lotId: a.lotId, productId: l.productId, qty: -take }); miss -= take; } });
    if (short > 0 && !(await confirmBox(short + ' unit(s) missing. They will be recorded as a loss (missing in transfer). Continue?', 'Receive'))) return;
    e.target.disabled = true;
    cur.status = 'received'; cur.receivedAt = new Date().toISOString(); cur.receivedBy = K.me.name || ''; cur.receivedById = K.me.id || ''; cur.receiveNote = formVals(sh).rnote || '';
    if (await save('transfers', cur)) {
      if (K.info.mode !== 'saas') for (const [ai, a] of adjs.entries()) await save('adjustments', { id: 'a_tr_' + t.id + '_' + ai, date: todayStr(), productId: a.productId, lotId: a.lotId, qty: a.qty, locationId: t.to, reason: 'Missing in transfer', notes: 'Transfer ' + (t.no || t.id) + ' from ' + locName(t.from) + (t.carrier ? ', carried by ' + t.carrier : ''), byId: K.me.id || '', by: K.me.name || '' });
      closeSheet(); scheduleRender(); toast(short ? 'Received — ' + short + ' missing recorded' : 'Received in full');
    }
    e.target.disabled = false;
  };
};

/* ---------- a transfer with open gaps: count on arrival, then settle any difference ---------- */
function trOpenGaps(t) {
  const P = (l) => byId('products', l.productId) || { name: l.name || '?' };
  const way = t.status === 'in_transit', asked = t.status === 'requested' || (t.status === 'cancelled' && !!t.reqDate && !t.sentAt); const hasReq = (t.lines || []).some((l) => num(l.reqQty)); const rq = (l) => (hasReq ? '<td class="r">' + (num(l.reqQty) ? fmtQ(num(l.reqQty)) : '—') + '</td>' : ''); const canReceive = trCanReceive(t); const mgr = trCanSettle(t);
  const was = (now, orig) => (now !== orig ? '<s class="faint">' + fmtQ(orig) + '</s> ' : '') + '<b>' + fmtQ(now) + '</b>';
  const rows = (t.lines || []).map((l, i) => { const L = KC.trLine(l);
    if (asked) return '<tr><td>' + esc(P(l).name) + '</td>' + rq(l) + (trCanSend(t) ? '<td class="r">' + fmtQ(Math.max(0, num(((K.C.prodX[l.productId] || {}).byLoc || {})[t.from]))) + '</td>' : '') + '</tr>';
    if (!num(l.qty) && num(l.reqQty)) return '<tr><td>' + esc(P(l).name) + '</td>' + rq(l) + '<td class="r">0</td><td class="r">—</td><td class="r"><span class="badge">' + tr('Not sent') + '</span></td></tr>'; // asked for, not sent
    if (way) return '<tr><td>' + esc(P(l).name) + '</td>' + rq(l) + '<td class="r"><b>' + fmtQ(L.sent) + '</b></td><td class="r">' + (canReceive ? '<input class="inp r tr-cnt" data-rq="' + i + '" inputmode="decimal" placeholder="0" aria-label="Counted">' : '—') + '</td><td></td></tr>';
    return '<tr><td>' + esc(P(l).name) + (l.cause && L.gap ? '<div class="tiny muted">' + esc(l.cause) + '</div>' : '') + '</td>' + rq(l) + '<td class="r">' + was(L.sent, num(l.qty)) + '</td><td class="r">' + was(L.got, num(l.receivedQty)) + '</td><td class="r nowrap">' + trLineBadge(l) +
      (mgr && (L.open || L.state === 'fixed' || L.state === 'settled') ? ' <button type="button" class="btn sm' + (L.open ? ' pri' : '') + '" data-trfix="' + i + '">' + (L.open ? 'Settle' : 'Change') + '</button>' : '') + '</td></tr>'; }).join('');
  const st = KC.trState(t);
  const sh = openSheet({ title: (t.no ? t.no + ' · ' : '') + locName(t.from) + ' → ' + locName(t.to), wide: true,
    body: '<div class="row between mb"><div class="tiny muted">' + trSteps(t).map((x) => '<div><b>' + esc(x[0]) + '</b> ' + esc(x[1]) + '</div>').join('') + '</div>' + trBadge(t) + '</div>' +
      (canReceive ? '<div class="row between mb gap6"><span class="small muted">' + tr('Count what arrived and type it. Only that enters') + ' ' + esc(locName(t.to)) + '.</span><button type="button" class="btn sm" id="trAll">All arrived</button></div>' : '') +
      (canReceive ? '<div class="grid2 mb">' + field('Received on', inp('recvOn', todayStr(), 'type="date" id="trRDate" min="' + esc(KC.trSentDay(t)) + '" max="' + todayStr() + '"')) + '</div>' : '') +
      trWaitNote(t) +
      '<div class="tw"><table class="t tr-tbl"><thead><tr><th>Item</th>' + (hasReq ? '<th class="r">Asked</th>' : '') + (asked ? (trCanSend(t) ? '<th class="r">' + tr('In stock here') + '</th>' : '') : '<th class="r">Sent</th><th class="r">' + (way ? 'Counted' : 'Received') + '</th><th class="r"></th>') + '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      ((t.fixLog || []).length ? '<details class="mt"><summary class="small muted">Changes (' + t.fixLog.length + ')</summary><ul class="tiny muted tr-log">' + t.fixLog.slice().reverse().map((g) => '<li>' + fmtDT(g.at) + ' · ' + esc(g.by || '') + ' · ' + esc(P(t.lines[g.line] || {}).name) + ': ' + ({ sentFix: 'sent', recvFix: 'received', cause: 'cause', settled: 'closed' })[g.field] + ' ' + esc(String(g.from ?? '—')) + ' → ' + esc(String(g.to ?? '—')) + '</li>').join('') + '</ul></details>' : ''),
    foot: '<button class="btn" id="trSlip">' + ic('dl', 'sm') + 'Slip</button><button class="btn" id="trWa">' + ic('copy', 'sm') + 'Copy for WhatsApp</button>' +
      (t.status === 'requested' && K.loc === t.to && trCanAsk() ? '<button class="btn danger" id="trBack">' + tr('Take it back') + '</button><button class="btn" data-a="askStock" data-id="' + t.id + '">' + tr('Change') + '</button>' : '') + (trCanSend(t) ? '<button class="btn danger" id="trRefuse">' + tr('Refuse') + '</button><button class="btn pri grow" id="trSend">' + ic('ship') + tr('Send it') + '</button>' : '') + (trCanCancel(t) ? '<button class="btn danger" id="trCancel">Cancel</button>' : '') + (canReceive ? '<button class="btn pri grow" id="trRecv">' + ic('check') + 'Receive at ' + esc(locName(t.to)) + '</button>' : trCanSend(t) ? '' : '<button class="btn grow" data-a="sheetClose">Close</button>') });
  sh.classList.add('tr-sheet');
  $('#trSlip', sh).onclick = () => trSlip(byId('transfers', t.id)); $('#trWa', sh).onclick = () => copyText(trText(byId('transfers', t.id)));
  const close = async (why, msg) => { if (await save('transfers', Object.assign({}, byId('transfers', t.id), { status: 'cancelled', declined: K.loc !== t.to, cancelReason: why, cancelledBy: K.me.name || '', cancelledAt: new Date().toISOString() }))) { closeSheet(); scheduleRender(); toast(msg); } };
  if ($('#trBack', sh)) $('#trBack', sh).onclick = async () => { if (await confirmBox(tr('Take this request back? Nothing has been sent yet.'), tr('Take it back'), true)) close('', tr('Request taken back')); };
  if ($('#trRefuse', sh)) $('#trRefuse', sh).onclick = async () => { const why = await askReason(tr('Refuse this request?'), ['Not enough stock', 'Asked by mistake', 'Will be sent later', 'Other'], tr('Refuse')); if (why !== null) close(why, tr('Request refused')); };
  if ($('#trSend', sh)) $('#trSend', sh).onclick = () => sendStock(byId('transfers', t.id));
  if ($('#trAll', sh)) $('#trAll', sh).onclick = () => $$('[data-rq]', sh).forEach((x) => (x.value = KC.trLine(t.lines[+x.dataset.rq]).sent));
  if ($('#trCancel', sh)) $('#trCancel', sh).onclick = async () => { if (await confirmBox('Cancel this transfer? The stock goes back to ' + locName(t.from) + '.', 'Cancel transfer', true)) { await save('transfers', Object.assign({}, byId('transfers', t.id), { status: 'cancelled' })); closeSheet(); scheduleRender(); } };
  if ($('#trRecv', sh)) $('#trRecv', sh).onclick = async (e) => {
    const ins = $$('[data-rq]', sh); const empty = ins.find((x) => x.value.trim() === '');
    if (empty) { empty.focus(); return toast('Type what you counted for every item (0 if nothing came)', true); }
    const on = ($('#trRDate', sh) || {}).value || todayStr(); if (on < KC.trSentDay(t) || on > todayStr()) return toast(tr('The day it was received cannot be before the day it was sent, or in the future'), true);
    const cur = JSON.parse(JSON.stringify(byId('transfers', t.id))); cur.receivedDate = on; cur.lines.forEach((l) => { if (!num(l.qty)) l.receivedQty = 0; }); ins.forEach((x) => (cur.lines[+x.dataset.rq].receivedQty = Math.max(0, num(x.value))));
    const open = cur.lines.filter((l) => KC.trLine(l).open).length;
    if (open && !(await confirmBox(open + ' item' + (open === 1 ? '' : 's') + ' ' + tr('do not match what was sent.') + ' ' + locName(t.to) + ' ' + tr('gets what you counted, and the difference stays open for a manager to settle.'), 'Receive'))) return;
    e.target.disabled = true; cur.status = 'received';
    if (await save('transfers', cur)) { closeSheet(); scheduleRender(); toast(open ? 'Received · ' + open + ' gap' + (open === 1 ? '' : 's') + ' to settle' : 'Received · everything matches'); }
    e.target.disabled = false;
  };
  $$('[data-trfix]', sh).forEach((b) => (b.onclick = () => trSettle(t.id, +b.dataset.trfix)));
}
/** settle one line: correct the quantity sent, correct the quantity received, or close the gap with a cause */
function trSettle(tid, i) {
  const t = byId('transfers', tid); const l = t.lines[i]; const L = KC.trLine(l); const p = byId('products', l.productId) || { name: '?' };
  const mode0 = l.settled ? 'close' : l.recvFix !== undefined ? 'recv' : l.sentFix !== undefined ? 'sent' : 'close';
  const opt = (k, title, inner) => '<label class="tr-opt"><input type="radio" name="how" value="' + k + '"' + (k === mode0 ? ' checked' : '') + '><span class="grow"><b>' + title + '</b>' + inner + '</span></label>';
  const sh = openSheet({ title: 'Settle · ' + p.name,
    body: '<p class="small mb">Sent <b>' + fmtQ(num(l.qty)) + '</b> · counted <b>' + fmtQ(num(l.receivedQty)) + '</b>' + (num(l.receivedQty) !== num(l.qty) ? ' · <b>' + (num(l.receivedQty) < num(l.qty) ? 'short ' : 'extra ') + fmtQ(Math.abs(num(l.receivedQty) - num(l.qty))) + '</b>' : '') + '</p>' +
      opt('sent', 'The quantity sent was wrong', '<small>' + esc(locName(t.from)) + ' ' + tr('really sent') + '</small>' + inp('sentFix', l.sentFix ?? num(l.receivedQty), 'inputmode="decimal"')) +
      opt('recv', 'The count was wrong, or goods were found', '<small>' + esc(locName(t.to)) + ' ' + tr('really received') + '</small>' + inp('recvFix', l.recvFix ?? num(l.qty), 'inputmode="decimal"')) +
      opt('close', L.gap > 0 || (L.gap === 0 && num(l.receivedQty) > num(l.qty)) ? 'Really extra, close it' : 'Really missing, close it', '<small>Cause</small>' + sel('cause', [['', 'Choose…']].concat(KC.GAP_CAUSES.map((c) => [c, c])), l.cause || '')) +
      '<p class="tiny muted mt">The first figures stay on the transfer, with your name and the time.</p>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="trFixGo">Save</button>' });
  $('#trFixGo', sh).onclick = async (e) => {
    const v = formVals(sh); const how = v.how; const cur = JSON.parse(JSON.stringify(byId('transfers', tid))); const o = cur.lines[i];
    delete o.sentFix; delete o.recvFix; delete o.cause; o.settled = false;
    if (how === 'sent') { if (v.sentFix === '' || num(v.sentFix) < 0) return toast('Type the quantity really sent', true); if (num(v.sentFix) !== num(o.qty)) o.sentFix = num(v.sentFix); }
    else if (how === 'recv') { if (v.recvFix === '' || num(v.recvFix) < 0) return toast('Type the quantity really received', true); if (num(v.recvFix) !== num(o.receivedQty)) o.recvFix = num(v.recvFix); }
    else { if (!v.cause) return toast('Choose the cause', true); o.cause = v.cause; o.settled = true; }
    // the stock taken from the sender follows the quantity sent
    const need = KC.trLine(o).sent; const have = (o.alloc || []).reduce((a, x) => a + num(x.qty), 0);
    if (need < have) { let cut = have - need; o.alloc = o.alloc.slice().reverse().map((a) => { const c = Math.min(cut, num(a.qty)); cut -= c; return { lotId: a.lotId, qty: num(a.qty) - c }; }).reverse().filter((a) => a.qty > 0); }
    else if (need > have) { const more = KC.allocate(K.C, K.raw.lots, o.productId, need - have, {}, null, cur.from); if (!more) return toast('Not enough ' + p.name + ' at ' + locName(cur.from) + ' for this correction', true); o.alloc = o.alloc || []; more.forEach((m) => { const ex = o.alloc.find((a) => a.lotId === m.lotId); if (ex) ex.qty = num(ex.qty) + num(m.qty); else o.alloc.push({ lotId: m.lotId, qty: num(m.qty) }); }); }
    e.target.disabled = true;
    if (await save('transfers', cur)) { closeSheet(); closeSheet(); trOpenGaps(byId('transfers', tid)); scheduleRender(); toast(KC.trLine(o).open ? 'Saved · still open' : 'Gap closed'); }
    e.target.disabled = false;
  };
}
/** the stages of a transfer: [stage, who and when] */
function trSteps(t) {
  const w = (d, by, more) => [d ? fmtDate(String(d).slice(0, 10)) : '', by, more].filter(Boolean).join(' · '); const out = [];
  if (t.reqDate) out.push([tr('Requested'), w(t.reqDate, t.reqBy, t.requestNote)]);
  if (t.status === 'cancelled') { if (t.sentAt || !t.reqDate) out.push([tr('Sent'), w(t.date, t.by)]); out.push([tr(t.declined ? 'Refused' : 'Cancelled'), w(t.cancelledAt, t.cancelledBy, t.cancelReason ? tr(t.cancelReason) : '')]); return out; }
  if (t.status !== 'requested') out.push([tr('Sent'), w(t.date, t.by, t.carrier ? tr('carried by') + ' ' + t.carrier : '')]);
  if (t.status === 'received') out.push([tr('Received'), w(KC.trRecvDay(t), t.receivedBy, t.receiveNote)]);
  return out;
}
/** the same slip as text, for WhatsApp */
function trText(t) {
  const st = KC.trState(t); const T = { asked: 'Stock request', way: 'Delivery slip', gap: 'Receipt slip', done: 'Receipt slip', cancelled: 'Cancelled transfer' }[st];
  return ['*' + tr(T) + ' ' + (t.no || '') + '*', locName(t.from) + ' → ' + locName(t.to)].concat(trSteps(t).map((x) => x[0] + ': ' + x[1])).concat(['']).concat((t.lines || []).map((l) => { const L = KC.trLine(l); const p = [];
    if (num(l.reqQty)) p.push(tr('asked') + ' ' + fmtQ(num(l.reqQty))); if (st !== 'asked' && (t.sentAt || !t.reqDate)) p.push(tr('sent') + ' ' + fmtQ(L.sent)); if (L.got !== null && num(l.qty)) p.push(tr('received') + ' ' + fmtQ(L.got) + (L.gap ? ' (' + (L.gap > 0 ? '+' : '') + fmtQ(L.gap) + ')' : ''));
    return '• ' + ((byId('products', l.productId) || {}).name || l.name || '?') + ': ' + p.join(' · '); })).join('\n');
}
/** one slip for every stage (request, delivery, receipt): it travels with the goods; the receiver writes the count and signs */
function trSlip(t) {
  const P = (l) => byId('products', l.productId) || { name: l.name || '?' }; const B = S();
  const st = KC.trState(t), hasReq = (t.lines || []).some((l) => num(l.reqQty)); const asked = st === 'asked';
  const rows = (t.lines || []).map((l) => { const L = KC.trLine(l); return '<tr><td>' + esc(P(l).name) + '</td>' + (hasReq ? '<td class="r">' + (num(l.reqQty) ? fmtQ(num(l.reqQty)) : '') + '</td>' : '') + '<td class="r">' + (asked ? '' : fmtQ(L.sent)) + '</td><td class="r">' + (L.got === null ? '' : fmtQ(L.got)) + '</td><td class="r">' + (L.gap ? (L.gap > 0 ? '+' : '') + fmtQ(L.gap) : '') + '</td></tr>'; }).join('');
  const html = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(t.no || 'Transfer') + '</title><style>body{font:13px/1.4 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 4px}.m{color:#555;margin:0 0 14px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}th{background:#f4f4f4}.r{text-align:right}.sig{display:flex;gap:24px;margin-top:40px}.sig div{flex:1;border-top:1px solid #999;padding-top:6px;color:#555}</style></head><body>' +
    '<h1>' + esc(B.businessName || '') + ' · ' + tr(asked ? 'Stock request' : st === 'way' ? 'Delivery slip' : st === 'cancelled' ? 'Cancelled transfer' : 'Receipt slip') + ' ' + esc(t.no || '') + '</h1><p class="m"><b>' + esc(locName(t.from)) + ' → ' + esc(locName(t.to)) + '</b>' + trSteps(t).map((x) => '<br>' + esc(x[0]) + ': ' + esc(x[1])).join('') + '</p>' +
    '<table><thead><tr><th>' + tr('Item') + '</th>' + (hasReq ? '<th class="r">' + tr('Asked') + '</th>' : '') + '<th class="r">' + tr('Sent') + '</th><th class="r">' + tr('Received') + '</th><th class="r">' + tr('Difference') + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="sig"><div>' + tr('Sender: name, date, signature') + '</div><div>' + tr('Receiver: name, date, signature') + '</div></div></body></html>';
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close(); setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { } setTimeout(() => f.remove(), 2000); }, 250);
}

/* ---------- tables: containers, transfers ---------- */
function shipTable(ships, tid, empty, mode) {
  const R = mode === 'recv'; // the Receive page: arrival, counts and customs instead of sales
  const X = (s) => K.C.shipX[s.id]; const cost = seeCost();
  const stLabel = (s) => (KC.SHIP_STATUSES.find((q) => q[0] === s.status) || [0, s.status || ''])[1];
  const pctSold = (s) => X(s).units ? X(s).unitsSold / X(s).units * 100 : 0;
  const miss = (s) => K.raw.lots.filter((l) => l.shipmentId === s.id).reduce((a, l) => a + num(l.recvMissing) + num(l.recvDamaged), 0);
  const after = (s) => '<span class="row gap6 nowrap"><button class="btn sm" data-a="pricing" data-ship="' + s.id + '">' + ic('tag', 'sm') + tr('Prices') + '</button><button class="btn sm" data-a="rcvLabels" data-id="' + s.id + '">' + ic('barcode', 'sm') + tr('Labels') + '</button></span>';
  return dataTable({
    id: tid || 'shipList', rows: ships, noun: 'container', empty: empty || '<div class="big">🚢</div>No shipments in progress. Tap <b>New shipment</b> when you start consolidating goods.',
    rowAttr: (s) => ' data-a="openShip" data-id="' + s.id + '"',
    cols: [
      { k: 'code', label: 'Container ID', core: true, v: (s) => s.code || '', cls: 'b nowrap' },
      { k: 'name', label: 'Shipment', core: true, v: (s) => s.name || 'Container', html: (s) => '<b>' + esc(s.name || 'Container') + '</b>' },
      { k: 'no', label: 'Container no.', core: R, v: (s) => s.containerNo || '', cls: 'mut' },
      { k: 'book', label: 'Booking no.', v: (s) => s.bookingNo || '', cls: 'mut' },
      { k: 'carrier', label: 'Shipping line', core: true, v: (s) => s.carrier || '' },
      { k: 'etd', label: 'ETD', core: !R, v: (s) => s.etd || '', html: (s) => dtDate(s.etd) },
      { k: 'eta', label: 'ETA', core: true, v: (s) => s.eta || '', html: (s) => dtDate(s.eta) },
      { k: 'when', label: 'Timing', core: true, v: shipDue, html: (s) => shipNoteCell(shipTiming(s)) },
      { k: 'origin', label: 'From', v: (s) => s.origin || '' },
      { k: 'dest', label: 'To', v: (s) => s.destination || '' },
      { k: 'status', label: 'Step', core: true, v: (s) => KC.stepOf(s.status), html: (s) => '<span class="badge ' + (KC.stepOf(s.status) === 3 ? 'ok' : 'info') + '">' + esc(tr(stLabel(s))) + '</span>' },
      can('containers') ? { k: 'next', label: '', core: true, v: () => '', html: (s) => shipNextBtn(s, 'sm') || (R ? after(s) : '') } : null,
      { k: 'lines', label: 'Items', core: !R, num: true, v: (s) => K.raw.lots.filter((l) => l.shipmentId === s.id).length },
      { k: 'cg', label: 'Customer goods', num: true, v: (s) => (K.raw.cargo || []).filter((g) => g.shipmentId === s.id && !g.cancelled).length },
      { k: 'loaded', label: 'Loaded', v: (s) => s.loadedAt || '', html: (s) => dtDate(s.loadedAt) },
      { k: 'sailed', label: 'Sailed', v: (s) => s.departedAt || '', html: (s) => dtDate(s.departedAt) },
      { k: 'sdelay', label: 'Sailing delay', v: (s) => { const d = KC.shipDates(s, todayStr()); return d.sailed ? d.sailLate ?? '' : ''; }, html: (s) => shipNoteCell(s.departedAt ? shipNote(s, 'etd') : null) },
      { k: 'arrived', label: 'Arrived', core: R, v: (s) => s.arrivedAt || '', html: (s) => dtDate(s.arrivedAt) },
      { k: 'received', label: 'Received', core: R, v: (s) => s.receivedAt || '', html: (s) => dtDate(s.receivedAt) },
      { k: 'units', label: 'Units', core: true, num: true, v: (s) => X(s).units, total: (rows) => fmt(dtSum(rows, (s) => X(s).units)) },
      { k: 'goods', label: 'Goods', money: true, v: (s) => Math.round(X(s).goodsX) },
      R ? { k: 'miss', label: 'Missing / damaged', core: true, num: true, v: (s) => miss(s) || '' } : null,
      { k: 'us', label: 'Shipping costs', core: !R, money: true, v: (s) => Math.round(X(s).usX) },
      { k: 'cm', label: 'Receiving costs', core: R, money: true, v: (s) => Math.round(X(s).cmX) },
      { k: 'landed', label: 'Landed cost', core: !R, money: true, cls: 'b', v: (s) => Math.round(X(s).landedX), total: (rows) => fmt(dtSum(rows, (s) => X(s).landedX)) },
      { k: 'rev', label: 'Revenue', money: true, v: (s) => Math.round(X(s).revenue), total: (rows) => fmt(dtSum(rows, (s) => X(s).revenue)) },
      cost ? { k: 'gp', label: 'Gross profit', money: true, v: (s) => Math.round(X(s).revenue - X(s).cogs) } : null,
      { k: 'loss', label: 'Losses', money: true, v: (s) => Math.round(X(s).lossX) || '' },
      { k: 'left', label: 'Stock left (cost)', money: true, v: (s) => Math.round(X(s).stockX) },
      { k: 'sold', label: 'Sold', core: !R, num: true, v: (s) => Math.round(pctSold(s)), html: (s) => X(s).units ? '<span class="dt-pct"><i style="width:' + Math.min(100, pctSold(s)) + '%"></i></span>' + Math.round(pctSold(s)) + '%' : dtNil },
    ],
  });
}
function trTable(list, id) {
  const units = (t) => t.status === 'requested' ? '' : (t.lines || []).reduce((a, l) => a + (t.gaps ? KC.trLine(l).sent : num(l.qty)), 0); const req = (t) => (t.lines || []).reduce((a, l) => a + num(l.reqQty), 0) || ''; const anyReq = list.some((t) => req(t));
  const live = (t) => t.status !== 'cancelled'; // a cancelled transfer moved nothing
  const got = (t) => t.status === 'received' ? (t.lines || []).reduce((a, l) => a + (t.gaps ? KC.trLine(l).got || 0 : num(l.receivedQty ?? l.qty)), 0) : '';
  return dataTable({
    id, rows: list, noun: 'transfer', empty: 'No transfers yet.',
    rowAttr: (t) => ' data-a="openTransfer" data-id="' + t.id + '"', rowClass: (t) => t.status === 'cancelled' ? 'cx' : '',
    cols: [
      { k: 'date', label: 'Date', core: true, v: (t) => t.date, html: (t) => dtDate(t.date) },
      { k: 'from', label: 'From', core: true, v: (t) => locName(t.from), html: (t) => '<b>' + esc(locName(t.from)) + '</b>' },
      { k: 'to', label: 'To', core: true, v: (t) => locName(t.to), html: (t) => '<b>' + esc(locName(t.to)) + '</b>' },
      { k: 'items', label: 'Items', wrap: true, v: (t) => (t.lines || []).map((l) => ((byId('products', l.productId) || {}).name || l.name || '?') + ' ×' + fmtQ(t.status === 'requested' ? num(l.reqQty) : t.gaps ? KC.trLine(l).sent : l.qty)).join(', ') },
      ...(anyReq ? [{ k: 'req', label: 'Asked', core: true, num: true, v: req, total: (rows) => fmt(dtSum(rows.filter(live), (t) => num(req(t)))) }] : []),
      { k: 'units', label: 'Sent', core: true, num: true, v: units, total: (rows) => fmt(dtSum(rows.filter(live), (t) => num(units(t)))) },
      { k: 'got', label: 'Received', core: true, num: true, v: got, total: (rows) => fmt(dtSum(rows.filter((t) => live(t) && got(t) !== ''), got)) },
      { k: 'short', label: 'Gap', core: true, num: true, total: (rows) => { const g = dtSum(rows.filter((t) => live(t) && got(t) !== ''), (t) => got(t) - units(t)); return g ? (g > 0 ? '+' : '') + fmtQ(g) : '—'; }, v: (t) => got(t) === '' ? '' : (got(t) - units(t)) || '', html: (t) => got(t) !== '' && got(t) !== units(t) ? '<span class="badge ' + (got(t) < units(t) ? 'bad' : 'warn') + '">' + (got(t) > units(t) ? '+' : '') + fmtQ(got(t) - units(t)) + '</span>' : dtNil },
      { k: 'reason', label: 'Reason', core: true, v: (t) => t.reason || '' },
      { k: 'status', label: 'Status', core: true, v: (t) => t.status || '', html: (t) => trBadge(t) },
      { k: 'by', label: 'Sent by', core: true, v: (t) => t.by || '', cls: 'mut' },
      { k: 'rby', label: 'Received by', v: (t) => t.receivedBy || '', cls: 'mut' },
    ],
  });
}

/** The 4 steps of a shipment; i = KC.stepOf(status). The last one, done, means in stock. */
function shipSteps(i) {
  return '<ol class="ssteps s4">' + KC.SHIP_STEPS.map(([k, l], j) => '<li class="' + (j < i || (j === 3 && i === 3) ? 'done' : j === i ? 'on' : '') + '"><span class="ss-d"></span><span class="ss-l">' + esc(tr(l)) + '</span></li>').join('') + '</ol>';
}
/* ---------- a container's costs in 4 boxes: Freight, Other shipping (USD) · Customs, Clearing & port (home currency) ---------- */
const COST_BOXES = [
  ['freight', 'Freight', 'US', 'Ocean freight', (c) => c.category === 'Ocean freight'],
  ['ship', 'Other shipping', 'US', 'Other shipping cost', (c) => c.category !== 'Ocean freight'],
  ['customs', 'Customs', 'CM', 'Customs duties – goods', (c) => /^Customs duties/.test(c.category || '')],
  ['clearing', 'Clearing & port', 'CM', 'Clearing agent fee', (c) => !/^Customs duties/.test(c.category || '')],
];
const boxCosts = (s, b) => (s.costs || []).filter((c) => (c.side || 'US') === b[2] && b[4](c));
/** side: 'CM' = only customs & clearing (on Receive) */
function costTiles(s, side) {
  const edit = can('containers'); const boxes = COST_BOXES.filter((b) => !side || b[2] === side);
  return '<div class="cost-tiles' + (boxes.length < 4 ? ' two' : '') + '">' + boxes.map((b) => { const cs = boxCosts(s, b); const tot = cs.reduce((a, c) => a + num(c.amount) * KC.rateOf(S(), c.currency || 'USD', s), 0);
    const curs = [...new Set(cs.map((c) => c.currency || 'USD'))]; const own = curs.length === 1 && curs[0] !== baseCode() ? money(cs.reduce((a, c) => a + num(c.amount), 0), curs[0]) : '';
    return '<' + (edit ? 'button type="button" data-a="shBox" data-s="' + s.id + '" data-k="' + b[0] + '"' : 'div') + ' class="cost-tile' + (cs.length ? ' has' : '') + '"><span class="ct-l">' + esc(tr(b[1])) + '</span><b class="money">' + (cs.length ? F(tot) : '—') + '</b><span class="ct-s">' + (cs.length ? esc(own || (cs.length + ' ' + tr(cs.length === 1 ? 'cost' : 'costs'))) : edit ? ic('plus', 'sm') + tr('Add') : '') + '</span></' + (edit ? 'button' : 'div') + '>'; }).join('') + '</div>';
}
/** a box tapped: its one cost opens to change it; otherwise a new cost of that kind */
A.shBox = (el) => {
  const s = byId('shipments', el.dataset.s); const b = COST_BOXES.find((x) => x[0] === el.dataset.k); if (!s || !b) return;
  const cs = boxCosts(s, b);
  if (cs.length === 1) return A.shCost({ dataset: { s: s.id, c: cs[0].id } });
  A.shCost({ dataset: { s: s.id, side: b[2], cat: b[3] } });
};

/* ---------- choosing what goes in a shipment: whole lines or part of them ---------- */
/** Items waiting to ship with a tick and a "units to ship" box each (all units by default). */
function shipPickHTML(inSheet, pre) {
  const free = K.raw.lots.filter((l) => K.C.lotX[l.id].stage === 'us' && (typeof lotAtPlace !== 'function' || lotAtPlace(l))).sort((a, b) => (a.purchaseDate || '').localeCompare(b.purchaseDate || '') || ((byId('products', a.productId) || {}).name || '').localeCompare((byId('products', b.productId) || {}).name || ''));
  if (!free.length) return '<div class="alert info">' + ic('buy', 'sm') + '<div>Nothing is waiting to ship yet. You can add items to this shipment later, once you record purchases made abroad.</div></div>';
  const units = free.reduce((a, l) => a + num(l.qty), 0); const cost = seeCost(); const on = (l) => pre && pre.includes(l.id);
  return '<div class="sp-box' + (inSheet ? ' bare' : '') + '">' + (inSheet ? '' : '<b>' + tr('What goes in this shipment') + '</b>') +
    '<div class="sp-tools"><div class="search grow">' + ic('search') + '<input class="inp" id="spQ" type="search" autocomplete="off" placeholder="' + esc(tr('Search Product ID, item, supplier, category…')) + '" aria-label="' + esc(tr('Search items waiting to ship')) + '"></div>' +
    '<label class="toggle sp-all"><input type="checkbox" id="spAll"> <span id="spAllL">' + tr('Tick all') + ' (' + fmt(free.length) + ')</span></label></div>' +
    '<div class="sp-head"><span></span><span>' + tr('Item') + '</span><span class="r">' + tr('Units to ship') + '</span></div>' +
    '<div class="sp-list">' + free.map((l) => { const p = byId('products', l.productId) || {}; const unit = (K.C.lotX[l.id] || {}).paidX || 0;
      const find = [p.code, p.name, p.category, p.subcategory, l.vendor, p.supplier, p.barcode, fmtDate(l.purchaseDate)].filter(Boolean).join(' ').toLowerCase();
      return '<label class="sp-it" data-s="' + esc(find) + '"><input type="checkbox" data-sp="' + l.id + '"' + (on(l) ? ' checked' : '') + '><span class="sp-n">' + (p.code ? '<span class="pid-t">' + esc(p.code) + '</span> ' : '') + '<b>' + esc(p.name || '?') + '</b>' +
        '<span class="sub">' + esc([p.category, l.vendor || p.supplier, tr('bought') + ' ' + fmtDate(l.purchaseDate), cost && unit ? fmt(unit) + ' F ' + tr('each') : ''].filter(Boolean).join(' · ')) + '</span></span>' +
        '<span class="sp-q"><input class="inp" inputmode="numeric" data-sq="' + l.id + '" data-max="' + num(l.qty) + '" data-u="' + Math.round(unit) + '" value="' + num(l.qty) + '" aria-label="Units of ' + esc(p.name || '') + ' to ship"><span class="sp-of">of ' + fmt(l.qty) + '</span></span></label>'; }).join('') +
    '<div class="hint pad sp-none hide">' + tr('No item matches your search.') + '</div></div>' +
    '<div class="sp-sum"><span id="spSum">' + tr('Nothing ticked yet') + '</span><span class="hint">' + fmt(units) + ' ' + tr('units waiting') + ' · ' + fmt(free.length) + ' ' + tr('lines') + '</span></div>' +
    '</div>';
}
function wireShipPick(sh, onSum) {
  const rows = () => $$('.sp-it', sh); const shown = () => rows().filter((r) => !r.classList.contains('hide'));
  const sum = () => { let n = 0, u = 0, v = 0; $$('[data-sq]', sh).forEach((i) => { const c = $('[data-sp="' + i.dataset.sq + '"]', sh); if (c && c.checked) { const q = Math.min(num(i.dataset.max), Math.max(0, Math.floor(num(i.value)))); n++; u += q; v += q * num(i.dataset.u); } });
    const e = $('#spSum', sh); if (e) e.innerHTML = n ? '<b>' + fmt(n) + ' ' + (n === 1 ? tr('line') : tr('lines')) + ' · ' + fmt(u) + ' ' + tr('units') + '</b>' + (seeCost() && v ? ' · ' + F(v) : '') : tr('Nothing ticked yet');
    const vis = shown(); const all = $('#spAll', sh); if (all) all.checked = vis.length > 0 && vis.every((r) => $('[data-sp]', r).checked);
    if (onSum) onSum(n, u); };
  const filter = () => { const q = (($('#spQ', sh) || {}).value || '').trim().toLowerCase(); const words = q.split(/\s+/).filter(Boolean);
    rows().forEach((r) => r.classList.toggle('hide', !words.every((w) => r.dataset.s.includes(w))));
    const n = shown().length; const L = $('#spAllL', sh); if (L) L.textContent = (q ? tr('Tick all shown') : tr('Tick all')) + ' (' + fmt(n) + ')';
    const none = $('.sp-none', sh); if (none) none.classList.toggle('hide', n > 0); sum(); };
  const all = $('#spAll', sh); if (all) all.onchange = (e) => { shown().forEach((r) => ($('[data-sp]', r).checked = e.target.checked)); sum(); };
  const q = $('#spQ', sh); if (q) { q.addEventListener('input', filter); q.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); }); }
  sh.addEventListener('input', (e) => { const i = e.target; if (!i.dataset || !i.dataset.sq) return; const c = $('[data-sp="' + i.dataset.sq + '"]', sh); const n = Math.floor(num(i.value)); if (c) c.checked = n > 0; sum(); });
  sh.addEventListener('change', (e) => { if (e.target.dataset && e.target.dataset.sp) sum(); });
  // typing in the box should not toggle the tick (it sits inside the label)
  sh.addEventListener('click', (e) => { if (e.target.dataset && e.target.dataset.sq) e.preventDefault(); });
  sum(); const first = $('.sp-it input[data-sp]:checked', sh); if (first) setTimeout(() => first.closest('.sp-it').scrollIntoView({ block: 'center' }), 50);
}
/** [[lotId, units]] for the ticked lines, or false when a quantity is wrong (message shown). */
function readShipPick(sh) {
  const out = [];
  for (const c of $$('[data-sp]', sh)) {
    if (!c.checked) continue; const i = $('[data-sq="' + c.dataset.sp + '"]', sh); const max = num(i.dataset.max); const q = Math.floor(num(i.value));
    const name = (byId('products', (byId('lots', c.dataset.sp) || {}).productId) || {}).name || 'an item';
    if (!(q > 0)) { toast('Type how many units of ' + name + ' to ship (or untick it)', true); i.focus(); return false; }
    if (q > max) { toast('Only ' + fmt(max) + ' units of ' + name + ' are waiting', true); i.focus(); return false; }
    out.push([c.dataset.sp, q]);
  }
  return out;
}
/* A purchase line can travel in parts: the units shipped become their own line (same purchase, price, tax and
 * receipt), the rest stays waiting. Totals, bills and landed costs stay the same because units × price is unchanged. */
const lotGroup = (l) => l.splitFrom || l.id;
const waitingSibling = (l) => K.raw.lots.find((x) => x.id !== l.id && lotGroup(x) === lotGroup(l) && (K.C.lotX[x.id] || {}).stage === 'us');
const waitOf = (l) => { const w = waitingSibling(l); return w ? num(w.qty) : 0; };
async function shipUnits(lot, qty, sid) {
  qty = Math.floor(qty); const total = num(lot.qty); if (qty <= 0) return;
  if (qty >= total) return save('lots', Object.assign({}, lot, { shipmentId: sid }));
  const part = Object.assign({}, lot, { id: uid('l_'), qty, shipmentId: sid, splitFrom: lotGroup(lot) }); delete part.createdAt; delete part.updatedAt;
  await save('lots', Object.assign({}, lot, { qty: total - qty }));
  await save('lots', part);
}
/** Take `qty` units of a shipped line back to "waiting to ship" (joins the waiting part of the same line). */
async function unshipUnits(lot, qty) {
  qty = Math.min(Math.floor(qty), num(lot.qty)); if (qty <= 0) return;
  const w = waitingSibling(lot);
  if (qty >= num(lot.qty)) {
    if (w && can('purchases')) { await save('lots', Object.assign({}, w, { qty: num(w.qty) + qty })); await remove('lots', lot.id); }
    else await save('lots', Object.assign({}, lot, { shipmentId: '' }));
    return;
  }
  await save('lots', Object.assign({}, lot, { qty: num(lot.qty) - qty }));
  if (w) await save('lots', Object.assign({}, w, { qty: num(w.qty) + qty }));
  else { const back = Object.assign({}, lot, { id: uid('l_'), qty, shipmentId: '', splitFrom: lotGroup(lot) }); delete back.createdAt; delete back.updatedAt; ['recvMissing', 'recvDamaged'].forEach((k) => delete back[k]); await save('lots', back); }
}
/** Change how many units of a line travel in its shipment (before it is unloaded). */
async function setShipQty(lot, n) {
  n = Math.max(0, Math.floor(n)); const cur = num(lot.qty); const x = K.C.lotX[lot.id] || {};
  if (n === cur) return;
  if (n < cur) { if (n < num(x.sold) + num(x.out || 0)) return toast('Some units are already sold to a client', true); return unshipUnits(lot, cur - n); }
  const w = waitingSibling(lot); const can_ = w ? num(w.qty) : 0; const add = Math.min(n - cur, can_);
  if (!add) return toast('No more units of this line are waiting to ship', true);
  if (add >= can_ && can('purchases')) { await save('lots', Object.assign({}, lot, { qty: cur + add })); await remove('lots', w.id); }
  else { await save('lots', Object.assign({}, w, { qty: can_ - add })); await save('lots', Object.assign({}, lot, { qty: cur + add })); }
  if (add < n - cur) toast('Only ' + fmt(add) + ' more were waiting', true);
}
document.addEventListener('change', async (e) => {
  const i = e.target; if (!i.dataset || !i.dataset.shq) return;
  const l = byId('lots', i.dataset.shq); if (!l) return;
  await setShipQty(l, num(i.value)); refreshSheets(); scheduleRender();
});

/** Adding to a shipment that already reached Cameroon: show what changes, then ask. Resolves true to go ahead. */
function confirmLocalAdd(sx, pick) {
  return new Promise((res) => {
    const inStock = stIdx(sx.status) >= 5; const loc = sx.locationId || 'main';
    const st = KC.SHIP_STATUSES[stIdx(sx.status)][1];
    const by = {}; pick.forEach(([lid, q]) => { const l = byId('lots', lid); if (!l) return; by[l.productId] = (by[l.productId] || 0) + q; });
    const units = Object.values(by).reduce((a, q) => a + q, 0);
    const rows = Object.entries(by).map(([pid, q]) => { const p = byId('products', pid) || {}; const x = K.C.prodX[pid] || {}; const now = Math.max(0, (x.byLoc || {})[loc] || 0);
      return '<tr><td>' + esc(p.name || '?') + '</td><td class="r b">+' + fmt(q) + '</td>' + (inStock ? '<td class="r">' + fmt(now) + '</td><td class="r b">' + fmt(now + q) + '</td>' : '') + '</tr>'; }).join('');
    const el = openSheet({
      title: inStock ? 'Add to the stock you already have?' : 'Add to a shipment already in Cameroon?',
      body: '<div class="lw">' +
        '<div class="lw-box' + (inStock ? ' strong' : '') + '">' + ic('alert') + '<div><b>' + esc(sx.name || 'This shipment') + '</b> is already <b>' + esc(st.toLowerCase()) + '</b>' + (allLocs().length > 1 && inStock ? ' at ' + esc(locName(loc)) : '') + '.<br>' +
          (inStock ? 'These ' + fmt(units) + ' unit' + (units === 1 ? '' : 's') + ' will be added to your stock in Cameroon straight away and can be sold at once.' : 'These ' + fmt(units) + ' unit' + (units === 1 ? '' : 's') + ' will be added to it and counted when you unload it.') + '</div></div>' +
        '<div class="lw-tw"><table class="lw-t"><thead><tr><th>Item</th><th class="r">Adding</th>' + (inStock ? '<th class="r">In stock now</th><th class="r">After</th>' : '') + '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<p class="hint">Only do this if these goods really travelled in ' + esc(sx.name || 'this shipment') + '. Otherwise go back and start a new shipment.</p></div>',
      foot: '<button class="btn grow" id="lwNo">Go back</button><button class="btn pri grow" id="lwYes">' + ic('check', 'sm') + (inStock ? 'Yes, add ' + fmt(units) + ' to stock' : 'Yes, add ' + fmt(units) + ' units') + '</button>',
      onClose: () => res(false),
    });
    $('#lwNo', el).onclick = () => closeSheet();
    $('#lwYes', el).onclick = () => { el._onClose = null; closeSheet(); res(true); };
  });
}

/* ================= PACKS YOU PUT TOGETHER (Brocan) =================
 * Several items sold together at one price. Each item leaves stock when a pack is sold. Prices follow the items
 * (compute.js packPrices); a pack already sold keeps its contents: make a new pack instead. */
const packsAll = () => (K.raw.packs || []).slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''));
const packSold = (id) => K.raw.sales.filter((s) => K.C.saleX[s.id] && K.C.saleX[s.id].status !== 'cancelled').reduce((a, s) => { const seen = {}; (s.lines || []).forEach((l) => { if (l.bundle && l.bundle.id === id && !seen[l.bundle.key]) { seen[l.bundle.key] = 1; a += num(l.bundle.n); } }); return a; }, 0);
const packFree = (pk) => KC.packAvail(pk, (pid) => (typeof availFor === 'function' ? availFor(pid) - (typeof cartQty === 'function' ? cartQty(pid) : 0) : (K.C.prodX[pid] || {}).available || 0));
const packPP = (pk) => KC.packPrices(pk, K.C, K.raw.products);
const packItemsText = (pk) => (pk.items || []).map((it) => fmtQ(it.qty) + ' × ' + ((byId('products', it.productId) || {}).name || '?')).join(', ');
VIEWS.packs = {
  render() {
    const list = packsAll(); const ed = can('stockEdit');
    return '<div class="row between wrap mb gap6"><p class="muted small" style="margin:0">' + tr('Several items sold together at one price. Each item leaves stock when a pack is sold.') + '</p>' + (ed ? '<button class="btn pri" data-a="packEdit">' + ic('plus', 'sm') + 'New pack</button>' : '') + '</div>' +
      (list.length ? '<div class="tw"><table class="t pkl-t"><thead><tr><th>Pack</th><th>Items</th><th class="r">Price</th><th class="r">Separately</th><th class="r">Can make here</th><th class="r">Sold</th></tr></thead><tbody>' +
        list.map((pk) => { const pp = packPP(pk); return '<tr class="click' + (pk.archived ? ' cx' : '') + '" data-a="packEdit" data-id="' + esc(pk.id) + '"><td><b>' + esc(pk.name) + '</b>' + (pk.archived ? ' <span class="badge">Hidden</span>' : '') + '</td><td class="small">' + esc(packItemsText(pk)) + '</td><td class="r"><b>' + F(pp.normal) + '</b>' + (pp.low < pp.normal || pp.high > pp.normal ? '<div class="tiny muted">' + fmt(pp.low) + ' – ' + fmt(pp.high) + '</div>' : '') + '</td><td class="r">' + fmt(pp.separate) + (pp.saving > 0 ? '<div class="tiny muted">−' + fmt(pp.saving) + '</div>' : '') + '</td><td class="r">' + fmtQ(packFree(pk)) + '</td><td class="r">' + fmtQ(packSold(pk.id)) + '</td></tr>'; }).join('') + '</tbody></table></div>'
      : '<div class="card pad2 center"><p class="muted">' + tr('No pack yet. A pack is a few items sold together at one price, for example a gift box.') + '</p></div>');
  },
};
A.packEdit = (el) => {
  if (!can('stockEdit')) return el.dataset.id ? null : toast('You cannot change packs', true);
  const id = el.dataset.id; const pk0 = id ? byId('packs', id) : null; const sold = id ? packSold(id) > 0 : false;
  const st = { name: pk0 ? pk0.name : '', items: pk0 ? JSON.parse(JSON.stringify(pk0.items || [])) : [{ productId: '', qty: 1 }], off: pk0 && num(pk0.off) ? pk0.off : '', price: pk0 && num(pk0.price) ? pk0.price : '' };
  const prods = K.raw.products.filter((p) => !p.archived).sort((a, b) => a.name.localeCompare(b.name));
  const opts = (v) => '<option value="">' + tr('Choose an item…') + '</option>' + prods.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === v ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
  const sh = openSheet({ title: pk0 ? pk0.name : 'New pack', body: '', foot: (pk0 ? (sold ? '<button class="btn" id="pkHide">' + (pk0.archived ? 'Show again' : 'Hide') + '</button>' : '<button class="btn danger" id="pkDel">Delete</button>') : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="pkSave">Save</button>' });
  const preview = () => { const pk = { items: st.items.filter((x) => x.productId && num(x.qty) > 0), off: st.off, price: st.price }; const box = $('#pkPrev', sh); if (!box) return;
    if (!pk.items.length) { box.innerHTML = '<span class="muted small">' + tr('Choose the items to see the prices.') + '</span>'; return; }
    const pp = KC.packPrices(pk, K.C, K.raw.products); const can = packFree(pk);
    box.innerHTML = '<div><span>Separately</span><b>' + F(pp.separate) + '</b></div><div><span>Lowest</span><b>' + F(pp.low) + '</b></div><div class="on"><span>Pack price</span><b>' + F(pp.normal) + '</b></div><div><span>Highest</span><b>' + F(pp.high) + '</b></div>' +
      '<p class="tiny muted">' + (pp.saving > 0 ? tr('The customer saves') + ' ' + F(pp.saving) + ' (' + Math.round(pp.saving / pp.separate * 100) + '%) · ' : '') + fmtQ(can) + ' ' + tr('can be made at') + ' ' + esc(locName(K.loc)) + '</p>'; };
  const draw = () => {
    setSheetBody(sh, field('Pack name', inp('pkName', st.name, 'placeholder="e.g. Breakfast box" maxlength="60" id="pkName"')) +
      '<h3 class="mt mb">Items in the pack</h3>' + (sold ? '<p class="small muted mb">' + tr('This pack was already sold, so its items cannot change. Make a new pack instead.') + '</p>' : '') +
      st.items.map((it, i) => '<div class="pk-row"><select class="inp" data-pkp="' + i + '"' + (sold ? ' disabled' : '') + '>' + opts(it.productId) + '</select><input class="inp r" inputmode="decimal" data-pkq="' + i + '" value="' + esc(it.qty) + '" aria-label="Quantity"' + (sold ? ' disabled' : '') + '>' + (sold ? '' : '<button type="button" class="icon-btn" data-pkrm="' + i + '" aria-label="Remove">' + ic('trash', 'sm') + '</button>') + '</div>').join('') +
      (sold ? '' : '<button type="button" class="btn sm mt" id="pkAdd">' + ic('plus', 'sm') + 'Add an item</button>') +
      '<div class="grid2 mt">' + field('Reduction %', inp('pkOff', st.off, 'inputmode="decimal" placeholder="e.g. 10" id="pkOff"')) + field('Or your own pack price', inp('pkPrice', st.price, 'inputmode="decimal" placeholder="Optional" id="pkPrice"')) + '</div>' +
      '<div class="pk-prev" id="pkPrev"></div>');
    preview();
  };
  draw();
  sh.addEventListener('input', (e) => { const t = e.target;
    if (t.id === 'pkName') st.name = t.value; else if (t.id === 'pkOff') { st.off = t.value; if (t.value) { st.price = ''; $('#pkPrice', sh).value = ''; } } else if (t.id === 'pkPrice') { st.price = t.value; if (t.value) { st.off = ''; $('#pkOff', sh).value = ''; } }
    else if (t.dataset.pkq !== undefined) st.items[+t.dataset.pkq].qty = t.value; preview(); });
  sh.addEventListener('change', (e) => { const t = e.target; if (t.dataset.pkp !== undefined) { st.items[+t.dataset.pkp].productId = t.value; preview(); } });
  sh.addEventListener('click', (e) => { const r = e.target.closest('[data-pkrm]'); if (r) { st.items.splice(+r.dataset.pkrm, 1); if (!st.items.length) st.items.push({ productId: '', qty: 1 }); draw(); return; } if (e.target.closest('#pkAdd')) { st.items.push({ productId: '', qty: 1 }); draw(); } });
  $('#pkSave', sh).onclick = async (e) => {
    const items = []; for (const it of st.items) { if (!it.productId) continue; if (!(num(it.qty) > 0)) return toast('Type the quantity of each item', true); const ex = items.find((x) => x.productId === it.productId); if (ex) ex.qty = num(ex.qty) + num(it.qty); else items.push({ productId: it.productId, qty: num(it.qty) }); }
    if (!st.name.trim()) return toast('Name the pack', true); if (!items.length) return toast('Choose the items in the pack', true);
    if (items.length === 1 && num(items[0].qty) === 1) return toast('A pack needs more than one item', true);
    if (num(st.off) < 0 || num(st.off) >= 100) return toast('The reduction must be between 0 and 99%', true);
    const dup = (K.raw.packs || []).find((x) => x.id !== id && (x.name || '').trim().toLowerCase() === st.name.trim().toLowerCase()); if (dup) return toast('Another pack already has this name', true);
    const doc = Object.assign({}, pk0 || { createdAt: new Date().toISOString() }, { id: id || uid('pk_'), name: st.name.trim(), items: sold ? pk0.items : items, off: num(st.price) > 0 ? 0 : num(st.off), price: num(st.price) > 0 ? num(st.price) : null });
    e.target.disabled = true; if (await save('packs', doc)) { closeSheet(); scheduleRender(); toast('Pack saved · ' + F(packPP(doc).normal)); } else e.target.disabled = false;
  };
  if ($('#pkDel', sh)) $('#pkDel', sh).onclick = async () => { if (!(await confirmBox('Delete this pack?', 'Delete', true))) return; if (await remove('packs', id)) { closeSheet(); scheduleRender(); } };
  if ($('#pkHide', sh)) $('#pkHide', sh).onclick = async () => { if (await save('packs', Object.assign({}, pk0, { archived: !pk0.archived }))) { closeSheet(); scheduleRender(); } };
};

/* ================= PRODUCTS: the list of every product the business has or ever had =================
 * The same items Buy, Stock and Sell use (one Product ID each), laid out like the workbook's Products sheet.
 * Adding a product here adds no stock: stock comes only from a purchase. */
const prodUsdRate = () => (typeof puRateSet === 'function' ? puRateSet('USD') : 0) || num((S().fxRates || {}).USD) || num(S().fxRate);
/** its last price paid in USD (what the list shows, faint, when no cost price was typed) */
const prodLastUsd = (p) => { const l = K.raw.lots.filter((x) => x.productId === p.id && (x.currency || 'USD') === 'USD' && num(x.unitCost) > 0).sort((a, b) => String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || '')))[0]; return l ? num(l.unitCost) : 0; };
const prodLastVendor = (p) => { const l = K.raw.lots.filter((x) => x.productId === p.id && x.vendor).sort((a, b) => String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || '')))[0]; return l ? l.vendor : ''; };
const prodBought = (p) => K.raw.lots.some((l) => l.productId === p.id);
const PL_F = { all: (p) => !p.archived, bought: (p) => !p.archived && prodBought(p), never: (p) => !p.archived && !prodBought(p), archived: (p) => !!p.archived };
const prodText = (p) => [p.code, p.name, p.category, p.subcategory, p.unit, p.supplier, p.notes, p.brand, p.model, p.barcode].filter(Boolean).join(' ').toLowerCase();
VIEWS.products = {
  render() {
    const f = PL_F[K.ui.plF] ? K.ui.plF : 'all';
    const words = String(K.ui.plQ || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (p) => { const t = prodText(p); return words.every((w) => t.includes(w)); };
    const all = K.raw.products.filter((p) => !KC.kitchenOnly(p));
    const list = all.filter(PL_F[f]).filter(hit).sort((a, b) => KC.codeNum(a.code) - KC.codeNum(b.code) || String(a.name).localeCompare(b.name));
    const live = all.filter((p) => !p.archived);
    const cats = new Set(live.map((p) => p.category).filter(Boolean)), sups = new Set(live.map((p) => p.supplier || prodLastVendor(p)).filter(Boolean));
    const nB = live.filter(prodBought).length;
    const chip = (k, l) => '<button type="button" class="chip' + (f === k ? ' on' : '') + '" data-a="plF" data-v="' + k + '">' + esc(tr(l)) + ' <span class="chip-n">' + fmt(all.filter(PL_F[k]).filter(hit).length) + '</span></button>';
    return '<div class="row wrap between mb st-top"><div class="row wrap gap6">' + (can('stockEdit') ? '<button class="btn pri" data-a="plNew">' + ic('plus') + tr('New product') + '</button><button class="btn" data-a="plUpload">' + ic('up') + tr('Upload Excel') + '</button>' : '') + '</div>' +
      (can('export') ? '<div class="row wrap gap6"><button class="btn ghost" data-a="plXlsx">' + ic('dl') + 'Excel</button></div>' : '') + '</div>' +
      '<div class="kpis mb2">' + kpi(tr('Products'), fmt(live.length), all.length > live.length ? fmt(all.length - live.length) + ' ' + tr('archived') : '', true) + kpi(tr('Categories'), fmt(cats.size)) + kpi(tr('Suppliers'), fmt(sups.size)) +
        kpi(tr('Bought before'), fmt(nB), fmt(live.length - nB) + ' ' + tr('never bought yet')) + '</div>' +
      '<section class="card mb"><div class="home-card-h"><h2>' + tr('Product list') + '</h2><span class="hint">' + tr('Every product you have or ever had. Adding one here adds no stock.') + '</span></div>' +
      '<div class="pad row wrap ship-tools"><div class="chips">' + chip('all', 'All') + chip('bought', 'Bought before') + chip('never', 'Never bought') + chip('archived', 'Archived') + '</div>' +
      '<div class="search grow">' + ic('search') + '<input class="inp" type="search" autocomplete="off" placeholder="' + esc(tr('Search Product ID, name, category, supplier…')) + '" value="' + esc(K.ui.plQ || '') + '" data-i="plQ"></div></div>' +
      prodListTable(list, words.length ? 'No product matches your search.' : 'No products yet. Add your first one with New product.') +
      '<div class="hint pad">' + tr('Tap a product to change it.') + ' ' + tr('Grey, slanted values come from its last purchase: type your own to replace them.') + '</div></section>';
  },
};
function prodListTable(list, empty) {
  const cost = seeCost(); const r = prodUsdRate();
  const usd = (p) => num(p.costUsd) || 0;
  return dataTable({
    id: 'prodList', rows: list, noun: 'product', empty,
    rowAttr: (p) => ' data-a="plEdit" data-id="' + p.id + '"', rowClass: (p) => p.archived ? 'cx' : '',
    cols: [
      { k: 'code', label: 'Product ID', core: true, v: (p) => p.code || '', html: (p) => p.code ? '<span class="pid-t">' + esc(p.code) + '</span>' : '—' },
      { k: 'name', label: 'Product name', core: true, wrap: true, cls: 'si-item', v: (p) => p.name, html: (p) => '<b>' + esc(p.name) + '</b>' },
      { k: 'cat', label: 'Category', core: true, v: (p) => p.category || '' },
      { k: 'sub', label: 'Subcategory', v: (p) => p.subcategory || '' },
      { k: 'lo', label: 'Lowest price ' + baseCode(), core: true, money: true, v: (p) => num(p.priceMin) || '' },
      { k: 'sp', label: 'Target sell price ' + baseCode(), core: true, money: true, v: (p) => num(p.priceMax) || '', html: (p) => num(p.priceMax) ? fmt(p.priceMax) : '—' },
      { k: 'hi', label: 'Highest price ' + baseCode(), core: true, money: true, v: (p) => num(p.priceHigh) || '' },
      { k: 'unit', label: 'Unit', core: true, v: (p) => p.unit || 'piece' },
      cost ? { k: 'cu', label: 'Cost price USD', core: true, num: true, v: (p) => usd(p) || prodLastUsd(p) || '', html: (p) => usd(p) ? money(usd(p), 'USD') : prodLastUsd(p) ? '<span class="pl-last" title="' + esc(tr('Last price paid (no cost price typed)')) + '">' + money(prodLastUsd(p), 'USD') + '</span>' : '—' } : null,
      cost ? { k: 'cb', label: 'Cost price ' + baseCode(), core: true, money: true, v: (p) => Math.round((usd(p) || prodLastUsd(p)) * r) || '', html: (p) => { const v = Math.round((usd(p) || prodLastUsd(p)) * r); return v ? (usd(p) ? fmt(v) : '<span class="pl-last">' + fmt(v) + '</span>') : '—'; } } : null,
      { k: 'ws', label: 'Wholesale price ' + baseCode(), money: true, v: (p) => num(p.priceWholesale) || '' },
      { k: 'low', label: 'Low stock level', num: true, v: (p) => p.lowStock ?? '', html: (p) => p.lowStock != null && p.lowStock !== '' ? fmt(p.lowStock) : '<span class="faint">' + fmt(KC.lowAt(p, S())) + '</span>' },
      { k: 'moq', label: 'MOQ', num: true, v: (p) => num(p.moq) || '', html: (p) => num(p.moq) ? fmt(p.moq) : '—' },
      { k: 'sup', label: 'Supplier', core: true, v: (p) => p.supplier || prodLastVendor(p), html: (p) => p.supplier ? esc(p.supplier) : prodLastVendor(p) ? '<span class="pl-last" title="' + esc(tr('Last bought from (no supplier typed)')) + '">' + esc(prodLastVendor(p)) + '</span>' : '—' },
      { k: 'notes', label: 'Notes', wrap: true, v: (p) => p.notes || '', cls: 'mut' },
    ].filter(Boolean),
  });
}
A.plF = (el) => { K.ui.plF = el.dataset.v; render(true); };
I.plQ = liveSearch('plQ');
A.plNew = () => prodListForm(null);
A.plEdit = (el) => prodListForm(el.dataset.id);
A.plXlsx = () => {
  const r = prodUsdRate();
  const rows = K.raw.products.filter((p) => !KC.kitchenOnly(p)).sort((a, b) => KC.codeNum(a.code) - KC.codeNum(b.code)).map((p) => Object.assign({ 'Product ID': p.code || '', 'Product Name': p.name, Category: p.category || '', Subcategory: p.subcategory || '', Unit: p.unit || 'piece' },
    seeCost() ? { 'Cost Price USD': num(p.costUsd) || '', ['Cost Price ' + baseCode()]: num(p.costUsd) ? Math.round(num(p.costUsd) * r) : '', 'Last Paid USD': prodLastUsd(p) || '' } : {},
    { ['Lowest Price ' + baseCode()]: num(p.priceMin) || '', ['Target Sell Price ' + baseCode()]: num(p.priceMax) || '', ['Highest Price ' + baseCode()]: num(p.priceHigh) || '', ['Wholesale Price ' + baseCode()]: num(p.priceWholesale) || '', 'Low Stock Level': p.lowStock ?? '', MOQ: num(p.moq) || '', Supplier: p.supplier || '', Brand: p.brand || '', Model: p.model || '', Condition: p.condition || 'New', Size: num(p.size) || '', 'Size Unit': p.sizeUnit || '', Barcode: p.barcode || '', Notes: p.notes || '', Archived: p.archived ? 'Yes' : '' }));
  xlsxDownload('Products-' + todayStr() + '.xlsx', { Products: rows });
};
/** add or change a product: the workbook's columns, nothing else (photos, barcode, markups: "More settings") */
function prodListForm(id) {
  const p = id ? byId('products', id) : { unit: 'piece', category: catOpts()[0] || 'Other' }; if (!p) return;
  const ro = !can('stockEdit'); const cost = seeCost(); const r = prodUsdRate();
  const sups = [...new Set(K.raw.products.map((o) => o.supplier).concat(K.raw.lots.map((l) => l.vendor)).filter(Boolean))].slice(0, 200);
  const cats = catOpts(); if (p.category && !cats.includes(p.category)) cats.unshift(p.category);
  const last = id ? prodLastUsd(p) : 0;
  const sh = openSheet({
    title: id ? (p.code ? p.code + ' · ' : '') + p.name : tr('New product'),
    body: '<div class="col">' +
      (id ? '' : '<div class="alert info mb">' + ic('info', 'sm') + '<div>' + tr('This adds the product to your list only. Its stock comes when you buy it (Buy).') + '</div></div>') +
      '<div class="grid2">' + field(tr('Product ID'), inp('code', p.code || '', 'maxlength="24" autocapitalize="characters" autocomplete="off" placeholder="' + esc(KC.nextCode(K.raw.products)) + '"') + '<span class="hint">' + tr('Leave empty: the next free ID is given.') + '</span>') +
        field(tr('Product name'), inp('name', p.name || '', 'autocomplete="off" placeholder="e.g. Dawn Platinum Advanced Power"')) + '</div>' +
      '<div class="grid2">' + field(tr('Category'), sel('category', cats, p.category)) + field(tr('Unit'), sel('unit', unitChoices(p.unit), p.unit || 'piece')) + '</div>' +
      (cost ? '<div class="grid2">' + field(tr('Cost price (USD)'), inp('costUsd', p.costUsd ?? '', 'inputmode="decimal" id="plCost" placeholder="' + (last ? esc(tr('Last paid') + ' ' + last) : 'e.g. 13') + '"') + '<span class="hint" id="plCostB"></span>') +
        field(tr('Target sell price') + ' (' + baseSym() + ')', inp('priceMax', p.priceMax || '', 'inputmode="numeric" placeholder="e.g. 12500"')) + '</div>'
        : '<div class="grid2">' + field(tr('Target sell price') + ' (' + baseSym() + ')', inp('priceMax', p.priceMax || '', 'inputmode="numeric"')) + '<div></div></div>') +
      '<div class="grid3">' + field(tr('Low stock level'), inp('lowStock', p.lowStock ?? '', 'inputmode="numeric" placeholder="' + esc(tr('Default') + ' ' + (num(S().lowStock) || 3)) + '"')) +
        field(tr('MOQ'), inp('moq', p.moq ?? '', 'inputmode="numeric" placeholder="' + esc(tr('Optional')) + '"')) +
        field(tr('Supplier'), inp('supplier', p.supplier || '', 'list="plSupL" placeholder="e.g. Costco"') + '<datalist id="plSupL">' + sups.map((n) => '<option value="' + esc(n) + '">').join('') + '</datalist>') + '</div>' +
      field(tr('Notes'), '<textarea class="inp" name="notes" rows="2">' + esc(p.notes || '') + '</textarea>') +
      (id ? '<label class="toggle"><input type="checkbox" name="archived"' + (p.archived ? ' checked' : '') + '>' + tr('Archive (we no longer carry it)') + '</label>' : '') + '</div>',
    foot: ro ? '<button class="btn grow" data-a="sheetClose">' + tr('Close') + '</button>' :
      (id && !prodUsed(id) ? '<button class="btn danger" id="plDel" title="' + esc(tr('Delete')) + '">' + ic('trash') + '</button>' : '') +
      (id ? '<button class="btn" id="plMore">' + tr('More settings') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">' + tr('Cancel') + '</button><button class="btn pri grow" id="plSave">' + tr('Save') + '</button>',
  });
  if (ro) { $$('input,select,textarea', sh).forEach((i) => (i.disabled = true)); return; }
  const cb = $('#plCost', sh), cbl = $('#plCostB', sh);
  const showB = () => { if (!cb) return; const v = num(cb.value) || (!cb.value && last) || 0; cbl.textContent = v && r ? '= ' + F(Math.round(v * r)) + (cb.value ? '' : ' (' + tr('last paid') + ')') : ''; };
  if (cb) { cb.oninput = showB; showB(); }
  if ($('#plMore', sh)) $('#plMore', sh).onclick = () => { closeSheet(); editProduct(id); };
  if ($('#plDel', sh)) $('#plDel', sh).onclick = async () => { if (await confirmBox(tr('Delete') + ' ' + p.name + '?', tr('Delete'), true)) { await remove('products', id); closeSheet(); scheduleRender(); } };
  $('#plSave', sh).onclick = async () => {
    const v = formVals(sh); v.name = String(v.name || '').trim(); if (!v.name) return toast(tr('Enter the product name'), true);
    v.code = String(v.code || '').toUpperCase().replace(/[\s-]+/g, '') || p.code || '';
    const others = K.raw.products.filter((q) => q.id !== id);
    { const o = v.code && KC.byCode(others, v.code); if (o) return toast(tr('Product ID') + ' ' + v.code + ' ' + tr('is already used by') + ' ' + o.name, true); }
    const same = others.find((q) => String(q.name).trim().toLowerCase() === v.name.toLowerCase());
    if (same && !(await confirmBox(tr('You already have a product with this name') + ': ' + (same.code ? same.code + ' · ' : '') + same.name + '. ' + tr('Save another one?'), tr('Save')))) return;
    if ('costUsd' in v) v.costUsd = v.costUsd === '' ? null : Math.max(0, num(v.costUsd));
    v.priceMax = v.priceMax === '' ? null : Math.max(0, num(v.priceMax));
    v.lowStock = v.lowStock === '' ? null : Math.max(0, num(v.lowStock)); v.moq = v.moq === '' ? null : Math.max(0, num(v.moq));
    v.supplier = String(v.supplier || '').trim(); v.notes = String(v.notes || '').trim(); if (id) v.archived = !!v.archived;
    const np = Object.assign({}, p, v, { id: id || uid('pr_') }, id ? {} : { condition: 'New', subcategory: (subOpts(v.category) || [])[0] || '', markup: null, minMarkup: null, priceMin: null, barcode: '', size: null, packs: [] });
    if (await save('products', id ? withPriceLog(p, np, 'Product list') : np)) { closeSheet(); scheduleRender(); toast(id ? tr('Saved') : (np.code || '') + ' ' + tr('added to your products')); }
  };
}
/* ---------- products from a spreadsheet (product-import.js reads it; nothing is saved before the person has checked it) ----------
 * 1 choose the file · 2 match its columns (done by name, the person checks) · 3 see what each row will do · save. */
A.plUpload = () => {
  const sh = openSheet({ title: tr('Upload products'), body: '<div class="col"><p class="small">' + tr('Upload the Excel or CSV list you already have: your own column names are fine. You choose which column is which, then check everything before it is saved.') + '</p>' +
      '<div class="alert info">' + ic('info', 'sm') + '<div>' + tr('This fills your product list: names, IDs, categories, prices… It adds no stock: stock comes when you buy (Buy).') + '</div></div>' +
      '<p class="small muted">' + tr('No list yet? Download the template, fill it and upload it here.') + '</p></div>',
    foot: '<button class="btn" id="piTpl">' + ic('dl') + tr('Template') + '</button><button class="btn pri grow" id="piFile">' + tr('Choose a file') + '</button>' });
  $('#piTpl', sh).onclick = prodTemplate;
  $('#piFile', sh).onclick = async () => {
    if (!window.XLSX || !window.ProductImport) return toast('Excel library still loading — try again in a moment', true);
    const f = await pickFile('.xlsx,.xls,.csv'); if (!f) return;
    let wb, pick;
    try { wb = await readSheet(f); pick = ProductImport.pickSheet(wb.SheetNames.map((n) => ({ name: n, rows: piRows(wb, n) })), untr, [baseCode(), baseSym()]); }
    catch (e) { return toast(/password|encrypt/i.test(e.message || '') ? tr('This file has a password. Open it in Excel, remove the password, save it, then upload it again.') : tr('Could not read this file') + ': ' + e.message, true); }
    if (!pick) return toast('This file has no rows to read', true);
    if (K.sheets.includes(sh)) closeSheet();
    prodImport(wb, f.name, pick);
  };
};
const piRows = (wb, n) => { const ws = wb.Sheets[n]; return ws && ws['!ref'] ? colRows(ws) : []; };
const piLabel = (k) => (k === 'costBase' ? tr('Cost price') + ' (' + baseSym() + ')' : tr(ProductImport.LABEL[k]));
const PI_COST = ['costUsd', 'costBase', 'priceMax', 'priceMin', 'priceHigh', 'priceWholesale'];
function prodTemplate() {
  if (!window.XLSX) return toast('Excel library still loading — try again in a moment', true);
  const c = catOpts(); const B = ' ' + baseCode();
  const row = (o) => Object.assign({ 'Product ID': '', 'Product Name': '', Category: '', Subcategory: '', Unit: 'piece' }, seeCost() ? { 'Cost Price USD': '', ['Lowest Price' + B]: '', ['Selling Price' + B]: '', ['Highest Price' + B]: '', ['Wholesale Price' + B]: '' } : {}, { 'Low Stock Level': '', MOQ: '', Supplier: '', Brand: '', Size: '', 'Size Unit': '', Barcode: '', Notes: '' }, o);
  const P = (a, b, d, e, f) => (seeCost() ? { 'Cost Price USD': a, ['Lowest Price' + B]: b, ['Selling Price' + B]: d, ['Highest Price' + B]: e, ['Wholesale Price' + B]: f } : {});
  xlsxDownload('Products-template.xlsx', { Products: [
    row(Object.assign({ 'Product Name': 'Quaker Oats Old Fashioned', Category: c[0] || 'Other', Subcategory: subOpts(c[0])[0] || '', 'Low Stock Level': 5, Supplier: 'Costco', Brand: 'Quaker', Size: 2.6, 'Size Unit': 'kg', Notes: 'Example: delete this row' }, P(9.98, 9000, 10000, 12000, 8500))),
    row(Object.assign({ 'Product Name': 'Tide Pods 152 ct', Category: c[1] || c[0] || 'Other', Unit: 'box', 'Low Stock Level': 3, Supplier: "Sam's Club", Brand: 'Tide', Notes: 'Example: delete this row' }, P(28.98, 25000, 28000, 30000, 24000))),
  ] });
}
/** why a row is left out, or what to know about it */
function piSay(m, no) {
  const [k, a, b] = m; const q = (v) => '“' + v + '”'; const n = (v) => fmt(v);
  switch (k) {
    case 'not read': return tr(a) + ': ' + tr('could not read') + ' ' + q(b);
    case 'long id': return tr('The Product ID is longer than 24 characters');
    case 'other name': return tr('This Product ID is already') + ' ' + q(a) + ' ' + tr('in your list');
    case 'unknown id': return tr('No product name, and this Product ID is not in your list');
    case 'two names': return tr('Several of your products have this name: add the Product ID');
    case 'twice': return tr('Same product as row') + ' ' + no(a);
    case 'have': return tr('Already in your list');
    case 'keeps id': return tr('Found by its name: it keeps its Product ID') + ' ' + a;
    case 'barcode': return tr('Barcode not used: another product has it') + ' (' + a + ')';
    case 'unit': return tr('Unit not known, not used') + ': ' + q(a);
    case 'unit kept': return tr('Its stock is counted by') + ' ' + tr(a) + ': ' + tr('the unit stays');
    case 'no rate': return tr('Cost price not used: set the USD rate in Settings first');
    case 'no right': return tr('Prices not used: you do not have the permission to see costs');
    case 'negative': return tr('A price is below zero');
    case 'from high': return tr('No selling price in the file: the highest price is used');
    case 'low over high': return tr('The lowest price') + ' ' + n(a) + ' ' + tr('is above the highest price') + ' ' + n(b);
    case 'low over price': return tr('The lowest price') + ' ' + n(a) + ' ' + tr('is above the selling price') + ' ' + n(b);
    case 'high under price': return tr('The highest price') + ' ' + n(a) + ' ' + tr('is under the selling price') + ' ' + n(b);
    case 'wholesale over price': return tr('The wholesale price') + ' ' + n(a) + ' ' + tr('is above the selling price') + ' ' + n(b);
    default: return k;
  }
}
function prodImport(wb, fileName, pick) {
  const PI = ProductImport; const COLS = PI.COLS.filter((c) => seeCost() || !PI_COST.includes(c[0])); const base = [baseCode(), baseSym()];
  const st = { step: 1, sheet: pick.sheet, rows: pick.rows, hr: pick.hr, map: pick.map, why: pick.why, existing: 'update', rename: false, f: '' };
  const off = () => { const ref = (wb.Sheets[st.sheet] || {})['!ref']; return ref ? XLSX.utils.decode_range(ref).s : { r: 0, c: 0 }; };
  const no = (i) => String(i + 1 + off().r); // the row number Excel shows
  const sig = () => 'products|' + st.sheet + '|' + (st.rows[st.hr] || []).map(colNorm).join('|');
  const recall = () => { st.same = false; try { const r = JSON.parse(localStorage.getItem(COLMAP_KEY) || '{}')[sig()]; if (r && r.map) { st.map = r.map; st.why = {}; st.same = true; } } catch (e) { /* not remembered */ } };
  recall();
  const sh = openSheet({ title: tr('Upload products'), wide: true, body: '<div id="piBody"></div>', foot: '<button class="btn grow" id="piBack"></button><button class="btn pri grow" id="piGo"></button>' });
  sh._sticky = true; sh.classList.add('pi');
  const map = () => Object.fromEntries(Object.entries(st.map).filter(([k]) => COLS.some((c) => c[0] === k)));
  const read = () => PI.read(st.rows, st.hr, map());
  const makePlan = () => { const used = new Set(K.raw.lots.map((l) => l.productId)); return PI.plan(read().items, K.raw.products, { existing: st.existing, rename: st.rename, cost: seeCost(), rate: prodUsdRate(), units: KC.unitsOf(S()).map((u) => u.name), cats: stockCats(), used: (id) => used.has(id), en: untr, tr }); };
  const step1 = () => {
    const head = st.rows[st.hr] || []; const W = st.rows.reduce((a, r) => Math.max(a, (r || []).length), 0); const rd = read(); const n = rd.items.length;
    const colName = (c) => colLetter(c + off().c) + ' · ' + (cellTxt(head[c]).replace(/\s*\n\s*/g, ' / ') || '(' + tr('no name') + ')');
    const cols = Array.from({ length: W }, (_, c) => c).filter((c) => cellTxt(head[c]) || st.rows.some((r, i) => i > st.hr && cellTxt((r || [])[c])));
    const ex = (k) => { const c = st.map[k]; const out = []; if (c === undefined) return ''; for (let i = st.hr + 1; i < st.rows.length && out.length < 3; i++) { const v = cellTxt((st.rows[i] || [])[c]); if (v && !out.includes(v)) out.push(v); } return out.length ? out.map((v) => '<span class="cm-ex" translate="no">' + esc(v.slice(0, 42)) + '</span>').join('') : '<span class="faint">' + tr('empty') + '</span>'; };
    const row = ([k]) => '<tr' + (k === 'name' && st.map.name === undefined ? ' class="cm-miss"' : '') + '><td><b translate="no">' + esc(piLabel(k)) + '</b>' + (k === 'name' ? ' <span class="cm-req">*</span>' : '') + (k === 'costBase' || k === 'packOf' ? '<span class="sub">' + tr(k === 'packOf' ? 'a pack gets its size in its name when the single has the same name' : 'used when there is no cost in USD') + '</span>' : '') + (st.why[k] ? '<span class="sub">' + esc(tr(st.why[k])) + '</span>' : '') + '</td>' +
      '<td><select class="inp" data-pi="' + k + '" aria-label="' + esc(piLabel(k)) + '"><option value="">' + tr('— not in my file —') + '</option>' + cols.map((c) => '<option translate="no" value="' + c + '"' + (st.map[k] === c ? ' selected' : '') + '>' + esc(colName(c)) + '</option>').join('') + '</select></td><td class="cm-exs">' + ex(k) + '</td></tr>';
    const inFile = COLS.filter((c) => st.map[c[0]] !== undefined || c[0] === 'name'), others = COLS.filter((c) => !inFile.includes(c));
    const left = cols.filter((c) => !Object.values(map()).includes(c) && cellTxt(head[c]));
    $('#piBody', sh).innerHTML = '<p class="small mb"><b translate="no">' + esc(fileName) + '</b> · ' + tr('Check which column holds each detail. Nothing in your file is changed.') + '</p>' +
      '<div class="grid2 mb">' + (wb.SheetNames.length > 1 ? field(tr('Tab'), sel('piTab', wb.SheetNames, st.sheet, 'translate="no"')) : '<div></div>') +
        field(tr('Column names are on row'), sel('piHr', Array.from({ length: Math.min(25, st.rows.length) }, (_, i) => [String(i), no(i) + ' · ' + (st.rows[i] || []).map(cellTxt).filter(Boolean).slice(0, 3).join(', ').replace(/\s*\n\s*/g, ' / ').slice(0, 60)]), String(st.hr), 'translate="no"')) + '</div>' +
      (st.same ? '<div class="alert info mb">' + ic('check', 'sm') + '<div>' + tr('Same layout as a file you used before — matched the same way.') + '</div></div>' : '') +
      (n > PI.MAX_ROWS ? '<div class="alert bad mb">' + tr('This file is too long: at most') + ' ' + fmt(PI.MAX_ROWS) + ' ' + tr('products at a time. Split it in two.') + '</div>' : n ? '<div class="alert ok mb cm-sum">' + ic('check', 'sm') + '<div><b>' + fmt(n) + '</b> <span>' + tr(n === 1 ? 'product found' : 'products found') + '</span>' + (rd.blank ? '<span class="sub">' + fmt(rd.blank) + ' ' + tr('other rows left out (totals, notes, no name)') + '</span>' : '') + '</div></div>'
        : '<div class="alert bad mb">' + tr('No products found yet: choose the column with the product names.') + '</div>') +
      '<div class="card tw"><table class="t nonum cm-t"><thead><tr><th>' + tr('Detail') + '</th><th>' + tr('Column in your file') + '</th><th>' + tr('First values') + '</th></tr></thead><tbody>' + inFile.map(row).join('') + '</tbody></table></div>' +
      (others.length ? '<details class="cm-more mt"' + (st.more ? ' open' : '') + '><summary>' + tr('Other details, not found in your file') + ' (' + others.length + ')</summary><div class="card tw mt"><table class="t nonum cm-t"><tbody>' + others.map(row).join('') + '</tbody></table></div></details>' : '') +
      (left.length ? '<p class="tiny muted mt">' + tr('Not used from your file') + ': <span translate="no">' + esc(left.map((c) => cellTxt(head[c]).replace(/\s*\n\s*/g, ' / ')).join(' · ').slice(0, 400)) + '</span></p>' : '');
    const d = $('.cm-more', sh); if (d) d.addEventListener('toggle', () => { st.more = d.open; });
    $('#piBack', sh).textContent = tr('Cancel'); $('#piGo', sh).textContent = tr('Next: check the products'); $('#piGo', sh).disabled = !n || n > PI.MAX_ROWS;
  };
  const step2 = () => {
    const pl = (st.plan = makePlan()); const N = pl.n; const todo = N.new + N.change;
    const GR = [['new', 'New products', N.new], ['change', 'To update', N.change], ['same', 'No change', N.same + N.skip], ['bad', 'Left out', N.bad]];
    if (!GR.some((g) => g[0] === st.f && g[2])) st.f = (GR.find((g) => g[2]) || GR[0])[0];
    const list = pl.rows.filter((R) => (st.f === 'same' ? ['same', 'skip'].includes(R.status) : R.status === st.f));
    const val = (R, k) => (R.status === 'bad' ? R.item : R.next || R.product)[k]; const V = (k, v) => (v === undefined || v === null || v === '' ? '—' : k === 'archived' ? tr(v ? 'Yes' : 'No') : k === 'costUsd' ? money(v, 'USD') : typeof v === 'number' ? fmtQ(v) : String(v));
    const what = (R) => (R.status === 'bad' || R.status === 'skip' ? '<li class="' + (R.status === 'bad' ? 'pi-bad' : 'muted') + '">' + esc(piSay(R.why, no)) + '</li>' : '') + R.changes.map((c) => '<li><span class="muted">' + esc(tr(PI.LABEL[c.k] || c.k)) + '</span> ' + esc(V(c.k, c.from)) + ' → <b>' + esc(V(c.k, c.to)) + '</b></li>').join('') + (R.status === 'bad' ? [] : R.notes).map((m) => '<li class="pi-note">' + esc(piSay(m, no)) + '</li>').join('');
    const cats = Object.keys(pl.newCats).filter((c) => !stockCats()[c]);
    const price = (k, label) => ({ k, label, core: true, num: true, v: (R) => num(val(R, k)) || '' });
    $('#piBody', sh).innerHTML = '<div class="chips mb">' + GR.map(([k, l, n]) => '<button type="button" class="chip' + (st.f === k ? ' on' : '') + '" data-pif="' + k + '"' + (n ? '' : ' disabled') + '>' + tr(l) + ' <span class="chip-n">' + fmt(n) + '</span></button>').join('') + '</div>' +
      (pl.have ? '<div class="card pad mb col"><div class="row wrap between gap6"><b>' + tr('Products you already have') + '</b><div class="seg">' + [['update', 'Update them'], ['skip', 'Leave them as they are']].map(([k, l]) => '<button type="button" class="' + (st.existing === k ? 'on' : '') + '" data-pie="' + k + '">' + tr(l) + '</button>').join('') + '</div></div>' +
        '<div class="hint">' + tr('Found by their Product ID, else by their name. An empty cell in your file never erases anything.') + '</div>' +
        (pl.renames ? '<label class="toggle"><input type="checkbox" id="piRen"' + (st.rename ? ' checked' : '') + '><span>' + tr('Same Product ID but another name: give them the name in the file') + ' (' + fmt(pl.renames) + ')</span></label>' : '') + '</div>' : '') +
      (cats.length ? '<div class="alert info mb">' + ic('info', 'sm') + '<div>' + tr(can('settings') ? 'New categories, added to your list' : 'New categories') + ': <b translate="no">' + esc(cats.slice(0, 12).join(' · ')) + '</b>' + (cats.length > 12 ? ' +' + (cats.length - 12) : '') + '</div></div>' : '') +
      (N.bad ? '<div class="alert warn mb">' + ic('info', 'sm') + '<div><b>' + fmt(N.bad) + '</b> <span>' + tr(N.bad === 1 ? 'row is left out: see why under Left out. Fix it in your file and upload it again; the others can be saved now.' : 'rows are left out: see why under Left out. Fix them in your file and upload it again; the others can be saved now.') + '</span></div></div>' : '') +
      '<div class="card">' + dataTable({ id: 'piPrev', bar: false, limit: 200, rows: list, noun: 'product', empty: tr('Nothing here'), cols: [
        { k: 'row', label: 'Row', core: true, num: true, v: (R) => Number(no(R.row)) },
        { k: 'code', label: 'Product ID', core: true, v: (R) => val(R, 'code') || '', html: (R) => (val(R, 'code') ? '<span class="pid-t">' + esc(val(R, 'code')) + '</span>' : dtNil) },
        { k: 'name', label: 'Product name', core: true, wrap: true, cls: 'si-item', v: (R) => R.item.name || val(R, 'name') || '', html: (R) => '<b translate="no">' + esc(R.item.name || val(R, 'name') || '') + '</b>' },
        { k: 'what', label: 'What happens', core: true, cls: 'pi-what', v: () => '', html: (R) => (what(R) ? '<ul class="pi-ul">' + what(R) + '</ul>' : '') || (R.status === 'new' ? '<span class="muted">' + tr('Added') + '</span>' : '<span class="muted">' + tr('Already the same') + '</span>') },
        { k: 'cat', label: 'Category', core: true, v: (R) => [val(R, 'category'), val(R, 'subcategory')].filter(Boolean).join(' › ') },
        ...(seeCost() ? [price('priceMin', 'Lowest price'), price('priceMax', 'Selling price'), price('priceHigh', 'Highest price')] : []),
      ] }) + '</div>' + (list.length > 200 ? '<p class="tiny muted mt">' + tr('The first 200 are shown. All of them are saved.') + '</p>' : '');
    $('#piBack', sh).textContent = tr('Back'); const go = $('#piGo', sh); go.disabled = !todo;
    go.textContent = !todo ? tr('Nothing to save') : [N.new ? tr('Add') + ' ' + fmt(N.new) : '', N.change ? tr('Update') + ' ' + fmt(N.change) : ''].filter(Boolean).join(' · ');
  };
  const draw = () => { if (st.step === 1) step1(); else step2(); };
  sh.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'piTab') { st.sheet = t.value; st.rows = piRows(wb, st.sheet); st.hr = Math.max(0, PI.headerRow(st.rows, untr).hr); Object.assign(st, PI.autoMap(st.rows, st.hr, untr, base)); recall(); }
    else if (t.name === 'piHr') { st.hr = +t.value; Object.assign(st, PI.autoMap(st.rows, st.hr, untr, base)); recall(); }
    else if (t.dataset.pi) { const k = t.dataset.pi; if (t.value === '') delete st.map[k]; else st.map[k] = +t.value; delete st.why[k]; st.same = false; }
    else if (t.id === 'piRen') st.rename = t.checked; else return;
    draw();
  });
  sh.addEventListener('click', (e) => { const b = e.target.closest('[data-pif],[data-pie]'); if (!b || st.busy) return; if (b.dataset.pif) st.f = b.dataset.pif; else { st.existing = b.dataset.pie; st.f = ''; } draw(); });
  $('#piBack', sh).onclick = () => { if (st.busy) return; if (st.step === 1) return closeSheet(); st.step = 1; draw(); $('.sb', sh).scrollTop = 0; };
  $('#piGo', sh).onclick = async () => {
    if (st.busy) return;
    if (st.step === 1) {
      try { const m = JSON.parse(localStorage.getItem(COLMAP_KEY) || '{}'); m[sig()] = { map: st.map }; const ks = Object.keys(m); if (ks.length > 30) delete m[ks[0]]; localStorage.setItem(COLMAP_KEY, JSON.stringify(m)); } catch (e) { /* private mode: not remembered */ }
      st.step = 2; st.f = ''; draw(); $('.sb', sh).scrollTop = 0; return;
    }
    const pl = makePlan(); const todo = pl.rows.filter((R) => R.status === 'new' || R.status === 'change'); if (!todo.length) return draw(); // worked out again: another phone may have changed the list
    const go = $('#piGo', sh); st.busy = true; sh.classList.add('pi-busy'); $('#piBack', sh).disabled = go.disabled = true;
    const lines = todo.map((R) => ({ category: R.next.category, subcategory: R.next.subcategory })); puAddCats(lines); todo.forEach((R, i) => { R.next.category = lines[i].category; R.next.subcategory = lines[i].subcategory; }); // the file's new categories join the list
    const t0 = Date.now(); let started = 0, done = 0, row = 0, stop = false; const n = { new: 0, change: 0 };
    K._bulk = (K._bulk || 0) + 1;
    try {
      await runPool(todo.map((R) => async () => {
        const wait = started++ > 300 ? t0 + (started - 300) * 70 - Date.now() : 0; if (wait > 0) await new Promise((r) => setTimeout(r, wait)); // a long list: never faster than the server allows
        if (stop) return;
        const o = R.status === 'new' ? Object.assign({ id: uid('pr_') }, R.next) : withPriceLog(R.product, R.next, 'Excel upload');
        const ok = await save('products', o); if (ok) { n[R.status]++; row = 0; } else if (++row >= 3) stop = true; // three refused in a row: something is wrong, stop there
        done++; go.textContent = tr('Saving') + ' ' + fmt(done) + ' / ' + fmt(todo.length);
      }));
    } finally { K._bulk--; if (!K._bulk) recompute(); st.busy = false; sh.classList.remove('pi-busy'); $('#piBack', sh).disabled = false; }
    scheduleRender();
    if (n.new + n.change < todo.length) { if (K.store && K.store._refresh) await K.store._refresh('products'); draw(); return toast(fmt(n.new + n.change) + ' / ' + fmt(todo.length) + ' ' + tr('saved. The others are still listed: press the button to try them again.'), true); }
    closeSheet(); toast([n.new ? fmt(n.new) + ' ' + tr(n.new === 1 ? 'product added' : 'products added') : '', n.change ? fmt(n.change) + ' ' + tr(n.change === 1 ? 'product updated' : 'products updated') : ''].filter(Boolean).join(' · '));
  };
  draw();
}
/** a product any record points to cannot be deleted (archive it instead) */
const prodUsed = (id) => K.raw.lots.some((l) => l.productId === id) || K.raw.sales.some((s) => (s.lines || []).some((l) => l.productId === id)) || (K.raw.menu || []).some((m) => (m.uses || []).some((u) => u.productId === id)) || (K.raw.promos || []).some((x) => JSON.stringify(x).includes('"' + id + '"'));
