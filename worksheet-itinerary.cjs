const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright');

const [stage, base] = process.argv.slice(2);
assert.ok(['base', 'fixed'].includes(stage));
const route = '/internal-user/vc/ops-tc/cost-sheet?comid=3&cost_sheet_id=2&page=1';
const mysql = 'C:/xampp/mysql/bin/mysql.exe';
const reportPath = (name) => path.join(__dirname, name);
const identitySql = 'SELECT @@port, @@datadir, DATABASE(), CURRENT_USER();';
const recapSql = [
  'SELECT s.* FROM chartering_estimate_tc_slave9 s JOIN chartering_tc_estimate_slave1 t USING (TC_SLAVE1ID) WHERE t.TCOUTID = 8 ORDER BY s.SLAVEID;',
  'SELECT s.* FROM chartering_estimate_tc_slave10 s JOIN chartering_tc_estimate_slave1 t USING (TC_SLAVE1ID) WHERE t.TCOUTID = 8 ORDER BY s.SLAVEID;',
].join('\n');
const sheetTripSql = 'SELECT m.TCOUTID, t.TC_SLAVE1ID, m.SHEET_NO FROM chartering_estimate_tc_master m JOIN chartering_tc_estimate_slave1 t USING (TCOUTID) WHERE m.COMID = 3 AND m.SHEET_NO = 2;';
const sheetRowsSql = [sheetTripSql, ...[9, 10].map((n) =>
  'SELECT s.* FROM chartering_estimate_tc_slave' + n + ' s JOIN chartering_tc_estimate_slave1 t USING (TC_SLAVE1ID) JOIN chartering_estimate_tc_master m USING (TCOUTID) WHERE m.COMID = 3 AND m.SHEET_NO = 2 ORDER BY s.SLAVEID;'
)].join('\n');
const runSql = (sql, ...flags) => execFileSync(mysql, [
  '--host=127.0.0.1', '--port=13377', '--user=root', '--database=zafira', ...flags,
], { input: sql, encoding: 'utf8' });
function recordSql(name, sql) {
  const result = runSql(sql, '--table', '--verbose');
  fs.writeFileSync(reportPath(name), result);
  console.log(result);
}
function checkClone() {
  const result = runSql(identitySql, '--batch', '--skip-column-names').trim();
  const [port, datadir, database] = result.split('\t');
  assert.equal(port, '13377');
  assert.match(datadir, /zafira-tcgrid-clone/);
  assert.equal(database, 'zafira');
  console.log(result);
}

function controls(page) {
  const section = page.getByRole('heading', { name: 'Pre Contractual Details', exact: true }).locator('..');
  return {
    section,
    places: section.locator('div[class*="itinRow"] input:not([placeholder])'),
    dates: section.locator('div[class*="itinRow"] input[placeholder="dd-mm-yyyy"]'),
    notes: section.locator('div[class*="itinRow"] textarea'),
    expenses: section.locator('table', { has: page.getByRole('columnheader', { name: 'Expense Type', exact: true }) }).locator('tbody tr'),
  };
}
const values = (locator) => locator.evaluateAll((nodes) => nodes.map((node) => node.value));
async function read(page) {
  const { places, dates, notes, expenses } = controls(page);
  const groups = await Promise.all([values(places), values(dates), values(notes)]);
  assert.deepEqual(groups.map((group) => group.length), [2, 2, 2]);
  return {
    itinerary: [0, 1].map((index) => groups.map((group) => group[index])),
    expenses: await Promise.all((await expenses.all()).map((row) => values(row.locator('input')))),
  };
}
async function openSheet(page) {
  await page.goto(base + route);
  await controls(page).section.waitFor();
  assert.ok(await page.getByText('RF MARINA', { exact: true }).first().isVisible() ||
    await page.locator('body').innerText().then((text) => text.includes('RF MARINA')));
}
async function screenshot(page, name) {
  const heading = controls(page).section.getByRole('heading', { name: 'Pre Contractual Details', exact: true });
  await heading.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: reportPath(name), animations: 'disabled' });
}
async function submit(page) {
  checkClone();
  const vendor = page.getByRole('combobox', { name: 'Final Hire-age Vendor', exact: true });
  if (await vendor.isVisible() && !(await vendor.inputValue())) {
    const selection = await vendor.locator('option').evaluateAll((options) =>
      options.find((option) => option.value && option.value !== '0')?.value);
    assert.ok(selection, 'TC In required a vendor but the picker had no options');
    await vendor.selectOption(selection);
    console.log('Selected final hire-age vendor for clone fixture validation:', selection);
  }
  const endpoint = '/api/internal-user/vc/ops-tc/3/cost-sheets/2';
  const capture = page.waitForResponse((res) => res.request().method() === 'POST' && new URL(res.url()).pathname === endpoint, { timeout: 7000 });
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  const response = await capture.catch(async (error) => { console.error(await page.locator('div[class*="error"]').allTextContents()); throw error; });
  const result = await response.json();
  assert.ok(response.ok(), JSON.stringify(result));
  const posted = response.request().postDataJSON().trips[0];
  await page.waitForURL(/msg=0/);
  return { result, itinerary: posted.itinerary ?? null, itineraryExpenses: posted.itineraryExpenses ?? null };
}

