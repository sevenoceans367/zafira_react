// Sample data for the C2 and C3 mockups. Every chart on every option is computed from this one list,
// so totals agree across cards. Fixed seed: the same numbers on every load and in every screenshot.
// Vessel names are from V5 test data or invented; every number is sample, not live.

export const TODAY = Date.UTC(2026, 11, 8); // 8 Dec 2026
const DAY = 86400000;

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261208);
const between = (a, b) => a + rnd() * (b - a);
const int = (a, b) => Math.round(between(a, b));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const d = (y, m, day) => Date.UTC(y, m, day);

export const CONTRACTS = [
  // Stack order Spot, Period, TC, COA keeps neighbours apart for colour-blind readers (validated, see c2 checks).
  { key: 'spot', label: 'Spot' },
  { key: 'period', label: 'Period' },
  { key: 'tc', label: 'TC' },
  { key: 'coa', label: 'COA' },
];

export const VESSELS = [
  { name: 'POLYAIGOS', type: 'LR2', blocks: [] },
  { name: 'OCEAN CHARM', type: 'MR', blocks: [] },
  { name: 'KALYMNOS DAWN', type: 'Aframax', blocks: [], coa: 'COA-014' },
  { name: 'DORY', type: 'MR', blocks: [] },
  { name: 'ANTARES', type: 'LR2', blocks: [
    { contract: 'tc', ref: 'TC-4390', from: d(2025, 1, 1), to: d(2025, 6, 31), charterer: 'Petro Asia Trading', rate: 35200 },
    { contract: 'tc', ref: 'TC-4488', from: d(2026, 6, 1), to: d(2027, 5, 30), charterer: 'Meridian Tanker Pool', rate: 38500 },
  ] },
  { name: 'SLF TRINITY', type: 'Aframax', blocks: [{ contract: 'tc', ref: 'TC-4471', from: d(2026, 3, 1), to: d(2026, 8, 30), charterer: 'Golden Ocean Group', rate: 41200 }] },
  { name: 'SEA LARK', type: 'MR', blocks: [
    { contract: 'period', ref: 'PERIOD-097', from: d(2024, 9, 1), to: d(2025, 8, 30), charterer: 'Gulf Star Energy', rate: 25100 },
    { contract: 'period', ref: 'PERIOD-001', from: d(2026, 1, 10), to: d(2027, 0, 20), charterer: 'Anchor Energy LLC', rate: 27400 },
  ] },
  { name: 'CAPE ORCHID', type: 'LR2', blocks: [], coa: 'COA-021' },
  { name: 'NORDIC BREEZE', type: 'MR', blocks: [] },
  { name: 'AEGEAN LIGHT', type: 'Aframax', blocks: [{ contract: 'tc', ref: 'TC-4502', from: d(2026, 9, 15), to: d(2027, 3, 14), charterer: 'Petro Asia Trading', rate: 44800 }] },
  { name: 'MARINA STAR', type: 'LR2', blocks: [] },
  { name: 'SILVER FERN', type: 'MR', blocks: [] },
];

export const DESKS = ['Singapore', 'Dubai', 'India'];
export const CARGOES = ['Clean products', 'Chemicals', 'Veg oil', 'Crude'];
export const CHARTERERS = ['Golden Ocean Group', 'Anchor Energy LLC', 'Orient Bulk Pte Ltd', 'Meridian Tanker Pool', 'Petro Asia Trading', 'Gulf Star Energy'];

const ROUTES = [
  { load: 'Singapore', disch: 'Fujairah', desk: 'Singapore', cargo: ['Clean products', 'Chemicals'], region: 'Asia' },
  { load: 'Singapore', disch: 'Map Ta Phut', desk: 'Singapore', cargo: ['Clean products', 'Chemicals'], region: 'Asia' },
  { load: 'Ulsan', disch: 'Singapore', desk: 'Singapore', cargo: ['Chemicals', 'Clean products'], region: 'Asia' },
  { load: 'Kuala Tanjung', disch: 'Kandla', desk: 'India', cargo: ['Veg oil'], region: 'India' },
  { load: 'Port Dickson', disch: 'Mumbai', desk: 'India', cargo: ['Veg oil', 'Clean products'], region: 'India' },
  { load: 'Sikka', disch: 'Singapore', desk: 'India', cargo: ['Clean products'], region: 'India' },
  { load: 'Ras Tanura', disch: 'Singapore', desk: 'Dubai', cargo: ['Clean products', 'Crude'], region: 'Gulf' },
  { load: 'Jubail', disch: 'Jebel Ali', desk: 'Dubai', cargo: ['Chemicals', 'Clean products'], region: 'Gulf' },
  { load: 'Basrah', disch: 'Sikka', desk: 'Dubai', cargo: ['Crude'], region: 'Gulf' },
  { load: 'Fujairah', disch: 'Chittagong', desk: 'Singapore', cargo: ['Clean products'], region: 'Asia' },
];
const COA_ROUTES = {
  'COA-014': { load: 'Singapore', disch: 'Fujairah', desk: 'Singapore', cargo: ['Clean products'], region: 'Asia', charterer: 'Golden Ocean Group' },
  'COA-021': { load: 'Ningbo', disch: 'Shanghai', desk: 'Singapore', cargo: ['Chemicals'], region: 'Asia', charterer: 'Orient Bulk Pte Ltd' },
};

