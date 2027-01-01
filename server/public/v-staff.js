/* Aahsso — staff: clock in/out & breaks, attendance, leave, payroll, employee files */

Object.defineProperty(TAB_LABEL, 'payroll', { get: () => (can('payroll') ? 'Payroll' : 'My pay'), configurable: true });

/* ================= who works here ================= */
const meStaffId = () => KC.staffIdOf(K.me.id);
/** Names of everyone with a login (server mode). Loaded once; callers may await it. */
function loadPeople(force) {
  if (K.info.mode !== 'saas') return Promise.resolve();
  if (K._peopleP && !force) return K._peopleP;
  const KEY = 'aahsso-people-' + ((K.info.tenant && K.info.tenant.id) || '');
  K._peopleP = K.store.req('GET', '/api/team-names').then((r) => { K._people = r.people; LocalDB.set(KEY, r.people); scheduleRender(); refreshSheets(); },
    async () => { const kept = await LocalDB.get(KEY); K._people = K._people || kept || []; K._peopleP = null; if (kept) { scheduleRender(); refreshSheets(); } }); // offline: the last list
  return K._peopleP;
}
/** Everyone with a login (pick who takes over the till; staff lists). */
function teamPeople() {
  if (K.info.mode === 'saas') { loadPeople(); return (K._people || []).filter((p) => p.active !== false); }
  return [{ id: K.me.id, name: K.me.name || 'Owner' }].concat((K.raw.members || []).filter((m) => m.active !== false && m.id !== K.me.id).map((m) => ({ id: m.id, name: m.name || 'Team member', locationId: m.locationId })));
}
/** Employee files, plus people who have a login but no file yet (so they can be set up). */
function roster(all) {
  const files = K.raw.staff.slice();
  teamPeople().forEach((p) => { const i = files.findIndex((f) => f.userId === p.id); if (i >= 0 && p.name && files[i].name !== p.name) files[i] = Object.assign({}, files[i], { name: p.name }); // the login's name is the current one
    const sid = KC.staffIdOf(p.id); if (!files.some((f) => f.id === sid)) files.push({ id: sid, name: p.name, userId: p.id, locationId: p.locationId || 'main', _new: true }); });
  return files.filter((f) => all || f.active !== false).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}
const staffFile = (sid) => roster(true).find((f) => f.id === sid);
const staffName = (sid) => (staffFile(sid) || {}).name || (K.raw.attendance.find((a) => a.staffId === sid) || {}).staffName || (K.raw.leaves.find((l) => l.staffId === sid) || {}).staffName || 'Staff';
const attId = (date, sid) => 'at_' + date + '_' + sid;
const nowIso = () => new Date().toISOString();
const hm = (iso) => iso ? pad2(new Date(iso).getHours()) + ':' + pad2(new Date(iso).getMinutes()) : '—';
const dur = (min) => { min = Math.max(0, Math.round(min || 0)); const h = Math.floor(min / 60), m = min % 60; return h ? h + 'h' + (m ? ' ' + pad2(m) : '') : m + ' min'; };
const monthLabel = (m) => MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4);
const leaveOn = (sid, date) => K.raw.leaves.find((l) => l.staffId === sid && l.status === 'approved' && l.from <= date && (l.to || l.from) >= date);
const leaveType = (t) => (KC.LEAVE_TYPES.find((x) => x[0] === t) || [t, t])[1];
const stateBadge = (st, lv) => st.open ? '<span class="badge bad">Did not clock out</span>' : st.state === 'in' ? '<span class="badge ok">Working</span>' : st.state === 'break' ? '<span class="badge warn">On break</span>' : st.state === 'done' ? '<span class="badge">Left</span>' : lv ? '<span class="badge info">On leave</span>' : '<span class="badge">Not in</span>';
const statChips = (list) => '<div class="st-chips">' + list.map(([l, v, cls]) => '<div class="st-chip' + (cls ? ' ' + cls : '') + '"><div class="st-v">' + v + '</div><div class="st-l">' + l + '</div></div>').join('') + '</div>';

/* ================= shifts ================= */
/** the shift someone is planned for on a day (rota → usual shift → working hours), or null for a day off */
const planOn = (sid, d) => KC.plannedShift(K.raw, S(), sid, d);
/** the shift a day's record is measured against: the one kept on the record at clock-in, else today's plan */
const planFor = (a, sid, d) => (a && a.shift !== undefined ? a.shift : planOn(sid, d));
const stOf = (a, sid, d) => KC.dayState(a, nowIso(), S(), planFor(a, sid, d));
const shTime = (p) => p.start + '–' + p.end;
const shChip = (p, cls) => p ? '<span class="sh-chip' + (cls ? ' ' + cls : '') + '" style="--c:' + esc(p.color || '#5B6B7A') + '" title="' + esc(p.name + ' ' + shTime(p)) + '"><b>' + esc(p.name) + '</b> <span class="sh-t">' + shTime(p) + '</span></span>' : '<span class="sh-chip off">Day off</span>';
/** started and not here: "Not in yet" (or "Absent" once the shift is over) */
function missing(p, d, st, lv) {
  if (!p || lv || st.firstIn) return '';
  const T = KC.shiftTimes(d, p); const now = Date.now();
  if (now > T.end) return 'absent'; if (now > T.start + KC.staffRules(S()).lateGraceMin * 60e3) return 'notin'; return '';
}

/* ================= clock in / break / back / clock out ================= */
/** Your record for today — or yesterday's if you are still working past midnight (a night shift, or you forgot to clock out). */
function myOpenDay() {
  const sid = meStaffId(); const t = todayStr();
  const yd = byId('attendance', attId(KC.addDays(t, -1), sid));
  const ydOn = yd && ['in', 'break'].includes(stOf(yd, sid, yd.date).state);
  const td = byId('attendance', attId(t, sid));
  if (ydOn && !(td && (td.events || []).length)) return yd;
  return td || null;
}
const CLOCK_BTN = { in: ['pri', 'Clock in', 'check'], break: ['', 'Start break', 'clock'], back: ['pri', 'Back to work', 'check'], out: ['', 'Clock out', 'back'] };
function clockCard(compact) {
  const sid = meStaffId(); const day = myOpenDay(); const cd = day ? { date: day.date, plan: planFor(day, sid, day.date) } : KC.clockDayFor(K.raw, S(), sid, nowIso());
  const st = KC.dayState(day, nowIso(), S(), cd.plan); const lv = leaveOn(sid, todayStr()); const p = st.extra ? null : cd.plan;
  const pl = p && p.id ? 'Your ' + p.name + ' shift ' + shTime(p) : p ? 'Work hours ' + shTime(p) : '';
  const line = st.state === 'in' ? 'Working since ' + hm(st.since) + ' · ' + dur(st.workedMin) + (pl ? ' · ' + p.name + ' ends ' + p.end : ' today')
    : st.state === 'break' ? 'On break since ' + hm(st.since) + ' · ' + dur(st.workedMin) + ' worked'
    : st.state === 'done' ? 'Left at ' + hm(st.lastOut) + ' · ' + dur(st.workedMin) + ' worked' + (st.breakMin ? ', ' + dur(st.breakMin) + ' break' : '')
    : lv ? 'You are on leave today (' + leaveType(lv.type).toLowerCase() + ')' : pl ? pl + ' · tap Clock in when you start' : 'Day off today · tap Clock in if you are working';
  const title = { off: 'Not clocked in', in: 'Working', break: 'On break', done: 'Clocked out' }[st.state];
  return '<div class="card clock-card' + (compact ? ' compact' : '') + '" id="clockCard"><div class="clock-ic ' + st.state + '">' + ic('clock') + '</div>' +
    '<div class="grow"><div class="b">' + title + (st.late ? ' <span class="badge warn">Late ' + dur(st.lateMin) + '</span>' : '') + (st.early ? ' <span class="badge warn">Left ' + dur(st.earlyMin) + ' early</span>' : '') + (st.extra && st.state !== 'off' ? ' <span class="badge info">Extra day</span>' : '') + '</div><div class="small muted">' + line + '</div></div>' +
    '<div class="clock-btns">' + KC.clockNext(st.state).map((t) => { const [cls, l, i] = CLOCK_BTN[t]; return '<button class="btn ' + cls + '" data-a="clock" data-t="' + t + '">' + ic(i) + l + '</button>'; }).join('') + '</div></div>';
}
/** Settings → Clock-in & location */
A.goClockSet = () => { go('settings'); setTimeout(() => A.setGo({ dataset: { v: 'clockin' } }), 350); };
/** where this phone is now: {lat, lng, acc} or an error message */
function herePos() {
  return new Promise((res) => {
    if (!window.isSecureContext) return res('Location only works on the secure address of Aahsso (https://…)');
    if (!navigator.geolocation) return res('This phone cannot share its location');
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) }),
      (e) => res(e && e.code === 1 ? 'Allow location for Aahsso (browser settings) to clock in' : 'Could not find your location — go outside or near a window and try again'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}
const myWorkLoc = () => (K.member && K.member.locationId) || K.loc || 'main';
A.clock = async (el) => {
  const t = el.dataset.t; const sid = meStaffId();
  let day = myOpenDay(); let plan;
  if (t === 'in') {
    const cd = KC.clockDayFor(K.raw, S(), sid, nowIso());
    if (day && day.date !== cd.date) day = null; // a new day
    if (!day) day = byId('attendance', attId(cd.date, sid)) || null;
    plan = cd.plan;
    if (!day || !(day.events || []).length) {
      if (plan) {
        const opens = KC.shiftTimes(cd.date, plan).start - KC.staffRules(S()).earlyMin * 60e3;
        if (Date.now() < opens && !can('hr')) return toast('Your ' + plan.name + ' shift starts at ' + plan.start + ' — you can clock in from ' + hm(new Date(opens).toISOString()), true);
      } else if (!leaveOn(sid, cd.date) && !(await confirmBox('You are not on the rota today. Clock in for an extra day?', 'Clock in'))) return;
      else if (leaveOn(sid, cd.date) && !(await confirmBox('You are on leave today. Clock in anyway?', 'Clock in'))) return;
    }
    if (!day) day = { id: attId(cd.date, sid), staffId: sid, userId: K.me.id, staffName: K.me.name || 'Me', date: cd.date, locationId: myWorkLoc(), events: [], shift: plan || null, extra: !plan };
  }
  let geo = null;
  if (t === 'in' && KC.clockPlace(S(), myWorkLoc())) { // clock in only at work
    el.disabled = true; const prev = el.innerHTML; el.innerHTML = 'Checking your location…';
    const pos = await herePos(); el.disabled = false; el.innerHTML = prev;
    if (typeof pos === 'string') return toast(pos, true);
    const why = KC.clockWhere(S(), myWorkLoc(), pos); if (why) return toast(why + (pos.acc > 30 ? ' (location accurate to ±' + pos.acc + ' m)' : ''), true);
    geo = Object.assign({}, pos, { dist: Math.round(KC.geoDistance(KC.clockPlace(S(), myWorkLoc()), pos)) });
  }
  if (t === 'out' && can('payments')) {
    const d0 = day ? day.date : todayStr(); const held = KC.collectedBy(K.raw, K.me.id, d0);
    if (Math.abs(held.total) >= 1 && !byId('handovers', hoId(d0, K.me.id)) && !(await confirmBox('You still hold ' + F(held.total) + ' from today. Hand the till to a colleague, or close your day in Cash handover. Clock out anyway?', 'Clock out anyway'))) return;
  }
  const d = day ? day.date : todayStr();
  const cur = day || { id: attId(d, sid), staffId: sid, userId: K.me.id, staffName: K.me.name || 'Me', date: d, locationId: myWorkLoc(), events: [], shift: planOn(sid, d), extra: !planOn(sid, d) };
  if (cur.shift === undefined) { cur.shift = planOn(sid, d); cur.extra = !cur.shift; }
  const at = nowIso();
  if (await save('attendance', Object.assign({}, cur, { events: (cur.events || []).concat([Object.assign({ t, at }, geo ? { geo } : {})]) }))) {
    setTimeout(() => render(true), 50); // unlock (or lock) the app at once
    toast({ in: 'Clocked in at ', break: 'Break started at ', back: 'Back at work at ', out: 'Clocked out at ' }[t] + hm(at)); scheduleRender();
  }
};
/** the only screen for staff who must clock in first */
function clockLockView() {
  const pl = KC.clockPlace(S(), myWorkLoc()); const day = myOpenDay(); const st = day ? stOf(day, day.staffId, day.date) : KC.dayState(null, nowIso(), S());
  return '<div class="lock-wrap"><div class="lock-card card"><div class="lock-ic">' + ic('clock') + '</div><h2>' + (st.state === 'break' ? 'You are on a break' : 'Hello ' + esc((K.me.name || '').split(' ')[0] || '') + ', clock in to start') + '</h2>' +
    '<p class="muted">' + (st.state === 'break' ? 'Tap Back to work to use Aahsso again.' : 'Aahsso opens once you have clocked in' + (pl ? ' at <b>' + esc(locName(myWorkLoc())) + '</b> (within ' + pl.radius + ' m).' : '.')) + '</p>' + clockCard() +
    '<div class="row wrap mt" style="justify-content:center"><button class="btn ghost" data-a="go" data-r="profile">' + ic('user', 'sm') + 'My profile</button><button class="btn ghost" data-a="logoutAsk">' + ic('logout', 'sm') + 'Log out</button></div></div></div>';
}
setInterval(() => { const c = document.getElementById('clockCard'); if (c && !K.sheets.length) c.outerHTML = clockCard(c.classList.contains('compact')); }, 60000);

