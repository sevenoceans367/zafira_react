// Creates the next RF MARINA sheet on the grid stack, then first-Submits it on the itinerary-fix stack.
const fs = require('fs');
const { chromium } = require('C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright');
const [gridBase, fixBase, out] = process.argv.slice(2);
const creds = JSON.parse(fs.readFileSync('D:/Codeit/secrets/zafira-login.json', 'utf8'));
const login = async (p, base) => {
  await p.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await p.fill('#login-username', creds.loginId); await p.fill('#login-password', creds.password);
  await p.getByRole('button', { name: 'Sign In' }).click(); await p.waitForURL((u) => !String(u).includes('/login'));
};
(async () => {
  const b = await chromium.launch();
  const g = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await login(g, gridBase);
  await g.goto(`${gridBase}/internal-user/vc/ops-tc/in-ops-glance`, { waitUntil: 'networkidle' });
  const row = g.locator('table tbody tr', { hasText: 'RFM001' }).first();
  await row.locator('button[title="Add New CS"]').first().click();
  await g.waitForTimeout(2000);
  await g.goto(`${gridBase}/internal-user/vc/ops-tc/in-ops-glance`, { waitUntil: 'networkidle' });
  const links = await g.locator('table tbody tr', { hasText: 'RFM001' }).first().locator('a[href*="ops-tc/cost-sheet"]').evaluateAll((as) => as.map((a) => ({ t: a.innerText.trim(), h: a.getAttribute('href') })));
  console.log('RF MARINA sheets after Add:', JSON.stringify(links.filter((l) => l.t)));
  const target = links.find((l) => l.t === 'SHEET 02');
  if (!target) throw new Error('SHEET 02 not created');

  const f = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await login(f, fixBase);
  await f.goto(`${fixBase}${target.h}`, { waitUntil: 'networkidle' });
  await f.waitForTimeout(3000);
  const heading = f.getByText('Itinerary', { exact: true }).first();
  await heading.scrollIntoViewIfNeeded();
  await f.screenshot({ path: out.replace('.png', '-before-submit.png') });
  const vendor = f.locator('select[aria-label="Final Hire-age Vendor"]');
  if (await vendor.count() && !(await vendor.inputValue())) {
    await vendor.selectOption(await vendor.locator('option').nth(1).getAttribute('value'));
    console.log('picked a Final Hire-age Vendor');
  }
  await f.getByRole('button', { name: /^Submit$/ }).first().click();
  await f.waitForURL((u) => String(u).includes('in-ops-glance'), { timeout: 30000 });
  console.log('first Submit done ->', f.url().replace(fixBase, ''));
  await f.goto(`${fixBase}${target.h}`, { waitUntil: 'networkidle' });
  await f.waitForTimeout(3000);
  await f.getByText('Itinerary', { exact: true }).first().scrollIntoViewIfNeeded();
  await f.screenshot({ path: out.replace('.png', '-after-reload.png') });
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
