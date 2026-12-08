/* TASK 2a — reproduce the dial drag bug before changing anything. */
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.resolve('/home/claude/proj_in/index.html');

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));

  await page.goto(FILE);
  await page.waitForTimeout(600);

  // Drive straight to the timings step through the app's own API.
  const nav = await page.evaluate(() => {
    const tabs = (window.SCREENS || []).map(s => s.tab);
    let i = -1;
    if (typeof window.byTab === 'function') i = window.byTab('4 Timings');
    if (i >= 0 && typeof window.show === 'function') window.show(i);
    return { tabs, i, hasShow: typeof window.show === 'function' };
  });
  console.log('screens:', JSON.stringify(nav.tabs));
  console.log('timings index:', nav.i, ' show():', nav.hasShow);
  await page.waitForTimeout(400);

  // Find the control that opens the circular dial.
  const opener = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('button,[data-cp]').forEach(b => {
      const t = (b.textContent || '').trim();
      if (/other timings|circular/i.test(t)) out.push({ text: t.slice(0, 60), cp: b.dataset.cp || '', tk: b.dataset.tk || '' });
    });
    return out;
  });
  console.log('openers:', JSON.stringify(opener));

  for (const o of opener) {
    if (o.cp) { try { await page.click(`[data-cp="${o.cp}"]`, { timeout: 1500 }); } catch (e) {} }
  }
  await page.waitForTimeout(400);

  const dialInfo = await page.evaluate(() => {
    const d = document.querySelector('[data-circ-dial]');
    if (!d) return { present: false };
    const r = d.getBoundingClientRect();
    const knob = document.querySelector('[data-circ-knob]');
    const kr = knob ? knob.getBoundingClientRect() : null;
    return {
      present: true,
      key: d.dataset.circDial,
      box: { x: r.x, y: r.y, w: r.width, h: r.height },
      knob: kr ? { cx: kr.x + kr.width / 2, cy: kr.y + kr.height / 2 } : null,
      straightSlider: !!document.querySelector('[data-circ-slider]'),
      time: (document.querySelector('[id^="circTime-"]') || {}).textContent,
      idx: window.CIRC ? JSON.parse(JSON.stringify(window.CIRC)) : null
    };
  });
  console.log('dial:', JSON.stringify(dialInfo, null, 2));
  if (!dialInfo.present) { console.log('DIAL NOT FOUND — cannot reproduce'); await browser.close(); return; }

  const cx = dialInfo.box.x + dialInfo.box.w / 2;
  const cy = dialInfo.box.y + dialInfo.box.h / 2;
  const R = 70 * (dialInfo.box.w / 200);

  async function readState() {
    return page.evaluate(() => ({
      time: (document.querySelector('[id^="circTime-"]') || {}).textContent,
      knob: (() => { const k = document.querySelector('[data-circ-knob]');
        return k ? { cx: +k.getAttribute('cx'), cy: +k.getAttribute('cy') } : null; })(),
      idx: window.CIRC && window.CIRC.reach ? window.CIRC.reach.idx : null,
      tag: (document.getElementById('tmTag-reach') || {}).textContent
    }));
  }

  console.log('\n--- BEFORE DRAG ---');
  console.log(JSON.stringify(await readState()));

  // ---- MOUSE DRAG: from the knob round to roughly the 3 o'clock position ----
  const start = dialInfo.knob || { cx: cx, cy: cy - R };
  await page.mouse.move(start.cx, start.cy);
  await page.mouse.down();
  for (let a = 0; a <= 90; a += 10) {
    const rad = (a - 90) * Math.PI / 180;
    await page.mouse.move(cx + R * Math.cos(rad), cy + R * Math.sin(rad));
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
  console.log('\n--- AFTER MOUSE DRAG (quarter turn clockwise) ---');
  console.log(JSON.stringify(await readState()));

  // ---- TOUCH DRAG ----
  const st2 = await readState();
  await page.touchscreen.tap(cx, cy - R);
  await page.waitForTimeout(200);
  console.log('\n--- AFTER TOUCH TAP AT TOP ---');
  console.log(JSON.stringify(await readState()));

  // ---- the +/- buttons ----
  const plus = await page.$('[data-circ-step$=":1"]');
  if (plus) { await plus.click(); await page.waitForTimeout(200); }
  console.log('\n--- AFTER + 30 min ---');
  console.log(JSON.stringify(await readState()));

  console.log('\n--- CONSOLE ERRORS ---');
  console.log(errors.length ? errors.join('\n') : '(none)');
  await browser.close();
})();
