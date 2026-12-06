/* Aahsso — English / French.
   The app is written in English. In French, every piece of text the app puts on screen (text, placeholders, tooltips,
   labels read aloud, the phone-table labels, WhatsApp links) is swapped for its French version from fr.js, as it appears.
   Text that never reaches the screen goes through tr() at the source: PDFs, Excel, the clipboard, the flyer canvas, alerts.
   How a piece of text is matched (in this order):
     1. the exact sentence;                                   "Sales today"
     2. a pattern with values in it;                          "Show {0} more"  ← "Show 3 more"
     3. its parts around · — : and brackets;                  "7 receipts · profit 151,539"
     4. the longest known start, then the rest.               "Expected profit (30%)"
   People's own data (names, notes, what they type) is never changed: inputs are skipped, and so is anything inside
   translate="no" or .notr. */
(function () {
  const KEY = 'aahsso-lang';
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) || ((navigator.language || '').toLowerCase().startsWith('fr') ? 'fr' : 'en'); } catch (e) { }
  if (lang !== 'fr') lang = 'en';
  window.LANG = lang;
  document.documentElement.lang = lang;
  /** switch language: remembered on this phone, then the page reloads in the new language */
  window.setLang = (l) => { try { localStorage.setItem(KEY, l === 'fr' ? 'fr' : 'en'); } catch (e) { } location.reload(); };
  window.tr = (s) => s; window.trLines = (s) => s; window.untr = (s) => s;
  /** the EN | FR switch (never translated itself) */
  window.langSwitch = (cls) => '<div class="lang-sw notr ' + (cls || '') + '" role="group" aria-label="' + (lang === 'fr' ? 'Langue' : 'Language') + '">' +
    [['en', 'EN', 'English'], ['fr', 'FR', 'Français']].map(([k, t, n]) => '<button type="button" data-lang="' + k + '" class="' + (k === lang ? 'on' : '') + '" aria-pressed="' + (k === lang) + '" title="' + n + '">' + t + '</button>').join('') + '</div>';
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-lang]'); if (b && b.dataset.lang !== lang) { e.preventDefault(); window.setLang(b.dataset.lang); } });
  if (lang !== 'fr') return;
  // the French words load before the app (document.write keeps the order; the file is in the offline cache)
  const me = document.currentScript && document.currentScript.src; // fr.js sits next to this file
  document.write('<script src="' + (me ? me.replace(/i18n\.js(\?.*)?$/, 'fr.js') : 'fr.js') + '"><\/script>');
})();

