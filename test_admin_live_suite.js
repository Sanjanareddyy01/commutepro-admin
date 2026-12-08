/**
 * CommutePro — Admin Panel Live-Data Suite
 *
 * Covers why the admin panel could show a green "connected" banner above empty
 * tabs, and the two mapping bugs that made live data read as wrong or missing:
 *
 *   1. fmtSheetTime printed "03:38 UTC (sheet time cell)" for a Sheets time cell,
 *      so every time on every screen was a raw UTC string and the Pooling Centre
 *      grouped riders by it.
 *   2. Days was split on commas, so "Mon to Fri" became the single bogus day
 *      ["Mon to Fri"] and every day count derived from it was wrong.
 *   3. A second, divergent copy of the Leads mapping ran on every render of the
 *      Registrations screen, invented defaults for blank cells, and overwrote the
 *      live values.
 *   4. A throw inside syncLiveSheetData was swallowed, because LIVE.data had
 *      already been set, so no error was ever displayed.
 *
 * All records here are synthetic and live only inside this file.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('[PASS] ' + name); }
  else { fail++; console.log('[FAIL] ' + name + (detail ? ' - ' + detail : '')); }
}
function eq(name, got, want) {
  ok(name, JSON.stringify(got) === JSON.stringify(want),
     'got ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want));
}

/* ------------------------------------------------------------------ harness */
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

function loadPanel(fetchImpl) {
  const html = fs.readFileSync(path.join(__dirname, 'admin.html'), 'utf8');
  const tags = html.match(/<script[\s\S]*?<\/script>/gi) || [];
  let code = '';
  tags.forEach(t => { code += t.replace(/<script[^>]*>/i, '').replace(/<\/script>/i, '') + '\n;\n'; });

  const win = {
    location: { href: 'http://localhost/admin.html', search: '', hash: '' },
    navigator: { clipboard: { writeText: () => Promise.resolve() }, userAgent: 'node' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    localStorage: {
      _d: {}, getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; }
    },
    document: {
      documentElement: { style: {} }, head: { appendChild() {} }, body: { appendChild() {} },
      createElement: () => el(), createDocumentFragment: () => ({ appendChild() {} }),
      getElementById: () => el(), querySelector: () => el(), querySelectorAll: () => [],
      addEventListener() {}, activeElement: null
    },
    addEventListener() {}, setInterval: () => 1, clearInterval() {},
    setTimeout: (f) => { if (typeof f === 'function') f(); return 1; }, clearTimeout() {},
    scrollTo() {},
    fetch: fetchImpl || (() => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: false }) })),
    console
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(code, win);
  return win;
}

/** Exactly what Apps Script puts on the wire for a Sheets time-only cell. */
function wireTime(h, m) { return new Date(1899, 11, 30, h, m, 0).toISOString(); }

function clock(h, m) {
  const ap = h < 12 ? 'AM' : 'PM';
  let hh = h % 12; if (hh === 0) hh = 12;
  return hh + ':' + ('0' + m).slice(-2) + ' ' + ap;
}

function payload(leads, extra) {
  return Object.assign({
    ok: true, leads: leads || [], payments: [], pools: [], cabs: [],
    scheduledCabs: [], rideEvents: [], zones: [], pricing: [],
    routes: [], routeStops: [], drivers: [], vehicles: [], fleetNotes: []
  }, extra || {});
}

/* ===================================================================== *
 * 1. SHEET TIME CELLS MUST READ AS CLOCK TIMES
 * ===================================================================== */
