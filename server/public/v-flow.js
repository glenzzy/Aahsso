/* Aahsso — the 4-phase flow: Buy → Ship → Receive → Sell.
 * Every purchase starts in Buy, waits there until it is put in a shipment (Ship), is received in Cameroon
 * (customs, unloading, preparing — Receive) and then sold (Sell). Goods bought in Cameroon go straight to stock. */

const PHASES = [
  ['buy', 'Buy', 'buy'], ['ship', 'Ship', 'ship'], ['receive', 'Receive', 'check'], ['sell', 'Sell', 'sell'],
];
const shipsIn = (phase) => K.raw.shipments.filter((s) => KC.shipPhase(s.status) === phase && shipAtPlace(s));
const waitingLots = () => K.raw.lots.filter((l) => (K.C.lotX[l.id] || {}).stage === 'us' && lotAtPlace(l));
function phaseNumbers() {
  const waitU = waitingLots().reduce((a, l) => a + num(l.qty), 0);
  const ship = shipsIn('ship'), rec = shipsIn('receive');
  const stockU = K.raw.products.reduce((a, p) => a + stockHere(p.id), 0); // at the place picked at the top
  return {
    buy: waitU ? fmt(waitU) + ' unit' + (waitU === 1 ? '' : 's') + ' to ship' : 'Record purchases',
    ship: ship.length ? ship.length + ' shipment' + (ship.length === 1 ? '' : 's') + ' on the way' : 'Nothing on the way',
    receive: rec.length ? rec.length + ' to receive' : 'Nothing to receive',
    sell: fmt(stockU) + ' in stock',
  };
}
/** The flow strip: 1 Buy › 2 Ship › 3 Receive › 4 Sell, with what is waiting at each step. */
function phaseHead(cur, big) {
  const n = phaseNumbers(); const ci = PHASES.findIndex((p) => p[0] === cur);
  const items = PHASES.filter((p) => navOk(p[0]));
  if (items.length < 2) return '';
  return '<nav class="phases' + (big ? ' big' : '') + '" aria-label="Business flow">' + items.map((p) => {
    const i = PHASES.indexOf(p);
    return '<a class="ph' + (i === ci ? ' on' : '') + (ci >= 0 && i < ci ? ' done' : '') + '" href="#' + p[0] + '"' + (i === ci ? ' aria-current="page"' : '') + '><span class="ph-n">' + (items.indexOf(p) + 1) + '</span><span class="ph-t"><b>' + p[1] + '</b><span>' + esc(n[p[0]]) + '</span></span></a>';
  }).join('') + '</nav>';
}

/* ================= 1 · BUY ================= */
VIEWS.buy = {
  render() {
    const q = (K.ui.buyQ || '').toLowerCase(); const f = K.ui.buyF || 'all';
    const here = K.raw.lots.filter(lotAtPlace); // with several places: the purchases for the place picked at the top
    const lots = here.filter((l) => f === 'all' || K.C.lotX[l.id].stage === f);
    let groups = purchaseGroups(lots);
    const words = q.trim().split(/\s+/).filter(Boolean);
    // a seller, receipt or txn ID keeps the whole purchase; an item, Product ID or batch keeps just its lines
    const gText = (g) => [g.vendor, g.po, g.txnId, g.source, g.first.vendorPhone].concat(g.bill ? (g.bill.payments || []).map((p) => p.ref) : []).filter(Boolean).join(' ').toLowerCase();
    const lText = (l) => { const p = byId('products', l.productId) || {}; return [p.name, p.code, p.category, p.subcategory, l.vendor, l.poNumber, l.lotNumber, lotBatch(l), l.shipmentId ? shipName(l.shipmentId) : ''].filter(Boolean).join(' ').toLowerCase(); };
    if (words.length) groups = purchaseGroups(groups.flatMap((g) => { const gt = gText(g); return g.lots.filter((l) => { const t = gt + ' ' + lText(l); return words.every((w) => t.includes(w)); }); }));
    K._buyGroups = groups;
    const m = monthStr(); const mLots = here.filter((l) => !l.opening && (l.purchaseDate || '').slice(0, 7) === m); // starting stock was not bought this month
    const spent = mLots.reduce((a, l) => a + K.C.lotX[l.id].paidX * num(l.qty), 0), tax = mLots.reduce((a, l) => a + K.C.lotX[l.id].taxX * num(l.qty), 0);
    const owed = purchaseGroups(here).reduce((a, g) => a + (g.bx && g.bill.status !== 'cancelled' ? Math.max(0, g.bx.balanceX) : 0), 0);
    const wait = waitingLots(); const waitU = wait.reduce((a, l) => a + num(l.qty), 0);
    if (isStore()) { // Aahsso Store: what you bought, what you owe, and the list — nothing to ship
      const nMonth = purchaseGroups(mLots).length;
      return '<div class="kpis mb2">' + kpi('Bought this month', F(spent), nMonth + ' purchase' + (nMonth === 1 ? '' : 's') + (tax ? ' · tax ' + fmt(tax) : '')) + kpi('Owed to suppliers', F(owed), 'unpaid or part paid') + '</div>' +
        puqBanner() + '<div class="toolbar mb"><button class="btn pri" data-a="newPurchase">' + ic('plus') + 'New purchase</button>' + (K.info && K.info.receiptScan && has('receiptScan') ? '<button class="btn" data-a="scanPurchase">' + ic('cam') + 'Scan a receipt</button>' : '') + (typeof isResto === 'function' && isResto() ? '<button class="btn" data-a="buyDrinks">' + ic('glass') + 'Buy drinks</button>' + (typeof hasStation === 'function' && hasStation('kitchen') ? '<button class="btn" data-a="buyIngredients">' + ic('chef') + 'Buy ingredients</button>' : '') : '') +
          '<div class="search grow">' + ic('search') + '<input class="inp" placeholder="Search supplier, item, receipt or txn ID" value="' + esc(K.ui.buyQ || '') + '" data-i="buyQ" type="search" autocomplete="off"></div>' +
          (can('purchases') ? '<button class="btn ghost" data-a="tplShare" title="The Excel sheet to fill, and a link to send to whoever does your buying">' + ic('dl') + 'Template</button><button class="btn ghost" data-a="rpScan" title="Find items on more than one line and purchases entered twice">' + ic('check') + 'Check for repeats</button>' : '') + (can('export') ? '<button class="btn ghost" data-a="exportPurch" title="Download as Excel">' + ic('dl') + 'Excel</button>' : '') + '</div>' +
        buyBySeg() + buyList(groups);
    }
    const nMonth = purchaseGroups(mLots).length; const nOwe = purchaseGroups(here).filter((g) => g.bx && g.bill.status !== 'cancelled' && g.bx.balanceX > 0.5).length;
    const ship = here.filter((l) => K.C.lotX[l.id].stage === 'transit').reduce((a, l) => a + num(l.qty), 0);
    const cnt = (k) => here.filter((l) => k === 'all' || K.C.lotX[l.id].stage === k).length;
    const ghost = (can('purchases') ? '<button class="btn ghost" data-a="tplShare" title="The Excel sheet to fill, and a link to send to whoever does your buying">' + ic('dl') + tr('Template') + '</button><button class="btn ghost" data-a="rpScan" title="Find items on more than one line and purchases entered twice">' + ic('check') + tr('Check for repeats') + '</button>' : '') + (can('export') ? '<button class="btn ghost" data-a="exportPurch" title="Download as Excel">' + ic('dl') + 'Excel</button>' : '');
    return '<div class="row wrap between mb st-top"><div class="row wrap gap6"><button class="btn pri" data-a="newPurchase">' + ic('plus') + tr('New purchase') + '</button>' + (K.info && K.info.receiptScan && has('receiptScan') ? '<button class="btn" data-a="scanPurchase">' + ic('cam') + tr('Scan a receipt') + '</button>' : '') + '</div>' + (ghost ? '<div class="row wrap gap6">' + ghost + '</div>' : '') + '</div>' +
      '<div class="kpis mb2">' + kpi(tr('Bought this month'), F(spent), fmt(nMonth) + ' ' + tr(nMonth === 1 ? 'purchase' : 'purchases') + (tax ? ' · ' + tr('tax') + ' ' + F(tax) : '')) +
        kpi(tr('Owed to sellers'), F(owed), nOwe ? fmt(nOwe) + ' ' + tr(nOwe === 1 ? 'purchase not fully paid' : 'purchases not fully paid') : tr('all paid')) +
        kpi(tr('Waiting to ship'), fmt(waitU) + ' <span class="hint">' + tr('units') + '</span>', waitU && can('containers') ? '<a href="#ship">' + tr('Put them in a container') + ' →</a>' : tr('bought, not shipped yet')) +
        kpi(tr('Shipping'), fmt(ship) + ' <span class="hint">' + tr('units') + '</span>', hasAny('receive') ? '<a href="#receive">' + tr('On the way or arrived') + ' →</a>' : tr('on the way or arrived')) + '</div>' +
      puqBanner() +
      '<section class="card"><div class="home-card-h"><h2>' + tr('Purchases') + '</h2><span class="hint">' + fmt(purchaseGroups(here).length) + ' ' + tr('purchases') + ' · ' + fmt(here.length) + ' ' + tr('lines') + '</span></div>' +
        '<div class="pad row wrap between ship-tools"><div class="chips">' + [['all', 'All'], ['us', 'Waiting to ship'], ['transit', 'Shipping'], ['warehouse', 'In stock']].map(([k, l]) => '<button class="chip' + (f === k ? ' on' : '') + '" data-a="buyF" data-v="' + k + '">' + tr(l) + ' <span class="chip-n">' + fmt(cnt(k)) + '</span></button>').join('') + '</div>' + buyBySeg(true) + '</div>' +
        '<div class="pad row wrap ship-tools"><div class="search grow">' + ic('search') + '<input class="inp" placeholder="' + esc(tr('Search seller, item, Product ID, batch, receipt or txn ID…')) + '" value="' + esc(K.ui.buyQ || '') + '" data-i="buyQ" type="search" autocomplete="off"></div></div>' +
        buyList(groups) + '<div class="hint pad">' + tr('Tap a purchase to open it: its items, payment, receipt and where each line is now.') + '</div></section>';
  },
};

