/* Aahsso — app core: state, helpers, UI primitives, navigation */
const { num } = KC;
const K = {
  store: null, info: { role: 'admin' }, me: { id: 'local', name: '' }, member: { role: 'owner' }, perms: {}, route: 'home', pending: false, sheets: [],
  raw: { cargo: [], packs: [], funders: [], loans: [], capital: [], audits: [], settings: {}, products: [], lots: [], shipments: [], customers: [], sales: [], adjustments: [], expenses: [], members: [], requests: [], locations: [], transfers: [], handovers: [], suppliers: [], bills: [], reminders: [], assets: [], staff: [], attendance: [], rota: [], leaves: [], payroll: [], tills: [], losses: [], claims: [], menu: [], areas: [], tables: [], tabs: [], rorders: [], reservations: [], accounts: [], moves: [], closings: [], deposits: [], riders: [], ridercash: [] },
  outbox: [], failed: [], loc: 'main',
  loaded: {}, C: null, sync: 'loading',
  ui: { stockFilter: 'all', stockCat: '', stockQ: '', salesRange: 'today', salesStatus: 'all', salesQ: '', posQ: '', posCat: '', buyQ: '', custQ: '', repTab: 'daily', repDate: '', repMonth: '', expanded: {} },
  cart: { lines: [], customerId: null, editingId: null, discount: 0 },
};
try { const c = JSON.parse(localStorage.getItem('aahsso-cart') || 'null'); if (c && c.lines) K.cart = c; } catch (e) { }
const saveCart = () => { try { localStorage.setItem('aahsso-cart', JSON.stringify(K.cart)); } catch (e) { } };

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** the loading state everywhere: a spinning circle at the centre of the page; LOADER_IN centres it in a window instead */
const LOADER = '<div class="ld" role="status" aria-label="Loading"><span class="ld-c"></span></div>';
const LOADER_IN = '<div class="ld in" role="status" aria-label="Loading"><span class="ld-c"></span></div>';
const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const GRP = window.LANG === 'fr' ? '\u202f' : ','; // 25,000 in English, 25 000 in French
const grp = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, GRP);
const fmt = (n) => (n < 0 ? '−' : '') + grp(Math.abs(num(n)));
/** a quantity: whole numbers as before, part units with up to 3 decimals (2.5 kg, 0.25 L) */
const fmtQ = (n) => { const v = Math.round(num(n) * 1000) / 1000; const a = Math.abs(v), i = Math.floor(a + 1e-9); const d = String(Math.round((a - i) * 1000)).padStart(3, '0').replace(/0+$/, ''); return (v < 0 ? '−' : '') + grp(i) + (d && d !== '000' ? (window.LANG === 'fr' ? ',' : '.') + d : ''); };
/** the unit an item counts its stock in */
const uName = (p) => (p && p.unit && p.unit !== 'unit' ? p.unit : 'piece');
const baseSym = () => KC.currencySymbolOf(S());
const F = (n) => fmt(n) + ' ' + baseSym();
/* ---------- number inputs show thousands separators: 150,000 · 655.957 · 1,250.5 ----------
 * Every amount / quantity box (inputmode numeric or decimal) is grouped with commas when it appears,
 * when the app fills it, and while you type (the cursor stays where you are typing).
 * Values are read with num(), which ignores the commas. Phone / barcode boxes are not touched. */
const isNumIn = (el) => el && el.tagName === 'INPUT' && /^(numeric|decimal)$/.test(el.getAttribute('inputmode') || '') && !el.hasAttribute('data-nofmt');
function groupNum(v) {
  let s = String(v === undefined || v === null ? '' : v).replace(/[^\d.\-]/g, '');
  if (!s) return '';
  const neg = s[0] === '-'; s = s.replace(/-/g, '');
  const dot = s.indexOf('.'); let int = dot < 0 ? s : s.slice(0, dot); const dec = dot < 0 ? '' : '.' + s.slice(dot + 1).replace(/\./g, '');
  int = int.replace(/^0+(?=\d)/, '');
  return (neg ? '-' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + dec;
}
(() => {
  const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(HTMLInputElement.prototype, 'value', {
    configurable: true, enumerable: d.enumerable, get() { return d.get.call(this); },
    set(v) { d.set.call(this, isNumIn(this) ? groupNum(v) : v); },
  });
  // while typing: regroup and keep the cursor after the same number of digits
  document.addEventListener('input', (e) => {
    const el = e.target; if (!isNumIn(el)) return;
    const raw = d.get.call(el); const caret = el.selectionStart == null ? raw.length : el.selectionStart;
    const sig = raw.slice(0, caret).replace(/[^\d.\-]/g, '').length; const out = groupNum(raw);
    if (out === raw) return; d.set.call(el, out);
    let pos = 0, n = 0; while (pos < out.length && n < sig) { if (/[\d.\-]/.test(out[pos])) n++; pos++; }
    try { el.setSelectionRange(pos, pos); } catch (err) { }
  }, true);
  // boxes drawn from HTML strings: group their starting value
  const fix = (root) => { if (!root || !root.querySelectorAll) return; (root.matches && isNumIn(root) ? [root] : []).concat(Array.from(root.querySelectorAll('input[inputmode=numeric],input[inputmode=decimal]'))).forEach((el) => { if (isNumIn(el)) { const v = d.get.call(el); const g = groupNum(v); if (g !== v) d.set.call(el, g); } }); };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && fix(n)))).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => fix(document.body));
})();

