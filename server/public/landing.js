/* Aahsso — the public landing page (signed out). The sign-in / sign-up dialogs are in boot.js.
   Layout: nav · hero · feature tabs · trades · dark "in your pocket" band · bento · how it works · tools · pricing · FAQ · final call · footer.
   Pictures are real screens of the app (public/lx-*.webp), taken from the demo business. */
const LX_IMG = window.LANG === 'fr' ? 'lx-fr-' : 'lx-'; // French pages show the app in French
/* a few extra line icons the app's own set does not have (same 24px grid and stroke) */
const LXI = {
  store: '<path d="M4 10v10h16V10"/><path d="M3 10l2-6h14l2 6"/><path d="M3 10a3 3 0 006 0 3 3 0 006 0 3 3 0 006 0"/><path d="M10 20v-5h4v5"/>',
  glass: '<path d="M7 3h10l-1 8a4 4 0 01-8 0z"/><path d="M12 15v6M8 21h8"/>',
  pill: '<rect x="3" y="9" width="18" height="6" rx="3" transform="rotate(-35 12 12)"/><path d="M9.5 8.5l5 7"/>',
  tool: '<path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  shirt: '<path d="M8 3l4 2 4-2 5 4-3 3-2-1v12H8V9l-2 1-3-3z"/>',
  box: '<path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  wifi: '<path d="M2 9a15 15 0 0120 0"/><path d="M5 12.5a10 10 0 0114 0"/><path d="M8.5 16a5 5 0 017 0"/><circle cx="12" cy="19.5" r="1"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};
const lxi = (n, cls) => (LXI[n] ? '<svg class="i ' + (cls || '') + '" viewBox="0 0 24 24">' + LXI[n] + '</svg>' : ic(n, cls));
const lxImg = (f, alt, cls, eager) => '<img class="' + (cls || '') + '" src="' + LX_IMG + f + '" alt="' + esc(alt || '') + '"' + (eager ? ' fetchpriority="high"' : ' loading="lazy"') + ' decoding="async">';
const lxPhone = (f, alt, cls, eager) => '<figure class="lx-phone ' + (cls || '') + '">' + lxImg(f, alt, '', eager) + '</figure>';
const lxSec = (eyebrow, title, text, dark) => '<div class="lx-head' + (dark ? ' dk' : '') + '"><div><span class="lx-eye">' + eyebrow + '</span><h2>' + title + '</h2></div>' + (text ? '<p>' + text + '</p>' : '') + '</div>';
const LX_TITLE = 'Aahsso — Buy, stock & sell, from your phone';