const TYPE = {
  MR: { dur: [22, 34], tce: [23500, 31500], mt: [35000, 40000] },
  LR2: { dur: [27, 41], tce: [31000, 43500], mt: [70000, 85000] },
  Aframax: { dur: [26, 39], tce: [35500, 51000], mt: [80000, 100000] },
};

function inBlock(v, t) { return v.blocks.find((b) => t >= b.from && t <= b.to); }

const trades = [];
const serial = { 2025: 1, 2026: 1, 2027: 1 };
VESSELS.forEach((v, vi) => {
  let t = d(2025, 0, 2) + vi * 3 * DAY;
  const end = d(2027, 2, 15);
  while (t < end) {
    const blk = inBlock(v, t);
    if (blk) { t = blk.to + int(1, 4) * DAY; continue; }
    const spec = TYPE[v.type];
    const isCoa = v.coa && rnd() < 0.4;
    const route = isCoa ? COA_ROUTES[v.coa] : pick(ROUTES.filter((r) => v.type !== 'MR' || !r.cargo.every((c) => c === 'Crude')));
    let cargo = pick(route.cargo);
    if (cargo === 'Crude' && v.type === 'MR') cargo = 'Clean products';
    const dur = int(spec.dur[0], spec.dur[1]);
    const start = t;
    const finish = start + dur * DAY;
    const next = inBlock(v, finish);
    if (next) { t = next.from; continue; }
    const cp = start - int(6, 21) * DAY;
    if (cp > TODAY) break; // not fixed yet: the vessel is open from here
    const yr = new Date(start).getUTCFullYear();
    const yearFactor = yr === 2025 ? 0.91 : 1;
    const tce = Math.round(between(spec.tce[0], spec.tce[1]) * yearFactor / 50) * 50;
    const tceEst = Math.round(tce * (1 + between(-0.09, 0.11)) / 50) * 50;
    const costs = Math.round((dur * 0.72 * between(19000, 24000) + between(120000, 220000)) / 1000) * 1000;
    const revenue = tce * dur + costs;
    const invoice = finish + int(2, 16) * DAY;
    const paid = invoice + (rnd() < 0.22 ? int(62, 140) : int(14, 58)) * DAY;
    trades.push({
      id: `${v.name}-${start}`,
      voyNo: `${String(yr).slice(2)}${String(serial[yr]++).padStart(3, '0')}`,
      vessel: v.name,
      type: v.type,
      contract: isCoa ? 'coa' : 'spot',
      coaRef: isCoa ? v.coa : null,
      desk: route.desk,
      region: route.region,
      cargo,
      charterer: isCoa ? route.charterer : pick(CHARTERERS),
      load: route.load,
      disch: route.disch,
      mt: Math.round(between(spec.mt[0], spec.mt[1]) / 500) * 500,
      days: dur,
      tce,
      tceEst,
      costs,
      revenue,
      cp,
      start,
      end: finish,
      invoice: invoice <= TODAY ? invoice : null,
      paid: paid <= TODAY && invoice <= TODAY ? paid : null,
    });
    // Idle before the next voyage: usually short, sometimes a long wait for cargo.
    t = finish + (rnd() < 0.18 ? int(10, 22) : int(0, 7)) * DAY;
  }
});
trades.sort((a, b) => a.start - b.start);
export const TRADES = trades;

/** Where a trade is today. Fixed = not sailed yet; sailing; completed = not invoiced; invoiced = waiting for payment; paid. */
export function stage(tr, now = TODAY) {
  if (tr.start > now) return 'fixed';
  if (tr.end > now) return 'sailing';
  if (!tr.invoice) return 'completed';
  if (!tr.paid) return 'invoiced';
  return 'paid';
}

