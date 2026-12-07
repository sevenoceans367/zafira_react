// Usage: node shots.cjs <baseUrl> <outDir> <label> [--add <tcNo>]
// Screenshots the TC Ops grid (full width and 1440), then optionally clicks Add on one row
// and screenshots what happens (popup, alert or new sheet). Never prints credentials.
const path = require('path');
const fs = require('fs');
const { chromium } = require('C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright');

const [base, outDir, label, flag, addTcNo] = process.argv.slice(2);
const creds = JSON.parse(fs.readFileSync('D:/Codeit/secrets/zafira-login.json', 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(outDir, `${label}-${name}.png`), ...opts });

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 2300, height: 760 } });
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-username', creds.loginId);
  await page.fill('#login-password', creds.password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.waitForURL((u) => !String(u).includes('/login'));

  await page.goto(`${base}/internal-user/vc/ops-tc/in-ops-glance`, { waitUntil: 'networkidle' });
  await page.locator('table thead th').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1000);
  const headers = (await page.locator('table thead th').allInnerTexts()).map((h) => h.trim() || '[compare]');
  console.log(`${label} headers:`, headers.join(' | '));
  const rows = await page.locator('table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
  rows.forEach((r) => console.log(`${label} row:`, r.join(' | ')));
  const widgets = await page.locator('button').filter({ hasText: /in TC Ops|TC Financials|Alerts/ }).allInnerTexts();
  console.log(`${label} widgets:`, widgets.map((w) => w.replace(/\s+/g, ' ')).join(' | '));
  const table = page.locator('table').first();
  await table.scrollIntoViewIfNeeded();
  await shot(page, 'grid-full', { clip: await (async () => { const b = await page.locator('table').first().boundingBox(); return { x: Math.max(0, b.x - 10), y: Math.max(0, b.y - 10), width: Math.min(2300 - b.x + 10, b.width + 20), height: b.height + 20 }; })() });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(600);
  await shot(page, 'grid-1440', { fullPage: true });

  if (flag === '--add' && addTcNo) {
    await page.setViewportSize({ width: 2300, height: 900 });
    const row = page.locator('table tbody tr', { hasText: addTcNo }).first();
    await row.locator('button[title="Add New CS"]').first().click();
    await page.waitForTimeout(1500);
    const dialogText = await page.locator('[role="dialog"], [role="alertdialog"]').allInnerTexts();
    console.log(`${label} after Add on ${addTcNo}:`, JSON.stringify(dialogText.map((t) => t.replace(/\s+/g, ' ').trim())));
    await shot(page, `add-${addTcNo}`, { fullPage: false });
    const after = (await row.innerText()).replace(/\s+/g, ' ').trim();
    console.log(`${label} row after Add:`, after);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/internal-user/vc/ops-tc/in-ops-glance`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await shot(page, 'grid-390', { fullPage: true });
  await browser.close();
})().catch((err) => { console.error('FAIL', err.message); process.exit(1); });