const baseCode = () => S().currency || 'XAF';
const curSym = (c) => { c = c || 'USD'; if (c === baseCode()) return baseSym(); const k = KC.CURRENCIES.find((x) => x[0] === c); return k ? k[1] : c; };
/** Amount in any currency (purchase side). Sales & reports always use F() = base currency. */
const money = (v, c) => { c = c || 'USD'; if (c === baseCode()) return F(v); const sym = curSym(c); const n = num(v); const neg = n < -0.004 ? '\u2212' : ''; const s2 = Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, GRP); return sym.length <= 2 ? neg + sym + s2 : neg + s2 + ' ' + sym; }; // −$75.00, not $-75.00
const CUR_NAME = { USD: 'US dollars', EUR: 'Euros', GBP: 'British pounds', CAD: 'Canadian dollars', CNY: 'Chinese yuan', AED: 'UAE dirhams', NGN: 'Naira' };
const curOptions = () => [[baseCode(), baseSym() + ' (local)']].concat(Object.keys(S().fxRates || { USD: 600 }).filter((c) => c !== baseCode()).map((c) => [c, curSym(c) + ' · ' + (CUR_NAME[c] || c)]));
const usd = (n) => '$' + num(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pct = (n) => (isFinite(n) ? Math.round(n) : 0) + '%';
const pad2 = (n) => String(n).padStart(2, '0');
const todayStr = (d = new Date()) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const monthStr = (d = new Date()) => d.getFullYear() + '-' + pad2(d.getMonth() + 1);
const MONTHS = window.LANG === 'fr' ? ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (s) => { if (!s) return '—'; const [y, m, d] = String(s).slice(0, 10).split('-'); return +d + ' ' + MONTHS[+m - 1] + ' ' + y; };
const fmtDT = (iso) => { if (!iso) return '—'; const d = new Date(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ', ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
const daysUntil = (s) => s ? Math.round((new Date(s + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 864e5) : null;
const initials = (s) => String(s || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const S = () => K.C ? K.C.S : Object.assign({}, KC.DEFAULT_SETTINGS, K.raw.settings);
const can = (p) => !!K.perms[p];
/** is this feature in the business's plan? (this-device / trial: everything is) */
const has = (f) => KC.featureOn(K.info && K.info.features, f);
const hasAny = (...fs) => KC.anyOn(K.info && K.info.features, fs);
/** Aahsso Store (buy locally, sell, manage stock) — or Aahsso Brocan (buy abroad, ship, receive, sell). Set at sign-up. */
// Aahsso Bar & Resto buys locally like a Store and gets the same simple, compact app
const isStore = () => !!K.info && (K.info.edition === 'store' || K.info.edition === 'resto');
const edition = () => KC.editionOf(K.info && K.info.edition);
/** cost of what was taken out of stock (at landed cost) */
const adjCost = (j) => -num(j.qty) * ((K.C.lotX[j.lotId] || {}).landedUnit || 0);
/** Bar & Resto: ingredients that went into pots cooked on the days `pred` accepts — the cost of the food sold */
const cookedCost = (pred) => K.raw.adjustments.filter((a) => a.cookId && num(a.qty) < 0 && pred(a.date || '')).reduce((t, j) => t + adjCost(j), 0);
/** the period's sales figures with the cooked ingredients counted in the cost of goods */
const withCooked = (st, cooked) => (cooked ? Object.assign({}, st, { cogs: st.cogs + cooked, profit: st.profit - cooked, cooked }) : Object.assign({ cooked: 0 }, st));
/** "Aahsso Bar", "Aahsso Restaurant", "Aahsso Bar & Resto", "Aahsso Store"… (a venue's type decides the Bar & Resto name) */
const edLabel = () => KC.editionLabel(K.info && K.info.edition, (K.raw && K.raw.settings || {}).venueType);
/** a bar only: drinks in, drinks out — no kitchen, no shop goods */
const barOnly = () => !!(K.info && K.info.edition === 'resto' && (K.raw && K.raw.settings || {}).venueType === 'bar');
/** the stock categories: the business's own list, else the suggested one (drinks for a bar) */
const defaultCats = () => (barOnly() ? KC.BAR_CATEGORIES : KC.CATEGORIES);
function stockCats() {
  const own = K.raw && K.raw.settings && K.raw.settings.categories;
  if (!barOnly()) return own || KC.CATEGORIES;
  // a bar: the drinks categories, plus its own — the general shop ones (Vehicles, Electronics…) only if an item uses them
  const used = new Set((K.raw.products || []).map((p) => p.category)); const out = {};
  Object.entries(KC.BAR_CATEGORIES).forEach(([k, v]) => { out[k] = v.slice(); });
  Object.entries(own || {}).forEach(([k, v]) => { if (KC.CATEGORIES[k] && !used.has(k)) return; out[k] = [...new Set((out[k] || []).concat(v || []))]; });
  return out;
}
/** what an item cost you: "landed cost" for importers (goods + freight + customs), plain "cost" in a store */
/** a count limit of the plan (null = unlimited) */
const planMax = (k) => { const v = K.info && K.info.limits && K.info.limits[k]; return v ? Number(v) : null; };
/** warehouse / store words for this business (KC.EDITIONS[*].loc) */
const locW = () => edition().loc;
const costWord = (cap) => (isStore() ? (cap ? 'Cost' : 'cost') : (cap ? 'Landed cost' : 'landed cost'));
/** page classes nf-<feature> for each feature that is off — the stylesheet hides those features' buttons */
function featureClasses() { const f = (K.info && K.info.features) || {}; KC.FEATURE_KEYS.forEach((k) => document.body.classList.toggle('nf-' + k, f[k] === false)); document.body.classList.toggle('ed-store', isStore()); document.body.classList.toggle('ed-resto', !!K.info && K.info.edition === 'resto'); }
const isAdmin = () => can('settings') || can('team');
const seeCost = () => can('costs');
/** a business with no plan yet (new, or a paid plan not paid): only Choose your plan / Billing until a plan starts */
const planGate = () => !!(K.info && K.info.mode === 'saas' && !K.info.supportView && K.info.needsPlan);
/** a small (i) that shows its help text on hover or tap — keeps forms clean */
const infoTip = (html, label) => html ? '<span class="itip" role="button" tabindex="0" aria-label="' + esc(label || 'More info') + '" aria-expanded="false"><span class="itip-i" aria-hidden="true"><svg viewBox="0 0 16 16"><circle cx="8" cy="4.4" r="1.25" fill="currentColor"/><path d="M8 7.3v4.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span><span class="itip-b" role="tooltip">' + html + '</span></span>' : '';
/** turn the grey help lines under headings, labels and switches into (i) tips (root: a page or a section) */
function tipHints(root) {
  $$('p.hint:not(.keep)', root).forEach((p) => {
    const prev = p.previousElementSibling; if (!prev || !prev.matches('h2, h3, h4, .b, label.toggle, .set-head')) return;
    const host = prev.matches('label.toggle') ? prev : prev.matches('.set-head') ? $('h2', prev) : prev; if (!host || $('.itip', host)) return;
    const t = document.createElement('span'); t.innerHTML = infoTip(' '); const tip = t.firstChild; const body = $('.itip-b', tip); body.textContent = '';
    while (p.firstChild) body.appendChild(p.firstChild); // moved, not copied: live parts (ids) keep working
    host.appendChild(document.createTextNode(' ')); host.appendChild(tip); p.remove();
  });
}
(() => {
  let open = null;
  const place = (tip) => { const b = $('.itip-b', tip); const r = tip.getBoundingClientRect(); const w = Math.min(280, innerWidth - 24); b.style.width = w + 'px';
    const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)); b.style.left = left + 'px';
    const below = r.bottom + 8; b.style.top = below + 'px'; const h = b.offsetHeight; if (below + h > innerHeight - 8 && r.top - h - 8 > 8) b.style.top = (r.top - h - 8) + 'px'; };
  const show = (tip) => { if (open && open !== tip) hide(open); open = tip; tip.classList.add('open'); tip.setAttribute('aria-expanded', 'true'); place(tip); };
  const hide = (tip) => { tip.classList.remove('open'); tip.setAttribute('aria-expanded', 'false'); if (open === tip) open = null; };
  document.addEventListener('click', (e) => {
    const tip = e.target.closest && e.target.closest('.itip');
    if (tip) { if (e.target.closest('.itip-b a')) return; e.preventDefault(); e.stopPropagation(); tip.classList.contains('open') && !tip._hover ? hide(tip) : show(tip); tip._hover = false; return; }
    if (open) hide(open);
  }, true);
  document.addEventListener('keydown', (e) => { const tip = e.target.closest && e.target.closest('.itip'); if (tip && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tip.classList.contains('open') ? hide(tip) : show(tip); } if (e.key === 'Escape' && open) hide(open); });
  const fine = () => matchMedia('(hover:hover)').matches;
  document.addEventListener('mouseover', (e) => { const tip = e.target.closest && e.target.closest('.itip'); if (tip && fine() && open !== tip) { show(tip); tip._hover = true; } });
  document.addEventListener('mouseout', (e) => { const tip = e.target.closest && e.target.closest('.itip'); if (tip && fine() && !tip.contains(e.relatedTarget)) hide(tip); });
  addEventListener('scroll', () => { if (open) hide(open); }, true);
})();
/** how much stock this person may see (Staff → Employees → role): null = all, 0 = no numbers, n = at most n */
const myStockCap = () => (K.member ? KC.stockCapOf(S(), K.member.role) : null);
const stockCapped = () => myStockCap() !== null;
/** a stock count as this person may see it: "1,000 left" for a manager, "30+ left" or "In stock" for others */
/** the customer's name on a receipt: none for a walk-in, a guest at a table or the counter */
function receiptName(s) { const n = String((s && s.customerName) || '').trim(); return !n || (s.noName && !s.customerId) || n === 'Walk-in customer' ? '' : n; }
function qtyTxt(n, suffix) { const s = KC.stockShown(num(n), myStockCap()); return s !== null ? s + (myStockCap() === 0 ? '' : suffix || '') : fmtQ(n) + (suffix || ''); }
/** staff who must clock in first see only the clock-in screen (the owner never) */
const clockLocked = () => !!(K.member && KC.mustClock(S(), K.member.role) && has('attendance') && typeof meStaffId === 'function' && !KC.isClockedIn(K.raw, meStaffId(), new Date().toISOString(), S()));
/** the person signed in is a rider: they see only their own deliveries */
const meRider = () => KC.isRider(K.member);
const roleLabel = () => (KC.rolesWith(S().roles)[(K.member || {}).role] || { label: 'Custom' }).label;
/** Sales this person may see: all, or only the ones they made. */
/** with several places, each place shows only its own records: those of the place picked at the top */
const atPlace = (loc) => allLocs().length < 2 || (loc || 'main') === K.loc;
/** a purchase line belongs to the place its goods are for */
const lotAtPlace = (l) => atPlace(((K.C.lotX || {})[l.id] || {}).home || l.locationId);
/** a shipment belongs to the place it is unloaded at; before that, to head office */
const shipAtPlace = (s) => atPlace(s.locationId || KC.hoOf(S()));
/* ---------- each place on its own ----------
 * With several places, every screen shows only the place picked at the top: a new branch starts empty, like a new shop,
 * until stock is transferred to it and it records its own sales, expenses and money. Screens are drawn from a copy of the
 * records that keeps only what belongs to that place (saving always works on the whole business). The money of a place is
 * what went through its own accounts (compute.js: raw._place / raw._full); Settings and the team stay whole-business. */
const PLACE_WIDE = ['settings', 'employees', 'plans', 'billing', 'profile', 'account', 'admin'];
function placeRaw() {
  const R = K.raw; if (R._full || allLocs().length < 2 || PLACE_WIDE.includes(K.route)) return R;
  const loc = K.loc || 'main'; const key = (K._dataRev || 0) + '|' + loc + '|' + allLocs().length;
  if (K._pr && K._pr.key === key && K._pr.src === R) return K._pr.v;
  const St = S(); const ho = KC.hoOf(St); const LX = (K.C && K.C.lotX) || {};
  const at = (x) => (x || 'main') === loc, atHo = (x) => (x || ho) === loc;
  const lotHome = (l) => (LX[l.id] || {}).home || l.locationId || 'main';
  const txnPlace = {}; (R.lots || []).forEach((l) => { if (l.purchaseTxnId && !txnPlace[l.purchaseTxnId]) txnPlace[l.purchaseTxnId] = lotHome(l); });
  const accAt = {}; KC.moneyAccounts(R, St).forEach((a) => (accAt[a.id] = (KC.accLoc(a) || ho) === loc));
  const lotOf = {}; (R.lots || []).forEach((l) => (lotOf[l.id] = l));
  const staffIds = new Set((R.staff || []).filter((f) => at(f.locationId)).map((f) => f.id));
  const P = Object.assign({}, R, { _full: R, _place: loc,
    sales: R.sales.filter((x) => at(x.locationId)),
    expenses: R.expenses.filter((x) => at(x.locationId)),
    adjustments: R.adjustments.filter((x) => at(x.locationId || (lotOf[x.lotId] ? lotHome(lotOf[x.lotId]) : ''))),
    deposits: (R.deposits || []).filter((x) => at(x.locationId)),
    lots: R.lots.filter((l) => lotHome(l) === loc || ((LX[l.id] || {}).byLoc || {})[loc] > 0 || (l.split || {})[loc] > 0), // bought for this place, or stock now here
    bills: R.bills.filter((b) => atHo(txnPlace[b.txnId] || b.locationId)),
    capital: R.capital.filter((c) => c.id !== 'opening' && c.accountId ? !!accAt[c.accountId] : atHo(c.locationId)),
    loans: R.loans.filter(() => loc === ho), funders: R.funders.filter(() => loc === ho), orders: (R.orders || []).filter(() => loc === ho),
    claims: R.claims.filter((x) => atHo(x.locationId)),
    cargo: (R.cargo || []).filter((x) => atHo(x.locationId)),
    assets: R.assets.filter((x) => at(x.locationId)),
    audits: R.audits.filter((x) => at(x.locationId)), losses: R.losses.filter((x) => at(x.locationId)),
    handovers: R.handovers.filter((x) => at(x.locationId)), tills: R.tills.filter((x) => at(x.locationId)),
    closings: (R.closings || []).filter((x) => x.place === loc), ridercash: (R.ridercash || []).filter((x) => at(x.locationId)),
    accounts: R.accounts.filter((a) => accAt[a.id]), moves: R.moves.filter((m) => accAt[m.fromId] || accAt[m.toId]),
    shipments: R.shipments.filter((x) => atHo(x.locationId)),
    transfers: R.transfers.filter((t) => at(t.from) || at(t.to)),
    staff: R.staff.filter((f) => staffIds.has(f.id)), attendance: R.attendance.filter((x) => at(x.locationId)),
    payroll: R.payroll.filter((x) => staffIds.has(x.staffId)), leaves: R.leaves.filter((x) => staffIds.has(x.staffId)),
  });
  K._pr = { key, src: R, v: P }; return P;
}
/** draw with the place's records, then put the whole business back */
function inPlace(fn) { const R = K.raw; const P = placeRaw(); if (P === R) return fn(); K.raw = P; try { return fn(); } finally { K.raw = R; } }
const visibleSales = () => (can('salesAll') ? K.raw.sales : K.raw.sales.filter((s) => s.createdById && s.createdById === K.me.id)).filter((s) => atPlace(s.locationId));
function resolveAccessInner() {
  let m;
  if (K.info.mode === 'local' || K.info.mode === 'single') m = { role: 'owner' };
  else if (K.info.mode === 'saas') m = { role: K.info.user.role, perms: K.info.user.perms };
  else if (K.info.isOwner) m = { role: 'owner' };
  else m = K.raw.members.find((x) => x.id === K.me.id && x.active !== false) || null;
  const F = K.info && K.info.features;
  const base = KC.featureOn(F, 'customRoles') ? KC.permsFor(m, S().roles) : KC.permsFor(m && { role: m.role, active: m.active }, {}); // no custom roles in the plan → standard roles only
  K.member = m; K.perms = KC.permsWithFeatures(base, F); featureClasses();
}
function resolveAccess() { resolveAccessInner(); if (K.member && K.info.mode === 'saas' && K.info.user.locationId) K.member = Object.assign({}, K.member, { locationId: K.info.user.locationId }); fixLoc(); }
const allLocs = () => [{ id: 'main', name: KC.mainPlaceName(S()) }].concat(K.raw.locations.filter((l) => !l.archived).sort((a, b) => (a.name || '').localeCompare(b.name || '')));
const locName = (id) => (allLocs().find((l) => l.id === (id || 'main')) || { name: locW().main }).name;
/** units of an item free at the place picked at the top; one place: the whole stock */
const stockHere = (pid) => { const x = K.C.prodX[pid] || {}; return allLocs().length > 1 ? Math.max(0, (x.byLoc || {})[K.loc] || 0) : (x.available || 0); };
/** an item's stock value and selling value, for what is at this place only */
const stockHereShare = (pid) => { const x = K.C.prodX[pid] || {}; return x.available > 0 ? Math.min(1, stockHere(pid) / x.available) : 0; };
const myLocs = () => can('allLocations') ? allLocs() : allLocs().filter((l) => l.id === ((K.member && K.member.locationId) || 'main'));
function fixLoc() { const ok = myLocs(); if (!ok.find((l) => l.id === K.loc)) K.loc = (ok[0] || { id: 'main' }).id; try { localStorage.setItem('aahsso-loc', K.loc); } catch (e) { } if (K.C && K._cLoc !== K.loc && K.raw.products.some((p) => (p.pricePlan || []).length)) recompute(); }
try { K.loc = localStorage.getItem('aahsso-loc') || 'main'; } catch (e) { }
const imgSrc = (ref) => !ref ? '' : /^(data:|https:\/\/)/.test(String(ref)) ? ref : (K.store && K.store.imageUrl ? K.store.imageUrl(ref) : '');
const CAT_COLORS = ['#0d5c63', '#b7791f', '#2f6fb3', '#7a4bb3', '#c2412d', '#1f8a4c', '#8a5a12', '#4a5868'];
const catColor = (c) => { let h = 0; String(c || '').split('').forEach((ch) => (h = (h * 31 + ch.charCodeAt(0)) >>> 0)); return CAT_COLORS[h % CAT_COLORS.length]; };
// an item's small photo, whole; tapping it shows it full size (wherever it is: lists, sale, transfers, counts…)
const thumb = (p, size = 40, radius = 10) => { const src = imgSrc(p && p.image); const z = src && p.id ? ' data-a="photoView" data-id="' + esc(p.id) + '" title="' + esc(tr('See the full photo')) + '"' : ''; return src ? '<img class="thumb' + (z ? ' zoomable' : '') + '"' + z + ' src="' + esc(src) + '" alt="" loading="lazy" style="width:' + size + 'px;height:' + size + 'px;border-radius:' + radius + 'px">' : '<div class="thumb ph" style="width:' + size + 'px;height:' + size + 'px;border-radius:' + radius + 'px;background:' + catColor(p && p.category) + '">' + esc(initials(p && p.name)) + '</div>'; };
/** the item's photo as a button: tap to add or change it, at any stage (bought, waiting, shipping, in stock). Read-only thumbnail for people who can't edit. */
const canPhoto = () => has('photos') && (can('stockEdit') || can('purchases'));
// an item's photo: tap to see it whole (and change it from there); no photo yet: tap to add one
const photoBtn = (p, size = 36, radius = 9) => {
  if (!p || !p.id) return thumb(p, size, radius); const on = !!imgSrc(p.image); if (!on && !canPhoto()) return thumb(p, size, radius);
  return '<button type="button" class="ph-btn' + (on ? ' has' : '') + '" data-a="' + (on ? 'photoView' : 'quickPhoto') + '" data-id="' + esc(p.id) + '" title="' + (on ? 'See the full photo' : 'Add a photo') + '" aria-label="' + (on ? 'See the photo of ' : 'Add a photo of ') + esc(p.name || '') + '" style="width:' + size + 'px;height:' + size + 'px;border-radius:' + radius + 'px">' + (on ? thumb(p, size, radius) : ic('cam', 'sm')) + '</button>';
};
const byId = (col, id) => K.raw[col].find((x) => x.id === id);
const phoneWA = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 9 && d[0] === '6') d = '237' + d; return d; };
const saleDate = (s) => (s.date || s.createdAt || '').slice(0, 10);

// prices are those of the place picked at the top, today (a price can start on a date, for one branch: product.pricePlan)
function recompute() { K.C = KC.computeAll(Object.assign({}, K.raw, { _priceLoc: K.loc || 'main', _priceDate: todayStr() })); K._cLoc = K.loc; K._dataRev = (K._dataRev || 0) + 1; }

/* ---------- icons ---------- */
const IP = {
  truck: '<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 4v3h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  sell: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a2 2 0 002 1.6h8.2a2 2 0 002-1.6L21 7H6"/>',
  sales: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  stock: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  buy: '<path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7a3 3 0 016 0"/>',
  ship: '<path d="M3 17l2 4h14l2-4"/><path d="M4 17V9h16v8"/><path d="M8 9V5h8v4"/><path d="M8 13h.01M12 13h.01M16 13h.01"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14a6 6 0 013.5 6"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H3a2 2 0 010-4h.1a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V3a2 2 0 014 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H21a2 2 0 010 4h-.1a1.6 1.6 0 00-1.5 1z"/>',
  table: '<path d="M3 8h18M5 8v12M19 8v12M8 8V5h8v3"/>', bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4l2-2z"/><path d="M10 20a2 2 0 004 0"/>',
  chef: '<path d="M7 14a4 4 0 01-.5-8 5 5 0 019-1 4 4 0 011 8"/><path d="M7 14h10v6H7z"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>', chev: '<path d="M9 6l6 6-6 6"/>', print: '<path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><path d="M6 14h12v7H6z"/>', down: '<path d="M6 9l6 6 6-6"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  wa: '<path d="M3 21l1.6-4.7A8.5 8.5 0 1120.5 12 8.5 8.5 0 018 19.6L3 21z"/><path d="M9 9.5c.3 2 2.5 4.2 4.5 4.5l1.2-1.2 1.8.8c-.2 1-1 1.7-2 1.7-3 0-6.5-3.5-6.5-6.5 0-1 .7-1.8 1.7-2l.8 1.8L9 9.5z"/>',
  dl: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', up: '<path d="M12 21V9M7 14l5-5 5 5M4 3h16"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  barcode: '<path d="M4 5v14M7 5v14M10 5v14M14 5v14M17 5v14M20 5v14"/>', alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>', help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 015 .8c0 1.7-2.5 2.2-2.5 3.8M12 17.2h.01"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>', logout: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  check: '<path d="M5 12l5 5 9-11"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', back: '<path d="M15 6l-6 6 6 6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>', cam: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="3.5"/>',
  tag: '<path d="M3 12V3h9l9 9-9 9-9-9z"/><circle cx="8" cy="8" r="1.5"/>', undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
};
const ic = (n, cls = '') => '<svg class="i ' + cls + '" viewBox="0 0 24 24">' + (IP[n] || '') + '</svg>';

/* ---------- toast / confirm ---------- */
function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), bad ? 4200 : 2400);
}
function confirmBox(msg, okLabel = 'Confirm', danger) {
  return new Promise((res) => {
    const el = openSheet({ title: 'Please confirm', body: '<p style="margin:0;font-size:13px;white-space:pre-line">' + esc(msg) + '</p>', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn grow ' + (danger ? 'danger' : 'pri') + '" id="cbOk">' + esc(okLabel) + '</button>', onClose: () => res(false) });
    $('#cbOk', el).onclick = () => { el._onClose = null; closeSheet(); res(true); };
  });
}

/* ---------- sheets ---------- */
window.addEventListener('beforeunload', (e) => { if (K.sheets && K.sheets.some((s) => s._busy)) { e.preventDefault(); e.returnValue = ''; } }); // leaving mid-save would keep only part of it
/** run async jobs a few at a time (saving many lines: much faster than one by one, without flooding the server) */
async function runPool(jobs, n = 6) { let i = 0; const out = new Array(jobs.length); await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => { while (i < jobs.length) { const k = i++; out[k] = await jobs[k](); } })); return out; }
function openSheet({ title, body, foot, wide, onClose, back }) {
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  scrim.innerHTML = '<div class="sheet' + (wide ? ' wide' : '') + '"><div class="sh">' + (back ? '<button class="icon-btn" data-a="sheetClose">' + ic('back') + '</button>' : '') + '<h2 class="grow ellipsis">' + esc(title || '') + '</h2><button class="icon-btn" data-a="sheetClose" aria-label="Close">' + ic('x') + '</button></div><div class="sb">' + (body || '') + '</div>' + (foot ? '<div class="sf">' + foot + '</div>' : '') + '</div>';
  scrim.addEventListener('mousedown', (e) => { if (e.target !== scrim) return; if (scrim._sticky) { const sh = scrim.firstChild; sh.classList.remove('nudge'); void sh.offsetWidth; sh.classList.add('nudge'); return; } closeSheet(); }); // _sticky: work in it (a purchase) is never lost to a click outside
  scrim._onClose = onClose;
  if (K.tour && typeof endTour === 'function') endTour(); // the person started working: the tour steps aside
  document.body.appendChild(scrim); K.sheets.push(scrim);
  document.body.style.overflow = 'hidden';
  return scrim;
}
function closeSheet() {
  const top = K.sheets[K.sheets.length - 1]; if (top && top._busy) { toast('Saving — please wait until it is done'); return; } // a purchase being saved: its window stays until the end
  const s = K.sheets.pop(); if (!s) return;
  s.remove(); if (s._onClose) s._onClose();
  if (!K.sheets.length) { document.body.style.overflow = ''; flush(); }
}
function setSheetBody(el, html) { $('.sb', el).innerHTML = html; }
function formVals(root) {
  const o = {};
  $$('[name]', root).forEach((el) => { if (el.type === 'checkbox') o[el.name] = el.checked; else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; } else o[el.name] = el.value.trim(); });
  return o;
}

