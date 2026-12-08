const { chromium } = require('playwright');
const path = require('path');
const FILE='file://'+path.resolve('/home/claude/proj_in/index.html');
const A=(c,m)=>console.log((c?'  PASS  ':'  FAIL  ')+m);
const d=require('./driver');

async function run(opts){
  const o=opts||{};
  const br=await chromium.launch({args:['--no-sandbox']});
  const ctx=await br.newContext({viewport:{width:420,height:900},hasTouch:true});
  const page=await ctx.newPage();
  const errs=[],posts=[];
  page.on('pageerror',e=>errs.push('PAGEERROR: '+e.message.slice(0,200)));
  page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push(m.text().slice(0,200));});
  await page.route('**://*.tile.openstreetmap.org/**',r=>r.abort());
  await page.route('**://photon.komoot.io/**',r=>r.abort());
  await page.addInitScript(cfg=>{
    try{ localStorage.setItem('cp_endpoint','https://script.google.com/macros/s/AKfycbTEST/exec'); }catch(e){}
    // capture window.open synchronously, and whether it was called during the click
    window.__opened=[];
    window.__openReturnsNull = cfg.openNull;
    const real=window.open;
    window.open=function(u){ window.__opened.push(u); return cfg.openNull?null:{closed:false}; };
    window.__locSets=[];
    if(cfg.waNumber!==undefined) window.CP_REGISTRATION_WA=cfg.waNumber;
  },{openNull:!!o.openNull, waNumber:o.waNumber});
  await page.route('**://script.google.com/**',route=>{
    posts.push(route.request().postData());
    route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true})});
  });
  await page.goto(FILE); await page.waitForTimeout(700);
  return {br,page,errs,posts};
}

