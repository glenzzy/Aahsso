/* Aahsso Brocan — riders: they deliver, collect cash and earn a share of the delivery fee.
 *
 * A rider's login reads and writes nothing through /api/data except their own attendance and leave. They work through the
 * routes below, which show only their own deliveries: who receives, the phone, the address and the amount to collect.
 * Everything about a trip and a rider's cash is written here, never by the browser (index.js puts it back on every sale saved). */
const crypto = require('crypto');

module.exports = function mountRiders(app, D) {
  const { KC, auth, requireActive, wrap, err, tx, q, perms, anyU, lockGate, clockGate, loadMoney, tenantSettings, broadcast } = D;
  const today = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // Cameroon time
  const cut = (v, n) => String(v === undefined || v === null ? '' : v).trim().slice(0, n);
  const id_ = (p) => p + crypto.randomBytes(8).toString('hex');
  const amt = (v) => (v === '' || v === null || v === undefined ? 0 : Number(v));
  const no = (status, error, code) => ({ status, error, code });
  const on = (req, res, next) => (req.user.edition !== 'import' ? err(res, 404, 'Riders are not available here') : !KC.anyOn(req.user.features, ['delivery']) ? err(res, 402, 'Deliveries are not included in your plan. Upgrade in Billing & subscription to use them.', { code: 'plan_feature', feature: 'delivery' }) : next());
  const place = (u) => u.location_id || 'main';
  const isRider = (u) => KC.isRider(u);

  async function put(c, u, col, id, next, prev) {
    const data = Object.assign({}, next); delete data.id;
    await c.query(`INSERT INTO documents(tenant_id,collection,id,data,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,now())
                   ON CONFLICT (tenant_id,collection,id) DO UPDATE SET data=EXCLUDED.data, updated_by=EXCLUDED.updated_by, updated_at=now()`, [u.tenant_id, col, id, JSON.stringify(data), u.id]);
    await c.query('INSERT INTO audit_log(tenant_id,user_id,user_name,location_id,action,collection,doc_id,before,after) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [u.tenant_id, u.id, u.name, data.locationId || place(u), prev ? 'update' : 'create', col, id, prev ? JSON.stringify(prev) : null, JSON.stringify(data)]);
  }
  const lock = (c, tid) => c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [tid]); // the same lock as sales: one change at a time
  const getSale = async (c, tid, id) => { const r = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='sales' AND id=$2 FOR UPDATE", [tid, String(id || '')])).rows[0]; return r ? Object.assign({}, r.data, { id: String(id) }) : null; };
  const getRider = async (c, tid, id) => {
    const r = (await c.query("SELECT u.id, u.name, u.role, u.active, u.location_id, d.data FROM users u LEFT JOIN documents d ON d.tenant_id=u.tenant_id AND d.collection='riders' AND d.id=u.id::text WHERE u.tenant_id=$1 AND u.id::text=$2 AND u.deleted_at IS NULL", [tid, String(id || '')])).rows[0];
    return r && r.data ? Object.assign({}, r.data, { id: String(r.id), name: r.name, locationId: r.location_id || 'main', active: r.active, isRider: r.role === 'rider' }) : null;
  };
  /** only the sales a rider ever touched, and their handovers: what riderBalance needs */
  async function riderRaw(c, tid, riderId) {
    const like = JSON.stringify({ delivery: { trips: [{ riderId }] } }), pays = JSON.stringify({ payments: [{ riderId }] });
    const r = (await c.query("SELECT collection, id, data FROM documents WHERE tenant_id=$1 AND ((collection='sales' AND (data @> $2::jsonb OR data @> $3::jsonb)) OR (collection='ridercash' AND data->>'riderId'=$4))", [tid, like, pays, riderId])).rows;
    const raw = { sales: [], ridercash: [] }; r.forEach((x) => raw[x.collection].push(Object.assign({}, x.data, { id: x.id }))); return raw;
  }
  const balanceOf = async (c, tid, rider) => KC.riderBalance(await riderRaw(c, tid, rider.id), rider.id, rider);
  const seesSale = (u, P, s) => (P.allLocations || (s.locationId || 'main') === place(u)) && (P.salesAll || s.createdById === u.id);
  const run = (res, cols, fn) => tx(fn).then((r) => { if (r.error) return err(res, r.status, r.error, r.code ? { code: r.code } : undefined); return r; });

  /* ---------- the rider's own page ---------- */
  const card = (s, t) => { const d = s.delivery || {}; return { saleId: s.id, tripId: t.id, no: s.no || '', name: d.recipientName || s.customerName || '', phone: d.recipientPhone || s.customerPhone || '', town: d.destination || '', address: d.address || '', agency: d.mode === 'agency' ? d.agency || '' : '', notes: d.notes || '',
    collect: t.result ? 0 : Math.max(0, KC.saleTotals(s).balance), at: t.at, pickedAt: t.pickedAt || '', endedAt: t.endedAt || '', result: t.result || '', reason: t.reason || '', earn: t.result ? t.earn : KC.riderPay(t.base, t.pct), cash: t.cash || 0, momo: t.momo || 0 }; };
  app.get('/api/rider/me', auth, on, wrap(async (req, res) => {
    const u = req.user; if (!isRider(u)) return err(res, 403, 'Only riders have this page');
    const c = { query: q }; const rider = await getRider(c, u.tenant_id, u.id); if (!rider) return err(res, 409, 'Your rider settings are missing. Ask the shop to save your share in Staff → Employees.');
    const raw = await riderRaw(c, u.tenant_id, rider.id); const b = KC.riderBalance(raw, rider.id, rider);
    const open = [], done = []; const from = Date.now() - 14 * 864e5; const st = await tenantSettings({ query: q }, u.tenant_id);
    raw.sales.forEach((s) => KC.tripsOf(s).forEach((t) => { if (t.riderId !== rider.id) return; if (!t.result) { if (s.status !== 'cancelled') open.push(card(s, t)); } else if (Date.parse(t.endedAt) > from) done.push(card(s, t)); }));
    open.sort((x, y) => String(x.at).localeCompare(String(y.at))); done.sort((x, y) => String(y.endedAt).localeCompare(String(x.endedAt)));
    const cash = raw.ridercash.filter((x) => x.status !== 'cancelled').sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 15).map((x) => ({ id: x.id, no: x.no, type: x.type, status: x.status, date: x.date, at: x.at, declared: x.declared, cash: x.cash, kept: x.kept, short: x.short, by: x.confirmedBy || '' }));
    res.json({ rider: { pct: rider.pct, limit: rider.limit === undefined ? null : rider.limit, pay: rider.pay }, shop: { name: st.businessName, phone: st.phone || st.whatsapp || '' }, balance: { held: b.held, due: b.due, keep: b.keep, toShop: b.toShop, toRider: b.toRider }, open, done, cash, pending: cash.find((x) => x.status === 'pending') || null });
  }));

  /* ---------- the shop gives a delivery to a rider, or takes it back before it is picked up ---------- */
  app.post('/api/riders/assign', auth, on, requireActive, wrap(async (req, res) => {
    const u = req.user, b = req.body || {}; const P = perms(u); if (!anyU(u, ['sell', 'payments', 'handover'])) return err(res, 403, 'You do not have permission for this');
    const r = await run(res, ['sales'], async (c) => {
      await lock(c, u.tenant_id); const g = await clockGate(c, u); if (g) return no(403, g);
      const s = await getSale(c, u.tenant_id, b.saleId); if (!s || !seesSale(u, P, s)) return no(404, 'Sale not found');
      const prev = JSON.parse(JSON.stringify(s)); const cur = KC.openTrip(s);
      if (cur && cur.pickedAt) return no(409, cur.riderName + ' already picked up this order');
      const trips = KC.tripsOf(s).filter((t) => t !== cur);
      if (b.riderId) {
        if (!KC.canRide(s)) return no(409, 'This order cannot go with a rider');
        const rider = await getRider(c, u.tenant_id, b.riderId); if (!rider || !rider.isRider || !rider.active) return no(400, 'Choose a rider');
        if (rider.locationId !== (s.locationId || 'main')) return no(400, rider.name + ' works at another branch');
        const bad = KC.riderCheck(rider); if (bad) return no(409, bad);
        const left = KC.saleTotals(s).balance; const blk = KC.handOverBlock(s, left, 'sent'); if (blk) return no(409, blk);
        const base = b.base === undefined || b.base === null || b.base === '' ? KC.deliveryFeeDue(s) : Number(b.base); if (!(base >= 0) || base > 1e9) return no(400, 'Check the delivery fee');
        const raw = await riderRaw(c, u.tenant_id, rider.id); raw.sales = raw.sales.filter((x) => x.id !== s.id || !cur || cur.riderId !== rider.id);
        const lim = KC.riderLimit(rider, KC.riderBalance(raw, rider.id, rider), left); if (lim) return no(409, lim, 'cash_limit');
        trips.push({ id: id_('tp_'), riderId: rider.id, riderName: rider.name, pct: Number(rider.pct), base: Math.round(base), at: new Date().toISOString(), byId: u.id, by: u.name });
      } else if (!cur) return no(409, 'No rider has this order');
      s.delivery = Object.assign({}, s.delivery, { trips, status: 'to_send' }); s.delivered = false; delete s.delivery.sentAt;
      await put(c, u, 'sales', s.id, s, prev); return { ok: true };
    });
    if (r && r.ok) { broadcast(u.tenant_id, 'sales', b.saleId); res.json({ ok: true }); }
  }));

  /* ---------- picked up, delivered, not delivered: by the rider, or by the shop for them ---------- */
  app.post('/api/riders/trip', auth, on, requireActive, wrap(async (req, res) => {
    const u = req.user, b = req.body || {}; const P = perms(u); const self = isRider(u);
    if (!self && !anyU(u, ['payments', 'handover'])) return err(res, 403, 'You do not have permission for this');
    const r = await run(res, ['sales'], async (c) => {
      await lock(c, u.tenant_id); const g = await clockGate(c, u); if (g) return no(403, g);
      const s = await getSale(c, u.tenant_id, b.saleId); if (!s) return no(404, 'Delivery not found');
      const trips = JSON.parse(JSON.stringify(KC.tripsOf(s))); const t = trips.find((x) => x.id === b.tripId);
      if (!t || (self ? t.riderId !== String(u.id) : !seesSale(u, P, s))) return no(404, 'This delivery is no longer yours. Refresh the page.');
      const now = new Date().toISOString(); const prev = JSON.parse(JSON.stringify(s)); const D2 = Object.assign({}, s.delivery, { trips }); const by = self ? {} : { doneBy: u.name, doneById: u.id };
      if (b.action === 'momo_ok') {
        if (self || !anyU(u, ['handover', 'payments'])) return no(403, 'The shop checks the mobile money'); if (!num(t.momo) || t.momoOk) return no(409, 'Nothing to check here');
        t.momoOk = { at: now, by: u.name, byId: u.id };
      } else {
        // the same tap sent twice (weak network): done already, nothing to repeat
        if ((b.action === 'pick' && t.pickedAt) || (b.action === 'deliver' && t.result === 'delivered') || (b.action === 'fail' && t.result === 'failed')) return { ok: true, again: true };
        if (t.result || s.status === 'cancelled') return no(409, 'This delivery is already finished');
        const left = Math.max(0, KC.saleTotals(s).balance);
        if (b.action === 'pick') { const blk = KC.handOverBlock(s, left, 'sent'); if (blk) return no(409, blk); t.pickedAt = now; D2.status = 'sent'; D2.sentAt = now; s.delivered = true; }
        else if (!t.pickedAt) return no(409, 'Tap Picked up first');
        else if (b.action === 'fail') {
          const reason = cut(b.reason, 60); if (!KC.RIDER_FAILS.includes(reason)) return no(400, 'Choose why it was not delivered'); const note = cut(b.note, 200); if (reason === 'Other' && note.length < 3) return no(400, 'Say what happened');
          Object.assign(t, { result: 'failed', endedAt: now, reason, note, earn: KC.riderPay(t.base, t.pct, true), cash: 0, momo: 0 }, by); D2.status = 'to_send'; delete D2.sentAt; s.delivered = false;
        } else if (b.action === 'deliver') {
          const cash = amt(b.cash), momo = amt(b.momo); if (!(cash >= 0) || !(momo >= 0) || !Number.isInteger(cash) || !Number.isInteger(momo)) return no(400, 'Check the amount');
          if (Math.abs(cash + momo - left) > 0.5) return no(400, 'The amounts must add up to what the customer owes: ' + Math.round(left).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','));
          const raw = await loadMoney(c, u.tenant_id); const loc = s.locationId || 'main'; const pays = [];
          const who = { byId: t.riderId, by: t.riderName, riderId: t.riderId, tripId: t.id, at: now };
          if (cash) pays.push(Object.assign({ id: id_('p_'), date: today(), method: 'Cash', amount: cash, fee: 0, ref: '', accountId: KC.riderAcc(loc) }, who));
          if (momo) { const p = Object.assign({ id: id_('p_'), date: KC.openDay(raw, loc, today()), method: b.method, amount: momo, fee: 0, ref: cut(b.ref, 60), phone: cut(b.phone, 30) }, who);
            if (!KC.isMobileMoney(p.method)) return no(400, 'Choose MTN MoMo or Orange Money'); const bad = KC.validatePayment(p, raw.settings); if (bad) return no(400, bad); if (!p.phone) delete p.phone; pays.push(p); }
          s.payments = (s.payments || []).concat(pays);
          Object.assign(t, { result: 'delivered', endedAt: now, earn: KC.riderPay(t.base, t.pct), cash, momo }, by); D2.status = 'delivered'; D2.deliveredAt = now; s.delivered = true;
        } else return no(400, 'Unknown action');
      }
      s.delivery = D2; const lk = await lockGate(c, u.tenant_id, 'sales', s, prev); if (lk) return no(409, lk, 'locked');
      await put(c, u, 'sales', s.id, s, prev); return { ok: true };
    });
    if (r && r.ok) { broadcast(u.tenant_id, 'sales', b.saleId); res.json({ ok: true }); }
  }));
  const num = KC.num;

  /* ---------- cash from the rider to the shop ----------
   * The rider says what they bring (pending); somebody allowed to confirm handovers counts it. The rider's pay is taken off first when
   * they keep it from the cash. Whatever is missing stays on the rider's name. */
  const nextNo = async (c, tid, p) => p + String(Number((await c.query("SELECT count(*) AS n FROM documents WHERE tenant_id=$1 AND collection='ridercash'", [tid])).rows[0].n) + 1).padStart(4, '0');
  app.post('/api/riders/handover', auth, on, requireActive, wrap(async (req, res) => {
    const u = req.user, b = req.body || {}; const P = perms(u); const self = isRider(u); if (!self && !P.handover) return err(res, 403, 'Only someone who confirms cash handovers can do this');
    const act = self ? (b.action === 'cancel' ? 'cancel' : 'declare') : b.action === 'cancel' ? 'cancel' : 'confirm'; let rid = '';
    const r = await run(res, ['ridercash'], async (c) => {
      await lock(c, u.tenant_id); const g = await clockGate(c, u); if (g) return no(403, g);
      let doc = null, before = null;
      if (!b.id && act === 'confirm') { const w = (await c.query("SELECT id FROM documents WHERE tenant_id=$1 AND collection='ridercash' AND data->>'riderId'=$2 AND data->>'status'='pending' LIMIT 1", [u.tenant_id, String(b.riderId || '')])).rows[0]; if (w) b.id = w.id; } // counted without opening the rider's own request: it answers that request
      if (b.id) { const x = (await c.query("SELECT data FROM documents WHERE tenant_id=$1 AND collection='ridercash' AND id=$2 FOR UPDATE", [u.tenant_id, String(b.id)])).rows[0]; if (!x || (self && x.data.riderId !== String(u.id))) return no(404, 'Handover not found'); doc = Object.assign({}, x.data); before = x.data; }
      const rider = await getRider(c, u.tenant_id, self ? u.id : doc ? doc.riderId : b.riderId); if (!rider) return no(400, 'Choose a rider');
      if (!self && !P.allLocations && (doc ? doc.locationId : rider.locationId) !== place(u)) return no(403, 'This rider works at another branch');
      const now = new Date().toISOString();
      if (act === 'cancel') {
        if (!doc || doc.status === 'cancelled') return no(409, 'Nothing to cancel'); if (self && doc.status !== 'pending') return no(409, 'The shop already confirmed this');
        const nx = Object.assign({}, doc, { status: 'cancelled', cancelledAt: now, cancelledBy: u.name, cancelledById: u.id });
        if (doc.status === 'confirmed') { const lk = await lockGate(c, u.tenant_id, 'ridercash', Object.assign({}, nx, { id: b.id }), Object.assign({}, before, { id: b.id })); if (lk) return no(409, lk, 'locked'); }
        await put(c, u, 'ridercash', String(b.id), nx, before); return { ok: true };
      }
      if (doc && (doc.status !== 'pending' || doc.type !== 'handover')) return no(409, 'This handover is already ' + doc.status);
      const bal = await balanceOf(c, u.tenant_id, rider); if (bal.held <= 0) return no(409, rider.name + ' has no cash of the shop');
      const cash = Number(b.cash); if (b.cash === '' || b.cash === null || b.cash === undefined || !Number.isInteger(cash) || cash < 0) return no(400, 'Type the amount counted');
      if (act === 'declare') {
        const open = (await c.query("SELECT id, data FROM documents WHERE tenant_id=$1 AND collection='ridercash' AND data->>'riderId'=$2 AND data->>'status'='pending' LIMIT 1", [u.tenant_id, rider.id])).rows[0];
        if (cash > bal.toShop) return no(400, 'You only owe the shop ' + Math.round(bal.toShop).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','));
        const id = open ? open.id : id_('rh_'); const nx = { type: 'handover', status: 'pending', no: open ? open.data.no : await nextNo(c, u.tenant_id, 'RC-'), riderId: rider.id, riderName: rider.name, locationId: rider.locationId, date: today(), at: now, held: bal.held, keep: bal.keep, toShop: bal.toShop, declared: cash, note: cut(b.note, 200), cash: 0, kept: 0 };
        await put(c, u, 'ridercash', id, nx, open ? open.data : null); return { ok: true };
      }
      // what was owed when the rider asked: money collected since then is for the next handover
      const kept = Math.min(bal.keep, doc ? doc.keep : bal.keep); const owed = Math.min(bal.held, doc ? doc.held : bal.held) - kept;
      if (cash > owed) return no(400, 'More than ' + rider.name + ' owes the shop: ' + Math.round(owed).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','));
      if (!(cash > 0) && !(kept > 0)) return no(400, 'Type the amount counted');
      const loc = rider.locationId; const raw = await loadMoney(c, u.tenant_id); const till = KC.isRiderAcc(b.accountId) ? '' : cut(b.accountId, 80);
      if (till && !KC.moneyAccounts(raw, raw.settings).some((a) => a.id === till && !a.archived && a.kind === 'cash' && (KC.accLoc(a) || 'main') === loc)) return no(400, 'Choose a till of this branch');
      rid = b.id ? String(b.id) : id_('rh_');
      const nx = Object.assign({ type: 'handover', no: doc ? doc.no : await nextNo(c, u.tenant_id, 'RC-'), riderId: rider.id, riderName: rider.name, locationId: loc, at: now, declared: cash, note: cut(b.note, 200) }, doc || {}, { status: 'confirmed', date: KC.openDay(raw, loc, today()), held: owed + kept, toShop: owed, cash, kept, short: owed - cash, accountId: till, confirmedAt: now, confirmedBy: u.name, confirmedById: u.id });
      const lk = await lockGate(c, u.tenant_id, 'ridercash', Object.assign({}, nx, { id: rid }), null); if (lk) return no(409, lk, 'locked');
      await put(c, u, 'ridercash', rid, nx, before); return { ok: true, short: owed - cash };
    });
    if (r && r.ok) { broadcast(u.tenant_id, 'ridercash', rid); broadcast(u.tenant_id, 'sales', ''); res.json({ ok: true, short: r.short || 0 }); }
  }));

  /* ---------- the shop pays a rider ---------- */
  app.post('/api/riders/pay', auth, on, requireActive, wrap(async (req, res) => {
    const u = req.user, b = req.body || {}; const P = perms(u); if (!P.handover) return err(res, 403, 'Only someone who confirms cash handovers can do this');
    const r = await run(res, ['ridercash'], async (c) => {
      await lock(c, u.tenant_id); const g = await clockGate(c, u); if (g) return no(403, g);
      const rider = await getRider(c, u.tenant_id, b.riderId); if (!rider) return no(400, 'Choose a rider'); if (!P.allLocations && rider.locationId !== place(u)) return no(403, 'This rider works at another branch');
      const bal = await balanceOf(c, u.tenant_id, rider); const off = rider.pay !== 'later' ? bal.keep : b.offset ? Math.max(0, Math.min(bal.held, bal.due)) : 0; // pay set against the cash still with them
      const cash = amt(b.cash); if (!Number.isInteger(cash) || cash < 0) return no(400, 'Check the amount'); if (!cash && !off) return no(400, 'Type the amount paid');
      if (cash > bal.due - off) return no(400, 'More than the shop owes ' + rider.name + ': ' + Math.round(Math.max(0, bal.due - off)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','));
      const raw = await loadMoney(c, u.tenant_id); const loc = rider.locationId; const acc = cut(b.accountId, 80); const list = KC.moneyAccounts(raw, raw.settings); const a = acc && list.find((x) => x.id === acc && !x.archived && !x.rider);
      if (acc && (!a || a.currency !== (raw.settings.currency || 'XAF') || (KC.accLoc(a) && KC.accLoc(a) !== loc))) return no(400, 'Choose an account of this branch');
      const now = new Date().toISOString(); const id = id_('rh_');
      const nx = { type: 'payout', status: 'confirmed', no: await nextNo(c, u.tenant_id, 'RC-'), riderId: rider.id, riderName: rider.name, locationId: loc, date: KC.openDay(raw, loc, today()), at: now, cash, kept: off, accountId: acc, method: a ? KC.methodOfAccount(a) : 'Cash', note: cut(b.note, 200), confirmedAt: now, confirmedBy: u.name, confirmedById: u.id };
      const lk = await lockGate(c, u.tenant_id, 'ridercash', Object.assign({}, nx, { id }), null); if (lk) return no(409, lk, 'locked');
      await put(c, u, 'ridercash', id, nx, null); return { ok: true };
    });
    if (r && r.ok) { broadcast(u.tenant_id, 'ridercash', ''); res.json({ ok: true }); }
  }));

  /* ---------- used by index.js ---------- */
  return {
    balanceOf, getRider,
    /** a rider's login sees nothing of the business: the shop's name and rules for clocking in, and their own staff records */
    docs(u, col, docs) {
      const me = KC.staffIdOf(u.id);
      if (col === 'settings') return docs.filter((d) => d.id === 'main').map((d) => { const o = { id: 'main' }; ['businessName', 'tagline', 'phone', 'whatsapp', 'address', 'logo', 'currency', 'currencySymbol', 'country', 'mainLocationName', 'clockRequired', 'clockGeo', 'shifts', 'workWeek', 'workStart', 'workEnd', 'lateGraceMin', 'hoursPerDay', 'earlyMin', 'leavePerYear', 'lang'].forEach((k) => { if (d[k] !== undefined) o[k] = d[k]; }); return o; });
      if (col === 'locations') return docs.map((d) => ({ id: d.id, name: d.name, archived: d.archived }));
      if (col === 'staff') return docs.filter((d) => d.id === me);
      if (['attendance', 'leaves', 'rota'].includes(col)) return docs.filter((d) => d.staffId === me);
      if (col === 'payroll') return docs.filter((d) => d.staffId === me && (d.type === 'advance' || d.status === 'paid'));
      return [];
    },
    /** a sale saved by the shop: the trips and the riders' payments stay as the server wrote them. Returns an error or null. */
    async saleGuard(c, u, body, old, sent, restoring) {
      const pays = body.payments || [];
      if (!old) {
        if (restoring && sent && Array.isArray(sent.trips) && body.delivery) { body.delivery.trips = sent.trips; return null; } // a backup put back by the owner
        pays.forEach((p) => { delete p.riderId; delete p.tripId; if (KC.isRiderAcc(p.accountId)) delete p.accountId; }); return null;
      }
      const op = new Map((old.payments || []).map((p) => [p.id, p]));
      pays.forEach((p) => { const o = op.get(p.id); ['riderId', 'tripId', 'accountId'].forEach((k) => { if (o && o.riderId) p[k] = o[k]; else if (k !== 'accountId' || KC.isRiderAcc(p[k])) delete p[k]; }); if (o && o.riderId && !o.accountId) delete p.accountId; });
      const gone = (old.payments || []).filter((p) => p.riderId && KC.isRiderAcc(p.accountId) && !pays.some((x) => x.id === p.id));
      for (const p of gone) { const rider = await getRider(c, u.tenant_id, p.riderId) || { id: p.riderId }; const b = await balanceOf(c, u.tenant_id, rider); if (b.held < num(p.amount)) return no(409, 'This cash was already handed over by ' + (p.by || 'the rider') + '. Refund the customer instead of deleting the payment.'); }
      const trips = KC.tripsOf(old); if (!trips.length) return null; const t = KC.openTrip(old);
      if (t) {
        if (body.status === 'cancelled') return no(409, t.pickedAt ? t.riderName + ' has this order. Mark it not delivered first.' : 'Take this order back from ' + t.riderName + ' first');
        if (!body.delivery || body.delivery.mode !== old.delivery.mode) return no(409, 'This order is with ' + t.riderName + '. Take it back before changing how it is delivered.');
        body.delivery.status = old.delivery.status; body.delivered = old.delivered; if (old.delivery.sentAt) body.delivery.sentAt = old.delivery.sentAt; else delete body.delivery.sentAt; delete body.delivery.deliveredAt;
      }
      body.delivery = Object.assign({}, body.delivery || { mode: 'pickup' }, { trips }); return null;
    },
    /** the rider part of the team form. Returns { data } or an error */
    settings(r) { r = r || {}; const o = { pct: r.pct === '' || r.pct === null || r.pct === undefined ? '' : Number(r.pct), limit: r.limit === '' || r.limit === null || r.limit === undefined ? null : Math.round(Number(r.limit)), pay: r.pay || 'keep' }; const bad = KC.riderCheck(o); return bad ? { error: bad } : { data: o }; },
    save: (c, u, id, data, prev) => put(c, u, 'riders', String(id), data, prev),
    /** why this rider cannot leave, change branch or change role yet ('' = fine) */
    async busy(c, tid, id) { const rider = await getRider(c, tid, id); if (!rider) return ''; const b = await balanceOf(c, tid, rider); const g = (v) => Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); return b.open ? rider.name + ' still has ' + b.open + ' delivery(ies). Take them back first.' : b.held > 0 ? rider.name + ' still holds ' + g(b.held) + ' of the shop’s cash. Receive it first.' : b.due > 0 ? 'The shop still owes ' + rider.name + ' ' + g(b.due) + '. Pay them first.' : ''; },
  };
};
