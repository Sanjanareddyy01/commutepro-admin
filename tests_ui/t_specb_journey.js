/* SPEC B Tasks 1 + 5: root-cause trace for the three empty New Cabs screens,
   then a full fixture journey asserting each screen after every step and after
   a reload. Runs against Code.gs/Pooling.gs/Ops.gs/Routes.gs via mock_gas.js.

   The three predicates below are copied from admin.html so the assertions test
   the SAME gates the panel uses:
     allPaid(c)      admin.html:3119  c.pay.length>0 && all verified
     ready           admin.html:4754  CABS.filter(allPaid)          -> Allotment
     schedRows       admin.html:4897  SCHED.filter(allPaid && dateOk) -> Scheduled Cabs
*/
const { makeEnv } = require('/home/claude/proj_in/mock_gas.js');
let FAILED=0, N=0;
const A=(c,m)=>{N++;console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c)FAILED++;};
const H=m=>console.log('\n'+m);

const env=makeEnv(['Code.gs','Pooling.gs','Ops.gs','Routes.gs']);

/* ---- admin.html's own gates, mirrored ---- */
function mapCabs(d){
  return (d.cabs||[]).map(c=>{
    let riders=[]; try{riders=JSON.parse(c['RidersJSON']||'[]');}catch(e){}
    return { id:c['CabID'], pool:c['PoolID'], status:c['Status'],
      pay: riders.map(r=>{
        const p=(d.payments||[]).find(x=>String(x['Ref'])===String(r.cus));
        return { cus:r.cus, st:r.st||'none', verified: p? String(p['Verified']||''):'' };
      }) };
  });
}
const allPaid = c => c.pay.length>0 && c.pay.filter(x=>x.st==='verified').length===c.pay.length;
function screens(d){
  const CABS=mapCabs(d);
  const SCHED=(d.scheduledCabs||[]).map(s=>({cab:s['CabID'],dateOk:!!String(s['StartDate']||'')}));
  const ready=CABS.filter(allPaid);
  const schedRows=SCHED.filter(s=>{const c=CABS.find(x=>x.id===s.cab);return c&&allPaid(c)&&s.dateOk;});
  return { cabsAndStatus:CABS.length, allotment:ready.length, scheduledCabs:schedRows.length,
           pools:(d.pools||[]).length, routes:(d.routes||[]).length, leads:(d.leads||[]).length };
}
const show=s=>'  -> Cabs and status: '+s.cabsAndStatus+' | Allotment: '+s.allotment+
             ' | Scheduled Cabs: '+s.scheduledCabs+'   (pools '+s.pools+', routes '+s.routes+', leads '+s.leads+')';

/* ===================== STAGE 0: empty sheet ===================== */
H('== STAGE 0: freshly connected sheet, nothing in it ==');
let d=env.get('adminPools');
A(d.ok===true,'adminPools answers ok');
const EXPECTED_KEYS=['leads','pools','cabs','scheduledCabs','zones','pricing','payments','routes',
  'routeStops','rideEvents','drivers','vehicles','fleetNotes','refunds','settings','timerLastRun'];
const missing=EXPECTED_KEYS.filter(k=>!(k in d));
A(missing.length===0,'every key admin.html expects is present'+(missing.length?' MISSING: '+missing.join(','):''));
let s=screens(d); console.log(show(s));
A(s.cabsAndStatus===0 && s.allotment===0 && s.scheduledCabs===0,
  'all three screens empty, as expected with no data');