/* ----- New purchase: seller, items (with tax shared over them), payment ----- */
const defCat = () => (catOpts().includes('Food & Snacks') ? 'Food & Snacks' : catOpts()[0] || 'Other');
/** Bar & Resto: is this purchase line a kitchen ingredient? (its own choice, else the item's, else: on the ingredients list) */
function puKitchen(r) {
  if (r.kitchen !== undefined && r.kitchen !== '') return !!r.kitchen;
  const p = r.name && K.raw.products.find((x) => !x.archived && x.name.toLowerCase() === String(r.name).trim().toLowerCase());
  if (p) return KC.kitchenOnly(p);
  return typeof Drinks !== 'undefined' && Drinks.ready() && Drinks.byName(r.name) ? false : typeof Ingredients !== 'undefined' && !!Ingredients.byName(r.name);
}
A.puUse = (el) => { const sh = puSheet(el); const r = sh._rows[+el.dataset.i]; r.kitchen = el.dataset.v === 'kitchen'; sh._draw(); };
/** the item already in stock with this name */
const puKnown = (r) => r && r.name && K.raw.products.find((x) => x.name.toLowerCase() === r.name.trim().toLowerCase()) || null;
/** Store: the unit picker beside the quantity (your units + the item's own) */
function puUnitSel(r) {
  const p = puKnown(r); const cur = r.unit || (p ? uName(p) : 'piece'); const l = unitChoices(cur).concat(p ? Object.keys(p.unitEq || {}) : []);
  const seen = new Set(); return '<select class="inp pu-us" data-f="unit" aria-label="Unit" translate="no">' + l.filter((n) => { const k = KC.uomKey(n); if (seen.has(k)) return false; seen.add(k); return true; }).map((n) => '<option' + (KC.uomKey(n) === KC.uomKey(cur) ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>';
}
/** the unit the item is counted in, in stock: its own once it exists; an ingredient from the list: the list's (rice: kg);
 *  a new kitchen ingredient bought in a sized container (a bag of 50 kg): what the container holds; else the unit bought in */
function puBase(r) {
  const p = puKnown(r); if (p) return uName(p);
  if (r.dk && /^ING-/.test(r.dk) && r.unitName) return r.unitName;
  const u = r.unit || 'piece';
  if (typeof isResto === 'function' && isResto() && puKitchen(r)) { let n = u; for (let i = 0; i < 5; i++) { const d = KC.unitsOf(S()).find((x) => KC.uomKey(x.name) === KC.uomKey(n)); if (!d || !(num(d.eq) > 0) || !d.of) break; n = d.of; } return n; }
  return u;
}
/** kg ↔ g, litre ↔ mL: always the same, nothing to ask */
const puFixed = (r) => KC.isStdUnit(r.unit) && KC.isStdUnit(puBase(r)) && KC.uomFactor(r.unit, puBase(r), S()) > 0; // kg of palm oil (in litres): asked
/** bought in another unit than the stock one, and its size is the buyer's to say ("1 bag = 25 kg") */
const puAskEq = (r) => !r.perCase && !(num(r.packOf) > 1) && !!r.unit && KC.uomKey(r.unit) !== KC.uomKey(puBase(r)) && !puFixed(r);
/** how many of the stock unit in one of the line's unit: 1 (same), a number, or null (no size known) */
function puUnitFactor(r) {
  const b = puBase(r); if (!r.unit || KC.uomKey(r.unit) === KC.uomKey(b)) return 1;
  if (num(r.eq) > 0 && !puFixed(r)) return num(r.eq); // the size typed on this line
  return KC.uomFactor(r.unit, b, S(), puKnown(r) || { unit: b });
}
/** beside the unit: "1 bag = [25] kg" when the size is the buyer's to say */
function puEqHTML(r) {
  if (!puAskEq(r)) return '<div class="pu-eq" data-out="eq"></div>';
  const f = puUnitFactor(r); const b = puBase(r);
  return '<label class="pu-eqin" translate="no">1 ' + esc(r.unit) + ' =<input class="inp r" data-f="eq" inputmode="decimal" value="' + esc(r.eq || (f ? String(Math.round(f * 1000) / 1000) : '')) + '" placeholder="?" aria-label="How many ' + esc(b) + ' in one ' + esc(r.unit) + '">' + esc(b) + '</label><div class="pu-eq" data-out="eq"></div>';
}
/** what goes into stock: "→ 50 kg in stock · 720 per kg" */
function puEqText(r, cur) {
  if (r.perCase || num(r.packOf) > 1 || !r.unit) return '';
  const b = puBase(r); if (KC.uomKey(r.unit) === KC.uomKey(b)) return '';
  const f = puUnitFactor(r); if (!f) return 'Type the size';
  const q = num(r.qty); if (!(q > 0)) return '';
  const n = q * f; const c = num(r.unitCost) > 0 ? num(r.unitCost) / f : 0;
  return '→ ' + fmtQ(n) + ' ' + KC.uomPlural(b, n) + ' in stock' + (c ? ' · ' + money(c >= 10 ? Math.round(c) : Math.round(c * 100) / 100, cur) + ' per ' + b : '');
}
/** part quantities allowed: weighed / measured, or bought in another unit */
const puDec = (r) => { const p = puKnown(r); const u = r.unit || (p ? uName(p) : 'piece'); return KC.uomDecimal(u, S()) || (p && KC.uomDecimal(uName(p), S())) || puUnitFactor(r) !== 1; };
/** the selling price shown greyed when the box is empty: the item's current price, else price paid + your markup */
function puSellHint(r) {
  const p = r.name && K.raw.products.find((x) => x.name.toLowerCase() === r.name.trim().toLowerCase());
  if (p && K.C.prodX[p.id] && K.C.prodX[p.id].priceMax > 0) return 'Now ' + fmt(KC.uomAutoPrice(K.C.prodX[p.id].priceMax, puUnitFactor(r) || 1, S()));
  const pack = Math.max(1, Math.floor(num(r.packOf) || 1)); const c = num(r.unitCost) / pack;
  return c > 0 ? 'Auto ' + fmt(Math.ceil(c * (1 + num(S().defaultMarkup) / 100) / (num(S().roundTo) || 1)) * (num(S().roundTo) || 1)) : 'Auto';
}
const puRow = (o) => Object.assign({ brand: '', model: '', taxPct: '', check: '', hint: '', dk: '', perCase: 0, packName: '', unitName: '', name: '', category: defCat(), subcategory: '', qty: '1', unitCost: '', weight: '', condition: 'New', working: 'Working', regularPrice: '', sellPrice: '', packOf: '1', expiry: '', barcode: '', reservedFor: '', notes: '', unit: '', size: null, sizeUnit: '', photo: null, open: false, src: null, taxFix: null, fixKey: '' }, o || {}); // src: its own receipt (seller, date, no.) when several receipts are one purchase
const SELLER_SUP_TYPE = { Store: 'Store / wholesaler', Online: 'Store / wholesaler', Auction: 'Auction (B-Stock…)', 'Local (Cameroon)': 'Store / wholesaler' };
A.newPurchase = () => purchaseForm();

/* ----- Bar & Resto: buying drinks. Picked from the Cameroon drinks list (or typed), beer, soft drinks, water… are bought
   by the crate or case: "3 crates of 12" → 36 bottles in stock, at the crate price ÷ 12 each. Any row can switch to bottles. ----- */
const CASE_CATS = ['Beer', 'Cider & RTD', 'Soft Drinks', 'Malt Drinks', 'Water', 'Energy Drinks', 'Juices'];
const plural3 = (w, n) => (n === 1 ? w : /(s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's');
/** a purchase row becomes a catalog drink: how it is packed, and bought by the crate when that is the custom */
/** a catalog item by its code: a drink (from the drinks list) or an ingredient (ING-…) */
const catItem = (sku) => (/^ING-/.test(sku || '') ? Ingredients.bySku(sku) : typeof Drinks !== 'undefined' ? Drinks.bySku(sku) : null);
function puDrink(r, d, keepBy) {
  if (/^ING-/.test(d.sku)) { // an ingredient: counted by its unit (kg, bunch, cube…); eggs bought by the tray
    Object.assign(r, { dk: d.sku, perCase: d.pack ? d.pack.size : 0, packName: d.pack ? d.pack.name : '', unitName: d.unit, unit: d.unit, category: d.cat, subcategory: '', kitchen: true });
    if (!keepBy) r.packOf = d.pack && d.pack.default ? String(d.pack.size) : '1';
    r.hint = ''; return r;
  }
  Object.assign(r, { kitchen: false, dk: d.sku, perCase: d.perCase > 1 ? d.perCase : 0, packName: d.returnable ? 'crate' : 'case', unitName: d.pack === 'Can' ? 'can' : d.pack === 'Carton' ? 'carton' : 'bottle', category: d.cat, subcategory: d.sub || '' });
  if (!keepBy) r.packOf = r.perCase && CASE_CATS.includes(d.cat) ? String(r.perCase) : '1';
  r.hint = d.cost && seeCost() ? '≈ ' + fmt(d.cost * Math.max(1, num(r.packOf))) : '';
  return r;
}
A.buyDrinks = () => Drinks.picker({
  title: 'Buy drinks', many: true, prices: ['none'],
  note: (d) => { const n = Drinks.inStock(d); return n ? n + ' in stock' : Drinks.productOf(d) ? 'Out of stock' : ''; },
  action: (n) => (n ? 'Buy ' + n + ' drink' + (n === 1 ? '' : 's') : 'Choose drinks'),
  onOwn: (q) => setTimeout(() => purchaseForm({ rows: [{ name: q }] }), 0),
  onPick: (list) => { setTimeout(() => purchaseForm({ rows: list.map((d) => puDrink(puRow({ name: d.name, qty: '' }), d)) }), 0); },
});
/** Bar & Resto kitchens: buy what you cook with, from the Cameroon ingredients list (anything missing: type it) */
A.buyIngredients = () => Ingredients.picker({
  title: 'Buy ingredients', many: true,
  note: (d) => { const n = Ingredients.inStock(d); return n ? fmt(n) + ' ' + d.unit + ' in stock' : Ingredients.productOf(d) ? 'Out of stock' : ''; },
  action: (n) => (n ? 'Buy ' + n + ' ingredient' + (n === 1 ? '' : 's') : 'Choose ingredients'),
  onOwn: (q) => setTimeout(() => purchaseForm({ rows: [{ name: q, unit: 'kg', kitchen: true }] }), 0),
  onPick: (list) => { setTimeout(() => purchaseForm({ rows: list.map((d) => puDrink(puRow({ name: d.name, qty: '' }), d)) }), 0); },
});
/** from the menu ("Buy it first"): the picker over the menu closes, Buy drinks opens */
A.dkBuy = () => { closeSheet(); setTimeout(A.buyDrinks, 0); };
/** a row bought by the crate ↔ by the bottle: quantity and price follow, the total stays the same */
A.puBy = (el) => {
  const sh = puSheet(el); const r = sh._rows[+el.dataset.i]; const pc = r.perCase; if (!pc) return;
  const toPack = el.dataset.v === 'pack'; if (toPack === num(r.packOf) > 1) return;
  const q = num(r.qty), c = r.unitCost === '' ? '' : num(r.unitCost);
  if (toPack) { r.packOf = String(pc); r.qty = q && q % pc === 0 ? String(q / pc) : q ? String(Math.ceil(q / pc)) : r.qty; if (c !== '') r.unitCost = String(Math.round(c * pc)); }
  else { r.packOf = '1'; r.qty = q ? String(q * pc) : r.qty; if (c !== '') r.unitCost = String(Math.round(c / pc * 100) / 100); }
  const d = catItem(r.dk); if (d) puDrink(r, d, true); sh._draw();
};
/* Where it was bought decides the money: abroad = that country's money (or the one chosen), at home = the main currency. */
const PU_WHERE = {
  abroad: { methods: (c) => ['Cash', 'Credit card', 'Bank transfer'].concat(c === 'US' ? ['Zelle / US bank'] : []).concat(['Other']) },
  local: { methods: () => ['Cash', 'MTN MoMo', 'Orange Money', 'Credit card', 'Bank transfer'] },
};
/** the money of a country you buy in (US dollars when the app does not know it) */
const puCurOf = (c) => { const k = KC.currencyFor(c); return KC.CURRENCIES.some((x) => x[0] === k) ? k : 'USD'; };
/** the country to suggest: the business's first, else the one of the last purchase abroad ('' = the person chooses) */
function puCountry0() {
  const mine = KC.buyCountriesOf(S()); if (mine.length) return mine[0];
  const l = K.raw.lots.filter((x) => !x.inWarehouse && x.currency && x.currency !== baseCode()).sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''))[0];
  const c = l ? l.buyCountry || KC.countryOfCurrency(l.currency) : '';
  return c && c !== KC.homeCountry(S()) && KC.COUNTRY_INFO[c] ? c : '';
}
/** the rate of a money in the main currency, 0 when nobody set it (the app would otherwise count 1 for 1) */
const puRateSet = (c) => { const S0 = S(); return c === baseCode() ? 1 : num((S0.fxRates || {})[c]) || (c === 'USD' && num(S0.fxRate)) || (c === 'EUR' && ['XAF', 'XOF'].includes(baseCode()) && 655.957) || 0; };
/** "1 ¥ = 85 FCFA · change", or how to set a rate the app does not have */
function puRateText(c) {
  if (!c || c === baseCode()) return '';
  const known = puRateSet(c);
  return known ? '1 ' + esc(curSym(c)) + ' = ' + fmt(known) + ' ' + esc(baseSym()) + ' · <a href="#settings">change</a>' : '<a href="#settings">Set the exchange rate</a> to see totals in ' + esc(baseSym());
}
/** Sellers you bought from before (newest first), plus the usual US stores; the ones that fit "where" come first. */
function puSellers(where) {
  const m = new Map();
  K.raw.lots.slice().sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || '')).forEach((l) => {
    const n = (l.vendor || '').trim(); if (!n || m.has(n.toLowerCase())) return;
    m.set(n.toLowerCase(), { name: n, type: l.sourceType || '', phone: l.vendorPhone || '', local: l.sourceType === 'Local (Cameroon)' || !!l.inWarehouse || (l.currency || 'USD') === baseCode() });
  });
  if (isStore()) K.raw.suppliers.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((s) => { const k = supKey(s.name); if (k && !m.has(k)) m.set(k, { name: s.name.trim(), type: 'Local (Cameroon)', phone: s.phone || '', local: true }); });
  (S().vendors || []).forEach((n) => { if (!m.has(n.toLowerCase())) m.set(n.toLowerCase(), { name: n, type: /b-?stock/i.test(n) ? 'Auction' : 'Store', phone: '', local: false }); });
  const all = [...m.values()]; const fits = (v) => (where === 'local') === v.local;
  const out = all.filter(fits).concat(all.filter((v) => !fits(v)));
  if (isStore()) { const i = out.findIndex((v) => v.name.trim().toLowerCase() === 'market'); if (i > 0) out.unshift(out.splice(i, 1)[0]); } // Market first: the quick pick
  return out;
}
function purchaseForm(pre) {
  const names = [...new Set(K.raw.products.map((p) => p.name))];
  // Bar & Resto: drinks from the catalog are suggested too (added to the list once it has loaded)
  if (typeof isResto === 'function' && isResto()) Drinks.load().catch(() => {}); // the drinks list, for the item suggestions
  const c0 = puCountry0(); const home = KC.homeCountry(S());
  const curChoice = (v) => KC.CURRENCIES.map((c) => '<option value="' + c[0] + '"' + (c[0] === v ? ' selected' : '') + '>' + c[0] + (c[1] && c[1] !== c[0] ? ' · ' + esc(c[1]) : '') + '</option>').join('');
  const whereCard = (w, flag, title, sub) => '<button type="button" class="pu-wc' + (w === 'abroad' ? ' on' : '') + '" data-a="puWhere" data-v="' + w + '" aria-pressed="' + (w === 'abroad') + '" title="' + esc(sub) + '"><span class="pu-flag" aria-hidden="true">' + flag + '</span><b>' + title + '</b></button>';
  const st = isStore(); const who = st ? 'supplier' : 'seller'; const Who = st ? 'Supplier' : 'Seller'; // Aahsso Store: bought locally, in your money, straight to stock
  const sh = openSheet({
    title: 'New purchase', wide: true,
    body: '' +
      // where & seller
      '<section class="pu-sec" id="puHead">' +
        // where it was bought: a small switch (it decides the money: $ abroad, local money at home), the dollar rate beside it
        (st ? '' : '<div class="pu-top"><div class="pu-where2" role="group" aria-label="Where did you buy?">' + whereCard('abroad', flagOf(c0), 'Abroad', 'Bought in another country: it waits there until it is shipped') + whereCard('local', flagOf(home), esc(countryName(home) || 'Here') + ' · ' + esc(baseSym()), 'Prices in ' + esc(baseSym()) + ', goes straight to stock') + '</div>' +
          '<div class="pu-ab" id="puAb"><select class="inp" name="buyCountry" id="puCtry" aria-label="Country you bought in">' + buyCountryOpts(c0) + '</select><select class="inp" name="currency" id="puCur" aria-label="Prices in">' + curChoice(puCurOf(c0)) + '</select><span class="pu-rate hint" id="puRate">' + puRateText(puCurOf(c0)) + '</span></div></div>') +
        '<input type="hidden" name="where" value="abroad">' + (st ? '<input type="hidden" name="currency" id="puCur" value="' + esc(baseCode()) + '"><div class="hide" id="puRate"></div>' : '') +
        '<div class="pu-seller pu-nosel hide' + (st ? ' pu-st' : '') + '"><div class="hide"><select class="inp" name="vendorPick" id="puSeller" tabindex="-1" aria-hidden="true"></select></div>' + (st ? '<input type="hidden" name="sourceType" id="puSrc" value="Local (Cameroon)">' : field('Bought from', sel('sourceType', KC.SOURCE_TYPES, 'Store', 'id="puSrc"'))) + '<div class="hide">' + inp('purchaseDate', todayStr(), 'type="date" tabindex="-1" aria-hidden="true"') + '</div>' + field('Receipt no.', inp('poNumber', '', 'placeholder="Optional"')) + '</div>' +
        '<div class="pu-step hide" id="puStep" aria-live="polite"></div><div class="hint pu-mix hide" id="puMix"></div>' +
        '<div class="hide"><div class="pu-newsel hide" id="puNewSel"><div class="grid2">' + field('New ' + who + ' name', inp('vendor', '', 'placeholder="' + (st ? 'e.g. Mama Ngono, Santa Lucia Akwa' : 'e.g. Mama Ngono, Costco Houston') + '" autocomplete="off"')) + field(Who + ' phone', inp('vendorPhone', '', 'inputmode="tel" placeholder="Optional"')) + '</div></div></div>' +
        '<details class="pu-extra"><summary>Not collected yet?</summary><div class="pu-extra-b">' +
          field('Collected from the ' + who + '?', sel('puCollected', [['yes', 'Yes, we have the goods'], ['no', 'No — pick up later']], 'yes')) + '</div></details></section>' +
      // items
      '<section class="pu-sec"><div class="pu-h2"><h3 class="pu-t3">Items</h3><div class="row gap6">' + (K.info && K.info.receiptScan && has('receiptScan') ? '<button type="button" class="btn sm" data-a="puScan">' + ic('cam', 'sm') + 'Scan receipt</button>' : '') + '<button type="button" class="btn sm ghost" data-a="puImport">' + ic('up', 'sm') + 'Import Excel</button><button type="button" class="btn sm ghost" data-a="tplShare">' + ic('dl', 'sm') + 'Template</button></div></div>' +
        '<div class="pu-tw"><table class="t pu-t2' + (st ? ' pu-st' : '') + '"><thead id="puThead"><tr><th>Item</th><th>Qty</th>' + (st ? '<th>Unit</th>' : '') + '<th title="Units you will sell for each one bought (e.g. a carton of 24)">Pack of</th>' + (st ? '' : '<th>Weight each (kg)</th>') + '<th id="puPriceH">Price each</th>' + (st ? '<th title="What you sell one unit for — the same selling price as in Stock, the till and price labels">Selling price (' + esc(baseSym()) + ')</th>' : '') + '<th class="r pu-thtax" id="puTaxH">Tax</th><th class="r" title="Price × quantity + the line\'s tax">Total</th><th></th></tr></thead><tbody id="puRows"></tbody></table></div>' +
        '<div class="pu-under"><button type="button" class="btn sm" data-a="puAdd">' + ic('plus', 'sm') + 'Add item</button>' +
          '<div class="pu-taxrow"><span class="pu-tl">Tax</span><input class="inp" id="puTax" inputmode="decimal" placeholder="0.00" autocomplete="off" aria-label="Tax"><span class="seg sm" id="puTaxMode"><button type="button" data-a="puTaxMode" data-v="pct">%</button><button type="button" class="on" data-a="puTaxMode" data-v="amt" id="puTaxCur">$</button></span><span class="money pu-taxv" id="puTaxV"></span></div></div>' +
        '<div class="hint pu-taxhint" id="puTaxHint"></div>' +
        '<div id="puSpread" class="pu-spread hide"><span class="hint">Paid one price for the items without a price?</span><input class="inp" id="puLot" inputmode="decimal" placeholder="Total paid"><button type="button" class="btn sm" data-a="puSpread">Spread it</button></div></section>' +
      '',
    foot: '<div class="pu-fsum"><div class="pu-fs1"><span id="puCount">No items yet</span><span class="pu-fwt hide"> · <span id="puWt"></span></span><span class="pu-ftax hide"> · tax <span class="money" id="puTaxF"></span></span><span class="hide money" id="puSub"></span></div>' +
      '<div class="pu-fs2"><span class="pu-fl">Total</span><b class="money" id="puGrand"></b><span class="pu-local" id="puLocal"></span></div></div>' +
      '<button class="btn pu-cancel" data-a="sheetClose">Cancel</button><button class="btn pri" id="puSave">Review &amp; pay</button>',
  });
  { const f = sh.querySelector('.sf'); if (f) f.classList.add('pu-f'); }
  sh._sticky = true; // a click outside never throws the purchase away
  sh._confirmClose = async () => {
    const n = sh._rows.filter((r) => r.name.trim()).length; if (!n) return true;
    if (sh._queued) return confirmBox('Stop here? This receipt is not saved yet. It and the other receipts of the file wait for you — tap Continue on the Buy page to carry on.', 'Stop here');
    return confirmBox('Close this purchase? The ' + n + ' item line' + (n === 1 ? '' : 's') + ' in it are not saved.', 'Close without saving', true);
  };
  sh._rows = pre && pre.rows && pre.rows.length ? pre.rows.map((r) => puRow(r)) : [puRow()]; sh._taxMode = 'amt'; sh._paid = 'paid'; sh._where = 'abroad';
  const cur = () => $('#puCur', sh).value;
  const lineVal = (r) => num(r.qty) * num(r.unitCost);
  // a line's own tax: the exact amount from the file while its quantity, price and rate are unchanged, else its rate
  const rowTax = (r) => (r.taxFix != null && r.fixKey === [r.qty, num(r.unitCost), r.taxPct || '0'].join('|') ? r.taxFix : Math.round(lineVal(r) * num(r.taxPct)) / 100);
  const lineTax = () => sh._rows.some((r) => r.taxPct !== '' && r.taxPct !== undefined); // each line its own rate (from an imported receipt)
  sh._lineTax = lineTax;
  const sums = () => {
    const sub = sh._rows.reduce((a, r) => a + lineVal(r), 0);
    if (lineTax()) { const shares = sh._rows.map(rowTax); const tax = Math.round(shares.reduce((a, x) => a + x, 0) * 100) / 100; return { sub, tax, total: Math.round((sub + tax) * 100) / 100, shares }; }
    const tv = num($('#puTax', sh).value);
    const tax = sh._taxMode === 'pct' ? Math.round(sub * tv) / 100 : tv;
    return { sub, tax, total: Math.round((sub + tax) * 100) / 100, shares: KC.allocTax(sh._rows.map((r) => ({ unitCost: num(r.unitCost), qty: num(r.qty) })), tax) };
  };
  const m = (v) => money(v, cur());
  const totals = () => {
    const s = sums();
    const fx0 = cur() === baseCode() ? 1 : KC.rateOf(S(), cur());
    $$('#puRows tr[data-r]', sh).forEach((tr) => { const i = +tr.dataset.r, r = sh._rows[i]; const uo = $('[data-out=units]', tr); if (uo) { const n = Math.floor(num(r.qty)) * Math.max(1, Math.floor(num(r.packOf) || 1)); const full = num(r.packOf) > 1 && n ? fmt(num(r.qty)) + ' ' + plural3(r.packName, num(r.qty)) + ' = ' + fmt(n) + ' ' + plural3(r.unitName, n) + ' in stock' : r.perCase && n ? fmt(n) + ' ' + plural3(r.unitName, n) + ' (not ' + plural3(r.packName, 2) + ')' : ''; uo.textContent = num(r.packOf) > 1 && n ? '= ' + fmt(n) + ' ' + plural3(r.unitName, n) : full; uo.title = full; } $('[data-out=total]', tr).textContent = lineVal(r) ? m(lineVal(r) + (s.shares[i] || 0)) : '—'; /* with the line's tax */ { const eo = $('[data-out=eq]', tr); if (eo) eo.textContent = puEqText(r, cur()); } { const ta = $('[data-f=taxAmt]', tr); if (ta && document.activeElement !== ta) ta.value = s.shares[i] ? String(Math.round(s.shares[i] * 100) / 100) : ''; $('[data-out=tax]', tr).textContent = ta ? (lineVal(r) && s.shares[i] ? (Math.round((s.shares[i] || 0) / lineVal(r) * 1e4) / 100) + '%' : '') : s.shares[i] ? m(s.shares[i]) : '—'; } /* its share of the receipt tax, by cost */ const cb = $('#puRows tr[data-c="' + i + '"] [data-out=cost]', sh); if (cb) cb.innerHTML = puCostHTML(r, s.shares[i] || 0, cur(), fx0); });
    const wt = sh._rows.reduce((a, r) => a + num(r.qty) * num(r.weight), 0); const we = $('#puWt', sh); if (we) { we.textContent = wt ? fmtKg(wt) : '—'; we.parentNode.classList.toggle('hide', !wt); }
    const rate = s.sub ? s.tax / s.sub * 100 : 0;
    $('#puSub', sh).textContent = m(s.sub); $('#puTaxV', sh).textContent = m(s.tax); $('#puGrand', sh).textContent = m(s.total);
    const fx = cur() === baseCode() ? 1 : KC.rateOf(S(), cur());
    $('#puLocal', sh).textContent = cur() !== baseCode() && s.total && fx && puRateSet(cur()) ? '≈ ' + F(s.total * fx) : '';
    const lt = lineTax(); { const t = $('#puTax', sh); if (lt && document.activeElement !== t) t.value = !s.tax ? '' : sh._taxMode === 'pct' ? String(Math.round(rate * 100) / 100) : String(Math.round(s.tax * 100) / 100); } // the lines' taxes added up
    $('#puTaxHint', sh).textContent = lt ? 'The lines\' taxes added up · type here to share one tax over all the lines' : s.tax && s.sub ? (sh._taxMode === 'pct' ? '' : (Math.round(rate * 100) / 100) + '% · ') + 'shared over the items by value' : '';
    $('#puPriceH', sh).textContent = 'Price each (' + curSym(cur()) + ')'; $('#puTaxH', sh).textContent = tr('Tax') + ' (' + curSym(cur()) + ')'; $$('#puRows td.pu-ltax', sh).forEach((td) => (td.dataset.l = tr('Tax') + ' (' + curSym(cur()) + ')')); /* the phone label too */ $$('#puRows td.pu-p', sh).forEach((td) => (td.dataset.l = td.dataset.l.replace(/ \([^()]*\)$/, '') + ' (' + curSym(cur()) + ')')); $('#puTaxCur', sh).textContent = curSym(cur()); // the phone label follows the money too
    $$('#puRows [data-unit]', sh).forEach((u) => (u.textContent = u.dataset.per || '')); // a crate / bottle row: "/crate"; the money is in the column title only
    $('#puSpread', sh).classList.toggle('hide', !(sh._rows.length > 1 && sh._rows.some((r) => r.name && r.unitCost === '')));
    const nIt = sh._rows.filter((r) => r.name.trim() || num(r.unitCost)).length;
    const nQ = sh._rows.filter((r) => r.name.trim() || num(r.unitCost)).reduce((a, r) => a + Math.floor(num(r.qty)), 0); // the Quantity column added up (as in the file's receipts list)
    $('#puCount', sh).textContent = nIt ? nIt + ' line' + (nIt === 1 ? '' : 's') + ' · ' + fmt(nQ) + ' item' + (nQ === 1 ? '' : 's') : 'No items yet';
    $('#puTaxF', sh).textContent = m(s.tax); $('.pu-ftax', sh).classList.toggle('hide', !s.tax);
    $('#puSave', sh).textContent = 'Review & pay';
    const pa = $('#payAmount', sh); if (pa) { pa.dataset.def = s.total; pa.placeholder = s.total ? fmt(s.total) : 'Total of the receipt'; if (sh._paid === 'paid') pa.value = ''; syncPayCharges(sh); }
  };
  const rs = typeof isResto === 'function' && isResto(); // Bar & Resto: drinks — no condition, working, shelf price or client
  const byPack = (r) => !!r.perCase && num(r.packOf) > 1;
  const byHtml = (r, i) => !r.perCase ? '' : '<div class="pu-by ' + (byPack(r) ? 'is-pk' : 'is-un') + '"><div class="seg sm" role="group" aria-label="Bought by"><button type="button"' + (byPack(r) ? ' class="on"' : '') + ' data-a="puBy" data-i="' + i + '" data-v="pack" aria-pressed="' + byPack(r) + '">' + esc(r.packName[0].toUpperCase() + r.packName.slice(1)) + 's of ' + r.perCase + '</button><button type="button"' + (byPack(r) ? '' : ' class="on"') + ' data-a="puBy" data-i="' + i + '" data-v="unit" aria-pressed="' + !byPack(r) + '">' + esc(r.unitName[0].toUpperCase() + r.unitName.slice(1)) + 's</button></div><span class="pu-units" data-out="units"></span></div>';
  const qtyL = (r) => (r.perCase ? (byPack(r) ? r.packName[0].toUpperCase() + r.packName.slice(1) + 's' : r.unitName[0].toUpperCase() + r.unitName.slice(1) + 's') : r.unitName ? 'Qty (' + r.unitName + ')' : 'Qty');
  const priceL = (r) => (r.perCase ? 'Price per ' + (byPack(r) ? r.packName : r.unitName) : r.unitName ? 'Price per ' + r.unitName : 'Price each');
  // crates / bottles: the coloured toggle, "3 crates = 36 bottles in stock" and "/crate" on the price say it (no tag in the narrow quantity box)
  const unitTag = (r) => (!r.perCase && r.unitName && !/^(bottle|can|carton)$/.test(r.unitName) ? '<span class="pu-u">' + esc(r.unitName) + '</span>' : ''); // kg, bunch, cube…
  const perTag = (r) => (r.perCase ? '/' + (byPack(r) ? r.packName : r.unitName) : '');
  // the item's photo: a small button right beside the name (its thumbnail once chosen)
  const phUrl = (r) => { if (!r.photo) return ''; if (r._phFor !== r.photo) { if (r._phUrl) URL.revokeObjectURL(r._phUrl); r._phUrl = URL.createObjectURL(r.photo); r._phFor = r.photo; } return r._phUrl; };
  const phBtn = (r, i) => !has('photos') ? '' : '<button type="button" class="pu-phb' + (r.photo ? ' has' : '') + '" data-a="puPhoto" data-i="' + i + '" title="' + (r.photo ? 'Change the photo' : 'Add a photo') + '" aria-label="' + (r.photo ? 'Change the photo' : 'Add a photo') + '">' + (r.photo ? '<img src="' + phUrl(r) + '" alt="">' : ic('cam', 'sm')) + '</button>';
  const rowHtml = (r, i) => '<tr data-r="' + i + '"' + (r.perCase ? ' class="pu-dk"' : '') + '><td class="pu-item"><div class="pu-iw"><div class="pu-nm">' + phBtn(r, i) + '<input class="inp" data-f="name" value="' + esc(r.name) + '" placeholder="' + (typeof isResto === 'function' && isResto() ? 'Search a drink or item' : 'Item name') + '" autocomplete="off" autocapitalize="words" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="Item"></div>' + byHtml(r, i) +
      (rs && r.name ? '<button type="button" class="pu-kit' + (puKitchen(r) ? ' on' : '') + '" data-a="puUse" data-i="' + i + '" data-v="' + (puKitchen(r) ? 'sale' : 'kitchen') + '" title="Tap to change">' + (puKitchen(r) ? '🍳 Ingredient' : '🏷 For sale') + '</button>' : '') +
      (r.brand || r.model ? '<div class="pu-bm">' + esc([r.brand, r.model].filter(Boolean).join(' · ')) + '</div>' : '') +
      (r.check ? '<div class="pu-check" title="' + esc(r.check) + '">⚠ Check: ' + esc([...new Set((r.check.match(/\[([^\]]+)\]/g) || []).map((x) => x.slice(1, -1)))].join(', ') || 'see notes') + '</div>' : '') + '</div></td>' + srcHtml(r) +
    '<td class="pu-q" data-l="' + qtyL(r) + '"><div class="pu-qw' + (!st && unitTag(r) ? ' has-u' : '') + '"><input class="inp r" data-f="qty" inputmode="decimal" value="' + esc(r.qty) + '" placeholder="' + (r.perCase || r.unitName ? '0' : '') + '" aria-label="' + qtyL(r) + '">' + (st ? '' : unitTag(r)) + '</div></td>' +
    (st ? '<td class="pu-un" data-l="Unit">' + puUnitSel(r) + puEqHTML(r) + '</td>' : '') +
    '<td class="pu-pk" data-l="Pack of">' + (r.perCase ? '<span class="faint">—</span>' : '<input class="inp r" data-f="packOf" inputmode="numeric" value="' + esc(r.packOf) + '" placeholder="1" aria-label="Pack of" title="Units you will sell for each one bought (e.g. a carton of 24)">') + '</td>' +
    (st ? '' : '<td class="pu-w" data-l="Weight each (kg)"><input class="inp r" data-f="weight" inputmode="decimal" value="' + esc(r.weight) + '" placeholder="0" aria-label="Weight of one item in kg"></td>') +
    '<td class="pu-p" data-l="' + priceL(r) + ' (' + esc(curSym(cur())) + ')"><div class="in-unit"><input class="inp r" data-f="unitCost" inputmode="decimal" value="' + esc(r.unitCost) + '" placeholder="' + esc(r.hint || '0') + '" aria-label="' + priceL(r) + '"><span data-unit data-per="' + esc(perTag(r)) + '">' + esc(perTag(r)) + '</span></div></td>' +
    (st ? '<td class="pu-sp" data-l="Selling price (' + esc(baseSym()) + ')"><input class="inp r" data-f="sellPrice" inputmode="decimal" value="' + esc(r.sellPrice) + '" placeholder="' + esc(puSellHint(r)) + '" aria-label="Selling price each" title="What you sell one unit for. Leave empty to use your markup."></td>' : '') +
    '<td class="r pu-ltax" data-l="Tax"><div class="pu-txw"><input class="inp r pu-txa" data-f="taxAmt" inputmode="decimal" value="' + (lineTax() && rowTax(r) ? esc(String(Math.round(rowTax(r) * 100) / 100)) : '') + '" placeholder="0.00" aria-label="Tax"><span class="money" data-out="tax"></span></div></td>' +
    '<td class="r pu-ltot" data-l="Total"><b class="money" data-out="total">—</b></td>' +
    '<td class="nowrap r"><button type="button" class="icon-btn' + (r.open ? ' on' : '') + '" data-a="puMore" data-i="' + i + '" title="Category, condition, expiry, barcode, photo…" aria-label="Item details">' + ic('more', 'sm') + '</button><button type="button" class="icon-btn" data-a="puRm" data-i="' + i + '" aria-label="Remove item">' + ic('x', 'sm') + '</button></td></tr>' +
    '<tr class="pu-cost' + (r.open ? ' show' : '') + '" data-c="' + i + '"><td colspan="' + nCols() + '"><div class="pu-cb" data-out="cost"></div></td></tr>' +
    (r.open ? '<tr class="pu-more" data-m="' + i + '"><td colspan="' + nCols() + '"><div class="grid4">' +
      field('Brand', '<input class="inp" data-f="brand" value="' + esc(r.brand || '') + '" placeholder="e.g. Samsung, Nutella" autocomplete="off">') + field('Model', '<input class="inp" data-f="model" value="' + esc(r.model || '') + '" placeholder="e.g. Galaxy A15, UN55" autocomplete="off">') +
      field('Category', sel('cat_' + i, catOpts().includes(r.category) || !r.category ? catOpts() : [r.category].concat(catOpts()), r.category, 'data-f="category"')) + (rs ? '' : field('Condition', sel('cond_' + i, KC.CONDITIONS, r.condition, 'data-f="condition"'))) + (st ? '' : field('Working?', sel('work_' + i, KC.WORKING, r.working, 'data-f="working"'))) +
      (rs ? '' : field('Shelf price each', '<input class="inp" data-f="regularPrice" inputmode="decimal" value="' + esc(r.regularPrice) + '" placeholder="Optional">')) + field('Expiry date', '<input class="inp" type="date" data-f="expiry" value="' + esc(r.expiry) + '">') + field('Barcode', '<input class="inp" data-f="barcode" value="' + esc(r.barcode) + '" placeholder="Optional">') +
      (rs ? '' : field('Bought for a client?', sel('res_' + i, custOpts(), r.reservedFor, 'data-f="reservedFor"'))) +
      '</div>' + (rs ? '<div class="pu-use mt"><span class="lbl">Used for</span><div class="seg sm" role="group" aria-label="Used for"><button type="button" data-a="puUse" data-i="' + i + '" data-v="sale"' + (puKitchen(r) ? '' : ' class="on"') + '>Selling (menu / bar)</button><button type="button" data-a="puUse" data-i="' + i + '" data-v="kitchen"' + (puKitchen(r) ? ' class="on"' : '') + '>Kitchen ingredient</button></div><span class="hint">' + (puKitchen(r) ? 'Stays in the kitchen for cooking — never sold on its own or put on the menu.' : 'Can be put on the menu and sold.') + '</span></div>' : '') +
      '<div class="row mt wrap"><input class="inp grow" data-f="notes" value="' + esc(r.notes) + '" placeholder="Notes (optional)" aria-label="Notes"></div></td></tr>' : '');
  // every line has its own supplier and date (a new line: those of the line above): typed by hand or imported
  const srcCols = () => true;
  const nCols = () => (st ? 9 : 8) + (srcCols() ? (st ? 3 : 4) : 0);
  const manyPo = () => new Set(sh._rows.map((r) => String((r.src || {}).poNumber || ''))).size > 1; // lines from several receipts: each shows its receipt no.
  const supList = () => sh._supList || (sh._supList = puSellers(sh._where).filter((x) => !st || x.local).map((x) => x.name));
  const supPick = (r) => {
    const v = (r.src || {}).vendor || ''; const list = supList(); const known = list.find((n) => n.toLowerCase() === v.toLowerCase());
    const tip = ' title="' + esc(v + ((r.src || {}).poNumber && manyPo() ? ' · ' + tr('receipt') + ' ' + r.src.poNumber : '')) + '" aria-label="' + tr('Supplier') + '"';
    if (r._newSup) return '<input class="inp" data-f="srcVendor" value="" placeholder="' + esc(tr('New supplier name')) + '" autocomplete="off"' + tip + '>';
    return '<select class="inp' + (v ? '' : ' pu-nosup') + '" data-f="srcPick"' + tip + '><option value="">' + esc(tr('Choose…')) + '</option>' + (v && !known ? '<option value="' + esc(v) + '" selected>' + esc(v) + ' · ' + tr('new') + '</option>' : '') + list.map((n) => '<option value="' + esc(n) + '"' + (known === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '<option value="__new">+ ' + tr('New supplier…') + '</option></select>';
  };
  // the line's date: the same kind of list — the dates of this purchase and today, or any other day
  // no date at the top: a line without its own date is on the file's date (or today) — the hidden default
  const topDate = () => ($('[name=purchaseDate]', sh) || {}).value || todayStr();
  const lineDate = (r) => (r.src || {}).purchaseDate || topDate();
  const dateList = () => sh._dateList || (sh._dateList = [...new Set(sh._rows.map(lineDate).concat(todayStr()))].sort().reverse());
  const datePick = (r) => {
    const v = lineDate(r);
    if (r._pickDate) return '<input class="inp" type="date" data-f="srcDate" value="' + esc(v) + '" aria-label="' + tr('Date') + '">';
    return '<select class="inp" data-f="srcDatePick" aria-label="' + tr('Date') + '">' + dateList().map((d) => '<option value="' + d + '"' + (d === v ? ' selected' : '') + '>' + esc(fmtDate(d)) + '</option>').join('') + '<option value="__pick">' + esc(tr('Pick a date…')) + '</option></select>';
  };
  // where it was bought (store, online, auction…) and the receipt no.: on the line too; a line without its own = the file's (or the usual)
  const topSrc = () => ($('#puSrc', sh) || {}).value || 'Store';
  const lineSrc = (r) => (r.src || {}).sourceType || topSrc();
  const lineRcpt = (r) => { const v = (r.src || {}).poNumber; return v != null && v !== '' ? String(v) : ($('[name=poNumber]', sh) || {}).value || ''; };
  const fromPick = (r) => sel('', KC.SOURCE_TYPES, lineSrc(r), 'data-f="srcFrom" aria-label="' + tr('Bought from') + '"');
  const srcHtml = (r) => !srcCols() ? '' : '<td class="pu-sup" data-l="' + tr('Supplier') + '">' + supPick(r) + '</td><td class="pu-dt" data-l="' + tr('Date') + '">' + datePick(r) + '</td>' +
    (st ? '' : '<td class="pu-from" data-l="' + tr('Bought from') + '">' + fromPick(r) + '</td>') +
    '<td class="pu-rc" data-l="' + tr('Receipt no.') + '"><input class="inp" data-f="srcPo" value="' + esc(lineRcpt(r)) + '" placeholder="' + esc(tr('Optional')) + '" autocomplete="off" aria-label="' + tr('Receipt no.') + '"></td>';
  const headHtml = () => '<tr><th>Item</th>' + (srcCols() ? '<th>' + tr('Supplier') + '</th><th>' + tr('Date') + '</th>' + (st ? '' : '<th>' + tr('Bought from') + '</th>') + '<th>' + tr('Receipt no.') + '</th>' : '') + '<th>Qty</th>' + (st ? '<th>Unit</th>' : '') + '<th title="Units you will sell for each one bought (e.g. a carton of 24)">Pack of</th>' + (st ? '' : '<th>Weight each (kg)</th>') + '<th id="puPriceH">Price each</th>' + (st ? '<th title="What you sell one unit for — the same selling price as in Stock, the till and price labels">Selling price (' + esc(baseSym()) + ')</th>' : '') + '<th class="r pu-thtax" id="puTaxH">Tax</th><th class="r" title="Price × quantity + the line\'s tax">Total</th><th></th></tr>';
  sh._draw = () => { sh._supList = null; sh._dateList = null; $('#puThead', sh).innerHTML = headHtml(); $('.pu-t2', sh).classList.toggle('pu-src', srcCols()); sh.classList.toggle('pu-xw', srcCols()); $('#puRows', sh).innerHTML = sh._rows.map(rowHtml).join(''); totals(); };
  // seller dropdown: sellers used before + "+ New seller"
  const drawSellers = (keep) => {
    const list = puSellers(sh._where); const s = $('#puSeller', sh); const v = keep !== undefined ? keep : s.value;
    s.innerHTML = '<option value="">Choose a ' + who + '…</option>' + list.filter((x) => !st || x.local).map((x) => '<option value="' + esc(x.name) + '">' + esc(x.name) + (!st && x.type && x.type !== 'Store' ? ' · ' + esc(x.type) : '') + '</option>').join('') + '<option value="__new">+ New ' + who + '…</option>';
    s.value = list.some((x) => x.name === v) || v === '__new' ? v : '';
  };
  sh._sellers = () => drawSellers();
  $('#puSeller', sh).addEventListener('change', (e) => {
    const v = e.target.value; $('#puNewSel', sh).classList.toggle('hide', v !== '__new');
    if (v === '__new') { $('[name=vendor]', sh).focus(); return; }
    const x = puSellers(sh._where).find((y) => y.name === v); if (!x) return;
    $('[name=vendor]', sh).value = ''; $('[name=vendorPhone]', sh).value = x.phone || '';
    if (st) return;
    if (x.type && KC.SOURCE_TYPES.includes(x.type)) $('#puSrc', sh).value = x.type;
    if (x.local !== (sh._where === 'local')) sh._setWhere(x.local ? 'local' : 'abroad');
  });
  // payment block follows where it was bought (mobile money only in Cameroon)
  const drawPay = () => {}; // how it is paid is chosen in the next window (Review & pay)
  sh._setWhere = (w) => {
    if (st) w = 'local'; // a store only buys locally
    if (!PU_WHERE[w]) return; sh._where = w;
    $('[name=where]', sh).value = w; $$('.pu-wc', sh).forEach((b) => { b.classList.toggle('on', b.dataset.v === w); b.setAttribute('aria-pressed', String(b.dataset.v === w)); });
    if (w === 'local') $('#puCur', sh).value = baseCode(); else sh._setCountry($('#puCtry', sh).value, true);
    const ab = $('#puAb', sh); if (ab) ab.classList.toggle('hide', w === 'local');
    if (w === 'local' && ['Store', 'Online', 'Auction'].includes($('#puSrc', sh).value) && !$('#puSeller', sh).value) $('#puSrc', sh).value = 'Local (Cameroon)';
    if (w === 'abroad' && $('#puSrc', sh).value === 'Local (Cameroon)') $('#puSrc', sh).value = 'Store';
    drawSellers(); drawPay(); sh._draw(); // the lines' supplier lists follow too
  };
  // the country it was bought in: its flag, its money (the person can still choose another) and the rate
  sh._setCountry = (c, quiet) => {
    const f = $('.pu-wc[data-v=abroad] .pu-flag', sh); if (f) f.textContent = flagOf(c);
    if (c) $('#puCur', sh).value = puCurOf(c);
    $('#puRate', sh).innerHTML = puRateText($('#puCur', sh).value);
    if (!quiet) totals();
  };
  if (!st) {
    $('#puCtry', sh).addEventListener('change', (e) => sh._setCountry(e.target.value));
    $('#puCur', sh).addEventListener('change', (e) => { $('#puRate', sh).innerHTML = puRateText(e.target.value); totals(); });
  }
  sh._draw();
  // a line's supplier chosen: the lines with none take it too; all from one supplier → its kind (store, auction…) and where it is
  const supFill = (r) => {
    const v = (r.src || {}).vendor || ''; if (!v) { sh._draw(); return; }
    const kind = !st && (puSellers(sh._where).find((y) => y.name.toLowerCase() === v.toLowerCase()) || {}).type;
    sh._rows.forEach((x) => { if (x !== r && !(x.src || {}).vendor) { x.src = Object.assign({ vendor: '', purchaseDate: '', poNumber: '', label: '' }, x.src || {}, { vendor: v }); x.src.label = receiptLabel([x.src]); } if ((x === r || x.src.vendor === v) && kind && KC.SOURCE_TYPES.includes(kind) && !x.src._srcSet) x.src.sourceType = kind; });
    const all = new Set(sh._rows.map((x) => ((x.src || {}).vendor || '').toLowerCase().trim()).filter(Boolean));
    const x = all.size === 1 && puSellers(sh._where).find((y) => y.name.toLowerCase() === v.toLowerCase());
    if (x && !st) { if (x.type && KC.SOURCE_TYPES.includes(x.type)) $('#puSrc', sh).value = x.type; if (x.local !== (sh._where === 'local')) { sh._setWhere(x.local ? 'local' : 'abroad'); return; } }
    sh._draw();
  };
  // a new line: the supplier of the line above (changed on the line if it is another)
  const newRow = () => { const up = sh._rows[sh._rows.length - 1]; const v = up && up.src ? up.src.vendor || '' : '', d = up ? lineDate(up) : topDate(); return puRow({ srcOn: true, src: { vendor: v, purchaseDate: d, poNumber: up ? lineRcpt(up) : '', sourceType: up && up.src ? up.src.sourceType || '' : '', _srcSet: !!(up && up.src && up.src._srcSet), label: receiptLabel([{ vendor: v, purchaseDate: d }]) } }); }; // the supplier, date, kind and receipt no. of the line above
  sh._newRow = newRow;
  const onField = (e) => {
    const f = e.target.dataset && e.target.dataset.f; if (!f) return; const tr = e.target.closest('tr[data-r],tr[data-m]'); if (!tr) return;
    const i = +(tr.dataset.r ?? tr.dataset.m); const r = sh._rows[i];
    if (f === 'taxAmt' && !lineTax()) { const s0 = sums(); sh._rows.forEach((x, j) => { const sv = s0.shares[j] || 0, lv = lineVal(x); x.taxPct = String(lv ? Math.round(sv / lv * 1e8) / 1e6 : 0); x.taxFix = Math.round(sv * 100) / 100; x.fixKey = [x.qty, num(x.unitCost), x.taxPct].join('|'); }); if (sh._taxMode !== 'amt') { sh._taxMode = 'amt'; $$('#puTaxMode button', sh).forEach((b) => b.classList.toggle('on', b.dataset.v === 'amt')); } } // from one receipt tax to a tax on each line
    if (f === 'taxAmt') { const a = Math.max(0, num(e.target.value)); const v = lineVal(r); r.taxPct = String(v ? Math.round(a / v * 1e8) / 1e6 : 0); r.taxFix = Math.round(a * 100) / 100; r.fixKey = [r.qty, num(r.unitCost), r.taxPct].join('|'); totals(); return; } // the line's tax in money: kept exactly, its rate follows
    if (f === 'srcPick') { // the line's supplier, from the list (or a new name typed in its place)
      if (e.type !== 'change') return;
      if (e.target.value === '__new') { r._newSup = true; sh._draw(); const x = $('#puRows tr[data-r="' + i + '"] [data-f=srcVendor]', sh); if (x) x.focus(); return; }
      r.src = r.src || { vendor: '', purchaseDate: '', poNumber: '', label: '' }; r.src.vendor = e.target.value; r.src.label = receiptLabel([r.src]); supFill(r); return;
    }
    if (f === 'srcDatePick') { // the line's date, from the list (or any day, on the calendar)
      if (e.type !== 'change') return;
      if (e.target.value === '__pick') { r._pickDate = true; sh._draw(); const x = $('#puRows tr[data-r="' + i + '"] [data-f=srcDate]', sh); if (x) { x.focus(); try { x.showPicker(); } catch (er) { } } return; }
      r.src = r.src || { vendor: '', purchaseDate: '', poNumber: '', label: '' }; r.src.purchaseDate = e.target.value; r.src.label = receiptLabel([r.src]); sh._dateList = null; return;
    }
    if (f === 'srcFrom' || f === 'srcPo') { // where this line was bought, its receipt no.
      r.src = r.src || { vendor: '', purchaseDate: '', poNumber: '', label: '' };
      if (f === 'srcPo') { r.src.poNumber = e.type === 'change' ? e.target.value.trim() : e.target.value; return; }
      if (e.type !== 'change') return; r.src.sourceType = e.target.value; r.src._srcSet = true;
      if (!st && e.target.value === 'Local (Cameroon)' && sh._where !== 'local' && sh._rows.every((x) => !x.name.trim() || x === r || lineSrc(x) === 'Local (Cameroon)')) sh._setWhere('local'); // all bought here: in local money, straight to stock
      return;
    }
    if (f === 'srcDate' && e.type === 'change') { r._pickDate = false; r.src = r.src || { vendor: '', purchaseDate: '', poNumber: '', label: '' }; r.src.purchaseDate = e.target.value; r.src.label = receiptLabel([r.src]); sh._draw(); return; }
    if (f === 'srcVendor' && e.type === 'change') { r._newSup = false; r.src = r.src || { vendor: '', purchaseDate: '', poNumber: '', label: '' }; r.src.vendor = e.target.value.trim(); r.src.label = receiptLabel([r.src]); supFill(r); return; }
    if (f === 'srcVendor' || f === 'srcDate') { r.src = r.src || { vendor: '', purchaseDate: '', poNumber: '', label: '' }; r.src[f === 'srcVendor' ? 'vendor' : 'purchaseDate'] = e.target.value.trim(); r.src.label = receiptLabel([r.src]); return; } // the line's own supplier / date
    r[f] = e.target.value;
    if (f === 'name' && e.type === 'change') { // a known item: bring back its category, condition and size
      const p = K.raw.products.find((x) => x.name.toLowerCase() === r.name.trim().toLowerCase());
      if (p) { r.category = p.category || r.category; r.subcategory = p.subcategory || ''; r.condition = p.condition || 'New'; r.unit = p.unit || ''; r.size = p.size ?? null; { const us = tr.querySelector('[data-f=unit]'); if (us) us.outerHTML = puUnitSel(r); } r.sizeUnit = p.sizeUnit || ''; if (!r.brand) r.brand = p.brand || ''; if (!r.model) r.model = p.model || ''; if (st && r.sellPrice === '' && num(p.priceMax) > 0) { r.sellPrice = String(num(p.priceMax)); r._sellAuto = true; const si = tr.querySelector('[data-f=sellPrice]'); if (si) si.value = r.sellPrice; }
        if (String(r.unitCost) === '' && num(p.costUsd) > 0 && cur() === 'USD') { r.unitCost = String(num(p.costUsd)); const ci = tr.querySelector('[data-f=unitCost]'); if (ci) ci.value = r.unitCost; } } // its cost price from the product list
      const d = typeof isResto === 'function' && isResto() ? (Drinks.ready() && Drinks.byName(r.name)) || (hasStation('kitchen') && Ingredients.byName(r.name)) || null : null;
      if (d && r.dk !== d.sku) { puDrink(r, d); sh._draw(); return; }
      if (!d && r.dk) { Object.assign(r, { dk: '', perCase: 0, packName: '', unitName: '', packOf: '1', hint: '' }); sh._draw(); return; }
      if (rs && !!r.name.trim() !== !!tr.querySelector('.pu-kit')) { sh._draw(); return; } // show / drop its "for sale · ingredient" tag
    }
    if (f === 'sellPrice') r._sellAuto = false;
    if (st && f === 'unit' && e.type === 'change') { r.eq = ''; const ask = puAskEq(r), cell = tr.querySelector('.pu-un'); if (cell && !!cell.querySelector('.pu-eqin') !== ask) { const us = cell.querySelector('[data-f=unit]'); cell.innerHTML = ''; cell.appendChild(us); cell.insertAdjacentHTML('beforeend', puEqHTML(r)); } }
    if (st && f === 'unit') { const p = puKnown(r); const fu = puUnitFactor(r); if (p && r._sellAuto && num(p.priceMax) > 0 && fu) { r.sellPrice = String(KC.uomAutoPrice(p.priceMax, fu, S())); const si = tr.querySelector('[data-f=sellPrice]'); if (si) si.value = r.sellPrice; } } // the item's price, per the unit bought in
    if (st && f !== 'sellPrice') { const si = $('#puRows tr[data-r="' + i + '"] [data-f=sellPrice]', sh); if (si) si.placeholder = puSellHint(r); } // the greyed selling price follows the price paid
    totals();
  };
  sh.addEventListener('input', onField); sh.addEventListener('change', onField);
  itemSuggest(sh);
  sh.addEventListener('keydown', (e) => { // Enter in a price → next item
    if (e.defaultPrevented || e.key !== 'Enter' || !e.target.matches || !e.target.matches('[data-f=unitCost],[data-f=qty]')) return;
    e.preventDefault(); const i = +e.target.closest('tr').dataset.r;
    if (i === sh._rows.length - 1) { sh._rows.push(newRow()); sh._draw(); }
    const ins = $$('#puRows [data-f=name]', sh); if (ins[i + 1]) ins[i + 1].focus();
  });
  $('#puTax', sh).addEventListener('input', () => { if (lineTax()) sh._rows.forEach((r) => { r.taxPct = ''; r.taxFix = null; r.fixKey = ''; }); totals(); }); // one tax for the receipt again, shared over the lines by value
  $('#puSrc', sh).addEventListener('change', (e) => { if (e.target.value === 'Local (Cameroon)') sh._setWhere('local'); });
  $('#puCur', sh).addEventListener('change', () => { setPayCurrency(sh, cur()); totals(); });
  sh._setWhere(st ? 'local' : 'abroad');
  sh._sums = sums;
  $('#puSave', sh).onclick = async () => {
    const h = formVals($('#puHead', sh));
    delete h.vendorPick; delete h.vendor;
    if (h.where === 'abroad' && !h.buyCountry) { toast('Choose the country you bought in', true); $('#puCtry', sh).focus(); return; }
    if (h.where === 'local') h.buyCountry = '';
    const rows = sh._rows.filter((r) => r.name.trim() || num(r.unitCost));
    if (!rows.length) { toast('Add at least one item', true); const n = $('[data-f=name]', sh); if (n) n.focus(); return; }
    const bad = rows.findIndex((r) => !r.name.trim() || !(num(r.qty) > 0) || r.unitCost === '');
    if (bad >= 0) { const r = rows[bad]; toast(!r.name.trim() ? 'Item ' + (bad + 1) + ': type the item name' : !(num(r.qty) > 0) ? r.name + ': quantity must be more than 0' : r.name + ': enter the price (0 if free)', true); return; }
    { // each line's supplier: one for all = the one paid; several = who was paid is chosen at Review & pay
      const ns = rows.findIndex((r) => !String((r.src || {}).vendor || '').trim());
      if (ns >= 0) { toast(tr('Line') + ' ' + (ns + 1) + ' (' + (rows[ns].name.trim() || '…') + '): ' + tr('choose its supplier'), true); const x = $('#puRows tr[data-r="' + sh._rows.indexOf(rows[ns]) + '"] [data-f=srcPick],#puRows tr[data-r="' + sh._rows.indexOf(rows[ns]) + '"] [data-f=srcVendor]', sh); if (x) x.focus(); return; }
      const m = new Map(); rows.forEach((r) => { const v = r.src.vendor.trim(); if (!m.has(v.toLowerCase())) m.set(v.toLowerCase(), v); });
      h._sups = [...m.values()]; h.vendor = h._sups.length === 1 ? h._sups[0] : '';
      h.purchaseDate = rows.map(lineDate).sort().pop(); // the purchase's date: its last line's
      const one = (f) => { const vs = [...new Set(rows.map(f))]; return vs.length === 1 ? vs[0] : ''; };
      h.poNumber = one(lineRcpt); if (!st) h.sourceType = one(lineSrc) || topSrc(); // all lines alike: the purchase's too
      const x = h.vendor && puSellers(sh._where).find((y) => y.name.toLowerCase() === h.vendor.toLowerCase()); h.vendorPhone = x ? x.phone || '' : '';
    }
    if (st) { const nc = rows.find((r) => puUnitFactor(r) === null); if (nc) { const p = puKnown(nc); if (puAskEq(nc)) { toast(nc.name + ': how many ' + puBase(nc) + ' in one ' + nc.unit + '? Type it beside the unit', true); const i = sh._rows.indexOf(nc); const x = $('#puRows tr[data-r="' + i + '"] [data-f=eq]', sh); if (x) x.focus(); return; } toast(nc.name + ' is counted in ' + uName(p) + ' — how much is one ' + nc.unit + '? Set it on the item (Stock → the item → Other units) or give ' + nc.unit + ' a size in Settings → Units of measure', true); return; } }
    // bought by the crate: one line to be sure it is crates, not bottles (3 crates of 12 = 36 bottles)
    const crates = rows.filter((r) => r.perCase && num(r.packOf) > 1);
    if (crates.length) {
      // "10 crates of Castel Beer 330ml Bottle (240 bottles)"
      const one = (r) => fmt(num(r.qty)) + ' ' + plural3(r.packName, num(r.qty)) + ' of ' + r.name + ' (' + fmt(num(r.qty) * num(r.packOf)) + ' ' + plural3(r.unitName, num(r.qty) * num(r.packOf)) + ')';
      const parts = crates.map(one);
      const msg = parts.length > 1 ? 'You are buying:\n' + parts.map((x) => '- ' + x).join('\n') + '.' : 'You are buying ' + parts[0] + '.'; // several: one per line
      if (!(await confirmBox(msg, crates.length === 1 ? 'Yes, ' + plural3(crates[0].packName, 2) + ' — continue' : 'Yes — continue'))) return;
    }
    const s = sums();
    if (s.tax < 0) return toast('Tax cannot be negative', true);
    { // the same receipt already saved (same seller, date, items and quantities): a second save would count it twice
      const sig = (pairs) => { const m = new Map(); pairs.forEach(([n, q]) => { const k = String(n).toLowerCase().trim(); m.set(k, (m.get(k) || 0) + num(q)); }); return [...m].map(([n, q]) => n + '×' + Math.round(q)).sort().join('|'); };
      const mine = sig(rows.map((r) => [r.name, Math.floor(num(r.qty)) * Math.max(1, Math.floor(num(r.packOf) || 1))]));
      const twin = purchaseGroups(K.raw.lots).find((g) => g.date === h.purchaseDate && (g.vendor || '').toLowerCase().trim() === h.vendor.toLowerCase().trim() && sig(g.lots.map((l) => [(byId('products', l.productId) || {}).name || '', l.qty])) === mine);
      if (twin && !(await confirmBox('This receipt is already saved (' + (twin.txnId || fmtDate(twin.date)) + ': ' + h.vendor + ', ' + fmtDate(h.purchaseDate) + ', the same ' + twin.lots.length + ' items). Saving it again counts everything twice. Save it again anyway?', 'Save again'))) return;
    }
    const shares = lineTax() ? rows.map(rowTax) : KC.allocTax(rows.map((r) => ({ unitCost: num(r.unitCost), qty: num(r.qty) })), s.tax);
    const lines = rows.map((r, i) => {
      const pack = Math.max(1, Math.floor(num(r.packOf) || 1)); const uf = st ? puUnitFactor(r) || 1 : 1; const qty = pack > 1 || !(st && puDec(r)) ? Math.floor(num(r.qty)) * pack : Math.round(num(r.qty) * uf * 1e6) / 1e6; // bought in another unit (kg → cups): counted in the item's unit
      return { kitchen: typeof isResto === 'function' && isResto() ? puKitchen(r) : undefined, name: r.name.trim(), brand: String(r.brand || '').trim(), model: String(r.model || '').trim(), category: r.category, subcategory: r.subcategory || subOpts(r.category)[0] || '', condition: r.condition, working: r.working, unit: st ? puBase(r) : r.unit, unitEq: st && puAskEq(r) && puUnitFactor(r) ? { [KC.uomKey(r.unit)]: Math.round(puUnitFactor(r) * 1e6) / 1e6 } : null, size: r.size, sizeUnit: r.sizeUnit,
        regularPrice: num(r.regularPrice) ? num(r.regularPrice) / pack / uf : null, sellPrice: st && num(r.sellPrice) > 0 ? num(r.sellPrice) / uf : null, unitCost: num(r.unitCost) / pack / uf, unitTax: qty ? shares[i] / qty : 0, qty, weightKg: num(r.weight) ? num(r.weight) / pack : null, boughtQty: Math.floor(num(r.qty)), weightEach: num(r.weight) || 0, pack, packName: pack > 1 ? r.packName || '' : '', unitName: r.unitName || '',
        vendor: r.src ? r.src.vendor || '' : '', purchaseDate: lineDate(r), poNumber: lineRcpt(r), sourceType: st ? undefined : lineSrc(r), srcLabel: r.src ? r.src.label : '',
        code: r.code || '', expiry: r.expiry, barcode: r.barcode, reservedFor: r.reservedFor || '', notes: [r.notes, pack > 1 ? 'Bought ' + Math.floor(num(r.qty)) + ' ' + (r.packName ? plural3(r.packName, Math.floor(num(r.qty))) : 'pack(s)') + ' of ' + pack : ''].filter(Boolean).join(' · '), photo: r.photo };
    });
    // saves the purchase; false if part of it could not be saved (calling it again saves only what is missing, same purchase)
    const go = async ({ pay, credit, paid, payBy, progress }) => {
    if (sh._saving) return null; sh._saving = true; // one save at a time, whatever is clicked
    try {
    const queued = sh._onClose; sh._onClose = null; // saved: no "paused" message
    if (!h.purchaseTxnId) { await puAddCats(lines); Object.assign(h, { shipmentId: h.where === 'local' ? '__local' : '', purchaseTxnId: KC.newTxnId('PU', h.purchaseDate) }); }
    if (!(await savePurchaseLines(h, lines, progress))) { sh._onClose = queued; return false; }
    if ((credit || pay) && !h._billSaved) {
      if (!(await createBillFor({ txnId: h.purchaseTxnId, payment: pay, supplierId: (K.raw.suppliers.find((x) => x.name.toLowerCase() === (h.vendor || '').toLowerCase()) || {}).id, newSupplier: h.vendor || h.sourceType || 'Seller', newSupplierType: SELLER_SUP_TYPE[h.sourceType] || 'Other', description: 'Purchase ' + (h.poNumber ? '#' + h.poNumber + ' ' : '') + fmtDate(h.purchaseDate) + (s.tax ? ' (tax ' + money(s.tax, h.currency) + ')' : ''), amount: s.total, currency: h.currency || 'USD', date: h.purchaseDate, dueDate: paid === 'paid' ? h.purchaseDate : payBy }))) { sh._onClose = queued; return false; }
      h._billSaved = true;
    }
    K.sheets.forEach((x) => (x._busy = false));
    while (K.sheets.length && K.sheets[K.sheets.length - 1] !== sh) closeSheet(); closeSheet(); scheduleRender();
    if (sh._queued) puqSaved(h.purchaseTxnId, (sh._step || {}).label || h.vendor, money(s.total, h.currency || 'USD')); // a receipt of the file: the next one opens (or "all saved")
    toast(lines.length + ' item' + (lines.length === 1 ? '' : 's') + ' saved' + (h.where === 'local' ? (st ? ' · in stock' : ' · in stock now') : ' · waiting to ship') + (credit ? ' · bill created' : pay && pay.amount < s.total - 0.005 ? ' · part paid, rest added to bills' : ''));
    return true;
    } finally { sh._saving = false; }
    };
    puPreview({ h, lines, s, methods: PU_WHERE[sh._where].methods(h.buyCountry), sellerType: h.sourceType }, go);
  };
  setTimeout(() => { const v = $('#puRows [data-f=name]', sh); if (v && matchMedia('(min-width: 900px)').matches) v.focus(); }, 60);
  return sh;
}
const puSheet = (el) => el.closest('.scrim');
A.puWhere = (el) => puSheet(el)._setWhere(el.dataset.v);
A.puPaid = (el) => {
  const sh = puSheet(el); const v = el.dataset.v; sh._paid = v; $$('#puPaidSeg button', sh).forEach((b) => b.classList.toggle('on', b === el));
  $('#puPay', sh).classList.toggle('hide', v === 'credit'); $('#puPayBy', sh).classList.toggle('hide', v !== 'part' && v !== 'credit');
  $('#payBox > .grid2', sh).classList.toggle('hide', v !== 'part');
  const a = $('#payAmount', sh); if (a) { a.value = ''; if (v === 'part') a.focus(); } syncPayCharges(sh);
};
/* ----- item suggestions under the name of a purchase line: your stock first, then (Bar & Resto) the drinks list ----- */
function itemSuggest(sh) {
  const pop = document.createElement('div'); pop.className = 'ac-pop'; pop.setAttribute('role', 'listbox'); pop.hidden = true; sh.appendChild(pop); // inside the window: closes with it
  let inp = null, opts = [], hi = -1;
  const N = (s) => (typeof Drinks !== 'undefined' ? Drinks.norm(s) : String(s || '').toLowerCase());
  const left = (p) => Math.max(0, Math.floor((K.C.prodX[p.id] || {}).available || 0));
  function build(q) {
    const words = N(q).split(' ').filter(Boolean); const hit = (t) => words.every((w) => t.includes(w));
    const code = KC.byCode(K.raw.products.filter((p) => !p.archived), q); // typed a Product ID: that item first
    const mine = K.raw.products.filter((p) => !p.archived && (p === code || hit(N((p.code || '') + ' ' + p.name + ' ' + (p.category || ''))))).sort((a, b) => (b === code) - (a === code) || (left(b) > 0) - (left(a) > 0) || a.name.localeCompare(b.name)).slice(0, words.length ? 6 : 8)
      .map((p) => ({ name: p.name, sub: [p.code, p.category, p.subcategory].filter(Boolean).join(' · '), right: left(p) ? left(p) + ' in stock' : 'none in stock', mine: true }));
    const have = new Set(K.raw.products.map((p) => N(p.name)));
    const cat = typeof isResto === 'function' && isResto() && Drinks.ready() && words.length ? Drinks.find(q).filter((d) => !have.has(d._n)).slice(0, 8)
      .map((d) => ({ name: d.name, sub: Drinks.metaLine(d), right: d.perCase > 1 ? (d.returnable ? 'crate' : 'case') + ' of ' + d.perCase : '' })) : [];
    const ing = typeof isResto === 'function' && isResto() && hasStation('kitchen') && words.length ? Ingredients.find(q).filter((d) => !have.has(d._n)).slice(0, 8).map((d) => ({ name: d.name, sub: d.cat, right: 'by the ' + d.unit })) : [];
    const out = [];
    if (mine.length) out.push({ head: 'In your stock' }, ...mine);
    if (ing.length) out.push({ head: 'Ingredients list' }, ...ing);
    if (cat.length) out.push({ head: 'Drinks list' }, ...cat);
    const exact = words.length && (code || [...mine, ...ing, ...cat].some((o) => N(o.name) === N(q)));
    if (words.length && !exact) out.push({ own: true, name: q.trim() });
    if (!words.length && typeof isResto === 'function' && isResto()) out.push({ tip: 'Type to search ' + (Drinks.ready() ? Drinks.ready().items.length + ' drinks' : 'the drinks list') + ' — e.g. Castel, 33 Export, Hennessy' });
    return out;
  }
  function place() {
    if (!inp || pop.hidden) return; const r = inp.getBoundingClientRect(); const vh = window.innerHeight; const below = vh - r.bottom; const up = below < 260 && r.top > below;
    Object.assign(pop.style, { left: Math.max(8, r.left) + 'px', width: Math.min(Math.max(r.width, 300), window.innerWidth - 16) + 'px', top: up ? '' : r.bottom + 4 + 'px', bottom: up ? vh - r.top + 4 + 'px' : '', maxHeight: Math.max(160, Math.min(380, (up ? r.top : below) - 16)) + 'px' });
  }
  function draw() {
    opts = build(inp.value); const pick = opts.filter((o) => o.name !== undefined);
    if (!pick.length && !opts.some((o) => o.tip)) return close();
    hi = Math.min(hi, pick.length - 1);
    let k = -1;
    pop.innerHTML = opts.map((o) => {
      if (o.head) return '<div class="ac-h">' + esc(o.head) + '</div>';
      if (o.tip) return '<div class="ac-tip">' + esc(o.tip) + '</div>';
      k++; const on = k === hi;
      if (o.own) return '<div class="ac-o ac-own' + (on ? ' on' : '') + '" role="option" data-k="' + k + '" aria-selected="' + on + '">' + ic('plus', 'sm') + '<span>Add “<b>' + esc(o.name) + '</b>” as a new item</span></div>';
      return '<div class="ac-o' + (on ? ' on' : '') + '" role="option" data-k="' + k + '" aria-selected="' + on + '"><div class="ac-m"><div class="ac-n">' + esc(o.name) + '</div>' + (o.sub ? '<div class="ac-s">' + esc(o.sub) + '</div>' : '') + '</div>' + (o.right ? '<span class="ac-r' + (o.mine && /none/.test(o.right) ? ' out' : '') + '">' + esc(o.right) + '</span>' : '') + '</div>';
    }).join('');
    pop.hidden = false; inp.setAttribute('aria-expanded', 'true'); place();
    const cur = pop.querySelector('.ac-o.on'); if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  function close() { pop.hidden = true; hi = -1; if (inp) inp.setAttribute('aria-expanded', 'false'); }
  function choose(k) {
    const o = opts.filter((x) => x.name !== undefined)[k]; if (!o || !inp) return close();
    const tr = inp.closest('tr[data-r]'); const i = tr ? +tr.dataset.r : -1; close();
    inp.value = o.name; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
    if (i >= 0) setTimeout(() => { const q = sh.querySelectorAll('#puRows tr[data-r]')[i]; const f = q && q.querySelector('[data-f=qty]'); if (f) { f.focus(); f.select && f.select(); } }, 30); // next: how many
  }
  const open = (el) => { inp = el; hi = -1; draw(); };
  sh._suggest = open; // Add item opens it on the new line
  sh.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('#puRows [data-f=name]')) open(e.target); });
  sh.addEventListener('click', (e) => { if (e.target.matches && e.target.matches('#puRows [data-f=name]') && pop.hidden) open(e.target); }); // tapped again after closing
  sh.addEventListener('input', (e) => { if (e.target === inp) { hi = 0; draw(); } });
  sh.addEventListener('focusout', (e) => { if (e.target === inp) { const el = inp; const p = KC.byCode(K.raw.products.filter((x) => !x.archived), el.value); if (p && el.value.trim().toUpperCase() !== p.name.toUpperCase()) { el.value = p.name; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } setTimeout(() => { if (document.activeElement !== el) close(); }, 120); } });
  sh.addEventListener('keydown', (e) => {
    if (e.target !== inp || pop.hidden) return; const n = opts.filter((o) => o.name !== undefined).length;
    if (e.key === 'ArrowDown') { e.preventDefault(); hi = (hi + 1) % n; draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hi = (hi - 1 + n) % n; draw(); }
    else if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); choose(hi); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close();
  }, true);
  pop.addEventListener('pointerdown', (e) => { e.preventDefault(); const o = e.target.closest('.ac-o'); if (o) choose(+o.dataset.k); }); // keeps the focus in the field
  $('.sb', sh).addEventListener('scroll', place, { passive: true }); window.addEventListener('resize', place);
}
A.puAdd = (el) => { const sh = puSheet(el); sh._rows.push(sh._newRow()); sh._draw(); const ins = $$('[data-f=name]', sh); const n = ins[ins.length - 1]; n.focus(); if (sh._suggest) sh._suggest(n); };
A.puRm = (el) => { const sh = puSheet(el); sh._rows.splice(+el.dataset.i, 1); if (!sh._rows.length) sh._rows.push(puRow()); sh._draw(); };
A.puMore = (el) => { const sh = puSheet(el); const r = sh._rows[+el.dataset.i]; r.open = !r.open; sh._draw(); };
A.puPhoto = async (el) => { const sh = puSheet(el); const f = await photoPicker(); if (!f) return; sh._rows[+el.dataset.i].photo = f; sh._draw(); };
A.puTaxMode = (el) => {
  const sh = puSheet(el); if (sh._taxMode === el.dataset.v) return;
  const before = sh._sums(); sh._taxMode = el.dataset.v; $$('#puTaxMode button', sh).forEach((b) => b.classList.toggle('on', b === el));
  const t = $('#puTax', sh); // keep the same tax when switching: 10 % ↔ its amount
  if (before.tax) t.value = el.dataset.v === 'pct' ? String(Math.round(before.tax / Math.max(1e-9, before.sub) * 10000) / 100) : String(Math.round(before.tax * 100) / 100);
  t.placeholder = el.dataset.v === 'pct' ? '0' : '0.00'; t.dispatchEvent(new Event('input', { bubbles: true }));
};
A.puSpread = (el) => {
  const sh = puSheet(el); const total = num($('#puLot', sh).value); if (!(total > 0)) return toast('Type the total paid', true);
  const rows = sh._rows.filter((r) => r.name && r.unitCost === ''); const w = (r) => (num(r.regularPrice) || 1) * Math.max(1, num(r.qty));
  const base = rows.reduce((a, r) => a + w(r), 0);
  rows.forEach((r) => { r.unitCost = String(Math.round(total * w(r) / base / Math.max(1, num(r.qty)) * 100) / 100); });
  $('#puLot', sh).value = ''; sh._draw(); toast('Spread over ' + rows.length + ' item' + (rows.length === 1 ? '' : 's') + (rows.some((r) => num(r.regularPrice)) ? ' by shelf price' : ''));
};
/* Import an Excel list (store receipt, B-Stock manifest…) into the open purchase */
function parsePurchaseRows(rows) {
  const lines = rows.map((r0) => { const r = 'Line Tax' in r0 && 'Line Total' in r0 ? Object.fromEntries(Object.entries(r0).filter(([k]) => k !== 'Line Total')) : r0; return { // the template's Line Total = Total + Line Tax: never read as the Total
    purchaseDate: xlDate(pickCol(r, ['Date', 'Purchase Date'])), sourceType: String(pickCol(r, ['Source', 'Bought From'])), vendor: String(pickCol(r, ['Supplier', 'Seller', 'Store', 'Vendor'])).trim(), poNumber: String(pickCol(r, ['Order No', 'Receipt', 'PO', 'Order'])),
    code: String(pickCol(r, ['Product ID', 'ID produit', 'Product Code', 'Item ID', 'SKU'])).trim().toUpperCase(),
    name: String(pickCol(r, ['Description', 'Item Description', 'Product Name', 'Title', 'Item', 'Name'])).trim() || ((KC.byCode(K.raw.products, pickCol(r, ['Product ID', 'ID produit', 'Product Code', 'Item ID', 'SKU'])) || {}).name || ''), brand: String(pickCol(r, ['Brand', 'Make', 'Manufacturer'])).trim(), model: String(pickCol(r, ['Model', 'Model No', 'Model Number', 'MPN'])).trim(), category: String(pickCol(r, ['Category', 'Department'])), subcategory: String(pickCol(r, ['Subcategory', 'Sub Category', 'Class'])),
    condition: (() => { const c = String(pickCol(r, ['Condition', 'Grade'])).toLowerCase(); return !c ? 'New' : /open|box|ouvert/.test(c) ? 'Open box' : /refurb|recondition/.test(c) ? 'Refurbished' : /damag|part|salvage|endommag|pi[eè]ce/.test(c) ? 'Damaged / Parts' : /used|return|occasion|usag/.test(c) ? 'Used' : 'New'; })(),
    regularPrice: num(pickCol(r, ['Regular Price', 'Shelf Price', 'Retail Price', 'MSRP', 'Unit Retail', 'Ext Retail'])) || '', unitCost: pickCol(r, ['Price Paid', 'Price Each', 'Unit Cost', 'Unit Price', 'Cost', 'Price'], /shelf|retail|regular|msrp|total|tax|ext|amount|sell/i), sellPrice: num(pickCol(r, ['Selling Price', 'Sell Price', 'Sell At', 'Resale Price'])) || '', qty: Math.floor(num(pickCol(r, ['Quantity', 'Qty', 'Units']))) || 1,
    expiry: xlDate(pickCol(r, ['Expiry Date', 'Expiry', 'Expiration'])), barcode: String(pickCol(r, ['Barcode', 'UPC', 'EAN'])), notes: String(pickCol(r, ['Notes'])),
    unit: String(pickCol(r, ['Unit', 'Sold By'])), size: num(pickCol(r, ['Size'])) || null, weight: num(pickCol(r, ['Weight (kg)', 'Weight Kg', 'Weight', 'Kg'])) || '', sizeUnit: String(pickCol(r, ['Size Unit', 'Weight Unit'])), packOf: Math.max(1, Math.floor(num(pickCol(r, ['Pack Of', 'Units Per Pack', 'Pack'])) || 1)),
    tax: pickCol(r, ['Tax %', 'Tax Rate', 'Tax', 'VAT %', 'VAT Rate'], /total|amount|amt|line|receipt/i), currency: String(pickCol(r, ['Currency'])).trim().toUpperCase(), group: r.__scanGroup == null ? '' : String(r.__scanGroup),
    total: pickCol(r, ['Total', 'Line Total', 'Total Price', 'Amount', 'Ext Price', 'Extended Price'], /tax|sub|grand|retail/i), // price × qty, before tax
    taxAmt: pickCol(r, ['Receipt Tax', 'Total Tax', 'Tax Total'], /^$/), // the receipt's tax in money (see below)
    lineTax: pickCol(r, ['Line Tax', 'Tax Amount', 'VAT Amount'], /^$/), // a line's own tax in money (the template's worked-out share, or a receipt that prints tax per line)
  }; }).filter((l) => l.name);
  // a row that is only the receipt's tax ("Tax", "Sales Tax", "VAT"…) is that receipt's tax, not an item to stock
  const taxRow = (l) => /^(sales\s+)?tax(es)?$|^(vat|tva|taxe?s?)$/i.test(l.name.trim()) && !l.barcode;
  if (lines.some(taxRow)) {
    const rowAmt = (l) => { const t = String(l.total).trim(); return t !== '' ? num(t) : num(l.unitCost) * (num(l.qty) || 1); };
    receiptGroups(lines).forEach((g) => {
      const tx = g.filter(taxRow), items = g.filter((l) => !taxRow(l)); if (!tx.length || !items.length) return;
      const amt = Math.round(tx.reduce((a, l) => a + rowAmt(l), 0) * 100) / 100;
      const given = g.find((l) => String(l.taxAmt).trim() !== '');
      if (!given) { items[0].taxAmt = amt; tx.forEach((l) => (l._drop = true)); } // becomes the Receipt Tax
      else if (Math.abs(num(given.taxAmt) - amt) <= 0.011) tx.forEach((l) => (l._drop = true)); // the same tax typed twice
      else tx.forEach((l) => { l.notes = [l.notes, 'CHECK [Tax]: a tax row of ' + amt + ' and a Receipt Tax of ' + num(given.taxAmt)].filter(Boolean).join('; '); });
    });
  }
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i]._drop) lines.splice(i, 1);
  lines.forEach((l) => {
    const u = String(l.unit || '').trim().toLowerCase(); // each / ea / pcs → piece; pk → pack…
    l.unit = KC.SELL_UNITS.includes(u) ? u : ({ each: 'piece', ea: 'piece', pc: 'piece', pcs: 'piece', pce: 'piece', units: 'unit', pk: 'pack', pkt: 'packet', bx: 'box', btl: 'bottle', ltr: 'litre', l: 'litre', liter: 'litre', kgs: 'kg', lbs: 'lb' }[u] || (u ? 'piece' : ''));
    const t = String(l.tax ?? '').replace('%', '').trim(); l.taxPct = t === '' ? '' : String(num(t));
    const ck = (String(l.notes).match(/CHECK \[[^\]]+\][^;|]*/g) || []).map((x) => x.trim());
    // Total (price × qty) and Total Tax: fill what the file leaves out, and flag a line whose figures do not agree
    const q = num(l.qty) || 1, r2 = (v) => Math.round(v * 100) / 100;
    const tot = String(l.total).trim() === '' ? null : num(l.total), tAmt = String(l.taxAmt).trim() === '' ? null : num(l.taxAmt);
    if (String(l.unitCost).trim() === '' && tot > 0) l.unitCost = String(Math.round(tot / q * 1e4) / 1e4); // only the total on the receipt: price each = total ÷ qty
    else if (tot != null && String(l.unitCost).trim() !== '') {
      const calc = num(l.unitCost) * q, ok = (v) => Math.abs(v - tot) <= Math.max(Number.isInteger(tot) ? 0.5 : 0.011, q * 0.005); // rounding: to the franc (whole totals), or half a cent a unit
      if (!ok(calc) && !(num(l.taxPct) && ok(calc * (1 + num(l.taxPct) / 100)))) ck.push('CHECK [Total]: price × qty is ' + r2(calc) + ', the file says ' + tot); // a total with tax in it is fine
    }
    l._lineV = num(l.unitCost) * q; l._tAmt = tAmt; l._lAmt = String(l.lineTax ?? '').trim() === '' ? null : num(l.lineTax);
    l.check = ck.join('; ');
    if (!KC.SIZE_UNITS[l.sizeUnit]) { const mm = { kgs: 'kg', lbs: 'lb', ounce: 'oz', liter: 'L', litre: 'L', l: 'L', ml: 'mL', gallon: 'gal', floz: 'fl oz' }[String(l.sizeUnit).toLowerCase().replace(/[^a-z]/g, '')]; l.sizeUnit = mm || ''; }
    l.category = String(l.category || '').trim(); l.subcategory = String(l.subcategory || '').trim();
    if (l.category && !catOpts().includes(l.category) && catOpts().includes(enCol(l.category))) l.category = enCol(l.category);
    { const k = (x) => String(x || '').toLowerCase().trim(); const t = KC.SOURCE_TYPES.find((x) => k(x) === k(l.sourceType) || k(x) === k(enCol(String(l.sourceType || '').trim()))); l.sourceType = t || (/^(local|cameroun|cameroon)/i.test(String(l.sourceType || '').trim()) ? 'Local (Cameroon)' : ''); } // "online", "En ligne" = Online // "Alimentation et snacks" (a French sheet) = "Food & Snacks"
    if (l.category && !catOpts().includes(l.category)) { const k = catOpts().find((c) => c.toLowerCase() === l.category.toLowerCase()); if (k) l.category = k; } // "wine" = "Wine"
    if (!l.category) { l.category = /tv|speaker|audio|laptop|phone|electr|computer|tablet/i.test(l.name + l.category) ? (catOpts().includes('Electronics') ? 'Electronics' : defCat()) : (catOpts().includes('Other') ? 'Other' : defCat()); l.subcategory = l.subcategory || subOpts(l.category)[0] || ''; } // the sheet's own category is kept (added to the list when saved)
  });
  // Total Tax = the tax printed on the receipt, typed on its first line (or the same amount on every line). It is shared
  // over the receipt's lines by their cost (price × qty) — the purchase takes it as a tax amount. Different amounts on
  // different lines = each line's own tax (older files), turned into that line's rate.
  const r2 = (v) => Math.round(v * 100) / 100, near = (a, b) => Math.abs(a - b) <= (Number.isInteger(b) ? 0.5 : 0.011);
  const addCk = (l, m) => { l.check = [l.check, m].filter(Boolean).join('; '); };
  receiptGroups(lines).forEach((g, gi) => {
    const perLine = (l, amt) => {
      if (!(l._lineV > 0)) return;
      if (l.taxPct === '') { l.taxPct = String(Math.round(amt / l._lineV * 1e6) / 1e4); l.taxFix = r2(amt); } // the exact amount too (a rate rounds)
      else { const calc = r2(l._lineV * num(l.taxPct) / 100); if (!near(calc, amt)) addCk(l, 'CHECK [Tax]: ' + l.taxPct + '% of ' + r2(l._lineV) + ' is ' + calc + ', the file says ' + amt); }
    };
    const given = g.filter((l) => l._tAmt != null);
    if (!given.length) { g.filter((l) => l._lAmt != null).forEach((l) => perLine(l, l._lAmt)); return; } // no receipt tax: each line's own
    const sub = g.reduce((a, l) => a + l._lineV, 0);
    if (given.every((l) => l._tAmt === given[0]._tAmt)) {
      const T = given[0]._tAmt;
      if (g.some((l) => l.taxPct !== '')) { const calc = r2(g.reduce((a, l) => a + l._lineV * num(l.taxPct) / 100, 0)); if (!near(calc, T)) addCk(g[0], 'CHECK [Tax]: the lines\' tax adds up to ' + calc + ', the receipt says ' + T); }
      else if (sub > 0) { const sh = KC.allocTax(g.map((l) => ({ unitCost: l._lineV, qty: 1 })), T); g.forEach((l, i) => { l.receiptTax = T; l.receiptKey = gi; l.taxPct = String(Math.round(T / sub * 1e8) / 1e6); l.taxFix = sh[i]; }); } // the rate, and each line's share in cents (adds up to the receipt's tax exactly) — used when several receipts share one purchase
    } else given.forEach((l) => perLine(l, l._tAmt)); // older files: a different amount on each line = that line's own tax
  });
  return lines;
}
/** the receipts in a file, in the file's order: one per receipt number (its lines may have several suppliers and
 * dates); lines without a receipt number: one per date + supplier */
