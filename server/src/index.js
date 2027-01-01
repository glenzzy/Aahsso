/* Aahsso SaaS API + static frontend.
 * Multi-tenant: every row is scoped by tenant_id taken from the signed JWT, never from the request body. */
require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { q, tx, pool } = require('./db');
const KC = require('../public/compute.js'); // same business logic as the browser
const mailer = require('./mailer');
const { migrate } = require('./migrate');
const billing = require('./billing');
const receipts = require('./receipts');
const momo = require('./fapshi'); // mobile money (Fapshi)
const mountAdmin = require('./admin');
/* The database schema is brought up to date before the first request is served (also on Vercel, where there is no start
   script). If it fails, requests get a clear 503 instead of odd errors, and the next request tries again. */
let schemaReady = null;
const ensureSchema = () => (schemaReady = schemaReady || migrate({ quiet: true }).catch((e) => { schemaReady = null; throw e; }));
if (process.env.MOMO_FEE_TABLES) {
  try {
    const tables = JSON.parse(process.env.MOMO_FEE_TABLES);
    if (tables && typeof tables === 'object' && !Array.isArray(tables)) KC.DEFAULT_SETTINGS.momoFeeTables = tables;
    else console.warn('MOMO_FEE_TABLES ignored: expected a JSON object of method → tiers');
  } catch (e) { console.warn('MOMO_FEE_TABLES is not valid JSON:', e.message); }
}

const PORT = process.env.PORT || 8080;
const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) { console.error('Set JWT_SECRET (16+ chars) in .env'); process.exit(1); }

const COLLECTIONS = ['settings', 'packs', 'products', 'lots', 'shipments', 'customers', 'sales', 'adjustments', 'expenses', 'locations', 'transfers', 'handovers', 'suppliers', 'bills', 'reminders', 'audits', 'assets', 'funders', 'loans', 'capital', 'orders', 'promos', 'staff', 'attendance', 'rota', 'leaves', 'payroll', 'tills', 'losses', 'claims', 'menu', 'areas', 'tables', 'tabs', 'rorders', 'reservations', 'accounts', 'moves', 'closings', 'cargo', 'deposits', 'riders', 'ridercash'];
// Which permissions allow writing each collection (any one of them). Permission model lives in compute.js.
const WRITE_PERMS = {
  settings: ['settings'], products: ['stockEdit', 'purchases'], lots: ['purchases', 'containers'], shipments: ['containers'],
  adjustments: ['stockEdit'], expenses: ['expenses'], customers: ['customers', 'sell'], sales: ['sell', 'payments', 'returns', 'cancel'],
  locations: ['settings'], transfers: ['transfers'], handovers: ['payments', 'handover'], suppliers: ['suppliers', 'purchases', 'containers'],
  bills: ['suppliers', 'purchases', 'containers', 'assets'], reminders: ['reminders'], audits: ['audit', 'stockEdit'], assets: ['assets'],
  funders: ['capital'], loans: ['capital'], capital: ['capital'], // owners, lenders, loans, starting capital
  orders: ['sell', 'payments'], // online-shop orders: staff confirm / reject them
  promos: ['stockEdit'], // promotions: whoever sets prices
  packs: ['stockEdit'], // packs put together from stock (Brocan): whoever sets prices
  staff: ['hr', 'payroll'], rota: ['hr'], payroll: ['payroll'], tills: ['payments', 'handover'],
  losses: ['lossReport', 'stockEdit'], // staff report losses; a manager approves them (checked below)
  claims: ['suppliers', 'purchases', 'containers', 'stockEdit'], // returns to suppliers and claims: money owed back
  cargo: ['containers', 'payments'], // customer goods shipped in our containers, and what the customers pay for it
  attendance: null, leaves: null, // everyone clocks in and asks for leave for themselves (checked below)
  // Bar & Resto
  menu: ['menu'], areas: ['tables'], tables: ['tables', 'serve', 'bills'], tabs: ['serve', 'bills'], rorders: ['serve', 'bills', 'kds'], reservations: ['reservations'],
  // money: where it is kept (banks, tills, wallets — at home or abroad) and money moved between them
  accounts: ['settings', 'capital'], moves: ['capital', 'handover'],
  riders: ['settings'], ridercash: ['settings'], // written by src/riders.js; here only to put a backup back (checked below)
  deposits: ['payments'], // advances: money customers leave before choosing what to buy (Brocan)
  closings: ['payments', 'handover', 'capital'], // closing the day (counted, locked); only the owner reopens one
};
const DELETE_PERMS = { cargo: ['containers'], packs: ['stockEdit'], accounts: ['settings', 'capital'], moves: ['capital', 'handover'], rota: ['hr'], menu: ['menu'], areas: ['tables'], tables: ['tables'], reservations: ['reservations'], products: ['stockEdit'], lots: ['purchases'], shipments: ['containers'], adjustments: ['stockEdit'], expenses: ['expenses'], customers: ['customers'], bills: ['suppliers'], suppliers: ['suppliers'], assets: ['assets'], funders: ['capital'], loans: ['capital'], capital: ['capital'], orders: ['cancel'], promos: ['stockEdit'], staff: ['hr'], attendance: ['hr'], leaves: ['hr'], payroll: ['payroll'] };
const grp = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); // 25,000
const perms = (u) => {
  const f = u.features || {};
  const base = KC.featureOn(f, 'customRoles') ? KC.permsFor({ role: u.role, perms: u.perms || {} }, u.customRoles) : KC.permsFor({ role: u.role }, {}); // no custom roles in the plan → standard roles only
  return KC.permsWithFeatures(base, f); // a permission whose feature is not in the plan is never granted
};
/** 402 when none of the features is in the business's plan */
const planOff = (res, key) => err(res, 402, (billing.FEATURES[key] || 'This feature') + ' is not included in your plan. Upgrade in Billing & subscription to use it.', { code: 'plan_feature', feature: key });
const requireFeature = (...keys) => (req, res, next) => (KC.anyOn(req.user.features, keys) ? next() : err(res, 402, (billing.FEATURES[keys[0]] || 'This feature') + ' is not included in your plan. Upgrade in Billing & subscription to use it.', { code: 'plan_feature', feature: keys[0] }));
// a client may propose a transaction id (offline-created records); otherwise the server makes one
const TXN_RE = /^[A-Za-z0-9][A-Za-z0-9\-]{3,39}$/;
async function tenantSettings(c, tid) {
  const r = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='settings' AND id='main'", [tid])).rows[0];
  return Object.assign({}, KC.DEFAULT_SETTINGS, (r && r.data) || {});
}
const canU = (u, p) => !!perms(u)[p];
const anyU = (u, list) => (list || []).some((p) => canU(u, p));
const cleanEmail = (v) => (mailer.isEmail(v) ? String(v).trim().toLowerCase() : null);
const businessName = async (tid, fallback) => ((await tenantSettings(pool, tid)).businessName || fallback || 'your business');
const ymd = (d) => new Date(d).toISOString().slice(0, 10);
const ID_RE = /^[A-Za-z0-9_\-.:@+~]{1,120}$/;

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression({ filter: (req, res) => req.path !== '/api/stream' && compression.filter(req, res) })); // never buffer the live stream
const origins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (origins.length) app.use(cors({ origin: origins }));
app.use('/api/shop', express.json({ limit: '64kb' })); // public, no login: keep requests small
const jsonBody = express.json({ limit: '25mb' });
app.use(jsonBody);
app.use('/api', (req, res, next) => ensureSchema().then(() => next(), (e) => { console.error('[migrate]', e.message); err(res, 503, 'The server is updating its database. Please try again in a moment.'); }));
mountAdmin(app, { tenantSecret: SECRET, KC }); // platform admin: its own host, accounts, sessions — see src/admin.js

const err = (res, status, error, extra) => res.status(status).json(Object.assign({ error }, extra || {}));
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const sign = (u) => jwt.sign({ uid: u.id, tid: u.tenant_id, role: u.role }, SECRET, { expiresIn: '30d' });

/* ---------- auth ---------- */
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: Number(process.env.AUTH_RATE) || 50 });
app.use('/api/', rateLimit({ windowMs: 60 * 1000, max: Number(process.env.API_RATE_PER_MIN || 1200), standardHeaders: true, legacyHeaders: false }));

/** What a new business starts with, by kind. A Bar & Resto gets its kind of venue, menu categories and the key of its QR menu. */
const num0 = (v) => Number(v) || 0;
/** true when `next` differs from `prev` only in the given keys */
function onlyChanged(prev, next, keys) {
  const all = new Set(Object.keys(prev || {}).concat(Object.keys(next || {}))); keys.forEach((k) => all.delete(k)); all.delete('id');
  for (const k of all) if (JSON.stringify(prev[k] ?? null) !== JSON.stringify(next[k] ?? null)) return false;
  return true;
}
function startSettings(edition, venueType) {
  if (edition === 'store') return { mainLocationName: KC.editionOf('store').loc.main };
  if (edition !== 'resto') return {};
  const vt = KC.VENUE_TYPES.some(([k]) => k === venueType) ? venueType : 'both';
  return { mainLocationName: KC.editionOf('resto').loc.main, venueType: vt, ...(vt === 'bar' ? { categories: KC.BAR_CATEGORIES } : {}), menuCats: KC.MENU_CATS[vt].slice(), menuKey: crypto.randomBytes(6).toString('hex'), qrOn: true };
}
/* ---------- Aahsso Bar & Resto: order numbers — per business, from 001; drinks (bar) and food (kitchen) count separately ---------- */
async function orderNos(c, tid, lines) {
  const sts = ['bar', 'kitchen'].filter((s) => (lines || []).some((l) => (l.station || 'kitchen') === s)); const nos = {};
  for (const s of sts) {
    const r = await c.query('INSERT INTO order_counters (tenant_id, key, n) VALUES ($1,$2,1) ON CONFLICT (tenant_id, key) DO UPDATE SET n = order_counters.n + 1, updated_at = now() RETURNING n', [tid, s]);
    nos[s] = String(r.rows[0].n).padStart(3, '0');
  }
  return { nos, no: nos[sts[0]] || '' };
}
/* ---------- Aahsso Bar & Resto: the menu address /m/<name> (unique on the platform; the old /m/<key> still works) ---------- */
async function menuSlugTaken(c, slug, tid) {
  return (await c.query("SELECT 1 FROM documents WHERE collection='settings' AND id='main' AND tenant_id <> $2 AND (lower(data->>'menuSlug')=$1 OR data->>'menuKey'=$1 OR (data->'menuSlugsOld') ? $1) LIMIT 1", [slug, tid])).rowCount > 0;
}
/** the first free menu address like the one asked for: name, name-2, name-3… */
async function freeMenuSlug(c, want, tid) {
  let base = KC.shopSlugify(want); if (KC.shopSlugError(base)) base = KC.shopSlugify((base || 'my') + '-menu');
  if (KC.shopSlugError(base)) base = 'menu-' + crypto.randomBytes(3).toString('hex');
  if (!(await menuSlugTaken(c, base, tid))) return base;
  const stem = base.slice(0, 36).replace(/-+$/, '');
  for (let n = 2; n < 500; n++) { const cand = stem + '-' + n; if (!(await menuSlugTaken(c, cand, tid))) return cand; }
  return stem + '-' + crypto.randomBytes(2).toString('hex');
}
/** Editions a new business can choose (the platform admin can close one for sign-ups). */
async function signupEditions() { const S = await billing.platformSettings(); return KC.EDITION_KEYS.filter((k) => (S.signup || {})[k] !== false); }
app.get('/api/signup-options', wrap(async (req, res) => {
  const open = await signupEditions();
  res.json({ editions: open.map((k) => { const e = KC.editionOf(k); return { key: e.key, label: e.label, name: e.name, who: e.who, pitch: e.pitch, icon: e.icon, tag: e.tag }; }) });
}));
app.post('/api/auth/register', authLimiter, wrap(async (req, res) => {
  const { businessName, name, login, password, email } = req.body || {}; const venueType = String((req.body || {}).venueType || '');
  if (!businessName || !name || !login || !password) return err(res, 400, 'Business name, your name, login and password are required');
  const open = await signupEditions();
  const asked = String((req.body || {}).edition || '');
  const edition = asked || (open.includes('import') ? 'import' : open[0]); // an older app sends nothing: it only knew importers
  if (!open.includes(edition)) return err(res, 400, open.length === 1 ? KC.editionOf(asked).label + ' is not open for sign-up right now' : 'Choose what you will use Aahsso for');
  if (String(password).length < 6) return err(res, 400, 'Password must be at least 6 characters');
  const l = String(login).trim().toLowerCase();
  if ((await q('SELECT 1 FROM users WHERE login=$1', [l])).rowCount) return err(res, 409, 'This login is already registered');
  const days = billing.FREE_TRIAL_DAYS; // 5-day free trial
  const user = await tx(async (c) => {
    const t = (await c.query("INSERT INTO tenants(name, trial_ends_at, edition) VALUES ($1, now() + ($2 || ' days')::interval, $3) RETURNING id, trial_ends_at", [businessName, String(days), edition])).rows[0];
    await billing.ensureSub(c, t.id, t.trial_ends_at); await billing.syncTenant(c, t.id);
    const u = (await c.query("INSERT INTO users(tenant_id,name,login,password_hash,role,email) VALUES ($1,$2,$3,$4,'owner',$5) RETURNING *", [t.id, name, l, await bcrypt.hash(String(password), 10), cleanEmail(email)])).rows[0];
    const st0 = startSettings(edition, venueType); if (edition === 'resto') st0.menuSlug = await freeMenuSlug(c, businessName, t.id);
    await c.query("INSERT INTO documents(tenant_id,collection,id,data,updated_by) VALUES ($1,'settings','main',$2,$3)", [t.id, JSON.stringify(Object.assign({}, KC.DEFAULT_SETTINGS, { businessName }, st0)), u.id]);
    await c.query("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,after) VALUES ($1,$2,$3,'main','register',$4)", [t.id, u.id, name, JSON.stringify({ edition })]);
    return u;
  });
  const to = mailer.emailOf(user);
  if (to) await mailer.sendEmail(Object.assign({ to, kind: 'welcome', tenantId: user.tenant_id, dedupe: 'welcome:' + user.id }, mailer.T.welcomeOwner({ name, business: businessName, login: l, trialEnds: ymd(Date.now() + days * 864e5), url: mailer.appUrl(req) })));
  res.json({ token: sign(user) });
}));

/* ---------- forgot password: a one-time link by email (only a hash of the token is stored) ---------- */
const RESET_MINUTES = 60;
const tokenHash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
app.post('/api/auth/forgot', authLimiter, wrap(async (req, res) => {
  const l = String((req.body || {}).login || '').trim().toLowerCase();
  const done = () => res.json({ ok: true, message: 'If this account has an email address, a reset link is on its way.' }); // same answer either way
  if (!l) return err(res, 400, 'Type your email or phone');
  const u = (await q('SELECT * FROM users WHERE active AND person_id IS NULL AND (login=$1 OR lower(email)=$1) ORDER BY created_at LIMIT 1', [l])).rows[0];
  const to = mailer.emailOf(u); if (!u || !to) return done();
  const recent = (await q("SELECT count(*)::int AS n FROM password_resets WHERE user_id=$1 AND created_at > now() - interval '1 hour'", [u.id])).rows[0].n;
  if (recent >= 5) return done();
  const token = crypto.randomBytes(32).toString('hex');
  await q("INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES ($1,$2, now() + ($3 || ' minutes')::interval)", [tokenHash(token), u.id, String(RESET_MINUTES)]);
  await mailer.sendEmail(Object.assign({ to, kind: 'password_reset', tenantId: u.tenant_id }, mailer.T.passwordReset({ name: u.name, url: mailer.appUrl(req) + '/?reset=' + token, minutes: RESET_MINUTES })));
  done();
}));
app.post('/api/auth/reset', authLimiter, wrap(async (req, res) => {
  const { token, password } = req.body || {};
  if (!token || !/^[0-9a-f]{64}$/.test(String(token))) return err(res, 400, 'This reset link is not valid. Ask for a new one.');
  if (!password || String(password).length < 6) return err(res, 400, 'Password must be at least 6 characters');
  const row = (await q('SELECT r.user_id FROM password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=$1 AND r.used_at IS NULL AND r.expires_at > now() AND u.active', [tokenHash(token)])).rows[0];
  if (!row) return err(res, 400, 'This reset link has expired or was already used. Ask for a new one.');
  const u = await tx(async (c) => {
    await c.query('UPDATE password_resets SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [row.user_id]); // this link and any older ones
    const x = (await c.query('UPDATE users SET password_hash=$1 WHERE id=$2 RETURNING *', [await bcrypt.hash(String(password), 10), row.user_id])).rows[0];
    await c.query("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action) VALUES ($1,$2,$3,$4,'password_reset')", [x.tenant_id, x.id, x.name, x.location_id || 'main']);
    return x;
  });
  const to = mailer.emailOf(u);
  if (to) await mailer.sendEmail(Object.assign({ to, kind: 'password_changed', tenantId: u.tenant_id }, mailer.T.passwordChanged({ name: u.name, business: await businessName(u.tenant_id), url: mailer.appUrl(req), when: new Date().toUTCString() })));
  res.json({ token: sign(u) });
}));

app.post('/api/auth/login', authLimiter, wrap(async (req, res) => {
  const { login, password } = req.body || {};
  const u = (await q('SELECT * FROM users WHERE login=$1 AND active', [String(login || '').trim().toLowerCase()])).rows[0];
  if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash))) return err(res, 401, 'Wrong login or password');
  await q('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
  await q("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action) VALUES ($1,$2,$3,$4,'login')", [u.tenant_id, u.id, u.name, u.location_id || 'main']);
  res.json({ token: sign(u) });
}));

