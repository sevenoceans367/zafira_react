// Captures the baseline screenshots for the Maps, Distances & Dashboards design doc.
//
// Usage (from the repo root, with a running stack and a dev-session token):
//   $env:PW_MODULE = 'C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright/index.js'
//   node docs/design/maps-charts/capture-baselines.mjs --ui http://127.0.0.1:5301 --login <login.json> [--only id1,id2] [--out baseline]
//
// login.json = { "token": "...", "user": { ...session user... } } (the same pair written to backend/.dev-sessions.json).
// Every shot only reads data, except that opening the distance modal calls the SeaMetrix route API.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), all[i + 1]?.startsWith('--') ? true : all[i + 1]]);
    return acc;
  }, []),
);
const UI = args.ui || 'http://127.0.0.1:5301';
const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), args.out || 'baseline');
const login = JSON.parse(fs.readFileSync(args.login, 'utf8'));
const only = args.only ? new Set(String(args.only).split(',')) : null;
const pw = await import(pathToFileURL(process.env.PW_MODULE).href);
const chromium = pw.chromium ?? pw.default.chromium;

fs.mkdirSync(OUT, { recursive: true });

const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(ms);
};

const goto = async (page, url, ms) => {
  await page.goto(`${UI}${url}`, { waitUntil: 'domcontentloaded' });
  await settle(page, ms);
};

// The app scrolls inside its main panel, not the document, so Playwright's fullPage
// stops at the viewport. Grow the viewport to the tallest scroll container instead.
const growToContent = async (page) => {
  const height = await page.evaluate(() => {
    let best = document.documentElement.scrollHeight;
    for (const el of document.querySelectorAll('*')) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 10) {
        best = Math.max(best, el.getBoundingClientRect().top + el.scrollHeight);
      }
    }
    return Math.ceil(best);
  });
  await page.setViewportSize({ width: 1440, height: Math.min(height + 24, 8000) });
  await settle(page, 1500);
};

const clickFirstVesselPin = async (page) => {
  // Pick the first pin whose centre sits inside the visible map; fitBounds can leave a pin
  // outside the map box (behind the page header) at 1440x900.
  const point = await page.evaluate(() => {
    const map = document.querySelector('.leaflet-container').getBoundingClientRect();
    for (const el of document.querySelectorAll('.leaflet-marker-icon')) {
      if (!/pinIconRoot/.test(el.className)) continue;
      const r = el.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 3;
      if (r.width > 0 && x > map.left && x < map.right && y > map.top + 60 && y < map.bottom) return { x, y };
    }
    return null;
  });
  if (!point) throw new Error('No vessel pin on the map');
  await page.mouse.click(point.x, point.y);
};

