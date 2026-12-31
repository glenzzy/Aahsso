// Unit tests for the shared business logic: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const KC = require('../public/compute.js');

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
function base() {
  return {
    settings: { fxRate: 600, defaultMarkup: 100, minMarkup: 50, roundTo: 50 },
    products: [{ id: 'oats', name: 'Oats', category: 'Food & Snacks' }, { id: 'tv', name: 'TV', category: 'Electronics' }, { id: 'car', name: 'Toyota', category: 'Vehicles' }],
    shipments: [{ id: 'c1', status: 'received', fxRate: 600, receivedAt: '2026-10-01', costs: [
      { side: 'US', amount: 1000, currency: 'USD', appliesTo: 'goods' },        // 600,000 F to goods only
      { side: 'CM', amount: 300000, currency: 'XAF', appliesTo: 'l_car' },        // car customs to the car only
    ] }],
    lots: [
      { id: 'l_oats1', productId: 'oats', qty: 10, unitCost: 10, currency: 'USD', shipmentId: 'c1', purchaseDate: '2026-09-01', expiry: '2027-03-01' },
      { id: 'l_oats2', productId: 'oats', qty: 10, unitCost: 9, currency: 'USD', shipmentId: 'c1', purchaseDate: '2026-09-05', expiry: '2026-12-01' },
      { id: 'l_tv', productId: 'tv', qty: 2, unitCost: 310, currency: 'USD', shipmentId: 'c1', purchaseDate: '2026-09-02', recvMissing: 0 },
      { id: 'l_car', productId: 'car', qty: 1, unitCost: 3000, currency: 'USD', shipmentId: 'c1', purchaseDate: '2026-09-03' },
    ],
    sales: [], adjustments: [],
  };
}

test('landed cost: goods-only costs skip vehicles, by value', () => {
  const C = KC.computeAll(base());
  // goods value: oats 10*10*600 + 10*9*600 = 114000; tv 2*310*600 = 372000; total 486000
  near(C.lotX.l_oats1.landedUnit, 6000 + 600000 * 60000 / 486000 / 10);
  near(C.lotX.l_tv.landedUnit, 186000 + 600000 * 372000 / 486000 / 2);
  near(C.lotX.l_car.landedUnit, 1800000 + 300000); // only its own customs
  near(C.shipX.c1.landedX, 486000 + 1800000 + 900000);
});

test('FIFO allocation takes earliest expiry first', () => {
  const raw = base(); const C = KC.computeAll(raw);
  const a = KC.allocate(C, raw.lots, 'oats', 12);
  assert.deepEqual(a, [{ lotId: 'l_oats2', qty: 10 }, { lotId: 'l_oats1', qty: 2 }]);
  assert.equal(KC.allocate(C, raw.lots, 'oats', 21), null);
});

test('sale totals, deposit status, discount spread, returns & restock', () => {
  const raw = base(); let C = KC.computeAll(raw);
  const sale = { id: 's1', date: '2026-11-07', discount: 1000, lines: [{ productId: 'oats', qty: 4, unitPrice: 15000, alloc: KC.allocate(C, raw.lots, 'oats', 4), returns: [] }], payments: [{ id: 'p', amount: 20000 }] };
  raw.sales.push(sale); C = KC.computeAll(raw);
  const x = C.saleX.s1;
  assert.equal(x.total, 59000); assert.equal(x.balance, 39000); assert.equal(x.status, 'partial');
  assert.equal(C.prodX.oats.available, 16);
  sale.lines[0].returns = [{ qty: 1, restock: true, alloc: [{ lotId: 'l_oats2', qty: 1 }] }];
  C = KC.computeAll(raw);
  assert.equal(C.prodX.oats.available, 17);
  near(C.saleX.s1.net, 59000 - 15000 * (59000 / 60000));
  sale.status = 'cancelled'; C = KC.computeAll(raw);
  assert.equal(C.prodX.oats.available, 20); assert.equal(C.saleX.s1.profit, 0);
});

test('validateSale blocks overselling, allows editing own sale', () => {
  const raw = base(); const C = KC.computeAll(raw);
  const s = { id: 's1', lines: [{ productId: 'tv', qty: 2, alloc: KC.allocate(C, raw.lots, 'tv', 2) }] };
  assert.deepEqual(KC.validateSale(raw, s), []);
  raw.sales.push(s);
  assert.deepEqual(KC.validateSale(raw, s), [], 're-saving the same sale is fine');
  const s2 = { id: 's2', lines: [{ productId: 'tv', qty: 1, alloc: [{ lotId: 'l_tv', qty: 1 }] }] };
  assert.equal(KC.validateSale(raw, s2).length, 1);
});

test('stock losses: missing on arrival and adjustments', () => {
  const raw = base(); raw.lots[2].recvMissing = 1; raw.adjustments.push({ lotId: 'l_oats1', qty: -2 });
  const C = KC.computeAll(raw);
  assert.equal(C.prodX.tv.available, 1); assert.equal(C.prodX.oats.available, 18);
  assert.ok(C.shipX.c1.lossX > 0);
});

test('in-transit stock is not sellable', () => {
  const raw = base(); raw.shipments[0].status = 'at_port';
  const C = KC.computeAll(raw);
  assert.equal(C.prodX.oats.available, 0); assert.equal(C.prodX.oats.transit, 20);
});

test('pricing: markup, min, rounding, fixed price', () => {
  const raw = base(); raw.products[0].markup = 50; const C = KC.computeAll(raw);
  const cost = C.prodX.oats.avgCost;
  assert.equal(C.prodX.oats.priceMax, Math.ceil(cost * 1.5 / 50) * 50);
  raw.products[0].priceMax = 20000; const C2 = KC.computeAll(raw);
  assert.equal(C2.prodX.oats.priceMax, 20000); assert.ok(C2.prodX.oats.priceMin <= 20000);
});

test('permissions: role presets and overrides', () => {
  const s = KC.permsFor({ role: 'sales' });
  assert.equal(s.sell, true); assert.equal(s.costs, false); assert.equal(s.salesAll, false);
  const s2 = KC.permsFor({ role: 'sales', perms: { salesAll: true, sell: false } });
  assert.equal(s2.salesAll, true); assert.equal(s2.sell, false);
  assert.equal(KC.permsFor({ role: 'owner', perms: { team: false } }).team, true, 'owner cannot be restricted');
  assert.equal(KC.permsFor({ role: 'manager' }).team, false);
  assert.equal(KC.permsFor({ role: 'admin', active: false }).sell, false);
  assert.equal(KC.permsFor(null).home, undefined);
});

test('unit conversions', () => {
  assert.equal(KC.convertSize(2.6, 'kg'), '5.73 lb');
  assert.equal(KC.convertSize(5, 'lb'), '2.27 kg');
  assert.equal(KC.convertSize(16, 'oz'), '453.59 g');
  assert.equal(KC.convertSize(1, 'gal'), '3.79 L');
  assert.equal(KC.convertSize(500, 'mL'), '16.91 fl oz');
  assert.equal(KC.convertSize(55, 'inch (screen)'), '139.7 cm');
  assert.equal(KC.convertSize('', 'kg'), '');
});

