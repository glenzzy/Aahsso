/* Aahsso — Point of sale, sales list, receipts, payments, returns */

/* ---------- POS ---------- */
function editingExtra() {
  const ex = {}; const s = K.cart.editingId && byId('sales', K.cart.editingId);
  if (s && s.status !== 'cancelled' && (s.locationId || 'main') === K.loc) (s.lines || []).forEach((ln) => { (ln.alloc || []).forEach((a) => (ex[a.lotId] = (ex[a.lotId] || 0) + num(a.qty))); (ln.returns || []).forEach((r) => r.restock && (r.alloc || []).forEach((a) => (ex[a.lotId] = (ex[a.lotId] || 0) - num(a.qty)))); });
  return ex;
}
/** units of an item held by online orders not paid yet — except the order this cart comes from */
const heldOthers = (pid) => { const px = K.C.prodX[pid]; if (!px || !px.held) return 0; return px.heldBy.filter((h) => h.orderId !== K.cart.orderId).reduce((a, h) => a + num(h.qty), 0); };
function availFor(pid, cust) {
  const px = K.C.prodX[pid]; if (!px) return 0;
  if (cust === undefined) cust = K.cart.customerId;
  const ex = editingExtra(); let n = 0;
  let mine = 0, all = 0; // units of client lots for this customer; every free unit, all branches
  px.lotIds.forEach((id) => { const l = K.C.lotById[id]; if (!l) return; const e = (!l.reservedFor || l.reservedFor === cust) ? num(ex[id]) : 0; const c = Math.max(0, KC.lotCap(K.C, l, cust, K.loc)) + e; n += c; if (l.reservedFor) mine += c; else all += Math.max(0, KC.lotCap(K.C, l, cust, null)) + e; });
  const held = heldOthers(pid); // online orders not paid yet hold their items: not for this sale
  return held ? Math.min(n, mine + Math.max(0, all - held)) : n;
}
const heldForCart = (pid) => { const c = K.cart.customerId; const px = K.C.prodX[pid]; return !!(c && px && px.lotIds.some((id) => { const l = K.C.lotById[id]; return l && l.reservedFor === c && K.C.lotX[id].clientAvail > 0; })); };
function creditInfo(cu, extraDue) {
  if (!cu) return null; const lim = KC.creditLimitOf(S(), cu); const owed = KC.customerBalance(K.raw, K.C, cu.id);
  return { lim, owed, avail: lim === null ? null : lim - owed - (extraDue || 0) };
}
/** units of an item in the cart: its own line plus what the packs in the cart take */
const cartQty = (pid) => K.cart.lines.reduce((a, l) => a + (l.bundleId ? num(l.qty) * ((cartPack(l) || { items: [] }).items.find((it) => it.productId === pid) || { qty: 0 }).qty : l.productId === pid ? num(l.qty) : 0), 0);
/** the item's own line in the cart (packs not counted): what its −/+ shows */
const ownQty = (pid) => K.cart.lines.filter((l) => l.productId === pid).reduce((a, l) => a + num(l.qty), 0);
const cartPack = (l) => l && l.bundleId ? byId('packs', l.bundleId) : null;
/** how many of this pack the cart can hold: the line itself not counted */
const packRoom = (pk, l) => KC.packAvail(pk, (pid) => availFor(pid) - cartQty(pid) + (l ? num(l.qty) * ((pk.items.find((it) => it.productId === pid) || { qty: 0 }).qty) : 0));
/** the room for an item line, other lines (and packs) counted */
const lineRoom = (l) => availFor(l.productId) - cartQty(l.productId) + num(l.qty);
const cartCust = () => K.cart.customerId && byId('customers', K.cart.customerId);
function reprice(l) { if (l.bundleId) { const pk = cartPack(l); if (pk && !l.manual) l.unitPrice = KC.packPrices(pk, K.C, K.raw.products).normal; return; } if (l.pack && l.pack.price) { l.unitPrice = l.pack.price / l.pack.size; return; } if (l.manual) return; const base = KC.autoPrice(K.C, l.productId, l.qty, cartCust()); l.unitPrice = l.pack && l.pack.uom ? KC.uomAutoPrice(base, l.pack.size, S()) / l.pack.size : base; } // by the cup: the kg price × the cup's size, rounded
const lineStep = (l) => (l.pack && num(l.pack.size) > 0 ? num(l.pack.size) : 1); // a carton line moves by whole cartons, a cup line by cups
const r6 = (v) => Math.round(num(v) * 1e6) / 1e6;
/** part units can be typed (2.5 kg, 1.5 cups) when the item is weighed / measured or sold by another unit */
const lineDec = (l) => { if (l.bundleId) return false; const p = byId('products', l.productId); return !!(l.pack && l.pack.uom) || (!l.pack && KC.uomDecimal(uName(p), S())); };
const isWsLine = (l) => { const px = K.C.prodX[l.productId]; return px && num(l.unitPrice) === px.priceWholesale && px.priceWholesale < px.priceMax; };
/** Brocan: cart lines priced outside their range (allowed, flagged on the sale) */
function cartFlagged() {
  if (!(K.info && K.info.edition === 'import')) return [];
  return K.cart.lines.map((l) => { if (l.bundleId) { const pk = cartPack(l); if (!pk) return null; const pp = KC.packPrices(pk, K.C, K.raw.products); const f = KC.packFlag(pp, l.unitPrice); return f ? { name: pk.name, f, price: num(l.unitPrice), lim: f === 'low' ? pp.low : pp.high } : null; }
    const p = byId('products', l.productId); const f = p ? KC.priceFlag(K.C, p, l.unitPrice, l.qty, cartCust()) : ''; return f ? { name: p.name, f, price: num(l.unitPrice), lim: f === 'low' ? KC.priceFloor(K.C, l.productId, l.qty, cartCust()) : num((K.C.prodX[p.id] || {}).priceHigh || p.priceHigh) } : null; }).filter(Boolean);
}
const cartTotal = () => K.cart.lines.reduce((a, l) => a + num(l.qty) * num(l.unitPrice), 0);
const cartCount = () => K.cart.lines.reduce((a, l) => a + (lineDec(l) ? 1 : num(l.qty)), 0); // a weighed line (1.2 kg, 4 cups) is one item