const SHOTS = [
  {
    id: 'live-map-voyager',
    run: async (page) => goto(page, '/internal-user/live-vessels', 4000),
  },
  {
    id: 'live-map-dark',
    run: async (page) => {
      await goto(page, '/internal-user/live-vessels', 3000);
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await settle(page, 3000);
    },
  },
  {
    id: 'live-map-selected',
    run: async (page) => {
      await goto(page, '/internal-user/live-vessels', 4000);
      await clickFirstVesselPin(page);
      await settle(page, 4000);
    },
  },
  {
    id: 'live-map-details',
    run: async (page) => {
      await goto(page, '/internal-user/live-vessels', 4000);
      await clickFirstVesselPin(page);
      await settle(page, 3000);
      await page.getByRole('button', { name: 'Full Details' }).click();
      await settle(page, 1500);
    },
  },
  {
    id: 'live-map-daily-positions',
    run: async (page) => {
      await goto(page, '/internal-user/live-vessels', 3000);
      await page.getByRole('button', { name: /Daily Positions/ }).click();
      await settle(page, 2500);
    },
  },
  {
    id: 'vessel-position',
    run: async (page) => goto(page, '/internal-user/sopf/vessel_position', 4000),
  },
  {
    id: 'distance-modal',
    run: async (page) => {
      // FCAID 39 leg 2: Mumbai (INBOM) -> Aqaba (JOAQB). Both ports already carry UN/LOCODE codes,
      // so the backend's port-code refresh does not write to port_master.
      await goto(page, '/internal-user/sopf/updateestimate?id=39&estimatetype=2&selBType=3', 3000);
      await page.getByRole('button', { name: 'Sync', exact: true }).nth(1).click();
      await page.getByText('Calculating', { exact: false }).waitFor({ state: 'detached', timeout: 45000 }).catch(() => {});
      await settle(page, 4000);
    },
  },
  ...['vc', 'tc', 'coas', 'periods', 'all'].map((tab) => ({
    id: `dashboard-${tab}`,
    fullPage: true,
    run: async (page) => goto(page, `/internal-user/vc?tab=${tab}`, 3000),
  })),
  {
    id: 'sensitivity-modal',
    run: async (page) => {
      await goto(page, '/internal-user/sopf/estimate_list', 3000);
      const boxes = page.locator('tbody input[type="checkbox"]');
      await boxes.nth(0).check({ force: true });
      await boxes.nth(1).check({ force: true });
      await page.locator('button[title^="Open Sensitivity Analysis"]').click();
      await settle(page, 3000);
    },
  },
  {
    id: 'sensitivity-chart',
    run: async (page) => {
      await goto(page, '/internal-user/sopf/estimate_list', 3000);
      const boxes = page.locator('tbody input[type="checkbox"]');
      await boxes.nth(0).check({ force: true });
      await boxes.nth(1).check({ force: true });
      await page.locator('button[title^="Open Sensitivity Analysis"]').click();
      await settle(page, 3000);
      await page.locator('button[title^="View World Scale price sensitivity"]').last().click();
      await settle(page, 1500);
    },
  },
  {
    id: 'report-pl-at-a-glance',
    fullPage: true,
    run: async (page) => goto(page, '/internal-user/vc/reports/management/pl-at-a-glance', 4000),
  },
  {
    id: 'report-daily-positions',
    run: async (page) => goto(page, '/internal-user/vc/reports/operations/daily-position-report', 4000),
  },
  {
    id: 'report-vessel-yearly',
    run: async (page) => goto(page, '/internal-user/vc/reports/graphical/vessel-yearly-performance', 4000),
  },
  {
    id: 'report-cargo-tonnage',
    run: async (page) => goto(page, '/internal-user/vc/reports/management/cargo-tonnage-report', 2500),
  },
  {
    id: 'voyage-status-modal',
    run: async (page) => {
      await goto(page, '/internal-user/vc/ops/in-ops-glance', 4000);
      const btn = page.locator('button[title="Voyage Status"]').first();
      await btn.click();
      await settle(page, 3000);
    },
  },
  {
    id: 'master-bdi',
    run: async (page) => goto(page, '/internal-user/vc/masters/baltic-dry-index', 3000),
  },
  {
    id: 'master-coa-route',
    run: async (page) => goto(page, '/internal-user/vc/masters/coa-route', 3000),
  },
];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await context.addInitScript(({ token, user }) => {
  localStorage.setItem('auth_token_internal', token);
  localStorage.setItem('auth_user_internal', JSON.stringify(user));
  localStorage.setItem('auth_expires_at_internal', String(Date.now() + 8 * 3600 * 1000));
}, login);

const results = [];
for (const shot of SHOTS) {
  if (only && !only.has(shot.id)) continue;
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await shot.run(page);
    if (shot.fullPage) await growToContent(page);
    const file = path.join(OUT, `${shot.id}.png`);
    await page.screenshot({ path: file });
    results.push({ id: shot.id, status: 'OK', url: page.url().replace(UI, ''), errors });
  } catch (error) {
    results.push({ id: shot.id, status: 'FAIL', reason: error.message.split('\n')[0], errors });
  }
  await page.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'capture-log.json'), JSON.stringify({ capturedAt: new Date().toISOString(), ui: UI, results }, null, 2));
for (const r of results) console.log(r.status.padEnd(5), r.id.padEnd(26), r.reason || r.url, r.errors.length ? `pageErrors=${r.errors.length}` : '');
