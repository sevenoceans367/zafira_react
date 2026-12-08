// C3 B · Pipeline: where is every trade right now, and what needs action?
import { h, segbar } from './dash-kit.js';
import { TRADES, PERIODS, TODAY, DAY_MS, sum, stage, receivables } from './dash-data.js';
import * as F from './dash-format.js';
import { shell, card } from './dash-shell.js';

const state = { period: 'ytd', open: null };
const NO_INVOICE_DAYS = 7;
const LATE_DAYS = 60;

const LANES = [
  { key: 'fixed', label: 'Fixed', hint: 'Not sailed yet' },
  { key: 'sailing', label: 'Sailing', hint: 'Between load and discharge' },
  { key: 'completed', label: 'Finished', hint: 'Not invoiced yet' },
  { key: 'invoiced', label: 'Invoiced', hint: 'Waiting for payment' },
  { key: 'paid', label: 'Paid', hint: '' },
];

const dayCount = (a, b) => Math.max(0, Math.round((b - a) / DAY_MS));

function tradeCard(t, st) {
  const route = `${t.load} to ${t.disch}`;
  let line; let flag = null; let progress = null;
  if (st === 'fixed') line = `Sails ${F.dateShort(t.start)} · in ${F.days(dayCount(TODAY, t.start))}`;
  if (st === 'sailing') {
    const done = dayCount(t.start, TODAY); const left = dayCount(TODAY, t.end);
    line = `Discharges ${F.dateShort(t.end)} · ${F.days(left)} to go`;
    progress = h('div', { class: 'pl-prog', role: 'img', 'aria-label': `${done} of ${t.days} days sailed` },
      h('span', { class: 'pl-done', style: `width:${(done / t.days) * 100}%` }), h('span', { class: 'pl-left' }));
  }
  if (st === 'completed') {
    const n = dayCount(t.end, TODAY);
    line = `Finished ${F.dateShort(t.end)} · ${n === 0 ? 'today' : `${F.days(n)} ago`}`;
    if (n > NO_INVOICE_DAYS) flag = `No invoice after ${n} days`;
  }
  if (st === 'invoiced') {
    const n = dayCount(t.invoice, TODAY);
    line = `Invoiced ${F.dateShort(t.invoice)} · ${n === 0 ? 'today' : F.days(n)}`;
    if (n > LATE_DAYS) flag = `Unpaid after ${n} days`;
  }
  if (st === 'paid') line = `Paid ${F.dateShort(t.paid)}`;
  const isOpen = state.open === t.id;
  return h('button', { type: 'button', class: `pl-card${flag ? ' is-flag' : ''}${isOpen ? ' is-open' : ''}`, 'aria-expanded': String(isOpen), onclick: () => { state.open = isOpen ? null : t.id; render(); } },
    h('div', { class: 'pl-top' }, h('span', { class: 'vessel' }, t.vessel), h('span', { class: 'pl-val' }, F.money(t.revenue))),
    h('div', { class: 'pl-route' }, route),
    progress,
    h('div', { class: 'pl-line' }, line),
    flag ? h('div', { class: 'pill flag' }, flag) : null,
    isOpen ? h('dl', { class: 'pl-more' },
      h('dt', {}, 'Voyage'), h('dd', {}, t.voyNo), h('dt', {}, 'Charterer'), h('dd', {}, t.charterer),
      h('dt', {}, 'Cargo'), h('dd', {}, `${t.cargo}, ${F.tonnes(t.mt)}`), h('dt', {}, 'TCE'), h('dd', {}, `${F.perDay(t.tce)} (estimate ${F.perDay(t.tceEst)})`)) : null);
}

