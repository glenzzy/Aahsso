/* Aahsso — the guide to the money side (Financials & Capital Structure), in one window.
   1. Set up once: starting capital, accounts, owners & loans — each ticked from the real records.
   2. Keep it right: what to do every day, when money moves, when owners or lenders are involved, every month.
   3. Which tab answers which question.
   Opened from the "How it works" button on Financials; shown once by itself while the starting capital is not set. */

const FG_SEEN = 'aahsso-finguide-seen';
function finGuide() {
  const op = byId('capital', 'opening'); const tabs = finTabs().map((t) => t[0]);
  const accs = accAll().filter((a) => !a.archived && !a.rider && (!a.builtin || accBalances().rows.some((r) => r.id === a.id && r.n > 0)));
  const owners = equityFunders().length; const loans = K.raw.loans.filter((l) => !l.deleted).length;
  const capOk = can('capital');
  // 1. once
  const once = [
    capOk && { done: !!op, n: 1, t: 'Set your starting capital', d: 'Where the business stands on the day it starts with Aahsso: your places, the money in each account, your stock, the owners and your debts. Every figure below starts from it.',
      ok: op ? 'Set on ' + fmtDate(op.date) : '', btn: op ? 'Review' : 'Set it up', g: 'capOpening' },
    tabs.includes('accounts') && { done: accs.length > 0 && !!op, n: 2, t: 'Check your accounts', d: 'One account for each place money is kept: each till, bank and mobile money number, in its own currency and at its own place. Every payment lands in one of them.',
      ok: accs.length + ' account' + (accs.length === 1 ? '' : 's'), btn: 'Open Accounts', g: 'tab:accounts' },
    capOk && tabs.includes('capital') && { done: owners > 0, n: 3, t: 'Check owners and loans', d: 'Who owns the business and their share, and what you borrowed. The starting capital fills this in; add anyone who joins later here.',
      ok: owners + ' owner' + (owners === 1 ? '' : 's') + (loans ? ' · ' + loans + ' loan' + (loans === 1 ? '' : 's') : ''), btn: 'Open Capital Structure', g: 'tab:capital' },
  ].filter(Boolean);
  // 2. routine
  const keep = [
    tabs.includes('daycash') && ['Every day', 'Close the day', 'Count the money in each account and close the day. A gap is booked as cash over or short, and the day is locked so nobody changes it later.', 'Daily report', 'tab:daycash'],
    typeof canMove === 'function' && canMove() && ['When money moves', 'Move money between accounts', 'Cash taken to the bank, a MoMo withdrawal, dollars changed: record it as a move, not as a sale or an expense.', 'Move money', 'mvNew'],
    capOk && ['When owners or lenders are involved', 'Record a capital entry', 'An owner puts money in or takes some out, you receive a loan or pay one back: one entry, and the accounts and the capital stay right.', 'Record entry', 'capNew'],
    tabs.includes('pl') && ['Every month', 'Read your numbers', 'Profit & Loss says if you made money. Cash Flow says where the cash came from and went. Net worth says what the business is worth.', 'Profit & Loss', 'tab:pl'],
  ].filter(Boolean);
  // 3. questions → tabs
  const Q = [['glance', 'How much did we sell, spend and have left: today, this week, month and year?'], ['summary', 'How are we doing this month?'], ['pl', 'Did we make a profit?'], ['accounts', 'Where is our money right now?'], ['cashflow', 'Where did the cash come from, and where did it go?'],
    ['transactions', 'Every movement of money, one by one'], ['daycash', 'Did each till match at closing?'], ['networth', 'What is the business worth?'], ['capital', 'Who owns the business, and what do we owe lenders?']].filter(([k]) => tabs.includes(k));
  const tabName = (k) => (FIN_TABS.find((t) => t[0] === k) || [k, k])[1];
  const left = once.filter((x) => !x.done).length; const first = once.find((x) => !x.done); // only the next step is the main button
  return '<p class="fg-lead">The money side has two jobs: <b>set it up once</b>, then <b>keep it right</b> as you work. Here is what to do, and where.</p>' +
    (once.length ? '<section class="fg-sec"><h3><span class="fg-n">1</span>Set up once' + (left ? '<small>' + left + ' to do</small>' : '<small class="ok">' + ic('check', 'sm') + 'Done</small>') + '</h3><ol class="fg-once">' +
      once.map((x) => '<li class="' + (x.done ? 'done' : '') + '"><i>' + (x.done ? ic('check', 'sm') : x.n) + '</i><div class="grow"><b>' + esc(x.t) + '</b><p>' + esc(x.d) + '</p>' + (x.done && x.ok ? '<small>' + esc(x.ok) + '</small>' : '') + '</div><button type="button" class="btn sm' + (x === first ? ' pri' : '') + '" data-g="' + x.g + '">' + esc(x.btn) + '</button></li>').join('') + '</ol></section>' : '') +
    (keep.length ? '<section class="fg-sec"><h3><span class="fg-n">2</span>Keep it right</h3><div class="fg-keep">' +
      keep.map(([when, t, d, b, g]) => '<div class="fg-k"><em>' + esc(when) + '</em><b>' + esc(t) + '</b><p>' + esc(d) + '</p><button type="button" class="btn sm ghost" data-g="' + g + '">' + esc(b) + ic('chev', 'sm') + '</button></div>').join('') + '</div></section>' : '') +
    (Q.length ? '<section class="fg-sec"><h3><span class="fg-n">3</span>Which tab answers which question</h3><div class="fg-q">' +
      Q.map(([k, q]) => '<button type="button" data-g="tab:' + k + '"><span>' + esc(q) + '</span><b>' + esc(tabName(k)) + ic('chev', 'sm') + '</b></button>').join('') + '</div></section>' : '');
}
A.finGuide = () => {
  try { localStorage.setItem(FG_SEEN, '1'); } catch (e) { /* */ }
  const sh = openSheet({ title: 'How the money side works', wide: true, body: finGuide(), foot: '<button class="btn pri grow" data-a="sheetClose">Got it</button>' });
  sh.classList.add('fg-sheet');
  sh._refresh = () => { const b = $('.sb', sh); if (b) b.innerHTML = finGuide(); };
  sh.addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const g = b.dataset.g; closeSheet();
    if (g.startsWith('tab:')) { K.ui.finTab = g.slice(4); if (K.route !== 'finance') go('finance'); else render(true); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (A[g]) A[g](b);
  });
};
/** first visit to Financials while the starting capital is not set: the guide opens once by itself */
function finGuideOnce() {
  if (K.sheets.length || byId('capital', 'opening') || !can('capital') || K.info.supportView) return;
  try { if (localStorage.getItem(FG_SEEN)) return; } catch (e) { return; }
  setTimeout(() => { if (K.route === 'finance' && !K.sheets.length) A.finGuide(); }, 400);
}
