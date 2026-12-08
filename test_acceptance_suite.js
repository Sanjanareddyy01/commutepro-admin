/**
 * CommutePro — Acceptance Suite
 *
 * One test per acceptance criterion in the brief. Each prints PASS or FAIL.
 * All data is synthetic and lives only in this file.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeEnv } = require('./mock_gas');

let pass = 0, fail = 0;
const results = [];
function ok(name, cond, detail) {
  if (cond) { pass++; results.push(['PASS', name]); console.log('[PASS] ' + name); }
  else { fail++; results.push(['FAIL', name]); console.log('[FAIL] ' + name + (detail ? ' - ' + detail : '')); }
  return !!cond;
}
function eq(name, got, want) {
  return ok(name, JSON.stringify(got) === JSON.stringify(want),
            'got ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want));
}

const GS = ['Code.gs', 'Routes.gs', 'Pooling.gs', 'Ops.gs'];
const GS_T = GS.concat(['TestSeed.gs']);
const HOUR = 3600 * 1000;

/* ------------------------------------------------------------- admin harness */
function el() {
  return {
    tagName: 'DIV', style: {}, children: [], value: '', innerHTML: '', textContent: '',
    classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
    appendChild() {}, setAttribute() {}, getAttribute: () => null, insertAdjacentHTML() {},
    matches: () => false, closest: () => null, querySelector: () => el(), querySelectorAll: () => [],
    remove() {}, dataset: {}, focus() {}, selectionStart: null, selectionEnd: null,
    setSelectionRange() {}, addEventListener() {}
  };
}
function loadPanel() {
  const html = fs.readFileSync(path.join(__dirname, 'admin.html'), 'utf8');
  const tags = html.match(/<script[\s\S]*?<\/script>/gi) || [];
  let code = '';
  tags.forEach(t => { code += t.replace(/<script[^>]*>/i, '').replace(/<\/script>/i, '') + '\n;\n'; });
  const errors = [];
  const win = {
    location: { href: 'http://localhost/admin.html', search: '', hash: '' },
    navigator: { clipboard: { writeText: () => Promise.resolve() }, userAgent: 'node' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    localStorage: { _d: {}, getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    document: {
      documentElement: { style: {} }, head: { appendChild() {} }, body: { appendChild() {} },
      createElement: () => el(), createDocumentFragment: () => ({ appendChild() {} }),
      getElementById: () => el(), querySelector: () => el(), querySelectorAll: () => [],
      addEventListener() {}, activeElement: null
    },
    addEventListener() {}, setInterval: () => 1, clearInterval() {},
    setTimeout: () => 1, clearTimeout() {}, scrollTo() {}, open() {},
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: false }) }),
    console: {
      log: () => {}, info: () => {}, debug: () => {},
      warn: (...a) => errors.push('warn: ' + a.join(' ')),
      error: (...a) => errors.push('error: ' + a.join(' '))
    }
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(code, win);
  win.__errors = errors;
  return win;
}

/** A panel wired to a live payload, with one handed cab. */
function panelWithCab(opts) {
  const o = opts || {};
  const win = loadPanel();
  win.LIVE.url = 'https://script.google.com/macros/s/T/exec';
  win.LIVE.key = 'K';
  win.LIVE.err = '';
  win.LIVE.data = {
    ok: true,
    leads: [{ Ref: 'ACC-1', Name: 'Acc Rider One', WhatsApp: 5000000001,
      Home: 'Uppal X Roads', Office: 'Hitech City', Seater: 4, Status: 'seat chosen', Step: 5,
      'Login time': '9:00 AM', Days: 'Mon to Fri', 'Week total': 1200 }],
    payments: [], pools: [], cabs: [], scheduledCabs: [], rideEvents: [],
    zones: [], pricing: [], routes: [], routeStops: [],
    drivers: [], vehicles: [], fleetNotes: [], refunds: o.refunds || [],
    settings: Object.assign({
      TIMER_HOURS: '24', REMINDER_HOURS: '6',
      REMINDER_TEMPLATE: 'Hi {name}, your seat on cab {cab} is still unpaid and the hold ends in {hours} hours. Amount {amount}.'
    }, o.settings || {}),
    timerLastRun: o.timerLastRun || ''
  };
  win.syncLiveSheetData();
  win.CABS.length = 0;
  win.CABS.push({
    id: 'CB-ACC1', pool: 'PL-ACC1', leg: 'login', seater: 4, at: '9:00 AM',
    route: 'Uppal X Roads / Hitech City', venue: 'Hitech City', price: 1200,
    handed: '', handedAt: o.handedAt === undefined ? null : o.handedAt,
    status: 'handed', pay: o.pay || []
  });
  return win;
}

