/* Aahsso — public online shop (storefront). Customers browse what is in stock (search, categories, filters, sort),
 * open an item, fill a basket and send their order with their own delivery details. No login. Talks to /api/shop/<key>.
 * The link keeps what is on screen (?q=&c=&sort=…, ?p=<item>) so a search, a category or one item can be shared. */
(function () {
  'use strict';
  const KEY = (location.pathname.match(/\/s\/([A-Za-z0-9-]+)/) || [])[1] || new URLSearchParams(location.search).get('s') || '';
  const API = '/api/shop/' + encodeURIComponent(KEY);
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };
  try { Object.keys(localStorage).filter((k) => k.startsWith('kargo-shop-')).forEach((k) => { const n = 'aahsso-' + k.slice(6); if (localStorage.getItem(n) === null) localStorage.setItem(n, localStorage.getItem(k)); localStorage.removeItem(k); }); } catch (e) { } // renamed from Kargo
  const CART_KEY = 'aahsso-shop-cart-' + KEY, ME_KEY = 'aahsso-shop-me';
  const PAGE = 24; // items shown at a time ("Show more" for the rest)
  const SORTS = [['featured', 'Featured'], ['new', 'Newest'], ['low', 'Price: low to high'], ['high', 'Price: high to low'], ['az', 'Name: A to Z']];
  const S = { biz: null, items: [], delivery: { modes: [], agencies: [] }, cart: store.get(CART_KEY, {}), mode: '', shown: PAGE,
    f: { q: '', cat: '', sub: '', min: '', max: '', cond: [], brand: [], sale: false }, sort: 'featured' };
  const fmt = (v) => Math.round(Number(v) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, window.LANG === 'fr' ? '\u202f' : ',');
  const money = (v) => fmt(v) + ' ' + (S.biz ? S.biz.symbol : 'FCFA');
  const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const img = (ref) => !ref ? '' : /^(data:|https?:)/.test(ref) ? ref : '/api/images/' + encodeURIComponent(ref);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const byId = (id) => S.items.find((i) => i.id === id);
  const saveCart = () => store.set(CART_KEY, S.cart);
  const cartLines = () => Object.entries(S.cart).map(([id, q]) => ({ item: byId(id), qty: q })).filter((l) => l.item && l.qty > 0);
  const cartTotal = () => cartLines().reduce((a, l) => a + l.qty * l.item.price, 0);
  const cartCount = () => cartLines().reduce((a, l) => a + l.qty, 0);
  const maxQty = (it) => it.few || 999;
  const pct = (it) => it.was && it.was > it.price ? Math.round((1 - it.price / it.was) * 100) : 0;
  const fresh = (it) => { if (!it.added) return false; const d = new Date(it.added + 'T00:00:00'); return !isNaN(d) && Date.now() - d.getTime() < 21 * 864e5; }; // arrived in the last 3 weeks
  const digits = (p) => String(p || '').replace(/\D/g, '');
  const app = $('#app');

  const SVG = {
    search: '<path d="M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z"/>',
    bag: '<path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    wa: '<path d="M20.5 3.5A11 11 0 0 0 3.2 17.3L2 22l4.8-1.2A11 11 0 1 0 20.5 3.5z"/><path d="M8.5 7.5c.3-.6.6-.6 1-.6h.6c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.5.7c-.1.2-.2.4 0 .6.4.7 1 1.4 1.6 1.9.6.5 1.2.9 1.9 1.2.2.1.4 0 .5-.1l.7-.8c.2-.2.4-.2.6-.1l1.8.9c.2.1.4.2.4.4 0 .5-.1 1.1-.5 1.5-.5.5-1.3.9-2.1.8-1.8-.2-3.4-1-4.8-2.2-1.3-1.1-2.4-2.5-3-4.1-.3-.8-.3-1.7.4-2.7z"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    pin: '<path d="M12 22s7-7 7-12a7 7 0 1 0-14 0c0 5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  };
  const ico = (k) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + SVG[k] + '</svg>';

  /* ---------- the link: what is on screen ---------- */
  function readUrl() {
    const u = new URLSearchParams(location.search); const list = (k) => (u.get(k) || '').split(',').map((x) => x.trim()).filter(Boolean);
    S.f = { q: u.get('q') || '', cat: u.get('c') || '', sub: u.get('sub') || '', min: u.get('min') || '', max: u.get('max') || '', cond: list('cond'), brand: list('brand'), sale: u.get('sale') === '1' };
    S.sort = SORTS.some(([k]) => k === u.get('sort')) ? u.get('sort') : 'featured';
    return u.get('p') || '';
  }
  function urlFor(product) {
    const u = new URLSearchParams(); const f = S.f;
    if (f.q) u.set('q', f.q); if (f.cat) u.set('c', f.cat); if (f.sub) u.set('sub', f.sub); if (f.min) u.set('min', f.min); if (f.max) u.set('max', f.max);
    if (f.cond.length) u.set('cond', f.cond.join(',')); if (f.brand.length) u.set('brand', f.brand.join(',')); if (f.sale) u.set('sale', '1');
    if (S.sort !== 'featured') u.set('sort', S.sort); if (product) u.set('p', product);
    const qs = u.toString(); return location.pathname + (qs ? '?' + qs : '');
  }
  const keepUrl = () => { try { history.replaceState(history.state, '', urlFor(openId)); } catch (e) { } };

  /* ---------- load ---------- */
  async function load() {
    if (!KEY) { app.innerHTML = fail('Shop link incomplete', 'Ask the shop for its full link.'); return; }
    if (!S.biz) app.innerHTML = skeleton();
    try {
      const r = await fetch(API, { headers: { Accept: 'application/json' } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'This shop is not available right now');
      S.biz = j.business; S.items = j.items || []; S.delivery = j.delivery || S.delivery;
      Object.keys(S.cart).forEach((id) => { const it = byId(id); if (!it) delete S.cart[id]; else S.cart[id] = Math.min(S.cart[id], maxQty(it)); }); saveCart();
      document.title = S.biz.name + ' — online shop';
      const p = readUrl(); shell(); update();
      if (p && byId(p)) openProduct(p, true);
    } catch (e) { app.innerHTML = fail('Shop unavailable', e.message, true); const b = $('#retry'); if (b) b.onclick = load; }
  }
  const fail = (t, m, retry) => '<div class="sf-wrap" style="padding-top:60px"><div class="sf-empty"><div class="big">🛍️</div><h3>' + esc(t) + '</h3><p class="sf-muted">' + esc(m) + '</p>' + (retry ? '<button class="sf-btn" id="retry">Try again</button>' : '') + '</div></div>';
  const skeleton = () => '<div class="sf-top"><div class="sf-wrap"><div class="sf-skel" style="width:44px;height:44px;border-radius:12px"></div><div class="sf-skel" style="width:160px;height:18px"></div></div></div>' +
    '<div class="sf-wrap" style="padding-top:28px"><div class="sf-grid">' + Array.from({ length: 8 }, () => '<div><div class="sf-skel" style="aspect-ratio:1/1"></div><div class="sf-skel" style="height:14px;margin-top:12px;width:80%"></div><div class="sf-skel" style="height:14px;margin-top:8px;width:40%"></div></div>').join('') + '</div></div>';

  /* ---------- the page: header, welcome, categories, filters + results, footer ---------- */
  function shell() {
    const b = S.biz; const wa = digits(b.whatsapp || b.phone);
    const search = '<div class="sf-search">' + ico('search') + '<input type="search" data-q placeholder="Search products, brands…" value="' + esc(S.f.q) + '" aria-label="Search products" autocomplete="off" enterkeyhint="search"><button type="button" class="sf-clr' + (S.f.q ? '' : ' sf-hide') + '" data-qclear aria-label="Clear the search">' + ico('x') + '</button></div>';
    app.innerHTML =
      '<header class="sf-top"><div class="sf-wrap">' +
        '<button type="button" class="sf-brand" data-home aria-label="All products"><div class="sf-logo">' + (b.logo ? '<img alt="" src="' + esc(img(b.logo)) + '">' : esc(initials(b.name))) + '</div><div style="min-width:0"><div class="sf-bn" translate="no">' + esc(b.name) + '</div>' + (b.tagline ? '<div class="sf-bt" translate="no">' + esc(b.tagline) + '</div>' : '') + '</div></button>' +
        search +
        '<div class="sf-acts">' + (window.langSwitch ? langSwitch() : '') + '<button type="button" class="sf-ic sf-cart" data-cart aria-label="Basket">' + ico('bag') + '<span class="sf-badge sf-hide" id="sfBadge"></span></button></div>' +
      '</div><div class="sf-wrap sf-search2">' + search + '</div></header>' +
      '<section class="sf-hero"><div class="sf-wrap"><div><h1 translate="no">' + esc(b.name) + '</h1>' + (b.tagline ? '<p translate="no">' + esc(b.tagline) + '</p>' : '<p>Browse what is in stock and order online.</p>') +
        (b.message ? '<div class="sf-msg">' + ico('info') + '<span translate="no">' + esc(b.message) + '</span></div>' : '') + '</div>' +
        '<div class="sf-hero-acts">' + (wa ? '<a class="sf-btn wa" target="_blank" rel="noopener" href="https://wa.me/' + wa + '">' + ico('wa') + 'WhatsApp</a>' : '') + (b.phone ? '<a class="sf-btn" href="tel:' + esc(b.phone.replace(/[^\d+]/g, '')) + '">' + ico('phone') + 'Call</a>' : '') + '</div></div></section>' +
      '<nav class="sf-cats" aria-label="Categories"><div class="sf-wrap" id="sfCats"></div></nav>' +
      '<div class="sf-wrap sf-body"><aside class="sf-side" id="sfSide" aria-label="Filters"></aside><main id="sfMain"></main></div>' +
      '<footer class="sf-foot"><div class="sf-wrap"><div><b translate="no">' + esc(b.name) + '</b>' + (b.address ? '<div translate="no">' + esc(b.address) + '</div>' : '') + (b.phone ? '<div translate="no">' + esc(b.phone) + '</div>' : '') +
        ((b.socials || []).length ? '<div class="sf-soc">' + b.socials.map((x) => '<a target="_blank" rel="noopener" href="' + esc(x.url) + '">' + esc(x.label) + '</a>').join('') + '</div>' : '') + '</div>' +
        '<div><div class="sf-pw">Online shop by Aahsso</div></div></div></footer>' +
      '<div class="sf-cartbar" id="sfCartbar"></div>';
  }

  /* ---------- filtering ---------- */
  /** does an item match the filters (all of them but `skip`, to count what another choice would give) */
  function fits(i, skip) {
    const f = S.f;
    if (skip !== 'cat' && f.cat && i.category !== f.cat) return false;
    if (skip !== 'cat' && skip !== 'sub' && f.sub && i.subcategory !== f.sub) return false;
    if (skip !== 'cond' && f.cond.length && !f.cond.includes(i.condition || 'New')) return false;
    if (skip !== 'brand' && f.brand.length && !f.brand.includes(i.brand)) return false;
    if (skip !== 'sale' && f.sale && !pct(i)) return false;
    if (skip !== 'price') { if (f.min !== '' && i.price < Number(f.min)) return false; if (f.max !== '' && i.price > Number(f.max)) return false; }
    if (f.q) { const hay = norm([i.name, i.brand, i.model, i.category, i.subcategory, i.condition, i.desc].join(' ')); if (!norm(f.q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false; }
    return true;
  }
  const countBy = (list, key) => { const m = new Map(); list.forEach((i) => { const k = key(i); if (k) m.set(k, (m.get(k) || 0) + 1); }); return m; };
  function results() {
    const list = S.items.filter((i) => fits(i));
    const by = {
      featured: (a, b) => (b.featured - a.featured) || (pct(b) > 0) - (pct(a) > 0) || String(b.added).localeCompare(String(a.added)) || a.name.localeCompare(b.name),
      new: (a, b) => String(b.added).localeCompare(String(a.added)) || a.name.localeCompare(b.name),
      low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price, az: (a, b) => a.name.localeCompare(b.name),
    }[S.sort];
    return list.sort(by);
  }
  const anyFilter = () => { const f = S.f; return !!(f.q || f.cat || f.sub || f.min !== '' || f.max !== '' || f.cond.length || f.brand.length || f.sale); };

  /* ---------- drawing the parts that change ---------- */
  function update(keepPage) {
    if (!keepPage) S.shown = PAGE;
    drawCats(); $('#sfSide').innerHTML = filtersHtml(); drawMain(); drawCart(); keepUrl();
  }
  function drawCats() {
    const base = S.items.filter((i) => fits(i, 'cat')); const counts = countBy(base, (i) => i.category);
    const cats = [...new Set(S.items.map((i) => i.category))].sort((a, b) => a.localeCompare(b));
    $('#sfCats').innerHTML = '<button type="button" class="sf-pill' + (!S.f.cat ? ' on' : '') + '" data-cat="">All <i>' + base.length + '</i></button>' +
      cats.map((c) => '<button type="button" class="sf-pill' + (S.f.cat === c ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + ' <i>' + (counts.get(c) || 0) + '</i></button>').join('');
    const on = $('#sfCats .sf-pill.on'); if (on && on.scrollIntoView && S.f.cat) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function filtersHtml(inSheet) {
    const f = S.f; const g = (title, body) => '<div class="sf-fg"><h4>' + title + '</h4>' + body + '</div>';
    const opt = (name, val, label, n, on, radio) => '<label class="sf-opt' + (!n && !on ? ' off' : '') + '"><input type="' + (radio ? 'radio' : 'checkbox') + '" name="' + name + (inSheet ? '_s' : '') + '" data-f="' + name + '" value="' + esc(val) + '"' + (on ? ' checked' : '') + '><span>' + label + '</span>' + (n !== null ? '<i>' + n + '</i>' : '') + '</label>';
    let h = '';
    // categories (and the kinds inside the one chosen)
    const cb = S.items.filter((i) => fits(i, 'cat')); const cc = countBy(cb, (i) => i.category);
    const cats = [...new Set(S.items.map((i) => i.category))].sort((a, b) => a.localeCompare(b));
    if (cats.length > 1) h += g('Category', opt('cat', '', 'All categories', cb.length, !f.cat, true) + cats.map((c) => opt('cat', c, esc(c), cc.get(c) || 0, f.cat === c, true)).join(''));
    if (f.cat) {
      const sb = S.items.filter((i) => fits(i, 'sub')); const sc = countBy(sb, (i) => i.subcategory); const subs = [...sc.keys()].sort((a, b) => a.localeCompare(b));
      if (subs.length > 1 || (subs.length === 1 && f.sub)) h += g('Type', opt('sub', '', 'All', sb.length, !f.sub, true) + subs.map((c) => opt('sub', c, esc(c), sc.get(c) || 0, f.sub === c, true)).join(''));
    }
    // price
    const prices = S.items.map((i) => i.price); const lo = prices.length ? Math.min(...prices) : 0, hi = prices.length ? Math.max(...prices) : 0;
    if (hi > lo) h += g('Price (' + esc(S.biz.symbol) + ')', '<div class="sf-price"><input class="sf-in" inputmode="numeric" data-price="min" placeholder="' + fmt(lo) + '" value="' + esc(f.min) + '" aria-label="Lowest price"><span class="sf-muted">–</span><input class="sf-in" inputmode="numeric" data-price="max" placeholder="' + fmt(hi) + '" value="' + esc(f.max) + '" aria-label="Highest price"></div>');
    // deals
    const sales = S.items.filter((i) => fits(i, 'sale') && pct(i)).length;
    if (sales || f.sale) h += g('Deals', opt('sale', '1', 'On sale', sales, f.sale));
    // condition
    const ob = S.items.filter((i) => fits(i, 'cond')); const oc = countBy(ob, (i) => i.condition || 'New'); const conds = [...new Set(S.items.map((i) => i.condition || 'New'))];
    if (conds.length > 1) h += g('Condition', conds.map((c) => opt('cond', c, esc(c), oc.get(c) || 0, f.cond.includes(c))).join(''));
    // brand
    const bb = S.items.filter((i) => fits(i, 'brand')); const bc = countBy(bb, (i) => i.brand); const brands = [...new Set(S.items.map((i) => i.brand).filter(Boolean))].sort((a, b) => (bc.get(b) || 0) - (bc.get(a) || 0) || a.localeCompare(b));
    if (brands.length > 1) { const all = S.brandsAll || f.brand.some((x) => brands.indexOf(x) >= 8); h += g('Brand', (all ? brands : brands.slice(0, 8)).map((c) => opt('brand', c, '<span translate="no">' + esc(c) + '</span>', bc.get(c) || 0, f.brand.includes(c))).join('') + (brands.length > 8 && !all ? '<button type="button" class="sf-more" data-brandsall>Show all ' + brands.length + ' brands</button>' : '')); }
    if (anyFilter() && !inSheet) h += '<div class="sf-fg"><button type="button" class="sf-btn sm block" data-clearall>Clear all filters</button></div>';
    return h || '<div class="sf-muted">Nothing to filter yet.</div>';
  }
  function chipsHtml() {
    const f = S.f; const c = [];
    if (f.q) c.push(['q', '', '“' + esc(f.q) + '”']);
    if (f.cat) c.push(['cat', '', esc(f.cat)]); if (f.sub) c.push(['sub', '', esc(f.sub)]);
    if (f.min !== '' || f.max !== '') c.push(['price', '', (f.min !== '' ? fmt(f.min) : '0') + ' – ' + (f.max !== '' ? fmt(f.max) : '…') + ' ' + esc(S.biz.symbol)]);
    if (f.sale) c.push(['sale', '', 'On sale']);
    f.cond.forEach((x) => c.push(['cond', x, esc(x)])); f.brand.forEach((x) => c.push(['brand', x, '<span translate="no">' + esc(x) + '</span>']));
    if (!c.length) return '';
    return '<div class="sf-chips">' + c.map(([k, v, l]) => '<button type="button" class="sf-chip" data-unset="' + k + '" data-v="' + esc(v) + '" aria-label="Remove filter">' + l + ico('x') + '</button>').join('') + (c.length > 1 ? '<button type="button" class="sf-chip clear" data-clearall>Clear all</button>' : '') + '</div>';
  }
  function drawMain() {
    const list = results(); const shown = list.slice(0, S.shown); const f = S.f;
    const title = f.q ? 'Results for “' + esc(f.q) + '”' : f.sub ? esc(f.sub) : f.cat ? esc(f.cat) : 'All products';
    const nF = (f.cat ? 1 : 0) + (f.sub ? 1 : 0) + (f.min !== '' || f.max !== '' ? 1 : 0) + f.cond.length + f.brand.length + (f.sale ? 1 : 0);
    $('#sfMain').innerHTML =
      '<div class="sf-bar"><div><h2>' + title + '</h2><div class="sf-count"><span>' + list.length + '</span> ' + (list.length === 1 ? 'item' : 'items') + '</div></div>' +
        '<div class="sf-sort"><button type="button" class="sf-btn sm sf-fbtn" data-filters>' + ico('filter') + 'Filters' + (nF ? ' (' + nF + ')' : '') + '</button>' +
        '<label class="sf-muted" for="sfSort" style="font-size:13px">Sort</label><select id="sfSort" data-sort>' + SORTS.map(([k, l]) => '<option value="' + k + '"' + (S.sort === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div></div>' +
      chipsHtml() +
      (!S.items.length ? empty('🛍️', 'No products online yet', 'Please check again soon' + (digits(S.biz.whatsapp) ? ', or ask us on WhatsApp.' : '.'), true)
        : !list.length ? empty('🔎', 'No products match', 'Try another word, or remove a filter.', false, true)
        : '<div class="sf-grid">' + shown.map(card).join('') + '</div>' +
          (list.length > shown.length ? '<div class="sf-showmore"><div class="sf-muted"><span>' + shown.length + '</span> / <span>' + list.length + '</span></div><button type="button" class="sf-btn" data-showmore>Show more products</button></div>' : ''));
  }
  const empty = (big, t, m, wa, clear) => '<div class="sf-empty"><div class="big">' + big + '</div><h3>' + t + '</h3><p class="sf-muted">' + m + '</p>' +
    (clear ? '<button type="button" class="sf-btn" data-clearall>Clear all filters</button>' : '') + (wa && digits(S.biz.whatsapp) ? '<a class="sf-btn wa" target="_blank" rel="noopener" href="https://wa.me/' + digits(S.biz.whatsapp) + '">' + ico('wa') + 'WhatsApp</a>' : '') + '</div>';

  /** an item's photos, the cover first */
  const pics = (it) => (it.images && it.images.length ? it.images : it.image ? [it.image] : []);
  const thumb = (it, cls) => it.image ? '<img loading="lazy" alt="' + esc(it.name) + '" src="' + esc(img(it.image)) + '" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'sf-ini\',textContent:\'' + esc(initials(it.name)) + '\'}))">' : '<span class="sf-ini ' + (cls || '') + '">' + esc(initials(it.name)) + '</span>';
  const qtyCtl = (id, q, sm) => '<div class="sf-qty' + (sm ? ' sm' : '') + '"><button type="button" data-dec="' + esc(id) + '" aria-label="One less">−</button><input inputmode="numeric" data-qset="' + esc(id) + '" value="' + q + '" aria-label="Quantity"><button type="button" data-inc="' + esc(id) + '" aria-label="One more">+</button></div>';
  const metaOf = (it) => [it.size, it.unit && it.unit !== 'piece' ? 'per ' + it.unit : '', it.model].filter(Boolean);
  function card(it) {
    const q = S.cart[it.id] || 0; const off = pct(it);
    return '<article class="sf-card" data-open="' + esc(it.id) + '" tabindex="0" aria-label="' + esc(it.name) + '"><div class="sf-img">' + thumb(it) + (pics(it)[1] ? '<img class="sf-alt" loading="lazy" alt="" src="' + esc(img(pics(it)[1])) + '" onerror="this.remove()"><span class="sf-pc" aria-label="' + pics(it).length + ' photos">' + ico('cam') + pics(it).length + '</span>' : '') +
        '<div class="sf-tags">' + (off ? '<span class="sf-tag sale">−' + off + '%</span>' : '') + (fresh(it) ? '<span class="sf-tag new">New in</span>' : '') + (it.condition && it.condition !== 'New' ? '<span class="sf-tag used">' + esc(it.condition) + '</span>' : '') + '</div>' +
        (it.few ? '<span class="sf-few">Only ' + it.few + ' left</span>' : '') + '</div>' +
      '<div class="sf-cb">' + (it.brand ? '<div class="sf-brd" translate="no">' + esc(it.brand) + '</div>' : '') + '<div class="sf-nm" translate="no">' + esc(it.name) + '</div>' +
        (metaOf(it).length ? '<div class="sf-meta" translate="no">' + esc(metaOf(it).join(' · ')) + '</div>' : '') +
        '<div class="sf-pr"><b>' + money(it.price) + '</b>' + (off ? '<s>' + money(it.was) + '</s>' : '') + '</div>' +
        '<div class="sf-add">' + (q ? qtyCtl(it.id, q) : '<button type="button" class="sf-btn pri block" data-add="' + esc(it.id) + '">Add to basket</button>') + '</div></div></article>';
  }
  function drawCart() {
    const n = cartCount(); const b = $('#sfBadge'); if (b) { b.textContent = n; b.classList.toggle('sf-hide', !n); }
    const bar = $('#sfCartbar'); if (bar) bar.innerHTML = n ? '<button type="button" data-cart><span class="n">' + n + '</span><span class="g">View basket</span><b>' + money(cartTotal()) + '</b></button>' : '';
  }
  function setQty(id, q) { const it = byId(id); if (!it) return; q = Math.max(0, Math.min(maxQty(it), Math.floor(Number(q) || 0))); if (q) S.cart[id] = q; else delete S.cart[id]; saveCart(); }
  /** after the basket changes: the cards, the badge and whatever window is open */
  function refresh() { const y = window.scrollY; drawMain(); drawCart(); window.scrollTo(0, y); if (openId) drawProduct(); if (cartOpen) drawBasket(); }
  let toastT;
  function toast(msg, act) {
    const old = $('.sf-toast'); if (old) old.remove(); clearTimeout(toastT);
    const t = document.createElement('div'); t.className = 'sf-toast'; t.setAttribute('role', 'status'); t.innerHTML = ico('check') + '<span>' + msg + '</span>' + (act ? '<button type="button" data-cart>View basket</button>' : '');
    document.body.appendChild(t); toastT = setTimeout(() => t.remove(), 2600);
  }
  function add(id, n) {
    const it = byId(id); if (!it) return; const before = S.cart[id] || 0;
    setQty(id, before + (n || 1)); if ((S.cart[id] || 0) === before && before >= maxQty(it)) return toast('Only ' + maxQty(it) + ' available');
    refresh(); if (!before) toast('Added to your basket', !cartOpen);
  }

  /* ---------- windows (one item, the basket, filters on a phone) ---------- */
  const layers = [];
  function overlay(html, cls, onClose) {
    const ov = document.createElement('div'); ov.className = 'sf-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.innerHTML = '<div class="' + cls + '">' + html + '</div>';
    document.body.appendChild(ov); document.body.classList.add('sf-lock');
    const L = { ov, close: () => { ov.remove(); layers.splice(layers.indexOf(L), 1); if (!layers.length) document.body.classList.remove('sf-lock'); if (onClose) onClose(); } };
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) L.close(); });
    layers.push(L); setTimeout(() => { const f = ov.querySelector('[data-focus]') || ov.querySelector('button'); if (f) f.focus({ preventScroll: true }); }, 30);
    return L;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && layers.length) { const L = layers[layers.length - 1]; if (L === prodL) closeProduct(); else L.close(); } });

  // one item: big photo, price, details, quantity, add / buy now, share; more from the same category
  let openId = '', prodL = null, pushed = false, gi = 0; // gi: the photo shown
  function openProduct(id, fromUrl) {
    if (!byId(id)) return; if (id !== openId) gi = 0; openId = id;
    if (!prodL) prodL = overlay('', 'sf-modal', () => { prodL = null; openId = ''; });
    if (!fromUrl) { try { history.pushState({ p: id }, '', urlFor(id)); pushed = true; } catch (e) { } }
    drawProduct(); prodL.ov.scrollTop = 0; const m = prodL.ov.firstChild; if (m) m.scrollTop = 0;
  }
  function closeProduct() { if (!prodL) return; if (pushed) { pushed = false; history.back(); return; } prodL.close(); keepUrl(); }
  window.addEventListener('popstate', () => { const p = readUrl(); if (p && byId(p)) { pushed = false; openProduct(p, true); } else if (prodL) { pushed = false; prodL.close(); } const i = $$('[data-q]'); i.forEach((x) => (x.value = S.f.q)); update(); });
  /** the big photo of the item page: arrows and "2 / 5" when it has several */
  function bigPhoto(it) {
    const L = pics(it); if (gi >= L.length) gi = 0;
    if (!L.length) return '<span class="sf-ini">' + esc(initials(it.name)) + '</span>';
    return '<img alt="' + esc(it.name) + '" src="' + esc(img(L[gi])) + '" data-zoom title="See the full photo"><button type="button" class="sf-zoom" data-zoom aria-label="See the full photo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button>' + (L.length > 1 ? '<button type="button" class="sf-gnav l" data-gnav="-1" aria-label="Previous photo">' + ico('back') + '</button><button type="button" class="sf-gnav r" data-gnav="1" aria-label="Next photo">' + ico('back') + '</button><span class="sf-gn">' + (gi + 1) + ' / ' + L.length + '</span>' : '');
  }
  function showPhoto(k) {
    const it = byId(openId); if (!it || !prodL) return; const L = pics(it); if (L.length < 2) return; gi = (k + L.length) % L.length;
    const big = $('#sfBig', prodL.ov); if (big) { const tags = big.querySelector('.sf-tags'); big.innerHTML = bigPhoto(it); if (tags) big.appendChild(tags); }
    $$('.sf-pd-th [data-gi]', prodL.ov).forEach((b) => { const on = +b.dataset.gi === gi; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  }
  // the item's photo, whole and full screen
  document.addEventListener('click', (e) => { const z = e.target.closest && e.target.closest('[data-zoom]'); if (!z || !window.zoomPhotos) return; const it = byId(openId); if (!it) return; e.preventDefault(); zoomPhotos(pics(it).map(img), gi, it.name); });
  let sx = null; // swipe between photos on a phone
  document.addEventListener('touchstart', (e) => { sx = e.target.closest && e.target.closest('#sfBig') ? e.touches[0].clientX : null; }, { passive: true });
  document.addEventListener('touchend', (e) => { if (sx === null) return; const d = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(d) > 40) showPhoto(gi + (d < 0 ? 1 : -1)); });
  document.addEventListener('keydown', (e) => { if (prodL && layers[layers.length - 1] === prodL && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) showPhoto(gi + (e.key === 'ArrowRight' ? 1 : -1)); });
  function drawProduct() {
    const it = byId(openId); if (!it || !prodL) return; const q = S.cart[it.id] || 0; const off = pct(it);
    const rel = S.items.filter((x) => x.id !== it.id && x.category === it.category).sort((a, b) => (a.subcategory === it.subcategory ? 0 : 1) - (b.subcategory === it.subcategory ? 0 : 1) || b.featured - a.featured).slice(0, 8);
    const link = location.origin + urlFor(it.id);
    const specs = [['Brand', it.brand], ['Model', it.model], ['Size', it.size], ['Condition', it.condition], ['Sold by', it.unit && it.unit !== 'piece' ? it.unit : '']].filter(([, v]) => v);
    prodL.ov.firstChild.innerHTML = '<button type="button" class="sf-ic sf-x" data-close aria-label="Close">' + ico('x') + '</button>' +
      '<div class="sf-pd"><div class="sf-pd-media"><div class="sf-pd-img" id="sfBig">' + bigPhoto(it) +
        '<div class="sf-tags">' + (off ? '<span class="sf-tag sale">−' + off + '%</span>' : '') + (fresh(it) ? '<span class="sf-tag new">New in</span>' : '') + '</div></div>' +
        (pics(it).length > 1 ? '<div class="sf-pd-th" role="tablist" aria-label="Photos">' + pics(it).map((r, k) => '<button type="button" role="tab" class="' + (k === gi ? 'on' : '') + '" aria-selected="' + (k === gi) + '" data-gi="' + k + '" aria-label="Photo ' + (k + 1) + '"><img loading="lazy" alt="" src="' + esc(img(r)) + '"></button>').join('') + '</div>' : '') + '</div>' +
      '<div class="sf-pd-info"><div class="sf-crumb"><a href="#" data-cat="' + esc(it.category) + '">' + esc(it.category) + '</a>' + (it.subcategory ? ' › <a href="#" data-cat="' + esc(it.category) + '" data-sub="' + esc(it.subcategory) + '">' + esc(it.subcategory) + '</a>' : '') + '</div>' +
        (it.brand ? '<div class="sf-brd" translate="no">' + esc(it.brand) + '</div>' : '') + '<h2 translate="no" data-focus tabindex="-1">' + esc(it.name) + '</h2>' +
        '<div class="sf-pd-pr"><b>' + money(it.price) + '</b>' + (off ? '<s>' + money(it.was) + '</s><span class="sf-save">You save ' + money(it.was - it.price) + '</span>' : '') + '</div>' +
        '<div class="sf-avail' + (it.few ? ' low' : '') + '">' + (it.few ? 'Only ' + it.few + ' left in stock' : 'In stock') + '</div>' +
        (specs.length ? '<dl class="sf-specs">' + specs.map(([k, v]) => '<dt>' + k + '</dt><dd translate="no">' + esc(v) + '</dd>').join('') + '</dl>' : '') +
        (it.desc ? '<div class="sf-desc" translate="no">' + esc(it.desc) + '</div>' : '') +
        '<div class="sf-buy">' + qtyCtl(it.id, q || 1) .replace('data-qset', q ? 'data-qset' : 'data-qpend') .replace(/data-(inc|dec)="/g, q ? 'data-$1="' : 'data-p$1="') +
          (q ? '<button type="button" class="sf-btn acc" data-cart>' + ico('bag') + 'In your basket · View</button>' : '<button type="button" class="sf-btn pri" data-addp="' + esc(it.id) + '">' + ico('bag') + 'Add to basket</button>') + '</div>' +
        (q ? '' : '<button type="button" class="sf-btn block" data-buynow="' + esc(it.id) + '">Buy now</button>') +
        '<div class="sf-share"><a class="sf-btn sm" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(it.name + ' — ' + money(it.price) + '\n' + link) + '">' + ico('wa') + 'Share</a><button type="button" class="sf-btn sm" data-copy="' + esc(link) + '">' + ico('link') + 'Copy link</button>' +
          (digits(S.biz.whatsapp) ? '<a class="sf-btn sm" target="_blank" rel="noopener" href="https://wa.me/' + digits(S.biz.whatsapp) + '?text=' + encodeURIComponent('Hello, I am interested in: ' + it.name + ' (' + money(it.price) + ')\n' + link) + '">' + ico('wa') + 'Ask about this item</a>' : '') + '</div>' +
      '</div></div>' +
      (rel.length ? '<div class="sf-rel"><h3>More in ' + esc(it.category) + '</h3><div class="sf-grid">' + rel.map(card).join('') + '</div></div>' : '');
  }

  // the basket, then the order form, then "sent"
  let cartOpen = null; let step = 'basket';
  function openBasket() { if (cartOpen) return; step = 'basket'; cartOpen = overlay('', 'sf-drawer', () => { cartOpen = null; refresh(); }); drawBasket(); }
  function drawBasket() {
    if (!cartOpen) return; const box = cartOpen.ov.firstChild;
    if (step === 'done') return;
    const lines = cartLines();
    if (step === 'form' && lines.length) return drawForm(box);
    box.innerHTML = '<div class="sf-dh"><h2>Your basket</h2><button type="button" class="sf-ic plain" data-close aria-label="Close">' + ico('x') + '</button></div>' +
      (!lines.length ? '<div class="sf-db"><div class="sf-empty" style="border:0"><div class="big">🛒</div><h3>Your basket is empty</h3><p class="sf-muted">Add products and they will show here.</p><button type="button" class="sf-btn pri" data-close data-focus>Start shopping</button></div></div>'
        : '<div class="sf-db">' + lines.map((l) => '<div class="sf-line"><button type="button" class="sf-th" data-open="' + esc(l.item.id) + '" style="border:0;padding:0;cursor:pointer" aria-label="' + esc(l.item.name) + '">' + thumb(l.item) + '</button><div style="min-width:0"><div class="sf-ln" translate="no">' + esc(l.item.name) + '</div><div class="sf-lp">' + money(l.item.price) + ' <span>each</span></div><button type="button" class="sf-rm" data-rm="' + esc(l.item.id) + '">Remove</button></div>' +
          '<div class="sf-lr"><b>' + money(l.qty * l.item.price) + '</b>' + qtyCtl(l.item.id, l.qty, true) + '</div></div>').join('') + '</div>' +
        '<div class="sf-df"><div class="sf-tot"><span>Subtotal</span><b>' + money(cartTotal()) + '</b></div><div class="sf-note">Delivery, if any, is added by the shop when they confirm your order.</div>' +
          '<button type="button" class="sf-btn pri block" data-checkout data-focus>Checkout</button><button type="button" class="sf-btn ghost block" data-close>Continue shopping</button></div>');
  }
  function drawForm(box) {
    const me = store.get(ME_KEY, {}); const known = (S.delivery.modes || []).map(([k]) => k); S.mode = [S.mode, me.mode, 'pickup'].find((k) => k && (known.includes(k) || k === 'pickup'));
    const f = (name, label, val, attrs) => '<label class="sf-lbl">' + label + '<input class="sf-in" name="' + name + '" value="' + esc(val || '') + '" ' + (attrs || '') + '></label>';
    const modes = (S.delivery.modes || []).map(([k, l]) => { const [t, sub] = l.split(' ('); return '<button type="button" class="sf-mode' + (S.mode === k ? ' on' : '') + '" data-mode="' + k + '"><b>' + esc(t) + '</b>' + (sub ? '<span>' + esc(sub.replace(')', '')) + '</span>' : '') + '</button>'; }).join('');
    const del = S.mode !== 'pickup'; const meR = me.selfRecipient !== false; const coll = S.mode === 'collect'; const ours = ['local', 'agency', 'courier'].includes(S.mode);
    const pw = me.payWhen === 'on_delivery' ? 'on_delivery' : 'before';
    box.innerHTML = '<div class="sf-dh"><button type="button" class="sf-ic plain" data-step="basket" aria-label="Back to the basket">' + ico('back') + '</button><h2>Checkout</h2><button type="button" class="sf-ic plain" data-close aria-label="Close">' + ico('x') + '</button></div>' +
      '<form id="sfOrder" class="sf-db" novalidate>' +
        '<div class="sf-mini"><span><span>' + cartCount() + '</span> ' + (cartCount() === 1 ? 'item' : 'items') + '</span><b>' + money(cartTotal()) + '</b><button type="button" class="sf-rm" data-step="basket">Edit</button></div>' +
        '<div class="sf-sec"><h3>1. Your details</h3><div class="sf-g2">' + f('name', 'Your name *', me.name, 'autocomplete="name" required data-focus') + f('phone', 'Phone / WhatsApp *', me.phone, 'inputmode="tel" autocomplete="tel" required') + '</div></div>' +
        '<div class="sf-sec"><h3>2. How do you get your order?</h3><div class="sf-modes">' + modes + '</div></div>' +
        (del ? '<div class="sf-sec" style="display:flex;flex-direction:column;gap:10px">' +
          (ours ? '<div class="sf-g2">' + f('destination', 'Town / area to deliver to *', me.destination, 'placeholder="e.g. Bafoussam"') + (S.mode === 'agency' || S.mode === 'courier' ? f('agency', S.mode === 'courier' ? 'Courier company' : 'Travel agency *', me.agency, 'list="sfAg" placeholder="e.g. General Express"') : '') + '</div>' +
            '<datalist id="sfAg">' + (S.delivery.agencies || []).map((a) => '<option value="' + esc(a) + '">').join('') + '</datalist>' +
            f('address', 'Address / landmark', me.address, 'placeholder="e.g. near the main market"') +
            '<div class="sf-lbl">When will you pay?<div class="sf-radio"><label><input type="radio" name="payWhen" value="before"' + (pw === 'before' ? ' checked' : '') + '> Before delivery</label><label><input type="radio" name="payWhen" value="on_delivery"' + (pw === 'on_delivery' ? ' checked' : '') + '> On delivery</label></div></div>' +
            '<label class="sf-check"><input type="checkbox" id="sfSelf"' + (meR ? ' checked' : '') + '> I will receive the parcel myself</label>' : '') +
          (coll ? '<div class="sf-warn">Your delivery person can collect once the order is <b>paid in full</b>.</div>' : '') +
          '<div id="sfRec" class="sf-g2' + (!coll && meR ? ' sf-hide' : '') + '">' + f('recipientName', coll ? 'Name of the person collecting *' : 'Recipient name *', me.recipientName) + f('recipientPhone', coll ? 'Their phone *' : 'Recipient phone *', me.recipientPhone, 'inputmode="tel"') + '</div></div>' : '') +
        '<div class="sf-sec"><h3>3. Anything to add?</h3><label class="sf-lbl">Note for the shop (optional)<textarea class="sf-in" name="note" rows="2" maxlength="500" placeholder="Colour, size, best time to call…">' + esc(S.note || '') + '</textarea></label></div>' +
        '<div class="sf-note">' + (coll ? 'Please pay in full before your delivery person comes to collect.' : ours ? 'You pay the delivery fee. The shop confirms the amount when they send you the total.' : 'Pay when you pick up, by cash or mobile money.') + '</div>' +
      '</form>' +
      '<div class="sf-df"><div class="sf-err" id="sfErr" role="alert"></div><button type="submit" form="sfOrder" class="sf-btn pri block" id="sfSend">Send my order · ' + money(cartTotal()) + '</button><div class="sf-note" style="text-align:center"><span translate="no">' + esc(S.biz.name) + '</span> <span>checks your order and sends you the total to pay. Nothing is paid now.</span></div></div>';
    const form = $('#sfOrder', box);
    const keep = () => { const v = Object.fromEntries(new FormData(form)); S.note = v.note || ''; const self = $('#sfSelf', box); Object.assign(me, v, { mode: S.mode, selfRecipient: self ? self.checked : me.selfRecipient }); delete me.note; store.set(ME_KEY, me); };
    $$('[data-mode]', box).forEach((b) => (b.onclick = () => { keep(); S.mode = b.dataset.mode; drawForm(box); }));
    const self = $('#sfSelf', box); if (self) self.onchange = (e) => { $('#sfRec', box).classList.toggle('sf-hide', e.target.checked); keep(); };
    form.addEventListener('change', keep);
    form.onsubmit = async (e) => {
      e.preventDefault(); keep(); const v = Object.fromEntries(new FormData(form)); const errEl = $('#sfErr', box); errEl.textContent = '';
      const bad = (m, name) => { errEl.textContent = m; const el = name && form.querySelector('[name=' + name + ']'); if (el) el.focus(); };
      if ((v.name || '').trim().length < 2) return bad('Please type your name', 'name');
      if ((v.phone || '').replace(/\D/g, '').length < 8) return bad('Please type a phone number we can call or WhatsApp', 'phone');
      if (ours && !(v.destination || '').trim()) return bad('Please type the town / area to deliver to', 'destination');
      if (S.mode === 'agency' && !(v.agency || '').trim()) return bad('Please type the travel agency name', 'agency');
      const me2 = !coll && self && self.checked;
      if (coll && (!(v.recipientName || '').trim() || !(v.recipientPhone || '').trim())) return bad('Please type the name and phone of the person who will collect', 'recipientName');
      if (ours && !me2 && (!(v.recipientName || '').trim() || !(v.recipientPhone || '').trim())) return bad('Please type the recipient name and phone', 'recipientName');
      const btn = $('#sfSend', box); btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Sending…';
      const body = { customer: { name: v.name, phone: v.phone }, items: cartLines().map((l) => ({ productId: l.item.id, qty: l.qty })), note: v.note,
        delivery: S.mode === 'pickup' ? { mode: 'pickup' } : coll ? { mode: 'collect', recipientName: v.recipientName, recipientPhone: v.recipientPhone } : { mode: S.mode, destination: v.destination, agency: v.agency || '', address: v.address || '', recipientName: me2 ? v.name : v.recipientName, recipientPhone: me2 ? v.phone : v.recipientPhone, payWhen: v.payWhen === 'on_delivery' ? 'on_delivery' : 'before' } };
      try {
        const r = await fetch(API + '/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Could not send your order. Please try again.');
        const summary = cartLines(); S.cart = {}; S.note = ''; saveCart(); step = 'done'; drawDone(box, j, summary, body); drawMain(); drawCart();
      } catch (err) { errEl.textContent = err.message; btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = 'Send my order · ' + money(cartTotal()); }
    };
  }
  function drawDone(box, j, lines, body) {
    const wa = digits(j.whatsapp);
    const text = 'Hello ' + (j.business || '') + ', I just sent order ' + j.no + ':\n' + lines.map((l) => '• ' + l.item.name + ' × ' + l.qty).join('\n') + '\nTotal items: ' + money(j.total) +
      (body.delivery.mode === 'collect' ? '\nSomeone will collect it for me: ' + body.delivery.recipientName + ' · ' + body.delivery.recipientPhone
        : body.delivery.mode !== 'pickup' ? '\nDelivery to ' + body.delivery.destination + (body.delivery.agency ? ' via ' + body.delivery.agency : '') + '\nRecipient: ' + body.delivery.recipientName + ' · ' + body.delivery.recipientPhone + '\nI will pay ' + (body.delivery.payWhen === 'on_delivery' ? 'on delivery' : 'before delivery') : '\nI will pick it up at the shop.') +
      '\nPlease send me the total to pay.';
    box.innerHTML = '<div class="sf-dh"><h2>Order sent</h2><button type="button" class="sf-ic plain" data-close aria-label="Close">' + ico('x') + '</button></div>' +
      '<div class="sf-db"><div class="sf-done"><div class="big">✓</div><h2>Thank you!</h2><p>Your order number is <b translate="no">' + esc(j.no) + '</b></p>' +
        '<p class="sf-muted"><span translate="no">' + esc(j.business || S.biz.name) + '</span> <span>will check your order and send you the total to pay' + (body.delivery.mode === 'pickup' || body.delivery.mode === 'collect' ? '.' : ', with the delivery fee.') + '</span></p>' +
        '<div class="sf-card" style="cursor:default;text-align:left;padding:4px 14px;margin:16px 0">' + lines.map((l) => '<div class="sf-tot" style="font-size:13.5px;padding:8px 0;border-bottom:1px solid var(--line2)"><span translate="no">' + esc(l.item.name) + ' × ' + l.qty + '</span><span>' + money(l.qty * l.item.price) + '</span></div>').join('') + '<div class="sf-tot" style="padding:10px 0"><span>Total items</span><b>' + money(j.total) + '</b></div></div>' +
        (wa ? '<a class="sf-btn wa block" target="_blank" rel="noopener" href="https://wa.me/' + wa + '?text=' + encodeURIComponent(text) + '">' + ico('wa') + 'Send my order on WhatsApp</a>' : '') +
        '<button type="button" class="sf-btn block" style="margin-top:10px" data-again data-focus>Continue shopping</button></div></div>';
  }

  // filters on a phone: the same filters in a window, then "Show N products"
  let filtL = null;
  function openFilters() {
    filtL = overlay('', 'sf-drawer left', () => { filtL = null; }); drawFilters();
  }
  function drawFilters() {
    if (!filtL) return; const n = results().length;
    filtL.ov.firstChild.innerHTML = '<div class="sf-dh"><h2>Filters</h2><button type="button" class="sf-ic plain" data-close aria-label="Close">' + ico('x') + '</button></div><div class="sf-db" id="sfSheetF">' + filtersHtml(true) + '</div>' +
      '<div class="sf-df" style="flex-direction:row"><button type="button" class="sf-btn" data-clearall' + (anyFilter() ? '' : ' disabled') + '>Clear</button><button type="button" class="sf-btn pri" style="flex:1" data-close data-focus>Show <span>' + n + '</span> ' + (n === 1 ? 'product' : 'products') + '</button></div>';
  }

  /* ---------- what people do ---------- */
  function changed(keepPage) { update(keepPage); if (filtL) { const y = $('#sfSheetF') && $('#sfSheetF').scrollTop; drawFilters(); if ($('#sfSheetF')) $('#sfSheetF').scrollTop = y; } }
  function clearAll() { S.f = { q: '', cat: '', sub: '', min: '', max: '', cond: [], brand: [], sale: false }; $$('[data-q]').forEach((x) => (x.value = '')); $$('[data-qclear]').forEach((x) => x.classList.add('sf-hide')); changed(); }
  const toTop = () => { const m = $('#sfMain'); if (m && m.getBoundingClientRect().top < 0) window.scrollTo({ top: Math.max(0, window.scrollY + m.getBoundingClientRect().top - 140), behavior: 'smooth' }); };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-add],[data-addp],[data-buynow],[data-inc],[data-dec],[data-pinc],[data-pdec],[data-rm],[data-open],[data-cart],[data-close],[data-checkout],[data-step],[data-again],[data-cat],[data-unset],[data-clearall],[data-showmore],[data-filters],[data-home],[data-copy],[data-brandsall],[data-qclear],[data-gi],[data-gnav]');
    if (!t) return;
    const d = t.dataset;
    if (d.open !== undefined && e.target.closest('.sf-add')) return; // the quantity box on a card: not "open the item"
    if (d.gi !== undefined) return showPhoto(+d.gi);
    if (d.gnav !== undefined) return showPhoto(gi + +d.gnav);
    if (d.add !== undefined) { e.stopPropagation(); return add(d.add); }
    if (d.addp !== undefined) { const n = Number(($('[data-qpend]', prodL && prodL.ov) || {}).value) || 1; return add(d.addp, n); }
    if (d.buynow !== undefined) { const n = Number(($('[data-qpend]', prodL && prodL.ov) || {}).value) || 1; setQty(d.buynow, Math.max(S.cart[d.buynow] || 0, n)); if (prodL) closeProduct(); refresh(); openBasket(); step = 'form'; return drawBasket(); }
    if (d.inc !== undefined || d.dec !== undefined) { const id = d.inc || d.dec; const it = byId(id); if (d.inc && it && (S.cart[id] || 0) >= maxQty(it)) return toast('Only ' + maxQty(it) + ' available'); setQty(id, (S.cart[id] || 0) + (d.inc ? 1 : -1)); return refresh(); }
    if (d.pinc !== undefined || d.pdec !== undefined) { const i = $('[data-qpend]', prodL.ov); const it = byId(d.pinc || d.pdec); i.value = Math.max(1, Math.min(maxQty(it), (Number(i.value) || 1) + (d.pinc ? 1 : -1))); return; }
    if (d.rm !== undefined) { setQty(d.rm, 0); return refresh(); }
    if (d.checkout !== undefined) { step = 'form'; return drawBasket(); }
    if (d.step) { step = d.step; return drawBasket(); }
    if (d.again !== undefined) { if (cartOpen) cartOpen.close(); return; }
    if (d.cart !== undefined) { if (prodL) closeProduct(); return openBasket(); }
    if (d.close !== undefined) { const L = layers.find((x) => x.ov.contains(t)); if (L === prodL) return closeProduct(); if (L) L.close(); return; }
    if (d.open !== undefined) { if (cartOpen && cartOpen.ov.contains(t)) cartOpen.close(); return openProduct(d.open); }
    if (d.copy) { e.preventDefault(); (navigator.clipboard ? navigator.clipboard.writeText(d.copy) : Promise.reject()).then(() => toast('Link copied'), () => prompt('Copy this link', d.copy)); return; }
    if (d.cat !== undefined && t.tagName !== 'INPUT') { e.preventDefault(); S.f.cat = d.cat; S.f.sub = d.sub || ''; if (prodL) closeProduct(); changed(); return toTop(); }
    if (d.unset) { const k = d.unset; if (k === 'q') { S.f.q = ''; $$('[data-q]').forEach((x) => (x.value = '')); } else if (k === 'cat') { S.f.cat = ''; S.f.sub = ''; } else if (k === 'sub') S.f.sub = ''; else if (k === 'price') { S.f.min = ''; S.f.max = ''; } else if (k === 'sale') S.f.sale = false; else S.f[k] = S.f[k].filter((x) => x !== d.v); return changed(); }
    if (d.clearall !== undefined) return clearAll();
    if (d.showmore !== undefined) { S.shown += PAGE; return drawMain(); }
    if (d.filters !== undefined) return openFilters();
    if (d.home !== undefined) { clearAll(); return window.scrollTo({ top: 0, behavior: 'smooth' }); }
    if (d.brandsall !== undefined) { S.brandsAll = true; return changed(true); }
    if (d.qclear !== undefined) { S.f.q = ''; $$('[data-q]').forEach((x) => (x.value = '')); $$('[data-qclear]').forEach((x) => x.classList.add('sf-hide')); return changed(); }
  });
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('sf-card')) { e.preventDefault(); openProduct(e.target.dataset.open); } });
  document.addEventListener('change', (e) => {
    const t = e.target; const d = t.dataset;
    if (d.qset) { setQty(d.qset, t.value); return refresh(); }
    if (d.sort !== undefined) { S.sort = t.value; return changed(); }
    if (d.f) {
      const k = d.f;
      if (k === 'cat') { S.f.cat = t.value; S.f.sub = ''; } else if (k === 'sub') S.f.sub = t.value; else if (k === 'sale') S.f.sale = t.checked;
      else S.f[k] = t.checked ? S.f[k].concat([t.value]) : S.f[k].filter((x) => x !== t.value);
      return changed();
    }
  });
  let qt, pt;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.q !== undefined) { const v = t.value; $$('[data-q]').forEach((x) => { if (x !== t) x.value = v; }); $$('[data-qclear]').forEach((x) => x.classList.toggle('sf-hide', !v)); clearTimeout(qt); qt = setTimeout(() => { S.f.q = v.trim(); changed(); }, 220); }
    if (t.dataset.price) { clearTimeout(pt); pt = setTimeout(() => { const v = t.value.replace(/[^\d]/g, ''); S.f[t.dataset.price] = v; const y = t.selectionStart; changed(); const back = $('[data-price="' + t.dataset.price + '"]', filtL ? filtL.ov : document); if (back) { back.focus(); try { back.setSelectionRange(y, y); } catch (er) { } } }, 600); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.q !== undefined) { e.preventDefault(); clearTimeout(qt); S.f.q = e.target.value.trim(); changed(); e.target.blur(); toTop(); } });
  window.addEventListener('storage', (e) => { if (e.key === CART_KEY) { S.cart = store.get(CART_KEY, {}); refresh(); } }); // another tab changed the basket
  load();
})();