async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
  try {
    let p; try { p = jwt.verify(token, SECRET); } catch (e) { return err(res, 401, 'Please sign in'); } // only a bad/expired token signs you out
    if (p.ro && !['GET', 'HEAD'].includes(req.method)) return err(res, 403, 'Aahsso support view is read-only — nothing can be changed', { code: 'read_only' });
    const u = (await q('SELECT u.id,u.tenant_id,u.name,coalesce(lp.login,u.login) AS login,u.email,u.role,u.perms,u.location_id,u.active,u.person_id,t.name AS tenant_name,t.edition,t.plan,t.status,t.trial_ends_at,t.paid_until,t.grace_days FROM users u JOIN tenants t ON t.id=u.tenant_id LEFT JOIN users lp ON lp.id=u.person_id WHERE u.id=$1', [p.uid])).rows[0];
    if (!u || !u.active) return err(res, 401, 'Session expired');
    u.customRoles = await rolesOfTenant(u.tenant_id);
    if (p.ro) u.supportView = { by: p.impName || 'Aahsso support', until: new Date(p.exp * 1000).toISOString() };
    u.ent = await billing.limitsFor(pool, u.tenant_id); u.features = u.ent.features; // what the plan includes
    req.user = u; next();
  } catch (e) { console.error('[auth]', e.message); return err(res, 500, 'Server error — please try again'); } // e.g. database down: keep the session
}
// Subscription gate: reading stays allowed so a business can always export its data.
function subscriptionOk(u) {
  if (u.status === 'suspended') return false;
  const now = Date.now();
  if (u.plan === 'trial') return !u.trial_ends_at || new Date(u.trial_ends_at).getTime() > now;
  return !u.paid_until || new Date(u.paid_until).getTime() > now - (u.grace_days ?? 7) * 864e5; // grace period after the paid period ends
}
const requireActive = (req, res, next) => (req.user.ent && req.user.ent.needsPlan && !req.user.supportView) ? err(res, 402, 'Choose a plan to start using Aahsso.', { code: 'choose_plan' }) : subscriptionOk(req.user) ? next() : err(res, 402, 'Subscription inactive — renew to keep recording. You can still view and export your data.', { code: 'subscription' });
const requireRole = (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : err(res, 403, 'Not allowed for your role');
const requirePerm = (p) => (req, res, next) => canU(req.user, p) ? next() : err(res, 403, 'You do not have permission for this');

app.post('/api/me/password', auth, authLimiter, wrap(async (req, res) => {
  const { current, password } = req.body || {};
  if (!password || String(password).length < 6) return err(res, 400, 'New password must be at least 6 characters');
  const pid = personOf(req.user); // a linked business: the password is the person's own
  const row = (await q('SELECT password_hash FROM users WHERE id=$1', [pid])).rows[0];
  if (!(await bcrypt.compare(String(current || ''), row.password_hash))) return err(res, 400, 'Current password is wrong', { code: 'bad_password' });
  await q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(String(password), 10), pid]);
  const to = mailer.emailOf(req.user);
  if (to) await mailer.sendEmail(Object.assign({ to, kind: 'password_changed', tenantId: req.user.tenant_id }, mailer.T.passwordChanged({ name: req.user.name, business: await businessName(req.user.tenant_id, req.user.tenant_name), url: mailer.appUrl(req), when: new Date().toUTCString() })));
  res.json({ ok: true });
}));
/* own email address (notifications, password reset) */
app.patch('/api/me', auth, wrap(async (req, res) => {
  const { email, name } = req.body || {};
  if (email !== undefined && email !== '' && email !== null && !mailer.isEmail(email)) return err(res, 400, 'Type a valid email address');
  if (name !== undefined && (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80)) return err(res, 400, 'Type your name (2 to 80 letters)');
  const pid = personOf(req.user); // the same person in each of their businesses
  if (email !== undefined) await q('UPDATE users SET email=$1 WHERE id=$2 OR person_id=$2', [cleanEmail(email), pid]);
  if (name !== undefined) await q('UPDATE users SET name=$1 WHERE id=$2 OR person_id=$2', [name.trim(), pid]);
  res.json({ ok: true, email: email !== undefined ? cleanEmail(email) : req.user.email || '', name: name !== undefined ? name.trim() : req.user.name });
}));
/* Help & Support: a message to the Aahsso team (by email, with the sender as reply-to) */
const SUPPORT = () => ({ email: process.env.SUPPORT_EMAIL || '', whatsapp: String(process.env.SUPPORT_WHATSAPP || '').replace(/[^\d]/g, '') });
const supportLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
app.post('/api/support', auth, supportLimiter, wrap(async (req, res) => {
  const { topic, message, page } = req.body || {};
  const msg = String(message || '').trim();
  if (msg.length < 5) return err(res, 400, 'Tell us a bit more (at least a few words)');
  const to = SUPPORT().email; const u = req.user; const reply = mailer.emailOf(u);
  const tk = (await q('INSERT INTO support_tickets (tenant_id, user_id, user_name, email, topic, page) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [u.tenant_id, u.id, u.name, reply, String(topic || 'Question').slice(0, 80), String(page || '').slice(0, 60)])).rows[0];
  await q("INSERT INTO support_messages (ticket_id, author, author_name, body) VALUES ($1,'user',$2,$3)", [tk.id, u.name, msg.slice(0, 4000)]);
  if (!to || !mailer.enabled()) return res.json({ ok: true, replyTo: reply || '', ticket: tk.id });
  const r = await mailer.sendEmail(Object.assign({ to, kind: 'support', tenantId: u.tenant_id, replyTo: reply || undefined }, mailer.T.support({ business: u.tenant_name, from: u.name, login: u.login, email: reply || '', role: u.role, plan: u.plan + (u.status !== 'active' ? ' (' + u.status + ')' : ''), topic: String(topic || 'Question').slice(0, 80), message: msg.slice(0, 4000), page: String(page || '').slice(0, 60), tenantId: u.tenant_id })));
  res.json({ ok: true, replyTo: reply || '', ticket: tk.id, emailed: r.status }); // the ticket is saved even if the email failed
}));
billing.mountTenant(app, { auth, wrap, err, canU, tx, momo });

/* ---------- Aahsso Bar & Resto: the drinks catalog (seeded by `npm run seed:drinks`, migration 028) ---------- */
let drinksCache = null; // { at, etag, body } — the list changes only when it is seeded again
let drinksSeeding = null;
/** a new database (local, Neon, a fresh deploy) has an empty catalog: fill it once from server/data/drinks-cm.json */
async function drinksEnsure(market) {
  if ((await pool.query('SELECT 1 FROM drinks_catalog WHERE market=$1 LIMIT 1', [market])).rowCount) {
    // a newer file (new drinks, photos…) is seeded again on its own: no manual step after a deploy
    let fileVer = null; try { fileVer = require('./drinks-seed').loadDrinksFile(require('./drinks-seed').DEFAULT_FILE).d.version || null; } catch (e) { return; }
    const v = (await pool.query("SELECT value FROM drinks_catalog_meta WHERE market=$1 AND key='version'", [market])).rows[0];
    if (!fileVer || (v && v.value === fileVer)) return;
  }
  if (!drinksSeeding) drinksSeeding = require('./drinks-seed').seedDrinks({ log: (m) => console.log('[drinks]', m) }).finally(() => { drinksSeeding = null; });
  await drinksSeeding;
}
app.get('/api/drinks', auth, wrap(async (req, res) => {
  const market = 'CM';
  if (!drinksCache || Date.now() - drinksCache.at > 10 * 60e3) {
    try { await drinksEnsure(market); } catch (e) { console.error('[drinks] could not fill the catalog:', e.message); }
    const [rows, meta] = await Promise.all([
      pool.query('SELECT * FROM drinks_catalog WHERE market=$1 AND active ORDER BY sort, name', [market]),
      pool.query('SELECT key, value, updated_at FROM drinks_catalog_meta WHERE market=$1', [market]),
    ]);
    const m = Object.fromEntries(meta.rows.map((r) => [r.key, r.value]));
    const n = (v) => (v === null || v === undefined ? undefined : Number(v));
    const items = rows.rows.map((r) => {
      const x = { sku: r.sku, name: r.name, cat: r.category, sub: r.subcategory, brand: r.brand, variant: r.variant, ml: r.volume_ml, pack: r.packaging, returnable: r.returnable || undefined, perCase: r.units_per_case, abv: n(r.abv),
        country: r.origin_country, region: r.region, grape: r.grape_style, sweetness: r.sweetness, producer: r.producer, supplier: r.supplier, tier: r.price_tier, cost: r.cost_xaf, priceBar: r.price_bar_xaf, priceLounge: r.price_lounge_xaf,
        byGlass: r.by_glass || undefined, pourMl: r.pour_ml, pours: n(r.pours_per_unit), barcode: r.barcode, confidence: r.confidence, notes: r.notes, img: r.image_url, imgBy: r.image_credit };
      Object.keys(x).forEach((k) => (x[k] === null || x[k] === undefined) && delete x[k]); return x;
    });
    const cats = (m.categories || []).map((c) => c.name).concat([...new Set(items.map((i) => i.cat))].filter((c) => !(m.categories || []).some((x) => x.name === c)));
    const categories = cats.map((c) => ({ name: c, subs: [...new Set(items.filter((i) => i.cat === c && i.sub).map((i) => i.sub))], count: items.filter((i) => i.cat === c).length })).filter((c) => c.count);
    const body = JSON.stringify({ title: m.title || 'Drinks catalog', country: market, currency: m.currency || 'XAF', version: m.version || null, notes: m.notes || [], categories, packaging: m.packaging || [], priceTiers: m.priceTiers || [], sweetness: m.sweetness || [], confidence: m.confidence || [], suppliers: m.suppliers || [], items });
    const last = [rows.rows.reduce((a, r) => Math.max(a, +new Date(r.updated_at)), 0), meta.rows.reduce((a, r) => Math.max(a, +new Date(r.updated_at)), 0)].join('-');
    drinksCache = { at: items.length ? Date.now() : 0, // an empty list is asked again next time
      etag: '"dk-' + items.length + '-' + last + '"', body };
  }
  res.set('Cache-Control', 'private, no-cache'); res.set('ETag', drinksCache.etag);
  if (req.headers['if-none-match'] === drinksCache.etag) return res.status(304).end();
  res.type('json').send(drinksCache.body);
}));
billing.onVenue = (tid) => broadcast(tid, 'settings', 'main');
const billingNews = (tid, id) => { broadcast(tid, 'billing', id); q("INSERT INTO audit_log(tenant_id, action, collection, doc_id) VALUES ($1, 'payment', 'billing', $2)", [tid, String(id || '')]).catch(() => {}); };
billing.onPaid = (tid) => billingNews(tid, 'paid'); // an invoice was paid (MoMo, or the team confirmed it): a business choosing its plan opens the app
momo.onSettled = (tid, p) => billingNews(tid, p.id); // a mobile money payment was approved / declined: the Pay window updates at once // a Bar & Resto plan changed the venue: open apps reload settings
momo.mount(app, { auth, wrap, err, guard: (req, res, next) => (['owner', 'admin'].includes(req.user.role) || canU(req.user, 'settings') ? next() : err(res, 403, 'Only the owner or an admin can manage billing')) });
app.get('/api/email/status', auth, (req, res) => res.json({ enabled: mailer.enabled(), from: mailer.enabled() ? mailer.FROM() : '' }));
app.get('/api/me', auth, wrap(async (req, res) => {
  const u = req.user; const sub = await billing.getSub(pool, u.tenant_id); const lim = await billing.limitsFor(pool, u.tenant_id);
  const pin = (await q('SELECT approval_pin_hash IS NOT NULL AS has FROM users WHERE id=$1', [u.id])).rows[0];
  res.json({ user: { id: u.id, name: u.name, login: u.login, email: u.email || '', emailTo: mailer.emailOf(u) || '', role: u.role, perms: u.perms || {}, locationId: u.location_id || 'main', effective: perms(u), approvalPin: !!(pin && pin.has) }, tenant: { id: u.tenant_id, name: u.tenant_name, edition: KC.editionOf(u.edition).key, plan: u.plan, status: u.status, trialEndsAt: u.trial_ends_at, paidUntil: u.paid_until, active: subscriptionOk(u) }, emailEnabled: mailer.enabled(), support: SUPPORT(),
    subscription: sub ? { planId: sub.plan_id, planName: sub.plan_name, planVenue: sub.plan_venue || null, status: sub.status, statusLabel: billing.STATUS_LABEL[sub.status], cycle: sub.cycle, periodEnd: sub.current_period_end, trialEndsAt: sub.trial_ends_at } : null,
    edition: lim.edition, limits: lim.limits, features: lim.features, trial: !!lim.trial, needsPlan: !!lim.needsPlan, supportView: u.supportView || null, receiptScan: receipts.configured(),
    businesses: u.supportView ? [] : await myBusinesses(u), canAddBusiness: !u.supportView && u.role === 'owner' });
}));

/* ---------- one person, several businesses (e.g. an Aahsso Brocan and an Aahsso Store) ----------
 * The person signs in once. Each extra business gets an owner account linked to them (users.person_id) with no login
 * of its own; switching hands out a session for that account. Password, name and email are shared. */
const personOf = (u) => u.person_id || u.id;
async function myBusinesses(u) {
  const pid = personOf(u);
  return (await q("SELECT u.tenant_id AS id, t.name, t.edition, u.role, d.data->>'venueType' AS vt FROM users u JOIN tenants t ON t.id=u.tenant_id LEFT JOIN documents d ON d.tenant_id=t.id AND d.collection='settings' AND d.id='main' WHERE (u.id=$1 OR u.person_id=$1) AND u.active ORDER BY u.created_at", [pid])).rows
    .map((b) => ({ id: b.id, name: b.name, edition: KC.editionOf(b.edition).key, venueType: b.vt || undefined, label: KC.editionLabel(b.edition, b.vt), role: b.role, current: b.id === u.tenant_id }));
}
/** May this person add one more business of each kind? The plans of the businesses of that kind decide
 *  (Stores on an Aahsso Store plan, Warehouses on a Brocan plan; the most generous one counts; empty = no limit).
 *  The first business of a kind is always allowed. The platform cap (admin Settings) is a safety limit over all kinds. */
async function addRoom(mine) {
  const cap = (await billing.platformSettings()).maxBusinesses; const out = {};
  for (const ed of KC.EDITION_KEYS) {
    const same = mine.filter((b) => b.edition === ed); const word = (n) => KC.locWord(ed, n);
    // only businesses on a plan decide (a new one still on its free trial has no plan yet, and must not lift the limit)
    let max = Infinity, plan = '', planned = false;
    for (const b of same) {
      const l = await billing.limitsFor(pool, b.id); if (!l.plan) continue;
      const v = Number(l.limits.maxBusinesses); if (!planned) { max = 0; planned = true; }
      if (!v) { max = Infinity; break; } if (v > max) { max = v; plan = l.plan; }
    }
    if (mine.length >= cap) out[ed] = { ok: false, code: 'max_businesses', why: 'You can have up to ' + cap + ' businesses in all. Contact Aahsso support for more.' };
    else if (same.length >= max) out[ed] = { ok: false, code: 'plan_limit', max, used: same.length, why: 'Your ' + KC.editionOf(ed).label + ' plan' + (plan ? ' (' + plan + ')' : '') + ' allows ' + word(max) + ' — you have ' + same.length + '. Upgrade that plan in Billing & subscription to add more.' };
    else out[ed] = { ok: true, max: max === Infinity ? null : max, used: same.length };
  }
  return out;
}
app.get('/api/businesses/room', auth, wrap(async (req, res) => {
  if (req.user.supportView || req.user.role !== 'owner') return res.json({ room: {} });
  res.json({ room: await addRoom(await myBusinesses(req.user)) });
}));
const bizLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
app.post('/api/businesses', auth, bizLimiter, wrap(async (req, res) => {
  const u = req.user; const b = req.body || {};
  if (u.supportView) return err(res, 403, 'Not in the support view');
  if (u.role !== 'owner') return err(res, 403, 'Only the owner of a business can add another business');
  const name = String(b.businessName || '').trim().slice(0, 80); if (name.length < 2) return err(res, 400, 'Type the name of the new business');
  const open = await signupEditions(); const edition = String(b.edition || '');
  if (!KC.EDITION_KEYS.includes(edition)) return err(res, 400, 'Choose Aahsso Brocan or Aahsso Store');
  if (!open.includes(edition)) return err(res, 400, KC.editionOf(edition).label + ' is not open for new businesses right now');
  const mine = await myBusinesses(u); const room = (await addRoom(mine))[edition];
  if (!room.ok) return err(res, 402, room.why, { code: room.code });
  const pid = personOf(u); const me = (await q('SELECT name, email, login FROM users WHERE id=$1', [pid])).rows[0];
  const days = billing.FREE_TRIAL_DAYS;
  const user = await tx(async (c) => {
    const t = (await c.query("INSERT INTO tenants(name, trial_ends_at, edition) VALUES ($1, now() + ($2 || ' days')::interval, $3) RETURNING id, trial_ends_at", [name, String(days), edition])).rows[0];
    await billing.ensureSub(c, t.id, t.trial_ends_at); await billing.syncTenant(c, t.id);
    const x = (await c.query("INSERT INTO users(tenant_id,name,login,password_hash,role,email,person_id) VALUES ($1,$2,$3,$4,'owner',$5,$6) RETURNING *",
      [t.id, me.name, 'link:' + crypto.randomUUID(), await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10), mailer.emailOf(me), pid])).rows[0];
    const st0 = startSettings(edition, String(b.venueType || '')); if (edition === 'resto') st0.menuSlug = await freeMenuSlug(c, name, t.id);
    await c.query("INSERT INTO documents(tenant_id,collection,id,data,updated_by) VALUES ($1,'settings','main',$2,$3)", [t.id, JSON.stringify(Object.assign({}, KC.DEFAULT_SETTINGS, { businessName: name }, st0)), x.id]);
    await c.query("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,after) VALUES ($1,$2,$3,'main','register',$4)", [t.id, x.id, me.name, JSON.stringify({ edition, addedFrom: u.tenant_id })]);
    await c.query("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,after) VALUES ($1,$2,$3,'main','business_added',$4)", [u.tenant_id, u.id, u.name, JSON.stringify({ name, edition })]);
    return x;
  });
  res.json({ token: sign(user), business: { id: user.tenant_id, name, edition } });
}));
app.post('/api/businesses/switch', auth, wrap(async (req, res) => {
  const u = req.user; if (u.supportView) return err(res, 403, 'Not in the support view');
  const tid = String((req.body || {}).tenantId || '');
  const x = (await q('SELECT * FROM users WHERE tenant_id::text=$2 AND (id=$1 OR person_id=$1) AND active', [personOf(u), tid])).rows[0];
  if (!x) return err(res, 404, 'You do not have access to this business');
  await q('UPDATE users SET last_login_at=now() WHERE id=$1', [x.id]);
  await q("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action) VALUES ($1,$2,$3,$4,'login')", [x.tenant_id, x.id, x.name, x.location_id || 'main']);
  res.json({ token: sign(x) });
}));

/* ---------- live updates (Server-Sent Events) ---------- */
// Two sources, so it works on one long-running server AND on Vercel (many short-lived instances):
//  1. in-memory push — instant when the writer and the listener are on the same instance;
//  2. the audit log in Postgres, checked every few seconds — reaches listeners on any instance.
// Each event carries the audit cursor as its id; when the stream is closed (Vercel time limit) the browser
// reconnects with Last-Event-ID and continues from there, so nothing is missed in between.
const streams = new Map(); // tenantId -> Set(res)
const STREAM_POLL_MS = Number(process.env.STREAM_POLL_MS || 3000);
const STREAM_MAX_MS = Number(process.env.STREAM_SECONDS || (process.env.VERCEL ? 50 : 0)) * 1000; // 0 = never close
const OVERLAP_MS = 20000; // a transaction may commit a little after its audit timestamp
// rows written alongside another collection without their own audit row
const ALSO_REFRESH = { transfers: ['adjustments'] };
app.get('/api/stream', auth, (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const tid = req.user.tenant_id;
  const set = streams.get(tid) || new Set(); set.add(res); streams.set(tid, set);
  const lastId = Number(req.headers['last-event-id'] || req.query.since);
  let cursor = lastId > 0 && lastId > Date.now() - 24 * 3600e3 ? lastId : null; // null → start from the database's "now"
  const seen = new Map(); // audit id -> at (ms), only within the overlap window
  let closed = false, busy = false;
  const poll = async () => {
    if (closed || busy) return; busy = true;
    try {
      if (cursor === null) { cursor = Number((await q('SELECT (extract(epoch from now()) * 1000)::bigint AS ms')).rows[0].ms); busy = false; return; }
      const rows = (await q('SELECT id, collection, action, (extract(epoch from at) * 1000)::bigint AS ms FROM audit_log WHERE tenant_id=$1 AND at > to_timestamp($2 / 1000.0) ORDER BY at LIMIT 500', [tid, cursor - OVERLAP_MS])).rows;
      const cols = new Set(); let all = false;
      for (const r of rows) {
        const ms = Number(r.ms); if (ms > cursor) cursor = ms;
        if (seen.has(String(r.id))) continue; seen.set(String(r.id), ms);
        if (r.action === 'import') all = true;
        else if (r.collection) { cols.add(r.collection); (ALSO_REFRESH[r.collection] || []).forEach((c) => cols.add(c)); }
      }
      seen.forEach((ms, k) => { if (ms < cursor - OVERLAP_MS - 5000) seen.delete(k); });
      if (!closed && (all || cols.size)) {
        if (all) res.write('id: ' + cursor + '\ndata: {}\n\n');
        else cols.forEach((col) => res.write('id: ' + cursor + '\ndata: ' + JSON.stringify({ col }) + '\n\n'));
      }
    } catch (e) { console.warn('[stream] poll failed:', e.message); }
    busy = false;
  };
  const pollT = setInterval(poll, STREAM_POLL_MS);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  const stop = () => { if (closed) return; closed = true; clearInterval(pollT); clearInterval(ping); clearTimeout(endT); set.delete(res); };
  // close a little before the platform would kill the function; the browser reconnects with Last-Event-ID
  const endT = STREAM_MAX_MS ? setTimeout(async () => { await poll(); res.write('id: ' + cursor + '\n\n'); stop(); res.end(); }, STREAM_MAX_MS) : null;
  poll(); // start the cursor now, or catch up on whatever happened while reconnecting
  req.on('close', stop);
});
function broadcast(tid, col, id) { forgetTenant(tid); (streams.get(tid) || new Set()).forEach((r) => r.write('data: ' + JSON.stringify({ col, id }) + '\n\n')); }

/* ---------- data ---------- */
const colOk = (req, res, next) => COLLECTIONS.includes(req.params.col) ? next() : err(res, 404, 'Unknown collection');

/** what this user may see of a collection's documents (prices, costs, other people's sales, HR…). `ctx` is per request
 *  (computeAll done once even when several collections need it). */
/** an advance used on a colleague's sale: enough for the till to know what the customer still holds, nothing more */
const advUse = (d) => { const a = (d.payments || []).filter((p) => p.method === KC.ADVANCE); return a.length ? { customerId: d.customerId, payments: a.map((p) => ({ id: p.id, method: p.method, amount: p.amount, date: p.date })) } : {}; };
async function docsFor(u, col, rows, ctx) {
  let docs = rows.map((x) => Object.assign({}, x.data, { id: x.id }));
  if (KC.isRider(u)) return riders.docs(u, col, docs); // their deliveries come from /api/rider/me
  const P = perms(u);
  if (col === 'ridercash' && !P.handover && !P.reports && !P.capital) docs = [];
  if (col === 'riders' && !P.handover && !P.team) docs = docs.map((d) => ({ id: d.id, name: d.name, locationId: d.locationId, active: d.active })); // enough to choose one
  if (col === 'sales' && !P.salesAll) {
    // Other people's sales are reduced to what stock calculations need: no customers, prices or payments.
    docs = docs.map((d) => d.createdById === u.id ? d : { id: d.id, _hidden: true, status: d.status, date: d.date, createdById: d.createdById, locationId: d.locationId, // the branch: stock per branch depends on it
      lines: (d.lines || []).map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: 0, alloc: l.alloc, returns: (l.returns || []).map((x) => ({ qty: x.qty, restock: x.restock, alloc: x.alloc })) })), payments: [],
      ...advUse(d) });
  }
  if (!P.costs) {
    if (col === 'lots') docs = docs.map((d) => Object.assign({}, d, { unitCost: 0, unitTax: 0, regularPrice: null, costLog: (d.costLog || []).map((e) => ({ at: e.at, by: e.by, sold: e.sold, before: { qty: e.before && e.before.qty }, after: { qty: e.after && e.after.qty } })) }));
    if (col === 'sales') docs = docs.map((d) => Object.assign({}, d, { lines: (d.lines || []).map((l) => Object.assign({}, l, { alloc: (l.alloc || []).map((a) => ({ lotId: a.lotId, qty: a.qty })) })) }));
    if (col === 'shipments') docs = docs.map((d) => Object.assign({}, d, { costs: [] }));
    if (col === 'products') {
      // Send selling prices already calculated, because this user cannot receive the costs they come from.
      const C = ctx.C || (ctx.C = KC.computeAll(await loadAll(pool, u.tenant_id)));
      docs = docs.map((d) => { const x = C.prodX[d.id] || {}; return Object.assign({}, d, { priceMax: x.priceMax || d.priceMax, priceMin: x.priceMin || d.priceMin, markup: null, minMarkup: null, priceHistory: (d.priceHistory || []).map((e) => Object.assign({}, e, { cost: null })) }); });
    }
    if (col === 'adjustments' || col === 'expenses') docs = col === 'expenses' && !P.expenses ? [] : docs;
  }
  if (col === 'expenses' && !P.expenses && !P.reports) docs = [];
  if ((col === 'bills' || col === 'suppliers') && !P.suppliers && !P.purchases && !P.containers && !P.assets) docs = [];
  if (col === 'handovers' && !P.handover) docs = docs.filter((d) => d.userId === u.id);
  if (col === 'orders' && !P.sell && !P.payments) docs = [];
  if (col === 'assets' && !P.assets) docs = [];
  if (col === 'deposits' && !P.payments && !P.sell && !P.reports) docs = [];
  if ((col === 'funders' || col === 'loans' || col === 'capital') && !P.capital) docs = []; // owners' money and loans: only for people allowed
  if (col === 'moves' && !P.capital && !P.handover && !P.reports) docs = []; // money moved between accounts: for people who handle the money
  if (KC.HIDDEN_WHEN_OFF.includes(col) && !KC.anyOn(u.features, KC.COLLECTION_FEATURE[col])) docs = []; // not in the plan
  const me = KC.staffIdOf(u.id);
  if (col === 'staff') docs = docs.map((d) => {
    if (d.id === me) return d; // your own file, salary included
    if (!P.hr && !P.payroll) return { id: d.id, name: d.name, title: d.title, userId: d.userId, active: d.active, locationId: d.locationId };
    return P.payroll ? d : Object.assign({}, d, { pay: undefined });
  });
  if (col === 'attendance' && !P.hr) docs = docs.filter((d) => d.staffId === me);
  if (col === 'leaves' && !P.hr) docs = docs.filter((d) => d.staffId === me || d.status === 'approved').map((d) => d.staffId === me ? d : { id: d.id, staffId: d.staffId, staffName: d.staffName, type: d.type === 'sick' ? 'other' : d.type, from: d.from, to: d.to, half: d.half, status: d.status });
  if (col === 'payroll' && !P.payroll) docs = docs.filter((d) => d.staffId === me && (d.type === 'advance' || d.status === 'paid'));
  if (col === 'tills' && !P.handover) docs = docs.filter((d) => d.fromId === u.id || d.toId === u.id);
  if (col === 'losses' && !P.stockEdit && !P.reports) docs = docs.filter((d) => d.reportedById === u.id);
  if (col === 'losses' && !P.costs) docs = docs.map((d) => Object.assign({}, d, { lines: (d.lines || []).map((l) => Object.assign({}, l, { unitCost: 0 })) }));
  return docs;
}
/* ---------- IDs people read and type, per business: items P0001, P0002…; containers C001, C002… (numbered in the
 * order they were added). A batch is the two together: P0003-C001 (worked out, never stored). ---------- */
const CODES = { products: { p: 'P', w: 4, what: 'Product ID', who: 'item' }, shipments: { p: 'C', w: 3, what: 'Container ID', who: 'container' } };
const fmtCode = (k, n) => k.p + (String(n).length < k.w ? String(n).padStart(k.w, '0') : String(n));
const maxSql = (col, k) => `SELECT COALESCE(MAX((substring(data->>'code' from '^[${k.p}${k.p.toLowerCase()}]([0-9]{1,9})$'))::bigint), 0) AS m FROM documents WHERE tenant_id=$1 AND collection='${col}'`;
/** gives a code to every item / container that has none (added before codes existed, a backup import, a demo seed) */
async function fillCodes(tid, c, cols) {
  const run = async (k) => {
    let n = 0;
    for (const col of cols || Object.keys(CODES)) {
      const K_ = CODES[col];
      const miss = (await k.query(`SELECT id FROM documents WHERE tenant_id=$1 AND collection='${col}' AND COALESCE(btrim(data->>'code'), '') = '' ORDER BY COALESCE(data->>'createdAt', ''), id`, [tid])).rows;
      if (!miss.length) continue;
      await k.query('SELECT pg_advisory_xact_lock(hashtext($1))', [tid]);
      let m = Number((await k.query(maxSql(col, K_), [tid])).rows[0].m);
      for (const r of miss) { m++; await k.query(`UPDATE documents SET data = data || jsonb_build_object('code', $3::text) WHERE tenant_id=$1 AND collection='${col}' AND id=$2 AND COALESCE(btrim(data->>'code'), '') = ''`, [tid, r.id, fmtCode(K_, m)]); n++; }
    }
    return n;
  };
  return c ? run(c) : tx(run);
}
/** the next free code: one more than the highest number in use */
async function nextCode(c, tid, col) { const K_ = CODES[col]; return fmtCode(K_, Number((await c.query(maxSql(col, K_), [tid])).rows[0].m) + 1); }
app.get('/api/data/:col', auth, colOk, wrap(async (req, res) => {
  const u = req.user, col = req.params.col;
  if (CODES[col]) await fillCodes(u.tenant_id, null, [col]);
  const r = await q('SELECT id, data FROM documents WHERE tenant_id=$1 AND collection=$2', [u.tenant_id, col]);
  res.json({ docs: await docsFor(u, col, r.rows, {}) });
}));
/* many collections in ONE request (the app at start-up, on switching business, and when refreshing): one sign-in check
   and one query instead of ~30 — on serverless each of those could be a cold start */