console.log('\n================ ACCEPTANCE TESTS ================\n');

/* ===================================================================== *
 * 1. A rider handed over 2 hours ago shows "22h left", not NaN
 * ===================================================================== */
{
  const start = Date.now() - 2 * HOUR;
  const win = panelWithCab({ pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '', timerStart: new Date(start).toISOString() }] });
  const ti = win.getTimerInfo(win.CABS[0].pay[0], win.CABS[0]);
  ok('1. a rider handed over 2 hours ago shows 22h left, not NaN',
     !!ti && ti.hoursLeft === 22 && !isNaN(ti.hoursLeft),
     JSON.stringify(ti));
  ok('1b. the countdown is not urgent at 22 hours', !!ti && ti.isUrgent === false, JSON.stringify(ti));
  ok('1c. and it is not expired', !!ti && ti.isExpired === false, JSON.stringify(ti));
}

/* ===================================================================== *
 * 2. An ISO timerStart from the sheet shows the correct countdown
 * ===================================================================== */
{
  [[2, 22], [10, 14], [18, 6], [23, 1]].forEach(([ago, want]) => {
    const win = panelWithCab({ pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '',
      timerStart: new Date(Date.now() - ago * HOUR).toISOString() }] });
    const ti = win.getTimerInfo(win.CABS[0].pay[0], win.CABS[0]);
    eq('2. ISO timerStart ' + ago + 'h ago reads as ' + want + 'h left', ti && ti.hoursLeft, want);
  });
  // a numeric epoch works too
  const win2 = panelWithCab({ pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '',
    timerStart: Date.now() - 5 * HOUR }] });
  eq('2b. a numeric epoch timerStart also reads correctly',
     win2.getTimerInfo(win2.CABS[0].pay[0], win2.CABS[0]).hoursLeft, 19);
  // an unreadable value yields no timer rather than NaN
  const win3 = panelWithCab({ pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '', timerStart: 'not a date' }] });
  eq('2c. an unreadable timerStart shows nothing, not NaN',
     win3.getTimerInfo(win3.CABS[0].pay[0], win3.CABS[0]), null);
  // no timerStart and no handover time: nothing, NOT the old "now minus 1 hour"
  const win4 = panelWithCab({ pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '', timerStart: '' }] });
  eq('2d. with no start recorded there is no invented 23h countdown',
     win4.getTimerInfo(win4.CABS[0].pay[0], win4.CABS[0]), null);
}

/* ===================================================================== *
 * 3. A vacant seat shows no timer
 * ===================================================================== */
{
  const win = panelWithCab({ pay: [
    { cus: '', seat: 'Seat 2', st: 'vacant', utr: '', timerStart: new Date(Date.now() - 2 * HOUR).toISOString() }
  ] });
  eq('3. a vacant seat has no timer even with a timerStart on it',
     win.getTimerInfo(win.CABS[0].pay[0], win.CABS[0]), null);
  const html = win.paymentsTab();
  ok('3b. a vacant seat is not labelled "In timer"',
     !/In timer/.test(html), 'the Payments tab said "In timer" for a vacant seat');
}