console.log('\n--- 1. fmtSheetTime ---');
{
  const win = loadPanel();
  ok('the panel exposes fmtSheetTime', typeof win.fmtSheetTime === 'function');

  [[9, 0], [8, 30], [10, 0], [18, 30], [0, 0], [12, 0], [23, 45], [6, 5]].forEach(t => {
    const want = clock(t[0], t[1]);
    eq('a Sheets time cell for ' + want + ' reads back as ' + want,
       win.fmtSheetTime(wireTime(t[0], t[1])), want);
  });

  ok('no time is rendered as a raw UTC string any more',
     !/UTC|sheet time cell/i.test(win.fmtSheetTime(wireTime(9, 0))), win.fmtSheetTime(wireTime(9, 0)));
  eq('text that is already readable passes straight through', win.fmtSheetTime('9:00 AM'), '9:00 AM');
  eq('a blank cell stays blank', win.fmtSheetTime(''), '');
  eq('null stays blank', win.fmtSheetTime(null), '');
  eq('undefined stays blank', win.fmtSheetTime(undefined), '');
  eq('a full date-time cell reads as its clock time',
     win.fmtSheetTime(new Date(2026, 11, 7, 14, 15).toISOString()), '2:15 PM');
  eq('unparseable text is returned untouched', win.fmtSheetTime('whenever'), 'whenever');
}

/* ===================================================================== *
 * 2. DAYS MUST BE READ, NOT SPLIT ON COMMAS
 * ===================================================================== */