app.get('/api/data', auth, wrap(async (req, res) => {
  const u = req.user; const cols = [...new Set(String(req.query.cols || '').split(',').filter((c) => COLLECTIONS.includes(c)))];
  if (!cols.length) return err(res, 400, 'Which collections?');
  { const cc = cols.filter((c) => CODES[c]); if (cc.length) await fillCodes(u.tenant_id, null, cc); }
  const r = await q('SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection = ANY($2)', [u.tenant_id, cols]);
  const by = {}; cols.forEach((c) => (by[c] = [])); r.rows.forEach((x) => by[x.collection].push(x));
  const ctx = {}; const out = {};
  for (const c of cols) out[c] = await docsFor(u, c, by[c], ctx);
  res.json({ cols: out });
}));


async function loadAllSales(c, tid) {
  const r = await c.query("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection IN ('sales','tills')", [tid]);
  const out = { sales: [], tills: [] }; r.rows.forEach((x) => out[x.collection].push(Object.assign({}, x.data, { id: x.id }))); return out;
}
/** Plan limits on saved records. Returns {status: 402, error, code} or null. */
/** Stock counts. Counters' entries are merged (two people can count at once: the client sends countsPatch).
 *  In a handover only the incoming person accepts and only the outgoing person agrees (or disputes); someone without
 *  the stock-count permission may do nothing else. Approving, cancelling and charging a shortage need a manager. */
function auditRules(u, P, body, old) {
  const now = new Date().toISOString(); const counter = P.audit || P.stockEdit;
  if (!counter) { // a signer only: keep everything as it was except their own signature
    const h = Object.assign({}, old.handover); const nh = body.handover || {};
    if (u.id === h.toId && nh.toAcceptedAt && !h.toAcceptedAt) h.toAcceptedAt = now;
    if (u.id === h.fromId && (nh.fromAgreedAt || nh.fromDisputedAt) && !h.fromAgreedAt && !h.fromDisputedAt) { if (nh.fromDisputedAt) { h.fromDisputedAt = now; h.fromNote = String(nh.fromNote || '').slice(0, 500); } else h.fromAgreedAt = now; }
    for (const k of Object.keys(body)) delete body[k]; Object.assign(body, old, { handover: h }); return null;
  }
  if (old && ['applied', 'cancelled'].includes(old.status)) return { status: 409, error: 'This stock count is closed' };
  if (['applied', 'cancelled'].includes(body.status) && !P.stockEdit) return { status: 403, error: 'Only a manager can approve or cancel a stock count' };
  if (body.charge && !P.stockEdit) return { status: 403, error: 'Only a manager can charge a shortage' };
  if (old && old.status === 'draft' && body.status === 'draft' && body.countsPatch && typeof body.countsPatch === 'object') {
    const counts = Object.assign({}, old.counts);
    for (const [pid, n] of Object.entries(body.countsPatch)) { if (n === null) delete counts[pid]; else if (Number.isFinite(Number(n)) && Number(n) >= 0) counts[pid] = Math.floor(Number(n)); }
    body.counts = counts; body.counters = [...new Set([].concat(old.counters || [], u.name || []))].slice(0, 20);
  }
  delete body.countsPatch;
  if (old && old.handover) { // signatures belong to their owners
    const h = Object.assign({}, body.handover || old.handover); const o = old.handover;
    ['toAcceptedAt', 'fromAgreedAt', 'fromDisputedAt', 'fromNote'].forEach((k) => { h[k] = o[k]; });
    const nh = body.handover || {};
    if (u.id === o.toId && nh.toAcceptedAt && !o.toAcceptedAt && old.status === 'submitted') h.toAcceptedAt = now;
    if (u.id === o.fromId && old.status === 'submitted' && !o.fromAgreedAt && !o.fromDisputedAt) { if (nh.fromDisputedAt) { h.fromDisputedAt = now; h.fromNote = String(nh.fromNote || '').slice(0, 500); } else if (nh.fromAgreedAt) h.fromAgreedAt = now; }
    if (old.status !== 'draft') { h.fromId = o.fromId; h.fromName = o.fromName; h.toId = o.toId; h.toName = o.toName; }
    body.handover = h;
  } else if (body.handover) { delete body.handover.toAcceptedAt; delete body.handover.fromAgreedAt; delete body.handover.fromDisputedAt; }
  if (body.status === 'applied' && (!old || old.status !== 'applied')) Object.assign(body, { appliedAt: now, appliedBy: u.name, appliedById: u.id });
  return null;
}
/** Loss reports: anyone with lossReport may report one (always "pending"); only a manager (stockEdit) approves or
 *  rejects it, or records one that applies at once. Nothing changes once a loss is decided. */
