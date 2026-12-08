const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.resolve('/home/claude/proj_in/index.html');
const A=(c,m)=>console.log((c?'  PASS  ':'  FAIL  ')+m);

async function session(opts){
  const o=opts||{};
  const br = await chromium.launch({args:['--no-sandbox']});
  const ctx = await br.newContext({viewport:{width:420,height:900},hasTouch:true});
  const page = await ctx.newPage();
  const cerr=[], posts=[];
  page.on('console',m=>{if(m.type()==='error')cerr.push(m.text());});
  await page.route('**://*.tile.openstreetmap.org/**',r=>r.abort());
  await page.route('**://photon.komoot.io/**',r=>r.abort());
  if(o.endpoint){
    await page.addInitScript(ep=>{ try{localStorage.setItem('cp_endpoint',ep);}catch(e){} }, o.endpoint);
    let n=0;
    await page.route('**://script.google.com/**', route=>{
      n++; posts.push({n, body: route.request().postData(), method: route.request().method()});
      if(o.mode==='fail') return route.abort('failed');
      if(o.mode==='failThenOk' && n===1) return route.abort('failed');
      if(o.mode==='refuse') return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:false,error:'Sheet says no'})});
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,ref:'CP-TEST-1'})});
    });
  }
  await page.goto(FILE); await page.waitForTimeout(700);
  return {br,page,cerr,posts};
}

(async () => {
  console.log('== TASK 5: PLACEHOLDER ENDPOINT (out of the box) ==');
  let s = await session({});
  const st = await s.page.evaluate(()=>({
    konst: typeof CP_DEFAULT_ENDPOINT!=='undefined' ? CP_DEFAULT_ENDPOINT : '(missing)',
    ep: window.CP_ENDPOINT, ready: window.cpEndpointReady(),
    notice: !!document.getElementById('cpEpNotice'),
    noticeText: (document.getElementById('cpEpNotice')||{}).textContent||''
  }));
  A(st.konst==='PASTE_APPS_SCRIPT_EXEC_URL_HERE','CP_DEFAULT_ENDPOINT constant present and unguessed');
  A(st.ep==='PASTE_APPS_SCRIPT_EXEC_URL_HERE','CP_ENDPOINT falls back to the constant');
  A(st.ready===false,'cpEndpointReady() rejects the placeholder');
  A(st.notice,'non-blocking notice is on screen');
  A(/not connected|not being saved/i.test(st.noticeText),'notice says saving is off: "'+st.noticeText.slice(0,60)+'..."');
  const r1 = await s.page.evaluate(()=>window.cpPostLead({ref:'X'}).then(r=>r));
  A(r1.offline===true && r1.ok===false,'cpPostLead reports offline, never a false success');
  const epErrs = s.cerr.filter(t=>/CP_ENDPOINT is not set/.test(t));
  A(epErrs.length===1,'console.error logged exactly once (got '+epErrs.length+')');
  // still non-blocking: can we advance past step 1?
  const ins = await s.page.$$('#screen input');
  await ins[0].fill('A Rider'); await ins[1].fill('9000000777');
  await s.page.click('#screen button:has-text("Continue")').catch(()=>{});
  await s.page.waitForTimeout(900);
  const moved = await s.page.evaluate(()=>document.getElementById('screen').innerText.slice(0,80));
  A(!/full name/i.test(moved),'rider can still advance past step 1 (non-blocking)');
  await s.br.close();

  console.log('\n== TASK 5: REAL ENDPOINT, STEP 1 REACHES THE SHEET ==');
  s = await session({endpoint:'https://script.google.com/macros/s/AKfycbTEST/exec', mode:'ok'});
  const st2 = await s.page.evaluate(()=>({ready:window.cpEndpointReady(),notice:!!document.getElementById('cpEpNotice')}));
  A(st2.ready===true,'cpEndpointReady() accepts a real /exec URL');
  A(st2.notice===false,'no offline notice when connected');
  const ins2 = await s.page.$$('#screen input');
  await ins2[0].fill('A Rider'); await ins2[1].fill('9000000777');
  await s.page.click('#screen button:has-text("Continue")').catch(()=>{});
  await s.page.waitForTimeout(1200);
  A(s.posts.length>=1,'step 1 POSTs to the sheet (got '+s.posts.length+' post(s))');
  if(s.posts.length){
    const b = JSON.parse(s.posts[0].body);
    A(b.status==='details','first post carries status "details" (got '+b.status+')');
    A(b.name==='A Rider' && /9000000777/.test(b.phone||''),'first post carries name and phone');
    A(!!b.ref,'first post carries a referral id: '+b.ref);
  }
  await s.br.close();

  console.log('\n== TASK 5: RETRY ONCE ON TRANSPORT FAILURE ==');
  s = await session({endpoint:'https://script.google.com/macros/s/AKfycbTEST/exec', mode:'failThenOk'});
  const rr = await s.page.evaluate(()=>window.cpPostLead({ref:'X',status:'details'}).then(r=>r));
  A(s.posts.length===2,'failed post is retried exactly once (attempts: '+s.posts.length+')');
  A(rr.ok===true,'retry succeeds and is reported as success');
  await s.br.close();

  s = await session({endpoint:'https://script.google.com/macros/s/AKfycbTEST/exec', mode:'fail'});
  const rf = await s.page.evaluate(()=>window.cpPostLead({ref:'X',status:'details'}).then(r=>r));
  A(s.posts.length===2,'both attempts made when both fail (attempts: '+s.posts.length+')');
  A(rf.ok===false && /tried twice/.test(rf.error||''),'failure surfaced to the caller: "'+(rf.error||'')+'"');
  A(s.cerr.some(t=>/save failed/.test(t)),'failure also logged to console');
  await s.br.close();

  console.log('\n== TASK 5: A SHEET REFUSAL IS NOT RETRIED (no duplicate rows) ==');
  s = await session({endpoint:'https://script.google.com/macros/s/AKfycbTEST/exec', mode:'refuse'});
  const rx = await s.page.evaluate(()=>window.cpPostLead({ref:'X',status:'details'}).then(r=>r));
  A(s.posts.length===1,'refusal posted once only (attempts: '+s.posts.length+')');
  A(rx.ok===false && /Sheet says no/.test(rx.error||''),'the sheet\'s own error is passed through: "'+(rx.error||'')+'"');
  await s.br.close();
})();
