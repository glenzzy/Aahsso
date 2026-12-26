/* Aahsso — the setup guide: every step to set a business up, in one place.
   Six parts: Your business → Starting capital → Money & prices → Your team → Your goods (or products, or menu & tables)
   → Start selling. Each step ticks itself from the real records (nothing to tick by hand), explains what you need and
   what Aahsso does with it, and opens the very screen that does it — a window over the guide, or the page with a
   "Back to the setup guide" bar on top. Optional steps can be skipped; skips are kept for the whole business.
   Home, the side menu, the account menu, Help and the tour all lead here until everything is done. */

const SU_HIDE = 'aahsso-setup-hide'; // the Home reminder, closed on this device
const suEd = () => (K.info && K.info.edition === 'resto' ? 'resto' : isStore() ? 'store' : 'import');
const suSkips = () => S().setupSkip || [];

/** the steps, by part, for this edition and this person (what they cannot do is left out) */
function setupParts() {
  const s = S(); const saas = K.info.mode === 'saas'; const ed = suEd(); const op = byId('capital', 'opening');
  const named = !!s.businessName && s.businessName !== KC.DEFAULT_SETTINGS.businessName;
  const cm = KC.homeCountry(s) === 'CM';
  const sold = K.raw.sales.some((x) => !x.opening && x.status !== 'cancelled');
  const bought = K.raw.lots.some((l) => !l.opening);
  const set = (k) => can('settings') && (!k || has(k));
  const st = (o) => o; // readability: one step
  const parts = [
    { k: 'biz', t: 'Your business', lead: 'Who you are, so customers recognise you.', steps: [
      saas && typeof canBilling === 'function' && canBilling() && st({ id: 'plan', ic: 'card', t: 'Choose your plan', why: 'A free trial or a paid plan: it decides which tools you get.',
        tip: 'You can change plan at any time in Billing & subscription. What you record is never lost when you change.',
        need: ['The plan that fits your business', 'MTN MoMo, Orange Money or a bank, for a paid plan'], gets: 'Opens the tools of your plan for everyone in your team.',
        min: 1, done: !planGate(), go: { r: 'plans' }, btn: 'See the plans' }),
      set() && st({ id: 'details', ic: 'gear', t: 'Add your business details', why: 'Name, logo, phone and address, printed on every receipt.',
        tip: 'A clear name and phone number on receipts brings customers back. The logo also shows on your online shop and in the app.',
        need: ['Your business name and phone number', 'Your address or area', 'Your logo as a square picture (optional)'], gets: 'Puts them on receipts, WhatsApp messages, debt reminders and your online shop.',
        min: 2, done: named && !!(s.phone || s.logo) /* the address has a default */, go: { r: 'settings', sec: 'business' }, btn: 'Add my details' }),
    ] },
    { k: 'capital', t: 'Starting capital', lead: 'Where the business stands on the day it starts with Aahsso.', steps: [
      can('capital') && navOk('finance') && st({ id: 'capital', ic: 'wallet', t: 'Set your starting capital', why: 'Your places, money, goods, owners and debts on day one.',
        tip: 'Aahsso counts your profit, your cash and your net worth from this day. Without it, the first cash count and the net worth cannot be right. A new business only needs its places and what the owners put in.',
        need: op && op.mode === 'new' ? ['Your shop or warehouse', 'What each owner puts in, and into which account'] : ['Your shops and warehouses, and who runs each one', 'The money in each till, bank and mobile money account', 'What you have in stock and what it cost', 'Who owns the business, your loans, who owes you and whom you owe'],
        gets: 'Turns every line into real records: stock at its place, accounts with their balance, equipment, debts and loans. Your net worth shows as you type.',
        min: op && op.mode === 'new' ? 3 : 10, done: !!op, go: { a: 'capOpening' }, btn: op ? 'Review my starting capital' : 'Set it up now', sub: suCapSteps(op) }),
    ] },
    { k: 'money', t: 'Money & prices', lead: 'How customers pay you and how your prices are set.', steps: [
      cm && set() ? st({ id: 'momo', ic: 'phone', t: 'Add your Mobile Money numbers', why: 'The MTN and Orange numbers customers send money to.',
        tip: 'Use one number per place if you like — e.g. one for the till, another for the bar. Each payment then lands in the right account.',
        need: ['Your MTN MoMo and Orange Money numbers', 'The name registered on each number'], gets: 'Shows the right number to the customer at payment, prints it on receipts and reminders, and suggests the withdrawal charge.',
        min: 2, done: (s.momoAccounts || []).length > 0, go: { r: 'settings', sec: 'money' }, btn: 'Add my numbers' })
        : !cm && (can('capital') || can('reports')) && navOk('finance') && st({ id: 'accounts', ic: 'bank', t: 'Add your bank and wallet accounts', why: 'Where your money is kept: till, bank, mobile wallet.',
          tip: 'Give each shop its own cash and wallets: its daily cash count then only shows its own money.',
          need: ['The name of each bank or wallet, and its currency', 'The place each one belongs to'], gets: 'Each payment lands in an account, so every balance can be checked against the bank or the till.',
          min: 2, done: accAll().some((a) => !a.builtin && !a.archived), go: { r: 'finance', tab: 'accounts' }, btn: 'Add an account' }),
      ed !== 'resto' && set() && st({ id: 'pricing', ic: 'tag', t: 'Check your pricing', why: 'Your usual markup, how prices are rounded, when stock is low.', opt: true, skip: 'Keep as it is',
        tip: ed === 'import' ? 'Selling price = full cost (purchase, shipping, customs) + your markup, then rounded. You can still change any price in Stock.' : 'Selling price = what you paid + your markup, then rounded. You can still change any price in Stock.',
        need: ['The markup you usually add, in %', 'How you round prices (to 25, 50, 100…)'], gets: 'Works out each selling price for you and warns you before an item runs out.',
        min: 1, done: num(s.defaultMarkup) !== num(KC.DEFAULT_SETTINGS.defaultMarkup) || num(s.roundTo) !== num(KC.DEFAULT_SETTINGS.roundTo), go: { r: 'settings', sec: 'pricing' }, btn: 'Check my pricing' }),
    ] },
    { k: 'team', t: 'Your team', lead: 'Who works with you, and what each one may do.', steps: [
      can('team') && navOk('team') && st({ id: 'team', ic: 'users', t: 'Add your team', why: 'Each person gets their own login and only what their role allows.', opt: true, skip: 'I work alone',
        tip: 'Roles decide what each person sees: sales staff do not see your costs or profit unless you allow it. You can change a role at any time.',
        need: ['Each person’s name, and a phone number or email', 'Their role: manager, sales, cashier…'], gets: 'Records who sold what and who handled the cash, so each day’s money has a name on it.',
        min: 2, done: (K.raw.members || []).length > 1, go: saas && A.saasAdd ? { a: 'saasAdd' } : { r: 'team' }, btn: 'Add a team member' }),
    ] },
    { k: 'goods', t: ed === 'resto' ? 'Menu & tables' : ed === 'store' ? 'Your products' : 'Your goods', lead: ed === 'resto' ? 'What you serve, and where your customers sit.' : ed === 'store' ? 'What you sell, in stock and priced.' : 'From the shop where you buy them to your warehouse.', steps: ed === 'resto' ? [
      navOk('menu') && can('menu') && st({ id: 'menu', ic: 'tag', t: 'Add your menu', why: 'Dishes and drinks, with price, category and photo.',
        tip: 'A drink taken from stock counts down by itself. A dish can be cooked in a pot and sold by the plate.',
        need: ['Your menu with prices', 'Photos of your dishes (optional)'], gets: 'Customers see it on the QR menu; the waiters and the kitchen work from it.',
        min: 5, done: (K.raw.menu || []).some((m) => m.name), go: { r: 'menu' }, btn: 'Open the menu' }),
      navOk('floor') && can('tables') && st({ id: 'tables', ic: 'table', t: 'Set up your tables', why: 'Areas and tables, each with its own QR code.',
        tip: 'Print the QR codes and put one on each table. Customers scan it to see the menu and order from their phone.',
        need: ['Your areas (inside, terrace, VIP…)', 'How many tables in each'], gets: 'Shows your tables live: new orders, food ready, bill asked.',
        min: 3, done: (K.raw.tables || []).length > 0, go: { a: 'floorSetup' }, btn: 'Set up my tables' }),
    ] : ed === 'store' ? [
      can('purchases') && st({ id: 'products', ic: 'buy', t: 'Add your products', why: 'Record a purchase, or bring in a whole list from Excel.',
        tip: 'Stock you already had on day one goes in the starting capital. New purchases go here.',
        need: ['Your supplier’s receipt, or an Excel list of your items', 'Quantities and what you paid'], gets: 'Puts the items in stock with a selling price, ready to sell at the till.',
        min: 3, done: bought || K.raw.products.some((p) => !p.archived), go: { a: 'newPurchase' }, btn: 'Record a purchase' }),
    ] : [
      can('purchases') && st({ id: 'buy', ic: 'buy', t: 'Record your first purchase', why: 'What you bought, from whom, and how you paid.',
        tip: 'Bought in Cameroon? It goes straight to stock. Bought abroad? It waits to be shipped. Anything not paid becomes a bill to pay.',
        need: ['The receipt or the list of items', 'Quantities and prices, in dollars or francs'], gets: 'Keeps the cost of every item, so you see the real profit on each sale.',
        min: 3, done: bought, go: { a: 'newPurchase' }, btn: 'Record a purchase' }),
      can('containers') && navOk('ship') && st({ id: 'ship', ic: 'ship', t: 'Put it in a shipment', why: 'Group what you bought abroad into one container.', opt: true, skip: 'I only buy locally',
        tip: 'Freight, BESC and other shipping costs are shared over the items in the shipment.',
        need: ['The container number and loading date', 'The freight and other shipping costs'], gets: 'Follows the shipment step by step: consolidating, loading, on the way.',
        min: 2, done: K.raw.shipments.length > 0, go: { a: 'newShip' }, btn: 'Start a shipment' }),
      can('containers') && navOk('receive') && st({ id: 'receive', ic: 'check', t: 'Receive it', why: 'Arrival, customs, unloading: the goods enter your stock.', opt: true, skip: 'I only buy locally',
        tip: 'Customs and clearing are added to the cost of each item, so each one shows its real cost.',
        need: ['The customs and clearing costs', 'The count of what arrived'], gets: 'Puts the goods in stock with a selling price and their labels.',
        min: 3, done: K.raw.shipments.some((x) => stIdx(x.status) >= 5), go: { r: 'receive' }, btn: 'Open Receive' }),
    ] },
    { k: 'sell', t: 'Start selling', lead: 'Your first sale, your first day closed.', steps: [
      can('sell') && st({ id: 'sale', ic: 'sell', t: ed === 'resto' ? 'Serve your first order' : 'Make your first sale', why: 'Cash, MTN MoMo or Orange Money, with a receipt.',
        tip: 'A sale on credit is fine: the customer then shows in “Owed to you”, and Aahsso can remind them.',
        need: [ed === 'resto' ? 'A dish or a drink on the menu' : 'An item in stock'], gets: 'Takes the item out of stock, puts the money in the right account and sends the receipt by WhatsApp.',
        min: 1, done: sold, go: ed === 'resto' ? { r: 'floor' } : { a: 'newSale' }, btn: ed === 'resto' ? 'Open the tables' : 'Make a sale' }),
      navOk('cash') && st({ id: 'close', ic: 'wallet', t: 'Close your first day', why: 'Count the cash and hand it over.',
        tip: 'Do it every evening: a missing amount is found the same day, while everyone still remembers.',
        need: ['The cash in the till', 'Your MoMo and Orange Money balances'], gets: 'Compares what you counted with what Aahsso expects, and shows any difference at once.',
        min: 2, done: (K.raw.handovers || []).length > 0, go: { r: 'cash' }, btn: 'Close my day' }),
      set('onlineShop') && st({ id: 'shop', ic: 'globe', t: 'Open your online shop', why: 'A web page with your items, to share on WhatsApp and social media.', opt: true, skip: 'Not now',
        tip: 'Only items you choose are shown. You can set the price with the customer before they pay.',
        need: ['A short shop address, e.g. your business name'], gets: 'Customers order online; orders arrive in Sell → Online orders.',
        min: 2, done: !!s.shopEnabled, go: { r: 'settings', sec: 'shop' }, btn: 'Open my shop' }),
      set() && st({ id: 'receipt', ic: 'edit', t: 'Design your receipt', why: 'Logo, welcome message, NIU and QR code.', opt: true, skip: 'Keep the default',
        tip: 'The design is used on printed receipts, PDFs and WhatsApp receipts alike.',
        need: ['Your NIU / RCCM, if you print them', 'A short thank-you message'], gets: 'Every receipt you print or send uses this design.',
        min: 2, done: !!s.receipt, go: { a: 'receiptDesign' }, btn: 'Design my receipt' }),
    ] },
  ];
  const skips = suSkips();
  return parts.map((p) => Object.assign(p, { steps: p.steps.filter(Boolean).map((x) => Object.assign(x, { skipped: !x.done && !!x.opt && skips.includes(x.id) })) })).filter((p) => p.steps.length);
}
/** the steps of the starting capital, each with what is in it already */
function suCapSteps(op) {
  const has_ = { places: !!S().mainLocationName || placeList().length > 1, money: !!op && (op.accounts || []).some((a) => num(a.amount)), goods: K.raw.lots.some((l) => l.opening) || K.raw.assets.some((a) => a.opening),
    owners: equityFunders().length > 0, debts: K.raw.loans.some((l) => l.opening && !l.deleted) || K.raw.bills.some((b) => b.opening && b.status !== 'cancelled') || K.raw.sales.some((x) => x.opening && x.status !== 'cancelled'), review: !!op };
  const L = { places: ['Places', 'Shops, warehouses, currencies'], money: ['Money', 'Each till, bank and wallet'], goods: ['Goods', 'Stock and equipment'], owners: ['Owners', 'Who put in what'], debts: ['Debts', 'Loans, suppliers, customers'], review: ['Review', 'Your net worth on day one'] };
  const ks = op && op.mode === 'new' ? ['places', 'owners', 'review'] : ['places', 'money', 'goods', 'owners', 'debts', 'review'];
  return ks.map((k, i) => ({ k, i, t: L[k][0], d: L[k][1], done: has_[k] || !!op })); // saved: every step was gone through
}
/** every step, flat, with the next one to do */
function setupState() {
  const parts = setupParts(); const all = parts.reduce((a, p) => a.concat(p.steps), []);
  const ok = (x) => x.done || x.skipped;
  const next = all.find((x) => !ok(x) && !x.opt) || all.find((x) => !ok(x)) || null;
  const left = all.filter((x) => !ok(x));
  return { parts, all, next, done: all.filter(ok).length, total: all.length, left: left.length, mins: left.reduce((a, x) => a + x.min, 0), complete: !left.some((x) => !x.opt) };
}
const setupLeft = () => navOk('setup') && !setupState().complete;