function lossRules(u, P, body, old) {
  const now = new Date().toISOString(); const st = String(body.status || 'pending');
  if (!['pending', 'approved', 'rejected', 'withdrawn'].includes(st)) return { status: 400, error: 'Unknown status' };
  if (old && old.status !== 'pending') return { status: 409, error: 'This loss was already ' + old.status + ' — it cannot be changed' };
  if ((st === 'approved' || st === 'rejected') && !P.stockEdit) return { status: 403, error: 'Only a manager can approve or reject a loss' };
  if (old && old.reportedById !== u.id && !P.stockEdit) return { status: 403, error: 'You can only change your own loss reports' };
  if (st !== 'rejected' && st !== 'withdrawn') { const bad = KC.lossCheck(body); if (bad) return { status: 400, error: bad }; }
  if (st === 'rejected' && String(body.decisionNote || '').trim().length < 3) return { status: 400, error: 'Say why the loss is rejected' };
  if (!P.costs) { const was = new Map(((old && old.lines) || []).map((l) => [l.productId, l.unitCost])); (body.lines || []).forEach((l) => { l.unitCost = was.get(l.productId) || 0; }); } // costs come from a manager
  Object.assign(body, old ? { reportedById: old.reportedById, reportedBy: old.reportedBy, reportedAt: old.reportedAt, no: old.no } : { reportedById: u.id, reportedBy: u.name, reportedAt: now });
  if (!body.no || !TXN_RE.test(String(body.no))) body.no = KC.newTxnId('LS', body.date);
  if (st === 'approved' || st === 'rejected') Object.assign(body, { decidedById: u.id, decidedBy: u.name, decidedAt: now }); else { delete body.decidedById; delete body.decidedBy; delete body.decidedAt; }
  body.status = st; return null;
}
async function planGuard(c, u, col, body, old) {
  const F = u.features || {};
  const off = (keys) => !KC.anyOn(F, keys) && { status: 402, error: (billing.FEATURES[keys[0]] || 'This feature') + ' is not included in your plan. Upgrade in Billing & subscription to use it.', code: 'plan_feature', feature: keys[0] };
  if (KC.COLLECTION_FEATURE[col]) { const e = off(KC.COLLECTION_FEATURE[col]); if (e) return e; }
  if (col === 'locations' && !old) { const e = off(['branches']); if (e) return e; }
  if (col === 'sales' && body.delivery && body.delivery.mode && body.delivery.mode !== 'pickup' && !(old && old.delivery && old.delivery.mode === body.delivery.mode)) { const e = off(['delivery']); if (e) return e; }
  if (col === 'products' && body.image && body.image !== (old && old.image)) { const e = off(['photos']); if (e) return e; }
  if (col === 'products' && body.images !== undefined) { // the gallery: a list of photos, a few per item
    if (!Array.isArray(body.images) || body.images.length > KC.MAX_PHOTOS || body.images.some((r) => typeof r !== 'string' || r.length > 400000)) return { status: 400, error: 'Up to ' + KC.MAX_PHOTOS + ' photos per item' };
    const was = (old && Array.isArray(old.images)) ? old.images : []; if (body.images.some((r) => !was.includes(r))) { const e = off(['photos']); if (e) return e; }
  }
  if (col === 'settings' && JSON.stringify(body.roles || {}) !== JSON.stringify((old && old.roles) || {})) { const e = off(['customRoles']); if (e) return e; }
  // Bar & Resto: each extra is a plan feature the platform admin switches on or off
  if (col === 'menu' && body.kind === 'portion' && !(old && old.kind === 'portion')) { const e = off(['portions']); if (e) return e; }
  if (col === 'menu' && body.kind === 'recipe' && !(old && old.kind === 'recipe')) { const e = off(['recipes']); if (e) return e; }
  if (col === 'sales' && body.loyalty && !(old && old.loyalty)) { const e = off(['loyalty']); if (e) return e; }
  if (col === 'sales' && body.tabId && body.split && !(old && old.tabId)) { const e = off(['tabsPlus']); if (e) return e; } // tips: every edition
  if (col === 'settings') {
    if (body.happyHour && body.happyHour.on && !(old && old.happyHour && old.happyHour.on)) { const e = off(['happyHour']); if (e) return e; }
    if (body.payFirst && !(old && old.payFirst)) { const e = off(['payFirst']); if (e) return e; }
    if (body.loyaltyOn && !(old && old.loyaltyOn)) { const e = off(['loyalty']); if (e) return e; }
    if (num0(body.serviceCharge) > 0 && !(num0(old && old.serviceCharge) > 0)) { const e = off(['tabsPlus']); if (e) return e; }
  }
  if (col === 'tables' && (!old || old.archived) && !body.archived) return billing.checkLimit(c, u.tenant_id, 'maxTables');
  if (col === 'locations' && !old) return billing.checkLimit(c, u.tenant_id, 'maxLocations');
  if (col === 'products' && !old && !body.archived) return billing.checkLimit(c, u.tenant_id, 'maxProducts');
  if (col === 'products' && old && old.archived && !body.archived) return billing.checkLimit(c, u.tenant_id, 'maxProducts');
  if (col === 'settings') {
    if (body.shopEnabled && !(old && old.shopEnabled)) { const e = await billing.checkLimit(c, u.tenant_id, 'onlineShop'); if (e) return e; }
    if (body.autoReminders && !(old && old.autoReminders)) { const e = await billing.checkLimit(c, u.tenant_id, 'autoReminders'); if (e) return e; }
  }
  if (col === 'payroll') return billing.checkLimit(c, u.tenant_id, 'payroll');
  return null;
}
/** Server rules for staff records. Returns {status, error} to refuse, or null. May correct `body`. */
const settingsOf = async (c, tid) => Object.assign({}, KC.DEFAULT_SETTINGS, ((await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='settings' AND id='main'", [tid])).rows[0] || {}).data || {});
/** staff who must clock in first (the owner never): null when they may work, else the reason */
async function clockGate(c, u) {
  if (u.role === 'owner' || u.supportView) return null; if (!KC.anyOn(u.features, ['attendance'])) return null;
  const S = await settingsOf(c, u.tenant_id); if (!KC.mustClock(S, u.role)) return null;
  const sid = KC.staffIdOf(u.id); const now = new Date(); const day = (k) => { const d = new Date(now.getTime() + k * 864e5); return d.toISOString().slice(0, 10); };
  const ids = [-1, 0, 1].map((k) => 'at_' + day(k) + '_' + sid);
  const rows = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='attendance' AND id = ANY($2)", [u.tenant_id, ids])).rows;
  const nowIso = now.toISOString(); const working = rows.some((r) => { const st = KC.dayState(r.data, nowIso, S); return st.state === 'in' && (Date.now() - Date.parse(st.since)) < 20 * 3600e3; });
  return working ? null : 'Clock in first — Aahsso is locked until you start work';
}
/** the shift someone is planned for on a day (rota entry, else usual shift, else working hours), read from the stored documents */
async function planFor(c, tid, S, staffId, date) {
  const rows = (await c.query("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND ((collection='rota' AND id=$2) OR (collection='staff' AND id=$3))", [tid, KC.rotaId(date, staffId), staffId])).rows;
  const of = (col) => rows.filter((r) => r.collection === col).map((r) => Object.assign({}, r.data, { id: r.id })); // the id is the row's, not in the data
  const raw = { rota: of('rota'), staff: of('staff') };
  return KC.plannedShift(raw, S, staffId, date);
}
async function staffRules(c, u, P, col, id, body, old) {
  const me = KC.staffIdOf(u.id); const nowIso = new Date().toISOString(); const no = (status, error) => ({ status, error });
  if (col === 'attendance') {
    if (!body.staffId || !body.date || id !== 'at_' + body.date + '_' + body.staffId) return no(400, 'Invalid attendance record');
    const ev = Array.isArray(body.events) ? body.events : (body.events = []);
    if (ev.some((e) => !e || !KC.CLOCK[e.t])) return no(400, 'Unknown clock action');
    const before = (old && old.events) || [];
    // earlier events unchanged? (compare action and time only: the server adds who/when fields the phone may not have yet)
    const same = (o, n) => o.t === n.t && (o.fixed || Date.parse(o.at) === Date.parse(n.at));
    const appendOnly = ev.length >= before.length && before.every((e, i) => same(e, ev[i]));
    // a manager correcting someone's day (or their own, from the correction screen) sets the times as typed
    const correcting = P.hr && (body.staffId !== me || (body.editedAt && (!old || body.editedAt !== old.editedAt)));
    if (appendOnly && !correcting) {
      // a clock tap: keep the stored events, stamp the new ones with the server's clock where the phone's is off
      const now = Date.now(); const lastAt = before.length ? Date.parse(before[before.length - 1].at) : 0;
      const added = ev.slice(before.length).map((e) => Object.assign({ t: e.t, at: e.at }, e.geo ? { geo: e.geo } : {}));
      for (const e of added) {
        const t = Date.parse(e.at);
        if (!t || t > now + 2 * 60e3 || t < now - 36 * 3600e3) { e.at = nowIso; e.fixed = true; } // the phone's clock is wrong
        else if (Math.abs(t - now) > 3 * 60e3) e.syncedAt = nowIso; // recorded offline, sent later
        if (Date.parse(e.at) < lastAt) return no(403, 'Clock times cannot be changed — ask a manager to correct them');
        e.byId = u.id; e.by = u.name;
        if (e.t === 'in' && body.staffId === me) {
          const S = await settingsOf(c, u.tenant_id); const why = KC.clockWhere(S, body.locationId || u.location_id || 'main', e.geo);
          if (why) return no(403, why);
          if (e.geo) e.geo = { lat: Number(e.geo.lat), lng: Number(e.geo.lng), acc: Math.round(Number(e.geo.acc) || 0), dist: Math.round(Number(e.geo.dist) || 0) };
        }
      }
      body.events = before.concat(added);
      body.editedBy = old ? old.editedBy : undefined; body.editedAt = old ? old.editedAt : undefined;
    } else if (!correcting) return no(403, 'Clock times cannot be changed — ask a manager to correct them');
    else { body.events = ev.map((e) => Object.assign({}, e, { at: new Date(Date.parse(e.at) || Date.now()).toISOString() })).sort((x, y) => x.at.localeCompare(y.at)); body.editedBy = u.name; body.editedAt = nowIso; }
    if (!P.hr) {
      if (body.staffId !== me) return no(403, 'You can only clock in and out for yourself');
      body.userId = u.id; body.staffName = u.name; body.note = old ? old.note : body.note;
      // the shift the day is measured against comes from the rota, never from the phone
      if (old && old.shift !== undefined) { body.shift = old.shift; body.extra = old.extra; }
      else {
        const S = await settingsOf(c, u.tenant_id); const plan = await planFor(c, u.tenant_id, S, body.staffId, body.date);
        body.shift = plan || null; body.extra = !plan;
        const firstIn = body.events.find((e) => e.t === 'in');
        if (plan && firstIn && !(before.length)) {
          // in the venue's time zone (the server's own clock may be in another)
          const vc = KC.venueClock(S, new Date(firstIn.at)); const hm = (x) => { const [h, m] = String(x).split(':').map(Number); return h * 60 + m; };
          if (vc) {
            const at = vc.mins + (vc.date === body.date ? 0 : vc.date > body.date ? 1440 : -1440); const opens = hm(plan.start) - Number(KC.staffRules(S).earlyMin || 0);
            if (at < opens) { const o = (opens + 1440) % 1440; return no(403, 'Your ' + plan.name + ' shift starts at ' + plan.start + ' — you can clock in from ' + String(Math.floor(o / 60)).padStart(2, '0') + ':' + String(o % 60).padStart(2, '0')); }
          }
        }
      }
    }
  }
  if (col === 'rota') {
    if (!P.hr) return no(403, 'Only managers can plan shifts');
    if (!body.staffId || !/^\d{4}-\d{2}-\d{2}$/.test(body.date || '') || id !== KC.rotaId(body.date, body.staffId)) return no(400, 'Invalid rota entry');
    body.shiftId = String(body.shiftId || '').slice(0, 40); body.by = u.name; body.at = nowIso;
  }
  if (col === 'leaves') {
    if (!body.staffId || !body.from || (body.to && body.to < body.from)) return no(400, 'Choose the first and last day');
    if (!KC.LEAVE_TYPES.some((t) => t[0] === body.type)) return no(400, 'Choose the type of leave');
    if (!P.hr) {
      if (body.staffId !== me || (old && old.staffId !== me)) return no(403, 'You can only ask for leave for yourself');
      if (!old && body.status !== 'requested') return no(403, 'A manager must approve leave');
      if (old && !(old.status === 'requested' && ['requested', 'cancelled'].includes(body.status))) return no(403, old.status === 'approved' ? 'This leave is approved — ask a manager to change it' : 'This request is closed');
      body.decidedBy = old ? old.decidedBy : undefined; body.decidedAt = old ? old.decidedAt : undefined;
      body.staffName = u.name; body.requestedById = u.id;
    } else {
      if (!body.staffName) body.staffName = (old && old.staffName) || (body.staffId === me ? u.name : '');
      if (['approved', 'rejected'].includes(body.status) && (!old || old.status !== body.status)) { body.decidedBy = u.name; body.decidedAt = nowIso; }
    }
  }
  if (col === 'staff' && !P.payroll) body.pay = old ? old.pay : undefined; // only payroll sees and sets salaries
  if (col === 'tills') {
    const clean = (o) => { const r = {}; Object.entries(o || {}).forEach(([m, v]) => { const n = Math.round(Number(v) || 0); if (m && n >= 0) r[String(m).slice(0, 40)] = n; }); return r; };
    if (!old) {
      if (body.fromId !== u.id && !P.handover) return no(403, 'You can only hand over your own till');
      if (!body.toId || body.toId === body.fromId) return no(400, 'Choose who takes over');
      const raw = await loadAllSales(c, u.tenant_id); raw.tills = raw.tills.filter((t) => t.id !== id);
      body.expected = KC.collectedBy(raw, body.fromId, body.date).by; // never trust the phone's own total
      body.counted = clean(body.counted); body.received = {}; body.status = 'pending';
      if (body.fromId === u.id) body.fromName = u.name; body.createdAt = nowIso;
      return null;
    }
    const keep = { fromId: old.fromId, fromName: old.fromName, toId: old.toId, toName: old.toName, date: old.date, expected: old.expected, counted: old.counted, createdAt: old.createdAt, locationId: old.locationId, note: old.note, payouts: old.payouts };
    if (old.status === 'pending' && ['accepted', 'disputed'].includes(body.status)) {
      if (old.toId !== u.id) return no(403, 'Only ' + (old.toName || 'the person taking over') + ' can accept this till');
      const received = clean(body.received);
      const same = Object.keys(Object.assign({}, old.counted, received)).every((m) => Math.abs((old.counted[m] || 0) - (received[m] || 0)) < 1);
      Object.assign(body, keep, { received, status: same ? 'accepted' : 'disputed', acceptedAt: nowIso, toName: u.name, receiveNote: String(body.receiveNote || '').slice(0, 300) });
    } else if (old.status === 'pending' && body.status === 'cancelled') {
      if (old.fromId !== u.id && !P.handover) return no(403, 'Only the person handing over can cancel');
      Object.assign(body, keep, { received: {}, cancelledAt: nowIso });
    } else if (old.status === 'disputed' && body.status === 'reviewed') {
      if (!P.handover) return no(403, 'Only a manager can close a disputed takeover');
      Object.assign(body, keep, { received: old.received, acceptedAt: old.acceptedAt, receiveNote: old.receiveNote, reviewedBy: u.name, reviewedAt: nowIso, reviewNote: String(body.reviewNote || '').slice(0, 300) });
    } else return no(403, 'This takeover is already ' + old.status);
  }
  return null;
}
/* small per-instance caches: a business's custom roles (every request needs them) and its public menu / shop page */
const roleCache = new Map(); const ROLE_TTL = 30e3;
async function rolesOfTenant(tid) {
  const hit = roleCache.get(tid); if (hit && Date.now() - hit.at < ROLE_TTL) return hit.v;
  const st = (await q("SELECT data->'roles' AS roles FROM documents WHERE tenant_id=$1 AND collection='settings' AND id='main'", [tid])).rows[0];
  const v = (st && st.roles) || {}; roleCache.set(tid, { at: Date.now(), v }); return v;
}
const pageCache = new Map(); const PAGE_TTL = Number(process.env.PUBLIC_PAGE_CACHE_MS || 10e3);
/** the same answer for a few seconds: a public menu or shop opened by many customers at once is computed once */
async function cached(key, fn) {
  const hit = pageCache.get(key); if (hit && Date.now() - hit.at < PAGE_TTL) return hit.v;
  const v = await fn(); pageCache.set(key, { at: Date.now(), v }); if (pageCache.size > 500) pageCache.delete(pageCache.keys().next().value); return v;
}
const forgetTenant = (tid) => { roleCache.delete(tid); for (const k of pageCache.keys()) if (k.endsWith(':' + tid)) pageCache.delete(k); };
/** the money side of a business (closing the day, locked days) */
const MONEY_COLS = ['settings', 'accounts', 'locations', 'sales', 'bills', 'expenses', 'claims', 'cargo', 'assets', 'capital', 'moves', 'closings', 'deposits', 'riders', 'ridercash'];
async function loadMoney(c, tid) {
  const r = await c.query('SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection = ANY($2)', [tid, MONEY_COLS]);
  const raw = { settings: {} }; MONEY_COLS.forEach((k) => { if (k !== 'settings') raw[k] = []; });
  r.rows.forEach((x) => { const d = Object.assign({}, x.data, { id: x.id }); if (x.collection === 'settings') { if (x.id === 'main') raw.settings = d; } else raw[x.collection].push(d); });
  raw.settings = Object.assign({}, KC.DEFAULT_SETTINGS, raw.settings); return raw;
}
/** a change that would alter a closed day: the error, or null (cheap when the business never closed a day) */
async function lockGate(c, tid, col, next, prev) {
  const stock = KC.STOCK_LOCK_COLS.includes(col); if (!stock && !KC.LOCK_COLS.includes(col)) return null;
  const n = (await c.query("SELECT 1 FROM documents WHERE tenant_id=$1 AND collection='closings' AND NOT (data ? 'reopened' AND data->>'reopened' = 'true') LIMIT 1", [tid])).rows.length; if (!n) return null;
  if (stock) { // the stock of a closed day: only what this record touches is read
    const raw = { settings: {}, locations: [], closings: [], lots: [], shipments: [] }; const d = [next, prev].filter(Boolean);
    const add = (rows) => rows.forEach((x) => { const o = Object.assign({}, x.data, { id: x.id }); if (x.collection === 'settings') { if (x.id === 'main') raw.settings = o; } else if (!raw[x.collection].some((y) => y.id === x.id)) raw[x.collection].push(o); });
    const get = async (cl, ids) => { ids = [...new Set(ids.filter(Boolean).map(String))]; if (ids.length) add((await c.query('SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection=$2 AND id = ANY($3)', [tid, cl, ids])).rows); };
    add((await c.query("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection IN ('settings','locations','closings')", [tid])).rows);
    if (col === 'adjustments') await get('lots', d.map((x) => x.lotId));
    if (col === 'shipments') add((await c.query("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection='lots' AND data->>'shipmentId' = ANY($2)", [tid, [...new Set(d.map((x) => String(x.id)))]])).rows);
    await get('shipments', d.concat(raw.lots).map((x) => x.shipmentId));
    return KC.lockCheck(col, next, prev, raw, Object.assign({}, KC.DEFAULT_SETTINGS, raw.settings));
  }
  const raw = await loadMoney(c, tid); return KC.lockCheck(col, next, prev, raw, raw.settings);
}
async function loadAll(c, tid) {
  // online orders: only the ones not paid yet (they hold their items)
  const r = await c.query("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND (collection IN ('settings','products','lots','shipments','sales','adjustments','transfers','promos') OR (collection='orders' AND data->>'status' IN ('new','quoted')))", [tid]);
  const raw = { settings: {}, products: [], lots: [], shipments: [], sales: [], adjustments: [], transfers: [], promos: [], orders: [] };
  r.rows.forEach((x) => { const d = Object.assign({}, x.data, { id: x.id }); if (x.collection === 'settings') { if (x.id === 'main') raw.settings = d; } else raw[x.collection].push(d); });
  return raw;
}

app.put('/api/data/:col/:id', auth, colOk, requireActive, wrap(async (req, res) => {
  const { col, id } = req.params; const u = req.user;
  if (KC.COLLECTION_FEATURE[col] && !KC.anyOn(u.features, KC.COLLECTION_FEATURE[col])) return planOff(res, KC.COLLECTION_FEATURE[col][0]); // the plan, not a permission
  let receiving = false;
  if (WRITE_PERMS[col] !== null && !anyU(u, WRITE_PERMS[col])) {
    // a branch may receive a transfer addressed to it without the full "move stock" permission
    if (col === 'transfers' && req.body && req.body.status === 'received') { const pr = (await q("SELECT data FROM documents WHERE tenant_id=$1 AND collection='transfers' AND id=$2", [u.tenant_id, id])).rows[0]; receiving = !!(pr && pr.data.status === 'in_transit' && pr.data.to === (u.location_id || 'main')); }
    // a branch asks another one for stock (and takes its request back) without the "move stock" permission: nothing moves
    if (col === 'transfers' && req.body && ['requested', 'cancelled'].includes(req.body.status) && anyU(u, ['sell', 'stockEdit'])) { const pr = (await q("SELECT data FROM documents WHERE tenant_id=$1 AND collection='transfers' AND id=$2", [u.tenant_id, id])).rows[0]; const mine = u.location_id || 'main'; receiving = pr ? pr.data.status === 'requested' && pr.data.to === mine : req.body.status === 'requested' && req.body.to === mine; }
    // the people in a stock handover sign it on their own phone, even without the stock-count permission (checked below)
    if (col === 'audits') { const pr = (await q("SELECT data FROM documents WHERE tenant_id=$1 AND collection='audits' AND id=$2", [u.tenant_id, id])).rows[0]; const h = pr && pr.data.handover; receiving = !!(h && pr.data.status === 'submitted' && (h.toId === u.id || h.fromId === u.id)); }
    // a dish cooked in a pot: waiters and the kitchen say it is finished (or cooked again) — nothing else on the menu item changes
    if (col === 'menu' && req.body && anyU(u, ['serve', 'bills', 'kds'])) { const pr = (await q("SELECT data FROM documents WHERE tenant_id=$1 AND collection='menu' AND id=$2", [u.tenant_id, id])).rows[0]; receiving = !!pr && onlyChanged(pr.data, req.body, ['soldOut', 'cookedAt', 'cookedBy', 'updatedAt', 'createdAt', 'updatedBy']); }
    // the kitchen records what it cooked with: new kitchen-use lines of a cooking, taken out of stock only
    if (col === 'adjustments' && req.body && anyU(u, ['kds'])) { const b = req.body; const pr = (await q("SELECT 1 FROM documents WHERE tenant_id=$1 AND collection='adjustments' AND id=$2", [u.tenant_id, id])).rows[0]; receiving = !pr && b.cause === 'kitchen' && !!b.cookId && Number(b.qty) < 0; }
    if (!receiving) return err(res, 403, 'You do not have permission to change ' + col);
  }
  if (!ID_RE.test(id)) return err(res, 400, 'Invalid id');
  const body = req.body; if (!body || typeof body !== 'object' || Array.isArray(body)) return err(res, 400, 'Body must be an object');
  delete body.id; if (col !== 'sales') delete body.approval;
  const atRaw = String(body._at || '').slice(0, 64); delete body._at; // the place the person is working at (picked at the top)

  let result;
  const also = []; // other collections this write changed (to refresh the other phones)
  try { result = await tx(async (c) => {
    // Serialize stock-affecting writes per tenant so two cashiers can't sell the same last item.
    if (['sales', 'adjustments', 'lots', 'shipments', 'transfers', 'products', 'cargo', 'deposits'].includes(col)) await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [u.tenant_id]);
    if (CODES[col]) {
      // its Product ID / Container ID: kept from before when none is sent; a new one gets the next free code; two never share one.
      // No "-" in it: a batch is "<Product ID>-<Container ID>".
      const K_ = CODES[col];
      const old = (await c.query('SELECT data FROM documents WHERE tenant_id=$1 AND collection=$2 AND id=$3', [u.tenant_id, col, id])).rows[0];
      let code = String(body.code == null ? '' : body.code).trim().toUpperCase().replace(/[\s-]+/g, '').slice(0, 24);
      if (!code && old && old.data.code) code = String(old.data.code);
      const taken = code ? (await c.query(`SELECT data->>'name' AS name FROM documents WHERE tenant_id=$1 AND collection='${col}' AND id<>$2 AND upper(btrim(data->>'code'))=$3 LIMIT 1`, [u.tenant_id, id, code])).rows[0] : null;
      if (taken && old && String(old.data.code || '').toUpperCase() !== code) return { status: 409, error: K_.what + ' ' + code + ' is already used by ' + (taken.name || 'another ' + K_.who) + '. Choose another one.' };
      if (!code || taken) code = await nextCode(c, u.tenant_id, col); // a new one (or one saved offline at the same time as another): the next free code
      body.code = code;
    }
    const prev = (await c.query('SELECT data FROM documents WHERE tenant_id=$1 AND collection=$2 AND id=$3 FOR UPDATE', [u.tenant_id, col, id])).rows[0];
    if (col !== 'attendance' && col !== 'leaves') { const g = await clockGate(c, u); if (g) return { status: 403, error: g }; } // not clocked in: nothing but clocking in
    if ((col === 'riders' || col === 'ridercash') && prev) return { status: 409, error: 'Riders are changed in Staff → Employees, and their cash on the Deliveries page' };
    // a closed day stays as it was counted: nothing dated on or before it changes until the owner reopens it
    if (!KC.STOCK_LOCK_COLS.includes(col)) { const lk = await lockGate(c, u.tenant_id, col, Object.assign({}, body, { id }), prev ? Object.assign({}, prev.data, { id }) : null); if (lk) return { status: 409, error: lk, code: 'locked' }; }

    const P = perms(u);
    // each side does its own part: the place picked at the top (an owner may pick any; staff stay at their own)
    const here = P.allLocations ? (atRaw || u.location_id || 'main') : (u.location_id || 'main');
    const hoNeed = ['transfers', 'moves', 'expenses'].includes(col);
    const HO = hoNeed ? KC.hoOf(await tenantSettings(c, u.tenant_id)) : 'main';
    const plName = async (lid) => { const r = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='locations' AND id=$2", [u.tenant_id, lid])).rows[0]; return (r && r.data && r.data.name) || (lid === 'main' ? 'the main shop' : lid); };
    if (col === 'products' && !P.costs && prev) { body.priceMax = prev.data.priceMax ?? null; body.priceMin = prev.data.priceMin ?? null; body.priceHigh = prev.data.priceHigh ?? null; body.markup = prev.data.markup ?? null; body.minMarkup = prev.data.minMarkup ?? null; body.priceHistory = prev.data.priceHistory || []; body.pricePlan = prev.data.pricePlan || []; }
    if (col === 'products') { // prices that start on a date, for a branch or for all (Brocan)
      if (u.edition !== 'import' || !(body.pricePlan || []).length) delete body.pricePlan;
      else { const bad = KC.pricePlanCheck(body.pricePlan); if (bad) return { status: 400, error: bad }; const nb = KC.settlePricePlan(body, prev ? prev.data : null, KC.addDays(new Date(Date.now() + 3600e3).toISOString().slice(0, 10), 0)); body.pricePlan = nb.pricePlan; }
    }
    if (col === 'lots' && (body.split || (prev && prev.data.split))) { // a container shared between branches when it is received
      const clean = {}; let sum = 0; Object.entries(body.split && typeof body.split === 'object' ? body.split : {}).slice(0, 50).forEach(([k, v]) => { const n = Math.round(Number(v) * 1000) / 1000; if (n > 0 && ID_RE.test(k)) { clean[k] = n; sum += n; } });
      const was = JSON.stringify((prev && prev.data.split) || {}); if (sum) body.split = clean; else delete body.split;
      if (was !== JSON.stringify(clean)) {
        if (u.edition !== 'import') return { status: 400, error: 'Sharing a container between branches is not available here' };
        const known = (await c.query("SELECT id FROM documents WHERE tenant_id=$1 AND collection='locations' AND id = ANY($2)", [u.tenant_id, Object.keys(clean)])).rows.map((r) => r.id);
        if (Object.keys(clean).some((k) => k !== 'main' && !known.includes(k))) return { status: 400, error: 'Unknown branch' };
        if (sum > Math.max(0, Number(body.qty) - (Number(body.recvMissing) || 0) - (Number(body.recvDamaged) || 0)) + 1e-9) return { status: 400, error: 'More units shared between the branches than what arrived' };
        const shp = body.shipmentId ? (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='shipments' AND id=$2", [u.tenant_id, body.shipmentId])).rows[0] : null;
        if (prev && prev.data.shipmentId === body.shipmentId && shp && ['received', 'closed'].includes(shp.data.status)) return { status: 409, error: 'This container is already in stock. Use a transfer to move items between branches.' };
      }
    }
    if (col === 'lots' && !P.costs && prev) { body.unitCost = prev.data.unitCost; body.unitTax = prev.data.unitTax; body.regularPrice = prev.data.regularPrice; }
    if (col === 'lots') {
      // every change to the price paid, tax or quantity is logged (who, when, before → after) — never written by the client.
      // The cost before the change is kept, so sales made before it keep their profit.
      const old = prev ? prev.data : null;
      body.costLog = old && Array.isArray(old.costLog) ? old.costLog : [];
      if (old && KC.lotCostChanged(old, body)) {
        const C = KC.computeAll(await loadAll(c, u.tenant_id)); const x = C.lotX[id];
        if (x) {
          const used = Math.round((Math.max(0, x.out) + Math.max(0, -x.adj) + (Number(old.recvMissing) || 0) + (Number(old.recvDamaged) || 0)) * 1000) / 1000;
          if (Number(body.qty) < used - 1e-9) return { status: 409, error: used + ' of these are already sold or written off — the quantity cannot go below ' + used };
          body.costLog = body.costLog.concat([{ at: new Date().toISOString(), by: u.name, byId: u.id, sold: Math.round(Math.max(0, x.sold) * 1000) / 1000,
            before: { unitCost: Number(old.unitCost) || 0, unitTax: Number(old.unitTax) || 0, qty: Number(old.qty) || 0, landed: Math.round(x.landedUnit * 10000) / 10000 },
            after: { unitCost: Number(body.unitCost) || 0, unitTax: Number(body.unitTax) || 0, qty: Number(body.qty) || 0 } }]).slice(-100);
        }
      }
    }
    if (col === 'shipments' && !P.costs && prev) body.costs = prev.data.costs || [];
    if (col === 'shipments') { // one spelling per shipping line; the planned dates keep their history
      const now = new Date().toISOString(); const bad = prev ? KC.shipDatesCheck(body, prev.data, KC.addDays(now.slice(0, 10), 1)) : ''; if (bad) return { status: 400, error: bad };
      if (body.carrier) body.carrier = KC.lineName(body.carrier);
      const log = KC.logShipDates(body, prev ? prev.data : null, u.name, now).dateLog; if (log) body.dateLog = log; else delete body.dateLog;
    }
    if (col === 'customers' && !P.credit && !P.settings) body.creditLimit = prev ? (prev.data.creditLimit ?? null) : null;
    if (col === 'handovers') {
      if (!P.handover) { if (body.userId !== u.id) return { status: 403, error: 'You can only submit your own handover' }; if (body.status === 'confirmed' || (prev && prev.data.status === 'confirmed')) return { status: 403, error: 'Only a manager can confirm a handover' }; }
      body.expectedTotal = KC.collectedBy(await loadAllSales(c, u.tenant_id), body.userId, body.date).total; // never trust the client's own total
    }
    if (col === 'rorders') { // the bar hands out the drinks (only the bar, once); waiters serve only after that when the business asks for it
      const S = await settingsOf(c, u.tenant_id); const old = prev ? prev.data : null; const HK = ['handedAt', 'handedBy', 'handedById', 'handedTo', 'handedToName', 'handedLoc'];
      if (old && old.handedAt) HK.forEach((k) => { if (old[k] !== undefined) body[k] = old[k]; else delete body[k]; });
      else if (body.handedAt) { if (!perms(u).kds && u.role !== 'owner') return { status: 403, error: 'Only the bar can hand out drinks' }; body.handedAt = new Date().toISOString(); body.handedById = u.id; body.handedBy = u.name; }
      if (body.status === 'served' && (!old || old.status !== 'served') && KC.serveBlocked(body, S)) return { status: 403, error: 'The bar must hand out the drinks first' };
    }
    if (col === 'tabs') { // items handed back on a bill: never edited or removed afterwards; new ones only by someone who takes payments
      const old = (prev && Array.isArray(prev.data.returns)) ? prev.data.returns : []; const sent = Array.isArray(body.returns) ? body.returns : [];
      const fresh = sent.filter((r) => r && r.id && !old.some((o) => o.id === r.id)).map((r) => Object.assign({}, r, { qty: Math.max(0, Number(r.qty) || 0), price: Number(r.price) || 0, opened: !!r.opened, at: new Date().toISOString(), by: u.name || '', byId: u.id })).filter((r) => r.qty > 0);
      if (fresh.length && !perms(u).bills && u.role !== 'owner') return { status: 403, error: 'Only someone who takes payments can return an item' };
      if (old.length || fresh.length) body.returns = old.concat(fresh); else delete body.returns;
    }
    if (col === 'rorders') { if (prev && prev.data.nos) { body.no = prev.data.no; body.nos = prev.data.nos; } else if (!prev) Object.assign(body, await orderNos(c, u.tenant_id, body.lines)); }
    if (col === 'audits') { const why = auditRules(u, P, body, prev ? prev.data : null); if (why) return why; }
    if (col === 'losses') { const why = lossRules(u, P, body, prev ? prev.data : null); if (why) return why; }
    if (col === 'cargo') {
      // customer goods: an invoice in dollars, payments in dollars or francs. Payments already recorded never change
      // (only someone who may take payments adds one); the number is given here, once.
      const o = prev ? prev.data : null;
      if (!String(body.customerName || '').trim()) return { status: 400, error: 'Type the customer\'s name' };
      if (!(Number(body.invoiceUsd) >= 0)) return { status: 400, error: 'Type the invoice total in USD' };
      const pays = Array.isArray(body.payments) ? body.payments : []; const oldP = new Map(((o && o.payments) || []).map((x) => [x.id, x]));
      if (pays.some((x) => !oldP.has(x.id)) && !P.payments && !P.containers) return { status: 403, error: 'You cannot record payments' };
      for (const x of pays) if (!oldP.has(x.id) && (!(Number(x.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')))) return { status: 400, error: 'Each payment needs an amount and a date' };
      body.payments = pays.map((x) => oldP.get(x.id) || Object.assign({}, x, { amount: Math.round(Number(x.amount) * 100) / 100, currency: x.currency === 'USD' ? 'USD' : '', by: u.name, byId: u.id }));
      if (o) Object.assign(body, { no: o.no, by: o.by, byId: o.byId }); else {
        const n = (await c.query("SELECT count(*)::int AS n FROM documents WHERE tenant_id=$1 AND collection='cargo'", [u.tenant_id])).rows[0].n + 1;
        Object.assign(body, { no: 'CG-' + String(n).padStart(4, '0'), by: u.name, byId: u.id });
      }
    }
    if (col === 'deposits') {
      // an advance never changes once recorded: money given back is added to it; one entered by mistake is removed (kept, marked)
      if (u.edition !== 'import') return { status: 400, error: 'Advances are not available here' };
      const o = prev ? prev.data : null; const loc = (o || body).locationId || 'main'; const now = new Date().toISOString();
      if (!P.allLocations && loc !== (u.location_id || 'main')) return { status: 403, error: 'You can only record advances at your own location' };
      const sales = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='sales' AND data->>'customerId'=$2", [u.tenant_id, String((o || body).customerId || '')])).rows.map((r) => Object.assign({}, r.data, { id: r.id }));
      if (!o) {
        const bad = KC.depositCheck(body); if (bad) return { status: 400, error: bad };
        const cu = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='customers' AND id=$2", [u.tenant_id, body.customerId])).rows[0]; if (!cu) return { status: 400, error: 'Choose the customer' };
        if (body.opening && !P.capital) return { status: 403, error: 'Only the owner records advances held before Aahsso' };
        if (body.date > KC.addDays(now.slice(0, 10), 1)) return { status: 400, error: 'The date cannot be in the future' };
        const pay = { method: body.method, amount: Number(body.amount), ref: String(body.ref || '').trim(), phone: String(body.phone || '').trim() }; const pe = body.opening ? '' : KC.validatePayment(pay, {}); if (pe) return { status: 400, error: pe };
        const n = (await c.query("SELECT count(*)::int AS n FROM documents WHERE tenant_id=$1 AND collection='deposits'", [u.tenant_id])).rows[0].n + 1;
        const nb = { no: 'AV-' + String(n).padStart(4, '0'), customerId: body.customerId, customerName: cu.data.name || '', date: body.date, amount: Math.round(Number(body.amount)), method: body.method, account: String(body.account || '').slice(0, 60), accountId: String(body.accountId || '').slice(0, 64), ref: pay.ref.slice(0, 80), phone: pay.phone.slice(0, 30), note: String(body.note || '').slice(0, 300), locationId: loc, opening: !!body.opening, refunds: [], by: u.name, byId: u.id, createdAt: body.createdAt || now, updatedAt: now };
        Object.keys(body).forEach((k) => delete body[k]); Object.assign(body, nb);
      } else {
        if (o.deleted) return { status: 409, error: 'This advance was removed' };
        const nb = Object.assign({}, o, { updatedAt: now, refunds: (o.refunds || []).slice() }); const had = new Set(nb.refunds.map((r) => r.id));
        const fresh = (Array.isArray(body.refunds) ? body.refunds : []).filter((r) => r && r.id && !had.has(r.id));
        if (fresh.length && !P.returns && !P.cancel) return { status: 403, error: 'You cannot give money back' };
        const RULES = Object.assign({}, KC.DEFAULT_SETTINGS.approvals, ((await tenantSettings(c, u.tenant_id)) || {}).approvals || {});
        for (const r of fresh) {
          const a = Math.round(Number(r.amount)); if (!(a > 0) || !KC.SALE_PAY_METHODS.includes(r.method) || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date || ''))) return { status: 400, error: 'Type the amount given back, how and when' };
          if (Number(RULES.refundAbove) > 0 && a > Number(RULES.refundAbove) && !P.approve) return { status: 403, error: 'A refund of ' + grp(a) + ' F must be recorded by a manager' };
          nb.refunds.push({ id: String(r.id).slice(0, 64), date: r.date, amount: a, method: r.method, accountId: String(r.accountId || '').slice(0, 64), by: u.name, byId: u.id, at: now });
        }
        if (body.deleted) { if (!P.cancel) return { status: 403, error: 'Only a manager can remove an advance' }; if (nb.refunds.length) return { status: 409, error: 'Part of this advance was given back: it cannot be removed' }; Object.assign(nb, { deleted: true, deletedBy: u.name, deletedAt: now, deleteReason: String(body.deleteReason || '').slice(0, 200) }); }
        const all = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='deposits' AND id<>$2 AND data->>'customerId'=$3", [u.tenant_id, id, o.customerId])).rows.map((r) => Object.assign({}, r.data, { id: r.id }));
        if (KC.advances({ deposits: all.concat([Object.assign({}, nb, { id })]), sales }, { customerId: o.customerId, loc }).held < -0.5) return { status: 409, error: 'Part of this advance was already used on a sale' };
        Object.keys(body).forEach((k) => delete body[k]); Object.assign(body, nb);
      }
    }
    if (col === 'claims') {
      const o = prev ? prev.data : null;
      if (o && o.status === 'closed') return { status: 409, error: 'This return or claim is closed' };
      if (!o && body.kind === 'return' && !P.stockEdit) return { status: 403, error: 'Only a manager can send stock back' };
      if (!(Number(body.amount) > 0)) return { status: 400, error: 'Type the amount you are owed' };
      Object.assign(body, o ? { by: o.by, byId: o.byId, kind: o.kind, lines: o.lines, no: o.no } : { by: u.name, byId: u.id });
      const oldR = new Map(((o && o.received) || []).map((r) => [r.id, r])); body.received = (Array.isArray(body.received) ? body.received : []).map((r) => oldR.get(r.id) || Object.assign({}, r, { by: u.name, amount: Math.max(0, Math.round(Number(r.amount) || 0)) })); // received money is never changed once recorded
      if (body.status === 'closed' && (!o || o.status !== 'closed')) Object.assign(body, { closedAt: new Date().toISOString(), closedBy: u.name });
    }
    const planErr = await planGuard(c, u, col, body, prev ? prev.data : null); if (planErr) return planErr;
    if (['attendance', 'rota', 'leaves', 'tills', 'staff'].includes(col)) { const why = await staffRules(c, u, P, col, id, body, prev ? prev.data : null); if (why) return why; }
    if (col === 'settings') {
      const old = prev ? prev.data : {};
      if (body.shopSlug === undefined) { if (old.shopSlug) body.shopSlug = old.shopSlug; } // an older copy of the settings doesn't drop the address
      else if (body.shopSlug) {
        body.shopSlug = String(body.shopSlug).trim().toLowerCase();
        if (body.shopSlug !== old.shopSlug) {
          const bad = KC.shopSlugError(body.shopSlug); if (bad) return { status: 400, error: bad };
          if (await slugTaken(c, body.shopSlug, u.tenant_id)) return { status: 409, error: 'The address "' + body.shopSlug + '" is already used by another shop. Try ' + await freeSlug(c, body.shopSlug, u.tenant_id) };
        }
      } else body.shopSlug = '';
      if (body.menuSlug === undefined) { if (old.menuSlug) body.menuSlug = old.menuSlug; }
      else if (body.menuSlug) {
        body.menuSlug = String(body.menuSlug).trim().toLowerCase();
        if (body.menuSlug !== old.menuSlug) {
          const bad = KC.shopSlugError(body.menuSlug); if (bad) return { status: 400, error: bad.replace('your shop', 'your menu') };
          if (await menuSlugTaken(c, body.menuSlug, u.tenant_id)) return { status: 409, error: 'The menu address "' + body.menuSlug + '" is already used by another venue. Try ' + await freeMenuSlug(c, body.menuSlug, u.tenant_id) };
        }
      } else body.menuSlug = old.menuSlug || ''; // the menu keeps an address once it has one
      // earlier addresses keep opening the menu (posters, links shared on WhatsApp) — the last 5
      body.menuSlugsOld = (old.menuSlug && body.menuSlug !== old.menuSlug ? [old.menuSlug] : []).concat(Array.isArray(old.menuSlugsOld) ? old.menuSlugsOld : []).filter((x, i, a) => x && x !== body.menuSlug && a.indexOf(x) === i).slice(0, 5);
      if (old.menuKey && !body.menuKey) body.menuKey = old.menuKey; // printed table QR codes depend on it
      if (old.businessName && !String(body.businessName || '').trim()) body.businessName = old.businessName; // a business never loses its name to an early or partial save
      // Bar & Resto: on a plan, the venue is the plan's (bar / restaurant / both) — it changes by choosing another plan
      if (u.edition === 'resto') { const pv = (await c.query('SELECT p.venue FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=$1', [u.tenant_id])).rows[0]; if (pv && pv.venue) body.venueType = pv.venue; }
    }
    if (col === 'bills') {
      // purchases: every bill has a transaction id; payments carry mode, txn id and MoMo charges (separate from amount)
      const old = prev ? prev.data : null;
      body.txnId = old ? KC.billTxnId(Object.assign({ id }, old)) : (TXN_RE.test(String(body.txnId || '')) ? String(body.txnId) : KC.newTxnId('PU', body.date));
      const oldPays = new Map(((old && old.payments) || []).map((p) => [p.id, p]));
      const S0 = await tenantSettings(c, u.tenant_id);
      for (const p of (body.payments = Array.isArray(body.payments) ? body.payments : [])) {
        const o = oldPays.get(p.id);
        if (o) { Object.assign(p, { amount: o.amount, fee: o.fee, method: o.method, ref: o.ref, account: o.account, date: o.date, by: o.by, byId: o.byId }); continue; }
        p.byId = u.id; p.by = u.name;
        p.fee = KC.isMobileMoney(p.method) && Number(p.amount) > 0 ? Math.max(0, Number(p.fee) || 0) : 0;
        p.ref = String(p.ref || '').trim(); p.account = String(p.account || '').trim();
        const payErr = KC.validatePayment(p, S0, 'purchase'); if (payErr) return { status: 400, error: payErr };
      }
    }
    if (col === 'shipments' && P.costs) {
      // container costs paid on the spot: same payment rules as purchases
      const oldCosts = new Map((((prev && prev.data.costs) || [])).map((k) => [k.id, k]));
      const S0 = await tenantSettings(c, u.tenant_id);
      for (const k of body.costs || []) {
        const o = oldCosts.get(k.id);
        if (o) { if (o.txnId) k.txnId = o.txnId; if (o.payment) k.payment = o.payment; continue; }
        if (!TXN_RE.test(String(k.txnId || ''))) k.txnId = KC.newTxnId('PU', k.date);
        if (k.payment) {
          const p = k.payment; p.byId = u.id; p.by = u.name;
          p.fee = KC.isMobileMoney(p.method) && Number(p.amount) > 0 ? Math.max(0, Number(p.fee) || 0) : 0;
          p.ref = String(p.ref || '').trim();
          const payErr = KC.validatePayment(p, S0, 'purchase'); if (payErr) return { status: 400, error: payErr };
        }
      }
    }
    if (col === 'funders' || col === 'loans' || col === 'capital') { // shares up to 100%, loans with terms, no repaying more than is owed
      const r = await c.query("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection IN ('funders','loans','capital')", [u.tenant_id]);
      const o = { funders: [], loans: [], capital: [] }; r.rows.forEach((x) => { if (!(x.collection === col && x.id === id)) o[x.collection].push(Object.assign({}, x.data, { id: x.id })); });
      const bad = KC.capitalCheck(col, Object.assign({}, body, { id }), o); if (bad) return { status: 400, error: bad };
      if (col === 'capital' && body.type !== 'opening') { if (!prev) { body.byId = u.id; body.by = u.name; } else { body.byId = prev.data.byId; body.by = prev.data.by; } }
    }
    if (col === 'accounts' || col === 'moves') { // money accounts: unique names, a currency that never changes once used; moves between two real accounts
      const S1 = await tenantSettings(c, u.tenant_id);
      const r = await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='accounts'", [u.tenant_id]);
      const saved = r.rows.map((x) => Object.assign({}, x.data, { id: x.id }));
      const locs = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='locations'", [u.tenant_id])).rows.map((x) => Object.assign({}, x.data, { id: x.id })); // each branch's own till
      if (col === 'accounts') {
        const bad = KC.accountCheck(Object.assign({}, body, { id }), saved, S1); if (bad) return { status: 400, error: bad };
        if (prev && prev.data.currency && body.currency && prev.data.currency !== body.currency && !KC.BUILTIN_IDS.includes(id)) return { status: 400, error: 'The currency of an account cannot change once it is saved. Add a new account instead.' };
        if (body.phone) body.phone = KC.normPhone(body.phone, body.country) || body.phone;
        if (body.locationId && body.locationId !== 'main') { const lr = await c.query("SELECT 1 FROM documents WHERE tenant_id=$1 AND collection='locations' AND id=$2", [u.tenant_id, String(body.locationId)]); if (!lr.rows.length) return { status: 400, error: 'Choose the place this account belongs to' }; }
      } else {
        const op = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='capital' AND id='opening'", [u.tenant_id])).rows[0];
        const since = op && op.data && op.data.type === 'opening' && !op.data.deleted ? String(op.data.date || '') : '';
        const bad = KC.moveCheck(body, KC.moneyAccounts({ accounts: saved, locations: locs }, S1), since); if (bad) return { status: 400, error: bad };
        if (!prev) { body.byId = u.id; body.by = u.name; } else { body.byId = prev.data.byId; body.by = prev.data.by; }
        // the charges of a transfer are a cost: kept as an expense paid from the account the money left
        const eid = 'e_mv_' + id; const fee = body.deleted ? 0 : Math.max(0, Number(body.fee) || 0);
        if (fee > 0) {
          const accs = KC.moneyAccounts({ accounts: saved, locations: locs }, S1); const from = accs.find((a) => a.id === body.fromId) || {}; const base = S1.currency || 'XAF';
          const fx = from.currency && from.currency !== base ? (Number(body.rate) || KC.rateOf(S1, from.currency, null, body.date)) : 1;
          const exp = { date: body.date, category: 'MoMo / bank fees', amount: Math.round(fee * fx), method: KC.methodOfAccount(from), accountId: body.fromId, description: 'Charges · to ' + ((accs.find((a) => a.id === body.toId) || {}).name || ''), moveId: id, stage: 'general', locationId: u.location_id || 'main', by: u.name, byId: u.id };
          if (from.currency && from.currency !== base) Object.assign(exp, { currency: from.currency, fAmount: fee, fxRate: fx });
          await c.query(`INSERT INTO documents(tenant_id,collection,id,data,updated_by,updated_at) VALUES ($1,'expenses',$2,$3,$4,now()) ON CONFLICT (tenant_id,collection,id) DO UPDATE SET data=EXCLUDED.data, updated_by=EXCLUDED.updated_by, updated_at=now()`, [u.tenant_id, eid, JSON.stringify(exp), u.id]);
        } else await c.query("DELETE FROM documents WHERE tenant_id=$1 AND collection='expenses' AND id=$2", [u.tenant_id, eid]);
        also.push('expenses');
      }
    }
    if (col === 'assets') {
      const bad = KC.assetCheck(body); if (bad) return { status: 400, error: bad };
      if (KC.assetGone(body) && body.disposal && body.disposal.date) body.disposal.bookValue = Math.round(KC.assetBookOn(body, Object.assign({}, KC.DEFAULT_SETTINGS, ((await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='settings' AND id='main'", [u.tenant_id])).rows[0] || {}).data || {}), body.disposal.date));
    }
    const goodDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && d <= KC.addDays(new Date().toISOString().slice(0, 10), 1);
    if (col === 'transfers' && (body.status === 'requested' || (prev && prev.data.status === 'requested'))) {
      // a request: the branch that needs stock asks (nothing moves); the other one sends all or part of it, or refuses
      const o = prev ? prev.data : null; const now = new Date().toISOString(); let nb;
      if (u.edition !== 'import') return { status: 400, error: 'A new transfer starts on the way' };
      if (o && o.status !== 'requested') return { status: 409, error: 'This request was already answered' };
      const to = o ? o.to : String(body.to || '');
      if (body.status === 'requested') {
        if (here !== to) return { status: 403, error: 'Only ' + await plName(to) + ' asks for its own stock. Switch to that place at the top first.' };
        const from = String(body.from || ''); if (!from || from === to) return { status: 400, error: 'Choose two different branches' };
        for (const pl of [from, to]) if (pl !== 'main' && !(await c.query("SELECT 1 FROM documents WHERE tenant_id=$1 AND collection='locations' AND id=$2", [u.tenant_id, pl])).rows[0]) return { status: 400, error: 'Unknown branch' };
        const by = new Map(); (Array.isArray(body.lines) ? body.lines : []).slice(0, 300).forEach((l) => { const n = Math.round(Number(l && l.reqQty) * 1000) / 1000; if (l && l.productId && n > 0) by.set(String(l.productId), (by.get(String(l.productId)) || 0) + n); });
        if (!by.size) return { status: 400, error: 'Choose the items you need' };
        const known = (await c.query("SELECT id FROM documents WHERE tenant_id=$1 AND collection='products' AND id = ANY($2)", [u.tenant_id, [...by.keys()]])).rows.length; if (known !== by.size) return { status: 400, error: 'Unknown item' };
        nb = { no: o ? o.no : String(body.no || '').slice(0, 40), status: 'requested', from, to, reason: String(body.reason || '').slice(0, 80), requestNote: String(body.requestNote || '').slice(0, 300), lines: [...by].map(([productId, reqQty]) => ({ productId, qty: 0, reqQty, alloc: [] })), gaps: true,
          date: o ? o.date : goodDay(body.date) ? body.date : now.slice(0, 10), reqDate: o ? o.reqDate : goodDay(body.date) ? body.date : now.slice(0, 10), reqBy: o ? o.reqBy : u.name, reqById: o ? o.reqById : u.id, reqAt: o ? o.reqAt : now, createdAt: o ? o.createdAt : body.createdAt || now };
      } else if (body.status === 'cancelled') {
        if (here !== to && !(here === o.from && P.transfers)) return { status: 403, error: 'Only ' + await plName(to) + ' or ' + await plName(o.from) + ' can close this request' };
        nb = Object.assign({}, o, { status: 'cancelled', declined: here !== to, cancelReason: String(body.cancelReason || '').slice(0, 200), cancelledBy: u.name, cancelledAt: now });
      } else if (body.status === 'in_transit') {
        if (!P.transfers) return { status: 403, error: 'You do not have permission to change transfers' };
        if (here !== o.from) return { status: 403, error: 'Only ' + await plName(o.from) + ' sends or cancels this transfer. Switch to that place at the top first.' };
        if (!goodDay(body.date)) return { status: 400, error: 'Check the day it was sent' };
        const sent = (Array.isArray(body.lines) ? body.lines : []).slice(0, 300).map((l) => ({ productId: String((l && l.productId) || ''), qty: Math.max(0, Math.round((Number(l && l.qty) || 0) * 1000) / 1000), alloc: ((l && l.alloc) || []).map((a) => ({ lotId: String(a.lotId), qty: Math.round(Number(a.qty) * 1000) / 1000 })).filter((a) => a.qty > 0) }));
        const lines = (o.lines || []).map((l) => { const s = sent.find((x) => x.productId === l.productId && !x._u); if (s) s._u = true; return { productId: l.productId, reqQty: l.reqQty, qty: s ? s.qty : 0, alloc: s && s.qty ? s.alloc : [] }; }).concat(sent.filter((x) => !x._u && x.qty > 0).map((x) => ({ productId: x.productId, qty: x.qty, alloc: x.alloc })));
        if (!lines.some((l) => l.qty > 0)) return { status: 400, error: 'Type the quantity sent, or refuse the request' };
        const raw = await loadAll(c, u.tenant_id); const lotP = {}; (raw.lots || []).forEach((x) => (lotP[x.id] = x.productId));
        for (const l of lines) if (Math.abs(l.alloc.reduce((t, a) => t + a.qty, 0) - l.qty) > 1e-6 || l.alloc.some((a) => lotP[a.lotId] !== l.productId)) return { status: 400, error: 'The stock taken from ' + 'the sender must match the quantity sent' };
        nb = Object.assign({}, o, { status: 'in_transit', date: body.date, carrier: String(body.carrier || '').slice(0, 80), lines, gaps: true, by: u.name, byId: u.id, sentAt: now });
        const problems = KC.validateTransfer(raw, Object.assign({}, nb, { id })); if (problems.length) return { status: 409, error: 'Not enough stock', details: problems };
      } else return { status: 400, error: 'Send this request before receiving it' };
      nb.updatedAt = now; Object.keys(body).forEach((k) => delete body[k]); Object.assign(body, nb);
    } else if (col === 'transfers' && prev && prev.data.gaps && (prev.data.status === 'received' || body.status === 'received')) {
      // transfers with open gaps: the receiver types what was counted (no cap, nothing booked as a loss); later only a
      // manager corrects the quantity sent or received, or closes a gap with a cause. The first figures never change.
      const pd = prev.data; const B = body; const n3 = (v) => Math.round(Number(v) * 1000) / 1000; const now = new Date().toISOString();
      const isNum = (v) => v !== undefined && v !== null && v !== '' && isFinite(Number(v)) && Number(v) >= 0;
      let nb;
      if (pd.status === 'in_transit') {
        if (pd.to !== here) return { status: 403, error: 'Only ' + await plName(pd.to) + ' receives this transfer. Switch to that place at the top first.' };
        const inLines = (B.lines || []).slice(); (pd.lines || []).forEach((l, i) => { if (!Number(l.qty)) inLines[i] = { receivedQty: 0 }; }); // asked for but not sent: nothing to count
        const rd = B.receivedDate; if (rd && (!goodDay(rd) || rd < KC.trSentDay(pd))) return { status: 400, error: 'The day it was received cannot be before the day it was sent, or in the future' };
        if ((pd.lines || []).some((l, i) => !isNum((inLines[i] || {}).receivedQty))) return { status: 400, error: 'Type the quantity counted for every item' };
        nb = Object.assign({}, pd, { status: 'received', receivedAt: now, receivedById: u.id, receivedBy: u.name, receiveNote: String(B.receiveNote || '').slice(0, 300), ...(rd ? { receivedDate: rd } : {}),
          lines: pd.lines.map((l, i) => Object.assign({}, l, { receivedQty: n3(inLines[i].receivedQty) })) });
      } else {
        if (B.status !== 'received') return { status: 409, error: 'A received transfer cannot be cancelled. Correct the quantities or settle the gap instead.' };
        if (!P.approve && !P.allLocations) return { status: 403, error: 'Only a manager can correct or settle a transfer gap' };
        if (![pd.from || 'main', HO].includes(here)) return { status: 403, error: 'A gap is settled at ' + await plName(pd.from || 'main') + ' or at head office. Switch to that place at the top first.' };
        const log = Array.isArray(pd.fixLog) ? pd.fixLog.slice(-200) : []; let allocChanged = false;
        const lines = [];
        for (const [i, l] of (pd.lines || []).entries()) {
          const b = (B.lines || [])[i] || {}; const o = Object.assign({}, l);
          for (const f of ['sentFix', 'recvFix']) {
            const v = b[f] === undefined ? l[f] : b[f];
            const nv = isNum(v) ? n3(v) : undefined; if (v !== undefined && v !== null && v !== '' && !isNum(v)) return { status: 400, error: 'A corrected quantity must be 0 or more' };
            if ((nv ?? null) !== (l[f] ?? null)) log.push({ at: now, by: u.name, byId: u.id, line: i, field: f, from: l[f] ?? null, to: nv ?? null });
            if (nv === undefined) delete o[f]; else o[f] = nv;
          }
          const cause = String(b.cause === undefined ? l.cause || '' : b.cause || '').slice(0, 80);
          if (cause !== (l.cause || '')) log.push({ at: now, by: u.name, byId: u.id, line: i, field: 'cause', from: l.cause || '', to: cause });
          if (cause) o.cause = cause; else delete o.cause;
          const L = KC.trLine(o);
          const wantSettle = b.settled === undefined ? !!l.settled : !!b.settled;
          if (wantSettle && L.gap) { if (!cause) return { status: 400, error: 'Choose the cause of the gap before closing it' }; o.settled = l.settled && l.settled.at ? l.settled : { at: now, by: u.name, byId: u.id }; if (!l.settled) log.push({ at: now, by: u.name, byId: u.id, line: i, field: 'settled', from: false, to: true }); }
          else { if (l.settled) log.push({ at: now, by: u.name, byId: u.id, line: i, field: 'settled', from: true, to: false }); delete o.settled; }
          if (Array.isArray(b.alloc) && JSON.stringify(b.alloc) !== JSON.stringify(l.alloc || [])) { o.alloc = b.alloc.map((a) => ({ lotId: String(a.lotId), qty: n3(a.qty) })).filter((a) => a.qty > 0); allocChanged = true; }
          if (Math.abs((o.alloc || []).reduce((t, a) => t + Number(a.qty), 0) - L.sent) > 1e-6) return { status: 400, error: 'The stock taken from ' + 'the sender must match the quantity sent' };
          lines.push(o);
        }
        nb = Object.assign({}, pd, { lines, fixLog: log });
        if (allocChanged) {
          const raw = await loadAll(c, u.tenant_id); const lotP = {}; (raw.lots || []).forEach((x) => (lotP[x.id] = x.productId));
          if (lines.some((l) => (l.alloc || []).some((a) => lotP[a.lotId] !== l.productId))) return { status: 400, error: 'Stock of another item cannot be used' };
          const problems = KC.validateTransfer(raw, Object.assign({}, nb, { id })); if (problems.length) return { status: 409, error: 'Not enough stock at ' + 'the sending branch for this correction', details: problems };
        }
      }
      Object.keys(body).forEach((k) => delete body[k]); Object.assign(body, nb);
    } else if (col === 'transfers' && prev && prev.data.status === 'in_transit' && body.status === 'received') {
      if (prev.data.to !== here) return { status: 403, error: 'Only ' + await plName(prev.data.to) + ' receives this transfer. Switch to that place at the top first.' };
      // keep what was sent; only the received quantities may change, and the server books any shortfall as a loss
      const sent = prev.data.lines || []; body.lines = sent.map((l, i) => Object.assign({}, l, { receivedQty: Math.max(0, Math.min(Number(l.qty), Number(((body.lines || [])[i] || {}).receivedQty ?? l.qty))) }));
      body.from = prev.data.from; body.to = prev.data.to; body.receivedById = u.id; body.receivedBy = u.name;
      for (const [li, l] of body.lines.entries()) { let miss = Number(l.qty) - Number(l.receivedQty); let ai = 0; for (const a of (l.alloc || []).slice().reverse()) { if (miss <= 0) break; const take = Math.min(miss, Number(a.qty)); miss -= take; await c.query(`INSERT INTO documents(tenant_id,collection,id,data,updated_by) VALUES ($1,'adjustments',$2,$3,$4) ON CONFLICT (tenant_id,collection,id) DO UPDATE SET data=EXCLUDED.data`, [u.tenant_id, 'a_tr_' + id + '_' + li + '_' + (ai++), JSON.stringify({ date: new Date().toISOString().slice(0, 10), productId: l.productId, lotId: a.lotId, qty: -take, locationId: body.to, reason: 'Missing in transfer', notes: 'Transfer ' + (body.no || id), by: u.name, byId: u.id }), u.id]); } }
    } else if (col === 'transfers') {
      if (prev && prev.data.status !== 'in_transit') return { status: 409, error: 'This transfer is closed and cannot be changed' };
      if (!prev && body.status !== 'in_transit') return { status: 400, error: 'A new transfer starts on the way' };
      if (u.edition === 'import' && body.date && !goodDay(body.date)) return { status: 400, error: 'Check the day it was sent' };
      if (prev) body.gaps = !!prev.data.gaps; else body.gaps = !!body.gaps;
      const raw = await loadAll(c, u.tenant_id);
      if (!P.allLocations && body.from !== (u.location_id || 'main')) return { status: 403, error: 'You can only move stock out of your own location' };
      if (body.from !== here || (prev && prev.data.from !== here)) return { status: 403, error: 'Only ' + await plName(prev ? prev.data.from : body.from) + ' sends or cancels this transfer. Switch to that place at the top first.' };
      if (prev) { body.from = prev.data.from; }
      const problems = KC.validateTransfer(raw, Object.assign({}, body, { id }));
      if (problems.length) return { status: 409, error: 'Not enough stock', details: problems };
    }
    // a pack already sold keeps its contents (past sales and stock would change): make a new pack instead
    if (col === 'packs') {
      const its = (b) => JSON.stringify(((b && b.items) || []).map((x) => [String(x.productId), Number(x.qty)]));
      body.items = (body.items || []).filter((x) => x && x.productId && Number(x.qty) > 0).slice(0, 12).map((x) => ({ productId: String(x.productId), qty: Math.round(Number(x.qty) * 1000) / 1000 }));
      if (!String(body.name || '').trim()) return { status: 400, error: 'Name the pack' };
      if (!body.items.length) return { status: 400, error: 'Choose the items in the pack' };
      if (prev && its(prev.data) !== its(body)) { const sold = (await c.query("SELECT 1 FROM documents WHERE tenant_id=$1 AND collection='sales' AND data @> $2::jsonb LIMIT 1", [u.tenant_id, JSON.stringify({ lines: [{ bundle: { id } }] })])).rows[0]; if (sold) return { status: 409, error: 'This pack was already sold, so its contents cannot change. Make a new pack instead.' }; }
    }
    // branches and head office: only a manager confirms money received or accepts an expense as deducted
    if (col === 'moves' || col === 'expenses') {
      const mgr = P.approve || P.allLocations; const o = prev ? prev.data : {};
      if (col === 'moves') {
        const was = !!(o.hoConfirmed && o.hoConfirmed.at), now = !!(body.hoConfirmed && body.hoConfirmed.at);
        if (was !== now && !mgr) return { status: 403, error: 'Only a manager confirms money received by head office' };
        if (was !== now && here !== HO) return { status: 403, error: 'Head office confirms the money it received. Switch to ' + await plName(HO) + ' at the top first.' };
        if (was && prev && (Number(body.hoAmount ?? body.sent) !== Number(o.hoAmount ?? o.sent) || String(body.hoLoc || '') !== String(o.hoLoc || '') || !!body.ho !== !!o.ho || !!body.deleted !== !!o.deleted)) return { status: 409, error: 'This payment was confirmed by head office and cannot be changed' };
        if ((body.ho || o.ho) && was === now && JSON.stringify([body.ho || false, body.hoLoc || '', Number(body.hoAmount ?? body.sent), body.fromId, body.toId, Number(body.sent), body.date, !!body.deleted]) !== JSON.stringify([o.ho || false, o.hoLoc || '', Number(o.hoAmount ?? o.sent), o.fromId, o.toId, Number(o.sent), o.date, !!o.deleted])) {
          // a payment to head office is recorded (and changed) by the branch that pays it, from its own account into one of head office's
          const bl = String(body.ho ? body.hoLoc || '' : o.hoLoc || '');
          if (here !== bl) return { status: 403, error: 'The branch records what it pays. Switch to ' + await plName(bl) + ' at the top first.' };
          if (body.ho) {
            const locs2 = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='locations'", [u.tenant_id])).rows.map((r) => Object.assign({ id: r.id }, r.data));
            const saved2 = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='accounts'", [u.tenant_id])).rows.map((r) => Object.assign({ id: r.id }, r.data));
            const S2 = await tenantSettings(c, u.tenant_id); const accs = KC.moneyAccounts({ accounts: saved2, locations: locs2 }, S2);
            const pl = (aid) => { const a = accs.find((x) => x.id === aid); return a ? (KC.accLoc(a) || HO) : null; };
            if (pl(body.fromId) !== bl) return { status: 400, error: 'Pay from an account of ' + await plName(bl) };
            if (pl(body.toId) !== HO) return { status: 400, error: 'Pay into an account of ' + await plName(HO) };
          }
        }
        if (now) body.hoConfirmed = was ? o.hoConfirmed : { at: new Date().toISOString(), by: u.name, byId: u.id }; else delete body.hoConfirmed;
        if (was && prev && (Number(body.sent) !== Number(o.sent) || body.fromId !== o.fromId || body.toId !== o.toId || body.date !== o.date)) return { status: 409, error: 'This payment was confirmed by head office and cannot be changed' };
        if (body.ho) { body.hoAmount = Math.round(Number(body.hoAmount ?? body.sent) * 100) / 100; body.hoLoc = String(body.hoLoc || ''); }
      } else if (!!o.hoDeduct !== !!body.hoDeduct) {
        if (!mgr) return { status: 403, error: 'Only a manager decides which expenses head office takes off' };
        if (here !== HO) return { status: 403, error: 'Head office decides this. Switch to ' + await plName(HO) + ' at the top first.' };
        body.hoBy = u.name; body.hoAt = new Date().toISOString();
      } else if (prev) { body.hoDeduct = !!o.hoDeduct; if (o.hoBy) { body.hoBy = o.hoBy; body.hoAt = o.hoAt; } }
    }
    if (col === 'sales') {
      const sentDl = body.delivery;
      if (body.delivery) body.delivery = KC.cleanDelivery(body.delivery); else delete body.delivery;
      { const g = await riders.saleGuard(c, u, body, prev ? prev.data : null, sentDl, P.settings && u.edition === 'import'); if (g) return g; }
      // a tip: a whole, positive amount (paid on top of the bill, for the person who served)
      if (body.tip !== undefined) { const tp = Math.max(0, Math.round(Number(body.tip) || 0)); if (tp) { body.tip = tp; body.tipFor = String(body.tipFor || '').slice(0, 64); body.tipForName = String(body.tipForName || '').slice(0, 80); } else { delete body.tip; delete body.tipFor; delete body.tipForName; } }
      const old = prev ? prev.data : null;
      if (!P.allLocations && (body.locationId || 'main') !== (u.location_id || 'main')) return { status: 403, error: 'You can only sell at your own location' };
      if (!old) { body.createdById = u.id; body.createdBy = u.name; if (!P.sell) return { status: 403, error: 'You cannot make sales' }; }
      else {
        body.createdById = old.createdById; body.createdBy = old.createdBy;
        if (!P.salesAll && old.createdById !== u.id) return { status: 403, error: 'You can only change your own sales' };
      }
      // risky actions: refused unless allowed — by permission, or by a manager's approval on the spot (see /api/approvals)
      const RULES = Object.assign({}, KC.DEFAULT_SETTINGS.approvals, ((await tenantSettings(c, u.tenant_id)) || {}).approvals || {});
      const needs = []; const need = (action, error) => { if (!needs.some((n) => n.action === action)) needs.push({ action, error }); };
      if (old && old.status !== 'cancelled' && body.status === 'cancelled' && (!P.cancel || (RULES.cancel && !P.approve))) need('cancel', P.cancel ? 'Cancelling a sale needs a manager\'s approval' : 'You cannot cancel sales');
      const oldPays = new Set(((old && old.payments) || []).map((p) => p.id)), newPays = (body.payments || []);
      if (old && (old.payments || []).some((p) => !newPays.find((n) => n.id === p.id)) && (!P.cancel || (RULES.cancel && !P.approve))) need('cancel', P.cancel ? 'Deleting a payment needs a manager\'s approval' : 'You cannot remove payments');
      const refunded = newPays.filter((p) => !oldPays.has(p.id) && Number(p.amount) < 0).reduce((t, p) => t - Number(p.amount), 0);
      if (refunded > 0 && Number(RULES.refundAbove) > 0 && refunded > Number(RULES.refundAbove) && !P.approve) need(body.status === 'cancelled' ? 'cancel' : 'returns', 'A refund of ' + grp(refunded) + ' F needs a manager\'s approval');
      if (newPays.some((p) => !oldPays.has(p.id) && Number(p.amount) > 0) && !P.payments) return { status: 403, error: 'You cannot record payments' };
      // who collected the money is decided by the server (cash handover depends on it)
      newPays.forEach((p) => { if (!oldPays.has(p.id)) { p.byId = u.id; p.by = u.name; } else { const o = old.payments.find((x) => x.id === p.id); p.byId = o.byId; p.by = o.by; } });
      // load settings early so MoMo fee / txn-id rules use this tenant's tables
      const raw = await loadAll(c, u.tenant_id);
      raw._priceLoc = body.locationId || 'main'; if (/^\d{4}-\d{2}-\d{2}/.test(String(body.date || ''))) raw._priceDate = String(body.date).slice(0, 10); // the prices of that branch, that day
      const paySettings = Object.assign({}, KC.DEFAULT_SETTINGS, raw.settings || {});
      for (const p of newPays) {
        if (oldPays.has(p.id)) {
          const o = (old.payments || []).find((x) => x.id === p.id);
          if (o) { p.fee = o.fee; p.ref = o.ref; p.method = o.method; p.account = o.account; p.amount = o.amount; p.date = o.date; if (o.phone) p.phone = o.phone; else delete p.phone; }
          continue;
        }
        p.fee = Math.max(0, Number(p.fee) || 0);
        if (!KC.isMobileMoney(p.method) || Number(p.amount) < 0) p.fee = 0;
        p.ref = String(p.ref || '').trim();
        if (p.phone != null) { p.phone = String(p.phone).trim().slice(0, 30); if (!p.phone) delete p.phone; } // the customer's mobile money number
        const payErr = KC.validatePayment(p, paySettings);
        if (payErr) return { status: 400, error: payErr };
      }
      { // paid with an advance: never more than what this customer left at this branch
        const advOf = (s) => ((s && s.payments) || []).filter((p) => p.method === KC.ADVANCE).reduce((t, p) => t + Number(p.amount), 0); const adv = advOf(body);
        if (newPays.some((p) => p.method === KC.ADVANCE && !oldPays.has(p.id)) && (u.edition !== 'import' || !body.customerId)) return { status: 400, error: 'Choose the customer whose advance is used' };
        if (adv > 0.5 && (!old || adv > advOf(old) + 0.5 || (old.customerId || '') !== (body.customerId || '') || (old.locationId || 'main') !== (body.locationId || 'main'))) {
          const deposits = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='deposits' AND data->>'customerId'=$2", [u.tenant_id, String(body.customerId || '')])).rows.map((r) => Object.assign({}, r.data, { id: r.id }));
          const held = KC.advances({ deposits, sales: raw.sales }, { customerId: String(body.customerId || ''), loc: body.locationId || 'main', notSale: id }).held;
          if (adv > held + 0.5) return { status: 409, error: 'This customer has only ' + grp(Math.max(0, held)) + ' F of advance here' };
        }
      }
      // every sale has a transaction id; once set it never changes
      body.txnId = old ? KC.saleTxnId(old) : (TXN_RE.test(String(body.txnId || '')) ? String(body.txnId) : KC.newTxnId('TX', body.date));
      const oldRet = JSON.stringify(((old && old.lines) || []).map((l) => l.returns || [])), newRet = JSON.stringify((body.lines || []).map((l) => l.returns || []));
      if (old && oldRet !== newRet && !P.returns) need('returns', 'You cannot process returns');
      const linesChanged = !old || JSON.stringify((old.lines || []).map((l) => [l.productId, l.qty, l.unitPrice])) !== JSON.stringify((body.lines || []).map((l) => [l.productId, l.qty, l.unitPrice]));
      if (linesChanged && !P.sell) return { status: 403, error: 'You cannot change sale items' };
      const pct = Number(RULES.discountPct) > 0 && !P.approve ? Number(RULES.discountPct) : 0;
      if (!P.discount || pct) {
        const C0 = KC.computeAll(raw);
        const cust = body.customerId ? ((await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='customers' AND id=$2", [u.tenant_id, body.customerId])).rows[0] || {}).data : null;
        const more = Number(body.discount || 0) > Number((old && old.discount) || 0);
        if (more && !P.discount) need('discount', 'You cannot give discounts');
        if (more && pct) { const sub = (body.lines || []).reduce((t, l) => t + Number(l.unitPrice) * Number(l.qty), 0); if (sub > 0 && Number(body.discount) / sub * 100 > pct + 0.01) need('discount', 'A discount above ' + pct + '% needs a manager\'s approval'); }
        for (const l of body.lines || []) {
          const before = old && (old.lines || []).find((o) => o.productId === l.productId);
          if (l.bundle || (before && Number(before.unitPrice) === Number(l.unitPrice)) || !C0.prodX[l.productId]) continue; // a pack's own reduction is set by who made the pack
          if (!P.discount && u.edition !== 'import' && Number(l.unitPrice) < KC.priceFloor(C0, l.productId, l.qty, cust) - 0.5) need('discount', 'Price for ' + (l.name || 'an item') + ' is below the minimum'); // Brocan: allowed, flagged below
          const full = Number(C0.prodX[l.productId].priceMax) || 0;
          if (pct && full > 0 && (full - Number(l.unitPrice)) / full * 100 > pct + 0.01) need('discount', (l.name || 'An item') + ' is more than ' + pct + '% below its price — a manager must approve');
        }
      }
      // a price outside the item's range is kept on the line (Brocan lets it through, flagged), with the range of that day
      if (u.edition === 'import') { const C1 = KC.computeAll(raw); const cu = body.customerId ? ((await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='customers' AND id=$2", [u.tenant_id, body.customerId])).rows[0] || {}).data || null : null; // wholesale customers have their own lowest price
        const RULE = (raw.settings || {}).priceRule || 'flag'; const out = []; // flag: let through · ask: a manager approves · block: refused
        const packFlags = {}; // a pack is flagged as one: its price against the pack's range
        for (const l of body.lines || []) { if (!l.bundle || typeof l.bundle !== 'object' || packFlags[l.bundle.key]) continue; const b = l.bundle;
          const wasB = old && (old.lines || []).find((o) => o.bundle && o.bundle.id === b.id && Number(o.bundle.price) === Number(b.price));
          if (wasB) { packFlags[b.key] = { f: wasB.priceFlag || '', r: wasB.priceRange }; continue; }
          const pk = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='packs' AND id=$2", [u.tenant_id, String(b.id || '')])).rows[0];
          if (!pk) return { status: 400, error: 'The pack ' + String(b.name || '') + ' no longer exists' };
          const pp = KC.packPrices(pk.data, C1, raw.products || []); const f = KC.packFlag(pp, b.price); packFlags[b.key] = { f, r: [pp.low, pp.normal, pp.high] }; if (f) out.push([b.name || 'Pack', pp.low, pp.high]); }
        for (const l of body.lines || []) { if (l.bundle && typeof l.bundle === 'object') { const pf = packFlags[l.bundle.key] || {}; if (pf.f) { l.priceFlag = pf.f; l.priceRange = pf.r; } else { delete l.priceFlag; delete l.priceRange; } continue; }
          const pr = (raw.products || []).find((x) => x.id === l.productId); const was = old && (old.lines || []).find((o) => o.productId === l.productId && Number(o.unitPrice) === Number(l.unitPrice));
          if (was) { if (was.priceFlag) { l.priceFlag = was.priceFlag; l.priceRange = was.priceRange; } else { delete l.priceFlag; delete l.priceRange; } continue; }
          const f = pr ? KC.priceFlag(C1, pr, l.unitPrice, l.qty, cu) : ''; const px = C1.prodX[l.productId] || {};
          if (f) { l.priceFlag = f; l.priceRange = [Math.round(KC.priceFloor(C1, l.productId, l.qty, cu)), Math.round(Number(px.priceMax) || 0), Math.round(Number(px.priceHigh) || 0)]; out.push([l.name || pr.name, l.priceRange[0], l.priceRange[2]]); } else { delete l.priceFlag; delete l.priceRange; } }
        if (out.length && body.status !== 'cancelled') { const msg = 'Price not allowed: ' + out.map(([n, lo, hi]) => n + ' (' + grp(lo) + ' – ' + (hi ? grp(hi) : '…') + ')').join(', ');
          if (RULE === 'block') return { status: 400, error: msg };
          if (RULE === 'ask' && !P.approve) need('discount', msg); } }
      const problems = KC.validateSale(raw, Object.assign({}, body, { id }));
      if (!problems.length && body.customerId && body.status !== 'cancelled' && !P.credit) {
        const cust = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='customers' AND id=$2", [u.tenant_id, body.customerId])).rows[0];
        const C1 = KC.computeAll(Object.assign({}, raw, { sales: raw.sales.filter((x) => x.id !== id).concat([Object.assign({}, body, { id })]) }));
        const lim = KC.creditLimitOf(C1.S, cust && cust.data);
        const owed = KC.customerBalance(Object.assign({}, raw, { sales: raw.sales.filter((x) => x.id !== id).concat([Object.assign({}, body, { id })]) }), C1, body.customerId);
        const before = KC.customerBalance(raw, KC.computeAll(raw), body.customerId);
        if (lim !== null && owed > lim + 0.5 && owed > before + 0.5) need('credit', 'Credit limit exceeded (' + grp(owed) + ' > ' + grp(lim) + ' F)');
      }
      if (problems.length) return { status: 409, error: problems.find((x) => /reserved for online orders/.test(x)) || 'Not enough stock', details: problems }; /* units held by an unpaid online order: say so */
      KC.stampSaleCosts(KC.computeAll(raw), body, old); // the cost of each unit sold is fixed now: later purchase edits never change this sale's profit
      // each risky action needs its own approval for this sale, from someone allowed to do it
      const given = [].concat(body.approval || []).map(readApproval).filter((a) => a && a.tid === u.tenant_id && a.for === u.id && a.ref === id); delete body.approval;
      body.approvals = ((old && old.approvals) || []).slice(0, 50);
      for (const n of needs) {
        const ok = given.find((a) => a.action === n.action);
        if (!ok) return { status: 403, error: n.error + ' — a manager must approve.', code: 'approval_required', details: { action: n.action, ref: id, message: n.error } };
        body.approvals.push({ action: n.action, byId: ok.by, by: ok.name, at: new Date().toISOString(), forId: u.id, for: u.name });
      }
      if (!body.approvals.length) delete body.approvals;
    }
    if (col === 'closings') { // closing the day: the server works out what each account should hold; only the owner reopens
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['closings:' + u.tenant_id]);
      const raw = await loadMoney(c, u.tenant_id); const today = KC.addDays(new Date().toISOString().slice(0, 10), 1);
      const pd = prev ? Object.assign({}, prev.data, { id }) : null; const nb = Object.assign({}, body, { id });
      const bad = KC.closingCheck(nb, pd, raw, raw.settings, { today, canReopen: anyU(u, ['capital']) }); if (bad) return { status: 400, error: bad };
      Object.keys(body).forEach((k) => delete body[k]); Object.assign(body, nb); delete body.id;
      if (!pd) { body.byId = u.id; body.by = u.name; body.at = new Date().toISOString(); body.countedBy = String(body.countedBy || '').slice(0, 80); }
      else if (body.reopened && !pd.reopened) { body.reopenedById = u.id; body.reopenedBy = u.name; body.reopenedAt = new Date().toISOString(); }
      if (!P.allLocations && body.place !== (u.location_id || 'main') && !anyU(u, ['capital'])) return { status: 403, error: 'You can only close the day at your own location' };
    }
    if (u.edition === 'import' && KC.STOCK_LOCK_COLS.includes(col)) { const lk = await lockGate(c, u.tenant_id, col, Object.assign({}, body, { id }), prev ? Object.assign({}, prev.data, { id }) : null); if (lk) return { status: 409, error: lk, code: 'locked' }; } // a closed day's stock stays as it was too
    await c.query(`INSERT INTO documents(tenant_id,collection,id,data,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,now())
                   ON CONFLICT (tenant_id,collection,id) DO UPDATE SET data=EXCLUDED.data, updated_by=EXCLUDED.updated_by, updated_at=now()`, [u.tenant_id, col, id, JSON.stringify(body), u.id]);
    await c.query('INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,collection,doc_id,before,after) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [u.tenant_id, u.id, u.name, body.locationId || body.to || u.location_id || 'main', prev ? 'update' : 'create', col, id, prev ? JSON.stringify(prev.data) : null, JSON.stringify(body)]);
    return { ok: true };
  }); } catch (e) { if (e.code === '23505' && col === 'settings') return err(res, 409, 'This shop address was just taken by another shop. Choose another.'); throw e; }
  if (result.error) return err(res, result.status, result.error, result.code === 'approval_required' ? { code: result.code, details: result.details } : result.details ? { details: result.details } : result.code ? { code: result.code, limit: result.limit } : undefined);
  broadcast(u.tenant_id, col, id); also.forEach((c2) => broadcast(u.tenant_id, c2));
  res.json({ ok: true });
}));

app.delete('/api/data/:col/:id', auth, colOk, requireActive, wrap(async (req, res) => {
  const { col, id } = req.params; const u = req.user;
  if (KC.COLLECTION_FEATURE[col] && !KC.anyOn(u.features, KC.COLLECTION_FEATURE[col])) return planOff(res, KC.COLLECTION_FEATURE[col][0]);
  if (!anyU(u, DELETE_PERMS[col])) return err(res, 403, 'You do not have permission to delete ' + col);
  if (col === 'sales') return err(res, 400, 'Sales are never deleted — cancel them instead');
  if (col === 'settings') return err(res, 400, 'Settings cannot be deleted');
  if (col === 'accounts' && KC.BUILTIN_IDS.includes(id)) return err(res, 400, 'This account comes with Aahsso — hide it instead');
  { const g = await tx((c) => clockGate(c, u)); if (g) return err(res, 403, g); }
  const r = await tx(async (c) => {
    if (col === 'moves' || col === 'transfers') { // money head office confirmed, and transfers already counted, stay
      const cur0 = (await c.query('SELECT data FROM documents WHERE tenant_id=$1 AND collection=$2 AND id=$3', [u.tenant_id, col, id])).rows[0];
      if (cur0 && col === 'moves' && cur0.data.hoConfirmed && cur0.data.hoConfirmed.at) return { status: 409, error: 'This payment was confirmed by head office and cannot be deleted' };
      if (cur0 && col === 'transfers' && cur0.data.status === 'received') return { status: 409, error: 'A received transfer cannot be deleted' };
      const P = perms(u); const here = P.allLocations ? (String(req.query.at || '') || u.location_id || 'main') : (u.location_id || 'main');
      if (cur0 && col === 'moves' && cur0.data.ho && here !== String(cur0.data.hoLoc || '')) return { status: 403, error: 'Only the branch that paid can delete this payment. Switch to that place at the top first.' };
      if (cur0 && col === 'transfers' && here !== (cur0.data.status === 'requested' ? cur0.data.to : cur0.data.from || 'main')) return { status: 403, error: 'Only the sending place can delete this transfer. Switch to that place at the top first.' };
    }
    if (col === 'packs') {
      const sold = (await c.query("SELECT 1 FROM documents WHERE tenant_id=$1 AND collection='sales' AND data @> $2::jsonb LIMIT 1", [u.tenant_id, JSON.stringify({ lines: [{ bundle: { id } }] })])).rows[0];
      if (sold) return { status: 409, error: 'This pack was already sold. Hide it instead of deleting it.' };
    }
    if (col === 'lots' || col === 'products') {
      const raw = await loadAll(c, u.tenant_id);
      const used = raw.sales.some((s) => (s.lines || []).some((l) => (col === 'products' ? l.productId === id : (l.alloc || []).some((a) => a.lotId === id))));
      if (used) return { status: 409, error: 'This record has sales and cannot be deleted' };
    }
    { const cur = (await c.query('SELECT data FROM documents WHERE tenant_id=$1 AND collection=$2 AND id=$3', [u.tenant_id, col, id])).rows[0];
      const lk = cur && (u.edition === 'import' || !KC.STOCK_LOCK_COLS.includes(col)) && await lockGate(c, u.tenant_id, col, null, Object.assign({}, cur.data, { id })); if (lk) return { status: 409, error: lk }; }
    const prev = (await c.query('DELETE FROM documents WHERE tenant_id=$1 AND collection=$2 AND id=$3 RETURNING data', [u.tenant_id, col, id])).rows[0];
    if (col === 'moves') await c.query("DELETE FROM documents WHERE tenant_id=$1 AND collection='expenses' AND id=$2", [u.tenant_id, 'e_mv_' + id]);
    if (prev) await c.query("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,collection,doc_id,before) VALUES ($1,$2,$3,$4,'delete',$5,$6,$7)", [u.tenant_id, u.id, u.name, u.location_id || 'main', col, id, JSON.stringify(prev.data)]);
    return { ok: true };
  });
  if (r.error) return err(res, r.status, r.error);
  broadcast(u.tenant_id, col, id); if (col === 'moves') broadcast(u.tenant_id, 'expenses');
  res.json({ ok: true });
}));

/* ---------- backup / restore (same file format as the hosted app) ---------- */
app.get('/api/export', auth, requireFeature('excel'), requirePerm('export'), wrap(async (req, res) => {
  const r = await q('SELECT collection, id, data FROM documents WHERE tenant_id=$1', [req.user.tenant_id]);
  const data = {}; COLLECTIONS.forEach((c) => (data[c] = []));
  r.rows.forEach((x) => data[x.collection] && data[x.collection].push(Object.assign({}, x.data, { id: x.id })));
  res.setHeader('Content-Disposition', 'attachment; filename="aahsso-backup.json"');
  res.json({ app: 'aahsso', version: 1, exportedAt: new Date().toISOString(), business: req.user.tenant_name, data });
}));
/* ---------- receipt scanning: a photo or PDF of a receipt / invoice → purchase lines (read by Claude) ----------
 * The files are sent to the AI and not kept. Each scan is logged (receipt_scans) for the monthly limit: the plan's
 * "Receipt scans a month", or RECEIPT_SCANS_PER_MONTH (default 200) when the plan sets none. */
const scanLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.RECEIPT_SCANS_PER_10MIN || 20), standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => 'scan:' + req.user.tenant_id, message: { error: 'Too many scans in a few minutes — please wait a little' } });
const scanMax = (u) => { const v = u.ent && u.ent.limits && u.ent.limits.maxReceiptScans; return v ? Number(v) : Number(process.env.RECEIPT_SCANS_PER_MONTH || 200); };
const scansUsed = async (tid) => (await q("SELECT count(*)::int AS n FROM receipt_scans WHERE tenant_id=$1 AND counted AND created_at >= date_trunc('month', now())", [tid])).rows[0].n;
app.get('/api/purchases/scan', auth, wrap(async (req, res) => res.json({ on: receipts.configured(), used: await scansUsed(req.user.tenant_id), max: scanMax(req.user) })));
app.post('/api/purchases/scan', auth, requireActive, requireFeature('receiptScan'), requirePerm('purchases'), scanLimiter, wrap(async (req, res) => {
  const u = req.user; const b = req.body || {}; const max = scanMax(u); const used = await scansUsed(u.tenant_id);
  if (max && used >= max) return err(res, 402, 'You have used the ' + max + ' receipt scans of this month. Upgrade in Billing & subscription for more, or import the Excel template.', { code: 'plan_limit', limit: 'maxReceiptScans', max, used });
  const t0 = Date.now(); let out = null, fail = null;
  try { out = await receipts.readReceipts(b.files, { categories: Array.isArray(b.categories) ? b.categories : [], currency: b.currency }); } catch (e) { fail = e; }
  const us = (out && out.usage) || (fail && fail.usage) || null; const counted = !!(us && us.input);
  await q('INSERT INTO receipt_scans (tenant_id, user_id, files, counted, receipts, lines, model, input_tokens, output_tokens, ms, error) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [u.tenant_id, u.id, Array.isArray(b.files) ? b.files.length : 0, counted, out ? out.receipts.length : 0, out ? out.receipts.reduce((a, x) => a + x.lines.length, 0) : 0, us ? us.model : null, us ? us.input : 0, us ? us.output : 0, Date.now() - t0, fail ? String(fail.message).slice(0, 300) : (out && !out.receipts.length ? 'unreadable: ' + out.unreadable : null)]).catch((e) => console.error('receipt_scans log', e.message));
  if (fail) { if (!fail.status) throw fail; if (fail.cause) console.error('receipt scan:', fail.cause.status || '', fail.cause.message); return err(res, fail.status, fail.message); }
  res.json({ receipts: out.receipts, unreadable: out.unreadable, used: used + (counted ? 1 : 0), max });
}));
app.post('/api/import', auth, requireActive, requirePerm('settings'), wrap(async (req, res) => {
  const b = req.body; if (!b || !['aahsso', 'kargo'].includes(b.app) || !b.data) return err(res, 400, 'Not an Aahsso backup file');
  const n = await importBackup(req.user.tenant_id, req.user.id, b);
  await fillCodes(req.user.tenant_id);
  COLLECTIONS.forEach((c) => broadcast(req.user.tenant_id, c));
  res.json({ ok: true, imported: n });
}));
async function importBackup(tid, uid, b) {
  return tx(async (c) => {
    let n = 0;
    for (const col of COLLECTIONS) for (const d of b.data[col] || []) {
      if (!d || !d.id || !ID_RE.test(d.id)) continue;
      const body = Object.assign({}, d); const id = col === 'settings' ? 'main' : body.id; delete body.id;
      await c.query(`INSERT INTO documents(tenant_id,collection,id,data,updated_by) VALUES ($1,$2,$3,$4,$5)
                     ON CONFLICT (tenant_id,collection,id) DO UPDATE SET data=EXCLUDED.data, updated_by=EXCLUDED.updated_by, updated_at=now()`, [tid, col, id, JSON.stringify(body), uid]);
      n++;
    }
    await c.query("INSERT INTO audit_log(tenant_id,user_id,action,doc_id) VALUES ($1,$2,'import',$3)", [tid, uid, String(n)]);
    return n;
  });
}

/* ---------- team management ---------- */
/* ---------- manager approval on the spot ----------
 * A cashier who may not cancel, refund, discount below the minimum or go over a credit limit (or who passes the limits
 * set in Settings → Approvals) asks a manager. The manager picks their name and types their PIN on the cashier's phone;
 * the server gives a short-lived approval for that one action on that one sale, and the sale records who approved. */
const APPROVAL_ACTIONS = { cancel: 'cancel', returns: 'returns', discount: 'discount', credit: 'credit' }; // action → the permission the approver needs
const b64u = (b) => Buffer.from(b).toString('base64url');
function approvalToken(p) { const body = b64u(JSON.stringify(p)); return body + '.' + crypto.createHmac('sha256', SECRET).update('approval:' + body).digest('base64url'); }
function readApproval(tok) {
  const [body, sig] = String(tok || '').split('.'); if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', SECRET).update('approval:' + body).digest('base64url');
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch (e) { return null; }
}
/** the permissions of another person of the same business (the approver) */
async function permsOf(id, me) {
  const r = (await q('SELECT id, name, role, perms, active, tenant_id, approval_pin_hash, approval_pin_fails, approval_pin_locked_until FROM users WHERE id::text=$1 AND tenant_id=$2', [String(id), me.tenant_id])).rows[0];
  if (!r || !r.active) return null;
  return { row: r, P: perms(Object.assign({}, r, { features: me.features, customRoles: me.customRoles })) };
}
app.get('/api/approvers', auth, wrap(async (req, res) => {
  const rows = (await q('SELECT id, name, role, perms, active, approval_pin_hash IS NOT NULL AS pin FROM users WHERE tenant_id=$1 AND active ORDER BY name', [req.user.tenant_id])).rows;
  const action = APPROVAL_ACTIONS[req.query.action] ? req.query.action : null;
  res.json({ approvers: rows.filter((r) => { const P = perms(Object.assign({}, r, { features: req.user.features, customRoles: req.user.customRoles })); return P.approve && (!action || P[APPROVAL_ACTIONS[action]]); }).map((r) => ({ id: r.id, name: r.name, pin: r.pin })) });
}));
app.post('/api/me/approval-pin', auth, authLimiter, wrap(async (req, res) => {
  const { password, pin } = req.body || {};
  if (!perms(req.user).approve) return err(res, 403, 'Only managers who approve for others need a PIN');
  if (!/^\d{4,6}$/.test(String(pin || ''))) return err(res, 400, 'The PIN is 4 to 6 digits');
  if (/^(\d)\1+$/.test(String(pin)) || '0123456789'.includes(String(pin)) || '9876543210'.includes(String(pin))) return err(res, 400, 'Choose a PIN that is harder to guess');
  const row = (await q('SELECT password_hash FROM users WHERE id=$1', [req.user.id])).rows[0];
  if (!(await bcrypt.compare(String(password || ''), row.password_hash))) return err(res, 400, 'Your password is wrong', { code: 'bad_password' });
  await q('UPDATE users SET approval_pin_hash=$1, approval_pin_fails=0, approval_pin_locked_until=NULL WHERE id=$2', [await bcrypt.hash(String(pin), 10), req.user.id]);
  res.json({ ok: true });
}));
app.post('/api/approvals', auth, requireActive, authLimiter, wrap(async (req, res) => {
  const { approverId, pin, action, ref, why } = req.body || {}; const u = req.user;
  if (!APPROVAL_ACTIONS[action]) return err(res, 400, 'Unknown action');
  if (!ID_RE.test(String(ref || ''))) return err(res, 400, 'Missing record');
  const a = await permsOf(approverId, u); if (!a) return err(res, 404, 'Choose who approves');
  if (!a.P.approve || !a.P[APPROVAL_ACTIONS[action]]) return err(res, 403, a.row.name + ' cannot approve this');
  if (!a.row.approval_pin_hash) return err(res, 400, a.row.name + ' has no approval PIN yet — set it in My profile');
  if (a.row.approval_pin_locked_until && new Date(a.row.approval_pin_locked_until) > new Date()) return err(res, 429, 'Too many wrong PINs for ' + a.row.name + '. Try again after ' + new Date(a.row.approval_pin_locked_until).toTimeString().slice(0, 5) + '.');
  if (!(await bcrypt.compare(String(pin || ''), a.row.approval_pin_hash))) {
    const f = (a.row.approval_pin_fails || 0) + 1;
    await q("UPDATE users SET approval_pin_fails=$1, approval_pin_locked_until=CASE WHEN $3 THEN now() + interval '15 minutes' END WHERE id=$2", [f >= 5 ? 0 : f, a.row.id, f >= 5]);
    await q("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,after) VALUES ($1,$2,$3,$4,'approval_failed',$5)", [u.tenant_id, u.id, u.name, u.location_id || 'main', JSON.stringify({ approver: a.row.name, action, ref })]);
    return err(res, 400, f >= 5 ? 'Wrong PIN — locked for 15 minutes' : 'Wrong PIN (' + (5 - f) + ' tr' + (5 - f === 1 ? 'y' : 'ies') + ' left)');
  }
  await q('UPDATE users SET approval_pin_fails=0, approval_pin_locked_until=NULL WHERE id=$1', [a.row.id]);
  await q("INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,after) VALUES ($1,$2,$3,$4,'approval',$5)", [u.tenant_id, a.row.id, a.row.name, u.location_id || 'main', JSON.stringify({ for: u.name, action, ref, why: String(why || '').slice(0, 200) })]);
  res.json({ approval: approvalToken({ tid: u.tenant_id, for: u.id, by: a.row.id, name: a.row.name, action, ref: String(ref), exp: Date.now() + 5 * 60e3 }), by: a.row.name });
}));
app.get('/api/team-names', auth, wrap(async (req, res) => {
  if (KC.isRider(req.user)) return res.json({ people: [{ id: req.user.id, name: req.user.name, role: 'rider', locationId: req.user.location_id, active: true }] });
  res.json({ people: (await q('SELECT id, name, role, location_id AS "locationId", active FROM users WHERE tenant_id=$1 AND deleted_at IS NULL ORDER BY name', [req.user.tenant_id])).rows });
}));
app.get('/api/users', auth, requirePerm('team'), wrap(async (req, res) => {
  res.json({ users: (await q('SELECT u.id,u.name,coalesce(p.login,u.login) AS login,u.email,u.role,u.perms,u.location_id AS "locationId",u.active,u.created_at,u.last_login_at FROM users u LEFT JOIN users p ON p.id=u.person_id WHERE u.tenant_id=$1 AND u.deleted_at IS NULL ORDER BY u.created_at', [req.user.tenant_id])).rows });
}));
const ROLE_OK_BASE = ['admin', 'manager', 'sales', 'viewer', 'resto_waiter', 'resto_cashier', 'resto_kitchen'];
const roleOk = (u, r) => r === 'rider' ? u.edition === 'import' && KC.anyOn(u.features, ['delivery']) : r !== 'owner' && (ROLE_OK_BASE.includes(r) || (KC.featureOn(u.features, 'customRoles') && !!(u.customRoles && u.customRoles[r])));
const cleanPerms = (p, u) => { const o = {}; if (u && !KC.featureOn(u.features, 'customRoles')) return o; if (p && typeof p === 'object') KC.PERMS.forEach(([k]) => { if (k in p) o[k] = !!p[k]; }); return o; };
app.post('/api/users', auth, requireActive, requirePerm('team'), wrap(async (req, res) => {
  const { name, login, password, role, perms: pp, locationId, email, sendEmail } = req.body || {};
  if (!name || !login || !password || !roleOk(req.user, role)) return err(res, 400, 'name, login, password and role (admin|manager|sales|viewer) are required');
  const rd = role === 'rider' ? riders.settings((req.body || {}).rider) : null; if (rd && rd.error) return err(res, 400, rd.error);
  if (email && !mailer.isEmail(email)) return err(res, 400, 'Type a valid email address (or leave it empty)');
  if (String(password).length < 6) return err(res, 400, 'Password must be at least 6 characters');
  if (role === 'admin' && req.user.role !== 'owner' && req.user.role !== 'admin') return err(res, 403, 'Only the owner or an admin can create admins');
  const lim = await billing.checkLimit(pool, req.user.tenant_id, 'maxUsers'); if (lim) return err(res, lim.status, lim.error, { code: lim.code, limit: lim.limit });
  try {
    const u = (await q('INSERT INTO users(tenant_id,name,login,password_hash,role,perms,location_id,email) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,name,login,email,role,perms,location_id', [req.user.tenant_id, name, String(login).trim().toLowerCase(), await bcrypt.hash(String(password), 10), role, JSON.stringify(role === 'rider' ? {} : cleanPerms(pp, req.user)), locationId || 'main', cleanEmail(email)])).rows[0];
    if (rd) { await tx((c) => riders.save(c, req.user, u.id, Object.assign(rd.data, { name: u.name, locationId: u.location_id || 'main', active: true }), null)); broadcast(req.user.tenant_id, 'riders', u.id); }
    res.json({ user: u, email: await staffEmail(req, u, String(password), sendEmail, false) });
  } catch (e) { if (e.code === '23505') return err(res, 409, (await q('SELECT 1 FROM users WHERE login=$1 AND deleted_at IS NOT NULL', [String(login).trim().toLowerCase()])).rowCount ? 'This login belonged to a removed account — use another login, or ask Aahsso support' : 'Login already in use'); throw e; }
}));
app.patch('/api/users/:id', auth, requirePerm('team'), wrap(async (req, res) => {
  const { role, active, password, name, perms: pp, locationId, email, sendEmail } = req.body || {};
  if (email && !mailer.isEmail(email)) return err(res, 400, 'Type a valid email address (or leave it empty)');
  const target = (await q('SELECT * FROM users WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL', [req.params.id, req.user.tenant_id])).rows[0];
  if (!target) return err(res, 404, 'User not found');
  if (target.role === 'owner' && req.user.role !== 'owner') return err(res, 403, 'Only the owner can change the owner');
  if (role && !roleOk(req.user, role)) return err(res, 400, 'Invalid role');
  if (target.id === req.user.id && (role || active === false || pp)) return err(res, 400, 'You cannot change your own role, permissions or disable yourself');
  if (role === 'admin' && !['owner', 'admin'].includes(req.user.role)) return err(res, 403, 'Only the owner or an admin can make someone an admin');
  if (target.role === 'admin' && !['owner', 'admin'].includes(req.user.role)) return err(res, 403, 'Only the owner or an admin can change an admin');
  const nowRider = (role || target.role) === 'rider'; let rd = null, rdOld = null;
  if (nowRider || target.role === 'rider') {
    rdOld = ((await q("SELECT data FROM documents WHERE tenant_id=$1 AND collection='riders' AND id=$2", [req.user.tenant_id, String(target.id)])).rows[0] || {}).data || null;
    if (nowRider && (req.body.rider || target.role !== 'rider')) { rd = riders.settings(req.body.rider); if (rd.error) return err(res, 400, rd.error); }
    // cash still with them, a delivery on the road or pay not received: settled first
    if (target.role === 'rider' && (!nowRider || active === false || (locationId && locationId !== (target.location_id || 'main')))) { const why = await tx((c) => riders.busy(c, req.user.tenant_id, target.id)); if (why) return err(res, 409, why); }
  }
  if (active === true && !target.active) { const lim = await billing.checkLimit(pool, req.user.tenant_id, 'maxUsers'); if (lim) return err(res, lim.status, lim.error, { code: lim.code, limit: lim.limit }); }
  await q('UPDATE users SET role=COALESCE($1,role), active=COALESCE($2,active), name=COALESCE($3,name), password_hash=COALESCE($4,password_hash), perms=COALESCE($5,perms), location_id=COALESCE($6,location_id) WHERE id=$7',
    [target.role === 'owner' ? null : role || null, typeof active === 'boolean' && target.role !== 'owner' ? active : null, name || null, password ? await bcrypt.hash(String(password), 10) : null, pp && target.role !== 'owner' ? JSON.stringify(cleanPerms(pp, req.user)) : null, locationId || null, target.id]);
  if (email !== undefined) await q('UPDATE users SET email=$1 WHERE id=$2', [cleanEmail(email), target.id]);
  if (nowRider && pp) await q("UPDATE users SET perms='{}' WHERE id=$1", [target.id]); // a rider never has more than their deliveries
  const after = (await q('SELECT * FROM users WHERE id=$1', [target.id])).rows[0];
  if (rd || rdOld) { const nx = Object.assign({}, rdOld, rd && rd.data, { name: after.name, locationId: after.location_id || 'main', active: after.active && after.role === 'rider' }); if (JSON.stringify(nx) !== JSON.stringify(rdOld)) { await tx((c) => riders.save(c, req.user, target.id, nx, rdOld)); broadcast(req.user.tenant_id, 'riders', target.id); } }
  res.json({ ok: true, email: password ? await staffEmail(req, after, String(password), sendEmail, true) : null });
}));
/** Email a team member their login and password (new account, or a password reset by the owner / an admin). */
async function staffEmail(req, u, password, wanted, reset) {
  const to = mailer.emailOf(u);
  if (wanted === false) return { status: 'not_requested' };
  if (!to) return { status: 'no_email' };
  const r = await mailer.sendEmail(Object.assign({ to, kind: reset ? 'staff_password' : 'staff_account', tenantId: req.user.tenant_id }, mailer.T.staffAccount({ name: u.name, business: await businessName(req.user.tenant_id, req.user.tenant_name), login: u.login, password, role: u.role, url: mailer.appUrl(req), by: req.user.name, reset })));
  return { status: r.status, to, error: r.error || undefined };
}
/* plain-language activity history: who did what, where, when, why */
app.get('/api/activity', auth, requireFeature('activity'), wrap(async (req, res) => {
  const u = req.user; const from = String(req.query.from || new Date().toISOString().slice(0, 10)), to = String(req.query.to || from);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return err(res, 400, 'from/to must be YYYY-MM-DD');
  const all = canU(u, 'activity');
  const rows = (await q(`SELECT a.at, a.user_id, COALESCE(a.user_name, us.name) AS user_name, us.role, a.location_id, a.action, a.collection, a.doc_id, a.before, a.after FROM audit_log a LEFT JOIN users us ON us.id=a.user_id
    WHERE a.tenant_id=$1 AND coalesce(a.collection, '') <> 'billing' AND (a.at AT TIME ZONE 'Africa/Douala')::date BETWEEN $2::date AND $3::date ${all ? '' : 'AND a.user_id=$4'} ORDER BY a.at DESC LIMIT 5000`, all ? [u.tenant_id, from, to] : [u.tenant_id, from, to, u.id])).rows;
  const docs = (await q("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection IN ('products','customers','locations','shipments','suppliers','settings','assets','funders')", [u.tenant_id])).rows;
  const by = {}; docs.forEach((d) => ((by[d.collection] = by[d.collection] || {})[d.id] = d.data));
  const S = Object.assign({}, KC.DEFAULT_SETTINGS, (by.settings || {}).main || {});
  const sym = KC.currencySymbolOf(S); const F = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' ' + sym;
  const L = { product: (id) => ((by.products || {})[id] || {}).name || 'item', funder: (id) => ((by.funders || {})[id] || {}).name || 'owner', customer: (id) => ((by.customers || {})[id] || {}).name || 'customer', loc: (id) => (!id || id === 'main' ? S.mainLocationName || 'Main warehouse' : ((by.locations || {})[id] || {}).name || id), ship: (id) => ((by.shipments || {})[id] || {}).name || 'container', supplier: (id) => ((by.suppliers || {})[id] || {}).name || 'supplier', asset: (id) => ((by.assets || {})[id] || {}).name || 'asset', F, money: (v, c) => (c && c !== S.currency ? Number(v).toFixed(2) + ' ' + c : F(v)) };
  const roles = KC.rolesWith(u.customRoles); const entries = [];
  rows.forEach((r) => {
    const base = { at: new Date(r.at).toISOString(), uid: r.user_id, user: r.user_name || '—', role: (roles[r.role] || { label: r.role || '' }).label, loc: r.location_id || 'main', col: r.collection, id: r.doc_id };
    if (r.action === 'login') return entries.push(Object.assign(base, { type: 'Settings & team', text: 'Signed in' }));
    if (r.action === 'register') return entries.push(Object.assign(base, { type: 'Settings & team', text: 'Created the business account' }));
    if (r.action === 'support_view') return entries.push(Object.assign(base, { type: 'Settings & team', text: 'Aahsso support viewed your account (read-only)', reason: (r.after || {}).reason || '' }));
    if (r.action === 'support_password') return entries.push(Object.assign(base, { type: 'Settings & team', text: 'Aahsso support reset the owner password', reason: (r.after || {}).reason || '' }));
    if (r.action === 'import') return entries.push(Object.assign(base, { type: 'Settings & team', text: 'Restored a backup (' + r.doc_id + ' records)' }));
    if (!r.collection) return;
    let lines = []; try { lines = KC.describeChange(r.collection, r.before, r.action === 'delete' ? null : r.after || r.before, L); } catch (e) { lines = [{ type: KC.ACT_TYPES[r.collection] || r.collection, text: r.action + ' ' + r.collection }]; }
    if (!r.after && r.action !== 'delete' && !lines.length) lines = [{ type: KC.ACT_TYPES[r.collection] || r.collection, text: (r.action === 'create' ? 'Created ' : 'Changed ') + r.collection }];
    lines.forEach((l) => entries.push(Object.assign({}, base, l)));
  });
  res.json({ entries });
}));
app.get('/api/audit', auth, requirePerm('team'), wrap(async (req, res) => {
  res.json({ events: (await q('SELECT a.at,a.action,a.collection,a.doc_id,u.name AS user FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.tenant_id=$1 AND (a.collection IS NULL OR a.collection <> $2) ORDER BY a.at DESC LIMIT 500', [req.user.tenant_id, 'billing'])).rows });
}));

/* ---------- a sale's receipt by email ---------- */
app.post('/api/sales/:id/email', auth, requireFeature('emailReceipts'), wrap(async (req, res) => {
  if (!anyU(req.user, ['sell', 'payments', 'salesAll'])) return err(res, 403, 'You do not have permission for this');
  const to = cleanEmail((req.body || {}).to); if (!to) return err(res, 400, 'Type a valid email address');
  const row = (await q("SELECT data FROM documents WHERE tenant_id=$1 AND collection='sales' AND id=$2", [req.user.tenant_id, req.params.id])).rows[0];
  if (!row) return err(res, 404, 'Sale not found');
  const sale = Object.assign({}, row.data, { id: req.params.id }); const st = await tenantSettings(pool, req.user.tenant_id);
  const r = await mailer.sendEmail(Object.assign({ to, kind: 'receipt', tenantId: req.user.tenant_id, replyTo: cleanEmail(st.email) || undefined }, mailer.T.receipt({ business: st.businessName, sale, totals: KC.saleTotals(sale), sym: KC.currencySymbolOf(st), phone: st.phone, address: st.address, footer: st.receiptFooter, socials: KC.socialLinks(st) })));
  if (r.status === 'failed') return err(res, 502, 'The email could not be sent: ' + r.error);
  res.json({ ok: true, status: r.status, to });
}));

/* ---------- automatic debt reminders ---------- */
const reminders = require('./reminders');
app.post('/api/reminders/run', auth, requireActive, requireFeature('reminders'), requirePerm('reminders'), wrap(async (req, res) => {
  const out = await reminders.runForTenant(req.user.tenant_id, { dryRun: !!(req.body && req.body.dryRun), force: true, by: req.user.name });
  COLLECTIONS.forEach((c) => c === 'reminders' && broadcast(req.user.tenant_id, c));
  res.json(out);
}));
// Vercel Cron (vercel.json) calls this once a day; Vercel sends "Authorization: Bearer $CRON_SECRET".
app.get('/api/cron/reminders', wrap(async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== 'Bearer ' + secret) return err(res, 401, 'Unauthorized');
  const done = await reminders.runDue({ anyHour: true });
  done.forEach((d) => broadcast(d.tenant, 'reminders'));
  const emails = await dailyEmails(mailer.appUrl(req));
  res.json({ ok: true, businesses: done.length, done, emails });
}));
app.get('/api/reminders/provider', auth, (req, res) => res.json({ provider: reminders.providerName(), email: mailer.enabled() }));
/** Daily emails: the owner hears 3 days before the free trial ends, and on the last day (each once). */
async function dailyEmails(url) {
  const rows = (await q("SELECT t.id, t.name, (t.trial_ends_at::date - now()::date) AS days FROM tenants t WHERE t.plan='trial' AND t.status <> 'suspended' AND t.trial_ends_at IS NOT NULL AND (t.trial_ends_at::date - now()::date) IN (3, 0)")).rows;
  let sent = 0;
  for (const t of rows) {
    const owners = (await q("SELECT * FROM users WHERE tenant_id=$1 AND role='owner' AND active", [t.id])).rows;
    for (const u of owners) {
      const to = mailer.emailOf(u); if (!to) continue;
      const r = await mailer.sendEmail(Object.assign({ to, kind: 'trial_ending', tenantId: t.id, dedupe: 'trial:' + t.id + ':' + t.days }, mailer.T.trialEnding({ name: u.name, business: await businessName(t.id, t.name), daysLeft: Number(t.days), url: (url || mailer.appUrl()) + '/#plans' })));
      if (r.status === 'sent' || r.status === 'skipped') sent++;
    }
  }
  let bill = {}; try { bill = await billing.daily(url || mailer.appUrl()); } catch (e) { console.error('[billing] daily', e.message); }
  let mm = {}; try { mm = await momo.sweep(); } catch (e) { console.error('[fapshi] daily sweep', e.message); }
  return { trialEnding: sent, billing: bill, momo: mm };
}

/* ---------- product photos ---------- */
// product photos need the Photos feature; a photo proving a loss (?for=evidence) is always allowed to whoever reports losses
const photosOrEvidence = (req, res, next) => (req.query.for === 'evidence' ? next() : requireFeature('photos')(req, res, next));
app.post('/api/images', auth, requireActive, photosOrEvidence, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '4mb' }), wrap(async (req, res) => {
  if (!anyU(req.user, req.query.for === 'evidence' ? ['lossReport', 'stockEdit'] : ['stockEdit', 'purchases'])) return err(res, 403, 'You do not have permission to add photos');
  if (!Buffer.isBuffer(req.body) || !req.body.length) return err(res, 400, 'Send a JPEG, PNG or WebP image');
  const r = await q('INSERT INTO images(tenant_id,content_type,data) VALUES ($1,$2,$3) RETURNING id', [req.user.tenant_id, req.headers['content-type'], req.body]);
  res.json({ id: r.rows[0].id });
}));
app.get('/api/images/:id', wrap(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/.test(req.params.id)) return res.status(404).end();
  const r = (await q('SELECT content_type, data FROM images WHERE id=$1', [req.params.id])).rows[0];
  if (!r) return res.status(404).end();
  res.set('Content-Type', r.content_type).set('Cache-Control', 'public, max-age=31536000, immutable').send(r.data);
}));


/* ---------- public online shop (no login): clients browse items in stock and send an order with their delivery details ---------- */
const SHOP_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,59}$/;
/** Is this shop address used by another business (as an address, or as an old shop key)? */
async function slugTaken(c, slug, tid) {
  return (await c.query("SELECT 1 FROM documents WHERE collection='settings' AND id='main' AND tenant_id <> $2 AND (lower(data->>'shopSlug')=$1 OR lower(data->>'shopId')=$1) LIMIT 1", [slug, tid])).rowCount > 0;
}
/** The first free address like the one asked for: name, name-2, name-3… */
async function freeSlug(c, slug, tid) {
  const base = slug.slice(0, 36).replace(/-+$/, '');
  for (let n = 2; n < 500; n++) { const cand = base + '-' + n; if (!(await slugTaken(c, cand, tid))) return cand; }
  return base + '-' + crypto.randomBytes(2).toString('hex');
}
app.get('/api/menu-address', auth, wrap(async (req, res) => {
  const slug = KC.shopSlugify(req.query.slug || '');
  const bad = KC.shopSlugError(slug);
  if (bad) return res.json({ slug, available: false, reason: bad.replace('your shop', 'your menu') });
  const taken = await menuSlugTaken(pool, slug, req.user.tenant_id);
  res.json({ slug, available: !taken, reason: taken ? 'Already used by another venue' : '', suggestion: taken ? await freeMenuSlug(pool, slug, req.user.tenant_id) : '' });
}));
app.get('/api/shop-address', auth, wrap(async (req, res) => {
  const slug = KC.shopSlugify(req.query.slug || '');
  const bad = KC.shopSlugError(slug);
  if (bad) return res.json({ slug, available: false, reason: bad });
  const taken = await slugTaken(pool, slug, req.user.tenant_id);
  res.json({ slug, available: !taken, reason: taken ? 'Already used by another shop' : '', suggestion: taken ? await freeSlug(pool, slug, req.user.tenant_id) : '' });
}));
const shopReadLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const shopOrderLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.SHOP_ORDERS_PER_10MIN || 15), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many orders from this connection — please wait a few minutes' } });
async function shopTenant(key) {
  if (!SHOP_KEY_RE.test(String(key || ''))) return null;
  const r = await q("SELECT d.tenant_id, d.data FROM documents d JOIN tenants t ON t.id=d.tenant_id WHERE d.collection='settings' AND d.id='main' AND (lower(d.data->>'shopSlug')=lower($1) OR d.data->>'shopId'=$1) AND (d.data->>'shopEnabled')::boolean IS TRUE AND t.status <> 'suspended' LIMIT 1", [key]);
  if (!r.rows[0] || !KC.featureOn((await billing.limitsFor(pool, r.rows[0].tenant_id)).features, 'onlineShop')) return null; // not in the plan → the shop is closed
  return { tid: r.rows[0].tenant_id, settings: Object.assign({}, KC.DEFAULT_SETTINGS, r.rows[0].data) };
}
app.get('/api/shop/:key', shopReadLimiter, wrap(async (req, res) => {
  const t = await shopTenant(req.params.key); if (!t) return err(res, 404, 'This shop is not available');
  const items = await cached('shop:' + t.tid, async () => { const raw = await loadAll(pool, t.tid); return KC.shopCatalog(raw, KC.computeAll(raw)).map(KC.publicItem); }); const st = t.settings;
  res.set('Cache-Control', 'no-store').json({
    business: { name: st.businessName, tagline: st.tagline || '', phone: st.phone || '', whatsapp: st.whatsapp || st.phone || '', address: st.address || '', logo: st.logo || '', currency: st.currency || 'XAF', symbol: KC.currencySymbolOf(st), message: st.shopMessage || '', socials: KC.socialLinks(st).map((x) => ({ k: x.k, label: x.label, url: x.url })) },
    delivery: { modes: KC.DELIVERY_MODES, agencies: Array.isArray(st.shopAgencies) ? st.shopAgencies.slice(0, 30) : [] },
    items,
  });
}));
app.post('/api/shop/:key/orders', shopOrderLimiter, wrap(async (req, res) => {
  const t = await shopTenant(req.params.key); if (!t) return err(res, 404, 'This shop is not available');
  const d = new Date(); const id = 'o_' + crypto.randomBytes(9).toString('hex');
  const no = 'W' + String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  let order = null, bad = '';
  await tx(async (c) => {
    // one order at a time per shop: two customers can't both get the last units (each order holds its items until paid)
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['shop-order:' + t.tid]);
    const raw = await loadAll(c, t.tid); const r = KC.validateShopOrder(req.body, KC.shopCatalog(raw, KC.computeAll(raw)));
    if (r.error) { bad = r.error; return; }
    order = Object.assign({ no, status: 'new', source: 'shop', createdAt: d.toISOString(), updatedAt: d.toISOString() }, r.order);
    await c.query('INSERT INTO documents(tenant_id,collection,id,data) VALUES ($1,$2,$3,$4)', [t.tid, 'orders', id, JSON.stringify(order)]);
    // the audit row is what makes staff screens refresh (live stream) and shows in the activity log
    await c.query("INSERT INTO audit_log(tenant_id,user_name,location_id,action,collection,doc_id,after) VALUES ($1,'Online shop','main','create','orders',$2,$3)", [t.tid, id, JSON.stringify(order)]);
  });
  if (bad) return err(res, 400, bad);
  pageCache.delete('shop:' + t.tid); // the shop shows the held units as gone at once
  broadcast(t.tid, 'orders', id);
  const st = t.settings;
  if (st.emailOrders !== false) { // tell the owner and admins (each once per order)
    const staff = (await q("SELECT * FROM users WHERE tenant_id=$1 AND active AND role IN ('owner','admin')", [t.tid])).rows;
    const mail = mailer.T.newOrder({ business: st.businessName, order, url: mailer.appUrl(req), sym: KC.currencySymbolOf(st) });
    await Promise.all(staff.map((u) => mailer.emailOf(u) && mailer.sendEmail(Object.assign({ to: mailer.emailOf(u), kind: 'new_order', tenantId: t.tid, dedupe: 'order:' + id + ':' + u.id }, mail))));
  }
  res.json({ ok: true, no, total: order.subtotal, whatsapp: st.whatsapp || st.phone || '', business: st.businessName });
}));
/* ---------- Aahsso Bar & Resto: the QR menu at each table ----------
 * /t/<menuKey>/<tableToken> opens the menu with the table known; /m/<menuKey> is the venue's public menu, where the customer
 * picks their table (settings.pickTable, on by default) — or only browses when that is off.
 * Orders need the plan's QR ordering, the owner's switch (settings.qrOn) and a real table token. Prices come from the server. */
/* MENU_KEY_RE: the menu address (sky-lounge) or the venue key (hex) */
const MENU_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,59}$/; const TABLE_TOKEN_RE = /^[A-Za-z0-9]{6,32}$/;
const menuReadLimiter = rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false });
const menuOrderLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.MENU_ORDERS_PER_10MIN || 30), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many orders from this phone — please ask your waiter' } });
const menuCallLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Please wait a moment — your waiter is on the way' } });
async function menuTenant(key) {
  if (!MENU_KEY_RE.test(String(key || ''))) return null;
  const r = (await q("SELECT d.tenant_id, d.data FROM documents d JOIN tenants t ON t.id=d.tenant_id WHERE d.collection='settings' AND d.id='main' AND (d.data->>'menuKey'=$1 OR lower(d.data->>'menuSlug')=lower($1) OR (d.data->'menuSlugsOld') ? lower($1)) AND t.edition='resto' ORDER BY (lower(d.data->>'menuSlug')=lower($1)) DESC LIMIT 1", [key])).rows[0];
  if (!r) return null; const ent = await billing.limitsFor(pool, r.tenant_id);
  if (!KC.anyOn(ent.features, ['tables', 'qrOrders', 'payFirst'])) return null; // no menu in the plan
  return { tid: r.tenant_id, settings: Object.assign({}, KC.DEFAULT_SETTINGS, r.data), features: ent.features };
}
async function loadCols(c, tid, cols) {
  const out = {}; cols.forEach((k) => (out[k] = []));
  (await c.query('SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND collection = ANY($2)', [tid, cols])).rows.forEach((x) => out[x.collection].push(Object.assign({}, x.data, { id: x.id })));
  return out;
}
/** the live menu: prices now (happy hour), sold out by hand or by stock */
async function liveMenu(t) {
  const raw = await loadAll(pool, t.tid); const C = KC.computeAll(raw); const st = t.settings; const R = await loadCols(pool, t.tid, ['menu', 'tables', 'areas']);
  const hh = KC.featureOn(t.features, 'happyHour'); const now = new Date(); const vt = st.venueType || 'both';
  const items = R.menu.filter((m) => m.active !== false && m.name).map((m) => ({ id: m.id, name: m.name, category: m.category || 'Other', desc: m.desc || '', photo: m.photo || '', price: Number(m.price) || 0,
    priceNow: KC.menuPrice(m, st, now, hh), station: KC.stationOf(m, vt), soldOut: !!m.soldOut || KC.menuUnits(C, m, 'main') < 1, sort: Number(m.sort) || 0 }))
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  return { st, items, tables: R.tables.filter((x) => !x.archived), areas: R.areas, hhOn: hh && KC.hhActive(st, now) };
}
const TABLE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const menuOrdersOn = (t) => t.settings.qrOn !== false && KC.featureOn(t.features, 'qrOrders');
/** customers may pick their table on the public menu link (/m/<key>) — the waiter still accepts each order */
const menuPickOn = (t) => menuOrdersOn(t) && t.settings.pickTable !== false;
/** the table: from its QR code (token), or picked from the list on the menu link (id) */
const menuTable = (tables, t, q) => {
  const live = tables.filter((x) => !x.archived); const token = String((q || {}).t || ''); const id = String((q || {}).table || '');
  if (TABLE_TOKEN_RE.test(token)) { const hit = live.find((x) => x.token === token); if (hit) return hit; }
  if (id && TABLE_ID_RE.test(id) && menuPickOn(t)) return live.find((x) => x.id === id) || null;
  return null;
};
async function putDoc(c, tid, col, id, data, who) {
  await c.query('INSERT INTO documents(tenant_id,collection,id,data) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,collection,id) DO UPDATE SET data=EXCLUDED.data, updated_at=now()', [tid, col, id, JSON.stringify(data)]);
  await c.query("INSERT INTO audit_log(tenant_id,user_name,location_id,action,collection,doc_id,after) VALUES ($1,$2,'main','update',$3,$4,$5)", [tid, who, col, id, JSON.stringify(data)]);
}
app.get('/api/menu/:key', menuReadLimiter, wrap(async (req, res) => {
  const t = await menuTenant(req.params.key); if (!t) return err(res, 404, 'This menu is not available');
  const L = await cached('menu:' + t.tid, () => liveMenu(t)); const st = L.st; const table = menuTable(L.tables, t, req.query); const area = table && L.areas.find((a) => a.id === table.areaId);
  const cats = (st.menuCats || []).filter((c) => L.items.some((i) => i.category === c)).concat([...new Set(L.items.map((i) => i.category))].filter((c) => !(st.menuCats || []).includes(c)));
  res.set('Cache-Control', 'no-store').json({
    business: { name: st.businessName, tagline: st.tagline || '', logo: st.logo || '', symbol: KC.currencySymbolOf(st), venueType: st.venueType || 'both', phone: st.whatsapp || st.phone || '' },
    table: table ? { label: table.label, area: area ? area.name : '' } : null,
    canOrder: menuOrdersOn(t) && (!!table || menuPickOn(t)),
    tables: !req.query.t && menuPickOn(t) ? L.tables.slice().sort((a, b) => String(a.label).localeCompare(String(b.label), undefined, { numeric: true })).map((x) => { const a = L.areas.find((y) => y.id === x.areaId); return { id: x.id, label: x.label, area: a ? a.name : '' }; }) : [],
    happyHour: L.hhOn ? { pct: Number(st.happyHour.pct) || 0, to: st.happyHour.to || '' } : null,
    takeaway: (() => { const tw = KC.takeawayOf(st); return tw.on && KC.featureOn(t.features, 'qrOrders') ? { delivery: tw.delivery, pickup: tw.pickup, fee: tw.fee, zones: tw.zones, minOrder: tw.minOrder, prepMins: tw.prepMins, pay: tw.pay, address: st.address || '' } : null; })(),
    cats, items: L.items.map((i) => ({ id: i.id, name: i.name, category: i.category, desc: i.desc, photo: i.photo, price: i.price, priceNow: i.priceNow, soldOut: i.soldOut })) });
}));
app.post('/api/menu/:key/orders', menuOrderLimiter, wrap(async (req, res) => {
  const t = await menuTenant(req.params.key); if (!t) return err(res, 404, 'This menu is not available');
  if (!menuOrdersOn(t)) return err(res, 403, 'Ordering from the menu is off — please call your waiter');
  const L = await liveMenu(t); const table = menuTable(L.tables, t, req.body); if (!table) return err(res, 400, menuPickOn(t) ? 'Choose your table to order' : 'Scan the QR code on your table to order');
  const r = KC.validateMenuOrder(req.body, L.items, L.st); if (r.error) return err(res, 400, r.error);
  const device = String((req.body || {}).device || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  let phone = String((req.body || {}).phone || '').replace(/[^\d+ ]/g, '').trim().slice(0, 20); // optional: Take payment fills it in
  if (phone.replace(/\D/g, '').length < 8) phone = '';
  const area = L.areas.find((a) => a.id === table.areaId) || {};
  const waiters = table.waiterId ? [table.waiterId] : (area.waiterIds || []);
  const now = new Date().toISOString(); let tabId, orderId = 'ro_' + crypto.randomBytes(8).toString('hex'); let num = { no: '', nos: {} };
  r.lines.forEach((l) => { const m = L.items.find((i) => i.id === l.menuId); l.station = KC.stationOf(m || { station: l.station, category: l.category }, (L.st || {}).venueType || 'both'); }); // drinks to the bar, food to the kitchen
  await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [t.tid + ':' + table.id]); // two phones at one table: one tab
    const open = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='tabs' AND data->>'tableId'=$2 AND data->>'status'='open' LIMIT 1", [t.tid, table.id])).rows[0];
    if (open) { tabId = open.id; if (!open.data.customerPhone || !open.data.customerName) await putDoc(c, t.tid, 'tabs', tabId, Object.assign({}, open.data, { customerName: open.data.customerName || r.name, customerPhone: open.data.customerPhone || phone }), 'QR menu'); } // the first name and phone on the table's bill stay
    else { tabId = 'tb_' + crypto.randomBytes(8).toString('hex'); await putDoc(c, t.tid, 'tabs', tabId, { tableId: table.id, tableLabel: table.label, status: 'open', openedAt: now, customerName: r.name, customerPhone: phone, waiterId: waiters.length === 1 ? waiters[0] : '', source: 'qr' }, 'QR menu'); }
    num = await orderNos(c, t.tid, r.lines);
    await putDoc(c, t.tid, 'rorders', orderId, { no: num.no, nos: num.nos, tabId, tableId: table.id, tableLabel: table.label, areaId: table.areaId || '', source: 'qr', customerName: r.name, customerPhone: phone, note: r.note, device, waiterIds: waiters, waiterId: waiters.length === 1 ? waiters[0] : '', status: 'new', lines: r.lines, createdAt: now }, 'QR menu · ' + (r.name || 'Guest'));
  });
  broadcast(t.tid, 'tabs', tabId); broadcast(t.tid, 'rorders', orderId);
  res.json({ ok: true, no: KC.orderNoText(num), orderId, total: r.lines.reduce((a, l) => a + l.qty * l.price, 0) });
}));
/* delivery & pickup: the customer orders from the public menu link; the order is a ticket on its own bill (no table) */
app.post('/api/menu/:key/takeaway', menuOrderLimiter, wrap(async (req, res) => {
  const t = await menuTenant(req.params.key); if (!t) return err(res, 404, 'This menu is not available');
  if (!KC.featureOn(t.features, 'qrOrders')) return err(res, 403, 'Online orders are not available — please call the restaurant');
  const L = await liveMenu(t); const cfg = KC.takeawayOf(L.st);
  const tw = KC.validateTakeaway(req.body, cfg); if (tw.error) return err(res, 400, tw.error);
  const r = KC.validateMenuOrder(req.body, L.items, L.st); if (r.error) return err(res, 400, r.error);
  const sub = r.lines.reduce((a, l) => a + l.qty * l.price, 0); if (cfg.minOrder && sub < cfg.minOrder) return err(res, 400, 'The minimum order is ' + cfg.minOrder + ' ' + KC.currencySymbolOf(L.st));
  r.lines.forEach((l) => { const m = L.items.find((i) => i.id === l.menuId); l.station = KC.stationOf(m || { station: l.station, category: l.category }, L.st.venueType || 'both'); });
  const lines = r.lines.concat(tw.fee > 0 ? [{ menuId: '_delivery', name: 'Delivery fee', qty: 1, price: tw.fee, category: 'Delivery', station: 'none' }] : []);
  const device = String((req.body || {}).device || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  const now = new Date().toISOString(); const tabId = 'tb_' + crypto.randomBytes(8).toString('hex'); const orderId = 'ro_' + crypto.randomBytes(8).toString('hex'); let num = { no: '', nos: {} };
  const label = (tw.info.mode === 'delivery' ? 'Delivery' : 'Pickup') + ' · ' + r.name;
  await tx(async (c) => {
    await putDoc(c, t.tid, 'tabs', tabId, { tableId: '', tableLabel: label, status: 'open', openedAt: now, customerName: r.name, customerPhone: tw.info.phone, source: tw.info.mode, away: tw.info }, 'Online order');
    num = await orderNos(c, t.tid, lines);
    await putDoc(c, t.tid, 'rorders', orderId, { no: num.no, nos: num.nos, tabId, tableId: '', tableLabel: label, source: tw.info.mode, customerName: r.name, note: r.note, device, waiterIds: [], waiterId: '', status: 'new', lines, away: tw.info, createdAt: now }, 'Online order');
  });
  broadcast(t.tid, 'tabs', tabId); broadcast(t.tid, 'rorders', orderId);
  res.json({ ok: true, no: KC.orderNoText(num), orderId, total: sub + tw.fee, fee: tw.fee, mode: tw.info.mode, prepMins: cfg.prepMins });
}));
/** a delivery / pickup order's progress, for the phone that sent it */
app.get('/api/menu/:key/track', menuReadLimiter, wrap(async (req, res) => {
  const t = await menuTenant(req.params.key); if (!t) return err(res, 404, 'This menu is not available');
  const ids = String(req.query.o || '').split(',').filter((x) => /^ro_[a-f0-9]{16}$/.test(x)).slice(0, 10); const device = String(req.query.d || '');
  if (!ids.length || !device) return res.json({ orders: [] });
  const rows = (await q("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='rorders' AND id = ANY($2)", [t.tid, ids])).rows.map((x) => Object.assign({}, x.data, { id: x.id })).filter((o) => o.device === device && o.away);
  res.set('Cache-Control', 'no-store').json({ orders: rows.map((o) => { const s = KC.takeawayStage(o); return { id: o.id, no: KC.orderNoText(o), mode: o.away.mode, stage: s.k, label: s.label, reason: o.rejectReason || '', at: o.createdAt, total: (o.lines || []).reduce((a, l) => a + Number(l.qty) * Number(l.price), 0), lines: (o.lines || []).filter((l) => l.menuId !== '_delivery').map((l) => ({ name: l.name, qty: l.qty })) }; }) });
}));
/** what this phone ordered at this table, and the bill so far */
app.get('/api/menu/:key/status', menuReadLimiter, wrap(async (req, res) => {
  const t = await menuTenant(req.params.key); if (!t) return err(res, 404, 'This menu is not available');
  const R = await loadCols(pool, t.tid, ['tables', 'tabs', 'rorders']); const table = menuTable(R.tables, t, req.query);
  if (!table) return res.json({ orders: [], total: 0 });
  const tab = R.tabs.find((x) => x.tableId === table.id && x.status === 'open'); const device = String(req.query.d || '');
  const mine = tab ? R.rorders.filter((o) => o.tabId === tab.id && device && o.device === device).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')) : [];
  const total = tab ? KC.tabLines(tab, R.rorders).reduce((a, l) => a + l.qty * l.price, 0) : 0;
  res.set('Cache-Control', 'no-store').json({ orders: mine.map((o) => ({ no: KC.orderNoText(o), status: o.status, reason: o.rejectReason || '', at: o.createdAt, lines: (o.lines || []).map((l) => ({ name: l.name, qty: l.qty })) })), total, billAsked: !!(tab && tab.billAskedAt), open: !!tab });
}));
app.post('/api/menu/:key/call', menuCallLimiter, wrap(async (req, res) => {
  const t = await menuTenant(req.params.key); if (!t) return err(res, 404, 'This menu is not available');
  const R = await loadCols(pool, t.tid, ['tables', 'tabs']); const b = req.body || {}; const table = menuTable(R.tables, t, b);
  if (!table) return err(res, 400, menuPickOn(t) ? 'Choose your table first' : 'Scan the QR code on your table');
  const kind = b.kind === 'bill' ? 'bill' : 'waiter'; const now = new Date().toISOString();
  const ring = Math.max(0, Math.min(8000, Math.round(Number(b.ring) || 0))); // how long the customer held the bell (ms): staff hear it as long
  await tx(async (c) => {
    await putDoc(c, t.tid, 'tables', table.id, Object.assign({}, table, { id: undefined, call: { kind, at: now, name: String(b.name || '').slice(0, 60), ring } }), 'QR menu');
    const tab = R.tabs.find((x) => x.tableId === table.id && x.status === 'open'); if (tab && kind === 'bill') await putDoc(c, t.tid, 'tabs', tab.id, Object.assign({}, tab, { id: undefined, billAskedAt: now }), 'QR menu');
  });
  broadcast(t.tid, 'tables', table.id); broadcast(t.tid, 'tabs', '');
  res.json({ ok: true });
}));
// public legal pages (linked from the website footer, sign-up, and app stores / developer portals such as TikTok)
app.get(['/privacy', '/privacy-policy'], (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'privacy.html')));
// the purchase template to send to whoever does the buying (no account needed)
app.get(['/purchase-template', '/modele-achats'], (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'purchase-template.html')));
app.get(['/terms', '/terms-of-service'], (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'terms.html')));
app.get('/t/:key/:token', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'menu.html')));
app.get('/m/:key', wrap(async (req, res) => {
  // the old /m/<key> link and differently-cased addresses go to the menu's current address
  const t = MENU_KEY_RE.test(req.params.key) ? await menuTenant(req.params.key) : null; const slug = t && t.settings.menuSlug;
  if (slug && slug !== req.params.key) return res.redirect(301, '/m/' + encodeURIComponent(slug) + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''));
  res.sendFile(path.join(__dirname, '..', 'public', 'menu.html'));
}));

