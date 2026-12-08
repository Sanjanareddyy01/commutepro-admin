/**
 * CommutePro — Ops module (STAGING ONLY, not deployed). Fourth file next to Code.gs, Routes.gs, Pooling.gs.
 * handoverPool: pool -> real cab with timers. setWaitlist: waitlist <-> filling with service-area checks.
 * setZone / setPrice: Zones and Pricing are the authoritative configuration; changes persist to the sheet.
 */

/** Price per rider per day for this rider's zones and the pool's seater. Ambiguous or missing = refuse. */
function priceFor_(lead, seater, pricing, zones) {
  var col = seater + ' seater';
  var homes = zonesFromLabel_(lead['Home'], zones.pickup).map(function (z) { return z.toLowerCase(); });
  var offs = zonesFromLabel_(lead['Office'], zones.drop).map(function (z) { return z.toLowerCase(); });
  var vals = [];
  pricing.forEach(function (r) {
    if (homes.indexOf(String(r['Home zone']).toLowerCase()) >= 0 && offs.indexOf(String(r['Office zone']).toLowerCase()) >= 0) {
      var v = Number(r[col]);
      if (v > 0 && vals.indexOf(v) < 0) vals.push(v);
    }
  });
  if (vals.length !== 1) return { ok: false, reason: vals.length ? 'price_ambiguous' : 'price_missing' };
  return { ok: true, perDay: vals[0] };
}

function handoverPool_(p) {
  var poolId = String(p.poolId || '').trim();
  if (!poolId) return { ok: false, error: 'poolId is required' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var shP = ss.getSheetByName('Pools'), pool = shP ? rows_('Pools').filter(function (r) { return String(r['Pool ID']) === poolId; })[0] : null;
    if (!pool) return { ok: false, error: 'Pool not found: ' + poolId };
    if (String(pool['Status']).toLowerCase() !== 'open') return { ok: false, error: 'Only an open pool can be handed over' };
    var j; try { j = JSON.parse(String(pool['Riders'] || '{}')); } catch (e) { return { ok: false, error: 'Pool record is unreadable' }; }
    var seater = Number(pool['Seater']), members = j.members || [], leg = j.leg;

    /* A seat may be shared by riders who travel on different weekdays. The only hard
       rule is that no seat is double-booked on the same weekday.
       This replaces the old requirement that every seat x weekday cell be filled.
       Under that rule a pool of riders who all travel Mon-Wed covered 12 of 20
       seat-days and could NEVER be handed over, however many riders joined, because
       Thursday and Friday had no demand to fill them. */
    var cells = {}, clash = false, clashAt = '';
    members.forEach(function (m) {
      (m.days || []).forEach(function (d) {
        var k = m.seat + '|' + d;
        if (cells[k]) { clash = true; clashAt = 'seat ' + m.seat + ' on ' + d; }
        cells[k] = true;
      });
    });
    var covered = Object.keys(cells).length;
    if (clash) return { ok: false, error: 'Two riders hold the same seat on the same day (' + clashAt + ')' };
    if (!covered) return { ok: false, error: 'This pool has no rider travelling on any weekday' };

    var routes = rows_('Routes'), route = routes.filter(function (r) { return String(r['RouteID']) === String(j.routeId); })[0];
    if (!route || String(route['Status'] || '').trim().toLowerCase() !== 'approved') return { ok: false, error: 'The route for this pool is no longer approved' };
    var zones = routeZoneLists_(), lim = routeLimits_(), pricing = rows_('Pricing');
    var inCabs = {};
    rows_('Cabs').forEach(function (c) {
      if (String(c['Status']).toLowerCase() === 'dismissed') return;
      try { JSON.parse(String(c['RidersJSON'] || '[]')).forEach(function (x) { if (x && x.cus) inCabs[x.cus + '|' + c['Leg'] + '|' + normTimeStr_(String(c['Time']))] = true; }); } catch (e) {}
    });
    var total = 0, riders = [], problems = [];
    members.forEach(function (m) {
      var lead = rows_('Leads').filter(function (l) { return String(l['Ref']) === m.ref; })[0];
      if (!lead) { problems.push(m.ref + ': rider not found'); return; }
      if (String(lead['Status']) !== 'filling') { problems.push(m.ref + ': status is ' + lead['Status'] + ', not filling'); return; }
      if (inCabs[m.ref + '|' + leg + '|' + j.time]) { problems.push(m.ref + ': already in a cab'); return; }
      var rm = checkRouteMatch_(lead, leg, route, zones, lim);
      if (!rm.ok) { problems.push(m.ref + ': ' + rm.reason); return; }
      var pr = priceFor_(lead, seater, pricing, zones);
      if (!pr.ok) { problems.push(m.ref + ': ' + pr.reason); return; }
      total += pr.perDay * m.days.length;
      riders.push({ cus: m.ref, seat: 'Seat ' + m.seat, st: 'none', utr: '' });
    });
    if (problems.length) return { ok: false, error: 'Cannot hand over: ' + problems.join('; ') };

    var cabId = String(p.cabId || uniqueId_('CB-', 'Cabs', 'CabID'));
    var shC = ss.getSheetByName('Cabs') || ensureSheet_(ss, 'Cabs');
    if (rows_('Cabs').some(function (c) { return String(c['CabID']) === cabId; })) return { ok: false, error: 'Cab ' + cabId + ' already exists.' };
    var handedAt = nowIso_();
    riders.forEach(function (r) { r.timerStart = handedAt; });
    var stops = routeStopsOf_(String(route['RouteID'])), last = stops.length ? String(stops[stops.length - 1]['Zone']) : '';
    routeAppend_(shC, { CabID: cabId, PoolID: poolId, Leg: leg, Seater: seater, Time: String(pool['Login time']),
      Route: String(route['PickupZones']).split('|').join(' / ') + (last ? ' \u2192 ' + last : ''), Venue: last, Price: total,
      HandedAt: handedAt, Status: 'handed', RidersJSON: JSON.stringify(riders), AllottedDate: '' });
    routeSetCells_(shP, rowNoByCol_(shP, 'Pool ID', poolId), { Status: 'handed' });
    return { ok: true, cabId: cabId, poolId: poolId, price: total, riders: riders.length, handedAt: handedAt };
  } finally { lock.releaseLock(); }
}

