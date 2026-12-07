// Usage: node addflow.cjs <baseUrl> <outDir>
// On 25002 (COMID 1): Add while the last sheet is unsubmitted (blocked), Submit that sheet,
// Add again (creates the next SHEET NN, no popup), Add once more (blocked again). Never prints credentials.
const path = require('path');
const fs = require('fs');
const { chromium } = require('C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright');

const [base, outDir] = process.argv.slice(2);
const creds = JSON.parse(fs.readFileSync('D:/Codeit/secrets/zafira-login.json', 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const TC = '25002';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-username', creds.loginId);
  await page.fill('#login-password', creds.password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.waitForURL((u) => !String(u).includes('/login'));
  const grid = `${base}/internal-user/vc/ops-tc/in-ops-glance`;
  const row = () => page.locator('table tbody tr', { hasText: TC }).first();
  const openGrid = async () => {
    await page.goto(grid, { waitUntil: 'networkidle' });
    await page.locator('table thead th').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
  };
  const clickAdd = async (step) => {
    await row().locator('button[title="Add New CS"]').first().click();
    await page.waitForTimeout(1500);
    const dialogs = (await page.locator('[role="dialog"], [role="alertdialog"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    console.log(`${step}: dialogs=${JSON.stringify(dialogs)} row="${(await row().innerText()).replace(/\s+/g, ' ').trim()}"`);
    await row().scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(outDir, `after-${step}.png`) });
    const ok = page.getByRole('button', { name: 'OK' });
    if (await ok.count()) await ok.first().click();
  };

  await openGrid();
  await clickAdd('1-add-blocked');

  const sheetLinks = await row().locator('a[href*="ops-tc/cost-sheet"]').evaluateAll((as) => as.map((a) => ({ text: a.innerText.trim(), href: a.getAttribute('href') })));
  console.log('sheets:', JSON.stringify(sheetLinks));
  const last = sheetLinks.find((s) => s.text === '25002_OPS1') || sheetLinks[sheetLinks.length - 1];
  await page.goto(`${base}${last.href}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const vendor = page.locator('select[aria-label="Final Hire-age Vendor"]');
  if (await vendor.count() && !(await vendor.inputValue())) {
    const firstId = await vendor.locator('option').nth(1).getAttribute('value');
    await vendor.selectOption(firstId);
    console.log('picked Final Hire-age Vendor option', firstId);
  }
  await page.getByRole('button', { name: /^Submit$/ }).first().click();
  await page.waitForURL((u) => String(u).includes('in-ops-glance'), { timeout: 30000 });
  await page.waitForTimeout(1500);
  console.log('2-submitted sheet', last.text, '-> back at', page.url().replace(base, ''));

  await openGrid();
  await clickAdd('3-add-created');
  await page.waitForLoadState('networkidle');
  await openGrid();
  await page.screenshot({ path: path.join(outDir, 'after-3b-grid-with-new-sheet.png') });
  await clickAdd('4-add-blocked-again');
  await browser.close();
})().catch((err) => { console.error('FAIL', err.message); process.exit(1); });
