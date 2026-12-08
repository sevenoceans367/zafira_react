// C3 F · Ledger: one dense, sortable table with small charts in the cells. For people who live in spreadsheets.
import { h, el, spark, showTip, hideTip } from './dash-kit.js';
import { TRADES, PERIODS, TODAY, sum, weightedTce, groupBy, receivables } from './dash-data.js';
import * as F from './dash-format.js';
import { shell } from './dash-shell.js';

const state = { period: 'ytd', by: 'vessel', sort: 'freight', dir: -1, open: new Set() };
const BY = { vessel: 'Vessel', charterer: 'Charterer', desk: 'Desk', type: 'Vessel type' };

function render() {
  const p = PERIODS[state.period];
  const { body } = shell({
    option: 'C3 · F', name: 'Ledger', period: state.period,
    note: 'One dense table with small charts inside the cells. Click a column to sort, a row to open its voyages. Sample numbers.',
    onPeriod: (k) => { state.period = k; render(); },
  });
  const spot = TRADES.filter((t) => t.contract === 'spot');
  const fixed = spot.filter((t) => t.cp >= p.from && t.cp <= p.to);
  const prev = p.prevFrom ? spot.filter((t) => t.cp >= p.prevFrom && t.cp <= p.prevTo) : [];
  const recv = receivables('spot');
  const year = new Date(p.from).getUTCFullYear();
  const g = groupBy(fixed, state.by); const gp = groupBy(prev, state.by);
  const rows = [...g].map(([k, a]) => {
    const months = Array.from({ length: 12 }, (_, m) => sum(a.filter((t) => new Date(t.cp).getUTCMonth() === m && new Date(t.cp).getUTCFullYear() === year), 'revenue'));
    const doneA = a.filter((t) => t.end <= TODAY);
    const tce = weightedTce(doneA);
    const est = doneA.length ? Math.round(sum(doneA, (t) => t.tceEst * t.days) / sum(doneA, 'days')) : 0;
    return {
      key: k, trades: a, n: a.length, freight: sum(a, 'revenue'), prev: sum(gp.get(k) || [], 'revenue'), tce, vsEst: est ? ((tce - est) / est) * 100 : 0,
      months, owed: sum(recv.open.filter((t) => t[state.by] === k), 'revenue'), late: recv.open.filter((t) => t[state.by] === k && t.age > 60).length,
    };
  });
  const get = { name: (r) => r.key, n: (r) => r.n, freight: (r) => r.freight, change: (r) => (r.prev ? (r.freight - r.prev) / r.prev : 0), tce: (r) => r.tce, vsEst: (r) => r.vsEst, owed: (r) => r.owed };
  rows.sort((a, b) => { const x = get[state.sort](a); const y = get[state.sort](b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * state.dir; });
  const maxF = Math.max(...rows.map((r) => r.freight));
  const maxDev = Math.max(5, ...rows.map((r) => Math.abs(r.vsEst)));

  const th = (key, label, num) => {
    const active = state.sort === key;
    return h('th', { class: num ? 'num' : null, 'aria-sort': active ? (state.dir < 0 ? 'descending' : 'ascending') : 'none' },
      h('button', { type: 'button', class: `lg-sort${active ? ' on' : ''}`, onclick: () => { if (state.sort === key) state.dir *= -1; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } render(); } },
        label, h('span', { class: 'lg-arrow', 'aria-hidden': 'true' }, active ? (state.dir < 0 ? '↓' : '↑') : '↕')));
  };
  const tbody = h('tbody');
  rows.forEach((r) => {
    const sp = h('div', { class: 'lg-spark' });
    const devCell = h('div', { class: 'lg-dev', title: `${F.pct(r.vsEst)} against estimate` },
      h('span', { class: 'lg-dev-axis' }), h('span', { class: `lg-dev-bar ${r.vsEst >= 0 ? 'pos' : 'neg'}`, style: `${r.vsEst >= 0 ? 'left:50%' : `right:50%`};width:${(Math.abs(r.vsEst) / maxDev) * 50}%` }));
    const open = state.open.has(r.key);
    const tr = h('tr', { class: `lg-row${open ? ' is-open' : ''}`, tabindex: '0', 'aria-expanded': String(open),
      onclick: () => { if (open) state.open.delete(r.key); else state.open.add(r.key); render(); },
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tr.click(); } } },
      h('td', { class: 'vessel' }, h('span', { class: 'lg-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'), r.key),
      h('td', { class: 'num' }, r.n),
      h('td', { class: 'num' }, h('div', { class: 'lg-barcell' }, h('span', { class: 'lg-track' }, h('span', { class: 'lg-inbar', style: `width:${(r.freight / maxF) * 100}%` })), h('span', { class: 'lg-num' }, F.moneyFull(r.freight)))),
      h('td', { class: 'num' }, p.prevFrom ? h('span', { class: r.freight >= r.prev ? 'lg-up' : 'lg-down' }, r.prev ? F.pct(((r.freight - r.prev) / r.prev) * 100, 0) : 'New') : '·'),
      h('td', {}, sp),
      h('td', { class: 'num' }, r.tce ? F.perDay(r.tce) : '·'),
      h('td', {}, h('div', { class: 'lg-devwrap' }, devCell, h('span', { class: 'lg-devnum' }, r.tce ? F.pct(r.vsEst) : '·'))),
      h('td', { class: 'num' }, r.owed ? h('span', {}, F.moneyFull(r.owed), r.late ? h('span', { class: 'pill flag', style: 'margin-left:6px' }, `${r.late} late`) : null) : h('span', { class: 'muted' }, '0')));
    tbody.append(tr);
    requestAnimationFrame(() => {
      const ms = r.months.slice(0, new Date(Math.min(p.to, TODAY)).getUTCMonth() + 1);
      const mx = Math.max(...rows.flatMap((x) => x.months)) || 1;
      const svg = el('svg', { viewBox: `0 0 ${ms.length * 9} 26`, preserveAspectRatio: 'none', class: 'lg-mini', 'aria-hidden': 'true' });
      ms.forEach((v, i) => el('rect', { x: i * 9 + 1, y: 26 - Math.max(v ? 2 : 1, (v / mx) * 24), width: 7, height: Math.max(v ? 2 : 1, (v / mx) * 24), rx: 1.5, class: v ? 'lg-mini-bar' : 'lg-mini-zero' }, svg));
      sp.replaceChildren(svg);
      {
        sp.addEventListener('pointerenter', () => showTip(sp.getBoundingClientRect(), [`${r.key}, freight by month`, ...r.months.map((v, m) => (v ? `${F.monthName(m)}: ${F.money(v)}` : null)).filter(Boolean).slice(-6)]));
        sp.addEventListener('pointerleave', hideTip);
      }
    });
    if (open) {
      const sub = r.trades.slice().sort((a, b) => b.cp - a.cp);
      tbody.append(h('tr', { class: 'lg-sub' }, h('td', { colspan: '8' },
        h('table', { class: 'tbl lg-subtbl' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Voyage'), h('th', {}, state.by === 'vessel' ? 'Charterer' : 'Vessel'), h('th', {}, 'Route'), h('th', {}, 'CP date'), h('th', { class: 'num' }, 'Freight, USD'), h('th', { class: 'num' }, 'TCE'), h('th', { class: 'num' }, 'Against estimate'))),
          h('tbody', {}, ...sub.map((t) => h('tr', {}, h('td', {}, t.voyNo), h('td', {}, state.by === 'vessel' ? t.charterer : t.vessel), h('td', {}, `${t.load} to ${t.disch}`), h('td', {}, F.date(t.cp)),
            h('td', { class: 'num' }, F.moneyFull(t.revenue)), h('td', { class: 'num' }, t.end <= TODAY ? F.perDay(t.tce) : h('span', { class: 'muted' }, 'Sailing')),
            h('td', { class: 'num' }, t.end <= TODAY ? h('span', { class: t.tce >= t.tceEst ? 'lg-up' : 'lg-down' }, F.pct(((t.tce - t.tceEst) / t.tceEst) * 100)) : '·'))))))));
    }
  });
  const tot = { n: fixed.length, f: sum(fixed, 'revenue'), pf: sum(prev, 'revenue'), tce: weightedTce(fixed.filter((t) => t.end <= TODAY)), owed: sum(recv.open, 'revenue') };
  const tfoot = h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', { class: 'num' }, tot.n), h('td', { class: 'num' }, F.moneyFull(tot.f)), h('td', { class: 'num' }, p.prevFrom ? F.pct(((tot.f - tot.pf) / tot.pf) * 100, 0) : '·'), h('td', {}), h('td', { class: 'num' }, F.perDay(tot.tce)), h('td', {}), h('td', { class: 'num' }, F.moneyFull(tot.owed))));

  const bySeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Rows' }, ...Object.entries(BY).map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === state.by), onclick: () => { state.by = k; state.open.clear(); render(); } }, l)));
  const table = h('table', { class: 'tbl lg-tbl' },
    h('thead', {}, h('tr', {}, th('name', BY[state.by]), th('n', 'Trades', true), th('freight', 'Freight, USD', true), th('change', 'Against last year', true), h('th', {}, 'By month'), th('tce', 'Average TCE', true), th('vsEst', 'Against estimate'), th('owed', 'Owed now, USD', true))),
    tbody, tfoot);
  body.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', {}, `Spot by ${BY[state.by].toLowerCase()}`), h('span', { class: 'sub' }, `${p.label} · fixed trades`), h('span', { class: 'act' }, bySeg)),
    h('div', { class: 'tbl-wrap' }, table),
    h('p', { class: 'small muted' }, 'Against estimate: bars right of the line beat the estimate, bars left fell short. Late means an invoice unpaid after 60 days.')));
  requestAnimationFrame(() => { window.__ready = true; });
  void el;
}