/* ===================================================================== *
 * 4. At 6h or less the rider is urgent, and the remind action is prefilled
 * ===================================================================== */
{
  const win = panelWithCab({ pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '',
    timerStart: new Date(Date.now() - 19 * HOUR).toISOString(), amount: 1200 }] });
  const ti = win.getTimerInfo(win.CABS[0].pay[0], win.CABS[0]);
  ok('4. at 5 hours left the rider is urgent', !!ti && ti.hoursLeft === 5 && ti.isUrgent === true, JSON.stringify(ti));

  const html = win.paymentsTab();
  ok('4b. the urgent rider uses the existing "warn dot" style',
     /class="tag warn dot">Not paid · 5h left/.test(html), html.slice(0, 400));
  ok('4c. the remind action is offered for that rider',
     /data-remind="CB-ACC1\|ACC-1"/.test(html), 'no remind action rendered');

  const rm = win.buildReminderMessage('CB-ACC1', 'ACC-1');
  ok('4d. the reminder message builds', rm.ok === true, JSON.stringify(rm));
  ok('4e. it is prefilled from the Settings template with the rider name',
     /^Hi Acc, /.test(rm.text), rm.text);
  ok('4f. the cab id is filled in', /cab CB-ACC1/.test(rm.text), rm.text);
  ok('4g. the hours left are filled in', /ends in 5 hours/.test(rm.text), rm.text);
  ok('4h. no token is left unresolved', !/\{[a-z]+\}/.test(rm.text), rm.text);
  ok('4i. it opens a wa.me link to that rider', /^https:\/\/wa\.me\/915000000001\?text=/.test(rm.url), rm.url);

  // 7 hours left is not yet urgent
  const win2 = panelWithCab({ pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '',
    timerStart: new Date(Date.now() - 17 * HOUR).toISOString() }] });
  ok('4j. at 7 hours left the rider is NOT yet urgent',
     win2.getTimerInfo(win2.CABS[0].pay[0], win2.CABS[0]).isUrgent === false);

  // and with no template configured nothing is invented
  const win3 = panelWithCab({ settings: { REMINDER_TEMPLATE: '' },
    pay: [{ cus: 'ACC-1', seat: 'Seat 1', st: 'none', utr: '', timerStart: new Date(Date.now() - 19 * HOUR).toISOString() }] });
  const rm3 = win3.buildReminderMessage('CB-ACC1', 'ACC-1');
  ok('4k. with no template set, no message is invented',
     rm3.ok === false && /REMINDER_TEMPLATE/.test(rm3.error), JSON.stringify(rm3));
}

/* ===================================================================== *
 * 5. After expiry: Leads status is "filling" and the seat is replaced or vacant
 * ===================================================================== */
{
  const env = makeEnv(GS);
  env.sb.setup();
  env.seed('Leads', [
    { Ref: 'EXP-1', Name: 'Expired One', WhatsApp: '5000000011', Home: 'Uppal X Roads',
      Office: 'Hitech City', Seater: 4, 'Login time': '9:00 AM', Days: 'Mon to Fri', Status: 'seat chosen', Step: 5 }
  ]);
  const old = new Date(Date.now() - 30 * HOUR).toISOString();
  env.seed('Cabs', [{
    CabID: 'CB-EXP', PoolID: 'PL-EXP', Leg: 'login', Seater: 4, Time: '9:00 AM',
    Route: 'Uppal X Roads / Hitech City', Venue: 'Hitech City', Price: 1200,
    HandedAt: old, Status: 'handed',
    RidersJSON: JSON.stringify([{ cus: 'EXP-1', seat: 'Seat 1', st: 'none', utr: '', timerStart: old }])
  }]);

  const res = env.sb.checkExpiredTimers_();
  ok('5. the expiry sweep runs', res.ok === true, JSON.stringify(res).slice(0, 200));
  ok('5b. the overdue rider is expired', res.expired.some(e => e.ref === 'EXP-1' || e.cus === 'EXP-1'),
     JSON.stringify(res.expired));
  const lead = env.sb.rows_('Leads').find(l => l.Ref === 'EXP-1');
  eq('5c. their Leads status returns to "filling"', lead && lead.Status, 'filling');
  eq('5d. their seat is cleared on the Leads row', String(lead && lead.Seat || ''), '');
  const riders = JSON.parse(env.sb.rows_('Cabs')[0].RidersJSON);
  ok('5e. the seat is now vacant (no compatible replacement existed)',
     riders[0].st === 'vacant' && !riders[0].cus, JSON.stringify(riders));
  ok('5f. the sweep records when it last ran', typeof res.lastRun === 'string' && res.lastRun.length > 0, res.lastRun);

  // a rider at 5h left is flagged due, not expired
  const env2 = makeEnv(GS);
  env2.sb.setup();
  env2.seed('Leads', [{ Ref: 'DUE-1', Name: 'Due One', WhatsApp: '5000000012', Status: 'seat chosen', Step: 5 }]);
  const soon = new Date(Date.now() - 19 * HOUR).toISOString();
  env2.seed('Cabs', [{
    CabID: 'CB-DUE', PoolID: 'PL-DUE', Leg: 'login', Seater: 4, Time: '9:00 AM', Status: 'handed',
    RidersJSON: JSON.stringify([{ cus: 'DUE-1', seat: 'Seat 1', st: 'none', utr: '', timerStart: soon }])
  }]);
  const res2 = env2.sb.checkExpiredTimers_();
  ok('5g. a rider with 5h left is flagged due for a reminder, not expired',
     res2.due.some(d => d.ref === 'DUE-1') && !res2.expired.length, JSON.stringify(res2.due));
  const dl = env2.sb.rows_('Leads').find(l => l.Ref === 'DUE-1');
  ok('5h. the timer window is written to the Leads row',
     !!(dl && dl.TimerStart && dl.TimerEnd), JSON.stringify(dl && [dl.TimerStart, dl.TimerEnd]));
  ok('5i. that rider is NOT returned to filling', dl.Status !== 'filling', dl.Status);
}