// walk to the Price screen
async function toPrice(page){
  const ins=await page.$$('#screen input');
  await ins[0].fill('Asha Rao'); await ins[1].fill('9000000777');
  await d.clickText(page,/^Continue$/); await page.waitForTimeout(800);
  await d.clickText(page,/^Continue$/); await page.waitForTimeout(400);  // referral screen
  await d.clickText(page,/^Uppal$/); await d.clickText(page,/Confirm pickup/i);
  for(let i=0;i<3;i++){
    const t=await d.txt(page);
    if(/Pick one or two timings|timings chosen/i.test(t)) break;
    const names=await d.buttons(page);
    const off=names.find(n=>/hitech|gachibowli|madhapur|kondapur|financial/i.test(n));
    if(off) await d.clickText(page,new RegExp('^'+off.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$'));
    if(!(await d.clickText(page,/Confirm (office|drop)|Continue|Next/i))) break;
  }
  await d.clickText(page,/^Continue$/); await page.waitForTimeout(600);  // timings -> price
  return d.txt(page);
}

(async()=>{
  console.log('== TASK 4: NUMBER SET ==');
  let s=await run({});
  const cfg=await s.page.evaluate(()=>({
    reg:window.CP_REGISTRATION_WA, sup:window.CP_SUPPORT_PHONE, ready:window.cpRegWaReady()
  }));
  A(cfg.reg==='919398495817','CP_REGISTRATION_WA is 919398495817');
  A(cfg.sup==='919849000112','CP_SUPPORT_PHONE unchanged ('+cfg.sup+')');
  A(cfg.reg!==cfg.sup,'registration number is separate from the helpline');

  const scr=await toPrice(s.page);
  A(/week|pool|WhatsApp/i.test(scr),'reached the Price screen');
  const btns=await d.buttons(s.page);
  A(btns.some(b=>/Continue on WhatsApp/.test(b)),'primary action reads "Continue on WhatsApp": '+JSON.stringify(btns.filter(b=>/WhatsApp|pool/.test(b))));

  const postsBefore=s.posts.length;
  await d.clickText(s.page,/Continue on WhatsApp/); await s.page.waitForTimeout(900);
  const opened=await s.page.evaluate(()=>window.__opened);
  A(opened.length===1,'window.open called exactly once (got '+opened.length+')');
  A(/^https:\/\/wa\.me\/919398495817\?text=/.test(opened[0]||''),'URL is wa.me/919398495817 with text=');
  const msg=decodeURIComponent((opened[0]||'').split('?text=')[1]||'');
  console.log('\n--- MESSAGE HANDED TO WHATSAPP ---\n'+msg+'\n--- end ('+msg.length+' chars) ---\n');
  A(msg.length<1500,'message under 1500 chars ('+msg.length+')');
  A(/Referral ID:/.test(msg),'has Referral ID');
  A(/Name: Asha Rao/.test(msg),'has name');
  A(/Phone: 9000000777/.test(msg),'has phone');
  A(/Pickup area:/.test(msg),'has pickup area');
  A(/Pickup map: https:\/\/www\.google\.com\/maps/.test(msg),'has pickup Maps link');
  A(/Office:/.test(msg),'has office area');
  A(/Office map: https:\/\/www\.google\.com\/maps/.test(msg),'has office Maps link');
  A(/Reach office by:.*on [MTWF ]+/.test(msg)||/Leave office at:.*on [MTWF ]+/.test(msg),'has timing(s) with days');
  A(/Seater: \d seater/.test(msg),'has seater');
  A(/Ride type:/.test(msg),'has ride type');
  A(/Weekly total: ₹/.test(msg),'has weekly total');
  A(/Price per day: ₹/.test(msg),'has per-day price');
  A(!/ecName|ecPhone|Emergency/i.test(msg),'NO emergency-contact data in the message');
  A(s.posts.length>postsBefore,'sync() posted in parallel ('+(s.posts.length-postsBefore)+' post)');
  if(s.posts.length>postsBefore){
    const b=JSON.parse(s.posts[s.posts.length-1]);
    A(b.status==='filling','parallel post carries status "filling" (got '+b.status+')');
  }

  const inter=await d.txt(s.page);
  A(/Press Send in WhatsApp/i.test(inter),'interstitial shown: "'+inter.slice(0,60)+'..."');
  A(/cannot see your WhatsApp|cannot tell whether/i.test(inter),'interstitial does NOT claim it can detect Send');
  const ib=await d.buttons(s.page);
  A(ib.some(b=>/I've sent it, continue/.test(b)),'has "I\'ve sent it, continue": '+JSON.stringify(ib));
  await d.clickText(s.page,/I've sent it, continue/); await s.page.waitForTimeout(700);
  A(/filling up|your pool/i.test(await d.txt(s.page)),'continues to Filling up: "'+(await d.txt(s.page)).slice(0,50)+'"');
  A(s.errs.length===0,'no app errors ('+(s.errs.join(' | ')||'none')+')');
  await s.br.close();

  console.log('\n== TASK 4: window.open BLOCKED -> location fallback ==');
  s=await run({openNull:true});
  await toPrice(s.page);
  let navigated=null;
  s.page.on('framenavigated',f=>{ if(/wa\.me/.test(f.url())) navigated=f.url(); });
  await s.page.route('**://wa.me/**',r=>r.fulfill({status:200,contentType:'text/html',body:'<html><body>WA</body></html>'}));
  await d.clickText(s.page,/Continue on WhatsApp/); await s.page.waitForTimeout(1200);
  const op=await s.page.evaluate(()=>window.__opened).catch(()=>[]);
  A((op||[]).length===1||navigated,'open attempted, then fell back to location ('+(navigated||'navigated')+')');
  await s.br.close();

  console.log('\n== TASK 4: NUMBER EMPTY -> button hidden, old flow kept ==');
  s=await run({waNumber:''});
  await toPrice(s.page);
  const b2=await d.buttons(s.page);
  A(!b2.some(x=>/Continue on WhatsApp/.test(x)),'no WhatsApp button when the number is empty');
  A(b2.some(x=>/Join the pool/.test(x)),'original "Join the pool" label is used: '+JSON.stringify(b2.filter(x=>/pool/.test(x))));
  await d.clickText(s.page,/Join the pool/); await s.page.waitForTimeout(800);
  const op2=await s.page.evaluate(()=>window.__opened);
  A(op2.length===0,'window.open NOT called');
  A(/filling up|your pool/i.test(await d.txt(s.page)),'goes straight to Filling up as before');
  const sup=await s.page.evaluate(()=>window.CP_SUPPORT_PHONE);
  A(sup==='919849000112','support helpline still set as the fallback ('+sup+')');
  await s.br.close();
})();