function setWaitlist_(p) {
  var ref = String(p.ref || '').trim(), to = String(p.status || '').toLowerCase();
  if (!ref || (to !== 'waitlist' && to !== 'filling')) return { ok: false, error: 'ref and status (waitlist or filling) are required' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Leads');
    var n = sh ? rowNoByCol_(sh, 'Ref', ref) : -1;
    if (n < 0) return { ok: false, error: 'Rider not found: ' + ref };
    var lead = rows_('Leads').filter(function (l) { return String(l['Ref']) === ref; })[0], cur = String(lead['Status']);
    if (cur === to) return { ok: true, ref: ref, status: to, unchanged: true };
    if (cur !== 'waitlist' && cur !== 'filling') return { ok: false, error: 'A rider with status "' + cur + '" cannot be moved here' };
    if (to === 'filling') {
      var z = routeZoneLists_();
      if (!zonesFromLabel_(lead['Home'], z.pickup).length) return { ok: false, error: 'Home is not in an active pickup zone, so this rider cannot enter pooling' };
      if (!zonesFromLabel_(lead['Office'], z.drop).length) return { ok: false, error: 'Office is not in an active drop zone, so this rider cannot enter pooling' };
    }
    routeSetCells_(sh, n, { Status: to, Updated: nowIso_() });
    return { ok: true, ref: ref, status: to };
  } finally { lock.releaseLock(); }
}

function setZone_(p) {
  var zone = String(p.zone || '').trim(), type = String(p.type || ''), active = String(p.active || '');
  if (!zone || (type !== 'Pickup' && type !== 'Drop') || (active !== 'Yes' && active !== 'No')) return { ok: false, error: 'zone, type (Pickup or Drop) and active (Yes or No) are required' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('Zones') || ensureSheet_(ss, 'Zones');
    var existing = rows_('Zones'), idx = -1;
    existing.forEach(function (r, i) { if (String(r['Zone']).toLowerCase() === zone.toLowerCase() && String(r['Type']) === type) idx = i; });
    if (active === 'No') {
      var inUse = rows_('Routes').filter(function (r) { return String(r['Status']) === 'approved' &&
        (String(r['PickupZones']).toLowerCase().split('|').indexOf(zone.toLowerCase()) >= 0 ||
         routeStopsOf_(String(r['RouteID'])).some(function (s) { return String(s['Zone']).toLowerCase() === zone.toLowerCase(); })); });
      if (inUse.length) return { ok: false, error: 'Zone is used by approved route(s): ' + inUse.map(function (r) { return r['RouteID']; }).join(', ') + '. Retire them first.' };
    }
    if (idx >= 0) routeSetCells_(sh, idx + 2, { Active: active });
    else routeAppend_(sh, { Zone: zone, Type: type, Active: active });
    return { ok: true, zone: zone, type: type, active: active, created: idx < 0 };
  } finally { lock.releaseLock(); }
}