/* ===================================================================== *
 * 6. Taking out a paid rider creates a Pending refund; marking it processed works
 * ===================================================================== */
{
  const env = makeEnv(GS);
  env.sb.setup();
  env.sb.saveLead_({ ref: 'PAY-1', name: 'Paid One', phone: '5000000021', week: 1200, status: 'verified', seat: 'Seat 1', utr: 'UTRPAY1' });
  env.sb.savePayment_('PAY-1', { name: 'Paid One', week: 1200, utr: 'UTRPAY1' });
  env.sb.decidePayment_('PAY-1', 'UTRPAY1', true, 'Admin');
  env.seed('Cabs', [{
    CabID: 'CB-RF', PoolID: 'PL-RF', Leg: 'login', Seater: 4, Time: '9:00 AM', Status: 'handed',
    RidersJSON: JSON.stringify([{ cus: 'PAY-1', seat: 'Seat 1', st: 'verified', utr: 'UTRPAY1' }])
  }]);

  const out = env.get('takeOutRider', { cabId: 'CB-RF', cusId: 'PAY-1' });
  ok('6. taking out a paid rider succeeds', out.ok === true, JSON.stringify(out));
  ok('6b. a refund is raised', out.refundRaised === true && !!out.refundId, JSON.stringify(out));
  const rf = env.sb.rows_('Refunds').find(r => r.RefundID === out.refundId);
  eq('6c. the refund row is Pending', rf && String(rf.Status), 'Pending');
  eq('6d. it carries the amount actually paid', Number(rf.Amount), 1200);
  eq('6e. it names the rider', String(rf.Ref), 'PAY-1');
  eq('6f. it names the cab', String(rf.CabID), 'CB-RF');

  const list = env.get('listRefunds', {});
  ok('6g. listRefunds returns it', list.ok && list.refunds.some(r => r.RefundID === out.refundId),
     JSON.stringify(list).slice(0, 200));

  const bad = env.get('markRefunded', { refundId: out.refundId });
  ok('6h. marking processed without a name is refused', bad.ok === false, JSON.stringify(bad));

  const done = env.get('markRefunded', { refundId: out.refundId, by: 'Acc Admin', refundRef: 'NEFT-9' });
  ok('6i. marking it processed succeeds', done.ok === true, JSON.stringify(done));
  const rf2 = env.sb.rows_('Refunds').find(r => r.RefundID === out.refundId);
  eq('6j. the row now reads Processed', String(rf2.Status), 'Processed');
  ok('6k. it records who processed it and when', String(rf2.ProcessedBy) === 'Acc Admin' && !!rf2.ProcessedAt,
     JSON.stringify([rf2.ProcessedBy, rf2.ProcessedAt]));
  eq('6l. the bank reference is kept', String(rf2.RefundRef), 'NEFT-9');
  const again = env.get('markRefunded', { refundId: out.refundId, by: 'Acc Admin' });
  ok('6m. marking it twice is harmless', again.ok === true && again.alreadyDone === true, JSON.stringify(again));
  eq('6n. an unknown refund id is refused', env.get('markRefunded', { refundId: 'NOPE', by: 'X' }).ok, false);

  // the Refunds sub-tab renders it
  const win = panelWithCab({ refunds: env.sb.rows_('Refunds') });
  win.S.nav = 'cabs'; win.S.cabSub = 'refunds';
  const tab = win.refundsTab();
  ok('6o. the Refunds sub-tab shows the refund', /PAY-1/.test(tab) && /Processed/.test(tab), tab.slice(0, 300));
  ok('6p. the sub-tab is reachable and no longer bounced back to "status"',
     (() => { try { const s = win.SCRcabs(); return /data-csub="refunds"/.test(s); } catch (e) { return false; } })(),
     'the Refunds sub-tab button was not rendered');
  ok('6q. an unpaid rider taken out raises no refund',
     env.get('takeOutRider', { cabId: 'CB-RF', cusId: 'NOBODY' }).ok === false ||
     !env.sb.rows_('Refunds').some(r => r.Ref === 'NOBODY'));
}