/* ---------- the guide ---------- */
const suRing = (d, t) => { const p = t ? d / t : 1; const c = 2 * Math.PI * 22; return '<svg class="su-ring" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="22"/><circle class="on" cx="26" cy="26" r="22" stroke-dasharray="' + (c * p).toFixed(1) + ' ' + c.toFixed(1) + '"/></svg><b>' + Math.round(p * 100) + '%</b>'; };
function suStep(x, n, open) {
  const state = x.done ? 'done' : x.skipped ? 'skip' : open ? 'now' : '';
  const mark = x.done ? ic('check', 'sm') : x.skipped ? '–' : n;
  const head = '<button type="button" class="su-h" data-a="suOpen" data-id="' + x.id + '" aria-expanded="' + !!open + '"><span class="su-n">' + mark + '</span><span class="su-ic">' + ic(x.ic, 'sm') + '</span>' +
    '<span class="su-t"><b>' + esc(x.t) + '</b><small>' + esc(x.done ? x.why : x.skipped ? 'Skipped' : x.why) + '</small></span>' +
    '<span class="su-meta">' + (x.opt ? '<em>Optional</em>' : '') + (x.done ? '<i class="su-ok">Done</i>' : '<i>≈ ' + x.min + ' min</i>') + '</span>' + ic('down', 'sm') + '</button>';
  if (!open) return '<li class="su-st ' + state + '" data-id="' + x.id + '">' + head + '</li>';
  const subs = x.sub ? '<ol class="su-sub" aria-label="Steps of the starting capital">' + x.sub.map((c) => '<li class="' + (c.done ? 'done' : '') + '">' + (byId('capital', 'opening') ? '<button type="button" data-a="capOpening" data-step="' + c.i + '">' : '<span>') + '<i>' + (c.done ? ic('check', 'sm') : c.i + 1) + '</i><b>' + esc(c.t) + '</b><small>' + esc(c.d) + '</small>' + (byId('capital', 'opening') ? '</button>' : '</span>') + '</li>').join('') + '</ol>' : '';
  const body = '<div class="su-b">' + subs + '<div class="su-cols"><div><h4>' + ic('check', 'sm') + 'What you need</h4><ul>' + x.need.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>' +
    '<div><h4>' + ic('info', 'sm') + 'What Aahsso does with it</h4><p>' + esc(x.gets) + '</p></div></div>' +
    '<p class="su-tip"><b>Good to know</b> ' + esc(x.tip) + '</p>' +
    '<div class="su-acts"><button type="button" class="btn ' + (x.done ? '' : 'pri') + '" data-a="suGo" data-id="' + x.id + '">' + esc(x.done ? suAgain(x) : x.btn) + ic('chev', 'sm') + '</button>' +
      (x.opt && !x.done && can('settings') ? '<button type="button" class="btn ghost" data-a="suSkip" data-id="' + x.id + '">' + esc(x.skipped ? 'Do it after all' : x.skip || 'Skip') + '</button>' : '') + '</div></div>';
  return '<li class="su-st open ' + state + '" data-id="' + x.id + '">' + head + body + '</li>';
}
const suAgain = (x) => ({ plan: 'See my plan', capital: 'Review my starting capital', team: 'Open the team', sale: x.btn, close: 'Open the cash handover' })[x.id] || 'Open again';
VIEWS.setup = {
  render() {
    const st = setupState(); const seen = K._suSeen || null;
    // a step just finished: the next one opens by itself
    if (seen) { const fresh = st.all.filter((x) => (x.done || x.skipped) && !seen.has(x.id)); if (fresh.length && fresh.some((x) => x.id === K.ui.suOpen) && st.next) { K.ui.suOpen = st.next.id; K._suJust = fresh.map((x) => x.id); } }
    K._suSeen = new Set(st.all.filter((x) => x.done || x.skipped).map((x) => x.id));
    if (K.ui.suOpen === undefined) K.ui.suOpen = st.next ? st.next.id : '';
    K.setupFrom = null;
    let n = 0;
    const hero = '<section class="card su-hero"><div class="su-pr">' + suRing(st.done, st.total) + '</div><div class="grow">' +
      '<h2>' + (st.complete ? 'Your business is set up' : 'Set up your business') + infoTip('Each step ticks itself as soon as it is done in Aahsso — there is nothing to tick by hand. Do them in any order; optional steps can wait.', 'How the guide works') + '</h2>' +
      '<p class="muted">' + (st.complete ? 'Everything that matters is done. Come back here any time from Help or your account menu.' : 'Every step to get your business running in Aahsso, in order. Go at your pace: what you do is saved as you go.') + '</p>' +
      '<div class="su-hm"><span>' + st.done + ' of ' + st.total + ' steps done</span>' + (st.left ? '<span>About ' + st.mins + ' minutes left</span>' : '') + '</div></div>' +
      (st.next ? '<button type="button" class="btn pri lg su-cta" data-a="suGo" data-id="' + st.next.id + '"><span><small>Next step</small>' + esc(st.next.t) + '</span>' + ic('chev') + '</button>' : '<a class="btn lg su-cta" href="#home">Go to Home' + ic('chev') + '</a>') + '</section>' +
      '<nav class="su-map" aria-label="Parts of the setup">' + st.parts.map((p, i) => { const d = p.steps.filter((x) => x.done || x.skipped).length; return '<a href="#su-' + p.k + '" data-a="suTo" data-v="' + p.k + '" class="' + (d === p.steps.length ? 'done' : p.steps.some((x) => st.next && x.id === st.next.id) ? 'on' : '') + '"><i>' + (d === p.steps.length ? ic('check', 'sm') : i + 1) + '</i><span>' + esc(p.t) + '</span><small>' + d + '/' + p.steps.length + '</small></a>'; }).join('') + '</nav>';
    const body = st.parts.map((p, i) => { const d = p.steps.filter((x) => x.done || x.skipped).length;
      return '<section class="su-part" id="su-' + p.k + '"><header><span class="su-pn' + (d === p.steps.length ? ' done' : '') + '">' + (d === p.steps.length ? ic('check', 'sm') : i + 1) + '</span><div class="grow"><h3>' + esc(p.t) + '</h3><p class="hint">' + esc(p.lead) + '</p></div><span class="su-pc">' + d + '/' + p.steps.length + '</span></header>' +
        '<ol class="card su-list">' + p.steps.map((x) => suStep(x, ++n, K.ui.suOpen === x.id)).join('') + '</ol></section>'; }).join('');
    const tour = '<div class="su-foot"><button type="button" class="btn tour-btn" data-a="tourStart"><span class="tour-q" aria-hidden="true">?</span>How Aahsso works · 1-minute tour</button><a class="btn ghost" href="#help">' + ic('help', 'sm') + 'Help & support</a></div>';
    return '<div class="su-wrap">' + hero + body + tour + '</div>';
  },
  after() {
    (K._suJust || []).forEach((id) => { const el = $('.su-st[data-id="' + id + '"]'); if (el) el.classList.add('su-just'); });
    if (K._suJust && K._suJust.length) { const o = $('.su-st.open'); if (o) setTimeout(() => o.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 120); }
    clearTimeout(K._suJustT); K._suJustT = setTimeout(() => { K._suJust = null; }, 1800); // kept through a sync redraw
    if (typeof maybeTour === 'function') maybeTour();
  },
};
A.suOpen = (el) => {
  const id = el.dataset.id; K.ui.suOpen = K.ui.suOpen === id ? '' : id; render(true);
  const o = $('.su-st[data-id="' + id + '"]'); if (o && K.ui.suOpen) o.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
A.suTo = (el) => { const t = $('#su-' + el.dataset.v); if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' }); };
/** do the step: a window opens over the guide, or its page opens with the way back on top */
A.suGo = (el) => {
  const x = setupState().all.find((s) => s.id === el.dataset.id); if (!x) return;
  K.ui.suOpen = x.id; const g = x.go;
  if (g.a) return A[g.a] ? A[g.a](el) : undefined;
  if (g.tab) K.ui.finTab = g.tab;
  K.setupFrom = x.id; go(g.r);
  if (g.sec) setTimeout(() => A.setGo({ dataset: { v: g.sec } }), 160);
};
A.suSkip = async (el) => {
  const id = el.dataset.id; const sk = suSkips(); const on = sk.includes(id);
  const next = on ? sk.filter((k) => k !== id) : sk.concat([id]);
  if (await saveSettings({ setupSkip: next })) { if (!on) { const st = setupState(); K.ui.suOpen = st.next ? st.next.id : ''; } render(true); }
};
A.suBack = () => { K.setupFrom = null; go('setup'); };
A.suTrailX = () => { K.setupFrom = null; const t = $('.su-trail'); if (t) t.remove(); };

/** on a page opened from the guide: the way back, and whether this step is done yet */
function setupTrail() {
  if (!K.setupFrom || K.route === 'setup' || !navOk('setup')) return '';
  const x = setupState().all.find((s) => s.id === K.setupFrom); if (!x) return '';
  return '<div class="su-trail' + (x.done ? ' ok' : '') + '" role="status"><button type="button" class="su-tb" data-a="suBack">' + ic('back', 'sm') + 'Setup guide</button>' +
    '<span class="grow ellipsis">' + (x.done ? ic('check', 'sm') + esc(x.t) + ' · done' : esc(x.t)) + '</span>' +
    (x.done ? '<button type="button" class="btn sm pri" data-a="suBack">Next step' + ic('chev', 'sm') + '</button>' : '') +
    '<button type="button" class="icon-btn" data-a="suTrailX" aria-label="Close">' + ic('x', 'sm') + '</button></div>';
}
/** side menu: the guide, with its progress, until it is done */
function setupNav() {
  if (!K.member || !navOk('setup') || planGate()) return '';
  const st = setupState(); if (st.complete && K.route !== 'setup') return '';
  return '<a class="nav su-nav' + (K.route === 'setup' ? ' on' : '') + '" href="#setup">' + ic('check') + 'Setup guide<span class="su-nc">' + st.done + '/' + st.total + '</span><span class="su-nb"><i style="width:' + Math.round(100 * st.done / (st.total || 1)) + '%"></i></span></a>';
}
/** Home, nothing recorded yet: the guide in short */
function setupCard() {
  const st = setupState(); if (!navOk('setup')) return '';
  const nx = st.next;
  return '<section class="card su-card"><div class="su-ch"><div class="su-pr sm">' + suRing(st.done, st.total) + '</div><div class="grow"><h2>Set up your business</h2><p class="hint">' + st.done + ' of ' + st.total + ' steps done' + (st.left ? ' · about ' + st.mins + ' minutes left' : '') + '</p></div></div>' +
    '<ol class="su-mini">' + st.parts.map((p) => { const d = p.steps.filter((x) => x.done || x.skipped).length; const on = nx && p.steps.includes(nx);
      return '<li class="' + (d === p.steps.length ? 'done' : on ? 'on' : '') + '"><i>' + (d === p.steps.length ? ic('check', 'sm') : '') + '</i><span>' + esc(p.t) + '</span><small>' + d + '/' + p.steps.length + '</small></li>'; }).join('') + '</ol>' +
    (nx ? '<div class="su-next"><div class="grow"><small>Next step</small><b>' + esc(nx.t) + '</b><span class="hint">' + esc(nx.why) + '</span></div><button type="button" class="btn pri" data-a="suGo" data-id="' + nx.id + '">' + esc(nx.btn) + '</button></div>' : '') +
    '<a class="su-all" href="#setup">See every step and what it is for' + ic('chev', 'sm') + '</a></section>';
}
/** Home, once the business is running: a slim reminder while required steps are left */
function setupBanner() {
  if (!navOk('setup') || planGate()) return '';
  const st = setupState(); if (st.complete || !st.next) return '';
  try { if (localStorage.getItem(SU_HIDE) === String(st.done)) return ''; } catch (e) { /* */ }
  return '<div class="su-ban card"><div class="su-pr xs">' + suRing(st.done, st.total) + '</div><div class="grow"><b>Finish setting up</b><span class="hint">' + st.done + ' of ' + st.total + ' steps done · Next: ' + esc(st.next.t) + '</span></div>' +
    '<button type="button" class="btn sm pri" data-a="suGo" data-id="' + st.next.id + '">Continue</button><a class="btn sm ghost desk-only" href="#setup">All steps</a><button type="button" class="icon-btn" data-a="suBanX" aria-label="Hide until the next step is done">' + ic('x', 'sm') + '</button></div>';
}
A.suBanX = () => { try { localStorage.setItem(SU_HIDE, String(setupState().done)); } catch (e) { /* */ } const b = $('.su-ban'); if (b) b.remove(); };