export const PERIODS = {
  ytd: { key: 'ytd', label: 'This year', from: d(2026, 0, 1), to: TODAY, prevFrom: d(2025, 0, 1), prevTo: d(2025, 11, 8), compare: 'same days last year' },
  q4: { key: 'q4', label: 'This quarter', from: d(2026, 9, 1), to: TODAY, prevFrom: d(2025, 9, 1), prevTo: d(2025, 11, 8), compare: 'same days last year' },
  d90: { key: 'd90', label: 'Last 90 days', from: TODAY - 90 * DAY, to: TODAY, prevFrom: TODAY - 180 * DAY, prevTo: TODAY - 90 * DAY, compare: 'the 90 days before' },
  y2025: { key: 'y2025', label: '2025', from: d(2025, 0, 1), to: d(2025, 11, 31), prevFrom: null, prevTo: null, compare: '' },
};

/** Trades of one contract type fixed (CP date) inside a window. */
export function fixedIn(contract, from, to) {
  return TRADES.filter((t) => (!contract || t.contract === contract) && t.cp >= from && t.cp <= to);
}
/** Trades that finished inside a window (earned results). */
export function doneIn(contract, from, to) {
  return TRADES.filter((t) => (!contract || t.contract === contract) && t.end >= from && t.end <= to && t.end <= TODAY);
}

export const sum = (arr, f) => arr.reduce((s, x) => s + (typeof f === 'function' ? f(x) : x[f]), 0);
export const weightedTce = (arr) => (arr.length ? Math.round(sum(arr, (t) => t.tce * t.days) / sum(arr, 'days')) : 0);
export const weightedEst = (arr) => (arr.length ? Math.round(sum(arr, (t) => t.tceEst * t.days) / sum(arr, 'days')) : 0);

export function groupBy(arr, key) {
  const m = new Map();
  arr.forEach((x) => {
    const k = typeof key === 'function' ? key(x) : x[key];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  });
  return m;
}

/** Month buckets 0..11 for one year, by a date field. */
export function byMonth(arr, year, field = 'cp') {
  const out = Array.from({ length: 12 }, () => []);
  arr.forEach((t) => {
    const x = new Date(t[field]);
    if (x.getUTCFullYear() === year) out[x.getUTCMonth()].push(t);
  });
  return out;
}

/** Money owed to us today, by age of the invoice. */
export function receivables(contract) {
  const open = TRADES.filter((t) => (!contract || t.contract === contract) && t.invoice && !t.paid);
  const buckets = [
    { key: '0-30', label: '0 to 30 days', rows: [] },
    { key: '31-60', label: '31 to 60 days', rows: [] },
    { key: '61-90', label: '61 to 90 days', rows: [] },
    { key: '90+', label: 'Over 90 days', rows: [] },
  ];
  open.forEach((t) => {
    const age = Math.floor((TODAY - t.invoice) / DAY);
    t.age = age;
    const i = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
    buckets[i].rows.push(t);
  });
  return { open, buckets };
}

/** Each vessel's employment for the fleet timeline: voyages plus TC and period blocks. */
export function employment() {
  return VESSELS.map((v) => {
    const bars = TRADES.filter((t) => t.vessel === v.name).map((t) => ({ contract: t.contract, from: t.start, to: t.end, label: `${t.load} to ${t.disch}`, ref: t.voyNo, trade: t }));
    v.blocks.forEach((b) => bars.push({ contract: b.contract, from: b.from, to: b.to, label: `${b.ref}, ${b.charterer}`, ref: b.ref, block: b }));
    bars.sort((a, b) => a.from - b.from);
    const nextFree = bars.filter((b) => b.to >= TODAY).sort((a, b) => a.to - b.to);
    const busyNow = bars.find((b) => b.from <= TODAY && b.to >= TODAY);
    let open = busyNow ? busyNow.to : TODAY;
    // Walk forward through back-to-back bookings.
    for (const b of nextFree) if (b.from <= open + 2 * DAY && b.to > open) open = b.to;
    const last = bars.filter((b) => b.to <= open + DAY).pop();
    return { ...v, bars, openDate: open, openPort: last?.trade ? last.trade.disch : last?.block ? 'Redelivery port to confirm' : '' };
  });
}

export const DAY_MS = DAY;
