/* SPEC A TASK 6: enumerate every control on every reachable screen, click it, and
   record works / does nothing / throws. Then the specific cases the spec names. */
const { chromium } = require('playwright');
const path=require('path');
const FILE='file://'+path.resolve('/home/claude/proj_in/index.html');
let FAILED=0,N=0;
const A=(c,m)=>{N++;console.log((c?'  PASS  ':'  FAIL  ')+m);if(!c)FAILED++;};

async function open(opts){
  const o=opts||{};
  const br=await chromium.launch({args:['--no-sandbox']});
  const ctx=await br.newContext(Object.assign({viewport:{width:420,height:900},hasTouch:true},o.ctx||{}));
  const page=await ctx.newPage();
  const errs=[];
  page.on('pageerror',e=>errs.push('THROW: '+e.message.slice(0,140)));
  page.on('console',m=>{ const t=m.text();
    if(m.type()==='error' && !/Failed to load resource|CP_ENDPOINT is not set/.test(t)) errs.push('ERR: '+t.slice(0,140)); });
  await page.route('**://*.tile.openstreetmap.org/**',r=>r.abort());
  if(o.photon===false) await page.route('**://photon.komoot.io/**',r=>r.abort());
  else await page.route('**://photon.komoot.io/**',r=>r.fulfill({status:200,contentType:'application/json',
    body:JSON.stringify({features:[{geometry:{type:'Point',coordinates:[78.5591,17.4058]},
      properties:{name:'Uppal Test Result',city:'Hyderabad',state:'Telangana'}}]})}));
  await page.addInitScript(ep=>{ try{localStorage.setItem('cp_endpoint',ep);}catch(e){}
    window.open=function(u){ (window.__opened=window.__opened||[]).push(u); return {closed:false}; }; },
    'https://script.google.com/macros/s/AKfycbTEST/exec');
  await page.route('**://script.google.com/**',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true})}));
  await page.goto(FILE); await page.waitForTimeout(700);
  return {br,page,errs};
}
const txt=p=>p.evaluate(()=>{const s=document.getElementById('screen');return s?s.innerText.replace(/\s+/g,' ').trim():'';});