// pretty shop link: /s/<key>
app.get('/s/:key', wrap(async (req, res) => {
  // old links (random key) and differently-cased addresses go to the shop's current address
  const t = SHOP_KEY_RE.test(req.params.key) ? await shopTenant(req.params.key) : null;
  const slug = t && t.settings.shopSlug;
  if (slug && slug !== req.params.key) return res.redirect(301, '/s/' + encodeURIComponent(slug) + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''));
  if (!t) return res.sendFile(path.join(__dirname, '..', 'public', 'shop.html'));
  // the shop's name, words and logo in the page itself: a link shared on WhatsApp or Facebook shows a proper preview
  const st = t.settings; const h = (v) => String(v || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const origin = req.protocol + '://' + req.get('host'); const logo = st.logo ? (/^https?:/.test(st.logo) ? st.logo : /^[0-9a-f-]{36}$/.test(st.logo) ? origin + '/api/images/' + st.logo : '') : '';
  const title = (st.businessName || 'Shop') + ' — online shop'; const desc = String(st.tagline || st.shopMessage || 'Browse what is in stock and order online.').slice(0, 200);
  const meta = '<title>' + h(title) + '</title>\n<meta name="description" content="' + h(desc) + '">\n<meta property="og:type" content="website"><meta property="og:title" content="' + h(title) + '"><meta property="og:description" content="' + h(desc) + '"><meta property="og:url" content="' + h(origin + '/s/' + (slug || req.params.key)) + '">' + (logo ? '<meta property="og:image" content="' + h(logo) + '">' : '') + '<meta name="twitter:card" content="summary">';
  const page = shopPage || (shopPage = require('fs').readFileSync(path.join(__dirname, '..', 'public', 'shop.html'), 'utf8'));
  res.set('Cache-Control', 'no-cache').type('html').send(page.replace(/<title>[^<]*<\/title>\s*<meta name="description"[^>]*>/, () => meta));
}));
let shopPage = null; // the shop page, read once