/* ===================================================================== *
 * 7. Pool detail opens with no console errors
 * ===================================================================== */
{
  const win = panelWithCab({
    refunds: [{ RefundID: 'RF-1', Ref: 'ACC-1', Name: 'Acc Rider One', CabID: 'CB-ACC1',
      Amount: 1200, Reason: 'Cab dismissed', Status: 'Pending', RequestedAt: 'now',
      ProcessedAt: '', ProcessedBy: '', RefundRef: '' }]
  });
  ok('7. refundsFor is defined', typeof win.refundsFor === 'function');
  ok('7b. dismissProgress is defined', typeof win.dismissProgress === 'function');
  const rs = win.refundsFor('PL-ACC1');
  ok('7c. refundsFor finds the refund through the pool’s cab', rs.length === 1 && rs[0].id === 'RF-1',
     JSON.stringify(rs));
  const pr = win.dismissProgress({ id: 'PL-ACC1' });
  ok('7d. dismissProgress counts it', pr.all.length === 1 && pr.done === 0 && pr.pending === 1, JSON.stringify(pr));
  ok('7e. dismissProgress is safe for a pool with no refunds',
     (() => { try { const z = win.dismissProgress({ id: 'NOPE' }); return z.all.length === 0 && z.done === 0; }
              catch (e) { return false; } })());
  ok('7f. neither call logged a console error', win.__errors.length === 0, JSON.stringify(win.__errors));
}

/* ===================================================================== *
 * 8. Pooling returns groups from approved routes
 * ===================================================================== */
{
  const env = makeEnv(GS_T);
  env.sb.setup();
  env.props.CP_ENV = 'test';
  env.sb.seedTest();

  const plan = env.sb.poolPlan_({});
  ok('8. poolPlan returns groups from the approved route',
     plan.ok === true && plan.groups.length > 0, JSON.stringify(plan).slice(0, 200));
  ok('8b. every group is on an approved route',
     plan.groups.every(g => g.routeId === 'TEST-RT-A'),
     JSON.stringify(plan.groups.map(g => g.routeId)));
  ok('8c. a rider on the unapproved route is excluded',
     plan.excluded.some(e => e.ref === 'TEST-0006'), JSON.stringify(plan.excluded));

  // Status typed with a capital A by an admin must still count.
  const sh = env.ss.getSheetByName('Routes');
  const head = env.sb.headers_(sh);
  const stCol = head.indexOf('Status'), idCol = head.indexOf('RouteID');
  for (let r = 2; r <= sh.getLastRow(); r++) {
    if (String(sh.getRange(r, idCol + 1).getValue()) === 'TEST-RT-B') {
      sh.getRange(r, stCol + 1).setValue('Approved ');
    }
  }
  const plan2 = env.sb.poolPlan_({});
  ok('8d. a route approved as "Approved " with a capital and a space also counts',
     plan2.groups.some(g => g.routeId === 'TEST-RT-B'),
     JSON.stringify(plan2.groups.map(g => g.routeId)));
  ok('8e. and that rider is no longer excluded',
     !plan2.excluded.some(e => e.ref === 'TEST-0006'), JSON.stringify(plan2.excluded));
  ok('8f. ApprovedAt and RetiredAt now exist in the Routes schema',
     head.indexOf('ApprovedAt') >= 0 && head.indexOf('RetiredAt') >= 0, JSON.stringify(head));

  // and the approval timestamp is actually stored now
  env.props.ROUTE_APPROVERS = 'Acc Approver';
  const env3 = makeEnv(GS_T);
  env3.sb.setup();
  env3.props.CP_ENV = 'test';
  env3.props.ROUTE_APPROVERS = 'Acc Approver';
  env3.sb.seedTest();
  env3.sb.approveRoute_({ routeId: 'TEST-RT-B', by: 'Acc Approver' });
  const rt = env3.sb.rows_('Routes').find(r => r.RouteID === 'TEST-RT-B');
  ok('8g. approving a route now stores ApprovedAt', !!rt.ApprovedAt, JSON.stringify(rt.ApprovedAt));
}

