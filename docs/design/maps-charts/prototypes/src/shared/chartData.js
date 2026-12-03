// The four charts every C1 option draws, with identical numbers.
// Charts 1-3 reuse today's Commercial Performance sample values (frontend/pages/internal-user/vc/dashboardDemoData.js)
// so each option can be compared with the baseline screenshot. The test database copy holds only 8 fixed trades,
// too few for a dashboard. Chart 4 is real output of the Sensitivity Analysis modal (baseline/sensitivity-chart.png).

export const VESSEL_TYPE = {
  title: 'Trades by Vessel Type',
  sub: 'Spot · YTD · number of trades',
  rows: [
    { name: 'MR', value: 16 },
    { name: 'LR2', value: 14 },
    { name: 'Aframax', value: 9 },
  ],
};

export const AVG_HIRE = {
  title: 'Average Hire by Vessel Type',
  sub: 'TC · YTD · USD per day',
  rows: [
    { name: 'Suezmax', value: 26800 },
    { name: 'Aframax', value: 23450 },
    { name: 'MR', value: 18900 },
  ],
};

export const REVENUE = {
  title: 'Total Trade Revenue',
  sub: 'Completed trades · USD million · by quarter',
  rows: [
    { name: 'Q1', value: 11.4 },
    { name: 'Q2', value: 15.4 },
    { name: 'Q3', value: null },
    { name: 'Q4', value: null },
  ],
};

export const SENSITIVITY = {
  title: 'TCE Sensitivity to World Scale',
  sub: 'KALYMNOS DAWN · 260501-Est1 · base WS 550',
  baseX: 550,
  xLabel: 'World Scale (points)',
  yLabel: 'TCE (USD/day)',
  rows: [
    [525, 115303], [530, 116546], [535, 117788], [540, 119031], [545, 120274], [550, 121516],
    [555, 122759], [560, 124001], [565, 125244], [570, 126487], [575, 127729],
  ].map(([x, y]) => ({ x, y })),
};

export const fmtInt = (v) => Math.round(v).toLocaleString('en-US');
export const fmtUsd = (v) => `$${fmtInt(v)}`;
export const fmtUsdK = (v) => (v === 0 ? '$0' : `$${Math.round(v / 1000)}k`);
export const fmtMil = (v) => `$${Number(v).toFixed(1)}m`;

/** Rounded axis ticks: 1, 2, 2.5 or 5 times a power of ten. */
export function niceTicks(min, max, target = 5) {
  if (max === min) max = min + 1;
  const raw = (max - min) / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || 10 * pow;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  return ticks;
}
