/**
 * CommutePro — TestSeed Guard Suite
 *
 * Covers the revised interlocks in TestSeed.gs, which now allow a dedicated test
 * spreadsheet to hold older dummy records whose Refs do not begin with "TEST-"
 * (EXAMPLE1, SANJ123, CP008490, ABHI1223 and the like) WITHOUT weakening the
 * protection against ever seeding or clearing production.
 *
 *   INTERLOCK 1  CP_ENV must be exactly "test".
 *   INTERLOCK 2  either every Leads Ref already starts with "TEST-", or the
 *                Script Property CP_TEST_SHEET_ID equals this spreadsheet's id.
 *
 * It also pins down that clearTest() removes only rows TestSeed.gs created, and
 * never a pre-existing record or anything derived from one.
 *
 * Every record here is synthetic and lives only inside this file.
 */
const { makeEnv } = require('./mock_gas');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('[PASS] ' + name); }
  else { fail++; console.log('[FAIL] ' + name + (detail ? ' - ' + detail : '')); }
}
function eq(name, got, want) {
  ok(name, JSON.stringify(got) === JSON.stringify(want),
     'got ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want));
}

const GS_T = ['Code.gs', 'Routes.gs', 'Pooling.gs', 'Ops.gs', 'TestSeed.gs'];
const THIS_SHEET = 'MOCK_SPREADSHEET_ID';   // what the mock reports from getId()

/** A sheet holding the four older dummy riders the owner actually has. */
const OLD_DUMMY = [
  { Ref: 'EXAMPLE1', Name: 'Example One',  WhatsApp: '5000000111', Status: 'filling' },
  { Ref: 'SANJ123',  Name: 'Sanj',         WhatsApp: '5000000112', Status: 'filling' },
  { Ref: 'CP008490', Name: 'Older Demo',   WhatsApp: '5000000113', Status: 'filling' },
  { Ref: 'ABHI1223', Name: 'Older Demo 2', WhatsApp: '5000000114', Status: 'filling' }
];

function fresh(opts) {
  const env = makeEnv(GS_T);
  env.sb.setup();
  if (opts && opts.cpEnv !== undefined) env.props.CP_ENV = opts.cpEnv;
  if (opts && opts.ackId !== undefined) env.props.CP_TEST_SHEET_ID = opts.ackId;
  if (opts && opts.leads) env.seed('Leads', opts.leads);
  return env;
}
function grab(fn) { try { fn(); return null; } catch (e) { return e; } }

/**
 * Drivers and Vehicles are deliberately NOT in the TABS schema, so env.seed would
 * create them without a header row. This writes the headers explicitly.
 */
function makeFleetTab(env, name, head, rowObjs) {
  const sh = env.ss.insertSheet(name);
  sh.grid.length = 0;
  sh.appendRow(head);
  (rowObjs || []).forEach(o => sh.appendRow(head.map(h => (o[h] !== undefined ? o[h] : ''))));
  return sh;
}

/* ===================================================================== *
 * 1. PRODUCTION CAN STILL NEVER BE SEEDED OR CLEARED
 * ===================================================================== */
console.log('\n--- 1. PRODUCTION PROTECTION ---');
{
  // No CP_ENV: this is what production looks like.
  let env = fresh({ leads: OLD_DUMMY });
  let e1 = grab(() => env.sb.seedTest());
  ok('seedTest refuses with no CP_ENV', !!e1, 'it did not throw');
  ok('the refusal says this is not a test project', e1 && /not a test project/i.test(e1.message), e1 && e1.message);
  let e2 = grab(() => env.sb.clearTest());
  ok('clearTest refuses with no CP_ENV', !!e2, 'it did not throw');
  eq('the dummy riders are untouched', env.sb.rows_('Leads').length, 4);

  // CP_ENV set to anything else.
  env = fresh({ cpEnv: 'production', leads: OLD_DUMMY });
  ok('seedTest refuses when CP_ENV is "production"', !!grab(() => env.sb.seedTest()));
  ok('clearTest refuses when CP_ENV is "production"', !!grab(() => env.sb.clearTest()));
  eq('still untouched', env.sb.rows_('Leads').length, 4);

  // CP_ENV present but misspelled or padded differently.
  ['Test ', ' TEST', 'testing', 'tst', 'true', '1'].forEach(v => {
    const e = fresh({ cpEnv: v, leads: OLD_DUMMY });
    const thrown = grab(() => e.sb.seedTest());
    // " TEST" and "Test " are trimmed+lowercased to "test" and are accepted on
    // interlock 1, so they must then be stopped by interlock 2 instead.
    ok('CP_ENV="' + v + '" does not seed a sheet that is not confirmed', !!thrown,
       'CP_ENV="' + v + '" got through both interlocks');
  });

  // THE KEY CASE: the acknowledgement property alone must unlock nothing.
  env = fresh({ ackId: THIS_SHEET, leads: OLD_DUMMY });
  ok('CP_TEST_SHEET_ID alone cannot unlock seeding without CP_ENV=test',
     !!grab(() => env.sb.seedTest()), 'it did not throw');
  ok('CP_TEST_SHEET_ID alone cannot unlock clearTest either',
     !!grab(() => env.sb.clearTest()), 'it did not throw');
  eq('and nothing was written or removed', env.sb.rows_('Leads').length, 4);

  // Wrong acknowledgement id: almost certainly the wrong project.
  env = fresh({ cpEnv: 'test', ackId: 'A_DIFFERENT_SHEET_ID', leads: OLD_DUMMY });
  const e3 = grab(() => env.sb.seedTest());
  ok('a CP_TEST_SHEET_ID that does not match this sheet is refused', !!e3, 'it did not throw');
  ok('the mismatch is spelled out', e3 && /does not match this spreadsheet/i.test(e3.message), e3 && e3.message);
  ok('both ids are printed so the mistake is obvious',
     e3 && e3.message.indexOf('A_DIFFERENT_SHEET_ID') >= 0 && e3.message.indexOf(THIS_SHEET) >= 0,
     e3 && e3.message);
  eq('nothing seeded', env.sb.rows_('Leads').length, 4);
}

/* ===================================================================== *
 * 2. THE TWO WAYS INTERLOCK 2 CAN BE SATISFIED
 * ===================================================================== */
console.log('\n--- 2. INTERLOCK 2 ---');
{
  // (a) Empty Leads: nothing to be ambiguous about.
  let env = fresh({ cpEnv: 'test' });
  let chk = env.sb.testEnvCheck();
  ok('an empty sheet needs no acknowledgement', chk.seedingAllowed === true, JSON.stringify(chk));

  // (b) Only TEST- refs: passes automatically, preserving the original behaviour.
  env = fresh({ cpEnv: 'test', leads: [{ Ref: 'TEST-9000', Name: '[TEST] Nine', WhatsApp: '5000009000', Status: 'filling' }] });
  chk = env.sb.testEnvCheck();
  ok('a sheet holding only TEST- refs needs no acknowledgement', chk.seedingAllowed === true, JSON.stringify(chk));
  ok('and it says which path satisfied it', /only TEST- records/i.test(chk.interlock2), chk.interlock2);
  eq('it found no stray refs', chk.nonTestLeadRefCount, 0);

  // (c) Older dummy refs with no acknowledgement: refuse, and say exactly what to do.
  env = fresh({ cpEnv: 'test', leads: OLD_DUMMY });
  const e = grab(() => env.sb.seedTest());
  ok('older dummy refs block seeding until the sheet is confirmed', !!e, 'it did not throw');
  ok('the refusal counts them', e && /4 rider record/.test(e.message), e && e.message);
  ok('the refusal lists examples', e && /EXAMPLE1/.test(e.message) && /CP008490/.test(e.message), e && e.message);
  ok('the refusal names the property to set', e && /CP_TEST_SHEET_ID/.test(e.message), e && e.message);
  ok('the refusal prints this spreadsheet’s own id to paste',
     e && e.message.indexOf(THIS_SHEET) >= 0, e && e.message);
  ok('the refusal points at testPreflight', e && /testPreflight/.test(e.message), e && e.message);
  eq('the four dummy riders are untouched', env.sb.rows_('Leads').length, 4);

  // (d) Correct acknowledgement: proceeds, and reports what it is leaving alone.
  env.props.CP_TEST_SHEET_ID = THIS_SHEET;
  chk = env.sb.testEnvCheck();
  ok('the correct acknowledgement unlocks seeding', chk.seedingAllowed === true, JSON.stringify(chk));
  ok('testEnvCheck says how many records will be left alone',
     /4 pre-existing non-TEST record/.test(chk.interlock2), chk.interlock2);
  eq('testEnvCheck lists the stray refs it found', chk.nonTestLeadRefs.length, 4);
  eq('testEnvCheck echoes CP_TEST_SHEET_ID', chk.CP_TEST_SHEET_ID, THIS_SHEET);
}

/* ===================================================================== *
 * 3. SEEDING NEVER TOUCHES A PRE-EXISTING RECORD
 * ===================================================================== */
console.log('\n--- 3. SEEDING ALONGSIDE OLDER DUMMY DATA ---');
{
  const env = fresh({ cpEnv: 'test', ackId: THIS_SHEET, leads: OLD_DUMMY });
  env.seed('Payments', [{ Ref: 'CP008490', Name: 'Older Demo', Amount: 999, UTR: 'OLDUTR1', Submitted: 'x', Verified: 'y' }]);

  const rep = env.sb.seedTest();
  eq('eight riders are seeded', rep.seeded.Leads, 8);
  eq('Leads holds the 4 old plus the 8 seeded', env.sb.rows_('Leads').length, 12);
  eq('all four pre-existing riders are still present',
     env.sb.rows_('Leads').filter(l => ['EXAMPLE1', 'SANJ123', 'CP008490', 'ABHI1223'].indexOf(String(l.Ref)) >= 0).length, 4);
  ok('a pre-existing name was not edited',
     env.sb.rows_('Leads').filter(l => String(l.Ref) === 'CP008490')[0].Name === 'Older Demo',
     JSON.stringify(env.sb.rows_('Leads').filter(l => String(l.Ref) === 'CP008490')));
  ok('a pre-existing payment was not edited',
     env.sb.rows_('Payments').filter(p => String(p.Ref) === 'CP008490')[0].UTR === 'OLDUTR1',
     JSON.stringify(env.sb.rows_('Payments')));
  eq('seedTest reports what it left alone', rep.leftAlone.preExistingRiders, 4);
  ok('seedTest reports which interlock path was taken', /CP_TEST_SHEET_ID/.test(rep.interlock2), rep.interlock2);

  // Still idempotent with older data present.
  env.sb.seedTest();
  eq('re-seeding does not duplicate riders', env.sb.rows_('Leads').length, 12);
  eq('re-seeding does not duplicate routes', env.sb.rows_('Routes').length, 2);
  eq('re-seeding does not duplicate drivers', env.sb.rows_('Drivers').length, 2);
  eq('re-seeding does not duplicate vehicles', env.sb.rows_('Vehicles').length, 3);
  eq('re-seeding leaves the old riders alone', env.sb.rows_('Leads').filter(l => String(l.Ref) === 'CP008490').length, 1);

  // Zones and Pricing are appended only when absent.
  const zonesBefore = env.sb.rows_('Zones').length;
  env.sb.seedTest();
  eq('Zones are not duplicated', env.sb.rows_('Zones').length, zonesBefore);

  /* ---- clearTest removes only what TestSeed created ---- */
  const cleared = env.sb.clearTest();
  eq('clearTest removed the 8 seeded riders', cleared.removed.Leads, 8);
  eq('the 4 pre-existing riders survive', env.sb.rows_('Leads').length, 4);
  eq('and they are the original four',
     env.sb.rows_('Leads').map(l => String(l.Ref)).sort().join(','),
     'ABHI1223,CP008490,EXAMPLE1,SANJ123');
  eq('the pre-existing payment survives', env.sb.rows_('Payments').length, 1);
  eq('Zones are never removed', env.sb.rows_('Zones').length, 3);
  eq('Pricing is never removed', env.sb.rows_('Pricing').length, 2);
  eq('clearTest reports touching no Zones', cleared.removed.Zones, 0);
}

/* ===================================================================== *
 * 4. DERIVED RECORDS OF A NON-TEST RIDER ARE NEVER REMOVED
 * ===================================================================== */
console.log('\n--- 4. OWNERSHIP OF POOLS, CABS, SCHEDULED CABS, RIDE EVENTS ---');
{
  const env = fresh({ cpEnv: 'test', ackId: THIS_SHEET, leads: OLD_DUMMY });

  env.seed('Pools', [
    { 'Pool ID': 'PL-OLD1', Route: 'R1', 'Login time': '9:00 AM', Seater: 4, Status: 'open',
      Riders: JSON.stringify({ poolId: 'PL-OLD1', members: [{ ref: 'CP008490', seat: 1, days: ['Mon'] }] }) },
    { 'Pool ID': 'PL-MIX1', Route: 'R1', 'Login time': '9:00 AM', Seater: 4, Status: 'open',
      Riders: JSON.stringify({ poolId: 'PL-MIX1', members: [{ ref: 'TEST-0001', seat: 1, days: ['Mon'] },
                                                            { ref: 'CP008490', seat: 2, days: ['Mon'] }] }) },
    { 'Pool ID': 'PL-TST1', Route: 'R1', 'Login time': '9:00 AM', Seater: 4, Status: 'open',
      Riders: JSON.stringify({ poolId: 'PL-TST1', members: [{ ref: 'TEST-0002', seat: 1, days: ['Mon'] }] }) }
  ]);
  env.seed('Cabs', [
    { CabID: 'CB-OLD1', PoolID: 'PL-OLD1', Leg: 'login', Seater: 4, Time: '9:00 AM', Status: 'handed',
      RidersJSON: JSON.stringify([{ cus: 'CP008490', seat: 'Seat 1', st: 'verified' }]) },
    { CabID: 'CB-MIX1', PoolID: 'PL-MIX1', Leg: 'login', Seater: 4, Time: '9:00 AM', Status: 'handed',
      RidersJSON: JSON.stringify([{ cus: 'TEST-0001', seat: 'Seat 1', st: 'verified' },
                                  { cus: 'CP008490', seat: 'Seat 2', st: 'verified' }]) },
    { CabID: 'CB-TST1', PoolID: 'PL-TST1', Leg: 'login', Seater: 4, Time: '9:00 AM', Status: 'handed',
      RidersJSON: JSON.stringify([{ cus: 'TEST-0002', seat: 'Seat 1', st: 'verified' }]) }
  ]);
  env.seed('ScheduledCabs', [
    { CabID: 'CB-OLD1', PoolID: 'PL-OLD1', DriverName: 'Old Driver', VehiclePlate: 'OLD-01' },
    { CabID: 'CB-MIX1', PoolID: 'PL-MIX1', DriverName: 'Mixed Driver', VehiclePlate: 'MIX-01' },
    { CabID: 'CB-TST1', PoolID: 'PL-TST1', DriverName: '[TEST] Driver One', VehiclePlate: 'TEST-AA-01' }
  ]);
  env.seed('RideEvents', [
    { EventID: 'EV-OLD1', Ref: 'CP008490', Event: 'checkin' },
    { EventID: 'EV-TST1', Ref: 'TEST-0002', Event: 'checkin' }
  ]);
  env.seed('Routes', [
    { RouteID: 'R1', Direction: 'login', PickupZones: 'Somewhere', Status: 'approved' },
    { RouteID: 'TEST-RT-Z', Direction: 'login', PickupZones: 'Elsewhere', Status: 'proposed' }
  ]);
  env.seed('RouteStops', [
    { RouteID: 'R1', StopOrder: 1, Zone: 'Somewhere', Lat: 1, Lng: 1 },
    { RouteID: 'TEST-RT-Z', StopOrder: 1, Zone: 'Elsewhere', Lat: 1, Lng: 1 }
  ]);
  makeFleetTab(env, 'Drivers', ['DriverName', 'DriverPhone', 'Active'], [
    { DriverName: 'Old Driver', DriverPhone: '5000000900', Active: 'Yes' },
    { DriverName: '[TEST] Driver One', DriverPhone: '5000000101', Active: 'Yes' }
  ]);
  makeFleetTab(env, 'Vehicles', ['VehiclePlate', 'Seats', 'Active', 'CabType'], [
    { VehiclePlate: 'OLD-01', Seats: 4, Active: 'Yes', CabType: 'Old' },
    { VehiclePlate: 'TEST-AA-01', Seats: 6, Active: 'Yes', CabType: '[TEST] MPV' }
  ]);

  // Dry run first.
  const pf = env.sb.testPreflight();
  eq('preflight would remove only the all-TEST pool', pf.wouldRemove.Pools, 1);
  eq('preflight would keep the old and the mixed pool', pf.wouldKeep.Pools, 2);
  eq('preflight would remove only the all-TEST cab', pf.wouldRemove.Cabs, 1);
  eq('preflight would remove only the TEST ride event', pf.wouldRemove.RideEvents, 1);
  eq('preflight would remove only the TEST route', pf.wouldRemove.Routes, 1);
  eq('preflight would remove only the TEST driver', pf.wouldRemove.Drivers, 1);
  eq('preflight would remove only the TEST vehicle', pf.wouldRemove.Vehicles, 1);
  ok('preflight never offers to remove Zones or Pricing',
     /never removed/.test(String(pf.wouldKeep.Zones)) && /never removed/.test(String(pf.wouldKeep.Pricing)),
     JSON.stringify([pf.wouldKeep.Zones, pf.wouldKeep.Pricing]));
  ok('preflight warns which pre-existing riders are left alone',
     pf.warnings.some(w => /LEFT ALONE/.test(w) && /CP008490/.test(w)), JSON.stringify(pf.warnings));

  const before = JSON.stringify([env.sb.rows_('Leads'), env.sb.rows_('Pools'), env.sb.rows_('Cabs')]);
  env.sb.testPreflight();
  ok('preflight writes nothing',
     JSON.stringify([env.sb.rows_('Leads'), env.sb.rows_('Pools'), env.sb.rows_('Cabs')]) === before);

  // Now the real thing.
  env.sb.clearTest();
  eq('the pool of a non-test rider survives', env.sb.rows_('Pools').filter(p => String(p['Pool ID']) === 'PL-OLD1').length, 1);
  eq('a MIXED pool with one non-test rider survives', env.sb.rows_('Pools').filter(p => String(p['Pool ID']) === 'PL-MIX1').length, 1);
  eq('the all-TEST pool is gone', env.sb.rows_('Pools').filter(p => String(p['Pool ID']) === 'PL-TST1').length, 0);
  eq('the cab of a non-test rider survives', env.sb.rows_('Cabs').filter(c => String(c.CabID) === 'CB-OLD1').length, 1);
  eq('a MIXED cab survives', env.sb.rows_('Cabs').filter(c => String(c.CabID) === 'CB-MIX1').length, 1);
  eq('the all-TEST cab is gone', env.sb.rows_('Cabs').filter(c => String(c.CabID) === 'CB-TST1').length, 0);
  eq('the ScheduledCabs rows of the surviving cabs survive', env.sb.rows_('ScheduledCabs').length, 2);
  ok('and the removed one was the TEST cab’s',
     !env.sb.rows_('ScheduledCabs').some(s => String(s.CabID) === 'CB-TST1'),
     JSON.stringify(env.sb.rows_('ScheduledCabs').map(s => s.CabID)));
  eq('the non-test ride event survives', env.sb.rows_('RideEvents').filter(e => String(e.Ref) === 'CP008490').length, 1);
  eq('the TEST ride event is gone', env.sb.rows_('RideEvents').filter(e => String(e.Ref) === 'TEST-0002').length, 0);
  eq('the non-test route survives', env.sb.rows_('Routes').filter(r => String(r.RouteID) === 'R1').length, 1);
  eq('its stop survives', env.sb.rows_('RouteStops').filter(r => String(r.RouteID) === 'R1').length, 1);
  eq('the non-test driver survives', env.sb.rows_('Drivers').filter(d => String(d.DriverName) === 'Old Driver').length, 1);
  eq('the non-test vehicle survives', env.sb.rows_('Vehicles').filter(v => String(v.VehiclePlate) === 'OLD-01').length, 1);
  eq('all four pre-existing riders survive', env.sb.rows_('Leads').length, 4);
}

/* ===================================================================== *
 * 5. PREFLIGHT IS SAFE AND HONEST EVERYWHERE
 * ===================================================================== */
console.log('\n--- 5. testPreflight AND testEnvCheck ARE READ ONLY ---');
{
  // In a production-shaped project both must report, not throw, and not write.
  const env = fresh({ leads: OLD_DUMMY });
  const pf = env.sb.testPreflight();
  ok('preflight reports a would-be refusal instead of throwing',
     /WOULD REFUSE/.test(pf.interlocks), pf.interlocks);
  ok('the refusal reason is carried through', /not a test project/i.test(pf.interlocks), pf.interlocks);
  eq('preflight wrote nothing in a production-shaped project', env.sb.rows_('Leads').length, 4);

  const chk = env.sb.testEnvCheck();
  eq('testEnvCheck reports seeding as not allowed', chk.seedingAllowed, false);
  eq('testEnvCheck reports CP_ENV as not set', chk.CP_ENV, '(not set)');
  eq('testEnvCheck reports CP_TEST_SHEET_ID as not set', chk.CP_TEST_SHEET_ID, '(not set)');
  ok('testEnvCheck still reports the spreadsheet id so it can be pasted',
     chk.spreadsheetId === THIS_SHEET, chk.spreadsheetId);
  eq('testEnvCheck wrote nothing', env.sb.rows_('Leads').length, 4);

  // A sheet where some existing rows already start with TEST- must be warned about,
  // because clearTest and the tidy-up in seedTest would remove them.
  const env2 = fresh({ cpEnv: 'test', ackId: THIS_SHEET,
    leads: OLD_DUMMY.concat([{ Ref: 'TEST-OLD9', Name: 'Pre-existing but TEST named', WhatsApp: '5000000999', Status: 'filling' }]) });
  const pf2 = env2.sb.testPreflight();
  ok('preflight flags pre-existing rows that already start with TEST-',
     pf2.warnings.some(w => /CHECK THIS/.test(w) && /would be removed/i.test(w)),
     JSON.stringify(pf2.warnings));
  eq('and counts them', pf2.wouldRemove.Leads, 1);
}

console.log('\n=============================================');
console.log('TESTSEED GUARD SUITE: ' + pass + ' / ' + (pass + fail) + ' PASSED');
console.log('=============================================');
process.exit(fail ? 1 : 0);