/* ---------- persistence (with offline outbox) ---------- */
const OB_KEY = () => 'aahsso-outbox-' + (K.info.mode || '') + '-' + ((K.info.tenant && K.info.tenant.id) || '');
const FAIL_KEY = () => 'aahsso-failed-' + (K.info.mode || '') + '-' + ((K.info.tenant && K.info.tenant.id) || '');
async function loadOutbox() {
  if (K.info && K.info.supportView) return;
  const [ob, fl] = await Promise.all([LocalDB.get(OB_KEY()), LocalDB.get(FAIL_KEY())]);
  K.outbox = Array.isArray(ob) ? ob : []; K.failed = Array.isArray(fl) ? fl : [];
}
function persistOutbox() { if (K.info && K.info.supportView) { shellSync(); return; } LocalDB.set(OB_KEY(), JSON.parse(JSON.stringify(K.outbox))); shellSync(); }
function persistFailed() { if (!(K.info && K.info.supportView)) LocalDB.set(FAIL_KEY(), JSON.parse(JSON.stringify(K.failed))); shellSync(); }
const isNetErr = (e) => !e || ['unavailable', 'timeout', 'network'].includes(e.code) || e.name === 'TypeError' || /failed to fetch|network|load failed/i.test(String(e.message || ''));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), ms))]);
function enqueue(col, id, data) {
  K.outbox = K.outbox.filter((o) => !(o.col === col && o.id === id));
  K.outbox.push({ col, id, data, at: new Date().toISOString(), loc: K.loc || 'main' }); persistOutbox();
}
let _flushing = false;
async function flushOutbox() {
  if (_flushing || !K.outbox.length || !K.store || planGate()) return;
  if (K.readOnly && Date.now() - (K._roTry || 0) < 120000) return; // subscription ended: try again now and then, not every 15 s
  _flushing = true; shellSync();
  try {
    while (K.outbox.length) {
      const o = K.outbox[0];
      try { if (o.data) await withTimeout(K.store.put(o.col, o.id, o.data), 15000); else await withTimeout(K.store.del(o.col, o.id, o.loc), 15000); K.outbox.shift(); persistOutbox(); if (K.readOnly) K.readOnly = false; }
      catch (e) {
        if (isNetErr(e)) break;
        if (isPlanErr(e)) { planNudge(); break; } // kept on this phone: sent once a plan is chosen
        if (isSubErr(e)) { subNudge(true); break; } // kept on this phone: sent once the subscription is renewed
        K.outbox.shift(); persistOutbox();
        // kept (never thrown away): a manager approves it, or it is tried again / discarded — see "need attention"
        K.failed.push({ col: o.col, id: o.id, data: o.data, error: e.message || e.code, code: e.code || '', details: e.details, at: o.at }); persistFailed();
        toast(e.code === 'approval_required' ? 'A change made offline needs a manager\'s approval — tap “need attention” at the top' : 'A change made offline could not be saved: ' + (e.message || e.code) + (o.col === 'sales' && o.data ? ' (sale ' + o.data.no + ')' : ''), true);
        if (K.store._refresh) K.store._refresh(o.col);
      }
    }
  } finally { _flushing = false; shellSync(); }
  if (!K.outbox.length) scheduleRender();
}
setInterval(flushOutbox, 15000);
window.addEventListener('online', () => setTimeout(flushOutbox, 500));
/** Overlay not-yet-synced writes on top of data arriving from the server. */
/* changes being sent right now: a download from the server that started before they arrived must not undo them on screen */
const INFLIGHT = new Map(); // 'col|id' → { col, id, data|null, n }
function inflight(col, id, data) { const k = col + '|' + id; const o = INFLIGHT.get(k) || { col, id, n: 0 }; o.data = data; o.n++; INFLIGHT.set(k, o); return () => { if (--o.n <= 0) INFLIGHT.delete(k); }; }
function applyOutbox(col, docs) {
  const mine = K.outbox.filter((o) => o.col === col).concat([...INFLIGHT.values()].filter((o) => o.col === col)); if (!mine.length) return docs;
  const m = new Map(docs.map((d) => [d.id, d]));
  mine.forEach((o) => { if (o.data) m.set(o.id, Object.assign({ id: o.id }, o.data)); else m.delete(o.id); });
  return Array.from(m.values());
}
/* no plan chosen yet (new account): nothing is sent — the server would refuse it. One message, not one per save */
let _planNudgeAt = 0;
function planNudge() { if (Date.now() - _planNudgeAt < 20000) return; _planNudgeAt = Date.now(); toast('Choose a plan to start using Aahsso.', true); if (!/^#(plans|billing)$/.test(location.hash)) location.hash = '#plans'; }
const isPlanErr = (e) => !!(e && e.code === 'choose_plan');
/* subscription ended: the server refuses every save. Say it once (again only when the person saves something themselves,
   and not more than every few seconds); background work and offline changes wait quietly — no toast per save */
let _subNudgeAt = 0;
const isSubErr = (e) => !!(e && e.code === 'subscription');
function subNudge(quiet) {
  const first = !K.readOnly; K.readOnly = true; K._roTry = Date.now(); shellSync();
  if ((quiet && !first) || Date.now() - _subNudgeAt < 8000) return; _subNudgeAt = Date.now();
  toast('Your subscription has ended — renew it to keep recording. You can still view and export your data.', true);
}
/** what a closed day locks: its money, and for an importer (Brocan) its stock too */
const lockCol = (col) => KC.LOCK_COLS.includes(col) || (K.info && K.info.edition === 'import' && KC.STOCK_LOCK_COLS.includes(col));
async function save(col, obj) {
  if (planGate()) { if (K.store && K.store._refresh) K.store._refresh(col); return false; } // the app is closed until a plan is chosen: background setup waits
  const prev = col === 'settings' ? JSON.parse(JSON.stringify(K.raw.settings || {})) : (K.raw[col] || []).find((x) => x.id === obj.id);
  const prevCopy = prev ? JSON.parse(JSON.stringify(prev)) : null;
  if (col === 'products' && prevCopy) obj = KC.settlePricePlan(obj, prevCopy, todayStr()); // a price changed now ends the planned ones already started
  if (col === 'shipments') obj = KC.logShipDates(obj, prevCopy, K.me.name || '', new Date().toISOString()); // a planned date that moves is remembered
  if (prev !== obj && lockCol(col)) { const lk = KC.lockCheck(col, obj, prevCopy, K.raw, S()); if (lk) { toast(lk, true); return false; } } // a closed day stays as counted
  obj.updatedAt = new Date().toISOString();
  if (!obj.createdAt) obj.createdAt = obj.updatedAt;
  if (col === 'products' && !String(obj.code || '').trim()) obj.code = KC.nextCode(K.raw.products); if (col === 'shipments' && !String(obj.code || '').trim()) obj.code = KC.nextCode(K.raw.shipments, 'C', 3); // its Product ID (the server makes sure no other item has it)
  const logIt = (off) => logActivity(col, prevCopy, JSON.parse(JSON.stringify(obj)), off);
  if (col !== 'settings') { const arr = K.raw[col]; const i = arr.findIndex((x) => x.id === obj.id); if (i >= 0) arr[i] = obj; else arr.push(obj); if (!K._bulk) recompute(); } // many saves at once (a purchase): worked out once at the end
  const copy = JSON.parse(JSON.stringify(obj)); copy._at = K.loc || 'main'; // the place this was done at (the server checks each side does its own part; it is not stored)
  const after = () => { if (col === 'products' && typeof syncMenuPrices === 'function' && (!prevCopy || prevCopy.priceMax !== obj.priceMax || JSON.stringify(prevCopy.packs || []) !== JSON.stringify(obj.packs || []))) syncMenuPrices(obj); }; // one selling price everywhere
  if (K.outbox.length || navigator.onLine === false) { enqueue(col, obj.id, copy); flushOutbox(); cacheSoon(); logIt(true); after(); return true; }
  const done = col === 'settings' ? () => {} : inflight(col, obj.id, copy);
  try { await putWithApprovals(col, obj, copy); done(); if (K.readOnly) { K.readOnly = false; shellSync(); } cacheSoon(); logIt(); after(); return true; } // a save went through: recording is open again
  catch (e) {
    done();
    if (e && e.code === 'not_approved') { if (K.store._refresh) K.store._refresh(col); toast('Not saved — no manager approved it', true); return false; }
    if (isNetErr(e)) { enqueue(col, obj.id, copy); toast('Saved on this phone — will sync when the network is back'); cacheSoon(); logIt(true); return true; }
    console.error(e);
    if (K.store._refresh) K.store._refresh(col);
    if (isPlanErr(e)) { planNudge(); return false; }
    if (isSubErr(e)) { subNudge(); return false; }
    toast(e && e.code === 'quota_exceeded' ? 'Storage is full — export a backup and archive old records.' : 'Could not save: ' + (e.message || e.code || 'error') + (e.details ? ' — ' + e.details.join('; ') : ''), true);
    return false;
  }
}
/* ---------- manager approval on the spot ----------
 * When the server answers "approval_required" (cancel, refund, discount, credit over the limit…), a manager picks their
 * name and types their PIN on this phone; the save is then sent again with that approval. One approval per action. */
async function putWithApprovals(col, obj, copy) {
  const toks = [];
  for (let i = 0; ; i++) {
    try { return await withTimeout(K.store.put(col, obj.id, toks.length ? Object.assign({}, copy, { approval: toks }) : copy), 12000); }
    catch (e) {
      if (!(e && e.code === 'approval_required' && e.details) || i >= 4) throw e;
      const t = await askApproval(e.details); if (!t) throw Object.assign(new Error('Not approved'), { code: 'not_approved' });
      toks.push(t);
    }
  }
}
const canOrAsk = (p) => can(p) || (K.info.mode === 'saas' && (can('sell') || can('payments'))); // allowed, or may ask a manager
const APPROVE_WHAT = { cancel: 'Cancel a sale or delete a payment', returns: 'Return items / refund', discount: 'Discount or price below the minimum', credit: 'Sell over the credit limit' };
async function askApproval(d) {
  let list = []; try { list = (await K.store.req('GET', '/api/approvers?action=' + encodeURIComponent(d.action))).approvers || []; } catch (e) { }
  const ready = list.filter((a) => a.pin);
  return new Promise((res) => {
    const sh = openSheet({ title: 'Manager approval', body: '<div class="appr-what"><span class="appr-ic">' + ic('key') + '</span><div><b>' + esc(APPROVE_WHAT[d.action] || 'Approval') + '</b><div class="small">' + esc(d.message || '') + '</div></div></div>' +
      (ready.length ? '<p class="small muted">Ask a manager to choose their name and type their PIN on this phone.</p>' +
        field('Manager', sel('apBy', ready.map((a) => [a.id, a.name]), ready[0].id)) + field('PIN', '<input class="inp appr-pin" name="apPin" type="password" inputmode="numeric" data-nofmt autocomplete="off" maxlength="6" placeholder="••••">') +
        '<div class="appr-err tiny" role="alert"></div>'
        : '<div class="alert bad">Nobody can approve this yet. ' + (list.length ? esc(list.map((a) => a.name).join(', ')) + ' must first set an approval PIN in <b>My profile</b>.' : 'An owner must give someone the "Approve risky actions" permission and that person sets a PIN in <b>My profile</b>.') + '</div>'),
      foot: '<button class="btn grow" data-a="sheetClose">Cancel</button>' + (ready.length ? '<button class="btn pri grow" id="apOk">' + ic('check', 'sm') + 'Approve</button>' : ''), onClose: () => res(null) });
    sh.classList.add('appr-sheet');
    const pin = $('[name=apPin]', sh); if (pin) { setTimeout(() => pin.focus(), 60); pin.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#apOk', sh).click(); }); }
    if ($('#apOk', sh)) $('#apOk', sh).onclick = async () => {
      const v = formVals(sh); const errEl = $('.appr-err', sh); errEl.textContent = '';
      if (!/^\d{4,6}$/.test(v.apPin || '')) { errEl.textContent = 'Type the 4 to 6 digit PIN'; pin.focus(); return; }
      try {
        const r = await K.store.req('POST', '/api/approvals', { approverId: v.apBy, pin: v.apPin, action: d.action, ref: d.ref });
        sh._onClose = null; closeSheet(); toast('Approved by ' + r.by); res(r.approval);
      } catch (e) { errEl.textContent = e.message || 'Could not approve'; pin.value = ''; pin.focus(); }
    };
  });
}
async function remove(col, id) {
  if (planGate()) return false;
  const prev = (K.raw[col] || []).find((x) => x.id === id);
  if (prev && lockCol(col)) { const lk = KC.lockCheck(col, null, prev, K.raw, S()); if (lk) { toast(lk, true); return false; } }
  if (prev) logActivity(col, JSON.parse(JSON.stringify(prev)), null);
  K.raw[col] = K.raw[col].filter((x) => x.id !== id); recompute();
  if (K.outbox.length || navigator.onLine === false) { enqueue(col, id, null); flushOutbox(); return true; }
  const done = inflight(col, id, null);
  try { await withTimeout(K.store.del(col, id, K.loc || 'main'), 12000); done(); return true; }
  catch (e) { done(); if (isNetErr(e)) { enqueue(col, id, null); return true; } if (K.store._refresh) K.store._refresh(col); if (isPlanErr(e)) { planNudge(); return false; } toast('Could not delete: ' + (e.message || e.code), true); return false; }
}
/* cached copy of the data so the app opens instantly and keeps working when the connection drops */
const CACHE_KEY = () => 'aahsso-cache-' + (K.info.mode || '') + '-' + ((K.info.tenant && K.info.tenant.id) || '') + '-' + (K.me.id || '');
/* the offline copy of everything (IndexedDB: no 5 MB limit) — the app opens and works from it without network */
let _ct; function cacheSoon() { if (K.info && K.info.supportView) return; clearTimeout(_ct); _ct = setTimeout(() => { let raw; try { raw = JSON.parse(JSON.stringify(K.raw)); } catch (e) { return; } LocalDB.set(CACHE_KEY(), { at: new Date().toISOString(), raw }); }, 1500); }
async function loadCache() { if (K.info && K.info.supportView) return null; try { const c = await LocalDB.get(CACHE_KEY()); if (c && c.raw) { Object.keys(K.raw).forEach((k) => { if (c.raw[k] !== undefined) K.raw[k] = c.raw[k]; }); return c.at; } } catch (e) { } return null; }
/** changes the server did not accept after coming back online: approve, try again or discard */
const COL_NAME = { sales: 'Sale', products: 'Stock item', menu: 'Menu item', rorders: 'Order', tabs: 'Tab', expenses: 'Expense', customers: 'Customer', suppliers: 'Supplier', bills: 'Bill', adjustments: 'Stock change', payroll: 'Payslip', attendance: 'Attendance', losses: 'Loss', settings: 'Settings', transfers: 'Transfer', deposits: 'Advance', riders: 'Rider', ridercash: 'Rider cash' };
const failLabel = (f) => (COL_NAME[f.col] || f.col) + (f.data ? ' ' + (f.data.no || f.data.name || f.data.title || '') : ' (deleted)');
/* ---------- online / offline: one simple status at the top ----------
 * Online · Synced  |  Syncing 3…  |  Offline · 3 saved  |  1 need attention. Tap it for details and "Sync now".
 * "Online" means the Aahsso server answers (a Wi-Fi with no internet counts as offline). */
var A_LATE = {}; // click handlers defined before A
const NET = { online: navigator.onLine !== false, at: null, told: false };
function setNet(on) {
  if (on) NET.at = new Date().toISOString();
  if (NET.online === on) { shellSync(); return; }
  NET.online = on; shellSync();
  if (!K.store || (K.info && K.info.mode === 'local')) return;
  if (!on) toast('You are offline — keep working, everything is saved on this phone');
  else {
    const n = K.outbox.length; toast(n ? 'Back online — sending ' + n + ' saved change' + (n === 1 ? '' : 's') + '…' : 'Back online');
    setTimeout(flushOutbox, 300); if (K.store._refresh) COLLECTIONS.forEach((c) => K.store._refresh(c)); // fresh data from the other phones
  }
}
window.addEventListener('aahsso-net', (e) => setNet(!!e.detail));
window.addEventListener('offline', () => setNet(false));
window.addEventListener('online', () => probeNet());
/** is the server really there? (asked every 10 s while offline, so "Back online" shows as soon as it is) */
async function probeNet() {
  if (!K.store || !K.store.api) return;
  try { const r = await fetch(K.store.api + '/healthz', { cache: 'no-store' }); setNet(r.ok); } catch (e) { setNet(false); }
}
setInterval(() => { if (!NET.online) probeNet(); }, 10000);
function shellSync() {
  const el = document.getElementById('sync'); if (!el) return;
  const n = K.outbox.length; const f = (K.failed || []).length;
  const pill = (cls, inner, title, act) => { el.innerHTML = '<button type="button" class="net ' + cls + '" data-a="' + (act || 'syncInfo') + '" title="' + esc(title) + '">' + inner + '</button>'; el.removeAttribute('title'); };
  if (K.info && K.info.mode === 'local') return pill('warn', '<span class="dot warn"></span>This phone only', 'Not connected to an account: data is saved on this phone only');
  if (K.readOnly) return pill('bad', '<span class="dot bad"></span>Recording paused' + (n ? '<span class="net-n"> · ' + n + ' waiting</span>' : ''), 'Subscription ended — renew to keep recording. You can still view and export your data.' + (n ? ' Changes kept on this phone are sent once it is renewed.' : ''), 'roInfo');
  if (f) return pill('bad', '<span class="dot bad"></span>' + f + ' need attention', 'Changes made offline that the server did not accept yet', 'syncIssues');
  if (!NET.online) return pill('off', '<span class="dot off"></span>Offline' + (n ? '<span class="net-n"> · ' + n + ' saved</span>' : ''), n ? n + ' change' + (n === 1 ? '' : 's') + ' saved on this phone — sent automatically when back online' : 'No connection — you can keep working, everything is saved on this phone');
  if (n || _flushing) return pill('busy', '<span class="ld-c sm" aria-hidden="true"></span>Syncing' + (n ? ' ' + n : '') + '…', 'Sending your changes to the server');
  if (K.sync === 'loading') return pill('busy', '<span class="ld-c sm" aria-hidden="true"></span>Loading…', 'Getting your data');
  return pill('on', '<span class="dot"></span>Online<span class="net-n"> · Synced</span>', 'Online — everything is saved on the server');
}
A_LATE.roInfo = () => { if (typeof canBilling === 'function' && canBilling() && K.info.mode === 'saas') go('billing'); else toast('Recording is paused until the business owner renews the subscription.', true); }; // the "Recording paused" pill
A_LATE.syncInfo = () => {
  const n = K.outbox.length; const ago = NET.at ? fmtDT(NET.at) : '';
  const row = (k, v) => '<div class="net-row"><span>' + k + '</span><b>' + v + '</b></div>';
  const sh = openSheet({ title: NET.online ? 'Online' : 'Offline',
    body: '<p class="small">' + (NET.online ? 'Connected. Everything you do is saved on the server and on this phone.' : 'No connection. Keep working — sales, orders, stock and the rest are saved on this phone and sent as soon as the internet is back.') + '</p>' +
      '<div class="card pad mt">' + row('Connection', NET.online ? '<span class="dot"></span> Online' : '<span class="dot off"></span> Offline') + row('Waiting to be sent', n ? n + ' change' + (n === 1 ? '' : 's') : 'Nothing — all synced') + (ago ? row('Last contact with the server', esc(ago)) : '') + '</div>' +
      (NET.online ? '' : '<p class="tiny muted mt">Needs the internet: billing, adding logins, scanning receipts, emailing receipts.</p>'),
    foot: '<button class="btn grow" data-a="sheetClose">Close</button><button class="btn pri grow" id="netNow">' + ic('undo', 'sm') + (NET.online ? 'Sync now' : 'Try to connect') + '</button>' });
  $('#netNow', sh).onclick = async () => { const b = $('#netNow', sh); b.disabled = true; b.textContent = 'Checking…'; await probeNet(); if (NET.online) { await flushOutbox(); if (K.store._refresh) COLLECTIONS.forEach((c) => K.store._refresh(c)); } closeSheet(); toast(NET.online ? (K.outbox.length ? 'Still sending…' : 'All synced') : 'Still offline — your work is saved on this phone', !NET.online); };
};
async function saveMany(col, list) { let ok = 0; for (const o of list) { if (await save(col, o)) ok++; } return ok; }

/* ---------- files (download / upload) ---------- */
async function saveFile(filename, blob) {
  if (window.claude && window.claude.use && !(window.AAHSSO_CONFIG && window.AAHSSO_CONFIG.api !== undefined)) {
    try {
      const d = await window.claude.use('downloads');
      if (d) { await d.save({ filename, data: blob }); return; }
    } catch (e) { if (e && e.code !== 'not_granted') { toast('Download was cancelled or refused'); return; } }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
/** Open the file chooser. Resolves with the file, or null if the person cancels (so buttons stop loading). */
function chooseFile(accept, capture, multiple) { // multiple: resolves with an array of files
  // The chosen file is delivered whenever 'change' fires. No guessing "cancelled" from the window getting focus back:
  // on Linux (and some phones) focus returns BEFORE the file arrives, and the file was then thrown away. A cancelled
  // pick resolves with null where the browser says so ('cancel' event); elsewhere it simply never resolves (harmless).
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; if (capture) i.setAttribute('capture', capture); if (multiple) i.multiple = true;
    i.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0'; document.body.appendChild(i); // in the page: iPhone Safari may drop the file of a detached input
    let done = false; const finish = (f) => { if (done) return; done = true; i.remove(); res(f); };
    i.addEventListener('change', () => finish(multiple ? (i.files.length ? [...i.files] : null) : i.files[0] || null));
    i.addEventListener('cancel', () => finish(null));
    i.click();
  });
}
function pickFile(accept) { return chooseFile(accept); }
/** Take a photo with the camera right in the app (snap = done), or pick a file from the same window.
 * opt.multiple: several pages (a long receipt) → resolves with an array; opt.accept: what "Choose a file" allows.
 * Without camera access (no camera, http, permission refused) it falls back to the phone's own camera / file chooser. */
function snapPhoto(opt) {
  opt = opt || {}; const accept = opt.accept || 'image/*';
  if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) || !window.isSecureContext) return chooseFile(accept, 'environment', opt.multiple); // still in the tap: the phone's camera opens
  return new Promise((res) => {
    let stream = null, facing = 'environment', done = false; const shots = [];
    const sh = openSheet({ title: opt.title || (opt.multiple ? 'Take photos' : 'Take a photo'), wide: true,
      body: '<div class="cam"><div class="cam-v"><video playsinline muted autoplay></video><div class="cam-msg">Opening the camera…</div><button type="button" class="cam-flip hide" aria-label="Switch camera" title="Switch camera">' + ic('undo') + '</button><div class="cam-flash"></div></div>' + (opt.multiple ? '<div class="cam-shots"></div>' : '') + '</div>',
      foot: '<button type="button" class="btn" id="camPick">' + ic('up', 'sm') + (accept === 'image/*' ? 'From gallery' : 'Choose a file') + '</button><button type="button" class="btn pri lg cam-snap" id="camSnap" disabled>' + ic('cam') + 'Snap</button>' + (opt.multiple ? '<button type="button" class="btn" id="camDone" disabled>Use photos</button>' : ''),
      onClose: () => finish(null) });
    sh.classList.add('cam-sheet');
    const video = $('video', sh), msg = $('.cam-msg', sh), snapB = $('#camSnap', sh);
    const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
    function finish(v) { if (done) return; done = true; stop(); if (K.sheets.includes(sh)) { sh._onClose = null; const i = K.sheets.indexOf(sh); K.sheets.splice(i, 1); sh.remove(); if (!K.sheets.length) { document.body.style.overflow = ''; flush(); } } res(v); }
    const start = async () => {
      stop(); snapB.disabled = true; msg.textContent = 'Opening the camera…'; msg.classList.remove('hide');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (done) return stop(); video.srcObject = stream; await video.play().catch(() => { });
        msg.classList.add('hide'); snapB.disabled = false;
        navigator.mediaDevices.enumerateDevices().then((d) => { if (d.filter((x) => x.kind === 'videoinput').length > 1) $('.cam-flip', sh).classList.remove('hide'); }).catch(() => { });
      } catch (e) {
        msg.innerHTML = '<b>' + (e && e.name === 'NotAllowedError' ? 'Camera access was refused.' : 'No camera could be opened.') + '</b><br>Allow the camera for this site in your browser, or use ' + (accept === 'image/*' ? 'From gallery' : 'Choose a file') + ' below.';
      }
    };
    snapB.onclick = () => {
      if (!stream || !video.videoWidth) return;
      const w = video.videoWidth, h = video.videoHeight, k = Math.min(1, 2000 / Math.max(w, h)); const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height); const fl = $('.cam-flash', sh); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
      c.toBlob((b) => {
        if (!b) return toast('The photo could not be taken — try again', true);
        const f = new File([b], 'photo-' + Date.now() + '.jpg', { type: 'image/jpeg' });
        if (!opt.multiple) return finish(f); // snapped = done: it goes straight in
        shots.push(f); $('.cam-shots', sh).innerHTML = shots.map((x, i) => '<span class="cam-shot"><img src="' + URL.createObjectURL(x) + '" alt=""><b>' + (i + 1) + '</b></span>').join('');
        const d = $('#camDone', sh); d.disabled = false; d.textContent = 'Use ' + shots.length + ' photo' + (shots.length === 1 ? '' : 's');
      }, 'image/jpeg', 0.88);
    };
    if (opt.multiple) $('#camDone', sh).onclick = () => finish(shots.length ? shots.slice() : null);
    $('.cam-flip', sh).onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; start(); };
    $('#camPick', sh).onclick = () => { chooseFile(accept, null, opt.multiple).then((f) => { if (f) finish(opt.multiple ? shots.concat(f) : f); }); }; // in the tap: the file chooser may open
    start();
  });
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Copied — paste it in WhatsApp'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Copied'); } catch (e2) { toast('Copy failed — long-press to copy', true); }
    ta.remove();
  }
}
function xlsxDownload(filename, sheets, formulas) { // sheets: {name: rows[]}; formulas: {name: {column: 'formula with {Other column}'}, _blank: extra empty rows carrying the formulas}
  if (!window.XLSX) { toast('Excel library still loading — try again in a moment', true); return; }
  const wb = XLSX.utils.book_new();
  Object.entries(sheets).forEach(([n, rows]) => {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': '' }]); const fm = formulas && formulas[n];
    if (fm && rows.length) { // the value we computed stays as the cell's value; Excel recalculates when the row is edited
      const heads = Object.keys(rows[0]); const last = rows.length + (formulas._blank || 0);
      Object.entries(fm).forEach(([h, f]) => { const c = heads.indexOf(h); if (c < 0) return;
        for (let r = 1; r <= last; r++) { const a = XLSX.utils.encode_cell({ r, c }); const cell = ws[a] || (ws[a] = { t: 's', v: '' }); cell.f = f.replace(/\{(@?)([^}]+)\}/g, (m, all, k) => { const col = XLSX.utils.encode_col(heads.indexOf(k)); return all ? '$' + col + '$2:$' + col + '$' + (last + 1) : col + (r + 1); }); } });
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: last, c: heads.length - 1 } });
    }
    XLSX.utils.book_append_sheet(wb, ws, n.slice(0, 31));
  });
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  saveFile(filename, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

/* ---------- navigation ---------- */
const NAV = [
  ['ride', 'My deliveries', 'truck', () => meRider()],
  ['deliveries', 'Deliveries', 'truck', () => typeof ridersOn === 'function' && ridersOn() && !meRider() && (can('sell') || can('salesAll') || can('payments') || can('handover')), () => (typeof riderMoney === 'function' && riderMoney() ? (K.raw.ridercash || []).filter((x) => x.status === 'pending').length : 0)],
  ['home', 'Home', 'home', () => !meRider()], ['sell', 'Sell', 'sell', () => can('sell')], ['sales', 'Sales', 'sales', () => can('sell') || can('salesAll') || can('payments')], ['pos', 'POS', 'sell', () => can('sell')],
  ['orders', 'Online orders', 'sell', () => can('sell') || can('payments'), () => (K.raw.orders || []).filter((o) => o.status === 'new').length],
  ['stock', 'Stock & prices', 'stock', () => can('stockView') || can('stockEdit')], ['products', 'Products', 'tag', () => !isStore() && !(typeof isResto === 'function' && isResto()) && (can('stockView') || can('stockEdit'))], ['buy', 'Buy', 'buy', () => can('purchases')], ['ship', 'Ship', 'ship', () => can('containers')], ['receive', 'Receive', 'check', () => can('containers')],
  ['customers', 'Customers', 'users', () => can('customers') || can('sell')], ['reports', 'Reports', 'chart', () => can('reports')], ['expenses', 'Expenses', 'wallet', () => can('expenses')],
  ['cash', 'Cash handover', 'wallet', () => can('payments') || can('handover'), () => (K.raw.tills || []).filter((t) => t.toId === K.me.id && t.status === 'pending').length], ['suppliers', 'Suppliers & bills', 'buy', () => can('suppliers')], ['reminders', 'Debt reminders', 'wa', () => can('reminders')],
  ['assets', 'Assets', 'truck', () => can('assets')],
  ['finance', 'Financials', 'chart', () => can('reports') || can('capital'), () => { if (!can('capital') || !K.raw.loans.length) return 0; const c = KC.capitalSummary(K.raw, { today: todayStr() }); return Object.values(c.loans).filter((y) => y.late).length; }],
  ['capital', 'Capital & loans', 'chart', () => can('capital'), () => { if (!can('capital') || !K.raw.loans.length) return 0; const c = KC.capitalSummary(K.raw, { today: todayStr() }); return Object.values(c.loans).filter((y) => y.late).length; }],
  ['claims', 'Returns & claims', 'undo', () => can('suppliers') || can('purchases') || can('containers') || can('stockEdit'), () => (K.raw.claims || []).filter((c) => c.status !== 'closed').length],
  ['transfers', 'Branch transfers', 'ship', () => can('transfers') || (allLocs().length > 1 && (trCanAsk() || K.raw.transfers.some((t) => t.status === 'in_transit' && t.to === K.loc))), () => K.raw.transfers.filter((t) => (t.status === 'in_transit' && t.to === K.loc) || (t.status === 'requested' && t.from === K.loc && can('transfers'))).length],
  ['audit', 'Stock count', 'check', () => can('audit') || can('stockEdit')],
  ['losses', 'Losses', 'alert', () => can('lossReport') || can('stockEdit') || can('reports'), () => can('stockEdit') ? (K.raw.losses || []).filter((l) => l.status === 'pending').length : 0],
  ['promos', 'Promotions', 'tag', () => can('stockView') || can('stockEdit')],
  ['packs', 'Packs', 'tag', () => !!K.info && K.info.edition === 'import' && (can('stockView') || can('stockEdit'))],
  ['activity', 'Activity log', 'clock', () => !meRider()],
  ['staff', 'Attendance', 'clock', () => true],
  ['leave', 'Leave', 'clock', () => true, () => can('hr') ? (K.raw.leaves || []).filter((l) => l.status === 'requested').length : 0],
  ['payroll', 'Payroll', 'wallet', () => true],
  ['employees', 'Employees', 'users', () => can('hr') || can('payroll') || (can('team') && K.info.mode !== 'local')],
  ['profile', 'My profile', 'user', () => true], ['billing', 'Billing & subscription', 'card', () => K.info.mode === 'saas' && canBilling()], ['plans', 'Choose your plan', 'card', () => K.info.mode === 'saas' && canBilling()], ['help', 'Help & support', 'help', () => true],
  ['tools', 'More tools', 'more', () => isStore() && storeTools().length > 0],
  // Aahsso Bar & Resto
  ['floor', 'Tables', 'table', () => isResto() && (can('serve') || can('bills') || can('tables'))],
  ['tickets', 'Orders', 'bell', () => isResto() && (can('serve') || can('bills')), () => (K.raw.rorders || []).filter((o) => o.status === 'new' && (typeof forMe !== 'function' || forMe(o) || can('tables'))).length],
  ['kds', 'Kitchen screen', 'chef', () => isResto() && can('kds') && hasStation('kitchen')],
  ['barscreen', 'Bar screen', 'glass', () => isResto() && can('kds') && hasStation('bar')],
  ['menu', 'Menu', 'tag', () => isResto() && (can('menu') || can('serve'))],
  ['bookings', 'Reservations', 'cal', () => isResto() && can('reservations')],
  ['rstats', 'Waiters & tables', 'chart', () => isResto() && can('reports') && has('waiterStats')],
  ['settings', 'Settings', 'gear', () => can('settings') || can('export')],
];
const navOk = (r) => { if (!KC.routeFeatureOn(K.info && K.info.features, r)) return false; const n = NAV.find((x) => x[0] === r); return !n || n[3](); }; // pages of features outside the plan do not exist
/* The menu: 9 places. Related pages live as tabs inside one place (e.g. Sell = New sale · Sales · Online orders). */
const SECTIONS = [
  ['home', 'Home', 'home', ['home']],
  ['buy', 'Buy', 'buy', ['buy']],
  ['ship', 'Ship', 'ship', ['ship']],
  ['receive', 'Receive', 'check', ['receive']],
  ['pos', 'POS', 'card', ['pos']],
  ['sell', 'Sell', 'sell', ['sales', 'deliveries', 'orders']],
  ['stock', 'Stock', 'stock', ['stock', 'promos', 'packs', 'audit', 'losses', 'transfers']],
  ['products', 'Products', 'tag', ['products']],
  ['customers', 'Customers', 'users', ['customers', 'reminders']],
  ['finance', 'Financials', 'chart', ['finance']],
  ['money', 'Money', 'wallet', ['expenses', 'cash', 'suppliers', 'claims', 'reports', 'assets']],
  ['people', 'Staff', 'clock', ['staff', 'leave', 'payroll', 'employees']],
  ['settings', 'Settings', 'gear', ['settings', 'activity']],
];
/* Aahsso Store: buy, sell and keep records — a short menu. Any other tool the plan includes waits under "More tools". */
const STORE_SECTIONS = [
  ['home', 'Home', 'home', ['home']],
  ['pos', 'POS', 'card', ['pos']],
  ['sell', 'Sell', 'sell', ['sales']],
  ['buy', 'Buy', 'buy', ['buy']],
  ['stock', 'Stock', 'stock', ['stock']],
  ['customers', 'Customers', 'users', ['customers']],
  ['suppliers', 'Suppliers', 'truck', ['suppliers']],
  ['records', 'Records', 'wallet', ['expenses', 'reports']],
  ['finance', 'Financials', 'chart', ['finance']],
  ['tools', 'More tools', 'more', ['tools', 'orders', 'promos', 'audit', 'losses', 'transfers', 'reminders', 'cash', 'claims', 'assets', 'activity']],
  ['people', 'Staff', 'clock', ['staff', 'leave', 'payroll', 'employees']],
  ['settings', 'Settings', 'gear', ['settings']],
];
/* Aahsso Bar & Resto: the floor first */
const RESTO_SECTIONS = [
  ['home', 'Home', 'home', ['home']],
  ['floor', 'Tables', 'table', ['floor', 'bookings']],
  ['pos', 'POS', 'card', ['pos']],
  ['tickets', 'Orders', 'bell', ['tickets', 'kds', 'barscreen']],
  ['menu', 'Menu', 'tag', ['menu']],
  ['stock', 'Stock', 'stock', ['stock']],
  ['buy', 'Buy', 'buy', ['buy']],
  ['suppliers', 'Suppliers', 'truck', ['suppliers']],
  ['customers', 'Customers', 'users', ['customers']],
  ['records', 'Records', 'wallet', ['sales', 'expenses', 'reports', 'rstats']],
  ['finance', 'Financials', 'chart', ['finance']],
  ['tools', 'More tools', 'more', STORE_SECTIONS.find((x) => x[0] === 'tools')[3]],
  ['people', 'Staff', 'clock', ['staff', 'leave', 'payroll', 'employees']],
  ['settings', 'Settings', 'gear', ['settings']],
];
/* A rider: their deliveries, and their own working hours */
const RIDER_SECTIONS = [['ride', 'Deliveries', 'truck', ['ride']], ['people', 'Staff', 'clock', ['staff', 'leave', 'payroll']]];
const homeRoute = () => (meRider() ? 'ride' : 'home');
const sections = () => (meRider() ? RIDER_SECTIONS : K.info && K.info.edition === 'resto' ? RESTO_SECTIONS : isStore() ? STORE_SECTIONS : SECTIONS);
/** the extra tools a Store business has (from its plan and permissions) */
const storeTools = () => STORE_SECTIONS.find((x) => x[0] === 'tools')[3].slice(1).filter((r) => navOk(r) && (r !== 'transfers' || allLocs().length > 1));
const TAB_LABEL = { deliveries: 'Deliveries', ride: 'Deliveries', floor: 'Tables', bookings: 'Reservations', tickets: 'Orders', kds: 'Kitchen screen', barscreen: 'Bar screen', rstats: 'Waiters & tables', sales: 'Sales', orders: 'Online orders', stock: 'Stock & prices', products: 'Products', promos: 'Promotions', transfers: 'Branch transfers', audit: 'Stock count', losses: 'Losses', claims: 'Returns & claims', customers: 'Customers', reminders: 'Debt reminders', expenses: 'Expenses', cash: 'Cash handover', suppliers: 'Bills to pay', reports: 'Reports', assets: 'Assets', settings: 'Business', activity: 'Activity log', staff: 'Attendance', leave: 'Leave', payroll: 'Payroll', employees: 'Employees' };
/** Routes of a section this person can open (transfers only when there is more than one branch). */
const secRoutes = (sec) => sec[0] === 'tools' ? (storeTools().length ? ['tools'].concat(storeTools()) : []) : sec[3].filter((r) => navOk(r) && (r !== 'transfers' || allLocs().length > 1));
const secOf = (r) => sections().find((x) => x[3].includes(r)) || sections()[0];
const secCount = (sec) => secRoutes(sec).reduce((a, r) => { const n = NAV.find((x) => x[0] === r); return a + (n && n[4] ? n[4]() || 0 : 0); }, 0);
const TITLES = Object.assign(Object.fromEntries(NAV.map((n) => [n[0], n[1]])), { pending: 'Access' });
/** Tabs at the top of a page whose section has several pages. */
function subTabs(r) {
  const sec = secOf(r); const rs = secRoutes(sec);
  if (sec[0] === 'tools') return r === 'tools' ? '' : '<a class="st-back" href="#tools">' + ic('back', 'sm') + 'More tools</a>'; // Store: one tool at a time
  if (rs.length < 2) return '';
  return '<nav class="subtabs" aria-label="' + esc(sec[1]) + '">' + rs.map((x) => { const n = NAV.find((y) => y[0] === x); const c = n && n[4] ? n[4]() : 0; return '<a href="#' + x + '" class="' + (x === r ? 'on' : '') + '"' + (x === r ? ' aria-current="page"' : '') + '>' + esc(TAB_LABEL[x] || TITLES[x]) + (c ? '<span class="nav-count">' + c + '</span>' : '') + '</a>'; }).join('') + '</nav>';
}
const ROUTE_ALIAS = { containers: 'ship', purchases: 'buy', team: 'employees' }; // old links keep working
function go(r) { if (location.hash !== '#' + r) location.hash = r; else route(); }
function route() {
  const closeAll = () => { while (K.sheets.length) { const t = K.sheets.pop(); t.remove(); } document.body.style.overflow = ''; };
  let r = (location.hash || '#home').slice(1) || 'home';
  r = ROUTE_ALIAS[r] || r;
  // New sale is a modal: #sell opens it over the page you were on
  let openSale = false;
  if (r === 'sell') { openSale = true; r = K.route && VIEWS[K.route] && K.route !== 'pending' ? K.route : 'sales'; try { history.replaceState(null, '', '#' + r); } catch (e) { } }
  if (!VIEWS[r]) r = homeRoute();
  if (!K.member) r = 'pending';
  else if (!navOk(r)) r = homeRoute();
  // a real page change closes open windows; re-checking access on the same page (e.g. just after loading) keeps them
  if (K.route !== r || openSale || !K.sheets.length) closeAll();
  document.body.classList.toggle('pos-on', r === 'pos'); if (r !== 'pos' && typeof posWake === 'function') posWake(false);
  const same = K.route === r && openSale; K.route = r; if (!same) { window.scrollTo(0, 0); render(true); }
  if (openSale && K.member && can('sell')) A.newSale();
}
function logoHTML(cls = 'logo') { const s = S(); return '<div class="' + cls + '">' + (s.logo ? '<img src="' + esc(s.logo) + '" alt="">' : esc(initials(s.businessName).slice(0, 2))) + '</div>'; }
const navCount = (n) => { const c = n[4] ? n[4]() : 0; return c ? '<span class="nav-count" aria-label="' + c + ' new">' + c + '</span>' : ''; };
function shell() {
  const s = S();
  const tl = document.getElementById('tlang'); if (tl && !tl.firstChild && typeof langSwitch === 'function') tl.innerHTML = langSwitch('tl'); // EN | FR at the top, next to the profile
  const sw = typeof bizCan === 'function' && bizCan();
  $('#side').innerHTML = '<div class="brandbox' + (sw ? ' biz-sw' : '') + '"' + (sw ? ' data-a="bizSheet" role="button" tabindex="0" title="Switch or add a business"' : '') + '>' + logoHTML() + '<div class="grow" style="min-width:0"><div class="bn ellipsis" translate="no">' + esc(s.businessName) + '</div><div class="tiny" style="color:#93a2b0">' + esc(edLabel()) + '</div></div>' + (sw ? ic('down', 'sm') : '') + '</div>' +
    '<div class="navs">' + sections().map((sec) => { const rs = secRoutes(sec); if (!rs.length) return ''; const c = secCount(sec); return '<a class="nav' + (sec[3].includes(K.route) ? ' on' : '') + '" href="#' + rs[0] + '">' + ic(sec[2]) + sec[1] + (c ? '<span class="nav-count" aria-label="' + c + ' new">' + c + '</span>' : '') + '</a>'; }).join('') + '</div>' +
    '<div class="sp"></div><div class="who">' + esc(K.me.name || K.info.userLabel || '') + ' · ' + esc(roleLabel()) + '</div>';
  drawAvatar();
  if (!K.member) { $('#bnav').innerHTML = ''; $('#side').innerHTML = '<div class="brandbox">' + logoHTML() + '<div class="bn" translate="no">' + esc(s.businessName) + '</div></div>'; $('#title').textContent = 'Access'; $('#tlogo').outerHTML = logoHTML('logo tlogo').replace('class="logo tlogo"', 'class="logo tlogo" id="tlogo"'); return; }
  const resto = K.info && K.info.edition === 'resto';
  const bn = (meRider() ? [['ride', 'Deliveries', 'truck'], ['staff', 'Attendance', 'clock'], ['more', 'More', 'more']] : resto ? [['home', 'Home', 'home'], ['floor', 'Tables', 'table'], navOk('tickets') ? ['tickets', 'Orders', 'bell'] : navOk('kds') ? ['kds', 'Kitchen', 'chef'] : ['barscreen', 'Bar', 'glass'], ['menu', 'Menu', 'tag'], ['more', 'More', 'more']]
    : [['home', 'Home', 'home'], ['buy', 'Buy', 'buy'], ['sell', 'Sell', 'sell'], ['stock', 'Stock', 'stock'], ['more', 'More', 'more']]).filter((n) => n[0] === 'more' || navOk(n[0]));
  const mid = meRider() ? 'ride' : resto ? (navOk('tickets') ? 'tickets' : navOk('kds') ? 'kds' : 'barscreen') : 'sell'; const bnMain = meRider() ? ['ride', 'people'] : resto ? ['home', 'floor', 'tickets', 'kds', 'barscreen', 'menu'] : ['home', 'buy', 'sell', 'stock'];
  const inSec = sections().some((x) => x[3].includes(K.route)); // account pages (profile, billing, help) belong to no section
  const cur = inSec ? secOf(K.route)[0] : ''; const moreOn = inSec && !bnMain.includes(cur) && !(resto && ['kds', 'barscreen'].includes(K.route));
  $('#bnav').innerHTML = bn.map((n) => n[0] === 'more'
    ? '<a href="#" data-a="moreMenu" class="' + (moreOn ? 'on' : '') + '">' + ic('more') + '<span>More</span></a>'
    : '<a href="#' + n[0] + '" class="' + (n[0] === mid ? 'sell ' : '') + (cur === n[0] || K.route === n[0] ? 'on' : '') + '"><div class="ic">' + ic(n[2]) + (n[0] === 'tickets' ? navCount(NAV.find((x) => x[0] === 'tickets')) : '') + '</div><span>' + n[1] + '</span></a>').join('');
  $('#tlogo').outerHTML = logoHTML('logo tlogo').replace('class="logo tlogo"', 'class="logo tlogo" id="tlogo"' + (sw ? ' data-a="bizSheet" role="button" title="Switch or add a business"' : ''));
  $('#title').textContent = K.route === 'pos' ? 'POS · ' + (S().businessName || '') : (secOf(K.route)[1] === 'Home' && K.route !== 'home') || (secOf(K.route)[0] === 'tools' && K.route !== 'tools') ? TITLES[K.route] || '' : K.route === 'pending' ? 'Access' : secOf(K.route)[1];
  shellSync();
  if (K.tour && typeof tourMark === 'function') setTimeout(tourMark, 0);
  const lb = $('#locBtn'); if (lb) { const L = myLocs(); lb.classList.toggle('hide', allLocs().length < 2 || !has('branches')); lb.disabled = L.length < 2; lb.innerHTML = ic('home', 'sm') + '<span class="ellipsis" style="max-width:110px">' + esc(locName(K.loc)) + '</span>'; }
}

/* ---------- render ---------- */
function render(force) {
  if (force) K.viewDirty = false;
  // a form screen (e.g. Settings) with unsaved typing is never redrawn underneath the user
  if (!force && K.viewDirty) { K.pending = true; return; }
  if (!force && (K.sheets.length || (document.activeElement && document.activeElement.closest && document.activeElement.closest('#view') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)))) { K.pending = true; return; }
  K.pending = false;
  if (!K.C) recompute();
  inPlace(shell);
  document.body.classList.toggle('plan-gate', planGate());
  if (planGate()) {
    if (typeof canBilling === 'function' && !canBilling()) { $('#view').innerHTML = planWaitView(); $('#fab').classList.add('hide'); return; }
    if (!['plans', 'billing'].includes(K.route)) { K.route = 'plans'; try { history.replaceState(null, '', '#plans'); } catch (e) { } }
  }
  if (clockLocked() && K.route !== 'profile') { $('#view').innerHTML = clockLockView(); $('#fab').classList.add('hide'); return; }
  const v = VIEWS[K.route];
  $('#view').innerHTML = inPlace(() => (typeof nextBanner === 'function' ? nextBanner() : '') + subTabs(K.route) + v.render()); // the next setup step, on every screen; the place's own records
  if (v.after) inPlace(() => v.after());
  $('#fab').classList.toggle('hide', !['home', 'sales', 'customers'].includes(K.route));
}
/** A page search box that filters letter by letter: <input data-i="key"> keeps K.ui[key]; after a short pause the page
 *  is redrawn and the cursor goes back where it was, so typing carries on. */