/* ---------- frontend ---------- */
const riders = require('./riders')(app, { KC, auth, requireActive, wrap, err, tx, q, perms, anyU, lockGate, clockGate, loadMoney, tenantSettings, broadcast }); // Brocan: riders and their cash
app.get('/healthz', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ ok: true }); });
// the drinks list ships with the app (the service worker keeps it), so picking drinks works offline even before /api/drinks was ever reached
app.get('/drinks-catalog.json', (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(require('./drinks-seed').DEFAULT_FILE); });
// App code (html/js/css) must never be served stale after an update: browsers revalidate every time
// (a cheap 304 when unchanged). Icons/images can still be cached for an hour.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: '1h',
  setHeaders: (res, file) => { if (/\.(html|js|css|json)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); },
}));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.use((e, req, res, next) => {
  // body-parser errors are the client's fault: say so instead of a 500
  if (e && e.type === 'entity.too.large') return err(res, 413, 'Request too large');
  if (e && e.type === 'entity.parse.failed') return err(res, 400, 'Invalid JSON');
  console.error(e); err(res, 500, 'Server error');
});
if (require.main === module) ensureSchema().catch((e) => console.error('[migrate] at startup:', e.message));
if (require.main === module) { app.listen(PORT, () => console.log('Aahsso running on http://localhost:' + PORT)); reminders.startScheduler(); startEmailScheduler(); momo.startSweeper(); }
/** Daily emails (trial ending) without an external cron: checked every hour, each email goes out once (dedupe). */
function startEmailScheduler() {
  if (process.env.EMAILS_SCHEDULER_DISABLED === 'true') return;
  const tick = () => dailyEmails().catch((e) => console.error('[email] daily job error', e.message));
  setInterval(tick, 60 * 60 * 1000); setTimeout(tick, 30000);
}
module.exports = { app, importBackup };
