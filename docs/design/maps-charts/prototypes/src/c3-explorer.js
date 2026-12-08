// C3 D · Explorer: one chart you can slice any way, instead of eight fixed cards.
import { h, hbars, columns, showTip, hideTip } from './dash-kit.js';
import { TRADES, PERIODS, sum, weightedTce, groupBy } from './dash-data.js';
import * as F from './dash-format.js';
import { shell, deltaChip } from './dash-shell.js';

const MEASURES = {
  freight: { label: 'Freight', unit: 'USD', calc: (a) => sum(a, 'revenue'), fmt: (v) => F.money(v), full: (v) => F.moneyFull(v), tick: (v) => F.moneyTick(v) },
  trades: { label: 'Trades', unit: 'count', calc: (a) => a.length, fmt: (v) => F.count(v), full: (v) => F.count(v), tick: (v) => F.count(v) },
  cargo: { label: 'Cargo', unit: 'metric tonnes', calc: (a) => sum(a, 'mt'), fmt: (v) => F.tonnesShort(v), full: (v) => F.tonnes(v), tick: (v) => F.tonnesShort(v).replace(' MT', '') },
  tce: { label: 'Average TCE', unit: 'USD per day', calc: (a) => weightedTce(a), fmt: (v) => F.perDay(v), full: (v) => F.perDay(v), tick: (v) => F.perDayTick(v) },
};
const GROUPS = {
  desk: { label: 'Desk', key: 'desk' },
  type: { label: 'Vessel type', key: 'type' },
  cargo: { label: 'Cargo', key: 'cargo' },
  charterer: { label: 'Charterer', key: 'charterer' },
  region: { label: 'Load region', key: 'region' },
  vessel: { label: 'Vessel', key: 'vessel' },
  month: { label: 'Month', key: (t) => new Date(t.cp).getUTCMonth(), time: true },
};
const state = { period: 'ytd', measure: 'freight', group: 'charterer', compare: true, pick: null };