function receiptGroups(lines) {
  const m = new Map(); lines.forEach((l) => { const po = String(l.poNumber || '').trim().toLowerCase(); const k = (po ? ['#' + po] : [l.purchaseDate, String(l.vendor).toLowerCase().trim()]).concat(l.group || '').join('|'); if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
  return [...m.values()];
}
/** the suppliers of some lines: "Costco", "Costco, Walmart" or "4 suppliers" */
function supNames(ls) {
  const seen = new Map(); ls.forEach((l) => { const v = String(l.vendor || '').trim(); if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v); });
  const v = [...seen.values()]; return !v.length ? '' : v.length <= 2 ? v.join(', ') : v.length + ' ' + tr('suppliers');
}
/** the dates of some lines: one date, or first – last */
function dateSpan(ls) { const d = [...new Set(ls.map((l) => l.purchaseDate).filter(Boolean))].sort(); return !d.length ? '' : d.length === 1 ? fmtDate(d[0]) : fmtDate(d[0]) + ' – ' + fmtDate(d[d.length - 1]); }
const receiptLabel = (g) => [supNames(g) || tr('Supplier not given'), dateSpan(g), g[0].poNumber ? tr('receipt') + ' ' + g[0].poNumber : ''].filter(Boolean).join(' · ');
A.puImport = async (el) => {
  const sh = puSheet(el);
  if (!window.XLSX) return toast('Excel library still loading — try again in a moment', true);
  const f = await pickFile('.xlsx,.xls,.csv'); if (!f) return;
  let lines;
  try {
    const wb = await readSheet(f); const pick = colPick(wb);
    if (!pick) return toast('This file has no rows to read', true);
    if (pick.direct) lines = parsePurchaseRows(XLSX.utils.sheet_to_json(wb.Sheets[pick.sheet], { defval: '' }).map((o) => { const n = {}; for (const k in o) n[enCol(k)] = o[k]; return n; })); // already the template (English or French): straight in
    else { lines = await colMapSheet(wb, f.name, pick); if (!lines) return; } // another layout: match its columns first
  } catch (e) { return toast('Could not read this file: ' + e.message, true); }
  if (!lines.length) return toast('No item rows found. Use the template column names.', true);
  puLoad(sh, lines);
};
/* ---------- any Excel layout → the template ----------
 * A file laid out its own way (a title row above the column names, other names — "Item", "Type", "Cost/ pack",
 * "Qty", "Pack Size" — or the seller in a column called "Notes") is matched to the template's columns: the header
 * row is found, each column is matched by its name (or, for the seller, by what is in it), the person checks it, and
 * the rows are read as the template's. The values themselves are never changed; only "tax per pack" becomes the
 * template's Line Tax (tax per pack × quantity). */
const TPL_COLS = [ // [key, template column, names it goes by (lower case, letters and digits only), required]
  ['date', 'Date', ['date', 'purchasedate', 'datebought', 'orderdate', 'receiptdate', 'invoicedate', 'boughton', 'dateofpurchase']],
  ['source', 'Bought From', ['boughtfrom', 'source', 'sourcetype', 'channel']],
  ['vendor', 'Supplier', ['supplier', 'seller', 'store', 'vendor', 'shop', 'merchant', 'boughtat', 'storename', 'sellername', 'vendorname', 'suppliername']],
  ['po', 'Receipt', ['receipt', 'receiptno', 'receiptnumber', 'order', 'orderno', 'ordernumber', 'orderid', 'po', 'pono', 'ponumber', 'invoice', 'invoiceno', 'invoicenumber']],
  ['name', 'Description', ['description', 'itemdescription', 'item', 'items', 'itemname', 'product', 'productname', 'productdescription', 'title', 'name', 'article', 'designation'], true],
  ['category', 'Category', ['category', 'type', 'department', 'dept', 'cat', 'itemtype', 'producttype']],
  ['subcategory', 'Subcategory', ['subcategory', 'subcat', 'class', 'subtype']],
  ['brand', 'Brand', ['brand', 'make', 'manufacturer']],
  ['model', 'Model', ['model', 'modelno', 'modelnumber', 'mpn']],
  ['condition', 'Condition', ['condition', 'grade']],
  ['shelf', 'Shelf Price', ['shelfprice', 'regularprice', 'retailprice', 'msrp', 'listprice', 'unitretail', 'originalprice', 'standardprice', 'retail', 'regular']],
  ['sell', 'Selling Price', ['sellingprice', 'sellprice', 'sellat', 'sellingpriceeach', 'resaleprice', 'yoursellingprice']],
  ['price', 'Price Each', ['priceeach', 'pricepaid', 'unitcost', 'unitprice', 'costpack', 'costperpack', 'costeach', 'costperunit', 'cost', 'price', 'yourprice', 'saleprice', 'salesprice', 'ourprice'], true],
  ['qty', 'Quantity', ['quantity', 'qty', 'units', 'count', 'qtybought', 'qtypurchased', 'qtyordered'], true],
  ['total', 'Total', ['total', 'linetotal', 'totalprice', 'amount', 'extprice', 'extendedprice', 'totalcost']],
  ['taxEach', 'Tax per pack', ['taxeach', 'taxpack', 'taxperpack', 'taxperitem', 'taxperunit', 'taxunit', 'taxitem']],
  ['lineTax', 'Line Tax', ['linetax', 'taxamount', 'vatamount', 'taxamt']],
  ['receiptTax', 'Receipt Tax', ['receipttax', 'totaltax', 'taxtotal']],
  ['taxPct', 'Tax %', ['taxpct', 'tax', 'taxrate', 'vatpct', 'vat', 'vatrate', 'taxpercent']],
  ['packOf', 'Pack Of', ['packof', 'packsize', 'unitsperpack', 'pack', 'perpack', 'casepack', 'casesize', 'innerpack']],
  ['unit', 'Unit', ['unit', 'soldby', 'uom']],
  ['size', 'Size', ['size']],
  ['sizeUnit', 'Size Unit', ['sizeunit', 'weightunit']],
  ['expiry', 'Expiry Date', ['expirydate', 'expiry', 'expiration', 'expirationdate', 'bestbefore', 'bestby', 'exp', 'expdate']],
  ['barcode', 'Barcode', ['barcode', 'upc', 'ean', 'gtin', 'upccode']],
  ['weight', 'Weight (kg)', ['weightkg', 'weight', 'kg']],
  ['currency', 'Currency', ['currency']],
  ['notes', 'Notes', ['notes', 'note', 'comments', 'comment', 'remarks', 'remark']],
];
/** the template's own columns, in its order (what "Download in template form" writes) */
const TPL_HEAD = ['Receipt', 'Date', 'Supplier', 'Description', 'Quantity', 'Price Each', 'Tax %', 'Total', 'Line Tax', 'Line Total', 'Receipt Tax', 'Category', 'Subcategory', 'Condition', 'Bought From', 'Brand', 'Model', 'Shelf Price', 'Selling Price', 'Pack Of', 'Unit', 'Size', 'Size Unit', 'Expiry Date', 'Barcode', 'Weight (kg)', 'Notes'];
const colNorm = (h) => String(h ?? '').toLowerCase().replace(/%/g, 'pct').replace(/[^a-z0-9]/g, '');
/** a column name in the file: a French one ("Prix unitaire", from a template downloaded in French) is read as its English name */
const enCol = (h) => { const t = String(h ?? '').trim(); const u = typeof untr === 'function' ? untr(t) : t; return u !== t ? u : window.PurchaseTpl ? PurchaseTpl.unFr(t) : t; }; // the app's French, or the template's (the app may be in English)
const colKey = (h) => colNorm(enCol(h));
const colLetter = (i) => XLSX.utils.encode_col(i);
const cellTxt = (v) => String(v ?? '').trim();
const STORE_RE = /costco|sam'?s\s*club|wal-?mart|target|total\s*wine|dollar\s*(tree|general)|b-?stock|amazon|best\s*buy|home\s*depot|lowe'?s|kroger|aldi|publix|bj'?s|cvs|walgreens|trader\s*joe|whole\s*foods|marshalls|tj\s*maxx|ross|macy|kohl|ebay|liquidat|h-?e-?b\b|safeway|wegmans|meijer|food\s*lion|ikea|staples|office\s*depot|five\s*below|big\s*lots|burlington|sephora|ulta|carrefour|santa\s*lucia|mahima|casino|super\s*u|market|supermarch|march[eé]|store|shop|boutique|wholesale/i;
/** the row with the column names: the one (of the first 25) whose cells best match the template's names */
function colHeaderRow(rows) {
  let best = { hr: -1, score: 0 };
  for (let i = 0; i < Math.min(25, rows.length); i++) {
    const got = new Set(); (rows[i] || []).forEach((c) => { const n = colKey(c); if (!n) return; const t = TPL_COLS.find((f) => f[2].includes(n)); if (t) got.add(t[0]); });
    if (got.size > best.score) best = { hr: i, score: got.size };
  }
  return best;
}
/** template column → the file's columns ([first choice, used when it is empty]) — by name, then the seller by what is in it */
function colAutoMap(rows, hr) {
  const head = (rows[hr] || []).map((h) => colKey(h)); const map = {}; const used = new Set(); const why = {};
  const width = rows.reduce((a, r) => Math.max(a, (r || []).length), 0);
  TPL_COLS.forEach(([k, , names]) => {
    const hits = []; names.forEach((n, rank) => head.forEach((h, c) => { if (h === n && !used.has(c)) hits.push([rank, c]); }));
    hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (hits.length) { map[k] = hits.slice(0, k === 'shelf' ? 2 : 1).map((x) => x[1]); map[k].forEach((c) => used.add(c)); }
  });
  // looser names: "Item Desc.", "Store name", "Date bought" …
  const loose = { name: /descr|product|article/, vendor: /seller|vendor|store|supplier|merchant/, date: /date/, qty: /qty|quantit/, barcode: /upc|ean|barcode/ };
  Object.entries(loose).forEach(([k, re]) => { if (map[k]) return; const c = head.findIndex((h, i) => h && re.test(h) && !used.has(i) && !/exp|ship|best|total|tax/.test(h)); if (c >= 0) { map[k] = [c]; used.add(c); } });
  // the seller: when no column is named for it (or that column is empty), the column whose values are store names
  const vals = (c) => rows.slice(hr + 1).map((r) => cellTxt((r || [])[c])).filter(Boolean);
  if (!map.vendor || !vals(map.vendor[0]).length) {
    const known = new Set(['abroad', 'local'].flatMap((w) => puSellers(w).map((x) => x.name.toLowerCase().trim())));
    let best = null;
    for (let c = 0; c < width; c++) {
      if (Object.entries(map).some(([k, cs]) => k !== 'notes' && k !== 'vendor' && cs.includes(c))) continue;
      const v = vals(c).filter((x) => isNaN(num(x)) || !/^[\d.,\s$-]+$/.test(x)); if (!v.length) continue;
      const hit = v.filter((x) => known.has(x.toLowerCase()) || STORE_RE.test(x)).length / v.length;
      const kinds = new Set(v.map((x) => x.toLowerCase())).size;
      if (hit >= 0.6 && kinds <= Math.max(3, v.length / 3) && (!best || hit > best.hit)) best = { c, hit };
    }
    if (best) { if (map.notes && map.notes[0] === best.c) delete map.notes; map.vendor = [best.c]; why.vendor = 'Found by what is in it: store names'; }
  }
  return { map, why };
}
/** the file's rows as template rows (column name → value); the values are not changed */
function colConvert(rows, hr, map) {
  const out = []; let skipped = 0;
  for (let i = hr + 1; i < rows.length; i++) {
    const r = rows[i] || []; if (!r.some((c) => cellTxt(c) !== '')) continue;
    const get = (k) => { for (const c of map[k] || []) { const v = r[c]; if (cellTxt(v) !== '') return v; } return ''; };
    const o = { __row: i };
    TPL_COLS.forEach(([k, label]) => { if (k === 'taxEach') return; const v = get(k); if (v !== '') o[label] = typeof v === 'string' ? v.trim() : v; });
    const te = get('taxEach'); if (te !== '' && o['Line Tax'] == null) o['Line Tax'] = Math.round(num(te) * (num(get('qty')) || 1) * 1e4) / 1e4; // tax per pack × packs = the line's tax
    if (!cellTxt(o.Description)) { skipped++; continue; } // totals, notes, empty item rows
    out.push(o);
  }
  return { rows: out, skipped };
}
const colRows = (ws) => XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: true, raw: true });
/** the tab to read and how: `direct` = already the template (column names on row 1, the template's own names) */
function colPick(wb) {
  let best = null;
  wb.SheetNames.forEach((n, i) => {
    const ws = wb.Sheets[n]; if (!ws || !ws['!ref']) return; const rows = colRows(ws); if (!rows.length) return;
    const h = colHeaderRow(rows); const pref = /purch|manifest|item/i.test(n) ? 0.5 : 0;
    if (!best || h.score + pref > best.score + best.pref) best = { sheet: n, rows, hr: h.hr, score: h.score, pref };
  });
  if (!best || best.hr < 0) return best ? Object.assign(best, { hr: 0 }, colAutoMap(best.rows, 0)) : null;
  const am = colAutoMap(best.rows, best.hr);
  const head = best.rows[best.hr].map(cellTxt);
  const exact = (k, label) => am.map[k] && colKey(head[am.map[k][0]]) === colNorm(label);
  best.direct = best.hr === 0 && !am.why.vendor && exact('name', 'Description') && exact('qty', 'Quantity') && (exact('price', 'Price Each') || exact('total', 'Total'));
  return Object.assign(best, am);
}
const COLMAP_KEY = 'aahsso-colmap';
function colMapSheet(wb, fileName, pick) {
  return new Promise((done) => {
    const st = { sheet: pick.sheet, rows: pick.rows, hr: pick.hr, map: pick.map, why: pick.why, off: XLSX.utils.decode_range(wb.Sheets[pick.sheet]['!ref']).s };
    const sig = () => st.sheet + '|' + (st.rows[st.hr] || []).map(colNorm).join('|');
    const remember = () => { try { const m = JSON.parse(localStorage.getItem(COLMAP_KEY) || '{}'); return m[sig()]; } catch (e) { return null; } };
    const applyRemembered = () => { const r = remember(); if (r && r.map) { st.map = r.map; st.why = {}; st.same = true; } else st.same = false; };
    applyRemembered();
    const sh = openSheet({ title: 'Match your file to the template', wide: true, body: '<div id="cmBody"></div>',
      foot: '<button class="btn" id="cmDl">' + ic('dl') + 'Download in template form</button><button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="cmGo">' + ic('check') + 'Use this file</button>' });
    sh._onClose = () => done(null);
    const width = () => st.rows.reduce((a, r) => Math.max(a, (r || []).length), 0);
    const result = () => { const cv = colConvert(st.rows, st.hr, st.map); let lines = []; try { lines = parsePurchaseRows(cv.rows); } catch (e) { /* shown as no items */ } return Object.assign(cv, { lines }); };
    const draw = () => {
      const head = st.rows[st.hr] || []; const W = width(); const res = result(); const L = res.lines;
      const units = L.reduce((a, l) => a + (num(l.qty) || 0), 0), sub = L.reduce((a, l) => a + num(l.unitCost) * (num(l.qty) || 0), 0);
      const nRec = L.length ? receiptGroups(L).length : 0;
      const ex = (k) => { const cs = st.map[k] || []; const out = []; for (let i = st.hr + 1; i < st.rows.length && out.length < 3; i++) { const r = st.rows[i] || []; let v = ''; for (const c of cs) if (cellTxt(r[c]) !== '') { v = r[c]; break; } if (cellTxt(v) === '') continue; v = (k === 'date' || k === 'expiry') ? xlDate(v) : cellTxt(v); if (!out.includes(v)) out.push(v); } return out.map((v) => '<span class="cm-ex" translate="no">' + esc(String(v).slice(0, 42)) + '</span>').join(''); };
      const opt = (c) => colLetter(c + st.off.c) + ' · ' + (cellTxt(head[c]) || '(no name)');
      const row = ([k, label, , req]) => {
        const cs = st.map[k] || []; const missing = req && !cs.length && !(k === 'price' && (st.map.total || []).length);
        return '<tr' + (missing ? ' class="cm-miss"' : '') + '><td><b>' + esc(label) + '</b>' + (req ? ' <span class="cm-req">*</span>' : '') + (k === 'taxEach' ? '<span class="sub">becomes Line Tax (× quantity)</span>' : '') + (st.why[k] ? '<span class="sub">' + esc(st.why[k]) + '</span>' : '') + '</td>' +
          '<td><select class="inp" data-cm="' + k + '"><option value="">— not in my file —</option>' + Array.from({ length: W }, (_, c) => '<option translate="no" value="' + c + '"' + (cs[0] === c ? ' selected' : '') + '>' + esc(opt(c)) + '</option>').join('') + '</select>' +
          (cs.length > 1 ? '<span class="sub">when empty: <span translate="no">' + esc(opt(cs[1])) + '</span></span>' : '') + '</td><td class="cm-exs">' + (cs.length ? ex(k) : '') + '</td></tr>';
      };
      $('#cmBody', sh).innerHTML =
        '<p class="small mb">' + esc(fileName) + ' is laid out differently from the template. Check which of its columns holds each detail — nothing in your file is changed.</p>' +
        '<div class="grid2 mb">' + (wb.SheetNames.length > 1 ? field('Tab', sel('cmTab', wb.SheetNames, st.sheet, 'translate="no"')) : '<div></div>') +
          field('Column names are on row', sel('cmHr', Array.from({ length: Math.min(25, st.rows.length) }, (_, i) => [String(i), String(i + 1 + st.off.r) + (cellTxt((st.rows[i] || []).find((c) => cellTxt(c))) ? ' · ' + cellTxt((st.rows[i] || []).filter((c) => cellTxt(c)).slice(0, 3).join(', ')).slice(0, 50) : '')]), String(st.hr), 'translate="no"')) + '</div>' +
        (st.same ? '<div class="alert info mb">' + ic('check', 'sm') + '<div>Same layout as a file you used before — matched the same way.</div></div>' : '') +
        (L.length ? '<div class="alert ok mb cm-sum">' + ic('check', 'sm') + '<div><b>' + fmt(L.length) + ' item line' + (L.length === 1 ? '' : 's') + '</b> · ' + fmt(units) + ' unit' + (units === 1 ? '' : 's') + ' · ' + fmt(nRec) + ' receipt' + (nRec === 1 ? '' : 's') + ' · ' + money(sub, (L[0] && L[0].currency) || 'USD') + ' before tax' + (res.skipped ? '<span class="sub">' + res.skipped + ' row' + (res.skipped === 1 ? '' : 's') + ' without an item name left out (totals, notes)</span>' : '') + '</div></div>'
          : '<div class="alert bad mb cm-sum">No items found yet: choose the columns with the item names (Description), the quantity and the price.</div>') +
        '<div class="card tw"><table class="t nonum cm-t"><thead><tr><th>Template column</th><th>Column in your file</th><th>First values</th></tr></thead><tbody>' + TPL_COLS.filter((c) => (st.map[c[0]] || []).length || c[3]).map(row).join('') + '</tbody></table></div>' +
        (TPL_COLS.some((c) => !(st.map[c[0]] || []).length && !c[3]) ? '<details class="cm-more mt"' + (st.more ? ' open' : '') + '><summary>Other template columns, not found in your file (' + TPL_COLS.filter((c) => !(st.map[c[0]] || []).length && !c[3]).length + ')</summary><div class="card tw mt"><table class="t nonum cm-t"><tbody>' + TPL_COLS.filter((c) => !(st.map[c[0]] || []).length && !c[3]).map(row).join('') + '</tbody></table></div></details>' : '');
      const d = $('.cm-more', sh); if (d) d.addEventListener('toggle', () => { st.more = d.open; });
    };
    sh.addEventListener('change', (e) => {
      const t = e.target;
      if (t.name === 'cmTab') { st.sheet = t.value; st.rows = colRows(wb.Sheets[st.sheet]); st.off = XLSX.utils.decode_range(wb.Sheets[st.sheet]['!ref'] || 'A1').s; const h = colHeaderRow(st.rows); st.hr = Math.max(0, h.hr); Object.assign(st, colAutoMap(st.rows, st.hr)); applyRemembered(); }
      else if (t.name === 'cmHr') { st.hr = +t.value; Object.assign(st, colAutoMap(st.rows, st.hr)); applyRemembered(); }
      else if (t.dataset && t.dataset.cm) { const k = t.dataset.cm; if (t.value === '') delete st.map[k]; else st.map[k] = [+t.value]; delete st.why[k]; st.same = false; }
      else return;
      draw();
    });
    draw();
    $('#cmGo', sh).onclick = () => {
      const res = result(); if (!res.lines.length) return toast('No items found yet — choose the Description, Quantity and Price Each columns', true);
      try { const m = JSON.parse(localStorage.getItem(COLMAP_KEY) || '{}'); m[sig()] = { map: st.map }; const keys = Object.keys(m); if (keys.length > 30) delete m[keys[0]]; localStorage.setItem(COLMAP_KEY, JSON.stringify(m)); } catch (e) { /* private mode: not remembered */ }
      sh._onClose = null; closeSheet(); done(res.lines);
    };
    $('#cmDl', sh).onclick = () => {
      const res = result(); if (!res.rows.length) return toast('No items found yet — match the columns first', true);
      const extra = ['Tax %', 'Currency'].filter((h) => res.rows.some((r) => r[h] != null));
      const rows = res.rows.map((r) => { const o = {}; TPL_HEAD.concat(extra).forEach((h) => { let v = r[h] ?? ''; if ((h === 'Date' || h === 'Expiry Date') && v !== '') v = xlDate(v); o[h] = v; }); return o; });
      xlsxDownload(fileName.replace(/\.(xlsx?|csv)$/i, '') + ' (template).xlsx', { Purchases: rows });
      toast('Saved in template form: ' + rows.length + ' rows');
    };
  });
}
/** imported lines (Excel or a scanned receipt) into the purchase: several receipts → one purchase each (recommended) or all here */
async function puLoad(sh, lines, from) {
  // items already in this purchase: the file replaces them (so nothing is counted twice), or is added to them
  if (sh._rows.some((r) => r.name.trim())) {
    const n = sh._rows.filter((r) => r.name.trim()).length;
    const box = openSheet({ title: 'This purchase already has items', body: '<p class="small">It has ' + n + ' item line' + (n === 1 ? '' : 's') + '. Replace them with the file, so nothing is counted twice? Add only when the file is the rest of this same receipt.</p>',
      foot: '<button class="btn" id="riAdd">Add to them</button><button class="btn pri grow" id="riRep">Replace them</button>' });
    const how = await new Promise((ok) => { $('#riRep', box).onclick = () => ok('rep'); $('#riAdd', box).onclick = () => ok('add'); box._onClose = () => ok(null); });
    if (K.sheets.includes(box)) { box._onClose = null; closeSheet(); }
    if (!how) return;
    if (how === 'rep') puClear(sh);
  }
  if (puq()) { if (!(await confirmBox('Receipts from an earlier file are still waiting to be saved (' + puq().groups.length + '). Drop them and use this file?', 'Use this file'))) return; puqSet(null); } // one file at a time
  const added = puAddCats(lines); // the sheet's categories join the business's list straight away (in the background)
  const nc = added.filter((x) => !x.includes(' › ')), ns = added.length - nc.length;
  if (added.length) setTimeout(() => toast((nc.length ? 'New categories from the file: ' + nc.slice(0, 4).join(', ') + (nc.length > 4 ? ' +' + (nc.length - 4) : '') : 'New subcategories from the file') + (ns ? ' · ' + ns + ' subcategor' + (ns === 1 ? 'y' : 'ies') : '') + ' — added to your settings'), 2600);
  const groups = receiptGroups(lines);
  if (groups.length > 1) { // several receipts: one purchase each (recommended), or everything here
    const key = (g) => [...new Set(g.map((l) => String(l.vendor).toLowerCase().trim()))].sort().join(',') + '|' + [...new Set(g.map((l) => l.purchaseDate))].sort().join(',');
    const same = groups.every((g) => key(g) === key(groups[0])); // one seller and one date: they can be one purchase
    const tot = groups.flat(); const sum = tot.reduce((a, l) => a + num(l.unitCost) * num(l.qty), 0);
    const nAll = combineLines(tot).length, nEach = groups.reduce((a, g) => a + combineLines(g).length, 0);
    const box = openSheet({ title: 'This file has ' + groups.length + ' receipts', body: '<p class="small"><b>One purchase per receipt</b> (recommended): each receipt is saved with its own suppliers, dates, payment and tax, one after the other.<br><b>All in one purchase</b>: one purchase and one payment for the whole file' + (same ? '.' : ' — each line keeps its own supplier, date and tax.') + '</p><div class="tiny muted mb">' + tot.length + ' lines · ' + fmt(tot.reduce((a, l) => a + num(l.qty), 0)) + ' items · ' + money(sum, (tot[0] || {}).currency || 'USD') + ' before tax</div>' +
      (nAll < tot.length ? '<label class="toggle ri-merge mb"><input type="checkbox" id="riMerge" checked><span><b>Add up the same items</b> — the same product on several lines becomes one line with the quantities added (the money stays exactly the same).<span class="sub">All in one purchase: <b>' + tot.length + ' lines → ' + nAll + '</b> · One purchase per receipt: <b>' + tot.length + ' → ' + nEach + '</b> (each purchase is added up on its own)</span></span></label>' : '') +
      '<div class="tw ri-tw"><table class="t ri-t" data-multi><thead><tr><th>' + tr('Receipt') + '</th><th>' + tr('Supplier') + '</th><th>' + tr('Date') + '</th><th class="r">' + tr('Lines') + '</th><th class="r">' + tr('Items') + '</th><th class="r">' + tr('Before tax') + '</th></tr></thead><tbody>' +
        groups.map((g) => '<tr><td>' + esc(g[0].poNumber || '—') + '</td><td>' + esc(supNames(g) || tr('Supplier not given')) + '</td><td class="nowrap">' + esc(dateSpan(g)) + '</td><td class="r">' + g.length + '</td><td class="r">' + fmt(g.reduce((a, l) => a + num(l.qty), 0)) + '</td><td class="r money">' + money(g.reduce((a, l) => a + num(l.unitCost) * num(l.qty), 0), g[0].currency || (tot[0] || {}).currency || 'USD') + '</td></tr>').join('') + '</tbody></table></div>',
      foot: '<button class="btn" id="riAll">All in one purchase</button><button class="btn pri grow" id="riOne">One purchase per receipt</button>' });
    const pick = await new Promise((ok) => { $('#riOne', box).onclick = () => ok('one'); $('#riAll', box).onclick = () => ok('all'); box._onClose = () => ok(null); });
    const merge = !$('#riMerge', box) || $('#riMerge', box).checked;
    if (K.sheets.includes(box)) { box._onClose = null; closeSheet(); }
    if (!pick) return;
    if (pick === 'one') { const gs = merge ? groups.map((g) => combineLines(g)) : groups; puqSet({ groups: gs, total: gs.length, done: 0 }); return puqOpen(sh); }
    const all = merge ? combineLines(lines) : lines;
    return puFill(sh, all, groups.length + ' receipts in one purchase · ' + (all.length < lines.length ? lines.length - all.length + ' repeated lines added together · ' : ''), { mixed: groups.length });
  }
  const one = combineLines(lines); // one receipt: the same item twice is one line
  puFill(sh, one, (from || '') + (one.length < lines.length ? lines.length - one.length + ' repeated line' + (lines.length - one.length === 1 ? '' : 's') + ' added together · ' : ''));
}
/* ---------- the same item on several lines → one line ----------
 * Same item = same name (case and spaces aside), condition, pack size and unit. The quantities are added; the money
 * stays exactly the same: price each = the lines' cost ÷ all their units (a weighted average, to the millionth), the
 * tax = the lines' tax added up (to the cent). Where each part came from is kept in the line's notes. The same name
 * with another pack size stays a line of its own, marked ⚠ to check. Lines without a price are left as they are. */