/* ===================== STAGE 1: riders, but NO approved route ===================== */
H('== STAGE 1: 6 riders in Leads, Routes tab empty (this is the real blocker) ==');
const RIDERS=[
  {Ref:'FX-0001',Name:'Rider One',  WhatsApp:'5000000001',Home:'Uppal','Home pin':'17.40580, 78.55910',Office:'Hitech City','Office pin':'17.44860, 78.39080','Login time':'09:00 AM',Days:'Mon to Fri',Seater:4,Status:'filling',Step:5},
  {Ref:'FX-0002',Name:'Rider Two',  WhatsApp:'5000000002',Home:'Uppal','Home pin':'17.40580, 78.55910',Office:'Hitech City','Office pin':'17.44860, 78.39080','Login time':'09:00 AM',Days:'Mon to Fri',Seater:4,Status:'filling',Step:5},
  {Ref:'FX-0003',Name:'Rider Three',WhatsApp:'5000000003',Home:'Uppal','Home pin':'17.40580, 78.55910',Office:'Hitech City','Office pin':'17.44860, 78.39080','Login time':'09:00 AM',Days:'Mon to Fri',Seater:4,Status:'filling',Step:5},
  {Ref:'FX-0004',Name:'Rider Four', WhatsApp:'5000000004',Home:'Uppal','Home pin':'17.40580, 78.55910',Office:'Hitech City','Office pin':'17.44860, 78.39080','Login time':'09:00 AM',Days:'Mon to Fri',Seater:4,Status:'filling',Step:5},
  {Ref:'FX-0005',Name:'Rider Five', WhatsApp:'5000000005',Home:'Medipally','Home pin':'17.42000, 78.57000',Office:'Hitech City','Office pin':'17.44860, 78.39080','Login time':'09:30 AM',Days:'Mon to Fri',Seater:4,Status:'filling',Step:5},
  {Ref:'FX-0006',Name:'Rider Six',  WhatsApp:'5000000006',Home:'Medipally','Home pin':'17.42000, 78.57000',Office:'Hitech City','Office pin':'17.44860, 78.39080','Login time':'09:30 AM',Days:'Mon to Fri',Seater:4,Status:'filling',Step:5}
];
env.seed('Leads',RIDERS);
/* NOTE: Type must be exactly 'pickup' or 'drop' (Routes.gs routeZoneLists_), and
   Active must be 'yes'. A zone typed 'office' is invisible to pooling. */
env.seed('Zones',[{Zone:'Uppal',Type:'pickup',Active:'yes'},{Zone:'Medipally',Type:'pickup',Active:'yes'},{Zone:'Hitech City',Type:'drop',Active:'yes'}]);
let plan=env.get('poolPlan');
A(plan.ok!==false,'poolPlan answers');
const groups0=(plan.groups||[]).length;
console.log('  poolPlan groups with no approved route: '+groups0);
A(groups0===0,'NO pools can form without an approved route -- the upstream blocker');
d=env.get('adminPools'); s=screens(d); console.log(show(s));
A(s.leads===6,'the 6 riders DID reach the sheet (so registration is fine)');
A(s.cabsAndStatus===0,'"Cabs and status" empty because there are no Cabs rows');

/* ===================== STAGE 2: approve 2 routes ===================== */
H('== STAGE 2: two approved routes ==');
env.seed('Routes',[
  {RouteID:'RT-0001',Direction:'login',PickupZones:'Uppal',StartLat:17.4058,StartLng:78.5591,DistanceMeters:18000,Duration:2400,Status:'approved',Created:'2026-12-01',ApprovedBy:'Owner',ApprovedAt:'2026-12-01'},
  {RouteID:'RT-0002',Direction:'login',PickupZones:'Medipally',StartLat:17.4200,StartLng:78.5700,DistanceMeters:20000,Duration:2600,Status:'approved',Created:'2026-12-01',ApprovedBy:'Owner',ApprovedAt:'2026-12-01'}
]);
/* Handover also needs a Pricing row for each Home zone x Office zone pair,
   otherwise handoverPool_ refuses with price_missing per rider. */
env.seed('Pricing',[
  {'Home zone':'Uppal','Office zone':'Hitech City','3 seater':300,'4 seater':240,'6 seater':200},
  {'Home zone':'Medipally','Office zone':'Hitech City','3 seater':320,'4 seater':260,'6 seater':210}
]);
/* A route with no RouteStops can never match a rider: checkRouteMatch_ requires the
   rider's drop zone to appear in that route's stop list (Routes.gs:68-69). */