let _lsT; function liveSearch(k) {
  return (el) => { K.ui[k] = el.value; clearTimeout(_lsT); _lsT = setTimeout(() => {
    const at = el.selectionStart; render(true);
    const i = document.querySelector('#view [data-i="' + k + '"]'); if (i) { i.focus(); try { i.setSelectionRange(at, at); } catch (e) { } }
  }, 200); };
}
let _rt; function scheduleRender() { clearTimeout(_rt); _rt = setTimeout(() => render(), 60); }
function flush() { if (K.pending) render(); }
// a change made in a window (a line moved, edited, deleted…): the windows redraw, and the page under them too
// (unless something is being typed on that page) — no stale status left behind
let _rb; function renderBehind() { clearTimeout(_rb); _rb = setTimeout(() => { const a = document.activeElement; if (K.viewDirty || (a && a.closest && a.closest('#view') && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) { K.pending = true; return; } if (K.sheets.length) render(true); }, 80); }
function refreshSheets() { K.sheets.forEach((s) => s._refresh && s._refresh()); if (K.sheets.length) renderBehind(); }
document.addEventListener('focusout', () => setTimeout(() => { if (!K.sheets.length) flush(); }, 250));

/* ---------- event delegation ---------- */
const A = Object.assign({}, A_LATE); const I = {}; const CH = {};
/* Phones: a long block shows only its first part, with "Show more" under it (styles.css hides the rest while the
   block has no .open). Opened stays opened until the app is reloaded, so a sync redraw doesn't close it again. */
const MOPEN = {};
const foldCls = (key) => (MOPEN[key] ? ' open' : '');
const foldBtn = (key, label) => (MOPEN[key] ? '' : '<button type="button" class="m-more" data-a="mFold" data-k="' + key + '">' + esc(label) + ic('down', 'sm') + '</button>');
A.mFold = (el) => { MOPEN[el.dataset.k] = true; const t = el.previousElementSibling; if (t) t.classList.add('open'); el.hidden = true; };

/* ---------- loading state for EVERY button ----------
 * Whenever a click handler returns a promise (saving, signing in, uploading, exporting, waiting for a confirm…)
 * the clicked button goes into a loading state until the work is done: it is disabled at once (no double
 * submits), shows a spinner if the work takes more than a moment, and is marked aria-busy for screen readers.
 * Works for both data-a actions and buttons wired with `.onclick = async () => …` — no per-button code needed. */
const BUSY_MAX_MS = 120000; // safety net: never leave a button stuck if a promise never settles
function setBusy(el, on, wasDisabled) {
  if (!el) return;
  if (on) {
    if (el.dataset.busy) return;
    // remember the state from BEFORE the click: some handlers disable their own button first, and restoring
    // that would leave the button dead after a validation error
    el.dataset.busy = '1'; el._busyWasDisabled = wasDisabled === undefined ? !!el.disabled : !!wasDisabled;
    if ('disabled' in el) el.disabled = true;
    el.classList.add('is-busy'); el.setAttribute('aria-busy', 'true');
    el._busyT = setTimeout(() => setBusy(el, false), BUSY_MAX_MS);
  } else {
    if (!el.dataset.busy) return;
    delete el.dataset.busy; clearTimeout(el._busyT);
    if ('disabled' in el) el.disabled = el._busyWasDisabled;
    el.classList.remove('is-busy'); el.removeAttribute('aria-busy');
  }
}
/** If `ret` is a promise, keep `el` busy until it settles. Returns `ret` unchanged. */
function withBusy(el, ret, wasDisabled) {
  if (!el || !ret || typeof ret.then !== 'function') return ret;
  setBusy(el, true, wasDisabled);
  const done = () => setBusy(el, false);
  ret.then(done, done);
  return ret;
}
// buttons wired with el.onclick = async … : wrap the handler just before it runs (capture phase comes first)
document.addEventListener('click', (e) => {
  for (let n = e.target; n && n !== document; n = n.parentNode) {
    if (n.dataset && n.dataset.busy) { e.preventDefault(); e.stopImmediatePropagation(); return; } // already working
    const h = n.onclick;
    if (typeof h === 'function' && !h._busyWrapped && !(n.dataset && n.dataset.nobusy)) { // data-nobusy: the button shows its own progress
      const owner = n;
      const w = function (ev) { const was = !!owner.disabled; return withBusy(owner, h.call(this, ev), was); };
      w._busyWrapped = true; owner.onclick = w;
    }
  }
}, true);
// data-a actions
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const fn = A[el.dataset.a]; if (!fn) return;
  e.preventDefault(); e.stopPropagation();
  if (el.dataset.busy) return;
  const was = !!el.disabled;
  withBusy(el, fn(el, e), was);
});
['input', 'change'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.target.closest && e.target.closest('#view') && VIEWS[K.route] && VIEWS[K.route].form && !e.target.closest('[data-a]')) K.viewDirty = true; }));
document.addEventListener('input', (e) => { const el = e.target.closest('[data-i]'); if (el && I[el.dataset.i]) I[el.dataset.i](el, e); });
document.addEventListener('change', (e) => { const el = e.target.closest('[data-c]'); if (el && CH[el.dataset.c]) CH[el.dataset.c](el, e); });
A.sheetClose = async () => { const top = K.sheets[K.sheets.length - 1]; if (top && top._confirmClose && !(await top._confirmClose())) return; closeSheet(); }; // _confirmClose: asks first (unsaved items)
A.go = (el) => { closeSheet(); go(el.dataset.r); };
A.toggleX = (el) => { const k = el.dataset.k; K.ui.expanded[k] = !K.ui.expanded[k]; render(true); };
A.moreMenu = () => {
  const main = meRider() ? ['ride'] : K.info && K.info.edition === 'resto' ? ['home', 'floor', 'tickets', 'menu'] : ['home', 'buy', 'sell', 'stock'];
  const list = sections().filter((sec) => !main.includes(sec[0]) && secRoutes(sec).length);
  openSheet({ title: 'More', body: '<div class="card list">' + list.map((sec) => { const c = secCount(sec); return '<div class="li" data-a="go" data-r="' + secRoutes(sec)[0] + '"><div class="av ink">' + ic(sec[2]) + '</div><div class="grow t">' + sec[1] + '</div>' + (c ? '<span class="nav-count">' + c + '</span>' : '') + ic('chev', 'sm') + '</div>'; }).join('') + '</div>' });
};
const VIEWS = {};