function combineLines(src) {
  const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const lines = src.map((l) => Object.assign({}, l));
  const key = (l) => [norm(l.name), norm(l.vendor), l.condition || 'New', Math.max(1, Math.floor(num(l.packOf) || 1)), norm(l.unit), l.currency || ''].join('|');
  const m = new Map(); lines.forEach((l) => { const k = String(l.unitCost).trim() === '' ? 'np|' + Math.random() : key(l); if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
  const packs = new Map(); lines.forEach((l) => { const n = norm(l.name); if (!packs.has(n)) packs.set(n, new Set()); packs.get(n).add(Math.max(1, Math.floor(num(l.packOf) || 1))); });
  const r2 = (v) => Math.round(v * 100) / 100; const out = [];
  const addCk = (l, t) => { if (!String(l.check || '').includes(t)) l.check = [l.check, t].filter(Boolean).join('; '); };
  for (const g of m.values()) {
    if (packs.get(norm(g[0].name)).size > 1) g.forEach((l) => addCk(l, 'CHECK [Pack Of]: the same item is also in the file with another Pack Of'));
    if (g.length === 1) { out.push(g[0]); continue; }
    const f = g[0]; const q = g.reduce((a, l) => a + num(l.qty), 0); const V = g.reduce((a, l) => a + num(l.unitCost) * num(l.qty), 0);
    const anyTax = g.some((l) => l.taxFix != null || String(l.taxPct ?? '') !== '');
    const T = g.reduce((a, l) => a + (l.taxFix != null ? num(l.taxFix) : Math.round(num(l.unitCost) * num(l.qty) * num(l.taxPct)) / 100), 0);
    const same = (k) => g.every((l) => String(l[k] ?? '') === String(f[k] ?? ''));
    const first = (k) => (g.find((l) => String(l[k] ?? '').trim() !== '') || f)[k];
    const rp = g.filter((l) => num(l.regularPrice) > 0); const rq = rp.reduce((a, l) => a + num(l.qty), 0);
    const dates = g.map((l) => l.purchaseDate).filter(Boolean).sort(); const exps = g.map((l) => l.expiry).filter(Boolean).sort();
    const recs = [...new Set(g.map((l) => receiptLabel([l])))];
    const c = Object.assign({}, f, {
      qty: q, unitCost: String(Math.round(V / q * 1e6) / 1e6), _lineV: V, total: '',
      taxPct: anyTax ? String(V ? Math.round(T / V * 1e8) / 1e6 : 0) : '', taxFix: anyTax ? r2(T) : null,
      regularPrice: rq ? r2(rp.reduce((a, l) => a + num(l.regularPrice) * num(l.qty), 0) / rq) : '',
      vendor: same('vendor') ? f.vendor : '', purchaseDate: dates.length ? dates[dates.length - 1] : f.purchaseDate, poNumber: same('poNumber') ? f.poNumber : '',
      expiry: exps[0] || '', barcode: first('barcode'), category: first('category'), subcategory: first('subcategory'), brand: first('brand'), model: first('model'), weight: first('weight'),
      check: [...new Set(g.flatMap((l) => String(l.check || '').split('; ')).filter(Boolean))].join('; '),
      notes: [...new Set(g.map((l) => String(l.notes || '').trim()).filter(Boolean))].concat(['Added up from ' + g.length + ' lines' + (recs.length > 1 ? ' on ' + recs.length + ' receipts' : '') + ': ' + g.map((l) => [l.vendor, l.purchaseDate ? fmtDate(l.purchaseDate) : ''].filter(Boolean).join(' ') + ' ×' + fmt(num(l.qty)) + ' at ' + num(l.unitCost)).join('; ')]).join('; '),
      _label: (recs.length === 1 ? recs[0] : recs.length + ' receipts') + ' · ' + g.length + ' lines added up', _combined: g.length,
    });
    if (!same('receiptKey')) { delete c.receiptKey; delete c.receiptTax; }
    out.push(c);
  }
  return out;
}
/** categories (and subcategories) from the sheet that the business does not have yet: added to its list */
function puAddCats(lines) {
  const cur = stockCats(); const base = JSON.parse(JSON.stringify(cur)); const added = [];
  const findCi = (list, v) => list.find((x) => x.toLowerCase() === v.toLowerCase());
  lines.forEach((l) => {
    let c = String(l.category || '').trim(); if (!c) return;
    const k = findCi(Object.keys(base), c); if (k) c = l.category = k; else { base[c] = []; added.push(c); } // "wine" joins "Wine"
    const sc = String(l.subcategory || '').trim(); if (!sc) return;
    const ks = findCi(base[c], sc); if (ks) l.subcategory = ks; else { base[c].push(sc); added.push(c + ' › ' + sc); }
  });
  if (!added.length || !can('settings')) return []; // no right to change settings: the items keep their category all the same
  saveSettings({ categories: base }).catch(() => {}); // the list changes at once, the server copy in the background
  return added;
}
/** empty the purchase: its items, tax, seller, date and receipt no. (the file fills them again) */
function puClear(sh) {
  sh._rows = [];
  const t = $('#puTax', sh); if (t) t.value = '';
  const pick = $('#puSeller', sh); if (pick) pick.value = ''; $('#puNewSel', sh).classList.add('hide');
  ['vendor', 'vendorPhone', 'poNumber'].forEach((n) => { const i = $('[name=' + n + ']', sh); if (i) i.value = ''; });
  const d = $('[name=purchaseDate]', sh); if (d) d.value = todayStr();
}
/* ---------- receipts of a file saved one after the other ----------
 * The receipts still to save are kept on this device (a closed window or a refresh loses nothing). A receipt of the file
 * opens only from here (Continue on the Buy page, or after the previous one is saved) — never inside another purchase. */
const PUQ_KEY = () => 'aahsso-puq-' + ((K.info && K.info.tenant && K.info.tenant.id) || 'local');
function puq() { if (K._puq === undefined) { try { K._puq = JSON.parse(localStorage.getItem(PUQ_KEY()) || 'null'); } catch (e) { K._puq = null; } } return K._puq && K._puq.groups && K._puq.groups.length ? K._puq : null; }
function puqSet(q) { K._puq = q; try { if (q && q.groups.length) localStorage.setItem(PUQ_KEY(), JSON.stringify(q)); else localStorage.removeItem(PUQ_KEY()); } catch (e) { } }
/** the next receipt of the file, in `sh` (or a new purchase window) */
function puqOpen(sh) {
  const q = puq(); if (!q) return;
  sh = sh || purchaseForm(); const g = q.groups[0]; sh._queued = true;
  sh._onClose = () => { const r = puq(); if (r) { toast('Paused — ' + r.groups.length + ' receipt' + (r.groups.length === 1 ? '' : 's') + ' still to save. Tap Continue on the Buy page.'); scheduleRender(); } };
  puFill(sh, g, 'Receipt ' + (q.done + 1) + ' of ' + q.total + ' (' + receiptLabel(g) + ') · ');
  sh._step = { n: q.done + 1, total: q.total, label: receiptLabel(g) };
  const t = $('.sh h2', sh); if (t) t.textContent = 'New purchase · ' + sh._step.n + '/' + q.total;
  const box = $('#puStep', sh); if (box) { box.innerHTML = puqStepHTML(sh._step); box.classList.remove('hide'); }
}
/** "Receipt 3 of 10" with one segment per receipt: saved, this one, still to come */
function puqStepHTML(st) {
  const left = st.total - st.n; const saved = (puq() || {}).saved || []; const off = (st.n - 1) - saved.length; // receipts saved before this was kept: not listed
  const dot = (i) => i < st.n - 1 ? (i >= off ? '<button type="button" class="ok" data-a="puqView" data-i="' + (i - off) + '" title="' + esc(tr('See receipt') + ' ' + (i + 1) + ': ' + ((saved[i - off] || {}).label || '')) + '" aria-label="' + esc(tr('See receipt') + ' ' + (i + 1)) + '"></button>' : '<i class="ok"></i>') : '<i class="' + (i === st.n - 1 ? 'on' : '') + '"></i>';
  return '<div class="pu-step-t"><b>Receipt ' + st.n + ' of ' + st.total + '</b><span>' + esc(st.label) + '</span><span class="pu-step-n">' + (saved.length ? '<button type="button" class="linkbtn" data-a="puqList">' + (st.n - 1) + ' saved · ' + tr('see them') + '</button>' : (st.n - 1) + ' saved') + ' · ' + left + ' after this one</span></div>' +
    '<div class="pu-dots" role="progressbar" aria-valuemin="0" aria-valuemax="' + st.total + '" aria-valuenow="' + (st.n - 1) + '">' + Array.from({ length: st.total }, (_, i) => dot(i)).join('') + '</div>';
}
/** a receipt of the file already saved: its purchase, on top (the receipt being typed stays as it is) */
A.puqView = (el) => {
  const s = ((puq() || {}).saved || [])[+el.dataset.i]; if (!s) return;
  const g = purchaseGroups(K.raw.lots).find((x) => x.txnId === s.txn);
  if (!g) return toast(tr('Still saving this receipt — try again in a moment'), true);
  while (K.sheets.length && K.sheets[K.sheets.length - 1]._puqList) closeSheet();
  A.openPurchase({ dataset: { k: g.key } });
};
A.puqList = () => {
  const saved = (puq() || {}).saved || []; if (!saved.length) return;
  const box = openSheet({ title: tr('Receipts saved from your file'), body: '<p class="small muted mb">' + tr('Tap one to see it. The receipt you are on stays open.') + '</p><div class="card list">' + saved.map((x, i) => '<div class="li" role="button" tabindex="0" data-a="puqView" data-i="' + i + '"><div class="grow"><b>' + esc(x.label || x.txn) + '</b><div class="tiny muted">' + esc(x.txn) + (x.total ? ' · ' + esc(x.total) : '') + '</div></div>' + ic('chev', 'sm') + '</div>').join('') + '</div>', foot: '<button class="btn grow" data-a="sheetClose">' + tr('Close') + '</button>' });
  box._puqList = true;
};
/** the receipt in the window was saved: on to the next one (kept in the list of saved ones) */
function puqSaved(txn, label, total) {
  const q = puq(); if (!q) return; q.groups.shift(); q.done++; if (txn) (q.saved = q.saved || []).push({ txn, label: label || '', total: total || '' }); puqSet(q);
  if (puq()) setTimeout(() => puqOpen(), 400); else { toast('All ' + q.total + ' receipts of the file are saved'); scheduleRender(); }
}
A.puqGo = () => puqOpen();
A.puqDrop = async () => { const q = puq(); if (!q) return; if (!(await confirmBox('Drop the ' + q.groups.length + ' receipt' + (q.groups.length === 1 ? '' : 's') + ' not saved yet? The ones already saved stay.', 'Drop them', true))) return; puqSet(null); scheduleRender(); };
/** Buy page: receipts of a file still to save */
function puqBanner() {
  const q = puq(); if (!q) return '';
  return '<div class="alert info mb puq"><div class="grow"><b>' + q.groups.length + ' receipt' + (q.groups.length === 1 ? '' : 's') + ' of your file still to save</b> (' + q.done + ' of ' + q.total + ' saved' + ((q.saved || []).length ? ' · <button type="button" class="linkbtn" data-a="puqList">' + tr('see them') + '</button>' : '') + ') · next: ' + esc(receiptLabel(q.groups[0])) + '<div class="pu-dots mt">' + Array.from({ length: q.total }, (_, i) => '<i class="' + (i < q.done ? 'ok' : '') + '"></i>').join('') + '</div></div><button class="btn sm" data-a="puqDrop">Drop</button><button class="btn sm pri" data-a="puqGo">' + ic('check', 'sm') + 'Continue</button></div>';
}

/* ---------- scan a receipt or invoice (photos or PDF): read by Claude on the server, then the same rows as the Excel template ---------- */
const SCAN_MAX_BYTES = 4 * 1024 * 1024;
/** a photo made lighter for mobile data: at most ~2000 px on the long side and ~3.5 million pixels, JPEG — still sharp enough to read */
async function shrinkPhoto(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height), Math.sqrt(3.5e6 / (bmp.width * bmp.height)));
    if (k === 1 && file.size < 900e3 && /jpe?g|png|webp/.test(file.type)) { bmp.close && bmp.close(); return file; } // already small
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
    return (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85))) || file;
  } catch (e) { return file; } // a format this browser cannot draw: sent as it is (the server says if it cannot read it)
}
const fileB64 = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = () => no(new Error('Could not read the file')); r.readAsDataURL(b); });
/** what the AI read → rows with the receipt template's column names (parsePurchaseRows then works exactly as for Excel) */
function scanRows(list) {
  const r2 = (v) => Math.round(v * 100) / 100; const out = [];
  list.forEach((x, ri) => {
    const lineV = (l) => (l.lineTotal != null ? l.lineTotal : l.unitPrice != null ? l.unitPrice * (l.quantity || 1) : 0);
    const sum = x.lines.reduce((a, l) => a + lineV(l), 0);
    const noLineTax = x.lines.every((l) => l.taxPct == null && l.taxAmount == null);
    const rTax = noLineTax && x.tax > 0 ? x.tax : ''; // one tax for the whole receipt: its amount, shared over the lines by cost
    const rc = x.checks.slice();
    const tol = (v) => Math.max(Number.isInteger(v) ? 1 : 0.02, Math.abs(v) * 0.005);
    if (x.subtotal != null && Math.abs(sum - x.subtotal) > tol(x.subtotal)) rc.push('the lines add up to ' + r2(sum) + ', the receipt subtotal is ' + x.subtotal);
    else if (x.subtotal == null && x.total != null && x.tax == null && noLineTax && Math.abs(sum - x.total) > tol(x.total)) rc.push('the lines add up to ' + r2(sum) + ', the receipt total is ' + x.total);
    x.lines.forEach((l, i) => {
      const notes = l.checks.map((c) => 'CHECK [' + (c.field || 'Line').replace(/[\[\];|]/g, ' ').trim() + ']: ' + String(c.reason).replace(/[;|]/g, ','));
      if (i === 0) rc.forEach((m) => notes.push('CHECK [Receipt]: ' + String(m).replace(/[;|]/g, ',')));
      out.push({ __scanGroup: ri, Date: x.date, Supplier: x.seller, Receipt: x.receiptNo, Currency: x.currency, Description: l.description, Brand: l.brand, Model: l.model, Category: l.category, Unit: l.unit,
        Quantity: l.quantity == null ? '' : l.quantity, 'Price Each': l.unitPrice == null ? '' : l.unitPrice, Total: l.lineTotal == null ? '' : l.lineTotal,
        'Tax %': l.taxPct != null ? l.taxPct : l.taxAmount != null && lineV(l) > 0 ? Math.round(l.taxAmount / lineV(l) * 1e6) / 1e4 : '', 'Total Tax': rTax, Notes: notes.join(' | ') });
    });
  });
  return out;
}
A.scanPurchase = () => { purchaseForm(); const sh = K.sheets[K.sheets.length - 1]; const b = sh && $('[data-a=puScan]', sh); if (b) A.puScan(b); };
A.puScan = async (el) => {
  const sh = puSheet(el);
  if (!(K.info && K.info.receiptScan)) return toast('Receipt scanning is not set up yet', true);
  const files = await snapPhoto({ multiple: true, accept: 'image/*,application/pdf,.pdf', title: 'Photograph the receipt' }); if (!files) return; // every page: snap them one after another
  if (files.length > 8) return toast('At most 8 photos or PDFs at a time', true);
  const wait = openSheet({ title: 'Reading your receipt', body: LOADER_IN + '<p class="small muted" style="text-align:center;margin-top:-60px">This takes about 10 to 30 seconds. Keep this page open.</p>' });
  const done = () => { if (K.sheets.includes(wait)) { wait._onClose = null; closeSheet(); } };
  let r;
  try {
    const parts = []; let size = 0;
    for (const f of files) {
      const b = f.type === 'application/pdf' || /\.pdf$/i.test(f.name) ? f : await shrinkPhoto(f);
      size += b.size; if (size > SCAN_MAX_BYTES) throw new Error('The files are too large together (more than 4 MB) — send fewer pages at a time');
      parts.push({ data: await fileB64(b) });
    }
    r = await K.store.req('POST', '/api/purchases/scan', { files: parts, categories: catOpts(), currency: baseCode() });
  } catch (e) { done(); return toast(e.message, true); }
  done();
  if (!K.sheets.includes(sh)) return; // the purchase was closed meanwhile
  if (!r.receipts.length) return toast(r.unreadable || 'No receipt could be read in these files — try a clearer, closer photo', true);
  const lines = parsePurchaseRows(scanRows(r.receipts));
  if (!lines.length) return toast('No items were found on this receipt', true);
  puLoad(sh, lines, 'Read from the receipt · ');
};
/** put imported lines (one receipt) into the purchase: seller, date, receipt no., tax, rows */
function puFill(sh, lines, intro, opts) {
  const fresh = !sh._rows.some((r) => r.name.trim()); // an empty purchase takes its seller, date and receipt no. from the file
  const head = $('#puHead', sh); const setIf = (n, v) => { const i = $('[name=' + n + ']', head); if (i && v && (fresh || !i.value || (n === 'purchaseDate' && i.value === todayStr()))) i.value = v; };
  // several receipts in one purchase: each line keeps its own receipt (seller, date, no.); the purchase takes the seller
  // and date only when all receipts share them (otherwise: the seller is chosen, the date is the last receipt's)
  const nRec = (opts && opts.mixed) || 1;
  const oneSeller = new Set(lines.map((l) => String(l.vendor).toLowerCase().trim())).size === 1, oneDate = new Set(lines.map((l) => l.purchaseDate)).size === 1, onePo = new Set(lines.map((l) => String(l.poNumber || '').trim())).size === 1;
  const mixed = nRec > 1 || !oneSeller || !oneDate; // several receipts, or one receipt with several suppliers or dates: each line keeps its own
  const f0 = mixed ? Object.assign({}, lines[0], { vendor: oneSeller ? lines[0].vendor : '', purchaseDate: lines.reduce((a, l) => (l.purchaseDate > a ? l.purchaseDate : a), ''), poNumber: onePo ? lines[0].poNumber : '' }) : lines[0];
  const mx = $('#puMix', sh); if (mx && fresh) { mx.classList.toggle('hide', !mixed); mx.textContent = !mixed ? '' : (nRec > 1 ? nRec + ' ' + tr('receipts in one purchase') : tr('One receipt') + (oneSeller ? '' : ' · ' + supNames(lines))) + ': ' + tr('each line keeps its own supplier, date and tax (see the columns below).') + (oneSeller ? '' : ' ' + tr('Who you paid is chosen at Review & pay.')); }
  if (fresh) { const pk = $('#puSeller', sh); if (pk) pk.value = ''; $('#puNewSel', sh).classList.add('hide'); ['vendor', 'poNumber'].forEach((n) => { const i = $('[name=' + n + ']', head); if (i) i.value = ''; }); }
  if (f0.currency && sh._setWhere && !sh._rows.some((r) => r.name.trim())) { if (f0.currency === baseCode() && sh._where !== 'local') sh._setWhere('local'); else if (f0.currency !== baseCode() && KC.CURRENCIES.some((c) => c[0] === f0.currency)) { if (sh._where !== 'abroad') sh._setWhere('abroad'); const cs = $('#puCtry', sh), fc = KC.countryOfCurrency(f0.currency); if (cs && fc && fc !== KC.homeCountry(S()) && puCurOf(cs.value) !== f0.currency) { cs.value = fc; sh._setCountry(fc, true); } const pc = $('#puCur', sh); if (pc && pc.value !== f0.currency) { pc.value = f0.currency; $('#puRate', sh).innerHTML = puRateText(f0.currency); } } } // the receipt's currency: bought at home / abroad, in that money (first, as it redraws the seller list)
  const pick = $('#puSeller', sh);
  if (f0.vendor && !pick.value) { // the file names the seller: pick them, or open "New seller" with the name filled in
    const known = [...pick.options].find((o) => o.value.toLowerCase() === f0.vendor.toLowerCase() && o.value !== '__new');
    if (known) pick.value = known.value; else { pick.value = '__new'; $('#puNewSel', sh).classList.remove('hide'); setIf('vendor', f0.vendor); }
  } setIf('poNumber', f0.poNumber); setIf('purchaseDate', f0.purchaseDate);
  if (f0.sourceType && KC.SOURCE_TYPES.includes(f0.sourceType)) $('#puSrc', sh).value = f0.sourceType; else if (/b-?stock|auction/i.test(f0.vendor)) $('#puSrc', sh).value = 'Auction';
  if (lines[0].receiptTax != null && lines.every((l) => l.receiptKey === lines[0].receiptKey) && !sh._rows.some((r) => r.name.trim()) && !$('#puTax', sh).value) { // one receipt, its tax in money
    A.puTaxMode($('#puTaxMode [data-v=amt]', sh)); $('#puTax', sh).value = String(lines[0].receiptTax); lines.forEach((l) => (l.taxPct = ''));
  }
  const rates = [...new Set(lines.map((l) => l.taxPct).filter((t) => t !== ''))];
  const perLine = rates.length > 1 || (mixed && rates.length > 0); // different rates on different lines (or receipts): each line keeps its own
  if (!perLine && rates.length && num(rates[0]) > 0 && !$('#puTax', sh).value) { if (sh._taxMode !== 'amt') A.puTaxMode($('#puTaxMode [data-v=amt]', sh)); $('#puTax', sh).value = String(Math.round(lines.reduce((a, l) => a + num(l.unitCost) * num(l.qty), 0) * num(rates[0])) / 100); } // a rate from the file: its amount
  sh._rows = sh._rows.filter((r) => r.name.trim()).concat(lines.map((l) => puRow({ taxFix: perLine && l.taxFix != null ? l.taxFix : null, fixKey: perLine && l.taxFix != null ? [l.qty, num(l.unitCost), l.taxPct || '0'].join('|') : '', src: { vendor: l.vendor || '', purchaseDate: l.purchaseDate || '', poNumber: l.poNumber || '', sourceType: KC.SOURCE_TYPES.includes(l.sourceType) ? l.sourceType : /b-?stock|auction/i.test(l.vendor || '') ? 'Auction' : '', label: l._label || receiptLabel([l]) }, srcOn: true, code: l.code || '', name: l.name, brand: l.brand, model: l.model, taxPct: perLine ? l.taxPct || '0' : '', check: l.check, category: l.category, subcategory: l.subcategory, qty: String(l.qty), unitCost: l.unitCost === '' ? '' : String(num(l.unitCost)), condition: l.condition, regularPrice: l.regularPrice === '' ? '' : String(l.regularPrice), sellPrice: num(l.sellPrice) > 0 ? String(num(l.sellPrice)) : '', weight: l.weight === '' ? '' : String(l.weight), packOf: String(l.packOf), expiry: l.expiry, barcode: l.barcode, notes: l.notes, unit: l.unit, size: l.size, sizeUnit: l.sizeUnit })));
  sh._draw();
  const noPrice = lines.filter((l) => l.unitCost === '').length;
  const checks = lines.filter((l) => l.check).length;
  toast((intro || '') + lines.length + ' line' + (lines.length === 1 ? '' : 's') + ' imported' + (noPrice ? ' · ' + noPrice + ' without a price' : '') + (checks ? ' · ' + checks + ' to check (⚠)' : '') + ' — check them, then save');
}
/* the template: one short sheet (purchase-tpl.js, the same file as the public page /purchase-template) */
A.tplPurch = () => {
  if (!window.XLSX || !window.PurchaseTpl) return toast('Excel library still loading — try again in a moment', true);
  const lang = window.LANG === 'fr' ? 'fr' : 'en';
  saveFile(PurchaseTpl.fileName(lang), PurchaseTpl.blob(XLSX, todayStr(), lang)); // the app's own translation turns the column names into French
};
/** the link to send to whoever does the buying: the template, with how to fill it, no account needed */
const tplLink = () => location.origin + '/purchase-template' + (window.LANG === 'fr' ? '?lang=fr' : '');
A.tplShare = () => {
  const url = tplLink();
  const sh = openSheet({ title: tr('Purchase template'), body: '<p class="small mb">' + tr('One short Excel sheet: a row per item bought, with its supplier, date, quantity, price and tax. Fill it, then upload it here: New purchase → Import Excel.') + '</p>' +
    '<div class="tpl-link"><input class="inp" id="tplUrl" readonly value="' + esc(url) + '" aria-label="' + esc(tr('Link')) + '"><button type="button" class="btn" id="tplCopy">' + ic('copy', 'sm') + tr('Copy link') + '</button></div>' +
    '<p class="tiny muted mt">' + tr('Send this link to whoever does your buying (an agent, a supplier, a colleague): they download the template without an account.') + '</p>',
    foot: '<button class="btn" data-a="tplPurch">' + ic('dl', 'sm') + tr('Download') + '</button>' + (navigator.share ? '<button class="btn" id="tplNative">' + ic('up', 'sm') + tr('Share') + '</button>' : '') + '<a class="btn pri grow" id="tplWa" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(tr('Please fill this purchase sheet (one row per item) and send it back:') + ' ' + url) + '">' + ic('wa', 'sm') + tr('Send on WhatsApp') + '</a>' });
  $('#tplCopy', sh).onclick = async () => { try { await navigator.clipboard.writeText(url); toast(tr('Link copied')); } catch (e) { const i = $('#tplUrl', sh); i.select(); document.execCommand && document.execCommand('copy'); toast(tr('Link copied')); } };
  const n = $('#tplNative', sh); if (n) n.onclick = () => navigator.share({ title: tr('Purchase template'), url }).catch(() => {});
};

/* ================= 2 · SHIP ================= */
VIEWS.ship = {
  render() {
    const wait = waitingLots().sort((a, b) => (a.purchaseDate || '').localeCompare(b.purchaseDate || ''));
    const waitU = wait.reduce((a, l) => a + num(l.qty), 0);
    const active = shipsIn('ship').sort((a, b) => stIdx(b.status) - stIdx(a.status) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    const later = K.raw.shipments.filter((s) => KC.shipPhase(s.status) !== 'ship' && shipAtPlace(s)).sort((a, b) => (b.receivedAt || b.arrivedAt || b.createdAt || '').localeCompare(a.receivedAt || a.arrivedAt || a.createdAt || ''));
    const waitVal = wait.reduce((a, l) => a + K.C.lotX[l.id].paidX * num(l.qty), 0);
    const nG = cgList().length; const owe = cgList().filter((g) => KC.cargoTotals(g, S()).status === 'open').length;
    const tabs = '<div class="seg mb" role="tablist"><button type="button" role="tab" class="' + (K.ui.shipTab !== 'cargo' ? 'on' : '') + '" data-a="shipTab" data-v="ship">' + ic('ship', 'sm') + tr('Containers') + '</button><button type="button" role="tab" class="' + (K.ui.shipTab === 'cargo' ? 'on' : '') + '" data-a="shipTab" data-v="cargo">' + tr('Customer goods') + (nG ? ' (' + nG + ')' : '') + (owe ? ' <span class="badge warn">' + owe + '</span>' : '') + '</button></div>';
    if (K.ui.shipTab === 'cargo') return cargoView(tabs.replace('seg mb', 'seg'));
    const all = active.concat(later);
    const cnt = KC.SHIP_STEPS.map((x, i) => all.filter((s) => KC.stepOf(s.status) === i).length);
    const f = K.ui.shipF === undefined ? (active.length ? 'open' : 'all') : K.ui.shipF;
    const chip = (k, l, n) => '<button type="button" class="chip' + (f === k ? ' on' : '') + '" data-a="shipF" data-v="' + k + '">' + esc(l) + ' <span class="chip-n">' + fmt(n) + '</span></button>';
    return '<div class="row wrap between mb">' + tabs.replace('seg mb', 'seg') + (can('containers') ? '<button class="btn pri" data-a="newShip">' + ic('plus') + tr('New container') + '</button>' : '') + '</div>' +
      '<div class="kpis mb2">' + kpi('Waiting to ship', fmt(waitU) + ' <span class="hint">' + tr('units') + '</span>', fmt(wait.length) + ' ' + tr('lines') + (seeCost() ? ' · ' + F(waitVal) : '')) +
        KC.SHIP_STEPS.map(([k, l], i) => kpi(tr(l), fmt(cnt[i]) + ' <span class="hint">' + (cnt[i] === 1 ? tr('container') : tr('containers')) + '</span>', fmt(all.filter((s) => KC.stepOf(s.status) === i).reduce((a, s) => a + ((K.C.shipX[s.id] || {}).units || 0), 0)) + ' ' + tr('units'))).join('') + '</div>' +
      // 1 · every container, one list
      '<section class="card mb2"><div class="home-card-h"><h2>' + tr('Containers') + '</h2><span class="hint">' + fmt(all.length) + '</span></div>' +
        '<div class="pad row wrap ship-tools"><div class="chips">' + chip('open', tr('In progress'), cnt[0] + cnt[1] + cnt[2]) + KC.SHIP_STEPS.map(([k, l], i) => chip('s' + i, tr(l), cnt[i])).join('') + chip('all', tr('All'), all.length) + '</div>' +
        '<div class="search grow">' + ic('search') + '<input class="inp" type="search" placeholder="' + esc(tr('Search container ID, name, container no., item…')) + '" value="' + esc(K.ui.shipQ || '') + '" data-i="shipQ"></div></div>' +
        shipListTable(all, f) + '</section>' +
      // 2 · what was bought abroad and is not in a container yet
      '<section class="card"><div class="home-card-h"><h2>' + tr('Waiting to ship') + '</h2><span class="hint">' + (waitU ? fmt(waitU) + ' ' + tr('units') + ' · ' + fmt(wait.length) + ' ' + tr('lines') + (seeCost() ? ' · ' + F(waitVal) : '') : '') + '</span></div>' +
        (wait.length ? '<div class="pad row wrap ship-tools"><div class="search grow">' + ic('search') + '<input class="inp" type="search" placeholder="' + esc(tr('Search Product ID, item, supplier, category…')) + '" value="' + esc(K.ui.wtQ || '') + '" data-i="wtQ"></div>' +
            (can('containers') ? '<button class="btn pri" data-a="wtAdd">' + ic('plus', 'sm') + tr('Put items in a container') + '</button>' : '') + '</div>' +
          '<div class="wt-scroll">' + waitTable(wait) + '</div><div class="hint pad">' + tr('Tap a line to put it in a container.') + '</div>'
          : '<div class="hint pad">Nothing waiting. Everything you buy abroad appears here until it is put in a shipment. <a href="#buy">Record a purchase</a></div>') + '</section>';
  },
};
/** the containers list on the Ship page: the step chips and the search narrow it */
function shipListTable(all, f) {
  const q = (K.ui.shipQ || '').trim().toLowerCase(); const words = q.split(/\s+/).filter(Boolean);
  const find = (s) => [s.code, s.name, s.containerNo, s.bookingNo, s.carrier, s.agent, s.origin, s.destination].concat(K.raw.lots.filter((l) => l.shipmentId === s.id).flatMap((l) => { const p = byId('products', l.productId) || {}; return [p.code, p.name, lotBatch(l)]; })).filter(Boolean).join(' ').toLowerCase();
  const rows = all.filter((s) => { const i = KC.stepOf(s.status); return f === 'all' || (f === 'open' ? i < 3 : f === 's' + i); }).filter((s) => { if (!words.length) return true; const t = find(s); return words.every((w) => t.includes(w)); })
    .sort((a, b) => KC.stepOf(a.status) - KC.stepOf(b.status) || (b.receivedAt || b.createdAt || '').localeCompare(a.receivedAt || a.createdAt || ''));
  return shipTable(rows, 'shipAll', q || f !== 'all' ? '<div class="big">🔎</div>' + tr('No container matches.') + ' <a href="#" data-a="shipF" data-v="all">' + tr('Show all') + '</a>' : null);
}
/** items bought abroad, not in a container yet — one row each, with its Product ID */
function waitTable(wait) {
  const q = (K.ui.wtQ || '').trim().toLowerCase(); const words = q.split(/\s+/).filter(Boolean); const P = (l) => byId('products', l.productId) || {};
  const rows = wait.filter((l) => { if (!words.length) return true; const p = P(l); const t = [p.code, p.name, p.category, p.subcategory, l.vendor, p.supplier, p.barcode, fmtDate(l.purchaseDate)].filter(Boolean).join(' ').toLowerCase(); return words.every((w) => t.includes(w)); });
  const unit = (l) => (K.C.lotX[l.id] || {}).paidX || 0; const cost = seeCost();
  return dataTable({ id: 'waitList', rows, noun: 'line', limit: 1000,
    empty: tr('No item matches your search.'),
    rowAttr: (l) => can('containers') ? ' data-a="wtPick" data-id="' + l.id + '"' : '',
    cols: [
      { k: 'code', label: 'Product ID', core: true, v: (l) => P(l).code || '', html: (l) => P(l).code ? '<span class="pid-t">' + esc(P(l).code) + '</span>' : dtNil },
      { k: 'name', label: 'Item', core: true, wrap: true, cls: 'si-item', v: (l) => P(l).name || '?', html: (l) => '<div class="ph-row">' + photoBtn(P(l), 32, 9) + '<div>' + esc(P(l).name || '?') + '</div></div>' },
      { k: 'cat', label: 'Category', v: (l) => P(l).category || '', cls: 'mut' },
      { k: 'vendor', label: 'Supplier', core: true, v: (l) => l.vendor || P(l).supplier || '' },
      { k: 'date', label: 'Bought', core: true, v: (l) => l.purchaseDate || '', html: (l) => dtDate(l.purchaseDate) },
      { k: 'qty', label: 'Units', core: true, num: true, v: (l) => num(l.qty), total: (rs) => fmt(rs.reduce((a, l) => a + num(l.qty), 0)) },
      { k: 'paid', label: 'Paid', core: true, num: true, v: (l) => num(l.unitCost), html: (l) => money(l.unitCost, l.currency) },
      cost ? { k: 'unit', label: 'Cost / unit', money: true, v: (l) => Math.round(unit(l)) } : null,
      cost ? { k: 'val', label: 'Value', core: true, money: true, v: (l) => Math.round(unit(l) * num(l.qty)), total: (rs) => fmt(rs.reduce((a, l) => a + unit(l) * num(l.qty), 0)) } : null,
      { k: 'kg', label: 'Weight', num: true, v: (l) => num(l.weightKg) ? Math.round(num(l.weightKg) * num(l.qty) * 10) / 10 : '' },
    ].filter(Boolean) });
}
I.shipQ = (el) => { K.ui.shipQ = el.value; clearTimeout(I._sq); I._sq = setTimeout(() => dtRefresh('shipAll'), 150); };
I.wtQ = (el) => { K.ui.wtQ = el.value; clearTimeout(I._wq); I._wq = setTimeout(() => dtRefresh('waitList'), 150); };
A.shipF = (el, e) => { if (e && e.preventDefault) e.preventDefault(); K.ui.shipF = el.dataset.v; if (el.dataset.v === 'all') K.ui.shipQ = ''; render(true); };
A.wtPick = (el) => A.shAddItems({ dataset: { lot: el.dataset.id } });

/* ================= 3 · RECEIVE =================
 * A container that has arrived: pay its customs and clearing (once, for the whole container), then count it and put
 * it in stock — one button. Received containers stay below for prices and labels. */
function recvCard(s) {
  const x = K.C.shipX[s.id]; const i = KC.stepOf(s.status); const lots = K.raw.lots.filter((l) => l.shipmentId === s.id);
  const goods = (K.raw.cargo || []).filter((g) => g.shipmentId === s.id && !g.cancelled); const owe = goods.filter((g) => KC.cargoTotals(g, S()).status === 'open').length;
  const P = (l) => byId('products', l.productId) || {};
  const facts = [[tr('Shipping line'), s.carrier], [tr('Container no.'), s.containerNo], ['ETD', s.etd ? fmtDate(s.etd) : ''], [tr('Sailed'), s.departedAt ? fmtDate(s.departedAt) : ''], s.arrivedAt ? ['ETA', s.eta ? fmtDate(s.eta) : ''] : null, [s.arrivedAt ? tr('Arrived') : 'ETA', s.arrivedAt ? fmtDate(s.arrivedAt) : s.eta ? fmtDate(s.eta) : ''], [tr('Items'), fmt(lots.length) + ' · ' + fmt(x ? x.units : 0) + ' ' + tr('units')], [tr('Clearing agent'), s.agent], seeCost() ? [tr('Customs & clearing'), x && x.cmX ? F(x.cmX) : tr('not added yet')] : null].filter((f) => f && f[1]);
  return '<section class="card recv-card"><div class="recv-h" data-a="openShipD" data-id="' + s.id + '" role="button" tabindex="0"><div class="grow"><b>' + esc(shipName(s.id)) + '</b></div><span class="badge ' + (i === 3 ? 'ok' : 'info') + '">' + esc(tr(KC.SHIP_STEPS[i][1])) + '</span>' + ic('chev', 'sm') + '</div>' +
    (lots.length ? '' : '<div class="alert bad recv-empty">' + ic('alert', 'sm') + '<div><b>This shipment is empty.</b> Put the items you bought in it' + (waitingLots().length ? ' — ' + waitingLots().length + ' line' + (waitingLots().length === 1 ? ' is' : 's are') + ' waiting to ship.' : '.') + '</div>' + (waitingLots().length ? '<button class="btn sm pri" data-a="shAddItems" data-id="' + s.id + '">Add items</button>' : '') + '</div>') +
    '<div class="pad">' + shipSteps(i) +
    '<div class="recv-facts">' + facts.map(([k, v]) => '<div><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>').join('') + '</div>' +
    (i < 3 && seeCost() ? '<div class="ph-sub mt">' + tr('Customs & clearing for the whole container') + '</div>' + costTiles(s, 'CM') : '') +
    (lots.length ? '<details class="fold mt"><summary>' + tr('What is in it') + ' (' + fmt(lots.length) + ')</summary><div class="fold-body tw"><table class="t"><thead><tr><th>' + tr('Product ID') + '</th><th>' + tr('Item') + '</th><th>' + tr('Category') + '</th><th class="r">' + tr('Units') + '</th></tr></thead><tbody>' +
      lots.slice().sort((a, b) => (P(a).code || '').localeCompare(P(b).code || '')).map((l) => '<tr><td class="nowrap">' + (P(l).code ? '<span class="pid-t" title="' + esc(tr('Batch') + ' ' + lotBatch(l)) + '">' + esc(P(l).code) + '</span>' : '—') + '</td><td>' + esc(P(l).name || '?') + '</td><td class="mut">' + esc(P(l).category || '') + '</td><td class="r">' + fmt(l.qty) + '</td></tr>').join('') + '</tbody></table></div></details>' : '') +
    (goods.length ? '<div class="hint mt">' + goods.length + ' ' + tr(goods.length === 1 ? 'customer parcel' : 'customer parcels') + (owe ? ' · <b>' + owe + ' ' + tr('not fully paid') + '</b>' : ' · ' + tr('all paid')) + ' — <a href="#" data-a="shTabOpen" data-id="' + s.id + '" data-v="cargo">' + tr('see') + '</a></div>' : '') +
    '<div class="row wrap gap6 mt">' + (can('containers') ? shipNextBtn(s) : '') + '</div></div></section>';
}
VIEWS.receive = {
  render() {
    const mine = K.raw.shipments.filter((s) => KC.stepOf(s.status) >= 1 && shipAtPlace(s));
    const at = (i) => mine.filter((s) => KC.stepOf(s.status) === i); const U = (list) => list.reduce((a, s) => a + ((K.C.shipX[s.id] || {}).units || 0), 0);
    const ct = (n) => fmt(n) + ' <span class="hint">' + (n === 1 ? tr('container') : tr('containers')) + '</span>';
    const arrived = at(2).sort((a, b) => (a.arrivedAt || '').localeCompare(b.arrivedAt || ''));
    const missU = at(3).reduce((a, s) => a + K.raw.lots.filter((l) => l.shipmentId === s.id).reduce((b, l) => b + num(l.recvMissing) + num(l.recvDamaged), 0), 0);
    const f = K.ui.rcvF || (arrived.length ? 's2' : at(1).length ? 's1' : 'all');
    const chip = (k, l, n) => '<button type="button" class="chip' + (f === k ? ' on' : '') + '" data-a="rcvF" data-v="' + k + '">' + esc(l) + ' <span class="chip-n">' + fmt(n) + '</span></button>';
    const incoming = K.raw.lots.filter((l) => { const s = l.shipmentId && byId('shipments', l.shipmentId); return s && shipAtPlace(s) && [1, 2].includes(KC.stepOf(s.status)); });
    return '<div class="kpis mb2">' +
        kpi(tr('On the way'), ct(at(1).length), fmt(U(at(1))) + ' ' + tr('units')) +
        kpi(tr('Arrived · clearing'), ct(arrived.length), arrived.length ? fmt(U(arrived)) + ' ' + tr('units to count') : tr('nothing to count')) +
        kpi(tr('Received · in stock'), ct(at(3).length), fmt(U(at(3))) + ' ' + tr('units')) +
        kpi(tr('Missing or damaged'), fmt(missU) + ' <span class="hint">' + tr('units') + '</span>', tr('in received containers')) + '</div>' +
      // 1 · what to do now
      (arrived.length ? '<h2 class="sec-t">' + tr('To receive now') + '</h2><div class="recv-list mb2">' + arrived.map(recvCard).join('') + '</div>'
        : '<div class="card pad2 center mb2"><div class="big">' + ic('check') + '</div><h2>Nothing to receive</h2><p class="hint">' + tr('A container appears here when it arrives in Cameroon. Pay its customs and clearing, then count it and put it in stock — all its items at once.') + '</p></div>') +
      // 2 · every container on its way, arrived or received
      '<section class="card mb2"><div class="home-card-h"><h2>' + tr('Containers') + '</h2><span class="hint">' + fmt(mine.length) + '</span></div>' +
        '<div class="pad row wrap ship-tools"><div class="chips">' + chip('s1', tr('On the way'), at(1).length) + chip('s2', tr('Arrived · clearing'), arrived.length) + chip('s3', tr('Received · in stock'), at(3).length) + chip('all', tr('All'), mine.length) + '</div>' +
        '<div class="search grow">' + ic('search') + '<input class="inp" type="search" placeholder="' + esc(tr('Search container ID, name, container no., item…')) + '" value="' + esc(K.ui.rcvQ || '') + '" data-i="rcvQ"></div></div>' +
        rcvListTable(mine, f) + '</section>' +
      // 3 · item by item: where is it?
      (incoming.length ? '<section class="card"><div class="home-card-h"><h2>' + tr('Items on the way and arrived') + '</h2><span class="hint">' + fmt(incoming.reduce((a, l) => a + num(l.qty), 0)) + ' ' + tr('units') + ' · ' + fmt(incoming.length) + ' ' + tr('lines') + '</span></div>' +
        '<div class="pad row wrap ship-tools"><div class="search grow">' + ic('search') + '<input class="inp" type="search" placeholder="' + esc(tr('Search batch, Product ID, item, container…')) + '" value="' + esc(K.ui.rcvIQ || '') + '" data-i="rcvIQ"></div></div>' +
        '<div class="wt-scroll">' + incomingTable(incoming) + '</div><div class="hint pad">' + tr('Tap a line to open its container.') + '</div></section>' : '') +
      '<p class="hint mt2">Bought in Cameroon? Record it in <a href="#buy">Buy</a> with “In Cameroon — straight to stock”; it skips shipping and receiving.</p>';
  },
};
const rcvFind = (s) => [s.code, s.name, s.containerNo, s.bookingNo, s.carrier, s.agent].concat(K.raw.lots.filter((l) => l.shipmentId === s.id).flatMap((l) => { const p = byId('products', l.productId) || {}; return [p.code, p.name, lotBatch(l)]; })).filter(Boolean).join(' ').toLowerCase();
function rcvListTable(mine, f) {
  const words = (K.ui.rcvQ || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const when = (s) => s.receivedAt || s.arrivedAt || s.eta || '';
  const rows = mine.filter((s) => f === 'all' || f === 's' + KC.stepOf(s.status)).filter((s) => { if (!words.length) return true; const t = rcvFind(s); return words.every((w) => t.includes(w)); })
    .sort((a, b) => KC.stepOf(a.status) === 3 && KC.stepOf(b.status) === 3 ? when(b).localeCompare(when(a)) : KC.stepOf(b.status) - KC.stepOf(a.status) || when(a).localeCompare(when(b)));
  // in "All": arrived first, then on the way, then received (newest first)
  if (f === 'all') rows.sort((a, b) => ({ 2: 0, 1: 1, 3: 2 }[KC.stepOf(a.status)] - { 2: 0, 1: 1, 3: 2 }[KC.stepOf(b.status)]));
  return shipTable(rows, 'rcvAll', '<div class="big">🔎</div>' + tr('No container matches.') + (words.length || f !== 'all' ? ' <a href="#" data-a="rcvF" data-v="all">' + tr('Show all') + '</a>' : ''), 'recv');
}
/** every line in a container on its way or arrived: its batch, where it is, when it comes */
function incomingTable(lots) {
  const words = (K.ui.rcvIQ || '').trim().toLowerCase().split(/\s+/).filter(Boolean); const P = (l) => byId('products', l.productId) || {}; const Sh = (l) => byId('shipments', l.shipmentId) || {};
  const rows = lots.filter((l) => { if (!words.length) return true; const p = P(l), s = Sh(l); const t = [lotBatch(l), p.code, p.name, p.category, l.vendor, s.code, s.name, s.containerNo, s.carrier].filter(Boolean).join(' ').toLowerCase(); return words.every((w) => t.includes(w)); })
    .sort((a, b) => KC.stepOf(Sh(b).status) - KC.stepOf(Sh(a).status) || (Sh(a).code || '').localeCompare(Sh(b).code || '') || (P(a).code || '').localeCompare(P(b).code || ''));
  return dataTable({ id: 'rcvItems', rows, noun: 'line', limit: 1000, empty: tr('No item matches your search.'),
    rowAttr: (l) => ' data-a="shTabOpen" data-id="' + l.shipmentId + '" data-v="items"',
    cols: [
      { k: 'code', label: 'Product ID', core: true, v: (l) => P(l).code || '', html: (l) => P(l).code ? '<span class="pid-t">' + esc(P(l).code) + '</span>' : dtNil },
      { k: 'name', label: 'Item', core: true, wrap: true, cls: 'si-item', v: (l) => P(l).name || '?', html: (l) => '<div class="ph-row">' + photoBtn(P(l), 32, 9) + '<div>' + esc(P(l).name || '?') + '</div></div>' },
      { k: 'batch', label: 'Batch', v: (l) => lotBatch(l), html: (l) => batchTag(l) || dtNil },
      { k: 'cat', label: 'Category', v: (l) => P(l).category || '', cls: 'mut' },
      { k: 'ship', label: 'Container ID', core: true, v: (l) => Sh(l).code || '', html: (l) => Sh(l).code ? '<span class="pid-t" title="' + esc(Sh(l).name || '') + '">' + esc(Sh(l).code) + '</span>' : esc(Sh(l).name || '—') },
      { k: 'sname', label: 'Container', v: (l) => Sh(l).name || Sh(l).containerNo || '', cls: 'mut' },
      { k: 'step', label: 'Step', core: true, v: (l) => KC.stepOf(Sh(l).status), html: (l) => '<span class="badge info">' + esc(tr(KC.SHIP_STEPS[KC.stepOf(Sh(l).status)][1])) + '</span>' },
      { k: 'line', label: 'Shipping line', v: (l) => Sh(l).carrier || '', cls: 'mut' },
      { k: 'etd', label: 'ETD', v: (l) => Sh(l).etd || '', html: (l) => dtDate(Sh(l).etd) },
      { k: 'when', label: 'Arrived / ETA', core: true, v: (l) => Sh(l).arrivedAt || Sh(l).eta || '', html: (l) => dtDate(Sh(l).arrivedAt || Sh(l).eta) },
      { k: 'vendor', label: 'Supplier', v: (l) => l.vendor || P(l).supplier || '', cls: 'mut' },
      { k: 'qty', label: 'Units', core: true, num: true, v: (l) => num(l.qty), total: (rs) => fmt(rs.reduce((a, l) => a + num(l.qty), 0)) },
    ] });
}
I.rcvQ = (el) => { K.ui.rcvQ = el.value; clearTimeout(I._rq); I._rq = setTimeout(() => dtRefresh('rcvAll'), 150); };
I.rcvIQ = (el) => { K.ui.rcvIQ = el.value; clearTimeout(I._riq); I._riq = setTimeout(() => dtRefresh('rcvItems'), 150); };
A.rcvF = (el) => { K.ui.rcvF = el.dataset.v; if (el.dataset.v === 'all') K.ui.rcvQ = ''; render(true); };
A.shTabOpen = (el) => openShip(el.dataset.id, el.dataset.v);
A.rcvSet = async (el) => { // older links: one step on, the same as the container's Next button
  const s = byId('shipments', el.dataset.id); if (!s) return; if (el.dataset.v === 'received') return A.rcvCount(el); return A.shAdvance({ dataset: { id: s.id }, closest: () => null });
};
A.rcvCount = (el) => openShip(el.dataset.id, 'recv');
A.rcvLabels = (el) => { const ids = [...new Set(K.raw.lots.filter((l) => l.shipmentId === el.dataset.id).map((l) => l.productId))]; if (!ids.length) return toast('No items in this shipment', true); labelsSheet(ids); };

A.wtAdd = () => A.shAddItems({ dataset: {} });

/* ---------- New purchase: costs per item and the review step ---------- */
const fmtKg = (v) => (Math.round(num(v) * 100) / 100).toLocaleString('en-US') + ' kg';
/** Under each item: price each, tax each, each with tax, line with tax — in the purchase currency and in FCFA. */
function puCostHTML(r, share, cur, fx) {
  if (r.unitCost === '' || !(num(r.qty) > 0)) return '<span class="hint">Type the quantity and price to see the cost of each item.</span>';
  const q = num(r.qty), each = num(r.unitCost), taxEach = q ? share / q : 0; const foreign = cur !== baseCode();
  const cell = (l, v, main) => '<div class="cb' + (main ? ' main' : '') + '"><span>' + l + '</span><b>' + money(v, cur) + '</b>' + (foreign && fx ? '<i>' + F(v * fx) + '</i>' : '') + '</div>';
  const pk = Math.max(1, Math.floor(num(r.packOf) || 1)); const per = r.packName && pk > 1 ? r.packName : 'each';
  return cell(per === 'each' ? 'Each, no tax' : 'Per ' + per + ', no tax', each) + cell('Tax ' + (per === 'each' ? 'each' : 'per ' + per), taxEach) + cell(per === 'each' ? 'Each with tax' : 'Per ' + per + ' with tax', each + taxEach, true) + cell('Line with tax', (each + taxEach) * q, true) +
    (per !== 'each' ? cell('Per ' + (r.unitName || 'piece') + ' (' + pk + ' in a ' + per + ')', (each + taxEach) / pk, true) : '') +
    (num(r.weight) ? '<div class="cb"><span>Weight</span><b>' + fmtKg(num(r.weight) * q) + '</b><i>' + fmt(q) + ' × ' + fmtKg(r.weight) + '</i></div>' : '');
}
/** Review everything before it is saved; `go` saves it. */
function puPreview(d, go) {
  const { h, lines, s } = d; const cur = h.currency || 'USD'; const foreign = cur !== baseCode(); const fx = foreign ? (puRateSet(cur) ? KC.rateOf(S(), cur) : 0) : 1;
  const m = (v) => money(v, cur); const loc = (v) => foreign && fx ? '<span class="pv-loc">' + F(v * fx) + '</span>' : '';
  const wt = lines.reduce((a, l) => a + num(l.weightEach) * num(l.boughtQty), 0); const st = isStore();
  const kv = (k, v) => v ? '<div class="pv-kv"><span>' + k + '</span><b>' + v + '</b></div>' : '';
  const lv = (l) => String(l.vendor || h.vendor || '').trim().toLowerCase(), ld = (l) => l.purchaseDate || h.purchaseDate;
  const perLine = new Set(lines.map(lv)).size > 1 || new Set(lines.map(ld)).size > 1; // the lines have their own suppliers or dates: shown on each
  const qf = K.sheets.find((x) => x._queued && x._step); // saving a file receipt by receipt: say which one this is
  const body = '<div class="pv">' + (qf ? '<div class="pu-step">' + puqStepHTML(qf._step) + '</div>' : '') +
    '<div class="pv-head">' + (st ? '' : kv('Bought', h.where === 'local' ? flagOf(KC.homeCountry(S())) + ' ' + esc(countryName(KC.homeCountry(S())) || 'Here') : flagOf(h.buyCountry) + ' ' + esc(countryName(h.buyCountry) || 'Abroad'))) + (h._sups && h._sups.length > 1 ? '<div class="pv-kv pv-paidto"><span>' + tr('Paid to') + '</span><select class="inp" id="pvPaidTo"><option value="">' + esc(tr('Choose who you paid…')) + '</option>' + h._sups.map((v) => '<option value="' + esc(v) + '"' + (v === h.vendor ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '<option value="__other">' + esc(tr('Someone else (an agent…)')) + '</option></select><input class="inp hide" id="pvPaidOther" placeholder="' + esc(tr('Name, e.g. the agent')) + '" autocomplete="off"></div>' : kv(perLine ? tr('Paid to') : st ? 'Supplier' : 'Seller', esc(h.vendor) + (h.sourceType && !st ? ' <span class="hint">' + esc(h.sourceType) + '</span>' : ''))) + kv('Phone', esc(h.vendorPhone || '')) + kv('Date', fmtDate(h.purchaseDate)) + kv('Receipt no.', esc(h.poNumber || '')) + kv('Currency', foreign ? esc(curSym(cur)) + (fx ? ' · 1 ' + esc(curSym(cur)) + ' = ' + fmt(fx) + ' ' + esc(baseSym()) : ' · <span class="hint">rate not set</span>') : esc(baseSym())) + kv('Collected', h.puCollected === 'no' ? 'No — pick up later' : 'Yes') + '</div>' +
    (perLine ? kv(tr('Suppliers'), esc(supNames(lines.map((l) => ({ vendor: l.vendor || h.vendor })))) + ' · ' + esc(dateSpan(lines.map((l) => ({ purchaseDate: ld(l) }))))) : '') +
    '<div class="pv-tw"><table class="pv-t' + (perLine ? ' pv-wide' : '') + '"><thead><tr><th class="w-it">Item</th>' + (perLine ? '<th class="pv-sup">' + tr('Supplier') + '</th><th class="pv-dt">' + tr('Date') + '</th>' : '') + '<th class="r">Qty</th>' + (st ? '' : '<th class="r">Weight</th>') + '<th class="r">Each</th><th class="r">Before tax</th><th class="r">Tax</th><th class="r">Total</th></tr></thead><tbody>' +
      lines.map((l) => { const pk = num(l.pack) || 1; const bq = num(l.boughtQty); const each = num(l.unitCost) * pk, tx = num(l.unitTax) * pk; return '<tr><td><span class="pv-n">' + esc(l.name) + '</span><span class="pv-s">' + esc([perLine ? (l.poNumber && l.poNumber !== h.poNumber ? tr('receipt') + ' ' + l.poNumber : '') : /added up/.test(l.srcLabel || '') ? l.srcLabel : '', l.category, l.condition !== 'New' ? l.condition : '', pk > 1 ? (l.packName ? l.packName + ' of ' + pk + ' = ' + fmt(bq * pk) + ' ' + plural3(l.unitName || 'piece', bq * pk) : 'pack of ' + pk) : ''].filter(Boolean).join(' · ')) + '</span></td>' + (perLine ? '<td data-l="' + tr('Supplier') + '">' + esc(l.vendor || h.vendor || '') + '</td><td class="nowrap" data-l="' + tr('Date') + '">' + fmtDate(ld(l)) + '</td>' : '') +
        '<td class="r" data-l="Qty">' + fmt(bq) + (l.packName && pk > 1 ? ' <span class="pv-s">' + plural3(l.packName, bq) + '</span>' : '') + '</td>' + (st ? '' : '<td class="r" data-l="Weight">' + (num(l.weightEach) ? fmtKg(num(l.weightEach) * bq) : '<span class="faint">—</span>') + '</td>') +
        '<td class="r" data-l="Each">' + m(each) + loc(each) + '</td><td class="r" data-l="Before tax">' + m(each * bq) + loc(each * bq) + '</td><td class="r" data-l="Tax">' + m(tx * bq) + loc(tx * bq) + '</td><td class="r b" data-l="Total">' + m((each + tx) * bq) + loc((each + tx) * bq) + '</td></tr>'; }).join('') +
    '</tbody></table></div>' +
    // how it was paid: chosen here, with the purchase in front of you
    '<div class="pv-foot"><div class="pv-pay" id="pvPay"><div class="pu-payh"><div class="pv-l">Payment</div><div class="seg" id="puPaidSeg"><button type="button" class="on" data-a="puPaid" data-v="paid">Paid in full</button><button type="button" data-a="puPaid" data-v="part">Part paid</button>' + (can('suppliers') ? '<button type="button" data-a="puPaid" data-v="credit">Not paid yet</button>' : '') + '</div></div>' +
      '<div id="puPayBy" class="hide pv-payby">' + field('Pay the rest by', inp('payBy', KC.addDays(todayStr(), 14), 'type="date"')) + '</div>' +
      '<div id="puPay">' + payFields('', { kind: 'purchase', currency: cur, methods: d.methods || PU_WHERE.local.methods() }) + '</div>' +
      '<div id="pvMsg"></div><div class="pv-next hint">' + (h.where === 'local' ? 'Then it goes straight to stock, ready to sell.' : 'Then it waits in <b>Ship</b> until you put it in a shipment.') + '</div></div>' +
      '<div class="pv-tot">' + '<div class="row between"><span>Items</span><span>' + m(s.sub) + '</span></div><div class="row between"><span>Tax</span><span>' + m(s.tax) + '</span></div>' + (wt ? '<div class="row between"><span>Total weight</span><span>' + fmtKg(wt) + '</span></div>' : '') +
        '<div class="row between pv-grand"><b>Total</b><b>' + m(s.total) + '</b></div>' + (foreign ? '<div class="pv-loc r">≈ ' + F(s.total * fx) + '</div>' : '') + '</div></div></div>';
  const pv = openSheet({ title: 'Review & pay', wide: true, body, foot: '<button class="btn pv-back" data-a="sheetClose">' + ic('back', 'sm') + '<span>Back to edit</span></button><button class="btn pri grow" id="pvGo" data-nobusy="1">' + ic('check', 'sm') + (matchMedia('(max-width: 600px)').matches ? 'Confirm · ' : 'Confirm purchase · ') + m(s.total) + '</button>' });
  pv._paid = 'paid'; pv._sticky = true; if (perLine) pv.classList.add('pu-xw'); // supplier and date columns: the wider window
  $('#payBox > .grid2', pv).classList.add('hide'); // paid in full: no amount to type
  const pa = $('#payAmount', pv); if (pa) { pa.dataset.def = s.total; pa.placeholder = fmt(s.total); }
  setPayCurrency(pv, cur);
  { const ps = $('#pvPaidTo', pv); if (ps) ps.addEventListener('change', () => { const o = $('#pvPaidOther', pv); o.classList.toggle('hide', ps.value !== '__other'); if (ps.value === '__other') o.focus(); }); }
  $('#pvGo', pv).onclick = async () => {
    if (pv._busy) return;
    { const ps = $('#pvPaidTo', pv); if (ps) { const who = ps.value === '__other' ? $('#pvPaidOther', pv).value.trim() : ps.value; if (!who) { toast(tr('Choose who you paid'), true); (ps.value === '__other' ? $('#pvPaidOther', pv) : ps).focus(); return; } h.vendor = who; } } // several suppliers: the bill goes to who was paid
    const v = formVals($('#pvPay', pv)); const paid = pv._paid; const credit = paid === 'credit'; v.payStatus = credit ? 'credit' : 'paid';
    if (paid === 'paid') { v.payAmount = ''; v.payDate = h.purchaseDate; }
    if (paid === 'part' && !(num(v.payAmount) > 0)) { toast('Type how much you paid', true); if (pa) pa.focus(); return; }
    let pay = null;
    if (!credit) { // check the payment before saving anything, so a missing MoMo txn ID never leaves a half-saved purchase
      if (String(v.payAmount || '').trim() === '') v.payAmount = s.total;
      pay = readPayment(v, 'purchase'); if (pay === false) return;
    }
    pvBusy(pv, true);
    const ok = await go({ pay, credit, paid, payBy: v.payBy, progress: (n, t, ln, lt) => pvProgress(pv, n, t, ln, lt) });
    if (ok === null) return; // already saving
    if (!ok) { pvBusy(pv, false); $('#pvGo', pv).innerHTML = ic('check', 'sm') + 'Retry — save the rest'; $('#pvMsg', pv).innerHTML = '<div class="alert bad">Part of this purchase could not be saved (network?). Tap <b>Retry</b> — only what is missing is saved, nothing twice.</div>'; }
  };
}
/** the Review & pay window while it saves: the button shows the progress; nothing can be clicked twice or closed half-way */
function pvBusy(pv, on) {
  pv._busy = on; const sh = K.sheets[K.sheets.indexOf(pv) - 1]; if (sh) sh._busy = on;
  const b = $('#pvGo', pv); b.disabled = on; $('.pv-back', pv).disabled = on; pv.classList.toggle('pv-saving', on);
  if (on) { b.dataset.txt = b.dataset.txt || b.innerHTML; b.innerHTML = '<span class="pv-spin" aria-hidden="true"></span><span id="pvProg">Saving…</span><span class="pv-bar"><i id="pvBar"></i></span>'; const m = $('#pvMsg', pv); if (m) m.innerHTML = ''; }
}
function pvProgress(pv, n, t, ln, lt) { const p = $('#pvProg', pv), bar = $('#pvBar', pv); if (p && lt) p.textContent = !ln && n < t - lt ? 'Preparing the new items…' : 'Saving ' + Math.min(ln, lt) + ' of ' + lt + ' items…'; if (bar && t) bar.style.width = Math.round(Math.min(n, t) / t * 100) + '%'; }

/* ================= Customer goods (consolidation) =================
 * Other people's goods shipped in your containers. Each has an invoice in USD; the customer pays a deposit and then
 * installments, in USD or in francs (each converted at the rate of its day). The balance, the first and the final
 * payment dates work themselves out. Payments go into your money (cash, MoMo, bank) like any money received. */
const CG_METHODS = ['Cash', 'MTN MoMo', 'Orange Money', 'Bank transfer'];
const cgCan = () => can('containers') || can('payments');
const usdF = (v) => '$' + (Math.round(num(v) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const cgShipLab = (sid) => { const s = sid && byId('shipments', sid); return s ? shipName(s.id) + ' · ' + tr(KC.SHIP_STEPS[KC.stepOf(s.status)][1]) : tr('Not loaded yet'); };
const cgList = () => (K.raw.cargo || []).filter((g) => !g.cancelled);
function cgBadge(t) { return t.status === 'paid' ? '<span class="badge ok">' + tr('Paid') + '</span>' : t.paidUsd > 0 ? '<span class="badge warn">' + tr('Part paid') + '</span>' : '<span class="badge bad">' + tr('Not paid') + '</span>'; }
const cgGoods = (g) => [g.description, num(g.pieces) ? num(g.pieces) + ' pcs' : '', num(g.weightKg) ? num(g.weightKg) + ' kg' : '', num(g.cbm) ? num(g.cbm) + ' m³' : ''].filter(Boolean).join(' · ');
/** where a parcel is: not loaded, its container's step, or handed over */
const cgWhere = (g) => { if (g.handedAt) return [tr('Handed over'), 'ok']; const s = g.shipmentId && byId('shipments', g.shipmentId); if (!s) return [tr('Not loaded yet'), 'acc']; const i = KC.stepOf(s.status); return [tr(KC.SHIP_STEPS[i][1]), i === 3 ? 'warn' : 'info']; };
function cargoTable(list, id, empty) {
  const T = (g) => KC.cargoTotals(g, S()); const Sh = (g) => (g.shipmentId && byId('shipments', g.shipmentId)) || {};
  return dataTable({
    id: id || 'cargoList', rows: list, noun: 'parcel', empty: empty || tr('No customer goods yet. Tap “Customer goods” to record goods a customer sends in your container.'),
    rowAttr: (g) => ' data-a="cgOpen" data-id="' + g.id + '"',
    cols: [
      { k: 'no', label: 'No.', core: true, cls: 'b nowrap', v: (g) => g.no || '' },
      { k: 'cust', label: 'Customer', core: true, v: (g) => g.customerName || '', html: (g) => '<b>' + esc(g.customerName || '') + '</b>' },
      { k: 'phone', label: 'Phone', core: true, v: (g) => g.phone || '', cls: 'mut nowrap' },
      { k: 'what', label: 'Goods', core: true, wrap: true, v: (g) => g.description || '' },
      { k: 'pcs', label: 'Pieces', num: true, v: (g) => num(g.pieces) || '' },
      { k: 'kg', label: 'Weight (kg)', num: true, v: (g) => num(g.weightKg) || '' },
      { k: 'cbm', label: 'Volume (m³)', num: true, v: (g) => num(g.cbm) || '' },
      { k: 'cid', label: 'Container ID', core: true, cls: 'nowrap', v: (g) => Sh(g).code || '', html: (g) => Sh(g).code ? esc(Sh(g).code) : '<span class="faint">—</span>' },
      { k: 'ship', label: 'Container', v: (g) => Sh(g).name || '' , cls: 'mut' },
      { k: 'eta', label: 'Arrived / ETA', v: (g) => Sh(g).arrivedAt || Sh(g).eta || '', html: (g) => dtDate(Sh(g).arrivedAt || Sh(g).eta) },
      { k: 'where', label: 'Where', core: true, v: (g) => cgWhere(g)[0], html: (g) => { const w = cgWhere(g); return '<span class="badge ' + w[1] + '">' + esc(w[0]) + '</span>'; } },
      { k: 'inv', label: 'Invoice (USD)', core: true, num: true, v: (g) => T(g).invoice, html: (g) => usdF(T(g).invoice), total: (rows) => usdF(dtSum(rows, (g) => T(g).invoice)) },
      { k: 'paid', label: 'Paid (USD)', core: true, num: true, v: (g) => T(g).paidUsd, html: (g) => usdF(T(g).paidUsd), total: (rows) => usdF(dtSum(rows, (g) => T(g).paidUsd)) },
      { k: 'bal', label: 'Balance (USD)', core: true, num: true, cls: 'b', v: (g) => Math.max(0, T(g).balance), html: (g) => T(g).balance > 0.005 ? usdF(T(g).balance) : dtNil, total: (rows) => usdF(dtSum(rows, (g) => Math.max(0, T(g).balance))) },
      { k: 'balX', label: 'Balance (' + baseSym() + ')', money: true, v: (g) => Math.round(T(g).balanceHome) || '' },
      { k: 'st', label: 'Status', core: true, v: (g) => T(g).status, html: (g) => cgBadge(T(g)) },
      { k: 'first', label: 'First payment', v: (g) => T(g).first, html: (g) => dtDate(T(g).first) },
      { k: 'final', label: 'Final payment', v: (g) => T(g).final, html: (g) => dtDate(T(g).final) },
      { k: 'hand', label: 'Handed over', v: (g) => g.handedAt || '', html: (g) => g.handedAt ? dtDate(g.handedAt) : dtNil },
      { k: 'by', label: 'Recorded by', v: (g) => g.by || '', cls: 'mut' },
    ],
  });
}
const CG_F = { open: (g, t) => t.status === 'open', ready: (g, t) => t.status === 'paid' && !g.handedAt, hand: (g) => !!g.handedAt, notl: (g) => !g.shipmentId && !g.handedAt, all: () => true };
function cargoView(tabs) {
  const list = cgList().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const TT = new Map(list.map((g) => [g.id, KC.cargoTotals(g, S())])); const T = [...TT.values()];
  const inv = T.reduce((a, t) => a + t.invoice, 0), paid = T.reduce((a, t) => a + t.paidUsd, 0), owed = T.reduce((a, t) => a + Math.max(0, t.balance), 0);
  const rate = KC.cargoTotals({}, S()).rate;
  const n = (k) => list.filter((g) => CG_F[k](g, TT.get(g.id))).length;
  const f = K.ui.cgF || (n('open') ? 'open' : 'all');
  const words = (K.ui.cgQ || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const find = (g) => { const s = (g.shipmentId && byId('shipments', g.shipmentId)) || {}; return [g.no, g.customerName, g.phone, g.description, g.notes, s.code, s.name, s.containerNo].filter(Boolean).join(' ').toLowerCase(); };
  const rows = list.filter((g) => CG_F[f](g, TT.get(g.id))).filter((g) => { if (!words.length) return true; const t = find(g); return words.every((w) => t.includes(w)); });
  const chip = (k, l) => '<button type="button" class="chip' + (f === k ? ' on' : '') + '" data-a="cgF" data-v="' + k + '">' + esc(l) + ' <span class="chip-n">' + fmt(n(k)) + '</span></button>';
  const pcs = list.reduce((a, g) => a + num(g.pieces), 0), kg = list.reduce((a, g) => a + num(g.weightKg), 0);
  const byC = KC.cargoByCustomer(list.filter((g) => { if (!words.length) return true; const t = find(g); return words.every((w) => t.includes(w)); }), S());
  return '<div class="row wrap between mb">' + tabs + (cgCan() ? '<button class="btn pri" data-a="cgNew">' + ic('plus') + tr('Customer goods') + '</button>' : '') + '</div>' +
    '<div class="kpis mb2">' + kpi(tr('Parcels'), fmt(list.length), [pcs ? fmt(pcs) + ' pcs' : '', kg ? fmt(kg) + ' kg' : ''].filter(Boolean).join(' · ') || tr('recorded')) +
      kpi(tr('Invoiced'), usdF(inv), '≈ ' + F(inv * rate)) + kpi(tr('Paid'), usdF(paid), fmt(T.filter((t) => t.status === 'paid').length) + ' ' + tr('fully paid')) +
      kpi(tr('Still owed'), usdF(owed), fmt(n('open')) + ' ' + tr('not fully paid') + ' · ≈ ' + F(owed * rate), true) +
      kpi(tr('To hand over'), fmt(list.filter((g) => !g.handedAt).length), fmt(n('ready')) + ' ' + tr('paid, waiting for the customer')) + '</div>' +
    '<section class="card mb2"><div class="home-card-h"><h2>' + tr('Parcels') + '</h2><span class="hint">1 USD = ' + fmt(rate) + ' ' + baseSym() + '</span></div>' +
      '<div class="pad row wrap ship-tools"><div class="chips">' + chip('open', tr('Still owing')) + chip('ready', tr('Paid · to hand over')) + chip('notl', tr('Not loaded yet')) + chip('hand', tr('Handed over')) + chip('all', tr('All')) + '</div>' +
      '<div class="search grow">' + ic('search') + '<input class="inp" type="search" placeholder="' + esc(tr('Search CG no., customer, phone, goods, container…')) + '" value="' + esc(K.ui.cgQ || '') + '" data-i="cgQ"></div></div>' +
      cargoTable(rows, 'cargoList', list.length ? '<div class="big">🔎</div>' + tr('No parcel matches.') + ' <a href="#" data-a="cgF" data-v="all">' + tr('Show all') + '</a>' : null) + '</section>' +
    (byC.length ? '<section class="card"><div class="home-card-h"><h2>' + tr('By customer') + '</h2><span class="hint">' + fmt(byC.length) + '</span></div>' + dataTable({ id: 'cargoCust', rows: byC, noun: 'customer',
      rowAttr: (c) => ' data-a="cgCust" data-v="' + esc(c.name) + '"',
      cols: [
        { k: 'name', label: 'Customer', core: true, v: (c) => c.name, html: (c) => '<b>' + esc(c.name) + '</b>' },
        { k: 'phone', label: 'Phone', core: true, v: (c) => c.phone || '', cls: 'mut nowrap' },
        { k: 'n', label: 'Parcels', core: true, num: true, v: (c) => c.n },
        { k: 'inv', label: 'Invoiced', core: true, num: true, v: (c) => c.invoiced, html: (c) => usdF(c.invoiced), total: (rs) => usdF(dtSum(rs, (c) => c.invoiced)) },
        { k: 'paid', label: 'Paid', core: true, num: true, v: (c) => c.paid, html: (c) => usdF(c.paid), total: (rs) => usdF(dtSum(rs, (c) => c.paid)) },
        { k: 'owed', label: 'Still owed', core: true, num: true, cls: 'b', v: (c) => c.owed, html: (c) => c.owed > 0.005 ? usdF(c.owed) : dtNil, total: (rs) => usdF(dtSum(rs, (c) => c.owed)) },
        { k: 'po', label: 'Paid / open', core: true, v: (c) => c.paidN + ' / ' + c.openN, cls: 'nowrap' },
      ] }) + '<div class="hint pad">' + tr('Tap a customer to see only their parcels.') + '</div></section>' : '') +
    '<p class="hint mt2">' + tr('Invoices are in USD. Each payment can be in USD or in francs: it is converted at the rate of its day (Settings → exchange rates), and goes into your money like any payment received.') + '</p>';
}
I.cgQ = (el) => { K.ui.cgQ = el.value; clearTimeout(I._cq); I._cq = setTimeout(() => { dtRefresh('cargoList'); if (document.getElementById('cargoCust')) dtRefresh('cargoCust'); }, 150); };
A.cgF = (el) => { K.ui.cgF = el.dataset.v; if (el.dataset.v === 'all') K.ui.cgQ = ''; render(true); };
A.cgCust = (el) => { K.ui.cgQ = el.dataset.v; K.ui.cgF = 'all'; render(true); window.scrollTo({ top: 0, behavior: 'smooth' }); };
/** in a container's window: its customer goods */
function cargoShipTab(s) {
  const list = cgList().filter((g) => g.shipmentId === s.id);
  return (cgCan() ? '<div class="row wrap mb"><button class="btn pri" data-a="cgNew" data-ship="' + s.id + '">' + ic('plus') + tr('Customer goods') + '</button></div>' : '') + cargoTable(list, 'cargoShip');
}
A.shipTab = (el) => { K.ui.shipTab = el.dataset.v; render(true); };
A.cgNew = (el) => cgForm(null, el && el.dataset.ship);
A.cgOpen = (el) => cgOpen(el.dataset.id);
function cgForm(id, preShip) {
  const g = id ? byId('cargo', id) : { shipmentId: preShip || '', invoiceUsd: '' };
  // any container: the open ones first, then the received ones (goods recorded after it arrived), newest first
  const ships = K.raw.shipments.filter((s) => shipAtPlace(s) || s.id === g.shipmentId).sort((a, b) => (KC.stepOf(a.status) === 3) - (KC.stepOf(b.status) === 3) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const names = [...new Set(K.raw.customers.map((c) => c.name).concat(cgList().map((x) => x.customerName)).filter(Boolean))].slice(0, 300);
  const base = baseCode(); const rate = KC.cargoTotals({}, S()).rate;
  const sh = openSheet({
    title: id ? tr('Edit customer goods') + ' ' + (g.no || '') : tr('Customer goods'),
    body: '<div class="col"><div class="grid2">' + field('Customer', inp('customerName', g.customerName || '', 'list="cgCustL" autocomplete="off"') + '<datalist id="cgCustL">' + names.map((n) => '<option value="' + esc(n) + '">').join('') + '</datalist>') + field('Phone', inp('phone', g.phone || '', 'inputmode="tel"')) + '</div>' +
      field('Container', sel('shipmentId', [['', tr('Not loaded yet')]].concat(ships.map((s) => [s.id, shipName(s.id) + ' · ' + tr(KC.SHIP_STEPS[KC.stepOf(s.status)][1])])), g.shipmentId || '')) +
      field('What it is', inp('description', g.description || '', 'placeholder="' + esc(tr('e.g. 2 barrels, 1 fridge, 5 boxes of clothes')) + '"')) +
      '<div class="grid3">' + field('Pieces / boxes', inp('pieces', g.pieces ?? '', 'inputmode="numeric"')) + field('Weight (kg)', inp('weightKg', g.weightKg ?? '', 'inputmode="decimal"')) + field('Volume (m³)', inp('cbm', g.cbm ?? '', 'inputmode="decimal"')) + '</div>' +
      field('Invoice total (USD)', inp('invoiceUsd', g.invoiceUsd ?? '', 'inputmode="decimal" placeholder="0"')) +
      (id ? '' : '<div class="card pad"><h3>' + tr('Deposit paid now') + ' <span class="hint">' + tr('optional') + '</span></h3><div class="grid2 mt">' + field('Amount', inp('depAmt', '', 'inputmode="decimal"')) + field('Currency', sel('depCur', [['USD', 'USD'], ['', base]], 'USD')) + field('How', sel('depM', CG_METHODS, 'Cash')) + field('Date', inp('depDate', todayStr(), 'type="date"')) + '</div><div class="hint">1 USD = ' + fmt(rate) + ' ' + esc(baseSym()) + '</div></div>') +
      field('Notes', '<textarea class="inp" name="notes">' + esc(g.notes || '') + '</textarea>') + '</div>',
    foot: (id && can('containers') && !(g.payments || []).length ? '<button class="btn danger" id="cgDel">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="cgSave">Save</button>',
  });
  $('#cgSave', sh).onclick = async () => {
    const v = formVals(sh); const name = String(v.customerName || '').trim(); if (!name) return toast(tr('Type the customer\'s name'), true);
    const inv = num(v.invoiceUsd); if (!(inv >= 0) || String(v.invoiceUsd).trim() === '') return toast(tr('Type the invoice total in USD'), true);
    const cust = K.raw.customers.find((c) => (c.name || '').trim().toLowerCase() === name.toLowerCase());
    const o = Object.assign({}, g, { id: id || uid('cg_'), customerName: name, customerId: cust ? cust.id : g.customerId || '', phone: String(v.phone || '').trim() || (cust && cust.phone) || '', shipmentId: v.shipmentId || '', description: String(v.description || '').trim(),
      pieces: v.pieces === '' ? null : num(v.pieces), weightKg: v.weightKg === '' ? null : num(v.weightKg), cbm: v.cbm === '' ? null : num(v.cbm), invoiceUsd: Math.round(inv * 100) / 100, notes: String(v.notes || '').trim(), locationId: g.locationId || KC.hoOf(S()), payments: g.payments || [] });
    if (!id) Object.assign(o, { no: 'CG-' + String((K.raw.cargo || []).length + 1).padStart(4, '0'), by: K.me.name || '' }); // the server gives the final number
    if (!id && num(v.depAmt) > 0) o.payments = [{ id: uid('cp_'), date: v.depDate || todayStr(), amount: Math.round(num(v.depAmt) * 100) / 100, currency: v.depCur === 'USD' ? 'USD' : '', rate, method: v.depM, deposit: true }];
    if (await save('cargo', o)) { closeSheet(); refreshSheets(); scheduleRender(); toast(id ? 'Saved' : tr('Customer goods recorded')); if (!id) cgOpen(o.id); }
  };
  if ($('#cgDel', sh)) $('#cgDel', sh).onclick = async () => { if (await confirmBox(tr('Delete these customer goods?'), 'Delete', true)) { await remove('cargo', id); while (K.sheets.length) closeSheet(); scheduleRender(); } };
}
function cgOpen(id) {
  const sh = openSheet({ title: tr('Customer goods'), body: '', foot: '<span></span>' });
  sh._refresh = () => {
    const g = byId('cargo', id); if (!g) return closeSheet(); const t = KC.cargoTotals(g, S()); const base = baseCode();
    $('.sh h2', sh).textContent = tr('Customer goods') + ' ' + (g.no || '');
    setSheetBody(sh, '<div class="row between wrap mb"><div><b>' + esc(g.customerName || '') + '</b>' + (g.phone ? '<div class="tiny muted">' + esc(g.phone) + '</div>' : '') + '</div>' + cgBadge(t) + '</div>' +
      '<div class="kpis mb">' + kpi(tr('Invoice'), usdF(t.invoice)) + kpi(tr('Paid'), usdF(t.paidUsd), t.first ? tr('first') + ' ' + fmtDate(t.first) : '') + kpi(tr('Balance'), t.balance > 0.005 ? usdF(t.balance) : usdF(0), t.balance > 0.005 ? '≈ ' + F(t.balanceHome) : t.final ? tr('fully paid') + ' ' + fmtDate(t.final) : '', true) + '</div>' +
      '<div class="bill-rows small mb">' + [[tr('Container'), cgShipLab(g.shipmentId)], [tr('Goods'), [g.description, num(g.pieces) ? num(g.pieces) + ' pcs' : '', num(g.weightKg) ? num(g.weightKg) + ' kg' : '', num(g.cbm) ? num(g.cbm) + ' m³' : ''].filter(Boolean).join(' · ') || '—'], [tr('Recorded by'), g.by || '—'], g.handedAt ? [tr('Handed over'), fmtDate(g.handedAt)] : null].filter(Boolean).map(([k, v]) => '<div class="row between cl"><span class="muted">' + esc(k) + '</span><b>' + esc(v) + '</b></div>').join('') + '</div>' +
      (g.notes ? '<div class="loss-note">' + esc(g.notes) + '</div>' : '') +
      '<h3 class="mb">' + tr('Payments') + '</h3>' + (t.pays.length ? '<div class="card list mb">' + t.pays.map((p) => '<div class="li" style="cursor:default"><div class="grow"><div class="b">' + (p.currency === 'USD' ? usdF(p.amount) + ' <span class="hint">≈ ' + F(p.home) + '</span>' : F(p.amount) + ' <span class="hint">= ' + usdF(p.usd) + '</span>') + (p.deposit ? ' <span class="badge">' + tr('Deposit') + '</span>' : '') + '</div><div class="tiny muted">' + esc([fmtDate(p.date), p.method, p.ref, '1 USD = ' + fmt(num(p.rate) || t.rate), p.by].filter(Boolean).join(' · ')) + '</div></div></div>').join('') + '</div>' : '<div class="tiny muted mb">' + tr('Nothing paid yet.') + '</div>') +
      (cgCan() && t.balance > 0.005 ? '<div class="card pad mb"><h3>' + tr('Record a payment') + '</h3><div class="grid2 mt">' + field('Amount', inp('cpAmt', '', 'inputmode="decimal" placeholder="' + esc(String(t.balance)) + ' USD"')) + field('Currency', sel('cpCur', [['USD', 'USD'], ['', base]], 'USD')) + field('How', sel('cpM', CG_METHODS, 'Cash')) + field('Date', inp('cpDate', todayStr(), 'type="date"')) + '</div>' + field('Reference', inp('cpRef', '', 'placeholder="Optional"')) + '<div class="hint" id="cpEq"></div><button class="btn pri mt" data-a="cgPay" data-id="' + g.id + '">' + ic('check', 'sm') + tr('Record payment') + '</button></div>' : ''));
    const eq = () => { const a = num($('[name=cpAmt]', sh) && $('[name=cpAmt]', sh).value); const c = $('[name=cpCur]', sh); const e = $('#cpEq', sh); if (!e || !c) return; e.textContent = a > 0 ? (c.value === 'USD' ? '≈ ' + F(a * t.rate) : '= ' + usdF(a / t.rate)) + ' · ' + tr('balance after') + ': ' + usdF(Math.max(0, t.balance - (c.value === 'USD' ? a : a / t.rate))) : '1 USD = ' + fmt(t.rate) + ' ' + baseSym(); };
    sh.oninput = eq; sh.onchange = eq; eq();
    $('.sf', sh).innerHTML = (can('containers') ? '<button class="btn" data-a="cgEdit" data-id="' + g.id + '">' + ic('edit', 'sm') + tr('Edit') + '</button>' + (g.handedAt ? '' : '<button class="btn" data-a="cgHand" data-id="' + g.id + '">' + ic('check', 'sm') + tr('Handed over') + '</button>') : '') + '<button class="btn pri grow" data-a="sheetClose">Close</button>';
  };
  sh._refresh();
}
A.cgEdit = (el) => cgForm(el.dataset.id);
A.cgPay = async (el) => {
  const g = byId('cargo', el.dataset.id); const sh = el.closest('.scrim'); const v = formVals(sh); const amt = Math.round(num(v.cpAmt) * 100) / 100;
  if (!(amt > 0)) return toast(tr('Type the amount received'), true);
  const rate = KC.cargoTotals({}, S()).rate;
  const p = { id: uid('cp_'), date: v.cpDate || todayStr(), amount: amt, currency: v.cpCur === 'USD' ? 'USD' : '', rate, method: v.cpM, ref: String(v.cpRef || '').trim() };
  const o = Object.assign({}, g, { payments: (g.payments || []).concat([p]) }); const t = KC.cargoTotals(o, S());
  if (await save('cargo', o)) { toast(t.status === 'paid' ? tr('Fully paid') : tr('Payment recorded') + ' · ' + tr('balance') + ' ' + usdF(t.balance)); refreshSheets(); render(true); }
};
A.cgHand = async (el) => {
  const g = byId('cargo', el.dataset.id); const t = KC.cargoTotals(g, S());
  if (t.balance > 0.005 && !(await confirmBox(g.customerName + ' ' + tr('still owes') + ' ' + usdF(t.balance) + '. ' + tr('Hand the goods over anyway?'), tr('Handed over')))) return;
  if (await save('cargo', Object.assign({}, g, { handedAt: todayStr() }))) { refreshSheets(); render(true); toast(tr('Handed over')); }
};
