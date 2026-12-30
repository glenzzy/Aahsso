/* The purchase template (Excel): one short sheet to fill, used by the app (Buy → Template) and by the public page
 * /purchase-template that a business sends to whoever does its buying. Kept here once so both give the same file.
 * Column names are the ones the importer reads (in English, or in French: the app reads them back). */
(function () {
  // what to fill, in the order of a line of New purchase in the app; Total, Line Tax and Line Total fill themselves
  const MAIN = ['Product ID', 'Description', 'Supplier', 'Date', 'Bought From', 'Receipt', 'Quantity', 'Pack Of', 'Weight (kg)', 'Price Each', 'Tax %', 'Total', 'Line Tax', 'Line Total'];
  // only when the person has it
  const MORE = ['Receipt Tax', 'Category', 'Condition', 'Barcode', 'Expiry Date', 'Notes'];
  const FROM = ['Store', 'Online', 'Auction', 'Black market', 'Individual', 'Local (Cameroon)']; // Bought From: one of these
  const HEAD = MAIN.concat(MORE);
  const WIDTH = { 'Product ID': 11, Receipt: 11, Date: 12, Supplier: 16, 'Bought From': 13, Description: 36, Quantity: 10, 'Price Each': 11, 'Tax %': 8, Total: 11, 'Line Tax': 10, 'Line Total': 11, 'Receipt Tax': 12, Category: 18, Condition: 12, 'Pack Of': 9, 'Weight (kg)': 11, Barcode: 15, 'Expiry Date': 12, Notes: 30, Column: 26, 'How to fill it': 110 };
  // the French of this file (the same words as fr.js, so the importer reads them back)
  const FR = {
    Purchases: 'Achats', 'How to fill': 'Comment remplir', Column: 'Colonne', 'How to fill it': 'Comment le remplir',
    'Product ID': 'ID produit', Receipt: 'Reçu', Date: 'Date', Supplier: 'Fournisseur', Description: 'Description', Quantity: 'Quantité', 'Price Each': 'Prix unitaire', 'Tax %': 'Taxe %', Total: 'Total',
    'Line Tax': 'Taxe de la ligne', 'Line Total': 'Total de la ligne', 'Receipt Tax': 'Taxe du reçu', Category: 'Catégorie', Condition: 'État', 'Pack Of': 'Paquet de', 'Weight (kg)': 'Poids (kg)',
    'Bought From': 'Acheté chez', Store: 'Magasin', Online: 'En ligne', Auction: 'Vente aux enchères', 'Black market': 'Marché noir', Individual: 'Particulier', 'Local (Cameroon)': 'Local (Cameroun)',
    Barcode: 'Code-barres', 'Expiry Date': "Date d'expiration", Notes: 'Notes', New: 'Nouveau', 'Open box': 'Boîte ouverte', 'Food & Snacks': 'Alimentation et snacks', Electronics: 'Électronique', Household: 'Entretien ménager',
  };
  const HOW = [
    ['One row per item', 'Rows with the same Receipt number are one receipt (one purchase), even when their Supplier or Date differ. No Receipt number: rows with the same Date and Supplier are one receipt.',
      'Une ligne par article', 'Les lignes avec le même numéro de Reçu forment un seul reçu (un achat), même si leur Fournisseur ou leur Date diffèrent. Sans numéro : les lignes avec la même Date et le même Fournisseur forment un reçu.'],
    ['Product ID, Description', 'The item\'s Product ID in the app (e.g. P0003) — then the Description can stay empty. A new item: leave Product ID empty and describe it; the app gives it the next ID.',
      'ID produit, Description', 'L\'ID produit de l\'article dans l\'application (ex. P0003) — la Description peut alors rester vide. Un nouvel article : laissez l\'ID produit vide et décrivez-le ; l\'application lui donne le prochain ID.'],
    ['Supplier, Date', 'Where and when this item was bought.', 'Fournisseur, Date', 'Où et quand cet article a été acheté.'],
    ['Bought From', 'How it was bought: Store, Online, Auction, Black market, Individual or Local (Cameroon). Empty = Store.',
      'Acheté chez', 'Comment il a été acheté : Magasin, En ligne, Vente aux enchères, Marché noir, Particulier ou Local (Cameroun). Vide = Magasin.'],
    ['Receipt', 'The receipt or invoice number this item is on.', 'Reçu', 'Le numéro du reçu ou de la facture de cet article.'],
    ['Quantity, Pack Of, Weight (kg), Price Each', 'How many; units in one (e.g. a carton of 24; empty = 1); the weight of one; the price of one, before tax.',
      'Quantité, Paquet de, Poids (kg), Prix unitaire', 'Combien ; les unités dans un (ex. un carton de 24 ; vide = 1) ; le poids d\'un seul ; le prix d\'un seul, hors taxe.'],
    ['Tax %', 'This item\'s tax rate (e.g. 8.25; 0 = no tax). Know the tax in money instead? Type it straight in Line Tax. One tax for the whole receipt? Leave both and type it once in Receipt Tax, on the receipt\'s first row.',
      'Taxe %', 'Le taux de taxe de cet article (ex. 19,25 ; 0 = sans taxe). Vous connaissez la taxe en argent ? Tapez-la directement dans Taxe de la ligne. Une seule taxe pour tout le reçu ? Laissez les deux et tapez-la une fois dans Taxe du reçu, sur la première ligne du reçu.'],
    ['Total, Line Tax, Line Total', 'Filled in for you: Total = Quantity × Price Each; Line Tax = its tax; Line Total = Total + Line Tax. The Line Totals of a receipt add up to what was paid.',
      'Total, Taxe de la ligne, Total de la ligne', 'Calculés pour vous : Total = Quantité × Prix unitaire ; Taxe de la ligne = sa taxe ; Total de la ligne = Total + Taxe de la ligne. Les Totaux de ligne d\'un reçu font ce qui a été payé.'],
    ['Receipt Tax … Notes', 'Optional: fill only what you have (Category, Condition, Barcode, Expiry Date, Notes).',
      'Taxe du reçu … Notes', 'Facultatif : remplissez seulement ce que vous avez (Catégorie, État, Code-barres, Date d\'expiration, Notes).'],
  ];
  const r2 = (v) => Math.round(v * 100) / 100;
  const addDays = (d, n) => { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };

  /** the sheets (rows by English column name) and their formulas; `today` = YYYY-MM-DD */
  function build(today, lang) {
    const d0 = today, d1 = addDays(today, -1);
    // receipt INV-204: two suppliers on two days, each item with its own tax; receipt R-1187: one tax for the whole receipt
    const ex = [
      { Receipt: 'INV-204', Date: d1, Supplier: 'Costco', 'Bought From': 'Store', Description: 'Quaker Oats Old Fashioned 2x2.6kg', Quantity: 10, 'Price Each': 9.98, 'Tax %': 8.25, Category: 'Food & Snacks', Condition: 'New', 'Pack Of': 1, 'Weight (kg)': 2.6, 'Expiry Date': '2027-06-30' },
      { Receipt: 'INV-204', Date: d0, Supplier: 'Walmart', 'Bought From': 'Store', Description: 'Great Value Olive Oil 2L (carton of 6)', Quantity: 2, 'Price Each': 52.5, 'Tax %': 0, Category: 'Food & Snacks', Condition: 'New', 'Pack Of': 6, 'Weight (kg)': 12 },
      { Receipt: 'INV-204', Date: d0, Supplier: 'Walmart', 'Bought From': 'Online', Description: 'Samsung 55" Crystal UHD TV', Quantity: 2, 'Price Each': 298, 'Tax %': 8.25, Category: 'Electronics', Condition: 'Open box', 'Pack Of': 1, 'Weight (kg)': 17 },
      { Receipt: 'R-1187', Date: d0, Supplier: "Sam's Club", 'Bought From': 'Store', Description: "Member's Mark Paper Towels 12 rolls", Quantity: 4, 'Price Each': 21.98, 'Receipt Tax': 9.86, Category: 'Household', Condition: 'New', 'Pack Of': 1 },
      { Receipt: 'R-1187', Date: d0, Supplier: "Sam's Club", 'Bought From': 'Store', Description: 'Tide Pods 152 ct', Quantity: 3, 'Price Each': 28.98, Category: 'Household', Condition: 'New', 'Pack Of': 1 },
    ];
    const tot = (r) => r2(r['Price Each'] * r.Quantity);
    const rows = ex.map((r) => {
      const mine = ex.filter((x) => x.Receipt === r.Receipt); const sub = mine.reduce((a, x) => a + tot(x), 0); const T = mine.reduce((a, x) => a + (Number(x['Receipt Tax']) || 0), 0);
      const lt = r['Tax %'] !== undefined && r['Tax %'] !== '' ? r2(tot(r) * r['Tax %'] / 100) : sub ? r2(tot(r) / sub * T) : '';
      const o = {}; HEAD.forEach((k) => { o[k] = k === 'Total' ? tot(r) : k === 'Line Tax' ? lt : k === 'Line Total' ? r2(tot(r) + (Number(lt) || 0)) : r[k] ?? ''; }); return o;
    });
    const fr = lang === 'fr';
    const how = HOW.map((h) => ({ Column: fr ? h[2] : h[0], 'How to fill it': fr ? h[3] : h[1] }));
    // Line Tax: the line's own rate, else its share of the receipt's tax (receipt = same Receipt no.; no number: same Date and Supplier)
    const share = (crit) => 'ROUND({Total}/SUMIFS({@Total},' + crit + ')*SUMIFS({@Receipt Tax},' + crit + '),2)';
    return {
      sheets: { Purchases: rows, 'How to fill': how },
      formulas: { _blank: 60, Purchases: {
        Total: 'IF(OR({Price Each}="",{Quantity}=""),"",ROUND({Price Each}*{Quantity},2))',
        'Line Tax': 'IF({Total}="","",IF({Tax %}<>"",ROUND({Total}*{Tax %}/100,2),IFERROR(IF({Receipt}<>"",' + share('{@Receipt},{Receipt}&""') + ',' + share('{@Date},{Date}&"",{@Supplier},{Supplier}&"",{@Receipt},""') + '),0)))',
        'Line Total': 'IF({Total}="","",ROUND({Total}+N({Line Tax}),2))',
      } },
    };
  }

  /** the workbook. `tr` turns English words into the page's language (the app's own translation does it there: pass none) */
  function book(XLSX, def, tr) {
    const t = tr || ((s) => s);
    const wb = XLSX.utils.book_new();
    Object.entries(def.sheets).forEach(([name, rows]) => {
      const heads = Object.keys(rows[0]);
      const ws = XLSX.utils.aoa_to_sheet([heads.map(t)].concat(rows.map((r) => heads.map((h) => (typeof r[h] === 'string' ? t(r[h]) : r[h])))));
      const fm = def.formulas[name];
      if (fm) { // the example's values stay in the cells; the formulas keep them right while typing, on empty rows too
        const last = rows.length + (def.formulas._blank || 0);
        Object.entries(fm).forEach(([h, f]) => { const c = heads.indexOf(h); if (c < 0) return;
          for (let r = 1; r <= last; r++) { const a = XLSX.utils.encode_cell({ r, c }); const cell = ws[a] || (ws[a] = { t: 's', v: '' });
            cell.f = f.replace(/\{(@?)([^}]+)\}/g, (m, all, k) => { const col = XLSX.utils.encode_col(heads.indexOf(k)); return all ? '$' + col + '$2:$' + col + '$' + (last + 1) : col + (r + 1); }); } });
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: last, c: heads.length - 1 } });
      }
      ws['!cols'] = heads.map((h) => ({ wch: WIDTH[h] || 12 }));
      XLSX.utils.book_append_sheet(wb, ws, t(name).slice(0, 31));
    });
    return wb;
  }

  /** the file, ready to save */
  function blob(XLSX, today, lang, tr) {
    const out = XLSX.write(book(XLSX, build(today, lang), tr), { bookType: 'xlsx', type: 'array' });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const fileName = (lang) => (lang === 'fr' ? 'Modele-achats.xlsx' : 'Purchase-template.xlsx');
  const trFr = (s) => FR[s] || s;
  // a French template read back, whatever the language the app is in: its words in English
  const BACK = new Map(Object.entries(FR).map(([en, fr]) => [fr.toLowerCase(), en]));
  const unFr = (s) => (typeof s === 'string' ? BACK.get(s.trim().toLowerCase()) || s : s);

  window.PurchaseTpl = { HEAD, MAIN, MORE, FROM, build, book, blob, fileName, trFr, unFr };
})();