async function reconstruct(page, state) {
  const { section, places, dates, notes, expenses } = controls(page);
  for (const [index, [place, date, note]] of state.itinerary.entries()) {
    await places.nth(index).fill(place);
    await dates.nth(index).fill(date);
    await dates.nth(index).press('Enter');
    await notes.nth(index).fill(note);
  }
  while (await expenses.count() < state.expenses.length) {
    await section.getByRole('button', { name: 'Add', exact: true }).first().click();
  }
  for (const [index, row] of state.expenses.entries()) {
    for (const [field, value] of row.entries()) {
      await expenses.nth(index).locator('input').nth(field).fill(value);
    }
  }
}

async function main() {
  checkClone();
  const recapBefore = runSql(recapSql, '--batch');
  assert.match(recapBefore, /^17\t8\tFROM\t/m);
  assert.match(recapBefore, /^18\t8\tTO\t/m);
  assert.match(recapBefore, /^18\t8\tOwner\t/m);
  assert.match(recapBefore, /^19\t8\tOwner\t/m);
  recordSql(stage + '-recap-before.txt', identitySql + '\n' + recapSql);
  if (stage === 'base') assert.equal(runSql(sheetTripSql, '--batch', '--skip-column-names').trim(), '');

  const creds = JSON.parse(fs.readFileSync('D:/Codeit/secrets/zafira-login.json', 'utf8'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    try {
      await page.goto(base + '/login');
      await page.locator('#login-username').fill(creds.loginId);
      await page.locator('#login-password').fill(creds.password);
      await page.getByRole('button', { name: 'Sign In' }).click();
      await page.waitForURL((url) => !url.pathname.includes('/login'));
    } catch {
      throw new Error('Could not log in to the clone stack.');
    }
    await openSheet(page);

    const before = await read(page);
    await screenshot(page, stage + '-before-submit-1440.png');
    let expected;
    if (stage === 'base') {
      assert.deepEqual(before.itinerary.map(([place]) => place), ['Antwerp', 'Rotterdam']);
      assert.equal(before.expenses.length, 2);
    } else {
      const original = JSON.parse(fs.readFileSync(reportPath('base-browser.json'), 'utf8')).before;
      expected = {
        itinerary: original.itinerary.map((row) => [...row]),
        expenses: [...original.expenses, ['Owner', 'Worksheet QA', '123.45', 'Third expense from Sheet 1']],
      };
      expected.itinerary[0][2] = 'Discharging here - Sheet 1 verification';
      await reconstruct(page, expected);
      assert.deepEqual(await read(page), expected);
    }

    const post = await submit(page);
    recordSql(stage + '-sheet-rows.txt', sheetRowsSql);
    const [tcOutId, tripId, sheetNo] = runSql(sheetTripSql, '--batch', '--skip-column-names').trim().split('\t');
    assert.match(tripId, /^\d+$/);
    assert.notEqual(tripId, '8');
    assert.equal(Number(tcOutId), post.result.tcOutId);
    assert.equal(sheetNo, '2');

    const persisted = (columns, n) => runSql(
      'SELECT ' + columns + ' FROM chartering_estimate_tc_slave' + n + ' WHERE TC_SLAVE1ID = ' + tripId + ' ORDER BY SLAVEID;',
      '--batch', '--skip-column-names',
    ).trim().replace(/\r\n/g, '\n');
    const itineraryRows = persisted('ITINERARYFROMTO, ITINERARYDATE, ITINERARYNOTES', 9);
    const expenseRows = persisted('EXPENSETYPE, EXPENSEDESC, EXPENSEAMOUNT, EXPENSENOTES', 10);
    assert.equal(itineraryRows, expected ? expected.itinerary.map(([place, date, note]) =>
      [place, date.split('-').reverse().join('-'), note].join('\t')).join('\n') : '');
    assert.equal(expenseRows, expected ? expected.expenses.map((row) => row.join('\t')).join('\n') : '');
    recordSql(stage + '-recap-after.txt', recapSql);
    assert.equal(runSql(recapSql, '--batch'), recapBefore);
    if (stage === 'fixed') {
      const baseRecap = fs.readFileSync(reportPath('base-recap-after.txt'), 'utf8');
      assert.equal(runSql(recapSql, '--table', '--verbose'), baseRecap);
    }

    await openSheet(page);
    await page.reload();
    await controls(page).section.waitFor();
    const after = await read(page);
    await screenshot(page, stage + '-after-reload-1440.png');
    fs.writeFileSync(reportPath(stage + '-browser.json'), JSON.stringify({ before, post, after }, null, 2) + '\n');

    if (stage === 'base') {
      assert.equal(post.itinerary, null);
      assert.equal(post.itineraryExpenses, null);
      assert.deepEqual(after, { itinerary: [['', '', ''], ['', '', '']], expenses: [['', '', '', '']] });
    } else {
      const postedFields = [post.itinerary.from, post.itinerary.to].map(({ place, date, notes }) => [place, date, notes]);
      assert.deepEqual(postedFields, expected.itinerary);
      assert.deepEqual(post.itineraryExpenses.map(({ expenseType, description, amount, notes }) =>
        [expenseType, description, amount, notes]), expected.expenses);
      assert.deepEqual(after, expected);
      await page.setViewportSize({ width: 390, height: 1150 });
      await page.reload();
      await controls(page).section.waitFor();
      assert.deepEqual(await read(page), expected);
      await screenshot(page, 'fixed-after-reload-390.png');
    }
    console.log('PASS ' + stage + ' ' + JSON.stringify({ before, post, after }));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