function posProducts() {
  const q = K.ui.posQ.toLowerCase(), cat = K.ui.posCat;
  return K.raw.products.filter((p) => !p.archived && !KC.kitchenOnly(p) && (availFor(p.id) > 0 || cartQty(p.id) > 0))
    .filter((p) => !cat || p.category === cat)
    .filter((p) => !q || ((p.code || '') + ' ' + p.name + ' ' + (p.subcategory || '') + ' ' + (p.barcode || '') + ' ' + (p.category || '')).toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function gridHTML() {
  const ps = posProducts();
  if (!ps.length) return '<div class="card empty" style="grid-column:1/-1"><div class="big">📦</div>' + (K.raw.products.length ? (allLocs().length > 1 ? 'Nothing in stock at ' + esc(locName(K.loc)) + ' matches. Check another location or make a transfer.' : 'No items in stock match your search.') : 'No stock yet. Add purchases, then mark the container as received.') + (can('purchases') ? '<div class="mt"><a class="btn pri" href="#buy">' + ic('plus') + 'Add purchases</a></div>' : '') + '</div>';
  return ps.map((p) => {
    const px = K.C.prodX[p.id], q = ownQty(p.id), av = availFor(p.id) - cartQty(p.id) + q;
    const src = imgSrc(p.image);
    return '<div class="pt' + (q ? ' incart' : '') + (av - q <= 0 ? ' out' : '') + '" data-a="addCart" data-id="' + p.id + '">' + (q ? '<div class="q" style="z-index:2">' + q + '</div>' : '') +
      (src ? '<div class="pimg"><img src="' + esc(src) + '" alt="" loading="lazy"><button type="button" class="pt-zoom" data-a="photoView" data-id="' + p.id + '" title="See the full photo" aria-label="See the photo of ' + esc(p.name) + '">' + ic('search', 'sm') + '</button></div>' : '<div class="pimg ph">' + esc(initials(p.name)) + '</div>') +
      '<div class="nm">' + esc(p.name) + '</div>' + (KC.sizeLabel(p) ? '<div class="tiny muted">' + esc(KC.sizeLabel(p)) + '</div>' : '') + '<div class="row gap6 wrap">' + (p.condition && p.condition !== 'New' ? '<span class="badge acc">' + esc(p.condition) + '</span>' : '') + (heldForCart(p.id) ? '<span class="badge info">Client order</span>' : '') + (px.nextExpiry && daysUntil(px.nextExpiry) <= (num(S().expiryWarnDays) || 60) ? expiryBadge(px.nextExpiry) : '') + '</div>' +
      '<div class="pr money">' + F(px.priceMax) + '</div><div class="st">' + qtyTxt(av - q, ' in stock') + (!stockCapped() && KC.packText(p, av - q) ? '<span class="pk-t">' + esc(KC.packText(p, av - q)) + '</span>' : '') + '</div></div>';
  }).join('');
}
/** what is said under a cart line: below cost, a price outside the item's range (flagged), wholesale, promo */
function cartLineNote(l) {
  const px = K.C.prodX[l.productId] || {}; const p = byId('products', l.productId) || { name: l.name }; const price = num(l.unitPrice); let warn = '';
  if (seeCost() && px.avgCost && price < px.avgCost) warn = '<div class="tiny" style="color:var(--bad)">Below cost (' + fmt(px.avgCost) + ')</div>';
  else if (K.info && K.info.edition === 'import' && KC.priceFlag(K.C, p, price, l.qty, cartCust())) warn = KC.priceFlag(K.C, p, price, l.qty, cartCust()) === 'low' ? '<div class="tiny" style="color:var(--warn)">Under the lowest price ' + fmt(KC.priceFloor(K.C, l.productId, l.qty, cartCust())) + ' · flagged</div>' : '<div class="tiny" style="color:var(--warn)">Over the highest price ' + fmt(px.priceHigh || p.priceHigh) + ' · flagged</div>';
  else if (price < KC.priceFloor(K.C, l.productId, l.qty, cartCust())) warn = '<div class="tiny" style="color:' + (can('discount') ? 'var(--warn)' : 'var(--bad)') + '">Below minimum ' + fmt(KC.priceFloor(K.C, l.productId, l.qty, cartCust())) + (can('discount') ? '' : ' — not allowed') + '</div>';
  if (isWsLine(l)) warn += '<div class="tiny" style="color:var(--info)">Wholesale price' + (KC.isWholesale(cartCust()) ? '' : ' (bulk ' + px.bulkQty + '+)') + '</div>';
  return warn + (px.promo && price === px.promo.price ? '<div class="tiny promo-t">' + esc(px.promo.name) + ' · usual ' + fmt(px.priceMax) + '</div>' : price !== num(px.priceMax) ? '<div class="tiny faint">Usual price ' + fmt(px.priceMax) + '</div>' : '');
}
function cartHTML(inSheet, noGo) {
  const c = K.cart; const cu = c.customerId && byId('customers', c.customerId);
  const lines = c.lines.map((l, i) => {
    if (l.bundleId) return packCartLine(l, i);
    const px = K.C.prodX[l.productId] || {}; const p = byId('products', l.productId) || { name: l.name };
    const price = num(l.unitPrice);
    const pks = KC.sellUnitsOf(p, S()); const st = lineStep(l);
    const unit = esc(l.pack ? l.pack.name : uName(p));
    const note = '<div data-lw="' + i + '">' + cartLineNote(l) + '</div>';
    return '<div class="cl cl2"><div class="cl-top">' + thumb(p, 32, 8) + '<div class="cl-nm"><div class="b ellipsis">' + esc(p.name) + '</div>' + note + '</div><b class="money cl-lt" data-lt="' + i + '">' + F(num(l.qty) * price) + '</b><button class="icon-btn cl-x" data-a="cartDel" data-i2="' + i + '" aria-label="Remove ' + esc(p.name) + '">' + ic('trash', 'sm') + '</button></div>' +
      (pks.length ? '<div class="seg pk-seg" role="group" aria-label="Sell by"><button type="button" class="' + (l.pack ? '' : 'on') + '" data-a="cartUnit" data-i2="' + i + '" data-v="-1">' + esc(uName(p)) + '</button>' + pks.map((k, j) => '<button type="button" class="' + (l.pack && l.pack.name === k.name && Math.abs(num(l.pack.size) - k.size) < 1e-9 ? 'on' : '') + '" data-a="cartUnit" data-i2="' + i + '" data-v="' + j + '">' + esc(k.name) + (k.uom ? '' : ' ×' + k.size) + '</button>').join('') + '</div>' : '') +
      '<div class="cl-ctl"><div class="stepper"><button data-a="cartStep" data-i2="' + i + '" data-d="-1" aria-label="Less">−</button><input inputmode="' + (lineDec(l) ? 'decimal' : 'numeric') + '" value="' + r6(Math.round(num(l.qty) / st * 1000) / 1000) + '" data-i="cartQty" data-i2="' + i + '" aria-label="Quantity"><button data-a="cartStep" data-i2="' + i + '" data-d="1" aria-label="More">+</button></div>' +
      '<label class="cl-px"><span class="faint">@</span><input class="inp price-in" inputmode="numeric" value="' + Math.round(num(l.unitPrice) * st) + '" data-i="cartPrice" data-i2="' + i + '" aria-label="Price per ' + unit + '"><span class="faint">/' + unit + '</span></label></div></div>';
  }).join('');
  return '<div class="' + (inSheet ? '' : 'card pad') + '">' +
    (inSheet ? '' : '<div class="row between mb"><h2>Cart</h2>' + (c.lines.length ? '<button class="btn sm ghost" data-a="cartClear">Clear</button>' : '') + '</div>') +
    (c.editingId ? '<div class="alert info mb">' + ic('edit', 'sm') + '<div>Editing sale ' + esc((byId('sales', c.editingId) || {}).no || '') + '. <a href="#" data-a="cartClear">Stop editing</a></div></div>' : '') +
    '<div class="cust-pill mb" data-a="pickCustomer">' + (cu ? '<div class="av">' + esc(initials(cu.name)) + '</div><div class="grow"><div class="b">' + esc(cu.name) + '</div><div class="tiny muted">' + esc(cu.phone || cu.whatsapp || '') + creditTag(cu) + '</div></div>' : '<div class="av">' + ic('users', 'sm') + '</div><div class="grow b">Select or add customer</div>') + ic('chev', 'sm') + '</div>' +
    (c.lines.length ? lines : '<div class="empty small">Tap items to add them here.</div>') +
    (c.lines.length && !noGo ? '<hr class="sep"><div class="row between"><span class="muted">' + cartCount() + ' item(s)</span><span class="b money" style="font-size:17.5px" data-ct>' + F(cartTotal()) + '</span></div><button class="btn pri lg block mt" data-a="checkout">Continue to payment ' + ic('chev') + '</button>' : '') + '</div>';
}
/* ---------- packs in the cart (Brocan): one line, n packs at the pack price ---------- */
const packOf = (l) => (l.items || []).map((it) => fmtQ(num(it.qty) / (num(l.qty) || 1)) + ' ' + it.name).join(' + ');
const packItemsLine = (pk) => (pk.items || []).map((it) => fmtQ(it.qty) + ' ' + ((byId('products', it.productId) || {}).name || '?')).join(' + ');
function packCartLine(l, i) {
  const pk = cartPack(l) || { name: l.name, items: [] }; const price = num(l.unitPrice);
  const note = '<div data-lw="' + i + '">' + packNote(l) + '</div>';
  return '<div class="cl cl2"><div class="cl-top"><span class="pk-ic">' + ic('tag', 'sm') + '</span><div class="cl-nm"><div class="b ellipsis">' + esc(pk.name) + '</div>' + note + '</div><b class="money cl-lt" data-lt="' + i + '">' + F(num(l.qty) * price) + '</b><button class="icon-btn cl-x" data-a="cartDel" data-i2="' + i + '" aria-label="Remove ' + esc(pk.name) + '">' + ic('trash', 'sm') + '</button></div>' +
    '<div class="cl-ctl"><div class="stepper"><button data-a="cartStep" data-i2="' + i + '" data-d="-1" aria-label="Less">−</button><input inputmode="numeric" value="' + fmtQ(l.qty) + '" data-i="cartQty" data-i2="' + i + '" aria-label="Quantity"><button data-a="cartStep" data-i2="' + i + '" data-d="1" aria-label="More">+</button></div>' +
    '<label class="cl-px"><span class="faint">@</span><input class="inp price-in" inputmode="numeric" value="' + Math.round(price) + '" data-i="cartPrice" data-i2="' + i + '" aria-label="Price per pack"><span class="faint">/' + tr('pack') + '</span></label></div></div>';
}
/** under a pack line: its items, and a price outside the pack's range (flagged) */
function packNote(l) {
  const pk = cartPack(l) || { name: l.name, items: [] }; const pp = KC.packPrices(pk, K.C, K.raw.products); const price = num(l.unitPrice); const f = KC.packFlag(pp, price);
  return '<div class="tiny cl-pk">' + esc(packItemsLine(pk)) + '</div>' + (f ? '<div class="tiny" style="color:var(--warn)">' + (f === 'low' ? 'Under the lowest price ' + fmt(pp.low) : 'Over the highest price ' + fmt(pp.high)) + ' · flagged</div>' : price !== pp.normal ? '<div class="tiny faint">Pack price ' + fmt(pp.normal) + '</div>' : '');
}
/** packs that match the search and can be made here (or are in the cart) */
function posPacks() {
  if (!(K.info && K.info.edition === 'import')) return [];
  const q = (K.ui.posQ || '').toLowerCase();
  return (K.raw.packs || []).filter((pk) => !pk.archived && (pk.items || []).length && (!q || (pk.name + ' ' + packItemsLine(pk)).toLowerCase().includes(q)))
    .map((pk) => ({ pk, inCart: K.cart.lines.filter((l) => l.bundleId === pk.id).reduce((a, l) => a + num(l.qty), 0), room: packRoom(pk) }))
    .filter((x) => x.room > 0 || x.inCart > 0).sort((a, b) => a.pk.name.localeCompare(b.pk.name));
}
function addPack(id) {
  const pk = byId('packs', id); if (!pk) return;
  const l = K.cart.lines.find((x) => x.bundleId === id);
  if (packRoom(pk) < 1) return toast('Not enough stock to make ' + pk.name, true);
  if (l) l.qty = num(l.qty) + 1; else { const nl = { bundleId: id, name: pk.name, qty: 1, unitPrice: 0 }; reprice(nl); K.cart.lines.push(nl); }
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { }
  refreshPOS();
}
A.addPack = (el) => { if (el.getAttribute('aria-disabled') === 'true') return toast('Not enough stock', true); addPack(el.dataset.id); };
A.nsPackStep = (el) => { const i = K.cart.lines.findIndex((l) => l.bundleId === el.dataset.id); if (i >= 0) A.cartStep({ dataset: { i2: i, d: el.dataset.d } }); };
function nsPacksHTML() {
  return posPacks().map(({ pk, inCart, room }) => { const pp = KC.packPrices(pk, K.C, K.raw.products);
    return '<div class="ns-it' + (inCart ? ' in' : '') + (room <= 0 ? ' out' : '') + '"><button type="button" class="ns-main" data-a="addPack" data-id="' + esc(pk.id) + '"' + (room <= 0 ? ' aria-disabled="true"' : '') + '><span class="pk-ic lg">' + ic('tag', 'sm') + '</span>' +
      '<span class="ns-tx"><span class="ns-n">' + esc(pk.name) + ' <span class="badge info">' + tr('Pack') + '</span></span><span class="ns-s">' + esc(packItemsLine(pk)) + ' · ' + fmtQ(room) + ' ' + tr('can be made') + '</span></span><span class="ns-p money">' + (pp.saving > 0 ? '<s class="faint">' + fmt(pp.separate) + '</s> ' : '') + fmt(pp.normal) + '</span>' +
      (inCart ? '</button><span class="ns-stp"><button type="button" data-a="nsPackStep" data-id="' + esc(pk.id) + '" data-d="-1" aria-label="One less">−</button><b>' + fmtQ(inCart) + '</b><button type="button" data-a="nsPackStep" data-id="' + esc(pk.id) + '" data-d="1" aria-label="One more">+</button></span></div>' : '<span class="ns-add">' + ic('plus', 'sm') + '</span></button></div>'); }).join('');
}
/* ---------- New sale: a modal (search & tap items, cart, then payment) ---------- */
function nsListHTML() {
  const all = posProducts(); const ps = all.slice(0, 80); const pks = nsPacksHTML();
  if (!ps.length && !pks) return '<div class="empty small">' + (K.raw.products.length ? (K.ui.posQ ? 'Nothing in stock matches “' + esc(K.ui.posQ) + '”.' : 'Nothing in stock' + (allLocs().length > 1 ? ' at ' + esc(locName(K.loc)) : '') + '.') : 'No stock yet. Record a purchase in Buy, then receive it.') + '</div>';
  return pks + ps.map((p) => {
    const px = K.C.prodX[p.id], q = ownQty(p.id), av = availFor(p.id) - cartQty(p.id) + q; // av: what is free for this line (packs in the cart take their part)
    const sub = [p.condition && p.condition !== 'New' ? p.condition : '', heldForCart(p.id) ? 'client order' : '', qtyTxt(av - q, ' in stock')].filter(Boolean).join(' · ');
    return '<div class="ns-it' + (q ? ' in' : '') + (av - q <= 0 ? ' out' : '') + '"><button type="button" class="ns-main" data-a="addCart" data-id="' + p.id + '"' + (av - q <= 0 ? ' aria-disabled="true"' : '') + '>' + thumb(p, 34, 8) +
      '<span class="ns-tx"><span class="ns-n">' + esc(p.name) + (px.promo ? ' <span class="badge promo">' + esc(px.promo.type === 'pct' ? '−' + px.promo.value + '%' : 'Promo') + '</span>' : '') + '</span><span class="ns-s">' + esc(sub) + '</span></span><span class="ns-p money">' + (px.promo ? '<s class="faint">' + fmt(px.priceMax) + '</s> <span class="promo-p">' + fmt(px.promo.price) + '</span>' : fmt(px.priceMax)) + '</span>' +
      (q ? '</button><span class="ns-stp"><button type="button" data-a="nsStep" data-id="' + p.id + '" data-d="-1" aria-label="One less">−</button><b>' + fmtQ(q) + '</b><button type="button" data-a="nsStep" data-id="' + p.id + '" data-d="1" aria-label="One more">+</button></span></div>' : '<span class="ns-add">' + ic('plus', 'sm') + '</span></button></div>');
  }).join('') + (all.length > ps.length ? '<div class="hint pad-x mt">Search to see the other ' + (all.length - ps.length) + ' items.</div>' : '');
}
const posSheet = () => K.sheets.find((s) => s._pos);
function nsFoot(sh) {
  const n = cartCount(); const go = $('#nsGo', sh);
  $('#nsCount', sh).textContent = n ? n + ' item' + (n === 1 ? '' : 's') : 'No items yet';
  const tn = $('#nsTabN', sh); if (tn) { tn.textContent = n ? fmtQ(n) : ''; tn.classList.toggle('hide', !n); }
  $('#nsTotal', sh).textContent = F(cartTotal()); if (go) go.disabled = !n;
}
function refreshPOS() {
  const sh = posSheet();
  if (sh) { $('#nsList', sh).innerHTML = nsListHTML(); $('#nsCart', sh).innerHTML = cartHTML(true, true); nsFoot(sh); }
  const c = K.sheets.find((s) => s._cart); if (c) setSheetBody(c, cartHTML(true));
  saveCart();
  if (K.route === 'pos' && typeof posRefresh === 'function') posRefresh(); // the POS screen (v-pos.js)
}
A.newSale = () => {
  if (!can('sell')) return toast('You cannot record sales', true);
  if (posSheet()) return;
  K.ui.posQ = '';
  const sh = openSheet({
    title: K.cart.editingId ? 'Edit sale ' + ((byId('sales', K.cart.editingId) || {}).no || '') : 'New sale', wide: true,
    body: '<div class="seg ns-tabs" role="tablist"><button type="button" class="on" data-a="nsTab" data-v="items">' + ic('search', 'sm') + 'Items</button><button type="button" data-a="nsTab" data-v="cart">' + ic('cart', 'sm') + 'Cart<span class="ns-tn hide" id="nsTabN"></span></button></div>' +
      '<div class="ns"><div class="ns-pick"><div class="search">' + ic('search') + '<input class="inp" id="nsQ" placeholder="Search an item or scan its barcode" autocomplete="off" aria-label="Search items"></div><div class="ns-list" id="nsList"></div></div>' +
      '<div class="ns-cart"><div class="ns-ch">Cart' + (K.cart.lines.length ? '' : '') + '</div><div id="nsCart"></div></div></div>',
    foot: '<div class="ns-sum" data-a="nsTab" data-v="cart"><span class="hint" id="nsCount"></span><b class="money" id="nsTotal" data-ct></b></div><button class="btn pri lg" id="nsGo" data-a="checkout">Continue to payment</button>',
  });
  sh._pos = true; sh.classList.add('ns-sheet');
  refreshPOS();
  const q = $('#nsQ', sh);
  q.addEventListener('input', () => { K.ui.posQ = q.value; $('#nsList', sh).innerHTML = nsListHTML(); });
  q.addEventListener('keydown', (e) => { // Enter: exact barcode, or the only match
    if (e.key !== 'Enter') return; e.preventDefault(); const v = q.value.trim(); if (!v) return;
    const p = K.raw.products.find((x) => x.barcode && x.barcode === v) || (posProducts().length === 1 ? posProducts()[0] : null);
    if (p) { addToCart(p.id); q.value = ''; K.ui.posQ = ''; refreshPOS(); q.focus(); } else toast('No item with that code', true);
  });
  if (matchMedia('(min-width: 900px)').matches) setTimeout(() => q.focus(), 60);
};
function addToCart(pid) {
  const p = byId('products', pid); if (!p) return;
  const l = K.cart.lines.find((x) => x.productId === pid);
  const step = l ? lineStep(l) : 1;
  const room = r6(availFor(pid) - cartQty(pid)); const dec = !l && KC.uomDecimal(uName(p), S()); // weighed items: what is left when less than 1 kg
  if (step > room + 1e-9 && !(dec && room > 0)) { toast(stockCapped() ? 'Not enough in stock' : 'Only ' + fmtQ(availFor(pid)) + ' ' + uName(p) + ' in stock', true); return; }
  if (l) { l.qty = r6(num(l.qty) + step); reprice(l); } else { const nl = { productId: pid, name: p.name, qty: dec ? Math.min(1, room) : 1, unitPrice: 0 }; reprice(nl); K.cart.lines.push(nl); }
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { }
  refreshPOS();
}
A.addCart = (el) => addToCart(el.dataset.id);
/** −/+ on an item already in the cart, right in the item list */
A.nsStep = (el) => { const i = K.cart.lines.map((l) => l.productId).lastIndexOf(el.dataset.id); if (i < 0) return; A.cartStep({ dataset: { i2: i, d: el.dataset.d } }); };
/** phones: Items and Cart are two tabs, each with the whole screen */
A.nsTab = (el) => { const sh = el.closest('.ns-sheet') || posSheet(); if (!sh) return; const cart = el.dataset.v === 'cart'; sh.classList.toggle('ns-v-cart', cart); $$('.ns-tabs button', sh).forEach((b) => b.classList.toggle('on', b.dataset.v === el.dataset.v)); const sc = $(cart ? '.ns-cart' : '.ns-list', sh); if (sc) sc.scrollTop = 0; };
A.cartStep = (el) => { const l = K.cart.lines[+el.dataset.i2]; const n = r6(num(l.qty) + num(el.dataset.d) * lineStep(l)); if (l.bundleId) { const pk = cartPack(l); if (pk && num(el.dataset.d) > 0 && n > packRoom(pk, l)) return toast('Only ' + fmtQ(packRoom(pk, l)) + ' ' + pk.name + ' can be made here', true); } else if (num(el.dataset.d) > 0 && n > lineRoom(l) + 1e-9) return toast(stockCapped() ? 'Not enough in stock' : 'Only ' + fmtQ(lineRoom(l)) + ' in stock', true); if (n <= 1e-9) K.cart.lines.splice(+el.dataset.i2, 1); else { l.qty = n; reprice(l); } refreshPOS(); };
A.cartUnit = (el) => {
  const l = K.cart.lines[+el.dataset.i2]; const p = byId('products', l.productId); const j = +el.dataset.v; const pk = j >= 0 ? KC.sellUnitsOf(p, S())[j] : null;
  if (pk) {
    const n = Math.max(1, Math.round(num(l.qty) / pk.size)); const room = availFor(l.productId) - (cartQty(l.productId) - num(l.qty));
    if (n * pk.size > room + 1e-9) { if (room + 1e-9 < pk.size) return toast('Not a full ' + pk.name + ' in stock (' + fmtQ(room) + ' ' + uName(p) + ' left)', true); }
    l.qty = r6(Math.min(n, Math.floor(room / pk.size + 1e-9)) * pk.size); l.pack = Object.assign({ name: pk.name, size: pk.size, price: pk.price }, pk.uom ? { uom: true } : {}); l.manual = false;
  } else { l.pack = null; l.manual = false; }
  reprice(l); refreshPOS();
};
A.cartDel = (el) => { K.cart.lines.splice(+el.dataset.i2, 1); refreshPOS(); };
A.cartClear = () => { K.cart = { lines: [], customerId: null, editingId: null, discount: 0 }; saveCart(); refreshPOS(); };
function liveCartTotals(el, i) {
  const root = el.closest('.sheet') || document; const l = K.cart.lines[i];
  const lt = $('[data-lt="' + i + '"]', root); if (lt) lt.textContent = F(num(l.qty) * num(l.unitPrice));
  const lw = $('[data-lw="' + i + '"]', root); if (lw) lw.innerHTML = l.bundleId ? packNote(l) : cartLineNote(l); // the warning follows the price as it is typed
  $$('[data-ct]').forEach((x) => (x.textContent = F(cartTotal()))); saveCart();
}
I.cartQty = (el) => { const i = +el.dataset.i2, l = K.cart.lines[i]; const st = lineStep(l); const dec = lineDec(l); const w = dec ? Math.round(Math.max(0, num(el.value)) * 1000) / 1000 : Math.max(0, Math.floor(num(el.value))); let n = r6(w * st); const pk = cartPack(l); const av = pk ? packRoom(pk, l) : lineRoom(l); const nm = pk ? pk.name : l.pack ? l.pack.name : uName(byId('products', l.productId));
  if (n > av + 1e-9) { const mx = dec ? Math.floor(av / st * 1000) / 1000 : Math.floor(av / st + 1e-9); el.value = mx; n = r6(mx * st); toast('Only ' + fmtQ(mx) + ' ' + nm + ' in stock', true); }
  l.qty = n; const before = l.unitPrice; reprice(l); if (before !== l.unitPrice) { const pi = $('[data-i="cartPrice"][data-i2="' + i + '"]', el.closest('.sheet') || document); if (pi) pi.value = Math.round(l.unitPrice * st * 100) / 100; } liveCartTotals(el, i); };
I.cartPrice = (el) => { const i = +el.dataset.i2; const l = K.cart.lines[i]; if (l.pack) l.pack = Object.assign({}, l.pack, { price: null }); K.cart.lines[i].unitPrice = Math.max(0, num(el.value)) / lineStep(l); K.cart.lines[i].manual = true; liveCartTotals(el, i); };
A.openCart = () => { const s = openSheet({ title: 'Cart', body: cartHTML(true), onClose: () => refreshPOS() }); s._cart = true; };

/* ---------- customers picker ---------- */
function pickCustomer(cb) {
  const list = (q) => K.raw.customers.filter((c) => !q || (c.name + ' ' + (c.phone || '') + ' ' + (c.whatsapp || '')).toLowerCase().includes(q.toLowerCase())).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 40)
    .map((c) => '<div class="li" data-a="custPick" data-id="' + c.id + '"><div class="av">' + esc(initials(c.name)) + '</div><div class="grow"><div class="t">' + esc(c.name) + '</div><div class="tiny muted">' + esc([c.phone, c.city].filter(Boolean).join(' · ')) + '</div></div></div>').join('') || '<div class="empty small">No customer found.</div>';
  const el = openSheet({ title: 'Customer', body: '<button class="btn pri block mb" data-a="custNewInline">' + ic('plus') + 'New customer</button><button class="btn block mb" data-a="custWalkin">Walk-in (no name)</button><div class="search mb">' + ic('search') + '<input class="inp" id="cq" placeholder="Search name or phone"></div><div class="card list" id="clist">' + list('') + '</div>' });
  el._cb = cb;
  $('#cq', el).addEventListener('input', (e) => ($('#clist', el).innerHTML = list(e.target.value)));
}
A.pickCustomer = () => pickCustomer((id) => { K.cart.customerId = id; K.cart.lines.forEach(reprice); refreshPOS(); refreshSheets(); const c = cartCust(); if (KC.isWholesale(c)) toast('Wholesale prices applied for ' + c.name); });
A.custPick = (el) => { const s = K.sheets[K.sheets.length - 1]; const cb = s._cb; closeSheet(); cb && cb(el.dataset.id); };
A.custWalkin = () => { const s = K.sheets[K.sheets.length - 1]; const cb = s._cb; closeSheet(); cb && cb(null); };
A.custNewInline = () => { const s = K.sheets[K.sheets.length - 1]; const cb = s._cb; closeSheet(); editCustomer(null, (id) => cb && cb(id)); };
function editCustomer(id, after) {
  const c = id ? byId('customers', id) : {};
  const el = openSheet({
    title: id ? 'Edit customer' : 'New customer',
    body: '<div class="col">' + field('Full name *', inp('name', c.name, 'autocomplete="off"')) +
      '<div class="grid2">' + field('Phone *', inp('phone', c.phone, 'inputmode="tel" placeholder="6XX XXX XXX"')) + field('WhatsApp', inp('whatsapp', c.whatsapp, 'inputmode="tel" placeholder="Same as phone if empty"')) + '</div>' +
      '<div class="grid2">' + field('Email (optional)', inp('email', c.email, 'inputmode="email"')) + field('Town / area', inp('city', c.city)) + '</div>' +
      '<div class="grid2">' + field('Customer type', sel('type', ['Retail', 'Wholesale', 'Reseller'], c.type || 'Retail')) + field('Credit limit (' + baseSym() + ')', inp('creditLimit', c.creditLimit ?? '', 'inputmode="numeric" placeholder="' + (S().defaultCreditLimit !== undefined && S().defaultCreditLimit !== '' && S().defaultCreditLimit !== null ? 'Default ' + fmt(S().defaultCreditLimit) : 'No limit') + '"' + (can('credit') || can('settings') ? '' : ' disabled'))) + '</div>' + field('Notes', '<textarea class="inp" name="notes">' + esc(c.notes || '') + '</textarea>') + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="cSave">Save customer</button>',
  });
  $('#cSave', el).onclick = async () => {
    const v = formVals(el);
    if (!v.name) return toast('Enter the customer name', true);
    const dupe = v.phone && K.raw.customers.find((x) => x.id !== id && phoneWA(x.phone) === phoneWA(v.phone));
    if (dupe && !(await confirmBox('A customer with this phone already exists (' + dupe.name + '). Save anyway?', 'Save anyway'))) return;
    if (!(can('credit') || can('settings'))) delete v.creditLimit; else v.creditLimit = v.creditLimit === '' ? null : num(v.creditLimit);
    const obj = Object.assign({}, c, v, { id: id || uid('c_') });
    if (!obj.whatsapp) obj.whatsapp = obj.phone;
    if (await save('customers', obj)) { closeSheet(); toast('Customer saved'); after && after(obj.id); scheduleRender(); }
  };
}

/* ---------- item condition on each sale line ---------- */
const lineCond = (l) => l.condition || (byId('products', l.productId) || {}).condition || 'New';
const lineWork = (l) => l.working || 'Working';
/** 'Used · Not tested' — only when it is worth saying (anything other than new & working). */
const itemNote = (l) => (lineCond(l) === 'New' && lineWork(l) === 'Working') ? '' : lineCond(l) + ' · ' + lineWork(l);
function cartConditionFields(bare) {
  if (!K.cart.lines.length) return '';
  const opt = (list, v) => list.map((o) => '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>').join('');
  return (bare ? '' : '<h3 class="mt">Items — condition</h3>') + '<div class="' + (bare ? '' : 'card pad ') + 'col" style="gap:8px">' + K.cart.lines.map((l, i) => l.bundleId ? '' :
    '<div><div class="b small ellipsis">' + esc(l.name) + ' <span class="muted">× ' + fmtQ(l.qty) + '</span></div><div class="grid2" style="margin-top:4px">' +
    '<select class="inp" data-lc="' + i + '" data-k="condition" aria-label="Condition of ' + esc(l.name) + '">' + opt(KC.CONDITIONS, lineCond(l)) + '</select>' +
    '<select class="inp" data-lc="' + i + '" data-k="working" aria-label="Is ' + esc(l.name) + ' working?">' + opt(KC.WORKING, lineWork(l)) + '</select></div></div>').join('') + '</div>';
}
document.addEventListener('change', (e) => { const t = e.target; if (!t.dataset || t.dataset.lc === undefined) return; const l = K.cart.lines[+t.dataset.lc]; if (l) { l[t.dataset.k] = t.value; saveCart(); } });

/* ---------- shared payment form (sales AND purchases) ----------
 * Amount and MoMo/OM charges are separate fields/columns. Every payment carries a mode and a transaction ID
 * (required for MoMo / OM). kind 'sale': Cash / MTN MoMo / Orange Money, money goes to one of our numbers.
 * kind 'purchase': purchase modes, money goes to the supplier. */
const payMethodsFor = (kind) => kind === 'purchase' ? KC.PURCHASE_PAY_METHODS : KC.SALE_PAY_METHODS;
function accountOpts(method) {
  const acc = (S().momoAccounts || []).filter((a) => !a.method || a.method === method);
  return [['', method === 'Cash' ? '—' : 'Select receiving number']].concat(acc.map((a) => [a.number, (a.label ? a.label + ' · ' : '') + a.number]));
}
/** Suggested charges only make sense in local currency (the MoMo tariff grid is in F). */
const payFeeSuggest = (method, amount, cur) => (!cur || cur === baseCode()) ? KC.calcMomoFee(method, amount, S()) : 0;
/* ---------- tips & the customer's name / phone: the same small blocks on every payment screen ---------- */
const tipsOn = () => S().tipsOn !== false;
/** quick tip buttons — No tip · Round up · 500 · 1,000 · 2,000 · Other — writing into the field `tip` */
function tipPicker(base, value) {
  if (!tipsOn()) return '';
  const v = Math.max(0, Math.round(num(value))); const up = Math.ceil((base + 1) / 500) * 500 - base; // to the next 500: 1,200 → 1,500
  const opts = [[0, 'No tip']].concat(up > 0 && up < 500 ? [[up, 'Round to ' + fmt(base + up)]] : [], [[500, '+500'], [1000, '+1,000'], [2000, '+2,000']]);
  const other = v > 0 && !opts.some((o) => o[0] === v);
  return '<div class="tip-box" data-tipbase="' + base + '"><div class="tip-h"><span>Tip</span><span class="tiny muted">optional · for the person who served</span></div>' +
    '<div class="tip-ch" role="group" aria-label="Tip">' + opts.map(([x, l]) => '<button type="button" data-tipv="' + x + '" class="' + (!other && v === x ? 'on' : '') + '">' + esc(l) + '</button>').join('') + '<button type="button" data-tipv="other" class="' + (other ? 'on' : '') + '">Other</button>' +
    '<input class="inp tip-in' + (other ? '' : ' hide') + '" name="tip" inputmode="numeric" placeholder="Amount" value="' + (v || '') + '" autocomplete="off" aria-label="Tip amount"></div></div>';
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-tipv]'); if (!b) return;
  const box = b.closest('.tip-box'); const i = $('.tip-in', box); const o = b.dataset.tipv === 'other';
  $$('[data-tipv]', box).forEach((x) => x.classList.toggle('on', x === b)); i.classList.toggle('hide', !o);
  if (o) { i.value = ''; i.focus(); } else i.value = b.dataset.tipv === '0' ? '' : b.dataset.tipv;
  i.dispatchEvent(new Event('input', { bubbles: true }));
});
const tipOf = (root) => Math.max(0, Math.round(num(($('[name=tip]', root) || {}).value)));
/** the customer's name and phone — optional, two fields; a known phone number fills the name */
function custQuick(name, phone) {
  return '<div class="qc"><div class="qc-h">Customer <span class="tiny muted">optional</span></div><div class="qc-r">' + inp('qcName', name || '', 'placeholder="Name" autocomplete="off" aria-label="Customer name"') + inp('qcPhone', phone || '', 'inputmode="tel" placeholder="Phone" autocomplete="off" aria-label="Customer phone"') + '</div><div class="qc-hint tiny muted"></div></div>';
}
const phoneDigits = (x) => String(x || '').replace(/\D/g, '').replace(/^237(?=\d{9}$)/, '');
const custByPhone = (ph) => { const d = phoneDigits(ph); if (d.length < 8) return null; return K.raw.customers.find((c) => [c.phone, c.whatsapp].some((x) => { const y = phoneDigits(x); return y && (y === d || (y.length >= 8 && (y.endsWith(d) || d.endsWith(y)))); })) || null; };
document.addEventListener('input', (e) => {
  if (e.target.name !== 'qcPhone') return; const box = e.target.closest('.qc'); const c = custByPhone(e.target.value); const nm = $('[name=qcName]', box); const h = $('.qc-hint', box);
  if (c) { if (!nm.value || nm.dataset.auto) { nm.value = c.name; nm.dataset.auto = '1'; } h.innerHTML = ic('check', 'sm') + ' ' + esc(c.name) + ' — already a customer'; } else { if (nm.dataset.auto) { nm.value = ''; delete nm.dataset.auto; } h.textContent = ''; }
});
document.addEventListener('input', (e) => { if (e.target.name === 'qcName') delete e.target.dataset.auto; });
/** the customer from the quick fields: a known phone → that customer; a new phone → a new customer (when allowed); a name only → just the name */
async function quickCustomer(v) {
  const name = String(v.qcName || '').trim().slice(0, 80), phone = String(v.qcPhone || '').trim().slice(0, 30);
  if (!name && !phone) return null;
  const known = custByPhone(phone); if (known) return { cu: known };
  if (phoneDigits(phone).length >= 8 && can('customers')) { const c = { id: uid('c_'), name: name || 'Customer ' + phoneDigits(phone).slice(-4), phone, type: 'Retail', createdAt: new Date().toISOString() }; if (await save('customers', c)) return { cu: c }; }
  return { name: name || 'Walk-in customer', phone };
}
/** who the tip is for: the person who served */
const tipStaff = (id) => { id = id || K.me.id || ''; const m = (K.raw.members || []).find((x) => x.id === id) || (K.raw.staff || []).find((x) => x.userId === id || x.id === id); return { tipFor: id, tipForName: (m && (m.name || m.label)) || (id === K.me.id ? K.me.name || '' : '') }; };