function renderLanding() {
  document.title = LX_TITLE;
  document.body.className = 'lp-body lx';
  const yr = new Date().getFullYear();

  /* ---- feature tabs: what the app does, one job at a time ---- */
  const tabs = [
    { k: 'sell', ic: 'sell', t: 'Sell', h: 'Sell in seconds, at the till or on the go', p: 'Tap the items, take cash or Mobile Money, and the receipt goes out by WhatsApp, PDF or your receipt printer.', b: ['Prices by customer type, discounts and credit', 'Cash, MTN MoMo and Orange Money in one close', 'Works when the network drops'], img: 'ph-pos.webp', bub: ['check', 'Receipt sent on WhatsApp', 'S-2408 · 91,350 FCFA'] },
    { k: 'stock', ic: 'stock', t: 'Stock', h: 'Know what is on every shelf, in every branch', p: 'Every sale takes stock out by itself. Counts, losses and transfers between branches leave a clear trail.', b: ['Low-stock and expiry alerts', 'Stock counts with differences explained', 'Barcode labels and scanning'], img: 'ph-stock.webp', bub: ['alert', 'Running low', 'Nutella 1kg · 3 left'] },
    { k: 'buy', ic: 'buy', t: 'Buy', h: 'Buy locally or import, and know the real cost', p: 'Record purchases from suppliers or a whole container. Freight, customs and fees are spread over each item.', b: ['Landed cost per item, in FCFA', 'Bills to pay and part payments', 'Receive into any branch'], img: 'ph-home.webp', bub: ['ship', 'Container received', 'Landed cost worked out'] },
    { k: 'grow', ic: 'chart', t: 'Grow', h: 'See your profit every day, not every year', p: 'Sales by hour, best sellers, expenses and the money left — ready when you close the shop.', b: ['Profit after every cost', 'Daily close you can share on WhatsApp', 'Customers who owe you, with reminders'], img: 'ph-reports.webp', bub: ['chart', 'Gross profit today', '151,539 FCFA · 50%'] },
  ];
  const tabBtns = tabs.map((x, i) => '<button type="button" role="tab" class="lx-tab' + (i ? '' : ' on') + '" data-lxtab="' + i + '" aria-selected="' + (i ? 'false' : 'true') + '">' + lxi(x.ic) + x.t + '</button>').join('');
  const tabPanes = tabs.map((x, i) => '<div class="lx-pane' + (i ? '' : ' on') + '" role="tabpanel" data-pane="' + i + '"><div class="lx-pane-tx"><span class="lx-eye">' + x.t + '</span><h3>' + x.h + '</h3><p>' + x.p + '</p><ul class="lx-ticks">' + x.b.map((b) => '<li>' + ic('check', 'sm') + b + '</li>').join('') + '</ul><button type="button" class="lp-btn pri" data-auth="signup">Try it free' + lxi('arrow', 'sm') + '</button></div>' +
    '<div class="lx-pane-art lx-art-' + x.k + '">' + lxPhone(x.img, '', 'mid') + '<div class="lx-bub">' + '<span class="lx-bub-ic">' + ic(x.bub[0], 'sm') + '</span><span><b>' + x.bub[1] + '</b><small>' + x.bub[2] + '</small></span></div></div></div>').join('');

  /* ---- trades ---- */
  const trades = [
    ['store', 'Shops & supermarkets', 'Till, shelves and suppliers', 'Sold today · 7 receipts', 't1'],
    ['glass', 'Bars & lounges', 'Crates, bottles and table bills', 'Table 4 · 6 Castel · 4,800', 't2'],
    ['chef', 'Restaurants', 'QR menu, kitchen screen, recipes', 'Kitchen · 3 orders cooking', 't3'],
    ['ship', 'Importers', 'Containers and landed cost', 'Container #2 · at sea', 't4'],
    ['box', 'Wholesalers', 'Price by customer type, credit', 'Paul Reseller · owes 444,025', 't5'],
    ['tool', 'Hardware & building', 'Units, packs and big orders', 'Cement 50kg · 120 bags', 't6'],
    ['shirt', 'Boutiques', 'Sizes, colours and promotions', 'Promo · −10% this weekend', 't7'],
    ['pill', 'Pharmacies & cosmetics', 'Batches and expiry dates', '2 batches expiring soon', 't8'],
  ];
  const tradeCards = trades.map(([i, t, d, chip, c]) => '<article class="lx-trade ' + c + '"><span class="lx-trade-wm" aria-hidden="true">' + lxi(i) + '</span><span class="lx-trade-ic">' + lxi(i) + '</span><div class="lx-trade-chip">' + chip + '</div><div class="lx-trade-tx"><h3>' + t + '</h3><p>' + d + '</p></div></article>').join('');

  /* ---- how it works ---- */
  const steps = [
    ['Create your business', 'Your name, your business, your phone number. One minute, no card.', 'ph-home.webp'],
    ['Add your items', 'Type them, import your Excel sheet, or pick drinks from our ready catalogue.', 'ph-stock.webp'],
    ['Bring your team', 'Each person gets their own login and only sees what their role allows.', 'ph-staff.webp'],
    ['Sell and get paid', 'Cash, MTN MoMo or Orange Money. Receipts by WhatsApp or printer.', 'ph-pos.webp'],
    ['Watch your profit', 'Close the day in one tap and see what you really made.', 'ph-reports.webp'],
  ];
  const stepList = steps.map(([t], i) => '<li><button type="button" class="lx-step' + (i ? '' : ' on') + '" data-lxstep="' + i + '"><span class="lx-num">' + (i + 1) + '</span><span class="lx-step-t">' + t + '</span></button></li>').join('');
  const stepCards = steps.map(([t, d, img], i) => '<div class="lx-scard' + (i ? '' : ' on') + '" data-scard="' + i + '"><div class="lx-scard-tx"><span class="lx-eye">Step ' + (i + 1) + ' of ' + steps.length + '</span><h3>' + t + '</h3><p>' + d + '</p>' +
    (i < steps.length - 1 ? '<button type="button" class="lp-btn dark" data-lxstep="' + (i + 1) + '">Next step' + lxi('arrow', 'sm') + '</button>' : '<button type="button" class="lp-btn pri" data-auth="signup">Start now' + lxi('arrow', 'sm') + '</button>') + '</div><div class="lx-scard-art">' + lxPhone(img, '', 'sm') + '</div></div>').join('');

  /* ---- the tools ---- */
  const tools = [
    ['sell', 'Point of sale', 'A fast till on any phone, tablet or computer. Scan barcodes, hold carts, print or send receipts.', ['Barcode scanning', 'Receipt printer & WhatsApp', 'Discounts and credit'], 'dk-pos.webp'],
    ['stock', 'Stock & branches', 'One stock for all your branches and warehouses, with transfers, counts and losses.', ['Low-stock alerts', 'Expiry dates by batch', 'Stock counts'], 'ph-stock.webp'],
    ['ship', 'Purchases & imports', 'From the supplier to the shelf: purchases, containers, freight and customs.', ['Landed cost per item', 'Bills and part payments', 'Receive into any branch'], 'ph-home.webp'],
    ['users', 'Customers & credit', 'Know who owes you and how much. Send polite reminders on WhatsApp.', ['Credit limits', 'Prices by customer type', 'Debt reminders'], 'ph-customers.webp'],
    ['chef', 'Bar & restaurant', 'Tables, QR menu, kitchen and bar screens. Crates and bottles counted right.', ['QR menu at the table', 'Kitchen & bar screens', 'Recipes use ingredients'], 'ph-pos.webp'],
    ['wallet', 'Money & expenses', 'Cash handover, Mobile Money, expenses and bills — the day closes itself.', ['Cash & MoMo reconcile', 'Expenses by category', 'Bills to pay'], 'ph-sales.webp'],
    ['clock', 'Staff & payroll', 'Clock-in, shifts and rota, leave and payroll for your whole team.', ['Clock-in from the phone', 'Weekly rota', 'Payroll'], 'ph-staff.webp'],
    ['chart', 'Reports & profit', 'Sales by hour, best sellers, profit and loss — on the phone or in Excel.', ['Daily close', 'Profit & loss', 'Excel export'], 'dk-reports.webp'],
    ['shield', 'Roles & safety', 'Owners see everything. Sellers see only what they need. Every change is logged.', ['Roles & permissions', 'Activity log', 'Offline with safe sync'], 'dk-home.webp'],
  ];
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const toolList = tools.map(([i, t], k) => '<li><button type="button" class="lx-tool' + (k ? '' : ' on') + '" data-lxtool="' + k + '">' + lxi(i) + '<span>' + t + '</span></button></li>').join('');
  const toolCards = tools.map(([i, t, d, b, img], k) => '<div class="lx-tcard' + (k ? '' : ' on') + '" data-tcard="' + k + '"><div class="lx-tcard-art' + (img.startsWith('dk') ? ' wide' : '') + '">' + (img.startsWith('dk') ? '<div class="lx-browser">' + lxImg(img, '') + '</div>' : lxPhone(img, '', 'sm')) + '</div>' +
    '<div class="lx-tcard-tx"><span class="lx-count">' + pad(k + 1) + ' / ' + pad(tools.length) + '</span><h3>' + t + '</h3><p>' + d + '</p><ul class="lx-ticks">' + b.map((x) => '<li>' + ic('check', 'sm') + x + '</li>').join('') + '</ul></div></div>').join('');

  /* ---- FAQ ---- */
  const faq = [
    ['Does it work without internet?', 'Yes. You can keep selling when the network drops. Everything is saved on the phone and sent to the server as soon as you are back online.'],
    ['Do I need a computer?', 'No. Aahsso works on any smartphone, and also on a tablet or computer if you have one. Install it from the browser like an app.'],
    ['Which payments can I record?', 'Cash, MTN MoMo, Orange Money, bank transfer and credit. At the end of the day you see what came in by each method.'],
    ['Can my staff sell without seeing my profit?', 'Yes. Each person has their own login and a role — seller, manager, cashier and more. You choose what each role can see and do.'],
    ['Can I bring my items from Excel?', 'Yes. Import your items and customers from an Excel sheet. Bars can also pick drinks from our ready catalogue with photos.'],
    ['I have more than one shop. Is that OK?', 'Yes. Add your branches and warehouses, move stock between them and see each one alone or all together.'],
    ['What happens after the free trial?', 'You choose a plan and pay by Mobile Money. Nothing is charged during the trial and you never lose your data.'],
  ];
  const faqHtml = faq.map(([q, a], i) => '<details class="lx-q"' + (i ? '' : ' open') + '><summary>' + q + '<span class="lx-q-ic">' + ic('plus') + '</span></summary><p>' + a + '</p></details>').join('');

  document.body.innerHTML =
    /* nav */
    '<header class="lx-nav" id="lpNav"><div class="lx-wrap lx-navin">' + lpLogo() +
      '<nav class="lx-links" id="lxLinks" aria-label="Page"><a href="#features" data-lp="features">Features</a><a href="#trades" data-lp="trades">Who it\'s for</a><a href="#how" data-lp="how">How it works</a><a href="#pricing" data-lp="pricing">Pricing</a><a href="#faq" data-lp="faq">FAQ</a>' +
        '<span class="lx-links-lang">' + langSwitch('lg') + '</span><span class="lx-links-cta"><button type="button" class="lp-btn line" data-auth="login">Sign in</button><button type="button" class="lp-btn amber" data-auth="signup">Start free</button></span></nav>' +
      '<div class="lx-navcta">' + langSwitch() + '<button type="button" class="lp-btn line" data-auth="login">Sign in</button><button type="button" class="lp-btn amber" data-auth="signup">Start free</button></div>' +
      langSwitch('lx-mlang') + '<button type="button" class="lx-burger" id="lxBurger" aria-label="Menu" aria-expanded="false" aria-controls="lxLinks">' + lxi('menu') + '</button></div></header>' +
    '<main>' +
    /* hero */
    '<section class="lx-hero"><div class="lx-wrap lx-heroin">' +
      '<div class="lx-hero-tx lx-rv"><span class="lx-badge"><span class="lx-dot"></span>For shops, bars, restaurants & importers</span>' +
        '<h1>Run your whole business <span>from your phone.</span></h1>' +
        '<p class="lx-lead">Sales, stock, purchases, team and money in one simple app. Take cash and Mobile Money, send receipts on WhatsApp and see your profit every day.</p>' +
        '<div class="lx-ctas"><button type="button" class="lp-btn amber lg" data-auth="signup">Start free for 5 days' + lxi('arrow', 'sm') + '</button><button type="button" class="lp-btn line lg" data-lp="how">See how it works</button></div>' +
        '<ul class="lx-trust"><li>' + ic('check', 'sm') + 'No card needed</li><li>' + lxi('wifi', 'sm') + 'Works offline</li><li>' + ic('wallet', 'sm') + 'Cash & Mobile Money</li></ul></div>' +
      '<div class="lx-hero-art lx-rv" aria-hidden="true"><div class="lx-blob"></div>' +
        '<div class="lx-browser hero"><span class="lx-bar"><i></i><i></i><i></i></span>' + lxImg('dk-reports.webp', '', '', true) + '</div>' +
        lxPhone('ph-home.webp', '', 'hero', true) +
        '<div class="lx-float f1"><span class="lx-bub-ic g">' + ic('wallet', 'sm') + '</span><span><small>MTN MoMo · just now</small><b>+ 60,900 FCFA</b></span></div>' +
        '<div class="lx-float f2"><span class="lx-bub-ic a">' + ic('chart', 'sm') + '</span><span><small>Profit today</small><b>151,539 FCFA</b></span></div></div>' +
    '</div></section>' +
    /* feature tabs */
    '<section class="lx-sec" id="features"><div class="lx-wrap">' + lxSec('Features', 'One app for the whole day\'s work', 'From the moment you buy goods to the moment you count the day\'s money — everything is connected, so nothing is typed twice.') +
      '<div class="lx-tabs" role="tablist" aria-label="Features">' + tabBtns + '</div><div class="lx-panes lx-card">' + tabPanes + '</div></div></section>' +
    /* trades */
    '<section class="lx-sec" id="trades"><div class="lx-wrap">' + lxSec('Who it\'s for', 'Built for the way you trade', 'Aahsso adapts to your kind of business: the screens, words and reports you need, nothing you don\'t.') +
      '<div class="lx-rail-wrap"><div class="lx-rail" id="lxRail">' + tradeCards + '</div>' +
      '<div class="lx-rail-nav"><button type="button" class="lx-round" data-rail="-1" aria-label="Previous">' + ic('back') + '</button><button type="button" class="lx-round" data-rail="1" aria-label="Next">' + ic('chev') + '</button></div></div></div></section>' +
    /* dark band */
    '<section class="lx-dark"><div class="lx-wrap">' + lxSec('Everywhere you are', 'Your shop, in your pocket', 'Check today\'s sales from home, approve a stock transfer from the market, or close the day from the bus. Every branch, live.', true) +
      '<div class="lx-stage lx-rv"><div class="lx-browser big"><span class="lx-bar"><i></i><i></i><i></i><em>app.aahsso.com</em></span>' + lxImg('dk-home.webp', 'The Aahsso home screen on a computer') + '</div>' + lxPhone('ph-sales.webp', '', 'stage') + '</div>' +
      '<div class="lx-stats"><div><b>' + lxi('wifi') + 'Offline</b><span>Keeps selling when the network drops</span></div><div><b>' + lxi('bolt') + 'Live</b><span>Every phone and branch in sync</span></div><div><b>' + lxi('shield') + 'Safe</b><span>Roles, activity log and backups</span></div><div><b>' + ic('phone') + 'Any device</b><span>Phone, tablet or computer</span></div></div>' +
    '</div></section>' +
    /* bento */
    '<section class="lx-sec"><div class="lx-wrap">' + lxSec('Made to sell more', 'The small things that make a big difference', 'Professional receipts, clean money and a team that shows up — the details your customers and your accountant notice.') +
      '<div class="lx-bento">' +
        '<article class="lx-b lx-b1"><div class="lx-b-tx"><span class="lx-eye">Sell</span><h3>Every sale, recorded right</h3><p>See what sold, who paid and who still owes — receipt by receipt.</p><button type="button" class="lp-btn dark" data-auth="signup">Start selling' + lxi('arrow', 'sm') + '</button></div>' + lxPhone('ph-sales.webp', '', 'bento') + '</article>' +
        '<article class="lx-b lx-b2"><div class="lx-mini-rcp"><b>Bonamoussadi Market</b><small>Receipt S-2408 · 6 Dec</small><div><span>Blue Diamond Almonds ×3</span><span>91,350</span></div><div><span>Paid · MTN MoMo</span><span>91,350</span></div><em>Thank you!</em></div><h3>Receipts that look professional</h3><p>Your name and logo, on WhatsApp, PDF or a thermal printer.</p></article>' +
        '<article class="lx-b lx-b3"><div class="lx-mini-list"><div><span class="lx-m-dot c1"></span>Cash<b>190,600</b></div><div><span class="lx-m-dot c2"></span>MTN MoMo<b>60,900</b></div><div><span class="lx-m-dot c3"></span>Orange Money<b>51,350</b></div></div><h3>Cash and Mobile Money, reconciled</h3><p>The day closes itself. You only count the drawer.</p></article>' +
        '<article class="lx-b lx-b4"><div class="lx-mini-rota"><span class="r1">Morning 06–14</span><span class="r2">Day 08–17</span><span class="r3">Evening 14–22</span></div><h3>A team that shows up</h3><p>Clock-in from the phone, weekly rota and payroll.</p></article>' +
        '<article class="lx-b lx-b5"><h3>Ready in one minute.</h3><p>Free for 5 days. No card.</p><button type="button" class="lp-btn amber" data-auth="signup">Create your business' + lxi('arrow', 'sm') + '</button></article>' +
      '</div></div></section>' +
    /* how it works */
    '<section class="lx-sec lx-how" id="how"><div class="lx-wrap">' + lxSec('How it works', 'From sign-up to your first sale in minutes', 'No installation, no training course. If you can use WhatsApp, you can use Aahsso.') +
      '<div class="lx-steps"><ol class="lx-step-list">' + stepList + '</ol><div class="lx-scards lx-card">' + stepCards + '</div></div></div></section>' +
    /* tools */
    '<section class="lx-dark lx-tools-sec"><div class="lx-wrap">' + lxSec('All the tools', 'Everything a growing business needs', 'Start with selling. Turn on the rest when you are ready — it is all in the same app.', true) +
      '<div class="lx-tools"><ul class="lx-tool-list">' + toolList + '</ul><div class="lx-tcards">' + toolCards + '</div></div></div></section>' +
    /* pricing */
    '<section class="lx-sec" id="pricing"><div class="lx-wrap">' + lxSec('Pricing', 'Simple plans that grow with you', 'Try everything free for 5 days. Then pay monthly or yearly by Mobile Money. Cancel any time.') +
      '<div id="lxPricing" class="lx-pricing"></div></div></section>' +
    /* FAQ */
    '<section class="lx-sec" id="faq"><div class="lx-wrap lx-faq"><div class="lx-faq-l"><span class="lx-eye">FAQ</span><h2>Questions, answered</h2><p>Still not sure? Talk to a real person — we answer quickly.</p><div id="lxHelp"></div></div><div class="lx-faq-r">' + faqHtml + '</div></div></section>' +
    /* final call */
    '<section class="lx-sec lx-final-sec"><div class="lx-wrap"><div class="lx-final"><div class="lx-final-tx"><h2>Your business deserves better than a notebook.</h2><p>Join the shops, bars and importers who know their stock and profit every single day.</p><div class="lx-ctas"><button type="button" class="lp-btn dark lg" data-auth="signup">Start free for 5 days' + lxi('arrow', 'sm') + '</button><button type="button" class="lp-btn line lg" data-auth="login">I have an account</button></div></div>' +
      '<div class="lx-final-art" aria-hidden="true">' + lxPhone('ph-reports.webp', '', 'final') + '</div></div></div></section>' +
    '</main>' +
    /* footer */
    '<footer class="lx-foot"><div class="lx-wrap"><div class="lx-foot-top"><div class="lx-foot-brand">' + lpLogo('sm') + '<p>Buy, stock and sell — from your phone. Made for businesses in Cameroon and across Africa.</p></div>' +
      '<div><h4>Product</h4><a href="#features" data-lp="features">Features</a><a href="#how" data-lp="how">How it works</a><a href="#pricing" data-lp="pricing">Pricing</a><a href="#faq" data-lp="faq">FAQ</a></div>' +
      '<div><h4>For</h4><a href="#trades" data-lp="trades">Shops & supermarkets</a><a href="#trades" data-lp="trades">Bars & restaurants</a><a href="#trades" data-lp="trades">Importers & wholesalers</a></div>' +
      '<div><h4>Legal</h4><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a><a href="mailto:support@aahsso.com">support@aahsso.com</a></div>' +
      '<div id="lxFootHelp"><h4>Account</h4><a href="#signup" data-auth="signup">Create your business</a><a href="#login" data-auth="login">Sign in</a></div></div>' +
      '<div class="lx-foot-bot"><span>© ' + yr + ' Aahsso. All rights reserved.</span><span>Works on Android, iPhone and computer</span></div></div></footer>';

  lxWire();
  lxPricing();
}