/* small UI bits */
const kpi = (l, v, s, hero) => '<div class="card kpi' + (hero ? ' hero' : '') + '"><div class="l">' + l + '</div><div class="v money">' + v + '</div>' + (s ? '<div class="s">' + s + '</div>' : '') + '</div>';
const statusBadge = (st) => ({ paid: '<span class="badge ok">Paid</span>', partial: '<span class="badge warn">Deposit</span>', unpaid: '<span class="badge bad">Unpaid</span>', cancelled: '<span class="badge">Cancelled</span>' }[st] || '');
const sel = (name, opts, val, extra = '') => '<select class="inp" name="' + name + '" ' + extra + '>' + opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return '<option value="' + esc(v) + '"' + (String(v) === String(val ?? '') ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('') + '</select>';
const field = (label, inner, cls = '') => '<label class="f ' + cls + '">' + (String(label).includes('class="itip"') ? '<span class="f-l">' + label + '</span>' : label) + inner + '</label>'; // label + (i) on one line
const inp = (name, val, attrs = '') => '<input class="inp" name="' + name + '" value="' + esc(val ?? '') + '" ' + attrs + '>';
const expiryBadge = (d) => { if (!d) return ''; const n = daysUntil(d); const w = num(S().expiryWarnDays) || 60; return n < 0 ? '<span class="badge bad">Expired ' + fmtDate(d) + '</span>' : n <= 30 ? '<span class="badge bad">Exp. ' + fmtDate(d) + '</span>' : n <= w ? '<span class="badge warn">Exp. ' + fmtDate(d) + '</span>' : '<span class="badge">Exp. ' + fmtDate(d) + '</span>'; };

/* ---------- photos ---------- */
async function resizeImage(file, max, q) {
  const url = URL.createObjectURL(file); const img = new Image(); img.src = url;
  try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw new Error('Could not read that image'); }
  const r = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas');
  c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return { dataUrl: c.toDataURL('image/jpeg', q), blob: await new Promise((res) => c.toBlob(res, 'image/jpeg', q)) };
}
/** Store a photo: uploads to file storage when available, else keeps a small inline copy. Returns the ref to save on the product. */
async function storePhoto(file) {
  const big = await resizeImage(file, 640, 0.78);
  if (K.store.uploadImage) { try { const id = await K.store.uploadImage(big.blob); if (id) return id; } catch (e) { console.warn('upload failed, using inline photo', e); } }
  return (await resizeImage(file, 260, 0.72)).dataUrl;
}
function photoPicker(opt) { if (!has('photos')) { toast('Photos are not included in your plan', true); return Promise.resolve(null); } return snapPhoto(opt); }
/** look at an item's photos: one big, the others below (arrows / swipe / keys to move) */
function photoViewer(refs, at, title, opt) {
  const L = (refs || []).map(imgSrc).filter(Boolean); if (!L.length) return; let i = Math.max(0, Math.min(L.length - 1, at || 0));
  const id = opt && opt.id && canPhoto() ? opt.id : ''; // an item's photos: change them from here
  const sh = openSheet({ title: title || 'Photos', wide: true, body: '<div class="pv-gal"><div class="pv-big"></div><div class="pv-th"></div></div>', foot: id ? '<button type="button" class="btn" data-a="sheetClose">Close</button><button type="button" class="btn pri" data-a="photoChange" data-id="' + esc(id) + '">' + ic('cam', 'sm') + 'Change the photo</button>' : '' });
  const draw = () => {
    $('.pv-big', sh).innerHTML = '<img src="' + esc(L[i]) + '" alt="">' + (L.length > 1 ? '<button type="button" class="pv-nav l" data-pv="-1" aria-label="Previous photo">‹</button><button type="button" class="pv-nav r" data-pv="1" aria-label="Next photo">›</button><span class="pv-n">' + (i + 1) + ' / ' + L.length + '</span>' : '');
    $('.pv-th', sh).innerHTML = L.length > 1 ? L.map((u, k) => '<button type="button" class="' + (k === i ? 'on' : '') + '" data-pvi="' + k + '" aria-label="Photo ' + (k + 1) + '"><img src="' + esc(u) + '" alt="" loading="lazy"></button>').join('') : '';
  };
  sh.addEventListener('click', (e) => { const b = e.target.closest('[data-pv],[data-pvi]'); if (!b) return; i = b.dataset.pvi !== undefined ? +b.dataset.pvi : (i + +b.dataset.pv + L.length) % L.length; draw(); });
  sh.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { i = (i + (e.key === 'ArrowRight' ? 1 : -1) + L.length) % L.length; draw(); } });
  let x0 = null; sh.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  sh.addEventListener('touchend', (e) => { if (x0 === null || L.length < 2) return; const d = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(d) > 40) { i = (i + (d < 0 ? 1 : -1) + L.length) % L.length; draw(); } });
  draw();
}