/* ---------- Mobile Money at the till: the customer sends to our number, we note their number (MTN / Orange from it) ---------- */
const MOMO_NETS = ['MTN MoMo', 'Orange Money'];
const fmtPhone = (x) => { const d = String(x || '').replace(/\D/g, '').replace(/^237(?=\d{9}$)/, ''); return d.length === 9 ? d.replace(/^(\d{3})(\d{2})(\d{2})(\d{2})$/, '$1 $2 $3 $4') : String(x || ''); };
/** where: 'pos' | 'resto' | 'sales' (picks the receiving numbers set for that part of the app in Settings) */
function momoBox(where, opts = {}) {
  const net = MOMO_NETS.indexOf(opts.net) >= 0 ? opts.net : '';
  return '<div class="mmx" data-where="' + esc(where || '') + '"><input type="hidden" name="momoWhere" value="' + esc(where || '') + '"><input type="hidden" name="momoNet" value="' + esc(net) + '">' +
    '<div class="mmx-to">' + momoToHTML(where, net) + '</div>' +
    // the customer's number is also their phone on the sale: one field, with their name beside it (opts.cust)
    (opts.cust ? '<div class="qc mmx-cu"><div class="mmx-r2"><label class="f">Customer’s name' + inp('qcName', opts.name || '', 'autocomplete="off" placeholder="Optional"') + '</label>' : '') +
    '<label class="f mmx-ph">Customer’s number<input class="inp" name="momoPhone" inputmode="tel" autocomplete="off" placeholder="677 12 34 56" value="' + esc(opts.phone || '') + '" aria-label="Customer’s mobile money number"></label>' +
    (opts.cust ? '</div><input type="hidden" name="qcPhone" value="' + esc(opts.phone || '') + '"><div class="qc-hint tiny muted"></div></div>' : '') +
    '<label class="f">Transaction ID' + inp('payRef', opts.ref || '', 'autocomplete="off" placeholder="From the SMS (optional)"') + '</label></div>';
}
/** "Send to": the business's number(s) for the network, big enough for the customer to read from the screen */
function momoToHTML(where, net) {
  // network known: its numbers; not yet: the best number for each network
  const accs = MOMO_NETS.map((n) => KC.momoAccountsFor(S(), where, n).find((a) => a.method === n)).filter(Boolean); // one per network, side by side
  if (!accs.length) return '<div class="mmx-none">' + ic('alert', 'sm') + '<span>No ' + esc(net || 'mobile money') + ' number to receive money yet. ' + (can('settings') ? '<a href="#settings">Add it in Settings → Mobile money</a>' : 'Ask the owner to add it in Settings') + '.</span></div>';
  // tapping a number picks that network (it is also worked out from the customer's number)
  return '<div class="mmx-h">Send the money to <span>tap the network used</span></div><div class="mmx-accs">' + accs.map((a) => '<button type="button" data-mmnet="' + esc(a.method) + '" class="mmx-acc ' + (a.method === 'Orange Money' ? 'om' : 'mtn') + (net ? (a.method === net ? ' on' : ' off') : '') + '"><span class="mmx-op">' + esc(a.method === 'Orange Money' ? 'Orange' : 'MTN') + (a.label ? ' · ' + esc(a.label) : '') + '</span><b class="mmx-num">' + esc(fmtPhone(a.number)) + '</b></button>').join('') + '</div>';
}
/** the network chosen (or worked out from the number) in a payment form, '' when not known yet */
const momoNetOf = (root) => ($('[name=momoNet]', root) || {}).value || '';
function setMomoNet(box, net) {
  $('[name=momoNet]', box).value = net || '';
  $('.mmx-to', box).innerHTML = momoToHTML(box.dataset.where, net);
  box.dispatchEvent(new CustomEvent('momonet', { bubbles: true, detail: net }));
  const r = box.closest('.sheet'); if (r && $('#payBox', r)) syncPayCharges(r);
}
document.addEventListener('input', (e) => {
  if (e.target.name !== 'momoPhone') return; const box = e.target.closest('.mmx'); if (!box) return;
  const n = KC.momoNetwork(e.target.value); if (n && n !== momoNetOf(box)) setMomoNet(box, n); box.dataset.picked = '';
  // the same number is the customer's phone (shown, can be changed)
  const r = box.closest('.sheet'); const q = r && $('[name=qcPhone]', r);
  if (q && (!q.value || q.dataset.auto)) { q.value = e.target.value; q.dataset.auto = '1'; q.dispatchEvent(new Event('input', { bubbles: true })); }
});
document.addEventListener('input', (e) => { if (e.target.name === 'qcPhone' && e.isTrusted) delete e.target.dataset.auto; });
document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-mmnet]'); if (!b) return; const box = b.closest('.mmx'); setMomoNet(box, b.dataset.mmnet); });
/** check the Mobile Money fields; returns { method, account, phone, ref } or a message */
function readMomo(v) {
  const phone = String(v.momoPhone || '').trim(), ref = String(v.payRef || '').trim();
  const only = MOMO_NETS.filter((n) => KC.momoAccountsFor(S(), v.momoWhere || '', n).some((a) => a.method === n)); // one network set up: it is that one
  const method = MOMO_NETS.indexOf(v.momoNet) >= 0 ? v.momoNet : KC.momoNetwork(phone) || (only.length === 1 ? only[0] : '');
  if (!phone && !ref) return 'Enter the customer’s mobile money number';
  if (phone && String(phone).replace(/\D/g, '').length < 9) return 'The customer’s number looks too short';
  if (!method) return 'Is it MTN or Orange? Tap the number they sent to';
  const acc = KC.momoAccountsFor(S(), v.momoWhere || '', method)[0];
  return { method, account: acc ? acc.number : '', phone, ref };
}