plan=env.get('poolPlan');
console.log('  with routes approved but NO RouteStops: groups='+((plan.groups||[]).length)+
  ', first exclusion reason='+JSON.stringify(((plan.excluded||[])[0]||{}).reason));
A((plan.groups||[]).length===0,'an approved route with no RouteStops rows still yields NO pools');
env.seed('RouteStops',[
  {RouteID:'RT-0001',StopOrder:1,Zone:'Hitech City',Lat:17.4486,Lng:78.3908},
  {RouteID:'RT-0002',StopOrder:1,Zone:'Hitech City',Lat:17.4486,Lng:78.3908}
]);
plan=env.get('poolPlan');
const groups=(plan.groups||[]);
console.log('  poolPlan groups now: '+groups.length+(groups.length?' ('+groups.map(g=>(g.route||g.routeId||'?')+':'+((g.riders||g.members||[]).length)+' riders').join(', ')+')':''));
A(groups.length>0,'pools can now form -- the ONLY thing that changed is route approval');

/* ===================== STAGE 3: create the pools ===================== */
H('== STAGE 3: create pools ==');
let made=0;
let firstErr='';
groups.forEach(g=>{
  const res=env.get('createPool',{ leg:g.leg, routeId:g.routeId, time:g.time, seater:g.seater,
    refs:(g.members||[]).map(m=>m.ref).join(',') });
  if(res && res.ok) made++; else if(!firstErr) firstErr=JSON.stringify(res).slice(0,160);
});
if(firstErr) console.log('  createPool error: '+firstErr);
d=env.get('adminPools');
console.log('  Pools rows: '+(d.pools||[]).length);
A((d.pools||[]).length>0,'Pools tab now has rows (created '+made+' via createPool)');
s=screens(d); console.log(show(s));
A(s.cabsAndStatus===0,'"Cabs and status" STILL empty -- a pool is not a cab until handover');

/* ===================== STAGE 4: handover -> Cabs ===================== */
H('== STAGE 4: hand a pool over -> this is what fills "Cabs and status" ==');
const pool1=(d.pools||[])[0];
if(!pool1){ console.log('  no pool to hand over -- stopping here'); console.log('\nSPEC B JOURNEY: '+(N-FAILED)+' / '+N+' ('+FAILED+' FAILED)'); process.exit(1); }
const ho=env.get('handoverPool',{pool:pool1['Pool ID'],poolId:pool1['Pool ID']});
console.log('  handoverPool: '+JSON.stringify(ho).slice(0,140));
d=env.get('adminPools'); s=screens(d); console.log(show(s));
A(s.cabsAndStatus>0,'"Cabs and status" is now POPULATED ('+s.cabsAndStatus+' cab)');
A(s.allotment===0,'"Allotment" still empty -- needs every rider payment verified');
A(s.scheduledCabs===0,'"Scheduled Cabs" still empty -- needs a confirmed date');

/* ===================== STAGE 5: payments -> Allotment ===================== */
H('== STAGE 5: verify the payments -> this is what fills "Allotment" ==');
const cab1=(d.cabs||[])[0];
if(!cab1){ console.log('  no cab to pay for -- stopping here'); console.log('\nSPEC B JOURNEY: '+(N-FAILED)+' / '+N+' ('+FAILED+' FAILED)'); process.exit(1); }
let ridersOf=[]; try{ridersOf=JSON.parse(cab1['RidersJSON']||'[]');}catch(e){}
console.log('  cab '+cab1['CabID']+' carries '+ridersOf.length+' rider(s)');
ridersOf.forEach((r,i)=>{
  env.seed('Payments',[{Ref:r.cus,Name:'Rider',Amount:2400,UTR:'UTRFX'+(i+1),Submitted:'2026-12-02'}]);
  const ap=env.get('approvePayment',{ref:r.cus,utr:'UTRFX'+(i+1),cab:cab1['CabID']});
  if(i===0) console.log('  approvePayment reply: '+JSON.stringify(ap).slice(0,120));
});
d=env.get('adminPools'); s=screens(d); console.log(show(s));
const c1=mapCabs(d).find(c=>c.id===cab1['CabID']);
console.log('  cab payment states: '+JSON.stringify((c1||{}).pay||[]).slice(0,200));
A(s.allotment>0,'"Allotment" is now POPULATED ('+s.allotment+' cab ready)');

