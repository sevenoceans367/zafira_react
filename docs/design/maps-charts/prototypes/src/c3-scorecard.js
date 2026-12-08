// C3 A · Scorecard: are we ahead of last year, and where does the money come from?
import { h, columns, hbars, spark } from './dash-kit.js';
import { TRADES, PERIODS, TODAY, DAY_MS, sum, weightedTce, groupBy, receivables } from './dash-data.js';
import * as F from './dash-format.js';
import { shell, deltaChip, card } from './dash-shell.js';

const state = { period: 'ytd', desk: null };

function render() {
  const p = PERIODS[state.period];
  const { body } = shell({
    option: 'C3 · A', name: 'Scorecard', period: state.period,
    note: 'Five numbers against last year, then where they come from. Click a desk to filter the page. Sample numbers.',
    onPeriod: (k) => { state.period = k; render(); },
  });
  const inDesk = (t) => !state.desk || t.desk === state.desk;
  const spot = TRADES.filter((t) => t.contract === 'spot' && inDesk(t));
  const fixed = spot.filter((t) => t.cp >= p.from && t.cp <= p.to);
  const fixedPrev = p.prevFrom ? spot.filter((t) => t.cp >= p.prevFrom && t.cp <= p.prevTo) : [];
  const done = spot.filter((t) => t.end >= p.from && t.end <= Math.min(p.to, TODAY));
  const donePrev = p.prevFrom ? spot.filter((t) => t.end >= p.prevFrom && t.end <= p.prevTo) : [];
  const tce = weightedTce(done); const tcePrev = weightedTce(donePrev);
  const est = done.length ? Math.round(sum(done, (t) => t.tceEst * t.days) / sum(done, 'days')) : 0;
  const vsEst = est ? ((tce - est) / est) * 100 : 0;
  const recv = receivables('spot');
  const owed = sum(recv.open.filter(inDesk), 'revenue');
  const late = recv.open.filter(inDesk).filter((t) => t.age > 60);

  // Weekly cumulative series for the tile sparklines.
  const weeks = Math.max(2, Math.ceil((p.to - p.from) / (7 * DAY_MS)));
  const cumul = (arr, from, f) => Array.from({ length: weeks }, (_, i) => sum(arr.filter((t) => t.cp < from + (i + 1) * 7 * DAY_MS), f));

  const tile = (k, v, chip, cmp, sparkArgs) => {
    const sp = h('div');
    if (sparkArgs) spark(sp, sparkArgs[0], { prev: sparkArgs[1] });
    return h('div', { class: 'tile' }, h('div', { class: 'k' }, k), h('div', { class: 'mid' }, h('div', { class: 'v' }, v), sparkArgs ? sp : null),
      h('div', { class: 'line2' }, chip, h('span', {}, cmp)));
  };
  const was = (s) => (p.prevFrom ? `was ${s}` : '');
  const tiles = h('div', { class: 'tiles', style: 'grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))' },
    tile('Trades fixed', F.count(fixed.length), p.prevFrom ? deltaChip(fixed.length, fixedPrev.length) : null, was(F.count(fixedPrev.length)),
      p.prevFrom ? [cumul(fixed, p.from, () => 1), cumul(fixedPrev, p.prevFrom, () => 1)] : null),
    tile('Freight booked', F.money(sum(fixed, 'revenue')), p.prevFrom ? deltaChip(sum(fixed, 'revenue'), sum(fixedPrev, 'revenue')) : null, was(F.money(sum(fixedPrev, 'revenue'))),
      p.prevFrom ? [cumul(fixed, p.from, 'revenue'), cumul(fixedPrev, p.prevFrom, 'revenue')] : null),
    tile('Average TCE', F.perDay(tce), p.prevFrom ? deltaChip(tce, tcePrev) : null, was(F.perDay(tcePrev))),
    tile('TCE against estimate', F.pct(vsEst), h('span', { class: `delta ${vsEst >= 0 ? 'up' : 'down'}` }, vsEst >= 0 ? '▲ above' : '▼ below'), `${done.filter((t) => t.tce < t.tceEst).length} of ${done.length} voyages below`),
    tile('Owed to us now', F.money(owed), late.length ? h('span', { class: 'delta down' }, `${late.length} over 60 days`) : h('span', { class: 'delta up' }, 'None late'), `${recv.open.filter(inDesk).length} invoices open`));

  // Freight by month, this period against last year's same months.
  const year = new Date(p.from).getUTCFullYear();
  const months = Array.from({ length: 12 }, (_, i) => i).filter((m) => Date.UTC(year, m + 1, 0) >= p.from && Date.UTC(year, m, 1) <= p.to);
  const valsNow = months.map((m) => sum(fixed.filter((t) => new Date(t.cp).getUTCMonth() === m), 'revenue'));
  const valsPrev = months.map((m) => sum(fixedPrev.filter((t) => new Date(t.cp).getUTCMonth() === m), 'revenue'));
  const monthBox = h('div');
  const monthCard = card('Freight booked by month', `Spot · ${p.label.toLowerCase()} · USD`,
    h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--c-single)' }), String(year)), p.prevFrom ? h('span', {}, h('i', { class: 'ghost' }), 'Last year') : null),
    monthBox);

  const deskBox = h('div');
  const allSpot = TRADES.filter((t) => t.contract === 'spot');
  const byDesk = groupBy(allSpot.filter((t) => t.cp >= p.from && t.cp <= p.to), 'desk');
  const byDeskPrev = groupBy(p.prevFrom ? allSpot.filter((t) => t.cp >= p.prevFrom && t.cp <= p.prevTo) : [], 'desk');
  const deskRows = ['Singapore', 'Dubai', 'India'].map((d) => ({ key: d, label: d, value: sum(byDesk.get(d) || [], 'revenue'), prev: sum(byDeskPrev.get(d) || [], 'revenue'), color: state.desk && state.desk !== d ? 'var(--c-context)' : 'var(--c-single)' }));
  const deskCard = card('Freight by desk', state.desk ? h('button', { class: 'link', onclick: () => { state.desk = null; render(); } }, `Showing ${state.desk} · show all`) : 'Click a desk to filter', deskBox, p.prevFrom ? h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'line', style: 'background:var(--ink-2);width:2px;height:12px' }), 'Same days last year')) : null);

  const typeBox = h('div');
  const byType = groupBy(done, 'type'); const byTypePrev = groupBy(donePrev, 'type');
  const typeRows = ['MR', 'LR2', 'Aframax'].map((t) => ({ key: t, label: t, value: weightedTce(byType.get(t) || []), prev: weightedTce(byTypePrev.get(t) || []) }));
  const typeCard = card('Average TCE by vessel type', 'Completed voyages · USD per day', typeBox, p.prevFrom ? h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'line', style: 'background:var(--ink-2);width:2px;height:12px' }), 'Last year')) : null);

  const byCh = groupBy(fixed, 'charterer'); const byChPrev = groupBy(fixedPrev, 'charterer');
  const tot = sum(fixed, 'revenue') || 1;
  const chRows = [...byCh].map(([k, a]) => ({ k, n: a.length, v: sum(a, 'revenue'), pv: sum(byChPrev.get(k) || [], 'revenue') })).sort((a, b) => b.v - a.v);
  const table = h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Charterer'), h('th', { class: 'num' }, 'Trades'), h('th', { class: 'num' }, 'Freight, USD'), h('th', {}, 'Share'), h('th', { class: 'num' }, 'Against last year'))),
    h('tbody', {}, ...chRows.map((r) => h('tr', {},
      h('td', { class: 'vessel' }, r.k), h('td', { class: 'num' }, r.n), h('td', { class: 'num' }, F.moneyFull(r.v)),
      h('td', {}, h('div', { style: 'display:flex;align-items:center;gap:8px' }, h('div', { style: 'flex:1;min-width:60px;height:6px;border-radius:3px;background:var(--grid)' }, h('div', { style: `width:${(r.v / tot) * 100}%;height:100%;border-radius:3px;background:var(--c-single)` })), h('span', { class: 'small muted', style: 'width:34px;text-align:right' }, F.share((r.v / tot) * 100)))),
      h('td', { class: 'num' }, p.prevFrom ? deltaChip(r.v, r.pv) : '·')))));
  const chCard = card('Top charterers', `Spot · fixed ${p.label.toLowerCase()}`, h('div', { class: 'tbl-wrap' }, table));

  body.append(tiles,
    h('div', { class: 'grid g-12' },
      h('div', { class: 'span-8 grid' }, monthCard),
      h('div', { class: 'span-4 grid' }, deskCard, typeCard),
      h('div', { class: 'span-12 grid' }, chCard)));

  requestAnimationFrame(() => {
    columns(monthBox, {
      label: 'Freight booked by month', height: 300, categories: months.map((m) => F.monthName(m)),
      series: [{ key: 'now', label: String(year), color: 'var(--c-single)', values: valsNow }],
      ghost: p.prevFrom ? valsPrev : null, tick: F.moneyTick,
      highlight: months.indexOf(new Date(TODAY).getUTCMonth()),
      tip: (i) => [`${F.monthName(months[i])} ${year}`, `${F.money(valsNow[i])} from ${fixed.filter((t) => new Date(t.cp).getUTCMonth() === months[i]).length} trades`, p.prevFrom ? `Last year: ${F.money(valsPrev[i])}` : ''].filter(Boolean),
    });
    hbars(deskBox, { label: 'Freight by desk', rows: deskRows, fmt: F.money, prev: !!p.prevFrom, labelW: 86, highlightKey: state.desk, tip: (r) => [r.label, `${F.money(r.value)} this period`, p.prevFrom ? `Last year: ${F.money(r.prev)}` : '', 'Click to filter the page'].filter(Boolean), onPick: (r) => { state.desk = state.desk === r.key ? null : r.key; render(); } });
    hbars(typeBox, { label: 'Average TCE by vessel type', rows: typeRows, fmt: F.perDay, prev: !!p.prevFrom, labelW: 70, max: Math.max(...typeRows.map((r) => Math.max(r.value, r.prev))) * 1.0, tip: (r) => [r.label, F.perDay(r.value), p.prevFrom ? `Last year: ${F.perDay(r.prev)}` : ''].filter(Boolean) });
    window.__ready = true;
  });
}
render();
