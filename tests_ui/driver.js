/* Reusable Playwright driver for the CommutePro rider panel. */
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.resolve('/home/claude/proj_in/index.html');

async function open(opts) {
  const o = opts || {};
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  // Map tiles cannot load in this sandbox; that noise is not an app error.
  const IGNORE = /ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|Failed to load resource/i;
  page.on('console', m => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(m.text().slice(0, 250)); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 300)));
  await page.route('**://*.tile.openstreetmap.org/**', r => r.abort());
  await page.route('**://photon.komoot.io/**', r => o.photon === false ? r.abort() : r.abort());
  await page.goto(FILE);
  await page.waitForTimeout(700);
  return { browser, ctx, page, errors };
}

async function txt(page) {
  return page.evaluate(() => {
    const s = document.getElementById('screen');
    return s ? s.innerText.replace(/\s+/g, ' ').trim() : '';
  });
}
async function buttons(page) {
  return page.evaluate(() => [...document.querySelectorAll('#screen button')]
    .map(b => (b.textContent || '').trim()).filter(Boolean));
}
async function clickText(page, re, timeout) {
  const names = await buttons(page);
  const i = names.findIndex(t => re.test(t));
  if (i < 0) return false;
  const els = await page.$$('#screen button');
  await els[i].click({ timeout: timeout || 3000 }).catch(() => {});
  await page.waitForTimeout(450);
  return true;
}

/** Walks from step 1 to the Timings screen. Returns a log of what it did. */
async function toTimings(page) {
  const log = [];
  const ins = await page.$$('#screen input');
  if (ins[0]) await ins[0].fill('Playwright Rider');
  if (ins[1]) await ins[1].fill('9000000777');
  await clickText(page, /^Continue$/);
  log.push('step1 -> ' + (await txt(page)).slice(0, 50));

  // pickup
  await clickText(page, /^Uppal$/);
  await clickText(page, /Confirm pickup/i);
  log.push('pickup -> ' + (await txt(page)).slice(0, 50));

  // office
  for (let i = 0; i < 3; i++) {
    const t = await txt(page);
    if (/timing/i.test(t)) break;
    const names = await buttons(page);
    const office = names.find(n => /hitech|gachibowli|madhapur|kondapur|financial/i.test(n));
    if (office) await clickText(page, new RegExp('^' + office.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'));
    if (!(await clickText(page, /Confirm (office|drop)|Continue|Next/i))) break;
    log.push('office' + i + ' -> ' + (await txt(page)).slice(0, 50));
  }
  return log;
}

module.exports = { open, txt, buttons, clickText, toTimings, FILE };