function render() {
  const p = PERIODS[state.period];
  const { body } = shell({
    option: 'C3 · D', name: 'Explorer', period: state.period,
    note: 'One big chart you can slice: pick what to measure and how to split it. Click a bar to see its trades. Sample numbers.',
    onPeriod: (k) => { state.period = k; state.pick = null; render(); },
  });
  const M = MEASURES[state.measure]; const G = GROUPS[state.group];
  const spot = TRADES.filter((t) => t.contract === 'spot');
  const now = spot.filter((t) => t.cp >= p.from && t.cp <= p.to);
  const prev = p.prevFrom ? spot.filter((t) => t.cp >= p.prevFrom && t.cp <= p.prevTo) : [];
  const gNow = groupBy(now, G.key); const gPrev = groupBy(prev, G.key);
  let rows = [...new Set([...gNow.keys(), ...gPrev.keys()])].map((k) => ({ key: String(k), raw: k, label: G.time ? F.monthName(k) : k, value: M.calc(gNow.get(k) || []), prev: M.calc(gPrev.get(k) || []), n: (gNow.get(k) || []).length }));
  rows = G.time ? rows.sort((a, b) => a.raw - b.raw) : rows.sort((a, b) => b.value - a.value);
  const total = M.calc(now); const totalPrev = M.calc(prev);

  const radios = (name, opts, val, on) => h('div', { class: 'ex-opts', role: 'radiogroup', 'aria-label': name },
    ...Object.entries(opts).map(([k, o]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === val), class: 'ex-opt', onclick: () => on(k) }, o.label)));
  const panel = h('aside', { class: 'card ex-panel' },
    h('div', { class: 'ex-group' }, h('div', { class: 'ex-h' }, 'Measure'), radios('Measure', MEASURES, state.measure, (k) => { state.measure = k; state.pick = null; render(); })),
    h('div', { class: 'ex-group' }, h('div', { class: 'ex-h' }, 'Split by'), radios('Split by', GROUPS, state.group, (k) => { state.group = k; state.pick = null; render(); })),
    p.prevFrom ? h('label', { class: 'ex-toggle' }, h('input', { type: 'checkbox', checked: state.compare ? true : null, onchange: (e) => { state.compare = e.target.checked; render(); } }), 'Compare with last year') : null);

  const sentence = `${M.label} by ${G.label.toLowerCase()}, ${p.label.toLowerCase()}`;
  const chartBox = h('div');
  const head = h('div', { class: 'card-head' }, h('h2', {}, sentence),
    h('span', { class: 'sub' }, `Total ${M.fmt(total)}`, p.prevFrom ? ' ' : '', p.prevFrom ? deltaChip(total, totalPrev) : null));
  const main = h('section', { class: 'card' }, head,
    state.compare && p.prevFrom && !G.time ? h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--c-single)' }), 'This period'), h('span', {}, h('i', { class: 'line', style: 'background:var(--ink-2);width:2px;height:12px' }), 'Same days last year')) : null,
    G.time && state.compare && p.prevFrom ? h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--c-single)' }), 'This period'), h('span', {}, h('i', { class: 'ghost' }), 'Last year')) : null,
    chartBox);

  // Heat table: vessel type against quarter for the chosen measure.
  const types = ['MR', 'LR2', 'Aframax'];
  const quarters = [0, 1, 2, 3];
  const cell = (ty, q) => M.calc(now.filter((t) => t.type === ty && Math.floor(new Date(t.cp).getUTCMonth() / 3) === q));
  const vals = types.flatMap((ty) => quarters.map((q) => cell(ty, q)));
  const max = Math.max(...vals) || 1;
  const step = (v) => (v === 0 ? 0 : Math.min(5, 1 + Math.floor((v / max) * 4.999)));
  const heat = h('div', { class: 'ex-heat', role: 'table', 'aria-label': `${M.label} by vessel type and quarter` },
    h('div', { role: 'row', class: 'ex-hrow' }, h('span', { role: 'columnheader' }), ...quarters.map((q) => h('span', { role: 'columnheader', class: 'k-tick' }, `Q${q + 1}`))),
    ...types.map((ty) => h('div', { role: 'row', class: 'ex-hrow' }, h('span', { role: 'rowheader', class: 'ex-hlabel' }, ty),
      ...quarters.map((q) => {
        const v = cell(ty, q); const s = step(v);
        const b = h('button', { type: 'button', role: 'cell', class: `ex-cell s${s}`, 'aria-label': `${ty}, Q${q + 1}: ${M.full(v)}` }, v ? M.fmt(v) : '·');
        const on = () => showTip(b.getBoundingClientRect(), [`${ty} · Q${q + 1}`, M.full(v), `${now.filter((t) => t.type === ty && Math.floor(new Date(t.cp).getUTCMonth() / 3) === q).length} trades`]);
        b.addEventListener('pointerenter', on); b.addEventListener('focus', on); b.addEventListener('pointerleave', hideTip); b.addEventListener('blur', hideTip);
        return b;
      }))));
  const heatCard = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, `${M.label} by vessel type and quarter`), h('span', { class: 'sub' }, 'Darker is more')), heat);

  const csv = () => {
    const lines = [[G.label, `${M.label} (${M.unit})`, 'Trades', p.prevFrom ? `Last year (${M.unit})` : ''].filter(Boolean).join(',')];
    rows.forEach((r) => lines.push([`"${r.label}"`, Math.round(r.value), r.n, p.prevFrom ? Math.round(r.prev) : null].filter((x) => x != null).join(',')));
    const a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: `${state.measure}-by-${state.group}.csv` });
    document.body.append(a); a.click(); a.remove();
  };
  const tbl = h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, h('th', {}, G.label), h('th', { class: 'num' }, `${M.label}${M.unit === 'USD' ? ', USD' : ''}`), h('th', { class: 'num' }, 'Trades'), h('th', { class: 'num' }, 'Share'), p.prevFrom ? h('th', { class: 'num' }, 'Against last year') : null)),
    h('tbody', {}, ...rows.map((r) => h('tr', { class: state.pick === r.key ? 'ex-picked' : null },
      h('td', { class: 'vessel' }, r.label), h('td', { class: 'num' }, M.full(r.value)), h('td', { class: 'num' }, r.n),
      h('td', { class: 'num' }, state.measure === 'tce' ? '·' : F.share((r.value / (total || 1)) * 100)), p.prevFrom ? h('td', { class: 'num' }, deltaChip(r.value, r.prev)) : null))));
  const tblCard = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'The numbers behind the chart'), h('span', { class: 'act' }, h('button', { type: 'button', class: 'link', onclick: csv }, 'Download CSV'))), h('div', { class: 'tbl-wrap' }, tbl));

  let pickCard = null;
  if (state.pick != null) {
    const r = rows.find((x) => x.key === state.pick);
    const trades = (gNow.get(r.raw) || []).slice().sort((a, b) => b.revenue - a.revenue);
    pickCard = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, `${r.label}: ${trades.length} trades`), h('span', { class: 'act' }, h('button', { type: 'button', class: 'link', onclick: () => { state.pick = null; render(); } }, 'Close'))),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Vessel'), h('th', {}, 'Voyage'), h('th', {}, 'Route'), h('th', {}, 'CP date'), h('th', { class: 'num' }, 'Freight, USD'), h('th', { class: 'num' }, 'TCE'))),
        h('tbody', {}, ...trades.slice(0, 12).map((t) => h('tr', {}, h('td', { class: 'vessel' }, t.vessel), h('td', {}, t.voyNo), h('td', {}, `${t.load} to ${t.disch}`), h('td', {}, F.date(t.cp)), h('td', { class: 'num' }, F.moneyFull(t.revenue)), h('td', { class: 'num' }, F.perDay(t.tce))))))),
      trades.length > 12 ? h('p', { class: 'small muted' }, `Top 12 of ${trades.length} by freight.`) : null);
  }

  body.append(h('div', { class: 'ex-layout' }, panel, h('div', { class: 'grid' }, main, pickCard, h('div', { class: 'grid g-2' }, heatCard, tblCard))));

  requestAnimationFrame(() => {
    if (G.time) {
      columns(chartBox, {
        label: sentence, height: 280, categories: rows.map((r) => r.label), series: [{ key: 'now', label: 'This period', color: 'var(--c-single)', values: rows.map((r) => r.value) }],
        ghost: state.compare && p.prevFrom ? rows.map((r) => r.prev) : null, tick: M.tick,
        tip: (i) => [rows[i].label, `${M.fmt(rows[i].value)} · ${rows[i].n} trades`, state.compare && p.prevFrom ? `Last year: ${M.fmt(rows[i].prev)}` : '', 'Click to see the trades'].filter(Boolean),
        onPick: (i) => { state.pick = rows[i].key; render(); },
      });
    } else {
      hbars(chartBox, {
        label: sentence, rows: rows.map((r) => ({ ...r, color: state.pick && state.pick !== r.key ? 'var(--c-context)' : 'var(--c-single)' })), fmt: M.fmt, prev: state.compare && !!p.prevFrom, labelW: 170, rowH: 32, highlightKey: state.pick,
        tip: (r) => [r.label, `${M.fmt(r.value)} · ${r.n} trades`, state.compare && p.prevFrom ? `Last year: ${M.fmt(r.prev)}` : '', 'Click to see the trades'].filter(Boolean),
        onPick: (r) => { state.pick = state.pick === r.key ? null : r.key; render(); },
      });
    }
    window.__ready = true;
  });
}

