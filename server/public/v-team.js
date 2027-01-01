/* Aahsso — Team & access: roles, per-person permissions, approvals */
/** permissions of features this business has (Aahsso Store has no containers; a plan can switch features off) */
const teamPerms = () => KC.PERMS.filter(([k]) => KC.permFeatureOn(K.info && K.info.features, k));
const ROLES_NOW = () => KC.rolesWith(S().roles);
const RESTO_ROLES = ['resto_waiter', 'resto_cashier', 'resto_kitchen'];
const roleFits = (k) => (k !== 'rider' || ridersOn()) && (!RESTO_ROLES.includes(k) || (K.info && K.info.edition === 'resto'));
const ROLE_OPTS = () => Object.entries(has('customRoles') ? ROLES_NOW() : KC.ROLES).filter(([k]) => k !== 'owner' && roleFits(k)).map(([k, r]) => [k, r.label]); // custom roles only in plans that include them
const ROLE_HELP = {
  admin: 'Everything, including settings and staff logins.',
  manager: 'Runs the business day to day: purchases, containers, stock, prices, reports, expenses. No logins or settings.',
  sales: 'Sells, takes payments, adds customers, sees stock. Sees only their own sales. No costs or profit.',
  viewer: 'Can look at stock, sales and reports. Cannot change anything.',
  rider: 'Delivers for the shop. Sees only their own deliveries: name, phone, address and amount to collect. No prices, stock or other sales.',
};
function permSummary(m) { const p = KC.permsFor(m, S().roles); return teamPerms().filter(([k]) => p[k]).length + ' of ' + teamPerms().length + ' permissions'; }