function setPrice_(p) {
  var home = String(p.homeZone || '').trim(), off = String(p.officeZone || '').trim(), seater = Number(p.seater), price = Number(p.price);
  if (!home || !off || [3, 4, 6].indexOf(seater) < 0 || !(price > 0) || price > 5000 || Math.floor(price) !== price)
    return { ok: false, error: 'homeZone, officeZone, seater (3, 4 or 6) and a whole-number price from 1 to 5000 are required' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('Pricing') || ensureSheet_(ss, 'Pricing');
    var z = rows_('Zones');
    var has = function (name, type) { return z.some(function (r) { return String(r['Zone']).toLowerCase() === name.toLowerCase() && String(r['Type']) === type; }); };
    if (!has(home, 'Pickup') || !has(off, 'Drop')) return { ok: false, error: 'Both zones must exist in the Zones tab (home = Pickup, office = Drop)' };
    var idx = -1;
    rows_('Pricing').forEach(function (r, i) { if (String(r['Home zone']).toLowerCase() === home.toLowerCase() && String(r['Office zone']).toLowerCase() === off.toLowerCase()) idx = i; });
    var col = seater + ' seater';
    if (idx >= 0) routeSetCells_(sh, idx + 2, (function () { var o = {}; o[col] = price; return o; })());
    else { var o2 = { 'Home zone': home, 'Office zone': off }; o2[col] = price; routeAppend_(sh, o2); }
    return { ok: true, homeZone: home, officeZone: off, seater: seater, price: price, created: idx < 0 };
  } finally { lock.releaseLock(); }
}

/* ---------------- Rider Panel status (public, but only for the rider whose ref AND phone match) ---------------- */
function riderStatus_(p) {
  var ref = String(p.ref || '').trim(), digits = String(p.phone || '').replace(/\D/g, '').slice(-10);
  if (!ref || digits.length < 10) return { ok: false, error: 'ref and phone are required' };
  var lead = rows_('Leads').filter(function (l) { return String(l['Ref']) === ref; })[0];
  if (!lead || String(lead['WhatsApp']).replace(/\D/g, '').slice(-10) !== digits) return { ok: false, error: 'No matching rider' };
  var sched = rows_('ScheduledCabs'), cabs = [];
  rows_('Cabs').forEach(function (c) {
    var arr; try { arr = JSON.parse(String(c['RidersJSON'] || '[]')); } catch (e) { return; }
    var seat = arr.filter(function (x) { return x && String(x.cus) === ref; })[0];
    if (!seat) return;
    var dismissed = String(c['Status']).toLowerCase() === 'dismissed';
    var h = seat.timerStart ? (Date.now() - Date.parse(seat.timerStart)) / 3600000 : null;
    var al = dismissed ? null : sched.filter(function (s) { return String(s['CabID']) === String(c['CabID']); })[0];
    cabs.push({ cabId: c['CabID'], leg: c['Leg'], time: c['Time'], route: c['Route'], cabStatus: c['Status'], seat: seat.seat || '', payment: seat.st || '',
      timerStart: seat.timerStart || '', hoursLeft: h === null || isNaN(h) ? null : Math.max(0, Math.round((24 - h) * 10) / 10),
      allotment: al ? { driverName: al['DriverName'], driverPhone: al['DriverPhone'], plate: al['VehiclePlate'], cabType: al['CabType'],
        otpMorning: al['OTPMorning'], otpEvening: al['OTPEvening'], startDate: al['StartDate'], endDate: al['EndDate'] } : null });
  });
  return { ok: true, ref: ref, status: String(lead['Status']), pay: payStatus_(ref), cabs: cabs };
}

/** Admin: does the hourly expiry trigger exist on THIS project? (run it on staging to verify) */
function triggerStatus_() {
  var t = ScriptApp.getProjectTriggers().filter(function (x) { return x.getHandlerFunction() === 'checkExpiredTimers'; });
  return { ok: true, installed: t.length === 1, count: t.length, intervalHours: t.length ? (t[0].getIntervalHours ? t[0].getIntervalHours() : null) : null,
    note: t.length === 0 ? 'Missing: run setup() once from the Apps Script editor.' : t.length > 1 ? 'Duplicates found: remove extras in Triggers.' : '' };
}

/* ---------------- Rider check-in/check-out persistence ---------------- */
function recordRideEvent_(p) {
  var ref = String(p.ref || '').trim();
  var digits = String(p.phone || '').replace(/\D/g, '').slice(-10);
  var event = String(p.event || '').trim().toLowerCase();
  if (!ref || digits.length < 10 || !event) {
    return { ok: false, error: 'ref, phone, and event are required' };
  }
  if (['checkin', 'checkout', 'onride', 'done'].indexOf(event) < 0) {
    return { ok: false, error: 'Invalid event type. Supported: checkin, checkout' };
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var lead = rows_('Leads').filter(function (l) { return String(l['Ref']) === ref; })[0];
    if (!lead || String(lead['WhatsApp']).replace(/\D/g, '').slice(-10) !== digits) {
      return { ok: false, error: 'No matching rider' };
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var shEvents = ss.getSheetByName('RideEvents') || ensureSheet_(ss, 'RideEvents');
    var evId = 'EV-' + Date.now().toString(36).toUpperCase();
    var now = nowIso_();
    routeAppend_(shEvents, {
      'EventID': evId,
      'Ref': ref,
      'Name': lead['Name'] || '',
      'Phone': lead['WhatsApp'] || '',
      'Event': event,
      'Timestamp': now,
      'Status': 'recorded'
    });
    return { ok: true, eventId: evId, ref: ref, event: event, recordedAt: now };
  } finally {
    lock.releaseLock();
  }
}