const css = document.createElement('style');
css.textContent = `
.ex-layout { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 16px; align-items: start; }
@media (max-width: 900px) { .ex-layout { grid-template-columns: minmax(0, 1fr); } }
.ex-panel { position: sticky; top: 12px; gap: 18px; }
.ex-h { font-weight: 700; font-size: 11.5px; color: var(--ink-3); margin-bottom: 6px; }
.ex-opts { display: grid; gap: 2px; }
@media (max-width: 900px) { .ex-opts { display: flex; flex-wrap: wrap; gap: 4px; } }
.ex-opt { text-align: left; border: 0; background: none; color: var(--ink-2); font-weight: 500; padding: 7px 10px; border-radius: 8px; cursor: pointer; }
.ex-opt:hover { background: var(--card-2); color: var(--ink); }
.ex-opt[aria-checked='true'] { background: color-mix(in oklab, var(--c-single) 12%, var(--card)); color: var(--ink); font-weight: 700; box-shadow: inset 3px 0 0 var(--c-single); }
.ex-toggle { display: flex; align-items: center; gap: 8px; font-weight: 500; color: var(--ink-2); cursor: pointer; }
.ex-toggle input { accent-color: var(--navy); width: 16px; height: 16px; }
.ex-heat { display: grid; gap: 4px; }
.ex-hrow { display: grid; grid-template-columns: 70px repeat(4, minmax(0, 1fr)); gap: 4px; align-items: center; }
.ex-hrow .k-tick { text-align: center; color: var(--ink-3); font-size: 11px; font-weight: 600; }
.ex-hlabel { font-weight: 600; font-size: 12px; color: var(--ink-2); }
.ex-cell { border: 0; border-radius: 6px; height: 40px; font: 600 11.5px var(--font); font-variant-numeric: tabular-nums; cursor: default; color: var(--ink); background: var(--heat-0); }
.ex-cell.s1 { background: var(--heat-1); } .ex-cell.s2 { background: var(--heat-2); }
.ex-cell.s3 { background: var(--heat-3); color: #fff; } .ex-cell.s4 { background: var(--heat-4); color: #fff; } .ex-cell.s5 { background: var(--heat-5); color: #fff; }
:root[data-theme='dark'] .ex-cell.s1, :root[data-theme='dark'] .ex-cell.s2, :root[data-theme='dark'] .ex-cell.s3 { color: #fff; }
:root[data-theme='dark'] .ex-cell.s4, :root[data-theme='dark'] .ex-cell.s5 { color: #0e131a; }
.ex-cell:hover, .ex-cell:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.ex-picked td { background: color-mix(in oklab, var(--c-single) 8%, var(--card)); }
`;
document.head.append(css);
render();