/* Everyone who works here is on one page: Staff → Employees (v-staff.js). This file gives it the logins: who can log in, their role and rights. */
const canTeam = () => can('team') && !!K.info && K.info.mode !== 'local' && K.info.mode !== 'single';
/** the people with a login, as far as this person may manage them ([] until loaded) */
const loginList = () => (!canTeam() ? [] : K.info.mode === 'saas' ? K._users || [] : K.raw.members);
const loginOf = (f) => (f && f.userId ? loginList().find((u) => u.id === f.userId) : null) || null;
/** logins only the person themselves (My profile) or a higher role may change */
const loginLocked = (u) => u.role === 'owner' || u.id === K.me.id || (u.role === 'admin' && !['owner', 'admin'].includes((K.member || {}).role));
async function loadLogins(force) {
  if (!canTeam() || K.info.mode !== 'saas' || (!force && K._users && Date.now() - (K._usersAt || 0) < 20000)) return;
  if (K._usersP && !force) return K._usersP;
  return (K._usersP = K.store.req('GET', '/api/users').then((r) => { K._users = r.users; K._usersErr = ''; }, (e) => { K._usersErr = isNetErr(e) ? 'No internet: logins can only be seen and changed online.' : e.message; })
    .then(() => { K._usersAt = Date.now(); K._usersP = null; }));
}
/** hosted on claude.ai: people ask for access, someone here answers */
function requestList() {
  if (!canTeam() || K.info.mode === 'saas') return '';
  const ids = new Set(K.raw.members.map((m) => m.id)); const reqs = K.raw.requests.filter((r) => !ids.has(r.id)).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  return '<div class="alert info mb">' + ic('key', 'sm') + '<div><b>How to add someone:</b> share this app from its claude.ai page, then they open the link and tap <b>Request access</b>. Their request appears here; choose their role and approve.</div></div>' +
    (reqs.length ? '<h2 class="mb">Waiting for approval (' + reqs.length + ')</h2><div class="card list mb">' + reqs.map((r) => '<div class="li" style="cursor:default"><div class="av acc">' + esc(initials(r.name || '?')) + '</div><div class="grow"><div class="t">' + esc(r.name || 'Unnamed person') + '</div><div class="tiny muted">Requested ' + fmtDT(r.at) + '</div></div><button class="btn sm" data-a="reqDismiss" data-id="' + r.id + '">Dismiss</button><button class="btn sm pri" data-a="reqApprove" data-id="' + r.id + '">Approve</button></div>').join('') + '</div>' : '');
}
function roleTable() {
  const roles = Object.entries(ROLES_NOW()).filter(([k]) => k !== 'owner' && k !== 'rider' && roleFits(k));
  return '<h2 class="mb mt2">What each role can do</h2><div class="card tw"><table class="t nonum"><thead><tr><th>Permission</th>' + roles.map(([, r]) => '<th class="center">' + esc(r.label.split(' ')[0]) + '</th>').join('') + '</tr></thead><tbody>' +
    teamPerms().map(([k, l]) => '<tr><td>' + esc(l) + '</td>' + roles.map(([, r]) => '<td class="center">' + (r.perms.includes(k) ? '<span style="color:var(--ok)">✓</span>' : '<span class="faint">—</span>') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div><div class="tiny muted mt">Change what a whole role can do with <b>Edit roles</b>, or switch a permission on/off for one person by tapping their name.</div>' +
    (can('team') && can('settings') ? '<div class="row wrap mt"><button class="btn" data-a="roleEdit">' + ic('plus') + 'New role</button>' + roles.map(([k, r]) => '<button class="btn sm" data-a="roleEdit" data-k="' + k + '">' + ic('edit', 'sm') + esc(r.label) + '</button>').join('') + '</div>' : '');
}
/** The login part of a person's window: login, password, role, rider settings, permissions. u: their login ({} for a new one).
 *  Returns {read()}: what was typed, or null after telling what is wrong. */
function loginBox(host, u) {
  const saas = K.info.mode === 'saas'; const isNew = !u.id; const rd0 = (K.raw.riders || []).find((x) => x.id === u.id);
  let role = u.role || 'sales'; let over = Object.assign({}, u.perms || {}); let open = false;
  let v = { mLogin: u.login || '', mPass: '', mEmail: u.email || '', mSend: true, mActive: u.active !== false, rdPct: rd0 ? rd0.pct : '', rdLimit: rd0 && rd0.limit !== null && rd0.limit !== undefined ? rd0.limit : '', rdPay: (rd0 && rd0.pay) || 'keep' };
  const keep = () => { v = Object.assign({}, v, formVals(host)); const d = $('details', host); if (d) open = d.open; };
  const draw = () => {
    const eff = KC.permsFor({ role, perms: over }, S().roles);
    const groups = {}; teamPerms().forEach(([k, l, g]) => (groups[g] = groups[g] || []).push([k, l]));
    host.innerHTML = (saas ? field('Login (email or phone)', inp('mLogin', v.mLogin, isNew ? 'autocomplete="off"' : 'disabled')) +
        (isNew ? field('Password', inp('mPass', v.mPass, 'type="text" autocomplete="off" placeholder="At least 6 characters"')) : field('New password (optional)', inp('mPass', v.mPass, 'type="text" autocomplete="off" placeholder="Leave empty to keep"'))) +
        field('Email (optional)', inp('mEmail', v.mEmail, 'type="email" inputmode="email" placeholder="Only needed if the login is a phone number"')) +
        '<label class="toggle"><input type="checkbox" name="mSend"' + (v.mSend ? ' checked' : '') + '>' + (isNew ? 'Email them their login and password' : 'Email them the new password (if you set one)') + '</label>' : '') +
      field('Role', sel('mRole', ROLE_OPTS(), role, 'id="mRole"')) + '<div class="tiny muted" style="margin-top:-4px">' + esc(ROLE_HELP[role] || '') + '</div>' +
      (role === 'rider' ? '<div class="card pad col"><h3>Rider</h3>' + field('Share of the delivery fee (%)', inp('rdPct', v.rdPct, 'inputmode="decimal" placeholder="0 to 100"')) + '<div class="tiny muted" style="margin-top:-4px">A delivery that fails pays half of this share.</div>' + field('Cash limit (' + baseSym() + ')', inp('rdLimit', v.rdLimit, 'inputmode="numeric" placeholder="Empty = no limit"')) + '<div class="tiny muted" style="margin-top:-4px">Above it, no new delivery with cash to collect until they hand over.</div>' + field('How they get their share', sel('rdPay', KC.RIDER_PAY, v.rdPay)) + '</div>'
        : '<details class="card pad member-perms pf"' + (open ? ' open' : '') + '><summary><span class="b">Permissions</span><span class="hint">' + permSummary({ role, perms: over }) + '</span></summary>' + (Object.keys(over).length ? '<button type="button" class="btn sm ghost" id="mReset">Reset to role</button>' : '') +
      Object.entries(groups).map(([g, ps]) => '<div class="tiny b faint" style="text-transform:uppercase;letter-spacing:.05em;margin-top:8px">' + g + '</div><div class="perm-grid">' + ps.map(([k, l]) => '<label><input type="checkbox" data-perm="' + k + '"' + (eff[k] ? ' checked' : '') + '>' + esc(l) + (k in over ? ' <span class="badge acc">custom</span>' : '') + '</label>').join('') + '</div>').join('') + '</details>') +
      (isNew ? '' : '<label class="toggle"><input type="checkbox" name="mActive"' + (v.mActive ? ' checked' : '') + '>Can log in to the app</label>');
    $('#mRole', host).onchange = (e) => { keep(); role = e.target.value; over = {}; draw(); };
    if ($('#mReset', host)) $('#mReset', host).onclick = () => { keep(); over = {}; draw(); };
    $$('[data-perm]', host).forEach((c) => (c.onchange = () => { const base = KC.permsFor({ role }, S().roles); const k = c.dataset.perm; if (c.checked === base[k]) delete over[k]; else over[k] = c.checked; keep(); draw(); }));
  };
  draw();
  return { read() {
    keep(); let rider;
    if (saas && isNew && (!v.mLogin || !v.mPass)) { toast('Name, login and password are required', true); return null; }
    if (role === 'rider') {
      rider = { pct: String(v.rdPct).trim() === '' ? '' : num(v.rdPct), limit: String(v.rdLimit).trim() === '' ? null : num(v.rdLimit), pay: v.rdPay };
      const bad = KC.riderCheck(rider); if (bad) { toast(bad, true); return null; } over = {};
    }
    const same = !isNew && role === u.role && JSON.stringify(over) === JSON.stringify(u.perms || {}) && !v.mPass && v.mEmail === (u.email || '') && v.mActive === (u.active !== false) &&
      (!rider || (!!rd0 && rider.pct === num(rd0.pct) && rider.limit === (rd0.limit === undefined || rd0.limit === '' ? null : rd0.limit) && rider.pay === rd0.pay));
    return { login: v.mLogin, password: v.mPass, email: v.mEmail, sendEmail: !!v.mSend, role, rider, perms: over, active: v.mActive, same };
  } };
}
/** Save a login. m: {name, locationId, …loginBox.read()}. Returns the person's user id, or '' after telling why not. */
async function saveLogin(u, m) {
  try {
    if (K.info.mode !== 'saas') {
      const old = K.raw.members.find((x) => x.id === u.id); const stamp = old ? {} : { approvedAt: new Date().toISOString(), approvedBy: K.me.name || '' };
      if (!(await save('members', Object.assign({}, old, stamp, { id: u.id, name: m.name || 'Team member', role: m.role, perms: m.perms, active: m.active, locationId: m.locationId })))) return '';
      if (!old) { try { await K.store.del('requests', u.id); } catch (e) { } toast('Access granted'); } else toast('Saved');
      return u.id;
    }
    const b = { name: m.name, role: m.role, rider: m.rider, perms: m.perms, locationId: m.locationId, email: m.email, sendEmail: m.sendEmail };
    const r = u.id ? await K.store.req('PATCH', '/api/users/' + u.id, Object.assign(b, { active: m.active, password: m.password || undefined })) : await K.store.req('POST', '/api/users', Object.assign(b, { login: m.login, password: m.password }));
    if (u.id) emailToast('Saved', r.email, 'the new password'); else emailToast('Added', r.email, 'their login and password');
    return u.id || r.user.id;
  } catch (e) { toast(isNetErr(e) ? 'No internet: a login can only be added or changed online' : e.message, true); return ''; }
}
A.reqApprove = (el) => { const r = K.raw.requests.find((x) => x.id === el.dataset.id); empSheet({ id: KC.staffIdOf(r.id), userId: r.id, name: r.name || '', locationId: K.loc, _new: true }, { request: r }); };
A.reqDismiss = async (el) => { try { await K.store.del('requests', el.dataset.id); K.raw.requests = K.raw.requests.filter((x) => x.id !== el.dataset.id); render(true); } catch (e) { toast('Could not dismiss', true); } };
/** Tell the owner whether the login email went out. */
function emailToast(what, e, thing) {
  const st = e && e.status;
  if (st === 'sent' || st === 'duplicate') return toast(what + ' — ' + thing + ' emailed to ' + e.to);
  if (st === 'skipped') return toast(what + ' — email is not set up on the server yet, so give them ' + thing + ' yourself', true);
  if (st === 'failed') return toast(what + ', but the email failed (' + (e.error || 'unknown error') + ') — give them ' + thing + ' yourself', true);
  if (st === 'no_email') return toast(what + ' — add an email address to send ' + thing + ' by email. Give it to them yourself for now.');
  toast(what + (thing === 'their login and password' ? ' — give them their login and password' : ''));
}
A.roleEdit = (el) => {
  const key = el.dataset.k; const R = ROLES_NOW(); const r = key ? R[key] : { label: '', perms: KC.ROLES.sales.perms.slice() };
  const builtIn = key && KC.ROLES[key]; const used = key ? loginList().filter((m) => m.role === key).length : 0;
  let perms = new Set(r.perms);
  const sh = openSheet({ title: key ? 'Edit role: ' + r.label : 'New role', body: '', foot: (key ? (builtIn ? '<button class="btn" id="rlReset">Reset to default</button>' : '<button class="btn danger" id="rlDel">' + ic('trash') + '</button>') : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="rlSave">Save role</button>' });
  const groups = {}; teamPerms().forEach(([k, l, g]) => (groups[g] = groups[g] || []).push([k, l]));
  setSheetBody(sh, '<div class="col">' + field('Role name', inp('rlName', r.label, 'placeholder="e.g. Cashier, Store keeper, Branch manager"')) + (used ? '<div class="tiny muted">' + used + ' person(s) have this role — changes apply to them at once (except their personal on/off switches).</div>' : '') +
    '<div class="card pad">' + Object.entries(groups).map(([g, ps]) => '<div class="tiny b faint" style="text-transform:uppercase;letter-spacing:.05em;margin-top:8px">' + g + '</div><div class="perm-grid">' + ps.map(([k, l]) => '<label><input type="checkbox" data-rp="' + k + '"' + (perms.has(k) ? ' checked' : '') + '>' + esc(l) + '</label>').join('') + '</div>').join('') + '</div></div>');
  const write = async (rolesObj) => { const ok = await saveSettings({ roles: rolesObj }); if (ok) { resolveAccess(); closeSheet(); render(true); toast('Roles saved'); } };
  // how much stock this role may see
  const capNow = r.stockCap === undefined || r.stockCap === null || r.stockCap === '' ? 'all' : r.stockCap === 'hide' ? 'hide' : 'cap';
  $('.col', sh).insertAdjacentHTML('beforeend', '<div class="card pad"><div class="b small mb">Stock this role can see</div><div class="seg" id="rlCapSeg">' + [['all', 'Full counts'], ['cap', 'Up to a number'], ['hide', 'No numbers']].map(([k, l]) => '<button type="button" data-cap="' + k + '" class="' + (capNow === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
    '<div class="row mt' + (capNow === 'cap' ? '' : ' hide') + '" id="rlCapN" style="align-items:center;gap:8px"><span class="small">Show at most</span>' + inp('rlCap', capNow === 'cap' ? r.stockCap : 30, 'inputmode="numeric" style="width:90px"') + '<span class="small">— e.g. 1,000 bottles show as “30+”</span></div>' +
    '<p class="hint mt">People with this role see stock counts this way on the POS, when selling and in the stock list. The owner always sees everything.</p></div>');
  let capMode = capNow; sh.addEventListener('click', (e) => { const b = e.target.closest('[data-cap]'); if (!b) return; capMode = b.dataset.cap; $$('[data-cap]', sh).forEach((x) => x.classList.toggle('on', x === b)); $('#rlCapN', sh).classList.toggle('hide', capMode !== 'cap'); });
  const capVal = () => capMode === 'hide' ? 'hide' : capMode === 'cap' ? Math.max(1, Math.round(num(formVals(sh).rlCap)) || 30) : '';
  $('#rlSave', sh).onclick = async () => {
    const name = formVals(sh).rlName; if (!name) return toast('Give the role a name', true);
    const ps = $$('[data-rp]', sh).filter((c) => c.checked).map((c) => c.dataset.rp);
    const k = key || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || uid('role_');
    if (!key && R[k]) return toast('A role with this name already exists', true);
    const rr = { label: name, perms: ps, v: 3 }; const cv = capVal(); if (cv !== '') rr.stockCap = cv;
    await write(Object.assign({}, S().roles || {}, { [k]: rr }));
  };
  if ($('#rlReset', sh)) $('#rlReset', sh).onclick = async () => { const o = Object.assign({}, S().roles || {}); delete o[key]; await write(o); };
  if ($('#rlDel', sh)) $('#rlDel', sh).onclick = async () => { if (used) return toast('Move its ' + used + ' person(s) to another role first', true); if (!(await confirmBox('Delete the role "' + r.label + '"?', 'Delete', true))) return; const o = Object.assign({}, S().roles || {}); delete o[key]; await write(o); };
};
