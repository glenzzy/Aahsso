/* Aahsso — shared business logic (runs in the browser AND on the Node server).
 * Landed-cost allocation, FIFO stock, pricing, sale & report metrics.
 * Pure functions only: no DOM, no network. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const num = (v) => { if (typeof v === 'number') return isFinite(v) ? v : 0; const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
  const roundTo = (v, step) => { step = num(step); return step > 0 ? Math.ceil(v / step) * step : Math.round(v); };

  const CATEGORIES = {
    'Food & Snacks': ['Cereal & Oats', 'Snacks & Chips', 'Nuts & Dried Fruit', 'Canned Food', 'Rice & Pasta', 'Baking', 'Sauces & Spices', 'Candy & Chocolate'],
    'Beverages': ['Water', 'Juice', 'Soda', 'Coffee & Tea', 'Energy Drinks', 'Milk & Dairy', 'Wine & Spirits'],
    'Household': ['Cleaning', 'Paper Products', 'Kitchenware', 'Laundry', 'Storage'],
    'Personal Care': ['Hair Care', 'Skin Care', 'Oral Care', 'Baby Care', 'Vitamins & Supplements', 'Fragrance'],
    'Electronics': ['TV', 'Speakers & Audio', 'Laptops & Computers', 'Phones & Tablets', 'Appliances', 'Gaming', 'Accessories'],
    'Clothing & Shoes': ['Men', 'Women', 'Children', 'Shoes', 'Bags'],
    'Furniture': ['Living Room', 'Bedroom', 'Office', 'Outdoor'],
    'Tools & Hardware': ['Power Tools', 'Hand Tools', 'Auto Parts'],
    'Vehicles': ['Car', 'Motorbike', 'Parts'],
    'Other': ['General'],
  };

  /* Cameroon MoMo withdrawal fee grids (editable in Settings; override with MOMO_FEE_TABLES env on the server).
   * type fixed = flat fee; type pct = pct% of amount + optional taxPct% + taxFixed.
   * Source defaults: MTN Cameroon public withdrawal tariffs (USSD / MoMo App). */
  const DEFAULT_MOMO_FEE_TABLES = {
    'MTN MoMo': [
      { min: 100, max: 4166, type: 'fixed', fee: 54 },
      { min: 4167, max: 333332, type: 'pct', pct: 1, taxPct: 0.2, taxFixed: 4 },
      { min: 333333, max: 500000, type: 'fixed', fee: 4004 },
    ],
    'Orange Money': [
      { min: 100, max: 4166, type: 'fixed', fee: 54 },
      { min: 4167, max: 333332, type: 'pct', pct: 1, taxPct: 0.2, taxFixed: 4 },
      { min: 333333, max: 500000, type: 'fixed', fee: 4004 },
    ],
  };

  const DEFAULT_SETTINGS = {
    approvals: { discountPct: null, refundAbove: null, cancel: false }, // when even staff allowed to do it need a manager's PIN (Settings → Approvals)
    businessName: 'My Business', tagline: '', phone: '', whatsapp: '', address: 'Douala, Cameroon', logo: '',
    fxRate: 600, currency: 'XAF', currencySymbol: 'FCFA', fxRates: { USD: 600, EUR: 655.957 }, units: null, defaultMarkup: 100, minMarkup: 50, roundTo: 50, lowStock: 3, expiryWarnDays: 60,
    staffSeeCosts: false, wholesaleMarkup: 60, bulkQty: 0, creditDays: 14,
    reminderTemplate: 'Hello {name}, this is a friendly reminder from {business}. Your balance is {balance} (due {due}). You can pay by Cash or Mobile Money: {momo}. Thank you!',
    tipsOn: true, socials: {}, reminderEvery: 7, receiptFooter: 'Thank you for your business! Goods sold in good condition.',
    momoAccounts: [], // [{label, method, number, use}] — use: '' everywhere, or 'pos' / 'resto' / 'sales' / 'shop'
    momoFeeTables: DEFAULT_MOMO_FEE_TABLES, // suggested withdrawal charges for MTN / Orange
    categories: CATEGORIES,
    vendors: ['Costco', 'Walmart', "Sam's Club", 'B-Stock', 'Target', 'Amazon', 'BJ\'s'],
  };

  /* Who we buy from. 'Private seller' is the old name for 'Individual' (kept so old purchases still read). */
  const SOURCE_TYPES = ['Store', 'Black market', 'Individual', 'Online', 'Auction', 'Local (Cameroon)'];
  /** Share a purchase's tax over its lines by line value (qty × price). Returns tax per line, in the purchase
   *  currency, rounded to cents; the last line takes the rounding remainder so the shares add up exactly. */
  /** Symbol shown after local amounts. Old accounts saved the bare 'F' for CFA francs: show FCFA instead. */
  function currencySymbolOf(S) {
    S = S || {}; const code = S.currency || 'XAF'; const sym = String(S.currencySymbol || '').trim();
    if (!sym || sym === 'F') return code === 'XAF' ? 'FCFA' : code === 'XOF' ? 'CFA' : (sym || code);
    return sym;
  }
  /** Selling prices of one item: fixed prices win, otherwise landed cost + markup (rounded up to S.roundTo). */
  function sellingPrices(p, avgCost, S) {
    S = S || {}; const has = (v) => v !== undefined && v !== null && v !== '';
    const markup = has(p.markup) ? num(p.markup) : num(S.defaultMarkup);
    const mn = has(p.minMarkup) ? num(p.minMarkup) : num(S.minMarkup);
    const wm = has(p.wholesaleMarkup) ? num(p.wholesaleMarkup) : num(S.wholesaleMarkup);
    const max = num(p.priceMax) > 0 ? num(p.priceMax) : roundTo(avgCost * (1 + markup / 100), S.roundTo);
    const min = num(p.priceMin) > 0 ? num(p.priceMin) : Math.min(max, roundTo(avgCost * (1 + mn / 100), S.roundTo));
    const ws = num(p.priceWholesale) > 0 ? num(p.priceWholesale) : Math.min(max, roundTo(avgCost * (1 + wm / 100), S.roundTo));
    return { max, min, ws, markup };
  }
  /* ---------- promotions: % off, amount off or a promo price, on all items, a category or chosen items ---------- */
  const PROMO_TYPES = [['pct', '% off'], ['amount', 'Amount off'], ['price', 'Promo price']];
  const localDay = (d) => { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function promoStatus(pr, day) {
    day = day || localDay(); if (!pr) return 'ended';
    if (pr.status === 'ended') return 'ended';
    if (pr.start && pr.start > day) return 'scheduled';
    if (pr.end && pr.end < day) return 'ended';
    return 'running';
  }
  const promoActive = (pr, day) => promoStatus(pr, day) === 'running';
  const promoCovers = (pr, p) => !!pr && !!p && (pr.scope === 'all' ? true : pr.scope === 'category' ? (p.category || '') === (pr.category || '') : (pr.productIds || []).includes(p.id));
  /** Promo price for a normal price; never above it; rounded to the nearest S.roundTo. */
  function promoPriceOf(pr, base, S) {
    const v = num(pr && pr.value); base = num(base);
    let x = pr.type === 'pct' ? base * (1 - v / 100) : pr.type === 'amount' ? base - v : v;
    const step = num(S && S.roundTo); x = step > 0 ? Math.round(x / step) * step : Math.round(x);
    return Math.max(0, Math.min(base, x));
  }
  /* Where in the flow an expense belongs: Buy, the Ship steps, the Receive steps, Sell — or day-to-day running costs. */
  const EXPENSE_STAGES = [
    ['general', 'Day-to-day', 'Day-to-day'], ['buy', 'Buy', 'Buy'],
    ['planning', 'Loading', 'Ship'], ['loading', 'Loading', 'Ship', 'old'], ['in_transit', 'On the way', 'Ship'],
    ['at_port', 'Arrived · clearing', 'Receive'], ['cleared', 'Arrived · clearing', 'Receive', 'old'], ['received', 'Received · in stock', 'Receive'],
    ['closed', 'Ready to sell', 'Sell'],
  ];
  const EXPENSE_PHASES = ['Buy', 'Ship', 'Receive', 'Sell', 'Day-to-day'];
  /** [key, step label, phase] of an expense (older expenses have no step: day-to-day). */
  const expenseStage = (e) => EXPENSE_STAGES.find((x) => x[0] === (e && e.stage)) || EXPENSE_STAGES[0];
  function allocTax(lines, taxTotal) {
    const t = Math.round(num(taxTotal) * 100) / 100; const vals = (lines || []).map((l) => Math.max(0, num(l.unitCost) * num(l.qty)));
    const sub = vals.reduce((a, v) => a + v, 0); if (!lines || !lines.length || !(t > 0)) return (lines || []).map(() => 0);
    const out = vals.map((v) => Math.round((sub > 0 ? t * v / sub : t / lines.length) * 100) / 100);
    const diff = Math.round((t - out.reduce((a, v) => a + v, 0)) * 100) / 100;
    if (diff) { let k = vals.lastIndexOf(Math.max(...vals)); if (k < 0) k = out.length - 1; out[k] = Math.round((out[k] + diff) * 100) / 100; }
    return out;
  }
  const CONDITIONS = ['New', 'Open box', 'Used', 'Refurbished', 'Damaged / Parts'];
  /** Does the item work? Recorded per line on sales and purchases. */
  const WORKING = ['Working', 'Not working', 'Not tested'];
  /* Payment modes. Local sales in Cameroon: Cash, MTN MoMo, Orange Money only.
   * Purchases (often US stores / USD) may also use bank transfers. PAY_METHODS = every known mode. */
  const SALE_PAY_METHODS = ['Cash', 'MTN MoMo', 'Orange Money'];
  /** a sale paid with money the customer left before (an advance held): no new money comes in */
  const ADVANCE = 'Advance';
  const PURCHASE_PAY_METHODS = ['Cash', 'MTN MoMo', 'Orange Money', 'Bank transfer', 'Credit card', 'Zelle / US bank', 'Other'];
  const PAY_METHODS = PURCHASE_PAY_METHODS;
  const isMobileMoney = (method) => method === 'MTN MoMo' || method === 'Orange Money';
  /** the network from a Cameroon mobile number: MTN or Orange (same prefixes as the server's Fapshi module); null when unknown */
  function momoNetwork(phone) {
    let d = String(phone || '').replace(/\D/g, ''); if (d.length === 12 && d.startsWith('237')) d = d.slice(3); else if (d.length === 14 && d.startsWith('00237')) d = d.slice(5);
    if (!/^6\d{8}$/.test(d)) return null;
    const p2 = +d.slice(0, 2), p3 = +d.slice(0, 3);
    if (p2 === 67 || (p3 >= 650 && p3 <= 654) || (p3 >= 680 && p3 <= 683)) return 'MTN MoMo';
    if (p2 === 69 || (p3 >= 655 && p3 <= 659) || (p3 >= 686 && p3 <= 689)) return 'Orange Money';
    return null;
  }
  /** where a receiving number is used: everywhere, or one part of the app */
  const MOMO_USES = [['', 'Everywhere'], ['pos', 'POS'], ['resto', 'Tables & bar'], ['sales', 'Sales & orders'], ['shop', 'Online shop']];
  /** the receiving numbers for one part of the app (numbers set for it first, then the "everywhere" ones), optionally for one network */
  function momoAccountsFor(S, where, method) {
    const all = ((S && S.momoAccounts) || []).filter((a) => a && a.number && (!method || !a.method || a.method === method));
    const mine = all.filter((a) => where && a.use === where), any = all.filter((a) => !a.use);
    return mine.length ? mine : any.length ? any : all;
  }
  /** New transaction id, e.g. TX261110-K3F9QZ (sales) or PU261110-… (purchases). */
  function newTxnId(prefix, date) {
    const d = String(date || new Date().toISOString().slice(0, 10)).replace(/-/g, '').slice(2, 8);
    let r = ''; for (let i = 0; i < 6; i++) r += '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 34)];
    return (prefix || 'TX') + d + '-' + r;
  }
  const feeTablesOf = (S) => { const t = S && S.momoFeeTables; return (t && typeof t === 'object' && !Array.isArray(t) && Object.keys(t).length > 0) ? t : DEFAULT_MOMO_FEE_TABLES; };
  /** Suggested operator charge for a MoMo/OM payment of `amount` (sale portion). Cash/bank → 0. */
  function calcMomoFee(method, amount, S) {
    if (!isMobileMoney(method)) return 0;
    const a = Math.abs(num(amount)); if (a <= 0) return 0;
    const tiers = feeTablesOf(S)[method] || [];
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i]; const lo = num(t.min), hi = t.max == null || t.max === '' ? Infinity : num(t.max);
      if (a < lo || a > hi) continue;
      if (t.type === 'pct' || (t.pct != null && t.pct !== '')) {
        let fee = a * num(t.pct) / 100;
        if (t.taxPct != null && t.taxPct !== '') fee += a * num(t.taxPct) / 100;
        if (t.taxFixed != null && t.taxFixed !== '') fee += num(t.taxFixed);
        return Math.round(fee);
      }
      return Math.round(num(t.fee));
    }
    return 0;
  }
  /** Validate a payment. kind 'sale' (default): Cash / MoMo / OM only, receiving number required for MoMo/OM.
   *  kind 'purchase': any purchase mode, number optional. Refunds (amount < 0) may use any known mode
   *  so older records can still be refunded the way they were paid. Returns '' if ok, else an error message. */
  function validatePayment(p, S, kind) {
    if (!p) return 'Missing payment';
    const method = p.method || 'Cash';
    const amount = num(p.amount), fee = num(p.fee);
    if (method === ADVANCE && kind !== 'purchase') return amount ? '' : 'Enter an amount'; // money the customer left before: checked against what is held
    const allowed = amount < 0 ? PAY_METHODS : kind === 'purchase' ? PURCHASE_PAY_METHODS : SALE_PAY_METHODS;
    if (allowed.indexOf(method) < 0) return 'Payment mode must be ' + allowed.join(', ');
    if (!isFinite(amount)) return 'Invalid amount';
    if (fee < 0) return 'Charges cannot be negative';
    if (amount === 0 && fee === 0) return 'Enter an amount';
    if (isMobileMoney(method) && amount > 0) {
      // sales: the customer's number or the transaction ID (either one traces the transfer); purchases: the transaction ID
      if (kind === 'purchase' ? !String(p.ref || '').trim() : !String(p.ref || '').trim() && !String(p.phone || '').trim()) return kind === 'purchase' ? 'Transaction ID is required for ' + method : 'Enter the customer’s mobile money number';
    }
    return '';
  }
  /** Every sale has a transaction id (assigned when the sale is created, never changed).
   *  Older sales without one fall back to their receipt number. */
  function saleTxnId(s) {
    if (!s) return '';
    if (s.txnId) return String(s.txnId);
    return s.no ? 'TX-' + s.no : '';
  }
  /** Same for purchases / supplier bills. */
  function billTxnId(b) {
    if (!b) return '';
    if (b.txnId) return String(b.txnId);
    return b.id ? 'PU-' + String(b.id).replace(/^b_/, '').toUpperCase() : '';
  }
  function paymentFees(s) { return ((s && s.payments) || []).reduce((a, p) => a + Math.max(0, num(p.fee)), 0); }
  /* A shipment (container) goes through 4 steps, as a whole: Loading → On the way → Arrived · clearing (customs and
   * clearing are paid for the container) → Received · in stock (counted; its items are sellable). Older shipments may
   * still carry the in-between keys (loading, cleared, closed): each belongs to one of the 4 steps. */
  const SHIP_STEPS = [['planning', 'Loading'], ['in_transit', 'On the way'], ['at_port', 'Arrived · clearing'], ['received', 'Received · in stock']];
  const SHIP_STATUSES = [
    ['planning', 'Loading'], ['loading', 'Loading'], ['in_transit', 'On the way'], ['at_port', 'Arrived · clearing'],
    ['cleared', 'Arrived · clearing'], ['received', 'Received · in stock'], ['closed', 'Received · in stock'],
  ];
  /** 0–3: which of the 4 steps a shipment is at */
  const stepOf = (st) => ({ planning: 0, loading: 0, in_transit: 1, at_port: 2, cleared: 2, received: 3, closed: 3 })[st] ?? 0;
  const shipPhase = (st) => (['at_port', 'cleared'].includes(st) ? 'receive' : ['received', 'closed'].includes(st) ? 'sell' : 'ship');
  /* ---------- shipping line, ETD (planned sailing) and ETA (planned arrival) of a container ----------
   * etd / eta are the plan, departedAt / arrivedAt what really happened. A planned date that moves is kept in
   * s.dateLog = [{ k: 'etd'|'eta', from, to, at, by }] (from '' = first time it was set; changes of one day count as one). */
  const SHIP_LINES = [['MSC', 'https://www.msc.com/en/track-a-shipment', 'mediterranean shipping company|mediterranean shipping'], ['Maersk', 'https://www.maersk.com/tracking/{no}', 'maersk line|sealand'],
    ['CMA CGM', 'https://www.cma-cgm.com/ebusiness/tracking', 'cma|cmacgm|cma-cgm'], ['Hapag-Lloyd', 'https://www.hapag-lloyd.com/en/online-business/track/track-by-container-solution.html', 'hapag lloyd|hapag|hapaglloyd'],
    ['COSCO', 'https://elines.coscoshipping.com/ebusiness/cargotracking', 'cosco shipping'], ['ONE', 'https://ecomm.one-line.com/one-ecom/manage-shipment/cargo-tracking', 'ocean network express|one line'],
    ['Evergreen', 'https://ct.shipmentlink.com/servlet/TDB1_CargoTracking.do', 'evergreen line'], ['ZIM', 'https://www.zim.com/tools/track-a-shipment', 'zim line'], ['PIL', '', 'pacific international lines'], ['Grimaldi', '', 'grimaldi lines']];
  /** one spelling per line: "maersk", "MAERSK LINE" → Maersk; one not in the list keeps the spelling already used */
  function lineName(v, used) {
    const t = String(v || '').trim().replace(/\s+/g, ' ').slice(0, 60); if (!t) return ''; const k = t.toLowerCase();
    const x = SHIP_LINES.find((l) => l[0].toLowerCase() === k || l[2].split('|').includes(k)); if (x) return x[0];
    return (used || []).find((u) => String(u || '').trim().toLowerCase() === k) || t;
  }
  const lineTrack = (carrier, no) => { const n = lineName(carrier); const x = SHIP_LINES.find((l) => l[0] === n); return x && x[1] ? x[1].replace('{no}', encodeURIComponent(String(no || '').replace(/\s+/g, ''))) : ''; };
  /** the record with its planned-date history brought up to date (prev: before the change; its history is the one trusted) */
  function logShipDates(next, prev, by, now) {
    let log = ((prev ? prev.dateLog : next.dateLog) || []).slice(-60).map((e) => Object.assign({}, e)); const day = String(now).slice(0, 10);
    if (prev || !log.length) ['etd', 'eta'].forEach((k) => {
      const a = String((prev && prev[k]) || ''), b = String(next[k] || ''); if (a === b) return;
      const last = log.filter((e) => e.k === k).pop();
      if (last && String(last.at).slice(0, 10) === day) { last.to = b; last.at = now; last.by = by; if (last.from === last.to) log = log.filter((e) => e !== last); } else log.push({ k, from: a, to: b, at: now, by });
    });
    const o = Object.assign({}, next); if (log.length) o.dateLog = log; else delete o.dateLog; return o;
  }
  /** the first date that was promised */
  const firstPlan = (s, k) => { for (const e of (s.dateLog || []).filter((x) => x.k === k)) { if (e.from) return e.from; if (e.to) return e.to; } return s[k] || ''; };
  /** plan against reality. sailLate / arriveLate: days after the first planned date (minus = early); null when not known.
   *  sailOver / arriveOver: days past the planned date while it has not happened; left: days to the ETA */
  function shipDates(s, today) {
    const i = stepOf(s.status), sailed = s.departedAt || '', arrived = s.arrivedAt || (i === 3 ? s.receivedAt || '' : ''), etd0 = firstPlan(s, 'etd'), eta0 = firstPlan(s, 'eta'); const gap = (a, b) => (a && b ? daysBetween(a, b) : null);
    const r = { sailed, arrived, etd0, eta0, sailLate: gap(etd0, sailed), arriveLate: gap(eta0, arrived), sailOver: 0, arriveOver: 0, left: null, moved: null, transit: gap(sailed, arrived) };
    if (!sailed && i === 0 && s.etd && s.etd < today) r.sailOver = daysBetween(s.etd, today);
    if (!arrived && i < 2 && s.eta) { const d = daysBetween(today, s.eta); if (d < 0) r.arriveOver = -d; else r.left = d; r.moved = gap(eta0, s.eta); }
    return r;
  }
  /** a date that cannot be right: the error, or '' (only dates that change are looked at) */
  function shipDatesCheck(n, prev, today) {
    const ch = (k) => String(n[k] || '') !== String((prev || {})[k] || '');
    for (const k of ['etd', 'eta', 'departedAt', 'arrivedAt']) if (n[k] && ch(k) && !/^\d{4}-\d{2}-\d{2}$/.test(n[k])) return 'Check the dates of the container';
    if (n.etd && n.eta && (ch('etd') || ch('eta')) && n.eta < n.etd) return 'The ETA cannot be before the ETD';
    if (n.departedAt && ch('departedAt') && n.departedAt > today) return '"Sailed on" is the day it really left. For a day still to come, use the ETD';
    if (n.arrivedAt && ch('arrivedAt') && n.arrivedAt > today) return '"Arrived on" is the day it really arrived. For a day still to come, use the ETA';
    if (n.departedAt && n.arrivedAt && (ch('departedAt') || ch('arrivedAt')) && n.arrivedAt < n.departedAt) return 'It cannot arrive before it sailed';
    return '';
  }
  /** how each shipping line keeps its dates: averages over the containers where both dates are known */
  function lineStats(ships, today) {
    const m = {}; (ships || []).forEach((s) => { const k = lineName(s.carrier); if (!k) return; const o = (m[k] = m[k] || { line: k, n: 0, sail: [], arrive: [], transit: [] }); o.n++; const d = shipDates(s, today); if (d.sailLate !== null) o.sail.push(d.sailLate); if (d.arriveLate !== null) o.arrive.push(d.arriveLate); if (d.transit !== null && d.transit >= 0) o.transit.push(d.transit); });
    const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length * 10) / 10 : null);
    return Object.values(m).map((o) => ({ line: o.line, n: o.n, sail: avg(o.sail), arrive: avg(o.arrive), arrived: o.arrive.length, transit: avg(o.transit) })).sort((a, b) => b.n - a.n || a.line.localeCompare(b.line));
  }
  /* ---------- Product IDs: P0001, P0002… one per item of the business ---------- */
  const codeNum = (c, pre) => { const m = new RegExp('^' + (pre || 'P') + '(\\d{1,9})$', 'i').exec(String(c || '').trim()); return m ? Number(m[1]) : 0; };
  const fmtCode = (n, pre, w) => (pre || 'P') + (String(n).length < (w || 4) ? String(n).padStart(w || 4, '0') : String(n));
  /** the next free Product ID (P0001…), or Container ID with ('C', 3): C001… — one more than the highest in use */
  const nextCode = (list, pre, w) => fmtCode((list || []).reduce((a, x) => Math.max(a, codeNum(x.code, pre)), 0) + 1, pre, w);
  /** a purchase line's batch: its item's Product ID and its container's ID — P0003-C001 ('' when not in a container) */
  const batchOf = (p, s) => (p && p.code && s && s.code ? String(p.code).toUpperCase() + '-' + String(s.code).toUpperCase() : '');
  /** the item a typed Product ID points to (case and spaces ignored) */
  const byCode = (products, code) => { const c = String(code || '').trim().toUpperCase(); return c ? (products || []).find((p) => String(p.code || '').trim().toUpperCase() === c) || null : null; };
  /** an item's own low-stock level, else the business's */
  const lowAt = (p, S) => (num(p && p.lowStock) > 0 ? num(p.lowStock) : num(S && S.lowStock) || 3);
  /* ---------- customer goods (consolidation): other people's goods shipped in your containers ----------
   * An invoice in USD; payments in USD or in the home currency, each converted at the rate of its day (kept on it). */
  const CARGO_CURS = ['USD'];
  /** {invoice, paidUsd, balance, status 'paid'|'open', first, final (date it became fully paid), pays: [{…, usd, home}]} */
  function cargoTotals(g, S) {
    const base = (S && S.currency) || 'XAF'; const live = num(((S && S.fxRates) || {}).USD) || num(S && S.fxRate) || 600;
    const inv = Math.max(0, num(g && g.invoiceUsd)); let run = 0, final = '';
    const pays = ((g && g.payments) || []).slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))).map((p) => {
      const r = num(p.rate) || live; const amt = Math.max(0, num(p.amount)); const usd = p.currency === 'USD' ? amt : amt / r; const home = p.currency === 'USD' ? amt * r : amt;
      run += usd; if (!final && inv > 0 && run >= inv - 0.005) final = p.date || ''; return Object.assign({}, p, { usd, home });
    });
    const paidUsd = Math.round(run * 100) / 100; const balance = Math.round((inv - run) * 100) / 100;
    return { invoice: inv, paidUsd, balance, balanceHome: Math.max(0, balance) * live, rate: live, base, status: inv > 0 && balance <= 0.005 ? 'paid' : 'open', first: pays.length ? pays[0].date || '' : '', final: inv > 0 && balance <= 0.005 ? final : '', pays };
  }
  /** each customer: goods count, invoiced, paid, owed (USD), paid / open invoices */
  function cargoByCustomer(list, S) {
    const m = new Map();
    (list || []).filter((g) => !g.cancelled).forEach((g) => { const k = g.customerId || 'n:' + String(g.customerName || '').trim().toLowerCase(); const t = cargoTotals(g, S);
      const o = m.get(k) || { key: k, customerId: g.customerId || '', name: g.customerName || '', phone: g.phone || '', n: 0, invoiced: 0, paid: 0, owed: 0, paidN: 0, openN: 0 };
      o.n++; o.invoiced += t.invoice; o.paid += t.paidUsd; o.owed += Math.max(0, t.balance); if (t.status === 'paid') o.paidN++; else o.openN++; m.set(k, o); });
    return [...m.values()].sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
  }
  const COST_CATEGORIES = [
    // side 'US' = Ship phase costs (before arrival); side 'CM' = Receive phase costs (in Cameroon)
    ['US', 'Consolidation / storage'], ['US', 'Trucking / drayage'], ['US', 'Loading labor'], ['US', 'Ocean freight'],
    ['US', 'BESC (cargo tracking note)'], ['US', 'Tests & inspection'], ['US', 'Packing materials'], ['US', 'Insurance'], ['US', 'Other shipping cost'],
    ['CM', 'Customs duties – goods'], ['CM', 'Customs duties – vehicles'], ['CM', 'Clearing agent fee'], ['CM', 'Port storage'],
    ['CM', 'Demurrage'], ['CM', 'Transport to warehouse'], ['CM', 'Offloading labor'], ['CM', 'Storage & preparation'], ['CM', 'Other receiving cost'],
  ];
  const ADJ_REASONS = ['Missing / theft', 'Unaccounted for', 'Damaged', 'Expired', 'Missing in transfer', 'Stock count difference', 'Count correction', 'Found / extra', 'Own use / gift'];
  /* ---------------- losses: why stock disappeared ----------------
   * k: stored cause · photo: a photo is required as proof · pick: offered when someone records a loss
   * (the others are set by the app: stock counts, transfers, arrival). */
  const LOSS_CAUSES = [
    { k: 'theft', label: 'Theft / missing', photo: true, pick: true, hint: 'Stolen, or gone without explanation' },
    { k: 'damaged', label: 'Damaged in store', photo: true, pick: true, hint: 'Broken, torn, crushed on the shelf' },
    { k: 'pests', label: 'Rats & pests', photo: true, pick: true, hint: 'Rats, cockroaches, termites, weevils' },
    { k: 'water', label: 'Water, flood or fire', photo: true, pick: true, hint: 'Leaking roof, flood, fire, heat' },
    { k: 'handling', label: 'Broken in handling', photo: true, pick: true, hint: 'Dropped while moving or delivering' },
    { k: 'expired', label: 'Expired / spoiled', photo: false, pick: true, hint: 'Past its date, gone bad' },
    { k: 'ownuse', label: 'Own use, gift or sample', photo: false, pick: true, hint: 'Taken for the shop, given away' },
    { k: 'other', label: 'Other', photo: false, pick: true, hint: 'Explain in the note' },
    { k: 'count', label: 'Missing at stock count', photo: false, pick: false },
    { k: 'transfer', label: 'Missing in a transfer', photo: false, pick: false },
    { k: 'arrival', label: 'Missing or damaged on arrival', photo: false, pick: false },
    { k: 'returned', label: 'Returned, never paid back', photo: false, pick: false },
    { k: 'barReturn', label: 'Opened, then returned at the bar', photo: false, pick: false, loss: true },
  ];
  const lossCause = (k) => LOSS_CAUSES.find((c) => c.k === k) || LOSS_CAUSES.find((c) => c.k === 'other');
  /** the cause of a stock correction (older corrections only have a reason text) */
  function lossCauseOf(a) {
    if (a.cause && LOSS_CAUSES.some((c) => c.k === a.cause)) return a.cause;
    const r = String(a.reason || '').toLowerCase();
    if (/theft|stolen|missing \/|unaccounted/.test(r)) return /unaccounted/.test(r) ? 'count' : 'theft';
    if (/rat|pest|termite|cockroach/.test(r)) return 'pests';
    if (/water|flood|fire/.test(r)) return 'water';
    if (/expired|spoil/.test(r)) return 'expired';
    if (/own use|gift|sample/.test(r)) return 'ownuse';
    if (/transfer/.test(r)) return 'transfer';
    if (/count/.test(r)) return 'count';
    if (/handling|transport|dropped/.test(r)) return 'handling';
    if (/damag|broken/.test(r)) return 'damaged';
    return 'other';
  }
  /** a loss report someone wants to save → error text, or '' when it is fine */
  function lossCheck(L) {
    const c = LOSS_CAUSES.find((x) => x.k === L.cause && x.pick);
    if (!c) return 'Choose why the stock was lost';
    const lines = Array.isArray(L.lines) ? L.lines : [];
    if (!lines.length) return 'Add at least one item';
    for (const l of lines) { if (!l || !l.productId) return 'An item is missing'; const q = num(l.qty); if (!(q > 0)) return 'Quantities must be above 0'; }
    if (new Set(lines.map((l) => l.productId)).size !== lines.length) return 'Each item only once';
    if (c.photo && !(Array.isArray(L.photos) && L.photos.length)) return 'Add a photo — it is required for ' + c.label.toLowerCase();
    if (c.k === 'other' && String(L.notes || '').trim().length < 3) return 'Explain what happened in the note';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(L.date || ''))) return 'Choose the date';
    return '';
  }
  const RETURN_REASONS = ['Damaged / defective', 'Expired', 'Wrong item given', 'Customer changed mind', 'Not as described', 'Other'];
  /* Transfers with open gaps (Brocan): the receiver types what was counted; only that enters its stock. A line whose
   * count differs from what was sent stays open as Short or Extra until a manager corrects the quantity sent or received,
   * or closes it with a cause. The first figures are always kept (qty, receivedQty); corrections sit beside them. */
  const GAP_CAUSES = ['Lost on the way', 'Damaged on the way', 'Stolen', 'Wrong item sent', 'Other'];
  /** one line of a transfer: sent and received after corrections, the gap, and its state
   *  way · ok · short · extra · fixed (gap closed by a correction) · settled (gap closed with a cause) */
  function trLine(l) {
    const sent = l.sentFix !== undefined && l.sentFix !== null && l.sentFix !== '' ? num(l.sentFix) : num(l.qty);
    const has = l.receivedQty !== undefined && l.receivedQty !== null && l.receivedQty !== '';
    const got = !has ? null : l.recvFix !== undefined && l.recvFix !== null && l.recvFix !== '' ? num(l.recvFix) : num(l.receivedQty);
    const gap = got === null ? null : Math.round((got - sent) * 1000) / 1000;
    const fixed = (l.sentFix !== undefined && l.sentFix !== null && l.sentFix !== '') || (l.recvFix !== undefined && l.recvFix !== null && l.recvFix !== '');
    const state = got === null ? 'way' : !gap ? (fixed ? 'fixed' : 'ok') : l.settled ? 'settled' : gap < 0 ? 'short' : 'extra';
    return { sent, got, gap, state, open: state === 'short' || state === 'extra' };
  }
  /* Packs you put together (Brocan): several items sold as one line at one price. The sale keeps one line per item
   * (so each item leaves stock), tagged with the pack: bundle = { id, key, name, n packs, price of one pack, items }.
   * Prices come from the items: separate = Σ qty × normal; a reduction % or your own price gives the ratio; lowest and
   * highest follow with the same ratio; all rounded to 5. */
  const r5 = (v) => Math.round(num(v) / 5) * 5;
  function packPrices(pack, C, products) {
    const byP = {}; (products || []).forEach((p) => (byP[p.id] = p));
    let sep = 0, lo = 0, hi = 0;
    (pack.items || []).forEach((it) => { const px = (C.prodX || {})[it.productId] || {}; const q = num(it.qty); const n = num(px.priceMax); sep += q * n; lo += q * (num(px.priceMin) > 0 ? num(px.priceMin) : n); const h = px.priceHigh !== undefined ? num(px.priceHigh) : num((byP[it.productId] || {}).priceHigh); hi += q * (h > 0 ? h : n); });
    const own = num(pack.price) > 0; const ratio = own ? (sep > 0 ? num(pack.price) / sep : 1) : 1 - Math.min(100, Math.max(0, num(pack.off))) / 100;
    const normal = own ? r5(pack.price) : r5(sep * ratio); const low = Math.min(normal, r5(lo * ratio)), high = Math.max(normal, r5(hi * ratio));
    return { separate: Math.round(sep), normal, low, high, ratio, saving: Math.round(sep - normal) };
  }
  /** how one pack's price is shared between its items (each item's share follows its normal price); exact to the franc */
  function packSplit(pack, C, price) {
    const its = (pack.items || []).filter((it) => num(it.qty) > 0); const w = its.map((it) => num(((C.prodX || {})[it.productId] || {}).priceMax) * num(it.qty));
    const tw = w.reduce((a, b) => a + b, 0); const tq = its.reduce((a, it) => a + num(it.qty), 0); let left = num(price);
    return its.map((it, i) => { const q = num(it.qty); if (i === its.length - 1) return { productId: it.productId, qty: q, unitPrice: Math.round(left / q * 1e6) / 1e6 };
      const part = tw > 0 ? num(price) * w[i] / tw : num(price) * q / tq; const u = Math.round(part / q * 100) / 100; left -= u * q; return { productId: it.productId, qty: q, unitPrice: u }; });
  }
  /** how many packs can be made from what is free: the smallest of each item's stock ÷ its quantity */
  const packAvail = (pack, freeOf) => { const its = (pack.items || []).filter((it) => num(it.qty) > 0); if (!its.length) return 0; return Math.max(0, Math.min(...its.map((it) => Math.floor((num(freeOf(it.productId)) + 1e-9) / num(it.qty))))); };
  const packFlag = (pp, price) => (num(price) < pp.low - 0.5 ? 'low' : num(price) > pp.high + 0.5 ? 'high' : '');
  /** a sale's lines as shown to people: the items of a pack become one line (n packs at the pack price) */
  function shownLines(s) {
    const out = []; const seen = {};
    (s.lines || []).forEach((l) => {
      const b = l.bundle; if (!b || !b.key) { out.push(l); return; }
      let g = seen[b.key]; if (!g) { g = seen[b.key] = { name: b.name, qty: num(b.n), unitPrice: num(b.price), isPack: true, packId: b.id, priceFlag: l.priceFlag || '', items: [], returns: [], returnedItems: 0 }; out.push(g); }
      g.items.push(l); g.returnedItems += (l.returns || []).reduce((a, r) => a + num(r.qty), 0);
    });
    return out;
  }
  /* Branches and head office (Brocan): what each branch owes head office.
   * owed = owed before Aahsso + what its sales make due − expenses head office accepted − payments sent to head office.
   * A sale makes due its whole amount (basis "sale") or only what the goods cost (basis "cost": the branch keeps the margin).
   * Head office owes nothing to itself. Payments are money moves flagged ho, from one of the branch's accounts. */
  const hoOf = (S) => (S && S.headOffice) || 'main';
  function branchAccount(raw, C, S, loc, upTo) {
    S = S || raw.settings || {}; const to = upTo || '9999-12-31'; loc = loc || 'main'; const basis = S.hoBasis === 'cost' ? 'cost' : 'sale';
    const L = (raw.locations || []).find((x) => x.id === loc) || {}; const r2 = (v) => Math.round(v * 100) / 100;
    const out = { loc, basis, opening: 0, sales: 0, due: 0, deducted: 0, paid: 0, unconfirmed: 0, owed: 0, salesN: 0, pays: [], exps: [] };
    if (loc === hoOf(S)) return out;
    out.opening = num(L.hoOpening);
    (raw.sales || []).forEach((s) => {
      if ((s.locationId || 'main') !== loc || s.opening || String(s.date || '').slice(0, 10) > to) return; const x = (C.saleX || {})[s.id]; if (!x || x.status === 'cancelled') return;
      out.sales += x.net; out.due += basis === 'cost' ? num(x.cogs) : x.net; out.salesN++;
    });
    (raw.expenses || []).forEach((e) => { if (e.deleted || (e.locationId || 'main') !== loc || String(e.date || '').slice(0, 10) > to) return; out.exps.push(e); if (e.hoDeduct) out.deducted += num(e.amount); });
    (raw.moves || []).forEach((m) => { if (m.deleted || !m.ho || m.hoLoc !== loc || String(m.date || '') > to) return; out.pays.push(m); out.paid += num(m.hoAmount ?? m.sent); if (!m.hoConfirmed) out.unconfirmed += num(m.hoAmount ?? m.sent); });
    ['sales', 'due', 'deducted', 'paid', 'unconfirmed'].forEach((k) => (out[k] = r2(out[k])));
    out.owed = r2(out.opening + out.due - out.deducted - out.paid);
    return out;
  }
  /** stock of every branch, today: units, value at the selling price and at cost (each batch at its own landed cost),
   *  plus goods on the way between branches and open transfer gaps (kept apart: they are in no branch) */
  function branchStock(raw, C) {
    const z = () => ({ units: 0, sell: 0, cost: 0, noPrice: 0, below: 0 }); const out = { locs: {}, way: z(), gap: z() };
    const add = (o, pid, q, unit) => { const px = C.prodX[pid] || {}; o.units += q; o.cost += q * unit; o.sell += q * num(px.priceMax); };
    (raw.lots || []).forEach((l) => { const x = C.lotX[l.id]; if (!x || x.stage !== 'warehouse') return;
      Object.entries(x.byLoc || {}).forEach(([loc, q]) => { if (!q) return; const o = out.locs[loc] || (out.locs[loc] = z()); if (q < 0) { o.below++; return; } add(o, l.productId, q, num(x.landedUnit)); });
      if (x.moving) add(out.way, l.productId, x.moving, num(x.landedUnit)); if (x.gap) add(out.gap, l.productId, x.gap, num(x.landedUnit)); });
    (raw.products || []).forEach((p) => { const px = C.prodX[p.id]; if (!px || num(px.priceMax) > 0) return; Object.entries(px.byLoc || {}).forEach(([loc, q]) => { if (q > 0 && out.locs[loc]) out.locs[loc].noPrice++; }); });
    const r = (o) => { o.units = Math.round(o.units * 1000) / 1000; o.sell = Math.round(o.sell); o.cost = Math.round(o.cost); };
    Object.values(out.locs).forEach(r); r(out.way); r(out.gap); return out;
  }
  /** a transfer as a whole: cancelled · asked (requested, nothing sent yet) · way · gap (a line still open) · done */
  const trState = (t) => (!t || t.status === 'cancelled' ? 'cancelled' : t.status === 'requested' ? 'asked' : t.status === 'in_transit' ? 'way' : t.gaps && (t.lines || []).some((l) => trLine(l).open) ? 'gap' : 'done');
  const TRANSFER_REASONS = ['Restock a branch', 'Customer order at another branch', 'Return to main warehouse', 'Rebalance slow stock', 'Other'];
  const CURRENCIES = [['XAF', 'FCFA', 'Central African CFA franc (Cameroon, Gabon, Congo, Chad, CAR, Eq. Guinea)'], ['XOF', 'CFA', 'West African CFA franc (Senegal, Côte d\'Ivoire, Mali, Burkina, Benin, Togo, Niger)'], ['NGN', '₦', 'Nigerian naira'], ['GHS', 'GH₵', 'Ghanaian cedi'], ['RWF', 'RF', 'Rwandan franc'], ['GNF', 'FG', 'Guinean franc'], ['KES', 'KSh', 'Kenyan shilling'], ['UGX', 'USh', 'Ugandan shilling'], ['TZS', 'TSh', 'Tanzanian shilling'], ['ZAR', 'R', 'South African rand'], ['CDF', 'FC', 'Congolese franc'], ['USD', '$', 'US dollar'], ['EUR', '€', 'Euro'], ['GBP', '£', 'British pound'], ['CAD', 'C$', 'Canadian dollar'], ['CNY', '¥', 'Chinese yuan'], ['AED', 'AED', 'UAE dirham'], ['GMD', 'D', 'Gambian dalasi'],
    ['TRY', '₺', 'Turkish lira'], ['INR', '₹', 'Indian rupee'], ['JPY', 'JP¥', 'Japanese yen'], ['KRW', '₩', 'South Korean won'], ['THB', '฿', 'Thai baht'], ['VND', '₫', 'Vietnamese dong'],
    ['MYR', 'RM', 'Malaysian ringgit'], ['IDR', 'Rp', 'Indonesian rupiah'], ['SGD', 'S$', 'Singapore dollar'], ['HKD', 'HK$', 'Hong Kong dollar'], ['PKR', 'PKR', 'Pakistani rupee'], ['BDT', '৳', 'Bangladeshi taka'],
    ['SAR', 'SAR', 'Saudi riyal'], ['QAR', 'QAR', 'Qatari riyal'], ['OMR', 'OMR', 'Omani rial'], ['EGP', 'E£', 'Egyptian pound'], ['MAD', 'MAD', 'Moroccan dirham'], ['TND', 'TND', 'Tunisian dinar'],
    ['BRL', 'R$', 'Brazilian real'], ['MXN', 'MX$', 'Mexican peso'], ['AUD', 'A$', 'Australian dollar'], ['CHF', 'CHF', 'Swiss franc'], ['PLN', 'zł', 'Polish złoty'], ['SEK', 'SEK', 'Swedish krona'],
    ['BIF', 'FBu', 'Burundian franc'], ['ETB', 'Br', 'Ethiopian birr']];
  // daily running costs first (recorded at the end of each day), then the monthly ones
  const EXPENSE_CATS = ['Food & drinks', 'Water', 'Local transport', 'Fuel', 'Phone & internet', 'Warehouse rent', 'Salaries & wages', 'Electricity & water', 'Marketing', 'Taxes & licences', 'MoMo / bank fees', 'Security', 'Repairs & maintenance', 'Insurance', 'Other'];

  /** Sale totals that don't depend on cost. Payment `amount` pays the sale; `fee` is MoMo/OM charges (separate). */
  /* ---------- delivery (local or to another region) ---------- */
  /* How the goods reach the client. 'collect' = the client sends their own delivery person to the shop. */
  const DELIVERY_MODES = [['pickup', 'Pickup at the shop'], ['collect', 'Customer sends someone to collect'], ['local', 'Local delivery (moto / taxi)'], ['agency', 'Travel agency (other town / region)'], ['courier', 'Courier / parcel service']];
  const OUR_DELIVERY = ['local', 'agency', 'courier']; // we send the goods
  /* The customer always pays the delivery fee: to us (added to the bill) or straight to the agency / driver. */
  const DELIVERY_PAYERS = [['client_us', 'Customer pays us — added to the bill'], ['client_agency', 'Customer pays the agency / driver directly']];
  const DELIVERY_PAY_WHEN = [['before', 'Before delivery'], ['on_delivery', 'On delivery']];
  /** When the customer must have paid: before pickup (their delivery person), before we send it, or on delivery. */
  function deliveryRule(d) {
    if (!d || !d.mode || d.mode === 'pickup') return null;
    if (d.mode === 'collect') return { key: 'before_pickup', text: 'Pay in full before their delivery person collects' };
    return d.payWhen === 'on_delivery' ? { key: 'on_delivery', text: 'Pays before or on delivery' } : { key: 'before', text: 'Pay in full before we send it' };
  }
  /** Why the goods may not be handed over / sent / marked delivered yet ('' = fine). balance = what is still owed. */
  function handOverBlock(sale, balance, toStatus) {
    const d = sale && sale.delivery; const r = deliveryRule(d); if (!r || !(num(balance) > 0.5) || !toStatus || toStatus === 'to_send') return '';
    const left = Math.round(num(balance)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (r.key === 'before_pickup') return 'Not paid in full (' + left + ' left). Their delivery person can only collect once everything is paid.';
    if (r.key === 'before') return 'Not paid in full (' + left + ' left). The customer pays before we send it.';
    if (r.key === 'on_delivery' && toStatus === 'delivered') return 'Record the ' + left + ' collected on delivery before marking it delivered.';
    return '';
  }
  const DELIVERY_STATUSES = [['to_send', 'To send'], ['sent', 'Sent'], ['delivered', 'Delivered']];
  const deliveryModeLabel = (m) => (DELIVERY_MODES.find((x) => x[0] === m) || [0, ''])[1];
  const isDelivery = (s) => !!(s && s.delivery && s.delivery.mode && s.delivery.mode !== 'pickup');
  /** Delivery fee the client owes US (kept apart from the sale amount, like MoMo charges). */
  function deliveryFeeDue(s) { return isDelivery(s) && (s.delivery.payer || 'client_us') === 'client_us' ? Math.max(0, num(s.delivery.fee)) : 0; }
  const cut = (v, n) => String(v === undefined || v === null ? '' : v).trim().slice(0, n);
  /** Normalise delivery details from a form or the public shop. Returns null for "no delivery info". */
  function cleanDelivery(d) {
    if (!d || typeof d !== 'object') return null;
    const mode = DELIVERY_MODES.some((x) => x[0] === d.mode) ? d.mode : 'pickup';
    const out = { mode, agency: cut(d.agency, 80), destination: cut(d.destination, 80), address: cut(d.address, 160), recipientName: cut(d.recipientName, 80), recipientPhone: cut(d.recipientPhone, 30), trackingNo: cut(d.trackingNo, 60), notes: cut(d.notes, 300),
      fee: mode === 'collect' ? 0 : Math.max(0, Math.round(num(d.fee))), payer: DELIVERY_PAYERS.some((x) => x[0] === d.payer) ? d.payer : 'client_us',
      payWhen: mode === 'collect' ? 'before' : d.payWhen === 'on_delivery' ? 'on_delivery' : 'before',
      status: DELIVERY_STATUSES.some((x) => x[0] === d.status) ? d.status : 'to_send' };
    if (mode === 'collect') { out.destination = ''; out.agency = ''; out.address = ''; }
    if (d.sentAt) out.sentAt = cut(d.sentAt, 40); if (d.deliveredAt) out.deliveredAt = cut(d.deliveredAt, 40);
    if (mode === 'pickup') return { mode: 'pickup' };
    return out;
  }

  /* ---------- riders (Brocan): a rider delivers, collects cash and earns a share of the delivery fee ----------
   * A delivery given to a rider is a trip on the sale: delivery.trips = [{ id, riderId, riderName, pct, base, at, pickedAt, endedAt,
   * result: 'delivered' | 'failed', reason, earn, cash, momo }]. The last one without a result is the open trip. Only the server writes them.
   * Cash collected is a payment on the sale kept in the account "Cash with riders" of the branch (rider_<place>), not in the till.
   * ridercash = what moved between a rider and the shop: { type: 'handover', cash, kept } (cash into the till, the part the rider keeps as pay)
   * or { type: 'payout', cash, kept } (cash paid to the rider, and pay set against cash they still had). Only 'confirmed' ones count. */
  const RIDER_FAILS = ['Customer not reachable', 'Customer not there', 'Wrong address', 'Customer refused the goods', 'Customer had no money', 'Customer asked for another day', 'Problem on the road', 'Other'];
  const RIDER_PAY = [['keep', 'Keeps their share from the cash they collect'], ['later', 'Hands over all the cash, paid separately']];
  const riderAcc = (loc) => 'rider_' + (loc || 'main');
  const isRiderAcc = (id) => String(id || '').startsWith('rider_');
  const isRider = (m) => !!m && m.role === 'rider';
  const tripsOf = (s) => (s && s.delivery && Array.isArray(s.delivery.trips) ? s.delivery.trips : []);
  const lastTrip = (s) => { const t = tripsOf(s); return t[t.length - 1] || null; };
  const openTrip = (s) => { const t = lastTrip(s); return t && !t.result ? t : null; };
  /** may this delivery go with one of our riders? (we send it: not collected by the customer) */
  const canRide = (s) => !!s && s.status !== 'cancelled' && isDelivery(s) && OUR_DELIVERY.includes(s.delivery.mode) && s.delivery.status !== 'delivered';
  /** where a delivery stands: to_send · given (rider chosen, not picked up) · road · failed · sent (without a rider) · delivered */
  function rideState(s) {
    const d = (s && s.delivery) || {}; const t = lastTrip(s);
    if (d.status === 'delivered') return 'delivered'; if (t && !t.result) return t.pickedAt ? 'road' : 'given';
    if (d.status === 'sent') return 'sent'; return t && t.result === 'failed' ? 'failed' : 'to_send';
  }
  /** the rider's pay for a trip: their share of the delivery fee, half of it when the delivery failed */
  const riderPay = (base, pct, failed) => Math.round(Math.max(0, num(base)) * Math.max(0, num(pct)) / 100 * (failed ? 0.5 : 1));
  /** a rider's settings: the share of the fee is always chosen by the shop, there is no default */
  function riderCheck(r) {
    const p = Number(r && r.pct); if (!r || r.pct === '' || r.pct === null || r.pct === undefined || !isFinite(p) || p < 0 || p > 100) return 'Type the rider’s share of the delivery fee (0 to 100%)';
    if (r.limit !== '' && r.limit !== null && r.limit !== undefined && !(Number(r.limit) >= 0)) return 'Check the cash limit';
    if (!RIDER_PAY.some((x) => x[0] === r.pay)) return 'Choose how the rider is paid'; return '';
  }
  /** what one rider holds and earned. held = shop cash still with them; due = their pay not received yet;
   *  toShop = what they must hand over; toRider = what the shop owes them; carrying = cash to collect on open trips */
  function riderBalance(raw, riderId, rider) {
    rider = rider || (raw.riders || []).find((x) => x.id === riderId) || {}; const keep = rider.pay !== 'later';
    const o = { collected: 0, momo: 0, earned: 0, handed: 0, kept: 0, paidOut: 0, carrying: 0, open: 0, delivered: 0, failed: 0 };
    (raw.sales || []).forEach((s) => {
      (s.payments || []).forEach((p) => { if (p.riderId === riderId && isRiderAcc(p.accountId)) o.collected += num(p.amount); });
      tripsOf(s).forEach((t) => { if (t.riderId !== riderId) return; if (!t.result) { o.open++; o.carrying += Math.max(0, saleTotals(s).balance); return; } o.earned += num(t.earn); o[t.result === 'failed' ? 'failed' : 'delivered']++; o.momo += num(t.momo); });
    });
    (raw.ridercash || []).forEach((x) => { if (x.riderId !== riderId || x.status !== 'confirmed') return; o.kept += num(x.kept); if (x.type === 'payout') o.paidOut += num(x.cash); else o.handed += num(x.cash); });
    o.held = Math.round(o.collected - o.handed - o.kept); o.due = Math.round(o.earned - o.kept - o.paidOut);
    o.keep = keep ? Math.max(0, Math.min(o.held, o.due)) : 0;
    o.toShop = Math.max(0, o.held - o.keep); o.toRider = Math.max(0, o.due - o.keep);
    return o;
  }
  /** may a rider take one more delivery with `cash` to collect? '' or why not. Nothing with them: always (one big order must be able to go). */
  function riderLimit(rider, bal, cash) {
    const lim = rider && rider.limit !== '' && rider.limit !== null && rider.limit !== undefined ? num(rider.limit) : null; const has = Math.max(0, bal.held) + bal.carrying;
    if (lim === null || !(num(cash) > 0) || !(has > 0) || has + num(cash) <= lim) return '';
    const g = (v) => Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (rider.name || 'This rider') + ' would have ' + g(has + num(cash)) + ' in cash, over the limit of ' + g(lim) + '. Receive their cash first, or choose another rider.';
  }

  /* ================= FEATURES (what a subscription plan includes) =================
   * Every business feature has a key. A plan (or a per-business override) turns each one on or off.
   * Off = hidden everywhere in the business app AND refused by the server. Data is kept; turning it back on restores it.
   * Always included (not in this list): Home, stock list & prices, settings, team members, profile, billing, help. */
  const FEATURES = [
    ['buy', 'Purchases', 'Buying', 'Record what you buy, with costs and tax'],
    ['receiptScan', 'Receipt scanning', 'Buying', 'Read receipts and invoices from a photo or PDF into a purchase'],
    ['ship', 'Shipments', 'Import flow', 'Group items into shipments and track them to your Destination'],
    ['receive', 'Receiving', 'Import flow', 'Arrival, customs and putting stock in the warehouse'],
    ['sell', 'Point of sale', 'Sales', 'Sales, receipts, payments, returns'],
    ['delivery', 'Deliveries', 'Sales', 'Delivery details, travel agencies, delivery status'],
    ['onlineShop', 'Online shop & orders', 'Sales', 'Public shop page and online orders'],
    ['promos', 'Promotions', 'Sales', 'Discounts and special prices for a period'],
    ['emailReceipts', 'Email receipts', 'Sales', 'Send receipts by email'],
    ['customers', 'Customers', 'Customers', 'Customer list and history'],
    ['credit', 'Credit sales', 'Customers', 'Sell on credit, credit limits, balances'],
    ['reminders', 'Payment reminders', 'Customers', 'Remind customers who owe money'],
    ['autoReminders', 'Automatic reminders', 'Customers', 'Reminders sent automatically every day'],
    ['stockCount', 'Stock counts', 'Stock', 'Count stock and fix differences'],
    ['branches', 'Branches', 'Stock', 'More than one shop or warehouse'],
    ['transfers', 'Branch transfers', 'Stock', 'Move stock between branches'],
    ['photos', 'Product photos', 'Stock', 'Photos on items and in the online shop'],
    ['labels', 'Barcode labels', 'Stock', 'Print price and barcode labels'],
    ['expenses', 'Expenses', 'Money', 'Record expenses by phase of the flow'],
    ['cashHandover', 'Cash handover', 'Money', 'Close the day and hand cash to a manager'],
    ['tills', 'Till takeover', 'Money', 'Hand the till to a colleague during the day'],
    ['suppliers', 'Suppliers & bills', 'Money', 'Suppliers and bills to pay'],
    ['reports', 'Reports', 'Money', 'Sales, profit and stock reports'],
    ['assets', 'Assets', 'Money', 'Equipment and vehicles the business owns'],
    ['capital', 'Capital & loans', 'Money', 'Owners, investors and their shares, loans and starting capital'],
    ['attendance', 'Attendance', 'Staff', 'Clock in/out, breaks, lateness'],
    ['leave', 'Leave', 'Staff', 'Vacation requests and balances'],
    ['payroll', 'Payroll', 'Staff', 'Payslips, advances and salary payments'],
    ['customRoles', 'Custom roles', 'Team', 'Your own roles and per-person permissions'],
    ['activity', 'Activity log', 'Team', 'Who did what, and when'],
    ['excel', 'Excel & backup', 'Team', 'Download Excel files and full backups'],
    ['tables', 'Tables & floor plan', 'Bar & Resto', 'Areas, labelled tables, QR codes and table bills'],
    ['qrOrders', 'QR menu ordering', 'Bar & Resto', 'Customers scan the table QR code, see the menu and order'],
    ['kds', 'Kitchen & bar screens', 'Bar & Resto', 'Order tickets on a screen in the kitchen and at the bar'],
    ['tabsPlus', 'Split, merge & service', 'Bar & Resto', 'Split or merge bills, move tables and a service charge'],
    ['portions', 'Glasses & shots', 'Bar & Resto', 'Sell a bottle by the glass or shot; stock stays in bottles'],
    ['recipes', 'Recipes', 'Bar & Resto', 'Dishes use ingredients from stock'],
    ['reservations', 'Reservations', 'Bar & Resto', 'Book tables and areas for a time, with a deposit'],
    ['happyHour', 'Happy hour', 'Bar & Resto', 'Lower prices at set hours'],
    ['loyalty', 'Loyalty points', 'Bar & Resto', 'Customers earn points and spend them on their bill'],
    ['payFirst', 'Pay-first counter', 'Bar & Resto', 'Order and pay at the counter, no table bill'],
    ['waiterStats', 'Waiter & table reports', 'Bar & Resto', 'Sales, tips and serving time per waiter; table turnover'],
  ];
  const FEATURE_KEYS = FEATURES.map((f) => f[0]);
  /* ================= EDITIONS (the kind of business) =================
   * Aahsso Brocan: buy abroad, ship, receive, sell. Aahsso Store: buy locally, sell, manage stock.
   * Chosen at sign-up; only the platform admin changes it. Features an edition does not have are off whatever the plan says,
   * and the server refuses them. Plans are made for one edition. */
  const EDITIONS = {
    import: { key: 'import', label: 'Aahsso Brocan', short: 'Brocan', name: 'Import and Sell', who: 'For Importers', pitch: '', icon: 'ship', tag: 'Buy abroad, ship, receive and sell', points: ['Buy in dollars or any currency', 'Containers, freight and customs', 'Landed cost on every item'], off: [] },
    store: { key: 'store', label: 'Aahsso Store', short: 'Store', name: 'Shop or Store', who: 'For shops, boutiques and supermarkets', pitch: '', icon: 'sell', tag: 'Buy locally, sell and manage your stock', points: ['Buy from local suppliers', 'Sell at the till, track stock', 'Simple and quick to learn'], off: ['ship', 'receive'] },
    resto: { key: 'resto', label: 'Aahsso Bar & Resto', short: 'Resto', name: 'Bar or Restaurant', who: 'For bars, lounges and restaurants', pitch: '', icon: 'glass', tag: 'Tables, QR menu, waiters and kitchen', points: ['Customers order from a QR code at their table', 'Waiters serve, the kitchen and bar prepare', 'Table bills, stock of drinks and dishes'], off: ['ship', 'receive', 'onlineShop', 'delivery'] },
  };
  // the Bar & Resto tools exist only in Aahsso Bar & Resto
  const RESTO_FEATURES = ['tables', 'qrOrders', 'kds', 'tabsPlus', 'portions', 'recipes', 'reservations', 'happyHour', 'loyalty', 'payFirst', 'waiterStats'];
  EDITIONS.import.off = EDITIONS.import.off.concat(RESTO_FEATURES); EDITIONS.store.off = EDITIONS.store.off.concat(RESTO_FEATURES);
  // where a business keeps its stock: an importer has warehouses, a shop owner has stores (the plan limit maxLocations counts them)
  EDITIONS.import.loc = { one: 'warehouse', many: 'warehouses', One: 'Warehouse', Many: 'Warehouses', main: 'Main warehouse' };
  EDITIONS.store.loc = { one: 'store', many: 'stores', One: 'Store', Many: 'Stores', main: 'Main store' };
  EDITIONS.resto.loc = { one: 'venue', many: 'venues', One: 'Venue', Many: 'Venues', main: 'Main room' };
  const EDITION_KEYS = Object.keys(EDITIONS);
  const editionOf = (k) => EDITIONS[k] || EDITIONS.import;
  /** the name a business sees: a bar-only venue is "Aahsso Bar", a restaurant-only one "Aahsso Restaurant" */
  const editionLabel = (k, vt) => { const e = editionOf(k); return e.key !== 'resto' ? e.label : vt === 'bar' ? 'Aahsso Bar' : vt === 'restaurant' ? 'Aahsso Restaurant' : e.label; };
  const editionShort = (k, vt) => { const e = editionOf(k); return e.key !== 'resto' ? e.short : vt === 'bar' ? 'Bar' : vt === 'restaurant' ? 'Restaurant' : e.short; };
  /** a bar-only venue buys and sells drinks: its stock categories are the drinks list's (plus what the bar itself uses) */
  const BAR_CATEGORIES = {
    'Beer': ['Lager', 'Stout', 'Dark Beer', 'Non-Alcoholic Beer'], 'Soft Drinks': ['Carbonated Soft Drink', 'Mixer'], 'Malt Drinks': [], 'Water': ['Still Water', 'Sparkling Water'],
    'Juices': [], 'Energy Drinks': [], 'Wine': ['Red', 'Rosé', 'White'], 'Sparkling Wine': [], 'Champagne': [], 'Spirits': ['Whisky', 'Cognac', 'Vodka', 'Gin', 'Rum', 'Tequila'],
    'Liqueurs & Aperitifs': [], 'Cider & RTD': [], 'Traditional': ['Palm Wine'], 'Bar supplies': ['Ice', 'Lemons & fruit', 'Cups & straws'],
  };
  /** "warehouses" / "stores" for an edition; with n: "1 warehouse", "3 stores" */
  const locWord = (ed, n, cap) => { const L = editionOf(ed).loc; const w = n === 1 ? (cap ? L.One : L.one) : (cap ? L.Many : L.many); return n === undefined ? w : n + ' ' + w; };
  /** a plan limit's name for an edition. maxBusinesses = how many businesses of this kind the owner may have:
   *  "Stores" on an Aahsso Store plan, "Warehouses" on an Aahsso Brocan plan. maxLocations = branches inside one business. */
  const limitLabel = (ed, key) => ({ maxUsers: 'Team members', maxLocations: 'Branches', maxProducts: 'Items', maxBusinesses: editionOf(ed).loc.Many, maxTables: 'Tables', maxReceiptScans: 'Receipt scans a month' })[key] || key;
  /** does this edition have this feature at all (before the plan is applied) */
  const editionHas = (ed, key) => !editionOf(ed).off.includes(key);
  /** the plan catalog for one edition */
  const featuresOf = (ed) => FEATURES.filter((f) => editionHas(ed, f[0]));
  /** features: {key: false} map from the server ({} or null = everything on, e.g. the free trial or this-device mode) */
  const featureOn = (features, key) => !features || features[key] !== false;
  const anyOn = (features, keys) => keys.some((k) => featureOn(features, k));
  // which feature each permission belongs to (a permission of a feature that is off is never granted)
  const PERM_FEATURE = { purchases: ['buy'], containers: ['ship', 'receive'], transfers: ['transfers'], audit: ['stockCount'], credit: ['credit'], reminders: ['reminders'],
    expenses: ['expenses'], handover: ['cashHandover'], suppliers: ['suppliers'], reports: ['reports'], assets: ['assets'], capital: ['capital'], payroll: ['payroll'], hr: ['attendance', 'leave', 'payroll'],
    activity: ['activity'], export: ['excel'], allLocations: ['branches'], sell: ['sell'], payments: ['sell'], returns: ['sell'], cancel: ['sell'], discount: ['sell'],
    customers: ['customers'], orders: ['onlineShop'], promos: ['promos'],
    tables: ['tables'], menu: ['tables', 'payFirst', 'qrOrders'], serve: ['tables', 'payFirst', 'qrOrders'], bills: ['tables', 'payFirst'], kds: ['kds'], reservations: ['reservations'] };
  const permFeatureOn = (features, perm) => !PERM_FEATURE[perm] || anyOn(features, PERM_FEATURE[perm]);
  // which feature each page (route) belongs to
  const ROUTE_FEATURE = { buy: ['buy'], ship: ['ship'], receive: ['receive'], sales: ['sell'], sell: ['sell'], orders: ['onlineShop'], customers: ['customers'], reminders: ['reminders'],
    promos: ['promos'], audit: ['stockCount'], transfers: ['transfers'], expenses: ['expenses'], cash: ['cashHandover', 'tills'], suppliers: ['suppliers'], reports: ['reports'], assets: ['assets'], capital: ['capital'], finance: ['reports', 'capital'],
    staff: ['attendance'], leave: ['leave'], payroll: ['payroll'], activity: ['activity'], deliveries: ['delivery'], ride: ['delivery'],
    floor: ['tables'], kds: ['kds'], barscreen: ['kds'], bookings: ['reservations'], menu: ['tables', 'payFirst', 'qrOrders'], tickets: ['tables', 'payFirst', 'qrOrders'] };
  const routeFeatureOn = (features, route) => !ROUTE_FEATURE[route] || anyOn(features, ROUTE_FEATURE[route]);
  // which feature each kind of record belongs to (writes are refused when all of them are off)
  const COLLECTION_FEATURE = { riders: ['delivery'], ridercash: ['delivery'], lots: ['buy', 'ship', 'receive'], shipments: ['ship', 'receive'], cargo: ['ship', 'receive'], sales: ['sell'], customers: ['customers'], orders: ['onlineShop'], promos: ['promos'],
    audits: ['stockCount'], transfers: ['transfers'], expenses: ['expenses'], handovers: ['cashHandover'], tills: ['tills'], suppliers: ['suppliers'], bills: ['suppliers'], assets: ['assets'], funders: ['capital'], loans: ['capital'], capital: ['capital'],
    attendance: ['attendance'], rota: ['attendance'], leaves: ['leave'], payroll: ['payroll'], staff: ['attendance', 'leave', 'payroll'], reminders: ['reminders'],
    tables: ['tables'], areas: ['tables'], reservations: ['reservations'], menu: ['tables', 'payFirst', 'qrOrders'], tabs: ['tables', 'payFirst', 'qrOrders'], rorders: ['tables', 'payFirst', 'qrOrders'] };
  // records hidden entirely when their feature is off (the core ones — items, stock, sales — are still needed to compute stock)
  const HIDDEN_WHEN_OFF = ['cargo', 'orders', 'promos', 'audits', 'transfers', 'expenses', 'handovers', 'tills', 'suppliers', 'bills', 'assets', 'funders', 'loans', 'capital', 'attendance', 'rota', 'leaves', 'payroll', 'staff', 'reminders', 'reservations'];
  /** permissions after the plan: a permission whose feature is off is false */
  function permsWithFeatures(perms, features) { const out = Object.assign({}, perms); Object.keys(out).forEach((p) => { if (out[p] && !permFeatureOn(features, p)) out[p] = false; }); return out; }

  /* ---------- online shop address: /s/<slug>, made from the store name, unique across Aahsso ---------- */
  const SHOP_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
  const RESERVED_SLUGS = ['admin', 'api', 'app', 'www', 'aahsso', 'kargo', 'shop', 'shops', 'store', 'stores', 'login', 'signup', 'register', 'help', 'support', 'settings', 'orders', 'static', 'assets', 'new', 'test', 'demo'];
  /** "Mama's Beauté & Co" → "mamas-beaute-and-co" */
  function shopSlugify(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  }
  /** Why a shop address can't be used ('' when fine). */
  function shopSlugError(s) {
    if (!s) return 'Type an address for your shop';
    if (s.length < 3) return 'Use at least 3 letters or numbers';
    if (!SHOP_SLUG_RE.test(s)) return 'Use only letters, numbers and dashes (3 to 40)';
    if (RESERVED_SLUGS.includes(s)) return 'This address is reserved — choose another';
    return '';
  }

  /* ---------- public shop (clients order and type their own details) ---------- */
  /** What clients may see: items in stock with a price. Never costs; exact stock only when few are left. */
  /** Bar & Resto: a kitchen ingredient (bought to cook with) stays in the kitchen — never sold on its own, never on the menu as itself.
   *  From the ingredients list, or marked by hand; `kitchen: false` makes an ingredient sellable again. */
  const kitchenOnly = (p) => !!p && (p.kitchen === false ? false : !!(p.kitchen || p.ingredient));
  /** An item's photos, the cover first (the one lists, the till and the shop card show). Older items: their one photo. */
  const MAX_PHOTOS = 8;
  const imagesOf = (p) => !p ? [] : [p.image].concat(Array.isArray(p.images) ? p.images : []).filter((x, i, a) => x && typeof x === 'string' && a.indexOf(x) === i).slice(0, MAX_PHOTOS);
  /** Online orders not yet paid (new, or priced and waiting for the customer) hold their items: still on the shelf,
   *  but nobody else can buy them. Stock only goes down when the order is paid and becomes a sale; rejecting it frees them.
   *  Returns { productId: units held }; exceptId leaves one order out (the sale made from it uses its own units). */
  const ORDER_HOLDS = ['new', 'quoted'];
  function orderHolds(raw, exceptId) {
    const h = {};
    (raw.orders || []).forEach((o) => {
      if (!o || o.id === exceptId || !ORDER_HOLDS.includes(o.status) || o.saleId) return;
      ((o.quote && o.quote.lines) || o.lines || []).forEach((l) => { const q = Math.max(0, num(l.qty)); if (l.productId && q) h[l.productId] = (h[l.productId] || 0) + q; });
    });
    return h;
  }
  /** units of a product anyone may still sell: in a warehouse or store, not for a client's order, not held by an online order */
  const freeUnits = (C, pid, holds) => { const x = C.prodX[pid]; return x ? Math.max(0, num(x.available) - num((holds || {})[pid])) : 0; };
  function shopCatalog(raw, C) {
    const added = {}; (raw.lots || []).forEach((l) => { const d = String(l.purchaseDate || ''); if (l.productId && d > (added[l.productId] || '')) added[l.productId] = d; }); // newest arrival first
    return (raw.products || []).filter((p) => !p.archived && !p.shopHidden && !kitchenOnly(p)).map((p) => {
      const x = C.prodX[p.id]; if (!x) return null;
      const available = Math.max(0, num(x.available) - num(x.held || 0));
      const price = x.promo ? num(x.promo.price) : num(x.priceMax);
      if (available <= 0 || price <= 0) return null;
      return { id: p.id, name: p.name, category: p.category || 'Other', subcategory: p.subcategory || '', condition: p.condition || 'New', unit: p.unit || '', size: sizeLabel(p) || '', price: Math.round(price), was: x.promo ? Math.round(num(x.priceMax)) : null, image: p.image || '', images: imagesOf(p), available, brand: p.brand || '', model: p.model || '', desc: String(p.shopDesc || '').slice(0, 1500), featured: !!p.shopFeatured, added: added[p.id] || '' };
    }).filter(Boolean).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }
  const publicItem = (i) => ({ id: i.id, name: i.name, category: i.category, subcategory: i.subcategory, condition: i.condition, unit: i.unit, size: i.size, price: i.price, was: i.was || null, image: i.image, images: (i.images || []).slice(0, MAX_PHOTOS), few: i.available <= 5 ? i.available : null,
    brand: i.brand || '', model: i.model || '', desc: i.desc || '', featured: !!i.featured, added: i.added || '' });
  /** Check an order sent from the public shop. Prices come from the catalogue, never from the client. */
  function validateShopOrder(body, catalog) {
    const b = body && typeof body === 'object' ? body : {};
    const c = b.customer || {};
    const name = cut(c.name, 80), phone = cut(c.phone, 30).replace(/[^\d+ ]/g, '');
    if (name.length < 2) return { error: 'Please type your name' };
    if (phone.replace(/\D/g, '').length < 8) return { error: 'Please type a phone number we can call or WhatsApp' };
    const items = Array.isArray(b.items) ? b.items : [];
    if (!items.length) return { error: 'Your basket is empty' };
    if (items.length > 50) return { error: 'Too many different items in one order' };
    const byId = new Map(catalog.map((i) => [i.id, i])); const lines = []; const seen = new Set();
    for (const it of items) {
      const p = byId.get(it && it.productId); const qty = Math.floor(num(it && it.qty));
      if (!p) return { error: 'An item in your basket is no longer available — please refresh the page' };
      if (qty < 1 || qty > 999) return { error: 'Check the quantity for ' + p.name };
      if (seen.has(p.id)) return { error: 'Duplicate item: ' + p.name }; seen.add(p.id);
      if (qty > p.available) return { error: 'Only ' + p.available + ' left of ' + p.name };
      lines.push({ productId: p.id, name: p.name, qty, unitPrice: p.price });
    }
    const delivery = cleanDelivery(Object.assign({}, b.delivery, { fee: 0, payer: 'client_us', status: 'to_send', trackingNo: '', sentAt: '', deliveredAt: '' })) || { mode: 'pickup' };
    if (delivery.mode === 'collect') {
      if (!delivery.recipientName || !delivery.recipientPhone) return { error: 'Please type the name and phone of the person who will collect' };
    } else if (delivery.mode !== 'pickup') {
      if (!delivery.destination) return { error: 'Please type the town / area to deliver to' };
      if (delivery.mode === 'agency' && !delivery.agency) return { error: 'Please type the travel agency name' };
      if (!delivery.recipientName) delivery.recipientName = name;
      if (!delivery.recipientPhone) delivery.recipientPhone = phone;
    }
    return { order: { customer: { name, phone, whatsapp: cut(c.whatsapp, 30).replace(/[^\d+ ]/g, '') || phone, city: cut(c.city, 60) }, lines, subtotal: lines.reduce((a, l) => a + l.qty * l.unitPrice, 0), delivery, note: cut(b.note, 500) } };
  }

  /** the tip on a sale, whichever way it was saved (older bar bills: a "Tip" line) */
  function saleTip(s) { const ln = (s.lines || []).filter((l) => l.productId === 'tip'); return ln.length ? ln.reduce((a, l) => a + num(l.qty) * num(l.unitPrice), 0) : Math.max(0, Math.round(num(s.tip))); }
  /* the business's social media pages (Settings → Business): a handle or a link → { k, label, handle, url } */
  const SOCIALS = [
    ['facebook', 'Facebook', 'https://facebook.com/', 'facebook.com'], ['instagram', 'Instagram', 'https://instagram.com/', 'instagram.com'], ['tiktok', 'TikTok', 'https://www.tiktok.com/@', 'tiktok.com'],
    ['youtube', 'YouTube', 'https://youtube.com/@', 'youtube.com'], ['x', 'X (Twitter)', 'https://x.com/', 'x.com|twitter.com'], ['website', 'Website', 'https://', ''],
  ];
  function socialLinks(st) {
    const so = (st && st.socials) || {}; const out = [];
    SOCIALS.forEach(([k, label, base, host]) => {
      let v = String(so[k] || '').trim(); if (!v) return;
      let url, handle;
      if (k === 'website') { url = /^https?:\/\//i.test(v) ? v : 'https://' + v; handle = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''); }
      else if (/^https?:\/\//i.test(v) || (host && new RegExp('^(www\\.|m\\.)?(' + host + ')/', 'i').test(v))) { url = /^https?:/i.test(v) ? v : 'https://' + v; handle = url.replace(/^https?:\/\/(www\.|m\.)?[^/]+\/?/i, '').replace(/[/?#].*$/, '').replace(/^@/, ''); handle = handle ? (k === 'facebook' ? handle : '@' + handle) : url.replace(/^https?:\/\//i, ''); }
      else { const h = v.replace(/^@/, '').replace(/\s+/g, ''); url = base + h; handle = k === 'facebook' ? h : '@' + h; }
      out.push({ k, label, handle, url });
    });
    return out;
  }
  function saleTotals(s) {
    const lines = s.lines || [];
    const subtotal = lines.reduce((a, l) => a + num(l.qty) * num(l.unitPrice), 0);
    const discount = Math.min(num(s.discount), subtotal);
    const total = subtotal - discount;
    const factor = subtotal > 0 ? total / subtotal : 1; // spreads discount across lines
    let returned = 0;
    lines.forEach((l) => (l.returns || []).forEach((r) => { returned += num(r.qty) * num(l.unitPrice) * factor; }));
    const net = total - returned;
    const paid = (s.payments || []).reduce((a, p) => a + num(p.amount), 0);
    const fees = paymentFees(s);
    // delivery fee the client owes us: separate from the sale amount (revenue), but part of what they must pay
    const deliveryFee = deliveryFeeDue(s);
    // a tip: paid on top of the bill for the person who served — not sales revenue (older bills kept it as a "Tip" line)
    const tip = lines.some((l) => l.productId === 'tip') ? 0 : Math.max(0, Math.round(num(s.tip)));
    const due = net + deliveryFee + tip;
    const balance = Math.round(due - paid);
    let status = s.status === 'cancelled' ? 'cancelled' : balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    return { subtotal, discount, total, factor, returned, net, deliveryFee, tip, due, paid, fees, balance, status, txnId: saleTxnId(s) };
  }

  /* ---------- prices that start on a date, for every branch or for one (Brocan) ----------
   * product.pricePlan = [{ id, from: 'YYYY-MM-DD', loc: '' (every branch) | branch id, max, min, high, ws, note, by, at }]
   * The latest change that has started and covers the branch gives the price; before any, the item's own price.
   * Sales already made keep the price they were sold at. */
  function priceEntryAt(p, loc, day) {
    let best = null;
    ((p && p.pricePlan) || []).forEach((e) => {
      if (!e || !(num(e.max) > 0) || !e.from || e.from > day || (e.loc && e.loc !== loc)) return;
      if (!best || e.from > best.from || (e.from === best.from && String(e.at || '') >= String(best.at || ''))) best = e;
    });
    return best;
  }
  /** the item with the prices in force at a branch on a day */
  function pricedAt(p, loc, day) {
    const e = priceEntryAt(p, loc, day); if (!e) return p;
    return Object.assign({}, p, { priceMax: num(e.max), priceMin: num(e.min) || null, priceHigh: num(e.high) || null, priceWholesale: num(e.ws) || null });
  }
  const PRICE_BASE = ['priceMax', 'priceMin', 'priceHigh', 'priceWholesale', 'markup', 'minMarkup'];
  /** the item's own price was changed (now, everywhere): changes already started are over; the ones still to come stay */
  function settlePricePlan(next, prev, day) {
    if (!prev || !(next.pricePlan || []).length) return next;
    if (JSON.stringify(next.pricePlan) !== JSON.stringify(prev.pricePlan || [])) return next;
    if (PRICE_BASE.every((k) => num(next[k]) === num(prev[k]))) return next;
    return Object.assign({}, next, { pricePlan: next.pricePlan.filter((e) => e.from > day) });
  }
  function pricePlanCheck(list) {
    if (list === undefined || list === null) return ''; if (!Array.isArray(list) || list.length > 200) return 'Too many planned prices';
    for (const e of list) {
      if (!e || !/^\d{4}-\d{2}-\d{2}$/.test(String(e.from || ''))) return 'Choose the day the price starts';
      if (!(num(e.max) > 0)) return 'Type the selling price';
      if (num(e.min) < 0 || num(e.high) < 0 || num(e.ws) < 0) return 'Prices cannot be negative';
      if (num(e.min) > num(e.max)) return 'The lowest price cannot be above the selling price';
      if (num(e.high) && num(e.high) < num(e.max)) return 'The highest price cannot be under the selling price';
      if (num(e.ws) > num(e.max)) return 'The wholesale price cannot be above the selling price';
    }
    return '';
  }

  /** where the units of a purchase line entered stock: { branch: units }. A container can be shared between branches when
   *  it is received (lot.split = { branch: units }); the rest goes where the container was unloaded. */
  function lotPlaces(l, received, home) {
    const out = {}; let left = Math.max(0, num(received));
    Object.entries((l && l.split) || {}).forEach(([k, q]) => { if (k === home) return; const t = Math.max(0, Math.min(left, num(q))); if (t > 0) { out[k] = t; left = Math.round((left - t) * 1e6) / 1e6; } });
    if (left > 0 || !Object.keys(out).length) out[home] = left; return out;
  }

  /** Everything derived from raw collections. raw._priceLoc / raw._priceDate: the branch and day prices are for
   *  (without a branch: only price changes made for every branch; without a day: today). */
  function computeAll(raw) {
    const S = Object.assign({}, DEFAULT_SETTINGS, raw.settings || {});
    const fxDef = num(S.fxRate) || 600;
    const rate = (cur, sh, date) => rateOf(S, cur, sh, date);
    const products = raw.products || [], lots = raw.lots || [], shipments = raw.shipments || [];
    const sales = raw.sales || [], adjustments = raw.adjustments || [], transfers = raw.transfers || [];
    const prodById = {}, shipById = {}, lotById = {};
    products.forEach((p) => (prodById[p.id] = p));
    shipments.forEach((s) => (shipById[s.id] = s));
    lots.forEach((l) => (lotById[l.id] = l));

    const lotX = {}, shipX = {}, prodX = {}, saleX = {};
    lots.forEach((l) => {
      const sh = l.shipmentId && shipById[l.shipmentId];
      const fx = num(l.fxRate) || rate(l.currency || 'USD', sh, l.purchaseDate || l.date || '');
      const unitX = num(l.unitCost) * fx;
      const regX = num(l.regularPrice) * fx;
      const taxX = num(l.unitTax) * fx; // purchase tax share per unit
      const paidX = unitX + taxX;
      let stage;
      if (sh) stage = sh.status === 'received' || sh.status === 'closed' ? 'warehouse' : 'transit';
      else stage = l.sourceType === 'Local (Cameroon)' || l.inWarehouse ? 'warehouse' : 'us';
      const received = Math.max(0, num(l.qty) - num(l.recvMissing) - num(l.recvDamaged));
      const home = l.locationId || (sh && sh.locationId) || 'main';
      lotX[l.id] = { unitX, taxX, paidX, regX, fx, stage, received, home, locDelta: {}, alloc: 0, out: 0, adj: 0, sold: 0, revenue: 0, cogs: 0 };
    });

    const isVeh = (l) => (prodById[l.productId] || {}).category === 'Vehicles';
    shipments.forEach((sh) => {
      const ls = lots.filter((l) => l.shipmentId === sh.id);
      const fx = rate('USD', sh);
      const val = (l) => lotX[l.id].unitX * num(l.qty);
      let costsX = 0, unalloc = 0, usX = 0, cmX = 0;
      (sh.costs || []).forEach((c) => {
        const amt = num(c.amount) * rate(c.currency || 'USD', sh);
        costsX += amt;
        if (c.side === 'US') usX += amt; else cmX += amt;
        let t = ls;
        if (c.appliesTo === 'goods') t = ls.filter((l) => !isVeh(l));
        else if (c.appliesTo === 'vehicles') t = ls.filter(isVeh);
        else if (c.appliesTo && c.appliesTo !== 'all') t = ls.filter((l) => l.id === c.appliesTo);
        if (!t.length) { unalloc += amt; return; }
        const tv = t.reduce((a, l) => a + val(l), 0), tq = t.reduce((a, l) => a + num(l.qty), 0);
        t.forEach((l) => { lotX[l.id].alloc += tv > 0 ? (amt * val(l)) / tv : tq > 0 ? (amt * num(l.qty)) / tq : 0; });
      });
      const goodsX = ls.reduce((a, l) => a + lotX[l.id].paidX * num(l.qty), 0);
      const regularX = ls.reduce((a, l) => a + lotX[l.id].regX * num(l.qty), 0);
      shipX[sh.id] = { fx, costsX, usX, cmX, unalloc, goodsX, regularX, landedX: goodsX + costsX - unalloc, lotIds: ls.map((l) => l.id),
        units: ls.reduce((a, l) => a + num(l.qty), 0), unitsSold: 0, revenue: 0, cogs: 0, lossX: 0, stockX: 0 };
    });
    lots.forEach((l) => { const x = lotX[l.id], q = num(l.qty); x.landedUnit = x.paidX + (q > 0 ? x.alloc / q : 0); });
    // the cost of a sold unit is fixed when it is sold: the sale keeps it (alloc.cost, set by the server). Older sales
    // without it use the cost the purchase had on the sale's day (its change log), so later edits never move past profit.
    const costOf = (a, when) => (a && a.cost != null && a.cost !== '' && isFinite(a.cost) ? num(a.cost) : lotCostAt(lotById[a.lotId], lotX[a.lotId], when));
    const saleWhen = (s) => s.createdAt || s.date || '';
    const retCost = (ln, a, when) => { const o = (ln.alloc || []).find((b) => b.lotId === a.lotId); return costOf(o || a, when); };

    const mv = (x, loc, q) => { x.locDelta[loc] = (x.locDelta[loc] || 0) + q; };
    sales.forEach((s) => {
      const t = saleTotals(s);
      let cogs = 0; const sloc = s.locationId || 'main'; const when = saleWhen(s);
      if (t.status !== 'cancelled') {
        (s.lines || []).forEach((ln) => {
          let netUnit = num(ln.unitPrice) * t.factor;
          if (ln.menuId) { const lineCost = (ln.alloc || []).reduce((c, a) => c + (lotX[a.lotId] ? num(a.qty) * costOf(a, when) : 0), 0); const lineRev = netUnit * num(ln.qty); const q = (ln.alloc || []).reduce((c, a) => c + num(a.qty), 0); netUnit = 0; (ln.alloc || []).forEach((a) => { const x = lotX[a.lotId]; if (!x) return; const share = lineCost > 0 ? num(a.qty) * costOf(a, when) / lineCost : q > 0 ? num(a.qty) / q : 0; x.revenue += lineRev * share; }); }
          (ln.alloc || []).forEach((a) => {
            const x = lotX[a.lotId]; if (!x) return; const uc = costOf(a, when);
            x.out += num(a.qty); mv(x, sloc, -num(a.qty)); x.sold += num(a.qty); x.revenue += num(a.qty) * netUnit;
            x.cogs += num(a.qty) * uc; cogs += num(a.qty) * uc;
          });
          (ln.returns || []).forEach((r) => (r.alloc || []).forEach((a) => {
            const x = lotX[a.lotId]; if (!x) return;
            x.sold -= num(a.qty); x.revenue -= num(a.qty) * netUnit;
            if (r.restock) { const uc = retCost(ln, a, when); x.out -= num(a.qty); mv(x, sloc, num(a.qty)); x.cogs -= num(a.qty) * uc; cogs -= num(a.qty) * uc; }
          }));
        });
      }
      saleX[s.id] = Object.assign(t, { cogs, profit: t.status === 'cancelled' ? 0 : t.net - cogs });
    });

    adjustments.forEach((a) => { const x = lotX[a.lotId]; if (x) { x.adj += num(a.qty); mv(x, a.locationId || x.home, num(a.qty)); } });
    transfers.forEach((tr) => {
      if (tr.status === 'cancelled' || tr.status === 'requested') return; const moving = tr.status === 'in_transit'; const from = tr.from || 'main', to = tr.to || 'main';
      if (!tr.gaps) { (tr.lines || []).forEach((ln) => (ln.alloc || []).forEach((a) => { const x = lotX[a.lotId]; if (!x) return; mv(x, from, -num(a.qty)); if (moving) x.moving = (x.moving || 0) + num(a.qty); else mv(x, to, num(a.qty)); })); return; }
      // open gaps: what was sent leaves the sender; only what was counted enters the receiver. A shortfall still open
      // belongs to no branch (like goods on the way); once settled it is a loss. Extra units counted are found stock.
      (tr.lines || []).forEach((ln) => {
        const L = trLine(ln); const al = (ln.alloc || []).filter((a) => lotX[a.lotId]); let left = moving ? 0 : Math.max(0, L.got || 0);
        al.forEach((a) => { const x = lotX[a.lotId]; const q = num(a.qty); mv(x, from, -q); if (moving) { x.moving = (x.moving || 0) + q; return; }
          const give = Math.min(q, left); left -= give; if (give) mv(x, to, give); const short = q - give;
          if (short > 0) { if (ln.settled) x.adj -= short; else x.gap = (x.gap || 0) + short; } });
        if (!moving && left > 0 && al.length) { const x = lotX[al[al.length - 1].lotId]; x.adj += left; mv(x, to, left); }
      });
    });

    products.forEach((p) => (prodX[p.id] = { held: 0, heldBy: [], moving: 0, gap: 0, byLoc: {}, reserved: 0, reservedLots: [], available: 0, transit: 0, us: 0, costSum: 0, costQty: 0, allSum: 0, allQty: 0, nextExpiry: null, lotIds: [], sold: 0, revenue: 0, cogs: 0, lossX: 0 }));
    lots.forEach((l) => {
      const x = lotX[l.id];
      const phys = x.received - x.out + x.adj;
      x.reservedFor = l.reservedFor || '';
      x.available = x.stage === 'warehouse' ? phys : 0;
      x.byLoc = {};
      if (x.stage === 'warehouse') { x.byLoc = lotPlaces(l, x.received, x.home); Object.keys(x.locDelta).forEach((k) => (x.byLoc[k] = (x.byLoc[k] || 0) + x.locDelta[k])); if (!x.reservedFor) x.available = phys - (x.moving || 0) - (x.gap || 0); }
      x.clientAvail = x.reservedFor ? phys : 0; // client orders can be sold (deposits) even while at sea
      x.lossX = (num(l.qty) - x.received) * x.landedUnit + (x.adj < 0 ? -x.adj * x.landedUnit : 0);
      const px = prodX[l.productId];
      if (px) {
        px.lotIds.push(l.id);
        if (x.reservedFor) { px.reserved += Math.max(0, x.clientAvail); if (x.clientAvail > 0) px.reservedLots.push(l.id); }
        else if (x.stage === 'warehouse') {
          const av = Math.max(0, x.available);
          px.available += av;
          Object.keys(x.byLoc).forEach((k) => (px.byLoc[k] = (px.byLoc[k] || 0) + Math.max(0, x.byLoc[k])));
          px.moving += x.moving || 0; px.gap += x.gap || 0;
          // sold more than we had (two phones offline, a wrong count…) — must be investigated
          const negLoc = Object.values(x.byLoc).reduce((a, v) => a + Math.min(0, v), 0);
          px.oversold = (px.oversold || 0) + Math.max(-Math.min(0, x.available), -negLoc);
          if (av > 0) { px.costSum += x.landedUnit * av; px.costQty += av; if (l.expiry && (!px.nextExpiry || l.expiry < px.nextExpiry)) px.nextExpiry = l.expiry; }
        } else if (x.stage === 'transit') px.transit += num(l.qty); else px.us += num(l.qty);
        px.allSum += x.landedUnit * num(l.qty); px.allQty += num(l.qty);
        px.sold += x.sold; px.revenue += x.revenue; px.cogs += x.cogs; px.lossX += x.lossX;
      }
      const sx = l.shipmentId && shipX[l.shipmentId];
      if (sx) { sx.unitsSold += x.sold; sx.revenue += x.revenue; sx.cogs += x.cogs; sx.lossX += x.lossX; sx.stockX += Math.max(0, x.available) * x.landedUnit; }
    });
    // online orders not paid yet: their items are held (still counted in stock, not free to sell)
    (raw.orders || []).forEach((o) => { if (!o || !ORDER_HOLDS.includes(o.status) || o.saleId) return; ((o.quote && o.quote.lines) || o.lines || []).forEach((l) => { const px = prodX[l.productId]; const q = Math.max(0, num(l.qty)); if (!px || !q) return; px.held += q; px.heldBy.push({ orderId: o.id, no: o.no || '', qty: q }); }); });
    // Bar & Resto: a ticket marked served has left the shelf, even before its bill is paid (paying then records it, never twice)
    Object.entries(servedUnpaid(raw)).forEach(([pid, byLoc]) => {
      const px = prodX[pid]; if (!px) return;
      Object.entries(byLoc).forEach(([loc, q]) => {
        px.inService = (px.inService || 0) + q; px.byLoc[loc] = (px.byLoc[loc] || 0) - q;
        const was = px.available; px.available = Math.max(0, was - q); if (q > was) px.oversold = (px.oversold || 0) + (q - Math.max(0, was));
      });
    });
    const priceLoc = raw._priceLoc || '', priceDay = raw._priceDate || localDay();
    products.forEach((p0) => {
      const p = pricedAt(p0, priceLoc, priceDay); const px = prodX[p.id];
      px.avgCost = px.costQty > 0 ? px.costSum / px.costQty : px.allQty > 0 ? px.allSum / px.allQty : 0;
      const sp = sellingPrices(p, px.avgCost, S);
      px.markup = sp.markup; px.priceMax = sp.max; px.priceMin = sp.min; px.priceWholesale = sp.ws;
      px.priceManual = num(p.priceMax) > 0; px.priceHigh = num(p.priceHigh);
      px.bulkQty = num(p.bulkQty) || num(S.bulkQty) || 0;
      px.stockValue = px.available * px.avgCost;
      px.retailValue = px.available * px.priceMax;
      px.profit = px.revenue - px.cogs;
    });
    // running promotions: the best (lowest) promo price per item
    const live = (raw.promos || []).filter((pr) => promoActive(pr));
    products.forEach((p) => {
      const px = prodX[p.id]; let best = null;
      live.forEach((pr) => { if (!promoCovers(pr, p)) return; const price = promoPriceOf(pr, px.priceMax, S); if (price < px.priceMax && (!best || price < best.price)) best = { id: pr.id, name: pr.name || 'Promotion', price, type: pr.type, value: num(pr.value), end: pr.end || '' }; });
      px.promo = best;
    });
    return { S, prodById, shipById, lotById, lotX, shipX, prodX, saleX, costOf, saleWhen };
  }

  /** Bar & Resto: stock served on open bills and not paid yet, per product and location: {productId: {loc: qty}}.
   *  Served = the ticket is marked served; paid = the menu items on the bill's sales (they took their stock at payment). */
  function servedUnpaid(raw) {
    const out = {}; const open = (raw.tabs || []).filter((t) => t.status === 'open'); if (!open.length) return out;
    const menu = new Map((raw.menu || []).map((m) => [m.id, m])); const sales = new Map((raw.sales || []).map((s) => [s.id, s]));
    open.forEach((tab) => {
      const served = {}, loc = {};
      (raw.rorders || []).forEach((o) => { if (o.tabId !== tab.id) return; orderOuts(o, raw.settings).forEach((g) => g.lines.forEach((l) => { served[l.menuId] = (served[l.menuId] || 0) + num(l.qty); loc[l.menuId] = g.loc || loc[l.menuId]; })); });
      const paid = {}; (tab.saleIds || []).forEach((id) => { const s = sales.get(id); if (!s || s.status === 'cancelled') return; (s.lines || []).forEach((l) => { if (l.menuId) paid[l.menuId] = (paid[l.menuId] || 0) + num(l.qty); }); });
      (tab.returns || []).forEach((x) => { paid[x.menuId] = (paid[x.menuId] || 0) + num(x.qty); }); // handed back: not out on the table any more
      Object.entries(served).forEach(([mid, q]) => {
        const left = q - (paid[mid] || 0); const m = menu.get(mid); if (!(left > 0) || !m) return;
        const where = loc[mid] || tab.locationId || 'main';
        saleUses(m).forEach((u) => { if (!(num(u.qty) > 0)) return; const o = (out[u.productId] = out[u.productId] || {}); o[where] = (o[where] || 0) + num(u.qty) * left; });
      });
    });
    return out;
  }

  /**
   * Every movement of stock, oldest first, with the quantity before and after for its item (all locations together):
   *   purchase (+, when it reaches stock) · served (−, Bar & Resto tickets) · sale (−) · return (+, back to stock) ·
   *   wastage (−, a loss) · correction (±, stock count, found, missing in transfer) · transfer_out / transfer_in (between locations).
   * Bills of Bar & Resto tables are shown as their served tickets (the stock left when it was served), not again at payment.
   */
  function stockMovements(raw, C) {
    const rows = []; const lotById = new Map((raw.lots || []).map((l) => [l.id, l])); const prod = new Map((raw.products || []).map((p) => [p.id, p]));
    const ships = new Map((raw.shipments || []).map((s) => [s.id, s]));
    const at = (date, created) => { const d = String(date || '').slice(0, 10); const c = String(created || ''); return c && (!d || c.slice(0, 10) === d) ? { at: c, date: c.slice(0, 10), time: true } : { at: (d || c.slice(0, 10)) + 'T12:00:00.000Z', date: d || c.slice(0, 10), time: false }; };
    const push = (r) => { if (!(num(r.qty) > 0) || !prod.has(r.productId)) return; rows.push(r); };
    const landed = (lotId) => ((C.lotX[lotId] || {}).landedUnit || 0);
    // purchases: when they reach stock (straight away when bought locally, on arrival for a shipment)
    (raw.lots || []).forEach((l) => {
      const x = C.lotX[l.id]; if (!x || x.stage !== 'warehouse' || !(x.received > 0)) return; const sh = l.shipmentId && ships.get(l.shipmentId);
      const t = sh && sh.receivedAt ? at(sh.receivedAt, null) : at(l.purchaseDate, l.createdAt);
      Object.entries(lotPlaces(l, x.received, x.home || 'main')).forEach(([place, q]) => push(Object.assign({}, t, { id: 'lot:' + l.id + (place === (x.home || 'main') ? '' : ':' + place), type: 'purchase', dir: 1, productId: l.productId, qty: q, unitCost: x.landedUnit, loc: place, by: l.by || '', ref: [l.vendor, l.poNumber].filter(Boolean).join(' · '), refId: l.purchaseTxnId || '', notes: l.notes || '' })));
    });
    // sales (not Bar & Resto bills: those are their served tickets) and returns back to stock
    (raw.sales || []).forEach((s) => {
      if (s.status === 'cancelled') return; const t = at(s.date, s.createdAt); const loc = s.locationId || 'main';
      (s.lines || []).forEach((ln, li) => {
        const isBill = ln.menuId && s.tabId;
        const by = {}; (ln.alloc || []).forEach((a) => { const l = lotById.get(a.lotId); if (!l) return; const o = (by[l.productId] = by[l.productId] || { q: 0, c: 0 }); o.q += num(a.qty); o.c += num(a.qty) * (C.lotX[a.lotId] && C.costOf ? C.costOf(a, s.createdAt || s.date || '') : landed(a.lotId)); });
        if (!isBill) Object.entries(by).forEach(([pid, o]) => push(Object.assign({}, t, { id: 'sale:' + s.id + ':' + li + ':' + pid, type: 'sale', dir: -1, productId: pid, qty: o.q, unitCost: o.q ? o.c / o.q : 0, loc, by: s.createdBy || '', ref: [s.no ? 'Receipt ' + s.no : '', s.customerName].filter(Boolean).join(' · '), refId: s.id, notes: ln.menuId ? ln.name : '' })));
        (ln.returns || []).forEach((r, ri) => { if (!r.restock) return; const tr = at(r.date || s.date, r.at || r.createdAt); const rb = {}; (r.alloc || []).forEach((a) => { const l = lotById.get(a.lotId); if (l) rb[l.productId] = (rb[l.productId] || 0) + num(a.qty); });
          Object.entries(rb).forEach(([pid, q]) => push(Object.assign({}, tr, { id: 'ret:' + s.id + ':' + li + ':' + ri + ':' + pid, type: 'return', dir: 1, productId: pid, qty: q, unitCost: (C.prodX[pid] || {}).avgCost || 0, loc, by: r.by || '', ref: s.no ? 'Receipt ' + s.no : '', refId: s.id, notes: [r.reason, r.note].filter(Boolean).join(' · ') }))); });
      });
    });
    // Bar & Resto: served tickets take what their menu items use
    const menu = new Map((raw.menu || []).map((m) => [m.id, m])); const tabs = new Map((raw.tabs || []).map((t) => [t.id, t]));
    (raw.rorders || []).forEach((o) => orderOuts(o, raw.settings).forEach((g) => {
      const t = at(null, g.at); const tab = tabs.get(o.tabId) || {};
      const by = {}; g.lines.forEach((l) => { const m = menu.get(l.menuId); saleUses(m).forEach((u) => { if (num(u.qty) > 0) { const x = (by[u.productId] = by[u.productId] || { q: 0, what: [] }); x.q += num(u.qty) * num(l.qty); x.what.push(num(l.qty) + ' × ' + (l.name || m.name)); } }); });
      Object.entries(by).forEach(([pid, x]) => push(Object.assign({}, t, { id: g.key + ':' + o.id + ':' + pid, type: g.key === 'hand' ? 'handed' : 'served', dir: -1, productId: pid, qty: Math.round(x.q * 10000) / 10000, unitCost: (C.prodX[pid] || {}).avgCost || 0, loc: g.loc || tab.locationId || 'main', by: g.by, ref: [o.tableLabel ? (o.tableLabel === 'Counter' ? 'Counter' : 'Table ' + o.tableLabel) : '', orderNoText(o) ? 'order ' + orderNoText(o) : ''].filter(Boolean).join(' · '), refId: o.id, notes: x.what.join(', '), bill: o.paid || tab.status === 'paid' ? 'paid' : tab.status === 'open' ? 'open' : '' })));
    }));
    // Bar & Resto: items handed back on a bill come back in (an opened one then goes out again as a loss)
    (raw.tabs || []).forEach((tab) => (tab.returns || []).forEach((r) => {
      const m = menu.get(r.menuId); const t = at((r.at || '').slice(0, 10), r.at);
      saleUses(m).forEach((u) => { if (num(u.qty) > 0) push(Object.assign({}, t, { id: 'tret:' + tab.id + ':' + r.id + ':' + u.productId, type: 'return', dir: 1, productId: u.productId, qty: Math.round(num(u.qty) * num(r.qty) * 10000) / 10000, unitCost: (C.prodX[u.productId] || {}).avgCost || 0, loc: r.loc || tab.locationId || 'main', by: r.by || '', ref: 'Returned · ' + (tab.tableLabel || 'Counter'), refId: tab.id, notes: [r.opened ? 'Opened — loss' : 'Not opened — back on the shelf', r.reason, r.note].filter(Boolean).join(' · ') })); });
    }));
    // corrections and losses
    (raw.adjustments || []).forEach((a) => {
      const l = lotById.get(a.lotId); if (!l || !num(a.qty)) return; const t = at(a.date, a.createdAt); const out = num(a.qty) < 0;
      const cause = a.cause === 'kitchen' ? 'kitchen' : lossCauseOf(a); const loss = out && cause !== 'kitchen' && LOSS_CAUSES.some((c) => c.k === cause && (c.pick || c.loss));
      push(Object.assign(t, { id: 'adj:' + a.id, type: cause === 'kitchen' ? 'used' : loss ? 'wastage' : 'correction', dir: out ? -1 : 1, productId: a.productId || l.productId, qty: Math.abs(num(a.qty)), unitCost: landed(a.lotId), loc: a.locationId || (C.lotX[l.id] || {}).home || 'main', by: a.by || '', ref: cause === 'kitchen' ? a.reason || 'Used in the kitchen' : loss ? lossCause(cause).label : a.reason || (out ? 'Stock correction' : 'Found / extra'), refId: a.lossId || '', notes: a.notes || '' }));
    });
    // transfers between locations: out of one, into the other
    (raw.transfers || []).forEach((tr) => {
      if (tr.status === 'cancelled' || tr.status === 'requested') return; const by = {}; const inQ = {}; const gapNote = {};
      if (tr.gaps) (tr.lines || []).forEach((ln) => { const L = trLine(ln); by[ln.productId] = (by[ln.productId] || 0) + L.sent; if (L.got !== null) inQ[ln.productId] = (inQ[ln.productId] || 0) + L.got;
        if (L.gap) gapNote[ln.productId] = (L.gap < 0 ? 'Short ' + -L.gap : 'Extra ' + L.gap) + (L.open ? ' · to settle' : ln.settled ? ' · ' + (ln.cause || 'settled') : ''); });
      else (tr.lines || []).forEach((ln) => (ln.alloc || []).forEach((a) => { const l = lotById.get(a.lotId); if (l) by[l.productId] = (by[l.productId] || 0) + num(a.qty); }));
      const t0 = at(tr.date, tr.sentAt || tr.createdAt); const t1 = tr.status === 'in_transit' ? null : at(tr.receivedDate || tr.receivedAt || tr.date, tr.receivedAt || tr.createdAt);
      Object.entries(by).forEach(([pid, q0]) => { const q = q0; const qIn = tr.gaps ? inQ[pid] || 0 : q0;
        push(Object.assign({}, t0, { id: 'tro:' + tr.id + ':' + pid, type: 'transfer_out', dir: -1, productId: pid, qty: q, unitCost: (C.prodX[pid] || {}).avgCost || 0, loc: tr.from || 'main', to: tr.to || 'main', by: tr.by || tr.createdBy || '', ref: tr.no ? 'Transfer ' + tr.no : 'Transfer', refId: tr.id, notes: tr.notes || '' }));
        if (t1 && qIn > 0) push(Object.assign({}, t1, { id: 'tri:' + tr.id + ':' + pid, type: 'transfer_in', dir: 1, productId: pid, qty: qIn, unitCost: (C.prodX[pid] || {}).avgCost || 0, loc: tr.to || 'main', from: tr.from || 'main', by: tr.receivedBy || tr.by || '', ref: tr.no ? 'Transfer ' + tr.no : 'Transfer', refId: tr.id, notes: [gapNote[pid], tr.notes].filter(Boolean).join(' · ') }));
      });
    });
    // oldest first; then the running quantity of each item
    const ORDER = { purchase: 0, transfer_in: 1, return: 2, correction: 3, transfer_out: 4, served: 5, used: 6, sale: 7, wastage: 8 };
    rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : (ORDER[a.type] - ORDER[b.type]) || (a.id < b.id ? -1 : 1)));
    const bal = {}; rows.forEach((r) => { r.before = bal[r.productId] || 0; r.after = Math.round((r.before + r.dir * num(r.qty)) * 10000) / 10000; bal[r.productId] = r.after; r.value = num(r.qty) * num(r.unitCost); });
    return rows;
  }
  /** the venue's own clock (its time zone, Douala by default), whatever the phone's clock says: {tz, date, time, mins, weekday, city, zone} */
  function venueClock(S, d) {
    const tz = (S && S.timezone) || 'Africa/Douala'; d = d || new Date(); let p;
    try { p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(d).map((x) => [x.type, x.value])); }
    catch (e) { return tz === 'Africa/Douala' ? null : venueClock({ timezone: 'Africa/Douala' }, d); }
    let zone = ''; try { zone = (new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'short' }).formatToParts(d).find((x) => x.type === 'timeZoneName') || {}).value || ''; } catch (e) { }
    const hh = p.hour === '24' ? '00' : p.hour;
    return { tz, date: p.year + '-' + p.month + '-' + p.day, time: hh + ':' + p.minute, mins: +hh * 60 + +p.minute, weekday: p.weekday, city: tz.split('/').pop().replace(/_/g, ' '), zone };
  }
  /* ---------- Bar & Resto: delivery & pickup (orders from the public menu link) ----------
   * settings.takeaway = { on, delivery, pickup, fee, zones: 'Akwa: 1000\nBonapriso: 1500', minOrder, prepMins }
   * The order is a normal ticket on its own bill (tab source 'delivery' / 'pickup'); the delivery fee is a line on it. */
  function takeawayOf(S) {
    const t = (S && S.takeaway) || {}; const zones = String(t.zones || '').split('\n').map((l) => { const m = l.match(/^\s*(.+?)\s*[:=–-]\s*([\d\s.,]+)\s*$/); return m ? { name: m[1].trim().slice(0, 60), fee: Math.round(num(m[2].replace(/[\s.,]/g, ''))) } : null; }).filter(Boolean).slice(0, 40);
    const pay = [{ method: 'Cash', label: 'Cash' }].concat(momoAccountsFor(S, 'shop').filter((a) => /momo|orange/i.test(a.method || '')).map((a) => ({ method: a.method, number: a.number, label: a.label || '' })));
    return { on: !!t.on && (t.delivery !== false || t.pickup !== false), delivery: t.delivery !== false, pickup: t.pickup !== false, fee: Math.max(0, Math.round(num(t.fee))), zones, minOrder: Math.max(0, Math.round(num(t.minOrder))), prepMins: Math.max(5, Math.round(num(t.prepMins) || 30)), pay };
  }
  /** a delivery / pickup order from the public menu: who, where, when, how they pay. Returns { error } or { info, fee } */
  function validateTakeaway(b, cfg) {
    b = b || {}; const cut = (v, n) => String(v || '').trim().slice(0, n);
    const mode = b.mode === 'pickup' ? 'pickup' : b.mode === 'delivery' ? 'delivery' : '';
    if (!cfg.on || !mode || (mode === 'delivery' && !cfg.delivery) || (mode === 'pickup' && !cfg.pickup)) return { error: mode === 'delivery' ? 'Delivery is not available right now' : 'Pickup is not available right now' };
    if (cut(b.name, 60).length < 2) return { error: 'Please type your name' }; // delivery / pickup: we call you by name
    const phone = cut(b.phone, 30).replace(/[^\d+]/g, ''); if (phone.replace(/\D/g, '').length < 8) return { error: 'Type your phone number so we can call you' };
    const info = { mode, phone, when: /^\d{1,2}:\d{2}$/.test(String(b.when || '')) ? String(b.when) : 'asap' };
    let fee = 0;
    if (mode === 'delivery') {
      info.address = cut(b.address, 200); if (info.address.length < 4) return { error: 'Type where to deliver (area, street, a landmark)' };
      if (cfg.zones.length) { const z = cfg.zones.find((x) => x.name === b.zone); if (!z) return { error: 'Choose your area' }; info.zone = z.name; fee = z.fee; } else fee = cfg.fee;
    } else {
      info.who = b.who === 'other' ? 'other' : 'me';
      if (info.who === 'other') { info.byName = cut(b.byName, 60); info.byPhone = cut(b.byPhone, 30).replace(/[^\d+]/g, ''); if (info.byName.length < 2) return { error: 'Type the name of the person who will come' }; }
    }
    const pm = cfg.pay.find((p) => p.method === b.pay) || cfg.pay[0]; info.pay = pm.method;
    if (pm.method !== 'Cash') { info.payRef = cut(b.payRef, 40); info.payTo = pm.number || ''; }
    return { info, fee };
  }
  /** where a delivery / pickup order is, in the customer's words */
  function takeawayStage(o) {
    const d = (o && o.away) || {}; const dl = (o && o.dlv) || {};
    if (o.status === 'rejected') return { k: 'rejected', label: 'Not possible' };
    if (o.status === 'served') return d.mode === 'pickup' ? { k: 'done', label: 'Collected' } : { k: 'done', label: 'Delivered' };
    if (dl.stage === 'out') return { k: 'out', label: 'On the way' + (dl.rider ? ' with ' + dl.rider : '') };
    if (o.status === 'ready') return d.mode === 'pickup' ? { k: 'ready', label: 'Ready to collect' } : { k: 'ready', label: 'Ready' };
    if (o.status === 'accepted') return { k: 'prep', label: 'Being prepared' };
    return { k: 'new', label: 'Received' };
  }
  /** an order's number for people: one station "#004"; both "Bar #004 · Kitchen #002"; for one station's screen, its own number */
  function orderNoText(o, st) {
    const n = (o && o.nos) || {}; const ks = ['bar', 'kitchen'].filter((k) => n[k]);
    if (st) return n[st] ? '#' + n[st] : o && o.no ? '#' + o.no : '';
    if (!ks.length) return o && o.no ? '#' + o.no : '';
    if (ks.length === 1) return '#' + n[ks[0]];
    return ks.map((k) => (k === 'bar' ? 'Bar' : 'Kitchen') + ' #' + n[k]).join(' · ');
  }
  const MOVE_TYPES = [
    { k: 'purchase', label: 'Purchase', dir: 1 }, { k: 'served', label: 'Served', dir: -1 }, { k: 'sale', label: 'Sale', dir: -1 }, { k: 'return', label: 'Return (in)', dir: 1 },
    { k: 'used', label: 'Kitchen use', dir: -1 }, { k: 'wastage', label: 'Wastage / loss', dir: -1 }, { k: 'correction', label: 'Correction', dir: 0 }, { k: 'transfer_out', label: 'Transfer out', dir: -1 }, { k: 'transfer_in', label: 'Transfer in', dir: 1 },
  ];

  /** FIFO (earliest expiry first, then oldest purchase) allocation of qty for a product.
   *  extra: {lotId: qty} added back (e.g. the sale being edited). Returns alloc[] or null. */
  /** Units of a lot this customer may take: client-order lots only for their customer, other lots once in the warehouse. */
  function lotCap(C, l, customerId, loc) {
    const x = C.lotX[l.id]; if (!x) return 0;
    if (l.reservedFor) return l.reservedFor === customerId ? x.clientAvail : 0;
    if (x.stage !== 'warehouse') return 0;
    return loc ? (x.byLoc[loc] || 0) : x.available;
  }
  /** A purchase line's cost per unit (landed, base money) as it was at `when`: from its change log — the cost before
   *  the first change made after `when` — or today's cost when it has not changed since. */
  function lotCostAt(l, x, when) {
    if (!x) return 0; const log = (l && Array.isArray(l.costLog)) ? l.costLog : [];
    if (!log.length || !when) return x.landedUnit;
    const e = log.find((c) => c && c.before && c.before.landed != null && String(c.at || '') > String(when));
    return e ? num(e.before.landed) : x.landedUnit;
  }
  /** Was the money side of a purchase line changed (price paid, tax per unit or quantity)? */
  const lotCostChanged = (a, b) => num(a.unitCost) !== num(b.unitCost) || num(a.unitTax) !== num(b.unitTax) || num(a.qty) !== num(b.qty);

  /** Server, when a sale is saved: fix the cost of every unit it takes (alloc.cost). Units already in the saved sale
   *  keep the cost they had; new ones get today's cost. The client's own numbers are never trusted. */
  function stampSaleCosts(C, sale, old) {
    const cOk = (v) => v != null && v !== '' && isFinite(v);
    const was = {}; const oWhen = old ? old.createdAt || old.date || '' : '';
    ((old && old.lines) || []).forEach((l) => (l.alloc || []).forEach((a) => { const k = l.productId + '|' + a.lotId; if (was[k] != null) return; if (cOk(a.cost)) was[k] = num(a.cost); else if (C.lotX[a.lotId]) was[k] = lotCostAt(C.lotById[a.lotId], C.lotX[a.lotId], oWhen); }));
    (sale.lines || []).forEach((l) => {
      (l.alloc || []).forEach((a) => { const k = l.productId + '|' + a.lotId; const x = C.lotX[a.lotId]; const c = was[k] != null ? was[k] : x ? x.landedUnit : null; if (c == null) delete a.cost; else a.cost = Math.round(c * 10000) / 10000; });
      (l.returns || []).forEach((r) => (r.alloc || []).forEach((a) => delete a.cost)); // a return takes the cost of the sale line it comes from
    });
    return sale;
  }

  function allocate(C, lots, productId, qty, extra, customerId, loc) {
    extra = extra || {};
    const cands = lots.filter((l) => l.productId === productId && C.lotX[l.id])
      .map((l) => ({ l, av: lotCap(C, l, customerId, loc) + ((!l.reservedFor || l.reservedFor === customerId) ? num(extra[l.id]) : 0) }))
      .filter((c) => c.av > 0)
      .sort((a, b) => (!!b.l.reservedFor - !!a.l.reservedFor) || (a.l.expiry || '9999') < (b.l.expiry || '9999') ? -1 : (a.l.expiry || '9999') > (b.l.expiry || '9999') ? 1 : (a.l.purchaseDate || '') < (b.l.purchaseDate || '') ? -1 : 1);
    let need = num(qty); const out = [];
    for (const c of cands) { if (need <= 1e-9) break; const take = r3(Math.min(need, c.av)); if (take <= 0) continue; out.push({ lotId: c.l.id, qty: take }); need = Math.round((need - take) * 1e6) / 1e6; }
    return need > 1e-6 ? null : out;
  }

  /** Server/client check: does this sale fit in stock? Returns list of problems. */
  function validateSale(raw, sale) {
    const others = Object.assign({}, raw, { sales: (raw.sales || []).filter((s) => s.id !== sale.id) });
    const C = computeAll(others);
    const need = {};
    if (sale.status === 'cancelled') return [];
    (sale.lines || []).forEach((ln) => (ln.alloc || []).forEach((a) => { need[a.lotId] = (need[a.lotId] || 0) + num(a.qty); }));
    (sale.lines || []).forEach((ln) => (ln.returns || []).forEach((r) => r.restock && (r.alloc || []).forEach((a) => { need[a.lotId] = (need[a.lotId] || 0) - num(a.qty); })));
    const problems = [];
    const prodBy = new Map((raw.products || []).map((p) => [p.id, p]));
    (sale.lines || []).forEach((ln) => { const p = ln.productId && !ln.menuId && prodBy.get(ln.productId); if (p && kitchenOnly(p)) problems.push(p.name + ' is a kitchen ingredient — it is not sold. Sell the dish it goes into.'); });
    Object.keys(need).forEach((id) => {
      const x = C.lotX[id], l = C.lotById[id];
      if (!x) { problems.push('Unknown stock lot ' + id); return; }
      const cap = Math.max(0, lotCap(C, l, sale.customerId, sale.locationId || 'main'));
      if (need[id] > cap + 1e-9) problems.push((l.reservedFor && l.reservedFor !== sale.customerId ? 'Lot ' + id + ' is reserved for another customer' : 'Not enough stock for lot ' + id) + ' (need ' + need[id] + ', have ' + cap + ')');
    });
    // units held by online orders not paid yet can't be sold to someone else (the sale made from an order uses its own)
    const holds = orderHolds(raw, sale.orderId);
    if (Object.keys(holds).length) {
      const byP = {};
      Object.keys(need).forEach((id) => { const l = C.lotById[id]; if (l && !l.reservedFor && need[id] > 0) byP[l.productId] = (byP[l.productId] || 0) + need[id]; });
      Object.keys(byP).forEach((pid) => {
        if (!holds[pid]) return; const free = freeUnits(C, pid, holds);
        if (byP[pid] > free + 1e-9) { const p = prodBy.get(pid) || {}; const n3 = (v) => String(Math.round(v * 1000) / 1000); problems.push((p.name || 'An item') + ': ' + n3(holds[pid]) + ' reserved for online orders not paid yet · only ' + n3(free) + ' free to sell'); }
      });
    }
    return problems;
  }


  /* ---------------- roles & permissions ---------------- */
  const PERMS = [
    ['sell', 'Make sales', 'Sales'], ['salesAll', 'See everyone\'s sales (off = only their own)', 'Sales'],
    ['payments', 'Record payments & deposits', 'Sales'], ['discount', 'Give discounts / sell below minimum price', 'Sales'],
    ['returns', 'Process returns & refunds', 'Sales'], ['cancel', 'Cancel sales & delete payments', 'Sales'],
    ['orders', 'Handle online orders', 'Sales'], ['promos', 'Create promotions', 'Sales'],
    ['customers', 'Add & edit customers', 'Sales'], ['credit', 'Sell beyond a customer\'s credit limit', 'Sales'], ['reminders', 'Send payment reminders to customers', 'Sales'],
    ['stockView', 'See stock list', 'Stock'], ['stockEdit', 'Adjust stock, set prices, photos & labels', 'Stock'],
    ['purchases', 'Record purchases', 'Stock'], ['containers', 'Containers & shipping costs', 'Stock'], ['transfers', 'Move stock between branches', 'Stock'], ['audit', 'Do stock counts (inventory audit)', 'Stock'], ['lossReport', 'Report losses (theft, damage, pests…)', 'Stock'], ['allLocations', 'Work at all locations (off = only their own)', 'Stock'],
    ['costs', 'See costs, margins & profit', 'Money'], ['reports', 'See reports & analytics', 'Money'], ['expenses', 'Record expenses', 'Money'], ['handover', 'Confirm staff cash handovers', 'Money'], ['payroll', 'Payroll: salaries, advances & payslips', 'Money'], ['suppliers', 'Suppliers & bills to pay', 'Money'], ['assets', 'Business assets (equipment, vehicles…)', 'Money'], ['capital', 'Capital, owners\' shares & loans', 'Money'],
    ['tables', 'Set up areas, tables & QR codes', 'Bar & Resto'], ['menu', 'Edit the menu & mark items sold out', 'Bar & Resto'], ['serve', 'Take & serve table orders', 'Bar & Resto'],
    ['bills', 'Close table bills & take payment', 'Bar & Resto'], ['kds', 'Use the kitchen / bar screen', 'Bar & Resto'], ['reservations', 'Manage reservations', 'Bar & Resto'],
    ['approve', 'Approve risky actions for others on the spot (with a PIN)', 'Admin'], ['export', 'Download Excel & backups', 'Admin'], ['activity', 'See the activity log (who did what)', 'Admin'], ['settings', 'Change business settings', 'Admin'], ['team', 'Manage team & permissions', 'Admin'], ['hr', 'Staff: attendance, leave approval & employee files', 'Admin'],
  ];
  const ALL = PERMS.map((p) => p[0]);
  const ROLES = {
    owner: { label: 'Owner', perms: ALL },
    admin: { label: 'Admin', perms: ALL },
    manager: { label: 'Manager', perms: ALL.filter((p) => !['team', 'settings', 'payroll', 'capital'].includes(p)) },
    sales: { label: 'Sales rep', perms: ['sell', 'payments', 'returns', 'customers', 'stockView', 'orders', 'lossReport'] },
    viewer: { label: 'Viewer (read only)', perms: ['stockView', 'reports', 'salesAll', 'allLocations'] },
    rider: { label: 'Rider', perms: [] }, // Brocan: only their own deliveries, through /api/rider — never more, whatever is ticked
    // Bar & Resto
    resto_waiter: { label: 'Waiter', perms: ['serve', 'bills', 'sell', 'payments', 'customers', 'reservations'] },
    resto_cashier: { label: 'Cashier', perms: ['serve', 'bills', 'sell', 'payments', 'customers', 'salesAll', 'reservations', 'handover'] },
    resto_kitchen: { label: 'Kitchen / bartender', perms: ['kds', 'stockView', 'lossReport'] },
  };
  /** member: {role, perms:{perm: true|false overrides}, active} → {perm: bool} */
  /** Role list with the business's own edits (settings.roles) applied. Owner can never be restricted. */
  function rolesWith(custom) {
    const out = {}; Object.entries(ROLES).forEach(([k, r]) => (out[k] = { label: r.label, perms: r.perms.slice() }));
    // (a role's stockCap stays in settings.roles: see stockCapOf)
    Object.entries(custom || {}).forEach(([k, r]) => { if (k === 'owner' || k === 'rider' || !r) return; out[k] = { label: r.label || (out[k] || {}).label || k, perms: Array.isArray(r.perms) ? r.perms.filter((p) => ALL.includes(p)) : (out[k] || { perms: [] }).perms, custom: !ROLES[k], v: r.v, stockCap: r.stockCap }; });
    return out;
  }
  function permsFor(member, customRoles) {
    const out = {}; ALL.forEach((p) => (out[p] = false));
    if (!member || member.active === false || isRider(member)) return out;
    if (member.role === 'owner') { ALL.forEach((p) => (out[p] = true)); return out; }
    const R = rolesWith(customRoles);
    const r = R[member.role] || R.sales;
    r.perms.forEach((p) => (out[p] = true));
    if (r.custom !== undefined && !r.v) { // a role saved before 'orders' and 'promos' existed keeps what it could do
      if (out.sell || out.payments) out.orders = true;
      if (out.stockEdit) out.promos = true;
    }
    if (r.custom !== undefined && (r.v || 0) < 3 && (out.sell || out.stockView || out.stockEdit)) out.lossReport = true; // saved before loss reports existed
    if (r.custom !== undefined && (r.v || 0) < 3 && out.cancel && out.discount && out.returns) out.approve = true; // …and before manager approvals
    if (member.role !== 'owner' && member.perms) Object.keys(member.perms).forEach((p) => { if (p in out) out[p] = !!member.perms[p]; });
    return out;
  }

  /* ---------------- packs: buy and sell by the carton, keep stock in pieces ----------------
   * product.packs = [{ name: 'carton', size: 24, price: 30000 | null }]. Stock, sales and counts stay in pieces;
   * a sale line sold by the carton keeps qty in pieces and carries pack: { name, size, price }. */
  const PACK_NAMES = ['pack', 'box', 'case', 'carton', 'crate', 'bag', 'sack', 'bundle', 'dozen', 'set', 'tray', 'roll'];
  const packsOf = (p) => ((p && p.packs) || []).filter((k) => k && num(k.size) > 1).map((k) => ({ name: String(k.name || 'pack'), size: Math.floor(num(k.size)), price: num(k.price) > 0 ? num(k.price) : null })).sort((a, b) => b.size - a.size);
  const plural = (w, n) => n === 1 ? w : /(s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's';
  /** "5 cartons + 3 pieces" (largest pack), or '' when the item has no pack */
  function packText(p, n) {
    const pk = packsOf(p)[0]; n = Math.floor(num(n)); if (!pk || n < pk.size) return '';
    const full = Math.floor(n / pk.size), rest = n - full * pk.size; const u = (p && p.unit && p.unit !== 'unit') ? p.unit : 'piece';
    return full + ' ' + plural(pk.name, full) + (rest ? ' + ' + rest + ' ' + plural(u, rest) : '');
  }
  /** a sale line, in words: "2 × carton of 24 @ 30,000" or "3 × 1,250" */
  const lineQtyText = (l, fmtN) => l.pack && l.pack.uom ? r3(num(l.qty) / num(l.pack.size)) + ' ' + uomPlural(l.pack.name, num(l.qty) / num(l.pack.size)) + ' @ ' + fmtN(num(l.unitPrice) * num(l.pack.size)) : l.pack && num(l.pack.size) > 1 ? (num(l.qty) / num(l.pack.size)) + ' × ' + l.pack.name + ' of ' + l.pack.size + ' @ ' + fmtN(num(l.unitPrice) * num(l.pack.size)) : l.qty + ' × ' + fmtN(l.unitPrice);

  /* ---------------- units of measure ---------------- */
  const SELL_UNITS = ['piece', 'pack', 'packet', 'box', 'case', 'carton', 'bottle', 'can', 'tin', 'jar', 'bag', 'sachet', 'cube', 'bunch', 'heap', 'tray', 'roll', 'pair', 'set', 'dozen', 'kg', 'lb', 'litre', 'gallon', 'metre', 'unit'];
  const SIZE_UNITS = {
    g: ['mass', 1], kg: ['mass', 1000], oz: ['mass', 28.349523125], lb: ['mass', 453.59237],
    mL: ['vol', 1], L: ['vol', 1000], 'fl oz': ['vol', 29.5735295625], gal: ['vol', 3785.411784],
    cm: ['len', 1], m: ['len', 100], in: ['len', 2.54], ft: ['len', 30.48],
    W: ['power', 1], 'inch (screen)': ['screen', 1], GB: ['data', 1], TB: ['data', 1000],
  };
  const r2 = (v) => Math.round(v * 100) / 100;
  /** Converts a size to the other measurement system. Returns '' if not applicable. */
  function convertSize(size, unit) {
    const v = num(size), u = SIZE_UNITS[unit]; if (!v || !u) return '';
    const base = v * u[1];
    if (u[0] === 'mass') return ['g', 'kg'].includes(unit) ? (base >= 453.6 ? r2(base / 453.59237) + ' lb' : r2(base / 28.349523125) + ' oz') : (base >= 1000 ? r2(base / 1000) + ' kg' : r2(base) + ' g');
    if (u[0] === 'vol') return ['mL', 'L'].includes(unit) ? (base >= 3785 ? r2(base / 3785.411784) + ' gal' : r2(base / 29.5735295625) + ' fl oz') : (base >= 1000 ? r2(base / 1000) + ' L' : r2(base) + ' mL');
    if (u[0] === 'len') return ['cm', 'm'].includes(unit) ? (base >= 30.48 ? r2(base / 30.48) + ' ft' : r2(base / 2.54) + ' in') : (base >= 100 ? r2(base / 100) + ' m' : r2(base) + ' cm');
    if (u[0] === 'screen') return r2(v * 2.54) + ' cm';
    return '';
  }
  /* ---------------- units of measure: what you buy and sell by ----------------
   * Settings → Units of measure lists the units (kg, g, cup, bag…), each with an optional size ("1 cup = 250 g").
   * kg, g, lb, oz, L, mL… are standard and always convert. An item counts its stock in its own unit (product.unit)
   * and can give its own size for any unit: product.unitEq = { cup: 0.3 } → 1 cup of THIS item = 0.3 of its unit.
   * product.unitPrices = { cup: 400 } fixes the price of one cup (else worked out from the item's price).
   * product.unitOff = ['g'] → not offered when selling. A sale line sold by another unit keeps qty in the item's
   * unit and carries pack: { name, size, price, uom: true } (size = item units in one of it). */
  const STD_UOM = { g: ['mass', 1], gram: ['mass', 1], grams: ['mass', 1], kg: ['mass', 1000], kilo: ['mass', 1000], lb: ['mass', 453.59237], oz: ['mass', 28.349523125], t: ['mass', 1e6], tonne: ['mass', 1e6],
    ml: ['vol', 1], cl: ['vol', 10], dl: ['vol', 100], l: ['vol', 1000], litre: ['vol', 1000], liter: ['vol', 1000], gallon: ['vol', 3785.411784], gal: ['vol', 3785.411784],
    piece: ['count', 1], pcs: ['count', 1], unit: ['count', 1], m: ['len', 100], metre: ['len', 100], meter: ['len', 100], cm: ['len', 1] };
  const DEFAULT_UNITS = [{ name: 'piece' }, { name: 'kg' }, { name: 'g' }, { name: 'litre' }, { name: 'mL' }, { name: 'cup', eq: 250, of: 'g' }, { name: 'bag', eq: 50, of: 'kg' }, { name: 'bucket', eq: 5, of: 'litre' },
    { name: 'tin' }, { name: 'heap' }, { name: 'bunch' }, { name: 'packet' }, { name: 'bottle' }, { name: 'carton' }, { name: 'metre' }];
  const uomKey = (n) => String(n || '').trim().toLowerCase();
  /** "3 cups", "2.5 kg" (short signs never take an s) */
  const uomPlural = (name, n) => (num(n) <= 1 || /^(kg|g|mg|lb|lbs|oz|ml|cl|dl|l|t|gal|m|cm|mm|pcs)$/i.test(String(name).trim()) ? name : /(s|x|ch|sh)$/.test(name) ? name + 'es' : name + 's');
  const unitsOf = (S) => (S && Array.isArray(S.units) && S.units.length ? S.units : DEFAULT_UNITS).filter((u) => u && uomKey(u.name));
  const isStdUnit = (n) => !!STD_UOM[uomKey(n)];
  /** [kind, amount in the kind's smallest unit] for one of this unit (standard, or sized in Settings), or null */
  function uomBase(name, S, depth) {
    const k = uomKey(name); if (STD_UOM[k]) return STD_UOM[k]; if ((depth || 0) > 4) return null;
    const u = unitsOf(S).find((x) => uomKey(x.name) === k); if (!u || !(num(u.eq) > 0) || !u.of) return null;
    const b = uomBase(u.of, S, (depth || 0) + 1); return b ? [b[0], b[1] * num(u.eq)] : null;
  }
  /** how many `to` in one `from` (for this item when given: its own sizes first), or null when they don't convert */
  function uomFactor(from, to, S, p) {
    if (!uomKey(from) || !uomKey(to)) return null; if (uomKey(from) === uomKey(to)) return 1;
    const plain = (f, t) => { const a = uomBase(f, S), b = uomBase(t, S); return a && b && a[0] === b[0] ? a[1] / b[1] : null; };
    const own = p && (p.unit || 'piece');
    if (own) { const eq = (u) => { const v = p.unitEq && p.unitEq[uomKey(u)]; return num(v) > 0 ? num(v) : null; };
      const toOwn = (u) => uomKey(u) === uomKey(own) ? 1 : eq(u) || plain(u, own); const a = toOwn(from), b = toOwn(to); if (a && b) return a / b; }
    return plain(from, to);
  }
  /** quantities in this unit can have decimals (2.5 kg) — weight / volume / length, or anything sized by weight… */
  const uomDecimal = (name, S) => { const b = uomBase(name, S); return !!b && b[0] !== 'count'; };
  const r3 = (v) => Math.round(num(v) * 1000) / 1000;
  /** the other units this item sells by: { name, size (item units in one), price | null, uom: true } */
  function uomsOf(p, S) {
    if (!p) return []; const own = p.unit || 'piece'; const off = new Set((p.unitOff || []).map(uomKey)); const out = []; const seen = new Set([uomKey(own)]);
    const measured = uomDecimal(own, S); const mine = Object.keys(p.unitEq || {}).filter((k) => num(p.unitEq[k]) > 0);
    const names = unitsOf(S).map((u) => u.name).filter((n) => measured || mine.includes(uomKey(n))).concat(mine);
    names.forEach((n) => { const k = uomKey(n); if (seen.has(k) || off.has(k)) return; seen.add(k); const size = uomFactor(n, own, S, p); if (!(size > 0)) return;
      const pr = p.unitPrices && num(p.unitPrices[k]) > 0 ? num(p.unitPrices[k]) : null; out.push({ name: (unitsOf(S).find((u) => uomKey(u.name) === k) || { name: n }).name, size, price: pr, uom: true }); });
    return out;
  }
  /** every way the item can be sold besides its own unit: cartons / crates (packs), then other units */
  const sellUnitsOf = (p, S) => { const pk = packsOf(p); const names = new Set(pk.map((k) => uomKey(k.name))); return pk.concat(uomsOf(p, S).filter((u) => !names.has(uomKey(u.name)))); };
  /** the price of one of `u` when not fixed: the item's price × size, rounded like your prices (small units: to 1) */
  const uomAutoPrice = (base, size, S) => { const raw = num(base) * num(size); const rt = num(S && S.roundTo) || 1; return raw >= rt * 10 ? Math.ceil(raw / rt - 1e-9) * rt : raw >= 1 ? Math.ceil(raw - 1e-9) : Math.round(raw * 100) / 100; };
  function sizeLabel(p) { if (!p || !num(p.size) || !p.sizeUnit) return ''; const c = convertSize(p.size, p.sizeUnit); return num(p.size) + ' ' + p.sizeUnit + (c ? ' (' + c + ')' : ''); }

  /* ---------------- analytics ---------------- */
  const dOf = (s) => String(s.date || s.createdAt || '').slice(0, 10);
  const localDate = (ds) => { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d); };
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const addDays = (ds, n) => { const d = localDate(ds); d.setDate(d.getDate() + n); return ymd(d); };
  const daysBetween = (a, b) => Math.round((localDate(b) - localDate(a)) / 864e5);

  /** Line-level sales facts (cancelled excluded). opts.sales lets callers pass a filtered list. */
  /** where an order came from: a 2-letter code on every sale (market data: which channel drives growth) */
  /* where a sale came from: the owner's own list (Settings > Order sources); these until they change it */
  const SRC_DEFAULTS = [{ code: 'WA', name: 'WhatsApp / DM', color: '#16a34a' }, { code: 'WI', name: 'Walk-in', color: '#2563eb' }, { code: 'RP', name: 'Repeat buyer', color: '#9333ea' },
    { code: 'ID', name: 'Instagram DM', color: '#db2777' }, { code: 'TT', name: 'TikTok', color: '#0f172a' }, { code: 'FB', name: 'Facebook', color: '#1d4ed8' }];
  const ORDER_SRC = SRC_DEFAULTS.map((x) => [x.code, x.name]);
  /** every source of the business (hidden ones too: old sales keep their name and colour) */
  const sourcesOf = (st) => (st && Array.isArray(st.orderSources) && st.orderSources.length ? st.orderSources : SRC_DEFAULTS);
  /** the ones offered on a new sale */
  const activeSources = (st) => sourcesOf(st).filter((x) => !x.off);
  const srcOf = (c, st) => sourcesOf(st).find((x) => x.code === c) || SRC_DEFAULTS.find((x) => x.code === c) || null;
  const srcName = (c, st) => (srcOf(c, st) || { name: c || '' }).name;
  /** a list the owner saves: '' when fine, else what to fix. used = codes already on sales (they keep their code) */
  function sourcesCheck(list, used) {
    const seen = new Set();
    for (const x of list) {
      const c = String(x.code || '');
      if (!/^[A-Z0-9]{1,4}$/.test(c)) return 'Each source needs a short code of 1 to 4 letters or numbers (e.g. TT)' + (c ? ': ' + c : '');
      if (!String(x.name || '').trim()) return 'Give ' + c + ' a name';
      if (seen.has(c)) return c + ' is used twice'; seen.add(c);
    }
    for (const c of used || []) if (c && !seen.has(c)) return c + ' is on sales already: hide it instead of removing it';
    if (!list.some((x) => !x.off)) return 'Keep at least one source shown';
    return '';
  }
  function saleFacts(raw, C, opts) {
    opts = opts || {}; const out = [];
    (opts.sales || raw.sales || []).forEach((s) => {
      const t = C.saleX[s.id]; if (!t || t.status === 'cancelled' || s.opening) return; // a debt from before the start is not a sale
      const date = dOf(s); if (opts.from && date < opts.from) return; if (opts.to && date > opts.to) return;
      const hour = s.createdAt ? new Date(s.createdAt).getHours() : null;
      (s.lines || []).forEach((ln) => {
        const rq = (ln.returns || []).reduce((a, r) => a + num(r.qty), 0);
        const q = num(ln.qty) - rq;
        let cogs = 0;
        const when = s.createdAt || s.date || ''; const cOf = (a) => (C.costOf ? C.costOf(a, when) : C.lotX[a.lotId].landedUnit);
        (ln.alloc || []).forEach((a) => { const x = C.lotX[a.lotId]; if (x) cogs += num(a.qty) * cOf(a); });
        (ln.returns || []).forEach((r) => r.restock && (r.alloc || []).forEach((a) => { const x = C.lotX[a.lotId]; if (x) cogs -= num(a.qty) * cOf((ln.alloc || []).find((b) => b.lotId === a.lotId) || a); }));
        const p = C.prodById[ln.productId] || {};
        const revenue = q * num(ln.unitPrice) * t.factor;
        const client = (ln.alloc || []).some((a) => (C.lotById[a.lotId] || {}).reservedFor);
        out.push({ client, saleId: s.id, src: s.orderSrc || '', date, hour, weekday: localDate(date).getDay(), sellerId: s.createdById || '', seller: s.createdBy || '', customerId: s.customerId || '', customer: s.customerName || '',
          productId: ln.productId, name: p.name || ln.name, category: p.category || ln.category || 'Other', subcategory: p.subcategory || '', qty: q, revenue, cogs, profit: revenue - cogs });
      });
    });
    return out;
  }
  /** Stock & categories for a period, item by item (like the workbook's Inventory sheet and its Category dashboard).
   *  Quantities come from the stock movements: opening = everything before `from`; in the period, purchases put in stock
   *  are "received", sales minus returns are "sold", the rest (losses, counts, transfers) is "other". Money from sale facts.
   *  opts: { from, to, loc, facts, highQty, highMargin } → { rows, cats, signals, totals } */
  function stockReport(raw, C, opts) {
    const o = opts || {}; const S = raw.settings || {}; const from = o.from || '0000-01-01', to = o.to || '9999-12-31';
    const hq = num(o.highQty) > 0 ? num(o.highQty) : 20, hm = o.highMargin != null && o.highMargin !== '' ? num(o.highMargin) : 30;
    const R = {}; const row = (pid) => (R[pid] = R[pid] || { opening: 0, received: 0, sold: 0, other: 0, revenue: 0, cogs: 0, profit: 0 });
    stockMovements(raw, C).forEach((m) => {
      if (o.loc && (m.loc || 'main') !== o.loc) return; if (m.date > to) return; const q = num(m.qty) * m.dir; const r = row(m.productId);
      if (m.date < from) { r.opening += q; return; }
      if (m.type === 'purchase') r.received += q; else if (m.type === 'sale' || m.type === 'return') r.sold -= q; else r.other += q;
    });
    (o.facts || []).forEach((f) => { if (f.productId === 'svc' || f.productId === 'tip') return; const r = row(f.productId); r.revenue += f.revenue; r.cogs += f.cogs; r.profit += f.profit; });
    const r1 = (v) => Math.round(v * 10000) / 10000;
    const rows = (raw.products || []).filter((p) => R[p.id] || (!p.archived && ((C.prodX[p.id] || {}).available > 0))).map((p) => {
      const r = row(p.id); const x = C.prodX[p.id] || {}; const closing = r1(r.opening + r.received - r.sold + r.other); const low = lowAt(p, S);
      const margin = r.revenue ? (r.profit / r.revenue) * 100 : 0; const base = r.opening + r.received; const turnover = base > 0 ? (r.sold / base) * 100 : 0;
      const hiS = r.sold >= hq, hiM = r.revenue > 0 && margin >= hm;
      return { productId: p.id, code: p.code || '', name: p.name, category: p.category || 'Other', opening: r1(r.opening), received: r1(r.received), sold: r1(r.sold), other: r1(r.other), closing,
        avgCost: x.avgCost || 0, stockValue: Math.max(0, closing) * (x.avgCost || 0), revenue: r.revenue, cogs: r.cogs, profit: r.profit, margin, turnover,
        status: closing <= 0 ? 'out' : closing <= low ? 'low' : 'ok', perf: hiS && hiM ? 'best' : hiS ? 'sales' : hiM ? 'margin' : r.sold <= 0 && closing > 0 ? 'none' : '' };
    });
    const cm = {}; rows.forEach((r) => { const c = (cm[r.category] = cm[r.category] || { category: r.category, items: 0, opening: 0, received: 0, sold: 0, other: 0, closing: 0, stockValue: 0, revenue: 0, cogs: 0, profit: 0 });
      c.items++; ['opening', 'received', 'sold', 'other', 'closing', 'stockValue', 'revenue', 'cogs', 'profit'].forEach((k) => (c[k] += r[k])); });
    const cats = Object.values(cm).map((c) => Object.assign(c, { margin: c.revenue ? (c.profit / c.revenue) * 100 : 0, turnover: c.opening + c.received > 0 ? (c.sold / (c.opening + c.received)) * 100 : 0 }))
      .sort((a, b) => b.revenue - a.revenue || b.sold - a.sold || a.category.localeCompare(b.category));
    const top = (k, ok) => { const l = cats.filter(ok || ((c) => c[k] > 0)); return l.length ? l.reduce((b, c) => (c[k] > b[k] ? c : b)) : null; };
    const signals = { turnover: top('turnover'), margin: top('margin', (c) => c.revenue > 0), profit: top('profit') };
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    const totals = { opening: sum('opening'), received: sum('received'), sold: sum('sold'), other: sum('other'), closing: sum('closing'), stockValue: sum('stockValue'), revenue: sum('revenue'), cogs: sum('cogs'), profit: sum('profit'),
      low: rows.filter((r) => r.status !== 'ok').length, best: rows.filter((r) => r.perf === 'best').length, highQty: hq, highMargin: hm };
    totals.margin = totals.revenue ? (totals.profit / totals.revenue) * 100 : 0; totals.turnover = totals.opening + totals.received > 0 ? (totals.sold / (totals.opening + totals.received)) * 100 : 0;
    return { rows, cats, signals, totals };
  }
  function groupBy(facts, keyFn, labelFn) {
    const m = {};
    facts.forEach((f) => { const k = keyFn(f); const o = (m[k] = m[k] || { key: k, label: labelFn ? labelFn(f) : k, qty: 0, revenue: 0, cogs: 0, profit: 0, sales: new Set() }); o.qty += f.qty; o.revenue += f.revenue; o.cogs += f.cogs; o.profit += f.profit; o.sales.add(f.saleId); });
    return Object.values(m).map((o) => Object.assign(o, { n: o.sales.size, margin: o.revenue ? (o.profit / o.revenue) * 100 : 0, sales: undefined }));
  }
  function summarize(facts) {
    const r = { revenue: 0, cogs: 0, profit: 0, qty: 0, n: new Set(facts.map((f) => f.saleId)).size };
    facts.forEach((f) => { r.revenue += f.revenue; r.cogs += f.cogs; r.profit += f.profit; r.qty += f.qty; });
    r.margin = r.revenue ? (r.profit / r.revenue) * 100 : 0; r.avgTicket = r.n ? r.revenue / r.n : 0; return r;
  }

  /** Inventory health per product: velocity, days of stock, movers classification. */
  function inventoryHealth(raw, C, today) {
    const facts30 = saleFacts(raw, C, { from: addDays(today, -29), to: today });
    const facts90 = saleFacts(raw, C, { from: addDays(today, -89), to: today });
    const allF = saleFacts(raw, C, {});
    const q30 = {}, q90 = {}, last = {};
    // client orders (bought for one customer) are not demand from the open market
    facts30.forEach((f) => { if (!f.client) q30[f.productId] = (q30[f.productId] || 0) + f.qty; });
    facts90.forEach((f) => { if (!f.client) q90[f.productId] = (q90[f.productId] || 0) + f.qty; });
    allF.forEach((f) => { if (!last[f.productId] || f.date > last[f.productId]) last[f.productId] = f.date; });
    return (raw.products || []).filter((p) => !p.archived).map((p) => {
      const x = C.prodX[p.id]; if (!x) return null;
      let firstIn = null;
      x.lotIds.forEach((id) => { const l = C.lotById[id], lx = C.lotX[id]; if (!l || lx.stage !== 'warehouse') return; const sh = l.shipmentId && C.shipById[l.shipmentId]; const d = (sh && (sh.receivedAt || sh.arrivedAt)) || l.purchaseDate; if (d && (!firstIn || d < firstIn)) firstIn = d; });
      const ageDays = firstIn ? Math.max(0, daysBetween(firstIn, today)) : 0;
      const window = Math.max(1, Math.min(30, ageDays || 30));
      const velocity = (q30[p.id] || 0) / window; // units per day
      const daysOfStock = velocity > 0 ? x.available / velocity : (x.available > 0 ? Infinity : 0);
      const sellThrough = x.sold + x.available > 0 ? (x.sold / (x.sold + x.available)) * 100 : 0;
      const daysSinceSale = last[p.id] ? daysBetween(last[p.id], today) : null;
      let status;
      if (x.available <= 0) status = x.transit + x.us > 0 ? 'incoming' : 'out';
      else if (ageDays < 7 && !q30[p.id]) status = 'new';
      else if (!last[p.id] && ageDays >= 45) status = 'dead';
      else if (velocity === 0) status = ageDays < 21 ? 'new' : 'slow';
      else if (daysOfStock <= 30) status = 'fast';
      else if (daysOfStock <= 90) status = 'steady';
      else status = 'slow';
      return { id: p.id, name: p.name, category: p.category || 'Other', subcategory: p.subcategory || '', available: x.available, incoming: x.transit + x.us,
        sold30: q30[p.id] || 0, sold90: q90[p.id] || 0, soldAll: x.sold, velocity, daysOfStock, sellThrough, lastSale: last[p.id] || null, daysSinceSale, ageDays,
        stockValue: x.stockValue, retailValue: x.retailValue, avgCost: x.avgCost, price: x.priceMax, unitProfit: x.priceMax - x.avgCost,
        margin: x.priceMax ? ((x.priceMax - x.avgCost) / x.priceMax) * 100 : 0, status };
    }).filter(Boolean);
  }

  /** Run-rate projections, container break-even and reorder suggestions. */
  function projections(raw, C, today, health) {
    health = health || inventoryHealth(raw, C, today);
    const f30 = summarize(saleFacts(raw, C, { from: addDays(today, -29), to: today }));
    const fPrev = summarize(saleFacts(raw, C, { from: addDays(today, -59), to: addDays(today, -30) }));
    const monthStart = today.slice(0, 8) + '01';
    const mtd = summarize(saleFacts(raw, C, { from: monthStart, to: today }));
    const d = localDate(today); const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); const left = dim - d.getDate();
    const firstSale = (raw.sales || []).reduce((m, s) => (!m || dOf(s) < m ? dOf(s) : m), null);
    const activeDays = firstSale ? Math.max(7, Math.min(30, daysBetween(firstSale, today) + 1)) : 30; // at least a week, so day-one numbers don't explode
    const dailyRev = f30.revenue / activeDays, dailyProfit = f30.profit / activeDays;
    const yStart = today.slice(0, 4) + '-01-01'; const ytd = summarize(saleFacts(raw, C, { from: yStart, to: today }));
    const daysLeftYear = daysBetween(today, today.slice(0, 4) + '-12-31');
    const stockRetail = health.reduce((a, h) => a + Math.max(0, h.available) * h.price, 0);
    const stockCost = health.reduce((a, h) => a + Math.max(0, h.available) * h.avgCost, 0);
    const containers = (raw.shipments || []).map((s) => {
      const x = C.shipX[s.id]; if (!x) return null;
      let rev30 = 0; const ids = new Set(x.lotIds);
      (raw.sales || []).forEach((sale) => { const t = C.saleX[sale.id]; const ds = dOf(sale); if (!t || t.status === 'cancelled' || ds < addDays(today, -29)) return; (sale.lines || []).forEach((ln) => (ln.alloc || []).forEach((a) => { if (ids.has(a.lotId)) rev30 += num(a.qty) * num(ln.unitPrice) * t.factor; })); });
      const need = Math.max(0, x.landedX - x.revenue); const perDay = rev30 / 30;
      return { id: s.id, name: s.name || s.containerNo || 'Container', landed: x.landedX, revenue: x.revenue, profit: x.revenue - x.cogs, recoveredPct: x.landedX ? (x.revenue / x.landedX) * 100 : 0,
        need, perDay, breakEvenDays: need <= 0 ? 0 : perDay > 0 ? Math.ceil(need / perDay) : null, stockX: x.stockX };
    }).filter(Boolean);
    const reorder = health.filter((h) => h.sold30 > 0 && h.daysOfStock < 75).map((h) => {
      const target = Math.ceil(h.velocity * 90); const suggest = Math.max(0, target - Math.max(0, h.available) - h.incoming);
      return Object.assign({}, h, { suggest, expectedProfit: suggest * Math.max(0, h.unitProfit), score: h.velocity * Math.max(0, h.unitProfit) });
    }).filter((h) => h.suggest > 0).sort((a, b) => b.score - a.score);
    return {
      last30: f30, prev30: fPrev, trendPct: fPrev.revenue ? ((f30.revenue - fPrev.revenue) / fPrev.revenue) * 100 : null,
      dailyRev, dailyProfit, mtd, projectedMonthRev: mtd.revenue + dailyRev * left, projectedMonthProfit: mtd.profit + dailyProfit * left,
      ytd, projectedYearRev: ytd.revenue + dailyRev * daysLeftYear, projectedYearProfit: ytd.profit + dailyProfit * daysLeftYear,
      stockRetail, stockCost, daysToSellStock: dailyRev > 0 ? Math.ceil(stockRetail / dailyRev) : null,
      containers, reorder, stockouts: health.filter((h) => h.available > 0 && h.velocity > 0 && h.daysOfStock <= 21).sort((a, b) => a.daysOfStock - b.daysOfStock),
    };
  }

  /** Local-currency value of 1 unit of `cur`. Purchases may be in $, € or any currency; sales & reports are always in the base currency. */
  function rateOf(S, cur, sh, date) {
    const base = S.currency || 'XAF'; if (!cur || cur === base) return 1;
    const shr = sh && ((sh.fxRates && num(sh.fxRates[cur])) || (cur === 'USD' && num(sh.fxRate)));
    if (shr) return shr;
    if (date) { const h = histRate(S, cur, date); if (h) return h; }
    const r = (S.fxRates && num(S.fxRates[cur])) || (cur === 'USD' && num(S.fxRate)) || (cur === 'EUR' && ['XAF', 'XOF'].includes(base) && 655.957);
    return r || 1;
  }
  /** Stock check for a transfer between locations. */
  function validateTransfer(raw, tr) {
    if (tr.status === 'cancelled' || tr.status === 'requested') return []; // a request moves nothing
    const C = computeAll(Object.assign({}, raw, { transfers: (raw.transfers || []).filter((t) => t.id !== tr.id) }));
    const need = {}; const problems = [];
    if ((tr.from || 'main') === (tr.to || 'main')) return ['From and to locations must be different'];
    (tr.lines || []).forEach((ln) => (ln.alloc || []).forEach((a) => (need[a.lotId] = (need[a.lotId] || 0) + num(a.qty))));
    Object.keys(need).forEach((id) => { const x = C.lotX[id], l = C.lotById[id]; const cap = x && l && !l.reservedFor && x.stage === 'warehouse' ? Math.max(0, x.byLoc[tr.from || 'main'] || 0) : 0; if (need[id] > cap + 1e-9) problems.push('Not enough stock at source for lot ' + id + ' (need ' + need[id] + ', have ' + cap + ')'); });
    return problems;
  }
  /** what a branch should ask another one for: what it sold per day (last 30 days), for `days` days, minus what it has,
   *  what is on the way to it and what it already asked for; only items the other branch has.
   *  → [{ productId, name, sold, perDay, here, coming, there, suggest }], the ones running out first */
  function requestSuggest(raw, C, loc, from, today, days) {
    days = days || 30; const since = addDays(today, -29); const sold = {}; let first = '';
    (raw.sales || []).forEach((s) => {
      if (s.status === 'cancelled' || s.opening || (s.locationId || 'main') !== loc) return; const d = String(s.date || s.createdAt || '').slice(0, 10); if (!first || d < first) first = d;
      if (d < since || d > today) return;
      (s.lines || []).forEach((l) => { const back = (l.returns || []).reduce((a, r) => a + num(r.qty), 0); sold[l.productId] = (sold[l.productId] || 0) + num(l.qty) - back; });
    });
    const span = first ? Math.max(7, Math.min(30, daysBetween(first, today) + 1)) : 30; const coming = {};
    (raw.transfers || []).forEach((t) => { if (t.to !== loc) return; if (t.status === 'requested') (t.lines || []).forEach((l) => (coming[l.productId] = (coming[l.productId] || 0) + num(l.reqQty))); else if (t.status === 'in_transit') (t.lines || []).forEach((l) => (coming[l.productId] = (coming[l.productId] || 0) + num(l.qty))); });
    return (raw.products || []).filter((p) => !p.archived && sold[p.id] > 0).map((p) => {
      const by = ((C.prodX || {})[p.id] || {}).byLoc || {}; const here = Math.max(0, num(by[loc])), there = Math.max(0, num(by[from])); const perDay = sold[p.id] / span; const c = coming[p.id] || 0;
      return { productId: p.id, name: p.name, sold: sold[p.id], perDay, here, coming: c, there, daysLeft: perDay > 0 ? here / perDay : 0, suggest: Math.floor(Math.min(there, Math.max(0, Math.ceil(perDay * days - 1e-9) - here - c))) };
    }).filter((x) => x.suggest > 0).sort((a, b) => a.daysLeft - b.daysLeft || b.sold - a.sold);
  }
  /** the day a transfer was sent and the day it was received, for the branch's stock ('' when not yet) */
  const trSentDay = (t) => String((t && t.date) || '').slice(0, 10);
  const trRecvDay = (t) => String((t && (t.receivedDate || t.receivedAt)) || '').slice(0, 10);

  /* ---------- advances: money customers left before choosing what to buy (Brocan) ----------
   * deposits = { id, no, customerId, customerName, date, amount, method, account, ref, locationId, by, refunds: [{id, date, amount, method}] }.
   * Held at the branch that received it until a sale there is paid with it (payment method 'Advance') or it is given back.
   * It is money received, not a sale: it is owed to the customer. opening: held before Aahsso (no money moves). */
  const advPay = (s) => (s.payments || []).filter((p) => p.method === ADVANCE);
  /** what came in, was used and was given back: opts { customerId, loc, from, to, notSale, notDeposit } */
  function advances(raw, opts) {
    const o = opts || {}; const r = { before: 0, received: 0, used: 0, refunded: 0, held: 0 }; const from = o.from || '', to = o.to || '9999-12-31';
    const add = (d, k, v) => { d = String(d || '').slice(0, 10); if (!v || d > to) return; const sg = k === 'received' ? 1 : -1; if (from && d < from) r.before += sg * v; else r[k] += v; r.held += sg * v; };
    (raw.deposits || []).forEach((d) => {
      if (!d || d.deleted || d.id === o.notDeposit || (o.customerId && d.customerId !== o.customerId) || (o.loc && (d.locationId || 'main') !== o.loc)) return;
      add(d.date, 'received', num(d.amount)); (d.refunds || []).forEach((x) => add(x.date, 'refunded', num(x.amount)));
    });
    (raw.sales || []).forEach((s) => {
      if (s.id === o.notSale || (o.customerId && s.customerId !== o.customerId) || (o.loc && (s.locationId || 'main') !== o.loc)) return;
      advPay(s).forEach((p) => add(p.date || s.date, 'used', num(p.amount)));
    });
    Object.keys(r).forEach((k) => (r[k] = Math.round(r[k]))); return r;
  }
  function depositCheck(d) {
    if (!d.customerId) return 'Choose the customer';
    if (!(num(d.amount) > 0)) return 'Enter an amount';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) return 'Choose the date';
    if (!SALE_PAY_METHODS.includes(d.method)) return 'Payment mode must be ' + SALE_PAY_METHODS.join(', ');
    return '';
  }
  /** what customers owe at the end of a day: sales made by then minus what was paid by then */
  function owedAt(raw, day, loc) {
    return Math.round((raw.sales || []).reduce((a, s) => {
      if (s.status === 'cancelled' || (loc && (s.locationId || 'main') !== loc) || String(s.date || s.createdAt || '').slice(0, 10) > day) return a;
      const pays = (s.payments || []).filter((p) => String(p.date || '').slice(0, 10) <= day); const t = saleTotals(Object.assign({}, s, { payments: pays, lines: (s.lines || []).map((l) => Object.assign({}, l, { returns: (l.returns || []).filter((r) => String(r.date || '').slice(0, 10) <= day) })) }));
      return a + Math.max(0, t.balance);
    }, 0));
  }
  /* wholesale */
  const isWholesale = (c) => !!(c && ['Wholesale', 'Reseller'].includes(c.type));
  /** Price to charge: retail or wholesale, or the running promotion when it is lower. */
  function autoPrice(C, productId, qty, customer) { const px = C.prodX[productId]; if (!px) return 0; const base = isWholesale(customer) || (px.bulkQty > 0 && num(qty) >= px.bulkQty) ? px.priceWholesale : px.priceMax; return px.promo && px.promo.price < base ? px.promo.price : base; }
  /** Lowest price allowed without the discount right; a running promotion lowers it to the promo price. */
  /** a price outside the item's range: 'low' (under the lowest allowed), 'high' (over the highest allowed, when set) or ''.
   *  Brocan lets the sale through and keeps the flag on the line. */
  function priceFlag(C, product, unitPrice, qty, customer) {
    const pr = num(unitPrice); const lo = priceFloor(C, product && product.id, qty, customer); const px = product && (C.prodX || {})[product.id]; const hi = px && px.priceHigh !== undefined ? num(px.priceHigh) : num(product && product.priceHigh);
    return lo > 0 && pr < lo - 0.5 ? 'low' : hi > 0 && pr > hi + 0.5 ? 'high' : '';
  }
  function priceFloor(C, productId, qty, customer) { const px = C.prodX[productId]; if (!px) return 0; const ws = isWholesale(customer) || (px.bulkQty > 0 && num(qty) >= px.bulkQty); const f = ws ? Math.min(px.priceMin, px.priceWholesale) : px.priceMin; return px.promo ? Math.min(f, px.promo.price) : f; }
  /* cash handover: what a person collected on a day, by method */
  function collectedBy(raw, userId, date) {
    const by = {}, feesBy = {}; let total = 0, fees = 0; const items = [];
    (raw.sales || []).forEach((s) => (s.payments || []).forEach((p) => { if (p.byId === userId && p.date === date && p.method !== ADVANCE && !p.riderId) { by[p.method] = (by[p.method] || 0) + num(p.amount); total += num(p.amount); const f = Math.max(0, num(p.fee)); if (f) { feesBy[p.method] = (feesBy[p.method] || 0) + f; fees += f; } items.push({ saleId: s.id, no: s.no, txnId: saleTxnId(s), customer: s.customerName, p }); } }));
    (raw.deposits || []).forEach((d) => { if (d.deleted || d.opening) return;
      const take = (m, a, p) => { by[m] = (by[m] || 0) + a; total += a; items.push({ depositId: d.id, no: d.no, txnId: d.ref || '', customer: d.customerName, p }); };
      if (d.byId === userId && d.date === date) take(d.method, num(d.amount), { id: d.id, date: d.date, method: d.method, amount: num(d.amount), ref: d.ref || '', by: d.by, byId: d.byId });
      (d.refunds || []).forEach((x) => { if (x.byId === userId && x.date === date) take(x.method, -num(x.amount), Object.assign({}, x, { amount: -num(x.amount) })); }); });
    // till taken over from / handed to a colleague during the day moves what this person must hand over
    const mv = tillMoves(raw, userId, date); const collected = total;
    Object.entries(mv.into).forEach(([m, v]) => { by[m] = (by[m] || 0) + v; total += v; });
    Object.entries(mv.outOf).forEach(([m, v]) => { by[m] = (by[m] || 0) - v; total -= v; });
    Object.keys(by).forEach((m) => { if (Math.abs(by[m]) < 0.005) delete by[m]; });
    return { by, total, feesBy, fees, items, collected, moves: mv.list };
  }

  /* ================= STAFF: attendance, leave, payroll, till takeovers ================= */
  // Employees with a login have the staff id 'u_<userId>'; people without a login get their own id.
  const staffIdOf = (userId) => 'u_' + String(userId || '').replace(/[^A-Za-z0-9_\-]/g, '');
  const PAY_TYPES = [['monthly', 'Monthly salary'], ['weekly', 'Weekly pay'], ['daily', 'Daily rate'], ['hourly', 'Hourly rate']];
  /* A pay period is a month ('2026-11') or a week, named by its Monday ('2026-11-23'). Weekly pay is paid every week; daily and
     hourly pay every week or every month (pay.every); a monthly salary every month. */
  const isWeekKey = (p) => /^\d{4}-\d{2}-\d{2}$/.test(String(p || ''));
  const weekOf = (ymd) => addDays(ymd, -((dowOf(ymd) + 6) % 7)); // its Monday
  const inPeriod = (ymd, p) => { ymd = String(ymd || '').slice(0, 10); return isWeekKey(p) ? ymd >= p && ymd <= addDays(p, 6) : ymd.slice(0, 7) === p; };
  const payEvery = (pay) => { const t = (pay && pay.type) || 'monthly'; return t === 'weekly' ? 'week' : t === 'monthly' ? 'month' : (pay && pay.every) === 'week' ? 'week' : 'month'; };
  const periodOf = (pay, ymd) => (payEvery(pay) === 'week' ? weekOf(ymd) : String(ymd).slice(0, 7));
  const LEAVE_TYPES = [['vacation', 'Paid vacation', true], ['sick', 'Sick leave (paid)', true], ['unpaid', 'Unpaid leave', false], ['other', 'Other paid leave', true]];
  const LEAVE_STATUS = [['requested', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Declined'], ['cancelled', 'Cancelled']];
  const CLOCK = { in: 'Clocked in', break: 'Break', back: 'Back from break', out: 'Clocked out' };
  const STAFF_DEFAULTS = { workWeek: [1, 2, 3, 4, 5, 6], workStart: '08:00', workEnd: '18:00', lateGraceMin: 10, hoursPerDay: 8, overtimeRate: 1.5, leavePerYear: 18, earlyMin: 60 };
  /* ---------- shifts ----------
     A shift is a template (Morning 06:00–14:00…). Who works which shift on a day: the rota entry for that day, else the person's usual
     shift on their usual days, else the business's working hours (workStart–workEnd on working days — the behaviour before shifts).
     An overnight shift (Night 22:00–06:00) belongs to the day it starts. */
  const DEFAULT_SHIFTS = [
    { id: 'morning', name: 'Morning', start: '06:00', end: '14:00', breakMin: 30, color: '#E8A33D' },
    { id: 'day', name: 'Day', start: '08:00', end: '17:00', breakMin: 60, color: '#2F6FB3' },
    { id: 'evening', name: 'Evening', start: '14:00', end: '22:00', breakMin: 30, color: '#7A4FB5' },
    { id: 'night', name: 'Night', start: '22:00', end: '06:00', breakMin: 30, color: '#14202E' },
  ];
  const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const shiftsOf = (S) => (Array.isArray(S && S.shifts) ? S.shifts : DEFAULT_SHIFTS).filter((s) => s && s.id && HM_RE.test(s.start) && HM_RE.test(s.end));
  const isOvernight = (sh) => !!sh && hmMin(sh.end) <= hmMin(sh.start);
  const shiftMins = (sh) => { let m = hmMin(sh.end) - hmMin(sh.start); if (m <= 0) m += 1440; return m; };
  /** the shift's start and end on a day, in ms (local time; an overnight shift ends the next day) */
  function shiftTimes(date, sh) { const s = new Date(date + 'T' + sh.start + ':00').getTime(); const e = new Date((isOvernight(sh) ? addDays(date, 1) : date) + 'T' + sh.end + ':00').getTime(); return { start: s, end: e }; }
  const rotaId = (date, staffId) => 'rt_' + date + '_' + staffId;
  /** what is kept of a shift on a day's plan and on an attendance record (so later edits of the template do not rewrite history) */
  const planOf = (sh, source) => ({ id: sh.id || '', name: sh.name || 'Shift', start: sh.start, end: sh.end, paidMin: sh.paidMin !== undefined ? num(sh.paidMin) : Math.max(0, shiftMins(sh) - Math.max(0, num(sh.breakMin))), color: sh.color || '', source });
  const _rotaIdx = new WeakMap();
  const rotaMap = (raw) => { const r = (raw && raw.rota) || []; let m = _rotaIdx.get(r); if (!m) { m = new Map(r.map((x) => [x.id, x])); _rotaIdx.set(r, m); } return m; };
  /** the shift someone is planned for on a day, or null for a day off */
  function plannedShift(raw, S, staffId, date) {
    const R = staffRules(S); const list = shiftsOf(S);
    const r = rotaMap(raw).get(rotaId(date, staffId));
    if (r) { if (!r.shiftId) return null; const sh = list.find((s) => s.id === r.shiftId) || r.shift; return sh ? planOf(sh, 'rota') : null; }
    const f = ((raw && raw.staff) || []).find((s) => s.id === staffId); const us = f && f.shift;
    if (us && us.id) { const sh = list.find((s) => s.id === us.id); if (sh) { const days = Array.isArray(us.days) && us.days.length ? us.days.map(Number) : R.workWeek; return days.includes(dowOf(date)) ? planOf(sh, 'usual') : null; } }
    return isWorkDay(date, R) ? planOf({ id: '', name: 'Work hours', start: R.workStart, end: R.workEnd, paidMin: R.hoursPerDay * 60 }, 'rules') : null;
  }
  /** the day a clock-in at this moment belongs to: yesterday while yesterday's overnight shift is still on, else today */
  function clockDayFor(raw, S, staffId, nowIso) {
    const now = new Date(nowIso); const today = ymdOf(now); const y = addDays(today, -1);
    const py = plannedShift(raw, S, staffId, y);
    if (py && isOvernight(py) && now.getTime() < shiftTimes(y, py).end) {
      const ya = ((raw && raw.attendance) || []).find((a) => a.staffId === staffId && a.date === y);
      if (!ya || !(ya.events || []).some((e) => e.t === 'out')) return { date: y, plan: py };
    }
    return { date: today, plan: plannedShift(raw, S, staffId, today) };
  }
  const staffRules = (S) => { const o = Object.assign({}, STAFF_DEFAULTS, (S && S.staffRules) || {}); o.workWeek = Array.isArray(o.workWeek) && o.workWeek.length ? o.workWeek.map(Number) : STAFF_DEFAULTS.workWeek; return o; };
  const ymdOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const dowOf = (ymd) => new Date(ymd + 'T12:00:00').getDay(); // 0 = Sunday
  const hmMin = (hm) => { const [h, m] = String(hm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const minOfDay = (iso) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
  function datesBetween(from, to) { const out = []; if (!from || !to || to < from) return out; let d = from; for (let i = 0; i < 400 && d <= to; i++) { out.push(d); d = addDays(d, 1); } return out; }
  const monthDays = (month) => { if (isWeekKey(month)) return datesBetween(month, addDays(month, 6)); const [y, m] = month.split('-').map(Number); const last = new Date(y, m, 0).getDate(); return datesBetween(month + '-01', month + '-' + String(last).padStart(2, '0')); };
  const isWorkDay = (ymd, R) => R.workWeek.includes(dowOf(ymd));
  /** One person's day from their clock events → state now, worked and break minutes. nowIso: the current time (for someone still working). */
  function dayState(att, nowIso, S, plan) {
    const R = staffRules(S); plan = (att && att.shift) || plan || null; const extra = !!(att && att.extra);
    const ev = ((att && att.events) || []).filter((e) => CLOCK[e.t]).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
    let state = 'off', since = null, worked = 0, brk = 0, start = null, firstIn = null, lastOut = null, breaks = 0;
    const T = (iso) => new Date(iso).getTime();
    ev.forEach((e) => {
      if (e.t === 'in') { if (state === 'off' || state === 'done') { state = 'in'; start = e.at; since = e.at; if (!firstIn) firstIn = e.at; } }
      else if (e.t === 'break') { if (state === 'in') { worked += T(e.at) - T(start); state = 'break'; start = e.at; since = e.at; breaks++; } }
      else if (e.t === 'back') { if (state === 'break') { brk += T(e.at) - T(start); state = 'in'; start = e.at; since = e.at; } }
      else if (e.t === 'out') { if (state === 'in') worked += T(e.at) - T(start); else if (state === 'break') brk += T(e.at) - T(start); if (state !== 'off') { state = 'done'; since = e.at; lastOut = e.at; start = null; } }
    });
    const today = nowIso ? ymdOf(new Date(nowIso)) : null;
    const PT = plan && att && att.date ? shiftTimes(att.date, plan) : null;
    const open = (state === 'in' || state === 'break') && att && today && att.date < today && (!PT || Date.parse(nowIso) > PT.end + 4 * 3600e3); // forgot to clock out (a night shift is still on after midnight)
    if (state === 'in' && nowIso && !open) worked += Math.max(0, T(nowIso) - T(start));
    if (state === 'break' && nowIso && !open) brk += Math.max(0, T(nowIso) - T(start));
    const workedMin = Math.round(worked / 60000);
    let lateMin = 0, earlyMin = 0, overtimeMin = 0;
    if (extra) { /* not on the rota that day: no lateness; every hour counts as worked */ }
    else if (PT) {
      lateMin = firstIn ? Math.max(0, Math.round((T(firstIn) - PT.start) / 60000)) : 0;
      earlyMin = state === 'done' && lastOut ? Math.max(0, Math.round((PT.end - T(lastOut)) / 60000)) : 0;
      overtimeMin = Math.max(0, workedMin - num(plan.paidMin));
    } else { lateMin = firstIn ? Math.max(0, minOfDay(firstIn) - hmMin(R.workStart)) : 0; overtimeMin = Math.max(0, workedMin - R.hoursPerDay * 60); }
    const grace = R.lateGraceMin;
    return { state, since, workedMin, breakMin: Math.round(brk / 60000), firstIn, lastOut, breaks, open, late: lateMin > grace, lateMin, early: earlyMin > grace, earlyMin, overtimeMin, plan, extra };
  }
  /** Which clock buttons make sense now. */
  const clockNext = (state) => state === 'in' ? ['break', 'out'] : state === 'break' ? ['back', 'out'] : ['in'];
  /** Working days a leave covers (only the business's working days). */
  function leaveDates(lv, S) { const R = staffRules(S); return datesBetween(lv.from, lv.to || lv.from).filter((d) => isWorkDay(d, R)); }
  const leavePaid = (type) => (LEAVE_TYPES.find((x) => x[0] === type) || [0, 0, true])[2];
  /** Paid-vacation balance for a calendar year: entitlement (pro rata from the start date) − approved − waiting. */
  function leaveBalance(raw, staff, year, S) {
    const R = staffRules(S); const per = num(staff && staff.leavePerYear) || R.leavePerYear;
    let months = 12; const st = staff && staff.startDate;
    if (st && st.slice(0, 4) === String(year)) months = 12 - Number(st.slice(5, 7)) + 1; else if (st && st.slice(0, 4) > String(year)) months = 0;
    const entitled = Math.round(per * months / 12 * 2) / 2;
    let taken = 0, pending = 0;
    (raw.leaves || []).filter((l) => l.staffId === (staff && staff.id) && l.type === 'vacation').forEach((l) => {
      const n = leaveDates(l, S).filter((d) => d.slice(0, 4) === String(year)).length * (l.half ? 0.5 : 1);
      if (l.status === 'approved') taken += n; else if (l.status === 'requested') pending += n;
    });
    return { entitled, taken, pending, left: entitled - taken - pending };
  }
  /** Leave requests that overlap a period for the same person (to stop double booking). */
  const leaveOverlaps = (raw, lv) => (raw.leaves || []).filter((l) => l.id !== lv.id && l.staffId === lv.staffId && ['requested', 'approved'].includes(l.status) && l.from <= (lv.to || lv.from) && (l.to || l.from) >= lv.from);
  /** A month's figures for one employee: worked days/hours, leave, absences, lateness, overtime. */
  function staffMonth(raw, staff, month, S, nowIso) {
    const R = staffRules(S); const today = nowIso ? ymdOf(new Date(nowIso)) : ymdOf(new Date());
    const days = monthDays(month); const plans = {}; days.forEach((d) => (plans[d] = plannedShift(raw, S, staff.id, d))); const sched = days.filter((d) => plans[d]);
    const nowMs = nowIso ? Date.parse(nowIso) : Date.now();
    const att = {}; (raw.attendance || []).forEach((a) => { if (a.staffId === staff.id && a.date && inPeriod(a.date, month)) att[a.date] = a; });
    const leaveOn = {}; (raw.leaves || []).filter((l) => l.staffId === staff.id && l.status === 'approved').forEach((l) => leaveDates(l, S).forEach((d) => { if (inPeriod(d, month)) leaveOn[d] = l; }));
    let worked = 0, minutes = 0, ot = 0, late = 0, lateMin = 0, early = 0, extra = 0, open = 0, paidLeave = 0, unpaidLeave = 0, absent = 0; const absentDays = [];
    days.forEach((d) => {
      const a = att[d]; const plan = plans[d]; const st = a ? dayState(a, nowIso, S, plan) : null;
      if (st && st.workedMin > 0) { worked++; minutes += st.workedMin; ot += st.overtimeMin; if (st.late) { late++; lateMin += st.lateMin; } if (st.early) early++; if (st.extra) extra++; if (st.open) open++; }
      const lv = leaveOn[d];
      if (lv && plan && !(st && st.workedMin > 0)) { const n = lv.half ? 0.5 : 1; if (leavePaid(lv.type)) paidLeave += n; else unpaidLeave += n; }
      const ended = plan ? (plan.source === 'rules' ? d < today : shiftTimes(d, plan).end < nowMs) : false; // a shift that is over, with no clock-in
      if (!lv && plan && !(st && st.workedMin > 0) && ended && (!staff.startDate || d >= staff.startDate)) { absent++; absentDays.push(d); }
    });
    return { month, scheduled: sched.length, worked, hours: Math.round(minutes / 6) / 10, overtimeH: Math.round(ot / 6) / 10, late, lateMin, early, extra, open, paidLeave, unpaidLeave, absent, absentDays, tracked: Object.keys(att).length > 0 };
  }
  /** Draft payslip from the month's figures. opts: {deductAbsences, deductShortages, extra:{earnings:[], deductions:[]}} */
  function payslipDraft(raw, staff, month, S, opts = {}, nowIso) {
    const R = staffRules(S); const pay = staff.pay || {}; const rate = num(pay.rate); const type = pay.type || 'monthly';
    const m = staffMonth(raw, staff, month, S, nowIso); const hpd = num(pay.hoursPerDay) || R.hoursPerDay;
    const fixed = type === 'monthly' || type === 'weekly'; // a salary for the period, whatever the days worked
    const dayRate = fixed ? (m.scheduled ? rate / m.scheduled : 0) : type === 'daily' ? rate : rate * hpd;
    const hourRate = type === 'hourly' ? rate : dayRate / hpd;
    const E = [], D = []; const r0 = (v) => Math.round(v);
    if (type === 'monthly') E.push({ label: 'Monthly salary', amount: r0(rate), auto: true });
    if (type === 'weekly') E.push({ label: 'Weekly pay', amount: r0(rate), auto: true });
    if (type === 'daily') E.push({ label: m.worked + ' day' + (m.worked === 1 ? '' : 's') + ' worked × ' + r0(rate), amount: r0(m.worked * rate), auto: true });
    if (type === 'hourly') E.push({ label: m.hours + ' h worked × ' + r0(rate), amount: r0(m.hours * rate), auto: true });
    if (!fixed && m.paidLeave) E.push({ label: m.paidLeave + ' paid leave day' + (m.paidLeave === 1 ? '' : 's'), amount: r0(m.paidLeave * dayRate), auto: true });
    if (pay.overtime && m.overtimeH > 0) { const mult = num(pay.overtimeRate) || R.overtimeRate; E.push({ label: 'Overtime ' + m.overtimeH + ' h × ' + mult, amount: r0(m.overtimeH * hourRate * (type === 'hourly' ? mult - 1 : mult)), auto: true }); }
    if (fixed && m.unpaidLeave) D.push({ label: 'Unpaid leave (' + m.unpaidLeave + ' day' + (m.unpaidLeave === 1 ? '' : 's') + ')', amount: r0(m.unpaidLeave * dayRate), auto: true });
    if (fixed && m.absent && opts.deductAbsences) D.push({ label: 'Absent without leave (' + m.absent + ' day' + (m.absent === 1 ? '' : 's') + ')', amount: r0(m.absent * dayRate), auto: true });
    (raw.payroll || []).filter((p) => p.type === 'advance' && p.staffId === staff.id && p.status !== 'cancelled' && (isWeekKey(month) ? (p.deductWeek ? p.deductWeek === month : inPeriod(p.date, month)) : !p.deductWeek && (p.deductMonth || String(p.date).slice(0, 7)) === month))
      .forEach((p) => D.push({ label: 'Advance ' + p.date + (p.note ? ' (' + p.note + ')' : ''), amount: r0(num(p.amount)), auto: true, ref: p.id }));
    if (staff.userId && opts.deductShortages !== false) {
      const sh = (raw.handovers || []).filter((h) => h.userId === staff.userId && h.status === 'confirmed' && inPeriod(h.date, month) && num(h.diff) <= -1);
      const tot = sh.reduce((a, h) => a - num(h.diff), 0);
      if (tot) D.push({ label: 'Cash shortages (' + sh.length + ' day' + (sh.length === 1 ? '' : 's') + ')', amount: r0(tot), auto: true });
      (raw.audits || []).filter((a) => a.status === 'applied' && a.charge && a.charge.deduct && a.charge.userId === staff.userId && (isWeekKey(month) ? inPeriod(a.appliedAt || a.submittedAt, month) : a.charge.month === month) && num(a.charge.amount) > 0)
        .forEach((a) => D.push({ label: 'Stock shortage (count ' + String(a.appliedAt || a.submittedAt || '').slice(0, 10) + ')', amount: r0(num(a.charge.amount)), auto: true, ref: a.id }));
    }
    ((opts.extra && opts.extra.earnings) || []).forEach((x) => num(x.amount) && E.push({ label: x.label || 'Bonus', amount: r0(num(x.amount)) }));
    ((opts.extra && opts.extra.deductions) || []).forEach((x) => num(x.amount) && D.push({ label: x.label || 'Deduction', amount: r0(num(x.amount)) }));
    const gross = E.reduce((a, x) => a + x.amount, 0), ded = D.reduce((a, x) => a + x.amount, 0);
    return { month, staffId: staff.id, staffName: staff.name, payType: type, rate, stats: m, earnings: E, deductions: D, gross, deductionsTotal: ded, net: Math.max(0, gross - ded), dayRate: r0(dayRate) };
  }
  /* till takeover: money a person handed to / received from a colleague during the day (by method) */
  function tillMoves(raw, userId, date) {
    const into = {}, outOf = {}; const list = [];
    (raw.tills || []).forEach((t) => {
      if (t.date !== date || !['accepted', 'disputed', 'reviewed'].includes(t.status)) return;
      const got = t.received || {};
      if (t.toId === userId) { Object.entries(got).forEach(([m, v]) => (into[m] = (into[m] || 0) + num(v))); list.push({ dir: 'in', t }); }
      if (t.fromId === userId) { Object.entries(got).forEach(([m, v]) => (outOf[m] = (outOf[m] || 0) + num(v))); list.push({ dir: 'out', t }); }
    });
    return { into, outOf, list };
  }
  /* supplier bills */
  function billTotals(b, S) {
    const fx = num(b.fxRate) || rateOf(S || {}, b.currency || 'XAF', null, b.date); const toX = (v) => num(v) * fx;
    const amount = num(b.amount), paid = (b.payments || []).reduce((a, p) => a + num(p.amount), 0), balance = amount - paid;
    const fees = paymentFees(b); // MoMo / OM charges we paid on top — separate from the bill amount
    return { amount, paid, balance, fees, amountX: toX(amount), paidX: toX(paid), balanceX: toX(balance), feesX: toX(fees), txnId: billTxnId(b), status: balance <= 0.005 ? 'paid' : paid > 0 ? 'partial' : 'unpaid' };
  }
  /* reminders */
  function dueDateOf(s, S) { return s.dueDate || addDays(String(s.date || s.createdAt || '').slice(0, 10), num((S || {}).creditDays) || 14); }


  /* ---------------- activity log: plain-language description of any change ---------------- */
  /* ================= CAPITAL: owners & investors, lenders & loans, starting capital =================
   * funders  {name, kind:'equity'|'debt', role, stakePct (equity only), phone, note}
   * loans    {funderId, name, principal, ratePct (a year), termMonths, startDate, firstDue, opening, status, note}
   * capital  entries {type, date, funderId, loanId, amount, interest (repayment), method, ref, note, opening,
   *                   stakePct + toFunderId + price (share transfer)}
   *          and the starting position, id 'opening': {type:'opening', date, cash, banks:[{name,amount}], wallets:[{name,amount}], stock, equipment}
   * Money put in and loans received are not sales; money taken out and loan principal are not expenses;
   * loan interest is an expense (Profit & loss). A share transfer moves stake between owners, no money for the business. */
  const EQUITY_ROLES = ['Owner', 'Partner', 'Co-owner', 'Investor'];
  const LENDER_ROLES = ['Bank', 'Microfinance', 'Njangi / tontine', 'Family or friend', 'Supplier credit', 'Other lender'];
  const CAPITAL_TYPES = { injection: 'Money put in', drawing: 'Money taken out', loan: 'Loan received', repayment: 'Loan repayment', transfer: 'Share transfer' };
  const CAPITAL_METHODS = ['Cash', 'MTN MoMo', 'Orange Money', 'Bank'];
  const addMonthsStr = (ds, k) => { const [y, m, d] = String(ds || '').slice(0, 10).split('-').map(Number); if (!y) return ''; const t = new Date(y, m - 1 + k, 1); const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(Math.min(d || 1, last)).padStart(2, '0'); };
  /** equal monthly payments (no interest: equal principal); rows {n, due, principal, interest, total, balance} */
  function loanSchedule(l) {
    const P = Math.max(0, num(l && l.principal)), n = Math.max(1, Math.min(600, Math.round(num(l && l.termMonths)) || 12)), r = Math.max(0, num(l && l.ratePct)) / 100 / 12;
    const emi = !P ? 0 : r ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n;
    const first = (l && l.firstDue) || addMonthsStr((l && l.startDate) || '', 1);
    let bal = P, ti = 0; const rows = [];
    for (let i = 1; i <= n && P; i++) {
      const it = bal * r; let pr = i === n ? bal : Math.min(bal, emi - it); bal = Math.max(0, bal - pr); ti += it;
      rows.push({ n: i, due: first ? addMonthsStr(first, i - 1) : '', principal: Math.round(pr), interest: Math.round(it), total: Math.round(pr + it), balance: Math.round(bal) });
    }
    return { emi: Math.round(emi), rows, totalInterest: Math.round(ti), endDate: rows.length ? rows[rows.length - 1].due : '' };
  }
  const isCapEntry = (e) => !!(e && CAPITAL_TYPES[e.type] && !e.deleted);
  /** everything about the capital: per owner, per loan, totals, money in / out over a period (opts.from / opts.to, dates 'YYYY-MM-DD') */
  function capitalSummary(raw, opts) {
    opts = opts || {}; const to = opts.to || '9999-12-31', from = opts.from || '';
    const funders = (raw.funders || []).filter((f) => f && !f.deleted), loans = (raw.loans || []).filter((l) => l && !l.deleted);
    const all = (raw.capital || []).filter(isCapEntry).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.at || '').localeCompare(String(b.at || '')));
    const fu = {}, lo = {};
    funders.forEach((f) => { fu[f.id] = { f, kind: f.kind === 'debt' ? 'debt' : 'equity', stake: Math.max(0, num(f.stakePct)), putIn: 0, takenOut: 0, balance: 0, opening: 0, inPeriod: 0, outPeriod: 0, debt: 0, entries: [] }; });
    loans.forEach((l) => { lo[l.id] = { l, principal: Math.max(0, num(l.principal)), paid: 0, interestPaid: 0, outstanding: 0, entries: [] }; });
    const flows = { putIn: 0, loansIn: 0, takenOut: 0, principalPaid: 0, interestPaid: 0 };
    all.forEach((e) => {
      if (String(e.date || '') > to) return;
      const a = Math.max(0, num(e.amount)), x = fu[e.funderId], y = lo[e.loanId], inP = String(e.date || '') >= from;
      if (x) x.entries.push(e); if (y) y.entries.push(e);
      if (e.type === 'injection') { if (x) { x.putIn += a; if (inP) x.inPeriod += a; else x.opening += a; } if (inP && !e.opening) flows.putIn += a; }
      if (e.type === 'drawing') { if (x) { x.takenOut += a; if (inP) x.outPeriod += a; else x.opening -= a; } if (inP) flows.takenOut += a; }
      if (e.type === 'loan' && inP && !e.opening) flows.loansIn += a;
      if (e.type === 'repayment') { const it = Math.min(a, Math.max(0, num(e.interest))); if (y) { y.paid += a - it; y.interestPaid += it; } if (inP) { flows.principalPaid += a - it; flows.interestPaid += it; } }
    });
    let equity = 0, debt = 0, stakeTotal = 0, owners = 0;
    Object.values(fu).forEach((x) => { x.balance = x.putIn - x.takenOut; x.closing = x.balance; if (x.kind === 'equity') { equity += x.balance; stakeTotal += x.stake; owners++; } });
    Object.values(lo).forEach((y) => {
      y.outstanding = Math.max(0, y.principal - y.paid); y.sched = loanSchedule(y.l); y.repaid = y.principal > 0 && y.outstanding < 1;
      let cum = 0; y.next = null; for (const r of y.sched.rows) { cum += r.principal; if (cum > y.paid + 1) { y.next = r; break; } }
      y.paidRows = y.sched.rows.filter((r, i) => y.sched.rows.slice(0, i + 1).reduce((s, q) => s + q.principal, 0) <= y.paid + 1).length;
      y.late = !!(y.next && y.next.due && y.next.due < (opts.today || to.slice(0, 10)) && !y.repaid);
      debt += y.outstanding; if (fu[y.l.funderId]) fu[y.l.funderId].debt += y.outstanding;
    });
    const total = equity + debt;
    const op = (raw.capital || []).find((e) => e && e.id === 'opening' && e.type === 'opening' && !e.deleted) || null;
    return { funders: fu, loans: lo, equity, debt, total, de: equity > 0 ? debt / equity : null, equityPct: total > 0 ? equity / total * 100 : 0, debtPct: total > 0 ? debt / total * 100 : 0,
      stakeTotal, owners, flows, opening: op, start: op ? openingTotals(op, raw) : null };
  }
  /** the starting position: what the business had, what it owed on loans, what the owners put in, and the profit (or loss) made before */
  function openingTotals(op, raw, S) {
    S = S || raw.settings || {}; const base = S.currency || 'XAF';
    const money = Object.values(openingMoney(raw, S).home).reduce((a, v) => a + v, 0);
    // what customers owed and what was owed to suppliers on the starting date (kept as a sale and a bill marked opening)
    const receivables = (raw.sales || []).filter((s) => s && s.opening && s.status !== 'cancelled').reduce((a, s) => a + Math.max(0, saleTotals(s).total), 0);
    const payables = (raw.bills || []).filter((b) => b && b.opening && b.status !== 'cancelled').reduce((a, b) => a + Math.max(0, num(b.amount)) * ((b.currency || base) === base ? 1 : num(b.fxRate) || rateOf(S, b.currency, null, b.date)), 0)
      + (raw.deposits || []).filter((d) => d && d.opening && !d.deleted).reduce((a, d) => a + num(d.amount), 0); // advances already held
    const has = money + Math.max(0, num(op.stock)) + Math.max(0, num(op.equipment)) + receivables;
    const loans = (raw.loans || []).filter((l) => l && l.opening && !l.deleted).reduce((s, l) => s + Math.max(0, num(l.principal)), 0);
    const capital = (raw.capital || []).filter((e) => isCapEntry(e) && e.opening && e.type === 'injection').reduce((s, e) => s + Math.max(0, num(e.amount)), 0);
    return { money, has, receivables, payables, loans, capital, earlier: has - loans - payables - capital };
  }
  /** loan interest paid in a period: an expense in Profit & loss */
  const capitalInterest = (raw, from, to) => (raw.capital || []).filter((e) => isCapEntry(e) && e.type === 'repayment' && String(e.date || '') >= from && String(e.date || '') <= to).reduce((s, e) => s + Math.min(Math.max(0, num(e.amount)), Math.max(0, num(e.interest))), 0);
  /** checks for one record before it is saved (the app and the server); others = {funders, loans, capital} already saved */
  function capitalCheck(col, d, others) {
    others = others || {}; if (!d || typeof d !== 'object') return 'Missing data';
    const bad = (x) => !isFinite(num(x)) || num(x) < 0;
    if (col === 'funders') {
      if (d.deleted) return '';
      if (!String(d.name || '').trim()) return 'Enter a name';
      if (d.kind !== 'equity' && d.kind !== 'debt') return 'Choose owner / investor or lender';
      if (d.kind === 'equity') {
        if (bad(d.stakePct) || num(d.stakePct) > 100) return 'The share must be between 0 and 100%';
        const rest = (others.funders || []).filter((f) => f && f.id !== d.id && f.kind === 'equity' && !f.deleted).reduce((s, f) => s + Math.max(0, num(f.stakePct)), 0);
        if (rest + num(d.stakePct) > 100.001) return 'The shares cannot add up to more than 100%. Already given: ' + Math.round(rest * 100) / 100 + '%, left: ' + Math.max(0, Math.round((100 - rest) * 100) / 100) + '%';
      }
      return '';
    }
    if (col === 'loans') {
      if (d.deleted) return '';
      if (!(num(d.principal) > 0)) return 'Enter the loan amount';
      if (bad(d.ratePct) || num(d.ratePct) > 100) return 'The interest rate must be between 0 and 100% a year';
      if (!(num(d.termMonths) >= 1 && num(d.termMonths) <= 600)) return 'The length must be between 1 and 600 months';
      if (!d.funderId) return 'Choose the lender';
      return '';
    }
    if (col === 'capital') {
      if (d.deleted) return '';
      if (d.type === 'opening') {
        if (bad(d.cash) || bad(d.stock) || bad(d.equipment) || [].concat(d.banks || [], d.wallets || [], d.accounts || []).some((r) => !r || bad(r.amount))) return 'Amounts cannot be negative';
        if (Object.values(d.rates || {}).some((r) => !(num(r) > 0))) return 'Enter the exchange rate of each currency on the starting date';
        return '';
      }
      if (!CAPITAL_TYPES[d.type]) return 'Unknown kind of entry';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) return 'Enter the date';
      if (d.type === 'transfer') {
        if (!d.funderId || !d.toFunderId || d.funderId === d.toFunderId) return 'Choose who gives and who receives the share';
        if (!(num(d.stakePct) > 0) || num(d.stakePct) > 100) return 'Enter the share to transfer (%)';
        return '';
      }
      if (!(num(d.amount) > 0)) return 'Enter the amount';
      if ((d.type === 'injection' || d.type === 'drawing') && !d.funderId) return 'Choose the owner or investor';
      if ((d.type === 'loan' || d.type === 'repayment') && !d.loanId) return 'Choose the loan';
      if (d.type === 'repayment') {
        if (bad(d.interest) || num(d.interest) > num(d.amount)) return 'The interest part cannot be more than the amount paid';
        const l = (others.loans || []).find((x) => x && x.id === d.loanId);
        if (l) { const paid = (others.capital || []).filter((e) => isCapEntry(e) && e.type === 'repayment' && e.loanId === d.loanId && e.id !== d.id).reduce((s, e) => s + Math.max(0, num(e.amount)) - Math.min(Math.max(0, num(e.amount)), Math.max(0, num(e.interest))), 0);
          const left = Math.max(0, num(l.principal) - paid); if (num(d.amount) - num(d.interest) > left + 1) return 'This pays back more than is still owed on the loan (' + Math.round(left) + ' left)'; }
      }
      return '';
    }
    return '';
  }
  /* ================= STAFF CONTROL: clock in at the workplace, capped stock counts ================= */
  /** metres between two {lat, lng} points */
  function geoDistance(a, b) {
    if (!a || !b) return Infinity; const R = 6371000, rad = (x) => num(x) * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const GEO_MIN_RADIUS = 10; // phone GPS is rarely better than ±5–15 m: a smaller circle would refuse people standing inside
  /** the place a branch's staff must be to clock in: {lat, lng, radius} or null (anywhere) */
  function clockPlace(S, locId) { const g = ((S && S.clockGeo) || {})[locId || 'main']; return g && isFinite(num(g.lat)) && isFinite(num(g.lng)) && (num(g.lat) || num(g.lng)) ? { lat: num(g.lat), lng: num(g.lng), radius: Math.max(GEO_MIN_RADIUS, num(g.radius) || 50), name: g.name || '' } : null; }
  /** '' when this position may clock in at this branch, else the reason */
  function clockWhere(S, locId, pos) {
    const pl = clockPlace(S, locId); if (!pl) return '';
    if (!pos || !isFinite(num(pos.lat)) || !isFinite(num(pos.lng)) || (!num(pos.lat) && !num(pos.lng))) return 'Turn on location so Aahsso can see you are at work';
    const d = geoDistance(pl, pos); if (d <= pl.radius) return '';
    return 'You are ' + (d >= 1000 ? (Math.round(d / 100) / 10) + ' km' : Math.round(d) + ' m') + ' from work. Clock in when you are there (within ' + pl.radius + ' m).';
  }
  /** must this person clock in before using the app? (everyone but the owner, when the business turns it on) */
  const mustClock = (S, role) => !!S && S.clockRequired !== false && role !== 'owner'; // on unless the owner turns it off
  /** is this person working now (clocked in, not on a break) — from their attendance records */
  function isClockedIn(raw, staffId, nowIso, S) {
    const t = String(nowIso || new Date().toISOString()); const today = localDay(new Date(t)); const yest = addDays(today, -1);
    for (const d of [today, yest]) { const a = (raw.attendance || []).find((x) => x.id === 'at_' + d + '_' + staffId); if (!a) continue; const st = dayState(a, t, S); if (d === today && st.state === 'in') return true; if (d === yest && st.state === 'in' && !st.open) return true; }
    return false;
  }
  /** how much stock a role may see: null = everything, 0 = no numbers, n = at most n ("30+") */
  function stockCapOf(S, role) {
    if (!role || role === 'owner') return null; const r = ((S && S.roles) || {})[role]; const v = r && r.stockCap;
    if (v === undefined || v === null || v === '' || v === 'all') return null; if (v === 'hide') return 0; return Math.max(1, Math.round(num(v)));
  }
  /** the number to show: 1,000 bottles with a cap of 30 → "30+" */
  function stockShown(n, cap) { if (cap === null || cap === undefined) return null; if (cap === 0) return n > 0 ? 'In stock' : 'Sold out'; return n > cap ? cap + '+' : null; }
  /** Bar & Resto: when an order's lines take their stock. With the bar hand-over on, drinks (bar lines) leave the shelf when the
   *  barman hands them to the waiter; everything else when it is served. Returns [{lines, at, loc, by}] */
  function orderOuts(o, S) {
    const out = []; const hand = !!(S && S.barHandover);
    const isBar = (l) => (l.station || 'kitchen') === 'bar';
    const bar = (o.lines || []).filter(isBar), rest = (o.lines || []).filter((l) => !isBar(l));
    if (hand && o.handedAt && bar.length) out.push({ key: 'hand', lines: bar, at: o.handedAt, loc: o.handedLoc || o.servedLoc, by: o.handedBy || '' });
    if (o.status === 'served' && o.servedAt) { const ls = hand && o.handedAt ? rest : (o.lines || []); if (ls.length) out.push({ key: 'srv', lines: ls, at: o.servedAt, loc: o.servedLoc, by: o.servedBy || '' }); }
    return out;
  }
  /** may a waiter mark this order served? With the hand-over on, drinks must first be handed out by the bar */
  const serveBlocked = (o, S) => !!(S && S.barHandover) && (o.lines || []).some((l) => (l.station || 'kitchen') === 'bar') && !o.handedAt;
  /* ================= MONEY ACCOUNTS & CURRENCIES =================
   * Every place money is kept — a till, a bank, a mobile money wallet, at home or abroad — is an account with its
   * own country and currency. Balances are kept in the account's currency; reports turn them into the home currency
   * at the rate of the day. A movement keeps the home value it had on its day (stock cost, profit): only money held in
   * another currency, and bills owed in it, move with the rate — that is the exchange gain or loss.
   * Built-in accounts (Cash, MTN MoMo, Orange Money, Mobile money, Bank) are in the home currency: records that only
   * say how they were paid land there, so nothing changes for a business that works in one currency. */
  const ACC_KINDS = [['cash', 'Cash'], ['bank', 'Bank account'], ['mobile', 'Mobile money / wallet']];
  /** country → [usual currency, dialling code, mobile money / wallet services] */
  const COUNTRY_INFO = {
    CM: ['XAF', '237', ['MTN MoMo', 'Orange Money']], US: ['USD', '1', ['Zelle', 'Cash App', 'PayPal', 'Venmo']], CN: ['CNY', '86', ['Alipay', 'WeChat Pay']],
    AE: ['AED', '971', []], NG: ['NGN', '234', ['OPay', 'PalmPay', 'MTN MoMo']], FR: ['EUR', '33', ['PayPal', 'Lydia']], GA: ['XAF', '241', ['Airtel Money', 'Moov Money']],
    TD: ['XAF', '235', ['Airtel Money', 'Moov Money']], CG: ['XAF', '242', ['MTN MoMo', 'Airtel Money']], CF: ['XAF', '236', ['Orange Money', 'Telecel Money']], GQ: ['XAF', '240', []],
    CI: ['XOF', '225', ['Orange Money', 'MTN MoMo', 'Moov Money', 'Wave']], SN: ['XOF', '221', ['Wave', 'Orange Money']], BJ: ['XOF', '229', ['MTN MoMo', 'Moov Money']],
    TG: ['XOF', '228', ['Moov Money']], ML: ['XOF', '223', ['Orange Money', 'Wave']], BF: ['XOF', '226', ['Orange Money', 'Moov Money']], GH: ['GHS', '233', ['MTN MoMo', 'Telecel Cash']],
    KE: ['KES', '254', ['M-PESA', 'Airtel Money']], RW: ['RWF', '250', ['MTN MoMo', 'Airtel Money']], UG: ['UGX', '256', ['MTN MoMo', 'Airtel Money']], TZ: ['TZS', '255', ['M-PESA', 'Airtel Money']],
    CD: ['CDF', '243', ['M-PESA', 'Orange Money', 'Airtel Money']], GN: ['GNF', '224', ['Orange Money', 'MTN MoMo']], ZA: ['ZAR', '27', []],
    GM: ['GMD', '220', ['Wave', 'Afrimoney', 'QMoney']], GB: ['GBP', '44', ['PayPal']], CA: ['CAD', '1', ['Interac', 'PayPal']], DE: ['EUR', '49', ['PayPal']], BE: ['EUR', '32', ['PayPal']], IT: ['EUR', '39', ['PayPal']], ES: ['EUR', '34', ['PayPal']], NL: ['EUR', '31', ['PayPal']],
    // where businesses often buy: Asia, the Middle East, North Africa, the Americas, the rest of Europe
    TR: ['TRY', '90', ['PayPal']], IN: ['INR', '91', ['Paytm', 'PhonePe', 'Google Pay']], JP: ['JPY', '81', ['PayPay']], KR: ['KRW', '82', ['KakaoPay']], TH: ['THB', '66', ['PromptPay']],
    VN: ['VND', '84', ['MoMo (Vietnam)']], MY: ['MYR', '60', ['Touch ’n Go']], ID: ['IDR', '62', ['GoPay', 'OVO']], SG: ['SGD', '65', ['PayNow']], HK: ['HKD', '852', ['PayMe', 'Alipay']],
    PK: ['PKR', '92', ['JazzCash', 'Easypaisa']], BD: ['BDT', '880', ['bKash']], SA: ['SAR', '966', ['STC Pay']], QA: ['QAR', '974', []], OM: ['OMR', '968', []], EG: ['EGP', '20', ['Vodafone Cash']],
    MA: ['MAD', '212', []], TN: ['TND', '216', []], BR: ['BRL', '55', ['Pix']], MX: ['MXN', '52', []], AU: ['AUD', '61', ['PayPal']], CH: ['CHF', '41', ['TWINT']], PL: ['PLN', '48', ['BLIK']],
    PT: ['EUR', '351', ['MB Way']], GR: ['EUR', '30', []], SE: ['SEK', '46', ['Swish']], NE: ['XOF', '227', ['Airtel Money', 'Moov Money']], BI: ['BIF', '257', ['Lumicash']], ET: ['ETB', '251', ['telebirr']],
  };
  const COUNTRY_CODES = Object.keys(COUNTRY_INFO);
  const HOME_COUNTRY = { XAF: 'CM', XOF: 'CI', NGN: 'NG', GHS: 'GH', KES: 'KE', RWF: 'RW', UGX: 'UG', TZS: 'TZ', CDF: 'CD', GNF: 'GN', ZAR: 'ZA', USD: 'US', EUR: 'FR', GBP: 'GB', CAD: 'CA', CNY: 'CN', AED: 'AE', GMD: 'GM', TRY: 'TR', INR: 'IN', JPY: 'JP', KRW: 'KR', THB: 'TH', VND: 'VN', MYR: 'MY', IDR: 'ID', SGD: 'SG', HKD: 'HK', PKR: 'PK', BDT: 'BD', SAR: 'SA', QAR: 'QA', OMR: 'OM', EGP: 'EG', MAD: 'MA', TND: 'TN', BRL: 'BR', MXN: 'MX', AUD: 'AU', CHF: 'CH', PLN: 'PL', SEK: 'SE', BIF: 'BI', ETB: 'ET' };
  const homeCountry = (S) => (S && S.country) || HOME_COUNTRY[(S && S.currency) || 'XAF'] || '';
  /** usual currency of a country (the person can still choose another) */
  /** the countries a business buys from (the first is the main one); none until the business adds one */
  const buyCountriesOf = (S) => { S = S || {}; return [S.buyCountry].concat(Array.isArray(S.buyCountries) ? S.buyCountries : []).filter((c, i, a) => c && COUNTRY_INFO[c] && a.indexOf(c) === i); };
  /** the country a currency is usually from ('' when unknown): older purchases abroad only kept their currency */
  const countryOfCurrency = (cur) => HOME_COUNTRY[cur] || '';
  const currencyFor = (country) => (COUNTRY_INFO[country] || [])[0] || 'USD';
  const walletServices = (country) => ((COUNTRY_INFO[country] || [])[2] || []).concat(['Other']);
  /** a phone number as +<country code><number>; '' when empty, null when it can't be a real number */
  function normPhone(text, country) {
    let s = String(text || '').replace(/[\s().-]/g, ''); if (!s) return '';
    if (s.startsWith('00')) s = '+' + s.slice(2);
    const code = (COUNTRY_INFO[country] || [])[1];
    if (!s.startsWith('+')) { if (!code) return null; if (s.startsWith(code) && s.length > 10) s = s.slice(code.length); s = '+' + code + s.replace(/^0/, ''); }
    if (!/^\+[1-9]\d{6,14}$/.test(s)) return null;
    if (s.startsWith('+237') && !/^\+2376\d{8}$/.test(s)) return null; // Cameroon mobiles: 9 digits starting with 6
    return s;
  }
  /** wallets that can be reached with an email or a tag ($name, @name) as well as a phone number */
  const HANDLE_SERVICES = ['Zelle', 'Cash App', 'PayPal', 'Venmo', 'Alipay', 'WeChat Pay', 'Lydia', 'Interac'];
  const readHandle = (text, service) => { const t = String(text || '').trim(); return HANDLE_SERVICES.includes(service) && /^([$@][\w.-]{1,40}|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(t) ? t : null; };
  const BUILTIN_ACCOUNTS = [['cash', 'Cash', 'cash', ''], ['mtn', 'MTN MoMo', 'mobile', 'MTN MoMo'], ['om', 'Orange Money', 'mobile', 'Orange Money'], ['mobile', 'Mobile money', 'mobile', ''], ['bank', 'Bank', 'bank', '']];
  const BUILTIN_IDS = BUILTIN_ACCOUNTS.map((b) => b[0]);
  const LEGACY_ACC = { Cash: 'cash', 'MTN MoMo': 'mtn', 'Orange Money': 'om', 'Mobile money': 'mobile', Bank: 'bank' };
  /** shop cash the riders of a branch still hold: not in the till, never counted when closing the day */
  const riderAccount = (l, S) => ({ id: riderAcc(l.id), name: 'Cash with riders' + (l.id === 'main' || !l.name ? '' : ' · ' + l.name), kind: 'cash', country: l.country || homeCountry(S), currency: (S && S.currency) || 'XAF', builtin: false, auto: true, rider: true, locationId: l.id });
  /** every money account: the built-in ones (home currency, fixed names) then the business's own */
  function moneyAccounts(raw, S) {
    S = S || raw.settings || {}; const base = S.currency || 'XAF'; const saved = (raw.accounts || []).filter((a) => a && a.id && !a.deleted);
    const own = new Map(saved.map((a) => [a.id, a]));
    const list = BUILTIN_ACCOUNTS.map(([id, name, kind, provider]) => Object.assign({ kind, provider, country: homeCountry(S) }, own.get(id) || {}, { id, name, kind, currency: base, builtin: true }));
    saved.forEach((a) => { if (!BUILTIN_IDS.includes(a.id) && !isRiderAcc(a.id)) list.push(Object.assign({ kind: 'cash', country: homeCountry(S) }, a, { currency: a.currency || base, builtin: false })); });
    // each branch has its own till: its cash sales go there, not into the main place's cash (until it has a cash account of its own)
    (raw.locations || []).forEach((l) => { if (!l || !l.id || l.archived || l.deleted || own.has('till_' + l.id)) return;
      if (list.some((a) => !a.builtin && !a.archived && accLoc(a) === l.id && a.kind === 'cash' && a.currency === base)) return;
      list.push({ id: 'till_' + l.id, name: 'Cash · ' + (l.name || 'Branch'), kind: 'cash', country: l.country || homeCountry(S), currency: base, builtin: false, auto: true, locationId: l.id }); });
    if ((raw.riders || []).length) [{ id: 'main' }].concat(raw.locations || []).forEach((l) => { if (l && l.id && !l.deleted) list.push(riderAccount(l, S)); });
    return list;
  }
  /** the place an account belongs to: a location id, or '' for the company (a bank, money abroad…). The built-in
   *  till and wallets are at the main location unless the business moved them. */
  const accLoc = (a) => (!a ? '' : a.locationId !== undefined && a.locationId !== null ? String(a.locationId) : a.builtin && a.kind !== 'bank' ? 'main' : '');
  /** which account a record's money went through: the one it names, else (for money in another currency) the
   *  business's account in that currency, else the place's own till or wallet for how it was paid (a sale at the
   *  Yaoundé shop paid in cash goes to that shop's cash), else the built-in account for how it was paid */
  function accountPicker(raw, S, list) {
    if (raw && raw._full) raw = raw._full;
    S = S || raw.settings || {}; list = list || moneyAccounts(raw, S); const base = S.currency || 'XAF'; const byId = {}; list.forEach((a) => (byId[a.id] = a));
    const live = (a, date) => !a.archived && (!a.since || !date || a.since <= String(date).slice(0, 10));
    const pick = (accountId, method, cur, date, loc) => {
      if (accountId && byId[accountId]) return byId[accountId];
      if (isRiderAcc(accountId)) return riderAccount({ id: String(accountId).slice(6) }, S);
      if (cur && cur !== base) { const f = list.find((a) => !a.builtin && !a.rider && live(a, date) && a.currency === cur); if (f) return f; }
      const legacy = byId[LEGACY_ACC[accountOf(method)]] || byId.cash;
      if (loc) {
        const at = list.filter((a) => !a.builtin && !a.rider && live(a, date) && a.currency === base && accLoc(a) === String(loc) && a.kind === legacy.kind);
        const f = legacy.kind === 'mobile' && legacy.provider ? at.find((a) => a.provider === legacy.provider) : at[0];
        if (f) return f;
      }
      return legacy;
    };
    return { list, byId, pick };
  }
  /** how a payment from an account is described on bills and expenses: Cash, MTN MoMo, Orange Money, Bank transfer… */
  function methodOfAccount(a) {
    if (!a) return 'Cash'; if (a.kind === 'cash') return 'Cash';
    if (a.kind === 'mobile') return a.provider === 'MTN MoMo' || a.provider === 'Orange Money' ? a.provider : a.provider === 'Zelle' ? 'Zelle / US bank' : 'Other';
    return a.country === 'US' ? 'Zelle / US bank' : 'Bank transfer';
  }
  /** checks before an account is saved; others = the accounts already there */
  function accountCheck(a, others, S) {
    if (!a || typeof a !== 'object') return 'Nothing to save';
    const base = ((S || {}).currency) || 'XAF'; const name = String(a.name || '').trim();
    if (BUILTIN_IDS.includes(a.id)) return ''; // the built-in accounts: only their details (number, hidden) change
    if (!name) return 'Give the account a name';
    if (name.length > 40) return 'The name is too long';
    if (!ACC_KINDS.some((k) => k[0] === a.kind)) return 'Choose the type of account';
    if (!CURRENCIES.some((c) => c[0] === (a.currency || base))) return 'Choose the currency';
    if (a.country && !/^[A-Z]{2}$/.test(a.country)) return 'Choose the country';
    const taken = BUILTIN_ACCOUNTS.map((b) => b[1]).concat((others || []).filter((o) => o && o.id !== a.id && !o.deleted && !BUILTIN_IDS.includes(o.id)).map((o) => o.name));
    if (taken.some((n) => String(n || '').trim().toLowerCase() === name.toLowerCase())) return 'You already have an account called ' + name;
    if (a.phone && normPhone(a.phone, a.country) === null) return 'Check the phone number of ' + name;
    if (a.handle && readHandle(a.handle, a.provider) === null) return 'Check the email or tag of ' + name;
    if (a.last4 && !/^\d{4}$/.test(String(a.last4))) return 'Only the last 4 digits of the bank account';
    return '';
  }
  /** checks before money is moved between two accounts */
  /** since = the starting position's date: balances start that day, so a move before it would count for nothing */
  function moveCheck(m, list, since) {
    if (!m || typeof m !== 'object') return 'Nothing to save';
    if (m.deleted) return '';
    const byId = {}; (list || []).forEach((a) => (byId[a.id] = a)); const from = byId[m.fromId], to = byId[m.toId];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(m.date || ''))) return 'Enter the date';
    if (!from || !to) return 'Choose both accounts';
    if (from.id === to.id) return 'Choose two different accounts';
    if (!(num(m.sent) > 0)) return 'Enter the amount that left ' + from.name;
    if (from.currency !== to.currency && !(num(m.received) > 0)) return 'Enter the amount that arrived in ' + to.name;
    if (num(m.fee) < 0) return 'Check the charges';
    if (since && String(m.date) < since) return 'Your starting position is on ' + since + ' · Balances start that day, so a move dated before it is not counted. Date it on or after ' + since + '.';
    return '';
  }
  /** home value of a move: the side in the home currency is what it really was; otherwise the rate of the day */
  function moveHome(m, from, to, S) {
    const base = S.currency || 'XAF'; const sent = num(m.sent), got = from.currency === to.currency ? sent : num(m.received);
    if (from.currency === base) return sent; if (to.currency === base) return got;
    return sent * (num(m.rate) || rateOf(S, from.currency, null, m.date));
  }
  /** the rate on a date from the rate history (S.fxHist = {USD: [['2026-01-01', 600], …]} sorted by date); 0 when unknown */
  function histRate(S, cur, date) {
    const h = S && S.fxHist && S.fxHist[cur]; if (!Array.isArray(h) || !h.length) return 0; let r = 0; const d = String(date).slice(0, 10);
    for (const e of h) { if (e && e[0] <= d) r = num(e[1]); else break; }
    return r;
  }
  /** the rate history after changing the business's rates on `day`: the old rate stays for everything before */
  function fxHistWith(S, rates, day) {
    S = S || {}; const hist = {}; Object.entries(S.fxHist || {}).forEach(([c, h]) => (hist[c] = (h || []).map((e) => [e[0], num(e[1])])));
    const old = S.fxRates || {};
    Object.entries(rates || {}).forEach(([c, r]) => {
      r = num(r); if (!(r > 0)) return; const prev = num(old[c]) || (c === 'USD' ? num(S.fxRate) : 0);
      const h = hist[c] || []; if (!h.length && (!prev || prev === r)) return; // nothing changed, nothing to remember
      if (h.length && h[h.length - 1][1] === r && h[h.length - 1][0] <= day) return;
      if (!h.length) h.push(['0000-01-01', prev]);
      const k = h.filter((e) => e[0] !== day); k.push([day, r]); k.sort((a, b) => a[0].localeCompare(b[0])); hist[c] = k;
    });
    return hist;
  }
  /** what one unit of a product would cost to bring in again today: the goods at today's rate, the other costs as they were */
  function replacementCost(raw, C, productId, S) {
    S = S || C.S; const base = S.currency || 'XAF';
    const lots = (raw.lots || []).filter((l) => l.productId === productId && (l.currency || 'USD') !== base && C.lotX[l.id]).sort((a, b) => String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || '')));
    const l = lots[0]; if (!l) return null; const x = C.lotX[l.id]; const cur = l.currency || 'USD'; const now = rateOf(S, cur); if (!(x.fx > 0) || !(now > 0)) return null;
    const goods = num(l.unitCost) + num(l.unitTax); const then = num(x.landedUnit) || x.paidX;
    return { currency: cur, rateThen: x.fx, rateNow: now, then, now: then + goods * (now - x.fx), lotId: l.id };
  }
  /* ================= FINANCIALS: one cash ledger for every module =================
   * Every movement of money in or out of the business, in the base currency, from what is already recorded:
   * sale payments (and tips, refunds), supplier & stock payments (bills, with MoMo charges), expenses (salaries included),
   * claims refunded by suppliers, equipment bought / sold, capital & loans, money moved between accounts.
   * Moves between people (till, handover) are not cash flow. Each line says which account it went through
   * (accId, account = its name), the account's currency (cur) and the amount in that currency (camt);
   * amount is the home value, fixed on the day. Row keys group the Cash Flow statement: section → row. */
  const CF_SECTIONS = [
    ['in', 'Cash in — operations'], ['out', 'Cash out — operations'], ['inv', 'Investing (equipment)'], ['fin', 'Financing (owners & loans)'], ['mv', 'Between your accounts'],
  ];
  const CF_ROWS = {
    sales: ['in', 'Sales collected'], advances: ['in', 'Advances from customers'], tips: ['in', 'Tips collected (for staff)'], claims: ['in', 'Refunds from suppliers'], cargo: ['in', 'Customer goods shipped'],
    stock: ['out', 'Stock & goods bought'], fees: ['out', 'Mobile money charges'], refunds: ['out', 'Refunds to customers'], interest: ['out', 'Loan interest'],
    assetBuy: ['inv', 'Equipment bought'], assetSell: ['inv', 'Equipment sold'],
    injection: ['fin', 'Capital injections'], loan: ['fin', 'Loan proceeds'], drawing: ['fin', 'Withdrawals by owners'], principal: ['fin', 'Loan principal repaid'],
    moveIn: ['mv', 'Money moved in'], moveOut: ['mv', 'Money moved out'],
    overshort: ['out', 'Cash over or short'], riders: ['out', 'Riders’ share of delivery fees'],
  };
  const cfRow = (key) => CF_ROWS[key] || (String(key).startsWith('exp:') ? ['out', String(key).slice(4) || 'Other expenses'] : ['out', key]);
  /** which account the money went through: Cash, MTN MoMo, Orange Money or Bank */
  const accountOf = (method) => { const m = String(method || '').toLowerCase(); if (!m || m === 'cash' || m.includes('espèce')) return 'Cash'; if (m.includes('mtn') || m === 'momo') return 'MTN MoMo'; if (m.includes('orange') || m === 'om') return 'Orange Money'; if (m.includes('mobile')) return 'Mobile money'; return 'Bank'; };
  /** the cash ledger with what goes with it: lines, realized exchange (a bill in dollars paid in francs), the accounts */
  /* One place on its own (raw._place, with raw._full the whole business): its money is what went through its own
   * accounts. A till or wallet belongs to its place; an account with no place (a bank, money abroad) to head office. */
  const accPlace = (a, S) => accLoc(a) || hoOf(S);
  const placeIds = (raw, S) => new Set(moneyAccounts(raw._full, S).filter((a) => accPlace(a, S) === raw._place).map((a) => a.id));
  function moneyLedger(raw, S) {
    if (raw && raw._full && raw._place) { S = S || raw._full.settings || {}; const ML = moneyLedger(raw._full, S); const ids = placeIds(raw, S);
      return { lines: ML.lines.filter((x) => ids.has(x.accId)), realized: ML.realized.filter((x) => !x.accId || ids.has(x.accId)), AP: Object.assign({}, ML.AP, { list: ML.AP.list.filter((a) => ids.has(a.id)) }) }; }
    S = S || raw.settings || {}; const out = [], realized = []; const base = S.currency || 'XAF';
    const AP = accountPicker(raw, S); const r2 = (v) => Math.round(num(v) * 100) / 100;
    const push = (date, key, dir, amount, x) => {
      const a = r2(amount); if (!a || !date) return; date = String(date).slice(0, 10); x = x || {};
      const ac = x.acc || AP.pick(x.accountId, x.method, x.rc, date, x.locationId);
      const camt = x.camt !== undefined && x.camt !== null && x.camt !== '' && isFinite(num(x.camt)) && num(x.camt) !== 0 ? Math.abs(r2(x.camt)) : ac.currency === base ? Math.abs(a) : Math.abs(r2(a / (rateOf(S, ac.currency, null, date) || 1)));
      const o = Object.assign({ date, key, section: cfRow(key)[0], dir, amount: Math.abs(a) }, x, { account: ac.name, accId: ac.id, cur: ac.currency, camt });
      delete o.acc; out.push(o);
    };
    // sales: payments in (the tip part apart), refunds out
    (raw.sales || []).forEach((s) => {
      const t = saleTotals(s); const tipShare = t.due > 0 && t.tip > 0 ? t.tip / t.due : 0; const who = s.customerName || 'Walk-in customer';
      (s.payments || []).forEach((p) => {
        if (p.method === ADVANCE) return; // paid with money already received
        const a = num(p.amount); const base1 = { method: p.method, accountId: p.accountId || '', ref: p.ref || s.no || '', who, label: 'Sale ' + (s.no || ''), src: 'sales', id: s.id, pay: p.id, locationId: s.locationId || 'main' };
        if (a > 0) { const tp = Math.round(a * tipShare); push(p.date, 'sales', 1, a - tp, base1); if (tp) push(p.date, 'tips', 1, tp, Object.assign({}, base1, { label: 'Tip · sale ' + (s.no || '') })); }
        else if (a < 0) push(p.date, 'refunds', -1, -a, Object.assign({}, base1, { label: 'Refund · sale ' + (s.no || '') }));
      });
    });
    // advances: money customers left before choosing, and what was given back
    (raw.deposits || []).forEach((d) => {
      if (!d || d.deleted) return; const x = { ref: d.ref || d.no || '', who: d.customerName || '', src: 'deposits', id: d.id, locationId: d.locationId || 'main' };
      if (!d.opening) push(d.date, 'advances', 1, num(d.amount), Object.assign({}, x, { method: d.method, accountId: d.accountId || '', label: 'Advance ' + (d.no || '') }));
      (d.refunds || []).forEach((r) => push(r.date, 'refunds', -1, num(r.amount), Object.assign({}, x, { method: r.method, accountId: r.accountId || '', pay: r.id, label: 'Advance given back ' + (d.no || '') })));
    });
    // supplier bills: stock, container costs, equipment bought on credit — and the MoMo charges we paid.
    // Paid from an account in another currency: what really left the account counts; in the home currency,
    // the gap to the bill's value is an exchange gain or loss.
    const supName = (id) => ((raw.suppliers || []).find((x) => x.id === id) || {}).name || 'Supplier';
    (raw.bills || []).forEach((b) => {
      if (b.status === 'cancelled') return; const bc = b.currency || base; const fx = num(b.fxRate) || rateOf(S, bc, null, b.date);
      (b.payments || []).forEach((p) => {
        const ac = AP.pick(p.accountId, p.method, bc, p.date);
        const x = { acc: ac, method: p.method, ref: p.ref || b.txnId || '', who: supName(b.supplierId), label: b.description || 'Supplier bill', src: 'bills', id: b.id, pay: p.id };
        const billHome = num(p.amount) * fx; let camt = num(p.amount), home = billHome;
        if (ac.currency !== bc) {
          camt = num(p.paid) ? (num(p.amount) < 0 ? -1 : 1) * Math.abs(num(p.paid)) : ac.currency === base ? billHome : billHome / (rateOf(S, ac.currency, null, p.date) || 1);
          if (ac.currency === base) { home = camt; if (Math.abs(billHome - home) >= 0.5) realized.push({ date: String(p.date || '').slice(0, 10), amount: billHome - home, label: x.label, who: x.who, src: 'bills', id: b.id }); }
        }
        if (home > 0) push(p.date, b.assetId ? 'assetBuy' : 'stock', -1, home, Object.assign({}, x, { camt })); else if (home < 0) push(p.date, 'claims', 1, -home, Object.assign({}, x, { camt: -camt }));
        const fee = num(p.fee); if (fee > 0) { const feeHome = fee * fx; push(p.date, 'fees', -1, feeHome, Object.assign({}, x, { camt: ac.currency === bc ? fee : ac.currency === base ? feeHome : undefined, label: 'Charges · ' + x.label })); }
      });
    });
    // expenses (salaries, rent, transport…; running costs of equipment too) — amount is the home value; fAmount the amount in the account's currency
    (raw.expenses || []).forEach((e) => {
      if (e.deleted) return; const ec = e.currency || base; const ac = AP.pick(e.accountId, e.method, ec, e.date, e.locationId || 'main');
      push(e.date, 'exp:' + (e.category || 'Other expenses'), -1, e.amount, { acc: ac, camt: ec !== base && ac.currency === ec ? num(e.fAmount) : undefined, method: e.method, ref: '', who: e.vendor || '', label: e.description || e.category || 'Expense', src: 'expenses', id: e.id, locationId: e.locationId || 'main' });
    });
    // supplier claims: money given back
    (raw.claims || []).forEach((c) => (c.received || []).forEach((r) => push(r.date, 'claims', 1, r.amount, { method: r.method, accountId: r.accountId || '', ref: r.ref || '', who: c.supplierName || supName(c.supplierId), label: 'Claim refund', src: 'claims', id: c.id })));
    // customer goods shipped in our containers: what the customers paid (in dollars or francs)
    (raw.cargo || []).forEach((g) => { if (g.cancelled) return; cargoTotals(g, S).pays.forEach((p) => { if (!(p.home > 0)) return;
      const ac = AP.pick(p.accountId, p.method, p.currency || base, p.date, g.locationId || 'main');
      push(p.date, 'cargo', 1, Math.round(p.home), { acc: ac, camt: p.currency && p.currency !== base && ac.currency === p.currency ? num(p.amount) : undefined, method: p.method, ref: p.ref || '', who: g.customerName || '', label: 'Customer goods' + (g.no ? ' ' + g.no : ''), src: 'cargo', id: g.id, pay: p.id, locationId: g.locationId || 'main' }); }); });
    // equipment paid on the spot (on credit it is a bill) and equipment sold
    (raw.assets || []).forEach((a) => {
      const onBill = (raw.bills || []).some((b) => b.assetId === a.id);
      if (!onBill && a.paidBy && a.paidBy !== 'Not paid yet') {
        const ac = AP.pick(a.accountId, a.paidBy, a.currency, a.purchaseDate); const ar = num(a.fxRate) || rateOf(S, a.currency || base, null, a.purchaseDate);
        push(a.purchaseDate, 'assetBuy', -1, assetCost(a, S), { acc: ac, camt: ac.currency !== base && ac.currency === a.currency ? num(a.price) + num(a.extraCosts) / (ar || 1) : undefined, method: a.paidBy, ref: a.tag || '', who: a.vendor || '', label: 'Bought ' + (a.name || 'equipment'), src: 'assets', id: a.id });
      }
      const d = a.disposal; if (d && d.type === 'sold' && num(d.amount) > 0) push(d.date, 'assetSell', 1, d.amount, { method: d.method, accountId: d.accountId || '', ref: a.tag || '', who: d.buyer || '', label: 'Sold ' + (a.name || 'equipment'), src: 'assets', id: a.id });
    });
    // capital & loans (the starting position is not a movement); money in another currency keeps the rate of its day
    const fname = (id) => ((raw.funders || []).find((f) => f.id === id) || {}).name || '';
    (raw.capital || []).forEach((e) => {
      if (!isCapEntry(e) || e.opening) return; const ec = e.currency || base; const ac = AP.pick(e.accountId, e.method, ec, e.date);
      const own = (part) => (ec !== base && ac.currency === ec && num(e.fAmount) ? num(e.fAmount) * part : undefined);
      const x = { acc: ac, method: e.method, ref: e.ref || '', who: fname(e.funderId), label: CAPITAL_TYPES[e.type], src: 'capital', id: e.id };
      if (e.type === 'injection') push(e.date, 'injection', 1, e.amount, Object.assign({}, x, { camt: own(1) }));
      if (e.type === 'drawing') push(e.date, 'drawing', -1, e.amount, Object.assign({}, x, { camt: own(1) }));
      if (e.type === 'loan') push(e.date, 'loan', 1, e.amount, Object.assign({}, x, { camt: own(1), label: 'Loan received' }));
      if (e.type === 'repayment') { const amt = num(e.amount); const it = Math.min(amt, Math.max(0, num(e.interest))); push(e.date, 'principal', -1, amt - it, Object.assign({}, x, { camt: amt ? own((amt - it) / amt) : undefined })); if (it) push(e.date, 'interest', -1, it, Object.assign({}, x, { camt: amt ? own(it / amt) : undefined, label: 'Interest · ' + x.label })); }
    });
    // money moved between the business's own accounts (sending francs to buy dollars, banking the till…): not income, not a cost
    (raw.moves || []).forEach((m) => {
      if (!m || m.deleted) return; const from = AP.byId[m.fromId], to = AP.byId[m.toId]; if (!from || !to || from === to) return;
      const sent = num(m.sent), got = from.currency === to.currency ? sent : num(m.received); if (!(sent > 0) || !(got > 0)) return;
      const home = moveHome(m, from, to, S); const x = { src: 'moves', id: m.id, ref: m.ref || '', who: '', method: '' };
      push(m.date, 'moveOut', -1, home, Object.assign({}, x, { acc: from, camt: sent, label: 'Moved to ' + to.name + (m.note ? ' — ' + m.note : '') }));
      push(m.date, 'moveIn', 1, home, Object.assign({}, x, { acc: to, camt: got, label: 'Moved from ' + from.name + (m.note ? ' — ' + m.note : '') }));
    });
    // riders: cash handed over goes from "Cash with riders" to the till; their share leaves with them
    (raw.ridercash || []).forEach((r) => {
      if (!r || r.status !== 'confirmed') return; const loc = r.locationId || 'main'; const from = AP.pick(riderAcc(loc)); const who = r.riderName || 'Rider';
      const x = { src: 'ridercash', id: r.id, ref: r.no || '', who, method: '', locationId: loc };
      if (num(r.kept) > 0) push(r.date, 'riders', -1, r.kept, Object.assign({}, x, { acc: from, label: 'Share kept by ' + who }));
      if (!(num(r.cash) > 0)) return; const till = AP.pick(r.accountId, r.method || 'Cash', null, r.date, loc);
      if (r.type === 'payout') push(r.date, 'riders', -1, r.cash, Object.assign({}, x, { acc: till, method: r.method || 'Cash', label: 'Paid to ' + who }));
      else { push(r.date, 'moveOut', -1, r.cash, Object.assign({}, x, { acc: from, label: 'Cash handed over by ' + who })); push(r.date, 'moveIn', 1, r.cash, Object.assign({}, x, { acc: till, label: 'Cash handed over by ' + who })); }
    });
    // closing the day: what was counted against what the records said — the gap is cash over (in) or short (out)
    closingsOf(raw).forEach((cl) => (cl.counts || []).forEach((n) => {
      const ac = AP.byId[n.accId]; const d = r2(num(n.counted) - num(n.expected)); if (!ac || !d) return;
      const home = ac.currency === base ? d : d * (rateOf(S, ac.currency, null, cl.date) || 1);
      push(cl.date, 'overshort', d > 0 ? 1 : -1, Math.abs(home), { acc: ac, camt: Math.abs(d), method: '', ref: '', who: cl.by || '', label: d > 0 ? 'Cash over at closing' : 'Cash short at closing', src: 'closings', id: cl.id, locationId: cl.place });
    }));
    out.sort((a, b) => a.date.localeCompare(b.date)); realized.sort((a, b) => a.date.localeCompare(b.date));
    return { lines: out, realized, AP };
  }
  function cashLedger(raw, S) { return moneyLedger(raw, S).lines; }
  /** What a customer's money was for: 'sale' (paid at the till), 'debt' (a sale from an earlier day, or a payment
   *  added after the sale was made, even the same day), 'advance' (items not picked up yet), 'tip', 'refund'; '' if the
   *  line is not a sale payment. One rule for Transactions, the Daily report and the Sales and cash summary.
   *  saleOf(id) finds the sale. */
  function salePayKind(x, saleOf) {
    if (x.src === 'deposits') return x.dir > 0 ? 'advance' : 'refund';
    if (x.src !== 'sales') return ''; if (x.key === 'tips') return 'tip'; if (x.dir < 0) return 'refund';
    const s = saleOf(x.id); if (!s) return 'sale'; if (s.delivered === false) return 'advance';
    const p = (s.payments || []).find((q) => q.id === x.pay);
    const later = !!p && (!!p.later || (!!p.at && !!s.createdAt && Date.parse(p.at) - Date.parse(s.createdAt) > 5 * 60000));
    return String(s.date || s.createdAt || '').slice(0, 10) < x.date || later ? 'debt' : 'sale';
  }
  /** Sales and cash summary: one day, its week (from Monday), month and year so far, side by side, in the home currency.
   *  Income − expenses = balance, then each kind of account: brought forward, in less expenses, moved, withdrawn, total.
   *  Same rules as the Daily report. Money in another currency is valued at the rate of the day (fx = what the rate changed).
   *  Nothing before the starting capital counts: it is already in it. opts: { day ('' = latest day recorded), today }.
   *  Every list of amounts has four numbers: day, week, month, year. */
  function salesCash(raw, S, opts) {
    S = S || raw.settings || {}; opts = opts || {}; const base = S.currency || 'XAF'; const today = opts.today || localDay();
    const ML = moneyLedger(raw, S), om = openingMoney(raw, S), since = om.date || '';
    const full = raw._full || raw; const sales = new Map((full.sales || []).map((s) => [s.id, s])); const saleOf = (id) => sales.get(id);
    const ok = (d) => !!d && d <= today && (!since || d >= since); const days = new Set();
    const L = ML.lines.filter((x) => ok(x.date)); L.forEach((x) => days.add(x.date));
    (raw.sales || []).forEach((s) => { const d = String(s.date || s.createdAt || '').slice(0, 10); if (s.status !== 'cancelled' && !s.opening && ok(d)) days.add(d); });
    const latest = [...days].reduce((m, d) => (d > m ? d : m), ''); let day = opts.day || latest || today; if (day > today) day = today; if (since && day < since) day = since;
    const cols = [['day', day], ['week', weekOf(day)], ['month', day.slice(0, 8) + '01'], ['year', day.slice(0, 5) + '01-01']]
      .map(([key, from]) => { const f = since && from < since ? since : from; return { key, from: f, to: day, days: [...days].filter((d) => d >= f && d <= day).length }; });
    const z = () => cols.map(() => 0); const home = homeCountry(S) === 'CM';
    const groupOf = (a) => (a.rider ? 'riders' : a.currency !== base ? 'cur:' + a.currency : a.kind === 'cash' ? 'cash' : a.kind === 'bank' ? 'bank' : a.provider === 'MTN MoMo' ? 'mtn' : a.provider === 'Orange Money' ? 'om' : 'mobile');
    const ORDER = ['cash', 'mtn', 'om', 'mobile', 'bank', 'riders']; const groups = {}, G = {}, acc = {};
    const group = (k, cur) => groups[k] || (groups[k] = { key: k, cur: cur || base, bf: z(), sales: z(), received: z(), other: z(), spent: z(), net: z(), moved: z(), drawn: z(), fx: z(), total: z(), accounts: [], used: false });
    ML.AP.list.forEach((a) => { const own = num(om.own[a.id]), bk = num(om.home[a.id]); G[a.id] = group(groupOf(a), a.currency); acc[a.id] = { a, bal: own, bf: cols.map(() => own), bfBook: cols.map(() => bk), n: 0 }; });
    const T = { sales: z(), debt: z(), advance: z(), tips: z(), income: z(), expenses: z(), balance: z(), other: z(), moved: z(), drawn: z(), fx: z(), bf: z(), total: z() };
    const cats = {}, others = {}; const put = (o, k, i, v) => { (o[k] = o[k] || z())[i] += v; };
    L.forEach((x) => {
      const r = acc[x.accId], g = G[x.accId]; if (!r || x.date > day) return; r.n++; r.bal += x.dir * x.camt; g.used = true;
      const kind = x.dir > 0 ? salePayKind(x, saleOf) : ''; const v = x.amount;
      cols.forEach((c, i) => {
        if (x.date < c.from) { r.bf[i] += x.dir * x.camt; r.bfBook[i] += x.dir * v; return; }
        if (x.dir > 0) {
          if (kind) { const t = kind === 'tip' ? 'tips' : kind === 'debt' || kind === 'advance' ? kind : 'sales'; T[t][i] += v; T.income[i] += v; g.received[i] += v; if (t === 'sales') g.sales[i] += v; }
          else if (x.key === 'moveIn') { g.moved[i] += v; T.moved[i] += v; }
          else { g.other[i] += v; T.other[i] += v; put(others, x.key, i, v); }
        } else if (x.key === 'drawing') { g.drawn[i] += v; T.drawn[i] += v; }
        else if (x.key === 'moveOut') { g.moved[i] -= v; T.moved[i] -= v; }
        else { g.spent[i] += v; T.expenses[i] += v; put(cats, x.key, i, v); }
      });
    });
    const val = (a, bal, d) => (a.currency === base ? bal : bal * rateOf(S, a.currency, null, d));
    Object.values(acc).forEach((r) => {
      const g = G[r.a.id]; const end = val(r.a, r.bal, day); if (Math.abs(r.bal) > 0.005 || r.bf.some((v) => Math.abs(v) > 0.005)) g.used = true;
      cols.forEach((c, i) => { g.bf[i] += c.from === since ? r.bfBook[i] : val(r.a, r.bf[i], addDays(c.from, -1)); g.total[i] += end; });
      if (r.n || Math.abs(r.bal) > 0.005) g.accounts.push({ id: r.a.id, name: r.a.name, cur: r.a.currency, bal: Math.round(r.bal * 100) / 100, value: end });
    });
    Object.values(groups).forEach((g) => cols.forEach((c, i) => {
      g.net[i] = g.received[i] + g.other[i] - g.spent[i]; g.fx[i] = g.cur === base ? 0 : g.total[i] - (g.bf[i] + g.net[i] + g.moved[i] - g.drawn[i]);
      T.fx[i] += g.fx[i]; T.bf[i] += g.bf[i]; T.total[i] += g.total[i];
    }));
    cols.forEach((c, i) => { T.balance[i] = T.income[i] - T.expenses[i]; });
    const at = (k) => (ORDER.indexOf(k) < 0 ? 99 : ORDER.indexOf(k)); const always = (k) => k === 'cash' || (home && (k === 'mtn' || k === 'om'));
    const list = (o) => Object.entries(o).map(([key, v]) => ({ key, label: cfRow(key)[1], v })).sort((a, b) => b.v[3] - a.v[3] || b.v[1] - a.v[1]);
    return { day, latest, since, cols, totals: T, expenses: list(cats), others: list(others),
      groups: Object.values(groups).filter((g) => g.used || (always(g.key) && ML.AP.list.some((a) => groupOf(a) === g.key))).sort((a, b) => at(a.key) - at(b.key) || a.key.localeCompare(b.key)) };
  }
  /** what we owed suppliers at the end of a day, at each bill's own rate (home currency) */
  function owedSuppliersAt(raw, S, day) {
    return (raw.bills || []).filter((b) => b.status !== 'cancelled' && String(b.date || '').slice(0, 10) <= day)
      .reduce((a, b) => a + Math.max(0, billTotals(Object.assign({}, b, { payments: (b.payments || []).filter((p) => String(p.date || '').slice(0, 10) <= day) }), S).balanceX), 0);
  }
  /** loans still to pay back at the end of a day */
  const loansOwedAt = (raw, day) => capitalSummary(Object.assign({}, raw, { loans: (raw.loans || []).filter((l) => l && (l.opening || !l.startDate || String(l.startDate) <= day)) }), { to: day, today: day }).debt;
  /** days closed (counted and locked), per place; a reopened day no longer counts */
  function closingsOf(raw) { return (raw.closings || []).filter((c) => c && c.date && c.place && !c.reopened && !c.deleted); }
  /** the last day closed at a place ('' if none): that day and every day before it are locked */
  /** the day new money is dated at a place: today, or the next open day when today is already closed */
  const openDay = (raw, place, today) => { const l = lockedThrough(raw, place); return l && l >= today ? addDays(l, 1) : today; };
  function lockedThrough(raw, place) { let m = ''; closingsOf(raw).forEach((c) => { if (c.place === place && c.date > m) m = c.date; }); return m; }
  /** cash over (+) or short (−) found when closing days between two dates, in the home currency */
  function overShort(raw, S, from, to, place) {
    if (!closingsOf(raw).length) return 0; S = S || raw.settings || {};
    return moneyLedger({ accounts: raw.accounts || [], locations: raw.locations || [], settings: raw.settings || {}, closings: raw.closings }, S).lines
      .filter((x) => x.key === 'overshort' && (!from || x.date >= from) && (!to || x.date <= to) && (!place || x.locationId === place)).reduce((a, x) => a + x.dir * x.amount, 0);
  }
  /** the accounts counted when closing a day at a place: the till and wallets kept there (a bank only when it is set
   *  to that place), that are in use and not hidden */
  function placeAccounts(raw, S, place, AB) {
    AB = AB || accountBalances(raw, S);
    return AB.rows.filter((a) => a.used && !a.archived && !a.rider && accLoc(a) === place && (a.kind !== 'bank' || (a.locationId !== undefined && a.locationId !== null && a.locationId !== '')));
  }
  const LOCK_COLS = ['sales', 'expenses', 'bills', 'capital', 'moves', 'assets', 'claims', 'cargo', 'deposits', 'ridercash'];
  /** Brocan: the stock of a closed day is locked with its money */
  const STOCK_LOCK_COLS = ['transfers', 'adjustments', 'lots', 'shipments'];
  /** what a record did to the stock of each place, day by day: [{ place, date, s }]. A gap settled later (quantity corrected,
   *  cause given) is not a change of that day: the first figures stay on the transfer. */
  function stockSig(col, doc, raw) {
    if (!doc) return []; const day = (v) => String(v || '').slice(0, 10); const out = [];
    const lot = (l, sh) => {
      if (l.opening) return; // the starting stock is set up apart
      const inStock = sh ? sh.status === 'received' || sh.status === 'closed' : l.shipmentId ? false : l.sourceType === 'Local (Cameroon)' || l.inWarehouse; if (!inStock) return;
      const got = Math.max(0, num(l.qty) - num(l.recvMissing) - num(l.recvDamaged)); const date = sh ? day(sh.receivedAt || sh.arrivedAt || l.purchaseDate) : day(l.purchaseDate || l.createdAt);
      Object.entries(lotPlaces(l, got, l.locationId || (sh && sh.locationId) || 'main')).forEach(([place, q]) => { if (q > 0) out.push({ place, date, s: ['lot', l.id, l.productId, q].join('|') }); });
    };
    if (col === 'transfers') {
      if (doc.status !== 'in_transit' && doc.status !== 'received') return [];
      (doc.lines || []).forEach((l, i) => { if (num(l.qty)) out.push({ place: doc.from || 'main', date: trSentDay(doc), s: ['out', i, l.productId, num(l.qty)].join('|') });
        if (doc.status === 'received' && num(l.receivedQty)) out.push({ place: doc.to || 'main', date: trRecvDay(doc), s: ['in', i, l.productId, num(l.receivedQty)].join('|') }); });
    } else if (col === 'adjustments') {
      if (!num(doc.qty)) return []; const l = (raw.lots || []).find((x) => x.id === doc.lotId); const sh = l && l.shipmentId && (raw.shipments || []).find((x) => x.id === l.shipmentId);
      out.push({ place: doc.locationId || (l && l.locationId) || (sh && sh.locationId) || 'main', date: day(doc.date || doc.createdAt), s: ['adj', doc.lotId, num(doc.qty)].join('|') });
    } else if (col === 'lots') lot(doc, doc.shipmentId ? (raw.shipments || []).find((x) => x.id === doc.shipmentId) || { status: '' } : null);
    else if (col === 'shipments') (raw.lots || []).forEach((l) => { if (l.shipmentId === doc.id) lot(l, doc); });
    return out;
  }
  const saleDay = (s) => String((s && (s.date || s.createdAt)) || '').slice(0, 10);
  /** a change that would alter a closed (locked) day: the error to show, or null. next = the record after the change
   *  (null when deleted), prev = before it (null when new). Money lines on or before the place's last closed day must
   *  stay exactly the same; for a sale, also what was sold that day. */
  function lockCheck(col, next, prev, raw, S) {
    const stock = STOCK_LOCK_COLS.includes(col); if (!stock && !LOCK_COLS.includes(col)) return null; const cls = closingsOf(raw); if (!cls.length) return null;
    S = S || raw.settings || {}; const lock = {}; cls.forEach((c) => { if (!lock[c.place] || c.date > lock[c.place]) lock[c.place] = c.date; });
    const AP = stock ? null : accountPicker(raw, S);
    const locked = (x) => lock[x.place] && x.date && x.date <= lock[x.place];
    const sig = (doc) => {
      if (!doc) return []; if (stock) return stockSig(col, doc, raw).filter(locked); const mini = { accounts: raw.accounts || [], locations: raw.locations || [], settings: raw.settings || {}, bills: col === 'assets' ? raw.bills || [] : [] }; mini[col] = [doc];
      const out = moneyLedger(mini, S).lines.filter((x) => !isRiderAcc(x.accId)).map((x) => ({ place: x.locationId || accLoc(AP.byId[x.accId]) || 'main', date: x.date, s: [x.date, x.key, x.dir, x.amount, x.accId, x.camt, x.pay || ''].join('|') }));
      if (col === 'sales') out.push({ place: doc.locationId || 'main', date: saleDay(doc), s: 'sale|' + JSON.stringify([doc.status === 'cancelled', (doc.lines || []).map((l) => [l.productId, num(l.qty), num(l.unitPrice)]), num(doc.discount), doc.customerId || ''] ) });
      if (col === 'sales') advPay(doc).forEach((p) => out.push({ place: doc.locationId || 'main', date: String(p.date || doc.date || '').slice(0, 10), s: 'adv|' + p.id + '|' + num(p.amount) }));
      return out.filter(locked);
    };
    const a = sig(prev), b = sig(next); const k = (x) => x.place + '#' + x.s; const n = {};
    a.forEach((x) => (n[k(x)] = (n[k(x)] || 0) + 1)); b.forEach((x) => (n[k(x)] = (n[k(x)] || 0) - 1));
    const bad = a.concat(b).find((x) => n[k(x)]); if (!bad) return null;
    const pl = (placesOf(raw, S).find((p) => p.id === bad.place) || {}).name || 'this place';
    return 'The day ' + bad.date + ' is closed at ' + pl + ' · Ask the owner to reopen it to change it';
  }
  /** checks a day's closing and fixes what the system knows better (expected amounts). Returns an error or null.
   *  opts: { today, canReopen }. A closing never changes once saved, except to be reopened (by the owner). */
  function closingCheck(next, prev, raw, S, opts) {
    opts = opts || {}; S = S || raw.settings || {}; const place = String(next.place || ''), date = String(next.date || '').slice(0, 10);
    if (!place || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Choose the place and the day to close';
    if (next.id && next.id !== 'cl_' + place + '_' + date) return 'This closing does not match its place and day';
    const others = { closings: (raw.closings || []).filter((c) => c.id !== next.id) };
    if (prev && !prev.reopened) {
      if (!next.reopened) return 'This day is already closed';
      if (!opts.canReopen) return 'Only the owner can reopen a closed day';
      const later = closingsOf(others).find((c) => c.place === prev.place && c.date > prev.date);
      if (later) return 'Reopen ' + later.date + ' first: days are reopened from the most recent';
      Object.keys(next).forEach((key) => { if (!['reopened', 'reopenedBy', 'reopenedById', 'reopenedAt'].includes(key)) next[key] = prev[key]; });
      return null;
    }
    if (next.reopened) return 'This day is not closed';
    if (!placesOf(raw, S).some((p) => p.id === place)) return 'Unknown place';
    if (opts.today && date > opts.today) return 'A day can only be closed once it has started';
    const lt = lockedThrough(others, place); if (lt && date <= lt) return 'Days up to ' + lt + ' are already closed here';
    const AB = accountBalances(Object.assign({}, raw, others), S, date);
    const accs = placeAccounts(raw, S, place, AB); const counts = Array.isArray(next.counts) ? next.counts : [];
    if (!accs.length) return 'This place has no money account to count';
    const out = [];
    for (const a of accs) {
      const n = counts.find((x) => x && x.accId === a.id); const v = n ? Number(n.counted) : NaN;
      if (!n || n.counted === '' || n.counted === null || !isFinite(v)) return 'Count every account: ' + a.name + ' is missing';
      const r = AB.rows.find((x) => x.id === a.id) || { bal: 0 };
      out.push({ accId: a.id, name: a.name, currency: a.currency, expected: Math.round(num(r.bal) * 100) / 100, counted: Math.round(v * 100) / 100 });
    }
    out.forEach((x) => (x.diff = Math.round((x.counted - x.expected) * 100) / 100));
    next.counts = out; next.place = place; next.date = date; delete next.reopened;
    return null;
  }
  /** the starting money: { date, rates, own: {accountId: amount in its currency}, home: {accountId: home value} } */
  function openingMoney(raw, S) {
    if (raw && raw._full && raw._place) { S = S || raw._full.settings || {}; const m = openingMoney(raw._full, S); const ids = placeIds(raw, S); const keep = (o) => Object.fromEntries(Object.entries(o).filter(([id]) => ids.has(id)));
      return Object.assign({}, m, { own: keep(m.own), home: keep(m.home) }); }
    S = S || raw.settings || {}; const base = S.currency || 'XAF';
    const op = (raw.capital || []).find((e) => e && e.id === 'opening' && e.type === 'opening' && !e.deleted);
    const out = { date: '', rates: {}, own: {}, home: {}, op: op || null }; if (!op) return out;
    out.date = op.date || ''; out.rates = Object.assign({}, op.rates || {});
    const { byId } = accountPicker(raw, S);
    const add = (id, amt) => { const a = num(amt); if (!a) return; const c = (byId[id] || {}).currency || base; out.own[id] = (out.own[id] || 0) + a; out.home[id] = (out.home[id] || 0) + (c === base ? a : a * (num(out.rates[c]) || rateOf(S, c, null, out.date))); };
    if (Array.isArray(op.accounts)) op.accounts.forEach((r) => r && add(r.id, r.amount));
    else { if (num(op.cash) > 0) add('cash', op.cash); (op.banks || []).forEach((r) => num(r.amount) > 0 && add('bank', r.amount)); (op.wallets || []).forEach((r) => num(r.amount) > 0 && add(LEGACY_ACC[accountOf(r.name)] || 'mobile', r.amount)); }
    return out;
  }
  /** money at the start (the starting capital's cash, bank and mobile money), by account name, in the home currency */
  function openingCash(raw, S) {
    S = S || raw.settings || {}; const m = openingMoney(raw, S); const { byId } = accountPicker(raw, S); const acc = {};
    Object.entries(m.home).forEach(([id, v]) => { const n = (byId[id] || { name: id }).name; acc[n] = (acc[n] || 0) + v; });
    return { date: m.date, total: Object.values(acc).reduce((a, v) => a + v, 0), accounts: acc };
  }
  /** every account on a date (all movements when asOf is empty): balance in its own currency (bal), its home value as
   *  recorded (book), its value at the rate of that day (value; opts.rates overrides) and the difference (fx) */
  function accountBalances(raw, S, asOf, opts) {
    S = S || raw.settings || {}; opts = opts || {}; const base = S.currency || 'XAF'; const to = asOf || '9999-12-31';
    const ML = opts.ledger || moneyLedger(raw, S); const om = opts.opening || openingMoney(raw, S); const rows = {};
    ML.AP.list.forEach((a) => (rows[a.id] = Object.assign({}, a, { bal: num(om.own[a.id]), book: num(om.home[a.id]), n: 0, opening: num(om.own[a.id]) })));
    ML.lines.forEach((x) => { if ((om.date && x.date < om.date) || x.date > to) return; const r = rows[x.accId]; if (!r) return; r.bal += x.dir * x.camt; r.book += x.dir * x.amount; r.n++; });
    const rates = opts.rates || {};
    const list = ML.AP.list.map((a) => rows[a.id]);
    list.forEach((r) => {
      r.bal = Math.round(r.bal * 100) / 100; r.book = Math.round(r.book * 100) / 100;
      r.rate = r.currency === base ? 1 : num(rates[r.currency]) || rateOf(S, r.currency, null, asOf || '');
      r.value = r.currency === base ? r.bal : r.bal * r.rate; r.fx = r.currency === base ? 0 : r.value - r.book;
      r.used = r.rider ? r.n > 0 : !r.archived && (r.n > 0 || !!r.opening || !r.builtin || r.id === 'cash' || Math.abs(r.bal) > 0.005);
    });
    return { date: asOf || '', since: om.date, rows: list, total: list.reduce((a, r) => a + r.value, 0), book: list.reduce((a, r) => a + r.book, 0) };
  }
  /** periods between two dates: 'month' (YYYY-MM), 'quarter' (YYYY-Qn), 'year', 'week' (Monday YYYY-MM-DD) */
  function cfPeriods(from, to, by) {
    const out = []; const d = localDate(from), end = localDate(to); if (!d || !end || d > end) return out;
    if (by === 'all') return [{ key: from + '…' + to, from, to }];
    if (by === 'day') { while (d <= end) { const k = ymd(d); out.push({ key: k, from: k, to: k }); d.setDate(d.getDate() + 1); } return out; }
    if (by === 'week') { d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); while (d <= end) { const k = ymd(d); const e = new Date(d); e.setDate(e.getDate() + 6); out.push({ key: k, from: k, to: ymd(e) }); d.setDate(d.getDate() + 7); } return out; }
    d.setDate(1);
    while (d <= end) {
      const y = d.getFullYear(), m = d.getMonth();
      if (by === 'year') { out.push({ key: String(y), from: y + '-01-01', to: y + '-12-31' }); d.setFullYear(y + 1, 0, 1); continue; }
      if (by === 'quarter') { const q = Math.floor(m / 3); const s = new Date(y, q * 3, 1), e = new Date(y, q * 3 + 3, 0); out.push({ key: y + '-Q' + (q + 1), from: ymd(s), to: ymd(e) }); d.setFullYear(y, q * 3 + 3, 1); continue; }
      const e = new Date(y, m + 1, 0); out.push({ key: y + '-' + String(m + 1).padStart(2, '0'), from: ymd(d), to: ymd(e) }); d.setMonth(m + 1, 1);
    }
    return out;
  }
  /** the Cash Flow statement: periods as columns; rows by section; opening → net → closing carried forward */
  /** the Cash Flow statement: periods as columns; rows by section; opening → net → closing carried forward.
   *  Money held in another currency also moves with the rate: "effect of exchange rates" closes the gap. */
  function cashFlow(raw, S, opts) {
    S = S || raw.settings || {}; opts = opts || {}; const base = S.currency || 'XAF';
    const ML = moneyLedger(raw, S); const L = opts.ledger || ML.lines; const op = openingCash(raw, S); const om = openingMoney(raw, S);
    const start = op.date || ''; // movements before the starting capital date are already in it
    const live = L.filter((x) => !start || x.date >= start).filter((x) => !opts.account || x.account === opts.account);
    const periods = cfPeriods(opts.from, opts.to, opts.by || 'month');
    const openAcc = opts.account ? num(op.accounts[opts.account]) : op.total;
    let bal = openAcc + live.filter((x) => x.date < opts.from).reduce((a, x) => a + x.dir * x.amount, 0);
    const rows = {}; // key → {section, label, cells:[], total}
    const cols = periods.map((p) => {
      const inP = live.filter((x) => x.date >= p.from && x.date <= p.to); const c = { key: p.key, from: p.from, to: p.to, opening: bal, sec: { in: 0, out: 0, inv: 0, fin: 0, mv: 0 } };
      inP.forEach((x) => { const r = rows[x.key] = rows[x.key] || { key: x.key, section: x.section, label: cfRow(x.key)[1], dir: x.dir, cells: periods.map(() => 0), total: 0 }; const i = periods.indexOf(p); r.cells[i] += x.dir * x.amount; r.total += x.dir * x.amount; c.sec[x.section] += x.dir * x.amount; });
      c.operating = c.sec.in + c.sec.out; c.net = c.operating + c.sec.inv + c.sec.fin + c.sec.mv; c.closing = bal + c.net; bal = c.closing; return c;
    });
    // money in another currency: what it is worth at the rate of each period's last day
    const foreign = ML.AP.list.some((a) => a.currency !== base && (!opts.account || a.name === opts.account));
    const fxAt = (d) => (!foreign || (start && d < start) ? 0 : accountBalances(raw, S, d, { ledger: ML, opening: om }).rows.filter((r) => r.currency !== base && (!opts.account || r.name === opts.account)).reduce((a, r) => a + r.fx, 0));
    let fxTotal = 0;
    cols.forEach((c) => { const end = fxAt(c.to), before = fxAt(addDays(c.from, -1)); c.fx = foreign ? end - before : 0; c.closingAtRate = c.closing + end; fxTotal += c.fx; });
    const order = Object.keys(CF_ROWS); const sort = (a, b) => { const ia = order.indexOf(a.key), ib = order.indexOf(b.key); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || Math.abs(b.total) - Math.abs(a.total); };
    const sections = CF_SECTIONS.map(([k, label]) => ({ key: k, label, rows: Object.values(rows).filter((r) => r.section === k).sort(sort), total: cols.reduce((a, c) => a + c.sec[k], 0) }));
    return { periods: cols, sections, opening: cols.length ? cols[0].opening : bal, closing: cols.length ? cols[cols.length - 1].closing : bal, foreign,
      closingAtRate: cols.length ? cols[cols.length - 1].closingAtRate : bal,
      totals: { in: sections[0].total, out: sections[1].total, operating: sections[0].total + sections[1].total, inv: sections[2].total, fin: sections[3].total, mv: sections[4].total, fx: fxTotal, net: cols.reduce((a, c) => a + c.net, 0) }, startDate: start };
  }
  /** money on hand now (or at a date), by account name, at the home value it was recorded at; value = at the rate of the day */
  function cashPosition(raw, S, asOf) {
    S = S || raw.settings || {}; const ab = accountBalances(raw, S, asOf); const acc = {};
    ab.rows.forEach((r) => { if (r.n || r.opening || Math.abs(r.book) > 0.005) acc[r.name] = (acc[r.name] || 0) + r.book; });
    return { accounts: acc, total: Object.values(acc).reduce((a, v) => a + v, 0), value: ab.total, since: ab.since, rows: ab.rows };
  }
  /** the main place's name: the one given in Settings, else the business's own name (the words the app starts
   *  with, like "Main location" or "Main store", are only placeholders) */
  const GENERIC_MAIN = ['Main location', 'Main warehouse', 'Main store', 'Main room', 'Main shop'];
  function mainPlaceName(S) {
    S = S || {}; const n = String(S.mainLocationName || '').trim();
    return n && !GENERIC_MAIN.includes(n) ? n : String(S.businessName || '').trim() || n || 'Main location';
  }
  /** the business's places: the main location (named in Settings) and its branches, each with a country */
  function placesOf(raw, S) {
    S = S || raw.settings || {}; const home = homeCountry(S);
    const main = { id: 'main', main: true, name: mainPlaceName(S), type: S.mainLocationType || '', country: S.mainLocationCountry || home, manager: S.mainLocationManager || '' };
    return [main].concat((raw.locations || []).filter((l) => l && l.id && !l.archived && !l.deleted).map((l) => Object.assign({}, l, { country: l.country || home })));
  }
  /** What is where: for each place, its goods at cost and its own money (cash, mobile money, bank, each in its own
   *  currency); money that belongs to the company, by country; goods bought abroad and not shipped yet; and what is
   *  on the way (at sea, or moving between branches). value = at the rate of the day (from accountBalances). */
  function whereIs(raw, S, C, AB) {
    S = S || raw.settings || {}; const base = S.currency || 'XAF'; const home = homeCountry(S);
    AB = AB || accountBalances(raw, S); const places = placesOf(raw, S); const byP = {}; places.forEach((p) => (byP[p.id] = p));
    const rows = []; const idx = {};
    const row = (key, name, kind, country) => { if (!idx[key]) { idx[key] = { key, name, kind, country, goods: 0, cash: {}, mobile: {}, bank: {}, money: 0, total: 0 }; rows.push(idx[key]); } return idx[key]; };
    places.forEach((p) => row(p.id, p.name, 'place', p.country));
    let onTheWay = 0;
    (raw.lots || []).forEach((l) => {
      const x = C.lotX[l.id]; if (!x) return; const u = num(x.landedUnit) || num(x.paidX);
      if (x.stage === 'warehouse') {
        onTheWay += num(x.moving) * u; if (x.reservedFor) return;
        const av = Math.max(0, num(x.available)); if (!(av > 0)) return;
        const parts = Object.entries(x.byLoc || {}).filter(([, q]) => q > 0); const all = parts.reduce((a, [, q]) => a + q, 0); if (!all) return;
        parts.forEach(([k, q]) => { const p = byP[k] || { name: 'Other place', country: home }; row(k, p.name, 'place', p.country).goods += av * u * q / all; });
      } else if (x.stage === 'us') { const c = l.buyCountry || S.buyCountry || (l.currency && l.currency !== base ? HOME_COUNTRY[l.currency] : '') || 'US'; row('abroad:' + c, 'Bought, not shipped yet', 'abroad', c).goods += num(l.qty) * u; }
      else onTheWay += num(l.qty) * u;
    });
    AB.rows.forEach((a) => {
      if (!(a.used || Math.abs(a.bal) > 0.005) || Math.abs(a.bal) < 0.005) return;
      const loc = accLoc(a); const p = loc && byP[loc];
      const r = p ? idx[loc] : row('co:' + (a.country || home), 'Head Office', 'company', a.country || home);
      const k = a.kind === 'mobile' ? 'mobile' : a.kind === 'bank' ? 'bank' : 'cash';
      r[k][a.currency] = (r[k][a.currency] || 0) + a.bal; r.money += a.value;
    });
    rows.forEach((r) => (r.total = r.goods + r.money));
    // countries: home first, then the others by name of their code; in each, places then company
    const countries = [...new Set(rows.map((r) => r.country))].sort((a, b) => (a === home ? -1 : b === home ? 1 : a.localeCompare(b)));
    const order = { place: 0, abroad: 1, company: 2 };
    const groups = countries.map((c) => { const list = rows.filter((r) => r.country === c && (r.total || r.kind === 'place')).sort((a, b) => order[a.kind] - order[b.kind]); return { country: c, rows: list, goods: list.reduce((a, r) => a + r.goods, 0), money: list.reduce((a, r) => a + r.money, 0), total: list.reduce((a, r) => a + r.total, 0) }; }).filter((g) => g.rows.length);
    return { rows, groups, onTheWay, places };
  }
  /** What the business is worth today: what it has (money at the rate of the day, stock and goods on the way at
   *  cost, what customers owe, equipment) minus what it owes (supplier bills — in their currency, at the rate of the
   *  day — and loans). And why it changed since the starting position: profit (opts.profit, from Profit & Loss),
   *  exchange rates, owners' money in or out, and anything else (records before the start, stock found…). */
  function netWorth(raw, S, C, opts) {
    opts = opts || {}; S = S || (C && C.S) || raw.settings || {}; const base = S.currency || 'XAF'; const day = opts.today || localDay();
    const rates = Object.assign({}, opts.rates || {}); const rt = (c) => (c === base ? 1 : num(rates[c]) || rateOf(S, c));
    const ML = moneyLedger(raw, S); const om = openingMoney(raw, S); const AB = accountBalances(raw, S, '', { ledger: ML, opening: om, rates });
    const money = AB.rows.filter((r) => r.used || Math.abs(r.bal) > 0.005);
    const cash = {}; money.forEach((r) => { cash[r.currency] = (cash[r.currency] || 0) + r.bal; });
    const moneyT = money.reduce((a, r) => a + r.value, 0);
    // stock in the shop / warehouse at cost, and goods bought but not arrived yet (or moving between branches)
    let stock = 0;
    Object.values(C.prodX || {}).forEach((px) => { stock += num(px.stockValue); });
    const where = whereIs(raw, S, C, AB);
    const transit = where.onTheWay + where.rows.filter((r) => r.kind === 'abroad').reduce((a, r) => a + r.goods, 0);
    const receivables = (raw.sales || []).reduce((a, s) => { const x = C.saleX[s.id]; return a + (x && x.status !== 'cancelled' && s.status !== 'cancelled' ? Math.max(0, num(x.balance)) : 0); }, 0);
    const equipment = (raw.assets || []).length ? assetTotals((raw.assets || []).filter((a) => !assetGone(a)), S, day, day).book : 0;
    // what we owe suppliers, in each bill's currency
    const owe = {}; let payBook = 0;
    (raw.bills || []).forEach((b) => {
      if (b.status === 'cancelled') return; const t = billTotals(b, S); if (!(t.balance > 0.005)) return; const c = b.currency || base;
      const o = owe[c] = owe[c] || { currency: c, owed: 0, book: 0, value: 0, n: 0 }; o.owed += t.balance; o.book += t.balanceX; o.value += t.balance * rt(c); o.n++; payBook += t.balanceX;
    });
    const payables = Object.values(owe); const payT = payables.reduce((a, o) => a + o.value, 0);
    // loans: a loan in another currency is repaid in that currency, so it moves with the rate too
    const cap = capitalSummary(raw, { today: day }); let loans = 0, loanBook = 0;
    Object.values(cap.loans).forEach((y) => { const c = y.l.currency || base; const k = c !== base && num(y.l.fxRate) > 0 ? rt(c) / num(y.l.fxRate) : 1; loanBook += y.outstanding; loans += y.outstanding * k; });
    const assets = moneyT + stock + transit + receivables + equipment, advancesT = Math.max(0, advances(raw).held), liabilities = payT + loans + advancesT, net = assets - liabilities;
    // why it changed since the starting position
    const since = om.date || '';
    const unrealMoney = money.reduce((a, r) => a + r.fx, 0), unrealBills = payables.reduce((a, o) => a + (o.book - o.value), 0), unrealLoans = loanBook - loans;
    const realized = ML.realized.filter((x) => !since || x.date >= since).reduce((a, x) => a + x.amount, 0);
    const exchange = unrealMoney + unrealBills + unrealLoans + realized;
    const ownersIn = (raw.capital || []).filter((e) => isCapEntry(e) && !e.opening && (!since || String(e.date || '') >= since) && String(e.date || '') <= day && (e.type === 'injection' || e.type === 'drawing')).reduce((a, e) => a + (e.type === 'injection' ? 1 : -1) * Math.max(0, num(e.amount)), 0);
    const start = cap.start ? cap.start.has - cap.start.loans - num(cap.start.payables) : null;
    const profit = opts.profit === undefined || opts.profit === null ? null : num(opts.profit);
    const other = start === null || profit === null ? null : net - (start + profit + exchange + ownersIn);
    return { date: day, base, rates: Object.assign({}, ...Object.keys(cash).concat(Object.keys(owe)).filter((c) => c !== base).map((c) => ({ [c]: rt(c) }))),
      money, cash, moneyT, stock, transit, receivables, equipment, payables, payT, loans, advances: advancesT, assets, liabilities, net, where,
      exchange: { total: exchange, money: unrealMoney, bills: unrealBills, loans: unrealLoans, realized, lines: ML.realized }, since, start, profit, owners: ownersIn, other };
  }
  const ACT_TYPES = { sales: 'Sales', payments: 'Payments', deposits: 'Payments', lots: 'Purchases', products: 'Items & prices', shipments: 'Containers', adjustments: 'Stock & losses', losses: 'Stock & losses', claims: 'Returns & claims', cargo: 'Customer goods', transfers: 'Transfers', audits: 'Stock counts', customers: 'Customers', handovers: 'Cash handover', bills: 'Suppliers & bills', suppliers: 'Suppliers & bills', expenses: 'Expenses', settings: 'Settings & team', members: 'Settings & team', locations: 'Settings & team', reminders: 'Reminders', assets: 'Assets', funders: 'Capital & loans', loans: 'Capital & loans', capital: 'Capital & loans', staff: 'Staff', attendance: 'Attendance', leaves: 'Leave', payroll: 'Payroll', tills: 'Cash handover', riders: 'Settings & team', ridercash: 'Cash handover' };
  /** L = lookups {product(id), customer(id), loc(id), ship(id), F(amount), money(v,cur)} → [{type, text, reason, amount, ref}] (one change can produce several lines) */
  function describeChange(col, b, a, L) {
    const out = []; const type = ACT_TYPES[col] || col; const push = (text, extra) => out.push(Object.assign({ type, text }, extra || {}));
    const n = (x) => num(x); const F = L.F || ((v) => String(Math.round(v)));
    if (col === 'sales' && a && ((a.approvals || []).length > ((b && b.approvals) || []).length)) {
      const WHAT = { cancel: 'a cancellation', returns: 'a return / refund', discount: 'a discount or low price', credit: 'credit over the limit' };
      (a.approvals || []).slice(((b && b.approvals) || []).length).forEach((x) => push(x.by + ' approved ' + (WHAT[x.action] || x.action) + ' for ' + (x.for || 'staff') + ' on sale ' + (a.no || ''), { ref: a.no }));
    }
    if (col === 'sales') {
      const doc = a || b; const ref = doc.no || ''; const cust = doc.customerName || 'Walk-in customer';
      const items = (d) => (d.lines || []).map((l) => n(l.qty) + ' × ' + (l.name || L.product(l.productId))).join(', ');
      const total = (d) => { const t = saleTotals(d); return t.total; };
      if (!b && a) push('Sold ' + items(a) + ' to ' + cust + ' — ' + F(total(a)) + (a.delivered === false ? ' (reserved, not picked up)' : ''), { ref, amount: total(a), reason: a.notes || '' });
      else if (b && !a) push('Deleted sale ' + ref, { ref });
      else {
        if (b.status !== 'cancelled' && a.status === 'cancelled') push('Cancelled sale ' + ref + ' (' + cust + ', ' + F(total(b)) + ')', { ref, reason: a.cancelReason || '', amount: -total(b) });
        const lb = JSON.stringify((b.lines || []).map((l) => [l.productId, l.qty, l.unitPrice])), la = JSON.stringify((a.lines || []).map((l) => [l.productId, l.qty, l.unitPrice]));
        if (lb !== la) push('Changed items on ' + ref + ': ' + items(b) + ' → ' + items(a) + ' (' + F(total(b)) + ' → ' + F(total(a)) + ')', { ref });
        if (n(b.discount) !== n(a.discount)) push('Changed discount on ' + ref + ': ' + F(n(b.discount)) + ' → ' + F(n(a.discount)), { ref });
        const pb = new Map((b.payments || []).map((p) => [p.id, p])), pa = new Map((a.payments || []).map((p) => [p.id, p]));
        pa.forEach((p, id) => { if (!pb.has(id)) out.push({ type: 'Payments', text: (n(p.amount) < 0 ? 'Refunded ' + F(-n(p.amount)) : 'Received ' + F(n(p.amount))) + ' by ' + (p.method || 'Cash') + (p.account ? ' to ' + p.account : '') + (p.ref ? ' (txn ' + p.ref + ')' : '') + (n(p.fee) > 0 ? ' + ' + F(n(p.fee)) + ' charges' : '') + ' — ' + ref + ', ' + cust, ref: p.ref || ref, amount: n(p.amount), reason: n(p.amount) < 0 ? (p.ref || '') : '' }); });
        pb.forEach((p, id) => { if (!pa.has(id)) out.push({ type: 'Payments', text: 'Deleted a payment of ' + F(n(p.amount)) + ' (' + (p.method || '') + ') from ' + ref, ref, amount: -n(p.amount), reason: a.lastPaymentDeleteReason || '' }); });
        (a.lines || []).forEach((l, i) => { const rb = ((b.lines || [])[i] || {}).returns || []; (l.returns || []).slice(rb.length).forEach((r) => push('Return: ' + n(r.qty) + ' × ' + (l.name || L.product(l.productId)) + ' on ' + ref + (r.restock ? ' — back to stock' : ' — written off'), { ref, reason: [r.reason, r.note].filter(Boolean).join(' · ') })); });
        { const tb = tripsOf(b), ta = tripsOf(a); const say = (t) => push(t, { ref }); const l = ta[ta.length - 1], o = tb.find((x) => l && x.id === l.id);
          tb.forEach((x) => { if (!ta.some((y) => y.id === x.id)) say('Took ' + ref + ' back from the rider ' + x.riderName); });
          if (l && !o) say('Gave ' + ref + ' to the rider ' + l.riderName); if (l && l.pickedAt && !(o && o.pickedAt)) say(l.riderName + ' picked up ' + ref);
          if (l && l.result && !(o && o.result)) push(l.riderName + (l.result === 'failed' ? ' could not deliver ' : ' delivered ') + ref, { ref, reason: [l.reason, l.note].filter(Boolean).join(' · ') });
          if (o && l.momoOk && !o.momoOk) say('Checked the mobile money of ' + ref); }
        if (!b.delivered && a.delivered && a.status !== 'cancelled' && !isDelivery(a)) push('Customer picked up ' + ref, { ref });
        if ((b.customerId || '') !== (a.customerId || '')) push('Changed customer on ' + ref + ': ' + (b.customerName || 'Walk-in') + ' → ' + (a.customerName || 'Walk-in'), { ref });
        if (!out.length) push('Updated sale ' + ref, { ref });
      }
      return out;
    }
    if (col === 'adjustments') { const d = a || b; const q = n(d.qty); push((b && !a ? 'Deleted stock correction: ' : q < 0 ? 'Removed ' : 'Added ') + Math.abs(q) + ' × ' + L.product(d.productId) + ' at ' + L.loc(d.locationId), { reason: [d.reason, d.notes].filter(Boolean).join(' · ') }); return out; }
    if (col === 'claims') {
      const d = a || b; const who = (d.party && d.party.name) || ''; const m = (v) => (L.F ? L.F(v) : v);
      if (!b) push((d.kind === 'return' ? 'Sent back to ' : 'Claim against ') + who + ': ' + (d.lines || []).map((l) => n(l.qty) + ' × ' + L.product(l.productId)).join(', ') + ' — ' + m(n(d.amount)) + ' owed', { ref: d.no, reason: d.reason || '' });
      else if (a) { const got = (x) => (x.received || []).reduce((s, r) => s + n(r.amount), 0); if (got(a) > got(b)) push('Received ' + m(got(a) - got(b)) + ' from ' + who, { ref: d.no }); if (a.status === 'closed' && b.status !== 'closed') push((a.outcome === 'writtenOff' ? 'Wrote off ' : 'Settled ') + (d.no || '') + ' with ' + who, { ref: d.no, reason: a.writeOffNote || '' }); }
      return out;
    }
    if (col === 'cargo') {
      const d = a || b; const who = d.customerName || 'a customer'; const paid = (x) => ((x && x.payments) || []).length;
      if (!b) push('Customer goods ' + (d.no || '') + ' for ' + who + ': ' + (d.description || '') + (n(d.invoiceUsd) ? ' — invoice $' + n(d.invoiceUsd) : ''), { ref: d.no });
      else if (!a) push('Deleted customer goods ' + (d.no || '') + ' of ' + who, { ref: d.no });
      else { if (paid(a) > paid(b)) { const p = a.payments[a.payments.length - 1]; push('Payment from ' + who + ': ' + (p.currency === 'USD' ? '$' + n(p.amount) : (L.F ? L.F(n(p.amount)) : n(p.amount))) + ' · ' + (d.no || ''), { ref: d.no }); }
        if ((b.shipmentId || '') !== (a.shipmentId || '')) push((d.no || 'Customer goods') + (a.shipmentId ? ' put in ' + L.ship(a.shipmentId) : ' taken out of ' + L.ship(b.shipmentId)), { ref: d.no });
        if (!b.handedAt && a.handedAt) push((d.no || 'Customer goods') + ' handed over to ' + who, { ref: d.no });
        if (n(b.invoiceUsd) !== n(a.invoiceUsd)) push((d.no || 'Customer goods') + ': invoice $' + n(b.invoiceUsd) + ' → $' + n(a.invoiceUsd), { ref: d.no }); }
      return out;
    }
    if (col === 'losses') {
      const d = a || b; const what = (d.lines || []).map((l) => n(l.qty) + ' × ' + L.product(l.productId)).join(', '); const why = lossCause(d.cause).label;
      if (!b) push((a.status === 'approved' ? 'Recorded loss ' : 'Reported loss ') + (d.no || '') + ': ' + what + ' at ' + L.loc(d.locationId), { ref: d.no, reason: [why, d.notes].filter(Boolean).join(' · ') });
      else if (a && b.status !== a.status) push((a.status === 'approved' ? 'Approved' : a.status === 'rejected' ? 'Rejected' : a.status === 'withdrawn' ? 'Withdrew' : 'Updated') + ' loss ' + (d.no || '') + ': ' + what, { ref: d.no, reason: [why, a.decisionNote].filter(Boolean).join(' · ') });
      else if (a) push('Edited loss ' + (d.no || '') + ': ' + what, { ref: d.no, reason: why });
      return out;
    }
    if (col === 'riders') { const d = a || b; push((b ? 'Changed the rider ' : 'Added the rider ') + (d.name || '') + ': ' + n(d.pct) + '% of the delivery fee' + (num(d.limit) ? ', cash limit ' + F(n(d.limit)) : '')); return out; }
    if (col === 'ridercash') {
      const d = a || b; const who = d.riderName || 'a rider'; const x = { ref: d.no, amount: n(d.cash), reason: d.note || '' };
      if (a && a.status === 'cancelled') push('Cancelled ' + (d.type === 'payout' ? 'the payment to ' : 'the cash handover of ') + who + ' (' + F(n(d.cash)) + ')', x);
      else if (a && a.status === 'confirmed') push(d.type === 'payout' ? 'Paid ' + F(n(d.cash)) + ' to the rider ' + who : 'Received ' + F(n(d.cash)) + ' from the rider ' + who + (n(d.short) > 0 ? ' — ' + F(n(d.short)) + ' missing' : ''), x);
      else if (a) push(who + ' hands over ' + F(n(d.declared)), x);
      return out;
    }
    if (col === 'deposits') {
      const d = a || b; const who = d.customerName || 'customer'; if (!b) push('Advance of ' + F(n(d.amount)) + ' from ' + who + ' by ' + (d.method || 'Cash'), { ref: d.no, amount: n(d.amount) });
      else if (a && a.deleted && !b.deleted) push('Removed the advance ' + (d.no || '') + ' of ' + who, { ref: d.no, reason: a.deleteReason || '' });
      else if (a) (a.refunds || []).slice((b.refunds || []).length).forEach((r) => push('Gave back ' + F(n(r.amount)) + ' of the advance of ' + who, { ref: d.no, amount: n(r.amount) }));
      return out;
    }
    if (col === 'transfers') {
      const d = a || b; const what = (d.lines || []).map((l) => n(l.qty) + ' × ' + L.product(l.productId)).join(', '); const route = L.loc(d.from) + ' → ' + L.loc(d.to);
      const asked = (d.lines || []).filter((l) => n(l.reqQty) > 0).map((l) => n(l.reqQty) + ' × ' + L.product(l.productId)).join(', ');
      if (a && a.status === 'requested' && !b) { push('Asked for ' + asked + ' ' + route, { ref: d.no, reason: a.requestNote || '' }); return out; }
      if (a && b && b.status === 'requested') { if (a.status === 'in_transit') push('Sent ' + what + ' ' + route + ' (asked: ' + asked + ')', { ref: d.no }); else if (a.status === 'cancelled') push((a.declined ? 'Refused' : 'Cancelled') + ' request ' + (d.no || '') + ' ' + route, { ref: d.no, reason: a.cancelReason || '' }); else push('Changed request ' + (d.no || '') + ' ' + route + ': ' + asked, { ref: d.no }); return out; }
      if (!b) push('Sent ' + what + ' ' + route + (d.carrier ? ', carried by ' + d.carrier : ''), { ref: d.no, reason: d.reason || '' });
      else if (a && b.status !== a.status && a.status === 'received') { const short = (a.lines || []).reduce((s, l) => s + Math.max(0, n(l.qty) - n(l.receivedQty ?? l.qty)), 0); push('Received transfer ' + (d.no || '') + ' ' + route + (short ? ' — ' + short + ' unit(s) missing' : ' in full'), { ref: d.no, reason: a.receiveNote || '' }); }
      else if (a && a.status === 'cancelled' && b.status !== 'cancelled') push('Cancelled transfer ' + (d.no || '') + ' ' + route, { ref: d.no });
      else push('Updated transfer ' + (d.no || '') + ' ' + route, { ref: d.no });
      return out;
    }
    if (col === 'lots') {
      const d = a || b; const it = L.product(d.productId); const price = L.money ? L.money(d.unitCost, d.currency || 'USD') : d.unitCost;
      if (!b) push('Purchased ' + n(d.qty) + ' × ' + it + ' at ' + (d.vendor || d.sourceType || 'store') + ' — ' + price + ' each' + (d.reservedFor ? ' (for ' + L.customer(d.reservedFor) + ')' : ''), { ref: d.poNumber || '' });
      else if (!a) push('Deleted purchase line ' + n(b.qty) + ' × ' + it);
      else {
        const ch = []; if (n(b.qty) !== n(a.qty)) ch.push('qty ' + n(b.qty) + ' → ' + n(a.qty)); if (n(b.unitCost) !== n(a.unitCost)) ch.push('price ' + n(b.unitCost) + ' → ' + n(a.unitCost));
        if ((b.shipmentId || '') !== (a.shipmentId || '')) ch.push(a.shipmentId ? 'put in ' + L.ship(a.shipmentId) : 'taken out of ' + L.ship(b.shipmentId));
        if (n(b.recvMissing) !== n(a.recvMissing)) ch.push(n(a.recvMissing) + ' missing on arrival'); if (n(b.recvDamaged) !== n(a.recvDamaged)) ch.push(n(a.recvDamaged) + ' damaged on arrival');
        push('Purchase of ' + it + ': ' + (ch.join(', ') || 'edited'));
      }
      return out;
    }
    if (col === 'products') {
      const d = a || b; if (!b) { push('New item: ' + d.name + (d.category ? ' (' + d.category + ')' : '')); return out; } if (!a) { push('Deleted item ' + b.name); return out; }
      const ch = []; [['priceMax', 'price'], ['priceMin', 'minimum price'], ['priceWholesale', 'wholesale price'], ['markup', 'markup %'], ['bulkQty', 'bulk qty']].forEach(([k, l]) => { if ((b[k] ?? '') !== (a[k] ?? '')) ch.push(l + ' ' + (b[k] ?? 'auto') + ' → ' + (a[k] ?? 'auto')); });
      if (b.name !== a.name) ch.push('renamed from "' + b.name + '"'); if ((b.image || '') !== (a.image || '')) ch.push('photo ' + (a.image ? 'changed' : 'removed')); if (!b.archived && a.archived) ch.push('archived'); if ((b.barcode || '') !== (a.barcode || '')) ch.push('barcode ' + (a.barcode || 'removed'));
      push('Item ' + a.name + ': ' + (ch.join(', ') || 'details edited')); return out;
    }
    if (col === 'shipments') {
      const d = a || b; const nm = d.name || d.containerNo || 'container';
      if (!b) { push('Created ' + nm + (d.containerNo ? ' (' + d.containerNo + ')' : '')); return out; } if (!a) { push('Deleted ' + nm); return out; }
      [['etd', 'ETD'], ['eta', 'ETA']].forEach(([k, l]) => { if ((b[k] || '') !== (a[k] || '')) push(nm + ': ' + l + ' ' + (b[k] ? b[k] + ' → ' : '') + (a[k] || 'removed')); });
      if ((b.carrier || '') !== (a.carrier || '')) push(nm + ': shipping line ' + (b.carrier ? b.carrier + ' → ' : '') + (a.carrier || 'removed'));
      if (b.status !== a.status) push(nm + ' moved to ' + ((SHIP_STATUSES.find((x) => x[0] === a.status) || [0, a.status])[1]) + (a.status === 'received' ? ' at ' + L.loc(a.locationId) : ''));
      const cb = new Map((b.costs || []).map((c) => [c.id, c])), ca = new Map((a.costs || []).map((c) => [c.id, c]));
      ca.forEach((c, id) => { const old = cb.get(id); const amt = L.money ? L.money(c.amount, c.currency) : c.amount; if (!old) push('Added cost to ' + nm + ': ' + c.category + ' ' + amt + (c.paidTo ? ' (paid to ' + c.paidTo + ')' : ''), { reason: c.label || '' }); else if (n(old.amount) !== n(c.amount) || old.currency !== c.currency) push('Changed cost on ' + nm + ': ' + c.category + ' ' + (L.money ? L.money(old.amount, old.currency) : old.amount) + ' → ' + amt); });
      cb.forEach((c, id) => { if (!ca.has(id)) push('Removed cost from ' + nm + ': ' + c.category + ' ' + (L.money ? L.money(c.amount, c.currency) : c.amount)); });
      if (!out.length) push(nm + ' details edited'); return out;
    }
    if (col === 'customers') { const d = a || b; if (!b) push('New customer ' + d.name + (d.phone ? ' (' + d.phone + ')' : '')); else if (!a) push('Deleted customer ' + b.name); else { const ch = []; if ((b.creditLimit ?? '') !== (a.creditLimit ?? '')) ch.push('credit limit ' + (b.creditLimit ?? 'default') + ' → ' + (a.creditLimit ?? 'default')); if (b.phone !== a.phone) ch.push('phone ' + (b.phone || '—') + ' → ' + (a.phone || '—')); if (b.type !== a.type) ch.push('type ' + (b.type || 'Retail') + ' → ' + a.type); if (b.name !== a.name) ch.push('renamed from ' + b.name); if (ch.length) push('Customer ' + a.name + ': ' + ch.join(', ')); } return out; }
    if (col === 'handovers') { const d = a || b; const tot = Object.values(d.declared || {}).reduce((s, v) => s + n(v), 0) + n(d.payouts); if (a && a.status === 'confirmed' && (!b || b.status !== 'confirmed')) push('Confirmed cash handover of ' + (d.userName || 'staff') + ' for ' + d.date + ' — ' + F(tot) + (Math.abs(n(d.diff)) >= 1 ? (n(d.diff) < 0 ? ', short ' + F(-n(d.diff)) : ', over ' + F(n(d.diff))) : ', balanced'), { amount: tot }); else if (a) push('Handed over ' + F(tot) + ' for ' + d.date + (Math.abs(n(d.diff)) >= 1 ? (n(d.diff) < 0 ? ' — short ' + F(-n(d.diff)) : ' — over ' + F(n(d.diff))) : ' — balanced'), { amount: tot, reason: [d.payoutNote && 'paid out: ' + d.payoutNote, d.notes].filter(Boolean).join(' · ') }); return out; }
    if (col === 'bills') { const d = a || b; const sup = L.supplier ? L.supplier(d.supplierId) : ''; const m = (v) => (L.money ? L.money(v, d.currency) : v); if (!b) push('New bill from ' + sup + ': ' + m(d.amount) + (d.description ? ' — ' + d.description : '')); else if (a) { const pb = (b.payments || []).length; (a.payments || []).slice(pb).forEach((p) => push('Paid ' + m(p.amount) + ' to ' + sup + ' by ' + (p.method || '') + (p.ref ? ' (txn ' + p.ref + ')' : '') + (n(p.fee) > 0 ? ' + ' + m(n(p.fee)) + ' charges' : ''), { reason: d.description || '', ref: p.ref || billTxnId(d) })); if (a.status === 'cancelled' && b.status !== 'cancelled') push('Cancelled bill from ' + sup); if (!out.length) push('Edited bill from ' + sup); } else push('Deleted bill from ' + sup); return out; }
    if (col === 'audits') { const d = a || b; if (!b) push('Started a stock count at ' + L.loc(d.locationId) + (d.category ? ' (' + d.category + ')' : '')); else if (a && a.status === 'submitted' && b.status === 'draft') push('Finished stock count at ' + L.loc(d.locationId) + ': ' + (a.lines || []).length + ' item(s), ' + (a.lines || []).filter((l) => n(l.counted) !== n(l.system)).length + ' with a difference'); else if (a && a.status === 'applied' && b.status !== 'applied') push('Approved stock count at ' + L.loc(d.locationId) + ' — stock corrected'); return out; }
    if (col === 'expenses') { const d = a || b; push((b ? (a ? 'Edited' : 'Deleted') : 'Recorded') + ' expense: ' + d.category + ' ' + F(n(d.amount)), { reason: d.description || '', amount: n(d.amount) }); return out; }
    if (col === 'members') { const d = a || b; if (!b) push('Gave ' + d.name + ' access as ' + ((L.role && L.role(d.role)) || (ROLES[d.role] || { label: d.role }).label)); else if (!a) push('Removed ' + b.name + ' from the team'); else { const ch = []; if (b.role !== a.role) ch.push('role ' + ((L.role && L.role(b.role)) || b.role) + ' → ' + ((L.role && L.role(a.role)) || a.role)); if (JSON.stringify(b.perms || {}) !== JSON.stringify(a.perms || {})) ch.push('permissions changed'); if (b.active !== a.active) ch.push(a.active === false ? 'disabled' : 'enabled'); if ((b.locationId || '') !== (a.locationId || '')) ch.push('branch → ' + L.loc(a.locationId)); push('Team: ' + a.name + ' — ' + (ch.join(', ') || 'edited')); } return out; }
    if (col === 'settings') { const keys = Object.keys(Object.assign({}, b || {}, a || {})).filter((k) => !['updatedAt', 'createdAt', 'lastBackup', 'id', 'ownerId', 'ownerName'].includes(k) && JSON.stringify((b || {})[k]) !== JSON.stringify((a || {})[k])); if (keys.length) push('Changed settings: ' + keys.join(', ')); return out; }
    if (col === 'locations') { const d = a || b; push((b ? 'Edited' : 'Added') + ' branch ' + d.name + (a && a.archived ? ' (archived)' : '')); return out; }
    if (col === 'suppliers') { const d = a || b; if (!b) push('New supplier ' + d.name); return out; }
    if (col === 'reminders') { const d = a || b; if (!b) push('Sent payment reminder to ' + L.customer(d.customerId) + ' by ' + (d.channel || '') + ' — owes ' + F(n(d.balance)) + (d.status === 'failed' ? ' (FAILED: ' + d.error + ')' : '')); return out; }
    if (col === 'funders') { const d = a || b; const what = d.kind === 'debt' ? 'lender' : (d.role || 'owner').toLowerCase(); if (!b) push('Added ' + what + ' ' + d.name + (d.kind === 'equity' && num(d.stakePct) ? ' (' + num(d.stakePct) + '%)' : '')); else if (!a || a.deleted) push('Removed ' + what + ' ' + b.name); else push(d.name + ': ' + (num(b.stakePct) !== num(a.stakePct) ? 'share ' + num(b.stakePct) + '% → ' + num(a.stakePct) + '%' : 'details edited')); return out; }
    if (col === 'loans') { const d = a || b; if (!b) push('Loan ' + (d.name || '') + ' from ' + (L.funder ? L.funder(d.funderId) : 'lender') + ': ' + F(n(d.principal)) + ' at ' + n(d.ratePct) + '% over ' + n(d.termMonths) + ' months' + (d.opening ? ' (starting position)' : '')); else if (!a || a.deleted) push('Removed loan ' + (b.name || '')); else push('Loan ' + (d.name || '') + ' edited'); return out; }
    if (col === 'capital') { const d = a || b; const who = L.funder ? L.funder(d.funderId) : '';
      if (d.type === 'opening') { push((b ? 'Changed' : 'Set') + ' the starting capital position'); return out; }
      const t = CAPITAL_TYPES[d.type] || 'Capital entry'; const verb = !b ? '' : (!a || a.deleted) ? 'Deleted: ' : 'Edited: ';
      push(verb + (d.type === 'transfer' ? 'Share transfer of ' + n(d.stakePct) + '% from ' + who + ' to ' + (L.funder ? L.funder(d.toFunderId) : '') : t + (who ? ' — ' + who : '') + ': ' + F(n(d.amount)) + (d.type === 'repayment' && n(d.interest) ? ' (interest ' + F(n(d.interest)) + ')' : '')), { reason: d.note || '', amount: n(d.amount) }); return out; }
    if (col === 'assets') {
      const d = a || b; const nm = d.name || 'asset'; const st = (k) => (ASSET_STATUSES.find((x) => x[0] === k) || [0, k || 'In use'])[1];
      const price = (x) => (L.money ? L.money(num(x.price), x.currency || '') : num(x.price)) + (num(x.extraCosts) ? ' + ' + F(num(x.extraCosts)) + ' extra costs' : '');
      if (!b) { push('Registered asset ' + nm + (d.tag ? ' (' + d.tag + ')' : '') + ' — bought for ' + price(d) + (d.vendor ? ' from ' + d.vendor : '') + ', at ' + L.loc(d.locationId), { ref: d.tag || '' }); return out; }
      if (!a) { push('Deleted asset ' + nm, { ref: b.tag || '', reason: b.deleteReason || '' }); return out; }
      const ref = a.tag || '';
      if (!ASSET_GONE.includes(b.status) && ASSET_GONE.includes(a.status)) { const x = a.disposal || {}; push((a.status === 'sold' ? 'Sold asset ' + nm + (x.buyer ? ' to ' + x.buyer : '') + ' for ' + F(num(x.amount)) : 'Wrote off asset ' + nm + ' — ' + st(a.status)) + (x.bookValue !== undefined ? ' (value in books ' + F(num(x.bookValue)) + ', ' + (num(x.amount) - num(x.bookValue) >= 0 ? 'gain ' : 'loss ') + F(Math.abs(num(x.amount) - num(x.bookValue))) + ')' : ''), { ref, reason: x.reason || '', amount: num(x.amount) }); return out; }
      if (ASSET_GONE.includes(b.status) && !ASSET_GONE.includes(a.status)) { push('Put asset ' + nm + ' back in use (reversed ' + st(b.status).toLowerCase() + ')', { ref, reason: a.reverseReason || '' }); return out; }
      if ((b.locationId || 'main') !== (a.locationId || 'main')) push('Moved asset ' + nm + ': ' + L.loc(b.locationId) + ' → ' + L.loc(a.locationId), { ref, reason: a.lastMoveNote || '' });
      if ((b.assignedTo || '') !== (a.assignedTo || '')) push('Asset ' + nm + ' now with ' + (a.assignedTo || 'nobody') + (b.assignedTo ? ' (was ' + b.assignedTo + ')' : ''), { ref, reason: a.lastMoveNote || '' });
      if ((b.status || 'in_use') !== (a.status || 'in_use')) push('Asset ' + nm + ': ' + st(b.status) + ' → ' + st(a.status), { ref, reason: a.lastMoveNote || '' });
      const ch = []; if (num(b.price) !== num(a.price) || (b.currency || '') !== (a.currency || '') || num(b.extraCosts) !== num(a.extraCosts)) ch.push('cost ' + price(b) + ' → ' + price(a));
      if ((b.depMethod || '') !== (a.depMethod || '') || num(b.usefulLife) !== num(a.usefulLife) || num(b.residualValue) !== num(a.residualValue)) ch.push('depreciation ' + (a.depMethod === 'none' ? 'off' : num(a.usefulLife) + ' yrs, ' + (a.depMethod || 'straight')));
      if (b.name !== a.name) ch.push('renamed from "' + b.name + '"'); if ((b.image || '') !== (a.image || '')) ch.push('photo ' + (a.image ? 'changed' : 'removed'));
      [['nextServiceDate', 'next service'], ['insuranceUntil', 'insurance until'], ['registrationUntil', 'papers until'], ['warrantyUntil', 'warranty until']].forEach(([k, l]) => { if ((b[k] || '') !== (a[k] || '')) ch.push(l + ' ' + (a[k] || 'removed')); });
      if (ch.length) push('Asset ' + nm + ': ' + ch.join(', '), { ref }); else if (!out.length) push('Asset ' + nm + ' details edited', { ref });
      return out;
    }
    if (col === 'rota') {
      const d = a || b; const who = d.staffName || 'Staff'; const sh = a && a.shiftId ? a.shiftName || 'a shift' : null;
      push(!a ? who + ' back on their usual shift on ' + d.date : sh ? who + ' planned on ' + sh + ' on ' + d.date : who + ' given a day off on ' + d.date);
      return out;
    }
    if (col === 'attendance') {
      const d = a || b; const who = d.staffName || 'Staff'; const tm = (iso) => { const x = new Date(iso); return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
      if (!a) { push('Deleted the times of ' + who + ' on ' + d.date); return out; }
      const before = (b && b.events) || [], after = a.events || [];
      const added = after.length >= before.length && before.every((e, i) => JSON.stringify(e) === JSON.stringify(after[i])) ? after.slice(before.length) : null;
      if (added && !a.editedAt) added.forEach((e) => push(who + ': ' + (CLOCK[e.t] || e.t).toLowerCase() + ' at ' + tm(e.at)));
      else push('Corrected the times of ' + who + ' on ' + d.date + ': ' + after.map((e) => (CLOCK[e.t] || e.t) + ' ' + tm(e.at)).join(', '), { reason: a.note || '' });
      return out;
    }
    if (col === 'leaves') {
      const d = a || b; const lbl = (LEAVE_TYPES.find((x) => x[0] === d.type) || [0, 'leave'])[1].toLowerCase(); const when = d.from + (d.to && d.to !== d.from ? ' to ' + d.to : '');
      if (!a) push('Deleted ' + lbl + ' of ' + d.staffName + ' (' + when + ')');
      else if (!b) push((a.status === 'requested' ? d.staffName + ' asked for ' : 'Recorded ' ) + lbl + (a.status === 'requested' ? '' : ' for ' + d.staffName) + ': ' + when, { reason: a.reason || '' });
      else if (b.status !== a.status) push({ approved: 'Approved ', rejected: 'Declined ', cancelled: 'Cancelled ' }[a.status] + lbl + ' of ' + d.staffName + ' (' + when + ')');
      else push('Changed ' + lbl + ' of ' + d.staffName + ': ' + when);
      return out;
    }
    if (col === 'staff') { const d = a || b; push(!a ? 'Removed the file of ' + d.name : !b ? 'Added employee ' + a.name : (b.pay && a.pay && (num(b.pay.rate) !== num(a.pay.rate) || b.pay.type !== a.pay.type) ? 'Changed the pay of ' + a.name + ': ' + F(num(b.pay.rate)) + ' → ' + F(num(a.pay.rate)) + ' (' + a.pay.type + ')' : (b.active !== false && a.active === false ? a.name + ' left the business' : 'Updated the file of ' + a.name))); return out; }
    if (col === 'payroll') {
      const d = a || b;
      if (d.type === 'advance') { push(!b ? 'Gave a salary advance of ' + F(num(d.amount)) + ' to ' + d.staffName : a && a.status === 'cancelled' ? 'Cancelled the advance of ' + F(num(d.amount)) + ' to ' + d.staffName : 'Changed the advance of ' + d.staffName, { amount: num(d.amount), reason: d.note || '' }); return out; }
      if (a && a.status === 'paid' && (!b || b.status !== 'paid')) push('Paid ' + d.staffName + ' ' + F(num(a.net)) + ' for ' + d.month, { amount: num(a.net) });
      else if (b && b.status === 'paid' && a && a.status !== 'paid') push('Undid the salary payment of ' + d.staffName + ' for ' + d.month);
      else if (a) push('Saved the payslip draft of ' + d.staffName + ' for ' + d.month + ' — net ' + F(num(a.net)));
      return out;
    }
    if (col === 'tills') {
      const d = a || b; const sum = (o) => Object.values(o || {}).reduce((x, v) => x + num(v), 0);
      if (a && !b) push(d.fromName + ' handed the till to ' + d.toName + ' — counted ' + F(sum(a.counted)), { amount: sum(a.counted), reason: a.note || '' });
      else if (a && b && b.status === 'pending' && ['accepted', 'disputed'].includes(a.status)) push(d.toName + ' accepted the till from ' + d.fromName + ' — counted ' + F(sum(a.received)) + (a.status === 'disputed' ? ' (' + F(Math.abs(sum(a.received) - sum(a.counted))) + (sum(a.received) < sum(a.counted) ? ' less' : ' more') + ' than handed over)' : ''), { amount: sum(a.received), reason: a.receiveNote || '' });
      else if (a && a.status === 'cancelled') push(d.fromName + ' cancelled handing the till to ' + d.toName);
      else if (a && a.status === 'reviewed') push('Checked the till difference between ' + d.fromName + ' and ' + d.toName, { reason: a.reviewNote || '' });
      return out;
    }
    return out;
  }

  /* ---------------- business assets (things the business owns and uses, not for sale) ---------------- */
  const ASSET_CATS = ['Vehicles', 'Warehouse equipment', 'Tanks & storage', 'Generators & power', 'Computers & phones', 'Furniture & fittings', 'Tools & machines', 'Buildings', 'Land', 'Other'];
  const ASSET_LIFE = { Vehicles: 5, 'Warehouse equipment': 7, 'Tanks & storage': 10, 'Generators & power': 5, 'Computers & phones': 3, 'Furniture & fittings': 5, 'Tools & machines': 5, Buildings: 20, Land: 0, Other: 5 };
  const ASSET_STATUSES = [['in_use', 'In use'], ['idle', 'Not in use / stored'], ['repair', 'Under repair'], ['sold', 'Sold'], ['scrapped', 'Scrapped / thrown away'], ['stolen', 'Stolen / lost'], ['donated', 'Given away']];
  const ASSET_GONE = ['sold', 'scrapped', 'stolen', 'donated'];
  const DEP_METHODS = [['straight', 'Straight line — same amount each month'], ['declining', 'Declining — loses more in the first years'], ['none', 'None — keeps its value (land)']];
  /** Full cost in base currency: price × exchange rate + extra costs (shipping, customs, installation…). */
  function assetCost(a, S) { const base = S.currency || 'XAF'; const cur = a.currency || base; const r = cur === base ? 1 : (num(a.fxRate) || rateOf(S, cur)); return num(a.price) * r + num(a.extraCosts); }
  function assetStart(a) { return a.inServiceDate || a.purchaseDate || (a.createdAt || '').slice(0, 10); }
  function assetLife(a) { const v = a.usefulLife; return v === undefined || v === null || v === '' ? (ASSET_LIFE[a.category] ?? 5) : num(v); }
  function assetMethod(a) { return a.depMethod || (assetLife(a) > 0 ? 'straight' : 'none'); }
  /** Months of use from the start date to d. The first month counts only the days after the start; every later month counts as exactly 1 (so monthly charges are equal). */
  function assetMonths(start, d) {
    const [y0, m0, d0] = start.split('-').map(Number); const [y, m, dd] = d.split('-').map(Number);
    const dim0 = new Date(y0, m0, 0).getDate(); const dim = new Date(y, m, 0).getDate();
    if (y === y0 && m === m0) return Math.max(0, dd - d0) / dim0;
    return (dim0 - d0) / dim0 + ((y - y0) * 12 + (m - m0) - 1) + dd / dim;
  }
  /** Value in the books on date d (before any disposal). */
  function assetBookOn(a, S, d) {
    const cost = assetCost(a, S); const res = Math.max(0, Math.min(cost, num(a.residualValue))); const start = assetStart(a); const L = assetLife(a); const m = assetMethod(a);
    if (!start || !d || d < start || m === 'none' || L <= 0) return cost;
    const yrs = assetMonths(start, d) / 12;
    if (m === 'declining') { const r = Math.min(0.95, 2 / L); return Math.max(res, cost * Math.pow(1 - r, yrs)); }
    return Math.max(res, cost - (cost - res) * Math.min(1, yrs / L));
  }
  const assetGone = (a) => ASSET_GONE.includes(a.status);
  const assetDisposalDate = (a) => (assetGone(a) && a.disposal && a.disposal.date) || null;
  /** Everything about an asset's value on date asOf. */
  function assetValue(a, S, asOf) {
    const cost = assetCost(a, S); const start = assetStart(a); const dd = assetDisposalDate(a); const gone = !!(dd && dd <= asOf);
    const end = gone ? dd : asOf; const book = assetBookOn(a, S, end);
    const proceeds = gone ? num((a.disposal || {}).amount) : 0;
    const monthly = (() => { const m = assetMethod(a), L = assetLife(a); if (gone || m === 'none' || L <= 0) return 0; const res = Math.max(0, num(a.residualValue)); if (book <= res + 0.5) return 0; return m === 'declining' ? book * (1 - Math.pow(1 - Math.min(0.95, 2 / L), 1 / 12)) : Math.min(book - res, (cost - res) / (L * 12)); })();
    return { cost, start, owned: !start || start <= asOf, gone, book: gone ? 0 : book, bookAtDisposal: gone ? book : null, accumulated: cost - book, proceeds, gain: gone ? proceeds - book : 0, monthly, fullyDepreciated: assetMethod(a) !== 'none' && book <= Math.max(0, num(a.residualValue)) + 0.5 && cost > 0 };
  }
  /** Depreciation charged between two dates (inclusive), stopping at disposal. */
  function assetDepreciation(a, S, from, to) {
    const start = assetStart(a); const dd = assetDisposalDate(a); const end = dd && dd < to ? dd : to; const before = addDays(from, -1);
    if (!start || end < from || end <= start) return 0;
    const b0 = before < start ? assetCost(a, S) : assetBookOn(a, S, before); const b1 = assetBookOn(a, S, end); return Math.max(0, b0 - b1);
  }
  /** Totals for a set of assets: in use, cost, book value, depreciation and gains in [from, to]. */
  function assetTotals(list, S, from, to) {
    const t = { count: 0, cost: 0, book: 0, depreciation: 0, gain: 0, disposed: 0, proceeds: 0 };
    (list || []).forEach((a) => { const v = assetValue(a, S, to); if (!v.owned) return; t.depreciation += assetDepreciation(a, S, from, to); const dd = assetDisposalDate(a);
      if (dd && dd >= from && dd <= to) { t.gain += v.gain; t.disposed++; t.proceeds += v.proceeds; }
      if (!v.gone) { t.count++; t.cost += v.cost; t.book += v.book; } });
    return t;
  }
  /** Basic checks for a saved asset (used by the server). Returns an error message or ''. */
  function assetCheck(a) {
    if (!a || !String(a.name || '').trim()) return 'Asset name is required';
    for (const k of ['price', 'extraCosts', 'residualValue', 'usefulLife', 'fxRate']) if (a[k] !== undefined && a[k] !== '' && a[k] !== null && !(Number(a[k]) >= 0)) return 'Invalid ' + k;
    if (num(a.usefulLife) > 100) return 'Useful life is too long';
    if (a.status && !ASSET_STATUSES.some((x) => x[0] === a.status)) return 'Unknown asset status';
    if (ASSET_GONE.includes(a.status)) { const d = a.disposal || {}; if (!d.date) return 'Disposal date is required'; if (!String(d.reason || '').trim()) return 'A reason is required to sell or write off an asset'; if (a.purchaseDate && d.date < a.purchaseDate) return 'Disposal date is before the purchase date'; if (!(num(d.amount) >= 0)) return 'Invalid sale amount'; }
    return '';
  }
  /** Year-end book values from purchase until fully depreciated (max 25 rows). */
  function assetSchedule(a, S) {
    const start = assetStart(a); if (!start) return []; const rows = []; const y0 = +start.slice(0, 4); let prev = assetCost(a, S);
    for (let y = y0; y < y0 + 25; y++) { const end = y + '-12-31'; const dd = assetDisposalDate(a); const e = dd && dd < end ? dd : end; const b = assetBookOn(a, S, e); rows.push({ year: y, depreciation: Math.max(0, prev - b), book: b }); prev = b; if ((dd && dd <= end) || b <= Math.max(0, num(a.residualValue)) + 0.5 || assetMethod(a) === 'none') break; }
    return rows;
  }

  /* ================= Aahsso Bar & Resto =================
   * menu items (a dish, a drink by the bottle, a glass / shot of a bottle) are separate from stock items:
   *   uses: [{productId, qty}] — what one serving takes from stock (a bottle: 1; a shot: 1/25; a dish: its ingredients)
   * tables in areas; a table has one open tab (bill) at a time; each round of ordering is a ticket (rorders):
   *   new → accepted (by the waiter) → ready (kitchen / bar) → served; or rejected.
   * Paying the tab writes a normal sale whose lines take their ingredients from stock. */
  const VENUE_TYPES = [['bar', 'Bar'], ['restaurant', 'Restaurant'], ['both', 'Bar & restaurant']];
  const venueLabel = (v) => (VENUE_TYPES.find(([k]) => k === v) || VENUE_TYPES[2])[1];
  // Bar & Resto plans are sold per venue: how each group of plans is named on Billing and in the admin
  const VENUE_PLANS = [
    { key: 'bar', label: 'Bar', plural: 'Bars', title: 'Plans for bars', what: 'Drinks, tables, QR orders, glasses and cocktails' },
    { key: 'restaurant', label: 'Restaurant', plural: 'Restaurants', title: 'Plans for restaurants', what: 'Food, tables, QR orders and the kitchen' },
    { key: 'both', label: 'Bar & restaurant', plural: 'Bars & restaurants', title: 'Plans for bars & restaurants', what: 'A bar and a kitchen under one roof' },
  ];
  const venueStations = (vt) => (vt === 'bar' ? ['bar'] : vt === 'restaurant' ? ['kitchen'] : ['kitchen', 'bar']);
  const DRINK_CATS = ['Beers', 'Soft drinks', 'Wines', 'Spirits', 'Cocktails', 'Hot drinks', 'Drinks'];
  const MENU_CATS = { bar: ['Beers', 'Soft drinks', 'Wines', 'Spirits', 'Cocktails', 'Hot drinks'], restaurant: ['Starters', 'Mains', 'Grills', 'Sides', 'Desserts', 'Drinks'], both: ['Beers', 'Soft drinks', 'Wines', 'Spirits', 'Cocktails', 'Starters', 'Mains', 'Grills', 'Desserts'] };
  /** where an item is prepared: its own choice, else drinks at the bar and food in the kitchen (only stations the venue has) */
  function stationOf(item, vt) { const st = venueStations(vt || 'both'); if (item && st.includes(item.station)) return item.station; if (st.length === 1) return st[0]; return DRINK_CATS.includes(item && item.category) ? 'bar' : 'kitchen'; }
  /** a recipe cooked in a pot: its ingredients leave stock when it is cooked (adjustments with a cookId), not with each plate */
  const isBatch = (m) => !!m && m.kind === 'recipe' && !!m.batch;
  /** what one serving takes from stock: nothing for a dish cooked in a pot */
  const saleUses = (m) => (!m || isBatch(m) ? [] : m.uses || []);
  const menuKind = (m) => (m && m.kind) || ((m && m.uses && m.uses.length > 1) ? 'recipe' : (m && m.uses && m.uses.length === 1 && num(m.uses[0].qty) < 1) ? 'portion' : (m && m.uses && m.uses.length) ? 'stock' : 'plain');
  /** happy hour now? settings.happyHour = {on, from:'17:00', to:'19:00', days:[0..6], pct, cats:[]} */
  function hhActive(S, d) {
    const h = S && S.happyHour; if (!h || !h.on || !(num(h.pct) > 0)) return false; d = d || new Date();
    if (Array.isArray(h.days) && h.days.length && !h.days.includes(d.getDay())) return false;
    const hm = (s) => { const m = String(s || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
    const a = hm(h.from), b = hm(h.to), n = d.getHours() * 60 + d.getMinutes(); if (a === null || b === null) return false;
    return a <= b ? n >= a && n < b : n >= a || n < b; // 22:00 → 02:00 crosses midnight
  }
  /** the price now (happy hour applied when on, `hh` true and the item's category is covered) */
  function menuPrice(m, S, d, hh) {
    const p = num(m && m.price); if (!hh || !hhActive(S, d)) return p;
    const cats = (S.happyHour && S.happyHour.cats) || []; if (cats.length && !cats.includes(m.category)) return p;
    return Math.round(p * (1 - num(S.happyHour.pct) / 100));
  }
  /** how many servings stock allows (Infinity when the item takes nothing from stock) */
  function menuUnits(C, m, loc) {
    if (menuKind(m) === 'recipe') return Infinity; // dishes stay on the menu; recipeShort() tells the kitchen what is running out
    let n = Infinity; saleUses(m).forEach((u) => { const q = num(u.qty); if (!(q > 0)) return; const px = C.prodX[u.productId]; const av = px ? (loc && px.byLoc ? (px.byLoc[loc] !== undefined ? px.byLoc[loc] : px.available) : px.available) : 0; n = Math.min(n, Math.floor(av / q + 1e-9)); });
    return n;
  }
  /** the ingredients of a dish that are short for `servings` more (default 1): [{productId, need, have}] */
  function recipeShort(C, m, loc, servings) {
    const k = num(servings) || 1; const out = [];
    saleUses(m).forEach((u) => { const q = num(u.qty) * k; if (!(q > 0)) return; const px = C.prodX[u.productId]; const have = px ? (loc && px.byLoc && px.byLoc[loc] !== undefined ? px.byLoc[loc] : px.available) : 0; if (have < q - 1e-9) out.push({ productId: u.productId, need: q, have: Math.max(0, have) }); });
    return out;
  }
  /** take up to qty of a product from stock (oldest first); never fails — what is missing stays unallocated */
  function allocUpTo(C, lots, productId, qty, loc) {
    let need = num(qty); const out = [];
    lots.filter((l) => l.productId === productId && C.lotX[l.id] && !l.reservedFor).map((l) => ({ l, av: lotCap(C, l, null, loc) })).filter((c) => c.av > 1e-9)
      .sort((a, b) => ((a.l.expiry || '9999') < (b.l.expiry || '9999') ? -1 : (a.l.expiry || '9999') > (b.l.expiry || '9999') ? 1 : (a.l.purchaseDate || '') < (b.l.purchaseDate || '') ? -1 : 1))
      .forEach((c) => { if (need <= 1e-9) return; const take = Math.min(need, c.av); out.push({ lotId: c.l.id, qty: Math.round(take * 10000) / 10000 }); need -= take; });
    return out;
  }
  /** stock taken by qty servings of a menu item */
  function allocMenu(C, lots, m, qty, loc) { const out = []; saleUses(m).forEach((u) => { if (num(u.qty) > 0) allocUpTo(C, lots, u.productId, num(u.qty) * num(qty), loc).forEach((a) => out.push(a)); }); return out; }
  /** a tab's lines: every ticket that was not rejected, the same item at the same price merged */
  /** items handed back on an open bill (Bar & Resto): { 'menuId|price': qty } — they come off the bill */
  function tabReturned(tab) { const r = {}; ((tab && tab.returns) || []).forEach((x) => { const k = x.menuId + '|' + num(x.price); r[k] = (r[k] || 0) + num(x.qty); }); return r; }
  function tabLines(tab, orders) {
    const m = new Map(); const back = tabReturned(tab);
    (orders || []).filter((o) => o.tabId === tab.id && o.status !== 'rejected').forEach((o) => (o.lines || []).forEach((l) => {
      const k = l.menuId + '|' + num(l.price); const x = m.get(k) || { menuId: l.menuId, name: l.name, price: num(l.price), qty: 0, category: l.category || '', station: l.station || '' };
      x.qty += num(l.qty); m.set(k, x);
    }));
    m.forEach((x, k) => { if (back[k]) x.qty = Math.max(0, Math.round((x.qty - back[k]) * 1000) / 1000); });
    return [...m.values()].filter((x) => x.qty > 0);
  }
  /** one ticket's state for people: what to do next and how late it is */
  function orderState(o, now) {
    const t0 = new Date(o.createdAt || 0).getTime(); const mins = Math.max(0, Math.round(((now || Date.now()) - t0) / 60000));
    return { mins, late: ['new', 'accepted'].includes(o.status) && mins >= 15, label: ({ new: 'New', accepted: 'Preparing', ready: 'Ready', served: 'Served', rejected: 'Rejected' })[o.status] || o.status };
  }
  /** a customer's order from the QR menu: checked against the live menu (prices from the server, never the phone) */
  function validateMenuOrder(body, menu, S, now) {
    const b = body && typeof body === 'object' ? body : {};
    const name = cut(b.name, 60); // optional at the table: the restaurant shows "Guest"
    const items = Array.isArray(b.items) ? b.items : []; if (!items.length) return { error: 'Your order is empty' };
    if (items.length > 30) return { error: 'Too many different items in one order' };
    const byId = new Map(menu.map((m) => [m.id, m])); const lines = [];
    for (const it of items) {
      const m = byId.get(it && it.menuId); const qty = Math.floor(num(it && it.qty));
      if (!m) return { error: 'An item is no longer on the menu — please refresh' };
      if (m.soldOut) return { error: m.name + ' is sold out' };
      if (!(qty >= 1 && qty <= 50)) return { error: 'Check the quantity of ' + m.name };
      lines.push({ menuId: m.id, name: m.name, qty, price: m.priceNow !== undefined ? m.priceNow : num(m.price), category: m.category || '', station: m.station || '', note: cut(it.note, 120) });
    }
    return { name, note: cut(b.note, 200), lines };
  }
  /** loyalty points of a customer: earned on paid bills minus spent */
  function loyaltyPoints(raw, customerId) { return (raw.sales || []).filter((s) => s.customerId === customerId && s.status !== 'cancelled' && s.loyalty).reduce((a, s) => a + num(s.loyalty.earn) - num(s.loyalty.spend), 0); }
  const RESV_STATUSES = [['booked', 'Booked'], ['seated', 'Seated'], ['done', 'Done'], ['cancelled', 'Cancelled'], ['noshow', 'No-show']];

  /** What a customer owes across open sales. */
  function customerBalance(raw, C, customerId) { return (raw.sales || []).reduce((a, s) => { const x = C.saleX[s.id]; return a + (s.customerId === customerId && x && x.status !== 'cancelled' ? Math.max(0, x.balance) : 0); }, 0); }
  function creditLimitOf(S, c) { if (!c) return null; const v = c.creditLimit; if (v !== undefined && v !== null && v !== '') return num(v); const d = S.defaultCreditLimit; return d !== undefined && d !== null && d !== '' ? num(d) : null; }

  return { salePayKind, salesCash, owedSuppliersAt, loansOwedAt, SHIP_LINES, lineName, lineTrack, logShipDates, firstPlan, shipDates, shipDatesCheck, lineStats, ADVANCE, advances, depositCheck, owedAt, requestSuggest, trSentDay, trRecvDay, lotPlaces, stockSig, STOCK_LOCK_COLS, priceEntryAt, pricedAt, settlePricePlan, pricePlanCheck, ORDER_SRC, SRC_DEFAULTS, sourcesOf, activeSources, srcOf, srcName, sourcesCheck, ASSET_CATS, ASSET_LIFE, ASSET_STATUSES, ASSET_GONE, DEP_METHODS, assetCost, assetStart, assetLife, assetMethod, assetBookOn, assetValue, assetDepreciation, assetTotals, assetSchedule, assetGone, assetCheck,
    RIDER_FAILS, RIDER_PAY, riderAcc, isRiderAcc, isRider, tripsOf, lastTrip, openTrip, canRide, rideState, riderPay, riderCheck, riderBalance, riderLimit, openDay,
    PACK_NAMES, packsOf, packText, lineQtyText, STD_UOM, DEFAULT_UNITS, unitsOf, isStdUnit, uomKey, uomBase, uomFactor, uomDecimal, uomPlural, uomsOf, sellUnitsOf, uomAutoPrice, LOSS_CAUSES, lossCause, lossCauseOf, lossCheck, ACT_TYPES, describeChange, rolesWith, rateOf, histRate, fxHistWith, ACC_KINDS, COUNTRY_INFO, COUNTRY_CODES, BUILTIN_IDS, homeCountry, buyCountriesOf, countryOfCurrency, currencyFor, walletServices, normPhone, moneyAccounts, accountPicker, methodOfAccount, accountCheck, moveCheck, moveHome, moneyLedger, openingMoney, accountBalances, closingsOf, lockedThrough, overShort, placeAccounts, LOCK_COLS, lockCheck, closingCheck, netWorth, replacementCost, accLoc, placesOf, mainPlaceName, whereIs, HANDLE_SERVICES, readHandle, RETURN_REASONS, TRANSFER_REASONS, priceFlag, GAP_CAUSES, packPrices, packSplit, packAvail, packFlag, shownLines, trLine, trState, hoOf, branchAccount, branchStock, CURRENCIES, validateTransfer, isWholesale, autoPrice, priceFloor, collectedBy, billTotals, dueDateOf, lotCap, customerBalance, creditLimitOf, num, roundTo, DEFAULT_SETTINGS, DEFAULT_MOMO_FEE_TABLES, CATEGORIES, SOURCE_TYPES, EXPENSE_STAGES, EXPENSE_PHASES, expenseStage, allocTax, sellingPrices, PROMO_TYPES, promoStatus, promoActive, promoCovers, promoPriceOf, localDay, currencySymbolOf, shipPhase, SHIP_STEPS, stepOf, nextCode, batchOf, byCode, codeNum, lowAt, CARGO_CURS, cargoTotals, cargoByCustomer, CONDITIONS, WORKING, DELIVERY_MODES, OUR_DELIVERY, DELIVERY_PAY_WHEN, deliveryRule, handOverBlock, DELIVERY_PAYERS, DELIVERY_STATUSES, deliveryModeLabel, isDelivery, deliveryFeeDue, cleanDelivery, shopCatalog, FEATURES, FEATURE_KEYS, EDITIONS, EDITION_KEYS, editionOf, editionLabel, editionShort, BAR_CATEGORIES, locWord, limitLabel, editionHas, featuresOf, featureOn, anyOn, PERM_FEATURE, permFeatureOn, ROUTE_FEATURE, routeFeatureOn, COLLECTION_FEATURE, HIDDEN_WHEN_OFF, permsWithFeatures, staffIdOf, PAY_TYPES, isWeekKey, weekOf, inPeriod, payEvery, periodOf, LEAVE_TYPES, LEAVE_STATUS, CLOCK, STAFF_DEFAULTS, DEFAULT_SHIFTS, dowOf, shiftsOf, isOvernight, shiftMins, shiftTimes, rotaId, planOf, plannedShift, clockDayFor, staffRules, dayState, clockNext, leaveDates, leavePaid, leaveBalance, leaveOverlaps, staffMonth, payslipDraft, tillMoves, monthDays, datesBetween, shopSlugify, shopSlugError, SHOP_SLUG_RE, publicItem, validateShopOrder, orderHolds, freeUnits, ORDER_HOLDS, imagesOf, MAX_PHOTOS, PAY_METHODS, SALE_PAY_METHODS, PURCHASE_PAY_METHODS, newTxnId, EQUITY_ROLES, LENDER_ROLES, CAPITAL_TYPES, CAPITAL_METHODS, loanSchedule, capitalSummary, openingTotals, capitalInterest, capitalCheck, geoDistance, GEO_MIN_RADIUS, clockPlace, clockWhere, mustClock, isClockedIn, stockCapOf, stockShown, orderOuts, serveBlocked, kitchenOnly, CF_SECTIONS, CF_ROWS, cfRow, accountOf, cashLedger, openingCash, cfPeriods, cashFlow, cashPosition, isMobileMoney, momoNetwork, MOMO_USES, momoAccountsFor, calcMomoFee, validatePayment, saleTxnId, billTxnId, paymentFees, SHIP_STATUSES, COST_CATEGORIES, ADJ_REASONS, EXPENSE_CATS, saleTotals, saleTip, SOCIALS, socialLinks, computeAll, allocate, validateSale, lotCostAt, lotCostChanged, stampSaleCosts,
    servedUnpaid, tabReturned, stockMovements, MOVE_TYPES, orderNoText, venueClock, recipeShort, isBatch, saleUses, takeawayOf, validateTakeaway, takeawayStage, RESTO_FEATURES, VENUE_TYPES, venueLabel, VENUE_PLANS, venueStations, stationOf, MENU_CATS, DRINK_CATS, hhActive, menuPrice, menuUnits, allocUpTo, allocMenu, tabLines, validateMenuOrder, orderState, loyaltyPoints, RESV_STATUSES, menuKind,
    PERMS, ROLES, permsFor, SELL_UNITS, SIZE_UNITS, convertSize, sizeLabel, saleFacts, stockReport, groupBy, summarize, inventoryHealth, projections, addDays, daysBetween };
});