function render() {
  const p = PERIODS[state.period];
  const { body } = shell({
    option: 'C3 · B', name: 'Pipeline', period: state.period,
    note: 'Every Spot trade by where it is today, from fixed to paid. Click a trade for details. The period only changes the Paid column. Sample numbers.',
    onPeriod: (k) => { state.period = k; render(); },
  });
  const spot = TRADES.filter((t) => t.contract === 'spot');
  const by = Object.fromEntries(LANES.map((l) => [l.key, []]));
  spot.forEach((t) => { const s = stage(t); if (s === 'paid') { if (t.paid >= p.from && t.paid <= p.to) by.paid.push(t); } else by[s].push(t); });
  by.fixed.sort((a, b) => a.start - b.start);
  by.sailing.sort((a, b) => a.end - b.end);
  by.completed.sort((a, b) => a.end - b.end);
  by.invoiced.sort((a, b) => a.invoice - b.invoice);
  by.paid.sort((a, b) => b.paid - a.paid);

  const noInv = by.completed.filter((t) => dayCount(t.end, TODAY) > NO_INVOICE_DAYS);
  const late = by.invoiced.filter((t) => dayCount(t.invoice, TODAY) > LATE_DAYS);
  const toCome = sum([...by.fixed, ...by.sailing, ...by.completed, ...by.invoiced], 'revenue');

  const summary = h('div', { class: 'pl-summary' },
    h('div', {}, h('div', { class: 'k' }, 'Still to come in'), h('div', { class: 'v' }, F.money(toCome)), h('div', { class: 'small muted' }, `${by.fixed.length + by.sailing.length + by.completed.length + by.invoiced.length} trades not paid yet`)),
    h('div', { class: 'pl-actions' },
      h('div', { class: 'k' }, 'Needs action'),
      noInv.length || late.length ? h('ul', {},
        noInv.length ? h('li', {}, h('span', { class: 'pill flag' }, noInv.length), ` finished over ${NO_INVOICE_DAYS} days ago with no invoice (${F.money(sum(noInv, 'revenue'))})`) : null,
        late.length ? h('li', {}, h('span', { class: 'pill flag' }, late.length), ` invoices unpaid after ${LATE_DAYS} days (${F.money(sum(late, 'revenue'))})`) : null)
        : h('p', { class: 'small muted' }, 'Nothing late.')));

  const lanes = h('div', { class: 'pl-lanes' }, ...LANES.map((l) => {
    const rows = by[l.key];
    const shown = l.key === 'paid' ? rows.slice(0, 4) : rows;
    return h('section', { class: 'pl-lane', 'aria-label': `${l.label}, ${rows.length} trades` },
      h('header', {}, h('div', { class: 'pl-h' }, h('h2', {}, l.label), h('span', { class: 'pill' }, rows.length)),
        h('div', { class: 'pl-sum' }, F.money(sum(rows, 'revenue'))), h('div', { class: 'small muted' }, l.key === 'paid' ? p.label : l.hint)),
      h('div', { class: 'pl-list' }, ...shown.map((t) => tradeCard(t, l.key)),
        l.key === 'paid' && rows.length > shown.length ? h('p', { class: 'small muted', style: 'padding:4px 2px' }, `and ${rows.length - shown.length} more`) : null,
        !rows.length ? h('p', { class: 'small muted', style: 'padding:4px 2px' }, 'None') : null));
  }));

  const recv = receivables('spot');
  const ageBox = h('div');
  const ramp = ['var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)', 'var(--heat-5)'];
  const parts = recv.buckets.map((b, i) => ({ label: b.label, value: sum(b.rows, 'revenue'), color: ramp[i], n: b.rows.length }));
  const tbl = h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Vessel'), h('th', {}, 'Voyage'), h('th', {}, 'Charterer'), h('th', {}, 'Invoiced'), h('th', { class: 'num' }, 'Days open'), h('th', { class: 'num' }, 'Amount, USD'))),
    h('tbody', {}, ...[...recv.open].sort((a, b) => b.age - a.age).map((t) => h('tr', {},
      h('td', { class: 'vessel' }, t.vessel), h('td', {}, t.voyNo), h('td', {}, t.charterer), h('td', {}, F.date(t.invoice)),
      h('td', { class: 'num' }, t.age > LATE_DAYS ? h('span', { class: 'pill flag' }, t.age) : t.age), h('td', { class: 'num' }, F.moneyFull(t.revenue))))));
  const ageCard = card('Owed to us, by age', `${recv.open.length} open invoices · ${F.money(sum(recv.open, 'revenue'))}`,
    ageBox, h('div', { class: 'legend' }, ...parts.map((pt) => h('span', {}, h('i', { style: `background:${pt.color}` }), `${pt.label}: ${F.money(pt.value)} (${pt.n})`))),
    h('div', { class: 'tbl-wrap' }, tbl));

  body.append(summary, lanes, ageCard);
  requestAnimationFrame(() => {
    segbar(ageBox, { label: 'Money owed by age of invoice', parts: parts.filter((x) => x.value > 0), fmt: (v) => F.money(v), tip: (pt) => [pt.label, `${F.money(pt.value)} in ${pt.n} invoices`] });
    window.__ready = true;
  });
}

const css = document.createElement('style');
css.textContent = `
.pl-summary { display: grid; grid-template-columns: minmax(0, 260px) minmax(0, 1fr); gap: 16px; align-items: start; background: var(--card); border: 1px solid var(--line); border-radius: var(--r-card); padding: 16px 18px; box-shadow: var(--shadow); }
.pl-summary .k { color: var(--ink-2); font-weight: 600; font-size: 12.5px; margin-bottom: 4px; }
.pl-summary .v { font: 600 28px/1.1 var(--font); letter-spacing: -0.02em; }
.pl-actions ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.pl-actions li { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pl-lanes { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; align-items: start; }
@media (max-width: 1100px) { .pl-lanes { grid-template-columns: repeat(2, minmax(0, 1fr)); } .pl-summary { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 640px) { .pl-lanes { grid-template-columns: minmax(0, 1fr); } }
.pl-lane { background: var(--card-2); border: 1px solid var(--line); border-radius: var(--r-card); padding: 12px; display: grid; gap: 10px; min-width: 0; }
.pl-lane header { display: grid; gap: 2px; padding: 0 2px; }
.pl-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pl-h h2 { font: 600 14px/1.3 var(--font); }
.pl-sum { font: 600 18px/1.2 var(--font); letter-spacing: -0.01em; }
.pl-list { display: grid; gap: 8px; }
.pl-card { all: unset; box-sizing: border-box; display: grid; gap: 4px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 10px 11px; cursor: pointer; min-width: 0; }
.pl-card:hover { border-color: var(--line-strong); }
.pl-card:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.pl-card.is-flag { border-left: 3px solid var(--warn); }
.pl-card.is-open { border-color: var(--navy); }
.pl-top { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.pl-top .vessel { font-weight: 700; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-val { font-weight: 600; font-size: 12.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pl-route, .pl-line { font-size: 12px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-line { color: var(--ink-3); }
.pl-prog { display: flex; align-items: center; height: 6px; margin: 4px 0 2px; }
.pl-done { height: 3px; background: var(--c-single); border-radius: 2px; }
.pl-left { flex: 1; height: 0; border-top: 2px dashed var(--base); margin-left: 3px; }
.pl-card .pill.flag { justify-self: start; }
.pl-more { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 10px; margin: 6px 0 0; padding-top: 6px; border-top: 1px solid var(--grid); font-size: 12px; }
.pl-more dt { color: var(--ink-3); } .pl-more dd { margin: 0; }
`;
document.head.append(css);
render();