/* ===================== STAGE 6: allotment -> Scheduled Cabs ===================== */
H('== STAGE 6: save the allotment -> this is what fills "Scheduled Cabs" ==');
/* Drivers and Vehicles are the owner's own tabs and are NOT in Code.gs TABS, so
   env.seed() would create them without a header row. They need explicit headers. */
function fleetTab(name, headers, objs){
  const sh=env.ensure(name);
  sh.grid.length=0;
  sh.appendRow(headers);
  objs.forEach(o=>sh.appendRow(headers.map(h=>o[h]!==undefined?o[h]:'')));
}
fleetTab('Drivers',['DriverName','DriverPhone','Active'],
  [{DriverName:'Fixture Driver',DriverPhone:'5000000111',Active:'yes'}]);
fleetTab('Vehicles',['VehiclePlate','Seats','Active','CabType'],
  [{VehiclePlate:'TS00XX0001',Seats:4,Active:'yes',CabType:'Sedan'}]);
const al=env.get('saveAllotment',{cab:cab1['CabID'],cabId:cab1['CabID'],
  driverName:'Fixture Driver',driverPhone:'5000000111',vehiclePlate:'TS00XX0001',
  otpMorning:'1111',otpEvening:'2222',startDate:'2026-12-15',endDate:'2027-01-15'});
console.log('  saveAllotment reply: '+JSON.stringify(al).slice(0,220));
d=env.get('adminPools'); s=screens(d); console.log(show(s));
A((d.scheduledCabs||[]).length>0,'ScheduledCabs tab has a row ('+(d.scheduledCabs||[]).length+')');
A(s.scheduledCabs>0,'"Scheduled Cabs" is now POPULATED ('+s.scheduledCabs+')');

/* ===================== STAGE 7: reload ===================== */
H('== STAGE 7: reload the panel (fresh adminPools) -- does it survive? ==');
const d2=env.get('adminPools'); const s2=screens(d2); console.log(show(s2));
A(s2.cabsAndStatus===s.cabsAndStatus,'"Cabs and status" survives reload');
A(s2.allotment===s.allotment,'"Allotment" survives reload');
A(s2.scheduledCabs===s.scheduledCabs,'"Scheduled Cabs" survives reload (SCHED is rehydrated from scheduledCabs)');

/* ===================== STAGE 8: refund path ===================== */
H('== STAGE 8: take a paid rider out -> refund Pending -> Processed ==');
const victim=ridersOf[0];
const out=env.get('takeOutRider',{cab:cab1['CabID'],cabId:cab1['CabID'],ref:victim.cus,reason:'fixture test'});
console.log('  takeOutRider: '+JSON.stringify(out).slice(0,160));
let refs=env.get('listRefunds');
let list=(refs.refunds||refs.list||[]);
console.log('  refunds: '+JSON.stringify(list).slice(0,220));
A(list.length>0,'a refund row was raised for the paid rider who was removed');
if(list.length){
  const pend=list.filter(r=>String(r['Status']||r.status||'').toLowerCase()==='pending');
  A(pend.length>0,'the refund starts as Pending');
  const rid=list[0]['RefundID']||list[0].id;
  const mk=env.get('markRefunded',{refund:rid,refundId:rid,refundRef:'RFX001',by:'Owner'});
  console.log('  markRefunded: '+JSON.stringify(mk).slice(0,140));
  refs=env.get('listRefunds'); list=(refs.refunds||refs.list||[]);
  const done=list.filter(r=>/process/i.test(String(r['Status']||r.status||'')));
  A(done.length>0,'the refund moves to Processed');
}

console.log('\n================================================');
console.log('SPEC B JOURNEY: '+(N-FAILED)+' / '+N+(FAILED?'  ('+FAILED+' FAILED)':'  ALL PASSED'));
process.exit(FAILED?1:0);