/* ================= ATTENDANCE ================= */
VIEWS.staff = {
  render() {
    const d = K.ui.attDate || todayStr();
    let html = clockCard();
    if (can('settings') && !Object.keys(S().clockGeo || {}).length) html += '<div class="alert warn mt mb">' + ic('alert', 'sm') + '<div class="grow"><b>Staff can clock in from anywhere.</b> Set the work location so they can clock in only when they are at work.</div><button class="btn sm pri" data-a="goClockSet">Set the location</button></div>';
    else if (can('settings')) html += '<div class="tiny muted mt mb">Clock-in only at work: ' + Object.entries(S().clockGeo).map(([k, g]) => esc(locName(k)) + ' (' + g.radius + ' m)').join(', ') + ' · ' + (S().clockRequired ? 'staff must clock in to use Aahsso' : 'staff can use Aahsso without clocking in') + ' <button class="btn sm ghost" data-a="goClockSet">Change</button></div>';
    if (!can('hr')) return html + myAttendance();
    const tab = K.ui.attTab || 'today';
    html += '<div class="seg mt2" role="tablist">' + [['today', 'Today'], ['rota', 'Shifts & rota'], ['month', 'Month']].map(([k, l]) => '<button data-a="attTab" data-v="' + k + '" class="' + (tab === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
    if (tab === 'rota') return html + rotaView();
    if (tab === 'month') return html + attMonthView();
    const td = d === todayStr();
    const rows = roster().map((f) => {
      let a = byId('attendance', attId(d, f.id)); let ad = d;
      if (td && !(a && (a.events || []).length)) { const y = byId('attendance', attId(KC.addDays(d, -1), f.id)); if (y && ['in', 'break'].includes(stOf(y, f.id, y.date).state)) { a = y; ad = y.date; } } // still on last night's shift
      const p = planFor(a, f.id, ad); const st = KC.dayState(a, nowIso(), S(), p); const lv = leaveOn(f.id, d);
      return { f, a, ad, p: st.extra ? null : p, st, lv, miss: td || d < todayStr() ? missing(p, ad, st, lv) : '' };
    });
    const inNow = rows.filter((r) => r.st.state === 'in').length, brk = rows.filter((r) => r.st.state === 'break').length, late = rows.filter((r) => r.st.late).length, off = rows.filter((r) => r.lv).length, notin = rows.filter((r) => r.miss === 'notin').length;
    const AF = { all: () => true, in: (r) => r.st.state === 'in', break: (r) => r.st.state === 'break', late: (r) => r.st.late, notin: (r) => r.miss === 'notin' || r.miss === 'absent', leave: (r) => !!r.lv };
    const af = AF[K.ui.attF] ? K.ui.attF : 'all'; const aw = String(K.ui.attQ || '').trim().toLowerCase();
    const shown = rows.filter(AF[af]).filter((r) => !aw || String(r.f.name || '').toLowerCase().includes(aw));
    const achip = (k, l) => '<button type="button" class="chip' + (af === k ? ' on' : '') + '" data-a="attF" data-v="' + k + '">' + esc(tr(l)) + ' <span class="chip-n">' + fmt(rows.filter(AF[k]).length) + '</span></button>';
    html += '<div class="kpis mb2 mt2">' + kpi(tr('Working now'), fmt(inNow), fmt(rows.length) + ' ' + tr('in the team')) + kpi(tr('On break'), fmt(brk)) + kpi(tr('Late'), fmt(late)) + kpi(tr(td ? 'Not in yet' : 'Absent'), fmt(notin + rows.filter((r) => r.miss === 'absent').length)) + kpi(tr('On leave'), fmt(off)) + '</div>' +
      '<section class="card mb"><div class="home-card-h"><h2>' + (td ? tr('Team today') : tr('Team') + ' · ' + fmtDate(d)) + '</h2><div class="row wrap gap6"><input type="date" class="inp" style="width:auto" value="' + d + '" max="' + todayStr() + '" data-c="attDate"><button class="btn" data-a="attAdd">' + ic('edit') + tr('Correct or record time') + '</button></div></div>' +
      '<div class="pad row wrap ship-tools"><div class="chips">' + achip('all', 'All') + achip('in', 'Working') + achip('break', 'On break') + achip('late', 'Late') + achip('notin', td ? 'Not in yet' : 'Absent') + achip('leave', 'On leave') + '</div>' +
      '<div class="search grow">' + ic('search') + '<input class="inp" type="search" autocomplete="off" placeholder="' + esc(tr('Search a name')) + '" value="' + esc(K.ui.attQ || '') + '" data-i="attQ"></div></div>' +
      dataTable({
        id: 'attBoard', rows: shown, noun: 'person', empty: 'No staff yet. People with a login appear here; add others in <b>Employees</b>.',
        rowAttr: (r) => ' data-a="attEdit" data-s="' + r.f.id + '" data-d="' + r.ad + '"',
        cols: [
          { k: 'name', label: 'Name', core: true, v: (r) => r.f.name },
          { k: 'sh', label: 'Shift', core: true, v: (r) => r.p ? r.p.start + r.p.name : '', html: (r) => r.st.extra && r.st.state !== 'off' ? '<span class="sh-chip off">Extra day</span>' : r.lv && !r.st.firstIn ? '<span class="sh-chip off">Leave</span>' : shChip(r.p) },
          { k: 'st', label: 'Status', core: true, v: (r) => r.miss || r.st.state, html: (r) => r.miss === 'absent' ? '<span class="badge bad">Absent</span>' : r.miss === 'notin' ? '<span class="badge bad">Not in yet</span>' : stateBadge(r.st, r.lv) },
          { k: 'in', label: 'Arrived', core: true, v: (r) => r.st.firstIn || '', html: (r) => r.st.firstIn ? hm(r.st.firstIn) + (r.st.late ? ' <span class="tiny late-t">+' + dur(r.st.lateMin) + ' late</span>' : '') : '—' },
          { k: 'out', label: 'Left', core: true, v: (r) => r.st.lastOut || '', html: (r) => r.st.lastOut ? hm(r.st.lastOut) + (r.st.early ? ' <span class="tiny late-t">' + dur(r.st.earlyMin) + ' early</span>' : '') : '—' },
          { k: 'brk', label: 'Breaks', v: (r) => r.st.breakMin, html: (r) => r.st.breaks ? dur(r.st.breakMin) + ' (' + r.st.breaks + ')' : '—' },
          { k: 'wk', label: 'Worked', core: true, num: true, v: (r) => r.st.workedMin, html: (r) => r.st.workedMin ? dur(r.st.workedMin) : '—' },
          { k: 'ot', label: 'Overtime', num: true, v: (r) => r.st.overtimeMin, html: (r) => r.st.overtimeMin ? dur(r.st.overtimeMin) : '—' },
          { k: 'ed', label: 'Note', v: (r) => r.a ? [r.ad !== d ? 'shift began ' + fmtDate(r.ad) : '', r.a.editedBy ? 'corrected by ' + r.a.editedBy : '', (r.a.events || []).some((e) => e.syncedAt || e.fixed) ? 'sent late (offline)' : '', r.a.note || ''].filter(Boolean).join(' · ') : '', cls: 'mut' },
        ] }) + '<div class="hint pad">' + tr('Tap a person to correct their times.') + '</div></section>';
    return html;
  },
};
A.attF = (el) => { K.ui.attF = el.dataset.v; render(true); };
I.attQ = liveSearch('attQ');
A.attTab = (el) => { K.ui.attTab = el.dataset.v; render(true); };
function attMonthView() {
    let html = '';
    const m = K.ui.attMonth || monthStr();
    const ms = roster().map((f) => ({ f, x: KC.staffMonth(K.raw, f, m, S(), nowIso()) }));
    html += '<div class="row wrap between mb mt2"><h2>Month · ' + monthLabel(m) + '</h2><input type="month" class="inp" style="width:auto" value="' + m + '" max="' + monthStr() + '" data-c="attMonth"></div>' +
      dataTable({
        id: 'attMonth', rows: ms, noun: 'person', empty: 'No staff yet.',
        cols: [
          { k: 'name', label: 'Name', core: true, v: (r) => r.f.name },
          { k: 'wd', label: 'Days worked', core: true, num: true, v: (r) => r.x.worked, html: (r) => r.x.worked + ' / ' + r.x.scheduled },
          { k: 'h', label: 'Hours', core: true, num: true, v: (r) => r.x.hours },
          { k: 'late', label: 'Late', core: true, num: true, v: (r) => r.x.late, html: (r) => r.x.late ? '<span class="late-t" title="' + dur(r.x.lateMin) + ' late in all">' + r.x.late + '</span>' : '0' },
          { k: 'early', label: 'Left early', num: true, v: (r) => r.x.early, html: (r) => r.x.early ? '<span class="late-t">' + r.x.early + '</span>' : '0' },
          { k: 'ex', label: 'Extra days', num: true, v: (r) => r.x.extra },
          { k: 'ab', label: 'Absent', core: true, num: true, v: (r) => r.x.absent, html: (r) => r.x.tracked || r.x.absent < r.x.scheduled ? (r.x.absent ? '<span class="bad-t">' + r.x.absent + '</span>' : '0') : '<span class="faint" title="Never clocked in this month">—</span>' },
          { k: 'lv', label: 'Leave days', num: true, v: (r) => r.x.paidLeave + r.x.unpaidLeave },
          { k: 'ot', label: 'Overtime (h)', num: true, v: (r) => r.x.overtimeH },
          { k: 'op', label: 'No clock-out', num: true, v: (r) => r.x.open },
        ] });
    return html;
}

/* ================= SHIFTS & ROTA (who works which shift, week by week) ================= */
const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function rotaView() {
  const wk = K.ui.rotaWeek || KC.weekOf(todayStr()); const days = [0, 1, 2, 3, 4, 5, 6].map((i) => KC.addDays(wk, i)); const list = KC.shiftsOf(S());
  const people = roster();
  const cell = (f, d) => {
    const r = byId('rota', KC.rotaId(d, f.id)); const p = planOn(f.id, d); const lv = leaveOn(f.id, d);
    const inner = lv ? '<span class="sh-chip off">Leave</span>' : shChip(p, r ? '' : 'usual');
    return '<td class="rota-c' + (d === todayStr() ? ' today' : '') + '"><button type="button" class="rota-btn" data-a="rotaCell" data-s="' + f.id + '" data-d="' + d + '" aria-label="' + esc(f.name + ', ' + fmtDate(d)) + '">' + inner + '</button></td>';
  };
  const hours = (f) => Math.round(days.reduce((s, d) => { const p = planOn(f.id, d); return s + (p && !leaveOn(f.id, d) ? p.paidMin : 0); }, 0) / 6) / 10;
  return '<div class="row wrap between mb mt2"><h2>Week of ' + fmtDate(wk) + '</h2><div class="row wrap">' +
      '<button class="btn sm" data-a="rotaWk" data-n="-7" aria-label="Previous week">' + ic('back', 'sm') + '</button><button class="btn sm" data-a="rotaWk" data-n="0">This week</button><button class="btn sm" data-a="rotaWk" data-n="7" aria-label="Next week">' + ic('chev', 'sm') + '</button>' +
      '<button class="btn sm" data-a="rotaCopy">' + ic('copy', 'sm') + 'Copy last week</button></div></div>' +
    '<div class="row wrap mb sh-legend">' + list.map((s) => shChip(planOf0(s))).join('') + (can('settings') ? '<button class="btn sm ghost" data-a="goShiftSet">' + ic('edit', 'sm') + 'Edit shifts</button>' : '') + '</div>' +
    (people.length ? '<div class="card tw rota-wrap"><table class="t rota"><thead><tr><th>Name</th>' + days.map((d) => '<th class="' + (d === todayStr() ? 'today' : '') + '">' + DOW_SHORT[KC.dowOf(d)] + ' ' + Number(d.slice(8)) + '</th>').join('') + '<th class="r">Hours</th></tr></thead><tbody>' +
      people.map((f) => '<tr><td class="b">' + esc(f.name) + '</td>' + days.map((d) => cell(f, d)).join('') + '<td class="r">' + hours(f) + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="empty muted">No staff yet. Add people in <b>Employees</b>.</div>') +
    '<p class="hint mt">Tap a day to change someone\'s shift. Faded shifts come from the person\'s usual shift (set it in <b>Employees</b>); bold ones were planned here. Lateness, early leaving, overtime and absences follow this plan.</p>';
}
const planOf0 = (s) => KC.planOf(s, 'rota');
A.rotaWk = (el) => { const n = Number(el.dataset.n); K.ui.rotaWeek = n ? KC.addDays(K.ui.rotaWeek || KC.weekOf(todayStr()), n) : KC.weekOf(todayStr()); render(true); };
A.goShiftSet = () => { go('settings'); setTimeout(() => A.setGo({ dataset: { v: 'staff' } }), 350); };
/** after the plan for a day changes, a day already started is measured against the new shift */
async function syncAttShift(sid, d) {
  const a = byId('attendance', attId(d, sid)); if (!a) return;
  const p = planOn(sid, d); await save('attendance', Object.assign({}, a, { shift: p || null, extra: !p, editedBy: K.me.name || 'Manager', editedAt: nowIso(), note: a.note || 'shift changed' }));
}
async function setRota(sid, d, shiftId) {
  const id = KC.rotaId(d, sid);
  if (shiftId === null) { if (byId('rota', id)) await remove('rota', id); }
  else if (!(await save('rota', { id, staffId: sid, staffName: staffName(sid), date: d, shiftId, shiftName: shiftId ? (KC.shiftsOf(S()).find((s) => s.id === shiftId) || {}).name || '' : '' }))) return false;
  await syncAttShift(sid, d); return true;
}
A.rotaCell = (el) => {
  const sid = el.dataset.s, d = el.dataset.d; const r = byId('rota', KC.rotaId(d, sid)); const cur = planOn(sid, d); const list = KC.shiftsOf(S());
  const usual = (() => { const keep = K.raw.rota; K.raw.rota = keep.filter((x) => x.id !== KC.rotaId(d, sid)); const p = planOn(sid, d); K.raw.rota = keep; return p; })();
  const sh = openSheet({ title: staffName(sid) + ' · ' + DOW_SHORT[KC.dowOf(d)] + ' ' + fmtDate(d), body: '', foot: '<button class="btn grow" data-a="sheetClose">Cancel</button>' });
  const opt = (v, label, sub, on) => '<button type="button" class="opt-row' + (on ? ' on' : '') + '" data-rv="' + esc(v) + '"><span class="grow">' + label + '</span><span class="tiny muted">' + sub + '</span></button>';
  setSheetBody(sh, '<div class="col">' +
    (leaveOn(sid, d) ? '<div class="alert info">' + ic('info', 'sm') + 'On leave this day (' + esc(leaveType(leaveOn(sid, d).type).toLowerCase()) + ').</div>' : '') +
    list.map((s) => opt(s.id, shChip(planOf0(s)), dur(planOf0(s).paidMin) + ' paid', r && cur && cur.id === s.id)).join('') +
    opt('', '<span class="sh-chip off">Day off</span>', '', r && !r.shiftId) +
    (r ? opt('__usual', 'Back to usual', usual ? esc(usual.name + ' ' + shTime(usual)) : 'Day off', false) : '') +
    '<label class="toggle"><input type="checkbox" id="rotaWeek">Same for every day this week</label></div>');
  sh.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rv]'); if (!b) return;
    const v = b.dataset.rv; const all = $('#rotaWeek', sh).checked; const wk = KC.weekOf(d);
    const dates = all ? [0, 1, 2, 3, 4, 5, 6].map((i) => KC.addDays(wk, i)) : [d];
    for (const x of dates) if ((await setRota(sid, x, v === '__usual' ? null : v)) === false) return;
    closeSheet(); scheduleRender(); toast(all ? 'Week planned' : 'Shift saved');
  });
};
A.rotaCopy = async () => {
  const wk = K.ui.rotaWeek || KC.weekOf(todayStr()); const prev = KC.addDays(wk, -7); const end = KC.addDays(wk, -1);
  const src = K.raw.rota.filter((r) => r.date >= prev && r.date <= end);
  if (!src.length) return toast('Nothing was planned by hand last week — everyone is on their usual shift', true);
  if (!(await confirmBox('Copy ' + src.length + ' planned shift' + (src.length === 1 ? '' : 's') + ' from last week to the week of ' + fmtDate(wk) + '? Days already planned this week are replaced.', 'Copy'))) return;
  for (const r of src) if ((await setRota(r.staffId, KC.addDays(r.date, 7), r.shiftId || '')) === false) return;
  scheduleRender(); toast('Last week copied');
};
CH.attDate = (el) => { K.ui.attDate = el.value || todayStr(); render(true); };
CH.attMonth = (el) => { K.ui.attMonth = el.value || monthStr(); render(true); };
function myAttendance() {
  const sid = meStaffId(); const me = byId('staff', sid) || { id: sid };
  const x = KC.staffMonth(K.raw, me, monthStr(), S(), nowIso());
  const days = K.raw.attendance.filter((a) => a.staffId === sid).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 31);
  const next = [0, 1, 2, 3, 4, 5, 6].map((i) => KC.addDays(todayStr(), i));
  return '<h2 class="mb mt2">My shifts · next 7 days</h2><div class="my-shifts">' + next.map((d) => { const lv = leaveOn(sid, d); return '<div class="my-sh' + (d === todayStr() ? ' today' : '') + '"><div class="tiny muted">' + (d === todayStr() ? 'Today' : DOW_SHORT[KC.dowOf(d)] + ' ' + Number(d.slice(8))) + '</div>' + (lv ? '<span class="sh-chip off">Leave</span>' : shChip(planOn(sid, d))) + '</div>'; }).join('') + '</div>' +
    '<h2 class="mb mt2">My month · ' + monthLabel(monthStr()) + '</h2>' + statChips([['Days worked', x.worked], ['Hours', x.hours], ['Late arrivals', x.late, x.late ? 'warn' : ''], ['Left early', x.early, x.early ? 'warn' : ''], ['Overtime (h)', x.overtimeH]]) +
    '<div class="mt">' + dataTable({
      id: 'myAtt', rows: days, noun: 'day', empty: 'No clock-ins yet.',
      cols: [
        { k: 'd', label: 'Day', core: true, v: (a) => a.date, html: (a) => fmtDate(a.date) },
        { k: 'sh', label: 'Shift', v: (a) => (a.shift && a.shift.name) || '', html: (a) => a.extra ? '<span class="sh-chip off">Extra day</span>' : shChip(planFor(a, sid, a.date)) },
        { k: 'in', label: 'Arrived', core: true, v: (a) => stOf(a, sid, a.date).firstIn || '', html: (a) => { const s = stOf(a, sid, a.date); return hm(s.firstIn) + (s.late ? ' <span class="tiny late-t">+' + dur(s.lateMin) + ' late</span>' : ''); } },
        { k: 'out', label: 'Left', core: true, v: (a) => stOf(a, sid, a.date).lastOut || '', html: (a) => { const s = stOf(a, sid, a.date); return hm(s.lastOut) + (s.early ? ' <span class="tiny late-t">' + dur(s.earlyMin) + ' early</span>' : ''); } },
        { k: 'b', label: 'Breaks', v: (a) => stOf(a, sid, a.date).breakMin, html: (a) => dur(stOf(a, sid, a.date).breakMin) },
        { k: 'w', label: 'Worked', core: true, num: true, v: (a) => stOf(a, sid, a.date).workedMin, html: (a) => dur(stOf(a, sid, a.date).workedMin) },
      ] }) + '</div><p class="hint mt">A time is wrong? Ask your manager to correct it.</p>';
}
/* a manager corrects a day, or records time for someone without a login */
A.attEdit = (el) => attSheet(el.dataset.s, el.dataset.d);
A.attAdd = () => attSheet(null, K.ui.attDate || todayStr());
function attSheet(sid0, d0) {
  let sid = sid0, d = d0; const rec = () => sid ? byId('attendance', attId(d, sid)) : null;
  let ev = ((rec() || {}).events || []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at))).map((e) => ({ t: e.t, time: hm(e.at) }));
  const sh = openSheet({ title: sid ? staffName(sid) + ' · ' + fmtDate(d) : 'Correct or record time', body: '',
    foot: (rec() ? '<button class="btn danger" id="atDel" title="Delete this day">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="atSave">Save</button>' });
  const plan = () => (sid ? planFor(rec(), sid, d) : null);
  /** typed times → moments; on an overnight shift a time earlier than the one before it is the next morning */
  const toEvents = () => { const p = plan(); const night = p && KC.isOvernight(p); let day = d, prev = -1; return ev.filter((e) => e.time).map((e) => { const m = Number(e.time.slice(0, 2)) * 60 + Number(e.time.slice(3, 5)); if (night && prev >= 0 && m < prev) day = KC.addDays(day, 1); prev = m; return { t: e.t, at: new Date(day + 'T' + e.time).toISOString() }; }); };
  const draw = () => {
    const a = rec(); const p = plan(); const preview = KC.dayState({ date: d, events: toEvents(), shift: a && a.shift !== undefined ? a.shift : p, extra: a ? a.extra : !p }, null, S());
    setSheetBody(sh, '<div class="col">' + (!sid0 ? '<div class="grid2">' + field('Who', sel('atWho', [['', 'Choose…']].concat(roster().map((f) => [f.id, f.name])), sid || '', 'id="atWho"')) + field('Day', '<input type="date" class="inp" id="atDay" value="' + d + '" max="' + todayStr() + '">') + '</div>' : '') +
      (sid ? '<div class="row between small"><span class="muted">Shift</span>' + (a && a.extra ? '<span class="sh-chip off">Extra day</span>' : shChip(p)) + '</div>' + (p && KC.isOvernight(p) ? '<div class="tiny muted">Overnight shift: times after midnight count on the next morning.</div>' : '') : '') +
      (a && a.editedBy ? '<div class="tiny muted">Last corrected by ' + esc(a.editedBy) + ' · ' + esc(fmtDT(a.editedAt)) + '</div>' : '') +
      '<div class="at-rows">' + (ev.length ? ev.map((e, i) => '<div class="at-row"><select class="inp" data-ati="' + i + '" data-k="t">' + Object.entries(KC.CLOCK).map(([k, l]) => '<option value="' + k + '"' + (k === e.t ? ' selected' : '') + '>' + l + '</option>').join('') + '</select><input type="time" class="inp" data-ati="' + i + '" data-k="time" value="' + esc(e.time) + '"><button type="button" class="btn ghost sm" data-atrm="' + i + '" aria-label="Remove">' + ic('x', 'sm') + '</button></div>').join('') : '<div class="muted small">No times recorded for this day.</div>') + '</div>' +
      '<div class="row wrap">' + [['in', 'Arrived'], ['break', 'Break'], ['back', 'Back'], ['out', 'Left']].map(([t, l]) => '<button type="button" class="btn sm" data-atadd="' + t + '">' + ic('plus', 'sm') + l + '</button>').join('') + '</div>' +
      '<div class="card pad small"><div class="row between"><span>Worked</span><b>' + dur(preview.workedMin) + '</b></div><div class="row between"><span>Breaks</span><span>' + dur(preview.breakMin) + '</span></div>' + (preview.late ? '<div class="row between"><span>Late</span><span class="late-t">' + dur(preview.lateMin) + '</span></div>' : '') + (preview.early ? '<div class="row between"><span>Left early</span><span class="late-t">' + dur(preview.earlyMin) + '</span></div>' : '') + (preview.overtimeMin ? '<div class="row between"><span>Overtime</span><span>' + dur(preview.overtimeMin) + '</span></div>' : '') + '</div>' +
      field('Why it was corrected (optional)', inp('atNote', (a && a.note) || '', 'placeholder="e.g. forgot to clock out, phone was off"')) + '</div>');
  };
  draw();
  sh.addEventListener('change', (e) => {
    const i = e.target.dataset.ati; if (i !== undefined) { ev[i][e.target.dataset.k] = e.target.value; draw(); return; }
    if (e.target.id === 'atWho' || e.target.id === 'atDay') { sid = $('#atWho', sh).value || null; d = $('#atDay', sh).value || d; ev = ((rec() || {}).events || []).map((x) => ({ t: x.t, time: hm(x.at) })); draw(); }
  });
  sh.addEventListener('click', (e) => {
    const add = e.target.closest('[data-atadd]'); const rm = e.target.closest('[data-atrm]');
    if (add) { const last = ev.length ? ev[ev.length - 1].time : ''; ev.push({ t: add.dataset.atadd, time: add.dataset.atadd === 'in' && !last ? (plan() || {}).start || KC.staffRules(S()).workStart : last || (add.dataset.atadd === 'out' && plan() ? plan().end : '') }); draw(); }
    if (rm) { ev.splice(Number(rm.dataset.atrm), 1); draw(); }
  });
  $('#atSave', sh).onclick = async () => {
    if (!sid) return toast('Choose who', true);
    if (ev.some((e) => !e.time)) return toast('Fill in every time', true);
    const f = staffFile(sid) || {}; const a = rec();
    const events = toEvents().sort((x, y) => x.at.localeCompare(y.at)); const p = plan();
    const doc = Object.assign({ id: attId(d, sid), staffId: sid, userId: f.userId || '', staffName: f.name || staffName(sid), date: d, locationId: f.locationId || K.loc, shift: p || null, extra: !p }, a || {}, { events, note: formVals(sh).atNote, editedBy: K.me.name || 'Manager', editedAt: nowIso() });
    if (await save('attendance', doc)) { closeSheet(); scheduleRender(); toast('Time saved'); }
  };
  if ($('#atDel', sh)) $('#atDel', sh).onclick = async () => { if (await confirmBox('Delete all times for ' + staffName(sid) + ' on ' + fmtDate(d) + '?', 'Delete', true)) { await remove('attendance', attId(d, sid)); closeSheet(); scheduleRender(); } };
}

