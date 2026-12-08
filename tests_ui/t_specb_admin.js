/* SPEC B Tasks 2+3 verified in a real browser: connect admin.html to a mocked
   /exec that serves adminPools output from mock_gas.js, then read what the panel
   actually says. */
const { chromium } = require('playwright');
const path=require('path');
const { makeEnv } = require('/home/claude/proj_in/mock_gas.js');
const FILE='file://'+path.resolve('/home/claude/proj_in/admin.html');
let FAILED=0,N=0;
const A=(c,m)=>{N++;console.log((c?'  PASS  ':'  FAIL  ')+m);if(!c)FAILED++;};

/* --- three sheet states --- */
function stateEmpty(){ return makeEnv(['Code.gs','Pooling.gs','Ops.gs','Routes.gs']); }
function stateRidersNoRoutes(){
  const env=makeEnv(['Code.gs','Pooling.gs','Ops.gs','Routes.gs']);
  env.seed('Leads',[1,2,3].map(i=>({Ref:'FX-000'+i,Name:'R'+i,WhatsApp:'500000000'+i,
    Home:'Uppal','Home pin':'17.40580, 78.55910',Office:'Hitech City','Office pin':'17.44860, 78.39080',
    'Login time':'09:00 AM',Days:'Mon to Fri',Seater:4,Status:'filling',Step:5})));
  env.seed('Zones',[{Zone:'Uppal',Type:'pickup',Active:'yes'},{Zone:'Hitech City',Type:'drop',Active:'yes'}]);
  env.seed('Pricing',[{'Home zone':'Uppal','Office zone':'Hitech City','3 seater':300,'4 seater':240,'6 seater':200}]);
  return env;
}
function stateRoutesNoStops(){
  const env=stateRidersNoRoutes();
  env.seed('Routes',[{RouteID:'RT-0001',Direction:'login',PickupZones:'Uppal',StartLat:17.4058,
    StartLng:78.5591,DistanceMeters:18000,Duration:2400,Status:'approved',Created:'2026-12-01'}]);
  return env;
}

async function connect(env, opts){
  const o=opts||{};
  const br=await chromium.launch({args:['--no-sandbox']});
  const ctx=await br.newContext({viewport:{width:1280,height:1000}});
  const page=await ctx.newPage();
  const errs=[];
  page.on('pageerror',e=>errs.push('PAGEERROR: '+e.message.slice(0,220)));
  page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push(m.text().slice(0,220));});
  await page.route('**://*.tile.openstreetmap.org/**',r=>r.abort());
  await page.route('**://script.google.com/**',route=>{
    let body=env.get('adminPools');
    if(o.dropKeys) o.dropKeys.forEach(k=>{ delete body[k]; });
    if(o.version!==undefined) body.scriptVersion=o.version;
    route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto(FILE); await page.waitForTimeout(1200);
  // go to the Connect screen
  await page.evaluate(()=>{ const b=document.querySelector('[data-nav="conn"]'); if(b) b.click(); });
  await page.waitForTimeout(500);
  if(!(await page.$('#connurl'))){
    await page.evaluate(()=>{ if(typeof S!=='undefined'){ S.nav='conn'; if(typeof render==='function') render(); } });
    await page.waitForTimeout(500);
  }
  await page.fill('#connurl','https://script.google.com/macros/s/AKfycbTEST/exec').catch(()=>{});
  await page.fill('#connkey','test-secret').catch(()=>{});
  await page.click('[data-connect="1"]').catch(()=>{});
  await page.waitForTimeout(1800);
  const text=await page.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
  return {br,page,errs,text};
}

(async()=>{
  console.log('== TASK 2: healthy, current deployment ==');
  let s=await connect(stateEmpty(),{version:'2026-12-08.1'});
  A(/Script version: 2026-12-08\.1/.test(s.text),'connect screen reports the script version');
  A(/15 of 15 keys present|Nothing is missing/.test(s.text),'reports all keys present');
  A(!/Redeploy the Apps Script Web App/.test(s.text),'no redeploy warning when current');
  A(s.errs.length===0,'no page errors ('+(s.errs.join(' | ')||'none')+')');
  await s.br.close();

  console.log('\n== TASK 2: stale deployment (Phase 1 keys absent) ==');
  s=await connect(stateEmpty(),{dropKeys:['scheduledCabs','routes','refunds'],version:undefined});
  A(/Missing: scheduledCabs, routes, refunds/.test(s.text),'names exactly which keys are missing');
  A(/Redeploy the Apps Script Web App as a NEW VERSION/.test(s.text),
    'says to redeploy as a NEW VERSION');
  A(/old \/exec URL is still serving the previous code/.test(s.text),
    'explains the old /exec is serving previous code');
  A(/Manage deployments/.test(s.text),'gives the exact click path');
  await s.br.close();

  console.log('\n== TASK 2: version mismatch alone ==');
  s=await connect(stateEmpty(),{version:'2026-11-01.3'});
  A(/Script version: 2026-11-01\.3/.test(s.text),'reports the older version it got');
  A(/Redeploy the Apps Script Web App as a NEW VERSION/.test(s.text),
    'a version mismatch alone triggers the redeploy instruction');
  await s.br.close();

  console.log('\n== TASK 3: empty states name the real blocker ==');
  s=await connect(stateEmpty(),{version:'2026-12-08.1'});
  A(/No riders have registered yet/.test(s.text),'empty sheet -> "No riders have registered yet"');
  await s.br.close();

  s=await connect(stateRidersNoRoutes(),{version:'2026-12-08.1'});
  A(/No route is approved/.test(s.text),'riders but no approved route -> names the route gate');
  A(/none has Status "approved"/.test(s.text),'explains what is wrong with the Routes tab');
  await s.br.close();

  s=await connect(stateRoutesNoStops(),{version:'2026-12-08.1'});
  A(/any RouteStops rows/.test(s.text),'approved route with no stops -> names the RouteStops gate');
  A(/RouteID, StopOrder, Zone, Lat, Lng/.test(s.text),'tells you which columns to add');
  await s.br.close();

  console.log('\n================================================');
  console.log('SPEC B ADMIN: '+(N-FAILED)+' / '+N+(FAILED?'  ('+FAILED+' FAILED)':'  ALL PASSED'));
  process.exit(FAILED?1:0);
})();
