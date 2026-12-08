// Screenshots and checks for the C2 and C3 mockups.
// Usage: PW_MODULE=<playwright index.js> node scripts/capture-c2c3.mjs <base url> [name ...]
// Per name and theme: <name>-<theme>.png (full page), <name>-<theme>-top.png (first screen, 1440 x 900),
// and in light <name>-state.png (one hover or click state), <name>-phone.png (390 wide), <name>-deutan.png
// (Chromium's deuteranopia simulation). Results go to designs/c2c3-checks.json, merged with earlier runs.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const pw = await import(pathToFileURL(process.env.PW_MODULE).href);
const chromium = pw.chromium || pw.default.chromium;
const base = process.argv[2] || 'http://127.0.0.1:5332';
const want = process.argv.slice(3);
const out = resolve(import.meta.dirname, '../../designs');
const checksFile = resolve(out, 'c2c3-checks.json');
const checks = existsSync(checksFile) ? JSON.parse(readFileSync(checksFile, 'utf8')) : {};

const card = (page, title) => page.locator('section.card', { has: page.locator('h2', { hasText: title }) }).first();
async function clipAround(page, loc, pad = 70) {
  const b = await loc.boundingBox();
  const sy = await page.evaluate(() => window.scrollY);
  return { x: Math.max(0, b.x - 16), y: Math.max(0, b.y + sy - pad), width: Math.min(1440, b.width + 32), height: b.height + pad + 16 };
}
const monthHover = async (page) => {
  const c = card(page, 'Revenue earned by month');
  await c.scrollIntoViewIfNeeded();
  await c.locator('.k-hit').nth(6).hover();
  await page.waitForTimeout(250);
  return clipAround(page, c);
};

// name: [page, query, state action returning a page clip, or null for the current viewport]
const PLAN = {
  'c2-contract': ['c2-contract', '', monthHover],
  'c2-navy': ['c2-navy', '', monthHover],
  'c2-eight': ['c2-eight', '', async (page) => { const c = card(page, 'Cargo carried'); await c.scrollIntoViewIfNeeded(); await c.locator('.k-hit').nth(1).hover(); await page.waitForTimeout(250); return clipAround(page, c); }],
  'c2-calm': ['c2-calm', '', monthHover],
  'c2-quiet': ['c2-quiet', '', monthHover],
  'c2-numbers-b': ['c2-contract', 'numbers=b', null],
  'c2-numbers-c': ['c2-contract', 'numbers=c', null],
  'c2-numbers-d': ['c2-contract', 'numbers=d', null],
  'c3-scorecard': ['c3-scorecard', '', async (page) => {
    await card(page, 'Freight by desk').locator('.k-hit').nth(1).click();
    await page.waitForTimeout(300);
    await card(page, 'Freight booked by month').locator('.k-hit').nth(6).hover();
    await page.waitForTimeout(250);
    return null;
  }],
  'c3-pipeline': ['c3-pipeline', '', async (page) => {
    await page.locator('.pl-lane').nth(3).locator('.pl-card').first().click();
    await page.waitForTimeout(250);
    await page.locator('.pl-lane').nth(1).locator('.pl-card').first().hover();
    await page.waitForTimeout(150);
    return null;
  }],
  'c3-fleet': ['c3-fleet', '', async (page) => {
    const tl = card(page, 'Fleet timeline');
    await tl.scrollIntoViewIfNeeded();
    await tl.locator('rect.ft-bar:not(.is-off)').nth(9).click();
    await page.waitForTimeout(300);
    const tl2 = card(page, 'Fleet timeline');
    await tl2.scrollIntoViewIfNeeded();
    await tl2.locator('rect.ft-bar:not(.is-off)').nth(14).hover();
    await page.waitForTimeout(250);
    return null;
  }],
  'c3-explorer': ['c3-explorer', '', async (page) => {
    await page.getByRole('radio', { name: 'Cargo' }).nth(1).click();
    await page.waitForTimeout(300);
    await page.locator('.k-row .k-hit').first().click();
    await page.waitForTimeout(300);
    await page.locator('.ex-cell').nth(4).hover();
    await page.waitForTimeout(250);
    return null;
  }],
  'c3-briefing': ['c3-briefing', '', async (page) => {
    const r = page.locator('.br-ref').nth(1);
    await r.scrollIntoViewIfNeeded();
    await r.hover();
    await page.waitForTimeout(250);
    return clipAround(page, page.locator('.br-story').first(), 20);
  }],
  'c3-ledger': ['c3-ledger', '', async (page) => {
    await page.locator('.lg-row').nth(2).click();
    await page.waitForTimeout(300);
    await page.locator('.lg-row').first().locator('.lg-spark').hover();
    await page.waitForTimeout(250);
    return null;
  }],
};
const names = want.length ? want : Object.keys(PLAN);

const browser = await chromium.launch();
for (const name of names) {
  const [pg, query, state] = PLAN[name];
  const res = { errors: [], overflow: {} };
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') res.errors.push(`${theme}: ${m.text()}`); });
    page.on('pageerror', (e) => res.errors.push(`${theme}: ${e.message}`));
    await page.goto(`${base}/${pg}.html?theme=${theme}${query ? `&${query}` : ''}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.screenshot({ path: resolve(out, `${name}-${theme}-top.png`) });
    if (!query) await page.screenshot({ path: resolve(out, `${name}-${theme}.png`), fullPage: true });
    if (theme === 'light') {
      if (state) {
        const clip = await state(page);
        await page.screenshot({ path: resolve(out, `${name}-state.png`), ...(clip ? { clip, fullPage: true } : {}) });
        await page.mouse.move(2, 2);
        await page.reload();
        await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
        await page.waitForTimeout(300);
      }
      for (const w of [1440, 1280, 768, 390]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.waitForTimeout(250);
        res.overflow[w] = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (w === 390 && !query) await page.screenshot({ path: resolve(out, `${name}-phone.png`) });
      }
      if (!query) {
        await page.setViewportSize({ width: 1440, height: 900 });
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'deuteranopia' });
        await page.waitForTimeout(250);
        await page.screenshot({ path: resolve(out, `${name}-deutan.png`) });
        await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
      }
    }
    await ctx.close();
  }
  checks[name] = { ...res, at: new Date().toISOString() };
  console.log(name, JSON.stringify(res));
}
await browser.close();
writeFileSync(checksFile, `${JSON.stringify(checks, null, 2)}\n`);