/* ================= LEAVE ================= */
const lvBadge = (st) => '<span class="badge ' + ({ requested: 'warn', approved: 'ok', rejected: 'bad', cancelled: '' }[st] || '') + '">' + ((KC.LEAVE_STATUS.find((x) => x[0] === st) || [0, st])[1]) + '</span>';
const lvDays = (l) => KC.leaveDates(l, S()).length * (l.half ? 0.5 : 1);
const lvWhen = (l) => fmtDate(l.from) + (l.to && l.to !== l.from ? ' → ' + fmtDate(l.to) : '') + (l.half ? ' (half day)' : '');
VIEWS.leave = {
  render() {
    const sid = meStaffId(); const me = byId('staff', sid) || { id: sid, name: K.me.name }; const y = Number(todayStr().slice(0, 4));
    const b = KC.leaveBalance(K.raw, me, y, S());
    const mine = K.raw.leaves.filter((l) => l.staffId === sid).sort((a, c) => c.from.localeCompare(a.from));
    let html = '<div class="card pad2 mb"><div class="row between wrap mb"><div><h2>My leave · ' + y + '</h2><div class="small muted">Paid vacation days for this year' + (me.startDate && me.startDate.slice(0, 4) === String(y) ? ', counted from your start date' : '') + '.</div></div><button class="btn pri" data-a="lvNew">' + ic('plus') + 'Ask for leave</button></div>' +
      statChips([['Days left', b.left, b.left < 0 ? 'bad' : 'ok'], ['Taken', b.taken], ['Waiting', b.pending, b.pending ? 'warn' : ''], ['Per year', b.entitled]]) +
      (mine.length ? '<div class="mt">' + lvTable('lvMine', mine, false) + '</div>' : '') + '</div>';
    const ahead = K.raw.leaves.filter((l) => l.status === 'approved' && (l.to || l.from) >= todayStr() && l.from <= KC.addDays(todayStr(), 30) && l.staffId !== sid).sort((a, c) => a.from.localeCompare(c.from));
    if (can('hr')) {
      const wait = K.raw.leaves.filter((l) => l.status === 'requested').sort((a, c) => a.from.localeCompare(c.from));
      html += '<div class="row wrap between mb"><h2>Requests to answer</h2><button class="btn" data-a="lvNew" data-hr="1">' + ic('plus') + 'Record leave for someone</button></div>' +
        (wait.length ? '<div class="col mb2">' + wait.map((l) => { const f = staffFile(l.staffId) || { id: l.staffId }; const bb = KC.leaveBalance(K.raw, f, Number(l.from.slice(0, 4)), S()); const clash = K.raw.leaves.filter((o) => o.id !== l.id && o.staffId !== l.staffId && o.status === 'approved' && o.from <= (l.to || l.from) && (o.to || o.from) >= l.from);
          return '<div class="card pad lv-req"><div class="grow"><div class="b">' + esc(l.staffName || staffName(l.staffId)) + ' · ' + esc(leaveType(l.type)) + '</div><div class="small">' + lvWhen(l) + ' · <b>' + lvDays(l) + ' working day' + (lvDays(l) === 1 ? '' : 's') + '</b></div>' +
            (l.type === 'vacation' ? '<div class="tiny muted">Vacation left after this: ' + (bb.left) + ' day(s)</div>' : '') + (l.reason ? '<div class="tiny muted">“' + esc(l.reason) + '”</div>' : '') + (clash.length ? '<div class="tiny late-t">Also off then: ' + esc(clash.map((o) => o.staffName || staffName(o.staffId)).join(', ')) + '</div>' : '') + '</div>' +
            '<div class="row"><button class="btn" data-a="lvDecide" data-id="' + l.id + '" data-v="rejected">Decline</button><button class="btn pri" data-a="lvDecide" data-id="' + l.id + '" data-v="approved">' + ic('check') + 'Approve</button></div></div>'; }).join('') + '</div>' : '<div class="card pad mb2 muted small">No requests waiting.</div>');
      html += '<h2 class="mb">Who is off in the next 30 days</h2>' + (ahead.length ? lvTable('lvAhead', ahead, true) : '<div class="card pad muted small mb2">Nobody.</div>');
      const rows = roster().map((f) => ({ f, b: KC.leaveBalance(K.raw, f, y, S()) }));
      html += '<h2 class="mb mt2">Vacation balances · ' + y + '</h2>' + dataTable({ id: 'lvBal', rows, noun: 'person', cols: [
        { k: 'n', label: 'Name', core: true, v: (r) => r.f.name }, { k: 'e', label: 'Per year', core: true, num: true, v: (r) => r.b.entitled },
        { k: 't', label: 'Taken', core: true, num: true, v: (r) => r.b.taken }, { k: 'p', label: 'Waiting', num: true, v: (r) => r.b.pending },
        { k: 'l', label: 'Left', core: true, num: true, v: (r) => r.b.left, html: (r) => '<b class="' + (r.b.left < 0 ? 'bad-t' : '') + '">' + r.b.left + '</b>' }] }) +
        '<h2 class="mb mt2">All leave</h2>' + lvTable('lvAll', K.raw.leaves.slice().sort((a, c) => c.from.localeCompare(a.from)), true);
    } else if (ahead.length) html += '<h2 class="mb">Colleagues off in the next 30 days</h2>' + lvTable('lvAhead', ahead, true);
    return html;
  },
};
function lvTable(id, rows, withName) {
  return dataTable({ id, rows, noun: 'leave', empty: 'No leave.', rowAttr: (l) => ' data-a="lvOpen" data-id="' + l.id + '"', cols: [
    withName && { k: 'n', label: 'Who', core: true, v: (l) => l.staffName || staffName(l.staffId) },
    { k: 'ty', label: 'Type', core: true, v: (l) => leaveType(l.type) },
    { k: 'w', label: 'When', core: true, v: (l) => l.from, html: (l) => lvWhen(l) },
    { k: 'd', label: 'Days', core: true, num: true, v: (l) => lvDays(l) },
    { k: 's', label: 'Status', core: true, v: (l) => l.status, html: (l) => lvBadge(l.status) },
    { k: 'by', label: 'Answered by', v: (l) => l.decidedBy || '', cls: 'mut' },
  ] });
}
A.lvNew = (el) => lvSheet(null, el && el.dataset.hr === '1');
A.lvOpen = (el) => lvSheet(byId('leaves', el.dataset.id), false);
function lvSheet(l, forOther) {
  const mine = !l ? !forOther : l.staffId === meStaffId();
  const editable = !l || (can('hr') ? ['requested', 'approved'].includes(l.status) : mine && l.status === 'requested');
  const sh = openSheet({ title: l ? (l.staffName || staffName(l.staffId)) + ' · ' + leaveType(l.type) : forOther ? 'Record leave' : 'Ask for leave', body: '',
    foot: (l && editable && (mine || can('hr')) ? '<button class="btn danger" id="lvCancel">' + (l.status === 'approved' ? 'Cancel leave' : 'Withdraw') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Close</button>' + (editable ? '<button class="btn pri grow" id="lvSave">' + (!l && !forOther && !can('hr') ? 'Send request' : 'Save') + '</button>' : '') });
  const v0 = l || { type: 'vacation', from: todayStr(), to: todayStr(), staffId: forOther ? '' : meStaffId() };
  const dis = editable ? '' : ' disabled';
  setSheetBody(sh, '<div class="col">' + (l ? '<div class="row between">' + lvBadge(l.status) + (l.decidedBy ? '<span class="tiny muted">by ' + esc(l.decidedBy) + ' · ' + esc(fmtDT(l.decidedAt)) + '</span>' : '') + '</div>' : '') +
    (forOther ? field('Who', sel('lvWho', [['', 'Choose…']].concat(roster().map((f) => [f.id, f.name])), '')) : '') +
    field('Type', sel('lvType', KC.LEAVE_TYPES.map(([k, lbl]) => [k, lbl]), v0.type, dis)) +
    '<div class="grid2">' + field('First day', '<input type="date" class="inp" name="lvFrom" value="' + esc(v0.from) + '"' + dis + '>') + field('Last day', '<input type="date" class="inp" name="lvTo" value="' + esc(v0.to || v0.from) + '"' + dis + '>') + '</div>' +
    '<label class="toggle" id="lvHalfRow"><input type="checkbox" name="lvHalf"' + (v0.half ? ' checked' : '') + dis + '>Half day</label>' +
    field('Reason (optional)', inp('lvReason', v0.reason || '', 'placeholder="e.g. family event, medical"' + dis)) +
    '<div class="card pad small" id="lvInfo"></div></div>');
  const info = () => {
    const v = formVals(sh); const half = v.lvFrom && v.lvFrom === v.lvTo; $('#lvHalfRow', sh).classList.toggle('hide', !half);
    const who = forOther ? v.lvWho : v0.staffId; const f = staffFile(who) || { id: who };
    const draft = { id: l ? l.id : '_new', staffId: who, from: v.lvFrom, to: v.lvTo || v.lvFrom, half: half && v.lvHalf, type: v.lvType };
    const n = v.lvFrom ? lvDays(draft) : 0; const bb = who ? KC.leaveBalance(Object.assign({}, K.raw, { leaves: K.raw.leaves.filter((x) => !l || x.id !== l.id) }), f, Number((v.lvFrom || todayStr()).slice(0, 4)), S()) : null;
    const ov = who && v.lvFrom ? KC.leaveOverlaps(K.raw, draft) : [];
    $('#lvInfo', sh).innerHTML = '<div class="row between"><span>Working days</span><b>' + n + '</b></div>' + (bb && v.lvType === 'vacation' ? '<div class="row between"><span>Vacation left after</span><b class="' + (bb.left - n < 0 ? 'bad-t' : '') + '">' + (bb.left - n) + '</b></div>' : '') + (!KC.leavePaid(v.lvType) ? '<div class="tiny muted mt">Unpaid: deducted from a monthly salary.</div>' : '') + (ov.length ? '<div class="tiny bad-t mt">Overlaps leave already booked (' + esc(ov.map(lvWhen).join(', ')) + ').</div>' : '');
    return { draft, n, ov, bb };
  };
  sh.addEventListener('input', info); sh.addEventListener('change', info); info();
  if ($('#lvSave', sh)) $('#lvSave', sh).onclick = async () => {
    const v = formVals(sh); const { draft, n, ov, bb } = info();
    if (!draft.staffId) return toast('Choose who', true);
    if (!v.lvFrom || draft.to < draft.from) return toast('Check the dates', true);
    if (!n) return toast('These days are not working days', true);
    if (ov.length) return toast('This overlaps leave already booked', true);
    if (v.lvType === 'vacation' && bb && bb.left - n < 0 && !(await confirmBox('This is ' + (n - bb.left) + ' day(s) more than the vacation left. Continue?', 'Continue'))) return;
    const f = staffFile(draft.staffId) || {};
    const hrSaves = can('hr');
    const doc = Object.assign({}, l || { id: uid('lv_'), requestedAt: nowIso(), requestedBy: K.me.name || '' }, { staffId: draft.staffId, staffName: f.name || staffName(draft.staffId), type: v.lvType, from: draft.from, to: draft.to, half: !!draft.half, reason: v.lvReason, status: l ? l.status : hrSaves ? 'approved' : 'requested' });
    if (!l && hrSaves) { doc.decidedBy = K.me.name || 'Manager'; doc.decidedAt = nowIso(); }
    if (await save('leaves', doc)) { closeSheet(); scheduleRender(); toast(doc.status === 'approved' ? 'Leave saved' : 'Request sent — your manager will answer'); }
  };
  if ($('#lvCancel', sh)) $('#lvCancel', sh).onclick = async () => { if (await confirmBox(l.status === 'approved' ? 'Cancel this approved leave?' : 'Withdraw this request?', 'Yes', true)) { if (await save('leaves', Object.assign({}, l, { status: 'cancelled' }))) { closeSheet(); scheduleRender(); } } };
}
A.lvDecide = async (el) => {
  const l = byId('leaves', el.dataset.id); const v = el.dataset.v;
  if (v === 'rejected' && !(await confirmBox('Decline ' + (l.staffName || 'this') + "'s leave (" + lvWhen(l) + ')?', 'Decline', true))) return;
  if (await save('leaves', Object.assign({}, l, { status: v, decidedBy: K.me.name || 'Manager', decidedAt: nowIso() }))) { toast(v === 'approved' ? 'Leave approved' : 'Leave declined'); scheduleRender(); }
};

/* ================= EMPLOYEE FILES ================= */
const payLabel = (p) => p && num(p.rate) ? F(p.rate) + ' / ' + ({ monthly: 'month', weekly: 'week', daily: 'day', hourly: 'hour' }[p.type || 'monthly']) + (['daily', 'hourly'].includes(p.type) && KC.payEvery(p) === 'week' ? ' · paid weekly' : '') : '';
/** a pay period's name: 'November 2026', or 'week 23 Nov – 29 Nov 2026' */
const periodLabel = (p) => (KC.isWeekKey(p) ? 'week ' + fmtDate(p).replace(/ \d{4}$/, '') + ' – ' + fmtDate(KC.addDays(p, 6)) : monthLabel(p));
const thisWeek = () => KC.weekOf(todayStr());
const canFile = () => can('hr') || can('payroll'); // may see and keep employee files
/** everyone who works here: files, plus every login (also the ones switched off) */
function allPeople() {
  const rows = roster(true).map((f) => Object.assign({}, f, { u: loginOf(f) }));
  loginList().forEach((u) => { if (!rows.some((f) => f.userId === u.id)) rows.push({ id: KC.staffIdOf(u.id), name: u.name || 'Team member', userId: u.id, locationId: u.locationId || 'main', _new: true, u }); });
  return rows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}
const roleName = (u) => (ROLES_NOW()[u.role] || {}).label || u.role || '';
VIEWS.employees = {
  render() {
    const T = canTeam(); const at = K._usersAt; if (T) loadLogins().then(() => { if (K._usersAt !== at && K.route === 'employees') scheduleRender(); });
    const leftOn = (f) => f.active === false && f.u && f.u.active !== false && f.u.role !== 'owner'; // left, but can still log in
    const st = (f) => leftOn(f) ? 'left-on' : f.active === false ? 'left' : f.u && f.u.active === false ? 'off' : f._new && canFile() && !T ? 'new' : 'ok';
    const rows = allPeople().filter((f) => K.ui.empAll || f.active !== false || leftOn(f));
    return requestList() +
      '<div class="row wrap between mb"><div class="row wrap">' + (canFile() || (T && K.info.mode === 'saas') ? '<button class="btn pri" data-a="empNew">' + ic('plus') + 'Add an employee</button>' : '') + (T && K.info.mode === 'saas' && ridersOn() ? '<button class="btn" data-a="empNew" data-role="rider">' + ic('truck') + 'Add a rider</button>' : '') + '</div><label class="toggle"><input type="checkbox" data-c="empAll"' + (K.ui.empAll ? ' checked' : '') + '>Show people who left</label></div>' +
      (T && K._usersErr ? '<div class="alert warn mb">' + esc(K._usersErr) + '</div>' : '') +
      '<p class="hint mb">' + (T ? 'Everyone who works here. Open a person to change their login and role' + (canFile() ? ', job, shift' + (can('payroll') ? ', pay' : '') + ' and leave days' : '') + '.' : 'Everyone with a login is listed automatically. Open a person to set their start date' + (can('payroll') ? ', pay' : '') + ' and leave days.') + '</p>' +
      dataTable({ id: 'empList', rows, noun: 'employee', empty: 'No employees yet.', rowAttr: (f) => ' data-a="empOpen" data-id="' + f.id + '"', rowClass: (f) => f.active === false || (f.u && f.u.active === false) ? 'cx' : '', cols: [
        { k: 'n', label: 'Name', core: true, v: (f) => f.name, html: (f) => '<b>' + esc(f.name) + '</b>' + (f.userId === K.me.id ? ' <span class="mut">(you)</span>' : '') },
        canFile() && { k: 't', label: 'Job', core: true, v: (f) => f.title || '', cls: 'mut' },
        T && { k: 'role', label: 'Role', core: true, v: (f) => f.u ? roleName(f.u) : '', html: (f) => f.u ? esc(roleName(f.u)) : f.userId ? dtNil : '<span class="mut">No login</span>' },
        T ? { k: 'l', label: 'Login', core: true, v: (f) => (f.u && (f.u.login || f.u.email)) || '', cls: 'mut' } : { k: 'l', label: 'Login', v: (f) => f.userId ? 'Yes' : 'No', cls: 'mut' },
        T && { k: 'email', label: 'Email', v: (f) => (f.u && f.u.email && f.u.email !== f.u.login ? f.u.email : ''), cls: 'mut' },
        T && { k: 'perms', label: 'Permissions', v: (f) => !f.u ? '' : f.u.role === 'owner' ? 'Full access' : f.u.role === 'rider' ? 'Own deliveries only' : permSummary(f.u) },
        T && { k: 'custom', label: 'Custom rights', v: (f) => f.u && f.u.perms && Object.keys(f.u.perms).length ? 'Yes' : '' },
        allLocs().length > 1 && { k: 'b', label: 'Branch', core: true, v: (f) => locName((f.u && f.u.locationId) || f.locationId) },
        canFile() && { k: 's', label: 'Started', v: (f) => f.startDate || '', html: (f) => f.startDate ? fmtDate(f.startDate) : '—' },
        can('payroll') && { k: 'p', label: 'Pay', core: true, v: (f) => num((f.pay || {}).rate), html: (f) => payLabel(f.pay) || '<span class="badge warn">Not set</span>' },
        T && { k: 'seen', label: 'Last seen', v: (f) => (f.u && f.u.last_login_at) || '', html: (f) => f.u && f.u.last_login_at ? esc(fmtDT(f.u.last_login_at)) : dtNil },
        { k: 'st', label: 'Status', core: true, v: st, html: (f) => ({ 'left-on': '<span class="badge bad">Left, can still log in</span>', left: '<span class="badge">Left</span>', off: '<span class="badge bad">Login off</span>', new: '<span class="badge">No file yet</span>', ok: '<span class="badge ok">Active</span>' }[st(f)]) },
      ] }) + (T ? roleTable() : '');
  },
};
CH.empAll = (el) => { K.ui.empAll = el.checked; render(true); };
A.empNew = (el) => empSheet({ id: uid('st_'), _new: true, _manual: true, locationId: K.loc, active: true }, { role: el && el.dataset && el.dataset.role });
A.empOpen = async (el) => { const id = el.dataset.id; if (canTeam() && !K._users) await loadLogins(); const f = allPeople().find((x) => x.id === id); if (f) empSheet(f, { file: K.route !== 'employees' }); };
/** The one window for a person: who they are, their login and role, and their employee file (job, pay, shift, leave).
 *  o.role: role of a new person; o.request: someone asking for access; o.file: open on the file part. */
function empSheet(f0, o = {}) {
  const f = Object.assign({}, f0); delete f.u; const p = Object.assign({ type: 'monthly', rate: '', overtime: false }, f.pay || {}); const R = KC.staffRules(S());
  const isNew = !!(f._new && f._manual); const u = o.request ? { id: o.request.id, name: o.request.name, role: 'sales' } : loginOf(f); const file = canFile();
  const newLogin = isNew && canTeam() && K.info.mode === 'saas'; const locked = !!u && !o.request && loginLocked(u); const edits = newLogin || (!!u && !locked); // may this person set the login?
  const canDel = !!u && !o.request && !locked && K.info.mode !== 'saas';
  const sh = openSheet({ title: o.request ? 'Approve ' + (o.request.name || 'person') : isNew ? (o.role === 'rider' ? 'Add a rider' : 'Add an employee') : f.name || 'Employee', body: '', foot: (canDel ? '<button class="btn danger" id="mRm">' + ic('trash') + '</button>' : '') + '<button class="btn grow" data-a="sheetClose">Cancel</button><button class="btn pri grow" id="empSave">Save</button>' });
  const rateLbl = (t) => ({ monthly: 'Monthly salary', weekly: 'Pay per week', daily: 'Pay per day worked', hourly: 'Pay per hour worked' }[t]) + ' (' + baseSym() + ')';
  const everyHtml = (t) => (['daily', 'hourly'].includes(t) ? field('Paid every', sel('pEvery', [['month', 'Month'], ['week', 'Week (Monday – Sunday)']], KC.payEvery(Object.assign({}, p, { type: t })))) : '<div class="hint" style="align-self:end">' + (t === 'weekly' ? 'Paid every week, Monday – Sunday.' : 'Paid every month.') + '</div>');
  const loc0 = (edits && u && u.locationId) || f.locationId || 'main'; const nameOff = !!f.userId && !edits;
  const fileHtml = () => '<div class="grid2">' + field('Job / title', inp('eTitle', f.title || '', 'placeholder="e.g. Cashier, Driver, Warehouse"')) + field('Start date', '<input type="date" class="inp" name="eStart" value="' + esc(f.startDate || '') + '">') + '</div>' +
    (can('payroll') ? '<div class="card pad"><h3 class="mb">Pay</h3><div class="grid2">' + field('Paid by', sel('pType', KC.PAY_TYPES, p.type, 'id="pType"')) + field('<span id="pRateL">' + rateLbl(p.type) + '</span>', inp('pRate', p.rate || '', 'inputmode="numeric"')) + '</div>' +
      '<div class="grid2" id="pEveryW">' + everyHtml(p.type) + '<span></span></div>' +
      '<div class="grid2">' + field('Hours in a normal day', inp('pHours', p.hoursPerDay || '', 'inputmode="decimal" placeholder="' + R.hoursPerDay + '"')) + field('Overtime pay rate', inp('pOtRate', p.overtimeRate || '', 'inputmode="decimal" placeholder="× ' + R.overtimeRate + '"')) + '</div>' +
      '<label class="toggle"><input type="checkbox" name="pOt"' + (p.overtime ? ' checked' : '') + '>Pay overtime (hours beyond a normal day)</label></div>' : '') +
    (() => { const us = f.shift || {}; const days = Array.isArray(us.days) && us.days.length ? us.days.map(Number) : R.workWeek;
      return '<div class="card pad"><h3 class="mb">Usual shift</h3>' + field('Shift', sel('eShift', [['', 'Business working hours (' + R.workStart + '–' + R.workEnd + ')']].concat(KC.shiftsOf(S()).map((s) => [s.id, s.name + ' · ' + s.start + '–' + s.end])), us.id || '')) +
        '<div class="tiny muted mb">On these days</div><div class="row wrap">' + [1, 2, 3, 4, 5, 6, 0].map((i) => '<label class="toggle"><input type="checkbox" name="eSd' + i + '"' + (days.includes(i) ? ' checked' : '') + '>' + DOW_SHORT[i] + '</label>').join('') + '</div>' +
        '<div class="hint mt">Change single days in Attendance → Shifts &amp; rota.</div></div>'; })() +
    field('Paid vacation days per year', inp('eLeave', f.leavePerYear || '', 'inputmode="decimal" placeholder="' + R.leavePerYear + ' (business default)"')) +
    field('Notes', inp('eNotes', f.notes || ''));
  const loginHtml = newLogin ? '<label class="toggle"><input type="checkbox" name="eLogin" checked>Can log in to Aahsso</label><div class="col" id="eBox"></div><div class="tiny muted hide" id="eNoLog">No login — a manager records their time in Attendance.</div>'
    : edits ? '<h3>Login and role</h3><div class="col" id="eBox"></div>'
    : u ? '<div class="card pad small"><b>' + esc(roleName(u)) + '</b>' + (u.login ? ' · ' + esc(u.login) : '') + '<div class="tiny muted">' + (u.id === K.me.id ? 'This is you. Change your name, email and password in <a href="#profile">My profile</a>.' : u.role === 'owner' ? 'Only the owner can change their own login.' : 'Only the owner or an admin can change an admin.') + '</div></div>'
    : '<div class="tiny muted">' + (f.userId ? 'Has a login — clocks in from the app.' : 'No login — a manager records their time in Attendance.') + '</div>' + (!f.userId && !isNew && canTeam() && K.info.mode === 'saas' ? '<div class="tiny muted">To give them a login, add them as a new employee, then mark this one as no longer working here.</div>' : '');
  const sum = [f.title, can('payroll') ? payLabel(f.pay) : ''].filter(Boolean).join(' · ');
  const parts = ['Job', can('payroll') ? 'pay' : '', 'shift and leave'].filter(Boolean).join(', ');
  setSheetBody(sh, '<div class="col">' +
    '<div class="' + (file ? 'grid2' : '') + '">' + field('Name', inp('eName', f.name || '', nameOff ? 'disabled' : '')) + (file ? field('Phone', inp('ePhone', f.phone || '', 'inputmode="tel"')) : '') + '</div>' +
    (allLocs().length > 1 && (file || edits) ? field('Works at', sel('eLoc', allLocs().map((l) => [l.id, l.name]), loc0)) : '') + loginHtml +
    (file ? '<details class="card pad pf" id="eFile"' + (edits && !o.file ? '' : ' open') + '><summary><span class="b">' + parts + '</span><span class="hint">' + esc(sum || (isNew ? 'Optional' : '')) + '</span></summary><div class="col">' + fileHtml() + '</div></details>' : '') +
    (file && !isNew && !o.request ? '<label class="toggle"><input type="checkbox" name="eActive"' + (f.active === false ? '' : ' checked') + '>Still works here</label>' + (edits ? '<div class="tiny muted" style="margin-top:-4px">Switch it off when they leave: their login stops too.</div>' : '') : '') + '</div>');
  const box = $('#eBox', sh) ? loginBox($('#eBox', sh), u || { role: o.role }) : null;
  const withLogin = $('[name=eLogin]', sh); if (withLogin) withLogin.onchange = () => { $('#eBox', sh).classList.toggle('hide', !withLogin.checked); $('#eNoLog', sh).classList.toggle('hide', withLogin.checked); if (!withLogin.checked && $('#eFile', sh)) $('#eFile', sh).open = true; };
  if (withLogin && !file) withLogin.closest('label').classList.add('hide'); // only logins to manage here: nothing to add without one
  if (!isNew && box && $('[name=eActive]', sh)) $('[name=eActive]', sh).onchange = (e) => { const c = $('[name=mActive]', sh); if (c) c.checked = e.target.checked; };
  if ($('#pType', sh)) $('#pType', sh).onchange = (e) => { $('#pRateL', sh).textContent = rateLbl(e.target.value); $('#pEveryW', sh).innerHTML = everyHtml(e.target.value) + '<span></span>'; };
  if (canDel) $('#mRm', sh).onclick = async () => { if (await confirmBox('Remove ' + (u.name || 'this person') + ' from the team?', 'Remove', true)) { await remove('members', u.id); closeSheet(); scheduleRender(); } };
  const btn = $('#empSave', sh);
  btn.onclick = async () => {
    const v = formVals(sh); const name = nameOff ? f.name : v.eName; const loc = v.eLoc || loc0;
    if (!name) return toast('Type a name', true);
    const sdays = [0, 1, 2, 3, 4, 5, 6].filter((i) => v['eSd' + i]);
    if (file && v.eShift && !sdays.length) return toast('Choose the days of their usual shift', true);
    const useLogin = !!box && (!withLogin || withLogin.checked); let m = null;
    if (useLogin) { m = box.read(); if (!m) return; if (v.eActive === false) { m.same = m.same && !m.active; m.active = false; } }
    btn.disabled = true;
    try {
      if (m && (!m.same || name !== (u.name || '') || loc !== (u.locationId || 'main'))) { // the login first: when it is refused, nothing else changes
        const id = await saveLogin(u || {}, Object.assign({}, m, { name, locationId: loc })); if (!id) return;
        if (isNew) { f.id = KC.staffIdOf(id); f.userId = id; }
        if (K.info.mode === 'saas') { loadPeople(true); await loadLogins(true); }
      } else if (m) toast('Saved');
      if (file) {
        const doc = Object.assign({}, f, { name, title: v.eTitle, phone: v.ePhone, startDate: v.eStart, locationId: loc, leavePerYear: v.eLeave === '' ? null : num(v.eLeave), notes: v.eNotes, active: v.eActive === undefined ? true : v.eActive });
        if (can('payroll')) doc.pay = { type: v.pType, every: v.pType === 'weekly' ? 'week' : v.pType === 'monthly' ? 'month' : v.pEvery || 'month', rate: num(v.pRate), hoursPerDay: v.pHours === '' ? null : num(v.pHours), overtime: !!v.pOt, overtimeRate: v.pOtRate === '' ? null : num(v.pOtRate.replace(/[^\d.]/g, '')) };
        doc.shift = v.eShift ? { id: v.eShift, days: sdays } : null;
        delete doc._new; delete doc._manual;
        const ok = await save('staff', doc); if (!ok && !(isNew && m)) return; // a login already made is not made twice: the rest can be typed again from the list
        if (ok && !m) toast('Saved');
      }
      closeSheet(); scheduleRender();
    } finally { btn.disabled = false; }
  };
}

/* ================= PAYROLL ================= */
const slipId = (m, sid) => 'ps_' + m + '_' + sid;
const payOpts = (slip) => Object.assign({ deductAbsences: false, deductShortages: true, extra: { earnings: [], deductions: [] } }, (slip && slip.opts) || {});
function slipFor(f, m) { const saved = byId('payroll', slipId(m, f.id)); if (saved && saved.status === 'paid') return saved; return Object.assign({}, KC.payslipDraft(K.raw, f, m, S(), payOpts(saved), nowIso()), saved ? { status: saved.status, opts: saved.opts } : { status: '' }); }
const slipBadge = (s) => s.status === 'paid' ? '<span class="badge ok">Paid ' + esc(fmtDate(String(s.paidAt).slice(0, 10))) + '</span>' : s.status === 'draft' ? '<span class="badge info">Draft</span>' : '<span class="badge">Not saved</span>';
VIEWS.payroll = {
  render() {
    if (!can('payroll')) return myPay();
    const all = roster(); const paid0 = all.filter((f) => !f._new && num((f.pay || {}).rate) > 0); const noPay = all.filter((f) => !paid0.includes(f));
    const anyWeekly = paid0.some((f) => KC.payEvery(f.pay) === 'week'), anyMonthly = paid0.some((f) => KC.payEvery(f.pay) !== 'week');
    const wk = anyWeekly && (K.ui.payEvery === 'week' || !anyMonthly); const m = wk ? K.ui.payWeek || thisWeek() : K.ui.payMonth || monthStr();
    const withPay = paid0.filter((f) => (KC.payEvery(f.pay) === 'week') === wk);
    const rows = withPay.map((f) => ({ f, s: slipFor(f, m) }));
    const adv = K.raw.payroll.filter((p) => p.type === 'advance' && p.status !== 'cancelled' && (wk ? p.deductWeek === m || (!p.deductWeek && KC.inPeriod(p.date, m) && withPay.some((f) => f.id === p.staffId)) : !p.deductWeek && (p.deductMonth || String(p.date).slice(0, 7)) === m));
    const weeks = Array.from({ length: 26 }, (_, i) => KC.addDays(thisWeek(), -7 * i));
    const net = rows.reduce((a, r) => a + r.s.net, 0), paid = rows.filter((r) => r.s.status === 'paid');
    let html = (anyWeekly && anyMonthly ? '<div class="seg mb">' + [['month', 'Monthly pay'], ['week', 'Weekly pay']].map(([k, l]) => '<button class="' + ((k === 'week') === wk ? 'on' : '') + '" data-a="payEvery" data-v="' + k + '">' + l + '</button>').join('') + '</div>' : '') +
      '<div class="row wrap between mb"><div class="row wrap">' + (wk ? '<select class="inp" style="width:auto" data-c="payWeek" aria-label="Week">' + (weeks.includes(m) ? weeks : [m].concat(weeks)).map((w) => '<option value="' + w + '"' + (w === m ? ' selected' : '') + '>' + esc((w === thisWeek() ? 'This week · ' : '') + periodLabel(w)) + '</option>').join('') + '</select>' : '<input type="month" class="inp" style="width:auto" value="' + m + '" data-c="payMonth">') + '<button class="btn" data-a="advNew">' + ic('wallet') + 'Give an advance</button>' + (rows.length && can('export') ? '<button class="btn" data-a="payXlsx">' + ic('dl') + 'Excel</button>' : '') + '</div></div>' +
      statChips([['To pay for ' + periodLabel(m), F(net)], ['Paid', paid.length + ' / ' + rows.length, paid.length === rows.length && rows.length ? 'ok' : ''], ['Advances ' + (wk ? 'this week' : 'this month'), F(adv.reduce((a, p) => a + num(p.amount), 0))]]);
    html += '<div class="mt mb">' + dataTable({ id: 'payList', rows, noun: 'payslip', empty: 'Set each person\'s pay in <a href="#employees">Employees</a> to start.', rowAttr: (r) => ' data-a="slipOpen" data-id="' + r.f.id + '"',
      cols: [
        { k: 'n', label: 'Name', core: true, v: (r) => r.f.name },
        { k: 'p', label: 'Pay', v: (r) => r.s.rate, html: (r) => payLabel(r.f.pay) },
        { k: 'w', label: 'Worked', core: true, v: (r) => r.s.stats.worked, html: (r) => r.s.payType === 'hourly' ? r.s.stats.hours + ' h' : r.s.stats.worked + ' / ' + r.s.stats.scheduled + ' days' },
        { k: 'g', label: 'Gross', money: true, v: (r) => r.s.gross },
        { k: 'd', label: 'Deductions', money: true, v: (r) => r.s.deductionsTotal },
        { k: 'net', label: 'Net pay', core: true, money: true, v: (r) => r.s.net, total: (rs) => fmt(rs.reduce((a, r) => a + r.s.net, 0)) },
        { k: 's', label: 'Status', core: true, v: (r) => r.s.status || 'z', html: (r) => slipBadge(r.s) },
      ] }) + '</div>';
    if (noPay.length) html += '<p class="hint">No pay set yet for: ' + noPay.map((f) => '<a href="#" data-a="empOpen" data-id="' + f.id + '">' + esc(f.name) + '</a>').join(', ') + '.</p>';
    if (adv.length) html += '<h2 class="mb mt2">Advances deducted for ' + periodLabel(m) + '</h2>' + dataTable({ id: 'advList', rows: adv, noun: 'advance', rowAttr: (p) => ' data-a="advOpen" data-id="' + p.id + '"', cols: [
      { k: 'n', label: 'Who', core: true, v: (p) => p.staffName || staffName(p.staffId) }, { k: 'd', label: 'Given', core: true, v: (p) => p.date, html: (p) => fmtDate(p.date) },
      { k: 'a', label: 'Amount', core: true, money: true, v: (p) => num(p.amount) }, { k: 'm', label: 'Paid by', v: (p) => p.method || '' }, { k: 'no', label: 'Note', v: (p) => p.note || '', cls: 'mut' }] });
    return html;
  },
};
CH.payMonth = (el) => { K.ui.payMonth = el.value || monthStr(); render(true); };
CH.payWeek = (el) => { K.ui.payWeek = el.value || thisWeek(); render(true); };
A.payEvery = (el) => { K.ui.payEvery = el.dataset.v; render(true); };
/** the period being looked at in Payroll, for this person: the week or the month */
const payPeriodFor = (f) => (KC.payEvery(f.pay) === 'week' ? K.ui.payWeek || thisWeek() : K.ui.payMonth || monthStr());
function myPay() {
  const sid = meStaffId();
  const slips = K.raw.payroll.filter((p) => p.staffId === sid && p.type !== 'advance' && p.status === 'paid').sort((a, b) => b.month.localeCompare(a.month));
  const adv = K.raw.payroll.filter((p) => p.staffId === sid && p.type === 'advance' && p.status !== 'cancelled').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  return '<h2 class="mb">My payslips</h2>' + dataTable({ id: 'mySlips', rows: slips, noun: 'payslip', empty: 'No payslips yet.', rowAttr: (p) => ' data-a="payView" data-id="' + p.id + '"', cols: [
    { k: 'm', label: 'Period', core: true, v: (p) => p.month, html: (p) => periodLabel(p.month) }, { k: 'g', label: 'Gross', money: true, v: (p) => p.gross },
    { k: 'd', label: 'Deductions', money: true, v: (p) => p.deductionsTotal }, { k: 'n', label: 'Net pay', core: true, money: true, v: (p) => p.net }, { k: 'p', label: 'Paid', core: true, v: (p) => p.paidAt, html: (p) => fmtDate(String(p.paidAt).slice(0, 10)) }] }) +
    (adv.length ? '<h2 class="mb mt2">My advances</h2>' + dataTable({ id: 'myAdv', rows: adv, noun: 'advance', cols: [{ k: 'd', label: 'Given', core: true, v: (p) => p.date, html: (p) => fmtDate(p.date) }, { k: 'a', label: 'Amount', core: true, money: true, v: (p) => num(p.amount) }, { k: 'm', label: 'Taken from pay of', core: true, v: (p) => periodLabel(p.deductWeek || p.deductMonth || p.date.slice(0, 7)) }] }) : '');
}
A.payView = (el) => slipSheet(byId('payroll', el.dataset.id), true);
/* (not "payOpen": that name opens a plan payment in Billing, which loads later and took over this one) */
A.slipOpen = (el) => { const f = staffFile(el.dataset.id); const m = payPeriodFor(f); const saved = byId('payroll', slipId(m, f.id)); slipSheet(saved && saved.status === 'paid' ? saved : null, false, f, m); };
function slipLines(list, cls) { return list.map((x) => '<div class="row between cl ' + (cls || '') + '"><span>' + esc(x.label) + '</span><span class="money">' + fmt(x.amount) + '</span></div>').join(''); }
function slipSheet(paid, readOnly, f, m) {
  if (paid) {
    const sh = openSheet({ title: 'Payslip · ' + (paid.staffName || staffName(paid.staffId)) + ' · ' + periodLabel(paid.month), body: slipSummary(paid) + '<div class="alert info mt">Paid on ' + esc(fmtDate(String(paid.paidAt).slice(0, 10))) + (paid.payMethod ? ' by ' + esc(paid.payMethod) : '') + (paid.paidBy ? ' · ' + esc(paid.paidBy) : '') + '</div>',
      foot: (!readOnly && can('payroll') ? '<button class="btn" id="psUndo">Undo payment</button>' : '') + '<button class="btn grow" data-a="sheetClose">Close</button><button class="btn pri grow" id="psPdf">' + ic('dl') + 'PDF</button>' });
    $('#psPdf', sh).onclick = () => payslipPDF(paid);
    if ($('#psUndo', sh)) $('#psUndo', sh).onclick = async () => {
      if (!(await confirmBox('Undo this payment? The salary expense is removed and the payslip goes back to draft.', 'Undo payment', true))) return;
      if (paid.expenseId && byId('expenses', paid.expenseId)) await remove('expenses', paid.expenseId);
      if (await save('payroll', Object.assign({}, paid, { status: 'draft', paidAt: null, expenseId: null }))) { closeSheet(); scheduleRender(); toast('Payment undone'); }
    };
    return;
  }
  const saved = byId('payroll', slipId(m, f.id)); const o = payOpts(saved);
  const extra = { earnings: (o.extra.earnings || []).slice(), deductions: (o.extra.deductions || []).slice() };
  const sh = openSheet({ title: 'Pay · ' + f.name + ' · ' + periodLabel(m), wide: true, body: '',
    foot: '<button class="btn" id="psDraft">Save draft</button><button class="btn grow" id="psPdf">' + ic('dl') + 'PDF</button><button class="btn pri grow" id="psPay">' + ic('check') + 'Mark as paid</button>' });
  const calc = () => KC.payslipDraft(K.raw, f, m, S(), { deductAbsences: o.deductAbsences, deductShortages: o.deductShortages, extra }, nowIso());
  const exRows = (k) => extra[k].map((x, i) => '<div class="ps-ex"><input class="inp" data-ex="' + k + '" data-i="' + i + '" data-f="label" value="' + esc(x.label || '') + '" placeholder="' + (k === 'earnings' ? 'Bonus, commission, transport…' : 'Loan, damage, other…') + '"><input class="inp price-in" inputmode="numeric" data-ex="' + k + '" data-i="' + i + '" data-f="amount" value="' + esc(x.amount || '') + '"><button type="button" class="btn ghost sm" data-exrm="' + k + '" data-i="' + i + '">' + ic('x', 'sm') + '</button></div>').join('');
  const draw = () => {
    const p = calc(); const x = p.stats;
    setSheetBody(sh, statChips([['Worked', p.payType === 'hourly' ? x.hours + ' h' : x.worked + ' / ' + x.scheduled + ' days'], ['Late', x.late, x.late ? 'warn' : ''], ['Absent', x.tracked ? x.absent : '—', x.absent && x.tracked ? 'bad' : ''], ['Leave', x.paidLeave + x.unpaidLeave + ' days'], ['Overtime', x.overtimeH + ' h']]) +
      (!x.tracked ? '<div class="alert mt small">No clock-ins this ' + (KC.isWeekKey(m) ? 'week' : 'month') + '  — days worked and absences can\'t be counted from Attendance.</div>' : '') +
      '<div class="ps-grid mt"><div class="card pad"><h3 class="mb">Earnings</h3>' + slipLines(p.earnings.filter((e) => e.auto)) + '<div class="ps-exs" id="exE">' + exRows('earnings') + '</div><button type="button" class="btn sm mt" data-exadd="earnings">' + ic('plus', 'sm') + 'Bonus or other pay</button><div class="row between b cl mt"><span>Gross</span><span class="money">' + fmt(p.gross) + '</span></div></div>' +
      '<div class="card pad"><h3 class="mb">Deductions</h3>' + (p.deductions.filter((e) => e.auto).length ? slipLines(p.deductions.filter((e) => e.auto)) : '<div class="muted small">None</div>') + '<div class="ps-exs">' + exRows('deductions') + '</div><button type="button" class="btn sm mt" data-exadd="deductions">' + ic('plus', 'sm') + 'Other deduction</button>' +
      (['monthly', 'weekly'].includes(p.payType) && x.absent && x.tracked ? '<label class="toggle mt"><input type="checkbox" id="psAbs"' + (o.deductAbsences ? ' checked' : '') + '>Deduct ' + x.absent + ' absent day' + (x.absent === 1 ? '' : 's') + ' (' + F(x.absent * p.dayRate) + ')</label>' : '') +
      (f.userId ? '<label class="toggle"><input type="checkbox" id="psShort"' + (o.deductShortages ? ' checked' : '') + '>Deduct confirmed cash and stock shortages</label>' : '') +
      '<div class="row between b cl mt"><span>Total deductions</span><span class="money">' + fmt(p.deductionsTotal) + '</span></div></div></div>' +
      '<div class="card pad mt ps-net"><div class="row between"><span class="b">Net pay</span><b class="money big">' + F(p.net) + '</b></div></div>' +
      '<div class="grid2 mt">' + field('Paid by', sel('psMethod', ['Cash', 'MTN MoMo', 'Orange Money', 'Bank transfer'], (saved && saved.payMethod) || 'Cash')) + field('Payment date', '<input type="date" class="inp" name="psDate" value="' + todayStr() + '">') + '</div>');
  };
  draw();
  sh.addEventListener('change', (e) => {
    if (e.target.id === 'psAbs') { o.deductAbsences = e.target.checked; draw(); }
    if (e.target.id === 'psShort') { o.deductShortages = e.target.checked; draw(); }
    if (e.target.dataset.ex) { const it = extra[e.target.dataset.ex][e.target.dataset.i]; it[e.target.dataset.f] = e.target.dataset.f === 'amount' ? num(e.target.value) : e.target.value; draw(); }
  });
  sh.addEventListener('click', (e) => {
    const a = e.target.closest('[data-exadd]'), r = e.target.closest('[data-exrm]');
    if (a) { extra[a.dataset.exadd].push({ label: '', amount: '' }); draw(); const ins = $$('[data-ex="' + a.dataset.exadd + '"][data-f="label"]', sh); if (ins.length) ins[ins.length - 1].focus(); }
    if (r) { extra[r.dataset.exrm].splice(Number(r.dataset.i), 1); draw(); }
  });
  const record = (status, v) => Object.assign({}, saved || {}, calc(), { id: slipId(m, f.id), type: 'slip', status, opts: { deductAbsences: o.deductAbsences, deductShortages: o.deductShortages, extra }, payMethod: v.psMethod, updatedBy: K.me.name || '' });
  $('#psDraft', sh).onclick = async () => { if (await save('payroll', record('draft', formVals(sh)))) { closeSheet(); scheduleRender(); toast('Draft saved'); } };
  $('#psPdf', sh).onclick = () => payslipPDF(record(saved ? saved.status : 'draft', formVals(sh)));
  $('#psPay', sh).onclick = async () => {
    const v = formVals(sh); const p = calc();
    if (!(await confirmBox('Pay ' + f.name + ' ' + F(p.net) + ' for ' + periodLabel(m) + ' by ' + v.psMethod + '? It is recorded as a salary expense.', 'Mark as paid'))) return;
    const expId = uid('e_');
    const ok = await save('expenses', { id: expId, date: v.psDate || todayStr(), category: 'Salaries & wages', amount: p.net, method: v.psMethod, description: 'Salary ' + periodLabel(m) + ' — ' + f.name, stage: 'general', locationId: f.locationId || K.loc, by: K.me.name || '', byId: K.me.id || '', payrollId: slipId(m, f.id) });
    if (!ok) return;
    if (await save('payroll', Object.assign(record('paid', v), { paidAt: (v.psDate || todayStr()) + 'T' + new Date().toTimeString().slice(0, 8), paidBy: K.me.name || '', expenseId: expId }))) { closeSheet(); scheduleRender(); toast('Paid — ' + F(p.net) + ' recorded as a salary expense'); }
  };
}
function slipSummary(p) {
  return '<div class="ps-grid"><div class="card pad"><h3 class="mb">Earnings</h3>' + slipLines(p.earnings) + '<div class="row between b cl mt"><span>Gross</span><span class="money">' + fmt(p.gross) + '</span></div></div>' +
    '<div class="card pad"><h3 class="mb">Deductions</h3>' + (p.deductions.length ? slipLines(p.deductions) : '<div class="muted small">None</div>') + '<div class="row between b cl mt"><span>Total</span><span class="money">' + fmt(p.deductionsTotal) + '</span></div></div></div>' +
    '<div class="card pad mt ps-net"><div class="row between"><span class="b">Net pay</span><b class="money big">' + F(p.net) + '</b></div></div>';
}
function payslipPDF(p) {
  if (!window.jspdf) return toast('PDF library still loading — try again', true);
  const st = S(); const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a5' }); const W = 148; let y = 14; const f = staffFile(p.staffId) || {};
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(st.businessName || 'Payslip', 12, y);
  doc.setFontSize(11); doc.text('PAYSLIP', W - 12, y, { align: 'right' }); y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); [st.address, st.phone].filter(Boolean).forEach((x) => { doc.text(String(x), 12, y); y += 4; });
  y += 3; doc.setDrawColor(200); doc.line(12, y, W - 12, y); y += 6;
  doc.setFontSize(9);
  const kv = (k, v, x) => { doc.setTextColor(120); doc.text(k, x, y); doc.setTextColor(20); doc.text(String(v || '—'), x + 26, y); };
  kv('Employee', p.staffName || f.name, 12); kv(KC.isWeekKey(p.month) ? 'Week' : 'Month', periodLabel(p.month).replace(/^week /, ''), 80); y += 5;
  kv('Job', f.title, 12); kv('Pay', ({ monthly: 'Monthly', weekly: 'Weekly', daily: 'Daily', hourly: 'Hourly' }[p.payType]) + ' · ' + fmt(p.rate), 80); y += 5;
  const x = p.stats || {}; kv('Worked', p.payType === 'hourly' ? x.hours + ' h' : (x.worked || 0) + ' of ' + (x.scheduled || 0) + ' days', 12); kv('Leave', (x.paidLeave || 0) + (x.unpaidLeave || 0) + ' days', 80); y += 8;
  const block = (title, list, total, label) => {
    doc.setFont('helvetica', 'bold'); doc.text(title, 12, y); y += 5; doc.setFont('helvetica', 'normal');
    (list.length ? list : [{ label: 'None', amount: 0 }]).forEach((l) => { doc.text(String(l.label).slice(0, 70), 14, y); doc.text(fmt(l.amount), W - 12, y, { align: 'right' }); y += 4.6; });
    doc.setDrawColor(220); doc.line(12, y - 2, W - 12, y - 2); y += 2; doc.setFont('helvetica', 'bold'); doc.text(label, 14, y); doc.text(fmt(total), W - 12, y, { align: 'right' }); doc.setFont('helvetica', 'normal'); y += 8;
  };
  block('Earnings', p.earnings || [], p.gross, 'Gross pay');
  block('Deductions', p.deductions || [], p.deductionsTotal, 'Total deductions');
  doc.setFillColor(240, 238, 232); doc.rect(12, y - 5, W - 24, 10, 'F'); doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.text('NET PAY', 15, y + 1.5); doc.text(F(p.net), W - 15, y + 1.5, { align: 'right' }); y += 14;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110);
  doc.text(p.status === 'paid' ? 'Paid on ' + fmtDate(String(p.paidAt).slice(0, 10)) + (p.payMethod ? ' by ' + p.payMethod : '') : 'Draft — not paid yet', 12, y); y += 14;
  doc.setTextColor(20); doc.text('Employee signature', 12, y); doc.text('For ' + (st.businessName || 'the business'), W - 12, y, { align: 'right' });
  doc.save('Payslip-' + (p.staffName || 'staff').replace(/[^A-Za-z0-9]+/g, '-') + '-' + p.month + '.pdf');
}
/* advances: money given early, taken back from a month's pay */
A.advNew = () => advSheet(null);
A.advOpen = (el) => advSheet(byId('payroll', el.dataset.id));
function advSheet(a) {
  const ppl = roster().filter((f) => !f._new);
  if (!ppl.length) return toast('Add employees first (Employees)', true);
  const v0 = a || { date: todayStr(), method: 'Cash', deductMonth: monthStr() };
  const sh = openSheet({ title: a ? 'Advance · ' + (a.staffName || staffName(a.staffId)) : 'Give a salary advance', body: '<div class="col">' +
    field('Who', sel('aWho', ppl.map((f) => [f.id, f.name]), v0.staffId || '', a ? 'disabled' : '')) +
    '<div class="grid2">' + field('Amount (' + baseSym() + ')', inp('aAmount', v0.amount || '', 'inputmode="numeric"' + (a ? ' disabled' : ''))) + field('Date', '<input type="date" class="inp" name="aDate" value="' + esc(v0.date) + '"' + (a ? ' disabled' : '') + '>') + '</div>' +
    '<div class="grid2">' + field('Paid by', sel('aMethod', ['Cash', 'MTN MoMo', 'Orange Money', 'Bank transfer'], v0.method, a ? 'disabled' : '')) + '<div id="aWhenW"></div></div>' +
    field('Note', inp('aNote', v0.note || '', 'placeholder="e.g. school fees"')) + '<div class="tiny muted">Recorded as a salary expense now, and deducted automatically from that month\'s payslip.</div></div>',
    foot: (a ? '<button class="btn danger" id="aDel">Cancel advance</button>' : '') + '<button class="btn grow" data-a="sheetClose">Close</button><button class="btn pri grow" id="aSave">Save</button>' });
  const weeklyOf = (sid) => { const f = staffFile(sid); return !!f && KC.payEvery(f.pay) === 'week'; };
  const whenHtml = (sid) => weeklyOf(sid) ? field('Take it back from the pay of', sel('aWeek', Array.from({ length: 8 }, (_, i) => KC.addDays(thisWeek(), 7 * i)).map((w) => [w, periodLabel(w)]), v0.deductWeek || KC.weekOf(v0.date || todayStr())))
    : field('Take it back from the pay of', '<input type="month" class="inp" name="aMonth" value="' + esc(v0.deductMonth || monthStr()) + '">');
  const drawWhen = () => { $('#aWhenW', sh).innerHTML = whenHtml($('[name=aWho]', sh).value); }; drawWhen(); $('[name=aWho]', sh).onchange = drawWhen;
  $('#aSave', sh).onclick = async () => {
    const v = formVals(sh); const when = v.aWeek ? { deductWeek: v.aWeek, deductMonth: v.aWeek.slice(0, 7) } : { deductWeek: null, deductMonth: v.aMonth || monthStr() };
    if (a) { if (await save('payroll', Object.assign({}, a, when, { note: v.aNote }))) { closeSheet(); scheduleRender(); } return; }
    const amount = num(v.aAmount); if (!amount) return toast('Enter the amount', true);
    const f = staffFile(v.aWho); const expId = uid('e_'); const id = uid('adv_');
    if (!(await save('expenses', { id: expId, date: v.aDate || todayStr(), category: 'Salaries & wages', amount, method: v.aMethod, description: 'Salary advance — ' + f.name + (v.aNote ? ' (' + v.aNote + ')' : ''), stage: 'general', locationId: f.locationId || K.loc, by: K.me.name || '', byId: K.me.id || '', payrollId: id }))) return;
    if (await save('payroll', { id, type: 'advance', staffId: f.id, staffName: f.name, date: v.aDate || todayStr(), amount, method: v.aMethod, ...when, note: v.aNote, expenseId: expId, by: K.me.name || '' })) { closeSheet(); scheduleRender(); toast('Advance of ' + F(amount) + ' recorded'); }
  };
  if ($('#aDel', sh)) $('#aDel', sh).onclick = async () => {
    const slip = byId('payroll', slipId(a.deductWeek || a.deductMonth || a.date.slice(0, 7), a.staffId));
    if (slip && slip.status === 'paid') return toast('That pay is already paid — undo the payslip first', true);
    if (!(await confirmBox('Cancel this advance? Its expense is removed.', 'Cancel advance', true))) return;
    if (a.expenseId && byId('expenses', a.expenseId)) await remove('expenses', a.expenseId);
    if (await save('payroll', Object.assign({}, a, { status: 'cancelled' }))) { closeSheet(); scheduleRender(); }
  };
}
A.payXlsx = () => {
  const wk = K.ui.payEvery === 'week' || !roster().some((f) => !f._new && num((f.pay || {}).rate) > 0 && KC.payEvery(f.pay) !== 'week'); const m = wk ? K.ui.payWeek || thisWeek() : K.ui.payMonth || monthStr();
  const rows = roster().filter((f) => !f._new && num((f.pay || {}).rate) > 0 && (KC.payEvery(f.pay) === 'week') === wk).map((f) => { const s = slipFor(f, m); return { Name: f.name, Job: f.title || '', Pay: payLabel(f.pay), 'Days worked': s.stats.worked, Hours: s.stats.hours, Late: s.stats.late, Absent: s.stats.absent, 'Leave days': s.stats.paidLeave + s.stats.unpaidLeave, Gross: s.gross, Deductions: s.deductionsTotal, 'Net pay': s.net, Status: s.status || 'not saved', 'Paid on': s.paidAt ? String(s.paidAt).slice(0, 10) : '' }; });
  xlsxDownload('Payroll-' + m + '.xlsx', { Payroll: rows });
};