const css = document.createElement('style');
css.textContent = `
.lg-tbl { font-size: 12.5px; }
.lg-tbl th { padding: 6px 8px; }
.lg-tbl td { padding: 7px 8px; }
.lg-sort { all: unset; cursor: pointer; display: inline-flex; gap: 4px; align-items: center; color: var(--ink-3); }
.lg-sort:hover, .lg-sort.on { color: var(--ink); }
.lg-sort:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
.lg-arrow { font-size: 10px; opacity: 0.8; }
.lg-row { cursor: pointer; }
.lg-row:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.lg-row.is-open td { background: var(--card-2); font-weight: 600; }
.lg-caret { display: inline-block; width: 14px; color: var(--ink-3); }
.lg-barcell { display: flex; align-items: center; justify-content: flex-end; gap: 10px; min-width: 170px; }
.lg-track { flex: 1; min-width: 50px; height: 6px; border-radius: 3px; background: var(--grid); overflow: hidden; }
.lg-inbar { display: block; height: 100%; border-radius: 3px; background: var(--c-single); }
.lg-num { min-width: 82px; }
.lg-mini { width: 108px; height: 26px; display: block; }
.lg-mini-bar { fill: var(--c-single); } .lg-mini-zero { fill: var(--base); }
.lg-row:hover .lg-mini-bar { fill: var(--c-hi); }
.lg-spark { width: 110px; height: 26px; }
.lg-up { color: var(--good); font-weight: 600; } .lg-down { color: var(--bad); font-weight: 600; }
.lg-devwrap { display: flex; align-items: center; gap: 8px; }
.lg-dev { position: relative; width: 80px; height: 12px; flex-shrink: 0; }
.lg-dev-axis { position: absolute; left: 50%; top: -2px; bottom: -2px; width: 1px; background: var(--base); }
.lg-dev-bar { position: absolute; top: 2px; height: 8px; border-radius: 2px; }
.lg-dev-bar.pos { background: var(--c-pos); } .lg-dev-bar.neg { background: var(--c-neg); }
.lg-devnum { font-variant-numeric: tabular-nums; color: var(--ink-2); min-width: 46px; }
.lg-tbl tfoot td { font-weight: 700; border-top: 2px solid var(--line); padding-top: 9px; }
.lg-sub > td { padding: 0 8px 10px 30px !important; background: var(--card-2); }
.lg-subtbl { font-size: 12px; background: var(--card); border: 1px solid var(--line); border-radius: 8px; }
`;
document.head.append(css);
render();