/** clicks, tabs, carousels and the gentle reveal on scroll */
function lxWire() {
  const go = (id) => { const t = document.getElementById(id); if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 76, behavior: 'smooth' }); };
  const pick = (attr, card, i) => {
    $$('[' + attr + ']').forEach((b) => { const on = +b.getAttribute(attr) === i && !b.closest('[data-' + card + ']'); b.classList.toggle('on', on); if (b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    $$('[data-' + card + ']').forEach((c) => c.classList.toggle('on', +c.dataset[card] === i));
  };
  const burger = $('#lxBurger'); const nav = $('#lpNav');
  const menu = (open) => { nav.classList.toggle('open', open); burger.setAttribute('aria-expanded', open ? 'true' : 'false'); };
  document.body.addEventListener('click', (e) => {
    const a = e.target.closest('[data-auth]'); if (a) { e.preventDefault(); menu(false); openAuth(a.dataset.auth === 'signup'); return; }
    const s = e.target.closest('[data-lp]'); if (s) { e.preventDefault(); menu(false); go(s.dataset.lp); return; }
    if (e.target.closest('#lxBurger')) { menu(!nav.classList.contains('open')); return; }
    const t = e.target.closest('[data-lxtab]'); if (t) return pick('data-lxtab', 'pane', +t.dataset.lxtab);
    const st = e.target.closest('[data-lxstep]'); if (st) { pick('data-lxstep', 'scard', +st.dataset.lxstep); const on = $('.lx-step.on'); if (on && on.scrollIntoView && matchMedia('(max-width:960px)').matches) on.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); return; }
    const tl = e.target.closest('[data-lxtool]'); if (tl) { pick('data-lxtool', 'tcard', +tl.dataset.lxtool); if (matchMedia('(max-width:960px)').matches) tl.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); return; }
    const r = e.target.closest('[data-rail]'); if (r) { const rail = $('#lxRail'); rail.scrollBy({ left: +r.dataset.rail * Math.max(280, rail.clientWidth * 0.8), behavior: 'smooth' }); return; }
    const pe = e.target.closest('[data-pled]'); if (pe) { LXP.ed = pe.dataset.pled; lxPricingDraw(); return; }
    const pc = e.target.closest('[data-plcy]'); if (pc) { LXP.cy = pc.dataset.plcy; lxPricingDraw(); return; }
  });
  const onScroll = () => nav.classList.toggle('up', window.scrollY > 8); window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  // reveal sections as they come into view (skipped when the phone asks for less motion)
  const els = $$('.lx-head, .lx-card, .lx-rail-wrap, .lx-bento > *, .lx-stage, .lx-stats, .lx-tools, .lx-pricing, .lx-faq, .lx-final');
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  els.forEach((el) => el.classList.add('lx-rv'));
  const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -8% 0px' });
  els.forEach((el) => io.observe(el));
  requestAnimationFrame(() => $$('.lx-hero .lx-rv').forEach((el) => el.classList.add('in')));
}