console.log('\n--- 2. parseDaysLabel ---');
{
  const win = loadPanel();
  ok('the panel exposes parseDaysLabel', typeof win.parseDaysLabel === 'function');
  const p = win.parseDaysLabel;

  eq('"Mon to Fri" is five days, not one bogus day', p('Mon to Fri'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  eq('"Mon-Fri" is five days', p('Mon-Fri'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  eq('"Monday through Thursday" is four days', p('Monday through Thursday'), ['Mon', 'Tue', 'Wed', 'Thu']);
  eq('"Mon, Wed, Fri" stays exactly those three', p('Mon, Wed, Fri'), ['Mon', 'Wed', 'Fri']);
  eq('"Mon, Tue, Wed, Thu" is not widened to a range', p('Mon, Tue, Wed, Thu'), ['Mon', 'Tue', 'Wed', 'Thu']);
  eq('"Mon-Wed-Fri" is a list, not a range', p('Mon-Wed-Fri'), ['Mon', 'Wed', 'Fri']);
  eq('"Wed-Thu-Fri" is a list', p('Wed-Thu-Fri'), ['Wed', 'Thu', 'Fri']);
  eq('a single day works', p('Wed'), ['Wed']);
  eq('days always come back in weekday order', p('Fri, Mon, Wed'), ['Mon', 'Wed', 'Fri']);
  eq('a duplicate is not counted twice', p('Mon, Mon, Tue'), ['Mon', 'Tue']);
  eq('a blank cell gives no days', p(''), []);
  eq('unreadable text gives no days', p('flexible'), []);
  eq('a weekend request gives no weekdays', p('Sat, Sun'), []);
  eq('a multi-timing string unions its segments',
     p('Reach office 9:00 AM on Mon to Fri · Leave office 6:30 PM on Mon, Wed'),
     ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
}

/* ===================================================================== *
 * 3. ONE MAPPING, AND NO INVENTED DEFAULTS
 * ===================================================================== */
console.log('\n--- 3. THE LEADS MAPPING ---');
{
  const win = loadPanel();
  const leads = [
    { Ref: 'EXAMPLE1', Name: 'Example One', WhatsApp: 9849011223,
      Home: 'Uppal X Roads', Office: 'Hitech City',
      'Login time': wireTime(9, 0), 'Logout time': wireTime(18, 30),
      Days: 'Mon to Fri', Seater: 4, Step: 5, Status: 'filling' },
    { Ref: 'SANJ123', Name: 'Sanj', WhatsApp: 9849011224,
      Home: 'AS Rao Nagar', Office: 'Hitech City',
      'Login time': wireTime(10, 0), Days: 'Mon, Wed, Fri',
      Seater: 4, Step: 5, Status: 'filling' },
    // every optional cell blank: nothing may be invented for this rider
    { Ref: 'CP008490', Name: 'Older Demo', WhatsApp: 9849011225,
      Home: '', Office: '', 'Login time': '', 'Logout time': '',
      Days: '', Seater: '', Step: '', Status: '' },
    { Ref: 'ABHI1223', Name: 'Older Demo 2', WhatsApp: 9849011226,
      Home: 'Kushaiguda', Office: 'Hitech City', Status: 'waitlist', Step: 2 }
  ];
  win.LIVE.url = 'https://script.google.com/macros/s/TEST/exec';
  win.LIVE.key = 'TEST_KEY';
  win.LIVE.data = payload(leads);

  let threw = null;
  try { win.syncLiveSheetData(); } catch (e) { threw = e; }
  ok('the mapping does not throw on realistic sheet values', !threw, threw && threw.message);

  eq('all four riders reach the Registrations list', win.REGS.length, 4);
  eq('the waitlisted rider is excluded from customers', win.CUS.length, 3);
  ok('the waitlisted rider is marked waitlist',
     win.REGS.filter(r => r.id === 'ABHI1223')[0].st === 'waitlist',
     JSON.stringify(win.REGS.map(r => [r.id, r.st])));

  const ex = win.REGS.filter(r => r.id === 'EXAMPLE1')[0];
  eq('the login time reads as a clock time', ex.loginAt, '9:00 AM');
  eq('the logout time reads as a clock time', ex.logoutAt, '6:30 PM');
  eq('"Mon to Fri" became five days', ex.loginDays, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);

  const sa = win.REGS.filter(r => r.id === 'SANJ123')[0];
  eq('a comma list stays exact', sa.loginDays, ['Mon', 'Wed', 'Fri']);
  eq('a blank logout time stays blank, it is not defaulted', sa.logoutAt, '');

  /* Nothing may be invented for the rider whose cells are all blank. */
  const blank = win.REGS.filter(r => r.id === 'CP008490')[0];
  eq('a blank login time is not defaulted to 8:30 AM', blank.loginAt, '');
  eq('a blank logout time is not defaulted to 6:00 PM', blank.logoutAt, '');
  eq('blank days are not defaulted to Mon-Fri', blank.loginDays, []);
  eq('a blank Home is not defaulted to "Hyderabad"', blank.home, '');
  eq('a blank Office is not defaulted to "Hitech City"', blank.office, '');

  /* The Registrations screen must not re-map with a second, divergent copy. */
  const snapshot = JSON.stringify(win.REGS.concat(win.CUS));
  win.syncLiveLeadsToRegs();
  win.syncLiveLeadsToRegs();
  win.syncLiveLeadsToRegs();
  eq('the Registrations refresh does not duplicate riders', win.REGS.length, 4);
  eq('the Registrations refresh does not duplicate customers', win.CUS.length, 3);
  ok('the Registrations refresh does not change a single mapped value',
     JSON.stringify(win.REGS.concat(win.CUS)) === snapshot,
     'values drifted between renders');
  ok('and it still invents nothing for the blank rider',
     win.REGS.filter(r => r.id === 'CP008490')[0].loginAt === '' &&
     win.REGS.filter(r => r.id === 'CP008490')[0].home === '',
     JSON.stringify(win.REGS.filter(r => r.id === 'CP008490')[0]));

  ok('paint() runs with live data', (() => { try { win.paint(); return true; } catch (e) { return false; } })());
}

/* ===================================================================== *
 * 4. THE PANEL MUST EXPLAIN AN EMPTY SCREEN
 * ===================================================================== */
console.log('\n--- 4. CONNECTION AND EMPTY-STATE MESSAGES ---');
{
  // (a) Connected, no error, but the sheet returned no riders.
  let win = loadPanel();
  win.LIVE.url = 'https://script.google.com/macros/s/TEST/exec';
  win.LIVE.key = 'K';
  win.LIVE.data = payload([]);
  win.LIVE.at = 'just now';
  win.LIVE.err = '';
  win.S.nav = 'today';
  let bar = win.liveBanner();
  ok('a connected sheet with zero riders is called out, not left blank',
     /returned no riders/i.test(bar), bar.slice(0, 220));
  ok('the message says the connection and key are working',
     /key are working/i.test(bar), bar.slice(0, 260));
  ok('it points at the Leads tab and the possibility of a different spreadsheet',
     /Leads/.test(bar) && /different spreadsheet/i.test(bar), bar.slice(0, 400));

  // That warning must also appear on the Registrations screen, which used to hide it.
  win.S.nav = 'regs';
  bar = win.liveBanner();
  ok('the warning is shown on the Registrations screen too',
     /returned no riders/i.test(bar), 'the Registrations screen stayed silent');

  // (b) Healthy and populated: the Registrations screen stays clean as before.
  win = loadPanel();
  win.LIVE.url = 'u'; win.LIVE.key = 'k'; win.LIVE.at = 'now'; win.LIVE.err = '';
  win.LIVE.data = payload([{ Ref: 'TEST-1', Name: '[TEST] One', WhatsApp: 5000000001, Status: 'filling', Step: 5 }]);
  win.S.nav = 'regs';
  eq('a healthy Registrations screen shows no bar, exactly as before', win.liveBanner(), '');
  win.S.nav = 'today';
  ok('other screens still show the normal connected bar',
     /Live Google Sheets/.test(win.liveBanner()), win.liveBanner().slice(0, 160));
  ok('the connected bar still reports the rider count',
     /1 registered rider/.test(win.liveBanner()), win.liveBanner().slice(0, 240));

  // (c) A mapping failure must be reported, not swallowed.
  win = loadPanel();
  win.LIVE.url = 'u'; win.LIVE.key = 'k'; win.LIVE.at = 'now';
  win.LIVE.data = payload([{ Ref: 'X', Name: 'X', Status: 'filling' }]);
  win.LIVE.err = '';
  win.LIVE.mapErr = 'Cannot read properties of undefined (reading length)';
  win.S.nav = 'today';
  bar = win.liveBanner();
  ok('a mapping failure is reported', /could not read it/i.test(bar), bar.slice(0, 220));
  ok('the reported reason is the actual error', /reading length/.test(bar), bar.slice(0, 260));
  ok('it says the blank tabs are not because the sheet is empty',
     /not because your sheet is empty/i.test(bar), bar.slice(0, 400));
  win.S.nav = 'regs';
  ok('a mapping failure is shown on the Registrations screen too',
     /could not read it/i.test(win.liveBanner()));
}

/* ===================================================================== *
 * 5. pullSheet MUST NOT SWALLOW A MAPPING FAILURE
 * ===================================================================== */
console.log('\n--- 5. pullSheet ERROR HANDLING ---');
{
  // The sheet answers fine, but the mapping blows up. Previously this left a green
  // banner above empty tabs with no explanation anywhere.
  const good = payload([{ Ref: 'A1', Name: 'A', Status: 'filling', Step: 5 }]);
  const win = loadPanel(() => Promise.resolve({ ok: true, json: () => Promise.resolve(good) }));
  win.LIVE.url = 'https://script.google.com/macros/s/TEST/exec';
  win.LIVE.key = 'K';
  // Force the mapping to fail the way a bad payload would.
  win.syncLiveSheetData = function () { throw new Error('synthetic mapping failure'); };

  return win.pullSheet(true).then(() => {
    ok('the mapping failure is recorded on LIVE.mapErr',
       /synthetic mapping failure/.test(String(win.LIVE.mapErr)), String(win.LIVE.mapErr));
    ok('the response is still kept, so a retry is possible', !!win.LIVE.data);
    win.S.nav = 'today';
    ok('and the banner now explains it instead of showing nothing',
       /could not read it/i.test(win.liveBanner()), win.liveBanner().slice(0, 200));

    // A clean pull must clear the flag again.
    const win2 = loadPanel(() => Promise.resolve({ ok: true, json: () => Promise.resolve(good) }));
    win2.LIVE.url = 'u'; win2.LIVE.key = 'k';
    return win2.pullSheet(true).then(() => {
      ok('a clean pull leaves no mapping error', !win2.LIVE.mapErr, String(win2.LIVE.mapErr));
      ok('a clean pull populates the Registrations list', win2.REGS.length === 1, String(win2.REGS.length));
      finish();
    });
  });
}

function finish() {
  console.log('\n=============================================');
  console.log('ADMIN PANEL LIVE-DATA SUITE: ' + pass + ' / ' + (pass + fail) + ' PASSED');
  console.log('=============================================');
  process.exit(fail ? 1 : 0);
}