/* everything below runs once fr.js has loaded (see the bottom of fr.js) */
function i18nStart(DICT) {
  const D = new Map(); const REV = new Map();
  for (const k in DICT) { const v = DICT[k]; if (typeof v === 'string' && v && v !== k) { D.set(k, v); if (!REV.has(v)) REV.set(v, k); } }
  const norm = (s) => s.replace(/[\s  ]+/g, ' ').trim();
  /* ---- patterns: keys with {0}, {1} … ---- */
  const T = []; const TI = new Map(); // first word of the pattern → patterns
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordsOf = (s) => (s.match(/[A-Za-zÀ-ÿ]{2,}/g) || []);
  for (const [k, v] of D) {
    if (!/\{\d+\}/.test(k)) continue;
    const lit = k.replace(/\{\d+\}/g, '');
    if (!/[A-Za-z]{4}/.test(lit) || lit.replace(/[^A-Za-z]/g, '').length < 6) continue; // "{0} from {1}" would rewrite people's own text
    // a value glued to a word ("item{1}" = item / items) may be empty
    const bits = k.split(/(\{\d+\})/); const order = []; const glued = new Set();
    const src = '^' + bits.map((p, i) => { const m = p.match(/^\{(\d+)\}$/); if (m) { order.push(+m[1]); if (/[A-Za-z]$/.test(bits[i - 1] || '')) { glued.add(+m[1]); return '(.*?)'; } return '(.+?)'; } return reEsc(p).replace(/ /g, '\\s+'); }).join('') + '$';
    let re; try { re = new RegExp(src); } catch (e) { continue; }
    const t = { re, order, glued, v, n: lit.length }; T.push(t);
    const w = wordsOf(lit)[0]; if (!w) continue; const key = w.toLowerCase();
    if (!TI.has(key)) TI.set(key, []); TI.get(key).push(t);
  }
  TI.forEach((l) => l.sort((a, b) => b.n - a.n));
  // an optional piece glued to a sentence: " across all locations", ", pay"
  const glue = (x) => { const w = D.get(norm(x)); if (w !== undefined) return x.match(/^\s*/)[0] + w; const m = x.match(/^([\s,;·—–-]*)([\s\S]*)$/); const v = m[2] && (D.get(norm(m[2])) ?? D.get(norm(m[2]).toLowerCase())); return v !== undefined ? m[1] + v : x; };
  const byPattern = (s) => {
    const seen = new Set();
    const keys = []; // "losses" also finds the pattern "loss{1}", "categories" finds "categor{1}"
    for (const w0 of wordsOf(s).slice(0, 4)) { const w = w0.toLowerCase(); keys.push(w, w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ies$/, ''), w.replace(/ies$/, 'y')); }
    for (const w of [...new Set(keys)]) {
      const l = TI.get(w); if (!l) continue;
      for (const t of l) {
        if (seen.has(t)) continue; seen.add(t);
        const m = s.match(t.re); if (!m) continue;
        // an English plural ending glued to a word (item{1}, categor{1}) becomes the French one: "" or "s"
        const vals = {}; t.order.forEach((idx, i) => { const x = m[i + 1]; vals[idx] = t.glued.has(idx) ? (/^(s|es|ies)$/.test(x) ? 's' : /^(y|)$/.test(x) ? '' : glue(x)) : D.get(norm(x)) ?? core(norm(x), 3) ?? x; });
        return t.v.replace(/\{(\d+)\}/g, (_, d) => (vals[d] !== undefined ? vals[d] : ''));
      }
    }
    return null;
  };
  /* ---- one piece of text ---- */
  const cache = new Map();
  const NUM = /[−-]?\d+(?:[.,\u202f\u00a0 ]\d{3})*(?:[.,]\d+)?/g;
  const VALUE = (x) => !/[A-Za-z]{2}/.test(x.replace(/\b(FCFA|XAF|USD|EUR|CFA|kg|g|ml|cl|L|mm|cm|m|km|h|min|MoMo|MTN|OM|S-\w+|[A-Z]{1,4}-\w+)\b/g, ''));
  const DATE = /^\d{1,2}\s+[a-zéû]{3,5}\.?(\s+\d{4})?(\s+\d{1,2}:\d{2})?$/; // "25 nov. 2026" (already French)
  const exact = (q) => { let c = D.get(q); if (c !== undefined) return c; const p = q.match(PUNCT); if (!p || !p[2]) return null; c = D.get(p[2]); if (c !== undefined) return p[1] + c + p[3]; c = p[3] ? D.get(q.slice(0, q.length - p[3].length)) : undefined; return c !== undefined ? c + p[3] : null; };
  const PUNCT = /^([\s"'“”‘’(\[«*•✓✔→←↑↓▸›»+\-–—·:.;,]*)([\s\S]*?)([\s"'“”‘’)\].,:;!?…*»%·]*)$/;
  function core(s, depth) {
    if (!s || !/[A-Za-z]{2}/.test(s)) return null;
    let x = D.get(s); if (x !== undefined) return x;
    // the same sentence with other numbers: "7 receipts · 13 items" ↔ "{0} receipts · {1} items"
    if (/\d/.test(s)) { const nums = []; const k = s.replace(NUM, (m) => '{' + (nums.push(m) - 1) + '}'); const v = D.get(k); if (v !== undefined) return v.replace(/\{(\d+)\}/g, (_, d) => (nums[d] !== undefined ? nums[d] : '')); }
    const p = s.match(PUNCT); const bare = p && (p[1] || p[3]) && p[2] && p[2] !== s;
    if (bare) { // exact words win over patterns: try without the leading marks, without the trailing ones, then without both
      const a = s.slice(p[1].length), z = s.slice(0, s.length - p[3].length);
      let c = p[1] ? D.get(a) : undefined; if (c !== undefined) return p[1] + c;
      c = p[3] ? D.get(z) : undefined; if (c !== undefined) return c + p[3];
      c = D.get(p[2]); if (c !== undefined) return p[1] + c + p[3];
    }
    // "25 nov. · collected from supplier:" — when every part around a · is known word for word, that beats a loose pattern
    if (depth < 3 && /\s[·—|]\s/.test(s)) {
      const segs = s.split(/(\s+[·—|]\s+)/); let ok = true, any = false;
      const out = segs.map((q, i) => { if (i % 2 || !ok) return q; const c = exact(q); if (c != null) { any = true; return c; } if (!VALUE(q) && !DATE.test(q)) ok = false; return q; });
      if (ok && any) return out.join('');
    }
    x = byPattern(s); if (x !== null) return x;
    if (bare) { const c = byPattern(p[2]); if (c != null) return p[1] + c + p[3]; }
    if (depth > 2) return null;
    // parts around separators
    const parts = s.split(/(\s+[·—–|/]\s+|:\s+|\s+\(|\)\s*|\s*→\s*)/);
    if (parts.length > 1) {
      let any = false;
      const out = parts.map((q, i) => { if (i % 2 || !q) return q; const c = core(q.trim(), depth + 1); if (c != null) { any = true; return q.replace(q.trim(), c); } return q; });
      if (any) return out.join('');
    }
    // the longest known start (or end), when the rest is known too or is only numbers / values
    const ws = [...s.matchAll(/\s+/g)].map((m) => m.index);
    for (let i = ws.length - 1; i >= 0; i--) {
      const a = s.slice(0, ws[i]); const b = s.slice(ws[i]);
      const c = D.get(a) ?? (a.length > 3 ? D.get(a.replace(/[:.,]$/, '')) : undefined);
      if (c !== undefined && a.length >= 3) { const r = core(b.trim(), depth + 1); if (r == null && !VALUE(b)) continue; return (a.endsWith(':') && !c.endsWith(':') ? c + ' :' : c) + b.replace(b.trim(), r != null ? r : b.trim()); }
    }
    for (let i = 0; i < ws.length; i++) {
      const b = s.slice(ws[i]).trim(); const c = D.get(b);
      if (c !== undefined && b.length >= 4) { const a = s.slice(0, ws[i]); const r = core(a, depth + 1); if (r == null && !VALUE(a)) continue; return (r != null ? r : a) + ' ' + c; }
    }
    return null;
  }
  /** French for a piece of English text (unknown text comes back as it is) */
  function tr(s) {
    if (typeof s !== 'string' || !s) return s;
    const hit = cache.get(s); if (hit !== undefined) return hit;
    const lead = s.match(/^\s*/)[0]; const tail = s.slice(lead.length).match(/\s*$/)[0]; const body = norm(s);
    const c = core(body, 0); const out = c == null ? s : lead + c + tail;
    if (cache.size > 20000) cache.clear(); cache.set(s, out);
    return out;
  }
  /** many lines (a WhatsApp message, a receipt as text) */
  const trLines = (s) => (typeof s === 'string' ? s.split('\n').map((l) => tr(l)).join('\n') : s);
  /** an English column name back from its French (Excel files people send back to us) */
  const untr = (s) => (typeof s === 'string' ? REV.get(norm(s)) || s : s);
  window.tr = tr; window.trLines = trLines; window.untr = untr;

  /* ---- the page: translate what appears ---- */
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-tip', 'label'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT']);
  const holder = (el) => { const v = el.getAttribute('placeholder'); if (v) { const f = tr(v); if (f !== v) el.setAttribute('placeholder', f); } };
  const skipEl = (el) => !el || SKIP.has(el.nodeName) || el.isContentEditable || (el.closest && el.closest('[translate="no"],.notr'));
  const done = new WeakMap(); // text node → the French we put there (so we never translate twice)
  function doText(n) {
    const v = n.nodeValue; if (!v || done.get(n) === v || !/[A-Za-z]{2}/.test(v)) return;
    const p = n.parentNode; if (!p || skipEl(p)) return;
    const f = tr(v); done.set(n, f); if (f !== v) n.nodeValue = f;
  }
  function doEl(el) {
    // phone table labels: the stylesheet matches the English data-l, so the French goes in data-lt (shown instead)
    const dl = el.getAttribute('data-l'); if (dl && /[A-Za-z]{2}/.test(dl)) { const f = tr(dl); if (f !== dl) { if (el.getAttribute('data-lt') !== f) el.setAttribute('data-lt', f); } }
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v && /[A-Za-z]{2}/.test(v)) { const f = tr(v); if (f !== v) el.setAttribute(a, f); } }
    if (el.nodeName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) && el.value) { const f = tr(el.value); if (f !== el.value) el.value = f; }
    if (el.nodeName === 'A') { const h = el.getAttribute('href'); if (h && /^(https:\/\/wa\.me\/|https:\/\/api\.whatsapp\.com\/|whatsapp:|mailto:|sms:)/.test(h) && /[?&](text|body)=/.test(h) && el.__trh !== h) { const nh = h.replace(/([?&](?:text|body)=)([^&]*)/, (m, k, t) => { try { return k + encodeURIComponent(trLines(decodeURIComponent(t))); } catch (e) { return m; } }); el.__trh = nh; if (nh !== h) el.setAttribute('href', nh); } }
  }
  function walk(root) {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType === 1 && root.nodeName === 'TEXTAREA') return holder(root);
    if (root.nodeType !== 1 || skipEl(root)) return;
    doEl(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeType === 1 && n.nodeName === 'TEXTAREA' ? (holder(n), NodeFilter.FILTER_REJECT) : n.nodeType === 1 && (SKIP.has(n.nodeName) || n.getAttribute('translate') === 'no' || n.classList.contains('notr')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    let n; while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
  }
  const mo = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes' && m.target.nodeType === 1) { if (m.target.nodeName === 'TEXTAREA') holder(m.target); else if (!skipEl(m.target)) doEl(m.target); }
    }
  });
  const start = () => { walk(document.body); mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat(['href', 'value', 'data-l']) }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  /* ---- text that never reaches the page ---- */
  const td = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
  if (td && td.set) Object.defineProperty(document, 'title', { configurable: true, get() { return td.get.call(this); }, set(v) { td.set.call(this, tr(v)); } });
  document.addEventListener('DOMContentLoaded', () => { document.title = document.title; });
  ['alert', 'confirm', 'prompt'].forEach((k) => { const o = window[k]; if (o) window[k] = function (m, ...r) { return o.call(window, trLines(String(m ?? '')), ...r); }; });
  if (navigator.clipboard && navigator.clipboard.writeText) { const o = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = (t) => o(trLines(t)); }
  if (navigator.share) { const o = navigator.share.bind(navigator); navigator.share = (d) => o(Object.assign({}, d, d && d.title ? { title: tr(d.title) } : {}, d && d.text ? { text: trLines(d.text) } : {})); }
  if (window.CanvasRenderingContext2D) { const C = CanvasRenderingContext2D.prototype; ['fillText', 'strokeText'].forEach((k) => { const o = C[k]; C[k] = function (t, ...r) { return o.call(this, typeof t === 'string' ? tr(t) : t, ...r); }; }); const mt = C.measureText; C.measureText = function (t) { return mt.call(this, typeof t === 'string' ? tr(t) : t); }; }
  // libraries that load later: PDFs and Excel
  const patchLibs = () => {
    const J = window.jspdf && window.jspdf.jsPDF;
    if (J && !J.__tr) { // every new PDF: its text in French
      const fix = (doc) => {
        ['text', 'splitTextToSize', 'getTextWidth', 'getStringUnitWidth'].forEach((k) => { const o = doc[k]; if (typeof o !== 'function') return; doc[k] = function (t, ...r) { return o.call(this, Array.isArray(t) ? t.map((x) => (typeof x === 'string' ? tr(x) : x)) : typeof t === 'string' ? (k === 'text' || k === 'splitTextToSize' ? trLines(t) : tr(t)) : t, ...r); }; });
        return doc;
      };
      const W = function (...a) { return fix(new J(...a)); };
      Object.setPrototypeOf(W, J); W.prototype = J.prototype; W.API = J.API; W.__tr = 1;
      try { window.jspdf.jsPDF = W; } catch (e) { }
    }
    const X = window.XLSX && window.XLSX.utils;
    if (X && !X.__tr) {
      X.__tr = 1;
      const oj = X.json_to_sheet; X.json_to_sheet = function (rows, ...r) { return oj.call(this, (rows || []).map((o) => { const n = {}; for (const k in o) n[tr(k)] = typeof o[k] === 'string' ? tr(o[k]) : o[k]; return n; }), ...r); };
      const oa = X.aoa_to_sheet; X.aoa_to_sheet = function (a, ...r) { return oa.call(this, (a || []).map((row) => (row || []).map((c) => (typeof c === 'string' ? tr(c) : c))), ...r); };
      const ob = X.book_append_sheet; X.book_append_sheet = function (wb, ws, name, ...r) { return ob.call(this, wb, ws, typeof name === 'string' ? tr(name).slice(0, 31) : name, ...r); };
      // a French sheet people send back: its column names become English again for the importer
      const os = X.sheet_to_json; X.sheet_to_json = function (...a) { const rows = os.apply(this, a); return Array.isArray(rows) ? rows.map((o) => { if (!o || typeof o !== 'object' || Array.isArray(o)) return o; const n = {}; for (const k in o) n[untr(k)] = o[k]; return n; }) : rows; };
    }
    return window.jspdf && window.jspdf.jsPDF.__tr && X;
  };
  if (!patchLibs()) { window.addEventListener('load', patchLibs); let tries = 0; const iv = setInterval(() => { if (patchLibs() || ++tries > 60) clearInterval(iv); }, 1000); }
}