test('analytics: facts, grouping, movers, projections', () => {
  const raw = base(); let C = KC.computeAll(raw);
  const mk = (id, date, pid, qty, price, hour = 10) => { const s = { id, date, createdAt: date + 'T' + String(hour).padStart(2, '0') + ':00:00', createdById: 'u1', createdBy: 'Ann', lines: [{ productId: pid, qty, unitPrice: price, alloc: KC.allocate(C, raw.lots, pid, qty), returns: [] }], payments: [] }; raw.sales.push(s); C = KC.computeAll(raw); };
  mk('a', '2026-11-01', 'oats', 3, 15000); mk('b', '2026-11-02', 'oats', 3, 15000); mk('c', '2026-11-03', 'tv', 1, 450000, 15);
  const f = KC.saleFacts(raw, C, { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(f.length, 3);
  const byCat = KC.groupBy(f, (x) => x.category);
  assert.equal(byCat.find((g) => g.key === 'Electronics').revenue, 450000);
  const sum = KC.summarize(f); assert.equal(sum.n, 3); assert.equal(sum.qty, 7);
  const h = KC.inventoryHealth(raw, C, '2026-11-07');
  const oats = h.find((x) => x.id === 'oats');
  assert.equal(oats.sold30, 6); assert.equal(oats.available, 14); assert.ok(oats.velocity > 0);
  assert.equal(h.find((x) => x.id === 'car').status, 'slow', 'unsold 37 days = slow');
  assert.equal(KC.inventoryHealth(raw, C, '2026-11-20').find((x) => x.id === 'car').status, 'dead', 'unsold 50 days = not selling');
  const P = KC.projections(raw, C, '2026-11-07', h);
  assert.ok(P.projectedMonthRev >= P.mtd.revenue);
  assert.equal(P.containers.length, 1);
  assert.ok(P.reorder.every((r) => r.suggest > 0));
});

test('stress: 3000 products, 9000 lots, 20000 sales computes fast', () => {
  const raw = { settings: {}, products: [], lots: [], shipments: [{ id: 'c', status: 'received', costs: [{ amount: 5000, currency: 'USD' }] }], sales: [], adjustments: [] };
  for (let i = 0; i < 3000; i++) { raw.products.push({ id: 'p' + i, name: 'Item ' + i, category: 'Cat' + (i % 10) }); for (let j = 0; j < 3; j++) raw.lots.push({ id: 'l' + i + '_' + j, productId: 'p' + i, qty: 50, unitCost: 5, currency: 'USD', shipmentId: 'c', purchaseDate: '2026-0' + (j + 1) + '-01' }); }
  for (let k = 0; k < 20000; k++) { const i = k % 3000; raw.sales.push({ id: 's' + k, date: '2026-10-' + String(1 + (k % 28)).padStart(2, '0'), lines: [{ productId: 'p' + i, qty: 1, unitPrice: 6000, alloc: [{ lotId: 'l' + i + '_0', qty: 1 }] }], payments: [{ amount: 6000 }] }); }
  let t = Date.now(); const C = KC.computeAll(raw); const tCompute = Date.now() - t;
  t = Date.now(); const h = KC.inventoryHealth(raw, C, '2026-10-30'); KC.projections(raw, C, '2026-10-30', h); const tAnalytics = Date.now() - t;
  console.log(`    computeAll: ${tCompute} ms · analytics: ${tAnalytics} ms`);
  assert.ok(tCompute < 1500, 'computeAll under 1.5s'); assert.ok(tAnalytics < 4000, 'analytics under 4s');
  assert.equal(C.prodX.p0.available, 150 - 7);
});

test('client orders: lot held for one customer, sellable at sea, invisible to others', () => {
  const raw = base(); raw.shipments.push({ id: 'c2', status: 'in_transit', costs: [] });
  raw.lots.push({ id: 'l_car2', productId: 'car', qty: 1, unitCost: 4000, currency: 'USD', shipmentId: 'c2', reservedFor: 'cust_A', purchaseDate: '2026-10-10' });
  let C = KC.computeAll(raw);
  assert.equal(C.prodX.car.reserved, 1);
  assert.equal(KC.allocate(C, raw.lots, 'car', 2, {}, 'cust_A').length, 2, 'client A can take the general car and their own');
  assert.equal(KC.allocate(C, raw.lots, 'car', 2, {}, 'cust_B'), null, 'client B cannot take A\'s car');
  const a1 = KC.allocate(C, raw.lots, 'car', 1, {}, 'cust_A'); assert.deepEqual(a1, [{ lotId: 'l_car2', qty: 1 }], 'reserved lot is used first for its client');
  const b1 = KC.allocate(C, raw.lots, 'car', 1, {}, 'cust_B'); assert.deepEqual(b1, [{ lotId: 'l_car', qty: 1 }], 'others only get the general car');
  assert.equal(KC.validateSale(raw, { id: 'x', customerId: 'cust_B', lines: [{ productId: 'car', qty: 1, alloc: [{ lotId: 'l_car2', qty: 1 }] }] }).length, 1);
  assert.equal(KC.validateSale(raw, { id: 'x', customerId: 'cust_A', lines: [{ productId: 'car', qty: 1, alloc: [{ lotId: 'l_car2', qty: 1 }] }] }).length, 0);
});
test('credit: limit from customer or default; balance across sales', () => {
  const raw = base(); let C = KC.computeAll(raw);
  raw.sales.push({ id: 's1', customerId: 'A', lines: [{ productId: 'oats', qty: 2, unitPrice: 10000, alloc: [{ lotId: 'l_oats1', qty: 2 }] }], payments: [{ amount: 5000 }] });
  raw.sales.push({ id: 's2', customerId: 'A', status: 'cancelled', lines: [{ productId: 'oats', qty: 1, unitPrice: 10000, alloc: [{ lotId: 'l_oats1', qty: 1 }] }], payments: [] });
  C = KC.computeAll(raw);
  assert.equal(KC.customerBalance(raw, C, 'A'), 15000);
  assert.equal(KC.creditLimitOf({ defaultCreditLimit: 50000 }, { id: 'A' }), 50000);
  assert.equal(KC.creditLimitOf({ defaultCreditLimit: 50000 }, { id: 'A', creditLimit: 0 }), 0);
  assert.equal(KC.creditLimitOf({}, { id: 'A' }), null);
});

test('locations: stock per location, transfers, sales and adjustments per location', () => {
  const raw = base(); raw.transfers = [];
  let C = KC.computeAll(raw);
  assert.equal(C.lotX.l_oats1.byLoc.main, 10);
  raw.transfers.push({ id: 't1', from: 'main', to: 'shop', lines: [{ productId: 'oats', qty: 6, alloc: [{ lotId: 'l_oats1', qty: 6 }] }] });
  C = KC.computeAll(raw);
  assert.equal(C.prodX.oats.byLoc.shop, 6); assert.equal(C.prodX.oats.byLoc.main, 14); assert.equal(C.prodX.oats.available, 20, 'total unchanged');
  assert.equal(KC.allocate(C, raw.lots, 'oats', 7, {}, null, 'shop'), null, 'only 6 at the shop');
  const a = KC.allocate(C, raw.lots, 'oats', 6, {}, null, 'shop'); assert.deepEqual(a, [{ lotId: 'l_oats1', qty: 6 }]);
  raw.sales.push({ id: 's', locationId: 'shop', lines: [{ productId: 'oats', qty: 2, unitPrice: 1, alloc: [{ lotId: 'l_oats1', qty: 2 }] }], payments: [] });
  raw.adjustments.push({ lotId: 'l_oats1', qty: -1, locationId: 'shop' });
  C = KC.computeAll(raw);
  assert.equal(C.prodX.oats.byLoc.shop, 3); assert.equal(C.prodX.oats.byLoc.main, 14);
  assert.equal(KC.validateSale(raw, { id: 'x', locationId: 'shop', lines: [{ productId: 'oats', qty: 4, alloc: [{ lotId: 'l_oats1', qty: 4 }] }] }).length, 1, 'cannot sell 4 at shop');
  assert.equal(KC.validateTransfer(raw, { id: 't2', from: 'shop', to: 'main', lines: [{ alloc: [{ lotId: 'l_oats1', qty: 4 }] }] }).length, 1);
  assert.equal(KC.validateTransfer(raw, { id: 't2', from: 'shop', to: 'main', lines: [{ alloc: [{ lotId: 'l_oats1', qty: 3 }] }] }).length, 0);
  raw.transfers[0].status = 'cancelled'; C = KC.computeAll(raw);
  assert.equal(C.prodX.oats.byLoc.shop || 0, 0, 'cancelled transfer: shop shows no stock (sold items now come from main)');
});
test('wholesale: customer type or bulk quantity picks wholesale price; floor follows', () => {
  const raw = base(); raw.settings.wholesaleMarkup = 40; raw.products[0].bulkQty = 10;
  const C = KC.computeAll(raw); const px = C.prodX.oats;
  assert.ok(px.priceWholesale < px.priceMax);
  assert.equal(KC.autoPrice(C, 'oats', 1, { type: 'Retail' }), px.priceMax);
  assert.equal(KC.autoPrice(C, 'oats', 1, { type: 'Reseller' }), px.priceWholesale);
  assert.equal(KC.autoPrice(C, 'oats', 10, null), px.priceWholesale, 'bulk qty');
  assert.equal(KC.priceFloor(C, 'oats', 1, { type: 'Wholesale' }), Math.min(px.priceMin, px.priceWholesale));
});
test('cash handover: collected per person per day; supplier bill totals; due dates', () => {
  const raw = base(); raw.sales.push({ id: 's', date: '2026-11-07', lines: [], payments: [{ amount: 5000, method: 'Cash', byId: 'u1', date: '2026-11-07' }, { amount: 3000, method: 'MTN MoMo', byId: 'u1', date: '2026-11-07' }, { amount: 2000, method: 'Cash', byId: 'u2', date: '2026-11-07' }, { amount: -1000, method: 'Cash', byId: 'u1', date: '2026-11-07' }] });
  const c = KC.collectedBy(raw, 'u1', '2026-11-07'); assert.equal(c.total, 7000); assert.equal(c.by.Cash, 4000);
  const b = KC.billTotals({ amount: 1000, currency: 'USD', payments: [{ amount: 400 }] }, { fxRate: 600 }); assert.equal(b.balanceX, 360000); assert.equal(b.status, 'partial');
  assert.equal(KC.dueDateOf({ date: '2026-11-07' }, { creditDays: 14 }), '2026-11-21');
});
test('currencies: € purchase converts with container or default rate; base currency can change', () => {
  const raw = base(); raw.settings.fxRates = { USD: 600, EUR: 655.957 };
  raw.lots.push({ id: 'l_eu', productId: 'oats', qty: 1, unitCost: 10, currency: 'EUR', inWarehouse: true, sourceType: 'Local (Cameroon)' });
  let C = KC.computeAll(raw); near(C.lotX.l_eu.unitX, 6559.57);
  raw.shipments[0].fxRates = { USD: 610 }; C = KC.computeAll(raw); near(C.lotX.l_oats1.unitX, 6100, 0.01);
  const ng = { settings: { currency: 'NGN', fxRates: { USD: 1550 } }, products: [{ id: 'p', name: 'x' }], lots: [{ id: 'l', productId: 'p', qty: 1, unitCost: 2, currency: 'USD', inWarehouse: true, sourceType: 'Local (Cameroon)' }, { id: 'l2', productId: 'p', qty: 1, unitCost: 500, currency: 'NGN', inWarehouse: true, sourceType: 'Local (Cameroon)' }], shipments: [], sales: [] };
  const C2 = KC.computeAll(ng); assert.equal(C2.lotX.l.unitX, 3100); assert.equal(C2.lotX.l2.unitX, 500);
});
test('branch transfer in transit: stock leaves source, not yet at destination', () => {
  const raw = base(); raw.transfers = [{ id: 't', from: 'main', to: 'shop', status: 'in_transit', lines: [{ productId: 'oats', qty: 5, alloc: [{ lotId: 'l_oats1', qty: 5 }] }] }];
  let C = KC.computeAll(raw); assert.equal(C.prodX.oats.byLoc.main, 15); assert.equal(C.prodX.oats.byLoc.shop || 0, 0); assert.equal(C.prodX.oats.available, 15); assert.equal(C.prodX.oats.moving, 5);
  raw.transfers[0].status = 'received'; raw.adjustments.push({ lotId: 'l_oats1', qty: -1, locationId: 'shop', reason: 'Missing in transfer' });
  C = KC.computeAll(raw); assert.equal(C.prodX.oats.byLoc.shop, 4); assert.equal(C.prodX.oats.available, 19);
});
test('custom roles: edited and new roles; owner never restricted', () => {
  const roles = { sales: { label: 'Sales rep', perms: ['sell'] }, cashier: { label: 'Cashier', perms: ['payments', 'nonsense'] } };
  assert.equal(KC.permsFor({ role: 'sales' }, roles).payments, false);
  assert.equal(KC.permsFor({ role: 'cashier' }, roles).payments, true); assert.equal(KC.permsFor({ role: 'cashier' }, roles).sell, false);
  assert.equal(KC.permsFor({ role: 'owner' }, { owner: { perms: [] } }).team, true);
  assert.equal(KC.rolesWith(roles).cashier.custom, true);
});
test('MoMo fees: Cameroon tiers, validate txn id, sale totals keep fee separate', () => {
  assert.equal(KC.isMobileMoney('MTN MoMo'), true);
  assert.equal(KC.isMobileMoney('Cash'), false);
  assert.equal(KC.calcMomoFee('Cash', 10000), 0);
  assert.equal(KC.calcMomoFee('MTN MoMo', 2000), 54);
  // 100_000 → 1% + 0.2% tax + 4 = 1000 + 200 + 4 = 1204
  assert.equal(KC.calcMomoFee('MTN MoMo', 100000), 1204);
  assert.equal(KC.calcMomoFee('Orange Money', 400000), 4004);
  // a sale paid by mobile money needs the customer's number or the transaction ID (either one); our receiving number is optional
  assert.match(KC.validatePayment({ method: 'MTN MoMo', amount: 5000, fee: 54, ref: '', account: '677' }), /customer’s mobile money number/);
  assert.equal(KC.validatePayment({ method: 'MTN MoMo', amount: 5000, fee: 54, ref: '', phone: '677123456' }), '');
  assert.equal(KC.validatePayment({ method: 'MTN MoMo', amount: 5000, fee: 54, ref: 'TX1', account: '' }), '');
  assert.equal(KC.validatePayment({ method: 'MTN MoMo', amount: 5000, fee: 54, ref: 'TX1', account: '677' }), '');
  // MTN or Orange from the number; receiving numbers per part of the app
  assert.equal(KC.momoNetwork('677 12 34 56'), 'MTN MoMo'); assert.equal(KC.momoNetwork('+237 699 12 34 56'), 'Orange Money');
  assert.equal(KC.momoNetwork('651234567'), 'MTN MoMo'); assert.equal(KC.momoNetwork('657123456'), 'Orange Money'); assert.equal(KC.momoNetwork('612345678'), null); assert.equal(KC.momoNetwork('12345'), null);
  const accS = { momoAccounts: [{ method: 'MTN MoMo', number: '670000001' }, { method: 'MTN MoMo', number: '670000002', use: 'pos' }, { method: 'Orange Money', number: '690000001', use: 'resto' }] };
  assert.deepEqual(KC.momoAccountsFor(accS, 'pos', 'MTN MoMo').map((a) => a.number), ['670000002']);
  assert.deepEqual(KC.momoAccountsFor(accS, 'sales', 'MTN MoMo').map((a) => a.number), ['670000001']);
  assert.deepEqual(KC.momoAccountsFor(accS, 'pos', 'Orange Money').map((a) => a.number), ['690000001']); // nothing for the POS or everywhere: any Orange number
  assert.equal(KC.validatePayment({ method: 'Cash', amount: 5000 }), '');
  const sale = { no: 'S1', lines: [{ qty: 1, unitPrice: 10000, returns: [] }], payments: [{ id: 'p1', amount: 10000, fee: 1204, method: 'MTN MoMo', ref: 'ABC99', account: '677' }] };
  const t = KC.saleTotals(sale);
  assert.equal(t.paid, 10000); assert.equal(t.fees, 1204); assert.equal(t.balance, 0);
  // every sale has its own transaction id (MoMo refs stay on the payment); older sales fall back to the receipt no
  assert.equal(t.txnId, 'TX-S1');
  assert.equal(KC.saleTxnId(Object.assign({}, sale, { txnId: 'TX261110-ABC123' })), 'TX261110-ABC123');
  assert.match(KC.newTxnId('TX', '2026-11-10'), /^TX261110-[0-9A-Z]{6}$/);
});
test('payment modes: sales are Cash / MTN MoMo / Orange Money; purchases may also use bank', () => {
  assert.deepEqual(KC.SALE_PAY_METHODS, ['Cash', 'MTN MoMo', 'Orange Money']);
  assert.match(KC.validatePayment({ method: 'Bank transfer', amount: 5000 }), /Payment mode must be/);
  assert.equal(KC.validatePayment({ method: 'Bank transfer', amount: 5000 }, {}, 'purchase'), '');
  // refunds may go back by an older mode
  assert.equal(KC.validatePayment({ method: 'Bank transfer', amount: -5000 }), '');
  // purchases by MoMo still need the txn ID, but not a receiving number of ours
  assert.match(KC.validatePayment({ method: 'Orange Money', amount: 5000, fee: 54 }, {}, 'purchase'), /Transaction ID/);
  assert.equal(KC.validatePayment({ method: 'Orange Money', amount: 5000, fee: 54, ref: 'OM1' }, {}, 'purchase'), '');
});
test('supplier bills: charges separate from amount, every bill has a txn id', () => {
  const b = { id: 'b_xyz', amount: 100000, currency: 'XAF', payments: [{ id: 'bp1', amount: 60000, fee: 724, method: 'MTN MoMo', ref: 'M1' }] };
  const x = KC.billTotals(b, KC.DEFAULT_SETTINGS);
  assert.equal(x.paid, 60000); assert.equal(x.fees, 724); assert.equal(x.balance, 40000); assert.equal(x.status, 'partial');
  assert.equal(x.txnId, 'PU-XYZ');
  assert.equal(KC.billTxnId(Object.assign({}, b, { txnId: 'PU261110-AAAAAA' })), 'PU261110-AAAAAA');
});
test('cash handover keeps MoMo charges apart from the money to hand over', () => {
  const raw = { sales: [{ id: 's', no: 'S1', txnId: 'TX1', payments: [{ id: 'p', byId: 'u1', date: '2026-11-10', method: 'MTN MoMo', amount: 10000, fee: 1204 }, { id: 'p2', byId: 'u1', date: '2026-11-10', method: 'Cash', amount: 500 }] }] };
  const c = KC.collectedBy(raw, 'u1', '2026-11-10');
  assert.equal(c.total, 10500); assert.equal(c.fees, 1204); assert.equal(c.feesBy['MTN MoMo'], 1204); assert.equal(c.items[0].txnId, 'TX1');
});
test('activity descriptions: plain words for who-did-what', () => {
  const L = { product: () => 'Oats', customer: () => 'Jenny', loc: (x) => (x === 'shop' ? 'Akwa shop' : 'Main warehouse'), ship: () => 'Container #1', supplier: () => 'Trucker', F: (v) => v + ' F', money: (v, c) => c + ' ' + v };
  const s0 = { no: 'S1', customerName: 'Jenny', lines: [{ productId: 'p', name: 'Oats', qty: 2, unitPrice: 5000, returns: [] }], payments: [] };
  assert.match(KC.describeChange('sales', null, s0, L)[0].text, /Sold 2 × Oats to Jenny — 10000 F/);
  const s1 = JSON.parse(JSON.stringify(s0)); s1.status = 'cancelled'; s1.cancelReason = 'Duplicate sale';
  const c = KC.describeChange('sales', s0, s1, L)[0]; assert.match(c.text, /Cancelled sale S1/); assert.equal(c.reason, 'Duplicate sale');
  const s2 = JSON.parse(JSON.stringify(s0)); s2.payments = [{ id: 'a', amount: 3000, method: 'Orange Money', account: '699' }];
  assert.match(KC.describeChange('sales', s0, s2, L)[0].text, /Received 3000 F by Orange Money to 699/);
  const t0 = { no: 'T1', from: 'main', to: 'shop', status: 'in_transit', reason: 'Restock a branch', lines: [{ productId: 'p', qty: 5 }] };
  assert.match(KC.describeChange('transfers', null, t0, L)[0].text, /Sent 5 × Oats Main warehouse → Akwa shop/);
  const t1 = Object.assign({}, t0, { status: 'received', lines: [{ productId: 'p', qty: 5, receivedQty: 4 }] });
  assert.match(KC.describeChange('transfers', t0, t1, L)[0].text, /1 unit\(s\) missing/);
  const ad = KC.describeChange('adjustments', null, { qty: -2, productId: 'p', locationId: 'shop', reason: 'Missing / theft', notes: 'shelf 3' }, L)[0];
  assert.match(ad.text, /Removed 2 × Oats at Akwa shop/); assert.equal(ad.reason, 'Missing / theft · shelf 3');
  assert.match(KC.describeChange('products', { name: 'Oats', priceMax: 10000 }, { name: 'Oats', priceMax: 12000 }, L)[0].text, /price 10000 → 12000/);
  assert.equal(KC.describeChange('audits', { status: 'draft', counts: {} }, { status: 'draft', counts: { p: 1 } }, L).length, 0, 'typing a count is not noise');
});

test('assets: cost in base currency, straight-line & declining depreciation, disposal gain/loss, P&L totals', () => {
  const S = Object.assign({}, KC.DEFAULT_SETTINGS, { fxRates: { USD: 600 } });
  // Stacker bought in the US for $3,000 + 200,000 F shipping/customs, 5 years, nothing left at the end
  const st = { id: 'a1', name: 'Stacker', category: 'Warehouse equipment', price: 3000, currency: 'USD', extraCosts: 200000, purchaseDate: '2026-01-15', usefulLife: 5, residualValue: 0 };
  assert.equal(KC.assetCost(st, S), 2000000);
  assert.equal(KC.assetCost(Object.assign({}, st, { fxRate: 610 }), S), 3000 * 610 + 200000); // its own rate wins
  const v = KC.assetValue(st, S, '2026-11-30');
  assert.equal(Math.round(v.book), 1649462); assert.equal(KC.assetBookOn(st, S, '2026-01-15'), 2000000); // nothing lost on the day it is bought assert.equal(Math.round(v.monthly), 33333);
  assert.equal(Math.round(KC.assetDepreciation(st, S, '2026-11-01', '2026-11-30')), 33333);
  assert.equal(Math.round(KC.assetDepreciation(st, S, '2026-01-01', '2026-12-31')), 383871); // first month only from the 15th
  assert.equal(Math.round(KC.assetDepreciation(st, S, '2027-01-01', '2027-12-31')), 400000);
  assert.equal(KC.assetDepreciation(st, S, '2025-01-01', '2025-12-31'), 0); // not owned yet
  assert.deepEqual(KC.assetSchedule(st, S).map((r) => [r.year, Math.round(r.depreciation), Math.round(r.book)]), [[2026, 383871, 1616129], [2027, 400000, 1216129], [2028, 400000, 816129], [2029, 400000, 416129], [2030, 400000, 16129], [2031, 16129, 0]]);
  assert.equal(KC.assetValue(st, S, '2035-01-01').book, 0); assert.ok(KC.assetValue(st, S, '2035-01-01').fullyDepreciated);
  // residual value: never goes below it
  assert.equal(Math.round(KC.assetValue(Object.assign({}, st, { residualValue: 500000 }), S, '2040-01-01').book), 500000);
  // declining balance (2/L per year)
  assert.equal(Math.round(KC.assetBookOn(Object.assign({}, st, { depMethod: 'declining' }), S, '2026-12-31')), 1224974);
  // land: no depreciation; default life by category
  const land = { name: 'Plot', category: 'Land', price: 5000000, currency: 'XAF', purchaseDate: '2025-03-01' };
  assert.equal(KC.assetValue(land, S, '2026-11-08').book, 5000000); assert.equal(KC.assetDepreciation(land, S, '2026-01-01', '2026-12-31'), 0);
  assert.equal(KC.assetLife({ category: 'Vehicles' }), 5); assert.equal(KC.assetLife({ category: 'Computers & phones' }), 3);
  // sold on 1 Jan 2027 for 1.5M: book 1.6M → loss 100k; no depreciation after the sale
  const sold = Object.assign({}, st, { status: 'sold', disposal: { date: '2027-01-01', amount: 1500000 } });
  const sv = KC.assetValue(sold, S, '2027-06-30');
  assert.equal(sv.gone, true); assert.equal(sv.book, 0); assert.equal(Math.round(sv.bookAtDisposal), 1615054); assert.equal(Math.round(sv.gain), -115054);
  assert.equal(Math.round(KC.assetDepreciation(sold, S, '2027-02-01', '2027-12-31')), 0);
  const stolen = Object.assign({}, st, { status: 'stolen', disposal: { date: '2026-12-31' } });
  assert.equal(Math.round(KC.assetValue(stolen, S, '2027-01-31').gain), -1616129); // full book value lost
  // totals for a month: only owned & active assets count
  const t = KC.assetTotals([st, land, sold, Object.assign({}, st, { id: 'a9', purchaseDate: '2027-05-01' })], S, '2026-11-01', '2026-11-30');
  assert.equal(t.count, 3); assert.equal(Math.round(t.depreciation), 66667); assert.equal(Math.round(t.cost), 9000000);
  const tj = KC.assetTotals([sold], S, '2027-01-01', '2027-01-31'); assert.equal(tj.disposed, 1); assert.equal(Math.round(tj.gain), -115054); assert.equal(tj.count, 0);
  // permissions & activity log text
  assert.equal(KC.permsFor({ role: 'manager' }).assets, true); assert.equal(KC.permsFor({ role: 'sales' }).assets, false);
  const L = { loc: (id) => (id === 'b2' ? 'Akwa shop' : 'Main warehouse'), F: (v) => Math.round(v) + ' F', money: (v, c) => v + ' ' + c };
  assert.match(KC.describeChange('assets', null, st, L)[0].text, /Registered asset Stacker — bought for 3000 USD \+ 200000 F extra costs/);
  assert.match(KC.describeChange('assets', st, Object.assign({}, st, { locationId: 'b2', assignedTo: 'Paul' }), L).map((x) => x.text).join(' | '), /Moved asset Stacker: Main warehouse → Akwa shop \| Asset Stacker now with Paul/);
  const sl = KC.describeChange('assets', st, Object.assign({}, sold, { disposal: { date: '2027-01-01', amount: 1500000, bookValue: 1615054, buyer: 'Ets Ndi', reason: 'Bought a bigger one' } }), L)[0];
  assert.match(sl.text, /Sold asset Stacker to Ets Ndi for 1500000 F .*loss 115054 F/); assert.equal(sl.reason, 'Bought a bigger one');
});
test('delivery: fee kept apart from the sale amount; owed only when the client pays us', () => {
  const base = { no: 'S9', lines: [{ qty: 2, unitPrice: 10000, returns: [] }], payments: [{ amount: 20000 }] };
  const t = (delivery) => KC.saleTotals(Object.assign({}, base, { delivery }));
  assert.equal(t({ mode: 'agency', fee: 3000, payer: 'client_us' }).net, 20000);           // revenue unchanged
  assert.equal(t({ mode: 'agency', fee: 3000, payer: 'client_us' }).deliveryFee, 3000);
  assert.equal(t({ mode: 'agency', fee: 3000, payer: 'client_us' }).due, 23000);
  assert.equal(t({ mode: 'agency', fee: 3000, payer: 'client_us' }).balance, 3000);
  assert.equal(t({ mode: 'agency', fee: 3000, payer: 'client_us' }).status, 'partial');
  assert.equal(t({ mode: 'agency', fee: 3000, payer: 'client_agency' }).balance, 0);       // client pays the agency directly
  assert.equal(t({ mode: 'local', fee: 1500, payer: 'business' }).balance, 0);             // free delivery for the client
  assert.equal(t({ mode: 'pickup', fee: 9999 }).deliveryFee, 0);
  assert.equal(t(undefined).balance, 0);
  const d = KC.cleanDelivery({ mode: 'agency', agency: ' General Express ', destination: 'Bafoussam', fee: '-50', payer: 'hacker', status: 'weird', recipientName: 'x'.repeat(500) });
  assert.equal(d.agency, 'General Express'); assert.equal(d.fee, 0); assert.equal(d.payer, 'client_us'); assert.equal(d.status, 'to_send'); assert.equal(d.recipientName.length, 80);
  assert.deepEqual(KC.cleanDelivery({ mode: 'pickup', fee: 100 }), { mode: 'pickup' });
  assert.deepEqual(KC.cleanDelivery({ mode: 'teleport' }), { mode: 'pickup' });
});
test('online shop: catalogue hides costs, exact stock only when few; orders checked, prices from the catalogue', () => {
  const raw = { settings: {}, products: [{ id: 'a', name: 'Oats', category: 'Food', priceMax: 5000 }, { id: 'b', name: 'TV', category: 'Electronics', priceMax: 150000 }, { id: 'c', name: 'Hidden', priceMax: 100, shopHidden: true }, { id: 'd', name: 'Gone', priceMax: 100, archived: true }],
    lots: [{ id: 'l1', productId: 'a', qty: 40, unitCost: 1000, inWarehouse: true, locationId: 'main' }, { id: 'l2', productId: 'b', qty: 2, unitCost: 90000, inWarehouse: true, locationId: 'main' }, { id: 'l3', productId: 'c', qty: 5, unitCost: 1, inWarehouse: true }, { id: 'l4', productId: 'd', qty: 5, unitCost: 1, inWarehouse: true }],
    shipments: [], sales: [], adjustments: [], transfers: [] };
  const cat = KC.shopCatalog(raw, KC.computeAll(raw));
  assert.deepEqual(cat.map((i) => i.id).sort(), ['a', 'b']);
  const pub = cat.map(KC.publicItem);
  assert.ok(pub.every((i) => !('available' in i) && !('cost' in i) && !('unitCost' in i)));
  assert.equal(pub.find((i) => i.id === 'a').few, null);   // plenty: no exact number
  assert.equal(pub.find((i) => i.id === 'b').few, 2);      // few left: shown
  { // shop details from the item: brand, its own description, featured, newest arrival — still no costs
    const r2 = Object.assign({}, raw, { products: raw.products.map((p) => p.id === 'b' ? Object.assign({}, p, { brand: 'Sony', shopDesc: 'Full HD', shopFeatured: true }) : p), lots: raw.lots.map((l) => l.id === 'l2' ? Object.assign({}, l, { purchaseDate: '2026-12-01' }) : l) });
    const tv = KC.shopCatalog(r2, KC.computeAll(r2)).map(KC.publicItem).find((i) => i.id === 'b');
    assert.equal(tv.brand, 'Sony'); assert.equal(tv.desc, 'Full HD'); assert.equal(tv.featured, true); assert.equal(tv.added, '2026-12-01'); assert.ok(!('available' in tv));
  }
  const ok = { customer: { name: 'Awa', phone: '+237 677 12 34 56' }, items: [{ productId: 'a', qty: 3, unitPrice: 1 }], delivery: { mode: 'agency', agency: 'General Express', destination: 'Bafoussam', fee: 99999, status: 'delivered' } };
  const r = KC.validateShopOrder(ok, cat);
  assert.equal(r.order.lines[0].unitPrice, 5000);           // client cannot set the price
  assert.equal(r.order.subtotal, 15000);
  assert.equal(r.order.delivery.fee, 0);                    // nor the fee or status
  assert.equal(r.order.delivery.status, 'to_send');
  assert.equal(r.order.delivery.recipientName, 'Awa');      // recipient defaults to the client
  const err = (patch) => KC.validateShopOrder(Object.assign({}, ok, patch), cat).error;
  assert.match(err({ customer: { name: 'A', phone: '677123456' } }), /name/);
  assert.match(err({ customer: { name: 'Awa', phone: '123' } }), /phone/);
  assert.match(err({ items: [] }), /empty/);
  assert.match(err({ items: [{ productId: 'zzz', qty: 1 }] }), /no longer available/);
  assert.match(err({ items: [{ productId: 'b', qty: 3 }] }), /Only 2 left/);
  assert.match(err({ items: [{ productId: 'a', qty: 0 }] }), /quantity/);
  assert.match(err({ items: [{ productId: 'a', qty: 1 }, { productId: 'a', qty: 1 }] }), /Duplicate/);
  assert.match(err({ delivery: { mode: 'agency', destination: 'Bafoussam' } }), /agency/);
  assert.match(err({ delivery: { mode: 'local' } }), /town/);
  assert.equal(KC.validateShopOrder(Object.assign({}, ok, { delivery: { mode: 'pickup' } }), cat).order.delivery.mode, 'pickup');
});

test('purchase tax is shared over lines by value and adds up exactly', () => {
  const lines = [{ unitCost: 10, qty: 3 }, { unitCost: 5, qty: 2 }, { unitCost: 20, qty: 1 }]; // 30 + 10 + 20 = 60
  const t = KC.allocTax(lines, 6); // 10 %
  assert.deepEqual(t, [3, 1, 2]);
  const odd = KC.allocTax([{ unitCost: 1, qty: 1 }, { unitCost: 1, qty: 1 }, { unitCost: 1, qty: 1 }], 1);
  assert.equal(Math.round(odd.reduce((a, v) => a + v, 0) * 100) / 100, 1);
  assert.deepEqual(KC.allocTax(lines, 0), [0, 0, 0]);
});

test('tax is part of the landed cost of each unit', () => {
  const raw = { settings: { fxRates: { USD: 600 }, baseCurrency: 'XAF' }, products: [{ id: 'p' }], shipments: [{ id: 's', status: 'received', costs: [{ id: 'c', side: 'US', amount: 100, currency: 'USD' }] }],
    lots: [{ id: 'l', productId: 'p', shipmentId: 's', currency: 'USD', unitCost: 10, unitTax: 1, qty: 10 }], sales: [] };
  const C = KC.computeAll(raw);
  assert.equal(C.lotX.l.landedUnit, (10 + 1 + 10) * C.lotX.l.fx);
  assert.equal(C.shipX.s.goodsX, 110 * C.lotX.l.fx);
  assert.equal(KC.shipPhase('at_port'), 'receive'); assert.equal(KC.shipPhase('loading'), 'ship'); assert.equal(KC.shipPhase('closed'), 'sell');
});

test('selling prices: fixed prices win, otherwise cost + markup', () => {
  const S = { defaultMarkup: 100, minMarkup: 50, wholesaleMarkup: 70, roundTo: 50 };
  assert.deepEqual(KC.sellingPrices({}, 1000, S), { max: 2000, min: 1500, ws: 1700, markup: 100 });
  assert.equal(KC.sellingPrices({ priceMax: 2500 }, 1000, S).max, 2500);
  assert.equal(KC.sellingPrices({ markup: 20 }, 1000, S).max, 1200);
});

test('promotions: lower the price and the floor while running; ignored when ended or not started', () => {
  const day = KC.localDay();
  const base = () => ({ settings: { defaultMarkup: 100, minMarkup: 50, roundTo: 50 }, products: [{ id: 'a', category: 'Phones', priceMax: 10000, priceMin: 9000 }, { id: 'b', category: 'Food', priceMax: 2000 }],
    lots: [{ id: 'l', productId: 'a', qty: 5, unitCost: 5000, currency: 'XAF', inWarehouse: true }, { id: 'm', productId: 'b', qty: 5, unitCost: 500, currency: 'XAF', inWarehouse: true }], sales: [], promos: [] });
  let raw = base(); raw.promos = [{ id: 'p1', name: 'Black Friday', type: 'pct', value: 20, scope: 'category', category: 'Phones', start: day }];
  let C = KC.computeAll(raw);
  assert.equal(C.prodX.a.promo.price, 8000);
  assert.equal(KC.autoPrice(C, 'a', 1, null), 8000);
  assert.equal(KC.priceFloor(C, 'a', 1, null), 8000);
  assert.equal(C.prodX.b.promo, null); // other category
  raw = base(); raw.promos = [{ id: 'p2', type: 'amount', value: 500, scope: 'items', productIds: ['b'], start: '2000-01-01', end: '2000-01-31' }];
  C = KC.computeAll(raw); assert.equal(C.prodX.b.promo, null); assert.equal(KC.autoPrice(C, 'b', 1, null), 2000);
  raw = base(); raw.promos = [{ id: 'p3', type: 'price', value: 1500, scope: 'all', start: day, status: 'ended' }];
  C = KC.computeAll(raw); assert.equal(C.prodX.b.promo, null);
  assert.equal(KC.promoPriceOf({ type: 'price', value: 99999 }, 2000, {}), 2000); // never above the normal price
  assert.equal(KC.promoStatus({ start: '2999-01-01' }), 'scheduled');
});

test('expense phases: each step belongs to a phase; older expenses are day-to-day', () => {
  assert.deepEqual(KC.expenseStage({ stage: 'loading' }).slice(0, 3), ['loading', 'Loading', 'Ship']); // an in-between step of older shipments
  assert.deepEqual(KC.expenseStage({ stage: 'cleared' }).slice(1, 3), ['Arrived · clearing', 'Receive']);
  assert.equal(KC.expenseStage({ stage: 'closed' })[2], 'Sell');
  assert.equal(KC.expenseStage({ stage: 'buy' })[2], 'Buy');
  assert.equal(KC.expenseStage({})[2], 'Day-to-day');
  assert.deepEqual(KC.EXPENSE_PHASES, ['Buy', 'Ship', 'Receive', 'Sell', 'Day-to-day']);
});

test('delivery payment rules: collect = paid before pickup; our delivery = before or on delivery; customer pays the fee', () => {
  const collect = { delivery: KC.cleanDelivery({ mode: 'collect', recipientName: 'Paul', recipientPhone: '677', fee: 2000, destination: 'x' }) };
  assert.equal(collect.delivery.fee, 0); assert.equal(collect.delivery.destination, '');
  assert.match(KC.handOverBlock(collect, 5000, 'delivered'), /only collect once everything is paid/);
  assert.equal(KC.handOverBlock(collect, 0, 'delivered'), '');
  const before = { delivery: KC.cleanDelivery({ mode: 'local', destination: 'Akwa', fee: 1500 }) };
  assert.equal(before.delivery.payWhen, 'before'); assert.match(KC.handOverBlock(before, 1000, 'sent'), /pays before we send/);
  const onDel = { delivery: KC.cleanDelivery({ mode: 'agency', destination: 'Bafoussam', agency: 'General Express', payWhen: 'on_delivery' }) };
  assert.equal(KC.handOverBlock(onDel, 1000, 'sent'), '');
  assert.match(KC.handOverBlock(onDel, 1000, 'delivered'), /collected on delivery/);
  assert.equal(KC.cleanDelivery({ mode: 'local', destination: 'x', payer: 'business' }).payer, 'client_us'); // no more "we pay"
  assert.ok(!KC.DELIVERY_PAYERS.some((p) => p[0] === 'business'));
  const v = KC.validateShopOrder({ customer: { name: 'Ann', phone: '677000000' }, items: [{ productId: 'a', qty: 1 }], delivery: { mode: 'collect' } }, [{ id: 'a', name: 'A', price: 10, available: 5 }]);
  assert.match(v.error, /person who will collect/);
});

test('editions: Aahsso Store never has Ship or Receive; everything else is up to the plan', () => {
  assert.deepEqual(KC.EDITION_KEYS, ['import', 'store', 'resto']);
  assert.equal(KC.editionOf('nonsense').key, 'import', 'unknown → Import (every business before editions)');
  assert.equal(KC.editionHas('store', 'ship'), false); assert.equal(KC.editionHas('store', 'receive'), false);
  assert.equal(KC.editionHas('store', 'buy'), true); assert.equal(KC.editionHas('store', 'payroll'), true);
  assert.equal(KC.featuresOf('import').length, KC.FEATURES.length - KC.RESTO_FEATURES.length, 'everything but the Bar & Resto tools');
  assert.deepEqual(KC.featuresOf('import').map((f) => f[0]).filter((k) => !KC.featuresOf('store').some((f) => f[0] === k)), ['ship', 'receive']);
  // a Store business's staff never get the container permission, whatever their role says
  const P = KC.permsWithFeatures(KC.permsFor({ role: 'manager', active: true }, {}), { ship: false, receive: false });
  assert.equal(P.containers, false); assert.equal(P.purchases, true);
});

/* ---------- Bar & Resto stock: served = off the shelf; the movement ledger ---------- */
function bar() {
  return {
    settings: {}, products: [{ id: 'beer', name: '33 Export 650ml Bottle', unit: 'bottle' }, { id: 'rum', name: 'Rum 700ml' }],
    lots: [{ id: 'L1', productId: 'beer', purchaseDate: '2026-11-20', createdAt: '2026-11-20T09:00:00.000Z', qty: 36, unitCost: 600, currency: 'XAF', inWarehouse: true, vendor: 'SABC Depot', by: 'Ama' },
      { id: 'L2', productId: 'rum', purchaseDate: '2026-11-20', createdAt: '2026-11-20T09:05:00.000Z', qty: 2, unitCost: 8000, currency: 'XAF', inWarehouse: true }],
    menu: [{ id: 'm33', name: '33 Export', price: 1000, uses: [{ productId: 'beer', qty: 1 }] }, { id: 'shot', name: 'Rum shot', price: 1500, uses: [{ productId: 'rum', qty: 0.04 }] }],
    tabs: [{ id: 'T1', status: 'open', tableLabel: '4', saleIds: [] }],
    rorders: [
      { id: 'o1', no: '12', tabId: 'T1', tableLabel: '4', status: 'served', servedAt: '2026-11-21T19:00:00.000Z', servedBy: 'Bea', lines: [{ menuId: 'm33', name: '33 Export', qty: 3, price: 1000 }, { menuId: 'shot', name: 'Rum shot', qty: 5, price: 1500 }] },
      { id: 'o2', no: '13', tabId: 'T1', tableLabel: '4', status: 'accepted', lines: [{ menuId: 'm33', name: '33 Export', qty: 2, price: 1000 }] },
    ],
    sales: [], adjustments: [], transfers: [],
  };
}
test('Bar & Resto: a served ticket leaves the shelf at once; paying does not take it twice', () => {
  const raw = bar(); let C = KC.computeAll(raw);
  assert.equal(C.prodX.beer.available, 33, '36 bought − 3 served (the 2 not served yet stay)');
  near(C.prodX.rum.available, 1.8); assert.equal(C.prodX.beer.inService, 3);
  // the bill is paid: the sale takes 3 from the lots, nothing is "in service" any more
  raw.sales.push({ id: 'S1', no: '7', date: '2026-11-21', status: 'open', source: 'resto', tabId: 'T1', lines: [{ productId: 'm:m33', menuId: 'm33', name: '33 Export', qty: 3, unitPrice: 1000, alloc: [{ lotId: 'L1', qty: 3 }] }], payments: [{ amount: 3000 }] });
  raw.tabs[0].saleIds = ['S1']; C = KC.computeAll(raw);
  assert.equal(C.prodX.beer.available, 33, 'still 33: paying recorded what was served'); assert.ok(!C.prodX.beer.inService);
  // the bill closes: nothing more
  raw.tabs[0].status = 'paid'; C = KC.computeAll(raw); assert.equal(C.prodX.beer.available, 33);
  // a ticket not served yet takes nothing
  assert.deepEqual(KC.servedUnpaid({ tabs: [{ id: 'X', status: 'open' }], rorders: [{ tabId: 'X', status: 'ready', lines: [{ menuId: 'm33', qty: 9 }] }], menu: raw.menu }), {});
});
test('Bar & Resto: 4 beers served, 1 handed back — off the bill; unopened back on the shelf, opened a loss', () => {
  const raw = bar(); raw.rorders = [{ id: 'o1', no: '12', tabId: 'T1', tableLabel: '4', status: 'served', servedAt: '2026-11-21T19:00:00.000Z', lines: [{ menuId: 'm33', name: '33 Export', qty: 4, price: 1000 }] }];
  let C = KC.computeAll(raw); assert.equal(C.prodX.beer.available, 32); assert.equal(KC.tabLines(raw.tabs[0], raw.rorders)[0].qty, 4);
  // not opened: the bill drops to 3, the bottle is back on the shelf
  raw.tabs[0].returns = [{ id: 'r1', menuId: 'm33', price: 1000, qty: 1, opened: false, at: '2026-11-21T19:30:00.000Z' }];
  C = KC.computeAll(raw); assert.equal(KC.tabLines(raw.tabs[0], raw.rorders)[0].qty, 3, 'bill: 3 beers'); assert.equal(C.prodX.beer.available, 33); assert.equal(C.prodX.beer.inService, 3);
  const mv = KC.stockMovements(raw, C).filter((r) => r.productId === 'beer');
  assert.ok(mv.some((r) => r.type === 'return' && r.qty === 1), 'the movement list shows it coming back');
  // opened: off the bill too, but the bottle is a loss (written off), so the shelf stays at 32
  raw.tabs[0].returns[0].opened = true; raw.adjustments = [{ id: 'a1', date: '2026-11-21', productId: 'beer', lotId: 'L1', qty: -1, cause: 'barReturn', reason: 'Opened, then returned at the bar' }];
  C = KC.computeAll(raw); assert.equal(KC.tabLines(raw.tabs[0], raw.rorders)[0].qty, 3); assert.equal(C.prodX.beer.available, 32);
  const w = KC.stockMovements(raw, C).find((r) => r.id === 'adj:a1'); assert.equal(w.type, 'wastage', 'counted as a loss');
  // paid for the 3: nothing is left out on the table
  raw.sales.push({ id: 'S1', no: '7', date: '2026-11-21', status: 'open', source: 'resto', tabId: 'T1', lines: [{ productId: 'm:m33', menuId: 'm33', name: '33 Export', qty: 3, unitPrice: 1000, alloc: [{ lotId: 'L1', qty: 3 }] }], payments: [{ amount: 3000 }] });
  raw.tabs[0].saleIds = ['S1']; C = KC.computeAll(raw); assert.ok(!C.prodX.beer.inService); assert.equal(C.prodX.beer.available, 32, '36 − 3 sold − 1 lost');
  assert.equal(KC.tabLines(raw.tabs[0], raw.rorders)[0].qty, 3);
});
test('stock movements: purchase, served, correction, wastage — with before / after per item', () => {
  const raw = bar();
  raw.adjustments.push({ id: 'A1', lotId: 'L1', productId: 'beer', qty: -2, date: '2026-11-21', createdAt: '2026-11-21T20:00:00.000Z', cause: 'damaged', reason: 'Damaged in store', by: 'Cee' });
  raw.adjustments.push({ id: 'A2', lotId: 'L1', productId: 'beer', qty: 1, date: '2026-11-21', createdAt: '2026-11-21T21:00:00.000Z', reason: 'Found / extra', by: 'Cee' });
  const C = KC.computeAll(raw); const rows = KC.stockMovements(raw, C).filter((r) => r.productId === 'beer');
  assert.deepEqual(rows.map((r) => [r.type, r.dir * r.qty, r.before, r.after]), [['purchase', 36, 0, 36], ['served', -3, 36, 33], ['wastage', -2, 33, 31], ['correction', 1, 31, 32]]);
  assert.equal(rows[0].by, 'Ama'); assert.match(rows[1].ref, /Table 4 · order #12/); assert.equal(rows[1].by, 'Bea'); assert.equal(rows[2].ref, 'Damaged in store');
  assert.equal(rows[rows.length - 1].after, C.prodX.beer.available, 'the last balance is what is in stock');
  // paying the bill adds no second movement
  raw.sales.push({ id: 'S1', no: '7', date: '2026-11-21', status: 'open', source: 'resto', tabId: 'T1', lines: [{ productId: 'm:m33', menuId: 'm33', qty: 3, unitPrice: 1000, alloc: [{ lotId: 'L1', qty: 3 }] }] });
  raw.tabs[0].saleIds = ['S1']; const C2 = KC.computeAll(raw);
  assert.equal(KC.stockMovements(raw, C2).filter((r) => r.productId === 'beer').length, 4);
  // a shop sale (not a table bill) is a Sale
  raw.sales.push({ id: 'S2', no: '8', date: '2026-11-21', createdAt: '2026-11-21T22:00:00.000Z', status: 'open', customerName: 'Walk-in', createdBy: 'Dee', lines: [{ productId: 'beer', qty: 6, unitPrice: 900, alloc: [{ lotId: 'L1', qty: 6 }] }] });
  const r3 = KC.stockMovements(raw, KC.computeAll(raw)).filter((r) => r.productId === 'beer'); const last = r3[r3.length - 1];
  assert.deepEqual([last.type, last.qty, last.before, last.after, last.by], ['sale', 6, 32, 26, 'Dee']);
});

test('venue clock: the venue\'s time zone, whatever the phone says', () => {
  const at = new Date('2026-11-21T22:50:00.000Z'); // 23:50 in Douala (UTC+1)
  const d = KC.venueClock({}, at); assert.deepEqual([d.tz, d.date, d.time, d.mins, d.city], ['Africa/Douala', '2026-11-21', '23:50', 23 * 60 + 50, 'Douala']);
  const t = KC.venueClock({ timezone: 'Asia/Tokyo' }, at); assert.deepEqual([t.date, t.time], ['2026-11-22', '07:50'], 'Tokyo is already the next day');
  assert.equal(KC.venueClock({ timezone: 'Not/AZone' }, at).tz, 'Africa/Douala', 'an unknown zone falls back to Douala');
});

test('kitchen: a served dish takes its recipe from stock; it stays orderable; short ingredients are named; kitchen use is a movement', () => {
  const raw = { settings: {}, products: [{ id: 'beef', name: 'Beef', unit: 'kg', ingredient: { sku: 'ING-001' } }, { id: 'maggi', name: 'Maggi cubes', unit: 'cube' }, { id: 'onion', name: 'Onion', unit: 'kg' }],
    lots: [{ id: 'B1', productId: 'beef', qty: 2, unitCost: 3500, currency: 'XAF', inWarehouse: true, purchaseDate: '2026-11-22' }, { id: 'M1', productId: 'maggi', qty: 100, unitCost: 25, currency: 'XAF', inWarehouse: true, purchaseDate: '2026-11-22' }],
    menu: [{ id: 'nd', name: 'Ndolè with beef', price: 2500, kind: 'recipe', uses: [{ productId: 'beef', qty: 0.2 }, { productId: 'maggi', qty: 2 }, { productId: 'onion', qty: 0.1 }] }],
    tabs: [{ id: 'T', status: 'open' }], rorders: [{ id: 'o', tabId: 'T', status: 'served', servedAt: '2026-11-22T12:00:00.000Z', lines: [{ menuId: 'nd', name: 'Ndolè with beef', qty: 3 }] }],
    adjustments: [{ id: 'k1', lotId: 'B1', productId: 'beef', qty: -0.5, date: '2026-11-22', createdAt: '2026-11-22T13:00:00.000Z', cause: 'kitchen', reason: 'Staff meal' }], sales: [], transfers: [] };
  const C = KC.computeAll(raw);
  near(C.prodX.beef.available, 2 - 0.6 - 0.5); assert.equal(C.prodX.maggi.available, 94);
  assert.equal(KC.menuUnits(C, raw.menu[0], null), Infinity, 'a dish is never sold out because of one ingredient');
  assert.deepEqual(KC.recipeShort(C, raw.menu[0], null).map((x) => x.productId), ['onion'], 'onion is short');
  const mv = KC.stockMovements(raw, C).filter((r) => r.productId === 'beef');
  assert.deepEqual(mv.map((r) => r.type), ['purchase', 'served', 'used']); assert.equal(mv[2].ref, 'Staff meal'); near(mv[2].after, 0.9);
});

test('Capital & loans: monthly payment, owners and loans, starting capital, checks', () => {
  const s = KC.loanSchedule({ principal: 1200000, ratePct: 12, termMonths: 12, startDate: '2026-01-10' });
  assert.equal(s.emi, 106619); assert.equal(s.rows.length, 12); assert.equal(s.rows[0].due, '2026-02-10'); assert.equal(s.rows[0].interest, 12000); assert.equal(s.rows[11].balance, 0);
  assert.equal(KC.loanSchedule({ principal: 600000, ratePct: 0, termMonths: 6, startDate: '2026-01-31' }).rows[0].due, '2026-02-28'); // no interest: equal parts; month end kept
  const raw = { funders: [{ id: 'a', name: 'Mado', kind: 'equity', stakePct: 60 }, { id: 'b', name: 'Paul', kind: 'equity', stakePct: 40 }, { id: 'bk', name: 'Bank', kind: 'debt' }],
    loans: [{ id: 'l1', funderId: 'bk', principal: 1200000, ratePct: 12, termMonths: 12, startDate: '2026-01-10' }, { id: 'l0', funderId: 'bk', principal: 300000, ratePct: 10, termMonths: 6, startDate: '2026-01-01', opening: true }],
    capital: [{ id: 'opening', type: 'opening', date: '2026-01-01', cash: 500000, banks: [{ name: 'UBA', amount: 2000000 }], wallets: [{ name: 'MoMo', amount: 100000 }], stock: 1400000, equipment: 0 },
      { id: 'opi_a', type: 'injection', opening: true, date: '2026-01-01', funderId: 'a', amount: 2000000 }, { id: 'opi_b', type: 'injection', opening: true, date: '2026-01-01', funderId: 'b', amount: 1000000 },
      { id: 'e1', type: 'injection', date: '2026-02-01', funderId: 'a', amount: 500000 }, { id: 'e3', type: 'loan', date: '2026-01-10', loanId: 'l1', funderId: 'bk', amount: 1200000 },
      { id: 'e4', type: 'repayment', date: '2026-02-10', loanId: 'l1', amount: 106619, interest: 12000 }, { id: 'e5', type: 'drawing', date: '2026-03-01', funderId: 'a', amount: 200000 }] };
  const c = KC.capitalSummary(raw, { from: '2026-02-01', to: '2026-12-31' });
  assert.equal(c.equity, 3300000); assert.equal(c.debt, 1200000 - 94619 + 300000); assert.equal(c.stakeTotal, 100);
  assert.deepEqual(c.flows, { putIn: 500000, loansIn: 0, takenOut: 200000, principalPaid: 94619, interestPaid: 12000 });
  assert.equal(c.funders.a.opening, 2000000); assert.equal(c.funders.a.closing, 2300000); assert.equal(c.loans.l1.next.n, 2);
  assert.deepEqual(c.start, { money: 2600000, has: 4000000, receivables: 0, payables: 0, loans: 300000, capital: 3000000, earlier: 700000 }); // profit kept from before
  assert.equal(KC.capitalInterest(raw, '2026-02-01', '2026-02-28'), 12000); assert.equal(KC.capitalInterest(raw, '2026-03-01', '2026-03-31'), 0);
  assert.match(KC.capitalCheck('funders', { id: 'c', name: 'Eric', kind: 'equity', stakePct: 1 }, raw), /more than 100%/);
  assert.equal(KC.capitalCheck('funders', { id: 'a', name: 'Mado', kind: 'equity', stakePct: 60 }, raw), '');
  assert.match(KC.capitalCheck('capital', { type: 'repayment', date: '2026-03-10', loanId: 'l1', amount: 2000000, interest: 0 }, raw), /more than is still owed/);
  assert.match(KC.capitalCheck('capital', { type: 'repayment', date: '2026-03-10', loanId: 'l1', amount: 1000, interest: 2000 }, raw), /interest part/);
  assert.match(KC.capitalCheck('capital', { type: 'transfer', date: '2026-03-10', funderId: 'a', toFunderId: 'a', stakePct: 5 }, raw), /who gives/);
  assert.match(KC.capitalCheck('loans', { principal: 1000, ratePct: 12, termMonths: 0, funderId: 'bk' }, raw), /between 1 and 600/);
  assert.equal(KC.capitalSummary({ funders: [], loans: [], capital: [] }).de, null);
});

test('Financials: cash ledger from every module, cash flow with carried balances, cash position by account', () => {
  const raw = { settings: { currency: 'XAF' }, suppliers: [{ id: 'sp', name: 'Brasseries' }], funders: [{ id: 'a', name: 'Mado', kind: 'equity', stakePct: 100 }, { id: 'bk', name: 'Bank', kind: 'debt' }], loans: [{ id: 'l1', funderId: 'bk', principal: 100000, ratePct: 12, termMonths: 10, startDate: '2026-02-01' }],
    sales: [{ id: 's1', no: 'S1', tip: 500, lines: [{ productId: 'p', qty: 1, unitPrice: 1000 }], payments: [{ date: '2026-02-03', amount: 1500, method: 'Cash' }] },
      { id: 's2', no: 'S2', lines: [{ productId: 'p', qty: 2, unitPrice: 1000 }], payments: [{ date: '2026-02-05', amount: 2000, method: 'MTN MoMo' }, { date: '2026-03-01', amount: -500, method: 'Cash' }] },
      { id: 's0', no: 'S0', lines: [{ productId: 'p', qty: 1, unitPrice: 9000 }], payments: [{ date: '2025-12-20', amount: 9000, method: 'Cash' }] }], // before the starting position: already in it
    expenses: [{ id: 'e1', date: '2026-02-10', category: 'Rent', amount: 800, method: 'Cash' }, { id: 'e2', date: '2026-03-10', category: 'Salaries & wages', amount: 1200, method: 'Orange Money' }],
    bills: [{ id: 'b1', supplierId: 'sp', amount: 3000, payments: [{ date: '2026-02-11', amount: 1000, method: 'Orange Money', fee: 20 }] }, { id: 'b2', supplierId: 'sp', amount: 50, currency: 'USD', fxRate: 600, payments: [{ date: '2026-03-12', amount: 10, method: 'Bank transfer' }] }, { id: 'bx', status: 'cancelled', payments: [{ date: '2026-02-12', amount: 999 }] }],
    assets: [{ id: 'as', name: 'Freezer', price: 5000, purchaseDate: '2026-03-05', paidBy: 'Cash', disposal: null }],
    claims: [{ id: 'cl', supplierId: 'sp', received: [{ date: '2026-03-15', amount: 300, method: 'Cash' }] }],
    capital: [{ id: 'opening', type: 'opening', date: '2026-01-01', cash: 10000, banks: [{ name: 'UBA', amount: 5000 }], wallets: [{ name: 'Orange Money 69…', amount: 2000 }] },
      { id: 'opi', type: 'injection', opening: true, date: '2026-01-01', funderId: 'a', amount: 17000 },
      { id: 'c1', type: 'injection', date: '2026-03-02', funderId: 'a', amount: 4000, method: 'Bank' }, { id: 'c2', type: 'loan', date: '2026-02-01', loanId: 'l1', funderId: 'bk', amount: 100000, method: 'Bank' },
      { id: 'c3', type: 'repayment', date: '2026-03-01', loanId: 'l1', amount: 10558, interest: 1000, method: 'Bank' }, { id: 'c4', type: 'drawing', date: '2026-03-20', funderId: 'a', amount: 700, method: 'Cash' }] };
  const L = KC.cashLedger(raw, raw.settings);
  assert.equal(L.filter((x) => x.key === 'sales').reduce((a, x) => a + x.amount, 0), 1000 + 2000 + 9000); assert.equal(L.find((x) => x.key === 'tips').amount, 500);
  assert.equal(L.find((x) => x.key === 'refunds').amount, 500); assert.equal(L.find((x) => x.key === 'fees').amount, 20); assert.equal(L.filter((x) => x.key === 'stock').reduce((a, x) => a + x.amount, 0), 1000 + 6000);
  assert.ok(!L.some((x) => x.id === 'bx') && !L.some((x) => x.id === 'opi')); assert.equal(L.find((x) => x.key === 'exp:Salaries & wages').account, 'Orange Money');
  assert.equal(L.find((x) => x.key === 'assetBuy').amount, 5000); assert.equal(L.find((x) => x.key === 'claims').amount, 300);
  assert.equal(L.find((x) => x.key === 'principal').amount, 9558); assert.equal(L.find((x) => x.key === 'interest').amount, 1000);
  const cf = KC.cashFlow(raw, raw.settings, { from: '2026-01-01', to: '2026-03-31', by: 'month' });
  assert.equal(cf.opening, 17000); // the starting money; the December sale is already in it
  const [jan, feb, mar] = cf.periods; assert.equal(jan.net, 0); assert.equal(feb.opening, jan.closing); assert.equal(mar.opening, feb.closing);
  assert.equal(feb.sec.in, 3500); assert.equal(feb.sec.out, -1820); assert.equal(feb.sec.fin, 100000); assert.equal(feb.net, 101680);
  assert.equal(mar.sec.inv, -5000); assert.equal(mar.sec.fin, 4000 - 9558 - 700); assert.equal(Math.round(mar.sec.out), -(500 + 1200 + 6000 + 1000)); assert.equal(mar.sec.in, 300);
  assert.equal(cf.closing, KC.cashPosition(raw, raw.settings).total); // the statement ends where the accounts are
  assert.equal(cf.sections.find((s) => s.key === 'out').rows.find((r) => r.key === 'exp:Rent').cells[1], -800);
  const pos = KC.cashPosition(raw, raw.settings).accounts; assert.equal(pos.Cash, 10000 + 1000 - 800 - 500 - 5000 + 300 - 700 + 500); assert.equal(pos['Orange Money'], 2000 - 1020 - 1200);
  const cash = KC.cashFlow(raw, raw.settings, { from: '2026-01-01', to: '2026-03-31', by: 'quarter', account: 'Cash' }); assert.equal(cash.opening, 10000); assert.equal(cash.closing, pos.Cash);
  assert.equal(KC.cfPeriods('2026-11-01', '2026-11-30', 'day').length, 30); assert.equal(KC.cfPeriods('2026-01-01', '2026-03-31', 'all').length, 1);
});

test('Staff control: clock in only at work, who must clock in, stock caps per role, bar hands out drinks', () => {
  const S = { clockRequired: true, clockGeo: { main: { lat: 4.0511, lng: 9.7679, radius: 30 }, b2: { lat: 4.06, lng: 9.7, radius: 3 } }, roles: { sales: { stockCap: 30 }, viewer: { stockCap: 'hide' } } };
  assert.ok(Math.abs(KC.geoDistance({ lat: 4.0511, lng: 9.7679 }, { lat: 4.0521, lng: 9.7679 }) - 111) < 2);
  assert.equal(KC.clockWhere(S, 'main', { lat: 4.0512, lng: 9.7679 }), ''); // 11 m
  assert.match(KC.clockWhere(S, 'main', { lat: 4.0611, lng: 9.7679 }), /1\.1 km from work/);
  assert.match(KC.clockWhere(S, 'main', null), /Turn on location/);
  assert.equal(KC.clockPlace(S, 'b2').radius, KC.GEO_MIN_RADIUS); // 3 m is below what GPS can do
  assert.equal(KC.clockWhere(S, 'other', null), ''); // no place set: anywhere
  assert.equal(KC.mustClock(S, 'owner'), false); assert.equal(KC.mustClock(S, 'sales'), true); assert.equal(KC.mustClock({}, 'sales'), true); assert.equal(KC.mustClock({ clockRequired: false }, 'sales'), false);
  const now = new Date().toISOString(); const d = KC.localDay(new Date());
  assert.equal(KC.isClockedIn({ attendance: [{ id: 'at_' + d + '_s1', date: d, events: [{ t: 'in', at: now }] }] }, 's1', now, {}), true);
  assert.equal(KC.isClockedIn({ attendance: [{ id: 'at_' + d + '_s1', date: d, events: [{ t: 'in', at: now }, { t: 'break', at: now }] }] }, 's1', now, {}), false); // on a break
  assert.equal(KC.stockCapOf(S, 'sales'), 30); assert.equal(KC.stockCapOf(S, 'viewer'), 0); assert.equal(KC.stockCapOf(S, 'owner'), null); assert.equal(KC.stockCapOf(S, 'manager'), null);
  assert.equal(KC.stockShown(1000, 30), '30+'); assert.equal(KC.stockShown(12, 30), null); assert.equal(KC.stockShown(5, 0), 'In stock'); assert.equal(KC.stockShown(0, 0), 'Sold out'); assert.equal(KC.stockShown(1000, null), null);
  const o = { lines: [{ menuId: 'beer', qty: 2, station: 'bar' }, { menuId: 'fish', qty: 1, station: 'kitchen' }], status: 'ready' };
  assert.equal(KC.serveBlocked(o, { barHandover: true }), true); assert.equal(KC.serveBlocked(o, {}), false);
  assert.deepEqual(KC.orderOuts(o, { barHandover: true }), []); // ordered, not handed: nothing leaves
  const h = Object.assign({}, o, { handedAt: '2026-11-27T10:00:00Z' });
  assert.deepEqual(KC.orderOuts(h, { barHandover: true }).map((g) => [g.key, g.lines.map((l) => l.menuId)]), [['hand', ['beer']]]);
  const sv = Object.assign({}, h, { status: 'served', servedAt: '2026-11-27T10:05:00Z' });
  assert.deepEqual(KC.orderOuts(sv, { barHandover: true }).map((g) => [g.key, g.lines.map((l) => l.menuId)]), [['hand', ['beer']], ['srv', ['fish']]]); // never twice
  assert.deepEqual(KC.orderOuts(sv, {}).map((g) => [g.key, g.lines.length]), [['srv', 2]]); // small bar: all at served, as before
  // stock: a served-unpaid bill with handed drinks takes them off the shelf once
  const raw = { settings: { barHandover: true }, menu: [{ id: 'beer', uses: [{ productId: 'p', qty: 1 }] }], tabs: [{ id: 't', status: 'open', saleIds: [] }], rorders: [Object.assign({ tabId: 't' }, sv)], sales: [], lots: [{ id: 'l', productId: 'p', qty: 10, unitCost: 1, inWarehouse: true, sourceType: 'Local (Cameroon)' }], products: [{ id: 'p', name: 'Beer' }] };
  const C = KC.computeAll(raw); assert.equal(C.prodX.p.inService, 2); assert.equal(C.prodX.p.available, 8);
});

test('Receipt tax is shared over the lines by cost (weighted): Mangos 50, Mambo 30, Flakes 20, tax 3', () => {
  const lines = [{ unitCost: 50, qty: 1 }, { unitCost: 30, qty: 1 }, { unitCost: 20, qty: 1 }];
  assert.deepEqual(KC.allocTax(lines, 3), [1.5, 0.9, 0.6]); // Mangos: 50 / (50 + 30 + 20) × 3
  assert.deepEqual(KC.allocTax([{ unitCost: 25, qty: 2 }, { unitCost: 10, qty: 3 }, { unitCost: 20, qty: 1 }], 3), [1.5, 0.9, 0.6]); // by line value (price × qty)
  const odd = KC.allocTax([{ unitCost: 1, qty: 1 }, { unitCost: 1, qty: 1 }, { unitCost: 1, qty: 1 }], 1); // cents never lost
  assert.equal(Math.round(odd.reduce((a, v) => a + v, 0) * 100) / 100, 1);
});

test('Bar & Resto: kitchen ingredients stay in the kitchen — never sold as themselves, still used by dishes', () => {
  assert.equal(KC.kitchenOnly({ ingredient: { sku: 'ING-1' } }), true); assert.equal(KC.kitchenOnly({ kitchen: true }), true);
  assert.equal(KC.kitchenOnly({ ingredient: { sku: 'ING-1' }, kitchen: false }), false); assert.equal(KC.kitchenOnly({ name: 'Castel' }), false);
  const raw = { products: [{ id: 'onion', name: 'Onion', kitchen: true }, { id: 'beer', name: 'Castel' }], lots: [{ id: 'l1', productId: 'onion', qty: 10, unitCost: 1, inWarehouse: true, sourceType: 'Local (Cameroon)' }, { id: 'l2', productId: 'beer', qty: 10, unitCost: 1, inWarehouse: true, sourceType: 'Local (Cameroon)' }], sales: [] };
  const sell = (pid) => KC.validateSale(raw, { id: 's1', lines: [{ productId: pid, qty: 1, alloc: [{ lotId: pid === 'onion' ? 'l1' : 'l2', qty: 1 }] }] });
  assert.ok(sell('onion').some((m) => /kitchen ingredient/.test(m)), 'an ingredient cannot be sold on its own');
  assert.deepEqual(sell('beer'), []);
  assert.deepEqual(KC.validateSale(raw, { id: 's2', lines: [{ menuId: 'mn_soup', productId: 'onion', qty: 1, alloc: [{ lotId: 'l1', qty: 1 }] }] }), [], 'a dish line using it is fine');
  const C = KC.computeAll(raw); assert.deepEqual(KC.shopCatalog(raw, C).map((x) => x.id).filter((x) => x === 'onion'), [], 'not in the online shop');
});

/* ---------- shifts ---------- */
test('shifts: the rota beats the usual shift, which beats the business hours', () => {
  const S = {}; // default shifts and rules (Mon–Sat 08:00–18:00)
  const raw = { staff: [{ id: 'a', shift: { id: 'night', days: [1, 2, 3, 4, 5] } }, { id: 'b' }], rota: [{ id: KC.rotaId('2026-12-02', 'a'), staffId: 'a', date: '2026-12-02', shiftId: 'morning' }, { id: KC.rotaId('2026-12-03', 'a'), staffId: 'a', date: '2026-12-03', shiftId: '' }] };
  assert.equal(KC.plannedShift(raw, S, 'a', '2026-12-01').id, 'night'); // Tue: usual
  assert.equal(KC.plannedShift(raw, S, 'a', '2026-12-02').id, 'morning'); // Wed: planned on the rota
  assert.equal(KC.plannedShift(raw, S, 'a', '2026-12-03'), null, 'a day off on the rota');
  assert.equal(KC.plannedShift(raw, S, 'a', '2026-12-05'), null, 'Saturday is not one of their days');
  const b = KC.plannedShift(raw, S, 'b', '2026-12-05'); // no usual shift: the business hours
  assert.equal(b.start, '08:00'); assert.equal(b.end, '18:00'); assert.equal(b.paidMin, 480); assert.equal(b.source, 'rules');
  assert.equal(KC.plannedShift(raw, S, 'b', '2026-12-06'), null, 'Sunday is not a working day');
  assert.equal(KC.plannedShift(raw, S, 'a', '2026-12-01').paidMin, 450, '8 h less a 30 min break');
});
test('shifts: a night shift is late, early and overtime across midnight', () => {
  const S = { lateGraceMin: 10 }; const plan = KC.planOf(KC.DEFAULT_SHIFTS.find((s) => s.id === 'night'), 'usual');
  const at = (s) => new Date(s).toISOString();
  const late = KC.dayState({ date: '2026-12-01', events: [{ t: 'in', at: at('2026-12-01T22:25:00') }, { t: 'out', at: at('2026-12-02T05:30:00') }] }, at('2026-12-02T09:00:00'), S, plan);
  assert.equal(late.lateMin, 25); assert.ok(late.late); assert.equal(late.earlyMin, 30); assert.ok(late.early); assert.equal(late.workedMin, 425); assert.equal(late.overtimeMin, 0);
  const ot = KC.dayState({ date: '2026-12-01', events: [{ t: 'in', at: at('2026-12-01T21:50:00') }, { t: 'out', at: at('2026-12-02T07:00:00') }] }, at('2026-12-02T09:00:00'), S, plan);
  assert.equal(ot.lateMin, 0); assert.ok(!ot.early); assert.equal(ot.overtimeMin, 550 - 450);
  // still working at 03:00 the next morning: not "forgot to clock out"
  const on = KC.dayState({ date: '2026-12-01', events: [{ t: 'in', at: at('2026-12-01T22:00:00') }] }, at('2026-12-02T03:00:00'), S, plan);
  assert.equal(on.state, 'in'); assert.ok(!on.open); assert.equal(on.workedMin, 300);
  const forgot = KC.dayState({ date: '2026-12-01', events: [{ t: 'in', at: at('2026-12-01T22:00:00') }] }, at('2026-12-02T11:00:00'), S, plan);
  assert.ok(forgot.open, 'hours after the shift ended');
  // the shift kept on the record wins over a later change of plan; an extra day is never late
  const kept = KC.dayState({ date: '2026-12-01', shift: KC.planOf(KC.DEFAULT_SHIFTS[0], 'rota'), events: [{ t: 'in', at: at('2026-12-01T06:20:00') }] }, at('2026-12-01T07:00:00'), S, plan);
  assert.equal(kept.lateMin, 20);
  assert.equal(KC.dayState({ date: '2026-12-01', extra: true, shift: null, events: [{ t: 'in', at: at('2026-12-01T13:00:00') }] }, at('2026-12-01T14:00:00'), S, plan).late, false);
});
test('shifts: clocking in after midnight belongs to the night shift that began yesterday', () => {
  const raw = { staff: [{ id: 'a', shift: { id: 'night', days: [0, 1, 2, 3, 4, 5, 6] } }], attendance: [] };
  assert.equal(KC.clockDayFor(raw, {}, 'a', new Date('2026-12-02T01:00:00').toISOString()).date, '2026-12-01');
  assert.equal(KC.clockDayFor(raw, {}, 'a', new Date('2026-12-02T21:30:00').toISOString()).date, '2026-12-02');
  raw.attendance.push({ staffId: 'a', date: '2026-12-01', events: [{ t: 'in', at: 'x' }, { t: 'out', at: 'y' }] });
  assert.equal(KC.clockDayFor(raw, {}, 'a', new Date('2026-12-02T05:00:00').toISOString()).date, '2026-12-02', 'already clocked out of last night');
});
test('shifts: the month counts days on the rota, absences, lateness and early leaving', () => {
  const S = {}; const at = (s) => new Date(s).toISOString();
  const raw = { staff: [{ id: 'a', shift: { id: 'evening', days: [1, 2, 3] } }], leaves: [], rota: [{ id: KC.rotaId('2026-11-07', 'a'), staffId: 'a', date: '2026-11-07', shiftId: 'morning' }],
    attendance: [
      { id: 'at_2026-11-02_a', staffId: 'a', date: '2026-11-02', events: [{ t: 'in', at: at('2026-11-02T14:30:00') }, { t: 'out', at: at('2026-11-02T22:00:00') }] }, // late 30
      { id: 'at_2026-11-03_a', staffId: 'a', date: '2026-11-03', events: [{ t: 'in', at: at('2026-11-03T14:00:00') }, { t: 'out', at: at('2026-11-03T20:00:00') }] }, // left 2 h early
      { id: 'at_2026-11-08_a', staffId: 'a', date: '2026-11-08', extra: true, shift: null, events: [{ t: 'in', at: at('2026-11-08T10:00:00') }, { t: 'out', at: at('2026-11-08T12:00:00') }] }, // extra Sunday
    ] };
  const m = KC.staffMonth(raw, raw.staff[0], '2026-11', S, at('2026-12-01T09:00:00'));
  assert.equal(m.scheduled, 13 + 1, 'Mon–Wed in November (13) + one Saturday on the rota');
  assert.equal(m.worked, 3); assert.equal(m.late, 1); assert.equal(m.lateMin, 30); assert.equal(m.early, 1); assert.equal(m.extra, 1);
  assert.equal(m.absent, 14 - 2, 'every planned day without a clock-in');
  assert.ok(m.absentDays.includes('2026-11-07'));
  const mid = KC.staffMonth(raw, raw.staff[0], '2026-11', S, at('2026-11-04T15:00:00'));
  assert.ok(!mid.absentDays.includes('2026-11-04'), 'today\'s evening shift is not over yet');
});
test('shifts: no shifts set up keeps the old working-hours rules', () => {
  const S = { staffRules: { workStart: '08:00', workEnd: '17:00', hoursPerDay: 8, lateGraceMin: 10 } }; const at = (s) => new Date(s).toISOString();
  const a = { id: 'at_2026-12-01_z', staffId: 'z', date: '2026-12-01', events: [{ t: 'in', at: at('2026-12-01T08:15:00') }, { t: 'out', at: at('2026-12-01T17:30:00') }] };
  const old = KC.dayState(a, at('2026-12-01T18:00:00'), S); const now = KC.dayState(a, at('2026-12-01T18:00:00'), S, KC.plannedShift({}, S, 'z', '2026-12-01'));
  assert.equal(old.lateMin, 15); assert.equal(now.lateMin, 15); assert.equal(old.overtimeMin, now.overtimeMin); assert.equal(now.overtimeMin, 555 - 480);
});

test('sold units keep their cost: later purchase edits never move past profit', () => {
  const d = base();
  d.lots[0].costLog = [{ at: '2026-11-01T00:00:00.000Z', by: 'Boss', before: { unitCost: 8, unitTax: 0, qty: 10, landed: 7000 }, after: { unitCost: 10, unitTax: 0, qty: 10 } }];
  d.sales = [
    { id: 's_new', date: '2026-11-10', createdAt: '2026-11-10T09:00:00.000Z', lines: [{ productId: 'oats', qty: 1, unitPrice: 20000, alloc: [{ lotId: 'l_oats1', qty: 1, cost: 5000 }] }], payments: [] }, // cost fixed at the sale
    { id: 's_old', date: '2026-10-05', createdAt: '2026-10-05T09:00:00.000Z', lines: [{ productId: 'oats', qty: 2, unitPrice: 20000, alloc: [{ lotId: 'l_oats1', qty: 2 }] }], payments: [] }, // before the change: the logged cost
    { id: 's_now', date: '2026-11-05', createdAt: '2026-11-05T09:00:00.000Z', lines: [{ productId: 'oats', qty: 1, unitPrice: 20000, alloc: [{ lotId: 'l_oats1', qty: 1 }] }], payments: [] }, // after it: today's cost
  ];
  const C = KC.computeAll(d); const today = C.lotX.l_oats1.landedUnit;
  near(C.saleX.s_new.cogs, 5000);
  near(C.saleX.s_old.cogs, 14000);
  near(C.saleX.s_now.cogs, today);
  // the line facts (reports) agree
  const f = KC.saleFacts(d, C); near(f.find((x) => x.saleId === 's_old').cogs, 14000);
  // a return back to stock takes back the cost the sale had
  d.sales[0].lines[0].returns = [{ qty: 1, restock: true, alloc: [{ lotId: 'l_oats1', qty: 1 }] }];
  near(KC.computeAll(d).saleX.s_new.cogs, 0);
});

test('stampSaleCosts: new units get today\'s cost, saved ones keep theirs, the client cannot set it', () => {
  const d = base(); const C = KC.computeAll(d); const today = C.lotX.l_oats1.landedUnit;
  const old = { createdAt: '2026-11-01T00:00:00.000Z', lines: [{ productId: 'oats', qty: 1, alloc: [{ lotId: 'l_oats1', qty: 1, cost: 4321 }] }] };
  const body = { lines: [{ productId: 'oats', qty: 1, alloc: [{ lotId: 'l_oats1', qty: 1, cost: 1 }] }, { productId: 'tv', qty: 1, alloc: [{ lotId: 'l_tv', qty: 1, cost: 1 }] }] };
  KC.stampSaleCosts(C, body, old);
  assert.equal(body.lines[0].alloc[0].cost, 4321);
  near(body.lines[1].alloc[0].cost, C.lotX.l_tv.landedUnit);
  const fresh = { lines: [{ productId: 'oats', qty: 1, alloc: [{ lotId: 'l_oats1', qty: 1 }] }] }; KC.stampSaleCosts(C, fresh, null);
  near(fresh.lines[0].alloc[0].cost, today);
});
test('Bar & Resto: a dish cooked in a pot — ingredients leave stock when cooked, not with each plate', () => {
  const raw = {
    settings: {}, products: [{ id: 'tom', name: 'Tomato', unit: 'kg', ingredient: { sku: 'ING-1' } }, { id: 'mac', name: 'Cocoyam (macabo)', unit: 'kg', ingredient: { sku: 'ING-2' } }],
    lots: [{ id: 'T', productId: 'tom', purchaseDate: '2026-12-20', qty: 25, unitCost: 600, currency: 'XAF', inWarehouse: true }, { id: 'M', productId: 'mac', purchaseDate: '2026-12-20', qty: 50, unitCost: 400, currency: 'XAF', inWarehouse: true }],
    menu: [{ id: 'stew', name: 'Macabo & stew', price: 1500, kind: 'recipe', batch: true, uses: [{ productId: 'tom', qty: 10, unit: 'kg' }, { productId: 'mac', qty: 10000, unit: 'g' }] },
      { id: 'omelette', name: 'Omelette', price: 800, kind: 'recipe', uses: [{ productId: 'tom', qty: 0.1 }] }],
    tabs: [{ id: 'T1', status: 'open', tableLabel: '2', saleIds: [] }],
    rorders: [{ id: 'o1', tabId: 'T1', tableLabel: '2', status: 'served', servedAt: '2026-12-21T12:00:00.000Z', lines: [{ menuId: 'stew', name: 'Macabo & stew', qty: 6, price: 1500 }, { menuId: 'omelette', name: 'Omelette', qty: 2, price: 800 }] }],
    sales: [], adjustments: [],
  };
  let C = KC.computeAll(raw);
  assert.equal(C.prodX.tom.available, 24.8, 'only the omelette (per plate) is held for the table');
  assert.equal(C.prodX.mac.available, 50, 'plates of the pot dish take nothing');
  assert.deepEqual(KC.saleUses(raw.menu[0]), []); assert.equal(KC.isBatch(raw.menu[0]), true); assert.equal(KC.isBatch(raw.menu[1]), false);
  assert.deepEqual(KC.allocMenu(C, raw.lots, raw.menu[0], 6, 'main'), [], 'paying the bill takes nothing for the pot dish');
  // cooked: 10 kg tomato + 10 kg macabo (typed as 10000 g → 10 kg) leave stock as kitchen use
  assert.equal(KC.uomFactor('g', 'kg', raw.settings, raw.products[1]), 0.001);
  raw.adjustments.push({ id: 'c1', date: '2026-12-21', productId: 'tom', lotId: 'T', qty: -10, cause: 'kitchen', cookId: 'ck1', menuId: 'stew', reason: 'Cooked: Macabo & stew' },
    { id: 'c2', date: '2026-12-21', productId: 'mac', lotId: 'M', qty: -10, cause: 'kitchen', cookId: 'ck1', menuId: 'stew', reason: 'Cooked: Macabo & stew' });
  C = KC.computeAll(raw);
  assert.equal(C.prodX.tom.available, 14.8); assert.equal(C.prodX.mac.available, 40);
  const mv = KC.stockMovements(raw, C).find((r) => r.id === 'adj:c1'); assert.equal(mv.type, 'used'); assert.equal(mv.ref, 'Cooked: Macabo & stew');
  assert.equal(KC.menuUnits(C, raw.menu[0], 'main'), Infinity, 'stays orderable until marked finished');
});
test('units: a bag whose size the buyer typed on the item converts to its stock unit', () => {
  const p = { id: 'rice', unit: 'kg', unitEq: { bag: 25 } };
  assert.equal(KC.uomFactor('bag', 'kg', {}, p), 25, 'the item\'s own bag size wins over the default 50 kg');
  assert.equal(KC.uomFactor('bag', 'kg', {}, { unit: 'kg' }), 50, 'default bag in Settings');
  assert.equal(KC.uomFactor('g', 'kg', {}, p), 0.001);
});

/* ---------- several currencies: accounts, rates by date, money moved, net worth ---------- */
function importer() {
  const raw = {
    settings: { currency: 'XAF', fxRate: 620, fxRates: { USD: 620 }, fxHist: { USD: [['0000-01-01', 600], ['2026-12-01', 620]] }, defaultMarkup: 100, minMarkup: 50, roundTo: 50 },
    accounts: [{ id: 'us', name: 'US bank', kind: 'bank', country: 'US', currency: 'USD', since: '2026-10-01' }],
    products: [{ id: 'lap', name: 'Laptop', category: 'Electronics' }], shipments: [],
    lots: [{ id: 'l1', productId: 'lap', qty: 20, unitCost: 250, currency: 'USD', purchaseDate: '2026-10-05', inWarehouse: true }],
    bills: [{ id: 'b1', supplierId: '', amount: 5000, currency: 'USD', date: '2026-10-05', payments: [{ id: 'bp1', date: '2026-10-05', method: 'Zelle / US bank', amount: 5000 }] }],
    expenses: [
      { id: 'e1', date: '2026-12-12', category: 'Warehouse rent', amount: 62000, currency: 'USD', fAmount: 100, fxRate: 620, accountId: 'us' },
      { id: 'e2', date: '2026-12-15', category: 'MoMo / bank fees', amount: 5000, accountId: 'bank', moveId: 'm1' },
    ],
    moves: [{ id: 'm1', date: '2026-12-15', fromId: 'bank', toId: 'us', sent: 1240000, received: 2000, fee: 5000 }],
    capital: [
      { id: 'opening', type: 'opening', date: '2026-10-01', rates: { USD: 600 }, accounts: [{ id: 'us', amount: 10500 }, { id: 'bank', amount: 1500000 }], stock: 0, equipment: 0 },
      { id: 'opi_o1', type: 'injection', opening: true, date: '2026-10-01', funderId: 'o1', amount: 6000000, currency: 'USD', fAmount: 10000, fxRate: 600 },
    ],
    funders: [{ id: 'o1', name: 'Owner', kind: 'equity', stakePct: 100 }], loans: [], adjustments: [], sales: [],
  };
  let C = KC.computeAll(raw);
  raw.sales.push({ id: 's1', no: 'S1', date: '2026-12-05', lines: [{ productId: 'lap', qty: 20, unitPrice: 300000, alloc: KC.allocate(C, raw.lots, 'lap', 20), returns: [] }], payments: [{ id: 'p1', date: '2026-12-05', amount: 6000000, method: 'Bank transfer' }] });
  C = KC.computeAll(raw);
  return { raw, C };
}
test('money: a purchase keeps the rate of its day, not today\'s', () => {
  const { C } = importer();
  assert.equal(C.lotX.l1.fx, 600); // bought on 5 Oct at 600, the dollar is 620 today
  assert.equal(KC.rateOf(importer().raw.settings, 'USD', null, '2026-12-20'), 620);
  assert.equal(KC.rateOf(importer().raw.settings, 'USD'), 620);
});
test('money: each account keeps its own currency; dollars are worth more when the dollar rises', () => {
  const { raw } = importer();
  const ab = KC.accountBalances(raw, raw.settings);
  const us = ab.rows.find((r) => r.id === 'us'), bank = ab.rows.find((r) => r.id === 'bank');
  assert.equal(us.bal, 7400); // 10,500 − 5,000 (supplier) − 100 (storage) + 2,000 (sent from Douala)
  assert.equal(us.book, 4478000); // 6,300,000 − 3,000,000 − 62,000 + 1,240,000
  assert.equal(us.value, 4588000); // 7,400 × 620
  assert.equal(us.fx, 110000);
  assert.equal(bank.bal, 6255000); // 1,500,000 + 6,000,000 − 1,240,000 − 5,000
  // the cash flow keeps its old figures (home values) and adds the rate effect separately
  const pos = KC.cashPosition(raw, raw.settings);
  assert.equal(Math.round(pos.accounts['US bank']), 4478000);
  assert.equal(Math.round(pos.value), 4588000 + 6255000);
});
test('money: net worth adds up — start + profit + exchange rates + owners', () => {
  const { raw, C } = importer();
  const profit = 6000000 - 3000000 - 62000 - 5000; // sales − cost of goods − expenses (the transfer fee included)
  const nw = KC.netWorth(raw, raw.settings, C, { today: '2026-12-20', profit });
  assert.equal(Math.round(nw.net), 10843000);
  assert.equal(Math.round(nw.start), 7800000); // 10,500 $ at 600 + 1,500,000 F
  assert.equal(Math.round(nw.exchange.total), 110000);
  assert.equal(nw.owners, 0);
  assert.equal(Math.round(nw.other), 0);
  assert.deepEqual(nw.cash, { XAF: 6255000, USD: 7400 });
  // at another rate, only the dollars move
  const at600 = KC.netWorth(raw, raw.settings, C, { today: '2026-12-20', profit, rates: { USD: 600 } });
  assert.equal(Math.round(at600.net), 10843000 - 7400 * 20);
});
test('money: a dollar bill paid in francs — the gap is an exchange gain or loss, not a cost', () => {
  const { raw, C } = importer();
  raw.bills.push({ id: 'b2', amount: 1000, currency: 'USD', fxRate: 600, date: '2026-12-16', payments: [{ id: 'bp2', date: '2026-12-16', method: 'Cash', accountId: 'bank', amount: 1000, paid: 615000 }] });
  const ML = KC.moneyLedger(raw, raw.settings);
  const line = ML.lines.find((x) => x.pay === 'bp2');
  assert.equal(line.amount, 615000); assert.equal(line.camt, 615000); assert.equal(line.accId, 'bank');
  assert.equal(ML.realized.length, 1); assert.equal(ML.realized[0].amount, -15000);
  const nw = KC.netWorth(raw, raw.settings, C, { today: '2026-12-20', profit: 0 });
  assert.equal(Math.round(nw.exchange.realized), -15000);
});
test('money: moving money between accounts is neither income nor a cost', () => {
  const { raw } = importer();
  const cf = KC.cashFlow(raw, raw.settings, { from: '2026-12-01', to: '2026-12-31', by: 'month' });
  assert.equal(cf.totals.mv, 0); // 1,240,000 out of Douala, the same value into the US bank
  assert.equal(cf.sections.find((s) => s.key === 'in').rows.some((r) => r.key.startsWith('move')), false);
  assert.ok(cf.foreign);
  // December: the dollar went from 600 to 620 on the 1st — dollars held all month gain 20 F each
  const us = KC.cashFlow(raw, raw.settings, { from: '2026-12-01', to: '2026-12-31', by: 'month', account: 'US bank' });
  assert.equal(Math.round(us.totals.fx), 110000); // 5,500 $ held on 1 December, bought at 600, now 620
});
test('money: rates by date, accounts and moves are checked', () => {
  const S = { fxRates: { USD: 600 } };
  const h = KC.fxHistWith(S, { USD: 620 }, '2026-12-01');
  assert.deepEqual(h.USD, [['0000-01-01', 600], ['2026-12-01', 620]]);
  assert.deepEqual(KC.fxHistWith({ fxRates: { USD: 600 } }, { USD: 600 }, '2026-12-01'), {}); // nothing changed
  assert.equal(KC.histRate({ fxHist: h }, 'USD', '2026-11-30'), 600);
  assert.equal(KC.accountCheck({ id: 'a1', name: 'cash', kind: 'cash', currency: 'XAF' }, [], {}), 'You already have an account called cash');
  assert.equal(KC.accountCheck({ id: 'a1', name: 'US bank', kind: 'bank', currency: 'USD', country: 'US' }, [{ id: 'a2', name: 'US Bank' }], {}), 'You already have an account called US bank');
  assert.equal(KC.accountCheck({ id: 'a1', name: 'Wallet', kind: 'mobile', currency: 'XAF', country: 'CM', phone: '12345' }, [], {}), 'Check the phone number of Wallet');
  assert.equal(KC.normPhone('6 77 00 00 00', 'CM'), '+237677000000');
  assert.equal(KC.normPhone('(713) 555-0100', 'US'), '+17135550100');
  const list = KC.moneyAccounts({ accounts: [{ id: 'us', name: 'US bank', kind: 'bank', currency: 'USD' }] }, { currency: 'XAF' });
  assert.equal(KC.moveCheck({ date: '2026-12-01', fromId: 'cash', toId: 'us', sent: 600000 }, list), 'Enter the amount that arrived in US bank');
  assert.equal(KC.moveCheck({ date: '2026-12-01', fromId: 'cash', toId: 'cash', sent: 1 }, list), 'Choose two different accounts');
  assert.equal(KC.moveCheck({ date: '2026-12-01', fromId: 'cash', toId: 'us', sent: 600000, received: 1000 }, list), '');
  assert.match(KC.moveCheck({ date: '2026-12-01', fromId: 'cash', toId: 'us', sent: 600000, received: 1000 }, list, '2026-12-05'), /starting position is on 2026-12-05/, 'before the start it would count for nothing');
  assert.equal(KC.moveCheck({ date: '2026-12-05', fromId: 'cash', toId: 'us', sent: 600000, received: 1000 }, list, '2026-12-05'), '');
  assert.equal(KC.mainPlaceName({ businessName: 'Brocan' }), 'Brocan'); assert.equal(KC.mainPlaceName({ businessName: 'Brocan', mainLocationName: 'Main store' }), 'Brocan'); assert.equal(KC.mainPlaceName({ businessName: 'Brocan', mainLocationName: 'Akwa shop' }), 'Akwa shop');
});
test('money: one-currency businesses are unchanged — older starting capital and payment methods', () => {
  const raw = { settings: {}, capital: [{ id: 'opening', type: 'opening', date: '2026-01-01', cash: 100000, banks: [{ name: 'UBA', amount: 50000 }], wallets: [{ name: 'MTN MoMo 677', amount: 20000 }] }],
    sales: [{ id: 's', payments: [{ date: '2026-01-02', amount: 5000, method: 'Orange Money' }] }], expenses: [{ id: 'e', date: '2026-01-03', amount: 3000, method: 'Bank transfer' }] };
  const pos = KC.cashPosition(raw, raw.settings);
  assert.deepEqual(pos.accounts, { Cash: 100000, 'MTN MoMo': 20000, 'Orange Money': 5000, Bank: 47000 });
  assert.equal(KC.openingTotals(raw.capital[0], raw).money, 170000);
});

function places() {
  const raw = {
    settings: { currency: 'XAF', fxRate: 620, fxRates: { USD: 620 }, fxHist: { USD: [['0000-01-01', 600], ['2026-12-01', 620]] }, mainLocationName: 'Douala', buyCountry: 'US' },
    locations: [{ id: 'yde', name: 'Yaoundé', type: 'Shop', country: 'CM', manager: 'Awa' }, { id: 'old', name: 'Closed', archived: true }],
    accounts: [{ id: 'yc', name: 'Cash, Yaoundé', kind: 'cash', currency: 'XAF', locationId: 'yde', since: '2026-10-01' }, { id: 'us', name: 'US bank', kind: 'bank', country: 'US', currency: 'USD', since: '2026-10-01' }],
    products: [{ id: 'p', name: 'Phone case', category: 'Other' }], shipments: [],
    lots: [{ id: 'o1', productId: 'p', qty: 10, unitCost: 1000, currency: 'XAF', purchaseDate: '2026-10-01', inWarehouse: true, locationId: 'yde', opening: true },
      { id: 'o2', productId: 'p', qty: 5, unitCost: 10, currency: 'USD', fxRate: 600, purchaseDate: '2026-10-01', inWarehouse: false, opening: true }],
    bills: [{ id: 'b0', supplierId: 's', amount: 100, currency: 'USD', fxRate: 600, date: '2026-10-01', payments: [], opening: true }],
    sales: [{ id: 's0', no: 'OB', date: '2026-09-30', customerId: 'c', lines: [{ name: 'Owed before the start', qty: 1, unitPrice: 50000 }], payments: [], opening: true }],
    expenses: [], moves: [], adjustments: [],
    capital: [{ id: 'opening', type: 'opening', date: '2026-10-01', rates: { USD: 600 }, accounts: [{ id: 'yc', amount: 200000 }, { id: 'us', amount: 1000 }, { id: 'cash', amount: 50000 }], stock: 40000, equipment: 0 },
      { id: 'ln0', type: 'loan', opening: true, date: '2026-10-01', loanId: 'l0', funderId: 'bk', amount: 600000 }],
    funders: [{ id: 'bk', name: 'Bank', kind: 'debt' }],
    loans: [{ id: 'l0', funderId: 'bk', principal: 600000, currency: 'USD', fAmount: 1000, fxRate: 600, ratePct: 0, termMonths: 12, startDate: '2026-10-01', opening: true }],
  };
  return { raw, C: KC.computeAll(raw) };
}
test('money: places — what is where, cash by place, debts and a dollar loan at the start', () => {
  const { raw, C } = places(); const S = raw.settings;
  assert.deepEqual(KC.placesOf(raw, S).map((p) => [p.id, p.name, p.country]), [['main', 'Douala', 'CM'], ['yde', 'Yaoundé', 'CM']]); // archived places left out
  const w = KC.whereIs(raw, S, C, KC.accountBalances(raw, S)); const row = (k) => w.rows.find((r) => r.key === k);
  assert.equal(row('yde').goods, 10000); assert.deepEqual(row('yde').cash, { XAF: 200000 }); assert.deepEqual(row('main').cash, { XAF: 50000 });
  assert.equal(row('abroad:US').goods, 30000); // 5 × 10 $ at 600: bought abroad, not shipped
  assert.deepEqual(row('co:US').bank, { USD: 1000 }); assert.equal(row('co:US').money, 620000);
  assert.deepEqual(w.groups.map((g) => [g.country, g.total]), [['CM', 260000], ['US', 650000]]);
  const AP = KC.accountPicker(raw, S); // cash taken at Yaoundé goes into Yaoundé's own till
  assert.equal(AP.pick('', 'Cash', 'XAF', '2026-12-01', 'yde').id, 'yc'); assert.equal(AP.pick('', 'Cash', 'XAF', '2026-12-01', 'main').id, 'cash');
  assert.equal(KC.accLoc(raw.accounts[0]), 'yde'); assert.equal(KC.accLoc({ id: 'cash', builtin: true, kind: 'cash' }), 'main'); assert.equal(KC.accLoc(raw.accounts[1]), '');
  assert.deepEqual(KC.openingTotals(raw.capital[0], raw, S), { money: 850000, has: 940000, receivables: 50000, payables: 60000, loans: 600000, capital: 0, earlier: 280000 });
  const nw = KC.netWorth(raw, S, C, { today: '2026-12-20', profit: 0 });
  assert.equal(Math.round(nw.start), 280000); assert.equal(Math.round(nw.loans), 620000); // 1,000 $ still owed, now at 620
  assert.equal(Math.round(nw.exchange.loans), -20000); assert.equal(Math.round(nw.exchange.money), 20000); assert.equal(Math.round(nw.exchange.bills), -2000);
  assert.equal(Math.round(nw.net), Math.round(nw.start + nw.exchange.total)); // nothing else happened: only the rates moved it
  assert.equal(KC.saleFacts(raw, C, {}).length, 0); // a debt from before the start is not a sale
});
test('money: wallet emails and tags; the Gambian dalasi', () => {
  assert.equal(KC.readHandle('Ama@Mail.com', 'Zelle'), 'Ama@Mail.com'); assert.equal(KC.readHandle('$ama', 'Cash App'), '$ama'); assert.equal(KC.readHandle('no way', 'Zelle'), null);
  assert.equal(KC.currencyFor('GM'), 'GMD'); assert.ok(KC.walletServices('GM').includes('Wave'));
});

test('closing the day: the count gap is booked, the day and the days before it are locked, the owner reopens', () => {
  const S = { currency: 'XAF' };
  const raw = { settings: S, accounts: [{ id: 'ac_usd', name: 'Dollar box', kind: 'cash', currency: 'USD', locationId: 'main' }], locations: [], sales: [], closings: [],
    expenses: [{ id: 'e1', date: '2026-12-20', amount: 1000, method: 'Cash', category: 'Rent' }],
    capital: [{ id: 'opening', type: 'opening', date: '2026-12-01', accounts: [{ id: 'cash', amount: 50000 }, { id: 'ac_usd', amount: 100 }] }] };
  assert.deepEqual(KC.placeAccounts(raw, S, 'main').map((a) => a.id).sort(), ['ac_usd', 'cash'], 'the till and the dollar box; not the bank, not unused wallets');
  const cl = { id: 'cl_main_2026-12-20', place: 'main', date: '2026-12-20', counts: [{ accId: 'cash', counted: 48500 }] };
  assert.match(KC.closingCheck(cl, null, raw, S, { today: '2026-12-26' }), /Count every account: Dollar box/);
  cl.counts.push({ accId: 'ac_usd', counted: 100, expected: 5 }); // the expected amount is the system's, never the phone's
  assert.equal(KC.closingCheck(cl, null, raw, S, { today: '2026-12-26' }), null);
  assert.deepEqual(cl.counts.map((n) => [n.accId, n.expected, n.diff]), [['cash', 49000, -500], ['ac_usd', 100, 0]]);
  assert.match(KC.closingCheck(Object.assign({}, cl, { date: '2026-12-27', id: 'cl_main_2026-12-27' }), null, raw, S, { today: '2026-12-26' }), /once it has started/);
  raw.closings.push(cl);
  assert.equal(KC.accountBalances(raw, S).rows.find((r) => r.id === 'cash').bal, 48500, 'the shortage leaves the till');
  near(KC.overShort(raw, S, '2026-12-01', '2026-12-31'), -500);
  assert.equal(KC.lockedThrough(raw, 'main'), '2026-12-20');
  // locked: nothing dated on or before it changes; after it, all is free
  assert.match(KC.lockCheck('expenses', { id: 'e2', date: '2026-12-19', amount: 500, method: 'Cash' }, null, raw, S), /2026-12-19 is closed/);
  assert.equal(KC.lockCheck('expenses', { id: 'e2', date: '2026-12-21', amount: 500, method: 'Cash' }, null, raw, S), null);
  assert.match(KC.lockCheck('expenses', null, raw.expenses[0], raw, S), /closed/, 'not deleted either');
  assert.equal(KC.lockCheck('expenses', Object.assign({}, raw.expenses[0], { description: 'Shop rent' }), raw.expenses[0], raw, S), null, 'a note that moves no money is fine');
  const sale = { id: 's1', date: '2026-12-18', locationId: 'main', lines: [{ productId: 'p', qty: 1, unitPrice: 100 }], payments: [] };
  assert.equal(KC.lockCheck('sales', Object.assign({}, sale, { payments: [{ id: 'p1', amount: 100, method: 'Cash', date: '2026-12-26' }] }), sale, raw, S), null, 'a debt paid today on an old sale');
  assert.match(KC.lockCheck('sales', Object.assign({}, sale, { status: 'cancelled' }), sale, raw, S), /closed/, 'what was sold on a closed day stays');
  assert.equal(KC.lockCheck('sales', Object.assign({}, sale, { locationId: 'b1' }), Object.assign({}, sale, { locationId: 'b1' }), raw, S), null);
  // a closing never changes; only the owner reopens, from the most recent day
  assert.match(KC.closingCheck(Object.assign({}, cl), cl, raw, S, {}), /already closed/);
  assert.match(KC.closingCheck(Object.assign({}, cl, { reopened: true }), cl, raw, S, { canReopen: false }), /Only the owner/);
  raw.closings.push({ id: 'cl_main_2026-12-22', place: 'main', date: '2026-12-22', counts: [] });
  assert.match(KC.closingCheck(Object.assign({}, cl, { reopened: true }), cl, raw, S, { canReopen: true }), /Reopen 2026-12-22 first/);
  raw.closings.pop();
  const re = Object.assign({}, cl, { reopened: true, counts: [] });
  assert.equal(KC.closingCheck(re, cl, raw, S, { canReopen: true }), null); assert.equal(re.counts.length, 2, 'what was counted is kept');
  raw.closings[0] = re;
  assert.equal(KC.lockCheck('expenses', { id: 'e2', date: '2026-12-19', amount: 500, method: 'Cash' }, null, raw, S), null, 'reopened: free again');
  assert.equal(KC.accountBalances(raw, S).rows.find((r) => r.id === 'cash').bal, 49000, 'and the gap is taken off');
});

test('where a business buys: several countries, the first is the main one', () => {
  assert.deepEqual(KC.buyCountriesOf({}), [], 'no country assumed');
  assert.equal(KC.countryOfCurrency('CNY'), 'CN'); assert.equal(KC.countryOfCurrency('ZZZ'), '');
  assert.deepEqual(KC.buyCountriesOf({ buyCountry: 'CN' }), ['CN'], 'older businesses: their one country');
  assert.deepEqual(KC.buyCountriesOf({ buyCountry: 'CN', buyCountries: ['CN', 'TR', 'XX', 'TR', 'AE'] }), ['CN', 'TR', 'AE'], 'no unknown or repeated countries');
});
test('online orders hold their items until paid: nobody else can buy them, stock only goes down with the sale', () => {
  const base = { settings: {}, products: [{ id: 'a', name: 'Fan', category: 'Home', priceMax: 10000 }],
    lots: [{ id: 'l1', productId: 'a', qty: 10, unitCost: 5000, inWarehouse: true, locationId: 'main' }], shipments: [], sales: [], adjustments: [], transfers: [],
    orders: [{ id: 'o1', no: 'W1', status: 'new', lines: [{ productId: 'a', qty: 7, unitPrice: 10000 }] }] };
  const C = KC.computeAll(base);
  assert.equal(C.prodX.a.available, 10, 'still on the shelf');
  assert.equal(C.prodX.a.held, 7); assert.equal(C.prodX.a.heldBy[0].no, 'W1');
  assert.equal(KC.shopCatalog(base, C)[0].available, 3, 'the shop shows only what is free');
  assert.equal(KC.freeUnits(C, 'a', KC.orderHolds(base)), 3);
  const sale = (qty, extra) => Object.assign({ id: 's1', customerId: '', locationId: 'main', lines: [{ productId: 'a', qty, unitPrice: 10000, alloc: [{ lotId: 'l1', qty }] }] }, extra);
  assert.deepEqual(KC.validateSale(base, sale(3)), [], 'the free units sell');
  assert.match(KC.validateSale(base, sale(4)).join(), /reserved for online orders/, 'held units do not');
  assert.deepEqual(KC.validateSale(base, sale(7, { orderId: 'o1' })), [], 'the sale made from the order uses its own units');
  // priced with fewer items: the hold follows our quote
  const quoted = Object.assign({}, base, { orders: [Object.assign({}, base.orders[0], { status: 'quoted', quote: { lines: [{ productId: 'a', qty: 2, unitPrice: 9000 }] } })] });
  assert.equal(KC.computeAll(quoted).prodX.a.held, 2);
  // rejected or sold: nothing held
  ['rejected', 'done'].forEach((st) => { const r = Object.assign({}, base, { orders: [Object.assign({}, base.orders[0], { status: st })] }); assert.equal(KC.computeAll(r).prodX.a.held, 0); assert.deepEqual(KC.validateSale(r, sale(10)), []); });
  // the shop refuses an order for more than is free
  assert.match(KC.validateShopOrder({ customer: { name: 'Awa', phone: '677123456' }, items: [{ productId: 'a', qty: 4 }] }, KC.shopCatalog(base, C)).error, /Only 3 left/);
});
test('an item\'s photos: the cover first, no repeats, at most 8; older items keep their one photo', () => {
  assert.deepEqual(KC.imagesOf({ image: 'a' }), ['a']);
  assert.deepEqual(KC.imagesOf({ image: 'b', images: ['a', 'b', 'c', 'a'] }), ['b', 'a', 'c']);
  assert.deepEqual(KC.imagesOf({ images: ['x', '', null] }), ['x']);
  assert.equal(KC.imagesOf({ images: Array.from({ length: 12 }, (_, i) => 'p' + i) }).length, 8);
  assert.deepEqual(KC.imagesOf(null), []);
});

test('branch transfers with open gaps (workbook acceptance steps 1–3): sent leaves at once, only the count enters, gaps settle', () => {
  const raw = { settings: { currency: 'XAF' }, products: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }], shipments: [], sales: [], adjustments: [], locations: [{ id: 'yde', name: 'Yaoundé' }],
    lots: [{ id: 'la', productId: 'A', qty: 100, unitCost: 3000, currency: 'XAF', inWarehouse: true, sourceType: 'Local (Cameroon)', purchaseDate: '2026-12-01' },
      { id: 'lb', productId: 'B', qty: 50, unitCost: 2500, currency: 'XAF', inWarehouse: true, sourceType: 'Local (Cameroon)', purchaseDate: '2026-12-01' }],
    transfers: [] };
  const at = (C, p, loc) => C.prodX[p].byLoc[loc] || 0;
  // 1. Douala sends A 40, B 20: out of Douala at once, in no branch while on the way
  const tr = { id: 't1', gaps: true, status: 'in_transit', from: 'main', to: 'yde', date: '2026-12-24', lines: [{ productId: 'A', qty: 40, alloc: [{ lotId: 'la', qty: 40 }] }, { productId: 'B', qty: 20, alloc: [{ lotId: 'lb', qty: 20 }] }] };
  raw.transfers = [tr]; let C = KC.computeAll(raw);
  assert.equal(at(C, 'A', 'main'), 60); assert.equal(at(C, 'B', 'main'), 30); assert.equal(at(C, 'A', 'yde'), 0); assert.equal(C.prodX.A.moving + C.prodX.B.moving, 60);
  assert.equal(KC.trState(tr), 'way');
  // 2. Yaoundé counts A 40, B 18: A confirmed, B short 2 and open; Yaoundé has 40 and 18; the 2 belong to nobody
  tr.status = 'received'; tr.lines[0].receivedQty = 40; tr.lines[1].receivedQty = 18; C = KC.computeAll(raw);
  assert.equal(KC.trLine(tr.lines[0]).state, 'ok'); assert.deepEqual([KC.trLine(tr.lines[1]).state, KC.trLine(tr.lines[1]).gap], ['short', -2]);
  assert.equal(at(C, 'A', 'yde'), 40); assert.equal(at(C, 'B', 'yde'), 18); assert.equal(C.prodX.B.available, 48); assert.equal(C.prodX.B.gap, 2); assert.equal(KC.trState(tr), 'gap');
  // 3. the 2 are found: corrected received 20 → Corrected, Yaoundé 20, first count kept
  tr.lines[1].recvFix = 20; C = KC.computeAll(raw);
  assert.equal(KC.trLine(tr.lines[1]).state, 'fixed'); assert.equal(tr.lines[1].receivedQty, 18); assert.equal(at(C, 'B', 'yde'), 20); assert.equal(C.prodX.B.gap, 0); assert.equal(KC.trState(tr), 'done');
  // really lost instead: settled with a cause → a loss, out of available, gap closed
  delete tr.lines[1].recvFix; tr.lines[1].cause = 'Lost on the way'; tr.lines[1].settled = { at: 'x' }; C = KC.computeAll(raw);
  assert.equal(KC.trLine(tr.lines[1]).state, 'settled'); assert.equal(C.prodX.B.available, 48); assert.equal(C.prodX.B.gap, 0); assert.ok(C.lotX.lb.lossX > 0);
  // the sender sent fewer: corrected sent 18 (stock taken follows) → Douala keeps 32
  delete tr.lines[1].cause; delete tr.lines[1].settled; tr.lines[1].sentFix = 18; tr.lines[1].alloc = [{ lotId: 'lb', qty: 18 }]; C = KC.computeAll(raw);
  assert.equal(KC.trLine(tr.lines[1]).state, 'fixed'); assert.equal(at(C, 'B', 'main'), 32); assert.equal(C.prodX.B.available, 50);
  // extra counted: 22 received of 20 sent → the 2 extra enter Yaoundé, open as Extra
  delete tr.lines[1].sentFix; tr.lines[1].alloc = [{ lotId: 'lb', qty: 20 }]; tr.lines[1].receivedQty = 22; C = KC.computeAll(raw);
  assert.equal(KC.trLine(tr.lines[1]).state, 'extra'); assert.equal(at(C, 'B', 'yde'), 22); assert.equal(at(C, 'B', 'main'), 30); assert.equal(C.prodX.B.available, 52);
  // the ledger: out 20 at Douala, in 22 at Yaoundé
  const mv = KC.stockMovements(raw, C).filter((m) => m.refId === 't1' && m.productId === 'B');
  assert.deepEqual(mv.map((m) => [m.type, m.qty, m.loc]).sort(), [['transfer_in', 22, 'yde'], ['transfer_out', 20, 'main']]);
});

test('branch account with head office: selling-price or cost basis, accepted expenses and payments; stock per branch with on the way and gaps', () => {
  const raw = { settings: { currency: 'XAF' }, products: [{ id: 'A', name: 'A', priceMax: 5000 }, { id: 'B', name: 'B', priceMax: 4000 }], shipments: [], adjustments: [], locations: [{ id: 'yde', name: 'Yaoundé', hoOpening: 1000 }],
    lots: [{ id: 'la', productId: 'A', qty: 100, unitCost: 3000, currency: 'XAF', inWarehouse: true, sourceType: 'Local (Cameroon)' }, { id: 'lb', productId: 'B', qty: 50, unitCost: 2500, currency: 'XAF', inWarehouse: true, sourceType: 'Local (Cameroon)' }],
    transfers: [{ id: 't', gaps: true, status: 'received', from: 'main', to: 'yde', date: '2026-12-24', lines: [{ productId: 'A', qty: 40, receivedQty: 40, alloc: [{ lotId: 'la', qty: 40 }] }, { productId: 'B', qty: 20, receivedQty: 18, alloc: [{ lotId: 'lb', qty: 20 }] }] },
      { id: 't2', gaps: true, status: 'in_transit', from: 'main', to: 'yde', date: '2026-12-27', lines: [{ productId: 'A', qty: 2, alloc: [{ lotId: 'la', qty: 2 }] }] }],
    sales: [{ id: 's1', date: '2026-12-28', locationId: 'yde', lines: [{ productId: 'A', qty: 4, unitPrice: 5000, alloc: [{ lotId: 'la', qty: 4 }] }], payments: [] },
      { id: 's2', date: '2026-12-28', locationId: 'main', lines: [{ productId: 'B', qty: 1, unitPrice: 4000, alloc: [{ lotId: 'lb', qty: 1 }] }], payments: [] },
      { id: 's3', date: '2026-12-28', locationId: 'yde', status: 'cancelled', lines: [{ productId: 'A', qty: 1, unitPrice: 5000, alloc: [{ lotId: 'la', qty: 1 }] }], payments: [] }],
    expenses: [{ id: 'e1', date: '2026-12-28', locationId: 'yde', amount: 1500, hoDeduct: true }, { id: 'e2', date: '2026-12-28', locationId: 'yde', amount: 700 }],
    moves: [{ id: 'm1', date: '2026-12-28', ho: true, hoLoc: 'yde', sent: 10000, hoAmount: 10000 }] };
  let C = KC.computeAll(raw);
  // selling-price basis: 1,000 before + 20,000 sold − 1,500 accepted − 10,000 paid = 9,500 (the cancelled sale and other branches don't count)
  let a = KC.branchAccount(raw, C, raw.settings, 'yde');
  assert.deepEqual([a.opening, a.sales, a.due, a.deducted, a.paid, a.unconfirmed, a.owed], [1000, 20000, 20000, 1500, 10000, 10000, 9500]);
  assert.equal(KC.branchAccount(raw, C, raw.settings, 'main').owed, 0); // head office owes nothing to itself
  // cost basis: due = cost of the goods sold (4 × 3,000) → 1,000 + 12,000 − 1,500 − 10,000 = 1,500
  a = KC.branchAccount(raw, C, Object.assign({}, raw.settings, { hoBasis: 'cost' }), 'yde'); assert.equal(a.due, 12000); assert.equal(a.owed, 1500);
  // stock today: Douala 58 A + 29 B, Yaoundé 36 A + 18 B; 2 A on the way; 2 B in an open gap
  const bs = KC.branchStock(raw, C);
  assert.deepEqual([bs.locs.main.units, bs.locs.main.sell, bs.locs.main.cost], [87, 58 * 5000 + 29 * 4000, 58 * 3000 + 29 * 2500]);
  assert.deepEqual([bs.locs.yde.units, bs.locs.yde.sell, bs.locs.yde.cost], [54, 36 * 5000 + 18 * 4000, 36 * 3000 + 18 * 2500]);
  assert.deepEqual([bs.way.units, bs.way.sell, bs.gap.units, bs.gap.cost], [2, 10000, 2, 5000]);
  // price flags: under the lowest or over the highest allowed
  const pA = Object.assign({}, raw.products[0], { priceMin: 4500, priceHigh: 5500 }); raw.products[0] = pA; C = KC.computeAll(raw);
  assert.deepEqual([KC.priceFlag(C, pA, 4400, 1), KC.priceFlag(C, pA, 4500, 1), KC.priceFlag(C, pA, 5500, 1), KC.priceFlag(C, pA, 5600, 1)], ['low', '', '', 'high']);
});

test('packs you put together (workbook steps 4–5): one price, each item leaves stock, the reduction is kept', () => {
  const raw = { settings: { currency: 'XAF' }, products: [{ id: 'A', name: 'A', priceMax: 5000, priceMin: 4500, priceHigh: 5500 }, { id: 'B', name: 'B', priceMax: 4000, priceMin: 3600 }], shipments: [], adjustments: [], locations: [{ id: 'yde', name: 'Yaoundé' }],
    lots: [{ id: 'la', productId: 'A', qty: 40, unitCost: 3000, currency: 'XAF', inWarehouse: true, sourceType: 'Local (Cameroon)' }, { id: 'lb', productId: 'B', qty: 20, unitCost: 2500, currency: 'XAF', inWarehouse: true, sourceType: 'Local (Cameroon)' }],
    transfers: [{ id: 't', gaps: true, status: 'received', from: 'main', to: 'yde', date: '2026-12-24', lines: [{ productId: 'A', qty: 40, receivedQty: 40, alloc: [{ lotId: 'la', qty: 40 }] }, { productId: 'B', qty: 20, receivedQty: 20, alloc: [{ lotId: 'lb', qty: 20 }] }] }],
    sales: [] };
  let C = KC.computeAll(raw);
  const pack = { id: 'pk', name: 'Gift box', items: [{ productId: 'A', qty: 1 }, { productId: 'B', qty: 2 }], off: 10 };
  // 13,000 separately · 10% off → 11,700 · lowest 10,530 · highest 12,150
  const pp = KC.packPrices(pack, C, raw.products);
  assert.deepEqual([pp.separate, pp.normal, pp.low, pp.high, pp.saving], [13000, 11700, 10530, 12150, 1300]);
  assert.deepEqual([KC.packFlag(pp, 10500), KC.packFlag(pp, 11700), KC.packFlag(pp, 12200)], ['low', '', 'high']);
  assert.equal(KC.packPrices(Object.assign({}, pack, { price: 12000, off: 0 }), C, raw.products).normal, 12000); // or the pack's own price
  assert.equal(KC.packAvail(pack, (pid) => C.prodX[pid].byLoc.yde), 10); // 20 B ÷ 2
  // the pack price is shared by each item's normal price, exact to the franc
  const sp = KC.packSplit(pack, C, 11700);
  assert.ok(Math.abs(sp.reduce((a, x) => a + x.qty * x.unitPrice, 0) - 11700) < 1e-6);
  assert.equal(sp[0].unitPrice, 4500); assert.equal(sp[1].unitPrice, 3600);
  // step 5: 3 packs + 1 A alone at Yaoundé → 40,100; Yaoundé keeps 36 A and 14 B
  const bundle = { id: 'pk', key: 'b1', name: 'Gift box', n: 3, price: 11700 };
  raw.sales.push({ id: 's', date: '2026-12-28', locationId: 'yde', payments: [], lines: [
    { productId: 'A', qty: 3, unitPrice: sp[0].unitPrice, alloc: [{ lotId: 'la', qty: 3 }], bundle }, { productId: 'B', qty: 6, unitPrice: sp[1].unitPrice, alloc: [{ lotId: 'lb', qty: 6 }], bundle },
    { productId: 'A', qty: 1, unitPrice: 5000, alloc: [{ lotId: 'la', qty: 1 }] }] });
  C = KC.computeAll(raw);
  assert.equal(Math.round(C.saleX.s.net), 40100);
  assert.deepEqual([C.prodX.A.byLoc.yde, C.prodX.B.byLoc.yde], [36, 14]);
  const sep = 3 * 13000 + 5000; assert.equal(sep - Math.round(C.saleX.s.net), 3900); // the reduction given
  // shown as one pack line plus the item alone
  const sh = KC.shownLines(raw.sales[0]);
  assert.equal(sh.length, 2); assert.deepEqual([sh[0].isPack, sh[0].name, sh[0].qty, sh[0].unitPrice, sh[0].items.length], [true, 'Gift box', 3, 11700, 2]);
});

test('each place on its own: a branch has its own till; its money is what went through its own accounts', () => {
  const raw = { settings: { currency: 'XAF' }, products: [{ id: 'A', name: 'A', priceMax: 5000 }], shipments: [], adjustments: [], transfers: [], expenses: [], accounts: [], capital: [], bills: [],
    locations: [{ id: 'yde', name: 'Yaoundé' }],
    lots: [{ id: 'la', productId: 'A', qty: 40, unitCost: 3000, currency: 'XAF', inWarehouse: true, sourceType: 'Local (Cameroon)' }],
    sales: [{ id: 's1', date: '2026-12-29', locationId: 'main', lines: [], payments: [{ id: 'p1', date: '2026-12-29', method: 'Cash', amount: 10000 }] },
      { id: 's2', date: '2026-12-29', locationId: 'yde', lines: [], payments: [{ id: 'p2', date: '2026-12-29', method: 'Cash', amount: 15000 }] }],
    moves: [{ id: 'm', date: '2026-12-29', fromId: 'till_yde', toId: 'cash', sent: 5000, received: 5000 }] };
  const accs = KC.moneyAccounts(raw, raw.settings); const till = accs.find((a) => a.id === 'till_yde');
  assert.ok(till && till.locationId === 'yde' && till.kind === 'cash');
  // the whole business: main cash 10,000 + 5,000 moved in; the Yaoundé till 15,000 − 5,000
  const all = KC.accountBalances(raw, raw.settings); const bal = (r, id) => Math.round(r.rows.find((x) => x.id === id).bal);
  assert.deepEqual([bal(all, 'cash'), bal(all, 'till_yde')], [15000, 10000]);
  // one place on its own: only its own accounts and their lines
  const y = KC.accountBalances(Object.assign({}, raw, { _full: raw, _place: 'yde', sales: [raw.sales[1]] }), raw.settings);
  assert.deepEqual(y.rows.map((r) => r.id), ['till_yde']); assert.equal(Math.round(y.total), 10000);
  const m = KC.moneyLedger(Object.assign({}, raw, { _full: raw, _place: 'main' }), raw.settings);
  assert.ok(m.lines.every((x) => x.accId !== 'till_yde')); assert.ok(m.AP.list.every((a) => a.id !== 'till_yde'));
  // a branch with a cash account of its own gets no extra till
  assert.ok(!KC.moneyAccounts(Object.assign({}, raw, { accounts: [{ id: 'yc', name: 'Yaoundé cash', kind: 'cash', locationId: 'yde' }] }), raw.settings).some((a) => a.id === 'till_yde'));
});

test('a container goes through 4 steps; older in-between steps belong to one of them', () => {
  assert.deepEqual(KC.SHIP_STEPS.map((x) => x[1]), ['Loading', 'On the way', 'Arrived · clearing', 'Received · in stock']);
  assert.deepEqual(['planning', 'loading', 'in_transit', 'at_port', 'cleared', 'received', 'closed'].map(KC.stepOf), [0, 0, 1, 2, 2, 3, 3]);
  assert.equal(KC.shipPhase('received'), 'sell'); assert.equal(KC.shipPhase('cleared'), 'receive');
  // stock follows the container as a whole: not sellable until it is received
  const raw = (st) => ({ settings: {}, products: [{ id: 'p' }], shipments: [{ id: 's', status: st, costs: [] }], lots: [{ id: 'a', productId: 'p', shipmentId: 's', qty: 4, unitCost: 1, currency: 'USD' }, { id: 'b', productId: 'p', shipmentId: 's', qty: 6, unitCost: 1, currency: 'USD' }], sales: [] });
  assert.equal(KC.computeAll(raw('cleared')).prodX.p.available, 0);
  assert.equal(KC.computeAll(raw('received')).prodX.p.available, 10);
});

test('container costs are shared over its items by purchase value', () => {
  const raw = { settings: { fxRates: { USD: 600 } }, products: [{ id: 'cheap' }, { id: 'dear' }], sales: [],
    shipments: [{ id: 's', status: 'at_port', costs: [{ id: 'f', side: 'US', category: 'Ocean freight', amount: 100, currency: 'USD' }, { id: 'c', side: 'CM', category: 'Customs duties – goods', amount: 60000, currency: 'XAF' }] }],
    lots: [{ id: 'a', productId: 'cheap', shipmentId: 's', qty: 10, unitCost: 1, currency: 'USD' }, { id: 'b', productId: 'dear', shipmentId: 's', qty: 10, unitCost: 3, currency: 'USD' }] };
  const C = KC.computeAll(raw); const all = 100 * 600 + 60000;
  assert.equal(Math.round(C.lotX.a.alloc), all / 4); assert.equal(Math.round(C.lotX.b.alloc), all * 3 / 4);
});

test('Product IDs: the next free one, found whatever the case, low-stock level per item', () => {
  assert.equal(KC.nextCode([]), 'P0001');
  assert.equal(KC.nextCode([{ code: 'P0009' }, { code: 'p0012' }, { code: 'X7' }, {}]), 'P0013');
  assert.equal(KC.nextCode([{ code: 'P9999' }]), 'P10000');
  const ps = [{ id: 'a', code: 'P0003', name: 'Soap' }];
  assert.equal(KC.byCode(ps, ' p0003 ').id, 'a'); assert.equal(KC.byCode(ps, 'P0004'), null); assert.equal(KC.byCode(ps, ''), null);
  assert.equal(KC.lowAt({ lowStock: 8 }, { lowStock: 3 }), 8); assert.equal(KC.lowAt({}, { lowStock: 5 }), 5); assert.equal(KC.lowAt({}, {}), 3);
});

test('customer goods: invoice in USD, payments in USD or francs at their own rate; balance, first and final payment', () => {
  const S = { currency: 'XAF', fxRates: { USD: 600 } };
  const g = { invoiceUsd: 500, payments: [{ id: '2', date: '2026-03-10', amount: 60000, currency: '', rate: 600 }, { id: '1', date: '2026-03-01', amount: 200, currency: 'USD', rate: 610 }] };
  let t = KC.cargoTotals(g, S);
  assert.equal(t.paidUsd, 300); assert.equal(t.balance, 200); assert.equal(t.status, 'open'); assert.equal(t.first, '2026-03-01'); assert.equal(t.final, '');
  assert.equal(t.pays[0].home, 200 * 610); assert.equal(t.balanceHome, 200 * 600);
  t = KC.cargoTotals(Object.assign({}, g, { payments: g.payments.concat([{ id: '3', date: '2026-04-02', amount: 200, currency: 'USD' }]) }), S);
  assert.equal(t.status, 'paid'); assert.equal(t.final, '2026-04-02'); assert.equal(t.balance, 0);
  const by = KC.cargoByCustomer([Object.assign({ customerName: 'Ama' }, g), { customerName: 'ama', invoiceUsd: 100, payments: [{ date: '2026-01-01', amount: 100, currency: 'USD' }] }, { customerName: 'Ama', invoiceUsd: 50, cancelled: true }], S);
  assert.equal(by.length, 1); assert.equal(by[0].n, 2); assert.equal(by[0].owed, 200); assert.equal(by[0].paidN, 1); assert.equal(by[0].openN, 1);
  // the money comes in: one line per payment, in francs
  const L = KC.moneyLedger({ settings: S, cargo: [Object.assign({ id: 'g', customerName: 'Ama', no: 'CG-0001' }, g)] }, S).lines.filter((x) => x.key === 'cargo');
  assert.deepEqual(L.map((x) => x.amount).sort((a, b) => a - b), [60000, 122000]);
  assert.equal(KC.cfRow('cargo')[0], 'in');
});

test('Order sources: the owner\'s own list, with WA, WI, RP, ID, TT, FB until changed', () => {
  assert.deepEqual(KC.sourcesOf({}).map((x) => x.code), ['WA', 'WI', 'RP', 'ID', 'TT', 'FB']);
  const S = { orderSources: [{ code: 'WA', name: 'WhatsApp', color: '#16a34a' }, { code: 'SN', name: 'Snapchat', color: '#facc15' }, { code: 'WI', name: 'Walk-in', color: '#2563eb', off: true }] };
  assert.equal(KC.srcName('SN', S), 'Snapchat');
  assert.equal(KC.srcName('WI', S), 'Walk-in');           // hidden: old sales keep its name
  assert.equal(KC.srcName('RP', S), 'Repeat buyer');      // removed from the list: the usual name
  assert.equal(KC.srcName('ZZ', S), 'ZZ');
  assert.deepEqual(KC.activeSources(S).map((x) => x.code), ['WA', 'SN']);
  assert.equal(KC.sourcesCheck(S.orderSources, ['WA', 'WI']), '');
  assert.match(KC.sourcesCheck(S.orderSources, ['WA', 'TT']), /TT is on sales already/);
  assert.match(KC.sourcesCheck([{ code: 'tiktok', name: 'TikTok' }], []), /short code/);
  assert.match(KC.sourcesCheck([{ code: 'TT', name: '' }], []), /name/);
  assert.match(KC.sourcesCheck([{ code: 'TT', name: 'a' }, { code: 'TT', name: 'b' }], []), /twice/);
  assert.match(KC.sourcesCheck([{ code: 'TT', name: 'a', off: true }], []), /at least one/);
});

test('Container IDs C001… and the batch of a line: P0003-C001', () => {
  assert.equal(KC.nextCode([], 'C', 3), 'C001');
  assert.equal(KC.nextCode([{ code: 'C007' }, { code: 'P0040' }, { code: 'c002' }], 'C', 3), 'C008');
  assert.equal(KC.nextCode([{ code: 'C999' }], 'C', 3), 'C1000');
  assert.equal(KC.batchOf({ code: 'P0003' }, { code: 'C001' }), 'P0003-C001');
  assert.equal(KC.batchOf({ code: 'p0003' }, { code: 'c001' }), 'P0003-C001');
  assert.equal(KC.batchOf({ code: 'P0003' }, null), '');
  assert.equal(KC.batchOf({}, { code: 'C001' }), '');
});

test('Stock & categories report: opening, received, sold, turnover, best items, category signals', () => {
  const raw = base(); raw.settings.lowStock = 3;
  raw.products.forEach((p, i) => (p.code = 'P000' + (i + 1)));
  // a second container of oats received in the period (December)
  raw.shipments.push({ id: 'c2', status: 'received', fxRate: 600, receivedAt: '2026-12-05', costs: [] });
  raw.lots.push({ id: 'l_oats3', productId: 'oats', qty: 10, unitCost: 10, currency: 'USD', shipmentId: 'c2', purchaseDate: '2026-11-20' });
  let C = KC.computeAll(raw);
  const sell = (id, date, pid, q, price) => { raw.sales.push({ id, date, lines: [{ productId: pid, qty: q, unitPrice: price, alloc: KC.allocate(C, raw.lots, pid, q), returns: [] }], payments: [{ id: id + 'p', amount: q * price }] }); C = KC.computeAll(raw); };
  sell('s1', '2026-11-10', 'oats', 5, 15000);   // before the period: lowers the opening
  sell('s2', '2026-12-10', 'oats', 22, 17000);  // in the period
  sell('s3', '2026-12-12', 'tv', 1, 700000);
  const facts = KC.saleFacts(raw, C, { from: '2026-12-01', to: '2026-12-31' });
  const R = KC.stockReport(raw, C, { from: '2026-12-01', to: '2026-12-31', facts, highQty: 20, highMargin: 30 });
  const oats = R.rows.find((r) => r.productId === 'oats'); const tv = R.rows.find((r) => r.productId === 'tv');
  assert.equal(oats.code, 'P0001');
  assert.equal(oats.opening, 15); assert.equal(oats.received, 10); assert.equal(oats.sold, 22); assert.equal(oats.closing, 3);
  assert.equal(oats.closing, C.prodX.oats.available);
  near(oats.turnover, 22 / 25 * 100); assert.equal(oats.status, 'low');
  near(oats.revenue, 22 * 17000);
  assert.ok(oats.margin >= 30); assert.equal(oats.perf, 'best'); // sold ≥ 20 and margin ≥ 30%
  assert.equal(tv.opening, 2); assert.equal(tv.sold, 1); assert.equal(tv.closing, 1); assert.equal(tv.perf, 'margin');
  const car = R.rows.find((r) => r.productId === 'car'); assert.equal(car.perf, 'none'); // in stock, not selling
  const food = R.cats.find((c) => c.category === 'Food & Snacks');
  assert.equal(food.sold, 22); near(food.turnover, 88);
  assert.equal(R.signals.turnover.category, 'Food & Snacks');
  assert.equal(R.totals.sold, 23); assert.equal(R.totals.best, 1);
  // the period before: nothing received or sold in it counts
  const nov = KC.stockReport(raw, C, { from: '2026-11-01', to: '2026-11-30', facts: KC.saleFacts(raw, C, { from: '2026-11-01', to: '2026-11-30' }) });
  const o2 = nov.rows.find((r) => r.productId === 'oats'); assert.equal(o2.opening, 20); assert.equal(o2.sold, 5); assert.equal(o2.received, 0); assert.equal(o2.closing, 15);
});

/* ---------- branch flows (Brocan): requests, shared containers, closed days, planned prices, advances ---------- */
const flows = () => { const raw = base(); raw.locations = [{ id: 'yde', name: 'Yaounde' }]; raw.transfers = []; raw.closings = []; raw.deposits = []; raw.customers = []; return raw; };

test('a request moves nothing; what was asked, sent and received stay side by side', () => {
  const raw = flows(); const t = { id: 't1', from: 'main', to: 'yde', status: 'requested', gaps: true, date: '2026-11-01', lines: [{ productId: 'oats', reqQty: 10, qty: 0, alloc: [] }] };
  raw.transfers.push(t); let C = KC.computeAll(raw);
  assert.equal(KC.trState(t), 'asked'); assert.equal(C.prodX.oats.byLoc.main, 20); assert.ok(!C.prodX.oats.byLoc.yde);
  assert.equal(KC.stockMovements(raw, C).filter((m) => m.refId === 't1' || String(m.id).includes('t1')).length, 0);
  Object.assign(t, { status: 'in_transit', date: '2026-11-02', lines: [{ productId: 'oats', reqQty: 10, qty: 6, alloc: [{ lotId: 'l_oats2', qty: 6 }] }] });
  C = KC.computeAll(raw); assert.equal(KC.trState(t), 'way'); assert.equal(C.prodX.oats.byLoc.main, 14);
  assert.deepEqual([t.lines[0].reqQty, t.lines[0].qty], [10, 6]);
});

test('suggested request: sales per day, minus what is here, coming or already asked, never more than the sender has', () => {
  const raw = flows(); raw.shipments[0].receivedAt = '2026-10-01'; raw.lots[0].split = { yde: 2 };
  let C = KC.computeAll(raw); assert.equal(C.prodX.oats.byLoc.yde, 2);
  raw.sales.push({ id: 's1', date: '2026-11-01', locationId: 'yde', lines: [{ productId: 'oats', qty: 1, unitPrice: 1, alloc: [{ lotId: 'l_oats1', qty: 1 }], returns: [] }], payments: [] });
  raw.sales.push({ id: 's2', date: '2026-11-30', locationId: 'yde', lines: [{ productId: 'oats', qty: 1, unitPrice: 1, alloc: [{ lotId: 'l_oats1', qty: 1 }], returns: [] }], payments: [] });
  raw.sales.push({ id: 's3', date: '2026-11-30', locationId: 'main', lines: [{ productId: 'tv', qty: 1, unitPrice: 1, alloc: [{ lotId: 'l_tv', qty: 1 }], returns: [] }], payments: [] });
  C = KC.computeAll(raw); let r = KC.requestSuggest(raw, C, 'yde', 'main', '2026-11-30', 90);
  assert.equal(r.length, 1); assert.equal(r[0].productId, 'oats'); assert.equal(r[0].here, 0); assert.equal(r[0].suggest, 6); // 2 in 30 days → 6 for 90
  raw.transfers.push({ id: 't1', from: 'main', to: 'yde', status: 'requested', lines: [{ productId: 'oats', reqQty: 4, qty: 0, alloc: [] }] });
  r = KC.requestSuggest(raw, KC.computeAll(raw), 'yde', 'main', '2026-11-30', 90); assert.equal(r[0].suggest, 2);
  r = KC.requestSuggest(raw, KC.computeAll(raw), 'yde', 'main', '2026-11-30', 3000); assert.equal(r[0].suggest, 18, 'only what the sender has');
});

test('a container shared between branches: units, stock history and cost add up', () => {
  const raw = flows(); raw.lots[0].split = { yde: 4 }; const before = KC.computeAll(base()); const C = KC.computeAll(raw);
  assert.equal(C.prodX.oats.byLoc.main, 16); assert.equal(C.prodX.oats.byLoc.yde, 4); assert.equal(C.prodX.oats.available, 20);
  near(C.lotX.l_oats1.landedUnit, before.lotX.l_oats1.landedUnit);
  const mv = KC.stockMovements(raw, C).filter((m) => m.type === 'purchase' && m.productId === 'oats'); const at = (p) => mv.filter((m) => m.loc === p).reduce((a, m) => a + m.qty, 0);
  assert.equal(at('main'), 16); assert.equal(at('yde'), 4);
  assert.deepEqual(KC.lotPlaces({ split: { yde: 9 } }, 5, 'main'), { yde: 5 }, 'never more than what arrived');
});

test('a closed day locks its stock, at that branch only; settling a gap later stays possible', () => {
  const raw = flows(); raw.closings.push({ id: 'cl_main_2026-11-10', place: 'main', date: '2026-11-10', counts: [] }); const S = raw.settings;
  const tr = (o) => Object.assign({ id: 't1', from: 'main', to: 'yde', status: 'in_transit', date: '2026-11-10', lines: [{ productId: 'oats', qty: 2, alloc: [{ lotId: 'l_oats1', qty: 2 }] }], gaps: true }, o);
  assert.ok(KC.lockCheck('transfers', tr(), null, raw, S)); assert.equal(KC.lockCheck('transfers', tr({ date: '2026-11-11' }), null, raw, S), null);
  assert.equal(KC.lockCheck('transfers', tr({ from: 'yde', to: 'main' }), null, raw, S), null, 'the other branch is still open');
  assert.equal(KC.lockCheck('transfers', tr({ status: 'received', receivedDate: '2026-11-10', lines: [{ productId: 'oats', qty: 2, receivedQty: 2, alloc: [] }] }), tr(), raw, S), null, 'received at an open branch');
  assert.ok(KC.lockCheck('transfers', tr({ status: 'cancelled' }), tr(), raw, S), 'it left on a closed day');
  const adj = { id: 'a1', lotId: 'l_oats1', qty: -1, date: '2026-11-09' };
  assert.ok(KC.lockCheck('adjustments', adj, null, raw, S)); assert.ok(KC.lockCheck('adjustments', null, adj, raw, S)); assert.equal(KC.lockCheck('adjustments', Object.assign({}, adj, { date: '2026-11-11' }), null, raw, S), null);
  const l = raw.lots[0]; assert.ok(KC.lockCheck('lots', Object.assign({}, l, { qty: 12 }), l, raw, S)); assert.equal(KC.lockCheck('lots', Object.assign({}, l, { notes: 'x' }), l, raw, S), null, 'a note changes no stock');
});

test('prices that start on a date, for one branch or all', () => {
  const p = { id: 'oats', name: 'Oats', priceMax: 100, priceMin: 80, pricePlan: [{ id: 'a', from: '2026-11-10', loc: '', max: 120, min: 90 }, { id: 'b', from: '2026-11-15', loc: 'yde', max: 150, min: 110 }] };
  assert.equal(KC.pricedAt(p, 'main', '2026-11-09').priceMax, 100); assert.equal(KC.pricedAt(p, 'main', '2026-11-20').priceMax, 120);
  assert.equal(KC.pricedAt(p, 'yde', '2026-11-14').priceMax, 120); assert.equal(KC.pricedAt(p, 'yde', '2026-11-15').priceMax, 150);
  const raw = flows(); raw.products[0] = p; const px = (loc, d) => KC.computeAll(Object.assign({}, raw, { _priceLoc: loc, _priceDate: d })).prodX.oats;
  assert.equal(px('yde', '2026-11-20').priceMax, 150); assert.equal(px('main', '2026-11-20').priceMax, 120); assert.equal(px('main', '2026-11-01').priceMin, 80);
  assert.equal(KC.settlePricePlan(Object.assign({}, p, { priceMax: 130 }), p, '2026-11-12').pricePlan.length, 1, 'a change made now ends what had started');
  assert.ok(KC.pricePlanCheck([{ from: '2026-11-10', max: 100, min: 120 }])); assert.equal(KC.pricePlanCheck(p.pricePlan), '');
});

test('advances: received once, used on a sale without new money, owed until then', () => {
  const raw = flows(); raw.deposits.push({ id: 'd1', no: 'AV-0001', customerId: 'c', customerName: 'Awa', date: '2026-11-01', amount: 50000, method: 'Cash', locationId: 'main', byId: 'u', refunds: [{ id: 'r', date: '2026-11-05', amount: 5000, method: 'Cash', byId: 'u' }] });
  raw.sales.push({ id: 's1', customerId: 'c', date: '2026-11-03', locationId: 'main', lines: [{ productId: 'oats', qty: 2, unitPrice: 15000, alloc: [], returns: [] }], payments: [{ id: 'p', method: 'Advance', amount: 30000, date: '2026-11-03', byId: 'u' }] });
  const a = KC.advances(raw, { customerId: 'c', loc: 'main' }); assert.deepEqual([a.received, a.used, a.refunded, a.held], [50000, 30000, 5000, 15000]);
  assert.deepEqual([KC.advances(raw, { from: '2026-11-04' }).before, KC.advances(raw, { from: '2026-11-04' }).held], [20000, 15000]);
  assert.equal(KC.advances(raw, { loc: 'yde' }).held, 0);
  assert.equal(KC.validatePayment({ method: 'Advance', amount: 5 }), ''); assert.ok(KC.validatePayment({ method: 'Advance', amount: 5 }, {}, 'purchase'));
  const S = Object.assign({}, KC.DEFAULT_SETTINGS, raw.settings); const L = KC.moneyLedger(raw, S); const net = L.lines.reduce((t, e) => t + e.dir * e.amount, 0); assert.equal(net, 45000, 'cash in 50,000, given back 5,000, nothing for the sale');
  assert.equal(KC.owedAt(raw, '2026-11-03', 'main'), 0); assert.equal(KC.collectedBy(raw, 'u', '2026-11-01').total, 50000); assert.equal(KC.collectedBy(raw, 'u', '2026-11-03').total, 0);
});

/* ---------- containers: shipping line, ETD and ETA ---------- */
test('shipping lines have one spelling and a tracking page', () => {
  ['maersk', ' MAERSK  LINE ', 'Maersk'].forEach((v) => assert.equal(KC.lineName(v), 'Maersk')); assert.equal(KC.lineName('cma-cgm'), 'CMA CGM');
  assert.equal(KC.lineName('sallaum', ['Sallaum']), 'Sallaum'); assert.equal(KC.lineName(''), '');
  assert.match(KC.lineTrack('maersk', 'MSKU 123'), /MSKU123$/); assert.equal(KC.lineTrack('Sallaum', 'X'), '');
});
test('ETD and ETA: history, lateness against the first promise, what is overdue, line averages', () => {
  let s = KC.logShipDates({ id: 'a', status: 'planning', carrier: 'MSC', etd: '2026-10-01', eta: '2026-11-01' }, null, 'A', '2026-09-20T10:00:00Z');
  assert.equal(s.dateLog.length, 2); assert.equal(KC.firstPlan(s, 'eta'), '2026-11-01');
  s = KC.logShipDates(Object.assign({}, s, { eta: '2026-11-02' }), s, 'A', '2026-09-20T11:00:00Z'); assert.equal(KC.firstPlan(s, 'eta'), '2026-11-02', 'a correction the same day is not a delay');
  s = KC.logShipDates(Object.assign({}, s, { eta: '2026-11-08' }), s, 'B', '2026-10-10T10:00:00Z'); assert.equal(KC.firstPlan(s, 'eta'), '2026-11-02'); assert.equal(s.dateLog.filter((e) => e.from).length, 1);
  assert.equal(KC.shipDates(s, '2026-10-03').sailOver, 2);
  Object.assign(s, { status: 'in_transit', departedAt: '2026-10-07' }); let d = KC.shipDates(s, '2026-11-05'); assert.deepEqual([d.sailLate, d.sailOver, d.left, d.moved], [6, 0, 3, 6]);
  assert.equal(KC.shipDates(s, '2026-11-10').arriveOver, 2);
  Object.assign(s, { status: 'at_port', arrivedAt: '2026-11-12' }); d = KC.shipDates(s, '2026-11-20'); assert.deepEqual([d.arriveLate, d.arriveOver, d.left, d.transit], [10, 0, null, 36]);
  const old = KC.logShipDates({ status: 'in_transit', eta: '2026-12-10' }, { status: 'in_transit', eta: '2026-12-01' }, 'A', '2026-11-20T00:00:00Z'); assert.equal(KC.firstPlan(old, 'eta'), '2026-12-01', 'a container from before the history');
  const L = KC.lineStats([s, { status: 'in_transit', carrier: 'msc' }], '2026-11-20'); assert.deepEqual([L[0].line, L[0].n, L[0].sail, L[0].arrive, L[0].transit], ['MSC', 2, 6, 10, 36]);
});
test('container dates that cannot be right are refused, old ones left alone', () => {
  const t = '2026-11-20'; assert.match(KC.shipDatesCheck({ etd: '2026-12-02', eta: '2026-12-01' }, {}, t), /ETA cannot be before/); assert.match(KC.shipDatesCheck({ departedAt: '2026-12-02' }, {}, t), /use the ETD/); assert.match(KC.shipDatesCheck({ departedAt: '2026-11-10', arrivedAt: '2026-11-02' }, {}, t), /before it sailed/);
  const bad = { departedAt: '2026-11-10', arrivedAt: '2026-11-02' }; assert.equal(KC.shipDatesCheck(bad, bad, t), ''); assert.equal(KC.shipDatesCheck({}, {}, t), '');
});
