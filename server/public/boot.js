/* Aahsso — startup, access gate, landing page and sign-in / sign-up (SaaS mode) */
const LP_MARK = '<svg class="lp-mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#0D5C63"/><circle cx="14.6" cy="17.4" r="6" fill="none" stroke="#fff" stroke-width="3"/><path d="M20.6 11.2v12.4" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="24.4" cy="8.2" r="2.6" fill="#E8A33D"/></svg>';
const lpLogo = (cls) => '<span class="lp-logo ' + (cls || '') + '">' + LP_MARK + '<span class="lp-word">aahsso</span></span>';
/** the public page people see before they sign in */
function renderLanding() {
  document.title = 'Aahsso — Buy, stock & sell, from your phone';
  document.body.className = 'lp-body';
  const yr = new Date().getFullYear();
  const kinds = [
    ['ship', 'Import & sell', 'Buy abroad, ship, receive and sell — with the landed cost of every item.'],
    ['sell', 'Shops & stores', 'Sell at the till and always know what is on the shelf.'],
    ['glass', 'Bars & restaurants', 'QR menu at the table, kitchen and bar screens, table bills.'],
  ];
  const feats = [
    ['sell', 'Sell in seconds', 'Receipts by WhatsApp, PDF or print.'],
    ['stock', 'Stock you trust', 'Counts, losses and transfers, by branch.'],
    ['chart', 'Real profit', 'Every sale, after every cost.'],
    ['users', 'Your team', 'Roles, clock-in, shifts and payroll.'],
    ['wallet', 'Mobile Money', 'Cash and Mobile Money, fees worked out.'],
    ['phone', 'Works offline', 'Keeps selling when the network drops.'],
  ];
  document.body.innerHTML =
    '<header class="lp-nav" id="lpNav"><div class="lp-wrap lp-navin">' + lpLogo() +
      '<nav class="lp-links" aria-label="Page"><a href="#features" data-lp="features">Features</a><a href="#for" data-lp="for">Who it\'s for</a></nav>' +
      '<div class="lp-navcta"><button type="button" class="lp-btn ghost" data-auth="login">Sign in</button><button type="button" class="lp-btn pri" data-auth="signup">Get started</button></div></div></header>' +
    '<main>' +
      '<section class="lp-hero"><div class="lp-wrap lp-heroin">' +
        '<div class="lp-copy"><span class="lp-pill">' + ic('check', 'sm') + '5-day free trial · no card needed</span>' +
          '<h1>Buy. Stock. Sell.<br><span>Know your profit.</span></h1>' +
          '<p class="lp-lead">Your stock, sales, team and money in one simple app — on your phone, even offline.</p>' +
          '<div class="lp-ctas"><button type="button" class="lp-btn pri lg" data-auth="signup">Start free' + ic('chev', 'sm') + '</button><button type="button" class="lp-btn soft lg" data-auth="login">Sign in</button></div></div>' +
        '<div class="lp-art" aria-hidden="true"><div class="lp-glow"></div>' +
          '<figure class="lp-phone back"><img src="lp-reports.webp" alt="" width="640" height="1385" loading="eager"></figure>' +
          '<figure class="lp-phone front"><img src="lp-home.webp" alt="" width="640" height="1385" fetchpriority="high"></figure></div>' +
      '</div></section>' +
      '<section class="lp-sec" id="for"><div class="lp-wrap"><h2>Made for your kind of business</h2>' +
        '<div class="lp-kinds">' + kinds.map(([i, t, d]) => '<article class="lp-kind"><span class="lp-ic">' + ic(i) + '</span><h3>' + t + '</h3><p>' + d + '</p></article>').join('') + '</div></div></section>' +
      '<section class="lp-sec" id="features"><div class="lp-wrap lp-split">' +
        '<div class="lp-feathead"><h2>Everything you need.<br>Nothing you don\'t.</h2><figure class="lp-phone solo" aria-hidden="true"><img src="lp-menu.webp" alt="" width="640" height="1385" loading="lazy"></figure></div>' +
        '<div class="lp-feats">' + feats.map(([i, t, d]) => '<div class="lp-feat"><span class="lp-ic sm">' + ic(i) + '</span><div><h3>' + t + '</h3><p>' + d + '</p></div></div>').join('') + '</div></div></section>' +
      '<section class="lp-sec"><div class="lp-wrap"><div class="lp-final"><h2>Ready when you are.</h2><p>Set up in a minute. Free for 5 days.</p><button type="button" class="lp-btn amber lg" data-auth="signup">Create your business</button></div></div></section>' +
    '</main>' +
    '<footer class="lp-foot"><div class="lp-wrap lp-footin">' + lpLogo('sm') + '<span>© ' + yr + ' Aahsso</span><button type="button" class="lp-a" data-auth="login">Sign in</button></div></footer>';
  document.body.addEventListener('click', (e) => {
    const a = e.target.closest('[data-auth]'); if (a) { e.preventDefault(); openAuth(a.dataset.auth === 'signup'); return; }
    const s = e.target.closest('[data-lp]'); if (s) { e.preventDefault(); const t = document.getElementById(s.dataset.lp); if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 72, behavior: 'smooth' }); }
  });
  const nav = $('#lpNav'); const onScroll = () => nav.classList.toggle('up', window.scrollY > 8); window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
}
/** a centred dialog over the landing page */
let lpLastFocus = null;
function lpModal(html, wide) {
  closeLpModal(true);
  lpLastFocus = document.activeElement;
  const ov = document.createElement('div'); ov.className = 'lp-ov'; ov.id = 'lpOv';
  ov.innerHTML = '<div class="lp-dlg' + (wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="aTitle"><button type="button" class="lp-x" id="lpX" aria-label="Close">' + ic('x') + '</button>' + lpLogo('dlg') + html + '</div>';
  document.body.appendChild(ov); document.body.classList.add('lp-lock');
  requestAnimationFrame(() => ov.classList.add('on'));
  $('#lpX').onclick = () => closeLpModal();
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) closeLpModal(); });
  ov.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeLpModal(); }
    if (e.key === 'Tab') { // keep the keyboard inside the dialog
      const f = $$('button:not([disabled]), input:not([type=hidden]):not(.hide), [tabindex="0"]', ov).filter((x) => x.offsetParent !== null); if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  return ov;
}
function closeLpModal(quiet) {
  const ov = $('#lpOv'); if (!ov) return;
  ov.parentNode.removeChild(ov); document.body.classList.remove('lp-lock');
  if (!quiet) { document.title = 'Aahsso — Buy, stock & sell, from your phone'; if (/^#(login|signup)$/.test(location.hash) || location.search) history.replaceState(null, '', location.pathname); if (lpLastFocus && lpLastFocus.focus) lpLastFocus.focus(); }
}
const authDone = (token) => { localStorage.setItem('aahsso-token', token); try { localStorage.setItem('aahsso-returning', '1'); } catch (e) { } history.replaceState(null, '', location.pathname); location.reload(); return new Promise(() => { }); };
/** landing page, with the sign-in dialog open for people who signed in on this phone before */
function renderLogin() {
  renderLanding();
  const resetToken = new URLSearchParams(location.search).get('reset');
  if (resetToken) return renderAuthAlt('reset', resetToken);
  let back = false; try { back = !!localStorage.getItem('aahsso-returning'); } catch (e) { }
  if (location.hash === '#signup') openAuth(true); else if (location.hash === '#login' || back) openAuth(false);
}
function openAuth(startReg) {
  document.title = 'Sign in · Aahsso';
  const pw = (name, ac) => '<div class="auth-pw"><input class="inp" name="' + name + '" type="password" autocomplete="' + ac + '"><button type="button" class="auth-eye" id="pwEye" aria-label="Show password">Show</button></div>';
  const ov = lpModal('<form class="auth-card" id="aForm" novalidate>' +
      '<h1 id="aTitle">Welcome back</h1><p class="auth-sub" id="aSub">Sign in to your business account.</p>' +
      '<div id="fReg" class="auth-fields hide">' + field('Business name', inp('businessName', '', 'autocomplete="organization"')) + '<div class="grid2 auth-2">' + field('First name', inp('firstName', '', 'autocomplete="given-name" autocapitalize="words"')) + field('Last name', inp('lastName', '', 'autocomplete="family-name" autocapitalize="words"')) + '</div>' + '</div>' +
      '<div class="auth-fields" id="fCore">' + field('Email or phone', inp('login', '', 'autocomplete="username" autocapitalize="off" spellcheck="false"')) + field('Password', pw('password', 'current-password')) + '</div>' +
      '<div id="fEd" class="auth-ed hide" role="radiogroup" aria-label="What do you run?"></div>' +
      '<div class="auth-forgot" id="fgRow"><button type="button" class="auth-link" id="tForgot">Forgot password?</button></div>' +
      '<div class="auth-err hide" id="err" role="alert"></div>' +
      '<button type="submit" class="btn pri lg block auth-go" id="go">Sign in</button>' +
      '<div class="auth-switch"><span id="swLogin">New to Aahsso? <button type="button" class="auth-link" id="tReg">Create a business</button></span>' +
      '<span id="swReg" class="hide">Already have an account? <button type="button" class="auth-link" id="tLogin">Sign in</button></span></div>' +
    '</form>');
  const dlg = $('.lp-dlg', ov);
  let reg = false, step = 1, eds = null, edPick = '';
  const err = (m) => { const e = $('#err'); e.textContent = m || ''; e.classList.toggle('hide', !m); };
  const apiBase = () => (window.AAHSSO_CONFIG.api || location.origin).replace(/\/$/, '');
  /** Aahsso Brocan / Aahsso Store: the ones the platform has open for sign-up */
  const loadEds = async () => { if (eds) return eds; try { const r = await fetch(apiBase() + '/api/signup-options'); if (r.ok) eds = (await r.json()).editions || []; } catch (e) { } return eds; };
  let vtPick = 'both'; // Aahsso Bar & Resto: a bar, a restaurant or both
  const drawEds = () => {
    const ICON = { ship: 'ship', sell: 'sell', glass: 'glass' };
    $('#fEd').innerHTML = (eds || []).map((e) => { const on = edPick === e.key; const kc = KC.editionOf(e.key) || {}; const name = e.name || kc.name || e.label, pitch = e.pitch !== undefined ? e.pitch : kc.pitch !== undefined ? kc.pitch : e.tag || '', who = e.who || kc.who || '';
      return '<button type="button" class="auth-edc ed-' + esc(e.key) + (on ? ' on' : '') + '" role="radio" aria-checked="' + on + '" data-ed="' + esc(e.key) + '">' +
        '<span class="auth-edi" aria-hidden="true">' + ic(ICON[e.icon || kc.icon] || 'stock') + '</span>' +
        '<span class="auth-edt"><b>' + esc(name) + '</b>' + (pitch ? '<span class="auth-edp">' + esc(pitch) + '</span>' : '') + (who ? '<span class="auth-edw">' + esc(who) + '</span>' : '') + '</span>' +
        '<span class="auth-edk" aria-hidden="true">' + (on ? ic('check', 'sm') : '') + '</span>' +
        (e.key === 'resto' && on ? '<span class="auth-vt" role="radiogroup" aria-label="What do you run?">' + [['bar', 'Bar', 'glass'], ['restaurant', 'Restaurant', 'chef'], ['both', 'Both', 'table']].map(([k, l, i]) => '<span role="radio" tabindex="0" aria-checked="' + (vtPick === k) + '" class="auth-vtc' + (vtPick === k ? ' on' : '') + '" data-vt="' + k + '">' + ic(i, 'sm') + l + '</span>').join('') + '</span>' : '') + '</button>'; }).join('') +
      '<p class="auth-edn">' + ic('check', 'sm') + '5-day free trial · no payment needed</p><button type="button" class="auth-link" id="edBack">← Back to your details</button>';
    $$('#fEd [data-ed]').forEach((b) => (b.onclick = (ev) => { const vt = ev.target.closest('[data-vt]'); if (vt) vtPick = vt.dataset.vt; edPick = b.dataset.ed; err(''); drawEds(); const c = $('#fEd [data-ed].on'); if (c) c.focus(); }));
    $('#edBack').onclick = () => goStep(1);
  };
  /** sign-up: 1 = your details, 2 = what you will use Aahsso for */
  const goStep = (n) => {
    step = n; err(''); const two = n === 2;
    ['#fReg', '#fCore'].forEach((s) => $(s).classList.toggle('hide', two)); $('#fEd').classList.toggle('hide', !two);
    $('#aTitle').textContent = two ? 'What do you run?' : 'Create your business';
    $('#aSub').textContent = two ? 'Pick one — we set Aahsso up for it.' : 'Takes a minute. You will be the owner.'; $('#aSub').classList.remove('hide');
    dlg.classList.toggle('wide', two); $('#swReg').parentNode.classList.toggle('hide', two);
    $('#go').textContent = two ? 'Create account' : (eds && eds.length > 1 ? 'Continue' : 'Create account');
    if (two) { drawEds(); const f = $('#fEd [data-ed]'); if (f) f.focus(); } else $('[name=businessName]').focus();
  };
  const sw = (r) => {
    reg = r; err(''); if (step === 2) goStep(1);
    $('#fReg').classList.toggle('hide', !r); $('#fgRow').classList.toggle('hide', r); $('#swLogin').classList.toggle('hide', r); $('#swReg').classList.toggle('hide', !r);
    $('#aTitle').textContent = r ? 'Create your business' : 'Welcome back';
    $('#aSub').textContent = r ? 'Takes a minute. You will be the owner.' : 'Sign in to your business account.'; $('#aSub').classList.remove('hide');
    $('#go').textContent = r ? (eds && eds.length > 1 ? 'Continue' : 'Create account') : 'Sign in';
    if (r) loadEds().then(() => { if (reg && step === 1) $('#go').textContent = eds && eds.length > 1 ? 'Continue' : 'Create account'; });
    $('[name=password]').setAttribute('autocomplete', r ? 'new-password' : 'current-password');
    document.title = (r ? 'Create account' : 'Sign in') + ' · Aahsso';
    (r ? $('[name=businessName]') : $('[name=login]')).focus();
  };
  $('#tLogin').onclick = () => sw(false); $('#tReg').onclick = () => sw(true);
  $('#tForgot').onclick = () => renderAuthAlt('forgot', null, $('[name=login]').value);
  $('#pwEye').onclick = () => { const i = $('[name=password]'); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; $('#pwEye').textContent = show ? 'Hide' : 'Show'; $('#pwEye').setAttribute('aria-label', show ? 'Hide password' : 'Show password'); i.focus(); };
  $('#aForm').onsubmit = (e) => { e.preventDefault(); $('#go').click(); }; // Enter key: same path as clicking (loading state included)
  $('#go').onclick = async (e) => {
    e.preventDefault(); err('');
    const v = formVals($('#aForm')); const api = apiBase();
    const need = (reg ? [['businessName', 'your business name'], ['firstName', 'your first name'], ['lastName', 'your last name']] : []).concat([['login', 'your email or phone'], ['password', 'your password']]);
    const miss = need.find(([k]) => !String(v[k] || '').trim());
    if (miss) { err('Please enter ' + miss[1] + '.'); if (step === 2) goStep(1); $('[name=' + miss[0] + ']').focus(); return; }
    if (reg) { v.name = (String(v.firstName).trim() + ' ' + String(v.lastName).trim()).replace(/\s+/g, ' ').trim(); delete v.firstName; delete v.lastName; } // one full name, as before
    if (reg) {
      if (step === 1 && String(v.password).length < 6) { err('Use at least 6 characters for the password.'); $('[name=password]').focus(); return; }
      await loadEds();
      if (eds && eds.length > 1) { if (step === 1) return goStep(2); if (!edPick) { err('Choose one to continue.'); return; } v.edition = edPick; if (edPick === 'resto') v.venueType = vtPick; }
      else if (eds && eds.length === 1) v.edition = eds[0].key;
    }
    try {
      if (!reg) delete v.email;
      if (reg) { try { localStorage.setItem('aahsso-choose-plan', '1'); } catch (e) { } } // a new business goes straight to Choose your plan
      const r = await fetch(api + (reg ? '/api/auth/register' : '/api/auth/login'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
      return authDone(j.token); // keep the button loading until the page reloads into the app
    } catch (e2) { err(e2 instanceof TypeError ? 'Cannot reach the server. Check your connection.' : e2.message); }
  };
  if (startReg) sw(true); else $('[name=login]').focus();
}
/** "Forgot password" (ask for a link by email) and "Choose a new password" (open from that link). */
function renderAuthAlt(mode, token, login) {
  const forgot = mode === 'forgot';
  document.title = (forgot ? 'Reset password' : 'New password') + ' · Aahsso';
  lpModal('<form class="auth-card" id="aForm" novalidate>' +
      '<h1 id="aTitle">' + (forgot ? 'Forgot your password?' : 'Choose a new password') + '</h1>' +
      '<p class="auth-sub">' + (forgot ? 'Type the email or phone you sign in with. If your account has an email address, we will send you a link to choose a new password.' : 'At least 6 characters. You will be signed in right after.') + '</p>' +
      '<div class="auth-fields" id="afBody">' + (forgot ? field('Email or phone', inp('login', login || '', 'autocomplete="username" autocapitalize="off" spellcheck="false"'))
        : field('New password', inp('password', '', 'type="password" autocomplete="new-password"')) + field('Type it again', inp('password2', '', 'type="password" autocomplete="new-password"'))) + '</div>' +
      '<div class="auth-err hide" id="err" role="alert"></div><div class="auth-ok hide" id="ok" role="status"></div>' +
      '<button type="submit" class="btn pri lg block auth-go" id="go">' + (forgot ? 'Send me a link' : 'Save and sign in') + '</button>' +
      '<div class="auth-switch"><button type="button" class="auth-link" id="tBack">Back to sign in</button></div>' +
    '</form>');
  const err = (m) => { const e = $('#err'); e.textContent = m || ''; e.classList.toggle('hide', !m); };
  $('#tBack').onclick = () => { if (!forgot) history.replaceState(null, '', location.pathname); openAuth(false); };
  $('#aForm').onsubmit = (e) => { e.preventDefault(); $('#go').click(); };
  $('#go').onclick = async (e) => {
    e.preventDefault(); err('');
    const v = formVals($('#aForm')); const api = (window.AAHSSO_CONFIG.api || location.origin).replace(/\/$/, '');
    if (forgot && !String(v.login || '').trim()) { err('Please enter your email or phone.'); return $('[name=login]').focus(); }
    if (!forgot && String(v.password || '').length < 6) { err('Use at least 6 characters.'); return $('[name=password]').focus(); }
    if (!forgot && v.password !== v.password2) { err('The two passwords are not the same.'); return $('[name=password2]').focus(); }
    $('#go').disabled = true;
    try {
      const r = await fetch(api + (forgot ? '/api/auth/forgot' : '/api/auth/reset'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(forgot ? { login: v.login } : { token, password: v.password }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
      if (forgot) {
        $('#afBody').classList.add('hide'); $('#go').classList.add('hide');
        const ok = $('#ok'); ok.textContent = 'Check your inbox (and spam folder). If this account has an email address, a link is on its way — it works for 1 hour. No email? Ask the business owner to set a new password for you.'; ok.classList.remove('hide');
        return;
      }
      return authDone(j.token);
    } catch (e2) { err(e2 instanceof TypeError ? 'Cannot reach the server. Check your connection.' : e2.message); }
    $('#go').disabled = false;
  };
  $(forgot ? '[name=login]' : '[name=password]').focus();
}

VIEWS.pending = {
  render() {
    if (K.sync === 'loading') return '<div class="empty"><div class="big">⏳</div>Checking your access…</div>';
    if (!K.me.id) return '<div class="card pad2" style="max-width:520px;margin:20px auto"><h2>Please sign in</h2><p class="muted">Sign in to claude.ai, then open this link again.</p></div>';
    const sent = K._reqSent;
    return '<div class="card pad2" style="max-width:520px;margin:20px auto"><div class="big center" style="font-size:40px">🔐</div><h2 class="center">Waiting for access</h2>' +
      '<p class="muted center">Hi ' + esc(K.me.name || 'there') + '. The business owner needs to approve you and choose your role (sales, manager…).</p>' +
      '<div class="alert info">' + (sent ? '✓ Your request was sent. Ask the owner to open <b>Team & access</b> and approve <b>' + esc(K.me.name || 'you') + '</b>.' : 'Tap below to send your request.') + '</div>' +
      '<button class="btn pri block mt" data-a="reqAccess">' + (sent ? 'Send again' : 'Request access') + '</button></div>';
  },
};
A.reqAccess = async () => {
  try { await K.store.requestAccess(K.me.id, K.me.name); K._reqSent = true; toast('Request sent'); }
  catch (e) { toast('Could not send the request — ask the owner to add you.', true); }
  render(true);
};

(async function boot() {
  // read-only support view opened from the Aahsso admin: the token stays in this tab only
  const imp = (location.hash.match(/^#imp=([A-Za-z0-9._-]+)/) || [])[1];
  if (imp) { try { sessionStorage.setItem('aahsso-imp', imp); } catch (e) { } history.replaceState(null, '', location.pathname); }
  const { store, info } = await createStore();
  if (info.mode === 'login' || (info.mode === 'saas' && new URLSearchParams(location.search).get('reset'))) return renderLogin();
  if (info.mode === 'signedout') { $('#view').innerHTML = '<div class="card pad2" style="max-width:520px;margin:20px auto"><h2>Please sign in</h2><p class="muted">Sign in to claude.ai, then open this link again.</p></div>'; $('#title').textContent = 'Aahsso'; return; }
  K.store = store; K.info = info; K.me = info.me || { id: null, name: '' };
  K.sync = info.mode === 'local' ? 'local' : 'loading';
  await loadOutbox();
  const cachedAt = info.mode === 'local' ? null : await loadCache();
  if (cachedAt) K.sync = 'offline';
  if (info.mode === 'saas') A.logout = () => { if (info.supportView) { sessionStorage.removeItem('aahsso-imp'); window.close(); return location.reload(); } localStorage.removeItem('aahsso-token'); location.reload(); };
  if (info.supportView) supportBanner(info.supportView);
  try { if (info.mode === 'saas' && (info.needsPlan || localStorage.getItem('aahsso-choose-plan'))) { localStorage.removeItem('aahsso-choose-plan'); if (!/^#(plans|billing)$/.test(location.hash)) history.replaceState(null, '', '#plans'); } } catch (e) { }
  resolveAccess(); if (info.mode === 'cloud' && !cachedAt) K.member = null; // decided once the team list loads (or from the cached copy)
  if (cachedAt) recompute();
  const cols = COLLECTIONS.concat(info.mode === 'cloud' ? TEAM_COLLECTIONS : []);
  const waiting = new Set(cols);
  const timer = setTimeout(() => { if (waiting.size && (K.sync === 'loading' || K.sync === 'offline')) { K.sync = cachedAt ? 'offline' : 'err'; render(true); } }, 10000);
  let lastAccess = null;
  cols.forEach((col) => store.subscribe(col, (docs) => {
    docs = applyOutbox(col, docs);
    if (typeof restoWatch === 'function') restoWatch(col, docs); // Bar & Resto: ring for new orders and calls
    if (col === 'settings') K.raw.settings = docs.find((d) => d.id === 'main') || {};
    else K.raw[col] = docs;
    waiting.delete(col);
    if (!waiting.size && info.mode !== 'local') { if (K.sync !== 'ok') { setTimeout(flushOutbox, 300); if (info.mode === 'cloud' && info.isOwner && K.me.id && K.raw.settings.ownerId !== K.me.id) setTimeout(() => saveSettings({ ownerId: K.me.id, ownerName: K.me.name || 'Owner' }), 1500); } K.sync = 'ok'; clearTimeout(timer); }
    cacheSoon();
    if (info.mode !== 'cloud' || !waiting.has('members')) {
      resolveAccess();
      const sig = JSON.stringify(K.member);
      if (sig !== lastAccess) {
        const first = lastAccess === null; lastAccess = sig;
        if (!K.member && info.mode === 'cloud' && K.me.id && first && !K._reqSent) { store.requestAccess(K.me.id, K.me.name).then(() => { K._reqSent = true; render(true); }).catch(() => { }); }
        recompute(); route(); return;
      }
    }
    recompute(); scheduleRender();
  }, (e) => { console.warn(col, e); if (waiting.has(col)) { waiting.delete(col); if (col === 'requests') return; } K.sync = 'err'; scheduleRender(); }));
  window.addEventListener('hashchange', route);
  route();
  if (typeof isResto === 'function' && isResto()) setTimeout(() => Drinks.load().catch(() => {}), 2500); // the drinks list kept on the phone for offline
  if (info.mode === 'saas' && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { }); // app opens even with no network
  if (info.mode === 'local') setTimeout(() => toast('Not connected — data is saved on this device only. Use Backup often.'), 800);
})();
