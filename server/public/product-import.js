/* Products from a spreadsheet (Products → Upload products): which column is which, and what each row would do.
 * No screen here (that is v-stock.js), so the tests can run it. Rules: an empty cell never erases anything, a row that
 * cannot be right is left out and says why, and no stock is ever added (stock comes from purchases). */
(function (root) {
  const KC = root.KC || (typeof require === 'function' ? require('./compute.js') : null);
  const MAX_ROWS = 5000;
  // [key, name on the screen and in the template, names it goes by in people's files (letters and digits only, no accents), kind]
  const COLS = [
    ['code', 'Product ID', ['productid', 'productcode', 'itemid', 'itemcode', 'code', 'sku', 'skucode', 'ref', 'reference', 'idproduit', 'codeproduit', 'codearticle']],
    ['name', 'Product name', ['productname', 'itemname', 'product', 'item', 'items', 'description', 'itemdescription', 'productdescription', 'name', 'title', 'article', 'articles', 'designation', 'nomduproduit', 'produit', 'nom', 'libelle']],
    ['category', 'Category', ['category', 'categorie', 'department', 'dept', 'cat', 'type', 'producttype', 'itemtype', 'famille']],
    ['subcategory', 'Subcategory', ['subcategory', 'souscategorie', 'subcat', 'subtype', 'class', 'sousfamille']],
    ['brand', 'Brand', ['brand', 'marque', 'make', 'manufacturer']],
    ['model', 'Model', ['model', 'modele', 'modelno', 'modelnumber', 'mpn']],
    ['condition', 'Condition', ['condition', 'etat', 'grade']],
    ['unit', 'Unit', ['unit', 'unite', 'soldby', 'uom', 'vendupar']],
    ['packOf', 'Pack of', ['packof', 'lotde', 'paquetde'], 'num'],
    ['size', 'Size', ['size', 'format', 'taille', 'volume', 'contenance'], 'num'],
    ['sizeUnit', 'Size unit', ['sizeunit', 'weightunit', 'unitedetaille']],
    ['costUsd', 'Cost price (USD)', [], 'cost'],
    ['costBase', 'Cost price (FCFA)', [], 'cost'],
    ['priceMax', 'Selling price', ['sellingprice', 'targetsellprice', 'sellprice', 'normalsellingprice', 'normalprice', 'saleprice', 'salesprice', 'price', 'unitprice', 'retailprice', 'prixdevente', 'prixdeventevise', 'prixdeventenormal', 'prixnormal', 'prix', 'prixunitaire', 'pv'], 'price'],
    ['priceMin', 'Lowest price', ['lowestprice', 'lowestallowed', 'lowestpriceallowed', 'minimumprice', 'minprice', 'pricemin', 'lowprice', 'floorprice', 'prixminimum', 'prixmini', 'prixmin', 'prixleplusbas'], 'price'],
    ['priceHigh', 'Highest price', ['highestprice', 'highestallowed', 'highestpriceallowed', 'maximumprice', 'maxprice', 'pricemax', 'highprice', 'prixmaximum', 'prixmaxi', 'prixmax', 'prixleplushaut'], 'price'],
    ['priceWholesale', 'Wholesale price', ['wholesaleprice', 'wholesale', 'bulkprice', 'resellerprice', 'prixdegros', 'prixgros'], 'price'],
    ['lowStock', 'Low stock level', ['lowstocklevel', 'lowstock', 'lowstockat', 'reorderlevel', 'reorderpoint', 'minstock', 'minimumstock', 'seuildalerte', 'seuildestockbas', 'stockminimum', 'alertlevel'], 'num'],
    ['moq', 'MOQ', ['moq', 'minorder', 'minimumorder', 'minorderqty', 'minimumorderquantity'], 'num'],
    ['supplier', 'Supplier', ['supplier', 'usualsupplier', 'primarysupplier', 'vendor', 'seller', 'fournisseur']],
    ['barcode', 'Barcode', ['barcode', 'codebarres', 'codebarre', 'upc', 'ean', 'gtin', 'upccode']],
    ['notes', 'Notes', ['notes', 'note', 'comments', 'comment', 'remarks', 'remark', 'remarques', 'remarque', 'observations']],
    ['archived', 'Archived', ['archived', 'archive']],
  ];
  const LABEL = Object.fromEntries(COLS.map((c) => [c[0], c[1]]));
  const txt = (v) => String(v ?? '').trim();
  const low = (v) => txt(v).toLowerCase().replace(/\s+/g, ' ');
  const norm = (v) => txt(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  /** a column name, every way to read it: "LOWEST price now⏎Prix MINIMUM" → each language, with and without its (…) */
  function names(h, en) {
    const out = []; const add = (s) => { const n = norm(s); if (n && !out.includes(n)) out.push(n); };
    const all = txt(h); if (en) add(en(all)); add(all); add(all.replace(/\([^)]*\)/g, '')); if (!isCost(all)) { const c = all.replace(/\b(XAF|XOF|FCFA|CFA|USD)\b/g, ' '); add(c); if (en) add(en(c.trim().replace(/\s+/g, ' '))); }
    all.split(/\n|\s\/\s|\s\|\s/).forEach((p) => { if (en) add(en(p.trim())); add(p); add(p.replace(/\([^)]*\)/g, '')); });
    return out;
  }
  const isCost = (h) => /cost|co[uû]t|buying|purchase price|prix d.?achat/i.test(h) && !/total|ship|freight|value|valeur|ext/i.test(h);

  /** the row with the column names: the one (of the first 25) with the most known names */
  function headerRow(rows, en) {
    let best = { hr: -1, score: 0 };
    for (let i = 0; i < Math.min(25, rows.length); i++) {
      const got = new Set(); (rows[i] || []).forEach((c) => {
        if (typeof c !== 'string' || !txt(c) || txt(c).length > 120) return; const n = names(c, en);
        const t = COLS.find((f) => f[2].some((x) => n.includes(x))); if (t) got.add(t[0]); else if (/price|prix/i.test(c) || isCost(c)) got.add('p:' + n[0]);
      });
      if (got.size > best.score) best = { hr: i, score: got.size };
    }
    return best;
  }
  /** which column of the file holds each detail: { map: {key: column}, why: {key: note} } */
  function autoMap(rows, hr, en, cur) { // cur: the business's own currency, as written (["XAF", "FCFA"])
    const head = (rows[hr] || []).map(txt); const N = head.map((h) => (h ? names(h, en) : [])); const map = {}, why = {}; const used = new Set();
    const vals = (c) => rows.slice(hr + 1, hr + 400).map((r) => (r || [])[c]).filter((v) => txt(v) !== '');
    const numeric = (c) => { const v = vals(c); return !v.length || v.filter((x) => amount(x).v !== null).length >= v.length * 0.6; };
    const put = (k, c, w) => { map[k] = c; used.add(c); if (w) why[k] = w; };
    head.forEach((h, c) => { // costs first: "Cost price" is not a selling price. In dollars or in francs?
      if (!h || !isCost(h) || !numeric(c)) return;
      const usd = /usd|\$|dollar/i.test(h), base = /xaf|fcfa|cfa\b/i.test(h) || (cur || []).some((x) => x && h.toLowerCase().includes(String(x).toLowerCase())); let k = usd ? 'costUsd' : base ? 'costBase' : '';
      let w = ''; if (!k) { const v = vals(c).map((x) => amount(x, true).v).filter((x) => x > 0).sort((a, b) => a - b); k = v.length && v[v.length >> 1] >= 1000 ? 'costBase' : 'costUsd'; w = 'Currency guessed from the amounts: please check'; }
      if (map[k] === undefined && !/last paid/i.test(h)) put(k, c, w);
    });
    COLS.forEach(([k, , list, kind]) => {
      if (map[k] !== undefined) return; let hit = null;
      N.forEach((n, c) => { if (used.has(c) || (isCost(head[c]) && kind)) return; n.forEach((x) => { const r = list.indexOf(x); if (r >= 0 && (!hit || r < hit.r) && (kind !== 'price' || numeric(c))) hit = { r, c }; }); });
      if (hit) put(k, hit.c);
    });
    const loose = [['priceMin', /(low|min).*(price|prix)|(price|prix).*(low|min|bas)/], ['priceHigh', /(high|max).*(price|prix)|(price|prix).*(high|max|haut)/], ['priceWholesale', /(whole|bulk|gros).*(price|prix)|(price|prix).*(whole|bulk|gros)/],
      ['lowStock', /lowstock|reorder|seuil/], ['name', /product|descr|item|article|designation/], ['supplier', /supplier|vendor|fournisseur/], ['barcode', /barcode|codebarre|upc/], ['priceMax', /price|prix/]];
    loose.forEach(([k, re]) => {
      if (map[k] !== undefined) return; const kind = (COLS.find((c) => c[0] === k) || [])[3];
      const c = N.findIndex((n, i) => n.length && !used.has(i) && !isCost(head[i]) && n.some((x) => re.test(x)) && !(k === 'name' && /code|\bid\b|\bno\b|type|shown|affich/i.test(head[i])) && !(kind === 'price' && /tier|regular|shelf|msrp|total|average|moyen|date/i.test(head[i])) && (!kind || numeric(i)));
      if (c >= 0) put(k, c);
    });
    return { map, why };
  }
  /** the tab to read: the one whose column names match best */
  function pickSheet(list, en, cur) { // list: [{name, rows}]
    let best = null;
    list.forEach((s) => { if (!s.rows.length) return; const h = headerRow(s.rows, en); const pref = /product|produit|item|article|price|prix|catalog/i.test(s.name) ? 0.5 : 0; if (!best || h.score + pref > best.score) best = { sheet: s.name, rows: s.rows, hr: Math.max(0, h.hr), score: h.score + pref }; });
    return best ? Object.assign(best, autoMap(best.rows, best.hr, en, cur)) : null;
  }

  /** an amount as people type it: 12500 · "12 500 FCFA" · "12,500" · "$9.98" · "9,98". → { v: number or null, bad: true when it cannot be read } */
  function amount(x, dec) { // dec: dollars, where "1.250" is a decimal
    if (typeof x === 'number') return isFinite(x) ? { v: x } : { v: null, bad: true };
    let s = txt(x); if (!s || /^(-+|—|n\/?a|none|nil|tbd|\?+)$/i.test(s)) return { v: null };
    s = s.replace(/^[A-Z]{3}\s+|\s*[A-Z]{3}$/, '').replace(/fcfa|cfa|xaf|usd|us\$|\$|€|frs?\b|f\b/gi, '').trim().replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, '$1').trim();
    if (!/^-?[\d.,]*\d[.,]?$/.test(s)) return { v: null, bad: true };
    s = s.replace(/[.,]$/, ''); const d = s.lastIndexOf('.'), c = s.lastIndexOf(',');
    if (d >= 0 && c >= 0) s = d > c ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
    else if (d >= 0 || c >= 0) { const ch = d >= 0 ? '.' : ','; const p = s.split(ch); s = p.length > 2 || (p[1].length === 3 && !/^-?0?$/.test(p[0]) && !(dec && ch === '.')) ? p.join('') : p.join('.'); }
    const v = Number(s); return isFinite(v) ? { v } : { v: null, bad: true };
  }
  const cleanCode = (v) => txt(v).toUpperCase().replace(/[\s-]+/g, ''); // the server's rule: no spaces or "-" in a Product ID
  const condOf = (v) => { const c = low(v); return !c ? '' : /open|box|ouvert/.test(c) ? 'Open box' : /refurb|recondition/.test(c) ? 'Refurbished' : /damag|part|salvage|endommag|pi[eè]ce/.test(c) ? 'Damaged / Parts' : /used|return|occasion|usag/.test(c) ? 'Used' : /new|neuf|nouveau/.test(c) ? 'New' : ''; };
  const UNIT = { each: 'piece', ea: 'piece', pc: 'piece', pcs: 'piece', pce: 'piece', pieces: 'piece', 'pièce': 'piece', 'pièces': 'piece', units: 'unit', 'unité': 'unit', pk: 'pack', pkt: 'packet', paquet: 'packet', bx: 'box', 'boîte': 'box', btl: 'bottle', bouteille: 'bottle', sac: 'bag', ltr: 'litre', liter: 'litre', l: 'litre', kgs: 'kg', lbs: 'lb' };
  const SIZEU = { kgs: 'kg', gr: 'g', grams: 'g', lbs: 'lb', ounce: 'oz', liter: 'L', litre: 'L', litres: 'L', l: 'L', ltr: 'L', ml: 'mL', gallon: 'gal', floz: 'fl oz' };
  const sizeUnitOf = (v) => { const t = txt(v); if (KC.SIZE_UNITS[t]) return t; const n = t.toLowerCase().replace(/[^a-z]/g, ''); return SIZEU[n] || Object.keys(KC.SIZE_UNITS).find((k) => k.toLowerCase() === t.toLowerCase()) || ''; };

  /** the file's rows, read: [{row (as Excel numbers it, less the sheet's first row), code, name, …, notes_: [what could not be read]}] */
  function read(rows, hr, map) {
    const out = []; let blank = 0; const su = map.size === undefined ? '' : sizeUnitOf((txt((rows[hr] || [])[map.size]).match(/\(([^)]{1,8})\)/) || [])[1]); // "Volume (ml)"
    for (let i = hr + 1; i < rows.length; i++) {
      const r = rows[i] || []; if (!r.some((c) => txt(c) !== '')) continue;
      const get = (k) => (map[k] === undefined ? '' : r[map[k]]); const o = { row: i, warn: [] };
      COLS.forEach(([k, label, , kind]) => {
        const v = get(k); if (txt(v) === '') return;
        if (k === 'size') { const m = txt(v).match(/^([\d.,]+)\s*([a-z][a-z .()]*)?$/i); const a = m ? amount(m[1], true) : { v: null }; if (a.v > 0) { o.size = a.v; const u = (m[2] && sizeUnitOf(m[2])) || su; if (u) o.sizeUnit = u; } else o.warn.push([label, txt(v)]); return; }
        if (kind) { const a = amount(v, k === 'costUsd'); if (a.bad) o.warn.push([label, txt(v)]); else if (a.v !== null && (kind === 'num' || a.v !== 0)) o[k] = a.v; return; }
        o[k] = txt(v).replace(/[ \t]+/g, ' ');
      });
      if (!o.name && !o.code) { blank++; continue; } // notes, empty lines
      if (o.name && /^(grand |sub-?)?totals?$|^totaux$/i.test(o.name)) { blank++; continue; }
      out.push(o);
    }
    // the same name as a single and as a pack ("Crest", "Crest" · pack of 5): the pack is called "Crest x5"
    const by = new Map(); out.forEach((o) => { if (o.name && !o.code) { const n = low(o.name); by.set(n, (by.get(n) || new Set()).add(Math.max(1, o.packOf || 1))); } });
    out.forEach((o) => { if (o.name && !o.code && o.packOf > 1 && by.get(low(o.name)).size > 1) o.name += ' x' + o.packOf; });
    return { items: out, blank };
  }
  const sameName = (a, b) => low(a) === low(b);

  /** what the file would do, row by row. o: { existing: 'update' | 'skip', rename, cost (may see and set costs and prices), rate (FCFA for $1),
   *  units: [names], cats: {category: [subcategories]}, used: (id) => bought or sold already,
   *  en, tr: words to English / to the language of the screen (an Excel downloaded in French has its categories in French) }
   *  → { rows: [{ row, status: new | change | same | skip | bad, why, notes, item, product, next, changes }], n: counts, newCats } */
  function plan(items, products, o) {
    o = Object.assign({ existing: 'update', cost: true, rate: 0, units: [], cats: {}, used: () => false }, o);
    const inTr = (a) => (o.tr ? o.tr(txt(a)) : txt(a)); const same2 = (a, b) => low(a) === low(b) || low(inTr(a)) === low(b); // b from the file, a from the app: the same word, in either language
    const byCode = new Map(), byName = new Map(), byBar = new Map();
    products.forEach((p) => { if (p.code) byCode.set(cleanCode(p.code), p); [...new Set([low(p.name), low(inTr(p.name))])].forEach((n) => { if (!byName.has(n)) byName.set(n, []); byName.get(n).push(p); }); if (p.barcode) byBar.set(txt(p.barcode), p.id); });
    const cats = Object.keys(o.cats); const newCats = new Map();
    const catOf = (v) => { const f = (x) => cats.find((c) => low(c) === low(x)) || cats.find((c) => same2(c, x)); return f(v) || (o.en && f(o.en(v))) || v.split(/\s*\/\s*/).map((x) => f(x) || (o.en && f(o.en(x)))).find(Boolean) || [...newCats.keys()].find((c) => low(c) === low(v)) || v; };
    const seen = new Map(); const rows = [];
    let top = products.reduce((a, p) => Math.max(a, KC.codeNum(p.code)), 0); items.forEach((it) => { top = Math.max(top, KC.codeNum(cleanCode(it.code))); }); // new IDs start after every ID of the list and of the file
    items.forEach((it) => {
      const R = { row: it.row, item: it, notes: it.warn.map(([l, v]) => ['not read', l, v]), changes: [] }; rows.push(R);
      const end = (status, ...why) => { R.status = status; R.why = why; return R; };
      const code = cleanCode(it.code); if (code.length > 24) return end('bad', 'long id');
      const cond = condOf(it.condition); let p = code ? byCode.get(code) : null; R.product = p || null;
      if (p && it.name && !same2(p.name, it.name) && !o.rename) return end('bad', 'other name', p.name);
      if (!p) {
        if (!it.name) return end('bad', 'unknown id');
        let same = byName.get(low(it.name)) || []; if (cond) same = same.filter((q) => (q.condition || 'New') === cond); // the same name, another condition: another product
        if (same.length > 1) { const live = same.filter((q) => !q.archived); if (live.length === 1) same = live; }
        if (same.length > 1) return end('bad', 'two names');
        p = same[0] || null; R.product = p;
        if (p && code && cleanCode(p.code) !== code) R.notes.push(['keeps id', p.code]);
      }
      const keys = p ? ['id:' + p.id] : [code ? 'code:' + code : '', 'name:' + low(it.name) + '|' + (cond || 'New')].filter(Boolean);
      const dup = keys.map((k, i) => { const s = seen.get(k); return s && !(i === 1 && s.code) ? s : null; }).find(Boolean); if (dup) return end('bad', 'twice', dup.row); // two IDs with one name: two products
      keys.forEach((k) => { if (!seen.has(k)) seen.set(k, { row: it.row, code: !!code }); });
      if (p && o.existing === 'skip') return end('skip', 'have');

      const v = {}; const set = (k, x) => { if (x !== undefined && x !== '' && x !== null) v[k] = x; };
      if (it.name) set('name', p && same2(p.name, it.name) ? p.name : it.name);
      if (it.category) set('category', catOf(it.category));
      const cat = v.category || (p && p.category) || ''; if (it.subcategory) set('subcategory', (o.cats[cat] || []).concat(newCats.get(cat) || []).find((s) => same2(s, it.subcategory)) || (p && same2(p.subcategory, it.subcategory) ? p.subcategory : it.subcategory));
      ['brand', 'model', 'supplier', 'notes'].forEach((k) => set(k, it[k])); set('condition', cond);
      if (it.barcode) { const own = byBar.get(it.barcode); if (own !== undefined && own !== (p && p.id)) R.notes.push(['barcode', it.barcode]); else { set('barcode', it.barcode); byBar.set(it.barcode, p ? p.id : R); } }
      let unit = it.unit || '', su = it.sizeUnit ? sizeUnitOf(it.sizeUnit) : '';
      if (unit && it.size && !su && sizeUnitOf(unit)) { su = sizeUnitOf(unit); unit = ''; } // "Size 5 · Unit kg": the unit of its size
      if (it.size) { set('size', it.size); set('sizeUnit', su); }
      if (unit) {
        const u = low(unit), en = o.en ? low(o.en(unit)) : u; const k = o.units.find((x) => low(x) === u || low(x) === en) || UNIT[u] || KC.SELL_UNITS.find((x) => x === u || x === en);
        if (!k) R.notes.push(['unit', unit]); else if (p && k !== (p.unit || 'piece') && o.used(p.id)) R.notes.push(['unit kept', p.unit || 'piece']); else set('unit', k);
      }
      ['lowStock', 'moq'].forEach((k) => { if (it[k] !== undefined) { if (it[k] < 0) R.notes.push(['not read', LABEL[k], String(it[k])]); else v[k] = it[k]; } });
      if (it.archived) { if (/^(y|yes|oui|o|true|vrai|1|x)$/i.test(it.archived)) v.archived = true; else if (/^(n|no|non|false|faux|0)$/i.test(it.archived)) v.archived = false; }
      if (o.cost) {
        if (['costUsd', 'costBase', 'priceMax', 'priceMin', 'priceHigh', 'priceWholesale'].some((k) => it[k] < 0)) return end('bad', 'negative');
        if (it.costUsd) v.costUsd = it.costUsd; else if (it.costBase) { if (o.rate > 0) v.costUsd = Math.round(it.costBase / o.rate * 100) / 100; else R.notes.push(['no rate']); }
        ['priceMax', 'priceMin', 'priceHigh', 'priceWholesale'].forEach((k) => { if (it[k]) v[k] = Math.round(it[k] * 100) / 100; }); const given = ['priceMax', 'priceMin', 'priceHigh', 'priceWholesale'].some((k) => v[k]);
        const was = p ? KC.num(p.priceMax) : 0; const lo = v.priceMin || (p && KC.num(p.priceMin)) || 0, hi = v.priceHigh || (p && KC.num(p.priceHigh)) || 0, ws = v.priceWholesale || (p && KC.num(p.priceWholesale)) || 0;
        if (!v.priceMax && v.priceHigh && !(was && was >= lo && was <= hi)) { v.priceMax = v.priceHigh; R.notes.push(['from high']); } // a list with only lowest and highest: sell at the highest, down to the lowest
        const mx = v.priceMax || was;
        if (given && lo && hi && lo > hi) return end('bad', 'low over high', lo, hi);
        if (given && mx && lo > mx) return end('bad', 'low over price', lo, mx);
        if (given && mx && hi && hi < mx) return end('bad', 'high under price', hi, mx);
        if (given && mx && ws > mx) return end('bad', 'wholesale over price', ws, mx);
      } else if (['costUsd', 'costBase', 'priceMax', 'priceMin', 'priceHigh', 'priceWholesale'].some((k) => it[k])) R.notes.push(['no right']);

      const addCat = () => { if (!v.category) return; const c = v.category; const known = cats.includes(c); if (!known && !newCats.has(c)) newCats.set(c, []); const s = v.subcategory; if (s && !(o.cats[c] || []).includes(s)) { if (!newCats.has(c)) newCats.set(c, []); if (!newCats.get(c).includes(s)) newCats.get(c).push(s); } };
      if (!p) {
        R.next = Object.assign({ unit: 'piece', category: cats.includes('Other') ? 'Other' : cats[0] || 'Other', subcategory: '', condition: 'New', markup: null, minMarkup: null, priceMax: null, priceMin: null, barcode: '', size: null, packs: [] }, v, { code });
        addCat(); return end('new');
      }
      R.changes = Object.keys(v).filter((k) => { const a = p[k], b = v[k]; if (typeof b === 'number') return a === null || a === undefined || a === '' || KC.num(a) !== b; if (typeof b === 'boolean') return !!a !== b; return txt(a) !== b && inTr(a) !== b && !(k === 'unit' && !a && b === 'piece') && !(k === 'condition' && !a && b === 'New'); }).map((k) => ({ k, from: p[k], to: v[k] }));
      if (!R.changes.length) return end('same');
      R.next = Object.assign({}, p, Object.fromEntries(R.changes.map((c) => [c.k, c.to]))); addCat(); return end('change');
    });
    rows.forEach((R) => { if (R.status === 'new' && !R.next.code) R.next.code = KC.nextCode([{ code: 'P' + top++ }]); });
    const n = { new: 0, change: 0, same: 0, skip: 0, bad: 0 }; rows.forEach((R) => n[R.status]++);
    return { rows, n, newCats: Object.fromEntries(newCats), have: rows.filter((R) => R.product).length, renames: rows.filter((R) => R.product && R.item.name && R.item.code && cleanCode(R.product.code) === cleanCode(R.item.code) && !same2(R.product.name, R.item.name)).length };
  }
  const api = { COLS, LABEL, MAX_ROWS, headerRow, autoMap, pickSheet, amount, read, plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ProductImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