A.refPhoto = (el) => photoViewer([el.dataset.ref], 0, el.dataset.n); // any photo, whole (a dish on the menu…)
document.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && (t.classList.contains('thumb') || t.closest('.pimg'))) t.style.visibility = 'hidden'; }, true);

A.pickLoc = () => {
  const L = myLocs(); if (L.length < 2) return;
  openSheet({ title: 'Working at', body: '<div class="card list">' + L.map((l) => '<div class="li" data-a="setLoc" data-id="' + l.id + '"><div class="av' + (l.id === K.loc ? '' : ' ink') + '">' + ic('home', 'sm') + '</div><div class="grow t">' + esc(l.name) + '</div>' + (l.id === K.loc ? ic('check') : '') + '</div>').join('') + '</div><div class="tiny muted mt">Sales and stock counts use this location.</div>' });
};
A.setLoc = (el) => { K.loc = el.dataset.id; K.ui.repLoc = ''; K.ui.assetLoc = ''; delete K.ui.dcLoc; /* each place shows its own records */ fixLoc(); closeSheet(); render(true); toast('Now working at ' + locName(K.loc)); };

/* ---------- activity log (hosted & this-device modes; the SaaS server keeps its own tamper-proof log) ---------- */
const DEVICE = (() => { try { let d = localStorage.getItem('aahsso-device'); if (!d) { d = 'd' + Math.random().toString(36).slice(2, 8); localStorage.setItem('aahsso-device', d); } return d; } catch (e) { return 'd0'; } })();
const actLookups = () => ({ product: (id) => (byId('products', id) || {}).name || 'item', customer: (id) => (byId('customers', id) || {}).name || 'customer', loc: (id) => locName(id), ship: (id) => (byId('shipments', id) || {}).name || 'container', supplier: (id) => (byId('suppliers', id) || {}).name || 'supplier', asset: (id) => (byId('assets', id) || {}).name || 'asset', funder: (id) => (byId('funders', id) || {}).name || 'owner', role: (k) => (KC.rolesWith(S().roles)[k] || {}).label, F, money });
const logPath = (uidv) => 'log/' + String(uidv || 'anon').replace(/[^A-Za-z0-9_\-.:@+~]/g, '_') + '/d';
let _logT;
function logActivity(col, before, after, offline) {
  if (K.info.mode === 'saas' || !K.store || String(col).startsWith('log/') || col === 'requests') return;
  let lines; try { lines = KC.describeChange(col, before, after, actLookups()); } catch (e) { console.warn('describe', e); return; }
  if (!lines.length) return;
  const now = new Date(); const date = todayStr(now); const docId = date + '_' + DEVICE; const key = 'aahsso-log-' + docId + '-' + (K.me.id || '');
  let doc; try { doc = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { }
  if (!doc) doc = K._logDoc && K._logDoc.id === docId ? K._logDoc : { id: docId, date, uid: K.me.id || '', user: K.me.name || '', device: DEVICE, entries: [] };
  lines.forEach((l) => doc.entries.push(Object.assign({ at: now.toISOString(), uid: K.me.id || '', user: K.me.name || 'Owner', role: roleLabel(), loc: K.loc, col, id: (after || before || {}).id || '', device: DEVICE, offline: !!offline || navigator.onLine === false }, l)));
  if (doc.entries.length > 1500) doc.entries = doc.entries.slice(-1500);
  K._logDoc = doc; try { localStorage.setItem(key, JSON.stringify(doc)); } catch (e) { }
  clearTimeout(_logT); _logT = setTimeout(() => { const d = JSON.parse(JSON.stringify(K._logDoc)); const path = logPath(K.me.id); withTimeout(K.store.put(path, d.id, d), 12000).catch((e) => { if (isNetErr(e)) enqueue(path, d.id, d); }); }, 1500);
}
async function askReason(title, options, okLabel) {
  return new Promise((res) => {
    const sh = openSheet({ title, body: '<div class="col">' + field('Reason', sel('rsn', options, options[0])) + field('Details (optional)', inp('rsnNote', '')) + '</div>', foot: '<button class="btn grow" data-a="sheetClose">Back</button><button class="btn pri grow" id="rsnOk">' + esc(okLabel || 'Continue') + '</button>', onClose: () => res(null) });
    $('#rsnOk', sh).onclick = () => { const v = formVals(sh); sh._onClose = null; closeSheet(); res([v.rsn, v.rsnNote].filter(Boolean).join(' · ')); };
  });
}

/* ================= data tables (one component for every list in the app) =================
 * One value per column. Each table has a Compact view (the key columns, marked core) and a Full view (every column),
 * remembered per table on this device. Click a header to sort. Numbers are right-aligned with even-width digits.
 *
 * dataTable({
 *   id,                       unique id (also the wrapper element's id)
 *   rows,                     array of records
 *   cols: [{ k, label,        column key + header
 *            v: (r) => value, raw value — used for sorting and as the cell text when no html()
 *            html: (r) => '',  optional cell html (one value: text, a badge, a link…)
 *            num | money,      right-aligned numbers (money: formatted with fmt())
 *            core,             shown in Compact view
 *            wrap,             allow 2 lines (long text such as item lists); otherwise one line with … and a tooltip
 *            total: (rows) => html for the footer }],
 *   rowAttr: (r) => ' data-a="…" data-id="…"',  makes rows clickable
 *   rowClass: (r) => '',      e.g. 'cx' for cancelled
 *   expand: { key: (r) => 'k', html: (r) => '' },  optional detail row (toggled with data-a="toggleX")
 *   empty: 'html when there are no rows', limit: 300, footLabel: 'Total' })
 */
const DT_STORE = 'aahsso-tables';
function dtPrefs() { if (!K.ui.dt) { try { K.ui.dt = JSON.parse(localStorage.getItem(DT_STORE) || '{}') || {}; } catch (e) { K.ui.dt = {}; } } return K.ui.dt; }
function dtSet(id, patch) { const p = dtPrefs(); p[id] = Object.assign({}, p[id], patch); try { localStorage.setItem(DT_STORE, JSON.stringify(p)); } catch (e) { } }
const dtMode = (id) => (dtPrefs()[id] || {}).mode || 'compact';
/** 1 line, 2 lines; 1 category, 2 categories */
const dtPlural = (w, n) => n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's';
function dataTable(cfg) {
  const { id, rows } = cfg; const pref = dtPrefs()[id] || {};
  const st = isStore(); const mode = cfg.bar === false || st ? 'compact' : dtMode(id); // Aahsso Store: always the short table, no view switch // a plain small table: its key columns only, no view switch
  const allCols = cfg.cols.filter(Boolean);
  const cols = mode === 'full' ? allCols : allCols.filter((c) => c.core && !(st && c.st === false));
  const hidden = allCols.length - cols.length;
  const cellText = (c, r) => { const v = c.v ? c.v(r) : ''; return v === null || v === undefined || v === '' ? '' : String(v); };
  let list = rows.slice();
  const sc = pref.sort && allCols.find((c) => c.k === pref.sort.k);
  if (sc) {
    const dir = pref.sort.dir === 'desc' ? -1 : 1;
    list.sort((a, b) => { const x = sc.v ? sc.v(a) : '', y = sc.v ? sc.v(b) : ''; if (x === y) return 0; if (x === '' || x === null || x === undefined) return 1; if (y === '' || y === null || y === undefined) return -1; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })) * dir; });
  }
  const limit = cfg.limit || 300; let shown = list.slice(0, limit);
  // grouped (cfg.group): every line is a row, under a header row for its group (a receipt, a purchase…); the groups keep
  // their order, sorting a column sorts the lines inside each group; the header's figures sit in the lines' columns
  const G = cfg.group; let groups = null, nLines = list.length;
  if (G) {
    const gm = new Map(); rows.forEach((r) => { const k = G.key(r); if (!gm.has(k)) gm.set(k, []); });
    list.forEach((r) => gm.get(G.key(r)).push(r));
    groups = [...gm.entries()].map(([k, rs]) => ({ k, rows: rs })).filter((g) => g.rows.length);
    let n = 0; const keep = []; for (const g of groups) { if (keep.length && n + g.rows.length > limit) break; keep.push(g); n += g.rows.length; }
    shown = keep.flatMap((g) => g.rows); groups.shown = keep;
  }
  const isNum = (c) => c.num || c.money;
  const cell = (c, r) => {
    let inner;
    if (c.html) inner = c.html(r);
    else { const v = c.v ? c.v(r) : ''; inner = v === null || v === undefined || v === '' ? '<span class="dt-nil">—</span>' : c.money ? fmt(v) : typeof v === 'number' ? fmt(v) : esc(v); }
    const t = !isNum(c) && !c.html ? cellText(c, r) : '';
    // data-l: the column name, shown above the value when a phone draws the row as a small card (styles.css)
    return '<td class="' + [isNum(c) ? 'n' : '', c.wrap ? 'w' : '', c.cls || ''].filter(Boolean).join(' ') + '" data-l="' + esc(c.label || '') + '"' + (t && t.length > 18 ? ' title="' + esc(t) + '"' : '') + '>' + (c.wrap ? '<span class="dt-clamp">' + inner + '</span>' : inner) + '</td>';
  };
  const head = cols.map((c) => { const on = sc && sc.k === c.k; return '<th class="' + (isNum(c) ? 'n' : '') + (on ? ' on' : '') + '" data-a="dtSort" data-t="' + id + '" data-k="' + c.k + '" aria-sort="' + (on ? (pref.sort.dir === 'desc' ? 'descending' : 'ascending') : 'none') + '" title="Sort by ' + esc(c.label) + '">' + esc(c.label) + '<span class="dt-arrow">' + (on ? (pref.sort.dir === 'desc' ? '▼' : '▲') : '') + '</span></th>'; }).join('');
  const lineRow = (r) => '<tr class="' + ['dt-gl', cfg.rowClass ? cfg.rowClass(r) : ''].filter(Boolean).join(' ') + '"' + (cfg.rowAttr ? cfg.rowAttr(r) : '') + '>' + cols.map((c) => cell(c, r)).join('') + '</tr>';
  const gHead = (g) => { const ti = cols.findIndex((c) => c.g); const span = ti < 0 ? cols.length : Math.max(1, ti);
    return '<tr class="dt-g"' + (G.attr ? G.attr(g.rows) : '') + '><td class="dt-gt" colspan="' + span + '">' + G.title(g.rows) + '</td>' + cols.slice(span).map((c) => '<td class="' + [isNum(c) ? 'n' : '', c.gcls || ''].filter(Boolean).join(' ') + '" data-l="' + esc(c.label || '') + '">' + (c.g ? c.g(g.rows) : '') + '</td>').join('') + '</tr>'; };
  const body = G ? groups.shown.map((g) => gHead(g) + g.rows.map(lineRow).join('')).join('') : shown.map((r) => {
    const open = cfg.expand && K.ui.expanded[cfg.expand.key(r)];
    return '<tr class="' + [cfg.rowClass ? cfg.rowClass(r) : '', open ? 'open' : ''].filter(Boolean).join(' ') + '"' + (cfg.rowAttr ? cfg.rowAttr(r) : '') + '>' + cols.map((c) => cell(c, r)).join('') + '</tr>' +
      (open ? '<tr class="dt-detail"><td colspan="' + cols.length + '">' + cfg.expand.html(r) + '</td></tr>' : '');
  }).join('');
  const hasFoot = cols.some((c) => c.total);
  const foot = hasFoot ? '<tfoot><tr>' + cols.map((c, i) => '<td class="' + (isNum(c) ? 'n' : '') + '"' + (c.total ? ' data-l="' + esc(c.label || '') + '"' : '') + '>' + (c.total ? c.total(list) : i === 0 ? (cfg.footLabel || 'Total') + ' · ' + (G ? fmt(groups.length) + ' ' + G.noun + (groups.length === 1 ? '' : 's') : fmt(list.length)) : '') + '</td>').join('') + '</tr></tfoot>' : '';
  const bar = cfg.bar === false ? '' : '<div class="dt-bar"><span class="dt-count">' + (G ? fmt(groups.length) + ' ' + G.noun + (groups.length === 1 ? '' : 's') + ' · ' + fmt(nLines) + ' line' + (nLines === 1 ? '' : 's') + (groups.shown.length < groups.length ? ' · showing first ' + groups.shown.length : '') : fmt(list.length) + ' ' + dtPlural(cfg.noun || 'row', list.length) + (list.length > limit ? ' · showing first ' + limit : '')) + '</span>' +
    (st ? '' : '<span class="dt-cols">') + (st ? '' : hidden ? hidden + ' more column' + (hidden === 1 ? '' : 's') + ' in Full view' : mode === 'full' && allCols.some((c) => !c.core) ? 'All ' + allCols.length + ' columns' : '') + (st ? '' : '</span>') +
    (!st && allCols.some((c) => !c.core) ? '<div class="seg dt-mode" role="group" aria-label="Table view"><button type="button" class="' + (mode === 'compact' ? 'on' : '') + '" data-a="dtMode" data-t="' + id + '" data-v="compact" aria-pressed="' + (mode === 'compact') + '">Compact</button><button type="button" class="' + (mode === 'full' ? 'on' : '') + '" data-a="dtMode" data-t="' + id + '" data-v="full" aria-pressed="' + (mode === 'full') + '">Full view</button></div>' : '') + '</div>';
  return '<div class="card dt dt-' + mode + '" id="' + id + '">' + bar +
    (rows.length ? '<div class="dt-scroll"><table class="dt-t' + (G ? ' dt-grp' : '') + '"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody>' + foot + '</table></div>' : '<div class="empty">' + (cfg.empty || 'Nothing here yet.') + '</div>') + '</div>';
}
/** Redraw only one table (sorting / view toggle) without losing what is typed elsewhere on the page. */
const DT_REDRAW = {}; // id → function, for tables drawn outside a view's render() (e.g. loaded from the server)
function dtRefresh(id) {
  if (DT_REDRAW[id] && document.getElementById(id)) return DT_REDRAW[id]();
  const old = document.getElementById(id); if (!old || !VIEWS[K.route]) return render(true);
  const sheet = old.closest('.scrim');
  if (sheet && sheet._refresh) return sheet._refresh();
  const tmp = document.createElement('div'); tmp.innerHTML = VIEWS[K.route].render();
  const neu = tmp.querySelector('#' + CSS.escape(id)); if (neu) old.replaceWith(neu); else render(true);
}
A.dtMode = (el) => { dtSet(el.dataset.t, { mode: el.dataset.v }); dtRefresh(el.dataset.t); };
A.dtSort = (el) => {
  const id = el.dataset.t, k = el.dataset.k; const cur = (dtPrefs()[id] || {}).sort;
  // asc → desc → original order
  const next = !cur || cur.k !== k ? { k, dir: 'asc' } : cur.dir === 'asc' ? { k, dir: 'desc' } : null;
  dtSet(id, { sort: next }); dtRefresh(id);
};
/* small cell helpers */
const dtDate = (d) => d ? '<span class="nowrap">' + esc(fmtDate(d)) + '</span>' : '<span class="dt-nil">—</span>';
const dtNil = '<span class="dt-nil">—</span>';
const dtSum = (rows, f) => rows.reduce((a, r) => a + (num(f(r)) || 0), 0);
A.syncIssues = () => {
  const draw = () => K.failed.length ? K.failed.map((f, i) => '<div class="card pad mb"><b>' + esc(failLabel(f)) + '</b><div class="small muted">' + esc(f.at ? fmtDT(f.at) : '') + '</div><div class="small mt">' + esc(f.error || '') + '</div><div class="row wrap mt">' +
    '<button class="btn pri sm" data-fx="retry" data-i="' + i + '">' + (f.code === 'approval_required' ? ic('key', 'sm') + 'Ask a manager to approve' : ic('undo', 'sm') + 'Try again') + '</button><button class="btn ghost sm" data-fx="drop" data-i="' + i + '">Discard</button></div></div>').join('')
    : '<div class="empty">' + ic('check') + ' Everything is synced.</div>';
  const sh = openSheet({ title: 'Changes that need attention', body: '<p class="small muted">These were made without internet. The server did not accept them yet — nothing is lost until you discard it.</p><div id="fxList">' + draw() + '</div>', foot: '<button class="btn grow" data-a="sheetClose">Close</button>' });
  $('#fxList', sh).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-fx]'); if (!b) return; const i = +b.dataset.i; const f = K.failed[i]; if (!f) return;
    if (b.dataset.fx === 'drop') { if (!(await confirmBox('Discard this change? ' + failLabel(f) + ' stays as it is on the server.', 'Discard'))) return; K.failed.splice(i, 1); persistFailed(); }
    else {
      b.disabled = true;
      try {
        if (f.data) await putWithApprovals(f.col, Object.assign({ id: f.id }, f.data), f.data); else await K.store.del(f.col, f.id);
        K.failed.splice(i, 1); persistFailed(); toast('Saved'); if (K.store._refresh) K.store._refresh(f.col);
      } catch (x) { b.disabled = false; if (x && x.code === 'not_approved') return; f.error = x.message || x.code; f.code = x.code || ''; persistFailed(); toast(isNetErr(x) ? OFFLINE_MSG : 'Still not accepted: ' + (x.message || x.code), true); }
    }
    $('#fxList', sh).innerHTML = draw();
  });
};
/* ---------- one value per table cell ----------
 * Every table (app, sheets, admin) shows one thing per cell: a cell built with extra lines under its value
 * (a sub-text, a note, a second number) keeps only its first line; the rest goes in the cell's hover text.
 * Cells with inputs (forms), detail rows (colspan) and tables marked data-multi are left as they are. */