/* ---- pricing: the public plans, from the server ---- */
const LXP = { data: null, ed: 'store', cy: 'monthly' };
const LX_EDS = [['store', 'Shops & stores'], ['resto', 'Bars & restaurants'], ['import', 'Importers']];
async function lxPricing() {
  try { const r = await fetch('/api/public/plans'); if (r.ok) LXP.data = await r.json(); } catch (e) { }
  const sup = (LXP.data && LXP.data.support) || {};
  const wa = sup.whatsapp ? 'https://wa.me/' + sup.whatsapp + '?text=' + encodeURIComponent('Hello Aahsso, I have a question about the app.') : '';
  const help = (wa ? '<a class="lp-btn amber" href="' + wa + '" target="_blank" rel="noopener">' + ic('wa', 'sm') + 'Chat on WhatsApp</a>' : '') + (sup.email ? '<a class="lp-btn line" href="mailto:' + esc(sup.email) + '">' + ic('mail', 'sm') + 'Email us</a>' : '');
  const h = $('#lxHelp'); if (h) h.innerHTML = help ? '<div class="lx-ctas">' + help + '</div>' : '<div class="lx-ctas"><button type="button" class="lp-btn amber" data-auth="signup">Try it free' + lxi('arrow', 'sm') + '</button></div>';
  const fh = $('#lxFootHelp'); if (fh && (wa || sup.email)) fh.insertAdjacentHTML('beforeend', (wa ? '<a href="' + wa + '" target="_blank" rel="noopener">WhatsApp</a>' : '') + (sup.email ? '<a href="mailto:' + esc(sup.email) + '">' + esc(sup.email) + '</a>' : ''));
  const plans = (LXP.data && LXP.data.plans) || [];
  if (plans.length && !plans.some((p) => p.edition === LXP.ed)) LXP.ed = plans[0].edition;
  lxPricingDraw();
}
function lxPricingDraw() {
  const box = $('#lxPricing'); if (!box) return;
  const d = LXP.data || {}; const days = d.trialDays || 5; const all = d.plans || [];
  const eds = LX_EDS.filter(([k]) => all.some((p) => p.edition === k));
  const plans = all.filter((p) => p.edition === LXP.ed);
  const hasYear = plans.some((p) => +p.price_yearly > 0);
  const money = (n, cur) => Math.round(+n).toLocaleString('en-US').replace(/,/g, ' ') + ' ' + (cur === 'XAF' || !cur ? 'FCFA' : esc(cur));
  const feats = (p) => (Array.isArray(p.features) ? p.features : []).filter((x) => typeof x === 'string').slice(0, 6);
  const trial = '<article class="lx-plan trial"><span class="lx-plan-tag">Start here</span><h3>Free trial</h3><p class="lx-plan-d">Every feature, your real data. Decide later.</p><div class="lx-price"><b>0 FCFA</b><span>for ' + days + ' days</span></div><button type="button" class="lp-btn amber" data-auth="signup">Start free</button><ul class="lx-ticks">' +
    ['All the tools included', 'Your whole team', 'No card needed', 'Keep your data when you pay'].map((x) => '<li>' + ic('check', 'sm') + x + '</li>').join('') + '</ul></article>';
  const card = (p, i) => {
    const y = LXP.cy === 'yearly' && +p.price_yearly > 0; const price = y ? p.price_yearly : p.price_monthly; const top = plans.length > 1 && i === 1; // the middle plan is the one most people pick
    return '<article class="lx-plan' + (top ? ' hot' : '') + '">' + (top ? '<span class="lx-plan-tag">Most popular</span>' : '') + '<h3>' + esc(p.name) + '</h3><p class="lx-plan-d">' + esc(p.description || '') + '</p>' +
      '<div class="lx-price">' + (+price > 0 ? '<b>' + money(price, p.currency) + '</b><span>per ' + (y ? 'year' : 'month') + '</span>' : '<b>Talk to us</b><span>price on request</span>') + '</div>' +
      '<button type="button" class="lp-btn ' + (top ? 'amber' : 'dark') + '" data-auth="signup">Start free trial</button>' +
      (feats(p).length ? '<ul class="lx-ticks">' + feats(p).map((x) => '<li>' + ic('check', 'sm') + esc(x) + '</li>').join('') + '</ul>' : '') + '</article>';
  };
  const bar = (eds.length > 1 || hasYear) ? '<div class="lx-pbar">' + (eds.length > 1 ? '<div class="lx-seg">' + eds.map(([k, t]) => '<button type="button" class="' + (k === LXP.ed ? 'on' : '') + '" data-pled="' + k + '">' + t + '</button>').join('') + '</div>' : '<span></span>') +
    (hasYear ? '<div class="lx-seg sm">' + [['monthly', 'Monthly'], ['yearly', 'Yearly']].map(([k, t]) => '<button type="button" class="' + (k === LXP.cy ? 'on' : '') + '" data-plcy="' + k + '">' + t + '</button>').join('') + '</div>' : '') + '</div>' : '';
  const none = '<article class="lx-plan"><h3>Plans for every size</h3><p class="lx-plan-d">From one small shop to many branches and a big team. Choose your plan inside the app when your trial ends — pay by Mobile Money.</p><div class="lx-price"><b>Monthly or yearly</b><span>cancel any time</span></div><button type="button" class="lp-btn dark" data-auth="signup">Create your business</button><ul class="lx-ticks">' +
    ['Starter and Business plans', 'Shops, bars, restaurants, importers', 'MTN MoMo & Orange Money'].map((x) => '<li>' + ic('check', 'sm') + x + '</li>').join('') + '</ul></article>';
  box.innerHTML = bar + '<div class="lx-plans n' + Math.min(4, 1 + (plans.length || 1)) + '">' + trial + (plans.length ? plans.slice(0, 3).map(card).join('') : none) + '</div>';
}