/* ===================================================================== *
 * 9. Handover with partial day sets (the rule change this brief asked for)
 * ===================================================================== */
{
  const env = makeEnv(GS_T);
  env.sb.setup();
  env.props.CP_ENV = 'test';
  env.sb.seedTest();
  const made = env.sb.createPool_({ leg: 'login', routeId: 'TEST-RT-A', time: '10:00 AM', seater: 4, refs: 'TEST-0005' });
  ok('9. a Mon/Tue/Wed-only pool can be created', made.ok === true, JSON.stringify(made));
  const ho = env.sb.handoverPool_({ poolId: made.poolId });
  ok('9b. and it can now be handed over instead of being blocked for ever',
     ho.ok === true, JSON.stringify(ho));
  ok('9c. a seat double-booked on one weekday is still refused',
     (() => {
       const sh = env.ss.getSheetByName('Pools');
       sh.appendRow(env.sb.headers_(sh).map(h =>
         h === 'Pool ID' ? 'PL-ACCLASH' : h === 'Seater' ? 4 : h === 'Status' ? 'open' :
         h === 'Riders' ? JSON.stringify({ poolId: 'PL-ACCLASH', routeId: 'TEST-RT-A', leg: 'login', time: '9:00 AM', seater: 4,
           members: [{ ref: 'TEST-0001', seat: 1, days: ['Mon'] }, { ref: 'TEST-0002', seat: 1, days: ['Mon'] }] }) : ''));
       const r = env.sb.handoverPool_({ poolId: 'PL-ACCLASH' });
       return r.ok === false && /same seat on the same day/i.test(r.error);
     })());
}

/* ===================================================================== *
 * 10. Settings, persistence and the status line
 * ===================================================================== */
{
  const env = makeEnv(GS);
  env.sb.setup();
  const a = env.get('adminPools', {});
  ok('10. adminPools returns the settings map', a.ok && a.settings && a.settings.TIMER_HOURS === '24',
     JSON.stringify(a.settings));
  ok('10b. adminPools returns the refunds array', Array.isArray(a.refunds));
  ok('10c. adminPools reports the timer job last run', typeof a.timerLastRun === 'string');

  const sv = env.get('saveSetting', { settingKey: 'RIDER_LINK_COPY', value: '{"hello":"world"}' });
  ok('10d. saveSetting writes to the Settings tab', sv.ok === true, JSON.stringify(sv));
  const a2 = env.get('adminPools', {});
  eq('10e. and it comes back on the next sync', a2.settings.RIDER_LINK_COPY, '{"hello":"world"}');
  const sv2 = env.get('saveSetting', { settingKey: 'RIDER_LINK_COPY', value: '{"hello":"again"}' });
  ok('10f. saving the same key updates rather than duplicating',
     sv2.ok && env.sb.rows_('Settings').filter(r => r.Key === 'RIDER_LINK_COPY').length === 1);
  ok('10g. an oversized value is refused rather than truncated',
     env.get('saveSetting', { settingKey: 'BIG', value: 'x'.repeat(46000) }).ok === false);

  const win = panelWithCab({ timerLastRun: new Date(Date.now() - 30 * 60000).toISOString() });
  ok('10h. the existing status line reports when the timer job last ran',
     /Timer check ran 30 min ago/.test(win.timerRunNote()), win.timerRunNote());
  const win2 = panelWithCab({ timerLastRun: '' });
  ok('10i. and says plainly when it has never run',
     /not run yet/.test(win2.timerRunNote()), win2.timerRunNote());

  const win3 = loadPanel();
  ok('10j. no hard-coded operator name remains in "Verified by"',
     win3.whoAmI() === 'Owner' || win3.whoAmI() === 'Intern', win3.whoAmI());
  win3.localStorage.setItem('cp.admin', 'Acc Admin');
  eq('10k. the operator name comes from this browser when set', win3.whoAmI(), 'Acc Admin');
}

console.log('\n=============================================');
console.log('ACCEPTANCE SUITE: ' + pass + ' / ' + (pass + fail) + ' PASSED');
console.log('=============================================');
process.exit(fail ? 1 : 0);