/* ---------- advances (Brocan): money a customer left before choosing what to buy, kept at the branch that received it ---------- */
const advOn = () => !!K.info && K.info.edition === 'import';
/** what a customer still has here (notSale: as if that sale were not paid yet) */
const advHeld = (cid, loc, notSale) => (advOn() && cid ? Math.max(0, KC.advances(K.raw._full || K.raw, { customerId: cid, loc: loc || K.loc || 'main', notSale }).held) : 0);
const PM_LABEL = (m, o) => (m === KC.ADVANCE ? tr('Their advance') + ' (' + fmt(o.adv) + ')' : m);
/** an advance pays a sale only up to what is held; true when fine */
function advEnough(p, cid, loc) {
  if (!p || p.method !== KC.ADVANCE) return true; const h = advHeld(cid, loc);
  if (p.amount > h + 0.5) { toast(tr('This customer has only') + ' ' + F(h) + ' ' + tr('of advance here'), true); return false; } return true;
}
A.custAdvNew = (el) => {
  const d = (el && el.dataset.d) || todayStr(); const st = { cid: (el && el.dataset.id) || '' };
  const sh = openSheet({ title: tr('Advance without an order'), body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="avGo">' + ic('check') + tr('Record the advance') + '</button>' }); sh.classList.add('adv-sheet');
  const draw = () => { const cu = st.cid && byId('customers', st.cid); setSheetBody(sh, '<div class="col"><div class="hint">' + tr('Money a customer leaves before choosing what to buy. It is kept for them at') + ' <b>' + esc(locName(K.loc)) + '</b> ' + tr('until they buy, or you give it back. It is not a sale.') + '</div>' +
    '<button type="button" class="cust-pill" id="avCust"><div class="av">' + (cu ? esc(initials(cu.name)) : ic('users', 'sm')) + '</div><div class="grow"><div class="b">' + (cu ? esc(cu.name) : tr('Choose the customer')) + '</div>' + (cu && advHeld(cu.id) ? '<div class="tiny muted">' + tr('Already holds') + ' ' + F(advHeld(cu.id)) + '</div>' : '') + '</div>' + ic('chev', 'sm') + '</button>' +
    payFields('') + field('Note (optional)', inp('advNote', '')) + (can('capital') ? '<label class="toggle"><input type="checkbox" name="advOpen">' + tr('Held before we started with Aahsso (no money comes in now)') + '</label>' : '') + '</div>');
    $('[name=payDate]', sh).value = d; setFieldLabel($('#payAmount', sh), tr('Amount received') + ' (' + baseSym() + ')'); syncPayCharges(sh);
    $('#avCust', sh).onclick = () => pickCustomer((id) => { const keep = formVals(sh); st.cid = id; draw(); $('#payAmount', sh).value = keep.payAmount || ''; $('[name=payDate]', sh).value = keep.payDate || d; }); };
  draw();
  $('#avGo', sh).onclick = async (e) => {
    const v = formVals(sh); const cu = st.cid && byId('customers', st.cid); if (!cu) return toast(tr('Choose the customer'), true);
    const open = !!v.advOpen; const p = open ? { date: v.payDate || d, method: 'Cash', amount: num(v.payAmount) } : readPayment(Object.assign(v, { payFee: 0 })); if (p === false) return; if (!p || !(p.amount > 0)) return toast('Enter an amount', true);
    if (p.date > todayStr()) return toast(tr('The date cannot be in the future'), true);
    const o = { id: uid('av_'), no: 'AV-' + String((K.raw.deposits || []).length + 1).padStart(4, '0'), customerId: cu.id, customerName: cu.name, date: p.date, amount: p.amount, method: p.method, account: p.account || '', ref: p.ref || '', phone: p.phone || '', note: v.advNote || '', locationId: K.loc || 'main', opening: open, refunds: [], by: K.me.name || '', byId: K.me.id || '' };
    e.target.disabled = true; if (await save('deposits', o)) { closeSheet(); refreshSheets(); scheduleRender(); toast(tr('Advance recorded') + ' · ' + F(o.amount)); } e.target.disabled = false;
  };
};
/** give back (part of) an advance: the money leaves today */
A.custAdvBack = (el) => {
  const dep = byId('deposits', el.dataset.id); if (!dep) return; const back = (dep.refunds || []).reduce((a, r) => a + num(r.amount), 0); const max = Math.min(num(dep.amount) - back, advHeld(dep.customerId, dep.locationId));
  if (!(max > 0)) return toast(tr('This advance was already used or given back'), true);
  const sh = openSheet({ title: tr('Give back') + ' · ' + dep.customerName, body: '<div class="col"><div class="hint">' + tr('Still held:') + ' <b>' + F(max) + '</b></div><div class="grid2">' + field('Amount (' + baseSym() + ')', inp('amount', max, 'inputmode="numeric"')) + field('Date', inp('date', todayStr(), 'type="date" max="' + todayStr() + '"')) + '</div>' + field('How', sel('method', KC.SALE_PAY_METHODS, dep.method)) + '</div>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="abGo">' + tr('Give back') + '</button>' });
  $('#abGo', sh).onclick = async (e) => {
    const v = formVals(sh); const a = Math.round(num(v.amount)); if (!(a > 0)) return toast('Enter an amount', true); if (a > max) return toast(tr('Only') + ' ' + F(max) + ' ' + tr('is still held'), true); if (!v.date || v.date > todayStr() || v.date < dep.date) return toast(tr('Check the date'), true);
    const cur = JSON.parse(JSON.stringify(byId('deposits', dep.id))); cur.refunds = (cur.refunds || []).concat([{ id: uid('ar_'), date: v.date, amount: a, method: v.method, by: K.me.name || '', byId: K.me.id || '', at: new Date().toISOString() }]);
    e.target.disabled = true; if (await save('deposits', cur)) { closeSheet(); refreshSheets(); scheduleRender(); toast(tr('Given back') + ' · ' + F(a)); } e.target.disabled = false;
  };
};
A.custAdvDel = async (el) => {
  const dep = byId('deposits', el.dataset.id); if (!dep) return; if (advHeld(dep.customerId, dep.locationId) < num(dep.amount) - 0.5) return toast(tr('Part of this advance was already used on a sale'), true);
  const why = await askReason(tr('Remove this advance?'), ['Entered by mistake', 'Duplicate', 'Other'], tr('Remove')); if (why === null) return;
  if (await save('deposits', Object.assign({}, dep, { deleted: true, deletedBy: K.me.name || '', deletedAt: new Date().toISOString(), deleteReason: why }))) { refreshSheets(); scheduleRender(); toast(tr('Advance removed')); }
};
/** on a customer's page: what they left, and what was done with it */
function custAdvance(c) {
  if (!advOn()) return ''; const L = (K.raw.deposits || []).filter((d) => d.customerId === c.id && !d.deleted).sort((a, b) => b.date.localeCompare(a.date)); if (!L.length && !can('payments')) return '';
  const places = allLocs().map((l) => [l, advHeld(c.id, l.id)]).filter((x) => x[1] > 0);
  return '<div class="card mb"><div class="pad row between wrap gap6"><div><b>' + tr('Advance held') + '</b><div class="tiny muted">' + (places.length ? places.map(([l, v]) => (allLocs().length > 1 ? esc(l.name) + ': ' : '') + F(v)).join(' · ') : tr('Nothing held for this customer.')) + '</div></div>' + (can('payments') ? '<button class="btn sm" data-a="custAdvNew" data-id="' + c.id + '">' + ic('plus', 'sm') + tr('Record an advance') + '</button>' : '') + '</div>' +
    (L.length ? '<div class="list">' + L.map((d) => { const back = (d.refunds || []).reduce((a, r) => a + num(r.amount), 0); const mine = (d.locationId || 'main') === K.loc || can('allLocations'); return '<div class="li" style="cursor:default"><div class="grow"><div class="t">' + F(d.amount) + '</div><div class="tiny muted">' + esc([fmtDate(d.date), d.no, d.opening ? tr('held before we started') : d.method, allLocs().length > 1 ? locName(d.locationId) : '', d.by].filter(Boolean).join(' · ')) + (back ? '<br>' + tr('Given back') + ' ' + F(back) : '') + (d.note ? '<br>' + esc(d.note) : '') + '</div></div>' + (mine && (can('returns') || can('cancel')) && back < num(d.amount) && advHeld(c.id, d.locationId) > 0 ? '<button class="btn sm" data-a="custAdvBack" data-id="' + d.id + '">' + tr('Give back') + '</button>' : '') + (mine && can('cancel') && !back ? '<button class="icon-btn" data-a="custAdvDel" data-id="' + d.id + '" aria-label="' + esc(tr('Remove')) + '">' + ic('trash', 'sm') + '</button>' : '') + '</div>'; }).join('') + '</div>' : '') + '</div>';
}
function payFields(defAmount, opts = {}) {
  const kind = opts.kind || 'sale', cur = opts.currency || baseCode(), sym = esc(curSym(cur));
  const sale = kind === 'sale';
  const methods = (opts.methods || (sale ? ['Cash', 'Mobile Money'] : payMethodsFor(kind))).concat(sale && opts.adv > 0 ? [KC.ADVANCE] : []);
  const net = sale && KC.isMobileMoney(opts.method) ? opts.method : '';
  const defMethod = net ? 'Mobile Money' : methods.indexOf(opts.method) >= 0 ? opts.method : 'Cash';
  const mm = net || KC.isMobileMoney(defMethod) || defMethod === 'Mobile Money';
  const sug = net || KC.isMobileMoney(defMethod) ? payFeeSuggest(net || defMethod, defAmount, cur) : 0;
  return '<div class="col" id="payBox" data-kind="' + kind + '" data-cur="' + esc(cur) + '"><div class="grid2">' + field((sale ? 'Sale amount' : 'Amount paid') + ' (' + sym + ')', inp('payAmount', defAmount, 'inputmode="decimal" id="payAmount"')) + field('Date', inp('payDate', todayStr(), 'type="date"')) + '</div>' +
    field('Payment mode', '<div class="seg" id="pm" style="flex-wrap:wrap">' + methods.map((m) => '<button type="button" class="' + (m === defMethod ? 'on' : '') + '" data-a="pmPick" data-v="' + esc(m) + '"' + (m === KC.ADVANCE ? ' data-max="' + opts.adv + '"' : '') + '>' + esc(PM_LABEL(m, opts)) + '</button>').join('') + '</div><input type="hidden" name="payMethod" value="' + esc(defMethod) + '">') +
    '<div id="pmCharges" class="' + (mm ? '' : 'hide') + '">' +
      '<div class="grid2">' + field('Withdrawal / MoMo charges (' + sym + ')', inp('payFee', sug || '', 'inputmode="decimal" id="payFee" placeholder="0"')) +
        field(sale ? 'Customer sends' : 'You send', '<div class="inp" id="payGross" style="display:flex;align-items:center;background:var(--bg, #f6f6f6)">' + money(num(defAmount) + sug, cur) + '</div>') + '</div>' +
    '</div>' +
    (sale ? '<div class="' + (defMethod === 'Cash' ? 'hide' : '') + '" id="pmExtra">' + momoBox(opts.where || 'sales', { net, phone: opts.phone || '' }) + '</div>'
      : payFromFields(defMethod, cur) + '<div class="grid2' + (defMethod === 'Cash' ? ' hide' : '') + '" id="pmExtra">' + field('Paid to (number / account)', inp('payAccount', opts.account || '', 'placeholder="Optional"')) +
        field('Transaction ID', inp('payRef', '', 'id="payRef" placeholder="' + (mm ? 'Required — ' + esc(defMethod) + ' txn ID' : 'Optional ref') + '"')) + '</div>') + '</div>';
}
/** Paying a supplier: which of your accounts the money left. From an account in another currency than the bill,
 *  what really left the account is asked (the gap to the bill's value is an exchange gain or loss, not a cost). */
function payFromFields(method, cur) {
  const a = accFor(method, cur, todayStr());
  return '<div class="grid2 pay-from">' + field('Paid from', '<select class="inp" name="payFrom" id="payFrom">' + accOpts(a.id) + '</select>') +
    '<div id="payPaidBox" class="hide">' + field('<span id="payPaidL">Taken from the account</span>', inp('payPaid', '', 'inputmode="decimal" id="payPaid" placeholder="0" autocomplete="off"')) + '</div></div>';
}
function syncPayFrom(root, fromMethod) {
  const box = $('#payBox', root); const pf = $('#payFrom', root); if (!box || !pf) return;
  const cur = box.dataset.cur; const method = ($('[name=payMethod]', root) || {}).value || 'Cash';
  if (fromMethod && pf.dataset.touched !== '1') { const a = accFor(method, cur, todayStr()); if (a && [...pf.options].some((o) => o.value === a.id)) pf.value = a.id; }
  const a = accGet(pf.value) || accGet('cash'); const cross = a.currency !== cur; const pb = $('#payPaidBox', root); if (!pb) return;
  pb.classList.toggle('hide', !cross);
  if (cross) {
    $('#payPaidL', root).textContent = 'Taken from ' + a.name + ' (' + curShortName(a.currency) + ')';
    const amtEl = $('#payAmount', root); const amount = num(amtEl && (amtEl.value !== '' ? amtEl.value : amtEl.dataset.def));
    const conv = amount * KC.rateOf(S(), cur) / (KC.rateOf(S(), a.currency) || 1); $('#payPaid', root).placeholder = conv ? 'about ' + (a.currency === baseCode() ? fmt(Math.round(conv)) : Math.round(conv * 100) / 100) : '0';
  }
}
document.addEventListener('change', (e) => {
  if (e.target.id !== 'payFrom') return; const r = e.target.closest('.sheet') || document; e.target.dataset.touched = '1';
  const a = accGet(e.target.value); const m = a && KC.methodOfAccount(a); const btn = m && $$('#pm button', r).find((b) => b.dataset.v === m);
  if (btn && !btn.classList.contains('on')) { $$('#pm button', r).forEach((b) => b.classList.toggle('on', b === btn)); $('[name=payMethod]', r).value = m; const x = $('#pmExtra', r); if (x) x.classList.toggle('hide', m === 'Cash'); syncPayCharges(r); }
  syncPayFrom(r);
});
/** Change the label text of a field() wrapper around `input` (label text is the first text node). */
function setFieldLabel(input, text) {
  const f = input && input.closest('label.f'); if (f && f.firstChild && f.firstChild.nodeType === 3) f.firstChild.textContent = text;
}
/** Switch the payment form to another currency (purchase currency changed). */
function setPayCurrency(root, cur) {
  const box = $('#payBox', root); if (!box) return; box.dataset.cur = cur;
  setFieldLabel($('#payAmount', root), (box.dataset.kind === 'sale' ? 'Sale amount' : 'Amount paid') + ' (' + curSym(cur) + ')');
  setFieldLabel($('#payFee', root), 'Withdrawal / MoMo charges (' + curSym(cur) + ')');
  syncPayCharges(root); syncPayFrom(root, true);
}
function syncPayCharges(root) {
  if (!root) return;
  const box = $('#payBox', root); if (!box) return;
  const cur = box.dataset.cur;
  let method = ($('[name=payMethod]', root) || {}).value || 'Cash';
  const ch = $('#pmCharges', root); if (ch) ch.classList.toggle('hide', !(KC.isMobileMoney(method) || method === 'Mobile Money'));
  if (method === 'Mobile Money') method = momoNetOf(root) || 'MTN MoMo';
  const mm = KC.isMobileMoney(method);
  const amtEl = $('#payAmount', root), feeEl = $('#payFee', root), gross = $('#payGross', root), refEl = $('#payRef', root);
  if (refEl) refEl.placeholder = mm ? 'Required — ' + method + ' txn ID' : 'Optional ref';
  if (!mm) { if (feeEl) feeEl.value = ''; if (gross) gross.textContent = '—'; return; }
  // an empty amount means "the default" (e.g. total of purchase lines) when the form provides one
  const amount = num(amtEl && (amtEl.value !== '' ? amtEl.value : amtEl.dataset.def));
  if (feeEl && (feeEl.dataset.auto !== '0' || feeEl.value === '')) {
    feeEl.value = payFeeSuggest(method, amount, cur) || '';
    feeEl.dataset.auto = '1';
  }
  if (gross) gross.textContent = money(amount + num(feeEl && feeEl.value), cur);
}
A.pmPick = (el) => {
  const root = el.closest('.sheet'); $$('#pm button', root).forEach((b) => b.classList.toggle('on', b === el));
  $('[name=payMethod]', root).value = el.dataset.v;
  const accSel = $('select#payAccount', root);
  if (accSel) { accSel.innerHTML = accountOpts(el.dataset.v).map(([v, l]) => '<option value="' + esc(v) + '">' + esc(l) + '</option>').join('') + '<option value="__other">Other number…</option>'; const o = $('#payAccOther', root); if (o) o.classList.add('hide'); }
  if (el.dataset.max) { const a = $('#payAmount', root); if (a && num(a.value) > num(el.dataset.max)) a.value = num(el.dataset.max); } // never more than what they left
  $('#pmExtra', root).classList.toggle('hide', el.dataset.v === 'Cash' || el.dataset.v === KC.ADVANCE); // cash needs no number or transaction ID
  const feeEl = $('#payFee', root); if (feeEl) feeEl.dataset.auto = '1';
  syncPayCharges(root); syncPayFrom(root, true);
};
CH.payAcc = () => { };
document.addEventListener('change', (e) => { if (e.target.id === 'payAccount') { const r = e.target.closest('.sheet'); const o = $('#payAccOther', r); if (o) o.classList.toggle('hide', e.target.value !== '__other'); } });
document.addEventListener('input', (e) => {
  if (e.target.id === 'payAmount') { const r = e.target.closest('.sheet'); const feeEl = $('#payFee', r); if (feeEl) feeEl.dataset.auto = '1'; syncPayCharges(r); syncPayFrom(r); }
  if (e.target.id === 'payFee') { e.target.dataset.auto = '0'; const r = e.target.closest('.sheet'); const gross = $('#payGross', r); const box = $('#payBox', r); if (gross) { const a = $('#payAmount', r) || {}; gross.textContent = money(num(a.value !== '' ? a.value : (a.dataset || {}).def) + num(e.target.value), box ? box.dataset.cur : baseCode()); } }
});
/** Read the payment form. null = no amount entered, false = invalid (toast already shown). */
function readPayment(v, kind = 'sale') {
  const amount = num(v.payAmount); if (!amount) return null;
  let method = v.payMethod || 'Cash'; let mo = null;
  if (method === 'Mobile Money') { mo = readMomo(v); if (typeof mo === 'string') { toast(mo, true); return false; } method = mo.method; }
  const fee = KC.isMobileMoney(method) ? Math.max(0, num(v.payFee)) : 0;
  const p = { id: uid(kind === 'sale' ? 'p_' : 'bp_'), date: v.payDate || todayStr(), method, account: mo ? mo.account : v.payAccount === '__other' ? v.payAccountOther || '' : v.payAccount || '', ref: String((mo ? mo.ref : v.payRef) || '').trim(), amount, fee, by: K.me.name || K.info.userLabel || '', byId: K.me.id || '', at: new Date().toISOString() };
  if (mo && mo.phone) p.phone = mo.phone;
  if (kind !== 'sale' && v.payFrom) { // which account it left; in another currency, what really left it
    const a = accGet(v.payFrom); if (a) { p.accountId = a.id; const box = $('#payBox'); const cur = (box && box.dataset.cur) || v.payCur || baseCode();
      if (a.currency !== cur) { const typed = num(v.payPaid); const conv = amount * KC.rateOf(S(), cur) / (KC.rateOf(S(), a.currency) || 1); p.paid = Math.round((typed > 0 ? typed : conv) * 100) / 100; if (!(p.paid > 0)) { toast('Type how much left ' + a.name, true); return false; } } }
  }
  const err = KC.validatePayment(p, S(), kind);
  if (err) { toast(err, true); return false; }
  return p;
}
/** A refund goes back the way the customer paid and is linked to the sale's transaction ID. */
function refundPayment(sale, method, amount, why) {
  return { id: uid('p_'), date: todayStr(), method, amount: -Math.abs(num(amount)), fee: 0, ref: KC.saleTxnId(sale), note: why || 'Refund', by: K.me.name || '', byId: K.me.id || '', at: new Date().toISOString() };
}
/** Every sale gets a transaction ID when it is created; it never changes afterwards.
 *  Older sales without one keep their fallback id (same rule as the server). */
function applySaleTxnId(sale, isNew) {
  if (!sale.txnId) sale.txnId = isNew ? KC.newTxnId('TX', sale.date) : KC.saleTxnId(sale);
  return sale;
}

/* ---------- how the customer gets the goods (kept on the cart so it survives redraws and comes back when editing) ----------
 * Three choices: takes it now · collects later · we deliver. "We deliver" asks who delivers (one of our riders, later, or an agency),
 * where, the fee, and whether they pay now or on delivery. The same form is used on a saved sale (Update delivery). */
function cartDelivery() {
  const d = (K.cart.delivery = K.cart.delivery || { mode: 'pickup', payer: 'client_us', status: 'to_send' }); const s = K.cart.editingId && byId('sales', K.cart.editingId);
  if (d.later === undefined) d.later = !!s && d.mode === 'pickup' && !s.delivered;
  if (d.riderId === undefined) { const t = s && KC.openTrip(s); d.riderId = t ? t.riderId : ''; }
  return d;
}
/** what the form works on: the cart, or a saved sale (sheet._dl) */
const dlCtx = (root) => (root && root._dl) || { d: cartDelivery(), cu: K.cart.customerId ? byId('customers', K.cart.customerId) : null, sale: K.cart.editingId ? byId('sales', K.cart.editingId) : null };
const dlHowOf = (d) => (KC.OUR_DELIVERY.includes(d.mode) ? 'send' : d.mode === 'collect' || d.later ? 'later' : 'now');
/** the riders to choose from at checkout */
const dlRiders = (c) => (c.edit || typeof ridersOn !== 'function' || !ridersOn() || !canGiveRide() || (c.sale && c.sale.delivery && c.sale.delivery.status === 'delivered') ? [] : ridersAt(K.loc));
const dlRider = (c) => (c.d.mode === 'local' && dlRiders(c).find((r) => r.id === c.d.riderId)) || null;
/** the customer pays when it is delivered (a seller who takes no money: the rider always collects) */
const dlPayLater = (c) => KC.OUR_DELIVERY.includes(c.d.mode) && (c.d.payWhen === 'on_delivery' || (!!dlRider(c) && !can('payments')));
function deliveryFields(c) {
  const d = c.d, how = dlHowOf(d), cu = c.cu, send = how === 'send';
  const f = (k, label, attrs) => field(label, '<input class="inp" data-dl="' + k + '" value="' + esc(d[k] === undefined || d[k] === null || d[k] === 0 ? '' : d[k]) + '" ' + (attrs || '') + '>');
  const big = (v, icon, t) => '<button type="button" role="radio" aria-checked="' + (how === v) + '" class="src-b' + (how === v ? ' on' : '') + '" data-a="dlHow" data-v="' + v + '">' + ic(icon) + '<span>' + t + '</span></button>';
  const chip = (a, v, on, t, icon) => '<button type="button" role="radio" aria-checked="' + !!on + '" class="chip' + (on ? ' on' : '') + '" data-a="' + a + '" data-v="' + esc(v) + '">' + (icon ? ic(icon, 'sm') : '') + t + '</button>';
  let h = '<div class="card pad col" id="dlBox"><h3>How does the customer get the goods?</h3><input type="hidden" name="delivered" value="' + (how === 'later' ? 'no' : 'yes') + '">' +
    '<div class="src-bs" role="radiogroup">' + big('now', 'check', 'Takes it now') + big('later', 'clock', 'Collects later') + (has('delivery') ? big('send', 'truck', 'We deliver') : '') + '</div>';
  if (how === 'later' && has('delivery')) {
    h += '<label class="toggle"><input type="checkbox" data-dl="sendsOne"' + (d.mode === 'collect' ? ' checked' : '') + '>Someone else will collect it</label>';
    if (d.mode === 'collect') h += '<div class="grid2">' + f('recipientName', 'Name of the person collecting') + f('recipientPhone', 'Their phone', 'inputmode="tel"') + '</div>';
  }
  if (send) {
    const trip = c.sale && KC.openTrip(c.sale); const riders = dlRiders(c); const ag = d.mode !== 'local';
    if (trip && trip.pickedAt) h += '<div class="small"><b>' + esc(trip.riderName) + '</b> <span>already picked up this order.</span></div>';
    else h += '<div><div class="dl-q">Who delivers?</div><div class="chips dl-chips" role="radiogroup">' + riders.map((r) => chip('dlWho', r.id, !ag && d.riderId === r.id, '<span translate="no">' + esc(r.name) + '</span>', 'truck')).join('') +
      chip('dlWho', '', !ag && !dlRider(c), riders.length ? 'Choose later' : 'Moto / taxi') + chip('dlWho', '_agency', ag, 'Travel agency') + '</div></div>';
    if (ag) h += f('agency', 'Agency name', 'list="dlAgencies" placeholder="e.g. General Express"') + '<datalist id="dlAgencies">' + (S().shopAgencies || []).map((x) => '<option value="' + esc(x) + '">').join('') + '</datalist>';
    h += '<div class="grid2">' + f('destination', 'Town / area', 'placeholder="e.g. Bonamoussadi"') + f('address', 'Landmark (optional)', 'placeholder="e.g. near the main market"') + '</div>';
    // who receives it: the customer, unless told otherwise
    const ph = cu && (cu.whatsapp || cu.phone);
    if (cu && d.toOther === undefined) d.toOther = !!(d.recipientName || d.recipientPhone) && phoneDigits(d.recipientPhone) !== phoneDigits(ph) && d.recipientName !== cu.name;
    if (cu && !d.toOther) {
      d.recipientName = cu.name; if (ph) d.recipientPhone = ph;
      h += '<div class="row between small"><span><span class="muted">For</span> <b translate="no">' + esc(cu.name) + (ph ? ' · ' + esc(ph) : '') + '</b></span><button type="button" class="btn sm ghost" data-a="dlOther" data-v="1">Someone else</button></div>' + (ph ? '' : f('recipientPhone', 'Their phone', 'inputmode="tel" placeholder="6xx xx xx xx"'));
    } else h += '<div class="grid2">' + f('recipientName', cu ? 'Recipient name' : 'Customer name') + f('recipientPhone', cu ? 'Recipient phone' : 'Customer phone', 'inputmode="tel" placeholder="6xx xx xx xx"') + '</div>' + (cu ? '<button type="button" class="btn sm ghost" style="align-self:flex-start" data-a="dlOther" data-v="">Send it to the customer</button>' : '');
    h += '<div class="grid2">' + f('fee', 'Delivery fee (' + baseSym() + ')', 'inputmode="numeric" placeholder="0"') +
      (!dlRider(c) || can('payments') ? '<div class="f"><div class="dl-q">Customer pays</div><div class="seg dl-pay" role="radiogroup">' + [['before', c.edit || !can('payments') ? 'Before we send it' : 'Now'], ['on_delivery', 'On delivery']].map(([k, l]) => '<button type="button" role="radio" aria-checked="' + (dlPayLater(c) === (k === 'on_delivery')) + '" class="' + (dlPayLater(c) === (k === 'on_delivery') ? 'on' : '') + '" data-a="dlPay" data-v="' + k + '">' + l + '</button>').join('') + '</div></div>' : '<span></span>') + '</div>';
    if (!dlRider(c) && !trip) h += '<label class="toggle"><input type="checkbox" data-dl="payer"' + (d.payer === 'client_agency' ? ' checked' : '') + '>The fee is paid to the driver or agency, not to us</label>';
  }
  return h + '<div class="dl-say hide" id="dlSay"></div></div>';
}
/** one plain line: what happens next with the goods and the money */
function dlSay(root) {
  const e = $('#dlSay', root); if (!e) return; const c = dlCtx(root), d = c.d; const how = dlHowOf(d); let t = '';
  const left = Math.max(0, Math.round(c.edit ? num((K.C.saleX[c.sale.id] || {}).balance) : num(root._due) - (can('payments') && !dlPayLater(c) ? num(($('#payAmount', root) || {}).value) : 0)));
  const r = dlRider(c); const nm = r ? '<b translate="no">' + esc(r.name) + '</b> ' : '';
  if (d.mode === 'collect') t = left ? '<span>They can collect once everything is paid.</span>' : '';
  else if (how === 'send') {
    if (r) t = left ? nm + '<span>collects</span> <b class="money">' + F(left) + '</b> <span>from the customer.</span>' : nm + '<span>only delivers: nothing to collect.</span>';
    else if (left) t = dlPayLater(c) ? '<span>The customer pays</span> <b class="money">' + F(left) + '</b> <span>on delivery.</span>' : '<span>Still to pay before we send it:</span> <b class="money">' + F(left) + '</b>';
    if (!r && !c.edit && d.mode === 'local' && dlRiders(c).length) t += (t ? ' ' : '') + '<span>Give it to a rider later in Deliveries.</span>';
  }
  e.innerHTML = t; e.classList.toggle('hide', !t);
}
const dlRedraw = (root) => { const b = $('#dlBox', root); if (b) b.outerHTML = deliveryFields(dlCtx(root)); syncCheckout(root, true); };
A.dlHow = (el) => {
  const root = el.closest('.scrim'), c = dlCtx(root), d = c.d, v = el.dataset.v; if (dlHowOf(d) === v) return;
  d.mode = v === 'send' ? 'local' : 'pickup'; d.later = v === 'later'; d.recipientName = d.recipientPhone = ''; delete d.toOther;
  const was = c.sale && c.sale.delivery; d.status = v === 'send' && was && KC.OUR_DELIVERY.includes(was.mode) ? was.status : 'to_send';
  dlRedraw(root);
};
A.dlWho = (el) => { const root = el.closest('.scrim'), d = dlCtx(root).d, v = el.dataset.v; if (v === '_agency') { if (d.mode === 'local') d.mode = 'agency'; d.riderId = ''; } else { d.mode = 'local'; d.riderId = v; if (v) d.payer = 'client_us'; } dlRedraw(root); };
A.dlPay = (el) => { const root = el.closest('.scrim'); dlCtx(root).d.payWhen = el.dataset.v; dlRedraw(root); };
A.dlOther = (el) => { const root = el.closest('.scrim'), d = dlCtx(root).d; d.toOther = !!el.dataset.v; d.recipientName = d.recipientPhone = ''; dlRedraw(root); };
/** refresh the totals (goods + delivery fee), what is paid now, and the line that says what happens next */
function syncCheckout(root, setPay) {
  if (!root) return; const c = dlCtx(root); if (c.edit) return dlSay(root);
  const goods = cartTotal() - num(K.cart.discount); const fee = KC.deliveryFeeDue({ delivery: c.d }); const tip = tipOf(root); const later = dlPayLater(c);
  root._due = goods + fee + tip - (root._paid || 0);
  const tot = $('#totOut', root); if (tot) tot.textContent = F(goods);
  const fr = $('#dlFeeRow', root); if (fr) { fr.classList.toggle('hide', !fee); $('#dlFeeOut', root).textContent = F(fee); $('#dueRow', root).classList.toggle('hide', !fee && !tip); $('#dueOut', root).textContent = F(goods + fee + tip); }
  const cp = $('#coPay', root); if (cp) cp.classList.toggle('hide', later);
  if (setPay || later) { const pa = $('#payAmount', root); if (pa) { pa.value = later ? 0 : Math.max(0, root._due); const feeEl = $('#payFee', root); if (feeEl) feeEl.dataset.auto = '1'; syncPayCharges(root); } }
  saveCart(); coSummaries(root); dlSay(root);
}
['input', 'change'].forEach((t) => document.addEventListener(t, (e) => {
  const k = e.target.dataset && e.target.dataset.dl; if (!k) { if (e.target.id === 'payAmount') { const r = e.target.closest('.scrim'); if (r && $('#dlSay', r)) dlSay(r); } return; }
  const root = e.target.closest('.scrim'); const d = dlCtx(root).d;
  if (e.target.type === 'checkbox') { if (t !== 'change') return; if (k === 'payer') d.payer = e.target.checked ? 'client_agency' : 'client_us'; else { d.mode = e.target.checked ? 'collect' : 'pickup'; d.later = true; d.recipientName = d.recipientPhone = ''; d.status = 'to_send'; return dlRedraw(root); } }
  else d[k] = k === 'fee' ? Math.max(0, num(e.target.value)) : e.target.value;
  syncCheckout(root, k === 'fee' || k === 'payer');
}));
/** Delivery details, checked. Returns { delivery } or { error }. */
function readDelivery(raw) {
  const d = KC.cleanDelivery(raw) || { mode: 'pickup' };
  if (d.mode === 'pickup') return { delivery: { mode: 'pickup' } };
  if (d.mode === 'collect') return d.recipientName && d.recipientPhone ? { delivery: d } : { error: 'Type the name and phone of the person collecting' };
  if (d.mode !== 'local' && !d.agency) return { error: 'Type the travel agency name' };
  if (!d.destination) return { error: 'Type the town / area to deliver to' };
  if (!d.recipientName || !d.recipientPhone) return { error: 'Type the recipient name and phone' };
  if (d.mode === 'local') d.agency = '';
  return { delivery: d };
}
/** After the sale is saved: give it to the rider chosen, change the rider, or take it back. Returns what to tell, or null. */
async function giveAtSale(sale, before, riderId, name, kept) {
  if (typeof ridersOn !== 'function' || !ridersOn()) return null;
  const t = KC.openTrip(before); if (t && t.pickedAt) return null; const was = t ? t.riderId : ''; const fee = KC.deliveryFeeDue(sale); const feeMoved = !!t && KC.deliveryFeeDue(before) !== fee;
  if (was && !riderId && kept === was) return null; // a rider this person cannot pick from here stays
  if ((riderId || '') === was && !(riderId && feeMoved)) return null;
  if (navigator.onLine === false || K.outbox.some((o) => o.id === sale.id)) return { bad: true, text: tr('Sale saved. No internet: give it to the rider later in Deliveries.') };
  try { await K.store.req('POST', '/api/riders/assign', { saleId: sale.id, riderId: riderId || null, base: t && !feeMoved && riderId === was ? t.base : fee }); K.store._refresh('sales'); return riderId ? { text: tr('Sale saved and given to') + ' ' + name } : null; }
  catch (e) { return { bad: true, text: tr('Sale saved, but not given to the rider') + ': ' + tr(e.message) }; }
}


/* ---------- checkout: folded sections with a one-line summary ---------- */
function coSection(key, title, body) {
  const open = !!(K.ui.coOpen || {})[key];
  return '<details class="co-sec" data-sec="' + key + '"' + (open ? ' open' : '') + '><summary><span class="co-t">' + title + '</span><span class="co-s" data-sum="' + key + '"></span><span class="co-x">' + (open ? 'Hide' : 'Edit') + '</span></summary><div class="co-body">' + body + '</div></details>';
}
document.addEventListener('toggle', (e) => { const d = e.target; if (!d.matches || !d.matches('details.co-sec')) return; (K.ui.coOpen = K.ui.coOpen || {})[d.dataset.sec] = d.open; const x = d.querySelector('.co-x'); if (x) x.textContent = d.open ? 'Hide' : 'Change'; }, true);
function coSummaries(root) {
  if (!root) return; const set = (k, t) => { const e = $('[data-sum="' + k + '"]', root); if (e) e.textContent = t; };
  const odd = K.cart.lines.filter((l) => !l.bundleId && itemNote(l));
  set('cond', !odd.length ? 'All new and working' : odd.length + ' item' + (odd.length === 1 ? '' : 's') + ': ' + odd.map((l) => itemNote(l)).filter((v, i, a) => a.indexOf(v) === i).join(', '));
  const sd = ($('[name=saleDate]', root) || {}).value; const note = (($('[name=notes]', root) || {}).value || '').trim();
  set('more', (sd && sd !== todayStr() ? fmtDate(sd) : 'Today') + (note ? ' · note added' : ''));
}
['input', 'change'].forEach((t) => document.addEventListener(t, (e) => { if (e.target.closest && e.target.closest('.co-sec')) coSummaries(e.target.closest('.scrim')); }));

/* ---------- where the order came from: the owner's list (Settings > Order sources: WA, WI, RP, TT…) — required on every sale ---------- */
/** the customer has bought before (another sale, not cancelled) */
function boughtBefore(custId, notId) { return !!custId && K.raw.sales.some((x) => x.customerId === custId && x.id !== notId && !x.opening && (K.C.saleX[x.id] || {}).status !== 'cancelled'); }
/** the cart's order source: the one picked, else Repeat buyer when the customer has bought before */
const cartSrc = () => K.cart.src || (KC.activeSources(S()).some((x) => x.code === 'RP') && boughtBefore(K.cart.customerId, K.cart.editingId) ? 'RP' : '');
/** a source's colour, safe to put in a style */
const srcColor = (c) => { const x = KC.srcOf(c, S()); return x && /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : '#64748b'; };
const srcBadge = (c) => c ? '<span class="badge src" style="--sc:' + srcColor(c) + '" title="' + esc(tr(KC.srcName(c, S()))) + '">' + esc(c) + '</span>' : '<span class="badge src-none">—</span>';
/** one button per source shown (cart: data-a cartSrc; a saved sale: data-a saleSrcSet + data-id; a hidden source stays while it is the one picked) */
function srcPicker(cur, saleId) {
  const auto = !saleId && !K.cart.src && cur === 'RP';
  return '<div class="src-pick" role="radiogroup" aria-label="' + esc(tr('Order came from')) + '"><span class="src-l">' + tr('Order came from') + (saleId ? '' : ' <b class="req">*</b>') + (auto ? ' <span class="hint">· ' + tr('bought before') + '</span>' : '') + '</span><div class="src-bs">' +
    KC.sourcesOf(S()).filter((x) => !x.off || x.code === cur).map(({ code: c, name: n }) => '<button type="button" role="radio" aria-checked="' + (cur === c) + '" class="src-b' + (cur === c ? ' on' : '') + '" style="--sc:' + srcColor(c) + '" data-a="' + (saleId ? 'saleSrcSet' : 'cartSrc') + '" data-v="' + esc(c) + '"' + (saleId ? ' data-id="' + saleId + '"' : '') + '><b>' + esc(c) + '</b><span>' + esc(tr(n)) + '</span></button>').join('') + '</div></div>';
}
A.cartSrc = (el) => { K.cart.src = el.dataset.v; saveCart(); const w = el.closest('.src-pick'); w.classList.remove('need'); $$('.src-b', w).forEach((b) => { b.classList.toggle('on', b === el); b.setAttribute('aria-checked', b === el); }); const h = $('.src-l .hint', w); if (h) h.remove(); };
A.saleSrcSet = async (el) => { const s = byId('sales', el.dataset.id); if (!s || s.orderSrc === el.dataset.v) return; if (await save('sales', Object.assign({}, s, { orderSrc: el.dataset.v }))) { refreshSheets(); scheduleRender(); toast(tr('Order source') + ': ' + el.dataset.v + ' · ' + tr(KC.srcName(el.dataset.v, S()))); } };
const canSrcEdit = (s) => can('sell') && (can('salesAll') || s.createdById === K.me.id);

/* ---------- checkout ---------- */
A.checkout = () => {
  if (!K.cart.lines.length) return;
  if (K.cart.lines.some((l) => !num(l.qty))) return toast('Remove lines with quantity 0', true);
  const editing = K.cart.editingId && byId('sales', K.cart.editingId);
  const el = openSheet({ title: editing ? 'Update sale ' + editing.no : 'Payment', body: '', foot: '' });
  el._refresh = () => {
    const cu = K.cart.customerId && byId('customers', K.cart.customerId);
    const sub = cartTotal(), disc = num(K.cart.discount), total = sub - disc;
    const t = editing ? KC.saleTotals(editing) : null;
    const dFee = KC.deliveryFeeDue({ delivery: cartDelivery() });
    el._paid = editing ? t.paid : 0;
    const due = total + dFee + (editing ? num(editing.tip) : 0) - el._paid;
    setSheetBody(el, '<div class="col">' +
      '<div class="cust-pill" data-a="pickCustomer">' + (cu ? '<div class="av">' + esc(initials(cu.name)) + '</div><div class="grow"><div class="b">' + esc(cu.name) + '</div><div class="tiny muted">' + esc(cu.phone || '') + creditTag(cu) + '</div></div>' : '<div class="av">' + ic('users', 'sm') + '</div><div class="grow b">Walk-in customer — tap to select</div>') + ic('chev', 'sm') + '</div>' +
      srcPicker(cartSrc()) +
      (cartFlagged().length ? '<div class="alert warn">' + ic('alert', 'sm') + '<div><b>' + tr('Price outside the allowed range') + '</b> · ' + tr({ ask: 'a manager must approve this sale', block: 'this sale cannot be recorded: change the price' }[S().priceRule] || 'the sale is allowed and flagged for the manager') + '<div class="tiny">' + cartFlagged().map((x) => esc(x.name) + ': ' + fmt(x.price) + ' (' + tr(x.f === 'low' ? 'lowest' : 'highest') + ' ' + fmt(x.lim) + ')').join(' · ') + '</div></div></div>' : '') +
      deliveryFields(dlCtx(el)) +
      '<div class="card pad"><div class="row between"><span class="muted">Subtotal (' + cartCount() + ' items)</span><span class="money b">' + F(sub) + '</span></div>' +
      (canOrAsk('discount') ? '<div class="row between mt"><span class="muted">Discount (' + baseSym() + ')' + (can('discount') ? '' : ' <span class="tiny">· manager approves</span>') + '</span><input class="inp price-in" inputmode="numeric" id="discIn" value="' + (disc || '') + '" placeholder="0"></div>' : '') +
      '<hr class="sep"><div class="row between"><span class="b">Total</span><span class="money b" style="font-size:19px" id="totOut">' + F(total) + '</span></div>' +
      '<div id="dlFeeRow" class="row between small mt hide"><span class="muted">Delivery fee</span><span class="money" id="dlFeeOut"></span></div>' +
      (tipsOn() || (editing && num(editing.tip)) ? '<div class="row between mt"><span class="muted">Tip (optional)</span><input class="inp price-in" inputmode="numeric" name="tip" id="tipIn" value="' + (editing && num(editing.tip) ? num(editing.tip) : '') + '" placeholder="0"></div>' : '') +
      '<div id="dueRow" class="row between b mt hide"><span>Total to pay</span><span class="money" id="dueOut"></span></div>' +
      (editing ? '<div class="row between small mt"><span class="muted">Already paid</span><span class="money">' + F(t.paid) + '</span></div>' : '') + '</div>' +
      (can('payments') ? '<div id="coPay" class="col"><div class="co-pay"><h3>Payment' + (editing ? ' <span class="hint">(additional)</span>' : '') + '</h3><span class="hint">Less than the total = deposit · 0 = unpaid order</span></div>' + payFields(Math.max(0, due), { adv: cu ? advHeld(cu.id, K.loc) : 0 }) + '</div>' : '<div class="alert info">The order will be saved unpaid. A cashier records the payment.</div>') +
      coSection('cond', 'Item condition', cartConditionFields(true)) +
      coSection('more', 'Date, pay-by & note', '<div class="grid2">' + field('Sale date', inp('saleDate', editing ? saleDate(editing) : todayStr(), 'type="date"')) + field('If not fully paid: pay by', inp('dueDate', editing && editing.dueDate ? editing.dueDate : KC.addDays(todayStr(), num(S().creditDays) || 14), 'type="date"')) + '</div>' + field('Note (optional)', inp('notes', editing ? editing.notes : ''))) + '</div>');
    if ($('#discIn', el)) $('#discIn', el).addEventListener('input', (e) => { K.cart.discount = Math.max(0, num(e.target.value)); syncCheckout(el, true); });
    if ($('#tipIn', el)) $('#tipIn', el).addEventListener('input', () => syncCheckout(el, true));
    syncPayCharges(el); syncCheckout(el, false); coSummaries(el);
  };
  el._refresh();
  $('.sf', el) || el.querySelector('.sheet').insertAdjacentHTML('beforeend', '<div class="sf"></div>');
  $('.sf', el).innerHTML = '<button class="btn grow" data-a="sheetClose">Back</button><button class="btn pri grow lg" id="doSell">' + ic('check') + (editing ? 'Update sale' : 'Complete sale') + '</button>';
  // loading / double-tap protection is handled centrally (setBusy in app-core.js)
  $('#doSell', el).onclick = () => completeSale(formVals(el));
};
async function completeSale(v) {
  const editing = K.cart.editingId && byId('sales', K.cart.editingId);
  const extra = editingExtra();
  if (!(K.info && K.info.edition === 'import') && !canOrAsk('discount')) { // Brocan: a price outside the range is allowed and flagged
    const bad = K.cart.lines.find((l) => num(l.unitPrice) < KC.priceFloor(K.C, l.productId, l.qty, cartCust()));
    if (bad) { toast('Price for ' + bad.name + ' is below the minimum. Ask a manager.', true); return false; }
    K.cart.discount = 0;
  }
  if (S().priceRule === 'block' && cartFlagged().length) { toast(tr('Price outside the allowed range') + ': ' + cartFlagged().map((x) => x.name).join(', '), true); return false; }
  const lines = []; const ex2 = Object.assign({}, extra); const took = (al) => al.forEach((x) => (ex2[x.lotId] = num(ex2[x.lotId]) - num(x.qty))); // one lot is not taken twice (an item alone and in a pack)
  for (const l of K.cart.lines) {
    if (l.bundleId) { // a pack: each item inside leaves stock, the pack price shared between them
      const pk = cartPack(l); if (!pk) { toast('The pack ' + l.name + ' no longer exists', true); return false; }
      const n = num(l.qty), price = num(l.unitPrice), pp = KC.packPrices(pk, K.C, K.raw.products), key = uid('b');
      const bundle = { id: pk.id, key, name: pk.name, n, price, items: pk.items.map((it) => ({ productId: it.productId, qty: num(it.qty) })), range: [pp.low, pp.normal, pp.high] };
      for (const sp of KC.packSplit(pk, K.C, price)) {
        const q = r6(sp.qty * n); const nm = (byId('products', sp.productId) || {}).name || '?';
        const alloc = KC.allocate(K.C, K.raw.lots, sp.productId, q, ex2, K.cart.customerId, K.loc);
        if (!alloc) { toast('Not enough ' + nm + ' for ' + fmtQ(n) + ' ' + pk.name, true); return false; } took(alloc);
        lines.push({ productId: sp.productId, name: nm, qty: q, unitPrice: sp.unitPrice, condition: 'New', working: 'Working', alloc, returns: [], bundle });
      }
      continue;
    }
    const alloc = KC.allocate(K.C, K.raw.lots, l.productId, num(l.qty), ex2, K.cart.customerId, K.loc); if (alloc) took(alloc);
    if (alloc && heldOthers(l.productId) && num(l.qty) > availFor(l.productId) + 1e-9) { toast(l.name + ': ' + fmtQ(heldOthers(l.productId)) + ' reserved for online orders not paid yet · only ' + fmtQ(availFor(l.productId)) + ' free to sell', true); return false; }
    if (!alloc) { toast('Not enough stock for ' + l.name + (stockCapped() ? '' : ' (' + availFor(l.productId) + ' left)'), true); return false; }
    const pm = (K.C.prodX[l.productId] || {}).promo;
    lines.push(Object.assign({ productId: l.productId, name: (byId('products', l.productId) || l).name, qty: num(l.qty), unitPrice: num(l.unitPrice), pack: l.pack && l.pack.uom && num(l.pack.size) > 0 ? { name: l.pack.name, size: num(l.pack.size), uom: true } : l.pack && num(l.pack.size) > 1 ? { name: l.pack.name, size: num(l.pack.size) } : undefined, condition: lineCond(l), working: lineWork(l), alloc, returns: [] }, pm && num(l.unitPrice) === pm.price ? { promoId: pm.id, promoName: pm.name } : l.promoId ? { promoId: l.promoId, promoName: l.promoName } : {}));
  }
  const cd = cartDelivery(); const ours = KC.OUR_DELIVERY.includes(cd.mode); const rider = dlRider(dlCtx(null)); // one of our riders takes it
  const dl = readDelivery(rider ? Object.assign({}, cd, { payer: 'client_us' }) : cd); if (dl.error) { toast(dl.error, true); return false; }
  let cu = K.cart.customerId && byId('customers', K.cart.customerId);
  const qc = !cu ? await quickCustomer(ours && !v.qcPhone ? { qcName: cd.recipientName, qcPhone: cd.recipientPhone } : v) : null; if (qc && qc.cu) cu = qc.cu; // the POS's name / phone fields
  const tip = v.tip !== undefined ? Math.max(0, Math.round(num(v.tip))) : editing ? Math.max(0, Math.round(num(editing.tip))) : 0;
  let pay = null;
  if (can('payments')) {
    if (num(v.payAmount)) { pay = readPayment(v); if (pay === false) return false; if (!advEnough(pay, cu && cu.id, K.loc)) return false; }
  }
  // what the client must pay = goods + delivery fee (when they pay it to us)
  const total = cartTotal() - num(K.cart.discount) + KC.deliveryFeeDue({ delivery: dl.delivery }) + tip;
  const alreadyPaid = editing ? KC.saleTotals(editing).paid : 0;
  const remaining = total - alreadyPaid - (pay ? pay.amount : 0);
  if (ours) dl.delivery.payWhen = rider ? (remaining > 0.5 ? 'on_delivery' : 'before') : dlPayLater(dlCtx(null)) ? 'on_delivery' : 'before'; // a rider collects what is not paid yet
  if (remaining > 0.5 && !cu) { toast('Select the customer — unpaid and deposit sales need a name and phone number', true); return false; }
  if (remaining > 0.5 && cu) {
    const ci = creditInfo(cu); const prevBal = editing ? Math.max(0, KC.saleTotals(editing).balance) : 0;
    if (ci.lim !== null && ci.owed - prevBal + remaining > ci.lim + 0.5) {
      const msg = cu.name + ' would owe ' + F(ci.owed - prevBal + remaining) + ', above their credit limit of ' + F(ci.lim) + '.';
      if (!canOrAsk('credit')) { toast(msg + ' Ask a manager, or take more payment.', true); return false; }
      if (!(await confirmBox(msg + (can('credit') ? ' Allow it anyway?' : ' A manager must approve it.'), can('credit') ? 'Allow credit' : 'Ask a manager'))) return false;
    }
  }
  { const blk = KC.handOverBlock({ delivery: dl.delivery }, remaining, dl.delivery.status); if (blk) { toast(blk, true); return false; } }
  if (pay && pay.amount > total - (editing ? KC.saleTotals(editing).paid : 0) + 0.5) { if (!(await confirmBox('Payment is more than the amount due. Record anyway?', 'Record'))) return false; }
  const src = cartSrc(); if (!src) { const w = $('.src-pick', K.sheets[K.sheets.length - 1] || document); if (w) { w.classList.add('need'); w.scrollIntoView({ block: 'center', behavior: 'smooth' }); } toast(tr('Choose where this order came from: WA, WI or RP'), true); return false; }
  const d = new Date();
  const sale = Object.assign({}, editing || {
    id: uid('s_'), no: 'S' + String(d.getFullYear()).slice(2) + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(),
    payments: [], status: 'open', createdBy: K.me.name || K.info.userLabel || '', createdById: K.me.id || '', createdAt: d.toISOString(),
  });
  Object.assign(sale, {
    date: v.saleDate || todayStr(), customerId: cu ? cu.id : null, customerName: cu ? cu.name : (qc && qc.name) || 'Walk-in customer', customerPhone: cu ? cu.whatsapp || cu.phone || '' : (qc && qc.phone) || '',
    lines, discount: num(K.cart.discount), notes: v.notes || '', locationId: K.loc, orderSrc: src,
  });
  if (tip) Object.assign(sale, { tip }, editing && editing.tipFor ? { tipFor: editing.tipFor, tipForName: editing.tipForName } : tipStaff(sale.createdById || K.me.id)); else { delete sale.tip; delete sale.tipFor; delete sale.tipForName; }
  // delivery: pickup → "collected?" question; delivery → its status (to send / sent / delivered)
  const prevDl = (editing && editing.delivery) || {}; const now = new Date().toISOString();
  sale.delivery = dl.delivery; if (KC.tripsOf(editing).length) sale.delivery.trips = editing.delivery.trips;
  if (dl.delivery.mode === 'pickup') sale.delivered = v.delivered !== 'no';
  else {
    sale.delivered = dl.delivery.status !== 'to_send';
    if (dl.delivery.status !== 'to_send') sale.delivery.sentAt = prevDl.sentAt || now;
    if (dl.delivery.status === 'delivered') sale.delivery.deliveredAt = prevDl.deliveredAt || now;
  }
  if (K.cart.orderId) sale.orderId = K.cart.orderId;
  if (remaining > 0.5) sale.dueDate = v.dueDate || KC.addDays(sale.date, num(S().creditDays) || 14); else delete sale.dueDate;
  sale.payments = (sale.payments || []).slice(); if (pay) sale.payments.push(pay);
  applySaleTxnId(sale, !editing);
  const before = editing ? JSON.parse(JSON.stringify(editing)) : null;
  if (!(await save('sales', sale))) return false;
  if (cu) save('customers', Object.assign({}, cu));
  if (sale.orderId) { const o = byId('orders', sale.orderId); if (o && o.status !== 'done') save('orders', Object.assign({}, o, { status: 'done', saleId: sale.id, saleNo: sale.no, handledBy: K.me.name || '', handledAt: new Date().toISOString() })); }
  const told = await giveAtSale(sale, editing ? before : null, rider ? rider.id : '', rider ? rider.name : '', ours ? cd.riderId : '');
  K.cart = { lines: [], customerId: null, editingId: null, discount: 0 }; saveCart();
  refreshPOS(); scheduleRender();
  while (K.sheets.length) closeSheet();
  if (pay && K.route !== 'pos') Printer.auto(sale); // payment confirmed: the receipt prints on its own (POS prints it with the change)
  if (K.route === 'pos' && typeof posDone === 'function') posDone(sale); else showReceipt(sale.id, true); // POS: change, print, next customer
  if (told) toast(told.text, told.bad);
  return true;
}

/* ---------- receipt ---------- */
function receiptText(s) {
  const st = S(), t = K.C.saleX[s.id] || KC.saleTotals(s);
  const L = ['*' + st.businessName + '*'];
  if (st.phone) L.push('Tel: ' + st.phone);
  L.push('', 'Receipt: ' + s.no + (s.orderSrc ? ' · ' + s.orderSrc : ''), 'Date: ' + fmtDate(saleDate(s))); if (receiptName(s)) L.push('Customer: ' + receiptName(s)); L.push('');
  KC.shownLines(s).forEach((l) => L.push('• ' + l.name + (l.isPack ? ' (' + packOf(l) + ')' : itemNote(l) ? ' (' + itemNote(l) + ')' : '') + '\n   ' + (l.isPack ? fmtQ(l.qty) + ' × ' + fmt(l.unitPrice) : KC.lineQtyText(l, fmt)) + ' = ' + F(l.qty * l.unitPrice)));
  L.push('');
  if (t.discount) L.push('Subtotal: ' + F(t.subtotal), 'Discount: −' + F(t.discount));
  if (t.returned) L.push('Returned: −' + F(t.returned));
  L.push('*TOTAL: ' + F(t.net) + '*');
  if (t.deliveryFee > 0) L.push('Delivery fee: ' + F(t.deliveryFee));
  if (t.tip > 0) L.push('Tip: ' + F(t.tip) + ' — thank you!');
  if (t.deliveryFee > 0 || t.tip > 0) L.push('*TOTAL TO PAY: ' + F(t.due) + '*');
  L.push('Paid: ' + F(t.paid));
  if (t.balance > 0) L.push('*Balance due: ' + F(t.balance) + '*');
  (s.payments || []).forEach((p) => L.push('  ' + fmtDate(p.date) + ' ' + p.method + (p.account ? ' → ' + p.account : '') + (p.phone ? ' · from ' + p.phone : '') + (p.ref ? ' · txn ' + p.ref : '') + ': ' + F(p.amount) + (num(p.fee) > 0 ? ' + ' + F(p.fee) + ' charges' : '')));
  if (t.fees > 0) L.push('MoMo charges total: ' + F(t.fees));
  if (t.txnId) L.push('Transaction ID: ' + t.txnId);
  if (KC.isDelivery(s)) L.push('', ...deliveryLines(s)); else L.push('Collected: ' + (s.delivered ? 'Yes' : 'No — to pick up at the shop'));
  if (!s.delivered) L.push('', '⏳ Items reserved — awaiting pickup');
  if (st.receiptFooter) L.push('', st.receiptFooter);
  const so = KC.socialLinks(st); if (so.length) L.push('', '*Follow us*', ...so.map((x) => x.label + ': ' + x.url));
  return L.join('\n');
}
function receiptHTML(s) {
  const st = S(), t = K.C.saleX[s.id] || KC.saleTotals(s);
  return '<div class="receipt" id="rcpt"><div class="rh"><div class="rlogo">' + (st.logo ? '<img src="' + esc(st.logo) + '">' : esc(initials(st.businessName).slice(0, 2))) + '</div><div class="b" style="font-size:14.5px">' + esc(st.businessName) + '</div>' +
    (st.tagline ? '<div class="tiny muted">' + esc(st.tagline) + '</div>' : '') + '<div class="tiny muted">' + esc([st.address, st.phone].filter(Boolean).join(' · ')) + '</div></div>' +
    '<div class="row between small"><span class="muted">Receipt</span><b>' + esc(s.no) + (s.orderSrc ? ' · ' + esc(s.orderSrc) : '') + '</b></div><div class="row between small"><span class="muted">Date</span><span>' + fmtDate(saleDate(s)) + '</span></div>' + (receiptName(s) ? '<div class="row between small mb"><span class="muted">Customer</span><span class="b">' + esc(receiptName(s)) + '</span></div>' : '<div class="mb"></div>') +
    '<table data-multi>' + KC.shownLines(s).map((l) => { const rq = l.isPack ? l.returnedItems : (l.returns || []).reduce((a, r) => a + num(r.qty), 0); return '<tr><td><div class="b">' + esc(l.name) + '</div><div class="rc-q">' + (l.isPack ? fmtQ(l.qty) + ' × ' + fmt(l.unitPrice) + ' · ' + esc(packOf(l)) : KC.lineQtyText(l, fmt)) + (l.promoName ? ' · ' + esc(l.promoName) : '') + (itemNote(l) ? ' · ' + esc(itemNote(l)) : '') + (rq ? ' · ' + rq + ' returned' : '') + '</div></td><td class="right money nowrap">' + fmt(l.qty * l.unitPrice) + '</td></tr>'; }).join('') +
    (t.discount ? '<tr><td class="muted">Discount</td><td class="right money">−' + fmt(t.discount) + '</td></tr>' : '') + (t.returned ? '<tr><td class="muted">Returns</td><td class="right money">−' + fmt(t.returned) + '</td></tr>' : '') +
    '<tr class="tot"><td>TOTAL</td><td class="right money">' + F(t.net) + '</td></tr>' + (t.deliveryFee > 0 ? '<tr><td class="muted">Delivery fee</td><td class="right money">' + F(t.deliveryFee) + '</td></tr>' : '') + (t.tip > 0 ? '<tr><td class="muted">Tip</td><td class="right money">' + F(t.tip) + '</td></tr>' : '') + (t.deliveryFee > 0 || t.tip > 0 ? '<tr class="tot"><td>TOTAL TO PAY</td><td class="right money">' + F(t.due) + '</td></tr>' : '') + '<tr><td class="muted">Paid</td><td class="right money">' + F(t.paid) + '</td></tr>' +
    (t.balance > 0 ? '<tr><td class="b" style="color:var(--bad)">Balance due</td><td class="right money b" style="color:var(--bad)">' + F(t.balance) + '</td></tr>' : '') + '</table>' +
    ((s.payments || []).length ? '<div class="tiny muted mt">' + s.payments.map((p) => esc(fmtDate(p.date) + ' · ' + p.method + (p.account ? ' → ' + p.account : '') + (p.phone ? ' · from ' + p.phone : '') + (p.ref ? ' · txn ' + p.ref : '') + ': ' + F(p.amount) + (num(p.fee) > 0 ? ' + ' + F(p.fee) + ' charges' : ''))).join('<br>') + (t.fees > 0 ? '<br>MoMo charges total: ' + F(t.fees) : '') + '</div>' : '') +
    (KC.isDelivery(s) ? '<div class="tiny mt" style="border-top:1px dashed var(--line);padding-top:8px">' + deliveryLines(s).map(esc).join('<br>') + '</div>' : '') +
    '<div class="center mt"><span class="stamp ' + t.status + '">' + ({ paid: 'PAID', partial: 'DEPOSIT', unpaid: 'UNPAID', cancelled: 'CANCELLED' }[t.status]) + '</span>' + (!s.delivered && t.status !== 'cancelled' ? '<div class="tiny mt b" style="color:var(--warn)">Reserved — awaiting pickup</div>' : '') + '</div>' +
    (st.receiptFooter ? '<div class="tiny muted center mt">' + esc(st.receiptFooter) + '</div>' : '') + followHTML(st) + '</div>';
}
/** "Follow us": the business's social media pages, as links */
function followHTML(st) {
  const so = KC.socialLinks(st || S()); if (!so.length) return '';
  return '<div class="follow"><div class="follow-h">Follow us</div><div class="follow-l">' + so.map((x) => '<a class="follow-a" href="' + esc(x.url) + '" target="_blank" rel="noopener"><b>' + esc(x.label) + '</b> ' + esc(x.handle) + '</a>').join('') + '</div></div>';
}
function showReceipt(id, fresh) {
  const s = byId('sales', id); if (!s) return;
  const wa = phoneWA(s.customerPhone);
  const el = openSheet({
    title: fresh ? '✓ Sale recorded' : 'Receipt ' + s.no,
    body: receiptHTML(s) + '<div class="tiny faint center mt">Tip: take a screenshot, or use the buttons below.</div>',
    foot: '<a class="btn grow" style="background:#25D366;border-color:#25D366;color:#fff" target="_blank" rel="noopener" href="https://wa.me/' + wa + '?text=' + encodeURIComponent(receiptText(s)) + '">' + ic('wa') + 'WhatsApp</a><button class="btn" data-a="rcCopy" data-id="' + id + '">' + ic('copy') + '<span class="desk-only">Copy</span></button><button class="btn" data-a="rcPdf" data-id="' + id + '">' + ic('dl') + 'PDF</button><button class="btn" data-a="rcPrint" data-id="' + id + '">' + ic('dl') + 'Print</button>' + (K.info.mode === 'saas' ? '<button class="btn" data-a="rcMail" data-id="' + id + '">' + ic('mail') + '<span class="desk-only">Email</span></button>' : '') + (fresh ? '<button class="btn pri" data-a="rcNew">New sale</button>' : ''),
  });
  return el;
}
A.rcCopy = (el) => copyText(receiptText(byId('sales', el.dataset.id)));
A.rcNew = () => { closeSheet(); A.newSale(); };
/** Send the receipt by email (server mode). */
A.rcMail = (el) => {
  const s = byId('sales', el.dataset.id); if (!s) return;
  const c = s.customerId ? byId('customers', s.customerId) : null;
  const sh = openSheet({ title: 'Email receipt ' + (s.no || ''), body: '<div class="col">' + field('Send to', inp('rcTo', (c && c.email) || '', 'type="email" inputmode="email" autocomplete="email" placeholder="customer@example.com"')) +
    (c && !c.email ? '<label class="toggle"><input type="checkbox" name="rcKeep" checked>Save this address on ' + esc(c.name) + '\'s profile</label>' : '') + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="rcSend">' + ic('mail') + 'Send</button>' });
  $('[name=rcTo]', sh).focus();
  $('#rcSend', sh).onclick = async () => {
    const v = formVals(sh); const to = String(v.rcTo || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return toast('Type a valid email address', true);
    try {
      const r = await K.store.req('POST', '/api/sales/' + encodeURIComponent(s.id) + '/email', { to });
      if (v.rcKeep && c) save('customers', Object.assign({}, c, { email: to }));
      closeSheet();
      toast(r.status === 'skipped' ? 'Email is not set up on the server yet — send it by WhatsApp or PDF' : 'Receipt emailed to ' + to, r.status === 'skipped');
    } catch (e) { toast(/not found/i.test(e.message) ? 'This sale is still syncing — try again in a moment' : e.message, true); }
  };
};
A.rcPdf = (el) => receiptPDF(byId('sales', el.dataset.id));
function receiptPDF(s) {
  if (!window.jspdf) return toast('PDF library still loading — try again', true);
  const st = S(), t = K.C.saleX[s.id];
  const lines = KC.shownLines(s);
  const h = 95 + lines.length * 9 + (s.payments || []).length * 5 + (KC.isDelivery(s) ? 30 : 0);
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: [80, Math.max(140, h)] });
  let y = 8; const c = 40;
  if (st.logo) { try { doc.addImage(st.logo, st.logo.includes('image/png') ? 'PNG' : 'JPEG', c - 8, y, 16, 16); y += 19; } catch (e) { } }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(st.businessName, c, y, { align: 'center' }); y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
  [st.tagline, st.address, st.phone].filter(Boolean).forEach((x) => { doc.text(String(x), c, y, { align: 'center' }); y += 4; });
  y += 2; doc.line(5, y, 75, y); y += 5;
  doc.text('Receipt: ' + s.no + (s.orderSrc ? ' · ' + s.orderSrc : ''), 5, y); doc.text(fmtDate(saleDate(s)), 75, y, { align: 'right' }); y += 4;
  if (receiptName(s)) { doc.text('Customer: ' + receiptName(s), 5, y); y += 6; } else y += 2;
  lines.forEach((l) => {
    doc.setFont('helvetica', 'bold'); doc.text(doc.splitTextToSize(l.name, 50)[0], 5, y);
    doc.text(fmt(l.qty * l.unitPrice), 75, y, { align: 'right' }); y += 4;
    doc.setFont('helvetica', 'normal'); doc.text(doc.splitTextToSize(l.isPack ? fmtQ(l.qty) + ' x ' + fmt(l.unitPrice) + '  ' + packOf(l) : KC.lineQtyText(l, fmt).replace(/×/g, 'x') + (itemNote(l) ? '  ' + itemNote(l) : ''), 70)[0], 5, y); y += 5;
  });
  doc.line(5, y, 75, y); y += 5;
  const row = (a, b, bold) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.text(a, 5, y); doc.text(b, 75, y, { align: 'right' }); y += 5; };
  if (t.discount) row('Discount', '-' + fmt(t.discount));
  if (t.returned) row('Returns', '-' + fmt(t.returned));
  doc.setFontSize(11); row('TOTAL (' + baseCode() + ')', fmt(t.net), true); doc.setFontSize(8);
  if (t.deliveryFee > 0) row('Delivery fee', fmt(t.deliveryFee));
  if (t.tip > 0) row('Tip', fmt(t.tip));
  if (t.deliveryFee > 0 || t.tip > 0) { doc.setFontSize(10); row('TOTAL TO PAY', fmt(t.due), true); doc.setFontSize(8); }
  row('Paid', fmt(t.paid)); if (t.balance > 0) row('Balance due', fmt(t.balance), true);
  deliveryLines(s).forEach((ln) => { doc.text(doc.splitTextToSize(ln, 70)[0], 5, y); y += 4; });
  (s.payments || []).forEach((p) => { doc.text(fmtDate(p.date) + ' ' + p.method + (p.ref ? ' #' + p.ref : '') + ': ' + fmt(p.amount) + (num(p.fee) > 0 ? ' +fee ' + fmt(p.fee) : ''), 5, y); y += 4; });
  if (t.txnId) { doc.text('Txn ID: ' + t.txnId, 5, y); y += 4; }
  y += 3; doc.setFont('helvetica', 'bold'); doc.text(({ paid: 'PAID', partial: 'DEPOSIT PAID', unpaid: 'UNPAID', cancelled: 'CANCELLED' }[t.status]) + (!s.delivered ? ' - RESERVED' : ''), c, y, { align: 'center' }); y += 6;
  doc.setFont('helvetica', 'normal'); if (st.receiptFooter) { const fl = doc.splitTextToSize(st.receiptFooter, 68); doc.text(fl, c, y, { align: 'center' }); y += fl.length * 4 + 2; }
  const so = KC.socialLinks(st); if (so.length) { doc.setFont('helvetica', 'bold'); doc.text('Follow us', c, y, { align: 'center' }); y += 4; doc.setFont('helvetica', 'normal'); so.forEach((x) => { doc.text(x.label + ': ' + x.handle, c, y, { align: 'center' }); y += 4; }); }
  saveFile('Receipt-' + s.no + '.pdf', doc.output('blob'));
}

/* ---------- sales list ---------- */
function salesInRange() {
  const r = K.ui.salesRange, t = todayStr(); const y = todayStr(new Date(Date.now() - 864e5)); const w = todayStr(new Date(Date.now() - 6 * 864e5)); const m = monthStr();
  return visibleSales().filter((s) => { const d = saleDate(s); return r === 'all' || (r === 'today' && d === t) || (r === 'yday' && d === y) || (r === 'week' && d >= w) || (r === 'month' && d.slice(0, 7) === m); });
}
/** does sale s belong under status filter st? — the list and the counts on the chips use the same test */
function saleMatch(s, st) {
  const x = K.C.saleX[s.id];
  return st === 'all' ? true : st === 'owing' ? x.status === 'partial' || x.status === 'unpaid' : st === 'pickup' ? !KC.isDelivery(s) && !s.delivered && x.status !== 'cancelled' : st === 'deliver' ? KC.isDelivery(s) && s.delivery.status !== 'delivered' && x.status !== 'cancelled' : st === 'cancelled' ? x.status === 'cancelled' : true;
}
/** owing / awaiting pickup / to deliver look at every sale; the others at the period picked */
const salesBase = (st) => (st === 'owing' || st === 'pickup' || st === 'deliver' ? visibleSales().slice() : salesInRange());
const saleText = (s) => [s.no, KC.saleTxnId(s), s.customerName, s.customerPhone].concat((s.payments || []).flatMap((p) => [p.ref, p.phone]), (s.lines || []).flatMap((l) => { const p = byId('products', l.productId) || {}; return [l.name, p.code].concat((l.alloc || []).map((a) => typeof lotBatch === 'function' ? lotBatch(byId('lots', a.lotId)) : '')); })).filter(Boolean).join(' ').toLowerCase();
VIEWS.sales = {
  render() {
    const st = K.ui.salesStatus; const sf = K.ui.salesSrc || '';
    let list = salesBase(st).filter((s) => saleMatch(s, st));
    const words = String(K.ui.salesQ || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) list = list.filter((s) => { const t = saleText(s); return words.every((w) => t.includes(w)); });
    list.sort((a, b) => (saleDate(b) + b.createdAt).localeCompare(saleDate(a) + a.createdAt));
    const live0 = list.filter((s) => K.C.saleX[s.id].status !== 'cancelled'); // every source: for the By order source strip
    if (sf) list = list.filter((s) => sf === 'none' ? !s.orderSrc : s.orderSrc === sf);
    const live = list.filter((s) => K.C.saleX[s.id].status !== 'cancelled');
    const tot = live.reduce((a, s) => a + K.C.saleX[s.id].net, 0), paid = live.reduce((a, s) => a + K.C.saleX[s.id].paid, 0), bal = live.reduce((a, s) => a + Math.max(0, K.C.saleX[s.id].balance), 0), prof = live.reduce((a, s) => a + K.C.saleX[s.id].profit, 0);
    const nOwe = live.filter((s) => K.C.saleX[s.id].balance > 0).length; const units = live.reduce((a, s) => a + (s.lines || []).reduce((b, l) => b + num(l.qty), 0), 0);
    const R = [['today', 'Today'], ['yday', 'Yesterday'], ['week', '7 days'], ['month', 'This month'], ['all', 'All']];
    const SS = isStore() ? [['all', 'All'], ['owing', 'Owing']] : [['all', 'All'], ['owing', 'Owing'], ['pickup', 'Awaiting pickup'], ['deliver', 'To deliver'], ['cancelled', 'Cancelled']];
    const cnt = (k) => salesBase(k).filter((s) => saleMatch(s, k)).length;
    const rangeLab = (R.find((r) => r[0] === K.ui.salesRange) || R[0])[1];
    return (!can('salesAll') ? '<div class="alert info mb">Showing your own sales only.</div>' : '') +
      '<div class="row wrap between mb st-top"><div class="row wrap gap6">' + (can('sell') ? '<button class="btn pri" data-a="newSale">' + ic('plus') + tr('New sale') + '</button>' : '') + '</div>' + (can('export') ? '<div class="row wrap gap6"><button class="btn ghost" data-a="exportSales">' + ic('dl') + 'Excel</button></div>' : '') + '</div>' +
      '<div class="kpis mb2">' + kpi(tr('Sales'), F(tot), fmt(live.length) + ' ' + tr(live.length === 1 ? 'receipt' : 'receipts') + ' · ' + fmt(units) + ' ' + tr('units'), true) +
        (isStore() ? kpi(tr('Owed to you'), F(bal), nOwe ? fmt(nOwe) + ' ' + tr('owing') : '') : kpi(tr('Collected'), F(paid), tot ? pct(paid / tot * 100) + ' ' + tr('of sales') : '') + kpi(tr('Balance owed'), F(bal), nOwe ? fmt(nOwe) + ' ' + tr(nOwe === 1 ? 'customer receipt owing' : 'customer receipts owing') : tr('nothing owed')) +
          (seeCost() ? kpi(tr('Gross profit'), F(prof), tot ? pct(prof / tot * 100) + ' ' + tr('margin') : '') : kpi(tr('Items'), fmt(units)))) + '</div>' +
      srcStrip(live0, sf) +
      '<section class="card"><div class="home-card-h"><h2>' + tr('Sales') + '</h2><div class="seg">' + R.map(([k, l]) => '<button class="' + (K.ui.salesRange === k ? 'on' : '') + '" data-a="salesRange" data-v="' + k + '">' + tr(l) + '</button>').join('') + '</div></div>' +
        '<div class="pad row wrap ship-tools"><div class="chips">' + SS.map(([k, l]) => '<button class="chip' + (st === k ? ' on' : '') + '" data-a="salesStatus" data-v="' + k + '">' + tr(l) + ' <span class="chip-n">' + fmt(cnt(k)) + '</span></button>').join('') + '</div></div>' +
        '<div class="pad row wrap ship-tools"><div class="search grow">' + ic('search') + '<input class="inp" type="search" autocomplete="off" placeholder="' + esc(tr(isStore() ? 'Search customer, receipt no., item' : 'Search customer, phone, receipt no., item, Product ID, batch…')) + '" value="' + esc(K.ui.salesQ) + '" data-i="salesQ"></div></div>' +
        salesRows(list) + '<div class="hint pad">' + tr('Owing, awaiting pickup and to deliver look at every sale; the others at the period picked') + ' (' + tr(rangeLab) + ').</div></section>';
  },
};
/** Compact sales list for narrow places (home "Recent sales", customer panel). The Sales page uses the table below. */
function saleCards(list) {
  if (!list.length) return '<div class="empty"><div class="big">🧾</div>No sales here yet.</div>';
  return list.slice(0, 300).map((s) => {
    const x = K.C.saleX[s.id]; const n = (s.lines || []).reduce((a, l) => a + num(l.qty), 0);
    return '<div class="li" data-a="openSale" data-id="' + s.id + '"><div class="av">' + esc(initials(s.customerName)) + '</div><div class="grow" style="min-width:0"><div class="t ellipsis">' + esc(s.customerName) + '</div><div class="tiny muted ellipsis">' + esc(s.no) + (x.txnId ? ' · txn ' + esc(x.txnId) : '') + ' · ' + fmtDate(saleDate(s)) + ' · ' + n + ' item(s)</div></div>' +
      '<div class="right"><div class="b money">' + F(x.net) + '</div><div class="row gap4" style="justify-content:flex-end;margin-top:3px">' + (allLocs().length > 1 ? '<span class="badge">' + esc(locName(s.locationId)) + '</span>' : '') + (!s.delivered && x.status !== 'cancelled' ? '<span class="badge info">Pickup</span>' : '') + statusBadge(x.status) + '</div>' + (x.balance > 0 && x.status !== 'cancelled' ? '<div class="tiny" style="color:var(--bad)">owes ' + fmt(x.balance) + (KC.dueDateOf(s, S()) < todayStr() ? ' · overdue' : '') + '</div>' : '') + '</div></div>';
  }).join('');
}
/** '2026-11-10' → '10 Nov' (year shown separately to keep table columns narrow). */
const dayMon = (d) => fmtDate(d).split(' ').slice(0, 2).join(' ');
/** a sale with a price outside the range (Brocan): what to say, '' if none */
const saleFlag = (s) => KC.shownLines(s).filter((l) => l.priceFlag).map((l) => l.name + ': ' + fmt(l.unitPrice) + ' · ' + (l.priceFlag === 'low' ? tr('under the lowest price') : tr('over the highest price'))).join(', ');
/** Sales as a table: one row per sale, every important figure in its own column. */
function salesRows(list) {
  const multi = allLocs().length > 1, cost = seeCost(), today = todayStr();
  const X = (s) => K.C.saleX[s.id]; const live = (s) => X(s).status !== 'cancelled';
  const pays = (s) => (s.payments || []).filter((p) => num(p.amount) > 0);
  const qty = (s) => (s.lines || []).reduce((a, l) => a + num(l.qty), 0);
  const sumLive = (f) => (rows) => fmt(dtSum(rows.filter(live), f));
  const owes = (s) => live(s) && X(s).balance > 0;
  return dataTable({
    id: 'salesList', rows: list, noun: 'sale', limit: 300,
    empty: '<div class="big">🧾</div>No sales here yet.',
    rowAttr: (s) => ' data-a="openSale" data-id="' + s.id + '"', rowClass: (s) => live(s) ? '' : 'cx',
    cols: [
      { k: 'date', label: 'Date', core: true, v: (s) => saleDate(s), html: (s) => dtDate(saleDate(s)) },
      { k: 'no', label: 'Receipt', core: true, st: false, v: (s) => s.no, html: (s) => '<b>' + esc(s.no) + '</b>' },
      { k: 'txn', label: 'Transaction ID', v: (s) => KC.saleTxnId(s), cls: 'mut' },
      { k: 'cust', label: 'Customer', core: true, v: (s) => s.customerName },
      { k: 'src', label: 'Source', core: true, v: (s) => s.orderSrc || '', html: (s) => srcBadge(s.orderSrc) },
      { k: 'phone', label: 'Phone', v: (s) => s.customerPhone || '', cls: 'mut' },
      { k: 'items', label: 'Items', wrap: true, v: (s) => KC.shownLines(s).map((l) => l.name + ' ×' + l.qty + (!l.isPack && itemNote(l) ? ' (' + itemNote(l) + ')' : '')).join(', ') },
      { k: 'qty', label: 'Qty', num: true, v: qty, total: sumLive(qty) },
      { k: 'mode', label: 'Payment mode', v: (s) => [...new Set(pays(s).map((p) => p.method || 'Cash'))].join(', ') },
      { k: 'ref', label: 'Payment txn ID', v: (s) => pays(s).map((p) => p.ref).filter(Boolean).join(', '), cls: 'mut' },
      { k: 'total', label: 'Total', core: true, money: true, cls: 'b', v: (s) => X(s).net, total: sumLive((s) => X(s).net) },
      { k: 'paid', label: 'Paid', core: true, st: false, money: true, v: (s) => X(s).paid, total: sumLive((s) => X(s).paid) },
      { k: 'fees', label: 'MoMo charges', money: true, v: (s) => X(s).fees || '', total: sumLive((s) => X(s).fees || 0) },
      { k: 'bal', label: 'Balance', core: true, st: false, money: true, v: (s) => owes(s) ? X(s).balance : '', html: (s) => owes(s) ? '<span style="color:var(--bad);font-weight:600">' + fmt(X(s).balance) + '</span>' : dtNil, total: sumLive((s) => Math.max(0, X(s).balance)) },
      { k: 'due', label: 'Pay by', v: (s) => owes(s) ? KC.dueDateOf(s, S()) : '', html: (s) => { if (!owes(s)) return dtNil; const d = KC.dueDateOf(s, S()); return d < today ? '<span class="badge bad">Overdue · ' + esc(dayMon(d)) + '</span>' : dtDate(d); } },
      cost ? { k: 'profit', label: 'Profit', money: true, v: (s) => live(s) ? X(s).profit : '', total: sumLive((s) => X(s).profit) } : null,
      { k: 'status', label: 'Status', core: true, v: (s) => X(s).status, html: (s) => statusBadge(X(s).status) + (saleFlag(s) ? ' <span class="badge warn" title="' + esc(saleFlag(s)) + '">' + tr('Price flagged') + '</span>' : '') },
      { k: 'coll', label: 'Collected / delivery', v: (s) => !live(s) ? '' : KC.isDelivery(s) ? s.delivery.status || 'to_send' : (s.delivered ? 'Yes' : 'No'), html: (s) => !live(s) ? dtNil : KC.isDelivery(s) ? (KC.tripsOf(s).length ? rideBadge(s) : dlStatusBadge(s.delivery.status, s.delivery)) : s.delivered ? '<span class="badge">Yes</span>' : '<span class="badge info">No · at shop</span>' },
      { k: 'dmode', label: 'Delivery', v: (s) => KC.isDelivery(s) ? KC.deliveryModeLabel(s.delivery.mode).replace(/ \(.*\)/, '') : '' },
      { k: 'agency', label: 'Agency', v: (s) => KC.isDelivery(s) ? s.delivery.agency || '' : '' },
      { k: 'dest', label: 'Town / area', v: (s) => KC.isDelivery(s) ? s.delivery.destination || '' : '' },
      { k: 'rname', label: 'Recipient', v: (s) => KC.isDelivery(s) ? s.delivery.recipientName || '' : '' },
      { k: 'rphone', label: 'Recipient phone', v: (s) => KC.isDelivery(s) ? s.delivery.recipientPhone || '' : '', cls: 'mut' },
      { k: 'dfee', label: 'Delivery fee', money: true, v: (s) => KC.isDelivery(s) && num(s.delivery.fee) ? num(s.delivery.fee) : '', total: sumLive((s) => KC.isDelivery(s) ? num(s.delivery.fee) : 0) },
      { k: 'by', label: 'Sold by', v: (s) => s.createdBy || '', cls: 'mut' },
      multi ? { k: 'branch', label: 'Branch', v: (s) => locName(s.locationId), cls: 'mut' } : null,
    ],
  });
}
A.salesRange = (el) => { K.ui.salesRange = el.dataset.v; if (['owing', 'pickup', 'deliver'].includes(K.ui.salesStatus)) K.ui.salesStatus = 'all'; render(true); };
/** Sales page: what each order source brought in (the receipts listed), and tap one to see only its sales */
function srcStrip(live, sf) {
  const by = { none: [0, 0] }; KC.sourcesOf(S()).forEach((x) => (by[x.code] = [0, 0])); let all = 0;
  live.forEach((s) => { if (s.orderSrc && !by[s.orderSrc]) by[s.orderSrc] = [0, 0]; }); // a code no longer in the list
  live.forEach((s) => { const k = by[s.orderSrc] ? s.orderSrc : 'none'; by[k][0]++; by[k][1] += K.C.saleX[s.id].net; all += K.C.saleX[s.id].net; });
  const b = (k, lab, x) => '<button class="src-f' + (sf === k ? ' on' : '') + '" data-a="salesSrc" data-v="' + k + '">' + lab + '<span>' + fmt(x[0]) + ' · ' + F(x[1]) + (all && k ? ' · ' + Math.round(x[1] / all * 100) + '%' : '') + '</span></button>';
  return '<div class="src-strip mb"><span class="src-l">' + tr('By order source') + '</span>' + b('', tr('All'), [live.length, all]) + Object.keys(by).filter((c) => c !== 'none' && (by[c][0] || sf === c || !(KC.srcOf(c, S()) || {}).off)).map((c) => b(c, srcBadge(c) + ' ' + esc(tr(KC.srcName(c, S()))), by[c])).join('') + (by.none[0] || sf === 'none' ? b('none', tr('Not tagged'), by.none) : '') + '</div>';
}
A.salesSrc = (el) => { K.ui.salesSrc = el.dataset.v; render(true); };
A.salesStatus = (el) => { K.ui.salesStatus = el.dataset.v; render(true); };
I.salesQ = (el) => { K.ui.salesQ = el.value; clearTimeout(I._sq); I._sq = setTimeout(() => dtRefresh('salesList'), 150); };

/* ---------- sale detail ---------- */
A.openSale = (el) => openSale(el.dataset.id);
function openSale(id) {
  const el = openSheet({ title: 'Sale', body: '', wide: false });
  el._refresh = () => {
    const s = byId('sales', id); if (!s) return closeSheet();
    const x = K.C.saleX[s.id]; const cancelled = x.status === 'cancelled';
    const hasReturns = (s.lines || []).some((l) => (l.returns || []).length);
    $('.sh h2', el).textContent = 'Sale ' + s.no;
    setSheetBody(el, '<div class="row between mb"><div><div class="b" style="font-size:14.5px">' + esc(s.customerName) + '</div><div class="tiny muted">' + fmtDate(saleDate(s)) + ' · by ' + esc(s.createdBy || '—') + (s.customerPhone ? ' · ' + esc(s.customerPhone) : '') + (allLocs().length > 1 ? ' · ' + esc(locName(s.locationId)) : '') + (x.txnId ? ' · txn ' + esc(x.txnId) : '') + (x.balance > 0 && !cancelled ? ' · <b>pay by ' + fmtDate(KC.dueDateOf(s, S())) + '</b>' : '') + '</div></div><div class="col gap4" style="align-items:flex-end">' + statusBadge(x.status) + (!cancelled ? (s.delivered ? '<span class="badge">Collected' + (s.pickedUpAt ? ' ' + esc(dayMon(s.pickedUpAt.slice(0, 10))) : '') + '</span>' : '<span class="badge info">Not collected — at shop</span>') : '') + '</div></div>' +
      (cancelled || !canSrcEdit(s) ? '<div class="small mb"><span class="muted">' + tr('Order came from') + ':</span> ' + srcBadge(s.orderSrc) + ' ' + esc(s.orderSrc ? tr(KC.srcName(s.orderSrc, S())) : tr('Not tagged')) + '</div>' : '<div class="mb">' + srcPicker(s.orderSrc || '', s.id) + '</div>') +
      '<div class="card"><table class="t" data-multi><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Total</th></tr></thead><tbody>' +
      KC.shownLines(s).map((l) => { const rq = l.isPack ? l.returnedItems : (l.returns || []).reduce((a, r) => a + num(r.qty), 0); return '<tr><td>' + esc(l.name) + '<div class="tiny muted">' + esc(l.isPack ? tr('Pack') + ': ' + packOf(l) : lineCond(l) + ' · ' + lineWork(l)) + '</div>' + (l.priceFlag ? '<div class="tiny" style="color:var(--warn)">' + (l.priceFlag === 'low' ? 'Under the lowest price' : 'Over the highest price') + (l.priceRange && num(l.priceRange[l.priceFlag === 'low' ? 0 : 2]) ? ' ' + fmt(l.priceRange[l.priceFlag === 'low' ? 0 : 2]) : '') + ' · ' + tr('flagged') + '</div>' : '') + (rq ? '<div class="tiny" style="color:var(--warn)">' + rq + ' returned</div>' : '') + '</td><td class="r">' + l.qty + '</td><td class="r money">' + fmt(l.unitPrice) + '</td><td class="r money">' + fmt(l.qty * l.unitPrice) + '</td></tr>'; }).join('') +
      '</tbody></table><div class="pad"><div class="row between small"><span class="muted">Subtotal</span><span class="money">' + F(x.subtotal) + '</span></div>' + (x.discount ? '<div class="row between small"><span class="muted">Discount</span><span class="money">−' + F(x.discount) + '</span></div>' : '') + (x.returned ? '<div class="row between small"><span class="muted">Returns</span><span class="money">−' + F(x.returned) + '</span></div>' : '') +
      '<div class="row between b mt"><span>Total</span><span class="money" style="font-size:15.5px">' + F(x.net) + '</span></div>' + (x.tip > 0 ? '<div class="row between small"><span class="muted">Tip' + (s.tipForName ? ' · for ' + esc(s.tipForName) : '') + '</span><span class="money">' + F(x.tip) + '</span></div>' : '') + (x.deliveryFee > 0 ? '<div class="row between small"><span class="muted">Delivery fee</span><span class="money">' + F(x.deliveryFee) + '</span></div>' : '') + (x.deliveryFee > 0 || x.tip > 0 ? '<div class="row between b"><span>Total to pay</span><span class="money">' + F(x.due) + '</span></div>' : '') + '<div class="row between small"><span class="muted">Paid</span><span class="money">' + F(x.paid) + '</span></div>' + (x.fees > 0 ? '<div class="row between small"><span class="muted">MoMo charges</span><span class="money">' + F(x.fees) + '</span></div>' : '') + (x.balance > 0 && !cancelled ? '<div class="row between b" style="color:var(--bad)"><span>Balance due</span><span class="money">' + F(x.balance) + '</span></div>' : '') +
      (seeCost() && !cancelled ? '<div class="row between small mt"><span class="muted">Cost of goods · profit</span><span class="money">' + F(x.cogs) + ' · <b style="color:var(--ok)">' + F(x.profit) + '</b></span></div>' : '') + '</div></div>' +
      (has('delivery') ? deliveryCard(s) : '') + '<h3 class="mt mb">Payments</h3><div class="card list">' + ((s.payments || []).length ? s.payments.map((p) => '<div class="li" style="cursor:default"><div class="av ' + (p.amount < 0 ? 'acc' : '') + '">' + ic('wallet', 'sm') + '</div><div class="grow"><div class="t">' + esc(p.method) + (p.amount < 0 ? ' (refund)' : '') + '</div><div class="tiny muted">' + fmtDate(p.date) + (p.account ? ' · to ' + esc(p.account) : '') + (p.phone ? ' · from ' + esc(p.phone) : '') + (p.ref ? ' · txn ' + esc(p.ref) : '') + (p.note ? ' &middot; ' + esc(p.note) : '') + (p.by ? ' · ' + esc(p.by) : '') + (num(p.fee) > 0 ? ' · charges ' + F(p.fee) : '') + '</div></div><div class="right"><div class="b money">' + F(p.amount) + '</div>' + (num(p.fee) > 0 ? '<div class="tiny muted">+' + fmt(p.fee) + ' fee</div>' : '') + '</div>' + (canOrAsk('cancel') ? '<button class="icon-btn" data-a="payDel" data-s="' + s.id + '" data-p="' + p.id + '">' + ic('trash', 'sm') + '</button>' : '') + '</div>').join('') : '<div class="empty small">No payment yet.</div>') + '</div>' +
      (s.notes ? '<div class="alert info mt">' + esc(s.notes) + '</div>' : '') +
      ((s.approvals || []).length ? '<div class="appr-list mt">' + s.approvals.map((a) => '<div>' + ic('key', 'sm') + '<span>' + esc(APPROVE_WHAT[a.action] || a.action) + ' — approved by <b>' + esc(a.by) + '</b> for ' + esc(a.for || '') + ', ' + esc(fmtDT(a.at)) + '</span></div>').join('') + '</div>' : '') +
      '<div class="grid2 mt2">' +
      (!cancelled && x.balance > 0 && can('payments') ? '<button class="btn pri" data-a="addPay" data-id="' + s.id + '">' + ic('wallet') + 'Add payment</button>' : '') +
      (!cancelled && KC.isDelivery(s) && has('delivery') ? deliveryButtons(s) : '') + (!cancelled && !KC.isDelivery(s) && !s.delivered ? '<button class="btn" data-a="markPicked" data-id="' + s.id + '">' + ic('check') + 'Mark picked up</button>' : '') +
      '<button class="btn" data-a="openReceipt" data-id="' + s.id + '">' + ic('sales') + 'Receipt</button>' + (can('activity') ? '<button class="btn" data-a="actFor" data-q="' + esc(s.no) + '">' + ic('clock') + 'History</button>' : '') +
      (!cancelled && !hasReturns && can('sell') && (can('salesAll') || s.createdById === K.me.id) ? '<button class="btn" data-a="editSale" data-id="' + s.id + '">' + ic('edit') + 'Edit items</button>' : '') +
      (!cancelled && canOrAsk('returns') ? '<button class="btn" data-a="returnSale" data-id="' + s.id + '">' + ic('undo') + 'Return items</button>' : '') +
      (!cancelled && canOrAsk('cancel') ? '<button class="btn danger" data-a="cancelSale" data-id="' + s.id + '">' + ic('x') + 'Cancel sale</button>' : '') + '</div>');
  };
  el._refresh();
}
A.openReceipt = (el) => showReceipt(el.dataset.id);
A.markPicked = async (el) => { const s = byId('sales', el.dataset.id); await save('sales', Object.assign({}, s, { delivered: true, pickedUpAt: new Date().toISOString() })); refreshSheets(); scheduleRender(); toast('Marked as picked up'); };
A.editSale = (el) => {
  const s = byId('sales', el.dataset.id);
  if (K.cart.lines.length && K.cart.editingId !== s.id) { toast('Finish or clear the current cart first', true); return; }
  K.cart = { editingId: s.id, customerId: s.customerId, src: s.orderSrc || '', discount: num(s.discount), delivery: s.delivery ? JSON.parse(JSON.stringify(s.delivery)) : null, lines: KC.shownLines(s).map((l) => l.isPack ? { bundleId: l.packId, name: l.name, qty: l.qty, unitPrice: l.unitPrice, manual: true } : { productId: l.productId, name: l.name, qty: l.qty, unitPrice: l.unitPrice, pack: l.pack || null, condition: l.condition, working: l.working, manual: true }) };
  if ((s.locationId || 'main') !== K.loc) { if (!myLocs().find((x) => x.id === (s.locationId || 'main'))) { toast('This sale belongs to another location', true); K.cart = { lines: [], customerId: null, editingId: null, discount: 0 }; return; } K.loc = s.locationId || 'main'; fixLoc(); }
  saveCart(); while (K.sheets.length) closeSheet(); A.newSale();
};
A.cancelSale = async (el) => {
  const s = byId('sales', el.dataset.id); const x = K.C.saleX[s.id];
  const why = await askReason('Cancel sale ' + s.no + '? Items go back to stock.' + (x.paid > 0 ? ' A refund of ' + F(x.paid) + ' will be recorded.' : ''), ['Customer changed mind', 'Wrong entry / mistake', 'Duplicate sale', 'Customer did not pay', 'Other'], 'Cancel sale'); if (why === null) return;
  // refund each way the customer paid (MoMo back to MoMo, cash back as cash) so cash handovers stay correct
  const pays = (s.payments || []).slice(); const byM = {}; pays.forEach((p) => (byM[p.method || 'Cash'] = (byM[p.method || 'Cash'] || 0) + num(p.amount)));
  Object.entries(byM).forEach(([m, amt]) => { if (amt > 0.5) pays.push(refundPayment(s, m, amt, 'Refund on cancel')); });
  await save('sales', Object.assign({}, s, { status: 'cancelled', payments: pays, cancelledAt: new Date().toISOString(), cancelReason: why, cancelledBy: K.me.name || '' })); refreshSheets(); scheduleRender(); toast('Sale cancelled');
};
A.payDel = async (el) => {
  const why = await askReason('Delete this payment?', ['Entered by mistake', 'Duplicate', 'Payment reversed / bounced', 'Other'], 'Delete payment'); if (why === null) return;
  const s = byId('sales', el.dataset.s);
  await save('sales', applySaleTxnId(Object.assign({}, s, { payments: s.payments.filter((p) => p.id !== el.dataset.p), lastPaymentDeleteReason: why })));
  refreshSheets(); scheduleRender();
};
A.addPay = (el) => {
  const s = byId('sales', el.dataset.id); const x = K.C.saleX[s.id]; const d = el.dataset.d && el.dataset.d !== todayStr() ? el.dataset.d : '';
  const sh = openSheet({ title: 'Add payment · ' + s.no, body: '<div class="alert info mb">Balance due: <b class="money">' + F(x.balance) + '</b>' + (s.customerName ? ' · ' + esc(s.customerName) : '') + (d ? '<br>Recorded on <b>' + esc(fmtDate(d)) + '</b>' : '') + '</div>' + payFields(x.balance, { adv: advHeld(s.customerId, s.locationId) }), foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="pSave">Save payment</button>' });
  syncPayCharges(sh);
  $('#pSave', sh).onclick = async () => {
    const p = readPayment(formVals(sh)); if (p === false) return; if (!p) return toast('Enter an amount', true); if (!advEnough(p, s.customerId, s.locationId)) return; if (d) p.date = d; p.later = true; // paid after the sale: a debt payment in the Cash handover
    const cur = byId('sales', s.id);
    const next = applySaleTxnId(Object.assign({}, cur, { payments: (cur.payments || []).concat([p]) }));
    if (await save('sales', next)) { closeSheet(); refreshSheets(); scheduleRender(); toast('Payment recorded'); Printer.auto(next); }
  };
};
A.returnSale = (el) => {
  const s = byId('sales', el.dataset.id); const x = K.C.saleX[s.id];
  const rows = s.lines.map((l, i) => { const done = (l.returns || []).reduce((a, r) => a + num(r.qty), 0); const max = num(l.qty) - done; return max > 0 ? '<div class="row between cl"><div class="grow"><div class="b">' + esc(l.name) + '</div><div class="tiny muted">Sold ' + l.qty + ' × ' + fmt(l.unitPrice) + (done ? ' · ' + done + ' already returned' : '') + '</div></div><input class="inp" style="width:80px" inputmode="numeric" data-ret="' + i + '" data-max="' + max + '" placeholder="0"></div>' : ''; }).join('');
  const sh = openSheet({
    title: 'Return items · ' + s.no,
    body: '<div class="card pad">' + (rows || '<div class="empty small">Everything was already returned.</div>') + '</div><div class="col mt">' + field('Returned items go', sel('restock', [['yes', 'Back to stock (resellable)'], ['no', 'Damaged — write off']], 'yes')) +
      '<div class="grid2">' + field('Refund amount (' + baseSym() + ')', inp('refund', '', 'inputmode="numeric" id="refundAmt"')) + field('Refund mode', sel('refMethod', KC.SALE_PAY_METHODS.concat(advOn() && s.customerId ? [[KC.ADVANCE, tr('Keep it as their advance')]] : []), ((s.payments || []).find((p) => num(p.amount) > 0 && KC.SALE_PAY_METHODS.includes(p.method)) || {}).method || 'Cash')) + '</div><div class="tiny muted">Leave refund at 0 for an exchange or credit.</div>' + field('Reason', sel('reason', KC.RETURN_REASONS, KC.RETURN_REASONS[0])) + field('Details (optional)', inp('reasonNote', '')) + '</div>',
    foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="rSave">Record return</button>',
  });
  const calc = () => { let v = 0; $$('[data-ret]', sh).forEach((i) => { const l = s.lines[+i.dataset.ret]; v += Math.min(num(i.value), num(i.dataset.max)) * num(l.unitPrice) * x.factor; }); $('#refundAmt', sh).value = Math.round(Math.min(v, Math.max(0, x.paid))); };
  $$('[data-ret]', sh).forEach((i) => i.addEventListener('input', calc));
  $('#rSave', sh).onclick = async () => {
    const v = formVals(sh); const cur = JSON.parse(JSON.stringify(byId('sales', s.id))); let any = false;
    $$('[data-ret]', sh).forEach((i) => {
      const q = Math.min(Math.floor(num(i.value)), num(i.dataset.max)); if (q <= 0) return; any = true;
      const l = cur.lines[+i.dataset.ret];
      const usedByLot = {}; (l.returns || []).forEach((r) => (r.alloc || []).forEach((a) => (usedByLot[a.lotId] = (usedByLot[a.lotId] || 0) + num(a.qty))));
      let need = q; const alloc = [];
      for (const a of l.alloc.slice().reverse()) { if (need <= 0) break; const free = num(a.qty) - (usedByLot[a.lotId] || 0); const take = Math.min(free, need); if (take > 0) { alloc.push({ lotId: a.lotId, qty: take }); need -= take; } }
      l.returns = (l.returns || []).concat([{ id: uid('r_'), date: todayStr(), qty: q, restock: v.restock === 'yes', alloc, reason: v.reason || '', note: v.reasonNote || '', by: K.me.name || '', locationId: K.loc }]);
    });
    if (!any) return toast('Enter a quantity to return', true);
    if (num(v.refund) > 0) cur.payments = (cur.payments || []).concat([refundPayment(cur, v.refMethod, v.refund, 'Refund: ' + (v.reason || 'return'))]);
    if (await save('sales', cur)) { closeSheet(); refreshSheets(); scheduleRender(); toast('Return recorded'); }
  };
};

A.exportSales = () => xlsxDownload('Sales-' + todayStr() + '.xlsx', { Sales: visibleSales().map(saleRow) });

function creditTag(cu) { const c = creditInfo(cu); if (!c) return ''; return (c.owed > 0 ? ' · owes ' + fmt(c.owed) : '') + (c.lim !== null ? ' · credit left ' + fmt(Math.max(0, c.lim - c.owed)) : ''); }

function posCustBar() {
  const cu = cartCust();
  return '<div class="cust-pill grow" data-a="pickCustomer" style="padding:8px 12px">' + (cu ? '<div class="av" style="width:32px;height:32px">' + esc(initials(cu.name)) + '</div><div class="grow" style="min-width:0"><div class="b ellipsis">' + esc(cu.name) + (KC.isWholesale(cu) ? ' <span class="badge info">' + esc(cu.type) + ' prices</span>' : '') + '</div><div class="tiny muted ellipsis">' + esc(cu.phone || '') + creditTag(cu) + '</div></div>' : '<div class="av" style="width:32px;height:32px">' + ic('users', 'sm') + '</div><div class="grow"><div class="b">Walk-in customer</div><div class="tiny muted">Tap to choose a customer</div></div>') + ic('chev', 'sm') + '</div>' +
    (cu ? '<button class="btn" data-a="custWalkinNow" title="Back to walk-in">' + ic('x') + '</button>' : '') + ((can('customers') || can('sell')) ? '<button class="btn pri" data-a="custQuickNew">' + ic('plus') + '<span class="desk-only">New customer</span></button>' : '');
}
A.custWalkinNow = () => { K.cart.customerId = null; K.cart.lines.forEach(reprice); refreshPOS(); };
A.custQuickNew = () => editCustomer(null, (id) => { K.cart.customerId = id; K.cart.lines.forEach(reprice); refreshPOS(); refreshSheets(); });

/* ---------- delivery on a sale: card, status buttons, update sheet ---------- */
/** Receipt lines for a delivery: ['Delivery: Travel agency · General Express → Bafoussam', 'Recipient: …', …] */
function deliveryLines(s) {
  if (!KC.isDelivery(s)) return [];
  const d = s.delivery; const st = (KC.DELIVERY_STATUSES.find((x) => x[0] === d.status) || [0, 'To send'])[1];
  return ['Delivery: ' + KC.deliveryModeLabel(d.mode).replace(/ \(.*\)/, '') + (d.agency ? ' · ' + d.agency : '') + (d.destination ? ' → ' + d.destination : ''),
    (d.mode === 'collect' ? 'Collected by: ' : 'Recipient: ') + [d.recipientName, d.recipientPhone].filter(Boolean).join(' · '),
    d.trackingNo ? 'Agency receipt: ' + d.trackingNo : '', KC.deliveryRule(d) ? 'Payment: ' + KC.deliveryRule(d).text : '', 'Delivery status: ' + dlStatusLabel(d)].filter(Boolean);
}
const DL_ST_COLLECT = { to_send: 'Waiting for their delivery person', sent: 'Waiting for their delivery person', delivered: 'Collected' };
const dlStatusLabel = (d) => d && d.mode === 'collect' ? DL_ST_COLLECT[d.status || 'to_send'] : (KC.DELIVERY_STATUSES.find((x) => x[0] === (d && d.status)) || [0, 'To send'])[1];
const dlStatusBadge = (st, d) => '<span class="badge ' + ({ to_send: 'warn', sent: 'info', delivered: 'ok' }[st || 'to_send']) + '">' + esc(dlStatusLabel(Object.assign({}, d, { status: st || 'to_send' }))) + '</span>';
function deliveryCard(s) {
  if (!KC.isDelivery(s)) return '';
  const d = s.delivery; const x = K.C.saleX[s.id] || {}; const r = KC.deliveryRule(d); const row = (l, v) => v ? '<div class="row between small cl"><span class="muted">' + l + '</span><span class="b" style="text-align:right">' + v + '</span></div>' : '';
  const unpaid = num(x.balance) > 0.5 && d.status !== 'delivered';
  return '<h3 class="mt mb">Delivery</h3><div class="card pad">' +
    (unpaid && r && r.key !== 'on_delivery' ? '<div class="dl-rule mb">' + ic('alert', 'sm') + '<span>' + esc(r.text) + ' — <b>' + F(x.balance) + '</b> still to pay.</span></div>' : '') +
    row('Mode', esc(KC.deliveryModeLabel(d.mode))) + row('Agency', esc(d.agency)) + row('Town / area', esc(d.destination)) + row('Address', esc(d.address)) +
    row(d.mode === 'collect' ? 'Person collecting' : 'Recipient', esc(d.recipientName)) + row(d.mode === 'collect' ? 'Their phone' : 'Recipient phone', esc(d.recipientPhone)) +
    row('Delivery fee', num(d.fee) ? F(d.fee) + ' · ' + esc((KC.DELIVERY_PAYERS.find((p) => p[0] === d.payer) || [0, d.payer === 'business' ? 'We paid (older sale)' : ''])[1]) : '') +
    row('Payment', r ? esc(r.text) : '') +
    row('Tracking / receipt no.', esc(d.trackingNo)) + row('Status', KC.tripsOf(s).length ? rideBadge(s) : dlStatusBadge(d.status, d)) +
    (typeof rideHistory === 'function' ? rideHistory(s) : '') + row('Sent', d.sentAt && d.mode !== 'collect' ? esc(fmtDT(d.sentAt)) : '') + row(d.mode === 'collect' ? 'Collected' : 'Delivered', d.deliveredAt ? esc(fmtDT(d.deliveredAt)) : '') + '</div>';
}
function deliveryButtons(s) {
  const d = s.delivery; const st = d.status || 'to_send'; const rd = typeof rideButtons === 'function' ? rideButtons(s) : ''; if (KC.openTrip(s) && ridersOn()) return rd; // with a rider: the trip decides
  if (d.mode === 'collect') return (st !== 'delivered' ? '<button class="btn" data-a="dlSet" data-id="' + s.id + '" data-v="delivered">' + ic('check') + 'Mark collected</button>' : '') + '<button class="btn" data-a="dlEdit" data-id="' + s.id + '">' + ic('edit') + 'Update delivery</button>';
  return rd + (st === 'to_send' ? '<button class="btn" data-a="dlSet" data-id="' + s.id + '" data-v="sent">' + ic('ship') + 'Mark sent</button>' : '') +
    (st !== 'delivered' ? '<button class="btn" data-a="dlSet" data-id="' + s.id + '" data-v="delivered">' + ic('check') + 'Mark delivered</button>' : '') +
    '<button class="btn" data-a="dlEdit" data-id="' + s.id + '">' + ic('edit') + 'Update delivery</button>';
}
async function saveDelivery(saleId, patch) {
  const cur = byId('sales', saleId); const d = Object.assign({}, cur.delivery, patch); const now = new Date().toISOString();
  if (d.status !== 'to_send' && !d.sentAt) d.sentAt = now;
  if (d.status === 'delivered' && !d.deliveredAt) d.deliveredAt = now;
  const ok = await save('sales', Object.assign({}, cur, { delivery: Object.assign(KC.cleanDelivery(d), KC.tripsOf(cur).length ? { trips: cur.delivery.trips } : {}), delivered: d.status !== 'to_send' }));
  if (ok) { refreshSheets(); scheduleRender(); }
  return ok;
}
A.dlSet = (el) => {
  const s = byId('sales', el.dataset.id); const v = el.dataset.v; const x = K.C.saleX[s.id] || {};
  const blk = KC.handOverBlock(s, x.balance, v);
  if (blk) { toast(blk, true); if (can('payments')) A.addPay({ dataset: { id: s.id } }); return; }
  return saveDelivery(s.id, { status: v }).then((ok) => ok && toast(s.delivery.mode === 'collect' ? 'Marked as collected' : v === 'sent' ? 'Marked as sent' : 'Marked as delivered'));
};
A.dlEdit = (el) => {
  const s = byId('sales', el.dataset.id); const d = Object.assign({ payer: 'client_us', status: 'to_send' }, JSON.parse(JSON.stringify(s.delivery || { mode: 'pickup' }))); d.later = d.mode === 'pickup' && !s.delivered;
  const sh = openSheet({ title: 'Delivery · ' + s.no, body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="dlSave">Save delivery</button>' });
  sh._dl = { d, cu: s.customerId ? byId('customers', s.customerId) : null, sale: s, edit: true };
  setSheetBody(sh, '<div class="col">' + deliveryFields(sh._dl) + '<div class="grid2">' + field('Status', sel('dlStatus', KC.DELIVERY_STATUSES, d.status || 'to_send')) + field('Agency receipt / tracking no.', inp('dlTrack', d.trackingNo, 'placeholder="Optional"')) + '</div>' + field('Notes', inp('dlNotes', d.notes)) + '</div>');
  dlSay(sh);
  $('#dlSave', sh).onclick = async () => {
    const v = formVals(sh); const r = readDelivery(Object.assign({}, d, { status: v.dlStatus, trackingNo: v.dlTrack, notes: v.dlNotes })); if (r.error) return toast(r.error, true);
    if (r.delivery.mode === 'pickup') { const cur = byId('sales', s.id); if (await save('sales', Object.assign({}, cur, { delivery: { mode: 'pickup' }, delivered: !d.later }))) { closeSheet(); refreshSheets(); scheduleRender(); } return; }
    const blk = KC.handOverBlock({ delivery: r.delivery }, (K.C.saleX[s.id] || {}).balance, r.delivery.status); if (blk) return toast(blk, true);
    if (await saveDelivery(s.id, r.delivery)) { closeSheet(); toast('Delivery updated'); }
  };
};

/* ================= ONLINE ORDERS (sent by clients from the public shop page) ================= */
const ORDER_ST = { new: '<span class="badge warn">New — to price</span>', quoted: '<span class="badge info">Priced · waiting for customer</span>', done: '<span class="badge ok">Sold</span>', rejected: '<span class="badge">Rejected</span>' };
/** The order as priced by us (quote), or as sent by the customer. */
const orderLines = (o) => (o.quote && o.quote.lines) || o.lines || [];
const orderTotal = (o) => o.quote ? num(o.quote.total) : num(o.subtotal);
const newOrders = () => (K.raw.orders || []).filter((o) => o.status === 'new');
const orderItems = (o) => (o.lines || []).map((l) => l.name + ' ×' + l.qty).join(', ');
function ordersTable(list) {
  const dl = (o) => (o.delivery && o.delivery.mode !== 'pickup' ? o.delivery : null);
  return dataTable({
    id: 'orderList', rows: list, noun: 'order', empty: '<div class="big">🛍️</div>No online orders yet. Share your shop link (Settings → Online shop).',
    rowAttr: (o) => ' data-a="openOrder" data-id="' + o.id + '"', rowClass: (o) => o.status === 'rejected' ? 'cx' : '',
    cols: [
      { k: 'at', label: 'Received', core: true, v: (o) => o.createdAt || '', html: (o) => esc(fmtDT(o.createdAt)) },
      { k: 'no', label: 'Order no.', core: true, v: (o) => o.no, html: (o) => '<b>' + esc(o.no) + '</b>' },
      { k: 'cust', label: 'Client', core: true, v: (o) => (o.customer || {}).name || '' },
      { k: 'phone', label: 'Phone', core: true, v: (o) => (o.customer || {}).phone || '' },
      { k: 'items', label: 'Items', wrap: true, v: orderItems },
      { k: 'qty', label: 'Qty', num: true, v: (o) => (o.lines || []).reduce((a, l) => a + num(l.qty), 0) },
      { k: 'total', label: 'Shop prices', money: true, v: (o) => num(o.subtotal) },
      { k: 'quote', label: 'To pay', core: true, money: true, cls: 'b', v: (o) => orderTotal(o), html: (o) => o.quote ? fmt(o.quote.total) : '<span class="faint">' + fmt(o.subtotal) + '</span>', total: (rows) => fmt(dtSum(rows, (o) => o.status === 'rejected' ? 0 : orderTotal(o))) },
      { k: 'mode', label: 'Delivery', core: true, v: (o) => KC.deliveryModeLabel((o.delivery || {}).mode || 'pickup').replace(/ \(.*\)/, '') },
      { k: 'dest', label: 'Town / area', v: (o) => dl(o) ? dl(o).destination : '' },
      { k: 'agency', label: 'Agency', v: (o) => dl(o) ? dl(o).agency : '' },
      { k: 'rname', label: 'Recipient', v: (o) => dl(o) ? dl(o).recipientName : '' },
      { k: 'rphone', label: 'Recipient phone', v: (o) => dl(o) ? dl(o).recipientPhone : '', cls: 'mut' },
      { k: 'note', label: 'Note', wrap: true, v: (o) => o.note || '', cls: 'mut' },
      { k: 'status', label: 'Status', core: true, v: (o) => o.status, html: (o) => ORDER_ST[o.status] || esc(o.status) },
      { k: 'sale', label: 'Sale', v: (o) => o.saleNo || '' },
      { k: 'by', label: 'Handled by', v: (o) => o.handledBy || '', cls: 'mut' },
    ],
  });
}
VIEWS.orders = {
  render() {
    const tab = K.ui.ordTab || 'new'; const all = (K.raw.orders || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const quoted = all.filter((o) => o.status === 'quoted');
    const list = tab === 'new' ? all.filter((o) => o.status === 'new') : tab === 'quoted' ? quoted : all;
    const link = S().shopEnabled && (S().shopSlug || S().shopId) ? shopLink() : '';
    return '<div class="kpis mb">' + kpi('To price', fmt(newOrders().length), 'new orders from the shop') + kpi('Waiting for customer', fmt(quoted.length), quoted.length ? F(quoted.reduce((a, o) => a + orderTotal(o), 0)) + ' to collect' : 'priced and sent') + kpi('Sold', fmt(all.filter((o) => o.status === 'done').length), 'turned into sales') + '</div>' +
      shopLinkCard() + (!link && !can('settings') ? '<div class="alert mb">The online shop is off. Ask the owner to turn it on in Settings.</div>' : '') +
      '<div class="chips mb">' + [['new', 'To price'], ['quoted', 'Waiting for customer'], ['all', 'All orders']].map(([k, l]) => '<button class="chip' + (tab === k ? ' on' : '') + '" data-a="ordTab" data-v="' + k + '">' + l + '</button>').join('') + '</div>' + ordersTable(list);
  },
};
A.ordTab = (el) => { K.ui.ordTab = el.dataset.v; render(true); };
/* An order from the shop is the customer's draft: we set our prices (and the delivery fee), send the total to the
 * customer, and turn it into a sale once they pay. */
A.openOrder = (el) => {
  const id = el.dataset.id; const sh = openSheet({ title: 'Order', body: '', wide: true, foot: '<span></span>' });
  sh._refresh = () => {
    const o = byId('orders', id); if (!o) return closeSheet(); const c = o.customer || {}; const d = o.delivery || { mode: 'pickup' };
    $('.sh h2', sh).textContent = 'Order ' + o.no;
    const open = (o.status === 'new' || o.status === 'quoted') && can('sell');
    const q = o.quote || {}; const fee0 = q.deliveryFee ?? '';
    sh._draft = { lines: orderLines(o).map((l) => ({ productId: l.productId, name: l.name, qty: num(l.qty), unitPrice: num(l.unitPrice), shopPrice: num(l.shopPrice ?? (o.lines || []).find((x) => x.productId === l.productId)?.unitPrice ?? l.unitPrice) })), deliveryFee: fee0, note: q.note || '' };
    const row = (l, v) => v ? '<div class="row between small cl"><span class="muted">' + l + '</span><span class="b" style="text-align:right">' + esc(v) + '</span></div>' : '';
    const steps = [['Received', true], ['Priced & sent', o.status === 'quoted' || o.status === 'done'], ['Paid & sold', o.status === 'done']];
    const ours = KC.OUR_DELIVERY.includes(d.mode); const rule = KC.deliveryRule(d);
    setSheetBody(sh, '<div class="row between wrap mb"><div><div class="b" style="font-size:14.5px">' + esc(c.name) + '</div><div class="tiny muted">' + esc(c.phone) + ' · received ' + esc(fmtDT(o.createdAt)) + '</div></div>' + (ORDER_ST[o.status] || '') + '</div>' +
      (o.status !== 'rejected' ? '<ol class="oq-steps">' + steps.map(([l, on], i) => '<li class="' + (on ? 'done' : '') + '"><span>' + (on ? ic('check', 'sm') : i + 1) + '</span>' + l + '</li>').join('') + '</ol>' : '') +
      (open ? '<div class="alert info mb">' + ic('lock', 'sm') + ' These items are reserved for this customer: nobody else can buy them. They leave the stock only when the order is paid and becomes a sale. Rejecting the order frees them.</div>' : '') +
      '<div class="oq-tw"><table class="oq-t"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Shop price</th><th class="r">Your price</th><th class="r">Total</th><th class="r">' + (open ? 'Free for this order' : 'In stock') + '</th></tr></thead><tbody>' +
        sh._draft.lines.map((l, i) => { const av = orderFree(l.productId, o.id); return '<tr data-ql="' + i + '"><td><span class="oq-n">' + esc(l.name) + '</span></td>' +
          '<td class="r">' + (open ? '<input class="inp oq-in" inputmode="numeric" data-qf="qty" value="' + l.qty + '" aria-label="Quantity">' : fmt(l.qty)) + '</td>' +
          '<td class="r faint">' + fmt(l.shopPrice) + '</td>' +
          '<td class="r">' + (open ? '<input class="inp oq-in oq-price" inputmode="numeric" data-qf="unitPrice" value="' + l.unitPrice + '" aria-label="Your price for ' + esc(l.name) + '">' : '<b>' + fmt(l.unitPrice) + '</b>') + '</td>' +
          '<td class="r b" data-qt="' + i + '">' + fmt(l.qty * l.unitPrice) + '</td><td class="r' + (av < l.qty ? ' neg-t' : '') + '">' + fmt(av) + '</td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<div class="oq-foot"><div class="oq-left">' +
        '<div class="oq-l">Delivery</div><div class="oq-box">' + row('How', KC.deliveryModeLabel(d.mode)) + row('Town / area', d.destination) + row('Agency', d.agency) + row('Address', d.address) + row(d.mode === 'collect' ? 'Person collecting' : 'Recipient', d.recipientName) + row(d.mode === 'collect' ? 'Their phone' : 'Recipient phone', d.recipientPhone) + row('Payment', rule ? rule.text : 'Pays at the shop') + '</div>' +
        (o.note ? '<div class="oq-l mt">Customer note</div><div class="oq-box">' + esc(o.note) + '</div>' : '') +
        (open ? '<label class="f mt">Note to the customer · optional<input class="inp" id="oqNote" value="' + esc(sh._draft.note) + '" placeholder="e.g. Only 1 left of the charger, price includes the case"></label>' : q.note ? '<div class="oq-l mt">Our note</div><div class="oq-box">' + esc(q.note) + '</div>' : '') +
      '</div><div class="oq-tot">' +
        '<div class="row between"><span>Items</span><b id="oqItems"></b></div>' +
        (ours ? '<div class="row between"><span>Delivery fee</span>' + (open ? '<span class="in-unit oq-fee"><input class="inp" id="oqFee" inputmode="numeric" value="' + esc(fee0) + '" placeholder="0"><span>' + esc(baseSym()) + '</span></span>' : '<b>' + F(q.deliveryFee || 0) + '</b>') + '</div>' : '') +
        '<div class="row between oq-grand"><b>Total to pay</b><b id="oqTotal"></b></div>' +
        (q.at ? '<div class="hint">Priced by ' + esc(q.by || '—') + ' · ' + esc(fmtDT(q.at)) + (q.sentAt ? ' · sent ' + esc(fmtDT(q.sentAt)) : '') + '</div>' : '') +
      '</div></div>' +
      (o.rejectReason ? '<div class="alert mt">Rejected: ' + esc(o.rejectReason) + '</div>' : '') +
      (o.saleId && byId('sales', o.saleId) ? '<button class="btn mt" data-a="openSale" data-id="' + o.saleId + '">' + ic('sales') + 'Open sale ' + esc(o.saleNo || '') + '</button>' : '') +
      '');
    $('.sf', sh).innerHTML = (open ? '<button class="btn" data-a="oqSave" data-id="' + o.id + '">Save prices</button><button class="btn wa-btn" data-a="oqSend" data-id="' + o.id + '">' + ic('wa', 'sm') + 'Send to customer</button><button class="btn pri" data-a="orderToSale" data-id="' + o.id + '">' + ic('sell') + 'Customer paid · create sale</button>' : '') +
        (c.phone ? '<a class="btn ghost" href="tel:' + esc(String(c.phone).replace(/\s/g, '')) + '">Call</a>' : '') +
        (open ? '<button class="btn danger ghost" data-a="orderReject" data-id="' + o.id + '">' + ic('x') + 'Reject</button>' : '') + '';
    $('.sf', sh).classList.toggle('hide', !$('.sf', sh).innerHTML.trim());
    oqTotals(sh);
  };
  sh.addEventListener('input', (e) => {
    const t = e.target; const tr = t.closest('tr[data-ql]');
    if (tr && t.dataset.qf) { const l = sh._draft.lines[+tr.dataset.ql]; l[t.dataset.qf] = Math.max(0, num(t.value)); $('[data-qt="' + tr.dataset.ql + '"]', sh).textContent = fmt(l.qty * l.unitPrice); }
    if (t.id === 'oqFee') sh._draft.deliveryFee = t.value; if (t.id === 'oqNote') sh._draft.note = t.value;
    oqTotals(sh);
  });
  sh._refresh();
};
function oqSum(dr) { const items = dr.lines.reduce((a, l) => a + num(l.qty) * num(l.unitPrice), 0); const fee = Math.max(0, num(dr.deliveryFee)); return { items, fee, total: items + fee }; }
function oqTotals(sh) { const t = oqSum(sh._draft); const i = $('#oqItems', sh); if (i) i.textContent = F(t.items); const g = $('#oqTotal', sh); if (g) g.textContent = F(t.total); }
/** units this order may have: free stock plus what it already holds (other unpaid orders' units excluded) */
const orderFree = (pid, oid) => { const px = K.C.prodX[pid]; if (!px) return 0; const others = px.heldBy.filter((h) => h.orderId !== oid).reduce((a, h) => a + num(h.qty), 0); return Math.max(0, num(px.available) - others); };
/** Save our prices on the order (status: priced, waiting for the customer). Returns the saved order or null. */
async function saveQuote(o, sh, sent) {
  const dr = sh._draft; const lines = dr.lines.filter((l) => num(l.qty) > 0);
  if (!lines.length) { toast('Keep at least one item (or reject the order)', true); return null; }
  if (lines.some((l) => !(num(l.unitPrice) > 0))) { toast('Type a price for every item', true); return null; }
  const short = lines.find((l) => Math.floor(num(l.qty)) > orderFree(l.productId, o.id) + 1e-9); // the order holds what it asks for: no more than is free
  if (short) { toast(short.name + ': only ' + fmtQ(orderFree(short.productId, o.id)) + ' free (the rest is sold or held by other orders)', true); return null; }
  const t = oqSum(Object.assign({}, dr, { lines }));
  const quote = { lines: lines.map((l) => ({ productId: l.productId, name: l.name, qty: Math.floor(num(l.qty)), unitPrice: Math.round(num(l.unitPrice)), shopPrice: num(l.shopPrice) })), deliveryFee: KC.OUR_DELIVERY.includes((o.delivery || {}).mode) ? Math.round(t.fee) : 0, note: String(dr.note || '').trim().slice(0, 300), itemsTotal: Math.round(t.items), total: Math.round(t.items + (KC.OUR_DELIVERY.includes((o.delivery || {}).mode) ? t.fee : 0)), by: K.me.name || K.info.userLabel || '', at: new Date().toISOString(), sentAt: sent ? new Date().toISOString() : ((o.quote || {}).sentAt || '') };
  const next = Object.assign({}, o, { quote, status: 'quoted' });
  return (await save('orders', next)) ? next : null;
}
/** The priced order as a WhatsApp message: items, delivery fee, total, when to pay, how to pay. */
function quoteText(o) {
  const q = o.quote; const c = o.customer || {}; const d = o.delivery || { mode: 'pickup' }; const rule = KC.deliveryRule(d);
  const momo = (S().momoAccounts || []).map((a) => a.method + ' ' + a.number).join(' · ');
  return 'Hello ' + (c.name || '') + ', here is the price for your order ' + o.no + ' at ' + S().businessName + ':\n' +
    q.lines.map((l) => '• ' + l.name + ' × ' + l.qty + ' — ' + F(l.qty * l.unitPrice)).join('\n') +
    (q.deliveryFee ? '\nDelivery (' + KC.deliveryModeLabel(d.mode).replace(/ \(.*\)/, '') + (d.destination ? ' → ' + d.destination : '') + '): ' + F(q.deliveryFee) : '') +
    '\n\nTotal to pay: ' + F(q.total) +
    '\n' + (rule ? (rule.key === 'before_pickup' ? 'Please pay in full before your delivery person comes to collect.' : rule.key === 'before' ? 'Please pay in full before we send it.' : 'You can pay before or when it is delivered.') : 'You can pay when you collect at the shop.') +
    (momo ? '\nPay by ' + momo : '') + (q.note ? '\n\n' + q.note : '') + '\n\nThank you!';
}
A.oqSave = async (el) => { const sh = el.closest('.scrim'); const o = byId('orders', el.dataset.id); if (await saveQuote(o, sh, false)) { refreshSheets(); scheduleRender(); toast('Prices saved — send them to the customer'); } };
A.oqSend = async (el) => {
  const sh = el.closest('.scrim'); const o = byId('orders', el.dataset.id); const c = o.customer || {};
  const wa = phoneWA(c.whatsapp || c.phone); if (!wa) return toast('This customer has no phone number', true);
  const win = window.open('about:blank', '_blank'); // opened now, so the browser does not block it
  const saved = await saveQuote(o, sh, true); if (!saved) { if (win) win.close(); return; }
  const url = 'https://wa.me/' + wa + '?text=' + encodeURIComponent(quoteText(saved));
  if (win) win.location.href = url; else location.href = url;
  refreshSheets(); scheduleRender(); toast('Price sent — waiting for the customer to pay');
};
/** Load an order into the cart with OUR prices and delivery fee, so the sale is completed when the customer pays. */
A.orderToSale = async (el) => {
  let o = byId('orders', el.dataset.id); if (!o) return;
  const sh = el.closest && el.closest('.scrim');
  if (sh && sh._draft && (o.status === 'new' || o.status === 'quoted')) { const saved = await saveQuote(o, sh, false); if (!saved) return; o = saved; }
  if (K.cart.lines.length && K.cart.orderId !== o.id && !(await confirmBox('Your current cart will be replaced by this order. Continue?', 'Replace cart'))) return;
  const c = o.customer || {}; const digits = (p) => String(p || '').replace(/\D/g, '').slice(-9);
  let cu = K.raw.customers.find((x) => digits(x.phone) && digits(x.phone) === digits(c.phone));
  if (!cu) { cu = { id: uid('c_'), name: c.name, phone: c.phone, whatsapp: c.whatsapp || c.phone, city: c.city || '', type: 'Retail', source: 'Online shop' }; if (!(await save('customers', cu))) return; }
  const q = o.quote;
  K.cart = { lines: orderLines(o).map((l) => ({ productId: l.productId, name: l.name, qty: num(l.qty), unitPrice: num(l.unitPrice), manual: true })), customerId: cu.id, editingId: null, discount: 0, orderId: o.id, src: 'WA',
    delivery: o.delivery && o.delivery.mode !== 'pickup' ? Object.assign({}, o.delivery, { fee: q ? num(q.deliveryFee) : 0, payer: 'client_us', status: 'to_send' }) : { mode: 'pickup', payer: 'client_us', status: 'to_send' } };
  saveCart(); while (K.sheets.length) closeSheet(); A.newSale();
  toast('Order ' + o.no + ' is in the cart with your prices — take the payment and complete the sale');
};
A.orderReject = async (el) => {
  const o = byId('orders', el.dataset.id); if (!o) return;
  const why = await askReason('Reject order ' + o.no + '?', ['Out of stock', 'Client not reachable', 'Duplicate order', 'Client cancelled', 'Other'], 'Reject order'); if (why === null) return;
  if (await save('orders', Object.assign({}, o, { status: 'rejected', rejectReason: why, handledBy: K.me.name || '', handledAt: new Date().toISOString() }))) { refreshSheets(); scheduleRender(); toast('Order rejected'); }
};
const shopLink = () => location.origin + '/s/' + (S().shopSlug || S().shopId);
const shopOn = () => !!S().shopEnabled && !!(S().shopSlug || S().shopId);
const shopLinkShort = () => location.host + '/s/' + (S().shopSlug || S().shopId);
/** Store & Brocan: the customer shop link (like the bar's customer menu) — open, copy, share, QR poster; or open the shop in one tap */
function shopLinkCard() {
  if (!has('onlineShop') || (typeof isResto === 'function' && isResto()) || K.info.mode !== 'saas') return '';
  if (!(can('sell') || can('payments') || can('settings'))) return '';
  const n = KC.shopCatalog(K.raw, K.C).length;
  if (!shopOn()) return can('settings') ? '<div class="shop-link mb"><div class="lbl">Customer shop</div><div class="row between wrap" style="gap:12px"><span>Put what you have in stock online. Customers search, filter by category and price, fill a basket and order from their phone. <b>' + fmt(n) + '</b> ' + (n === 1 ? 'item is' : 'items are') + ' ready to show.</span><button class="btn pri" data-a="shopQuickOn">' + ic('sell', 'sm') + 'Open my online shop</button></div></div>' : '';
  const link = shopLink();
  return '<div class="shop-link mb"><div class="lbl">Customer shop ' + infoTip('Customers open this link, search and filter what is in stock, add to their basket and order with their delivery details. Orders arrive in Online orders for you to confirm. Costs are never shown.', 'About the customer shop') + '</div><div class="shop-url">' + esc(shopLinkShort()) + '</div>' +
    '<div class="hint mt">' + fmt(n) + ' ' + (n === 1 ? 'item' : 'items') + ' online: in stock with a price. Photos, prices and descriptions come from Stock.</div><div class="shop-acts">' +
    '<a class="btn sm" target="_blank" rel="noopener" href="' + esc(link) + '">' + ic('sell', 'sm') + 'Open shop</a><button class="btn sm" data-a="shopCopy">' + ic('copy', 'sm') + 'Copy link</button>' +
    '<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent('Shop online at ' + S().businessName + ': ' + link) + '">' + ic('wa', 'sm') + 'Share</a>' +
    '<button class="btn sm" data-a="qrShopPrint">' + ic('dl', 'sm') + 'QR poster</button>' + (can('settings') ? '<button class="btn sm ghost" data-a="shopSettings">' + ic('edit', 'sm') + 'Address & message</button>' : '') + '</div></div>';
}
A.shopCopy = () => copyText(shopLink());
/** open the shop with the business name as its address (the next free one if taken) */
A.shopQuickOn = async () => {
  const s = S(); let slug = KC.shopSlugify(s.shopSlug || s.businessName) || 'my-shop'; if (KC.shopSlugError(slug)) slug = KC.shopSlugify(slug + '-shop');
  try { const r = await K.store.req('GET', '/api/shop-address?slug=' + encodeURIComponent(slug)); if (!r.available && slug !== s.shopSlug) slug = r.suggestion || slug; } catch (e) { /* the server checks again when it saves */ }
  if (await saveSettings({ shopEnabled: true, shopId: s.shopId || newShopKey(), shopSlug: slug })) { toast('Your online shop is open — share the link'); render(true); }
};
A.shopSettings = () => { location.hash = '#settings'; setTimeout(() => { const el = document.getElementById('set-shop'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 400); };
/* one big QR code for the shop — for the counter, the door, a flyer */
A.qrShopPrint = async () => {
  try { await loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'); } catch (e) { return toast(e.message, true); }
  const q = qrcode(0, 'M'); q.addData(shopLink()); q.make();
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the QR code', true);
  w.document.write('<!doctype html><meta charset="utf-8"><title>' + esc(tr('Shop QR')) + '</title><style>body{font-family:system-ui;margin:0;display:grid;place-items:center;min-height:100vh;text-align:center}.b{font-size:28px;font-weight:700}.s{font-size:18px;color:#444;margin-top:8px}img{width:320px;height:320px;margin-top:16px}.u{font-size:13px;color:#777;margin-top:8px}</style><div><div class="b">' + esc(S().businessName) + '</div><img src="' + q.createDataURL(8, 8) + '" alt=""><div class="s">' + esc(tr('Scan to shop online and order from your phone')) + '</div><div class="u">' + esc(shopLinkShort()) + '</div></div><script>setTimeout(()=>print(),300)<\/script>');
  w.document.close();
};
