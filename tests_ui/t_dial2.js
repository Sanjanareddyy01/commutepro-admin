const d = require('./driver');
const A=(c,m)=>console.log((c?'  PASS  ':'  FAIL  ')+m);
(async () => {
  const { browser, page, errors } = await d.open();
  await d.toTimings(page);
  await d.clickText(page, /Other timings/);
  await page.waitForTimeout(400);

  // --- ranges via the existing cpTest bridge ---
  const r = await page.evaluate(()=>({
    reach: window.cpTest.CIRC_RANGE_REACH, leave: window.cpTest.CIRC_RANGE_LEAVE,
    ring: window.cpDial ? window.cpDial.ringPositions : null,
    bridge: !!window.cpDial
  }));
  console.log('\n== TASK 2b RANGES ==');
  A(r.bridge, 'window.cpDial bridge present');
  A(r.reach.length===44, 'reach has 44 slots (got '+r.reach.length+')');
  A(r.reach[0]==='10:30', 'reach starts 10:30 (got '+r.reach[0]+')');
  A(r.reach[43]==='08:00', 'reach ends 08:00 next day (got '+r.reach[43]+')');
  A(r.leave.length===44, 'leave has 44 slots (got '+r.leave.length+')');
  A(r.leave[0]==='19:30', 'leave starts 19:30 (got '+r.leave[0]+')');
  A(r.leave[43]==='17:00', 'leave ends 17:00 next day (got '+r.leave[43]+')');
  A(r.ring===48, 'ring keeps 48 positions (got '+r.ring+')');
  // every step exactly 30 min
  const step30 = (arr)=>{const m=t=>{const p=t.split(':');return +p[0]*60+ +p[1];};
    for(let i=1;i<arr.length;i++){let d=(m(arr[i])-m(arr[i-1])+1440)%1440; if(d!==30) return 'idx '+i+' gap '+d;} return true;};
  A(step30(r.reach)===true, 'reach steps are all 30 min ('+step30(r.reach)+')');
  A(step30(r.leave)===true, 'leave steps are all 30 min ('+step30(r.leave)+')');

  console.log('\n== TASK 1 STRAIGHT SLIDER REMOVED ==');
  A((await page.$$('[data-circ-slider]')).length===0, 'no [data-circ-slider] input in the DOM');

  // --- geometry helpers ---
  const box = async () => page.evaluate(()=>{const el=document.querySelector('[data-circ-dial]');
    const b=el.getBoundingClientRect();return {cx:b.x+b.width/2, cy:b.y+b.height/2, R:70*(b.width/200)};});
  const read = () => page.evaluate(()=>({
    time:(document.getElementById('circTime-reach')||{}).textContent,
    idx: window.cpDial.CIRC.reach.idx,
    stored: window.cpDial.CIRC.reach.time,
    tag:(document.getElementById('tmTag-reach')||{}).textContent,
    knob:(()=>{const n=document.getElementById('circKnob-reach');return n?{cx:+n.getAttribute('cx'),cy:+n.getAttribute('cy')}:null;})()
  }));
  // slot -> screen point
  async function pt(slot){ const b=await box();
    const pos=(21+slot)%48, a=(pos/48)*2*Math.PI-Math.PI/2;
    return {x:b.cx+b.R*Math.cos(a), y:b.cy+b.R*Math.sin(a)}; }

  console.log('\n== TASK 2a/2c MOUSE DRAG ==');
  const before = await read();
  let p0 = await pt(before.idx), p1 = await pt(10);
  await page.mouse.move(p0.x,p0.y); await page.mouse.down();
  await page.mouse.move((p0.x+p1.x)/2,(p0.y+p1.y)/2); await page.waitForTimeout(40);
  await page.mouse.move(p1.x,p1.y); await page.waitForTimeout(40);
  const during = await read();
  await page.mouse.up(); await page.waitForTimeout(350);
  const after = await read();
  A(during.idx===10, 'knob follows the mouse to slot 10 (got '+during.idx+')');
  A(during.time===r.reach[10].replace(/^(\d+):(\d+)$/,(m,h,mi)=>((+h%12)||12)+':'+mi+' '+(+h<12?'AM':'PM')),
     'centre text matches slot 10 ('+during.time+')');
  A(after.idx===10 && after.stored===r.reach[10], 'state survives tmRefresh() after mouseup (idx '+after.idx+', '+after.stored+')');
  A(/\(Other\)/.test(after.tag), '(Other) tag in sync: '+after.tag);

  console.log('\n== TASK 2c TOUCH DRAG ==');
  const pA = await pt(20), pB = await pt(30);
  await page.touchscreen.tap(pA.x,pA.y); await page.waitForTimeout(300);
  const tA = await read();
  A(tA.idx===20, 'touch tap selects slot 20 (got '+tA.idx+')');

  console.log('\n== TASK 2d GAP SNAPS TO NEARER END, NO WRAP ==');
  const b2 = await box();
  // ring position 20 is inside the gap (slots 44..47 -> ring 17,18,19,20); nearer to slot 0 (ring 21)
  const gapNearStart = (()=>{const a=(20/48)*2*Math.PI-Math.PI/2;return {x:b2.cx+b2.R*Math.cos(a),y:b2.cy+b2.R*Math.sin(a)};})();
  const gapNearEnd   = (()=>{const a=(17/48)*2*Math.PI-Math.PI/2;return {x:b2.cx+b2.R*Math.cos(a),y:b2.cy+b2.R*Math.sin(a)};})();
  let s=await pt(10);
  await page.mouse.move(s.x,s.y); await page.mouse.down();
  await page.mouse.move(gapNearStart.x,gapNearStart.y); await page.waitForTimeout(60);
  const g1=await read(); await page.mouse.up(); await page.waitForTimeout(300);
  A(g1.idx===0, 'gap position next to the start snaps to slot 0 (got '+g1.idx+')');
  s=await pt(10);
  await page.mouse.move(s.x,s.y); await page.mouse.down();
  await page.mouse.move(gapNearEnd.x,gapNearEnd.y); await page.waitForTimeout(60);
  const g2=await read(); await page.mouse.up(); await page.waitForTimeout(300);
  A(g2.idx===43, 'gap position next to the end snaps to slot 43 (got '+g2.idx+')');

  console.log('\n== TASK 2d STEP BUTTONS CLAMP ==');
  // currently at 43 -> + should stay 43
  await d.clickText(page, /\+ 30 min/); await page.waitForTimeout(250);
  const c1=await read(); A(c1.idx===43, '+30 at the last slot stays 43, no wrap (got '+c1.idx+')');
  // walk to 0 and try -
  await page.evaluate(()=>{window.cpDial.CIRC.reach.idx=0;window.cpDial.CIRC.reach.time=window.cpTest.CIRC_RANGE_REACH[0];window.cpDial.tmRefresh();});
  await page.waitForTimeout(250);
  await d.clickText(page, /− 30 min|- 30 min/); await page.waitForTimeout(250);
  const c2=await read(); A(c2.idx===0, '-30 at the first slot stays 0, no wrap (got '+c2.idx+')');

  console.log('\n== TASK 2e OUT-OF-RANGE SAVED VALUE ==');
  const oor = await page.evaluate(()=>{ try{
    window.cpDial.CIRC.reach.idx = 999; window.cpDial.CIRC.reach.time = '03:17';
    window.cpDial.tmRefresh();
    return { ok:true, idx: window.cpDial.CIRC.reach.idx, time:(document.getElementById('circTime-reach')||{}).textContent };
  }catch(e){ return { ok:false, err:e.message }; } });
  A(oor.ok && oor.idx===0, 'idx 999 / unknown time falls back to slot 0 without throwing ('+JSON.stringify(oor)+')');

  console.log('\n== APP ERRORS ==');
  console.log(errors.length ? errors.join('\n') : '  (none)');
  await browser.close();
})();