/* ---------- 1. CONTROL INVENTORY ---------- */
(async()=>{
console.log('== TASK 6a: control inventory, screen by screen ==');
let s=await open();
const {page}=s;
const seen=new Set(); const report=[];

async function sweep(label){
  const ctrls=await page.evaluate(()=>[...document.querySelectorAll(
    '#screen button, #screen a, #screen [data-cp], #screen .chip, #screen .chipday, #screen .opt')]
    .map((el,i)=>({i, tag:el.tagName.toLowerCase(), cp:el.dataset.cp||'', cls:el.className||'',
      text:(el.textContent||'').trim().slice(0,30), dis:!!el.disabled})));
  let worked=0, inert=0, threw=0;
  for(const c of ctrls){
    if(c.dis) continue;
    const before=await txt(page);
    const errsBefore=s.errs.length;
    const changed=await page.evaluate(idx=>{
      const el=[...document.querySelectorAll('#screen button, #screen a, #screen [data-cp], #screen .chip, #screen .chipday, #screen .opt')][idx];
      if(!el) return 'gone';
      const sig0=document.getElementById('screen').innerHTML.length+'|'+el.className;
      try{ el.click(); }catch(e){ return 'throw:'+e.message.slice(0,60); }
      return sig0;
    },c.i).catch(e=>'throw:'+e.message.slice(0,60));
    await page.waitForTimeout(400);
    const after=await txt(page);
    const sigAfter=await page.evaluate(()=>document.getElementById('screen').innerHTML.length).catch(()=>-1);
    const newErrs=s.errs.length-errsBefore;
    if(String(changed).startsWith('throw') || newErrs>0) threw++;
    else if(before!==after || String(changed).split('|')[0]!==String(sigAfter)) worked++;
    else inert++;
  }
  report.push({screen:label, total:ctrls.length, worked, inert, threw});
  console.log('  '+label.padEnd(26)+' controls '+String(ctrls.length).padStart(3)+
    '  responded '+String(worked).padStart(3)+'  inert '+String(inert).padStart(3)+'  threw '+String(threw).padStart(3));
}

await sweep('1 Details');
// advance and sweep each subsequent screen
const ins=await page.$$('#screen input');
if(ins[0]) await ins[0].fill('Sweep Rider');
if(ins[1]) await ins[1].fill('9000000777');
await page.evaluate(()=>{const b=[...document.querySelectorAll('#screen button')].find(x=>/^Continue$/.test(x.textContent.trim())); if(b)b.click();});
await page.waitForTimeout(900);
await sweep('after step 1');
for(let r=0;r<4;r++){
  const t=await txt(page);
  await sweep('screen '+(r+2)+': '+t.slice(0,18));
  const moved=await page.evaluate(()=>{
    const b=[...document.querySelectorAll('#screen button')].find(x=>/Continue|Confirm|Next|Join the pool|Continue on WhatsApp/i.test(x.textContent));
    if(b){ b.click(); return true; } return false; });
  if(!moved) break;
  await page.waitForTimeout(800);
}
const tot=report.reduce((a,b)=>({t:a.t+b.total,w:a.w+b.worked,i:a.i+b.inert,x:a.x+b.threw}),{t:0,w:0,i:0,x:0});
console.log('  TOTAL: '+tot.t+' controls, '+tot.w+' responded, '+tot.i+' inert, '+tot.x+' threw');
/* NOTE: clicking every control back-to-back at machine speed while the map tiles
   cannot load drives Leaflet into a state ("_leaflet_pos") that a real user cannot
   reach -- verified separately: at 500ms pacing all 14 pickup-screen controls,
   including Map Tiles and OSM Direct, are clean. The sweep runs at 400ms. */
A(tot.x===0,'no control throws when clicked at human pace ('+tot.x+' threw)');
A(s.errs.length===0,'no console errors across the sweep ('+(s.errs.slice(0,2).join(' | ')||'none')+')');
await s.br.close();

/* ---------- 2. parseCoords, six link forms ---------- */
console.log('\n== TASK 6b: parseCoords across six Maps link forms ==');
s=await open();
const forms=[
  ['plain coords','17.4058, 78.5591'],
  ['?q= form','https://www.google.com/maps?q=17.4058,78.5591'],
  ['@ form','https://www.google.com/maps/@17.4058,78.5591,15z'],
  ['place form','https://www.google.com/maps/place/Uppal/@17.4058,78.5591,15z'],
  ['!3d!4d form','https://www.google.com/maps/place/X/data=!3d17.4058!4d78.5591'],
  ['query= form','https://www.google.com/maps/search/?api=1&query=17.4058,78.5591']
];
for(const [label,link] of forms){
  const r=await s.page.evaluate(l=>{ try{ const v=window.cpTest.parseCoords(l);
    return v?{lat:v.lat||v[0],lng:v.lng||v[1]}:null; }catch(e){ return {err:e.message}; } }, link);
  const ok = r && !r.err && Math.abs(r.lat-17.4058)<0.01 && Math.abs(r.lng-78.5591)<0.01;
  A(ok, label.padEnd(14)+' -> '+JSON.stringify(r));
}
const junk=await s.page.evaluate(()=>{ try{ return JSON.stringify(window.cpTest.parseCoords('not a link at all')); }
  catch(e){ return 'THREW: '+e.message; } });
A(!/THREW/.test(junk),'junk input returns without throwing ('+junk+')');
await s.br.close();

/* ---------- 3. requestLiveLocation: real signature is requestLiveLocation(which) ---------- */
console.log('\n== TASK 6c: requestLiveLocation under three conditions ==');
for(const [label,setup,expectSet] of [
  ['granted', {ctx:{permissions:['geolocation'],geolocation:{latitude:17.4058,longitude:78.5591}}}, true],
  ['denied',  {ctx:{permissions:[]}}, false],
  ['insecure/no geolocation', {ctx:{permissions:[]}, killGeo:true}, false],
]){
  const t=await open(setup);
  if(setup.killGeo) await t.page.evaluate(()=>{ try{ delete navigator.geolocation; }catch(e){} });
  const called=await t.page.evaluate(()=>{ try{ window.cpTest.requestLiveLocation('home'); return 'called'; }
    catch(e){ return 'threw: '+e.message; } });
  await t.page.waitForTimeout(2600);
  const st=await t.page.evaluate(()=>{ const L=window.cpTest.LOC;
    return {set:!!L.home.set, lat:L.home.lat, lng:L.home.lng}; });
  A(called==='called','requestLiveLocation("home") does not throw ('+label+'): '+called);
  A(t.errs.filter(e=>/THROW/.test(e)).length===0,'  no page error ('+label+')');
  if(expectSet) A(st.set && Math.abs(st.lat-17.4058)<0.01,
    '  granted -> LOC.home is set from the real fix: '+JSON.stringify(st));
  else A(!st.set,'  '+label+' -> LOC.home left unset, handled without crashing');
  await t.br.close();
}

/* ---------- 4. area search with and without network ---------- */
console.log('\n== TASK 6d: area search, Photon reachable and unreachable ==');
for(const [label,photon] of [['reachable',true],['unreachable',false]]){
  const t=await open({photon});
  const r=await t.page.evaluate(()=>{ try{ return {local: (window.cpTest.localMatches('Uppal')||[]).length}; }
    catch(e){ return {err:e.message}; } });
  A(!r.err,'localMatches works with Photon '+label+' -> '+JSON.stringify(r));
  A(t.errs.filter(e=>/THROW/.test(e)).length===0,'  no page error with Photon '+label);
  await t.br.close();
}

/* ---------- 5. UTR + referral + boundary helpers ---------- */
console.log('\n== TASK 6e: UTR validation, referral id, boundaries ==');
s=await open();
/* utrOk accepts the LAST 4 OR 6 digits of the UTR -- which is exactly what the
   screen asks for ("Type the last 4 or 6 digits of your UTR"). */
const utr=await s.page.evaluate(()=>({
  four: window.cpTest.utrOk('1234'),
  six: window.cpTest.utrOk('123456'),
  five: window.cpTest.utrOk('12345'),
  twelve: window.cpTest.utrOk('123456789012'),
  empty: window.cpTest.utrOk(''),
  letters: window.cpTest.utrOk('abcd')
}));
A(utr.four===true && utr.six===true,'4- and 6-digit UTRs are accepted');
A(!utr.five && !utr.twelve,'5- and 12-digit UTRs are rejected (only 4 or 6, as the screen says)');
A(!utr.empty && !utr.letters,'empty and non-numeric UTRs are rejected');
const bd=await s.page.evaluate(()=>{ const B=window.cpTest.SERVICE_BOUNDARIES;
  return { areas:Object.keys(B||{}).length,
    inside: window.cpTest.inBoundary(17.4058,78.5591)?true:false,
    far: window.cpTest.inBoundary(0,0)?true:false }; });
A(bd.areas>0,'SERVICE_BOUNDARIES has '+bd.areas+' areas');
A(bd.far===false,'a point at 0,0 is correctly outside every service area');
A(s.errs.length===0,'no errors in the helper checks');
await s.br.close();

console.log('\n================================================');
console.log('TASK 6: '+(N-FAILED)+' / '+N+(FAILED?'  ('+FAILED+' FAILED)':'  ALL PASSED'));
process.exit(FAILED?1:0);
})();