(function () {
  const BLOCK = /^(DIV|P|UL|OL|TABLE|SECTION|H[1-6])$/;
  const empty = (n) => n.nodeType === 3 ? !n.textContent.trim() : n.nodeType === 8;
  const isBreak = (n) => n.nodeType === 1 && (BLOCK.test(n.tagName) || n.tagName === 'BR');
  const hasBlockKids = (el) => [...el.childNodes].some(isBreak);
  function tidy(td) {
    if (td.dataset.one || td.colSpan > 1 || td.closest('[data-multi], .dt-detail') || td.querySelector('input, select, textarea')) return;
    td.dataset.one = '1';
    let box = td;
    for (let i = 0; i < 4; i++) { // step into a single wrapper (e.g. the clamp span, a row div) to find the lines
      const kids = [...box.childNodes].filter((n) => !empty(n));
      if (kids.length === 1 && kids[0].nodeType === 1 && kids[0].matches('.ph-row')) { box = kids[0].lastElementChild || kids[0]; continue; } // photo + text: tidy the text beside the photo
      if (kids.length === 1 && kids[0].nodeType === 1 && !kids[0].matches('.badge, a, button') && hasBlockKids(kids[0])) box = kids[0]; else break;
    }
    const lines = [[]];
    [...box.childNodes].forEach((n) => { if (n.nodeType === 1 && n.tagName === 'BR') lines.push([]); else if (isBreak(n)) { lines.push([n]); lines.push([]); } else lines[lines.length - 1].push(n); });
    const real = lines.filter((l) => l.some((n) => !empty(n)));
    if (real.length < 2) return;
    if (real.slice(1).some((l) => l.some((n) => n.nodeType === 1 && (n.matches('button, a, [data-a]') || n.querySelector('button, a, [data-a]'))))) return; // actions: keep them all
    const extra = real.slice(1).map((l) => l.map((n) => n.textContent.trim()).join(' ').trim()).filter(Boolean);
    [...box.childNodes].forEach((n) => { if (!real[0].includes(n)) n.remove(); });
    if (extra.length && !td.title) td.title = extra.join(' · ');
  }
  function sweep(root) { if (root.nodeType !== 1) return; if (root.tagName === 'TD') tidy(root); root.querySelectorAll && root.querySelectorAll('td').forEach(tidy); }
  window.oneValueCells = sweep;
  const start = () => { sweep(document.body); new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(sweep))).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
